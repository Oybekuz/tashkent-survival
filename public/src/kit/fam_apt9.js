// 9-storey (and 6–10 storey) panel slab blocks of Tashkent on the construction grid (family C of design/research/typologies/NOTES.md, par. 1.5).
//
// PIECES (prefix apt9_):
//   Walls: apt9_panel, apt9_loggia, apt9_loggia_glazed, apt9_loggia_open, apt9_win, apt9_kitchen, apt9_arch_win,
//          apt9_stair_win, apt9_entry, apt9_orn (2 cells), apt9_orn_panel (2 cells), apt9_rib, apt9_recess,
//          apt9_gable_win, apt9_shop, apt9_shop_door, apt9_shutter, apt9_attic, apt9_lift (player: false)
//   Att:   apt9_lattice, apt9_plinth, apt9_porch, apt9_ac, apt9_gas, apt9_fascia, apt9_steps, apt9_dish
//
// STYLES (4 sets, 15 styles):
//   Banded:   apt9_band_ochre, apt9_band_gold, apt9_band_terra, apt9_band_cream
//   Lattice:  apt9_lat_white, apt9_lat_grey, apt9_lat_warm
//   Ornament: apt9_orn_ochre, apt9_orn_cream, apt9_orn_sand
//   White:    apt9_white_blue, apt9_white_green, apt9_white_terra, apt9_white_sky, apt9_white_ochre
//
// GENERATORS: apt9_band (w=4), apt9_lattice (w=2), apt9_orn (w=2), apt9_white (w=2)
import { M, RNG, hex } from './geo.js';
import { grade, gradeRGB, WALL, ACCENT } from './palette.js';
import { defMaterial } from './materials.js';
import { pickGlass, glassTint, FRAME_COLS, CLOTH as CLOTH0, DOOR_COLS, AC_COLS } from './bld.js';
const CLOTH = CLOTH0.map((c) => gradeRGB(c, ACCENT));
import { signUV, signIndex } from '../w/kitcanvas.js';
import { CELL, WT, STYLES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, stairCells } from './grid.js';
import { partition } from './grid_base.js';

defMaterial('apt9_wall', { tex: 'painted_plaster_wall', tile: 3.0 });
defMaterial('apt9_tile', { tex: 'concrete_wall_008', tile: 2.4, color: [1.25, 1.3, 1.36] });
defMaterial('apt9_parapet', { tex: 'painted_plaster_wall', tile: 2.2 });
defMaterial('apt9_loggia', { tex: 'painted_plaster_wall', tile: 2.6 });
defMaterial('apt9_lattice', { tex: 'white_plaster_02', tile: 3.1, color: [1.5, 1.46, 1.36], double: true });
defMaterial('apt9_relief', { tex: 'peeling_painted_wall', tile: 2.4 });

const C = (h, k = 1.6) => hex(grade(h, WALL)).map((v) => v * k);
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const PLINTH = [0.5, 0.47, 0.43], FELT = [0.6, 0.59, 0.56], JOINT = [0.3, 0.29, 0.27], DARK = [0.2, 0.2, 0.2];
const TIMBER = [0x5c4028, 0x4f7797, 0x55705a, 0xcfc9b8, 0x7a5a40, 0x8fa7b5].map(hex);
const PVC = hex(0xf1f0ea), ALU = hex(0xa9adb0);
const SHEET = [0x9fb0b8, 0xc8c8c0, 0x7f9a86, 0xd8d2c0].map(hex);
const FASCIA = [0x2b2d30, 0x7a1f1f, 0x1f4f8f, 0xe9e6dc, 0x2f6b4a, 0x5a2f6b, 0xc9541e].map((h) => hex(grade(h, ACCENT)));
const SHOP_SIGNS = [
  'NON', 'DORIXONA', 'OZIQ-OVQAT', 'SARTAROSH', 'GO\'SHT', 'MEVA-SABZAVOT', 'KAFE', 'TELEFON',
  'KIYIM', 'POYABZAL', 'GULLAR', 'KITOBLAR', 'XO\'JALIK MOLLARI', 'SUPERMARKET', 'TIKUVCHILIK',
  'SOMSA', '24 SOAT', 'MUZQAYMOQ', 'BANK', 'POCHTA',
].map(signIndex).filter((i) => i >= 0);

const LM = 'apt9_lattice', IN = 'apt9_loggia', RM = 'apt9_relief';
const ZF = WT / 2;

// ------------------------------------------------------------------------------------------------ styles
const BASE_STYLE = {
  family: 'apt9',
  int: 'plaster_white', intTint: [1.05, 1.03, 1.0],
  floor: 'wood', floorTint: [1, 1, 1],
  trim: 'concrete', trimTint: [1, 1, 1],
  reveal: 0.17,
  window: { w: 1.4, h: 1.5, sill: 0.9 },
  glassLit: 0.08,
  plinth: 'plaster_worn', plinthTint: PLINTH, plinthH: 0,
  frames: [...FRAME_COLS, ...TIMBER],
  grilles: 0.9,
  par: 'apt9_parapet',
  logg: IN,
  openChance: 0.16,
};

defStyle('apt9_band_ochre', { ...BASE_STYLE, ext: 'apt9_tile', extTint: [1, 1, 1], parTint: C(0xd6b25e), loggTint: C(0xe2dccb) });
defStyle('apt9_band_gold', { ...BASE_STYLE, ext: 'apt9_tile', extTint: [1, 1, 1], parTint: C(0xc9a25a), loggTint: C(0xe2dccb) });
defStyle('apt9_band_terra', { ...BASE_STYLE, ext: 'apt9_tile', extTint: [1, 1, 1], parTint: C(0xb8553f), loggTint: C(0xe2dccb) });
defStyle('apt9_band_cream', { ...BASE_STYLE, ext: 'apt9_tile', extTint: [1, 1, 1], parTint: C(0xe0c878), loggTint: C(0xe2dccb) });

defStyle('apt9_lat_white', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe4e1da), parTint: C(0xb9b6b0), latTint: [1, 1, 1], loggTint: C(0xd9d4c8), openChance: 0.28 });
defStyle('apt9_lat_grey', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe4e1da), parTint: C(0xb9b6b0), latTint: [0.94, 0.93, 0.91], loggTint: C(0xd9d4c8), openChance: 0.28 });
defStyle('apt9_lat_warm', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe4e1da), parTint: C(0xb9b6b0), latTint: [1.03, 1.0, 0.94], loggTint: C(0xd9d4c8), openChance: 0.28 });

defStyle('apt9_orn_ochre', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xc9a25a), parTint: C(0xc9a25a), relief: RM, reliefTint: [0.92, 0.86, 0.84], loggTint: C(0xe6dcc0) });
defStyle('apt9_orn_cream', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xdcc79a), parTint: C(0xdcc79a), relief: RM, reliefTint: [0.92, 0.86, 0.84], loggTint: C(0xe6dcc0) });
defStyle('apt9_orn_sand', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xd2b070), parTint: C(0xd2b070), relief: RM, reliefTint: [0.92, 0.86, 0.84], loggTint: C(0xe6dcc0) });

defStyle('apt9_white_blue', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe6e4de), parTint: C(0xe9e7e1), loggTint: C(0x6f9fc0), openChance: 0.3 });
defStyle('apt9_white_green', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe6e4de), parTint: C(0xe9e7e1), loggTint: C(0x7fae8c), openChance: 0.3 });
defStyle('apt9_white_terra', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe6e4de), parTint: C(0xe9e7e1), loggTint: C(0xb8553f), openChance: 0.3 });
defStyle('apt9_white_sky', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe6e4de), parTint: C(0xe9e7e1), loggTint: C(0x5f8fb8), openChance: 0.3 });
defStyle('apt9_white_ochre', { ...BASE_STYLE, ext: 'apt9_wall', extTint: C(0xe6e4de), parTint: C(0xe9e7e1), loggTint: C(0xd6b25e), openChance: 0.3 });

const SKIN_STYLES = {
  band: ['apt9_band_ochre', 'apt9_band_gold', 'apt9_band_terra', 'apt9_band_cream'],
  lattice: ['apt9_lat_white', 'apt9_lat_grey', 'apt9_lat_warm'],
  orn: ['apt9_orn_ochre', 'apt9_orn_cream', 'apt9_orn_sand'],
  white: ['apt9_white_blue', 'apt9_white_green', 'apt9_white_terra', 'apt9_white_sky', 'apt9_white_ochre'],
};

// ------------------------------------------------------------------------------------------------ drawing helpers (facade space at z = 0, wrapped by +WT/2)
const joint = (g, a, b, c, d) => g.box('concrete', a, b, 0.001, c, d, 0.006, { only: 'Z', color: JOINT });

function lod1Glass(g, R, u0, u1, v0, v1, lit = 0.08) {
  g.box(pickGlass(R, lit), u0, v0, ZF + 0.003, u1, v1, ZF + 0.004, { only: 'Z', fit: true, color: glassTint(R) });
}

function win(g, R, u0, u1, y0, y1, z, o = {}) {
  g.box(o.glass || pickGlass(R, o.lit ?? 0.08), u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: glassTint(R), fit: true });
  g.box('glass_in', u0, y0, z - 0.04, u1, y1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  if (o.lod) return;
  const fc = o.frameCol || R.pick(FRAME_COLS), t = o.t ?? 0.065;
  const F = (a, b, c, e, only) => g.box('frame', a, b, z, c, e, z + 0.05, { only, color: fc });
  F(u0, y0, u0 + t, y1, 'ZX'); F(u1 - t, y0, u1, y1, 'Zx'); F(u0 + t, y0, u1 - t, y0 + t, 'ZY'); F(u0 + t, y1 - t, u1 - t, y1, 'Zy');
  if (o.nx) {
    for (let i = 1; i < o.nx; i++) { const u = u0 + (u1 - u0) * i / o.nx; F(u - t / 2, y0 + t, u + t / 2, y1 - t, 'ZxX'); }
    for (let j = 1; j < (o.ny || 1); j++) { const y = y0 + (y1 - y0) * j / o.ny; F(u0 + t, y - t / 2, u1 - t, y + t / 2, 'ZyY'); }
  } else if (!o.plain) {
    const um = u0 + (u1 - u0) * (o.split ?? R.pick([0.5, 0.36, 0.64]));
    F(um - t / 2, y0 + t, um + t / 2, y1 - t, 'ZxX');
    if (R.chance(0.7)) {
      const yt = y1 - (y1 - y0) * 0.27;
      if (R.chance(0.5)) F(u0 + t, yt - t / 2, um - t / 2, yt + t / 2, 'ZyY');
      else F(um + t / 2, yt - t / 2, u1 - t, yt + t / 2, 'ZyY');
    }
  }
  if (o.sill) g.box('concrete', u0 - 0.06, y0 - 0.06, -0.02, u1 + 0.06, y0, 0.08, { skip: 'z' });
  if (o.grille) bars(g, R, u0, u1, y0, y1, 0.03);
}

function bars(g, R, u0, u1, y0, y1, z) {
  const c = R.chance(0.5) ? [0.85, 0.85, 0.85] : [0.04, 0.04, 0.04];
  const n = Math.max(3, Math.round((u1 - u0) / 0.17));
  const B = (a, b, d, e) => g.box('metal_paint', a, b, z, d, e, z + 0.012, { only: 'Z', color: c });
  B(u0, y0, u1, y0 + 0.025); B(u0, y1 - 0.025, u1, y1); B(u0, (y0 + y1) / 2 - 0.012, u1, (y0 + y1) / 2 + 0.012);
  for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * i / n; B(u - 0.009, y0, u + 0.009, y1); }
}

function ac(g, R, u, y, z = 0) {
  g.box('ac_unit', u, y, z + 0.07, u + 0.8, y + 0.55, z + 0.37, { fit: true, skip: 'z', color: R.pick(AC_COLS) });
  g.box('metal_dark', u + 0.05, y - 0.035, z, u + 0.75, y, z + 0.37, { only: 'yZxX' });
  g.box('rubber', u + 0.74, y - R.range(0.5, 1.4), z + 0.01, u + 0.765, y + 0.2, z + 0.035, { only: 'ZxX' });
}

function relief(g, mat, pts, z0, z1, color, skip = []) {
  for (let i = 1; i < pts.length - 1; i++) {
    g.tri(mat, [pts[0][0], pts[0][1], z1], [pts[i][0], pts[i][1], z1], [pts[i + 1][0], pts[i + 1][1], z1], { color, uv: [pts[0], pts[i], pts[i + 1]] });
  }
  const sc = mulc(color, 0.86);
  for (let i = 0; i < pts.length; i++) {
    if (skip.includes(i)) continue;
    const a = pts[i], b = pts[(i + 1) % pts.length];
    g.quad(mat, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], { color: sc });
  }
}

const diamond = (g, mat, c, y, rx, ry, z1, col) => relief(g, mat, [[c - rx, y], [c, y - ry], [c + rx, y], [c, y + ry]], 0, z1, col);

function arch(g, mat, col, u0, u1, ys, yt, rev) {
  const um = (u0 + u1) / 2, k = (u1 - u0) * 0.14, ym = ys + (yt - ys) * 0.62;
  const L = [[u0, ys], [u0 + k, ym], [um, yt]], Q = [[u1, ys], [u1 - k, ym], [um, yt]];
  const T = (a, b, c) => g.tri(mat, [a[0], a[1], 0], [b[0], b[1], 0], [c[0], c[1], 0], { color: col, uv: [a, b, c] });
  T([u0, yt], L[0], L[1]); T([u0, yt], L[1], L[2]); T([u1, yt], Q[1], Q[0]); T([u1, yt], Q[2], Q[1]);
  if (!rev) return;
  const S = (p, q) => g.quad(mat, [p[0], p[1], -rev], [q[0], q[1], -rev], [q[0], q[1], 0], [p[0], p[1], 0], { color: mulc(col, 0.85) });
  S(L[0], L[1]); S(L[1], L[2]); S(Q[2], Q[1]); S(Q[1], Q[0]);
}

function laundry(g, R, u0, u1, y, z) {
  g.box('rubber', u0, y, z, u1, y + 0.012, z + 0.012, { only: 'Zy' });
  let u = u0 + 0.1;
  while (u < u1 - 0.35) {
    const w = R.range(0.24, 0.45), h = R.range(0.35, 0.85);
    if (R.chance(0.75)) {
      g.quad('cloth', [u, y - h, z + 0.006], [u + w, y - h, z + 0.006 + R.range(-0.04, 0.04)], [u + w, y, z + 0.006], [u, y, z + 0.006], { color: R.pick(CLOTH) });
    }
    u += w + R.range(0.05, 0.22);
  }
}

function glazing(g, Rf, R, u0, u1, y0, y1, z, lit = 0.08) {
  const st = Rf.pick(['timber', 'timber', 'timber', 'pvc', 'pvc', 'alu']);
  const n = st === 'timber' ? Rf.pick([2, 3]) : st === 'pvc' ? 2 : Rf.pick([1, 2]);
  const t = st === 'timber' ? 0.065 : st === 'pvc' ? 0.08 : 0.045;
  const fc = st === 'timber' ? Rf.pick(TIMBER) : st === 'pvc' ? PVC : ALU;
  const w = (u1 - u0) / n;
  const base = pickGlass(R, lit), other = base === 'glass' ? 'glass_curtain' : 'glass', tint = glassTint(R);
  for (let i = 0; i < n; i++) {
    const r = R(), m = r < 0.06 ? 'planks' : r < 0.3 ? other : base;
    g.box(m, u0 + i * w, y0, z - 0.02, u0 + (i + 1) * w, y1, z, { only: 'Z', color: m === 'planks' ? hex(R.pick([0xb09a78, 0x8f8f86, 0xc4b494])) : tint, fit: true });
  }
  const F = (a, b, c, e, only) => g.box('frame', a, b, z, c, e, z + 0.045, { only, color: fc });
  F(u0, y0, u1, y0 + t, 'ZY'); F(u0, y1 - t, u1, y1, 'Zy');
  for (let i = 0; i <= n; i++) {
    const u = Math.min(Math.max(u0 + i * w, u0 + t / 2), u1 - t / 2);
    F(u - t / 2, y0 + t, u + t / 2, y1 - t, i === 0 ? 'ZX' : i === n ? 'Zx' : 'ZxX');
  }
  if (st !== 'alu' && Rf.chance(0.75)) {
    const yy = y0 + (y1 - y0) * Rf.pick([0.68, 0.74]);
    F(u0 + t, yy - t / 2, u1 - t, yy + t / 2, 'ZyY');
  }
}

function bench(g, u0, z0) {
  for (const u of [u0 + 0.15, u0 + 1.5]) {
    g.box('concrete', u, 0, z0, u + 0.15, 0.42, z0 + 0.42, { skip: 'yY' });
    g.box('metal_dark', u + 0.05, 0.42, z0 - 0.02, u + 0.1, 0.95, z0 + 0.02, { skip: 'yz' });
  }
  const pc = hex(0x7a5a40);
  for (let i = 0; i < 3; i++) g.box('planks', u0, 0.42, z0 + 0.02 + i * 0.14, u0 + 1.8, 0.46, z0 + 0.13 + i * 0.14, { color: pc });
  for (let i = 0; i < 2; i++) g.box('planks', u0, 0.64 + i * 0.16, z0 + 0.02, u0 + 1.8, 0.76 + i * 0.16, z0 + 0.06, { skip: 'z', color: pc });
}

function ribbed(g, lod, mat, col, u0, u1, y0, y1) {
  g.box(mat, u0, y0, -0.01, u1, y1, 0, { only: 'Z', color: mulc(col, 0.9) });
  if (lod) return;
  const n = Math.round((u1 - u0) / 0.25), w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + (i + 0.25) * w;
    g.box(mat, a, y0, 0, a + w * 0.5, y1, 0.05, { only: 'ZxX', color: col });
  }
}

// ------------------------------------------------------------------------------------------------ wall pieces
defPiece('apt9_panel', { family: 'apt9', lods: 2 }, (g, lod, c) => {
  wallSlab(g, lod, c, []);
  if (lod || !c.outside) return;
  g.push(M.translate(0, 0, ZF));
  joint(g, 0, 0, CELL, 0.03);
  const jt = c.opt?.joint || '';
  if (jt.includes('l')) joint(g, 0, 0, 0.03, c.h);
  if (jt.includes('r')) joint(g, CELL - 0.03, 0, CELL, c.h);
  g.pop();
});

function loggiaCell(g, lod, c, fixedKind) {
  const S = c.style, R = c.R, Rf = c.opt?.seed != null ? RNG(c.opt.seed) : R;
  const kind = fixedKind || c.opt?.kind || 'random';
  const open = kind === 'open' ? true : kind === 'glazed' ? false : Rf.chance(S.openChance ?? 0.16);
  const yp = 1.0, yt = c.h - 0.16;
  const sheet = Rf.chance(0.1), pm = sheet ? 'metal_corrugated' : (S.par || 'apt9_parapet');
  const pc = sheet ? Rf.pick(SHEET) : mulc(S.parTint || [1, 1, 1], Rf.range(0.92, 1.05));
  const inMat = S.logg || IN, inCol = S.loggTint || [1, 1, 1];

  if (lod >= 1) {
    g.box(pm, 0, 0, ZF - 0.01, CELL, yp, ZF, { only: 'Z', color: pc });
    if (open) g.box(inMat, 0, yp, ZF - 0.01, CELL, yt, ZF, { only: 'Z', color: mulc(inCol, 0.35) });
    else lod1Glass(g, R, 0, CELL, yp, yt, S.glassLit);
    g.box('concrete', 0, yt, ZF - 0.01, CELL, c.h, ZF, { only: 'Z' });
    return;
  }

  const pier = c.opt?.pier;
  const u0 = pier === 'l' ? 0.07 : 0, u1 = pier === 'r' ? CELL - 0.07 : CELL;
  if (pier === 'l') g.box(S.ext, 0, 0, ZF - 0.02, 0.07, yt, ZF + 0.01, { only: 'ZX', color: S.extTint });
  if (pier === 'r') g.box(S.ext, CELL - 0.07, 0, ZF - 0.02, CELL, yt, ZF + 0.01, { only: 'Zx', color: S.extTint });

  const zg = open ? -0.04 : -Rf.pick([0.08, 0.2, 0.24]);
  g.push(M.translate(0, 0, ZF));
  g.box(pm, u0, 0, Math.min(zg, -0.06), u1, yp, 0.02, { only: open ? 'ZYzxX' : 'ZYxX', color: pc });
  g.box('concrete', 0, yt, -0.14, CELL, c.h, 0.02, { only: 'Zy' });

  const end = c.opt?.end || '', LD = 1.35, zi = open ? -LD : zg;
  if (end.includes('l')) g.box(inMat, u0 - 0.02, open ? 0 : yp, zi, u0, yt, 0, { only: 'X', color: inCol });
  if (end.includes('r')) g.box(inMat, u1, open ? 0 : yp, zi, u1 + 0.02, yt, 0, { only: 'x', color: inCol });
  g.box(inMat, u0, yt - 0.02, zi, u1, yt, 0.02, { only: 'y', color: mulc(inCol, 0.92) });

  if (!open) {
    glazing(g, Rf, R, u0, u1, yp, yt, zg, S.glassLit);
    if (c.opt?.arch) arch(g, S.ext, S.extTint, u0, u1, yt - 0.65, yt, -zg);
    if (c.opt?.grille) bars(g, R, u0 + 0.04, u1 - 0.04, yp + 0.03, yt - (c.opt?.arch ? 0.65 : 0.05), 0.03);
    if (!c.opt?.grille && R.chance(0.22)) ac(g, R, u0 + R.range(0.05, Math.max(0.06, u1 - u0 - 0.85)), 0.22, 0.02);
    if (R.chance(0.08)) g.quad('cloth', [u0 + 0.2, 0.35, 0.025], [u1 - 0.2, 0.35, 0.025], [u1 - 0.2, 1.005, 0.025], [u0 + 0.2, 1.005, 0.025], { color: R.pick(CLOTH) });
  } else {
    const zw = -LD;
    g.box(inMat, u0, 0, zw - 0.02, u1, yt, zw, { only: 'Zz', color: mulc(inCol, 0.95) });
    g.box('concrete', u0, -0.01, zw, u1, 0.01, 0, { only: 'Y' });
    const dz = zw + 0.02, fc = R.pick(FRAME_COLS), F = (a, b, d, e) => g.box('frame', a, b, dz, d, e, dz + 0.03, { only: 'Z', color: fc });
    g.box(pickGlass(R, 0.12), u0 + 0.12, 0.05, dz - 0.01, u0 + 0.72, 2.15, dz, { only: 'Z', color: glassTint(R), fit: true });
    g.box(pickGlass(R, 0.12), u0 + 0.8, 0.85, dz - 0.01, u1 - 0.12, 2.15, dz, { only: 'Z', color: glassTint(R), fit: true });
    F(u0 + 0.09, 0.05, u0 + 0.14, 2.2); F(u0 + 0.71, 0.05, u0 + 0.81, 2.2); F(u0 + 0.09, 2.14, u1 - 0.09, 2.2);
    F(u1 - 0.14, 0.85, u1 - 0.09, 2.2); F(u0 + 0.78, 0.8, u1 - 0.09, 0.86);
    laundry(g, R, u0, u1, yt - 0.4, -0.3);
    if (R.chance(0.45)) g.box('planks', u1 - 0.55, 0, zw, u1 - 0.04, R.range(1.2, 1.8), zw + 0.35, { only: 'ZxY', color: hex(R.pick([0xb09a78, 0x8f8f86, 0xd8d2c0])) });
    if (R.chance(0.25)) g.quad('cloth', [u0 + 0.2, 0.3, 0.025], [u1 - 0.2, 0.3, 0.025], [u1 - 0.2, 1.005, 0.025], [u0 + 0.2, 1.005, 0.025], { color: R.pick(CLOTH) });
  }
  g.pop();
}

defPiece('apt9_loggia', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => loggiaCell(g, lod, c));
defPiece('apt9_loggia_glazed', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => loggiaCell(g, lod, c, 'glazed'));
defPiece('apt9_loggia_open', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => loggiaCell(g, lod, c, 'open'));

defPiece('apt9_win', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = [0.05, 1.45, 0.9, Math.min(c.h - 0.35, 2.4)];
  if (lod >= 1) { wallSlab(g, lod, c, []); lod1Glass(g, c.R, ...h, c.style.glassLit); return; }
  wallSlab(g, lod, c, [h]);
  g.push(M.translate(0, 0, ZF));
  win(g, c.R, ...h, -(c.style.reveal ?? 0.17), { sill: c.outside, grille: c.ground && c.outside && c.R.chance(c.style.grilles ?? 0.9), lit: c.style.glassLit });
  g.pop();
});

defPiece('apt9_kitchen', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = [0.15, 1.35, 0.9, Math.min(c.h - 0.35, 2.4)];
  if (lod >= 1) { wallSlab(g, lod, c, []); lod1Glass(g, c.R, ...h, c.style.glassLit); return; }
  wallSlab(g, lod, c, [h]);
  g.push(M.translate(0, 0, ZF));
  win(g, c.R, ...h, -(c.style.reveal ?? 0.17), { sill: c.outside, grille: c.ground && c.outside && c.R.chance(c.style.grilles ?? 0.9), lit: c.style.glassLit });
  if (c.opt?.gas && c.outside) {
    g.bar('pipe_yellow', [0.15, c.ground ? 2.55 : 0, 0.07], [0.15, c.h, 0.07], 0.022, 0.022, { seg: 4 });
    g.bar('pipe_yellow', [0.15, 1.95, 0.07], [0.5, 1.95, 0.07], 0.016, 0.016, { seg: 4 });
  }
  g.pop();
});

defPiece('apt9_arch_win', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = [0.15, 1.35, 0.9, Math.min(c.h - 0.35, 2.45)];
  if (lod >= 1) { wallSlab(g, lod, c, []); lod1Glass(g, c.R, ...h, c.style.glassLit); return; }
  wallSlab(g, lod, c, [h]);
  const rev = c.style.reveal ?? 0.17;
  g.push(M.translate(0, 0, ZF));
  win(g, c.R, ...h, -rev, { sill: c.outside, grille: c.ground && c.outside && c.R.chance(c.style.grilles ?? 0.9), lit: c.style.glassLit });
  if (c.outside) arch(g, c.style.ext, c.style.extTint, h[0], h[1], 1.95, h[3], rev);
  g.pop();
});

defPiece('apt9_stair_win', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = [0.1, 1.4, 0.15, 1.45];
  if (lod >= 1) { wallSlab(g, lod, c, []); lod1Glass(g, c.R, ...h, 0.12); return; }
  wallSlab(g, lod, c, [h]);
  g.push(M.translate(0, 0, ZF));
  win(g, c.R, ...h, -0.2, { nx: 3, ny: 2, lit: 0.12, frameCol: hex(0xcfc9b8), sill: c.outside });
  g.pop();
});

defPiece('apt9_entry', { family: 'apt9', open: 'door', door: [0.1, 1.4], lods: 2 }, (g, lod, c) => {
  const op = [0.1, 1.4, 0, 2.25];
  if (lod >= 1) { wallSlab(g, lod, c, c.noLeaf ? [op] : []); if (!c.noLeaf) g.box('metal_paint', op[0], op[2], ZF + 0.003, op[1], op[3], ZF + 0.004, { only: 'Z', color: DOOR_COLS[0] }); return; }
  wallSlab(g, lod, c, [op]);
  const dc = c.R.pick(DOOR_COLS), dk = mulc(dc, 0.6), [a, b] = op;
  g.push(M.translate(0, 0, ZF));
  if (!c.noLeaf) {                                   // the world draws swinging leaves (doors.js) instead
    g.box('metal_paint', a, 0, -0.24, b, 2.25, -0.2, { only: 'Zz', color: dc });
    g.box('metal_paint', a + 0.88, 0, -0.2, a + 0.92, 2.25, -0.17, { only: 'ZxX', color: dk });
    g.box('metal_paint', a, 0, -0.2, b, 0.25, -0.185, { only: 'ZY', color: dk });
    g.box('steel', a + 0.72, 1.0, -0.2, a + 0.76, 1.28, -0.12, { skip: 'z' });
    g.box('glass', a + 0.22, 1.35, -0.2, a + 0.6, 1.8, -0.19, { only: 'Z' });
  }
  if (c.outside) {
    g.box('steel', b - 0.1, 1.1, 0, b + 0.05, 1.37, 0.035, { skip: 'z' });
    g.box('metal_dark', b - 0.075, 1.15, 0.035, b + 0.025, 1.27, 0.04, { only: 'Z' });
    g.box('plastic', 0.4, 2.35, 0, 1.1, 2.52, 0.02, { only: 'ZyxX', color: hex(0x1f4f8f) });
    g.box('lamp_lens', 0.63, 2.55, 0.02, 0.87, 2.65, 0.16, { skip: 'Y' });
  }
  g.pop();
});

function ornPanel(g, lod, c, hasWin) {
  const S = c.style, R = c.R, base = C(0xa8503c, 1.15), hi = C(0xa8503c, 1.45);
  const u0 = 0, u1 = 2 * CELL, cm = 1.5, wa = cm - 0.55, wb = cm + 0.55, ys = 1.95, yt = 2.42;
  if (lod >= 1) {
    g.box(RM, u0, 0, ZF - 0.01, u1, c.h, ZF, { only: 'Z', color: base });
    if (hasWin) lod1Glass(g, R, wa, wb, 0.8, yt, S.glassLit);
    return;
  }
  const holes = hasWin ? [[wa, wb, 0.8, yt]] : [];
  wallSlab(g, lod, c, holes, { x0: u0, x1: u1 });
  g.push(M.translate(0, 0, ZF));
  g.box(RM, u0, 0, -0.01, u1, c.h, 0.005, { only: 'Z', color: base });
  if (hasWin) {
    win(g, R, wa, wb, 0.8, yt, -0.17, { plain: true, sill: c.outside, lit: S.glassLit });
    arch(g, RM, base, wa, wb, ys, yt, 0.17);
  }
  const motif = c.opt?.motif ?? (c.level % 3), z = 0.09;
  const seg = (xa, ya, xb, yb, th) => relief(g, RM, [[xa, ya], [xb, yb], [xb, yb + th], [xa, ya + th]], 0, z, hi, [1, 3]);
  if (motif === 0) {
    for (const yy of [0.12, 2.5]) for (let i = 0; i < 6; i++) { const xa = u0 + 0.12 + i * 0.46, up = i % 2 === 0; seg(xa, yy + (up ? 0 : 0.3), xa + 0.46, yy + (up ? 0.3 : 0), 0.14); }
    for (const s of [-1, 1]) diamond(g, RM, cm + s * 1.05, hasWin ? 1.45 : 1.5, 0.3, 0.5, z, hi);
    if (!hasWin) diamond(g, RM, cm, 1.5, 0.45, 0.75, z, hi);
  } else if (motif === 1) {
    const stars = hasWin ? [[cm - 1.03, 1.45, 0.36], [cm + 1.03, 1.45, 0.36]] : [[cm, 1.5, 0.8], [cm - 1.05, 0.45, 0.3], [cm + 1.05, 0.45, 0.3], [cm - 1.05, 2.55, 0.3], [cm + 1.05, 2.55, 0.3]];
    for (const [x, y, r] of stars) {
      relief(g, RM, [[x - r * 0.72, y - r * 0.72], [x + r * 0.72, y - r * 0.72], [x + r * 0.72, y + r * 0.72], [x - r * 0.72, y + r * 0.72]], 0, z, hi);
      diamond(g, RM, x, y, r, r, z + 0.03, hi);
    }
    g.box(RM, u0 + 0.12, 0.14, 0, u1 - 0.12, 0.3, z, { only: 'ZyYxX', color: hi });
    g.box(RM, u0 + 0.12, 2.7, 0, u1 - 0.12, 2.86, z, { only: 'ZyYxX', color: hi });
  } else {
    const r = 1.36, cy = 1.5, th = 0.2;
    seg(cm - r, cy - th / 2, cm, cy - r - th / 2, th); seg(cm, cy - r - th / 2, cm + r, cy - th / 2, th);
    seg(cm - r, cy - th / 2, cm, cy + r - th / 2, th); seg(cm, cy + r - th / 2, cm + r, cy - th / 2, th);
    for (const [x, y] of [[cm - r + 0.02, cy], [cm + r - 0.02, cy]]) diamond(g, RM, x, y, 0.2, 0.3, z + 0.03, hi);
    if (!hasWin) diamond(g, RM, cm, cy, 0.5, 0.5, z, hi);
  }
  g.pop();
}

defPiece('apt9_orn', { family: 'apt9', cells: 2, open: 'window', lods: 2 }, (g, lod, c) => ornPanel(g, lod, c, c.opt?.win !== false));
defPiece('apt9_orn_panel', { family: 'apt9', cells: 2, lods: 2 }, (g, lod, c) => ornPanel(g, lod, c, false));

defPiece('apt9_rib', { family: 'apt9', lods: 2 }, (g, lod, c) => {
  wallSlab(g, lod, c, []);
  if (lod || !c.outside) return;
  g.push(M.translate(0, 0, ZF));
  ribbed(g, lod, c.style.ext, c.style.extTint, 0, CELL, 0, c.h);
  g.pop();
});

defPiece('apt9_recess', { family: 'apt9', lods: 2 }, (g, lod, c) => {
  const S = c.style, inMat = S.logg || IN, inCol = S.loggTint || [1, 1, 1];
  if (lod >= 1) { g.box(inMat, 0, 0, ZF - 0.01, CELL, c.h, ZF, { only: 'Z', color: inCol }); return; }
  g.box(inMat, 0, 0, ZF - 0.14, CELL, c.h, ZF - 0.12, { only: 'Z', color: inCol });
  g.box(S.int, 0, 0, -ZF, CELL, c.h, -ZF + 0.01, { only: 'z', color: S.intTint });
  g.box(S.ext, -0.02, 0, ZF - 0.12, 0, c.h, ZF, { only: 'X', color: S.extTint });
  g.box(S.ext, CELL, 0, ZF - 0.12, CELL + 0.02, c.h, ZF, { only: 'x', color: S.extTint });
  g.box('concrete', 0, 0, ZF - 0.12, CELL, 0.08, ZF + 0.02, { only: 'ZY' });
});

defPiece('apt9_gable_win', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => {
  const h = [0.15, 1.35, 0.9, Math.min(c.h - 0.35, 2.4)];
  if (lod >= 1) { wallSlab(g, lod, c, []); lod1Glass(g, c.R, ...h, c.style.glassLit); return; }
  wallSlab(g, lod, c, [h]);
  g.push(M.translate(0, 0, ZF));
  win(g, c.R, ...h, -(c.style.reveal ?? 0.17), { sill: c.outside, grille: c.ground && c.outside && c.R.chance(c.style.grilles ?? 0.9), lit: c.style.glassLit });
  g.pop();
});

defPiece('apt9_shop', { family: 'apt9', open: 'window', lods: 2 }, (g, lod, c) => {
  const yg = Math.min(c.h - 0.5, 3.0), h = [0.04, CELL - 0.04, 0.3, yg];
  if (lod >= 1) { wallSlab(g, lod, c, []); lod1Glass(g, c.R, ...h, 0.15); return; }
  wallSlab(g, lod, c, [h]);
  const R = c.R, fc = R.pick([0x2b2d30, 0xe9e6da, 0x8d9296].map(hex));
  g.push(M.translate(0, 0, ZF));
  // glass and frames stay inside the wall thickness (WT): set deeper, they stuck out into the room and left see-through slits
  g.box(R.chance(0.3) ? 'glass_curtain' : 'glass', h[0], 0.3, -0.17, h[1], yg, -0.15, { only: 'Zz', color: glassTint(R), fit: true });
  g.box('plaster_worn', h[0], 0, -0.2, h[1], 0.3, 0.02, { only: 'ZY', color: PLINTH });
  const F = (a, b, d, e, only = 'ZxX') => g.box('frame', a, b, -0.15, d, e, -0.09, { only, color: fc });
  F(h[0], 0.3, h[0] + 0.06, yg); F(h[1] - 0.06, 0.3, h[1], yg);
  F(h[0], yg - 0.07, h[1], yg, 'Zy'); F(h[0], 0.3, h[1], 0.38, 'ZY');
  if (R.chance(0.45)) g.box('cloth', 0.25, 0.9, -0.09, 1.05, 2.0, -0.078, { only: 'Z', color: R.pick(CLOTH) });
  g.pop();
});

defPiece('apt9_shop_door', { family: 'apt9', open: 'door', door: [0.2, 1.3], lods: 2 }, (g, lod, c) => {
  const yg = Math.min(c.h - 0.5, 3.0), h = [0.2, 1.3, 0.3, yg];
  if (lod >= 1) { wallSlab(g, lod, c, c.noLeaf ? [h] : []); if (!c.noLeaf) lod1Glass(g, c.R, ...h, 0.15); else g.box('glass', h[0], 2.4, ZF - 0.12, h[1], yg, ZF - 0.11, { only: 'Zz', fit: true }); return; }
  wallSlab(g, lod, c, [h]);
  const R = c.R, fc = R.pick([0x2b2d30, 0xe9e6da, 0x8d9296].map(hex)), zg = -0.12, zd = -0.2;    // inside the wall thickness
  g.push(M.translate(0, 0, ZF));
  g.box('plaster_worn', h[0], 0, zd, h[1], 0.3, 0.02, { only: 'ZY', color: PLINTH });
  g.box('glass', h[0], 2.4, zg - 0.02, h[1], yg, zg, { only: 'Z', color: glassTint(R), fit: true });
  g.box('frame', h[0], 2.4, zg, h[1], 2.47, zg + 0.06, { only: 'ZyY', color: fc });
  if (!c.noLeaf) {                                   // the world draws a swinging glass leaf (doors.js) instead
    g.box('glass', h[0], 0.3, zd - 0.02, h[1], 2.4, zd, { only: 'Zz', color: glassTint(R), fit: true });
    const D2 = (a, b, d, e) => g.box('frame', a, b, zd, d, e, zd + 0.04, { only: 'Z', color: fc });
    D2(h[0], 0.3, h[0] + 0.07, 2.4); D2(h[1] - 0.07, 0.3, h[1], 2.4); D2(h[0], 2.33, h[1], 2.4); D2(h[0], 0.3, h[1], 0.5);
    g.box('steel', h[1] - 0.23, 1.05, zd + 0.04, h[1] - 0.19, 1.55, zd + 0.1, { skip: 'z' });
  }
  g.pop();
});

defPiece('apt9_shutter', { family: 'apt9', lods: 2 }, (g, lod, c) => {
  const yg = Math.min(c.h - 0.5, 3.0), h = [0.04, CELL - 0.04, 0.3, yg];
  if (lod >= 1) { wallSlab(g, lod, c, []); g.box('metal_shutter', h[0], 0.3, ZF + 0.003, h[1], yg, ZF + 0.004, { only: 'Z', color: [0.85, 0.85, 0.85] }); return; }
  wallSlab(g, lod, c, [h]);
  g.push(M.translate(0, 0, ZF));
  g.box('metal_shutter', h[0], 0.3, -0.32, h[1], yg, -0.28, { only: 'Z', color: [0.85, 0.85, 0.85] });
  g.box('plaster_worn', h[0], 0, -0.35, h[1], 0.3, 0.02, { only: 'ZY', color: PLINTH });
  g.pop();
});

defPiece('apt9_attic', { family: 'apt9', lods: 2 }, (g, lod, c) => {
  const op = [0.15, 1.35, 0.5, 0.86];
  if (lod >= 1) {
    wallSlab(g, lod, c, []);
    g.box('metal_dark', op[0], op[2], ZF + 0.003, op[1], op[3], ZF + 0.004, { only: 'Z' });
    return;
  }
  wallSlab(g, lod, c, [op]);
  g.push(M.translate(0, 0, ZF));
  g.box('metal_dark', op[0], op[2], -0.3, op[1], op[3], -0.28, { only: 'Z' });
  g.box('concrete', 0, 0, 0, CELL, 0.12, 0.06, { only: 'ZYy' });
  g.pop();
});

defPiece('apt9_lift', { family: 'apt9', open: 'door', door: [0.3, 1.2], player: false, lods: 2 }, (g, lod, c) => {
  const op = [0.3, 1.2, 0, 2.1];
  if (lod >= 1) { wallSlab(g, lod, c, []); return; }
  wallSlab(g, lod, c, [op]);
  g.box('steel', op[0], 0, -0.04, op[1], 2.1, 0.04, { only: 'Zz', color: [0.65, 0.67, 0.7] });
  g.box('metal_dark', 0.745, 0, -0.05, 0.755, 2.1, 0.05, { only: 'Zz' });
});

// ------------------------------------------------------------------------------------------------ attachments
defPiece('apt9_lattice', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  const col = c.style.latTint || [1, 1, 1];
  const zb = ZF + 0.45, zf = ZF + 0.65, yb = 1.0, yc = 2.5;
  if (lod >= 1) {
    g.box(LM, 0, 0, zf - 0.01, CELL, c.h, zf, { only: 'Z', color: col });
    const dk = mulc(col, 0.28), r = 0.55, ym = 0.5, cx = CELL / 2;
    g.quad(LM, [cx - r, ym, zf + 0.02], [cx, ym - r, zf + 0.02], [cx + r, ym, zf + 0.02], [cx, ym + r, zf + 0.02], { color: dk });
    return;
  }
  const hw = 0.16, ya = c.opt?.bottom ? 0 : -0.5;
  const bar = (xa, xb) => relief(g, LM, [[xa - hw, ya], [xa + hw, ya], [xb + hw, yb], [xb - hw, yb]], zb, zf, col, [0, 2]);
  bar(0, CELL); bar(CELL, 0);
  g.box(LM, 0, yb - 0.05, zb, CELL, yb + 0.07, zf + 0.04, { only: 'ZYy', color: col });
  const y0 = yb + 0.07, s = 0.34;
  if (!c.opt?.odd) {
    if (c.opt?.endL) relief(g, LM, [[0, y0], [hw, y0], [0.5, y0 + s], [0.5, yc - s], [hw, yc], [0, yc]], zb, zf, col, [0, 4, 5]);
    else relief(g, LM, [[-hw, y0], [hw, y0], [0.5, y0 + s], [0.5, yc - s], [hw, yc], [-hw, yc], [-0.5, yc - s], [-0.5, y0 + s]], zb, zf, col, [0, 4]);
  }
  if (c.opt?.endR) relief(g, LM, [[CELL - hw, y0], [CELL, y0], [CELL, yc], [CELL - hw, yc], [CELL - 0.5, yc - s], [CELL - 0.5, y0 + s]], zb, zf, col, [0, 1, 2]);
  if (c.opt?.top) g.box(LM, 0, yc, zb, CELL, c.h, zf, { only: 'Zy', color: col });
  for (const tx of [0.15, CELL - 0.27]) g.box(LM, tx, 0, ZF, tx + 0.12, 0.12, zb, { only: 'YxX', color: col });
});

defPiece('apt9_plinth', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  const base = c.opt?.base ?? c.bp?.base ?? 1.2;
  if (base <= 0.05) return;
  if (lod >= 1) {
    g.box('plaster_worn', 0, -base, ZF, CELL, 0, ZF + 0.05, { only: 'Z', color: PLINTH });
    return;
  }
  g.box('plaster_worn', 0, -base, ZF, CELL, 0, ZF + 0.05, { only: 'Z', color: PLINTH });
  g.box('concrete', 0, -0.05, ZF, CELL, 0, ZF + 0.06, { only: 'ZYy' });
  if (c.opt?.vent && base >= 0.7) {
    g.box('metal_dark', 0.4, -base + 0.3, ZF + 0.045, 1.1, -base + 0.7, ZF + 0.055, { only: 'Z' });
  }
});

defPiece('apt9_porch', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  const base = c.opt?.base ?? c.bp?.base ?? 1.2;
  const n = Math.max(1, Math.round(base / 0.16)), sh = base / n, sd = 0.32;
  const landD = 1.5, x0 = -0.55, x1 = CELL + 0.55;
  if (lod >= 1) {
    g.box('concrete', x0, -base, ZF, x1, 0, ZF + landD + n * sd, { only: 'ZYxX' });
    g.box('concrete', -0.95, 2.7, ZF, CELL + 0.95, 2.86, ZF + 1.9, { skip: 'z' });
    return;
  }
  g.box('concrete', x0, -base, ZF, x1, 0, ZF + landD, { skip: 'yz' });
  for (let s = 0; s < n; s++) {
    g.box('concrete', x0, -base, ZF + landD + s * sd, x1, -s * sh, ZF + landD + (s + 1) * sd, { skip: 'yz' });
  }
  g.box('concrete', -0.95, 2.7, ZF, CELL + 0.95, 2.86, ZF + 1.9, { skip: 'z' });
  for (const ux of [-0.8, CELL + 0.8]) g.cyl('metal_paint', ux, ZF + 1.75, 0, 2.7, 0.035, 0.035, { seg: 5, color: DARK });
  g.box('concrete', x0 - 0.15, -base, ZF, x0, 0.45, ZF + landD, { skip: 'z' });
  g.box('planks', -1.0, 1.1, ZF + 0.05, -0.1, 1.8, ZF + 0.08, { skip: 'z', color: hex(0x8a8f86) });
  g.box('frame', -0.93, 1.35, ZF + 0.08, -0.65, 1.73, ZF + 0.085, { only: 'Z' });
  g.box('frame', -0.57, 1.2, ZF + 0.08, -0.2, 1.55, ZF + 0.085, { only: 'Z', color: hex(0xe8d9a0) });
  g.push(M.translate(0, -base, ZF));
  bench(g, -2.5, 0.9);
  g.cyl('concrete', -0.65, 1.45, 0, 0.55, 0.2, 0.24, { seg: 6 });
  g.pop();
});

defPiece('apt9_ac', { type: 'att', family: 'apt9', lods: 1 }, (g, lod, c) => {
  if (lod) return;
  ac(g, c.R, c.opt?.x ?? 0.35, c.opt?.y ?? 0.25, ZF);
});

defPiece('apt9_gas', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  if (lod) return;
  g.bar('pipe_yellow', [0, 2.55, ZF + 0.09], [CELL, 2.55, ZF + 0.09], 0.028, 0.028, { seg: 5 });
  if (c.opt?.riser) g.bar('pipe_yellow', [0.15, 2.55, ZF + 0.09], [0.15, c.h, ZF + 0.09], 0.022, 0.022, { seg: 4 });
});

defPiece('apt9_fascia', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  const a = c.opt?.a ?? -1.5, b = c.opt?.b ?? CELL + 1.5;
  g.box('plastic', a, 2.95, ZF, b, 3.9, ZF + 0.18, { only: lod ? 'Z' : 'ZyxX', color: c.opt?.tint || [0.17, 0.18, 0.19] });
  if (lod) return;
  g.box('concrete', a, 3.9, ZF, b, 4.05, ZF + 1.0, { skip: 'z' });
  if (c.opt?.uv) {
    const [u0, v0, u1, v1] = c.opt.uv, sw = Math.min(b - a - 0.6, 3.4), su = (a + b) / 2 - sw / 2, sy = 3.42 - sw / 8;
    g.quad('sign', [su, sy, ZF + 0.19], [su + sw, sy, ZF + 0.19], [su + sw, sy + sw / 4, ZF + 0.19], [su, sy + sw / 4, ZF + 0.19], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
  }
  if (c.opt?.awn) {
    const ac2 = c.R.pick(CLOTH);
    g.quad('cloth', [a + 0.1, 2.45, ZF + 1.1], [b - 0.1, 2.45, ZF + 1.1], [b - 0.1, 2.95, ZF + 0.18], [a + 0.1, 2.95, ZF + 0.18], { color: ac2 });
    g.quad('cloth', [a + 0.1, 2.25, ZF + 1.1], [b - 0.1, 2.25, ZF + 1.1], [b - 0.1, 2.45, ZF + 1.1], [a + 0.1, 2.45, ZF + 1.1], { color: mulc(ac2, 0.85) });
  }
});

defPiece('apt9_steps', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  const base = c.opt?.base ?? c.bp?.base ?? 0.45;
  if (lod >= 1) { g.box('concrete', 0, -base, ZF, CELL, 0, ZF + 0.7, { only: 'ZY' }); return; }
  g.box('concrete', 0, -base, ZF, CELL, -base / 3, ZF + 0.65, { skip: 'yz' });
  g.box('concrete', 0.15, -base / 3, ZF, CELL - 0.15, 0, ZF + 0.35, { skip: 'yz' });
});

defPiece('apt9_dish', { type: 'att', family: 'apt9', lods: 2 }, (g, lod, c) => {
  if (lod) return;
  g.box('metal_dark', 0.2, 2.5, ZF, 0.24, 2.54, ZF + 0.3, { skip: 'z' });
  g.push(M.mul(M.translate(0.22, 2.55, ZF + 0.3), M.rotX(1.15)));
  g.cyl('metal_paint', 0, 0, 0, 0.09, 0.04, 0.3, { seg: 8, caps: 't', color: [0.8, 0.8, 0.78] });
  g.pop();
});

// ------------------------------------------------------------------------------------------------ generator
function decomposeWings(nx, nz, mask) {
  const r1 = rects(nx, nz, mask);
  const tm = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) tm[j + i * nz] = mask[i + j * nx];
  const r2 = rects(nz, nx, tm).map(([j0, i0, j1, i1]) => [i0, j0, i1, j1]);
  const minSide = (rs) => Math.min(...rs.map(([a, b, c, d]) => Math.min(c - a, d - b)));
  if (r1.length < r2.length) return r1;
  if (r2.length < r1.length) return r2;
  return minSide(r2) > minSide(r1) ? r2 : r1;
}

function splitSections(len) {
  const n = Math.max(1, Math.round(len / 13));
  const base = Math.floor(len / n), rem = len % n;
  const out = []; let cur = 0;
  for (let i = 0; i < n; i++) { const l = base + (i < rem ? 1 : 0); out.push([cur, cur + l]); cur += l; }
  return out;
}

function streetPick(skin, pos, len, levelIdx, shop, R, flatSeed, isFirstWing, isLatBot, isLatTop) {
  const isGable = false;
  if (skin === 'lattice') {
    if (pos === 0 || pos === len - 1) return ['apt9_rib', null];
    const idx = pos - 1;
    const endL = idx === 0, endR = pos === len - 2;
    return ['apt9_loggia', { seed: flatSeed, grille: levelIdx === 0, pier: pos === Math.floor(len / 2) ? 'l' : undefined }, { odd: idx % 2 === 1, endL, endR, bottom: isLatBot, top: isLatTop }];
  }
  const loggLeft = pos < 4, loggRight = pos >= len - 4;
  if (loggLeft || loggRight) {
    const end = pos === 0 ? 'l' : pos === len - 1 ? 'r' : pos === 3 ? 'r' : pos === len - 4 ? 'l' : '';
    const pier = pos === 2 || pos === len - 2 ? 'l' : undefined;
    const arch = skin === 'orn' && levelIdx === (shop ? 1 : 0);
    return ['apt9_loggia', { seed: flatSeed, end, pier, grille: levelIdx === 0, arch }];
  }
  const mid = pos - 4, midLen = len - 8;
  if (skin === 'orn') {
    const cm = Math.floor(midLen / 2);
    if (mid === cm - 1) return ['apt9_orn', { motif: levelIdx % 3 }];
    if (mid === cm) return ['SKIP', null];
    if (mid === cm - 2 || mid === cm + 1) return [levelIdx === (shop ? 1 : 0) ? 'apt9_arch_win' : 'apt9_win', null];
    return ['apt9_panel', { joint: 'lr' }];
  }
  // banded & white: w p w p w
  return [mid % 2 === 0 ? 'apt9_win' : 'apt9_panel', mid % 2 === 1 ? { joint: 'lr' } : null];
}

function gen9(skin, spec) {
  const { nx, nz, mask } = spec;
  const wings = decomposeWings(nx, nz, mask);
  if (!wings.length) return null;
  let maxLen = 0;
  for (const [i0, j0, i1, j1] of wings) {
    const w = i1 - i0, d = j1 - j0;
    const mn = Math.min(w, d), mx = Math.max(w, d);
    if (mn < 7 || mn > 13) return null;
    if (mx > maxLen) maxLen = mx;
  }
  if (maxLen < 12) return null;

  const R = RNG((spec.seed ^ 0x9e3779b9) >>> 0);
  const style = R.pick(SKIN_STYLES[skin]);
  const L = Math.max(6, Math.min(10, spec.levels || 9));
  const shop = !!spec.shop;

  const bp = newBlueprint(nx, nz, style, L + 1, 3.0);
  bp.seed = spec.seed;
  bp.roofMask = mask;
  bp.roof = { type: 'flat', parapet: true };
  bp.base = shop ? (spec.pois && spec.pois.length ? 0.9 : 0.45) : 1.2;   // a block with places mapped in it: their units sit up a flight of steps (owner, 2026-12-02)
  bp.levels[0].h = shop ? 4.5 : 3.0;
  bp.levels[L].h = 1.5;
  for (let k = 0; k <= L; k++) bp.levels[k].floor.set(mask);

  const inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx];
  const cores = [];
  const wingMeta = [];
  let flatCounter = 1;

  // Determine wing orientation, yard side, sections, and place cores + interior partitions
  for (let wi = 0; wi < wings.length; wi++) {
    const [i0, j0, i1, j1] = wings[wi];
    const w = i1 - i0, d = j1 - j0;
    const alongX = w >= d;
    const len = alongX ? w : d, dep = alongX ? d : w;

    // Determine which long side is yard vs street
    let yardNeg = true;
    if (alongX) {
      // +z (j1 === nz) is street; if j0 === 0 and j1 < nz, check if courtyard is on -z or +z
      let emptyNeg = 0, emptyPos = 0;
      for (let i = i0; i < i1; i++) {
        if (j0 > 0 && !inside(i, j0 - 1)) emptyNeg++;
        if (j1 < nz && !inside(i, j1)) emptyPos++;
      }
      yardNeg = emptyPos > emptyNeg ? false : true;
    } else {
      let emptyNeg = 0, emptyPos = 0;
      for (let j = j0; j < j1; j++) {
        if (i0 > 0 && !inside(i0 - 1, j)) emptyNeg++;
        if (i1 < nx && !inside(i1, j)) emptyPos++;
      }
      yardNeg = emptyPos >= emptyNeg ? false : true;
    }

    const secs = splitSections(len);
    const wInfo = { i0, j0, i1, j1, alongX, len, dep, yardNeg, secs: [] };
    wingMeta.push(wInfo);

    for (let si = 0; si < secs.length; si++) {
      const [s0, s1] = secs[si];
      const slen = s1 - s0;
      const cMid = (alongX ? i0 : j0) + s0 + Math.floor(slen / 2);
      const c0 = cMid - 1, c1 = cMid, c2 = cMid + 1;
      const coreStart = alongX ? (yardNeg ? j0 : j1 - 1) : (yardNeg ? i0 : i1 - 1);
      const Lmax = shop ? 5 : 3;
      const coreEnd = yardNeg ? coreStart + Lmax + 1 : coreStart - Lmax - 1;
      const yMin = Math.min(coreStart, coreEnd), yMax = Math.max(coreStart, coreEnd);

      const flatA = (spec.seed * 131 + flatCounter++) >>> 0;
      const flatB = (spec.seed * 131 + flatCounter++) >>> 0;
      const flatC = (spec.seed * 131 + flatCounter++) >>> 0;
      wInfo.secs.push({ s0, s1, slen, c0, c1, c2, coreStart, coreEnd, yMin, yMax, flatA, flatB, flatC });
      cores.push({ alongX, yardNeg, c0, c1, c2, coreStart, yMin, yMax, i0, j0, i1, j1 });

      // Switchback stairs on levels 0..L-1
      let col = c0;
      let dir = alongX ? (yardNeg ? 1 : 3) : (yardNeg ? 0 : 2);
      let jb = yardNeg ? coreStart + 1 : coreStart - 1;
      for (let k = 0; k < L; k++) {
        const sc = stairCells(bp.levels[k].h);
        if (alongX) {
          bp.levels[k].stairs.push([col, jb, dir, sc]);
          const lo = dir === 1 ? jb : jb - sc + 1;
          for (let dd = 0; dd < sc; dd++) bp.levels[k + 1].floor[col + (lo + dd) * nx] = 0;
          // Rail between c0 and c1 on level k+1
          for (let dd = 0; dd < sc; dd++) bp.levels[k + 1].walls.push([c1, lo + dd, 1, 0, 'rail']);
          const top = dir === 1 ? jb + sc - 1 : jb - sc + 1;
          col = col === c0 ? c1 : c0;
          dir = dir === 1 ? 3 : 1;
          jb = top;
        } else {
          bp.levels[k].stairs.push([jb, col, dir, sc]);
          const lo = dir === 0 ? jb : jb - sc + 1;
          for (let dd = 0; dd < sc; dd++) bp.levels[k + 1].floor[(lo + dd) + col * nx] = 0;
          for (let dd = 0; dd < sc; dd++) bp.levels[k + 1].walls.push([lo + dd, c1, 0, 0, 'rail']);
          const top = dir === 0 ? jb + sc - 1 : jb - sc + 1;
          col = col === c0 ? c1 : c0;
          dir = dir === 0 ? 2 : 0;
          jb = top;
        }
      }

      // Interior walls: core enclosure, lift shaft, flat party walls, flat partitions
      for (let k = 0; k < L; k++) {
        const lv = bp.levels[k];
        if (alongX) {
          // Core side walls along z (x = c0 and x = c2 + 1)
          const doorJ = yardNeg ? yMin : yMax;
          for (let j = yMin; j <= yMax; j++) {
            lv.walls.push([c0, j, 1, 0, j === doorJ ? 'door' : 'wall']);
            lv.walls.push([c2 + 1, j, 1, 0, j === doorJ ? 'door' : 'wall']);
          }
          // Core street-side wall (to flat C)
          const cWallJ = yardNeg ? yMax + 1 : yMin;
          if (cWallJ > j0 && cWallJ < j1) {
            for (let i = c0; i <= c2; i++) lv.walls.push([i, cWallJ, 0, 0, i === c2 ? 'door' : 'wall']);
          }
          // Lift shaft on c2, row y1 (next to yard landing)
          const lRow = yardNeg ? yMin + 1 : yMax - 1;
          lv.walls.push([c2, lRow, 1, 0, 'wall']);
          lv.walls.push([c2, yardNeg ? lRow : lRow + 1, 0, 0, 'apt9_lift']);
          lv.walls.push([c2, yardNeg ? lRow + 1 : lRow, 0, 0, 'wall']);
          // Section party wall
          if (si > 0) for (let j = j0; j < j1; j++) lv.walls.push([i0 + s0, j, 1, 0, 'wall']);
          // Flat C side walls (beyond core)
          for (let j = j0; j < j1; j++) {
            if (j < yMin || j > yMax) {
              lv.walls.push([c0, j, 1, 0, 'wall']);
              lv.walls.push([c2 + 1, j, 1, 0, 'wall']);
            }
          }
        } else {
          const doorI = yardNeg ? yMin : yMax;
          for (let i = yMin; i <= yMax; i++) {
            lv.walls.push([i, c0, 0, 0, i === doorI ? 'door' : 'wall']);
            lv.walls.push([i, c2 + 1, 0, 0, i === doorI ? 'door' : 'wall']);
          }
          const cWallI = yardNeg ? yMax + 1 : yMin;
          if (cWallI > i0 && cWallI < i1) {
            for (let j = c0; j <= c2; j++) lv.walls.push([cWallI, j, 1, 0, j === c2 ? 'door' : 'wall']);
          }
          const lCol = yardNeg ? yMin + 1 : yMax - 1;
          lv.walls.push([lCol, c2, 0, 0, 'wall']);
          lv.walls.push([yardNeg ? lCol : lCol + 1, c2, 1, 0, 'apt9_lift']);
          lv.walls.push([yardNeg ? lCol + 1 : lCol, c2, 1, 0, 'wall']);
          if (si > 0) for (let i = i0; i < i1; i++) lv.walls.push([i, j0 + s0, 0, 0, 'wall']);
          for (let i = i0; i < i1; i++) {
            if (i < yMin || i > yMax) {
              lv.walls.push([i, c0, 0, 0, 'wall']);
              lv.walls.push([i, c2 + 1, 0, 0, 'wall']);
            }
          }
        }

        // Partition flats A & B on residential levels
        if (!(k === 0 && shop)) {
          const mkFlat = (a0, b0, a1, b1) => {
            const fm = new Uint8Array(nx * nz);
            for (let jj = b0; jj < b1; jj++) for (let ii = a0; ii < a1; ii++) fm[ii + jj * nx] = mask[ii + jj * nx];
            partition(lv, nx, nz, fm, R, { span: 3 });
          };
          if (alongX) {
            mkFlat(i0 + s0, j0, c0, j1);
            mkFlat(c2 + 1, j0, i0 + s1, j1);
          } else {
            mkFlat(i0, j0 + s0, i1, c0);
            mkFlat(i0, c2 + 1, i1, j0 + s1);
          }
        }
      }
    }
  }

  // Helper to find which wing & section an edge belongs to
  const findContext = (i, j, axis, face) => {
    for (const w of wingMeta) {
      if (w.alongX) {
        if (axis === 0 && i >= w.i0 && i < w.i1 && (j === w.j0 || j === w.j1)) {
          const isYard = (j === w.j0 && w.yardNeg) || (j === w.j1 && !w.yardNeg);
          const sec = w.secs.find((s) => i >= w.i0 + s.s0 && i < w.i0 + s.s1) || w.secs[0];
          return { w, sec, role: isYard ? 'yard' : 'street', pos: i - w.i0 - sec.s0, len: sec.slen, along: i };
        }
        if (axis === 1 && j >= w.j0 && j < w.j1 && (i === w.i0 || i === w.i1)) {
          return { w, sec: w.secs[0], role: 'gable', pos: j - w.j0, len: w.dep, along: j };
        }
      } else {
        if (axis === 1 && j >= w.j0 && j < w.j1 && (i === w.i0 || i === w.i1)) {
          const isYard = (i === w.i0 && w.yardNeg) || (i === w.i1 && !w.yardNeg);
          const sec = w.secs.find((s) => j >= w.j0 + s.s0 && j < w.j0 + s.s1) || w.secs[0];
          return { w, sec, role: isYard ? 'yard' : 'street', pos: j - w.j0 - sec.s0, len: sec.slen, along: j };
        }
        if (axis === 0 && i >= w.i0 && i < w.i1 && (j === w.j0 || j === w.j1)) {
          return { w, sec: w.secs[0], role: 'gable', pos: i - w.i0, len: w.dep, along: i };
        }
      }
    }
    return { w: null, sec: null, role: 'yard', pos: axis === 0 ? i : j, len: 13, along: axis === 0 ? i : j };
  };

  // Perimeter walls and attachments on all levels
  for (let k = 0; k <= L; k++) {
    const lv = bp.levels[k];
    if (k === L) {
      perimeter(lv, nx, nz, mask, () => 'apt9_attic');
      continue;
    }

    const skipSet = new Set();
    const keyOf = (i, j, ax) => `${i},${j},${ax}`;
    const edgeList = [];
    perimeter(lv, nx, nz, mask, (i, j, axis, face) => {
      edgeList.push([i, j, axis, face]);
      return null;
    });

    // Shop plan per street edge run if k === 0 && shop
    const shopUnits = new Map();
    if (k === 0 && shop) {
      for (const w of wingMeta) {
        for (const sec of w.secs) {
          let p = 1;
          while (p < sec.slen - 1) {
            const uLen = Math.min(sec.slen - 1 - p, R.pick([3, 4, 5]));
            if (uLen < 2) break;
            const doorPos = p + Math.floor(uLen / 2);
            const midPos = p + Math.floor(uLen / 2);
            const fc = R.pick(FASCIA), sign = R.pick(SHOP_SIGNS), awn = R.chance(0.35), shut = R.chance(0.15);
            for (let q = p; q < p + uLen; q++) {
              shopUnits.set(`${w.secs.indexOf(sec)}:${sec.s0 + q}`, {
                isDoor: q === doorPos,
                isMid: q === midPos,
                a: -(midPos - p) * CELL,
                b: (p + uLen - midPos) * CELL,
                fc, sign, awn, shut,
              });
            }
            p += uLen + 1;
          }
        }
      }
    }

    let edgeIdx = 0;
    for (const [i, j, axis, face] of edgeList) {
      if (skipSet.has(keyOf(i, j, axis))) continue;
      const ctx = findContext(i, j, axis, face);
      const { w, sec, role, pos, len } = ctx;

      if (k === 0) {
        lv.att.push([i, j, axis, face, 'apt9_plinth', { base: bp.base, vent: !shop && (edgeIdx % 4 === 0) }]);
      }
      edgeIdx++;

      if (role === 'street') {
        if (k === 0 && shop && sec) {
          const su = shopUnits.get(`${w.secs.indexOf(sec)}:${sec.s0 + pos}`);
          if (!su) { lv.walls.push([i, j, axis, face, 'apt9_panel', null, { joint: 'lr' }]); continue; }
          if (su.isDoor) {
            lv.walls.push([i, j, axis, face, 'apt9_shop_door']);
            lv.att.push([i, j, axis, face, 'apt9_steps', { base: bp.base }]);
          } else {
            lv.walls.push([i, j, axis, face, su.shut ? 'apt9_shutter' : 'apt9_shop']);
          }
          if (su.isMid) {
            lv.att.push([i, j, axis, face, 'apt9_fascia', { a: su.a, b: su.b, tint: su.fc, uv: signUV(su.sign), awn: su.awn }]);
          }
          continue;
        }
        const flatSeed = sec ? (pos < 4 ? sec.flatA : pos >= len - 4 ? sec.flatB : sec.flatC) : spec.seed;
        const [piece, opt, latOpt] = streetPick(skin, pos, len, k, shop, R, flatSeed, true, k === (shop ? 1 : 0), k === L - 1);
        if (piece === 'SKIP') continue;
        if (piece === 'apt9_orn') {
          const nxt = axis === 0 ? keyOf(i + 1, j, axis) : keyOf(i, j + 1, axis);
          skipSet.add(nxt);
        }
        lv.walls.push([i, j, axis, face, piece, null, opt]);
        if (latOpt) lv.att.push([i, j, axis, face, 'apt9_lattice', latOpt]);
      } else if (role === 'yard') {
        const isCore = sec && (w.alongX ? (i >= sec.c0 && i <= sec.c2) : (j >= sec.c0 && j <= sec.c2));
        if (isCore) {
          const cIdx = (w.alongX ? i : j) - sec.c0;
          if (k === 0) {
            if (cIdx === 1) {
              lv.walls.push([i, j, axis, face, 'apt9_entry']);
              lv.att.push([i, j, axis, face, 'apt9_porch', { base: bp.base }]);
            } else {
              lv.walls.push([i, j, axis, face, 'apt9_panel', null, { joint: 'lr' }]);
            }
          } else {
            lv.walls.push([i, j, axis, face, cIdx < 2 ? 'apt9_stair_win' : 'apt9_panel', null, cIdx === 2 ? { joint: 'lr' } : null]);
          }
        } else {
          const isKitchen = pos === 0 || pos === len - 1 || pos === 3 || pos === len - 4;
          const isWin = pos === 1 || pos === len - 2;
          const piece = isKitchen ? 'apt9_kitchen' : isWin ? 'apt9_win' : 'apt9_panel';
          const gas = isKitchen && (pos === 0 || pos === len - 1);
          lv.walls.push([i, j, axis, face, piece, null, isKitchen ? { gas } : { joint: 'lr' }]);
          if (k === 0) lv.att.push([i, j, axis, face, 'apt9_gas', { riser: gas }]);
          if (k > 0 && (isKitchen || isWin) && R.chance(0.45)) lv.att.push([i, j, axis, face, 'apt9_ac', { y: R.range(0.15, 0.35) }]);
          if (isKitchen && R.chance(0.1)) lv.att.push([i, j, axis, face, 'apt9_dish']);
        }
      } else {
        // Gable
        const mid = Math.floor(len / 2);
        if (pos === mid - 1) {
          if (skin === 'orn') {
            const nxt = axis === 0 ? keyOf(i + 1, j, axis) : keyOf(i, j + 1, axis);
            skipSet.add(nxt);
            lv.walls.push([i, j, axis, face, 'apt9_orn_panel', null, { motif: k % 3 }]);
          } else if (skin === 'white') {
            lv.walls.push([i, j, axis, face, 'apt9_recess']);
          } else if (skin === 'lattice') {
            lv.walls.push([i, j, axis, face, 'apt9_rib']);
          } else {
            lv.walls.push([i, j, axis, face, 'apt9_panel', null, { joint: 'lr' }]);
          }
        } else if (pos === mid) {
          if (skin === 'orn') continue;
          if (skin === 'white') lv.walls.push([i, j, axis, face, 'apt9_recess']);
          else if (skin === 'lattice') lv.walls.push([i, j, axis, face, 'apt9_rib']);
          else lv.walls.push([i, j, axis, face, 'apt9_panel', null, { joint: 'lr' }]);
        } else if ((pos + k) % 3 === 1) {
          lv.walls.push([i, j, axis, face, 'apt9_gable_win']);
          if (k > 0 && R.chance(0.35)) lv.att.push([i, j, axis, face, 'apt9_ac', { y: 0.2 }]);
        } else {
          lv.walls.push([i, j, axis, face, 'apt9_panel', null, { joint: 'lr' }]);
        }
      }
    }
  }

  // Roof: lift machine rooms, vent stacks, TV antennas
  const ytop = bp.base + bp.levels.reduce((s, lv) => s + lv.h, 0);
  const S0 = STYLES[style];
  bp.draw = (g, lod) => {
    const yM = ytop + 2.8;
    for (const c of cores) {
      const cx = c.alongX ? (c.c0 + 1.5) * CELL : (c.yardNeg ? (c.i0 + 1.5) * CELL : (c.i1 - 1.5) * CELL);
      const cz = c.alongX ? (c.yardNeg ? (c.j0 + 1.5) * CELL : (c.j1 - 1.5) * CELL) : (c.c0 + 1.5) * CELL;
      const x0 = cx - 2.0, x1 = cx + 2.0, z0 = cz - 2.5, z1 = cz + 2.5;
      g.box(S0.ext, x0, ytop, z0, x1, yM, z1, { skip: 'yY', color: S0.extTint });
      g.box('concrete', x0 - 0.15, yM, z0 - 0.15, x1 + 0.15, yM + 0.15, z1 + 0.15);
      if (lod === 0) {
        g.box('metal_paint', cx - 0.4, ytop, z1, cx + 0.45, ytop + 1.9, z1 + 0.03, { skip: 'z', color: DOOR_COLS[0] });
        g.box('glass', cx - 0.5, ytop + 1.3, z0 - 0.02, cx + 0.5, ytop + 2.1, z0 - 0.01, { only: 'z' });
        g.box('frame', cx - 0.55, ytop + 1.25, z0 - 0.04, cx + 0.55, ytop + 1.3, z0, { skip: 'Z', color: hex(0xcfc9b8) });
        g.box('metal_dark', x1, ytop + 1.6, cz - 0.6, x1 + 0.03, ytop + 2.3, cz + 0.6, { only: 'XyY' });
        g.box('metal_dark', x0 - 0.03, ytop + 1.6, cz - 0.6, x0, ytop + 2.3, cz + 0.6, { only: 'xyY' });
      }
      // 2 vent stacks per section at mid-depth
      const mx = (c.i0 + c.i1) * 0.5 * CELL, mz = (c.j0 + c.j1) * 0.5 * CELL;
      for (const s of [-1, 1]) {
        const vx = c.alongX ? cx + s * 6.0 : mx;
        const vz = c.alongX ? mz : cz + s * 6.0;
        g.box('concrete', vx - 0.5, ytop, vz - 0.6, vx + 0.5, ytop + 0.9, vz + 0.6, { skip: 'yY' });
        g.box('concrete', vx - 0.62, ytop + 0.9, vz - 0.72, vx + 0.62, ytop + 1.0, vz + 0.72, lod ? { skip: 'y' } : {});
      }
      if (lod === 0) {
        const ax = cx + 3.5, az = cz;
        g.bar('metal_dark', [ax, ytop, az], [ax, ytop + 3.2, az], 0.03, 0.02, { seg: 4 });
        for (const [h, l] of [[3.1, 0.7], [2.8, 0.55], [2.5, 0.7]]) g.bar('metal_dark', [ax - l, ytop + h, az], [ax + l, ytop + h, az], 0.012, 0.012, { seg: 3 });
      }
    }
  };

  return bp;
}

const USE = { struct: ['BLOCK'], levels: [6, 10], depth: [10, 17] };
defGenerator('apt9_band', { use: { ...USE, weight: 4 }, gen: (spec) => gen9('band', spec) });
defGenerator('apt9_lattice', { use: { ...USE, weight: 2 }, gen: (spec) => gen9('lattice', spec) });
defGenerator('apt9_orn', { use: { ...USE, weight: 2 }, gen: (spec) => gen9('orn', spec) });
defGenerator('apt9_white', { use: { ...USE, weight: 2 }, gen: (spec) => gen9('white', spec) });
