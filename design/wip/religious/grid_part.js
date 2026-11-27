
// ================================================================================================ construction grid
// Edge-frame helpers: x 0..CELL along the edge, y up, wall centred on z = 0, outside face at z = +WT/2.
const LATTICE = [1.55, 1.5, 1.38], PAINT = [hex(0x8a3b2e), hex(0x2f6f6a), hex(0xb78a3a), hex(0x3b5a8a)].map((c) => mul3(c, 2.6));
const archKind = (S, lod) => (S.archKind === 'round' ? (lod ? 'round_lo' : 'round5') : (lod ? 'pointed_lo' : 'pt5'));
const headH = (kind, hw) => (kind.startsWith('round') ? hw : hw * 1.45);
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
// Surround of an arched opening on the outside face: style.relTile 0 = ganch-white archivolt band, 1 = rectangular tile frame,
// 2 = tile panel over the whole piece between narrow pilaster strips.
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

// ---- wall pieces
// Arched window with a panjara lattice (or mullions where the style has none). c.opt.top caps the apex height (under a veranda roof).
defPiece('relig_arch_win', { open: 'window' }, (g, lod, c) => {
  const S = c.style, h = c.h, tall = h >= 4.4, hw = tall ? 0.42 : 0.36, kind = archKind(S, lod);
  const top = Math.min(h - (tall ? 0.8 : 0.45), c.opt?.top ?? 99), b0 = tall ? Math.max(0.9, Math.min(1.3, top - 2.4)) : 0.95;
  const op = [CELL / 2 - hw, CELL / 2 + hw, b0, top - headH(kind, hw), top, kind];
  archSlab(g, lod, c, op); surround(g, lod, c, op, { top: c.opt?.top });
  const R = c.R, glass = R.chance(S.glassLit ?? 0.08) ? 'glass_lit' : 'glass', zg = WT / 2 - (S.reveal ?? 0.13);
  if (lod) { archFill(g, glass, op[0], op[1], op[2], op[3], op[4], WT / 2 + 0.035, { kind, color: glassTint(R) }); return; }
  archFill(g, glass, op[0], op[1], op[2], op[3], op[4], zg, { kind, color: glassTint(R) });
  archFill(g, 'glass', op[0], op[1], op[2], op[3], op[4], zg - 0.01, { kind, dir: -1, color: [0.6, 0.62, 0.62] });
  if (S.lattice !== null) panjara(g, op[0], op[1], op[2], op[3], op[4], zg + 0.05, { sp: 0.24, w: 0.045, color: S.lattice || LATTICE, kind });
  else { const fc = S.frames[0]; g.box('frame', CELL / 2 - 0.03, b0, zg, CELL / 2 + 0.03, top - 0.05, zg + 0.05, { skip: 'z', color: fc }); g.box('frame', op[0], op[3] - 0.03, zg, op[1], op[3] + 0.03, zg + 0.05, { skip: 'z', color: fc }); }
  if (c.outside) g.box('marble', op[0] - 0.08, b0 - 0.07, WT / 2 - 0.02, op[1] + 0.08, b0, WT / 2 + 0.07, { skip: 'z', color: STONE });
});
// Blind arched niche, tile-backed in tiled styles.
defPiece('relig_niche', {}, (g, lod, c) => {
  const S = c.style, hw = 0.45, kind = archKind(S, lod), top = Math.min(c.h - 0.5, c.opt?.top ?? 99), b0 = (c.ground && c.outside ? S.plinthH || 0 : 0) + 0.3;
  const op = [CELL / 2 - hw, CELL / 2 + hw, b0, top - headH(kind, hw), top, kind];
  archSlab(g, lod, c, op, { depth: 0.12 });
  const t = c.outside ? S.relTile || 0 : 0, m = t ? 'relig_tile' : (c.outside ? S.ext : S.int), col = t ? WHITE : mul3(c.outside ? S.extTint : S.intTint, 0.86);
  archFill(g, m, op[0], op[1], op[2], op[3], op[4], lod ? WT / 2 + 0.02 : WT / 2 - 0.12, { kind, color: col });
  if (t === 2) surround(g, lod, c, op, { top: c.opt?.top }); else if (t === 0) surround(g, lod, c, op);
});
// Arched doorway: open to 2.25 m, timber frame, lattice tympanum in the arch head.
defPiece('relig_arch_door', { open: 'door', door: [0.28, 1.22] }, (g, lod, c) => {
  const S = c.style, kind = archKind(S, lod), ya = Math.min(c.h - 0.15, 2.9), ys = Math.min(2.25, ya - 0.45), op = [0.2, 1.3, 0, ys, ya, kind];
  archSlab(g, lod, c, op); surround(g, lod, c, op, { top: c.opt?.top });
  if (lod) { archFill(g, 'planks', 0.2, 1.3, 0, ys, ya, WT / 2 + 0.035, { kind, color: mul3(TIMBER_DK, 0.5) }); return; }
  const f = (a, b, d, e) => g.box('planks', a, b, -0.07, d, e, 0.07, { skip: 'yY', color: TIMBER_DK });
  f(0.2, 0, 0.28, ys); f(1.22, 0, 1.3, ys); f(0.2, ys - 0.12, 1.3, ys);
  archFill(g, 'glass', 0.2, 1.3, ys, ys, ya, -0.03, { kind, color: [0.5, 0.5, 0.5] });
  if (S.lattice !== null) panjara(g, 0.2, 1.3, ys, ys, ya, 0.02, { sp: 0.2, w: 0.04, color: S.lattice || LATTICE, kind });
  if (c.outside) g.box('marble', 0.1, -0.03, WT / 2 - 0.05, 1.4, 0.03, WT / 2 + 0.2, { skip: 'yz', color: STONE });
});
// Wall with a framed majolica panel (between narrow pilaster strips, so a run of them reads as a tiled arcade of panels).
defPiece('relig_tile_panel', {}, (g, lod, c) => {
  wallSlab(g, lod, c); if (!c.outside) return;
  const S = c.style, y0 = Math.max(0.9, (c.ground ? S.plinthH || 0 : 0) + 0.35), y1 = Math.min(c.h - 0.6, c.opt?.top ?? 99), z = WT / 2;
  if (y1 - y0 < 0.6) return;
  if (lod) { g.box('relig_tile', 0.12, y0, z, CELL - 0.12, y1, z + 0.03, { only: 'Z' }); return; }
  g.box('relig_tile', 0.12, y0, z, CELL - 0.12, y1, z + 0.03, { skip: 'z' });
  const m = S.trim, col = S.trimTint, w = 0.07, zt = z + 0.05;
  g.box(m, 0.12 - w, y0 - w, z, 0.12, y1 + w, zt, { skip: 'zy' }); g.box(m, CELL - 0.12, y0 - w, z, CELL - 0.12 + w, y1 + w, zt, { skip: 'zy' });
  g.box(m, 0.12, y1, z, CELL - 0.12, y1 + w, zt, { skip: 'zxX' }); g.box(m, 0.12, y0 - w, z, CELL - 0.12, y0, zt, { skip: 'zxX' });
});
// Foyer curtain glazing: full storey, slim bronze frames, a transom at door height; neighbours join into one glass wall.
defPiece('relig_glass', { open: 'window' }, (g, lod, c) => {
  const y0 = c.ground ? 0.35 : 0.12, y1 = c.h - 0.3, hole = [WT / 2, CELL - WT / 2, y0, y1]; wallSlab(g, lod, c, [hole]);
  const S = c.style, R = c.R, z = WT / 2 - 0.1, glass = R.chance(S.glassLit ?? 0.1) ? 'glass_lit' : 'glass';
  g.box(glass, hole[0], y0, z - 0.02, hole[1], y1, z, { only: 'Z', color: glassTint(R), fit: true }); if (lod) return;
  g.box('glass', hole[0], y0, z - 0.04, hole[1], y1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  const fc = S.frames[0], f = (a, b, d, e) => g.box('frame', a, b, z, d, e, z + 0.08, { skip: 'z', color: fc });
  f(hole[0], y0, hole[0] + 0.06, y1); f(hole[1] - 0.06, y0, hole[1], y1); f(hole[0], y0, hole[1], y0 + 0.08); f(hole[0], y1 - 0.08, hole[1], y1); f(hole[0], Math.min(y1 - 0.5, 2.7) - 0.04, hole[1], Math.min(y1 - 0.5, 2.7) + 0.04);
});
// Tall glazed bay of a sports hall: glass from 1.2 m to under the eave, mullion and two transoms.
defPiece('relig_glass_hi', { open: 'window' }, (g, lod, c) => {
  const y0 = 1.2, y1 = c.h - 0.8, hole = [0.12, CELL - 0.12, y0, y1]; wallSlab(g, lod, c, [hole]);
  const S = c.style, R = c.R, z = WT / 2 - 0.08;
  g.box(R.chance(S.glassLit ?? 0.1) ? 'glass_lit' : 'glass', hole[0], y0, z - 0.02, hole[1], y1, z, { only: 'Z', color: glassTint(R), fit: true }); if (lod) return;
  g.box('glass', hole[0], y0, z - 0.04, hole[1], y1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  const fc = S.frames[0], f = (a, b, d, e) => g.box('frame', a, b, z, d, e, z + 0.07, { skip: 'z', color: fc });
  f(hole[0], y0, hole[1], y0 + 0.07); f(hole[0], y1 - 0.07, hole[1], y1); f(CELL / 2 - 0.035, y0, CELL / 2 + 0.035, y1);
  for (const t of [1 / 3, 2 / 3]) { const y = y0 + (y1 - y0) * t; f(hole[0], y - 0.035, hole[1], y + 0.035); }
  if (c.outside) g.box('concrete', hole[0] - 0.05, y0 - 0.08, WT / 2 - 0.02, hole[1] + 0.05, y0, WT / 2 + 0.08, { skip: 'z' });
});
// Two windows stacked in one tall storey (annexes of halls that share the hall's eave height); one window below 5.5 m.
defPiece('relig_win2', { open: 'window' }, (g, lod, c) => {
  const w = c.style.window || { w: 1.1, h: 1.45, sill: 0.9 }, u0 = CELL / 2 - w.w / 2, u1 = CELL / 2 + w.w / 2;
  const holes = [[u0, u1, w.sill, w.sill + w.h]]; if (c.h >= 5.5) { const s2 = c.h / 2 + w.sill; holes.push([u0, u1, s2, Math.min(c.h - 0.4, s2 + w.h)]); }
  wallSlab(g, lod, c, holes); for (const h of holes) glaze(g, lod, c, ...h, {});
});

// ---- attachments
// Carved timber eave with a tile frieze under it (o.stone: moulded white cornice without the brackets). opt: p projection, e0 / e1
// extensions at the frame ends (from cornerExt), roof tint.
defPiece('relig_eave', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, p = o.p ?? 0.75, y = c.h, e0 = o.e0 ?? 0, e1 = o.e1 ?? 0, z0 = WT / 2, S = c.style;
  const mat = o.stone ? S.trim : 'planks', col = o.stone ? S.trimTint : TIMBER;
  if (lod) { g.box(mat, -e0, y - 0.3, z0, CELL + e1, y + 0.06, z0 + p, { only: 'ZYy', color: col }); return; }
  if (o.frieze !== false) g.box('relig_tile', 0, y - 1.0, z0, CELL, y - 0.45, z0 + 0.04, { only: 'ZYy' });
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
// Veranda / portico bay in front of the wall, depth opt.d (default two cells), roof at opt.h above the floor.
//   kind 'timber' (ayvon: carved columns, painted ceiling, sheet roof), 'pier' (stone piers and a heavy slab), 'fin' (thin deep fins),
//   'arcade' (pointed stone arches; opt.span cells per arch). opt.c0 / opt.c1 put a column at the start / end of the bay; e0 / e1 extend the roof.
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
    g.box('relig_paint', 0, hc + 0.325, z0, CELL, hc + 0.335, zc - 0.15, { only: 'y', color: PAINT[(c.R.int(0, 3))] });
    for (const x of [0.375, 1.125]) g.box('planks', x - 0.06, hc + 0.14, z0, x + 0.06, hc + 0.34, d + 0.45, { skip: 'Yz', color: TIMBER_DK });
    return;
  }
  if (kind === 'pier' || kind === 'fin') {
    const fin = kind === 'fin', pw = fin ? 0.28 : 0.8, pd = fin ? 1.5 : 0.8, hs = H - 0.85, zp = z0 + d - (fin ? 0.15 : 0.55);
    for (const x of cols) {
      g.box(fin ? 'relig_white' : 'marble', x - pw / 2, 0, zp - pd, x + pw / 2, hs, zp, { skip: 'yY', color: fin ? WHITE : STONE });
      if (!lod && !fin) { g.box('marble', x - pw / 2 - 0.1, 0, zp - pd - 0.1, x + pw / 2 + 0.1, 0.5, zp + 0.1, { skip: 'y', color: mul3(STONE, 0.8) }); g.box('marble', x - pw / 2 - 0.12, hs - 0.35, zp - pd - 0.12, x + pw / 2 + 0.12, hs, zp + 0.12, { skip: 'Y', color: STONE }); }
    }
    g.box('concrete', -e0, hs, z0, CELL + e1, H, z0 + d + 0.35, { skip: 'z' + (lod ? 'y' : '') + (e0 ? '' : 'x') + (e1 ? '' : 'X'), color: [1.06, 1.04, 1.0] });
    if (!lod) g.box('relig_white', -e0, hs - 0.06, z0 + d - 0.05, CELL + e1, hs, z0 + d + 0.3, { only: 'y' });
    return;
  }
  // arcade: front arch wall at z0 + d, 0.6 thick
  const span = o.span || 1, W = span * CELL, zf = z0 + d, zr = zf - 0.6, kd = lod ? 'pointed_lo' : 'pt5', hw = W / 2 - 0.36;
  const op = [0.36, W - 0.36, 0, H - 1.5 - headH(kd, hw), H - 1.5, kd], col = STONE;
  if (lod) { archFace(g, 'marble', col, 0, W, 0, H, null, zf, 1); archFill(g, 'plaster', op[0], op[1], 0, op[3], op[4], zf + 0.01, { kind: kd, color: [0.35, 0.35, 0.37] }); g.box('marble', 0, H - 0.05, z0, W, H, zf, { only: 'Y', color: col }); return; }
  archFace(g, 'marble', col, 0, W, 0, H, op, zf, 1); archFace(g, 'marble', col, 0, W, 0, H - 0.9, op, zr, -1); archSoffit(g, 'marble', col, op, zf, zr);
  g.box('relig_tile', 0.12, H - 1.2, zf, W - 0.12, H - 0.5, zf + 0.03, { only: 'ZYy' });
  g.box('marble', 0, H - 0.9, z0, W, H, zf, { skip: 'zZxX', color: col });
  if (o.end0) g.box('marble', 0, 0, zr, 0.01, H, zf, { only: 'x', color: col }); if (o.end1) g.box('marble', W - 0.01, 0, zr, W, H, zf, { only: 'X', color: col });
}
defPiece('relig_ayvon', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'timber'));
defPiece('relig_portico', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'pier'));
defPiece('relig_fins', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'fin'));
defPiece('relig_arcade', { type: 'att', lods: 2 }, (g, lod, c) => porch(g, lod, c, 'arcade'));
// Ornament panel (original pattern in the manner of Soviet facade mosaics) on one cell of wall; opt.y0 / y1.
defPiece('relig_mosaic', { type: 'att', lods: 2 }, (g, lod, c) => { const o = c.opt || {}; mosaic(g, lod, 0.1, CELL - 0.1, o.y0 ?? 1.2, o.y1 ?? c.h - 0.6, WT / 2 + 0.03, (o.seed ?? 7) + c.R.int(0, 3)); });
// Vertical rib / pilaster on a blank wall (auditoria, sports halls).
defPiece('relig_rib', { type: 'att', lods: 2 }, (g, lod, c) => { const S = c.style, w = c.opt?.w ?? 0.3; g.box(S.ext, -w, 0, WT / 2, w, c.h - (c.opt?.top ?? 0.3), WT / 2 + (c.opt?.d ?? 0.3), { skip: lod ? 'yzxX' : 'yz', color: S.extTint }); });
// Sign board from the atlas: opt.word, opt.y (bottom), opt.w (width, centred on the cell unless opt.x).
defPiece('relig_sign', { type: 'att', lods: 1 }, (g, lod, c) => { const o = c.opt || {}, w = o.w ?? 2.4; sign(g, o.word || 'KIRISH', (o.x ?? CELL / 2) - w / 2, o.y ?? c.h - 1.2, w, WT / 2 + (o.z ?? 0.04)); });

// ---- styles
const T = (h, k = 1.5) => hex(h).map((v) => v * k);
const RS = { int: 'relig_white', intTint: [1, 1, 1], trim: 'relig_white', trimTint: [1, 1, 1], plinth: 'marble', plinthTint: STONE, plinthH: 0.7, frames: [TIMBER_DK], reveal: 0.14, floor: 'carpet', floorTint: T(0x8a3b2e, 1.4), ceil: 'relig_white', glassLit: 0.12, window: { w: 0.8, h: 2.0, sill: 0.9 }, grilles: 0 };
defStyle('relig_brick', { ...RS, ext: 'brick_yellow', extTint: [1, 1, 1], relTile: 1 });
defStyle('relig_plaster', { ...RS, ext: 'relig_white', extTint: [1, 1, 1], relTile: 1, plinthTint: [0.62, 0.6, 0.58] });
defStyle('relig_tiled', { ...RS, ext: 'brick_yellow_b', extTint: [1, 1, 1], relTile: 2, lattice: [1.2, 1.15, 1.05] });
const CH = { trim: 'relig_white', trimTint: [1, 1, 1], plinth: 'plaster_worn', plinthTint: [0.62, 0.6, 0.58], plinthH: 0.6, archKind: 'round', lattice: null, relTile: 0, frames: [hex(0xe9e6da)], floor: 'tiles_floor', glassLit: 0.15, reveal: 0.16, grilles: 0 };
defStyle('relig_church_cream', { ...CH, ext: 'plaster', extTint: T(0xf0e2b8, 1.75) });
defStyle('relig_church_blue', { ...CH, ext: 'plaster', extTint: T(0xd9e4ec, 1.75) });
defStyle('relig_church_white', { ...CH, ext: 'plaster', extTint: T(0xf2efe6, 1.75) });
const DK = { trim: 'relig_white', trimTint: [1, 1, 1], plinth: 'marble', plinthTint: GRANITE, plinthH: 0.9, frames: [hex(0x5a4630)], floor: 'marble', window: { w: 1.4, h: 2.3, sill: 0.9 }, glassLit: 0.1, grilles: 0.1 };
defStyle('relig_dk_cream', { ...DK, ext: 'plaster', extTint: T(0xe6dcc0, 1.65) });
defStyle('relig_dk_grey', { ...DK, ext: 'plaster', extTint: T(0xd9d4c8, 1.65) });
defStyle('relig_dk_sand', { ...DK, ext: 'plaster', extTint: T(0xe2cfb4, 1.65) });
defStyle('relig_sport_brick', { ...DK, ext: 'brick_yellow', extTint: [1, 1, 1], plinth: 'concrete', plinthTint: [0.75, 0.75, 0.75], plinthH: 0.6, frames: [hex(0xd8d6cc)], floor: 'wood', window: { w: 1.2, h: 1.5, sill: 1.0 } });
defStyle('relig_sport_white', { ...DK, ext: 'plaster', extTint: T(0xe8e8e0, 1.6), plinth: 'concrete', plinthTint: [0.55, 0.6, 0.66], plinthH: 0.6, frames: [hex(0x3a4650)], floor: 'wood', window: { w: 1.2, h: 1.5, sill: 1.0 } });
defStyle('relig_museum', { ...DK, ext: 'plaster', extTint: T(0xead9c9, 1.65), relTile: 1, archKind: 'pointed', lattice: [1.5, 1.45, 1.35], frames: [hex(0x4a3a2a)], reveal: 0.15 });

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
// Interior walls (face 0) between the cells of `region` and the rest of `m`, with `doors` doorways spread along them.
function divide(L, nx, nz, m, region, doors = 1, piece = 'door') {
  const at = (a, i, j) => atM(nx, nz, a, i, j), list = [];
  for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) if (at(m, i, j - 1) && at(m, i, j) && at(region, i, j - 1) !== at(region, i, j)) list.push([i, j, 0, 0, 'wall', null]);
  for (let i = 1; i < nx; i++) for (let j = 0; j < nz; j++) if (at(m, i - 1, j) && at(m, i, j) && at(region, i - 1, j) !== at(region, i, j)) list.push([i, j, 1, 0, 'wall', null]);
  for (let d = 0; d < Math.min(doors, list.length); d++) list[Math.floor((d + 0.5) * list.length / doors)][4] = piece;
  L.walls.push(...list); return list;
}
function stairs(bp, k, i, j, dir) {
  bp.levels[k].stairs.push([i, j, dir]);
  for (let d = 0; d < 3; d++) { const a = dir === 0 ? i + d : dir === 2 ? i - d : i, b = dir === 1 ? j + d : dir === 3 ? j - d : j; if (bp.levels[k + 1].floor) bp.levels[k + 1].floor[a + b * bp.nx] = 0; }
}
// Small room in a corner of a mask: the cells of rectangle r inside m, walled off with one door (needs at least 4 cells).
function room(L, nx, nz, m, r) { const reg = rectMask(nx, nz, r, m); if (cellsOf(reg) >= 4 && cellsOf(reg) < cellsOf(m) - 4) divide(L, nx, nz, m, reg, 1); return reg; }
const EM = (i, j, ax, f) => { const x = i * CELL, z = j * CELL; if (ax === 0) return f >= 0 ? M.translate(x, 0, z) : M.mul(M.translate(x + CELL, 0, z), M.rotY(PI)); return f >= 0 ? M.mul(M.translate(x, 0, z + CELL), M.rotY(PI / 2)) : M.mul(M.translate(x, 0, z), M.rotY(-PI / 2)); };
// stone steps in front of a run of front edges (a platform of height y): count = round(y / 0.15)
function steps(g, lod, x0, x1, z, y) { const n = Math.max(1, Math.round(y / 0.16)); for (let k = 1; k < n + 1; k++) g.box('marble', x0, 0, z, x1, y - k * (y / (n + 1)) + 0.001, z + k * 0.32, { only: lod ? 'YZ' : 'YZxX', color: STONE }); }

// ================================================================================================ generators
// ---- mosque: prayer hall from the mask, ayvon (veranda) on the street side, pishtaq portal in its middle, minaret(s) at its ends,
// ribbed turquoise dome on a drum over the centre of the hall, small corner domes on large halls, imam / service rooms inside.
defGenerator('relig_mosque', {
  use: { struct: ['PUBLIC'], kinds: ['RELIGIOUS'], area: [60, 3600], weight: 6 },
  gen(s) {
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x2f1) >>> 0), A = cellsOf(mask) * CELL * CELL;
    if (nx < 5 || nz < 5) return null;
    const tier = A < 260 ? 0 : A < 760 ? 1 : 2;
    const style = R.pick(tier === 2 ? ['relig_brick', 'relig_tiled', 'relig_plaster'] : ['relig_brick', 'relig_plaster', 'relig_tiled', 'relig_plaster']), S = STYLES[style];
    const H = [4.5, 6.0, 7.5][tier], HA = [3.9, 4.8, 5.7][tier];
    let k = tier === 2 ? 3 : 2; while (k > 0 && nz - k < 4) k--;
    const { core: hall, zone } = frontZone(nx, nz, mask, k);
    const bp = newBlueprint(nx, nz, style, 1, H); bp.seed = s.seed; bp.base = 0.45; const L = bp.levels[0];
    L.floor.set(mask); bp.roofMask = hall; bp.roof = { type: 'flat', parapet: false };
    const walls = perimeter(L, nx, nz, hall, () => 'wall');
    // main front run: the longest run of street-side walls with the veranda zone in front
    const fr = runsOf(walls, 0, 1).filter((r) => k === 0 || zone[r[0][0] + r[0][1] * nx]).sort((a, b) => b.length - a.length)[0] || [];
    const n = fr.length, jf = n ? fr[0][1] : 0, i0 = n ? fr[0][0] : 0;
    let pc = n >= 7 ? (tier === 2 ? (n >= 24 ? 7 : 5) : tier === 1 && n >= 14 ? 5 : 3) : n >= 3 ? 3 : n;
    const ps = Math.floor((n - pc) / 2), mins = [];
    const zoneSq = (a) => { for (let di = 0; di < k; di++) for (let dj = 0; dj < k; dj++) if (!atM(nx, nz, zone, a + di, jf + dj)) return false; return true; };
    if (k && n >= pc + 2 * k + 1 && zoneSq(i0)) mins.push(i0);
    if (k && tier === 2 && n >= 22 && zoneSq(i0 + n - k)) mins.push(i0 + n - k);
    const portalI = (i) => n && i >= i0 + ps && i < i0 + ps + pc, minI = (i) => mins.some((a) => i >= a && i < a + k);
    const inFront = (w) => w[2] === 0 && w[3] === 1 && w[1] === jf && w[0] >= i0 && w[0] < i0 + n;
    const solid = style === 'relig_plaster' ? 'relig_niche' : 'relig_tile_panel';
    let backDoor = false; const doorsAt = new Set([i0 + ps + Math.floor(pc / 2)]); if (n >= 12) { doorsAt.add(i0 + (mins.length ? k : 0) + 1); doorsAt.add(i0 + n - 1 - (mins.length > 1 ? k : 0) - 1); }
    for (const w of walls) {
      const side = sideOf(w), a = along(w), hasZone = w[2] === 0 && w[3] === 1 && k > 0 && zone[w[0] + w[1] * nx];
      let p = a % 2 === 0 ? 'relig_arch_win' : solid, opt = hasZone ? { top: HA - 0.95 } : null;
      if (inFront(w) && portalI(w[0])) p = doorsAt.has(w[0]) ? 'relig_arch_door' : 'relig_tile_panel';
      else if (inFront(w) && minI(w[0])) p = 'relig_niche';
      else if (inFront(w) && doorsAt.has(w[0])) p = 'relig_arch_door';
      else if (side === 'back') { p = a % 3 === 1 ? 'relig_arch_win' : 'relig_niche'; if (!backDoor && a >= Math.floor(nx / 3)) { p = 'door'; backDoor = true; } }
      w[4] = p; w[5] = null; w[6] = opt;
      if (!(inFront(w) && portalI(w[0]))) { const [e0, e1] = cornerExt(nx, nz, hall, w, 0.75); L.att.push([w[0], w[1], w[2], w[3], 'relig_eave', { p: 0.75, e0, e1, ax: w[2] }]); }
    }
    if (!n) { const w = walls.find((x) => sideOf(x) === 'front') || walls[0]; if (w) w[4] = 'relig_arch_door'; }
    // ayvon bays on every street-side wall with the zone in front, except behind the portal and the minarets
    for (const run of runsOf(walls, 0, 1)) {
      if (!k || !zone[run[0][0] + run[0][1] * nx]) continue;
      const segs = []; let cur = [];
      for (const w of run) { const blocked = inFront(w) && (portalI(w[0]) || minI(w[0])); if (blocked) { if (cur.length) segs.push(cur); cur = []; } else cur.push(w); }
      if (cur.length) segs.push(cur);
      for (const seg of segs) seg.forEach((w, q) => {
        const first = q === 0, last = q === seg.length - 1, nextBlocked = (i) => inFront(w) && (portalI(i) || minI(i));
        const endE = (i, isStart) => { if (nextBlocked(i)) return 0; const [e0, e1] = cornerExt(nx, nz, hall, w, 0); const e = isStart ? e0 : e1; return e > 0 ? 0.45 : e < 0 ? -WT / 2 : 0.45; };
        L.att.push([w[0], w[1], 0, 1, 'relig_ayvon', { d: k * CELL - WT / 2, h: HA, c0: q % 2 === 0, c1: last, e0: first ? endE(w[0] - 1, true) : 0, e1: last ? endE(w[0] + 1, false) : 0, r: tier === 2 ? 0.2 : 0.17 }]);
      });
    }
    // rooms: imam room and store in the back corners of large halls
    const hb = largestRect(nx, nz, hall), hw = hb[2] - hb[0], hd = hb[3] - hb[1];
    if (hw >= 7 && hd >= 6) room(L, nx, nz, hall, [hb[0], hb[1], hb[0] + 3, hb[1] + 3]);
    if (hw >= 12 && hd >= 8) room(L, nx, nz, hall, [hb[2] - 3, hb[1], hb[2], hb[1] + 3]);
    // free geometry: dome, small domes, portal, minarets, steps, sign
    const sk = { mat: S.ext, col: S.extTint }, top = bp.base + H;
    const cx = (hb[0] + hb[2]) / 2 * CELL, cz = (hb[1] + hb[3]) / 2 * CELL, Rd = Math.max(1.5, Math.min(5.4, Math.min(hw, hd) * CELL * 0.27));
    const px = (i0 + ps + pc / 2) * CELL, pw = pc * CELL, pd = k ? k * CELL - WT / 2 : 0.9, zP = jf * CELL + WT / 2 + pd, ph = top + [2.4, 2.8, 3.4][tier];
    const mr = [0.72, 1.0, 1.5][tier], mh = [11.5, 17, 25][tier];
    bp.draw = (g, lod) => {
      g.at(cx, 0, cz, () => domeOnDrum(g, lod, 0, 0, top + 0.08, Rd, S.ext, { color: S.extTint, windows: Rd > 2.6 ? 8 : 0, ribs: [16, 20, 24][tier], rs: 3 }));
      if (tier === 2) for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const x = cx + sx * (hw * CELL / 2 - 2.0), z = cz + sz * (hd * CELL / 2 - 2.0);
        if (atM(nx, nz, hall, Math.floor(x / CELL), Math.floor(z / CELL)) && Math.hypot(x - cx, z - cz) > Rd * 1.3 + 2.2) g.at(x, 0, z, () => domeOnDrum(g, lod, 0, 0, top + 0.08, 1.2, S.ext, { color: S.extTint, ribs: 10, rs: 2, bh: 0.45, dh: 0.75, fs: 0.45, coarse: true }));
      }
      if (n && pc >= 3) { g.at(px, 0, zP, () => pishtaq(g, lod, null, sk.mat, pw, ph, pd, bp.base, { color: sk.col, open: true })); sign(g, 'MASJID', px - 0.8, bp.base + 3.05, 1.6, jf * CELL + WT / 2 + 0.05); }
      for (const a of mins) minaret(g, lod, (a + k / 2) * CELL, (jf + k / 2) * CELL, mr, mh, { skin: S.ext, color: S.extTint, seg: tier === 2 ? 14 : 10 });
      if (n && k) steps(g, lod, i0 * CELL, (i0 + n) * CELL, (jf + k) * CELL, bp.base);
    };
    return bp;
  },
});

// ---- Orthodox church: plastered nave under a hipped sheet roof, bell tower over the entrance bay with a tent roof and onion,
// drum and onion dome over the nave, vestry in a back corner. Uses the largest rectangle of the mask.
defGenerator('relig_church', {
  use: { struct: ['PUBLIC'], kinds: ['RELIGIOUS'], area: [100, 1500], weight: 0.7 },
  gen(s) {
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x51c) >>> 0), lr = largestRect(nx, nz, mask);
    let w = lr[2] - lr[0], d = lr[3] - lr[1]; if (w < 5 || d < 6) return null;
    const r = [lr[0], lr[1], lr[2], lr[3]]; if (w > 14) { const c = Math.floor((w - 14) / 2); r[0] += c; r[2] = r[0] + 14; w = 14; } if (d > 22) { r[1] = r[3] - 22; d = 22; }
    const m = rectMask(nx, nz, r), style = R.pick(['relig_church_cream', 'relig_church_blue', 'relig_church_white']), S = STYLES[style];
    const H = w >= 7 ? 6.0 : 4.5, bp = newBlueprint(nx, nz, style, 1, H); bp.seed = s.seed; bp.base = 0.3; const L = bp.levels[0]; L.floor.set(m);
    const GR = R.pick([[0.5, 0.95, 0.66], [0.62, 0.7, 0.95], [0.55, 0.6, 0.6]]), pitch = 0.55, ov = 0.35;
    bp.roof = { type: 'hip', mat: 'metal_corrugated', tint: GR, pitch, overhang: ov };
    const tw = w >= 7 ? 3 : w >= 5 ? 3 : 1, t0 = r[0] + Math.floor((w - tw) / 2), tc = t0 + Math.floor(tw / 2);
    const walls = perimeter(L, nx, nz, m, () => 'wall');
    for (const x of walls) {
      const side = sideOf(x), a = along(x);
      let p = a % 2 === (side === 'front' || side === 'back' ? (w % 2 ? 1 : 0) : 1) ? 'relig_arch_win' : 'wall';
      if (side === 'front' && x[0] === tc) p = 'relig_arch_door';
      else if (side === 'front' && x[0] >= t0 && x[0] < t0 + tw) p = 'wall';
      else if (side === 'back' && Math.abs(x[0] + 0.5 - (r[0] + r[2]) / 2) < 1.6) p = 'relig_niche';
      else if (side === 'right' && x[1] === r[1] + 1) p = 'door';
      x[4] = p;
      const [e0, e1] = cornerExt(nx, nz, m, x, 0.32); L.att.push([x[0], x[1], x[2], x[3], 'relig_eave', { stone: true, frieze: false, p: 0.32, e0, e1, ax: x[2] }]);
      if (p === 'wall' && !(side === 'front' && x[0] >= t0 && x[0] < t0 + tw)) L.att.push([x[0], x[1], x[2], x[3], 'relig_rib', { w: 0.22, d: 0.08, top: 0.35 }]);
    }
    if (w >= 6 && d >= 8) room(L, nx, nz, m, [r[0], r[1], r[0] + 2, r[1] + 3]);
    const span = Math.min(w, d) * CELL + 2 * ov, rise = span / 2 * pitch, top = bp.base + H, x0 = r[0] * CELL, x1 = r[2] * CELL, z1 = r[3] * CELL;
    const ncx = (x0 + x1) / 2, ncz = (r[1] * CELL + z1) / 2 - d * CELL * 0.08, blue = R.chance(0.35);
    bp.draw = (g, lod) => {
      // bell tower over the entrance bay
      const tx = (t0 + tw / 2) * CELL, tz = z1 - tw * CELL / 2, ts = tw * CELL / 2 - 0.15;
      belfry(g, lod, tx, tz, top - 0.3, top + rise * 0.8 + 1.2, ts, S, GR);
      // drum and onion over the nave
      const dr = Math.min(1.9, w * CELL * 0.17), d0 = top + rise - 0.6, d1 = top + rise + 2.8;
      g.cyl(S.trim, ncx, ncz, d0, d0 + 0.45, dr * 1.12, dr * 1.12, { seg: lod ? 8 : 12, caps: 't', color: S.trimTint });
      g.cyl(S.ext, ncx, ncz, d0 + 0.45, d1, dr, dr, { seg: lod ? 8 : 16, color: S.extTint });
      g.lathe(S.trim, ncx, ncz, [[dr, d1 - 0.45], [dr * 1.12, d1 - 0.3], [dr * 1.12, d1], [dr * 0.95, d1]], { seg: lod ? 8 : 16, color: S.trimTint });
      for (let i = 0; i < 8; i++) { g.push(M.mul(M.translate(ncx, 0, ncz), M.rotY((i + 0.5) * PI / 4))); archFill(g, 'glass', -0.22, 0.22, d0 + 0.9, d1 - 1.0, d1 - 0.7, dr + 0.02, { kind: lod ? 'round_lo' : 'round5' }); g.pop(); }
      onion(g, lod, ncx, ncz, d1, dr * 1.3, blue ? { mat: 'metal_paint', color: hex(0x2f5fa8) } : {});
    };
    return bp;
  },
});
function onion(g, lod, x, z, y, r, o = {}) {
  g.lathe(o.mat || 'gold', x, z, ONION_PROF.filter((_, i) => !lod || i % 2 === 0 || i === ONION_PROF.length - 1).map(([k, h]) => [k * r, y + h * r]), { seg: lod ? 8 : (o.seg || 16), color: o.color });
  finial(g, x, y + 1.9 * r - 0.25 * (o.fs || r * 0.6), z, o.fs || Math.max(0.45, r * 0.55), { lod, cross: true });
}
// Bell tower: square shaft from y0 to y1, open belfry with a round arch on each face, eight-sided tent roof, small onion and cross.
function belfry(g, lod, x, z, y0, y1, hs, S, GR) {
  const ext = S.ext, col = S.extTint, tr = S.trim, tc = S.trimTint, yb = y1 + 3.2, k = lod ? 'round_lo' : 'round5';
  g.push(M.translate(x, 0, z));
  g.box(ext, -hs, y0, -hs, hs, y1, hs, { skip: 'yY', color: col });
  g.box(tr, -hs - 0.15, y1, -hs - 0.15, hs + 0.15, y1 + 0.25, hs + 0.15, { skip: '', color: tc });
  const bs = hs - 0.3, op = [-1.0, 1.0, y1 + 0.6, yb - 1.4, yb - 0.4, k];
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
  onion(g, lod, 0, 0, yb + 0.75 + bs * 2.1, 0.5, { seg: 10, fs: 0.62 });
  g.pop();
}

// ---- palace of culture / cinema / theatre: podium and steps, two-storey portico of piers or fins across the street front,
// glazed foyer on two floors (its roof a terrace), the blank auditorium rising behind with ribs and a mosaic panel.
defGenerator('relig_dk', {
  use: { struct: ['PUBLIC'], kinds: ['CULTURE'], area: [420, 7000], weight: 3 },
  gen(s) {
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0xd4c) >>> 0);
    if (nx < 12 || nz < 12) return null;
    const kP = 2, kF = nz >= 20 ? 5 : 4, { core, zone } = frontZone(nx, nz, mask, kP);
    const fz = frontZone(nx, nz, core, kF); let aud = fz.core;
    if (nx >= 18) { const inset = nx >= 30 ? 3 : 2, a2 = new Uint8Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let ok = aud[i + j * nx]; for (let d = 1; d <= inset && ok; d++) if (!atM(nx, nz, aud, i - d, j) || !atM(nx, nz, aud, i + d, j)) ok = 0; a2[i + j * nx] = ok; } aud = a2; }
    // keep only the largest rectangle as the auditorium, the rest of the core is foyer and side rooms
    const ar = largestRect(nx, nz, aud); aud = (ar[2] - ar[0]) * (ar[3] - ar[1]) >= 30 ? rectMask(nx, nz, ar) : new Uint8Array(nx * nz);
    const hasAud = cellsOf(aud) > 0, style = R.pick(['relig_dk_cream', 'relig_dk_grey', 'relig_dk_sand']), fins = R.chance(0.4);
    const bp = newBlueprint(nx, nz, style, hasAud ? 3 : 2, 4.5); bp.seed = s.seed; bp.base = 0.9;
    bp.levels[0].floor.set(mask); bp.levels[1].floor.set(core); if (hasAud) bp.levels[2].floor.set(core);
    bp.roofMask = hasAud ? aud : core; bp.roof = { type: 'flat', parapet: true };
    const isAud = (w) => aud[w[0] + w[1] * nx] && aud[w[0] + w[1] * nx] !== undefined, inCell = (w) => (w[3] > 0 ? (w[2] === 0 ? [w[0], w[1] - 1] : [w[0] - 1, w[1]]) : [w[0], w[1]]);
    const cellAud = (w) => { const [i, j] = inCell(w); return atM(nx, nz, aud, i, j); };
    const fr = runsOf(perimeter({ walls: [] }, nx, nz, core, () => 'x'), 0, 1).filter((r) => zone[r[0][0] + r[0][1] * nx]).sort((a, b) => b.length - a.length)[0] || [];
    const nF = fr.length, jf = nF ? fr[0][1] : nz, i0 = nF ? fr[0][0] : 0, mid = i0 + Math.floor(nF / 2);
    for (let lv = 0; lv < 2; lv++) {
      const L = bp.levels[lv], walls = perimeter(L, nx, nz, core, () => 'wall'); let exits = 0;
      for (const w of walls) {
        const side = sideOf(w), a = along(w), au = cellAud(w), front = side === 'front' && zone[w[0] + w[1] * nx];
        let p = 'wall';
        if (front) p = lv === 0 && Math.abs(w[0] - mid) <= (nF >= 16 ? 2 : 1) && (w[0] - mid) % 2 === 0 ? 'door_glass' : 'relig_glass';
        else if (side === 'front') p = 'win_tall';
        else if (!au) p = a % 2 === 0 ? 'win_tall' : 'wall';
        else if (lv === 0 && side !== 'front' && a % 7 === 3 && exits < 4) { p = 'door'; exits++; }
        w[4] = p;
        if (au && p === 'wall' && a % 3 === 0) L.att.push([w[0], w[1], w[2], w[3], 'relig_rib', { top: lv === 1 && !hasAud ? 0.3 : 0 }]);
        if (lv === 0 && front) {
          const q = w[0] - i0, last = w[0] === i0 + nF - 1;
          L.att.push([w[0], w[1], 0, 1, fins ? 'relig_fins' : 'relig_portico', { d: kP * CELL - WT / 2, h: 9.0, c0: fins || q % 2 === 0, c1: last, e0: q === 0 ? 0.3 : 0, e1: last ? 0.3 : 0 }]);
        }
      }
      // interior: auditorium walled off from the foyer with doors, cloakroom and office at the foyer ends
      if (hasAud) divide(L, nx, nz, core, aud, lv === 0 ? 2 : 1, 'door');
      const fb = largestRect(nx, nz, fz.zone);
      if (fb[2] - fb[0] >= 12) { room(L, nx, nz, core, [fb[0], fb[1], fb[0] + 3, fb[3]]); room(L, nx, nz, core, [fb[2] - 3, fb[1], fb[2], fb[3]]); }
    }
    if (hasAud) {
      const L = bp.levels[2]; perimeter(L, nx, nz, aud, () => 'wall').forEach((w) => { if (along(w) % 3 === 0) L.att.push([w[0], w[1], w[2], w[3], 'relig_rib', { top: 0 }]); });
      for (const w of perimeter({ walls: [] }, nx, nz, core, () => 'parapet')) if (!cellAud(w)) L.walls.push(w);
    }
    // stairs from the foyer to the gallery floor, near one end of the foyer
    const fb = largestRect(nx, nz, fz.zone); if (fb[2] - fb[0] >= 8 && fb[3] - fb[1] >= 2) stairs(bp, 0, fb[0] + (fb[2] - fb[0] >= 12 ? 4 : 1), fb[1], 0);
    const aw = (ar[2] - ar[0]) * CELL, mx = (ar[0] + ar[2]) / 2 * CELL, top = bp.base + 9.0;
    bp.draw = (g, lod) => {
      if (nF) steps(g, lod, i0 * CELL + 0.3, (i0 + nF) * CELL - 0.3, (jf + kP) * CELL, bp.base);
      if (hasAud && aw >= 9) { const mw = Math.min(aw - 3, 15); mosaic(g, lod, mx - mw / 2, mx + mw / 2, top + 0.9, top + 4.5 - 0.9, ar[3] * CELL + WT / 2 + 0.03, s.seed); }
      if (!lod && hasAud) for (let i = 0; i < 3; i++) { const x = (ar[0] + (ar[2] - ar[0]) * (i + 1) / 4) * CELL, z = (ar[1] + 2) * CELL, y = bp.base + 13.5; g.box('metal_corrugated', x - 0.7, y, z - 0.7, x + 0.7, y + 0.9, z + 0.7, { skip: 'y', color: [0.8, 0.8, 0.8] }); }
    };
    return bp;
  },
});

// ---- sports hall: the largest rectangle of the mask is the hall (tall glazed bays between ribs, a curved sheet roof), the rest
// is a lower-looking annex with changing rooms, at the same eave height; entrance with canopy and a SPORT sign.
defGenerator('relig_sport', {
  use: { struct: ['PUBLIC'], kinds: ['CULTURE'], area: [260, 7000], weight: 2 },
  gen(s) {
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x5b0) >>> 0), A = cellsOf(mask) * CELL * CELL, hr = largestRect(nx, nz, mask);
    const hw = hr[2] - hr[0], hd = hr[3] - hr[1]; if (Math.min(hw, hd) < 6 || Math.max(hw, hd) < 8) return null;
    const hall = rectMask(nx, nz, hr), H = A < 520 ? 6.0 : A < 1600 ? 7.5 : 9.0, style = R.pick(['relig_sport_brick', 'relig_sport_white']);
    const bp = newBlueprint(nx, nz, style, 1, H); bp.seed = s.seed; bp.base = 0.3; const L = bp.levels[0]; L.floor.set(mask); bp.roofMask = mask; bp.roof = { type: 'flat', parapet: true };
    const alongX = hw >= hd, walls = perimeter(L, nx, nz, mask, () => 'wall'), inH = (w) => { const i = w[3] > 0 ? (w[2] === 0 ? [w[0], w[1] - 1] : [w[0] - 1, w[1]]) : [w[0], w[1]]; return atM(nx, nz, hall, i[0], i[1]); };
    const fr = runsOf(walls, 0, 1).sort((a, b) => b.length - a.length)[0], ent = fr[Math.floor(fr.length / 2)];
    for (const w of walls) {
      const a = along(w), long = (w[2] === 0) === alongX; let p;
      if (inH(w)) p = long ? (a % 3 === 0 ? 'wall' : 'relig_glass_hi') : (a % 4 === 2 ? 'relig_glass_hi' : 'wall');
      else p = a % 2 ? 'relig_win2' : 'wall';
      if (w === ent || (fr.length >= 6 && Math.abs(along(w) - along(ent)) === 1 && w[1] === ent[1])) p = 'door_glass';
      w[4] = p;
      if (inH(w) && p === 'wall') L.att.push([w[0], w[1], w[2], w[3], 'relig_rib', { w: 0.32, d: 0.4, top: 0 }]);
    }
    L.att.push([ent[0], ent[1], 0, 1, 'canopy']); L.att.push([ent[0], ent[1], 0, 1, 'relig_sign', { word: 'SPORT', y: 3.0, w: Math.min(6, fr.length * CELL * 0.5) }]);
    // interior: hall walled off from the annex, annex split into rooms
    const annex = mask.map((v, n) => (v && !hall[n] ? 1 : 0));
    if (cellsOf(annex) >= 6) { divide(L, nx, nz, mask, hall, 2); const lv = { walls: [] }; partitionAnnex(lv, nx, nz, annex); L.walls.push(...lv.walls); }
    const x0 = hr[0] * CELL, x1 = hr[2] * CELL, z0 = hr[1] * CELL, z1 = hr[3] * CELL, y = bp.base + H + 0.62, rise = Math.min(hw, hd) * CELL * 0.16, RC = R.pick([[0.8, 0.86, 0.9], [0.7, 0.86, 0.8], [0.72, 0.5, 0.45]]);
    bp.draw = (g, lod) => barrel(g, lod, x0, x1, z0, z1, y, rise, RC, STYLES[style]);
    return bp;
  },
});
function partitionAnnex(L, nx, nz, m) {   // rooms 3 cells wide along the longer side of each annex rectangle
  for (const r of rects(nx, nz, m)) {
    const w = r[2] - r[0], d = r[3] - r[1]; if (w * d < 6) continue;
    if (w >= d) for (let i = r[0] + 3; i < r[2] - 1; i += 3) for (let j = r[1]; j < r[3]; j++) L.walls.push([i, j, 1, 0, j === r[1] + Math.floor(d / 2) ? 'door' : 'wall', null]);
    else for (let j = r[1] + 3; j < r[3] - 1; j += 3) for (let i = r[0]; i < r[2]; i++) L.walls.push([i, j, 0, 0, i === r[0] + Math.floor(w / 2) ? 'door' : 'wall', null]);
  }
}
// Curved sheet roof over x0..x1, z0..z1 springing at y, running along the longer side; end walls closed in the wall material.
function barrel(g, lod, x0, x1, z0, z1, y, rise, tint, S) {
  const ax = x1 - x0 >= z1 - z0, A0 = ax ? x0 : z0, A1 = ax ? x1 : z1, B0 = ax ? z0 : x0, B1 = ax ? z1 : x1, ov = 0.45, N = lod ? 6 : 14;
  const P = (a, yy, b) => (ax ? [a, yy, b] : [b, yy, a]), Y = (t) => y + rise * (1 - (2 * t - 1) ** 2), Bt = (t) => B0 - ov + (B1 - B0 + 2 * ov) * t;
  const yb = (t) => Y(t) - rise * 4 * ov * ov / ((B1 - B0 + 2 * ov) ** 2) * 0;   // eave line follows the curve
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N;
    g.quad('metal_corrugated', P(A1 + ov, Y(t0), Bt(t0)), P(A0 - ov, Y(t0), Bt(t0)), P(A0 - ov, Y(t1), Bt(t1)), P(A1 + ov, Y(t1), Bt(t1)), { color: tint, double: true });
    for (const a of [A0, A1]) { const bt0 = Math.max(B0, Math.min(B1, Bt(t0))), bt1 = Math.max(B0, Math.min(B1, Bt(t1))); if (bt1 - bt0 < 1e-3) continue; const tt0 = (bt0 - B0 + ov) / (B1 - B0 + 2 * ov), tt1 = (bt1 - B0 + ov) / (B1 - B0 + 2 * ov);
      g.quad(S.ext, P(a, y - 0.62, bt0), P(a, y - 0.62, bt1), P(a, Y(tt1) - 0.02, bt1), P(a, Y(tt0) - 0.02, bt0), { color: S.extTint, double: true }); }
  }
  void yb;
  if (lod) return;
  for (const a of [A0 - ov, A1 + ov]) for (let i = 0; i < N; i++) { const t0 = i / N, t1 = (i + 1) / N; g.quad('metal_paint', P(a, Y(t0) - 0.3, Bt(t0)), P(a, Y(t1) - 0.3, Bt(t1)), P(a, Y(t1) + 0.02, Bt(t1)), P(a, Y(t0) + 0.02, Bt(t0)), { color: [0.85, 0.85, 0.85], double: true }); }
  const nv = Math.max(2, Math.round((A1 - A0) / 12)); for (let i = 0; i < nv; i++) { const a = A0 + (A1 - A0) * (i + 0.5) / nv, [vx, , vz] = P(a, 0, (B0 + B1) / 2); g.cyl('metal_corrugated', vx, vz, y + rise - 0.1, y + rise + 0.7, 0.45, 0.45, { seg: 8, color: [0.85, 0.85, 0.85] }); g.cyl('metal_corrugated', vx, vz, y + rise + 0.7, y + rise + 1.0, 0.65, 0.1, { seg: 8, color: [0.85, 0.85, 0.85] }); }
}

// ---- museum / library: two tall storeys behind a loggia of pointed stone arches on the street side, tile frieze, rooms and a stair
// inside, a low dome over the centre of large ones; a sign over the entrance.
defGenerator('relig_museum', {
  use: { struct: ['PUBLIC'], kinds: ['CULTURE'], area: [180, 4000], weight: 2 },
  gen(s) {
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x3a5) >>> 0), A = cellsOf(mask) * CELL * CELL;
    if (nx < 6 || nz < 6) return null;
    const kA = nz >= 10 ? 2 : 0, { core, zone } = frontZone(nx, nz, mask, kA);
    const bp = newBlueprint(nx, nz, 'relig_museum', 2, 4.5); bp.seed = s.seed; bp.base = 0.6; bp.levels[0].floor.set(mask); bp.levels[1].floor.set(core); bp.roofMask = core; bp.roof = { type: 'flat', parapet: true };
    const fr = runsOf(perimeter({ walls: [] }, nx, nz, core, () => 'x'), 0, 1).sort((a, b) => b.length - a.length)[0] || [];
    const nF = fr.length, jf = nF ? fr[0][1] : 0, i0 = nF ? fr[0][0] : 0, mid = i0 + Math.floor(nF / 2), word = R.chance(0.5) ? 'KUTUBXONA' : null;
    for (let lv = 0; lv < 2; lv++) {
      const L = bp.levels[lv], walls = perimeter(L, nx, nz, core, () => 'wall'); let back = false;
      for (const w of walls) {
        const side = sideOf(w), a = along(w), main = side === 'front' && w[1] === jf && w[0] >= i0 && w[0] < i0 + nF;
        let p = a % 2 === 0 ? 'relig_arch_win' : 'relig_niche';
        if (main && w[0] === mid) p = lv === 0 ? 'relig_arch_door' : 'relig_arch_win';
        if (lv === 0 && side === 'back' && !back && a >= nx / 2) { p = 'door'; back = true; }
        w[4] = p;
        if (lv === 1) { const [e0, e1] = cornerExt(nx, nz, core, w, 0.45); L.att.push([w[0], w[1], w[2], w[3], 'relig_eave', { stone: true, p: 0.45, e0, e1, ax: w[2] }]); }
        if (lv === 0 && kA && side === 'front' && zone[w[0] + w[1] * nx]) {
          // arches two cells wide, paired from the run start; an odd last cell gets a single narrow arch
          const runStart = runsOf(walls, 0, 1).find((r) => r.includes(w))[0][0], runLen = runsOf(walls, 0, 1).find((r) => r.includes(w)).length, q = w[0] - runStart;
          const pairEnd = runLen - (runLen % 2);
          if (q < pairEnd && q % 2 === 0) L.att.push([w[0], w[1], 0, 1, 'relig_arcade', { span: 2, d: kA * CELL - WT / 2, h: 9.0, end0: q === 0, end1: q + 2 >= runLen }]);
          else if (q >= pairEnd) L.att.push([w[0], w[1], 0, 1, 'relig_arcade', { span: 1, d: kA * CELL - WT / 2, h: 9.0, end0: q === 0, end1: true }]);
        }
      }
      const lr = largestRect(nx, nz, core); if (lr[2] - lr[0] >= 6) { const lvW = { walls: [] }; partitionAnnex(lvW, nx, nz, core); L.walls.push(...lvW.walls.filter((w) => w[0] !== mid && w[0] !== mid + 1)); }
    }
    const cr = largestRect(nx, nz, core); if (cr[2] - cr[0] >= 4 && cr[3] - cr[1] >= 2) stairs(bp, 0, cr[0] + 1, cr[1], 0);
    const top = bp.base + 9.0, Rd = Math.min(4.2, Math.min(cr[2] - cr[0], cr[3] - cr[1]) * CELL * 0.22), dx = (cr[0] + cr[2]) / 2 * CELL, dz = (cr[1] + cr[3]) / 2 * CELL;
    bp.draw = (g, lod) => {
      if (nF) steps(g, lod, (mid - 1) * CELL, (mid + 2) * CELL, (jf + kA) * CELL, bp.base);
      if (word) sign(g, word, (mid + 0.5) * CELL - 1.2, bp.base + 3.15, 2.4, jf * CELL + WT / 2 + 0.05);
      if (A > 850 && Rd >= 2.2) g.at(dx, 0, dz, () => { g.prism('plaster', ngon(Rd * 1.3, 8, PI / 8), top + 0.6, top + 1.4, { caps: 't', color: STYLES.relig_museum.extTint }); g.lathe('relig_tile', 0, 0, [[Rd * 1.04, top + 1.4], [Rd * 1.04, top + 2.6]], { seg: lod ? 10 : 20 }); g.lathe('relig_white', 0, 0, [[Rd * 1.04, top + 2.6], [Rd * 1.12, top + 2.75], [Rd * 1.12, top + 2.9], [Rd, top + 2.9]], { seg: lod ? 10 : 20 });
        ribDome(g, 'dome_tile', 0, 0, top + 2.9, Rd, { lod, seg: 20, prof: [[1, 0], [0.98, 0.2], [0.9, 0.42], [0.76, 0.6], [0.56, 0.75], [0.3, 0.86], [0, 0.92]] }); if (!lod) g.cyl('gold', 0, 0, top + 2.9 + 0.9 * Rd, top + 4.2 + 0.9 * Rd, 0.12, 0.02, { seg: 5 }); });
    };
    return bp;
  },
});

// ---- generic culture / prayer house for footprints the others decline: plastered, tall ground floor, arched or tall windows,
// glazed entrance with a canopy, an ornament panel, rooms and stairs; RELIGIOUS gets the mosque styles and a small dome.
defGenerator('relig_culture', {
  use: { struct: ['PUBLIC'], kinds: ['CULTURE', 'RELIGIOUS'], weight: 0.25 },
  gen(s) {
    const { nx, nz, mask } = s, R = RNG((s.seed ^ 0x77) >>> 0), rel = s.kind === 'RELIGIOUS', levels = Math.max(1, Math.min(s.levels || (rel ? 1 : 2), 4));
    if (nx < 3 || nz < 3) return null;
    const style = rel ? R.pick(['relig_brick', 'relig_plaster']) : R.pick(['relig_dk_cream', 'relig_dk_grey', 'relig_dk_sand', 'relig_museum']);
    const bp = newBlueprint(nx, nz, style, levels, 3.0); bp.seed = s.seed; bp.base = 0.45; bp.levels[0].h = 4.5; bp.roofMask = mask; bp.roof = { type: 'flat', parapet: !rel };
    const fr = runsOf(perimeter({ walls: [] }, nx, nz, mask, () => 'x'), 0, 1).sort((a, b) => b.length - a.length)[0], ent = fr[Math.floor(fr.length / 2)];
    for (let k = 0; k < levels; k++) {
      const L = bp.levels[k]; L.floor.set(mask); const top = k === levels - 1; let mos = 0;
      for (const w of perimeter(L, nx, nz, mask, () => 'wall')) {
        const a = along(w), side = sideOf(w);
        let p = rel || style === 'relig_museum' ? (a % 2 === 0 ? 'relig_arch_win' : 'wall') : (a % 2 === 0 ? (k === 0 ? 'win_tall' : 'win') : 'wall');
        if (k === 0 && w[0] === ent[0] && w[1] === ent[1] && w[2] === 0 && w[3] === 1) p = rel ? 'relig_arch_door' : 'door_glass';
        if (!rel && k === 0 && side !== 'front' && p === 'wall' && mos < 2 && a % 6 === 3) { L.att.push([w[0], w[1], w[2], w[3], 'relig_mosaic', { seed: s.seed + mos }]); mos++; }
        w[4] = p;
        if (top) { const [e0, e1] = cornerExt(nx, nz, mask, w, rel ? 0.7 : 0.4); L.att.push([w[0], w[1], w[2], w[3], 'relig_eave', rel ? { p: 0.7, e0, e1, ax: w[2] } : { stone: true, frieze: false, p: 0.4, e0, e1, ax: w[2] }]); }
      }
      if (nx * nz > 16) partition(L, nx, nz, mask, R, { span: 5 });
    }
    if (!rel) L0att(bp, ent);
    addStairs(bp, mask);
    if (rel) { const hb = largestRect(nx, nz, mask), Rd = Math.max(1.3, Math.min(3, Math.min(hb[2] - hb[0], hb[3] - hb[1]) * CELL * 0.27)), S = STYLES[style]; bp.draw = (g, lod) => g.at((hb[0] + hb[2]) / 2 * CELL, 0, (hb[1] + hb[3]) / 2 * CELL, () => domeOnDrum(g, lod, 0, 0, bp.base + 4.5 + (levels - 1) * 3 + 0.08, Rd, S.ext, { color: S.extTint, ribs: 14, rs: 2, coarse: true })); }
    return bp;
  },
});
function L0att(bp, ent) { bp.levels[0].att.push([ent[0], ent[1], 0, 1, 'canopy']); }

// One of each piece in a row, in the style picked by the seed (1 brick, 2 plaster, 3 tiled, 4 church, 5 palace of culture, 6 museum).
defGenerator('relig_showcase', {
  use: { struct: ['NONE'] },
  gen(s) {
    const styles = ['relig_brick', 'relig_plaster', 'relig_tiled', 'relig_church_cream', 'relig_dk_cream', 'relig_museum'], style = styles[(s.seed - 1) % styles.length];
    const pieces = ['relig_arch_win', 'relig_niche', 'relig_arch_door', 'relig_tile_panel', 'relig_glass', 'relig_glass_hi', 'relig_win2'], nx = pieces.length * 2 + 1, nz = 5;
    const m = new Uint8Array(nx * nz); for (let j = 0; j < 3; j++) for (let i = 0; i < nx; i++) m[i + j * nx] = 1;
    const bp = newBlueprint(nx, nz, style, 1, 4.5); bp.seed = s.seed; bp.base = 0.45; const L = bp.levels[0]; L.floor.fill(1); bp.roofMask = m; bp.roof = { type: 'flat', parapet: false };
    for (const w of perimeter(L, nx, nz, m, () => 'wall')) {
      if (sideOf(w) === 'front') { w[4] = w[0] % 2 ? pieces[(w[0] - 1) / 2] : 'wall'; L.att.push([w[0], w[1], 0, 1, w[0] < 6 ? 'relig_ayvon' : w[0] < 10 ? 'relig_arcade' : 'relig_portico', { d: 2 * CELL - WT / 2, h: w[0] < 6 ? 3.9 : 4.5, c0: w[0] % 2 === 0, c1: w[0] === 5 || w[0] === 9 || w[0] === nx - 1, span: 1, end0: w[0] === 6, end1: w[0] === 9 }]); }
      const [e0, e1] = cornerExt(nx, nz, m, w, 0.75); L.att.push([w[0], w[1], w[2], w[3], 'relig_eave', { p: 0.75, e0, e1, ax: w[2] }]);
    }
    return bp;
  },
});

// ================================================================================================ special parts (also placed by the generators)
const SK = { mat: 'brick_yellow', col: WHITE };
def('relig_dome_s', { kind: 'merge', lods: 2, size: [5.5, 5.5, 5.5] }, (g, lod) => domeOnDrum(g, lod, 0, 0, 0, 2.1, 'brick_yellow', { ribs: 16, rs: 3 }));
def('relig_dome_m', { kind: 'merge', lods: 2, size: [7.6, 7.2, 7.6] }, (g, lod) => domeOnDrum(g, lod, 0, 0, 0, 2.9, 'brick_yellow', { ribs: 20, rs: 3, windows: 8 }));
def('relig_dome_l', { kind: 'merge', lods: 2, size: [11, 10.5, 11] }, (g, lod) => domeOnDrum(g, lod, 0, 0, 0, 4.2, 'brick_yellow', { ribs: 24, rs: 3, windows: 8 }));
def('relig_minaret_s', { kind: 'merge', lods: 2, size: [1.9, 11.5, 1.9] }, (g, lod) => minaret(g, lod, 0, 0, 0.72, 11.5, { seg: 10 }));
def('relig_minaret_l', { kind: 'merge', lods: 2, size: [3.9, 25, 3.9] }, (g, lod) => minaret(g, lod, 0, 0, 1.5, 25, { seg: 14 }));
def('relig_pishtaq_s', { kind: 'merge', lods: 2, size: [4.5, 8.5, 3], doors: [[0, -3.35, 0, 1.2]] }, (g, lod) => g.at(0, 0, 1.5, () => pishtaq(g, lod, null, SK.mat, 4.5, 7.4, 3, 0.45, {})));
def('relig_pishtaq_l', { kind: 'merge', lods: 2, size: [7.5, 13, 4.2], doors: [[0, -4.5, 0, 2.4]] }, (g, lod) => g.at(0, 0, 2.1, () => pishtaq(g, lod, null, SK.mat, 7.5, 11.8, 4.2, 0.45, {})));
def('relig_belfry', { kind: 'merge', lods: 2, size: [4.6, 12, 4.6] }, (g, lod) => belfry(g, lod, 0, 0, 0, 3, 2.1, STYLES.relig_church_cream, [0.5, 0.95, 0.66]));
def('relig_onion', { kind: 'merge', lods: 2, size: [3.8, 8.5, 3.8] }, (g, lod) => { const S = STYLES.relig_church_cream; g.cyl(S.ext, 0, 0, 0, 3.2, 1.7, 1.7, { seg: lod ? 8 : 16, color: S.extTint }); onion(g, lod, 0, 0, 3.2, 2.2); });
