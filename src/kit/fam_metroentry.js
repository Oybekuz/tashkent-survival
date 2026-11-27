// Street entrances of the underground metro stations of Tashkent: the stair down from the pavement with its parapets, canopy
// or pavilion, signs and lights, the cut in the ground it needs, and the underpass corridor from the stair foot to the
// station vestibule (the vestibule, platforms and tunnels belong to fam_metro).
//
// Research: design/research/metroentry/NOTES.md. Per-entrance data (type, size, bearing): src/kit/metroentry_data.js.
//
// Frame of every entrance part: origin = centre of the top step nose at pavement level (y = 0); the stair descends toward
// -z; the open (street) side faces +z; x runs across the stair. Placement: yaw = -bearing (compass bearing of the walk
// down), so local -z maps to the bearing; see `mentryPlace()`.
//
// Parts (all `player: false`: one-off city structures):
//   mentry_<type>_<variant>    one entrance: stair, pit walls, parapets, canopy / pavilion, signs, lamps
//   mentry_sign_<variant>      the free-standing "M" post (also used alone for entrances inside buildings)
//   mentry_corr                one 3.0 m bay of underpass corridor (instanced along the path), mentry_corr_end the doors
//                              into the vestibule, mentry_corr_turn a 90-degree corner
// meta.pit = [x0, z0, x1, z1, depth]: the rectangle of ground the part needs cut away (terrain hole); meta.stair = flights.
import { def, getPart, PARTS as PARTS_REF } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { STATIONS, ENTRANCES, TYPES, OPENINGS as OPENINGS_DATA } from './metroentry_data.js';

defMaterial('mentry_polycarb', { color: [1, 1, 1], rough: 0.5, metal: 0.0, double: true });          // cellular polycarbonate, tinted per vertex
defMaterial('mentry_steel', { color: [1, 1, 1], rough: 0.32, metal: 0.85 });                          // brushed stainless handrails, trims
defMaterial('mentry_lattice', { color: [1, 1, 1], rough: 0.5, metal: 0.2, double: true });          // perforated screen strips (two-sided)
defMaterial('mentry_glass', { color: [0.30, 0.38, 0.40], rough: 0.06, metal: 0.45, double: true });   // pavilion glazing (opaque like all kit glass)

// ---------------------------------------------------------------------------------------------------------- dimensions
// Stair: riser 0.15 m, going 0.33 m (2r + g = 0.63 m); at most 16 risers per flight, landings 1.6 m (estimated from Soviet
// underpass practice and pano step counts, see NOTES.md). Underpass: floor 4.2 m below the pavement, clear height 2.7 m,
// roof slab 0.4 m.
export const RISE = 0.15, GOING = 0.33, MAX_FLIGHT = 16, LANDING = 1.6, CLEAR = 2.7, WALL = 0.3, PARAPET = 1.0;
const TAU = Math.PI * 2;
const sc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const jit = (R, c, a = 0.06) => { const k = 1 + R.range(-a, a); return [c[0] * k, c[1] * k, c[2] * k]; };
const seedOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

// Colours (sRGB hex -> linear; marble texture is light, so tints near the stone colour work as multipliers)
export const COL = {
  granite_red: hex(0x9a5a4c), granite_green: hex(0x8f9a90), granite_brown: hex(0xb39a80), granite_beige: hex(0xcfc6b6), granite_bluegrey: hex(0x5f6670),
  concrete_grey: hex(0xb4b0a8), plaster_white: hex(0xe2ded6), pc_brown: [0.42, 0.36, 0.3], granite_grey: hex(0x9c9a96), granite_dark: hex(0x5d5a57), travertine: hex(0xe6d8bd), marble_white: hex(0xf0ebe0),
  steel: hex(0x9aa0a4), arch_white: hex(0xe8e8e4), arch_grey: hex(0x8a9094), arch_blue: hex(0x3d6f9e),
  pc_clear: [0.15, 0.19, 0.22], pc_milky: [0.3, 0.32, 0.33], pc_smoke: [0.07, 0.08, 0.09], pc_blue: [0.12, 0.18, 0.25],
  line_red: hex(0xd8262b), line_blue: hex(0x1f64b4), line_green: hex(0x2a9a4b),
  m_blue: hex(0x1d4fa3), lattice: hex(0xe4e6e4), m_red: hex(0xc8102e), sign_white: hex(0xf4f4f2), tile_wall: hex(0xe9e4d8), floor: hex(0xb9b2a6), ceiling: hex(0xdedad2),
};

// Stair geometry for a given depth: list of flights and landings in local z (top nose at z = 0, walking toward -z).
// Returns { flights: [{ z0, z1, y0, y1, n }], landings: [{ z0, z1, y }], zFoot, depth }.
// o (optional, from the entrance spec): risers (count), going, landing — used where a vestibule wall stands close in front of
// the stair foot: the same length of stair takes a deeper drop with steeper risers, or a shorter one with a tighter going.
export function stairPlan(depth, o = {}) {
  const n = o.risers || Math.max(2, Math.round(depth / RISE)), nf = Math.ceil(n / MAX_FLIGHT), r = depth / n, G = o.going || GOING, LD = o.landing || LANDING;
  const flights = [], landings = []; let z = 0, y = 0, left = n;
  for (let k = 0; k < nf; k++) {
    const m = Math.round(left / (nf - k)); left -= m;
    const run = (m - 1) * G; flights.push({ z0: z, z1: z - run, y0: y, y1: y - m * r, n: m, r, g: G });
    z -= run; y -= m * r;
    if (k < nf - 1) { landings.push({ z0: z, z1: z - LD, y }); z -= LD; }
  }
  return { flights, landings, zFoot: z, depth, r, g: G };
}
// Height of the stair surface (tread top) at local z.
export function stairY(P, z) {
  if (z >= 0) return 0;
  for (const f of P.flights) if (z <= f.z0 && z >= f.z1) { const i = Math.ceil((f.z0 - z) / f.g - 1e-6); return f.y0 - Math.min(f.n, Math.max(1, i)) * f.r; }
  for (const l of P.landings) if (z <= l.z0 && z >= l.z1) return l.y;
  return -P.depth;
}
// z where the underground roof begins: the stair below it keeps 2.3 m headroom under the slab soffit (y = -depth + CLEAR).
export function mouthZ(P) {
  const soffit = -P.depth + CLEAR;
  for (let z = 0; z > P.zFoot - 0.01; z -= 0.05) if (stairY(P, z) <= soffit - 2.3) return Math.min(z, P.zFoot + 0.5);
  return P.zFoot;
}

// ---------------------------------------------------------------------------------------------------------- small helpers
// Brushed steel tube between two points.
const tube = (g, a, b, r, seg) => g.bar('mentry_steel', a, b, r, r, { seg, color: COL.steel });
// Quad on a wall plane x = const, between z0 and z1, bottom following f(z) (piecewise linear: pass the break points), top yT.
function wallStrip(g, mat, x, pts, yT, face, color) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [za, ya] = pts[i], [zb, yb] = pts[i + 1]; if (Math.abs(zb - za) < 1e-4) continue;
    const a = [x, ya, za], b = [x, yb, zb], c = [x, yT, zb], d = [x, yT, za];
    if ((face > 0) === (zb < za)) g.quad(mat, a, b, c, d, { color, uv: [[za, ya], [zb, yb], [zb, yT], [za, yT]] });
    else g.quad(mat, b, a, d, c, { color, uv: [[zb, yb], [za, ya], [za, yT], [zb, yT]] });
  }
}
// Points of the stair's lower edge along a side wall (for the wall strips), from z = zTop to zEnd.
function stairEdge(P, zTop, zEnd, drop = 0.18) {
  const pts = [[zTop, -drop]];
  for (let k = 0; k < P.flights.length; k++) {
    const f = P.flights[k]; pts.push([f.z0, f.y0 - drop - f.r]); pts.push([f.z1, f.y1 - drop]);
    const l = P.landings[k]; if (l) pts.push([l.z1, l.y - drop]);
  }
  pts.push([zEnd, -P.depth - drop]);
  return pts.filter((p, i) => i === 0 || p[0] < pts[i - 1][0] - 1e-4 || p[0] === zEnd);
}

// ---------------------------------------------------------------------------------------------------------- letters
// Stroke font on a 4 x 6 grid for station names in raised metal letters (real 3D strips, no texture atlas).
const FONT = {
  A: [[0, 0, 0, 4], [0, 4, 2, 6], [2, 6, 4, 4], [4, 4, 4, 0], [0, 3, 4, 3]], B: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [0, 3, 3, 3], [3, 3, 4, 2], [4, 2, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  C: [[4, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 4, 0]], D: [[0, 0, 0, 6], [0, 6, 2, 6], [2, 6, 4, 4], [4, 4, 4, 2], [4, 2, 2, 0], [2, 0, 0, 0]],
  E: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [0, 3, 3, 3]], F: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 3, 3, 3]],
  G: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 4, 0], [4, 0, 4, 3], [4, 3, 2, 3]], H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  I: [[2, 0, 2, 6], [1, 6, 3, 6], [1, 0, 3, 0]], J: [[4, 6, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]], K: [[0, 0, 0, 6], [4, 6, 0, 2], [1, 3, 4, 0]],
  L: [[0, 6, 0, 0], [0, 0, 4, 0]], M: [[0, 0, 0, 6], [0, 6, 2, 3], [2, 3, 4, 6], [4, 6, 4, 0]], N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]],
  O: [[1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 5], [4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0]],
  P: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3]],
  Q: [[1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 5], [4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [2.5, 1.5, 4.3, -0.4]],
  R: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3], [2, 3, 4, 0]],
  S: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 4], [0, 4, 1, 3], [1, 3, 3, 3], [3, 3, 4, 2], [4, 2, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]],
  T: [[0, 6, 4, 6], [2, 6, 2, 0]], U: [[0, 6, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 6]], V: [[0, 6, 2, 0], [2, 0, 4, 6]],
  W: [[0, 6, 1, 0], [1, 0, 2, 3], [2, 3, 3, 0], [3, 0, 4, 6]], X: [[0, 0, 4, 6], [0, 6, 4, 0]], Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]], Z: [[0, 6, 4, 6], [4, 6, 0, 0], [0, 0, 4, 0]],
  'ʻ': [[1.4, 4.6, 0.8, 6]], "'": [[1.4, 4.6, 0.8, 6]], '-': [[0.5, 3, 3.5, 3]], ' ': [],
};
const glyphW = (ch) => (ch === 'ʻ' || ch === "'" ? 1.6 : ch === ' ' ? 2.4 : ch === 'I' ? 4 : 4) + 1.6;
export function textWidth(text, h) { let w = 0; for (const ch of text) w += glyphW(ch); return (w - 1.6) * h / 6; }
// Raised letters facing +z in the current frame, centred on x = 0, baseline y0, cap height h, standing off the wall by d.
export function letters(g, text, y0, h, d = 0.03, color = COL.steel, mat = 'mentry_steel', box = true) {
  const s = h / 6, w = Math.max(0.03, h * 0.13), W = textWidth(text, h); let x = -W / 2;
  for (const ch of text.toUpperCase()) {
    for (const [ax, ay, bx, by] of FONT[ch] || []) {
      const x0 = x + ax * s, y0a = y0 + ay * s, x1 = x + bx * s, y1 = y0 + by * s, dx = x1 - x0, dy = y1 - y0a, L = Math.hypot(dx, dy) || 1, nx = -dy / L * w / 2, ny = dx / L * w / 2;
      const ex = dx / L * w / 2, ey = dy / L * w / 2;     // extend each stroke by half its width so joints close
      const p = [[x0 - nx - ex, y0a - ny - ey], [x1 - nx + ex, y1 - ny + ey], [x1 + nx + ex, y1 + ny + ey], [x0 + nx - ex, y0a + ny - ey]];
      g.quad(mat, [p[0][0], p[0][1], d], [p[1][0], p[1][1], d], [p[2][0], p[2][1], d], [p[3][0], p[3][1], d], { color });
      if (box) { for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4]; g.quad(mat, [a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], d], [a[0], a[1], d], { color: sc(color, 0.7) }); } }
    }
    x += glyphW(ch) * s;
  }
}

// ---------------------------------------------------------------------------------------------------------- the "M" sign
// Free-standing sign post: white box with the red M on both faces, lit from inside at night; small line-colour badge.
// Origin at the foot of the post; faces +-z. o: h (top of the box), size, line (badge colour).
export function mSign(g, lod, o = {}) {
  const h = o.h || 3.6, s = o.size || 0.72, d = 0.16, line = o.line || COL.m_red, x0 = -s / 2, x1 = s / 2, yb = h - s;
  g.cyl('metal_paint', 0, 0, 0, yb, 0.055, 0.045, { seg: lod ? 4 : 8, color: COL.arch_grey });
  g.box('frame', x0, yb, -d / 2, x1, h, d / 2, { color: COL.m_blue, skip: lod ? 'y' : '' });
  if (lod === 2) return;
  for (const s2 of [1, -1]) {
    g.push(s2 > 0 ? M.translate(0, 0, d / 2 + 0.002) : M.mul(M.translate(0, 0, -d / 2 - 0.002), M.rotY(Math.PI)));
    g.box('frame', x0 + 0.03, yb + 0.03, -0.002, x1 - 0.03, h - 0.03, 0, { only: 'Z', color: COL.m_blue });
    letters(g, 'M', yb + s * 0.18, s * 0.64, 0.004, [1.1, 1.1, 1.1], 'lamp_room_lit', false);                                        // white M, lit at night
    if (!lod) g.box('frame', x1 - 0.17, yb + 0.06, 0.004, x1 - 0.06, yb + 0.17, 0.008, { color: line });
    g.pop();
  }
  if (lod) return;
  g.box('metal_paint', x0 - 0.02, h, -d / 2 - 0.02, x1 + 0.02, h + 0.04, d / 2 + 0.02, { color: COL.arch_grey });
  g.cyl('concrete', 0, 0, 0, 0.12, 0.16, 0.14, { seg: 8, caps: 't' });
}

// ---------------------------------------------------------------------------------------------------------- one entrance
// spec (see metroentry_data.js TYPES and STATIONS): type, w (clear stair width), depth, wall (stone colour), cap, roof
// (canopy tint), arch (arch colour), canopyH, sign ('post' | 'board' | 'both'), name (station name for letters), line colour.
function entrance(g, lod, spec, R) {
  const W = spec.w || 4.2, hw = W / 2, P = stairPlan(spec.depth || 4.2, spec), zM = mouthZ(P), zEnd = P.zFoot;
  const wallC = spec.wall || COL.granite_red, capC = spec.cap || sc(wallC, 0.85), front = spec.front ?? 0.5;
  const enclosed = spec.type === 'pav_glass' || spec.type === 'pav_stone', ph = enclosed ? 0 : (spec.parapet ?? PARAPET);
  const zB = zM - WALL, xo = hw + WALL;                     // back wall face (outer) and side wall outer face
  // --- stair: treads and risers (lod 0), flat flights (lod 1+)
  const tread = spec.tread || COL.granite_grey;
  for (const f of P.flights) {
    if (lod) { g.quad('marble', [hw, f.y0, f.z0], [-hw, f.y0, f.z0], [-hw, f.y1, f.z1 - GOING * 0], [hw, f.y1, f.z1], { color: tread }); continue; }
    // tread i (1 .. n-1) at y0 - i r over [z0 - i g, z0 - (i - 1) g] (as stairY); each a solid block with its riser on the
    // downhill face, so the flight reads solid from below as well; the first riser hangs from the top edge
    g.box('marble', -hw, f.y0 - f.r, f.z0 - 0.02, hw, f.y0, f.z0, { only: 'z', color: tread });
    for (let i = 1; i < f.n; i++) {
      const zt = f.z0 - (i - 1) * f.g, zb = f.z0 - i * f.g, y = f.y0 - i * f.r;
      g.box('marble', -hw, y - f.r - 0.05, zb, hw, y, zt, { only: 'Yz', color: jit(R, tread, 0.05) });
      g.box('frame', -hw, y, zt - 0.06, hw, y + 0.004, zt - 0.02, { only: 'Y', color: [0.08, 0.08, 0.08] });   // anti-slip groove strip at the nose
    }
  }
  for (const l of P.landings) g.box('marble', -hw, l.y - 0.02, l.z1, hw, l.y, l.z0, { only: 'Y', color: sc(tread, 0.95) });
  // --- drainage: grated channel across the top (in front of the first step) and at the stair foot
  for (const [z, y] of [[front * 0.55 + 0.05, 0.005]]) {
    g.box('metal_dark', -hw, y - 0.002, z - 0.15, hw, y, z + 0.15, { only: 'Y' });
    if (!lod) for (let x = -hw + 0.04; x < hw; x += 0.05) g.box('metal_paint', x, y, z - 0.15, x + 0.012, y + 0.004, z + 0.15, { only: 'Y', color: COL.arch_grey });
  }
  // --- pit side walls (stone cladding inside the cut), from the stair line up to the parapet top
  const edge = stairEdge(P, front, zEnd), wallIn = spec.lining || wallC, yTop = ph || 0;
  for (const s of [1, -1]) wallStrip(g, 'marble', s * hw, edge, yTop, -s, wallIn);
  // the cut seen from outside (from an underpass passing beside or under it): outer faces of the pit walls and a concrete
  // soffit under every flight and landing, so no tread ever floats in the air
  if (!lod) {
    const outer = edge.map(([z, y]) => [z, y - 0.3]);
    for (const s of [1, -1]) wallStrip(g, 'concrete', s * (hw + WALL), outer, 0, s, COL.ceiling);
    for (const f of P.flights) g.quad('concrete', [-hw - WALL, f.y0 - 0.3 - f.r, f.z0], [hw + WALL, f.y0 - 0.3 - f.r, f.z0], [hw + WALL, f.y1 - 0.3, f.z1], [-hw - WALL, f.y1 - 0.3, f.z1], { color: COL.ceiling, double: true });
    for (const l of P.landings) g.box('concrete', -hw - WALL, l.y - 0.3, l.z1, hw + WALL, l.y - 0.02, l.z0, { only: 'y', color: COL.ceiling });
  }
  // --- the mouth: head wall from pavement down to the underground slab soffit, faced like the pit
  const soffit = -P.depth + CLEAR;
  g.box('marble', -hw, soffit, zB, hw, yTop, zM, { only: 'Z', color: wallIn });
  g.box('concrete', -hw, soffit - 0.02, zEnd, hw, soffit, zM, { only: 'y', color: COL.ceiling });             // soffit inside
  if (!lod) g.box('mentry_steel', -hw, soffit - 0.12, zM, hw, soffit, zM + 0.03, { color: COL.steel });          // steel edge on the lintel
  // --- parapets above ground (open, vault and flat types) with a stone cap
  if (ph) {
    for (const s of [1, -1]) {
      const x0 = s > 0 ? hw : -xo, x1 = s > 0 ? xo : -hw;
      g.box('marble', x0, -0.05, zB, x1, ph, front, { color: wallC, skip: 'yY' + (lod === 2 ? '' : '') });
      g.box('marble', x0 - 0.03, ph, zB - 0.03, x1 + 0.03, ph + 0.07, front + 0.03, { color: capC, skip: 'y' });
    }
    g.box('marble', -xo, -0.05, zB, xo, ph, zM, { color: wallC, skip: 'yYZ' });
    g.box('marble', -xo - 0.03, ph, zB - 0.03, xo + 0.03, ph + 0.07, zM, { color: capC, skip: 'yxX' });
  }
  if (lod === 2) { canopy(g, lod, spec, P, zB, zM, front, R); return; }
  // --- handrails on both walls (0.9 m over the nose line) and a centre rail on wide stairs
  const rails = [hw - 0.07, -(hw - 0.07)]; if (W >= 4) rails.push(0);
  if (!lod) for (const x of rails) {
    const pts = [[x, 0.9, front * 0.5]]; for (const f of P.flights) { pts.push([x, f.y0 + 0.9, f.z0]); pts.push([x, f.y1 + 0.9, f.z1]); }
    pts.push([x, -P.depth + 0.9, P.zFoot - 0.3]);
    for (let i = 0; i < pts.length - 1; i++) tube(g, pts[i], pts[i + 1], 0.022, lod ? 4 : 6);
    if (x === 0 && !lod) for (const f of P.flights) for (let k = 0; k <= 2; k++) { const z = f.z0 - (f.z0 - f.z1) * k / 2, y = stairY(P, z - 0.01); tube(g, [0, y, z], [0, y + 0.9, z], 0.02, 6); }
    if (x !== 0 && !lod) for (let i = 0; i < pts.length; i += 2) { const p = pts[i], sx = Math.sign(x); tube(g, [p[0], p[1], p[2]], [p[0] + sx * 0.07, p[1], p[2]], 0.012, 4); }   // wall brackets
  }
  // --- lamps: wall lights down the pit, ceiling lamps under the slab
  for (const f of P.flights) { const z = (f.z0 + f.z1) / 2, y = stairY(P, z) + 2.1; if (z > zM) for (const s of [1, -1]) g.box('lamp_room_lit', s * hw - (s > 0 ? 0.06 : -0.0), Math.min(y, -0.2), z - 0.25, s * hw + (s > 0 ? 0 : 0.06), Math.min(y, -0.2) + 0.1, z + 0.25, { color: [1, 0.96, 0.88] }); }
  for (let z = zM - 0.8; z > zEnd; z -= 2.4) g.box('lamp_room_lit', -0.6, soffit - 0.06, z - 0.08, 0.6, soffit - 0.02, z + 0.08, { color: [1, 1, 0.97] });
  canopy(g, lod, spec, P, zB, zM, front, R);
  // --- signs: M post beside the open end; station name on the back parapet, facing the street
  if (spec.sign !== 'none' && spec.post !== false && !enclosed && !(spec.type === 'vault' && spec.form !== 'barrel' && spec.head !== false)) { g.push(M.translate(spec.postX ?? (xo + 0.5), 0, front + 0.6)); mSign(g, lod, { h: spec.postH || 3.6, line: spec.line }); g.pop(); }
  if (spec.name && !lod && ph && spec.nameOn !== 'none') {
    const hL = Math.min(0.26, (2 * xo - 0.4) / Math.max(1, textWidth(spec.name, 1)));
    g.push(M.mul(M.translate(0, 0, zB), M.rotY(Math.PI))); letters(g, spec.name, ph * 0.5 - hL / 2, hL, 0.025); g.pop();      // on the outer face of the back wall
  }
}

// Canopy / pavilion over the pit.
function canopy(g, lod, spec, P, zB, zM, front, R) {
  const W = spec.w || 4.2, hw = W / 2, xo = hw + WALL, t = spec.type, ph = spec.parapet ?? PARAPET;
  if (t === 'vault' && spec.form !== 'barrel') { shell(g, lod, spec, P, zB, zM, front, R); return; }
  if (t === 'vault') {
    // barrel vault of polycarbonate over steel arches spanning the stair, springing from the parapet caps; the back end
    // glazed, the street end open. Crown height canopyH (3.0-3.6 m); optional fall toward the front (shell look).
    const H = spec.canopyH || 3.2, rise = H - ph - 0.07, na = lod === 2 ? 4 : lod ? 5 : 10, z0 = front + (spec.overhang ?? 0.6), z1 = zB;
    const nb = lod ? 1 : Math.max(2, Math.round((z0 - z1) / (spec.bay || 2.0))), fall = spec.fall ?? 0, pc = spec.roof || COL.pc_clear, ac = spec.arch || COL.arch_grey;
    const prof = (a, z) => { const k = 1 - fall * (z0 - z) / (z0 - z1);      // fall: the shell sinks toward the closed back end
      return [Math.cos(a) * (xo + 0.02), ph + 0.07 + Math.sin(a) * rise * k]; };
    for (let b = 0; b < nb; b++) {
      const za = z1 + (z0 - z1) * b / nb, zb = z1 + (z0 - z1) * (b + 1) / nb;
      for (let i = 0; i < na; i++) {
        const a0 = Math.PI * i / na, a1 = Math.PI * (i + 1) / na, A0 = prof(a0, za), A1 = prof(a1, za), B0 = prof(a0, zb), B1 = prof(a1, zb);
        g.quad('mentry_polycarb', [A0[0], A0[1], za], [B0[0], B0[1], zb], [B1[0], B1[1], zb], [A1[0], A1[1], za], { color: lod ? pc : jit(R, pc, 0.05) });
      }
    }
    if (lod === 2) return;
    for (let i = 0; i < na; i++) { const A = prof(Math.PI * i / na, z1), B = prof(Math.PI * (i + 1) / na, z1); g.tri('mentry_polycarb', [0, ph + 0.07, z1], [A[0], A[1], z1], [B[0], B[1], z1], { color: sc(pc, 0.92) }); }
    for (let b = 0; b <= nb; b++) {
      const z = z1 + (z0 - z1) * b / nb, pts = []; for (let i = 0; i <= na; i++) { const p = prof(Math.PI * i / na, z); pts.push([p[0], p[1] - 0.03, z]); }
      for (let i = 0; i < na; i++) g.bar('metal_paint', pts[i], pts[i + 1], 0.05, 0.05, { seg: lod ? 3 : 4, color: ac });
    }
    if (!lod) for (const a of [Math.PI * 0.5, Math.PI * 0.25, Math.PI * 0.75]) { const A = prof(a, z1), B = prof(a, z0); g.bar('metal_paint', [A[0], A[1] - 0.04, z1], [B[0], B[1] - 0.04, z0], 0.03, 0.03, { seg: 4, color: ac }); }
    if (!lod) { const c = prof(Math.PI / 2, (z0 + z1) / 2); g.box('lamp_room_lit', -0.5, c[1] - 0.14, (z0 + z1) / 2 - 0.08, 0.5, c[1] - 0.1, (z0 + z1) / 2 + 0.08, { color: [1, 0.97, 0.9] }); }
    if (spec.board && !lod) { const c = prof(Math.PI / 2, z0); g.push(M.translate(0, 0, z0 + 0.06)); g.box('frame', -1.3, c[1] - 0.75, -0.05, 1.3, c[1] - 0.25, 0, { color: COL.m_red }); letters(g, 'METRO', c[1] - 0.68, 0.36, 0.006, COL.sign_white, 'frame', false); g.pop(); }
    return;
  }
  if (t === 'flat') {
    // flat glass / sheet canopy on four steel posts standing on the parapets, slight fall to the back
    const H = spec.canopyH || 3.0, z0 = front + (spec.overhang ?? 0.8), z1 = zB - 0.2, pc = spec.roof || COL.pc_smoke, ac = spec.arch || COL.arch_grey;
    g.box('mentry_glass', -xo - 0.3, H - 0.02, z1, xo + 0.3, H, z0, { color: pc, skip: lod === 2 ? 'xXzZ' : '' });
    if (lod === 2) return;
    g.box('metal_paint', -xo - 0.35, H, z1 - 0.05, xo + 0.35, H + 0.18, z1, { color: ac }); g.box('metal_paint', -xo - 0.35, H, z0, xo + 0.35, H + 0.18, z0 + 0.05, { color: ac });
    for (const s of [1, -1]) g.box('metal_paint', s > 0 ? xo + 0.3 : -xo - 0.35, H, z1, s > 0 ? xo + 0.35 : -xo - 0.3, H + 0.18, z0, { color: ac });
    const nz = Math.max(2, Math.round((z0 - z1) / 3.5));
    for (let i = 0; i <= nz; i++) { const z = z1 + 0.15 + (z0 - z1 - 0.3) * i / nz; for (const s of [1, -1]) g.box('metal_paint', s * (hw + WALL / 2) - 0.06, ph + 0.07, z - 0.06, s * (hw + WALL / 2) + 0.06, H, z + 0.06, { color: ac }); if (!lod) g.box('metal_paint', -xo, H - 0.14, z - 0.04, xo, H - 0.02, z + 0.04, { color: ac }); }
    if (!lod) g.box('lamp_room_lit', -0.6, H - 0.16, (z0 + z1) / 2 - 0.08, 0.6, H - 0.14, (z0 + z1) / 2 + 0.08, { color: [1, 0.97, 0.9] });
    if (spec.board && !lod) { g.push(M.translate(0, 0, z0 + 0.06)); letters(g, 'METRO', H + 0.0, 0.17, 0.006, COL.m_red, 'frame', false); g.pop(); }
    return;
  }
  if (t === 'pav_glass' || t === 'pav_stone') pavilion(g, lod, spec, P, zB, zM, front, R);
}

// Perforated screen in the plane z = 0 between (x0, y0) and (x1, y1): square tube frame and a lattice of flat strips in two
// diagonal directions with a cross bar every 0.6 m (the white star-pattern sheet of the Tashkent head houses, as real strips).
function lattice(g, lod, x0, y0, x1, y1, col = COL.lattice, fr = COL.arch_grey) {
  g.box('metal_paint', x0, y0, -0.03, x1, y0 + 0.05, 0.03, { color: fr }); g.box('metal_paint', x0, y1 - 0.05, -0.03, x1, y1, 0.03, { color: fr });
  if (lod) { g.quad('mentry_lattice', [x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], { color: sc(col, 0.8) }); return; }
  const st = 0.14, w = 0.028, W = x1 - x0, H = y1 - y0;
  for (const sgn of [1, -1]) for (let c = -H; c < W; c += st) {
    // line u - sgn * v = c in panel coords (u along x from x0, v up from y0), clipped to the rectangle
    const pts = []; const add = (u, v) => { if (u >= -1e-6 && u <= W + 1e-6 && v >= -1e-6 && v <= H + 1e-6) pts.push([u, v]); };
    if (sgn > 0) { add(c, 0); add(c + H, H); add(0, -c); add(W, W - c); } else { add(c + H, 0); add(c, H); add(0, c + H); add(W, H + c - W); }
    if (pts.length < 2) continue; pts.sort((a, b) => a[0] - b[0]); const [a, b] = [pts[0], pts[pts.length - 1]]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L * w / 2, ny = (b[0] - a[0]) / L * w / 2;
    g.quad('mentry_lattice', [x0 + a[0] - nx, y0 + a[1] - ny, 0], [x0 + b[0] - nx, y0 + b[1] - ny, 0], [x0 + b[0] + nx, y0 + b[1] + ny, 0], [x0 + a[0] + nx, y0 + a[1] + ny, 0], { color: col });
  }
  for (let v = y0 + 0.6; v < y1 - 0.1; v += 0.6) g.box('mentry_lattice', x0, v - 0.025, -0.006, x1, v + 0.025, 0.006, { color: col, only: 'zZ' });
}
// The common Tashkent entrance (2010s): an open head house of square steel posts with white lattice screens on its sides at
// the top of the stair, and a shallow curved polycarbonate roof that runs on down over the stair, sinking toward the back.
// spec: canopyH (eaves height at the head, 2.9), canopyB (at the back end, 1.9), headL (head house length, 3.0), head (false: no
// head house), roof / arch colours.
function shell(g, lod, spec, P, zB, zM, front, R) {
  const W = spec.w || 2.6, hw = W / 2, xo = hw + WALL, ph = spec.parapet ?? PARAPET, pc = spec.roof || COL.pc_clear, ac = spec.arch || COL.arch_grey;
  const Hf = spec.canopyH || 2.9, Hb = Math.max(ph + 0.6, spec.canopyB || 1.9), z0 = front + (spec.overhang ?? 0.5), z1 = zB - 0.1, ov = 0.35, sag = 0.3;
  const hL = spec.head === false ? 0 : (spec.headL || 3.0), zh = front - hL;                    // head house from z = front back to zh
  const Hz = (z) => z >= zh ? Hf : Hb + (Hf - Hb) * (z - z1) / (zh - z1);                       // eaves height along the stair
  const nx = lod === 2 ? 2 : lod ? 3 : 8, X = (i) => -xo - ov + (2 * (xo + ov)) * i / nx, Y = (i, z) => Hz(z) + sag * Math.sin(Math.PI * i / nx);
  const zs = lod ? [z0, zh, z1] : [z0]; if (!lod) { for (let z = zh; z > z1 + 0.5; z -= 2.0) zs.push(z); zs.push(z1); }
  for (let k = 0; k < zs.length - 1; k++) for (let i = 0; i < nx; i++) {
    const za = zs[k], zb = zs[k + 1];
    g.quad('mentry_polycarb', [X(i), Y(i, za), za], [X(i + 1), Y(i + 1, za), za], [X(i + 1), Y(i + 1, zb), zb], [X(i), Y(i, zb), zb], { color: lod ? pc : jit(R, pc, 0.04) });
  }
  if (lod === 2) return;
  // posts: at the four corners of the head house, then along the parapets every ~3 m; curved rafters on every post line
  const posts = []; if (hL) posts.push(front, zh); for (let z = (hL ? zh : front) - 3; z > z1 + 0.8; z -= 3) posts.push(z); posts.push(z1 + 0.15);
  for (const z of posts) {
    const yb = z > 0 ? 0 : ph;
    for (const sx of [1, -1]) g.box('metal_paint', sx * (hw + WALL / 2) - 0.05, yb, z - 0.05, sx * (hw + WALL / 2) + 0.05, Hz(z), z + 0.05, { color: ac, skip: 'y' });
    if (!lod) for (let i = 0; i < nx; i++) g.bar('metal_paint', [X(i), Y(i, z) - 0.04, z], [X(i + 1), Y(i + 1, z) - 0.04, z], 0.035, 0.035, { seg: 4, color: ac });
  }
  for (const sx of [1, -1]) g.bar('metal_paint', [sx * (xo + ov), Hz(z0) - 0.02, z0], [sx * (xo + ov), Hz(zh) - 0.02, zh], 0.04, 0.04, { seg: 4, color: ac });   // eaves beams
  for (const sx of [1, -1]) g.bar('metal_paint', [sx * (xo + ov), Hz(zh) - 0.02, zh], [sx * (xo + ov), Hz(z1) - 0.02, z1], 0.04, 0.04, { seg: 4, color: ac });
  // head house screens: both sides above the parapet line, and a low screen across the back of the head (over the stair, above head height)
  if (hL) for (const sx of [1, -1]) { g.push(M.mul(M.translate(sx * (hw + WALL / 2), 0, (front + zh) / 2), M.rotY(Math.PI / 2))); lattice(g, lod, -hL / 2 + 0.06, 0.35, hL / 2 - 0.06, Math.min(2.45, Hf - 0.25)); g.pop(); }
  if (!lod) { const zc = (front + zh) / 2; g.box('lamp_room_lit', -0.4, Hf - 0.08, zc - 0.07, 0.4, Hf - 0.04, zc + 0.07, { color: [1, 0.97, 0.9] }); }
  // blue M board on top of the head house's street-side corner post
  if (spec.board !== false && hL && !lod) { g.push(M.translate(-(hw + WALL / 2), 0, front)); g.cyl('metal_paint', 0, 0, Hf, Hf + 0.9, 0.04, 0.04, { seg: 6, color: ac }); g.push(M.translate(0, Hf + 0.9 - 2.9, 0)); mSign(g, lod, { h: 2.9 + 0.55, size: 0.55 }); g.pop(); g.pop(); }
}

// Entrance inside a building (the station hall built into an office block): a stone portal in front of the doors, a half
// ring of stone over a flat fascia with the blue M and the station name in metal letters, granite steps up to the doors.
// Frame: doors at z = 0 facing +z, the portal stands in front (z 0..2.4). spec: pw (width), ph (height of the ring top).
function portal(g, lod, spec) {
  const W = spec.pw || 12, H = spec.ph || 6.5, st = spec.wall || COL.granite_beige, hw = W / 2, R0 = hw - 2.0, fy = H - R0 - 1.0, D = 2.4, fa = 3.9;   // fy: springing of the ring, fa: fascia centre
  const n = lod ? 6 : 14;
  for (let i = 0; i < n; i++) {                                             // the half ring: n stone blocks on an arc of radius R0 .. R0 + 1.0
    const a0 = Math.PI * i / n, a1 = Math.PI * (i + 1) / n, P = (a, r) => [Math.cos(a) * r, fy + Math.sin(a) * r];
    const [ax, ay] = P(a0, R0), [bx, by] = P(a1, R0), [cx, cy] = P(a1, R0 + 1.0), [dx, dy] = P(a0, R0 + 1.0);
    g.quad('marble', [ax, ay, D], [dx, dy, D], [cx, cy, D], [bx, by, D], { color: st }); g.quad('marble', [ax, ay, 0.3], [bx, by, 0.3], [cx, cy, 0.3], [dx, dy, 0.3], { color: st });
    g.quad('marble', [dx, dy, 0.3], [cx, cy, 0.3], [cx, cy, D], [dx, dy, D], { color: st }); g.quad('marble', [ax, ay, D], [bx, by, D], [bx, by, 0.3], [ax, ay, 0.3], { color: sc(st, 0.85) });
  }
  for (const s of [1, -1]) g.box('marble', s > 0 ? R0 : -R0 - 1.0, 0, 0.3, s > 0 ? R0 + 1.0 : -R0, fy, D, { color: st });                   // piers
  g.box('marble', -hw, fa - 0.5, 0.3, hw, fa + 0.5, D + 0.3, { color: sc(st, 1.04) });                                                         // fascia
  g.box('concrete', -hw, fa - 0.52, 0.3, hw, fa - 0.5, D + 0.3, { only: 'y', color: COL.ceiling });
  for (const s of [1, -1]) g.box('marble', s > 0 ? hw - 0.8 : -hw, 0, D - 0.5, s > 0 ? hw : -hw + 0.8, fa - 0.5, D + 0.3, { color: st, skip: 'y' });      // front posts under the fascia
  for (let i = 0; i < 3; i++) g.box('marble', -hw, 0, D + 0.3 + i * 0.35, hw, 0.45 - i * 0.15, D + 0.65 + i * 0.35, { color: COL.granite_grey, skip: 'y' });   // steps
  if (lod) return;
  g.push(M.translate(0, 0, D + 0.31)); letters(g, spec.name || 'METRO', fa - 0.25, 0.5, 0.03, hex(0xb08d4a), 'gold', true); g.pop();
  g.push(M.translate(0, 0, 1.4)); g.box('frame', -0.55, fa + 0.6, -0.05, 0.55, fa + 1.6, 0.05, { color: COL.m_blue }); g.push(M.translate(0, 0, 0.051)); letters(g, 'M', fa + 0.77, 0.66, 0.004, [1.1, 1.1, 1.1], 'lamp_room_lit', false); g.pop(); g.pop();
  for (let x = -hw + 1.6; x < hw - 1.2; x += 1.6) g.box('lamp_room_lit', x - 0.15, fa - 0.56, 1.2, x + 0.15, fa - 0.52, 1.5, { color: [1, 0.97, 0.9] });
}

// Closed pavilion over the stair head: glass curtain wall on a steel frame, or stone walls with tall windows; doors in the
// front (+z) wall; flat roof with a fascia carrying "METRO" and the station name. The pavilion floor is the pavement.
function pavilion(g, lod, spec, P, zB, zM, front, R) {
  const W = spec.w || 4.2, hw = W / 2, xo = hw + WALL + (spec.side ?? 0.6), H = spec.pavH || 3.6, z1 = zB, z0 = front + (spec.lobby ?? 2.4);
  const glass = spec.type === 'pav_glass', wc = spec.wall || (glass ? COL.arch_grey : COL.travertine), fr = spec.arch || COL.arch_grey;
  const doors = spec.doors || 2, dw = 1.8, dh = 2.4;
  // roof slab + fascia
  g.box('concrete', -xo - 0.25, H, z1 - 0.25, xo + 0.25, H + 0.35, z0 + 0.25, { color: glass ? COL.arch_white : sc(wc, 0.95) });
  if (lod === 2) { g.box(glass ? 'mentry_glass' : 'marble', -xo, 0, z1, xo, H, z0, { color: glass ? COL.pc_smoke : wc, skip: 'yY' }); return; }
  g.box('concrete', -xo, H - 0.02, z1, xo, H, z0, { only: 'y', color: COL.ceiling });
  // side and back walls (pit walls stand inside; the pavement around the pit inside the pavilion gets a granite floor)
  const wallBox = (x0, z0a, x1, z1a, holes) => {
    if (glass) {
      g.box('mentry_glass', x0, 0.1, z0a, x1, H, z1a, { color: COL.pc_smoke, skip: 'yY' });
      const L = Math.max(x1 - x0, z1a - z0a), n = Math.max(1, Math.round(L / 1.5)), alongX = x1 - x0 > z1a - z0a;
      if (!lod) for (let i = 0; i <= n; i++) { const u = i / n; if (alongX) { const x = x0 + (x1 - x0) * u; g.box('metal_paint', x - 0.04, 0, z0a - 0.04, x + 0.04, H, z1a + 0.04, { color: fr }); } else { const z = z0a + (z1a - z0a) * u; g.box('metal_paint', x0 - 0.04, 0, z - 0.04, x1 + 0.04, H, z + 0.04, { color: fr }); } }
      g.box('metal_paint', x0 - 0.05, 0, z0a - 0.05, x1 + 0.05, 0.12, z1a + 0.05, { color: fr, skip: 'y' });
      if (!lod) g.box('metal_paint', x0 - 0.05, 2.5, z0a - 0.05, x1 + 0.05, 2.58, z1a + 0.05, { color: fr });
    } else {
      g.box('marble', x0, 0, z0a, x1, H, z1a, { color: jit(R, wc, 0.03), skip: 'yY' });
    }
  };
  wallBox(-xo, z1, -xo + 0.15, z0); wallBox(xo - 0.15, z1, xo, z0); wallBox(-xo, z1, xo, z1 + 0.15);
  if (!glass && !lod) for (const s of [1, -1]) for (let z = z1 + 1.5; z < z0 - 1; z += 2.4) { g.push(M.mul(M.translate(s * (xo + 0.002), 0, z), M.rotY(s * Math.PI / 2))); g.box('mentry_glass', -0.5, 0.9, -0.01, 0.5, 3.0, 0, { color: COL.pc_smoke }); g.box('metal_paint', -0.55, 0.85, 0, 0.55, 0.9, 0.06, { color: fr }); g.pop(); }
  // front wall with doors
  const span = 2 * xo, gaps = []; for (let i = 0; i < doors; i++) { const c = -((doors - 1) * (dw + 0.8)) / 2 + i * (dw + 0.8); gaps.push([c - dw / 2, c + dw / 2]); }
  let x = -xo; for (const [a, b] of [...gaps, [xo, xo]]) {
    if (a > x + 0.01) { if (glass) wallBox(x, z0 - 0.15, a, z0); else g.box('marble', x, 0, z0 - 0.15, a, H, z0, { color: wc, skip: 'yY' }); }
    if (b > a) {
      g.box(glass ? 'mentry_glass' : 'marble', a, dh, z0 - 0.15, b, H, z0, { color: glass ? COL.pc_smoke : wc, skip: 'y' });          // transom
      g.box('metal_paint', a - 0.05, dh - 0.05, z0 - 0.17, b + 0.05, dh, z0 + 0.02, { color: fr });
      for (const [u0, u1] of [[a, (a + b) / 2], [(a + b) / 2, b]]) {                                                         // two leaves, glazed
        g.box('mentry_glass', u0 + 0.06, 0.1, z0 - 0.1, u1 - 0.06, dh - 0.06, z0 - 0.08, { color: COL.pc_smoke });
        if (!lod) { g.box('metal_paint', u0, 0, z0 - 0.11, u0 + 0.06, dh - 0.05, z0 - 0.07, { color: fr }); g.box('metal_paint', u1 - 0.06, 0, z0 - 0.11, u1, dh - 0.05, z0 - 0.07, { color: fr }); g.box('metal_paint', u0, 0, z0 - 0.11, u1, 0.1, z0 - 0.07, { color: fr }); tube(g, [(u0 + u1) / 2 + (u0 < (a + b) / 2 - 0.1 ? 0.25 : -0.25), 0.8, z0 - 0.02], [(u0 + u1) / 2 + (u0 < (a + b) / 2 - 0.1 ? 0.25 : -0.25), 1.6, z0 - 0.02], 0.016, 6); }
      }
    }
    x = b;
  }
  g.box('marble', -xo, 0.0, front, xo, 0.02, z0, { only: 'Y', color: COL.granite_grey });                                   // lobby floor in front of the stair well
  for (const s of [1, -1]) g.box('marble', s > 0 ? hw : -xo, 0.0, z1, s > 0 ? xo : -hw, 0.02, front, { only: 'Y', color: COL.granite_grey });
  // low balustrade round the stair well inside
  if (!lod) for (const s of [1, -1]) { tube(g, [s * (hw + 0.05), 1.0, front], [s * (hw + 0.05), 1.0, zB + 0.1], 0.025, 6); for (let z = front; z > zB; z -= 1.2) tube(g, [s * (hw + 0.05), 0, z], [s * (hw + 0.05), 1.0, z], 0.02, 4); }
  if (!lod) for (let z = z1 + 1.2; z < z0 - 0.6; z += 2.4) g.box('lamp_room_lit', -0.6, H - 0.06, z - 0.08, 0.6, H - 0.02, z + 0.08, { color: [1, 0.98, 0.94] });
  // fascia: METRO in red letters + station name
  if (!lod) {
    const hL = spec.name ? Math.min(0.24, (2 * xo - 1.4) / Math.max(1, textWidth(spec.name, 1))) : 0, wN = spec.name ? textWidth(spec.name, hL) : 0;
    g.push(M.translate(spec.name ? -wN / 2 - 0.35 : 0, 0, z0 + 0.25)); letters(g, 'M', H + 0.04, 0.27, 0.02, COL.m_blue, 'frame', true); g.pop();
    if (spec.name) { g.push(M.translate(0.2, 0, z0 + 0.25)); letters(g, spec.name, H + 0.065, hL, 0.02, COL.steel, 'mentry_steel', true); g.pop(); }
  }
}

// ---------------------------------------------------------------------------------------------------------- corridor
// Underpass corridor bays. Frame: floor at y = 0, the corridor runs along -z from z = 0 to z = -BAY, width CW, clear height
// CLEAR. Placed by mentryTile() from the stair foot to the vestibule point given by fam_metro (INTERFACE.md).
export const BAY = 3.0, CW = 4.8;
function corridor(g, lod, w = CW, R, len = BAY) {
  const hw = w / 2, z0 = 0, z1 = -len, H = CLEAR;
  g.box('marble', -hw, -0.02, z1, hw, 0, z0, { only: 'Y', color: jit(R, COL.floor, 0.04) });
  g.box('concrete', -hw, H, z1, hw, H + 0.02, z0, { only: 'y', color: COL.ceiling });
  for (const s of [1, -1]) {
    const x = s * hw;
    g.quad('marble', [x, 0, s < 0 ? z0 : z1], [x, 0, s < 0 ? z1 : z0], [x, H, s < 0 ? z1 : z0], [x, H, s < 0 ? z0 : z1], { color: COL.tile_wall });
    if (!lod) g.box('marble', s > 0 ? x - 0.02 : x, 0, z1, s > 0 ? x : x + 0.02, 0.15, z0, { only: s > 0 ? 'x' : 'X', color: COL.granite_dark });      // skirting
  }
  if (lod) return;
  for (let z = -1.5; z > z1 + 0.3; z -= 3) g.box('lamp_room_lit', -0.7, H - 0.05, z - 0.08, 0.7, H, z + 0.08, { color: [1, 1, 0.97] });
  g.box('metal_dark', hw - 0.45, -0.003, z1, hw - 0.15, 0.001, z0, { only: 'Y' });                                          // drainage channel along one wall
  for (let z = z1 + 0.05; z < z0; z += 0.1) g.box('metal_paint', hw - 0.45, 0.001, z, hw - 0.15, 0.004, z + 0.02, { only: 'Y', color: COL.arch_grey });
}
// Doors into the station vestibule at the end of the corridor (z = 0 plane, facing +z): glazed swing doors in a steel screen.
function corridorEnd(g, lod, w = CW) {
  const hw = w / 2, H = CLEAR, n = Math.max(2, Math.floor(w / 1.2)), dw = (w - 0.2) / n;
  g.box('metal_paint', -hw, 2.3, -0.08, hw, H, 0.0, { color: COL.arch_grey });
  for (let i = 0; i < n; i++) { const a = -hw + 0.1 + i * dw; g.box('mentry_glass', a + 0.05, 0.05, -0.06, a + dw - 0.05, 2.25, -0.03, { color: COL.pc_smoke }); if (!lod) { g.box('mentry_steel', a, 0, -0.08, a + 0.05, 2.3, 0, { color: COL.steel }); tube(g, [a + dw - 0.2, 0.9, 0.0], [a + dw - 0.2, 1.4, 0.0], 0.015, 6); } }
  if (!lod) { g.push(M.translate(0, 0, 0.004)); letters(g, 'METRO', 2.36, 0.24, 0.004, COL.sign_white, 'frame', false); g.pop(); }
}
// Corner: a square bay of the corridor, open on +z and on the side `side` (+1 = +x).
function corridorTurn(g, lod, w = CW, side = 1) {
  const hw = w / 2, H = CLEAR;
  g.box('marble', -hw, -0.02, -w, hw, 0, 0, { only: 'Y', color: COL.floor });
  g.box('concrete', -hw, H, -w, hw, H + 0.02, 0, { only: 'y', color: COL.ceiling });
  g.quad('marble', [hw, 0, -w], [-hw, 0, -w], [-hw, H, -w], [hw, H, -w], { color: COL.tile_wall });                        // far wall
  const x = -side * hw; g.quad('marble', side > 0 ? [x, 0, -w] : [x, 0, 0], side > 0 ? [x, 0, 0] : [x, 0, -w], side > 0 ? [x, H, 0] : [x, H, -w], side > 0 ? [x, H, -w] : [x, H, 0], { color: COL.tile_wall });
  if (!lod) g.box('lamp_room_lit', -0.5, H - 0.05, -w / 2 - 0.5, 0.5, H, -w / 2 + 0.5, { color: [1, 1, 0.97] });
}

// ---------------------------------------------------------------------------------------------------------- registration
// One part per distinct entrance variant (station x type x size), named mentry_<station>_<k>; their specs come from the
// data file. Parts are built lazily (getPart), so many variants cost nothing until drawn.
export const VARIANTS = {};
const COLOUR_KEYS = ['wall', 'cap', 'roof', 'arch', 'tread', 'lining', 'line'];
export function specOf(e) {
  const st = STATIONS[e.st] || {}, ty = TYPES[e.t] || {};
  const sp = { ...ty, ...st.style, ...(e.v || {}), type: e.t, name: st.label, line: st.line, depth: (e.v && e.v.depth) || st.depth || 4.2 };
  for (const k of COLOUR_KEYS) if (typeof sp[k] === 'string') sp[k] = COL[sp[k]] || (sp[k][0] === '#' ? hex(parseInt(sp[k].slice(1), 16)) : undefined);
  return sp;
}
export function partName(e) { return 'mentry_' + e.st + '_' + (e.var || e.t); }
function register(name, spec) {
  if (VARIANTS[name]) return; VARIANTS[name] = spec;
  const P = stairPlan(spec.depth || 4.2, spec), zM = mouthZ(P), W = spec.w || 4.2, enclosed = spec.type === 'pav_glass' || spec.type === 'pav_stone';
  const xo = W / 2 + WALL, front = spec.front ?? 0.5, flights = P.flights.map((f) => [f.z0, f.y0, f.z1, f.y1]);
  def(name, { kind: 'merge', lods: 3, player: false, size: [2 * xo + (enclosed ? 1.2 : 0), spec.canopyH || 3.6, front - (zM - WALL)],
    pit: [-W / 2 - WALL, zM - WALL, W / 2 + WALL, front, P.depth], stair: flights, foot: [0, -P.depth, P.zFoot], mouth: zM, type: spec.type },
  (g, lod) => { if (spec.type === 'bldg') { if (spec.portal) portal(g, lod, spec); else mSign(g, lod, { h: 3.2 }); return; } entrance(g, lod, spec, RNG(seedOf(name))); });
}
for (const e of ENTRANCES) if (e.t !== 'none') register(partName(e), specOf(e));
// generic type parts for the viewer and the exporter (one of each type at the reference size)
for (const t of Object.keys(TYPES)) register('mentry_type_' + t, specOf({ t, st: 'mustaqillik_maydoni' }));
register('mentry_type_barrel', { ...specOf({ t: 'vault', st: 'turkiston' }), form: 'barrel', roof: COL.pc_smoke, wall: COL.granite_bluegrey, w: 3.0, canopyH: 3.0 });      // Turkiston / Bodomzor kind
// viewer / render sets: one type with its underpass corridor (two bays and the vestibule doors), as placed in the world
for (const t of [...Object.keys(TYPES), 'barrel']) if (t !== 'bldg') {
  const n = 'mentry_type_' + t, sp = VARIANTS[n], P = stairPlan(sp.depth || 4.2), cn = corrNames(sp.w || 4.2);
  def('mentry_demo_' + t, { ...PARTS_META(n), lods: 2 }, (g, lod) => {
    g.add(getPart(n, lod)); let z = P.zFoot;
    for (let i = 0; i < 2; i++) { g.push(M.translate(0, -P.depth, z)); g.add(getPart(cn.bay, lod)); g.pop(); z -= BAY; }
    g.push(M.translate(0, -P.depth, z)); g.add(getPart(cn.end, lod)); g.pop();
  });
}
// a whole entrance with a routed underpass: the stair, a lead-in, a turn, a flight down and the last straight to a vestibule
// opening 1.2 m lower (the opening plane is where fam_metro's wall stands)
def('mentry_demo_route', { ...PARTS_META('mentry_type_vault'), lods: 2, size: [30, 8, 30] }, (g, lod) => {
  const sp = VARIANTS.mentry_type_vault, P = stairPlan(sp.depth || 4.2), S = [0, P.zFoot], R = 4.5 / 2 * 1.3;
  const V0 = [0, P.zFoot - R - 0.6], C = [0, V0[1] - 14], O = [16, C[1]], A = [O[0] - 4, O[1]];
  const rt = { o: { y: -P.depth - 1.2, x: O[0], z: O[1], nx: -1, nz: 0 }, wc: 4.5, S, d0: [0, -1], pts: [S, V0, C, A, O] };
  g.add(getPart('mentry_type_vault', lod)); buildRun({ id: 'demo' }, rt, -P.depth, (sp.w || 4.2) / 2).draw(g, lod, [0, 0]);
  g.box('metal_paint', O[0], -P.depth - 1.2, O[1] - 2.25, O[0] + 0.3, -P.depth - 1.2 + CLEAR, O[1] + 2.25, { color: COL.m_red });   // stand-in for the vestibule opening
});
def('mentry_sign', { kind: 'merge', lods: 3, player: false, size: [0.8, 3.7, 0.3] }, (g, lod) => mSign(g, lod));
// corridor parts per width (the corridor continues the stair at its clear width): mentry_corr_<dm>, _end_<dm>, _turn_<dm>
export function corrNames(w) {
  const k = Math.round(w * 10), n = { bay: 'mentry_corr_' + k, end: 'mentry_corr_end_' + k, turn: 'mentry_corr_turn_' + k };
  if (!VARIANTS[n.bay]) {
    VARIANTS[n.bay] = VARIANTS[n.end] = VARIANTS[n.turn] = { w };
    def(n.bay, { kind: 'merge', lods: 2, player: false, size: [w, CLEAR, BAY] }, (g, lod) => corridor(g, lod, w, RNG(7 + k)));
    def(n.end, { kind: 'merge', lods: 2, player: false, size: [w, CLEAR, 0.1] }, (g, lod) => corridorEnd(g, lod, w));
    def(n.turn, { kind: 'merge', lods: 2, player: false, size: [w, CLEAR, w] }, (g, lod) => corridorTurn(g, lod, w, 1));
  }
  return n;
}
corrNames(CW);
for (const sp of Object.values({ ...VARIANTS })) if (sp.type && sp.type !== 'bldg') corrNames(sp.w || 4.2);

function PARTS_META(n) { const { build, name, family, ...m } = PARTS_REF[n]; return m; }
// ---------------------------------------------------------------------------------------------------------- placement
// World placement of one entrance record: position in world metres (x east, z south), yaw for M.rotY.
const LAT0 = 41.31115, LON0 = 69.2797, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110540;
export function mentryPlace(e) {
  const x = (e.lon - LON0) * KX, z = -(e.lat - LAT0) * KZ, yaw = -e.b * Math.PI / 180;
  return { x, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw) };
}
// local (x, z) -> world (x, z) for a placement
const L2W = (p, x, z) => [p.x + p.c * x + p.s * z, p.z - p.s * x + p.c * z];


// ---------------------------------------------------------------------------------------------------------- underpass routes
// Each entrance is served by one vestibule opening of fam_metro (design/wip/metro/INTERFACE.md): `ent` lists the OSM ids.
// The corridor leaves the stair foot straight, then runs in straight legs joined by round-ish rooms (nodes) to a point 4 m
// in front of the opening, and from there straight along the opening's normal to the boundary plane. It goes round the
// vestibule boxes of its station; any difference between the stair foot level and the vestibule floor is taken by flights in
// the corridor (riser <= 0.16 m), placed on the longest legs. Corridor clear width = max(4.5 m, stair width).
let OPENINGS = OPENINGS_DATA || [], OPEN_BY_ENT = null;
export function setOpenings(list) { OPENINGS = list || []; OPEN_BY_ENT = null; ROUTES.clear(); }
export function openingOf(id) {
  if (!OPEN_BY_ENT) {        // an entrance listed by two openings (interchanges) takes the nearer one; the other gets sealed
    OPEN_BY_ENT = new Map(); const pos = new Map(ENTRANCES.map((e) => [e.id, mentryPlace(e)]));
    for (const o of OPENINGS) for (const i of o.ent || []) { const q = pos.get(+i), old = OPEN_BY_ENT.get(+i), d = (x) => q ? Math.hypot(x.x - q.x, x.z - q.z) : 0; if (!old || d(o) < d(old)) OPEN_BY_ENT.set(+i, o); }
  }
  return OPEN_BY_ENT.get(+id) || null;
}
const ROUTES = new Map();
const NODE_N = 24;
// vestibule boxes of one station, inflated by m: { cx, cz, ax, az, a0, a1, r }
function boxesOf(station, m) {
  const seen = new Set(), out = [];
  for (const o of OPENINGS) if (o.station === station && o.vest && o.frame) {
    const k = o.station + o.vest.e; if (seen.has(k)) continue; seen.add(k);
    out.push({ ...o.frame, a0: Math.min(o.vest.a0, o.vest.a1) - m, a1: Math.max(o.vest.a0, o.vest.a1) + m, r: o.vest.w / 2 + 0.3 + m });
  }
  return out;
}
const toBox = (b, x, z) => [(x - b.cx) * b.ax + (z - b.cz) * b.az, -(x - b.cx) * b.az + (z - b.cz) * b.ax];
const fromBox = (b, a, r) => [b.cx + b.ax * a - b.az * r, b.cz + b.az * a + b.ax * r];
// does segment p-q pass through the inside of box b (Liang-Barsky in the box frame)?
function hits(b, p, q) {
  const [a0, r0] = toBox(b, p[0], p[1]), [a1, r1] = toBox(b, q[0], q[1]); let t0 = 0, t1 = 1; const da = a1 - a0, dr = r1 - r0, e = 1e-3;
  for (const [pp, qq] of [[-da, a0 - (b.a0 + e)], [da, (b.a1 - e) - a0], [-dr, r0 - (-b.r + e)], [dr, (b.r - e) - r0]]) {
    if (Math.abs(pp) < 1e-9) { if (qq < 0) return false; continue; }
    const t = qq / pp; if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t1 - t0 > 1e-4;
}
const clearPath = (B, pts) => { for (let i = 0; i < pts.length - 1; i++) for (const b of B) if (hits(b, pts[i], pts[i + 1])) return false; return true; };
const plen = (pts) => { let L = 0; for (let i = 0; i < pts.length - 1; i++) L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return L; };
// 2D route of one entrance: { o, wc, S, d0, pts (S ... A, O), inside (stair head inside a vestibule box) }
export function mentryRoute(e, depth = null) {
  const key = e.id + ':' + (depth === null ? 'd' : depth.toFixed(3)); if (ROUTES.has(key)) return ROUTES.get(key);
  const o = openingOf(e.id); let r = null;
  if (o && e.t !== 'bldg' && e.t !== 'none') {
    const spec = VARIANTS[partName(e)], P = stairPlan(depth ?? (spec.depth || 4.2), spec), W = spec.w || 4.2, wc = Math.max(o.w || 4.5, W), hw = wc / 2;
    const p = mentryPlace(e), S = L2W(p, 0, P.zFoot), d0 = [-p.s, -p.c], R = hw * 1.3;
    const Lf = 4.0, A = [o.x + o.nx * Lf, o.z + o.nz * Lf], O = [o.x, o.z];
    // obstacles: the vestibule boxes of the station and the stairs of its entrances (own stair: open on its foot side)
    const stairBox = (x, m, own) => { const q = mentryPlace(x), sx = VARIANTS[partName(x)]; if (!sx) return null; const Px = own ? P : stairPlan(sx.depth || 4.2, sx), xo2 = (sx.w || 4.2) / 2 + WALL + 0.6;
      return { cx: q.x, cz: q.z, ax: q.s, az: q.c, a0: Px.zFoot - (own ? 0 : m), a1: (sx.front ?? 0.5) + 2.5 + m, r: xo2 + m }; };
    const mates = ENTRANCES.filter((x) => x.st === e.st && x.t !== 'none' && x.t !== 'bldg');
    const inBox = (b, q) => { const [a, rr] = toBox(b, q[0], q[1]); return a > b.a0 && a < b.a1 && Math.abs(rr) < b.r; };
    // the first room sits straight ahead of the stair foot (long lead-in) or right at it (short); with each, try generous
    // clearances first, then tighter ones; keep the route found at the widest clearance, then the shorter one
    let best = null, tight = true, bestM = -1;
    for (const lead of [R + 0.6, R * 0.45]) {
      const V0 = [S[0] + d0[0] * lead, S[1] + d0[1] * lead];
      for (const m of [hw + 0.4, hw, hw * 0.5, 0.2]) {
        let dropped = false;
        const own = stairBox(e, m, true);
        const B = [...boxesOf(o.station, m), ...mates.map((x) => (x === e ? own : stairBox(x, m, false))).filter(Boolean)].filter((b) => { const k = !inBox(b, V0) && !inBox(b, A); if (!k && b === own) dropped = true; return k; });   // a box the route must start or end in cannot be avoided; only dropping our own stair's box makes the route tight
        const Bc = [...boxesOf(o.station, m + 0.3), ...mates.map((x) => stairBox(x, m + 0.3, x === e)).filter(Boolean)];
        let cand = null;
        if (clearPath(B, [V0, A])) cand = [V0, A];
        else {
          const corners = []; for (const b of Bc) for (const [a, rr] of [[b.a0, -b.r], [b.a0, b.r], [b.a1, -b.r], [b.a1, b.r]]) corners.push(fromBox(b, a, rr));
          let bl = Infinity;
          for (const c of corners) { const q = [V0, c, A]; if (clearPath(B, q) && plen(q) < bl) { bl = plen(q); cand = q; } }
          if (!cand) for (const c1 of corners) for (const c2 of corners) { if (c1 === c2) continue; const q = [V0, c1, c2, A]; if (clearPath(B, q) && plen(q) < bl) { bl = plen(q); cand = q; } }
        }
        if (!cand) continue;
        const score = m - (dropped ? 10 : 0);
        if (score > bestM + 1e-6) { best = cand; bestM = score; tight = m < hw || dropped; }      // the long lead-in wins ties: a room right at the foot crowds the stair
        break;
      }
    }
    const conflict = !best; if (!best) best = [[S[0] + d0[0] * (R + 0.6), S[1] + d0[1] * (R + 0.6)], A];
    // the lead-in room is pointless when the next point is right ahead of the stair foot: go there straight
    if (best.length >= 2) { const q = best[1], dx = q[0] - S[0], dz = q[1] - S[1], L = Math.hypot(dx, dz); if (L > 1.5 && Math.hypot(q[0] - best[0][0], q[1] - best[0][1]) < 2 * R && (dx * d0[0] + dz * d0[1]) / L > 0.85) best = best.slice(1); }
    const inside = boxesOf(o.station, 0).some((b) => { const [a, rr] = toBox(b, p.x, p.z), [a2, r2] = toBox(b, S[0], S[1]); return (a > b.a0 && a < b.a1 && Math.abs(rr) < b.r) || (a2 > b.a0 && a2 < b.a1 && Math.abs(r2) < b.r); });
    r = { o, wc, S, d0, pts: [S, ...best, O], inside, conflict, tight: tight || conflict || inside, owner: Math.min(...(o.ent || []).filter((i) => ENTRANCES.some((x) => x.id === +i && x.t !== 'none' && x.t !== 'bldg'))) === e.id };
  }
  ROUTES.set(key, r); return r;
}
// Risers the corridor can take on its middle legs.
function routeCapacity(rt) { const { legs } = routeLevels(rt, rt.o.y); let n = 0; for (let i = 1; i < legs.length - 1; i++) n += Math.max(0, Math.floor((legs[i].L - legs[i].cs - legs[i].ce - 1.2) / GOING)); return n; }
// Stair depth of one entrance for its terrain height y0: the station's underpass depth, deeper when the corridor has no room
// for the flights down to the vestibule floor (entrances close to their vestibule). Registers the deeper part variant.
// End-wall case: the vestibule opening stands right in front of the stair foot (facing it, 0-9 m away). Then there is no
// corridor: the stair lands straight in a small hall (the lobby) whose front is the opening; the stair keeps its length and
// takes the whole drop to the vestibule floor with steeper risers (same riser count).
export function stubOf(e, y0) {
  const o = openingOf(e.id); if (!o || e.t === 'none' || e.t === 'bldg') return null;
  const name0 = partName(e), spec = VARIANTS[name0], P0 = stairPlan(spec.depth || 4.2, spec), p = mentryPlace(e), d0 = [-p.s, -p.c];
  const S = L2W(p, 0, P0.zFoot), n = [o.nx, o.nz], tv = [o.nz, -o.nx], facing = -(n[0] * d0[0] + n[1] * d0[1]);
  const aS = (S[0] - o.x) * n[0] + (S[1] - o.z) * n[1], tS = (S[0] - o.x) * tv[0] + (S[1] - o.z) * tv[1];
  if (!(facing > 0.8 && aS > 0.3 && aS < 9)) return null;
  const risers = P0.flights.reduce((k, f) => k + f.n, 0), depth = y0 - o.y;
  if (depth / risers > 0.19 || depth / risers < 0.12) return null;                       // too steep / shallow: route a corridor instead
  const name = name0 + '_s' + Math.round(depth * 100); if (!VARIANTS[name]) register(name, { ...spec, depth, risers });
  const W = spec.w || 4.2, hw = Math.max(o.w || 4.5, W) / 2, aL = aS + 0.02;          // the hall ends at the stair foot (stair and hall never overlap)
  const tMin = Math.min(-hw, tS - W / 2 - WALL - 0.5), tMax = Math.max(hw, tS + W / 2 + WALL + 0.5);
  // walk: off the last step along the stair, then across the hall to the opening's axis, then straight in
  const st = Math.min(0.6, Math.max(0, (aS - 0.25) / Math.max(0.3, facing))), S2 = [S[0] + d0[0] * st, S[1] + d0[1] * st], a2 = (S2[0] - o.x) * n[0] + (S2[1] - o.z) * n[1];
  const P2 = [o.x + n[0] * a2, o.z + n[1] * a2];
  const rt = { o, wc: 2 * hw, S, d0, pts: [S, S2, P2, [o.x, o.z]], inside: false, conflict: false, tight: false, stub: { aS, aL, tS, tMin, tMax, W, n, tv, F: [1, -1].map((k) => { const q = [S[0] + p.c * k * (W / 2 + WALL), S[1] - p.s * k * (W / 2 + WALL)]; return [(q[0] - o.x) * n[0] + (q[1] - o.z) * n[1], (q[0] - o.x) * tv[0] + (q[1] - o.z) * tv[1]]; }).sort((a, b) => a[1] - b[1]) } };
  return { name, depth, rt };
}
export function entranceDepth(e, y0) {
  const st = stubOf(e, y0); if (st) return st;
  let name = partName(e); const spec = VARIANTS[name]; let depth = spec.depth || 4.2, rt = mentryRoute(e, null);
  for (let it = 0; rt && it < 3; it++) {
    const drop = y0 - depth - rt.o.y, need = Math.ceil(drop / 0.16 - 1e-6), cap = routeCapacity(rt);
    if (drop <= 0 || need <= cap) break;
    depth = y0 - rt.o.y - cap * 0.155; rt = mentryRoute(e, depth);
  }
  if (depth !== (spec.depth || 4.2)) { const n2 = name + '_d' + Math.round(depth * 100); if (!VARIANTS[n2]) register(n2, { ...spec, depth }); name = n2; }
  return { name, depth, rt };
}
// Levels along a route: flights placed on the longest legs (not the first lead-in nor the last 4 m). yS = stair foot level.
export function routeLevels(rt, yS) {
  const legs = []; for (let i = 0; i < rt.pts.length - 1; i++) legs.push({ a: rt.pts[i], b: rt.pts[i + 1], L: Math.hypot(rt.pts[i + 1][0] - rt.pts[i][0], rt.pts[i + 1][1] - rt.pts[i][1]), flights: [] });
  const R = rt.wc / 2 * 1.3, t = Math.sqrt(R * R - (rt.wc / 2) ** 2) + 0.05;
  if (Math.abs(rt.o.y - yS) < 0.06) yS = rt.o.y;                           // a few cm: the corridor floor just meets the stair foot
  let dy = rt.o.y - yS; const n0 = Math.ceil(Math.abs(dy) / 0.16 - 1e-6), r = n0 ? Math.abs(dy) / n0 : 0; let left = n0;
  // clearance at each vertex: at a sharp turn the two legs overlap for hw / tan(angle / 2); flights stay out of that
  const dir = (l) => [(l.b[0] - l.a[0]) / l.L, (l.b[1] - l.a[1]) / l.L], hw = rt.wc / 2;
  const clr = (i) => { const a = dir(legs[i]), b = dir(legs[i + 1]), phi = Math.acos(Math.max(-1, Math.min(1, -(a[0] * b[0] + a[1] * b[1])))); return Math.max(t, phi < 2.6 ? hw / Math.tan(phi / 2) + 0.6 : t); };
  legs.forEach((l, i) => { l.cs = i > 0 ? clr(i - 1) : 0; l.ce = i < legs.length - 1 ? clr(i) : 0; });
  const order = legs.map((l, i) => i).filter((i) => i > 0 && i < legs.length - 1).sort((i, j) => legs[j].L - legs[i].L);
  for (const i of order) { if (!left) break; const l = legs[i], room = l.L - l.cs - l.ce - 1.2, k = Math.min(left, Math.floor(room / GOING)); if (k > 0) { l.flights.push({ s: l.cs + 0.6, k, r: r * Math.sign(dy) }); left -= k; } }
  if (left) { const l = legs[0]; l.flights.push({ s: 0.3, k: left, r: r * Math.sign(dy), forced: true }); left = 0; }      // too little room: a flight right at the foot
  let y = yS; for (const l of legs) { l.y0 = y; for (const f of l.flights) y += f.k * f.r; l.y1 = y; }
  return { legs, t, R };
}
// Corridor flight piece: k risers of r (negative = down) along -z from z = 0, floor 0 before, k*r after; side walls,
// ceiling at the upper floor + CLEAR, with the step in the ceiling closed at the lower end.
function corrFlight(g, lod, w, k, r) {
  const hw = w / 2, run = k * GOING, yTop = Math.max(0, k * r), yb = Math.min(0, k * r), H = CLEAR;
  const yAt = (i) => (i + 1) * r;           // tread i (0..k-1) level
  for (let i = 0; i < k; i++) g.box('marble', -hw, yb - 0.02, -(i + 1) * GOING, hw, yAt(i), -i * GOING, { skip: 'y', color: COL.granite_grey });     // solid blocks down to the lower floor
  if (r < 0) g.box('marble', -hw, yb - 0.02, -0.02, hw, 0, 0, { only: 'z', color: COL.granite_grey });                // the first riser, under the upper floor's edge
  g.box('concrete', -hw, yTop + H, -run, hw, yTop + H + 0.02, 0, { only: 'y', color: COL.ceiling });
  const zLow = r < 0 ? -run : 0; g.quad('concrete', [hw, yb + H, zLow], [-hw, yb + H, zLow], [-hw, yTop + H, zLow], [hw, yTop + H, zLow], { color: COL.ceiling, double: true });
  for (const s of [1, -1]) { const x = s * hw, a = [x, yb - 0.2, 0], b = [x, yb - 0.2, -run], c = [x, yTop + H, -run], d = [x, yTop + H, 0]; if (s < 0) g.quad('marble', a, b, c, d, { color: COL.tile_wall }); else g.quad('marble', b, a, d, c, { color: COL.tile_wall }); }
  if (!lod) for (const x of [hw - 0.07, -(hw - 0.07), 0]) tube(g, [x, 0.9, 0.3], [x, k * r + 0.9, -run - 0.3], 0.022, 6);
}
// Node room: a 16-sided room of circumradius R at floor 0, open toward the given directions.
function nodeRoom(g, lod, R, hw, dirs) {
  const H = CLEAR, open = (th) => dirs.some((d) => { let a = Math.abs(Math.atan2(d[1], d[0]) - th) % TAU; if (a > Math.PI) a = TAU - a; return a + Math.PI / NODE_N <= Math.asin(Math.min(1, hw / R)) + 0.02; });
  const P = (i) => { const a = i / NODE_N * TAU; return [Math.cos(a) * R, Math.sin(a) * R]; }, Rf = R / Math.cos(Math.PI / NODE_N) + 0.1, PF = (i) => { const a = i / NODE_N * TAU; return [Math.cos(a) * Rf, Math.sin(a) * Rf]; };
  for (let i = 0; i < NODE_N; i++) {
    const a = P(i), b = P(i + 1), fa = PF(i), fb = PF(i + 1);
    g.tri('marble', [0, 0.004, 0], [fb[0], 0.004, fb[1]], [fa[0], 0.004, fa[1]], { color: COL.floor });
    g.tri('concrete', [0, H - 0.004, 0], [fa[0], H - 0.004, fa[1]], [fb[0], H - 0.004, fb[1]], { color: COL.ceiling });
    if (!open((i + 0.5) / NODE_N * TAU)) g.quad('marble', [a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], { color: COL.tile_wall });
  }
  if (!lod) g.box('lamp_room_lit', -0.3, H - 0.06, -0.3, 0.3, H - 0.01, 0.3, { color: [1, 1, 0.97] });
}
// Draw + physics of one entrance's corridor, in world metres (absolute y). Returns { g builder fn, phys, lights, bld }.
function buildRun(e, rt, yS, wS) {
  if (rt.stub) return buildLobby(e, rt);
  const { legs, t, R } = routeLevels(rt, yS), hw = rt.wc / 2;
  const phys = { segs: [], floors: [], ramps: [] }, lights = [], bld = [], items = [];
  const seg = (a, b, y0, y1) => phys.segs.push(a[0], a[1], b[0], b[1], y0, y1);
  const rect = (c, u, hx, hz, y0, y1) => bld.push({ c, u, hx, hz, y0, y1 });
  legs.forEach((l, i) => {
    const d = [(l.b[0] - l.a[0]) / l.L, (l.b[1] - l.a[1]) / l.L], u = [-d[1], d[0]], last = i === legs.length - 1;
    let s0 = i === 0 ? 0 : t, s1 = last ? l.L : l.L - t; if (s1 - s0 < 0.3) { s0 = 0; s1 = l.L; }      // a leg shorter than its two rooms: draw it whole so the rooms stay closed
    let s = s0, y = l.y0;
    const pieces = []; for (const f of l.flights) { const fs = Math.max(s0, Math.min(f.s, s1 - f.k * GOING)); if (fs > s + 0.01) pieces.push({ kind: 'lev', s, e: fs, y }); pieces.push({ kind: 'fl', s: fs, e: fs + f.k * GOING, y, k: f.k, r: f.r }); s = fs + f.k * GOING; y += f.k * f.r; }
    if (s1 > s + 0.01) pieces.push({ kind: 'lev', s, e: s1, y });
    for (const pc of pieces) {
      const P0 = [l.a[0] + d[0] * pc.s, l.a[1] + d[1] * pc.s], len = pc.e - pc.s, mid = [l.a[0] + d[0] * (pc.s + pc.e) / 2, l.a[1] + d[1] * (pc.s + pc.e) / 2];
      // drawn a little longer than walked: into the node rooms (so walls overlap the room's edges) and 3 cm over a flight's
      // first riser (no seam)
      const da = pc.kind === 'lev' && pc.s <= s0 + 1e-6 && i > 0 ? 0.3 : 0, db = pc.kind === 'lev' ? (pc.e >= s1 - 1e-6 ? (last ? 0 : 0.3) : 0.03) : 0;
      items.push({ ...pc, P0: [P0[0] - d[0] * da, P0[1] - d[1] * da], d, len: len + da + db });
      const top = pc.kind === 'fl' ? Math.max(pc.y, pc.y + pc.k * pc.r) : pc.y;
      for (const sg of [1, -1]) seg([l.a[0] + d[0] * pc.s + u[0] * hw * sg, l.a[1] + d[1] * pc.s + u[1] * hw * sg], [l.a[0] + d[0] * pc.e + u[0] * hw * sg, l.a[1] + d[1] * pc.e + u[1] * hw * sg], Math.min(pc.y, top) - 0.3, top + CLEAR);
      if (pc.kind === 'lev') { const ea = pc.s <= s0 + 1e-6 && i > 0 ? 0.5 : 0, eb = pc.e >= s1 - 1e-6 && !last ? 0.5 : 0, cm = (pc.s - ea + pc.e + eb) / 2;     // reach into the node rooms
        phys.floors.push(l.a[0] + d[0] * cm, l.a[1] + d[1] * cm, u[0], u[1], hw, (len + ea + eb) / 2, pc.y); }
      else { const k = pc.k * pc.r / len; phys.ramps.push(mid[0], mid[1], u[0], u[1], hw, len / 2, pc.y + pc.k * pc.r / 2, d[0] * k, d[1] * k); }
      rect(mid, u, hw + 0.3, len / 2, Math.min(pc.y, pc.y + (pc.k || 0) * (pc.r || 0)), top + CLEAR);
      for (let z = 3; z < len; z += 6) lights.push(P0[0] + d[0] * z, top + CLEAR - 0.1, P0[1] + d[1] * z);
    }
    if (i === 0 && hw > wS + 0.01) for (const sg of [1, -1]) { const a = [l.a[0] + u[0] * wS * sg, l.a[1] + u[1] * wS * sg], b = [l.a[0] + u[0] * hw * sg, l.a[1] + u[1] * hw * sg]; seg(a, b, l.y0, l.y0 + CLEAR); items.push({ kind: 'cap', a, b, y: l.y0 }); }
    if (!last) {                                     // node at the end of this leg
      const n = legs[i + 1], v = l.b, dirs = [[-d[0], -d[1]], [(n.b[0] - n.a[0]) / n.L, (n.b[1] - n.a[1]) / n.L]];
      items.push({ kind: 'node', v, y: l.y1, dirs });
      phys.floors.push(v[0], v[1], 1, 0, R * 0.62, R * 0.62, l.y1); rect(v, [1, 0], R, R, l.y1, l.y1 + CLEAR);
      const open = (th) => dirs.some((dd) => { let a = Math.abs(Math.atan2(dd[1], dd[0]) - th) % TAU; if (a > Math.PI) a = TAU - a; return a + Math.PI / NODE_N <= Math.asin(Math.min(1, hw / R)) + 0.02; });
      for (let k = 0; k < NODE_N; k++) { if (open((k + 0.5) / NODE_N * TAU)) continue; const a0 = k / NODE_N * TAU, a1 = (k + 1) / NODE_N * TAU; seg([v[0] + Math.cos(a0) * R, v[1] + Math.sin(a0) * R], [v[0] + Math.cos(a1) * R, v[1] + Math.sin(a1) * R], l.y1 - 0.3, l.y1 + CLEAR); }
      lights.push(v[0], l.y1 + CLEAR - 0.1, v[1]);
    }
  });
  const draw = (g, lod, ox) => {
    const Rr = RNG(seedOf('run' + e.id));
    for (const it of items) {
      if (it.kind === 'node') { g.push(M.translate(it.v[0] - ox[0], it.y, it.v[1] - ox[1])); nodeRoom(g, lod, R, hw, it.dirs); g.pop(); continue; }
      if (it.kind === 'cap') { const a = [it.a[0] - ox[0], it.a[1] - ox[1]], b = [it.b[0] - ox[0], it.b[1] - ox[1]]; g.quad('marble', [a[0], it.y, a[1]], [b[0], it.y, b[1]], [b[0], it.y + CLEAR, b[1]], [a[0], it.y + CLEAR, a[1]], { color: COL.tile_wall, double: true }); continue; }
      const yaw = Math.atan2(-it.d[0], -it.d[1]); g.push(M.mul(M.translate(it.P0[0] - ox[0], it.y, it.P0[1] - ox[1]), M.rotY(yaw)));
      if (it.kind === 'lev') corridor(g, lod, rt.wc, Rr, it.len); else corrFlight(g, lod, rt.wc, it.k, it.r);
      g.pop();
    }
    // drainage channel across the corridor at the stair foot
    const S = rt.S; g.push(M.mul(M.translate(S[0] - ox[0], yS, S[1] - ox[1]), M.rotY(Math.atan2(-rt.d0[0], -rt.d0[1]))));
    g.box('metal_dark', -wS, -0.002, -0.55, wS, 0.002, -0.25, { only: 'Y' }); if (!lod) for (let x = -wS + 0.04; x < wS; x += 0.05) g.box('metal_paint', x, 0.002, -0.55, x + 0.012, 0.006, -0.25, { only: 'Y', color: COL.arch_grey });
    g.pop();
  };
  return { draw, phys, lights, bld, legs };
}
// The lobby of an end-wall entrance (see stubOf): a hall in the opening's frame from just outside the vestibule wall
// (a = 0.02) back to the stair foot (a = aL), wide enough for both the opening and the stair; the stair comes in through its
// back wall. Floor at the vestibule floor.
function buildLobby(e, rt) {
  const { aL, tS, tMin, tMax, W, n, tv, F } = rt.stub, o = rt.o, y = o.y, hw = rt.wc / 2, H = CLEAR;
  const P = (a, t) => [o.x + n[0] * a + tv[0] * t, o.z + n[1] * a + tv[1] * t];
  const phys = { segs: [], floors: [], ramps: [] }, lights = [], bld = [];
  const seg = (p0, p1) => phys.segs.push(p0[0], p0[1], p1[0], p1[1], y - 0.3, y + H);
  const c = P(aL / 2 + 0.01, (tMin + tMax) / 2), u = tv;
  phys.floors.push(c[0], c[1], u[0], u[1], (tMax - tMin) / 2, aL / 2, y);
  bld.push({ c, u, hx: (tMax - tMin) / 2 + 0.3, hz: aL / 2, y0: y, y1: y + H });
  seg(P(0.02, tMin), P(aL, tMin)); seg(P(0.02, tMax), P(aL, tMax));                                   // sides
  if (-hw > tMin + 0.01) seg(P(0.02, tMin), P(0.02, -hw)); if (tMax > hw + 0.01) seg(P(0.02, hw), P(0.02, tMax));   // front, beside the opening
  seg(P(aL, tMin), P(aL, F[0][1])); seg(P(aL, F[0][1]), P(F[0][0], F[0][1])); seg(P(F[1][0], F[1][1]), P(aL, F[1][1])); seg(P(aL, F[1][1]), P(aL, tMax));   // back, closing on the stair's pit walls
  const m = P(aL / 2, (tMin + tMax) / 2); lights.push(m[0], y + H - 0.1, m[1]);
  const draw = (g, lod, ox) => {
    const a = Math.atan2(n[0], n[1]);
    g.push(M.mul(M.translate(o.x - ox[0], y, o.z - ox[1]), M.rotY(a)));       // local x = tv, local z = n (toward the stair)
    const x0 = tMin, x1 = tMax, z0 = 0.02, z1 = aL;
    g.box('marble', x0, -0.02, z0, x1, 0, z1, { only: 'Y', color: COL.floor });
    g.box('concrete', x0, H, z0, x1, H + 0.02, z1, { only: 'y', color: COL.ceiling });
    const wallZ = (xa, xb, z, face) => { if (xb - xa < 0.01) return; if (face > 0) g.quad('marble', [xb, 0, z], [xa, 0, z], [xa, H, z], [xb, H, z], { color: COL.tile_wall }); else g.quad('marble', [xa, 0, z], [xb, 0, z], [xb, H, z], [xa, H, z], { color: COL.tile_wall }); };
    wallZ(x0, -hw, z0, -1); wallZ(hw, x1, z0, -1);                                  // front beside the opening, facing the hall (+z)
    wallZ(x0, F[0][1], z1, 1); wallZ(F[1][1], x1, z1, 1);                         // back beside the stair, facing the hall (-z)
    for (const [fa, ft] of F) if (Math.abs(fa - z1) > 0.01) g.quad('marble', [ft, 0, z1], [ft, 0, fa], [ft, H, fa], [ft, H, z1], { color: COL.tile_wall, double: true });   // short returns to the stair's pit walls
    g.quad('marble', [x0, 0, z1], [x0, 0, z0], [x0, H, z0], [x0, H, z1], { color: COL.tile_wall });       // side walls facing in
    g.quad('marble', [x1, 0, z0], [x1, 0, z1], [x1, H, z1], [x1, H, z0], { color: COL.tile_wall });
    if (!lod) { g.box('lamp_room_lit', (x0 + x1) / 2 - 0.6, H - 0.05, z1 / 2 - 0.08, (x0 + x1) / 2 + 0.6, H, z1 / 2 + 0.08, { color: [1, 1, 0.97] });
      for (const [xa, xb] of [[x0, -hw], [hw, x1]]) if (xb - xa > 0.05) g.box('marble', xa, 0, z0, xb, 0.15, z0 + 0.02, { only: 'Z', color: COL.granite_dark }); }
    g.pop();
  };
  return { draw, phys, lights, bld, legs: [] };
}
// Grille closing an opening no entrance continues (INTERFACE rule 4): steel bars in a frame, 0.15 m outside the plane.
def('mentry_seal', { kind: 'merge', lods: 2, player: false, size: [4.5, CLEAR, 0.1] }, (g, lod) => {
  g.box('metal_paint', -2.3, 0, -0.05, 2.3, 0.08, 0.05, { color: COL.arch_grey }); g.box('metal_paint', -2.3, CLEAR - 0.08, -0.05, 2.3, CLEAR, 0.05, { color: COL.arch_grey });
  g.box('concrete', -2.3, 0, 0.05, 2.3, CLEAR, 0.25, { color: COL.ceiling });                                   // blank wall behind the grille
  if (!lod) for (let x = -2.2; x <= 2.2; x += 0.15) g.box('metal_paint', x - 0.012, 0.08, -0.012, x + 0.012, CLEAR - 0.08, 0.012, { color: COL.arch_grey });
});

// Everything the world needs for the entrances whose stair head lies in tile (tx, tz), and seals for openings in it:
//   draws: [{ name, m, under? }] parts with tile-local 3x4 matrices (under: the underground corridor; draw it at detail 0 only)
//   holes: terrain holes [cx, cz, ux, uz, hx, hz] in WORLD metres (the format of tilebuild's basement holes), one per stair
//   phys: { segs, segIds, floors, ramps } in tile-local metres (tilebuild's phys formats; segs kind 0)
//   buildings: phys.buildings records (kind TRANSPORT) over stair and corridor, so floorAt accepts the floors below the terrain
//   lights: [x, y, z, -1, 0] tile-local (district to be filled by the caller); ids, routes (diagnostics), seals (opening ids)
// ground(x, z): terrain height at tile-local metres (heightAt(bin.h, x, z)). opts.only: one entrance id (tests).
export function mentryTile(tx, tz, ground, opts = {}) {
  const TILE = 256, ox = tx * TILE, oz = tz * TILE, out = { draws: [], holes: [], phys: { segs: [], segIds: [], floors: [], ramps: [] }, buildings: [], lights: [], ids: [], routes: [], seals: [] };
  for (const e of ENTRANCES) {
    if (e.t === 'none') continue;
    const p = mentryPlace(e); if (Math.floor(p.x / TILE) !== tx || Math.floor(p.z / TILE) !== tz) continue;
    if (opts.only && opts.only !== e.id) continue;
    const y0 = ground(p.x - ox, p.z - oz), { name, depth, rt } = entranceDepth(e, y0);
    const spec = VARIANTS[name], P = stairPlan(depth, spec), zM = mouthZ(P), W = spec.w || 4.2, hw = W / 2, xo = hw + WALL, front = spec.front ?? 0.5;
    const enclosed = spec.type === 'pav_glass' || spec.type === 'pav_stone';
    const mat = (lx, ly, lz, yaw2 = 0) => { const [wx, wz] = L2W(p, lx, lz), a = p.yaw + yaw2, c = Math.cos(a), s = Math.sin(a); return [c, 0, s, wx - ox, 0, 1, 0, y0 + ly, -s, 0, c, wz - oz]; };
    out.ids.push(e.id); out.draws.push({ name, m: mat(0, 0, 0) });
    if (spec.type === 'bldg') continue;
    // terrain hole over the pit (a little inside the parapets so no gap shows)
    const hz0 = zM - WALL + 0.05, hz1 = front - 0.02, [cx, cz] = L2W(p, 0, (hz0 + hz1) / 2);
    out.holes.push(cx, cz, p.c, -p.s, xo - 0.05, (hz1 - hz0) / 2);
    // corridor from the stair foot to the vestibule opening (or a short stub with doors when no opening serves it)
    let zc = P.zFoot;
    if (!rt) { const cn = corrNames(W); for (let i = 0; i < 2; i++) { out.draws.push({ name: cn.bay, m: mat(0, -P.depth, zc) }); zc -= BAY; } out.draws.push({ name: cn.end, m: mat(0, -P.depth, zc) }); }
    else {
      const run = buildRun(e, rt, y0 - P.depth, W / 2), rn = 'mentry_run_' + e.id;
      if (!PARTS_REF[rn]) def(rn, { kind: 'merge', lods: 2, player: false, size: [1, CLEAR, 1], run: true }, (g, lod) => run.draw(g, lod, [p.x, p.z]));
      out.draws.push({ name: rn, m: [1, 0, 0, p.x - ox, 0, 1, 0, 0, 0, 0, 1, p.z - oz], under: true });
      const R6 = run.phys; for (let i = 0; i < R6.segs.length; i += 6) { out.phys.segs.push(R6.segs[i] - ox, R6.segs[i + 1] - oz, R6.segs[i + 2] - ox, R6.segs[i + 3] - oz, R6.segs[i + 4], R6.segs[i + 5], 0); out.phys.segIds.push('mentry' + e.id + ':r' + i / 6); }
      for (let i = 0; i < R6.floors.length; i += 7) out.phys.floors.push(R6.floors[i] - ox, R6.floors[i + 1] - oz, ...R6.floors.slice(i + 2, i + 7));
      for (let i = 0; i < R6.ramps.length; i += 9) out.phys.ramps.push(R6.ramps[i] - ox, R6.ramps[i + 1] - oz, ...R6.ramps.slice(i + 2, i + 9));
      for (let i = 0; i < run.lights.length; i += 3) out.lights.push(run.lights[i] - ox, run.lights[i + 1], run.lights[i + 2] - oz, -1, 0);
      run.bld.forEach((r, i) => { const nx = Math.max(1, Math.ceil(2 * r.hx / 1.5)), nz = Math.max(1, Math.ceil(2 * r.hz / 1.5)); out.buildings.push({ id: 'mentry' + e.id + 'r' + i, c: [r.c[0] - ox, r.c[1] - oz], u: r.u, nx, nz, mask: new Array(nx * nz).fill(1), y0: r.y0, base: r.y0, top: r.y1, kind: 'TRANSPORT', struct: 'PUBLIC', levels: [[r.y0, r.y1 - r.y0]] }); });
      out.routes.push({ id: e.id, opening: rt.o.id, pts: rt.pts, inside: rt.inside, tight: rt.tight, legs: run.legs.map((l) => [l.L, l.y0, l.y1, l.flights.length]) });
    }
    // physics: walls (parapets / pavilion and the pit and corridor sides), floors, flights
    const T = (x, z) => { const [wx, wz] = L2W(p, x, z); return [wx - ox, wz - oz]; };
    let ns = 0; const seg = (x0, z0, x1, z1, ya, yb) => { const a = T(x0, z0), b = T(x1, z1); out.phys.segs.push(a[0], a[1], b[0], b[1], y0 + ya, y0 + yb, 0); out.phys.segIds.push('mentry' + e.id + ':' + ns++); };
    const top = spec.type === 'pav_glass' || spec.type === 'pav_stone' ? (spec.pavH || 3.6) : (spec.parapet ?? PARAPET);
    for (const s of [1, -1]) { seg(s * hw, front, s * hw, zc, -P.depth, top); }
    seg(-hw, zM, hw, zM, -P.depth + CLEAR, top); if (!rt) seg(-hw, zc, hw, zc, -P.depth, -P.depth + CLEAR);
    if (spec.type === 'pav_glass' || spec.type === 'pav_stone') {
      const xp = xo + (spec.side ?? 0.6), zf = front + (spec.lobby ?? 2.4), H = spec.pavH || 3.6;
      for (const s of [1, -1]) seg(s * xp, zM - WALL, s * xp, zf, 0, H); seg(-xp, zM - WALL, xp, zM - WALL, 0, H);
      const doors = spec.doors || 2, dw = 1.8; let x = -xp; for (let i = 0; i < doors; i++) { const c = -((doors - 1) * (dw + 0.8)) / 2 + i * (dw + 0.8); seg(x, zf, c - dw / 2, zf, 0, H); x = c + dw / 2; } seg(x, zf, xp, zf, 0, H);
    } else seg(-xo, zM - WALL, xo, zM - WALL, 0, top);
    const fl = (z0, z1, y) => { const [c0, c1] = T(0, (z0 + z1) / 2); out.phys.floors.push(c0, c1, p.c, -p.s, hw, Math.abs(z0 - z1) / 2, y0 + y); };
    for (const l of P.landings) fl(l.z0, l.z1, l.y);
    if (!rt) fl(P.zFoot, zc, -P.depth);
    for (const f of P.flights) {
      const [c0, c1] = T(0, (f.z0 + f.z1) / 2), len = Math.abs(f.z0 - f.z1) || GOING, k = (f.y1 - f.y0) / len;     // gradient along local -z
      out.phys.ramps.push(c0, c1, p.c, -p.s, hw, len / 2, y0 + (f.y0 + f.y1) / 2, -p.s * k, -p.c * k);
    }
    // the cut as a building record (tilebuild phys.buildings format): the game's floorAt accepts walkable surfaces below the
    // terrain inside a building, so the stair and corridor work like a basement; zombies route over its flights
    { const zf = enclosed ? front + (spec.lobby ?? 2.4) : front, xw = enclosed ? xo + (spec.side ?? 0.6) : xo, nx = Math.ceil(2 * xw / 1.5), nz = Math.ceil((zf - zc) / 1.5);
      out.buildings.push({ id: 'mentry' + e.id, c: T(0, zf - nz * 0.75), u: [p.c, -p.s], nx, nz, mask: new Array(nx * nz).fill(1), y0: y0 - P.depth, base: y0 - P.depth, top: y0 + (enclosed ? spec.pavH || 3.6 : 0), kind: 'TRANSPORT', struct: 'PUBLIC', levels: [[y0 - P.depth, P.depth]] }); }
    // lights: pit and corridor
    for (const [lx, ly, lz] of [[0, -P.depth + CLEAR - 0.1, zM - 0.8], [0, (spec.canopyH || 3.2) - 0.2, (front + zM) / 2]]) { const [wx, wz] = T(lx, lz); out.lights.push(wx, y0 + ly, wz, -1, 0); }
  }
  for (const o of OPENINGS) {
    if (Math.floor(o.x / TILE) !== tx || Math.floor(o.z / TILE) !== tz) continue;
    if ((o.ent || []).some((i) => { const e = ENTRANCES.find((r) => r.id === +i); return e && e.t !== 'none' && e.t !== 'bldg' && openingOf(e.id) === o; })) continue;
    const a = Math.atan2(-o.nx, -o.nz) + Math.PI, c = Math.cos(a), s2 = Math.sin(a);       // local -z = into the vestibule... seal faces out
    out.draws.push({ name: 'mentry_seal', m: [c, 0, s2, o.x + o.nx * 0.15 - ox, 0, 1, 0, o.y, -s2, 0, c, o.z + o.nz * 0.15 - oz] }); out.seals.push(o.id);
    const ux = -o.nz, uz = o.nx; out.phys.segs.push(o.x + o.nx * 0.15 + ux * 2.3 - ox, o.z + o.nz * 0.15 + uz * 2.3 - oz, o.x + o.nx * 0.15 - ux * 2.3 - ox, o.z + o.nz * 0.15 - uz * 2.3 - oz, o.y, o.y + CLEAR, 0); out.phys.segIds.push('mentryseal' + o.id);
  }
  return out;
}
