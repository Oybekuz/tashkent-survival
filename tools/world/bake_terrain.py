"""Terrain bake — combines every stage that shapes the ground into the per-tile height and cover rasters.
Usage: tools/.venv/bin/python -I tools/world/bake_terrain.py [tx0 tz0 tx1 tz1]     (default: every tile)

Per tile: public/world/tiles/<tx>_<tz>.bin.gz =
    int16 LE [131*131]  height in cm above y=0, row-major (z then x), delta-coded along x (first column along z)
    uint8    [131*131]  ground cover class (COVER below)
Sample spacing is 2 m. The raster carries a one-sample apron: sample (i, j) sits at x = tx*256 + (i-1)*2, z = tz*256 + (j-1)*2,
so indices 1..129 span the tile (129 repeats index 1 of the next tile) and 0 / 130 belong to the neighbours (for normals and blending).

Order of operations: natural relief -> water channels and basins (s2) -> street grading (s3) -> building pads (later stages)
-> open cuts of road tunnel ramps (s3b roadcuts.pkl): the ground within `R` of an open cut's centre line drops 0.3 m under the
road (flat ends at the portal and where the ramp leaves the ground). The 2 m raster cannot hold a vertical wall, so the slope
between carved and natural samples (up to 2.9 m wide) lies under the pavement slabs beside the cut (records rs / rf) and, at a
portal, inside the terrain hole the tile builder cuts there. Parts of a way below its surface are not graded as streets.
"""
import os, sys, pickle, gzip
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy import ndimage as ndi
import shapely
from shapely.strtree import STRtree
from PIL import Image, ImageDraw
from common import *

COVER = {'earth': 0, 'grass': 1, 'wood': 2, 'field': 3, 'street': 4, 'waterbed': 5, 'pad': 6, 'paved': 7, 'pitch': 8, 'bank': 9,
         'sand': 10, 'yard': 11}
CHUNK, MARGIN = 8, 48          # tiles per chunk side, margin in cells

W = pickle.load(open(os.path.join(BUILD, 'water.pkl'), 'rb'))
FLOW, STILL = W['FLOW'], W['STILL']
water = [w for w in W['water'] if w['kind'] != 'fountain']
wtree = STRtree([w['g'] for w in water])
table = np.load(os.path.join(BUILD, 'water_table8.npy'))
base = base_relief()
tileset = set(TILES)

# streets (stage 3): centre-line profiles to grade the ground to, and the street corridors that get an explicit surface
roads = cover_polys = None
rp = os.path.join(BUILD, 'roads.pkl')
if os.path.exists(rp) and os.path.exists(os.path.join(BUILD, 'streets_cover.pkl')):
    _R = pickle.load(open(rp, 'rb'))
    roads = [w for w in _R['ways'] if 'R' in w]
    from shapely.geometry import LineString
    rtree = STRtree([LineString(w['D']) for w in roads])
    PRI = {7: 0, 12: 0, 6: 1, 8: 2, 5: 3, 11: 4, 4: 5, 13: 6, 3: 7, 2: 8, 1: 9, 0: 10}        # draw order: paths first, main roads last
    cover_polys = pickle.load(open(os.path.join(BUILD, 'streets_cover.pkl'), 'rb'))

# mapped ground cover (stage 5): parks, woods, fields, pitches, paved areas
areas = atree = None
ap = os.path.join(BUILD, 'areas.pkl')
if os.path.exists(ap):
    areas = pickle.load(open(ap, 'rb'))
    atree = STRtree([g for g, c in areas])

def paint_cover(cover, X0, Z0, xs, zs, n):
    idx = qsorted(atree, shapely.box(X0, Z0, xs[-1], zs[-1]))
    if not len(idx): return cover
    img = Image.fromarray(cover)
    for i in sorted(idx, key=lambda i: (-areas[i][0].area, i)):     # small areas on top of large ones (ties: list order)
        g, c = areas[i]
        try: g = shapely.clip_by_rect(g, X0 - 4, Z0 - 4, xs[-1] + 4, zs[-1] + 4)
        except Exception: continue
        if not g.is_empty: paint(img, g, int(c), X0, Z0)
    return np.asarray(img).copy()

# building pads (stage 8): the ground under every footprint is levelled to the building's base height
pads = ptree = None
pp = os.path.join(BUILD, 'pads.pkl')
if os.path.exists(pp):
    pads = pickle.load(open(pp, 'rb'))
# set pieces with their own buildings (the TV tower site: tools/world/tvtower_pads.mjs -> world/build/extra_pads.json)
#   these also level footpaths running under them (their surfaces then follow the pad); never water
xpads = xtree = None
ep = os.path.join(BUILD, 'extra_pads.json')
if os.path.exists(ep):
    import json as _json
    xpads = [(shapely.Polygon(e['poly']), float(e['y'])) for e in _json.load(open(ep))]
    xtree = STRtree([p for p, y in xpads])
if pads:
    ptree = STRtree([p for p, y in pads])

def level_pads(H, cover, X0, Z0, xs, zs, n, pads=None, ptree=None, force=False):
    pads, ptree = (pads, ptree) if pads is not None else (globals()['pads'], globals()['ptree'])
    idx = qsorted(ptree, shapely.box(X0, Z0, xs[-1], zs[-1]))
    if not len(idx): return H, cover
    img = Image.new('F', (n, n), -1e9); d = ImageDraw.Draw(img)
    # overlapping pads: the later one in the list wins. List order, not the spatial index's order (which depends on the
    # whole set), so removing one building (a map patch) changes only the ground under it
    for i in sorted(idx):
        poly, y = pads[i]
        g = poly.buffer(1.2, join_style='mitre')
        ext = [((x - X0) / FCELL, (z - Z0) / FCELL) for x, z in g.exterior.coords]
        if len(ext) >= 3: d.polygon(ext, fill=float(y))
    yl = np.asarray(img); on = yl > -1e8
    if not on.any(): return H, cover
    dist, (iz, ix) = ndi.distance_transform_edt(~on, return_indices=True)
    Y = yl[iz, ix]; t = np.clip(dist * FCELL / 4.0, 0, 1); t = t * t * (3 - 2 * t)
    free = (cover != COVER['waterbed']) if force else (cover != COVER['street']) & (cover != COVER['waterbed'])
    H = np.where(free & (t < 1), Y * (1 - t) + H * t, H)
    cover = np.where(on & free, COVER['pad'], cover).astype(np.uint8)
    return H, cover

def street_half(w):
    """Half-width of the strip that is graded flat for a way: carriageway + kerb + ariq + verge + pavement."""
    side = max(sum(w['R']), sum(w['L']))
    return w['w'] / 2 + (0.15 if w.get('kerb') else 0) + side

def grade_streets(H, cover, X0, Z0, xs, zs, n):
    bb = shapely.box(X0, Z0, xs[-1], zs[-1])
    idx = qsorted(rtree, bb, predicate='intersects')
    if not len(idx): return H, cover
    yimg = Image.new('F', (n, n), -1e9); wimg = Image.new('F', (n, n), 0.0); bimg = Image.new('L', (n, n), 0); fimg = Image.new('L', (n, n), 0)
    limg = Image.new('L', (n, n), 0); dl = ImageDraw.Draw(limg); ybimg = Image.new('F', (n, n), -1e9); dyb = ImageDraw.Draw(ybimg)
    dy, dw, db, dfp = ImageDraw.Draw(yimg), ImageDraw.Draw(wimg), ImageDraw.Draw(bimg), ImageDraw.Draw(fimg)
    for i in sorted(idx, key=lambda i: (PRI.get(roads[i]['cls'], 3), i)):
        w = roads[i]; D = w['D']; y = w['y']; hw = street_half(w) + 1.0
        px = (D[:, 0] - X0) / FCELL; pz = (D[:, 1] - Z0) / FCELL
        ok = (px > -40) & (px < n + 40) & (pz > -40) & (pz < n + 40)
        dr = w.get('dr')
        for k in range(len(D) - 1):
            if not (ok[k] or ok[k + 1]): continue
            if dr is not None and (dr[k] > 0 or dr[k + 1] > 0): continue          # tunnel or ramp: carved separately (carve_cuts)
            seg = [(px[k], pz[k]), (px[k + 1], pz[k + 1])]
            dy.line(seg, fill=float((y[k] + y[k + 1]) / 2)); dw.line(seg, fill=float(hw)); db.line(seg, fill=255 if w['bridge'] else 1)
            if w['bridge']:                                                     # the deck's footprint, square at its ends
                dyb.line(seg, fill=float((y[k] + y[k + 1]) / 2))
                ex, ez = seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]; el = max(1e-6, (ex * ex + ez * ez) ** 0.5); q = (hw - 1.0) / FCELL
                qx, qz = -ez / el * q, ex / el * q
                dfp.polygon([(seg[0][0] + qx, seg[0][1] + qz), (seg[1][0] + qx, seg[1][1] + qz), (seg[1][0] - qx, seg[1][1] - qz), (seg[0][0] - qx, seg[0][1] - qz)], fill=1)
                if w.get('lift', 0) > 0:
                    dl.line(seg, fill=1)
                    dl.polygon([(seg[0][0] + qx, seg[0][1] + qz), (seg[1][0] + qx, seg[1][1] + qz), (seg[1][0] - qx, seg[1][1] - qz), (seg[0][0] - qx, seg[0][1] - qz)], fill=1)
    yl = np.asarray(yimg); on = yl > -1e8
    if not on.any(): return H, cover
    d, (iz, ix) = ndi.distance_transform_edt(~on, return_indices=True)
    d = d * FCELL
    Y = yl[iz, ix]; HW = np.asarray(wimg)[iz, ix]; bridge = np.asarray(bimg)[iz, ix] == 255
    # under a deck, the embankment of the road leading onto it stops at the abutment line: cells nearest to that road but under
    # the deck kept its height before (one here, one not, along the line: a sawtooth of ground under the deck's end)
    # (only a road at the deck's own height, the one that leads onto it: not a raised road that passes under the bridge)
    ybl = np.asarray(ybimg)
    if (ybl > -1e8).any():
        Yb = ybl[tuple(ndi.distance_transform_edt(ybl <= -1e8, return_distances=False, return_indices=True))]
        bridge |= (np.asarray(fimg) > 0) & (Y - H > 1.0) & (np.abs(Y - Yb) < 1.5)
    inside = (d <= HW) & ~bridge
    # smooth the piecewise-constant target along the street, within the flat strip only
    m = inside.astype(np.float32)
    Ys = ndi.gaussian_filter(Y * m, 1.5) / np.maximum(ndi.gaussian_filter(m, 1.5), 1e-3)
    H0 = H
    H = np.where(inside, Ys, H)
    # shoulders: fill or cut eases back to the natural ground over 1.5 m per metre of height difference
    delta = Y - H
    Lb = np.maximum(3.0, np.abs(delta) * 1.5)
    t = np.clip((d - HW) / Lb, 0, 1); t = t * t * (3 - 2 * t)
    sh = (~inside) & ~bridge & (t < 1) & (cover != COVER['waterbed'])
    H = np.where(sh, Y * (1 - t) + H * t, H)
    # the ends of embankments at a raised bridge: the ground nearest the bridge got no shoulder, so the fill stopped in a cliff along
    # the abutment line, beside the deck and under it. There the slope goes on round the end of the fill (a spill-through slope,
    # as under the ends of Tashkent's overpasses), measured from the edge of the raised strip, and only ever fills.
    lifted = (np.asarray(limg)[iz, ix] == 1) | (np.asarray(limg) == 1)          # nearest a raised bridge, or under its deck
    emb = inside & (Ys - H0 > 1.0)
    if emb.any() and (bridge & lifted).any():
        d3, (iz3, ix3) = ndi.distance_transform_edt(~emb, return_indices=True)
        Y3 = H[iz3, ix3]; dh = Y3 - H0
        t3 = np.clip(d3 * FCELL / np.maximum(3.0, dh * 1.5), 0, 1); t3 = t3 * t3 * (3 - 2 * t3)
        cone = bridge & lifted & (t3 < 1) & (dh > 0.3) & (cover != COVER['waterbed'])
        H = np.where(cone, np.maximum(H, Y3 * (1 - t3) + H0 * t3), H)
    # street corridors that have their own surface mesh (the terrain under them is hidden)
    img = Image.new('L', (n, n), 0)
    for tx in range(int((X0 - 8) // T), int((xs[-1] + 8) // T) + 1):
        for tz in range(int((Z0 - 8) // T), int((zs[-1] + 8) // T) + 1):
            wkb = cover_polys.get((tx, tz))
            if wkb is not None: paint(img, shapely.from_wkb(wkb), 255, X0, Z0)
    cover = np.where(np.asarray(img) > 0, COVER['street'], cover).astype(np.uint8)
    return H, cover

# open cuts of road tunnel ramps (stage 3b)
cuts = None
cp = os.path.join(BUILD, 'roadcuts.pkl')
if os.path.exists(cp):
    cuts = pickle.load(open(cp, 'rb'))['runs']
    ctree = STRtree([shapely.LineString(r['D']).buffer(r['R'] + 1) for r in cuts]) if cuts else None

def carve_cuts(H, cover, X0, Z0, xs, zs, n):
    if not cuts or ctree is None: return H, cover
    for ci in sorted(qsorted(ctree, shapely.box(X0, Z0, xs[-1], zs[-1]))):
        r = cuts[ci]; D, Y, R = r['D'], r['y'], r['R']
        x0, z0 = D.min(axis=0) - R - 2; x1, z1 = D.max(axis=0) + R + 2
        i0, i1 = max(0, int((x0 - X0) // FCELL)), min(n - 1, int((x1 - X0) // FCELL) + 1)
        j0, j1 = max(0, int((z0 - Z0) // FCELL)), min(n - 1, int((z1 - Z0) // FCELL) + 1)
        if i1 < i0 or j1 < j0: continue
        gx, gz = np.meshgrid(xs[i0:i1 + 1], zs[j0:j1 + 1])
        best = np.full(gx.shape, 1e9); yb = np.zeros(gx.shape); past = np.zeros(gx.shape, bool)
        m = len(D) - 1
        for k in range(m):
            a, b = D[k], D[k + 1]; d = b - a; L2 = float(d @ d)
            if L2 < 1e-9: continue
            t = ((gx - a[0]) * d[0] + (gz - a[1]) * d[1]) / L2
            tc = np.clip(t, 0, 1)
            dist = np.hypot(gx - (a[0] + tc * d[0]), gz - (a[1] + tc * d[1]))
            upd = dist < best
            best = np.where(upd, dist, best); yb = np.where(upd, Y[k] + tc * (Y[k + 1] - Y[k]), yb)
            out_end = np.zeros(gx.shape, bool)
            caps = r.get('caps', (True, True))                 # flat ends (at grade, at a portal): nearest to the end and beyond it
            if k == 0 and caps[0]: out_end |= t < 0
            if k == m - 1 and caps[1]: out_end |= t > 1
            past = np.where(upd, out_end, past)
        on = (best <= R) & ~past
        sub = H[j0:j1 + 1, i0:i1 + 1]
        H[j0:j1 + 1, i0:i1 + 1] = np.where(on, np.minimum(sub, yb - 0.3), sub)
        cv = cover[j0:j1 + 1, i0:i1 + 1]
        cover[j0:j1 + 1, i0:i1 + 1] = np.where(on, COVER['paved'], cv)
    return H, cover

# covered road tunnels (stage 3): the ground over a tunnel never lies below its roof. The depth was measured from the natural
# ground; a building pad levelled lower than that (a large footprint on a slope) would leave the roof sticking out of it.
# Runs after the pads and before the open cuts are carved (a portal's mouth stays carved).
tun = [w for w in roads if w.get('cov') is not None and w['cov'].any()] if roads is not None else []
def cover_tunnels(H, X0, Z0, xs, zs, n):
    x1, z1 = xs[-1], zs[-1]
    for w in tun:
        D, Y, cov = w['D'], w['y'], w['cov']; clear, roof = w['tp']; R = w['w'] / 2 + 0.5 + 0.4         # wall face + wall
        if D[:, 0].max() < X0 - R or D[:, 0].min() > x1 + R or D[:, 1].max() < Z0 - R or D[:, 1].min() > z1 + R: continue
        for k in range(len(D) - 1):
            if not (cov[k] and cov[k + 1]): continue
            a, b = D[k], D[k + 1]; d = b - a; L2 = float(d @ d)
            if L2 < 1e-9: continue
            i0, i1 = max(0, int((min(a[0], b[0]) - R - X0) // FCELL)), min(n - 1, int((max(a[0], b[0]) + R - X0) // FCELL) + 1)
            j0, j1 = max(0, int((min(a[1], b[1]) - R - Z0) // FCELL)), min(n - 1, int((max(a[1], b[1]) + R - Z0) // FCELL) + 1)
            if i1 < i0 or j1 < j0: continue
            gx, gz = np.meshgrid(xs[i0:i1 + 1], zs[j0:j1 + 1])
            t = ((gx - a[0]) * d[0] + (gz - a[1]) * d[1]) / L2
            on = (t >= 0) & (t <= 1) & (np.abs((gx - a[0]) * d[1] - (gz - a[1]) * d[0]) / np.sqrt(L2) <= R)
            top = Y[k] + np.clip(t, 0, 1) * (Y[k + 1] - Y[k]) + clear + roof + 0.05
            sub = H[j0:j1 + 1, i0:i1 + 1]
            H[j0:j1 + 1, i0:i1 + 1] = np.where(on, np.maximum(sub, top), sub)
    return H

def paint(img, geom, val, X0, Z0):
    """Fill a (multi)polygon into a PIL image whose pixel (i, j) is the grid node at X0 + 2 i, Z0 + 2 j."""
    d = ImageDraw.Draw(img)
    polys = [geom] if geom.geom_type == 'Polygon' else [g for g in getattr(geom, 'geoms', []) if g.geom_type == 'Polygon']
    for p in polys:
        ext = [((x - X0) / FCELL, (z - Z0) / FCELL) for x, z in p.exterior.coords]
        if len(ext) < 3: continue
        if not p.interiors:
            d.polygon(ext, fill=val)
        else:
            m = Image.new('L', img.size, 0)
            md = ImageDraw.Draw(m)
            md.polygon(ext, fill=255)
            for h in p.interiors:
                md.polygon([((x - X0) / FCELL, (z - Z0) / FCELL) for x, z in h.coords], fill=0)
            img.paste(val, mask=m)

def bake_chunk(cx, cz):
    """cx, cz = tile coordinates of the chunk's north-west tile. Returns {(tx, tz): (height[129,129] float32, cover uint8)}."""
    n = CHUNK * (FN - 1) + 1 + 2 * MARGIN
    X0, Z0 = cx * T - MARGIN * FCELL, cz * T - MARGIN * FCELL
    xs = X0 + np.arange(n) * FCELL
    zs = Z0 + np.arange(n) * FCELL
    cc, rr = np.meshgrid((xs - BX0) / BCELL, (zs - BZ0) / BCELL)
    H = ndi.map_coordinates(base, [rr, cc], order=3, mode='nearest').astype(np.float32)
    cover = np.zeros((n, n), np.uint8)
    bb = shapely.box(X0, Z0, xs[-1], zs[-1])
    if areas is not None: cover = paint_cover(cover, X0, Z0, xs, zs, n)

    # ---- water (mask rasterised at 0.5 m so banks follow the mapped waterline, not the 2 m grid)
    idx = qsorted(wtree, bb)
    if len(idx):
        SS = 4; hs = FCELL / SS; nh = (n - 1) * SS + 1
        cls_img = Image.new('L', (nh, nh), 0)           # 0 none, 1..4 flowing classes (ditch..big), 10+ still kinds
        lvl_img = Image.new('F', (nh, nh), 0.0)
        kinds = ['lake', 'pond', 'basin', 'pool']
        def paint_hi(img, geom, val):
            d = ImageDraw.Draw(img)
            for p in ([geom] if geom.geom_type == 'Polygon' else [g for g in getattr(geom, 'geoms', []) if g.geom_type == 'Polygon']):
                ext = [((x - X0) / hs, (z - Z0) / hs) for x, z in p.exterior.coords]
                if len(ext) < 3: continue
                if not p.interiors: d.polygon(ext, fill=val)
                else:
                    m = Image.new('L', img.size, 0); md = ImageDraw.Draw(m); md.polygon(ext, fill=255)
                    for h in p.interiors: md.polygon([((x - X0) / hs, (z - Z0) / hs) for x, z in h.coords], fill=0)
                    img.paste(val, mask=m)
        for i in sorted(idx, key=lambda i: (water[i]['kind'] != 'flow', water[i].get('cls', 9), i)):
            w = water[i]
            g = shapely.clip_by_rect(w['g'], X0 - 4, Z0 - 4, xs[-1] + 4, zs[-1] + 4)
            if g.is_empty: continue
            if w['kind'] == 'flow':
                paint_hi(cls_img, g, w['cls'] + 1)
            else:
                paint_hi(cls_img, g, 10 + kinds.index(w['kind'])); paint_hi(lvl_img, g, w['level'])
        cls_hi = np.asarray(cls_img)
        wet_hi = cls_hi > 0
        if wet_hi.any():
            lv_hi = np.asarray(lvl_img)
            # work on the bounding box of the water plus 48 m
            rows = np.where(wet_hi.any(axis=1))[0]; cols = np.where(wet_hi.any(axis=0))[0]
            pad = int(48 / hs)
            r0 = max(0, (rows[0] - pad) // SS * SS); r1 = min(nh, ((rows[-1] + pad) // SS + 1) * SS + 1)
            c0 = max(0, (cols[0] - pad) // SS * SS); c1 = min(nh, ((cols[-1] + pad) // SS + 1) * SS + 1)
            wsub = wet_hi[r0:r1, c0:c1]
            d_out, (iz, ix) = ndi.distance_transform_edt(~wsub, return_indices=True)
            d_in = ndi.distance_transform_edt(wsub)
            sl = (slice(r0 // SS, (r1 - 1) // SS + 1), slice(c0 // SS, (c1 - 1) // SS + 1))
            d_out = d_out[::SS, ::SS] * hs; d_in = d_in[::SS, ::SS] * hs
            izn = iz[::SS, ::SS] + r0; ixn = ix[::SS, ::SS] + c0
            wet = wsub[::SS, ::SS]
            cn = cls_hi[izn, ixn]
            tbn = ndi.map_coordinates(table, [(Z0 + izn * hs - BZ0) / BCELL, (X0 + ixn * hs - BX0) / BCELL], order=1, mode='nearest')
            S = lv_hi[izn, ixn].astype(np.float32); depth = np.zeros_like(S); run = np.ones_like(S)
            for c, (name, bank, dep, rn) in FLOW.items():
                m = cn == c + 1
                S[m] = tbn[m] - bank; depth[m] = dep; run[m] = rn
            for k, name in enumerate(kinds):
                m = cn == 10 + k
                depth[m] = STILL[name][1]; run[m] = STILL[name][2]
            Hs = H[sl]; cs = cover[sl]
            dm = np.maximum(0.0, d_out - hs * 0.5)                      # metres beyond the waterline
            bank_h = np.where(run > 0, S + 0.06 + dm / np.maximum(run, 0.01), 1e9)
            near = (~wet) & (bank_h < Hs)
            Hs[near] = bank_h[near]; cs[near] = COVER['bank']
            bed = S - np.maximum(0.12, depth * np.clip((d_in - hs * 0.5) / np.maximum(depth * 1.2, 0.5), 0.0, 1.0))
            Hs[wet] = np.minimum(Hs[wet], bed[wet]); cs[wet] = COVER['waterbed']

    # ---- streets (stage 3)
    if roads is not None:
        H, cover = grade_streets(H, cover, X0, Z0, xs, zs, n)
    if pads is not None:
        H, cover = level_pads(H, cover, X0, Z0, xs, zs, n)
    if xpads is not None:
        H, cover = level_pads(H, cover, X0, Z0, xs, zs, n, xpads, xtree, force=True)
    H = cover_tunnels(H, X0, Z0, xs, zs, n)
    H, cover = carve_cuts(H, cover, X0, Z0, xs, zs, n)

    out = {}
    for j in range(CHUNK):
        for i in range(CHUNK):
            tx, tz = cx + i, cz + j
            if (tx, tz) not in tileset: continue
            a, b = MARGIN + i * (FN - 1), MARGIN + j * (FN - 1)
            out[(tx, tz)] = (H[b - 1:b + FN + 1, a - 1:a + FN + 1], cover[b - 1:b + FN + 1, a - 1:a + FN + 1])
    return out

def write_tile(tx, tz, h, cov):
    q = np.clip(np.round(h * 100.0), -32000, 32000).astype(np.int32)
    dlt = q.copy()
    dlt[:, 1:] = q[:, 1:] - q[:, :-1]
    dlt[1:, 0] = q[1:, 0] - q[:-1, 0]
    buf = dlt.astype('<i2').tobytes() + cov.astype(np.uint8).tobytes()
    with gzip.GzipFile(os.path.join(OUT, 'tiles', '%d_%d.bin.gz' % (tx, tz)), 'wb', compresslevel=6, mtime=0) as f:
        f.write(buf)
    return len(buf)

def run_chunk(args):
    cx, cz, a = args
    k = 0
    for (tx, tz), (h, cov) in bake_chunk(cx, cz).items():
        if a[0] <= tx <= a[2] and a[1] <= tz <= a[3]:
            write_tile(tx, tz, h, cov); k += 1
    return k

if __name__ == '__main__':
    from multiprocessing import Pool
    a = [int(v) for v in sys.argv[1:5]] if len(sys.argv) >= 5 else [TX0, TZ0, TX1, TZ1]
    os.makedirs(os.path.join(OUT, 'tiles'), exist_ok=True)
    c0x, c0z = (a[0] // CHUNK) * CHUNK, (a[1] // CHUNK) * CHUNK
    jobs = [(cx, cz, a) for cz in range(c0z, a[3] + 1, CHUNK) for cx in range(c0x, a[2] + 1, CHUNK)
            if any((cx + i, cz + j) in tileset for i in range(CHUNK) for j in range(CHUNK))]
    with Pool(max(1, min(int(os.environ.get('WORLD_JOBS', 10)), len(jobs)))) as pool:   # WORLD_JOBS: fewer processes on a busy machine
        ntile = 0
        for i, k in enumerate(pool.imap_unordered(run_chunk, jobs)):
            ntile += k
            if i % 20 == 19: log('chunks', i + 1, '/', len(jobs))
    log('baked', ntile, 'tiles')
