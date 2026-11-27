"""Pass 2: turn the raw feature cache into game tiles.

Coordinates: game metres, x = east, z = south (three.js style), origin at Amir Timur Square.
Tile data is stored as integer decimetres relative to the tile's north-west corner.
"""
import sys, os, json, math, pickle, time, hashlib, re, shutil
from collections import defaultdict
import numpy as np
import shapely
from shapely.geometry import Polygon, LineString, Point, MultiPolygon, MultiPoint, box
from shapely.strtree import STRtree
from shapely.prepared import prep

SRC, OUT = sys.argv[1], sys.argv[2]
LAT0, LON0 = 41.31115, 69.27970
KX, KZ = 111320.0 * math.cos(math.radians(LAT0)), 110540.0
T = 256.0
BUFFER = 1500.0

def proj(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)

def projs(pts):
    return [proj(a, b) for a, b in pts]

t0 = time.time()
def log(*a):
    print('[%6.1fs]' % (time.time() - t0), *a, flush=True)

d = pickle.load(open(SRC, 'rb'))
AREAS, LINES, NODES = d['areas'], d['lines'], d['nodes']
log('loaded', len(AREAS), len(LINES), len(NODES))

def nm(t):
    return t.get('name') or t.get('name:uz') or t.get('name:en') or t.get('name:ru') or ''

def nm_en(t):
    return t.get('name:en') or t.get('name') or t.get('name:uz') or t.get('name:ru') or ''

# ------------------------------------------------------------------ boundary
ring_pts = []
for oid, pts, t in LINES:
    if t.get('highway') in ('trunk', 'motorway', 'primary') and t.get('ref') == 'D001':  # Toshkent halqa avtomobil yo'li (big ring road)
        ring_pts.extend(projs(pts))
hull = MultiPoint(ring_pts).convex_hull
BOUND = hull.buffer(BUFFER, quad_segs=6).simplify(40)
BOUNDP = prep(BOUND)
bx0, bz0, bx1, bz1 = BOUND.bounds
log('ring hull km2', round(hull.area / 1e6, 1), 'playable km2', round(BOUND.area / 1e6, 1), 'bounds', [round(v) for v in BOUND.bounds])

def inside(x, z):
    if not (bx0 <= x <= bx1 and bz0 <= z <= bz1): return False
    return BOUNDP.contains(Point(x, z))

# ------------------------------------------------------------------ kinds
K_HOUSE, K_APT, K_GROCERY, K_FOOD, K_MED, K_POLICE, K_HARDWARE, K_INDUSTRIAL, K_SCHOOL, K_OFFICE, K_RETAIL, \
    K_FUEL, K_RELIGIOUS, K_HOTEL, K_FIRE, K_CULTURE, K_SHED, K_TRANSPORT, K_CANOPY, K_CONSTRUCTION, K_MALL, K_GUNSHOP = range(22)
S_HOUSE, S_BLOCK, S_PUBLIC, S_INDUSTRIAL, S_SMALL, S_CANOPY, S_CONSTRUCTION = range(7)

AMENITY = {}
for k in ('police',): AMENITY[k] = K_POLICE
for k in ('fire_station',): AMENITY[k] = K_FIRE
for k in ('hospital', 'clinic', 'doctors', 'dentist', 'pharmacy', 'veterinary'): AMENITY[k] = K_MED
for k in ('school', 'kindergarten', 'university', 'college', 'library', 'language_school', 'music_school', 'driving_school'): AMENITY[k] = K_SCHOOL
for k in ('restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream', 'nightclub', 'canteen'): AMENITY[k] = K_FOOD
for k in ('marketplace',): AMENITY[k] = K_GROCERY
for k in ('fuel',): AMENITY[k] = K_FUEL
for k in ('bank', 'townhall', 'courthouse', 'embassy', 'post_office', 'public_building', 'community_centre', 'bureau_de_change'): AMENITY[k] = K_OFFICE
for k in ('place_of_worship',): AMENITY[k] = K_RELIGIOUS
for k in ('theatre', 'cinema', 'arts_centre'): AMENITY[k] = K_CULTURE
for k in ('car_wash', 'car_rental'): AMENITY[k] = K_HARDWARE
for k in ('bus_station',): AMENITY[k] = K_TRANSPORT
SHOP = {}
for k in ('supermarket', 'convenience', 'bakery', 'butcher', 'greengrocer', 'kiosk', 'alcohol', 'beverages', 'confectionery', 'pastry', 'deli', 'dairy', 'seafood', 'tea', 'coffee', 'general', 'farm', 'spices', 'nuts', 'water'): SHOP[k] = K_GROCERY
for k in ('doityourself', 'hardware', 'car_repair', 'car_parts', 'tyres', 'trade', 'electrical', 'paint', 'motorcycle', 'agrarian', 'garden_centre', 'bicycle', 'building_materials', 'car', 'tools'): SHOP[k] = K_HARDWARE
for k in ('chemist', 'optician', 'medical_supply'): SHOP[k] = K_MED
for k in ('mall', 'department_store'): SHOP[k] = K_MALL
for k in ('hunting', 'weapons', 'outdoor', 'fishing', 'military_surplus'): SHOP[k] = K_GUNSHOP
BUILD = {}
for k in ('house', 'detached', 'semidetached_house', 'bungalow', 'terrace', 'hut', 'cabin', 'farm'): BUILD[k] = (K_HOUSE, S_HOUSE)
for k in ('apartments', 'dormitory'): BUILD[k] = (K_APT, S_BLOCK)
for k in ('retail', 'kiosk'): BUILD[k] = (K_RETAIL, S_PUBLIC)
for k in ('supermarket',): BUILD[k] = (K_GROCERY, S_PUBLIC)
for k in ('commercial', 'office', 'government', 'public', 'civic'): BUILD[k] = (K_OFFICE, S_PUBLIC)
for k in ('industrial', 'warehouse', 'manufacture', 'hangar', 'factory'): BUILD[k] = (K_INDUSTRIAL, S_INDUSTRIAL)
for k in ('school', 'university', 'college', 'kindergarten'): BUILD[k] = (K_SCHOOL, S_PUBLIC)
for k in ('hospital',): BUILD[k] = (K_MED, S_PUBLIC)
for k in ('mosque', 'church', 'cathedral', 'chapel', 'religious', 'synagogue', 'temple'): BUILD[k] = (K_RELIGIOUS, S_PUBLIC)
for k in ('hotel',): BUILD[k] = (K_HOTEL, S_BLOCK)
for k in ('garage', 'garages', 'shed', 'carport', 'greenhouse', 'service', 'toilets', 'guardhouse'): BUILD[k] = (K_SHED, S_SMALL)
for k in ('roof',): BUILD[k] = (K_CANOPY, S_CANOPY)
for k in ('construction',): BUILD[k] = (K_CONSTRUCTION, S_CONSTRUCTION)
for k in ('train_station', 'transportation'): BUILD[k] = (K_TRANSPORT, S_PUBLIC)
for k in ('stadium', 'sports_hall', 'museum', 'theatre', 'sports_centre'): BUILD[k] = (K_CULTURE, S_PUBLIC)
for k in ('fire_station',): BUILD[k] = (K_FIRE, S_PUBLIC)

PRIORITY = [K_GUNSHOP, K_POLICE, K_FIRE, K_MALL, K_MED, K_GROCERY, K_HARDWARE, K_FUEL, K_FOOD, K_HOTEL, K_SCHOOL, K_RETAIL,
            K_CULTURE, K_TRANSPORT, K_OFFICE, K_RELIGIOUS]
PRI = {k: i for i, k in enumerate(PRIORITY)}

def use_kind(t):
    """Ground-floor use implied by POI-style tags (None if nothing specific)."""
    a = t.get('amenity')
    if a in AMENITY: return AMENITY[a]
    s = t.get('shop')
    if s:
        return SHOP.get(s, K_RETAIL)
    tr = t.get('tourism')
    if tr in ('hotel', 'hostel', 'guest_house', 'motel', 'apartment'): return K_HOTEL
    if tr in ('museum', 'gallery'): return K_CULTURE
    if 'healthcare' in t: return K_MED
    if 'military' in t: return K_POLICE
    if 'office' in t: return K_OFFICE
    l = t.get('leisure')
    if l in ('sports_centre', 'stadium', 'fitness_centre', 'sauna', 'sports_hall'): return K_CULTURE
    return None

def h32(*a):
    return int(hashlib.md5(('|'.join(str(x) for x in a)).encode()).hexdigest()[:8], 16)

def fnum(s):
    try:
        return float(re.match(r'\s*([0-9.]+)', s).group(1))
    except Exception:
        return None

# ------------------------------------------------------------------ landmarks (matched to real OSM geometry)
LANDMARKS = [
    # key, display name, local name, OSM orig id (or None), fallback lat/lon, radius of the "place"
    ('amir_timur', 'Amir Timur Square', 'Amir Temur xiyoboni', None, (41.31115, 69.27970), 150),
    ('hotel_uz', 'Hotel Uzbekistan', "O'zbekiston mehmonxonasi", 44491343, (41.3113, 69.2828), 90),
    ('forums', 'Palace of International Forums', 'Xalqaro anjumanlar saroyi', 44351799, (41.3096, 69.2817), 90),
    ('chimes', 'Tashkent Chimes', 'Toshkent kurantlari', 83581462, (41.3095, 69.2797), 40),
    ('timurid_museum', 'Amir Timur Museum', 'Temuriylar tarixi davlat muzeyi', 31972619, (41.3137, 69.2786), 60),
    ('chorsu', 'Chorsu Bazaar', 'Chorsu bozori', 174498975, (41.3268, 69.2352), 190),
    ('kukeldash', 'Kukeldash Madrasah', "Ko'kaldosh madrasasi", 2324986, (41.3237, 69.2359), 70),
    ('hazrati_imam', 'Hazrati Imam Complex', 'Hazrati Imom majmuasi', 19934455, (41.3377, 69.2408), 150),
    ('minor', 'Minor Mosque', 'Minor masjidi', 4827007, (41.3352, 69.2747), 90),
    ('tv_tower', 'Tashkent TV Tower', 'Toshkent teleminorasi', 325125766, (41.34568, 69.28482), 110),
    ('independence', 'Independence Square', 'Mustaqillik maydoni', 378941212, (41.3152, 69.2687), 230),
    ('navoi', 'Navoi Theater', 'Alisher Navoiy teatri', 31962395, (41.3092, 69.2709), 100),
    ('nest_one', 'Nest One Tower', 'Nest One', 878651866, (41.3119, 69.2508), 80),
    ('hilton', 'Tashkent City - Hilton', 'Hilton Tashkent City', 663102409, (41.3139, 69.2488), 80),
    ('city_mall', 'Tashkent City Mall', 'Tashkent City Mall', 1056268200, (41.3151, 69.2514), 120),
    ('magic_city', 'Magic City', 'Magic City', 1054961278, (41.3047, 69.2432), 190),
    ('station', 'Tashkent North Railway Station', 'Toshkent Shimoliy vokzali', 1345214, (41.2902, 69.2851), 150),
    ('airport', 'Tashkent International Airport', 'Toshkent xalqaro aeroporti', 1144383668, (41.2636, 69.2653), 320),
    ('bunyodkor', 'Milliy Stadium', 'Milliy stadioni (Bunyodkor)', 2413405, (41.2798, 69.2115), 190),
    ('pakhtakor', 'Pakhtakor Stadium', 'Paxtakor markaziy stadioni', 199296733, (41.3154, 69.2591), 170),
    ('humo', 'Humo Arena', 'Humo Arena', 636288920, (41.3076, 69.2510), 120),
    ('oloy', 'Alay Bazaar', 'Oloy bozori', 31961842, (41.3184, 69.2824), 120),
    ('circus', 'Tashkent Circus', 'Toshkent sirki', 2312684, (41.3250, 69.2425), 70),
    ('courage', 'Monument of Courage', 'Jasorat monumenti', 977086249, (41.3238, 69.2722), 60),
    ('tsum', 'TsUM Department Store', 'Toshkent univermagi', 31953937, (41.3079, 69.2687), 70),
    ('romanov', 'Romanov Palace', 'Knyaz Romanov saroyi', 141175715, (41.3143, 69.2703), 50),
    ('senate', 'Senate of Uzbekistan', 'Oliy Majlis Senati', 13478564, (41.3079, 69.2714), 90),
    ('dustlik', "Palace of Peoples' Friendship", "Xalqlar do'stligi saroyi", 528058882, (41.3080, 69.2405), 110),
    ('mega_planet', 'Mega Planet Mall', 'Mega Planet', 103769526, (41.3671, 69.2905), 90),
    ('next_mall', 'Next Mall', 'Next', 294966972, (41.2973, 69.2486), 90),
    ('compass', 'Compass Mall', 'Compass', 637541617, (41.2392, 69.3276), 110),
    ('zoo', 'Tashkent Zoo', "Toshkent hayvonot bog'i", 5519342, (41.3434, 69.3077), 220),
    ('botanical', 'Botanical Garden', "Botanika bog'i", 2529374, (41.3424, 69.3101), 330),
    ('japanese_garden', 'Japanese Garden', "Yapon bog'i", 31963687, (41.3399, 69.2814), 130),
    ('national_park', 'Alisher Navoi National Park', "O'zbekiston milliy bog'i", 32003705, (41.2984, 69.2386), 420),
    ('broadway', 'Broadway (Sayilgoh)', "Sayilgoh ko'chasi", None, (41.3122, 69.2755), 110),
    ('south_station', 'South Railway Station', 'Janubiy vokzal', 140822002, (41.2591, 69.2256), 110),
    ('city_park', 'Tashkent City Park', 'Tashkent City Park', 749136173, (41.3149, 69.2455), 220),
    ('anhor_park', 'Anhor Lokomotiv Park', "Anhor Lokomotiv bog'i", 14642103, (41.3277, 69.2643), 200),
]
LM_BY_ID = {l[3]: l for l in LANDMARKS if l[3]}
lm_geo = {}   # key -> shapely geometry of the matched feature

# ------------------------------------------------------------------ buildings
log('buildings...')
B = []  # dicts
zones = []  # (poly, kind)
for oid, from_way, rings, t in AREAS:
    if oid in LM_BY_ID and oid not in lm_geo and nm(t):
        try:
            g = Polygon(projs(rings[0][0]))
            if not g.is_valid: g = g.buffer(0)
            lm_geo[LM_BY_ID[oid][0]] = g
        except Exception:
            pass
    bt = t.get('building')
    if not bt or bt == 'no':
        continue
    for ext, holes in rings:
        pts = projs(ext)
        cx = sum(p[0] for p in pts) / len(pts); cz = sum(p[1] for p in pts) / len(pts)
        if not inside(cx, cz): continue
        try:
            poly = Polygon(pts)
            if not poly.is_valid:
                poly = poly.buffer(0)
                if poly.geom_type == 'MultiPolygon': poly = max(poly.geoms, key=lambda g: g.area)
            s = poly.simplify(0.35, preserve_topology=False)
            if s.is_valid and not s.is_empty and s.geom_type == 'Polygon' and s.area > poly.area * 0.9:
                poly = s
            if poly.is_empty or poly.geom_type != 'Polygon' or poly.area < 9: continue
            poly = Polygon(poly.exterior)  # courtyards are roofed over
        except Exception:
            continue
        B.append({'p': poly, 't': t, 'id': oid, 'a': poly.area})
log('buildings in boundary', len(B))

polys = [b['p'] for b in B]
tree = STRtree(polys)

# zones (landuse / institution grounds) used to classify untagged buildings
ZONE_LANDUSE = {'industrial': K_INDUSTRIAL, 'commercial': K_OFFICE, 'retail': K_RETAIL, 'military': K_POLICE,
                'education': K_SCHOOL, 'garages': K_SHED, 'railway': K_INDUSTRIAL, 'construction': K_CONSTRUCTION}
zone_polys, zone_kinds, zone_names = [], [], []
for oid, from_way, rings, t in AREAS:
    if 'building' in t: continue
    k = None
    lu = t.get('landuse')
    if lu in ZONE_LANDUSE: k = ZONE_LANDUSE[lu]
    else:
        k = use_kind(t)
        if k is None and t.get('aeroway') == 'aerodrome': k = K_TRANSPORT
    if k is None: continue
    for ext, holes in rings:
        try:
            p = Polygon(projs(ext))
            if not p.is_valid: p = p.buffer(0)
            if p.is_empty: continue
            zone_polys.append(p); zone_kinds.append(k); zone_names.append(nm(t))
        except Exception:
            pass
log('zones', len(zone_polys))
cents = shapely.points([(b['p'].representative_point().x, b['p'].representative_point().y) for b in B])
ztree = STRtree(zone_polys)
zi = ztree.query(cents, predicate='within')
b_zone = {}
for bi, zj in zip(zi[0], zi[1]):
    k = zone_kinds[zj]
    if bi not in b_zone or PRI.get(k, 99) < PRI.get(b_zone[bi][0], 99) or (zone_polys[zj].area < b_zone[bi][2]):
        b_zone[bi] = (k, zone_names[zj], zone_polys[zj].area)

# POIs -> buildings
poi_pts, poi_tags = [], []
for nid, lon, lat, t in NODES:
    k = use_kind(t)
    if k is None: continue
    x, z = proj(lon, lat)
    poi_pts.append((x, z)); poi_tags.append((k, nm(t)))
pi = tree.query(shapely.points(poi_pts), predicate='within')
b_poi = defaultdict(list)
for pj, bi in zip(pi[0], pi[1]):
    b_poi[bi].append(poi_tags[pj])
log('pois attached', len(pi[0]), 'of', len(poi_pts))

def default_levels(kind, struct, area, hid):
    r = (hid % 1000) / 1000.0
    if struct == S_HOUSE: return 2 if (r < 0.18 and area > 70) else 1
    if struct == S_BLOCK: return 9 if r < 0.22 else (5 if r < 0.6 else 4)
    if struct == S_INDUSTRIAL: return 2 if area > 400 else 1
    if struct in (S_SMALL, S_CANOPY): return 1
    if struct == S_CONSTRUCTION: return 2 + int(r * 6)
    if area > 1200: return 2 + int(r * 3)
    return 1 + int(r * 2.4)

kind_count = defaultdict(int)
for bi, b in enumerate(B):
    t, poly, area = b['t'], b['p'], b['a']
    bt = t.get('building')
    hid = h32(b['id'], round(poly.centroid.x), round(poly.centroid.y))
    kind, struct = BUILD.get(bt, (None, None))
    lv = fnum(t.get('building:levels', ''))
    hgt = fnum(t.get('height', ''))
    if lv is None and hgt is not None and hgt > 4: lv = max(1, round(hgt / 3.3))
    if bt == 'residential':
        kind, struct = ((K_HOUSE, S_HOUSE) if (area < 320 and (lv or 1) <= 2) else (K_APT, S_BLOCK))
    name = nm(t)
    uk = use_kind(t)
    # POIs inside the footprint decide what the ground floor is
    pois = b_poi.get(bi)
    if pois:
        pois = sorted(pois, key=lambda p: PRI.get(p[0], 99))
        if uk is None or PRI.get(pois[0][0], 99) < PRI.get(uk, 99):
            uk = pois[0][0]
            if pois[0][1]: name = pois[0][1]
        elif not name and pois[0][1]:
            name = pois[0][1]
    if struct is None:
        # untagged building=yes: infer from shape, floors and surrounding land use
        zone = b_zone.get(bi)
        if area < 28:
            kind, struct = K_SHED, S_SMALL
        else:
            mrr = poly.minimum_rotated_rectangle
            xs, ys = mrr.exterior.coords.xy
            e1 = math.hypot(xs[1] - xs[0], ys[1] - ys[0]); e2 = math.hypot(xs[2] - xs[1], ys[2] - ys[1])
            wid, lng = min(e1, e2), max(e1, e2)
            if lv is not None and lv >= 3:
                kind, struct = K_APT, S_BLOCK
            elif zone and zone[0] == K_INDUSTRIAL and area > 120:
                kind, struct = K_INDUSTRIAL, S_INDUSTRIAL
            elif area < 330:
                kind, struct = K_HOUSE, S_HOUSE
            elif 9 <= wid <= 19 and lng >= 32 and area < 2600 and not (zone and zone[0] in (K_INDUSTRIAL, K_SCHOOL, K_MED, K_POLICE)):
                kind, struct = K_APT, S_BLOCK
            elif area > 1500:
                kind, struct = (K_INDUSTRIAL, S_INDUSTRIAL) if (hid % 3) else (K_OFFICE, S_PUBLIC)
            else:
                kind, struct = (K_HOUSE, S_HOUSE) if area < 520 else (K_OFFICE, S_PUBLIC)
        if zone and uk is None and zone[0] in (K_SCHOOL, K_MED, K_POLICE, K_FIRE, K_GROCERY, K_RETAIL, K_OFFICE, K_TRANSPORT, K_HOTEL, K_FUEL) and kind != K_SHED:
            if not (zone[0] in (K_RETAIL, K_OFFICE) and struct in (S_HOUSE, S_BLOCK)):
                uk = zone[0]
                if struct == S_HOUSE and zone[0] in (K_SCHOOL, K_MED, K_POLICE, K_FIRE, K_TRANSPORT): struct = S_PUBLIC
                if not name and zone[1] and zone[0] in (K_SCHOOL, K_MED, K_POLICE, K_FIRE): name = zone[1]
    if uk is not None and kind not in (K_CANOPY, K_CONSTRUCTION):
        kind = uk
    if kind == K_FUEL and struct == S_CANOPY: kind = K_CANOPY
    if lv is None: lv = default_levels(kind, struct, area, hid)
    lv = int(max(1, min(70, round(lv))))
    if struct == S_HOUSE and lv > 3: struct = S_BLOCK
    b['k'], b['s'], b['l'], b['n'] = kind, struct, lv, name[:60]
    kind_count[kind] += 1
    if b['id'] in LM_BY_ID:
        key = LM_BY_ID[b['id']][0]
        b['lm'] = key
        if key not in lm_geo or lm_geo[key].area < poly.area: lm_geo[key] = poly
log('kinds', dict(sorted(kind_count.items())))

# ------------------------------------------------------------------ tiles
tiles = defaultdict(lambda: {'b': [], 'r': [], 'w': [], 'g': [], 't': [], 'rl': [], 'p': [], 'f': []})

def tkey(x, z):
    return (int(math.floor(x / T)), int(math.floor(z / T)))

def enc(coords, tx, tz):
    ox, oz = tx * T, tz * T
    out = []
    for x, z in coords:
        out.append(int(round((x - ox) * 10))); out.append(int(round((z - oz) * 10)))
    return out

for b in B:
    c = b['p'].representative_point()
    tx, tz = tkey(c.x, c.y)
    pts = list(b['p'].exterior.coords)[:-1]
    rec = [b['k'], b['s'], b['l'], b['n'] or 0, enc(pts, tx, tz)]
    if 'lm' in b: rec.append(b['lm'])
    tiles[(tx, tz)]['b'].append(rec)
    b['tile'] = (tx, tz)

# ------------------------------------------------------------------ roads / rails / waterways
ROADS = {
    'motorway': (0, 15), 'trunk': (0, 15), 'primary': (1, 13), 'secondary': (2, 11), 'tertiary': (3, 9),
    'motorway_link': (0, 7.5), 'trunk_link': (0, 7.5), 'primary_link': (1, 7), 'secondary_link': (2, 6.5), 'tertiary_link': (3, 6),
    'residential': (4, 6.5), 'unclassified': (4, 6.5), 'living_street': (4, 5.2), 'road': (4, 6),
    'service': (5, 3.8), 'pedestrian': (6, 6), 'footway': (7, 2.2), 'path': (7, 1.8), 'steps': (7, 2.2), 'cycleway': (7, 2.0),
    'track': (8, 3.0),
}
road_names = {}
def chunk_line(pts, emit, maxseg=40.0):
    """Densify and split a polyline into per-tile pieces."""
    dense = [pts[0]]
    for i in range(len(pts) - 1):
        (x0, z0), (x1, z1) = pts[i], pts[i + 1]
        L = math.hypot(x1 - x0, z1 - z0)
        n = max(1, int(math.ceil(L / maxseg)))
        for j in range(1, n + 1):
            dense.append((x0 + (x1 - x0) * j / n, z0 + (z1 - z0) * j / n))
    cur, curk = [dense[0]], None
    for i in range(len(dense) - 1):
        mx, mz = (dense[i][0] + dense[i + 1][0]) / 2, (dense[i][1] + dense[i + 1][1]) / 2
        k = tkey(mx, mz)
        if curk is None: curk = k
        if k != curk:
            if len(cur) > 1: emit(curk, cur)
            cur, curk = [dense[i]], k
        cur.append(dense[i + 1])
    if len(cur) > 1 and curk is not None: emit(curk, cur)

def simp(pts, tol=0.3):
    if len(pts) <= 2: return pts
    ls = LineString(pts).simplify(tol, preserve_topology=False)
    return list(ls.coords)

ov_roads, ov_rails = [], []
water_geoms = []
nroad = 0
tree_pts = []
for oid, pts, t in LINES:
    hw = t.get('highway')
    P = None
    if hw in ROADS and t.get('area') != 'yes':
        P = projs(pts)
        if not any(inside(x, z) for x, z in P[::max(1, len(P) // 6)] + [P[-1]]): continue
        cls, w = ROADS[hw]
        ln = fnum(t.get('lanes', ''))
        if ln and cls <= 4 and not hw.endswith('_link'):
            w = max(w * 0.6, min(26, ln * 3.5 + 1.0))
        name = nm(t)
        P = simp(P)
        flags = (1 if t.get('bridge') and t.get('bridge') != 'no' else 0) | (2 if t.get('oneway') == 'yes' else 0) | (4 if t.get('tunnel') == 'yes' else 0)
        def emit(k, seg, cls=cls, w=w, name=name, flags=flags):
            tiles[k]['r'].append([cls, int(round(w * 10)), flags, name or 0, enc(seg, k[0], k[1])])
        chunk_line(P, emit)
        nroad += 1
        if cls <= 3:
            ov_roads.append((cls, simp(P, 6.0), name))
        continue
    aw = t.get('aeroway')
    if aw in ('runway', 'taxiway'):
        P = simp(projs(pts))
        if not inside(*P[0]): continue
        cls, w = (9, 46) if aw == 'runway' else (10, 20)
        def emit(k, seg, cls=cls, w=w):
            tiles[k]['r'].append([cls, int(round(w * 10)), 0, 0, enc(seg, k[0], k[1])])
        chunk_line(P, emit)
        if aw == 'runway': ov_roads.append((9, P, 'Runway'))
        continue
    rw = t.get('railway')
    if rw in ('rail', 'light_rail', 'tram', 'narrow_gauge') or (rw == 'subway' and t.get('tunnel') != 'yes' and t.get('layer', '0') not in ('-1', '-2', '-3')):
        if t.get('tunnel') == 'yes': continue
        P = simp(projs(pts))
        if not (inside(*P[0]) or inside(*P[-1])): continue
        kind = 1 if rw == 'tram' else 0
        def emit(k, seg, kind=kind):
            tiles[k]['rl'].append([kind, enc(seg, k[0], k[1])])
        chunk_line(P, emit)
        if rw != 'tram' and t.get('service') is None: ov_rails.append(simp(P, 6.0))
        continue
    ww = t.get('waterway')
    if ww in ('river', 'canal', 'stream', 'drain', 'ditch') and t.get('tunnel') is None:
        P = projs(pts)
        if not (inside(*P[0]) or inside(*P[-1])): continue
        w = fnum(t.get('width', '')) or {'river': 24, 'canal': 9, 'stream': 3.2, 'drain': 2.4, 'ditch': 1.4}[ww]
        w = min(w, 60)
        try:
            g = LineString(P).buffer(w / 2, quad_segs=2, cap_style='round' if w > 4 else 'flat', join_style='round')
            if not g.is_empty: water_geoms.append((g, ww in ('river', 'canal') and w >= 6))
        except Exception:
            pass
        continue
    if t.get('natural') == 'tree_row':
        P = projs(pts)
        ls = LineString(P)
        n = int(ls.length // 9)
        for i in range(n + 1):
            q = ls.interpolate(i * 9.0)
            tree_pts.append((q.x, q.y))
log('roads', nroad)

# ------------------------------------------------------------------ area features
G_PARK, G_WOOD, G_FIELD, G_CEMETERY, G_PITCH, G_PARKING, G_PLAZA, G_DIRT, G_APRON, G_PLAY = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
def area_type(t):
    lu, le, na, am = t.get('landuse'), t.get('leisure'), t.get('natural'), t.get('amenity')
    if na == 'water' or lu in ('reservoir', 'basin') or t.get('waterway') in ('riverbank', 'dock') or le == 'swimming_pool' or am == 'fountain':
        return 'W'
    if na in ('wood', 'scrub') or lu in ('forest', 'orchard', 'vineyard'): return G_WOOD
    if le in ('park', 'garden', 'golf_course', 'dog_park') or lu in ('grass', 'village_green', 'recreation_ground', 'flowerbed', 'plant_nursery'): return G_PARK
    if lu in ('farmland', 'meadow', 'greenhouse_horticulture', 'allotments', 'farmyard') or na in ('grassland', 'heath'): return G_FIELD
    if lu == 'cemetery' or am == 'grave_yard': return G_CEMETERY
    if le in ('pitch', 'track'): return G_PITCH
    if le == 'playground': return G_PLAY
    if am in ('parking',): return G_PARKING
    if t.get('highway') in ('pedestrian', 'footway') or t.get('place') == 'square' or t.get('man_made') == 'bridge': return G_PLAZA
    if lu in ('brownfield', 'construction', 'landfill', 'quarry') or na in ('sand', 'bare_rock', 'beach', 'scree'): return G_DIRT
    if t.get('aeroway') in ('apron',): return G_APRON
    return None

ov_water, ov_green = [], []
def emit_area(geom, typ):
    """Clip a polygon to the tiles it touches and store rings."""
    if geom.is_empty: return
    x0, z0, x1, z1 = geom.bounds
    tx0, tz0 = tkey(x0, z0); tx1, tz1 = tkey(x1, z1)
    for tx in range(tx0, tx1 + 1):
        for tz in range(tz0, tz1 + 1):
            if tx0 == tx1 and tz0 == tz1:
                piece = geom
            else:
                piece = shapely.clip_by_rect(geom, tx * T, tz * T, (tx + 1) * T, (tz + 1) * T)
            if piece.is_empty: continue
            parts = piece.geoms if piece.geom_type in ('MultiPolygon', 'GeometryCollection') else [piece]
            for pg in parts:
                if pg.geom_type != 'Polygon' or pg.area < 2: continue
                rings = [enc(list(pg.exterior.coords)[:-1], tx, tz)]
                for h in pg.interiors:
                    if Polygon(h).area > 6: rings.append(enc(list(h.coords)[:-1], tx, tz))
                if typ == 'W': tiles[(tx, tz)]['w'].append(rings)
                else: tiles[(tx, tz)]['g'].append([typ, rings])

narea = 0
for oid, from_way, rings, t in AREAS:
    if 'building' in t: continue
    typ = area_type(t)
    if typ is None: continue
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
        gs = g.geoms if g.geom_type == 'MultiPolygon' else [g]
        for gg in gs:
            emit_area(gg, typ); narea += 1
            if typ == 'W' and gg.area > 1500: ov_water.append(gg.simplify(5))
            elif typ in (G_PARK, G_WOOD, G_CEMETERY) and gg.area > 9000: ov_green.append(gg.simplify(8))
for g, big in water_geoms:
    gs = g.geoms if g.geom_type == 'MultiPolygon' else [g]
    for gg in gs:
        emit_area(gg, 'W')
        if big: ov_water.append(gg.simplify(4))
log('areas', narea, 'water lines', len(water_geoms))

# ------------------------------------------------------------------ points
P_BUS, P_METRO, P_SIGNAL, P_FUEL, P_FOUNTAIN, P_LAMP, P_BENCH, P_WASTE = 1, 2, 3, 4, 5, 6, 7, 8
labels = []
metro = []
for nid, lon, lat, t in NODES:
    x, z = proj(lon, lat)
    if not inside(x, z): continue
    k = tkey(x, z)
    e = enc([(x, z)], k[0], k[1])
    if t.get('natural') == 'tree':
        tree_pts.append((x, z)); continue
    hw = t.get('highway')
    if hw == 'bus_stop': tiles[k]['p'].append([P_BUS, e[0], e[1], nm(t)[:40]])
    elif hw == 'traffic_signals': tiles[k]['p'].append([P_SIGNAL, e[0], e[1], 0])
    elif hw == 'street_lamp': tiles[k]['p'].append([P_LAMP, e[0], e[1], 0])
    rw = t.get('railway')
    if rw == 'subway_entrance': tiles[k]['p'].append([P_METRO, e[0], e[1], nm(t)[:40]])
    if rw == 'station' and (t.get('station') == 'subway' or t.get('subway') == 'yes'):
        metro.append([round(x), round(z), nm_en(t)])
    am = t.get('amenity')
    if am == 'fuel': tiles[k]['p'].append([P_FUEL, e[0], e[1], nm(t)[:40]])
    elif am == 'fountain': tiles[k]['p'].append([P_FOUNTAIN, e[0], e[1], 0])
    elif am == 'bench': tiles[k]['p'].append([P_BENCH, e[0], e[1], 0])
    elif am in ('waste_disposal', 'waste_basket', 'recycling'): tiles[k]['p'].append([P_WASTE, e[0], e[1], 0])
    pl = t.get('place')
    if pl in ('suburb', 'neighbourhood', 'quarter', 'city_district', 'village', 'town', 'hamlet') and nm(t):
        labels.append([round(x), round(z), nm(t), 1 if pl in ('suburb', 'city_district', 'town') else 0])
for oid, from_way, rings, t in AREAS:
    if t.get('amenity') == 'fuel' and 'building' not in t:
        P = projs(rings[0][0]); cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
        if inside(cx, cz):
            k = tkey(cx, cz); e = enc([(cx, cz)], k[0], k[1])
            tiles[k]['p'].append([P_FUEL, e[0], e[1], nm(t)[:40]])
    pl = t.get('place')
    if pl in ('suburb', 'neighbourhood', 'quarter', 'city_district') and nm(t) and 'building' not in t:
        P = projs(rings[0][0]); cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
        if inside(cx, cz): labels.append([round(cx), round(cz), nm(t), 1 if pl in ('suburb', 'city_district') else 0])
for x, z in tree_pts:
    if not inside(x, z): continue
    k = tkey(x, z); e = enc([(x, z)], k[0], k[1])
    tiles[k]['t'].extend(e)
log('labels', len(labels), 'metro', len(metro), 'trees', len(tree_pts))

# ------------------------------------------------------------------ landmark records
def obb(g):
    mrr = g.minimum_rotated_rectangle
    xs, ys = mrr.exterior.coords.xy
    e1 = (xs[1] - xs[0], ys[1] - ys[0]); e2 = (xs[2] - xs[1], ys[2] - ys[1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    cx, cz = (xs[0] + xs[2]) / 2, (ys[0] + ys[2]) / 2
    if l1 >= l2: ang, hw, hd = math.atan2(e1[1], e1[0]), l1 / 2, l2 / 2
    else: ang, hw, hd = math.atan2(e2[1], e2[0]), l2 / 2, l1 / 2
    return [round(cx, 1), round(cz, 1), round(hw, 1), round(hd, 1), round(ang, 4)]

lm_out = []
for key, name, local, oid, ll, rad in LANDMARKS:
    x, z = proj(ll[1], ll[0])
    rec = {'key': key, 'name': name, 'local': local, 'x': round(x, 1), 'z': round(z, 1), 'r': rad, 'matched': False}
    g = lm_geo.get(key)
    if g is not None and not g.is_empty:
        c = g.centroid
        rec.update(x=round(c.x, 1), z=round(c.y, 1), obb=obb(g), matched=True, area=round(g.area))
        if g.geom_type == 'Polygon' and len(g.exterior.coords) < 400:
            rec['poly'] = [round(v, 1) for xy in list(g.simplify(1.0).exterior.coords)[:-1] for v in xy]
    lm_out.append(rec)
    log('  landmark', key, 'matched' if rec['matched'] else 'FALLBACK', rec['x'], rec['z'], rec.get('obb'))

from shapely.ops import polylabel
def tag_building(b, key):
    for r in tiles[b['tile']]['b']:
        if r[4] == enc(list(b['p'].exterior.coords)[:-1], *b['tile']) and len(r) == 5:
            r.append(key); return True
    return False

# Chorsu: the famous dome is the big round building inside the bazaar grounds
ch = lm_geo.get('chorsu')
if ch is not None:
    best = None
    for bi in tree.query(ch):
        b = B[bi]
        if b['a'] < 2500 or not ch.contains(b['p'].representative_point()): continue
        comp = 4 * math.pi * b['a'] / (b['p'].length ** 2)
        if best is None or comp > best[0]: best = (comp, b)
    if best:
        b = best[1]
        for rec in lm_out:
            if rec['key'] == 'chorsu':
                c = b['p'].centroid
                rec['dome'] = [round(c.x, 1), round(c.y, 1), round(math.sqrt(b['a'] / math.pi), 1)]
                log('  chorsu dome', rec['dome'], 'compactness', round(best[0], 2))
        tag_building(b, 'chorsu_dome')

# landmarks matched to grounds rather than a building: adopt the building that fills them (stadium bowls)
for rec in lm_out:
    g = lm_geo.get(rec['key'])
    if g is None or g.is_empty: continue
    if g.geom_type == 'Polygon':
        try:
            pl = polylabel(g, 1.0)
            rec['pole'] = [round(pl.x, 1), round(pl.y, 1), round(g.exterior.distance(pl), 1)]
        except Exception:
            pass
    if rec['key'] in ('pakhtakor',):
        for bi in tree.query(g):
            b = B[bi]
            if b['a'] > 0.35 * g.area and g.contains(b['p'].representative_point()):
                if tag_building(b, rec['key']): log('  adopted building for', rec['key'], round(b['a']))

# ------------------------------------------------------------------ spawn points
SPAWNS = [
    ('Chilonzor', 'Soviet-era micro-districts. Dense apartment blocks, plenty of shops - and plenty of neighbours.', (41.2756, 69.2040)),
    ('Yunusobod', 'Northern residential district near the TV tower. Malls and markets within walking distance.', (41.3640, 69.2880)),
    ('Eski Shahar (Old City)', 'Mud-brick mahallas and winding lanes around Chorsu Bazaar. Easy to hide, easy to get cornered.', (41.3305, 69.2400)),
    ('City Centre', 'Amir Timur Square and the government quarter. Rich loot, heavy infestation.', (41.3065, 69.2850)),
    ("Mirzo Ulug'bek", 'Leafy eastern district of institutes and private houses.', (41.3270, 69.3330)),
    ('Sergeli', 'Far southern suburb. Quiet streets, long way from anything.', (41.2270, 69.2210)),
]
spawns = []
for name, desc, ll in SPAWNS:
    x, z = proj(ll[1], ll[0])
    best = None
    for bi in tree.query(Point(x, z).buffer(260)):
        b = B[bi]
        if b['k'] != K_HOUSE or not (70 <= b['a'] <= 240) or len(b['p'].exterior.coords) > 9: continue
        dd = b['p'].centroid.distance(Point(x, z))
        if best is None or dd < best[0]: best = (dd, b)
    if best:
        c = best[1]['p'].representative_point()
        spawns.append({'name': name, 'desc': desc, 'x': round(c.x, 2), 'z': round(c.y, 2)})
    else:
        spawns.append({'name': name, 'desc': desc, 'x': round(x, 2), 'z': round(z, 2)})
    log('  spawn', spawns[-1])

# ------------------------------------------------------------------ write
if os.path.isdir(os.path.join(OUT, 'tiles')): shutil.rmtree(os.path.join(OUT, 'tiles'))
os.makedirs(os.path.join(OUT, 'tiles'), exist_ok=True)
index = []
total = 0
for (tx, tz), td in tiles.items():
    cx, cz = (tx + 0.5) * T, (tz + 0.5) * T
    if not BOUND.intersects(box(tx * T, tz * T, (tx + 1) * T, (tz + 1) * T)): continue
    out = {k: v for k, v in td.items() if v}
    if not out: continue
    s = json.dumps(out, separators=(',', ':'), ensure_ascii=False)
    with open(os.path.join(OUT, 'tiles', '%d_%d.json' % (tx, tz)), 'w', encoding='utf-8') as f:
        f.write(s)
    total += len(s)
    index.append([tx, tz, len(td['b'])])
log('tiles written', len(index), 'MB', round(total / 1e6, 1))

def ring_out(g, nd=0):
    return [int(round(v)) for xy in list(g.exterior.coords)[:-1] for v in xy]

meta = {
    'origin': [LAT0, LON0], 'kx': KX, 'kz': KZ, 'tile': T,
    'bounds': [round(v) for v in BOUND.bounds],
    'boundary': ring_out(BOUND), 'ring': ring_out(hull),
    'tiles': index, 'spawns': spawns, 'landmarks': lm_out,
    'counts': {'buildings': len(B), 'roads': nroad},
}
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)

ov = {
    'roads': [[c, [int(round(v)) for xy in p for v in xy]] for c, p, n in ov_roads],
    'rails': [[int(round(v)) for xy in p for v in xy] for p in ov_rails],
    'water': [ring_out(g) for g in ov_water if g.geom_type == 'Polygon' and not g.is_empty],
    'green': [ring_out(g) for g in ov_green if g.geom_type == 'Polygon' and not g.is_empty],
    'labels': labels, 'metro': metro,
}
# street names for the map: one label per major named road
seen = {}
for c, p, n in ov_roads:
    if n and c <= 2 and len(p) >= 2:
        L = LineString(p).length
        if n not in seen or L > seen[n][0]:
            m = LineString(p).interpolate(0.5, normalized=True)
            seen[n] = (L, [round(m.x), round(m.y), n, c])
ov['streets'] = [v[1] for v in seen.values() if v[0] > 250]
s = json.dumps(ov, separators=(',', ':'), ensure_ascii=False)
open(os.path.join(OUT, 'overview.json'), 'w', encoding='utf-8').write(s)
log('overview MB', round(len(s) / 1e6, 2), 'done')
