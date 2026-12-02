"""Pack — gathers the vector output of every stage into one JSON per tile plus public/world/meta.json.
Usage: tools/.venv/bin/python -I tools/world/pack_tiles.py

Tile JSON (public/world/tiles/<tx>_<tz>.json); horizontal coordinates are integer decimetres from the tile's north-west corner,
heights are integer centimetres above y = 0:
  w   water:   [kind, cls, [x, z, y, ...] outer ring, [hole], ...]    kind 0 flowing, 1 lake, 2 pond, 3 basin, 4 pool, 5 fountain
  (further keys are added by later stages; each stage documents its own records in tools/world/FORMAT.md)
"""
import os, sys, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import shapely
from shapely.strtree import STRtree
from common import *

tiles = {t: {} for t in TILES}

def ring_xzy(coords, tx, tz, yfn):
    c = np.asarray(coords)[:-1]
    y = yfn(c[:, 0], c[:, 1])
    out = []
    for (x, z), yy in zip(c, np.broadcast_to(y, (len(c),))):
        out += [int(round((x - tx * T) * 10)), int(round((z - tz * T) * 10)), int(round(float(yy) * 100))]
    return out

def each_tile_piece(geom):
    x0, z0, x1, z1 = geom.bounds
    for tx in range(int(x0 // T), int(x1 // T) + 1):
        for tz in range(int(z0 // T), int(z1 // T) + 1):
            if (tx, tz) not in tiles: continue
            piece = shapely.clip_by_rect(geom, tx * T, tz * T, (tx + 1) * T, (tz + 1) * T)
            if piece.is_empty: continue
            for p in (piece.geoms if hasattr(piece, 'geoms') else [piece]):
                if p.geom_type == 'Polygon' and p.area > 0.5:
                    yield tx, tz, p

# ---------------------------------------------------------------- stage 2: water
W = pickle.load(open(os.path.join(BUILD, 'water.pkl'), 'rb'))
table = np.load(os.path.join(BUILD, 'water_table8.npy'))
KIND = {'flow': 0, 'lake': 1, 'pond': 2, 'basin': 3, 'pool': 4, 'fountain': 5}
nw = 0
for w in W['water']:
    k = w['kind']
    if k == 'flow':
        bank = W['FLOW'][w['cls']][1]
        yfn = lambda x, z, bank=bank: bilinear(table, BX0, BZ0, BCELL, x, z) - bank
    elif k == 'fountain':
        yfn = lambda x, z: ground(x, z) + 0.35
    else:
        yfn = lambda x, z, lv=w['level']: np.full(len(x), lv)
    for tx, tz, p in each_tile_piece(w['g']):
        p = shapely.segmentize(p, 12.0)
        rec = [KIND[k], w.get('cls', 0), ring_xzy(p.exterior.coords, tx, tz, yfn)]
        for h in p.interiors:
            rec.append(ring_xzy(h.coords, tx, tz, yfn))
        tiles[(tx, tz)].setdefault('w', []).append(rec); nw += 1
log('water pieces', nw)

# ---------------------------------------------------------------- later stages register here
for name in ('s3_roads_tiles.pkl', 's5_street_tiles.pkl', 's6_objects_tiles.pkl', 's8_buildings_tiles.pkl'):
    fp = os.path.join(BUILD, name)
    if not os.path.exists(fp): continue
    for t, rec in pickle.load(open(fp, 'rb')).items():
        if t in tiles:
            for key, v in rec.items(): tiles[t][key] = v
    log('merged', name)

# ---------------------------------------------------------------- open cuts of road tunnel ramps: no trees or street furniture
# in the trench or on the slabs beside it (the ground there is carved; see bake_terrain.py)
cp = os.path.join(BUILD, 'roadcuts.pkl')
if os.path.exists(cp):
    FOOT = pickle.load(open(cp, 'rb'))['foot']
    if FOOT:
        fu = shapely.union_all(FOOT); nd = 0
        x0, z0, x1, z1 = fu.bounds
        for (tx, tz), td in tiles.items():
            if (tx + 1) * T < x0 or tx * T > x1 or (tz + 1) * T < z0 or tz * T > z1: continue
            g = shapely.clip_by_rect(fu, tx * T - 2, tz * T - 2, (tx + 1) * T + 2, (tz + 1) * T + 2)
            if g.is_empty: continue
            for key in ('t', 'f'):
                a = td.get(key)
                if not a: continue
                v = np.asarray(a).reshape(-1, 4)
                hit = shapely.contains_xy(g, v[:, 1] / 10 + tx * T, v[:, 2] / 10 + tz * T)
                if hit.any(): td[key] = v[~hit].ravel().tolist(); nd += int(hit.sum())
            for key in ('pa', 'pp'):                           # paved areas (stage 5) would be drawn on the carved ground: cut them back
                if not td.get(key): continue
                keep = []
                for rec in td[key]:
                    rr = [[(rg[i] / 10 + tx * T, rg[i + 1] / 10 + tz * T) for i in range(0, len(rg), 2)] for rg in rec]
                    try:
                        poly = shapely.Polygon(rr[0], rr[1:]).buffer(0)
                    except Exception:
                        keep.append(rec); continue
                    if not poly.intersects(g): keep.append(rec); continue
                    rest = poly.difference(g); nd += 1
                    for p in (rest.geoms if hasattr(rest, 'geoms') else [rest]):
                        if p.geom_type != 'Polygon' or p.area < 0.3: continue
                        out = [[int(round((v - o) * 10)) for xy in list(p.exterior.coords)[:-1] for v, o in zip(xy, (tx * T, tz * T))]]
                        out += [[int(round((v - o) * 10)) for xy in list(h.coords)[:-1] for v, o in zip(xy, (tx * T, tz * T))] for h in p.interiors]
                        keep.append(out)
                td[key] = keep
        log('trees / street objects / paved areas cut back in open cuts', nd)

# ---------------------------------------------------------------- power districts: 16 m raster per tile, run-length coded
# dz = [value, count, value, count, ...] over 16 x 16 cells, row-major (z rows); value = index into meta.districts (0 = outskirts)
DNAMES = ['Outskirts']
import mapdata
DIST = mapdata.districts()            # map/data/districts.json (drawn by hand from OSM boundary relations)
if DIST:
    order = sorted(DIST)
    DNAMES += order
    DC = 16; NC = int(T // DC)
    cc = (np.arange(NC) + 0.5) * DC
    gx, gz = np.meshgrid(cc, cc)
    for (tx, tz), td in tiles.items():
        val = np.zeros(NC * NC, np.uint8)
        px, pz = (gx + tx * T).ravel(), (gz + tz * T).ravel()
        for di, name in enumerate(order):
            g = DIST[name]
            x0, z0, x1, z1 = g.bounds
            if x1 < px.min() or x0 > px.max() or z1 < pz.min() or z0 > pz.max(): continue
            val[shapely.contains_xy(g, px, pz)] = di + 1
        rle = []; cur = int(val[0]); n = 0
        for v in val:
            if v != cur: rle += [cur, n]; cur = int(v); n = 0
            n += 1
        rle += [cur, n]
        td['dz'] = rle
    log('district rasters', len(tiles))

total = 0
for (tx, tz), td in tiles.items():
    s = json.dumps(td, separators=(',', ':'), ensure_ascii=False)
    open(os.path.join(OUT, 'tiles', '%d_%d.json' % (tx, tz)), 'w', encoding='utf-8').write(s)
    total += len(s)
m1 = json.load(open(os.path.join(ROOT, 'data', 'meta.json')))
bs = json.load(open(os.path.join(BUILD, 'building_stats.json'))) if os.path.exists(os.path.join(BUILD, 'building_stats.json')) else {}
meta = {'version': 3, 'kinds': bs.get('kinds', []), 'structs': bs.get('structs', []), 'archetypes': bs.get('archetypes', []), 'origin': [LAT0, LON0], 'kx': KX, 'kz': KZ, 'tile': T, 'cell': FCELL, 'bounds': m1['bounds'], 'boundary': m1['boundary'],
        'tiles': [[tx, tz] for tx, tz in TILES], 'spawns': m1['spawns'], 'landmarks': m1['landmarks'], 'districts': DNAMES}
for o in meta['spawns'] + meta['landmarks']:
    o['y'] = round(float(ground(o['x'], o['z'])), 2)
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
log('tiles', len(tiles), 'json MB', round(total / 1e6, 1))
