"""Stage 11 — aprons: the free ground in front of cafes and supermarkets, for cafe terraces and small car parks (owner, 2026-12-03).
Runs on the packed tiles (after pack and metro), so it sees every tile's roads, pavements, buildings, plots, trees and street
furniture, also across tile borders. It does not place anything: the tile builder (public/src/w/apron.js) knows which shop unit
a chain took, where its glass front and its doors are, and lays the tables / parking bays out inside these polygons. Running it
again on the same tiles gives the same output (it replaces its own key).
Usage: tools/.venv/bin/python -I tools/world/s11_aprons.py [--dry]

Tile record (tile JSON key `ap`, one entry per candidate building of the tile's `b` list):
  ap  [b index, terrace polygons, car park polygons]   polygons = [[outer ring, hole, ...], ...] of flat [x, z, ...] tile-local dm
      terrace  free ground: no carriageway, kerb, ariq or verge, no other building, house plot, water, bridge or tunnel cut,
               no tree or street object (with room around it), no car park, no footpath, and not the walking line of a
               pavement (the 1.8 m of pavement next to the street stays clear)
      car park the same, but no pavement or plaza at all (a mapped parking area counts as free)
  Both lie in a ring around the building, as far as 18 m out from any of its sides (a chain's glass front may be on any side;
  the tile builder prefers the street side, +z of its grid), and never inside it.
Candidates: buildings mapped as a cafe / restaurant / fast food / bakery (kind FOOD, or the tags), or named for or holding one
of the chains with a front (Safia, Korzinka, KFC, Evos, ...). The tile builder decides which of them get something.
"""
import os, sys, json, glob, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import shapely
from shapely.geometry import Polygon, LineString, box
from shapely.strtree import STRtree
from common import OUT, T, log, qsorted

TILES_DIR = os.path.join(OUT, 'tiles')
CELLM = 1.5
OUT_FRONT = 18.0                                      # ring: metres out from every side of the building's grid box
WALK_KEEP = 1.8                                       # pavement next to the street that stays free (the walking line)
TREE_R = [1.0, 1.0, 0.9, 0.8, 0.8, 0.8, 0.7, 0.8, 1.0]   # per tree category: trunk + room
FURN_R = {0: 0.6, 1: 0.6, 2: 0.6, 3: 2.6, 4: 2.6, 5: 0.6, 6: 0.6, 7: 1.3, 8: 0.9, 9: 0.6}
FOOT_CLS = (6, 7, 12)
CHAINS = ('safia', 'korzinka', 'havas', 'kfc', 'evos', 'oqtepa', 'bellissimo', 'feedup', 'maxway', 'look')
NAME_RX = ('safia', 'сафия', 'korzinka', 'корзинка')
FOOD_TAGS = {'cafe', 'restaurant', 'fast_food', 'bakery', 'confectionery', 'pastry', 'ice_cream', 'food_court'}

meta = json.load(open(os.path.join(OUT, 'meta.json')))
KINDS = meta['kinds']
_cache = {}
def tile(k):
    if k not in _cache:
        f = os.path.join(TILES_DIR, '%d_%d.json' % k)
        _cache[k] = json.load(open(f, encoding='utf-8')) if os.path.exists(f) else None
    return _cache[k]

def polys(recs, k, minarea=0.05):
    """[[outer, hole, ...], ...] tile-local dm -> shapely polygons in world metres."""
    ox, oz = k[0] * T, k[1] * T; out = []
    for rec in recs or []:
        rr = [[(r[i] / 10 + ox, r[i + 1] / 10 + oz) for i in range(0, len(r) - 1, 2)] for r in rec]
        if len(rr[0]) < 3: continue
        p = Polygon(rr[0], [h for h in rr[1:] if len(h) >= 3])
        if not p.is_valid: p = p.buffer(0)
        if not p.is_empty and p.area > minarea: out.append(p)
    return out

def frame(r, k):
    """Building record -> (centre x, z in world metres, cos a, sin a, nx, nz, mask)."""
    x, z, _, a, nx, nz = r[0], r[1], r[2], r[3], r[4], r[5]
    mask = np.zeros(nx * nz, np.uint8); o = 0; v = 0
    for n in r[11]:
        if v: mask[o:o + n] = 1
        o += n; v ^= 1
    return x / 10 + k[0] * T, z / 10 + k[1] * T, math.cos(a / 1000), math.sin(a / 1000), nx, nz, mask

def to_world(F, lx, lz):
    """Building-grid metres (0..nx*1.5, 0..nz*1.5; +z = front) -> world."""
    cx, cz, ca, sa, nx, nz, _ = F
    ux, uz = lx - nx * CELLM / 2, lz - nz * CELLM / 2
    return cx + ux * ca - uz * sa, cz + ux * sa + uz * ca

def footprint(F):
    cx, cz, ca, sa, nx, nz, mask = F; rects = []
    for j in range(nz):
        i = 0
        while i < nx:
            if not mask[i + j * nx]: i += 1; continue
            i0 = i
            while i < nx and mask[i + j * nx]: i += 1
            rects.append(Polygon([to_world(F, x, z) for x, z in ((i0 * CELLM, j * CELLM), (i * CELLM, j * CELLM), (i * CELLM, (j + 1) * CELLM), (i0 * CELLM, (j + 1) * CELLM))]))
    return shapely.union_all(rects) if rects else Polygon()

def candidate(r, bs):
    info = r[13] if len(r) > 13 and isinstance(r[13], list) else None
    s = lambda i: (bs[info[i]] if info and i < len(info) and info[i] < len(bs) else '') or ''
    name = (s(0) + ' ' + s(2)).lower(); tag = s(1)
    if KINDS[r[9]] == 'FOOD' or tag in FOOD_TAGS or any(n in name for n in NAME_RX): return True
    if info and len(info) > 5:
        for i in range(5, len(info) - 3, 4):
            if s(i) in FOOD_TAGS or s(i + 2) in CHAINS: return True
    return False

# ---------------------------------------------------------------- candidates
keys = sorted(tuple(int(v) for v in os.path.basename(f)[:-5].split('_')) for f in glob.glob(os.path.join(TILES_DIR, '*.json')))
cands = []                                      # (tile, b index, frame, band)
for k in keys:
    d = tile(k)
    if not d or not d.get('b'): continue
    bs = d.get('bs', [''])
    for bi, r in enumerate(d['b']):
        if not candidate(r, bs): continue
        F = frame(r, k); nx, nz = F[4], F[5]
        band = Polygon([to_world(F, x, z) for x, z in ((-OUT_FRONT, -OUT_FRONT), (nx * CELLM + OUT_FRONT, -OUT_FRONT), (nx * CELLM + OUT_FRONT, nz * CELLM + OUT_FRONT), (-OUT_FRONT, nz * CELLM + OUT_FRONT))])
        cands.append((k, bi, F, band))
log('candidates', len(cands))
# drop the tile cache of tiles nobody needs (only those within 160 m of a candidate's band are read again)
need, needB = set(), set()                      # buildings are stored in the tile of their middle and may reach far into the next one
for k, _, _, band in cands:
    for m, S in ((0.0, need), (160.0, needB)):
        x0, z0, x1, z1 = band.buffer(m).bounds if m else band.bounds
        for tx in range(int(x0 // T), int(x1 // T) + 1):
            for tz in range(int(z0 // T), int(z1 // T) + 1): S.add((tx, tz))
for k in list(_cache):
    if k not in needB: del _cache[k]

# ---------------------------------------------------------------- obstacles of the needed tiles (world metres)
G = {n: [] for n in ('road', 'walk', 'plaza', 'park', 'foot', 'hard', 'bld')}
OWN = {}                                        # (tile, b index) -> its entry in G['bld'] (the candidate's own body keeps a smaller gap)
pts, rad = [], []
for k in sorted(needB):
    d = tile(k)
    if not d: continue
    ox, oz = k[0] * T, k[1] * T
    for bi, r in enumerate(d.get('b', [])): OWN[(k, bi)] = len(G['bld']); G['bld'].append(footprint(frame(r, k)).buffer(0.6, quad_segs=2))
    for b in d.get('br', []):                   # bridges too: a whole bridge is stored in the tile of its middle
        P = b[7]
        if len(P) >= 8: G['hard'].append(LineString([(P[i] / 10 + ox, P[i + 1] / 10 + oz) for i in range(0, len(P) - 3, 4)]).buffer(b[1] / 20 + 3.0, quad_segs=2))
    if k not in need: continue                  # farther tiles: only their buildings and bridges
    for key in ('sa', 'sb', 'sd', 'sk', 'sq', 'sv'): G['road'] += polys(d.get(key), k)
    G['walk'] += polys(d.get('sw'), k); G['plaza'] += polys(d.get('pp'), k); G['park'] += polys(d.get('pa'), k)
    G['hard'] += [p.buffer(0.5) for p in polys(d.get('rs'), k)]
    for r in d.get('r', []):
        if r[0] in FOOT_CLS and len(r[5]) >= 6:
            G['foot'].append(LineString([(r[5][i] / 10 + ox, r[5][i + 1] / 10 + oz) for i in range(0, len(r[5]) - 2, 3)]).buffer(r[1] / 20 + 0.5, quad_segs=2))
    for w in d.get('w', []):
        rr = [[(g[i] / 10 + ox, g[i + 1] / 10 + oz) for i in range(0, len(g) - 2, 3)] for g in w[2:]]
        if len(rr[0]) >= 3:
            p = Polygon(rr[0], [h for h in rr[1:] if len(h) >= 3]); p = p if p.is_valid else p.buffer(0)
            if not p.is_empty: G['hard'].append(p.buffer(1.0))
    for t in d.get('rt', []):
        P = t[6]
        if len(P) >= 16: G['hard'].append(LineString([(P[i] / 10 + ox, P[i + 1] / 10 + oz) for i in range(0, len(P) - 7, 8)]).buffer(t[2] / 10 + 1.5, quad_segs=2))
    for r in d.get('bx', []):
        ring = r[5]; pr = [(ring[i] / 10 + ox, ring[i + 1] / 10 + oz) for i in range(0, len(ring) - 1, 2)]
        if len(pr) >= 3: G['bld'].append(Polygon(pr).buffer(0.6, quad_segs=2))
    for p in d.get('hp', []):
        cx, cz, a, W, D = p[1] / 10 + ox, p[2] / 10 + oz, p[4] / 1000, p[5] / 10 + 0.6, p[6] / 10 + 0.6
        ca, sa = math.cos(a), math.sin(a)
        G['bld'].append(Polygon([(cx + u * ca - v * sa, cz + u * sa + v * ca) for u, v in ((-W / 2, -D / 2), (W / 2, -D / 2), (W / 2, D / 2), (-W / 2, D / 2))]))
    t = d.get('t', [])
    for i in range(0, len(t) - 3, 4):
        if 0 <= t[i] < len(TREE_R): pts.append((t[i + 1] / 10 + ox, t[i + 2] / 10 + oz)); rad.append(TREE_R[t[i]])
    f = d.get('f', [])
    for i in range(0, len(f) - 3, 4): pts.append((f[i + 1] / 10 + ox, f[i + 2] / 10 + oz)); rad.append(FURN_R.get(f[i], 0.8))
TR = {n: (STRtree(v) if v else None) for n, v in G.items()}
PT = shapely.points(pts) if pts else None; PTR = STRtree(PT) if pts else None; RAD = np.asarray(rad)
log('obstacles', {n: len(v) for n, v in G.items()}, 'points', len(pts))

def near(name, g, skip=-1):
    tr = TR[name]
    if tr is None: return Polygon()
    idx = [i for i in qsorted(tr, g, predicate='intersects') if i != skip]
    return shapely.union_all([G[name][i] for i in idx]) if len(idx) else Polygon()

def rings_dm(g, k):
    out = []
    for p in (g.geoms if hasattr(g, 'geoms') else [g]):
        if p.geom_type != 'Polygon' or p.area < 2.0: continue
        p = p.simplify(0.05)
        if p.is_empty or p.geom_type != 'Polygon': continue
        rec = [[int(round((v - o) * 10)) for xy in list(p.exterior.coords)[:-1] for v, o in zip(xy, (k[0] * T, k[1] * T))]]
        rec += [[int(round((v - o) * 10)) for xy in list(h.coords)[:-1] for v, o in zip(xy, (k[0] * T, k[1] * T))] for h in p.interiors if Polygon(h).area > 0.2]
        out.append(rec)
    return out

# ---------------------------------------------------------------- per candidate
res = {}
area_t = area_c = 0.0
for k, bi, F, band in cands:
    own = footprint(F).buffer(0.25, join_style='mitre')
    road = near('road', band)
    walk = near('walk', band); plaza = near('plaza', band); park = near('park', band)
    keep = walk.intersection(road.buffer(WALK_KEEP, quad_segs=2)) if not walk.is_empty and not road.is_empty else Polygon()
    blocked = [road.buffer(0.3, quad_segs=2), near('foot', band), near('hard', band), near('bld', band, OWN.get((k, bi), -1)), own, keep]
    if PTR is not None:
        hit = qsorted(PTR, band.buffer(3.0), predicate='intersects')
        if len(hit): blocked.append(shapely.union_all(shapely.buffer(PT[hit], RAD[hit], quad_segs=3)))
    obst = shapely.union_all([g for g in blocked if not g.is_empty])
    free = band.difference(obst)
    terr = free.difference(park) if not park.is_empty else free
    car = free.difference(shapely.union_all([walk, plaza])) if not (walk.is_empty and plaza.is_empty) else free
    t, c = rings_dm(terr, k), rings_dm(car, k)
    if t or c:
        res.setdefault(k, []).append([bi, t, c]); area_t += terr.area; area_c += car.area
log('aprons', sum(len(v) for v in res.values()), 'buildings; terrace area %.0f m2, car park area %.0f m2' % (area_t, area_c))

# ---------------------------------------------------------------- write (only tiles whose `ap` changes)
if '--dry' not in sys.argv:
    nw = 0
    for k in keys:
        f = os.path.join(TILES_DIR, '%d_%d.json' % k)
        new = res.get(k)
        d = _cache.get(k) if k in _cache else None
        if new is None and d is None: continue                      # not a candidate tile and not read: it has no `ap`
        d = d if d is not None else tile(k)
        if d is None or d.get('ap') == new: continue
        if new is None: d.pop('ap', None)
        else: d['ap'] = new
        open(f, 'w', encoding='utf-8').write(json.dumps(d, separators=(',', ':'), ensure_ascii=False)); nw += 1
    log('tiles written', nw)
