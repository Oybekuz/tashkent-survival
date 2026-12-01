"""The compact map data in git (map/data/, see map/data/README.md): the parts of the frozen OpenStreetMap extract and the SRTM
relief that the generator reads, nothing else. Every pipeline stage reads the map through load() (with the map patches
applied by patches.py), the relief through relief() and the power districts through districts().

  tools/.venv/bin/python -I tools/world/mapdata.py --write [features.pkl]   make map/data from the raw extract (tools/extract.py
                                                                        output) and the SRTM tile: only on purpose, it is a new world
  tools/.venv/bin/python -I tools/world/mapdata.py --check [features.pkl]   the compact data gives exactly the raw lists (kept objects)
"""
import glob
import gzip
import json
import os
import pickle
import sys

import numpy as np

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
DIR = os.path.join(ROOT, 'map', 'data')
CELL = 2000.0          # game metres per data file (cells of the map, by an object's first point)
# the only tag keys the generator reads; everything else is left out of map/data. A stage that starts reading another key
# needs it added here and map/data written again (tools/tests/mapkeys_test.mjs fails when a stage reads a key not listed).
KEYS = sorted('aeroway amenity area brand brand:en bridge building building:levels cuisine fuel:cng fuel:lpg healthcare height '
              'highway landuse lanes layer leisure lit military name name:en name:ru name:uz natural office oneway operator place '
              'railway ref service shop sidewalk station subway surface tourism tunnel water waterway width'.split())
E7 = 10_000_000


def _q(v):
    return int(round(v * E7))


def _enc(pts):
    """[(lon, lat), ...] -> [lon7, lat7, dlon, dlat, ...] (first point absolute, then differences)."""
    out, px, py = [], 0, 0
    for i, (lo, la) in enumerate(pts):
        x, y = _q(lo), _q(la)
        out += [x, y] if i == 0 else [x - px, y - py]
        px, py = x, y
    return out


def _dec(a):
    pts, x, y = [], 0, 0
    for i in range(0, len(a), 2):
        x, y = (a[0], a[1]) if i == 0 else (x + a[i], y + a[i + 1])
        pts.append((x / E7, y / E7))
    return pts


def _cellkey(lon, lat):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from common import proj
    x, z = proj(lon, lat)
    return '%d_%d' % (int(x // CELL), int(z // CELL))


# ---------------------------------------------------------------------------------------------------- reading
_cache = None


def load_raw():
    """(areas, lines, nodes) exactly as tools/extract.py made them (for the kept objects), in their original order."""
    global _cache
    if _cache is not None:
        return _cache
    if os.environ.get('MAPDATA_RAW'):        # comparison builds only: every object of the raw extract (tools/extract.py output)
        d = pickle.load(open(os.environ['MAPDATA_RAW'], 'rb'))
        _cache = (d['areas'], d['lines'], d['nodes'])
        return _cache
    A, L, N = [], [], []
    for f in sorted(glob.glob(os.path.join(DIR, 'osm', '*.jsonl'))):
        for line in open(f, encoding='utf-8'):
            o = json.loads(line)
            k, i, t, g = o['k'], o['id'], o['t'], o['g']
            if k == 'a':
                A.append((o['n'], (int(i[1:]), i[0] == 'w', [(_dec(r[0]), [_dec(h) for h in r[1]]) for r in g], t)))
            elif k == 'l':
                L.append((o['n'], (int(i[1:]), _dec(g), t)))
            else:
                lo, la = _dec(g)[0]
                N.append((o['n'], (int(i[1:]), lo, la, t)))
    _cache = tuple([v for _, v in sorted(X, key=lambda e: e[0])] for X in (A, L, N))
    return _cache


def load(log=None):
    """The map the generator builds from: the compact data with the map patches applied (map/patches/*.json)."""
    import patches
    A, L, N = load_raw()
    return patches.apply(A, L, N, log=log)


def relief():
    """The SRTM window the relief stage uses: (heights int16 as float32 array, r0, c0) in the tile's row / column frame."""
    meta = json.load(open(os.path.join(DIR, 'relief.json')))
    raw = gzip.open(os.path.join(DIR, 'relief.i16.gz')).read()
    a = np.frombuffer(raw, dtype='>i2').reshape(meta['rows'], meta['cols']).astype(np.float32)
    return a, meta['r0'], meta['c0']


def districts():
    """The 12 power districts {key: shapely polygon in game coordinates} (drawn by hand from OSM boundary relations)."""
    import shapely
    d = json.load(open(os.path.join(DIR, 'districts.json')))
    return {(int(k) if k.lstrip('-').isdigit() else k): shapely.from_geojson(json.dumps(g)) for k, g in d.items()}


# ---------------------------------------------------------------------------------------------------- writing
def write(src):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from common import BX0, BZ0, BNX, BNZ, BCELL, unproj, proj
    d = pickle.load(open(src, 'rb'))
    # keep what lies on the relief grid (the whole area the generator ever looks at) plus 500 m
    x0, z0, x1, z1 = BX0 - 500, BZ0 - 500, BX0 + (BNX - 1) * BCELL + 500, BZ0 + (BNZ - 1) * BCELL + 500
    # the metro runs past the relief grid (the Sergeli line ends at Sputnik): widen the area to its tracks and stations + 500 m,
    # since the metro stage reads the buildings and streets around them
    mx, mz = [], []
    for oid, pts, t in d['lines']:
        if t.get('railway') == 'subway':
            for lo, la in pts:
                x, z = proj(lo, la)
                if x0 - 3000 <= x <= x1 + 3000 and z0 - 3000 <= z <= z1 + 3000: mx.append(x); mz.append(z)
    if mx:
        x0, z0, x1, z1 = min(x0, min(mx) - 500), min(z0, min(mz) - 500), max(x1, max(mx) + 500), max(z1, max(mz) + 500)

    def near(pts):                  # the object's bounding box overlaps the area (a long road may cross it between its ends)
        xs, zs = zip(*(proj(lo, la) for lo, la in pts))
        return min(xs) <= x1 and max(xs) >= x0 and min(zs) <= z1 and max(zs) >= z0

    def tags(t):
        return {k: t[k] for k in KEYS if k in t}
    cells, kept = {}, [0, 0, 0]

    def put(lon, lat, o):
        cells.setdefault(_cellkey(lon, lat), []).append(o)
    for n, (oid, fw, rings, t) in enumerate(d['areas']):
        tt = tags(t)
        if not tt or not near(rings[0][0]):
            continue
        kept[0] += 1
        put(*rings[0][0][0], {'k': 'a', 'n': n, 'id': ('w' if fw else 'r') + str(oid), 't': tt, 'g': [[_enc(e), [_enc(h) for h in hs]] for e, hs in rings]})
    for n, (oid, pts, t) in enumerate(d['lines']):
        tt = tags(t)
        if not tt or not near(pts):
            continue
        kept[1] += 1
        put(*pts[0], {'k': 'l', 'n': n, 'id': 'w' + str(oid), 't': tt, 'g': _enc(pts)})
    for n, (oid, lo, la, t) in enumerate(d['nodes']):
        tt = tags(t)
        if not tt or not near([(lo, la)]):
            continue
        kept[2] += 1
        put(lo, la, {'k': 'n', 'n': n, 'id': 'n' + str(oid), 't': tt, 'g': _enc([(lo, la)])})
    os.makedirs(os.path.join(DIR, 'osm'), exist_ok=True)
    for f in glob.glob(os.path.join(DIR, 'osm', '*.jsonl')):
        os.remove(f)
    for k, objs in cells.items():
        with open(os.path.join(DIR, 'osm', k + '.jsonl'), 'w', encoding='utf-8') as f:
            for o in sorted(objs, key=lambda o: ('anl'.index(o['k']), o['n'])):
                f.write(json.dumps(o, ensure_ascii=False, separators=(',', ':')) + '\n')
    # relief: the window of the SRTM tile the relief stage crops (same formula as s1_relief.py, before this file existed)
    hgt = np.fromfile(os.path.join(ROOT, 'tools', 'dem', 'N41E069.hgt'), dtype='>i2').reshape(3601, 3601)
    lon_a, lat_a = unproj(BX0, BZ0 + (BNZ - 1) * BCELL)
    lon_b, lat_b = unproj(BX0 + (BNX - 1) * BCELL, BZ0)
    r0, r1 = int((42 - lat_b) * 3600) - 12, int((42 - lat_a) * 3600) + 12
    c0, c1 = int((lon_a - 69) * 3600) - 12, int((lon_b - 69) * 3600) + 12
    win = np.ascontiguousarray(hgt[r0:r1, c0:c1])
    with gzip.GzipFile(os.path.join(DIR, 'relief.i16.gz'), 'wb', mtime=0) as g:
        g.write(win.astype('>i2').tobytes())
    json.dump({'source': 'SRTM 1 arc-second tile N41E069 (public domain), rows r0.. and columns c0.. of the 3601 x 3601 tile',
               'r0': r0, 'c0': c0, 'rows': int(win.shape[0]), 'cols': int(win.shape[1]), 'dtype': 'int16 big-endian, metres'},
              open(os.path.join(DIR, 'relief.json'), 'w'), indent=1)
    # power districts (hand-made shapely polygons, game coordinates)
    import shapely
    dp = os.path.join(ROOT, 'world', 'build', 'districts.pkl')
    if not os.path.exists(dp):        # drawn once by hand; map/data/districts.json is the copy in git from then on
        print('districts: kept map/data/districts.json'); dp = None
    D = pickle.load(open(dp, 'rb')) if dp else {}
    if D: json.dump({str(k): json.loads(shapely.to_geojson(g)) for k, g in D.items()}, open(os.path.join(DIR, 'districts.json'), 'w'), indent=0)
    print('kept areas %d of %d, lines %d of %d, nodes %d of %d; %d cell files' % (kept[0], len(d['areas']), kept[1], len(d['lines']), kept[2], len(d['nodes']), len(cells)))


def check(src):
    d = pickle.load(open(src, 'rb'))
    A, L, N = load_raw()
    ia = {(a[0], a[1]): a for a in d['areas']}; il = {l[0]: l for l in d['lines']}; inn = {n[0]: n for n in d['nodes']}
    bad = 0
    for a in A:
        r = ia[(a[0], a[1])]
        if a[2] != r[2] or any(r[3].get(k) != v for k, v in a[3].items()):
            bad += 1
    for l in L:
        r = il[l[0]]
        if l[1] != r[1] or any(r[2].get(k) != v for k, v in l[2].items()):
            bad += 1
    for n in N:
        r = inn[n[0]]
        if (n[1], n[2]) != (r[1], r[2]) or any(r[3].get(k) != v for k, v in n[3].items()):
            bad += 1
    print('compact data: %d areas, %d lines, %d nodes; %s' % (len(A), len(L), len(N), 'identical to the raw extract' if not bad else '%d DIFFER' % bad))
    return bad == 0


if __name__ == '__main__':
    src = next((a for a in sys.argv[1:] if not a.startswith('--')), os.path.join(ROOT, 'tools', 'cache', 'features.pkl'))
    if '--write' in sys.argv:
        write(src)
    if '--check' in sys.argv or '--write' in sys.argv:
        sys.exit(0 if check(src) else 1)
