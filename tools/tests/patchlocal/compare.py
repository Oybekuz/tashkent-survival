# (tools/tests/patchlocal/run.sh) compare the base and patched worlds: which files changed, which building / plot ids appeared or vanished, and whether any
# building that the patches do not name changed its record
import json, glob, os, sys
B, P = 'data/test/pw/base_tiles', 'data/test/pw/patched_tiles'
patches = json.load(open('data/test/patches/test.json'))['patches']
named = {e.get('osm') or e.get('id') for e in patches}
changed = []
for f in sorted(set(os.listdir(B)) | set(os.listdir(P))):
    a, b = os.path.join(B, f), os.path.join(P, f)
    if not (os.path.exists(a) and os.path.exists(b)) or open(a, 'rb').read() != open(b, 'rb').read(): changed.append(f)
print('changed files:', len(changed), changed)
for f in changed:
    if not f.endswith('.json'): continue
    a = json.load(open(os.path.join(B, f))); b = json.load(open(os.path.join(P, f)))
    for lst, ids in (('b', 'bi'), ('hp', 'hi')):
        A = dict(zip(a.get(ids, []), a.get(lst, []))); Bb = dict(zip(b.get(ids, []), b.get(lst, [])))
        gone, new = sorted(set(A) - set(Bb)), sorted(set(Bb) - set(A))
        moved = [k for k in set(A) & set(Bb) if A[k] != Bb[k]]
        if gone or new or moved: print(f, lst, 'gone', gone, 'new', new, 'changed', moved, '(not named by a patch: %s)' % [k for k in gone + new + moved if k.lstrip('h') not in named])
        assert len(set(b.get(ids, []))) == len(b.get(ids, [])), 'duplicate ids in ' + f
    other = [k for k in set(a) | set(b) if k not in ('b', 'bi', 'hp', 'hi') and a.get(k) != b.get(k)]
    if other: print(f, 'other fields changed:', other)
# ids unique in the whole patched world
seen = {}
for f in glob.glob(P + '/*.json'):
    for i in json.load(open(f)).get('bi', []):
        assert i not in seen, (i, f, seen.get(i)); seen[i] = f
print('building ids in the world:', len(seen), 'all unique')
# every changed tile must touch a patched object's tile or a neighbour of it
import re
tiles = {tuple(map(int, re.match(r'(-?\d+)_(-?\d+)', f).groups())) for f in changed}
core = {t for t in tiles if any(json.load(open(os.path.join(P, '%d_%d.json' % t))).get('bi', []).count(i) or
        json.load(open(os.path.join(B, '%d_%d.json' % t))).get('bi', []).count(i) for i in named) if os.path.exists(os.path.join(P, '%d_%d.json' % t))}
far = [t for t in tiles if not any(abs(t[0] - c[0]) <= 1 and abs(t[1] - c[1]) <= 1 for c in core)]
print('FAIL: tiles changed far from every patch: %s' % far if far or not core else 'ok   only tiles at the patches changed (%d files)' % len(changed))
sys.exit(1 if far or not core else 0)
