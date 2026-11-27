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
  const col = o.color, iw = pw * 0.54, fr = Math.min(0.55, pw * 0.07), yAp = ph - 2.25, ySp = yAp - iw * 0.62, id = pd + 0.35, r1t = ph - 1.75;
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
  ribDome(g, 'dome_tile', 0, 0, y2, Rd, { ribs: o.ribs || 20, rs: o.rs || 3, lod, coarse: o.coarse });
  finial(g, 0, y2 + 1.25 * Rd, 0, o.fs || Math.max(0.55, Rd * 0.3), { lod, moon: true });
}

// ------------------------------------------------------------------------------------------------ mosque
// c: L, D footprint; H wall top; skin 'brick' | 'plaster'; ad depth of the front ayvon; hc column height; pw, ph portal; Rd dome radius;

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
  const R = RNG(seed), m = 'relig_paint', cx = (u0 + u1) / 2, cy = (y0 + y1) / 2, w = u1 - u0, h = y1 - y0, rad = Math.min(w, h) / 2;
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
  const t = 0.14; g.box('relig_white', u0 - t, y0 - t, z, u0, y1 + t, z + 0.05, { skip: 'z' }); g.box('relig_white', u1, y0 - t, z, u1 + t, y1 + t, z + 0.05, { skip: 'z' });
  g.box('relig_white', u0, y0 - t, z, u1, y0, z + 0.05, { skip: 'zxX' }); g.box('relig_white', u0, y1, z, u1, y1 + t, z + 0.05, { skip: 'zxX' });
}
const GRANITE = [0.42, 0.4, 0.4];