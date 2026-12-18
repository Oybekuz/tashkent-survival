// 2-5 storey walk-up blocks (brick, plaster, panel; families A & B) and 2-3 storey stalinkas (family F) on the construction grid.
import { M, RNG, hex } from './geo.js';
import { grade, gradeRGB, WALL, ACCENT } from './palette.js';
import { defMaterial } from './materials.js';
import { windowUnit, grille, acUnit, pickGlass, glassTint, FRAME_COLS, WALL_COLS, CLOTH as CLOTH0, DOOR_COLS } from './bld.js';
import { CELL, WT, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, glaze, STYLES, stairCells } from './grid.js';
import { partition, addStairs } from './grid_base.js';
import { signUV, signIndex } from '../w/kitcanvas.js';

defMaterial('aptpanel_paint', { tex: 'painted_plaster_wall', tile: 3.0 });
defMaterial('aptpanel_pebble', { tex: 'gravel_floor', tile: 1.3, color: [1.15, 1.25, 1.45] });
defMaterial('aptpanel_tile', { tex: 'floor_tiles_06', tile: 0.3, color: [1.4, 1.4, 1.4] });
defMaterial('aptpanel_stucco', { tex: 'painted_plaster_wall', tile: 3.0 });
defMaterial('aptpanel_roof', { tex: 'corrugated_iron_02', tile: 1.4, color: [2.0, 2.0, 2.0] });

const ZF = WT / 2;
const grey = (v) => [v, v, v];
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const G = (h, k = WALL) => hex(grade(h, k));
const T = (h, k = 1.5, g = WALL) => hex(grade(h, g)).map((v) => v * k);

const CLOTH = CLOTH0.map((c) => gradeRGB(c, ACCENT));
const JOINT = [0.3, 0.29, 0.28];
const FELT = [0.6, 0.59, 0.56];
const RUST = G(0x7a5540, ACCENT);
const PIPE = grey(0.42);
const ST_FRAMES = [0xf0ede4, 0x5c4028, 0x4f7797, 0xd8d2c0].map((h) => G(h, ACCENT));
const DOOR_GRADED = DOOR_COLS.map((c) => gradeRGB(c, ACCENT));
const FASCIA = [0x2b2d30, 0x2b2d30, 0x33363a, 0x8a2a22, 0x2f6b4a, 0x1f4f8f, 0xc9641e, 0xe9e6dc].map((h) => G(h, ACCENT));
const ROOF_COLS = [0x8c4a44, 0x3f8a5a, 0x8b9096].map((h) => T(h, 1.45, WALL));
const SHOP_SIGNS = [
  'NON', 'DORIXONA', 'OZIQ-OVQAT', 'SARTAROSH', 'GO\'SHT', 'MEVA-SABZAVOT', 'KAFE', 'TELEFON',
  'KIYIM', 'POYABZAL', 'GULLAR', 'XO\'JALIK MOLLARI', 'TIKUVCHILIK', 'SOMSA', '24 SOAT', 'KITOBLAR',
].map(signIndex).filter((i) => i >= 0);
const DORIXONA_IDX = signIndex('DORIXONA');

// ------------------------------------------------------------------------------------------------ styles
const BASE_STYLE = {
  family: 'aptpanel',
  int: 'plaster_white',
  intTint: [1.02, 1.0, 0.97],
  plinth: 'plaster_worn',
  plinthH: 0,
  trim: 'concrete',
  trimTint: [1, 1, 1],
  reveal: 0.16,
  glassLit: 0.09,
  floor: 'wood',
  frames: FRAME_COLS.map((c) => gradeRGB(c, ACCENT)),
  grilles: 0.85,
};

defStyle('aptpanel_white', {
  ...BASE_STYLE,
  ext: 'aptpanel_paint', extTint: T(0xe6e4de, 1.55), plinthTint: G(0x3d5a4c),
  window: { w: 1.3, h: 1.45, sill: 0.9 }, joints: true, tone: 0.045, mode: 'p0', eave: true,
  accent: T(0x8fa9b4, 1.4, ACCENT), gableWin: true, hut: 'plaster_worn',
});
defStyle('aptpanel_grey', {
  ...BASE_STYLE,
  ext: 'aptpanel_paint', extTint: T(0xcfcfcb, 1.55), plinthTint: G(0x55585a),
  window: { w: 1.3, h: 1.45, sill: 0.9 }, joints: true, tone: 0.045, mode: 'p0', eave: true,
  accent: T(0xb9c2c0, 1.35, ACCENT), gableWin: true, hut: 'plaster_worn',
});
defStyle('aptpanel_cream', {
  ...BASE_STYLE,
  ext: 'aptpanel_pebble', extTint: gradeRGB([1, 1, 1], WALL, 0.96), plinthTint: G(0x6b3a30),
  window: { w: 1.3, h: 1.45, sill: 0.9 }, joints: true, tone: 0.04, mode: 'lg',
  parCols: [T(0xa8503c, 1.3, ACCENT), T(0xb4b7ba, 1.4, ACCENT), T(0xd6b25e, 1.4, ACCENT)],
  accent: T(0xa8503c, 1.3, ACCENT), hut: 'brick_yellow_b',
});
defStyle('aptpanel_cream_b', {
  ...BASE_STYLE,
  ext: 'aptpanel_pebble', extTint: gradeRGB([1.04, 0.97, 0.86], WALL, 0.96), plinthTint: G(0x6b3a30),
  window: { w: 1.3, h: 1.45, sill: 0.9 }, joints: true, tone: 0.04, mode: 'lg',
  parCols: [T(0xa8503c, 1.3, ACCENT), T(0xb4b7ba, 1.4, ACCENT), T(0xd6b25e, 1.4, ACCENT)],
  accent: T(0xa8503c, 1.3, ACCENT), hut: 'brick_yellow_b',
});
defStyle('aptpanel_brick', {
  ...BASE_STYLE,
  ext: 'brick_yellow', extTint: gradeRGB([1, 1, 1], WALL, 0.98), plinthTint: G(0x6b3a30),
  window: { w: 1.4, h: 1.5, sill: 0.9 }, mode: 'p1', hut: 'brick_yellow_b',
});
defStyle('aptpanel_brick_b', {
  ...BASE_STYLE,
  ext: 'brick_yellow', extTint: gradeRGB([0.94, 0.93, 0.9], WALL, 0.98), plinthTint: G(0x8a8680),
  window: { w: 1.4, h: 1.5, sill: 0.9 }, mode: 'p1', hut: 'brick_yellow_b',
});
defStyle('aptpanel_pl_cream', {
  ...BASE_STYLE,
  ext: 'plaster', extTint: T(0xdbc7a6, 1.5), plinthTint: G(0x6b3a30),
  window: { w: 1.4, h: 1.5, sill: 0.9 }, mode: 'p1', hut: 'plaster_worn',
});
defStyle('aptpanel_pl_cream_band', {
  ...BASE_STYLE,
  ext: 'plaster', extTint: T(0xdbc7a6, 1.5), plinthTint: G(0x6b3a30),
  window: { w: 1.4, h: 1.5, sill: 0.9 }, mode: 'p1', band: T(0xa0503c, 1.3, ACCENT), hut: 'plaster_worn',
});
defStyle('aptpanel_pl_ochre', {
  ...BASE_STYLE,
  ext: 'plaster', extTint: T(0xb1a26a, 1.5), plinthTint: G(0x5a3a2a),
  window: { w: 1.4, h: 1.5, sill: 0.9 }, mode: 'p1', hut: 'plaster_worn',
});
defStyle('aptpanel_pl_white', {
  ...BASE_STYLE,
  ext: 'plaster', extTint: T(0xd8cdb4, 1.5), plinthTint: G(0x6b3a30),
  window: { w: 1.4, h: 1.5, sill: 0.9 }, mode: 'p1', gableWin: true, hut: 'plaster_worn',
});

const ST_BASE = {
  ...BASE_STYLE,
  ext: 'aptpanel_stucco', trim: 'plaster_white', trimTint: [1.02, 1.02, 0.98],
  window: { w: 1.15, h: 1.65, sill: 0.8 }, rustic: 0.5, reveal: 0.2, mode: 'st',
  frames: ST_FRAMES, gableWin: true, grilles: 0.65,
};
defStyle('aptpanel_st_cream', { ...ST_BASE, extTint: T(0xe3cfa8, 1.5), plinthTint: G(0x8a7f72) });
defStyle('aptpanel_st_ochre', { ...ST_BASE, extTint: T(0xc9a35a, 1.5), plinthTint: G(0x6b5a48) });
defStyle('aptpanel_st_pink', { ...ST_BASE, extTint: T(0xd9a890, 1.5), plinthTint: G(0x7a5a50) });

const CLAD_STYLES = ['aptpanel_clad_dark', 'aptpanel_clad_stone', 'aptpanel_clad_white', 'aptpanel_clad_red', 'aptpanel_clad_tile'];
defStyle('aptpanel_clad_dark', { ...BASE_STYLE, ext: 'plaster_beige', extTint: T(0x3a3c40, 1.2), plinthTint: T(0x3a3c40, 0.96) });
defStyle('aptpanel_clad_stone', { ...BASE_STYLE, ext: 'marble', extTint: T(0xc2b3a3, 1.1), plinthTint: T(0xc2b3a3, 0.88) });
defStyle('aptpanel_clad_white', { ...BASE_STYLE, ext: 'plaster_white', extTint: [0.96, 0.95, 0.92], plinthTint: [0.76, 0.75, 0.72] });
defStyle('aptpanel_clad_red', { ...BASE_STYLE, ext: 'plaster_beige', extTint: T(0x8a3a30, 1.3), plinthTint: T(0x8a3a30, 1.04) });
defStyle('aptpanel_clad_tile', { ...BASE_STYLE, ext: 'aptpanel_tile', extTint: T(0x9a9690, 1.0), plinthTint: T(0x9a9690, 0.8) });

// ------------------------------------------------------------------------------------------------ reused & new helpers
function visor(g, R, u0, u1, y, z = 0) {
  const c = R.pick([grey(0.75), grey(0.6), G(0x8b9096), G(0x7a5a48), G(0x9fb0b8)]), d = R.range(0.4, 0.6), a = u0 - 0.12, b = u1 + 0.12;
  g.quad('metal_corrugated', [a, y, z + d], [b, y, z + d], [b, y + 0.22, z], [a, y + 0.22, z], { color: c, double: true });
  g.tri('metal_corrugated', [a, y, z + d], [a, y + 0.22, z], [a, y, z], { color: c, double: true });
  g.tri('metal_corrugated', [b, y, z + d], [b, y, z], [b, y + 0.22, z], { color: c, double: true });
}
function laundry(g, R, u0, u1, y, z0, z1, n = 2) {
  for (const u of [u0, u1]) g.box('metal_dark', u - 0.012, y - 0.012, z0, u + 0.012, y + 0.012, z1, { skip: 'z' });
  for (let i = 0; i < n; i++) {
    const z = z1 - 0.03 - i * (z1 - z0 - 0.1) / Math.max(1, n - 1 || 1) * (n > 1 ? 1 : 0);
    g.box('rubber', u0, y - 0.004, z - 0.004, u1, y + 0.004, z + 0.004, { only: 'ZY' });
    let u = u0 + R.range(0.03, 0.2);
    while (u < u1 - 0.3) {
      const w = R.range(0.22, 0.55), hh = R.range(0.35, 0.8);
      if (R.chance(0.7)) g.quad('cloth', [u, y - hh, z], [u + w, y - hh, z + R.range(-0.03, 0.03)], [u + w, y, z], [u, y, z], { color: R.pick(CLOTH), double: true });
      u += w + R.range(0.03, 0.2);
    }
  }
}
function frameGrid(g, us, ys, z, t, col, dz = 0.045) {
  const u0 = us[0], u1 = us[us.length - 1], y0 = ys[0], y1 = ys[ys.length - 1];
  us.forEach((u, i) => { const a = i === 0 ? u : i === us.length - 1 ? u - t : u - t / 2; g.box('frame', a, y0, z, a + t, y1, z + dz, i === 0 || i === us.length - 1 ? { skip: 'zyY', color: col } : { only: 'Z', color: col }); });
  ys.forEach((y, i) => { const a = i === 0 ? y : i === ys.length - 1 ? y - t : y - t / 2; g.box('frame', u0, a, z, u1, a + t, z + dz, i === 0 || i === ys.length - 1 ? { skip: 'zxX', color: col } : { only: 'Z', color: col }); });
}
function downpipe(g, u, y0, y1, o = {}) {
  const c = o.color || PIPE, z = 0.1;
  g.cyl('metal_paint', u, z, y0 + (o.foot ? 0.35 : 0), y1, 0.055, 0.055, { seg: 4, color: c });
  if (o.foot) g.bar('metal_paint', [u, y0 + 0.35, z], [u, y0 + 0.12, z + 0.3], 0.055, 0.055, { seg: 4, color: c });
  if (o.head) g.box('metal_paint', u - 0.13, y1 - 0.02, 0.0, u + 0.13, y1 + 0.2, 0.26, { skip: 'z', color: c });
  for (let y = y0 + 1.2; y < y1 - 0.2; y += 3.0) g.box('metal_dark', u - 0.07, y, 0, u + 0.07, y + 0.03, 0.17, { skip: 'z' });
}
function balc(g, seed, u0, u1, y0, o) {
  const R = RNG(seed), lod = o.lod || 0, d = o.dep, h = o.h || 3.0, hp = o.hp || 1.0, yt = y0 + h - 0.16, w = u1 - u0;
  const r = R(); const kind = o.kind || (r < 0.5 ? 'glazed' : r < 0.64 ? 'brick' : r < 0.86 ? 'open' : 'cage');
  const pc = o.parCol || R.pick([0x9fb0b8, 0x7f9a86, 0xb8a078, 0x8a6a5a, 0xc8c8c0, 0x6f8fa8, 0xd8d4c8].map((v) => G(v, ACCENT)));
  if (d > 0.01) g.box('concrete', u0, y0 - 0.14, 0, u1, y0, d, lod ? { only: 'ZyxX' } : { skip: 'z' });
  if (o.roof) g.box('concrete', u0 - 0.04, y0 + h - 0.11, 0, u1 + 0.04, y0 + h - 0.03, d + 0.08, lod ? { only: 'ZY' } : { skip: 'z' });
  const sides = d > 0.15;
  if (kind === 'brick') {
    const mat = R.pick(['brick_red', 'brick_yellow_b', 'brick_yellow', 'plaster_worn']); const yb = yt + (o.roof ? 0.05 : 0.02);
    g.box(mat, u0, y0, 0, u1, yb, d, { skip: sides ? 'zyY' : 'zyYxX' });
    const w0 = u0 + R.range(0.45, 0.7), w1 = u1 - R.range(0.45, 0.7), s0 = y0 + 1.0, s1 = y0 + 2.25;
    g.box(pickGlass(R), w0, s0, d, w1, s1, d + 0.012, { only: 'Z', color: glassTint(R), fit: true });
    if (!lod) {
      frameGrid(g, [w0, (w0 + w1) / 2, w1], [s0, s1], d + 0.012, 0.06, R.pick(FRAME_COLS), 0.035);
      g.box('concrete', w0 - 0.05, s0 - 0.05, d, w1 + 0.05, s0, d + 0.07, { skip: 'z' });
      if (R.chance(0.5)) acUnit(g, R, u0 + 0.1, y0 + 0.15, d);
    }
    return;
  }
  const clad = o.par === 'bars' && (kind === 'glazed' ? R.chance(0.8) : R.chance(0.35));
  if (o.par === 'solid') {
    g.box(o.parMat || 'aptpanel_tile', u0, y0, d - 0.1, u1, y0 + hp, d, { skip: sides ? 'y' : 'yxX', color: o.parCol });
    if (sides) { g.box(o.parMat || 'aptpanel_tile', u0, y0, 0, u0 + 0.1, y0 + hp, d - 0.1, { skip: 'yzZ', color: o.parCol }); g.box(o.parMat || 'aptpanel_tile', u1 - 0.1, y0, 0, u1, y0 + hp, d - 0.1, { skip: 'yzZ', color: o.parCol }); }
    if (!lod) g.box('concrete', u0 - 0.02, y0 + hp, d - 0.13, u1 + 0.02, y0 + hp + 0.05, d + 0.03, { skip: 'z' });
  } else if (lod || clad) {
    const mat = R.chance(0.5) ? 'metal_corrugated' : 'plaster';
    g.box(mat, u0, y0 + 0.05, d - 0.035, u1, y0 + hp, d, { skip: 'y', color: pc });
    if (sides) { g.box(mat, u0, y0 + 0.05, 0, u0 + 0.035, y0 + hp, d - 0.035, { skip: 'yzZ', color: pc }); g.box(mat, u1 - 0.035, y0 + 0.05, 0, u1, y0 + hp, d - 0.035, { skip: 'yzZ', color: pc }); }
  }
  if (o.par === 'bars' && !lod) {
    const rc = clad ? mulc(pc, 0.7) : R.pick([grey(0.08), G(0x5a6a72), G(0x6b3a30), grey(0.75)]);
    for (const y of [y0 + 0.07, y0 + hp]) {
      g.box('metal_paint', u0, y - 0.02, d - 0.02, u1, y + 0.02, d + 0.02, { only: 'ZYy', color: rc });
      if (sides) for (const u of [u0, u1 - 0.04]) g.box('metal_paint', u, y - 0.02, 0, u + 0.04, y + 0.02, d - 0.02, { only: u < CELL ? 'xY' : 'XY', color: rc });
    }
    for (const u of [u0, u1 - 0.04]) g.box('metal_paint', u, y0, d - 0.02, u + 0.04, y0 + hp, d + 0.02, { only: u < CELL ? 'Zx' : 'ZX', color: rc });
    if (!clad) {
      const n = Math.round(w / 0.22);
      for (let i = 1; i < n; i++) { const u = u0 + w * i / n; g.box('metal_paint', u - 0.02, y0 + 0.09, d - 0.004, u + 0.02, y0 + hp - 0.02, d + 0.004, { only: 'Z', color: rc }); }
      if (sides) for (let i = 1; i < 3; i++) for (const u of [u0 + 0.02, u1 - 0.02]) g.box('metal_paint', u - 0.004, y0 + 0.09, d * i / 3 - 0.02, u + 0.004, y0 + hp - 0.02, d * i / 3 + 0.02, { only: u < CELL ? 'x' : 'X', color: rc });
    }
  }
  if (kind === 'open') {
    if (lod) return;
    if (R.chance(0.75)) laundry(g, R, u0 + 0.1, u1 - 0.1, y0 + h - 0.75, Math.min(0, d - 0.5), d - 0.08, 2);
    if (R.chance(0.5)) { const a = u0 + R.range(0.15, w - 0.9); g.box('planks', a, y0, Math.max(d - 0.5, 0.02), a + 0.7, y0 + R.range(1.2, 1.7), d - 0.12, { skip: 'y', color: G(R.pick([0xb09a78, 0x8f8f86, 0x9aa7a0])) }); }
    if (R.chance(0.35)) g.box('plastic', u0 + 0.3, y0 + hp + 0.05, d - 0.02, u1 - 0.3, y0 + hp + 0.2, d + 0.14, { color: G(R.pick([0x6b4a3a, 0x3f5a45, 0x8a8f94])) });
    return;
  }
  if (kind === 'cage') {
    const c = R.chance(0.5) ? grey(0.85) : grey(0.05), yb = y0 + hp;
    if (lod) return;
    for (const y of [yb + 0.04, (yb + yt) / 2, yt - 0.03]) g.box('metal_paint', u0, y - 0.012, d - 0.012, u1, y + 0.012, d + 0.012, { only: 'Z', color: c });
    const n = Math.round(w / 0.22);
    for (let i = 0; i <= n; i++) { const u = u0 + 0.01 + (w - 0.02) * i / n; g.box('metal_paint', u - 0.008, yb, d - 0.008, u + 0.008, yt, d + 0.008, { only: 'Z', color: c }); }
    if (sides) for (const u of [u0 + 0.01, u1 - 0.01]) for (let i = 1; i < 3; i++) g.box('metal_paint', u - 0.008, yb, d * i / 3 - 0.008, u + 0.008, yt, d * i / 3 + 0.008, { only: u < CELL ? 'x' : 'X', color: c });
    if (R.chance(0.6)) laundry(g, R, u0 + 0.12, u1 - 0.12, yt - 0.5, Math.min(0, d - 0.5), d - 0.1, 1);
    return;
  }
  const yb = y0 + hp + (o.par === 'solid' ? 0.05 : 0), fc = R.pick(FRAME_COLS), t = R.pick([0.045, 0.06, 0.075]), n = Math.max(2, Math.round(w / R.pick([0.7, 0.9]))), zg = d - 0.045;
  const us = []; for (let i = 0; i <= n; i++) us.push(u0 + w * i / n);
  for (let i = 0; i < n; i++) {
    const q = R(); const mat = q < 0.05 ? 'planks' : q < 0.09 ? 'metal_corrugated' : pickGlass(R, 0.05);
    const col = mat === 'planks' ? G(R.pick([0xb09a78, 0x8f8f86, 0xc4b494])) : glassTint(R);
    g.box(mat, us[i], yb, zg - 0.02, us[i + 1], yt, zg, { only: 'Z', color: col, fit: true });
  }
  if (sides) for (const s of [0, 1]) { const u = s ? u1 - 0.045 : u0 + 0.025; g.box(pickGlass(R, 0.03), u, yb, 0, u + 0.02, yt, zg, { only: s ? 'X' : 'x', color: glassTint(R), fit: true }); }
  if (lod) return;
  const tr = R.chance(0.7) ? yb + (yt - yb) * R.pick([0.66, 0.74]) : 0;
  frameGrid(g, us, tr ? [yb, tr, yt] : [yb, yt], zg, t, fc);
  if (sides) for (const s of [0, 1]) { const u = s ? u1 - 0.045 : u0; for (const y of [yb, yt - t]) g.box('frame', u, y, 0, u + 0.045, y + t, zg, { skip: 'zZ', color: fc }); }
}
function shopPorch(g, R, uc, fy, dir, lod, tc) {
  const n = Math.round(fy / 0.167), rise = fy / n, go = 0.3, lw = 1.1, ld = 1.25, sc = mulc(tc, 0.85), rail = (a, b) => g.bar('steel', a, b, 0.022, 0.022, { seg: 5 });
  if (lod) {
    g.box('concrete', uc - lw, 0, 0, uc + lw, fy, ld, { skip: 'yz', color: sc });
    if (dir) g.box('concrete', dir > 0 ? uc + lw : uc - lw - n * go * 0.5, 0, 0, dir > 0 ? uc + lw + n * go * 0.5 : uc - lw, fy * 0.5, ld, { skip: 'yz', color: sc });
    else g.box('concrete', uc - lw, 0, ld, uc + lw, fy * 0.5, ld + n * go * 0.5, { skip: 'yz', color: sc });
    return;
  }
  g.box('concrete', uc - lw, 0, 0, uc + lw, fy - 0.03, ld, { skip: 'yzY', color: sc });
  g.box('aptpanel_tile', uc - lw - 0.02, fy - 0.03, 0, uc + lw + 0.02, fy, ld + 0.02, { skip: 'z', color: tc });
  for (let i = 1; i < n; i++) {
    const y1 = fy - i * rise;
    if (dir === 0) g.box('aptpanel_tile', uc - lw + 0.1, 0, ld + (i - 1) * go, uc + lw - 0.1, y1, ld + i * go, { skip: 'yz', color: tc });
    else { const a = uc + dir * (lw + (i - 1) * go), b = uc + dir * (lw + i * go); g.box('aptpanel_tile', Math.min(a, b), 0, 0, Math.max(a, b), y1, ld, { skip: 'yz' + (dir > 0 ? 'x' : 'X'), color: tc }); }
  }
  const hr = 0.95;
  if (dir === 0) {
    for (const s of [-1, 1]) {
      const u = uc + s * (lw - 0.06), ze = ld + (n - 1) * go;
      rail([u, fy, 0.08], [u, fy + hr, 0.08]); rail([u, fy, ld], [u, fy + hr, ld]); rail([u, 0, ze], [u, hr, ze]);
      rail([u, fy + hr, 0.08], [u, fy + hr, ld]); rail([u, fy + hr, ld], [u, hr, ze]);
      rail([u, fy + hr * 0.5, ld], [u, hr * 0.5, ze]); rail([u, fy + hr * 0.5, 0.08], [u, fy + hr * 0.5, ld]);
    }
  } else {
    const z = ld - 0.06, ua = uc - dir * (lw - 0.06), ub = uc + dir * lw, ue = uc + dir * (lw + (n - 1) * go);
    rail([ua, fy, z], [ua, fy + hr, z]); rail([ub, fy, z], [ub, fy + hr, z]); rail([ue, 0, z], [ue, hr, z]);
    rail([ua, fy + hr, z], [ub, fy + hr, z]); rail([ub, fy + hr, z], [ue, hr, z]);
    rail([ua, fy + hr * 0.5, z], [ub, fy + hr * 0.5, z]); rail([ub, fy + hr * 0.5, z], [ue, hr * 0.5, z]);
    rail([ua, fy, 0.08], [ua, fy + hr, 0.08]); rail([ua, fy + hr, 0.08], [ua, fy + hr, z]);
  }
}
function doorCanopy(g, R, uc, y, col) {
  const w = 0.95, d = 1.15;
  g.box('metal_paint', uc - w, y, 0, uc + w, y + 0.07, d, { skip: 'z', color: col });
  for (const s of [-1, 1]) g.bar('steel', [uc + s * (w - 0.08), y + 0.07, d - 0.12], [uc + s * (w - 0.08), y + 0.62, 0.03], 0.012, 0.012, { seg: 4 });
}
function pharmacyCross(g, u, y) {
  g.box('plastic', u - 0.03, y, 0, u + 0.03, y + 0.6, 0.66, { color: grey(0.95) });
  g.box('metal_dark', u - 0.02, y + 0.27, 0, u + 0.02, y + 0.33, 0.06);
  for (const s of [-1, 1]) {
    const x = u + s * 0.032;
    g.box('plastic', x - 0.002, y + 0.22, 0.14, x + 0.002, y + 0.38, 0.58, { only: s > 0 ? 'X' : 'x', color: G(0x1d8a54, ACCENT) });
    g.box('plastic', x - 0.002, y + 0.08, 0.28, x + 0.002, y + 0.52, 0.44, { only: s > 0 ? 'X' : 'x', color: G(0x1d8a54, ACCENT) });
  }
}

const toneOf = (c, k = 0) => (Array.isArray(c.opt?.t) ? c.opt.t[k] : (c.opt?.t ?? 1));
const tinted = (c, v = 1) => ({ ...c, style: { ...c.style, extTint: mulc(c.style.extTint, v) } });
// door: [u0, u1, v1] an opening cut out of the face (its leaf is a door of its own, grid.js leafLook), dark behind
function flatWall(g, c, glassRects = [], door = null) {
  const S = c.style;
  const fm = c.outside ? S.ext : S.int, ft = c.outside ? mulc(S.extTint, toneOf(c)) : S.intTint, uvo = [c.u0 || 0, c.v0 || 0];
  if (door) {
    const [u0, u1, v1] = door;
    for (const [a, b, p, q] of [[0, u0, 0, c.h], [u1, CELL, 0, c.h], [u0, u1, v1, c.h]]) g.box(fm, a, p, ZF - 0.01, b, q, ZF, { only: 'Z', color: ft, uvo });
    g.box(fm, u0, 0, ZF - 0.4, u1, v1, ZF - 0.39, { only: 'Z', color: [0.06, 0.06, 0.06] });
  } else g.box(fm, 0, 0, ZF - 0.01, CELL, c.h, ZF, { only: 'Z', color: ft, uvo });
  if (!c.outside) return;
  for (const [u0, u1, v0, v1] of glassRects) {
    g.box(pickGlass(c.R, S.glassLit), u0, v0, ZF + 0.002, u1, v1, ZF + 0.004, { only: 'Z', fit: true, color: glassTint(c.R) });
  }
}
function hsegs(holes, y, x0 = 0, x1 = CELL) {
  const cuts = holes.filter(([, , v0, v1]) => y > v0 - 0.01 && y < v1 + 0.01).map(([u0, u1]) => [u0, u1]).sort((a, b) => a[0] - b[0]);
  const out = []; let u = x0;
  for (const [a, b] of cuts) { if (a > u + 0.01) out.push([u, Math.min(a, x1)]); u = Math.max(u, b); }
  if (u < x1 - 0.01) out.push([u, x1]);
  return out;
}
function deco(g, c, holes = []) {
  if (!c.outside) return;
  const S = c.style;
  if (S.joints) g.box('concrete', 0, 0, ZF - 0.004, CELL, 0.03, ZF + 0.002, { only: 'Z', color: JOINT });
  if (S.band && !c.ground) g.box('plaster', 0, -0.05, ZF, CELL, 0.05, ZF + 0.018, { only: 'ZYy', color: S.band });
  if (S.rustic && c.ground) {
    const rc = mulc(S.extTint, 0.62);
    for (let y = S.rustic; y < c.h - 0.05; y += S.rustic) {
      for (const [a, b] of hsegs(holes, y)) g.box(S.ext, a, y - 0.012, ZF, b, y + 0.012, ZF + 0.004, { only: 'Z', color: rc });
    }
  }
}
function winRect(c) {
  const w = c.style.window;
  const sill = c.h > 3.6 ? w.sill + 0.3 : w.sill;
  const top = c.h > 3.6 ? Math.min(c.h - 0.6, sill + w.h) : Math.min(c.h - 0.35, sill + w.h);
  return [CELL / 2 - w.w / 2, CELL / 2 + w.w / 2, sill, top];
}
function ends(c, proj = 0) {
  const l = c.opt?.l || 0, r = c.opt?.r || 0;
  return [l > 0 ? -(ZF + proj) : l < 0 ? ZF : 0, r > 0 ? CELL + ZF + proj : r < 0 ? CELL - ZF : CELL];
}
function edgeFrame(i, j, axis, face) {
  if (axis === 0) return face > 0 ? { o: [i, j], d: [1, 0], n: [0, 1], pos: true } : { o: [i + 1, j], d: [-1, 0], n: [0, -1], pos: false };
  return face > 0 ? { o: [i, j + 1], d: [0, -1], n: [1, 0], pos: false } : { o: [i, j], d: [0, 1], n: [-1, 0], pos: true };
}
function cornerFlags(nx, nz, mask, e) {
  const inside = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz && mask[x + z * nx] ? 1 : 0;
  const mx = e.o[0] + e.d[0] * 0.5, mz = e.o[1] + e.d[1] * 0.5;
  const ix = Math.floor(mx - e.n[0] * 0.5), iz = Math.floor(mz - e.n[1] * 0.5);
  const ox = Math.floor(mx + e.n[0] * 0.5), oz = Math.floor(mz + e.n[1] * 0.5);
  const chk = (s) => {
    const inN = inside(ix + s * e.d[0], iz + s * e.d[1]);
    const outN = inside(ox + s * e.d[0], oz + s * e.d[1]);
    if (!inN) return 1;
    if (outN) return -1;
    return 0;
  };
  return [chk(-1), chk(1)];
}

// ------------------------------------------------------------------------------------------------ wall pieces
defPiece('aptpanel_win', { family: 'aptpanel', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = winRect(c);
  if (lod >= 1) { flatWall(g, c, [h]); return; }
  const tc = tinted(c, toneOf(c));
  wallSlab(g, lod, tc, [h]);
  if (!c.outside || c.opt?.plain) {
    const z = ZF - c.style.reveal, fc = c.R.pick(c.style.frames), t = 0.06;
    g.box(pickGlass(c.R, c.style.glassLit), h[0], h[2], z - 0.02, h[1], h[3], z, { only: 'Z', color: glassTint(c.R), fit: true });
    g.box('glass_in', h[0], h[2], z - 0.04, h[1], h[3], z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
    for (const [a, b, p, q] of [[h[0], h[0] + t, h[2], h[3]], [h[1] - t, h[1], h[2], h[3]], [h[0] + t, h[1] - t, h[2], h[2] + t], [h[0] + t, h[1] - t, h[3] - t, h[3]]]) {
      g.box('frame', a, p, z, b, q, z + 0.04, { only: 'Z', color: fc });
    }
  } else {
    glaze(g, lod, c, ...h, {});
  }
  if (c.outside && c.ground && c.R.chance(c.style.grilles ?? 0.85)) grille(g, c.R, h[0], h[1], h[2], h[3], ZF + 0.03, c.opt?.plain ? 'bars' : c.R.pick(['bars', 'diamond', 'sun']));
  deco(g, c, [h]);
});

defPiece('aptpanel_wall', { family: 'aptpanel', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) { flatWall(g, c, []); return; }
  const S = c.style;
  if (c.outside && S.joints && (c.opt?.jm ?? true)) {
    wallSlab(g, lod, tinted(c, toneOf(c, 0)), [], { x1: 0.732, noBack: true });
    wallSlab(g, lod, tinted(c, toneOf(c, 1)), [], { x0: 0.768, noBack: true });
    g.box(S.int, 0, 0, -ZF, CELL, c.h, -ZF + 0.01, { only: 'z', color: S.intTint });
    g.box('concrete', 0.732, 0, ZF - 0.03, 0.768, c.h, ZF - 0.025, { only: 'Z', color: JOINT });
    g.box('concrete', 0.73, 0, ZF - 0.03, 0.732, c.h, ZF, { only: 'X', color: JOINT });
    g.box('concrete', 0.768, 0, ZF - 0.03, 0.77, c.h, ZF, { only: 'x', color: JOINT });
  } else {
    wallSlab(g, lod, tinted(c, toneOf(c)), []);
  }
  deco(g, c, []);
});

// balcony door beside a window: the door is a PVC leaf of its own (doors.js 'pvc'), hung in the reveal
const revealLeaf = (look, h, extra = {}) => (c) => ({ look, h, frame: false, z: ZF - (c.style.reveal ?? 0.16) - 0.01, ...extra });
defPiece('aptpanel_bdoor', { family: 'aptpanel', open: 'door', door: [0.12, 0.82], lods: 2, leafLook: revealLeaf('pvc', 2.18) }, (g, lod, c) => {
  const sill = c.style.window.sill;
  const hd = [0.12, 0.82, 0, 2.2], hw = [0.92, 1.38, sill, 2.2];
  if (lod >= 1) { if (c.noLeaf) flatWall(g, c, [hw], [0.12, 0.82, 2.2]); else flatWall(g, c, [[0.12, 0.82, 0.9, 2.2], hw]); return; }
  wallSlab(g, lod, tinted(c, toneOf(c)), [hd, hw]);
  const z = ZF - c.style.reveal, fc = c.R.pick(c.style.frames), t = 0.055;
  if (!c.noLeaf) {
    g.box(pickGlass(c.R, c.style.glassLit), 0.12, 0.9, z - 0.02, 0.82, 2.2, z, { only: 'Z', color: glassTint(c.R), fit: true });
    for (const [a, b, p, q] of [[0.12, 0.12 + t, 0.9, 2.2], [0.82 - t, 0.82, 0.9, 2.2], [0.12 + t, 0.82 - t, 0.9, 0.9 + t], [0.12 + t, 0.82 - t, 2.2 - t, 2.2]]) {
      g.box('frame', a, p, z, b, q, z + 0.04, { only: 'Z', color: fc });
    }
    g.box('frame', 0.12, 0, z - 0.02, 0.82, 0.9, z + 0.04, { only: 'Z', color: fc });
  }
  glaze(g, lod, c, ...hw, { plain: true, sill: false });
  deco(g, c, [hd, hw]);
});

defPiece('aptpanel_loggia', { family: 'aptpanel', open: 'window', lods: 2 }, (g, lod, c) => {
  const S = c.style, R = c.R, side = c.opt?.side;
  const a = side === 'r' ? 0 : 0.24, b = side === 'l' ? CELL : CELL - 0.24;
  const yt = c.h - 0.3, zp = ZF, zb = -ZF;
  if (lod >= 1) {
    const ft = mulc(S.extTint, toneOf(c));
    g.box(S.ext, 0, yt, zp - 0.01, CELL, c.h, zp, { only: 'Z', color: ft });
    if (a > 0) g.box(S.ext, 0, 0, zp - 0.01, a, yt, zp, { only: 'Z', color: ft });
    if (b < CELL) g.box(S.ext, b, 0, zp - 0.01, CELL, yt, zp, { only: 'Z', color: ft });
    const pc = c.opt?.pc || (S.parCols ? S.parCols[0] : G(0xa8503c, ACCENT));
    g.box('aptpanel_tile', a, 0, zp - 0.01, b, 1.0, zp, { only: 'Z', color: pc });
    g.box(pickGlass(R, S.glassLit), a, 1.05, zp, b, yt, zp + 0.004, { only: 'Z', fit: true, color: glassTint(R) });
    return;
  }
  const ft = mulc(S.extTint, toneOf(c));
  // Outer wall drawn by hand so l+r has no jamb at the pair joint
  g.box(S.ext, a, yt, zb, b, c.h, zp, { only: 'Zzy', color: ft, uvo: [c.u0 || 0, c.v0 || 0] });
  if (a > 0) {
    g.box(S.ext, 0, 0, zb, a, c.h, zp, { only: 'Zz', color: ft, uvo: [c.u0 || 0, c.v0 || 0] });
    g.box(S.ext, a - 0.02, 0, zb, a, yt, zp, { only: 'X', color: ft });
  }
  if (b < CELL) {
    g.box(S.ext, b, 0, zb, CELL, c.h, zp, { only: 'Zz', color: ft, uvo: [c.u0 || 0, c.v0 || 0] });
    g.box(S.ext, b, 0, zb, b + 0.02, yt, zp, { only: 'x', color: ft });
  }
  // Back wall pushed -1.15 m
  const Rf = RNG((c.opt?.seed ?? c.seed ?? 1) >>> 0);
  const rKind = Rf();
  const kind = c.opt?.kind || (rKind < 0.5 ? 'glazed' : rKind < 0.65 ? 'brick' : rKind < (c.ground ? 0.9 : 0.8) ? 'cage' : 'open');
  const ic = gradeRGB(Rf.pick(WALL_COLS), WALL);
  const backStyle = { ...S, ext: 'plaster', extTint: ic, plinth: null, plinthH: 0 };
  const hole = side === 'l' ? [0.45, 1.2, 0, 2.15] : side === 'r' ? [0.2, 1.25, 0.9, 2.15] : [0.35, 1.1, 0, 2.15];
  g.push(M.translate(0, 0, -1.15));
  wallSlab(g, lod, { ...c, style: backStyle }, [hole], { x0: a, x1: b });
  glaze(g, lod, c, ...hole, { plain: side !== 'r', sill: side === 'r' });
  g.pop();
  // Cheeks (0.12 m thick)
  if (a > 0) {
    g.box('plaster', a - 0.12, 0, -1.15 + ZF, a, yt, -ZF, { only: 'X', color: ic });
    g.box(S.int, a - 0.12, 0, -1.15 + ZF, a - 0.1, yt, -ZF, { only: 'x', color: S.intTint });
  }
  if (b < CELL) {
    g.box('plaster', b, 0, -1.15 + ZF, b + 0.12, yt, -ZF, { only: 'x', color: ic });
    g.box(S.int, b + 0.1, 0, -1.15 + ZF, b + 0.12, yt, -ZF, { only: 'X', color: S.intTint });
  }
  // Solid parapet
  const pc = c.opt?.pc || (S.parCols ? S.parCols[0] : G(0xa8503c, ACCENT));
  g.box('aptpanel_tile', a, 0, ZF - 0.1, b, 1.0, ZF + 0.03, { skip: 'y', color: pc });
  g.box('concrete', a, 1.0, ZF - 0.12, b, 1.05, ZF + 0.05, { skip: 'z' });
  // Front fill
  if (kind === 'glazed') {
    const zg = ZF - 0.05, fc = Rf.pick(S.frames), n = side ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const u0 = a + (b - a) * i / n, u1 = a + (b - a) * (i + 1) / n;
      g.box(pickGlass(R, S.glassLit), u0, 1.05, zg - 0.02, u1, yt, zg, { only: 'Z', color: glassTint(R), fit: true });
    }
    const us = []; for (let i = 0; i <= n; i++) us.push(a + (b - a) * i / n);
    frameGrid(g, us, [1.05, 1.05 + (yt - 1.05) * 0.7, yt], zg, 0.05, fc, 0.04);
  } else if (kind === 'brick') {
    const mat = Rf.pick(['brick_red', 'brick_yellow_b', 'brick_yellow']);
    const w0 = a + 0.25, w1 = b - 0.25, wy0 = 1.05, wy1 = Math.min(yt - 0.1, 2.25);
    g.box(mat, a, 1.05, ZF - 0.1, b, yt, ZF, { only: 'Z' });
    g.box(pickGlass(R, S.glassLit), w0, wy0, ZF + 0.002, w1, wy1, ZF + 0.012, { only: 'Z', color: glassTint(R), fit: true });
    frameGrid(g, [w0, (w0 + w1) / 2, w1], [wy0, wy1], ZF + 0.012, 0.05, Rf.pick(S.frames), 0.03);
  } else if (kind === 'cage') {
    const col = Rf.chance(0.5) ? grey(0.85) : grey(0.08);
    for (const y of [1.08, (1.05 + yt) / 2, yt - 0.03]) g.box('metal_paint', a, y - 0.01, ZF - 0.02, b, y + 0.01, ZF + 0.01, { skip: 'xX', color: col });
    const n = Math.max(3, Math.round((b - a) / 0.16));
    for (let i = 0; i <= n; i++) { const u = a + (b - a) * i / n; g.box('metal_paint', u - 0.008, 1.05, ZF - 0.02, u + 0.008, yt, ZF + 0.01, { only: 'ZxX', color: col }); }
  } else {
    laundry(g, R, a + 0.08, b - 0.08, yt - 0.45, -0.35, ZF - 0.05, 1);
  }
  deco(g, c, [[a, b, 0, yt]]);
});

defPiece('aptpanel_stair', { family: 'aptpanel', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = c.h;
  const h1 = c.ground ? null : [0.2, 1.3, 0, 0.35];
  const h2 = c.top ? [0.2, 1.3, h - 1.05, h - 0.3] : [0.2, 1.3, h - 0.85, h];
  const holes = h1 ? [h1, h2] : [h2];
  if (lod >= 1) { flatWall(g, c, holes); return; }
  wallSlab(g, lod, tinted(c, toneOf(c)), holes);
  if (h1) g.box(pickGlass(c.R, 0.25), h1[0], h1[2], ZF - c.style.reveal - 0.02, h1[1], h1[3], ZF - c.style.reveal, { only: 'Z', fit: true, color: glassTint(c.R) });
  glaze(g, lod, c, ...h2, { plain: true, sill: false, glass: pickGlass(c.R, 0.25) });
  if (c.outside && c.style.accent) {
    const sy0 = h1 ? h1[3] : 0, sy1 = h2[2];
    if (sy1 > sy0 + 0.05) g.box('plaster', 0.2, sy0, ZF - 0.04, 1.3, sy1, ZF + 0.005, { only: 'ZYy', color: c.style.accent });
  }
  deco(g, c, holes);
});

// stairwell entrance: a steel leaf of its own (doors.js 'metal') in the reveal under a concrete head, a glazed strip over it
defPiece('aptpanel_entr', { family: 'aptpanel', open: 'door', door: [0.2, 1.3], lods: 2, leafLook: { look: 'metal', h: 2.18, frame: false, z: ZF - 0.12 } }, (g, lod, c) => {
  const h = c.h, hd = [0.2, 1.3, 0, 2.2];
  const hasStrip = h - 0.85 > 2.6;
  const hs = hasStrip ? [0.2, 1.3, h - 0.85, h] : null;
  const holes = hs ? [hd, hs] : [hd];
  if (lod >= 1) { flatWall(g, c, hs ? [hs] : [], c.noLeaf ? [0.2, 1.3, 2.2] : null); return; }
  wallSlab(g, lod, tinted(c, toneOf(c)), holes);
  const dc = c.R.pick(DOOR_GRADED), z = ZF - 0.16;
  if (!c.noLeaf) {                                   // the baked steel leaf (the world hangs a real one)
    g.box('metal_paint', 0.2, 0, z, 1.3, 2.2, z + 0.04, { skip: 'z', color: mulc(dc, 0.85) });
    g.box('metal_paint', 0.26, 0.02, z + 0.04, 1.24, 2.15, z + 0.07, { skip: 'z', color: dc });
    for (const yy of [0.75, 1.45]) g.box('metal_paint', 0.3, yy, z + 0.07, 1.2, yy + 0.04, z + 0.085, { skip: 'z', color: mulc(dc, 0.7) });
    g.box('steel', 1.1, 1.05, z + 0.07, 1.14, 1.28, z + 0.13);
    g.box('steel', 1.26, 1.2, z + 0.04, 1.36, 1.4, z + 0.07);
  }
  g.box('concrete', 0.15, 2.2, ZF - 0.06, 1.35, 2.32, ZF + 0.03, { skip: 'z', color: c.style.trimTint });
  if (hs) {
    glaze(g, lod, c, ...hs, { plain: true, sill: false, glass: pickGlass(c.R, 0.25) });
    if (c.outside && c.style.accent) g.box('plaster', 0.2, 2.32, ZF - 0.04, 1.3, hs[2], ZF + 0.005, { only: 'ZYy', color: c.style.accent });
  }
  deco(g, c, holes);
});

defPiece('aptpanel_shopwin', { family: 'aptpanel', open: 'window', lods: 2 }, (g, lod, c) => {
  const top = Math.min(c.h - 0.35, 3.1), h = [0.12, 1.38, 0.4, top];
  if (lod >= 1) { flatWall(g, c, [h]); return; }
  wallSlab(g, lod, c, [h]);
  glaze(g, lod, c, ...h, { plain: true, reveal: 0.1, sill: false, glass: c.R.chance(0.35) ? 'glass_curtain' : pickGlass(c.R, 0.2) });
  const z = ZF - 0.1, fc = c.R.pick(c.style.frames);
  g.box('frame', 0.12, top - 0.5, z, 1.38, top - 0.44, z + 0.05, { skip: 'z', color: fc });
  if (c.outside && c.R.chance(0.6)) {
    const a = 0.22, col = G(c.R.pick([0xd8402c, 0xe8c23c, 0x2f7fb8, 0xf2f2ee]), ACCENT);
    g.box('plastic', a, 1.0, z + 0.005, a + 0.5, 1.7, z + 0.01, { only: 'Z', color: col });
  }
  deco(g, c, [h]);
});

// ground-floor shop door: two glass leaves of their own (doors.js 'glass') under a glazed transom
defPiece('aptpanel_shopdoor', { family: 'aptpanel', open: 'door', door: [0.15, 1.35], lods: 2, leafLook: { look: 'glass', h: 2.16, double: true, frame: false, z: ZF - 0.13 } }, (g, lod, c) => {
  const top = Math.min(c.h - 0.35, 3.1), h = [0.15, 1.35, 0, top];
  if (lod >= 1) { if (c.noLeaf) flatWall(g, c, [[0.15, 1.35, 2.2, top]], [0.15, 1.35, 2.2]); else flatWall(g, c, [h]); return; }
  wallSlab(g, lod, c, [h]);
  const z = ZF - 0.1, fc = c.R.pick(c.style.frames);
  g.box(pickGlass(c.R, 0.22), 0.15, c.noLeaf ? 2.2 : 0, z - 0.02, 1.35, top, z, { only: 'Z', color: glassTint(c.R), fit: true });
  frameGrid(g, [0.15, 1.35], [0, 2.2, top], z, 0.06, fc, 0.05);
  if (!c.noLeaf) {
    g.box('frame', 0.21, 0, z + 0.01, 0.3, 2.2, z + 0.04, { skip: 'z', color: fc });
    g.box('frame', 1.2, 0, z + 0.01, 1.29, 2.2, z + 0.04, { skip: 'z', color: fc });
    g.box('frame', 0.3, 0, z + 0.01, 1.2, 0.22, z + 0.04, { skip: 'zxX', color: fc });
    g.box('steel', 1.15, 0.9, z + 0.05, 1.18, 1.35, z + 0.11);
  }
  deco(g, c, [h]);
});

// ground-floor shop behind a roller shutter (doors.js 'roll', a door of its own: open, it rolls up behind the box at the top)
const shutTop = (c) => Math.min(c.h - 0.35, 3.1);
defPiece('aptpanel_shut', { family: 'aptpanel', open: 'door', door: [0.12, 1.38], lods: 2, leafLook: (c) => ({ look: 'roll', h: Math.round((shutTop(c) - 0.1) * 100) / 100, frame: false, z: ZF - 0.05, roll: true }) }, (g, lod, c) => {
  const top = shutTop(c), h = [0.12, 1.38, 0, top];
  if (lod >= 1) { flatWall(g, c, [], c.noLeaf ? [0.12, 1.38, top] : null); return; }
  wallSlab(g, lod, c, [h]);
  const z = ZF - 0.06, sc = c.R.pick([grey(0.85), grey(0.6), G(0x8a9aa8)]);
  if (!c.noLeaf) g.box('metal_shutter', 0.12, 0, z, 1.38, top, z + 0.02, { only: 'Z', color: sc });
  const base = c.bp?.base ?? 0.9;
  if (c.noLeaf && c.ground && base > 0.15) {                         // a door now: concrete steps up to the raised floor (gamedata.js walks them as a ramp)
    const n = Math.max(1, Math.round(base / 0.17)), run = 1.6 / n;
    for (let i = 0; i < n; i++) g.box('concrete', 0.05, -base, ZF + (i ? 0.1 + i * run : 0), 1.45, -i * base / n, ZF + 0.1 + (i + 1) * run, { skip: 'y' });
  }
  g.box('metal_paint', 0.12, top - 0.22, z + 0.02, 1.38, top, z + 0.16, { skip: 'z', color: grey(0.5) });
  deco(g, c, [h]);
});

defPiece('aptpanel_swin', { family: 'aptpanel', open: 'window', lods: 2 }, (g, lod, c) => {
  const w = c.style.window;
  const u0 = CELL / 2 - w.w / 2, u1 = CELL / 2 + w.w / 2, v0 = w.sill, v1 = 2.45;
  const h = [u0, u1, v0, v1];
  if (lod >= 1) { flatWall(g, c, [h]); return; }
  wallSlab(g, lod, c, [h]);
  glaze(g, lod, c, ...h, { split: 0.5, sill: false });
  if (c.outside) {
    const f = 0.11, tm = c.style.trim, tt = c.style.trimTint;
    g.box(tm, u0 - f, v0, ZF, u0, v1 + f, ZF + 0.04, { only: 'ZxX', color: tt });
    g.box(tm, u1, v0, ZF, u1 + f, v1 + f, ZF + 0.04, { only: 'ZxX', color: tt });
    g.box(tm, u0, v1, ZF, u1, v1 + f, ZF + 0.04, { only: 'ZYy', color: tt });
    // Sill + 2 consoles
    g.box(tm, u0 - 0.14, v0 - 0.09, ZF, u1 + 0.14, v0, ZF + 0.1, { skip: 'z', color: tt });
    for (const cx of [u0 - 0.06, u1 - 0.04]) g.box(tm, cx, v0 - 0.21, ZF, cx + 0.1, v0 - 0.09, ZF + 0.08, { skip: 'z', color: tt });
    if (!c.top && !c.ground) {
      g.box(tm, u0 - f - 0.04, v1 + f, ZF, u1 + f + 0.04, v1 + f + 0.09, ZF + 0.14, { skip: 'z', color: tt });
    } else if (!c.top) {
      g.box(tm, CELL / 2 - 0.08, v1 - 0.02, ZF, CELL / 2 + 0.08, v1 + f + 0.05, ZF + 0.07, { skip: 'z', color: tt });
    }
    if (c.ground && c.R.chance(c.style.grilles ?? 0.65)) grille(g, c.R, u0, u1, v0, v1, ZF + 0.03, 'bars');
    deco(g, c, [[u0 - f, u1 + f, v0 - 0.1, v1 + f]]);
  }
});

// balcony door of the brick series: a tall PVC leaf of its own (doors.js 'pvc') in a trimmed opening
defPiece('aptpanel_sdoor', { family: 'aptpanel', open: 'door', door: [0.27, 1.23], lods: 2, leafLook: revealLeaf('pvc', 2.43) }, (g, lod, c) => {
  const u0 = 0.27, u1 = 1.23, v0 = 0, v1 = 2.45;
  const h = [u0, u1, v0, v1];
  if (lod >= 1) { if (c.noLeaf) flatWall(g, c, [], [u0, u1, v1]); else flatWall(g, c, [[u0, u1, 0.85, v1]]); return; }
  wallSlab(g, lod, c, [h]);
  const z = ZF - c.style.reveal;
  if (!c.noLeaf) {
    glaze(g, lod, c, u0, u1, 0.85, v1, { plain: true, sill: false });
    g.box('frame', u0, 0, z - 0.02, u1, 0.85, z + 0.04, { skip: 'z', color: c.R.pick(c.style.frames) });
  }
  if (c.outside) {
    const f = 0.11, tm = c.style.trim, tt = c.style.trimTint;
    g.box(tm, u0 - f, 0, ZF, u0, v1 + f, ZF + 0.04, { only: 'ZxX', color: tt });
    g.box(tm, u1, 0, ZF, u1 + f, v1 + f, ZF + 0.04, { only: 'ZxX', color: tt });
    g.box(tm, u0, v1, ZF, u1, v1 + f, ZF + 0.04, { only: 'ZYy', color: tt });
    if (!c.top) g.box(tm, u0 - f - 0.04, v1 + f, ZF, u1 + f + 0.04, v1 + f + 0.09, ZF + 0.14, { skip: 'z', color: tt });
  }
});

// ------------------------------------------------------------------------------------------------ attachments
defPiece('aptpanel_plinth', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const base = c.bp?.base ?? 0.9, [x0, x1] = ends(c, 0.05);
  const mat = c.opt?.mat || c.style.plinth || 'plaster_worn';
  const col = c.opt?.col || c.style.plinthTint;
  g.box(mat, x0, -base - 0.1, ZF, x1, 0.03, ZF + 0.05, { only: lod >= 1 ? 'Z' : 'ZYxX', color: col, uvo: [c.opt?.u0 || 0, 0] });
  if (lod >= 1) return;
  if (c.opt?.vent) {
    const u = CELL / 2, vy = -base * 0.55;
    g.box('metal_dark', u - 0.22, vy - 0.12, ZF + 0.05, u + 0.22, vy + 0.13, ZF + 0.06, { only: 'Z' });
    g.box('concrete', u - 0.25, vy - 0.15, ZF + 0.05, u + 0.25, vy - 0.12, ZF + 0.08, { skip: 'z' });
    for (const k of [-0.11, 0, 0.11]) g.box('metal_paint', u + k - 0.01, vy - 0.12, ZF + 0.06, u + k + 0.01, vy + 0.13, ZF + 0.07, { only: 'Z', color: mulc(col, 0.6) });
  }
  if (c.opt?.rustic) {
    const rc = mulc(col, 0.65);
    for (let y = -base + 0.28; y < -0.05; y += 0.3) g.box(mat, x0, y - 0.01, ZF + 0.05, x1, y + 0.01, ZF + 0.055, { only: 'Z', color: rc });
  }
});

defPiece('aptpanel_balcony', { family: 'aptpanel', type: 'att', cells: 2, lods: 2 }, (g, lod, c) => {
  const p1 = c.style.mode === 'p1';
  const w = p1 ? 2.8 : 2.6, dep = p1 ? 1.0 : 0.75;
  const par = 'bars';
  g.push(M.translate(0, 0, ZF));
  balc(g, c.R.int(1, 999999), CELL / 2 - w / 2, CELL / 2 + w / 2, 0, { lod, dep, par, h: c.h, roof: c.top, kind: c.opt?.kind });
  g.pop();
});

defPiece('aptpanel_sbalc', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const tm = c.style.trim, tt = c.style.trimTint, u0 = CELL / 2 - 1.05, u1 = CELL / 2 + 1.05, d = 0.75;
  g.push(M.translate(0, 0, ZF));
  g.box(tm, u0, -0.14, 0, u1, 0, d, { skip: 'z', color: tt });
  if (lod >= 1) {
    g.box(tm, u0, 0, d - 0.06, u1, 0.95, d, { only: 'ZxX', color: tt });
    g.pop(); return;
  }
  // Stepped consoles
  for (const cx of [u0 + 0.18, u1 - 0.32]) {
    g.box(tm, cx, -0.32, 0, cx + 0.14, -0.14, d * 0.75, { skip: 'z', color: tt });
    g.box(tm, cx, -0.46, 0, cx + 0.14, -0.32, d * 0.4, { skip: 'z', color: tt });
  }
  if (c.R.chance(0.55)) {
    // Concrete balusters + handrail
    g.box(tm, u0, 0.88, d - 0.1, u1, 0.96, d, { skip: 'z', color: tt });
    g.box(tm, u0, 0.88, 0, u0 + 0.1, 0.96, d - 0.1, { skip: 'zZ', color: tt });
    g.box(tm, u1 - 0.1, 0.88, 0, u1, 0.96, d - 0.1, { skip: 'zZ', color: tt });
    for (let x = u0 + 0.12; x <= u1 - 0.1; x += 0.22) g.cyl(tm, x, d - 0.05, 0, 0.88, 0.045, 0.045, { seg: 4, color: tt });
    for (const z of [0.22, 0.48]) for (const x of [u0 + 0.05, u1 - 0.05]) g.cyl(tm, x, z, 0, 0.88, 0.045, 0.045, { seg: 4, color: tt });
  } else {
    // Iron rail of flat bars
    const rc = grey(0.14);
    for (const y of [0.06, 0.92]) {
      g.box('metal_paint', u0, y - 0.02, d - 0.03, u1, y + 0.02, d, { skip: 'xX', color: rc });
      for (const x of [u0, u1 - 0.03]) g.box('metal_paint', x, y - 0.02, 0, x + 0.03, y + 0.02, d, { skip: 'zZ', color: rc });
    }
    for (let x = u0 + 0.06; x < u1; x += 0.14) g.box('metal_paint', x - 0.01, 0.06, d - 0.02, x + 0.01, 0.92, d, { only: 'ZxX', color: rc });
    for (const z of [0.18, 0.36, 0.54]) for (const x of [u0 + 0.01, u1 - 0.01]) g.box('metal_paint', x - 0.01, 0.06, z - 0.01, x + 0.01, 0.92, z + 0.01, { only: 'xX', color: rc });
  }
  g.pop();
});

defPiece('aptpanel_ac', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const x = c.opt?.x ?? c.R.range(0.15, 0.55);
  const y = c.opt?.y ?? Math.max(0.15, c.style.window.sill - 0.65);
  if (lod >= 1) { g.box('ac_unit', x, y, ZF + 0.06, x + 0.8, y + 0.55, ZF + 0.36, { only: 'Z', fit: true, color: grey(0.92) }); return; }
  acUnit(g, c.R, x, y, ZF, lod);
});

defPiece('aptpanel_visor', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const h = winRect(c);
  visor(g, c.R, h[0], h[1], h[3] + 0.04, ZF);
});

defPiece('aptpanel_rack', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const h = winRect(c);
  laundry(g, c.R, h[0] + 0.04, h[1] - 0.04, h[2] - 0.08, ZF, ZF + 0.5, 2);
});

defPiece('aptpanel_gas', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const gz = ZF + 0.09;
  if (c.opt?.run) {
    const gy = c.opt?.y ?? (c.h - 0.35);
    g.bar('pipe_yellow', [0, gy, gz], [CELL, gy, gz], 0.03, 0.03, { seg: 5 });
  }
  if (c.opt?.riser != null) {
    const x = c.opt.riser, yt = c.top ? 1.5 : c.h, yb = c.ground ? (c.opt?.y ?? (c.h - 0.35)) : 0;
    g.bar('pipe_yellow', [x, yb, gz], [x, yt, gz], 0.02, 0.02, { seg: 4 });
    if (!c.ground) g.bar('pipe_yellow', [x, 1.5, gz], [x + (c.opt.dir ?? 0.25), 1.5, gz], 0.015, 0.015, { seg: 4 });
  }
});

defPiece('aptpanel_pipe', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const x = c.opt?.x ?? 0.25, base = c.bp?.base ?? 0.9;
  g.push(M.translate(0, 0, ZF));
  downpipe(g, x, c.ground ? -base : 0, c.top ? c.h + 0.62 : c.h, { foot: c.ground, head: c.top });
  g.pop();
});

defPiece('aptpanel_canopy', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const base = c.bp?.base ?? 0.9, uc = CELL / 2, n = Math.max(1, Math.round(base / 0.17)), rise = base / n;
  g.push(M.translate(0, 0, ZF));
  // Landing + steps
  g.box('concrete', uc - 1.4, -base, 0, uc + 1.4, 0, 1.3, { skip: 'yz' });
  // Concrete canopy
  g.box('concrete', uc - 1.5, 2.5, 0, uc + 1.5, 2.64, 1.6, { skip: 'z' });
  if (lod >= 1) { g.pop(); return; }
  for (let i = 1; i < n; i++) g.box('concrete', uc - 1.2, -base, 1.3 + (i - 1) * 0.3, uc + 1.2, -i * rise, 1.3 + i * 0.3, { skip: 'yz' });
  g.box('concrete_cracked', uc - 1.5, 2.64, 0, uc + 1.5, 2.65, 1.6, { only: 'Y', color: FELT });
  // Slatted screen on left, pipe post on right
  // (from the ground, within the landing's width: on the landing they hung over its edge and over the narrower steps)
  for (const zz of [0.3, 0.75, 1.2]) g.box('concrete', uc - 1.4, -base, zz, uc - 1.28, 2.5, zz + 0.26, { skip: 'yY' });
  g.cyl('metal_paint', uc + 1.35, 1.45, 0, 2.5, 0.04, 0.04, { seg: 6, color: grey(0.3) });
  // Lamp, house number plate, bench, notice board
  g.box('lamp_lens', uc - 0.12, 2.34, 0, uc + 0.12, 2.46, 0.1);
  g.box('plastic', uc + 0.72, 1.75, 0, uc + 1.15, 2.0, 0.015, { only: 'ZxXyY', color: G(0x2f5f93, ACCENT) });
  g.box('plastic', uc + 0.76, 1.82, 0.015, uc + 1.11, 1.93, 0.018, { only: 'Z', color: grey(0.95) });
  g.box('planks', uc + 1.45, -base + 0.42, 0.12, uc + 2.95, -base + 0.47, 0.52, { color: G(0x8a7a5a) });
  for (const u of [uc + 1.6, uc + 2.7]) g.box('concrete', u, -base, 0.16, u + 0.1, -base + 0.42, 0.48, { skip: 'yY' });
  g.box('planks', uc - 1.35, 1.2, 0, uc - 0.6, 1.95, 0.03, { only: 'ZxXyY', color: G(0x6f6a5a) });
  for (let i = 0; i < 3; i++) g.box('plastic', uc - 1.3 + i * 0.24, 1.3 + c.R.range(0, 0.25), 0.03, uc - 1.12 + i * 0.24, 1.65 + c.R.range(0, 0.2), 0.033, { only: 'Z', color: grey(c.R.range(0.8, 1)) });
  g.pop();
});

defPiece('aptpanel_porch', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const base = c.bp?.base ?? 0.9, tc = G(c.R.pick([0x8a5a4c, 0x9a9690, 0x6b6460, 0xa8763c]), ACCENT);
  g.push(M.translate(0, -base, ZF));
  shopPorch(g, c.R, CELL / 2, base, c.opt?.dir ?? 0, lod, tc);
  if (!lod) doorCanopy(g, c.R, CELL / 2, base + 2.7, c.opt?.col || grey(0.75));
  g.pop();
});

defPiece('aptpanel_fascia', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const y0 = c.h >= 4 ? 3.3 : c.h - 0.05, y1 = y0 + 0.9, col = c.opt?.col || FASCIA[0];
  g.box('plaster_beige', 0, y0, ZF, CELL, y1, ZF + 0.14, { only: lod ? 'Z' : 'ZYyxX', color: col });
  if (c.opt?.sign != null) {
    const [u0, v0, u1, v1] = signUV(c.opt.sign), hw = c.opt.half ?? 1.6, hh = hw < 1.6 ? hw / 4 : 0.4, yc = y0 + 0.45;   // opt.half: narrower sign (beside a chain's fascia)
    g.quad('sign', [CELL / 2 - hw, yc - hh, ZF + 0.145], [CELL / 2 + hw, yc - hh, ZF + 0.145], [CELL / 2 + hw, yc + hh, ZF + 0.145], [CELL / 2 - hw, yc + hh, ZF + 0.145], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
  }
  if (!lod) g.box('metal_paint', 0, y1, ZF, CELL, y1 + 0.03, ZF + 0.18, { skip: 'z', color: grey(0.6) });
});

defPiece('aptpanel_cross', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  g.push(M.translate(0, 0, ZF));
  pharmacyCross(g, 0.25, c.h >= 4 ? 3.4 : c.h - 0.1);
  g.pop();
});

defPiece('aptpanel_eave', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const [x0, x1] = ends(c, 0.3);
  g.box('concrete', x0, c.h - 0.12, ZF, x1, c.h + 0.02, ZF + 0.3, { skip: 'z', color: c.style.trimTint });
});

defPiece('aptpanel_cornice', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  const tm = c.style.trim, tt = c.style.trimTint, [x0, x1] = ends(c, 0.42);
  g.box(tm, x0, c.h - 0.34, ZF, x1, c.h - 0.24, ZF + 0.42, { skip: 'z', color: tt });
  if (lod >= 1) return;
  const [bx0, bx1] = ends(c, 0.10);
  g.box(tm, bx0, c.h - 0.42, ZF, bx1, c.h - 0.34, ZF + 0.10, { skip: 'z', color: tt });
  for (let x = 0.08; x < CELL; x += 0.25) g.box(tm, x, c.h - 0.4, ZF + 0.1, x + 0.12, c.h - 0.34, ZF + 0.26, { only: 'ZyX', color: tt });
});

defPiece('aptpanel_band', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const [x0, x1] = ends(c, 0.07);
  g.box(c.style.trim, x0, -0.1, ZF, x1, 0.06, ZF + 0.07, { skip: 'z', color: c.style.trimTint });
});

defPiece('aptpanel_quoin', { family: 'aptpanel', type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  const tm = c.style.trim, tt = c.style.trimTint, end = c.opt?.end ?? 1;
  const topY = c.top ? c.h - 0.45 : c.h, ch = c.h / 6, n = Math.floor(topY / ch);
  for (let k = 0; k < n; k++) {
    const len = k % 2 ? 0.35 : 0.55, y0 = k * ch, y1 = y0 + ch - 0.02;
    if (end < 0 || end === 2) g.box(tm, -ZF, y0, ZF, len, y1, ZF + 0.03, { skip: 'z', color: tt });
    if (end > 0 || end === 2) g.box(tm, CELL - len, y0, ZF, CELL + ZF, y1, ZF + 0.03, { skip: 'z', color: tt });
  }
});

// ------------------------------------------------------------------------------------------------ generator
const WALKUP_SKINS = [
  ['aptpanel_brick', 3], ['aptpanel_brick_b', 1], ['aptpanel_pl_cream', 1], ['aptpanel_pl_cream_band', 1],
  ['aptpanel_pl_ochre', 1], ['aptpanel_pl_white', 1], ['aptpanel_white', 2], ['aptpanel_grey', 1],
  ['aptpanel_cream', 2], ['aptpanel_cream_b', 1],
];
const STALINKA_SKINS = [['aptpanel_st_cream', 2], ['aptpanel_st_ochre', 1], ['aptpanel_st_pink', 1]];
function pickWeighted(R, list) {
  const tot = list.reduce((s, [, w]) => s + w, 0);
  let r = R() * tot;
  for (const [v, w] of list) { r -= w; if (r <= 0) return v; }
  return list[0][0];
}

function genBlock(spec, K) {
  const { nx, nz, mask, seed } = spec;
  const areaCells = mask.reduce((s, v) => s + v, 0);
  if (areaCells < 24 || nx < 4 || nz < 4) return null;

  const R = RNG((seed * 2654435761) >>> 0);
  const style = pickWeighted(R, K === 'stalinka' ? STALINKA_SKINS : WALKUP_SKINS);
  const S = STYLES[style];
  const levels = Math.max(2, Math.min(K === 'stalinka' ? 3 : 5, spec.levels || (K === 'stalinka' ? 2 : 4)));
  const bp = newBlueprint(nx, nz, style, levels);
  bp.base = 0.9;
  bp.seed = seed;
  bp.roofMask = Uint8Array.from(mask);
  for (const L of bp.levels) L.floor.set(mask);
  if (spec.shop) bp.levels[0].h = 4.5;
  if (K === 'stalinka') bp.roof = { type: 'hip', pitch: 0.4, overhang: 0.6, mat: 'aptpanel_roof', tint: R.pick(ROOF_COLS) };
  else bp.roof = { type: 'flat', parapet: true };

  // Section-centered switchback stair cores (exact addStairs switchback rule), falling back to addStairs
  const inside = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz && mask[x + z * nx] ? 1 : 0;
  const Lmax = Math.max(...bp.levels.slice(0, -1).map((L) => stairCells(L.h)));
  const nSec = Math.max(1, Math.round((nx * CELL) / 14.5));
  const secTargets = [];
  let cores = [];
  for (let s = 0; s < nSec; s++) {
    const targetC = Math.round(((s + 0.5) * nx) / nSec);
    secTargets.push(targetC);
    let placed = null;
    for (let off = 0; off <= 4 && !placed; off++) {
      for (const d of off === 0 ? [0] : [-off, off]) {
        const si = targetC - 1 + d;
        if (si < 1 || si + 1 >= nx - 1) continue;
        if (cores.some(([ci]) => Math.abs(ci - si) < 5)) continue;
        for (let j0 = 1; j0 + Lmax < nz; j0++) {
          let ok = true;
          for (let jj = j0 - 1; jj <= j0 + Lmax && ok; jj++) ok = inside(si, jj) && inside(si + 1, jj);
          if (ok && !inside(si, j0 - 2) && !inside(si + 1, j0 - 2)) { placed = [si, j0]; break; }
        }
        if (placed) break;
      }
    }
    if (placed) cores.push(placed);
  }
  if (cores.length) {
    for (const [si, sj0] of cores) {
      let col = si, dir = 1, jb = sj0;
      for (let k = 0; k < levels - 1; k++) {
        const len = stairCells(bp.levels[k].h);
        bp.levels[k].stairs.push([col, jb, dir, len]);
        const lo = dir === 1 ? jb : jb - len + 1;
        for (let d = 0; d < len; d++) bp.levels[k + 1].floor[col + (lo + d) * nx] = 0;
        const top = dir === 1 ? jb + len - 1 : jb - len + 1;
        col = col === si ? si + 1 : si; dir = dir === 1 ? 3 : 1; jb = top;
      }
    }
  } else {
    cores = addStairs(bp, mask, 10);
  }
  const centres = cores.length ? cores.map(([i]) => i + 1) : secTargets;
  const nearestC = (x) => centres.reduce((best, c) => (Math.abs(x - c) < Math.abs(x - best) ? c : best), centres[0]);

  // Collect perimeter edges and group into runs
  const tmp = { walls: [] };
  perimeter(tmp, nx, nz, mask, () => 'x');
  const edges = tmp.walls.map(([i, j, axis, face]) => {
    const side = axis === 0 ? (face > 0 ? 'front' : 'back') : 'gable';
    const along = axis === 0 ? i : j;
    const ef = edgeFrame(i, j, axis, face);
    const [l, r] = cornerFlags(nx, nz, mask, ef);
    const line = axis === 0 ? j : i;
    return { i, j, axis, face, side, along, ef, l, r, line, key: `${i},${j},${axis},${face}` };
  });

  // Group into collinear runs
  const byLine = new Map();
  for (const e of edges) {
    const lk = `${e.axis}:${e.face}:${e.line}`;
    if (!byLine.has(lk)) byLine.set(lk, []);
    byLine.get(lk).push(e);
  }
  const runs = [];
  for (const list of byLine.values()) {
    list.sort((a, b) => a.along - b.along);
    let cur = [];
    for (const e of list) {
      if (cur.length && e.along !== cur[cur.length - 1].along + 1) { runs.push(cur); cur = []; }
      cur.push(e);
    }
    if (cur.length) runs.push(cur);
  }
  for (const run of runs) {
    run.forEach((e, idx) => { e.pos = idx; e.len = run.length; e.run = run; });
  }

  const edgeByKey = new Map(edges.map((e) => [e.key, e]));
  const entrKeys = new Set();
  const stairColKeys = new Set();
  for (const [si, sj0] of cores) {
    // Back exterior edge at (si+1, sj0-1) or (si, sj0-1)
    const k1 = `${si + 1},${sj0 - 1},0,-1`, k0 = `${si},${sj0 - 1},0,-1`;
    if (edgeByKey.has(k1)) { entrKeys.add(k1); stairColKeys.add(k0); }
    else if (edgeByKey.has(k0)) { entrKeys.add(k0); stairColKeys.add(k1); }
  }
  if (!entrKeys.size) {
    const backE = edges.find((e) => e.side === 'back') || edges[0];
    if (backE) entrKeys.add(backE.key);
  }

  const yardBalc = R.chance(0.5);
  const hash = (a, b, c, d) => ((a * 73856093) ^ (b * 19349663) ^ (c * 83492791) ^ (d * 2971215073)) >>> 0;
  const parCol = S.parCols ? R.pick(S.parCols) : null;

  // Build shop plan per front run
  const shopMap = new Map();
  if (spec.shop) {
    for (const run of runs) {
      if (run[0].side !== 'front') continue;
      let idx = 0;
      while (idx < run.length) {
        let len = R.int(4, 8);
        if (run.length - (idx + len) < 3) len = run.length - idx;
        const slice = run.slice(idx, idx + len);
        const home = R.int(0, 6) === 0;
        if (!home) {
          const clad = R.pick(CLAD_STYLES);
          const fcol = R.pick(FASCIA);
          const sign = R.pick(SHOP_SIGNS);
          const mid = slice[Math.floor(slice.length / 2)];
          const evens = slice.filter((e) => Math.abs(e.along - nearestC(e.along)) % 2 === 0);
          const doorE = evens.length ? evens.reduce((a, b) => (Math.abs(a.along - mid.along) <= Math.abs(b.along - mid.along) ? a : b)) : mid;
          const dir = slice.length >= 5 && R.chance(0.45) ? (doorE.along < mid.along ? -1 : 1) : 0;
          for (const e of slice) {
            const d = Math.abs(e.along - nearestC(e.along));
            let piece = 'aptpanel_wall';
            if (e === doorE) piece = 'aptpanel_shopdoor';
            else if (d % 2 === 0) piece = R.chance(0.12) ? 'aptpanel_shut' : 'aptpanel_shopwin';
            shopMap.set(e.key, { piece, clad, fcol, sign: e === mid ? sign : null, isDoor: e === doorE, dir, isCross: e === slice[0] && sign === DORIXONA_IDX });
          }
        }
        idx += len;
      }
    }
  }

  for (let k = 0; k < levels; k++) {
    const L = bp.levels[k], ground = k === 0, top = k === levels - 1;
    // Panel segment tones per run
    const runTones = new Map();
    if (S.joints) {
      runs.forEach((run, rIdx) => {
        let seg = 0;
        const toneVal = (s) => 1 + (RNG(hash(seed, rIdx, k, s))() * 2 - 1) * S.tone;
        for (const e of run) {
          const isBlank = e.side === 'gable' ? (e.len < 7 ? !(Math.floor(e.len / 2) === e.pos && S.gableWin) : e.pos % 2 === 0) : false;
          runTones.set(e.key, { seg, toneVal });
          if (isBlank) seg++;
        }
      });
    }

    for (const e of edges) {
      const c = nearestC(e.along), d = e.along - c, ad = Math.abs(d);
      let piece = 'aptpanel_wall', st = null, opt = {};

      if (ground && e.side === 'front' && shopMap.has(e.key)) {
        const sh = shopMap.get(e.key);
        piece = sh.piece;
        st = sh.clad;
        L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_fascia', { col: sh.fcol, sign: sh.sign }]);
        if (sh.isDoor) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_porch', { dir: sh.dir, col: sh.fcol }]);
        if (sh.isCross) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_cross', {}]);
      } else if (e.side === 'front') {
        if (S.mode === 'p0') {
          piece = ad % 2 === 0 ? (!ground && ad === 4 ? 'aptpanel_bdoor' : 'aptpanel_win') : 'aptpanel_wall';
        } else if (S.mode === 'p1') {
          piece = ad % 2 === 0 ? (!ground && ad === 2 ? 'aptpanel_bdoor' : 'aptpanel_win') : 'aptpanel_wall';
        } else if (S.mode === 'lg') {
          if (d === -4 || d === 3) {
            const hasPartner = edgeByKey.has(`${e.i + e.ef.d[0]},${e.j + e.ef.d[1]},${e.axis},${e.face}`);
            piece = 'aptpanel_loggia';
            opt = { side: hasPartner ? 'l' : undefined, seed: hash(seed, Math.floor((e.along + 100) / 2), k, 7), pc: parCol };
          } else if (d === -3 || d === 4) {
            const hasPartner = edgeByKey.has(`${e.i - e.ef.d[0]},${e.j - e.ef.d[1]},${e.axis},${e.face}`);
            piece = 'aptpanel_loggia';
            opt = { side: hasPartner ? 'r' : undefined, seed: hash(seed, Math.floor((e.along + 100) / 2), k, 7), pc: parCol };
          } else if (ad === 1) {
            piece = 'aptpanel_win';
          } else {
            piece = 'aptpanel_wall';
          }
        } else if (S.mode === 'st') {
          if (ad % 2 === 0) piece = !ground && (d === 0 || (k === 1 && ad === 4)) ? 'aptpanel_sdoor' : 'aptpanel_swin';
          else piece = 'aptpanel_wall';
        }
      } else if (e.side === 'back') {
        if (entrKeys.has(e.key)) piece = ground ? 'aptpanel_entr' : 'aptpanel_stair';
        else if (stairColKeys.has(e.key)) piece = 'aptpanel_wall';
        else if (ad % 2 === 0) {
          piece = !ground && yardBalc && ad === 4 ? 'aptpanel_bdoor' : 'aptpanel_win';
          if (piece === 'aptpanel_win') opt.plain = true;
        } else piece = 'aptpanel_wall';
      } else {
        if (e.len >= 7) piece = e.pos % 2 === 1 ? (K === 'stalinka' ? 'aptpanel_swin' : 'aptpanel_win') : 'aptpanel_wall';
        else if (e.pos === Math.floor(e.len / 2) && (S.gableWin || K === 'stalinka')) piece = K === 'stalinka' ? 'aptpanel_swin' : 'aptpanel_win';
        else piece = 'aptpanel_wall';
      }

      if (S.joints && !st) {
        const rt = runTones.get(e.key);
        if (rt) {
          if (piece === 'aptpanel_wall') {
            const t0 = rt.toneVal(rt.seg), t1 = rt.toneVal(rt.seg + 1);
            opt.jm = true;
            opt.t = e.ef.pos ? [t0, t1] : [t1, t0];
          } else {
            opt.t = rt.toneVal(rt.seg);
          }
        }
      }

      L.walls.push([e.i, e.j, e.axis, e.face, piece, st, opt]);

      // Attachments
      if (ground) {
        const sh = e.side === 'front' ? shopMap.get(e.key) : null;
        const shS = sh ? STYLES[sh.clad] : null;
        L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_plinth', {
          l: e.l, r: e.r, u0: e.ef.pos ? e.along * CELL : -e.along * CELL,
          vent: piece === 'aptpanel_win' || piece === 'aptpanel_swin',
          rustic: K === 'stalinka' && !sh,
          col: shS ? shS.plinthTint : undefined,
          mat: shS ? shS.ext : undefined,
        }]);
      }
      if (!ground && piece === 'aptpanel_bdoor') L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_balcony', {}]);
      if (!ground && piece === 'aptpanel_sdoor') L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_sbalc', {}]);
      if ((piece === 'aptpanel_win' || piece === 'aptpanel_swin') && !st) {
        if (R.chance(0.35)) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_ac', {}]);
        if (R.chance(top ? 0.3 : 0.08)) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_visor', {}]);
        if (!ground && R.chance(0.1)) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_rack', {}]);
      }
      if (e.side === 'back') {
        if (ground || ad === 2) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_gas', { run: ground, riser: ad === 2 ? CELL * 0.5 : null }]);
      }
      if (e.side === 'front' || e.side === 'back') {
        if (e.pos === 0 || e.pos === e.len - 1 || ad === 5) {
          const px = e.pos === 0 ? (e.ef.pos ? 0.25 : CELL - 0.25) : e.pos === e.len - 1 ? (e.ef.pos ? CELL - 0.25 : 0.25) : CELL * 0.5;
          L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_pipe', { x: px }]);
        }
      }
      if (ground && piece === 'aptpanel_entr') L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_canopy', {}]);
      if (top && S.eave) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_eave', { l: e.l, r: e.r }]);
      if (K === 'stalinka') {
        if (top) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_cornice', { l: e.l, r: e.r }]);
        if (k === 1) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_band', { l: e.l, r: e.r }]);
        if (e.l > 0 || e.r > 0) L.att.push([e.i, e.j, e.axis, e.face, 'aptpanel_quoin', { end: e.l > 0 && e.r > 0 ? 2 : e.l > 0 ? -1 : 1 }]);
      }
    }

    // Interior partitions
    const partKeys = new Set();
    const addPart = (wi, wj, ax, p) => {
      const pk = `${wi},${wj},${ax}`;
      if (partKeys.has(pk)) return;
      partKeys.add(pk);
      L.walls.push([wi, wj, ax, 0, p]);
    };

    if (cores.length) {
      // Stairwell enclosures around each switchback core
      for (const [si, sj0] of cores) {
        const jTop = sj0 + Lmax;
        for (let jj = sj0 - 1; jj <= jTop; jj++) {
          if (inside(si - 1, jj) && inside(si, jj)) addPart(si, jj, 1, jj === sj0 - 1 ? 'door' : 'wall');
          if (inside(si + 1, jj) && inside(si + 2, jj)) addPart(si + 2, jj, 1, jj === sj0 - 1 ? 'door' : 'wall');
        }
        if (jTop + 1 < nz) {
          for (const wi of [si, si + 1]) {
            if (inside(wi, jTop) && inside(wi, jTop + 1)) addPart(wi, jTop + 1, 0, wi === si ? 'door' : 'wall');
          }
        }
      }
      // Cross walls between sections
      for (let s = 0; s < cores.length - 1; s++) {
        const bx = Math.round((cores[s][0] + 2 + cores[s + 1][0]) / 2);
        if (bx > 0 && bx < nx) {
          for (let j = 0; j < nz; j++) if (inside(bx - 1, j) && inside(bx, j)) addPart(bx, j, 1, 'wall');
        }
      }
      // Spine wall along row j0 + Lmax + 1 outside stair columns
      const spineJ = cores[0][1] + Lmax + 1;
      if (spineJ > 0 && spineJ < nz) {
        const inCore = (x) => cores.some(([si]) => x === si || x === si + 1);
        let run = [];
        const flushSpine = () => {
          if (run.length >= 2) {
            const dIdx = Math.floor(run.length / 2);
            run.forEach((xi, idx) => addPart(xi, spineJ, 0, idx === dIdx ? 'door' : 'wall'));
          }
          run = [];
        };
        for (let x = 0; x < nx; x++) {
          if (!inCore(x) && inside(x, spineJ - 1) && inside(x, spineJ)) run.push(x);
          else flushSpine();
        }
        flushSpine();
      }
    } else {
      partition(L, nx, nz, mask, R, { span: 4 });
    }
  }

  // Roof extras
  const topY = bp.base + bp.levels.reduce((s, L) => s + L.h, 0);
  const useHut = K !== 'stalinka' && (levels >= 5 || R.chance(0.5));
  const roofRects = rects(nx, nz, mask);
  bp.draw = (g, lod) => {
    if (K !== 'stalinka') {
      // Stair-head huts or hatches
      for (const [si, sj0] of cores) {
        const x0 = si * CELL, z0 = sj0 * CELL + 0.3;
        if (useHut) {
          g.box(S.hut || S.ext, x0, topY, z0, x0 + 3.0, topY + 2.3, z0 + 2.6, { skip: 'yY', color: S.extTint });
          g.box('concrete', x0 - 0.15, topY + 2.3, z0 - 0.15, x0 + 3.15, topY + 2.42, z0 + 2.75);
          if (lod === 0) {
            g.box('metal_paint', x0 + 1.8, topY + 0.1, z0 + 2.6, x0 + 2.6, topY + 1.85, z0 + 2.63, { skip: 'z', color: RUST });
            g.box('glass', x0 + 0.5, topY + 1.2, z0 + 2.6, x0 + 1.2, topY + 1.75, z0 + 2.61, { only: 'Z', color: grey(0.6), fit: true });
            const ax = x0 + 1.5, az = z0 + 1.3, hy = topY + 2.3, col = grey(0.35);
            g.cyl('metal_paint', ax, az, hy + 0.12, hy + 2.8, 0.02, 0.02, { seg: 4, color: col });
            for (const [yy, hw] of [[2.7, 0.55], [2.4, 0.7], [2.1, 0.4]]) g.box('metal_paint', ax - hw, hy + yy, az - 0.01, ax + hw, hy + yy + 0.02, az + 0.01, { color: col });
          }
        } else {
          g.box('metal_corrugated', x0 + 0.8, topY, z0, x0 + 2.2, topY + 1.0, z0 + 1.4, { skip: 'y', color: grey(0.72) });
        }
      }
      // Vent stacks
      for (const c of centres) {
        for (const off of [-3, 3]) {
          const vi = c + off, vj = Math.floor(nz / 2);
          if (vi >= 0 && vi < nx && mask[vi + vj * nx]) {
            const vx = vi * CELL + 0.35, vz = vj * CELL + 0.2;
            g.box(K === 'stalinka' ? 'brick_yellow_b' : 'concrete', vx, topY, vz, vx + 0.8, topY + 1.2, vz + 1.1, { skip: 'y' });
            if (lod < 2) g.box('concrete', vx - 0.08, topY + 1.2, vz - 0.08, vx + 0.88, topY + 1.28, vz + 1.18);
          }
        }
      }
      if (lod === 0) {
        // Tenant dish at front parapet
        const dx = nx * CELL * 0.35, dz = nz * CELL - 0.25;
        g.push(M.mul(M.translate(dx, topY + 1.05, dz), M.rotX(Math.PI / 2 - 0.5)));
        g.cyl('metal_paint', 0, 0, 0, 0.08, 0.34, 0.28, { seg: 8, caps: 't', color: grey(0.85) });
        g.pop();
        g.cyl('metal_paint', dx, dz - 0.02, topY + 0.62, topY + 1.05, 0.015, 0.015, { seg: 4, color: grey(0.35) });
      }
      // Parapet corner posts
      if (lod < 2) {
        const at = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? mask[i + j * nx] : 0);
        const hVert = new Set(), vVert = new Set();
        for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) if (at(i, j - 1) !== at(i, j)) { hVert.add(`${i},${j}`); hVert.add(`${i + 1},${j}`); }
        for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) if (at(i - 1, j) !== at(i, j)) { vVert.add(`${i},${j}`); vVert.add(`${i},${j + 1}`); }
        const pw = ZF + 0.05;
        for (const vk of hVert) {
          if (!vVert.has(vk)) continue;
          const [vi, vj] = vk.split(',').map(Number);
          g.box(S.ext, vi * CELL - pw, topY, vj * CELL - pw, vi * CELL + pw, topY + 0.62, vj * CELL + pw, { skip: 'y', color: S.extTint });
        }
      }
    } else if (lod < 2) {
      // Stalinka dormers and brick chimneys
      const ov = 0.6, pitch = 0.4, yb = topY - ov * pitch;
      for (const [i0, j0, i1, j1] of roofRects) {
        const x0 = i0 * CELL - ov, x1 = i1 * CELL + ov, z0 = j0 * CELL - ov, z1 = j1 * CELL + ov;
        const along = x1 - x0 >= z1 - z0, L = along ? x1 - x0 : z1 - z0, span = along ? z1 - z0 : x1 - x0;
        const ridgeY = yb + (span / 2) * pitch;
        g.push(along ? M.translate(0, 0, 0) : M.mul(M.translate(x0 + x1, 0, 0), M.rotY(-Math.PI / 2)));
        const A0 = along ? x0 : z0, A1 = along ? x1 : z1, B0 = along ? z0 : x0, B1 = along ? z1 : x1;
        for (let a = A0 + span * 0.4 + 2.5; a < A1 - span * 0.4 - 1.5; a += 6) {
          for (const s of [-1, 1]) {
            const bEave = s > 0 ? B1 - 2.2 : B0 + 2.2, yD = yb + 2.2 * pitch, bBack = bEave - s * (0.6 / pitch);
            g.tri('metal_dark', [a - 0.45, yD, bEave], [a + 0.45, yD, bEave], [a, yD + 0.6, bEave], { double: true });
            g.tri('aptpanel_roof', [a - 0.45, yD, bEave], [a, yD + 0.6, bEave], [a, yD + 0.6, bBack], { color: bp.roof.tint, double: true });
            g.tri('aptpanel_roof', [a + 0.45, yD, bEave], [a, yD + 0.6, bBack], [a, yD + 0.6, bEave], { color: bp.roof.tint, double: true });
          }
        }
        const ca = (A0 + A1) / 2, cb = (B0 + B1) / 2;
        for (const off of L > 22 ? [-5, 5] : [0]) {
          g.box('brick_yellow_b', ca + off - 0.45, topY, cb - 0.35, ca + off + 0.45, ridgeY + 0.5, cb + 0.35, { skip: 'y' });
          g.box('concrete', ca + off - 0.52, ridgeY + 0.5, cb - 0.42, ca + off + 0.52, ridgeY + 0.58, cb + 0.42);
        }
        g.pop();
      }
    }
  };

  return bp;
}

defGenerator('aptpanel_walkup', {
  use: { struct: ['BLOCK'], levels: [2, 5], weight: 4 },
  gen: (spec) => genBlock(spec, 'walkup'),
});

defGenerator('aptpanel_stalinka', {
  use: { struct: ['BLOCK'], levels: [2, 3], weight: 2 },
  gen: (spec) => genBlock(spec, 'stalinka'),
});

defGenerator('aptpanel_show', {
  use: { struct: ['__none'] },
  gen: (spec) => {
    const style = STYLES[spec.kind] ? spec.kind : 'aptpanel_brick';
    const pieces = ['aptpanel_wall', 'aptpanel_win', 'aptpanel_bdoor', 'aptpanel_loggia', 'aptpanel_stair', 'aptpanel_entr', 'aptpanel_shopwin', 'aptpanel_shopdoor', 'aptpanel_shut', 'aptpanel_swin', 'aptpanel_sdoor'];
    const nx = pieces.length, nz = 4;
    const bp = newBlueprint(nx, nz, style, 2);
    bp.base = 0.9;
    const mask = new Uint8Array(nx * nz).fill(1);
    bp.levels[0].floor.set(mask);
    bp.levels[1].floor.set(mask);
    for (let k = 0; k < 2; k++) {
      const L = bp.levels[k];
      pieces.forEach((p, i) => {
        L.walls.push([i, nz, 0, 1, p, null, p === 'aptpanel_loggia' ? { seed: i + k * 20 } : {}]);
        if (k === 0) L.att.push([i, nz, 0, 1, 'aptpanel_plinth', { vent: p === 'aptpanel_win' }]);
      });
      L.att.push([1, nz, 0, 1, 'aptpanel_ac', {}]);
      L.att.push([2, nz, 0, 1, k === 1 ? 'aptpanel_balcony' : 'aptpanel_canopy', {}]);
    }
    return bp;
  },
});
