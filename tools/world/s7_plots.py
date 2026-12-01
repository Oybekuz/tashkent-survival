"""Stage 7 — private houses: plots. OpenStreetMap's house footprints in Tashkent are mostly schematic (one square per
household), so each is treated as a plot seed: houses are grouped along the lane they stand on, the frontage is split
between neighbours, the depth runs back to the midline between lanes, and an archetype is chosen from the field research
(design/research/mahalla/NOTES.md §7.3). The kit's plot generator then builds a walled compound for every plot.
Usage: tools/.venv/bin/python -I tools/world/s7_plots.py   ->  world/build/plots.pkl

plots.pkl: { 'plots': [dict(x, z, y, ang, W, D, arch, seed, flags, verge, poly, bid)], 'handled': set of building indices (classify.B) }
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
                  'flags': flags, 'verge': c['verge'], 'poly': p, 'bid': H[h][0], 'ty': ty})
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
                  'seed': int(h01(H[h][1]['id'], 'seed') * 2e9), 'flags': gas << 4, 'verge': 0.25, 'poly': p, 'bid': H[h][0], 'ty': ty})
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
GAPMAX = 1.4
def rect_of(P):
    a = P['ang']; ux_, uz_ = math.cos(a), math.sin(a); fx_, fz_ = -math.sin(a), math.cos(a); hw, hd = P['W'] / 2, P['D'] / 2
    return Polygon([(P['x'] + ux_ * sx * hw + fx_ * sz * hd, P['z'] + uz_ * sx * hw + fz_ * sz * hd) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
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
            P.update({'W': Q['W'], 'D': Q['D'], 'x': Q['x'], 'z': Q['z'], 'poly': r, 'flags': P['flags'] | bit}); others_poly[pi] = r; grown += 1
            P['y'] = float(ground(P['x'], P['z']))
log('slivers closed', grown)
ptree = STRtree([p['poly'] for p in plots])
qi, pj = qsorted(ptree, cents, predicate='within')
for q in qi: handled.add(H[q][0])
log('pass 2: plots', n2, '| dropped', n2drop)
pickle.dump({'plots': plots, 'handled': handled, 'arch': ARCH}, open(os.path.join(BUILD, 'plots.pkl'), 'wb'))
log('plots', len(plots), '| shrunk', nshrunk, 'dropped', ndrop, '| houses absorbed', len(handled), 'of', len(H))
log('archetypes', dict(sorted(Counter(ARCH[p['arch']] for p in plots).items())))
log('size: frontage median', round(float(np.median([p['W'] for p in plots])), 1), 'depth median', round(float(np.median([p['D'] for p in plots])), 1))
