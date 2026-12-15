// Street entrances of the underground metro stations of Tashkent: the stair down from the pavement with its parapets, canopy
// or pavilion, signs and lights, the cut in the ground it needs, and the underpass corridor from the stair foot to the
// station vestibule (the vestibule, platforms and tunnels belong to fam_metro).
//
// Research: design/research/metroentry/NOTES.md. Per-entrance data (type, size, bearing): public/src/kit/metroentry_data.js.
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
import { STATIONS, ENTRANCES, TYPES, OPENINGS as OPENINGS_DATA, NETWORKS } from './metroentry_data.js';

defMaterial('mentry_polycarb', { color: [1, 1, 1], rough: 0.5, metal: 0.0, double: true });          // cellular polycarbonate, tinted per vertex
defMaterial('mentry_steel', { color: [1, 1, 1], rough: 0.32, metal: 0.85 });                          // brushed stainless handrails, trims
defMaterial('mentry_lattice', { color: [1, 1, 1], rough: 0.5, metal: 0.2, double: true });          // perforated screen strips (two-sided)
defMaterial('mentry_glass', { color: [0.30, 0.38, 0.40], rough: 0.06, metal: 0.45, double: true });   // pavilion glazing (opaque like all kit glass)

// ---------------------------------------------------------------------------------------------------------- dimensions
// Stair: riser 0.15 m, going 0.33 m (2r + g = 0.63 m); at most 16 risers per flight, landings 1.6 m (estimated from Soviet
// underpass practice and pano step counts, see NOTES.md); clear width 4 m or more between the parapets (pavilions 5 m). Underpass: floor 4.2 m below the pavement, clear height 2.7 m,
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
  for (const s of [1, -1]) { const x = s * (hw + 0.05); g.quad('metal_paint', [x, 0.08, front], [x, 0.08, zB + 0.1], [x, 0.94, zB + 0.1], [x, 0.94, front], { color: COL.arch_grey, double: true }); }   // steel infill: the stair-well edge reads as a barrier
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
// dbl: walls two-sided (separate runs: at a sharp turn one leg's wall can stand at the edge of the other leg's floor)
function corridor(g, lod, w = CW, R, len = BAY, dbl = false) {
  const hw = w / 2, z0 = 0, z1 = -len, H = CLEAR;
  g.box('marble', -hw, -0.02, z1, hw, 0, z0, { only: 'Y', color: jit(R, COL.floor, 0.04) });
  g.box('concrete', -hw, H, z1, hw, H + 0.02, z0, { only: 'y', color: COL.ceiling });
  for (const s of [1, -1]) {
    const x = s * hw;
    g.quad('marble', [x, 0, s < 0 ? z0 : z1], [x, 0, s < 0 ? z1 : z0], [x, H, s < 0 ? z1 : z0], [x, H, s < 0 ? z0 : z1], { color: COL.tile_wall, double: dbl });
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
const MIN_W = { vault: 4.0, flat: 4.0, open: 4.0, pav_glass: 5.0, pav_stone: 5.0 };
const COLOUR_KEYS = ['wall', 'cap', 'roof', 'arch', 'tread', 'lining', 'line'];
export function specOf(e) {
  const st = STATIONS[e.st] || {}, ty = TYPES[e.t] || {};
  const sp = { ...ty, ...st.style, ...(e.v || {}), type: e.t, name: st.label, line: st.line, depth: (e.v && e.v.depth) || st.depth || 4.2 };
  if (MIN_W[sp.type]) sp.w = Math.max(sp.w || 0, MIN_W[sp.type]);            // real size: stairs 4 m between the parapets at least, pavilions 5 m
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
register('mentry_type_barrel', { ...specOf({ t: 'vault', st: 'turkiston' }), form: 'barrel', roof: COL.pc_smoke, wall: COL.granite_bluegrey, w: 4.0, canopyH: 3.0 });      // Turkiston / Bodomzor kind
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
// The corridor leaves the stair foot straight, then runs in straight legs joined by plain square / mitred corners to a point 4 m
// in front of the opening, and from there straight along the opening's normal to the boundary plane. It goes round the
// vestibule boxes of its station; any difference between the stair foot level and the vestibule floor is taken by flights in
// the corridor (riser <= 0.16 m), placed on the longest legs. Corridor clear width = max(4.5 m, stair width).
let OPENINGS = OPENINGS_DATA || [], OPEN_BY_ENT = null;
export function setOpenings(list) { OPENINGS = list || []; OPEN_BY_ENT = null; ROUTES.clear(); BOXES.clear(); NETS = null; NET_OF.clear(); }
export function openingOf(id) {
  if (!OPEN_BY_ENT) {        // an entrance listed by two openings (interchanges) takes the nearer one; the other gets sealed
    OPEN_BY_ENT = new Map(); const pos = new Map(ENTRANCES.map((e) => [e.id, mentryPlace(e)]));
    for (const o of OPENINGS) for (const i of o.ent || []) { const q = pos.get(+i), old = OPEN_BY_ENT.get(+i), d = (x) => q ? Math.hypot(x.x - q.x, x.z - q.z) : 0; if (!old || d(o) < d(old)) OPEN_BY_ENT.set(+i, o); }
    // entrances of a mapped underpass network (NETWORKS) reach the vestibule through the network's opening
    for (const D of Object.values(NETWORKS || {})) { const o = OPENINGS.find((x) => x.id === D.open); if (o) for (const i of Object.keys(D.stairs || {})) OPEN_BY_ENT.set(+i, o); }
  }
  return OPEN_BY_ENT.get(+id) || null;
}
const ROUTES = new Map();
// vestibule boxes of one station, inflated by m: { cx, cz, ax, az, a0, a1, r }
const BOXES = new Map();
function boxesOf(station, m) {
  const key = station + ':' + m; if (BOXES.has(key)) return BOXES.get(key);
  const seen = new Set(), out = []; BOXES.set(key, out);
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
    // the first corner sits straight ahead of the stair foot (long lead-in) or right at it (short); with each, try generous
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
        if (score > bestM + 1e-6) { best = cand; bestM = score; tight = m < hw || dropped; }      // the long lead-in wins ties: a corner right at the foot crowds the stair
        break;
      }
    }
    const conflict = !best; if (!best) best = [[S[0] + d0[0] * (R + 0.6), S[1] + d0[1] * (R + 0.6)], A];
    // the lead-in corner is pointless when the next point lies straight on along the stair axis: go there straight (a leg at an
    // angle to the stair would leave a gap beside the stair foot)
    if (best.length >= 2) { const q = best[1], dx = q[0] - S[0], dz = q[1] - S[1], L = Math.hypot(dx, dz); if (L > 1.5 && Math.hypot(q[0] - best[0][0], q[1] - best[0][1]) < 2 * R && (dx * d0[0] + dz * d0[1]) / L > 0.9995) best = best.slice(1); }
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
  const W = spec.w || 4.2, hw = Math.max(o.w || 4.5, W) / 2;
  // pit wall corners at the foot (opening frame: a out from the wall, t along it); a skewed stair has one nearer the wall.
  // The hall reaches the farther one (no floorless corner beside the stair); its back wall meets each pit wall's outer face
  // where that face crosses the back line (G), so nothing of the hall's walls stands in front of the stair
  const F = [1, -1].map((k) => { const q = [S[0] + p.c * k * (W / 2 + WALL), S[1] - p.s * k * (W / 2 + WALL)]; return [(q[0] - o.x) * n[0] + (q[1] - o.z) * n[1], (q[0] - o.x) * tv[0] + (q[1] - o.z) * tv[1]]; }).sort((a, b) => a[1] - b[1]);
  const aL = Math.max(aS, F[0][0], F[1][0]) + 0.02, dt = d0[0] * tv[0] + d0[1] * tv[1], G = F.map(([fa, ft]) => [aL, ft - dt * (aL - fa) / facing]);
  const tMin = Math.min(-hw, tS - W / 2 - WALL - 0.5, G[0][1] - 0.5), tMax = Math.max(hw, tS + W / 2 + WALL + 0.5, G[1][1] + 0.5);
  // walk: off the last step along the stair to in front of both pit corners, then across the hall to the opening's axis,
  // then straight in
  const aW = Math.max(0.15, Math.min(aS - 0.25, F[0][0] - 0.15, F[1][0] - 0.15)), st = Math.max(0, (aS - aW) / facing), S2 = [S[0] + d0[0] * st, S[1] + d0[1] * st], a2 = (S2[0] - o.x) * n[0] + (S2[1] - o.z) * n[1];
  const P2 = [o.x + n[0] * a2, o.z + n[1] * a2];
  const rt = { o, wc: 2 * hw, S, d0, pts: [S, S2, P2, [o.x, o.z]], inside: false, conflict: false, tight: false, stub: { aS, aL, tS, tMin, tMax, W, n, tv, F, G } };
  return { name, depth, rt };
}
// Side case: the opening is in a wall that runs beside the lower end of the stair (stair roughly parallel to the wall, the
// opening level with the stair or just past its foot), so a corridor from the foot would have to squeeze past the stair.
// Instead an L-shaped hall in the opening's frame: the strip between the vestibule wall and the stair's pit wall, and a
// landing across the whole stair beyond its foot. The stair keeps its riser count and length and takes the drop to the
// vestibule floor (risers 0.135-0.16 m).
export function sideOf(e, y0) {
  const o = openingOf(e.id); if (!o || e.t === 'none' || e.t === 'bldg' || netOf(e.id)) return null;
  const rt0 = mentryRoute(e, null); if (!rt0) return null;
  const sp0 = VARIANTS[partName(e)];                     // only where the usual corridor is squeezed, or has no room for its flights
  if (!rt0.tight && Math.ceil(Math.abs(y0 - (sp0.depth || 4.2) - o.y) / 0.16 - 1e-6) <= routeCapacity(rt0)) return null;
  const name0 = partName(e), spec = VARIANTS[name0], p = mentryPlace(e), d0 = [-p.s, -p.c], depth = y0 - o.y, { lo, hi, n: n0 } = stairRange(spec);
  const risers = depth > hi ? Math.ceil(depth / 0.16 - 1e-6) : depth < lo ? Math.floor(depth / 0.135 + 1e-6) : n0;     // more (fewer) risers: a longer (shorter) stair
  if (risers < 8 || depth / risers > 0.16 + 1e-6 || depth / risers < 0.135 - 1e-6) return null;
  const P0 = stairPlan(depth, { ...spec, risers });
  const S = L2W(p, 0, P0.zFoot), n = [o.nx, o.nz], tv = [o.nz, -o.nx], dn = d0[0] * n[0] + d0[1] * n[1], dtv = d0[0] * tv[0] + d0[1] * tv[1];
  if (Math.abs(dn) > 0.35) return null;
  const sg = Math.sign(dtv), W = spec.w || 4.2, xo = W / 2 + WALL, hwO = (o.w || 4.5) / 2;
  const aS = (S[0] - o.x) * n[0] + (S[1] - o.z) * n[1], uS = sg * ((S[0] - o.x) * tv[0] + (S[1] - o.z) * tv[1]);      // u: along the wall, the way the stair descends
  const aP = aS - xo * Math.sqrt(1 - dn * dn) - 0.02 - Math.abs(dn) * 0.5;      // front strip: up to just short of the pit's outer face
  if (aP < 2.4 || aP > 9 || uS < -hwO - 3 || uS > hwO + 14) return null;
  const name = name0 + '_s' + Math.round(depth * 100) + 'r' + risers; if (!VARIANTS[name]) register(name, { ...spec, depth, risers });
  const aM = aS + xo + 0.3, u1 = Math.max(uS + 4.0, hwO + 0.3), u0 = Math.min(-hwO - 0.3, uS - 1);
  const rects = [{ a0: 0.02, a1: aM, u0: uS, u1 }];                                  // landing beyond the foot, across the stair
  if (u0 < uS - 0.01) rects.unshift({ a0: 0.02, a1: aP, u0, u1: uS });             // the strip between the wall and the stair
  const aE = Math.min(aP, aM) / 2, U = (a, u) => [o.x + n[0] * a + tv[0] * sg * u, o.z + n[1] * a + tv[1] * sg * u];
  const S2 = [S[0] + d0[0] * 1.5, S[1] + d0[1] * 1.5], a2 = (S2[0] - o.x) * n[0] + (S2[1] - o.z) * n[1], u2 = sg * ((S2[0] - o.x) * tv[0] + (S2[1] - o.z) * tv[1]);
  const pts = [S, S2, U(aE, u2), U(aE, 0), [o.x, o.z]];
  const rt = { o, wc: 2 * hwO, S, d0, pts, inside: false, conflict: false, tight: false, stub: true, side: { rects, sg, n, tv, gap: [aS - W / 2, aS + W / 2], uS, hwO, a2 } };
  return { name, depth, rt };
}
export function entranceDepth(e, y0) {
  const mp = netOf(e.id) ? memberPlan(e, y0) : null; if (mp) return { name: mp.name, depth: mp.depth, rt: memberRoute(mp), mp };
  const st = stubOf(e, y0); if (st) return st;
  const sd = sideOf(e, y0); if (sd) return sd;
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
  if (Math.abs(rt.o.y - yS) < 0.06) yS = rt.o.y;                           // a few cm: the corridor floor just meets the stair foot
  let dy = rt.o.y - yS; const n0 = Math.ceil(Math.abs(dy) / 0.16 - 1e-6), r = n0 ? Math.abs(dy) / n0 : 0; let left = n0;
  // clearance at each vertex: at a sharp turn the two legs overlap for hw / tan(angle / 2); flights stay out of that
  const dir = (l) => [(l.b[0] - l.a[0]) / l.L, (l.b[1] - l.a[1]) / l.L], hw = rt.wc / 2;
  // each turn is a plain corner (plateOf: the legs' walls run on to where they meet); its legs stop t short of the vertex
  const plates = legs.slice(1).map((l, i) => { const a = dir(legs[i]), b = dir(l); return plateOf([[-a[0], -a[1]], b], hw); });
  const clr = (i) => { const a = dir(legs[i]), b = dir(legs[i + 1]), phi = Math.acos(Math.max(-1, Math.min(1, -(a[0] * b[0] + a[1] * b[1])))), t = plates[i].t + 0.3; return Math.max(t, phi < 2.6 ? hw / Math.tan(phi / 2) + 0.6 : t); };
  legs.forEach((l, i) => { l.cs = i > 0 ? clr(i - 1) : 0; l.ce = i < legs.length - 1 ? clr(i) : 0; });
  const order = legs.map((l, i) => i).filter((i) => i > 0 && i < legs.length - 1).sort((i, j) => legs[j].L - legs[i].L);
  for (const i of order) { if (!left) break; const l = legs[i], room = l.L - l.cs - l.ce - 1.2, k = Math.min(left, Math.floor(room / GOING)); if (k > 0) { l.flights.push({ s: l.cs + 0.6, k, r: r * Math.sign(dy) }); left -= k; } }
  if (left) { const l = legs[0]; l.flights.push({ s: 0.3, k: left, r: r * Math.sign(dy), forced: true }); left = 0; }      // too little room: a flight right at the foot
  let y = yS; for (const l of legs) { l.y0 = y; for (const f of l.flights) y += f.k * f.r; l.y1 = y; }
  return { legs, plates };
}
// Corridor flight piece: k risers of r (negative = down) along -z from z = 0, floor 0 before, k*r after; side walls,
// ceiling at the upper floor + CLEAR, with the step in the ceiling closed at the lower end.
function corrFlight(g, lod, w, k, r, dbl = false) {
  const hw = w / 2, run = k * GOING, yTop = Math.max(0, k * r), yb = Math.min(0, k * r), H = CLEAR;
  const yAt = (i) => (i + 1) * r;           // tread i (0..k-1) level
  for (let i = 0; i < k; i++) g.box('marble', -hw, yb - 0.02, -(i + 1) * GOING, hw, yAt(i), -i * GOING, { skip: 'y', color: COL.granite_grey });     // solid blocks down to the lower floor
  if (r < 0) g.box('marble', -hw, yb - 0.02, -0.02, hw, 0, 0, { only: 'z', color: COL.granite_grey });                // the first riser, under the upper floor's edge
  g.box('concrete', -hw, yTop + H, -run, hw, yTop + H + 0.02, 0, { only: 'y', color: COL.ceiling });
  const zLow = r < 0 ? -run : 0; g.quad('concrete', [hw, yb + H, zLow], [-hw, yb + H, zLow], [-hw, yTop + H, zLow], [hw, yTop + H, zLow], { color: COL.ceiling, double: true });
  for (const s of [1, -1]) { const x = s * hw, a = [x, yb - 0.2, 0], b = [x, yb - 0.2, -run], c = [x, yTop + H, -run], d = [x, yTop + H, 0]; if (s < 0) g.quad('marble', a, b, c, d, { color: COL.tile_wall, double: dbl }); else g.quad('marble', b, a, d, c, { color: COL.tile_wall, double: dbl }); }
  if (!lod) for (const x of [hw - 0.07, -(hw - 0.07), 0]) tube(g, [x, 0.9, 0.3], [x, k * r + 0.9, -run - 0.3], 0.022, 6);
}
// Draw + physics of one entrance's corridor, in world metres (absolute y). Returns { g builder fn, phys, lights, bld }.
function buildRun(e, rt, yS, wS) {
  if (rt.side) return buildSide(e, rt);
  if (rt.stub) return buildLobby(e, rt);
  const { legs, plates } = routeLevels(rt, yS), hw = rt.wc / 2;
  const phys = { segs: [], floors: [], ramps: [] }, lights = [], bld = [], items = [];
  const seg = (a, b, y0, y1) => phys.segs.push(a[0], a[1], b[0], b[1], y0, y1);
  const rect = (c, u, hx, hz, y0, y1) => bld.push({ c, u, hx, hz, y0, y1 });
  legs.forEach((l, i) => {
    const d = [(l.b[0] - l.a[0]) / l.L, (l.b[1] - l.a[1]) / l.L], u = [-d[1], d[0]], last = i === legs.length - 1;
    let s0 = i === 0 ? 0 : plates[i - 1].t, s1 = last ? l.L : l.L - plates[i].t; if (s1 - s0 < 0.3) { s0 = 0; s1 = i === 0 && !l.flights.length ? Math.max(0, s1) : l.L; }      // a leg shorter than its corners: the corner reaches the stair foot (first leg), else the leg is drawn whole
    let s = s0, y = l.y0;
    const pieces = []; for (const f of l.flights) { const fs = Math.max(s0, Math.min(f.s, s1 - f.k * GOING)); if (fs > s + 0.01) pieces.push({ kind: 'lev', s, e: fs, y }); pieces.push({ kind: 'fl', s: fs, e: fs + f.k * GOING, y, k: f.k, r: f.r }); s = fs + f.k * GOING; y += f.k * f.r; }
    if (s1 > s + 0.01) pieces.push({ kind: 'lev', s, e: s1, y });
    for (const pc of pieces) {
      const P0 = [l.a[0] + d[0] * pc.s, l.a[1] + d[1] * pc.s], len = pc.e - pc.s, mid = [l.a[0] + d[0] * (pc.s + pc.e) / 2, l.a[1] + d[1] * (pc.s + pc.e) / 2];
      // drawn 3 cm over a flight's first riser (no seam); the corners start exactly where the legs end
      const da = 0, db = pc.kind === 'lev' && pc.e < s1 - 1e-6 ? 0.03 : 0;
      items.push({ ...pc, P0: [P0[0] - d[0] * da, P0[1] - d[1] * da], d, len: len + da + db });
      const top = pc.kind === 'fl' ? Math.max(pc.y, pc.y + pc.k * pc.r) : pc.y;
      for (const sg of [1, -1]) seg([l.a[0] + d[0] * pc.s + u[0] * hw * sg, l.a[1] + d[1] * pc.s + u[1] * hw * sg], [l.a[0] + d[0] * pc.e + u[0] * hw * sg, l.a[1] + d[1] * pc.e + u[1] * hw * sg], Math.min(pc.y, top) - 0.3, top + CLEAR);
      if (pc.kind === 'lev') { const ea = pc.s <= s0 + 1e-6 && i > 0 ? 0.5 : 0, eb = pc.e >= s1 - 1e-6 && !last ? 0.5 : 0, cm = (pc.s - ea + pc.e + eb) / 2;     // reach into the corners
        phys.floors.push(l.a[0] + d[0] * cm, l.a[1] + d[1] * cm, u[0], u[1], hw, (len + ea + eb) / 2, pc.y); }
      else { const k = pc.k * pc.r / len; phys.ramps.push(mid[0], mid[1], u[0], u[1], hw, len / 2, pc.y + pc.k * pc.r / 2, d[0] * k, d[1] * k); }
      rect(mid, u, hw + 0.3, len / 2, Math.min(pc.y, pc.y + (pc.k || 0) * (pc.r || 0)), top + CLEAR);
      for (let z = 3; z < len; z += 6) lights.push(P0[0] + d[0] * z, top + CLEAR - 0.1, P0[1] + d[1] * z);
    }
    if (i === 0 && hw > wS + 0.01) for (const sg of [1, -1]) { const a = [l.a[0] + u[0] * wS * sg, l.a[1] + u[1] * wS * sg], b = [l.a[0] + u[0] * hw * sg, l.a[1] + u[1] * hw * sg]; seg(a, b, l.y0, l.y0 + CLEAR); items.push({ kind: 'cap', a, b, y: l.y0 }); }
    if (!last) {                                     // the corner at the end of this leg (walls, floor, light as a network junction)
      const pl = plates[i]; accPlate({ items, segs: phys.segs, floors: phys.floors, lights }, l.b, l.y1, pl, hw);
      rect(l.b, [1, 0], pl.rc, pl.rc, l.y1, l.y1 + CLEAR);
    }
    if (last && hw > (rt.o.w || 4.5) / 2 + 0.01) for (const sg of [1, -1]) {     // a corridor wider than the vestibule opening: walls beside it
      const a = [l.b[0] + u[0] * (rt.o.w || 4.5) / 2 * sg, l.b[1] + u[1] * (rt.o.w || 4.5) / 2 * sg], b = [l.b[0] + u[0] * hw * sg, l.b[1] + u[1] * hw * sg];
      seg(a, b, l.y1 - 0.3, l.y1 + CLEAR); items.push({ kind: 'cap', a, b, y: l.y1 }); }
  });
  const draw = (g, lod, ox) => {
    const Rr = RNG(seedOf('run' + e.id));
    for (const it of items) {
      if (it.kind === 'plate') { drawPlate(g, lod, it, ox, true); continue; }
      if (it.kind === 'cap') { const a = [it.a[0] - ox[0], it.a[1] - ox[1]], b = [it.b[0] - ox[0], it.b[1] - ox[1]]; g.quad('marble', [a[0], it.y, a[1]], [b[0], it.y, b[1]], [b[0], it.y + CLEAR, b[1]], [a[0], it.y + CLEAR, a[1]], { color: COL.tile_wall, double: true }); continue; }
      const yaw = Math.atan2(-it.d[0], -it.d[1]); g.push(M.mul(M.translate(it.P0[0] - ox[0], it.y, it.P0[1] - ox[1]), M.rotY(yaw)));
      if (it.kind === 'lev') corridor(g, lod, rt.wc, Rr, it.len, true); else corrFlight(g, lod, rt.wc, it.k, it.r, true);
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
  const { aL, tS, tMin, tMax, W, n, tv, F, G } = rt.stub, o = rt.o, y = o.y, hw = rt.wc / 2, H = CLEAR;
  const P = (a, t) => [o.x + n[0] * a + tv[0] * t, o.z + n[1] * a + tv[1] * t];
  const phys = { segs: [], floors: [], ramps: [] }, lights = [], bld = [];
  const seg = (p0, p1) => phys.segs.push(p0[0], p0[1], p1[0], p1[1], y - 0.3, y + H);
  const c = P(aL / 2 + 0.01, (tMin + tMax) / 2), u = tv;
  phys.floors.push(c[0], c[1], u[0], u[1], (tMax - tMin) / 2, aL / 2, y);
  bld.push({ c, u, hx: (tMax - tMin) / 2 + 0.3, hz: aL / 2, y0: y, y1: y + H });
  seg(P(0.02, tMin), P(aL, tMin)); seg(P(0.02, tMax), P(aL, tMax));                                   // sides
  if (-hw > tMin + 0.01) seg(P(0.02, tMin), P(0.02, -hw)); if (tMax > hw + 0.01) seg(P(0.02, hw), P(0.02, tMax));   // front, beside the opening
  seg(P(aL, tMin), P(aL, G[0][1])); seg(P(aL, G[0][1]), P(F[0][0], F[0][1])); seg(P(F[1][0], F[1][1]), P(aL, G[1][1])); seg(P(aL, G[1][1]), P(aL, tMax));   // back, closing on the stair's pit walls
  const m = P(aL / 2, (tMin + tMax) / 2); lights.push(m[0], y + H - 0.1, m[1]);
  const draw = (g, lod, ox) => {
    const a = Math.atan2(n[0], n[1]);
    g.push(M.mul(M.translate(o.x - ox[0], y, o.z - ox[1]), M.rotY(a)));       // local x = tv, local z = n (toward the stair)
    const x0 = tMin, x1 = tMax, z0 = 0.02, z1 = aL;
    g.box('marble', x0, -0.02, z0, x1, 0, z1, { only: 'Y', color: COL.floor });
    g.box('concrete', x0, H, z0, x1, H + 0.02, z1, { only: 'y', color: COL.ceiling });
    const wallZ = (xa, xb, z, face) => { if (xb - xa < 0.01) return; if (face > 0) g.quad('marble', [xb, 0, z], [xa, 0, z], [xa, H, z], [xb, H, z], { color: COL.tile_wall }); else g.quad('marble', [xa, 0, z], [xb, 0, z], [xb, H, z], [xa, H, z], { color: COL.tile_wall }); };
    wallZ(x0, -hw, z0, -1); wallZ(hw, x1, z0, -1);                                  // front beside the opening, facing the hall (+z)
    wallZ(x0, G[0][1], z1, 1); wallZ(G[1][1], x1, z1, 1);                         // back beside the stair, facing the hall (-z)
    F.forEach(([fa, ft], k) => {                   // along the pit walls' outer faces to the foot, 2 cm off them (no depth fight)
      const gt = G[k][1], ox = Math.sign(ft - tS) * 0.02;
      if (Math.hypot(fa - z1, ft - gt) > 0.01) g.quad('marble', [gt + ox, 0, z1], [ft + ox, 0, fa], [ft + ox, H, fa], [gt + ox, H, z1], { color: COL.tile_wall, double: true }); });
    g.quad('marble', [x0, 0, z1], [x0, 0, z0], [x0, H, z0], [x0, H, z1], { color: COL.tile_wall });       // side walls facing in
    g.quad('marble', [x1, 0, z0], [x1, 0, z1], [x1, H, z1], [x1, H, z0], { color: COL.tile_wall });
    if (!lod) { g.box('lamp_room_lit', (x0 + x1) / 2 - 0.6, H - 0.05, z1 / 2 - 0.08, (x0 + x1) / 2 + 0.6, H, z1 / 2 + 0.08, { color: [1, 1, 0.97] });
      for (const [xa, xb] of [[x0, -hw], [hw, x1]]) if (xb - xa > 0.05) g.box('marble', xa, 0, z0, xb, 0.15, z0 + 0.02, { only: 'Z', color: COL.granite_dark }); }
    g.pop();
  };
  return { draw, phys, lights, bld, legs: [] };
}
// The L-shaped hall of a side entrance (see sideOf): rectangles in the opening's frame (a out from the wall, u along it),
// walled on their outline except the opening and the stair's mouth. Floor at the vestibule floor.
function buildSide(e, rt) {
  const { rects, sg, n, tv, gap, uS, hwO } = rt.side, o = rt.o, y = o.y, H = CLEAR;
  const W2 = (a, u) => [o.x + n[0] * a + tv[0] * sg * u, o.z + n[1] * a + tv[1] * sg * u];
  const inside = (a, u) => rects.some((r) => a > r.a0 - 1e-6 && a < r.a1 + 1e-6 && u > r.u0 - 1e-6 && u < r.u1 + 1e-6);
  // outline: rectangle sides split at every other rectangle's coordinates; a piece is a wall where only one side is hall
  const As = [...new Set(rects.flatMap((r) => [r.a0, r.a1]))].sort((p, q) => p - q), Us = [...new Set(rects.flatMap((r) => [r.u0, r.u1]))].sort((p, q) => p - q);
  const walls = [], eps = 0.01;
  const cut = (v0, v1, holes) => { let out = [[v0, v1]]; for (const [h0, h1] of holes) out = out.flatMap(([x0, x1]) => (h1 <= x0 || h0 >= x1 ? [[x0, x1]] : [[x0, Math.max(x0, h0)], [Math.min(x1, h1), x1]].filter(([p, q]) => q - p > 0.01))); return out; };
  for (const r of rects) {
    for (const a of [r.a0, r.a1]) { const br = [r.u0, ...Us.filter((u) => u > r.u0 && u < r.u1), r.u1];
      for (let i = 0; i < br.length - 1; i++) { const um = (br[i] + br[i + 1]) / 2, inL = inside(a - eps, um), inH = inside(a + eps, um); if (inL === inH) continue;
        for (const [p0, p1] of cut(br[i], br[i + 1], Math.abs(a - 0.02) < 1e-6 ? [[-hwO, hwO]] : [])) walls.push({ k: 'a', v: a, s0: p0, s1: p1, face: inL ? -1 : 1 }); } }
    for (const u of [r.u0, r.u1]) { const br = [r.a0, ...As.filter((a) => a > r.a0 && a < r.a1), r.a1];
      for (let i = 0; i < br.length - 1; i++) { const am = (br[i] + br[i + 1]) / 2, inL = inside(am, u - eps), inH = inside(am, u + eps); if (inL === inH) continue;
        for (const [p0, p1] of cut(br[i], br[i + 1], Math.abs(u - uS) < 1e-6 ? [gap] : [])) walls.push({ k: 'u', v: u, s0: p0, s1: p1, face: inL ? -1 : 1 }); } }
  }
  const ends = (w) => (w.k === 'a' ? [[w.v, w.s0], [w.v, w.s1]] : [[w.s0, w.v], [w.s1, w.v]]);         // (a, u) end points
  const phys = { segs: [], floors: [], ramps: [] }, lights = [], bld = [];
  for (const w of walls) { const [p0, p1] = ends(w).map(([a, u]) => W2(a, u)); phys.segs.push(p0[0], p0[1], p1[0], p1[1], y - 0.3, y + H); }
  for (const r of rects) { const c = W2((r.a0 + r.a1) / 2, (r.u0 + r.u1) / 2), u = [tv[0] * sg, tv[1] * sg]; phys.floors.push(c[0], c[1], u[0], u[1], (r.u1 - r.u0) / 2, (r.a1 - r.a0) / 2, y);
    bld.push({ c, u, hx: (r.u1 - r.u0) / 2 + 0.3, hz: (r.a1 - r.a0) / 2, y0: y, y1: y + H }); lights.push(c[0], y + H - 0.1, c[1]); }
  const draw = (g, lod, ox) => {
    const L = (a, u, h) => { const q = W2(a, u); return [q[0] - ox[0], y + h, q[1] - ox[1]]; };
    for (const r of rects) {
      g.quad('marble', L(r.a0, r.u0, 0), L(r.a1, r.u0, 0), L(r.a1, r.u1, 0), L(r.a0, r.u1, 0), { color: COL.floor, double: true });
      g.quad('concrete', L(r.a0, r.u0, H), L(r.a1, r.u0, H), L(r.a1, r.u1, H), L(r.a0, r.u1, H), { color: COL.ceiling, double: true });
      if (!lod) { const m = L((r.a0 + r.a1) / 2, (r.u0 + r.u1) / 2, H - 0.05); g.box('lamp_room_lit', m[0] - 0.5, m[1], m[2] - 0.5, m[0] + 0.5, m[1] + 0.04, m[2] + 0.5, { color: [1, 1, 0.97] }); }
    }
    for (const w of walls) {
      const [p, q] = ends(w), a = L(p[0], p[1], 0), b = L(q[0], q[1], 0), c = L(q[0], q[1], H), d = L(p[0], p[1], H);
      g.quad('marble', a, b, c, d, { color: COL.tile_wall, double: true });
      if (!lod) { const nx = (w.k === 'a' ? n[0] : tv[0] * sg) * w.face, nz = (w.k === 'a' ? n[1] : tv[1] * sg) * w.face, k = 0.02;     // skirting on the hall side (face: the side the hall is on)
        g.quad('marble', [a[0] + nx * k, a[1], a[2] + nz * k], [b[0] + nx * k, b[1], b[2] + nz * k], [b[0] + nx * k, a[1] + 0.15, b[2] + nz * k], [a[0] + nx * k, a[1] + 0.15, a[2] + nz * k], { color: COL.granite_dark, double: true }); }
    }
  };
  return { draw, phys, lights, bld, legs: [] };
}
// ---------------------------------------------------------------------------------------------------------- networks
// Where several entrances reach the vestibule through one opening, their corridors used to be routed separately and met
// in the same place: one corridor's walls and its stair-foot fittings stood inside the other's walkway (walls drawn for
// the other side only, so they could not be seen). Such entrances now share one underpass network: one corridor per
// edge, junctions where edges meet, no two corridors over the same ground.
//   - mapped networks (NETWORKS, from design/research/metroentry/networks.json: the OSM layer -1 footways and steps of
//     a station, e.g. Olmazor with its sunken plaza): nodes, edges and levels from the data;
//   - every other opening shared by several entrances: the longest route is the trunk, each further route runs as
//     before until it comes within two corridor widths of the network and then turns straight onto it (a T junction).
// The shared part of a network lies at the vestibule floor (or the data's levels) and is drawn with the tile of its
// anchor (the opening, or the plaza); each entrance draws its own stair, its spur from the stair foot and its private
// legs (which take its level difference with corridor flights) with its own tile, so nothing depends on another tile's
// terrain.
// Junction plates: at a node the arms of all its edges are cut back to the same distance t, at which neighbouring arms no
// longer overlap; the plate between the arm ends is walled where arms leave gaps, the arms' side walls running on to plain corners.
const NHW = 2.25;                                   // network corridor half width (4.5 m clear)
const LLm = (ll) => [(ll[0] - LON0) * KX, -(ll[1] - LAT0) * KZ];
let NETS = null; const NET_OF = new Map(); export const NET_BAD = [];
function plateOf(dirs, hw) {
  const A = dirs.map((d) => ({ d, th: Math.atan2(d[1], d[0]) })).sort((a, b) => a.th - b.th), n = A.length;
  const gapOf = (i) => (n === 1 ? TAU : ((A[(i + 1) % n].th - A[i].th) + TAU) % TAU || TAU);
  let t = n >= 3 ? hw * 1.25 : 0.3;
  for (let i = 0; i < n; i++) { const D = gapOf(i); if (D < Math.PI - 1e-6) t = Math.max(t, hw / Math.tan(D / 2) + 0.05); }
  // corners of each arm's end (t along it, hw to its right / left); between two neighbouring arms the walls run on along the
  // arms' side lines to where they meet (a plain square or mitred corner: the inner corner of a turn or a T, the outer corner
  // of an L), or straight across where the side lines do not meet nearby (the far side of a T, a dead end)
  const R = (d) => [d[0] * t + d[1] * hw, d[1] * t - d[0] * hw], Lf = (d) => [d[0] * t - d[1] * hw, d[1] * t + d[0] * hw];
  const ring = [], walls = [];
  for (let i = 0; i < n; i++) {
    const d = A[i].d, e = A[(i + 1) % n].d, a = Lf(d), b = R(e);
    ring.push(R(d), a);                                                  // right and left corner of arm i
    const cr = d[0] * e[1] - d[1] * e[0];                                // side lines a - s d and b - s' e
    let X = null;
    if (Math.abs(cr) > 1e-3) { const dx = b[0] - a[0], dz = b[1] - a[1], s = (dx * e[1] - dz * e[0]) / -cr, s2 = (dx * d[1] - dz * d[0]) / -cr;
      if (s > 1e-3 && s2 > 1e-3 && s < t + hw + 0.05 && s2 < t + hw + 0.05) X = [a[0] - d[0] * s, a[1] - d[1] * s]; }
    const g = gapOf(i);
    if (X) { walls.push([a, X, b]); ring.push(X); }
    else if (g > Math.PI + 1e-3) {                                       // the outside of a sharp turn: the side walls run on hw past the
      const k = t + hw, a2 = [a[0] - d[0] * k, a[1] - d[1] * k], b2 = [b[0] - e[0] * k, b[1] - e[1] * k];      // centre, a straight wall between
      walls.push([a, a2, b2, b]); ring.push(a2, b2);
    } else if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) walls.push([a, b]);
  }
  const rc = Math.max(...ring.map((q) => Math.hypot(q[0], q[1])));
  return { t, rc, ring, walls, arms: A, n };
}
// The drop a network member's stair can take at its usual length: the same riser count with risers of 0.135-0.16 m.
// Returns { lo, hi } (stair depths) for the entrance spec.
function stairRange(spec) { const d = spec.depth || 4.2, n = spec.risers || Math.max(2, Math.round(d / RISE)); return { lo: Math.min(d, n * 0.135), hi: Math.max(d, n * 0.16), n }; }
// Risers the corridor of entrance e must take on its own legs to reach floor yX (terrain height at the stair head from
// the data, e.y; 0.6 m to spare when it is missing).
function risersNeeded(e, yX) {
  const spec = VARIANTS[partName(e)], { lo, hi } = stairRange(spec), d = (e.y ?? yX + (spec.depth || 4.2) + 0.6) - yX;
  return Math.ceil(Math.max(0, d - hi, lo - d) / 0.16 - 1e-6);
}
// Obstacle box of an entrance's stair inflated by m (the frame of boxesOf), as mentryRoute uses for the other stairs.
function stairBoxOf(x, m) {
  const q = mentryPlace(x), sx = VARIANTS[partName(x)]; if (!sx) return null;
  const Px = stairPlan(sx.depth || 4.2, sx);
  return { cx: q.x, cz: q.z, ax: q.s, az: q.c, a0: Px.zFoot - m, a1: (sx.front ?? 0.5) + 2.5 + m, r: (sx.w || 4.2) / 2 + WALL + 0.6 + m };
}
// Do two convex polygons overlap by more than tol (separating axis test)?
function polyOverlap(A, B, tol) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue;
    const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const q of A) { const d = q[0] * n[0] + q[1] * n[1]; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const q of B) { const d = q[0] * n[0] + q[1] * n[1]; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (Math.min(a1, b1) - Math.max(a0, b0) < tol) return false;
  }
  return true;
}
const inBoxP = (b, q) => { const [a, rr] = toBox(b, q[0], q[1]); return a > b.a0 && a < b.a1 && Math.abs(rr) < b.r; };
const norm = (d) => { const L = Math.hypot(d[0], d[1]); return [d[0] / L, d[1] / L]; };
// Shortest polyline P -> A clear of the boxes B, straight or round one or two box corners (corners 0.3 m off the boxes).
function visRoute(B, P, A) {
  if (clearPath(B, [P, A])) return [P, A];
  const C = []; for (const b of B) for (const [a, rr] of [[b.a0 - 0.3, -b.r - 0.3], [b.a0 - 0.3, b.r + 0.3], [b.a1 + 0.3, -b.r - 0.3], [b.a1 + 0.3, b.r + 0.3]]) C.push(fromBox(b, a, rr));
  let best = null, bl = Infinity;
  for (const c of C) { const q = [P, c, A], L = plen(q); if (L < bl && clearPath(B, q)) { bl = L; best = q; } }
  if (!best) for (const c1 of C) for (const c2 of C) { if (c1 === c2) continue; const q = [P, c1, c2, A], L = plen(q); if (L < bl && clearPath(B, q)) { bl = L; best = q; } }
  return best;
}
// Pieces of one corridor edge from s0 to s1 (metres from its start a, direction d), floor y at s0, flights [{ s, k, r }].
function edgePieces(L, s0, s1, y, flights) {
  const out = []; let s = s0;
  for (const f of flights) { const fs = Math.max(s, Math.min(f.s, s1 - f.k * GOING)); if (fs > s + 0.01) out.push({ kind: 'lev', s, e: fs, y }); out.push({ kind: 'fl', s: fs, e: fs + f.k * GOING, y, k: f.k, r: f.r }); s = fs + f.k * GOING; y += f.k * f.r; }
  if (s1 > s + 0.01) out.push({ kind: 'lev', s, e: s1, y });
  return out;
}
// Geometry accumulator in world metres: items to draw, phys records, lights.
const newAcc = () => ({ items: [], segs: [], floors: [], ramps: [], lights: [] });
function accEdge(acc, a, b, s0, s1, y, flights, hw) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], u = [-d[1], d[0]];
  for (const pc of edgePieces(L, s0, s1, y, flights)) {
    const len = pc.e - pc.s, P0 = [a[0] + d[0] * pc.s, a[1] + d[1] * pc.s], mid = [a[0] + d[0] * (pc.s + pc.e) / 2, a[1] + d[1] * (pc.s + pc.e) / 2];
    acc.items.push({ ...pc, P0, d, len: len + (pc.kind === 'lev' && pc.e < s1 - 1e-6 ? 0.03 : 0) });
    const top = pc.kind === 'fl' ? Math.max(pc.y, pc.y + pc.k * pc.r) : pc.y, bot = pc.kind === 'fl' ? Math.min(pc.y, pc.y + pc.k * pc.r) : pc.y;
    for (const sg of [1, -1]) acc.segs.push(a[0] + d[0] * pc.s + u[0] * hw * sg, a[1] + d[1] * pc.s + u[1] * hw * sg, a[0] + d[0] * pc.e + u[0] * hw * sg, a[1] + d[1] * pc.e + u[1] * hw * sg, bot - 0.3, top + CLEAR);
    if (pc.kind === 'lev') acc.floors.push(mid[0], mid[1], u[0], u[1], hw, len / 2, pc.y);
    else { const k = pc.k * pc.r / len; acc.ramps.push(mid[0], mid[1], u[0], u[1], hw, len / 2, pc.y + pc.k * pc.r / 2, d[0] * k, d[1] * k); }
    for (let z = 3; z < len; z += 6) acc.lights.push(P0[0] + d[0] * z, top + CLEAR - 0.1, P0[1] + d[1] * z);
  }
  return { L, d, u };
}
function accPlate(acc, v, y, pl, hw) {
  acc.items.push({ kind: 'plate', v, y, pl });
  for (const w of pl.walls) for (let i = 0; i < w.length - 1; i++) {
    const a = w[i], b = w[i + 1]; acc.segs.push(v[0] + a[0], v[1] + a[1], v[0] + b[0], v[1] + b[1], y - 0.3, y + CLEAR);
    // the strip between the wall and the parallel line through the centre (stays on the wall's inner side)
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c = Math.hypot(b[0] - a[0], b[1] - a[1]); if (c < 1e-3) continue;
    const e = [(b[0] - a[0]) / c, (b[1] - a[1]) / c], h = Math.abs(m[0] * e[1] - m[1] * e[0]), nI = [-(m[0] - e[0] * (m[0] * e[0] + m[1] * e[1])), -(m[1] - e[1] * (m[0] * e[0] + m[1] * e[1]))];
    if (h > 1e-3) acc.floors.push(v[0] + m[0] + nI[0] / 2, v[1] + m[1] + nI[1] / 2, e[0], e[1], c / 2, h / 2, y);
  }
  for (const A of pl.arms) acc.floors.push(v[0] + A.d[0] * pl.t / 2, v[1] + A.d[1] * pl.t / 2, -A.d[1], A.d[0], hw, pl.t / 2, y);
  acc.lights.push(v[0], y + CLEAR - 0.1, v[1]);
}
function drawPlate(g, lod, it, ox, dbl = false) {
  const { pl } = it, H = CLEAR, R = pl.ring, n = R.length;
  g.push(M.translate(it.v[0] - ox[0], it.y, it.v[1] - ox[1]));
  for (let i = 0; i < n; i++) {
    const a = R[i], b = R[(i + 1) % n];
    g.tri('marble', [0, 0, 0], [b[0], 0, b[1]], [a[0], 0, a[1]], { color: COL.floor });
    g.tri('concrete', [0, H, 0], [a[0], H, a[1]], [b[0], H, b[1]], { color: COL.ceiling });
  }
  for (const w of pl.walls) for (let i = 0; i < w.length - 1; i++) {
    const a = w[i], b = w[i + 1]; g.quad('marble', [a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], { color: COL.tile_wall, double: dbl });
    if (!lod) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L * 0.02, nz = (b[0] - a[0]) / L * 0.02;      // skirting, toward the centre
      g.quad('marble', [a[0] - nx, 0, a[1] - nz], [b[0] - nx, 0, b[1] - nz], [b[0] - nx, 0.15, b[1] - nz], [a[0] - nx, 0.15, a[1] - nz], { color: COL.granite_dark }); }
  }
  if (!lod) g.box('lamp_room_lit', -0.35, H - 0.06, -0.35, 0.35, H - 0.01, 0.35, { color: [1, 1, 0.97] });
  g.pop();
}
// Draw every item of an accumulator into g (world metres minus ox).
function drawAcc(g, lod, acc, hw, seed, ox) {
  const Rr = RNG(seed);
  for (const it of acc.items) {
    if (it.kind === 'plate') { drawPlate(g, lod, it, ox); continue; }
    if (it.kind === 'cap') { const a = [it.a[0] - ox[0], it.a[1] - ox[1]], b = [it.b[0] - ox[0], it.b[1] - ox[1]]; g.quad('marble', [a[0], it.y, a[1]], [b[0], it.y, b[1]], [b[0], it.y + CLEAR, b[1]], [a[0], it.y + CLEAR, a[1]], { color: COL.tile_wall, double: true }); continue; }
    if (it.kind === 'drain') { g.push(M.mul(M.translate(it.S[0] - ox[0], it.y, it.S[1] - ox[1]), M.rotY(Math.atan2(-it.d[0], -it.d[1]))));
      g.box('metal_dark', -it.w, -0.002, -0.55, it.w, 0.002, -0.25, { only: 'Y' }); if (!lod) for (let x = -it.w + 0.04; x < it.w; x += 0.05) g.box('metal_paint', x, 0.002, -0.55, x + 0.012, 0.006, -0.25, { only: 'Y', color: COL.arch_grey }); g.pop(); continue; }
    const yaw = Math.atan2(-it.d[0], -it.d[1]); g.push(M.mul(M.translate(it.P0[0] - ox[0], it.y, it.P0[1] - ox[1]), M.rotY(yaw)));
    if (it.kind === 'lev') corridor(g, lod, 2 * hw, Rr, it.len); else corrFlight(g, lod, 2 * hw, it.k, it.r);
    g.pop();
  }
}
// Flights for a level change dy on one edge: centred between s0 and s1 (0.6 m clear of each end where there is room).
function flightsFor(s0, s1, dy) {
  const k = Math.ceil(Math.abs(dy) / 0.16 - 1e-6); if (!k) return [];
  return [{ s: Math.max(s0 + 0.3, (s0 + s1) / 2 - k * GOING / 2), k, r: dy / k }];
}
// All networks (computed once from the data and the default routes; independent of terrain).
export function mentryNets() {
  if (NETS) return NETS;
  NETS = []; NET_OF.clear(); NET_BAD.length = 0;
  const ENT = new Map(ENTRANCES.map((e) => [e.id, e])), OPID = new Map(OPENINGS.map((o) => [o.id, o]));
  const finish = (net, ext = null) => {          // plates, trims, validity (ext: other corridors and stairs to keep clear of)
    const nb = net.nodes.map(() => []);
    net.edges.forEach((ed, i) => { const a = net.nodes[ed.a].p, b = net.nodes[ed.b].p, L = Math.hypot(b[0] - a[0], b[1] - a[1]); ed.L = L; ed.d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; nb[ed.a].push([ed.d[0], ed.d[1]]); nb[ed.b].push([-ed.d[0], -ed.d[1]]); });
    for (const m of net.members) nb[m.node].push([-m.d0[0], -m.d0[1]]);         // the spur arrives along the stair axis
    net.nodes.forEach((nd, i) => { nd.pl = nd.kind === 'j' ? plateOf(nb[i], net.hw) : null; nd.t = nd.pl ? nd.pl.t : 0; });
    net.bad = [];
    for (const ed of net.edges) if (ed.L < net.nodes[ed.a].t + net.nodes[ed.b].t + 0.2) net.bad.push('edge too short ' + ed.a + '-' + ed.b);
    for (const nd of net.nodes) if (nd.t > 4 * net.hw) net.bad.push('junction too acute');
    for (const m of net.members) { const nd = net.nodes[m.node]; m.lat = (nd.p[0] - m.head[0]) * -m.d0[1] + (nd.p[1] - m.head[1]) * m.d0[0]; m.proj = (nd.p[0] - m.head[0]) * m.d0[0] + (nd.p[1] - m.head[1]) * m.d0[1]; }
    // footprints: trimmed edges and spurs (centre segments, half width hw), plates (discs); no two may overlap, none may
    // cross a stair of the network or a vestibule box
    const hw = net.hw, parts = [];
    net.edges.forEach((ed, i) => { const A = net.nodes[ed.a], B = net.nodes[ed.b]; parts.push({ k: 'e' + i, a: [A.p[0] + ed.d[0] * A.t, A.p[1] + ed.d[1] * A.t], b: [B.p[0] - ed.d[0] * B.t, B.p[1] - ed.d[1] * B.t], r: hw, n: [ed.a, ed.b] }); });
    for (const m of net.members) {
      const sp = VARIANTS[partName(m.e)], P = stairPlan(sp.depth || 4.2, sp), nd = net.nodes[m.node], L0 = m.proj - nd.t, S = [nd.p[0] - m.d0[0] * m.proj, nd.p[1] - m.d0[1] * m.proj];
      if (net.kind === 'auto' && L0 + P.zFoot < 0.3) net.bad.push('no room for the spur of ' + m.id);
      if (Math.abs(m.lat) + (sp.w || 4.2) / 2 > hw - (ext ? -1e-3 : 0.05)) net.bad.push('spur of ' + m.id + ' off the stair axis');      // a stair as wide as the corridor fits
      parts.push({ k: 's' + m.id, a: [S[0] - m.d0[0] * P.zFoot, S[1] - m.d0[1] * P.zFoot], b: [nd.p[0] - m.d0[0] * nd.t, nd.p[1] - m.d0[1] * nd.t], r: hw, n: [m.node], own: m.id });
      m.box = { cx: m.head[0], cz: m.head[1], ax: -m.d0[0], az: -m.d0[1], a0: P.zFoot, a1: (sp.front ?? 0.5) + 0.3, r: (sp.w || 4.2) / 2 + WALL };
    }
    net.nodes.forEach((nd, i) => { if (nd.pl) parts.push({ k: 'p' + i, a: nd.p, b: nd.p, r: nd.pl.rc, n: [i] }); });
    net.parts = parts;
    if (net.kind === 'auto') {             // each member's own legs (spur, private edges) must hold the flights it needs
      const out = new Map(net.edges.map((ed) => [ed.a, ed])), use = net.nodes.map(() => 0), paths = net.members.map((m) => { const pa = []; for (let k = m.node, g = 0; k !== undefined && g < 200; g++) { pa.push(k); use[k]++; const ed = out.get(k); k = ed ? ed.b : undefined; } return pa; });
      net.members.forEach((m, i) => {
        const sp = VARIANTS[partName(m.e)], P = stairPlan(sp.depth || 4.2, sp), nd = net.nodes[m.node], spur = m.proj - nd.t + P.zFoot;
        let cap = Math.max(0, Math.floor((spur - 0.9) / GOING));
        for (const k of paths[i]) { if (use[k] > 1 || net.nodes[k].kind === 'open') break; const ed = out.get(k); if (ed) cap += Math.max(0, Math.floor((ed.L - net.nodes[ed.a].t - net.nodes[ed.b].t - 1.2) / GOING)); }
        if (cap < risersNeeded(m.e, net.o.y)) net.bad.push('no room for the flights of ' + m.id);
      });
    }
    if (ext && net.bad.length) return net;                                      // new layouts: only valid or not
    const sd = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
    const segd = (P, Q) => { let d = Math.min(sd(P.a, Q.a, Q.b), sd(P.b, Q.a, Q.b), sd(Q.a, P.a, P.b), sd(Q.b, P.a, P.b)); const c = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]); if (c(P.a, P.b, Q.a) * c(P.a, P.b, Q.b) < 0 && c(Q.a, Q.b, P.a) * c(Q.a, Q.b, P.b) < 0) d = 0; return d; };
    // new layouts (ext) compare the exact outlines: corridor pieces are rectangles, plates convex polygons
    const poly = (P) => { if (P.k[0] === 'p') { const v = net.nodes[P.n[0]]; return v.pl.ring.map((q) => [v.p[0] + q[0], v.p[1] + q[1]]); }
      const L = Math.hypot(P.b[0] - P.a[0], P.b[1] - P.a[1]) || 1, u = [-(P.b[1] - P.a[1]) / L * P.r, (P.b[0] - P.a[0]) / L * P.r];
      return [[P.a[0] + u[0], P.a[1] + u[1]], [P.b[0] + u[0], P.b[1] + u[1]], [P.b[0] - u[0], P.b[1] - u[1]], [P.a[0] - u[0], P.a[1] - u[1]]]; };
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const P = parts[i], Q = parts[j], shared = P.n.some((x) => Q.n.includes(x)); if (shared) continue;
      if (segd(P, Q) < P.r + Q.r - 0.05 && (!ext || polyOverlap(poly(P), poly(Q), 0.05))) { net.bad.push('overlap ' + P.k + ' ' + Q.k); if (ext) return net; }
    }
    const inB = (b, x, z, m) => { const [a, r] = toBox(b, x, z); return a > b.a0 - m && a < b.a1 + m && Math.abs(r) < b.r + m; };
    if (ext) {                    // new layouts: exact segment tests against the boxes grown by the corridor half width
      if (net.bad.length) return net;
      const grow = (b, m) => ({ ...b, a0: b.a0 - m, a1: b.a1 + m, r: b.r + m }), vb = boxesOf(net.o.station, 0).map((b) => grow(b, hw - 0.1)), memb = new Set(net.members.map((m) => m.id));
      const sb = ext.stairs.filter((x) => !memb.has(x.id)).map((x) => { const q = mentryPlace(x), sx = VARIANTS[partName(x)], Px = stairPlan(sx.depth || 4.2, sx); return { id: x.id, b: { cx: q.x, cz: q.z, ax: q.s, az: q.c, a0: Px.zFoot, a1: (sx.front ?? 0.5) + 0.3, r: (sx.w || 4.2) / 2 + WALL } }; });
      const fin = (P) => P.n.some((i) => net.nodes[i].kind === 'open');
      for (const P of parts) {
        const pt = P.k[0] === 'p', seg = (b) => (pt ? inBoxP(b, P.a) : hits(b, P.a, P.b));
        if (!pt) for (const m of net.members) if (m.id !== P.own && seg(grow(m.box, hw - 0.1))) { net.bad.push(P.k + ' crosses the stair of ' + m.id); return net; }
        for (const x of sb) if (pt ? inBoxP(grow(x.b, P.r - 0.1), P.a) : hits(grow(x.b, P.r - 0.1), P.a, P.b)) { net.bad.push(P.k + ' crosses the stair of ' + x.id); return net; }
        if (!pt) { let a = P.a, b = P.b; if (fin(P)) { const o = net.nodes.find((nd) => nd.kind === 'open').p, L = Math.hypot(b[0] - a[0], b[1] - a[1]), cut = hw + 0.5;      // the end at the opening touches the vestibule
            if (Math.hypot(b[0] - o[0], b[1] - o[1]) < Math.hypot(a[0] - o[0], a[1] - o[1])) { if (L <= cut) continue; b = [b[0] - (b[0] - a[0]) / L * cut, b[1] - (b[1] - a[1]) / L * cut]; } else { if (L <= cut) continue; a = [a[0] + (b[0] - a[0]) / L * cut, a[1] + (b[1] - a[1]) / L * cut]; } }
          for (const B of vb) if (hits(B, a, b)) { net.bad.push(P.k + ' enters a vestibule'); return net; } }
        const f = fin(P); for (const Q of ext.others) if (!(f && Q.fin) && segd(P, Q) < P.r + Q.r - 0.05) { net.bad.push('overlap ' + P.k + ' ' + Q.k); return net; }
      }
      return net;
    }
    for (const P of parts) { if (P.k[0] === 'p') continue; const L = Math.hypot(P.b[0] - P.a[0], P.b[1] - P.a[1]), n = Math.max(1, Math.ceil(L / 0.5));
      for (let q = 0; q <= n; q++) { const x = P.a[0] + (P.b[0] - P.a[0]) * q / n, z = P.a[1] + (P.b[1] - P.a[1]) * q / n;
        for (const m of net.members) if (m.id !== P.own && inB(m.box, x, z, hw - 0.1)) { net.bad.push(P.k + ' crosses the stair of ' + m.id); break; }
        if (!net.nodes.some((nd) => nd.kind === 'open' && Math.hypot(nd.p[0] - x, nd.p[1] - z) < hw + 0.5)) for (const b of boxesOf(net.o.station, 0)) if (inB(b, x, z, hw - 0.1)) { net.bad.push(P.k + ' enters a vestibule'); break; } } }
    net.bad = [...new Set(net.bad)];
    return net;
  };
  const member = (e, node) => { const q = mentryPlace(e); return { e, id: e.id, node, d0: [-q.s, -q.c], head: [q.x, q.z] }; };
  // a route's own points after the stair foot; the first lies on the stair axis (the spur runs along it)
  const ownPts = (rt) => { const S = rt.pts[0], d0 = rt.d0, q = rt.pts[1], lat = (q[0] - S[0]) * -d0[1] + (q[1] - S[1]) * d0[0];
    if (Math.abs(lat) < 0.3) return rt.pts.slice(1); const L = rt.wc / 2 * 1.3 + 0.6; return [[S[0] + d0[0] * L, S[1] + d0[1] * L], ...rt.pts.slice(1)]; };
  // ---- mapped networks
  for (const [nid, D] of Object.entries(NETWORKS || {})) {
    const o = OPID.get(D.open); if (!o) continue;
    const hw = NHW, c = D.plaza ? LLm(D.plaza.ll) : null, Rp = D.plaza ? D.plaza.r : 0, key = Object.keys(D.nodes), idx = new Map(key.map((k, i) => [k, i]));
    const ub = (deg) => [Math.sin(deg * Math.PI / 180), -Math.cos(deg * Math.PI / 180)];
    const nodes = key.map((k) => {
      const n = D.nodes[k]; let p, kind = 'j', oo = o;
      if (n.open) { oo = OPID.get(n.open) || o; p = [oo.x, oo.z]; kind = 'open'; }
      else if (n.gate != null) { const u = ub(n.gate); p = [c[0] + u[0] * Math.sqrt(Rp * Rp - hw * hw), c[1] + u[1] * Math.sqrt(Rp * Rp - hw * hw)]; kind = 'gate'; }
      else if (n.apr != null) { const u = ub(n.apr); p = [c[0] + u[0] * (Rp + 3), c[1] + u[1] * (Rp + 3)]; }
      else {
        p = LLm(n.ll);
        if (n.snap && ENT.get(n.snap)) { const q = mentryPlace(ENT.get(n.snap)), d0 = [-q.s, -q.c], s = (p[0] - q.x) * d0[0] + (p[1] - q.z) * d0[1]; p = [q.x + d0[0] * s, q.z + d0[1] * s]; }
        if (n.axis && OPID.get(n.axis)) { const a = OPID.get(n.axis), s = (p[0] - a.x) * a.nx + (p[1] - a.z) * a.nz; p = [a.x + a.nx * s, a.z + a.nz * s]; }
      }
      return { k, p, kind, y: (n.lv === 'v' || !n.lv ? oo.y : oo.y + (D.dy || {})[n.lv]), o: kind === 'open' ? oo : null, owner: 'net' };
    });
    const net = { id: nid, st: D.st, kind: 'data', o, hw, nodes, edges: D.edges.map(([a, b]) => ({ a: idx.get(a), b: idx.get(b), owner: 'net' })), members: [], anchor: c || [o.x, o.z], plaza: D.plaza ? { c, r: Rp, gates: nodes.map((n, i) => (n.kind === 'gate' ? i : -1)).filter((i) => i >= 0) } : null };
    for (const [eid, nk] of Object.entries(D.stairs || {})) { const e = ENT.get(+eid); if (e && idx.has(nk)) net.members.push(member(e, idx.get(nk))); }
    // the corridors are at least as wide as each stair arriving off their axis needs (stairs of 4 m and more)
    for (const m of net.members) { const nd = nodes[m.node], lat = (nd.p[0] - m.head[0]) * -m.d0[1] + (nd.p[1] - m.head[1]) * m.d0[0]; net.hw = Math.max(net.hw, Math.abs(lat) + (VARIANTS[partName(m.e)].w || 4.2) / 2 + 0.1); }
    net.hw = Math.ceil(net.hw * 20) / 20;
    key.forEach((k, i) => { const g = D.nodes[k].gate; if (g != null) { const u = ub(g), r = Math.sqrt(Rp * Rp - net.hw * net.hw); nodes[i].p = [c[0] + u[0] * r, c[1] + u[1] * r]; } });
    finish(net); NETS.push(net); for (const m of net.members) NET_OF.set(m.id, { net, m });
  }
  // ---- openings shared by several entrances
  const groups = new Map();
  for (const e of ENTRANCES) {
    if (e.t === 'none' || e.t === 'bldg' || NET_OF.has(e.id)) continue;
    const o = openingOf(e.id); if (!o) continue;
    const spec = VARIANTS[partName(e)], P0 = stairPlan(spec.depth || 4.2, spec), p = mentryPlace(e), d0 = [-p.s, -p.c], S = L2W(p, 0, P0.zFoot);
    const n = [o.nx, o.nz], aS = (S[0] - o.x) * n[0] + (S[1] - o.z) * n[1]; if (-(n[0] * d0[0] + n[1] * d0[1]) > 0.8 && aS > 0.3 && aS < 9) continue;    // end-wall entrance: its own lobby
    const rt = mentryRoute(e, null); if (!rt) continue;
    (groups.get(o.id) || groups.set(o.id, []).get(o.id)).push({ e, rt });
  }
  const build = (oid, L, Dj) => {
    const o = L[0].rt.o, hw = Math.max(NHW, ...L.map((x) => x.rt.wc / 2)), nodes = [], edges = [], members = [];
    const node = (p, kind = 'j') => { nodes.push({ p: [p[0], p[1]], kind, y: kind === 'open' ? o.y : null, o: kind === 'open' ? o : null }); return nodes.length - 1; };
    // trunk
    const tp = [L[0].rt.pts[0], ...ownPts(L[0].rt)]; let prev = -1;
    for (let i = 1; i < tp.length; i++) { const k = node(tp[i], i === tp.length - 1 ? 'open' : 'j'); if (prev >= 0) edges.push({ a: prev, b: k }); else members.push(member(L[0].e, k)); prev = k; }
    for (const { e, rt } of L.slice(1)) {
      const pts = [rt.pts[0], ...ownPts(rt)], segs = edges.map((ed, i) => ({ i, a: nodes[ed.a].p, b: nodes[ed.b].p }));
      const near = (q) => { let best = null; for (const s of segs) { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((q[0] - s.a[0]) * dx + (q[1] - s.a[1]) * dz) / L2)), x = s.a[0] + dx * t, z = s.a[1] + dz * t, dd = Math.hypot(q[0] - x, q[1] - z); if (!best || dd < best.dd) best = { dd, s, t, J: [x, z] }; } return best; };
      let hit = null;
      for (let i = 0; i < pts.length - 1 && !hit; i++) {
        const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 0; s <= l; s += 0.25) { const q = [a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l], nr = near(q); if (nr && nr.dd < Dj) { hit = { i: Math.max(i, 1), q: i === 0 ? pts[1] : q, nr: i === 0 ? near(pts[1]) : nr }; break; } }
      }
      if (!hit) return null;
      // branch: the route's own vertices before the hit, the turning point, then straight onto the network
      const chain = []; for (let i = 1; i <= hit.i; i++) chain.push(pts[i]);
      if (Math.hypot(hit.q[0] - chain[chain.length - 1][0], hit.q[1] - chain[chain.length - 1][1]) > 1.0) chain.push(hit.q);
      const { s, t } = hit.nr, ed = edges[s.i], La = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), snap = 2.5 * hw;
      let J;
      if (t * La < snap && nodes[ed.a].kind === 'j') J = ed.a;
      else if ((1 - t) * La < snap && nodes[ed.b].kind === 'j') J = ed.b;
      else if ((1 - t) * La < snap) J = ed.a;                       // never onto the opening itself: the last leg stays straight
      else { J = node(hit.nr.J); edges.push({ a: J, b: ed.b }); ed.b = J; }
      let p2 = -1; for (const q of chain) { const k = node(q); if (p2 >= 0) edges.push({ a: p2, b: k }); else members.push(member(e, k)); p2 = k; }
      edges.push({ a: p2, b: J });
    }
    return finish({ id: 'o' + oid, st: L[0].e.st, kind: 'auto', o, hw, nodes, edges, members, anchor: [o.x, o.z], plaza: null });
  };
  // corridors already laid out near a group: accepted networks and the separate routes of entrances in no group; a new
  // layout must keep clear of them and of every stair of the station
  const inGroup = new Set([...groups.values()].filter((L) => L.length > 1).flatMap((L) => L.map((x) => x.e.id)));
  const othersOf = (L) => {
    const st = L[0].e.st, own = new Set(L.map((x) => x.e.id)), out = [];
    for (const x of ENTRANCES) {
      if (x.st !== st || own.has(x.id) || x.t === 'none' || x.t === 'bldg' || inGroup.has(x.id) || NET_OF.has(x.id)) continue;
      const rt = mentryRoute(x, null); if (rt) for (let i = 0; i < rt.pts.length - 1; i++) out.push({ a: rt.pts[i], b: rt.pts[i + 1], r: rt.wc / 2, k: 'route ' + x.id, fin: i === rt.pts.length - 2 });
    }
    for (const N of NETS) if (N.st === st) for (const P of N.parts || []) out.push({ ...P, k: 'net ' + N.id, fin: P.n.some((i) => N.nodes[i].kind === 'open') });
    return out;
  };
  // Other layouts for an opening whose T-join layout fails. Each member's spur runs a chosen length down its stair axis to
  // its first node V. Trunk layouts: one member's V, optionally a short kick ahead or to a side, then round the obstacles
  // to the point 4 m in front of the opening; every other member goes straight from its V to the nearest good point of
  // the trunk. Hub layouts (pairs): both spurs meet at one junction (one member's V, between the two Vs, or where the
  // axes cross), the trunk leaves it square to the spurs. Candidates are checked in order of length; the first valid wins.
  const tryAlt = (oid, L0) => {
    const o = L0[0].rt.o, hw = Math.max(NHW, ...L0.map((x) => x.rt.wc / 2)), R = hw * 1.3, A = [o.x + o.nx * 4, o.z + o.nz * 4], O = [o.x, o.z];
    const others = othersOf(L0), stairs = ENTRANCES.filter((x) => x.st === L0[0].e.st && x.t !== 'none' && x.t !== 'bldg');
    const ext = { others, stairs };
    const OB = new Map(), obst = (m) => OB.get(m) || OB.set(m, [...boxesOf(o.station, m), ...stairs.map((x) => stairBoxOf(x, m)).filter(Boolean)]).get(m);
    const RC = new Map();
    const routeTo = (P, T = A) => {        // P -> T round the vestibules and stairs, widest clearance first
      const key = P[0].toFixed(2) + ',' + P[1].toFixed(2) + ':' + T[0].toFixed(2) + ',' + T[1].toFixed(2); if (RC.has(key)) return RC.get(key);
      let r = null;
      for (const m of [hw + 0.4, hw, hw * 0.5, 0.2]) { const B = obst(m).filter((b) => !inBoxP(b, P) && !inBoxP(b, T)); r = visRoute(B, P, T); if (r) break; }
      RC.set(key, r); return r;
    };
    const foot = L0.map(({ e, rt }) => { const need = 0.9 + risersNeeded(e, o.y) * GOING + 0.3;      // spur room for its flights
      return { e, S: rt.pts[0], d0: rt.d0, leads: [...new Set([R + 0.6, 2.4, 5, 7.5, need + hw, need + 1.25 * hw + 0.5].map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b) }; });
    const V = (f, l) => [f.S[0] + f.d0[0] * l, f.S[1] + f.d0[1] * l];
    const dedup = (pts) => { const out = []; for (const p of pts) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.5) out.push(p); return out; };
    // skeleton -> finished network: points (the opening last), edges [a, b] toward the opening, members [foot index, node]
    const mk = (pts, edges, mem) => finish({ id: 'o' + oid, st: L0[0].e.st, kind: 'auto', o, hw, nodes: pts.map((p, i) => ({ p: [p[0], p[1]], kind: i === pts.length - 1 ? 'open' : 'j', y: i === pts.length - 1 ? o.y : null, o: i === pts.length - 1 ? o : null })), edges: edges.map(([a, b]) => ({ a, b })), members: mem.map(([fi, n]) => member(foot[fi].e, n)), anchor: [o.x, o.z], plaza: null }, ext);
    const lenOf = (pts, edges) => edges.reduce((s, [a, b]) => s + Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]), 0);
    // candidates are built lazily, in order of a straight-line estimate of their length (routing every one costs time)
    const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]), sk = [];
    for (let k = 0; k < foot.length; k++) for (const l of foot[k].leads) {         // trunk: none, or a kick ahead / to a side first
      const f = foot[k], Vk = V(f, l), u = [-f.d0[1], f.d0[0]];
      for (const dd of [null, f.d0, u, [-u[0], -u[1]]]) for (const kk of dd ? [4, 7] : [0]) {
        const K = dd ? [Vk[0] + dd[0] * kk, Vk[1] + dd[1] * kk] : Vk;
        sk.push({ kind: 'trunk', k, est: kk + dist(K, A) + 4, make: () => { const tr = routeTo(K); if (!tr) return null; const pts = [...dedup([Vk, ...tr]), O], edges = pts.slice(1).map((p, i) => [i, i + 1]); return { pts, edges, mem: [[k, 0]], cost: lenOf(pts, edges) }; } });
      }
    }
    const hubs = [];
    if (foot.length === 2) {
      const [fa, fb] = foot, cr = fa.d0[0] * fb.d0[1] - fa.d0[1] * fb.d0[0];
      for (const la of fa.leads) for (const lb of fb.leads) { const Va = V(fa, la), Vb = V(fb, lb); hubs.push({ J: Va, Vs: [null, Vb] }, { J: Vb, Vs: [Va, null] }, { J: [(Va[0] + Vb[0]) / 2, (Va[1] + Vb[1]) / 2], Vs: [Va, Vb] }); }
      if (Math.abs(cr) > 0.2) {             // the axes cross ahead of both feet: one junction on both
        const dx = fb.S[0] - fa.S[0], dz = fb.S[1] - fa.S[1], ta = (dx * fb.d0[1] - dz * fb.d0[0]) / cr, tb = (dx * fa.d0[1] - dz * fa.d0[0]) / cr;
        if (ta > 2 && tb > 2 && ta < 30 && tb < 30) hubs.unshift({ J: V(fa, ta), Vs: [null, null] });
      }
      for (const h of hubs) h.est = h.Vs.reduce((t, v) => t + (v ? dist(v, h.J) : 0), 0) + dist(h.J, A) + 4;
    }
    // a hub's layouts (one per kick of the trunk out of the junction), shortest first
    const hubMake = ({ J, Vs }) => {
      const links = Vs.map((v) => (v ? routeTo(v, J) : null)); if (Vs.some((v, i) => v && !links[i])) return [];
      const arms = Vs.map((v, i) => (v ? norm([links[i][links[i].length - 2][0] - J[0], links[i][links[i].length - 2][1] - J[1]]) : [-foot[i].d0[0], -foot[i].d0[1]]));
      if (arms.some((d) => !Number.isFinite(d[0]))) return [];
      const th = arms.map((d) => Math.atan2(d[1], d[0])).sort((a, b) => a - b), gaps = th.map((a, i) => [(((i + 1 < th.length ? th[i + 1] : th[0] + TAU) - a) + TAU) % TAU || TAU, a]);
      const kicks = [null, ...gaps.sort((x, y) => y[0] - x[0]).slice(0, 2).filter((x) => x[0] > 1.2).map(([g, a0]) => [Math.cos(a0 + g / 2), Math.sin(a0 + g / 2)])], out = [];
      for (const dd of kicks) for (const k of dd ? [hw * 1.25 + 2.5, 7, 10] : [0]) {
        const K = dd ? [J[0] + dd[0] * k, J[1] + dd[1] * k] : J, tr = routeTo(K); if (!tr) continue;
        const pts = dedup([J, ...tr]), edges = [], mem = [];
        pts.push(O); for (let i = 0; i < pts.length - 1; i++) edges.push([i, i + 1]);
        let jx = 0;                                                     // index of J
        Vs.forEach((v, i) => {
          if (!v) { mem.push([i, -1]); return; }
          const ch = dedup(links[i].slice(0, -1)); if (ch.length > 1 && Math.hypot(ch[ch.length - 1][0] - J[0], ch[ch.length - 1][1] - J[1]) < 0.5) ch.pop();
          const c = ch.length;                                          // the routed link V .. (corners) .. J, prepended
          pts.unshift(...ch); edges.forEach((ed) => { ed[0] += c; ed[1] += c; }); mem.forEach((m) => { if (m[1] >= 0) m[1] += c; }); jx += c;
          for (let q = 0; q < c; q++) edges.push([q, q + 1 < c ? q + 1 : jx]);
          mem.push([i, 0]);
        });
        for (const m of mem) if (m[1] < 0) m[1] = jx;
        out.push({ pts, edges, mem, cost: lenOf(pts, edges) });
      }
      return out.sort((x, y) => x.cost - y.cost);
    };
    hubs.sort((x, y) => x.est - y.est); sk.sort((x, y) => x.est - y.est);
    let best = null, tries = 0;
    for (const h of hubs) { if (best || tries > 2000) break; for (const c of hubMake(h)) { tries++; const n = mk(c.pts, c.edges, c.mem); if (!n.bad.length) { best = { n, cost: c.cost }; break; } } }
    // trunk: join the other members one by one, each by the shortest straight link from its V that keeps the net valid;
    // links that would make a sharp junction (at V or on the trunk) are skipped before the full check
    const tOf = (gap) => (gap >= Math.PI ? 0.3 : hw / Math.tan(gap / 2) + 0.05), ang = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    tries = 0;
    for (const s0 of sk) {
      if ((best && s0.est > best.cost) || tries > 300) break;
      const s = s0.make(); if (!s) continue; s.k = s0.k;
      let { pts, edges, mem } = s, ok = true, add = 0;
      for (let q = 0; q < foot.length && ok; q++) {
        if (q === s.k) continue;
        const f = foot[q], C = [];
        for (const l of f.leads) { const Vq = V(f, l);
          for (let ei = 0; ei < edges.length; ei++) {
            const [ia, ib] = edges[ei], a = pts[ia], b = pts[ib], Le = Math.hypot(b[0] - a[0], b[1] - a[1]), de = [(b[0] - a[0]) / Le, (b[1] - a[1]) / Le];
            if (ib === pts.length - 1) continue;                                // the last leg into the opening stays straight
            for (let t = 0; t <= Le + 1e-6; t += 1.0) {
              const J = [a[0] + de[0] * t, a[1] + de[1] * t], dj = Math.hypot(J[0] - Vq[0], J[1] - Vq[1]); if (dj < 2 * hw) continue;
              const lk = [(J[0] - Vq[0]) / dj, (J[1] - Vq[1]) / dj], tV = tOf(ang(lk, [-f.d0[0], -f.d0[1]]));
              if (tV > l - 0.3) continue;                                       // no room for the spur
              const tJ = Math.max(t > 0.01 ? tOf(ang([-lk[0], -lk[1]], [-de[0], -de[1]])) : 0, t < Le - 0.01 ? tOf(ang([-lk[0], -lk[1]], de)) : 0);
              if (tJ > 2.5 * hw || dj < tV + tJ + 0.2) continue;
              C.push({ dj, Vq, ei, t, Le });
            }
          } }
        C.sort((x, y) => x.dj - y.dj);
        let found = null;
        for (const c of C.slice(0, 15)) {
          const oi = pts.length - 1, [ia, ib] = edges[c.ei], P2 = pts.slice(0, -1), E2 = edges.map((x) => x.map((v) => (v === oi ? -1 : v))), M2 = mem.map((x) => [...x]); let jx;
          const J = [pts[ia][0] + (pts[ib][0] - pts[ia][0]) * c.t / c.Le, pts[ia][1] + (pts[ib][1] - pts[ia][1]) * c.t / c.Le];
          if (c.t < 0.01) jx = ia; else if (c.t > c.Le - 0.01) jx = ib; else { jx = P2.length; P2.push(J); E2[c.ei] = [ia, jx]; E2.push([jx, ib]); }
          const vx = P2.length; P2.push(c.Vq); E2.push([vx, jx]); M2.push([q, vx]);
          const ni = P2.length; P2.push(pts[oi]); for (const x of E2) { if (x[0] === -1) x[0] = ni; if (x[1] === -1) x[1] = ni; }
          const n = mk(P2, E2, M2); tries++;
          if (!n.bad.length) { found = { pts: P2, edges: E2, mem: M2 }; add += c.dj; break; }
        }
        if (found) ({ pts, edges, mem } = found); else ok = false;
      }
      if (ok && (!best || s.cost + add < best.cost)) { best = { n: mk(pts, edges, mem), cost: s.cost + add }; }
    }
    return best ? best.n : null;
  };
  for (const [oid, L0] of groups) {
    if (L0.length < 2) continue;
    L0.sort((a, b) => plen(b.rt.pts) - plen(a.rt.pts) || a.e.id - b.e.id);
    // the longest route as the trunk first; then the others; nearer and farther joins
    let net = null, first = null;
    for (let k = 0; k < L0.length && !(net && !net.bad.length); k++) for (const f of [4, 6, 3, 8]) {
      const L = [L0[k], ...L0.filter((x, i) => i !== k)], n = build(oid, L, f * NHW + 1.0);
      if (n && !first) first = n; if (n && !n.bad.length) { net = n; break; }
    }
    if (!net || net.bad.length) { const n2 = tryAlt(oid, L0); if (n2) net = n2; }
    if (!net || net.bad.length) { if (first) NET_BAD.push(first); continue; }        // reported by the test (tools/tests/metroentry_test.mjs)
    const { nodes, edges, members, o } = net;
    // paths to the opening (tree: every edge points toward the opening); a node on two members' paths is shared
    const par = new Map(edges.map((ed) => [ed.a, ed])), use = nodes.map(() => new Set());
    for (const m of members) { m.path = []; for (let k = m.node, g = 0; k !== undefined && g < 200; g++) { m.path.push(k); use[k].add(m.id); const ed = par.get(k); k = ed ? ed.b : undefined; } }
    nodes.forEach((nd, i) => { nd.owner = use[i].size >= 2 || nd.kind === 'open' ? 'net' : [...use[i]][0]; if (nd.owner === 'net') nd.y = o.y; });
    edges.forEach((ed) => { ed.owner = nodes[ed.a].owner; });
    NETS.push(net); for (const m of members) NET_OF.set(m.id, { net, m });
  }
  for (const net of NETS) if (net.kind === 'data') for (const m of net.members) { m.path = [m.node]; }
  return NETS;
}
export function netOf(id) { mentryNets(); return NET_OF.get(+id) || null; }
// One member's own part for its terrain height y0: stair depth, spur from the stair foot, private legs with their flights.
export function memberPlan(e, y0) {
  const N = netOf(e.id); if (!N) return null;
  const { net, m } = N, hw = net.hw, name0 = partName(e), spec = VARIANTS[name0];
  const priv = m.path.filter((k) => net.nodes[k].owner === m.id), X = m.path.find((k) => net.nodes[k].owner !== m.id), yX = net.nodes[X].y;
  const chain = [...priv, X], V = net.nodes[m.node];
  const plan = (depth, risers = null) => {
    const P = stairPlan(depth, risers ? { ...spec, risers } : spec), S = [m.head[0] + m.d0[0] * -P.zFoot + -m.d0[1] * m.lat, m.head[1] + m.d0[1] * -P.zFoot + m.d0[0] * m.lat];    // on the spur's axis
    const legs = [{ a: S, b: V.p, s0: 0, s1: Math.hypot(V.p[0] - S[0], V.p[1] - S[1]) - V.t, spur: true }];
    for (let i = 0; i < chain.length - 1; i++) { const A = net.nodes[chain[i]], B = net.nodes[chain[i + 1]], L = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]); legs.push({ a: A.p, b: B.p, s0: A.t, s1: L - B.t }); }
    const room = (l) => l.s1 - l.s0 - (l.spur ? 0.9 : 1.2), cap = legs.reduce((k, l) => k + Math.max(0, Math.floor(room(l) / GOING)), 0);
    return { P, S, legs, cap, depth };
  };
  let depth = spec.depth || 4.2;
  if (net.kind === 'data') depth = Math.min(7.5, Math.max(2.6, y0 - yX));                 // mapped networks: the stair takes the whole drop
  let pl = plan(depth), risers = null;
  if (net.kind !== 'data' && Math.ceil(Math.abs(y0 - depth - yX) / 0.16 - 1e-6) > pl.cap) {     // first the same stair, steeper or flatter
    const { lo, hi, n } = stairRange(spec), d2 = Math.min(hi, Math.max(lo, y0 - yX));
    if (Math.abs(d2 - depth) > 1e-3) { risers = n; depth = d2; pl = plan(depth, risers); }
  }
  for (let it = 0; it < 3 && net.kind !== 'data' && !risers; it++) { const need = Math.ceil(Math.abs(y0 - depth - yX) / 0.16 - 1e-6); if (need <= pl.cap || y0 - depth - yX < 0) break; depth += (need - pl.cap) * 0.155 + 0.01; pl = plan(depth); }
  // flights: the longest private legs first; level of every private node along the chain
  let dy = yX - (y0 - depth); if (Math.abs(dy) < 0.06) dy = 0;
  const n0 = Math.ceil(Math.abs(dy) / 0.16 - 1e-6), r = n0 ? dy / n0 : 0; let left = n0;
  const order = pl.legs.map((l, i) => i).sort((i, j) => (pl.legs[j].s1 - pl.legs[j].s0) - (pl.legs[i].s1 - pl.legs[i].s0));
  for (const l of pl.legs) l.flights = [];
  for (const i of order) { if (!left) break; const l = pl.legs[i], k = Math.min(left, Math.max(0, Math.floor((l.s1 - l.s0 - (l.spur ? 0.9 : 1.2)) / GOING))); if (k > 0) { l.flights.push({ s: Math.max(l.s0 + (l.spur ? 0.3 : 0.6), (l.s0 + l.s1) / 2 - k * GOING / 2), k, r }); left -= k; } }
  if (left) pl.legs[0].flights.push({ s: 0.3, k: left, r, forced: true });
  let y = y0 - depth; const nodeY = new Map(); pl.legs.forEach((l, i) => { l.y0 = y; for (const f of l.flights) y += f.k * f.r; l.y1 = y; if (i < chain.length) nodeY.set(chain[i], y); });
  let name = name0; if (Math.abs(depth - (spec.depth || 4.2)) > 1e-6) { name = name0 + '_n' + Math.round(depth * 100) + (risers ? 'r' + risers : ''); if (!VARIANTS[name]) register(name, risers ? { ...spec, depth, risers } : { ...spec, depth }); }
  return { name, depth, net, m, S: pl.S, P: pl.P, legs: pl.legs, chain, nodeY, forced: !!left, yX };
}
// The route summary the tests walk: polyline from the stair foot along the member's path to the opening (mapped networks:
// through the plaza, if any, when that is the way).
function memberRoute(mp) {
  const { net, m } = mp, pts = [mp.S], o = net.o;
  if (net.kind === 'auto') { for (const k of m.path) pts.push(net.nodes[k].p); }
  else {                                         // shortest path over edges (and across the plaza between its gates) to the opening
    const n = net.nodes.length, adj = net.nodes.map(() => []), add = (a, b) => { const L = Math.hypot(net.nodes[b].p[0] - net.nodes[a].p[0], net.nodes[b].p[1] - net.nodes[a].p[1]); adj[a].push([b, L]); adj[b].push([a, L]); };
    for (const ed of net.edges) add(ed.a, ed.b);
    let pc = -1; if (net.plaza) { pc = n; adj.push([]); net.nodes.push({ p: net.plaza.c, kind: 'plaza', virt: true }); for (const g of net.plaza.gates) { const L = net.plaza.r; adj[g].push([pc, L]); adj[pc].push([g, L]); } }
    const dist = new Array(adj.length).fill(Infinity), prev = new Array(adj.length).fill(-1), seen = new Set(); dist[m.node] = 0;
    for (;;) { let u = -1; for (let i = 0; i < adj.length; i++) if (!seen.has(i) && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i; if (u < 0) break; seen.add(u); for (const [v, L] of adj[u]) if (dist[u] + L < dist[v]) { dist[v] = dist[u] + L; prev[v] = u; } }
    const dest = net.nodes.findIndex((nd) => nd.kind === 'open' && nd.o === o), path = []; for (let k = dest; k >= 0; k = prev[k]) path.unshift(k);
    for (const k of path) pts.push(net.nodes[k].p);
    if (pc >= 0) net.nodes.pop();
  }
  return { o, wc: 2 * net.hw, S: mp.S, d0: m.d0, pts, inside: false, conflict: false, tight: !!mp.forced, net: net.id };      // tight: a flight forced right at the stair foot
}
// Own part of a member (spur, private legs and plates) as an accumulator, world metres.
function memberAcc(mp, W) {
  const { net, m } = mp, hw = net.hw, acc = newAcc();
  mp.legs.forEach((l, i) => {
    const { d, u } = accEdge(acc, l.a, l.b, l.s0, l.s1, l.y0, l.flights, hw);
    if (l.spur) {             // closing walls from the stair's pit walls to the corridor walls, and the drain across the foot
      const lat = -m.lat, w0 = W / 2;                    // the stair's centre line in the spur's frame
      for (const [x0, x1] of [[-hw, lat - w0], [lat + w0, hw]]) if (x1 - x0 > 0.01) { const a = [l.a[0] + u[0] * x0, l.a[1] + u[1] * x0], b = [l.a[0] + u[0] * x1, l.a[1] + u[1] * x1]; acc.segs.push(a[0], a[1], b[0], b[1], l.y0 - 0.3, l.y0 + CLEAR); acc.items.push({ kind: 'cap', a, b, y: l.y0 }); }
      acc.items.push({ kind: 'drain', S: l.a, d, y: l.y0, w: w0 });
    }
    if (i > 0 && i < mp.legs.length) { const k = mp.chain[i - 1], nd = net.nodes[k]; if (nd.owner === m.id && nd.pl) accPlate(acc, nd.p, mp.nodeY.get(k), nd.pl, hw); }
  });
  // plate of the member's first node when it is private (the spur arrives there)
  const nd0 = net.nodes[m.node]; if (nd0.owner === m.id && nd0.pl && !acc.items.some((it) => it.kind === 'plate' && it.v === nd0.p)) accPlate(acc, nd0.p, mp.legs[0].y1, nd0.pl, hw);
  return acc;
}
// The shared part of a network (edges and plates owned by the network), world metres.
function netAcc(net) {
  if (net.acc) return net.acc;
  const acc = newAcc(), hw = net.hw;
  for (const ed of net.edges) {
    if (ed.owner !== 'net') continue;
    const A = net.nodes[ed.a], B = net.nodes[ed.b], s1 = ed.L - B.t;
    const { u } = accEdge(acc, A.p, B.p, A.t, s1, A.y, flightsFor(A.t, s1, B.y - A.y), hw);
    const ow = B.o ? (B.o.w || 4.5) / 2 : hw;
    if (B.kind === 'open' && hw > ow + 0.01) for (const sg of [1, -1]) {        // a corridor wider than the vestibule opening: walls beside it
      const a = [B.p[0] + u[0] * ow * sg, B.p[1] + u[1] * ow * sg], b = [B.p[0] + u[0] * hw * sg, B.p[1] + u[1] * hw * sg];
      acc.segs.push(a[0], a[1], b[0], b[1], B.y - 0.3, B.y + CLEAR); acc.items.push({ kind: 'cap', a, b, y: B.y }); }
  }
  net.nodes.forEach((nd) => { if (nd.owner === 'net' && nd.pl) accPlate(acc, nd.p, nd.y, nd.pl, hw); });
  return (net.acc = acc);
}

// ---------------------------------------------------------------------------------------------------------- the sunken plaza
// Olmazor (mapped network with `plaza`): an open-air round court sunk into the ground beside the bus station, reached only
// through the underpasses: a vertical rendered wall (cream, ~3.5-4.5 m over the floor, following the ground) with a
// rounded concrete coping just above the grass, a floor of grey / beige / red stone in a radial pattern and a raised
// octagonal dais of three steps in the middle. Rectangular openings where the tunnels come in (the corridor walls run
// through the wall as the jambs). Research: design/research/metro/field/olmazor_portal/ (pano_user_227, sat_z19).
export const PLAZA = { wall: 0.35, cope: 0.28, dais: [5.4, 5.0, 4.6], step: 0.15, N: 96 };
export const PLAZA_COL = { wall: hex(0xe4d9b4), wallOut: hex(0xd8cca8), cope: hex(0xdcd6c6), grey: hex(0xa29e97), red: hex(0xa3644f), beige: hex(0xd5c9b0), dark: hex(0x7c776f), white: hex(0xe8e2d4), band: hex(0x8f8b85) };
// ground(xw, zw): terrain height at world metres. Returns { yP, c, Ri, Ro, top(th), gates, segs, floors, holes, lights, foot(ox, oz), draw }.
export function plazaGeom(net, ground) {
  const c = net.plaza.c, Ri = net.plaza.r, Ro = Ri + PLAZA.wall, hw = net.hw, N = PLAZA.N, gn = net.plaza.gates.map((i) => net.nodes[i]);
  const yP = gn.length ? gn[0].y : net.o.y;
  const gates = gn.map((nd) => Math.atan2(nd.p[1] - c[1], nd.p[0] - c[0]));
  const samp = []; for (let k = 0; k <= N; k++) { const th = k * TAU / N; samp.push(Math.max(ground(c[0] + Math.cos(th) * (Ro + 0.6), c[1] + Math.sin(th) * (Ro + 0.6)) - yP + 0.2, CLEAR + 0.7)); }
  const top = (th) => { const f = (((th % TAU) + TAU) % TAU) / TAU * N, i = Math.floor(f), a = f - i; return samp[i] * (1 - a) + samp[Math.min(N, i + 1)] * a; };
  const angles = (r) => { const al = Math.asin(Math.min(1, hw / r)), A = []; for (let k = 0; k <= N; k++) A.push(k * TAU / N); for (const g of gates) for (const s of [-1, 1]) A.push((((g + s * al) % TAU) + TAU) % TAU); A.sort((a, b) => a - b);
    const out = []; for (let i = 0; i < A.length - 1; i++) { if (A[i + 1] - A[i] < 1e-5) continue; const m = (A[i] + A[i + 1]) / 2, inG = gates.some((g) => { let d = Math.abs(m - g) % TAU; if (d > Math.PI) d = TAU - d; return d < al; }); out.push([A[i], A[i + 1], inG]); } return out; };
  // physics: the wall (a little inside its thickness), the floor disc (inscribed rectangles), the dais tiers
  const segs = [], floors = [], lights = [], rs = Ri + 0.12;
  for (const [a, b, inG] of angles(rs)) if (!inG) segs.push(c[0] + Math.cos(a) * rs, c[1] + Math.sin(a) * rs, c[0] + Math.cos(b) * rs, c[1] + Math.sin(b) * rs, yP - 0.3, yP + Math.max(top(a), top(b)) + PLAZA.cope);
  const rf = Ri / Math.sqrt(1 + Math.sin(Math.PI / 24) ** 2);
  for (let k = 0; k < 12; k++) { const th = k * Math.PI / 12; floors.push(c[0], c[1], Math.cos(th), Math.sin(th), rf, rf * Math.sin(Math.PI / 24), yP); }
  PLAZA.dais.forEach((ap, i) => { for (let k = 0; k < 4; k++) { const th = k * Math.PI / 4 + Math.PI / 8; floors.push(c[0], c[1], Math.cos(th), Math.sin(th), ap, ap * Math.tan(Math.PI / 8), yP + PLAZA.step * (i + 1)); } });
  // terrain holes: 8 rectangles whose union covers the floor disc and stays inside the wall's outer face
  const holes = []; for (let k = 0; k < 8; k++) { const th = k * Math.PI / 8; holes.push(c[0], c[1], Math.cos(th), Math.sin(th), Ri, Ri * Math.sin(Math.PI / 16)); }
  for (const g of gates) lights.push(c[0] + Math.cos(g) * (Ri - 0.4), yP + CLEAR + 0.3, c[1] + Math.sin(g) * (Ri - 0.4));
  lights.push(c[0], yP + 6, c[1]);
  const foot = (ox, oz) => { const R2 = Ro + 1.0, x0 = c[0] - R2 - ox, z0 = c[1] - R2 - oz, n = Math.ceil(2 * R2 / 1.5), f = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.hypot(x0 + (i + 0.5) * 1.5 + ox - c[0], z0 + (j + 0.5) * 1.5 + oz - c[1]) < R2) f[i + j * n] = 1;
    return { m: [1, 0, 0, x0, 0, 1, 0, 0, 0, 0, 1, z0], nx: n, nz: n, f }; };
  const draw = (g, lod) => {             // local frame: origin at the centre on the floor
    const R = RNG(seedOf('plaza' + net.id)), P = (r, th, y) => [Math.cos(th) * r, y, Math.sin(th) * r], C = PLAZA_COL;
    // inner face (toward the centre) and outer face; in a gate span only the lintel above the opening
    for (const [a, b, inG] of angles(Ri)) { const y0 = inG ? CLEAR - 0.01 : 0; g.quad('plaster', P(Ri, a, y0), P(Ri, b, y0), P(Ri, b, top(b)), P(Ri, a, top(a)), { color: lod ? C.wall : jit(R, C.wall, 0.025), uv: [[a * Ri, y0], [b * Ri, y0], [b * Ri, top(b)], [a * Ri, top(a)]] }); }
    if (lod < 2) for (const [a, b, inG] of angles(Ro)) { const y0 = inG ? CLEAR - 0.01 : -0.4; g.quad('plaster', P(Ro, b, y0), P(Ro, a, y0), P(Ro, a, top(a)), P(Ro, b, top(b)), { color: C.wallOut, uv: [[b * Ro, y0], [a * Ro, y0], [a * Ro, top(a)], [b * Ro, top(b)]] }); }
    for (const gth of gates) {                                         // soffit of the lintel over each opening
      const ai = Math.asin(hw / Ri), ao = Math.asin(hw / Ro), k = 4;
      for (let q = 0; q < k; q++) { const t0 = q / k, t1 = (q + 1) / k, A = (al, t) => gth - al + 2 * al * t;
        g.quad('concrete', P(Ri, A(ai, t0), CLEAR - 0.01), P(Ro, A(ao, t0), CLEAR - 0.01), P(Ro, A(ao, t1), CLEAR - 0.01), P(Ri, A(ai, t1), CLEAR - 0.01), { color: C.cope }); }
      if (!lod) { const v = P(Ri - 0.04, gth, CLEAR + 0.3); g.push(M.mul(M.translate(v[0], v[1], v[2]), M.rotY(-gth - Math.PI / 2))); g.box('lamp_room_lit', -0.4, -0.06, -0.08, 0.4, 0.06, 0.0, { color: [1, 0.97, 0.9] }); g.pop(); }
    }
    // rounded coping on the wall top (follows the top line)
    const prof = lod === 2 ? [[-0.06, 0], [PLAZA.wall + 0.06, 0]] : lod ? [[-0.06, -0.06], [-0.04, 0.16], [PLAZA.wall / 2, PLAZA.cope], [PLAZA.wall + 0.04, 0.16], [PLAZA.wall + 0.06, -0.06]]
      : [[-0.07, -0.08], [-0.07, 0.1], [-0.02, 0.2], [0.06, 0.26], [PLAZA.wall / 2, PLAZA.cope], [PLAZA.wall - 0.06, 0.26], [PLAZA.wall + 0.02, 0.2], [PLAZA.wall + 0.07, 0.1], [PLAZA.wall + 0.07, -0.08]];
    const nc = lod === 2 ? 32 : lod ? 48 : N;
    for (let k = 0; k < nc; k++) { const a = k * TAU / nc, b = (k + 1) * TAU / nc;
      for (let i = 0; i < prof.length - 1; i++) { const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
        g.quad('concrete', P(Ri + r0, a, top(a) + y0), P(Ri + r0, b, top(b) + y0), P(Ri + r1, b, top(b) + y1), P(Ri + r1, a, top(a) + y1), { color: C.cope, uv: [[a * Ri, i * 0.1], [b * Ri, i * 0.1], [b * Ri, (i + 1) * 0.1], [a * Ri, (i + 1) * 0.1]] }); } }
    // floor: stone mosaic in rings and sectors (lod 0), plain at distance; under the dais nothing
    const rings = lod ? [PLAZA.dais[0] - 0.4, Ri] : [PLAZA.dais[0] - 0.4, 6.4, 7.4, 8.4, 9.4, 10.4, 11.4, 12.4, 13.3, 14.2, 15.0, Ri - 0.9, Ri - 0.45, Ri], ns = lod ? 32 : 96;
    for (let j = 0; j < rings.length - 1; j++) for (let k = 0; k < ns; k++) {
      const a = k * TAU / ns, b = (k + 1) * TAU / ns, r0 = rings[j], r1 = rings[j + 1];
      let col = C.grey;
      if (!lod) {
        const band = r0 >= Ri - 0.95, ray = k % 6 === 0 || k % 6 === 5, u = R();
        col = band ? (r0 >= Ri - 0.5 ? C.band : C.dark) : j === 0 ? C.dark : ray && r1 <= 12.4 ? C.beige : u < 0.5 ? C.grey : u < 0.78 ? C.beige : C.red;
        col = jit(R, col, 0.07);
      }
      const v = [P(r0, a, 0), P(r1, a, 0), P(r1, b, 0), P(r0, b, 0)];
      g.quad('marble', v[0], v[3], v[2], v[1], { color: col, uv: [[v[0][0], v[0][2]], [v[3][0], v[3][2]], [v[2][0], v[2][2]], [v[1][0], v[1][2]]] });
    }
    // the dais: three octagonal tiers, the top with a radial star
    PLAZA.dais.forEach((ap, i) => {
      const cr = ap / Math.cos(Math.PI / 8), y1 = PLAZA.step * (i + 1), y0 = y1 - PLAZA.step - (i ? 0 : 0.02), O = (q) => { const th = q * Math.PI / 4 + Math.PI / 8; return [Math.cos(th) * cr, Math.sin(th) * cr]; };
      for (let q = 0; q < 8; q++) { const a = O(q), b = O(q + 1);
        g.quad('marble', [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], y0, b[1]], { color: C.grey, uv: [[0, y0], [0, y1], [cr * 0.77, y1], [cr * 0.77, y0]] });
        const last = i === PLAZA.dais.length - 1, inner = last ? 0 : PLAZA.dais[i + 1] / Math.cos(Math.PI / 8) - 0.05;
        if (!last) { const ia = [a[0] * inner / cr, a[1] * inner / cr], ib = [b[0] * inner / cr, b[1] * inner / cr]; g.quad('marble', [a[0], y1, a[1]], [ia[0], y1, ia[1]], [ib[0], y1, ib[1]], [b[0], y1, b[1]], { color: jit(R, C.grey, 0.04), uv: [[a[0], a[1]], [ia[0], ia[1]], [ib[0], ib[1]], [b[0], b[1]]] }); }
        else {                                                         // top: 16 star rays (red / beige) round a pale centre
          const S2 = lod ? 1 : 2;
          for (let h = 0; h < S2; h++) { const ta = q * Math.PI / 4 + Math.PI / 8 + h * Math.PI / 4 / S2, tb = ta + Math.PI / 4 / S2, ra = cr, pa = [Math.cos(ta) * ra, Math.sin(ta) * ra], pb = [Math.cos(tb) * ra, Math.sin(tb) * ra];
            const cc = lod ? C.beige : ((q * S2 + h) % 2 ? C.red : C.beige), rm = 1.2, ma = [Math.cos(ta) * rm, Math.sin(ta) * rm], mb = [Math.cos(tb) * rm, Math.sin(tb) * rm];
            g.quad('marble', [ma[0], y1, ma[1]], [pa[0], y1, pa[1]], [pb[0], y1, pb[1]], [mb[0], y1, mb[1]], { color: cc, uv: [[ma[0], ma[1]], [pa[0], pa[1]], [pb[0], pb[1]], [mb[0], mb[1]]] });
            g.tri('marble', [0, y1, 0], [mb[0], y1, mb[1]], [ma[0], y1, ma[1]], { color: C.white, uv: [[0, 0], [mb[0], mb[1]], [ma[0], ma[1]]] }); }
        }
      }
    });
  };
  return { yP, c, Ri, Ro, top, gates, segs, floors, holes, lights, foot, draw };
}

// Grille closing an opening no entrance continues (INTERFACE rule 4): steel bars in a frame, 0.15 m outside the plane.
def('mentry_seal', { kind: 'merge', lods: 2, player: false, size: [4.5, CLEAR, 0.1] }, (g, lod) => {
  g.box('metal_paint', -2.3, 0, -0.05, 2.3, 0.08, 0.05, { color: COL.arch_grey }); g.box('metal_paint', -2.3, CLEAR - 0.08, -0.05, 2.3, CLEAR, 0.05, { color: COL.arch_grey });
  g.box('concrete', -2.3, 0, 0.05, 2.3, CLEAR, 0.25, { color: COL.ceiling });                                   // blank wall behind the grille
  if (!lod) for (let x = -2.2; x <= 2.2; x += 0.15) g.box('metal_paint', x - 0.012, 0.08, -0.012, x + 0.012, CLEAR - 0.08, 0.012, { color: COL.arch_grey });
});

// world-metre accumulator -> tile-local records of out (segs with ids, floors, ramps, lights)
function pushAcc(out, acc, ox, oz, idp) {
  const S = acc.segs; for (let i = 0; i < S.length; i += 6) { out.phys.segs.push(S[i] - ox, S[i + 1] - oz, S[i + 2] - ox, S[i + 3] - oz, S[i + 4], S[i + 5], 0); out.phys.segIds.push(idp + i / 6); }
  for (let i = 0; i < acc.floors.length; i += 7) out.phys.floors.push(acc.floors[i] - ox, acc.floors[i + 1] - oz, ...acc.floors.slice(i + 2, i + 7));
  for (let i = 0; i < acc.ramps.length; i += 9) out.phys.ramps.push(acc.ramps[i] - ox, acc.ramps[i + 1] - oz, ...acc.ramps.slice(i + 2, i + 9));
  for (let i = 0; i < acc.lights.length; i += 3) out.lights.push(acc.lights[i] - ox, acc.lights[i + 1], acc.lights[i + 2] - oz, -1, 0);
}
// Everything the world needs for the entrances whose stair head lies in tile (tx, tz), and seals for openings in it:
//   draws: [{ name, m, under? }] parts with tile-local 3x4 matrices (under: the underground corridor; draw it at detail 0 only)
//   holes: terrain holes [cx, cz, ux, uz, hx, hz] in WORLD metres (the format of tilebuild's basement holes), one per stair
//   phys: { segs, segIds, floors, ramps } in tile-local metres (tilebuild's phys formats; segs kind 0)
//   buildings: phys.buildings records (kind TRANSPORT) over stair and corridor, so floorAt accepts the floors below the terrain
//   lights: [x, y, z, -1, 0] tile-local (district to be filled by the caller); ids, routes (diagnostics), seals (opening ids)
//   nets: underpass networks drawn here; plazas; foot: footprints (tilebuild's foot format) where trees must not stand
// opts.only: one entrance id (tests); opts.net with it: that network's shared part as well.
// ground(x, z): terrain height at tile-local metres (heightAt(bin.h, x, z)). opts.only: one entrance id (tests).
export function mentryTile(tx, tz, ground, opts = {}) {
  const TILE = 256, ox = tx * TILE, oz = tz * TILE, out = { draws: [], holes: [], phys: { segs: [], segIds: [], floors: [], ramps: [] }, buildings: [], lights: [], ids: [], routes: [], seals: [], nets: [], plazas: [], foot: [] };
  for (const e of ENTRANCES) {
    if (e.t === 'none') continue;
    const p = mentryPlace(e); if (Math.floor(p.x / TILE) !== tx || Math.floor(p.z / TILE) !== tz) continue;
    if (opts.only && opts.only !== e.id) continue;
    const y0 = ground(p.x - ox, p.z - oz), { name, depth, rt, mp } = entranceDepth(e, y0);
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
    else if (mp) {                                   // member of an underpass network: its spur and private legs
      const acc = memberAcc(mp, W), rn = 'mentry_np_' + e.id + '_' + Math.round(depth * 100) + '_' + Math.round((y0 - depth) * 100);
      if (!PARTS_REF[rn]) def(rn, { kind: 'merge', lods: 2, player: false, size: [1, CLEAR, 1], run: true }, (g, lod) => drawAcc(g, lod, acc, mp.net.hw, seedOf('run' + e.id), [p.x, p.z]));
      out.draws.push({ name: rn, m: [1, 0, 0, p.x - ox, 0, 1, 0, 0, 0, 0, 1, p.z - oz], under: true });
      pushAcc(out, acc, ox, oz, 'mentry' + e.id + ':r');
      out.routes.push({ id: e.id, opening: rt.o.id, net: mp.net.id, pts: rt.pts, tight: mp.forced });
    }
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
  // shared parts of underpass networks anchored in this tile (and the sunken plaza)
  for (const net of mentryNets()) {
    if (Math.floor(net.anchor[0] / TILE) !== tx || Math.floor(net.anchor[1] / TILE) !== tz) continue;
    if (opts.only && opts.net !== net.id) continue;
    const acc = netAcc(net), nn = 'mentry_net_' + net.id;
    if (!PARTS_REF[nn]) def(nn, { kind: 'merge', lods: 2, player: false, size: [1, CLEAR, 1], run: true }, (g, lod) => drawAcc(g, lod, acc, net.hw, seedOf('net' + net.id), net.anchor));
    out.draws.push({ name: nn, m: [1, 0, 0, net.anchor[0] - ox, 0, 1, 0, 0, 0, 0, 1, net.anchor[1] - oz], under: true });
    pushAcc(out, acc, ox, oz, 'mentrynet' + net.id + ':');
    out.nets.push(net.id);
    if (net.plaza) {
      const PG = plazaGeom(net, (x, z) => ground(x - ox, z - oz)), pn = 'mentry_plaza_' + net.id + '_' + Math.round(PG.top(0) * 100);
      if (!PARTS_REF[pn]) def(pn, { kind: 'merge', lods: 3, player: false, size: [2 * PG.Ro, 5, 2 * PG.Ro], plaza: true }, (g, lod) => PG.draw(g, lod));
      out.draws.push({ name: pn, m: [1, 0, 0, PG.c[0] - ox, 0, 1, 0, PG.yP, 0, 0, 1, PG.c[1] - oz] });
      pushAcc(out, { segs: PG.segs, floors: PG.floors, ramps: [], lights: PG.lights }, ox, oz, 'mentryplaza' + net.id + ':');
      out.holes.push(...PG.holes); out.foot.push(PG.foot(ox, oz)); out.plazas.push({ id: net.id, c: PG.c, r: PG.Ri, y: PG.yP });
    }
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
