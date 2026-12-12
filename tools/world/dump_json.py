"""Reference dumps for the Go port of the world build (design/wip/go-worldgen/PLAN.md): every pickle and .npy in a build folder
as gzipped JSON in a neutral form both languages read.
  python -I tools/world/dump_json.py <build dir> <out dir> [names...]    (no names: every *.pkl / *.npy)
  python -I tools/world/dump_json.py --features <out dir>                 mapdata.load() (map data + patches) as features.json.gz
  python -I tools/world/dump_json.py --classify <out dir>                 classify.B / BOUND / LANDMARKS as classify.json.gz
Encoding: dict with str keys -> object; other keys -> {"_kv": [[k, v], ...]}; tuple / list -> array; set -> {"_set": sorted};
numpy array -> {"_nd": dtype, "shape": [...], "data": flat}; numpy scalar -> number; shapely geometry -> {"_g": type, "c": coords}
with coords: Point [x, y], LineString / LinearRing [x0, y0, x1, y1 ...], Polygon [ring, ...] (exterior first), Multi* / collection
[part, ...] of the part's coords (collections: [[type, coords], ...]). Floats as Python writes them (repr, round-trips)."""
import os, sys, json, gzip, pickle, math
import numpy as np
import shapely
from shapely.geometry.base import BaseGeometry

def flat(cs): return [v for p in cs for v in p[:2]]
def geo(g):
    t = g.geom_type
    if t == 'Point': c = list(g.coords[0][:2]) if not g.is_empty else []
    elif t in ('LineString', 'LinearRing'): c = flat(g.coords)
    elif t == 'Polygon': c = [] if g.is_empty else [flat(g.exterior.coords)] + [flat(r.coords) for r in g.interiors]
    elif t == 'GeometryCollection': return {'_g': t, 'c': [geo(p) for p in g.geoms]}
    else: c = [geo(p)['c'] for p in g.geoms]
    return {'_g': t, 'c': c}

def enc(o):
    if isinstance(o, BaseGeometry): return geo(o)
    if isinstance(o, dict):
        if all(isinstance(k, str) for k in o): return {k: enc(v) for k, v in o.items()}
        return {'_kv': [[enc(k), enc(v)] for k, v in o.items()]}
    if isinstance(o, (list, tuple)): return [enc(v) for v in o]
    if isinstance(o, (set, frozenset)): return {'_set': [enc(v) for v in sorted(o, key=lambda v: (str(type(v)), v))]}
    if isinstance(o, np.ndarray):
        if o.dtype == object: return {'_nd': 'object', 'shape': list(o.shape), 'data': [enc(v) for v in o.ravel()]}
        return {'_nd': str(o.dtype), 'shape': list(o.shape), 'data': o.ravel().tolist()}
    if isinstance(o, np.generic): return o.item()
    if isinstance(o, float) and not math.isfinite(o): return {'_f': repr(o)}
    if isinstance(o, (str, int, float, bool)) or o is None: return o
    if isinstance(o, bytes): return {'_b': o.hex()}
    raise TypeError('cannot encode %r' % type(o))

def write(obj, path):
    with gzip.open(path, 'wt', encoding='utf-8', compresslevel=3) as f: json.dump(enc(obj), f, separators=(',', ':'))
    print(path, os.path.getsize(path) // 1024, 'KB', flush=True)

if __name__ == '__main__':
    if sys.argv[1] == '--features':
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import mapdata
        A, L, N = mapdata.load(log=lambda m: None)
        out = sys.argv[2]; os.makedirs(out, exist_ok=True)
        write({'areas': A, 'lines': L, 'nodes': N}, os.path.join(out, 'features.json.gz'))
        sys.exit(0)
    if sys.argv[1] == '--classify':
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import classify as C
        out = sys.argv[2]; os.makedirs(out, exist_ok=True)
        write({'B': C.B, 'BOUND': C.BOUND, 'LANDMARKS': C.LANDMARKS}, os.path.join(out, 'classify.json.gz'))
        sys.exit(0)
    src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
    names = sys.argv[3:] or sorted(f for f in os.listdir(src) if f.endswith('.pkl') or f.endswith('.npy'))
    for n in names:
        p = os.path.join(src, n)
        obj = np.load(p, allow_pickle=False) if n.endswith('.npy') else pickle.load(open(p, 'rb'))
        write(obj, os.path.join(out, n.rsplit('.', 1)[0] + '.json.gz'))
