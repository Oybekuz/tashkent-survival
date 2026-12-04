"""Stage 7 — private houses: plots. OpenStreetMap's house footprints in Tashkent are mostly schematic (one square per
household), so each is treated as a plot seed: houses are grouped along the lane they stand on, the frontage is split
between neighbours, the depth runs back to the midline between lanes, and an archetype is chosen from the field research
(design/research/mahalla/NOTES.md §7.3). The kit's plot generator then builds a walled compound for every plot.
Usage: tools/.venv/bin/python -I tools/world/s7_plots.py   ->  world/build/plots.pkl

Pass 3 takes in the houses still without a yard: into the plot they stand under or beside (grown in whole cells), or into a
new shared plot for a small group of touching houses with its gate toward the nearest lane.
Last, every plot is sized in whole cells as the generator draws it and cut back (or moved, turned, dropped) until its walls
cross no street, path, water, drawn building or other plot and its gate side opens onto ground that leads to a street.

plots.pkl: { 'plots': [dict(x, z, y, ang, W, D, arch, seed, flags, verge, poly, bid, id, pass, grown?, cut?, turned?)], 'handled': set of building indices (classify.B) }
Tile record written by s8:  hp  [archetype index, x_dm, z_dm, y_cm, angle_mrad, W_dm, D_dm, seed, flags, verge_dm]
   angle = direction of the plot's +x axis; its front (+z) looks toward (-sin a, cos a), i.e. at the lane.
   flags: 1 neighbour on the left (-x), 2 neighbour on the right (+x), 4 neighbour behind, 8 lane too narrow for cars, 16/32 gas pipe colour (0 none, 1 yellow, 2 cream, 3 rust)
"""
import os, sys, pickle, math, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, Point
from shapely.strtree import STRtree
from collections import defaultdict, Counter
from common import ROOT, BUILD, T, TILES, LON0, LAT0, KX, KZ, BOUNDARY, log, ground, qsorted, qnearest
import classify as C

ARCH = ['O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'W1', 'W2', 'W3', 'W4', 'W5']
MAXD = {'old': 22.0, 'grid': 32.0, 'fringe': 46.0, 'rebuilt': 34.0}
FRONT = {'old': (7.0, 18.0), 'grid': (9.0, 22.0), 'fringe': (10.0, 24.0), 'rebuilt': (9.0, 24.0)}

def h01(*a): return int(hashlib.md5('|'.join(str(x) for x in a).encode()).hexdigest()[:8], 16) / 0xffffffff
def pick(r, table):
    tot = sum(w for _, w in table); r *= tot
    for k, w in table:
        r -= w
        if r <= 0: return k
    return table[-1][0]

# ---------------------------------------------------------------- lanes
R = pickle.load(open(os.path.join(BUILD, 'roads.pkl'), 'rb'))
VEH = (0, 1, 2, 3, 4, 5, 8, 11, 13); FOOT = (6, 7)
lanes = [w for w in R['ways'] if (w['cls'] in VEH or w['cls'] in FOOT) and not w['bridge'] and len(w['D']) >= 2]
lane_geom = np.array([LineString(w['D']) for w in lanes])
lane_len = shapely.length(lane_geom)
def side_half(w, side):
    q, v, k = w[side]; return w['w'] / 2 + (0.15 if w.get('kerb') else 0) + q + v + k
ltree = STRtree(lane_geom)
log('lanes', len(lanes))

# ---------------------------------------------------------------- houses
H = [(i, b) for i, b in enumerate(C.B) if b['s'] == C.S_HOUSE and 'lm' not in b]
polys = np.array([b['p'] for _, b in H]); cents = shapely.centroid(polys)
cx, cz = shapely.get_x(cents), shapely.get_y(cents)
area = shapely.area(polys)
log('houses', len(H))
# nearest lane; vehicle lanes are preferred over footpaths unless the path is much nearer
(qi, li), dist = qnearest(ltree, cents, max_distance=70.0, return_distance=True, all_matches=False)
near = np.full(len(H), -1); nd = np.full(len(H), 1e9)
near[qi] = li; nd[qi] = dist
veh_mask = np.array([w['cls'] in VEH for w in lanes])
vtree = STRtree(lane_geom[veh_mask]); vidx = np.where(veh_mask)[0]
(qi2, li2), dist2 = qnearest(vtree, cents, max_distance=70.0, return_distance=True, all_matches=False)
for q, l, d in zip(qi2, li2, dist2):
    if near[q] < 0 or not veh_mask[near[q]]:
        if d < nd[q] + 9.0: near[q] = vidx[l]; nd[q] = d
ok = near >= 0
log('houses with a lane within 70 m', int(ok.sum()))

s = np.zeros(len(H)); s[ok] = shapely.line_locate_point(lane_geom[near[ok]], cents[ok])
def at(lines, ss):
    p = shapely.line_interpolate_point(lines, ss); return shapely.get_x(p), shapely.get_y(p)
px, pz = np.zeros(len(H)), np.zeros(len(H)); tx, tz = np.zeros(len(H)), np.zeros(len(H))
px[ok], pz[ok] = at(lane_geom[near[ok]], s[ok])
ax, az = at(lane_geom[near[ok]], np.maximum(s[ok] - 1.0, 0)); bx, bz = at(lane_geom[near[ok]], np.minimum(s[ok] + 1.0, lane_len[near[ok]]))
tl = np.hypot(bx - ax, bz - az) + 1e-9; tx[ok], tz[ok] = (bx - ax) / tl, (bz - az) / tl
sgn = np.sign(tx * (cz - pz) - tz * (cx - px)); sgn[sgn == 0] = 1            # +1: house on the (x, z) "left" of the direction of travel
d_edge = np.zeros(len(H)); d_edge[ok] = shapely.distance(polys[ok], lane_geom[near[ok]])   # footprint edge to the centre line

# ---------------------------------------------------------------- mahalla type per tile
def tile_of(x, z): return (int(math.floor(x / T)), int(math.floor(z / T)))
tile_houses = defaultdict(list)
for i in range(len(H)): tile_houses[tile_of(cx[i], cz[i])].append(i)
bound = Polygon([(BOUNDARY[i], BOUNDARY[i + 1]) for i in range(0, len(BOUNDARY), 2)])
edge = bound.exterior
ENCLAVES = [(69.329, 41.343), (69.2557, 41.2979), (69.329, 41.344)]
def lonlat(x, z): return LON0 + x / KX, LAT0 - z / KZ
# gap from each house to its nearest neighbour: fringe plots are loose, grid and old-city plots touch
htree = STRtree(polys)
(gq, gn), gd = qnearest(htree, polys, return_distance=True, all_matches=False, exclusive=True, max_distance=40.0)
gap = np.full(len(H), 40.0); gap[gq] = gd
ttype = {}
for t, idx in tile_houses.items():
    x, z = (t[0] + 0.5) * T, (t[1] + 0.5) * T; lon, lat = lonlat(x, z)
    cover = float(area[idx].sum()) / (T * T)
    if 69.205 <= lon <= 69.255 and 41.305 <= lat <= 41.345 and cover > 0.14: ty = 'old'
    elif (len(idx) >= 6 and float(np.median(gap[idx])) > 4.0) or len(idx) < 6 or edge.distance(Point(x, z)) < 1600: ty = 'fringe'
    elif any(math.hypot((lon - a) * KX, (lat - b) * KZ) < 420 for a, b in ENCLAVES) or h01('rb', t[0] // 2, t[1] // 2) < 0.07: ty = 'rebuilt'
    else: ty = 'grid'
    ttype[t] = ty
log('tile types', dict(Counter(ttype.values())))

# ---------------------------------------------------------------- frontage along each lane side
groups = defaultdict(list)
for i in np.where(ok)[0]: groups[(int(near[i]), int(sgn[i]))].append(i)
cand = []                                    # plot candidates
dropped_rear = 0
for (li_, sg), idx in groups.items():
    w = lanes[li_]; L = float(lane_len[li_])
    idx.sort(key=lambda i: s[i])
    # second-row houses (another house between them and the lane at nearly the same place) belong to the front plot
    keep = []
    for i in idx:
        if keep and abs(s[i] - s[keep[-1]]) < 5.5:
            if d_edge[i] < d_edge[keep[-1]]: keep[-1] = i
            dropped_rear += 1
        else: keep.append(i)
    side = 'R' if sg > 0 else 'L'            # shapely-left (sgn > 0) is the driver's right on the map (z grows south)
    off0 = side_half(w, side)
    narrow = w['cls'] in FOOT or w['w'] < 3.2
    setback = float(np.median([d_edge[i] for i in keep])) - off0
    for k, i in enumerate(keep):
        ty = ttype[tile_of(cx[i], cz[i])]
        fmin, fmax = FRONT[ty]
        lo = (s[keep[k - 1]] + s[i]) / 2 if k > 0 else s[i] - fmax / 2
        hi = (s[i] + s[keep[k + 1]]) / 2 if k + 1 < len(keep) else s[i] + fmax / 2
        lo, hi = max(lo, s[i] - fmax / 2, 1.5), min(hi, s[i] + fmax / 2, L - 1.5)
        if hi - lo < 4.5: continue
        verge = 0.25 if (ty == 'old' or setback < 2.0) else min(4.0, max(0.25, setback - 1.2))
        cand.append({'h': i, 'lane': li_, 'sg': sg, 'lo': lo, 'hi': hi, 'off': off0 + verge, 'verge': verge, 'ty': ty, 'narrow': narrow,
                     'nl': k > 0 and abs(lo - (s[keep[k - 1]] + s[i]) / 2) < 0.3, 'nr': k + 1 < len(keep) and abs(hi - (s[i] + s[keep[k + 1]]) / 2) < 0.3})
log('plot candidates', len(cand), '| second-row houses merged', dropped_rear)

# geometry of each candidate front line
lg = lane_geom[[c['lane'] for c in cand]]; sm = np.array([(c['lo'] + c['hi']) / 2 for c in cand])
fx, fz = at(lg, sm); ax, az = at(lg, np.maximum(sm - 1.0, 0)); bx, bz = at(lg, np.minimum(sm + 1.0, lane_len[[c['lane'] for c in cand]]))
tl = np.hypot(bx - ax, bz - az) + 1e-9; ux, uz = (bx - ax) / tl, (bz - az) / tl
sg = np.array([c['sg'] for c in cand]); off = np.array([c['off'] for c in cand])
nx, nz = -uz * sg, ux * sg                   # inward normal (from the lane into the plot)
frx, frz = fx + nx * off, fz + nz * off      # centre of the plot line

# ---------------------------------------------------------------- depth: back to the midline between this lane and the next
maxd = np.array([MAXD[c['ty']] for c in cand]); depth = np.full(len(cand), 8.0); alive = np.ones(len(cand), bool)
for k in np.arange(6.0, 48.0, 2.0):
    m = alive & (k <= maxd)
    if not m.any(): break
    pts = shapely.points(frx[m] + nx[m] * k, frz[m] + nz[m] * k)
    (q, l), dd = qnearest(ltree, pts, return_distance=True, all_matches=False)
    dmin = np.full(m.sum(), 1e9); dmin[q] = dd
    crossed = dmin < (k + off[m]) - 2.0      # some other lane is now nearer than our own
    ids = np.where(m)[0]
    depth[ids[~crossed]] = k
    alive[ids[crossed]] = False
depth = np.maximum(8.0, depth - 0.6)

def rect(i, W=None, D=None):
    c = cand[i]; W = (c['hi'] - c['lo']) if W is None else W; D = depth[i] if D is None else D
    hx, hz = ux[i] * W / 2, uz[i] * W / 2
    return Polygon([(frx[i] - hx, frz[i] - hz), (frx[i] + hx, frz[i] + hz), (frx[i] + hx + nx[i] * D, frz[i] + hz + nz[i] * D), (frx[i] - hx + nx[i] * D, frz[i] - hz + nz[i] * D)])

# ---------------------------------------------------------------- obstacles: other buildings and street corridors
others = [b['p'] for b in C.B if b['s'] != C.S_HOUSE or 'lm' in b]
road_poly = [LineString(w['D']).buffer(max(side_half(w, 'R'), side_half(w, 'L')) + 0.1, cap_style='flat') for w in R['ways'] if w['cls'] in VEH and not w['bridge'] and len(w['D']) >= 2]
obst = np.array(others + road_poly); otree = STRtree(obst)
order = sorted(range(len(cand)), key=lambda i: (cand[i]['narrow'], lanes[cand[i]['lane']]['cls'] in (5, 11), d_edge[cand[i]['h']]))
acc_poly = {}; grid = defaultdict(list)       # accepted rectangles in a 32 m hash
def cells(p):
    x0, z0, x1, z1 = p.bounds
    for gx in range(int(x0 // 32), int(x1 // 32) + 1):
        for gz in range(int(z0 // 32), int(z1 // 32) + 1): yield (gx, gz)
plots = []; handled = set(); nshrunk = ndrop = 0
for i in order:
    c = cand[i]; W = c['hi'] - c['lo']; D = float(depth[i]); p = None
    for attempt in range(6):
        r = rect(i, W, D); bad = False
        for j in qsorted(otree, r, predicate='intersects'):
            if r.intersection(obst[j]).area > 0.03 * r.area: bad = True; break
        if not bad:
            seen = set()
            for cell in cells(r):
                for j in grid[cell]:
                    if j in seen: continue
                    seen.add(j)
                    if r.intersects(acc_poly[j]) and r.intersection(acc_poly[j]).area > 0.04 * r.area: bad = True; break
                if bad: break
        if not bad: p = r; break
        if attempt % 2 == 0: D *= 0.75
        else: W *= 0.82
        if D < 8 or W < 5: break
    if p is None: ndrop += 1; continue
    if attempt: nshrunk += 1
    acc_poly[i] = p
    for cell in cells(p): grid[cell].append(i)
    h = c['h']; b = H[h][1]; A = float(area[h]); V = len(b['p'].exterior.coords) - 1
    mrr = b['p'].minimum_rotated_rectangle; xs, ys = mrr.exterior.coords.xy
    e1, e2 = math.hypot(xs[1] - xs[0], ys[1] - ys[0]), math.hypot(xs[2] - xs[1], ys[2] - ys[1]); Rr = max(e1, e2) / max(0.1, min(e1, e2)); F = A / max(1.0, e1 * e2)
    d = float(d_edge[h]) - (c['off'] - c['verge'])       # footprint edge to the lane edge
    ty = c['ty']; rnd = h01(H[h][1]['id'], 'arch'); pa = W * D
    if ty == 'old':
        if pa < 130 or c['narrow'] and W < 9: arch = 'O5'
        elif A >= 200 and V == 4 and F > 0.9: arch = pick(rnd, [('O4', 60), ('O2', 40)])
        elif A >= 130 and V >= 6: arch = pick(rnd, [('O1', 35), ('O2', 45), ('O3', 20)])
        else: arch = pick(rnd, [('O1', 30), ('O2', 38), ('O3', 14), ('O4', 12), ('O6', 6)])
    elif ty == 'rebuilt':
        arch = 'W4' if W < 11 else pick(rnd, [('W1', 33), ('W2', 28), ('W3', 17), ('W5', 9), ('G1', 8), ('G2', 5)])
    else:
        if Rr >= 2.5 and min(e1, e2) <= 7: arch = 'G4' if W < 10 else pick(rnd, [('G6', 60), ('G4', 40)])
        elif W < 9.5: arch = 'G4'
        elif V >= 6 and A >= 180: arch = pick(rnd, [('G3', 50), ('G2', 50)])
        elif A >= 250 and V == 4 and F > 0.85: arch = pick(rnd, [('W1', 35), ('W2', 25), ('W3', 15), ('G3', 25)])
        elif ty == 'grid' and d > 6: arch = pick(rnd, [('G2', 70), ('W3', 10), ('G5', 20)])
        elif ty == 'grid': arch = pick(rnd, [('G1', 45), ('G2', 15), ('G5', 12), ('G8', 7), ('G4', 6), ('G7', 4), ('W5', 3), ('W1', 5), ('W2', 3)])
        else: arch = pick(rnd, [('G6', 20), ('G7', 22), ('G5', 16), ('G1', 14), ('G2', 10), ('W1', 5), ('W5', 4), ('G3', 5), ('G8', 4)])
        if arch == 'G3' and W < 16: arch = 'G2'
        if arch == 'W3' and W < 16: arch = 'W1'
        if arch == 'G6' and D < 30: arch = 'G1'
    # centre and orientation: local +x along the lane so that local +z (front) looks back at the lane
    ccx, ccz = frx[i] + nx[i] * D / 2, frz[i] + nz[i] * D / 2
    ang = math.atan2(nx[i], -nz[i])               # front normal (-sin a, cos a) = (-nx, -nz)
    gh = h01('gas', lanes[c['lane']]['id']); gas = 0 if ty == 'rebuilt' else (1 if gh < 0.58 else 2 if gh < 0.91 else 3)
    if ty != 'old' and (c['sg'] > 0) != (h01('gs', lanes[c['lane']]['id']) < 0.5): gas = 0     # grid lanes carry the pipe on one side only
    # which neighbour is on local -x / +x: local +x = (cos a, sin a)
    lx = math.cos(ang) * ux[i] + math.sin(ang) * uz[i]              # +1 if local +x runs with the lane direction
    nl, nr = (c['nl'], c['nr']) if lx > 0 else (c['nr'], c['nl'])
    flags = (1 if nl else 0) | (2 if nr else 0) | (4 if D >= depth[i] - 0.7 and depth[i] < MAXD[ty] - 1 else 0) | (8 if c['narrow'] else 0) | (gas << 4)
    plots.append({'x': ccx, 'z': ccz, 'y': float(ground(ccx, ccz)), 'ang': ang, 'W': W, 'D': D, 'arch': ARCH.index(arch), 'seed': int(h01(H[h][1]['id'], 'seed') * 2e9),
                  'flags': flags, 'verge': c['verge'], 'poly': p, 'bid': H[h][0], 'ty': ty, 'pass': 1})
    handled.add(H[h][0])
# every house whose centre lies inside an accepted plot is part of that compound
ptree = STRtree([p['poly'] for p in plots])
qi, pj = qsorted(ptree, cents, predicate='within')
for q in qi: handled.add(H[q][0])
npass1 = len(plots)

# ---------------------------------------------------------------- pass 2: mahalla areas -> every remaining house gets a walled yard
# Mahalla detection from the map itself: on a 16 m grid, the share of building footprint within 60 m that belongs to small
# low-rise houses. Where houses dominate (and some are present) it is a mahalla; closing fills lanes and yards between them.
from scipy import ndimage
G16 = 16.0
allb = [(b['p'], b['s'] == C.S_HOUSE and 'lm' not in b) for b in C.B]
bc = shapely.centroid(np.array([p for p, _ in allb])); bxs, bzs = shapely.get_x(bc), shapely.get_y(bc)
ba = shapely.area(np.array([p for p, _ in allb])); bh = np.array([h for _, h in allb])
gx0, gz0 = math.floor(bxs.min() / G16) - 4, math.floor(bzs.min() / G16) - 4
gnx, gnz = int(bxs.max() // G16) - gx0 + 5, int(bzs.max() // G16) - gz0 + 5
ia = ((bxs // G16) - gx0).astype(int); ja = ((bzs // G16) - gz0).astype(int)
house_a = np.zeros((gnz, gnx)); all_a = np.zeros((gnz, gnx)); house_n = np.zeros((gnz, gnx))
np.add.at(house_a, (ja[bh], ia[bh]), ba[bh]); np.add.at(all_a, (ja, ia), ba); np.add.at(house_n, (ja[bh], ia[bh]), 1)
k = 7; ker = np.ones((k, k))
ha = ndimage.convolve(house_a, ker, mode='constant'); aa = ndimage.convolve(all_a, ker, mode='constant'); hn = ndimage.convolve(house_n, ker, mode='constant')
mah = (aa > 0) & (ha >= 0.7 * aa) & (hn >= 6)
mah = ndimage.binary_closing(mah, np.ones((3, 3)), iterations=2)
log('mahalla area km2', round(float(mah.sum()) * G16 * G16 / 1e6, 1))
def in_mahalla(x, z):
    i, j = int(x // G16) - gx0, int(z // G16) - gz0
    return 0 <= i < gnx and 0 <= j < gnz and bool(mah[j, i])

all_lanes_tree = ltree
left = [h for h in range(len(H)) if H[h][0] not in handled and in_mahalla(cx[h], cz[h])]
log('pass 2: houses in mahallas without a plot', len(left))
n2 = 0; n2drop = 0
house_tree = STRtree(polys)
for h in left:
    b = H[h][1]; poly = b['p']
    # facing: nearest lane within 150 m, else the footprint's long side
    li_, dl = qnearest(all_lanes_tree, cents[h], max_distance=150.0, return_distance=True, all_matches=False)
    if len(li_):
        L = lane_geom[int(li_[0])]; ss = L.project(cents[h]); p0 = L.interpolate(ss)
        ddx, ddz = cx[h] - p0.x, cz[h] - p0.y; dl_ = math.hypot(ddx, ddz) or 1.0
        nxi, nzi = ddx / dl_, ddz / dl_                       # from lane toward house = inward normal
    else:
        mrr = poly.minimum_rotated_rectangle; xs, ys = mrr.exterior.coords.xy
        e1 = (xs[1] - xs[0], ys[1] - ys[0]); e2 = (xs[2] - xs[1], ys[2] - ys[1])
        ln = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; ll = math.hypot(*ln) or 1.0
        nxi, nzi = -ln[1] / ll, ln[0] / ll
    uxi, uzi = nzi, -nxi                                       # along the frontage
    # house extent in that frame
    hx, hz = np.asarray(poly.exterior.coords).T
    a_ = (hx - cx[h]) * uxi + (hz - cz[h]) * uzi; d_ = (hx - cx[h]) * nxi + (hz - cz[h]) * nzi
    ty = ttype.get(tile_of(cx[h], cz[h]), 'grid'); fmin, fmax = FRONT[ty]
    W = min(fmax, max(fmin, float(a_.max() - a_.min()) + 3.0)); front = float(d_.min()) - 2.0
    D = min(MAXD[ty], max(10.5, float(d_.max() - d_.min()) + 2.0 + (6.0 if ty == 'old' else 9.0)))
    mid = (float(a_.max()) + float(a_.min())) / 2
    p = None
    for attempt in range(8):
        ox, oz = cx[h] + uxi * mid + nxi * front, cz[h] + uzi * mid + nzi * front
        r = Polygon([(ox - uxi * W / 2, oz - uzi * W / 2), (ox + uxi * W / 2, oz + uzi * W / 2),
                     (ox + uxi * W / 2 + nxi * D, oz + uzi * W / 2 + nzi * D), (ox - uxi * W / 2 + nxi * D, oz - uzi * W / 2 + nzi * D)])
        bad = False
        for j in qsorted(otree, r, predicate='intersects'):
            if r.intersection(obst[j]).area > 0.03 * r.area: bad = True; break
        if not bad:
            for j in qsorted(house_tree, r, predicate='intersects'):        # other houses that keep their own plot
                if j != h and H[j][0] not in handled and r.intersection(polys[j]).area > 0.25 * float(area[j]): bad = True; break
        if not bad:
            seen = set()
            for cell in cells(r):
                for j in grid[cell]:
                    if j in seen: continue
                    seen.add(j)
                    if r.intersects(acc_poly[j]) and r.intersection(acc_poly[j]).area > 0.04 * r.area: bad = True; break
                if bad: break
        if not bad: p = r; break
        if attempt % 2 == 0: D *= 0.85
        else: W *= 0.88
        if D < 9 or W < 6: break
    if p is None: n2drop += 1; continue
    key = ('p2', h); acc_poly[key] = p
    for cell in cells(p): grid[cell].append(key)
    rnd = h01(H[h][1]['id'], 'arch')
    if ty == 'old': arch = pick(rnd, [('O1', 30), ('O2', 38), ('O3', 14), ('O4', 12), ('O6', 6)]) if W * D >= 130 else 'O5'
    elif ty == 'rebuilt': arch = 'W4' if W < 11 else pick(rnd, [('W1', 40), ('W2', 25), ('W5', 10), ('G1', 15), ('G2', 10)])
    else:
        arch = 'G4' if W < 9.5 else pick(rnd, [('G1', 40), ('G2', 20), ('G5', 14), ('G7', 10), ('G8', 6), ('W1', 6), ('W5', 4)])
        if arch == 'G6' and D < 30: arch = 'G1'
    ccx, ccz = ox + nxi * D / 2, oz + nzi * D / 2
    ang = math.atan2(nxi, -nzi)
    gh = h01('gas2', H[h][1]['id']); gas = 0 if ty == 'rebuilt' else (1 if gh < 0.58 else 2 if gh < 0.91 else 3)
    plots.append({'x': ccx, 'z': ccz, 'y': float(ground(ccx, ccz)), 'ang': ang, 'W': W, 'D': D, 'arch': ARCH.index(arch),
                  'seed': int(h01(H[h][1]['id'], 'seed') * 2e9), 'flags': gas << 4, 'verge': 0.25, 'poly': p, 'bid': H[h][0], 'ty': ty, 'pass': 2})
    handled.add(H[h][0]); n2 += 1
# neighbour flags for pass-2 plots: a side counts as shared when another plot touches it
ptree2 = STRtree([p['poly'] for p in plots])
for pi in range(npass1, len(plots)):
    P = plots[pi]; a = P['ang']; ux_, uz_ = math.cos(a), math.sin(a); fx_, fz_ = -math.sin(a), math.cos(a)
    fl = P['flags']
    for bit, (dx, dz) in ((1, (-ux_, -uz_)), (2, (ux_, uz_)), (4, (-fx_, -fz_))):
        ext = P['W'] / 2 if bit in (1, 2) else P['D'] / 2
        probe = Point(P['x'] + dx * (ext + 0.8), P['z'] + dz * (ext + 0.8))
        if any(j != pi for j in qsorted(ptree2, probe, predicate='within')): fl |= bit
    P['flags'] = fl
# ---------------------------------------------------------------- close slivers between neighbouring yards
# A gap under GAPMAX between two plots is a dead-end slot nobody uses (and a trap for the player): the plot grows sideways or
# backwards to meet its neighbour, and that side becomes a shared party wall.
def rect_of(P):
    a = P['ang']; ux_, uz_ = math.cos(a), math.sin(a); fx_, fz_ = -math.sin(a), math.cos(a); hw, hd = P['W'] / 2, P['D'] / 2
    return Polygon([(P['x'] + ux_ * sx * hw + fx_ * sz * hd, P['z'] + uz_ * sx * hw + fz_ * sz * hd) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
GAPMAX = 1.4
grown = 0
for it in range(2):
    ptree3 = STRtree([p['poly'] for p in plots]); others_poly = [p['poly'] for p in plots]
    for pi, P in enumerate(plots):
        a = P['ang']; ux_, uz_ = math.cos(a), math.sin(a); fx_, fz_ = -math.sin(a), math.cos(a)
        for bit, (dx, dz), side in ((1, (-ux_, -uz_), 'W'), (2, (ux_, uz_), 'W'), (4, (-fx_, -fz_), 'D')):
            if P['flags'] & bit: continue
            ext = P['W'] / 2 if side == 'W' else P['D'] / 2; span = P['D'] / 2 if side == 'W' else P['W'] / 2
            tx_, tz_ = (fx_, fz_) if side == 'W' else (ux_, uz_)
            cx0, cz0 = P['x'] + dx * ext, P['z'] + dz * ext                       # middle of this side
            strip = Polygon([(cx0 + tx_ * span * 0.8, cz0 + tz_ * span * 0.8), (cx0 - tx_ * span * 0.8, cz0 - tz_ * span * 0.8),
                             (cx0 - tx_ * span * 0.8 + dx * GAPMAX, cz0 - tz_ * span * 0.8 + dz * GAPMAX), (cx0 + tx_ * span * 0.8 + dx * GAPMAX, cz0 + tz_ * span * 0.8 + dz * GAPMAX)])
            best = None
            for j in qsorted(ptree3, strip, predicate='intersects'):
                if j == pi: continue
                seg = LineString([(cx0 + tx_ * span * 0.8, cz0 + tz_ * span * 0.8), (cx0 - tx_ * span * 0.8, cz0 - tz_ * span * 0.8)])
                d = seg.distance(others_poly[j])
                if 0.05 < d < GAPMAX and (best is None or d < best): best = d
            if best is None: continue
            # obstacles (buildings that are not houses, streets) must not be crossed by the grown plot
            grow = best + 0.02; Q = dict(P); Q[side] = P[side] + grow; Q['x'] = P['x'] + dx * grow / 2; Q['z'] = P['z'] + dz * grow / 2
            r = rect_of(Q)
            if any(r.intersection(obst[k]).area > 0.03 * r.area for k in qsorted(otree, r, predicate='intersects')): continue
            if any(H[k][0] not in handled and r.intersection(polys[k]).area > 0.5 for k in qsorted(house_tree, r, predicate='intersects')): continue
            P.update({'W': Q['W'], 'D': Q['D'], 'x': Q['x'], 'z': Q['z'], 'poly': r, 'flags': P['flags'] | bit}); others_poly[pi] = r; grown += 1
            P['y'] = float(ground(P['x'], P['z']))
log('slivers closed', grown)
ptree = STRtree([p['poly'] for p in plots])
qi, pj = qsorted(ptree, cents, predicate='within')
for q in qi: handled.add(H[q][0])
# ---------------------------------------------------------------- pass 3: houses still without a yard
# Very tight clusters (mostly the old city) where no own yard fits. In order: a house mostly under a drawn plot belongs to it; a
# house beside a plot is taken in by growing that plot sideways or backwards (one compound with several houses, like an old-city
# courtyard); a small group of touching houses gets one shared plot with its gate toward the nearest lane. These plots are sized
# in whole 1.5 m cells, so the walls stand where they were checked. Houses that fit none of these stay open.
CELLM = 1.5
TOL = 0.3                      # m2 of overlap with a building, street, water or another plot that still counts as clear
TAKE = 0.4                     # share of a house's footprint inside a plot that makes it part of that compound
def ncell(v, lo, hi): return min(hi, max(lo, int(math.floor(v / CELLM + 0.5))))
def drawn(P):
    """The rectangle the plot generator really draws: whole cells, clamped to its limits, centred on the plot."""
    Q = dict(P); Q['W'] = ncell(P['W'], 4, 17) * CELLM; Q['D'] = ncell(P['D'], 7, 33) * CELLM
    return rect_of(Q)
def frame_rect(ox, oz, ux_, uz_, nx_, nz_, a0, a1, d0, d1):
    """Rectangle a0..a1 along u, d0..d1 along n from the origin."""
    return Polygon([(ox + ux_ * a + nx_ * d, oz + uz_ * a + nz_ * d) for a, d in ((a0, d0), (a1, d0), (a1, d1), (a0, d1))])
def cell_mask(poly):
    """A building as stage 8 draws it: the 1.5 m cells of its oriented box whose centres lie within 0.35 m of the footprint."""
    mrr = poly.minimum_rotated_rectangle; xs, ys = mrr.exterior.coords.xy
    e1 = (xs[1] - xs[0], ys[1] - ys[0]); e2 = (xs[2] - xs[1], ys[2] - ys[1]); l1, l2 = math.hypot(*e1), math.hypot(*e2)
    bx, bz = (xs[0] + xs[2]) / 2, (ys[0] + ys[2]) / 2
    L_, D_, a = (l1, l2, math.atan2(e1[1], e1[0])) if l1 >= l2 else (l2, l1, math.atan2(e2[1], e2[0]))
    gx, gz = max(1, int(round(L_ / CELLM))), max(1, int(round(D_ / CELLM)))
    if gx * gz > 40000: gx, gz = min(gx, 200), min(gz, 200)
    ca, sa = math.cos(a), math.sin(a)
    ii, jj = np.meshgrid(np.arange(gx), np.arange(gz))
    lx = (ii + 0.5) * CELLM - gx * CELLM / 2; lz = (jj + 0.5) * CELLM - gz * CELLM / 2
    inside = shapely.contains_xy(poly.buffer(0.35), (bx + lx * ca - lz * sa).ravel(), (bz + lx * sa + lz * ca).ravel())
    if not inside.any(): inside[(gz // 2) * gx + gx // 2] = True
    inside = inside.reshape(gz, gx); rects = []
    for j in range(gz):                                    # one rectangle per run of cells in a row
        i = 0
        while i < gx:
            if not inside[j, i]: i += 1; continue
            i0 = i
            while i < gx and inside[j, i]: i += 1
            x0_, x1_, z0_, z1_ = i0 * CELLM - gx * CELLM / 2, i * CELLM - gx * CELLM / 2, j * CELLM - gz * CELLM / 2, (j + 1) * CELLM - gz * CELLM / 2
            rects.append(Polygon([(bx + p * ca - q * sa, bz + p * sa + q * ca) for p, q in ((x0_, z0_), (x1_, z0_), (x1_, z1_), (x0_, z1_))]))
    return shapely.union_all(rects).buffer(0.01)
_fp = {}
def drawn_fp(kind, j):
    if (kind, j) not in _fp: _fp[(kind, j)] = cell_mask(others[j] if kind == 'b' else polys[j])
    return _fp[(kind, j)]
others_tree = STRtree(others)
# streets as stage 3b draws them (round ends, footpaths and steps too), and water
street3 = [LineString(w['D']).buffer((w['w'] / 2 + 0.2) if w['cls'] in (6, 7, 12) else max(side_half(w, 'R'), side_half(w, 'L')) + 0.1, quad_segs=4)
           for w in R['ways'] if (w['cls'] in VEH or w['cls'] in (6, 7, 12)) and not w['bridge'] and len(w['D']) >= 2]
WATER3 = [r['g'] for r in pickle.load(open(os.path.join(BUILD, 'water.pkl'), 'rb'))['water'] if r.get('kind') in ('flow', 'lake', 'pond', 'basin')]
hard = np.array(street3 + WATER3); hard_tree = STRtree(hard)                # walls never cross these
water_tree = STRtree(WATER3) if WATER3 else None
GROW = 1.2                     # a drawn building reaches at most this far past its map footprint
DR = [drawn(P) for P in plots]
pgrid = defaultdict(list)
for k_, r_ in enumerate(DR):
    for cell in cells(r_): pgrid[cell].append(k_)
def plots_near(g, skip=-1):
    out = set()
    for cell in cells(g): out.update(pgrid[cell])
    out.discard(skip); return sorted(out)
def is_open(h): return H[h][0] not in handled
def clear(full, part=None, own=-1):
    """None if the plot `full` (only its new `part`, when growing) crosses a street, path, water, a building or another plot;
    else the open houses it takes in."""
    part = full if part is None else part
    for j in qsorted(hard_tree, part, predicate='intersects'):
        if part.intersection(hard[j]).area > TOL: return None
    for j in plots_near(part, own):
        if part.intersects(DR[j]) and part.intersection(DR[j]).area > TOL: return None
    pb = part.buffer(GROW)
    for j in qsorted(others_tree, pb, predicate='intersects'):
        if part.intersection(drawn_fp('b', int(j))).area > TOL: return None
    take = []
    for j in qsorted(house_tree, full.buffer(GROW), predicate='intersects'):
        j = int(j)
        if not is_open(j): continue
        if full.intersection(polys[j]).area >= TAKE * area[j]: take.append(j)
        elif part.intersects(polys[j].buffer(GROW)) and part.intersection(drawn_fp('h', j)).area > TOL: return None
    return take
def blocked(g, take):
    """Area of g covered by buildings (as drawn), water, plots and open houses (other than the ones being taken in)."""
    gb = g.buffer(GROW)
    s_ = sum(g.intersection(drawn_fp('b', int(j))).area for j in qsorted(others_tree, gb, predicate='intersects'))
    if water_tree is not None: s_ += sum(g.intersection(WATER3[j]).area for j in qsorted(water_tree, g, predicate='intersects'))
    s_ += sum(g.intersection(DR[j]).area for j in plots_near(g) if g.intersects(DR[j]))
    s_ += sum(g.intersection(drawn_fp('h', int(j))).area for j in qsorted(house_tree, gb, predicate='intersects') if is_open(int(j)) and int(j) not in take)
    return s_
def add_plot_cells(k_):
    for cell in cells(DR[k_]): pgrid[cell].append(k_)

near_plot = np.zeros(len(H), bool)
for h in range(len(H)):
    if is_open(h):
        g = polys[h].buffer(6.0)
        near_plot[h] = any(g.intersects(DR[j]) for j in plots_near(g))
elig = [h for h in range(len(H)) if is_open(h) and (in_mahalla(cx[h], cz[h]) or near_plot[h])]
log('pass 3: open houses', sum(1 for h in range(len(H)) if is_open(h)), '| in mahallas or beside a plot', len(elig))

# 3a: mostly under a drawn plot already -> part of it
n3a = 0
for h in elig:
    if not is_open(h): continue
    for j in plots_near(polys[h]):
        if DR[j].intersects(polys[h]) and DR[j].intersection(polys[h]).area >= 0.3 * area[h]:
            handled.add(H[h][0]); n3a += 1; break
# 3b: grow a neighbouring plot over the house (sideways or backwards; the front with its gate stays on the lane)
n3b = n3b_h = 0
for h in elig:
    if not is_open(h): continue
    hp_ = np.asarray(polys[h].exterior.coords)
    best = None
    for j in plots_near(polys[h].buffer(2.5)):
        if DR[j].distance(polys[h]) > 2.5: continue
        P = plots[j]; a = P['ang']; u = (math.cos(a), math.sin(a)); fdir = (-math.sin(a), math.cos(a))
        cw, cd = ncell(P['W'], 4, 17), ncell(P['D'], 7, 33)
        pu = (hp_[:, 0] - P['x']) * u[0] + (hp_[:, 1] - P['z']) * u[1]
        pf = (hp_[:, 0] - P['x']) * fdir[0] + (hp_[:, 1] - P['z']) * fdir[1]
        for side, need in (('-x', -pu.min() - cw * CELLM / 2), ('+x', pu.max() - cw * CELLM / 2), ('rear', -pf.min() - cd * CELLM / 2)):
            if need <= 0.2: continue
            g = int(math.ceil((need - 0.2) / CELLM))
            if g > 6: continue
            nw, nd = (cw + g, cd) if side != 'rear' else (cw, cd + g)
            if nw > 17 or nd > 33: continue
            dx, dz = {'-x': (-u[0], -u[1]), '+x': u, 'rear': (-fdir[0], -fdir[1])}[side]
            Q = dict(P); Q['W'], Q['D'] = nw * CELLM, nd * CELLM; Q['x'] = P['x'] + dx * g * CELLM / 2; Q['z'] = P['z'] + dz * g * CELLM / 2
            full = rect_of(Q)
            if full.intersection(polys[h]).area < 0.5 * area[h]: continue
            part = full.difference(DR[j])
            if best is not None and part.area >= best[0]: continue
            take = clear(full, part, own=j)
            if take is None or h not in take: continue
            if side != 'rear':                       # the front grows too: the gate may end up there
                e0, e1 = (-nw * CELLM / 2, (g - nw / 2) * CELLM) if side == '-x' else ((nw / 2 - g) * CELLM, nw * CELLM / 2)
                fs = frame_rect(Q['x'], Q['z'], u[0], u[1], fdir[0], fdir[1], e0, e1, nd * CELLM / 2, nd * CELLM / 2 + 2.0)
                if blocked(fs, take) > 0.3 * fs.area: continue
            best = (part.area, j, Q, full, take)
    if best is None: continue
    _, j, Q, full, take = best
    P = plots[j]
    P.update({'W': Q['W'], 'D': Q['D'], 'x': Q['x'], 'z': Q['z'], 'poly': full, 'grown': 1})
    P['y'] = float(ground(P['x'], P['z']))
    DR[j] = full; add_plot_cells(j)
    for t_ in take: handled.add(H[t_][0])
    n3b += 1; n3b_h += len(take)
log('pass 3: houses under a plot', n3a, '| plots grown', n3b, 'taking in', n3b_h, 'houses')

# 3c: a new shared plot for a group of touching open houses (or for one house), its front toward the nearest lane
left3 = [h for h in elig if is_open(h)]
lidx = {h: k_ for k_, h in enumerate(left3)}
par = list(range(len(left3)))
def find(a_):
    while par[a_] != a_: par[a_] = par[par[a_]]; a_ = par[a_]
    return a_
if left3:
    t3 = STRtree(polys[left3])
    for k_, h in enumerate(left3):
        for m in qsorted(t3, polys[h].buffer(1.5), predicate='intersects'):
            m = int(m)
            if m != k_: ra, rb = find(k_), find(m); par[max(ra, rb)] = min(ra, rb)
clusters = defaultdict(list)
for k_, h in enumerate(left3): clusters[find(k_)].append(h)
def try_unit(unit):
    """A plot for these houses: the first clear rectangle (in order of preference) that takes in the biggest of them and has a
    gate side that is open toward a lane."""
    U = shapely.union_all(polys[unit]); c_ = U.centroid
    seed = max(unit, key=lambda q: (area[q], -q))
    li_, _ = qnearest(ltree, c_, max_distance=80.0, return_distance=True, all_matches=False)
    if not len(li_): return None
    w = lanes[int(li_[0])]; L = lane_geom[int(li_[0])]; p0 = L.interpolate(L.project(c_))
    ddx, ddz = c_.x - p0.x, c_.y - p0.y; dl_ = math.hypot(ddx, ddz)
    if dl_ < 0.5: return None
    nx0, nz0 = ddx / dl_, ddz / dl_
    half = (w['w'] / 2 + 0.2) if w['cls'] in FOOT else max(side_half(w, 'R'), side_half(w, 'L')) + 0.1
    frames = [(p0.x, p0.y, nx0, nz0, half)]
    mrr = U.minimum_rotated_rectangle
    if mrr.geom_type == 'Polygon':
        xs, ys = mrr.exterior.coords.xy
        best_ax = None
        for e in ((xs[1] - xs[0], ys[1] - ys[0]), (xs[2] - xs[1], ys[2] - ys[1])):
            el = math.hypot(*e) or 1.0; n_ = (-e[1] / el, e[0] / el)
            dot = n_[0] * nx0 + n_[1] * nz0
            if dot < 0: n_, dot = (-n_[0], -n_[1]), -dot
            if best_ax is None or dot > best_ax[0]: best_ax = (dot, n_)
        if best_ax[0] < 0.996: frames.append((c_.x, c_.y, best_ax[1][0], best_ax[1][1], None))
    pts = np.concatenate([np.asarray(polys[q].exterior.coords) for q in unit])
    for ox, oz, nx_, nz_, hf in frames:
        ux_, uz_ = nz_, -nx_
        a_ = (pts[:, 0] - ox) * ux_ + (pts[:, 1] - oz) * uz_; d_ = (pts[:, 0] - ox) * nx_ + (pts[:, 1] - oz) * nz_
        amin, amax, dmin, dmax = float(a_.min()), float(a_.max()), float(d_.min()), float(d_.max())
        if amax - amin > 17 * CELLM + 3: continue
        base = ncell(amax - amin + 1.0, 4, 17)
        fronts = [dmin - 0.3, dmin - 1.5, dmin + 1.5]
        if hf is not None: fronts = [max(hf, f_) for f_ in fronts] + [hf]
        fronts = sorted(set(round(f_, 2) for f_ in fronts), key=lambda f_: abs(f_ - (dmin - 0.3)))
        for f_ in fronts:
            dd = dmax - f_
            for nd in sorted(set(min(33, max(7, ncell(dd + e_, 7, 33))) for e_ in (4.5, 1.5, 0.0, -3.0)), key=lambda v: -v):
                for nw in sorted(set(min(17, max(4, base + e_)) for e_ in (0, -1, 1, -2)), key=lambda v: abs(v - base)):
                    for sh in (0.0, -1.5, 1.5):
                        mid = (amax + amin) / 2 + sh; W_, D_ = nw * CELLM, nd * CELLM
                        r_ = frame_rect(ox, oz, ux_, uz_, nx_, nz_, mid - W_ / 2, mid + W_ / 2, f_, f_ + D_)
                        if r_.intersection(polys[seed]).area < TAKE * area[seed]: continue
                        take = clear(r_)
                        if take is None or seed not in take: continue
                        # the gate side: open ground in front, and a straight way from there to the lane
                        fs = frame_rect(ox, oz, ux_, uz_, nx_, nz_, mid - W_ / 2, mid + W_ / 2, f_ - 2.0, f_)
                        if blocked(fs, take) > 0.1 * fs.area: continue
                        fm = Point(ox + ux_ * mid + nx_ * (f_ - 0.3), oz + uz_ * mid + nz_ * (f_ - 0.3))
                        lj, ld = qnearest(ltree, fm, max_distance=40.0, return_distance=True, all_matches=False)
                        if not len(lj): continue
                        q_ = lane_geom[int(lj[0])].interpolate(lane_geom[int(lj[0])].project(fm))
                        if ld[0] > 0.3:
                            way = LineString([(fm.x, fm.y), (q_.x, q_.y)])
                            wb = way.buffer(0.6, cap_style='flat')
                            if blocked(wb, take) > 0.05 * wb.area + 0.1: continue
                        return (r_, take, seed, w, ox + ux_ * mid + nx_ * f_, oz + uz_ * mid + nz_ * f_, nx_, nz_, W_, D_)
    return None
n3c = n3c_h = 0
for root in sorted(clusters, key=lambda r_: clusters[r_][0]):
    unit = clusters[root]
    tries = ([unit] if len(unit) > 1 else []) + [[h] for h in unit]
    for un in tries:
        un = [h for h in un if is_open(h)]
        if not un or (len(un) > 1 and len(un) < len(unit)): continue
        res = try_unit(un)
        if res is None: continue
        r_, take, seed, w, ox, oz, nxi, nzi, W, D = res
        ty = ttype.get(tile_of(cx[seed], cz[seed]), 'grid'); rnd = h01(H[seed][1]['id'], 'arch')
        if ty == 'old': arch = pick(rnd, [('O1', 30), ('O2', 38), ('O3', 14), ('O4', 12), ('O6', 6)]) if W * D >= 130 else 'O5'
        elif ty == 'rebuilt': arch = 'W4' if W < 11 else pick(rnd, [('W1', 40), ('W2', 25), ('W5', 10), ('G1', 15), ('G2', 10)])
        else: arch = 'G4' if W < 9.5 else pick(rnd, [('G1', 40), ('G2', 20), ('G5', 14), ('G7', 10), ('G8', 6), ('W1', 6), ('W5', 4)])
        ccx, ccz = ox + nxi * D / 2, oz + nzi * D / 2
        gh = h01('gas2', H[seed][1]['id']); gas = 0 if ty == 'rebuilt' else (1 if gh < 0.58 else 2 if gh < 0.91 else 3)
        narrow = w['cls'] in FOOT or w['w'] < 3.2
        plots.append({'x': ccx, 'z': ccz, 'y': float(ground(ccx, ccz)), 'ang': math.atan2(nxi, -nzi), 'W': W, 'D': D, 'arch': ARCH.index(arch),
                      'seed': int(h01(H[seed][1]['id'], 'seed') * 2e9), 'flags': (8 if narrow else 0) | (gas << 4), 'verge': 0.25, 'poly': r_,
                      'bid': H[seed][0], 'ty': ty, 'pass': 3})
        DR.append(r_); add_plot_cells(len(plots) - 1)
        for t_ in take: handled.add(H[t_][0])
        n3c += 1; n3c_h += len(take)
log('pass 3: new shared plots', n3c, 'taking in', n3c_h, 'houses | still open', sum(1 for h in range(len(H)) if is_open(h)),
    '(in mahallas or beside a plot', sum(1 for h in elig if is_open(h)), ')')
# neighbour flags for pass-3 plots and grown ones: a side counts as shared when another plot touches it
# ---------------------------------------------------------------- clean-up: every plot as it is drawn
# The plot generator draws whole 1.5 m cells centred on the plot. Every plot (all passes, in list order) is sized to that, then
# cut back a whole cell at a time on the side where its wall would run through a street, path, water, a building, a house that
# is still drawn or an earlier plot. A plot that cannot be cleaned that way is dropped (its houses are drawn again, without a
# yard). Then the gate: the plot's front must open onto ground that leads to a street; otherwise another side becomes the
# front, or the plot is dropped. Ids stay: a plot keeps its house's id, dropped plots simply leave the list.
from PIL import Image, ImageDraw
NP = len(plots)
for P in plots:
    P['W'] = ncell(P['W'], 4, 17) * CELLM; P['D'] = ncell(P['D'], 7, 33) * CELLM
DR = [rect_of(P) for P in plots]
pgrid = defaultdict(list)
for k_, r_ in enumerate(DR):
    for cell in cells(r_): pgrid[cell].append(k_)
alive = [True] * NP
hidx = {H[h][0]: h for h in range(len(H))}
bid_of = {}
for k_, P in enumerate(plots): bid_of.setdefault(hidx.get(P['bid'], -1), k_)
street_tree = STRtree(street3)
_er = {}
def eroded(kind, j):
    if (kind, j) not in _er: _er[(kind, j)] = (hard[j] if kind == 's' else drawn_fp(kind, j)).buffer(-0.15, quad_segs=2)
    return _er[(kind, j)]
def deep(rect, line, g, ge):
    """The part of g inside the plot when the wall runs through g (over 0.15 m inside it) or g reaches well into the yard."""
    if not rect.intersects(g): return None
    piece = rect.intersection(g)
    if piece.area < 0.02: return None
    if (not ge.is_empty and line.intersection(ge).length > 0.3) or piece.buffer(-0.15, quad_segs=2).area > 0.05: return piece
    return None
def held(j, k=-1, rect=None):
    """House j is not drawn: it is an alive plot's own house, or its centre or TAKE of it lies in one."""
    o = bid_of.get(j)
    if o is not None and alive[o]: return True
    for m in plots_near(polys[j]):
        if not alive[m]: continue
        r_ = rect if m == k else DR[m]
        if r_.contains(cents[j]) or r_.intersection(polys[j]).area >= TAKE * area[j]: return True
    return False
def violations(k, rect):
    line = rect.exterior; out = []; rb = rect.buffer(GROW)
    for j in qsorted(hard_tree, rect, predicate='intersects'):
        p_ = deep(rect, line, hard[j], eroded('s', int(j)))
        if p_ is not None: out.append(p_)
    for j in qsorted(others_tree, rb, predicate='intersects'):
        p_ = deep(rect, line, drawn_fp('b', int(j)), eroded('b', int(j)))
        if p_ is not None: out.append(p_)
    for j in qsorted(house_tree, rb, predicate='intersects'):
        j = int(j)
        if held(j, k, rect): continue
        p_ = deep(rect, line, drawn_fp('h', j), eroded('h', j))
        if p_ is not None: out.append(p_)
    for m in plots_near(rect, k):
        if (m > k and not SETTLED) or not alive[m] or not rect.intersects(DR[m]): continue
        piece = rect.intersection(DR[m])
        if piece.buffer(-0.25, quad_segs=2).area > 0.05: out.append(piece)
    return out
SETTLED = False                # after the first clean-up every plot has been cleaned: a plot cleaned again checks all others
def set_dr(k):
    """Plot k was cut or moved: its drawn rectangle, also in the 32 m lookup grid (a moved plot can reach new cells)."""
    DR[k] = rect_of(plots[k])
    for cell in cells(DR[k]):
        if k not in pgrid[cell]: pgrid[cell].append(k)
OPP = {'-x': '+x', '+x': '-x', 'rear': 'front', 'front': 'rear'}
def shrink(k):
    """Cut plot k back a cell at a time (the cheapest side that frees one offending piece) until it is clean. Where the plot is
    already as small as the generator draws, it moves away from that side instead (each way once, so it cannot swing back)."""
    P = plots[k]; moved = set()
    for it in range(12):
        V = violations(k, rect_of(P))
        if not V: return True
        a = P['ang']; u = (math.cos(a), math.sin(a)); fv = (-math.sin(a), math.cos(a)); W, D = P['W'], P['D']
        best = None
        for piece in V:
            xy = shapely.get_coordinates(piece)
            if not len(xy): continue
            pa = (xy[:, 0] - P['x']) * u[0] + (xy[:, 1] - P['z']) * u[1]
            pd = (xy[:, 0] - P['x']) * fv[0] + (xy[:, 1] - P['z']) * fv[1]
            for side, cut in (('-x', pa.max() + W / 2), ('+x', W / 2 - pa.min()), ('rear', pd.max() + D / 2), ('front', D / 2 - pd.min())):
                n_ = int(math.ceil(cut / CELLM - 1e-6))
                if n_ <= 0: continue
                other = D if side in ('-x', '+x') else W
                if OPP[side] not in moved and n_ <= 4: opts = [(n_ * CELLM * other * 2.0, 'move', side, n_)]
                else: opts = []
                if (W if side in ('-x', '+x') else D) - n_ * CELLM >= (4 if side in ('-x', '+x') else 7) * CELLM - 1e-6:
                    opts.append((n_ * CELLM * other * (1.5 if side == 'front' else 1.0), 'cut', side, n_))     # rather keep the gate side on the lane
                for o_ in opts:
                    if best is None or o_[0] < best[0]: best = o_
        if best is None: return False
        _, how, side, n_ = best; g = n_ * CELLM
        if how == 'move':
            dx_, dz_ = {'-x': u, '+x': (-u[0], -u[1]), 'rear': fv, 'front': (-fv[0], -fv[1])}[side]
            P['x'] += dx_ * g; P['z'] += dz_ * g; moved.add(side); P['cut'] = 1
            continue
        if side in ('-x', '+x'):
            sg_ = 1 if side == '-x' else -1
            P['W'] = W - g; P['x'] += u[0] * sg_ * g / 2; P['z'] += u[1] * sg_ * g / 2
        else:
            sg_ = 1 if side == 'rear' else -1
            P['D'] = D - g; P['x'] += fv[0] * sg_ * g / 2; P['z'] += fv[1] * sg_ * g / 2
        P['cut'] = 1
    return not violations(k, rect_of(P))
def held_all():
    ks = [k_ for k_ in range(NP) if alive[k_]]
    hs = set(plots[k_]['bid'] for k_ in ks)
    tr = STRtree([DR[k_] for k_ in ks])
    q1 = qsorted(tr, cents, predicate='within')
    hs.update(H[int(q)][0] for q in q1[0])
    q2 = qsorted(tr, polys, predicate='intersects')
    if q2.shape[1]:
        ar = shapely.area(shapely.intersection(polys[q2[0]], np.array([DR[ks[m]] for m in q2[1]], dtype=object)))
        for h_, a_ in zip(q2[0], ar):
            if a_ >= TAKE * area[h_]: hs.add(H[int(h_)][0])
    return hs
def clean(todo):
    """Clean the given plots, again while dropped or cut plots let houses be drawn again across other plots' walls."""
    held0 = held_all(); ncut = ndrop_ = 0; touched = set()
    for rnd in range(6):
        for k_ in todo:
            if not alive[k_]: continue
            before = (plots[k_]['x'], plots[k_]['z'], plots[k_]['W'], plots[k_]['D'])
            if not shrink(k_): alive[k_] = False; ndrop_ += 1
            elif (plots[k_]['x'], plots[k_]['z'], plots[k_]['W'], plots[k_]['D']) != before: ncut += 1; touched.add(k_)
            set_dr(k_)
        held1 = held_all()
        reopened = [hidx[b] for b in sorted(held0 - held1) if b in hidx]
        held0 = held1
        if not reopened: break
        todo = sorted(set(m for h_ in reopened for m in plots_near(drawn_fp('h', h_)) if alive[m] and DR[m].intersects(drawn_fp('h', h_))))
        log('clean-up: houses drawn again', len(reopened), '-> plots to check again', len(todo))
    return ncut, ndrop_, touched, held0
ncut, ndrop1, touched, heldset = clean(list(range(NP)))
SETTLED = True
log('clean-up: plots cut back', ncut, '| dropped', ndrop1)

# gate access: a 0.5 m raster per tile (32 m margin) of what blocks a player (drawn buildings and houses, water, plot walls,
# grown by one pixel: a gap under ~1 m does not count); open ground that touches a street or leaves the window is reachable
PX, MG = 0.5, 32.0
GM = 0.15      # blockers grown by 15 cm here: the tiles round plots and buildings to 0.1 m, and a gap or bank strip right at the
               # raster limit then flips; the plot check (data/test/plots) on the tiles must never fail what passes here
def grown(geoms): return list(shapely.buffer(np.array(geoms, dtype=object), GM, quad_segs=1, join_style='mitre')) if len(geoms) else []
def draw_polys(dr, geoms, x0, z0):
    for g in geoms:
        for p in getattr(g, 'geoms', [g]):
            if p.is_empty or p.geom_type != 'Polygon': continue
            dr.polygon([((x - x0) / PX, (z - z0) / PX) for x, z in p.exterior.coords], fill=1)
def gate_pass(ks, heldset):
    by_tile = defaultdict(list)
    for k_ in sorted(ks):
        if alive[k_]: by_tile[(int(math.floor(plots[k_]['x'] / T)), int(math.floor(plots[k_]['z'] / T)))].append(k_)
    turned = dropped = 0
    for t in sorted(by_tile):
        x0, z0 = t[0] * T - MG, t[1] * T - MG; n = int((T + 2 * MG) / PX)
        win = shapely.box(x0, z0, x0 + T + 2 * MG, z0 + T + 2 * MG)
        st = Image.new('L', (n, n), 0); draw_polys(ImageDraw.Draw(st), [street3[j] for j in qsorted(street_tree, win, predicate='intersects')], x0, z0)
        bl = Image.new('L', (n, n), 0); d_ = ImageDraw.Draw(bl)
        draw_polys(d_, grown([drawn_fp('b', int(j)) for j in qsorted(others_tree, win, predicate='intersects')]), x0, z0)
        draw_polys(d_, grown([drawn_fp('h', int(j)) for j in qsorted(house_tree, win, predicate='intersects') if H[int(j)][0] not in heldset]), x0, z0)
        if water_tree is not None: draw_polys(d_, [WATER3[j].buffer(0.5, quad_segs=2) for j in qsorted(water_tree, win, predicate='intersects')], x0, z0)   # a canal bank under ~1.5 m is no way in
        draw_polys(d_, grown([DR[m] for m in plots_near(win) if alive[m]]), x0, z0)
        blk = ndimage.binary_dilation(np.array(bl, bool), np.ones((3, 3), bool)); street = np.array(st, bool)
        lab, nl = ndimage.label(~blk)
        good = np.zeros(nl + 1, bool); good[np.unique(lab[street & ~blk])] = True
        good[np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))] = True; good[0] = False
        for k_ in by_tile[t]:
            P = plots[k_]; a = P['ang']; u = (math.cos(a), math.sin(a)); fv = (-math.sin(a), math.cos(a)); hw, hd = P['W'] / 2, P['D'] / 2
            sides = []                     # (turn, share of the side that is reachable, longest reachable run)
            for rot, sgn_, along, half in ((0.0, 1, 'u', hw), (math.pi, -1, 'u', hw), (math.pi / 2, -1, 'f', hd), (-math.pi / 2, 1, 'f', hd)):
                if along == 'u': ox, oz, tx_, tz_, ex, ez = P['x'] + sgn_ * fv[0] * hd, P['z'] + sgn_ * fv[1] * hd, u[0], u[1], sgn_ * fv[0], sgn_ * fv[1]
                else: ox, oz, tx_, tz_, ex, ez = P['x'] + sgn_ * u[0] * hw, P['z'] + sgn_ * u[1] * hw, fv[0], fv[1], sgn_ * u[0], sgn_ * u[1]
                if along == 'f' and not (P['D'] <= 17 * CELLM + 1e-6 and P['W'] >= 7 * CELLM - 1e-6): continue   # generator limits after a turn
                hits = []; s_ = -half + 0.25
                while s_ < half:
                    hit = False
                    for dd in (1.0, 1.5):
                        ii, jj = int((ox + tx_ * s_ + ex * dd - x0) / PX), int((oz + tz_ * s_ + ez * dd - z0) / PX)
                        if 0 <= ii < n and 0 <= jj < n and good[lab[jj, ii]]: hit = True; break
                    hits.append(hit); s_ += PX
                run = best_run = 0
                for hit in hits:
                    run = run + 1 if hit else 0; best_run = max(best_run, run)
                sides.append((rot, sum(hits) / max(1, len(hits)), best_run * PX))
            front = sides[0]
            if front[1] >= 0.8: continue
            pick_ = max([s_ for s_ in sides if s_[1] >= 0.8], key=lambda s_: s_[1], default=None)
            if pick_ is None and front[2] >= 3.0: continue
            if pick_ is None: pick_ = max([s_ for s_ in sides if s_[2] >= 3.0], key=lambda s_: s_[2], default=None)
            if pick_ is None: alive[k_] = False; dropped += 1; continue
            na = a + pick_[0]; P['ang'] = math.atan2(math.sin(na), math.cos(na))
            if abs(abs(pick_[0]) - math.pi / 2) < 1e-6: P['W'], P['D'] = P['D'], P['W']
            P['turned'] = 1; turned += 1; set_dr(k_)
    return turned, dropped
nturn, ngdrop = gate_pass(range(NP), heldset)
log('gates: plots turned to another side', nturn, '| dropped (no way in)', ngdrop)
# Settle (2026-12-03): repeat until nothing changes. A plot dropped late lets its houses be drawn again across other plots' walls
# and into the ground in front of other gates; a plot moved late can reach into a neighbour or close a neighbour's way in. So:
# re-clean every plot whose wall crosses a house drawn again or another plot, then check the gates of every plot near a change.
def overlapping():
    ks = [k_ for k_ in range(NP) if alive[k_]]; out = set()
    tr = STRtree([DR[k_] for k_ in ks]); q = qsorted(tr, [DR[k_] for k_ in ks], predicate='intersects')
    for a_, b_ in zip(q[0], q[1]):
        if a_ >= b_: continue
        if DR[ks[a_]].intersection(DR[ks[b_]]).buffer(-0.25, quad_segs=2).area > 0.05: out.add(ks[b_])    # the later plot gives way
    return out
changed = set(k_ for k_ in range(NP) if not alive[k_])
for rnd in range(6):
    held_before = heldset; heldset = held_all()
    reopened = [hidx[b] for b in sorted(held_before - heldset) if b in hidx]
    todo = set(m for h_ in reopened for m in plots_near(drawn_fp('h', h_)) if alive[m] and DR[m].intersects(drawn_fp('h', h_)))
    todo |= overlapping()
    dead0 = set(k_ for k_ in range(NP) if not alive[k_])
    touched2 = set()
    if todo:
        ncut2, ndrop2, touched2, heldset = clean(sorted(todo))
        changed |= touched2 | todo
    changed |= set(k_ for k_ in range(NP) if not alive[k_]) - dead0
    if not changed: break
    near_ = set()
    for k_ in changed:
        for m in plots_near(DR[k_].buffer(40.0)):
            if alive[m]: near_.add(m)
    nturn2, ngdrop2 = gate_pass(near_, heldset)
    log('settle round', rnd + 1, ': re-cleaned', len(todo), '| houses drawn again', len(reopened), '| gates checked', len(near_), 'turned', nturn2, 'dropped', ngdrop2)
    changed = set(k_ for k_ in near_ if not alive[k_])
    if not todo and not ngdrop2: break
heldset = held_all()
handled = heldset
# neighbour flags of plots made or changed here and in pass 3: a side counts as shared when another plot touches it
ks = [k_ for k_ in range(NP) if alive[k_]]
ptree4 = STRtree([DR[k_] for k_ in ks])
for k_ in ks:
    P = plots[k_]; P['poly'] = DR[k_]
    if P.get('cut'): P['y'] = float(ground(P['x'], P['z']))
    if P['pass'] != 3 and not P.get('grown') and not P.get('cut') and not P.get('turned'): continue
    a = P['ang']; ux_, uz_ = math.cos(a), math.sin(a); fx_, fz_ = -math.sin(a), math.cos(a)
    fl = P['flags'] & ~7 if (P.get('cut') or P.get('turned')) else P['flags']
    for bit, (dx, dz) in ((1, (-ux_, -uz_)), (2, (ux_, uz_)), (4, (-fx_, -fz_))):
        ext = P['W'] / 2 if bit in (1, 2) else P['D'] / 2
        probe = Point(P['x'] + dx * (ext + 0.8), P['z'] + dz * (ext + 0.8))
        if any(ks[j] != k_ for j in qsorted(ptree4, probe, predicate='within')): fl |= bit
    P['flags'] = fl
log('clean-up: plots kept', len(ks), 'of', NP)
log('pass 2: plots', n2, '| dropped', n2drop)
for P in plots: P['id'] = 'h' + C.B[P['bid']]['sid']                       # the plot's stable id in the tiles (s8: hi)
plots = [P for k_, P in enumerate(plots) if alive[k_]]
pickle.dump({'plots': plots, 'handled': handled, 'arch': ARCH}, open(os.path.join(BUILD, 'plots.pkl'), 'wb'))
log('plots', len(plots), '| shrunk', nshrunk, 'dropped', ndrop, '| houses absorbed', len(handled), 'of', len(H))
log('archetypes', dict(sorted(Counter(ARCH[p['arch']] for p in plots).items())))
log('size: frontage median', round(float(np.median([p['W'] for p in plots])), 1), 'depth median', round(float(np.median([p['D'] for p in plots])), 1))
