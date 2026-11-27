// Mosques, a small Orthodox church and cultural buildings (palace of culture, sports hall, museum / library, flexible culture block).
// All of them are one-piece prefabs chosen by footprint size, except the culture block which is assembled from 12 m sections.
//   front (+z) = street side: portal / portico, steps, veranda        back (-z): blank walls, mihrab bay, service doors
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { wall, windowUnit, glassTint } from './bld.js';
import { signIndex, signUV } from '../w/kitcanvas.js';
import { defMaterial } from './materials.js';

defMaterial('mosque_white', { tex: 'painted_plaster_wall', tile: [3, 3], color: [1.55, 1.5, 1.4] });                              // clean white render / ganch trim
defMaterial('culture_paint', { tex: 'painted_plaster_wall', tile: [3, 3], color: [1.5, 1.5, 1.5] });                             // painted panels and mosaics, coloured per vertex
defMaterial('mosque_tile', { canvas: 'majolica', tile: [2, 2], color: [1, 1, 1], rough: 0.28, metal: 0 });        // the majolica pattern at wall-tile size (25 cm)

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
    for (let i = 0; i < 8; i++) { g.push(M.rotY(i * PI / 4)); archFill(g, 'mosque_tile', -fw * 0.32, fw * 0.32, 1.25, bh - 1.3, bh - 0.55, ap + 0.03); g.pop(); }
    g.prism('mosque_tile', ngon(br + 0.05, 8, PI / 8), bh - 0.36, bh - 0.06, {});
  }
  const rAt = (y) => r + (rt - r) * (y - bh) / (yg - 1.2 - bh);
  g.lathe(skin, 0, 0, [[r * 1.12, bh], [r, bh + 0.35], [rt, yg - 1.2]], { seg, color: col });
  const bands = lod ? [0.52] : [0.16, 0.52, 0.86];
  for (const f of bands) {
    const ya = bh + (yg - 1.2 - bh) * f, bw = lod ? 1.6 : 0.95;
    g.lathe('mosque_tile', 0, 0, [[rAt(ya) + 0.005, ya - 0.1], [rAt(ya) + 0.05, ya], [rAt(ya + bw) + 0.05, ya + bw], [rAt(ya + bw) + 0.005, ya + bw + 0.1]], { seg });
  }
  // corbelled gallery
  g.lathe(skin, 0, 0, lod ? [[rt, yg - 1.2], [rt * 1.36, yg], [rt * 1.36, yg + 0.9], [rt * 0.6, yg + 0.9]] : [[rt, yg - 1.2], [rt * 1.1, yg - 0.95], [rt * 1.1, yg - 0.75], [rt * 1.24, yg - 0.5], [rt * 1.24, yg - 0.32], [rt * 1.4, yg - 0.06], [rt * 1.4, yg + 0.1], [rt * 0.5, yg + 0.1]], { seg, color: col });
  if (!lod) {
    g.lathe('mosque_tile', 0, 0, [[rt * 1.115, yg - 0.94], [rt * 1.115, yg - 0.76]], { seg });
    g.lathe('mosque_white', 0, 0, [[rt * 1.36, yg + 0.1], [rt * 1.36, yg + 0.92], [rt * 1.42, yg + 0.92], [rt * 1.42, yg + 1.0], [rt * 1.28, yg + 1.0], [rt * 1.28, yg + 0.1]], { seg });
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
// One run of hall wall u0..u1, y0..y1 in facade space: bays of arched lattice windows in tile panels between pilasters.
function wallRun(g, lod, R, skin, u0, u1, y0, y1, o = {}) {
  const len = u1 - u0, n = Math.max(1, Math.round(len / (o.bay || 3.9))), bw = len / n, h = y1 - y0, col = o.color;
  const ww = Math.min(0.72, bw * 0.19), nw = ww + 0.3, pw = Math.min(bw / 2 - 0.5, nw + 0.42);
  const yS = y0 + Math.min(1.15, h * 0.2), yA = y1 - (o.top ?? 1.5), ySp = yA - ww * 1.5, pb = yS - 0.45, pt = yA + 0.55;
  const ft = o.frieze ? y1 - 0.85 : y1;
  const ops = [], bays = [];
  for (let i = 0; i < n; i++) { const cu = u0 + (i + 0.5) * bw; if (o.skipBay && o.skipBay(cu, i, n)) continue; bays.push(cu); ops.push([cu - pw, cu + pw, pb, pt]); }
  awall(g, skin, u0, u1, y0, y1, ops, { rev: 0.07, flat: lod > 0, color: col });
  for (const cu of bays) {
    const glass = R.chance(o.lit ?? 0.12) ? 'glass_lit' : 'glass', gt = glassTint(R);
    if (lod) {
      g.box('mosque_tile', cu - pw, pb, 0, cu + pw, pt, 0.012, { only: 'Z' });
      archFill(g, 'mosque_white', cu - nw, cu + nw, yS - 0.2, ySp - 0.1, yA + 0.22, 0.02, { kind: 'pointed_lo' });
      archFill(g, glass, cu - ww, cu + ww, yS, ySp, yA, 0.03, { kind: 'pointed_lo', color: gt });
      continue;
    }
    g.push(M.translate(0, 0, -0.07));
    awall(g, 'mosque_tile', cu - pw, cu + pw, pb, pt, [[cu - nw, cu + nw, yS - 0.2, ySp - 0.1, yA + 0.22, 'pointed']], { rev: 0.12, revMat: 'mosque_white' });
    g.push(M.translate(0, 0, -0.12));
    awall(g, 'mosque_white', cu - nw, cu + nw, yS - 0.2, yA + 0.22, [[cu - ww, cu + ww, yS, ySp, yA, 'pointed']], { rev: 0.2 });
    archFill(g, glass, cu - ww, cu + ww, yS, ySp, yA, -0.17, { color: gt });
    panjara(g, cu - ww, cu + ww, yS, ySp, yA, -0.1, { sp: o.sp ?? 0.3 });
    g.box('marble', cu - ww - 0.08, yS - 0.07, -0.02, cu + ww + 0.08, yS, 0.05, { skip: 'z', color: STONE });
    g.pop(); g.pop();
  }
  if (!lod) for (let i = 0; i <= n; i++) {                                 // pilasters with a small cap, between the bays
    const u = u0 + i * bw, a = Math.max(u0, u - 0.36), b = Math.min(u1, u + 0.36);
    g.box(skin, a, y0, 0, b, ft - 0.12, 0.13, { skip: 'yz', color: col }); g.box('mosque_white', a - 0.05, ft - 0.12, 0, b + 0.05, ft, 0.19, { skip: 'z' });
  }
  if (o.frieze) g.box('mosque_tile', u0, ft, 0, u1, y1 - 0.22, 0.05, { only: lod ? 'Z' : 'Zy' });
}

// Carved timber eave: a two-tier cornice slab around a rectangle x0..x1, z0..z1 with its top at y, projecting `p`, on a row of brackets.
function eaveRing(g, lod, x0, x1, z0, z1, y, p, o = {}) {
  g.box('planks', x0 - p, y - 0.2, z0 - p, x1 + p, y, z1 + p, { skip: 'Y', color: TIMBER });
  g.box('metal_corrugated', x0 - p - 0.06, y, z0 - p - 0.06, x1 + p + 0.06, y + 0.1, z1 + p + 0.06, { skip: 'y', color: o.roof || ROOF });
  if (lod) return;
  const q = p * 0.42; g.box('planks', x0 - q, y - 0.48, z0 - q, x1 + q, y - 0.2, z1 + q, { skip: 'Yy', color: TIMBER_DK });
  const sp = o.sp || 0.9, sides = o.sides || 'ZxXz';
  const br = (ax, a0, a1, c, s) => { const n = Math.max(1, Math.round((a1 - a0) / sp)); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n;
    if (ax === 'x') g.box('planks', a - 0.07, y - 0.44, Math.min(c + s * q, c + s * (p - 0.08)), a + 0.07, y - 0.2, Math.max(c + s * q, c + s * (p - 0.08)), { skip: s > 0 ? 'Yz' : 'YZ', color: TIMBER });
    else g.box('planks', Math.min(c + s * q, c + s * (p - 0.08)), y - 0.44, a - 0.07, Math.max(c + s * q, c + s * (p - 0.08)), y - 0.2, a + 0.07, { skip: s > 0 ? 'Yx' : 'YX', color: TIMBER }); } };
  if (sides.includes('Z')) br('x', x0, x1, z1, 1); if (sides.includes('z')) br('x', x0, x1, z0, -1);
  if (sides.includes('X')) br('z', z0, z1, x1, 1); if (sides.includes('x')) br('z', z0, z1, x0, -1);
}

// Ayvon: timber veranda in facade space. Wall at z = 0, floor at yf, columns of height hc along z = depth - 0.4, u from u0 to u1.
function ayvon(g, lod, R, u0, u1, depth, yf, hc, o = {}) {
  const n = Math.max(1, Math.round((u1 - u0 - 0.6) / (o.sp || 3.1))), a = u0 + 0.3, b = u1 - 0.3, zc = depth - 0.4, yb = yf + hc, r = o.r || 0.17;
  const paint = [hex(0x8a3b2e), hex(0x2f6f6a), hex(0xb78a3a)].map((c) => mul3(c, 2.6));
  for (let i = 0; i <= n; i++) {
    const u = a + (b - a) * i / n; if (o.skipCol && o.skipCol(u)) continue;
    column(g, lod, u, zc, yf, hc, r);
    if (!lod) g.box('planks', u - 0.1, yb, 0, u + 0.1, yb + 0.28, zc, { skip: 'Yz', color: TIMBER_DK });                    // cross beam
    if (!lod && i < n) { const u2 = a + (b - a) * (i + 1) / n; g.box('planks', u + 0.1, yb + 0.27, 0, u2 - 0.1, yb + 0.28, zc - 0.15, { only: 'y', color: paint[i % 3] }); }   // painted ceiling panel
  }
  g.box('planks', u0, yb, zc - 0.15, u1, yb + 0.34, zc + 0.15, { skip: 'Y', color: TIMBER });                                 // main beam on the columns
  // roof slab with a projecting carved eave
  const p = o.eave ?? 0.6, e0 = o.e0 ?? p, e1 = o.e1 ?? p;
  g.box('planks', u0 - e0, yb + 0.34, 0, u1 + e1, yb + 0.52, depth + p, { skip: 'Yz', color: TIMBER });
  g.box('metal_corrugated', u0 - e0 - 0.05, yb + 0.52, 0, u1 + e1 + 0.05, yb + 0.62, depth + p + 0.05, { skip: 'yz', color: o.roof || ROOF });
  if (!lod) { const m = Math.round((u1 - u0) / 0.75); for (let i = 0; i <= m; i++) { const u = u0 + (u1 - u0) * i / m; g.box('planks', u - 0.06, yb + 0.12, zc + 0.15, u + 0.06, yb + 0.34, depth + p - 0.08, { skip: 'Yz', color: TIMBER_DK }); } }
  return yb + 0.62;
}

// Pishtaq: the tall entrance portal. Facade space, centred on u = 0, front plane z = 0, platform floor at yf, total height ph, depth pd.
function pishtaq(g, lod, R, skin, pw, ph, pd, yf, o = {}) {
  const col = o.color, iw = pw * 0.54, fr = Math.min(0.55, pw * 0.07), yAp = ph - 2.25, ySp = yAp - iw * 0.62, id = pd + 0.35, r1t = ph - 1.75;
  const sx0 = -pw / 2 + 0.45, sx1 = -iw / 2 - fr - 0.4;                     // inset tile strip on each pylon
  g.box(skin, -pw / 2, yf, -pd, pw / 2, ph, 0, { only: 'xXz', color: col });
  const ops = [[-iw / 2 - fr, iw / 2 + fr, yf, r1t]]; if (sx1 - sx0 > 0.35) ops.push([sx0, sx1, yf + 1.3, r1t], [-sx1, -sx0, yf + 1.3, r1t]);
  awall(g, skin, -pw / 2, pw / 2, yf, ph, ops, { rev: 0.09, flat: lod > 0, color: col, noSill: true });
  const zl = lod ? 0.012 : -0.09;
  if (sx1 - sx0 > 0.35) for (const s of [-1, 1]) g.box('mosque_tile', Math.min(s * sx0, s * sx1), yf + 1.3, zl - 0.01, Math.max(s * sx0, s * sx1), r1t, zl, { only: 'Z' });
  g.box('mosque_tile', -pw / 2 + 0.3, ph - 1.42, 0, pw / 2 - 0.3, ph - 0.5, 0.04, { only: lod ? 'Z' : 'Zy' });                  // band over the arch
  g.box('mosque_white', -pw / 2 - 0.14, ph - 0.3, -pd - 0.14, pw / 2 + 0.14, ph, 0.14, {});                                  // cornice
  const dw = Math.min(2.4, iw * 0.5), dh = Math.min(3.0, (ySp - yf) * 0.8), zb = zl - id;
  if (lod) {
    g.box('majolica', -iw / 2 - fr, yf, 0, iw / 2 + fr, r1t, 0.012, { only: 'Z' });
    archFill(g, 'mosque_white', -iw / 2, iw / 2, yf, ySp, yAp, 0.02, { kind: 'pointed_lo', color: [0.55, 0.55, 0.57] });
    g.box('planks', -dw / 2, yf, 0.02, dw / 2, yf + dh, 0.03, { only: 'Z', color: TIMBER_DK });
  } else {
    g.push(M.translate(0, 0, zl));
    awall(g, 'majolica', -iw / 2 - fr, iw / 2 + fr, yf, r1t, [[-iw / 2, iw / 2, yf, ySp, yAp, 'pointed']], { rev: id, revMat: 'mosque_white', noSill: true });
    g.pop();
    g.box('marble', -iw / 2, yf - 0.02, zb, iw / 2, yf, zl, { only: 'Y', color: STONE });
    // back of the iwan: door in a tile surround, tile tympanum above
    g.push(M.translate(0, 0, zb));
    awall(g, 'mosque_white', -iw / 2, iw / 2, yf, yAp, [[-dw / 2, dw / 2, yf, yf + dh]], { rev: 0.22, noSill: true });
    g.box('planks', -dw / 2, yf, -0.2, dw / 2, yf + dh, -0.18, { only: 'Z', color: TIMBER_DK });
    for (const s of [-1, 1]) {                                            // carved door leaves: raised panels and a centre stile
      const a = s < 0 ? -dw / 2 + 0.12 : 0.08, b = s < 0 ? -0.08 : dw / 2 - 0.12;
      for (const [p0, p1] of [[0.15, 0.3], [0.36, 0.62], [0.68, 0.93]]) g.box('planks', a, yf + dh * p0, -0.18, b, yf + dh * p1, -0.14, { skip: 'z', color: TIMBER });
    }
    g.box('gold', -0.07, yf + dh * 0.46, -0.14, 0.07, yf + dh * 0.5, -0.1, {});
    const t = 0.32; g.box('mosque_tile', -dw / 2 - t, yf, 0, -dw / 2, yf + dh + t, 0.04, { skip: 'zy' }); g.box('mosque_tile', dw / 2, yf, 0, dw / 2 + t, yf + dh + t, 0.04, { skip: 'zy' }); g.box('mosque_tile', -dw / 2, yf + dh, 0, dw / 2, yf + dh + t, 0.04, { skip: 'z' });
    sign(g, 'MASJID', -dw / 2, yf + dh + t + 0.12, dw, 0.05);
    const ty = yf + dh + t + 0.3 + dw / 4, tw = Math.min(iw * 0.36, dw / 2 + t);
    if (yAp - ty > 1.6) { archFill(g, 'majolica', -tw, tw, ty, ty + (yAp - ty) * 0.3, ty + (yAp - ty) * 0.72, 0.03); panjara(g, -tw * 0.6, tw * 0.6, ty + 0.15, ty + (yAp - ty) * 0.28, ty + (yAp - ty) * 0.6, 0.05, { sp: 0.22, w: 0.04 }); }
    g.pop();
  }
  // corner shafts (guldasta) with small turquoise caps
  for (const s of [-1, 1]) {
    g.cyl(skin, s * pw / 2, 0, yf, ph + 0.25, 0.3, 0.3, { seg: lod ? 5 : 8, color: col });
    if (!lod) { g.cyl('mosque_tile', s * pw / 2, 0, ph - 1.42, ph - 0.5, 0.33, 0.33, { seg: 8 }); }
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
  g.lathe('mosque_white', 0, 0, [[Rd * 1.04, y2 - 0.28], [Rd * 1.13, y2 - 0.16], [Rd * 1.13, y2], [Rd, y2]], { seg });
  if (!lod && o.windows) for (let i = 0; i < o.windows; i++) {
    g.push(M.rotY((i + 0.5) * TAU / o.windows)); const hw = Math.min(0.42, Rd * 0.11), ap = Rd * 1.04;
    archFill(g, 'mosque_white', -hw - 0.14, hw + 0.14, y1 + 0.22, y2 - 0.95 - hw, y2 - 0.42, ap + 0.025);
    archFill(g, 'glass', -hw, hw, y1 + 0.36, y2 - 0.95 - hw, y2 - 0.56, ap + 0.05); g.pop();
  }
  ribDome(g, 'dome_tile', 0, 0, y2, Rd, { ribs: o.ribs || 20, rs: o.rs || 3, lod, coarse: o.coarse });
  finial(g, 0, y2 + 1.25 * Rd, 0, o.fs || Math.max(0.55, Rd * 0.3), { lod, moon: true });
}

// ------------------------------------------------------------------------------------------------ mosque
// c: L, D footprint; H wall top; skin 'brick' | 'plaster'; ad depth of the front ayvon; hc column height; pw, ph portal; Rd dome radius;
//    side: ayvon also along the +x side; minarets [[x, z, r, h], ...]; small: corner domes; seed.
function mosque(g, lod, c) {
  const R = RNG(c.seed), { L, D, H } = c, PL = 0.6, STEP = 1.0, skin = c.skin === 'brick' ? 'brick_yellow' : 'mosque_white';
  const zp = D / 2 - STEP, zf = zp - c.ad, zb = -D / 2 + 1.25, xl = -L / 2 + 0.95, xr = L / 2 - (c.side ? c.ad + STEP : 0.95);
  const hx = (xl + xr) / 2, hz = (zf + zb) / 2, px = c.px ?? hx, pd = c.pd ?? c.ad - 0.9, pw = c.pw, ph = c.ph;
  const mins = c.minarets || [], mr = (m) => m[2] * 1.3 + 0.35;
  // platform edges: the front veranda runs between the minaret bases
  let pa = xl - 0.3, pb = c.side ? L / 2 - STEP : xr + 0.3;
  for (const m of mins) if (m[1] > zf) { if (m[0] < px) pa = Math.max(pa, m[0] + mr(m)); else pb = Math.min(pb, m[0] - mr(m)); }
  const ya = PL + c.hc;                                                   // underside of the veranda beams
  // ---- plinth, platform, steps
  g.box('concrete_precast', xl - 0.06, 0, zb - 0.06, xr + 0.06, PL + 0.25, zf + 0.06, { skip: 'yY', color: STONE });
  if (!lod) g.box('marble', xl - 0.1, PL + 0.25, zb - 0.1, xr + 0.1, PL + 0.33, zf + 0.1, { skip: 'y', color: STONE });
  g.box('marble', pa, 0, zf, pb, PL, zp, { skip: 'yz', color: STONE });
  for (let k = 1; k <= 3; k++) g.box('concrete', pa, 0, zp, pb, PL - k * 0.15, zp + k * 0.32, { only: lod ? 'YZ' : 'YZxX' });
  if (c.side) { g.box('marble', xr, 0, zb + 0.6, L / 2 - STEP, PL, zf, { skip: 'yxZ', color: STONE }); for (let k = 1; k <= 3; k++) g.box('concrete', L / 2 - STEP, 0, zb + 0.6, L / 2 - STEP + k * 0.32, PL - k * 0.15, zp + k * 0.32, { only: lod ? 'YX' : 'YXzZ' }); }
  // ---- hall walls
  const full = { frieze: true, color: c.wallCol, bay: c.bay };
  const low = { top: 0.75, color: c.wallCol, bay: c.bay, lit: 0.3 };
  const yw = ya + 0.3;                                                    // top of the wall under the veranda roof
  g.at(0, 0, zf, () => {                                                  // front, left and right of the portal
    wallRun(g, lod, R, skin, xl, px - pw / 2, PL, yw, low); wallRun(g, lod, R, skin, px + pw / 2, xr, PL, yw, low);
    if (H - yw > 0.3) for (const [a, b] of [[xl, px - pw / 2], [px + pw / 2, xr]]) {
      g.box(skin, a, yw, -0.01, b, H, 0, { only: 'Z', color: c.wallCol });
      if (H - yw > 1.9) g.box('mosque_tile', a, H - 0.85, 0, b, H - 0.22, 0.05, { only: lod ? 'Z' : 'Zy' });
    }
  });
  g.at(0, 0, zb, () => wallRun(g, lod, R, skin, -xr, -xl, PL, H, { ...full, skipBay: (cu) => Math.abs(cu + hx) < 2.2 }), PI);
  g.at(xl, 0, 0, () => wallRun(g, lod, R, skin, zb, zf, PL, H, full), -PI / 2);
  if (c.side) g.at(xr, 0, 0, () => { wallRun(g, lod, R, skin, -zf, -zb, PL, yw, low); if (H - yw > 0.3) { g.box(skin, -zf, yw, -0.01, -zb, H, 0, { only: 'Z', color: c.wallCol }); if (H - yw > 1.9) g.box('mosque_tile', -zf, H - 0.85, 0, -zb, H - 0.22, 0.05, { only: lod ? 'Z' : 'Zy' }); } }, PI / 2);
  else g.at(xr, 0, 0, () => wallRun(g, lod, R, skin, -zf, -zb, PL, H, full), PI / 2);
  // ---- mihrab bay on the back wall
  const mh = H - 1.6, mo = [[hx - 1.7, zb], [hx - 1.0, zb - 1.15], [hx + 1.0, zb - 1.15], [hx + 1.7, zb]];
  g.prism(skin, mo, 0, mh, { color: c.wallCol }); g.prism('mosque_tile', mo.map(([x, z]) => [hx + (x - hx) * 1.03, zb + (z - zb) * 1.04]), mh - 0.7, mh - 0.15, {});
  { g.tri('dome_tile', [mo[0][0], mh, zb], [mo[1][0], mh, mo[1][1]], [hx, mh + 1.2, zb]); g.tri('dome_tile', [mo[1][0], mh, mo[1][1]], [mo[2][0], mh, mo[2][1]], [hx, mh + 1.2, zb]); g.tri('dome_tile', [mo[2][0], mh, mo[2][1]], [mo[3][0], mh, zb], [hx, mh + 1.2, zb]); }
  // ---- eaves and roof
  eaveRing(g, lod, xl, xr, zb, zf, H, 0.8, { sides: c.side ? 'Zxz' : 'ZxXz', sp: c.bsp, roof: c.roofCol });
  g.box(skin, xl + 0.5, H + 0.1, zb + 0.5, xr - 0.5, H + 0.55, zf - 0.5, { skip: 'y', color: c.wallCol });
  g.box('concrete_cracked', xl + 0.5, H + 0.5, zb + 0.5, xr - 0.5, H + 0.56, zf - 0.5, { only: 'Y', color: FELT });
  // ---- dome
  g.at(hx, 0, hz, () => domeOnDrum(g, lod, 0, 0, H + 0.55, c.Rd, skin, { color: c.wallCol, windows: c.Rd > 2.6 ? 8 : 0, ribs: c.ribs, rs: c.rs }));
  for (const [sx, sz] of c.small || []) g.at(hx + sx * ((xr - xl) / 2 - 2.2), 0, hz + sz * ((zf - zb) / 2 - 2.2), () => domeOnDrum(g, lod, 0, 0, H + 0.55, c.rs2 || 1.25, skin, { color: c.wallCol, ribs: 10, rs: 2, bh: 0.5, dh: 0.8, fs: 0.5, coarse: true }));
  // ---- verandas
  const roofA = { roof: c.roofCol };
  if (px - pw / 2 - pa > 2.2) g.at(0, 0, zf, () => ayvon(g, lod, R, pa, px - pw / 2 - 0.05, c.ad, PL, c.hc, { ...roofA, e1: 0, e0: pa > xl ? 0.3 : 0.6 }));
  if (pb - px - pw / 2 > 2.2) g.at(0, 0, zf, () => ayvon(g, lod, R, px + pw / 2 + 0.05, pb, c.ad, PL, c.hc, { ...roofA, e0: 0, e1: c.side ? 0 : (pb < xr ? 0.3 : 0.6) }));
  if (c.side) g.at(xr, 0, 0, () => ayvon(g, lod, R, -zf + 0.0, -zb - 0.6, c.ad, PL, c.hc, { ...roofA, e0: 0, skipCol: (u) => u < -zf + 1 }), PI / 2);
  // ---- portal
  g.at(px, 0, zf + pd, () => pishtaq(g, lod, R, skin, pw, ph, pd + 0.3, PL, { color: c.wallCol }));
  // ---- minarets
  for (const m of mins) minaret(g, lod, m[0], m[1], m[2], m[3], { skin, color: c.wallCol, seg: m[4] });
}

const MOSQUES = [
  { name: 'mosque_s', L: 12, D: 12, H: 5.6, skin: 'brick', ad: 3.0, hc: 4.1, pw: 3.6, ph: 7.0, Rd: 2.1, ribs: 16, rs: 3, minarets: [[-4.5, 4.4, 0.72, 11.5, 8]], seed: 3 },
  { name: 'mosque_m', L: 18, D: 15, H: 6.6, skin: 'plaster', ad: 3.4, hc: 4.5, pw: 5.2, ph: 8.6, Rd: 2.9, ribs: 20, rs: 3, minarets: [[-7.4, 5.9, 1.0, 16]], seed: 5 },
  { name: 'mosque_l', L: 25, D: 25, H: 8.6, skin: 'brick', ad: 4.0, hc: 5.2, pw: 7.4, ph: 11.6, Rd: 4.2, ribs: 24, rs: 3, bsp: 1.1, side: true, small: [[-1, 1], [1, 1]], minarets: [[-10.1, 10.1, 1.5, 24]], seed: 7 },
  { name: 'mosque_xl', L: 35, D: 30, H: 9.6, skin: 'plaster', ad: 4.4, hc: 5.6, pw: 9.0, ph: 13.4, Rd: 5.0, ribs: 24, rs: 3, bay: 4.7, bsp: 1.25, small: [[-1, 1], [1, 1], [-1, -1], [1, -1]], minarets: [[-15.1, 12.6, 1.5, 25, 12], [15.1, 12.6, 1.5, 25, 12]], seed: 9 },
];
for (const c of MOSQUES) def(c.name, { kind: 'merge', lods: 2, size: [c.L, Math.max(c.ph, ...c.minarets.map((m) => m[3])), c.D], doors: [[c.px ?? 0, c.D / 2 - 1.0 - c.ad + (c.pd ?? c.ad - 0.9), 0, 2.2]] }, (g, lod) => mosque(g, lod, c));
defFamily('mosque', {
  type: 'prefab', use: { struct: ['PUBLIC'], kinds: ['RELIGIOUS'], weight: 6 },
  variants: MOSQUES.map((c) => ({ part: c.name, size: [c.L, c.D], fill: [0.45, 1] })),
  tints: [[1, 1, 1], [1.04, 1.0, 0.93], [0.97, 0.98, 1.0], [1.03, 1.01, 0.96]], tintMats: ['mosque_white', 'brick_yellow'],
});

// ------------------------------------------------------------------------------------------------ shared by the church and culture
// Calls fn(side, u0, u1) in the facade frame of each side of the box x0..x1, z0..z1 (side letters as in G.box).
function sides(g, x0, x1, z0, z1, fn, which = 'ZXzx') {
  if (which.includes('Z')) g.at(0, 0, z1, () => fn('Z', x0, x1));
  if (which.includes('z')) g.at(0, 0, z0, () => fn('z', -x1, -x0), PI);
  if (which.includes('X')) g.at(x1, 0, 0, () => fn('X', -z1, -z0), PI / 2);
  if (which.includes('x')) g.at(x0, 0, 0, () => fn('x', z0, z1), -PI / 2);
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
// Plain wall u0..u1 with a regular grid of rectangular windows: columns about o.sp apart, o.rows = [[sill, head], ...]; optional pilasters.
function gridWall(g, lod, R, mat, u0, u1, y0, y1, o = {}) {
  const n = Math.max(1, Math.round((u1 - u0) / (o.sp || 3.4))), bw = (u1 - u0) / n, hw = (o.w || 1.5) / 2, rows = o.rows || [], ops = [], rev = o.rev ?? 0.22;
  for (let i = 0; i < n; i++) { const cu = u0 + (i + 0.5) * bw; if (o.skip && o.skip(cu, i, n)) continue; for (const [a, b] of rows) ops.push([cu - hw, cu + hw, a, b]); }
  for (const e of o.extra || []) ops.push(e);
  wall(g, mat, u0, u1, y0, y1, ops, { flat: lod > 0, rev, color: o.color });
  for (const [a0, a1, b0, b1] of ops) { if (o.extra && o.extra.some((e) => e[0] === a0 && e[2] === b0)) continue; windowUnit(g, R, a0, a1, b0, b1, lod ? 0.006 : -rev + 0.05, { lod, sill: !lod, frameCol: o.frameCol, lit: o.lit, plain: o.plain }); }
  if (!lod && o.pil) for (let i = 0; i <= n; i++) { const u = u0 + i * bw; g.box(o.pilMat || mat, Math.max(u0, u - o.pil / 2), y0, 0, Math.min(u1, u + o.pil / 2), o.pilTop || y1, o.pilD || 0.15, { skip: 'yz', color: o.pilCol || o.color }); }
}
// Curtain glazing u0..u1 x y0..y1 at z: one pane per column (each its own tint), mullions every column, transoms at o.rows heights.
function glazing(g, lod, R, u0, u1, y0, y1, z, o = {}) {
  const nx = o.nx || Math.max(1, Math.round((u1 - u0) / (o.pane || 1.3)));
  for (let i = 0; i < nx; i++) g.box(R.chance(o.lit ?? 0.06) ? 'glass_lit' : 'glass', u0 + (u1 - u0) * i / nx, y0, z - 0.02, u0 + (u1 - u0) * (i + 1) / nx, y1, z, { only: 'Z', color: glassTint(R), fit: true });
  if (lod) return;
  const fc = o.frameCol || hex(0x3a3f44), t = o.t || 0.07, d = o.d || 0.08, f = (a, b, c, e) => g.box('frame', a, b, z, c, e, z + d, { skip: 'z', color: fc });
  for (let i = 0; i <= nx; i++) { const u = u0 + (u1 - u0) * i / nx; f(Math.max(u0, u - t / 2), y0, Math.min(u1, u + t / 2), y1); }
  for (const y of [y0 + t / 2, y1 - t / 2, ...(o.rows || [])]) f(u0, y - t / 2, u1, y + t / 2);
}
// Double entrance door in an opening u0..u1 from y0, leaf height h, at z: glazed leaves in a heavy frame with push bars.
function doors(g, lod, R, u0, u1, y0, h, z, o = {}) {
  const fc = o.frameCol || hex(0x4a3526), um = (u0 + u1) / 2;
  g.box(o.solid ? 'planks' : 'glass', u0, y0, z - 0.02, u1, y0 + h, z, { only: 'Z', color: o.solid ? (o.col || TIMBER_DK) : [0.6, 0.6, 0.62], fit: !o.solid });
  if (lod) return;
  const f = (a, b, c, e, dd = 0.07) => g.box('frame', a, b, z, c, e, z + dd, { skip: 'z', color: fc });
  f(u0, y0, u0 + 0.1, y0 + h); f(u1 - 0.1, y0, u1, y0 + h); f(u0, y0 + h - 0.1, u1, y0 + h); f(um - 0.06, y0, um + 0.06, y0 + h); f(u0 + 0.1, y0, u1 - 0.1, y0 + 0.25, 0.05);
  for (const s of [-1, 1]) g.box('steel', um + s * 0.12 - 0.02, y0 + 0.9, z + 0.07, um + s * 0.12 + 0.02, y0 + 1.3, z + 0.12, {});
}
// Ornament panel in the manner of a Soviet facade mosaic: rays, an eight-pointed medallion and rows of lozenges (original pattern).
const MOS = [0x2c5f8e, 0xdba13a, 0xb5482f, 0x2aa6a0, 0xf0e8d2, 0x1f3358, 0x6c8f4e].map((h) => mul3(hex(h), 1.25));
function mosaic(g, lod, u0, u1, y0, y1, z, seed) {
  const R = RNG(seed), m = 'culture_paint', cx = (u0 + u1) / 2, cy = (y0 + y1) / 2, w = u1 - u0, h = y1 - y0, rad = Math.min(w, h) / 2;
  const pal = R.pick([[0, 1, 2, 4, 3], [5, 1, 3, 4, 2], [2, 1, 5, 4, 3], [0, 4, 1, 2, 6]]).map((i) => MOS[i]);
  g.box(m, u0, y0, z - 0.01, u1, y1, z, { only: 'Z', color: pal[0] });
  const fan = (pts, zz, col, c = [cx, cy]) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; g.tri(m, [c[0], c[1], zz], [a[0], a[1], zz], [b[0], b[1], zz], { color: col }); } };
  const star = (c, r0, r1, n, rot) => Array.from({ length: n * 2 }, (_, i) => { const a = rot + i / (n * 2) * TAU, r = i % 2 ? r1 : r0; return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; });
  if (lod) { fan(star([cx, cy], rad * 0.8, rad * 0.45, 4, 0), z + 0.01, pal[1]); return; }
  const n = 24, B = (a) => { const c = Math.cos(a), s = Math.sin(a), t = Math.min(w / 2 / Math.max(1e-6, Math.abs(c)), h / 2 / Math.max(1e-6, Math.abs(s))); return [cx + c * t, cy + s * t]; };
  for (let i = 0; i < n; i += 2) { const a0 = (i + 0.5) / n * TAU, a1 = (i + 1.5) / n * TAU, p = B(a0), q = B(a1); g.tri(m, [cx, cy, z + 0.004], [p[0], p[1], z + 0.004], [q[0], q[1], z + 0.004], { color: i % 4 ? pal[1] : pal[4] }); }
  const ng = (c, r, k, rot, sx, sz) => ngon(r, k, rot, sx, sz).map((q) => [c[0] + q[0], c[1] + q[1]]);
  fan(ng([cx, cy], rad * 0.74, 16, 0), z + 0.008, pal[0]);
  fan(star([cx, cy], rad * 0.7, rad * 0.4, 8, PI / 8), z + 0.012, pal[3]);
  fan(star([cx, cy], rad * 0.5, rad * 0.26, 8, 0), z + 0.016, pal[2]);
  fan(ng([cx, cy], rad * 0.2, 8, PI / 8), z + 0.02, pal[1]);
  // lozenge rows where the panel is much longer than it is high (or the reverse)
  const horiz = w >= h, long = horiz ? w : h, step = rad * 0.62, k0 = Math.floor((long / 2 - rad * 0.95) / step);
  for (let k = 1; k <= k0; k++) for (const s of [-1, 1]) {
    const d = rad * 0.6 + k * step, c = horiz ? [cx + s * d, cy] : [cx, cy + s * d], r = step * 0.44;
    fan(ng(c, r, 4, 0, horiz ? 1 : 1.5, horiz ? 1.5 : 1), z + 0.022, k % 2 ? pal[2] : pal[3], c); fan(ng(c, r * 0.5, 4, 0, horiz ? 1 : 1.5, horiz ? 1.5 : 1), z + 0.026, pal[4], c);
  }
  const t = 0.14; g.box('mosque_white', u0 - t, y0 - t, z, u0, y1 + t, z + 0.05, { skip: 'z' }); g.box('mosque_white', u1, y0 - t, z, u1 + t, y1 + t, z + 0.05, { skip: 'z' });
  g.box('mosque_white', u0, y0 - t, z, u1, y0, z + 0.05, { skip: 'zxX' }); g.box('mosque_white', u0, y1, z, u1, y1 + t, z + 0.05, { skip: 'zxX' });
}
const GRANITE = [0.42, 0.4, 0.4];

// ------------------------------------------------------------------------------------------------ Orthodox church
// West bell tower with a tent roof, low refectory, cubic nave with an onion dome on a drum, polygonal apse. Long axis along x.
function church(g, lod, c) {
  const R = RNG(c.seed), W = 'plaster', TR = 'mosque_white', flat = lod > 0, GR = c.roof || [0.5, 0.95, 0.66], ak = lod ? 'round_lo' : 'round';
  const win = (cu, hw, y0, ys) => [cu - hw, cu + hw, y0, ys, ys + hw, ak];
  g.push(M.translate(0.6, 0, -0.4));
  const glaze = (ops) => {
    for (const [a0, a1, b0, ys, ya, , kind] of ops) {
      const z = lod ? 0.02 : -0.22, cx = (a0 + a1) / 2;
      if (kind === 'open') continue;
      if (kind === 'door') { g.box('planks', a0, b0, z - 0.02, a1, ys, z, { only: 'Z', color: TIMBER_DK }); archFill(g, 'gold', a0, a1, ys, ys, ya, z, { kind: ak, color: [0.9, 0.9, 0.9] });
        if (!lod) { g.box('planks', cx - 0.04, b0, z, cx + 0.04, ys, z + 0.05, { skip: 'z', color: TIMBER }); for (const s of [-1, 1]) for (const [p, q] of [[0.1, 0.42], [0.5, 0.9]]) g.box('planks', cx + s * 0.12, b0 + (ys - b0) * p, z, cx + s * (a1 - cx - 0.1), b0 + (ys - b0) * q, z + 0.035, { skip: 'z', color: TIMBER });
          g.box(TR, a0, ys - 0.06, z, a1, ys + 0.06, z + 0.06, { skip: 'z' }); }
      } else {
        archFill(g, R.chance(0.2) ? 'glass_lit' : 'glass', a0, a1, b0, ys, ya, z, { kind: ak, color: glassTint(R) });
        if (!lod) { g.box('frame', cx - 0.03, b0, z, cx + 0.03, ya, z + 0.05, { skip: 'z' }); g.box('frame', a0, ys - 0.03, z, a1, ys + 0.03, z + 0.05, { skip: 'z' }); if (ys - b0 > 1.6) g.box('frame', a0, (b0 + ys) / 2 - 0.03, z, a1, (b0 + ys) / 2 + 0.03, z + 0.05, { skip: 'z' }); }
      }
      if (lod) continue;
      archBand(g, TR, a0, a1, b0, ys, ya, 0.035, 0.17); if (kind !== 'door') g.box(TR, a0 - 0.24, b0 - 0.12, 0, a1 + 0.24, b0, 0.1, { skip: 'z' });
    }
  };
  // plastered volume: spec[side](u0, u1) -> openings on that side
  const vol = (x0, x1, z0, z1, y0, y1, spec, o = {}) => sides(g, x0, x1, z0, z1, (s, u0, u1) => {
    const ops = spec[s] ? spec[s](u0, u1) : []; awall(g, W, u0, u1, y0, y1, ops, { rev: o.rev ?? 0.3, flat, noSill: o.open }); glaze(ops);
    g.box(TR, u0 - 0.22, y1 - 0.3, 0, u1 + 0.22, y1, 0.22, { skip: 'z' });
    if (!lod) { g.box(TR, u0 - 0.1, y1 - 0.52, 0, u1 + 0.1, y1 - 0.3, 0.1, { skip: 'zY' }); for (const [a, b] of [[u0, u0 + 0.5], [u1 - 0.5, u1]]) g.box(TR, a, y0, 0, b, y1 - 0.52, 0.09, { skip: 'yz' }); }
    if (y0 === 0) g.box('concrete', u0 - 0.1, 0, 0, u1 + 0.1, 0.65, 0.1, { skip: 'zy', color: [0.82, 0.8, 0.78] });
  }, o.which);
  const onion = (x, z, y, r, o = {}) => { g.lathe(o.mat || 'gold', x, z, ONION_PROF.filter((_, i) => !lod || i % 2 === 0 || i === ONION_PROF.length - 1).map(([k, h]) => [k * r, y + h * r]), { seg: lod ? 8 : (o.seg || 16), color: o.color }); finial(g, x, y + 1.9 * r - 0.3 * (o.fs || r * 0.6), z, o.fs || r * 0.6, { lod, cross: true }); };
  // ---- bell tower
  const tx0 = -11.3, tx1 = -6.5, tz = 2.4, tcx = (tx0 + tx1) / 2, t1 = 7.6, t2 = 12.0, bi = 0.35;
  vol(tx0, tx1, -tz, tz, 0, t1, { x: () => [[-0.95, 0.95, 0.5, 2.7, 3.65, ak, 'door']], Z: (a, b) => [win((a + b) / 2, 0.5, 2.2, 4.6)], z: (a, b) => [win((a + b) / 2, 0.5, 2.2, 4.6)] });
  if (!lod) g.at(tx0, 0, 0, () => { archFill(g, TR, -0.55, 0.55, 4.6, 5.4, 5.95, 0.03, { kind: 'round' }); archFill(g, 'gold', -0.4, 0.4, 4.75, 5.4, 5.8, 0.05, { kind: 'round' }); }, -PI / 2);   // icon case over the door
  for (let k = 1; k <= 3; k++) g.box('concrete', tx0 - k * 0.3, 0, -1.6 - (3 - k) * 0.0, tx0, 0.5 - (k - 1) * 0.166, 1.6, { only: lod ? 'Yx' : 'YxzZ' });
  g.box(TR, tx0 + bi - 0.05, t1, -tz + bi - 0.05, tx1 - bi + 0.05, t1 + 0.12, tz - bi + 0.05, { skip: 'y' });
  vol(tx0 + bi, tx1 - bi, -tz + bi, tz - bi, t1 + 0.1, t2, Object.fromEntries(['x', 'X', 'z', 'Z'].map((s) => [s, (a, b) => [[(a + b) / 2 - 1.05, (a + b) / 2 + 1.05, t1 + 1.0, t1 + 2.3, t1 + 3.35, ak, 'open']]])), { rev: 0.7, open: true });
  g.box(W, tx0 + bi + 0.7, t2 - 0.6, -tz + bi + 0.7, tx1 - bi - 0.7, t2 - 0.5, tz - bi - 0.7, { only: 'y', color: [0.5, 0.5, 0.5] });
  g.lathe('steel', tcx, 0, [[0.62, t1 + 1.75], [0.46, t1 + 1.95], [0.36, t1 + 2.45], [0.14, t1 + 2.75], [0.05, t2 - 0.5]], { seg: lod ? 5 : 8, color: [0.9, 0.62, 0.3] });      // bell
  if (!lod) g.box(W, tx0 + bi, t1 + 0.1, -tz + bi, tx1 - bi, t1 + 1.0, tz - bi, { only: '' });
  pyramid(g, 'metal_corrugated', tcx, 0, t2, t2 + 0.25, 2.05 * 1.4142, 2.25 * 1.4142, 4, PI / 4, GR);
  pyramid(g, 'metal_corrugated', tcx, 0, t2 + 0.25, t2 + 4.6, 2.2, 0.42, 8, PI / 8, GR);
  g.cyl(TR, tcx, 0, t2 + 4.5, t2 + 5.1, 0.4, 0.4, { seg: 8 }); onion(tcx, 0, t2 + 5.1, 0.62, { seg: 10, fs: 0.75 });
  // ---- refectory with a gable roof and the side porch
  const rx0 = tx1, rx1 = -1.2, rz = 4.3, rh = 5.2, dcx = -3.9;
  vol(rx0, rx1, -rz, rz, 0, rh, { Z: (a, b) => [[dcx - 0.8, dcx + 0.8, 0.5, 2.55, 3.35, ak, 'door'], win(dcx + 1.9, 0.48, 1.9, 3.5)].sort((p, q) => p[0] - q[0]), z: (a, b) => [win(a + (b - a) * 0.3, 0.48, 1.9, 3.5), win(a + (b - a) * 0.7, 0.48, 1.9, 3.5)] }, { which: 'Zz' });
  { const y = rh, yr = rh + 1.9, e = 0.35; g.quad('metal_corrugated', [rx1, y, rz + e], [rx0, y, rz + e], [rx0, yr, 0], [rx1, yr, 0], { color: GR }); g.quad('metal_corrugated', [rx0, y, -rz - e], [rx1, y, -rz - e], [rx1, yr, 0], [rx0, yr, 0], { color: GR });
    g.tri(W, [rx0, y, rz], [rx0, y, -rz], [rx0, yr, 0], { double: true }); }
  // porch: two posts, a small gabled canopy, steps
  { const pz = rz + 1.7, y = 3.75; for (const s of [-1, 1]) g.cyl(TR, dcx + s * 1.25, pz - 0.2, 0.5, y, 0.14, 0.14, { seg: lod ? 4 : 8 });
    g.box('concrete', dcx - 1.6, 0, rz, dcx + 1.6, 0.5, pz, { skip: 'yz' }); for (let k = 1; k <= 2; k++) g.box('concrete', dcx - 1.6, 0, pz, dcx + 1.6, 0.5 - k * 0.166, pz + k * 0.3, { only: lod ? 'YZ' : 'YZxX' });
    g.box(TR, dcx - 1.5, y, rz, dcx + 1.5, y + 0.16, pz, { skip: 'z' });
    g.quad('metal_corrugated', [dcx, y + 1.0, pz + 0.1], [dcx, y + 1.0, rz], [dcx - 1.65, y + 0.14, rz], [dcx - 1.65, y + 0.14, pz + 0.1], { color: GR }); g.quad('metal_corrugated', [dcx, y + 1.0, rz], [dcx, y + 1.0, pz + 0.1], [dcx + 1.65, y + 0.14, pz + 0.1], [dcx + 1.65, y + 0.14, rz], { color: GR });
    g.tri(W, [dcx - 1.5, y + 0.16, pz], [dcx + 1.5, y + 0.16, pz], [dcx, y + 0.95, pz]); if (!lod) finial(g, dcx, y + 0.75, pz, 0.38, { cross: true }); }
  // ---- nave cube with a hipped roof, drum and onion dome
  const nx0 = rx1, nx1 = 7.4, nz = 5.6, nh = 8.6, ncx = (nx0 + nx1) / 2;
  const three = (a, b) => [0.2, 0.5, 0.8].map((f) => win(a + (b - a) * f, 0.55, 2.4, 5.6));
  vol(nx0, nx1, -nz, nz, 0, nh, { Z: three, z: three, x: (a, b) => [], X: (a, b) => [] });
  if (!lod) for (const zz of [nz, -nz]) g.at(0, 0, zz, () => { for (let i = 0; i < 3; i++) { const cu = (zz > 0 ? 1 : -1) * (nx0 + (nx1 - nx0) * (0.2 + 0.3 * i)); archBand(g, TR, cu - 1.05, cu + 1.05, 6.6, 6.9, 7.95, 0.03, 0.14); } }, zz > 0 ? 0 : PI);   // blind arcade (kokoshniki) under the cornice
  pyramid(g, 'metal_corrugated', ncx, 0, nh, nh + 1.3, Math.SQRT2, 0.42 * Math.SQRT2, 4, PI / 4, GR, (nx1 - nx0) / 2 + 0.25, nz + 0.25);
  const dr = 1.75, d0 = nh + 0.6, d1 = d0 + 4.2;
  g.cyl(TR, ncx, 0, d0, d0 + 0.5, dr * 1.12, dr * 1.12, { seg: lod ? 8 : 12, caps: 't' });
  g.cyl(W, ncx, 0, d0 + 0.5, d1, dr, dr, { seg: lod ? 8 : 16 });
  g.lathe(TR, ncx, 0, [[dr, d1 - 0.5], [dr * 1.12, d1 - 0.35], [dr * 1.12, d1], [dr * 0.95, d1]], { seg: lod ? 8 : 16 });
  for (let i = 0; i < 8; i++) { g.push(M.mul(M.translate(ncx, 0, 0), M.rotY((i + 0.5) * PI / 4))); archFill(g, 'glass', -0.24, 0.24, d0 + 1.1, d1 - 1.3, d1 - 1.0, dr + 0.02, { kind: ak }); if (!lod) archBand(g, TR, -0.24, 0.24, d0 + 1.1, d1 - 1.3, d1 - 1.0, dr + 0.04, 0.12); g.pop(); }
  onion(ncx, 0, d1, 2.7, { fs: 1.15, mat: c.dome === 'blue' ? 'metal_paint' : 'gold', color: c.dome === 'blue' ? hex(0x2f5fa8) : undefined });
  // ---- apse: five facets of a decagon
  const ap = 3.3, fw = ap * Math.tan(PI / 10), ah = 6.0;
  for (let i = 0; i < 5; i++) {
    g.push(M.mul(M.translate(nx1, 0, 0), M.mul(M.rotY(PI / 2 + (i - 2) * PI / 5), M.translate(0, 0, ap))));
    const ops = i % 2 === 0 ? [win(0, 0.4, 2.3, 4.2)] : []; awall(g, W, -fw, fw, 0, ah, ops, { rev: 0.3, flat }); glaze(ops);
    g.box(TR, -fw - 0.06, ah - 0.3, 0, fw + 0.06, ah, 0.2, { skip: 'z' }); g.box('concrete', -fw - 0.03, 0, 0, fw + 0.03, 0.65, 0.1, { skip: 'zy', color: [0.82, 0.8, 0.78] });
    const ro = ap + 0.3, rw = ro * Math.tan(PI / 10) + 0.02; g.tri('metal_corrugated', [-rw, ah, 0.3], [rw, ah, 0.3], [0, ah + 2.0, -ap], { color: GR });
    g.pop();
  }
  if (!lod) finial(g, nx1 + 0.15, ah + 1.55, 0, 0.4, { cross: true });
  g.pop();
}
def('church_a', { kind: 'merge', lods: 2, size: [24, 22, 13], doors: [[-10.7, -0.4, -PI / 2, 1.9], [-3.3, 3.9, 0, 1.6]] }, (g, lod) => church(g, lod, { seed: 4 }));
def('church_b', { kind: 'merge', lods: 2, size: [24, 22, 13], doors: [[-10.7, -0.4, -PI / 2, 1.9], [-3.3, 3.9, 0, 1.6]] }, (g, lod) => church(g, lod, { seed: 8, roof: [0.62, 0.7, 0.95], dome: 'blue' }));
defFamily('church', {
  type: 'prefab', use: { struct: ['PUBLIC'], kinds: ['RELIGIOUS'], weight: 1 },
  variants: [{ part: 'church_a', size: [24, 13], fill: [0.5, 1] }, { part: 'church_b', size: [24, 13], fill: [0.5, 1] }],
  tints: [hex(0xf2efe6), hex(0xd9e4ec), hex(0xf0e2b8), hex(0xe9d3cf)].map((c) => mul3(c, 1.75)), tintMats: ['plaster'],
});

// ------------------------------------------------------------------------------------------------ palace of culture / cinema
// Wide steps up to a podium, a tall portico of piers or fins under a heavy cornice slab, glazed foyer behind it, mosaic panels,
// and the blank auditorium box (with a fly tower on the larger ones) at the back.
// c: L, D; pod podium height; pdp portico depth; Hf foyer height; fb foyer depth; flank width of the solid end bays; np piers;
//    fins: thin deep fins instead of square piers; aw auditorium width (share of L); rise, fly: extra heights.
function dk(g, lod, c) {
  const R = RNG(c.seed), { L, D, Hf } = c, flat = lod > 0, W = 'plaster', TR = 'mosque_white', ST = 'marble';
  const pod = c.pod, nst = Math.round(pod / 0.15), sd = nst * 0.3, z0 = D / 2 - sd, zg = z0 - c.pdp, zfb = zg - c.fb, zfl = z0 - 0.35;
  const xa = -L / 2 + c.flank, xb = L / 2 - c.flank, yc = Hf - 0.55, aw = c.aw * L, Ha = Hf + c.rise, zbk = -D / 2 + 2.0, eh = c.fins ? 0.0 : 1.25;
  // ---- steps and podium
  g.box(ST, xa, 0, zg, xb, pod, z0 + 0.3, { only: 'YZ', color: STONE });
  for (let k = 1; k < nst; k++) g.box(ST, xa, 0, z0, xb, pod - k * 0.15, z0 + 0.3 + k * 0.3, { only: lod ? (k % 2 ? 'YZ' : '') : (c.flank ? 'YZ' : 'YZxX'), color: STONE });
  if (c.flank) for (const s of [-1, 1]) {                                // planter blocks closing the ends of the steps
    const a = s < 0 ? xa - 1.5 : xb, b = s < 0 ? xa : xb + 1.5;
    g.box(ST, a, 0, zfl, b, pod + 0.45, D / 2 - 0.5, { skip: 'yz', color: STONE }); if (!lod) g.box('earth', a + 0.2, pod + 0.3, zfl + 0.2, b - 0.2, pod + 0.47, D / 2 - 0.7, { only: 'Y' });
  }
  // ---- piers / fins
  const pwid = c.fins ? 0.34 : 0.8, pdep = c.fins ? 1.7 : 0.9, np = c.np, pm = c.flank ? pwid / 2 + 0.25 : pwid / 2;
  for (let i = 0; i < np; i++) {
    const x = xa + pm + (xb - xa - 2 * pm) * i / (np - 1);
    g.box(c.fins ? TR : ST, x - pwid / 2, pod, z0 - pdep, x + pwid / 2, yc - eh, z0, { skip: lod ? 'yYz' : 'yY', color: c.fins ? undefined : STONE });
    if (!lod && !c.fins) { g.box(ST, x - pwid / 2 - 0.1, pod, z0 - pdep - 0.1, x + pwid / 2 + 0.1, pod + 0.5, z0 + 0.1, { skip: 'y', color: mul3(STONE, 0.8) }); g.box(ST, x - pwid / 2 - 0.1, yc - eh - 0.3, z0 - pdep - 0.1, x + pwid / 2 + 0.1, yc - eh, z0 + 0.1, { skip: 'Y', color: STONE }); }
  }
  // ---- architrave and cornice slab
  if (eh) g.box(TR, xa, yc - eh, z0 - pdep, xb, yc, z0 + 0.05, { skip: 'YxX' });
  g.box('concrete', -L / 2 - 0.0, yc, zfb - 0.0, L / 2 + 0.0, Hf, z0 + 0.6, { skip: '', color: [1.05, 1.03, 1.0] });
  g.box('concrete', xa - 0.3, yc, z0 + 0.6, xb + 0.3, Hf, z0 + 0.9, { skip: 'z', color: [1.05, 1.03, 1.0] });
  if (!lod) g.box(TR, -L / 2, yc - 0.22, zfl, L / 2, yc, zfl + 0.12, { skip: 'zY' });
  // ---- glazed foyer wall with the entrance doors
  const nd = c.nd, dw = 1.9, dh = 2.7, gt = c.frieze ? pod + 4.3 : yc, bz = hex(0x5a4630);
  g.at(0, 0, zg, () => {
    const gw = xb - xa, nx = Math.max(nd * 2 + 1, Math.round(gw / (dw * 1.0)) | 1), pw = gw / nx, d0 = Math.round((nx - (nd * 2 - 1)) / 2);
    glazing(g, lod, R, xa, xb, pod + dh, gt, 0, { nx, rows: [pod + dh + (gt - pod - dh) * 0.5], frameCol: bz, lit: 0.12, t: 0.09, d: 0.12 });
    for (let i = 0; i < nx; i++) {
      const a = xa + i * pw, b = a + pw, isDoor = i >= d0 && i < d0 + nd * 2 - 1 && (i - d0) % 2 === 0;
      if (isDoor) doors(g, lod, R, a + 0.05, b - 0.05, pod, dh, -0.12, { frameCol: bz });
      else { g.box('glass', a, pod + 0.5, -0.02, b, pod + dh, 0, { only: 'Z', color: glassTint(R), fit: true }); g.box(ST, a, pod, -0.02, b, pod + 0.5, 0.06, { only: 'ZY', color: mul3(STONE, 0.7) }); }
      if (!lod) g.box('frame', a - 0.045, pod, 0, a + 0.045, pod + dh, 0.12, { skip: 'z', color: bz });
    }
    if (!lod) g.box('frame', xa, pod + dh - 0.06, 0, xb, pod + dh + 0.06, 0.14, { skip: 'z', color: bz });
    if (c.frieze) { g.box(W, xa, gt, -0.01, xb, yc, 0, { only: 'Z' }); mosaic(g, lod, xa + 0.8, xb - 0.8, gt + 0.55, yc - 0.6, 0.02, c.seed + 5); }
  });
  // inner returns of the recess
  if (c.flank) { g.box(W, xa - 0.02, pod, zg, xa, yc, zfl, { only: 'X' }); g.box(W, xb, pod, zg, xb + 0.02, yc, zfl, { only: 'x' }); }
  // ---- flanks with mosaic panels (and the ticket window)
  if (c.flank) g.at(0, 0, zfl, () => {
    for (const s of [-1, 1]) {
      const a = s < 0 ? -L / 2 : xb, b = s < 0 ? xa : L / 2, cu = (a + b) / 2, mw = Math.min(c.flank - 2.4, 5.2), m0 = 3.9, m1 = yc - 1.5;
      const ops = [[cu - mw / 2 - 0.25, cu + mw / 2 + 0.25, m0 - 0.25, m1 + 0.25]]; const tick = s < 0 || c.flank > 8;
      if (tick) ops[0] = null;
      if (tick) wall(g, W, a, b, 0.9, yc, [[cu - mw / 2 - 0.25, cu + mw / 2 + 0.25, m0 - 0.25, m1 + 0.25], [cu - mw / 2 - 0.25, cu + mw / 2 + 0.25, 1.5, 2.7]], { flat, rev: 0.14 });
      else awall(g, W, a, b, 0.9, yc, [ops[0] || [cu - mw / 2 - 0.25, cu + mw / 2 + 0.25, m0 - 0.25, m1 + 0.25]], { flat, rev: 0.14 });
      const zz = lod ? 0.005 : -0.14;
      g.box(W, cu - mw / 2 - 0.25, m0 - 0.25, zz - 0.01, cu + mw / 2 + 0.25, m1 + 0.25, zz, { only: 'Z', color: [0.9, 0.9, 0.9] }); mosaic(g, lod, cu - mw / 2, cu + mw / 2, m0, m1, zz + 0.01, c.seed + s * 3 + 9);
      if (tick) { glazing(g, lod, R, cu - mw / 2 - 0.25, cu + mw / 2 + 0.25, 1.5, 2.7, zz + 0.02, { pane: 1.2, frameCol: bz, lit: 0.3 }); if (!lod && s < 0) sign(g, 'KASSA', cu - 1.0, 2.85, 2.0, 0.03); }
      g.box(ST, a, 0, 0, b, 0.9, 0.06, { only: 'ZY', color: GRANITE });
    }
  });
  // ---- foyer block: side walls with three rows of windows, back wall beside the auditorium
  const rowsF = Hf > 11.5 ? [[1.9, 4.1], [5.6, 7.8], [9.2, 10.9]] : Hf > 9.5 ? [[1.8, 3.9], [5.3, 7.3], [8.5, 9.6]].slice(0, 2).concat([[8.4, 9.7]]) : [[1.7, 3.6], [5.0, 6.8]];
  const zs1 = c.flank ? zfl : zg;
  for (const s of [-1, 1]) g.at(s * L / 2, 0, 0, () => {
    const u0 = s > 0 ? -zs1 : zfb, u1 = s > 0 ? -zfb : zs1;
    gridWall(g, lod, R, W, u0, u1, 0.9, yc, { sp: 3.3, w: 1.7, rows: rowsF, pil: 0.5, pilD: 0.14, lit: 0.1 }); g.box(ST, u0, 0, 0, u1, 0.9, 0.06, { only: 'ZY', color: GRANITE });
  }, s * PI / 2);
  g.at(0, 0, zfb, () => { for (const [a, b] of [[-L / 2, -aw / 2], [aw / 2, L / 2]]) if (b - a > 0.3) g.box(W, a, 0, -0.01, b, yc, 0, { only: 'Z' }); }, PI);
  if (!c.flank) for (const s of [-1, 1]) g.box(W, s < 0 ? -L / 2 : L / 2 - 0.6, 0, zg, s < 0 ? -L / 2 + 0.6 : L / 2, yc, z0, { only: s < 0 ? 'xZX' : 'XZx' });   // end walls of an open portico
  g.box('concrete_cracked', -L / 2 + 0.3, Hf, zfb + 0.3, L / 2 - 0.3, Hf + 0.02, z0 + 0.3, { only: 'Y', color: FELT });
  // ---- auditorium: ribbed blank box
  const rib = (u0, u1, y0, y1) => { const n = Math.max(1, Math.round((u1 - u0) / 3.6)); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * i / n; g.box(W, Math.max(u0, u - 0.3), y0, 0, Math.min(u1, u + 0.3), y1, 0.3, { skip: 'yz' }); } };
  const zft = c.fly ? zbk + c.flyD : zbk;                                 // front of the fly tower
  sides(g, -aw / 2, aw / 2, zbk, zfb, (s, u0, u1) => {
    if (s === 'Z') { g.box(W, u0, Hf, -0.01, u1, Ha, 0, { only: 'Z' }); if (!lod) { rib(u0, u1, Hf, Ha - 0.5); mosaic(g, lod, -Math.min(aw * 0.3, 7), Math.min(aw * 0.3, 7), Hf + 0.7, Ha - 1.0, 0.02, c.seed + 21); } }
    else if (s === 'z') {                                                 // back: stage door, dock shutter, dressing-room windows
      const yb = c.fly ? Ha + c.fly : Ha;
      gridWall(g, lod, R, W, u0, u1, 0, yb, { sp: 3.6, w: 1.5, rows: [[4.6, 6.2], [7.6, 9.2]].filter((r) => r[1] < yb - 1), skip: (cu) => Math.abs(cu) < u1 * 0.28, extra: [[-1.8, 1.8, 0, 3.8], [u1 * 0.6 - 0.6, u1 * 0.6 + 0.6, 0, 2.2]], pil: 0.6, pilD: 0.3 });
      g.box('metal_shutter', -1.8, 0, lod ? 0.004 : -0.2, 1.8, 3.8, lod ? 0.006 : -0.18, { only: 'Z', color: [0.8, 0.82, 0.85] }); g.box('metal_paint', u1 * 0.6 - 0.6, 0, lod ? 0.004 : -0.2, u1 * 0.6 + 0.6, 2.2, lod ? 0.006 : -0.18, { only: 'Z', color: hex(0x5a3a28) });
      if (!lod) { g.box('concrete', -2.4, 3.95, 0, 2.4, 4.1, 1.6, {}); g.box('concrete', -2.2, 0, 0, 2.2, 0.25, 2.0, { skip: 'yz' }); }
    } else {                                                              // long sides: ribs, fire exits with canopies
      const ua = s === 'X' ? u0 : u0, len = u1 - u0;
      g.box(W, u0, 0, -0.01, u1, Ha, 0, { only: 'Z' });
      if (lod) return; rib(u0, u1, 0, Ha - 0.5);
      for (const f of len > 16 ? [0.3, 0.7] : [0.5]) { const cu = ua + len * f + 1.8; g.box('metal_paint', cu - 0.8, 0.3, 0.0, cu + 0.8, 2.5, 0.02, { only: 'Z', color: hex(0x6a4a34) }); g.box('frame', cu - 0.02, 0.3, 0.02, cu + 0.02, 2.5, 0.04, { skip: 'z', color: [0.1, 0.1, 0.1] });
        g.box('concrete', cu - 1.2, 2.75, 0, cu + 1.2, 2.9, 1.3, {}); g.box('concrete', cu - 1.1, 0, 0, cu + 1.1, 0.3, 1.2, { skip: 'yz' }); g.box('concrete', cu - 1.1, 0, 1.2, cu + 1.1, 0.15, 1.5, { skip: 'yz' }); }
    }
    g.box(TR, u0 - 0.15, (s === 'z' && c.fly ? Ha + c.fly : Ha) - 0.5, 0, u1 + 0.15, (s === 'z' && c.fly ? Ha + c.fly : Ha), 0.18, { skip: lod ? 'zyY' : 'z' });
    if (s !== 'Z') g.box(ST, u0, 0, 0, u1, 0.6, 0.05, { only: 'ZY', color: GRANITE });
  });
  g.box('concrete_cracked', -aw / 2, Ha - 0.02, zft, aw / 2, Ha, zfb, { only: 'Y', color: FELT });
  if (c.fly) {
    const yt = Ha + c.fly; g.box(W, -aw / 2, Ha, zbk, aw / 2, yt, zft, { only: 'xXZ' }); g.box('concrete_cracked', -aw / 2, yt - 0.02, zbk, aw / 2, yt, zft, { only: 'Y', color: FELT });
    g.box(TR, -aw / 2 - 0.15, yt - 0.5, zbk - 0.0, aw / 2 + 0.15, yt, zft + 0.15, { only: 'xXZ' });
  }
  if (!lod) for (let i = 0; i < 3; i++) { const x = -aw * 0.3 + i * aw * 0.3, z = (zft + zfb) / 2; g.box('metal_corrugated', x - 0.7, Ha, z - 0.7, x + 0.7, Ha + 0.9, z + 0.7, { skip: 'y', color: [0.8, 0.8, 0.8] }); }   // roof vents
}
const DKS = [
  { name: 'culture_cinema_30', L: 30, D: 20, pod: 0.9, pdp: 3.0, Hf: 8.4, fb: 5.0, flank: 0, np: 13, fins: true, nd: 3, frieze: true, aw: 0.82, rise: 2.4, seed: 11 },
  { name: 'culture_dk_45', L: 45, D: 30, pod: 1.2, pdp: 4.0, Hf: 11.2, fb: 8.0, flank: 6.6, np: 8, nd: 3, aw: 0.72, rise: 3.2, fly: 3.6, flyD: 6.5, seed: 13 },
  { name: 'culture_dk_65', L: 65, D: 45, pod: 1.35, pdp: 5.0, Hf: 13.2, fb: 12.0, flank: 10.5, np: 10, nd: 5, aw: 0.68, rise: 3.6, fly: 5.0, flyD: 9.5, seed: 17 },
];
for (const c of DKS) def(c.name, { kind: 'merge', lods: 2, size: [c.L, c.Hf + c.rise + (c.fly || 0), c.D], doors: [[0, c.D / 2 - Math.round(c.pod / 0.15) * 0.3 - c.pdp, 0, 1.8]] }, (g, lod) => dk(g, lod, c));

// ------------------------------------------------------------------------------------------------ sports hall
// One tall hall with glazed bays between concrete piers under a curved (or pitched) sheet roof; low glazed entrance block on the street side.
function sport(g, lod, c) {
  const R = RNG(c.seed), { L, D, He } = c, flat = lod > 0, W = c.brick ? 'brick_yellow' : 'plaster', RC = c.roofCol || [0.8, 0.86, 0.9];
  const x0 = -L / 2 + 0.6, x1 = L / 2 - 0.6, zb = -D / 2 + 0.6, zfb = D / 2 - 1.6, zf = zfb - c.ed, ew = c.ew, eh = 4.6, fl = 0.45;
  const roofY = (t) => He + c.rise * (c.gable ? 1 - Math.abs(2 * t - 1) : 1 - (2 * t - 1) ** 2);
  // long walls: piers and tall glazing
  const longWall = (u0, u1, front) => {
    const n = Math.max(2, Math.round((u1 - u0) / 5.4)), bw = (u1 - u0) / n, ops = [], yT = He - 1.0;
    for (let i = 0; i < n; i++) { const a = u0 + i * bw + 0.75, b = u0 + (i + 1) * bw - 0.75, cu = (a + b) / 2, hid = front && Math.abs(cu) < ew / 2 + 0.3; ops.push([a, b, hid ? eh + 0.5 : 2.7, yT]); }
    wall(g, W, u0, u1, 0.6, He, ops, { flat, rev: 0.3 });
    for (const [a, b, c0, c1] of ops) { glazing(g, lod, R, a, b, c0, c1, lod ? 0.006 : -0.25, { pane: 1.15, rows: [c0 + (c1 - c0) / 3, c0 + (c1 - c0) * 2 / 3], frameCol: hex(0xd8d6cc), lit: 0.1 }); if (!lod) g.box('concrete', a - 0.1, c0 - 0.12, 0, b + 0.1, c0, 0.12, { skip: 'z' }); }
    g.box('concrete', u0, 0, 0, u1, 0.6, 0.06, { only: 'ZY', color: [0.7, 0.7, 0.7] });
    for (let i = 0; i <= n; i++) { const u = u0 + i * bw; g.box('concrete', Math.max(u0, u - 0.32), 0, 0, Math.min(u1, u + 0.32), He, 0.45, { skip: lod ? 'yzY' : 'yz' }); }
    g.box('concrete', u0, He - 0.55, 0, u1, He, 0.5, { skip: 'zY' });
  };
  g.at(0, 0, zf, () => longWall(x0, x1, true)); g.at(0, 0, zb, () => longWall(-x1, -x0, false), PI);
  // gable ends
  const N = c.gable ? 2 : (lod ? 6 : 12);
  for (const s of [-1, 1]) g.at(s > 0 ? x1 : x0, 0, 0, () => {
    const u0 = s > 0 ? -zf : zb, u1 = s > 0 ? -zb : zf, uc = (u0 + u1) / 2, ops = [-0.3, 0, 0.3].map((f) => [uc + (u1 - u0) * f - 0.6, uc + (u1 - u0) * f + 0.6, 3.2, He - 0.2]);
    ops.push([uc + (u1 - u0) * 0.15 - 0.7, uc + (u1 - u0) * 0.15 + 0.7, 0.6, 2.7]); ops.sort((p, q) => p[0] - q[0]);
    wall(g, W, u0, u1, 0.6, He, ops, { flat, rev: 0.3 });
    for (const [a, b, c0, c1] of ops) { if (c0 < 1) g.box('metal_paint', a, c0, lod ? 0.004 : -0.3, b, c1, lod ? 0.006 : -0.28, { only: 'Z', color: hex(0x4a5a66) }); else glazing(g, lod, R, a, b, c0, c1, lod ? 0.006 : -0.25, { nx: 1, rows: [c0 + (c1 - c0) / 3, c0 + (c1 - c0) * 2 / 3], frameCol: hex(0xd8d6cc) }); }
    for (let i = 0; i < N; i++) { const t0 = i / N, t1 = (i + 1) / N; g.tri(W, [uc, He, 0], [u0 + (u1 - u0) * t1, roofY(t1), 0], [u0 + (u1 - u0) * t0, roofY(t0), 0], { uv: [[uc, He], [u0 + (u1 - u0) * t1, roofY(t1)], [u0 + (u1 - u0) * t0, roofY(t0)]] }); }
    g.box('concrete', u0, 0, 0, u1, 0.6, 0.06, { only: 'ZY', color: [0.7, 0.7, 0.7] });
    for (const u of [u0, u1]) g.box('concrete', Math.min(u, u + (u === u0 ? 0.6 : -0.6)), 0, 0, Math.max(u, u + (u === u0 ? 0.6 : -0.6)), He, 0.2, { skip: 'yz' });
    if (!lod) { g.box('concrete', u0, He - 0.3, 0, u1, He, 0.2, { skip: 'z' }); g.box('concrete', uc + (u1 - u0) * 0.15 - 1.0, 0, 0, uc + (u1 - u0) * 0.15 + 1.0, 0.6, 1.0, { skip: 'yz' }); }
  }, s * PI / 2);
  // roof: sheet skin over the whole hall with a fascia at each gable end
  { const e = 0.55, za = zb - e, zc = zf + e, xa = x0 - 0.45, xc = x1 + 0.45;
    for (let i = 0; i < N; i++) { const t0 = i / N, t1 = (i + 1) / N, za0 = za + (zc - za) * t0, za1 = za + (zc - za) * t1, y0 = roofY(t0) + 0.12, y1 = roofY(t1) + 0.12;
      g.quad('metal_corrugated', [xc, y0, za0], [xa, y0, za0], [xa, y1, za1], [xc, y1, za1], { color: RC });
      for (const [x, sgn] of [[xa, -1], [xc, 1]]) { const A = [x, y0 - 0.3, za0], B = [x, y0 - 0.3 + (y1 - y0), za1], C = [x, y1, za1], Dd = [x, y0, za0]; if (sgn > 0) g.quad('metal_paint', B, A, Dd, C, { color: [0.85, 0.85, 0.85] }); else g.quad('metal_paint', A, B, C, Dd, { color: [0.85, 0.85, 0.85] }); }
    }
    g.box('metal_paint', xa, He - 0.2, zc - 0.05, xc, He + 0.14, zc + 0.08, { skip: 'z', color: [0.85, 0.85, 0.85] }); g.box('metal_paint', xa, He - 0.2, za - 0.08, xc, He + 0.14, za + 0.05, { skip: 'Z', color: [0.85, 0.85, 0.85] });
    if (!lod) { const nv = Math.max(2, Math.round(L / 12)); for (let i = 0; i < nv; i++) { const x = xa + (xc - xa) * (i + 0.5) / nv, zr = (za + zc) / 2, y = He + c.rise; g.cyl('metal_corrugated', x, zr, y - 0.1, y + 0.7, 0.45, 0.45, { seg: 8, color: [0.85, 0.85, 0.85] }); g.cyl('metal_corrugated', x, zr, y + 0.7, y + 1.0, 0.65, 0.1, { seg: 8, color: [0.85, 0.85, 0.85] }); } }
  }
  // ---- entrance block
  const ea = -ew / 2, eb = ew / 2, nb = Math.max(3, Math.round(ew / 3.4) | 1), bz = hex(0x3a4650);
  g.at(0, 0, zfb, () => {
    const bw = ew / nb, ops = []; for (let i = 0; i < nb; i++) ops.push([ea + i * bw + 0.35, ea + (i + 1) * bw - 0.35, fl, 3.1]);
    wall(g, 'mosque_white', ea, eb, 0, eh, ops, { flat, rev: 0.3 });
    ops.forEach(([a, b], i) => { const mid = Math.abs(i - (nb - 1) / 2) <= (nb > 3 ? 1 : 0); const z = lod ? 0.006 : -0.25;
      if (mid) { doors(g, lod, R, (a + b) / 2 - 0.95, (a + b) / 2 + 0.95, fl, 2.3, z, { frameCol: bz }); g.box('glass', a, fl, z - 0.03, b, 3.1, z - 0.01, { only: 'Z', color: glassTint(R), fit: true }); if (!lod) g.box('frame', a, fl + 2.3, z, b, fl + 2.4, z + 0.08, { skip: 'z', color: bz }); }
      else { glazing(g, lod, R, a, b, fl + 0.6, 3.1, z, { pane: 1.3, frameCol: bz, lit: 0.15 }); g.box('mosque_white', a, fl, z - 0.01, b, fl + 0.6, z, { only: 'Z', color: [0.75, 0.78, 0.8] }); } });
    const sw = Math.min(6.4, ew * 0.5); sign(g, 'SPORT', -sw / 2, 3.25 + (1.3 - sw / 4) / 2, sw, 0.03);
    // canopy and steps
    const ca = -bw * (nb > 3 ? 1.5 : 0.5) - 0.4, cb = -ca;
    g.box('concrete', ca, 3.12, 0, cb, 3.3, 1.5, { skip: 'z' }); if (!lod) for (const x of [ca + 0.25, cb - 0.25]) g.cyl('metal_paint', x, 1.3, fl, 3.12, 0.06, 0.06, { seg: 6, color: [0.75, 0.75, 0.75] });
    g.box('concrete', ca, 0, 0, cb, fl, 0.7, { skip: 'yz' }); for (let k = 1; k <= 2; k++) g.box('concrete', ca, 0, 0.7, cb, fl - k * 0.15, 0.7 + k * 0.3, { only: lod ? 'YZ' : 'YZxX' });
    g.box('concrete', ea - 0.1, eh - 0.25, 0, eb + 0.1, eh, 0.15, { skip: 'z' });
  });
  for (const s of [-1, 1]) g.at(s * ew / 2, 0, 0, () => { const u0 = s > 0 ? -zfb : zf, u1 = s > 0 ? -zf : zfb; gridWall(g, lod, R, 'mosque_white', u0, u1, 0, eh, { sp: 3, w: 1.5, rows: [[1.4, 3.0]], frameCol: bz }); g.box('concrete', u0, eh - 0.25, 0, u1, eh, 0.15, { skip: 'z' }); }, s * PI / 2);
  g.box('concrete_cracked', ea, eh - 0.02, zf, eb, eh, zfb, { only: 'Y', color: FELT });
}
const SPORTS = [
  { name: 'culture_sport_30', L: 30, D: 20, He: 6.6, rise: 2.6, gable: true, brick: true, ed: 3.6, ew: 11, seed: 23, roofCol: [0.72, 0.5, 0.45] },
  { name: 'culture_sport_45', L: 45, D: 30, He: 8.4, rise: 4.2, ed: 4.6, ew: 20, seed: 25 },
  { name: 'culture_sport_65', L: 65, D: 45, He: 10.5, rise: 6.5, ed: 5.6, ew: 30, seed: 27, roofCol: [0.7, 0.86, 0.8] },
];
for (const c of SPORTS) def(c.name, { kind: 'merge', lods: 2, size: [c.L, c.He + c.rise + 1, c.D], doors: [[0, c.D / 2 - 1.6, 0, 1.9]] }, (g, lod) => sport(g, lod, c));

// ------------------------------------------------------------------------------------------------ museum / library
// Two storeys behind a loggia of tall pointed arches on stone piers, a raised central portal bay, tile frieze; low dome on the larger one.
function museum(g, lod, c) {
  const R = RNG(c.seed), { L, D } = c, flat = lod > 0, W = 'plaster', ST = 'marble', TR = 'mosque_white', PL = 0.8, H = c.H || 9.4, ak = lod ? 'pointed_lo' : 'pointed';
  const sd = 1.5, zA = D / 2 - sd - 0.5, ld = 2.6, zw = zA - ld, zb = -D / 2 + 0.5, x0 = -L / 2 + 0.5, x1 = L / 2 - 0.5, cw = c.cw || 6.4, Hc = H + 1.7, bz = hex(0x4a3a2a);
  const n = c.n, bw = (x1 - x0 - cw) / (2 * n), yS = H - 3.3, yAp = H - 1.75;
  // steps and loggia floor
  g.box(ST, x0, 0, zw, x1, PL, zA + 0.5, { only: 'YZxX', color: STONE });
  for (let k = 1; k <= 4; k++) g.box(ST, -cw / 2 - 3, 0, zA + 0.5, cw / 2 + 3, PL - k * 0.16, zA + 0.5 + k * 0.3, { only: lod ? 'YZ' : 'YZxX', color: STONE });
  // arcade wings
  for (const s of [-1, 1]) g.at(0, 0, zA, () => {
    const a = s < 0 ? x0 : cw / 2, b = s < 0 ? -cw / 2 : x1, ops = []; for (let i = 0; i < n; i++) ops.push([a + i * bw + 0.55, a + (i + 1) * bw - 0.55, PL, yS, yAp, ak]);
    awall(g, ST, a, b, PL, H, ops, { rev: 0.6, flat, color: STONE, noSill: true });
    if (lod) for (const o of ops) archFill(g, W, o[0], o[1], o[2], o[3], o[4], 0.01, { kind: ak, color: [0.45, 0.45, 0.47] });
    g.box('mosque_tile', a, H - 1.35, 0, b, H - 0.6, 0.04, { only: lod ? 'Z' : 'Zy' });
    if (!lod) for (let i = 0; i <= n; i++) { const u = a + i * bw; g.box(ST, Math.max(a, u - 0.3), PL, 0, Math.min(b, u + 0.3), H - 1.4, 0.12, { skip: 'yz', color: STONE }); }
  });
  if (!lod) g.at(0, 0, zA - 0.6, () => { for (const [a, b] of [[-x1, -cw / 2], [cw / 2, -x0]]) { const ops = []; for (let i = 0; i < n; i++) ops.push([a + i * bw + 0.55, a + (i + 1) * bw - 0.55, PL, yS, yAp, 'pointed_lo']); awall(g, ST, a, b, PL, H - 0.9, ops, { rev: 0.01, color: mul3(STONE, 0.9), noSill: true }); } }, PI);
  g.box(TR, x0, H - 0.9, zw, x1, H - 0.88, zA - 0.6, { only: 'y' });       // loggia ceiling
  for (const s of [-1, 1]) g.box(ST, s < 0 ? x0 : x1 - 0.5, PL, zw, s < 0 ? x0 + 0.5 : x1, H, zA, { only: s < 0 ? 'X' : 'x', color: STONE });
  // central portal bay: a taller frame with one big arch
  g.at(0, 0, zA + 0.5, () => {
    const iw = cw - 2.2, ys = H - 2.6, ya = H - 0.3;
    g.box(ST, -cw / 2, PL, -0.5 - ld, cw / 2, Hc, 0, { only: 'xXz', color: STONE });
    awall(g, ST, -cw / 2, cw / 2, PL, Hc, [[-iw / 2, iw / 2, PL, ys, ya, ak]], { rev: lod ? 0 : 0.5 + ld - 0.02, flat, color: STONE, revMat: TR, noSill: true });
    if (lod) archFill(g, W, -iw / 2, iw / 2, PL, ys, ya, 0.01, { kind: ak, color: [0.45, 0.45, 0.47] });
    g.box('mosque_tile', -cw / 2 + 0.3, Hc - 1.15, 0, cw / 2 - 0.3, Hc - 0.4, 0.04, { only: lod ? 'Z' : 'Zy' });
    if (c.sign && !lod) sign(g, c.sign, -1.8, H + 0.08, 3.6, 0.045, 0.5);
    g.box(TR, -cw / 2 - 0.15, Hc - 0.25, -0.5 - ld, cw / 2 + 0.15, Hc, 0.15, {});
    if (!lod) for (const s of [-1, 1]) { g.box('mosque_tile', s * (cw / 2 - 0.3) - 0.22, PL + 1.2, 0, s * (cw / 2 - 0.3) + 0.22, Hc - 1.5, 0.04, { only: 'Z' }); }
  });
  // window wall behind the loggia
  g.at(0, 0, zw, () => {
    const rows = [[PL + 0.9, PL + 3.3], [PL + 4.9, PL + 7.0]];
    for (const [a, b] of [[x0, -cw / 2], [cw / 2, x1]]) gridWall(g, lod, R, W, a, b, PL, H - 0.9, { sp: bw, w: Math.min(2.0, bw - 1.6), rows, frameCol: bz, lit: 0.15 });
    wall(g, W, -cw / 2, cw / 2, PL, H - 0.3, [[-1.2, 1.2, PL, PL + 2.9], [-1.2, 1.2, PL + 3.6, PL + 6.2]], { flat, rev: 0.25 });
    doors(g, lod, R, -1.2, 1.2, PL, 2.9, lod ? 0.006 : -0.2, { solid: true, col: TIMBER }); glazing(g, lod, R, -1.2, 1.2, PL + 3.6, PL + 6.2, lod ? 0.006 : -0.2, { nx: 3, frameCol: bz, lit: 0.3, rows: [PL + 4.9] });
  });
  // sides and back
  const rows2 = [[PL + 0.9, PL + 3.0], [PL + 4.9, PL + 6.8]];
  sides(g, x0, x1, zb, zA, (s, u0, u1) => {
    gridWall(g, lod, R, W, u0, u1, PL, H, { sp: 3.9, w: 1.7, rows: rows2, pil: 0.6, pilD: 0.14, pilTop: H - 0.6, frameCol: bz, lit: 0.1, skip: s === 'z' ? (cu) => Math.abs(cu) < 1.5 : null, extra: s === 'z' ? [[-0.7, 0.7, PL, PL + 2.2]] : [] });
    if (s === 'z') { g.box('metal_paint', -0.7, PL, lod ? 0.004 : -0.2, 0.7, PL + 2.2, lod ? 0.006 : -0.18, { only: 'Z', color: hex(0x5a3a28) }); if (!lod) for (let k = 0; k < 4; k++) g.box('concrete', -1.1, 0, 0, 1.1, PL - k * 0.2, 0.5 + k * 0.3, { only: 'YZxX' }); }
    g.box(ST, u0 - 0.04, 0, 0, u1 + 0.04, PL, 0.06, { only: 'ZY', color: GRANITE });
  }, 'Xzx');
  // cornice, parapet, roof
  g.box(TR, x0 - 0.45, H - 0.3, zb - 0.45, x1 + 0.45, H, zA + 0.45, { skip: '' }); g.box(W, x0, H, zb, x1, H + 0.6, zA, { skip: 'y' }); g.box('concrete_cracked', x0, H + 0.58, zb, x1, H + 0.6, zA, { only: 'Y', color: FELT });
  if (c.dome) { const hz = (zb + zw) / 2; g.at(0, 0, hz, () => { g.prism(W, ngon(c.dome * 1.35, 8, PI / 8), H + 0.6, H + 1.5, { caps: 't' }); g.lathe('mosque_tile', 0, 0, [[c.dome * 1.05, H + 1.5], [c.dome * 1.05, H + 2.9]], { seg: lod ? 10 : 20 }); g.lathe(TR, 0, 0, [[c.dome * 1.05, H + 2.9], [c.dome * 1.12, H + 3.0], [c.dome * 1.12, H + 3.2], [c.dome, H + 3.2]], { seg: lod ? 10 : 20 });
    ribDome(g, 'dome_tile', 0, 0, H + 3.2, c.dome, { ribs: 0, seg: 20, lod, prof: [[1, 0], [0.98, 0.2], [0.9, 0.42], [0.76, 0.6], [0.56, 0.75], [0.3, 0.86], [0, 0.92]] }); if (!lod) g.cyl('gold', 0, 0, H + 3.2 + 0.9 * c.dome, H + 4.6 + 0.9 * c.dome, 0.12, 0.02, { seg: 5 }); }); }
  else if (!lod) { g.box(W, -3, H + 0.6, zb + 3, 3, H + 1.6, zb + 7, { skip: 'y' }); for (const s of [-1, 1]) g.quad('glass', [-3 * s, H + 1.6, zb + 5 + 2.2 * s], [3 * s, H + 1.6, zb + 5 + 2.2 * s], [3 * s, H + 2.5, zb + 5], [-3 * s, H + 2.5, zb + 5], { color: [0.8, 0.8, 0.8] }); }   // roof lantern
}
const MUSEUMS = [
  { name: 'culture_library_30', L: 30, D: 20, n: 3, cw: 6.0, sign: 'KUTUBXONA', seed: 31 },
  { name: 'culture_museum_45', L: 45, D: 30, n: 4, cw: 7.4, H: 10.2, dome: 4.6, seed: 33 },
];
for (const c of MUSEUMS) def(c.name, { kind: 'merge', lods: 2, size: [c.L, (c.H || 9.4) + (c.dome ? 3.2 + c.dome * 1.2 : 1.7), c.D], doors: [[0, c.D / 2 - 2 - 2.6, 0, 2.4]] }, (g, lod) => museum(g, lod, c));

defFamily('culture', {
  type: 'prefab', use: { struct: ['PUBLIC'], kinds: ['CULTURE'], weight: 4 },
  variants: [...DKS, ...SPORTS, ...MUSEUMS].map((c) => ({ part: c.name, size: [c.L, c.D], fill: [0.55, 1] })),
  tints: [hex(0xe6dcc0), hex(0xd9d4c8), hex(0xe2cfb4), hex(0xd3dbd6), hex(0xead9c9)].map((c) => mul3(c, 1.65)), tintMats: ['plaster'],
});
