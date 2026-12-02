"""Chain branches from the owner's lists -> map patches.
  tools/.venv/bin/python -I tools/chain_patches.py [locations/]      writes map/patches/chain_<name>.json, prints a report
A list is locations/<name>_coordinates.json: {"coords": [[lat, lon], ...]} (latitude first). For every point inside the playable
city: when the map data already has a branch of that chain within MATCH metres it is left as it is; otherwise an `add` patch puts
a point there with the chain's tags (CHAINS below). Map branches that no point of the list is near are only reported (the lists are
community-collected and may have gaps, so they stay). Ids are made from the coordinates, so running it again gives the same ids.
"""
import os, sys, re, json, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'world'))
from shapely.geometry import Polygon, Point
from shapely.prepared import prep
import mapdata
from common import ROOT, BOUNDARY, proj, projs

MATCH = 60.0          # metres: a map branch this near a listed point is the same branch
SAME = 12.0           # metres: two points of one list this near each other are one branch
# file name -> (patch name, chain match on brand / name, tags of an added point)
CHAINS = {
    'korzinka': ('korzinka', r'korzinka|корзинка', {'shop': 'supermarket', 'brand': 'Korzinka', 'name': 'Korzinka'}),
    'havas': ('havas', r'havas|хавас', {'shop': 'supermarket', 'brand': 'Havas', 'name': 'Havas'}),
    'safia': ('safia', r'safia|сафия', {'shop': 'confectionery', 'brand': 'Safia', 'name': 'Safia'}),
    'kfc': ('kfc', r'\bkfc\b', {'amenity': 'fast_food', 'cuisine': 'chicken', 'brand': 'KFC', 'name': 'KFC'}),
    'look': ('look', r'^look\b', {'amenity': 'fast_food', 'brand': 'Look', 'name': 'Look'}),
    'uzum_market': ('uzum', r'uzum', {'shop': 'outpost', 'brand': 'Uzum Market', 'name': 'Uzum Market'}),
}
SHOPKEYS = ('shop', 'amenity', 'office')

def main(src):
    B = Polygon(list(zip(BOUNDARY[0::2], BOUNDARY[1::2]))); BP = prep(B)
    A, L, N = mapdata.load_raw()                       # the map data without patches (our own patches are rewritten here)
    objs = [(oid, proj(lon, lat), t) for oid, lon, lat, t in N]
    for oid, fw, rings, t in A:
        P = projs(rings[0][0]); objs.append((oid, (sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P)), t))
    os.makedirs(os.path.join(ROOT, 'map', 'patches'), exist_ok=True)
    report = {}
    for f in sorted(os.listdir(src)):
        m = re.match(r'(.+)_coordinates\.json$', f)
        if not m or m.group(1) not in CHAINS: continue
        name, rx, tags = CHAINS[m.group(1)]; rx = re.compile(rx, re.I)
        have = [(oid, xy) for oid, xy, t in objs if any(k in t for k in SHOPKEYS) and BP.contains(Point(*xy))
                and rx.search(' '.join(t.get(k, '') for k in ('brand', 'brand:en', 'name', 'name:en', 'name:ru', 'name:uz')))]
        pts = json.load(open(os.path.join(src, f)))['coords']
        out, seen, matched, outside, dup = [], [], set(), 0, 0
        for lat, lon in pts:
            x, z = proj(lon, lat)
            if not BP.contains(Point(x, z)): outside += 1; continue
            if any(math.hypot(x - a, z - b) < SAME for a, b in seen): dup += 1; continue
            seen.append((x, z))
            near = min(((math.hypot(x - a, z - b), oid) for oid, (a, b) in have), default=(1e9, None))
            if near[0] < MATCH: matched.add(near[1]); continue
            pid = 'x-%s-%d-%d' % (name, round(lat * 1e5), round(lon * 1e5))
            out.append({'id': pid, 'op': 'add', 'tags': dict(tags),
                        'why': f'A {tags["name"]} branch here (community-collected branch list, 2026-12), missing from the 2026-11-12 map extract.',
                        'source': 'community-collected branch list, given by the owner 2026-12-02', 'geometry': {'type': 'Point', 'coordinates': [round(lon, 6), round(lat, 6)]}})
        fn = os.path.join(ROOT, 'map', 'patches', f'chain_{name}.json')
        json.dump({'patches': out}, open(fn, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        gone = [oid for oid, xy in have if oid not in matched]
        report[name] = {'listed': len(pts), 'outside city': outside, 'duplicates': dup, 'already in map': len(matched),
                        'added': len(out), 'map branches not in the list': len(gone), 'not in list': gone}
        print(f'{name:9s} listed {len(pts):4d}  outside {outside:3d}  dup {dup:2d}  already in map {len(matched):3d}  added {len(out):4d}'
              f'  | map has {len(have):3d}, {len(gone):3d} of them not in the list  -> {os.path.relpath(fn, ROOT)}')
    json.dump(report, open(os.path.join(ROOT, 'data', 'test', 'chains', 'patch_report.json'), 'w'), ensure_ascii=False, indent=1)

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'locations'))
