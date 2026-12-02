"""Stage 9 — the metro: alignments, vertical profiles, stations, vestibules, portals, viaducts, depots, parked trains.
Usage: tools/.venv/bin/python -I tools/world/s9_metro.py [--install]
  -> world/build/metro.json            whole network (alignments, stations, vestibule openings, portals; for tests and tools)
     world/build/metro_tiles/<k>.json  per-tile records (key `mt` of the tile; read by public/src/kit/fam_metro.js)
  --install copies the per-tile records to public/world/metro/<k>.json, where the tile loaders (public/src/w/tilework.js, tools/gamegen.mjs)
  pick them up. Run after the terrain bake (heights are read from public/world/tiles/*.bin.gz).

Model (see design/wip/metro/NOTES.md):
- OSM running tracks (railway=subway, no service tag) are chained, paired with the parallel track and averaged into one
  centreline per line, smoothed (Gaussian, sigma 14 m), stations straightened over the platform, then resampled every 3 m.
  Our own track spacing replaces the mapped one (5.4 m between twin cells, wider at island platforms).
- Kind per sample from the mapped tags: tunnel / surface / bridge. The rail level comes from a profile solve: tunnels at least
  7 m under the (street-sunk) ground except near a portal, stations flat at ground - 11.6 m (underground) or on the viaduct,
  viaducts 9.5 m above ground (at least 7 m), canal bridges between tunnels free, gradient at most 40 per mille, smooth.
- Yard tracks (service=yard/siding/spur) become single surface tracks in the depots.
"""
import os, sys, json, gzip, math, shutil, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d
from shapely.geometry import LineString, Point, Polygon
from common import *

D = 3.0                     # final sample spacing along a centreline (m)
SEP = 5.4                   # running track spacing (twin cells, central wall 0.6 m)
DEPTH_ST = 11.6             # underground station: rail top below the street (wanted)
DEPTH_MIN = 10.2            # shallowest station (hall ceiling stays under the vestibule floor)
DEPTH_DEEP = 21.0           # deepest station, only next to a crossing under another line
CROSS_GAP = 8.0             # rail of the lower line at least this far under the rail of the upper line where lines cross
PLAT_H = 1.1                # platform above rail top
VEST_FLOOR = 4.5            # vestibule floor below the ground (interface with the street entrances)
VIA_H, VIA_MIN = 9.5, 7.2   # viaduct rail above the ground: wanted, least
GRADE = 0.040               # steepest gradient
RAILDEPTH_MIN = 7.0         # least depth of the rail under the ground where the tunnel is covered
MOUTH_DEPTH = 5.6           # rail depth at a tunnel mouth (box top flush with the ground)
OUTDIR = os.path.join(BUILD, 'metro_tiles')

# ------------------------------------------------------------------------------------------ baked terrain (public/world/tiles/*.bin.gz)
NA, FCELL_ = 131, 2.0
_tiles = {}
def tile_h(tx, tz):
    k = (tx, tz)
    if k not in _tiles:
        f = os.path.join(OUT, 'tiles', '%d_%d.bin.gz' % k)
        if not os.path.exists(f): _tiles[k] = None
        else:
            raw = gzip.open(f).read(); d = np.frombuffer(raw[:NA * NA * 2], dtype='<i2').reshape(NA, NA).astype(np.int64)
            cov = np.frombuffer(raw[NA * NA * 2:NA * NA * 3], dtype=np.uint8).reshape(NA, NA)
            q = np.empty((NA, NA), np.int64); q[:, 0] = np.cumsum(d[:, 0]); q[:, 1:] = d[:, 1:]; q = np.cumsum(q, axis=1)
            _tiles[k] = (q / 100.0, cov)
    return _tiles[k]
def height(x, z, sink=False):
    """Terrain height as the tile builder draws it (bilinear on the 2 m raster); sink=True: street corridors 0.7 m lower."""
    tx, tz = int(math.floor(x / T)), int(math.floor(z / T)); t = tile_h(tx, tz)
    if t is None: return float(ground(x, z))
    h, cov = t; lx, lz = x - tx * T, z - tz * T
    fx = min(max(lx / FCELL_, 0), 128 - 1e-4) + 1; fz = min(max(lz / FCELL_, 0), 128 - 1e-4) + 1
    i, j = int(fx), int(fz); a, b = fx - i, fz - j
    v = (h[j, i] * (1 - a) + h[j, i + 1] * a) * (1 - b) + (h[j + 1, i] * (1 - a) + h[j + 1, i + 1] * a) * b
    if sink and cov[j, i] == 4: v -= 0.7
    return float(v)

def street_at(x, z):
    """True where the baked ground cover is a street corridor."""
    tx, tz = int(math.floor(x / T)), int(math.floor(z / T)); t = tile_h(tx, tz)
    if t is None: return False
    lx, lz = x - tx * T, z - tz * T; i, j = int(round(lx / FCELL_)) + 1, int(round(lz / FCELL_)) + 1
    return t[1][min(max(j, 0), NA - 1), min(max(i, 0), NA - 1)] == 4

# ------------------------------------------------------------------------------------------ OSM
AREAS, LINES, NODES = load_features()
RUN, YARD = [], []
for oid, pts, t in LINES:
    if t.get('railway') != 'subway': continue
    kind = 0 if t.get('tunnel') not in (None, 'no') else (2 if t.get('bridge') not in (None, 'no') else 1)
    rec = {'id': oid, 'P': np.array(projs(pts)), 'keys': [(round(a, 7), round(b, 7)) for a, b in pts], 'kind': kind, 'name': t.get('name') or ''}
    (YARD if t.get('service') else RUN).append(rec)
log('running ways', len(RUN), 'service ways', len(YARD))

def chain(ways):
    """Join ways end to end through nodes used by exactly two way ends. -> list of (points[n,2], kinds[n-1] per segment)."""
    deg = collections.Counter(); adj = collections.defaultdict(list)
    for i, w in enumerate(ways):
        for e in (0, -1): deg[w['keys'][e]] += 1; adj[w['keys'][e]].append(i)
    used = [False] * len(ways); out = []
    for i in range(len(ways)):
        if used[i]: continue
        used[i] = True; seq = [(i, False)]
        for fwd in (True, False):
            k = ways[i]['keys'][-1] if fwd else ways[i]['keys'][0]
            while deg[k] == 2:
                nxt = [j for j in adj[k] if not used[j]]
                if not nxt: break
                j = nxt[0]; used[j] = True; w = ways[j]
                if fwd: rev = w['keys'][-1] == k; seq.append((j, rev)); k = w['keys'][0] if rev else w['keys'][-1]
                else: rev = w['keys'][0] == k; seq.insert(0, (j, rev)); k = w['keys'][-1] if rev else w['keys'][0]
        P, K = [], []
        for j, rev in seq:
            q = ways[j]['P'][::-1] if rev else ways[j]['P']
            if P: q = q[1:]
            P.extend(q.tolist()); K.extend([ways[j]['kind']] * len(q))
        K = K[1:]
        out.append((np.array(P), np.array(K)))
    return out

def resample(P, step, K=None):
    """Polyline -> points every `step` m (last point kept). K: per-segment values carried along."""
    d = np.hypot(*np.diff(P, axis=0).T); s = np.concatenate([[0], np.cumsum(d)]); L = s[-1]
    n = max(2, int(round(L / step)) + 1); ss = np.linspace(0, L, n)
    x = np.interp(ss, s, P[:, 0]); z = np.interp(ss, s, P[:, 1])
    if K is None: return np.stack([x, z], 1), ss
    seg = np.clip(np.searchsorted(s, ss, side='right') - 1, 0, len(K) - 1)
    return np.stack([x, z], 1), ss, K[seg]

# ------------------------------------------------------------------------------------------ centrelines from the paired tracks
chains = [c for c in chain(RUN) if np.hypot(*np.diff(c[0], axis=0).T).sum() > 60]
chains.sort(key=lambda c: -np.hypot(*np.diff(c[0], axis=0).T).sum())
S = []                     # samples: (chain, s, x, z, dx, dz, kind)
for ci, (P, K) in enumerate(chains):
    Q, ss, KK = resample(P, 2.0, K)
    dd = np.gradient(Q, axis=0); dd /= np.maximum(1e-9, np.hypot(dd[:, 0], dd[:, 1]))[:, None]
    for i in range(len(Q)): S.append((ci, ss[i], Q[i, 0], Q[i, 1], dd[i, 0], dd[i, 1], KK[i]))
S = np.array(S); tree = cKDTree(S[:, 2:4])
partner = np.full(len(S), -1)
for i in range(len(S)):
    best, bd = -1, 1e9
    for j in tree.query_ball_point(S[i, 2:4], 40.0):
        if S[j, 0] == S[i, 0] and abs(S[j, 1] - S[i, 1]) < 400: continue
        if abs(S[i, 4] * S[j, 4] + S[i, 5] * S[j, 5]) < 0.88: continue
        dj = math.hypot(S[j, 2] - S[i, 2], S[j, 3] - S[i, 3])
        if dj < bd: best, bd = j, dj
    partner[i] = best
emitted = np.zeros(len(S), bool); runs = []; cur = None
order = np.lexsort((S[:, 1], S[:, 0]))
for i in order:
    if cur is not None and (S[i, 0] != cur['c']): runs.append(cur); cur = None
    if emitted[i]:
        if cur is not None: runs.append(cur); cur = None
        continue
    j = partner[i]
    if cur is None: cur = {'c': S[i, 0], 'P': [], 'K': [], 'pair': []}
    if j >= 0:
        cur['P'].append(((S[i, 2] + S[j, 2]) / 2, (S[i, 3] + S[j, 3]) / 2)); cur['pair'].append(True)
        # the partner track's neighbourhood is covered by this run
        c, s0 = S[j, 0], S[j, 1]
        for q in tree.query_ball_point(S[j, 2:4], 14.0):
            if S[q, 0] == c and abs(S[q, 1] - s0) < 14: emitted[q] = True
        k = S[i, 6] if S[i, 6] == S[j, 6] else min(S[i, 6], S[j, 6]) if 0 in (S[i, 6], S[j, 6]) else max(S[i, 6], S[j, 6])
    else:
        cur['P'].append((S[i, 2], S[i, 3])); cur['pair'].append(False); k = S[i, 6]
    cur['K'].append(k); emitted[i] = True
if cur is not None: runs.append(cur)
# keep paired stretches; unpaired stretches (turn-back loops, single leads) longer than 150 m stay as single-track pieces
pieces = []
for r in runs:
    P = np.array(r['P']); pr = np.array(r['pair']); K = np.array(r['K'])
    if len(P) < 30: continue
    # split where pairing switches on/off for long stretches
    start = 0
    for i in range(1, len(P) + 1):
        if i == len(P) or pr[i] != pr[start]:
            if i - start >= 50 or (pr[start] and i - start >= 25): pieces.append({'P': P[start:i], 'K': K[start:i], 'pair': bool(pr[start])})
            start = i
# join pieces whose ends meet (a run broken by a short gap)
def ends_join(a, b):
    return math.dist(a['P'][-1], b['P'][0]) < 16 and a['pair'] == b['pair']
changed = True
while changed:
    changed = False
    for a in pieces:
        for b in pieces:
            if a is b: continue
            for ra, rb in ((False, False), (True, False), (False, True)):
                A = a['P'][::-1] if ra else a['P']; B = b['P'][::-1] if rb else b['P']
                if math.dist(A[-1], B[0]) < 16 and a['pair'] == b['pair']:
                    ta = A[-1] - A[-4]; tb = B[3] - B[0]
                    if np.dot(ta, tb) / (np.linalg.norm(ta) * np.linalg.norm(tb) + 1e-9) > 0.8:
                        KA = a['K'][::-1] if ra else a['K']; KB = b['K'][::-1] if rb else b['K']
                        a['P'] = np.concatenate([A, B]); a['K'] = np.concatenate([KA, KB]); pieces[:] = [q for q in pieces if q is not b]; changed = True; break
            if changed: break
        if changed: break
pieces = [p for p in pieces if p['pair'] or len(p['P']) > 75]
# two single pieces running side by side (tracks far apart, e.g. around a depot fork): average them into one paired piece
singles = [p for p in pieces if not p['pair']]
for a in singles:
    if not any(q is a for q in pieces): continue
    for b in singles:
        if b is a or not any(q is b for q in pieces): continue
        LB = LineString(b['P']); d = np.array([LB.distance(Point(q)) for q in a['P']])
        if (d < 70).mean() < 0.85: continue
        M = []
        for q in a['P']:
            r = LB.interpolate(LB.project(Point(q))); M.append(((q[0] + r.x) / 2, (q[1] + r.y) / 2))
        a['P'] = np.array(M); a['pair'] = True; pieces[:] = [q for q in pieces if q is not b]; break
# assemble lines: join piece ends that continue each other (gaps up to 170 m where the pairing failed, e.g. tracks far apart)
def tangent_end(P, end):
    return (P[-1] - P[-8]) if end else (P[0] - P[7])
changed = True
while changed:
    changed = False
    best = None
    for a in pieces:
        for b in pieces:
            if a is b: continue
            for ra, rb in ((False, False), (True, False), (False, True)):
                A = a['P'][::-1] if ra else a['P']; B = b['P'][::-1] if rb else b['P']
                gap = B[0] - A[-1]; gl = np.linalg.norm(gap)
                if gl > 170 or len(A) < 8 or len(B) < 8: continue
                ta = A[-1] - A[-8]; tb = B[7] - B[0]; ta = ta / np.linalg.norm(ta); tb = tb / np.linalg.norm(tb)
                if np.dot(ta, tb) < 0.85: continue
                if gl > 5 and (np.dot(gap / gl, ta) < 0.85 or np.dot(gap / gl, tb) < 0.85): continue
                if best is None or gl < best[0]: best = (gl, a, b, ra, rb)
    if best:
        gl, a, b, ra, rb = best
        A = a['P'][::-1] if ra else a['P']; B = b['P'][::-1] if rb else b['P']
        KA = a['K'][::-1] if ra else a['K']; KB = b['K'][::-1] if rb else b['K']
        nfill = int(gl // 2)
        fill = [A[-1] + (B[0] - A[-1]) * (k + 1) / (nfill + 1) for k in range(nfill)]
        kf = [KA[-1] if k < nfill / 2 else KB[0] for k in range(nfill)]
        a['P'] = np.concatenate([A] + ([np.array(fill)] if fill else []) + [B]); a['K'] = np.concatenate([KA, np.array(kf, KA.dtype), KB]) if fill else np.concatenate([KA, KB])
        a['pair'] = a['pair'] or b['pair']; pieces[:] = [q for q in pieces if q is not b]; changed = True
pieces = [p for p in pieces if len(p['P']) > 60 and (p['pair'] or len(p['P']) > 100)]
log('centreline pieces', len(pieces), [(round(len(p['P']) * 2), p['pair']) for p in pieces])

# ------------------------------------------------------------------------------------------ stations
STN = []
for oid, lon, lat, t in NODES:
    if t.get('station') == 'subway' or (t.get('railway') == 'station' and t.get('subway') == 'yes'):
        x, z = proj(lon, lat); STN.append({'osm': oid, 'name': t.get('name') or '', 'name_en': t.get('name:en') or '', 'x': x, 'z': z})
for oid, fw, rings, t in AREAS:          # stations mapped only as areas (Sergeli)
    if t.get('station') == 'subway' and t.get('railway') == 'station':
        ring = projs(rings[0][0]); c = Polygon(ring).centroid
        if not any(math.dist((c.x, c.y), (s['x'], s['z'])) < 150 for s in STN): STN.append({'osm': oid, 'name': t.get('name') or '', 'name_en': t.get('name:en') or '', 'x': c.x, 'z': c.y})
log('stations', len(STN))

def smooth_piece(p):
    P, ss, K = resample(p['P'], 2.0, np.array(p['K'][:-1]) if len(p['K']) == len(p['P']) else p['K'])
    # kind per sample: drop flickers shorter than 24 m
    K = np.array(K)
    for _ in range(2):
        i = 0
        while i < len(K):
            j = i
            while j < len(K) and K[j] == K[i]: j += 1
            if j - i < 12 and i > 0 and j < len(K): K[i:j] = K[i - 1]
            i = j
    # cut folds at the ends (a chain that turns back on itself at a buffer or loop)
    def fold(Q, i): a_, b_ = Q[i] - Q[i - 3], Q[i + 3] - Q[i]; return np.dot(a_, b_) < 0.5 * np.linalg.norm(a_) * np.linalg.norm(b_)
    e = len(P)
    for i in range(len(P) - 4, max(3, len(P) - 150), -1):
        if fold(P, i): e = i
    b0 = 0
    for i in range(3, min(len(P) - 4, 150)):
        if fold(P, i): b0 = i + 1
    P, ss, K = P[b0:e], ss[b0:e] - ss[b0], K[b0:e]
    sm = np.stack([gaussian_filter1d(P[:, 0], 14, mode='nearest'), gaussian_filter1d(P[:, 1], 14, mode='nearest')], 1)
    # keep the ends where they were (portals of single pieces, buffer stops)
    w = np.clip(np.minimum(ss, ss[-1] - ss) / 30.0, 0, 1)[:, None]
    p['P'] = P * (1 - w) + sm * w; p['K'] = K
    return p
pieces = [p for p in pieces if p['pair'] or len(p['P']) * 2 > 400]
pieces = [smooth_piece(p) for p in pieces]

# assign stations to pieces, straighten each station's stretch
for st in STN:
    best = None
    for pi, p in enumerate(pieces):
        L = LineString(p['P']); d = L.distance(Point(st['x'], st['z']))
        if d < 70 and (best is None or d < best[0]): best = (d, pi, L.project(Point(st['x'], st['z'])))
    st['piece'] = None if best is None else best[1]; st['s'] = None if best is None else best[2]
STN = [s for s in STN if s['piece'] is not None]
# Two mapped nodes of the same interchange on one line? keep distinct; stations closer than 160 m along a piece: keep the first
STN.sort(key=lambda s: (s['piece'], s['s']))
keep = []
for s in STN:
    if keep and keep[-1]['piece'] == s['piece'] and abs(keep[-1]['s'] - s['s']) < 160: continue
    keep.append(s)
STN = keep
STRAIGHT, BLEND = 72.0, 140.0
for pi, p in enumerate(pieces):
    P = p['P']; ss = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
    for st in [s for s in STN if s['piece'] == pi]:
        m = np.abs(ss - st['s']) <= STRAIGHT
        if m.sum() < 5: continue
        Q = P[m]; c = Q.mean(0); u = np.linalg.svd(Q - c)[2][0]
        proj_ = c + np.outer((P - c) @ u, u)
        dist = np.abs(ss - st['s']); w = np.where(dist <= STRAIGHT, 1.0, np.clip(1 - (dist - STRAIGHT) / BLEND, 0, 1))
        w = w * w * (3 - 2 * w)
        P = P * (1 - w[:, None]) + proj_ * w[:, None]
    p['P'] = P

# ease curves tighter than 160 m (OSM kinks, station blends) by local Laplacian smoothing outside the station straights
for pi, p in enumerate(pieces):
    P = p['P'].copy(); ss = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
    fixed = np.zeros(len(P), bool); fixed[:3] = fixed[-3:] = True
    for st in [s_ for s_ in STN if s_['piece'] == pi]: fixed |= np.abs(ss - st['s']) <= STRAIGHT + 4
    from scipy.ndimage import distance_transform_edt
    wfix = np.clip(distance_transform_edt(~fixed) * 2.0 / 40.0, 0, 1)[:, None]      # ease in over 40 m from a fixed stretch
    for it in range(3000):
        d1 = P[1:-1] - P[:-2]; d2 = P[2:] - P[1:-1]
        a1 = np.arctan2(d1[:, 1], d1[:, 0]); a2 = np.arctan2(d2[:, 1], d2[:, 0]); da = np.abs((a2 - a1 + np.pi) % (2 * np.pi) - np.pi)
        L = (np.hypot(d1[:, 0], d1[:, 1]) + np.hypot(d2[:, 0], d2[:, 1])) / 2; R = L / np.maximum(da, 1e-9)
        tight = np.where(R < 170)[0] + 1
        if not len(tight): break
        mask = np.zeros(len(P), bool)
        for i in tight: mask[max(1, i - 12):min(len(P) - 1, i + 13)] = True
        mask &= ~fixed
        if not mask.any(): break
        avg = (np.roll(P, 1, 0) + np.roll(P, -1, 0)) / 2
        P[mask] += 0.5 * (wfix[mask] * (avg[mask] - P[mask]))
    p['P'] = P

# final resampling every D metres, tangents, chainage
for pi, p in enumerate(pieces):
    P0 = p['P']; s0 = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P0, axis=0).T))])
    Q, ss = resample(P0, D)
    K = p['K'][np.clip(np.searchsorted(s0, ss) , 0, len(p['K']) - 1)]
    t = np.gradient(Q, axis=0); t /= np.hypot(t[:, 0], t[:, 1])[:, None]
    p.update(Q=Q, s=ss, K=np.array(K, int), t=t)
    for st in [s for s in STN if s['piece'] == pi]:
        st['s'] = float(LineString(Q).project(Point(st['x'], st['z'])))
log('pieces', [(round(p['s'][-1]), collections.Counter(p['K'].tolist())) for p in pieces])

# ------------------------------------------------------------------------------------------ station kinds and sizes
STYLE_FILE = os.path.join(ROOT, 'public', 'src', 'kit', 'metro_styles.js')
_sty = open(STYLE_FILE).read(); STYLES = json.loads(_sty[_sty.index('/*JSON*/') + 8:_sty.index('/*END*/')])
def style_of(name, kind):
    d = dict(STYLES['default']);
    if kind == 'e': d.update(STYLES['elevated'])
    d.update(STYLES['stations'].get(name) or {}); return d
for st in STN:
    p = pieces[st['piece']]; i = int(round(st['s'] / D)); i = min(max(i, 0), len(p['Q']) - 1)
    st['kind'] = 'u' if p['K'][i] == 0 else 'e'
    sty = style_of(st['name'], st['kind'])
    st['Lp'] = float(sty['Lp']); st['Wp'] = float(sty['Wp']); st['island'] = sty['platform'] == 'island'; st['esc'] = sty.get('access') == 'escalators'
    st['sep'] = st['Wp'] + 2.9 if st['island'] else SEP
log('underground', sum(1 for s in STN if s['kind'] == 'u'), 'elevated', sum(1 for s in STN if s['kind'] == 'e'))

# track spacing per sample: SEP, flared to the island platform over 80 m at each end
FLARE = 80.0
for pi, p in enumerate(pieces):
    sep = np.full(len(p['s']), SEP)
    for st in [s for s in STN if s['piece'] == pi and s['island']]:
        h = st['Lp'] / 2 + 6
        d = np.abs(p['s'] - st['s'])
        f = np.where(d <= h, 1.0, np.where(d >= h + FLARE, 0.0, 0.5 + 0.5 * np.cos(np.pi * (d - h) / FLARE)))
        sep = np.maximum(sep, SEP + (st['sep'] - SEP) * f)
    p['sep'] = sep
    if not p['pair']: p['sep'] = np.zeros(len(p['s']))

# ------------------------------------------------------------------------------------------ ground along each piece, profile solve
for pi, p in enumerate(pieces):
    Q, t = p['Q'], p['t']; n = len(Q)
    g = np.array([height(x, z) for x, z in Q]); gs = np.empty(n); gmax = np.empty(n)
    for i in range(n):
        nx, nz = -t[i, 1], t[i, 0]; hw = p['sep'][i] / 2 + 3.5
        vals = [height(Q[i, 0] + nx * o, Q[i, 1] + nz * o, sink=True) for o in (-hw, -hw / 2, 0, hw / 2, hw)]
        gs[i] = min(vals); gmax[i] = max(height(Q[i, 0] + nx * o, Q[i, 1] + nz * o) for o in (-hw, 0, hw))
    p['g'], p['gs'], p['gmax'] = g, gs, gmax

def runs_of(K):
    out = []; i = 0
    while i < len(K):
        j = i
        while j < len(K) and K[j] == K[i]: j += 1
        out.append((int(K[i]), i, j)); i = j
    return out

def solve(p, stations, under=()):
    """under: [(sample index, highest rail allowed, half length m)] where this line passes beneath an earlier line."""
    n = len(p['Q']); K = p['K']; g = p['g']; gs = p['gs']; s = p['s']
    lo = np.full(n, -1e4); hi = np.full(n, 1e4); tgt = np.empty(n); wt = np.full(n, 0.02)
    R = runs_of(K)
    # distance to the nearest tunnel mouth (tunnel samples) for the cover rule
    mouth = np.full(n, 1e9)
    for k, a, b in R:
        if k != 0: continue
        if a > 0: mouth[a:b] = np.minimum(mouth[a:b], s[a:b] - s[a])
        if b < n: mouth[a:b] = np.minimum(mouth[a:b], s[b - 1] - s[a:b])
    for k, a, b in R:
        L = s[b - 1] - s[a]
        if k == 0:
            cover = np.clip((mouth[a:b] - 6.0) / 150.0, 0, 1)      # mapped tunnels stay covered up to the mapped portal
            # a street crossing the line keeps the line in its box (no level crossing over an open cut)
            st_ = np.array([street_at(*p['Q'][i]) or street_at(*(p['Q'][i] + 3 * np.array([-p['t'][i, 1], p['t'][i, 0]]))) or street_at(*(p['Q'][i] - 3 * np.array([-p['t'][i, 1], p['t'][i, 0]]))) for i in range(a, b)])
            hi[a:b] = np.where((mouth[a:b] < 6.0) & ~st_, g[a:b] + 0.6, gs[a:b] - (MOUTH_DEPTH + (RAILDEPTH_MIN - MOUTH_DEPTH) * cover))
            tgt[a:b] = g[a:b] - DEPTH_ST + 2.0; wt[a:b] = 0.01
        elif k == 2:
            prevk = R[[r[1] for r in R].index(a) - 1][0] if a > 0 else None
            nextk = R[[r[1] for r in R].index(a) + 1][0] if b < n else None
            canal = prevk == 0 and nextk == 0
            if canal:
                # clearance only over the canal / ravine itself (ground well below the banks), within 25 m of it; elsewhere the line may
                # run in an open trough below the banks, coming up from the mapped portals at the ruling gradient
                gmin = float(np.min(g[a:b])); low = g[a:b] < gmin + 2.5
                near = np.array([low[max(0, j - 8):j + 9].any() for j in range(b - a)])
                lo[a:b] = np.where(near, gmin + 1.8, -1e4); tgt[a:b] = g[a:b] + 3; wt[a:b] = 0.0
            else:
                # abutment zones next to surface track: the least height drops to 2 m above ground over 60 m
                e = np.full(b - a, 1e9)
                if prevk == 1: e = np.minimum(e, s[a:b] - s[a])
                if nextk == 1: e = np.minimum(e, s[b - 1] - s[a:b])
                f = np.clip(e / 60.0, 0, 1)
                lo[a:b] = g[a:b] + 2.0 + (VIA_MIN - 2.0) * f; tgt[a:b] = g[a:b] + VIA_H; wt[a:b] = 0.05
        else:
            tgt[a:b] = g[a:b] + 0.6; wt[a:b] = 0.3
            lo[a:b] = g[a:b] - 7.0; hi[a:b] = g[a:b] + 9.0
    for i_, ymax, hl in under:
        d_ = np.abs(s - s[i_]); hi = np.minimum(hi, ymax + np.maximum(0, d_ - hl) ** 2 / 3000.0)     # rounded ends (vertical curve R 1500 m)
    flats = []
    for st in stations:
        h = st['Lp'] / 2 + 8; m = np.where(np.abs(s - st['s']) <= h)[0]
        if not len(m): continue
        i0 = int(np.argmin(np.abs(s - st['s'])))
        if st['kind'] == 'u':
            yv = st['ground'] - DEPTH_ST
            deep = any(abs(s[i_] - st['s']) < 320 for i_, _, _ in under)       # next to a crossing below another line: may go deeper
            lo[m] = st['ground'] - (DEPTH_DEEP if deep else DEPTH_ST); hi[m] = st['ground'] - DEPTH_MIN; tgt[m] = yv; wt[m] = 1
            for i_, ymax, hl in under:                                       # a crossing just beyond the platform: the whole hall goes under
                if np.min(np.abs(s[m] - s[i_])) <= hl + 70: hi[m] = np.minimum(hi[m], ymax)
            flats.append(m)
        else:
            flats.append(m)
    # feasible envelope under the gradient limit, then a smooth fit inside it (sparse least squares, active bounds re-weighted)
    # gradient limit per step: 40 per mille, rising from 2 per mille at a station's flat end (vertical curve radius 1500 m)
    dist = np.full(n, 1e9)
    for m in flats: dist = np.minimum(dist, np.maximum(0, np.maximum(s[m[0]] - s, s - s[m[-1]])))
    dm = D * np.minimum(GRADE, np.maximum(0.002, dist / 1500.0))
    dmax = np.minimum(dm[1:], dm[:-1])                       # per step i -> i + 1
    U = hi.copy(); Lo = lo.copy()
    for i in range(1, n): U[i] = min(U[i], U[i - 1] + dmax[i - 1]); Lo[i] = max(Lo[i], Lo[i - 1] - dmax[i - 1])
    for i in range(n - 2, -1, -1): U[i] = min(U[i], U[i + 1] + dmax[i]); Lo[i] = max(Lo[i], Lo[i + 1] - dmax[i])
    bad = np.where(Lo > U + 1e-6)[0]
    if len(bad):
        log('  infeasible profile at', len(bad), 'samples, e.g. s =', [round(float(s[i])) for i in bad[::max(1, len(bad) // 6)]][:8], 'by up to %.1f m' % float((Lo - U).max()))
        mid = (Lo + U) / 2; Lo = np.where(Lo > U, mid, Lo); U = np.where(Lo > U, mid, U)
    import scipy.sparse as sp
    from scipy.sparse.linalg import spsolve
    D2 = sp.diags([np.ones(n - 2), -2 * np.ones(n - 2), np.ones(n - 2)], [0, 1, 2], shape=(n - 2, n))
    D1 = sp.diags([-np.ones(n - 1), np.ones(n - 1)], [0, 1], shape=(n - 1, n))
    f1 = np.zeros(n - 1)
    for m in flats: f1[m[0]:m[-1]] = 1e4
    lam = 400.0
    A0 = lam * (D2.T @ D2) + D1.T @ sp.diags(f1) @ D1
    w = wt.copy() + 1e-4; t2 = np.clip(tgt, Lo, U)
    for it in range(25):
        y = spsolve((A0 + sp.diags(w)).tocsc(), w * t2)
        over, under = y > U + 1e-3, y < Lo - 1e-3
        if not over.any() and not under.any(): break
        w = np.where(over | under, 50.0, w); t2 = np.where(over, U, np.where(under, Lo, t2))
    y = np.clip(y, Lo, U)
    # relax kinks left by the bounds: average with the neighbours, stay inside the envelope and the gradient, keep flats
    for it in range(300):
        y2 = y.copy(); y2[1:-1] = 0.5 * y[1:-1] + 0.25 * (y[:-2] + y[2:])
        y = np.clip(y2, Lo, U)
        for m in flats: y[m] = y[m].mean()
        for i in range(1, n): y[i] = min(max(y[i], y[i - 1] - dmax[i - 1]), y[i - 1] + dmax[i - 1])
        for i in range(n - 2, -1, -1): y[i] = min(max(y[i], y[i + 1] - dmax[i]), y[i + 1] + dmax[i])
    for m in flats: y[m] = y[m].mean()
    hard = np.zeros(n, bool)
    for m in flats: hard[max(0, m[0] - 10):m[-1] + 11] = True
    isflat = np.zeros(n, bool)
    for m in flats: isflat[m] = True
    for m in flats: y[m] = y[m].mean()
    # final fairing: bounds softened by 1.2 m so vertical curves stay round where two bounds meet
    for it in range(600):
        y2 = y.copy(); y2[1:-1] = 0.5 * y[1:-1] + 0.25 * (y[:-2] + y[2:])
        yf = y.copy(); y = np.clip(y2, np.where(hard, Lo, Lo - 1.2), np.where(hard, U, U + 1.2)); y[isflat] = yf[isflat]
        for i in range(1, n):
            if not isflat[i]: y[i] = min(max(y[i], y[i - 1] - dmax[i - 1]), y[i - 1] + dmax[i - 1])
        for i in range(n - 2, -1, -1):
            if not isflat[i]: y[i] = min(max(y[i], y[i + 1] - dmax[i]), y[i + 1] + dmax[i])
    viol = float(np.maximum(0, np.maximum(lo - y, y - hi)).max())
    return y, viol

# road tunnels and their ramps (stage 3, roads.pkl): a line crossing one passes under its deck (road slab 0.6 m, the line's box,
# 0.3 m between); a station hall near the crossing goes under it as a whole (its box is 2 m taller)
import pickle
ROADS_UNDER = []
_rp = os.path.join(BUILD, 'roads.pkl')
if os.path.exists(_rp):
    for _w in pickle.load(open(_rp, 'rb'))['ways']:
        if _w.get('dr') is not None and _w['dr'].max() > 0.5: ROADS_UNDER.append((LineString(_w['D']), _w['D'], _w['y'], _w['dr'], _w['w']))

for pi, p in enumerate(pieces):
    sts = [s for s in STN if s['piece'] == pi]
    for st in sts:
        i = int(round(st['s'] / D)); st['ground'] = float(min(p['g'][max(0, i - 3):i + 4]))
    # crossings with lines solved before: this one passes underneath (lines in OSM order: Chilonzor, Circle, O'zbekiston, Yunusobod)
    under = []
    LA = LineString(p['Q'])
    for qi in range(pi):
        q = pieces[qi]; X = LA.intersection(LineString(q['Q']))
        for pt in ([X] if X.geom_type == 'Point' else list(getattr(X, 'geoms', []))):
            ia = int(round(LA.project(pt) / D)); ib = int(round(LineString(q['Q']).project(pt) / D))
            if q['K'][min(ib, len(q['K']) - 1)] != 0 or p['K'][min(ia, len(p['K']) - 1)] != 0: continue
            ta = p['t'][ia]; tb = q['t'][ib]; sn = abs(ta[0] * tb[1] - ta[1] * tb[0]) or 0.2
            hl = (q['sep'][ib] / 2 + 6.0) / sn + 15.0                       # the other structure's footprint along this line, plus margin
            under.append((ia, float(q['y'][ib]) - CROSS_GAP, hl))
            log('  piece', pi, 'passes under piece', qi, 'at', [round(v) for v in pt.coords[0]], 'rail <= %.1f over +-%.0f m' % (q['y'][ib] - CROSS_GAP, hl))
    for RL, RD, RY, RDR, RW in ROADS_UNDER:
        X = LA.intersection(RL)
        for pt in ([X] if X.geom_type == 'Point' else list(getattr(X, 'geoms', []))):
            ia = int(round(LA.project(pt) / D)); ib = int(np.argmin(np.hypot(RD[:, 0] - pt.x, RD[:, 1] - pt.y)))
            if p['K'][min(ia, len(p['K']) - 1)] != 0 or RDR[ib] <= 0.5: continue
            ta = p['t'][min(ia, len(p['t']) - 1)]; e = RD[min(ib + 1, len(RD) - 1)] - RD[max(ib - 1, 0)]; e = e / max(np.hypot(*e), 1e-6)
            sn = abs(ta[0] * e[1] - ta[1] * e[0]) or 0.2
            hl = (RW / 2 + 1.0) / sn + 15.0
            hall = any(abs(st['s'] - ia * D) <= st['Lp'] / 2 + 8 + hl + 70 for st in sts if st['kind'] == 'u')
            ymax = float(RY[ib]) - 0.6 - (7.6 if hall else 5.6) - 0.3
            under.append((ia, ymax, hl))
            log('  piece', pi, 'passes under a road tunnel at', [round(v) for v in pt.coords[0]], 'rail <= %.1f over +-%.0f m' % (ymax, hl))
    p['y'], viol = solve(p, sts, under)
    grad = np.abs(np.diff(p['y'])) / D
    log('piece', pi, 'length', round(p['s'][-1]), 'max bound violation %.2f m' % viol, 'max grade %.1f per mille' % (grad.max() * 1000))

# ------------------------------------------------------------------------------------------ structure type per sample
# 0 tunnel, 1 station hall (underground), 2 open cut (U trench), 3 at grade, 4 embankment, 5 viaduct, 6 elevated station, 7 canal bridge
for pi, p in enumerate(pieces):
    n = len(p['Q']); typ = np.zeros(n, int); R = runs_of(p['K'])
    for k, a, b in R:
        if k == 0:
            dy = p['y'][a:b] - p['gs'][a:b]
            typ[a:b] = np.where(dy > -MOUTH_DEPTH, np.where(p['y'][a:b] - 0.6 - p['g'][a:b] > 0.9, 4, np.where(p['y'][a:b] - p['gmax'][a:b] < 0.35, 2, 3)), 0)
        elif k == 2:
            L = p['s'][b - 1] - p['s'][a]
            canal = a > 0 and b < n and all(r[0] == 0 for r in R if r[2] == a or r[1] == b)
            typ[a:b] = (np.where(p['y'][a:b] - p['gmax'][a:b] < 0.35, 2, 7) if canal else 5)
        else:
            for i in range(a, b):
                dy = p['y'][i] - 0.6 - p['g'][i]
                typ[i] = 2 if p['y'][i] - p['gmax'][i] < 0.35 else (4 if dy > 0.9 else 3)
    # no flicker at a mouth: short tunnel stretches next to an open cut open up too, single-sample cuts close
    for _ in range(2):
        R_ = runs_of(typ)
        for j, (k, a0, b0) in enumerate(R_):
            nb = [R_[j - 1][0] if j else None, R_[j + 1][0] if j + 1 < len(R_) else None]
            if k == 0 and b0 - a0 < 12 and 2 in nb: typ[a0:b0] = 2
            elif k == 2 and b0 - a0 < 3 and nb[0] == 0 and nb[1] == 0: typ[a0:b0] = 0
    for st in [s for s in STN if s['piece'] == pi]:
        h = st['Lp'] / 2 + (4.0 if st['kind'] == 'u' else 6.0)
        m = np.abs(p['s'] - st['s']) <= h
        typ[m] = 1 if st['kind'] == 'u' else 6
        st['s0'], st['s1'] = float(st['s'] - h), float(st['s'] + h)
        idx = np.where(m)[0]; st['k0'], st['k1'] = int(idx[0]), int(idx[-1])
        st['A0'], st['A1'] = round(float(p['s'][idx[0]] - st['s']), 3), round(float(p['s'][idx[-1]] - st['s']), 3)
    p['typ'] = typ
    log('piece', pi, 'types', dict(collections.Counter(typ.tolist())))


# ------------------------------------------------------------------------------------------ helpers on a piece
def at(p, s):
    """Interpolated centre point, tangent, rail level, track spacing at chainage s."""
    s = min(max(s, 0.0), p['s'][-1]); i = min(int(s // D), len(p['s']) - 2); f = (s - p['s'][i]) / D
    x = p['Q'][i, 0] + (p['Q'][i + 1, 0] - p['Q'][i, 0]) * f; z = p['Q'][i, 1] + (p['Q'][i + 1, 1] - p['Q'][i, 1]) * f
    tx = p['t'][i, 0] + (p['t'][i + 1, 0] - p['t'][i, 0]) * f; tz = p['t'][i, 1] + (p['t'][i + 1, 1] - p['t'][i, 1]) * f; l = math.hypot(tx, tz)
    y = p['y'][i] + (p['y'][i + 1] - p['y'][i]) * f; sep = p['sep'][i] + (p['sep'][i + 1] - p['sep'][i]) * f
    return x, z, tx / l, tz / l, y, sep

# ------------------------------------------------------------------------------------------ underground stations: frame, vestibules, openings
ENTR = []
for oid, lon, lat, t in NODES:
    if t.get('railway') == 'subway_entrance':
        x, z = proj(lon, lat); ENTR.append({'osm': oid, 'x': x, 'z': z, 'name': t.get('name') or '', 'ref': t.get('ref') or ''})
# where each entrance's stair ends underground (the street-entrance work's survey: walk-down bearing at the stair head);
# the opening is put on the side of the vestibule that faces the stair foot, not the stair head
# (a missing survey changes where the openings go without any other sign, so it stops the build)
import subprocess
_r = subprocess.run(['node', '-e', "import('./public/src/kit/metroentry_data.js').then((m) => process.stdout.write(JSON.stringify(m.ENTRANCES.map((e) => [e.id, e.b, e.t, e.lon, e.lat]))))"],
                    cwd=ROOT, capture_output=True, text=True, timeout=60)
_ent = json.loads(_r.stdout) if _r.returncode == 0 and _r.stdout else []
if not _ent: sys.exit('metro: could not read the entrance survey public/src/kit/metroentry_data.js: ' + (_r.stderr or 'empty')[-400:])
BEAR = {r[0]: (r[1], r[2]) for r in _ent}
HEAD = {r[0]: proj(r[3], r[4]) for r in _ent if r[3] is not None}
for e in ENTR:
    if e['osm'] in HEAD: e['x'], e['z'] = HEAD[e['osm']]                    # the surveyed stair head
    b = BEAR.get(e['osm'])
    if b and b[1] not in ('none', 'bldg') and b[0] is not None:
        a_ = math.radians(b[0]); e['fx'], e['fz'] = e['x'] + math.sin(a_) * 14.0, e['z'] - math.cos(a_) * 14.0
    else: e['fx'], e['fz'] = e['x'], e['z']
log('entrance bearings', len(BEAR))
VEST_W, VEST_LEN_OUT, VEST_H = 18.0, 20.0, 3.0      # vestibule inner width, length beyond the platform end, clear height
OPEN_W, OPEN_H = 4.5, 2.7
for si, st in enumerate(STN):
    x, z, tx, tz, y, sep = at(pieces[st['piece']], st['s'])
    st.update(id='m%02d' % si, cx=round(x, 3), cz=round(z, 3), ax=round(tx, 6), az=round(tz, 6), yr=round(float(y), 3))
# every entrance belongs to its nearest underground station (within 320 m), once
for e in ENTR:
    best = min(((math.hypot(e['x'] - o['cx'], e['z'] - o['cz']), o['id']) for o in STN if o['kind'] == 'u'), default=(1e9, None))
    e['st'] = best[1] if best[0] <= 320 else None
# interchanges (research: design/research/metro/stations/NOTES_stations.md "Interchanges"): each pair is linked in the paid area of
# the vestibules facing each other; Do'stlik's passage comes up beside Texnopark's stair tower at street level
XPAIRS = [('Paxtakor', 'Alisher Navoiy'), ('Amir Temur xiyoboni', 'Yunus Rajabiy'), ('Oybek', 'Mingoʻrik'), ("Do'stlik", 'Texnopark')]
BYNAME = {st['name']: st for st in STN}
XF = []
for na, nb in XPAIRS:
    A, B = BYNAME.get(na), BYNAME.get(nb)
    if not A or not B or A['kind'] != 'u': continue
    ends = []
    for S_, O_ in ((A, B), (B, A)):
        dx, dz = O_['cx'] - S_['cx'], O_['cz'] - S_['cz']
        e = 1 if dx * S_['ax'] + dz * S_['az'] >= 0 else -1; side = 'R' if -dx * S_['az'] + dz * S_['ax'] >= 0 else 'L'
        if S_['kind'] == 'u': S_.setdefault('xfer', []).append({'e': e, 'side': side, 'to': O_['id']})
        ends.append((e, side))
    XF.append({'id': 'x%d' % len(XF), 'a': A['id'], 'b': B['id'], 'ea': ends[0], 'eb': ends[1]})
for si, st in enumerate(STN):
    p = pieces[st['piece']]
    x, z, tx, tz, y, sep = at(p, st['s'])
    if st['kind'] != 'u': continue
    rx, rz = -tz, tx                                   # right of the axis
    W = lambda a, u: (x + tx * a + rx * u, z + tz * a + rz * u)
    yp = y + PLAT_H
    # entrances within 320 m, split by end
    mine = []
    for e in ENTR:
        if e['st'] != st['id']: continue
        fx, fz = e['fx'] - x, e['fz'] - z; hx_, hz_ = e['x'] - x, e['z'] - z
        e['ha'], e['hu'] = hx_ * tx + hz_ * tz, hx_ * rx + hz_ * rz          # stair head in the station frame
        mine.append((e, fx * tx + fz * tz, fx * rx + fz * rz))
    st['vest'] = []
    ends = sorted(set(1 if a >= 0 else -1 for _, a, _ in mine) | set(xf['e'] for xf in st.get('xfer', []))) or [1]
    for e in ends:
        # stair from the platform end up to the vestibule; its foot on the platform, its head at the platform end
        a_head = e * (st['Lp'] / 2 - 2.0)
        corners = [W(e * a, u) for a in (st['Lp'] / 2 - 26, st['Lp'] / 2 + VEST_LEN_OUT) for u in (-VEST_W / 2, 0, VEST_W / 2)]
        gmin = min(height(cx_, cz_) for cx_, cz_ in corners); gsmin = min(height(cx_, cz_, sink=True) for cx_, cz_ in corners)
        yv = round(min(gmin - VEST_FLOOR, gsmin - VEST_H - 0.3 - 0.45) * 20) / 20      # floor; slab top at least 0.45 m under the ground
        if st['ground'] - st['yr'] > 13.5: st['esc'] = True                   # deep (interchange) stations: escalators
        rise = yv - yp; run = rise * 1.732 if st['esc'] else rise * 2.0
        v = {'e': e, 'y': round(float(yv), 3), 'rise': round(float(rise), 3), 'a_head': round(a_head, 3), 'a_foot': round(a_head - e * run, 3),
             'a0': round(e * (st['Lp'] / 2 - 2.0 - run - 4.0), 3), 'a1': round(e * (st['Lp'] / 2 + VEST_LEN_OUT), 3), 'w': VEST_W, 'h': VEST_H, 'open': [], 'ent': []}
        gates = collections.defaultdict(list)          # side -> [(position along the wall, entrance)]
        # an end-wall entrance whose stair foot lands inside the usual vestibule length: end the vestibule 4 m before that foot
        e_feet = [a * e for ent, a, u in mine if ((a >= 0) == (e > 0) or len(ends) == 1) and abs(u) < VEST_W / 2 + 2 and st['Lp'] / 2 + 11 < a * e < st['Lp'] / 2 + VEST_LEN_OUT + 4]
        if e_feet: v['a1'] = round(e * max(st['Lp'] / 2 + 11.0, min(e_feet) - 4.0), 3)
        # an entrance stair that would stand inside the vestibule box: end the vestibule 1 m before the stair (exit-only hall if short)
        forceE = set()
        for ent, a, u in mine:
            if not ((a >= 0) == (e > 0) or len(ends) == 1): continue
            amin, amax = min(a * e, ent['ha'] * e), max(a * e, ent['ha'] * e); umin, umax = min(u, ent['hu']) - 1.6, max(u, ent['hu']) + 1.6
            if amax > st['Lp'] / 2 and amin < abs(v['a1']) and umax > -VEST_W / 2 - 0.3 and umin < VEST_W / 2 + 0.3:
                v['a1'] = round(e * max(st['Lp'] / 2 + 1.0, min(abs(v['a1']), amin - 1.0)), 3); forceE.add(ent['osm'])
        LEN_OUT = abs(v['a1']) - st['Lp'] / 2
        lo_a, hi_a = st['Lp'] / 2 + 2.6, st['Lp'] / 2 + LEN_OUT - 2.6          # side-wall openings anywhere beside the vestibule hall
        xsides = [xf['side'] for xf in st.get('xfer', []) if xf['e'] == e]          # a transfer passage leaves from this wall (paid area)
        for ent, a, u in mine:
            if (a >= 0) != (e > 0) and len(ends) > 1: continue
            # the side whose wall the stair foot stands farthest in front of (end wall at a1, side walls at u = +-w/2)
            cand = {'E': a * e - abs(v['a1']), 'R': u - VEST_W / 2, 'L': -u - VEST_W / 2}
            side = max(cand, key=lambda k_: cand[k_] + (0.5 if k_ == 'E' else 0))
            if ent['osm'] in forceE or LEN_OUT < 7.8: side = 'E'            # (a short exit-only hall has openings on its end wall only)
            pos = max(-(VEST_W / 2 - 2.6), min(VEST_W / 2 - 2.6, u)) if side == 'E' else e * max(lo_a + (5.0 if side in xsides else 0), min(hi_a, a * e))
            gates[side].append((pos, ent['osm']))
        for side in sorted(gates):
            groups = []
            for pos, osm in sorted(gates[side]):
                if groups and pos - groups[-1][-1][0] < 5.0: groups[-1].append((pos, osm))
                else: groups.append([(pos, osm)])
            for gi, grp in enumerate(groups):
                pos = sum(q[0] for q in grp) / len(grp); ents = [q[1] for q in grp]
                if side == 'E': a_, u_, nx, nz = v['a1'], pos, tx * e, tz * e
                else: sg = 1 if side == 'R' else -1; a_ = pos; u_ = sg * VEST_W / 2; nx, nz = rx * sg, rz * sg
                ox, oz = W(a_, u_)
                ox += nx * 0.3; oz += nz * 0.3                   # the opening's plane is the outer face of the 0.3 m wall
                v['open'].append({'id': '%s%s%s%s' % (st['id'], 'A' if e < 0 else 'B', side, '' if gi == 0 else gi + 1), 'side': side, 'a': round(a_, 3), 'u': round(u_, 3),
                                  'x': round(ox, 3), 'z': round(oz, 3), 'y': v['y'], 'nx': round(nx, 5), 'nz': round(nz, 5), 'w': OPEN_W, 'h': OPEN_H, 'ent': ents})
        # transfer openings: in the side wall, between the stair head and the turnstiles (paid area)
        v['xfer'] = []
        for xf in st.get('xfer', []):
            if xf['e'] != e: continue
            sg = 1 if xf['side'] == 'R' else -1; a_ = e * (st['Lp'] / 2 + 2.7); u_ = sg * VEST_W / 2; nx, nz = rx * sg, rz * sg
            ox, oz = W(a_, u_); ox += nx * 0.3; oz += nz * 0.3
            v['xfer'].append({'id': '%s%s%s' % (st['id'], 'A' if e < 0 else 'B', 'X'), 'side': xf['side'], 'a': round(a_, 3), 'u': round(u_, 3), 'x': round(ox, 3), 'z': round(oz, 3),
                              'y': v['y'], 'nx': round(nx, 5), 'nz': round(nz, 5), 'w': OPEN_W, 'h': OPEN_H, 'to': xf['to']})
        st['vest'].append(v)
log('vestibules', sum(len(s.get('vest', [])) for s in STN), 'openings', sum(len(v['open']) for s in STN for v in s.get('vest', [])))

# ------------------------------------------------------------------------------------------ terrain holes over open cuts
HOLES = collections.defaultdict(list)     # tile -> [cx, cz, ux, uz, hx, hz] world metres
for pi, p in enumerate(pieces):
    typ = p['typ']; n = len(typ); i = 0
    while i < n:
        if typ[i] != 2: i += 1; continue
        j = i
        while j < n and typ[j] == 2: j += 1
        # chunks: straight enough that the chord stays inside the wall thickness
        a = i
        while a < j - 1:
            b = a + 1
            while b < j - 1 and b - a < 13:
                c0, c1 = p['Q'][a], p['Q'][b + 1]; d = c1 - c0; L = np.linalg.norm(d)
                sag = max(abs(d[0] / L * (p['Q'][k][1] - c0[1]) - d[1] / L * (p['Q'][k][0] - c0[0])) for k in range(a, b + 2))
                if sag > 0.12: break
                b += 1
            c0, c1 = p['Q'][a], p['Q'][b]; d = c1 - c0; L = float(np.linalg.norm(d)); u = d / L; mid = (c0 + c1) / 2
            hw = max(p['sep'][a], p['sep'][b]) / 2 + 2.2 + 0.25
            hl = L / 2 + 0.05; cs = [mid + u * sa * hl + np.array([-u[1], u[0]]) * sb * hw for sa in (-1, 1) for sb in (-1, 1)]
            keys = {(int(math.floor(c[0] / T)), int(math.floor(c[1] / T))) for c in cs} | {(int(math.floor(mid[0] / T)), int(math.floor(mid[1] / T)))}
            for key in keys: HOLES[key].append([round(float(mid[0]), 3), round(float(mid[1]), 3), round(float(u[0]), 5), round(float(u[1]), 5), round(L / 2 + 0.05, 3), round(hw, 3)])
            a = b
        i = j
log('terrain holes', sum(len(v) for v in HOLES.values()), 'tiles', len(HOLES), 'most in one tile', max([len(v) for v in HOLES.values()] or [0]))

# ------------------------------------------------------------------------------------------ transfer passages
def xopen(st, to):
    for v in st.get('vest', []):
        for o in v.get('xfer', []):
            if o['to'] == to: return o, v
    return None, None
def ground_min_along(P0, P1, step=4.0):
    L = math.dist(P0, P1); n = max(2, int(L / step) + 1)
    return min(min(height(P0[0] + (P1[0] - P0[0]) * i / (n - 1), P0[1] + (P1[1] - P0[1]) * i / (n - 1), sink=True) for i in range(n)) for _ in [0])
TRANSFERS = []
for xf in XF:
    A, B = next(s_ for s_ in STN if s_['id'] == xf['a']), next(s_ for s_ in STN if s_['id'] == xf['b'])
    oa, va = xopen(A, B['id'])
    if oa is None: continue
    S0 = (oa['x'], oa['z']); N0 = (oa['nx'], oa['nz']); ya = oa['y']
    pts = [(S0[0] - N0[0] * 0.3, S0[1] - N0[1] * 0.3, ya), (S0[0] + N0[0] * 4.0, S0[1] + N0[1] * 4.0, ya)]
    exit_ = B['kind'] != 'u'
    if not exit_:
        ob, vb = xopen(B, A['id'])
        if ob is None: continue
        T0 = (ob['x'], ob['z']); M0 = (ob['nx'], ob['nz']); yb = ob['y']; T1 = (T0[0] + M0[0] * 4.0, T0[1] + M0[1] * 4.0)
    else:
        # street exit beside the elevated / surface station's stair tower (side nearest A), stair up to the ground
        sgn = 1 if xf['eb'][1] == 'R' else -1; uo = sgn * (B['sep'] / 2 + 1.45 + B['Wp'] + 4.6); a_ = -6.0
        T0 = (B['cx'] + B['ax'] * a_ - B['az'] * uo, B['cz'] + B['az'] * a_ + B['ax'] * uo); yb = height(*T0)
        T1 = None
    # middle level: below both ends' levels and 3.75 m under the street along the way
    P1 = pts[-1][:2]; P2 = T1 if T1 else T0
    ym = min(ya, yb if not exit_ else ya, ground_min_along(P1, P2) - 3.75)
    L = math.dist(P1, P2); ux_, uz_ = (P2[0] - P1[0]) / L, (P2[1] - P1[1]) / L
    def along(d, y_): return (P1[0] + ux_ * d, P1[1] + uz_ * d, y_)
    d = 0.0
    if ya - ym > 0.05: run = (ya - ym) * 2.0; pts.append(along(3.0, ya)); pts.append(along(3.0 + run, ym)); d = 3.0 + run      # flights 3 m clear of a turn
    if not exit_:
        rb = (yb - ym) * 2.0 if yb - ym > 0.05 else 0.0
        if L - rb - d < 8.0: rb = 0.0
        if rb: pts.append(along(L - rb - 3.0, ym)); pts.append(along(L - 3.0, yb))
        elif abs(yb - ym) > 0.05: pts.append(along(L - 3.0, ym))
        pts.append((P2[0], P2[1], yb)); pts.append((T0[0] - M0[0] * 0.3, T0[1] - M0[1] * 0.3, yb))
    else:
        rise = yb - ym; run = rise * 2.0
        pts.append(along(max(d + 2.0, L - run - 2.0), ym)); pts.append(along(L - 2.0 if L - 2.0 > d + 2.0 + run else d + 2.0 + run, yb)); pts.append(along(L, yb))
    rec = {'id': xf['id'], 'a': A['id'], 'b': B['id'], 'an': A['name'], 'bn': B['name'], 'w': 4.5, 'h': 3.0, 'exit': exit_, 'pts': [[round(p_[0], 3), round(p_[1], 3), round(float(p_[2]), 3)] for p_ in pts]}
    if exit_:        # terrain hole over the stair that comes up to the street (last flight + 2 m landing)
        Pa, Pb = rec['pts'][-3], rec['pts'][-1]; L2 = math.dist(Pa[:2], Pb[:2]); u_ = ((Pb[0] - Pa[0]) / L2, (Pb[1] - Pa[1]) / L2); mid = ((Pa[0] + Pb[0]) / 2, (Pa[1] + Pb[1]) / 2)
        rec['hole'] = [round(mid[0], 3), round(mid[1], 3), round(u_[0], 5), round(u_[1], 5), round(L2 / 2 + 0.05, 3), 2.5]
        HOLES[(int(math.floor(mid[0] / T)), int(math.floor(mid[1] / T)))].append(rec['hole'])
    TRANSFERS.append(rec)
    log('transfer', A['name'], '->', B['name'], 'length %.0f m' % sum(math.dist(rec['pts'][i][:2], rec['pts'][i + 1][:2]) for i in range(len(rec['pts']) - 1)),
        'levels %.1f / %.1f / %.1f' % (ya, ym, yb))

# direct platform-to-platform tunnels (Amir Temur xiyoboni - Yunus Rajabiy; Oybek - Ming O'rik, about 140 m): a stair goes down
# through the middle of each island platform (toward the other station) to a passage under the tracks; the passage climbs the
# difference between the two lines with a flight halfway
DPAIRS = [('Amir Temur xiyoboni', 'Yunus Rajabiy'), ('Oybek', 'Mingoʻrik')]
DROP, PW = 5.2, 3.0
for na, nb in DPAIRS:
    A, B = BYNAME.get(na), BYNAME.get(nb)
    if not A or not B: continue
    ends = []
    for S_, O_ in ((A, B), (B, A)):
        dx, dz = O_['cx'] - S_['cx'], O_['cz'] - S_['cz']; proj = dx * S_['ax'] + dz * S_['az']; sg = 1 if proj >= 0 else -1
        run = DROP * 2.0; lim = S_['Lp'] / 2 - 6.0
        for v in S_.get('vest', []):
            if v['e'] == sg: lim = abs(v['a_foot']) - 3.0
        aC = sg * max(run / 2 + 3.0, min(abs(proj), lim - run / 2 - 5.0))
        a_top, a_bot = aC - sg * run / 2, aC + sg * run / 2
        yp_ = S_['yr'] + PLAT_H
        S_.setdefault('phole', []).append({'a0': round(min(a_top, a_bot), 3), 'a1': round(max(a_top, a_bot), 3), 'w': PW, 'top': round(a_top, 3), 'to': O_['id']})
        Wp_ = lambda a, S__=S_: (S__['cx'] + S__['ax'] * a, S__['cz'] + S__['az'] * a)
        ends.append([(*Wp_(a_top - sg * 0.6), yp_), (*Wp_(a_top), yp_), (*Wp_(a_bot), yp_ - DROP), (*Wp_(a_bot + sg * 4.0), yp_ - DROP)])
    ea, eb = ends; Pa, Pb = ea[-1], eb[-1]; L = math.dist(Pa[:2], Pb[:2]); dy = Pb[2] - Pa[2]; run = abs(dy) * 2.0
    u_ = ((Pb[0] - Pa[0]) / L, (Pb[1] - Pa[1]) / L); mid = L / 2
    m0 = (Pa[0] + u_[0] * (mid - run / 2), Pa[1] + u_[1] * (mid - run / 2), Pa[2]); m1 = (Pa[0] + u_[0] * (mid + run / 2), Pa[1] + u_[1] * (mid + run / 2), Pb[2])
    pts = ea + [m0, m1] + eb[::-1]
    rec = {'id': 'x%d' % len(TRANSFERS) if False else 'd%d' % sum(1 for t_ in TRANSFERS if t_.get('direct')), 'a': A['id'], 'b': B['id'], 'an': A['name'], 'bn': B['name'], 'w': PW, 'h': 2.7, 'exit': False, 'direct': True,
           'pts': [[round(p_[0], 3), round(p_[1], 3), round(float(p_[2]), 3)] for p_ in pts]}
    TRANSFERS.append(rec)
    log('direct transfer', A['name'], '->', B['name'], 'length %.0f m' % sum(math.dist(rec['pts'][i][:2], rec['pts'][i + 1][:2]) for i in range(len(rec['pts']) - 1)), 'climb %.1f m' % dy)

# ------------------------------------------------------------------------------------------ parked trains
def h32(*a):
    import hashlib
    return int(hashlib.md5('|'.join(str(v) for v in a).encode()).hexdigest()[:8], 16)
CAR_L, CAR_PITCH = 19.2, 19.8
TRAINS = []
def place_train(pi, s_mid, side, cars, model, where):
    p = pieces[pi]; poses = []
    for c in range(cars):
        sc = s_mid + (c - (cars - 1) / 2) * CAR_PITCH; pts = []
        for b in (-6.0, 6.0):
            x, z, tx, tz, y, sep = at(p, sc + b); pts.append((x - tz * side * sep / 2, z + tx * side * sep / 2, y))
        (x0, z0, y0), (x1, z1, y1) = pts
        poses.append([round((x0 + x1) / 2, 3), round((y0 + y1) / 2, 3), round((z0 + z1) / 2, 3), round(math.atan2(x1 - x0, z1 - z0), 5), round(math.atan2(y1 - y0, math.hypot(x1 - x0, z1 - z0)), 5)])
    TRAINS.append({'id': 't%03d' % len(TRAINS), 'piece': pi, 's': round(s_mid, 2), 'side': side, 'model': model, 'cars': poses, 'where': where})
for st in STN:
    hv = h32('train', st['name'])
    if hv % 100 < 38 and pieces[st['piece']]['pair']:
        place_train(st['piece'], st['s'], 1 if hv & 256 else -1, 4, 'old' if hv & 512 else 'new', st['id'])
for pi, p in enumerate(pieces):
    if not p['pair']: continue
    for k in range(int(p['s'][-1] // 1500)):
        s_mid = 750 + k * 1500 + (h32('tt', pi, k) % 400) - 200
        i = int(s_mid // D)
        if not (120 < s_mid < p['s'][-1] - 120): continue
        if any(p['typ'][max(0, i - 30):i + 30] != 0) or h32('tk', pi, k) % 3: continue
        place_train(pi, s_mid, 1 if h32('ts', pi, k) & 1 else -1, 4, 'old' if h32('tm', pi, k) & 1 else 'new', 'tunnel')
log('parked trains', len(TRAINS), 'in stations', sum(1 for t in TRAINS if t['where'] != 'tunnel'))

# ------------------------------------------------------------------------------------------ depot yard tracks (surface, single)
BLD = []
for oid, fw, rings, t in AREAS:
    if t.get('building') and t.get('building') != 'no':
        try:
            g_ = Polygon(projs(rings[0][0]))
            if g_.is_valid and g_.area > 300: BLD.append(g_)
        except Exception: pass
from shapely.strtree import STRtree
btree = STRtree(BLD)
YARDS = []
for P, K in chain([w for w in YARD if w['kind'] == 1]):
    if len(P) < 2: continue
    Q, ss = resample(P, D)
    if ss[-1] < 30: continue
    inside = np.array([any(BLD[k].contains(Point(q)) for k in qsorted(btree, Point(q))) for q in Q])
    near_run = np.array([min(LineString(pp['Q']).distance(Point(q)) for pp in pieces) < 9 for q in Q])
    ok = ~inside & ~near_run
    i = 0
    while i < len(Q):
        if not ok[i]: i += 1; continue
        j = i
        while j < len(Q) and ok[j]: j += 1
        if j - i >= 6:
            q = Q[i:j]; t = np.gradient(q, axis=0); t /= np.hypot(t[:, 0], t[:, 1])[:, None]
            YARDS.append({'Q': q, 't': t, 'y': np.array([height(a, b) + 0.6 for a, b in q])})
        i = j
log('yard tracks', len(YARDS), 'km', round(sum(len(y['Q']) * D for y in YARDS) / 1000, 1))

# ------------------------------------------------------------------------------------------ map buildings in the way (for stage 8 to skip)
# buildings whose footprint meets an elevated station box, a viaduct deck (when the building reaches the deck) or an open cut
from shapely.geometry import box as sbox_
from shapely import affinity
corr = []                                 # (polygon, kind, deck soffit height above ground)
for pi, p in enumerate(pieces):
    for i in range(len(p['s']) - 1):
        t = p['typ'][i]
        if t not in (2, 3, 4, 5, 7): continue
        hw = p['sep'][i] / 2 + (2.9 if t in (5, 7) else 2.8 if t == 2 else 4.5)
        a_, b_ = p['Q'][i], p['Q'][i + 1]; nx_, nz_ = -p['t'][i, 1], p['t'][i, 0]
        poly = Polygon([(a_[0] + nx_ * hw, a_[1] + nz_ * hw), (b_[0] + nx_ * hw, b_[1] + nz_ * hw), (b_[0] - nx_ * hw, b_[1] - nz_ * hw), (a_[0] - nx_ * hw, a_[1] - nz_ * hw)])
        corr.append((poly, t, float(p['y'][i] - 2.3 - p['g'][i]) if t in (5, 7) else 0.0))
for st in STN:
    if st['kind'] != 'e': continue
    hw = st['sep'] / 2 + (st['Wp'] if not st['island'] else 2.6) + 6.0
    r = Polygon([(-st['Lp'] / 2 - 8, -hw), (st['Lp'] / 2 + 8, -hw), (st['Lp'] / 2 + 8, hw), (-st['Lp'] / 2 - 8, hw)])
    r = affinity.rotate(r, math.atan2(st['az'], st['ax']), use_radians=True, origin=(0, 0)); r = affinity.translate(r, st['cx'], st['cz'])
    corr.append((r, 6, 0.0))
ctree = STRtree([c[0] for c in corr])
EXCL = []
for oid, fw, rings, t in AREAS:
    if not t.get('building') or t.get('building') == 'no': continue
    try:
        bp = Polygon(projs(rings[0][0]))
        if not bp.is_valid: bp = bp.buffer(0)
    except Exception: continue
    lv = t.get('building:levels'); h = 3.0 * (float(lv) if lv and lv.replace('.', '', 1).isdigit() else 1.0) + 1.0
    for j in qsorted(ctree, bp):
        poly, kind, soffit = corr[j]
        if not poly.intersects(bp) or poly.intersection(bp).area < 2.0: continue
        if kind in (5, 7) and h < soffit: continue
        EXCL.append(oid); break
json.dump({'v': 1, 'note': 'OSM building ids that stand in the metro (elevated stations, viaduct decks, open cuts, surface track); stage 8 should skip them', 'exclude': sorted(set(EXCL))},
          open(os.path.join(BUILD, 'metro_exclude.json'), 'w'))
log('map buildings in the way', len(set(EXCL)))

HALQA = {'Texnopark', 'Yashnobod', 'Tuzel', 'Olmos', 'Rohat', 'Yangiobod', 'Qo‘yliq', 'Matonat', 'Qiyot', 'Tolarik', 'Xonobod', 'Quruvchilar', 'Turon', 'Qipchok'}
for pi, p in enumerate(pieces): p['ln'] = 'halqa' if any(st['name'] in HALQA for st in STN if st['piece'] == pi) else ''
# ------------------------------------------------------------------------------------------ outputs
R3 = lambda a: [round(float(v), 3) for v in a]
def piece_json(p):
    return {'pair': p['pair'], 'n': len(p['s']), 'x': R3(p['Q'][:, 0]), 'z': R3(p['Q'][:, 1]), 'tx': [round(float(v), 5) for v in p['t'][:, 0]], 'tz': [round(float(v), 5) for v in p['t'][:, 1]],
            'y': R3(p['y']), 'g': R3(p['g']), 'gs': R3(p['gs']), 'gm': R3(p['gmax']), 'sep': R3(p['sep']), 'typ': [int(v) for v in p['typ']]}
STF = ['id', 'name', 'name_en', 'osm', 'kind', 'piece', 's', 's0', 's1', 'k0', 'k1', 'A0', 'A1', 'esc', 'cx', 'cz', 'ax', 'az', 'yr', 'ground', 'Lp', 'Wp', 'sep', 'island', 'vest', 'phole']
net = {'v': 1, 'D': D, 'SEP': SEP, 'PLAT_H': PLAT_H, 'pieces': [piece_json(p) for p in pieces],
       'stations': [{k: st.get(k) for k in STF} for st in STN], 'trains': TRAINS, 'transfers': TRANSFERS, 'holes': {'%d_%d' % k: v for k, v in HOLES.items()},
       'yards': [{'x': R3(y['Q'][:, 0]), 'z': R3(y['Q'][:, 1]), 'tx': [round(float(v), 5) for v in y['t'][:, 0]], 'tz': [round(float(v), 5) for v in y['t'][:, 1]], 'y': R3(y['y'])} for y in YARDS]}
json.dump(net, open(os.path.join(BUILD, 'metro.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

# per tile: every piece window that touches the tile (+ margins), the segments it owns, stations / trains / holes / yards it owns
MARGIN = 30.0
tiles = collections.defaultdict(lambda: {'v': 1, 'a': [], 's': [], 't': [], 'h': [], 'y': []})
def own_tile(x, z): return (int(math.floor(x / T)), int(math.floor(z / T)))
for pi, p in enumerate(pieces):
    n = len(p['s']); mids = (p['Q'][:-1] + p['Q'][1:]) / 2
    owner = [own_tile(*m) for m in mids]
    for key in set(owner):
        segs = [i for i in range(n - 1) if owner[i] == key]
        i0, i1 = max(0, min(segs) - 12), min(n, max(segs) + 14)     # window with margins (cross-sections look at neighbours)
        rec = {'p': pi, 'pair': p['pair'], 'i0': i0, 'ln': p.get('ln', '')}
        for k, arr in (('x', p['Q'][i0:i1, 0]), ('z', p['Q'][i0:i1, 1]), ('y', p['y'][i0:i1]), ('g', p['g'][i0:i1]), ('gs', p['gs'][i0:i1]), ('gm', p['gmax'][i0:i1]), ('sep', p['sep'][i0:i1])): rec[k] = R3(arr)
        rec['tx'] = [round(float(v), 5) for v in p['t'][i0:i1, 0]]; rec['tz'] = [round(float(v), 5) for v in p['t'][i0:i1, 1]]
        rec['typ'] = [int(v) for v in p['typ'][i0:i1]]
        # owned segment index ranges (global indices)
        rr = []; a = segs[0]; prev = a
        for i in segs[1:]:
            if i != prev + 1: rr.append([a, prev + 1]); a = i
            prev = i
        rr.append([a, prev + 1]); rec['own'] = rr
        tiles[key]['a'].append(rec)
for st in STN:
    d = {k: st.get(k) for k in STF}; tiles[own_tile(st['cx'], st['cz'])]['s'].append(d)
for xr in TRANSFERS:
    m_ = xr['pts'][len(xr['pts']) // 2]; tiles[own_tile(m_[0], m_[1])].setdefault('x', []).append(xr)
for tr in TRAINS:
    c = tr['cars'][len(tr['cars']) // 2]; tiles[own_tile(c[0], c[2])]['t'].append(tr)
for key, hs in HOLES.items(): tiles[key]['h'] = hs
OPENINGS = []
for st in STN:
    for v in st.get('vest', []):
        for o in v['open']:
            rec = dict(o, station=st['id'], name=st['name'], vest={'e': v['e'], 'a0': v['a0'], 'a1': v['a1'], 'w': v['w'], 'h': v['h'], 'y': v['y']},
                       frame={'cx': st['cx'], 'cz': st['cz'], 'ax': st['ax'], 'az': st['az']})
            OPENINGS.append(rec); tiles[own_tile(o['x'], o['z'])].setdefault('o', []).append(rec)
json.dump({'v': 1, 'note': 'metro vestibule openings for the street entrances; see design/wip/metro/INTERFACE.md', 'openings': OPENINGS,
           'keepout': [{'id': xr['id'], 'pts': xr['pts'], 'w': xr['w'] + 0.8, 'h': xr['h'] + 0.6} for xr in TRANSFERS]},
          open(os.path.join(BUILD, 'metro_openings.json'), 'w'), ensure_ascii=False, indent=1)
for y in YARDS:
    mids = (y['Q'][:-1] + y['Q'][1:]) / 2; owner = [own_tile(*m) for m in mids]
    for key in set(owner):
        segs = [i for i in range(len(owner)) if owner[i] == key]; i0, i1 = min(segs), max(segs) + 2
        tiles[key]['y'].append({'x': R3(y['Q'][i0:i1, 0]), 'z': R3(y['Q'][i0:i1, 1]), 'tx': [round(float(v), 5) for v in y['t'][i0:i1, 0]], 'tz': [round(float(v), 5) for v in y['t'][i0:i1, 1]], 'y': R3(y['y'][i0:i1])})
if os.path.isdir(OUTDIR): shutil.rmtree(OUTDIR)
os.makedirs(OUTDIR)
for (tx, tz), rec in tiles.items():
    json.dump(rec, open(os.path.join(OUTDIR, '%d_%d.json' % (tx, tz)), 'w'), ensure_ascii=False, separators=(',', ':'))
log('tiles with metro', len(tiles), '->', OUTDIR)
if '--install' in sys.argv:
    dst = os.path.join(OUT, 'metro')
    if os.path.isdir(dst): shutil.rmtree(dst)
    shutil.copytree(OUTDIR, dst); log('installed ->', dst)
