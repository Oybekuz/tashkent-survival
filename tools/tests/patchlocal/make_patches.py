# (tools/tests/patchlocal/run.sh) test patches near the centre: remove one building, reshape another, add a school in a park and a lane to it
import sys, json, os
sys.path.insert(0, 'tools/world')
import mapdata
from common import proj, unproj
from shapely.geometry import Polygon
A, L, N = mapdata.load_raw()
cx, cz = proj(69.2797, 41.3115)
bs = []; park = None
for oid, fw, rings, t in A:
    x, z = proj(*rings[0][0][0])
    d = (x - cx) ** 2 + (z - cz) ** 2
    if d > 1200 ** 2: continue
    if fw and t.get('building') == 'yes' and len(rings) == 1: bs.append((d, oid, rings[0][0], t))
    if fw and t.get('leisure') == 'park' and park is None:
        p = Polygon([proj(*q) for q in rings[0][0]])
        if p.area > 20000: park = (oid, p)
bs.sort()
rm, rs = bs[5], bs[9]
ring = rs[2]; mx = sum(q[0] for q in ring[:-1]) / (len(ring) - 1); my = sum(q[1] for q in ring[:-1]) / (len(ring) - 1)
grown = [[mx + (q[0] - mx) * 1.3, my + (q[1] - my) * 1.3] for q in ring]
c = park[1].representative_point()
sq = [unproj(c.x + dx, c.y + dz) for dx, dz in ((-15, -10), (15, -10), (15, 10), (-15, 10), (-15, -10))]
lane = [unproj(c.x - 15, c.y + 10), unproj(c.x - 15, c.y + 60)]
P = {'patches': [
  {'osm': 'w%d' % rm[1], 'op': 'remove', 'why': 'Test: a demolished building.'},
  {'osm': 'w%d' % rs[1], 'op': 'reshape', 'why': 'Test: the footprint is 30 % larger.', 'geometry': {'type': 'Polygon', 'coordinates': [grown]}},
  {'id': 'x-test-school', 'op': 'add', 'why': 'Test: a new school in a park.', 'tags': {'building': 'school', 'building:levels': '3', 'name': 'Test school'},
   'geometry': {'type': 'Polygon', 'coordinates': [[list(q) for q in sq]]}},
  {'id': 'x-test-lane', 'op': 'add', 'why': 'Test: a lane to the new school.', 'tags': {'highway': 'service'},
   'geometry': {'type': 'LineString', 'coordinates': [list(q) for q in lane]}},
]}
os.makedirs('data/test/patches', exist_ok=True)
json.dump(P, open('data/test/patches/test.json', 'w'), indent=1)
print('remove w%d, reshape w%d, park w%d at %.0f %.0f' % (rm[1], rs[1], park[0], c.x, c.y))
