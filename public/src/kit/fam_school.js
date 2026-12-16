// Schools, kindergartens, institutes and sports halls on the construction grid (grid.js).
//
// PIECES (prefix school_): the classroom window comes in two halves, school_win_l + school_win_r, that make one 2.1 m window over two
// cells (3.0 m rhythm, 0.9 m piers); school_win (one narrow window: stairs, corridor ends), school_door (main double door),
// school_exit (side door), school_gym_win (tall hall window). Attachments: school_portico (flat | ped | kg | col | slab, n cells wide,
// sign word), school_sign, school_stoop (steps + canopy at a side door), school_mural (glazed tile panel or terracotta ornament).
// STYLES: school_cream / school_yellow / school_white (painted plaster), school_tile (beige ceramic cladding), school_kinder
// (stripes under the eaves), school_classic (white pilasters), school_modern (concrete fins, ribbon windows).
// GENERATORS work from the footprint mask: a distance field finds the wings, the corridor runs along their middle, classrooms of
// four cells line the facades, a dog-leg stair hall per ~900 m², the main entrance on the street side (+z) behind a portico.
import { M, RNG, hex } from './geo.js';
import { pickGlass, glassTint } from './bld.js';
import { defMaterial } from './materials.js';
import { signIndex, signUV } from '../w/kitcanvas.js';
import { defProgram } from './furnish.js';
import { CELL, WT, STYLES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, stairCells } from './grid.js';

defMaterial('school_roof', { tex: 'corrugated_iron_02', tile: [2.4, 2.4], color: [5, 5, 5] });       // profiled sheet roofing, tinted red / green / grey
defMaterial('school_tile', { tex: 'marble_01', tile: [2.4, 2.4], color: [1.0, 0.95, 0.86] });       // beige ceramic cladding of the renovated schools

const WHITE = hex(0xf1f0ea), TRIM = [1.25, 1.24, 1.2], STONE = [0.42, 0.4, 0.38], TERRA = hex(0xa8503c), PIPE = [0.55, 0.56, 0.57];
const FLAG = [hex(0x0099b5), hex(0xce1126), hex(0xf4f4f0), hex(0xce1126), hex(0x1eb53a)];
const T = (h, k = 1.3) => hex(h).map((v) => v * k);
const ROOFS = { red: T(0x8c4a44, 1.0), green: T(0x3f8a5a, 1.0), grey: T(0x8b9096, 0.9), dark: T(0x5b5f64, 0.9), brown: T(0x7a5a48, 1.0) };

// ------------------------------------------------------------------------------------------------ styles
const CW = { pier: 0.45, sill: 0.85, h: 1.9 };          // classroom window: pier half-width at each end of the pair, sill, height (3.0 m storey)
const BASE = {
  family: 'school', int: 'plaster_white', intTint: [0.92, 1.0, 0.93], trim: 'plaster_white', trimTint: TRIM, frames: [WHITE], reveal: 0.2,
  plinth: 'concrete', plinthTint: STONE, plinthH: 0, floor: 'wood', floorTint: [0.85, 0.78, 0.7], glassLit: 0.04, grilles: 0,
  window: { w: 0.9, h: 1.7, sill: 0.9 }, cw: CW, doorTint: hex(0x6b4a32), accent: hex(0x1f3d73), band: true,
};
defStyle('school_cream', { ...BASE, ext: 'plaster', extTint: T(0xe8dcae) });
defStyle('school_yellow', { ...BASE, ext: 'plaster', extTint: T(0xe2cd8e) });
defStyle('school_white', { ...BASE, ext: 'plaster', extTint: T(0xeeebe2), plinthTint: hex(0x55585a) });
defStyle('school_tile', { ...BASE, ext: 'school_tile', extTint: [1, 1, 1], plinth: 'plaster_worn', plinthTint: hex(0x6b3a30), doorTint: WHITE, accent: hex(0x7a4a32), bandTint: T(0x8a5a40, 1.4) });
defStyle('school_kinder', { ...BASE, ext: 'plaster', extTint: T(0xf2ead2), cw: { pier: 0.25, sill: 0.8, h: 1.8 }, doorTint: WHITE, accent: hex(0x2f6b4a), stripes: true, plinthTint: [0.6, 0.66, 0.6] });
defStyle('school_kinder_b', { ...BASE, ext: 'plaster', extTint: T(0xe9dcb0), cw: { pier: 0.25, sill: 0.8, h: 1.8 }, doorTint: WHITE, accent: hex(0xb8382e), stripes: true });
defStyle('school_classic', { ...BASE, ext: 'plaster', extTint: T(0xece2b4), cw: { pier: 0.5, sill: 0.9, h: 2.0 }, pil: true, plinth: 'school_tile', plinthTint: [0.8, 0.76, 0.72], doorTint: hex(0x5a3a28), accent: hex(0x3a2a22) });
defStyle('school_modern', { ...BASE, ext: 'plaster', extTint: T(0xd9d7d2, 1.25), cw: { pier: 0.18, sill: 0.95, h: 1.85 }, fin: true, frames: [hex(0x8f9aa0)], trim: 'concrete', trimTint: [1.3, 1.28, 1.22], plinth: 'school_tile', plinthTint: [0.6, 0.58, 0.56], doorTint: hex(0x8f9aa0), accent: hex(0x3a2a22), band: false });

// ------------------------------------------------------------------------------------------------ glazing helpers
// Panes over a frame-coloured panel set back by the style's reveal. tL / tR = frame width at the left / right jamb (thin at a joint),
// nx columns, tr = transom height share (0 = none), ny = rows of a pane grid instead.
function panes(g, lod, c, u0, u1, y0, y1, o = {}) {
  const S = c.style, R = c.R; const gk = o.glass || pickGlass(R, S.glassLit), tint = glassTint(R);
  if (lod) { g.box(gk, u0, y0, WT / 2 + 0.004, u1, y1, WT / 2 + 0.005, { only: 'Z', color: tint, fit: true }); return; }
  const z = WT / 2 - (o.reveal ?? S.reveal), fc = o.fc || R.pick(S.frames), t = 0.065, tL = o.tL ?? t, tR = o.tR ?? t;
  g.box('frame', u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: fc });
  g.box('glass_in', u0, y0, z - 0.04, u1, y1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });               // seen from inside
  const nx = o.nx || 1, W = u1 - u0, H = y1 - y0, zp = z + 0.012;
  const ys = o.ny ? Array.from({ length: o.ny + 1 }, (_, i) => y0 + H * i / o.ny) : o.tr ? [y0, y0 + H * o.tr, y1] : [y0, y1];
  const uv = (p, q) => [(p - u0) / W * 1.4, (q - y0) / H * 1.6];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ys.length - 1; j++) {
    const a = u0 + W * i / nx + (i ? t / 2 : tL), b = u0 + W * (i + 1) / nx - (i < nx - 1 ? t / 2 : tR), p = ys[j] + (j ? t / 2 : t), q = ys[j + 1] - (j < ys.length - 2 ? t / 2 : t);
    g.quad(gk, [a, p, zp], [b, p, zp], [b, q, zp], [a, q, zp], { color: tint, uv: [uv(a, p), uv(b, p), uv(b, q), uv(a, q)] });
  }
}
// Door leaves in a recess: single or double, glazed upper halves, a top light, handles.
function door(g, lod, R, op, z, o) {
  const [u0, u1, y0, y1] = op; const col = o.col, zl = z - 0.05;
  if (o.leafH) {                                     // the world hangs swinging leaves up to leafH (doors.js): only the top light over them
    const yt = y0 + o.leafH + 0.02; if (y1 - yt < 0.03) return;
    if (lod) { g.box('frame', u0, yt, WT / 2 + 0.004, u1, y1, WT / 2 + 0.005, { only: 'Z', color: col.map((v) => v * 0.6) }); return; }
    g.box('frame', u0, yt, -0.04, u1, y1, 0.04, { only: 'Zzy', color: col });
    if (y1 - yt > 0.3) g.box('glass', u0 + 0.08, yt + 0.08, 0.04, u1 - 0.08, y1 - 0.08, 0.05, { only: 'Z', color: glassTint(R) });
    g.box('concrete', u0, y0 - 0.02, zl - 0.02, u1, y0 + 0.02, WT / 2 + 0.04, { only: 'YZ' });                // threshold
    return;
  }
  if (lod) { g.box('frame', u0, y0, WT / 2 + 0.004, u1, y1, WT / 2 + 0.005, { only: 'Z', color: col.map((v) => v * 0.6) }); return; }
  g.box('frame', u0, y0, zl - 0.02, u1, y1, zl, { only: 'Zz', color: col });
  const t = 0.09, yt = Math.min(y1 - 0.12, y0 + 2.15), zp = zl + 0.012, tint = glassTint(R);
  const pane = (a, b, c, d) => g.box('glass', a, b, zl, c, d, zp, { only: 'Z', color: tint });
  if (y1 - yt > 0.35) pane(u0 + t, yt + t, u1 - t, y1 - t);
  if (o.single) { pane(u0 + 0.16, y0 + 1.0, u1 - 0.16, yt - 0.16); g.box('steel', u1 - 0.2, y0 + 0.95, zl, u1 - 0.12, y0 + 1.02, zl + 0.06, { skip: 'z' }); }
  else {
    const um = (u0 + u1) / 2; pane(u0 + 0.16, y0 + 0.95, um - 0.14, yt - 0.14); pane(um + 0.14, y0 + 0.95, u1 - 0.16, yt - 0.14);
    g.box('metal_dark', um - 0.012, y0, zl, um + 0.012, yt, zl + 0.006, { only: 'Z' });
    for (const s of [-1, 1]) g.box('steel', um + s * 0.07 - 0.015, y0 + 0.95, zl, um + s * 0.07 + 0.015, y0 + 1.3, zl + 0.06, { skip: 'z' });
  }
  g.box('frame', u0, yt, zl, u1, yt + t, zl + 0.03, { only: 'Zy', color: col });
  g.box('concrete', u0, y0 - 0.02, zl - 0.02, u1, y0 + 0.02, WT / 2 + 0.04, { only: 'YZ' });                // threshold
}
function sign(g, word, u0, y0, w, z) { const [a, b, c, d] = signUV(signIndex(word)); g.quad('sign', [u0, y0, z], [u0 + w, y0, z], [u0 + w, y0 + w / 4, z], [u0, y0 + w / 4, z], { uv: [[a, b], [c, b], [c, d], [a, d]] }); }
function emblem(g, u, y, z, r) { g.push(M.mul(M.translate(u, y, z), M.rotX(Math.PI / 2))); g.cyl('frame', 0, 0, 0, 0.05, r, r, { seg: 12, caps: 't', color: hex(0x1f6f8f) }); g.cyl('gold', 0, 0, 0.05, 0.07, r * 0.62, r * 0.62, { seg: 8, caps: 't' }); g.pop(); }
function flagpole(g, lod, u, z, h) {
  g.box('concrete', u - 0.3, 0, z - 0.3, u + 0.3, 0.3, z + 0.3, { skip: 'y' }); g.cyl('metal_paint', u, z, 0.3, h, 0.055, 0.035, { seg: lod ? 4 : 6, color: [0.8, 0.8, 0.8] });
  const hs = [0.29, 0.02, 0.28, 0.02, 0.29]; let y = h - 0.1;
  for (let i = 0; i < 5; i++) { const y1 = y - hs[i] * 1.1; g.quad('cloth', [u + 0.05, y1, z], [u + 2.05, y1, z + 0.12], [u + 2.05, y, z + 0.12], [u + 0.05, y, z], { color: FLAG[i] }); y = y1; }
}
const winV = (c, w) => [w.sill, Math.min(c.h - 0.3, w.sill + w.h + Math.max(0, c.h - 3) * 0.6)];

// ------------------------------------------------------------------------------------------------ wall pieces
// Classroom window halves: L has its pier on the left and its opening running to the right edge, R the mirror. Side by side (L on
// the left as seen from outside) they make one window with a full-depth white impost in the middle; repeated L R L R they give the
// regular bays of a school facade. Styles with `pil` add a pilaster on the pier, with `fin` a concrete fin.
function halfWin(g, lod, c, right) {
  const S = c.style, w = S.cw || CW, [y0, y1] = winV(c, w), u0 = right ? 0 : w.pier, u1 = right ? CELL - w.pier : CELL;
  if (lod) { wallSlab(g, lod, c); panes(g, lod, c, u0, u1, y0, y1); return; }
  wallSlab(g, lod, c, [[u0, u1, y0, y1]]);
  panes(g, lod, c, u0, u1, y0, y1, { nx: 2, tr: c.h > 3.2 ? 0.74 : 0.7, tL: right ? 0.02 : 0.065, tR: right ? 0.065 : 0.02 });
  const fc = S.frames[0], xi = right ? 0 : CELL;
  g.box('frame', right ? 0 : CELL - 0.055, y0, -WT / 2, right ? 0.055 : CELL, y1, WT / 2 - 0.03, { only: right ? 'XZz' : 'xZz', color: fc });     // impost
  if (c.outside) {
    g.box(S.trim, right ? 0 : u0 - 0.07, y0 - 0.07, WT / 2 - 0.02, right ? u1 + 0.07 : CELL, y0, WT / 2 + 0.07, { only: 'ZY' + (right ? 'X' : 'x'), color: S.trimTint });   // sill
    pier(g, c, !right, xi);
  }
}
// decoration on the pier at the outer end of a half window (left = the pier is at x 0..)
function pier(g, c, left) {
  const S = c.style, a = left ? 0 : CELL - 0.28, b = left ? 0.28 : CELL, z = WT / 2;
  if (S.pil) g.box(S.trim, a, 0, z, b, c.h, z + 0.09, { only: 'Z' + (left ? 'X' : 'x'), color: S.trimTint });
  if (S.fin && !c.ground) { const f0 = left ? 0 : CELL - 0.07, f1 = left ? 0.07 : CELL; g.box('concrete', f0, 0, z, f1, c.h, z + 0.42, { only: 'Z' + (left ? 'X' : 'x'), color: [1.25, 1.22, 1.15] }); }
}
defPiece('school_win_l', { open: 'window', family: 'school' }, (g, lod, c) => halfWin(g, lod, c, false));
defPiece('school_win_r', { open: 'window', family: 'school' }, (g, lod, c) => halfWin(g, lod, c, true));
defPiece('school_win', { open: 'window', family: 'school' }, (g, lod, c) => {        // one narrow window (stairs, corridor ends, end walls)
  const S = c.style, w = S.cw || CW, [y0, y1] = winV(c, w), h = [0.32, CELL - 0.32, y0 + 0.1, y1];
  if (lod) { wallSlab(g, lod, c); panes(g, lod, c, ...h); return; }
  wallSlab(g, lod, c, [h]); panes(g, lod, c, ...h, { nx: 2, tr: 0.7 });
  if (c.outside) g.box(S.trim, h[0] - 0.07, h[2] - 0.07, WT / 2 - 0.02, h[1] + 0.07, h[2], WT / 2 + 0.07, { only: 'ZYxX', color: S.trimTint });
});
defPiece('school_gym_win', { open: 'window', family: 'school' }, (g, lod, c) => {    // tall window of a sports hall, high above the wall bars
  const y0 = Math.max(2.0, c.h * 0.36), y1 = c.h - 0.45, h = [0.18, CELL - 0.18, y0, y1];
  if (lod) { wallSlab(g, lod, c); panes(g, lod, c, ...h, { glass: 'glass' }); return; }
  wallSlab(g, lod, c, [h]); panes(g, lod, c, ...h, { nx: 2, ny: Math.max(2, Math.round((y1 - y0) / 0.8)), glass: c.R.chance(0.15) ? 'glass_curtain' : 'glass' });
  if (c.outside) g.box(c.style.trim, h[0] - 0.07, y0 - 0.07, WT / 2 - 0.02, h[1] + 0.07, y0, WT / 2 + 0.07, { only: 'ZYxX', color: c.style.trimTint });
});
// The leaves swing (doors.js looks, grid.js LEAF / meta.leafLook): glazed wooden double doors at the main entrance, a steel door at
// the side exits; the piece draws the opening, the top light over the leaves and the threshold.
const SCHOOL_LEAF = { look: 'house', h: 2.12, double: true }, EXIT_LEAF = { look: 'metal', h: 2.08 };
defPiece('school_door', { open: 'door', door: [0.1, 1.4], family: 'school', leafLook: SCHOOL_LEAF }, (g, lod, c) => {   // main entrance: double door with a top light
  const top = Math.min(c.h - 0.3, 2.75), op = [0.1, 1.4, 0, top];
  wallSlab(g, lod, c, lod && !c.noLeaf ? [] : [op]); door(g, lod, c.R, op, WT / 2 - 0.1, { col: c.style.doorTint, leafH: c.noLeaf ? SCHOOL_LEAF.h : 0 });
});
defPiece('school_exit', { open: 'door', door: [0.3, 1.2], family: 'school', leafLook: EXIT_LEAF }, (g, lod, c) => {   // side / yard exit
  const op = [0.3, 1.2, 0, Math.min(c.h - 0.4, 2.45)];
  wallSlab(g, lod, c, lod && !c.noLeaf ? [] : [op]); door(g, lod, c.R, op, WT / 2 - 0.1, { col: c.style.door2Tint || hex(0x8a8f92), single: true, leafH: c.noLeaf ? EXIT_LEAF.h : 0 });
  if (c.outside && !lod) g.box(c.style.trim, 0.2, op[3], WT / 2, 1.3, op[3] + 0.12, WT / 2 + 0.05, { skip: 'z', color: c.style.trimTint });
});

// ------------------------------------------------------------------------------------------------ attachments
// Main entrance porch over n cells, drawn from the frame's x = 0: steps down to the yard, columns or posts, a canopy, the sign.
// opt: { kind: 'flat' | 'ped' | 'kg' | 'col' | 'slab', n, word, roof (tint of a pitched porch roof) }
defPiece('school_portico', { type: 'att', lods: 2, family: 'school' }, (g, lod, c) => {
  const o = c.opt || {}, pl = Math.max(0.15, c.bp?.base ?? 0.15); g.push(M.translate(0, -pl, WT / 2)); portico(g, lod, c, o, pl); g.pop();
});
function portico(g, lod, c, o, pl) {
  const S = c.style, kind = o.kind || 'flat', n = o.n || 1, uc = n * CELL / 2, W = n * CELL + (o.wx ?? (kind === 'kg' ? 1.6 : 1.4)), u0 = uc - W / 2, u1 = uc + W / 2;
  const dp = o.dp || (kind === 'col' ? 3.6 : kind === 'slab' ? 4.0 : 3.0), ns = Math.max(1, Math.round(pl / 0.16)), hs = pl / ns, tr = 0.32, s3 = kind === 'col' ? 1 : 0, zc = dp - 0.4;
  const stone = S.plinth, stoneT = S.plinthTint, step = kind === 'col' || kind === 'slab' ? 'school_tile' : 'concrete', stepT = kind === 'col' || kind === 'slab' ? [0.75, 0.74, 0.74] : [1, 1, 1];
  for (let i = 0; i < ns; i++) g.box(step, u0 - s3 * i * tr, pl - (i + 1) * hs, 0, u1 + s3 * i * tr, pl - i * hs, dp + i * tr, { skip: 'yz', color: stepT });
  if (!s3) for (const s of [-1, 1]) g.box(stone, s < 0 ? u0 - 0.45 : u1, 0, 0, s < 0 ? u0 : u1 + 0.45, pl + 0.3, dp + (ns - 1) * tr + 0.2, { skip: 'yz', color: stoneT });
  if (!lod && ns > 2) for (const s of kind === 'col' || kind === 'slab' ? [-2, 2] : [0]) {                                 // handrails down the steps
    const ur = uc + s, za = dp + 0.1, zb = dp + (ns - 1) * tr + 0.15;
    g.bar('steel', [ur, pl + 0.9, za], [ur, hs + 0.9, zb], 0.025, 0.025, { seg: 4 }); g.bar('steel', [ur, pl, za], [ur, pl + 0.9, za], 0.025, 0.025, { seg: 4 }); g.bar('steel', [ur, hs, zb], [ur, hs + 0.9, zb], 0.025, 0.025, { seg: 4 });
  }
  // plaques beside the doors
  if (!lod) for (const s of [-1, 1]) { const up = uc + s * (n * CELL / 2 + 0.05); g.box('frame', up - 0.25, pl + 1.45, 0, up + 0.25, pl + 1.85, 0.025, { only: 'Z', color: hex(0x1f4f8f) }); g.box('gold', up - 0.18, pl + 1.52, 0.025, up + 0.18, pl + 1.57, 0.03, { only: 'Z' }); }
  const trim = S.trim, trimT = S.trimTint;
  const column = (cu, cz, cs, yt) => {
    g.box(trim, cu - cs / 2, pl, cz - cs / 2, cu + cs / 2, yt, cz + cs / 2, { skip: 'yY', color: trimT });
    if (!lod) { g.box(trim, cu - cs / 2 - 0.06, yt - 0.16, cz - cs / 2 - 0.06, cu + cs / 2 + 0.06, yt, cz + cs / 2 + 0.06, { skip: 'Y', color: trimT }); g.box(stone, cu - cs / 2 - 0.05, pl, cz - cs / 2 - 0.05, cu + cs / 2 + 0.05, pl + 0.25, cz + cs / 2 + 0.05, { skip: 'y', color: stoneT }); }
  };
  const spread = (k, cs) => Array.from({ length: k }, (_, i) => uc + (i / (k - 1) - 0.5) * (W - cs - 0.3));
  const lamp = (y) => { if (!lod) g.box('lamp_lens', uc - 0.35, y - 0.07, dp / 2 - 0.2, uc + 0.35, y, dp / 2 + 0.2, { skip: 'Y' }); };
  const word = o.word || 'MAKTAB', h1 = Math.min(c.h, 3.8);
  if (kind === 'flat') {
    // flat slab on square columns, the sign standing on its front edge, the state emblem on the wall above
    const yc = pl + h1 - 0.55; for (const cu of spread(o.ncol || (n > 2 ? 4 : 2), 0.4)) column(cu, zc, 0.4, yc);
    g.box('concrete', u0 - 0.35, yc, 0, u1 + 0.35, yc + 0.4, dp + 0.45, { skip: 'z', color: [1.35, 1.32, 1.26] });
    if (!lod) g.box('frame', u0 - 0.37, yc + 0.24, 0, u1 + 0.37, yc + 0.41, dp + 0.47, { only: 'ZxX', color: S.accent });
    const sw = Math.min(4.4, W - 1); g.box('frame', uc - sw / 2 - 0.08, yc + 0.4, dp + 0.18, uc + sw / 2 + 0.08, yc + 0.48 + sw / 4, dp + 0.3, { skip: 'y', color: S.accent });
    sign(g, word, uc - sw / 2, yc + 0.44, sw, dp + 0.305); lamp(yc);
    if (!lod && (o.emblem ?? (c.bp?.levels?.length ?? 2) > 1)) emblem(g, uc, pl + h1 + 1.5, 0.02, 0.42);       // on the wall above, only where it is blank (o.emblem from the generator)
    else if (!lod && u1 - u0 + 0.7 - sw >= 1.1) { const r = 0.36, ue = uc - sw / 2 - 0.16 - r;     // otherwise (a window above, or one storey): standing on the slab beside the sign (owner, 2026-12-03)
      g.box('frame', ue - 0.03, yc + 0.4, dp + 0.2, ue + 0.03, yc + 0.5, dp + 0.28, { color: [0.2, 0.2, 0.22] }); emblem(g, ue, yc + 0.5 + r, dp + 0.3, r); }
  } else if (kind === 'ped' || kind === 'kg') {
    // low gable porch with a pediment (the commonest school porch); coloured posts instead of columns at a kindergarten
    const kg = kind === 'kg', yc = pl + (kg ? 2.6 : 2.95), bh = 0.7, ye = yc + bh, hf = W / 2 + 0.45, rise = hf * 0.26, zf = dp + 0.12, rc = o.roof || ROOFS.red;
    if (kg) { const posts = [hex(0xd9b23a), hex(0xb8382e), hex(0x3f7a55), hex(0x2f5f93)]; spread(o.ncol || 4, 0.16).forEach((cu, i) => g.box('metal_paint', cu - 0.08, pl, zc - 0.08, cu + 0.08, yc, zc + 0.08, { skip: 'yY', color: posts[i % 4] })); }
    else for (const cu of spread(o.ncol || 4, 0.4)) column(cu, zc, 0.4, yc);
    g.box(trim, u0 - 0.1, yc, 0, u1 + 0.1, ye, zf, { skip: 'z', color: trimT });
    g.tri(trim, [uc - hf + 0.2, ye, zf], [uc + hf - 0.2, ye, zf], [uc, ye + rise - 0.05, zf], { color: trimT });
    const sl = Math.hypot(hf, rise);
    g.quad('school_roof', [uc - hf, ye, zf + 0.35], [uc, ye + rise, zf + 0.35], [uc, ye + rise, 0], [uc - hf, ye, 0], { color: rc, uv: [[0, 0], [0, sl], [zf, sl], [zf, 0]], double: true });
    g.quad('school_roof', [uc, ye + rise, zf + 0.35], [uc + hf, ye, zf + 0.35], [uc + hf, ye, 0], [uc, ye + rise, 0], { color: rc, uv: [[0, sl], [0, 0], [zf, 0], [zf, sl]], double: true });
    if (!lod) g.box('frame', uc - hf, ye - 0.06, 0, uc + hf, ye, zf + 0.35, { only: 'yZxX', color: WHITE });
    const sw = Math.min(kg ? 2.6 : 2.8, W - 1); sign(g, word, uc - sw / 2, yc + (bh - sw / 4) / 2, sw, zf + 0.005); lamp(yc);
    if (!lod && !kg) emblem(g, uc, ye + rise * 0.42, zf, Math.min(0.4, rise * 0.3));
  } else if (kind === 'col') {
    // two-storey order of square piers under a heavy entablature (1950s institutes)
    const yc = pl + c.h + Math.min(3, (o.h2 ?? 3)) - 0.5, bh = 1.3; for (const cu of spread(o.ncol || 6, 0.6)) column(cu, zc, 0.6, yc);
    g.box(trim, u0 - 0.1, yc, 0, u1 + 0.1, yc + bh, dp + 0.15, { skip: 'z', color: trimT });
    if (!lod) g.box(trim, u0 - 0.3, yc + bh, 0, u1 + 0.3, yc + bh + 0.2, dp + 0.35, { skip: 'z', color: trimT });
    const sw = Math.min(4.4, W - 2); sign(g, word, uc - sw / 2, yc + 0.1, sw, dp + 0.155); lamp(yc);
  } else {
    // 'slab': long flat canopy on two wall-like pylons (1970s institutes), the sign on its upstand
    const yc = pl + h1 - 0.45, cw = 0.5, cc = [1.3, 1.28, 1.22];
    for (const cu of [u0 + 0.6, u1 - 0.6]) g.box('concrete', cu - cw / 2, pl, 0.6, cu + cw / 2, yc, dp - 0.1, { skip: 'yY', color: [1.2, 1.18, 1.12] });
    g.box('concrete', u0 - 0.8, yc, 0, u1 + 0.8, yc + 0.35, dp + 0.9, { skip: 'z', color: cc });
    g.box('concrete', u0 - 0.8, yc + 0.35, dp + 0.6, u1 + 0.8, yc + 1.25, dp + 0.9, { skip: 'y', color: cc });
    const sw = Math.min(3.4, W); sign(g, word, uc - sw / 2, yc + 0.38, sw, dp + 0.905); lamp(yc);
  }
}
// Sign board on two brackets above a door (opt: { word, w, y }).
defPiece('school_sign', { type: 'att', lods: 2, family: 'school' }, (g, lod, c) => {
  const o = c.opt || {}, w = o.w || 2.4, y = o.y ?? Math.min(c.h - 0.2, 2.9), u0 = CELL / 2 - w / 2 + (o.du || 0), z = WT / 2 + 0.12;
  g.box('frame', u0 - 0.06, y - 0.06, WT / 2, u0 + w + 0.06, y + w / 4 + 0.06, z, { skip: 'z', color: c.style.accent });
  sign(g, o.word || 'MAKTAB', u0, y, w, z + 0.003);
});
// Steps and a small canopy in front of a side door (the ground floor stands on a plinth).
defPiece('school_stoop', { type: 'att', lods: 2, family: 'school' }, (g, lod, c) => {
  const pl = Math.max(0.15, c.bp?.base ?? 0.15), ns = Math.max(1, Math.round(pl / 0.17)), a = 0.05, b = CELL - 0.05, z = WT / 2;
  for (let i = 0; i < ns; i++) g.box('concrete', a, -(i + 1) * pl / ns, z, b, -i * pl / ns, z + 1.2 + i * 0.3, { skip: 'yz' });
  const yc = Math.min(c.h - 0.25, 2.75);
  g.box('concrete', a - 0.15, yc, z, b + 0.15, yc + 0.12, z + 1.35, { skip: 'z', color: [1.3, 1.28, 1.22] });
  if (!lod) for (const x of [a, b]) g.bar('metal_paint', [x, yc - 0.6, z + 0.02], [x, yc, z + 1.2], 0.025, 0.025, { seg: 4, color: [0.2, 0.2, 0.2] });
});
// End-wall decoration over several storeys (opt: { n cells, h metres, kind: 'maj' glazed tile panel | 'orn' terracotta diamonds }).
defPiece('school_mural', { type: 'att', lods: 2, family: 'school' }, (g, lod, c) => {
  const o = c.opt || {}, S = c.style, n = o.n || 2, h = o.h || c.h, z = WT / 2, x0 = 0.45, x1 = n * CELL - 0.45;
  if ((o.kind || 'maj') === 'maj') {
    const y0 = 1.4, y1 = h - 0.9; g.box(S.trim, x0 - 0.14, y0 - 0.14, z, x1 + 0.14, y1 + 0.14, z + 0.05, { skip: 'z', color: S.trimTint }); g.box('majolica', x0, y0, z + 0.05, x1, y1, z + 0.06, { only: 'Z' });
    return;
  }
  const y0 = 0.9, y1 = h - 0.9, k = Math.max(2, Math.round((y1 - y0) / 1.5)), dh = (y1 - y0) / k, strips = n >= 3 ? [CELL * 0.75, n * CELL - CELL * 0.75] : [n * CELL / 2];
  for (const xc of strips) {
    g.box(S.trim, xc - 0.75, y0 - 0.12, z, xc + 0.75, y1 + 0.12, z + 0.04, { skip: 'z', color: S.trimTint });
    for (let i = 0; i < k; i++) {
      const yc = y0 + (i + 0.5) * dh, zz = z + 0.05; g.quad('frame', [xc, yc - dh / 2, zz], [xc + 0.6, yc, zz], [xc, yc + dh / 2, zz], [xc - 0.6, yc, zz], { color: TERRA });
      if (!lod) g.quad('frame', [xc, yc - dh / 5, zz + 0.01], [xc + 0.24, yc, zz + 0.01], [xc, yc + dh / 5, zz + 0.01], [xc - 0.24, yc, zz + 0.01], { color: WHITE });
    }
  }
});

// ------------------------------------------------------------------------------------------------ plan analysis
// Edge frame placement (same as the assembler's): x along the edge, +z = outside.
function edgeM(i, j, axis, face, y) {
  const x = i * CELL, z = j * CELL;
  if (axis === 0) return face >= 0 ? M.translate(x, y, z) : M.mul(M.translate(x + CELL, y, z), M.rotY(Math.PI));
  return face >= 0 ? M.mul(M.translate(x, y, z + CELL), M.rotY(Math.PI / 2)) : M.mul(M.translate(x, y, z), M.rotY(-Math.PI / 2));
}
// direction (+1 / -1) in which the frame's x runs along the edge index t
const dirOf = (axis, face) => (axis === 0 ? (face > 0 ? 1 : -1) : (face > 0 ? -1 : 1));
const edgeOf = (axis, line, t, face) => (axis === 0 ? [t, line, 0, face] : [line, t, 1, face]);
const insideCell = (i, j, axis, face) => (axis === 0 ? [i, face > 0 ? j - 1 : j] : [face > 0 ? i - 1 : i, j]);

// Per cell: d = distance to the outside (8-neighbour), o = wing direction (0 along x, 1 along z), side = which facade is nearer
// (+1 / -1 on the short axis), corr = corridor (ridge of the distance field, at least 4 cells from both facades).
function analyse(nx, nz, mask) {
  const N = nx * nz, inn = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx] === 1;
  const d = new Int16Array(N), o = new Int8Array(N), side = new Int8Array(N), corr = new Uint8Array(N); const q = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!inn(i, j)) continue; let e = false;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!inn(i + a, j + b)) e = true;
    if (e) { d[i + j * nx] = 1; q.push(i + j * nx); }
  }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % nx, j = (k - i) / nx;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const ii = i + a, jj = j + b; if (inn(ii, jj) && !d[ii + jj * nx]) { d[ii + jj * nx] = d[k] + 1; q.push(ii + jj * nx); } }
  }
  const run = (i, j, di, dj) => { let n = 0; while (inn(i + di * (n + 1), j + dj * (n + 1))) n++; return n + 1; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!inn(i, j)) continue; const k = i + j * nx;
    const l = run(i, j, -1, 0), r = run(i, j, 1, 0), dn = run(i, j, 0, -1), up = run(i, j, 0, 1), dX = Math.min(l, r), dZ = Math.min(dn, up);
    o[k] = dZ < dX ? 0 : dX < dZ ? 1 : (l + r >= dn + up ? 0 : 1);
    side[k] = o[k] === 0 ? (up <= dn ? 1 : -1) : (r <= l ? 1 : -1);
  }
  const dv = (i, j) => (inn(i, j) ? d[i + j * nx] : 0);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!inn(i, j)) continue; const k = i + j * nx, v = d[k]; if (v < 4) continue;
    const [p, n] = o[k] === 0 ? [dv(i, j - 1), dv(i, j + 1)] : [dv(i - 1, j), dv(i + 1, j)];
    if (v >= p && v >= n && (p < v || n < v)) corr[k] = 1;
  }
  return { nx, nz, mask, inn, d, o, side, corr };
}
// Straight runs of outside wall: { axis, face, line, t0, t1 (exclusive), convex0, convex1 (ends at an outside corner), start (frame x = 0 edge) }.
function facadeRuns(A) {
  const { nx, nz, inn } = A, lv = { walls: [] }; perimeter(lv, nx, nz, A.mask, () => 'x');
  const groups = new Map();
  for (const [i, j, axis, face] of lv.walls) { const k = axis + ':' + face + ':' + (axis ? i : j); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(axis ? j : i); }
  const out = [];
  for (const [k, ts] of groups) {
    const [axis, face, line] = k.split(':').map(Number); ts.sort((a, b) => a - b);
    let s = 0;
    for (let n = 1; n <= ts.length; n++) {
      if (n < ts.length && ts[n] === ts[n - 1] + 1) continue;
      const t0 = ts[s], t1 = ts[n - 1] + 1; s = n;
      const inRow = axis === 0 ? (face > 0 ? line - 1 : line) : (face > 0 ? line - 1 : line);
      const cell = (t) => (axis === 0 ? inn(t, inRow) : inn(inRow, t));
      const r = { axis, face, line, t0, t1, convex0: !cell(t0 - 1), convex1: !cell(t1) };
      const dx = dirOf(axis, face); r.start = edgeOf(axis, line, dx > 0 ? t0 : t1 - 1, face); r.extL = dx > 0 ? r.convex0 : r.convex1; r.extR = dx > 0 ? r.convex1 : r.convex0;
      out.push(r);
    }
  }
  return out;
}
// Connected regions of equal key (4-neighbour). key(i, j) -> string | null (outside).
function regions(nx, nz, key) {
  const id = new Int32Array(nx * nz).fill(-1), list = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k0 = key(i, j); if (k0 == null || id[i + j * nx] >= 0) continue;
    const r = { id: list.length, key: k0, cells: [] }; list.push(r); const st = [[i, j]]; id[i + j * nx] = r.id;
    while (st.length) {
      const [a, b] = st.pop(); r.cells.push([a, b]);
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = a + da, q = b + db; if (p < 0 || q < 0 || p >= nx || q >= nz || id[p + q * nx] >= 0 || key(p, q) !== k0) continue; id[p + q * nx] = r.id; st.push([p, q]); }
    }
  }
  return { id, list };
}

// ------------------------------------------------------------------------------------------------ the school generator
// cfg: { style, levels, h(k), base, seg (room length in cells), entryN, porch: { kind, word, ... }, roof: { type, tint, ... }, word,
//        ac (share of windows with an air conditioner), mural (chance), gym (sports-hall mode), needStairs (null when no stair fits) }
function schoolBlueprint(s, cfg) {
  const { nx, nz, mask } = s, R = RNG((s.seed * 2654435761 ^ 0x51c0) >>> 0), A = analyse(nx, nz, mask), n = cfg.levels, idx = (i, j) => i + j * nx;
  const bp = newBlueprint(nx, nz, cfg.style, n); bp.seed = s.seed; bp.base = cfg.base;
  bp.levels.forEach((L, k) => { L.h = cfg.h(k); L.floor.set(mask); });
  const runs = facadeRuns(A), seg = cfg.seg || 4;
  // ---- main entrance: the street-side run (+z) that is long and far forward
  let er = null, eScore = -1e9;
  for (const r of runs) if (r.axis === 0 && r.face > 0 && r.t1 - r.t0 >= cfg.entryN + 2) { const sc = (r.t1 - r.t0) * 0.6 + r.line * 1.5; if (sc > eScore) { eScore = sc; er = r; } }
  if (!er) for (const r of runs) if (r.t1 - r.t0 >= cfg.entryN && (!er || r.t1 - r.t0 > er.t1 - er.t0)) er = r;
  // no run is long enough (stepped diagonal outlines, tiny buildings): a narrower entrance on the longest run, preferring the street side
  if (!er) { let best = -1; for (const r of runs) { const sc = (r.t1 - r.t0) * 4 + (r.axis === 0 && r.face > 0 ? 1 : 0); if (sc > best) { best = sc; er = r; } } }
  const en = er ? Math.min(cfg.entryN, er.t1 - er.t0) : 0;
  const entry = new Set(), lobby = new Set(); let eStart = null, eMid = [];
  if (er) {
    const mid = Math.round((er.t0 + er.t1 - en) / 2); let ts = mid - (mid & 1); if (ts < er.t0) ts = er.t0; if (ts + en > er.t1) ts = er.t1 - en;
    for (let t = ts; t < ts + en; t++) {
      entry.add(edgeOf(er.axis, er.line, t, er.face).slice(0, 3).join(','));
      let [ci, cj] = insideCell(...edgeOf(er.axis, er.line, t, er.face));
      const di = er.axis === 0 ? 0 : -er.face, dj = er.axis === 0 ? -er.face : 0;
      if (!cfg.gym) for (let st = 0; st < 12 && A.inn(ci, cj); st++, ci += di, cj += dj) { if (A.corr[idx(ci, cj)]) break; lobby.add(idx(ci, cj)); if (st >= 3 && !A.corr.some(Boolean)) break; }
    }
    const dx = dirOf(er.axis, er.face); eStart = edgeOf(er.axis, er.line, dx > 0 ? ts : ts + en - 1, er.face);
    eMid = (en % 2 ? [ts + (en - 1) / 2] : [ts + en / 2 - 1, ts + en / 2]).map((t) => edgeOf(er.axis, er.line, t, er.face).slice(0, 3).join(','));   // wall cells under the porch's centre line
  }
  // ---- rooms: cells off the corridor, cut into rooms of `seg` cells along the wing, per facade side
  const roomKey = (i, j) => { const k = idx(i, j); return A.o[k] + ':' + A.side[k] + ':' + Math.floor((A.o[k] ? j : i) / seg); };
  const hall = new Map();          // stair-hall cells -> own room key, when a hall is longer than a room (see below)
  const keyUp = (i, j) => (!A.inn(i, j) ? null : cfg.gym ? 'H' : A.corr[idx(i, j)] ? 'C' : hall.get(idx(i, j)) || roomKey(i, j));
  const keyGround = (i, j) => (!A.inn(i, j) ? null : lobby.has(idx(i, j)) ? 'C' : keyUp(i, j));
  // ---- stair halls: a B x 2 block inside a room, next to the corridor, far apart from each other. B = the longest flight + a landing
  // (4 cells for 3.0 m storeys, 6 when a 4.5 m storey needs a 5-cell flight)
  const stairs = []; const area = mask.reduce((a, v) => a + v, 0) * CELL * CELL;
  const flight = (k) => stairCells(bp.levels[k].h), B = n > 1 ? Math.max(...bp.levels.slice(0, -1).map((_, k) => flight(k))) + 1 : 4;
  // a hall longer than a room (B > seg) is looked for along the whole wing side and gets walls of its own
  const wide = B > seg, wingKey = (i, j) => (!A.inn(i, j) ? null : A.corr[idx(i, j)] ? 'C' : A.o[idx(i, j)] + ':' + A.side[idx(i, j)]);
  if (n > 1) {
    const reg = regions(nx, nz, wide ? wingKey : keyUp), cands = [];
    for (const r of reg.list) {
      if (r.key === 'C') continue; const [i0, j0] = r.cells[0], k0 = idx(i0, j0), o = A.o[k0], sd = A.side[k0], has = (i, j) => A.inn(i, j) && reg.id[idx(i, j)] === r.id && !lobby.has(idx(i, j));
      for (const [ci, cj] of r.cells) {
        const a = o ? cj : ci, row = o ? ci : cj; const cell = (al, rw) => (o ? [rw, al] : [al, rw]);
        let ok = true; for (let t = 0; t < B && ok; t++) for (const rw of [row, row + sd]) if (!has(...cell(a + t, rw))) ok = false;
        if (!ok) continue;
        const nb = cell(a + B - 1, row - sd), nb0 = cell(a, row - sd); const score = (A.inn(...nb) && (A.corr[idx(...nb)] ? 2 : 0)) + (A.inn(...nb0) && A.corr[idx(...nb0)] ? 1 : 0);
        cands.push({ o, sd, a, row, score, reg: r.id, cx: o ? row : a + B / 2, cz: o ? a + B / 2 : row });
      }
    }
    cands.sort((p, q) => q.score - p.score);
    const want = Math.max(1, Math.min(4, Math.round(area / 900)));
    while (stairs.length < want && cands.length) {
      let best = null, bd = -1;
      for (const c of cands) { if (stairs.some((s2) => s2.reg === c.reg)) continue; const dd = stairs.length ? Math.min(...stairs.map((s2) => Math.hypot(s2.cx - c.cx, s2.cz - c.cz))) : 0; const v = dd + c.score * 3; if (!stairs.length ? !best : v > bd) { best = c; bd = v; } }
      if (!best || (stairs.length && bd < 14)) break; stairs.push(best);
    }
    // small or odd plans where no room holds a hall: any B x 2 block off the lobby and the corridor, as a hall with its own walls,
    // the one beside the lobby or the corridor first
    if (!stairs.length && cfg.needStairs) {
      let best = null;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) for (const o of [0, 1]) for (const sd of [1, -1]) {
        const cell = (al, rw) => (o ? [rw, al] : [al, rw]), a = o ? j : i, row = o ? i : j; let ok = true, score = 0;
        for (let t = 0; t < B && ok; t++) for (const rw of [row, row + sd]) { const [ci, cj] = cell(a + t, rw); if (!A.inn(ci, cj) || lobby.has(idx(ci, cj)) || A.corr[idx(ci, cj)]) ok = false; }
        if (!ok) continue;
        for (const al of [a, a + B - 1]) { const [ci, cj] = cell(al, row - sd); if (A.inn(ci, cj) && (lobby.has(idx(ci, cj)) || A.corr[idx(ci, cj)])) score += 2; }
        for (let t = 0; t < B; t++) { const [ci, cj] = cell(a + t, row - sd); if (A.inn(ci, cj) && (lobby.has(idx(ci, cj)) || A.corr[idx(ci, cj)])) score++; }
        if (!best || score > best.score) best = { o, sd, a, row, score, own: true };
      }
      if (best) stairs.push(best);
    }
    for (const st of stairs) {
      const cell = (al, rw) => (st.o ? [rw, al] : [al, rw]);
      st.cells = new Set(); for (let t = 0; t < B; t++) for (const rw of [st.row, st.row + st.sd]) st.cells.add(idx(...cell(st.a + t, rw)));
      if (wide || st.own) for (const c of st.cells) hall.set(c, 'S' + stairs.indexOf(st));
      for (let k = 0; k < n - 1; k++) {
        const up = k % 2 === 0, rw = up ? st.row : st.row + st.sd, al = up ? st.a : st.a + B - 1, [si, sj] = cell(al, rw), len = flight(k);
        bp.levels[k].stairs.push([si, sj, st.o ? (up ? 1 : 3) : (up ? 0 : 2), len]);
        for (let d = 0; d < len; d++) bp.levels[k + 1].floor[idx(...cell(up ? st.a + d : st.a + B - 1 - d, rw))] = 0;
      }
    }
  }
  if (cfg.needStairs && n > 1 && !stairs.length) return null;          // no room for a stair hall: the caller tries fewer storeys
  const stairOf = (k) => stairs.find((st) => st.cells.has(k));
  // ---- per level: partitions with doors, facade pieces, attachments
  const pairable = (k, i, j, axis, face) => {
    const [ci, cj] = insideCell(i, j, axis, face); if (!A.inn(ci, cj)) return false; const c = idx(ci, cj);
    const end = (axis === 0 && A.o[c] === 1) || (axis === 1 && A.o[c] === 0);
    return !end && !A.corr[c] && !(k === 0 && lobby.has(c)) && !stairOf(c);
  };
  const muralRuns = new Map(); let exits = 0;
  for (let k = 0; k < n; k++) {
    const L = bp.levels[k], reg = regions(nx, nz, k === 0 ? keyGround : keyUp), rid = (i, j) => reg.id[idx(i, j)];
    // partitions between regions; one door per room into the corridor (or into a neighbour when it has none), then join what is left
    const pairs = new Map(); const addE = (a, b, e) => { const key = a < b ? a + ',' + b : b + ',' + a; if (!pairs.has(key)) pairs.set(key, { a: Math.min(a, b), b: Math.max(a, b), edges: [] }); pairs.get(key).edges.push(e); };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (!A.inn(i, j)) continue;
      if (A.inn(i + 1, j) && rid(i, j) !== rid(i + 1, j)) addE(rid(i, j), rid(i + 1, j), [i + 1, j, 1]);
      if (A.inn(i, j + 1) && rid(i, j) !== rid(i, j + 1)) addE(rid(i, j), rid(i, j + 1), [i, j + 1, 0]);
    }
    const isC = (r) => reg.list[r].key === 'C', doors = new Set(), par = reg.list.map((_, i) => i), find = (x) => (par[x] === x ? x : (par[x] = find(par[x])));
    const pickDoor = (p) => {
      const st = stairOf(idx(...reg.list[isC(p.a) ? p.b : p.a].cells[0]));
      if (st && (k > 0 || wide || st.own)) {  // stair hall: the door must open onto the landing of this level (the foot of the first flight below)
        const cell = (al, rw) => (st.o ? [rw, al] : [al, rw]), land = cell(k % 2 ? st.a + B - 1 : st.a, st.row);
        const e = p.edges.find(([i, j, ax]) => (ax === 0 ? i === land[0] && (j === land[1] || j === land[1] + 1) : j === land[1] && (i === land[0] || i === land[0] + 1)));
        if (e) return e;
      }
      const es = p.edges.slice().sort((x, y) => x[0] - y[0] || x[1] - y[1]); return es[Math.floor(es.length / 2)];
    };
    const plist = [...pairs.values()].sort((x, y) => y.edges.length - x.edges.length);
    for (const r of reg.list) {
      if (isC(r.id)) continue; const mine = plist.filter((p) => p.a === r.id || p.b === r.id); const toC = mine.filter((p) => isC(p.a) || isC(p.b));
      for (const p of toC.length ? [toC[0]] : mine.slice(0, 1)) { if (p.done) continue; p.done = true; doors.add(pickDoor(p).join(',')); par[find(p.a)] = find(p.b); }
    }
    for (const p of plist) if (find(p.a) !== find(p.b)) { doors.add(pickDoor(p).join(',')); par[find(p.a)] = find(p.b); }
    for (const p of plist) for (const e of p.edges) L.walls.push([e[0], e[1], e[2], 0, doors.has(e.join(',')) ? 'door' : 'wall']);
    // facade
    for (const r of runs) {
      const len = r.t1 - r.t0, ends = [];
      let exitT = null;
      if (k === 0 && exits < (cfg.maxExits ?? 3) && r !== er) {
        const cs = []; for (let t = r.t0; t < r.t1; t++) { const [ci, cj] = insideCell(...edgeOf(r.axis, r.line, t, r.face)); if (cfg.gym ? len >= 4 && r.face < 0 : A.corr[idx(ci, cj)]) cs.push(t); }
        if (cs.length) { exitT = cs[Math.floor(cs.length / 2)]; exits++; }
      }
      let blind = true;
      for (let t = r.t0; t < r.t1; t++) {
        const [i, j, axis, face] = edgeOf(r.axis, r.line, t, r.face), key = i + ',' + j + ',' + axis, [ci, cj] = insideCell(i, j, axis, face), c = idx(ci, cj);
        let piece;
        if (k === 0 && entry.has(key)) piece = 'school_door';
        else if (t === exitT) piece = 'school_exit';
        else if (cfg.gym) { const end = (axis === 0 && A.o[c] === 1) || (axis === 1 && A.o[c] === 0); piece = end || (t - r.t0) % 3 === 2 || t === r.t0 || t === r.t1 - 1 ? 'wall' : 'school_gym_win'; }
        else if (pairable(k, i, j, axis, face)) {
          const tp = t ^ 1; const [pi, pj, pa, pf] = edgeOf(r.axis, r.line, tp, r.face);
          if (tp >= r.t0 && tp < r.t1 && pairable(k, pi, pj, pa, pf) && !(k === 0 && (entry.has(pi + ',' + pj + ',' + pa) || tp === exitT))) piece = Math.sign(tp - t) === dirOf(axis, face) ? 'school_win_l' : 'school_win_r';
          else piece = 'school_win';
        } else {
          const end = (axis === 0 && A.o[c] === 1) || (axis === 1 && A.o[c] === 0);
          piece = A.corr[c] || stairOf(c) || (k === 0 && lobby.has(c)) ? 'school_win' : end ? 'wall' : 'school_win';
        }
        if (piece !== 'wall') blind = false;
        L.walls.push([i, j, axis, face, piece]);
        if (piece === 'school_exit') L.att.push([i, j, axis, face, 'school_stoop']);
        if ((piece === 'school_win_l' || piece === 'school_win') && !cfg.gym && R.chance(cfg.ac ?? 0.12)) L.att.push([i, j, axis, face, 'ac', { y: k === 0 ? 0 : -0.1 }]);
      }
      const mk = r.axis + ':' + r.face + ':' + r.line + ':' + r.t0; if (!muralRuns.has(mk)) muralRuns.set(mk, { r, blind: true }); if (!blind) muralRuns.get(mk).blind = false;
    }
  }
  // ---- portico, murals on blind end walls, sign over the gym door
  const H = bp.levels.reduce((a, L) => a + L.h, 0);
  // the emblem of a flat porch hangs on the wall above the entrance: only where that wall is blank on the floor above
  const blankAbove = n > 1 && eMid.every((key) => bp.levels[1].walls.some((w) => w[3] !== 0 && w.slice(0, 3).join(',') === key && w[4] === 'wall'));
  if (eStart) bp.levels[0].att.push([...eStart, 'school_portico', { ...cfg.porch, n: en, roof: cfg.roof.tint, emblem: blankAbove, ...(en < cfg.entryN ? { ncol: 2 } : {}) }]);
  for (const { r, blind } of muralRuns.values()) {
    const len = r.t1 - r.t0; if (!blind || len < 5 || !R.chance(cfg.mural ?? 0.6)) continue;
    const m = Math.min(len - 2, cfg.gym ? 4 : 3), t0 = r.t0 + Math.floor((len - m) / 2), dx = dirOf(r.axis, r.face);
    bp.levels[0].att.push([...edgeOf(r.axis, r.line, dx > 0 ? t0 : t0 + m - 1, r.face), 'school_mural', { n: m, h: H, kind: cfg.gym ? 'orn' : R.chance(0.55) ? 'maj' : 'orn' }]);
  }
  bp.roofMask = mask; bp.roof = cfg.roof;
  bp.draw = decorate(bp, A, runs, { eStart, entryN: en, flag: cfg.flag ?? true, flagH: cfg.flagH || 8.5, H });
  return bp;
}

// Plinth, belt courses at the floor lines, cornice under the eaves, kindergarten stripes, the flagpole by the entrance.
function decorate(bp, A, runs, o) {
  return (g, lod) => {
    const S = STYLES[bp.style], base = bp.base, ys = []; let y = base; for (const L of bp.levels) { ys.push(y); y += L.h; } const top = y;
    for (const [i0, j0, i1, j1] of rects(A.nx, A.nz, A.mask)) { const e = WT / 2 + 0.05; g.box(S.plinth, i0 * CELL - e, -0.3, j0 * CELL - e, i1 * CELL + e, base - 0.03, j1 * CELL + e, { skip: 'y', color: S.plinthTint }); }
    if (lod) { if (o.eStart && o.flag) { g.push(edgeM(...o.eStart, 0)); flagpole(g, 1, o.entryN * CELL + 2.6, 3.4, o.flagH); g.pop(); } return; }
    const bandT = S.bandTint || S.trimTint;
    for (const r of runs) {
      const n = r.t1 - r.t0, d = 0.1; g.push(edgeM(...r.start, 0));
      const x0 = r.extL ? -(WT / 2 + d + 0.02) : WT / 2, x1 = n * CELL + (r.extR ? WT / 2 + d + 0.02 : -WT / 2), z = WT / 2;
      const strip = (y0, y1, dd, mat, col, only = 'ZYy') => g.box(mat, x0 - (r.extL ? dd - d : 0), y0, z, x1 + (r.extR ? dd - d : 0), y1, z + dd, { only: only + (r.extL ? 'x' : '') + (r.extR ? 'X' : ''), color: col });
      if (S.band !== false) for (let k = 1; k < ys.length; k++) strip(ys[k] - 0.2, ys[k] - 0.04, 0.05, S.trim, bandT);
      strip(top - 0.3, top, 0.12, S.trim, S.trimTint);
      if (S.stripes) { strip(top - 0.62, top - 0.5, 0.02, 'frame', hex(0xb8382e), 'Z'); strip(top - 0.5, top - 0.42, 0.02, 'frame', WHITE, 'Z'); strip(top - 0.42, top - 0.3, 0.02, 'frame', hex(0x3f8a5a), 'Z'); strip(base + 0.05, base + 0.22, 0.02, 'frame', TERRA, 'Z'); }
      g.pop();
    }
    if (o.eStart && o.flag) { g.push(edgeM(...o.eStart, 0)); flagpole(g, lod, o.entryN * CELL + 2.6, 3.4, o.flagH); g.pop(); }
  };
}

// ------------------------------------------------------------------------------------------------ generators
defProgram('school_gym', [['locker', 'wall', 2, 6, 0.9], ['cabinet', 'wall', 1, 2, 0.5]]);          // sports hall: lockers and a cabinet, no desks
const area = (s) => s.mask.reduce((a, v) => a + v, 0) * CELL * CELL;
const fill = (s) => s.mask.reduce((a, v) => a + v, 0) / (s.nx * s.nz);
const roofOf = (R, cols, o = {}) => ({ type: 'hip', mat: 'school_roof', tint: ROOFS[R.pick(cols)], pitch: 0.3, overhang: 0.6, ...o });

defGenerator('school', {
  use: { struct: ['PUBLIC', 'BLOCK', 'HOUSE'], kinds: ['SCHOOL'], levels: [1, 4], area: [300, 12000], weight: 4 },
  gen(s) {
    const R = RNG((s.seed ^ 0x2e5c) >>> 0), n = Math.max(2, Math.min(4, s.levels || 3)), small = area(s) < 700 && n <= 2;
    const style = R.pick(['school_cream', 'school_cream', 'school_yellow', 'school_white', 'school_tile', 'school_tile']);
    return schoolBlueprint(s, { style, levels: n, h: () => 3.0, base: 0.75, seg: 4, entryN: 2, ac: 0.12, mural: 0.65,
      porch: { kind: R.chance(0.55) ? 'ped' : 'flat', word: small ? 'KUTUBXONA' : 'MAKTAB' }, roof: roofOf(R, ['red', 'red', 'green', 'grey', 'dark']) });
  },
});
defGenerator('school_kinder', {
  use: { struct: ['PUBLIC'], kinds: ['SCHOOL'], levels: [1, 2], area: [150, 2200], weight: 3 },
  gen(s) {
    const R = RNG((s.seed ^ 0x6b1d) >>> 0);
    return schoolBlueprint(s, { style: R.pick(['school_kinder', 'school_kinder_b']), levels: Math.max(1, Math.min(2, s.levels || 2)), h: () => 3.0, base: 0.45, seg: 5, entryN: 2, ac: 0.1, mural: 0.5, flagH: 6.5,
      porch: { kind: 'kg', word: 'BOG\'CHA' }, roof: roofOf(R, ['green', 'green', 'red']) });
  },
});
defGenerator('school_institute', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['SCHOOL'], levels: [3, 6], area: [700, 30000], weight: 2 },
  gen(s) {
    const R = RNG((s.seed ^ 0x9a17) >>> 0), classic = R.chance(0.6), n = Math.max(3, Math.min(5, s.levels || 4));
    return schoolBlueprint(s, { style: classic ? 'school_classic' : 'school_modern', levels: n, h: (k) => (classic && k === 0 ? 4.5 : 3.0), base: 1.05, seg: 4, entryN: 4, ac: 0.1, mural: classic ? 0.3 : 0.5, flagH: 10,
      porch: classic ? { kind: 'col', word: 'UNIVERSITET', ncol: 6, h2: 3.0 } : { kind: 'slab', word: 'UNIVERSITET' },
      roof: classic ? roofOf(R, ['dark', 'grey', 'green'], { pitch: 0.28 }) : { type: 'flat', parapet: true } });
  },
});
defGenerator('school_gym', {
  use: { struct: ['PUBLIC'], kinds: ['SCHOOL'], levels: [1, 1], area: [250, 2500], weight: 3 },
  gen(s) {
    if (fill(s) < 0.7 || Math.min(s.nx, s.nz) * CELL < 11) return null;
    const R = RNG((s.seed ^ 0x3711) >>> 0);
    const bp = schoolBlueprint(s, { style: R.pick(['school_cream', 'school_white', 'school_tile']), levels: 1, h: () => 6.0, base: 0.3, gym: true, entryN: 2, mural: 0.8, maxExits: 2, flag: false,
      porch: { kind: 'flat', word: 'SPORT', ncol: 2 }, roof: roofOf(R, ['green', 'red', 'grey'], { pitch: 0.22 }) });
    // the hall is a sports hall, not a classroom: lockers and a cabinet along the walls, the floor left clear
    bp.roomTypes = (k, rm, info) => { const t = []; for (const r of info) t[r.ri] = r.stair ? null : r.n >= 12 ? 'school_gym' : r.n <= 3 ? 'bath' : 'storage'; return t; };
    return bp;
  },
});

// Schools outside the ranges above (owner 2026-12-02: a building mapped as a school is built as a school, shops or canteens in it
// stay small). Until then they got the plain generic box (about 700, mostly under 150 m2: guard lodges, annexes, small kindergartens)
// or an apartment block (BLOCK footprints of 7+ storeys or under 300 m2). The ranges below only take buildings no other school
// generator takes, so the schools that were already built as schools keep their generator.
const SCHOOL_STRUCTS = ['PUBLIC', 'BLOCK', 'HOUSE'];
// Small school buildings: an annex with one or two classrooms, a school library, a small kindergarten or learning centre, a gate
// lodge. One-cell entrance with a small porch on the tiniest; as many storeys as the map says (up to 6) when a stair hall fits,
// fewer on strips too narrow for one.
defGenerator('school_small', {
  use: { kinds: ['SCHOOL'], weight: 3, any: [
    { struct: ['PUBLIC'], area: [0, 149], levels: [1, 6] },
    { struct: ['PUBLIC'], area: [150, 299], levels: [3, 6] },
    { struct: ['BLOCK', 'HOUSE'], area: [0, 299], levels: [1, 6] }] },
  gen(s) {
    const R = RNG((s.seed ^ 0x45a1) >>> 0), a = area(s), lv = Math.max(1, Math.min(6, s.levels || 1)), tiny = a < 60;
    const kg = lv <= 2 && a >= 40 && R.chance(0.35), lib = !kg && R.chance(0.3);
    const style = kg ? R.pick(['school_kinder', 'school_kinder_b']) : R.pick(['school_cream', 'school_yellow', 'school_white', 'school_tile', 'school_tile']);
    const porch = kg ? { kind: 'kg', word: 'BOG\'CHA', ncol: 2 } : { kind: R.chance(0.6) ? 'ped' : 'flat', word: lib ? 'KUTUBXONA' : 'MAKTAB', ncol: 2 };
    const roof = kg ? roofOf(R, ['green', 'green', 'red']) : roofOf(R, ['red', 'red', 'green', 'grey', 'dark']);
    for (let n = lv; n >= 1; n--) {
      const bp = schoolBlueprint(s, { style, levels: n, h: () => 3.0, base: tiny ? 0.3 : 0.45, seg: 4, entryN: tiny ? 1 : 2, ac: 0.12, mural: 0.4, maxExits: 1,
        flag: a >= 100, flagH: 6.5, needStairs: true, porch, roof });
      if (bp) return bp;
    }
    return null;
  },
});
// Tall school buildings: faculty and institute towers of 7+ storeys, and 5-6 storey schools on footprints under 700 m2 (private
// schools, lyceums). The institute's looks; classic ones only up to 9 storeys.
defGenerator('school_tall', {
  use: { struct: SCHOOL_STRUCTS, kinds: ['SCHOOL'], weight: 2, any: [{ levels: [7, 70] }, { area: [300, 699], levels: [5, 6] }] },
  gen(s) {
    const R = RNG((s.seed ^ 0x7c3b) >>> 0), n = Math.max(5, Math.min(25, s.levels || 9)), classic = n <= 9 && R.chance(0.4), uni = n >= 7 || area(s) >= 700;
    const word = uni ? 'UNIVERSITET' : 'MAKTAB';
    return schoolBlueprint(s, { style: classic ? 'school_classic' : 'school_modern', levels: n, h: (k) => (classic && k === 0 ? 4.5 : 3.0), base: 1.05, seg: 4, entryN: uni ? 4 : 2, ac: 0.08, mural: 0.3, flagH: 10, needStairs: true,
      porch: classic ? { kind: 'col', word, ncol: uni ? 6 : 4, h2: 3.0 } : { kind: 'slab', word },
      roof: classic ? roofOf(R, ['dark', 'grey', 'green'], { pitch: 0.28 }) : { type: 'flat', parapet: true } });
  },
});
