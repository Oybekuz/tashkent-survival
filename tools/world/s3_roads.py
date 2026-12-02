"""Stage 3 — roads and bridges (network, elevations, profiles).
Usage: tools/.venv/bin/python -I tools/world/s3_roads.py   ->  world/build/roads.pkl

Every way gets a dense 3D profile. At grade the road follows the natural relief; a bridge that crosses another road or a
railway is lifted to clear it and the roads leading to it ramp up on embankments (max 4.5 % grade); a bridge that only
spans water or a dip runs straight between its two abutments.

Road tunnels (tunnel=yes and the like; not building passages or culverts, which stay at grade) run below the ground: every
connected tunnel structure sits `depth` under the natural ground (clear height + roof + cover, by class), and the roads that
continue it straight on ramp down to it in an open cut (6 % main roads, 8 % minor, 12 % service). Where no continuation is long
enough, the tunnel's own ends become the ramp. Per way the profile carries, besides y: dr (depth of the road under the surface it
would have at grade, per dense sample), ys (that surface), cov (1 = covered: roof fits under the ground), tp = (clear, roof).
"""
import os, sys, pickle, heapq
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collections import defaultdict
import numpy as np
import shapely
from shapely.geometry import LineString, box
from shapely.strtree import STRtree
from scipy.sparse import lil_matrix
from scipy.sparse.linalg import spsolve
from common import *

# class ids (0..10 as in the first version of the map, 11+ new)
C_TRUNK, C_PRIMARY, C_SECONDARY, C_TERTIARY, C_RESIDENTIAL, C_SERVICE, C_PEDESTRIAN, C_FOOT, C_TRACK, C_RUNWAY, C_TAXIWAY, C_LANE, C_STEPS, C_LINK = range(14)
ROADS = {
    'motorway': (C_TRUNK, 15), 'trunk': (C_TRUNK, 15), 'primary': (C_PRIMARY, 13), 'secondary': (C_SECONDARY, 11), 'tertiary': (C_TERTIARY, 9),
    'motorway_link': (C_LINK, 7.5), 'trunk_link': (C_LINK, 7.5), 'primary_link': (C_LINK, 7), 'secondary_link': (C_LINK, 6.5), 'tertiary_link': (C_LINK, 6),
    'residential': (C_RESIDENTIAL, 6.5), 'unclassified': (C_RESIDENTIAL, 6.5), 'road': (C_RESIDENTIAL, 6), 'busway': (C_RESIDENTIAL, 7),
    'living_street': (C_LANE, 4.6), 'service': (C_SERVICE, 3.8), 'pedestrian': (C_PEDESTRIAN, 6), 'footway': (C_FOOT, 2.2), 'path': (C_FOOT, 1.8),
    'cycleway': (C_FOOT, 2.0), 'steps': (C_STEPS, 2.4), 'track': (C_TRACK, 3.0),
}
CLEAR_ROAD, CLEAR_RAIL = 5.8, 6.8          # deck surface above the road / rail it crosses
GRADE = {C_STEPS: 0.5, C_FOOT: 0.085, C_PEDESTRIAN: 0.085}
STEP = 6.0                                  # profile sample spacing

def fnum(s):
    try: return float(str(s).replace(',', '.').split()[0].split(';')[0])
    except Exception: return None

AREAS, LINES, NODES = load_features()
region = box((TX0 - 0.5) * T, (TZ0 - 0.5) * T, (TX1 + 1.5) * T, (TZ1 + 1.5) * T)
rx0, rz0, rx1, rz1 = region.bounds

ways, rails = [], []
for oid, pts, t in LINES:
    hw, rw = t.get('highway'), t.get('railway')
    if hw in ROADS and t.get('area') != 'yes':
        P = np.array(projs(pts))
        if P[:, 0].max() < rx0 or P[:, 0].min() > rx1 or P[:, 1].max() < rz0 or P[:, 1].min() > rz1: continue
        cls, w = ROADS[hw]
        ln = fnum(t.get('lanes'))
        if ln and cls <= C_RESIDENTIAL: w = max(w * 0.6, min(26, ln * 3.5 + 1.0))
        wd = fnum(t.get('width'))
        if wd and 1.5 < wd < 40 and cls >= C_RESIDENTIAL: w = wd
        tun = t.get('tunnel') not in (None, 'no')
        under = tun and t.get('tunnel') not in ('building_passage', 'culvert')
        if tun and cls in (C_FOOT, C_STEPS, C_PEDESTRIAN) and t.get('tunnel') != 'building_passage': continue   # pedestrian underpasses: not modelled
        br = t.get('bridge') not in (None, 'no')
        layer = fnum(t.get('layer'))
        layer = int(layer) if layer is not None else (1 if br else (-1 if tun and t.get('tunnel') == 'yes' else 0))
        ways.append({'id': oid, 'cls': cls, 'hw': hw, 'w': w, 'lanes': int(ln) if ln else 0, 'oneway': t.get('oneway') == 'yes', 'bridge': br, 'tunnel': tun, 'under': under,
                     'layer': layer, 'name': (t.get('name') or t.get('name:uz') or t.get('name:ru') or '')[:60], 'surface': t.get('surface') or '',
                     'lit': t.get('lit') == 'yes', 'sidewalk': t.get('sidewalk') or '', 'keys': [(round(a, 7), round(b, 7)) for a, b in pts], 'P': P})
    elif rw in ('rail', 'light_rail', 'tram', 'narrow_gauge', 'subway') and t.get('tunnel') in (None, 'no'):
        P = np.array(projs(pts))
        if P[:, 0].max() < rx0 or P[:, 0].min() > rx1 or P[:, 1].max() < rz0 or P[:, 1].min() > rz1: continue
        layer = fnum(t.get('layer')); br = t.get('bridge') not in (None, 'no')
        rails.append({'id': oid, 'kind': rw, 'bridge': br, 'layer': int(layer) if layer is not None else (1 if br else 0), 'P': P,
                      'keys': [(round(a, 7), round(b, 7)) for a, b in pts], 'service': t.get('service') or ''})
log('ways', len(ways), 'rails', len(rails), '| bridges', sum(w['bridge'] for w in ways), 'tunnels', sum(w['tunnel'] for w in ways), 'below ground', sum(w['under'] for w in ways))

# ---------------------------------------------------------------- graph
nid = {}
def node(k):
    i = nid.get(k)
    if i is None: i = nid[k] = len(nid)
    return i
for w in ways: w['n'] = [node(k) for k in w['keys']]
NN = len(nid)
nxz = np.zeros((NN, 2))
for w in ways: nxz[w['n']] = w['P']
adj = defaultdict(list)                       # node -> (neighbour, length, way index)
for wi, w in enumerate(ways):
    n, P = w['n'], w['P']
    for i in range(len(n) - 1):
        L = float(np.hypot(*(P[i + 1] - P[i])))
        adj[n[i]].append((n[i + 1], L, wi)); adj[n[i + 1]].append((n[i], L, wi))

# ---------------------------------------------------------------- which bridges cross traffic
geoms = [LineString(w['P']) for w in ways] + [LineString(r['P']) for r in rails]
tree = STRtree(geoms)
nw = len(ways)
for w in ways: w['lift'] = 0.0
ncross = 0
# A bridge clears what is really under it: the deck of a lower bridge it crosses (computed first: lower layers first) or the
# ground, plus the clearance. OSM layers only order the levels; layer=3 over ground-level roads is one level up, not three.
def under_deck(j):
    if j >= nw:
        r = rails[j - nw]; return (CLEAR_ROAD + 1.0) if r['bridge'] and r['layer'] > 0 else 0.0    # a rail bridge: one level up
    return ways[j]['lift'] if ways[j]['bridge'] else 0.0
for wi in sorted((i for i, w in enumerate(ways) if w['bridge']), key=lambda i: ways[i]['layer']):
    w = ways[wi]
    mine = set(w['keys'])
    for j in qsorted(tree, geoms[wi], predicate='intersects'):
        if j == wi: continue
        o = ways[j] if j < nw else rails[j - nw]
        if o['layer'] >= w['layer']: continue
        if j < nw and o['cls'] in (C_FOOT, C_STEPS) and w['cls'] in (C_FOOT, C_STEPS): continue
        if mine & set(o['keys']): continue                     # joined at a node: a junction, not a crossing
        clear = CLEAR_RAIL if j >= nw and o['kind'] != 'tram' else CLEAR_ROAD
        if j < nw and o['cls'] in (C_FOOT, C_STEPS, C_PEDESTRIAN): clear = 3.2
        w['lift'] = max(w['lift'], under_deck(j) + clear)
    if w['lift'] > 0: ncross += 1
log('bridges crossing traffic', ncross)

# connected bridge structures (ways joined end to end) share one lift
par = list(range(nw))
def find(a):
    while par[a] != a: par[a] = par[par[a]]; a = par[a]
    return a
bridge_at = defaultdict(list)
for wi, w in enumerate(ways):
    if w['bridge']:
        for n in w['n']: bridge_at[n].append(wi)
for n, lst in bridge_at.items():
    for a in lst[1:]: par[find(a)] = find(lst[0])
comp = defaultdict(list)
for wi, w in enumerate(ways):
    if w['bridge']: comp[find(wi)].append(wi)
for c, lst in comp.items():
    lift = max(ways[i]['lift'] for i in lst)
    for i in lst: ways[i]['lift'] = lift; ways[i]['comp'] = c
log('bridge structures', len(comp), 'lifted', sum(1 for c, l in comp.items() if ways[l[0]]['lift'] > 0))

# ---------------------------------------------------------------- lift field: ramps leading to lifted bridges
e = np.zeros(NN)
heap = []
for n, lst in bridge_at.items():
    v = max(ways[i]['lift'] for i in lst)
    if v > 0: e[n] = v; heapq.heappush(heap, (-v, n))
while heap:
    v, n = heapq.heappop(heap); v = -v
    if v < e[n] - 1e-9: continue
    for m, L, wi in adj[n]:
        w = ways[wi]
        if w['under']: continue                                 # tunnels get their own profile
        # a bridge at least as high keeps its own level; a lower one (a canal bridge on the approach to an overpass) rises
        # with the ramp instead of leaving a step where the embankment meets its deck
        if w['bridge'] and w['lift'] >= v: continue
        nv = v - GRADE.get(w['cls'], 0.045) * L
        if nv > e[m] + 1e-6 and nv > 0.02:
            e[m] = nv; heapq.heappush(heap, (-nv, m))
log('nodes on ramps', int((e > 0.02).sum()))

# ---------------------------------------------------------------- road tunnels: depth per way vertex
lift_e = e
# (clear height, roof, cover, ramp grade) by class group
TUNP = {'main': (5.0, 0.8, 1.2, 0.06), 'minor': (4.2, 0.6, 1.0, 0.08), 'service': (3.4, 0.5, 0.8, 0.12)}
# a tunnel mapped at layer -2 or lower runs under something at layer -1: in this map always the pedestrian underpasses of a
# metro station (Abdulla Qodiriy, the Small Ring Road by the O'zbekiston line). Their corridor floors lie about 4.8 m under
# the street (public/src/kit/fam_metroentry.js; vestibule floors 4.5 m down): the tunnel's roof top goes 5.4 m down, under them.
UNDER_LEVEL = 4.2
GORD = {'service': 0, 'minor': 1, 'main': 2}
def tgroup(cls):
    if cls in (C_TRUNK, C_PRIMARY, C_SECONDARY, C_TERTIARY, C_LINK): return 'main'
    return 'service' if cls == C_SERVICE else 'minor'
VEH = (C_TRUNK, C_PRIMARY, C_SECONDARY, C_TERTIARY, C_RESIDENTIAL, C_SERVICE, C_TRACK, C_LANE, C_LINK, C_PEDESTRIAN)
for w in ways: w['drv'] = np.zeros(len(w['n']))
adjv = defaultdict(list)                      # node -> (neighbour, length, way index, vertex index here, vertex index there)
for wi, w in enumerate(ways):
    n, P = w['n'], w['P']
    for i in range(len(n) - 1):
        L = float(np.hypot(*(P[i + 1] - P[i])))
        adjv[n[i]].append((n[i + 1], L, wi, i, i + 1)); adjv[n[i + 1]].append((n[i], L, wi, i + 1, i))
tpar = list(range(nw))
def tfind(a):
    while tpar[a] != a: tpar[a] = tpar[tpar[a]]; a = tpar[a]
    return a
tun_at = defaultdict(list)
for wi, w in enumerate(ways):
    if w['under']:
        for n in w['n']: tun_at[n].append(wi)
for n, lst in tun_at.items():
    for a in lst[1:]: tpar[tfind(a)] = tfind(lst[0])
tcomp = defaultdict(list)
for wi, w in enumerate(ways):
    if w['under']: tcomp[tfind(wi)].append(wi)
nramp = 0; ramp_len = 0.0; nside = [0]
def walkable(w): return not (w['under'] or w['bridge'] or w['tunnel']) and w['cls'] in VEH
for c, lst in tcomp.items():
    grp = max((tgroup(ways[i]['cls']) for i in lst), key=lambda g: GORD[g])
    clear, roof, cover, grade = TUNP[grp]
    if min(ways[i]['layer'] for i in lst) <= -2: cover += UNDER_LEVEL
    depth = clear + roof + cover
    for i in lst: ways[i]['tp'] = (clear, roof)
    nodes = set(n for i in lst for n in ways[i]['n'])
    # ends: structure nodes where an at-grade road joins, or dead ends; walk on along the straightest continuation
    ends = {}
    for n in nodes:
        inner = [e for e in adjv[n] if ways[e[2]]['under']]
        outer = [e for e in adjv[n] if not ways[e[2]]['under']]
        if not outer and len(inner) > 1: continue
        best = None
        for (m0, L0, wi0, i0, j0) in inner:                     # direction of travel out of the tunnel at n
            d_in = nxz[n] - nxz[m0]; l = np.hypot(*d_in)
            if l < 1e-6: continue
            d_in = d_in / l
            for e in outer:
                if not walkable(ways[e[2]]): continue
                d_out = nxz[e[0]] - nxz[n]; lo = np.hypot(*d_out)
                if lo < 1e-6: continue
                cs = float(d_in @ d_out / lo)
                if cs > 0.5 and (best is None or cs > best[0]): best = (cs, e, d_in)
        path = []; s_tot = 0.0; reached = False
        # a tunnel that branches off a road which goes on past the mouth (a car-park ramp beside a service road): that road
        # must not dip into a ramp and jump back up beyond the junction; the tunnel takes its whole descent inside itself
        if best is not None:
            m_b = best[1][0]
            if any(walkable(ways[e[2]]) and e[0] != m_b for e in outer): best = None; nside[0] += 1
        if best is not None:
            seen = {n}; cur = n; e = best[1]; d_prev = best[2]
            while e is not None and s_tot < depth / grade:
                m, L, wi, i, j = e
                path.append((wi, i, j, s_tot, s_tot + L)); s_tot += L
                if m in seen: break
                seen.add(m)
                if m in tun_at: reached = True; break
                d = nxz[m] - nxz[cur]; l = np.hypot(*d); d_prev = d / l if l > 1e-6 else d_prev; cur = m
                nxt = None
                for e2 in adjv[m]:
                    if not walkable(ways[e2[2]]) or e2[0] in seen: continue
                    d2 = nxz[e2[0]] - nxz[m]; l2 = np.hypot(*d2)
                    if l2 < 1e-6: continue
                    cs = float(d_prev @ d2 / l2)
                    if cs > 0.6 and (nxt is None or cs > nxt[0]): nxt = (cs, e2)
                e = nxt[1] if nxt else None
        full = reached or s_tot >= depth / grade
        deff = depth if full else min(depth, grade * s_tot)
        ends[n] = deff
        for wi, i, j, s0, s1 in path:
            w = ways[wi]
            w['drv'][i] = max(w['drv'][i], deff - grade * s0); w['drv'][j] = max(w['drv'][j], deff - grade * s1)
            w['tp'] = max(w.get('tp', (0, 0)), (clear, roof))
        if path: nramp += 1; ramp_len += min(s_tot, depth / grade)
    # inside the structure: depth limited by the ramps at its ends
    dist = {n: v for n, v in ends.items()}
    heap = [(v, n) for n, v in dist.items()]; heapq.heapify(heap)
    while heap:
        v, n = heapq.heappop(heap)
        if v > dist.get(n, 1e9) + 1e-9: continue
        for (m, L, wi, i, j) in adjv[n]:
            if not ways[wi]['under']: continue
            nv = v + grade * L
            if nv < dist.get(m, 1e9) - 1e-9: dist[m] = nv; heapq.heappush(heap, (nv, m))
    for i in lst:
        w = ways[i]
        w['drv'] = np.array([min(depth, dist.get(n, depth)) for n in w['n']])
log('tunnel structures', len(tcomp), 'ramps', nramp, 'ramp length km', round(ramp_len / 1000, 2), '| side branches (no ramp on the through road)', nside[0])
# ramps that meet: a ramp way passing a node where another ramp arrives deeper (two portals' ramps sharing roads, as in
# the car park at -16_-6) took no depth from it there, a step of up to 2.4 m at the shared node (and a parapet across the
# shallower way). Depth spreads from such nodes along ways that are already ramps, at their ramp grade;
# roads with no ramp of their own are left at grade (they meet the cut at its wall, as before).
nd = defaultdict(float); onramp = [walkable(w) and w['drv'].max() > 0 for w in ways]
for wi, w in enumerate(ways):
    if not onramp[wi]: continue
    for n_, v in zip(w['n'], w['drv']):
        if v > nd[n_]: nd[n_] = float(v)
heap = [(-v, n_) for n_, v in nd.items() if v > 0]; heapq.heapify(heap)
while heap:
    v, n_ = heapq.heappop(heap); v = -v
    if v < nd[n_] - 1e-9: continue
    for (m, L, wi, i, j) in adjv[n_]:
        if not onramp[wi]: continue
        nv = v - TUNP[tgroup(ways[wi]['cls'])][3] * L
        if nv > nd[m] + 1e-6: nd[m] = nv; heapq.heappush(heap, (-nv, m))
nj = 0
for wi, w in enumerate(ways):
    if not onramp[wi]: continue
    new = np.array([max(float(a), nd.get(n_, 0.0)) for n_, a in zip(w['n'], w['drv'])])
    if (new > w['drv'] + 1e-6).any(): nj += 1
    w['drv'] = new
log('ramp ways deepened where another ramp meets them', nj)

# ---------------------------------------------------------------- dense profiles
G = base_relief()
def densify(P, vals):
    out, ov = [P[0]], [vals[0]]
    for i in range(len(P) - 1):
        L = float(np.hypot(*(P[i + 1] - P[i]))); k = max(1, int(np.ceil(L / STEP)))
        for j in range(1, k + 1):
            f = j / k; out.append(P[i] * (1 - f) + P[i + 1] * f); ov.append(vals[i] * (1 - f) + vals[i + 1] * f)
    return np.array(out), np.array(ov)

for w in ways:
    D, ed = densify(w['P'], lift_e[w['n']])
    _, dr = densify(w['P'], w['drv'])
    w['D'] = D; w['e'] = ed; w['dr'] = np.where(dr < 0.05, 0.0, dr)
    w['ys'] = ground(D[:, 0], D[:, 1]) + ed
    w['y'] = w['ys'] - w['dr']
    if 'tp' in w:
        clear, roof = w['tp']
        w['cov'] = (w['dr'] >= clear + roof + 0.25) & bool(w['under'])

# forks of depressed ways at a small angle (a car-park ramp leaving a trench, -16_-6): the two corridors overlap over the
# wedge, about (wf_a + wf_b) / sin(angle) long, and there the drawn decks and their surfaces lie on top of each other. A deck
# that descends beside a level one left the level one up to a step above it inside the ramp's lanes. Over the wedge the
# shallower branch takes the deeper one's depth (at the same distance from the fork) and returns to its own at its ramp grade.
# A branch that climbs away from the fork (another ramp going up) is left alone: the two meet at a wall.
FORK_MAX = 60.0                                   # degrees between the branches
def ramp_grade(w): return TUNP[tgroup(w['cls'])][3]
def branch(w, i, step):
    """Dense samples of way w from sample i on in direction step: (sample indices, distances from i)."""
    D = w['D']; idx = [i]; s = [0.0]; j = i + step
    while 0 <= j < len(D):
        s.append(s[-1] + float(np.hypot(*(D[j] - D[j - step])))); idx.append(j); j += step
    return np.array(idx), np.array(s)
fork_at = defaultdict(list)
for wi, w in enumerate(ways):
    if w['bridge'] or w['dr'].max() <= 0: continue
    for i, p in enumerate(w['D']):
        if w['dr'][i] > 0: fork_at[(round(float(p[0]), 1), round(float(p[1]), 1))].append((wi, i))
nfork = 0; raise_ = defaultdict(dict)             # way -> {sample: new depth}
for key, lst in fork_at.items():
    if len(set(a for a, _ in lst)) < 2: continue
    br_ = []
    for wi, i in lst:
        for step in (-1, 1):
            if 0 <= i + step < len(ways[wi]['D']):
                idx, s = branch(ways[wi], i, step)
                d = ways[wi]['D'][idx[1]] - ways[wi]['D'][i]
                if s[1] > 1e-3: br_.append((wi, idx, s, d / s[1]))
    for a in range(len(br_)):
        for b in range(len(br_)):
            (wa, ia, sa, ua), (wb, ib, sb, ub) = br_[a], br_[b]
            if wa == wb: continue
            ang = float(np.degrees(np.arccos(np.clip(ua @ ub, -1, 1))))
            if ang >= FORK_MAX or ang < 1: continue
            A, B = ways[wa], ways[wb]                    # A: the branch that may take B's depth
            Lo = min(30.0, (A['w'] / 2 + B['w'] / 2 + 1.0) / np.sin(np.radians(ang)))
            if (A['dr'][ia[1]] - A['dr'][ia[0]]) / sa[1] < -0.02: continue      # A climbs away: another ramp
            dB = np.interp(sa, sb, B['dr'][ib], right=np.nan)
            for k in range(1, len(ia)):
                if sa[k] > Lo + 1e-6 or np.isnan(dB[k]): break
                if dB[k] > A['dr'][ia[k]] + 0.02:
                    raise_[wa][int(ia[k])] = max(raise_[wa].get(int(ia[k]), 0.0), float(dB[k])); nfork += 1
for wi, rs in raise_.items():
    w = ways[wi]; D = w['D']; g = ramp_grade(w)
    s = np.concatenate([[0.0], np.cumsum(np.hypot(*(D[1:] - D[:-1]).T))])
    for i, v in rs.items(): w['dr'] = np.maximum(w['dr'], v - g * np.abs(s - s[i]))
    w['y'] = w['ys'] - w['dr']
    if 'tp' in w: w['cov'] = (w['dr'] >= sum(w['tp']) + 0.25) & bool(w['under'])
log('fork samples deepened over the wedge', nfork, 'ways', len(raise_))

# bridges: straight (harmonic) profile between the structure's ends
nsolved = 0
for c, lst in comp.items():
    key = {}; pts = []; edges = []
    def pid(p):
        k = (round(float(p[0]), 2), round(float(p[1]), 2))
        if k not in key: key[k] = len(pts); pts.append(p)
        return key[k]
    for wi in lst:
        D = ways[wi]['D']; ids = [pid(p) for p in D]; ways[wi]['pid'] = ids
        for a, b in zip(ids[:-1], ids[1:]):
            if a != b: edges.append((a, b, float(np.hypot(*(pts[a] - pts[b])))))
    n = len(pts)
    # terminals: structure points that are also on a non-bridge way, or dangling ends
    deg = np.zeros(n, int)
    for a, b, L in edges: deg[a] += 1; deg[b] += 1
    fixed = np.zeros(n, bool); efix = np.zeros(n)
    for wi in lst:
        w = ways[wi]
        for gi, p in zip(w['n'], w['P']):
            k = pid(p); efix[k] = max(efix[k], lift_e[gi])          # the ramp height there (0 off ramps)
            if any(not ways[x[2]]['bridge'] for x in adj[gi]): fixed[k] = True
    fixed |= deg <= 1
    if fixed.sum() < 2: fixed[np.argsort(deg)[:2]] = True
    P = np.array(pts); lift = ways[lst[0]]['lift']
    yfix = ground(P[:, 0], P[:, 1]) + np.maximum(lift, efix)    # ends meet the road that joins them, ramp included
    A = lil_matrix((n, n)); bvec = np.zeros(n)
    for a, b, L in edges:
        wgt = 1.0 / max(L, 0.05)
        for i, j in ((a, b), (b, a)):
            if not fixed[i]: A[i, i] += wgt; A[i, j] -= wgt
    for i in range(n):
        if fixed[i] or A[i, i] == 0: A[i, :] = 0; A[i, i] = 1; bvec[i] = yfix[i]
    y = spsolve(A.tocsr(), bvec)
    for wi in lst:
        w = ways[wi]; w['y'] = y[w['pid']]; del w['pid']
    nsolved += 1
log('bridge profiles solved', nsolved)

# clearance report
maxg = 0
for w in ways:
    D, y = w['D'], w['y']
    if len(D) > 1 and w['cls'] not in (C_STEPS,):
        L = np.hypot(*(D[1:] - D[:-1]).T); g = np.abs(np.diff(y)) / np.maximum(L, 0.5); maxg = max(maxg, float(g.max()))
log('max grade on non-step ways', round(maxg, 3))
br = [w for w in ways if w['bridge']]
span = sum(float(np.hypot(*(w['D'][1:] - w['D'][:-1]).T).sum()) for w in br)
hi = [float((w['y'] - ground(w['D'][:, 0], w['D'][:, 1])).max()) for w in br]
log('bridge ways', len(br), 'total length km', round(span / 1000, 1), 'height above natural ground: median', round(float(np.median(hi)), 2), 'max', round(max(hi), 1))

ntun = [w for w in ways if w['dr'].max() > 0]
log('ways below ground or on ramps', len(ntun), 'covered km', round(sum(float((np.hypot(*(w['D'][1:] - w['D'][:-1]).T) * (w['cov'][1:] & w['cov'][:-1])).sum()) for w in ntun) / 1000, 2),
    'max depth', round(max(float(w['dr'].max()) for w in ntun), 2) if ntun else 0)
for w in ways:
    for k in ('keys', 'n', 'drv'): del w[k]
for r in rails:
    D, _ = densify(r['P'], np.zeros(len(r['P'])))
    r['D'] = D; r['y'] = ground(D[:, 0], D[:, 1]); del r['keys']
pickle.dump({'ways': ways, 'rails': rails}, open(os.path.join(BUILD, 'roads.pkl'), 'wb'))
log('saved roads.pkl')
