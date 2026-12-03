"""Building classification shared by the world-build stages (taken from the first map pipeline, build_tiles.py, deleted 2026-12-02).
Importing this module loads the OSM feature cache and produces:
  B      list of dicts: p (shapely footprint), t (OSM tags), id, a (area), k (kind), s (struct), l (levels), n (name), lm (landmark key, optional),
         tag (amenity / shop value that set the kind, or ''), brand, cuisine, sub (finer use for the market generators, or ''),
         pp (POIs inside / within 6 m of a BLOCK or MALL footprint: [(tag, name, chain, x, z)], chains first, at most 12);
         tn: 1 when one of them is a shop unit; ch: 1 when one of them is a chain (chain_of)
  BOUND  playable-area polygon;  AREAS, LINES, NODES  raw features;  K_* / S_* constants;  LANDMARKS, lm_geo
"""
import sys, os, json, math, pickle, time, hashlib, re, shutil
from collections import defaultdict
import numpy as np
import shapely
from shapely.geometry import Polygon, LineString, Point, MultiPolygon, MultiPoint, box
from shapely.strtree import STRtree
from shapely.prepared import prep
from common import qsorted

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cache', 'features.pkl')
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

import mapdata   # the compact map data in git (map/data/) with the map patches (same as common.load_features)
AREAS, LINES, NODES = mapdata.load(log=log)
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

# chains the game shows in their own style (docs/DESIGN.md "Chains"): key -> brand / name pattern
CHAINS = [('safia', re.compile(r'safia|сафия', re.I)), ('korzinka', re.compile(r'korzinka|корзинка', re.I)),
          ('uzum', re.compile(r'uzum', re.I)), ('kfc', re.compile(r'\bkfc\b|кфс', re.I)), ('havas', re.compile(r'havas|хавас', re.I)),
          ('look', re.compile(r'^looo*k\b', re.I)),
          # fast food (owner's names 2026-12-03: Barakalla pitsa, Yevos, Qoratepa Lavash, FeedTepa, Maks Yo'l)
          ('bellissimo', re.compile(r'bellissimo|беллиссимо', re.I)), ('evos', re.compile(r'\bevos\b|эвос', re.I)),
          ('oqtepa', re.compile(r'oqtepa|oq tepa|октепа|ок тепа', re.I)), ('feedup', re.compile(r'feed ?up|фид ?ап', re.I)),
          ('maxway', re.compile(r'max ?way|макс ?вей', re.I))]
def chain_of(t):
    s = ' '.join(t.get(k, '') for k in ('brand', 'brand:en', 'name', 'name:en', 'name:ru', 'name:uz'))
    return next((k for k, rx in CHAINS if rx.search(s)), '')

# a building's own name that tells its use, when its tags do not (a university, a business centre, a hotel mapped as building=yes)
NAME_KINDS = ((re.compile(r'universit|институт|institut|akademi|академи|kollej|колледж|litsey|лицей|maktab|школ|school|bog.?cha|детский сад', re.I), K_SCHOOL),
              (re.compile(r'biznes|бизнес|business|ofis|офис|office|soliq|налог|hokimiyat|хокимият|bank\b|банк', re.I), K_OFFICE),
              (re.compile(r'hotel|отель|гостиниц|mehmonxona', re.I), K_HOTEL),
              (re.compile(r'muzey|музей|museum|teatr|театр|theatre|kino|кино', re.I), K_CULTURE),
              (re.compile(r'shifoxona|больниц|hospital|poliklinika|поликлиник|klinika|клиник', re.I), K_MED))
def name_kind(name):
    if not name or re.search(r'dormitor|yotoqxona|общежит', name, re.I): return None
    for rx, k in NAME_KINDS:
        if name and rx.search(name): return k
    return None

def is_tenant(k, t):
    """A use that takes one ground-floor unit of an apartment block rather than the whole building."""
    if k in (K_GROCERY, K_RETAIL, K_FOOD, K_HARDWARE): return True
    t = t or {}
    if k == K_MED: return t.get('amenity') == 'pharmacy' or t.get('shop') in ('chemist', 'optician', 'medical_supply')
    if k == K_OFFICE: return t.get('amenity') in ('bank', 'bureau_de_change')
    return False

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
    for ri, (ext, holes) in enumerate(rings):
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
        # sid: the building's stable id in the game (the prefix of its doors, containers, furniture in saved worlds): from the map
        # object itself, never from a position in a list, so adding or removing other buildings does not renumber it
        B.append({'p': poly, 't': t, 'id': oid, 'a': poly.area, 'sid': (oid if isinstance(oid, str) else ('w' if from_way else 'r') + str(oid)) + ('.%d' % ri if ri else '')})
log('buildings in boundary', len(B))

polys = [b['p'] for b in B]
tree = STRtree(polys)

# zones (landuse / institution grounds) used to classify untagged buildings
ZONE_LANDUSE = {'industrial': K_INDUSTRIAL, 'commercial': K_OFFICE, 'retail': K_RETAIL, 'military': K_POLICE,
                'education': K_SCHOOL, 'garages': K_SHED, 'railway': K_INDUSTRIAL, 'construction': K_CONSTRUCTION}
zone_polys, zone_kinds, zone_names, zone_tags = [], [], [], []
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
            zone_polys.append(p); zone_kinds.append(k); zone_names.append(nm(t)); zone_tags.append(t)
        except Exception:
            pass
log('zones', len(zone_polys))
cents = shapely.points([(b['p'].representative_point().x, b['p'].representative_point().y) for b in B])
ztree = STRtree(zone_polys)
zi = qsorted(ztree, cents, predicate='within')
b_zone = {}
for bi, zj in zip(zi[0], zi[1]):
    k = zone_kinds[zj]
    if bi not in b_zone or PRI.get(k, 99) < PRI.get(b_zone[bi][0], 99) or (zone_polys[zj].area < b_zone[bi][2]):
        b_zone[bi] = (k, zone_names[zj], zone_polys[zj].area, zone_tags[zj])

# POIs -> buildings
poi_pts, poi_tags = [], []
for nid, lon, lat, t in NODES:
    k = use_kind(t)
    if k is None: continue
    x, z = proj(lon, lat)
    poi_pts.append((x, z)); poi_tags.append((k, nm(t), t, x, z))
poi_geo = shapely.points(poi_pts)
pi = qsorted(tree, poi_geo, predicate='within')
b_poi = defaultdict(list)
for pj, bi in zip(pi[0], pi[1]):
    b_poi[bi].append(poi_tags[pj])
log('pois attached', len(pi[0]), 'of', len(poi_pts))
# POIs inside or along a footprint (mapped on the pavement in front of a shop unit): each goes to its nearest building within 6 m
b_near = defaultdict(list)
near = qsorted(tree, poi_geo, predicate='dwithin', distance=6.0)
best_b = {}
for pj, bi in zip(near[0], near[1]):
    d = polys[bi].distance(poi_geo[pj])
    if pj not in best_b or d < best_b[pj][0]: best_b[pj] = (d, bi)
for pj, (d, bi) in sorted(best_b.items()):
    b_near[bi].append(poi_tags[pj])

# finer map tags handed to the generators (spec.tag / brand / cuisine / sub / pois)
def tag_of(t):
    """The amenity / shop value that sets a kind ('' if none)."""
    a = t.get('amenity')
    if a in AMENITY: return a
    return t.get('shop') or ''

CNG_RE = re.compile(r'metan|метан|cng|propan|пропан', re.I)
def sub_of(t):
    """Finer use for the large-retail / fuel generators from one set of tags (None if nothing applies)."""
    a, s, bt = t.get('amenity'), t.get('shop'), t.get('building')
    if a == 'fuel':
        names = ' '.join(t.get(k, '') for k in ('name', 'name:en', 'name:ru', 'name:uz', 'brand', 'operator'))
        return 'cng' if (t.get('fuel:cng') == 'yes' or t.get('fuel:lpg') == 'yes' or CNG_RE.search(names)) else 'fuel'
    if a == 'marketplace': return 'market'
    if s in ('supermarket', 'wholesale') or bt == 'supermarket': return 'supermarket'
    if s in ('mall', 'department_store'): return 'mall'
    if s in ('building_materials', 'doityourself', 'trade'): return 'buildmat'
    if s in ('car_parts', 'tyres'): return 'carparts'
    return None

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
    src = t if tag_of(t) else None              # tags that set the kind (for spec.tag / brand / cuisine)
    # POIs inside the footprint decide what the ground floor is
    pois = b_poi.get(bi)
    if pois:
        pois = sorted(pois, key=lambda p: PRI.get(p[0], 99))
        # only shops, food places, pharmacies or banks inside (owner, 2026-12-03, as for schools): a building with a use of its own
        # (a sports centre, a school, an office, a hotel) keeps it, the places are its tenants; an untagged low building far too big
        # for such a place (a KFC mapped in a 2,400 m2 hall) is a commercial building with them as units, not one giant café
        only_tenants = all(is_tenant(p[0], p[2]) and p[2].get('amenity') != 'restaurant' and not sub_of(p[2]) for p in pois)
        if only_tenants and uk is not None and uk not in (K_GROCERY, K_RETAIL, K_FOOD, K_HARDWARE, K_MALL):
            pois = []
        elif only_tenants and uk is None and name_kind(name):
            uk = name_kind(name); pois = []
        elif (only_tenants and uk is None and not name and area > 1200 and (lv or 2) <= 3 and any(p[0] in (K_GROCERY, K_RETAIL, K_FOOD) for p in pois) and not any(p[0] == K_HARDWARE for p in pois)
              and bt not in ('apartments', 'residential', 'dormitory', 'house', 'detached')):
            uk = K_MALL; pois = []
    if pois:
        if uk is None or PRI.get(pois[0][0], 99) < PRI.get(uk, 99):
            uk = pois[0][0]
            src = next((p[2] for p in pois if tag_of(p[2])), src)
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
    # a shop, café, pharmacy or bank in an apartment block is a tenant of its ground floor (owner, 2026-12-02): the block stays a
    # block and the place goes to its shop units (pp below); offices, hotels, clinics and the like still decide the building
    if uk is not None and kind == K_APT and struct == S_BLOCK and is_tenant(uk, src) and (bt in ('apartments', 'residential', 'dormitory') or (lv or 0) >= 5):
        uk = None; src = t if tag_of(t) else None
        if name and pois and name == pois[0][1]: name = nm(t)
    # a parcel pickup point mapped just outside a private house is the house's street room: the house becomes the pickup point
    if uk is None and struct == S_HOUSE and bi in b_near:
        op = next((p for p in b_near[bi] if p[2].get('shop') == 'outpost'), None)
        if op: uk, src = K_RETAIL, op[2]
    if uk is not None and kind not in (K_CANOPY, K_CONSTRUCTION):
        kind = uk
    if kind == K_FUEL and struct == S_CANOPY: kind = K_CANOPY
    if lv is None: lv = default_levels(kind, struct, area, hid)
    lv = int(max(1, min(70, round(lv))))
    if struct == S_HOUSE and lv > 3: struct = S_BLOCK
    b['k'], b['s'], b['l'], b['n'] = kind, struct, lv, name[:60]
    if src is None and pois: src = next((p[2] for p in pois if tag_of(p[2])), None)
    b['tag'] = tag_of(src)[:40] if src else ''
    b['brand'] = ((src.get('brand') or src.get('brand:en') or '') if src else '')[:40]
    b['cuisine'] = (src.get('cuisine', '') if src else '')[:40]
    sub = sub_of(t) or ('mall' if bt == 'retail' and area > 3000 and lv >= 2 else None)
    if sub is None and pois: sub = next((x for x in (sub_of(p[2]) for p in pois) if x), None)
    if sub is None and struct == S_CANOPY and bi in b_zone and b_zone[bi][0] == K_FUEL: sub = sub_of(b_zone[bi][3])
    if kind == K_MALL and pois and any(p[2].get('amenity') == 'cinema' for p in pois): sub = 'cinema'
    b['sub'] = sub or ''
    if (struct == S_BLOCK or kind == K_MALL) and bi in b_near:
        near = sorted(b_near[bi], key=lambda p: (0 if chain_of(p[2]) else 1, PRI.get(p[0], 99)))
        b['pp'] = [(tag_of(p[2])[:40], p[1][:60], chain_of(p[2]), p[3], p[4]) for p in near if tag_of(p[2])][:12]
        if kind not in (K_SCHOOL, K_MED, K_POLICE, K_FIRE, K_RELIGIOUS) and any(is_tenant(p[0], p[2]) for p in b_near[bi]): b['tn'] = 1   # a school (clinic...) stays a school: no shop units (owner 2026-12-02)
        if any(p[2] for p in b['pp']): b['ch'] = 1
    kind_count[kind] += 1
    if b['id'] in LM_BY_ID:
        key = LM_BY_ID[b['id']][0]
        b['lm'] = key
        if key not in lm_geo or lm_geo[key].area < poly.area: lm_geo[key] = poly
log('kinds', dict(sorted(kind_count.items())))
