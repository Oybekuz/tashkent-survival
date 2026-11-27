"""Shared definitions for the world build (stage scripts s1_… s9_… in this folder).

Game coordinates: metres, x = east, z = south, y = up; origin at the Amir Timur statue; y = 0 is the ground there.
Tiles are 256 m; tile (tx, tz) covers x in [tx*256, (tx+1)*256), z likewise.
"""
import os, json, math, pickle, time
import numpy as np

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
CACHE = os.path.join(ROOT, 'tools', 'cache')
BUILD = os.path.join(ROOT, 'world', 'build')
OUT = os.path.join(ROOT, 'world')
LAT0, LON0 = 41.31115, 69.27970
KX, KZ = 111320.0 * math.cos(math.radians(LAT0)), 110540.0
T = 256.0

_meta1 = json.load(open(os.path.join(ROOT, 'data', 'meta.json')))
TILES = [(a[0], a[1]) for a in _meta1['tiles']]
TX0, TX1 = min(t[0] for t in TILES), max(t[0] for t in TILES)
TZ0, TZ1 = min(t[1] for t in TILES), max(t[1] for t in TILES)
BOUNDARY = _meta1['boundary']            # flat [x, z, ...] ring of the playable area

# coarse base raster: 8 m cells, one tile of margin all round
BCELL = 8.0
BX0, BZ0 = (TX0 - 1) * T, (TZ0 - 1) * T
BNX, BNZ = int((TX1 - TX0 + 3) * T / BCELL) + 1, int((TZ1 - TZ0 + 3) * T / BCELL) + 1

# fine raster baked into the tiles: 2 m cells, 129 x 129 samples per tile (edges shared with neighbours)
FCELL = 2.0
FN = int(T / FCELL) + 1

_t0 = time.time()
def log(*a):
    print('[%6.1fs]' % (time.time() - _t0), *a, flush=True)

def proj(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)

def unproj(x, z):
    return (LON0 + x / KX, LAT0 - z / KZ)

def projs(pts):
    return [proj(a, b) for a, b in pts]

def load_features():
    """The frozen OSM features with the map patches applied (map/patches/*.json, tools/world/patches.py)."""
    import patches
    d = pickle.load(open(os.path.join(CACHE, 'features.pkl'), 'rb'))
    return patches.apply(d['areas'], d['lines'], d['nodes'], log=lambda m: print(m, flush=True))

def bilinear(grid, x0, z0, cell, x, z):
    """Sample grid[zi, xi] (row = z) at world positions; x, z may be arrays."""
    fx = (np.asarray(x, dtype=np.float64) - x0) / cell
    fz = (np.asarray(z, dtype=np.float64) - z0) / cell
    fx = np.clip(fx, 0, grid.shape[1] - 1.001); fz = np.clip(fz, 0, grid.shape[0] - 1.001)
    ix = np.floor(fx).astype(np.int64); iz = np.floor(fz).astype(np.int64)
    ax = fx - ix; az = fz - iz
    g = grid
    return (g[iz, ix] * (1 - ax) * (1 - az) + g[iz, ix + 1] * ax * (1 - az) +
            g[iz + 1, ix] * (1 - ax) * az + g[iz + 1, ix + 1] * ax * az)

_base = None
def base_relief():
    global _base
    if _base is None:
        _base = np.load(os.path.join(BUILD, 'relief8.npy'))
    return _base

def ground(x, z):
    """Natural ground height (before any carving or grading) at world positions."""
    return bilinear(base_relief(), BX0, BZ0, BCELL, x, z)
