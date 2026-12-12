"""Writes s11_geos.json: what shapely (GEOS) returns for the buffers and topology preserving simplifications the aprons and
the overview make (s11geos.go, s11simplify.go): polygons and footprint-like unions buffered with round joins (2 and 16
segments per quarter) or mitred, lines buffered with round caps, noisy polygons with holes simplified.
  tools/.venv/bin/python -I server/worldgen/testdata/s11_geos.py"""
import json, math, os, random
import shapely
from shapely.geometry import Polygon, LineString

random.seed(5)
cases = []

def geo(g):
    out = []
    for p in (g.geoms if hasattr(g, 'geoms') else [g]):
        if p.is_empty: continue
        out.append([list(map(list, p.exterior.coords))[:-1]] + [list(map(list, h.coords))[:-1] for h in p.interiors])
    return out

def randpoly(n, r, cx, cy, noise):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = r * (1 + noise * (random.random() - 0.5))
        pts.append((round(cx + rr * math.cos(a), 3), round(cy + rr * math.sin(a), 3)))
    return pts[::-1] if random.random() < 0.5 else pts

for it in range(150):
    kind = it % 5
    if kind == 0:
        p = Polygon(randpoly(random.randint(4, 30), random.uniform(2, 20), random.uniform(-50, 50), random.uniform(-50, 50), random.uniform(0, 1)))
        if not p.is_valid: continue
        d = random.choice([0.3, 0.6, 1.0, 1.8, 3.0]); q = random.choice([2, 16])
        cases.append({'k': 'poly', 'in': geo(p), 'd': d, 'q': q, 'mitre': False, 'out': geo(p.buffer(d, quad_segs=q))})
    elif kind == 1:                     # building footprints: rows of 1.5 m cells, rotated
        a = random.uniform(-3, 3); ca, sa = math.cos(a), math.sin(a)
        nx, nz = random.randint(2, 10), random.randint(2, 10)
        rects = []
        for j in range(nz):
            i0 = random.randint(0, nx - 2); i1 = random.randint(i0 + 1, nx)
            pts = [(x * 1.5, z * 1.5) for x, z in ((i0, j), (i1, j), (i1, j + 1), (i0, j + 1))]
            rects.append(Polygon([(10 + x * ca - z * sa, 5 + x * sa + z * ca) for x, z in pts]))
        u = shapely.union_all(rects)
        if u.geom_type != 'Polygon': continue
        if random.random() < 0.5:
            cases.append({'k': 'poly', 'in': geo(u), 'd': 0.25, 'q': 16, 'mitre': True, 'out': geo(u.buffer(0.25, join_style='mitre'))})
        else:
            cases.append({'k': 'poly', 'in': geo(u), 'd': 0.6, 'q': 2, 'mitre': False, 'out': geo(u.buffer(0.6, quad_segs=2))})
    elif kind == 2:
        x = y = 0; pts = []
        for i in range(random.randint(2, 12)):
            x += random.uniform(-10, 10); y += random.uniform(-10, 10); pts.append((round(x, 3), round(y, 3)))
        d = random.choice([0.5, 1.0, 3.0, 5.0, 12.0])
        cases.append({'k': 'line', 'in': [list(map(list, pts))], 'd': d, 'q': 2, 'mitre': False, 'out': geo(LineString(pts).buffer(d, quad_segs=2))})
    elif kind == 3:
        sh = randpoly(random.randint(8, 40), 30, 0, 0, 0.3)
        hs = [randpoly(random.randint(3, 12), random.uniform(0.5, 4), random.uniform(-15, 15), random.uniform(-15, 15), 0.5) for _ in range(random.randint(0, 4))]
        p = Polygon(sh, hs)
        if not p.is_valid: continue
        d = random.choice([0.3, 1.0, 2.0])
        cases.append({'k': 'poly', 'in': geo(p), 'd': d, 'q': 2, 'mitre': False, 'out': geo(p.buffer(d, quad_segs=2))})
    else:
        sh = randpoly(random.randint(20, 120), 30, 0, 0, random.uniform(0.002, 0.05))
        hs = [randpoly(random.randint(12, 30), random.uniform(0.8, 4), random.uniform(-15, 15), random.uniform(-15, 15), 0.05) for _ in range(random.randint(0, 4))]
        p = Polygon(sh, hs)
        if not p.is_valid: continue
        tol = random.choice([0.05, 0.3, 0.5])
        cases.append({'k': 'tps', 'in': geo(p), 'd': tol, 'out': geo(p.simplify(tol))})

json.dump(cases, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 's11_geos.json'), 'w'), separators=(',', ':'))
print(len(cases), 'cases')
