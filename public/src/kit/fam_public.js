// Public and office buildings on the construction grid: polyclinics and hospitals, pharmacies, police departments and posts,
// Soviet / classic / glass offices and banks, hotels, station buildings, district administrations (hokimiyat), fire stations.
//
//   PIECES   pub_* walls (window types, entrances, garage door) and attachments (canopy, porch, portico, signs, flags, balconies,
//            platform canopy, sign band, cash machines, guard booth, cornice). Every piece draws in any style.
//   STYLES   pub_<look>_<variant>: wall material and tint, plinth, trim, window size, pier cladding (style.pier), floor finish.
//   PLAN     plan(): any footprint mask -> rectangles -> a corridor (double-loaded when deep enough) with rooms on both sides,
//            a stair hall per ~36 m of corridor through all storeys, a lobby behind the main entrance on the street side (+z).
//   GENERATORS  pub_clinic (MED), pub_police (POLICE), pub_police_post (POLICE, one storey), pub_office_sov / _classic / _glass
//            (OFFICE), pub_hokimiyat (OFFICE), pub_hotel (HOTEL), pub_station (TRANSPORT), pub_fire (FIRE).
// Edge frame of a wall piece: x 0..1.5 along the edge, y up from the floor of the level, wall centred on z = 0, outside at z = +WT/2.
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { grille, pickGlass, glassTint } from './bld.js';
import { CELL, WT, STYLES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab } from './grid.js';
import { signIndex, signUV } from '../w/kitcanvas.js';

defMaterial('public_stone', { tex: 'marble_01', tile: 2.2 });                                                        // travertine-look tile cladding, tinted for granite
defMaterial('public_glass', { color: [0.035, 0.1, 0.19], rough: 0.05, metal: 0.92 });                                // blue curtain-wall glass
defMaterial('public_glass_lit', { color: [0.035, 0.1, 0.19], rough: 0.05, metal: 0.92, emissive: 'windows', emissiveCanvas: 'lit' });
defMaterial('public_acp', { color: [1, 1, 1], rough: 0.36, metal: 0.25 });                                           // composite cladding panel (tinted per style)
defMaterial('public_roof', { tex: 'corrugated_iron_02', tile: 1.4 });                                                // sheet roof that a generator tints

const F = WT / 2;
const grey = (v) => [v, v, v], k = (c, f) => [c[0] * f, c[1] * f, c[2] * f], T = (h, f = 1.5) => k(hex(h), f);
const TRIM = [1.05, 1.04, 1.0], GRANITE = [0.5, 0.36, 0.31], DARKSTONE = [0.3, 0.3, 0.32], BLUE = hex(0x1f3d73), RED = hex(0xb3261e);
const ROOF = { red: k(hex(0x8c4a44), 2.3), green: k(hex(0x3f8a5a), 2.1), grey: k(hex(0x55595e), 2.0) };

// ------------------------------------------------------------------------------------------------ helpers (facade space: outside face at z = 0)
// Sign board: one cell of the sign atlas (4 : 1), centred on uc, bottom at y, width w, face at z, with a dark backing box.
function sign(g, word, uc, y, w, z, lod) {
  const i = signIndex(word); if (i < 0) return; const [a, b, c, d] = signUV(i), h = w / 4, u0 = uc - w / 2, u1 = uc + w / 2;
  if (!lod) g.box('metal_dark', u0 - 0.04, y - 0.04, z - 0.1, u1 + 0.04, y + h + 0.04, z - 0.004, { skip: 'z' });
  g.quad('sign', [u0, y, z], [u1, y, z], [u1, y + h, z], [u0, y + h, z], { uv: [[a, b], [c, b], [c, d], [a, d]] });
}
// Landing u0..u1 x d at height h with steps down the front (ground at y = 0).
function stoop(g, u0, u1, d, h, lod, mat = 'concrete', col) {
  if (h < 0.05) return; const n = Math.max(1, Math.round(h / 0.155)), r = h / n;
  g.box(mat, u0, 0, 0, u1, h, d, { skip: 'yz', color: col });
  if (!lod) for (let i = 1; i < n; i++) g.box(mat, u0, 0, d + (i - 1) * 0.3, u1, h - i * r, d + i * 0.3, { skip: 'yz', color: col });
}
// Wheelchair ramp along the wall from the landing edge ua (height h) down to ub, between z0 and z1, with a pipe rail outside.
function ramp(g, ua, ub, h, z0, z1, lod) {
  g.quad('concrete', [ub, 0, z1], [ua, h, z1], [ua, h, z0], [ub, 0, z0], { double: true });
  g.tri('concrete', [ub, 0, z1], [ua, 0, z1], [ua, h, z1], { double: true });
  if (lod) return;
  const c = grey(0.55), zr = z1 - 0.04;
  for (const y of [0.9, 0.5]) g.bar('metal_paint', [ub, y, zr], [ua, h + y, zr], 0.022, 0.022, { seg: 4, color: c });
  for (const t of [0, 0.5, 1]) { const u = ub + (ua - ub) * t, y = h * t; g.box('metal_paint', u - 0.02, y, zr - 0.02, u + 0.02, y + 0.9, zr + 0.02, { skip: 'y', color: c }); }
}
const lamp = (g, u, y, z) => g.box('lamp_lens', u - 0.3, y - 0.07, z - 0.12, u + 0.3, y, z + 0.12, { skip: 'Y' });
// Flag on a staff from a (foot) along d; three plain stripes, no emblem. Vertical staffs fly the cloth sideways from the top.
function flag(g, a, d, lod, len = 0.75) {
  const b = [a[0] + d[0], a[1] + d[1], a[2] + d[2]]; g.bar('steel', a, b, 0.03, 0.022, { seg: lod ? 3 : 5 });
  const vert = Math.abs(d[1]) > Math.hypot(d[0], d[2]) * 3, L = Math.hypot(...d), cols = [hex(0x0a8fc0), [0.9, 0.9, 0.88], hex(0x1e9a3c)];
  if (vert) { const fw = len * 2, fh = len; for (let i = 0; i < 3; i++) { const y1 = b[1] - 0.05 - fh * i / 3, y0 = b[1] - 0.05 - fh * (i + 1) / 3; g.quad('cloth', [b[0] + 0.03, y0, b[2]], [b[0] + fw, y0 - 0.08, b[2] + 0.05], [b[0] + fw, y1 - 0.08, b[2] + 0.05], [b[0] + 0.03, y1, b[2]], { color: cols[i], double: true }); } return; }
  const t0 = 1 - Math.min(0.85, len * 1.8 / L), p = (t, o) => [a[0] + d[0] * t, a[1] + d[1] * t - o, a[2] + d[2] * t];
  for (let i = 0; i < 3; i++) g.quad('cloth', p(t0, (i + 1) * len / 3), p(1, (i + 1) * len / 3), p(1, i * len / 3), p(t0, i * len / 3), { color: cols[i], double: true });
}
// Pharmacy box sign: a lit green cross on a white box, hung at right angles to the wall.
function cross(g, u, y) {
  g.box('plastic', u - 0.07, y, 0.15, u + 0.07, y + 0.7, 0.85, { color: grey(0.9) }); g.box('metal_dark', u - 0.02, y + 0.32, 0, u + 0.02, y + 0.38, 0.15);
  const gc = k(hex(0x1d9a54), 1.4); g.box('lamp_lens', u - 0.08, y + 0.1, 0.4, u + 0.08, y + 0.6, 0.6, { only: 'xX', color: gc }); g.box('lamp_lens', u - 0.08, y + 0.25, 0.25, u + 0.08, y + 0.45, 0.75, { only: 'xX', color: gc });
}
// Square health panel: white plus on blue, flat on the wall (a generic health sign, not any society's emblem).
function healthPanel(g, u, y, lod) {
  g.box('plastic', u - 0.42, y, 0, u + 0.42, y + 0.84, 0.05, { skip: 'z', color: k(hex(0x1f5f9f), 1.6) }); if (lod) return;
  g.box('plastic', u - 0.08, y + 0.14, 0.05, u + 0.08, y + 0.7, 0.07, { only: 'ZxXyY', color: grey(1.8) }); g.box('plastic', u - 0.28, y + 0.34, 0.05, u + 0.28, y + 0.5, 0.07, { only: 'ZxXyY', color: grey(1.8) });
}
function bench(g, u, y, z) {
  g.box('planks', u - 0.9, y + 0.42, z, u + 0.9, y + 0.47, z + 0.42, { color: grey(0.8) }); g.box('planks', u - 0.9, y + 0.6, z, u + 0.9, y + 0.9, z + 0.04, { color: grey(0.8) });
  for (const s of [-0.7, 0.7]) g.box('metal_dark', u + s - 0.03, y, z + 0.02, u + s + 0.03, y + 0.42, z + 0.4, { skip: 'yY' });
}
// Plain steel security bars in front of an opening (edge frame).
function bars(g, u0, u1, y0, y1, z, col) {
  const n = Math.max(3, Math.round((u1 - u0) / 0.17));
  for (let i = 1; i < n; i++) { const u = u0 + (u1 - u0) * i / n; g.box('metal_paint', u - 0.012, y0, z, u + 0.012, y1, z + 0.024, { only: 'ZxX', color: col }); }
  for (const y of [y0 + 0.015, (y0 + y1) / 2, y1 - 0.015]) g.box('metal_paint', u0, y - 0.015, z, u1, y + 0.015, z + 0.024, { only: 'ZYy', color: col });
}

// ------------------------------------------------------------------------------------------------ glazing (edge frame)
// Window in a hole u0..u1 x v0..v1: glass at the style's reveal, a light frame (front and inner faces only), mullions at o.v (0..1),
// transom at o.h, a projecting sill. At lod 1 only the glass, drawn just in front of the flat wall.
function pane(g, lod, c, u0, u1, v0, v1, o = {}) {
  const S = c.style, R = c.R, z = lod ? F + 0.006 : F - (o.rev ?? S.reveal);
  g.box(o.glass || pickGlass(R, S.glassLit), u0, v0, z - 0.02, u1, v1, z, { only: 'Z', color: o.gcol || glassTint(R), fit: true });
  if (lod) return;
  g.box('glass_in', u0, v0, z - 0.04, u1, v1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  const fc = o.fc || R.pick(S.frames), t = o.t ?? 0.06, f = (a, b, cc, d, faces) => g.box('frame', a, b, z, cc, d, z + 0.05, { only: faces, color: fc });
  f(u0, v0, u0 + t, v1, 'ZX'); f(u1 - t, v0, u1, v1, 'Zx'); f(u0 + t, v0, u1 - t, v0 + t, 'ZY'); f(u0 + t, v1 - t, u1 - t, v1, 'Zy');
  for (const s of o.v || []) { const um = u0 + (u1 - u0) * s; f(um - t / 2, v0 + t, um + t / 2, v1 - t, 'ZxX'); }
  if (o.h) { const yt = v0 + (v1 - v0) * o.h; f(u0 + t, yt - t / 2, u1 - t, yt + t / 2, 'ZyY'); }
  if (o.sill !== false && c.outside) g.box(S.trim, u0 - 0.06, v0 - 0.06, F - 0.02, u1 + 0.06, v0, F + 0.07, { skip: 'z', color: S.trimTint });
}
const holeOf = (c) => { const w = c.style.window; return [CELL / 2 - w.w / 2, CELL / 2 + w.w / 2, w.sill, Math.min(c.h - 0.3, w.sill + w.h)]; };

// ------------------------------------------------------------------------------------------------ wall pieces
// Polyclinic window: wide two-leaf window with a top light, tile piers either side, concrete bands under and over that run on.
defPiece('pub_clinic_win', { open: 'window' }, (g, lod, c) => {
  const S = c.style, h = holeOf(c), [u0, u1, v0, v1] = h; wallSlab(g, lod, c, lod ? [] : [h]);
  pane(g, lod, c, ...h, { v: [0.5], h: 0.74, sill: false });
  if (lod || !c.outside) return;
  g.box(S.pier, 0, v0, F, u0, v1, F + 0.015, { only: 'Z', color: S.pierTint }); g.box(S.pier, u1, v0, F, CELL, v1, F + 0.015, { only: 'Z', color: S.pierTint });
  g.box(S.trim, 0, v0 - 0.12, F, CELL, v0, F + 0.08, { skip: 'z', color: S.trimTint }); g.box(S.trim, 0, v1, F, CELL, v1 + 0.12, F + 0.08, { skip: 'z', color: S.trimTint });
  if (c.ground && c.R.chance(S.grilles ?? 0.4)) grille(g, c.R, u0, u1, v0, v1, F + 0.03, c.R.pick(['diamond', 'bars']));
});
// Ribbon window of a 1970s office: glass across the whole cell (neighbours join), sill band and a deep sun shelf above.
defPiece('pub_ribbon', { open: 'window' }, (g, lod, c) => {
  const S = c.style, v0 = 0.95, v1 = Math.min(c.h - 0.45, c.h > 3.5 ? c.h - 0.7 : 2.55), h = [0.07, CELL - 0.07, v0, v1];
  wallSlab(g, lod, c, lod ? [] : [h]); pane(g, lod, c, ...h, { h: 0.7, sill: false, rev: 0.1 });
  if (lod || !c.outside) return;
  g.box(S.trim, 0, v0 - 0.1, F, CELL, v0, F + 0.12, { skip: 'z', color: S.trimTint });
  g.box(S.trim, 0, v1 + 0.05, F, CELL, v1 + 0.15, F + 0.55, { skip: 'z', color: S.trimTint });
});
// Fin bay: window between two half-fins 0.5 m deep; neighbouring pieces close the fins, so a facade reads as a rhythm of concrete fins.
defPiece('pub_fin', { open: 'window' }, (g, lod, c) => {
  const S = c.style, v0 = 0.9, v1 = Math.min(c.h - 0.35, c.h > 3.5 ? c.h - 0.6 : 2.65), h = [0.2, CELL - 0.2, v0, v1];
  wallSlab(g, lod, c, lod ? [] : [h]); pane(g, lod, c, ...h, { h: 0.72, v: [0.5], sill: false });
  if (!c.outside) return;
  g.box(S.trim, 0, 0, F, 0.09, c.h, F + 0.5, { only: lod ? 'ZX' : 'ZxX', color: S.trimTint }); g.box(S.trim, CELL - 0.09, 0, F, CELL, c.h, F + 0.5, { only: lod ? 'Zx' : 'ZxX', color: S.trimTint });
  if (!lod) g.box(S.trim, 0.09, v0 - 0.1, F, CELL - 0.09, v0, F + 0.2, { only: 'ZYy', color: S.trimTint });
});
// Curtain wall: blue glass from floor to floor in front of the slab edge, an opaque spandrel at the floor, slim mullions and transoms.
// On a ground floor taller than 3.5 m the spandrel is a low kick plate and a transom sits at 3.0 m (lobby glazing).
defPiece('pub_curtain', { open: 'window' }, (g, lod, c) => {
  const S = c.style, R = c.R, tall = c.h > 3.5, ys = c.ground ? 0.3 : Math.min(0.9, c.h * 0.3), z = F + 0.03, mc = S.mullion || grey(0.15);
  const lit = R.chance(S.glassLit * (tall ? 2.5 : 1));
  g.box('public_glass', 0, 0, z - 0.01, CELL, ys, z, { only: 'Z', color: grey(0.42), fit: true });
  g.box(lit ? 'public_glass_lit' : 'public_glass', 0, ys, z - 0.01, CELL, c.h, z, { only: 'Z', color: grey(R.range(0.75, 1)), fit: true });
  if (lod) return;
  if (c.outside) { g.box(S.int, 0, 0, -F, CELL, ys, -F + 0.01, { only: 'z', color: S.intTint }); g.box('glass_in', 0, ys, z - 0.03, CELL, c.h, z - 0.02, { only: 'z', color: [0.6, 0.62, 0.62] }); }
  g.box('frame', 0, 0, z, 0.035, c.h, z + 0.08, { only: 'ZX', color: mc }); g.box('frame', CELL - 0.035, 0, z, CELL, c.h, z + 0.08, { only: 'Zx', color: mc });
  for (const y of tall ? [ys, 3.0] : [ys]) g.box('frame', 0.035, y - 0.03, z, CELL - 0.035, y + 0.03, z + 0.06, { only: 'ZyY', color: mc });
  g.box('frame', 0.035, c.h - 0.05, z, CELL - 0.035, c.h, z + 0.06, { only: 'Zy', color: mc });
});
// Classic window: tall window in a white architrave with a hood moulding, a sill and a keystone.
defPiece('pub_classic_win', { open: 'window' }, (g, lod, c) => {
  const S = c.style, h = holeOf(c), [u0, u1, v0, v1] = h; wallSlab(g, lod, c, lod ? [] : [h]);
  pane(g, lod, c, ...h, { v: [0.5], h: 0.7, sill: false });
  if (lod || !c.outside) return;
  const tc = { only: 'ZxX', color: S.trimTint }, t = 0.12;
  g.box(S.trim, u0 - t, v0, F, u0, v1, F + 0.05, tc); g.box(S.trim, u1, v0, F, u1 + t, v1, F + 0.05, tc); g.box(S.trim, u0 - t, v1, F, u1 + t, v1 + t, F + 0.05, { only: 'Z', color: S.trimTint });
  g.box(S.trim, u0 - 0.2, v1 + t, F, u1 + 0.2, v1 + t + 0.14, F + 0.15, { skip: 'z', color: S.trimTint });
  g.box(S.trim, u0 - 0.15, v0 - 0.08, F, u1 + 0.15, v0, F + 0.1, { skip: 'z', color: S.trimTint });
  g.box(S.trim, CELL / 2 - 0.08, v1 - 0.05, F, CELL / 2 + 0.08, v1 + t + 0.02, F + 0.08, { only: 'ZxX', color: S.trimTint });
});
// Blank wall with a flat pilaster (base on the ground floor, capital on the top floor): alternates with classic windows.
defPiece('pub_pilaster', {}, (g, lod, c) => {
  wallSlab(g, lod, c); if (!c.outside) return; const S = c.style, a = CELL / 2 - 0.25, b = CELL / 2 + 0.25;
  g.box(S.trim, a, 0, F, b, c.h, F + 0.1, { only: lod ? 'Z' : 'ZxX', color: S.trimTint });
  if (lod) return;
  if (c.ground) g.box(S.trim, a - 0.07, 0, F, b + 0.07, (S.plinthH ?? 0.4) + 0.3, F + 0.16, { skip: 'yz', color: S.trimTint });
  if (c.top) g.box(S.trim, a - 0.09, c.h - 0.32, F, b + 0.09, c.h - 0.05, F + 0.18, { skip: 'z', color: S.trimTint });
});
// Police window: always barred on the ground floor.
defPiece('pub_police_win', { open: 'window' }, (g, lod, c) => {
  const h = holeOf(c), [u0, u1, v0, v1] = h; wallSlab(g, lod, c, lod ? [] : [h]);
  pane(g, lod, c, ...h, { v: [0.5], h: 0.7 });
  if (!lod && c.outside && (c.ground || c.R.chance(0.12))) bars(g, u0, u1, v0, v1, F + 0.03, grey(c.R.chance(0.7) ? 0.75 : 0.05));
});
// Tall hall window (station hall, hotel lobby, ground floors 4.5 m high).
defPiece('pub_tall_win', { open: 'window' }, (g, lod, c) => {
  const h = [0.15, CELL - 0.15, 0.6, c.h - 0.5]; wallSlab(g, lod, c, lod ? [] : [h]);
  pane(g, lod, c, ...h, { v: [0.5], h: Math.min(0.75, 2.4 / (c.h - 1.1)), glass: c.R.chance(c.style.glassLit * 2) ? 'glass_lit' : 'glass' });
});
// Main entrance over two cells: glazed double door with side lights and a top light. The two glass leaves swing (doors.js 'glass';
// the piece's own aluminium frame stands round them).
defPiece('pub_door2', { open: 'door', door: [0.9, 2.1], cells: 2, leafLook: { look: 'glass', h: 2.18, double: true, frame: false } }, (g, lod, c) => {
  const S = c.style, top = Math.min(2.85, c.h - 0.25), hole = [0.25, 2 * CELL - 0.25, 0, top];
  wallSlab(g, lod, c, lod && !c.noLeaf ? [] : lod ? [[0.9, 2.1, 0, 2.28]] : [hole], { x1: 2 * CELL });
  const z = lod ? F + 0.006 : F - 0.15, fc = S.doorFrame || grey(0.82);
  for (const [a, b, p, q] of [[0.25, 0.9, 0.3, 2.2], [2.1, 2.75, 0.3, 2.2], [0.25, 2.75, 2.28, top]]) g.box('glass', a, p, z - 0.02, b, q, z, { only: 'Z', color: glassTint(c.R), fit: true });
  if (lod) { if (!c.noLeaf) g.box('glass', 0.9, 0, z - 0.02, 2.1, 2.28, z, { only: 'Z', color: grey(0.3), fit: true }); return; }
  for (const [a, b] of [[0.25, 0.9], [2.1, 2.75]]) { g.box('metal_paint', a, 0, z - 0.02, b, 0.3, z + 0.03, { only: 'Zy', color: fc }); g.box('glass_in', a, 0.3, z - 0.04, b, 2.2, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] }); }
  const f = (a, b, p, q) => g.box('frame', a, p, z, b, q, z + 0.07, { skip: 'z', color: fc });
  for (const u of [0.25, 0.9, 2.1, 2.75]) f(u - 0.04, u + 0.04, 0, top); f(0.25, 2.75, 2.2, 2.28); f(0.25, 2.75, top - 0.06, top);
  f(1.475, 1.525, 2.28, top);
});
// Second half of a two-cell piece (nothing drawn): keeps the corner posts out of a wide door.
defPiece('pub_span', { open: 'opening', blocks: false, player: false, lods: 1 }, () => {});
// Fire-station garage door over two cells (needs a 4.5 m storey): two tall steel leaves that swing (doors.js 'metal') in a white
// frame, kerb guards.
defPiece('pub_garage', { open: 'door', door: [0.2, 2.8], cells: 2, leafLook: (c) => ({ look: 'metal', h: Math.round((Math.min(4.0, c.h - 0.35) - 0.03) * 100) / 100, double: true, frame: false, ci: 2 }) }, (g, lod, c) => {
  const S = c.style, top = Math.min(4.0, c.h - 0.35), W = 2 * CELL; wallSlab(g, lod, c, lod && !c.noLeaf ? [] : [[0.2, W - 0.2, 0, top]], { x1: W });
  const z = lod ? F + 0.006 : F - 0.16, col = c.opt?.col || S.garage || k(RED, 1.7);
  if (!c.noLeaf) g.box('metal_shutter', 0.2, 0, z - 0.03, W - 0.2, top, z, { only: 'Z', color: col });
  if (lod) return;
  if (!c.noLeaf) {
    g.box('metal_shutter', 0.2, 0, z - 0.06, W - 0.2, top, z - 0.05, { only: 'z', color: grey(0.7) });
    const yg = top * 0.6; g.box('glass', 0.35, yg, z, W - 0.35, yg + 0.42, z + 0.008, { only: 'Z', fit: true, color: grey(0.8) });
    for (let i = 0; i <= 4; i++) { const u = 0.35 + (W - 0.7) * i / 4; g.box('frame', u - 0.03, yg, z, u + 0.03, yg + 0.42, z + 0.03, { only: 'ZxX', color: grey(0.9) }); }
  }
  const tc = { only: 'ZxX', color: S.trimTint }; g.box(S.trim, 0.04, 0, F, 0.2, top + 0.16, F + 0.06, tc); g.box(S.trim, W - 0.2, 0, F, W - 0.04, top + 0.16, F + 0.06, tc); g.box(S.trim, 0.2, top, F, W - 0.2, top + 0.16, F + 0.06, { only: 'Zy', color: S.trimTint });
  for (const u of [0.12, W - 0.12]) { g.box('metal_paint', u - 0.08, 0, F + 0.1, u + 0.08, 0.9, F + 0.26, { skip: 'y', color: [1.6, 1.3, 0.1] }); g.box('metal_paint', u - 0.081, 0.45, F + 0.099, u + 0.081, 0.6, F + 0.261, { only: 'xXzZ', color: grey(0.05) }); }
});

// ------------------------------------------------------------------------------------------------ attachments (in front of the outside face)
// Entrance canopy: concrete slab on two stone piers over a landing with steps, a ramp along the wall, a sign on the fascia, a lamp.
// opt: cells (2, door width under it), d (2.4), y (2.95), word, ramp (true), health (panel beside the door), stripe (colour band)
defPiece('pub_canopy', { type: 'att', lods: 2 }, (g, lod, c) => {
  const S = c.style, o = c.opt || {}, n = o.cells ?? 2, x0 = -0.5, x1 = n * CELL + 0.5, d = o.d ?? 2.4, y = o.y ?? Math.min(2.95, c.h - 0.2), base = c.bp?.base ?? 0.15, m = (x0 + x1) / 2;
  g.push(M.translate(0, 0, F));
  g.push(M.translate(0, -base, 0)); stoop(g, x0 + 0.1, x1 - 0.1, d - 0.25, base, lod, S.plinth, S.plinthTint);
  if (o.ramp !== false && base > 0.25) ramp(g, x0 + 0.1, x0 + 0.1 - base * 8, base, 0.02, 1.25, lod); g.pop();
  g.box(S.trim, x0, y, 0, x1, y + 0.28, d, { skip: 'z', color: S.trimTint });
  if (o.stripe) g.box('metal_paint', x0 - 0.01, y + 0.04, d, x1 + 0.01, y + 0.14, d + 0.01, { only: 'Z', color: o.stripe });
  for (const u of [x0 + 0.3, x1 - 0.3]) g.box(S.pier || S.trim, u - 0.15, 0, d - 0.45, u + 0.15, y, d - 0.15, { skip: 'yY', color: S.pierTint || S.trimTint });
  if (o.word) sign(g, o.word, m, y + 0.28, Math.min(x1 - x0 - 0.6, 3.6), d - 0.05, lod);
  if (!lod) { lamp(g, m, y, d * 0.45); if (o.health) healthPanel(g, x1 + 0.6, 1.3, lod); }
  g.pop();
});
// Small porch: steps, a light sheet canopy on two brackets, a lamp; opt.word puts a sign on the wall above.
defPiece('pub_porch', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, base = c.bp?.base ?? 0.15, x0 = -0.35, x1 = CELL + 0.35, y = Math.min(2.5, c.h - 0.4);
  g.push(M.translate(0, 0, F));
  g.push(M.translate(0, -base, 0)); stoop(g, x0, x1, 1.2, base, lod, 'concrete'); g.pop();
  g.box('metal_corrugated', x0 - 0.1, y, 0, x1 + 0.1, y + 0.06, 1.35, { color: o.col || grey(0.75) });
  if (!lod) { for (const u of [x0, x1]) g.bar('steel', [u, y + 0.6, 0.02], [u, y + 0.06, 1.3], 0.02, 0.02, { seg: 4 }); lamp(g, CELL / 2, y, 0.5); }
  if (o.word) sign(g, o.word, CELL / 2, y + 0.12, o.w || 2.0, 0.05, lod);
  g.pop();
});
// Wall sign board (opt.word, opt.w width, opt.y bottom, opt.x centre).
function wallSign(word) {
  return (g, lod, c) => { const o = c.opt || {}; g.push(M.translate(0, 0, F)); sign(g, o.word || word, o.x ?? CELL / 2, o.y ?? Math.min(c.h - 0.85, 2.4), o.w || 2.4, 0.12, lod); g.pop(); };
}
defPiece('pub_sign', { type: 'att', lods: 2 }, wallSign('POLIKLINIKA'));
for (const w of ['POLIKLINIKA', 'KASALXONA', 'DORIXONA', 'MILITSIYA', 'BANK', 'MEHMONXONA', 'HOKIMIYAT', 'O\'T O\'CHIRISH', 'TEZ YORDAM', 'POCHTA', 'MAHALLA', 'AVTOBUS', 'KASSA'])
  defPiece('pub_sign_' + w.toLowerCase().replace(/[^a-z]+/g, '_'), { type: 'att', lods: 2 }, wallSign(w));
defPiece('pub_health', { type: 'att', lods: 2 }, (g, lod, c) => { g.push(M.translate(0, 0, F)); healthPanel(g, CELL / 2, c.opt?.y ?? 1.9, lod); g.pop(); });
defPiece('pub_pharmacy_cross', { type: 'att', lods: 1 }, (g, lod, c) => { g.push(M.translate(0, 0, F)); cross(g, c.opt?.x ?? 0.2, c.opt?.y ?? 2.0); g.pop(); });
defPiece('pub_flag', { type: 'att', lods: 2 }, (g, lod, c) => { g.push(M.translate(0, 0, F)); flag(g, [c.opt?.x ?? CELL / 2, c.opt?.y ?? 2.4, 0.03], [0, 0.95, 0.85], lod); g.pop(); });
// Cornice under the eaves of a classic building (top storey).
defPiece('pub_cornice', { type: 'att', lods: 2 }, (g, lod, c) => {
  const S = c.style; g.box(S.trim, -0.001, c.h - 0.42, F, CELL + 0.001, c.h - 0.06, F + 0.12, { skip: lod ? 'zxX' : 'z', color: S.trimTint });
  if (!lod) g.box(S.trim, -0.001, c.h - 0.06, F, CELL + 0.001, c.h + 0.05, F + 0.3, { skip: 'z', color: S.trimTint });
});
// Columned portico over opt.cells cells (4) with columns opt.h high (one storey), an entablature carrying opt.word and a pediment.
defPiece('pub_portico', { type: 'att', lods: 2 }, (g, lod, c) => {
  const S = c.style, o = c.opt || {}, n = o.cells ?? 4, W = n * CELL, H = o.h ?? c.h, d = o.d ?? 3.0, base = c.bp?.base ?? 0.15;
  g.push(M.translate(0, 0, F));
  g.push(M.translate(0, -base, 0)); stoop(g, -0.4, W + 0.4, d + 0.25, base, lod, 'public_stone', GRANITE); g.pop();
  const cols = Math.max(2, Math.round(n / 2) + 1);
  for (let i = 0; i < cols; i++) {
    const x = 0.35 + (W - 0.7) * i / (cols - 1), zc = d - 0.4;
    g.cyl(S.trim, x, zc, 0.32, H - 0.3, 0.24, 0.2, { seg: lod ? 6 : 12, color: S.trimTint });
    if (!lod) { g.box(S.trim, x - 0.33, 0, zc - 0.33, x + 0.33, 0.32, zc + 0.33, { skip: 'y', color: S.trimTint }); g.box(S.trim, x - 0.32, H - 0.3, zc - 0.32, x + 0.32, H, zc + 0.32, { skip: 'Y', color: S.trimTint }); }
  }
  g.box(S.trim, -0.35, H, 0, W + 0.35, H + 0.75, d + 0.05, { skip: 'z', color: S.trimTint });
  if (!lod) g.box(S.trim, -0.45, H + 0.75, 0, W + 0.45, H + 0.9, d + 0.15, { skip: 'z', color: S.trimTint });
  if (o.word) sign(g, o.word, W / 2, H + 0.1, Math.min(W - 1.2, 4.4), d + 0.06, lod);
  if (o.ped !== false) {
    const y0 = H + 0.9, hp = Math.min(2.4, W * 0.17), zf = d + 0.1, rc = o.rcol || ROOF.grey;
    g.tri(S.trim, [-0.4, y0, zf], [W + 0.4, y0, zf], [W / 2, y0 + hp, zf], { color: S.trimTint });
    g.quad('public_roof', [W / 2, y0 + hp + 0.05, zf + 0.2], [W + 0.6, y0 - 0.05, zf + 0.2], [W + 0.6, y0 - 0.05, 0], [W / 2, y0 + hp + 0.05, 0], { color: rc, double: true });
    g.quad('public_roof', [-0.6, y0 - 0.05, zf + 0.2], [W / 2, y0 + hp + 0.05, zf + 0.2], [W / 2, y0 + hp + 0.05, 0], [-0.6, y0 - 0.05, 0], { color: rc, double: true });
    if (!lod) { const r = Math.min(0.55, hp * 0.3), yc = y0 + hp * 0.35; g.box('glass', W / 2 - r, yc - r * 0.5, zf + 0.005, W / 2 + r, yc + r * 0.5, zf + 0.01, { only: 'Z', fit: true }); g.box(S.trim, W / 2 - r - 0.08, yc - r * 0.5 - 0.08, zf, W / 2 + r + 0.08, yc - r * 0.5, zf + 0.06, { skip: 'z', color: S.trimTint }); }
  }
  if (!lod) { lamp(g, W / 2, H, d / 2); for (const s of [-1, 1]) g.box('plaster', W / 2 + s * 1.7 - 0.25, 1.2, 0.0, W / 2 + s * 1.7 + 0.25, 1.85, 0.04, { color: k(hex(0x6a1a1a), 2) }); }
  g.pop();
});
// Station platform canopy, one cell: sloping sheet on a blue fascia beam, posts where opt.post (and opt.last at the far end), benches.
defPiece('pub_shelter', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, S = c.style, d = o.d ?? 3.2, ya = Math.min(c.h - 0.3, 4.1), yb = ya - 0.4, col = S.accent || k(BLUE, 1.3), base = c.bp?.base ?? 0.15;
  g.push(M.translate(0, 0, F));
  g.box('pavers', 0, -base, 0, CELL, 0, d, { only: 'Y' }); g.box('concrete', 0, -base, 0, CELL, 0, d, { only: o.post ? 'Zx' : o.last ? 'ZX' : 'Z' });
  g.quad('metal_sheet', [0, yb, d], [CELL, yb, d], [CELL, ya, 0], [0, ya, 0], { double: true, color: grey(0.9) });
  g.box('metal_paint', 0, yb - 0.22, d - 0.05, CELL, yb + 0.03, d + 0.03, { skip: 'xX', color: col });
  for (const [on, u] of [[o.post, 0], [o.last, CELL]]) if (on) { g.box('metal_paint', u - 0.06, 0, d - 0.36, u + 0.06, yb - 0.22, d - 0.24, { skip: 'yY', color: col }); if (!lod) g.box('metal_paint', u - 0.05, yb - 0.32, 0, u + 0.05, yb - 0.22, d - 0.3, { skip: 'z', color: col }); }
  if (o.word) sign(g, o.word, CELL, yb + 0.03, 2.8, d + 0.01, lod);
  if (!lod && o.bench) bench(g, CELL / 2, 0, 0.15);
  g.pop();
});
// Hotel balcony over opt.cells (1 or 2): slab with a glass balustrade and a steel handrail.
defPiece('pub_balc', { type: 'att', lods: 2 }, (g, lod, c) => {
  const W = (c.opt?.cells ?? 1) * CELL, d = 1.1, S = c.style;
  g.push(M.translate(0, 0, F));
  g.box('concrete', 0.06, -0.16, 0, W - 0.06, 0.02, d, { skip: 'z', color: S.trimTint });
  g.box('glass', 0.1, 0.05, d - 0.06, W - 0.1, 1.0, d - 0.04, { only: lod ? 'Z' : 'Zz', color: [1.3, 1.4, 1.45], fit: true });
  if (!lod) { g.box('steel', 0.08, 1.0, d - 0.08, W - 0.08, 1.05, d - 0.02, { skip: 'y' }); for (const u of [0.1, W - 0.1]) g.box('glass', u - 0.01, 0.05, 0.05, u + 0.01, 1.0, d - 0.06, { only: 'xX', color: [1.3, 1.4, 1.45], fit: true }); }
  g.pop();
});
// Dark sign band over a glazed ground floor (one cell); opt.word puts a wide sign on it.
defPiece('pub_band', { type: 'att', lods: 2 }, (g, lod, c) => {
  const y0 = c.h - 1.0, y1 = c.h - 0.1; g.push(M.translate(0, 0, F));
  g.box('metal_paint', -0.001, y0, 0.03, CELL + 0.001, y1, 0.4, { skip: lod ? 'zxX' : 'z', color: c.opt?.col || grey(0.08) });
  if (c.opt?.word) sign(g, c.opt.word, CELL / 2, y0 + 0.05, Math.min(3.4, (y1 - y0 - 0.1) * 4), 0.41, lod);
  g.pop();
});
// Two cash machines in a stone surround, with the 24-hour sign over them.
defPiece('pub_atm', { type: 'att', lods: 2 }, (g, lod, c) => {
  g.push(M.translate(0, 0, F)); const col = k(hex(0x0f5a56), 2);
  for (const s of [0.4, 1.1]) { g.box('metal_paint', s - 0.32, 0, 0, s + 0.32, 2.0, 0.42, { skip: 'yz', color: col }); if (!lod) { g.box('lamp_lens', s - 0.18, 1.15, 0.42, s + 0.18, 1.45, 0.43, { only: 'Z', color: [0.4, 0.6, 0.8] }); g.box('metal_dark', s - 0.22, 0.85, 0.42, s + 0.22, 1.02, 0.5); } }
  sign(g, '24 SOAT', CELL / 2, 2.1, 1.4, 0.43, lod); g.pop();
});
// Guard booth on the pavement in front of the wall (police).
defPiece('pub_booth', { type: 'att', lods: 2 }, (g, lod, c) => {
  const base = c.bp?.base ?? 0.15, u = CELL / 2, y = -base; g.push(M.translate(0, 0, F));
  g.box('metal_paint', u - 0.8, y, 1.7, u + 0.8, y + 2.3, 3.2, { skip: 'y', color: grey(0.82) }); g.box('metal_dark', u - 0.95, y + 2.3, 1.55, u + 0.95, y + 2.4, 3.35);
  if (!lod) {
    g.box('metal_paint', u - 0.81, y + 0.7, 1.69, u + 0.81, y + 0.95, 3.21, { skip: 'yY', color: k(BLUE, 1.4) });
    g.box('glass', u - 0.6, y + 1.05, 3.2, u + 0.6, y + 2.0, 3.215, { only: 'Z', fit: true }); g.box('glass', u - 0.815, y + 1.05, 1.95, u + 0.815, y + 2.0, 2.95, { only: 'xX', fit: true });
    lamp(g, u, y + 2.3, 3.35);
  }
  g.pop();
});

// ------------------------------------------------------------------------------------------------ styles
const ST = (name, o) => defStyle('pub_' + name, { family: 'pub', frames: [hex(0xf3f2ec)], reveal: 0.12, glassLit: 0.12, pier: 'public_stone', pierTint: [0.86, 0.84, 0.8], trimTint: TRIM, ...o });
const CLIN = { plinth: 'public_stone', plinthTint: [0.55, 0.47, 0.42], plinthH: 0.35, trim: 'concrete', window: { w: 1.2, h: 1.7, sill: 0.95 }, floor: 'tiles_floor', grilles: 0.35 };
ST('clinic_white', { ...CLIN, ext: 'plaster', extTint: T(0xe6e4dc) });
ST('clinic_cream', { ...CLIN, ext: 'plaster', extTint: T(0xe8dcae) });
ST('clinic_mint', { ...CLIN, ext: 'plaster', extTint: T(0xcfdccb) });
ST('clinic_blue', { ...CLIN, ext: 'plaster', extTint: T(0xd9e2e4) });
ST('clinic_tile', { ...CLIN, ext: 'public_stone', extTint: [1.05, 0.98, 0.86], pier: 'plaster', pierTint: T(0xf0eeea) });
const POL = { plinth: 'concrete', plinthTint: k(hex(0x2f3f5a), 1.6), plinthH: 0.45, trim: 'concrete', window: { w: 1.3, h: 1.5, sill: 1.0 }, floor: 'tiles_floor', grilles: 0, accent: k(BLUE, 1.5) };
ST('police_grey', { ...POL, ext: 'plaster', extTint: T(0xcfcfcb) });
ST('police_white', { ...POL, ext: 'plaster', extTint: T(0xf0eeea) });
ST('police_cream', { ...POL, ext: 'plaster', extTint: T(0xefe3b8), plinthTint: k(hex(0x6b3a30), 1.2), plinthH: 0.35 });
const CLAS = { trim: 'plaster_white', plinth: 'public_stone', plinthTint: [0.62, 0.6, 0.57], plinthH: 0.4, window: { w: 1.1, h: 1.85, sill: 0.8 }, floor: 'wood', grilles: 0.2 };
ST('classic_a', { ...CLAS, ext: 'plaster', extTint: T(0xece2b4) });
ST('classic_b', { ...CLAS, ext: 'plaster', extTint: T(0xe8dcae) });
ST('classic_c', { ...CLAS, ext: 'plaster', extTint: T(0xdbc7a6), frames: [hex(0x6a4a30)] });
const SOV = { trim: 'concrete', plinth: 'public_stone', plinthTint: GRANITE, plinthH: 0.45, window: { w: 1.2, h: 1.6, sill: 0.95 }, floor: 'wood', frames: [hex(0xe9e6da)] };
ST('sov_a', { ...SOV, ext: 'concrete_panel', extTint: [1, 1, 1] });
ST('sov_b', { ...SOV, ext: 'concrete_panel', extTint: [1.15, 1.1, 1.0] });
ST('sov_c', { ...SOV, ext: 'concrete', extTint: [1.02, 1.0, 0.96], frames: [hex(0x5c4028)] });
const GLA = { trim: 'steel', plinth: 'public_stone', plinthTint: DARKSTONE, plinthH: 0.3, window: { w: 1.2, h: 1.9, sill: 0.7 }, floor: 'marble', frames: [grey(0.15)], mullion: grey(0.15), glassLit: 0.15, reveal: 0.08 };
ST('glass_grey', { ...GLA, ext: 'public_acp', extTint: [0.85, 0.86, 0.87] });
ST('glass_dark', { ...GLA, ext: 'public_acp', extTint: [0.5, 0.53, 0.56] });
ST('glass_beige', { ...GLA, ext: 'public_acp', extTint: [0.8, 0.76, 0.66] });
const HOT = { trim: 'plaster_white', plinth: 'public_stone', plinthTint: GRANITE, plinthH: 0.3, window: { w: 1.1, h: 1.5, sill: 0.9 }, floor: 'carpet', glassLit: 0.2, pier: 'public_stone', pierTint: grey(0.8) };
ST('hotel_a', { ...HOT, ext: 'plaster', extTint: T(0xdbc7a6) });
ST('hotel_b', { ...HOT, ext: 'plaster', extTint: T(0xd6b25e) });
ST('hotel_c', { ...HOT, ext: 'plaster', extTint: T(0xe6d3bf) });
ST('hotel_d', { ...HOT, ext: 'plaster', extTint: T(0xc9d2d6) });
const STA = { trim: 'plaster_white', plinth: 'public_stone', plinthTint: GRANITE, plinthH: 0.3, window: { w: 1.2, h: 1.6, sill: 0.95 }, floor: 'tiles_floor', accent: k(BLUE, 1.3), glassLit: 0.15 };
ST('station_a', { ...STA, ext: 'plaster', extTint: T(0xe6e4dc) });
ST('station_b', { ...STA, ext: 'plaster', extTint: T(0xe8dcae) });
const HOK = { trim: 'plaster_white', trimTint: [1.06, 1.05, 1.02], plinth: 'public_stone', plinthTint: [0.6, 0.58, 0.55], plinthH: 0.5, window: { w: 1.1, h: 1.8, sill: 0.85 }, floor: 'wood', grilles: 0 };
ST('hokim_a', { ...HOK, ext: 'plaster', extTint: T(0xece2b4) });
ST('hokim_b', { ...HOK, ext: 'plaster', extTint: T(0xe9d9a8) });
const FIR = { trim: 'concrete', window: { w: 1.3, h: 1.5, sill: 0.95 }, floor: 'concrete', grilles: 0.3 };
ST('fire_white', { ...FIR, ext: 'plaster', extTint: T(0xf0eeea), plinth: 'plaster', plinthTint: k(hex(0x8a2a22), 1.5), plinthH: 0.6 });
ST('fire_brick', { ...FIR, ext: 'brick_yellow', extTint: [1, 1, 1], plinth: 'public_stone', plinthTint: GRANITE, plinthH: 0.45 });

// ------------------------------------------------------------------------------------------------ plan: rooms, corridors, stairs
// Splits the mask into rectangles. In each one (if at least 2 x 2 cells and 6 cells): a corridor along its long axis when it is 5+
// cells deep (2 cells wide from 8), rooms span[] cells long on both sides with one door to the corridor; shallower rectangles
// get rooms in a row with a door in every cross wall. Corridors run on into neighbouring rectangles (no wall where a corridor
// meets the boundary; elsewhere a wall with one door). A stair hall (5 x 2 cells: flight + return path) per ~36 m of corridor sits
// on the back side; flights rise along the corridor, stacked in every storey. o.open0(rect) = no partitions on the ground floor.
function plan(s, R, levels, o = {}) {
  const { nx, nz, mask } = s, N = nx * nz, at = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? mask[i + j * nx] : 0);
  const rs = rects(nx, nz, mask).map(([i0, j0, i1, j1], r) => {
    const w = i1 - i0, d = j1 - j0, ax = w >= d ? 0 : 1, len = ax ? d : w, dep = ax ? w : d, cw = o.corridor === false ? 0 : dep >= 5 ? (dep >= 8 ? 2 : 1) : 0;
    return { r, i0, j0, i1, j1, ax, len, dep, cw, b0: Math.floor((dep - cw) / 2), big: Math.min(w, d) >= 2 && w * d >= 6, cuts: [[], []], hall: [] };
  });
  const reg = new Int32Array(N).fill(-1), role = new Uint8Array(N);              // role: 0 room, 1 corridor, 2 stair hall
  const cell = (q, a, b) => (q.ax ? [q.i0 + b, q.j0 + a] : [q.i0 + a, q.j0 + b]);
  const local = (q, i, j) => (q.ax ? [j - q.j0, i - q.i0] : [i - q.i0, j - q.j0]);
  for (const q of rs) for (let a = 0; a < q.len; a++) for (let b = 0; b < q.dep; b++) { const [i, j] = cell(q, a, b); reg[i + j * nx] = q.r; if (q.big && q.cw && b >= q.b0 && b < q.b0 + q.cw) role[i + j * nx] = 1; }
  const rows = (q, sd) => (q.cw ? (sd ? [q.b0 + q.cw, q.dep] : [0, q.b0]) : sd ? [0, 0] : [0, q.dep]);
  const sideOf = (q, b) => (q.cw ? (b < q.b0 ? 0 : b >= q.b0 + q.cw ? 1 : -1) : 0);
  // main entrance: the longest run of street-side edges, preferring the street-most line
  const runs = []; for (let j = 1; j <= nz; j++) { let a = -1; for (let i = 0; i <= nx; i++) { const on = i < nx && at(i, j - 1) && !at(i, j); if (on && a < 0) a = i; if (!on && a >= 0) { runs.push({ a, b: i, j }); a = -1; } } }
  const jmax = Math.max(...runs.map((r) => r.j)); for (const r of runs) r.sc = (r.b - r.a) - 2.5 * (jmax - r.j); runs.sort((p, q) => q.sc - p.sc);
  const run = runs[0], rl = run.b - run.a, w = o.door2 !== false && rl >= 4 ? 2 : 1;
  const ent = { i: o.entAt ? o.entAt(run, w) : run.a + Math.floor((rl - w) / 2), j: run.j, w, run };
  { const q = rs[reg[ent.i + (ent.j - 1) * nx]], [a, b] = local(q, ent.i, ent.j - 1), sd = sideOf(q, b); if (q.big && sd >= 0) q.lobby = { sd, a0: Math.max(0, q.ax ? a - 1 : a - 1), a1: Math.min(q.len, q.ax ? a + 2 : a + w + 1) }; }
  // stair halls
  const flights = [];
  if (levels >= 2) {
    const cand = rs.filter((q) => q.big && q.len >= 4 && (q.cw ? q.b0 : q.dep) >= 2).sort((p, q) => q.len * q.dep - p.len * p.dep);
    const corr = rs.reduce((t, q) => t + (q.big && q.cw ? q.len : 0), 0), need = Math.max(1, Math.round(corr / 24));
    for (const q of cand) {
      if (flights.length >= need) break;
      const L = q.len >= 5 ? 5 : 4, per = Math.max(1, Math.min(need - flights.length, Math.floor(q.len / 12)));
      for (let n = 0; n < per; n++) {
        let sa = Math.round((q.len - L) * (per === 1 ? (q.len > 10 ? 0.3 : 0.5) : n / (per - 1)));
        if (q.lobby && q.lobby.sd === 0 && sa < q.lobby.a1 && sa + L > q.lobby.a0) sa = q.lobby.a0 >= L ? 0 : Math.max(0, q.len - L);
        if (q.lobby && q.lobby.sd === 0 && sa < q.lobby.a1 && sa + L > q.lobby.a0) continue;
        if (q.hall.some(([x0, x1]) => sa < x1 && sa + L > x0)) continue;
        q.hall.push([sa, sa + L]); const bf = q.cw ? q.b0 - 2 : 0;
        for (let a = sa; a < sa + L; a++) for (let b = 0; b < (q.cw ? q.b0 : q.dep); b++) { const [i, j] = cell(q, a, b); role[i + j * nx] = 2; }
        const fa = sa + (L === 5 ? 1 : 0), [i, j] = cell(q, fa, bf), dir = q.ax ? 1 : 0;
        flights.push({ i, j, dir, cells: [0, 1, 2].map((t) => cell(q, fa + t, bf)), q: q.r, row: bf });
      }
    }
  }
  // room cuts per side
  for (const q of rs) if (q.big) for (const sd of [0, 1]) {
    const [r0, r1] = rows(q, sd); if (r1 <= r0) continue;
    const blocked = sd === 0 ? [...q.hall] : []; if (q.lobby && q.lobby.sd === sd) blocked.push([q.lobby.a0, q.lobby.a1]);
    const cuts = new Set(); for (const [a0, a1] of blocked) { if (a0 > 0) cuts.add(a0); if (a1 < q.len) cuts.add(a1); }
    for (let a = R.pick(o.span || [2, 3]); a < q.len - 1; a += R.pick(o.span || [2, 3])) if (!blocked.some(([x0, x1]) => a > x0 && a < x1) && ![...cuts].some((c) => Math.abs(c - a) < 2)) cuts.add(a);
    q.cuts[sd] = [...cuts].sort((x, y) => x - y);
  }
  const isFlight = (i, j) => flights.some((f) => f.cells.some(([x, z]) => x === i && z === j));
  // walls of one storey
  const walls = (lev) => {
    const out = [], E = (q, a, b, cross, piece) => { if (cross) out.push(q.ax ? [q.i0 + b, q.j0 + a, 0, 0, piece] : [q.i0 + a, q.j0 + b, 1, 0, piece]); else out.push(q.ax ? [q.i0 + b, q.j0 + a, 1, 0, piece] : [q.i0 + a, q.j0 + b, 0, 0, piece]); };
    for (const q of rs) {
      if (!q.big || (lev === 0 && o.open0 && o.open0(q))) continue;
      for (const sd of [0, 1]) {
        const [r0, r1] = rows(q, sd); if (r1 <= r0) continue; const cuts = q.cuts[sd], bounds = [0, ...cuts, q.len];
        let dr = Math.floor((r0 + r1) / 2); if (!q.cw && sd === 0 && q.hall.length && dr === 0) dr = Math.min(1, r1 - 1);
        for (const c of cuts) for (let b = r0; b < r1; b++) E(q, c, b, true, !q.cw && b === dr ? 'door' : 'wall');
        if (!q.cw) continue;
        const B = sd ? q.b0 + q.cw : q.b0;
        for (let t = 0; t < bounds.length - 1; t++) {
          const c0 = bounds[t], c1 = bounds[t + 1];
          if (sd === 0 && q.hall.some(([x0, x1]) => x0 === c0 && x1 === c1)) continue;
          if (lev === 0 && q.lobby && q.lobby.sd === sd && c0 === q.lobby.a0 && c1 === q.lobby.a1) continue;
          const da = c0 + Math.floor((c1 - c0 - 1) / 2); for (let a = c0; a < c1; a++) E(q, a, B, false, a === da ? 'door' : 'wall');
        }
      }
    }
    // boundaries between rectangles
    const pairs = new Map();
    const edge = (i, j, axis, p, c) => {
      const qa = rs[reg[p]], qb = rs[reg[c]]; if (!qa.big || !qb.big || (lev === 0 && o.open0 && (o.open0(qa) || o.open0(qb)))) return;
      if (role[p] === 1 || role[c] === 1) return;
      const key = Math.min(qa.r, qb.r) + ':' + Math.max(qa.r, qb.r); if (!pairs.has(key)) pairs.set(key, []);
      const w = [i, j, axis, 0, 'wall']; pairs.get(key).push([w, role[p] === 2 || role[c] === 2 || isFlight(...[p % nx, Math.floor(p / nx)]) || isFlight(c % nx, Math.floor(c / nx))]); out.push(w);
    };
    for (let j = 0; j < nz; j++) for (let i = 1; i < nx; i++) { const p = i - 1 + j * nx, c = i + j * nx; if (mask[p] && mask[c] && reg[p] !== reg[c]) edge(i, j, 1, p, c); }
    for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) { const p = i + (j - 1) * nx, c = i + j * nx; if (mask[p] && mask[c] && reg[p] !== reg[c]) edge(i, j, 0, p, c); }
    for (const list of pairs.values()) { const ok = list.filter(([, bad]) => !bad); const pick = (ok.length ? ok : list)[Math.floor((ok.length ? ok : list).length / 2)]; pick[0][4] = 'door'; }
    return out;
  };
  return { rs, reg, role, ent, flights, walls };
}

// Outside edges with their run (straight stretch of facade): idx, len, sym (0 at the middle of the run), side, inside cell, role.
function outsideEdges(s, P) {
  const lv = { walls: [] }; perimeter(lv, s.nx, s.nz, s.mask, (i, j, axis, face, side) => side);
  const E = lv.walls.map(([i, j, axis, face, side]) => { const ci = axis ? (face > 0 ? i - 1 : i) : i, cj = axis ? j : face > 0 ? j - 1 : j; return { i, j, axis, face, side, t: axis ? j : i, line: axis ? i : j, ci, cj, role: P.role[ci + cj * s.nx] }; });
  const groups = new Map(); for (const e of E) { const key = e.axis + ':' + e.face + ':' + e.line; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(e); }
  for (const list of groups.values()) {
    list.sort((p, q) => p.t - q.t); let s0 = 0;
    for (let n = 1; n <= list.length; n++) if (n === list.length || list[n].t !== list[n - 1].t + 1) { const len = n - s0; for (let t = s0; t < n; t++) { const e = list[t]; e.idx = t - s0; e.len = len; e.sym = Math.floor(Math.abs(2 * e.idx - (len - 1)) / 2); e.end = e.idx === 0 || e.idx === len - 1; } s0 = n; }
  }
  return E;
}

// ------------------------------------------------------------------------------------------------ the shared builder
// look = { styles, base, h0 (ground storey height: number or fn), plan (plan options), pick(e, k, X) -> piece | [piece, opt] | null,
//          att(e, k, X, piece) -> [[piece, opt], ...], entrance(X) -> [[piece, opt], ...] on the main entrance edge, roof(X), draw(X) }
function build(s, look) {
  const R = RNG(((s.seed >>> 0) ^ look.salt) >>> 0), levels = Math.max(1, Math.min(s.levels || 1, look.maxLevels || 40));
  const style = typeof look.styles === 'function' ? look.styles(R, s) : R.pick(look.styles), bp = newBlueprint(s.nx, s.nz, style, levels);
  bp.seed = s.seed; bp.base = look.base ?? 0.45; bp.roofMask = s.mask;
  const h0 = typeof look.h0 === 'function' ? look.h0(levels, s) : look.h0; if (h0) bp.levels[0].h = h0;
  const area = s.mask.reduce((t, v) => t + v, 0) * CELL * CELL;
  const X = { s, R, bp, levels, area, S: STYLES[style], style, top: 0 }; X.top = bp.base + bp.levels.reduce((t, L) => t + L.h, 0);
  if (look.prep) look.prep(X);
  const P = plan(s, R, levels, { ...(look.plan || {}), ...(X.plan || {}) }); X.P = P; X.ent = P.ent;
  const E = outsideEdges(s, P); X.E = E;
  // back door: middle of the longest yard-side run, off the stair flights
  const backs = E.filter((e) => e.side === 'back' && e.role !== 2); backs.sort((p, q) => q.len - p.len || p.sym - q.sym); X.back = area > 80 && backs.length ? backs[0] : null;
  X.isEnt = (e) => e.side === 'front' && e.j === P.ent.j && e.i >= P.ent.i && e.i < P.ent.i + P.ent.w;
  for (let k = 0; k < levels; k++) {
    const L = bp.levels[k]; L.floor.set(s.mask);
    if (k > 0) for (const f of P.flights) for (const [i, j] of f.cells) L.floor[i + j * s.nx] = 0;
    if (k < levels - 1) for (const f of P.flights) L.stairs.push([f.i, f.j, f.dir]);
    L.walls.push(...P.walls(k));
    for (const e of E) {
      e.k = k; e.top = k === levels - 1;
      let p = null;
      if (k === 0 && X.isEnt(e)) p = e.i === P.ent.i ? (P.ent.w === 2 ? 'pub_door2' : look.door1 || 'door_glass') : 'pub_span';
      else if (k === 0 && X.back === e) p = 'door';
      else p = look.pick(e, k, X);
      if (!p) continue; const [piece, opt] = Array.isArray(p) ? p : [p, null];
      L.walls.push([e.i, e.j, e.axis, e.face, piece, null, opt]);
      if (k === 0 && X.back === e) L.att.push([e.i, e.j, e.axis, e.face, 'pub_porch', null]);
      if (k === 0 && X.isEnt(e) && e.i === P.ent.i) for (const [ap, ao] of look.entrance(X)) L.att.push([e.i, e.j, e.axis, e.face, ap, ao]);
      if (look.att) for (const [ap, ao] of look.att(e, k, X, piece)) L.att.push([e.i, e.j, e.axis, e.face, ap, ao]);
    }
  }
  bp.roof = look.roof(X);
  const fns = [roofKit(X, look.roofKit), ...(look.draw ? [look.draw(X)] : [])].filter(Boolean);
  bp.draw = (g, lod) => { for (const f of fns) f(g, lod); };
  return bp;
}
// Roof clutter on flat roofs: vent stacks and hatch huts, or chillers on air-conditioned offices.
function roofKit(X, kind) {
  if (X.bp.roof.type !== 'flat' || !kind) return null;
  const { s, R, top } = X, items = [];
  const big = rects(s.nx, s.nz, s.mask).filter(([i0, j0, i1, j1]) => i1 - i0 >= 3 && j1 - j0 >= 3).sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1])).slice(0, 3);
  for (const [i0, j0, i1, j1] of big) { const n = Math.min(4, Math.max(1, Math.round((i1 - i0) * (j1 - j0) / 70))); for (let t = 0; t < n; t++) items.push([R.range(i0 + 1.2, i1 - 1.2) * CELL, R.range(j0 + 1.2, j1 - 1.2) * CELL, kind === 'plant' && R.chance(0.7) ? 'plant' : t === 0 ? 'hatch' : 'vent']); }
  return (g, lod) => {
    for (const [x, z, t] of items) {
      if (t === 'plant') { g.box('metal_corrugated', x - 1.1, top + 0.3, z - 0.7, x + 1.1, top + 1.5, z + 0.7, { skip: 'y', color: grey(0.85) }); if (!lod) { g.box('metal_dark', x - 1.0, top + 1.5, z - 0.6, x + 1.0, top + 1.56, z + 0.6, { skip: 'y' }); for (const d of [-0.9, 0.9]) g.box('steel', x + d - 0.05, top, z - 0.6, x + d + 0.05, top + 0.3, z + 0.6, { skip: 'yY' }); } }
      else if (t === 'hatch') { g.box('concrete', x - 0.9, top, z - 0.8, x + 0.9, top + 2.1, z + 0.8, { skip: 'y', color: grey(0.9) }); if (!lod) g.box('metal_paint', x - 0.45, top + 0.05, z + 0.8, x + 0.45, top + 1.95, z + 0.82, { only: 'Z', color: grey(0.35) }); }
      else { g.box('brick_yellow_b', x - 0.5, top, z - 0.35, x + 0.5, top + 1.1, z + 0.35, { skip: 'y' }); if (!lod) g.box('concrete', x - 0.6, top + 1.1, z - 0.45, x + 0.6, top + 1.17, z + 0.45); }
    }
  };
}
const flat = () => ({ type: 'flat', parapet: true });
const hip = (tint, pitch = 0.38) => ({ type: 'hip', pitch, mat: 'public_roof', tint, overhang: 0.6 });
const acAtt = (X, e, k, p, chance = 0.22) => (k > 0 && e.side !== 'front' && /win/.test(p) && X.R.chance(chance) ? [['ac', null]] : k > 0 && /win/.test(p) && X.R.chance(chance * 0.5) ? [['ac', null]] : []);
// Windows on every second cell, symmetric about the middle of each run (middle cell or pair gets a window).
const alt = (e) => e.sym % 2 === 0;
const SCALE = { area: [0, 1e9] };

// ------------------------------------------------------------------------------------------------ generators
// Polyclinic / hospital / pharmacy. Pharmacies (< 250 m², 1-2 storeys) get a porch, DORIXONA and the green cross; hospitals
// (> 1,600 m² or 5+ storeys) KASALXONA and an emergency entrance (TEZ YORDAM) on a side. One-storey clinics get a hipped roof.
defGenerator('pub_clinic', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['MED'], levels: [1, 12], weight: 3 },
  gen: (s) => build(s, {
    salt: 0x3c11, base: 0.6,
    styles: (R) => R.pick(['pub_clinic_white', 'pub_clinic_white', 'pub_clinic_cream', 'pub_clinic_mint', 'pub_clinic_blue', 'pub_clinic_tile', 'pub_clinic_tile']),
    prep(X) { X.pharm = X.area < 250 && X.levels <= 2; X.hosp = !X.pharm && (X.area > 1600 || X.levels >= 5); X.plan = { door2: !X.pharm, span: [2, 3] }; },
    door1: 'door_glass',
    pick(e, k, X) {
      if (k === 0 && X.hosp && !X.er && (e.side === 'right' || e.side === 'left') && e.len >= 4 && e.sym === 0 && e.role !== 2) { X.er = e; return 'pub_door2'; }
      if (X.er && k === 0 && e.axis === X.er.axis && e.face === X.er.face && e.line === X.er.line && e.t === X.er.t + 1) return 'pub_span';
      if (e.side === 'front') return e.end && e.len >= 5 ? 'wall' : 'pub_clinic_win';
      if (e.side === 'back') return e.idx % 3 === 2 ? 'wall' : 'pub_clinic_win';
      return e.len <= 6 ? (e.sym === 0 ? 'pub_clinic_win' : 'wall') : alt(e) ? 'pub_clinic_win' : 'wall';
    },
    entrance: (X) => (X.pharm ? [['pub_porch', { word: 'DORIXONA', col: k(hex(0x1d7a54), 2) }], ['pub_pharmacy_cross', { x: -0.3 }]] : [['pub_canopy', { word: X.hosp ? 'KASALXONA' : 'POLIKLINIKA', health: true }]]),
    att(e, lv, X, p) { const out = acAtt(X, e, lv, p, 0.2); if (lv === 0 && X.er === e) out.push(['pub_canopy', { word: 'TEZ YORDAM', d: 4.0, y: 3.2, stripe: k(RED, 1.6), ramp: false }]); return out; },
    roof: (X) => (X.levels === 1 || (X.levels === 2 && X.R.chance(0.25)) ? hip(X.R.pick([ROOF.red, ROOF.red, ROOF.green, ROOF.grey])) : flat()),
    roofKit: 'vent',
  }),
});

// District police department: barred ground floor, MILITSIYA over a guarded entrance with a booth and a flag, radio mast on the roof.
defGenerator('pub_police', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['POLICE'], levels: [1, 12], area: [150, 1e9], weight: 2 },
  gen: (s) => build(s, {
    salt: 0x9011, base: 0.6, styles: ['pub_police_grey', 'pub_police_white', 'pub_police_white'],
    pick: (e) => (e.side === 'front' || e.len > 4 ? (alt(e) ? 'pub_police_win' : 'wall') : e.sym === 0 ? 'pub_police_win' : 'wall'),
    entrance: (X) => [['pub_canopy', { word: 'MILITSIYA', ramp: false, stripe: k(BLUE, 1.5) }], ['pub_flag', { x: 2 * CELL + 0.3, y: 3.6 }], ...(X.ent.run.b - X.ent.i >= 5 ? [['pub_booth', { }]] : [])].map(([p, o]) => (p === 'pub_booth' ? [p, o] : [p, o])),
    att(e, k, X, p) { const out = acAtt(X, e, k, p, 0.25); if (k === 0 && e.side === 'front' && e.j === X.ent.j && e.i === X.ent.i + 4 && X.ent.run.b > e.i) out.push(['pub_booth', null]); return out; },
    roof: flat, roofKit: 'vent',
    draw(X) {
      const { s, R, top } = X, cells = rects(s.nx, s.nz, s.mask).sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1]))[0];
      const x = (cells[0] + 1.5) * CELL, z = (cells[1] + 1.5) * CELL;
      return (g, lod) => {
        g.bar('steel', [x, top, z], [x, top + 7, z], 0.05, 0.03, { seg: lod ? 3 : 5 }); if (lod) return;
        for (const a of [0, 2.1, 4.2]) g.bar('steel', [x, top + 5, z], [x + Math.cos(a) * 2.2, top + 0.05, z + Math.sin(a) * 2.2], 0.008, 0.008, { seg: 3 });
        for (const h of [6, 6.6]) g.bar('steel', [x - 0.5, top + h, z], [x + 0.5, top + h, z], 0.015, 0.015, { seg: 4 });
      };
    },
  }),
});

// Neighbourhood police post / mahalla office: one storey, cream walls, barred windows, porch with sign and flag, hipped red or green roof.
defGenerator('pub_police_post', {
  use: { struct: ['PUBLIC', 'BLOCK', 'HOUSE', 'SMALL'], kinds: ['POLICE'], levels: [1, 1], area: [0, 700], weight: 3 },
  gen: (s) => build(s, {
    salt: 0x9077, base: 0.45, styles: ['pub_police_cream', 'pub_police_cream', 'pub_police_white'], plan: { door2: false, span: [2, 3] }, door1: 'door',
    pick: (e) => (e.len <= 3 ? (e.sym === 0 ? 'pub_police_win' : 'wall') : alt(e) ? 'pub_police_win' : 'wall'),
    entrance: (X) => [['pub_porch', { word: X.R.chance(0.6) ? 'MILITSIYA' : 'MAHALLA', w: 1.8, col: grey(0.85) }], ['pub_flag', { x: CELL + 0.6, y: 2.6 }]],
    att: (e, k, X, p) => (/win/.test(p) && X.R.chance(0.3) ? [['ac', { y: 0.3 }]] : []),
    roof: (X) => hip(X.R.chance(0.6) ? ROOF.red : ROOF.green, 0.32),
  }),
});

// 1970s office / institute: concrete fins on the street side, ribbon windows behind, entrance canopy (POCHTA on some).
defGenerator('pub_office_sov', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['OFFICE', 'TRANSPORT'], levels: [1, 16], weight: 3 },
  gen: (s) => build(s, {
    salt: 0x5077, base: 0.45, styles: ['pub_sov_a', 'pub_sov_b', 'pub_sov_c'],
    pick: (e) => (e.side === 'front' ? (e.end && e.len >= 6 ? 'wall' : 'pub_fin') : e.side === 'back' ? (e.end && e.len >= 6 ? 'wall' : 'pub_ribbon') : e.len >= 8 ? (e.sym % 3 === 2 ? 'wall' : 'pub_ribbon') : 'wall'),
    entrance: (X) => [['pub_canopy', { word: X.s.seed % 10 < 3 ? 'POCHTA' : null, d: 2.8 }]],
    att: (e, k, X, p) => (k > 0 && e.side !== 'front' && p === 'pub_ribbon' && X.R.chance(0.15) ? [['ac', null]] : []),
    roof: flat, roofKit: 'vent',
  }),
});

// 1950s office / post office: cream plaster, white pilasters between tall windows, a cornice, a small pedimented portico, hipped roof.
defGenerator('pub_office_classic', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['OFFICE'], levels: [1, 5], weight: 2 },
  gen: (s) => build(s, {
    salt: 0xc1a5, base: 0.75, styles: ['pub_classic_a', 'pub_classic_b', 'pub_classic_c'],
    pick: (e) => (e.side === 'back' ? (alt(e) ? 'pub_classic_win' : 'wall') : e.len <= 2 ? 'pub_pilaster' : alt(e) ? 'pub_classic_win' : 'pub_pilaster'),
    entrance: (X) => (X.ent.w === 2 && X.ent.i - X.ent.run.a >= 1 && X.ent.run.b - X.ent.i >= 3 ? [] : [['pub_canopy', { word: X.s.seed % 10 < 4 ? 'POCHTA' : null }]]),
    att(e, k, X, p) {
      const out = acAtt(X, e, k, p, 0.25); if (e.top && e.side !== 'back') out.push(['pub_cornice', null]);
      if (k === 0 && X.ent.w === 2 && e.side === 'front' && e.j === X.ent.j && e.i === X.ent.i - 1 && X.ent.run.b - X.ent.i >= 3) out.push(['pub_portico', { cells: 4, word: X.s.seed % 10 < 4 ? 'POCHTA' : null, rcol: ROOF.grey }]);
      return out;
    },
    roof: () => hip(ROOF.grey, 0.32),
  }),
});

// Business centre / bank: blue curtain wall in a frame of composite panels, glazed lobby under a dark sign band (BANK), cash machines.
defGenerator('pub_office_glass', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['OFFICE'], levels: [1, 40], weight: 2 },
  gen: (s) => build(s, {
    salt: 0x61a5, base: 0.3, styles: ['pub_glass_grey', 'pub_glass_grey', 'pub_glass_dark', 'pub_glass_beige'], h0: 4.5,
    prep(X) { X.bank = X.s.seed % 10 < 6; },
    pick(e, k, X) {
      if (e.side === 'front' || (e.len >= 4 && X.levels >= 4 && e.side !== 'back')) return e.end && e.len >= 5 ? 'wall' : 'pub_curtain';
      if (k === 0 && e.side !== 'back') return alt(e) ? 'pub_curtain' : 'wall';
      return alt(e) ? 'win_tall' : 'wall';
    },
    entrance: (X) => [['pub_canopy', { ramp: true, d: 2.2, y: 3.3 }]],
    att(e, k, X, p) {
      const out = [];
      if (k === 0 && e.side === 'front' && e.len >= 3) out.push(['pub_band', { word: X.bank && e.j === X.ent.j && e.i === X.ent.i + (X.ent.w === 2 ? 1 : 0) ? 'BANK' : null }]);
      if (k === 0 && X.bank && e.side === 'front' && e.j === X.ent.j && e.i === X.ent.i + X.ent.w + 1 && p === 'pub_curtain') out.push(['pub_atm', null]);
      return out;
    },
    roof: flat, roofKit: 'plant',
  }),
});

// District administration: symmetric cream building, giant portico (two storeys) with a pediment and HOKIMIYAT, flagpoles in front,
// white pilasters and cornice, hipped dark-grey roof with solar panels.
defGenerator('pub_hokimiyat', {
  use: { struct: ['PUBLIC'], kinds: ['OFFICE'], levels: [2, 5], area: [500, 6000], weight: 0.6 },
  gen(s) {
    const fill = s.mask.reduce((t, v) => t + v, 0) / (s.nx * s.nz); if (s.nx < 16 || fill < 0.4) return null;
    return build(s, {
      salt: 0x40c1, base: 0.9, styles: ['pub_hokim_a', 'pub_hokim_b'], maxLevels: 5,
      plan: { entAt: (run, w) => run.a + Math.floor((run.b - run.a - w) / 2) },
      pick: (e) => (e.side === 'back' ? (alt(e) ? 'pub_classic_win' : 'wall') : alt(e) ? 'pub_classic_win' : 'pub_pilaster'),
      entrance: () => [],
      att(e, k, X, p) {
        const out = []; if (e.top && e.side !== 'back') out.push(['pub_cornice', null]);
        if (k > 0 && e.side === 'back' && /win/.test(p) && X.R.chance(0.35)) out.push(['ac', null]);
        const n = X.ent.run.b - X.ent.run.a >= 10 ? 6 : 4, i0 = X.ent.i - (n - 2) / 2;
        if (k === 0 && e.side === 'front' && e.j === X.ent.j && e.i === i0 && i0 >= X.ent.run.a) out.push(['pub_portico', { cells: n, h: Math.min(2, X.levels) * 3.0, word: 'HOKIMIYAT', d: 3.4 }]);
        return out;
      },
      roof: () => hip(ROOF.grey, 0.3),
      draw(X) {
        const { s: sp, top, ent, bp } = X, base = bp.base, poles = [];
        const xc = (ent.i + ent.w / 2) * CELL, zf = ent.j * CELL + 9;
        for (const dx of [-4, 0, 4]) poles.push([xc + dx, zf]);
        const roofR = rects(sp.nx, sp.nz, sp.mask).sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1]))[0];
        return (g, lod) => {
          for (const [x, z] of poles) { flag(g, [x, -base + base, z], [0, 9, 0], lod, 0.9); if (!lod) g.box('concrete', x - 0.3, 0, z - 0.3, x + 0.3, 0.3, z + 0.3, { skip: 'y' }); }
          // solar panels on the front and back slopes of the main roof
          const [i0, j0, i1, j1] = roofR, x0 = i0 * CELL, x1 = i1 * CELL, z0 = j0 * CELL, z1 = j1 * CELL; if (x1 - x0 < z1 - z0 || lod > 1) return;
          const ov = 0.6, pitch = 0.3, yb = top - ov * pitch, span = (z1 - z0 + 2 * ov), H = span / 2 * pitch, zm = (z0 + z1) / 2, hl = span / 2;
          for (const sd of [1, -1]) {
            const ze = sd > 0 ? z1 + ov : z0 - ov, za = ze - sd * 1.0, zb = zm + sd * 0.8, ya = yb + Math.abs(ze - za) * pitch + 0.1, yb2 = yb + Math.abs(ze - zb) * pitch + 0.1;
            const xa = x0 - ov + hl + 0.8, xe = x1 + ov - hl - 0.8; if (xe - xa < 3) continue;
            const n = Math.max(1, Math.floor((xe - xa) / 1.05));
            for (let t = 0; t < n; t++) { const u0 = xa + t * (xe - xa) / n + 0.02, u1 = xa + (t + 1) * (xe - xa) / n - 0.02; if (sd > 0) g.quad('public_glass', [u0, ya, za], [u1, ya, za], [u1, yb2, zb], [u0, yb2, zb], { color: grey(0.35) }); else g.quad('public_glass', [u1, ya, za], [u0, ya, za], [u0, yb2, zb], [u1, yb2, zb], { color: grey(0.35) }); }
            if (!lod) for (const zz of [za, zb]) { const yy = zz === za ? ya : yb2; g.box('steel', xa, yy - 0.03, zz - 0.03, xe, yy + 0.01, zz + 0.03, { only: 'Yz' + 'Z' }); }
          }
          void H;
        };
      },
    });
  },
});

// Hotel: glazed lobby under a deep canopy with MEHMONXONA, a grid of balconies on the street side, a rooftop sign on taller ones.
defGenerator('pub_hotel', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['HOTEL'], levels: [1, 30], weight: 3 },
  gen: (s) => build(s, {
    salt: 0x4071, base: 0.3, styles: ['pub_hotel_a', 'pub_hotel_b', 'pub_hotel_c', 'pub_hotel_d'], h0: (lv) => (lv >= 3 ? 4.5 : 3.0), plan: { span: [2] },
    pick(e, k, X) {
      if (k === 0) return e.side === 'front' ? (X.levels >= 3 ? 'pub_tall_win' : alt(e) ? 'win' : 'wall') : alt(e) ? 'win' : 'wall';
      if (e.side === 'front' && e.len >= 2) return e.idx % 2 === 0 && e.idx < e.len - 1 ? 'balcony_door' : 'win';
      return e.side === 'back' || e.len > 4 ? (alt(e) ? 'win' : 'wall') : e.sym === 0 ? 'win' : 'wall';
    },
    entrance: () => [['pub_canopy', { word: 'MEHMONXONA', d: 3.6, y: 3.3, ramp: true }]],
    att(e, k, X, p) { if (p === 'balcony_door') return [['pub_balc', { cells: 2 }]]; return k > 0 && e.side !== 'front' && p === 'win' && X.R.chance(0.45) ? [['ac', null]] : []; },
    roof: flat, roofKit: 'vent',
    draw(X) {
      if (X.levels < 4) return null; const { top, ent } = X, xc = (ent.i + ent.w / 2) * CELL, z = ent.j * CELL - 1.2, w = Math.min(9, (ent.run.b - ent.run.a) * CELL - 2);
      return (g, lod) => {
        g.push(M.translate(xc, top + 0.7, z)); sign(g, 'MEHMONXONA', 0, 0, w, 0, lod);
        if (!lod) { for (const u of [-w / 2 + 0.3, 0, w / 2 - 0.3]) g.box('steel', u - 0.04, -0.7, -0.6, u + 0.04, w / 4, -0.12); g.box('steel', -w / 2, -0.1, -0.6, w / 2, -0.04, -0.12); }
        g.pop();
      };
    },
  }),
});

// Bus / rail station building: tall hall windows behind a platform canopy along the whole street side, ticket window, AVTOBUS sign.
defGenerator('pub_station', {
  use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['TRANSPORT'], levels: [1, 6], weight: 3 },
  gen: (s) => build(s, {
    salt: 0x57a7, base: 0.3, styles: ['pub_station_a', 'pub_station_b'], h0: 4.5,
    pick: (e, k) => (k === 0 ? (e.side === 'front' || e.len >= 6 ? (e.side === 'back' ? (alt(e) ? 'win' : 'wall') : 'pub_tall_win') : alt(e) ? 'win' : 'wall') : e.side === 'front' || e.len > 4 ? (alt(e) ? 'pub_clinic_win' : 'wall') : 'wall'),
    entrance: () => [],
    att(e, k, X, p) {
      const out = [];
      if (k === 0 && e.side === 'front' && e.j === X.ent.j) {
        const mid = e.i === X.ent.i + X.ent.w / 2 - (X.ent.w === 2 ? 1 : 0.5) || (X.ent.w === 1 && e.i === X.ent.i);
        out.push(['pub_shelter', { post: e.idx % 2 === 0, last: e.idx === e.len - 1, bench: p !== 'pub_door2' && p !== 'pub_span' && e.idx % 3 === 1, word: mid && X.ent.w === 2 && e.i === X.ent.i ? 'AVTOBUS' : null }]);
        if (e.i === X.ent.i + X.ent.w + 1 && p === 'pub_tall_win') out.push(['pub_sign_kassa', { y: 3.0, w: 1.4 }]);
      }
      return out.concat(acAtt(X, e, k, p, 0.2));
    },
    roof: (X) => (X.levels === 1 && X.area < 400 ? hip(ROOF.red, 0.3) : flat()), roofKit: 'vent',
  }),
});

// Fire station: a row of red garage doors on a 4.5 m ground floor (open hall behind them), O'T O'CHIRISH over the doors, drill tower.
defGenerator('pub_fire', {
  use: { struct: ['PUBLIC', 'BLOCK', 'INDUSTRIAL'], kinds: ['FIRE'], levels: [1, 4], weight: 3 },
  gen(s) {
    return build(s, {
      salt: 0xf12e, base: 0.15, styles: ['pub_fire_white', 'pub_fire_white', 'pub_fire_brick'], h0: 4.5,
      plan: {
        door2: false, entAt: (run) => (run.b - run.a >= 5 ? run.a + 1 : run.a + Math.floor((run.b - run.a) / 2)),
        open0: (q) => q.garage,
      },
      prep(X) {
        // garages: on the longest street-side run, each 2 cells with a 1-cell pier between, leaving the end cells for a door
        const { s: sp } = X, runs = []; for (let j = 1; j <= sp.nz; j++) { let a = -1; for (let i = 0; i <= sp.nx; i++) { const on = i < sp.nx && sp.mask[i + (j - 1) * sp.nx] && (j === sp.nz || !sp.mask[i + j * sp.nx]); if (on && a < 0) a = i; if (!on && a >= 0) { runs.push([a, i, j]); a = -1; } } }
        runs.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]) + (q[2] - p[2]) * 3); const [a, b, j] = runs[0], n = b - a; X.gar = new Set(); X.garJ = j;
        if (n >= 3) { const z0 = n >= 5 ? a + 2 : a, z1 = n >= 5 ? b - 1 : b, G = Math.min(5, Math.floor((z1 - z0 + 1) / 3)); const st = z0 + Math.floor((z1 - z0 - (3 * G - 1)) / 2); for (let t = 0; t < G; t++) X.gar.add(st + 3 * t); }
        X.plan = {}; const gar = X.gar, gj = j; X.plan.open0 = (q) => [...gar].some((i) => i >= q.i0 && i < q.i1 && gj - 1 >= q.j0 && gj - 1 < q.j1);
      },
      pick(e, k, X) {
        if (k === 0 && e.side === 'front' && e.j === X.garJ) { if (X.gar.has(e.i)) return 'pub_garage'; if (X.gar.has(e.i - 1)) return 'pub_span'; return 'win'; }
        return e.side === 'front' || e.len > 4 ? (alt(e) ? 'win' : 'wall') : e.sym === 0 ? 'win' : 'wall';
      },
      entrance: () => [['pub_porch', { col: k(RED, 1.6) }]],
      att(e, k, X, p) {
        const out = []; const gs = [...X.gar].sort((a, b) => a - b);
        if (k === 0 && gs.length && e.side === 'front' && e.j === X.garJ && e.i === gs[Math.floor((gs.length - 1) / 2)]) out.push(['pub_sign', { word: 'O\'T O\'CHIRISH', w: Math.min(5.2, gs.length * 3), x: gs.length % 2 ? CELL : (gs.length === 2 ? 2.25 * CELL : 2.25 * CELL), y: 4.0 }]);
        if (k > 0 && /win/.test(p) && e.side !== 'front' && X.R.chance(0.25)) out.push(['ac', null]);
        return out;
      },
      roof: flat, roofKit: 'vent',
      draw(X) {
        // drill / hose tower standing on the roof at a back corner: 3 x 3 m, two storeys of openings, louvred top
        const { s: sp, top } = X; let ci = -1, cj = -1;
        for (let j = 0; j < sp.nz && ci < 0; j++) for (let i = sp.nx - 1; i >= 0; i--) if (sp.mask[i + j * sp.nx] && i >= 1 && sp.mask[i - 1 + j * sp.nx] && j + 1 < sp.nz && sp.mask[i + (j + 1) * sp.nx] && sp.mask[i - 1 + (j + 1) * sp.nx]) { ci = i - 1; cj = j; break; }
        if (ci < 0) return null; const x0 = ci * CELL + 0.15, z0 = cj * CELL + 0.15, x1 = x0 + 2.7, z1 = z0 + 2.7, H = X.levels <= 2 ? 9 : 6, S = X.S;
        return (g, lod) => {
          g.box(S.ext, x0, top, z0, x1, top + H, z1, { skip: 'y', color: S.extTint }); g.box('concrete', x0 - 0.15, top + H, z0 - 0.15, x1 + 0.15, top + H + 0.25, z1 + 0.15);
          for (let f = 0; f < 3; f++) { const y = top + 1.0 + f * (H - 1.6) / 3; g.box('glass', x0 + 0.9, y, z1, x1 - 0.9, y + 1.2, z1 + 0.01, { only: 'Z', fit: true, color: grey(0.6) }); if (!lod) g.box('concrete', x0 + 0.8, y - 0.08, z1, x1 - 0.8, y, z1 + 0.12, { skip: 'z' }); }
          if (lod) return; g.box('metal_dark', x0 + 0.3, top + H - 1.6, z1, x1 - 0.3, top + H - 0.3, z1 + 0.02, { only: 'Z' });
          for (let t = 0; t < 5; t++) g.box('metal_paint', x0 + 0.3, top + H - 1.55 + t * 0.26, z1, x1 - 0.3, top + H - 1.5 + t * 0.26, z1 + 0.1, { skip: 'z', color: k(RED, 1.5) });
          g.bar('steel', [x1 - 0.3, top + H + 0.25, z0 + 0.4], [x1 - 0.3, top + H + 4.5, z0 + 0.4], 0.04, 0.025, { seg: 4 });
        };
      },
    });
  },
});
