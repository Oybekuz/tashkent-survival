"""Writes bake_cases.json: what PIL / scipy.ndimage return for the raster calls bake_terrain.py makes (polygon fill, lines,
distance_transform_edt with indices, gaussian_filter, map_coordinates order 3 / 1 with mode 'nearest').
  tools/.venv/bin/python -I server/worldgen/testdata/bake_cases.py"""
import json, os
import numpy as np
from scipy import ndimage as ndi
from PIL import Image, ImageDraw

rng = np.random.default_rng(7)
out = {}
N = 32
polys = []
for k in range(40):
    m = int(rng.integers(3, 12))
    c = rng.uniform(-6, N + 6, 2); r = rng.uniform(3, 20)
    a = np.sort(rng.uniform(0, 2 * np.pi, m)) if k % 3 else rng.uniform(0, 2 * np.pi, m)
    rr = r * rng.uniform(0.3, 1.0, m)
    pts = [(float(c[0] + q * np.cos(t)), float(c[1] + q * np.sin(t))) for q, t in zip(rr, a)]
    if k % 5 == 0: pts = [(round(x), round(y)) for x, y in pts]
    if k % 7 == 0: pts = [(round(x * 2) / 2, round(y * 2) / 2) for x, y in pts]
    closed = pts + [pts[0]]
    img = Image.new('L', (N, N), 0); ImageDraw.Draw(img).polygon(closed, fill=1)
    f = Image.new('F', (N, N), 0.0); ImageDraw.Draw(f).polygon(closed, fill=1.0)
    assert (np.asarray(f) == np.asarray(img)).all()
    polys.append({'pts': [v for p in closed for v in p], 'img': np.asarray(img).ravel().tolist()})
out['polys'] = polys
lines = []
img = Image.new('L', (N, N), 0); d = ImageDraw.Draw(img)
for k in range(60):
    p = rng.uniform(-5, N + 5, 4)
    if k % 6 == 1: p[2] = p[0]
    if k % 6 == 2: p[3] = p[1]
    if k % 6 == 3: p[2:] = p[:2] + rng.uniform(-1.5, 1.5, 2)
    if k % 6 == 4: p = np.round(p)
    lines.append([float(v) for v in p])
    d.line([(p[0], p[1]), (p[2], p[3])], fill=k + 1)
out['lines'] = {'segs': lines, 'img': np.asarray(img).ravel().tolist()}
edts = []
for k in range(6):
    ny, nx = 37, 45
    m = rng.random((ny, nx)) < (0.97 if k < 3 else 0.995)
    if k == 2: m[:, :] = True; m[18, 10] = m[18, 30] = m[5, 20] = m[30, 20] = False
    if k == 5: m[:, :] = True; m[::6, ::8] = False
    dist, (iz, ix) = ndi.distance_transform_edt(m, return_indices=True)
    edts.append({'nx': nx, 'ny': ny, 'm': m.astype(int).ravel().tolist(), 'iz': iz.ravel().tolist(), 'ix': ix.ravel().tolist(),
                 'd': dist.ravel().tolist()})
out['edt'] = edts
g = rng.normal(0, 3, (21, 26)).astype(np.float32)
out['gauss'] = {'nx': 26, 'ny': 21, 'in': g.ravel().astype(float).tolist(), 'out': ndi.gaussian_filter(g, 1.5).ravel().astype(float).tolist()}
b = rng.normal(0, 5, (14, 17))
cr = rng.uniform(-3, 20, 200); cc = rng.uniform(-3, 20, 200)
out['spline'] = {'nx': 17, 'ny': 14, 'g': b.ravel().tolist(), 'r': cr.tolist(), 'c': cc.tolist(),
                 'o3': ndi.map_coordinates(b, [cr, cc], order=3, mode='nearest').tolist(),
                 'o1': ndi.map_coordinates(b, [cr, cc], order=1, mode='nearest').tolist()}
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bake_cases.json'), 'w'), separators=(',', ':'))
