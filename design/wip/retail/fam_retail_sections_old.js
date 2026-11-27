// Shops, supermarkets, kiosks, bazaars, fuel stations, food places.
//   PREFABS  stand-alone buildings picked by footprint size: kiosks, shop boxes, supermarkets, choyxona, to'yxona, car wash,
//            bazaar gate and sheds, fuel stations
//   BLOCKS   section modules for long rows and deep stores: shop rows (6 m bays), big stores (12 m bays), mall skin, car-service row
// Every shop unit is planned first (plan* functions: everything both detail levels and the door list must agree on) and drawn after.
// Door records: [x, z, yaw, width] with yaw = direction the door faces (0 = +z front, PI = back, +-PI/2 = sides).
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { wall, windowUnit, acUnit, grille } from './bld.js';
import { SIGNS, signUV } from '../w/kitcanvas.js';

defMaterial('retail_panel', { tile: 1, color: [1, 1, 1], rough: 0.4, metal: 0.12 });     // aluminium composite cladding (tinted per building)
defMaterial('retail_gloss', { tile: 1, color: [1, 1, 1], rough: 0.1, metal: 0 });        // goods and posters seen behind shop glass

// ---------------------------------------------------------------- palettes and small helpers
const grey = (v) => [v, v, v], mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k], PI = Math.PI;
const FELT = [0.62, 0.61, 0.58], PANEL = grey(0.62), SEAM = grey(0.16);
const FASCIA = [0x2b2d30, 0x2b2d30, 0x3a3d42, 0xb3261e, 0x1c7a3f, 0x1f4f8f, 0xe07a1e, 0xece9e2, 0x6b2f5a, 0x0f5a56].map(hex);
const FRAMES = [0xe9e6da, 0xe9e6da, 0xf3f2ec, 0x5a5e63, 0x6a4a30, 0x9a9ea2, 0xb8bcc0].map(hex);
const SHUT = [[1, 1, 1], [0.85, 0.88, 0.92], [0.62, 0.74, 0.95], [1.0, 0.93, 0.76], [0.55, 0.57, 0.6], [0.5, 0.75, 0.6]];
const AWN = [0xb8382e, 0x2f6b4a, 0x2f5f93, 0xd98a1e, 0x7a1f2a, 0x30343a].map(hex);
const GOODS = [0xd83a2e, 0xf2c230, 0x2f7fd0, 0x3fa34d, 0xf08a24, 0xf4f1e6, 0x8a3fa0, 0x30b5c0, 0x7a4a2a].map(hex);
const TOOLS = [0x8a8f94, 0xc9541e, 0x2b2d30, 0xd9b23a, 0x3a5a8a, 0x9a3a2a, 0xcfcfcb].map(hex);
const DOORS = [0x6f7478, 0x3d5a7a, 0x5a3a28, 0x7a2a22, 0x2f4a3a, 0x8a8f94].map(hex);
const TILE_RED = hex(0xa8644e).map((v) => v * 2.4), TILE_GREY = grey(1.25), PLINTH = hex(0x55504a).map((v) => v * 1.5);
const SI = Object.fromEntries(SIGNS.map((s, i) => [s[0], i]));
// colour of a sign cell's background (k = 1) or lettering (k = 2) as painted in the atlas (with its sun fade), so fascias can be painted to match
function signCol(i, k = 1) { const h = parseInt(SIGNS[i][k].slice(1), 16), f = [214, 200, 170]; const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v, j) => Math.round(v * 0.78 + f[j] * 0.22)); return hex((c[0] << 16) | (c[1] << 8) | c[2]); }
function sign(g, i, u, y, w, z, o = {}) { const [a, b, c, d] = signUV(i), h = w / 4; g.quad('sign', [u, y, z], [u + w, y, z], [u + w, y + h, z], [u, y + h, z], { uv: [[a, b], [c, b], [c, d], [a, d]], double: o.double }); }
// put fn's facade space on a wall: the wall plane is z = 0 facing out, u runs along +x from the wall's left end (seen from outside)
const face = (g, x, y, z, ry, fn) => { g.push(M.mul(M.translate(x, y, z), M.rotY(ry))); fn(); g.pop(); };
const SIDE = { front: (W, D) => [-W / 2, D / 2, 0], back: (W, D) => [W / 2, -D / 2, PI], right: (W, D) => [W / 2, D / 2, PI / 2], left: (W, D) => [-W / 2, -D / 2, -PI / 2] };
const on = (g, side, W, D, fn) => { const [x, z, a] = SIDE[side](W, D); face(g, x, 0, z, a, fn); };
const fv = (g, x0, y0, x1, y1, z, c, d = 0.06) => g.box('frame', x0, y0, z, x1, y1, z + d, { only: 'ZxX', color: c });      // upright frame bar
const fh = (g, x0, y0, x1, y1, z, c, d = 0.06) => g.box('frame', x0, y0, z, x1, y1, z + d, { only: 'ZyY', color: c });      // level frame bar
function seams(g, u0, u1, y0, y1, du, dy) {      // joints of composite cladding
  const n = Math.max(1, Math.round((u1 - u0) / du)), m = Math.max(1, Math.round((y1 - y0) / dy));
  for (let i = 1; i < n; i++) { const u = u0 + (u1 - u0) * i / n; g.box('frame', u - 0.007, y0, 0, u + 0.007, y1, 0.008, { only: 'Z', color: SEAM }); }
  for (let j = 1; j < m; j++) { const y = y0 + (y1 - y0) * j / m; g.box('frame', u0, y - 0.007, 0, u1, y + 0.007, 0.008, { only: 'Z', color: SEAM }); }
}

// ---------------------------------------------------------------- what each kind of shop shows
const TH = {
  groc: { signs: ['OZIQ-OVQAT', 'NON', 'GO\'SHT', 'MEVA-SABZAVOT', 'OZIQ-OVQAT', '24 SOAT', 'SUPERMARKET'], big: ['SUPERMARKET', 'OZIQ-OVQAT'], goods: ['shelves'], clutter: ['fridge', 'crates', 'freezer', 'fridge', 'crates'], awn: 0.45 },
  ret: { signs: ['KIYIM', 'POYABZAL', 'TELEFON', 'GULLAR', 'KITOBLAR', 'XO\'JALIK MOLLARI', 'TIKUVCHILIK', 'SARTAROSH', 'SPORT'], big: ['KIYIM', 'XO\'JALIK MOLLARI', 'POYABZAL'], goods: ['display', 'display', 'shelves'], clutter: ['aboard', 'banner', 'none'], awn: 0.2 },
  food: { signs: ['KAFE', 'OSHXONA', 'LAG\'MON', 'SHASHLIK', 'SOMSA', 'MUZQAYMOQ', 'CHOYXONA'], big: ['KAFE', 'OSHXONA'], goods: ['cafe'], clutter: ['table', 'table', 'aboard', 'freezer'], awn: 0.6 },
  hard: { signs: ['QURILISH MOLLARI', 'AVTO QISMLAR', 'XO\'JALIK MOLLARI', 'USTAXONA', 'SHINA', 'QURILISH MOLLARI'], big: ['QURILISH MOLLARI', 'AVTO QISMLAR'], goods: ['racks'], clutter: ['pallet', 'tyres', 'pipes', 'pallet'], awn: 0.1 },
  gun: { signs: ['SPORT'], big: ['SPORT'], goods: ['blind'], clutter: ['none', 'aboard'], awn: 0.1, bars: true, fascia: [0x2f3b2a, 0x3a3d32, 0x2b2d30, 0x4a4a32].map(hex) },
};

// ---------------------------------------------------------------- street clutter (drawn in facade space, standing at height y in front of the wall)
function tyreStack(g, R, x, y, z, n) {
  for (let i = 0; i < n; i++) { const ox = R.range(-0.03, 0.03), oz = R.range(-0.03, 0.03); g.cyl('rubber', x + ox, z + oz, y + i * 0.21, y + i * 0.21 + 0.2, 0.31, 0.31, { seg: 8 });
    if (i === n - 1) { g.lathe('rubber', x + ox, z + oz, [[0.18, y + n * 0.21 - 0.01], [0.31, y + n * 0.21 - 0.01]], { seg: 8 }); g.cyl('metal_dark', x + ox, z + oz, y, y + n * 0.21 - 0.03, 0.18, 0.18, { seg: 8, caps: 't' }); } }
}
function clutter(g, R, kind, x, y, z) {
  if (kind === 'fridge') {            // drinks fridge: coloured body, glass door with rows of bottles
    const c = R.pick([0xb3261e, 0x1f4f8f, 0xe9e6da, 0x1c7a3f].map(hex)); g.box('plastic', x - 0.34, y, z - 0.3, x + 0.34, y + 1.95, z + 0.3, { skip: 'y', color: c });
    g.box('glass', x - 0.28, y + 0.22, z + 0.3, x + 0.28, y + 1.62, z + 0.305, { only: 'Z' });
    for (let i = 0; i < 4; i++) { g.box('retail_gloss', x - 0.27, y + 0.3 + i * 0.33, z + 0.305, x + 0.27, y + 0.5 + i * 0.33, z + 0.31, { only: 'Z', color: mul(R.pick(GOODS), 0.7) }); }
    g.box('retail_gloss', x - 0.3, y + 1.66, z + 0.3, x + 0.3, y + 1.9, z + 0.31, { only: 'Z', color: grey(0.9) });
  } else if (kind === 'freezer') {    // ice-cream chest
    g.box('plastic', x - 0.6, y, z - 0.32, x + 0.6, y + 0.82, z + 0.32, { skip: 'y', color: grey(0.9) }); g.box('glass', x - 0.55, y + 0.825, z - 0.27, x + 0.55, y + 0.83, z + 0.27, { only: 'Y' });
    g.box('retail_gloss', x - 0.6, y + 0.3, z + 0.32, x + 0.6, y + 0.66, z + 0.325, { only: 'Z', color: R.pick([0xe86aa0, 0x2f7fd0, 0xf2c230].map(hex)) });
  } else if (kind === 'crates') {     // produce in plastic crates on a low stand
    const n = R.int(2, 3); for (let i = 0; i < n; i++) { const cx = x - 0.5 * (n - 1) * 0.62 + i * 0.62; const cc = R.pick([0x2f5f93, 0x3fa34d, 0xb3261e, 0x30343a].map(hex));
      g.box('plastic', cx - 0.29, y + 0.3, z - 0.2, cx + 0.29, y + 0.62, z + 0.2, { skip: 'yY', color: cc }); g.box('retail_gloss', cx - 0.27, y + 0.6, z - 0.18, cx + 0.27, y + 0.66, z + 0.18, { skip: 'y', color: mul(R.pick([0xd83a2e, 0xf2c230, 0x3fa34d, 0xf08a24, 0x7ab648].map(hex)), 0.85) });
      g.box('planks', cx - 0.29, y, z - 0.2, cx + 0.29, y + 0.3, z + 0.2, { skip: 'yY' }); }
  } else if (kind === 'aboard') {     // folding pavement board
    const c = R.pick(FASCIA), s = R.pick(TH.ret.signs.concat(['OCHIQ', 'KAFE', 'SOMSA'])); const sy = y + 0.62;
    g.quad('plastic', [x - 0.3, y, z + 0.28], [x + 0.3, y, z + 0.28], [x + 0.3, y + 1.0, z + 0.02], [x - 0.3, y + 1.0, z + 0.02], { color: c }); g.quad('plastic', [x + 0.3, y, z - 0.28], [x - 0.3, y, z - 0.28], [x - 0.3, y + 1.0, z - 0.02], [x + 0.3, y + 1.0, z - 0.02], { color: c });
    const zz = (yy) => z + 0.285 - (yy - y) * 0.26; const [a, b, cc, d] = signUV(SI[s] ?? 0); g.quad('sign', [x - 0.26, sy, zz(sy)], [x + 0.26, sy, zz(sy)], [x + 0.26, sy + 0.13, zz(sy + 0.13)], [x - 0.26, sy + 0.13, zz(sy + 0.13)], { uv: [[a, b], [cc, b], [cc, d], [a, d]] });
    g.quad('retail_gloss', [x - 0.24, y + 0.15, zz(y + 0.15)], [x + 0.24, y + 0.15, zz(y + 0.15)], [x + 0.24, y + 0.55, zz(y + 0.55)], [x - 0.24, y + 0.55, zz(y + 0.55)], { color: grey(0.85) });
  } else if (kind === 'banner') {     // feather banner on a pole
    const c = R.pick(AWN); g.cyl('steel', x, z, y, y + 3.4, 0.018, 0.012, { seg: 4 }); g.box('concrete', x - 0.2, y, z - 0.2, x + 0.2, y + 0.07, z + 0.2, { skip: 'y' });
    g.quad('cloth', [x + 0.02, y + 0.6, z], [x + 0.62, y + 0.75, z], [x + 0.56, y + 3.1, z], [x + 0.02, y + 3.4, z], { color: c }); g.quad('cloth', [x + 0.02, y + 2.3, z + 0.004], [x + 0.58, y + 2.3, z + 0.004], [x + 0.57, y + 2.75, z + 0.004], [x + 0.02, y + 2.75, z + 0.004], { color: grey(0.9) });
  } else if (kind === 'table') {      // plastic table, two chairs, sun umbrella
    const c = R.pick([0xe9e6da, 0xb3261e, 0x3fa34d, 0x2f5f93].map(hex)), uc = R.pick(AWN);
    g.cyl('plastic', x, z, y + 0.7, y + 0.73, 0.42, 0.42, { seg: 8, caps: 'tb', color: c }); g.cyl('plastic', x, z, y, y + 0.7, 0.05, 0.03, { seg: 4, color: c });
    for (const s of [-1, 1]) { const cx = x + s * 0.72; g.box('plastic', cx - 0.21, y + 0.4, z - 0.2, cx + 0.21, y + 0.44, z + 0.2, { color: c }); g.box('plastic', cx + s * 0.17, y + 0.44, z - 0.2, cx + s * 0.21, y + 0.84, z + 0.2, { skip: 'y', color: c });
      for (const dz of [-0.17, 0.17]) g.box('plastic', cx - 0.19, y, z + dz - 0.02, cx + 0.19, y + 0.4, z + dz + 0.02, { only: 'xX', color: c }); }
    g.cyl('steel', x, z, y + 0.73, y + 2.3, 0.02, 0.02, { seg: 4 }); g.cyl('cloth', x, z, y + 2.05, y + 2.45, 1.15, 0.03, { seg: 8, color: uc });
  } else if (kind === 'pallet') {     // cement bags on a pallet
    g.box('planks', x - 0.6, y, z - 0.4, x + 0.6, y + 0.14, z + 0.4, { skip: 'y' }); const n = R.int(2, 4);
    for (let i = 0; i < n; i++) g.box('plaster_worn', x - 0.56 + (i % 2) * 0.04, y + 0.14 + i * 0.16, z - 0.37, x + 0.54 + (i % 2) * 0.04, y + 0.29 + i * 0.16, z + 0.37, { skip: 'y', color: R.pick([grey(1.3), hex(0xcbb894).map((v) => v * 1.5)]) });
  } else if (kind === 'tyres') { tyreStack(g, R, x - 0.2, y, z, R.int(3, 5)); if (R.chance(0.6)) tyreStack(g, R, x + 0.5, y, z + 0.05, R.int(2, 3)); }
  else if (kind === 'pipes') {        // rack of plastic pipes and timber leaning on the wall
    for (let i = 0; i < 5; i++) { const px = x - 0.4 + i * 0.2; g.bar(i % 2 ? 'plastic' : 'planks', [px, y, z + 0.25], [px + R.range(-0.05, 0.05), y + R.range(2.2, 3.0), z - 0.22], 0.04, 0.04, { seg: 4, color: i % 2 ? R.pick([0xcfcfcb, 0xc9541e, 0x6f7478].map(hex)) : grey(1.4) }); }
  }
}

// ---------------------------------------------------------------- shop unit pieces
// Things seen through the glass of a pane a..b x y0..y1, painted just in front of the (opaque) glass at z.
function goods(g, R, a, b, y0, y1, z, U) {
  const w = b - a, h = y1 - y0; if (w < 0.55 || h < 1.0) return; const k = U.lit ? 0.08 : 0.5;
  const q = (x0, yy0, x1, yy1, c, dz = 0.004) => g.box('retail_gloss', x0, yy0, z, x1, yy1, z + dz, { only: 'Z', color: mul(c, k) });
  if (U.goods === 'shelves' || U.goods === 'racks') {
    const pal = U.goods === 'racks' ? TOOLS : GOODS, n = Math.max(2, Math.min(5, Math.floor(h / 0.38))), dy = (h - 0.15) / n;
    for (let i = 0; i < n; i++) { const ys = y0 + 0.08 + i * dy; q(a, ys - 0.03, b, ys, grey(0.7)); let u = a + 0.03; while (u < b - 0.16) { const pw = Math.min(R.range(0.14, 0.42), b - 0.03 - u); q(u, ys, u + pw, ys + R.range(0.5, 0.8) * (dy - 0.06), R.pick(pal), 0.006); u += pw + R.range(0.015, 0.07); } }
  } else if (U.goods === 'display') {       // mannequins in front of a pale back panel
    q(a, y0, b, y0 + h * 0.94, hex(0xb9b09e)); const n = Math.max(1, Math.round(w / 1.0));
    for (let i = 0; i < n; i++) { const x = a + w * (i + 0.5) / n, c = R.pick(GOODS), c2 = R.pick([0x23262a, 0x3a4a6a, 0x6a5a48, 0xe6e2d6].map(hex));
      q(x - 0.2, y0 + 0.8, x + 0.2, y0 + 1.42, c, 0.007); q(x - 0.15, y0 + 0.1, x + 0.15, y0 + 0.8, c2, 0.007); q(x - 0.07, y0 + 1.45, x + 0.07, y0 + 1.65, hex(0xd9c2a6), 0.007); }
  } else if (U.goods === 'cafe') {          // half curtain on a rail, pelmet, pendant lamps
    const c = U.cloth; q(a, y0, b, y0 + 0.8, c); q(a, y0 + 0.8, b, y0 + 0.835, hex(0xb08a3a), 0.006); q(a, y1 - 0.3, b, y1, mul(c, 0.75));
    const n = Math.max(1, Math.round(w / 1.2)); for (let i = 0; i < n; i++) { const x = a + w * (i + 0.5) / n; g.box('lamp_lens', x - 0.1, y1 - 0.66, z, x + 0.1, y1 - 0.5, z + 0.006, { only: 'Z' }); q(x - 0.008, y1 - 0.5, x + 0.008, y1 - 0.3, grey(0.1), 0.006); }
  } else if (U.goods === 'blind') {         // lowered slat blinds
    const n = Math.floor((h - 0.1) / 0.22); for (let i = 0; i < n; i++) q(a, y0 + 0.06 + i * 0.22, b, y0 + 0.06 + i * 0.22 + 0.17, hex(0xb9b4a2));
  }
}
function poster(g, R, x, y, w, h, z) {
  const c = R.pick(GOODS), c2 = R.pick(GOODS); g.box('retail_gloss', x, y, z, x + w, y + h, z + 0.008, { only: 'Z', color: mul(c, 0.8) });
  g.box('retail_gloss', x + w * 0.1, y + h * 0.62, z, x + w * 0.9, y + h * 0.88, z + 0.011, { only: 'Z', color: grey(0.85) }); g.box('retail_gloss', x + w * 0.22, y + h * 0.1, z, x + w * 0.78, y + h * 0.52, z + 0.011, { only: 'Z', color: mul(c2, 0.8) });
}
const REV = 0.32;
// Glazed shopfront filling the opening U.a..U.b x U.fl..U.yh at glass plane z: frames, door leaf, goods, posters, roller shutter.
function shopfront(g, lod, U, z) {
  const { a, b, fl: y0, yh: y1 } = U, gm = U.lit ? 'glass_lit' : 'glass', gt = grey(U.gt), sc = U.shutCol, zs = lod ? z + 0.004 : z + 0.09;
  if (U.shut >= 1) {
    g.box('metal_shutter', a, y0, zs - 0.02, b, y1, zs, { only: 'Z', color: sc }); if (lod) return;
    g.box('metal_paint', a, y1 - 0.26, z, b, y1, zs + 0.14, { only: 'Zy', color: mul(sc, 0.5) }); fv(g, a, y0, a + 0.07, y1 - 0.26, z, mul(sc, 0.45), 0.12); fv(g, b - 0.07, y0, b, y1 - 0.26, z, mul(sc, 0.45), 0.12);
    g.box('metal_paint', a + 0.07, y0, zs, b - 0.07, y0 + 0.1, zs + 0.03, { only: 'ZY', color: mul(sc, 0.5) }); g.box('steel', (a + b) / 2 - 0.05, y0 + 0.1, zs, (a + b) / 2 + 0.05, y0 + 0.2, zs + 0.04, { skip: 'z' });
    return;
  }
  if (U.shut) g.box('metal_shutter', a, y1 - U.shut * (y1 - y0), zs - 0.02, b, y1, zs, { only: 'Z', color: sc });
  if (lod) { g.box(gm, a, y0, z - 0.02, b, y1, z, { only: 'Z', color: gt, fit: true }); return; }
  const R = RNG(U.seed), fc = U.frame, t = 0.065, r = U.riser, [dc, dw] = U.door || [a - 9, 0], dl = dc - dw / 2, dr = dc + dw / 2, yd = Math.min(y0 + 2.15, y1), tr = y1 - yd > 0.35;
  if (U.shut) { g.box('metal_paint', a, y1 - 0.26, z, b, y1, zs + 0.14, { only: 'Zy', color: mul(sc, 0.5) }); g.box('metal_paint', a, y1 - U.shut * (y1 - y0), zs, b, y1 - U.shut * (y1 - y0) + 0.09, zs + 0.03, { only: 'Zy', color: mul(sc, 0.5) }); }
  const pane = (x0, x1) => {
    if (x1 - x0 < 0.2) return;
    if (r) { g.box(U.riserMat, x0, y0, z, x1, y0 + r, z + 0.05, { only: 'ZY', color: U.riserCol }); fh(g, x0, y0 + r, x1, y0 + r + t, z, fc, 0.075); }
    g.box(gm, x0, y0 + r, z - 0.02, x1, y1, z, { only: 'Z', color: gt, fit: true });
    goods(g, R, x0 + 0.08, x1 - 0.08, y0 + r + t + 0.03, (tr ? yd : y1) - 0.08, z, U);
    const n = Math.max(1, Math.round((x1 - x0) / U.pane)); for (let i = 1; i < n; i++) { const x = x0 + (x1 - x0) * i / n; fv(g, x - t / 2, y0 + r, x + t / 2, y1, z, fc); }
    if (U.posters && x1 - x0 > 1.1) for (let i = 0; i < n; i++) if (R.chance(U.posters)) { const pw = Math.min(0.62, (x1 - x0) / n - 0.3), px = x0 + (x1 - x0) * (i + R.pick([0.3, 0.5, 0.7])) / n - pw / 2; poster(g, R, px, y0 + r + R.range(0.5, 0.9), pw, Math.min(0.88, yd - y0 - r - 1.0), z); }
    if (U.bars) grille(g, R, x0 + 0.05, x1 - 0.05, y0 + r + 0.08, y1 - 0.08, z + 0.1, 'bars');
  };
  if (U.door) {
    pane(a + t, dl - t); pane(dr + t, b - t); const zd = z - 0.07, lf = (x0, yy0, x1, yy1) => g.box('frame', x0, yy0, zd, x1, yy1, zd + 0.045, { skip: 'z', color: fc });
    g.box(U.solidDoor ? 'metal_paint' : gm, dl, y0, zd - 0.02, dr, yd, zd, { only: 'Z', color: U.solidDoor ? U.solidDoor : mul(gt, 0.85), fit: true }); if (tr) g.box(gm, dl, yd, z - 0.02, dr, y1, z, { only: 'Z', color: gt, fit: true });
    g.box('frame', dl - t, y0, zd, dl, yd, z + 0.06, { only: 'ZxX', color: fc }); g.box('frame', dr, y0, zd, dr + t, yd, z + 0.06, { only: 'ZxX', color: fc });
    const nl = dw > 1.3 ? 2 : 1; for (let i = 0; i < nl; i++) { const l0 = dl + dw * i / nl, l1 = dl + dw * (i + 1) / nl, hx = nl === 2 ? (i ? l0 + 0.1 : l1 - 0.13) : l1 - 0.14;
      lf(l0, y0, l0 + 0.07, yd); lf(l1 - 0.07, y0, l1, yd); lf(l0 + 0.07, yd - 0.07, l1 - 0.07, yd); lf(l0 + 0.07, y0, l1 - 0.07, y0 + (U.solidDoor ? 0.07 : 0.24));
      g.box('steel', hx, y0 + 0.92, zd + 0.045, hx + 0.03, y0 + 1.4, zd + 0.1, { skip: 'z' }); }
    if (!U.solidDoor) sign(g, SI[U.shut ? 'YOPIQ' : 'OCHIQ'], dc - (nl === 2 ? dw / 4 : 0) - 0.2, y0 + 1.5, 0.4, zd + 0.004);
    g.box('steel', dl, y0, zd, dr, y0 + 0.02, z + 0.08, { only: 'YZ' });
  } else pane(a + t, b - t);
  fv(g, a, y0, a + t, y1, z, fc, 0.075); fv(g, b - t, y0, b, y1, z, fc, 0.075); fh(g, a + t, y1 - t, b - t, y1, z, fc, 0.075); if (tr) fh(g, a + t, yd - t / 2, b - t, yd + t / 2, z, fc, 0.07);
}
// Sign band over a shop: box projecting p from the wall with a sign from the atlas and small downlights under it.
function fascia(g, lod, u0, u1, y0, y1, o) {
  const p = o.p ?? 0.18, h = y1 - y0, col = o.col; g.box('plastic', u0, y0, 0, u1, y1, p, { skip: lod ? 'zy' : 'z', color: col }); if (o.back) g.box('plastic', u0, o.back, -0.04, u1, y1, 0, { only: 'zY', color: mul(col, 0.5) });
  if (o.sign != null) {
    const sw = Math.min((h - (o.m ?? 0.18)) * 4, u1 - u0 - 0.3), su = o.left ? u0 + 0.25 : (u0 + u1) / 2 - sw / 2, sy = (y0 + y1) / 2 - sw / 8;
    if (!lod) g.box('plastic', su - 0.04, sy - 0.04, p, su + sw + 0.04, sy + sw / 4 + 0.04, p + 0.045, { skip: 'z', color: mul(col, 0.55) });
    sign(g, o.sign, su, sy, sw, p + (lod ? 0.012 : 0.05));
  }
  if (lod) return;
  g.box('frame', u0 - 0.015, y1, 0, u1 + 0.015, y1 + 0.035, p + 0.025, { skip: 'z', color: mul(col, 0.5) }); g.box('frame', u0, y0, p, u1, y0 + 0.05, p + 0.012, { only: 'Z', color: o.trim || grey(0.8) });
  for (let u = u0 + 0.7; u < u1 - 0.4; u += 1.5) g.box('lamp_lens', u - 0.1, y0 - 0.012, p * 0.25, u + 0.1, y0, p * 0.25 + 0.1, { skip: 'Y' });
}
function awning(g, u0, u1, y, o) {
  const d = o.d ?? 1.15, drop = o.drop ?? 0.5, n = Math.max(2, Math.round((u1 - u0) / 0.42)), c2 = o.col2 || hex(0xe6e0d0);
  for (let i = 0; i < n; i++) { const a = u0 + (u1 - u0) * i / n, b = u0 + (u1 - u0) * (i + 1) / n, c = i % 2 ? c2 : o.col;
    g.quad('cloth', [a, y - drop, d], [b, y - drop, d], [b, y, 0.04], [a, y, 0.04], { color: c }); g.quad('cloth', [a, y - drop - 0.2, d], [b, y - drop - 0.2, d], [b, y - drop, d], [a, y - drop, d], { color: c }); }
  for (const u of [u0, u1]) { g.tri('cloth', [u, y - drop, d], [u, y, 0.04], [u, y - drop, 0.04], { color: o.col }); g.bar('metal_paint', [u, y - drop, d], [u, y - drop - 0.3, 0.02], 0.014, 0.014, { seg: 4, color: grey(0.2) }); }
  g.bar('metal_paint', [u0, y - drop, d], [u1, y - drop, d], 0.016, 0.016, { seg: 4, color: grey(0.2) });
}
// Steps from the pavement to a door: centre u, width w, rise h; the top landing is `land` deep.
function steps(g, u, w, h, o = {}) {
  const n = Math.max(1, Math.round(h / 0.16)), land = o.land ?? 0.9, mat = o.mat || 'tiles_floor', col = o.col || TILE_GREY; let z0 = 0;
  for (let i = 0; i < n; i++) { const z1 = land + i * 0.3, ww = w / 2 + (o.flare ? i * 0.3 : 0); g.box(mat, u - ww, 0, z0, u + ww, h - i * h / n, z1, { skip: 'yz', color: col }); z0 = z1; }
  if (o.rail) for (const s of [-1, 1]) { const x = u + s * (w / 2 - 0.05), ze = land + (n - 1) * 0.3; g.bar('steel', [x, h + 0.9, 0.08], [x, h + 0.9, land - 0.1], 0.02, 0.02, { seg: 4 }); g.bar('steel', [x, h + 0.9, land - 0.1], [x, 0.9 + h / n, ze - 0.1], 0.02, 0.02, { seg: 4 });
    g.bar('steel', [x, h, land - 0.1], [x, h + 0.9, land - 0.1], 0.016, 0.016, { seg: 4 }); g.bar('steel', [x, h / n, ze - 0.1], [x, 0.9 + h / n, ze - 0.1], 0.016, 0.016, { seg: 4 }); }
}
// Raised walkway along a whole front (u0..u1), h high and d deep, with steps down to the pavement along its length.
function podium(g, u0, u1, h, d, o = {}) {
  const n = Math.max(1, Math.round(h / 0.16)), mat = o.mat || 'tiles_floor', col = o.col || TILE_GREY; let z0 = 0;
  for (let i = 0; i < n; i++) { const z1 = d + i * 0.3; g.box(mat, u0, 0, z0, u1, h - i * h / n, z1, { skip: o.ends ? 'yz' : 'yzxX', color: col }); z0 = z1; }
}

// One shop unit on its wall: glazing in the reveal, fascia, awning / canopy, blade sign, clutter. The wall and its opening are drawn by the caller.
function unit(g, lod, U) {
  shopfront(g, lod, U, lod ? 0.005 : -(U.rev ?? REV) + 0.05);
  const fa = U.u0 + 0.03, fb = U.u1 - 0.03, y0 = U.yh + 0.06;
  fascia(g, lod, fa, fb, y0, U.yf + U.fup, { col: U.fcol, sign: U.sign, p: U.fp, left: U.left, back: U.fup ? U.yf : 0 });
  if (U.style === 'canopy') { g.box('plastic', fa, y0, 0, fb, y0 + 0.16, 1.15, { skip: 'z', color: mul(U.fcol, 0.8) });
    if (!lod) { g.box('frame', fa, y0 + 0.16, 1.1, fb, y0 + 0.2, 1.17, { skip: 'zy', color: grey(0.75) }); for (const u of [fa + 0.3, fb - 0.3]) g.bar('steel', [u, U.yf - 0.1, U.fp], [u, y0 + 0.16, 1.05], 0.012, 0.012, { seg: 4 }); for (let u = fa + 0.9; u < fb - 0.5; u += 1.8) g.box('lamp_lens', u - 0.12, y0 - 0.01, 0.5, u + 0.12, y0, 0.74, { only: 'y' }); } }
  if (U.style === 'portal') for (const [p0, p1] of [[U.u0 + 0.03, U.a], [U.b, U.u1 - 0.03]]) g.box('plastic', p0, 0, 0, p1, y0, 0.1, { skip: lod ? 'zyY' : 'zy', color: U.fcol });
  if (lod) return;
  const R = RNG(U.seed + 5);
  if (U.awn) awning(g, U.a - 0.1, U.b + 0.1, y0 - 0.02, { col: U.awn });
  if (U.blade != null) {                 // projecting sign on a bracket
    const u = U.u0 + 0.14, y = U.yh - 0.45, [a, b, c, d] = signUV(U.blade); g.box('plastic', u - 0.03, y - 0.03, 0.12, u + 0.03, y + 0.28, 1.2, { color: mul(U.fcol, 0.6) }); g.bar('steel', [u, y + 0.2, 0], [u, y + 0.2, 0.12], 0.015, 0.015, { seg: 4 });
    g.quad('sign', [u + 0.032, y, 1.18], [u + 0.032, y, 0.14], [u + 0.032, y + 0.26, 0.14], [u + 0.032, y + 0.26, 1.18], { uv: [[a, b], [c, b], [c, d], [a, d]] }); g.quad('sign', [u - 0.032, y, 0.14], [u - 0.032, y, 1.18], [u - 0.032, y + 0.26, 1.18], [u - 0.032, y + 0.26, 0.14], { uv: [[a, b], [c, b], [c, d], [a, d]] });
  }
  for (const [kind, cu, cz] of U.clutter) clutter(g, R, kind, cu, U.cy, cz);
  if (U.roundel) { const u = U.u1 - 0.75, y = U.yh - 0.75; g.box('plastic', u - 0.4, y - 0.4, 0, u + 0.4, y + 0.4, 0.03, { skip: 'z', color: hex(0xd9c9a0) }); for (const [r, c, dz] of [[0.34, 0.03, 0], [0.31, 0.7, 0.004], [0.2, 0.03, 0.008], [0.06, 0.7, 0.012]]) { g.push(M.mul(M.translate(u, y, 0.032 + dz), M.rotX(PI / 2))); g.cyl('plastic', 0, 0, 0, 0.003, r, r, { seg: 10, caps: 't', color: c > 0.5 ? hex(0xd9c9a0) : grey(0.03) }); g.pop(); } }
}

// Splits a front of width W into shop units for theme th.
function planFront(seed, W, th, o = {}) {
  const R = RNG(seed), T = TH[th], n = o.n ?? Math.max(1, Math.round(W / (o.unit ?? 6))), pil = o.pil ?? 0.26, units = [];
  const fl = o.fl ?? 0.3, yh = fl + (o.hg ?? 2.75), yf = o.yf ?? yh + 1.1;
  for (let i = 0; i < n; i++) {
    const u0 = W * i / n, u1 = W * (i + 1) / n, a = u0 + pil, b = u1 - pil, w = b - a, word = o.signs ? o.signs[i % o.signs.length] : (w > 7 ? R.pick(T.big) : R.pick(T.signs)), si = SI[word];
    const fcol = R.chance(o.own ?? 0.6) ? signCol(si) : R.pick(T.fascia || FASCIA);
    const dw = o.dw ?? (w > 4.4 && R.chance(0.45) ? 1.7 : 0.95), dp = o.dp ? o.dp[i % o.dp.length] : R.pick(w > 3 ? [0, 0.5, 0.5, 1] : [0, 1]), du = a + 0.1 + dw / 2 + dp * (w - dw - 0.2);
    const rs = R(), shut = o.shut != null ? (Array.isArray(o.shut) ? o.shut[i % o.shut.length] : o.shut) : rs < 0.15 ? 1 : rs < 0.32 ? R.pick([0.22, 0.4]) : 0;
    const gk = R.pick(T.goods), U = {
      seed: (seed * 31 + i * 7 + 1) >>> 0, u0, u1, a, b, fl, yh, yf, sign: si, fcol, fp: o.fp ?? 0.18, door: [du, dw], frame: R.pick(FRAMES), riser: R.pick(o.risers || [0, 0.42, 0.42, 0.6]), riserMat: R.pick(['plaster', 'tiles_floor', 'retail_panel']), riserCol: R.pick([grey(0.5), grey(0.9), hex(0x6b3a30).map((v) => v * 2)]),
      goods: gk, cloth: R.pick([0xe6dcc4, 0xe6dcc4, 0xd8cdb4, 0x9a4a3a, 0x4a6b5a, 0xc9a85a].map(hex)), lit: R.chance(o.lit ?? 0.25), gt: R.range(0.9, 1.7), pane: R.pick([1.2, 1.5, 1.9]), posters: th === 'groc' ? R.pick([0, 0.4, 0.7]) : th === 'gun' ? 0 : R.pick([0, 0, 0.3]),
      shut, shutCol: R.pick(SHUT), awn: R.chance(o.awn ?? T.awn) ? R.pick(AWN) : null, style: R.pick(o.styles || ['band', 'band', 'canopy', 'portal']), blade: R.chance(o.blade ?? 0.3) ? SI[R.pick(T.signs.concat(['24 SOAT', 'OCHIQ']))] : null,
      bars: !!T.bars, roundel: th === 'gun', left: R.chance(0.2), clutter: [], cy: o.cy ?? fl, fup: o.fup ? R.pick(o.fup) : 0,
    };
    if (th === 'gun') { U.solidDoor = R.pick([0x4a4f54, 0x2f4a3a, 0x5a3a28, 0x3a3d42].map(hex)); U.riser = 0.9; U.riserMat = 'plaster'; U.lit = false; }
    if (U.style === 'canopy') U.awn = null;
    // clutter stands beside the door, against the glass
    const spots = []; if (du - dw / 2 - a > 1.3) spots.push((a + du - dw / 2) / 2); if (b - du - dw / 2 > 1.3) spots.push((du + dw / 2 + b) / 2);
    for (const cu of spots) { const k = R.pick(T.clutter); if (k !== 'none' && R.chance(o.clutter ?? 0.75)) U.clutter.push([k, cu + R.range(-0.2, 0.2), k === 'table' || k === 'banner' ? (o.cz ?? 0.5) + 0.35 : (o.cz ?? 0.5)]); }
    units.push(U);
  }
  return units;
}
const unitDoors = (units, W, D) => units.filter((U) => U.door).map((U) => [+(-W / 2 + U.door[0]).toFixed(2), +(D / 2).toFixed(2), 0, U.door[1]]);

// ---------------------------------------------------------------- walls of a free-standing box
// Front wall: plinth below the shop floor, wall with one opening per unit, the units themselves.
function frontWall(g, lod, mat, W, top, units, o = {}) {
  const fl = units[0].fl, col = o.col;
  if (fl > 0.02) g.box('plaster_worn', 0, 0, -0.01, W, fl, 0, { only: 'Z', color: PLINTH });
  wall(g, mat, 0, W, fl, top, units.map((U) => [U.a, U.b, U.fl, U.yh]), { flat: lod > 0, rev: REV, color: col });
  for (const U of units) unit(g, lod, U);
}
// Back wall with a steel service door, small barred windows, pipes, a lamp. Returns nothing; the door position comes from backDoorU.
const backDoorU = (seed, W) => { const R = RNG(seed + 17), n = Math.max(1, Math.round(W / 3)); return (R.int(0, n - 1) + 0.5) * W / n; };
function backWall(g, lod, mat, W, top, o) {
  const R = RNG(o.seed + 17), n = Math.max(1, Math.round(W / 3)), slot = R.int(0, n - 1), du = (slot + 0.5) * W / n, fl = o.fl ?? 0.15, ops = [], wins = [], col = o.col;
  if (o.door !== false) ops.push([du - 0.5, du + 0.5, fl, fl + 2.05]);
  for (let i = 0; i < n; i++) if ((i !== slot || o.door === false) && R.chance(0.55)) { const u = (i + 0.5) * W / n, y = fl + R.pick([1.5, 1.9]); wins.push([u - 0.6, u + 0.6, y, y + 0.7]); }
  wall(g, mat, 0, W, 0, top, ops.concat(wins), { flat: lod > 0, rev: 0.2, color: col });
  for (const [a, b, c, d] of wins) { windowUnit(g, R, a, b, c, d, lod ? 0.005 : -0.15, { lod, plain: true, sill: !lod, glass: R.chance(0.15) ? 'glass_lit' : 'glass', grille: !lod && 'bars' }); }
  if (o.door !== false) { const dc = R.pick(DOORS); g.box('metal_paint', du - 0.5, fl, lod ? 0.003 : -0.17, du + 0.5, fl + 2.05, lod ? 0.005 : -0.15, { only: 'Z', color: dc });
    if (!lod) { g.box('metal_paint', du - 0.44, fl + 0.12, -0.15, du + 0.44, fl + 1.0, -0.135, { only: 'Z', color: mul(dc, 0.8) }); g.box('metal_paint', du - 0.44, fl + 1.1, -0.15, du + 0.44, fl + 1.95, -0.135, { only: 'Z', color: mul(dc, 0.8) });
      g.box('steel', du + 0.34, fl + 0.95, -0.15, du + 0.38, fl + 1.12, -0.09, { skip: 'z' }); if (fl > 0.05) g.box('concrete', du - 0.75, 0, 0, du + 0.75, fl, 0.7, { skip: 'yz' });
      g.box('metal_dark', du - 0.12, fl + 2.3, 0, du + 0.12, fl + 2.38, 0.22, { skip: 'z' }); g.box('lamp_lens', du - 0.09, fl + 2.285, 0.04, du + 0.09, fl + 2.3, 0.2, { skip: 'Y' }); } }
  if (lod) return;
  g.box('plaster_worn', 0, 0, 0, W, 0.35, 0.02, { only: 'ZY', color: PLINTH });
  for (let i = 0; i < n; i++) if (i !== slot && R.chance(0.45)) acUnit(g, R, (i + 0.5) * W / n - 0.4 + R.range(-0.5, 0.5), R.range(2.6, top - 1.4), 0);
  const px = R.chance(0.5) ? 0.25 : W - 0.25; g.bar('metal_paint', [px, 0.1, 0.07], [px, top - 0.1, 0.07], 0.05, 0.05, { seg: 5, color: grey(0.55) });
  if (o.gas !== false) { const y = fl + 2.55; g.bar('pipe_yellow', [0, y, 0.08], [W, y, 0.08], 0.022, 0.022, { seg: 4 }); g.bar('pipe_yellow', [du + 0.9, y, 0.08], [du + 0.9, fl + 0.9, 0.08], 0.018, 0.018, { seg: 4 }); g.box('metal_paint', du + 0.76, fl + 0.5, 0.02, du + 1.06, fl + 0.92, 0.18, { skip: 'z', color: hex(0xcfc9b8) }); }
}
// Blank side wall: cladding joints, an air conditioner or two, sometimes a painted banner.
function sideWall(g, lod, mat, W, top, o) {
  const R = RNG(o.seed + 29); wall(g, mat, 0, W, 0, top, [], { color: o.col }); if (lod) return;
  g.box('plaster_worn', 0, 0, 0, W, 0.35, 0.02, { only: 'ZY', color: PLINTH });
  if (mat === 'retail_panel') seams(g, 0, W, 0.35, top, 1.5, 1.3);
  if (o.banner != null && W > 4) { const sw = Math.min(4.4, W - 1.6), su = W - 0.6 - sw; g.box('plastic', su - 0.06, top - 1.0 - sw / 4 - 0.06, 0, su + sw + 0.06, top - 1.0 + 0.06, 0.05, { skip: 'z', color: grey(0.12) }); sign(g, o.banner, su, top - 1.0 - sw / 4, sw, 0.056); }
  const n = Math.min(3, Math.floor(W / 3)); for (let i = 0; i < n; i++) if (R.chance(0.6)) acUnit(g, R, 0.6 + i * 1.5 + R.range(0, 0.4), R.range(1.9, Math.max(2, top - 2.4)), 0);
}
// Flat roof inside a parapet: felt, coping, roof-top units. y = roof level, top = parapet top. sides: which parapets to draw.
function flatRoof(g, lod, R, W, D, y, top, mat, o = {}) {
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, t = 0.2, col = o.col, sides = o.sides || 'fblr';
  if (lod) { g.box('concrete_cracked', x0, top - 0.02, z0, x1, top, z1, { only: 'Y', color: FELT }); return; }
  g.box('concrete_cracked', x0, y - 0.02, z0, x1, y, z1, { only: 'Y', color: FELT });
  const cop = (a, b, c, d) => g.box('metal_paint', a, top, b, c, top + 0.04, d, { skip: 'y', color: o.coping || grey(0.5) });
  if (sides.includes('f')) { g.box(mat, x0, y, z1 - t, x1, top, z1, { only: 'z', color: col }); cop(x0 - 0.03, z1 - t - 0.03, x1 + 0.03, z1 + 0.03); }
  if (sides.includes('b')) { g.box(mat, x0, y, z0, x1, top, z0 + t, { only: 'Z', color: col }); cop(x0 - 0.03, z0 - 0.03, x1 + 0.03, z0 + t + 0.03); }
  if (sides.includes('l')) { g.box(mat, x0, y, z0, x0 + t, top, z1, { only: 'X', color: col }); cop(x0 - 0.03, z0, x0 + t + 0.03, z1); }
  if (sides.includes('r')) { g.box(mat, x1 - t, y, z0, x1, top, z1, { only: 'x', color: col }); cop(x1 - t - 0.03, z0, x1 + 0.03, z1); }
  const n = o.units ?? Math.max(1, Math.round(W * D / 70));
  for (let i = 0; i < n; i++) { const x = R.range(x0 + 1, x1 - 1.9), z = R.range(z0 + 0.8, Math.max(z0 + 0.9, z1 - 2.5));
    if (R.chance(0.6)) { g.box('ac_unit', x, y + 0.12, z, x + 0.9, y + 0.8, z + 0.38, { fit: true, color: grey(0.95) }); g.box('metal_dark', x, y, z + 0.04, x + 0.9, y + 0.12, z + 0.34, { only: 'xXZz' }); }
    else { g.cyl('metal_paint', x, z, y, y + 0.7, 0.16, 0.16, { seg: 6, color: grey(0.55) }); g.cyl('metal_paint', x, z, y + 0.7, y + 0.85, 0.3, 0.05, { seg: 6, color: grey(0.45) }); } }
}

// ---------------------------------------------------------------- PREFAB: stand-alone shop box (one to four units on the street front)
// o: W, D, top (parapet top), roof (roof level), th, seed, skin 'panel' | 'plaster' | 'brick', n units, walkway (true = podium along the front)
function planShop(o) {
  const fl = o.fl ?? 0.3, units = planFront(o.seed, o.W, o.th, { n: o.n, fl, hg: o.hg, yf: o.top - 0.04, cz: 0.45, ...o.front });
  return { units, doors: unitDoors(units, o.W, o.D).concat([[+(o.W / 2 - backDoorU(o.seed, o.W)).toFixed(2), -o.D / 2, PI, 1.0]]) };
}
function shopBox(g, lod, o, P) {
  const { W, D, top, roof } = o, R = RNG(o.seed + 3), mat = o.skin === 'panel' ? 'retail_panel' : o.skin === 'brick' ? 'brick_yellow' : 'plaster', col = o.skin === 'panel' ? PANEL : undefined;
  const bmat = o.skin === 'panel' ? 'plaster' : mat, fl = P.units[0].fl;
  on(g, 'front', W, D, () => {
    frontWall(g, lod, mat, W, top, P.units, { col });
    if (lod) return;
    if (o.walkway) podium(g, -0.0, W, fl, 1.25, { ends: true, col: o.tile }); else for (const U of P.units) steps(g, U.door[0], U.door[1] + 0.9, fl, { col: o.tile, rail: fl > 0.4, land: 1.0, flare: true });
  });
  on(g, 'back', W, D, () => backWall(g, lod, bmat, W, top, { seed: o.seed, fl: 0.15 }));
  on(g, 'right', W, D, () => sideWall(g, lod, mat, D, top, { seed: o.seed, col, banner: R.chance(0.5) ? P.units[P.units.length - 1].sign : null }));
  on(g, 'left', W, D, () => sideWall(g, lod, mat, D, top, { seed: o.seed + 1, col, banner: R.chance(0.3) ? P.units[0].sign : null }));
  flatRoof(g, lod, R, W, D, roof, top, bmat, {});
}

const KIND = { groc: 'GROCERY', ret: 'RETAIL', food: 'FOOD', hard: 'HARDWARE', gun: 'GUNSHOP' };
const SKINS = { groc: 'panel', ret: 'panel', food: 'plaster', hard: 'brick', gun: 'plaster' };
const WALL_TINTS = [0xece9e2, 0xcfcfcb, 0xdbc7a6, 0xc2b3a3, 0xd9d4c4, 0xb4b7ba, 0xe6dcc4, 0x9aa3a8].map((h) => hex(h).map((v) => v * 1.6));
const TINT_MATS = ['plaster', 'retail_panel'];
const SHOPS = [   // size name, W, D, parapet top, units, walkway
  ['s8', 8, 6, 3.9, 1, false], ['s12', 12, 9, 4.3, 2, true], ['s20', 20, 14, 4.7, 3, true],
];
const shopVariants = {};
for (const th of Object.keys(TH)) {
  shopVariants[th] = { small: [], big: [] };
  SHOPS.forEach(([sn, W, D, top, n, walkway], k) => {
    for (const v of ['a', 'b']) {
      const name = `shop_${th}_${sn}${v}`, o = { W, D, top, roof: top - 0.45, th, seed: 100 + k * 10 + (v === 'b' ? 5 : 0) + th.length * 3, skin: v === 'b' && th !== 'hard' ? 'plaster' : SKINS[th], n: v === 'b' && n > 1 ? n - 1 : n, walkway, tile: v === 'a' ? TILE_GREY : TILE_RED, hg: top > 4.5 ? 3.0 : 2.75, fl: walkway ? 0.3 : 0.32, front: { fup: [0, 0, 0.35, 0.6] } };
      const P = planShop(o);
      def(name, { kind: 'merge', lods: 2, size: [W, top, D], doors: P.doors }, (g, lod) => shopBox(g, lod, o, P));
      shopVariants[th][sn === 's8' ? 'small' : 'big'].push({ part: name, size: [W, D], levels: 1, fill: [0.6, 1] });
    }
  });
}

// ---------------------------------------------------------------- PREFAB: street kiosk (sandwich-panel box on a concrete pad, serving window under a canopy roof)
// o: W, D, th, seed, big (true: glazed door on the front; false: steel door on the right side)
function planKiosk(o) {
  const R = RNG(o.seed), T = TH[o.th], { W, D } = o, H = o.big ? 2.75 : 2.55, word = R.pick(o.signs || T.signs), si = SI[word];
  const base = planFront(o.seed + 1, W, o.th, { n: 1, fl: 1.0, hg: 1.25, pil: 0.45, shut: o.shut, blade: 0, clutter: 0 })[0];
  const win = { ...base, a: 0.45, b: o.big ? W - 1.75 : W - 0.45, door: null, riser: 0, rev: 0.12, posters: 0, bars: false, roundel: false, pane: 0.9, goods: o.th === 'food' ? 'cafe' : o.th === 'gun' ? 'blind' : base.goods };
  const door = o.big ? { ...base, a: W - 1.45, b: W - 0.4, fl: 0.14, yh: 2.25, door: [W - 0.925, 0.9], riser: 0, rev: 0.12, posters: 0, shut: win.shut >= 1 ? 1 : 0, bars: false, roundel: false, seed: base.seed + 3 } : null;
  const fcol = R.chance(0.7) ? signCol(si) : R.pick(T.fascia || FASCIA);
  return { H, win, door, si, fcol, awn: R.chance(0.5) ? R.pick(AWN) : null, side: R.pick(T.clutter), ac: R.chance(0.7), stripe: R.pick(AWN),
    doors: [o.big ? [+(W / 2 - 0.925).toFixed(2), D / 2, 0, 0.9] : [W / 2, +(D / 2 - 0.9 - 0.2).toFixed(2), PI / 2, 0.8]] };
}
function kiosk(g, lod, o, P) {
  const { W, D } = o, H = P.H, R = RNG(o.seed + 9), mat = 'retail_panel', col = PANEL, flat = lod > 0, z = flat ? 0.005 : -0.07;
  g.box('concrete', -W / 2, 0, -D / 2, W / 2, 0.14, D / 2 + (lod ? 0 : 0.5), { skip: 'y' });
  const b = 0.06;                                  // the box stands a little inside its pad
  face(g, -W / 2, 0, D / 2 - b, 0, () => {
    const ops = [[P.win.a, P.win.b, 1.0, 2.25]]; if (P.door) ops.push([P.door.a, P.door.b, 0.14, 2.25]);
    wall(g, mat, b, W - b, 0.14, H, ops, { flat, rev: 0.12, color: col });
    shopfront(g, lod, P.win, z); if (P.door) shopfront(g, lod, P.door, z);
    // canopy roof edge with the sign standing on it
    g.box('retail_panel', b - 0.12, H, -D + 2 * b - 0.12, W - b + 0.12, H + 0.14, 0.75, { skip: 'y', color: grey(0.3) }); g.box('retail_panel', b - 0.12, H - 0.005, 0, W - b + 0.12, H, 0.75, { only: 'y', color: grey(0.75) });
    g.push(M.translate(0, 0, 0.6)); fascia(g, lod, b, W - b, H + 0.14, H + 0.14 + (o.big ? 0.95 : 0.78), { col: P.fcol, sign: P.si, p: 0.14, back: H + 0.14, m: 0.14 }); g.pop();
    if (lod) return;
    g.box('plaster_worn', b, 0.14, 0, W - b, 0.42, 0.015, { only: 'ZY', color: PLINTH }); g.box('retail_panel', b, 0.9, 0, W - b, 1.0, 0.02, { only: 'ZYy', color: P.stripe });
    g.box('steel', P.win.a - 0.08, 0.97, -0.02, P.win.b + 0.08, 1.01, 0.32, {}); for (const u of [P.win.a + 0.1, P.win.b - 0.1]) g.bar('steel', [u, 0.97, 0.3], [u, 0.7, 0.01], 0.012, 0.012, { seg: 4 });      // counter shelf on brackets
    for (let u = 0.8; u < W - 0.6; u += 1.3) g.box('lamp_lens', u - 0.1, H - 0.02, 0.25, u + 0.1, H - 0.006, 0.45, { only: 'y' });
    if (P.awn && !P.door) awning(g, P.win.a - 0.15, P.win.b + 0.15, 2.5, { col: P.awn, d: 0.9, drop: 0.3 });
    if (o.th === 'food') { const x = P.win.a - 0.02; g.box('retail_gloss', b + 0.04, 1.15, 0, x - 0.08, 2.2, 0.02, { skip: 'z', color: grey(0.08) }); for (let i = 0; i < 4; i++) g.box('retail_gloss', b + 0.08, 1.24 + i * 0.24, 0.02, x - 0.12, 1.4 + i * 0.24, 0.025, { only: 'Z', color: mul(R.pick(GOODS), 0.7) }); }
    if (o.th === 'gun') grille(g, R, P.win.a, P.win.b, 1.0, 2.25, 0.03, 'bars');
  });
  on(g, 'back', W - 2 * b, D - 2 * b, () => { wall(g, mat, 0, W - 2 * b, 0.14, H, [], { color: col }); if (!lod) { seams(g, 0, W - 2 * b, 0.42, H, 1.2, 2.4); g.box('plaster_worn', 0, 0.14, 0, W - 2 * b, 0.42, 0.015, { only: 'ZY', color: PLINTH }); } });
  on(g, 'left', W - 2 * b, D - 2 * b, () => { wall(g, mat, 0, D - 2 * b, 0.14, H, [], { color: col }); if (lod) return; seams(g, 0, D - 2 * b, 0.42, H, 1.2, 2.4); g.box('plaster_worn', 0, 0.14, 0, D - 2 * b, 0.42, 0.015, { only: 'ZY', color: PLINTH }); g.box('retail_panel', 0, 0.9, 0, D - 2 * b, 1.0, 0.02, { only: 'ZYy', color: P.stripe });
    if (P.ac) acUnit(g, R, D * 0.3, 1.75, 0); g.box('metal_paint', D - 2 * b - 0.55, 1.2, 0, D - 2 * b - 0.2, 1.7, 0.14, { skip: 'z', color: grey(0.5) }); g.bar('rubber', [D - 2 * b - 0.37, 1.7, 0.07], [D - 2 * b - 0.37, H + 0.1, 0.07], 0.012, 0.012, { seg: 4 }); });
  on(g, 'right', W - 2 * b, D - 2 * b, () => {
    const L = D - 2 * b, du = 0.9 + 0.2 - b, ops = P.door ? [] : [[du - 0.4, du + 0.4, 0.14, 2.14]]; wall(g, mat, 0, L, 0.14, H, ops, { flat, rev: 0.1, color: col });
    if (!P.door) { const dc = R.pick(DOORS); g.box('metal_paint', du - 0.4, 0.14, flat ? 0.003 : -0.08, du + 0.4, 2.14, flat ? 0.005 : -0.06, { only: 'Z', color: dc }); if (!lod) { g.box('steel', du + 0.26, 1.05, -0.06, du + 0.3, 1.22, -0.01, { skip: 'z' }); g.box('metal_paint', du - 0.34, 0.24, -0.06, du + 0.34, 2.04, -0.05, { only: 'Z', color: mul(dc, 0.8) }); } }
    if (lod) return; g.box('plaster_worn', 0, 0.14, 0, L, 0.42, 0.015, { only: 'ZY', color: PLINTH }); g.box('retail_panel', 0, 0.9, 0, P.door ? L : du - 0.45, 1.0, 0.02, { only: 'ZYy', color: P.stripe }); if (P.door) seams(g, 0, L, 0.42, H, 1.2, 2.4);
  });
  if (lod) { g.box('retail_panel', -W / 2, H + 0.139, -D / 2, W / 2, H + 0.14, D / 2, { only: 'Y', color: grey(0.3) }); return; }
  // things standing beside the kiosk on its pad
  face(g, -W / 2, 0, D / 2, 0, () => {
    if (P.side !== 'none' && P.side !== 'table' && P.side !== 'banner') clutter(g, R, P.side === 'pipes' ? 'tyres' : P.side, o.big ? 0.75 : W - 0.5, 0.14, 0.28);
    if (o.th === 'food') { g.cyl('metal_paint', W - 0.3, -D + 0.45, 0.14, 0.95, 0.16, 0.16, { seg: 8, color: hex(0xb3261e) }); g.cyl('metal_paint', W - 0.3, -D + 0.45, 0.95, 1.08, 0.16, 0.05, { seg: 8, color: hex(0xb3261e) }); if (o.big) clutter(g, R, 'table', 2.0, 0, 1.55); }
  });
}
const kioskVariants = {};
for (const th of Object.keys(TH)) {
  kioskVariants[th] = [];
  for (const [sn, W, D, big] of [['k3', 3.6, 3, false], ['k6', 6, 4, true]]) for (const v of ['a', 'b']) {
    const name = `kiosk_${th}_${sn}${v}`, o = { W, D, th, big, seed: 300 + (big ? 20 : 0) + (v === 'b' ? 7 : 0) + th.length * 5, shut: v === 'b' && !big ? 1 : v === 'b' ? 0.4 : 0, signs: th === 'food' ? ['SOMSA', 'MUZQAYMOQ', 'SHASHLIK', 'KAFE'] : th === 'groc' ? ['NON', 'OZIQ-OVQAT', '24 SOAT', 'MEVA-SABZAVOT'] : th === 'ret' ? ['TELEFON', 'GULLAR', 'KITOBLAR'] : th === 'hard' ? ['AVTO QISMLAR', 'SHINA', 'USTAXONA'] : null };
    const P = planKiosk(o);
    def(name, { kind: 'merge', lods: 2, size: [W, P.H + 0.9, D], doors: P.doors }, (g, lod) => kiosk(g, lod, o, P));
    kioskVariants[th].push({ part: name, size: [W, D], levels: 1, fill: [0.6, 1] });
  }
  defFamily('kiosk' + th, { type: 'prefab', use: { struct: ['PUBLIC', 'SMALL'], kinds: [KIND[th]], levels: [1, 2], weight: 3 }, variants: kioskVariants[th].concat(shopVariants[th].small), tints: WALL_TINTS, tintMats: TINT_MATS });
}

// ---------------------------------------------------------------- BLOCK: shop row. Section 6 m = one shop; ground 4.2 m, upper storeys 3.3 m.
const ROW = { W: 6, GH: 4.2, SH: 3.3, ST: 4.3, PAR: 0.6 };
function planRow(o) {
  const single = o.part === 'single', units = planFront(o.seed, ROW.W, o.th, { n: 1, fl: 0.3, hg: 2.75, yf: single ? ROW.ST - 0.02 : ROW.GH - 0.06, pil: 0.2, cz: 0.45, fup: single ? [0, 0, 0, 0.3, 0.55] : null, signs: o.signs, shut: o.shut });
  return { units, doors: unitDoors(units, ROW.W, o.D).concat([[+(ROW.W / 2 - backDoorU(o.seed, ROW.W)).toFixed(2), -o.D / 2, PI, 1.0]]) };
}
function rowGround(g, lod, o, P) {
  const W = ROW.W, D = o.D, single = o.part === 'single', top = single ? ROW.ST : ROW.GH, R = RNG(o.seed + 3), mat = o.skin === 'panel' ? 'retail_panel' : o.skin === 'brick' ? 'brick_yellow' : 'plaster';
  on(g, 'front', W, D, () => { frontWall(g, lod, mat, W, top, P.units, { col: o.skin === 'panel' ? PANEL : undefined }); if (!lod) podium(g, 0, W, 0.3, 1.25, { ends: true, col: o.tile }); });
  on(g, 'back', W, D, () => backWall(g, lod, 'plaster', W, top, { seed: o.seed, fl: 0.15 }));
  if (single) flatRoof(g, lod, R, W, D, top - 0.45, top, 'plaster', { sides: 'fb', units: R.chance(0.6) ? 1 : 0 });
}
// upper storey of a row: v 0 two windows, 1 three narrow windows, 2 one ribbon window in composite cladding; top adds the parapet and roof
function rowUpper(g, lod, o) {
  const W = ROW.W, D = o.D, SH = ROW.SH, flat = lod > 0, H = SH + (o.top ? ROW.PAR : 0), R = RNG(o.seed), z = flat ? 0.005 : -0.17, mat = o.v === 2 ? 'retail_panel' : 'plaster', col = o.v === 2 ? PANEL : undefined;
  const wins = o.v === 0 ? [[1.0, 2.6], [3.4, 5.0]] : o.v === 1 ? [[0.55, 1.6], [2.47, 3.53], [4.4, 5.45]] : [[0.7, 5.3]], y0 = 0.95, y1 = 2.6;
  on(g, 'front', W, D, () => {
    wall(g, mat, 0, W, 0, H, wins.map(([a, b]) => [a, b, y0, y1]), { flat, rev: 0.22, color: col });
    wins.forEach(([a, b], i) => {
      if (o.v !== 2) { windowUnit(g, RNG(o.seed * 7 + i), a, b, y0, y1, z, { lod, sill: !lod, lit: 0.1 }); return; }
      g.box(o.seed % 3 ? 'glass' : 'glass_curtain', a, y0, z - 0.02, b, y1, z, { only: 'Z', color: [1.0, 1.3, 1.5], fit: true }); if (lod) return;
      const fc = FRAMES[o.seed % FRAMES.length]; fv(g, a, y0, a + 0.06, y1, z, fc); fv(g, b - 0.06, y0, b, y1, z, fc); fh(g, a, y0, b, y0 + 0.06, z, fc); fh(g, a, y1 - 0.06, b, y1, z, fc); for (let k = 1; k < 4; k++) fv(g, a + (b - a) * k / 4 - 0.03, y0, a + (b - a) * k / 4 + 0.03, y1, z, fc);
      g.box('concrete', a - 0.06, y0 - 0.06, -0.02, b + 0.06, y0, 0.07, { skip: 'z' });
    });
    if (lod) return;
    if (o.v === 2) { seams(g, 0, W, 0, y0 - 0.08, 1.2, 9); seams(g, 0, W, y1 + 0.04, H, 1.2, 9); g.box('retail_panel', 0, y0 - 0.5, 0, W, y0 - 0.14, 0.012, { only: 'Z', color: o.accent || hex(0x3f7f86) }); }
    else {
      g.box('concrete', 0, 0, 0, W, 0.12, 0.07, { only: 'ZYy' });                                                 // string course at the floor line
      for (const u of [0, W - 0.16]) g.box('plaster', u, 0.12, 0, u + 0.16, H, 0.06, { only: 'ZxX' });              // pilaster strips at the party walls
      for (const [a, b] of wins) g.box('plaster', a - 0.1, y1 + 0.06, 0, b + 0.1, y1 + 0.2, 0.05, { only: 'ZYy', color: grey(1.25) });          // lintel bands
    }
    if (o.top) g.box('concrete', 0, SH + 0.28, 0, W, SH + 0.42, 0.2, { only: 'ZYy' });                              // cornice under the parapet
    if (o.board != null) { g.box('plastic', 1.36, 0.14, 0, 4.64, 0.92, 0.06, { skip: 'z', color: grey(0.1) }); sign(g, o.board, 1.4, 0.13, 3.2, 0.066); }
    else for (const [a] of wins) if (R.chance(0.55)) acUnit(g, R, Math.min(a + 0.1, W - 1.1), 0.25, 0);
  });
  on(g, 'back', W, D, () => {
    const bw = [[0.9, 2.3], [3.7, 5.1]]; wall(g, 'plaster', 0, W, 0, H, bw.map(([a, b]) => [a, b, y0, y1 - 0.2]), { flat, rev: 0.22 });
    bw.forEach(([a, b], i) => windowUnit(g, RNG(o.seed * 11 + i), a, b, y0, y1 - 0.2, z, { lod, sill: !lod }));
    if (!lod) { for (const [a] of bw) if (R.chance(0.5)) acUnit(g, R, a + 0.2, 0.2, 0); g.bar('metal_paint', [0.25, 0, 0.07], [0.25, H - 0.1, 0.07], 0.05, 0.05, { seg: 5, color: grey(0.55) }); }
  });
  if (o.top) flatRoof(g, lod, R, W, D, SH, H, 'plaster', { sides: 'fb', units: R.chance(0.5) ? 1 : 0 });
}
// end wall of a row or store, in facade space centred on u = 0: h = wall height, par = true adds the parapet return, win = small windows
function rowEnd(g, lod, o) {
  const D = o.D, h = o.h, R = RNG(o.seed), ops = o.win ? [[-0.6, 0.6, 0.95, 2.4]] : [];
  wall(g, 'plaster', -D / 2, D / 2, 0, h, ops, { flat: lod > 0, rev: 0.22 });
  if (o.win) windowUnit(g, R, -0.6, 0.6, 0.95, 2.4, lod ? 0.005 : -0.17, { lod, sill: !lod });
  if (lod) return;
  if (o.par) { g.box('plaster', -D / 2, h - o.par, -0.2, D / 2, h, 0, { only: 'z' }); g.box('metal_paint', -D / 2 - 0.03, h, -0.23, D / 2 + 0.03, h + 0.04, 0.03, { skip: 'y', color: grey(0.5) }); }
  if (o.ground) { g.box('plaster_worn', -D / 2, 0, 0, D / 2, 0.35, 0.02, { only: 'ZY', color: PLINTH }); if (R.chance(0.6)) acUnit(g, R, D * 0.1, 2.4, 0); }
  else if (!o.win) g.box('concrete', -D / 2, 0, 0, D / 2, 0.12, 0.06, { only: 'ZYy' });
}
const ROW_DEPTHS = [8, 14, 22];
for (const D of ROW_DEPTHS) {
  const S = { kind: 'merge', lods: 2 }, x = `row_x${D}`;
  [0, 1, 2].forEach((v) => def(`${x}_m${'abc'[v]}`, { ...S, size: [ROW.W, ROW.SH, D] }, (g, lod) => rowUpper(g, lod, { D, v, seed: 500 + v * 13 + D, board: v === 1 ? SI[['TIKUVCHILIK', 'SARTAROSH', 'TELEFON'][D % 3]] : null })));
  [0, 2].forEach((v, k) => def(`${x}_t${'ab'[k]}`, { ...S, size: [ROW.W, ROW.SH + ROW.PAR, D] }, (g, lod) => rowUpper(g, lod, { D, v, top: true, seed: 540 + v * 13 + D })));
  def(`${x}_eg`, { ...S, size: [D, ROW.GH, 0.3] }, (g, lod) => rowEnd(g, lod, { D, h: ROW.GH, ground: true, seed: 560 + D }));
  def(`${x}_es`, { ...S, size: [D, ROW.ST, 0.3] }, (g, lod) => rowEnd(g, lod, { D, h: ROW.ST, ground: true, par: 0.45, seed: 561 + D }));
  def(`${x}_em`, { ...S, size: [D, ROW.SH, 0.3] }, (g, lod) => rowEnd(g, lod, { D, h: ROW.SH, win: D > 9, seed: 562 + D }));
  def(`${x}_et`, { ...S, size: [D, ROW.SH + ROW.PAR, 0.3] }, (g, lod) => rowEnd(g, lod, { D, h: ROW.SH + ROW.PAR, par: ROW.PAR, seed: 563 + D }));
  for (const th of Object.keys(TH)) {
    const names = { single: [], ground: [] }, T = TH[th];
    for (const part of ['single', 'ground']) for (let v = 0; v < 4; v++) {
      // a hunting shop shares its row with ordinary neighbours; every variant of a family shows a different sign
      const uth = th === 'gun' && v > 0 ? ['ret', 'hard', 'ret'][v - 1] : th, UT = TH[uth], k = v + (part === 'ground' ? 2 : 0) + ROW_DEPTHS.indexOf(D) * 3;
      const name = `row_${th}${D}_${part[0]}${'abcd'[v]}`, o = { D, th: uth, part, seed: 600 + D * 3 + v * 17 + th.length * 7 + (part === 'ground' ? 50 : 0), skin: ['plaster', 'panel', th === 'hard' ? 'brick' : 'plaster', 'panel'][v], tile: TILE_GREY,
        signs: [UT.signs[k % UT.signs.length]], shut: [0, part === 'single' ? 0.3 : 1, part === 'single' ? 1 : 0, 0][v] };
      const P = planRow(o);
      def(name, { ...S, size: [ROW.W, part === 'single' ? ROW.ST : ROW.GH, D], doors: P.doors }, (g, lod) => rowGround(g, lod, o, P));
      names[part].push(name);
    }
    defFamily(`row${th}${D}`, {
      type: 'block', use: { struct: ['PUBLIC'], kinds: th === 'ret' ? ['RETAIL', 'MALL'] : [KIND[th]], levels: [1, 5], weight: 1.5 }, section: ROW.W, depth: D, storey: ROW.SH, groundH: ROW.GH,
      single: names.single, ground: names.ground, mid: [`${x}_ma`, `${x}_mb`, `${x}_mc`], top: [`${x}_ta`, `${x}_tb`], end: { single: `${x}_es`, ground: `${x}_eg`, mid: `${x}_em`, top: `${x}_et` },
      tints: WALL_TINTS, tintMats: TINT_MATS,
    });
  }
}
