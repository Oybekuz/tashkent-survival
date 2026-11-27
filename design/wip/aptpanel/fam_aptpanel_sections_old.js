// 4-5 storey panel blocks and early 2-3 storey blocks (families B, F).
//
// B  panel walk-ups, 1959-80s: SECTION modules 14.5 x 12 m, 3.0 m per storey, plinth 1.0 m. Five storey-high panels per side
//    (3.2 / 2.6 / 2.9 / 2.6 / 3.2 m) with recessed joints and a slightly different paint tone on every panel.
//      aptpanelw  painted white / grey panels, green plinth, shallow projecting balconies with steel-bar parapets, thin roof eave
//      aptpanelc  cream pebble-dash panels, dark red plinth, half-recessed loggias with tiled parapets, plain parapet roof
//    front (+z) = street: windows, one balcony stack per flat, shops in the ground level on main streets
//    back  (-z) = yard: the entrance under a concrete canopy, the stair-window strip above it, kitchens and the gas pipe
// F  "stalinka" 2-3 storey blocks, 1940s-50s: sections 16 x 13.5 m, 3.6 m per storey, see the second half of the file.
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { wall, windowUnit, grille, acUnit, pickGlass, glassTint, FRAME_COLS, WALL_COLS, CLOTH, DOOR_COLS } from './bld.js';
import { signUV, signIndex } from '../w/kitcanvas.js';

defMaterial('aptpanel_paint', { tex: 'painted_plaster_wall', tile: 3.0 });                              // painted panel, tinted per building
defMaterial('aptpanel_pebble', { tex: 'gravel_floor', tile: 1.3, color: [1.22, 1.42, 1.9] });           // pebble-dash panel face
defMaterial('aptpanel_tile', { tex: 'floor_tiles_06', tile: 0.3, color: [1.5, 1.5, 1.5] });             // small facing tile (parapets, shop steps)
defMaterial('aptpanel_stucco', { tex: 'painted_plaster_wall', tile: 3.0 });                             // stalinka render, tinted per building
defMaterial('aptpanel_roof', { tex: 'corrugated_iron_02', tile: 1.4, color: [2.3, 2.3, 2.3] });         // sheet-metal roofing (tint with vertex colour)

const grey = (v) => [v, v, v];
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const sideF = (g, w, d, fn) => { g.push(M.translate(-w / 2, 0, d / 2)); fn(); g.pop(); };
const sideB = (g, w, d, fn) => { g.push(M.mul(M.translate(w / 2, 0, -d / 2), M.rotY(Math.PI))); fn(); g.pop(); };
const SHOP_SIGNS = ['NON', 'DORIXONA', 'OZIQ-OVQAT', 'SARTAROSH', 'GO\'SHT', 'MEVA-SABZAVOT', 'KAFE', 'TELEFON', 'KIYIM', 'POYABZAL', 'GULLAR', 'XO\'JALIK MOLLARI', 'TIKUVCHILIK', 'SOMSA', '24 SOAT', 'KITOBLAR'].map(signIndex);
const FASCIA = [0x2b2d30, 0x2b2d30, 0x33363a, 0x8a2a22, 0x2f6b4a, 0x1f4f8f, 0xc9641e, 0xe9e6dc].map(hex);
const FELT = [0.62, 0.61, 0.58], JOINT = [0.34, 0.32, 0.3], RUST = hex(0x7a5540), PIPE = grey(0.42);

// ---------------------------------------------------------------------------------------------------------------- shared pieces
// Things tenants hang outside a window: a sheet-metal sun visor, or a laundry rack on two brackets.
function visor(g, R, u0, u1, y, z = 0) {
  const c = R.pick([grey(0.75), grey(0.6), hex(0x8b9096), hex(0x7a5a48), hex(0x9fb0b8)]), d = R.range(0.4, 0.6), a = u0 - 0.12, b = u1 + 0.12;
  g.quad('metal_corrugated', [a, y, z + d], [b, y, z + d], [b, y + 0.22, z], [a, y + 0.22, z], { color: c, double: true });
  g.tri('metal_corrugated', [a, y, z + d], [a, y + 0.22, z], [a, y, z], { color: c, double: true }); g.tri('metal_corrugated', [b, y, z + d], [b, y, z], [b, y + 0.22, z], { color: c, double: true });
}
function laundry(g, R, u0, u1, y, z0, z1, n = 2) {
  for (const u of [u0, u1]) g.box('metal_dark', u - 0.012, y - 0.012, z0, u + 0.012, y + 0.012, z1, { skip: 'z' });
  for (let i = 0; i < n; i++) {
    const z = z1 - 0.03 - i * (z1 - z0 - 0.1) / Math.max(1, n - 1 || 1) * (n > 1 ? 1 : 0); g.box('rubber', u0, y - 0.004, z - 0.004, u1, y + 0.004, z + 0.004, { only: 'ZY' });
    let u = u0 + R.range(0.03, 0.2); while (u < u1 - 0.3) { const w = R.range(0.22, 0.55), hh = R.range(0.35, 0.8); if (R.chance(0.7)) g.quad('cloth', [u, y - hh, z], [u + w, y - hh, z + R.range(-0.03, 0.03)], [u + w, y, z], [u, y, z], { color: R.pick(CLOTH), double: true }); u += w + R.range(0.03, 0.2); }
  }
}
// Frame bar grid in the plane z (front faces +z): verticals at us, horizontals at ys, thickness t, depth dz.
function frameGrid(g, us, ys, z, t, col, dz = 0.045) {
  const u0 = us[0], u1 = us[us.length - 1], y0 = ys[0], y1 = ys[ys.length - 1];
  us.forEach((u, i) => { const a = i === 0 ? u : i === us.length - 1 ? u - t : u - t / 2; g.box('frame', a, y0, z, a + t, y1, z + dz, { skip: 'zyY', color: col }); });
  ys.forEach((y, i) => { const a = i === 0 ? y : i === ys.length - 1 ? y - t : y - t / 2; g.box('frame', u0, a, z, u1, a + t, z + dz, { skip: 'zxX', color: col }); });
}
// Rain pipe down a facade from y1 to y0 at u (z = wall plane), with a kick-out at the foot.
function downpipe(g, u, y0, y1, o = {}) {
  const c = o.color || PIPE, z = 0.1;
  g.cyl('metal_paint', u, z, y0 + (o.foot ? 0.35 : 0), y1, 0.055, 0.055, { seg: 6, color: c });
  if (o.foot) g.bar('metal_paint', [u, y0 + 0.35, z], [u, y0 + 0.12, z + 0.3], 0.055, 0.055, { seg: 6, color: c });
  if (o.head) { g.box('metal_paint', u - 0.13, y1 - 0.02, 0.0, u + 0.13, y1 + 0.2, 0.26, { skip: 'z', color: c }); }
  for (let y = y0 + 0.9; y < y1 - 0.2; y += 1.5) g.box('metal_dark', u - 0.07, y, 0, u + 0.07, y + 0.03, 0.17, { skip: 'z' });
}

// Balcony or loggia with what the tenants did to it. Slab u0..u1, floor at y0, projecting o.dep in front of the wall plane.
//   o.par 'bars' (steel frame and flat bars) | 'solid' (concrete panel faced with o.parMat / o.parCol)
//   o.rec   depth of the recess behind the wall plane (0 = plain projecting balcony); the recess itself is cut by the caller's wall()
//   o.kind  'open' | 'glazed' | 'brick' | 'cage' (default: drawn from the seed); o.roof = thin slab / sheet over the top one
function balc(g, seed, u0, u1, y0, o) {
  const R = RNG(seed), lod = o.lod || 0, d = o.dep, h = o.h || 3.0, hp = o.hp || 1.0, yt = y0 + h - 0.16, w = u1 - u0;
  const r = R(); const kind = o.kind || (r < 0.5 ? 'glazed' : r < 0.64 ? 'brick' : r < 0.86 ? 'open' : 'cage');
  const pc = o.parCol || R.pick([0x9fb0b8, 0x7f9a86, 0xb8a078, 0x8a6a5a, 0xc8c8c0, 0x6f8fa8, 0xd8d4c8].map(hex));
  if (d > 0.01) g.box('concrete', u0, y0 - 0.14, 0, u1, y0, d, { skip: 'z' });                                              // slab
  if (o.roof) g.box('concrete', u0 - 0.04, y0 + h - 0.11, 0, u1 + 0.04, y0 + h - 0.03, d + 0.08, { skip: 'z' });
  if (o.rec) {
    // back wall of the loggia: balcony door and window, painted by the tenant
    const ua = o.ra, ub = o.rb, ya = y0 + 0.04, yb = y0 + (o.rh || 2.6), ic = R.pick(WALL_COLS), dl = R.chance(0.5), da = dl ? ua + 0.3 : ub - 1.05, wa = dl ? ua + 1.25 : ua + 0.3, wb = dl ? ub - 0.3 : ub - 1.25;
    if (lod) { g.box('plaster', ua, ya, 0.002, ub, yb, 0.004, { only: 'Z', color: mulc(ic, 0.42) }); }
    else {
      g.push(M.translate(0, 0, -o.rec));
      wall(g, 'plaster', ua, ub, ya, yb, [[da, da + 0.75, ya, ya + 2.1], [wa, wb, ya + 0.85, ya + 2.1]], { rev: 0.1, color: ic });
      windowUnit(g, R, da, da + 0.75, ya, ya + 2.1, -0.06, { plain: true }); windowUnit(g, R, wa, wb, ya + 0.85, ya + 2.1, -0.06, {});
      g.pop();
    }
  }
  const sides = d > 0.15;
  if (kind === 'brick') {
    // rebuilt as a room: brick or rendered block wall up to the slab above, an ordinary window
    const mat = R.pick(['brick_red', 'brick_yellow_b', 'brick_yellow', 'plaster_worn']); const yb = yt + (o.roof ? 0.05 : 0.02);
    g.box(mat, u0, y0, 0, u1, yb, d, { skip: sides ? 'zyY' : 'zyYxX' });
    const w0 = u0 + R.range(0.45, 0.7), w1 = u1 - R.range(0.45, 0.7), s0 = y0 + 1.0, s1 = y0 + 2.25;
    g.box(pickGlass(R), w0, s0, d, w1, s1, d + 0.012, { only: 'Z', color: glassTint(R), fit: true });
    if (!lod) { frameGrid(g, [w0, (w0 + w1) / 2, w1], [s0, s1], d + 0.012, 0.06, R.pick(FRAME_COLS), 0.035); g.box('concrete', w0 - 0.05, s0 - 0.05, d, w1 + 0.05, s0, d + 0.07, { skip: 'z' }); if (R.chance(0.5)) acUnit(g, R, u0 + 0.1, y0 + 0.15, d); }
    return;
  }
  // ---- parapet
  const clad = o.par === 'bars' && (kind === 'glazed' ? R.chance(0.8) : R.chance(0.35));              // sheet fixed behind / over the bars
  if (o.par === 'solid') {
    g.box(o.parMat, u0, y0, d - 0.1, u1, y0 + hp, d, { skip: sides ? 'y' : 'yxX', color: o.parCol });
    if (sides) { g.box(o.parMat, u0, y0, 0, u0 + 0.1, y0 + hp, d - 0.1, { skip: 'yzZ', color: o.parCol }); g.box(o.parMat, u1 - 0.1, y0, 0, u1, y0 + hp, d - 0.1, { skip: 'yzZ', color: o.parCol }); }
    if (!lod) g.box('concrete', u0 - 0.02, y0 + hp, d - 0.13, u1 + 0.02, y0 + hp + 0.05, d + 0.03, { skip: 'z' });
  } else if (lod || clad) {
    const mat = R.chance(0.5) ? 'metal_corrugated' : 'plaster';
    g.box(mat, u0, y0 + 0.05, d - 0.035, u1, y0 + hp, d, { skip: 'y', color: pc });
    if (sides) { g.box(mat, u0, y0 + 0.05, 0, u0 + 0.035, y0 + hp, d - 0.035, { skip: 'yzZ', color: pc }); g.box(mat, u1 - 0.035, y0 + 0.05, 0, u1, y0 + hp, d - 0.035, { skip: 'yzZ', color: pc }); }
  }
  if (o.par === 'bars' && !lod) {
    const rc = clad ? mulc(pc, 0.7) : R.pick([grey(0.08), hex(0x5a6a72), hex(0x6b3a30), grey(0.75)]);
    for (const y of [y0 + 0.07, y0 + hp]) { g.box('metal_paint', u0, y - 0.02, d - 0.02, u1, y + 0.02, d + 0.02, { skip: 'xX', color: rc }); if (sides) for (const u of [u0, u1 - 0.04]) g.box('metal_paint', u, y - 0.02, 0, u + 0.04, y + 0.02, d - 0.02, { skip: 'zZ', color: rc }); }
    for (const u of [u0, u1 - 0.04]) g.box('metal_paint', u, y0, d - 0.02, u + 0.04, y0 + hp, d + 0.02, { skip: 'yY', color: rc });
    if (!clad) {
      const n = Math.round(w / 0.13); for (let i = 1; i < n; i++) { const u = u0 + w * i / n; g.box('metal_paint', u - 0.02, y0 + 0.09, d - 0.004, u + 0.02, y0 + hp - 0.02, d + 0.004, { only: 'Zz', color: rc }); }
      if (sides) for (let i = 1; i < 4; i++) for (const u of [u0 + 0.02, u1 - 0.02]) g.box('metal_paint', u - 0.004, y0 + 0.09, d * i / 4 - 0.02, u + 0.004, y0 + hp - 0.02, d * i / 4 + 0.02, { only: 'xX', color: rc });
    }
  }
  if (kind === 'open') {
    if (lod) return;
    if (R.chance(0.75)) laundry(g, R, u0 + 0.1, u1 - 0.1, y0 + h - 0.75, Math.min(0, d - 0.5), d - 0.08, 2);
    if (R.chance(0.5)) { const a = u0 + R.range(0.15, w - 0.9); g.box('planks', a, y0, Math.max(d - 0.5, 0.02), a + 0.7, y0 + R.range(1.2, 1.7), d - 0.12, { skip: 'y', color: hex(R.pick([0xb09a78, 0x8f8f86, 0x9aa7a0])) }); }      // old cupboard
    if (R.chance(0.35)) g.box('plastic', u0 + 0.3, y0 + hp + 0.05, d - 0.02, u1 - 0.3, y0 + hp + 0.2, d + 0.14, { color: hex(R.pick([0x6b4a3a, 0x3f5a45, 0x8a8f94])) });                     // flower box
    return;
  }
  if (kind === 'cage') {
    // steel grille from the parapet to the slab above (ground and first floors mostly)
    const c = R.chance(0.5) ? grey(0.85) : grey(0.05), yb = y0 + hp;
    if (lod) return;
    for (const y of [yb + 0.04, (yb + yt) / 2, yt - 0.03]) g.box('metal_paint', u0, y - 0.012, d - 0.012, u1, y + 0.012, d + 0.012, { skip: 'xX', color: c });
    const n = Math.round(w / 0.16); for (let i = 0; i <= n; i++) { const u = u0 + 0.01 + (w - 0.02) * i / n; g.box('metal_paint', u - 0.008, yb, d - 0.008, u + 0.008, yt, d + 0.008, { only: 'ZxX', color: c }); }
    if (sides) for (const u of [u0 + 0.01, u1 - 0.01]) for (let i = 1; i < 4; i++) g.box('metal_paint', u - 0.008, yb, d * i / 4 - 0.008, u + 0.008, yt, d * i / 4 + 0.008, { only: 'xXZ', color: c });
    if (R.chance(0.6)) laundry(g, R, u0 + 0.12, u1 - 0.12, yt - 0.5, Math.min(0, d - 0.5), d - 0.1, 1);
    return;
  }
  // ---- glazed in: a grid of small panes on the front and the two sides
  const yb = y0 + hp + (o.par === 'solid' ? 0.05 : 0), fc = R.pick(FRAME_COLS), t = R.pick([0.045, 0.06, 0.075]), n = Math.max(2, Math.round(w / R.pick([0.55, 0.7, 0.9]))), zg = d - 0.045;
  const us = []; for (let i = 0; i <= n; i++) us.push(u0 + w * i / n);
  for (let i = 0; i < n; i++) {
    const q = R(); const mat = q < 0.05 ? 'planks' : q < 0.09 ? 'metal_corrugated' : pickGlass(R, 0.05); const col = mat === 'planks' ? hex(R.pick([0xb09a78, 0x8f8f86, 0xc4b494])) : glassTint(R);
    g.box(mat, us[i], yb, zg - 0.02, us[i + 1], yt, zg, { only: 'Z', color: col, fit: true });
  }
  if (sides) for (const s of [0, 1]) { const u = s ? u1 - 0.045 : u0 + 0.025; g.box(pickGlass(R, 0.03), u, yb, 0, u + 0.02, yt, zg, { only: s ? 'X' : 'x', color: glassTint(R), fit: true }); }
  if (lod) return;
  const tr = R.chance(0.7) ? yb + (yt - yb) * R.pick([0.66, 0.74]) : 0;
  frameGrid(g, us, tr ? [yb, tr, yt] : [yb, yt], zg, t, fc);
  if (sides) for (const s of [0, 1]) { const u = s ? u1 - 0.045 : u0; for (const y of [yb, yt - t]) g.box('frame', u, y, 0, u + 0.045, y + t, zg, { skip: 'zZ', color: fc }); }
  if (R.chance(0.3)) laundry(g, R, u0 + 0.1, u1 - 0.1, y0 + hp - 0.12, d, d + 0.45, 2);                 // rack hung outside the glazing
}

// Converted shop front in an existing window opening u0..u1: the sill is cut down to the floor (fy). kind 'door' | 'window' | 'shut'.
// Returns nothing; the opening itself is cut by the caller. Glass plane at z.
function shopOpening(g, R, u0, u1, fy, h, z, kind, lod, fc) {
  if (kind === 'shut') { g.box('metal_shutter', u0, fy, z + 0.04, u1, fy + h, z + 0.06, { only: 'Z', color: R.pick([grey(0.9), grey(0.6), hex(0x8a9aa8)]) }); if (!lod) g.box('metal_paint', u0, fy + h - 0.22, z + 0.06, u1, fy + h, z + 0.2, { skip: 'z', color: grey(0.5) }); return; }
  const gt = glassTint(R);
  if (kind === 'door') {
    // glazed door leaf in an aluminium frame, fanlight above
    g.box('glass', u0, fy, z - 0.02, u1, fy + h, z, { only: 'Z', color: gt, fit: true });
    if (lod) return;
    frameGrid(g, [u0, u1], [fy, fy + 2.08, fy + h], z, 0.07, fc, 0.06);
    g.box('frame', u0 + 0.07, fy, z + 0.01, u0 + 0.16, fy + 2.08, z + 0.05, { skip: 'z', color: fc }); g.box('frame', u1 - 0.16, fy, z + 0.01, u1 - 0.07, fy + 2.08, z + 0.05, { skip: 'z', color: fc });
    g.box('frame', u0 + 0.16, fy, z + 0.01, u1 - 0.16, fy + 0.22, z + 0.05, { skip: 'zxX', color: fc }); g.box('frame', u0 + 0.16, fy + 1.0, z + 0.01, u1 - 0.16, fy + 1.08, z + 0.05, { skip: 'zxX', color: fc });
    g.box('steel', u1 - 0.2, fy + 0.85, z + 0.05, u1 - 0.17, fy + 1.3, z + 0.11);                                             // pull handle
    return;
  }
  g.box(R.chance(0.3) ? 'glass_curtain' : 'glass', u0, fy + 0.35, z - 0.02, u1, fy + h, z, { only: 'Z', color: gt, fit: true });
  g.box('plaster_beige', u0, fy, z - 0.02, u1, fy + 0.35, z + 0.03, { only: 'ZY', color: mulc(fc, 0.8) });
  if (lod) return;
  frameGrid(g, [u0, (u0 + u1) / 2, u1], [fy + 0.35, fy + h - 0.45, fy + h], z, 0.06, fc, 0.05);
  if (R.chance(0.6)) { const a = u0 + 0.12, c = hex(R.pick([0xd8402c, 0xe8c23c, 0x2f7fb8, 0xf2f2ee])); g.box('plastic', a, fy + 1.0, z + 0.002, a + 0.5, fy + 1.7, z + 0.006, { only: 'Z', color: c }); }           // poster in the window
}
// Porch of a converted shop: landing at the door (level fy) and steps down to the pavement. dir: 0 = straight out, -1 / +1 = along the wall.
function shopPorch(g, R, uc, fy, dir, lod, tc) {
  const n = Math.round(fy / 0.167), rise = fy / n, go = 0.3, lw = 1.1, ld = 1.25, sc = mulc(tc, 0.85), rail = (a, b) => g.bar('steel', a, b, 0.022, 0.022, { seg: 5 });
  if (lod) { g.box('concrete', uc - lw, 0, 0, uc + lw, fy, ld, { skip: 'yz', color: sc }); if (dir) g.box('concrete', dir > 0 ? uc + lw : uc - lw - n * go * 0.5, 0, 0, dir > 0 ? uc + lw + n * go * 0.5 : uc - lw, fy * 0.5, ld, { skip: 'yz', color: sc }); else g.box('concrete', uc - lw, 0, ld, uc + lw, fy * 0.5, ld + n * go * 0.5, { skip: 'yz', color: sc }); return; }
  g.box('concrete', uc - lw, 0, 0, uc + lw, fy - 0.03, ld, { skip: 'yzY', color: sc }); g.box('aptpanel_tile', uc - lw - 0.02, fy - 0.03, 0, uc + lw + 0.02, fy, ld + 0.02, { skip: 'z', color: tc });
  for (let i = 1; i < n; i++) {
    const y1 = fy - i * rise;
    if (dir === 0) g.box('aptpanel_tile', uc - lw + 0.1, 0, ld + (i - 1) * go, uc + lw - 0.1, y1, ld + i * go, { skip: 'yz', color: tc });
    else { const a = uc + dir * (lw + (i - 1) * go), b = uc + dir * (lw + i * go); g.box('aptpanel_tile', Math.min(a, b), 0, 0, Math.max(a, b), y1, ld, { skip: 'yz' + (dir > 0 ? 'x' : 'X'), color: tc }); }
  }
  // handrails: posts and two pipes
  const hr = 0.95;
  if (dir === 0) {
    for (const s of [-1, 1]) { const u = uc + s * (lw - 0.06), ze = ld + (n - 1) * go; rail([u, fy, 0.08], [u, fy + hr, 0.08]); rail([u, fy, ld], [u, fy + hr, ld]); rail([u, 0, ze], [u, hr, ze]); rail([u, fy + hr, 0.08], [u, fy + hr, ld]); rail([u, fy + hr, ld], [u, hr, ze]); rail([u, fy + hr * 0.5, ld], [u, hr * 0.5, ze]); rail([u, fy + hr * 0.5, 0.08], [u, fy + hr * 0.5, ld]); }
  } else {
    const z = ld - 0.06, ua = uc - dir * (lw - 0.06), ub = uc + dir * lw, ue = uc + dir * (lw + (n - 1) * go);
    rail([ua, fy, z], [ua, fy + hr, z]); rail([ub, fy, z], [ub, fy + hr, z]); rail([ue, 0, z], [ue, hr, z]); rail([ua, fy + hr, z], [ub, fy + hr, z]); rail([ub, fy + hr, z], [ue, hr, z]); rail([ua, fy + hr * 0.5, z], [ub, fy + hr * 0.5, z]); rail([ub, fy + hr * 0.5, z], [ue, hr * 0.5, z]);
    rail([ua, fy, 0.08], [ua, fy + hr, 0.08]); rail([ua, fy + hr, 0.08], [ua, fy + hr, z]);
  }
}
// Fascia band with a sign and a small canopy over the door.
function shopFascia(g, R, u0, u1, y0, y1, sign, col, lod) {
  g.box('plaster_beige', u0, y0, 0, u1, y1, 0.14, { skip: 'z', color: col });
  const hgt = Math.min(y1 - y0 - 0.12, (u1 - u0 - 0.4) / 4), sw = hgt * 4, su = (u0 + u1) / 2 - sw / 2, sy = (y0 + y1) / 2 - hgt / 2; const [a, b, c, d] = signUV(sign);
  g.quad('sign', [su, sy, 0.147], [su + sw, sy, 0.147], [su + sw, sy + hgt, 0.147], [su, sy + hgt, 0.147], { uv: [[a, b], [c, b], [c, d], [a, d]] });
  if (!lod) { g.box('metal_paint', u0, y1, 0, u1, y1 + 0.03, 0.18, { skip: 'z', color: grey(0.6) }); }
}
function doorCanopy(g, R, uc, y, col) {
  const w = 0.95, d = 1.15;
  g.box('metal_paint', uc - w, y, 0, uc + w, y + 0.07, d, { skip: 'z', color: col });
  for (const s of [-1, 1]) g.bar('steel', [uc + s * (w - 0.08), y + 0.07, d - 0.12], [uc + s * (w - 0.08), y + 0.62, 0.03], 0.012, 0.012, { seg: 4 });
}
// Projecting pharmacy cross
function pharmacyCross(g, u, y) {
  g.box('plastic', u - 0.03, y, 0, u + 0.03, y + 0.6, 0.66, { color: grey(0.95) }); g.box('metal_dark', u - 0.02, y + 0.27, 0, u + 0.02, y + 0.33, 0.06);
  for (const s of [-1, 1]) { const x = u + s * 0.032; g.box('plastic', x - 0.002, y + 0.22, 0.14, x + 0.002, y + 0.38, 0.58, { only: s > 0 ? 'X' : 'x', color: hex(0x1d8a54) }); g.box('plastic', x - 0.002, y + 0.08, 0.28, x + 0.002, y + 0.52, 0.44, { only: s > 0 ? 'X' : 'x', color: hex(0x1d8a54) }); }
}

// ================================================================================================================ B: panel blocks
const W = 14.5, D = 12, SH = 3.0, PL = 1.0, REV = 0.22, J = 0.04;
const BX = [0, 3.2, 5.8, 8.7, 11.3, 14.5];                    // panel joints along a section
const SKINS = {
  w: { mat: 'aptpanel_paint', plinth: hex(0x3d5a4c), tone: [0.9, 1.04], balc: 'proj', accent: [hex(0x8fa9b4), hex(0xb9c2c0), hex(0x9fb0a0)], eave: 0.32, par: 0.35, hut: 'plaster_worn' },
  c: { mat: 'aptpanel_pebble', plinth: hex(0x6b3a30), tone: [0.88, 1.06], balc: 'loggia', accent: [hex(0xa8503c), hex(0xb4b7ba), hex(0xd6b25e)], eave: 0, par: 0.6, hut: 'brick_yellow_b' },
};

// One storey of panels u = bx[0]..bx[n] between y0 and y1. ops[i] = openings cut in panel i (null = the caller draws that panel);
// o.revs[i] overrides the reveal depth. Every panel gets its own paint tone; joints are dark strips set back behind the face.
function panelWall(g, R, S, bx, y0, y1, ops, o = {}) {
  const n = bx.length - 1;
  if (o.flat) { g.box(S.mat, bx[0], y0, -0.01, bx[n], y1, 0, { only: 'Z', color: grey(0.97) }); return; }
  for (let i = 0; i < n; i++) {
    const c = grey(R.range(S.tone[0], S.tone[1]));
    if (ops[i] === null) continue;
    wall(g, S.mat, bx[i] + J / 2, bx[i + 1] - J / 2, y0 + J, y1, ops[i] || [], { rev: (o.revs && o.revs[i]) || REV, color: c });
    joints(g, bx[i], bx[i + 1], y0, y1);
  }
}
function joints(g, a, b, y0, y1, l = true, r = true) {
  g.box('concrete', a, y0, -0.03, b, y0 + J, -0.012, { only: 'Z', color: JOINT });
  if (l) g.box('concrete', a, y0 + J, -0.03, a + J / 2, y1, -0.012, { only: 'Z', color: JOINT });
  if (r) g.box('concrete', b - J / 2, y0 + J, -0.03, b, y1, -0.012, { only: 'Z', color: JOINT });
}
function plinth(g, R, u0, u1, lod, col, vents) {
  g.box('plaster_worn', u0, 0, -0.01, u1, PL, 0.035, { only: 'ZY', color: col });
  if (!lod && vents) for (const u of vents) { g.box('metal_dark', u - 0.22, 0.38, 0.03, u + 0.22, 0.66, 0.04, { only: 'Z' }); g.box('concrete', u - 0.26, 0.34, 0.03, u + 0.26, 0.38, 0.07, { skip: 'z' }); for (const k of [-0.1, 0.1]) g.box('metal_paint', u + k - 0.01, 0.38, 0.04, u + k + 0.01, 0.66, 0.05, { only: 'Z', color: mulc(col, 0.6) }); }
}
// plain flat window in a panel with what hangs around it
function pWindow(g, R, op, lod, o = {}) {
  windowUnit(g, R, op[0], op[1], op[2], op[3], lod ? 0.005 : -REV + 0.05, { lod, sill: !lod, grille: o.grille && !lod && R.chance(0.85) });
  if (lod || o.bare) return;
  const q = R();
  if (q < (o.top ? 0.45 : 0.16)) visor(g, R, op[0], op[1], op[3] + 0.04);
  else if (q < 0.3 && !o.grille) laundry(g, R, op[0] + 0.05, op[1] - 0.05, op[2] - 0.1, 0, 0.5, 2);
  if (R.chance(o.ac ?? 0.5)) acUnit(g, R, op[0] + R.range(-0.35, op[1] - op[0] - 0.55), o.acy ?? R.range(0.1, 0.27), 0);
}

function pStreet(g, R, lod, o, S) {
  // one residential storey on the street side, floor at y = 0
  const flat = lod > 0, ops = [[], [[3.85, 5.15, 0.9, 2.4]], [[6.5, 8.0, 0.9, 2.4]], [[9.35, 10.65, 0.9, 2.4]], []], revs = [], after = [];
  const wopt = { grille: o.ground, top: o.top };
  for (const i of [1, 2, 3]) after.push(() => pWindow(g, R, ops[i][0], lod, wopt));
  [0, 4].forEach((bay, k) => {
    const a = BX[bay], mir = bay === 4, seed = o.seed * 97 + k * 13 + 5, X = (u) => (mir ? a + 3.2 - u : a + u), sp = (u0, u1) => (mir ? [X(u1), X(u0)] : [X(u0), X(u1)]);
    if (S.balc === 'proj') {
      if (o.ground) { const [w0, w1] = sp(0.85, 2.35); ops[bay] = [[w0, w1, 0.9, 2.4]]; after.push(() => pWindow(g, R, ops[bay][0], lod, wopt)); return; }
      const [d0, d1] = sp(0.55, 1.3), [w0, w1] = sp(1.5, 2.75), [b0, b1] = sp(0.22, 3.0);
      ops[bay] = [[d0, d1, J, 2.3], [w0, w1, 0.9, 2.3]];
      after.push(() => { const z = lod ? 0.005 : -REV + 0.05; windowUnit(g, R, d0, d1, J, 2.3, z, { lod, plain: true }); windowUnit(g, R, w0, w1, 0.9, 2.3, z, { lod }); balc(g, seed, b0, b1, 0, { lod, dep: 0.75, par: 'bars', roof: o.top }); });
    } else {
      const [r0, r1] = sp(0.32, 2.88), [b0, b1] = sp(0.2, 3.0);
      ops[bay] = [[r0, r1, J, 2.62]]; revs[bay] = 0.8;
      after.push(() => balc(g, seed, b0, b1, 0, { lod, dep: 0.45, rec: 0.8, ra: r0, rb: r1, rh: 2.62, par: 'solid', parMat: 'aptpanel_tile', parCol: S.accent[o.acc ?? 0], kind: o.ground ? (RNG(seed)() < 0.6 ? 'cage' : 'glazed') : undefined }));
    }
  });
  panelWall(g, R, S, BX, 0, SH, ops, { flat, revs });
  after.forEach((f) => f());
}

// Ground level turned into shops: each window opening is cut down to the floor as a door or a display window, the wall is clad
// and painted by each tenant, a fascia band runs above, porches with steps lead up from the pavement (the floor is PL above it).
function pShops(g, R, lod, o, S) {
  const flat = lod > 0, V = o.variant, fy = PL, H = 2.35;
  // [first bay, last bay, [kind per bay], porch at bay index, porch direction]
  const shops = V === 0 ? [[0, 1, ['window', 'door'], 1, -1], [2, 2, ['home'], -1, 0], [3, 4, ['door', 'window'], 3, 1]] : [[0, 0, ['shut'], -1, 0], [1, 2, ['door', 'window'], 1, 0], [3, 4, ['window', 'door'], 4, -1]];
  const cu = [1.6, 4.5, 7.25, 10.0, 12.9], hw = [0.85, 0.65, 0.75, 0.65, 0.85];
  g.box('plaster_worn', 0, 0, -0.01, W, PL, 0.035, { only: 'ZY', color: S.plinth });
  shops.forEach(([b0, b1, kinds, pb, dir], si) => {
    const home = kinds[0] === 'home', col = R.pick(FASCIA), wc = home ? null : hex(R.pick([0xe9e6dc, 0xd8d2c0, 0xcfd6d8, 0xe6d9b8, 0x9aa3a8])), fc = hex(R.pick([0x2b2d30, 0xe9e6da, 0x5a6a72, 0x7a4a2a])), sign = R.pick(SHOP_SIGNS);
    for (let b = b0; b <= b1; b++) {
      const kind = kinds[b - b0], a = cu[b] - hw[b], c = cu[b] + hw[b];
      if (home) { const op = [a, c, PL + 0.9, PL + 2.4]; if (flat) g.box(S.mat, BX[b], PL, -0.01, BX[b + 1], PL + SH, 0, { only: 'Z', color: grey(0.97) }); else { wall(g, S.mat, BX[b] + J / 2, BX[b + 1] - J / 2, PL + J, PL + SH, [op], { rev: REV, color: grey(R.range(S.tone[0], S.tone[1])) }); joints(g, BX[b], BX[b + 1], PL, PL + SH); } pWindow(g, R, op, lod, { grille: true, acy: PL + 0.2 }); continue; }
      const op = [a, c, kind === 'window' ? fy + 0.02 : fy, fy + H];
      if (flat) g.box('plaster_beige', BX[b], PL, -0.01, BX[b + 1], PL + 3.02, 0, { only: 'Z', color: wc }); else wall(g, 'plaster_beige', BX[b], BX[b + 1], PL, PL + 3.02, [op], { rev: REV, color: wc });
      shopOpening(g, R, a, c, fy, H, flat ? 0.005 : -REV + 0.05, kind, lod, fc);
      if (!lod && kind === 'window' && R.chance(0.6)) acUnit(g, R, c + 0.05, fy + 1.3, 0);
    }
    if (home) return;
    const u0 = BX[b0] + (b0 === 0 ? 0 : 0.03), u1 = BX[b1 + 1] - (b1 === 4 ? 0 : 0.03);
    shopFascia(g, R, u0, u1, PL + 2.5, PL + SH - 0.02, sign, col, lod);
    if (pb >= 0) { const tc = hex(R.pick([0x8a5a4c, 0x9a9690, 0x6b6460, 0xa8763c])); shopPorch(g, R, cu[pb], fy, dir, lod, tc); if (!lod) doorCanopy(g, R, cu[pb], fy + H + 0.03, R.chance(0.5) ? col : grey(0.75)); }
    if (!lod && sign === signIndex('DORIXONA')) pharmacyCross(g, u0 + 0.25, PL + 2.6);
  });
  if (!lod) g.box('rubber', 0, PL + SH - 0.012, 0.01, W, PL + SH + 0.012, 0.035, { only: 'ZYy' });            // cable bundle along the first-floor line
}
const SHOP_DOORS = [[[4.5], [10.0]], [[4.5], [12.9]]].map((v) => v.map(([u]) => [u - W / 2, D / 2, 0, 1.2]));

function pYard(g, R, lod, o, S) {
  // yard side of one module, in module coordinates (the ground module starts at the pavement)
  const flat = lod > 0, y0 = o.ground ? PL : 0, top = y0 + SH, sa = 6.55, sb = 7.95, sd = 0.2, c = 7.25;
  if (o.ground) { plinth(g, R, 0, 5.8, lod, S.plinth, [1.6, 4.5]); plinth(g, R, 8.7, W, lod, S.plinth, [10.0, 12.9]); for (const [a, b] of [[5.8, sa], [sb, 8.7]]) g.box('plaster_worn', a, 0, -0.01, b, PL, 0.035, { only: 'ZY' + (a === sb ? 'x' : 'X'), color: S.plinth }); }
  g.push(M.translate(0, y0, 0));
  const ops = [[[0.85, 2.35, 0.9, 2.4]], [[3.9, 5.1, 0.9, 2.4]], null, [[9.4, 10.6, 0.9, 2.4]], [[12.15, 13.65, 0.9, 2.4]]];
  if (flat) g.box(S.mat, 0, 0, -0.01, W, SH, 0, { only: 'Z', color: grey(0.97) });
  else {
    panelWall(g, R, S, BX, 0, SH, ops, {});
    const tc = grey(R.range(S.tone[0], S.tone[1]));
    g.box(S.mat, BX[2] + J / 2, J, -0.01, sa, SH, 0, { only: 'Z', color: tc }); g.box(S.mat, sb, J, -0.01, BX[3] - J / 2, SH, 0, { only: 'Z', color: tc });
    joints(g, BX[2], sa, 0, SH, true, false); joints(g, sb, BX[3], 0, SH, false, true);
  }
  for (const i of [0, 1, 3, 4]) pWindow(g, R, ops[i][0], lod, { grille: o.ground, top: o.top, ac: 0.45 });
  g.pop();
  // ---- stair strip: a recessed band of landing windows and painted spandrels above the entrance
  const yb = 0, zg = flat ? 0.004 : -sd + 0.03, ac = S.accent[o.acc ?? 0];
  if (!flat) { g.box(S.mat, sa - 0.02, yb, -sd, sa, top, 0, { only: 'X', color: grey(0.9) }); g.box(S.mat, sb, yb, -sd, sb + 0.02, top, 0, { only: 'x', color: grey(0.9) }); }
  const glass = (a, b) => { g.box('glass', sa, a, zg - 0.02, sb, b, zg, { only: 'Z', color: grey(0.8), fit: true }); if (!lod) { for (const u of [sa, c - 0.03, sb - 0.06]) g.box('frame', u, a, zg, u + 0.06, b, zg + 0.045, { skip: 'zyY', color: grey(0.85) }); } };
  const span = (a, b) => g.box('plaster', sa, a, zg - 0.02, sb, b, zg + (flat ? 0 : 0.03), { only: 'ZYy', color: ac });
  const bar = (y) => { if (!lod) g.box('frame', sa, y - 0.035, zg, sb, y + 0.035, zg + 0.05, { skip: 'zxX', color: grey(0.85) }); };
  if (o.ground) {
    span(2.2, y0 + 2.15); glass(y0 + 2.15, top); bar(y0 + 2.15);
    entrancePanel(g, R, c, sa, sb, -sd, lod, S);
  } else if (o.top) { glass(0, 0.45); bar(0.45); span(0.45, top); }
  else { glass(0, 0.45); bar(0.45); span(0.45, 2.15); bar(2.15); glass(2.15, top); }
  // ---- pipes: rain pipe at the section joint, yellow gas main along the ground storey with a riser to every kitchen stack
  if (!lod) {
    downpipe(g, 0.3, 0, top, { foot: o.ground, head: o.top });
    const gz = 0.09, gy = PL + 2.78;
    if (o.ground) { g.bar('pipe_yellow', [0, gy, gz], [W, gy, gz], 0.03, 0.03, { seg: 5 }); for (const u of [5.5, 9.0]) g.bar('pipe_yellow', [u, gy, gz], [u, top, gz], 0.02, 0.02, { seg: 4 }); }
    else for (const u of [5.5, 9.0]) { const yt = o.top ? 1.5 : top; g.bar('pipe_yellow', [u, 0, gz], [u, yt, gz], 0.02, 0.02, { seg: 4 }); g.bar('pipe_yellow', [u, 1.5, gz], [u + (u < c ? -0.25 : 0.25), 1.5, gz], 0.015, 0.015, { seg: 4 }); }
  }
}
// The entrance: steel door in the stair strip, porch slab, concrete canopy on a slatted side screen and a pipe post, bench, lamp.
function entrancePanel(g, R, c, sa, sb, z, lod, S) {
  const dc = R.pick(DOOR_COLS), y = 0.15;
  g.box('metal_paint', sa, y, z - 0.02, sb, 2.2, z + 0.02, { only: 'Z', color: mulc(dc, 0.8) });
  g.box('concrete', c - 1.5, 0, 0, c + 1.5, y, 1.7, { skip: 'yz' });                                                // porch slab
  g.box('concrete', c - 1.45, 2.45, 0, c + 1.45, 2.6, 1.75, { skip: 'z' });                                         // canopy
  if (lod) return;
  g.box('metal_paint', c - 0.55, y, z + 0.02, c + 0.4, 2.1, z + 0.06, { skip: 'z', color: dc });                    // the leaf
  for (const yy of [0.75, 1.45]) g.box('metal_paint', c - 0.5, y + yy, z + 0.06, c + 0.35, y + yy + 0.04, z + 0.075, { skip: 'z', color: mulc(dc, 0.7) });
  g.box('steel', c + 0.26, 1.1, z + 0.06, c + 0.3, 1.32, z + 0.13); g.box('steel', c + 0.47, 1.25, z + 0.02, c + 0.6, 1.45, z + 0.05);      // handle, code lock
  g.box('concrete', c - 1.45, 2.6, 1.63, c + 1.45, 2.7, 1.75, { skip: 'y' }); g.box('concrete_cracked', c - 1.45, 2.6, 0, c + 1.45, 2.61, 1.63, { only: 'Y', color: FELT });
  for (const zz of [0.35, 0.8, 1.25]) g.box('concrete', c - 1.42, y, zz, c - 1.3, 2.45, zz + 0.28, { skip: 'yY' });      // slatted screen
  g.cyl('metal_paint', c + 1.3, 1.6, y, 2.45, 0.04, 0.04, { seg: 6, color: grey(0.3) });
  g.box('lamp_lens', c - 0.12, 2.28, z + 0.02, c + 0.12, 2.4, z + 0.12);                                             // lamp over the door
  g.box('plastic', sb + 0.12, 1.75, 0, sb + 0.55, 2.0, 0.015, { only: 'ZxXyY', color: hex(0x2f5f93) }); g.box('plastic', sb + 0.16, 1.82, 0.015, sb + 0.51, 1.93, 0.017, { only: 'Z', color: grey(0.95) });   // house number plate
  g.box('planks', sb + 0.75, 0.42, 0.1, sb + 2.25, 0.47, 0.5, { color: hex(0x8a7a5a) }); for (const u of [sb + 0.9, sb + 2.0]) g.box('concrete', u, 0, 0.14, u + 0.1, 0.42, 0.46, { skip: 'yY' });          // bench
  g.box('planks', sa - 0.95, 1.2, 0, sa - 0.2, 1.95, 0.03, { only: 'ZxXyY', color: hex(0x6f6a5a) });                 // notice board
  for (let i = 0; i < 3; i++) g.box('plastic', sa - 0.9 + i * 0.24, 1.3 + R.range(0, 0.3), 0.03, sa - 0.9 + i * 0.24 + 0.18, 1.3 + R.range(0.32, 0.55), 0.032, { only: 'Z', color: grey(R.range(0.8, 1)) });
}

function pRoof(g, R, lod, o, S) {
  // flat roof: thin eave slab or plain top, parapet with coping, felt, the stair-head hut over the stairwell, vent blocks, old aerials
  const top = SH, ph = S.par, e = S.eave, x0 = -W / 2, x1 = W / 2;
  if (e) g.box('concrete', x0, top - 0.1, -D / 2 - e, x1, top + 0.03, D / 2 + e, { skip: 'xX' });
  for (const s of [1, -1]) {
    const za = s > 0 ? D / 2 - 0.25 : -D / 2, zb = za + 0.25;
    g.box(S.mat, x0, top, za, x1, top + ph, zb, { skip: 'xXyY', color: grey(0.95) });
    g.box('concrete', x0, top + ph, za - 0.05, x1, top + ph + 0.06, zb + 0.05, { skip: 'xX' });
    if (!lod && !e) for (let i = 0; i < 5; i++) { const u = x0 + (BX[i] + BX[i + 1]) / 2; g.box('metal_dark', u - 0.3, top + 0.12, s > 0 ? zb : za - 0.004, u + 0.3, top + 0.24, s > 0 ? zb + 0.004 : za, { only: s > 0 ? 'Z' : 'z' }); }     // attic vents
    if (!lod) for (let i = 0; i <= 5; i++) { const u = x0 + BX[i], a = Math.max(x0, u - J / 2), b = Math.min(x1, u + J / 2); g.box('concrete', a, top + 0.03, s > 0 ? zb : za - 0.003, b, top + ph, s > 0 ? zb + 0.003 : za, { only: s > 0 ? 'Z' : 'z', color: JOINT }); }
  }
  g.box('concrete_cracked', x0, top + 0.02, -D / 2 + 0.25, x1, top + 0.05, D / 2 - 0.25, { only: 'Y', color: FELT });
  // stair-head hut 3.0 x 2.5 x 2.2 over the stairwell (yard side)
  const hz0 = -D / 2 + 0.45, hz1 = hz0 + 2.5, hy = top + 2.2;
  g.box(S.hut, -1.5, top, hz0, 1.5, hy, hz1, { skip: 'yY' }); g.box('concrete', -1.65, hy, hz0 - 0.15, 1.65, hy + 0.12, hz1 + 0.15);
  if (!lod) {
    g.box('metal_paint', 0.3, top + 0.1, hz1, 1.1, top + 1.85, hz1 + 0.03, { skip: 'z', color: RUST }); g.box('glass', -1.0, top + 1.2, hz1, -0.3, top + 1.75, hz1 + 0.01, { only: 'Z', color: grey(0.6), fit: true });
    for (const x of [-4.4, 4.4]) { g.box('concrete', x - 0.6, top, 0.6, x + 0.6, top + 1.0, 1.5, { skip: 'yY' }); g.box('concrete', x - 0.7, top + 1.0, 0.5, x + 0.7, top + 1.08, 1.6); g.box('metal_dark', x - 0.4, top + 0.65, 1.5, x + 0.4, top + 0.85, 1.505, { only: 'Z' }); }
    // collective TV aerial on the hut and a tenant's dish at the parapet
    const ax = R.range(-1.0, 1.0), az = hz0 + 1.2, col = grey(0.35); g.cyl('metal_paint', ax, az, hy + 0.12, hy + 3.0, 0.02, 0.02, { seg: 4, color: col });
    for (const [yy, hw] of [[2.9, 0.55], [2.6, 0.7], [2.3, 0.4]]) g.box('metal_paint', ax - hw, hy + yy, az - 0.01, ax + hw, hy + yy + 0.02, az + 0.01, { color: col });
    g.bar('metal_paint', [ax, hy + 2.0, az], [ax + 1.4, hy + 0.12, az + 0.9], 0.005, 0.005, { seg: 3, color: col }); g.bar('metal_paint', [ax, hy + 2.0, az], [ax - 1.4, hy + 0.12, az - 0.9], 0.005, 0.005, { seg: 3, color: col });
    const dx = R.range(-5, 5); g.push(M.mul(M.translate(dx, top + ph + 0.5, D / 2 - 0.1), M.rotX(Math.PI / 2 - 0.5))); g.cyl('metal_paint', 0, 0, 0, 0.1, 0.36, 0.3, { seg: 8, caps: 't', color: grey(0.85) }); g.pop(); g.cyl('metal_paint', dx, D / 2 - 0.12, top + ph, top + ph + 0.5, 0.015, 0.015, { seg: 4, color: col });
  } else for (const x of [-4.4, 4.4]) g.box('concrete', x - 0.6, top, 0.6, x + 0.6, top + 1.0, 1.5, { skip: 'y' });
}

function pLevel(g, lod, o) {
  const S = SKINS[o.skin], R = RNG(o.seed), y0 = o.ground ? PL : 0;
  sideF(g, W, D, () => {
    if (o.shop) { pShops(g, R, lod, o, S); return; }
    if (o.ground) plinth(g, R, 0, W, lod, S.plinth, [1.6, 4.5, 7.25, 10.0, 12.9]);
    g.push(M.translate(0, y0, 0)); pStreet(g, R, lod, o, S); g.pop();
  });
  sideB(g, W, D, () => pYard(g, RNG(o.seed + 500), lod, o, S));
  if (o.top) pRoof(g, RNG(o.seed + 900), lod, o, S);
}

// End cap: the gable wall, 12 m = four panels, in facade space centred on u = 0. Blind except for one window column (o.window).
function pEnd(g, lod, o) {
  const S = SKINS[o.skin], R = RNG(o.seed), y0 = o.ground ? PL : 0, top = y0 + SH, bx = [-6, -3, 0, 3, 6];
  if (o.ground) plinth(g, R, -D / 2, D / 2, lod, S.plinth, [-4.5, 1.5]);
  const op = [0.8, 2.2, y0 + 0.9, y0 + 2.4], ops = [[], [], o.window ? [op] : [], []];
  g.push(M.translate(0, y0, 0)); panelWall(g, R, S, bx, 0, SH, ops.map((a) => a.map((q) => [q[0], q[1], q[2] - y0, q[3] - y0])), { flat: lod > 0 }); g.pop();
  if (o.window) pWindow(g, R, op, lod, { grille: o.ground, ac: 0.6, acy: y0 + R.range(0.1, 0.27) });
  if (!lod && !o.top && R.chance(0.5)) acUnit(g, R, -2.4, y0 + 1.2, 0);
  if (o.top) {
    const ph = S.par, e = S.eave;
    if (e) g.box('concrete', -D / 2 - e, top - 0.1, -0.3, D / 2 + e, top + 0.03, e);
    g.box(S.mat, -D / 2, top, -0.25, D / 2, top + ph, 0, { skip: 'yY', color: grey(0.95) }); g.box('concrete', -D / 2 - 0.05, top + ph, -0.3, D / 2 + 0.05, top + ph + 0.06, 0.05);
    if (!lod) for (const u of bx) g.box('concrete', Math.max(-D / 2, u - J / 2), top + 0.03, 0, Math.min(D / 2, u + J / 2), top + ph, 0.003, { only: 'Z', color: JOINT });
  }
}

for (const skin of ['w', 'c']) {
  const f = 'aptpanel' + skin, P = { kind: 'merge', lods: 2 }, gs = [W, PL + SH, D], ms = [W, SH, D], yardDoor = [0, -D / 2, Math.PI, 1.0];
  def(f + '_ground', { ...P, size: gs, doors: [yardDoor] }, (g, lod) => pLevel(g, lod, { skin, ground: true, seed: 11, acc: 0 }));
  def(f + '_ground_shop', { ...P, size: gs, doors: [yardDoor, ...SHOP_DOORS[0]] }, (g, lod) => pLevel(g, lod, { skin, ground: true, shop: true, variant: 0, seed: 12, acc: 0 }));
  def(f + '_ground_shop_b', { ...P, size: gs, doors: [yardDoor, ...SHOP_DOORS[1]] }, (g, lod) => pLevel(g, lod, { skin, ground: true, shop: true, variant: 1, seed: 15, acc: 0 }));
  def(f + '_mid_a', { ...P, size: ms }, (g, lod) => pLevel(g, lod, { skin, seed: 21, acc: 0 }));
  def(f + '_mid_b', { ...P, size: ms }, (g, lod) => pLevel(g, lod, { skin, seed: 22, acc: 0 }));
  def(f + '_mid_c', { ...P, size: ms }, (g, lod) => pLevel(g, lod, { skin, seed: 23, acc: 0 }));
  def(f + '_top', { ...P, size: [W, SH + SKINS[skin].par + 0.06, D] }, (g, lod) => pLevel(g, lod, { skin, top: true, seed: 31, acc: 0 }));
  def(f + '_end_ground', { ...P, size: [D, PL + SH, 0.3] }, (g, lod) => pEnd(g, lod, { skin, ground: true, window: skin === 'w', seed: 41 }));
  def(f + '_end_mid', { ...P, size: [D, SH, 0.3] }, (g, lod) => pEnd(g, lod, { skin, window: skin === 'w', seed: 42 }));
  def(f + '_end_top', { ...P, size: [D, SH + SKINS[skin].par + 0.06, 0.3] }, (g, lod) => pEnd(g, lod, { skin, top: true, window: skin === 'w', seed: 43 }));
  defFamily(f, {
    type: 'block', use: { struct: ['BLOCK'], levels: [3, 5], weight: 2 }, section: W, depth: D, storey: SH, groundH: PL + SH,
    ground: [f + '_ground'], shop: [f + '_ground_shop', f + '_ground_shop_b'], mid: [f + '_mid_a', f + '_mid_b', f + '_mid_c'], top: [f + '_top'],
    end: { ground: f + '_end_ground', mid: f + '_end_mid', top: f + '_end_top' },
    tintMats: [SKINS[skin].mat],
    tints: skin === 'w' ? [0xe6e4de, 0xcfcfcb, 0xe4dcc0, 0xd9dcd6].map((c) => hex(c).map((v) => v * 1.6)) : [[1, 1, 1], [1.06, 1.0, 0.9], [0.93, 0.94, 0.96], [1.04, 0.96, 0.84]],
  });
}
