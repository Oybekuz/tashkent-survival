// Tall housing of Tashkent on the construction grid (design/research/typologies/NOTES.md par. 1.6-1.7, design/research/newbuild/NOTES.md):
//   tower      Soviet 12-16 storey point and slab towers, 1975-90 (family D): white monolith with quarter-round corner balconies,
//              terracotta spandrels and a lattice stack ('round'), or cream frame-panel with vertical fins and glazed loggias ('fin');
//              raised ground floor, steel double door under a deep canopy, technical attic band, lift machine room, antennas
//   newbuild   2005-2026 monolithic-frame blocks of 9-30 storeys (family E): striped cladding, facing brick, stone base, or
//              ventilated porcelain panels; projecting / French / glazed balconies; commercial ground floor with a fascia band
//   highrise   the towers of the new districts (Tashkent City type, 20-50 storeys): curtain-wall glazing between stone piers,
//              glass-rail balconies, double-height stone base, lit crown
// Every level is a real floor plan: switchback stair core(s) with lifts (shaft + doors, the cars do not move), a corridor ring round
// each core, flats seeded along the corridor and split into rooms (furnished by furnish.js), a lobby on the ground floor with
// mailboxes, and a roof level reached by the stair (machine room / stair hut, parapet or attic band).
//
// PIECES (player pieces unless noted)
//   walls: nb_win, nb_win_tall, nb_french, nb_balcdoor, nb_loggia, nb_shop, nb_shop_door, nb_door, nb_parapet, nb_mail,
//          tower_door, tower_attic, hr_glass, hr_pier, hr_door; nb_lift, nb_hut, nb_hut_door (player: false)
//   att:   nb_balcony, nb_porch, nb_fascia, nb_ac, tower_balcony, tower_round, tower_fin, tower_band, tower_lattice,
//          tower_entrance, hr_canopy
// STYLES: nb_white, nb_cream, nb_acc_grey, nb_acc_terra, nb_acc_teal, nb_acc_yellow, nb_brick_beige, nb_brick_brown, nb_light,
//         nb_stone, nb_vent_sand, nb_vent_grey, nb_vent_dark, tower_white, tower_grey, tower_cream, tower_sand, hr_glass_blue,
//         hr_glass_grey, hr_stone, hr_stone_warm
// GENERATORS: tower (11-18), newbuild (9-30), highrise (20-50), nbshow (review only)
import { M, RNG, hex } from './geo.js';
import { grade, WALL, ACCENT } from './palette.js';
import { defMaterial } from './materials.js';
import { pickGlass, glassTint, FRAME_COLS, CLOTH, DOOR_COLS, AC_COLS } from './bld.js';
import { signUV, signIndex } from '../w/kitcanvas.js';
import { CELL, WT, SLAB, HOLES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, stairCells, STYLES } from './grid.js';

// ------------------------------------------------------------------------------------------------ materials and colours
defMaterial('newbuild_clad', { tex: 'painted_plaster_wall', tile: 3.4, color: [1.53, 1.70, 1.77] });   // smooth render / cladding (averages 0.62)
defMaterial('newbuild_brick', { tex: 'yellow_brick', tile: 1.9, color: [1.0, 1.3, 1.8] });             // facing brick
defMaterial('newbuild_stone', { tex: 'marble_01', tile: 2.4, color: [1.2, 1.5, 2.3] });                // stone-look slabs
defMaterial('newbuild_panel', { tex: 'concrete_panels', tile: [3.0, 3.0], color: [2.0, 2.05, 2.15] }); // ventilated facade panels
defMaterial('tower_wall', { tex: 'white_plaster_02', tile: 3.1, color: [2.3, 2.55, 3.16] });           // weathered painted concrete
const mk = (avg, k0 = WALL) => (h, k = 1, gk = k0) => hex(grade(h, gk)).map((v, i) => Math.min(2, v * k / avg[i]));
const CLAD = mk([0.62, 0.62, 0.62]), CLADA = mk([0.62, 0.62, 0.62], ACCENT), BRICK = mk([0.376, 0.326, 0.266]), STONE = mk([0.53, 0.50, 0.44]);
const PLA = mk([0.406, 0.365, 0.35]), CONC = mk([0.266, 0.231, 0.151]), PRECAST = mk([0.309, 0.241, 0.175]), WORN = mk([0.169, 0.136, 0.088]);
const grey = (v) => [v, v, v];
const TERRA = PLA(0xa8503c, 1, ACCENT), TCON = CONC(0xc9c5ba), PLINTH = WORN(0x6b3a30, 1.3), BANDC = PRECAST(0xb88a5c, 1, ACCENT);
const FELT = [0.62, 0.61, 0.58], DARK = grey(0.12), PLANK = hex(0xa89878);
const ZF = WT / 2;
// accent material and tint of a style (other families' styles may use the field names for other things)
const accOf = (S) => (typeof S.accent === 'string' && Array.isArray(S.accentTint) ? [S.accent, S.accentTint] : [S.ext, S.extTint]);
const SHOP_SIGNS = ['NON', 'DORIXONA', 'OZIQ-OVQAT', 'SARTAROSH', 'KAFE', 'TELEFON', 'KIYIM', 'POYABZAL', 'GULLAR', 'KITOBLAR',
  'SUPERMARKET', '24 SOAT', 'BANK', 'OSHXONA', 'MUZQAYMOQ', 'XO\'JALIK MOLLARI', 'TIKUVCHILIK'].map(signIndex).filter((i) => i >= 0);
const FASCIA = [0x2b2d30, 0x2b2d30, 0x2b2d30, 0x7a1f1f, 0x1f4f8f, 0x2f6b4a, 0xc9541e].map((h) => hex(grade(h, ACCENT)));

// ------------------------------------------------------------------------------------------------ styles
const NB_BASE = {
  family: 'newbuild', int: 'plaster_white', plinth: 'newbuild_stone', plinthTint: STONE(0x8f897d), plinthH: 0.45, trim: 'concrete', trimTint: CONC(0xd8d6d0),
  frames: [0x34373b, 0x3a3d42, 0x2f3134].map(hex), reveal: 0.16, window: { w: 1.25, h: 1.6, sill: 0.85 }, floor: 'wood', glassLit: 0.08, grilles: 0,
  rail: 'bars', railTint: grey(0.03), accent: 'newbuild_clad', accentTint: CLADA(0x55585c), sill: false, glazeP: 0.2, rawP: 0.08, acP: 0.55,
};
const nb = (name, ext, h, extra = {}) => defStyle(name, { ...NB_BASE, ext, extTint: ext === 'newbuild_brick' ? BRICK(h) : ext === 'newbuild_stone' ? STONE(h) : CLAD(h, 1, extra.k ?? WALL), ...extra });
nb('nb_white', 'newbuild_clad', 0xece9e2);
nb('nb_cream', 'newbuild_clad', 0xe6dcc8);
nb('nb_acc_grey', 'newbuild_clad', 0x4a4d52, { k: ACCENT });
nb('nb_acc_terra', 'newbuild_clad', 0xa5533d, { k: ACCENT });
nb('nb_acc_teal', 'newbuild_clad', 0x3f7f86, { k: ACCENT });
nb('nb_acc_yellow', 'newbuild_clad', 0xc9a85a, { k: WALL });
const BRICKX = { frames: [0xe9e6da, 0xf3f2ec].map(hex), sill: true, railTint: grey(0.22), accent: 'newbuild_clad', accentTint: CLAD(0xd9d4c8) };
nb('nb_brick_beige', 'newbuild_brick', 0xb89a7a, BRICKX);
nb('nb_brick_brown', 'newbuild_brick', 0xa5754f, BRICKX);
nb('nb_light', 'newbuild_clad', 0xd8d6d4, { frames: [hex(0x4a3a2e)], rail: 'glass', sill: true, accent: 'newbuild_clad', accentTint: CLAD(0xb9b4ac) });
nb('nb_stone', 'newbuild_stone', 0xc2b3a3, { frames: [hex(0x4a3a2e)], rail: 'glass', sill: true });
const VENT = { frames: [0x2f3134, 0x3a3d42].map(hex), rail: 'glass', reveal: 0.2, window: { w: 1.3, h: 1.75, sill: 0.7 }, glazeP: 0.55, rawP: 0.03, acP: 0.3 };
defStyle('nb_vent_sand', { ...NB_BASE, ...VENT, ext: 'newbuild_panel', extTint: CLAD(0xd9cdb8), accentTint: CLADA(0x6b5e50) });
defStyle('nb_vent_grey', { ...NB_BASE, ...VENT, ext: 'newbuild_panel', extTint: CLAD(0xd2d3d0), accentTint: CLADA(0x4d5257) });
defStyle('nb_vent_dark', { ...NB_BASE, ...VENT, ext: 'newbuild_panel', extTint: CLADA(0x5b5f63), accentTint: CLADA(0x3a3d40) });
const TW_BASE = {
  family: 'newbuild', int: 'plaster_white', plinth: 'plaster_worn', plinthTint: PLINTH, plinthH: 0.3, trim: 'concrete', trimTint: TCON, frames: FRAME_COLS,
  reveal: 0.2, window: { w: 1.2, h: 1.5, sill: 0.9 }, floor: 'wood', glassLit: 0.08, grilles: 0.8, rail: 'bars', railTint: grey(0.25), sill: true,
  glazeP: 0.72, rawP: 0, acP: 0.6,
};
const TWC = mk([0.62, 0.62, 0.62]);
defStyle('tower_white', { ...TW_BASE, ext: 'tower_wall', extTint: TWC(0xf0eeea), accent: 'plaster', accentTint: TERRA });
defStyle('tower_grey', { ...TW_BASE, ext: 'tower_wall', extTint: TWC(0xe0e0dc), accent: 'plaster', accentTint: TERRA });
defStyle('tower_cream', { ...TW_BASE, ext: 'tower_wall', extTint: TWC(0xdbc7a6), accent: 'concrete_precast', accentTint: BANDC, glazeP: 0.85 });
defStyle('tower_sand', { ...TW_BASE, ext: 'tower_wall', extTint: TWC(0xcdb98e), accent: 'concrete_precast', accentTint: BANDC, glazeP: 0.85 });
const HR = { ...NB_BASE, frames: [0x2f3134, 0x41464b].map(hex), rail: 'glass', glazeP: 0.1, rawP: 0, acP: 0.1, reveal: 0.06, plinthH: 0.6, window: { w: 1.3, h: 2.2, sill: 0.4 } };
defStyle('hr_glass_blue', { ...HR, ext: 'metal_paint', extTint: hex(grade(0x3d4954, ACCENT)), glassTint: [1.25, 1.5, 1.75], accent: 'newbuild_stone', accentTint: STONE(0xddd3c3) });
defStyle('hr_glass_grey', { ...HR, ext: 'metal_paint', extTint: hex(grade(0x4a4c4f, ACCENT)), glassTint: [1.35, 1.45, 1.5], accent: 'newbuild_stone', accentTint: STONE(0xcfc6b6) });
defStyle('hr_stone', { ...HR, ext: 'newbuild_stone', extTint: STONE(0xddd3c3), accent: 'newbuild_stone', accentTint: STONE(0xb9ab98), glazeP: 0.15 });
defStyle('hr_stone_warm', { ...HR, ext: 'newbuild_stone', extTint: STONE(0xd8c4a8), accent: 'newbuild_stone', accentTint: STONE(0xa8977f), glazeP: 0.15 });

// ------------------------------------------------------------------------------------------------ drawing helpers (edge frame)
// Lean window in a hole: glass at the reveal depth with a back face, frame bars drawing only their visible faces, mullions, transoms.
function leanWin(g, lod, c, u0, u1, v0, v1, o = {}) {
  const S = c.style, R = c.R, z = ZF - (o.rev ?? S.reveal), gk = o.glass || pickGlass(R, o.lit ?? S.glassLit);
  const gt = S.glassTint && gk === 'glass' ? S.glassTint : glassTint(R);
  if (lod) { g.box(gk, u0, v0, ZF - 0.014, u1, v1, ZF - 0.012, { only: 'Z', color: gt, fit: true }); return; }
  g.box(gk, u0, v0, z - 0.02, u1, v1, z, { only: 'Z', color: gt, fit: true });
  g.box('glass_in', u0, v0, z - 0.04, u1, v1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  const fc = o.fc || R.pick(S.frames), t = o.t ?? 0.06, F = (a, b, cc, d, only) => g.box('frame', a, b, z, cc, d, z + 0.05, { only, color: fc });
  F(u0, v0, u0 + t, v1, 'ZX'); F(u1 - t, v0, u1, v1, 'Zx'); F(u0 + t, v0, u1 - t, v0 + t, 'ZY'); F(u0 + t, v1 - t, u1 - t, v1, 'Zy');
  for (const s of o.mull ?? [R.pick([0.5, 0.36, 0.64])]) { const u = u0 + (u1 - u0) * s; F(u - t / 2, v0 + t, u + t / 2, v1 - t, 'ZxX'); }
  for (const s of o.trans ?? []) { const v = v0 + (v1 - v0) * s; F(u0 + t, v - t / 2, u1 - t, v + t / 2, 'ZyY'); }
  if (o.sill && c.outside) g.box('concrete', u0 - 0.05, v0 - 0.05, ZF - 0.02, u1 + 0.05, v0, ZF + 0.06, { only: 'ZYxX', color: S.trimTint });
}
// Resident glazing of n panes (balcony and loggia fronts): random glass or boarding per pane, flat posts and rails.
function glazeStrip(g, R, lod, u0, u1, y0, y1, z, n, fc, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = u0 + (u1 - u0) * i / n, b = u0 + (u1 - u0) * (i + 1) / n, r = R(), mat = r < (o.board ?? 0.04) ? 'planks' : pickGlass(R), col = mat === 'planks' ? PLANK : glassTint(R);
    if (!lod) g.box(mat, a, y0, z - 0.02, b, y1, z, { only: 'Z', color: col, fit: true }); else if (i === 0) g.box(mat === 'planks' ? 'glass' : mat, u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: col, fit: true });   // far: one pane
  }
  if (lod) return;
  const t = o.t ?? 0.06, f = (a, b, cc, d) => g.box('frame', a, b, z, cc, d, z + 0.035, { only: 'Z', color: fc });
  f(u0, y0, u1, y0 + t); f(u0, y1 - t, u1, y1); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - t) * i / n; f(u, y0 + t, u + t, y1 - t); }
  if (o.transom) { const yt = y0 + (y1 - y0) * o.transom; f(u0 + t, yt - t / 2, u1 - t, yt + t / 2); }
}
function acBox(g, R, u, y, z) {            // outdoor unit on a steel shelf, 14 triangles
  g.box('ac_unit', u, y, z + 0.07, u + 0.8, y + 0.55, z + 0.37, { fit: true, skip: 'z', color: R.pick(AC_COLS) });
  g.box('metal_dark', u - 0.03, y - 0.035, z, u + 0.83, y, z + 0.4, { only: 'Zy' });
}
function grilleBars(g, u0, u1, y0, y1, z, col) {
  const b = (a, e, d, h) => g.box('metal_paint', a, e, z, d, h, z + 0.015, { only: 'Z', color: col });
  b(u0, y0, u1, y0 + 0.03); b(u0, y1 - 0.03, u1, y1); b(u0, (y0 + y1) / 2 - 0.012, u1, (y0 + y1) / 2 + 0.012);
  const n = Math.max(3, Math.round((u1 - u0) / 0.17)); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - 0.022) * i / n; b(u, y0 + 0.03, u + 0.022, y1 - 0.03); }
}
function railFlat(g, u0, u1, y0, z, col, h = 1.1) {      // French-balcony railing standing just proud of the wall
  for (const y of [y0 + 0.08, y0 + h]) g.box('metal_paint', u0, y - 0.04, z, u1, y, z + 0.04, { only: 'ZyY', color: col });
  const n = Math.round((u1 - u0) / 0.13); for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0 - 0.022) * i / n; g.box('metal_paint', u, y0 + 0.08, z + 0.008, u + 0.022, y0 + h - 0.04, z + 0.03, { only: 'Z', color: col }); }
}
function laundry(g, R, u0, u1, y, z) {
  g.box('rubber', u0, y, z - 0.006, u1, y + 0.012, z + 0.006, { only: 'Zy' });
  let u = u0 + 0.1; while (u < u1 - 0.5) { const w = R.range(0.3, 0.55), h = R.range(0.4, 0.85); if (R.chance(0.75)) g.quad('cloth', [u, y - h, z], [u + w, y - h, z], [u + w, y, z], [u, y, z], { color: R.pick(CLOTH), double: true }); u += w + R.range(0.05, 0.25); }
}
const winHole = (c, o = {}) => {
  const w = o.narrow ? 0.8 : c.style.window.w, tall = c.h > 3.6, sill = tall ? 1.4 : o.narrow ? 1.2 : c.style.window.sill;
  return [CELL / 2 - w / 2, CELL / 2 + w / 2, sill, tall ? c.h - 0.95 : Math.min(c.h - 0.35, sill + c.style.window.h)];
};

// ------------------------------------------------------------------------------------------------ wall pieces
const FAM = { family: 'newbuild' };
defPiece('nb_win', { ...FAM, open: 'window' }, (g, lod, c) => {
  const o = c.opt || {}, h = winHole(c, o); wallSlab(g, lod, c, [h]);
  leanWin(g, lod, c, ...h, { sill: c.style.sill && !o.nosill, mull: o.narrow ? [] : undefined });
  if (!lod && c.outside && c.ground && c.R.chance(c.style.grilles ?? 0)) grilleBars(g, h[0], h[1], h[2], h[3], ZF + 0.02, grey(c.R.chance(0.5) ? 0.8 : 0.04));
});
defPiece('nb_win_tall', { ...FAM, open: 'window' }, (g, lod, c) => {       // floor-to-ceiling window (second cell beside a balcony door)
  const h = [0.2, 1.3, 0.05, Math.min(2.4, c.h - 0.3)]; wallSlab(g, lod, c, [h]); leanWin(g, lod, c, ...h, { mull: [0.5], trans: [0.8] });
  if (!lod && c.outside && (c.opt?.rail ?? true)) railFlat(g, 0.16, 1.34, 0.05, ZF + 0.02, c.style.railTint, 0.95);
});
defPiece('nb_french', { ...FAM, open: 'window' }, (g, lod, c) => {          // French balcony: full-height doors behind a bar railing
  const h = [0.2, 1.3, 0.05, Math.min(2.35, c.h - 0.3)]; wallSlab(g, lod, c, [h]); leanWin(g, lod, c, ...h, { mull: [0.5], trans: [0.78] });
  if (lod) { g.box('metal_paint', 0.16, 1.07, ZF + 0.02, 1.34, 1.15, ZF + 0.03, { only: 'Z', color: c.style.railTint }); return; }
  railFlat(g, 0.16, 1.34, 0.05, ZF + 0.02, c.style.railTint);
});
// Balcony door (glazed leaf 0.15-1.35). Counts as a window for walking: the balcony slab in front is an attachment, not a floor.
defPiece('nb_balcdoor', { ...FAM, open: 'window' }, (g, lod, c) => {
  const h = [0.15, 1.35, 0.02, Math.min(2.35, c.h - 0.3)]; wallSlab(g, lod, c, [h]);
  if (c.opt?.void) { g.box('concrete', h[0], h[2], lod ? ZF - 0.014 : -0.3, h[1], h[3], lod ? ZF - 0.012 : -0.29, { only: 'Z', color: grey(0.16) }); HOLES.length = 0; HOLES.push(h); return; }
  leanWin(g, lod, c, ...h, { mull: [0.5], trans: [0.75] });
});
// Loggia: an opening the full cell wide (joined to its neighbour with opt.jl / opt.jr), solid parapet in the accent colour,
// resident glazing above it (opt.state 'glazed'), or open with a dark recess 1.1 m deep.
defPiece('nb_loggia', { ...FAM, open: 'window' }, (g, lod, c) => {
  const o = c.opt || {}, S = c.style, R = c.R, top = c.h - 0.3, x0 = o.jl ? 0 : 0.14, x1 = o.jr ? CELL : CELL - 0.14;
  wallSlab(g, lod, c, [], { y0: top, x0: 0, x1: CELL });
  if (!o.jl) wallSlab(g, lod, c, [], { x0: 0, x1: x0, y1: top }); if (!o.jr) wallSlab(g, lod, c, [], { x0: x1, x1: CELL, y1: top });
  HOLES.push([x0, x1, 1.0, top]);
  const [pm, pt] = accOf(S), st = o.state || (R() < (S.glazeP ?? 0.7) ? 'glazed' : 'open');
  g.box(pm, x0, 0, ZF - 0.1, x1, 1.0, ZF, { only: lod ? 'Z' : 'ZYz', color: pt });
  if (!lod) { if (!o.jl) g.box(S.ext, x0, 0, -1.1, x0 + 0.01, top, ZF, { only: 'X', color: S.extTint }); if (!o.jr) g.box(S.ext, x1 - 0.01, 0, -1.1, x1, top, ZF, { only: 'x', color: S.extTint }); }
  if (st === 'glazed') { glazeStrip(g, R, lod, x0, x1, 1.0, top, ZF - 0.04, o.jl || o.jr ? 2 : R.pick([2, 3]), R.pick(FRAME_COLS), { transom: 0.7, board: 0.06 }); return; }
  if (lod) { g.box('concrete', x0, 1.0, ZF - 0.014, x1, top, ZF - 0.012, { only: 'Z', color: grey(0.3) }); return; }
  const wc = PLA(0xe6dcc8);
  g.box('plaster', x0, 0, -1.11, x1, top, -1.1, { only: 'Z', color: wc }); g.box('plaster', x0, top - 0.01, -1.1, x1, top, ZF, { only: 'y', color: wc });
  g.box('concrete', x0, 0, -1.1, x1, 0.01, ZF - 0.1, { only: 'Y', color: grey(0.55) });
  g.box('glass', 0.35, 0.02, -1.09, 1.15, 2.25, -1.08, { only: 'Z', color: grey(0.5) });
  if (R.chance(0.5)) laundry(g, R, x0 + 0.1, x1 - 0.1, 2.2, -0.5);
});
// Commercial front of a 4.5 m ground floor: glass the whole cell wide, half-mullions at both ends so neighbours read as one storefront.
function shopFront(g, lod, c, door) {
  const R = c.R, top = Math.min(3.3, c.h - 1.2), y0 = 0.12; wallSlab(g, lod, c, [[0, CELL, y0, top]]);
  const r = R(), gk = r < 0.08 ? 'metal_shutter' : pickGlass(R, 0.3), z = ZF - 0.08, fc = hex(0x2b2d30);
  if (lod) { g.box(gk, 0, y0, ZF - 0.014, CELL, top, ZF - 0.012, { only: 'Z', color: gk === 'metal_shutter' ? grey(0.85) : glassTint(R), fit: true }); return; }
  const gy = door ? 2.5 : y0;
  g.box(gk, 0, gy, z - 0.02, CELL, top, z, { only: 'Z', color: gk === 'metal_shutter' ? grey(0.85) : glassTint(R), fit: true });
  if (!door) g.box('glass_in', 0, y0, z - 0.04, CELL, top, z - 0.03, { only: 'z', color: grey(0.6) });
  const F = (a, b, cc, d, only = 'ZxX') => g.box('frame', a, b, z - 0.02, cc, d, z + 0.06, { only, color: fc });
  g.box('frame', 0, y0, -ZF, 0.04, top, z + 0.06, { only: 'ZX', color: fc }); g.box('frame', CELL - 0.04, y0, -ZF, CELL, top, z + 0.06, { only: 'Zx', color: fc });
  F(0.04, top - 0.06, CELL - 0.04, top, 'Zy'); F(0.04, y0, CELL - 0.04, y0 + 0.08, 'ZY'); F(0.04, 2.45, CELL - 0.04, 2.53, 'ZyY');
  if (!door) { F(0.73, y0 + 0.08, 0.77, 2.45); return; }
  for (const [x, a] of [[0.2, -1.2], [1.3, 1.2 + Math.PI]]) { g.push(M.mul(M.translate(x, y0, z - 0.05), M.rotY(a))); g.box('glass', 0, 0, -0.01, 0.55, 2.3, 0.01, { only: 'Zz', color: grey(0.75) }); g.box('frame', 0, 0, -0.02, 0.55, 0.12, 0.02, { color: fc }); g.box('frame', 0, 2.22, -0.02, 0.55, 2.3, 0.02, { color: fc }); g.pop(); }
}
defPiece('nb_shop', { ...FAM, open: 'window' }, (g, lod, c) => shopFront(g, lod, c, false));
defPiece('nb_shop_door', { ...FAM, open: 'door', door: [0.2, 1.3] }, (g, lod, c) => {
  if (c.noLeaf) { const R = c.R, top = Math.min(3.3, c.h - 1.2); wallSlab(g, lod, c, [[0, CELL, 2.45, top], [0.2, 1.3, 0.12, 2.45]]); const gk = pickGlass(R, 0.3);
    if (lod) { g.box(gk, 0, 2.45, ZF - 0.014, CELL, top, ZF - 0.012, { only: 'Z', fit: true }); return; }
    g.box(gk, 0, 2.53, ZF - 0.1, CELL, top, ZF - 0.08, { only: 'Z', color: glassTint(R), fit: true });
    const fc = hex(0x2b2d30); g.box('frame', 0, 2.45, ZF - 0.1, CELL, 2.53, ZF - 0.02, { only: 'ZyY', color: fc }); g.box('frame', 0, 0.12, ZF - 0.1, 0.2, 2.45, ZF - 0.02, { only: 'ZX', color: fc }); g.box('frame', 1.3, 0.12, ZF - 0.1, CELL, 2.45, ZF - 0.02, { only: 'Zx', color: fc });
    return; }
  shopFront(g, lod, c, true);
});
// Residents' entrance of a new-build: aluminium double glass door with a transom light.
defPiece('nb_door', { ...FAM, open: 'door', door: [0.15, 1.35] }, (g, lod, c) => {
  const fc = hex(0x2b2d30); wallSlab(g, lod, c, [[0.15, 1.35, 0, 2.6]]);
  if (lod) { g.box('glass', 0.15, 2.25, ZF - 0.014, 1.35, 2.6, ZF - 0.012, { only: 'Z', fit: true }); return; }
  g.box('glass', 0.15, 2.25, -0.02, 1.35, 2.6, 0, { only: 'Zz', color: grey(0.8) }); g.box('frame', 0.15, 2.17, -0.04, 1.35, 2.25, 0.03, { color: fc });
  if (!c.noLeaf) for (const s of [0, 1]) g.box('glass', 0.15 + s * 0.6, 0, -0.02, 0.75 + s * 0.6, 2.14, 0, { only: 'Zz', color: grey(0.7) });
});
// Soviet tower entrance: painted steel double door with a small window over it.
defPiece('tower_door', { ...FAM, open: 'door', door: [0.1, 1.4] }, (g, lod, c) => {
  wallSlab(g, lod, c, [[0.1, 1.4, 0, 2.2]]); if (lod) return;
  g.box(c.style.trim, 0.0, 2.2, ZF, CELL, 2.34, ZF + 0.08, { skip: 'z', color: c.style.trimTint });
  if (!c.noLeaf) g.box('metal_paint', 0.1, 0, -0.03, 1.4, 2.18, 0.03, { only: 'Zz', color: c.R.pick(DOOR_COLS) });
});
// Technical attic band of a Soviet tower (the roof level is 1.5 m): two vents with dark backs, cornice on top.
defPiece('tower_attic', { ...FAM, open: null }, (g, lod, c) => {
  const v = [[0.25, 0.65, 0.45, 0.85], [0.85, 1.25, 0.45, 0.85]]; wallSlab(g, lod, c, lod ? [] : v, { noPlinth: true });     // far: vents painted on
  for (const [a, b, p, q] of v) g.box('concrete', a, p, lod ? ZF + 0.003 : -0.05, b, q, lod ? ZF + 0.004 : -0.04, { only: 'Z', color: grey(0.08) });
  g.box(c.style.trim, -0.02, c.h - 0.14, -ZF, CELL + 0.02, c.h, ZF + 0.12, { only: lod ? 'ZY' : 'ZYyz', color: c.style.trimTint });
});
// Roof parapet of a new-build, 1.1 m, roof side in the exterior finish too, dark metal coping.
defPiece('nb_parapet', { ...FAM, blocks: false, h: 1.1 }, (g, lod, c) => {
  const S = c.style; g.box(S.ext, 0, 0, -ZF, CELL, 1.04, ZF, { only: lod ? 'Z' : 'Zz', color: S.extTint, uvo: [c.u0 || 0, c.v0 || 0] });
  g.box('metal_paint', -0.02, 1.04, -ZF - 0.03, CELL + 0.02, 1.1, ZF + 0.04, { only: lod ? 'ZY' : 'ZYyz', color: grey(0.12) });
});
// Lift doors on the +z face of an interior wall (opt.flip: on the -z face). The cars do not move; the doors stay shut.
defPiece('nb_lift', { ...FAM, player: false }, (g, lod, c) => {
  wallSlab(g, lod, c); if (lod) return;
  if (c.opt?.flip) g.push(M.mul(M.translate(CELL, 0, 0), M.rotY(Math.PI)));
  g.box('steel', 0.3, 0, ZF, 1.2, 2.1, ZF + 0.02, { only: 'Z', color: [1.6, 1.62, 1.66] }); g.box('metal_dark', 0.745, 0, ZF + 0.02, 0.755, 2.1, ZF + 0.025, { only: 'Z' });
  g.box('steel', 0.22, 0, ZF, 0.3, 2.18, ZF + 0.05, { skip: 'yz' }); g.box('steel', 1.2, 0, ZF, 1.28, 2.18, ZF + 0.05, { skip: 'yz' }); g.box('steel', 0.22, 2.1, ZF, 1.28, 2.18, ZF + 0.05, { skip: 'yz' });
  g.box('metal_dark', 1.36, 1.0, ZF, 1.44, 1.2, ZF + 0.02, { skip: 'z' }); g.box('lamp_lens', 1.385, 1.09, ZF + 0.02, 1.415, 1.12, ZF + 0.026, { only: 'Z' });
  g.box('metal_dark', 0.55, 2.24, ZF, 0.95, 2.36, ZF + 0.02, { skip: 'z' });
  if (c.opt?.flip) g.pop();
});
// Bank of steel mailboxes on the +z face of a lobby wall (opt.flip: -z face).
defPiece('nb_mail', { ...FAM }, (g, lod, c) => {
  wallSlab(g, lod, c); if (lod) return;
  if (c.opt?.flip) g.push(M.mul(M.translate(CELL, 0, 0), M.rotY(Math.PI)));
  const col = hex(grade(c.opt?.col ?? 0x8d9296, 0.2)); g.box('metal_paint', 0.1, 0.9, ZF, 1.4, 1.9, ZF + 0.25, { skip: 'z', color: col.map((v) => v * 0.8) });
  for (let r = 0; r < 4; r++) for (let q = 0; q < 5; q++) { const x = 0.13 + q * 0.25, y = 0.93 + r * 0.24; g.box('metal_paint', x, y, ZF + 0.25, x + 0.23, y + 0.21, ZF + 0.26, { only: 'Z', color: col }); g.box('metal_dark', x + 0.07, y + 0.14, ZF + 0.26, x + 0.16, y + 0.16, ZF + 0.265, { only: 'Z' }); }
  if (c.opt?.flip) g.pop();
});
// Stair hut / machine room walls on the roof level (3.0 m tall although the roof level is low).
defPiece('nb_hut', { ...FAM, player: false, h: 3.0 }, (g, lod, c) => wallSlab(g, lod, c, [], { noPlinth: true }));
defPiece('nb_hut_door', { ...FAM, player: false, h: 3.0, open: 'door', door: [0.3, 1.2] }, (g, lod, c) => {
  wallSlab(g, lod, c, [[0.3, 1.2, 0, 2.05]], { noPlinth: true }); if (lod) return;
  g.push(M.mul(M.translate(1.2, 0, -0.02), M.rotY(-1.9))); g.box('metal_paint', 0, 0, -0.02, 0.9, 2.03, 0.02, { color: hex(0x5a5e62) }); g.pop();     // steel door left open onto the roof
});
// Curtain-wall cell of the high-rises: vision glass the cell wide, dark spandrel band over the slab, slim mullions at both ends.
defPiece('hr_glass', { ...FAM, open: 'window' }, (g, lod, c) => {
  const top = c.h - 0.5, y0 = c.ground ? 0.1 : 0.05, h = [0, CELL, y0, top]; wallSlab(g, lod, c, [h], { noPlinth: true });
  const gk = pickGlass(c.R, 0.05);                       // curtain walls read as one surface: tinted glass unless the room is lit
  leanWin(g, lod, c, ...h, { rev: 0.06, mull: [], trans: c.h > 3.6 ? [0.62] : [], t: 0.035, glass: gk === 'glass_curtain' ? 'glass' : gk });
  if (lod) return;
  const fc = c.style.frames[0]; g.box('frame', -0.02, y0, ZF - 0.06, 0.03, top, ZF + 0.05, { only: 'ZxX', color: fc }); g.box('frame', CELL - 0.03, y0, ZF - 0.06, CELL + 0.02, top, ZF + 0.05, { only: 'ZxX', color: fc });
  if (!c.ground && c.R.chance(0.5)) g.box('metal_paint', 0.08, y0, ZF - 0.03, CELL - 0.08, 0.95, ZF - 0.02, { only: 'Z', color: grey(0.35) });       // glass guard bar
});
// Stone pier between curtain-wall bays (a solid wall in the accent stone with a vertical groove).
defPiece('hr_pier', { ...FAM }, (g, lod, c) => {
  const S = c.style, [am, at] = accOf(S), st = { ...c, style: { ...S, ext: am, extTint: at } }; wallSlab(g, lod, st, [], {});
  if (!lod) { g.box(am, 0.7, 0, ZF, 0.8, c.h, ZF + 0.002, { only: 'Z', color: at.map((v) => v * 0.7) }); g.box(am, -0.02, c.h - 0.5, ZF, CELL + 0.02, c.h, ZF + 0.08, { skip: 'z', color: at }); }
});
// Lobby entrance of a high-rise: double glass doors 2.5 m in a full-height glass screen.
defPiece('hr_door', { ...FAM, open: 'door', door: [0.15, 1.35] }, (g, lod, c) => {
  const top = c.h - 0.4; wallSlab(g, lod, c, [[0, CELL, 0, top]], { noPlinth: true });
  if (lod) { g.box('glass', 0, 2.55, ZF - 0.014, CELL, top, ZF - 0.012, { only: 'Z', fit: true }); return; }
  const fc = hex(0x2b2d30); g.box('glass', 0, 2.6, -0.02, CELL, top, 0, { only: 'Zz', color: grey(0.85), fit: true });
  g.box('frame', 0, 2.52, -0.05, CELL, 2.6, 0.04, { color: fc }); g.box('frame', 0, 0, -0.05, 0.15, top, 0.04, { skip: 'y', color: fc }); g.box('frame', 1.35, 0, -0.05, CELL, top, 0.04, { skip: 'y', color: fc });
});

// ------------------------------------------------------------------------------------------------ attachments
const ATT = { ...FAM, type: 'att' };
// Projecting balcony 1.2 m deep: slab, bar or glass railing; opt.state 'glazed' (resident glazing) | 'raw' (unfinished) | 'open'.
defPiece('nb_balcony', { ...ATT }, (g, lod, c) => {
  const o = c.opt || {}, S = c.style, R = c.R, w = o.w || 1, d = 1.2, hr = 1.1, st = o.state || 'open', rail = o.rail || S.rail, col = S.railTint;
  const x0 = o.c0 ? -ZF : w > 1 ? 0.1 : -0.35, x1 = w * CELL + (o.c1 ? ZF : w > 1 ? -0.1 : 0.35), z0 = ZF, z1 = ZF + d;
  g.box('concrete', x0, -0.18, z0, x1, 0, z1, { skip: lod ? 'zY' : 'z', color: S.trimTint });
  if (o.cap) g.box('concrete', x0, c.h - 0.18, z0, x1, c.h, z1, { skip: lod ? 'zy' : 'z', color: S.trimTint });
  if (st === 'raw') return;
  if (rail === 'glass') {
    const gc = [1.5, 1.75, 1.85];
    g.box('glass', x0 + 0.03, 0.08, z1 - 0.05, x1 - 0.03, hr - 0.04, z1 - 0.03, { only: lod ? 'Z' : 'Zz', color: gc });
    if (!lod) { g.box('glass', x0 + 0.03, 0.08, z0, x0 + 0.05, hr - 0.04, z1 - 0.05, { only: 'xX', color: gc }); g.box('glass', x1 - 0.05, 0.08, z0, x1 - 0.03, hr - 0.04, z1 - 0.05, { only: 'xX', color: gc });
      g.box('steel', x0, hr - 0.04, z1 - 0.07, x1, hr, z1, { only: 'ZyY', color: grey(1.6) }); }
  } else if (lod) { g.box('metal_paint', x0, hr - 0.05, z1 - 0.02, x1, hr, z1, { only: 'Z', color: col }); g.box('metal_paint', x0, 0.08, z1 - 0.02, x1, 0.14, z1, { only: 'Z', color: col }); }
  else {
    for (const y of [hr, 0.12]) { g.box('metal_paint', x0, y - 0.04, z1 - 0.04, x1, y, z1, { only: 'ZyY', color: col }); g.box('metal_paint', x0, y - 0.04, z0, x0 + 0.04, y, z1 - 0.04, { only: 'xXyY', color: col }); g.box('metal_paint', x1 - 0.04, y - 0.04, z0, x1, y, z1 - 0.04, { only: 'xXyY', color: col }); }
    const n = Math.round((x1 - x0) / 0.16); for (let i = 0; i <= n; i++) { const u = x0 + (x1 - x0 - 0.024) * i / n; g.box('metal_paint', u, 0.12, z1 - 0.032, u + 0.024, hr - 0.04, z1 - 0.008, { only: 'Z', color: col }); }
    for (let i = 1; i < 6; i++) { const z = z0 + d * i / 6; for (const x of [x0 + 0.008, x1 - 0.032]) g.box('metal_paint', x, 0.12, z - 0.012, x + 0.024, hr - 0.04, z + 0.012, { only: 'xX', color: col }); }
  }
  if (st === 'glazed') {
    const fc = R.pick(FRAME_COLS), yt = c.h - 0.2;
    glazeStrip(g, R, lod, x0 + 0.05, x1 - 0.05, hr, yt, z1 - 0.06, w > 1 ? 4 : 2, fc, { transom: 0.7 });
    if (!lod) for (const [x, f] of [[x0 + 0.06, 'x'], [x1 - 0.06, 'X']]) g.box(pickGlass(R), x - 0.01, hr, z0, x + 0.01, yt, z1 - 0.06, { only: f, color: glassTint(R), fit: true });
  } else if (!lod && !o.tidy && R.chance(0.25)) laundry(g, R, x0 + 0.2, x1 - 0.2, 2.2, z1 - 0.35);
});
// Solid-parapet balcony of a Soviet tower (red brick by default), mostly glazed in by the residents.
defPiece('tower_balcony', { ...ATT }, (g, lod, c) => {
  const o = c.opt || {}, R = c.R, w = o.w || 2, d = 1.2, hp = 1.05, t = 0.1, yt = c.h - 0.16, pm = o.mat || 'brick_red', pc = o.tint || [1.5, 1.25, 1.15];
  const x0 = o.c0 ? -ZF : 0.1, x1 = w * CELL + (o.c1 ? ZF : -0.1), z0 = ZF, z1 = ZF + d, st = o.state || (R() < 0.7 ? 'glazed' : 'open'), open = st === 'open';
  g.box('concrete', x0, -0.16, z0, x1, 0, z1, { only: lod ? 'Zy' : !open ? 'ZyxX' : 'ZyYxX', color: TCON });
  if (o.cap) g.box('concrete', x0, c.h - 0.16, z0, x1, c.h, z1, { skip: 'z', color: TCON });
  g.box(pm, x0, 0, z1 - t, x1, hp, z1, { only: lod ? 'Z' : open ? 'ZzY' : 'ZY', color: pc });
  g.box(pm, x0, 0, z0, x0 + t, hp, z1 - t, { only: lod ? 'x' : open ? 'xXY' : 'xY', color: pc }); g.box(pm, x1 - t, 0, z0, x1, hp, z1 - t, { only: lod ? 'X' : open ? 'XxY' : 'XY', color: pc });
  if (st === 'glazed') {
    const fc = R.pick(FRAME_COLS), n = R.pick([3, 4, 4, 5]);
    glazeStrip(g, R, lod, x0, x1, hp, yt, z1 - 0.04, n, fc, { transom: R.chance(0.6) ? 0.72 : 0, board: 0.07 });
    if (!lod) for (const [x, f] of [[x0 + 0.04, 'x'], [x1 - 0.04, 'X']]) g.box(pickGlass(R), x - 0.01, hp, z0, x + 0.01, yt, z1 - 0.04, { only: f, color: glassTint(R), fit: true });
  } else if (!lod && R.chance(0.6)) laundry(g, R, x0 + 0.2, x1 - 0.2, 2.25, z1 - 0.3);
});
// Quarter-round corner balcony two cells long: straight 1.5-3.0 m from the corner, then a quarter circle of radius 1.5 that meets
// the side facade at the building corner. opt.at = 'start' | 'end' (which end of the edge is the corner), opt.col (parapet tint).
const RN = 5, A0 = Math.PI / 2, A1 = Math.PI, RR = 1.5, RL = 3.0;
const rArc = (rad) => { const p = []; for (let k = 0; k <= RN; k++) { const a = A0 + (A1 - A0) * k / RN; p.push([RR + rad * Math.cos(a), rad * Math.sin(a)]); } return p; };
const RB_OUT = [[RL, 0], [RL, RR], ...rArc(RR)], RB_IN = [[RL - 0.1, 0], [RL - 0.1, RR - 0.1], ...rArc(RR - 0.1)];
defPiece('tower_round', { ...ATT }, (g, lod, c) => {
  const o = c.opt || {}, R = c.R, S = c.style, hp = 1.05, yt = c.h - 0.16, pm = S.ext, pc = o.col || S.extTint, st = o.state || (R() < (S.glazeP ?? 0.72) ? 'glazed' : 'open'), open = st === 'open';
  g.push(o.at === 'end' ? M.mul(M.translate(CELL + ZF, 0, ZF), M.scale(-1, 1, 1)) : M.translate(-ZF, 0, ZF));
  if (lod) for (let i = 1; i < RB_OUT.length - 1; i++) g.tri('concrete', [RB_OUT[0][0], -0.16, RB_OUT[0][1]], [RB_OUT[i][0], -0.16, RB_OUT[i][1]], [RB_OUT[i + 1][0], -0.16, RB_OUT[i + 1][1]], { color: TCON, double: false });   // far: soffit only
  else g.prism('concrete', RB_OUT, -0.16, 0, { caps: open ? 'tb' : 'b', color: TCON });
  if (o.cap && !lod) g.prism('concrete', RB_OUT, c.h - 0.16, c.h, { caps: 'tb', color: TCON });
  g.box(pm, RL - 0.1, 0, 0, RL, hp, RR, { only: lod ? 'X' : open ? 'XxY' : 'XY', color: pc });
  g.box(pm, RR, 0, RR - 0.1, RL, hp, RR, { only: lod ? 'Z' : open ? 'ZzY' : 'ZY', color: pc });
  g.cyl(pm, RR, 0, 0, hp, RR, RR, { seg: lod ? 3 : RN, arc: [A0, A1], color: pc });
  if (!lod) for (let i = 2; i < RB_OUT.length - 1; i++) {
    const p = RB_OUT[i], q = RB_OUT[i + 1], pi = RB_IN[i], qi = RB_IN[i + 1];
    g.quad(pm, [q[0], hp, q[1]], [p[0], hp, p[1]], [pi[0], hp, pi[1]], [qi[0], hp, qi[1]], { color: pc });
    if (open) g.quad(pm, [pi[0], 0, pi[1]], [qi[0], 0, qi[1]], [qi[0], hp, qi[1]], [pi[0], hp, pi[1]], { color: pc });
  }
  if (open) { if (!lod && R.chance(0.6)) laundry(g, R, RR, RL - 0.2, 2.25, RR - 0.35); g.pop(); return; }
  const fc = R.pick(FRAME_COLS), pg = () => (R() < 0.06 ? 'planks' : pickGlass(R)), rg = RR - 0.05;
  g.box(pg(), RL - 0.07, hp, 0, RL - 0.05, yt, rg, { only: 'X', color: glassTint(R), fit: true });
  glazeStrip(g, R, lod, RR, RL - 0.05, hp, yt, rg, 2, fc, { transom: 0.72 });
  const ns = lod ? 2 : RN; for (let k = 0; k < ns; k++) g.cyl(pg(), RR, 0, hp, yt, rg, rg, { seg: 1, arc: [A0 + (A1 - A0) * k / ns, A0 + (A1 - A0) * (k + 1) / ns], color: glassTint(R) });
  if (!lod) {
    for (const p of rArc(rg + 0.01)) g.cyl('frame', p[0], p[1], hp, yt, 0.035, 0.035, { seg: 3, color: fc });
    for (const yy of [hp, yt - 0.06]) g.cyl('frame', RR, 0, yy, yy + 0.06, rg + 0.015, rg + 0.015, { seg: RN, arc: [A0, A1], color: fc });
  }
  g.pop();
});
// Vertical fin 0.3 x 0.45 in the wall colour (fin look), at x = 0 (opt.end: at x = 1.5); runs down to the ground on level 0.
defPiece('tower_fin', { ...ATT }, (g, lod, c) => {
  const x = c.opt?.end ? CELL : 0, y0 = c.ground ? -(c.bp?.base ?? 0) : 0, y1 = c.h + (c.opt?.cap ? 0.3 : 0);
  g.box(c.style.ext, x - 0.15, y0, ZF, x + 0.15, y1, ZF + 0.45, { only: c.opt?.cap ? 'ZxXY' : 'ZxX', color: c.style.extTint.map((v) => v * 0.97) });
});
// Horizontal spandrel band 0.03 proud in the accent colour (terracotta / ochre precast), opt.y0..y1.
defPiece('tower_band', { ...ATT, lods: 1 }, (g, lod, c) => {
  const o = c.opt || {}, S = c.style, [am, at] = typeof S.accent === 'string' ? accOf(S) : ['plaster', TERRA]; g.box(am, o.c0 ? -ZF : 0, o.y0 ?? 0, ZF, CELL + (o.c1 ? ZF : 0), o.y1 ?? 0.9, ZF + 0.03, { only: 'ZY' + (o.c0 ? 'x' : '') + (o.c1 ? 'X' : ''), color: at });
});
// Precast lattice screen 0.55 m in front of the wall (stair / loggia stack up the middle of a Soviet tower).
defPiece('tower_lattice', { ...ATT }, (g, lod, c) => {
  const col = CONC(0xd6d2c8), z = ZF + 0.6, t = 0.1, th = 0.14, h = c.h, u0 = 0.05, u1 = CELL - 0.05;
  g.box('concrete', u0, 0, z - t, u0 + t, h, z, { only: lod ? 'Z' : 'ZxX', color: col }); g.box('concrete', u1 - t, 0, z - t, u1, h, z, { only: lod ? 'Z' : 'ZxX', color: col });
  if (lod) return;
  for (const x of [u0, u1 - t]) g.box('concrete', x, h - 0.2, ZF, x + t, h - 0.05, z - t, { skip: 'z', color: col });
  const a = u0 + t, b = u1 - t, mid = (a + b) / 2, rows = 2, rh = h / rows;
  for (let r = 0; r < rows; r++) for (const [ua, ub, ya, yb] of [[a, mid, r * rh, r * rh + rh / 2], [mid, b, r * rh + rh / 2, r * rh], [a, mid, (r + 1) * rh, r * rh + rh / 2], [mid, b, r * rh + rh / 2, (r + 1) * rh]]) {
    const A = [ua, ya - th / 2, z], B = [ub, yb - th / 2, z], C = [ub, yb + th / 2, z], D = [ua, ya + th / 2, z];
    g.quad('concrete', A, B, C, D, { color: col }); g.quad('concrete', [ua, ya - th / 2, z - t], [ub, yb - th / 2, z - t], B, A, { color: col });
  }
});
// Entrance of a Soviet tower: landing from the ground up to the raised floor, steps, ramp, deep canopy 4.4 x 3.0 on two piers.
defPiece('tower_entrance', { ...ATT }, (g, lod, c) => {
  const b = c.bp?.base ?? 0.9, u = CELL / 2, z0 = ZF;
  g.box('concrete', u - 2.2, -b, z0, u + 2.2, 0, z0 + 2.0, { only: lod ? 'ZY' : 'ZYxX' });
  g.box('concrete', u - 2.2, 2.5, z0, u + 2.2, 2.72, z0 + 3.0, { skip: lod ? 'zYxX' : 'z', color: TCON });
  for (const s of [-1, 1]) g.box('concrete', u + s * 1.95 - 0.15, -b, z0 + 2.6, u + s * 1.95 + 0.15, 2.5, z0 + 2.9, { only: lod ? 'ZxX' : 'zZxX', color: TCON });
  if (lod) return;
  g.box('plaster', u - 2.2, 2.5, z0 + 3.0, u + 2.2, 2.72, z0 + 3.02, { only: 'Z', color: TERRA });
  const n = Math.max(1, Math.round(b / 0.16)); for (let i = 0; i < n; i++) g.box('concrete', u - 1.5, -b, z0 + 2.0 + i * 0.3, u + 1.5, -b + (n - i) * b / (n + 1), z0 + 2.3 + i * 0.3, { only: 'ZYxX' });
  const r0 = u + 2.2, r1 = u + 2.2 + b * 8;
  g.quad('concrete', [r0, 0, z0 + 1.6], [r1, -b, z0 + 1.6], [r1, -b, z0 + 0.3], [r0, 0, z0 + 0.3]); g.tri('concrete', [r0, -b, z0 + 1.6], [r1, -b, z0 + 1.6], [r0, 0, z0 + 1.6]);
  g.bar('metal_paint', [r0, 0.9, z0 + 1.6], [r1, 0.9 - b, z0 + 1.6], 0.022, 0.022, { seg: 4, color: grey(0.2) });
  for (const k of [0, 0.5, 1]) g.bar('metal_paint', [r0 + (r1 - r0) * k, -b * k, z0 + 1.6], [r0 + (r1 - r0) * k, 0.9 - b * k, z0 + 1.6], 0.022, 0.022, { seg: 4, color: grey(0.2) });
});
// Steel and glass porch of a new-build entrance: canopy on two posts, stone landing.
defPiece('nb_porch', { ...ATT }, (g, lod, c) => {
  const u = CELL / 2, z0 = ZF, b = c.bp?.base ?? 0.15, fc = hex(0x3a3d42);
  g.box('frame', u - 1.55, 3.05, z0, u + 1.55, 3.2, z0 + 2.0, { skip: lod ? 'zYxX' : 'z', color: fc });
  g.box('newbuild_stone', u - 1.5, -b, z0, u + 1.5, 0, z0 + 1.6, { only: lod ? 'ZY' : 'ZYxX', color: STONE(0x9a9488) });
  if (lod) return;
  g.box('glass', u - 1.5, 3.2, z0 + 0.05, u + 1.5, 3.21, z0 + 1.95, { only: 'Y', color: grey(0.9) });
  for (const s of [-1, 1]) g.cyl('steel', u + s * 1.4, z0 + 1.85, -b, 3.05, 0.05, 0.05, { seg: 6, color: grey(1.4) });
  g.box('newbuild_stone', u - 1.8, -b, z0 + 1.6, u + 1.8, Math.max(-b + 0.01, -0.15), z0 + 1.95, { only: 'ZYxX', color: STONE(0x9a9488) });
  g.box('metal_dark', u + 0.85, 1.2, z0, u + 1.05, 1.5, z0 + 0.04, { skip: 'z' }); g.box('lamp_lens', u - 0.15, 2.9, z0, u + 0.15, 2.98, z0 + 0.12, { only: 'Zy' });
});
// Sign band of one shop unit (1.0 m, dark or brand-colour), sign from the atlas between opt.a and opt.b.
defPiece('nb_fascia', { ...ATT }, (g, lod, c) => {
  const o = c.opt || {}, y0 = Math.min(3.38, c.h - 1.1), y1 = y0 + 1.0;
  g.box('newbuild_clad', -0.005, y0, ZF, CELL + 0.005, y1, ZF + 0.16, { only: lod ? 'Z' : 'ZyY', color: o.tint || CLAD(0x2b2d30) });
  if (o.uv) { const [u0, v0, u1, v1] = o.uv, hh = Math.min(0.8, (o.b - o.a) / 4), y = y0 + (1.0 - hh) / 2, z = ZF + 0.165;
    g.quad('sign', [o.a, y, z], [o.b, y, z], [o.b, y + hh, z], [o.a, y + hh, z], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }); }
});
defPiece('nb_ac', { ...ATT, lods: 1 }, (g, lod, c) => acBox(g, c.R, c.opt?.u ?? 0.35, c.opt?.y ?? 0.3, ZF));
// Lobby canopy of a high-rise: thin cantilevered slab 6 m wide, 3.5 m deep, with a lit soffit edge.
defPiece('hr_canopy', { ...ATT }, (g, lod, c) => {
  const u = CELL / 2, z0 = ZF, y = Math.min(c.h - 0.4, 4.6);
  g.box('metal_paint', u - 3.0, y, z0, u + 3.0, y + 0.35, z0 + 3.5, { skip: lod ? 'zYxX' : 'z', color: grey(0.2) });
  if (lod) return;
  g.box('lamp_lens', u - 2.9, y - 0.01, z0 + 3.3, u + 2.9, y, z0 + 3.4, { only: 'y' });
  g.box('newbuild_stone', u - 2.0, -(c.bp?.base ?? 0.15), z0, u + 2.0, 0, z0 + 3.0, { only: 'ZYxX', color: STONE(0x8f897d) });
});

// ------------------------------------------------------------------------------------------------ floor plans
// role per cell: 0 outside, 1 flat, 2 corridor, 3 core, 4 shop, 5 lobby
const ekey = (i, j, a) => i + ',' + j + ',' + a;
// the edge between two side-by-side cells (indices) and its key
function edgeBetween(a, b, nx) { const ai = a % nx, aj = (a - ai) / nx, bi = b % nx, bj = (b - bi) / nx; return bj === aj ? [Math.max(ai, bi), aj, 1] : [ai, Math.max(aj, bj), 0]; }
function neigh(c, nx, nz) { const i = c % nx, j = (c - i) / nx, o = []; if (i > 0) o.push(c - 1); if (i < nx - 1) o.push(c + 1); if (j > 0) o.push(c - nx); if (j < nz - 1) o.push(c + nx); return o; }
function components(set, nx, nz) {
  const seen = new Set(), out = [];
  for (const c0 of set) { if (seen.has(c0)) continue; const comp = [c0], q = [c0]; seen.add(c0);
    while (q.length) { const c = q.pop(); for (const d of neigh(c, nx, nz)) if (set.has(d) && !seen.has(d)) { seen.add(d); comp.push(d); q.push(d); } }
    out.push(comp); }
  return out;
}
// Stair + lift cores: W columns (2 stair + W-2 lift) x rows (landing, flight, landing), flights along z. Up to `want` cores,
// spread by farthest-point choice; a margin of one cell (the corridor ring) is kept inside the footprint when it fits.
function findCores(nx, nz, mask, W, rows, want) {
  const inM = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx];
  const fits = (ci, cj, m) => { for (let j = cj - m; j < cj + rows + m; j++) for (let i = ci - m; i < ci + W + m; i++) if (!inM(i, j)) return false; return true; };
  let cand = [];
  for (const m of [1, 0]) { for (let cj = 0; cj + rows <= nz; cj++) for (let ci = 0; ci + W <= nx; ci++) if (fits(ci, cj, m)) cand.push([ci, cj]); if (cand.length) break; }
  if (!cand.length) return [];
  let sx = 0, sz = 0, n = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (inM(i, j)) { sx += i + 0.5; sz += j + 0.5; n++; }
  sx /= n; sz /= n;
  const ctr = (c) => [c[0] + W / 2, c[1] + rows / 2], d0 = (c) => { const [x, z] = ctr(c); return Math.hypot(x - sx, z - sz); };
  cand.sort((a, b) => d0(a) - d0(b) || a[1] - b[1] || a[0] - b[0]);
  const out = [cand[0]], gap = (a, b) => Math.max(Math.abs(a[0] - b[0]) - W, Math.abs(a[1] - b[1]) - rows);
  while (out.length < want) {
    let best = null, bd = -1;
    for (const c of cand) { if (out.some((o) => gap(o, c) < 9)) continue; const [x, z] = ctr(c); const d = Math.min(...out.map((o) => { const [a, b] = ctr(o); return Math.hypot(x - a, z - b); })); if (d > bd) { bd = d; best = c; } }
    if (!best) break; out.push(best);
  }
  return out.map(([ci, cj]) => ({ ci, cj }));
}
// Everything a generator needs to lay out its levels: cores, the corridor ring, the base role of every cell.
function makeCtx(s, o) {
  const { nx, nz, mask } = s, N = nx * nz, W = o.W, rows = o.rows;
  const cells = mask.reduce((a, v) => a + v, 0), want = o.cores ?? Math.max(1, Math.min(12, Math.round(cells / (o.perCore || 230))));
  const cores = findCores(nx, nz, mask, W, rows, want); if (!cores.length) return null;
  const role = new Uint8Array(N); for (let c = 0; c < N; c++) role[c] = mask[c] ? 1 : 0;
  const noDoor = new Uint8Array(N);                    // flight and shaft cells: no repair door may open into them
  for (const { ci, cj } of cores) for (let j = cj; j < cj + rows; j++) for (let i = ci; i < ci + W; i++) { role[i + j * nx] = 3; if ((i < ci + 2 && j > cj && j < cj + rows - 1) || (i >= ci + 2 && j === cj + 1)) noDoor[i + j * nx] = 1; }
  for (const { ci, cj } of cores) for (let j = cj - 1; j <= cj + rows; j++) for (let i = ci - 1; i <= ci + W; i++) if (i >= 0 && j >= 0 && i < nx && j < nz && role[i + j * nx] === 1) role[i + j * nx] = 2;
  return { nx, nz, mask, N, W, rows, cores, role, noDoor, flat: o.flat || 26, room: o.room || 9, seed: s.seed >>> 0 };
}
// Walls of the cores: stair side wall, lift shafts (doors facing +z into the lift lobby), and the doors in the core boundary.
function coreWalls(ctx, role, E, roof) {
  const { nx, W, rows } = ctx, inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < ctx.nz && role[i + j * nx];
  for (const { ci, cj } of ctx.cores) {
    for (let r = cj + 1; r <= cj + rows - 2; r++) E.set(ekey(ci + 2, r, 1), ['wall']);
    for (let cc = ci + 2; cc < ci + W; cc++) { E.set(ekey(cc, cj + 1, 0), ['wall']); E.set(ekey(cc, cj + 2, 0), ['nb_lift']); E.set(ekey(cc + 1, cj + 1, 1), ['wall']); }
    const doors = new Set([ekey(ci + 1, cj, 0), ekey(ci, cj + rows, 0), ekey(ci, cj, 1), ekey(ci + W, cj + rows - 1, 1), ekey(ci + W - 1, cj + rows, 0)]);
    const B = [];
    for (let i = ci; i < ci + W; i++) { B.push([i, cj, 0, -1, [i, cj - 1]]); B.push([i, cj + rows, 0, 1, [i, cj + rows]]); }
    for (let j = cj; j < cj + rows; j++) { B.push([ci, j, 1, -1, [ci - 1, j]]); B.push([ci + W, j, 1, 1, [ci + W, j]]); }
    for (const [i, j, a, face, [oi, oj]] of B) {
      const k = ekey(i, j, a), out = !inside(oi, oj), r = out ? 0 : role[oi + oj * nx];
      if (roof) { if (out) continue; E.set(k, [doors.has(k) ? 'nb_hut_door' : 'nb_hut', face]); continue; }
      if (out || r === 3) continue;
      if (E.has(k) && E.get(k)[0] !== 'wall') continue;
      E.set(k, [doors.has(k) && (r === 2 || r === 5) ? 'door' : 'wall']);
    }
  }
}
// Split one flat (cells, connected) into rooms: a 2-cell bathroom by the entrance, then recursive cuts with a door between every
// pair of pieces that share a cut, so all rooms stay connected.
function splitFlat(ctx, cells, entry, E, R) {
  const { nx, nz } = ctx, set = new Set(cells);
  const outer = (c) => neigh(c, nx, nz).length < 4 || neigh(c, nx, nz).some((d) => !ctx.mask[d]);
  // bathroom: two cells next to the entry, away from the facade if possible, leaving the rest connected
  if (cells.length >= 12) {
    let bath = null;
    const opts = []; for (const a of neigh(entry, nx, nz)) if (set.has(a)) for (const b of [entry, ...neigh(a, nx, nz)]) if (b !== a && b !== entry && set.has(b)) opts.push([a, b]);
    opts.sort((p, q) => (outer(p[0]) + outer(p[1])) - (outer(q[0]) + outer(q[1])));
    for (const [a, b] of opts) { const rest = new Set(cells); rest.delete(a); rest.delete(b); if (components(rest, nx, nz).length === 1) { bath = [a, b]; break; } }
    if (bath) {
      const bs = new Set(bath); let door = null;
      for (const c of bath) for (const d of neigh(c, nx, nz)) if (set.has(d) && !bs.has(d)) { const e = edgeBetween(c, d, nx), k = ekey(...e); E.set(k, ['wall']); if (!door || d === entry) door = k; }
      E.set(door, ['door']); for (const c of bath) set.delete(c);
    }
  }
  const rec = (part) => {
    if (part.length <= ctx.room) return;
    let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1; for (const c of part) { const i = c % nx, j = (c - i) / nx; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    for (const ax of (i1 - i0 >= j1 - j0 ? [0, 1] : [1, 0])) {
      const lo = ax ? j0 : i0, hi = ax ? j1 : i1; if (hi - lo < 1) continue;
      const mid = Math.floor((lo + hi + 1) / 2) + (R.chance(0.5) && hi - lo > 3 ? R.pick([-1, 1]) : 0);
      const A = part.filter((c) => (ax ? Math.floor(c / nx) : c % nx) < mid), Bp = part.filter((c) => (ax ? Math.floor(c / nx) : c % nx) >= mid);
      if (A.length < 2 || Bp.length < 2) continue;
      const ca = components(new Set(A), nx, nz), cb = components(new Set(Bp), nx, nz), id = new Map();
      ca.forEach((cs, n) => cs.forEach((c) => id.set(c, 'a' + n))); cb.forEach((cs, n) => cs.forEach((c) => id.set(c, 'b' + n)));
      const pairs = new Map();
      for (const c of A) for (const d of neigh(c, nx, nz)) if (id.has(d) && id.get(d)[0] === 'b') { const e = edgeBetween(c, d, nx), k = ekey(...e); E.set(k, ['wall']); const pk = id.get(c) + id.get(d); (pairs.get(pk) || pairs.set(pk, []).get(pk)).push(k); }
      for (const ks of pairs.values()) E.set(ks[Math.floor(ks.length / 2)], ['door']);
      for (const cs of [...ca, ...cb]) rec(cs);
      return;
    }
  };
  rec([...set]);
}
// One level's interior walls. kind 'res' (flats round the corridors) or 'ground' (lobby path from the entrance edge, shop units
// along the commercial edges, flats behind). Returns { E: Map edgeKey -> [piece, face?, opt?], role, unit, entrance }.
function layout(ctx, kind, o = {}) {
  const { nx, nz, N } = ctx, role = Uint8Array.from(ctx.role), R = RNG((ctx.seed ^ (kind === 'ground' ? 0x51ed27 : 0x2c1b3c)) >>> 0), E = new Map();
  const unit = new Int32Array(N).fill(-1); let entrance = null;
  if (kind === 'ground') {
    // entrance: the facade edge on the preferred side whose inside cell is nearest (walking) to a corridor cell
    const dist = new Int32Array(N).fill(-1), q = []; for (let c = 0; c < N; c++) if (role[c] === 2) { dist[c] = 0; q.push(c); }
    for (let h = 0; h < q.length; h++) { const c = q[h]; for (const d of neigh(c, nx, nz)) if (role[d] === 1 && dist[d] < 0) { dist[d] = dist[c] + 1; q.push(d); } }
    let best = null;
    for (const e of o.edges) { if (dist[e.cell] < 0) continue; const pref = o.side.indexOf(e.side); const sc = (pref < 0 ? 100 : pref * 40) + dist[e.cell] * 2 + Math.abs(e.t - (e.n - 1) / 2) * 0.1; if (!best || sc < best.sc) best = { e, sc }; }
    if (best) {
      entrance = best.e; let c = entrance.cell;
      while (role[c] === 1) { role[c] = 5; const nx2 = neigh(c, nx, nz).find((d) => dist[d] === dist[c] - 1 && (role[d] === 1 || role[d] === 2)); if (nx2 === undefined) break; c = nx2; }
      // widen the lobby to two cells along the whole path (one side, chosen once), so it reads as a hall, not a corridor
      const path = []; for (let c2 = 0; c2 < N; c2++) if (role[c2] === 5) path.push(c2);
      const side = entrance.axis === 0 ? [1, -1] : [nx, -nx];
      for (const sd of R.chance(0.5) ? side : [side[1], side[0]]) { const add = path.map((c2) => c2 + sd).filter((d) => d >= 0 && d < N && Math.abs((d % nx) - (path[0] % nx)) <= nx && role[d] === 1 && (entrance.axis === 1 || Math.abs((d % nx) - (path[0] % nx)) <= 1)); if (add.length >= path.length - 1) { for (const d of add) role[d] = 5; break; } }
      // mailboxes on a lobby wall
      for (const c2 of [...Array(N).keys()].filter((x) => role[x] === 5)) { const d = neigh(c2, nx, nz).find((x) => role[x] === 1); if (d !== undefined) { const e = edgeBetween(c2, d, nx); o.mail = [e, (e[2] === 0 ? Math.floor(c2 / nx) >= e[1] : c2 % nx >= e[0]) ? 0 : 1]; break; } }
    }
    // shop units along the commercial edges: chunks of 4 edges per run, grown inward up to o.shopDepth cells
    if (o.shops && o.shops.length) {
      const lab = new Int32Array(N).fill(-1), dd = new Int32Array(N).fill(-1), qq = []; let id = 0; const runs = new Map();
      for (const e of o.shops) { if (role[e.cell] !== 1) continue; const key = e.run + ':' + Math.floor(e.t / 4); if (!runs.has(key)) runs.set(key, id++); e.unit = runs.get(key); if (lab[e.cell] < 0) { lab[e.cell] = e.unit; dd[e.cell] = 0; qq.push(e.cell); } }
      for (let h = 0; h < qq.length; h++) { const c = qq[h]; if (dd[c] >= (o.shopDepth || 5)) continue; for (const d of neigh(c, nx, nz)) if (role[d] === 1 && lab[d] < 0) { lab[d] = lab[c]; dd[d] = dd[c] + 1; qq.push(d); } }
      for (let c = 0; c < N; c++) if (lab[c] >= 0) { role[c] = 4; unit[c] = lab[c]; }
    }
  }
  // flats: seeds on flat cells next to a corridor / lobby, spread by farthest-point choice, grown by breadth-first search
  const flatSet = new Set(); for (let c = 0; c < N; c++) if (role[c] === 1) flatSet.add(c);
  const flat = new Int32Array(N).fill(-1); let fid = 0; const entries = [];
  for (const comp of components(flatSet, nx, nz)) {
    const seeds0 = comp.filter((c) => neigh(c, nx, nz).some((d) => role[d] === 2 || role[d] === 5));
    if (!seeds0.length) { for (const c of comp) flat[c] = fid; entries.push(null); fid++; continue; }
    const nf = Math.max(1, Math.min(seeds0.length, Math.round(comp.length / ctx.flat)));
    let sx = 0, sz = 0; for (const c of comp) { sx += c % nx; sz += Math.floor(c / nx); } sx /= comp.length; sz /= comp.length;
    const xy = (c) => [c % nx, Math.floor(c / nx)];
    seeds0.sort((a, b) => { const [ax, az] = xy(a), [bx, bz] = xy(b); return Math.atan2(az - sz, ax - sx) - Math.atan2(bz - sz, bx - sx) || a - b; });
    const seeds = [seeds0[0]];
    while (seeds.length < nf) { let best = -1, bd = -1; for (const c of seeds0) { const [x, z] = xy(c); const d = Math.min(...seeds.map((s) => { const [a, b] = xy(s); return Math.hypot(x - a, z - b); })); if (d > bd) { bd = d; best = c; } } if (bd < 2) break; seeds.push(best); }
    const q = []; for (const sd of seeds) { flat[sd] = fid; entries.push(sd); q.push(sd); fid++; }
    for (let h = 0; h < q.length; h++) { const c = q[h]; for (const d of neigh(c, nx, nz)) if (flatSet.has(d) && flat[d] < 0) { flat[d] = flat[c]; q.push(d); } }
  }
  // walls between cells of different use
  coreWalls(ctx, role, E, false);
  for (let c = 0; c < N; c++) {
    if (!role[c]) continue; const i = c % nx, j = (c - i) / nx;
    for (const d of [i < nx - 1 ? c + 1 : -1, j < nz - 1 ? c + nx : -1]) {
      if (d < 0 || !role[d]) continue; const ra = role[c], rb = role[d], k = ekey(...edgeBetween(c, d, nx));
      if (ra === 3 || rb === 3) continue;                                   // core walls are set above
      const open = (r) => r === 2 || r === 5;
      if (open(ra) && open(rb)) continue;
      if (ra === 4 && rb === 4) { if (unit[c] !== unit[d]) E.set(k, ['wall']); continue; }
      if (ra === 1 && rb === 1) { if (flat[c] !== flat[d]) E.set(k, ['wall']); continue; }
      E.set(k, ['wall']);
    }
  }
  for (let f = 0; f < fid; f++) { const sd = entries[f]; if (sd == null) continue; const d = neigh(sd, nx, nz).find((x) => role[x] === 2 || role[x] === 5); E.set(ekey(...edgeBetween(sd, d, nx)), ['door']); }
  for (let f = 0; f < fid; f++) { const cells = []; for (let c = 0; c < N; c++) if (flat[c] === f) cells.push(c); if (entries[f] != null) splitFlat(ctx, cells, entries[f], E, R); }
  if (kind === 'ground' && o.mail) { const [e, flip] = o.mail, k = ekey(...e); if (E.get(k)?.[0] === 'wall') E.set(k, ['nb_mail', 0, { flip: !!flip }]); }
  repair(ctx, role, E, entrance);
  return { E, role, unit, entrance };
}
// Every cell must be reachable from the first core's landing: walls between a reached and an unreached cell become doors
// (never into a flight or a lift shaft), round by round.
function repair(ctx, role, E, entrance) {
  const { nx, nz, N, noDoor } = ctx, { ci, cj } = ctx.cores[0], start = ci + cj * nx;
  const blocked = (k) => { const w = E.get(k); return w && w[0] !== 'door'; };
  for (let round = 0; round < 40; round++) {
    const seen = new Uint8Array(N), q = [start]; seen[start] = 1;
    for (let h = 0; h < q.length; h++) { const c = q[h]; for (const d of neigh(c, nx, nz)) if (role[d] && !seen[d] && !blocked(ekey(...edgeBetween(c, d, nx)))) { seen[d] = 1; q.push(d); } }
    let fixed = false;
    for (const c of q) { if (noDoor[c]) continue; for (const d of neigh(c, nx, nz)) { if (!role[d] || seen[d] || noDoor[d]) continue; const k = ekey(...edgeBetween(c, d, nx)), w = E.get(k); if (w && w[0] === 'wall') { E.set(k, ['door']); fixed = true; break; } } if (fixed) break; }
    if (!fixed) return;
  }
}
// Facade edges grouped into straight runs: t = position along the frame's +x, n = run length, cs / ce = convex corner at the
// frame start / end, side = front | back | left | right, cell = the inside cell.
function facadeEdges(nx, nz, mask) {
  const lv = { walls: [] }; perimeter(lv, nx, nz, mask, () => 'x');
  const inM = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx], groups = new Map(), out = []; let run = 0;
  for (const [i, j, axis, face] of lv.walls) { const key = axis + ':' + face + ':' + (axis ? i : j); (groups.get(key) || groups.set(key, []).get(key)).push([i, j]); }
  for (const [key, es] of groups) {
    const [axis, face] = key.split(':').map(Number); es.sort((a, b) => (axis ? a[1] - b[1] : a[0] - b[0]));
    const runs = []; for (const e of es) { const r = runs[runs.length - 1]; if (r && (axis ? e[1] : e[0]) === (axis ? r[r.length - 1][1] : r[r.length - 1][0]) + 1) r.push(e); else runs.push([e]); }
    for (const r of runs) {
      const n = r.length, rev = (axis === 0 && face < 0) || (axis === 1 && face > 0);
      const cellOf = ([i, j]) => (axis === 0 ? [i, face > 0 ? j - 1 : j] : [face > 0 ? i - 1 : i, j]);
      const [fi, fj] = cellOf(r[0]), [li, lj] = cellOf(r[n - 1]);
      const lowConvex = axis === 0 ? !inM(fi - 1, fj) : !inM(fi, fj - 1), highConvex = axis === 0 ? !inM(li + 1, lj) : !inM(li, lj + 1);
      const side = axis === 0 ? (face > 0 ? 'front' : 'back') : (face > 0 ? 'right' : 'left');
      r.forEach((e, k) => { const [ci, cj] = cellOf(e); out.push({ i: e[0], j: e[1], axis, face, side, t: rev ? n - 1 - k : k, n, cs: rev ? highConvex : lowConvex, ce: rev ? lowConvex : highConvex, cell: ci + cj * nx, run }); });
      run++;
    }
  }
  return out;
}
// Stair flights of every core (switchback: alternate columns, each flight starts beside the end of the last), up to level `top`.
function coreStairs(bp, ctx, top) {
  const nx = bp.nx;
  for (const { ci, cj } of ctx.cores) {
    let col = ci, dir = 1, jb = cj + 1;
    for (let k = 0; k < top; k++) {
      const len = stairCells(bp.levels[k].h); bp.levels[k].stairs.push([col, jb, dir, len]);
      const lo = dir === 1 ? jb : jb - len + 1; for (let d = 0; d < len; d++) bp.levels[k + 1].floor[col + (lo + d) * nx] = 0;
      const tp = dir === 1 ? jb + len - 1 : jb - len + 1; col = col === ci ? ci + 1 : ci; dir = dir === 1 ? 3 : 1; jb = tp;
    }
  }
}
const toWalls = (E) => { const out = []; for (const [k, w] of E) { const [i, j, a] = k.split(',').map(Number); out.push([i, j, a, w[1] || 0, w[0], null, w[2]]); } return out; };
// Roof level: open-air floor (felt drawn by the generator), parapet / attic pieces on the outline, stair hut walls round each core.
function roofLevel(bp, ctx, k, edgePiece, style) {
  const L = bp.levels[k], E = new Map(); L.open = true;
  coreWalls(ctx, ctx.role, E, true);
  const hut = new Set(); for (const [key, w] of E) if (w[0] === 'nb_hut' || w[0] === 'nb_hut_door') hut.add(key);
  for (const w of toWalls(E)) L.walls.push(w);
  // core edges on the outline carry the hut wall instead of the parapet
  for (const { ci, cj } of ctx.cores) { for (let i = ci; i < ci + ctx.W; i++) { hut.add(ekey(i, cj, 0)); hut.add(ekey(i, cj + ctx.rows, 0)); } for (let j = cj; j < cj + ctx.rows; j++) { hut.add(ekey(ci, j, 1)); hut.add(ekey(ci + ctx.W, j, 1)); } }
  perimeter(L, bp.nx, bp.nz, ctx.mask, (i, j, axis, face) => {
    if (!hut.has(ekey(i, j, axis))) return edgePiece;
    // a core on the facade: its outer wall is the hut wall here
    L.walls.push([i, j, axis, face, 'nb_hut', style]); return null;
  });
}
// Generic per-level placement: interior walls from the layout + the facade pieces chosen by pick(e, k) -> [piece, style, opt, att[]].
function placeLevel(bp, k, lay, edges, pick) {
  const L = bp.levels[k]; for (const w of toWalls(lay.E)) L.walls.push(w);
  for (const e of edges) {
    const r = pick(e, k, lay); if (!r) continue; const [piece, style, opt, att] = r;
    L.walls.push([e.i, e.j, e.axis, e.face, piece, style || null, opt || null]);
    for (const a of att || []) L.att.push([e.i, e.j, e.axis, e.face, a[0], a[1] || null]);
  }
}
// Room types for furnish.js: lobby rooms, shop units, stairwells left bare.
function roomTyper(bp, tags) {
  return (k, room, type) => {
    const t = tags[k]; if (!t) return type; let lobby = 0, shop = 0, core = 0;
    for (const c of room.cells) { const r = t[c]; if (r === 5) lobby++; else if (r === 4) shop++; else if (r === 3) core++; }
    if (core === room.cells.length) return null; if (lobby) return 'lobby'; if (shop) return /^(retail_unit_|mkt_)/.test(type || '') ? type : 'shop'; return type;   // a unit that already has its trade (a chain tenant...) keeps it
  };
}
// Ground-floor lobby fittings (drawn at full detail): stone floor, a concierge desk in new-builds, a plant by the door.
function lobbyDraw(g, bp, lay, y, desk) {
  const { nx } = bp, cells = []; for (let c = 0; c < lay.role.length; c++) if (lay.role[c] === 5 || lay.role[c] === 2) cells.push(c);
  const m = new Uint8Array(lay.role.length); for (const c of cells) m[c] = 1;
  for (const [i0, j0, i1, j1] of rects(nx, bp.nz, m)) g.box('marble', i0 * CELL, y, j0 * CELL, i1 * CELL, y + 0.012, j1 * CELL, { only: 'Y', color: hex(grade(0xcfc8bb, 0.3)) });
  const e = lay.entrance; if (!e) return;
  const c = e.cell, i = c % nx, j = (c - i) / nx, x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
  g.cyl('plastic', x + 0.5, z + 0.5, y, y + 0.45, 0.2, 0.16, { seg: 6, color: grey(0.2) }); g.cyl('leaves', x + 0.5, z + 0.5, y + 0.45, y + 1.3, 0.35, 0.1, { seg: 5, color: [0.5, 0.7, 0.4] });
  if (desk) { const d = lay.role.findIndex((r, cc) => r === 5 && cc !== c); if (d >= 0) { const di = d % nx, dj = (d - di) / nx; g.box('newbuild_stone', di * CELL + 0.3, y, dj * CELL + 0.45, di * CELL + 1.2, y + 1.1, dj * CELL + 1.05, { skip: 'y', color: STONE(0x6b5e50) }); g.box('wood', di * CELL + 0.25, y + 1.1, dj * CELL + 0.4, di * CELL + 1.25, y + 1.14, dj * CELL + 1.1, { skip: 'y', color: [0.7, 0.55, 0.4] }); } }
}
const hsh = (...a) => { let h = 2166136261; for (const v of a) { h ^= v & 0xffff; h = Math.imul(h, 16777619); h ^= v >>> 16; h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };
// Raised ground floor of a block with shops (owner, 2026-12-03; no map data, so by seed): a podium share gets a 2 m terrace with long
// steps along every front run of 3+ cells (as deep as tower_entrance's landing, so its steps line up), a low-plinth share 3 steps.
function raiseFront(bp, s, edges, pPodium, pLow) {
  const r = hsh(s.seed, 7701, 3, 1); let d;
  if (r < pPodium) { bp.base = hsh(s.seed, 7702, 1, 1) < 0.5 ? 0.9 : 1.05; d = 2.0; } else if (r < pPodium + pLow) { bp.base = 0.45; d = 0.6; } else return;
  const runs = new Map(); for (const e of edges) if (e.side === 'front') (runs.get(e.run) || runs.set(e.run, []).get(e.run)).push(e);
  bp.terraces = [...runs.values()].filter((r) => r.length >= 3).map((r) => { const is = r.map((e) => e.i); return [Math.min(...is) * CELL, (Math.max(...is) + 1) * CELL, r[0].j * CELL + ZF, d]; });
}
// Felt roof over the roof level (minus holes and huts), hut roof slabs, lift overruns.
function roofDraw(g, bp, ctx, y, S, lod) {
  const m = Uint8Array.from(ctx.mask); for (const { ci, cj } of ctx.cores) for (let j = cj; j < cj + ctx.rows; j++) for (let i = ci; i < ci + ctx.W; i++) m[i + j * bp.nx] = 0;
  for (const [i0, j0, i1, j1] of rects(bp.nx, bp.nz, m)) g.box('concrete_cracked', i0 * CELL, y + 0.01, j0 * CELL, i1 * CELL, y + 0.03, j1 * CELL, { only: 'Y', color: FELT });
  for (const { ci, cj } of ctx.cores) {
    const x0 = ci * CELL, x1 = (ci + ctx.W) * CELL, z0 = cj * CELL, z1 = (cj + ctx.rows) * CELL, yt = y + 3.0;
    if (lod >= 2) g.box(S.ext, x0, y, z0, x1, yt, z1, { skip: 'yY', color: S.extTint });
    g.box('concrete', x0 - 0.2, yt, z0 - 0.2, x1 + 0.2, yt + 0.18, z1 + 0.2, { skip: lod ? 'y' : '', color: TCON });
    const lx0 = (ci + 2) * CELL - 0.1, lx1 = x1 + 0.1, lz0 = (cj + 1) * CELL - 0.3, lz1 = (cj + 2) * CELL + 0.3;      // lift overrun over the shafts
    g.box(S.ext, lx0, yt + 0.18, lz0, lx1, yt + 1.6, lz1, { skip: 'y', color: S.extTint });
    if (!lod) for (let i = 0; i < 2; i++) g.box('metal_corrugated', lx1 + 0.3, y, z0 + 0.8 + i * 1.6, lx1 + 1.1, y + 0.9, z0 + 1.6 + i * 1.6, { skip: 'y', color: grey(0.85) });
  }
}

// ------------------------------------------------------------------------------------------------ generator: Soviet towers
const AC_COL = (seed, e) => hsh(seed, e.run, e.t) < 0.45;
function genTower(s) {
  const { nx, nz, mask } = s, cells = mask.reduce((a, v) => a + v, 0); if (cells < 110) return null;
  let i0 = nx, i1 = 0, j0 = nz, j1 = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (mask[i + j * nx]) { i0 = Math.min(i0, i); i1 = Math.max(i1, i + 1); j0 = Math.min(j0, j); j1 = Math.max(j1, j + 1); }
  const aspect = Math.max(i1 - i0, j1 - j0) / Math.min(i1 - i0, j1 - j0), R = RNG((s.seed ^ 0x7a3f12c9) >>> 0);
  let look = aspect > 1.35 ? (R.chance(0.75) ? 'fin' : 'round') : (R.chance(0.3) ? 'fin' : 'round'); if (aspect > 2.2) look = 'fin';
  const style = look === 'round' ? R.pick(['tower_white', 'tower_white', 'tower_grey']) : R.pick(['tower_cream', 'tower_sand']), S = STYLES[style];
  const shop = !!s.shop, storeys = Math.max(2, Math.min(60, s.levels || 16)), g0 = shop ? 4.5 : 3.0;
  const ctx = makeCtx(s, { W: 3, rows: stairCells(g0) + 2, flat: 34, room: 10 }); if (!ctx) return null;
  const bp = newBlueprint(nx, nz, style, storeys + 1, 3.0); bp.seed = s.seed; bp.base = shop ? 0.15 : 0.9; bp.levels[0].h = g0; bp.levels[storeys].h = 1.5;
  bp.roof = { type: 'none' }; bp.roofMask = mask; for (const L of bp.levels) L.floor.set(mask);
  coreStairs(bp, ctx, storeys);
  const edges = facadeEdges(nx, nz, mask), front = edges.filter((e) => e.side === 'front');
  const ground = layout(ctx, 'ground', { edges, side: ['back', 'left', 'right', 'front'], shops: shop ? front : null, shopDepth: 5 }), res = layout(ctx, 'res');
  if (shop) raiseFront(bp, s, edges, 0.3, 0.25);
  bp.roomType = roomTyper(bp, [ground.role, ...Array(storeys - 1).fill(res.role)]);
  // tokens per edge (same on every living level)
  const tok = new Map();
  for (const e of edges) {
    const p = Math.min(e.t, e.n - 1 - e.t), atStart = e.t <= e.n - 1 - e.t, cv = atStart ? e.cs : e.ce, fb = e.side === 'front' || e.side === 'back'; let t;
    if (look === 'round') {
      if (fb && e.n >= 7) { if (p === 0) t = cv ? (e.side === 'front' ? 'R' : 'S') : 'w'; else if (p === 1) t = cv ? (e.side === 'front' ? 'D' : 'S') : 'x'; else if (e.n >= 13 && Math.abs(e.t - (e.n - 1) / 2) <= 1) t = 'T'; else t = ['x', 'w', 'w'][(p - 2) % 3]; }
      else if (e.n < 5) t = e.t % 2 ? 'x' : 'w'; else t = p === 0 ? 'w' : ['x', 'w', 'w'][(p - 1) % 3];
    } else { const b = Math.floor(e.t / 4), q = e.t % 4, nb = Math.ceil(e.n / 4); t = q === 0 || q === 3 ? 'x' : b > 0 && b < nb - 1 && b % 2 === 1 && Math.min(e.n - 4 * b, 4) === 4 ? 'L' : 'w'; }
    tok.set(e, t);
  }
  // S pairs at the corners: S1 on the first edge in frame order
  for (const e of edges) if (tok.get(e) === 'S') tok.set(e, e.t === 0 || e.t === e.n - 2 ? 'S1' : 'S2');
  for (const e of edges) if (tok.get(e) === 'L') tok.set(e, e.t % 4 === 1 ? 'L1' : 'L2');
  const states = (e, k) => (hsh(s.seed, e.run, e.t, k) < S.glazeP ? 'glazed' : 'open');
  const pick = (e, k, lay) => {
    const r = lay.role[e.cell], t = tok.get(e), top = k === storeys - 1, att = [];
    if (look === 'fin' && (e.t % 4 === 0 || e.t === e.n - 1)) att.push(['tower_fin', { end: e.t === e.n - 1 && e.t % 4 !== 0 }]);
    if (look === 'fin' && e.t === e.n - 1 && e.t % 4 === 0) att.push(['tower_fin', { end: true }]);
    if (k === 0) {
      if (lay.entrance === e) return ['tower_door', null, null, [...att, ['tower_entrance']]];
      if (r === 4) { const door = e.t % 4 === 1 || e.n < 3, a = []; if (e.t % 4 === 1 || e.n < 3) a.push(['nb_fascia', { tint: R.pick(FASCIA), a: -1.5, b: 3.0, uv: signUV(SHOP_SIGNS[(e.unit ?? 0) * 7 % SHOP_SIGNS.length]) }]); else a.push(['nb_fascia', { tint: FASCIA[0] }]); return [door ? 'nb_shop_door' : 'nb_shop', null, null, [...att, ...a]]; }
      return [t === 'x' ? 'wall' : 'nb_win', null, null, att];
    }
    if (r === 3) return [e.t % 2 ? 'nb_win' : 'wall', null, { narrow: true }, att];
    const ac = (u) => (AC_COL(s.seed, e) && hsh(s.seed, e.run, e.t, k, 7) < 0.85 ? [['nb_ac', { u, y: 0.3 }]] : []);
    const band = look === 'fin' ? [['tower_band', { y0: 0, y1: 0.9 }]] : [['tower_band', { y0: 0, y1: 0.85 }]];
    switch (t) {
      case 'R': return ['nb_win', null, null, [...att, ['tower_round', { at: e.t === 0 ? 'start' : 'end', cap: top, state: states(e, k), col: (k % 3 === 2 ? TERRA : null) }]]];
      case 'D': return ['nb_balcdoor', null, null, att];
      case 'S1': return ['nb_win', null, null, [...att, ['tower_balcony', { w: 2, c0: e.t === 0 && e.cs, c1: e.t === e.n - 2 && e.ce, cap: top, state: states(e, k) }]]];
      case 'S2': return ['nb_balcdoor', null, null, att];
      case 'T': return ['nb_win', null, null, [...att, ['tower_lattice']]];
      case 'L1': return ['nb_loggia', null, { jr: true, state: states(e, k) }, att];
      case 'L2': { const st = states({ run: e.run, t: e.t - 1 }, k); return ['nb_loggia', null, { jl: true, state: st }, att]; }
      case 'x': return ['wall', null, null, [...att, ...ac(0.35)]];
      default: return ['nb_win', null, null, [...att, ...band, ...(look === 'fin' ? ac(1.55) : [])]];
    }
  };
  for (let k = 0; k < storeys; k++) placeLevel(bp, k, k === 0 ? ground : res, edges, pick);
  roofLevel(bp, ctx, storeys, 'tower_attic', style);
  if (look === 'fin') for (const e of edges) if (e.t % 4 === 0 || e.t === e.n - 1) bp.levels[storeys].att.push([e.i, e.j, e.axis, e.face, 'tower_fin', { end: e.t === e.n - 1 && e.t % 4 !== 0, cap: true }]);
  const ytop = bp.base + bp.levels.slice(0, storeys).reduce((a, L) => a + L.h, 0);
  bp.draw = (g, lod) => {
    roofDraw(g, bp, ctx, ytop, S, lod);
    if (!lod) lobbyDraw(g, bp, ground, bp.base, false);
    if (lod) return;
    for (const { ci, cj } of ctx.cores) {                                     // antenna masts and brick vent stacks
      const x = (ci + 1) * CELL, z = (cj + 1) * CELL;
      for (const [dx, h] of [[-0.6, 6.5], [1.6, 4.5]]) { g.bar('steel', [x + dx, ytop + 3.2, z], [x + dx, ytop + 3.2 + h, z], 0.04, 0.02, { seg: 4 }); for (const kk of [0.55, 0.75, 0.92]) g.bar('steel', [x + dx - 0.6, ytop + 3.2 + h * kk, z], [x + dx + 0.6, ytop + 3.2 + h * kk, z], 0.012, 0.012, { seg: 3 }); }
    }
    for (const e of edges) if (e.t === Math.floor(e.n / 2) && e.n >= 6) { const c = e.cell, i = c % nx, j = (c - i) / nx; const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; if (ctx.role[c] === 1) g.box('brick_yellow_b', x - 0.6, ytop, z - 0.45, x + 0.6, ytop + 1.3, z + 0.45, { skip: 'y' }); }
  };
  return bp;
}

// ------------------------------------------------------------------------------------------------ generator: new-builds
const NB_SKINS = {
  stripe: { body: ['nb_white', 'nb_cream'], acc: ['nb_acc_grey', 'nb_acc_terra', 'nb_acc_teal', 'nb_acc_yellow'], ground: 'nb_acc_grey', front: 'W', fu: 'xwBBwxW', back: 'W', bu: 'xwLLwxW', sides: 'W', su: 'xwxW' },
  brick: { body: ['nb_brick_beige', 'nb_brick_brown'], ground: 'nb_stone', front: 'w', fu: 'xFxwBBw', back: 'w', bu: 'xwBBwxF', sides: 'w', su: 'xwxF' },
  stone: { body: ['nb_light'], ground: 'nb_stone', low: 2, front: 'w', fu: 'xLLxwBBw', back: 'w', bu: 'xwBBwxF', sides: 'w', su: 'xwx' },
  vent: { body: ['nb_vent_sand', 'nb_vent_grey'], acc: ['nb_vent_dark'], ground: 'nb_stone', front: 'X', fu: 'vvXBBX', back: 'X', bu: 'wvXBBX', sides: 'X', su: 'vwX' },
};
function pairUp(list) {
  for (let t = 0; t < list.length; t++) {
    const a = list[t]; if (a !== 'B' && a !== 'L') continue;
    if (list[t + 1] === a) { list[t] = a + '1'; list[t + 1] = a + '2'; t++; } else list[t] = a === 'B' ? 'F' : 'L0';
  }
}
function genNewbuild(s, hi) {
  const { nx, nz, mask } = s, cells = mask.reduce((a, v) => a + v, 0); if (cells < 60) return null;
  const R = RNG((s.seed ^ (hi ? 0x1f2e3d4c : 0x6b8b4567)) >>> 0), storeys = Math.max(2, Math.min(60, s.levels || 16));
  const skinName = hi ? R.pick(['glass', 'glass', 'stone']) : R.pick(storeys >= 14 ? ['stripe', 'vent', 'vent', 'brick', 'stone'] : ['stripe', 'stripe', 'brick', 'stone', 'vent']);
  const skin = NB_SKINS[skinName] || {}, body = hi ? (skinName === 'glass' ? R.pick(['hr_glass_blue', 'hr_glass_grey']) : R.pick(['hr_stone', 'hr_stone_warm'])) : R.pick(skin.body);
  const acc = skin.acc ? R.pick(skin.acc) : body, S = STYLES[body];
  const commercial = !!s.shop || hi || R.chance(0.8) || ['GROCERY', 'FOOD', 'RETAIL', 'HARDWARE', 'MALL'].includes(s.kind);
  const nl = storeys >= 30 ? 3 : storeys >= 17 ? 2 : 1, g0 = 4.5;
  const ctx = makeCtx(s, { W: 2 + nl, rows: stairCells(g0) + 2, flat: hi ? 42 : 34, room: hi ? 12 : 10, perCore: hi ? 300 : 230 }); if (!ctx) return null;
  const bp = newBlueprint(nx, nz, body, storeys + 1, 3.0); bp.seed = s.seed; bp.base = 0.15; bp.levels[0].h = g0; bp.levels[storeys].h = 1.2;
  bp.roof = { type: 'none' }; bp.roofMask = mask; for (const L of bp.levels) L.floor.set(mask);
  coreStairs(bp, ctx, storeys);
  const edges = facadeEdges(nx, nz, mask);
  // commercial frontage: the street side, and side walls within 4 cells of a convex front corner
  const shops = commercial ? edges.filter((e) => e.side === 'front' || ((e.side === 'left' || e.side === 'right') && ((e.side === 'right' ? e.t : e.n - 1 - e.t) < 4) && (e.side === 'right' ? e.cs : e.ce))) : [];
  const ground = layout(ctx, 'ground', { edges, side: ['back', 'left', 'right', 'front'], shops, shopDepth: 6 }), res = layout(ctx, 'res');
  if (commercial && !hi) raiseFront(bp, s, edges, 0.15, 0.25);
  bp.roomType = roomTyper(bp, [ground.role, ...Array(storeys - 1).fill(res.role)]);
  // facade tokens
  const tok = new Map(), byRun = new Map(); for (const e of edges) (byRun.get(e.run) || byRun.set(e.run, []).get(e.run)).push(e);
  for (const list of byRun.values()) {
    list.sort((a, b) => a.t - b.t); const e0 = list[0], n = e0.n;
    let seq;
    if (hi) seq = list.map((e) => { const p = Math.min(e.t, n - 1 - e.t); return p === 0 ? 'g' : (p % 4 === 0 ? 'P' : (e.side === 'front' || e.side === 'back') && p % 4 === 2 && n >= 8 ? 'Bg' : 'g'); });
    else {
      const [c0, u] = e0.side === 'front' ? [skin.front, skin.fu] : e0.side === 'back' ? [skin.back, skin.bu] : [skin.sides, skin.su];
      seq = list.map((e) => { const p = Math.min(e.t, n - 1 - e.t); return p === 0 ? c0 : u[(p - 1) % u.length]; });
      if (n < 4) seq = seq.map((x) => (x === 'B' || x === 'L' ? 'w' : x));
      pairUp(seq);
    }
    list.forEach((e, k) => tok.set(e, seq[k]));
  }
  const bal = (e, k) => { const h = hsh(s.seed, e.run, e.t, k); return h < S.rawP ? 'raw' : h < S.rawP + S.glazeP ? 'glazed' : 'open'; };
  const unitCol = new Map();
  const pick = (e, k, lay) => {
    const r = lay.role[e.cell], t = tok.get(e), top = k === storeys - 1, low = skin.low && k < skin.low, st0 = low ? skin.ground : null;
    if (k === 0) {
      const gs = hi ? null : skin.ground;
      if (lay.entrance === e) return hi ? ['hr_door', gs, null, [['hr_canopy']]] : ['nb_door', gs, null, [['nb_porch']]];
      if (r === 4) {
        const u = e.unit ?? 0; if (!unitCol.has(u)) unitCol.set(u, R.pick(FASCIA)); const door = e.t % 4 === 1 || e.n < 3;
        const fa = hi ? [] : [['nb_fascia', { tint: unitCol.get(u), ...(e.t % 4 === 1 && e.t + 2 < e.n ? { a: -0.3, b: 3.3, uv: signUV(SHOP_SIGNS[u * 5 % SHOP_SIGNS.length]) } : {}) }]];
        return [door ? 'nb_shop_door' : 'nb_shop', gs, null, fa];
      }
      if (hi) return [e.t % 4 === 0 ? 'hr_pier' : 'hr_glass', null, null, null];
      return [e.t % 2 ? 'wall' : 'nb_win', gs, null, null];
    }
    if (r === 3) return [hi ? 'hr_glass' : e.t % 2 ? 'nb_win' : 'wall', st0, hi ? null : { narrow: true }, null];
    if (hi) {
      if (t === 'P') return ['hr_pier', null, null, null];
      if (t === 'Bg') return ['hr_glass', null, null, r === 2 ? null : [['nb_balcony', { w: 1, rail: 'glass', tidy: true, state: hsh(s.seed, e.run, e.t, k) < 0.08 ? 'glazed' : 'open', cap: top }]]];
      return ['hr_glass', null, null, null];
    }
    const acc0 = t === 'W' || t === 'X' ? acc : st0, flatish = r === 1;
    const ac = (AC_COL(s.seed, e) && hsh(s.seed, e.run, e.t, k, 7) < 0.85 && R.chance(S.acP / 0.55)) ? [['nb_ac', { u: 0.35, y: 0.25 }]] : null;
    switch (t) {
      case 'w': case 'W': return ['nb_win', acc0, null, null];
      case 'v': return ['nb_win_tall', acc0, null, null];
      case 'x': case 'X': return ['wall', acc0, null, ac];
      case 'F': return [flatish ? 'nb_french' : 'nb_win', st0, null, null];
      case 'B1': if (!flatish) return ['nb_win', st0, null, null]; { const sb = bal(e, k); return ['nb_balcdoor', st0, sb === 'raw' ? { void: true } : null, [['nb_balcony', { w: 2, state: sb, c0: e.t === 0 && e.cs, c1: e.t + 1 === e.n - 1 && e.ce, cap: top }]]]; }
      case 'B2': return [flatish ? 'nb_win_tall' : 'nb_win', st0, { rail: false }, null];
      case 'L1': return flatish ? ['nb_loggia', st0, { jr: true, state: bal(e, k) === 'glazed' ? 'glazed' : 'open' }, null] : ['nb_win', st0, null, null];
      case 'L2': return flatish ? ['nb_loggia', st0, { jl: true, state: bal({ run: e.run, t: e.t - 1 }, k) === 'glazed' ? 'glazed' : 'open' }, null] : ['nb_win', st0, null, null];
      case 'L0': return flatish ? ['nb_loggia', st0, { state: bal(e, k) === 'glazed' ? 'glazed' : 'open' }, null] : ['nb_win', st0, null, null];
      default: return ['nb_win', st0, null, null];
    }
  };
  for (let k = 0; k < storeys; k++) placeLevel(bp, k, k === 0 ? ground : res, edges, pick);
  roofLevel(bp, ctx, storeys, 'nb_parapet', null);
  const ytop = bp.base + bp.levels.slice(0, storeys).reduce((a, L) => a + L.h, 0);
  bp.draw = (g, lod) => {
    roofDraw(g, bp, ctx, ytop, S, lod);
    if (!lod) lobbyDraw(g, bp, ground, bp.base, true);
    if (hi) crownDraw(g, bp, edges, ytop, S, lod, storeys);
    else if (skinName === 'stone' && lod < 2) for (const e of edges) { if (e.t % 4) continue; const P = edgeM(e, ytop + 1.1); g.push(P); g.box(S.ext, -0.2, 0, -0.1, 0.2, 1.7, 0.3, { skip: 'y', color: S.extTint }); g.box(S.ext, -0.2, 1.7, -0.1, Math.min(4, e.n - e.t) * CELL + 0.2, 2.1, 0.3, { color: S.extTint }); g.pop(); }
  };
  return bp;
}
// edge frame of a facade edge at height y (copy of grid.js edgeMatrix for one edge)
function edgeM(e, y) { const x = e.i * CELL, z = e.j * CELL; if (e.axis === 0) return e.face >= 0 ? M.translate(x, y, z) : M.mul(M.translate(x + CELL, y, z), M.rotY(Math.PI)); return e.face >= 0 ? M.mul(M.translate(x, y, z + CELL), M.rotY(Math.PI / 2)) : M.mul(M.translate(x, y, z), M.rotY(-Math.PI / 2)); }
// High-rise crown: stone fins carried 4.5 m above the roof on every pier line, a frame beam, and a lit line under it.
function crownDraw(g, bp, edges, y, S, lod, storeys) {
  for (const e of edges) {
    const P = edgeM(e, y); g.push(P); const pier = Math.min(e.t, e.n - 1 - e.t) % 4 === 0;
    if (pier) g.box(S.accent, -0.15, 0, -0.1, 0.15, 4.5, 0.55, { skip: 'y', color: S.accentTint });
    g.box(S.accent, 0, 3.9, 0.1, CELL, 4.5, 0.55, { only: lod >= 2 ? 'Z' : 'ZYy', color: S.accentTint });
    if (lod < 2) g.box('lamp_lens', 0, 3.84, 0.4, CELL, 3.9, 0.5, { only: 'yZ', color: [0.9, 0.95, 1.0] });
    g.pop();
  }
}

// ------------------------------------------------------------------------------------------------ registration
const KINDS = ['APT', 'HOUSE', 'GROCERY', 'FOOD', 'RETAIL', 'HARDWARE', 'MALL'];
defGenerator('tower', { use: { struct: ['BLOCK'], kinds: KINDS, levels: [11, 18], depth: [13.5, 60], area: [250, 2600], weight: 2 }, gen: genTower });
defGenerator('newbuild', { use: { struct: ['BLOCK'], kinds: KINDS, levels: [9, 30], depth: [12, 400], weight: 1.2 }, gen: (s) => genNewbuild(s, false) });
defGenerator('highrise', { use: { struct: ['BLOCK'], kinds: [...KINDS, 'HOTEL'], levels: [20, 60], depth: [15, 400], weight: 1 }, gen: (s) => genNewbuild(s, true) });

// Showcase for review shots (never picked by the city): 16 x 4 cells, 3 levels, every piece once. kit.html?gen=nbshow&nx=16&nz=4&levels=3&kind=tower_white
defGenerator('nbshow', { use: { struct: ['NONE'] }, gen(s) {
  const style = STYLES[s.kind] ? s.kind : 'tower_white', nx = 16, nz = 4, bp = newBlueprint(nx, nz, style, 3, 3.0); bp.seed = s.seed; bp.base = 0.9;
  bp.levels[0].h = 4.5; bp.levels[2].h = 1.5; const m = new Uint8Array(nx * nz).fill(1); for (const L of bp.levels) L.floor.set(m); bp.roof = { type: 'flat', parapet: false };
  const F = (k, i, p, o, att) => { bp.levels[k].walls.push([i, nz, 0, 1, p, null, o || null]); for (const a of att || []) bp.levels[k].att.push([i, nz, 0, 1, a[0], a[1] || null]); };
  for (let i = 0; i < nx; i++) {
    if (i < 4) F(0, i, i === 1 ? 'nb_shop_door' : 'nb_shop', null, [['nb_fascia', i === 1 ? { a: -1.5, b: 3.0, uv: signUV(SHOP_SIGNS[0]) } : {}]]);
    else if (i === 5) F(0, i, 'nb_door', null, [['nb_porch']]); else if (i === 8) F(0, i, 'tower_door', null, [['tower_entrance']]); else if (i === 11) F(0, i, 'hr_door', null, [['hr_canopy']]);
    else if (i >= 12) F(0, i, 'hr_glass'); else F(0, i, 'nb_win');
    F(2, i, 'tower_attic');
  }
  const L1 = [['nb_win', null, [['tower_round', { at: 'start', cap: true }]]], ['nb_balcdoor'], ['nb_win', null, [['tower_band']]], ['nb_win', null, [['tower_lattice']]], ['nb_french'],
    ['nb_balcdoor', null, [['nb_balcony', { w: 2 }]]], ['nb_win_tall', { rail: false }], ['nb_loggia', { jr: true, state: 'open' }], ['nb_loggia', { jl: true, state: 'open' }], ['nb_loggia', { state: 'glazed' }],
    ['nb_balcdoor', null, [['tower_balcony', { w: 2 }]]], ['nb_win'], ['wall', null, [['nb_ac']]], ['nb_win', null, [['tower_fin']]], ['nb_balcdoor', null, [['nb_balcony', { w: 1, rail: 'glass' }]]], ['hr_pier']];
  L1.forEach(([p, o, a], i) => F(1, i, p, o, a));
  return bp;
} });
