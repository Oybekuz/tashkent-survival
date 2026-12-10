"""Stages 6-9 — buildings. Classifies every mapped footprint, fits it with an oriented rectangle, picks a kit family that
serves that kind of building and size, and decides which way it faces. Footprints no family serves yet are passed on as
plain outlines (the tile builder extrudes them) so the city is never empty.
Usage: tools/.venv/bin/python -I tools/world/s8_buildings.py   ->  world/build/s8_buildings_tiles.pkl, pads.pkl, building_stats.json

Tile records:
  b   buildings on the construction grid: [x_dm, z_dm, y_cm, angle_mrad, nx, nz, levels, seed, flags, kind, struct, runs, landmark?]
      (x, z) = centre of the cell grid; angle = direction of the grid's +x axis (atan2(dz, dx)); its +z (the street side) looks toward
      (-sin a, cos a); nx * nz cells of 1.5 m; runs = footprint mask, row by row (i fastest), as alternating run lengths starting
      with 'outside'; flags: 1 shops on the ground floor. kind / struct are indices into public/world/meta.json "kinds" / "structs".
      landmark = landmark key or 0. Optional 14th field: finer map tags as indices into the tile's string table `bs` (bs[0] = ''):
      [name, tag, brand, cuisine, sub, poiTag, poiName, poiChain, "i,j", ...] (trailing zeros dropped; places in BLOCK buildings
      with shops and in malls: tag, name, chain key (classify.chain_of) and the grid cell they stand in or next to). tag = the amenity / shop value that set the kind; sub = supermarket | mall | market | buildmat |
      carparts | fuel | cng | cinema. The tile builder hands them to the generators as spec.name / tag / brand / cuisine / sub / pois.
  Skipped: the map buildings listed in world/build/metro_exclude.json (stage 9: elevated-station platforms, sheds over open cuts;
  also the house plot made from such a building) and buildings standing in the open cut of a road tunnel ramp (world/build/roadcuts.pkl from stage 3b).
"""
import os, sys, pickle, json, math, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import shapely
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
from shapely.ops import nearest_points
from collections import Counter, defaultdict
import common
from common import ROOT, BUILD, T, TILES, log, ground, qsorted
import classify as C

CELLM = 1.5
KIND_NAME = {v: k[2:] for k, v in vars(C).items() if k.startswith('K_')}
STRUCT_NAME = {v: k[2:] for k, v in vars(C).items() if k.startswith('S_')}

def h32(*a): return int(hashlib.md5('|'.join(str(x) for x in a).encode()).hexdigest()[:8], 16)

# roads, for facing
R = pickle.load(open(os.path.join(BUILD, 'roads.pkl'), 'rb'))
_rw = [w for w in R['ways'] if w['cls'] in (0, 1, 2, 3, 4, 13) and not w['bridge']]
road_lines = [LineString(w['D']) for w in _rw]; road_cls = [w['cls'] for w in _rw]
BIG = {0: 45, 1: 35, 2: 25, 3: 12}       # metres a bigger road may be farther than the nearest street and still be the front
yard_lines = [LineString(w['D']) for w in R['ways'] if w['cls'] in (5, 11) and not w['bridge']]
rtree, ytree = STRtree(road_lines), STRtree(yard_lines)

def obb(g):
    mrr = g.minimum_rotated_rectangle
    xs, ys = mrr.exterior.coords.xy
    e1 = (xs[1] - xs[0], ys[1] - ys[0]); e2 = (xs[2] - xs[1], ys[2] - ys[1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    cx, cz = (xs[0] + xs[2]) / 2, (ys[0] + ys[2]) / 2
    if l1 >= l2: return cx, cz, l1, l2, math.atan2(e1[1], e1[0])
    return cx, cz, l2, l1, math.atan2(e2[1], e2[0])

def candidates(b, L, D, fill):
    """Kit families able to stand in for building b (kind, struct, levels, footprint)."""
    out = []
    kind, struct = KIND_NAME[b['k']], STRUCT_NAME[b['s']]
    for name in FAM_NAMES:
        f = FAM[name]; u = f.get('use')
        if not u: continue
        if 'struct' in u and struct not in u['struct']: continue
        if 'kinds' in u and u['kinds'] != '*' and kind not in u['kinds']: continue
        if 'levels' in u and not (u['levels'][0] <= b['l'] <= u['levels'][1]): continue
        if f['type'] == 'block':
            if fill < 0.78 or not (0.72 <= D / f['depth'] <= 1.4) or L < f['section'] * 0.8: continue
            out.append((name, 0, u.get('weight', 1)))
        elif f['type'] == 'prefab':
            for vi, v in enumerate(f['variants']):
                sx, sz = L / v['size'][0], D / v['size'][1]
                fl = v.get('fill', [0.75, 1.01])
                if 0.7 <= sx <= 1.45 and 0.7 <= sz <= 1.45 and fl[0] - 0.08 <= fill <= fl[1] + 0.08 and ('levels' not in v or abs(v['levels'] - b['l']) <= v.get('levelTol', 1)):
                    out.append((name, vi, u.get('weight', 1) / (1 + abs(math.log(sx)) + abs(math.log(sz)))))
    return out

# private houses already turned into plots by stage 7
PL = pickle.load(open(os.path.join(BUILD, 'plots.pkl'), 'rb')) if os.path.exists(os.path.join(BUILD, 'plots.pkl')) else {'plots': [], 'handled': set()}
handled = PL['handled']
tiles = defaultdict(lambda: {'b': [], 'bi': [], 'bx': [], 'hp': [], 'hi': [], 'bs': ['']})   # bi / hi: stable ids of b / hp, same order
sidx = defaultdict(dict)                    # tile -> string -> index in its table
def S(k, v):
    if not v: return 0
    d = sidx[k]
    if v not in d: d[v] = len(tiles[k]['bs']); tiles[k]['bs'].append(v)
    return d[v]
_ex = os.path.join(BUILD, 'metro_exclude.json')
EXCLUDE = set(json.load(open(_ex))['exclude']) if os.path.exists(_ex) else set()
_rc = os.path.join(BUILD, 'roadcuts.pkl')
CUTS = pickle.load(open(_rc, 'rb'))['trench'] if os.path.exists(_rc) else []    # open cuts of road tunnel ramps (trench polygons)
ctree = STRtree(CUTS) if CUTS else None
# water (stage 2): the game's canals sometimes run metres off the mapped ones; buildings and plots mostly in water are dropped
_w = pickle.load(open(os.path.join(BUILD, 'water.pkl'), 'rb'))['water']
WATER = [r['g'] for r in _w if r.get('kind') in ('flow', 'lake', 'pond', 'basin')]
wtree = STRtree(WATER) if WATER else None
def wet(poly):
    if wtree is None or poly is None or poly.area <= 0: return 0.0
    return sum(WATER[j].intersection(poly).area for j in qsorted(wtree, poly, predicate='intersects')) / poly.area
# a house in a canal: the terrain bake cuts banks into the ground round every canal, so a house with 5 % of its footprint in the
# water, or a fifth of it within 3 m of the water (on the bank cut), would stand over the canal on columns: it is left out
# (a house that only overhangs the bank a little keeps its foundation and stands on columns there, tilebuild footDepth)
WATER3M = [g.buffer(3.0) for g in WATER]
w3tree = STRtree(WATER3M) if WATER3M else None
def in_canal(poly):
    if w3tree is None or poly is None or poly.area <= 0: return False
    if wet(poly) >= 0.05: return True
    return sum(WATER3M[j].intersection(poly).area for j in qsorted(w3tree, poly, predicate='intersects')) / poly.area >= 0.2
pads = []                       # (polygon, y) for the terrain bake
stats = Counter(); fam_count = Counter()
tileset = set(TILES)
for bi, b in enumerate(C.B):
    if bi in handled: continue
    if b['id'] in EXCLUDE: stats['skip_metro'] += 1; continue
    if ctree is not None and any(CUTS[j].intersection(b['p']).area > 0.3 * b['p'].area for j in qsorted(ctree, b['p'], predicate='intersects')):
        stats['skip_roadcut'] += 1; continue
    if in_canal(b['p']): stats['skip_water'] += 1; continue
    poly = b['p']; c = poly.representative_point()
    k = (int(c.x // T), int(c.y // T))
    if k not in tileset: continue
    y = float(ground(c.x, c.y))
    seed = h32(b['id'], round(c.x), round(c.y)) & 0x7fffffff
    cx, cz, L, D, ang = obb(poly)
    fill = poly.area / max(1.0, L * D)
    pads.append((poly, y))
    # facing: the front (+z of the grid) looks at the nearest street
    nx_, nz_ = -math.sin(ang), math.cos(ang)
    P = Point(cx, cz); best = None
    for tr, lines, bonus in ((rtree, road_lines, 0), (ytree, yard_lines, 12)):
        i = tr.nearest(P)
        if i is not None:
            q = nearest_points(P, lines[i])[1]; dd = P.distance(q) + bonus
            if best is None or dd < best[0]: best = (dd, q, bonus == 0)
    if b.get('ch'):        # a chain is a tenant: its shopfront (the building's front) looks at the biggest road near it (owner, 2026-12-02)
        cand = [(P.distance(road_lines[i]) - BIG.get(road_cls[i], 0), i) for i in rtree.query(P.buffer(D / 2 + 60))]
        if cand:
            i = min(cand)[1]; q = nearest_points(P, road_lines[i])[1]; best = (P.distance(q), q, True)
    shop = 0
    if best is not None and best[0] < 90:
        if (best[1].x - cx) * nx_ + (best[1].y - cz) * nz_ < 0: ang += math.pi
        if best[2] and best[0] - D / 2 < 25 and b['s'] in (C.S_BLOCK,) and (seed >> 8) % 100 < 75: shop = 1
    elif seed & 1: ang += math.pi
    if b.get('tn'): shop = 1                       # a block with a shop, café, pharmacy or bank mapped in it has shop units
    ang = math.atan2(math.sin(ang), math.cos(ang))
    # rasterise the footprint into 1.5 m cells in the building's own frame
    gx, gz = max(1, int(round(L / CELLM))), max(1, int(round(D / CELLM)))
    if gx * gz > 40000: gx, gz = min(gx, 200), min(gz, 200)
    ca, sa = math.cos(ang), math.sin(ang)
    ii, jj = np.meshgrid(np.arange(gx), np.arange(gz))
    lx = (ii + 0.5) * CELLM - gx * CELLM / 2; lz = (jj + 0.5) * CELLM - gz * CELLM / 2
    wx = cx + lx * ca - lz * sa; wz = cz + lx * sa + lz * ca
    inside = shapely.contains_xy(poly.buffer(0.35), wx.ravel(), wz.ravel()).astype(np.uint8)
    # the part over an open cut (trench, its walls and half a cell) is left out: a floor or a wall would hang across the ramp
    cut = [CUTS[j] for j in qsorted(ctree, poly.buffer(1.2), predicate='intersects')] if ctree is not None else []
    if cut:
        cutb = shapely.union_all(cut).buffer(1.15)
        inside &= ~shapely.contains_xy(cutb, wx.ravel(), wz.ravel())
        if not inside.any(): stats['skip_roadcut'] += 1; pads.pop(); continue
        stats['notched_roadcut'] += 1                                       # (its pad stays: the bake carves the cut after the pads)
    if not inside.any(): inside[(gz // 2) * gx + gx // 2] = 1
    runs = []; cur = 0; n = 0
    for v in inside:
        if v != cur: runs.append(n); cur = v; n = 0
        n += 1
    runs.append(n)
    rec = [int(round((cx - k[0] * T) * 10)), int(round((cz - k[1] * T) * 10)), int(round(y * 100)), int(round(ang * 1000)), gx, gz, b['l'], seed, shop, b['k'], b['s'], runs]
    info = [S(k, b['n']), S(k, b.get('tag')), S(k, b.get('brand')), S(k, b.get('cuisine')), S(k, b.get('sub'))]
    if (shop and b['s'] == C.S_BLOCK) or b['k'] == C.K_MALL:
        # places mapped in the building: tag, name, chain, and the cell "i,j" of the building's grid they stand in (or next to)
        for t_, n_, ch_, px, pz in b.get('pp', []):
            lx = (px - cx) * ca + (pz - cz) * sa; lz = -(px - cx) * sa + (pz - cz) * ca
            info += [S(k, t_), S(k, n_), S(k, ch_), S(k, '%d,%d' % (math.floor((lx + gx * CELLM / 2) / CELLM), math.floor((lz + gz * CELLM / 2) / CELLM)))]
    while info and info[-1] == 0: info.pop()
    if 'lm' in b or info: rec.append(b.get('lm', 0))
    if info: rec.append(info); stats['tagged'] += 1
    if b.get('sub'): stats['sub_' + b['sub']] += 1
    tiles[k]['b'].append(rec); tiles[k]['bi'].append(b['sid']); stats['grid'] += 1; stats['struct_' + STRUCT_NAME[b['s']]] += 1
# house plots from stage 7: hp = [arch, x_dm, z_dm, y_cm, ang_mrad, W_dm, D_dm, seed, flags, verge_dm] (tile-local), plus a level pad
for p in PL['plots']:
    k = (int(p['x'] // T), int(p['z'] // T))
    if k not in tileset: continue
    if 'bid' in p and C.B[p['bid']]['id'] in EXCLUDE: stats['skip_metro_plot'] += 1; continue
    if wet(p.get('poly')) > 0.3 or ('bid' in p and in_canal(C.B[p['bid']]['p'])): stats['skip_water_plot'] += 1; continue   # (its house in a canal)
    tiles[k]['hp'].append([int(p['arch']), int(round((p['x'] - k[0] * T) * 10)), int(round((p['z'] - k[1] * T) * 10)), int(round(p['y'] * 100)),
                           int(round(p['ang'] * 1000)), int(round(p['W'] * 10)), int(round(p['D'] * 10)), int(p['seed']), int(p['flags']), int(round(p.get('verge', 0) * 10))])
    tiles[k]['hi'].append('h' + C.B[p['bid']]['sid'])                       # a plot is its house's: h + the house's id
    if p.get('poly') is not None: pads.append((p['poly'], float(p['y'])))
    stats['plot'] += 1
pickle.dump({k: {a: v for a, v in d.items() if v and (a != 'bs' or len(v) > 1)} for k, d in tiles.items()}, open(os.path.join(BUILD, 's8_buildings_tiles.pkl'), 'wb'))
pickle.dump(pads, open(os.path.join(BUILD, 'pads.pkl'), 'wb'))
json.dump({'kinds': [KIND_NAME[i] for i in range(len(KIND_NAME))], 'structs': [STRUCT_NAME[i] for i in range(len(STRUCT_NAME))], 'archetypes': PL.get('arch', []), 'stats': dict(stats), 'by_family': dict(fam_count)}, open(os.path.join(BUILD, 'building_stats.json'), 'w'), indent=1)
log('buildings', sum(stats[x] for x in ('kit', 'outline')), dict(stats)); 
