"""Census of what OpenStreetMap holds inside the playable boundary: which object types are common enough to deserve a model.
Usage: tools/.venv/bin/python -I tools/world/census.py   ->  world/build/census.json + a printed summary
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collections import Counter, defaultdict
from shapely.geometry import Point, Polygon
from shapely.prepared import prep
from common import *

AREAS, LINES, NODES = load_features()
b = BOUNDARY
BP = prep(Polygon([(b[i], b[i + 1]) for i in range(0, len(b), 2)]))
KEYS = ['amenity', 'shop', 'building', 'highway', 'barrier', 'man_made', 'natural', 'leisure', 'landuse', 'power', 'tourism',
        'historic', 'railway', 'waterway', 'water', 'office', 'healthcare', 'emergency', 'public_transport', 'aeroway',
        'military', 'craft', 'bridge', 'tunnel', 'religion', 'sport', 'advertising', 'playground', 'traffic_calming', 'entrance']
cnt = {'node': defaultdict(Counter), 'line': defaultdict(Counter), 'area': defaultdict(Counter)}
length = defaultdict(float)
for nid, lon, lat, t in NODES:
    x, z = proj(lon, lat)
    if not BP.contains(Point(x, z)): continue
    for k in KEYS:
        if k in t: cnt['node'][k][t[k]] += 1
for oid, pts, t in LINES:
    P = projs(pts)
    if not BP.contains(Point(P[len(P) // 2])): continue
    L = sum(math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) for i in range(len(P) - 1))
    for k in KEYS:
        if k in t:
            cnt['line'][k][t[k]] += 1
            length[k + '=' + t[k]] += L
for oid, fw, rings, t in AREAS:
    P = projs(rings[0][0])
    cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
    if not BP.contains(Point(cx, cz)): continue
    for k in KEYS:
        if k in t: cnt['area'][k][t[k]] += 1
out = {g: {k: dict(c.most_common()) for k, c in d.items()} for g, d in cnt.items()}
out['line_km'] = {k: round(v / 1000, 1) for k, v in sorted(length.items(), key=lambda kv: -kv[1])}
json.dump(out, open(os.path.join(BUILD, 'census.json'), 'w'), ensure_ascii=False, indent=0)
for g in ('node', 'line', 'area'):
    for k in KEYS:
        c = cnt[g].get(k)
        if not c: continue
        top = ', '.join('%s %d' % kv for kv in c.most_common(22))
        print('%s %-12s (%d): %s' % (g, k, sum(c.values()), top))
