// Tall housing: 12-16 storey Soviet point towers of 1975-90 (family D) and the 2005+ new-builds (family E).
// Both are 'block' families: one SECTION is a whole floor plate, stacked ground / middle / top; END caps are full side facades.
//   front (+z) = street side      back (-z) = yard side with the entrance, the stair and lift core
//   towerround  25 x 21 m  white monolith, quarter-round corner balconies, terracotta spandrels, lattice screen up the middle
//   towerfin    30 x 18 m  cream frame-panel tower, vertical fins on a 6 m grid, ornamental parapet bands, glazed-in loggias
//   nbstripe / nbbrick / nbstone (+16 or 20 = depth)  25 m sections, 5 m commercial ground level, 3 m storeys above
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { wall, pickGlass, glassTint, FRAME_COLS, WALL_COLS, CLOTH, DOOR_COLS, AC_COLS } from './bld.js';
import { signUV } from '../w/kitcanvas.js';

// Own materials. Each is brightened so that the scanned texture averages a neutral mid grey; `tone` then gives the vertex
// colour (or family tint) that lands on a wanted sRGB hex.
defMaterial('newbuild_clad', { tex: 'painted_plaster_wall', tile: 3.4, color: [1.53, 1.70, 1.77] });   // smooth render / cladding, coloured per vertex
defMaterial('newbuild_tint', { tex: 'painted_plaster_wall', tile: 3.4, color: [1.53, 1.70, 1.77] });   // same finish, re-coloured per building
defMaterial('newbuild_brick', { tex: 'yellow_brick', tile: 1.9, color: [1.0, 1.3, 1.8] });             // facing brick, re-coloured per building
defMaterial('newbuild_stone', { tex: 'marble_01', tile: 2.4, color: [1.2, 1.5, 2.3] });                // stone-look slabs of the base
defMaterial('tower_wall', { tex: 'white_plaster_02', tile: 3.1, color: [2.3, 2.55, 3.16] });           // weathered painted concrete, re-coloured per building
const mk = (avg) => (h, k = 1) => hex(h).map((v, i) => Math.min(2, v * k / avg[i]));
const CLAD = mk([0.62, 0.62, 0.62]), BRICK = mk([0.376, 0.326, 0.266]), STONE = mk([0.53, 0.50, 0.44]), PLA = mk([0.406, 0.365, 0.35]);
const CONC = mk([0.266, 0.231, 0.151]), PRECAST = mk([0.309, 0.241, 0.175]), WORN = mk([0.169, 0.136, 0.088]);
const grey = (v) => [v, v, v], REV = 0.22, HOLLOW = grey(0.16), FELT = [0.62, 0.61, 0.58], PLANK = hex(0xa89878), SHUT = grey(0.85);
const SHOP_SIGNS = [0, 1, 2, 3, 4, 5, 6, 7, 12, 13, 14, 15, 20, 21, 22, 26, 29, 30, 31, 40, 41, 43];

// ---------------------------------------------------------------------------------------------------------- shared pieces
const front = (g, Wd, D, fn) => { g.push(M.translate(-Wd / 2, 0, D / 2)); fn(); g.pop(); };
const back = (g, Wd, D, fn) => { g.push(M.mul(M.translate(Wd / 2, 0, -D / 2), M.rotY(Math.PI))); fn(); g.pop(); };
const mirrored = (g, Wd, fn) => { fn(0); g.push(M.mul(M.translate(Wd, 0, 0), M.scale(-1, 1, 1))); fn(1); g.pop(); };

// Wall with openings. Near: bld.wall (reveals). Far (or o.cut): the wall is cut flat round the openings so that glass can lie in
// the same plane without any overlapping faces (overlays flicker at the distances where far detail is shown).
function fwall(g, lod, mat, u0, u1, y0, y1, ops = [], o = {}) {
  if (!ops.length || (!lod && !o.cut)) return wall(g, mat, u0, u1, y0, y1, ops, o);
  const color = o.color, q = (a, b, c, d) => { if (c - a > 1e-3 && d - b > 1e-3) g.box(mat, a, b, -0.01, c, d, 0, { only: 'Z', color }); };
  const cols = new Map(); for (const op of ops) { const k = op[0].toFixed(3); if (!cols.has(k)) cols.set(k, []); cols.get(k).push(op); }
  let u = u0;
  for (const list of [...cols.values()].sort((p, r) => p[0][0] - r[0][0])) {
    list.sort((p, r) => p[2] - r[2]); const a0 = list[0][0], a1 = list[0][1]; q(u, y0, a0, y1); let y = y0;
    for (const op of list) { q(a0, y, a1, op[2]); y = op[3]; }
    q(a0, y, a1, y1); u = a1;
  }
  q(u, y0, u1, y1);
}

// Lean window (about 24 triangles): glass, four frame bars with their inner faces, mullions, transoms, optional sill.
// R picks the glass (kept in step between detail levels), Rd only feeds near detail.
function win(g, R, Rd, lod, u0, u1, y0, y1, o = {}) {
  const z = lod ? 0 : -(o.rev ?? REV) + 0.05, gk = o.hollow ? 'concrete' : o.glass || pickGlass(R, o.lit ?? 0.07), gc = glassTint(R);
  g.box(gk, u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: o.hollow ? HOLLOW : gc, fit: !o.hollow });
  if (lod || o.hollow) return;
  const fc = o.fc || Rd.pick(FRAME_COLS), t = o.t ?? 0.06, f = (a, b, c, d, faces) => g.box('frame', a, b, z, c, d, z + 0.05, { only: faces, color: fc });
  f(u0, y0, u0 + t, y1, 'ZX'); f(u1 - t, y0, u1, y1, 'Zx'); f(u0 + t, y0, u1 - t, y0 + t, 'ZY'); f(u0 + t, y1 - t, u1 - t, y1, 'Zy');
  for (const s of o.mull || [0.5]) { const um = u0 + (u1 - u0) * s; f(um - t / 2, y0 + t, um + t / 2, y1 - t, 'ZxX'); }
  for (const s of o.trans || []) { const yt = y0 + (y1 - y0) * s; f(u0 + t, yt - t / 2, u1 - t, yt + t / 2, 'ZyY'); }
  if (o.sill) g.box('concrete', u0 - 0.05, y0 - 0.06, -0.02, u1 + 0.05, y0, 0.07, { only: 'ZyY', color: o.sill === true ? CONC(0xcfcbc0) : o.sill });
}
// Glazing made of n panes (resident balcony glazing, loggia fronts): random glass or boarding per pane, flat posts and rails.
function glaze(g, R, Rd, lod, u0, u1, y0, y1, z, n, fc, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = u0 + (u1 - u0) * i / n, b = u0 + (u1 - u0) * (i + 1) / n, r = R(), mat = r < (o.board ?? 0.05) ? 'planks' : pickGlass(R);
    g.box(mat, a, y0, z - 0.02, b, y1, z, { only: 'Z', color: mat === 'planks' ? PLANK : glassTint(R), fit: true });
  }
  if (lod) return;
  const t = o.t ?? 0.06, f = (a, b, c, d) => g.box('frame', a, b, z, c, d, z + 0.035, { only: 'Z', color: fc });
  f(u0, y0, u1, y0 + t); f(u0, y1 - t, u1, y1); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - t) * i / n; f(u, y0 + t, u + t, y1 - t); }
  if (o.transom) { const yt = y0 + (y1 - y0) * o.transom; f(u0 + t, yt - t / 2, u1 - t, yt + t / 2); }
}
function ac(g, Rd, u, y, z = 0) {            // outdoor unit on a steel shelf, 14 triangles
  g.box('ac_unit', u, y, z + 0.07, u + 0.8, y + 0.55, z + 0.37, { fit: true, skip: 'z', color: Rd.pick(AC_COLS) });
  g.box('metal_dark', u - 0.03, y - 0.035, z, u + 0.83, y, z + 0.4, { only: 'Zy' });
}
function grilleBars(g, u0, u1, y0, y1, z, c) {       // plain steel bars over a ground-floor window
  const b = (a, e, d, h) => g.box('metal_paint', a, e, z, d, h, z + 0.015, { only: 'Z', color: c });
  b(u0, y0, u1, y0 + 0.03); b(u0, y1 - 0.03, u1, y1); b(u0, (y0 + y1) / 2 - 0.012, u1, (y0 + y1) / 2 + 0.012);
  const n = Math.max(3, Math.round((u1 - u0) / 0.17)); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - 0.022) * i / n; b(u, y0 + 0.03, u + 0.022, y1 - 0.03); }
}
function railFlat(g, u0, u1, y0, z, c, h = 1.1) {    // French-balcony railing standing just proud of the wall
  for (const y of [y0 + 0.08, y0 + h]) g.box('metal_paint', u0, y - 0.04, z, u1, y, z + 0.04, { only: 'ZyY', color: c });
  const n = Math.round((u1 - u0) / 0.13); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - 0.022) * i / n; g.box('metal_paint', u, y0 + 0.08, z + 0.008, u + 0.022, y0 + h - 0.04, z + 0.03, { only: 'Z', color: c }); }
}
function laundry(g, Rd, u0, u1, y, z) {
  g.box('rubber', u0, y, z - 0.006, u1, y + 0.012, z + 0.006, { only: 'Zy' });
  let u = u0 + 0.1; while (u < u1 - 0.6) { const w = Rd.range(0.3, 0.6), h = Rd.range(0.4, 0.9); if (Rd.chance(0.75)) g.quad('cloth', [u, y - h, z], [u + w, y - h, z], [u + w, y, z], [u, y, z], { color: Rd.pick(CLOTH), double: true }); u += w + Rd.range(0.05, 0.25); }
}
// Deep recess behind an opening u0..u1 x y0..y1 (open loggia): side walls, ceiling, floor, back wall.
function recess(g, mat, col, u0, u1, y0, y1, d, bmat, bcol) {
  g.box(mat, u0 - 0.01, y0, -d, u0, y1, 0, { only: 'X', color: col }); g.box(mat, u1, y0, -d, u1 + 0.01, y1, 0, { only: 'x', color: col });
  g.box(mat, u0, y1, -d, u1, y1 + 0.01, 0, { only: 'y', color: col }); g.box('concrete', u0, y0 - 0.01, -d, u1, y0, 0, { only: 'Y' });
  g.box(bmat, u0, y0, -d - 0.01, u1, y1, -d, { only: 'Z', color: bcol });
}
// Glazed shopfront in an opening a..b x yF..yT, glass plane z: n panes, double door in pane o.dp, sign on the wall above.
function shopUnit(g, R, Rd, lod, a, b, yF, yT, z, o) {
  const shut = R.chance(o.shut ?? 0.12), r = R(), gk = shut ? 'metal_shutter' : r < 0.3 ? 'glass_lit' : r < 0.5 ? 'glass_curtain' : 'glass';
  g.box(gk, a, yF, z - 0.02, b, yT, z, { only: 'Z', color: shut ? SHUT : glassTint(R), fit: !shut });
  const si = R.pick(SHOP_SIGNS), blank = R.chance(shut ? 0.6 : 0.06) || o.nosign;
  if (!blank) {
    const sw = Math.min(b - a - 0.3, o.sh * 4), sh = sw / 4, su = (a + b) / 2 - sw / 2, sy = o.sy, sz = o.sz + (lod ? 0.25 : 0.07), [cu, cv, cu1, cv1] = signUV(si);
    g.quad('sign', [su, sy, sz], [su + sw, sy, sz], [su + sw, sy + sh, sz], [su, sy + sh, sz], { uv: [[cu, cv], [cu1, cv], [cu1, cv1], [cu, cv1]] });
    if (!lod) g.box('metal_dark', su, sy, o.sz, su + sw, sy + sh, sz, { skip: 'zZ' });
  }
  if (lod || shut) return;
  const fc = Rd.pick([0x2b2d30, 0x2b2d30, 0xe9e6da, 0x5a6a72, 0x4a3a2e].map(hex)), t = 0.07, n = o.n, pw = (b - a) / n, yD = yF + 2.3;
  const f = (x0, y0, x1, y1, faces) => g.box('frame', x0, y0, z, x1, y1, z + 0.07, { only: faces, color: fc });
  f(a, yF, a + t, yT, 'ZX'); f(b - t, yF, b, yT, 'Zx'); f(a, yT - t, b, yT, 'Zy'); f(a, yF, b, yF + 0.1, 'ZY');
  for (let i = 1; i < n; i++) f(a + pw * i - t / 2, yF, a + pw * i + t / 2, yT, 'ZxX');
  if (yT - yD > 0.25) f(a, yD - t / 2, b, yD + t / 2, 'ZyY');
  const dc = a + pw * (o.dp + 0.5); f(dc - 0.025, yF, dc + 0.025, yD, 'Z');
  for (const s of [-1, 1]) g.box('steel', dc + s * 0.08 - 0.015, yF + 0.9, z + 0.07, dc + s * 0.08 + 0.015, yF + 1.3, z + 0.12, { skip: 'z' });
}
const doorPane = (k, v, n) => 1 + (k + v) % (n - 2);

// ====================================================================================================================
// Family E: new-builds. Section 25 m = 8 bays; bay types: w window, b projecting balcony, f French balcony, l loggia,
// c stair-and-lift core (two bays), x blind.
const NW = 25, NSH = 3.0, NGH = 5.0, NPAR = 1.1, FASCIA = CLAD(0x2b2d30);
const NSKIN = {
  // two-colour cladding: white body, window stripes in the building's accent colour (family tint)
  stripe: { A: ['newbuild_clad', CLAD(0xece9e2)], B: ['newbuild_tint', [1, 1, 1]], G: ['newbuild_clad', CLAD(0x55585c)], frame: hex(0x34373b), rail: 'bars', railCol: grey(0.03),
    front: 'wbwffwbw', back: 'wlwccwlw', sill: false, acP: 0.6, slab: CONC(0xd8d6d0) },
  // facing brick (tinted) with light plaster window bays
  brick: { A: ['newbuild_brick', [1, 1, 1]], B: ['newbuild_clad', CLAD(0xd9d4c8)], G: ['newbuild_stone', STONE(0xb0a595)], frame: hex(0xe9e6da), rail: 'bars', railCol: grey(0.22),
    front: 'bwwffwwb', back: 'wlwccwlw', sill: true, acP: 0.55, slab: CONC(0xcfcbc0), pipe: true },
  // stone-look base, light plaster above (tinted) with a darker shade of the same colour, glass balcony fronts, loggias
  stone: { A: ['newbuild_tint', [1, 1, 1]], B: ['newbuild_tint', grey(0.8)], G: ['newbuild_stone', STONE(0xc2b3a3)], frame: hex(0x4a3a2e), rail: 'glass', railCol: grey(0.5),
    front: 'wlbwwblw', back: 'wbwccwbw', sill: true, acP: 0.5, slab: CONC(0xe2e0da), course: true, crown: true },
};

// Projecting balcony 1.2 m deep: slab, bar or glass-panel railing, sometimes glazed in by the residents.
function nbBalcony(g, R, Rd, lod, u0, u1, S, st) {
  const d = 1.2, hr = 1.1, c = S.railCol;
  g.box('concrete', u0, -0.16, 0, u1, 0, d, { skip: lod ? 'zY' : 'z', color: S.slab });
  if (S.rail === 'glass') {
    const gc = [1.6, 1.9, 2.0];
    g.box('glass', u0 + 0.03, 0.12, d - 0.05, u1 - 0.03, hr - 0.04, d - 0.03, { only: lod ? 'Z' : 'Zz', color: gc });
    g.box('glass', u0 + 0.03, 0.12, 0, u0 + 0.05, hr - 0.04, d - 0.05, { only: lod ? 'x' : 'xX', color: gc }); g.box('glass', u1 - 0.05, 0.12, 0, u1 - 0.03, hr - 0.04, d - 0.05, { only: lod ? 'X' : 'xX', color: gc });
    if (!lod) {
      g.box('steel', u0, hr - 0.04, d - 0.07, u1, hr, d, { only: 'ZyY', color: grey(1.6) }); g.box('steel', u0, hr - 0.04, 0, u0 + 0.07, hr, d - 0.07, { only: 'xyY', color: grey(1.6) }); g.box('steel', u1 - 0.07, hr - 0.04, 0, u1, hr, d - 0.07, { only: 'XyY', color: grey(1.6) });
      for (const u of [u0 + 0.02, (u0 + u1) / 2, u1 - 0.07]) g.box('steel', u, 0, d - 0.06, u + 0.05, hr - 0.04, d - 0.01, { only: 'ZxX', color: grey(1.6) });
    }
  } else if (!lod) {
    for (const y of [hr, 0.12]) { g.box('metal_paint', u0, y - 0.04, d - 0.04, u1, y, d, { only: 'ZyY', color: c }); g.box('metal_paint', u0, y - 0.04, 0, u0 + 0.04, y, d - 0.04, { only: 'xyY', color: c }); g.box('metal_paint', u1 - 0.04, y - 0.04, 0, u1, y, d - 0.04, { only: 'XyY', color: c }); }
    const n = Math.round((u1 - u0) / 0.16); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - 0.024) * i / n; g.box('metal_paint', u, 0.12, d - 0.032, u + 0.024, hr - 0.04, d - 0.008, { only: 'Z', color: c }); }
    const m = Math.round(d / 0.2); for (let i = 1; i < m; i++) { const z = d * i / m; g.box('metal_paint', u0 + 0.008, 0.12, z - 0.012, u0 + 0.032, hr - 0.04, z + 0.012, { only: 'xX', color: c }); g.box('metal_paint', u1 - 0.032, 0.12, z - 0.012, u1 - 0.008, hr - 0.04, z + 0.012, { only: 'xX', color: c }); }
  }
  if (st === 'glazed') {
    const fc = Rd.pick(FRAME_COLS), yt = NSH - 0.16;
    glaze(g, R, Rd, lod, u0 + 0.05, u1 - 0.05, hr, yt, d - 0.06, 4, fc, { transom: 0.7 });
    for (const [x, f] of [[u0 + 0.06, 'x'], [u1 - 0.06, 'X']]) g.box(pickGlass(R), x - 0.01, hr, 0, x + 0.01, yt, d - 0.06, { only: f, color: glassTint(R), fit: true });
  } else if (st === 'open' && !lod && Rd.chance(0.25)) laundry(g, Rd, u0 + 0.2, u1 - 0.2, 2.2, d - 0.35);
}

function nbFacade(g, lod, R, Rd, S, prog, Wd) {
  const n = prog.length, B = Wd / n, A = S.A, C = S.B;
  const seg = (m, u0, u1, ops = [], o = {}) => fwall(g, lod, m[0], u0, u1, 0, NSH, ops, { color: m[1], rev: REV, ...o });
  for (let i = 0; i < n; i++) {
    const t = prog[i], a = i * B, b = a + B, c = (a + b) / 2, fc = Rd.chance(0.1) ? Rd.pick(FRAME_COLS) : S.frame, sill = S.sill;
    if (t === 'w') {
      seg(A, a, c - 1.05); seg(C, c - 1.05, c + 1.05, [[c - 0.75, c + 0.75, 0.85, 2.45]]); seg(A, c + 1.05, b);
      win(g, R, Rd, lod, c - 0.75, c + 0.75, 0.85, 2.45, { fc, mull: [R.pick([0.5, 0.36, 0.64])], sill });
      if (R.chance(S.acP) && !lod) ac(g, Rd, c - 0.4, 0.15);
    } else if (t === 'b') {
      const r = R(), st = r < 0.2 ? 'glazed' : r < 0.3 ? 'void' : 'open';
      seg(A, a, b, [[c - 1.1, c + 1.1, 0.05, 2.35]]);
      win(g, R, Rd, lod, c - 1.1, c + 1.1, 0.05, 2.35, { fc, mull: [0.42], hollow: st === 'void' });
      nbBalcony(g, R, Rd, lod, c - 1.45, c + 1.45, S, st);
    } else if (t === 'f') {
      const ops = [[c - 0.65, c + 0.65, 0.05, 2.35]], inner = i < n / 2;
      if (inner) { seg(A, a, b - 0.55, ops); seg(C, b - 0.55, b); } else { seg(C, a, a + 0.55); seg(A, a + 0.55, b, ops); }
      win(g, R, Rd, lod, c - 0.65, c + 0.65, 0.05, 2.35, { fc, mull: [0.5] });
      if (!lod) railFlat(g, c - 0.72, c + 0.72, 0.05, 0, S.railCol);
      if (R.chance(S.acP * 0.8) && !lod) ac(g, Rd, inner ? a + 0.06 : b - 0.86, 0.3);
    } else if (t === 'l') {
      const r = R(), st = r < 0.55 ? 'glazed' : r < 0.86 ? 'open' : 'void', u0 = c - 1.3, u1 = c + 1.3, y0 = 0.05, y1 = 2.62, d = 1.2;
      seg(A, a, b, [[u0, u1, y0, y1]], st === 'glazed' ? { rev: 0.12 } : { cut: true });
      if (st === 'glazed') win(g, R, Rd, lod, u0, u1, y0, y1, { rev: 0.12, fc: S.frame, mull: [0.25, 0.5, 0.75], trans: [0.42] });
      else if (lod) g.box('concrete', u0, y0, -0.02, u1, y1, 0, { only: 'Z', color: grey(st === 'void' ? 0.3 : 0.45) });
      else {
        recess(g, A[0], A[1], u0, u1, y0, y1, d, st === 'void' ? 'concrete' : A[0], st === 'void' ? grey(0.95) : A[1].map((v) => v * 0.9));
        if (st === 'void') { g.box('concrete', u0 + 0.5, y0, -d, u0 + 1.5, 2.25, -d + 0.01, { only: 'Z', color: grey(0.07) }); g.box('metal_paint', u0, 0.95, -0.06, u1, 1.0, -0.02, { only: 'ZyY', color: [0.5, 0.12, 0.08] }); }
        else {
          glaze(g, R, Rd, 0, u0 + 0.35, u0 + 1.95, y0, 2.3, -d + 0.02, 2, fc);
          railFlat(g, u0, u1, y0, -0.07, S.railCol);
          if (Rd.chance(0.5)) laundry(g, Rd, u0 + 0.15, u1 - 0.15, 2.25, -0.45); if (Rd.chance(0.5)) ac(g, Rd, u0 + 1.2, 0.1, -d + 1.2 - 1.2 + 0.0 - d + d);
        }
      }
    } else if (t === 'c') {
      const e = b + B, m = b; i++;
      seg(C, a, e, [[a + 0.9, a + 1.7, 1.25, 2.35], [m - 0.55, m + 0.55, 0.3, 2.7], [e - 1.7, e - 0.9, 1.25, 2.35]]);
      win(g, R, Rd, lod, a + 0.9, a + 1.7, 1.25, 2.35, { fc: S.frame, mull: [], sill });
      win(g, R, Rd, lod, m - 0.55, m + 0.55, 0.3, 2.7, { fc: S.frame, mull: [], trans: [0.33, 0.66], glass: 'glass' });
      win(g, R, Rd, lod, e - 1.7, e - 0.9, 1.25, 2.35, { fc: S.frame, mull: [], sill });
    } else seg(A, a, b);
  }
  if (S.course && !lod) g.box('concrete', 0, NSH - 0.14, 0, Wd, NSH, 0.06, { only: 'ZyY', color: S.slab });
}

function nbRoofEdge(g, lod, S, u0, u1, ends) {       // parapet with its coping, in facade space above the top storey
  g.box(S.A[0], u0, NSH, -0.3, u1, NSH + NPAR, 0, { only: 'Zz', color: S.A[1] });
  g.box('frame', u0 - (ends ? 0.05 : 0), NSH + NPAR, -0.34, u1 + (ends ? 0.05 : 0), NSH + NPAR + 0.06, 0.05, { only: lod ? 'ZY' : ends ? 'ZzYyxX' : 'ZzYy', color: hex(0x3a3d42) });
  if (S.crown) {       // decorative crown frame standing on the parapet
    const y = NSH + NPAR + 0.06, c = S.A[1];
    g.box(S.A[0], u0, y + 1.7, -0.4, u1, y + 2.1, 0, { only: ends ? 'ZzYyxX' : 'ZzYy', color: c });
    const n = Math.round((u1 - u0) / 6.25); for (let i = 0; i <= n; i++) { const u = Math.min(Math.max(u0 + (u1 - u0) * i / n, u0 + 0.2), u1 - 0.2); g.box(S.A[0], u - 0.2, y, -0.4, u + 0.2, y + 1.7, 0, { only: lod ? 'Zz' : 'ZzxX', color: c }); }
  }
}

function nbLevel(g, lod, o) {
  const S = NSKIN[o.skin], D = o.D, R = RNG(o.seed), Rd = RNG(o.seed + 7919);
  front(g, NW, D, () => { nbFacade(g, lod, R, Rd, S, S.front, NW); if (o.top) nbRoofEdge(g, lod, S, 0, NW); });
  back(g, NW, D, () => { nbFacade(g, lod, R, Rd, S, S.back, NW); if (o.top) nbRoofEdge(g, lod, S, 0, NW); });
  if (!o.top) return;
  // flat roof, lift overrun 4.2 x 4.2 x 3 with the stair-head hut beside it, vents
  const yr = NSH + 0.3, zc = -D / 2 + 3.6;
  g.box('concrete_cracked', -NW / 2, yr - 0.02, -D / 2 + 0.3, NW / 2, yr, D / 2 - 0.3, { only: 'Y', color: FELT });
  g.box(S.B[0], -2.1, yr, zc - 2.1, 2.1, yr + 3.0, zc + 2.1, { skip: 'y', color: S.B[1] }); g.box('concrete', -2.3, yr + 3.0, zc - 2.3, 2.3, yr + 3.14, zc + 2.3, { skip: lod ? 'y' : '' });
  g.box(S.A[0], 2.1, yr, zc - 1.6, 5.3, yr + 2.3, zc + 1.6, { skip: 'yx', color: S.A[1] });
  if (lod) return;
  g.box('metal_paint', 5.3, yr, zc - 0.45, 5.32, yr + 2.0, zc + 0.45, { only: 'X', color: grey(0.3) }); g.box('metal_shutter', -1.2, yr + 1.6, zc + 2.1, 1.2, yr + 2.6, zc + 2.12, { only: 'Z' });
  for (const x of [-8.5, -6.2, 8.4]) g.box('metal_corrugated', x - 0.5, yr, 0.6, x + 0.5, yr + 0.9, 1.6, { skip: 'y', color: grey(0.9) });
  for (const x of [-9.6, 9.8]) g.cyl('steel', x, -D / 2 + 2.0, yr, yr + 1.3, 0.09, 0.09, { seg: 5, color: grey(1.5) });
}

function nbGround(g, lod, o) {
  const S = NSKIN[o.skin], D = o.D, R = RNG(o.seed), Rd = RNG(o.seed + 7919), G = S.G, A = S.A, corn = CONC(0xd4d0c6);
  front(g, NW, D, () => {
    // four shop units of 6.25 m between piers; fascia band for signs; cornice under the first flat
    const bays = [0, 1, 2, 3].map((k) => [k * 6.25 + 0.35, (k + 1) * 6.25 - 0.35]);
    fwall(g, lod, G[0], 0, NW, 0, 3.55, bays.map(([a, b]) => [a, b, 0.45, 3.45]), { color: G[1], rev: 0.35 });
    g.box('newbuild_clad', 0, 3.55, 0, NW, 4.65, 0.14, { only: 'ZyY', color: FASCIA });
    fwall(g, lod, A[0], 0, NW, 4.65, NGH, [], { color: A[1] });
    g.box('concrete', 0, 4.84, 0, NW, NGH, 0.2, { only: 'ZyY', color: corn });
    bays.forEach(([a, b], k) => shopUnit(g, R, Rd, lod, a, b, 0.45, 3.45, lod ? 0 : -0.3, { n: 4, dp: doorPane(k, o.v, 4), sy: 3.6, sh: 1.0, sz: 0.14, nosign: o.office && k % 2 === 1, shut: o.office ? 0 : 0.14 }));
    // terrace with two steps along the whole front
    const pc = STONE(0x9a9488);
    g.box('newbuild_stone', 0, 0, 0, NW, 0.45, 1.0, { only: 'ZYxX', color: pc }); g.box('newbuild_stone', 0, 0, 1.0, NW, 0.3, 1.3, { only: 'ZYxX', color: pc }); g.box('newbuild_stone', 0, 0, 1.3, NW, 0.15, 1.6, { only: 'ZYxX', color: pc });
  });
  back(g, NW, D, () => {
    const c = NW / 2, B = NW / 8, wins = [0, 2, 5, 7].map((i) => (i + 0.5) * B), doors = [1, 6].map((i) => (i + 0.5) * B);
    const opsFor = (lo, hi) => [...wins.filter((u) => u > lo && u < hi).map((u) => [u - 0.75, u + 0.75, 2.0, 3.1]), ...doors.filter((u) => u > lo && u < hi).map((u) => [u - 0.5, u + 0.5, 0, 2.1])];
    fwall(g, lod, G[0], 0, c - 2.2, 0, 3.55, opsFor(0, c), { color: G[1], rev: REV }); fwall(g, lod, G[0], c + 2.2, NW, 0, 3.55, opsFor(c, NW), { color: G[1], rev: REV });
    fwall(g, lod, G[0], c - 2.2, c + 2.2, 0, 3.55, [[c - 1.4, c + 1.4, 0.3, 3.0]], { color: G[1], rev: 0.8 });
    fwall(g, lod, A[0], 0, NW, 3.55, NGH, [], { color: A[1] });
    g.box('concrete', 0, 4.84, 0, NW, NGH, 0.2, { only: 'ZyY', color: corn });
    for (const u of wins) { win(g, R, Rd, lod, u - 0.75, u + 0.75, 2.0, 3.1, { fc: S.frame, mull: [0.5], sill: S.sill }); if (!lod) grilleBars(g, u - 0.75, u + 0.75, 2.0, 3.1, 0.02, grey(0.05)); }
    for (const u of doors) { const dc = Rd.pick(DOOR_COLS); g.box('metal_paint', u - 0.5, 0, lod ? -0.02 : -0.2, u + 0.5, 2.1, lod ? 0 : -0.18, { only: 'Z', color: dc }); if (!lod) g.box('steel', u + 0.32, 0.95, -0.18, u + 0.36, 1.15, -0.12, { skip: 'z' }); }
    // the residents' entrance: glazed screen at the back of a porch, landing with two steps and a ramp, steel canopy
    const z = lod ? 0 : -0.75;
    g.box('glass', c - 1.4, 0.3, z - 0.02, c + 1.4, 3.0, z, { only: 'Z', color: glassTint(R), fit: true });
    g.box('frame', c - 2.3, 3.2, 0, c + 2.3, 3.36, 2.2, { skip: 'z', color: hex(0x3a3d42) });
    g.box('newbuild_stone', c - 1.9, 0, 0, c + 1.9, 0.3, 1.5, { only: 'ZYxX', color: STONE(0x9a9488) });
    for (let k = 0; k < 8; k++) if (R.chance(0.6) && !lod) ac(g, Rd, 1.0 + k * 3.05, 3.85);
    if (lod) return;
    g.box('concrete', 0, 3.46, 0, NW, 3.55, 0.07, { only: 'ZyY', color: corn });
    const fc = hex(0x2b2d30), f = (x0, y0, x1, y1, faces) => g.box('frame', x0, y0, z, x1, y1, z + 0.07, { only: faces, color: fc });
    f(c - 1.4, 0.3, c - 1.33, 3.0, 'ZX'); f(c + 1.33, 0.3, c + 1.4, 3.0, 'Zx'); f(c - 1.4, 2.93, c + 1.4, 3.0, 'Zy'); f(c - 1.4, 2.5, c + 1.4, 2.57, 'ZyY'); f(c - 0.9, 0.3, c - 0.83, 2.5, 'ZxX'); f(c + 0.83, 0.3, c + 0.9, 2.5, 'ZxX'); f(c - 0.025, 0.3, c + 0.025, 2.5, 'Z'); f(c - 0.83, 0.3, c + 0.83, 0.42, 'ZY');
    for (const s of [-1, 1]) g.box('steel', c + s * 0.09 - 0.015, 1.2, z + 0.07, c + s * 0.09 + 0.015, 1.6, z + 0.12, { skip: 'z' });
    g.box('newbuild_stone', c - 2.2, 0, 0, c + 2.2, 0.15, 1.8, { only: 'ZYxX', color: STONE(0x9a9488) });
    g.quad('concrete', [c + 1.9, 0.3, 1.35], [c + 4.9, 0, 1.35], [c + 4.9, 0, 0.15], [c + 1.9, 0.3, 0.15]); g.tri('concrete', [c + 1.9, 0, 1.35], [c + 4.9, 0, 1.35], [c + 1.9, 0.3, 1.35]);
    g.bar('metal_paint', [c + 1.9, 1.2, 1.35], [c + 4.9, 0.9, 1.35], 0.022, 0.022, { seg: 4, color: grey(0.2) }); for (const [u, y] of [[c + 1.95, 0.3], [c + 4.85, 0]]) g.bar('metal_paint', [u, y, 1.35], [u, y + 0.9, 1.35], 0.022, 0.022, { seg: 4, color: grey(0.2) });
    for (const s of [-1, 1]) g.cyl('steel', c + s * 2.1, 2.0, 0, 3.2, 0.05, 0.05, { seg: 6, color: grey(1.4) });
    if (S.pipe) g.bar('pipe_yellow', [0, 4.62, 0.1], [NW, 4.62, 0.1], 0.03, 0.03, { seg: 5 });
  });
}

// End cap of a new-build: the full side facade, in facade space centred on u = 0.
function nbCap(g, lod, o) {
  const S = NSKIN[o.skin], D = o.D, R = RNG(o.seed), Rd = RNG(o.seed + 7919), G = S.G, A = S.A, c = D / 2;
  g.push(M.translate(-D / 2, 0, 0));
  if (o.ground) {
    fwall(g, lod, G[0], 0, D, 0, 3.55, [[c - 2.4, c + 2.4, 0.45, 3.45]], { color: G[1], rev: 0.35 });
    const z = lod ? 0 : -0.3; g.box(R.chance(0.4) ? 'glass_lit' : 'glass', c - 2.4, 0.45, z - 0.02, c + 2.4, 3.45, z, { only: 'Z', color: glassTint(R), fit: true });
    g.box('newbuild_clad', -0.14, 3.55, 0, D + 0.14, 4.65, 0.14, { only: 'ZyYxX', color: FASCIA });
    fwall(g, lod, A[0], 0, D, 4.65, NGH, [], { color: A[1] });
    g.box('concrete', -0.2, 4.84, 0, D + 0.2, NGH, 0.2, { only: 'ZyYxX', color: CONC(0xd4d0c6) });
    if (!lod) {
      const fc = hex(0x2b2d30), f = (x0, y0, x1, y1, faces) => g.box('frame', x0, y0, z, x1, y1, z + 0.07, { only: faces, color: fc });
      f(c - 2.4, 0.45, c - 2.33, 3.45, 'ZX'); f(c + 2.33, 0.45, c + 2.4, 3.45, 'Zx'); f(c - 2.4, 3.38, c + 2.4, 3.45, 'Zy'); f(c - 2.4, 0.45, c + 2.4, 0.55, 'ZY'); for (const u of [c - 0.8, c + 0.8]) f(u - 0.035, 0.45, u + 0.035, 3.45, 'ZxX');
    }
  } else {
    nbFacade(g, lod, R, Rd, S, D > 18 ? 'wwffww' : 'wwfww', D);
    if (o.top) nbRoofEdge(g, lod, S, 0, D, true);
  }
  g.pop();
}

const NB_TINTS = {
  stripe: [CLAD(0x4a4d52), CLAD(0xa5533d), CLAD(0x3f7f86), CLAD(0xd2a53c), CLAD(0x4a4d52), CLAD(0x6f7a52), CLAD(0x34506e)],
  brick: [BRICK(0xb89a7a), BRICK(0xa5754f), BRICK(0xc9b08a), BRICK(0x8f5a44), BRICK(0xb9a48c)],
  stone: [CLAD(0xd8d6d4), CLAD(0xe6dcc8), CLAD(0xe3cfba), CLAD(0xd0d6da), CLAD(0xdcd9c4)],
};
for (const skin of ['stripe', 'brick', 'stone']) for (const D of [16, 20]) {
  const f = 'nb' + skin + D, P = { kind: 'merge', lods: 2 }, part = (name, h, build, extra = {}) => def(f + '_' + name, { ...P, size: [NW, h, D], ...extra }, build);
  const doors = (v) => [...[0, 1, 2, 3].map((k) => [k * 6.25 + 0.35 + 5.55 / 4 * (doorPane(k, v, 4) + 0.5) - NW / 2, D / 2, 0, 1.3]), [0, -D / 2, Math.PI, 1.7], [7.8125, -D / 2, Math.PI, 1.0], [-7.8125, -D / 2, Math.PI, 1.0]];
  part('ground', NGH, (g, lod) => nbGround(g, lod, { skin, D, seed: 11 + D, v: 0, office: true }), { doors: doors(0) });
  part('ground_shop', NGH, (g, lod) => nbGround(g, lod, { skin, D, seed: 12 + D, v: 1 }), { doors: doors(1) });
  part('ground_shop_b', NGH, (g, lod) => nbGround(g, lod, { skin, D, seed: 15 + D, v: 0 }), { doors: doors(0) });
  ['a', 'b', 'c'].forEach((v, i) => part('mid_' + v, NSH, (g, lod) => nbLevel(g, lod, { skin, D, seed: 21 + i + D })));
  part('top', NSH + NPAR, (g, lod) => nbLevel(g, lod, { skin, D, seed: 31 + D, top: true }));
  def(f + '_end_ground', { ...P, size: [D, NGH, 0.3] }, (g, lod) => nbCap(g, lod, { skin, D, seed: 41 + D, ground: true }));
  def(f + '_end_mid', { ...P, size: [D, NSH, 0.3] }, (g, lod) => nbCap(g, lod, { skin, D, seed: 42 + D }));
  def(f + '_end_top', { ...P, size: [D, NSH + NPAR, 0.3] }, (g, lod) => nbCap(g, lod, { skin, D, seed: 43 + D, top: true }));
  defFamily(f, {
    type: 'block', use: { struct: ['BLOCK'], levels: [6, 40], weight: 1 }, section: NW, depth: D, storey: NSH, groundH: NGH,
    ground: [f + '_ground', f + '_ground_shop'], shop: [f + '_ground_shop', f + '_ground_shop_b'], mid: [f + '_mid_a', f + '_mid_b', f + '_mid_c'], top: [f + '_top'],
    end: { ground: f + '_end_ground', mid: f + '_end_mid', top: f + '_end_top' },
    tints: NB_TINTS[skin], tintMats: [skin === 'brick' ? 'newbuild_brick' : 'newbuild_tint'],
  });
}

// ====================================================================================================================
// Family D: Soviet point towers. Storey 3.0 m; the base level stands on a 0.9 m plinth; the top carries a technical attic
// with paired vents, the lift machine room and antenna masts.
const TSH = 3.0, TPL = 0.9, TAT = 1.3, TM = 'tower_wall', PLINTH = WORN(0x6b3a30, 1.3), TERRA = PLA(0xa8503c), TCON = CONC(0xc9c5ba);
const tw = (g, lod) => (mat, col, u0, u1, y0, y1, ops, extra) => fwall(g, lod, mat, u0, u1, y0, y1, ops || [], { color: col || undefined, rev: REV, ...extra });
const twWin = (g, R, Rd, lod, op, o = {}) => { win(g, R, Rd, lod, op[0], op[1], op[2], op[3], { sill: true, mull: [R.pick([0.5, 0.36, 0.64])], ...o }); if (o.grille && !lod) grilleBars(g, op[0], op[1], op[2], op[3], 0.02, grey(Rd.chance(0.5) ? 0.8 : 0.04)); };

// Technical attic above the top storey: wall with pairs of small vents, cornice. Facade space, u0..u1.
function attic(g, lod, Rd, col, u0, u1, ends) {
  const n = Math.max(1, Math.round((u1 - u0) / 4.2)), ops = [];
  for (let i = 0; i < n; i++) { const c = u0 + (u1 - u0) * (i + 0.5) / n; ops.push([c - 0.6, c - 0.1, TSH + 0.4, TSH + 0.8], [c + 0.1, c + 0.6, TSH + 0.4, TSH + 0.8]); }
  fwall(g, lod, TM, u0, u1, TSH, TSH + TAT, ops, { color: col, rev: 0.15 });
  for (const op of ops) g.box('concrete', op[0], op[2], lod ? -0.02 : -0.15, op[1], op[3], lod ? 0 : -0.13, { only: 'Z', color: grey(0.1) });
  g.box('concrete', u0 - (ends ? 0.12 : 0), TSH + TAT - 0.14, -0.35, u1 + (ends ? 0.12 : 0), TSH + TAT, 0.12, { only: lod ? 'ZY' : ends ? 'ZzYyxX' : 'ZzYy', color: TCON });
  g.box(TM, u0, TSH + 0.5, -0.31, u1, TSH + TAT - 0.14, -0.3, { only: 'z', color: col });
}
// Roof of a tower section: felt, machine room w x d x 3 m centred, vent stacks, hatch, antenna masts.
function towerRoof(g, lod, Wt, D, Rd, w, d) {
  const y = TSH + 0.5;
  g.box('concrete_cracked', -Wt / 2, y - 0.02, -D / 2 + 0.3, Wt / 2, y, D / 2 - 0.3, { only: 'Y', color: FELT });
  g.box(TM, -w / 2, y, -d / 2 - 1, w / 2, y + 3.0, d / 2 - 1, { skip: 'y', color: grey(0.92) }); g.box('concrete', -w / 2 - 0.2, y + 3.0, -d / 2 - 1.2, w / 2 + 0.2, y + 3.15, d / 2 - 0.8, { skip: lod ? 'y' : '', color: TCON });
  if (lod) return;
  g.box('metal_paint', -0.45, y, d / 2 - 1, 0.45, y + 2.0, d / 2 - 0.98, { only: 'Z', color: grey(0.25) }); g.box('glass', -w / 2 - 0.02, y + 1.5, -1.6, -w / 2, y + 2.3, -0.4, { only: 'x', color: grey(0.8) });
  for (const [x, z] of [[-Wt / 2 + 4, 2.5], [Wt / 2 - 4, 2.5], [-Wt / 2 + 5, -4], [Wt / 2 - 5, -4]]) g.box('brick_yellow_b', x - 0.7, y, z - 0.45, x + 0.7, y + 1.3, z + 0.45, { skip: 'y' });
  g.box('metal_corrugated', w / 2 + 1.5, y, 1.5, w / 2 + 2.9, y + 1.0, 2.9, { skip: 'y', color: grey(0.7) });
  for (const [x, h] of [[-1.2, 6.5], [1.4, 4.5]]) { g.bar('steel', [x, y + 3.15, -1], [x, y + 3.15 + h, -1], 0.04, 0.02, { seg: 4 }); for (const k of [0.55, 0.75, 0.92]) g.bar('steel', [x - 0.6, y + 3.15 + h * k, -1], [x + 0.6, y + 3.15 + h * k, -1], 0.012, 0.012, { seg: 3 }); }
}
// Shop conversion of a tower base: floor lowered to 0.3 m, two steps at each door, sign above each front.
function towerShops(g, lod, R, Rd, Wt, bays, v) {
  const yF = -TPL + 0.3, yT = 2.0;
  fwall(g, lod, 'plaster_worn', 0, Wt, -TPL, yF, [], { color: PLINTH });
  fwall(g, lod, TM, 0, Wt, yF, TSH, bays.map(([a, b]) => [a, b, yF, yT]), { rev: 0.3 });
  bays.forEach(([a, b], k) => {
    const n = Math.max(3, Math.round((b - a) / 1.4)), dp = doorPane(k, v, n);
    shopUnit(g, R, Rd, lod, a, b, yF, yT, lod ? 0 : -0.25, { n, dp, sy: yT + 0.07, sh: 0.86, sz: 0 });
    if (!lod) { const dc = a + (b - a) / n * (dp + 0.5); g.box('concrete', dc - 1.1, -TPL, 0, dc + 1.1, -TPL + 0.15, 0.9, { only: 'ZYxX' }); g.box('concrete', dc - 0.9, -TPL + 0.15, 0, dc + 0.9, yF, 0.55, { only: 'ZYxX' }); }
  });
}
const shopDoors = (bays, v, Wt, z) => bays.map(([a, b], k) => { const n = Math.max(3, Math.round((b - a) / 1.4)); return [a + (b - a) / n * (doorPane(k, v, n) + 0.5) - Wt / 2, z, 0, 1.3]; });
// Tower entrance at u (floor y = 0 is TPL above the ground): steel double door, landing, steps, ramp, deep canopy 4.4 x 3 m.
function towerEntrance(g, Rd, lod, u) {
  const dc = Rd.pick(DOOR_COLS);
  g.box('metal_paint', u - 0.75, 0, lod ? -0.02 : -0.27, u + 0.75, 2.2, lod ? 0 : -0.25, { only: 'Z', color: dc });
  g.box('concrete', u - 2.2, -TPL, 0, u + 2.2, 0, 2.0, { only: 'ZYxX' });
  g.box('concrete', u - 2.2, 2.5, 0, u + 2.2, 2.72, 3.0, { skip: lod ? 'zY' : 'z', color: TCON });
  for (const s of [-1, 1]) g.box('concrete', u + s * 1.95 - 0.15, -TPL, 2.6, u + s * 1.95 + 0.15, 2.5, 2.9, { skip: 'yY' });
  if (lod) return;
  g.box('metal_paint', u - 0.02, 0, -0.25, u + 0.02, 2.2, -0.22, { only: 'ZxX', color: dc.map((v) => v * 0.6) }); g.box('steel', u + 0.1, 0.95, -0.25, u + 0.14, 1.2, -0.18, { skip: 'z' });
  g.box('glass', u - 0.55, 1.3, -0.25, u - 0.2, 1.9, -0.24, { only: 'Z', color: grey(0.7) });
  for (let i = 0; i < 5; i++) g.box('concrete', u - 1.5, -TPL, 2.0 + i * 0.3, u + 1.5, -(i + 1) * 0.15, 2.3 + i * 0.3, { only: 'ZYxX' });
  const r0 = u + 2.2, r1 = u + 8.2;
  g.quad('concrete', [r0, 0, 1.6], [r1, -TPL, 1.6], [r1, -TPL, 0.3], [r0, 0, 0.3]); g.tri('concrete', [r0, -TPL, 1.6], [r1, -TPL, 1.6], [r0, 0, 1.6]);
  g.bar('metal_paint', [r0, 0.9, 1.6], [r1, 0, 1.6], 0.022, 0.022, { seg: 4, color: grey(0.2) }); for (const k of [0, 0.5, 1]) g.bar('metal_paint', [r0 + (r1 - r0) * k, -TPL * k, 1.6], [r0 + (r1 - r0) * k, 0.9 - TPL * k, 1.6], 0.022, 0.022, { seg: 4, color: grey(0.2) });
  g.box('plaster', u - 2.2, 2.5, 3.0, u + 2.2, 2.72, 3.02, { only: 'Z', color: TERRA });
}
// Projecting balcony with a solid parapet (brick or panel): slab, parapet, resident glazing.
function boxBalc(g, R, Rd, lod, u0, u1, d, st, o) {
  const hp = 1.05, t = 0.1, yt = TSH - 0.16, open = st === 'open';
  g.box('concrete', u0, -0.16, 0, u1, 0, d, { only: lod || !open ? 'ZyxX' : 'ZyYxX', color: TCON });
  g.box(o.pm, u0, 0, d - t, u1, hp, d, { only: lod ? 'Z' : open ? 'ZzY' : 'ZY', color: o.pc });
  g.box(o.pm, u0, 0, 0, u0 + t, hp, d, { only: lod ? 'x' : open ? 'xXY' : 'xY', color: o.pc }); g.box(o.pm, u1 - t, 0, 0, u1, hp, d, { only: lod ? 'X' : open ? 'XxY' : 'XY', color: o.pc });
  if (st === 'glazed') {
    const fc = Rd.pick(FRAME_COLS), n = R.pick([3, 4, 4, 5]);
    glaze(g, R, Rd, lod, u0, u1, hp, yt, d - 0.04, n, fc, { transom: Rd.chance(0.6) ? 0.72 : 0, board: 0.07 });
    for (const [x, f] of [[u0 + 0.04, 'x'], [u1 - 0.04, 'X']]) g.box(pickGlass(R), x - 0.01, hp, 0, x + 0.01, yt, d - 0.04, { only: f, color: glassTint(R), fit: true });
  } else if (!lod && Rd.chance(0.6)) laundry(g, Rd, u0 + 0.2, u1 - 0.2, 2.25, d - 0.3);
}

// ---------------------------------------------------------------------------------------------------- towerround, 25 x 21
const RW = 25, RD = 21, RL = 3.5, RR = 1.5, RN = 5, A0 = Math.PI / 2, A1 = Math.PI;
const rArc = (rad) => { const p = []; for (let k = 0; k <= RN; k++) { const a = A0 + (A1 - A0) * k / RN; p.push([RR + rad * Math.cos(a), rad * Math.sin(a)]); } return p; };
const R_OUT = [[RL, 0], [RL, RR], ...rArc(RR)], R_IN = [[RL - 0.1, 0], [RL - 0.1, RR - 0.1], ...rArc(RR - 0.1)];
const roundSlab = (g, y, caps) => g.prism('concrete', R_OUT, y - 0.16, y, { caps, color: TCON });
// Corner balcony: straight from u = 3.5 to 1.5, then a quarter circle round to the building corner at (0, 0).
function roundBalc(g, R, Rd, lod, st, pm, pc) {
  const hp = 1.05, yt = TSH - 0.16, open = st === 'open';
  roundSlab(g, 0, lod || !open ? 'b' : 'tb');
  g.box(pm, RL - 0.1, 0, 0, RL, hp, RR, { only: lod ? 'X' : open ? 'XxY' : 'XY', color: pc });
  g.box(pm, RR, 0, RR - 0.1, RL, hp, RR, { only: lod ? 'Z' : open ? 'ZzY' : 'ZY', color: pc });
  g.cyl(pm, RR, 0, 0, hp, RR, RR, { seg: RN, arc: [A0, A1], color: pc });
  if (!lod) for (let i = 2; i < R_OUT.length - 1; i++) {
    const p = R_OUT[i], q = R_OUT[i + 1], pi = R_IN[i], qi = R_IN[i + 1];
    g.quad(pm, [q[0], hp, q[1]], [p[0], hp, p[1]], [pi[0], hp, pi[1]], [qi[0], hp, qi[1]], { color: pc });
    if (open) g.quad(pm, [pi[0], 0, pi[1]], [qi[0], 0, qi[1]], [qi[0], hp, qi[1]], [pi[0], hp, pi[1]], { color: pc });
  }
  if (open) { if (!lod && Rd.chance(0.6)) laundry(g, Rd, RR, RL - 0.2, 2.25, RR - 0.35); return; }
  const fc = Rd.pick(FRAME_COLS), pg = () => (R() < 0.06 ? 'planks' : pickGlass(R)), rg = RR - 0.05;
  g.box(pg(), RL - 0.07, hp, 0, RL - 0.05, yt, rg, { only: 'X', color: glassTint(R), fit: true });
  glaze(g, R, Rd, lod, RR, RL - 0.05, hp, yt, rg, 2, fc, { transom: 0.72 });
  for (let k = 0; k < RN; k++) g.cyl(pg(), RR, 0, hp, yt, rg, rg, { seg: 1, arc: [A0 + (A1 - A0) * k / RN, A0 + (A1 - A0) * (k + 1) / RN], color: glassTint(R) });
  if (lod) return;
  for (const p of rArc(rg + 0.01)) g.cyl('frame', p[0], p[1], hp, yt, 0.035, 0.035, { seg: 3, color: fc });
  for (const yy of [hp, yt - 0.06, hp + (yt - hp) * 0.72]) g.cyl('frame', RR, 0, yy, yy + 0.06, rg + 0.015, rg + 0.015, { seg: RN, arc: [A0, A1], color: fc });
}
// Precast lattice screen (diagonal net) u0..u1 x y0..y1, 0.1 m deep, standing in the plane z.
function lattice(g, u0, u1, y0, y1, z, rows, col) {
  const m = 'concrete', t = 0.1, th = 0.15;
  g.box(m, u0, y0, z - t, u0 + t, y1, z, { only: 'ZX', color: col }); g.box(m, u1 - t, y0, z - t, u1, y1, z, { only: 'Zx', color: col });
  const a = u0 + t, b = u1 - t, mid = (a + b) / 2, h = (y1 - y0) / rows;
  for (let r = 0; r < rows; r++) for (const [ua, ub, ya, yb] of [[a, mid, y0 + r * h, y0 + r * h + h / 2], [mid, b, y0 + r * h + h / 2, y0 + r * h], [a, mid, y0 + (r + 1) * h, y0 + r * h + h / 2], [mid, b, y0 + r * h + h / 2, y0 + (r + 1) * h]]) {
    const A = [ua, ya - th / 2, z], B = [ub, yb - th / 2, z], C = [ub, yb + th / 2, z], Dd = [ua, ya + th / 2, z];
    g.quad(m, A, B, C, Dd, { color: col }); g.quad(m, [ua, ya - th / 2, z - t], [ub, yb - th / 2, z - t], B, A, { color: col });
  }
}
function rFront(g, lod, R, Rd, o) {
  const sw = tw(g, lod), G = o.ground;
  if (o.shop) towerShops(g, lod, R, Rd, RW, R_SHOPS, o.v);
  else mirrored(g, RW, () => {
    if (G) sw('plaster_worn', PLINTH, 0, 12.5, -TPL, 0);
    // corner bay: door and window on to the round balcony (nothing shows behind a glazed-in one)
    if (G) { const op = [1.05, 2.45, 0.9, 2.4]; sw(TM, 0, 0, RL, 0, TSH, [op]); twWin(g, R, Rd, lod, op, { grille: true }); }
    else {
      const st = R() < 0.72 ? 'glazed' : 'open';
      if (st === 'open') { sw(TM, 0, 0, RL, 0, TSH, [[0.9, 3.0, 0.05, 2.3]]); win(g, R, Rd, lod, 0.9, 3.0, 0.05, 2.3, { mull: [0.4] }); }
      roundBalc(g, R, Rd, lod, st, TM, o.k % 2 ? grey(0.94) : grey(1.0));
    }
    // two windows over a terracotta spandrel
    const ops = [[4.5, 5.9, 0.9, 2.4], [7.3, 8.7, 0.9, 2.4]];
    if (G) sw(TM, 0, RL, 9.7, 0, TSH, ops);
    else { sw(TM, 0, RL, 4.3, 0, TSH); sw('plaster', TERRA, 4.3, 8.9, 0, 0.9); sw(TM, 0, 4.3, 8.9, 0.9, TSH, ops); sw(TM, 0, 8.9, 9.7, 0, TSH); }
    for (const op of ops) { twWin(g, R, Rd, lod, op, { grille: G }); if (R.chance(0.45) && !lod && !G) ac(g, Rd, op[0] + 0.3, 0.2); }
    if (!lod) g.box('concrete', RL, TSH - 0.12, 0, 9.7, TSH, 0.05, { only: 'ZyY', color: TCON });
    // half of the loggia slot up the middle of the facade
    if (G) { const op = [10.4, 11.8, 0.9, 2.4]; sw(TM, 0, 9.7, 12.5, 0, TSH, [op]); twWin(g, R, Rd, lod, op, { grille: true }); return; }
    const st = R() < 0.7 ? 'glazed' : 'open', fc = Rd.pick(FRAME_COLS), n = R.pick([2, 3, 3]);
    if (lod) {
      g.box('plaster', 9.7, 0, -0.02, 11.7, 1.05, 0, { only: 'Z', color: TERRA }); g.box('concrete', 11.7, 0, -0.02, 12.5, TSH, 0, { only: 'Z', color: grey(0.75) });
      if (st === 'glazed') glaze(g, R, Rd, 1, 9.7, 11.7, 1.05, TSH, 0, n, fc); else g.box('concrete', 9.7, 1.05, -0.02, 11.7, TSH, 0, { only: 'Z', color: grey(0.4) });
      return;
    }
    g.box(TM, 9.69, 0, -1.2, 9.7, TSH, 0, { only: 'X' }); g.box('concrete', 9.7, -0.16, -1.2, 12.5, 0, 0, { only: 'ZyY', color: TCON });
    g.box('plaster', 9.7, 0, -1.21, 12.5, TSH, -1.2, { only: 'Z', color: PLA(0xd9c9a8) });
    g.box('plaster', 9.7, 0, -0.1, 11.7, 1.05, 0, { only: 'ZzY', color: TERRA });
    if (st === 'glazed') glaze(g, R, Rd, 0, 9.7, 11.7, 1.05, TSH - 0.16, -0.05, n, fc, { transom: Rd.chance(0.5) ? 0.72 : 0, board: 0.08 });
    else { glaze(g, R, Rd, 0, 10.0, 11.5, 0.05, 2.3, -1.18, 2, fc); if (Rd.chance(0.7)) laundry(g, Rd, 9.8, 11.6, 2.3, -0.4); }
  });
  if (!o.shop && !G && !lod) lattice(g, 11.7, 13.3, 0, TSH, -0.02, 2, CONC(0xd6d2c8));
  if (o.top) { attic(g, lod, Rd, undefined, 0, RW); mirrored(g, RW, () => roundSlab(g, TSH, 'tb')); g.box('concrete', 9.7, TSH - 0.16, -1.2, 15.3, TSH, 0, { only: 'Zy', color: TCON }); }
}
const R_SHOPS = [0, 1, 2, 3].map((k) => [k * 6.25 + 0.4, (k + 1) * 6.25 - 0.4]);
function rBack(g, lod, R, Rd, o) {
  const sw = tw(g, lod), G = o.ground;
  mirrored(g, RW, () => {
    if (G) sw('plaster_worn', PLINTH, 0, 9.5, -TPL, 0);
    // corner balcony with a red brick parapet
    if (G) { const op = [1.0, 2.4, 0.9, 2.4]; sw(TM, 0, 0, 3.3, 0, TSH, [op]); twWin(g, R, Rd, lod, op, { grille: true }); }
    else {
      const st = R() < 0.7 ? 'glazed' : 'open';
      if (st === 'open') { sw(TM, 0, 0, 3.3, 0, TSH, [[0.6, 2.8, 0.05, 2.3]]); win(g, R, Rd, lod, 0.6, 2.8, 0.05, 2.3, { mull: [0.4] }); }
      boxBalc(g, R, Rd, lod, 0, 3.3, 1.2, st, { pm: 'brick_red', pc: [1.5, 1.25, 1.15] });
    }
    const ops = [[4.4, 5.8, 0.9, 2.4], [7.2, 8.4, 0.9, 2.4]];
    sw(TM, 0, 3.3, 9.5, 0, TSH, ops);
    for (const op of ops) { twWin(g, R, Rd, lod, op, { grille: G }); if (R.chance(0.5) && !lod && !G) ac(g, Rd, op[0] + 0.2, 0.2); }
    if (!lod) g.box('concrete', 3.3, TSH - 0.12, 0, 9.5, TSH, 0.05, { only: 'ZyY', color: TCON });
  });
  // stair and lift core, standing 0.8 m proud: stair windows over terracotta spandrels, small lobby windows
  const y0 = G ? -TPL : 0;
  g.box(TM, 9.49, y0, 0, 9.5, TSH + (o.top ? TAT : 0), 0.8, { only: 'x' }); g.box(TM, 15.5, y0, 0, 15.51, TSH + (o.top ? TAT : 0), 0.8, { only: 'X' });
  g.push(M.translate(0, 0, 0.8));
  if (G) {
    sw('plaster_worn', PLINTH, 9.5, 10.3, -TPL, 0); sw('plaster_worn', PLINTH, 14.7, 15.5, -TPL, 0);
    sw(TM, 0, 9.5, 15.5, 0, TSH, [[11.75, 13.25, 0, 2.2]], { rev: 0.25 }); towerEntrance(g, Rd, lod, 12.5);
  } else {
    const a = [10.1, 10.9, 1.3, 2.3], s = [11.9, 13.1, 0.55, 2.35], b = [14.1, 14.9, 1.3, 2.3];
    sw(TM, 0, 9.5, 11.7, 0, TSH, [a]); sw('plaster', TERRA, 11.7, 13.3, 0, TSH, [s]); sw(TM, 0, 13.3, 15.5, 0, TSH, [b]);
    win(g, R, Rd, lod, a[0], a[1], a[2], a[3], { mull: [], sill: true }); win(g, R, Rd, lod, b[0], b[1], b[2], b[3], { mull: [], sill: true });
    win(g, R, Rd, lod, s[0], s[1], s[2], s[3], { mull: [0.5], trans: [0.33, 0.66], glass: 'glass', fc: hex(0x5c4028) });
  }
  if (o.top) attic(g, lod, Rd, undefined, 9.5, 15.5);
  g.pop();
  if (o.top) { attic(g, lod, Rd, undefined, 0, 9.5); attic(g, lod, Rd, undefined, 15.5, RW); mirrored(g, RW, () => g.box('concrete', 0, TSH - 0.16, 0, 3.3, TSH, 1.2, { skip: 'z', color: TCON })); }
}
function rCap(g, lod, o) {
  const R = RNG(o.seed), Rd = RNG(o.seed + 7919), sw = tw(g, lod), G = o.ground, y0 = G ? TPL : 0;
  g.push(M.translate(-RD / 2, y0, 0));
  if (G) sw('plaster_worn', PLINTH, 0, RD, -TPL, 0);
  const pairs = [[[4.1, 5.5, 0.9, 2.4], [6.9, 8.3, 0.9, 2.4]], [[12.7, 14.1, 0.9, 2.4], [15.5, 16.9, 0.9, 2.4]]], small = [10.1, 10.9, 1.2, 2.4];
  sw(TM, 0, 0, 3.7, 0, TSH); sw(TM, 0, 8.7, 12.3, 0, TSH, [small]); sw(TM, 0, 17.3, RD, 0, TSH);
  for (const p of pairs) {
    const a = p[0][0] - 0.4, b = p[1][1] + 0.4;
    if (G) sw(TM, 0, a, b, 0, TSH, p); else { sw('plaster', TERRA, a, b, 0, 0.9); sw(TM, 0, a, b, 0.9, TSH, p); }
    for (const op of p) { twWin(g, R, Rd, lod, op, { grille: G }); if (R.chance(0.5) && !lod && !G) ac(g, Rd, op[0] + 0.3, 0.2); }
  }
  twWin(g, R, Rd, lod, small, { mull: [], grille: G });
  if (!lod) g.box('concrete', -0.05, TSH - 0.12, 0, RD + 0.05, TSH, 0.05, { only: 'ZyYxX', color: TCON });
  if (o.top) attic(g, lod, Rd, undefined, 0, RD, true);
  g.pop();
}

// ------------------------------------------------------------------------------------------------------ towerfin, 30 x 18
const FW = 30, FD = 18, FINC = grey(0.9), BANDM = 'concrete_precast', BANDC = PRECAST(0xb88a5c), F_SHOPS = [0, 1, 2, 3, 4].map((k) => [k * 6 + 0.45, k * 6 + 5.55]);
function fins(g, lod, Wd, y0, y1) {
  const n = Math.round(Wd / 6); for (let k = 0; k <= n; k++) { const u = Math.min(Math.max(k * Wd / n, 0.15), Wd - 0.15); g.box(TM, u - 0.15, y0, 0, u + 0.15, y1, 0.45, { only: 'ZxX', color: FINC }); }
}
// One 3 m half-bay with a loggia: ornamental parapet band, opening above it; 85 % glazed in by the residents.
function fLoggia(g, lod, R, Rd, ua) {
  const sw = tw(g, lod), u0 = ua + 0.15, u1 = ua + 2.85, y1 = 2.72, st = R() < 0.85 ? 'glazed' : 'open', n = R.pick([3, 4, 4, 5, 6]), fc = Rd.pick(FRAME_COLS);
  sw(BANDM, BANDC, ua, ua + 3, 0, 1.0);
  if (st === 'glazed') {
    sw(TM, 0, ua, ua + 3, 1.0, TSH, [[u0, u1, 1.0, y1]], { rev: 0.12 });
    glaze(g, R, Rd, lod, u0, u1, 1.0, y1, lod ? 0 : -0.07, n, fc, { transom: Rd.chance(0.55) ? 0.7 : 0, board: 0.08, t: Rd.pick([0.05, 0.07, 0.09]) });
    return;
  }
  sw(TM, 0, ua, ua + 3, 1.0, TSH, [[u0, u1, 1.0, y1]], { cut: true });
  if (lod) { g.box('concrete', u0, 1.0, -0.02, u1, y1, 0, { only: 'Z', color: grey(0.42) }); return; }
  recess(g, TM, undefined, u0, u1, 0, y1, 1.3, 'plaster', Rd.pick(WALL_COLS).map((v) => v * 1.7));
  g.box(BANDM, u0, 0, -0.1, u1, 1.0, 0, { only: 'zY', color: BANDC });
  glaze(g, R, Rd, 0, u0 + 0.3, u0 + 1.9, 0.05, 2.3, -1.28, 2, fc); if (Rd.chance(0.75)) laundry(g, Rd, u0 + 0.1, u1 - 0.1, 2.3, -0.4);
}
function fFront(g, lod, R, Rd, o) {
  const sw = tw(g, lod), G = o.ground;
  if (o.shop) towerShops(g, lod, R, Rd, FW, F_SHOPS, o.v);
  else {
    if (G) sw('plaster_worn', PLINTH, 0, FW, -TPL, 0);
    for (let k = 0; k < 5; k++) {
      const a = k * 6;
      if (k === 0 || k === 4 || G) {
        const ops = [[a + 0.8, a + 2.2, 0.9, 2.4], [a + 3.8, a + 5.2, 0.9, 2.4]];
        if (G) sw(TM, 0, a, a + 6, 0, TSH, ops); else { sw(BANDM, BANDC, a, a + 6, 0, 0.9); sw(TM, 0, a, a + 6, 0.9, TSH, ops); }
        for (const op of ops) { twWin(g, R, Rd, lod, op, { grille: G }); if (R.chance(0.5) && !lod && !G) ac(g, Rd, op[1] + 0.1, 1.1); }
      } else { fLoggia(g, lod, R, Rd, a); fLoggia(g, lod, R, Rd, a + 3); }
    }
  }
  fins(g, lod, FW, G ? -TPL : 0, TSH + (o.top ? TAT - 0.14 : 0));
  if (!lod) g.box('concrete', 0, TSH - 0.12, 0, FW, TSH, 0.1, { only: 'ZyY', color: TCON });
  if (o.top) attic(g, lod, Rd, undefined, 0, FW);
}
function fBack(g, lod, R, Rd, o) {
  const sw = tw(g, lod), G = o.ground;
  if (G) { sw('plaster_worn', PLINTH, 0, 14.25, -TPL, 0); sw('plaster_worn', PLINTH, 15.75, FW, -TPL, 0); }
  for (let k = 0; k < 5; k++) {
    const a = k * 6, band = (u0, u1, ops) => { if (G) sw(TM, 0, u0, u1, 0, TSH, ops); else { sw(BANDM, BANDC, u0, u1, 0, 0.9); sw(TM, 0, u0, u1, 0.9, TSH, ops); } };
    if (k === 2) {         // stair and lift core
      if (G) { sw(TM, 0, a, a + 6, 0, TSH, [[14.25, 15.75, 0, 2.2]], { rev: 0.25 }); towerEntrance(g, Rd, lod, 15); continue; }
      const p = [12.9, 13.7, 1.3, 2.3], s = [14.4, 15.6, 0.55, 2.35], q = [16.3, 17.1, 1.3, 2.3];
      sw(TM, 0, a, 14.1, 0, TSH, [p]); sw(BANDM, BANDC, 14.1, 15.9, 0, TSH, [s]); sw(TM, 0, 15.9, a + 6, 0, TSH, [q]);
      win(g, R, Rd, lod, p[0], p[1], p[2], p[3], { mull: [], sill: true }); win(g, R, Rd, lod, q[0], q[1], q[2], q[3], { mull: [], sill: true });
      win(g, R, Rd, lod, s[0], s[1], s[2], s[3], { mull: [0.5], trans: [0.33, 0.66], glass: 'glass', fc: hex(0x5c4028) });
    } else if ((k === 1 || k === 3) && !G) {     // kitchen loggia next to the core, a window in the other half
      const lu = k === 1 ? a + 3 : a, wu = k === 1 ? a : a + 3, op = [wu + 0.8, wu + 2.2, 0.9, 2.4];
      fLoggia(g, lod, R, Rd, lu); band(wu, wu + 3, [op]); twWin(g, R, Rd, lod, op); if (R.chance(0.55) && !lod) ac(g, Rd, op[0] + 0.3, 1.2 - 1.0);
    } else {
      const ops = [[a + 0.9, a + 2.1, 0.9, 2.4], [a + 3.8, a + 5.2, 0.9, 2.4]]; band(a, a + 6, ops);
      for (const op of ops) { twWin(g, R, Rd, lod, op, { grille: G }); if (R.chance(0.5) && !lod && !G) ac(g, Rd, op[1] + 0.1, 1.1); }
    }
  }
  fins(g, lod, FW, G ? -TPL : 0, TSH + (o.top ? TAT - 0.14 : 0));
  if (!lod) g.box('concrete', 0, TSH - 0.12, 0, FW, TSH, 0.1, { only: 'ZyY', color: TCON });
  if (o.top) attic(g, lod, Rd, undefined, 0, FW);
}
function fCap(g, lod, o) {
  const R = RNG(o.seed), Rd = RNG(o.seed + 7919), sw = tw(g, lod), G = o.ground;
  g.push(M.translate(-FD / 2, G ? TPL : 0, 0));
  if (G) sw('plaster_worn', PLINTH, 0, FD, -TPL, 0);
  for (const a of [0, 12]) {
    const ops = [[a + 0.8, a + 2.2, 0.9, 2.4], [a + 3.8, a + 5.2, 0.9, 2.4]];
    if (G) sw(TM, 0, a, a + 6, 0, TSH, ops); else { sw(BANDM, BANDC, a, a + 6, 0, 0.9); sw(TM, 0, a, a + 6, 0.9, TSH, ops); }
    for (const op of ops) { twWin(g, R, Rd, lod, op, { grille: G }); if (R.chance(0.5) && !lod && !G) ac(g, Rd, op[1] + 0.1, 1.1); }
  }
  // centre bay: ornamental panel stack between two narrow windows
  const p = [6.5, 7.3, 1.1, 2.4], q = [10.7, 11.5, 1.1, 2.4];
  sw(TM, 0, 6, 7.6, 0, TSH, [p]); sw(BANDM, BANDC, 7.6, 10.4, 0, TSH); sw(TM, 0, 10.4, 12, 0, TSH, [q]);
  twWin(g, R, Rd, lod, p, { mull: [], grille: G }); twWin(g, R, Rd, lod, q, { mull: [], grille: G });
  fins(g, lod, FD, G ? -TPL : 0, TSH + (o.top ? TAT - 0.14 : 0));
  if (!lod) g.box('concrete', -0.1, TSH - 0.12, 0, FD + 0.1, TSH, 0.1, { only: 'ZyYxX', color: TCON });
  if (o.top) attic(g, lod, Rd, undefined, 0, FD, true);
  g.pop();
}

function tower(g, lod, o) {
  const rnd = o.look === 'round', Wt = rnd ? RW : FW, D = rnd ? RD : FD, R = RNG(o.seed), Rd = RNG(o.seed + 7919), y0 = o.ground ? TPL : 0;
  front(g, Wt, D, () => { g.push(M.translate(0, y0, 0)); (rnd ? rFront : fFront)(g, lod, R, Rd, o); g.pop(); });
  back(g, Wt, D, () => { g.push(M.translate(0, y0, 0)); (rnd ? rBack : fBack)(g, lod, R, Rd, { ...o, shop: false }); g.pop(); });
  if (o.top) towerRoof(g, lod, Wt, D, Rd, rnd ? 5 : 6, rnd ? 6 : 5);
}
for (const look of ['round', 'fin']) {
  const f = 'tower' + look, rnd = look === 'round', Wt = rnd ? RW : FW, D = rnd ? RD : FD, P = { kind: 'merge', lods: 2 }, cap = rnd ? rCap : fCap, shops = rnd ? R_SHOPS : F_SHOPS;
  const ent = [0, -D / 2 - (rnd ? 0.8 : 0), Math.PI, 1.5], part = (name, h, o, extra = {}) => def(f + '_' + name, { ...P, size: [Wt, h, D], ...extra }, (g, lod) => tower(g, lod, { look, ...o }));
  part('ground', TPL + TSH, { ground: true, seed: 111 }, { doors: [ent] });
  part('ground_shop', TPL + TSH, { ground: true, shop: true, seed: 112, v: 0 }, { doors: [ent, ...shopDoors(shops, 0, Wt, D / 2)] });
  part('ground_shop_b', TPL + TSH, { ground: true, shop: true, seed: 115, v: 1 }, { doors: [ent, ...shopDoors(shops, 1, Wt, D / 2)] });
  part('mid_a', TSH, { seed: 121, k: 0 }); part('mid_b', TSH, { seed: 122, k: 1 }); part('mid_c', TSH, { seed: 123, k: 2 });
  part('top', TSH + TAT, { seed: 131, top: true, k: 0 });
  def(f + '_end_ground', { ...P, size: [D, TPL + TSH, 0.3] }, (g, lod) => cap(g, lod, { ground: true, seed: 141 }));
  def(f + '_end_mid', { ...P, size: [D, TSH, 0.3] }, (g, lod) => cap(g, lod, { seed: 142 }));
  def(f + '_end_top', { ...P, size: [D, TSH + TAT, 0.3] }, (g, lod) => cap(g, lod, { seed: 143, top: true }));
  defFamily(f, {
    type: 'block', use: { struct: ['BLOCK'], levels: [11, 18], weight: 2 }, section: Wt, depth: D, storey: TSH, groundH: TPL + TSH,
    ground: [f + '_ground'], shop: [f + '_ground_shop', f + '_ground_shop_b'], mid: [f + '_mid_a', f + '_mid_b', f + '_mid_c'], top: [f + '_top'],
    end: { ground: f + '_end_ground', mid: f + '_end_mid', top: f + '_end_top' }, tintMats: [TM],
    tints: rnd ? [hex(0xf0eeea), hex(0xe4e2dc), hex(0xece6d8), hex(0xdfe3e2)].map((c) => c.map((v) => v / 0.62)) : [hex(0xdbc7a6), hex(0xd8cdb4), hex(0xcdb98e), hex(0xe2d3b4)].map((c) => c.map((v) => v / 0.62)),
  });
}
