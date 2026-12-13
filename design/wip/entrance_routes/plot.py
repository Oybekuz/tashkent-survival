"""Plots one station's entrance layout (dump.mjs JSON) with the OSM underground footways around it.
   node design/wip/entrance_routes/dump.mjs <st> > d.json; tools/.venv/bin/python -I design/wip/entrance_routes/plot.py d.json out.png [pad]"""
import json, sys, pickle, math
from PIL import Image, ImageDraw
D = json.load(open(sys.argv[1])); OUT = sys.argv[2]; pad = float(sys.argv[3]) if len(sys.argv) > 3 else 25
LAT0, LON0 = 41.31115, 69.2797; KX = 111320 * math.cos(LAT0 * math.pi / 180); KZ = 110540
pts = [q for s in D['stairs'] for q in s['poly']] + [(o['x'], o['z']) for o in D['open']]
x0 = min(p[0] for p in pts) - pad; x1 = max(p[0] for p in pts) + pad; z0 = min(p[1] for p in pts) - pad; z1 = max(p[1] for p in pts) + pad
if len(sys.argv) > 6: cx, cz, hs = map(float, sys.argv[4:7]); x0, x1, z0, z1 = cx - hs, cx + hs, cz - hs, cz + hs
S = min(1000 / (x1 - x0), 1000 / (z1 - z0)); W = int((x1 - x0) * S); H = int((z1 - z0) * S)
im = Image.new('RGB', (W, H), 'white'); dr = ImageDraw.Draw(im)
P = lambda p: ((p[0] - x0) * S, (p[1] - z0) * S)
try:
    F = pickle.load(open('tools/cache/features.pkl', 'rb'))
    for _id, co, tg in F['lines']:
        if tg.get('highway') in ('footway', 'steps', 'path', 'pedestrian', 'corridor') and (tg.get('layer', '0').startswith('-') or tg.get('tunnel') or tg.get('highway') == 'corridor' or tg.get('level', '0').startswith('-')):
            q = [((lon - LON0) * KX, -(lat - LAT0) * KZ) for lon, lat in co]
            if not any(x0 <= a <= x1 and z0 <= b <= z1 for a, b in q): continue
            dr.line([P(a) for a in q], fill=(120, 200, 120) if tg.get('highway') != 'steps' else (40, 160, 40), width=max(2, int(4.5 * S)))
            dr.text(P(q[len(q) // 2]), str(_id), fill=(0, 120, 0))
except Exception as ex: print('osm', ex)
for v in D['vest']: dr.polygon([P(a) for a in v], outline=(150, 150, 255), fill=(225, 225, 255))
for s in D['stairs']:
    dr.polygon([P(a) for a in s['poly']], outline=(0, 0, 0), fill=(230, 230, 200)); dr.text(P(s['head']), str(s['id']) + ' y0 %.1f d %.1f' % (s['y0'], s['depth']), fill=(0, 0, 0))
for n in D['bad']:
    for a, b in n['edges']: dr.line([P(n['nodes'][a]['p']), P(n['nodes'][b]['p'])], fill=(255, 170, 0), width=2)
    for i, nd in enumerate(n['nodes']):
        c = P(nd['p']); r = max(2, nd['rc'] * S); dr.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], outline=(255, 170, 0)); dr.text((c[0] + 3, c[1] + 3), str(i), fill=(200, 100, 0))
for rt in D['routes']:
    dr.line([P(a) for a in rt['pts']], fill=(0, 120, 255) if not rt['net'] else (200, 0, 200), width=2)
for w in D['walls']:
    if not (x0 <= w[0] <= x1 and z0 <= w[1] <= z1): continue
    dr.line([P(w[:2]), P(w[2:4])], fill=(220, 0, 0), width=1)
for o in D['open']:
    c = P((o['x'], o['z'])); dr.line([c, P((o['x'] + o['nx'] * 3, o['z'] + o['nz'] * 3))], fill=(0, 0, 200), width=3); dr.text((c[0] + 4, c[1] - 12), o['id'] + ' y%.1f' % o['y'], fill=(0, 0, 200))
# scale bar 10 m
dr.line([(10, H - 10), (10 + 10 * S, H - 10)], fill=(0, 0, 0), width=3); dr.text((10, H - 25), '10 m', fill=(0, 0, 0))
im.save(OUT); print(OUT, W, H)
