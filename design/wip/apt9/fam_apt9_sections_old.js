// 9-storey panel slab blocks of the post-1966 rebuilding of Tashkent (family C of design/research/typologies/NOTES.md, par. 1.5).
// Built from SECTION modules: one stair / lift core per section, 20 m long, 13.5 m deep, 3.0 m per storey, stacked
// ground (plinth 1.5 m) or shop / middle / top (technical slot storey + lift machine room), closed by END caps.
//   front (+z) = street side: bands of loggias, 6 m per flat, finished differently by every tenant
//   back  (-z) = yard side: projecting stair / lift core with the entrance, kitchen windows, gas pipes, air conditioners
// Four skins share all the code:
//   apt9band     grey small-tile panels, ochre loggia parapets in horizontal bands          (the commonest)
//   apt9lattice  white precast sun-screen lattice standing in front of the loggias          (real geometry, see-through)
//   apt9orn      ochre panels, stacks of terracotta relief panels with pointed windows
//   apt9white    white panels, loggia recesses painted blue / green / terracotta
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { wall, pickGlass, glassTint, FRAME_COLS, CLOTH, DOOR_COLS, AC_COLS } from './bld.js';
import { signUV, signIndex } from '../w/kitcanvas.js';

defMaterial('apt9_wall', { tex: 'painted_plaster_wall', tile: 3.0 });                                  // painted concrete panel
defMaterial('apt9_tile', { tex: 'concrete_wall_008', tile: 2.4, color: [1.25, 1.3, 1.36] });           // panel with grey small-tile finish
defMaterial('apt9_parapet', { tex: 'painted_plaster_wall', tile: 2.2 });                               // loggia parapet panel
defMaterial('apt9_loggia', { tex: 'painted_plaster_wall', tile: 2.6 });                                // painted loggia interior
defMaterial('apt9_lattice', { tex: 'white_plaster_02', tile: 3.1, color: [1.5, 1.46, 1.36], double: true });   // sun-screen (two-sided: casts shadow)
defMaterial('apt9_relief', { tex: 'peeling_painted_wall', tile: 2.4 });                                // terracotta relief panel

const W = 20, D = 13.5, SH = 3.0, PL = 1.5, GH = PL + SH, LD = 1.35, TS = 1.2, CP = 0.3, CZ = 0.7, YT = SH - 0.16;
const C = (h, k = 1.6) => hex(h).map((c) => c * k), mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const PLINTH = [0.5, 0.47, 0.43], FELT = [0.6, 0.59, 0.56], JOINT = [0.3, 0.29, 0.27], DARK = [0.2, 0.2, 0.2];
const TIMBER = [0x5c4028, 0x4f7797, 0x55705a, 0xcfc9b8, 0x7a5a40, 0x8fa7b5].map(hex), PVC = hex(0xf1f0ea), ALU = hex(0xa9adb0);
const SHEET = [0x9fb0b8, 0xc8c8c0, 0x7f9a86, 0xd8d2c0].map(hex), FASCIA = [0x2b2d30, 0x7a1f1f, 0x1f4f8f, 0xe9e6dc, 0x2f6b4a, 0x5a2f6b, 0xc9541e].map(hex);
const SHOP_SIGNS = ['NON', 'DORIXONA', 'OZIQ-OVQAT', 'SARTAROSH', 'GO\'SHT', 'MEVA-SABZAVOT', 'KAFE', 'TELEFON', 'KIYIM', 'POYABZAL', 'GULLAR', 'KITOBLAR', 'XO\'JALIK MOLLARI',
  'SUPERMARKET', 'TIKUVCHILIK', 'SOMSA', '24 SOAT', 'MUZQAYMOQ', 'BANK', 'POCHTA'].map(signIndex).filter((i) => i >= 0);
const LM = 'apt9_lattice', IN = 'apt9_loggia';

const VAR = {
  apt9band: { wall: 'apt9_tile', wallCol: [1, 1, 1], par: 'apt9_parapet', parCol: [1, 1, 1], inCol: C(0xe2dccb), gz: [-0.25, -0.25, -0.06], open: 0.16 },
  apt9lattice: { wall: 'apt9_wall', wallCol: C(0xe4e1da), par: 'apt9_parapet', parCol: C(0xb9b6b0), inCol: C(0xd9d4c8), gz: [-0.04], open: 0.3, lattice: true },
  apt9orn: { wall: 'apt9_wall', wallCol: [1, 1, 1], par: 'apt9_parapet', parCol: [1, 1, 1], inCol: C(0xe6dcc0), gz: [-0.25, -0.25, -0.06], open: 0.16, orn: true },
  apt9white: { wall: 'apt9_wall', wallCol: C(0xe6e4de), par: 'apt9_parapet', parCol: C(0xe9e7e1), inCol: [1, 1, 1], gz: [-0.5, -0.5, -0.32], open: 0.3 },
};

const front = (g, fn) => { g.push(M.translate(-W / 2, 0, D / 2)); fn(); g.pop(); };
const back = (g, fn) => { g.push(M.mul(M.translate(W / 2, 0, -D / 2), M.rotY(Math.PI))); fn(); g.pop(); };
const joint = (g, a, b, c, d) => g.box('concrete', a, b, 0, c, d, 0.006, { only: 'Z', color: JOINT });

// ---------------------------------------------------------------- small pieces (facade space: wall in z = 0, facing +z)
// Window in an opening; z = glass plane. Leaner than bld.windowUnit: only the faces that can be seen are drawn.
function win(g, R, u0, u1, y0, y1, z, o = {}) {
  g.box(o.glass || pickGlass(R, o.lit ?? 0.08), u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: glassTint(R), fit: true });
  if (o.lod) return;
  const fc = o.frameCol || R.pick(FRAME_COLS), t = o.t ?? 0.065, F = (a, b, c, e, only) => g.box('frame', a, b, z, c, e, z + 0.05, { only, color: fc });
  F(u0, y0, u0 + t, y1, 'ZX'); F(u1 - t, y0, u1, y1, 'Zx'); F(u0 + t, y0, u1 - t, y0 + t, 'ZY'); F(u0 + t, y1 - t, u1 - t, y1, 'Zy');
  if (o.nx) {
    for (let i = 1; i < o.nx; i++) { const u = u0 + (u1 - u0) * i / o.nx; F(u - t / 2, y0 + t, u + t / 2, y1 - t, 'ZxX'); }
    for (let j = 1; j < (o.ny || 1); j++) { const y = y0 + (y1 - y0) * j / o.ny; F(u0 + t, y - t / 2, u1 - t, y + t / 2, 'ZyY'); }
  } else if (!o.plain) {
    const um = u0 + (u1 - u0) * (o.split ?? R.pick([0.5, 0.36, 0.64])); F(um - t / 2, y0 + t, um + t / 2, y1 - t, 'ZxX');
    if (R.chance(0.7)) { const yt = y1 - (y1 - y0) * 0.27; if (R.chance(0.5)) F(u0 + t, yt - t / 2, um - t / 2, yt + t / 2, 'ZyY'); else F(um + t / 2, yt - t / 2, u1 - t, yt + t / 2, 'ZyY'); }
  }
  if (o.sill) g.box('concrete', u0 - 0.06, y0 - 0.06, -0.02, u1 + 0.06, y0, 0.08, { skip: 'z' });
  if (o.grille) bars(g, R, u0, u1, y0, y1, 0.03);
}
// welded steel grille of flat bars in front of a ground-floor window
function bars(g, R, u0, u1, y0, y1, z) {
  const c = R.chance(0.5) ? [0.85, 0.85, 0.85] : [0.04, 0.04, 0.04], n = Math.max(3, Math.round((u1 - u0) / 0.17)), B = (a, b, d, e) => g.box('metal_paint', a, b, z, d, e, z + 0.012, { only: 'Z', color: c });
  B(u0, y0, u1, y0 + 0.025); B(u0, y1 - 0.025, u1, y1); B(u0, (y0 + y1) / 2 - 0.012, u1, (y0 + y1) / 2 + 0.012);
  for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * i / n; B(u - 0.009, y0, u + 0.009, y1); }
}
// air-conditioner outdoor unit on a shelf bracket, lower-left corner at (u, y)
function ac(g, R, u, y, z = 0) {
  g.box('ac_unit', u, y, z + 0.07, u + 0.8, y + 0.55, z + 0.37, { fit: true, skip: 'z', color: R.pick(AC_COLS) });
  g.box('metal_dark', u + 0.05, y - 0.035, z, u + 0.75, y, z + 0.37, { only: 'yZxX' });
  g.box('rubber', u + 0.74, y - R.range(0.5, 1.6), z + 0.01, u + 0.765, y + 0.2, z + 0.035, { only: 'ZxX' });
}
// raised shape: convex outline (counter-clockwise, in the facade plane) from z0 to z1 with its side faces; skip = edges without a side
function relief(g, mat, pts, z0, z1, color, skip = []) {
  for (let i = 1; i < pts.length - 1; i++) g.tri(mat, [pts[0][0], pts[0][1], z1], [pts[i][0], pts[i][1], z1], [pts[i + 1][0], pts[i + 1][1], z1], { color, uv: [pts[0], pts[i], pts[i + 1]] });
  const sc = mulc(color, 0.86);
  for (let i = 0; i < pts.length; i++) { if (skip.includes(i)) continue; const a = pts[i], b = pts[(i + 1) % pts.length]; g.quad(mat, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], { color: sc }); }
}
const diamond = (g, mat, c, y, rx, ry, z1, col) => relief(g, mat, [[c - rx, y], [c, y - ry], [c + rx, y], [c, y + ry]], 0, z1, col);
// pointed head inside a rectangular opening u0..u1: spring line ys, apex yt; fills the two spandrels in the wall plane
function arch(g, mat, col, u0, u1, ys, yt, rev) {
  const um = (u0 + u1) / 2, k = (u1 - u0) * 0.14, ym = ys + (yt - ys) * 0.62, L = [[u0, ys], [u0 + k, ym], [um, yt]], Q = [[u1, ys], [u1 - k, ym], [um, yt]];
  const T = (a, b, c) => g.tri(mat, [a[0], a[1], 0], [b[0], b[1], 0], [c[0], c[1], 0], { color: col, uv: [a, b, c] });
  T([u0, yt], L[0], L[1]); T([u0, yt], L[1], L[2]); T([u1, yt], Q[1], Q[0]); T([u1, yt], Q[2], Q[1]);
  if (!rev) return;
  const S = (p, q) => g.quad(mat, [p[0], p[1], -rev], [q[0], q[1], -rev], [q[0], q[1], 0], [p[0], p[1], 0], { color: mulc(col, 0.85) });
  S(L[0], L[1]); S(L[1], L[2]); S(Q[2], Q[1]); S(Q[1], Q[0]);
}
function laundry(g, R, u0, u1, y, z) {
  g.box('rubber', u0, y, z, u1, y + 0.012, z + 0.012, { only: 'Zy' });
  let u = u0 + 0.15;
  while (u < u1 - 0.5) { const w = R.range(0.3, 0.7), h = R.range(0.4, 1.0); if (R.chance(0.8)) g.quad('cloth', [u, y - h, z + 0.006], [u + w, y - h, z + 0.006 + R.range(-0.05, 0.05)], [u + w, y, z + 0.006], [u, y, z + 0.006], { color: R.pick(CLOTH) }); u += w + R.range(0.04, 0.25); }
}
// plinth with basement vents, standing 5 cm proud of the wall above
function plinth(g, lod, a, b, z = 0.05, vents = []) {
  g.push(M.translate(0, 0, z));
  wall('plaster_worn', a, b, 0, PL, lod ? [] : vents, { rev: 0.18, color: PLINTH }, g);
  g.pop();
}
// (bld.wall takes g first; small adapter so that the call above reads naturally)
function pwall(g, a, b, z, vents, lod) {
  g.push(M.translate(0, 0, z)); wall(g, 'plaster_worn', a, b, 0, PL, lod ? [] : vents, { rev: 0.18, color: PLINTH });
  if (!lod) for (const [p, q, r, s] of vents) g.box('metal_dark', p, r, -0.2, q, s, -0.18, { only: 'Z' });
  g.pop();
  if (!lod && z > 0) g.box('concrete', a, PL - 0.05, 0, b, PL, z + 0.03, { only: 'ZYy' });
}

// ---------------------------------------------------------------- loggias
// tenant glazing of one loggia half: timber frames of small panes, white PVC, or aluminium sliders
function glazing(g, R, u0, u1, y0, y1, z) {
  const st = R.pick(['timber', 'timber', 'timber', 'pvc', 'pvc', 'alu']), n = st === 'timber' ? R.pick([4, 5, 6]) : st === 'pvc' ? R.pick([3, 4]) : R.pick([2, 3]);
  const t = st === 'timber' ? 0.07 : st === 'pvc' ? 0.085 : 0.045, fc = st === 'timber' ? R.pick(TIMBER) : st === 'pvc' ? PVC : ALU, w = (u1 - u0) / n;
  const base = pickGlass(R, 0.1), other = base === 'glass' ? 'glass_curtain' : 'glass', tint = glassTint(R);
  for (let i = 0; i < n; i++) {
    const r = R(), m = r < 0.06 ? 'planks' : r < 0.3 ? other : base;
    g.box(m, u0 + i * w, y0, z - 0.02, u0 + (i + 1) * w, y1, z, { only: 'Z', color: m === 'planks' ? hex(R.pick([0xb09a78, 0x8f8f86, 0xc4b494])) : tint, fit: true });
  }
  const F = (a, b, c, e, only) => g.box('frame', a, b, z, c, e, z + 0.05, { only, color: fc });
  F(u0, y0, u1, y0 + t, 'ZY'); F(u0, y1 - t, u1, y1, 'Zy');
  for (let i = 0; i <= n; i++) { const u = Math.min(Math.max(u0 + i * w, u0 + t / 2), u1 - t / 2); F(u - t / 2, y0 + t, u + t / 2, y1 - t, i === 0 ? 'ZX' : i === n ? 'Zx' : 'ZxX'); }
  if (st !== 'alu' && R.chance(0.75)) { const yy = y0 + (y1 - y0) * R.pick([0.68, 0.74]); F(u0 + t, yy - t / 2, u1 - t, yy + t / 2, 'ZyY'); }
}
// one half (3 m) of a loggia band, storey-local: floor y = 0, parapet to 1.0, opening to the slab above.
// zl = plane of the loggia face (0, or -0.5 behind the sun-screen). 85 % are glazed in; the rest are open with laundry.
function half(g, R, lod, v, u0, u1, o = {}) {
  const yp = 1.0, zl = v.lattice ? -0.5 : 0, open = R.chance(v.open), zg = lod ? zl : zl + (open ? -0.04 : R.pick(v.gz));
  const r = R(), sheet = r < 0.1, pm = sheet ? 'metal_corrugated' : v.par, pc = sheet ? R.pick(SHEET) : mulc(v.parCol, R.range(0.9, 1.06));
  if (v.lattice) g.box(pm, u0, 0, zl - 0.06, u1, yp, zl, { only: lod ? 'Z' : 'ZY', color: pc });
  else g.box(pm, u0, 0, lod ? 0.09 : Math.min(zg, -0.06), u1, yp, 0.1, { only: lod ? 'Z' : open ? 'ZYzxX' : 'ZYxX', color: pc });
  if (lod) {
    if (open) g.box(IN, u0, yp, zl - 0.01, u1, YT, zl, { only: 'Z', color: mulc(v.inCol, 0.4) });
    else g.box(pickGlass(R, 0.1), u0, yp, zl - 0.02, u1, YT, zl, { only: 'Z', color: glassTint(R), fit: true });
    return;
  }
  const zi = open ? zl - LD : zg, zs = v.lattice ? zl + 0.3 : 0.12;
  g.box(IN, u0 - 0.02, open ? 0 : yp, zi, u0, YT, zl, { only: 'X', color: v.inCol }); g.box(IN, u1, open ? 0 : yp, zi, u1 + 0.02, YT, zl, { only: 'x', color: v.inCol });   // side reveals
  g.box(IN, u0, YT - 0.02, zi, u1, YT, zs, { only: 'y', color: mulc(v.inCol, 0.92) });                                                                                // soffit of the slab above
  if (!open) {
    glazing(g, R, u0, u1, yp, YT, zg);
    if (o.arch) arch(g, v.wall, v.wallCol, u0, u1, YT - 0.75, YT, -zg);
    if (o.grille) bars(g, R, u0 + 0.05, u1 - 0.05, yp + 0.03, YT - (o.arch ? 0.75 : 0.05), zl + 0.03);
    if (!v.lattice && !o.grille && R.chance(0.28)) ac(g, R, u0 + R.range(0.2, u1 - u0 - 1.0), 0.22, 0.1);
    if (!v.lattice && R.chance(0.1)) g.quad('cloth', [u0 + 0.6, 0.35, 0.105], [u0 + 1.9, 0.35, 0.105], [u0 + 1.9, 1.005, 0.105], [u0 + 0.6, 1.005, 0.105], { color: R.pick(CLOTH) });   // rug aired on the parapet
    return;
  }
  // open loggia: the room behind, washing line, things stored
  const zw = zl - LD;
  g.box(IN, u0, 0, zw - 0.02, u1, YT, zw, { only: 'Z', color: mulc(v.inCol, 0.95) }); g.box('concrete', u0, -0.01, zw, u1, 0.01, zl, { only: 'Y' });
  const dz = zw + 0.02, fc = R.pick(FRAME_COLS), F = (a, b, c, e) => g.box('frame', a, b, dz, c, e, dz + 0.03, { only: 'Z', color: fc });
  g.box(pickGlass(R, 0.12), u0 + 0.35, 0.05, dz - 0.01, u0 + 1.15, 2.15, dz, { only: 'Z', color: glassTint(R), fit: true }); g.box(pickGlass(R, 0.12), u0 + 1.25, 0.85, dz - 0.01, u1 - 0.4, 2.15, dz, { only: 'Z', color: glassTint(R), fit: true });
  F(u0 + 0.3, 0.05, u0 + 0.36, 2.2); F(u0 + 1.14, 0.05, u0 + 1.26, 2.2); F(u0 + 0.3, 2.14, u1 - 0.34, 2.2); F(u1 - 0.4, 0.85, u1 - 0.34, 2.2); F(u0 + 1.2, 0.8, u1 - 0.34, 0.86); F((u0 + 1.25 + u1 - 0.4) / 2 - 0.03, 0.86, (u0 + 1.25 + u1 - 0.4) / 2 + 0.03, 2.14);
  laundry(g, R, u0, u1, YT - 0.4, zl - 0.3);
  if (R.chance(0.6)) g.box('planks', u1 - 0.75, 0, zw, u1 - 0.05, R.range(1.2, 1.9), zw + 0.45, { only: 'ZxY', color: hex(R.pick([0xb09a78, 0x8f8f86, 0xd8d2c0])) });       // cupboard
  if (!v.lattice && R.chance(0.35)) g.quad('cloth', [u0 + 0.5, 0.3, 0.105], [u0 + 2.0, 0.3, 0.105], [u0 + 2.0, 1.005, 0.105], [u0 + 0.5, 1.005, 0.105], { color: R.pick(CLOTH) });
}

// ---------------------------------------------------------------- the sun-screen
// Precast lattice over u0..u1, storey-local. A storey is two rows: X elements (1.5 x 1.5 m) across the slab and parapet zone
// (y -0.5 .. 1.0, so each module carries the row that crosses its own floor line) and the window row (1.0 .. 2.5) of elongated
// hexagon panels with a 2 m opening between them. lod 1: one flat panel with the holes drawn as dark diamonds.
function lattice(g, R, lod, u0, u1, o = {}) {
  const n = Math.round((u1 - u0) / 1.5), cw = (u1 - u0) / n, hw = 0.16, zf = 0.03, zb = -0.17, ya = -0.5, yb = 1.0, yc = 2.5, col = o.col || [1, 1, 1];
  if (lod) {
    g.box(LM, u0, 0, zf - 0.01, u1, SH, zf, { only: 'Z', color: col });
    const dk = mulc(col, 0.28), z = zf + 0.05, ym = 0.25, r = cw / 2 - hw * 1.15;
    for (let i = 1; i < n; i++) { const c = u0 + i * cw; g.quad(LM, [c - r, ym, z], [c, ym - r, z], [c + r, ym, z], [c, ym + r, z], { color: dk }); }
    for (let i = 0; i < n; i++) { const c = u0 + (i + 0.5) * cw; g.tri(LM, [c - r, yb - 0.1, z], [c, yb - 0.1 - r, z], [c + r, yb - 0.1, z], { color: dk }); g.tri(LM, [c - r, ya + 0.1, z], [c + r, ya + 0.1, z], [c, ya + 0.1 + r, z], { color: dk }); }
    for (let k = 0; k < n; k += 2) { const c = u0 + k * cw; g.box(pickGlass(R, 0.1), c + 0.5, yb + 0.07, z - 0.01, c + 2 * cw - 0.5, yc, z, { only: 'Z', color: glassTint(R), fit: true }); }
    return;
  }
  const bar = (xa, xb) => relief(g, LM, [[xa - hw, ya], [xa + hw, ya], [xb + hw, yb], [xb - hw, yb]], zb, zf, col, [0, 2]);
  for (let i = 0; i < n; i++) { const a = u0 + i * cw; bar(a, a + cw); bar(a + cw, a); }
  g.box(LM, u0, yb - 0.05, zb, u1, yb + 0.07, zf + 0.05, { only: 'ZYy', color: col });                 // sill beam under the openings
  const y0 = yb + 0.07, s = 0.34;
  for (let k = 0; k <= n; k += 2) {
    const c = u0 + k * cw;
    if (k === 0) relief(g, LM, [[c, y0], [c + hw, y0], [c + 0.5, y0 + s], [c + 0.5, yc - s], [c + hw, yc], [c, yc]], zb, zf, col, [0, 4, 5]);
    else if (k === n) relief(g, LM, [[c - hw, y0], [c, y0], [c, yc], [c - hw, yc], [c - 0.5, yc - s], [c - 0.5, y0 + s]], zb, zf, col, [0, 1, 2]);
    else relief(g, LM, [[c - hw, y0], [c + hw, y0], [c + 0.5, y0 + s], [c + 0.5, yc - s], [c + hw, yc], [c - hw, yc], [c - 0.5, yc - s], [c - 0.5, y0 + s]], zb, zf, col, [0, 4]);
  }
  if (o.top) g.box(LM, u0, yc, zb, u1, SH, zf, { only: 'Zy', color: col });
}
// fluted solid panel strip beside the lattice fields
function ribbed(g, lod, mat, col, u0, u1, y0, y1) {
  g.box(mat, u0, y0, -0.01, u1, y1, 0, { only: 'Z', color: mulc(col, 0.9) });
  if (lod) return;
  const n = Math.round((u1 - u0) / 0.25), w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) { const a = u0 + (i + 0.25) * w; g.box(mat, a, y0, 0, a + w * 0.5, y1, 0.05, { only: 'ZxX', color: col }); }
}

// ---------------------------------------------------------------- terracotta ornament stack (3 m wide panel, one storey)
function ornament(g, R, lod, u0, y1, style, o = {}) {
  const u1 = u0 + 3, c = u0 + 1.5, base = [0.92, 0.86, 0.84], hi = [1.2, 1.12, 1.06], hasWin = o.win !== false, z = 0.1;
  const wa = c - 0.55, wb = c + 0.55, ys = 1.95, yt = 2.42;
  wall(g, 'apt9_relief', u0, u1, 0, y1, hasWin ? [[wa, wb, 0.8, yt]] : [], { flat: lod > 0, rev: 0.22, color: base });
  if (hasWin) {
    g.box(pickGlass(R, 0.08), wa, 0.8, lod ? 0.03 : -0.19, wb, yt, lod ? 0.04 : -0.17, { only: 'Z', color: glassTint(R), fit: true });
    if (!lod) { arch(g, 'apt9_relief', base, wa, wb, ys, yt, 0.22); const fc = R.pick(FRAME_COLS), F = (a, b, d, e) => g.box('frame', a, b, -0.17, d, e, -0.12, { only: 'ZxXyY', color: fc }); F(c - 0.03, 0.8, c + 0.03, yt); F(wa, ys - 0.03, wb, ys + 0.03); F(wa, 0.8, wa + 0.06, ys); F(wb - 0.06, 0.8, wb, ys); F(wa, 0.8, wb, 0.86); g.box('concrete', wa - 0.06, 0.74, -0.02, wb + 0.06, 0.8, 0.09, { skip: 'z' }); }
  }
  if (lod) return;
  const M2 = 'apt9_relief';
  const seg = (xa, ya, xb, yb, th) => relief(g, M2, [[xa, ya], [xb, yb], [xb, yb + th], [xa, ya + th]], 0, z, hi, [1, 3]);
  if (style === 0) {            // zig-zag bands above and below, a diamond each side of the window
    for (const yy of [0.12, 2.5]) for (let i = 0; i < 6; i++) { const xa = u0 + 0.12 + i * 0.46, up = i % 2 === 0; seg(xa, yy + (up ? 0 : 0.3), xa + 0.46, yy + (up ? 0.3 : 0), 0.14); }
    for (const s of [-1, 1]) diamond(g, M2, c + s * 1.05, hasWin ? 1.45 : 1.5, 0.3, 0.5, z, hi);
    if (!hasWin) diamond(g, M2, c, 1.5, 0.45, 0.75, z, hi);
  } else if (style === 1) {     // eight-point stars (a square over a diamond)
    const stars = hasWin ? [[c - 1.03, 1.45, 0.36], [c + 1.03, 1.45, 0.36]] : [[c, 1.5, 0.8], [c - 1.05, 0.45, 0.3], [c + 1.05, 0.45, 0.3], [c - 1.05, 2.55, 0.3], [c + 1.05, 2.55, 0.3]];
    for (const [x, y, r] of stars) { relief(g, M2, [[x - r * 0.72, y - r * 0.72], [x + r * 0.72, y - r * 0.72], [x + r * 0.72, y + r * 0.72], [x - r * 0.72, y + r * 0.72]], 0, z, hi); diamond(g, M2, x, y, r, r, z + 0.03, hi); }
    g.box(M2, u0 + 0.12, 0.14, 0, u1 - 0.12, 0.3, z, { only: 'ZyYxX', color: hi }); g.box(M2, u0 + 0.12, 2.7, 0, u1 - 0.12, 2.86, z, { only: 'ZyYxX', color: hi });
  } else {                      // stepped diamond frame around the window with small diamonds at its points
    const r = 1.36, cy = 1.5, th = 0.2;
    seg(c - r, cy - th / 2, c, cy - r - th / 2 + 0.0, th); seg(c, cy - r - th / 2, c + r, cy - th / 2, th); seg(c - r, cy - th / 2, c, cy + r - th / 2, th); seg(c, cy + r - th / 2, c + r, cy - th / 2, th);
    for (const [x, y] of [[c - r + 0.02, cy], [c + r - 0.02, cy]]) diamond(g, M2, x, y, 0.2, 0.3, z + 0.03, hi);
    if (!hasWin) diamond(g, M2, c, cy, 0.5, 0.5, z, hi);
  }
}

// ---------------------------------------------------------------- street side
function street(g, R, lod, v, o) {
  const flat = lod > 0, y0 = o.ground ? PL : 0, low = !!o.ground;
  if (o.shop) { shopFront(g, R, lod, v, o); return; }
  if (o.ground) {
    if (v.lattice) { pwall(g, 0, 1, 0.05, [], lod); pwall(g, 19, 20, 0.05, [], lod); pwall(g, 1, 19, -0.2, [[5.2, 5.9, 0.3, 0.6], [14.1, 14.8, 0.3, 0.6]], lod); g.box(LM, 1, 0.86, -0.2, 19, 1.0, 0.06, { only: 'ZYy' }); }
    else pwall(g, 0, W, 0.05, [[3.6, 4.3, 0.5, 0.9], [9.65, 10.35, 0.5, 0.9], [15.7, 16.4, 0.5, 0.9]], lod);
  }
  g.push(M.translate(0, y0, 0));
  const zl = v.lattice ? -0.5 : 0, bands = v.lattice ? [[1, 19]] : [[1, 7], [13, 19]];
  if (v.lattice) { ribbed(g, lod, v.wall, v.wallCol, 0, 1, 0, SH); ribbed(g, lod, v.wall, v.wallCol, 19, 20, 0, SH); }
  else {
    for (const [a, b] of [[0, 1], [19, 20]]) g.box(v.wall, a, 0, -0.01, b, SH, 0, { only: 'Z', color: v.wallCol });
    if (v.orn) {
      for (const [a, b] of [[7, 8.5], [11.5, 13]]) g.box(v.wall, a, 0, -0.01, b, SH, 0, { only: 'Z', color: v.wallCol });
      ornament(g, R, lod, 8.5, SH, o.style || 0);
    } else {
      const ops = [[7.75, 9.25, 0.9, 2.4], [10.75, 12.25, 0.9, 2.4]];
      wall(g, v.wall, 7, 13, 0, SH, ops, { flat, rev: 0.22, color: v.wallCol });
      for (const [a, b, c, d] of ops) win(g, R, a, b, c, d, lod ? 0.04 : -0.17, { lod, sill: true, grille: low && R.chance(0.9) });
      if (!lod) { joint(g, 9.985, 0, 10.015, SH); for (const u of [7.1, 9.6, 12.15]) if (R.chance(0.3)) ac(g, R, u, R.range(0.15, 0.5), 0); }
    }
    if (!lod) { joint(g, 0, 0, 0.03, SH); joint(g, 0, 0, 1, 0.03); joint(g, 19, 0, 20, 0.03); joint(g, 7, 0, 13, 0.03); }
  }
  if (v.lattice && lod) lattice(g, R, lod, 1, 19, { col: v.latCol });
  else {
    for (const [a, b] of bands) {
      if (lod) g.box('concrete', a, YT, 0.09, b, SH, 0.1, { only: 'Z' });
      else if (v.lattice) g.box('concrete', a, YT, -0.5, b, SH, -0.2, { only: 'Z' });
      else g.box('concrete', a, YT, 0, b, SH, 0.12, { only: 'ZYxX' });
      for (let u = a; u < b - 0.1; u += 3) {
        const i0 = u > a + 0.1, i1 = u + 3 < b - 0.1;
        half(g, R, lod, v, u + (i0 ? 0.07 : 0), u + 3 - (i1 ? 0.07 : 0), { arch: v.orn && low, grille: low });
        if (i1) g.box(v.wall, u + 2.93, 0, zl - 0.02, u + 3.07, YT, zl, { only: 'Z', color: v.wallCol });          // post between the two halves
      }
    }
    if (v.lattice) {
      lattice(g, R, lod, 1, 19, { top: o.top, col: v.latCol });
      for (let k = 0; k < 6; k++) if (R.chance(0.4)) ac(g, R, 1 + k * 3 + R.pick([0.5, 1.7]), 1.07, -0.27);         // units standing on the sill beam, poking through
    }
  }
  if (v.lattice && lod && o.top) { /* closed band is part of the flat panel */ }
  if (o.top) attic(g, lod, v, 0, W, SH);
  g.pop();
}

// shops: glazed fronts between piers, fascia with a sign, steps, a canopy slab over the pavement. plan = shopPlan()
function shopPlan(layout) {
  const R = RNG(900 + layout * 17), bays = layout === 0 ? [[0.5, 6.6], [7.0, 13.0], [13.4, 19.5]] : [[0.5, 9.8], [10.2, 19.5]];
  return bays.map(([a, b], i) => { const big = b - a > 8, dw = big ? 1.8 : R.pick([1.0, 1.0, 1.6]); return { a, b, dw, dm: a + (b - a) * R.pick([0.28, 0.5, 0.72]), sign: R.pick(SHOP_SIGNS), shut: layout === 0 && i === 2, fc: R.pick(FASCIA), awn: R.chance(0.35), frame: hex(R.pick([0x2b2d30, 0xe9e6da, 0x8d9296])) }; });
}
function shopFront(g, R, lod, v, o) {
  const plan = shopPlan(o.layout || 0), flat = lod > 0, HS = 3.9, zb = v.lattice ? -0.2 : 0;
  wall(g, v.wall, 0, W, 0, HS, plan.map((s) => [s.a, s.b, 0, HS]), { flat, rev: 0.4, color: v.wallCol });
  if (v.lattice) { g.box(v.wall, 1, HS, zb - 0.01, 19, GH, zb, { only: 'Z', color: v.wallCol }); ribbed(g, lod, v.wall, v.wallCol, 0, 1, HS, GH); ribbed(g, lod, v.wall, v.wallCol, 19, 20, HS, GH); }
  else g.box(v.wall, 0, HS, -0.01, W, GH, 0, { only: 'Z', color: v.wallCol });
  g.box('concrete', 0, HS, zb, W, HS + 0.15, 1.0, { skip: 'z' });                                       // canopy slab
  for (const s of plan) {
    const zg = lod ? 0.04 : -0.35, dl = s.dm - s.dw / 2, dr = s.dm + s.dw / 2, yg = 2.95;
    g.box('plastic', s.a - 0.15, yg, 0, s.b + 0.15, HS, 0.2, { only: lod ? 'Z' : 'ZyxX', color: s.fc });      // fascia
    const sw = Math.min(s.b - s.a - 0.6, 3.4), su = (s.a + s.b) / 2 - sw / 2, sy = (yg + HS) / 2 - sw / 8, [cu, cv, cu1, cv1] = signUV(s.sign);
    g.quad('sign', [su, sy, 0.21], [su + sw, sy, 0.21], [su + sw, sy + sw / 4, 0.21], [su, sy + sw / 4, 0.21], { uv: [[cu, cv], [cu1, cv], [cu1, cv1], [cu, cv1]] });
    if (s.shut) { g.box('metal_shutter', s.a, 0.3, zg - 0.02, s.b, yg, zg, { only: 'Z', color: [0.85, 0.85, 0.85] }); if (!lod) { g.box('plaster_worn', s.a, 0, zg - 0.05, s.b, 0.3, zg + 0.05, { only: 'ZY', color: PLINTH }); g.box(v.wall, s.a, yg, -0.4, s.b, HS, 0, { only: 'y', color: v.wallCol }); } continue; }
    if (lod) { g.box('glass', s.a, 0.3, zg - 0.02, s.b, yg, zg, { only: 'Z', color: glassTint(R), fit: true }); continue; }
    const zd = zg - 0.12, F = (a, b, c, e, only = 'ZxX') => g.box('frame', a, b, zg, c, e, zg + 0.06, { only, color: s.frame });
    for (const [a, b] of [[s.a, dl], [dr, s.b]]) {
      g.box(R.chance(0.3) ? 'glass_curtain' : 'glass', a, 0.3, zg - 0.02, b, yg, zg, { only: 'Z', color: glassTint(R), fit: true });
      g.box('plaster_worn', a, 0, zg - 0.05, b, 0.3, zg + 0.05, { only: 'ZY', color: PLINTH });
      const n = Math.max(1, Math.round((b - a) / 1.6)); for (let i = 0; i <= n; i++) { const u = Math.min(Math.max(a + (b - a) * i / n, a + 0.035), b - 0.035); F(u - 0.035, 0.3, u + 0.035, yg); }
      F(a, yg - 0.07, b, yg, 'Zy'); F(a, 0.3, b, 0.4, 'ZY');
      if (b - a > 1.4 && R.chance(0.7)) { const pu = a + R.range(0.2, b - a - 1.1), py = R.range(0.9, 1.5); g.box('cloth', pu, py, zg, pu + 0.8, py + 1.1, zg + 0.012, { only: 'Z', color: R.pick(CLOTH) }); }
    }
    g.box('glass', dl, 2.4, zg - 0.02, dr, yg, zg, { only: 'Z', color: glassTint(R), fit: true }); F(dl, 2.4, dr, 2.47, 'ZyY');
    // the door: its own leaf, set back from the shopfront
    g.box('glass', dl, 0.3, zd - 0.02, dr, 2.4, zd, { only: 'Z', color: glassTint(R), fit: true });
    g.box('frame', dl - 0.02, 0.3, zd, dl, 2.4, zg, { only: 'X', color: s.frame }); g.box('frame', dr, 0.3, zd, dr + 0.02, 2.4, zg, { only: 'x', color: s.frame }); g.box('frame', dl, 2.4, zd, dr, 2.42, zg, { only: 'y', color: s.frame });
    const D2 = (a, b, c, e) => g.box('frame', a, b, zd, c, e, zd + 0.04, { only: 'Z', color: s.frame });
    D2(dl, 0.3, dl + 0.07, 2.4); D2(dr - 0.07, 0.3, dr, 2.4); D2(dl, 2.33, dr, 2.4); D2(dl, 0.3, dr, 0.5); if (s.dw > 1.3) D2(s.dm - 0.05, 0.3, s.dm + 0.05, 2.4);
    g.box('steel', (s.dw > 1.3 ? s.dm : dr - 0.07) - 0.16, 1.05, zd + 0.04, (s.dw > 1.3 ? s.dm : dr - 0.07) - 0.12, 1.55, zd + 0.1, { skip: 'z' });
    g.box('concrete', dl - 0.25, 0, zd, dr + 0.25, 0.3, 0.3, { skip: 'yz' }); g.box('concrete', dl - 0.55, 0, 0, dr + 0.55, 0.15, 0.65, { skip: 'yz' });        // steps
    g.box(v.wall, s.a, yg, -0.4, s.b, HS, 0, { only: 'y', color: v.wallCol });
    if (s.awn) { const ac2 = R.pick(CLOTH); g.quad('cloth', [s.a, 2.5, 1.15], [s.b, 2.5, 1.15], [s.b, yg, 0.2], [s.a, yg, 0.2], { color: ac2 }); g.quad('cloth', [s.a, 2.3, 1.15], [s.b, 2.3, 1.15], [s.b, 2.5, 1.15], [s.a, 2.5, 1.15], { color: mulc(ac2, 0.85) }); }
  }
  if (!lod) for (const u of [3.2, 9.4, 16.1]) if (R.chance(0.6)) ac(g, R, u, HS + 0.17, zb);
}

// ---------------------------------------------------------------- yard side
const YWIN = [[1.05, 2.35], [3.8, 5.4], [6.4, 7.6], [12.4, 13.6], [14.6, 16.2], [17.65, 18.95]];
function yard(g, R, lod, v, o) {
  const flat = lod > 0, grd = !!(o.ground || o.shop), y0 = grd ? PL : 0, H = grd ? GH : SH;
  if (grd) { pwall(g, 0, 8, 0.05, [[2.7, 3.4, 0.5, 0.9]], lod); pwall(g, 12, W, 0.05, [[16.6, 17.3, 0.5, 0.9]], lod); }
  g.push(M.translate(0, y0, 0));
  for (const [a, b, k] of [[0, 8, 0], [12, W, 3]]) {
    const ops = YWIN.slice(k, k + 3).map(([p, q]) => [p, q, 0.9, 2.4]);
    wall(g, v.wall, a, b, 0, SH, ops, { flat, rev: 0.22, color: v.wallCol });
    ops.forEach(([p, q], i) => {
      win(g, R, p, q, 0.9, 2.4, lod ? 0.04 : -0.17, { lod, sill: true, grille: grd && R.chance(0.9) });
      if (lod || !R.chance(0.45)) return;
      const beside = (k + i) % 3 !== 2 && R.chance(0.5); ac(g, R, beside ? (k ? p - 0.95 : q + 0.14) : (p + q) / 2 - 0.4, beside ? R.range(0.9, 1.6) : R.range(0.15, 0.28), 0);
    });
  }
  if (!lod) {
    for (const u of [3.07, 5.9, 14.1, 16.93]) joint(g, u - 0.015, 0, u + 0.015, SH);
    joint(g, 0, 0, 0.03, SH); joint(g, 0, 0, 8, 0.03); joint(g, 12, 0, W, 0.03);
    // gas: a riser beside each kitchen stack with a branch into the kitchen
    for (const [u, s] of [[0.55, 1], [19.45, -1]]) { g.bar('pipe_yellow', [u, grd ? 2.55 : 0, 0.07], [u, SH, 0.07], 0.022, 0.022, { seg: 4 }); g.bar('pipe_yellow', [u, 1.95, 0.07], [u + s * 0.5, 1.95, 0.07], 0.016, 0.016, { seg: 4 }); }
    if (grd) { const P = [[0, 0.09], [7.88, 0.09], [7.88, CZ + 0.1], [12.12, CZ + 0.1], [12.12, 0.09], [W, 0.09]]; for (let i = 0; i < 5; i++) g.bar('pipe_yellow', [P[i][0], 2.55, P[i][1]], [P[i + 1][0], 2.55, P[i + 1][1]], 0.028, 0.028, { seg: 5 }); }
    if (R.chance(0.5)) { const [p] = YWIN[R.pick([1, 4])]; g.push(M.mul(M.translate(p - 0.45, 2.55, 0.3), M.rotX(1.15))); g.cyl('metal_paint', 0, 0, 0, 0.09, 0.04, 0.3, { seg: 8, caps: 't', color: [0.8, 0.8, 0.78] }); g.pop(); g.box('metal_dark', p - 0.47, 2.5, 0, p - 0.43, 2.54, 0.3, { skip: 'z' }); }   // satellite dish
  }
  if (o.top) { attic(g, lod, v, 0, 8, SH); attic(g, lod, v, 12, W, SH); }
  g.pop();
  // the stair / lift core, standing 0.7 m proud of the wall
  for (const [u, f] of [[8, 'x'], [12, 'X']]) {
    if (grd) { g.box('plaster_worn', u - 0.05, 0, 0, u + 0.05, PL, CZ + 0.05, { only: f, color: PLINTH }); g.box(v.wall, u, PL, 0, u, H, CZ, { only: f, color: v.wallCol }); }
    else g.box(v.wall, u, 0, 0, u, H, CZ, { only: f, color: v.wallCol });
  }
  g.push(M.translate(0, 0, CZ));
  const sw = grd ? [9.35, 10.65, 3.0, 4.2] : [9.35, 10.65, 0.15, 1.45], ops = grd ? [[9.35, 10.65, 0.3, 2.4], sw] : [sw];
  wall(g, v.wall, 8, 12, 0, H, ops, { flat, rev: 0.25, color: v.wallCol });
  win(g, R, sw[0], sw[1], sw[2], sw[3], lod ? 0.04 : -0.2, { lod, nx: 3, ny: 2, glass: R.chance(0.12) ? 'glass_lit' : 'glass', frameCol: hex(0xcfc9b8) });
  if (!lod) { joint(g, 11.0, 0, 11.03, H); joint(g, 8, y0, 12, y0 + 0.03); }
  if (grd) entrance(g, R, lod);
  g.pop();
  if (grd && !lod) { bench(g, 5.8, 1.05); g.cyl('concrete', 7.75, 1.6, 0, 0.55, 0.2, 0.26, { seg: 6 }); }
}
// entrance in the core front (facade space of the core): steel door at grade, porch, canopy on pipe posts, intercom, lamp
function entrance(g, R, lod) {
  const dc = R.pick(DOOR_COLS), a = 9.35, b = 10.65, dk = mulc(dc, 0.6);
  g.box('metal_paint', a, 0.3, -0.24, b, 2.4, -0.2, { only: 'Z', color: dc });                                             // the door leaf, recessed
  g.box('concrete', 8.5, 0, 0, 11.5, 0.3, 1.7, { skip: 'yz' }); g.box('concrete', 8.2, 0, 0, 11.8, 0.15, 2.05, { skip: 'yz' });
  g.box('concrete', 8.3, 2.7, 0, 11.7, 2.86, 1.9, { skip: 'z' });
  if (lod) return;
  g.box('plaster_worn', 8, 0, 0, 9.2, PL, 0.05, { only: 'ZYX', color: PLINTH }); g.box('plaster_worn', 10.8, 0, 0, 12, PL, 0.05, { only: 'ZYx', color: PLINTH });
  g.box('metal_paint', a + 0.88, 0.3, -0.2, a + 0.92, 2.4, -0.17, { only: 'ZxX', color: dk }); g.box('metal_paint', a, 0.3, -0.2, b, 0.55, -0.185, { only: 'ZY', color: dk });
  g.box('steel', a + 0.72, 1.2, -0.2, a + 0.76, 1.48, -0.12, { skip: 'z' }); g.box('glass', a + 0.22, 1.55, -0.2, a + 0.6, 2.0, -0.19, { only: 'Z' });
  g.box('steel', b + 0.12, 1.25, 0, b + 0.27, 1.52, 0.035, { skip: 'z' }); g.box('metal_dark', b + 0.145, 1.3, 0.035, b + 0.245, 1.42, 0.04, { only: 'Z' });   // intercom panel
  g.box('plastic', 9.65, 2.46, 0, 10.35, 2.63, 0.02, { only: 'ZyxX', color: hex(0x1f4f8f) });                                    // house-number plate
  g.box('lamp_lens', 9.88, 2.6, 0.5, 10.12, 2.7, 0.74, { skip: 'Y' });
  for (const u of [8.45, 11.55]) g.cyl('metal_paint', u, 1.75, 0.3, 2.7, 0.035, 0.035, { seg: 5, color: DARK });
  g.box('planks', 8.25, 1.25, 0.05, 9.15, 1.95, 0.08, { skip: 'z', color: hex(0x8a8f86) }); g.box('frame', 8.32, 1.5, 0.08, 8.6, 1.88, 0.085, { only: 'Z' }); g.box('frame', 8.68, 1.35, 0.08, 9.05, 1.7, 0.085, { only: 'Z', color: hex(0xe8d9a0) });   // notice board
}
function bench(g, u0, z0) {
  for (const u of [u0 + 0.15, u0 + 1.5]) { g.box('concrete', u, 0, z0, u + 0.15, 0.42, z0 + 0.42, { skip: 'yY' }); g.box('metal_dark', u + 0.05, 0.42, z0 - 0.02, u + 0.1, 0.95, z0 + 0.02, { skip: 'yz' }); }
  const pc = hex(0x7a5a40);
  for (let i = 0; i < 3; i++) g.box('planks', u0, 0.42, z0 + 0.02 + i * 0.14, u0 + 1.8, 0.46, z0 + 0.13 + i * 0.14, { color: pc });
  for (let i = 0; i < 2; i++) g.box('planks', u0, 0.64 + i * 0.16, z0 + 0.02, u0 + 1.8, 0.76 + i * 0.16, z0 + 0.06, { skip: 'z', color: pc });
}

// ---------------------------------------------------------------- top: technical slot storey, parapet, roof, machine room
function attic(g, lod, v, a, b, y) {
  const y1 = y + TS + CP - 0.08, ops = []; for (let u = Math.ceil(a) + 0.7; u + 1.6 <= b; u += 3.0) ops.push([u, u + 1.6, y + 0.5, y + 0.86]);
  wall(g, v.wall, a, b, y, y1, lod ? [] : ops, { rev: 0.3, color: v.wallCol });
  for (const [p, q, r, s] of ops) g.box('metal_dark', p, r, lod ? 0.03 : -0.32, q, s, lod ? 0.04 : -0.3, { only: 'Z' });
  if (!lod) g.box('concrete', a, y - 0.04, 0, b, y + 0.1, 0.14, { only: 'ZYy' });
}
function roof(g, R, lod, v) {
  const yT = SH + TS + CP, yR = SH + TS - 0.1, z0 = -D / 2 - CZ, z1 = z0 + 5.0, yM = yR + 2.8;
  g.box('concrete_cracked', -W / 2, yR - 0.02, -D / 2 + 0.3, W / 2, yR, D / 2 - 0.3, { only: 'Y', color: FELT });
  g.box(v.wall, -W / 2, yR, D / 2 - 0.3, W / 2, yT - 0.08, D / 2, { only: 'z', color: v.wallCol }); g.box(v.wall, -W / 2, yR, -D / 2, W / 2, yT - 0.08, -D / 2 + 0.3, { only: 'Z', color: v.wallCol });
  g.box('concrete', -W / 2, yT - 0.08, D / 2 - 0.36, W / 2, yT, D / 2 + 0.08, { skip: 'xX' }); g.box('concrete', -W / 2, yT - 0.08, -D / 2 - 0.08, W / 2, yT, -D / 2 + 0.36, { skip: 'xX' });
  // lift machine room over the core
  g.box(v.wall, -2, SH, z0, 2, yM, z1, { skip: 'yY', color: v.wallCol }); g.box('concrete', -2.15, yM, z0 - 0.15, 2.15, yM + 0.15, z1 + 0.15);
  for (const x of [-6.5, 6.5]) { g.box('concrete', x - 0.5, yR, 0.4, x + 0.5, yR + 0.9, 1.6, { skip: 'yY' }); g.box('concrete', x - 0.62, yR + 0.9, 0.28, x + 0.62, yR + 1.0, 1.72, lod ? { skip: 'y' } : {}); }   // vent stacks
  if (lod) return;
  g.box('metal_paint', -0.3, yR, z1, 0.55, yR + 1.9, z1 + 0.03, { skip: 'z', color: R.pick(DOOR_COLS) });
  g.box('glass', -0.6, yR + 1.3, z0 - 0.02, 0.6, yR + 2.1, z0 - 0.01, { only: 'z' }); g.box('frame', -0.66, yR + 1.24, z0 - 0.04, 0.66, yR + 1.3, z0, { skip: 'Z', color: hex(0xcfc9b8) }); g.box('frame', -0.03, yR + 1.3, z0 - 0.04, 0.03, yR + 2.1, z0, { skip: 'Z', color: hex(0xcfc9b8) });
  g.box('metal_dark', 2, yR + 1.6, z0 + 1.6, 2.03, yR + 2.3, z0 + 2.8, { only: 'XyY' }); g.box('metal_dark', -2.03, yR + 1.6, z0 + 1.6, -2, yR + 2.3, z0 + 2.8, { only: 'xyY' });
  const ax = R.pick([-4.5, 4.2]); g.bar('metal_dark', [ax, yR, -2], [ax, yR + 3.2, -2], 0.03, 0.02, { seg: 4 });
  for (const [h, l] of [[3.1, 0.7], [2.8, 0.55], [2.5, 0.7]]) g.bar('metal_dark', [ax - l, yR + h, -2], [ax + l, yR + h, -2], 0.012, 0.012, { seg: 3 });
}

function level(g, lod, v, o) {
  const R = RNG(o.seed);
  front(g, () => street(g, R, lod, v, o));
  back(g, () => yard(g, R, lod, v, o));
  if (o.top) roof(g, R, lod, v);
}

// ---------------------------------------------------------------- end caps: the gable, 13.5 m wide, facade space centred on u = 0
function endCap(g, lod, v, o) {
  const R = RNG(o.seed), y0 = o.ground ? PL : 0, h = D / 2, flat = lod > 0;
  if (o.ground) pwall(g, -h - 0.05, h + 0.05, 0.05, [[-4.3, -3.6, 0.5, 0.9], [3.6, 4.3, 0.5, 0.9]], lod);
  g.push(M.translate(0, y0, 0));
  const ops = o.window ? [[3.3, 4.5, 0.9, 2.4]] : [];
  wall(g, v.wall, 1.5, h, 0, SH, ops, { flat, rev: 0.22, color: v.wallCol }); g.box(v.wall, -h, 0, -0.01, -1.5, SH, 0, { only: 'Z', color: v.wallCol });
  if (o.window) { win(g, R, 3.3, 4.5, 0.9, 2.4, lod ? 0.04 : -0.17, { lod, sill: true, grille: !!o.ground }); if (!lod && R.chance(0.5)) ac(g, R, 4.7, R.range(0.9, 1.5), 0); }
  // the middle bay carries the feature of each skin
  if (v.orn) ornament(g, R, lod, -1.5, SH, o.style || 0, { win: false });
  else if (v.lattice) ribbed(g, lod, v.wall, v.wallCol, -1.5, 1.5, 0, SH);
  else if (v.wall === 'apt9_wall') {      // white: a recessed stack painted in the loggia colour
    g.box(IN, -1.5, 0, -0.13, 1.5, SH, flat ? 0 : -0.12, { only: 'Z', color: v.inCol });
    if (!lod) { g.box(v.wall, -1.52, 0, -0.12, -1.5, SH, 0, { only: 'X', color: v.wallCol }); g.box(v.wall, 1.5, 0, -0.12, 1.52, SH, 0, { only: 'x', color: v.wallCol }); g.box('concrete', -1.5, 0, -0.12, 1.5, 0.08, 0.02, { only: 'ZY' }); }
  } else { g.box(v.wall, -1.5, 0, -0.01, 1.5, SH, 0, { only: 'Z', color: v.wallCol }); if (!lod) joint(g, -0.015, 0, 0.015, SH); }
  if (!lod) { for (const u of [-h + 3.0, -1.5, 1.5, h - 3.0 + 1.6]) joint(g, u - 0.015, 0, u + 0.015, SH); joint(g, -h, 0, h, 0.03); }
  if (o.top) attic(g, lod, v, -h, h, SH);
  g.pop();
  if (o.top) { const yT = SH + TS + CP; g.box('concrete', -h - 0.08, yT - 0.08, -0.36, h + 0.08, yT, 0.08); g.box(v.wall, -h, SH + TS - 0.1, -0.3, h, yT - 0.08, -0.29, { only: 'z', color: v.wallCol }); }
}

// ---------------------------------------------------------------- registration
const WEIGHT = { apt9band: 4, apt9lattice: 2, apt9orn: 2, apt9white: 2 };
const TINTS = {
  apt9band: { mats: ['apt9_parapet'], tints: [C(0xd6b25e), C(0xd6b25e), C(0xc9a25a), C(0xb8553f), C(0xe0c878)] },
  apt9lattice: { mats: ['apt9_lattice'], tints: [[1, 1, 1], [0.94, 0.93, 0.91], [1.03, 1.0, 0.94]] },
  apt9orn: { mats: ['apt9_wall', 'apt9_parapet'], tints: [C(0xc9a25a), C(0xdcc79a), C(0xd2b070)] },
  apt9white: { mats: ['apt9_loggia'], tints: [C(0x6f9fc0), C(0x7fae8c), C(0xb8553f), C(0x5f8fb8), C(0xd6b25e)] },
};
const yardDoor = [0, -D / 2 - CZ + 0.2, Math.PI, 1.3];
const shopDoors = (layout) => shopPlan(layout).filter((s) => !s.shut).map((s) => [s.dm - W / 2, D / 2 - 0.47, 0, s.dw]);

for (const [f, v] of Object.entries(VAR)) {
  const S = { kind: 'merge', lods: 2 };
  def(f + '_ground', { ...S, size: [W, GH, D], doors: [yardDoor] }, (g, lod) => level(g, lod, v, { ground: true, seed: 11 }));
  def(f + '_shop', { ...S, size: [W, GH, D], doors: [yardDoor, ...shopDoors(0)] }, (g, lod) => level(g, lod, v, { shop: true, layout: 0, seed: 12 }));
  def(f + '_shop_b', { ...S, size: [W, GH, D], doors: [yardDoor, ...shopDoors(1)] }, (g, lod) => level(g, lod, v, { shop: true, layout: 1, seed: 15 }));
  def(f + '_mid_a', { ...S, size: [W, SH, D] }, (g, lod) => level(g, lod, v, { style: 0, seed: 21 }));
  def(f + '_mid_b', { ...S, size: [W, SH, D] }, (g, lod) => level(g, lod, v, { style: 1, seed: 22 }));
  def(f + '_mid_c', { ...S, size: [W, SH, D] }, (g, lod) => level(g, lod, v, { style: 2, seed: 23 }));
  def(f + '_top', { ...S, size: [W, SH + TS + CP, D] }, (g, lod) => level(g, lod, v, { top: true, style: 1, seed: 31 }));
  def(f + '_end_ground', { ...S, size: [D, GH, 0.3] }, (g, lod) => endCap(g, lod, v, { ground: true, window: true, style: 2, seed: 41 }));
  def(f + '_end_mid', { ...S, size: [D, SH, 0.3] }, (g, lod) => endCap(g, lod, v, { window: true, style: 0, seed: 42 }));
  def(f + '_end_top', { ...S, size: [D, SH + TS + CP, 0.3] }, (g, lod) => endCap(g, lod, v, { top: true, window: true, style: 1, seed: 43 }));
  defFamily(f, {
    type: 'block', use: { struct: ['BLOCK'], levels: [6, 10], weight: WEIGHT[f] }, section: W, depth: D, storey: SH, groundH: GH,
    ground: [f + '_ground'], shop: [f + '_shop', f + '_shop_b'], mid: [f + '_mid_a', f + '_mid_b', f + '_mid_c'], top: [f + '_top'],
    end: { ground: f + '_end_ground', mid: f + '_end_mid', top: f + '_end_top' },
    tints: TINTS[f].tints, tintMats: TINTS[f].mats,
  });
}
