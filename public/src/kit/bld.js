// Shared facade pieces for building parts. Everything here works in "facade space": the wall lies in the plane z = 0 and faces +z,
// u runs along +x, y is up. Put a facade in place with g.push(...) / g.at(...) before calling these (see fam_apt4.js).
import { hex } from './geo.js';

export const FRAME_COLS = [0xe9e6da, 0xd8d2c0, 0xf3f2ec, 0xe9e6da, 0x5c4028, 0x4f7797, 0x55705a, 0xcfc9b8].map(hex);      // window frames: white PVC, old paint
export const WALL_COLS = [0xe8e2d0, 0xd9e2e4, 0xcfdccb, 0xeadfc4, 0xbfd3de, 0xe6d3bf].map(hex);                           // painted loggia interiors
export const CLOTH = [0xb8382e, 0xe8e4d8, 0x2f5f93, 0xd9b23a, 0x3f7a55, 0xe6e6e6, 0x7a4a7a, 0xd98a9a].map(hex);           // laundry
export const DOOR_COLS = [0x6f7478, 0x3d5a7a, 0x5a3a28, 0x7a2a22, 0x2f4a3a].map(hex);
export const ROOF_COLS = [0x8c4a44, 0x3f8a5a, 0x8b9096, 0x6b6f74, 0x7a5a48].map(hex);                                     // sheet-metal roofs: red, green, grey
export const AC_COLS = [0xffffff, 0xe8e2d2, 0xd6d0c0, 0xf2efe6].map(hex);
const grey = (v) => [v, v, v];

// Wall u0..u1 x y0..y1 with rectangular openings [[a0, a1, b0, b1], ...] (u range, y range). Openings may be stacked in one column
// (same a0, a1) but columns must not overlap. o.rev = reveal depth (0.25); o.flat = no reveal (far detail); o.color.
export function wall(g, mat, u0, u1, y0, y1, openings = [], o = {}) {
  const rev = o.rev ?? 0.25, color = o.color;
  if (o.flat || !openings.length) { g.box(mat, u0, y0, -0.01, u1, y1, 0, { only: 'Z', color }); return; }
  const cols = new Map();
  for (const op of openings) { const k = op[0].toFixed(3) + ':' + op[1].toFixed(3); if (!cols.has(k)) cols.set(k, []); cols.get(k).push(op); }
  const list = [...cols.values()].sort((a, b) => a[0][0] - b[0][0]); let u = u0;
  for (const ops of list) {
    const a0 = ops[0][0], a1 = ops[0][1]; ops.sort((p, q) => p[2] - q[2]);
    if (a0 > u + 1e-4) g.box(mat, u, y0, -0.01, a0, y1, 0, { only: 'Z', color });
    let y = y0;
    for (const [, , b0, b1] of ops) {
      if (b0 > y + 1e-4) g.box(mat, a0, y, -0.01, a1, b0, 0, { only: 'Z', color });
      g.box(mat, a0 - 0.02, b0, -rev, a0, b1, 0, { only: 'X', color }); g.box(mat, a1, b0, -rev, a1 + 0.02, b1, 0, { only: 'x', color });       // jambs
      g.box(mat, a0, b1, -rev, a1, b1 + 0.02, 0, { only: 'y', color }); g.box(mat, a0, b0 - 0.02, -rev, a1, b0, 0, { only: 'Y', color });       // head, sill
      y = b1;
    }
    if (y1 > y + 1e-4) g.box(mat, a0, y, -0.01, a1, y1, 0, { only: 'Z', color });
    u = a1;
  }
  if (u1 > u + 1e-4) g.box(mat, u, y0, -0.01, u1, y1, 0, { only: 'Z', color });
}

// Which glass a window gets: dark room, net curtain, or one of the few that are lit at night while the power lasts.
// Window glass. Inside assemble() the room behind each wall is known: GLASS.lit = true / false says whether its light is on
// (null outside a building, e.g. kit previews: then a random share is lit). One R() call either way, so layouts stay the same.
export const GLASS = { lit: null };
export function pickGlass(R, litChance = 0.07) { const r = R(); if (GLASS.lit !== null) return GLASS.lit ? 'glass_lit' : r < 0.5 ? 'glass_curtain' : 'glass'; return r < litChance ? 'glass_lit' : r < 0.5 ? 'glass_curtain' : 'glass'; }
export function glassTint(R) { const v = R.range(0.55, 1.0); return [v, v, v * R.range(0.95, 1.05)]; }

// One window in an opening u0..u1 x y0..y1; z = glass plane (normally -reveal + 0.05).
// o.frameCol, o.t frame thickness, o.plain (no mullions), o.split (mullion position 0..1), o.grille (steel bars in front),
// o.lod (1 = glass only), o.glass (material name), o.sill (projecting sill under the opening, drawn at z = 0)
export function windowUnit(g, R, u0, u1, y0, y1, z, o = {}) {
  const gk = o.glass || pickGlass(R, o.lit ?? 0.07);
  g.box(gk, u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: glassTint(R), fit: true });
  if (o.lod) return;
  const fc = o.frameCol || R.pick(FRAME_COLS), t = o.t ?? 0.065;
  const f = (a, b, c, d) => g.box('frame', a, b, z, c, d, z + 0.055, { skip: 'z', color: fc });
  f(u0, y0, u0 + t, y1); f(u1 - t, y0, u1, y1); f(u0 + t, y0, u1 - t, y0 + t); f(u0 + t, y1 - t, u1 - t, y1);
  if (!o.plain) {
    const um = u0 + (u1 - u0) * (o.split ?? R.pick([0.5, 0.36, 0.64])); f(um - t / 2, y0 + t, um + t / 2, y1 - t);
    if (R.chance(0.75)) { const yt = y1 - (y1 - y0) * 0.27; if (R.chance(0.5)) f(u0 + t, yt - t / 2, um - t / 2, yt + t / 2); else f(um + t / 2, yt - t / 2, u1 - t, yt + t / 2); }
  }
  if (o.sill) g.box('concrete', u0 - 0.06, y0 - 0.06, -0.02, u1 + 0.06, y0, 0.07, { skip: 'z' });
  if (o.grille) grille(g, R, u0, u1, y0, y1, 0.02, o.grille === true ? R.pick(['bars', 'diamond', 'sun']) : o.grille);
}

// Steel window grille in front of an opening, at z. kind: 'bars' | 'diamond' | 'sun'.
export function grille(g, R, u0, u1, y0, y1, z, kind = 'bars') {
  const c = R.chance(0.5) ? grey(0.9) : grey(0.03), r = 0.011, w = u1 - u0, h = y1 - y0, bar = (a, b) => g.bar('metal_paint', a, b, r, r, { seg: 4, color: c });
  bar([u0, y0, z], [u1, y0, z]); bar([u0, y1, z], [u1, y1, z]); bar([u0, y0, z], [u0, y1, z]); bar([u1, y0, z], [u1, y1, z]);
  if (kind === 'bars') { const n = Math.max(3, Math.round(w / 0.16)); for (let i = 1; i < n; i++) bar([u0 + w * i / n, y0, z], [u0 + w * i / n, y1, z]); bar([u0, y0 + h / 2, z], [u1, y0 + h / 2, z]); }
  else if (kind === 'diamond') { const n = Math.max(2, Math.round(w / 0.4)); for (let i = 0; i < n; i++) { const a = u0 + w * i / n, b = u0 + w * (i + 1) / n, m = (a + b) / 2; bar([a, y0 + h / 2, z], [m, y1, z]); bar([m, y1, z], [b, y0 + h / 2, z]); bar([b, y0 + h / 2, z], [m, y0, z]); bar([m, y0, z], [a, y0 + h / 2, z]); } }
  else { const cx = (u0 + u1) / 2; for (let i = 0; i <= 8; i++) { const a = Math.PI * i / 8; const dx = Math.cos(a), dy = Math.sin(a); const s = Math.min(dx ? (w / 2) / Math.abs(dx) : 1e9, dy ? h / dy : 1e9); bar([cx, y0, z], [cx + dx * s, y0 + dy * s, z]); } }
}

// Outdoor air-conditioner unit hung on the wall: box 0.8 x 0.55 x 0.3 with its lower-left corner at (u, y), wall plane at z.
export function acUnit(g, R, u, y, z = 0, lod = 0) {
  g.box('ac_unit', u, y, z + 0.06, u + 0.8, y + 0.55, z + 0.36, { fit: true, color: R.pick(AC_COLS) });
  if (lod) return;
  g.box('metal_dark', u + 0.08, y - 0.04, z, u + 0.12, y, z + 0.36); g.box('metal_dark', u + 0.68, y - 0.04, z, u + 0.72, y, z + 0.36);
  g.box('rubber', u + 0.74, y - R.range(0.6, 2.2), z + 0.02, u + 0.765, y + 0.2, z + 0.045);            // drain hose
}

// Projecting balcony: slab u0..u1, 1.0 m deep (o.depth), floor at y0, storey height o.h (3.0). Tenants finish them differently:
// o.kind 'open' | 'glazed' | 'brick' | 'random' (70 % glazed, 15 % bricked in, 15 % open with laundry). o.wall = facade material behind.
export function balcony(g, R, u0, u1, y0, o = {}) {
  const d = o.depth ?? 1.0, h = o.h ?? 3.0, hp = 1.0, lod = o.lod || 0; let kind = o.kind || 'random';
  if (kind === 'random') { const r = R(); kind = r < 0.7 ? 'glazed' : r < 0.85 ? 'brick' : 'open'; }
  g.box('concrete', u0, y0 - 0.14, 0, u1, y0, d, { skip: 'z' });                                                   // slab
  if (kind === 'brick') {            // rebuilt as a brick box with an ordinary window
    const mat = R.chance(0.5) ? 'brick_red' : 'brick_yellow_b';
    g.box(mat, u0, y0, 0, u1, y0 + h - 0.35, d, { skip: 'zyY' }); g.box('metal_corrugated', u0 - 0.05, y0 + h - 0.35, 0, u1 + 0.05, y0 + h - 0.29, d + 0.08, { color: grey(0.8) });
    const w0 = u0 + 0.5, w1 = u1 - 0.5; g.box('glass', w0, y0 + 1.0, d, w1, y0 + 2.2, d + 0.012, { only: 'Z', color: glassTint(R), fit: true });
    if (!lod) { const fc = R.pick(FRAME_COLS); for (const [a, b, c, e] of [[w0, y0 + 1.0, w0 + 0.06, y0 + 2.2], [w1 - 0.06, y0 + 1.0, w1, y0 + 2.2], [w0, y0 + 1.0, w1, y0 + 1.06], [w0, y0 + 2.14, w1, y0 + 2.2], [(w0 + w1) / 2 - 0.03, y0 + 1.0, (w0 + w1) / 2 + 0.03, y0 + 2.2]]) g.box('frame', a, b, d + 0.012, c, e, d + 0.05, { skip: 'z', color: fc }); }
    return;
  }
  // parapet: corrugated sheet, flat bars or painted panel
  const pk = R.pick(['sheet', 'sheet', 'panel', 'bars']); const pc = R.pick([0x9fb0b8, 0x7f9a86, 0xb8a078, 0x8a6a5a, 0xc8c8c0, 0x6f8fa8].map(hex));
  if (pk === 'bars' && !lod) {
    for (const [a, b] of [[[u0, y0 + hp, d], [u1, y0 + hp, d]], [[u0, y0 + hp, 0], [u0, y0 + hp, d]], [[u1, y0 + hp, 0], [u1, y0 + hp, d]]]) g.bar('metal_paint', a, b, 0.02, 0.02, { seg: 4, color: pc });
    const n = Math.round((u1 - u0) / 0.14); for (let i = 0; i <= n; i++) g.box('metal_paint', u0 + (u1 - u0) * i / n - 0.008, y0, d - 0.016, u0 + (u1 - u0) * i / n + 0.008, y0 + hp, d, { color: pc });
  } else {
    const mat = pk === 'panel' ? 'plaster' : 'metal_corrugated';
    g.box(mat, u0, y0 + 0.06, d - 0.04, u1, y0 + hp, d, { skip: 'y', color: pc }); g.box(mat, u0, y0 + 0.06, 0, u0 + 0.04, y0 + hp, d - 0.04, { skip: 'yzZ', color: pc }); g.box(mat, u1 - 0.04, y0 + 0.06, 0, u1, y0 + hp, d - 0.04, { skip: 'yzZ', color: pc });
  }
  if (kind === 'open') {
    if (lod) return;
    const yl = y0 + h - 0.6; g.box('rubber', u0, yl, d - 0.3, u1, yl + 0.012, d - 0.288);                      // washing line
    let u = u0 + 0.15; while (u < u1 - 0.5) { const w = R.range(0.25, 0.6), hh = R.range(0.4, 0.9); if (R.chance(0.75)) g.quad('cloth', [u, yl - hh, d - 0.294], [u + w, yl - hh, d - 0.294 + R.range(-0.04, 0.04)], [u + w, yl, d - 0.294], [u, yl, d - 0.294], { color: R.pick(CLOTH), double: true }); u += w + R.range(0.03, 0.25); }
    return;
  }
  // glazed in: frame grid of small panes on the front and the two sides, a thin roof at the slab above
  const yb = y0 + hp, yt = y0 + h - 0.14, fc = R.pick(FRAME_COLS), t = R.pick([0.05, 0.065, 0.08]); const n = R.pick([3, 4, 4, 5]);
  const pane = (a, b, face) => {
    const r = R(); const mat = r < 0.06 ? 'planks' : r < 0.1 ? 'metal_corrugated' : pickGlass(R); const col = mat === 'planks' ? hex(R.pick([0xb09a78, 0x8f8f86, 0xc4b494])) : glassTint(R);
    if (face === 'Z') g.box(mat, a, yb, d - 0.05, b, yt, d - 0.03, { only: 'Z', color: col, fit: true });
    else g.box(mat, face === 'x' ? u0 + 0.03 : u1 - 0.05, yb, a, face === 'x' ? u0 + 0.05 : u1 - 0.03, yt, b, { only: face, color: col, fit: true });
  };
  for (let i = 0; i < n; i++) pane(u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n, 'Z');
  pane(0, d - 0.03, 'x'); pane(0, d - 0.03, 'X');
  if (lod) return;
  const f = (a, b, c, e) => g.box('frame', a, b, d - 0.03, c, e, d + 0.01, { skip: 'z', color: fc });
  f(u0, yb, u1, yb + t); f(u0, yt - t, u1, yt); for (let i = 0; i <= n; i++) { const u = Math.min(Math.max(u0 + (u1 - u0) * i / n, u0 + t / 2), u1 - t / 2); f(u - t / 2, yb + t, u + t / 2, yt - t); }
  if (R.chance(0.7)) { const ytr = yb + (yt - yb) * R.pick([0.68, 0.74]); f(u0, ytr - t / 2, u1, ytr + t / 2); }
}

// Entrance of a Soviet block: recessed steel door, concrete steps, flat canopy on two pipe posts. Centre u, ground y0 = top of the steps.
export function entrance(g, R, u, y0, o = {}) {
  const w = o.w ?? 1.3, hd = 2.1, lod = o.lod || 0, dc = R.pick(DOOR_COLS);
  g.box('metal_paint', u - w / 2, y0, -0.2, u + w / 2, y0 + hd, -0.16, { only: 'Z', color: dc });
  if (!lod) { g.box('metal_paint', u - 0.02, y0, -0.16, u + 0.02, y0 + hd, -0.13, { color: dc.map((v) => v * 0.7) }); g.box('steel', u + 0.12, y0 + 0.95, -0.16, u + 0.16, y0 + 1.15, -0.1); }
  const n = Math.max(1, Math.round(y0 / 0.17)); for (let i = 0; i < n; i++) g.box('concrete', u - w / 2 - 0.5, y0 - (i + 1) * (y0 / n), 0, u + w / 2 + 0.5, y0 - i * (y0 / n), 0.6 + i * 0.3, { skip: 'yz' });
  g.box('concrete', u - 1.2, y0 + 2.45, 0, u + 1.2, y0 + 2.6, 1.5);                                                   // canopy
  if (!lod) for (const s of [-1, 1]) g.cyl('metal_paint', u + s * 1.1, 1.4, 0, y0 + 2.45, 0.035, 0.035, { seg: 5, color: grey(0.25) });
}
