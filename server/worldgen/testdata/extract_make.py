# Made testdata/extract.osm.pbf and testdata/extract_want.json.gz (TestExtractLikeOsmium) once, with the Python extract that the
# Go one replaced: objects near the centre from map/data written back as OSM (shared points share a node, way rings start
# elsewhere and half of them run the other way round, every relation's outer rings are split into two open ways, holes are
# closed ways), then tools/extract.py (pyosmium) on that file.
# Run from the project root with a Python that has osmium: python -I server/worldgen/testdata/extract_make.py
import json, os, glob, gzip, math, pickle, subprocess, sys
import osmium
from osmium.osm.mutable import Node, Way, Relation

D = 'server/worldgen/testdata'
LON0, LAT0 = 69.2797, 41.3115
def dec(a):
    out, x, y = [], 0, 0
    for i in range(0, len(a), 2):
        if i == 0: x, y = a[0], a[1]
        else: x += a[i]; y += a[i + 1]
        out.append((x, y))
    return out
def near(p, r=0.006):
    return abs(p[0] / 1e7 - LON0) < r * 1.33 and abs(p[1] / 1e7 - LAT0) < r
objs = []
for f in ['0_0', '0_-1', '-1_0', '-1_-1']:
    for line in open('map/data/osm/%s.jsonl' % f, encoding='utf8'):
        objs.append(json.loads(line))
nid = {}  # (x, y) -> node id
def node(p):
    if p not in nid: nid[p] = 9000000000 + len(nid)
    return nid[p]
nodes, ways, rels = {}, {}, []
wnext = [8000000000]
def newway(pts, tags=None):
    wnext[0] += 1
    ways[wnext[0]] = ([node(p) for p in pts], tags or {})
    return wnext[0]
for o in objs:
    k, i, t = o['k'], o['id'], o['t']
    if k == 'n':
        p = tuple(o['g'])
        if near(p): nodes[int(i[1:])] = (p, t)
    elif k == 'l':
        pts = dec(o['g'])
        if near(pts[0]):
            w = int(i[1:]); old = ways.get(w)
            ways[w] = ([node(p) for p in pts], t)
    elif k == 'a':
        rings = [(dec(r[0]), [dec(h) for h in r[1]]) for r in o['g']]
        if not near(rings[0][0][0]): continue
        if i[0] == 'w':
            o_ = rings[0][0]
            r = int(i[1:]) % len(o_)  # start somewhere else, every other one the other way round
            o_ = o_[r:] + o_[:r]
            if int(i[1:]) % 2: o_ = o_[::-1]
            ways[int(i[1:])] = ([node(p) for p in o_ + [o_[0]]], t)
        else:
            mem = []
            for ext, holes in rings:
                r = len(mem) % len(ext); ext = ext[r:] + ext[:r]
                h = len(ext) // 2
                a, b = ext[:h + 1], ext[h:] + [ext[0]]
                if len(mem) % 2: a = a[::-1]  # one chain of every other relation reversed
                mem.append(('w', newway(a), 'outer')); mem.append(('w', newway(b), 'outer'))
                for hole in holes:
                    if len(mem) % 3 == 0: hole = hole[1:] + hole[:1]
                    mem.append(('w', newway(hole + [hole[0]]), 'inner'))
            rels.append((int(i[1:]), mem, dict(t, type='multipolygon')))
# a few cases of the filters: a crossing node (dropped), a bus stop, a node outside the box, an area=no closed way
x0, y0 = int(LON0 * 1e7), int(LAT0 * 1e7)
nodes[7000000001] = ((x0 + 10, y0 + 10), {'highway': 'crossing'})
nodes[7000000002] = ((x0 + 20, y0 + 20), {'highway': 'bus_stop'})
nodes[7000000003] = ((700000000, y0), {'amenity': 'cafe'})
sq = [(x0 + 1000, y0 + 1000), (x0 + 1300, y0 + 1000), (x0 + 1300, y0 + 1300), (x0 + 1000, y0 + 1300)]
ways[7000000010] = ([node(p) for p in sq + [sq[0]]], {'building': 'yes', 'area': 'no', 'barrier': 'wall'})
pbf = os.path.join(D, 'extract.osm.pbf')
if os.path.exists(pbf): os.remove(pbf)
w = osmium.SimpleWriter(pbf)
allnodes = {v: (p, {}) for p, v in nid.items()}
allnodes.update(nodes)
for i in sorted(allnodes):
    p, t = allnodes[i]
    w.add_node(Node(id=i, location=(p[0] / 1e7, p[1] / 1e7), tags=t, version=1))
for i in sorted(ways):
    w.add_way(Way(id=i, nodes=ways[i][0], tags=ways[i][1], version=1))
for i, mem, t in sorted(rels):
    w.add_relation(Relation(id=i, members=mem, tags=t, version=1))
w.close()
tmp = os.path.join(D, 'extract_want.pkl')
subprocess.run([sys.executable, '-I', 'tools/extract.py', pbf, tmp], check=True)
F = pickle.load(open(tmp, 'rb')); os.remove(tmp)
out = {'nodes': [list(n) for n in F['nodes']], 'lines': [[l[0], [list(p) for p in l[1]], l[2]] for l in F['lines']],
       'areas': [[a[0], a[1], [[[list(p) for p in r[0]], [[list(p) for p in h] for h in r[1]]] for r in a[2]], a[3]] for a in F['areas']]}
with gzip.open(os.path.join(D, 'extract_want.json.gz'), 'wt', encoding='utf8') as f: json.dump(out, f)
print('pbf', os.path.getsize(pbf), 'bytes;', len(F['nodes']), 'nodes', len(F['lines']), 'lines', len(F['areas']), 'areas',
      sum(1 for a in F['areas'] if not a[1]), 'from relations')
