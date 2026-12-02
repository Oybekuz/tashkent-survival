"""Overview — the map screen's data (public/overview.json) from the map data with its patches, so the map follows map fixes.
Taken over from the first pipeline (build_tiles.py, deleted 2026-12-02), same rules and output:
  roads    [[cls, [x, z, ...]]]   trunk..tertiary (cls 0-3) simplified to 6 m, and runways (cls 9)
  rails    [[x, z, ...]]          rail lines that are not service tracks or in tunnels
  water    [[x, z, ...]]          water areas over 1500 m2, and rivers / canals 6 m or wider (buffered lines)
  green    [[x, z, ...]]          parks, woods, cemeteries over 9000 m2
  labels   [[x, z, name, big]]    places (big: suburbs, districts, towns)
  metro    [[x, z, name]]         subway stations (English names)
  streets  [[x, z, name, cls]]    one label per named main road over 250 m, at its longest piece's middle
Coordinates are whole metres. Run: tools/.venv/bin/python -I tools/world/s10_overview.py
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapely.geometry import Polygon, LineString, Point
from shapely.prepared import prep
from common import ROOT, BOUNDARY, load_features, projs, proj, log

OUT = os.path.join(ROOT, 'public', 'overview.json')
AREAS, LINES, NODES = load_features()
BOUND = Polygon(list(zip(BOUNDARY[0::2], BOUNDARY[1::2])))
BOUNDP = prep(BOUND)
bx0, bz0, bx1, bz1 = BOUND.bounds
def inside(x, z):
    return bx0 <= x <= bx1 and bz0 <= z <= bz1 and BOUNDP.contains(Point(x, z))

def nm(t): return t.get('name') or t.get('name:uz') or t.get('name:en') or t.get('name:ru') or ''
def nm_en(t): return t.get('name:en') or t.get('name') or t.get('name:uz') or t.get('name:ru') or ''
def fnum(s):
    try: return float(str(s).split(';')[0].replace(',', '.').split()[0])
    except Exception: return 0.0
def simp(pts, tol=0.3):
    if len(pts) <= 2: return pts
    return list(LineString(pts).simplify(tol, preserve_topology=False).coords)

ROAD_CLS = {'motorway': 0, 'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3, 'motorway_link': 0, 'trunk_link': 0,
            'primary_link': 1, 'secondary_link': 2, 'tertiary_link': 3}
ROADS = ROAD_CLS.keys() | {'residential', 'unclassified', 'living_street', 'road', 'service', 'pedestrian', 'footway', 'path',
                           'steps', 'cycleway', 'track'}

ov_roads, ov_rails, water_lines = [], [], []
for oid, pts, t in LINES:
    hw = t.get('highway')
    if hw in ROADS and t.get('area') != 'yes':
        P = projs(pts)
        if not any(inside(x, z) for x, z in P[::max(1, len(P) // 6)] + [P[-1]]): continue
        cls = ROAD_CLS.get(hw)
        if cls is not None: ov_roads.append((cls, simp(simp(P), 6.0), nm(t)))
        continue
    if t.get('aeroway') == 'runway':
        P = simp(projs(pts))
        if inside(*P[0]): ov_roads.append((9, P, 'Runway'))
        continue
    rw = t.get('railway')
    if rw in ('rail', 'light_rail', 'tram', 'narrow_gauge') or (rw == 'subway' and t.get('tunnel') != 'yes' and t.get('layer', '0') not in ('-1', '-2', '-3')):
        if t.get('tunnel') == 'yes': continue
        P = simp(projs(pts))
        if not (inside(*P[0]) or inside(*P[-1])): continue
        if rw != 'tram' and t.get('service') is None: ov_rails.append(simp(P, 6.0))
        continue
    ww = t.get('waterway')
    if ww in ('river', 'canal', 'stream', 'drain', 'ditch') and t.get('tunnel') is None:
        P = projs(pts)
        if not (inside(*P[0]) or inside(*P[-1])): continue
        w = min(fnum(t.get('width', '')) or {'river': 24, 'canal': 9, 'stream': 3.2, 'drain': 2.4, 'ditch': 1.4}[ww], 60)
        if ww in ('river', 'canal') and w >= 6:
            try: water_lines.append(LineString(P).buffer(w / 2, quad_segs=2, cap_style='round', join_style='round'))
            except Exception: pass

def area_kind(t):
    lu, le, na, am = t.get('landuse'), t.get('leisure'), t.get('natural'), t.get('amenity')
    if na == 'water' or lu in ('reservoir', 'basin') or t.get('waterway') in ('riverbank', 'dock') or le == 'swimming_pool' or am == 'fountain': return 'W'
    if na in ('wood', 'scrub') or lu in ('forest', 'orchard', 'vineyard'): return 'G'
    if le in ('park', 'garden', 'golf_course', 'dog_park') or lu in ('grass', 'village_green', 'recreation_ground', 'flowerbed', 'plant_nursery'): return 'G'
    if lu == 'cemetery' or am == 'grave_yard': return 'G'
    return None

ov_water, ov_green = [], []
for oid, from_way, rings, t in AREAS:
    if 'building' in t: continue
    k = area_kind(t)
    if k is None: continue
    for ext, holes in rings:
        P = projs(ext)
        if not any(inside(x, z) for x, z in P[::max(1, len(P) // 8)]): continue
        try:
            g = Polygon(P, [projs(h) for h in holes])
            if not g.is_valid: g = g.buffer(0)
            g = g.simplify(0.5)
            if g.is_empty or g.area < 6: continue
        except Exception:
            continue
        for gg in (g.geoms if g.geom_type == 'MultiPolygon' else [g]):
            if k == 'W' and gg.area > 1500: ov_water.append(gg.simplify(5))
            elif k == 'G' and gg.area > 9000: ov_green.append(gg.simplify(8))
for g in water_lines:
    for gg in (g.geoms if g.geom_type == 'MultiPolygon' else [g]): ov_water.append(gg.simplify(4))

labels, metro = [], []
for nid, lon, lat, t in NODES:
    x, z = proj(lon, lat)
    if not inside(x, z): continue
    rw = t.get('railway')
    if rw == 'station' and (t.get('station') == 'subway' or t.get('subway') == 'yes'): metro.append([round(x), round(z), nm_en(t)])
    pl = t.get('place')
    if pl in ('suburb', 'neighbourhood', 'quarter', 'city_district', 'village', 'town', 'hamlet') and nm(t):
        labels.append([round(x), round(z), nm(t), 1 if pl in ('suburb', 'city_district', 'town') else 0])
for oid, from_way, rings, t in AREAS:
    pl = t.get('place')
    if pl in ('suburb', 'neighbourhood', 'quarter', 'city_district') and nm(t) and 'building' not in t:
        P = projs(rings[0][0]); cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
        if inside(cx, cz): labels.append([round(cx), round(cz), nm(t), 1 if pl in ('suburb', 'city_district') else 0])

def ring_out(g): return [int(round(v)) for xy in list(g.exterior.coords)[:-1] for v in xy]
ov = {
    'roads': [[c, [int(round(v)) for xy in p for v in xy]] for c, p, n in ov_roads],
    'rails': [[int(round(v)) for xy in p for v in xy] for p in ov_rails],
    'water': [ring_out(g) for g in ov_water if g.geom_type == 'Polygon' and not g.is_empty],
    'green': [ring_out(g) for g in ov_green if g.geom_type == 'Polygon' and not g.is_empty],
    'labels': labels, 'metro': metro,
}
seen = {}
for c, p, n in ov_roads:
    if n and c <= 2 and len(p) >= 2:
        L = LineString(p).length
        if n not in seen or L > seen[n][0]:
            m = LineString(p).interpolate(0.5, normalized=True)
            seen[n] = (L, [round(m.x), round(m.y), n, c])
ov['streets'] = [v[1] for v in seen.values() if v[0] > 250]
s = json.dumps(ov, separators=(',', ':'), ensure_ascii=False)
open(OUT, 'w', encoding='utf-8').write(s)
log('overview', {k: len(v) for k, v in ov.items()}, 'MB', round(len(s) / 1e6, 2), '->', os.path.relpath(OUT, ROOT))
