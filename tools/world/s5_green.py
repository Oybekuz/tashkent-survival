"""Stage 5 — ground cover, paved areas, trees and street furniture.
Usage: tools/.venv/bin/python -I tools/world/s5_green.py   ->  world/build/areas.pkl (for the terrain bake), s5_street_tiles.pkl

Tile records:
  pa  parking and other asphalt areas, pp  plazas and pedestrian areas (pavers): polygons like the street surfaces, cut into <= 16 m pieces
  t   trees:     [category, x_dm, z_dm, seed 0..255] * n (flat)   categories: 0 big plane, 1 plane, 2 courtyard tree, 3 poplar, 4 pine,
                 5 thuja, 6 young street tree, 7 fruit tree, 8 shrub
  f   furniture: [type, x_dm, z_dm, yaw_mrad] * n (flat)          yaw = direction the object faces (its +z), toward the carriageway
                 types: 0 kerb lamp, 1 median double lamp, 2 utility pole with lamp, 3 old bus shelter, 4 new bus shelter, 5 bus sign,
                 6 traffic signal, 7 bench, 8 litter bin, 9 lantern cluster
"""
import os, sys, pickle, math, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, Point, box
from shapely.strtree import STRtree
from collections import defaultdict, Counter
from common import ROOT, BUILD, T, TILES, log, projs, proj, qsorted, qnearest
import classify as C

COVER = {'earth': 0, 'grass': 1, 'wood': 2, 'field': 3, 'pitch': 8, 'paved': 7, 'sand': 10}
tileset = set(TILES)
def h01(*a): return int(hashlib.md5('|'.join(str(x) for x in a).encode()).hexdigest()[:8], 16) / 0xffffffff
def rng_for(*key):
    """A random generator of its own for one map object (keyed by its id or place): a map patch or any local change then
    only re-rolls the trees of what it touches, never a city-wide sequence."""
    return np.random.default_rng(int(hashlib.md5('|'.join(str(x) for x in key).encode()).hexdigest()[:16], 16))
def gkey(g): return (round(g.centroid.x), round(g.centroid.y), round(g.area))

def area_kind(t):
    lu, le, na, am = t.get('landuse'), t.get('leisure'), t.get('natural'), t.get('amenity')
    if na in ('wood', 'scrub') or lu in ('forest', 'orchard', 'vineyard'): return 'wood'
    if le in ('park', 'garden', 'golf_course', 'dog_park') or lu in ('grass', 'village_green', 'recreation_ground', 'flowerbed', 'plant_nursery', 'greenery', 'cemetery') or am == 'grave_yard' or na == 'grassland': return 'grass'
    if lu in ('farmland', 'meadow', 'allotments', 'farmyard') or na == 'heath': return 'field'
    if le in ('pitch', 'track'): return 'pitch'
    if am in ('parking', 'parking_space') or t.get('aeroway') == 'apron': return 'parking'
    if t.get('highway') in ('pedestrian', 'footway') or t.get('place') == 'square' or le == 'playground': return 'plaza'
    if na in ('sand', 'beach', 'shingle'): return 'sand'
    return None

region = box(min(t[0] for t in TILES) * T, min(t[1] for t in TILES) * T, (max(t[0] for t in TILES) + 1) * T, (max(t[1] for t in TILES) + 1) * T)
areas = defaultdict(list)
for oid, fw, rings, t in C.AREAS:
    if 'building' in t: continue
    k = area_kind(t)
    if k is None: continue
    for ext, holes in rings:
        try:
            g = Polygon(projs(ext), [projs(h) for h in holes])
            if not g.is_valid: g = g.buffer(0)
            if g.is_empty or g.area < 8 or not g.intersects(region): continue
            areas[k].append(g)
        except Exception:
            pass
log('areas', {k: len(v) for k, v in areas.items()})

# ---------------------------------------------------------------- obstacles
R = pickle.load(open(os.path.join(BUILD, 'roads.pkl'), 'rb'))
PL = pickle.load(open(os.path.join(BUILD, 'plots.pkl'), 'rb'))
W = pickle.load(open(os.path.join(BUILD, 'water.pkl'), 'rb'))
roads = [w for w in R['ways'] if len(w['D']) >= 2 and not w['bridge']]
veh = [w for w in roads if w['cls'] in (0, 1, 2, 3, 4, 5, 8, 11, 13)]
carriage = [LineString(w['D']).buffer(w['w'] / 2 + 0.7, cap_style='flat') for w in veh]
paths = [LineString(w['D']).buffer(w['w'] / 2 + 0.2, cap_style='flat') for w in roads if w['cls'] in (6, 7, 12)]
bld = [b['p'].buffer(0.8) for i, b in enumerate(C.B) if i not in PL['handled']]
plot_polys = [p['poly'] for p in PL['plots']]
water = [w['g'] for w in W['water']]
obst = np.array(carriage + paths + bld + plot_polys + water); otree = STRtree(obst)
log('obstacles', len(obst))

def clear(xs, zs):
    """Mask of points that are not inside any obstacle."""
    pts = shapely.points(xs, zs); hit = np.zeros(len(pts), bool)
    q, _ = qsorted(otree, pts, predicate='within'); hit[q] = True
    return ~hit

out = defaultdict(lambda: defaultdict(list))
def tkey(x, z): return (int(math.floor(x / T)), int(math.floor(z / T)))
def rings_dm(p, k):
    rec = [[int(round((v - o) * 10)) for xy in list(p.exterior.coords)[:-1] for v, o in zip(xy, (k[0] * T, k[1] * T))]]
    for h in p.interiors:
        if Polygon(h).area > 0.3: rec.append([int(round((v - o) * 10)) for xy in list(h.coords)[:-1] for v, o in zip(xy, (k[0] * T, k[1] * T))])
    return rec

# ---------------------------------------------------------------- paved areas -> surface polygons in 16 m pieces
street_cover = pickle.load(open(os.path.join(BUILD, 'streets_cover.pkl'), 'rb'))
npaved = 0
for kind, key in (('parking', 'pa'), ('plaza', 'pp')):
    for g in areas[kind]:
        g = g.simplify(0.15)
        x0, z0, x1, z1 = g.bounds
        for cx in range(int(x0 // 16), int(x1 // 16) + 1):
            for cz in range(int(z0 // 16), int(z1 // 16) + 1):
                k = (cx * 16 // 256, cz * 16 // 256)
                if k not in tileset: continue
                try: piece = g.intersection(box(cx * 16, cz * 16, cx * 16 + 16, cz * 16 + 16))
                except Exception: continue
                for p in (piece.geoms if hasattr(piece, 'geoms') else [piece]):
                    if p.geom_type == 'Polygon' and p.area > 0.5: out[k][key].append(rings_dm(p, k)); npaved += 1
log('paved pieces', npaved)

# ---------------------------------------------------------------- trees
trees = []            # (x, z, category)
def add(xs, zs, cat, check=True):
    xs = np.asarray(xs, float); zs = np.asarray(zs, float)
    if not len(xs): return
    m = clear(xs, zs) if check else np.ones(len(xs), bool)
    cats = np.broadcast_to(np.asarray(cat), xs.shape)
    for x, z, c in zip(xs[m], zs[m], cats[m]): trees.append((x, z, int(c)))

# mapped trees and tree rows
xs, zs, cs = [], [], []
MAPPED = [1, 1, 2, 0]
for nid, lon, lat, t in C.NODES:
    if t.get('natural') == 'tree': x, z = proj(lon, lat); xs.append(x); zs.append(z); cs.append(MAPPED[int(h01('mt', nid) * 4) % 4])
for oid, pts, t in C.LINES:
    if t.get('natural') == 'tree_row':
        ls = LineString(projs(pts))
        for i in range(int(ls.length // 8) + 1): q = ls.interpolate(i * 8.0); xs.append(q.x); zs.append(q.y); cs.append(MAPPED[int(h01('mr', oid, i) * 4) % 4])
add(xs, zs, np.array(cs, int))
n_mapped = len(trees)

# street trees in the verge between kerb and pavement
for w in veh:
    cls = w['cls']
    if cls not in (0, 1, 2, 3, 4): continue
    D = w['D']; seg = np.hypot(*(D[1:] - D[:-1]).T); s = np.concatenate([[0], np.cumsum(seg)]); L = s[-1]
    if L < 24: continue
    big = cls in (1, 2); step = 8.0 if big else 9.0
    for side, sg in (('R', 1), ('L', -1)):
        q, v, k = w[side]
        if v < 1.2: continue
        offd = w['w'] / 2 + 0.15 + q + v / 2
        rng = rng_for('street', w['id'], side)
        ss = np.arange(9 + h01(w['id'], side) * step, L - 9, step)
        ss = ss[rng.random(len(ss)) > 0.14]
        if not len(ss): continue
        x = np.interp(ss, s, D[:, 0]); z = np.interp(ss, s, D[:, 1])
        i = np.clip(np.searchsorted(s, ss) - 1, 0, len(seg) - 1); tx = (D[i + 1, 0] - D[i, 0]) / np.maximum(seg[i], 1e-6); tz = (D[i + 1, 1] - D[i, 1]) / np.maximum(seg[i], 1e-6)
        cat = np.where(rng.random(len(ss)) < (0.75 if big else 0.4), 0 if big else 1, rng.choice([1, 2, 2, 6, 3], len(ss)))
        add(x + (-tz) * sg * offd, z + tx * sg * offd, cat)
n_street = len(trees) - n_mapped

# parks, woods, cemeteries: jittered grids
def scatter(g, step, keep, rng):
    x0, z0, x1, z1 = g.bounds
    gx, gz = np.meshgrid(np.arange(x0, x1, step), np.arange(z0, z1, step))
    xs = gx.ravel() + rng.uniform(0, step, gx.size); zs = gz.ravel() + rng.uniform(0, step, gx.size)
    m = rng.random(len(xs)) < keep
    if not m.any(): return np.zeros(0), np.zeros(0)
    xs, zs = xs[m], zs[m]; inside = shapely.contains_xy(g, xs, zs)
    return xs[inside], zs[inside]
for g in areas['wood']:
    rng = rng_for('wood', *gkey(g)); x, z = scatter(g, 6.5, 0.8, rng); add(x, z, rng.choice([2, 2, 1, 3, 4, 7], len(x)))
for g in areas['grass']:
    if g.area < 120: continue
    rng = rng_for('grass', *gkey(g)); x, z = scatter(g, 10.5, 0.55, rng); add(x, z, rng.choice([1, 2, 4, 4, 5, 0, 3], len(x)))
n_park = len(trees) - n_mapped - n_street

# courtyards of apartment blocks: near-continuous canopy
blocks = [b for b in C.B if b['s'] == C.S_BLOCK]
for b in blocks:
    ring = b['p'].buffer(24).difference(b['p'].buffer(4.5))
    rng = rng_for('court', b['id']); x, z = scatter(ring, 8.5, 0.5, rng); add(x, z, rng.choice([2, 2, 2, 1, 7, 3, 4], len(x)))
n_court = len(trees) - n_mapped - n_street - n_park

# mahalla lanes: fruit trees on the verge in front of plots that have one
xs, zs, cs = [], [], []
for p in PL['plots']:
    if p['verge'] < 1.5: continue
    a = p['ang']; ux, uz = math.cos(a), math.sin(a); fx, fz = -math.sin(a), math.cos(a)      # along the frontage, toward the lane
    n = max(1, int(p['W'] // 6))
    for i in range(n):
        if h01(p['seed'], 'vt', i) < 0.45: continue
        u = (i + 0.5) / n * p['W'] - p['W'] / 2 + (h01(p['seed'], 'vj', i) - 0.5) * 1.5
        d = p['D'] / 2 + p['verge'] * 0.55
        xs.append(p['x'] + ux * u + fx * d); zs.append(p['z'] + uz * u + fz * d); cs.append([7, 7, 7, 2, 6][int(h01(p['seed'], 'vc', i) * 5) % 5])
add(xs, zs, np.array(cs, int))
n_lane = len(trees) - n_mapped - n_street - n_park - n_court

# canal banks: poplars and willows
xs, zs, cs = [], [], []
for w in W['water']:
    if w['kind'] != 'flow' or w.get('cls', 0) < 2: continue
    line = w['g'].buffer(4.5).exterior
    rng = rng_for('canal', *gkey(w['g']))
    for i in range(int(line.length // 13)):
        if rng.random() < 0.5: q = line.interpolate(i * 13.0 + rng.uniform(0, 6)); xs.append(q.x); zs.append(q.y); cs.append(rng.choice([3, 3, 2, 1]))
add(xs, zs, np.array(cs, int))
n_canal = len(trees) - n_mapped - n_street - n_park - n_court - n_lane

# thin out trees that ended up closer than 3.2 m to another
# (a fixed priority per tree from its own place, not a city-wide shuffle: removing one tree never changes the others)
T_ = np.array(trees); cell = {}; keep = np.zeros(len(T_), bool)
prio = np.array([h01('thin', round(x * 10), round(z * 10)) for x, z, c in trees]); order = np.argsort(prio, kind='stable')
for i in order:
    x, z = T_[i, 0], T_[i, 1]; cx, cz = int(x // 3.2), int(z // 3.2); ok = True
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            j = cell.get((cx + dx, cz + dz))
            if j is not None and (T_[j, 0] - x) ** 2 + (T_[j, 1] - z) ** 2 < 3.2 ** 2: ok = False
    if ok: cell[(cx, cz)] = i; keep[i] = True
for x, z, c in T_[keep]:
    k = tkey(x, z)
    if k in tileset: out[k]['t'] += [int(c), int(round((x - k[0] * T) * 10)), int(round((z - k[1] * T) * 10)), int(h01('ts', round(x * 10), round(z * 10)) * 255.999)]
log('trees', int(keep.sum()), {'mapped': n_mapped, 'street': n_street, 'park': n_park, 'courtyard': n_court, 'lane': n_lane, 'canal': n_canal})

# ---------------------------------------------------------------- street furniture
nf = Counter()
def furn(typ, x, z, yaw):
    k = tkey(x, z)
    if k in tileset: out[k]['f'] += [typ, int(round((x - k[0] * T) * 10)), int(round((z - k[1] * T) * 10)), int(round(yaw * 1000))]; nf[typ] += 1
for w in veh:
    cls = w['cls']
    if cls not in (0, 1, 2, 3, 4, 11, 13): continue
    D = w['D']; seg = np.hypot(*(D[1:] - D[:-1]).T); s = np.concatenate([[0], np.cumsum(seg)]); L = s[-1]
    if L < 30: continue
    step = 36.0 if cls <= 3 or cls == 13 else 42.0
    typ = 0 if cls <= 4 or cls == 13 else 2
    if cls == 4 and h01(w['id'], 'pole') < 0.6: typ = 2
    if cls == 11 and h01(w['id'], 'lit') < 0.35: continue
    ss = np.arange(6 + h01(w['id'], 'lamp') * step, L - 4, step)
    for n, sv in enumerate(ss):
        i = min(len(seg) - 1, max(0, int(np.searchsorted(s, sv)) - 1)); f = (sv - s[i]) / max(seg[i], 1e-6)
        x, z = D[i] + (D[i + 1] - D[i]) * f; tx, tz = (D[i + 1] - D[i]) / max(seg[i], 1e-6)
        sg = 1 if (cls <= 3 and w['oneway']) or n % 2 == 0 or cls >= 11 else -1          # stagger on two-way streets
        offd = w['w'] / 2 + (0.45 if typ == 0 else 0.35)
        furn(typ, x - tz * sg * offd, z + tx * sg * offd, math.atan2(tz * sg, -tx * sg) if False else math.atan2(-(-tz * sg), -(tx * sg)))
# mapped bus stops, signals, benches, bins: put them at the kerb of the nearest street, facing it
vlines = np.array([LineString(w['D']) for w in veh]); vtree = STRtree(vlines)
pts, kinds, nids = [], [], []
for nid, lon, lat, t in C.NODES:
    k = None
    if t.get('highway') == 'bus_stop': k = 'bus'
    elif t.get('highway') == 'traffic_signals': k = 'signal'
    elif t.get('amenity') == 'bench': k = 'bench'
    elif t.get('amenity') in ('waste_basket', 'waste_disposal', 'recycling'): k = 'bin'
    if k: x, z = proj(lon, lat); pts.append((x, z)); kinds.append(k); nids.append(nid)
P = shapely.points(pts)
(qi, li), dd = qnearest(vtree, P, max_distance=40.0, return_distance=True, all_matches=False)
for q, l, d in zip(qi, li, dd):
    w = veh[l]; x, z = pts[q]; s0 = shapely.line_locate_point(vlines[l], P[q]); a = vlines[l].interpolate(s0); b = vlines[l].interpolate(min(s0 + 1, vlines[l].length))
    tx, tz = b.x - a.x, b.y - a.y; tl = math.hypot(tx, tz) or 1; tx /= tl; tz /= tl
    sg = 1 if tx * (z - a.y) - tz * (x - a.x) >= 0 else -1; nx, nz = -tz * sg, tx * sg           # from the centre line toward the point's side
    k = kinds[q]
    if k == 'signal':
        for s2 in (1, -1): furn(6, a.x + nx * s2 * (w['w'] / 2 + 0.5), a.y + nz * s2 * (w['w'] / 2 + 0.5), math.atan2(-nx * s2, -nz * s2))
        continue
    offd = w['w'] / 2 + {'bus': 1.6, 'bench': 2.2, 'bin': 1.2}[k]
    nq = nids[q]                                                       # by the map object's own id, not its place in the list
    typ = {'bus': (3 if h01(nq, 'b') < 0.4 else 4 if h01(nq, 'b') < 0.75 else 5), 'bench': 7, 'bin': 8}[k]
    furn(typ, a.x + nx * offd, a.y + nz * offd, math.atan2(-nx, -nz))
log('furniture', dict(nf))

pickle.dump({k: dict(v) for k, v in out.items()}, open(os.path.join(BUILD, 's5_street_tiles.pkl'), 'wb'))
cov = [(g, COVER['grass']) for g in areas['grass']] + [(g, COVER['wood']) for g in areas['wood']] + [(g, COVER['field']) for g in areas['field']] + \
      [(g, COVER['pitch']) for g in areas['pitch']] + [(g, COVER['sand']) for g in areas['sand']] + [(g, COVER['paved']) for g in areas['parking'] + areas['plaza']]
pickle.dump(cov, open(os.path.join(BUILD, 'areas.pkl'), 'wb'))
log('saved')
