"""Stage 2 — rivers, canals, ditches, lakes, pools.
Reads OSM waterway lines and water areas, builds non-overlapping water polygons with a class and a surface level rule,
and a smooth "water table" raster the flowing water follows.
Usage: tools/.venv/bin/python -I tools/world/s2_water.py   ->  world/build/water.pkl, water_table8.npy, water_preview.jpg

Flowing water (river, canal, stream, drain, ditch): surface = water_table(x, z) - bank depth of its class, where
water_table is the lowest ground within ~45 m, smoothed, so the surface is level across a channel and falls gently along it.
Still water (lake, pond, basin, pool): one level per polygon.
"""
import os, sys, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy import ndimage as ndi
import shapely
from shapely.geometry import Polygon, LineString, box, MultiPolygon
from shapely.ops import unary_union
from PIL import Image, ImageDraw
from common import *

# class: (name, bank depth below the water table [m], water depth [m], bank run per metre of rise)
FLOW = {3: ('big', 2.6, 1.8, 1.5), 2: ('mid', 1.7, 1.2, 1.3), 1: ('small', 1.0, 0.6, 1.2), 0: ('ditch', 0.45, 0.25, 1.0)}
STILL = {'lake': (0.5, 1.6, 2.0), 'pond': (0.4, 1.0, 1.6), 'basin': (0.6, 1.5, 1.0), 'pool': (0.12, 1.5, 0.0)}   # freeboard, depth, bank run

AREAS, LINES, NODES = load_features()
region = box(BX0, BZ0, BX0 + (BNX - 1) * BCELL, BZ0 + (BNZ - 1) * BCELL)

G = base_relief()
table = ndi.gaussian_filter(ndi.minimum_filter(G, size=11), sigma=4.0).astype(np.float32)
np.save(os.path.join(BUILD, 'water_table8.npy'), table)
log('water table: mean drop below ground', round(float((G - table).mean()), 2), 'm')

def flow_class(w):
    return 3 if w >= 15 else 2 if w >= 6 else 1 if w >= 3 else 0

flow = {0: [], 1: [], 2: [], 3: []}
still, fountains = [], []
DEFW = {'river': 30, 'canal': 9, 'stream': 3.2, 'drain': 2.4, 'ditch': 1.4}
nline = 0
for oid, pts, t in LINES:
    ww = t.get('waterway')
    if ww not in DEFW: continue
    if t.get('tunnel') not in (None, 'no'): continue          # culverts and covered sections: no open water
    P = projs(pts)
    ls = LineString(P)
    if not ls.intersects(region): continue
    w = None
    try: w = float(str(t.get('width', '')).split()[0].replace(',', '.'))
    except Exception: pass
    if not w: w = DEFW[ww]
    w = max(1.2, min(w, 70))
    cls = flow_class(w)
    draw_w = max(w, 3.0) if cls == 0 else w                    # a ditch narrower than the 2 m terrain grid cannot be carved
    g = ls.buffer(draw_w / 2, quad_segs=3, cap_style='round' if w > 4 else 'flat', join_style='round')
    if not g.is_empty:
        flow[cls].append(g); nline += 1

narea = 0
for oid, fw, rings, t in AREAS:
    na, lu, le, am, wt = t.get('natural'), t.get('landuse'), t.get('leisure'), t.get('amenity'), t.get('water')
    kind = None
    if am == 'fountain': kind = 'fountain'
    elif le == 'swimming_pool': kind = 'pool'
    elif na == 'water' or lu in ('reservoir', 'basin') or t.get('waterway') in ('riverbank', 'dock'):
        if wt in ('river', 'canal', 'stream') or t.get('waterway') == 'riverbank': kind = 'flow'
        elif wt in ('wastewater', 'basin', 'reservoir') or lu in ('reservoir', 'basin'): kind = 'basin'
        elif wt in ('pond', 'reflecting_pool'): kind = 'pond'
        else: kind = 'lake'
    if kind is None: continue
    for ext, holes in rings:
        try:
            g = Polygon(projs(ext), [projs(h) for h in holes])
            if not g.is_valid: g = g.buffer(0)
            if g.is_empty or g.area < 4 or not g.intersects(region): continue
        except Exception:
            continue
        narea += 1
        if kind == 'fountain':
            fountains.append(g); continue
        if kind == 'flow':
            w = 2.0 * g.area / max(1.0, g.length)                # mean width of a long thin polygon
            flow[flow_class(w * 1.6)].append(g)
        else:
            # an unnamed "lake" that is long and thin is a mapped stretch of canal
            if kind == 'lake' and g.area > 300 and g.length ** 2 / g.area > 120:
                flow[flow_class(3.2 * g.area / g.length)].append(g)
            else:
                still.append((g, kind if g.area > 60 or kind == 'pool' else 'pond'))
log('water lines', nline, 'water areas', narea, '| flow pieces', {k: len(v) for k, v in flow.items()}, 'still', len(still), 'fountains', len(fountains))

def parts(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    return [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon' and p.area > 1.0]

still_u = unary_union([g for g, k in still]) if still else Polygon()
out = []
taken = still_u
for cls in (3, 2, 1, 0):
    u = unary_union(flow[cls]) if flow[cls] else Polygon()
    u = u.difference(taken).intersection(region)
    taken = unary_union([taken, u])
    for p in parts(u):
        out.append({'g': p, 'kind': 'flow', 'cls': cls})
    log('  flow class', FLOW[cls][0], 'km2', round(u.area / 1e6, 3))

# still water: resolve overlaps (pools inside lakes etc.) by keeping the smaller one on top
still.sort(key=lambda s: s[0].area)
used = Polygon()
for g, k in still:
    g2 = g.difference(used).intersection(region)
    for p in parts(g2):
        xs, zs = p.exterior.coords.xy
        gy = ground(np.array(xs), np.array(zs))
        fb, depth, run = STILL[k]
        out.append({'g': p, 'kind': k, 'level': float(gy.min() - fb)})
    used = unary_union([used, g])
for g in fountains:
    if g.intersects(region): out.append({'g': g, 'kind': 'fountain'})
pickle.dump({'water': out, 'FLOW': FLOW, 'STILL': STILL}, open(os.path.join(BUILD, 'water.pkl'), 'wb'))
kc = {}
for w in out: kc[w['kind']] = kc.get(w['kind'], 0) + 1
log('water bodies', kc, 'total km2', round(sum(w['g'].area for w in out) / 1e6, 2))

# preview
s = 3
img = Image.fromarray((np.clip((G - G.min()) / (G.max() - G.min()), 0, 1) * 150 + 40).astype(np.uint8)).convert('RGB')
img = img.resize((img.width // s, img.height // s))
d = ImageDraw.Draw(img)
col = {'flow': (60, 150, 255), 'lake': (0, 255, 220), 'pond': (0, 255, 120), 'basin': (255, 160, 0), 'pool': (255, 0, 255), 'fountain': (255, 255, 0)}
for w in out:
    p = w['g']
    xy = [((x - BX0) / BCELL / s, (z - BZ0) / BCELL / s) for x, z in p.exterior.coords]
    if len(xy) >= 3: d.polygon(xy, fill=col[w['kind']])
b = BOUNDARY
pts = [((b[i] - BX0) / BCELL / s, (b[i + 1] - BZ0) / BCELL / s) for i in range(0, len(b), 2)]
d.line(pts + [pts[0]], fill=(255, 255, 255), width=2)
img.save(os.path.join(BUILD, 'water_preview.jpg'), quality=88)
log('done')
