"""Map patches: small, reviewed corrections on top of the frozen map data (map/patches/*.json, see map/README.md).

Every pipeline stage reads the map through mapdata.load(), which passes it through apply(), so a patch is seen the same
way by every stage. The map data itself (map/data/) is never edited by hand.

  tools/.venv/bin/python -I tools/world/patches.py --check     validate the files and show what each patch touches
  tools/.venv/bin/python -I tools/world/patches.py --digest    print the checksum of all patches

Operations:  remove (leave an object out), tags (change / delete tags), reshape (new geometry for an object),
             add (a new object with its own id "x-...": a building, road, path, park, point of interest).
Geometry is GeoJSON in longitude / latitude (what geojson.io or any GIS tool gives): Polygon for areas (buildings,
parks, land use), LineString for roads / paths / canals, Point for points of interest.
"""
import glob
import hashlib
import json
import math
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
DIR = os.environ.get('MAP_PATCHES') or os.path.join(ROOT, 'map', 'patches')     # (another folder: tests only)
ID = re.compile(r'^[nwr][1-9][0-9]{0,15}$')          # an object of the map data: w = way, r = relation, n = node
NEW = re.compile(r'^x-[a-z0-9][a-z0-9-]{2,47}$')     # an added object: its id in the game for good
OPS = ('remove', 'tags', 'reshape', 'add')
# the area the generator builds (with some margin), longitude / latitude
LON_MIN, LON_MAX, LAT_MIN, LAT_MAX = 69.05, 69.50, 41.15, 41.45


class PatchError(Exception):
    pass


def _geometry(g, where, kind=None):
    """Checks a GeoJSON geometry; returns ('area', [ring]) / ('line', pts) / ('node', (lon, lat)) with (lon, lat) tuples."""
    if not isinstance(g, dict) or g.get('type') not in ('Polygon', 'LineString', 'Point'):
        raise PatchError(f'{where}: "geometry" must be a GeoJSON Polygon, LineString or Point')
    c = g.get('coordinates')

    def pt(p):
        if not (isinstance(p, list) and len(p) in (2, 3) and all(isinstance(v, (int, float)) and math.isfinite(v) for v in p)):
            raise PatchError(f'{where}: a coordinate must be [longitude, latitude]')
        lon, lat = float(p[0]), float(p[1])
        if not (LON_MIN <= lon <= LON_MAX and LAT_MIN <= lat <= LAT_MAX):
            raise PatchError(f'{where}: [{lon}, {lat}] is outside Tashkent (GeoJSON is [longitude, latitude], longitude first)')
        return (lon, lat)
    if g['type'] == 'Point':
        out = ('node', pt(c))
    elif g['type'] == 'LineString':
        if not isinstance(c, list) or len(c) < 2:
            raise PatchError(f'{where}: a LineString needs at least 2 points')
        out = ('line', [pt(p) for p in c])
    else:
        if not isinstance(c, list) or len(c) != 1 or not isinstance(c[0], list) or len(c[0]) < 4:
            raise PatchError(f'{where}: a Polygon needs one outline (no holes) of at least 3 corners, closed (last point = first)')
        ring = [pt(p) for p in c[0]]
        if ring[0] != ring[-1]:
            raise PatchError(f'{where}: the Polygon outline must be closed (its last point equal to its first)')
        out = ('area', ring)
    if kind and out[0] != kind:
        raise PatchError(f'{where}: {kind} expected for this object, got a {g["type"]}')
    return out


def load():
    """All patch entries, in file then list order. Raises PatchError with the file and entry on any mistake."""
    out, seen = [], {}
    for f in sorted(glob.glob(os.path.join(DIR, '*.json'))):
        rel = os.path.relpath(f, ROOT)
        try:
            d = json.load(open(f, encoding='utf-8'))
        except ValueError as e:
            raise PatchError(f'{rel}: not valid JSON ({e})')
        if not isinstance(d, dict) or not isinstance(d.get('patches'), list):
            raise PatchError(f'{rel}: must be an object with a "patches" list')
        for i, e in enumerate(d['patches']):
            where = f'{rel} entry {i + 1}'
            if not isinstance(e, dict):
                raise PatchError(f'{where}: must be an object')
            op = e.get('op')
            if op not in OPS:
                raise PatchError(f'{where}: "op" must be one of {OPS}')
            allowed = {'op', 'why', 'source', 'by'} | ({'id', 'tags', 'geometry'} if op == 'add' else {'osm', 'set', 'geometry'})
            extra = set(e) - allowed
            if extra:
                raise PatchError(f'{where}: field(s) {sorted(extra)} not allowed for op "{op}"')
            if not isinstance(e.get('why'), str) or len(e['why'].strip()) < 10:
                raise PatchError(f'{where}: "why" must explain the change (at least a short sentence)')
            if op == 'add':
                key = e.get('id')
                if not isinstance(key, str) or not NEW.match(key):
                    raise PatchError(f'{where}: "id" must look like "x-school-110" (x-, then 3-48 lowercase letters, digits, dashes)')
                t = e.get('tags')
                if not isinstance(t, dict) or not t or not all(isinstance(k, str) and isinstance(v, str) for k, v in t.items()):
                    raise PatchError(f'{where}: "tags" must map OSM tag names to strings, e.g. {{"building": "school"}}')
                _geometry(e.get('geometry'), where)
            else:
                key = e.get('osm')
                if not isinstance(key, str) or not ID.match(key):
                    raise PatchError(f'{where}: "osm" must look like "w123456" (w = way, r = relation, n = node)')
                if op == 'tags':
                    s = e.get('set')
                    if not isinstance(s, dict) or not s or not all(isinstance(k, str) and (v is None or isinstance(v, str)) for k, v in s.items()):
                        raise PatchError(f'{where}: "set" must map tag names to strings (or null to delete a tag)')
                elif 'set' in e:
                    raise PatchError(f'{where}: "set" is only for op "tags"')
                if op == 'reshape':
                    _geometry(e.get('geometry'), where, {'n': 'node'}.get(key[0]))
                elif 'geometry' in e:
                    raise PatchError(f'{where}: "geometry" is only for ops "reshape" and "add"')
            if key in seen:
                raise PatchError(f'{where}: {key} is already used in {seen[key]}; keep one entry per object')
            seen[key] = where
            out.append(e)
    return out


def digest(entries=None):
    entries = load() if entries is None else entries
    canon = json.dumps([{k: e[k] for k in ('osm', 'id', 'op', 'set', 'tags', 'geometry') if k in e} for e in entries],
                       sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(canon.encode()).hexdigest()


def apply(areas, lines, nodes, log=None):
    """Map data lists -> the same lists with the patches applied (removed objects dropped, tags / geometry changed on copies,
    added objects at the end in patch order). Area records are (id, from_way, rings, tags) with rings [(outer, [holes])],
    lines (id, pts, tags), nodes (id, lon, lat, tags); an added object's id is its "x-..." string."""
    entries = load()
    if not entries:
        return areas, lines, nodes
    P = {e['osm']: e for e in entries if 'osm' in e}
    hit, n_op = set(), {}

    def fix(key, t):
        e = P.get(key)
        if e is None:
            return t, None
        hit.add(key)
        n_op[e['op']] = n_op.get(e['op'], 0) + 1
        if e['op'] == 'remove':
            return None, None
        if e['op'] == 'reshape':
            return t, _geometry(e['geometry'], key)
        t = dict(t)
        for k, v in e['set'].items():
            if v is None:
                t.pop(k, None)
            else:
                t[k] = v
        return t, None

    A, L, N = [], [], []
    for a in areas:
        t, g = fix(('w' if a[1] else 'r') + str(a[0]), a[3])
        if t is None:
            continue
        if g is not None:
            if g[0] != 'area':
                raise PatchError(f"w{a[0]}: it is an area; reshape it with a Polygon")
            A.append((a[0], a[1], [(g[1], [])], t))
        else:
            A.append(a if t is a[3] else (a[0], a[1], a[2], t))
    for l in lines:
        t, g = fix('w' + str(l[0]), l[2])
        if t is None:
            continue
        if g is not None:
            if g[0] != 'line':
                raise PatchError(f"w{l[0]}: it is a line; reshape it with a LineString")
            L.append((l[0], g[1], t))
        else:
            L.append(l if t is l[2] else (l[0], l[1], t))
    for n in nodes:
        t, g = fix('n' + str(n[0]), n[3])
        if t is None:
            continue
        if g is not None:
            N.append((n[0], g[1][0], g[1][1], t))
        else:
            N.append(n if t is n[3] else (n[0], n[1], n[2], t))
    added = 0
    for e in entries:
        if e['op'] != 'add':
            continue
        kind, g = _geometry(e['geometry'], e['id'])
        t = dict(e['tags'])
        if kind == 'area':
            A.append((e['id'], True, [(g, [])], t))
        elif kind == 'line':
            L.append((e['id'], g, t))
        else:
            N.append((e['id'], g[0], g[1], t))
        added += 1
    if log:
        miss = sorted(set(P) - hit)
        log('map patches: %d (%s, %d added)%s' % (
            len(entries), ', '.join('%d %s' % (n_op.get(o, 0), o) for o in ('remove', 'tags', 'reshape')), added,
            ('; not in the map data: ' + ' '.join(miss)) if miss else ''))
    return A, L, N


if __name__ == '__main__':
    try:
        E = load()
    except PatchError as err:
        print('PATCH ERROR:', err)
        sys.exit(1)
    if '--digest' in sys.argv:
        print(digest(E))
        sys.exit(0)
    print(f'{len(E)} patch(es) in map/patches/, all valid.')
    if not E:
        sys.exit(0)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import mapdata
    A, L, N = mapdata.load_raw()
    found = {}
    for a in A:
        found[('w' if a[1] else 'r') + str(a[0])] = ('area', a[3])
    for l in L:
        found.setdefault('w' + str(l[0]), ('line', l[2]))
    for n in N:
        found['n' + str(n[0])] = ('node', n[3])
    bad = 0
    for e in E:
        if e['op'] == 'add':
            t = e['tags']; kind = _geometry(e['geometry'], e['id'])[0]
            if e['id'] in found:
                bad += 1
                print(f"  {e['id']:>16}  ALREADY USED by an object of the map data"); continue
        else:
            f = found.get(e['osm'])
            if f is None:
                bad += 1
                print(f"  {e['osm']:>16}  NOT IN THE MAP DATA (wrong id, outside the city, or nothing the generator uses)")
                continue
            kind, t = f
            if e['op'] == 'reshape' and _geometry(e['geometry'], e['osm'])[0] != kind:
                bad += 1
                print(f"  {e['osm']:>16}  is a{'n' if kind == 'area' else ''} {kind}: reshape it with a {dict(area='Polygon', line='LineString', node='Point')[kind]}")
                continue
        name = t.get('name') or t.get('name:en') or t.get('name:uz') or ''
        what = ', '.join(f'{k}={t[k]}' for k in ('building', 'amenity', 'shop', 'highway', 'landuse', 'natural', 'leisure', 'waterway') if k in t)
        op = {'remove': 'remove', 'reshape': 'new ' + kind + ' outline', 'add': 'add ' + kind}.get(e['op']) or \
            'set ' + ', '.join(f'{k}={v}' for k, v in e['set'].items())
        print(f"  {e.get('osm') or e['id']:>16}  {op:<32} {what} {('“' + name + '”') if name else ''}")
    sys.exit(1 if bad else 0)
