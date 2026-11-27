"""Map patches: small, reviewed corrections on top of the frozen OSM extract (map/patches/*.json, see map/README.md).

Every pipeline stage reads the OSM features through common.load_features() or classify.py; both pass them through apply(),
so a patch is seen the same way by every stage. The extract itself is never changed.

  tools/.venv/bin/python -I tools/world/patches.py --check     validate the files; with tools/cache/features.pkl also show
                                                              what each id matches (name, tags) and report unknown ids
  tools/.venv/bin/python -I tools/world/patches.py --digest    print the checksum of all patches (tools/build_world.sh uses it)
"""
import glob
import hashlib
import json
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
DIR = os.path.join(ROOT, 'map', 'patches')
ID = re.compile(r'^[nwr][1-9][0-9]{0,15}$')
OPS = ('remove', 'tags')


class PatchError(Exception):
    pass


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
            extra = set(e) - {'osm', 'op', 'set', 'why', 'source', 'by'}
            if extra:
                raise PatchError(f'{where}: unknown field(s) {sorted(extra)}')
            osm = e.get('osm')
            if not isinstance(osm, str) or not ID.match(osm):
                raise PatchError(f'{where}: "osm" must look like "w123456" (w = way, r = relation, n = node)')
            if e.get('op') not in OPS:
                raise PatchError(f'{where}: "op" must be one of {OPS}')
            if not isinstance(e.get('why'), str) or len(e['why'].strip()) < 10:
                raise PatchError(f'{where}: "why" must explain the change (at least a short sentence)')
            if e['op'] == 'tags':
                s = e.get('set')
                if not isinstance(s, dict) or not s or not all(isinstance(k, str) and (v is None or isinstance(v, str)) for k, v in s.items()):
                    raise PatchError(f'{where}: "set" must map tag names to strings (or null to delete a tag)')
            elif 'set' in e:
                raise PatchError(f'{where}: "set" is only for op "tags"')
            if osm in seen:
                raise PatchError(f'{where}: {osm} is already patched in {seen[osm]}; keep one entry per object')
            seen[osm] = where
            out.append(e)
    return out


def digest(entries=None):
    entries = load() if entries is None else entries
    canon = json.dumps([{k: e[k] for k in ('osm', 'op', 'set') if k in e} for e in entries], sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(canon.encode()).hexdigest()


def apply(areas, lines, nodes, log=None):
    """Feature lists as stored in features.pkl -> the same lists with the patches applied (removed objects dropped, tags
    changed on copies). Area records are (orig_id, from_way, rings, tags), lines (id, pts, tags), nodes (id, lon, lat, tags)."""
    entries = load()
    if not entries:
        return areas, lines, nodes
    P = {e['osm']: e for e in entries}
    hit = set()

    def fix(key, t):
        e = P.get(key)
        if e is None:
            return t
        hit.add(key)
        if e['op'] == 'remove':
            return None
        t = dict(t)
        for k, v in e['set'].items():
            if v is None:
                t.pop(k, None)
            else:
                t[k] = v
        return t

    A = []
    for a in areas:
        t = fix(('w' if a[1] else 'r') + str(a[0]), a[3])
        if t is not None:
            A.append(a if t is a[3] else (a[0], a[1], a[2], t))
    L = []
    for l in lines:
        t = fix('w' + str(l[0]), l[2])
        if t is not None:
            L.append(l if t is l[2] else (l[0], l[1], t))
    N = []
    for n in nodes:
        t = fix('n' + str(n[0]), n[3])
        if t is not None:
            N.append(n if t is n[3] else (n[0], n[1], n[2], t))
    if log:
        miss = sorted(set(P) - hit)
        log('map patches: %d (%d removed, %d retagged)%s' % (
            len(entries), sum(1 for e in entries if e['op'] == 'remove' and e['osm'] in hit),
            sum(1 for e in entries if e['op'] == 'tags' and e['osm'] in hit),
            ('; not in the extract: ' + ' '.join(miss)) if miss else ''))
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
    fp = os.path.join(ROOT, 'tools', 'cache', 'features.pkl')
    if not E or not os.path.exists(fp):
        if E:
            print('(tools/cache/features.pkl not found: run  node tools/setup.mjs --inputs  to see what each id matches)')
        sys.exit(0)
    import pickle
    d = pickle.load(open(fp, 'rb'))
    found = {}
    for a in d['areas']:
        found[('w' if a[1] else 'r') + str(a[0])] = a[3]
    for l in d['lines']:
        found.setdefault('w' + str(l[0]), l[2])
    for n in d['nodes']:
        found['n' + str(n[0])] = n[3]
    bad = 0
    for e in E:
        t = found.get(e['osm'])
        if t is None:
            bad += 1
            print(f"  {e['osm']:>14}  NOT IN THE EXTRACT (wrong id, or outside greater Tashkent)")
            continue
        name = t.get('name') or t.get('name:en') or t.get('name:uz') or ''
        kind = ', '.join(f'{k}={t[k]}' for k in ('building', 'amenity', 'shop', 'highway', 'landuse', 'natural', 'leisure') if k in t)
        what = 'remove' if e['op'] == 'remove' else 'set ' + ', '.join(f'{k}={v}' for k, v in e['set'].items())
        print(f"  {e['osm']:>14}  {what:<32} {kind} {('“' + name + '”') if name else ''}")
    sys.exit(1 if bad else 0)
