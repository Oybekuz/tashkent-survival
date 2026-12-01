"""Stage 1 — relief.
SRTM 1-arc-second surface heights -> bare-ground estimate -> smooth base relief on an 8 m grid in game coordinates.
Usage: tools/.venv/bin/python -I tools/world/s1_relief.py
SRTM is a surface model: in a city it carries building and tree-canopy bumps. A grey opening (min then max filter)
removes bumps narrower than ~120 m while keeping valleys; a Gaussian then removes the 30 m staircase.
"""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy import ndimage as ndi
from PIL import Image
from common import *

import mapdata
# row r = latitude 42 - r/3600, column c = longitude 69 + c/3600 of the SRTM tile; map/data keeps the window this stage reads
lon_a, lat_a = unproj(BX0, BZ0 + (BNZ - 1) * BCELL)       # south-west corner
lon_b, lat_b = unproj(BX0 + (BNX - 1) * BCELL, BZ0)       # north-east corner
r0, r1 = int((42 - lat_b) * 3600) - 12, int((42 - lat_a) * 3600) + 12
c0, c1 = int((lon_a - 69) * 3600) - 12, int((lon_b - 69) * 3600) + 12
win, wr0, wc0 = mapdata.relief()
assert wr0 == r0 and wc0 == c0 and win.shape == (r1 - r0, c1 - c0), 'map/data/relief does not match the relief grid: write map/data again'
sub = win
log('srtm window', sub.shape, 'range', sub.min(), sub.max())

opened = ndi.grey_opening(sub, size=(5, 7))
smooth = ndi.gaussian_filter(opened, sigma=(2.7, 3.6))       # px are 31 m (lat) x 23 m (lon): ~85 m either way
log('mean bump removed', float((sub - opened).mean()), 'max', float((sub - opened).max()))

xs = BX0 + np.arange(BNX) * BCELL
zs = BZ0 + np.arange(BNZ) * BCELL
lon = LON0 + xs / KX
lat = LAT0 - zs / KZ
cc = (lon - 69) * 3600 - c0
rr = (42 - lat) * 3600 - r0
R, C = np.meshgrid(rr, cc, indexing='ij')
base = ndi.map_coordinates(smooth, [R, C], order=3, mode='nearest').astype(np.float32)
# a second, wider smoothing on the 8 m grid (~100 m): the radar surface model still leaves block-sized bumps after the
# opening; real Tashkent ground is gentle (terraces excepted), and bridges / ramps / pads read badly on a bumpy base
base = ndi.gaussian_filter(base, sigma=12, mode='nearest').astype(np.float32)
y0 = float(bilinear(base, BX0, BZ0, BCELL, 0.0, 0.0))
base -= y0
np.save(os.path.join(BUILD, 'relief8.npy'), base)
json.dump({'cell': BCELL, 'x0': BX0, 'z0': BZ0, 'nx': BNX, 'nz': BNZ, 'sea_level_of_y0': y0},
          open(os.path.join(BUILD, 'relief8.json'), 'w'))
log('base relief', base.shape, 'y range', float(base.min()), float(base.max()), '| y=0 is', round(y0, 1), 'm above sea level')

gz, gx = np.gradient(base, BCELL)
slope = np.hypot(gx, gz)
log('slope %: median', round(float(np.median(slope)) * 100, 2), 'p95', round(float(np.percentile(slope, 95)) * 100, 2), 'max', round(float(slope.max()) * 100, 1))

# preview: hillshade + height tint, with the playable boundary
light = np.array([-0.6, -0.6, 0.55]); light /= np.linalg.norm(light)
k = 12.0                                                       # vertical exaggeration for the picture only
n = np.dstack([-gx * k, -gz * k, np.ones_like(base)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
shade = np.clip((n @ light), 0, 1)
t = (base - base.min()) / (base.max() - base.min())
rgb = np.dstack([60 + 150 * t, 110 + 90 * t, 70 + 60 * (1 - t)]) * (0.35 + 0.75 * shade[..., None])
img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
from PIL import ImageDraw
d = ImageDraw.Draw(img)
b = BOUNDARY
pts = [((b[i] - BX0) / BCELL, (b[i + 1] - BZ0) / BCELL) for i in range(0, len(b), 2)]
d.line(pts + [pts[0]], fill=(255, 255, 255), width=3)
img.resize((img.width // 3, img.height // 3), Image.LANCZOS).save(os.path.join(BUILD, 'relief_preview.jpg'), quality=88)
log('preview written')
