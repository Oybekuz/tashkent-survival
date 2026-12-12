"""Fixture for server/worldgen geometry tests: random shapes and what shapely makes of them (the Go port must agree)."""
import json, random, math, sys
from shapely.geometry import Polygon, LineString, Point, MultiPoint
random.seed(7)
def blob(cx, cy, r, n):
    pts = []
    for i in range(n):
        a = i / n * 2 * math.pi + random.uniform(-0.2, 0.2); rr = r * random.uniform(0.5, 1.0)
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return Polygon(pts)
cases = []
for k in range(200):
    a = blob(random.uniform(-50, 50), random.uniform(-50, 50), random.uniform(5, 40), random.randint(3, 12))
    b = blob(random.uniform(-50, 50), random.uniform(-50, 50), random.uniform(5, 40), random.randint(3, 12))
    l = LineString([(random.uniform(-80, 80), random.uniform(-80, 80)) for _ in range(random.randint(2, 6))])
    p = Point(random.uniform(-80, 80), random.uniform(-80, 80))
    d = random.uniform(0.5, 6)
    s = random.uniform(0, l.length)
    cases.append({
        'a': list(a.exterior.coords), 'b': list(b.exterior.coords), 'l': list(l.coords), 'p': [p.x, p.y], 'd': d, 's': s,
        'union': a.union(b).area, 'inter': a.intersection(b).area, 'diff': a.difference(b).area,
        'buf': a.buffer(d).area, 'bufneg': a.buffer(-d / 3).area, 'bufmitre': a.buffer(d, join_style='mitre').area,
        'lbuf': l.buffer(d).area, 'lbufflat': l.buffer(d, cap_style='flat').area,
        'dist_ab': a.distance(b), 'dist_lp': l.distance(p), 'dist_la': l.distance(a), 'dist_pa': p.distance(a),
        'locate': l.project(p), 'interp': list(l.interpolate(s).coords[0]), 'cent': list(a.centroid.coords[0]),
        'mrr': a.minimum_rotated_rectangle.area, 'hull': a.convex_hull.area, 'simp': a.simplify(2.0).area,
        'contains': a.contains(p), 'intersects': a.intersects(b), 'lclip': l.intersection(a).length,
    })
json.dump(cases, open(sys.argv[1], 'w'))
print(len(cases), 'cases')
