"""Pass 1: pull raw features for greater Tashkent out of the OSM extract into a pickle cache."""
import sys, pickle, math, time
import osmium

SRC, OUT = sys.argv[1], sys.argv[2]
BBOX = (69.05, 41.13, 69.50, 41.47)  # generous; real clipping happens against the ring road later

def inb(lon, lat):
    return BBOX[0] < lon < BBOX[2] and BBOX[1] < lat < BBOX[3]

AREA_KEYS = ('building', 'landuse', 'leisure', 'natural', 'amenity', 'waterway', 'water', 'place',
             'tourism', 'historic', 'man_made', 'aeroway', 'military', 'shop', 'railway')
LINE_KEYS = ('highway', 'railway', 'waterway', 'barrier', 'aeroway', 'natural')
NODE_KEYS = ('amenity', 'shop', 'tourism', 'historic', 'natural', 'railway', 'highway', 'place',
             'office', 'leisure', 'man_made', 'healthcare', 'emergency', 'military')
NODE_HW = ('bus_stop', 'traffic_signals', 'street_lamp')

nodes, lines, areas = [], [], []
t0 = time.time()
fp = osmium.FileProcessor(SRC).with_locations().with_areas().with_filter(osmium.filter.EmptyTagFilter())
for o in fp:
    if o.is_node():
        if not o.location.valid(): continue
        lon, lat = o.location.lon, o.location.lat
        if not inb(lon, lat): continue
        t = o.tags
        hit = False
        for k in NODE_KEYS:
            if k in t:
                hit = True; break
        if not hit: continue
        if 'highway' in t and t['highway'] not in NODE_HW and len(t) == 1: continue
        nodes.append((o.id, lon, lat, dict(t)))
    elif o.is_way():
        t = o.tags
        hit = False
        for k in LINE_KEYS:
            if k in t:
                hit = True; break
        if not hit: continue
        try:
            pts = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        except Exception:
            continue
        if len(pts) < 2 or not inb(*pts[0]): continue
        lines.append((o.id, pts, dict(t)))
    elif o.is_area():
        t = o.tags
        hit = False
        for k in AREA_KEYS:
            if k in t:
                hit = True; break
        if not hit: continue
        rings = []
        try:
            for outer in o.outer_rings():
                ext = [(n.lon, n.lat) for n in outer if n.location.valid()]
                if len(ext) < 4: continue
                holes = []
                for inner in o.inner_rings(outer):
                    h = [(n.lon, n.lat) for n in inner if n.location.valid()]
                    if len(h) >= 4: holes.append(h)
                rings.append((ext, holes))
        except Exception:
            continue
        if not rings or not inb(*rings[0][0][0]): continue
        areas.append((o.orig_id(), o.from_way(), rings, dict(t)))

print('nodes', len(nodes), 'lines', len(lines), 'areas', len(areas), 'in', round(time.time() - t0, 1), 's')
with open(OUT, 'wb') as f:
    pickle.dump({'nodes': nodes, 'lines': lines, 'areas': areas}, f, protocol=4)
