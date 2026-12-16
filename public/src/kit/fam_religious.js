// Places of worship on the construction grid (research: design/research/religious/NOTES.md, plan: design/wip/religious/NOTES.md).
//   relig_mahalla   neighbourhood mosque: hall with a small dome, veranda on the street side, one minaret, service rooms
//   relig_friday    Friday (jome) mosque: white-marble or yellow-brick hall with a women's gallery, portal, two minarets, columns
//   relig_church    Orthodox church: plastered nave, bell tower over the entrance, drum and onion dome, iconostasis
//   relig_kirche    red-brick church with lancet windows, steep roof and a spire (the Catholic and Lutheran churches)
//   relig_prayer    plain prayer house (Protestant congregations, the synagogue)
// Walls, windows, doors, floors, stairs and verandas are grid pieces the player can build with; domes, minarets, portals,
// belfries and the mihrab are custom elements (player: false) placed by the generators.
// Grid frame: +z (row nz-1) is the street side; the mihrab is on the back (-z) wall of the prayer hall.
import { def } from './index.js';
import { M, RNG, hex } from './geo.js';
import { glassTint } from './bld.js';
import { signIndex, signUV } from '../w/kitcanvas.js';
import { defMaterial } from './materials.js';
import { gradeRGB } from './palette.js';
import { CELL, WT, STYLES, PIECES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, glaze, stairCells, HOLES } from './grid.js';
import { partition } from './grid_base.js';

defMaterial('relig_white', { tex: 'painted_plaster_wall', tile: [3, 3], color: [1.55, 1.5, 1.4] });                     // clean white render, ganch trim
defMaterial('relig_carpet', { tex: 'dirty_carpet', tile: [2, 2], color: [8.5, 8.5, 8.5] });                                   // prayer-hall carpet (the plain carpet texture is very dark)
defMaterial('relig_tile', { canvas: 'majolica', tile: [2, 2], color: [1, 1, 1], rough: 0.28, metal: 0 });                 // majolica at wall-tile size (25 cm)

const TAU = Math.PI * 2, PI = Math.PI;
const TIMBER = hex(0x8a5a34).map((v) => v * 2.2), TIMBER_DK = hex(0x5e3a20).map((v) => v * 2.2), WHITE = [1, 1, 1];
const ROOF = [0.62, 0.66, 0.66], STONE = [0.86, 0.84, 0.8], FELT = [0.62, 0.61, 0.58];
const mul3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ------------------------------------------------------------------------------------------------ arches
// Arch outlines, normalised: x from 1 (spring) to 0 (apex), y from 0 to 1. 'pointed' is the four-centred Central Asian arch.
const ARCHES = {
  pointed: [[1, 0], [0.985, 0.2], [0.93, 0.4], [0.82, 0.58], [0.62, 0.75], [0.33, 0.89], [0, 1]],
  round: Array.from({ length: 7 }, (_, i) => [Math.cos(i / 6 * PI / 2), Math.sin(i / 6 * PI / 2)]),
  pointed_lo: [[1, 0], [0.9, 0.48], [0.5, 0.8], [0, 1]],
  round_lo: [[1, 0], [0.87, 0.5], [0.5, 0.87], [0, 1]],
};
// outline of an arch head from the left spring over the apex to the right spring
function archPts(a0, a1, ys, ya, kind = 'pointed') {
  const P = ARCHES[kind], cx = (a0 + a1) / 2, hw = (a1 - a0) / 2, h = ya - ys, out = [];
  for (let i = 0; i < P.length; i++) out.push([cx - P[i][0] * hw, ys + P[i][1] * h]);
  for (let i = P.length - 2; i >= 0; i--) out.push([cx + P[i][0] * hw, ys + P[i][1] * h]);
  return out;
}
// Wall u0..u1 x y0..y1 in facade space (plane z = 0, facing +z) with openings in separate columns:
//   [a0, a1, b0, b1] rectangle, or [a0, a1, b0, ySpring, yApex, kind] arched. o.rev reveal depth, o.revMat / o.revColor reveal lining.
function awall(g, mat, u0, u1, y0, y1, ops = [], o = {}) {
  const color = o.color, rev = o.rev ?? 0.25, rm = o.revMat || mat, rc = o.revMat ? o.revColor : (o.revColor || color);
  const face = (a, b, c, d) => { if (c > a + 1e-4 && d > b + 1e-4) g.box(mat, a, b, -0.01, c, d, 0, { only: 'Z', color }); };
  if (o.flat || !ops.length) { face(u0, y0, u1, y1); return; }
  const list = [...ops].sort((p, q) => p[0] - q[0]); let u = u0;
  for (const op of list) {
    const [a0, a1, b0] = op, arch = op.length > 4, ys = op[3], top = arch ? op[4] : op[3];
    face(u, y0, a0, y1); face(a0, y0, a1, b0); face(a0, top, a1, y1);
    g.box(rm, a0 - 0.02, b0, -rev, a0, ys, 0, { only: 'X', color: rc }); g.box(rm, a1, b0, -rev, a1 + 0.02, ys, 0, { only: 'x', color: rc });
    if (!o.noSill) g.box(rm, a0, b0 - 0.02, -rev, a1, b0, 0, { only: 'Y', color: rc });
    if (!arch) { g.box(rm, a0, top, -rev, a1, top + 0.02, 0, { only: 'y', color: rc }); u = a1; continue; }
    const P = archPts(a0, a1, ys, top, op[5] || 'pointed'), n = P.length, mid = (n - 1) / 2; let s = 0;
    for (let i = 0; i < n - 1; i++) {
      const c = i < mid ? [a0, top] : [a1, top], p = P[i], q = P[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      g.tri(mat, [c[0], c[1], 0], [p[0], p[1], 0], [q[0], q[1], 0], { color, uv: [c, p, q] });                                            // spandrel
      g.quad(rm, [p[0], p[1], 0], [p[0], p[1], -rev], [q[0], q[1], -rev], [q[0], q[1], 0], { color: rc, uv: [[s, 0], [s, rev], [s + l, rev], [s + l, 0]] });   // soffit
      s += l;
    }
    u = a1;
  }
  face(u, y0, u1, y1);
}
// Filled arch-headed shape (glass, tile panel, niche back) in the plane z, facing +z.
function archFill(g, mat, a0, a1, b0, ys, ya, z, o = {}) {
  const color = o.color, cx = (a0 + a1) / 2, P = archPts(a0, a1, ys, ya, o.kind || 'pointed');
  if (ys > b0) g.quad(mat, [a0, b0, z], [a1, b0, z], [a1, ys, z], [a0, ys, z], { color, uv: [[a0, b0], [a1, b0], [a1, ys], [a0, ys]] });
  for (let i = 0; i < P.length - 1; i++) g.tri(mat, [cx, ys, z], [P[i + 1][0], P[i + 1][1], z], [P[i][0], P[i][1], z], { color, uv: [[cx, ys], P[i + 1], P[i]] });
}
// Panjara: a pierced lattice screen of crossing diagonal strips filling an arch-headed opening, in the plane z.
function panjara(g, a0, a1, b0, ys, ya, z, o = {}) {
  const sp = o.sp ?? 0.3, hw = (o.w ?? 0.05) / 2, color = o.color || [1.5, 1.45, 1.3], mat = o.mat || 'frame';
  const poly = [[a0, b0], [a1, b0], ...archPts(a0, a1, ys, ya, o.kind || 'pointed').reverse()];
  const cx = (a0 + a1) / 2, cy = (b0 + ya) / 2, ext = (a1 - a0 + ya - b0);
  for (const d of [[0.7071, 0.7071], [-0.7071, 0.7071]]) {
    const e = [d[1], -d[0]]; const nk = Math.ceil(ext / sp);
    for (let k = -nk; k <= nk; k++) {
      const p0 = [cx + e[0] * k * sp, cy + e[1] * k * sp]; let t0 = -1e9, t1 = 1e9;
      for (let i = 0; i < poly.length; i++) {
        const A = poly[i], B = poly[(i + 1) % poly.length], nx = -(B[1] - A[1]), ny = B[0] - A[0];
        const f0 = nx * (p0[0] - A[0]) + ny * (p0[1] - A[1]), fd = nx * d[0] + ny * d[1];
        if (Math.abs(fd) < 1e-9) { if (f0 < 0) { t0 = 1; t1 = 0; } } else if (fd > 0) t0 = Math.max(t0, -f0 / fd); else t1 = Math.min(t1, -f0 / fd);
      }
      if (t1 - t0 < 0.08) continue;
      const P = (t, s) => [p0[0] + d[0] * t + e[0] * s, p0[1] + d[1] * t + e[1] * s, z];
      g.quad(mat, P(t0, hw), P(t1, hw), P(t1, -hw), P(t0, -hw), { color });
    }
  }
}
function sign(g, word, u0, y0, w, z, h = w / 4) { const [a, b, c, d] = signUV(signIndex(word)); g.quad('sign', [u0, y0, z], [u0 + w, y0, z], [u0 + w, y0 + h, z], [u0, y0 + h, z], { uv: [[a, b], [c, b], [c, d], [a, d]] }); }
const ngon = (r, n, rot = 0, sx = 1, sz = 1) => Array.from({ length: n }, (_, i) => [Math.cos(rot + i / n * TAU) * r * sx, Math.sin(rot + i / n * TAU) * r * sz]);

// ------------------------------------------------------------------------------------------------ domes, finials, columns
const DOME_TINT = [1.12, 1.0, 0.98];                     // glazed dome tiles a little greyer than the raw turquoise (accent, not a beacon)
const DOME_PROF = [[1.0, 0], [1.06, 0.14], [1.075, 0.3], [1.035, 0.5], [0.93, 0.7], [0.76, 0.9], [0.52, 1.07], [0.26, 1.19], [0, 1.26]];
const ONION_PROF = [[0.6, 0], [0.8, 0.1], [0.97, 0.3], [1.0, 0.5], [0.92, 0.75], [0.7, 1.0], [0.44, 1.2], [0.22, 1.4], [0.08, 1.62], [0, 1.9]];
function profAt(P, t) { const i = Math.min(P.length - 2, Math.max(0, Math.floor(t))), f = Math.min(1, Math.max(0, t - i)); return [P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f]; }
// Ribbed (melon) dome: `ribs` convex lobes around the axis, each `rs` segments wide, real geometry with a crease between lobes.
// lod > 0 or ribs = 0: a plain surface of revolution with the same outline.
function ribDome(g, mat, x, z, y, R, o = {}) {
  const prof0 = o.prof || DOME_PROF, prof = o.coarse ? prof0.filter((_, i) => i % 2 === 0 || i === prof0.length - 1) : prof0, color = o.color || WHITE, ribs = o.ribs || 0, rs = o.rs || 3, amp = o.amp ?? 0.075;
  if (o.lod || !ribs) { g.lathe(mat, x, z, prof.filter((_, i) => !o.lod || i % 2 === 0 || i === prof.length - 1).map(([r, h]) => [r * R * (ribs ? 1 - amp * 0.4 : 1), y + h * R]), { seg: o.lod ? 10 : (o.seg || 16), color }); return; }
  const buf = g._buf(mat), n = prof.length, da = TAU / ribs;
  const pos = (k, f, t) => {
    const [pr, ph] = profAt(prof, t), th = (k + f) * da, r = pr * R * (1 - amp * (1 - Math.sin(PI * f)));
    return [Math.cos(th) * r, ph * R, Math.sin(th) * r];
  };
  let vlen = 0; const rows = [];
  for (let j = 0; j < n; j++) {
    if (j) vlen += Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]) * R;
    const row = [];
    for (let k = 0; k < ribs; k++) for (let i = 0; i <= rs; i++) {
      const f = i / rs, p = pos(k, f, j), f0 = Math.max(0.001, f - 0.03), f1 = Math.min(0.999, f + 0.03), t0 = Math.max(0, j - 0.5), t1 = Math.min(n - 1, j + 0.5);
      const a = pos(k, f0, j), b = pos(k, f1, j), c = pos(k, f, t0), d = pos(k, f, t1);
      const dt = [d[0] - c[0], d[1] - c[1], d[2] - c[2]], dh = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      let nx = dt[1] * dh[2] - dt[2] * dh[1], ny = dt[2] * dh[0] - dt[0] * dh[2], nz = dt[0] * dh[1] - dt[1] * dh[0]; const l = Math.hypot(nx, ny, nz);
      if (l < 1e-9) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; }
      row.push(g._v(buf, x + p[0], y + p[1], z + p[2], nx, ny, nz, (k + f) * da * R, vlen, color));
    }
    rows.push(row);
  }
  for (let j = 0; j < n - 1; j++) for (let k = 0; k < ribs; k++) for (let i = 0; i < rs; i++) {
    const q = k * (rs + 1) + i, a = rows[j][q], b = rows[j + 1][q], c = rows[j][q + 1], d = rows[j + 1][q + 1];
    g._tri(buf, a, b, d); if (j < n - 2) g._tri(buf, a, d, c); else g._tri(buf, a, b, c);
  }
}
// Gilded finial: stacked balls and a spike, optionally a crescent (o.moon) or a three-bar cross (o.cross). s = overall scale (height about 2 s).
function finial(g, x, y, z, s, o = {}) {
  if (o.lod) { g.cyl('gold', x, z, y, y + 1.9 * s, 0.14 * s, 0.02, { seg: 4 }); return; }
  g.lathe('gold', x, z, [[0.06, 0], [0.3, 0.16], [0.3, 0.34], [0.07, 0.5], [0.07, 0.62], [0.2, 0.76], [0.2, 0.9], [0.05, 1.04], [0.03, o.moon || o.cross ? 1.35 : 1.95]].map(([r, h]) => [r * s, y + h * s]), { seg: 6 });
  if (o.moon) {
    const cy = y + 1.72 * s, n = 7;
    for (let i = 0; i < n; i++) {
      const a0 = (200 - 30 + i * (200 / n) + 0) * PI / 180 - PI * 0.5 + PI * 0.555, a1 = a0 + (200 / n) * PI / 180;
      const w0 = Math.sin(i / n * PI) * 0.09 * s, w1 = Math.sin((i + 1) / n * PI) * 0.09 * s, r = 0.34 * s;
      const p = (a, rr) => [x + Math.cos(a) * rr, cy + Math.sin(a) * rr, z];
      g.quad('gold', p(a0, r + w0), p(a1, r + w1), p(a1, r - w1), p(a0, r - w0), { double: true });
    }
  }
  if (o.cross) {
    const t = 0.045 * s, b = (x0, y0, x1, y1) => g.box('gold', x + x0 * s, y + y0 * s, z - t, x + x1 * s, y + y1 * s, z + t);
    b(-0.045, 1.0, 0.045, 2.5); b(-0.42, 1.95, 0.42, 2.04); b(-0.22, 2.24, 0.22, 2.32);
    g.quad('gold', [x - 0.24 * s, y + 1.52 * s, z], [x + 0.24 * s, y + 1.36 * s, z], [x + 0.24 * s, y + 1.44 * s, z], [x - 0.24 * s, y + 1.6 * s, z], { double: true });
  }
}
// Timber veranda column: stone plinth, bulbous carved base, tapering shaft, flared capital and a square abacus.
function column(g, lod, x, z, y0, h, r, col = TIMBER) {
  if (lod) { g.cyl('planks', x, z, y0, y0 + h, r * 1.15, r * 0.9, { seg: 4, color: col }); return; }
  g.box('marble', x - r * 2, y0, z - r * 2, x + r * 2, y0 + 0.2, z + r * 2, { skip: 'y', color: STONE });
  const P = [[1.25, 0.2], [1.25, 0.34], [0.9, 0.4], [1.42, 0.62], [1.48, 0.8], [1.12, 1.06], [0.86, 1.2], [1.1, 1.3], [1.0, 1.5], [0.8, h - 0.62], [0.95, h - 0.56], [1.55, h - 0.2], [1.55, h - 0.1]];
  g.lathe('planks', x, z, P.map(([k, y]) => [k * r, y0 + y]), { seg: 6, color: col });
  g.box('planks', x - r * 1.9, y0 + h - 0.1, z - r * 1.9, x + r * 1.9, y0 + h, z + r * 1.9, { skip: 'Y', color: mul3(col, 0.85) });
}

// ------------------------------------------------------------------------------------------------ minaret
// Round brick minaret: octagonal base, tapering shaft with tile bands, corbelled gallery, open lantern, ribbed dome, gilded finial.
function minaret(g, lod, x, z, r, h, o = {}) {
  const skin = o.skin || 'brick_yellow', seg = lod ? 8 : (o.seg || 16), col = o.color;
  g.push(M.translate(x, 0, z));
  const bh = Math.min(4.4, h * 0.19), br = r * 1.3, yg = h * 0.735, rt = r * 0.84, yl = yg + Math.max(1.9, h * 0.105), rd = rt * 1.02;
  g.prism('marble', ngon(br + 0.12, 8, PI / 8), 0, 0.75, { caps: 't', color: STONE });
  g.prism(skin, ngon(br, 8, PI / 8), 0.75, bh, { caps: 't', color: col });
  if (!lod) {
    const fw = br * Math.sin(PI / 8) * 2, ap = br * Math.cos(PI / 8);
    for (let i = 0; i < 8; i++) { g.push(M.rotY(i * PI / 4)); archFill(g, 'relig_tile', -fw * 0.32, fw * 0.32, 1.25, bh - 1.3, bh - 0.55, ap + 0.03); g.pop(); }
    g.prism('relig_tile', ngon(br + 0.05, 8, PI / 8), bh - 0.36, bh - 0.06, {});
  }
  const rAt = (y) => r + (rt - r) * (y - bh) / (yg - 1.2 - bh);
  g.lathe(skin, 0, 0, [[r * 1.12, bh], [r, bh + 0.35], [rt, yg - 1.2]], { seg, color: col });
  const bands = lod ? [0.52] : [0.16, 0.52, 0.86];
  for (const f of bands) {
    const ya = bh + (yg - 1.2 - bh) * f, bw = lod ? 1.6 : 0.95;
    g.lathe('relig_tile', 0, 0, [[rAt(ya) + 0.005, ya - 0.1], [rAt(ya) + 0.05, ya], [rAt(ya + bw) + 0.05, ya + bw], [rAt(ya + bw) + 0.005, ya + bw + 0.1]], { seg });
  }
  // corbelled gallery
  g.lathe(skin, 0, 0, lod ? [[rt, yg - 1.2], [rt * 1.36, yg], [rt * 1.36, yg + 0.9], [rt * 0.6, yg + 0.9]] : [[rt, yg - 1.2], [rt * 1.1, yg - 0.95], [rt * 1.1, yg - 0.75], [rt * 1.24, yg - 0.5], [rt * 1.24, yg - 0.32], [rt * 1.4, yg - 0.06], [rt * 1.4, yg + 0.1], [rt * 0.5, yg + 0.1]], { seg, color: col });
  if (!lod) {
    g.lathe('relig_tile', 0, 0, [[rt * 1.115, yg - 0.94], [rt * 1.115, yg - 0.76]], { seg });
    g.lathe('relig_white', 0, 0, [[rt * 1.36, yg + 0.1], [rt * 1.36, yg + 0.92], [rt * 1.42, yg + 0.92], [rt * 1.42, yg + 1.0], [rt * 1.28, yg + 1.0], [rt * 1.28, yg + 0.1]], { seg });
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * PI / 4; g.cyl(skin, Math.cos(a) * rt * 0.98, Math.sin(a) * rt * 0.98, yg + 0.1, yl, 0.12, 0.12, { seg: 5, color: col }); }
    for (let i = 0; i < 8; i++) {                                       // pointed arches between the lantern posts
      g.push(M.rotY(i * PI / 4)); const hw = rt * 0.98 * Math.sin(PI / 8), ap = rt * 0.98 * Math.cos(PI / 8), P = archPts(-hw, hw, yl - 0.75, yl - 0.1, 'pointed_lo');
      for (let k = 0; k < P.length - 1; k++) { const c = k < 3 ? [-hw, yl] : [hw, yl]; g.tri(skin, [c[0], c[1], ap], [P[k][0], P[k][1], ap], [P[k + 1][0], P[k + 1][1], ap], { color: col, double: true }); }
      g.pop();
    }
  }
  g.cyl(lod ? 'metal_dark' : skin, 0, 0, yg + 0.1, yl, rt * (lod ? 0.9 : 0.5), rt * (lod ? 0.9 : 0.5), { seg: lod ? 8 : 8, color: lod ? undefined : mul3(col || WHITE, 0.55) });
  g.lathe(skin, 0, 0, [[rt * 0.5, yl - 0.12], [rt * 1.08, yl - 0.12], [rt * 1.08, yl + 0.1], [rt * 1.24, yl + 0.2], [rt * 1.24, yl + 0.32], [rd, yl + 0.4]].slice(lod ? 1 : 0), { seg, color: col });
  ribDome(g, 'dome_tile', 0, 0, yl + 0.4, rd, { ribs: 12, rs: 2, lod, amp: 0.09, coarse: true });
  finial(g, 0, yl + 0.4 + 1.24 * rd, 0, Math.max(0.5, (h - (yl + 0.4 + 1.24 * rd)) / 1.95), { lod, moon: !o.plain });
  g.pop();
}

// ------------------------------------------------------------------------------------------------ mosque pieces

// Pishtaq: the tall entrance portal. Facade space, centred on u = 0, front plane z = 0, platform floor at yf, total height ph, depth pd.
function pishtaq(g, lod, R, skin, pw, ph, pd, yf, o = {}) {
  const col = o.color, iw = pw * 0.54, fr = Math.min(0.55, pw * 0.07), yAp = ph - 2.25, ySp = yAp - iw * 0.62, id = pd - 0.09, r1t = ph - 1.75;
  const sx0 = -pw / 2 + 0.45, sx1 = -iw / 2 - fr - 0.4;                     // inset tile strip on each pylon
  g.box(skin, -pw / 2, yf, -pd, pw / 2, ph, 0, { only: 'xXz', color: col });
  const ops = [[-iw / 2 - fr, iw / 2 + fr, yf, r1t]]; if (sx1 - sx0 > 0.35) ops.push([sx0, sx1, yf + 1.3, r1t], [-sx1, -sx0, yf + 1.3, r1t]);
  awall(g, skin, -pw / 2, pw / 2, yf, ph, ops, { rev: 0.09, flat: lod > 0, color: col, noSill: true });
  const zl = lod ? 0.012 : -0.09;
  if (sx1 - sx0 > 0.35) for (const s of [-1, 1]) g.box('relig_tile', Math.min(s * sx0, s * sx1), yf + 1.3, zl - 0.01, Math.max(s * sx0, s * sx1), r1t, zl, { only: 'Z' });
  g.box('relig_tile', -pw / 2 + 0.3, ph - 1.42, 0, pw / 2 - 0.3, ph - 0.5, 0.04, { only: lod ? 'Z' : 'Zy' });                  // band over the arch
  g.box('relig_white', -pw / 2 - 0.14, ph - 0.3, -pd - 0.14, pw / 2 + 0.14, ph, 0.14, {});                                  // cornice
  const dw = Math.min(2.4, iw * 0.5), dh = Math.min(3.0, (ySp - yf) * 0.8), zb = zl - id;
  if (lod) {
    g.box('majolica', -iw / 2 - fr, yf, 0, iw / 2 + fr, r1t, 0.012, { only: 'Z' });
    archFill(g, 'relig_white', -iw / 2, iw / 2, yf, ySp, yAp, 0.02, { kind: 'pointed_lo', color: [0.55, 0.55, 0.57] });
    g.box('planks', -dw / 2, yf, 0.02, dw / 2, yf + dh, 0.03, { only: 'Z', color: TIMBER_DK });
  } else {
    g.push(M.translate(0, 0, zl));
    awall(g, 'majolica', -iw / 2 - fr, iw / 2 + fr, yf, r1t, [[-iw / 2, iw / 2, yf, ySp, yAp, 'pointed']], { rev: id, revMat: 'relig_white', noSill: true });
    g.pop();
    g.box('marble', -iw / 2, yf - 0.02, zb, iw / 2, yf, zl, { only: 'Y', color: STONE });
    if (o.backFrom != null) { g.push(M.translate(0, 0, zb)); if (yAp > o.backFrom) awall(g, 'relig_white', -iw / 2, iw / 2, o.backFrom, yAp, [], { color: [1, 1, 1] }); g.pop(); }
    else {
    // back of the iwan: door in a tile surround, tile tympanum above
    g.push(M.translate(0, 0, zb));
    awall(g, 'relig_white', -iw / 2, iw / 2, yf, yAp, [[-dw / 2, dw / 2, yf, yf + dh]], { rev: 0.22, noSill: true });
    g.box('planks', -dw / 2, yf, -0.2, dw / 2, yf + dh, -0.18, { only: 'Z', color: TIMBER_DK });
    for (const s of [-1, 1]) {                                            // carved door leaves: raised panels and a centre stile
      const a = s < 0 ? -dw / 2 + 0.12 : 0.08, b = s < 0 ? -0.08 : dw / 2 - 0.12;
      for (const [p0, p1] of [[0.15, 0.3], [0.36, 0.62], [0.68, 0.93]]) g.box('planks', a, yf + dh * p0, -0.18, b, yf + dh * p1, -0.14, { skip: 'z', color: TIMBER });
    }
    g.box('gold', -0.07, yf + dh * 0.46, -0.14, 0.07, yf + dh * 0.5, -0.1, {});
    const t = 0.32; g.box('relig_tile', -dw / 2 - t, yf, 0, -dw / 2, yf + dh + t, 0.04, { skip: 'zy' }); g.box('relig_tile', dw / 2, yf, 0, dw / 2 + t, yf + dh + t, 0.04, { skip: 'zy' }); g.box('relig_tile', -dw / 2, yf + dh, 0, dw / 2, yf + dh + t, 0.04, { skip: 'z' });
    sign(g, 'MASJID', -dw / 2, yf + dh + t + 0.12, dw, 0.05);
    const ty = yf + dh + t + 0.3 + dw / 4, tw = Math.min(iw * 0.36, dw / 2 + t);
    if (yAp - ty > 1.6) { archFill(g, 'majolica', -tw, tw, ty, ty + (yAp - ty) * 0.3, ty + (yAp - ty) * 0.72, 0.03); panjara(g, -tw * 0.6, tw * 0.6, ty + 0.15, ty + (yAp - ty) * 0.28, ty + (yAp - ty) * 0.6, 0.05, { sp: 0.22, w: 0.04 }); }
    g.pop();
    }
  }
  // corner shafts (guldasta) with small turquoise caps
  for (const s of [-1, 1]) {
    g.cyl(skin, s * pw / 2, 0, yf, ph + 0.25, 0.3, 0.3, { seg: lod ? 5 : 8, color: col });
    if (!lod) { g.cyl('relig_tile', s * pw / 2, 0, ph - 1.42, ph - 0.5, 0.33, 0.33, { seg: 8 }); }
    g.lathe('dome_tile', s * pw / 2, 0, [[0.36, ph + 0.25], [0.42, ph + 0.45], [0.36, ph + 0.75], [0.16, ph + 1.02], [0, ph + 1.15]], { seg: lod ? 5 : 8 });
    if (!lod) g.cyl('gold', s * pw / 2, 0, ph + 1.12, ph + 1.6, 0.05, 0.01, { seg: 4 });
  }
}

// Drum and ribbed dome standing on the roof at (x, z), roof level y, dome radius Rd.
function domeOnDrum(g, lod, x, z, y, Rd, skin, o = {}) {
  const bh = o.bh ?? Rd * 0.22, dh = o.dh ?? Rd * 0.6, y1 = y + bh, y2 = y1 + dh, col = o.color;
  g.prism(skin, ngon(Rd * 1.3, 8, PI / 8), y, y1, { caps: 't', color: col });
  const seg = lod ? 10 : Math.min(20, o.ribs || 16);
  g.lathe('majolica', 0, 0, [[Rd * 1.04, y1], [Rd * 1.04, y2 - 0.28]], { seg, ur: Rd * 1.04 });
  g.lathe('relig_white', 0, 0, [[Rd * 1.04, y2 - 0.28], [Rd * 1.13, y2 - 0.16], [Rd * 1.13, y2], [Rd, y2]], { seg });
  if (!lod && o.windows) for (let i = 0; i < o.windows; i++) {
    g.push(M.rotY((i + 0.5) * TAU / o.windows)); const hw = Math.min(0.42, Rd * 0.11), ap = Rd * 1.04;
    archFill(g, 'relig_white', -hw - 0.14, hw + 0.14, y1 + 0.22, y2 - 0.95 - hw, y2 - 0.42, ap + 0.025);
    archFill(g, 'glass', -hw, hw, y1 + 0.36, y2 - 0.95 - hw, y2 - 0.56, ap + 0.05); g.pop();
  }
  ribDome(g, 'dome_tile', 0, 0, y2, Rd, { ribs: o.ribs || 20, rs: o.rs || 3, lod, coarse: o.coarse, color: o.domeTint || DOME_TINT });
  finial(g, 0, y2 + 1.25 * Rd, 0, o.fs || Math.max(0.55, Rd * 0.3), { lod, moon: true });
}

// Moulded band around an arch-headed opening (archivolt and jamb strips), proud of the wall at z.
function archBand(g, mat, a0, a1, b0, ys, ya, z, w, o = {}) {
  const P = archPts(a0, a1, ys, ya, o.kind || 'round'), cx = (a0 + a1) / 2, color = o.color;
  const Q = P.map(([x, y]) => { const dx = x - cx, dy = y - ys, l = Math.hypot(dx, dy) || 1; return [x + dx / l * w, y + dy / l * w]; });
  for (let i = 0; i < P.length - 1; i++) g.quad(mat, [P[i][0], P[i][1], z], [P[i + 1][0], P[i + 1][1], z], [Q[i + 1][0], Q[i + 1][1], z], [Q[i][0], Q[i][1], z], { color });
  if (ys > b0) { g.box(mat, a0 - w, b0, z - 0.01, a0, ys, z, { only: 'Z', color }); g.box(mat, a1, b0, z - 0.01, a1 + w, ys, z, { only: 'Z', color }); }
}
// Flat-faced pyramid / frustum roof on a regular n-gon.
function pyramid(g, mat, x, z, y0, y1, r0, r1, n, rot, color, sx = 1, sz = 1) {
  const a = ngon(r0, n, rot, sx, sz), b = ngon(r1, n, rot, sx, sz);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; g.quad(mat, [x + a[j][0], y0, z + a[j][1]], [x + a[i][0], y0, z + a[i][1]], [x + b[i][0], y1, z + b[i][1]], [x + b[j][0], y1, z + b[j][1]], { color }); }
}

const GRANITE = [0.42, 0.4, 0.4];
ARCHES.lancet = [[1, 0], [0.96, 0.3], [0.85, 0.57], [0.66, 0.79], [0.37, 0.94], [0, 1]];
ARCHES.lancet_lo = [[1, 0], [0.75, 0.6], [0, 1]];

// ================================================================================================ construction-grid pieces
// Edge-frame helpers: x 0..CELL along the edge, y up, wall centred on z = 0, outside face at z = +WT/2.
const archKind = (S, lod) => (S.archKind === 'round' ? (lod ? 'round_lo' : 'round') : S.archKind === 'lancet' ? (lod ? 'lancet_lo' : 'lancet') : (lod ? 'pointed_lo' : 'pointed'));
const headH = (kind, hw) => (kind.startsWith('round') ? hw : kind.startsWith('lancet') ? hw * 2.1 : hw * 1.45);
// Face over the rectangle X0..X1 x Y0..Y1 in the plane z minus an arch-headed opening op = [a0, a1, b0, ys, ya, kind] (null = no opening).
// dir +1 faces +z, -1 faces -z. UVs in metres, offset by uvo.
function archFace(g, mat, color, X0, X1, Y0, Y1, op, z, dir = 1, uvo = [0, 0]) {
  const rect = (a, b, c, d) => { if (c - a < 1e-4 || d - b < 1e-4) return; if (dir > 0) g.box(mat, a, b, z - 0.01, c, d, z, { only: 'Z', color, uvo }); else g.box(mat, a, b, z, c, d, z + 0.01, { only: 'z', color, uvo }); };
  if (!op) { rect(X0, Y0, X1, Y1); return; }
  const [a0, a1, b0, ys, ya, kind] = op;
  rect(X0, Y0, a0, Y1); rect(a1, Y0, X1, Y1); rect(a0, Y0, a1, b0); rect(a0, ya, a1, Y1);
  const P = archPts(a0, a1, ys, ya, kind), n = P.length, mid = (n - 1) / 2;
  const uv = (p) => [(dir > 0 ? p[0] : -p[0]) + uvo[0], p[1] + uvo[1]];
  for (let i = 0; i < n - 1; i++) {
    const c = i < mid ? [a0, ya] : [a1, ya], p = P[i], q = P[i + 1], A = [c[0], c[1], z], B = [p[0], p[1], z], C = [q[0], q[1], z];
    if (dir > 0) g.tri(mat, A, B, C, { color, uv: [uv(c), uv(p), uv(q)] }); else g.tri(mat, A, C, B, { color, uv: [uv(c), uv(q), uv(p)] });
  }
}
// Jambs and arch soffit of an opening between the planes zA (front) and zB (back).
function archSoffit(g, mat, color, op, zA, zB) {
  const [a0, a1, b0, ys, ya, kind] = op;
  if (ys > b0 + 1e-4) { g.box(mat, a0 - 0.02, b0, zB, a0, ys, zA, { only: 'X', color }); g.box(mat, a1, b0, zB, a1 + 0.02, ys, zA, { only: 'x', color }); }
  const P = archPts(a0, a1, ys, ya, kind); let s = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const p = P[i], q = P[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    g.quad(mat, [p[0], p[1], zA], [p[0], p[1], zB], [q[0], q[1], zB], [q[0], q[1], zA], { color, uv: [[s, zA], [s, zB], [s + l, zB], [s + l, zA]] }); s += l;
  }
}
// A whole wall piece with one arch-headed hole (o.depth < WT: a blind niche of that depth). Handles plinth, both faces, reveals; flat at lod > 0.
function archSlab(g, lod, c, op, o = {}) {
  const S = c.style, h = c.h, zf = WT / 2, zb = -WT / 2, fm = c.outside ? S.ext : S.int, ft = c.outside ? S.extTint : S.intTint, uvo = [c.u0 || 0, c.v0 || 0];
  const plH = c.outside && c.ground && S.plinth ? Math.min(S.plinthH, h) : 0;
  if (plH) { const pb = (a, b) => g.box(S.plinth, a, 0, zf, b, plH, zf + 0.025, { only: lod ? 'Z' : 'ZY', color: S.plinthTint, uvo }); if (op[2] >= plH || lod) pb(0, CELL); else { pb(0, op[0]); pb(op[1], CELL); } }
  archFace(g, fm, ft, 0, CELL, plH, h, lod ? null : op, zf, 1, uvo);
  if (!lod || !c.outside) { if (o.depth) g.box(S.int, 0, 0, zb, CELL, h, zb + 0.01, { only: 'z', color: S.intTint }); else archFace(g, S.int, S.intTint, 0, CELL, 0, h, lod ? null : op, zb, -1); }
  if (lod) return;
  if (o.depth) archSoffit(g, o.revMat || fm, o.revCol || ft, op, zf, zf - o.depth);
  else { const zg = zf - (S.reveal ?? 0.13); archSoffit(g, fm, ft, op, zf, zg); archSoffit(g, S.int, S.intTint, op, zg, zb); }
  if (op[2] > 0.01) g.box(o.depth ? fm : S.int, op[0], op[2] - 0.02, zf - (o.depth || WT), op[1], op[2], zf, { only: 'Y', color: o.depth ? ft : S.intTint });
}
// Surround of an arched opening on the outside face: style.relTile 0 = white archivolt band, 1 = rectangular tile frame,
// 2 = tile panel over the whole piece between narrow strips.
function surround(g, lod, c, op, o = {}) {
  if (!c.outside) return; const S = c.style, t = S.relTile || 0, z = WT / 2 + 0.025, [a0, a1, b0, ys, ya] = op;
  if (t === 0) {
    if (lod) return; const w = 0.13, P = archPts(a0, a1, ys, ya, op[5]), cx = (a0 + a1) / 2, col = S.trimTint, m = S.trim;
    const Q = P.map(([x, y]) => { const dx = x - cx, dy = Math.max(0, y - ys), l = Math.hypot(dx, dy) || 1; return [x + dx / l * w, y + dy / l * w]; });
    for (let i = 0; i < P.length - 1; i++) g.quad(m, [P[i][0], P[i][1], z], [P[i + 1][0], P[i + 1][1], z], [Q[i + 1][0], Q[i + 1][1], z], [Q[i][0], Q[i][1], z], { color: col });
    const yb = b0 > 0.05 ? b0 : (c.ground ? S.plinthH : 0); if (ys > yb) { g.box(m, a0 - w, yb, WT / 2, a0, ys, z, { only: 'Zx', color: col }); g.box(m, a1, yb, WT / 2, a1 + w, ys, z, { only: 'ZX', color: col }); }
    return;
  }
  const plH = c.ground ? (S.plinthH || 0) : 0;
  const X0 = t === 2 ? 0.1 : a0 - 0.17, X1 = t === 2 ? CELL - 0.1 : a1 + 0.17;
  const Y0 = t === 2 ? plH + 0.3 : (b0 > 0.05 ? b0 - 0.17 : plH), Y1 = t === 2 ? Math.max(ya + 0.3, Math.min(c.h - 0.55, o.top ?? 99)) : ya + 0.25;
  if (lod) { g.box('relig_tile', X0, Y0, z - 0.01, X1, Y1, z, { only: 'Z' }); return; }
  archFace(g, 'relig_tile', WHITE, X0, X1, Math.min(Y0, b0 > 0.05 ? b0 : Y0), Y1, op, z, 1);
  g.box('relig_tile', X0, Y0, WT / 2, X1, Y1, z, { only: 'xXY' });
}

// ---- wall pieces (player pieces: they work in any style)
// Arched window with a lattice (or a mullion where the style has none). c.opt.top caps the apex height (under a veranda roof).
defPiece('relig_arch_win', { open: 'window' }, (g, lod, c) => {
  const S = c.style, h = c.h, tall = h >= 4.4, hw = tall ? 0.42 : 0.36, kind = archKind(S, lod);
  const top = Math.min(h - (tall ? 0.8 : 0.45), c.opt?.top ?? 99), b0 = tall ? Math.max(0.9, Math.min(1.3, top - 2.6)) : 0.95;
  const op = [CELL / 2 - hw, CELL / 2 + hw, b0, Math.max(b0 + 0.3, top - headH(kind, hw)), top, kind];
  HOLES.push([op[0], op[1], op[2], op[4]]);
  archSlab(g, lod, c, op); surround(g, lod, c, op, { top: c.opt?.top });
  const R = c.R, glass = R.chance(S.glassLit ?? 0.08) ? 'glass_lit' : 'glass', zg = WT / 2 - (S.reveal ?? 0.13);
  if (lod) { archFill(g, glass, op[0], op[1], op[2], op[3], op[4], WT / 2 + 0.035, { kind, color: glassTint(R) }); return; }
  archFill(g, glass, op[0], op[1], op[2], op[3], op[4], zg, { kind, color: glassTint(R) });
  archFill(g, 'glass_in', op[0], op[1], op[2], op[3], op[4], zg - 0.01, { kind, dir: -1, color: [0.6, 0.62, 0.62] });
  if (S.lattice) panjara(g, op[0], op[1], op[2], op[3], op[4], zg + 0.05, { sp: 0.26, w: 0.045, color: S.lattice, kind });
  else { const fc = S.frames[0]; g.box('frame', CELL / 2 - 0.03, b0, zg, CELL / 2 + 0.03, top - 0.05, zg + 0.05, { skip: 'z', color: fc }); g.box('frame', op[0], op[3] - 0.03, zg, op[1], op[3] + 0.03, zg + 0.05, { skip: 'z', color: fc }); }
  if (c.outside) g.box('marble', op[0] - 0.08, b0 - 0.07, WT / 2 - 0.02, op[1] + 0.08, b0, WT / 2 + 0.07, { skip: 'z', color: STONE });
});
// Blind arched niche, tile-backed in tiled styles.
defPiece('relig_niche', {}, (g, lod, c) => {
  const S = c.style, hw = 0.45, kind = archKind(S, lod), top = Math.min(c.h - 0.5, c.opt?.top ?? 99), b0 = (c.ground && c.outside ? S.plinthH || 0 : 0) + 0.3;
  const op = [CELL / 2 - hw, CELL / 2 + hw, b0, Math.max(b0 + 0.3, top - headH(kind, hw)), top, kind];
  archSlab(g, lod, c, op, { depth: 0.12 });
  const t = c.outside ? S.relTile || 0 : 0, m = t ? 'relig_tile' : (c.outside ? S.ext : S.int), col = t ? WHITE : mul3(c.outside ? S.extTint : S.intTint, 0.86);
  archFill(g, m, op[0], op[1], op[2], op[3], op[4], lod ? WT / 2 + 0.02 : WT / 2 - 0.12, { kind, color: col });
  if (t === 2) surround(g, lod, c, op, { top: c.opt?.top }); else if (t === 0) surround(g, lod, c, op);
});
// Arched doorway: opening to 2.25 m, timber frame, lattice or glass in the arch head.
// The leaf is a doors.js 'wood' leaf (varnished: colour 2) up to the springing of the arch; the piece's timber frame stands round it.
defPiece('relig_arch_door', { open: 'door', door: [0.28, 1.22], leafLook: (c) => ({ look: 'wood', h: Math.round((Math.min(2.25, Math.min(c.h - 0.15, 2.9) - 0.45) - 0.12) * 100) / 100, frame: false, ci: 2 }) }, (g, lod, c) => {
  const S = c.style, kind = archKind(S, lod), ya = Math.min(c.h - 0.15, 2.9), ys = Math.min(2.25, ya - 0.45), op = [0.2, 1.3, 0, ys, ya, kind];
  archSlab(g, lod, c, op); surround(g, lod, c, op, { top: c.opt?.top });
  if (lod) { archFill(g, 'planks', 0.2, 1.3, ys, ys, ya, WT / 2 + 0.035, { kind, color: mul3(TIMBER_DK, 0.5) }); return; }
  const f = (a, b, d, e) => g.box('planks', a, b, -0.07, d, e, 0.07, { skip: 'yY', color: TIMBER_DK });
  f(0.2, 0, 0.28, ys); f(1.22, 0, 1.3, ys); f(0.2, ys - 0.12, 1.3, ys);
  archFill(g, 'glass', 0.2, 1.3, ys, ys, ya, -0.03, { kind, color: [0.5, 0.5, 0.5] });
  if (S.lattice) panjara(g, 0.2, 1.3, ys, ys, ya, 0.02, { sp: 0.2, w: 0.04, color: S.lattice, kind });
  if (c.outside) g.box('marble', 0.1, -0.03, WT / 2 - 0.05, 1.4, 0.03, WT / 2 + 0.2, { skip: 'yz', color: STONE });
});
// Wall with a framed majolica panel (between narrow pilaster strips, so a run of them reads as an arcade of panels).
defPiece('relig_tile_panel', {}, (g, lod, c) => {
  wallSlab(g, lod, c); if (!c.outside) return;
  const S = c.style, y0 = Math.max(0.9, (c.ground ? S.plinthH || 0 : 0) + 0.35), y1 = Math.min(c.h - 0.6, c.opt?.top ?? 99), z = WT / 2;
  if (y1 - y0 < 0.6) return;
  if (lod) { g.box('relig_tile', 0.12, y0, z, CELL - 0.12, y1, z + 0.03, { only: 'Z' }); return; }
  g.box('relig_tile', 0.12, y0, z, CELL - 0.12, y1, z + 0.03, { skip: 'z' });
  const m = S.trim, col = S.trimTint, w = 0.07, zt = z + 0.05;
  g.box(m, 0.12 - w, y0 - w, z, 0.12, y1 + w, zt, { skip: 'zy', color: col }); g.box(m, CELL - 0.12, y0 - w, z, CELL - 0.12 + w, y1 + w, zt, { skip: 'zy', color: col });
  g.box(m, 0.12, y1, z, CELL - 0.12, y1 + w, zt, { skip: 'zxX', color: col }); g.box(m, 0.12, y0 - w, z, CELL - 0.12, y0, zt, { skip: 'zxX', color: col });
});
// The mihrab (custom, two cells wide): a marble frame standing 25 cm proud of the wall around a pointed niche lined with tiles,
// a tile band and a gilded inscription strip above. Drawn on the hall side: the inside of an outer wall (frame -z) or the +z
// side of a partition (the hall lies on the +j side of the back wall).
defPiece('relig_mihrab', { player: false, cells: 2 }, (g, lod, c) => {
  const W = 2 * CELL; wallSlab(g, lod, c, [], { x1: W });
  if (lod) return;
  g.push(c.outside ? M.mul(M.translate(W, 0, 0), M.rotY(Math.PI)) : M.translate(0, 0, 0));
  const z = WT / 2, h = Math.min(c.h - 0.3, 4.4), cx = W / 2, a0 = cx - 0.6, a1 = cx + 0.6, pw = 0.34, ya = Math.min(h - 0.7, 3.0), ys = ya - 0.85;
  const op = [a0, a1, 0, ys, ya, 'pointed'], X0 = a0 - pw, X1 = a1 + pw, Y1 = ya + 0.3, zf = z + 0.25;
  archFace(g, 'marble', STONE, X0, X1, 0, Y1, op, zf, 1);
  g.box('marble', X0, 0, z, X0 + 0.01, Y1, zf, { only: 'x', color: STONE }); g.box('marble', X1 - 0.01, 0, z, X1, Y1, zf, { only: 'X', color: STONE });
  g.box('marble', X0, Y1 - 0.01, z, X1, Y1, zf, { only: 'Y', color: STONE });
  archSoffit(g, 'marble', STONE, op, zf, z);
  archFill(g, 'relig_tile', a0, a1, 0, ys, ya, z + 0.005, { kind: 'pointed' });
  g.box('marble', a0, 0, z, a1, 0.12, zf - 0.05, { skip: 'z', color: mul3(STONE, 0.9) });
  g.box('relig_tile', X0 - 0.3, Y1 + 0.1, z, X1 + 0.3, Math.min(h + 0.2, Y1 + 0.75), z + 0.04, { skip: 'z' });
  g.box('relig_white', X0 - 0.3, Math.min(h + 0.25, Y1 + 0.8), z, X1 + 0.3, Math.min(h + 0.35, Y1 + 0.9), z + 0.03, { skip: 'z', color: [1.35, 1.12, 0.72] });
  for (const x of [X0 + 0.06, X1 - 0.06]) g.cyl('marble', x, zf + 0.06, 0.12, ys, 0.06, 0.06, { seg: 6, color: [1.05, 1.03, 1.0] });
  g.pop();
});
// Courtyard gate in a 2.4 m yard wall: two cells with a 2.5 m double steel gate (leaves drawn by the assembler), and a one-cell wicket.
function yardGate(g, lod, c, u0, u1) {
  const W = (c.cells || 1) * CELL, y0 = -(c.bp?.base ?? 0.15) - 0.2;
  const cs = c.style.plinth ? c : { ...c, style: { ...c.style, plinth: 'concrete' } };      // the wall runs below the floor (y0 < 0)
  wallSlab(g, lod, cs, [[u0, u1, y0, 2.2]], { x1: W, y0, y1: 2.4, noPlinth: true });
  if (lod) return; const S = c.style, tm = S.trim || 'concrete';
  g.box(tm, -0.03, 2.4, -WT / 2 - 0.04, W + 0.03, 2.5, WT / 2 + 0.04, { color: S.trimTint });
  for (const x of [u0 - 0.2, u1]) g.box(tm, x, y0, -WT / 2 - 0.05, x + 0.2, 2.62, WT / 2 + 0.05, { skip: 'y', color: S.trimTint });
}
// (the leaves are doors.js gate looks: painted steel, two for the gate, one for the wicket; the piece draws the opening and its piers)
defPiece('relig_gate', { cells: 2, open: 'door', door: [0.3, 2.7], h: 2.4, leafLook: { look: 'gmetal', h: 2.15, double: true, frame: false, ci: 12 } }, (g, lod, c) => yardGate(g, lod, c, 0.3, 2.7));
defPiece('relig_wicket', { open: 'door', door: [0.3, 1.2], h: 2.4, leafLook: { look: 'gped', h: 2.1, frame: false, ci: 12 } }, (g, lod, c) => yardGate(g, lod, c, 0.3, 1.2));
// Invisible wall (custom): collision round minaret bases and portal pylons, which are drawn by the generator.
defPiece('relig_blank', { player: false, lods: 1 }, () => {});

// ---- attachments
// Eave: carved timber with a tile frieze under it, or (o.stone) a moulded white cornice. opt: p projection, e0 / e1 extensions at the
// frame ends (from cornerExt), roof tint.
defPiece('relig_eave', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, p = o.p ?? 0.75, y = c.h, e0 = o.e0 ?? 0, e1 = o.e1 ?? 0, z0 = WT / 2, S = c.style;
  const mat = o.stone ? S.trim : 'planks', col = o.stone ? S.trimTint : TIMBER;
  if (lod) { g.box(mat, -e0, y - 0.3, z0, CELL + e1, y + 0.06, z0 + p, { only: 'ZYy', color: col }); return; }
  if (o.frieze !== false && S.relTile) g.box('relig_tile', 0, y - 1.0, z0, CELL, y - 0.45, z0 + 0.04, { only: 'ZYy' });
  if (o.stone) {
    g.box(mat, -e0, y - 0.3, z0, CELL + e1, y, z0 + p, { skip: 'z' + (e0 ? '' : 'x') + (e1 ? '' : 'X'), color: col });
    const q = p * 0.5, f = (e) => (e > 0 ? e - (p - q) * (o.ax === 0 ? 1 : 0) : e < 0 ? e + (p - q) * (o.ax === 0 ? 1 : 0) : 0);
    g.box(mat, -f(e0), y - 0.52, z0, CELL + f(e1), y - 0.3, z0 + q, { skip: 'zY' + (e0 ? '' : 'x') + (e1 ? '' : 'X'), color: col });
    return;
  }
  g.box(mat, -e0, y - 0.24, z0, CELL + e1, y, z0 + p, { skip: 'zY' + (e0 ? '' : 'x') + (e1 ? '' : 'X'), color: col });
  g.box('metal_corrugated', -e0 - 0.04, y, z0, CELL + e1 + 0.04, y + 0.08, z0 + p + 0.06, { skip: 'yz', color: o.roof || ROOF });
  for (const x of [0.375, 1.125]) g.box('planks', x - 0.07, y - 0.52, z0, x + 0.07, y - 0.24, z0 + p - 0.12, { skip: 'zY', color: TIMBER_DK });
});
// Veranda bay in front of the wall, depth opt.d (default two cells), roof at opt.h above the floor.
//   'timber' (carved timber columns, boarded ceiling, sheet roof), 'post' (slim white columns under a flat slab: the newer
//   neighbourhood mosques), 'arcade' (pointed marble arches; opt.span cells per arch). opt.c0 / opt.c1 put a column at the start /
//   end of the bay; e0 / e1 extend the roof.
function porch(g, lod, c, kind) {
  const o = c.opt || {}, d = o.d ?? 2 * CELL - WT / 2, H = o.h ?? c.h, e0 = o.e0 ?? 0, e1 = o.e1 ?? 0, z0 = WT / 2, c0 = o.c0 ?? true, c1 = o.c1 ?? false;
  const cols = [[0, c0], [CELL, c1]].filter((v) => v[1]).map((v) => v[0]);
  if (kind === 'timber') {
    const hc = H - 0.62, zc = z0 + d - 0.4;
    for (const x of cols) column(g, lod, x, zc, 0, hc, o.r ?? 0.17);
    g.box('planks', -e0, hc, zc - 0.15, CELL + e1, hc + 0.34, zc + 0.15, { skip: lod ? 'Yzy' : 'Y', color: TIMBER });
    g.box('planks', -e0, hc + 0.34, z0, CELL + e1, hc + 0.52, z0 + d + 0.5, { skip: 'z' + (lod ? 'y' : '') + (e0 ? '' : 'x') + (e1 ? '' : 'X'), color: TIMBER });
    g.box('metal_corrugated', -e0 - 0.05, hc + 0.52, z0, CELL + e1 + 0.05, hc + 0.62, z0 + d + 0.56, { only: lod ? 'YZ' : 'YZxX', color: o.roof || ROOF });
    if (lod) return;
    for (const x of [0.375, 1.125]) g.box('planks', x - 0.06, hc + 0.14, z0, x + 0.06, hc + 0.34, d + 0.45, { skip: 'Yz', color: TIMBER_DK });
    return;
  }
  if (kind === 'post') {
    const hs = H - 0.45, zp = z0 + d - 0.3;
    for (const x of cols) {
      g.cyl('relig_white', x, zp, 0, hs, 0.16, 0.14, { seg: lod ? 5 : 10, color: WHITE });
      if (!lod) { g.box('marble', x - 0.24, 0, zp - 0.24, x + 0.24, 0.3, zp + 0.24, { skip: 'y', color: STONE }); g.cyl('relig_white', x, zp, hs - 0.22, hs, 0.17, 0.26, { seg: 10 }); }
    }
    g.box('relig_white', -e0, hs, z0, CELL + e1, H, z0 + d + 0.2, { skip: 'z' + (lod ? 'y' : '') + (e0 ? '' : 'x') + (e1 ? '' : 'X') });
    if (!lod) g.box('relig_tile', -e0, hs + 0.12, z0 + d + 0.2, CELL + e1, H - 0.1, z0 + d + 0.23, { only: 'Z' });
    return;
  }
  // arcade: front arch wall at z0 + d, 0.6 thick
  const span = o.span || 1, W = span * CELL, zf = z0 + d, zr = zf - 0.6, kd = lod ? 'pointed_lo' : 'pointed', hw = W / 2 - 0.3;
  const op = [0.3, W - 0.3, 0, H - 1.3 - headH(kd, hw), H - 1.3, kd], col = STONE;
  if (lod) { archFace(g, 'marble', col, 0, W, 0, H, null, zf, 1); archFill(g, 'plaster', op[0], op[1], 0, op[3], op[4], zf + 0.01, { kind: kd, color: [0.35, 0.35, 0.37] }); g.box('marble', 0, H - 0.05, z0, W, H, zf, { only: 'Y', color: col }); return; }
  archFace(g, 'marble', col, 0, W, 0, H, op, zf, 1); archFace(g, 'marble', col, 0, W, 0, H - 0.9, op, zr, -1); archSoffit(g, 'marble', col, op, zf, zr);
  g.box('relig_tile', 0.12, H - 1.1, zf, W - 0.12, H - 0.45, zf + 0.03, { only: 'ZYy' });
  g.box('marble', 0, H - 0.9, z0, W, H, zf, { skip: 'zZxX', color: col });
  if (o.end0) g.box('marble', 0, 0, zr, 0.01, H, zf, { only: 'x', color: col }); if (o.end1) g.box('marble', W - 0.01, 0, zr, W, H, zf, { only: 'X', color: col });
}
defPiece('relig_ayvon', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'timber'));
defPiece('relig_portico', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'post'));
defPiece('relig_arcade', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'arcade'));
// Vertical rib / pilaster / buttress on a blank wall.
defPiece('relig_rib', { type: 'att', lods: 2 }, (g, lod, c) => { const S = c.style, w = c.opt?.w ?? 0.3; g.box(S.ext, -w, 0, WT / 2, w, c.h - (c.opt?.top ?? 0.3), WT / 2 + (c.opt?.d ?? 0.3), { skip: lod ? 'yzxX' : 'yz', color: S.extTint }); });
// Sign board from the atlas: opt.word, opt.y (bottom), opt.w (width, centred on the cell unless opt.x).
defPiece('relig_sign', { type: 'att', lods: 1 }, (g, lod, c) => { const o = c.opt || {}, w = o.w ?? 1.6; sign(g, o.word || 'MASJID', (o.x ?? CELL / 2) - w / 2, o.y ?? c.h - 1.2, w, WT / 2 + (o.z ?? 0.04)); });
// Iconostasis on a partition (custom, on the +z face): gilded frames round dark icon panels in two tiers.
defPiece('relig_icons', { type: 'att', lods: 2, player: false }, (g, lod, c) => {
  if (lod) return; const z = WT / 2, h = Math.min(c.h - 0.4, 4.2);
  g.box('gold', 0.04, 0.4, z, CELL - 0.04, h, z + 0.04, { skip: 'z' });
  for (const [y0, y1] of [[0.6, 0.6 + (h - 1.0) * 0.55], [0.8 + (h - 1.0) * 0.55, h - 0.2]]) g.box('wood', 0.2, y0, z + 0.04, CELL - 0.2, y1, z + 0.05, { only: 'Z', color: [0.25, 0.16, 0.1] });
});

// ---- styles
const T = (h, k = 1.5) => hex(h).map((v) => v * k);
const CARPET = { teal: T(0x3f9aa0, 3.0), green: T(0x5f8a64, 3.0), red: T(0x9a4a44, 2.8), blue: T(0x6f8fae, 2.8), grey: T(0x9aa5a2, 2.6) };
const RS = { int: 'relig_white', intTint: [1, 1, 1], trim: 'relig_white', trimTint: [1, 1, 1], plinth: 'marble', plinthTint: STONE, plinthH: 0.7, frames: [TIMBER_DK], reveal: 0.14, floor: 'relig_carpet', ceil: 'relig_white', glassLit: 0.12, window: { w: 0.8, h: 2.0, sill: 0.9 }, grilles: 0, lattice: [1.5, 1.45, 1.35], stairs: 2 };
defStyle('relig_brick', { ...RS, ext: 'brick_yellow', extTint: [1, 1, 1], relTile: 1, floorTint: CARPET.teal });                      // yellow brick + tile frames
defStyle('relig_cream', { ...RS, ext: 'plaster', extTint: gradeRGB(T(0xeadcbf, 1.7), 0.3), relTile: 1, floorTint: CARPET.green });       // cream render
defStyle('relig_sand', { ...RS, ext: 'plaster_beige', extTint: gradeRGB(T(0xe0c999, 1.55), 0.3), relTile: 0, plinth: 'concrete', plinthTint: [0.8, 0.74, 0.62], floorTint: CARPET.red, lattice: null, frames: [hex(0x6b4a2a)] });   // sand stone cladding
defStyle('relig_white', { ...RS, ext: 'relig_white', extTint: [1, 1, 1], relTile: 1, plinthTint: [0.62, 0.6, 0.58], floorTint: CARPET.blue });
defStyle('relig_marble', { ...RS, ext: 'marble', extTint: [1.18, 1.17, 1.14], relTile: 2, plinthTint: [0.9, 0.89, 0.86], plinthH: 0.9, floorTint: CARPET.teal, window: { w: 1.0, h: 2.6, sill: 0.9 } });   // white marble Friday mosque
const CH = { int: 'plaster_white', trim: 'relig_white', trimTint: [1, 1, 1], plinth: 'plaster_worn', plinthTint: [0.62, 0.6, 0.58], plinthH: 0.6, archKind: 'round', lattice: null, relTile: 0, frames: [hex(0xe9e6da)], floor: 'tiles_floor', glassLit: 0.15, reveal: 0.16, grilles: 0, stairs: 1 };
defStyle('relig_church_cream', { ...CH, ext: 'plaster', extTint: gradeRGB(T(0xf0e2b8, 1.75), 0.3) });
defStyle('relig_church_blue', { ...CH, ext: 'plaster', extTint: gradeRGB(T(0xd9e4ec, 1.75), 0.25) });
defStyle('relig_church_white', { ...CH, ext: 'plaster', extTint: T(0xf2efe6, 1.75) });
defStyle('relig_kirche', { ...CH, ext: 'brick_red', extTint: [1, 1, 1], trim: 'brick_red', trimTint: [0.85, 0.85, 0.85], plinth: 'concrete', plinthTint: GRANITE, archKind: 'lancet', frames: [hex(0x4a3a2a)], floor: 'wood', window: { w: 0.8, h: 2.4, sill: 1.2 } });
defStyle('relig_prayer', { ...CH, ext: 'plaster', extTint: gradeRGB(T(0xe9e2d2, 1.7), 0.3), floor: 'wood', window: { w: 1.1, h: 2.2, sill: 0.9 }, frames: [hex(0xe9e6da), hex(0x7a5a3a)] });

// ---- mask helpers
const atM = (nx, nz, m, i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? m[i + j * nx] : 0);
const cellsOf = (m) => m.reduce((a, v) => a + (v ? 1 : 0), 0);
// largest rectangle of set cells: [i0, j0, i1, j1) (exclusive ends)
function largestRect(nx, nz, m) {
  const hgt = new Array(nx).fill(0); let best = [0, 0, 0, 0], ba = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) hgt[i] = m[i + j * nx] ? hgt[i] + 1 : 0;
    for (let i = 0; i < nx; i++) { let mh = 1e9; for (let k = i; k < nx; k++) { mh = Math.min(mh, hgt[k]); if (!mh) break; const a = mh * (k - i + 1) - 0.01 * Math.abs(mh - (k - i + 1)); if (a > ba) { ba = a; best = [i, j - mh + 1, k + 1, j + 1]; } } }
  }
  return best;
}
const rectMask = (nx, nz, r, base = null) => { const m = new Uint8Array(nx * nz); for (let j = r[1]; j < r[3]; j++) for (let i = r[0]; i < r[2]; i++) if (!base || base[i + j * nx]) m[i + j * nx] = 1; return m; };
// Front zone: the k rows of cells in front (+z) of the building core, for verandas and porticoes. Cells that cannot hold a core
// behind a full-depth zone stay core.
function frontZone(nx, nz, m, k) {
  const core = new Uint8Array(nx * nz), zone = new Uint8Array(nx * nz), at = (i, j) => atM(nx, nz, m, i, j);
  if (k <= 0) { core.set(m); return { core, zone }; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (at(i, j)) { let ok = true; for (let d = 1; d <= k; d++) if (!at(i, j + d)) ok = false; if (ok) core[i + j * nx] = 1; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (core[i + j * nx] && !(j + 1 < nz && core[i + (j + 1) * nx])) for (let d = 1; d <= k; d++) zone[i + (j + d) * nx] = 1;
  for (let n = 0; n < nx * nz; n++) if (m[n] && !zone[n]) core[n] = 1;
  return { core, zone };
}
// Extensions [e0, e1] at the frame start / end of a perimeter wall w for a band projecting p: out past convex corners, back from concave ones.
function cornerExt(nx, nz, m, w, p) {
  const [i, j, ax, f] = w, at = (a, b) => atM(nx, nz, m, a, b), cnt = (v) => at(v[0] - 1, v[1] - 1) + at(v[0], v[1] - 1) + at(v[0] - 1, v[1]) + at(v[0], v[1]);
  const S = ax === 0 ? (f > 0 ? [i, j] : [i + 1, j]) : (f > 0 ? [i, j + 1] : [i, j]), E = ax === 0 ? (f > 0 ? [i + 1, j] : [i, j]) : (f > 0 ? [i, j] : [i, j + 1]);
  const ext = (v) => { const n = cnt(v), s = n === 1 ? 1 : n === 3 ? -1 : 0; return s * (ax === 0 ? WT / 2 + p : WT / 2); };
  return [ext(S), ext(E)];
}
// Runs of perimeter walls on one line with one facing: [[w, ...], ...] sorted along the line.
function runsOf(walls, ax, face) {
  const sel = walls.filter((w) => w[2] === ax && w[3] === face), by = new Map();
  for (const w of sel) { const k = ax === 0 ? w[1] : w[0]; if (!by.has(k)) by.set(k, []); by.get(k).push(w); }
  const out = [];
  for (const ws of by.values()) { ws.sort((a, b) => (ax === 0 ? a[0] - b[0] : a[1] - b[1])); let cur = [ws[0]]; for (let n = 1; n < ws.length; n++) { const a = ax === 0 ? ws[n][0] : ws[n][1], b = ax === 0 ? cur.at(-1)[0] : cur.at(-1)[1]; if (a === b + 1) cur.push(ws[n]); else { out.push(cur); cur = [ws[n]]; } } out.push(cur); }
  return out;
}
const sideOf = (w) => (w[2] === 0 ? (w[3] > 0 ? 'front' : 'back') : (w[3] > 0 ? 'right' : 'left'));
const along = (w) => (w[2] === 0 ? w[0] : w[1]);
const innerCell = (w) => (w[2] === 0 ? (w[3] > 0 ? [w[0], w[1] - 1] : [w[0], w[1]]) : (w[3] > 0 ? [w[0] - 1, w[1]] : [w[0], w[1]]));
// Interior walls (face 0) between the cells of `region` and the rest of `m`, with `doors` doorways spread along them (never on `avoid` edges).
function divide(L, nx, nz, m, region, doors = 1, avoid = null) {
  const at = (a, i, j) => atM(nx, nz, a, i, j), list = [];
  for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) if (at(m, i, j - 1) && at(m, i, j) && at(region, i, j - 1) !== at(region, i, j)) list.push([i, j, 0, 0, 'wall', null]);
  for (let i = 1; i < nx; i++) for (let j = 0; j < nz; j++) if (at(m, i - 1, j) && at(m, i, j) && at(region, i - 1, j) !== at(region, i, j)) list.push([i, j, 1, 0, 'wall', null]);
  const ok = list.filter((w) => !avoid || !avoid(w));
  for (let d = 0; d < Math.min(doors, ok.length); d++) ok[Math.floor((d + 0.5) * ok.length / doors)][4] = 'door';
  L.walls.push(...list); return list;
}
// connected parts (4-neighbour) of a mask
function parts(nx, nz, m) {
  const id = new Int32Array(nx * nz).fill(-1), out = [];
  for (let c0 = 0; c0 < nx * nz; c0++) {
    if (!m[c0] || id[c0] >= 0) continue; const p = new Uint8Array(nx * nz), q = [c0]; id[c0] = out.length;
    while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx; p[c] = 1;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const d = a + b * nx; if (m[d] && id[d] < 0) { id[d] = out.length; q.push(d); } } }
    out.push(p);
  }
  return out;
}
// Courtyard cells: outside the footprint but closed in by it on the left, right and back (a court may open to the street side).
function courtOf(nx, nz, m) {
  const seen = new Uint8Array(nx * nz), q = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!m[c] && (i === 0 || i === nx - 1 || j === 0)) { seen[c] = 1; q.push(c); } }
  while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const d = a + b * nx; if (!m[d] && !seen[d]) { seen[d] = 1; q.push(d); } } }
  const court = new Uint8Array(nx * nz); for (let c = 0; c < nx * nz; c++) court[c] = !m[c] && !seen[c] ? 1 : 0;
  return court;
}
const EM = (i, j, ax, f) => { const x = i * CELL, z = j * CELL; if (ax === 0) return f >= 0 ? M.translate(x, 0, z) : M.mul(M.translate(x + CELL, 0, z), M.rotY(PI)); return f >= 0 ? M.mul(M.translate(x, 0, z + CELL), M.rotY(PI / 2)) : M.mul(M.translate(x, 0, z), M.rotY(-PI / 2)); };
// stone steps in front of a run of front edges (a platform of height y)
function steps(g, lod, x0, x1, z, y) { const n = Math.max(1, Math.round(y / 0.16)); for (let k = 1; k < n + 1; k++) g.box('marble', x0, 0, z, x1, y - k * (y / (n + 1)) + 0.001, z + k * 0.32, { only: lod ? 'YZ' : 'YZxX', color: STONE }); }
// walls of a cell square (collision round custom elements standing on the ground), skipping edges that already carry a wall
function fence(L, nx, nz, sq) {
  const has = (i, j, ax) => L.walls.some((w) => w[0] === i && w[1] === j && w[2] === ax);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!sq[i + j * nx]) continue;
    for (const [di, dj, ax, ei, ej, f] of [[0, -1, 0, i, j, -1], [0, 1, 0, i, j + 1, 1], [-1, 0, 1, i, j, -1], [1, 0, 1, i + 1, j, 1]]) {
      if (atM(nx, nz, sq, i + di, j + dj) || has(ei, ej, ax)) continue; L.walls.push([ei, ej, ax, f, 'relig_blank', null]);
    } }
}
// Far-detail band: the outline of a mask extruded from y0 to y1 (the hall above a partial upper floor, at lod 2).
function band(g, nx, nz, m, y0, y1, S) {
  for (const [i0, j0, i1, j1] of rects(nx, nz, m)) g.box(S.ext, i0 * CELL, y0, j0 * CELL, i1 * CELL, y1, j1 * CELL, { only: 'xXzZ', color: S.extTint });
}

// Connectivity repair on the ground floor: every floor cell must be reachable from the street. While some are not, a plain wall
// between a reached and an unreached cell becomes a door (partitions first, then outer walls). Custom walls are never opened.
function connect(bp, L) {
  const { nx, nz } = bp, at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && L.floor[i + j * nx], k = bp.levels.indexOf(L);
  // upper floors: start from the arrival cells of the flights below; the ground floor: from the street (outside the grid)
  const starts = []; if (k > 0) for (const [si, sj, dir, n] of bp.levels[k - 1].stairs) { const len = n || stairCells(bp.levels[k - 1].h); starts.push([si + (dir === 0 ? len : dir === 2 ? -len : 0), sj + (dir === 1 ? len : dir === 3 ? -len : 0)]); }
  const openable = (p) => /^(wall|win|win_tall|win_small|relig_niche|relig_tile_panel|relig_arch_win)$/.test(p);
  for (let iter = 0; iter < 64; iter++) {
    const edge = new Map(); for (const w of L.walls) { const P = PIECES[w[4]]; const n = Math.max(1, P?.cells || 1); for (let t = 0; t < n; t++) edge.set(w[2] === 0 ? `h${w[0] + t},${w[1]}` : `v${w[0]},${w[1] + t}`, w); }
    const passes = (e) => { const w = edge.get(e); if (!w) return true; const P = PIECES[w[4]]; return !P || P.open === 'door' || P.open === 'opening' || P.blocks === false || P.name === 'arch'; };
    const W = nx + 2, seen = new Uint8Array(W * (nz + 2)), key = (i, j) => (i + 1) + (j + 1) * W, q = k > 0 ? starts.slice() : [[-1, -1]]; for (const [i, j] of q) seen[key(i, j)] = 1;
    while (q.length) { const [i, j] = q.pop();
      for (const [a, b, e] of [[i + 1, j, `v${i + 1},${j}`], [i - 1, j, `v${i},${j}`], [i, j + 1, `h${i},${j + 1}`], [i, j - 1, `h${i},${j}`]]) {
        if (a < -1 || b < -1 || a > nx || b > nz || seen[key(a, b)] || !passes(e) || (k > 0 && !at(a, b))) continue; seen[key(a, b)] = 1; q.push([a, b]); } }
    let lost = false, fix = null, fixOut = null;
    for (let j = 0; j < nz && !fix; j++) for (let i = 0; i < nx && !fix; i++) {
      if (!at(i, j) || seen[key(i, j)]) continue; lost = true;
      for (const [a, b, e] of [[i + 1, j, `v${i + 1},${j}`], [i - 1, j, `v${i},${j}`], [i, j + 1, `h${i},${j + 1}`], [i, j - 1, `h${i},${j}`]]) {
        if (!seen[key(a, b)]) continue; const w = edge.get(e); if (!w || !openable(w[4]) || (PIECES[w[4]].cells || 1) > 1) continue;
        if (w[3] === 0) { fix = w; break; } if (!fixOut && k === 0) fixOut = w;
      }
    }
    if (!lost) return; const w = fix || fixOut; if (!w) return;
    w[4] = w[3] === 0 ? 'door' : 'relig_arch_door'; w[6] = w[3] === 0 ? null : w[6];
  }
}

// ================================================================================================ who is who on the map
// The map tiles do not carry the religion of a building. These seeds are the churches, prayer houses and the synagogue inside the
// playable city (matched to OpenStreetMap religion / denomination tags); every other RELIGIOUS building is a mosque.
const FAITH = {
  1873974068: 'orth', 1881347989: 'orth', 1711517064: 'orth', 1570554065: 'orth', 1490649230: 'orth', 1672368471: 'orth', 989622871: 'orth', 143167070: 'orth', 1670848859: 'orth',
  1805984453: 'kirche', 2013401292: 'kirche',
  815850867: 'house', 35595443: 'house', 984007738: 'house', 2133913758: 'house',
  974208476: 'syn',
};
// Landmarks among the mosques: the style they are drawn in (no madrasas: the madrasa landmark becomes a Friday mosque).
const LM = { minor: 'relig_marble', hazrati_imam: 'relig_brick', kukeldash: 'relig_brick' };
// faith of a spec: explicit (tests), from the seed table, 'muslim' for any other map building; a direct call (viewer) accepts all
const faith = (s) => s.faith || FAITH[s.seed] || ('landmark' in s ? 'muslim' : 'any');
const isFaith = (s, f) => { const v = faith(s); return v === f || v === 'any'; };

// ================================================================================================ mosques
// Shared builder. Mahalla tiers 0 (< 250 m2) 1 (< 700) 2; Friday tiers 3 (< 2600) 4.
//   veranda zone k rows on the street side (timber ayvon / white posts / marble arcade); portal (pishtaq) over the main door on
//   large ones; minarets on k x k squares at the ends of the veranda, or a small one on the hall roof; prayer hall = the largest
//   rectangle of the rest (capped), the remainder = service rooms (ablution, toilets, imam's room, store), one storey with its own
//   roof when the hall has a women's gallery; courtyards closed in by the footprint get a steel canopy and a gate on the street.
function mosque(s, friday) {
  const { nx, nz, mask } = s, N = cellsOf(mask); if (N < 4 || nx < 2 || nz < 2) return null;
  const R = RNG((s.seed ^ (friday ? 0x7f3 : 0x2f1)) >>> 0), A = N * CELL * CELL, lm = LM[s.landmark] ? s.landmark : null;
  const tier = friday ? (A < 2600 ? 3 : 4) : A < 250 ? 0 : A < 700 ? 1 : 2;
  const style = (lm && LM[lm]) || R.pick(friday ? ['relig_marble', 'relig_marble', 'relig_brick', 'relig_white'] : ['relig_brick', 'relig_brick', 'relig_cream', 'relig_cream', 'relig_sand', 'relig_white']), S = STYLES[style];
  let k = [nz >= 7 ? 1 : 0, 2, 2, 3, 3][tier]; if (tier === 0 && R.chance(0.35)) k = 0; while (k > 0 && nz - k < 4) k--;
  const { core, zone } = frontZone(nx, nz, mask, k);
  // prayer hall
  let [h0, h1, h2, h3] = largestRect(nx, nz, core);
  const capW = [8, 12, 14, 20, 24][tier], capD = [8, 10, 12, 16, 20][tier];
  if (h2 - h0 > capW) { h0 += Math.floor((h2 - h0 - capW) / 2); h2 = h0 + capW; }
  if (h3 - h1 > capD) h1 = h3 - capD;
  const hall = rectMask(nx, nz, [h0, h1, h2, h3]), hw = h2 - h0, hd = h3 - h1;
  const annex = new Uint8Array(nx * nz); for (let n = 0; n < nx * nz; n++) annex[n] = core[n] && !hall[n] ? 1 : 0;
  const gallery = (friday || tier === 2) && hd >= 8 && hw >= 6;
  const H0 = gallery ? 4.5 : [4.5, 4.5, 6.0, 7.5, 7.5][tier], H1 = friday ? 4.5 : 3.0, HA = gallery ? 3.9 : [3.6, 3.9, 4.8, 6.0, 6.0][tier];
  const bp = newBlueprint(nx, nz, style, gallery ? 2 : 1, H0); bp.seed = s.seed; bp.base = 0.45; bp.basementTried = true;
  const L0 = bp.levels[0]; L0.floor.set(mask); if (gallery) bp.levels[1].h = H1;
  const top = bp.base + H0 + (gallery ? H1 : 0), Ltop = bp.levels[bp.levels.length - 1];
  bp.roofMask = gallery ? hall : core; bp.roof = { type: 'flat', parapet: false };
  const stone = style === 'relig_marble' || style === 'relig_white';
  // ---- ground floor walls
  const walls = perimeter(L0, nx, nz, core, () => 'wall');
  const fr = runsOf(walls, 0, 1).filter((r) => !k || zone[r[0][0] + r[0][1] * nx]).sort((a, b) => b.length - a.length)[0] || [];
  const n = fr.length, jf = n ? fr[0][1] : 0, i0 = n ? fr[0][0] : 0;
  const portal = k >= 2 && n >= 5 && (friday || !!lm || (tier === 2 && R.chance(0.5)));
  const pc = portal ? (friday && n >= 15 ? 5 : 3) : 0, ps = Math.floor((n - pc) / 2);
  const zoneSq = (a) => { for (let di = 0; di < k; di++) for (let dj = 0; dj < k; dj++) if (!atM(nx, nz, zone, a + di, jf + dj)) return false; return true; };
  const mins = [], wantMin = friday ? 2 : tier >= 1 ? 1 : 0;
  if (k >= 2 && wantMin && n >= pc + k + 3) {
    if (wantMin === 2 && n >= pc + 2 * k + 2) { for (const a of [i0, i0 + n - k]) if (zoneSq(a)) mins.push(a); }
    else { const a = R.chance(0.5) || portal ? i0 : i0 + n - k; if (zoneSq(a)) mins.push(a); }
  }
  const portalI = (i) => portal && i >= i0 + ps && i < i0 + ps + pc, minI = (i) => mins.some((a) => i >= a && i < a + k);
  const inFront = (w) => w[2] === 0 && w[3] === 1 && w[1] === jf && w[0] >= i0 && w[0] < i0 + n;
  const solid = S.relTile === 1 && style === 'relig_brick' ? 'relig_tile_panel' : S.relTile === 2 ? 'relig_tile_panel' : 'relig_niche';
  const main = n ? (portal ? i0 + ps + Math.floor(pc / 2) : i0 + Math.floor(n / 2)) : -1, doorsAt = new Set([main]);
  if (n >= 12) for (const a of [i0 + (mins.includes(i0) ? k : 0) + 1, i0 + n - 1 - (mins.includes(i0 + n - k) ? k : 0) - 1]) if (!portalI(a) && !minI(a)) doorsAt.add(a);
  const cxI = h0 + Math.floor(hw / 2), mihrabAt = (w) => hw >= 2 && w[2] === 0 && w[1] === h1 && (w[0] === cxI - 1 || w[0] === cxI);
  let backDoor = false;
  for (const w of walls) {
    const side = sideOf(w), a = along(w), [ci, cj] = innerCell(w), inH = !!hall[ci + cj * nx], front = inFront(w);
    const hasZone = w[2] === 0 && w[3] === 1 && k > 0 && atM(nx, nz, zone, w[0], w[1]);
    let p = inH ? (a % 2 === 0 ? 'relig_arch_win' : solid) : (a % 2 === 0 ? 'win' : 'wall');
    if (front && portalI(w[0])) p = w[0] === main ? 'relig_arch_door' : 'wall';
    else if (front && minI(w[0])) p = 'relig_niche';
    else if (front && doorsAt.has(w[0])) p = 'relig_arch_door';
    else if (side === 'back' && !mihrabAt(w)) { if (inH) p = a % 3 === 1 ? 'relig_arch_win' : solid; if (!backDoor && a >= Math.floor(nx / 3) && (!inH || Math.abs(a - cxI) > 2)) { p = 'door'; backDoor = true; } }
    w[4] = p; w[5] = null; w[6] = hasZone ? { top: HA - 0.95 } : null;
  }
  if (!n) { const w = walls.find((x) => sideOf(x) === 'front' && hall[innerCell(x)[0] + innerCell(x)[1] * nx]) || walls.find((x) => sideOf(x) === 'front') || walls[0]; if (w) w[4] = 'relig_arch_door'; }
  // ---- service rooms: each part of the remainder is split into rooms and opened to the hall (or to the street when it does not touch it)
  const avoid = (w) => mihrabAt(w);
  for (const part of parts(nx, nz, annex)) {
    if (cellsOf(part) >= 6) partition(L0, nx, nz, part, R, { span: 3 });
    const list = divide(L0, nx, nz, core, part, 1, avoid);
    if (!list.some((w) => w[4] === 'door')) { const w = walls.find((x) => { const [ci, cj] = innerCell(x); return part[ci + cj * nx] && /^(win|wall)$/.test(x[4]); }); if (w) w[4] = 'door'; }
  }
  // small rooms in the back corners of a hall without service rooms
  const lenS = stairCells(H0), stairTop = h3 - 1 - lenS;            // gallery flight rows stairTop .. h3-2 in column h0
  if (cellsOf(annex) < 6 && tier >= 1 && hw >= 7 && hd >= 6) {
    const room = (r) => { const reg = rectMask(nx, nz, r, hall); divide(L0, nx, nz, hall, reg, 1, avoid); };
    room([h2 - 3, h1, h2, h1 + 3]);
    if (hw >= 8 && (!gallery || stairTop - 1 >= h1 + 3)) room([h0, h1, h0 + 3, h1 + 3]);
  }
  // ---- the mihrab: centre of the hall's back edge (outer wall or partition)
  if (hw >= 2) {
    const e0 = L0.walls.findIndex((w) => w[2] === 0 && w[0] === cxI - 1 && w[1] === h1), e1 = L0.walls.findIndex((w) => w[2] === 0 && w[0] === cxI && w[1] === h1);
    if (e0 >= 0 && e1 >= 0) { const w = L0.walls[e0]; w[4] = 'relig_mihrab'; w[6] = null; L0.walls.splice(e1, 1); }
  }
  // ---- women's gallery: the front rows of the hall on an upper floor, reached by a flight along the hall's left wall
  if (gallery) {
    const L1 = bp.levels[1], gd = friday ? 3 : 2;
    for (let j = h3 - gd; j < h3; j++) for (let i = h0; i < h2; i++) L1.floor[i + j * nx] = 1;
    for (const w of perimeter(L1, nx, nz, hall, () => 'wall')) w[4] = along(w) % 2 === 0 ? 'relig_arch_win' : solid;
    L0.stairs.push([h0, stairTop, 1, lenS]);
    for (let d = 0; d < lenS; d++) L1.floor[h0 + (stairTop + d) * nx] = 0;
  }
  // ---- eaves on the top storey; the service wing of a galleried hall gets a stone cornice under its own roof
  const tw = Ltop === L0 ? walls : Ltop.walls.filter((w) => w[3] !== 0);
  for (const w of tw) {
    if (inFront(w) && portalI(w[0])) continue;
    const [e0, e1] = cornerExt(nx, nz, bp.roofMask, w, stone ? 0.45 : 0.75);
    Ltop.att.push([w[0], w[1], w[2], w[3], 'relig_eave', stone ? { stone: true, frieze: false, p: 0.45, e0, e1, ax: w[2] } : { p: 0.75, e0, e1, ax: w[2] }]);
  }
  if (gallery) for (const w of walls) { const [ci, cj] = innerCell(w); if (annex[ci + cj * nx]) L0.att.push([w[0], w[1], w[2], w[3], 'relig_eave', { stone: true, frieze: false, p: 0.3, ax: w[2] }]); }
  // ---- veranda bays on every street-side wall with the zone in front, except behind the portal and the minarets
  const vkind = friday ? (style === 'relig_marble' ? 'relig_arcade' : R.pick(['relig_arcade', 'relig_portico'])) : R.chance(0.55) ? 'relig_ayvon' : 'relig_portico';
  for (const run of runsOf(walls, 0, 1)) {
    if (!k || !zone[run[0][0] + run[0][1] * nx]) continue;
    const segs = []; let cur = [];
    for (const w of run) { if (inFront(w) && (portalI(w[0]) || minI(w[0]))) { if (cur.length) segs.push(cur); cur = []; } else cur.push(w); }
    if (cur.length) segs.push(cur);
    for (const seg of segs) seg.forEach((w, q) => {
      const first = q === 0, last = q === seg.length - 1, blocked = (i) => inFront(w) && (portalI(i) || minI(i));
      const endE = (i, isStart) => { if (blocked(i)) return 0; const [e0, e1] = cornerExt(nx, nz, core, w, 0); const e = isStart ? e0 : e1; return e > 0 ? 0.45 : e < 0 ? -WT / 2 : 0.45; };
      L0.att.push([w[0], w[1], 0, 1, vkind, { d: k * CELL - WT / 2, h: HA, c0: vkind === 'relig_arcade' || q % 2 === 0, c1: last, e0: first ? endE(w[0] - 1, true) : 0, e1: last ? endE(w[0] + 1, false) : 0, r: tier >= 2 ? 0.2 : 0.17, span: 1, end0: first, end1: last }]);
    });
  }
  // ---- minaret squares (no floor, collision walls round the base) and portal pylons
  for (const a of mins) { const sq = rectMask(nx, nz, [a, jf, a + k, jf + k]); for (let c = 0; c < nx * nz; c++) if (sq[c]) L0.floor[c] = 0; fence(L0, nx, nz, sq); }
  if (portal) for (const a of [i0 + ps, i0 + ps + pc - 1]) fence(L0, nx, nz, rectMask(nx, nz, [a, jf, a + 1, jf + k]));
  // ---- courtyard: steel canopy, yard wall and gate where it opens to the street
  const court = courtOf(nx, nz, mask), courtN = cellsOf(court);
  if (courtN) {
    const open = []; for (let i = 0; i < nx; i++) if (court[i + (nz - 1) * nx]) open.push(i);
    const runs = []; for (const i of open) { if (runs.length && runs.at(-1).at(-1) === i - 1) runs.at(-1).push(i); else runs.push([i]); }
    for (const r of runs) {
      const g0 = r.length >= 2 ? r[Math.floor((r.length - 2) / 2)] : -1;
      for (const i of r) { if (i === g0 + 1) continue; L0.walls.push([i, nz, 0, 1, i === g0 ? 'relig_gate' : r.length === 1 ? 'relig_wicket' : 'house_yard', null, null]); }
    }
  }
  // ---- room use: the hall is drawn by this generator (carpet, mihrab, minbar), the rest gets ablution, toilets, office, store
  bp.roomTypes = (kk, rm, info, L) => {
    const t = []; if (L !== L0) return t;
    const rest = [];
    for (const r of info) { const cells = rm.rooms[r.ri].cells; if (r.stair || cells.some((c) => hall[c] && cells.length > 12) || cells.every((c) => zone[c])) continue; rest.push(r); }
    rest.sort((a, b) => b.n - a.n).forEach((r, q) => { t[r.ri] = r.n < 2 ? null : q === 0 && r.n >= 3 ? 'ablution' : q === 1 ? 'bath' : q === 2 ? 'office' : (q % 2 ? 'storage' : 'office'); });
    return t;
  };
  // ---- free geometry
  const cx = (h0 + h2) / 2 * CELL, cz = (h1 + h3) / 2 * CELL, md = Math.min(hw, hd);
  const Rd = md >= 2 ? Math.max(1.0, Math.min(friday ? 6.5 : 3.8, md * CELL * 0.24)) : 0;
  const px = (i0 + ps + pc / 2) * CELL, pw = pc * CELL, pd = k * CELL - WT / 2, zP = jf * CELL + WT / 2 + pd, ph = top + [2.4, 2.4, 2.8, 3.4, 3.8][tier];
  const mr = friday ? 1.35 : tier === 2 ? 0.9 : 0.72, mh = friday ? (lm === 'hazrati_imam' ? 50 : 34) : tier === 2 ? 20 : 15;
  // rooftop minaret on the hall roof when no veranda square holds one
  let roofMin = null;
  if (!mins.length && (wantMin || R.chance(0.6)) && hw >= 3 && hd >= 3) {
    for (const [x, z] of [[(h0 + 1) * CELL, (h3 - 1) * CELL], [(h2 - 1) * CELL, (h3 - 1) * CELL], [(h0 + 1) * CELL, (h1 + 1) * CELL], [(h2 - 1) * CELL, (h1 + 1) * CELL]]) if (Math.hypot(x - cx, z - cz) > Rd * 1.3 + 1.2) { roofMin = [x, z]; break; }
  }
  const annexRects = gallery ? rects(nx, nz, annex) : [];
  const zoneRects = rects(nx, nz, zone.map((v, c) => (v && L0.floor[c] ? 1 : 0)));     // veranda floor: stone paving over the carpet style
  const ySlab = bp.base + H0;
  const columns = [];
  if (friday && hw >= 10) for (let i = h0 + 4; i <= h2 - 4; i += 4) for (let j = h1 + 4; j <= h3 - 4; j += 4) if (Math.hypot(i * CELL - cx, j * CELL - cz) > Rd * 1.05 && !(i <= h0 + 1)) columns.push([i * CELL, j * CELL]);
  bp.draw = (g, lod) => {
    if (lod >= 2) {                                   // far detail: silhouettes only
      if (gallery) band(g, nx, nz, hall, bp.base + H0, top, S);
      for (const [a, b, c2, d] of annexRects) g.box('concrete', a * CELL, ySlab - 0.05, b * CELL, c2 * CELL, ySlab + 0.15, d * CELL, { only: 'Y', color: [0.62, 0.61, 0.58] });
      if (Rd) { g.cyl(S.ext, cx, cz, top, top + Rd * 0.6, Rd * 1.04, Rd * 1.04, { seg: 8, color: S.extTint }); g.lathe('dome_tile', cx, cz, DOME_PROF.filter((_, i) => i % 3 === 0 || i === DOME_PROF.length - 1).map(([r, h]) => [r * Rd, top + Rd * 0.6 + h * Rd]), { seg: 8 }); }
      for (const a of mins) g.cyl(S.ext, (a + k / 2) * CELL, (jf + k / 2) * CELL, 0, mh, mr * 1.1, mr * 0.8, { seg: 6, color: S.extTint });
      if (roofMin) g.cyl(S.ext, roofMin[0], roofMin[1], top, top + 9, 0.6, 0.45, { seg: 6, color: S.extTint });
      if (portal) g.box(S.ext, px - pw / 2, bp.base, zP - pd, px + pw / 2, ph, zP, { only: 'ZxXY', color: S.extTint });
      return;
    }
    // service wing roof under a galleried hall: slab with a coping (its underside is the rooms' ceiling)
    for (const [a, b, c2, d] of annexRects) {
      g.box('concrete_cracked', a * CELL, ySlab, b * CELL, c2 * CELL, ySlab + 0.04, d * CELL, { only: 'Y', color: [0.62, 0.61, 0.58] });
      if (!lod) g.box(S.ceil, a * CELL, ySlab - 0.22, b * CELL, c2 * CELL, ySlab - 0.21, d * CELL, { only: 'y' });
    }
    for (const [a, b, c2, d] of zoneRects) g.box('marble', a * CELL, bp.base + 0.004, b * CELL, c2 * CELL, bp.base + 0.008, d * CELL, { only: 'Y', color: STONE });
    if (Rd) {
      g.at(cx, 0, cz, () => domeOnDrum(g, lod, 0, 0, top + 0.08, Rd, S.ext, { color: S.extTint, windows: Rd > 2.6 ? 8 : 0, ribs: friday ? 24 : Rd > 2.6 ? 20 : 16, rs: lod ? 2 : 3 }));
      if (tier === 4) for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const x = cx + sx * (hw * CELL / 2 - 2.2), z = cz + sz * (hd * CELL / 2 - 2.2);
        if (Math.hypot(x - cx, z - cz) > Rd * 1.3 + 2.4) g.at(x, 0, z, () => domeOnDrum(g, lod, 0, 0, top + 0.08, 1.3, S.ext, { color: S.extTint, ribs: 12, rs: 2, bh: 0.45, dh: 0.75, fs: 0.45, coarse: true }));
      }
    }
    for (const a of mins) minaret(g, lod, (a + k / 2) * CELL, (jf + k / 2) * CELL, mr, mh, { skin: S.ext, color: S.extTint, seg: friday ? 14 : 10 });
    if (roofMin) { g.push(M.translate(0, top, 0)); minaret(g, lod, roofMin[0], roofMin[1], 0.5, 8.5, { skin: S.ext, color: S.extTint, seg: 8 }); g.pop(); }
    if (portal) g.at(px, 0, zP, () => pishtaq(g, lod, null, S.ext, pw, ph, pd, bp.base, { color: S.extTint, backFrom: top - 0.3 }));
    if (n && k) steps(g, lod, i0 * CELL, (i0 + n) * CELL, (jf + k) * CELL, bp.base);
    else if (n) steps(g, lod, i0 * CELL, (i0 + n) * CELL, jf * CELL + WT / 2, bp.base);
    if (courtN) courtCanopy(g, lod, nx, nz, court, Math.min(H0, 4.5) + bp.base - 0.2);
    if (lod) return;
    // ---- prayer hall inside
    const y0 = bp.base, yC = bp.base + H0 + (gallery ? H1 : 0) - 0.22;
    for (let z = h1 * CELL + 1.3; z < h3 * CELL - 0.6; z += 1.2) g.box('relig_carpet', h0 * CELL + 0.25, y0 + 0.002, z, h2 * CELL - 0.25, y0 + 0.006, z + 0.07, { only: 'Y', color: mul3(S.floorTint, 1.6) });
    if (hw >= 4 && cxI + 1 < h2) minbar(g, (cxI + 1) * CELL + 0.25, h1 * CELL + WT / 2, y0);
    if (Rd) {
      const rd = Math.min(Rd * 0.9, 3.0), WARM = [1.35, 1.12, 0.72];
      g.lathe('relig_tile', cx, cz, [[0, yC - 0.005], [rd, yC - 0.005]], { seg: 16 });
      g.lathe('relig_white', cx, cz, [[rd, yC - 0.06], [rd + 0.25, yC - 0.06], [rd + 0.25, yC]], { seg: 16, color: WARM });
      const yr = Math.max(y0 + 3.0, yC - 2.0), rr = Math.min(rd * 0.6, 1.5);
      g.lathe('relig_white', cx, cz, [[rr - 0.05, yr], [rr, yr - 0.07], [rr + 0.05, yr], [rr, yr + 0.07], [rr - 0.05, yr]], { seg: 12, color: WARM });
      for (let q = 0; q < 8; q++) { const a = q * PI / 4; g.box('lamp_room_lit', cx + Math.cos(a) * rr - 0.06, yr - 0.2, cz + Math.sin(a) * rr - 0.06, cx + Math.cos(a) * rr + 0.06, yr - 0.07, cz + Math.sin(a) * rr + 0.06, {}); }
      for (let q = 0; q < 4; q++) { const a = q * PI / 2 + PI / 4; g.bar('steel', [cx + Math.cos(a) * rr, yr, cz + Math.sin(a) * rr], [cx, yC, cz], 0.008, 0.008, { seg: 3 }); }
    }
    for (const [x, z] of columns) { g.prism('relig_white', ngon(0.32, 8, PI / 8).map(([a, b]) => [x + a, z + b]), y0, yC, { caps: '', color: [1.05, 1.04, 1.02] }); g.prism('relig_white', ngon(0.4, 8, PI / 8).map(([a, b]) => [x + a, z + b]), yC - 0.35, yC - 0.2, { color: [1.35, 1.12, 0.72] }); }
  };
  connect(bp, L0);
  bp.mosque = { tier, hall: [h0, h1, h2, h3], gallery, mins: mins.length, roofMin: !!roofMin, portal, court: courtN };
  return bp;
}
// Minbar: a timber stair of seven steps rising toward the back wall to a seat under a small canopy, beside the mihrab.
function minbar(g, x0, z0, y0) {
  const w = 0.9, n = 7, rise = 0.22, go = 0.3, L = n * go + 0.6, x1 = x0 + w, col = mul3(TIMBER, 1.35);
  for (let s = 0; s < n; s++) { const zf = z0 + L - s * go; g.box('planks', x0 + 0.08, y0, zf - go, x1 - 0.08, y0 + (s + 1) * rise, zf, { skip: 'y', color: col }); }
  const yt = y0 + n * rise; g.box('planks', x0, y0, z0, x1, yt, z0 + 0.6, { skip: 'y', color: col });
  for (const x of [x0 + 0.04, x1 - 0.04]) for (let s = 0; s < n; s++) { const zf = z0 + L - s * go; g.box('planks', x - 0.04, y0 + (s + 1) * rise, zf - go, x + 0.04, y0 + (s + 1) * rise + 0.9, zf, { skip: 'y', color: col }); }
  for (const [x, z] of [[x0 + 0.06, z0 + 0.06], [x1 - 0.06, z0 + 0.06], [x0 + 0.06, z0 + 0.54], [x1 - 0.06, z0 + 0.54]]) g.box('planks', x - 0.04, yt, z - 0.04, x + 0.04, yt + 1.6, z + 0.04, { skip: 'y', color: col });
  g.box('planks', x0 - 0.05, yt + 1.6, z0, x1 + 0.05, yt + 1.75, z0 + 0.65, { color: col });
  g.lathe('planks', (x0 + x1) / 2, z0 + 0.32, [[0.4, yt + 1.75], [0.36, yt + 1.95], [0.2, yt + 2.15], [0, yt + 2.3]], { seg: 8, color: col });
}
// Steel canopy over a courtyard (very common in front of neighbourhood mosques): posts on a 4.5 m grid, a sheet roof.
function courtCanopy(g, lod, nx, nz, court, y) {
  const col = [0.42, 0.5, 0.48];
  for (const [i0, j0, i1, j1] of rects(nx, nz, court)) {
    const x0 = i0 * CELL + 0.2, x1 = i1 * CELL - 0.2, z0 = j0 * CELL + 0.2, z1 = j1 * CELL - 0.2; if (x1 - x0 < 1 || z1 - z0 < 1) continue;
    g.box('metal_corrugated', x0, y, z0, x1, y + 0.06, z1, { only: lod ? 'Y' : 'Yy', color: [0.55, 0.62, 0.6] });
    if (lod) continue;
    const nxp = Math.max(1, Math.round((x1 - x0) / 4.5)), nzp = Math.max(1, Math.round((z1 - z0) / 4.5));
    for (let a = 0; a <= nxp; a++) for (let b = 0; b <= nzp; b++) { if (a > 0 && a < nxp && b > 0 && b < nzp) continue; g.cyl('metal_paint', x0 + (x1 - x0) * a / nxp, z0 + (z1 - z0) * b / nzp, 0, y, 0.06, 0.06, { seg: 6, color: col }); }
    for (let b = 0; b <= nzp; b++) g.box('metal_paint', x0, y - 0.2, z0 + (z1 - z0) * b / nzp - 0.05, x1, y, z0 + (z1 - z0) * b / nzp + 0.05, { color: col });
  }
}

defGenerator('relig_mahalla', {
  use: { kinds: ['RELIGIOUS'], area: [0, 1500], weight: 40 },
  gen(s) { if (!isFaith(s, 'muslim') || (LM[s.landmark])) return null; return mosque(s, false); },
});
defGenerator('relig_friday', {
  use: { kinds: ['RELIGIOUS'], area: [900, 1e9], weight: 20 },
  gen(s) { if (!isFaith(s, 'muslim')) return null; const N = cellsOf(s.mask); if (N * CELL * CELL < 900 && !LM[s.landmark]) return null; return mosque(s, true); },
});

// ================================================================================================ churches and prayer houses
// Pews in rows either side of a centre aisle, facing the back (-z) of the rectangle r (cells).
function pews(g, r, y0, keep = 3) {
  const x0 = r[0] * CELL + 0.5, x1 = r[2] * CELL - 0.5, xm = (x0 + x1) / 2, z0 = (r[1] + keep) * CELL, z1 = r[3] * CELL - 1.6;
  if (x1 - x0 < 3) return;
  for (let z = z0; z < z1; z += 1.0) for (const [a, b] of [[x0, xm - 0.6], [xm + 0.6, x1]]) {
    if (b - a < 0.8) continue;
    g.box('wood', a, y0 + 0.42, z, b, y0 + 0.47, z + 0.42, { color: [0.55, 0.38, 0.24] });
    g.box('wood', a, y0 + 0.47, z + 0.38, b, y0 + 0.92, z + 0.44, { color: [0.55, 0.38, 0.24] });
    for (const x of [a + 0.03, b - 0.03]) g.box('wood', x - 0.03, y0, z, x + 0.03, y0 + 0.9, z + 0.44, { skip: 'y', color: [0.45, 0.3, 0.2] });
  }
}
// The church's main rectangle: the largest rectangle of the mask, capped to w x d cells.
function nave(nx, nz, mask, cw, cd) {
  const lr = largestRect(nx, nz, mask), r = [...lr]; let w = r[2] - r[0], d = r[3] - r[1];
  if (w > cw) { const c = Math.floor((w - cw) / 2); r[0] += c; r[2] = r[0] + cw; w = cw; } if (d > cd) { r[1] = r[3] - cd; d = cd; }
  return { r, w, d, m: rectMask(nx, nz, r) };
}
// ---- Orthodox church: plastered nave under a hipped sheet roof, bell tower over the entrance bay with a tent roof and onion, drum and
// onion over the nave, iconostasis across the sanctuary, vestry in a back corner. Tiny footprints become a chapel with one onion.
defGenerator('relig_church', {
  use: { kinds: ['RELIGIOUS'], weight: 5 },
  gen(s) {
    if (!isFaith(s, 'orth')) return null;
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x51c) >>> 0), { r, w, d, m } = nave(nx, nz, mask, 14, 22);
    if (w < 1 || d < 1) return null;
    const style = R.pick(['relig_church_cream', 'relig_church_blue', 'relig_church_white']), S = STYLES[style], small = w < 5 || d < 6;
    const H = small ? 3.0 : w >= 7 ? 6.0 : 4.5, bp = newBlueprint(nx, nz, style, 1, H); bp.seed = s.seed; bp.base = 0.3; bp.basementTried = true;
    const L = bp.levels[0]; L.floor.set(m); bp.roofMask = m;
    const GR = R.pick([[0.5, 0.95, 0.66], [0.62, 0.7, 0.95], [0.55, 0.6, 0.6]]), gold = R.chance(0.5), pitch = 0.55, ov = 0.35;
    bp.roof = { type: 'hip', mat: 'metal_corrugated', tint: GR, pitch, overhang: ov };
    const tw = w >= 5 ? 3 : 1, t0 = r[0] + Math.floor((w - tw) / 2), tc = t0 + Math.floor(tw / 2);
    const walls = perimeter(L, nx, nz, m, () => 'wall');
    for (const x of walls) {
      const side = sideOf(x), a = along(x);
      let p = a % 2 === (side === 'front' || side === 'back' ? (w % 2 ? 1 : 0) : 1) ? 'relig_arch_win' : 'wall';
      if (side === 'front' && x[0] === tc) p = 'relig_arch_door';
      else if (side === 'front' && x[0] >= t0 && x[0] < t0 + tw) p = 'wall';
      else if (side === 'back' && !small && Math.abs(x[0] + 0.5 - (r[0] + r[2]) / 2) < 1.6) p = 'relig_niche';
      else if (side === 'right' && x[1] === r[1] + 1 && !small) p = 'door';
      x[4] = p;
      const [e0, e1] = cornerExt(nx, nz, m, x, 0.32); L.att.push([x[0], x[1], x[2], x[3], 'relig_eave', { stone: true, frieze: false, p: 0.32, e0, e1, ax: x[2] }]);
      if (p === 'wall' && !small && !(side === 'front' && x[0] >= t0 && x[0] < t0 + tw)) L.att.push([x[0], x[1], x[2], x[3], 'relig_rib', { w: 0.22, d: 0.08, top: 0.35 }]);
    }
    if (!small && d >= 8) {                                         // iconostasis two rows from the back wall, royal doors in the middle
      const jI = r[1] + 2;
      for (let i = r[0]; i < r[2]; i++) { L.walls.push([i, jI, 0, 0, i === tc ? 'arch' : i === r[0] + 1 || i === r[2] - 2 ? 'door' : 'wall', null]); if (i !== tc) L.att.push([i, jI, 0, 0, 'relig_icons']); }
    }
    bp.roomTypes = () => []; connect(bp, L);
    const span = Math.min(w, d) * CELL + 2 * ov, rise = span / 2 * pitch, top = bp.base + H, x0 = r[0] * CELL, x1 = r[2] * CELL, z1 = r[3] * CELL;
    const ncx = (x0 + x1) / 2, ncz = (r[1] * CELL + z1) / 2 - d * CELL * 0.08, blue = !gold && R.chance(0.5);
    const dome = gold ? {} : blue ? { mat: 'metal_paint', color: hex(0x2f5fa8) } : { mat: 'metal_paint', color: GR };
    bp.draw = (g, lod) => {
      if (lod >= 2) { g.cyl(S.ext, ncx, ncz, top, top + rise + 2.5, small ? 0.6 : 1.4, small ? 0.6 : 1.4, { seg: 6, color: S.extTint }); g.cyl('gold', ncx, ncz, top + rise + 2.5, top + rise + 4.5, small ? 0.8 : 1.8, 0.1, { seg: 6 }); return; }
      if (small) { const dr = Math.min(0.8, w * CELL * 0.25); g.cyl(S.ext, ncx, ncz, top + rise - 0.3, top + rise + 0.9, dr, dr, { seg: lod ? 6 : 12, color: S.extTint }); onion(g, lod, ncx, ncz, top + rise + 0.9, dr * 1.3, dome); return; }
      const tx = (t0 + tw / 2) * CELL, tz = z1 - tw * CELL / 2, ts = tw * CELL / 2 - 0.15;
      belfry(g, lod, tx, tz, top - 0.3, top + rise * 0.8 + 1.2, ts, S, GR, dome);
      const dr = Math.min(1.9, w * CELL * 0.17), d0 = top + rise - 0.6, d1 = top + rise + 2.8;
      g.cyl(S.trim, ncx, ncz, d0, d0 + 0.45, dr * 1.12, dr * 1.12, { seg: lod ? 8 : 12, caps: 't', color: S.trimTint });
      g.cyl(S.ext, ncx, ncz, d0 + 0.45, d1, dr, dr, { seg: lod ? 8 : 16, color: S.extTint });
      g.lathe(S.trim, ncx, ncz, [[dr, d1 - 0.45], [dr * 1.12, d1 - 0.3], [dr * 1.12, d1], [dr * 0.95, d1]], { seg: lod ? 8 : 16, color: S.trimTint });
      if (!lod) for (let i = 0; i < 8; i++) { g.push(M.mul(M.translate(ncx, 0, ncz), M.rotY((i + 0.5) * PI / 4))); archFill(g, 'glass', -0.22, 0.22, d0 + 0.9, d1 - 1.0, d1 - 0.7, dr + 0.02, { kind: 'round' }); g.pop(); }
      onion(g, lod, ncx, ncz, d1, dr * 1.3, dome);
    };
    return bp;
  },
});
function onion(g, lod, x, z, y, r, o = {}) {
  g.lathe(o.mat || 'gold', x, z, ONION_PROF.filter((_, i) => !lod || i % 2 === 0 || i === ONION_PROF.length - 1).map(([k, h]) => [k * r, y + h * r]), { seg: lod ? 8 : (o.seg || 16), color: o.color });
  finial(g, x, y + 1.9 * r - 0.25 * (o.fs || r * 0.6), z, o.fs || Math.max(0.45, r * 0.55), { lod, cross: true });
}
// Bell tower: square shaft from y0 to y1, open belfry with a round arch on each face, eight-sided tent roof, small onion and cross.
function belfry(g, lod, x, z, y0, y1, hs, S, GR, dome = {}) {
  const ext = S.ext, col = S.extTint, tr = S.trim, tc = S.trimTint, yb = y1 + 3.2, k = lod ? 'round_lo' : 'round';
  g.push(M.translate(x, 0, z));
  g.box(ext, -hs, y0, -hs, hs, y1, hs, { skip: 'yY', color: col });
  g.box(tr, -hs - 0.15, y1, -hs - 0.15, hs + 0.15, y1 + 0.25, hs + 0.15, { skip: '', color: tc });
  const bs = hs - 0.3, aw = Math.min(1.0, bs - 0.35), op = [-aw, aw, y1 + 0.6, yb - 0.4 - aw, yb - 0.4, k];
  for (let i = 0; i < 4; i++) {
    g.push(M.rotY(i * PI / 2)); g.push(M.translate(0, 0, bs));
    archFace(g, ext, col, -bs, bs, y1 + 0.25, yb, lod ? null : op, 0, 1);
    if (lod) archFill(g, 'metal_dark', op[0], op[1], op[2], op[3], op[4], 0.01, { kind: k });
    else { archFace(g, ext, col, -bs + 0.4, bs - 0.4, y1 + 0.25, yb, op, -0.4, -1); archSoffit(g, ext, col, op, 0, -0.4); g.box(ext, bs - 0.4, y1 + 0.25, -0.4, bs, yb, 0, { only: 'z', color: col }); }
    g.pop(); g.pop();
  }
  if (!lod) g.lathe('steel', 0, 0, [[0.55, y1 + 1.0], [0.42, y1 + 1.2], [0.32, y1 + 1.7], [0.12, y1 + 2.0], [0.04, yb - 0.5]], { seg: 8, color: [0.9, 0.62, 0.3] });
  g.box(tr, -bs - 0.2, yb, -bs - 0.2, bs + 0.2, yb + 0.25, bs + 0.2, { skip: '', color: tc });
  pyramid(g, 'metal_corrugated', 0, 0, yb + 0.25, yb + 0.25 + bs * 2.1, bs * 1.25, 0.32, 8, PI / 8, GR);
  g.cyl(tr, 0, 0, yb + 0.15 + bs * 2.1, yb + 0.75 + bs * 2.1, 0.32, 0.32, { seg: 8, color: tc });
  onion(g, lod, 0, 0, yb + 0.75 + bs * 2.1, 0.5, { ...dome, seg: 10, fs: 0.62 });
  g.pop();
}
// ---- red-brick church (the Catholic cathedral, the Lutheran church): tall nave with lancet windows between buttresses, steep
// gable roof, a square tower rising from the front bay into an eight-sided spire, pews inside.
defGenerator('relig_kirche', {
  use: { kinds: ['RELIGIOUS'], weight: 5 },
  gen(s) {
    if (!isFaith(s, 'kirche')) return null;
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x6b1) >>> 0), { r, w, d, m } = nave(nx, nz, mask, 16, 30);
    if (w < 2 || d < 3) return prayerHouse(s, 'house');
    const H = w >= 8 ? 7.5 : 6.0, bp = newBlueprint(nx, nz, 'relig_kirche', 1, H), S = STYLES.relig_kirche; bp.seed = s.seed; bp.base = 0.45; bp.basementTried = true;
    const L = bp.levels[0]; L.floor.set(m); bp.roofMask = m;
    bp.roof = { type: 'gable', mat: 'roof_metal', tint: R.pick([[0.45, 0.47, 0.5], [0.55, 0.36, 0.3]]), pitch: 1.05, overhang: 0.3 };
    const tw = w >= 5 ? 3 : 1, t0 = r[0] + Math.floor((w - tw) / 2), tc = t0 + Math.floor(tw / 2);
    for (const x of perimeter(L, nx, nz, m, () => 'wall')) {
      const side = sideOf(x), a = along(x); let p = a % 2 ? 'relig_arch_win' : 'wall';
      if (side === 'front') p = x[0] === tc ? 'relig_arch_door' : x[0] >= t0 && x[0] < t0 + tw ? 'wall' : 'relig_arch_win';
      else if (side === 'back') p = 'wall';
      else if (side === 'right' && x[1] === r[1] + 1) p = 'door';
      x[4] = p;
      if (p === 'wall' && side !== 'front') L.att.push([x[0], x[1], x[2], x[3], 'relig_rib', { w: 0.3, d: 0.45, top: 1.2 }]);
    }
    if (w >= 5 && d >= 8) { const reg = rectMask(nx, nz, [r[0], r[1], r[0] + 2, r[1] + 2]); divide(L, nx, nz, m, reg, 1); }
    bp.roomTypes = () => []; connect(bp, L);
    const top = bp.base + H, alongX = w * CELL >= d * CELL, rise = (alongX ? d : w) * CELL / 2 * 1.05;
    const tx = (t0 + tw / 2) * CELL, tz = (r[3] - tw / 2) * CELL, ts = tw * CELL / 2 - 0.1, yt = top + rise + (tw > 1 ? 4.5 : 2.0);
    bp.draw = (g, lod) => {
      if (lod >= 2) { g.box(S.ext, tx - ts, top, tz - ts, tx + ts, yt, tz + ts, { only: 'xXzZ', color: S.extTint }); pyramid(g, 'roof_metal', tx, tz, yt, yt + ts * 5, ts * 1.1, 0.05, 4, PI / 4, [0.4, 0.42, 0.45]); return; }
      g.box(S.ext, tx - ts, top - 0.3, tz - ts, tx + ts, yt, tz + ts, { skip: 'yY', color: S.extTint });
      g.box(S.trim, tx - ts - 0.12, yt, tz - ts - 0.12, tx + ts + 0.12, yt + 0.3, tz + ts + 0.12, { color: S.trimTint });
      if (!lod && tw > 1) for (let i = 0; i < 4; i++) { g.push(M.mul(M.translate(tx, 0, tz), M.rotY(i * PI / 2))); archFill(g, 'metal_dark', -0.45, 0.45, yt - 3.4, yt - 1.9, yt - 0.6, ts + 0.01, { kind: 'lancet' }); g.pop(); }
      pyramid(g, 'roof_metal', tx, tz, yt + 0.3, yt + 0.3 + ts * 5, ts * 1.05, 0.04, 8, PI / 8, [0.4, 0.42, 0.45]);
      finial(g, tx, yt + 0.3 + ts * 5 - 0.1, tz, 0.55, { lod, cross: true });
      if (!lod) pews(g, r, bp.base, 3);
    };
    return bp;
  },
});
// ---- plain prayer house (Protestant congregations, the synagogue): rendered hall with tall windows, glazed entrance under a canopy,
// a back room, an upper floor with rooms on large plans, a white cross on the front of the Protestant ones, benches inside.
function prayerHouse(s, kind) {
  const { nx, nz, mask } = s, N = cellsOf(mask); if (N < 2) return null;
  const R = RNG((s.seed ^ 0x9a1) >>> 0), A = N * CELL * CELL, two = A >= 450 && nz >= 6 && nx >= 4;
  const bp = newBlueprint(nx, nz, 'relig_prayer', two ? 2 : 1, 4.5); bp.seed = s.seed; bp.base = 0.3; bp.basementTried = true;
  const lr = largestRect(nx, nz, mask), m1 = two ? rectMask(nx, nz, lr) : mask, low = new Uint8Array(nx * nz);
  if (two) { bp.levels[1].h = 3.0; for (let c = 0; c < nx * nz; c++) low[c] = mask[c] && !m1[c] ? 1 : 0; }
  bp.levels[0].floor.set(mask); if (two) bp.levels[1].floor.set(m1);
  const fr = runsOf(perimeter({ walls: [] }, nx, nz, mask, () => 'x'), 0, 1).sort((a, b) => b.length - a.length)[0] || [], ent = fr[Math.floor(fr.length / 2)];
  for (let k = 0; k < bp.levels.length; k++) {
    const L = bp.levels[k];
    for (const w of perimeter(L, nx, nz, k ? m1 : mask, () => 'wall')) {
      let p = along(w) % 2 === 0 ? (k === 0 ? 'win_tall' : 'win') : 'wall';
      if (k === 0 && ent && w[0] === ent[0] && w[1] === ent[1] && w[2] === 0 && w[3] === 1) p = 'door_glass';
      w[4] = p;
    }
    if (k > 0 && nx * nz > 16) partition(L, nx, nz, m1, R, { span: 4 });
  }
  if (!ent) { const w = bp.levels[0].walls[0]; if (w) w[4] = 'door_glass'; }
  if (ent) bp.levels[0].att.push([ent[0], ent[1], 0, 1, 'canopy']);
  if (lr[2] - lr[0] >= 4 && lr[3] - lr[1] >= 5) divide(bp.levels[0], nx, nz, mask, rectMask(nx, nz, [lr[0], lr[1], lr[2], lr[1] + 2], mask), 1);
  if (two) addStairsLocal(bp, mask, lr);
  for (const L of bp.levels) connect(bp, L);
  bp.roofMask = m1; bp.roof = A < 500 ? { type: 'gable', pitch: 0.35, mat: 'roof_metal', tint: [0.62, 0.64, 0.66], overhang: 0.4 } : { type: 'flat', parapet: true };
  bp.roomTypes = (k, rm, info, L) => { const t = []; if (L === bp.levels[0]) return t; for (const r of info) if (!r.stair && r.n >= 2) t[r.ri] = r.n <= 3 ? 'bath' : 'office'; return t; };
  const top = bp.base + bp.levels.reduce((a, L) => a + L.h, 0);
  const lowRects = rects(nx, nz, low), yLow = bp.base + 4.5;
  bp.draw = (g, lod) => {
    for (const [a, b, c2, d] of lowRects) { g.box('concrete_cracked', a * CELL, yLow, b * CELL, c2 * CELL, yLow + 0.04, d * CELL, { only: 'Y', color: [0.62, 0.61, 0.58] }); if (!lod) g.box('plaster_white', a * CELL, yLow - 0.22, b * CELL, c2 * CELL, yLow - 0.21, d * CELL, { only: 'y' }); }
    if (lod >= 2) { if (two) band(g, nx, nz, m1, yLow, top, STYLES.relig_prayer); return; }
    if (kind === 'house' && ent) { const x = (ent[0] + 0.5) * CELL, z = ent[1] * CELL + WT / 2 + 0.02, y = Math.min(top - 1.6, bp.base + 4.5 + 0.2); g.box('relig_white', x - 0.09, y, z, x + 0.09, y + 1.4, z + 0.08, { skip: 'z' }); g.box('relig_white', x - 0.45, y + 0.85, z, x + 0.45, y + 1.03, z + 0.08, { skip: 'z' }); }
    if (!lod) pews(g, [lr[0], lr[1] + 2, lr[2], lr[3]], bp.base, 1);
  };
  return bp;
}
// one switchback-free flight for the prayer house's upper floor: along the left wall of the main rectangle, from the street side back
function addStairsLocal(bp, mask, lr) {
  const nx = bp.nx, L0 = bp.levels[0], L1 = bp.levels[1], len = stairCells(L0.h), i = lr[0], j0 = lr[3] - 2;   // flight runs -z from j0
  if (j0 - len < lr[1] + 2) { bp.levels.pop(); return; }
  L0.stairs.push([i, j0, 3, len]);
  for (let d = 0; d < len; d++) L1.floor[i + (j0 - d) * nx] = 0;
}
defGenerator('relig_prayer', {
  use: { kinds: ['RELIGIOUS'], weight: 5 },
  gen(s) { const f = faith(s); if (f !== 'house' && f !== 'syn' && f !== 'any') return null; return prayerHouse(s, f === 'syn' ? 'syn' : 'house'); },
});

// ================================================================================================ custom parts (kit export)
const SK = { mat: 'brick_yellow', col: WHITE };
def('relig_dome_s', { kind: 'merge', lods: 2, size: [5.5, 5.5, 5.5], player: false }, (g, lod) => domeOnDrum(g, lod, 0, 0, 0, 2.1, 'brick_yellow', { ribs: 16, rs: 3 }));
def('relig_dome_m', { kind: 'merge', lods: 2, size: [7.6, 7.2, 7.6], player: false }, (g, lod) => domeOnDrum(g, lod, 0, 0, 0, 2.9, 'brick_yellow', { ribs: 20, rs: 3, windows: 8 }));
def('relig_dome_l', { kind: 'merge', lods: 2, size: [11, 10.5, 11], player: false }, (g, lod) => domeOnDrum(g, lod, 0, 0, 0, 4.2, 'relig_white', { ribs: 24, rs: 3, windows: 8 }));
def('relig_minaret_s', { kind: 'merge', lods: 2, size: [1.9, 15, 1.9], player: false }, (g, lod) => minaret(g, lod, 0, 0, 0.72, 15, { seg: 10 }));
def('relig_minaret_l', { kind: 'merge', lods: 2, size: [3.9, 34, 3.9], player: false }, (g, lod) => minaret(g, lod, 0, 0, 1.35, 34, { seg: 14, skin: 'marble', color: [1.18, 1.17, 1.14] }));
def('relig_pishtaq_s', { kind: 'merge', lods: 2, size: [4.5, 8.5, 3], player: false }, (g, lod) => g.at(0, 0, 1.5, () => pishtaq(g, lod, null, SK.mat, 4.5, 7.4, 2.75, 0.45, {})));
def('relig_pishtaq_l', { kind: 'merge', lods: 2, size: [7.5, 13, 4.2], player: false }, (g, lod) => g.at(0, 0, 2.1, () => pishtaq(g, lod, null, 'marble', 7.5, 11.8, 4.2, 0.45, { color: [1.18, 1.17, 1.14] })));
def('relig_belfry', { kind: 'merge', lods: 2, size: [4.6, 12, 4.6], player: false }, (g, lod) => belfry(g, lod, 0, 0, 0, 3, 2.1, STYLES.relig_church_cream, [0.5, 0.95, 0.66]));
def('relig_onion', { kind: 'merge', lods: 2, size: [3.8, 8.5, 3.8], player: false }, (g, lod) => { const S = STYLES.relig_church_cream; g.cyl(S.ext, 0, 0, 0, 3.2, 1.7, 1.7, { seg: lod ? 8 : 16, color: S.extTint }); onion(g, lod, 0, 0, 3.2, 2.2); });
