"""Stage 3b — street surfaces. Turns the road network into ground polygons per tile:
carriageways, kerbs, irrigation ditches (ariq), verges, pavements, plus centre-line records and bridge records.
Usage: tools/.venv/bin/python -I tools/world/s3b_streets.py   ->  world/build/s3_roads_tiles.pkl, streets_cover.pkl

Tile records (decimetres from the tile corner; heights in cm; polygons are [outer ring, hole, ...] of flat [x, z, ...]):
  sa  asphalt of main roads        sb  asphalt of minor roads, yards and lanes     sd  dirt tracks
  sk  kerb stones (top +0.15 m)    sq  ariq channels (0.6 m wide, 0.4 m deep)       sv  verge (earth strip, +0.10 m)
  sw  pavement / footpaths (+0.15 m)
  r   centre lines: [cls, width_dm, flags, lanes, name or 0, [x, z, y, ...]]        flags: 1 bridge, 2 one-way, 4 tunnel, 8 lit
  br  bridges (whole way, stored in the tile of its midpoint; coordinates may leave the tile):
                    [cls, width_dm, flags, walk_dm, lift_cm, structure id, [tx0, tz0, tx1, tz1] end directions x1000, [x, z, y, g, ...]]   g = natural ground height (cm)
  Road tunnels and their ramps (stage 3 profile: dr > 0) get no street polygons where the road is below its surface; instead:
  rt  [cls, hw_dm, wall_dm, clear_cm, roof_cm, first sample index, [x, z, y, yl, yr, state, tx, tz, ...], samples in the way]  (8 per point)
                    the depressed part of a way, cut per tile by segment midpoint (points of the tile's segments, both ends);
                    wall_dm = distance of the wall faces from the centre line; yl / yr = slab top beside the left / right wall;
                    state 0 at grade, 1 open cut, 2 covered; t = unit direction x1000
  rh  portals: [x, z, y, ys, ux, uz, wall_dm, clear_cm, roof_cm, own]  (u x1000 points from the open cut into the tunnel; stored
                    in every tile the portal's terrain hole touches, own = 1 in the tile that holds the point)
  rs  pavement slabs at ground level beside open cuts (they hide the carved terrain): [[x, z, y, ...] outer, [hole] ...]
  rf  walkable slab strips for the game: [cx, cz, ux, uz, hx_dm, hz_dm, y_cm, gx, gz] (u, g x1000; g = rise per metre)
  flags of r: 16 = below its surface (tunnel or ramp)
  Also writes world/build/roadcuts.pkl: trench polygons (stage 8 drops buildings standing in them), slab footprints (pack drops
  trees and street furniture there) and the open-cut centre lines the terrain bake carves.
"""
import os, sys, pickle, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from multiprocessing import Pool
import numpy as np
import shapely
from shapely.geometry import LineString, box, Polygon, Point
import shapely.affinity
import shapely.prepared
from shapely.strtree import STRtree
from common import *

C_TRUNK, C_PRIMARY, C_SECONDARY, C_TERTIARY, C_RESIDENTIAL, C_SERVICE, C_PEDESTRIAN, C_FOOT, C_TRACK, C_RUNWAY, C_TAXIWAY, C_LANE, C_STEPS, C_LINK = range(14)
KERB, ARIQ = 0.15, 0.6
# class -> (verge, pavement) in metres, where the street has them
SIDES = {C_TRUNK: (2.5, 2.5), C_PRIMARY: (2.5, 3.0), C_SECONDARY: (2.0, 2.5), C_TERTIARY: (1.5, 2.0), C_RESIDENTIAL: (1.0, 1.5)}
MAJOR = (C_TRUNK, C_PRIMARY, C_SECONDARY, C_TERTIARY, C_LINK)
MINOR = (C_RESIDENTIAL, C_SERVICE, C_LANE)
WALK = (C_PEDESTRIAN, C_FOOT, C_STEPS)
MARGIN = 45.0

def h01(*a):
    return int(hashlib.md5('|'.join(str(x) for x in a).encode()).hexdigest()[:8], 16) / 0xffffffff

def cross_section(w):
    """Adds the street furniture strip widths to a way: kerb, ariq, verge, walk for the right and left side."""
    cls = w['cls']
    w['kerb'] = cls in SIDES or cls in (C_LINK, C_SERVICE)
    side = SIDES.get(cls)
    if w['bridge']:
        w['R'] = w['L'] = (0, 0, 1.5) if cls in SIDES else (0, 0, 0)
        return
    if side is None or w['tunnel']:
        w['R'] = w['L'] = (0, 0, 0); return
    q = ARIQ if (cls != C_TRUNK and h01(w['id'], 'ariq') < 0.7) else 0
    full = (q, side[0], side[1])
    w['R'] = full
    w['L'] = (0, 1.2, 0) if (w['oneway'] and cls <= C_TERTIARY) else full       # the left of a one-way carriageway is the median

def half(w, s):
    """Distance from the centre line to the outer edge of the street on side s ('R' or 'L')."""
    q, v, k = w[s]
    return w['w'] / 2 + (KERB if w['kerb'] else 0) + q + v + k

R = pickle.load(open(os.path.join(BUILD, 'roads.pkl'), 'rb'))
ways = R['ways']
for w in ways: cross_section(w)
lines = [LineString(w['D']) for w in ways]
tree = STRtree(lines)
tileset = set(TILES)

# ---------------------------------------------------------------- road tunnels and ramps
GAP, WALLT, SLAB, CARVE, PORTAL_EXT = 0.5, 0.4, 6.0, 2.9, 3.5     # shoulder to the wall face, wall thickness, slab width (from the face), carve reach, slab over the portal
def states(w):
    """Per dense sample: 0 at grade, 1 open cut, 2 covered."""
    dr = w.get('dr')
    if dr is None or dr.max() <= 0: return None
    st = np.where(dr > 0, 1, 0)
    if 'cov' in w: st = np.where(w['cov'], 2, st)
    return st
def runs_of(mask):
    out = []; i = 0; n = len(mask)
    while i < n:
        if mask[i]:
            j = i
            while j + 1 < n and mask[j + 1]: j += 1
            out.append((i, j)); i = j + 1
        else: i += 1
    return out
def ext_pt(D, i, j, L):
    """Point L metres beyond sample i in the direction from j to i... toward k = 2i - j (used past a portal)."""
    d = D[i] - D[j]; l = np.hypot(*d)
    return D[i] + d / max(l, 1e-6) * L
pieces = []                    # per way: LineStrings of its at-grade parts (or [whole line])
COVKEY = set()                 # positions of covered samples: an open cut that ends on one meets its tunnel there
for w in ways:
    if w.get('cov') is not None and w['cov'].any():
        for p in w['D'][w['cov']]: COVKEY.add((round(float(p[0]), 1), round(float(p[1]), 1)))
FOOT, TRENCH, OPEN_RUNS, PORTALS = [], [], [], []
for wi, w in enumerate(ways):
    st = states(w)
    if st is None: pieces.append([lines[wi]]); continue
    D = w['D']; n = len(D)
    pieces.append([LineString(D[a:b + 1]) for a, b in runs_of(st == 0) if b > a])
    wf = w['w'] / 2 + GAP; w['wf'] = wf
    for a, b in runs_of(st == 1):
        i0, i1 = max(0, a - 1), min(n - 1, b + 1)
        if i1 <= i0: continue
        core = D[i0:i1 + 1]
        pts = [tuple(p) for p in core]; caps = [True, True]          # flat end (False: the cut goes on in the next way)
        for c, o, front in ((i0, i0 + 1, True), (i1, i1 - 1, False)):
            portal = st[c] == 2 or (c in (0, n - 1) and (round(float(D[c][0]), 1), round(float(D[c][1]), 1)) in COVKEY)
            # a portal end stays flat: a ramp way that ends where its tunnel way begins got a round end, so the trench and the
            # carved ground reached wf + 2.9 m into the tunnel (the ground over its first metres dug down to the deck)
            if c in (0, n - 1) and st[c] == 1 and w['dr'][c] > 0 and not portal: caps[0 if front else 1] = False
            if portal:                                                   # portal at sample c, the tunnel continues away from o
                u = (D[c] - D[o]) / max(np.hypot(*(D[c] - D[o])), 1e-6)
                PORTALS.append({'p': D[c].copy(), 'u': u, 'y': float(w['y'][c]), 'ys': float(w['ys'][c]), 'wf': wf, 'tp': w['tp'], 'way': wi})
                e = tuple(ext_pt(D, c, o, PORTAL_EXT))
                if front: pts.insert(0, e)
                else: pts.append(e)
        line_core = LineString(core); line_ext = LineString(pts)
        tr = line_core.buffer(wf, cap_style='flat', quad_segs=2); ft = line_ext.buffer(wf + SLAB, cap_style='flat', quad_segs=2)
        for e, c in ((0, i0), (1, i1)):
            if not caps[e]: tr = tr.union(Point(D[c]).buffer(wf, quad_segs=4)); ft = ft.union(Point(D[c]).buffer(wf + SLAB, quad_segs=4))
        TRENCH.append(tr); FOOT.append(ft)
        OPEN_RUNS.append({'D': core.copy(), 'y': w['y'][i0:i1 + 1].copy(), 'R': wf + CARVE, 'way': wi, 'ext': line_ext, 'wf': wf, 'caps': caps})
foot_u = shapely.union_all(FOOT) if FOOT else Polygon()
trench_u = shapely.union_all(TRENCH) if TRENCH else Polygon()
slab_u = foot_u.difference(trench_u) if FOOT else Polygon()
ftree = STRtree(FOOT) if FOOT else None
ttree = STRtree(TRENCH) if TRENCH else None
log('road tunnels: open-cut runs', len(OPEN_RUNS), 'portals', len(PORTALS), 'slab m2', round(slab_u.area))

def sided(line, dr, dl):
    """Polygon reaching dr to the right and dl to the left of a line (map view; z grows south, so shapely's left is the driver's right)."""
    if abs(dr - dl) < 1e-6: return line.buffer(dr, quad_segs=2)
    a = line.buffer(dr, quad_segs=2, single_sided=True) if dr > 0 else None
    b = line.buffer(-dl, quad_segs=2, single_sided=True) if dl > 0 else None
    g = [x for x in (a, b) if x is not None and not x.is_empty]
    return shapely.union_all(g).buffer(0.01) if g else Polygon()

def U(geoms):
    geoms = [g for g in geoms if g is not None and not g.is_empty]
    return shapely.union_all(geoms) if geoms else Polygon()

def clip(g, x0, z0, x1, z1):
    """Clip to a rectangle; falls back to a general intersection when GEOS rejects a degenerate ring."""
    if g.is_empty: return g
    try:
        return shapely.clip_by_rect(g, x0, z0, x1, z1)
    except Exception:
        try:
            return shapely.make_valid(g).buffer(0).intersection(box(x0, z0, x1, z1))
        except Exception:
            return Polygon()

def rings(g, tx, tz, minarea=0.08):
    out = []
    if g.is_empty: return out
    for p in (g.geoms if hasattr(g, 'geoms') else [g]):
        if p.geom_type != 'Polygon' or p.area < minarea: continue
        p = p.simplify(0.04)
        if p.is_empty or p.geom_type != 'Polygon': continue
        rec = [[int(round((v - o) * 10)) for xy in list(p.exterior.coords)[:-1] for v, o in zip(xy, (tx * T, tz * T))]]
        for hgeom in p.interiors:
            if Polygon(hgeom).area > 0.05:
                rec.append([int(round((v - o) * 10)) for xy in list(hgeom.coords)[:-1] for v, o in zip(xy, (tx * T, tz * T))])
        out.append(rec)
    return out

def do_tile(t):
    tx, tz = t
    x0, z0 = tx * T, tz * T
    big = box(x0 - MARGIN, z0 - MARGIN, x0 + T + MARGIN, z0 + T + MARGIN)
    idx = qsorted(tree, big, predicate='intersects')
    if not len(idx): return t, {}, None
    A1, A2, AD, AK, Q, WB, WX, OUT, BR = [], [], [], [], [], [], [], [], []
    if ftree is not None:
        BR += [FOOT[j] for j in qsorted(ftree, big, predicate='intersects')]     # open cuts of road tunnels: walls and slabs, no street
    for i, piece in ((i, pc) for i in idx for pc in pieces[i]):
        w = ways[i]; cls = w['cls']
        ln = clip(piece, x0 - MARGIN - 30, z0 - MARGIN - 30, x0 + T + MARGIN + 30, z0 + T + MARGIN + 30)
        if ln.is_empty or ln.length < 1e-3: continue
        hw = w['w'] / 2
        if w['bridge']:
            BR.append(ln.buffer(hw + 4.0, cap_style='flat')); continue
        if cls in WALK:
            WX.append(ln.buffer(hw, quad_segs=2, cap_style='flat' if cls == C_STEPS else 'round')); continue
        core = ln.buffer(hw, quad_segs=2)
        (A1 if cls in MAJOR else AD if cls == C_TRACK else A2).append(core)
        k = KERB if w['kerb'] else 0
        AK.append(ln.buffer(hw + k, quad_segs=2) if k else core)
        for s in ('R', 'L'):
            q, v, wk = w[s]
            if q + v + wk <= 0: continue
            dr = lambda d: sided(ln, d if s == 'R' else 0, d if s == 'L' else 0)
            if q: Q.append(dr(hw + k + q))
            if wk: WB.append(dr(hw + k + q + v + wk).difference(dr(hw + k + q + v)))
            OUT.append(dr(hw + k + q + v + wk))
    cut = U(BR)                                   # at-grade surfaces stop where a bridge deck takes over
    a1 = U(A1); a2 = U(A2).difference(a1); ad = U(AD).difference(U([a1, a2]))
    a_all = U([a1, a2, ad]); ak = U(AK + [a_all])
    wx = U(WX).difference(ak)
    kerb = ak.difference(a_all)
    ariq = U(Q).difference(ak).difference(wx)
    walk = U(WB + [wx]).difference(ak).difference(ariq)
    corridor = U(OUT + [walk, ak])
    verge = corridor.difference(U([ak, ariq, walk]))
    tile = box(x0, z0, x0 + T, z0 + T)
    rec = {}
    for key, g in (('sa', a1), ('sb', a2), ('sd', ad), ('sk', kerb), ('sq', ariq), ('sw', walk), ('sv', verge)):
        g = g.difference(cut) if not cut.is_empty else g
        g = clip(g, x0, z0, x0 + T, z0 + T)
        r = rings(g, tx, tz)
        if r: rec[key] = r
    cov = clip(corridor.difference(cut) if not cut.is_empty else corridor, x0 - 8, z0 - 8, x0 + T + 8, z0 + T + 8).buffer(-1.0)
    return t, rec, (shapely.to_wkb(cov) if not cov.is_empty else None)

def tkey(x, z): return (int(np.floor(x / T)), int(np.floor(z / T)))

def chunk_profile(w, emit):
    """Split a way's dense profile into per-tile runs (by segment midpoint); emit(tile, i0, i1) with inclusive point indices."""
    D = w['D']; cur = None; i0 = 0
    for i in range(len(D) - 1):
        k = tkey((D[i][0] + D[i + 1][0]) / 2, (D[i][1] + D[i + 1][1]) / 2)
        if cur is None: cur = k
        if k != cur:
            emit(cur, i0, i); cur, i0 = k, i
    if cur is not None: emit(cur, i0, len(D) - 1)

if __name__ == '__main__':
    out = {t: {} for t in TILES}
    cover = {}
    with Pool(max(1, int(os.environ.get('WORLD_JOBS', 12)))) as pool:   # WORLD_JOBS: fewer processes on a busy machine
        for n, (t, rec, cov) in enumerate(pool.imap_unordered(do_tile, TILES, chunksize=16)):
            out[t].update(rec)
            if cov is not None: cover[t] = cov
            if n % 1000 == 999: log('tiles', n + 1)
    # centre lines and bridges
    nr = nb = 0
    # way ends by position, to let consecutive bridge ways share one direction at their joint
    ends = {}
    for wi, w in enumerate(ways):
        if not w['bridge'] or len(w['D']) < 2: continue
        for e, i, j in ((0, 0, 1), (1, -1, -2)):
            ends.setdefault((round(float(w['D'][i][0]), 1), round(float(w['D'][i][1]), 1)), []).append((wi, e))
    def end_dir(wi, e):
        """Unit direction of travel at a bridge way's start (e=0) or end (e=1), averaged with the bridge way that continues it."""
        D = ways[wi]['D']; a = D[1] - D[0] if e == 0 else D[-1] - D[-2]; a = a / max(1e-6, np.hypot(*a))
        k = (round(float(D[0 if e == 0 else -1][0]), 1), round(float(D[0 if e == 0 else -1][1]), 1))
        others = [o for o in ends.get(k, []) if o[0] != wi]
        if len(others) == 1:
            D2 = ways[others[0][0]]['D']; oe = others[0][1]
            b = D2[1] - D2[0] if oe == 0 else D2[-1] - D2[-2]; b = b / max(1e-6, np.hypot(*b))
            if (oe == 0) == (e == 0): b = -b                  # the other way runs head-to-head or tail-to-tail
            if a @ b > 0.5: a = a + b; a = a / np.hypot(*a)
        return a
    for wi, w in enumerate(ways):
        D, y = w['D'], w['y']
        if len(D) < 2: continue
        flags = (1 if w['bridge'] else 0) | (2 if w['oneway'] else 0) | (4 if w['tunnel'] else 0) | (8 if w['lit'] else 0) | (16 if w['dr'].max() > 0 else 0)
        def emit(k, i0, i1, w=w, D=D, y=y, flags=flags):
            global nr
            if k not in out: return
            pts = []
            for i in range(i0, i1 + 1):
                pts += [int(round((D[i][0] - k[0] * T) * 10)), int(round((D[i][1] - k[1] * T) * 10)), int(round(float(y[i]) * 100))]
            out[k].setdefault('r', []).append([w['cls'], int(round(w['w'] * 10)), flags, w['lanes'], w['name'] or 0, pts]); nr += 1
        chunk_profile(w, emit)
        if w['bridge']:
            mid = D[len(D) // 2]; k = tkey(mid[0], mid[1])
            if k not in out: continue
            g = ground(D[:, 0], D[:, 1]); pts = []
            for i in range(len(D)):
                pts += [int(round((D[i][0] - k[0] * T) * 10)), int(round((D[i][1] - k[1] * T) * 10)), int(round(float(y[i]) * 100)), int(round(float(g[i]) * 100))]
            d0, d1 = end_dir(wi, 0), end_dir(wi, 1)
            out[k].setdefault('br', []).append([w['cls'], int(round(w['w'] * 10)), flags, int(round(w['R'][2] * 10)), int(round(w['lift'] * 100)), int(w.get('comp', 0)),
                                                [int(round(v * 1000)) for v in (d0[0], d0[1], d1[0], d1[1])], pts]); nb += 1
    # ---- road tunnels: depressed way parts, portals, slabs, slab floors
    nrt = 0
    dends = {}                                    # end points of depressed ways: consecutive ways share one direction at their joint
    for wi, w in enumerate(ways):
        if states(w) is None or len(w['D']) < 2: continue
        for e, i, j in ((0, 0, 1), (1, -1, -2)):
            d = w['D'][-1 if e else 1] - w['D'][-2 if e else 0]
            dends.setdefault((round(float(w['D'][i][0]), 1), round(float(w['D'][i][1]), 1)), []).append((wi, e, d / max(np.hypot(*d), 1e-6)))
    def joint_dir(wi, e, a):
        D = ways[wi]['D']; k = (round(float(D[-1 if e else 0][0]), 1), round(float(D[-1 if e else 0][1]), 1))
        others = [o for o in dends.get(k, []) if o[0] != wi]
        if len(others) != 1: return a
        b = others[0][2] if others[0][1] != e else -others[0][2]        # head-to-head or tail-to-tail: the other runs backwards
        if a @ b < 0.5: return a
        c = a + b; return c / np.hypot(*c)
    for wi, w in enumerate(ways):
        st = states(w)
        if st is None: continue
        D, y, n = w['D'], w['y'], len(w['D']); wf = w['wf']; clear, roof = w['tp']
        T_ = np.zeros_like(D)
        for i in range(n):
            a, b = D[max(0, i - 1)], D[min(n - 1, i + 1)]; d = b - a; T_[i] = d / max(np.hypot(*d), 1e-6)
        if n >= 2: T_[0] = joint_dir(wi, 0, T_[0]); T_[-1] = joint_dir(wi, 1, T_[-1])
        NL = np.stack([-T_[:, 1], T_[:, 0]], 1)                      # right of travel (tile builder convention)
        gl = ground(D[:, 0] - NL[:, 0] * (wf + 1.0), D[:, 1] - NL[:, 1] * (wf + 1.0)) + 0.12
        gr = ground(D[:, 0] + NL[:, 0] * (wf + 1.0), D[:, 1] + NL[:, 1] * (wf + 1.0)) + 0.12
        dep = [k for k in range(n - 1) if st[k] or st[k + 1]]
        cur = None; i0 = None; prev = None
        def flush(k, a, b):
            global nrt
            if k not in out: return
            pts = []
            for i in range(a, b + 1):
                pts += [int(round((D[i][0] - k[0] * T) * 10)), int(round((D[i][1] - k[1] * T) * 10)), int(round(float(y[i]) * 100)),
                        int(round(float(gl[i]) * 100)), int(round(float(gr[i]) * 100)), int(st[i]), int(round(T_[i][0] * 1000)), int(round(T_[i][1] * 1000))]
            out[k].setdefault('rt', []).append([w['cls'], int(round(w['w'] * 5)), int(round(wf * 10)), int(round(clear * 100)), int(round(roof * 100)), a, pts, n]); nrt += 1
        for k in dep:
            tk = tkey((D[k][0] + D[k + 1][0]) / 2, (D[k][1] + D[k + 1][1]) / 2)
            if cur is not None and (tk != cur or k != prev + 1): flush(cur, i0, prev + 1); cur = None
            if cur is None: cur, i0 = tk, k
            prev = k
        if cur is not None: flush(cur, i0, prev + 1)
    for P in PORTALS:
        x, z = float(P['p'][0]), float(P['p'][1]); u = P['u']; wf = P['wf']; own = tkey(x, z)
        rect = box(-3.4, -(wf + 0.6), 3.4, wf + 0.6)
        r = shapely.affinity.translate(shapely.affinity.rotate(rect, float(np.arctan2(u[1], u[0])), origin=(0, 0), use_radians=True), x, z)
        bx0, bz0, bx1, bz1 = r.bounds
        for tx in range(int(np.floor(bx0 / T)), int(np.floor(bx1 / T)) + 1):
            for tz in range(int(np.floor(bz0 / T)), int(np.floor(bz1 / T)) + 1):
                k = (tx, tz)
                if k not in out: continue
                out[k].setdefault('rh', []).append([int(round((x - tx * T) * 10)), int(round((z - tz * T) * 10)), int(round(P['y'] * 100)), int(round((float(ground(x, z)) + 0.12) * 100)),
                                                   int(round(u[0] * 1000)), int(round(u[1] * 1000)), int(round(wf * 10)), int(round(P['tp'][0] * 100)), int(round(P['tp'][1] * 100)), 1 if k == own else 0])
    nslab = 0
    if not slab_u.is_empty:
        x0_, z0_, x1_, z1_ = slab_u.bounds
        for tx in range(int(np.floor(x0_ / T)), int(np.floor(x1_ / T)) + 1):
            for tz in range(int(np.floor(z0_ / T)), int(np.floor(z1_ / T)) + 1):
                k = (tx, tz)
                if k not in out: continue
                g = clip(slab_u, tx * T, tz * T, (tx + 1) * T, (tz + 1) * T)
                for p in (g.geoms if hasattr(g, 'geoms') else [g]):
                    if p.is_empty or p.geom_type != 'Polygon' or p.area < 0.3: continue
                    p = shapely.segmentize(p.simplify(0.05), 3.0)
                    rec = []
                    for ring in [p.exterior] + list(p.interiors):
                        c = np.asarray(ring.coords)[:-1]; yy = ground(c[:, 0], c[:, 1]) + 0.12; flat = []
                        for (xx, zz), hh in zip(c, yy): flat += [int(round((xx - tx * T) * 10)), int(round((zz - tz * T) * 10)), int(round(float(hh) * 100))]
                        rec.append(flat)
                    out[k].setdefault('rs', []).append(rec); nslab += 1
    # walkable strips on the slabs (the terrain under them is carved): 2.8 m wide, left out where they would cover a trench or
    # its walls (tested in pieces of about 1 m: a strip that only partly overlaps another cut, at a bend or a hairpin, keeps
    # the rest; one tested at its centre only lay over the deck of the other cut, a step above it)
    nrf = 0
    walls_u = shapely.prepared.prep(trench_u.buffer(WALLT)) if not trench_u.is_empty else None
    def strip_ok(p0, p1, nn):
        q = Polygon([p0 - nn * 1.4, p1 - nn * 1.4, p1 + nn * 1.4, p0 + nn * 1.4])
        return walls_u is None or not walls_u.intersects(q.buffer(-0.05))
    for run in OPEN_RUNS:
        E = np.asarray(run['ext'].coords); wf = run['wf']
        for i in range(len(E) - 1):
            a, b = E[i], E[i + 1]; d = b - a; L = float(np.hypot(*d))
            if L < 0.3: continue
            u = d / L; nn = np.array([-u[1], u[0]]); np_ = max(1, int(round(L)))
            for off in np.arange(-(wf + SLAB) + 1.4, wf + SLAB - 1.3, 2.8):
                pa, pb = a + nn * off, b + nn * off
                if strip_ok(pa, pb, nn): parts = [(0.0, 1.0)]
                else:
                    parts = []
                    for j in range(np_):
                        if not strip_ok(pa + (pb - pa) * j / np_, pa + (pb - pa) * (j + 1) / np_, nn): continue
                        if parts and parts[-1][1] == j / np_: parts[-1] = (parts[-1][0], (j + 1) / np_)
                        else: parts.append((j / np_, (j + 1) / np_))
                ga0, gb0 = float(ground(*pa)) + 0.12, float(ground(*pb)) + 0.12
                for f0, f1 in parts:
                    c = pa + (pb - pa) * (f0 + f1) / 2; Lp = L * (f1 - f0)
                    ga, gb = ga0 + (gb0 - ga0) * f0, ga0 + (gb0 - ga0) * f1; k = tkey(*c)
                    if k not in out or Lp < 0.3: continue
                    out[k].setdefault('rf', []).append([int(round((c[0] - k[0] * T) * 10)), int(round((c[1] - k[1] * T) * 10)), int(round(u[0] * 1000)), int(round(u[1] * 1000)),
                                                        int(round(Lp / 2 * 10)), 14, int(round((ga + gb) / 2 * 100)), int(round(u[0] * (gb - ga) / Lp * 1000)), int(round(u[1] * (gb - ga) / Lp * 1000))]); nrf += 1
    log('road tunnel records', nrt, 'portals', len(PORTALS), 'slab pieces', nslab, 'slab strips', nrf)
    pickle.dump({'trench': TRENCH, 'foot': FOOT, 'runs': [{k: v for k, v in r.items() if k != 'ext'} for r in OPEN_RUNS]}, open(os.path.join(BUILD, 'roadcuts.pkl'), 'wb'))
    pickle.dump(out, open(os.path.join(BUILD, 's3_roads_tiles.pkl'), 'wb'))
    pickle.dump(cover, open(os.path.join(BUILD, 'streets_cover.pkl'), 'wb'))
    pickle.dump({'ways': ways, 'rails': R['rails']}, open(os.path.join(BUILD, 'roads.pkl'), 'wb'))       # now with cross-sections
    npoly = {k: sum(len(v.get(k, [])) for v in out.values()) for k in ('sa', 'sb', 'sd', 'sk', 'sq', 'sw', 'sv')}
    log('polygons', npoly, 'centre-line pieces', nr, 'bridge pieces', nb, 'tiles with streets', len(cover))
