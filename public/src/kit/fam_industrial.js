// Industrial and utility buildings on the construction grid (grid.js): factory sheds, warehouses, brick workshops, multi-storey
// works, garage rows, small outbuildings (sheds, toilets, guard booths, transformer kiosks), canopies and unfinished buildings.
//   pieces   ind_*   walls in the edge frame (x 0..1.5 per cell, outside at z = +WT/2); gates and roll-up doors span 2-4 cells
//   styles   ind_*   precast panel, cream brick, plaster, sandwich panel, sheet metal, steel cabinet, construction site
//   generators ind_hall, ind_wh, ind_boiler, ind_ws, ind_autoservice, ind_carwash, ind_garage, ind_shed, ind_tp, ind_admin, ind_office, ind_site
//            (generator section at the end of the file; use rules there)
// The facade-space helpers below (steelWin, swingGate, rollDoor ...) draw with the wall face at z = 0; pieces push +WT/2 first.
import { M, RNG, hex } from './geo.js';
import { DOOR_COLS } from './bld.js';
import { defMaterial } from './materials.js';
import { signIndex, signUV } from '../w/kitcanvas.js';
import { CELL, WT, PIECES, STYLES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, glaze, stairCells, levelRooms } from './grid.js';
import { partition, addStairs } from './grid_base.js';


defMaterial('ind_panel', { tex: 'white_plaster_02', tile: [3.4, 3.4], color: [1.45, 1.4, 1.3] });                // precast wall panels (tinted per building)
defMaterial('ind_sheet', { tex: 'corrugated_iron_02', tile: 1.4, color: [3.0, 3.0, 2.95] });                 // pale corrugated sheet / asbestos-cement, tinted with vertex colour
defMaterial('ind_sandwich', { tex: 'painted_metal_shutter', tile: [1.5, 1.5], color: [2.3, 2.2, 2.1] });     // sandwich wall panels (fine horizontal ribs)
defMaterial('ind_band', { tex: 'painted_metal_shutter', tile: [1.5, 1.5], color: [2.3, 2.2, 2.1] });         // the coloured band and trim of a sandwich shed (tinted per building)
defMaterial('ind_glass', { color: [0.085, 0.11, 0.115], rough: 0.22, metal: 0.7 });                          // dusty factory glazing
defMaterial('ind_glass_lit', { color: [0.2, 0.2, 0.17], rough: 0.4, metal: 0.1, emissive: 'windows', emissiveCanvas: 'lit' });
defMaterial('ind_net', { tex: 'denim_fabric', tile: [1.3, 1.3], color: [0.22, 1.25, 0.5], double: true });   // green debris netting

const FELT = [0.5, 0.49, 0.46], ZINC = [0.4, 0.42, 0.43], RUST = [0.42, 0.2, 0.09], CONC = [0.82, 0.8, 0.76], DARKJ = [0.3, 0.29, 0.27];
const GATE_COLS = [0x4f6a58, 0x5b6f86, 0x7a4a36, 0x6f7478, 0x3d5a4c, 0x86806a, 0x4a5d73].map(hex);          // faded gate paint: green, blue, oxide brown, grey
const STEEL_COLS = [0x3f4a44, 0x5a3a2a, 0x4a5560, 0x8a8f8a, 0x2f3a36].map(hex);                             // glazing bars: dark green, red lead, grey
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------------------------------------------------------------------------------------------------------------- shared pieces
// Quad with one colour per corner (a, b, c, d counter-clockwise from the front); UVs follow x, y like the front face of a box, so it can
// lie over a wall drawn with the same material and blend into it.
let UVO = [0, 0];
function vq(g, mat, P, C, n = [0, 0, 1]) {
  const o = g._buf(mat); const q = P.map((p, i) => g._v(o, p[0], p[1], p[2], n[0], n[1], n[2], p[0] + UVO[0], p[1] + UVO[1], C[i]));
  g._tri(o, q[0], q[1], q[2]); g._tri(o, q[0], q[2], q[3]);
}
// Run-off stain on a wall face (dirt under a sill, rust under a bracket): darkest at the top centre, fading to the wall's own colour at the rim.
function streak(g, mat, base, u, yTop, w, len, k = 0.62, tint = null, z = 0.012) {
  const c1 = base, c0 = tint ? [base[0] * tint[0] * k, base[1] * tint[1] * k, base[2] * tint[2] * k] : mulc(base, k), cm = mixc(c0, c1, 0.5), ym = yTop - len * 0.45, yb = yTop - len, a = u - w / 2, b = u + w / 2;
  vq(g, mat, [[a, ym, z], [u, ym, z], [u, yTop, z], [a, yTop, z]], [c1, cm, c0, c1]); vq(g, mat, [[u, ym, z], [b, ym, z], [b, yTop, z], [u, yTop, z]], [cm, c1, c1, c0]);
  vq(g, mat, [[a, yb, z], [u, yb, z], [u, ym, z], [a, ym, z]], [c1, c1, cm, c1]); vq(g, mat, [[u, yb, z], [b, yb, z], [b, ym, z], [u, ym, z]], [c1, c1, c1, cm]);
}
const cutRect = (rects, [a0, a1, b0, b1]) => {
  const out = [];
  for (const r of rects) {
    const [x0, x1, y0, y1] = r; if (a0 >= x1 - 1e-4 || a1 <= x0 + 1e-4 || b0 >= y1 - 1e-4 || b1 <= y0 + 1e-4) { out.push(r); continue; }
    if (a0 > x0 + 1e-4) out.push([x0, a0, y0, y1]); if (a1 < x1 - 1e-4) out.push([a1, x1, y0, y1]);
    const m0 = Math.max(x0, a0), m1 = Math.min(x1, a1); if (b0 > y0 + 1e-4) out.push([m0, m1, y0, b0]); if (b1 < y1 - 1e-4) out.push([m0, m1, b1, y1]);
  }
  return out;
};
// Wall in facade space, u0..u1, split into horizontal courses at the heights ys (precast panels: every course is its own panel with its
// own tone and a real 2.4 cm joint over a dark backing; masonry: a single course). ops = openings [[a0, a1, b0, b1], ...] cut with reveals.
// o.color, o.rev (0.2), o.flat (far detail: one quad), o.gap (half joint, 0 = no joints), o.tone (panel-to-panel variation),
// o.shade(k, n) -> [bottom, top] brightness of course k (weathering: darker at the foot, under the cornice ...).
function pwall(g, R, mat, u0, u1, ys, ops = [], o = {}) {
  const base = o.color || [1, 1, 1], rev = o.rev ?? 0.2, n = ys.length - 1, gap = o.gap ?? 0.012, tone = o.tone ?? 0.07, y0 = ys[0], y1 = ys[n];
  if (o.flat) { g.box(mat, u0, y0, -0.01, u1, y1, 0, { only: 'Z', color: mulc(base, 0.95) }); return; }
  for (let k = 0; k < n; k++) {
    const a = ys[k] + (k && gap ? gap : 0), b = ys[k + 1] - (k < n - 1 && gap ? gap : 0); const t = 1 + R.range(-tone, tone), w = R.range(-0.012, 0.012), col = [base[0] * (t + w), base[1] * t, base[2] * (t - w)];
    const [kb, kt] = o.shade ? o.shade(k, n) : [0.93, 1]; let rects = [[u0 + (gap ? gap : 0), u1 - (gap ? gap : 0), a, b]]; for (const op of ops) rects = cutRect(rects, op);
    const cy = (y) => mulc(col, kb + (kt - kb) * (y - a) / (b - a));
    for (const [x0, x1, c0, c1] of rects) vq(g, mat, [[x0, c0, 0], [x1, c0, 0], [x1, c1, 0], [x0, c1, 0]], [cy(c0), cy(c0), cy(c1), cy(c1)]);
  }
  if (gap) {
    let rects = [[u0, u1, y0, y1]]; for (const op of ops) rects = cutRect(rects, op);                                              // backing behind the joints
    for (const [x0, x1, c0, c1] of rects) g.box(mat, x0, c0, -0.03, x1, c1, -0.025, { only: 'Z', color: DARKJ });
  }
  const rc = mulc(base, 0.8);
  if (o.reveals !== false) for (const [a0, a1, b0, b1] of ops) {
    g.box(mat, a0 - 0.02, b0, -rev, a0, b1, 0, { only: 'X', color: rc }); g.box(mat, a1, b0, -rev, a1 + 0.02, b1, 0, { only: 'x', color: rc });
    g.box(mat, a0, b1, -rev, a1, b1 + 0.02, 0, { only: 'y', color: mulc(base, 0.6) }); if (b0 > y0 + 0.01) g.box(mat, a0, b0 - 0.02, -rev, a1, b0, 0, { only: 'Y', color: rc });
  }
}
// Steel-framed factory glazing in an opening; z = glass plane. Small panes in a welded grid, some broken, painted over or boarded up.
// o.pw / o.ph pane size (0.6), o.maj heavy mullion every n panes, o.wear share of odd panes (0.14), o.lit chance the shop is lit at night.
function steelWin(g, R, u0, u1, y0, y1, z, o = {}) {
  const w = u1 - u0, h = y1 - y0, v = R.range(0.75, 1.5), lit = R.chance(o.lit ?? 0.06);
  g.box(lit ? 'ind_glass_lit' : 'ind_glass', u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: lit ? [1, 1, 1] : [v, v * 1.02, v], fit: true });
  if (o.lod) return;
  const fc = o.frameCol || R.pick(STEEL_COLS), nx = Math.max(1, Math.round(w / (o.pw || 0.6))), ny = Math.max(1, Math.round(h / (o.ph || 0.6))), pw = w / nx, ph = h / ny, maj = o.maj || 3, wear = lit ? 0.04 : o.wear ?? 0.14;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (R.chance(wear)) {
    const r = R(), x = u0 + i * pw, y = y0 + j * ph;
    const [mat, col] = r < 0.3 ? ['metal_dark', [1, 1, 1]] : r < 0.6 ? ['frame', mulc(hex(R.pick([0x9aa3a2, 0x7f8f96, 0xa8a290])), R.range(0.5, 0.8))] : r < 0.75 ? ['planks', hex(0xb09a78)] : r < 0.88 ? ['metal_rust', [0.8, 0.75, 0.7]] : ['ind_glass', [1.9, 2.0, 2.0]];
    g.box(mat, x, y, z, x + pw, y + ph, z + 0.006, { only: 'Z', color: col });
  }
  const t = 0.05, f = (a, b, c, d, dz = 0.05, faces = 'z') => g.box('metal_paint', a, b, z, c, d, z + dz, { skip: faces, color: fc });
  f(u0, y0, u0 + t, y1, 0.06, 'zx'); f(u1 - t, y0, u1, y1, 0.06, 'zX'); f(u0 + t, y0, u1 - t, y0 + t, 0.06, 'zxXy'); f(u0 + t, y1 - t, u1 - t, y1, 0.06, 'zxXY');
  for (let i = 1; i < nx; i++) { const x = u0 + i * pw, m = i % maj === 0; f(x - (m ? 0.035 : 0.014), y0 + t, x + (m ? 0.035 : 0.014), y1 - t, m ? 0.07 : 0.03, 'zyY'); }
  for (let j = 1; j < ny; j++) { const y = y0 + j * ph; f(u0 + t, y - 0.014, u1 - t, y + 0.014, 0.03, 'zxX'); }
}
// Double swing gate set back in its opening a0..a1 x y0..y1 (z = leaf plane): sheet leaves with welded ribs, a wicket door, hinges, rust at the foot.
function swingGate(g, R, a0, a1, y0, y1, z, o = {}) {
  const c = o.color || R.pick(GATE_COLS), m = (a0 + a1) / 2, cd = mulc(c, 0.72); let cl = mulc(c, 1.5);
  if (o.lod) { g.box('metal_paint', a0, y0, z - 0.02, a1, y1, z, { only: 'Z', color: mulc(c, 0.92) }); return; }
  g.box('metal_dark', a0, y0, z - 0.03, a1, y1, z - 0.02, { only: 'Z' });
  const rusty = o.rusty ?? R.chance(0.45), lm = rusty ? 'metal_rust' : 'ind_sheet'; if (!rusty) cl = mulc(c, 0.8);
  for (const [x0, x1] of [[a0 + 0.02, m - 0.012], [m + 0.012, a1 - 0.02]]) {
    const yr = y0 + R.range(0.5, 1.3), yb = y0 + 0.03;
    vq(g, lm, [[x0, yb, z], [x1, yb, z], [x1, yr, z], [x0, yr, z]], [mixc(cl, RUST, 0.75), mixc(cl, RUST, R.range(0.3, 0.8)), cl, cl]); g.box(lm, x0, yr, z - 0.02, x1, y1 - 0.02, z, { only: 'Z', color: cl });
    const rib = (p, q, r, s) => g.box('metal_paint', p, q, z, r, s, z + 0.035, { skip: 'z', color: cd });
    rib(x0, yb, x0 + 0.07, y1 - 0.02); rib(x1 - 0.07, yb, x1, y1 - 0.02); rib(x0 + 0.07, y1 - 0.09, x1 - 0.07, y1 - 0.02); rib(x0 + 0.07, yb, x1 - 0.07, yb + 0.07); rib(x0 + 0.07, y0 + (y1 - y0) * 0.5, x1 - 0.07, y0 + (y1 - y0) * 0.5 + 0.06);
  }
  for (const s of [a0 + 0.04, a1 - 0.04]) for (const fy of [0.15, 0.5, 0.85]) g.box('steel', s - 0.04, y0 + (y1 - y0) * fy - 0.09, z + 0.01, s + 0.04, y0 + (y1 - y0) * fy + 0.09, z + 0.06, { skip: 'z' });      // hinges
  if (o.wicket !== false && a1 - a0 > 2.6) {                                                                                  // wicket door in the right-hand leaf
    const wx = m + (a1 - m) * 0.5, ww = 0.42, wy = y0 + 0.12, wh = 1.95, k = mulc(c, 0.55), ln = (p, q, r, s) => g.box('metal_paint', p, q, z + 0.035, r, s, z + 0.045, { skip: 'z', color: k });
    ln(wx - ww, wy, wx - ww + 0.03, wy + wh); ln(wx + ww - 0.03, wy, wx + ww, wy + wh); ln(wx - ww, wy + wh - 0.03, wx + ww, wy + wh); g.box('steel', wx + ww - 0.14, wy + 0.95, z + 0.035, wx + ww - 0.1, wy + 1.1, z + 0.09);
  }
  g.box('steel', m - 0.09, y0 + 1.15, z + 0.035, m + 0.09, y0 + 1.27, z + 0.075);                                               // hasp and padlock
}
// Roller shutter or sectional door in an opening (z = curtain plane): slatted curtain, side guides, hood box above, rubber foot.
function rollDoor(g, R, a0, a1, y0, y1, z, o = {}) {
  const c = o.color || mulc(hex(R.pick([0xb8bcc0, 0xc9c6bb, 0x8f9aa3])), 1.6), tc = o.trim || [0.25, 0.26, 0.27];
  g.box('metal_shutter', a0, y0, z - 0.02, a1, y1, z, { only: 'Z', color: c });
  if (o.lod) return;
  vq(g, 'metal_shutter', [[a0, y0, z + 0.004], [a1, y0, z + 0.004], [a1, y0 + 0.7, z + 0.004], [a0, y0 + 0.7, z + 0.004]], [mulc(c, 0.5), mulc(c, 0.6), c, c]);
  g.box('metal_paint', a0, y0, z, a0 + 0.09, y1, z + 0.07, { skip: 'zx', color: tc }); g.box('metal_paint', a1 - 0.09, y0, z, a1, y1, z + 0.07, { skip: 'zX', color: tc });
  g.box('metal_paint', a0, y1 - 0.32, z, a1, y1, z + 0.2, { skip: 'zY', color: tc }); g.box('rubber', a0 + 0.09, y0, z, a1 - 0.09, y0 + 0.06, z + 0.04, { skip: 'zy' });
  if (o.lights) for (let i = 0; i < 3; i++) { const x = a0 + (a1 - a0) * (0.25 + i * 0.25); g.box('glass', x - 0.3, y0 + 1.55, z + 0.004, x + 0.3, y0 + 1.85, z + 0.008, { only: 'Z' }); }
  g.box('steel', (a0 + a1) / 2 - 0.12, y0 + 0.5, z + 0.004, (a0 + a1) / 2 + 0.12, y0 + 0.54, z + 0.05);
}
// Steel personnel door in an opening a0..a1 x y0..y1 (z = leaf plane), frame, handle, kick rust.
function manDoor(g, R, a0, a1, y0, y1, z, o = {}) {
  const c = o.color || R.pick(DOOR_COLS);
  if (o.lod) { g.box('metal_paint', a0, y0, z - 0.02, a1, y1, z, { only: 'Z', color: c }); return; }
  const yk = y0 + 0.45; vq(g, 'metal_paint', [[a0, y0, z], [a1, y0, z], [a1, yk, z], [a0, yk, z]], [mixc(c, RUST, 0.7), mixc(c, RUST, 0.4), c, c]); g.box('metal_paint', a0, yk, z - 0.02, a1, y1, z, { only: 'Z', color: c });
  const k = mulc(c, 0.6), f = (p, q, r, s) => g.box('metal_paint', p, q, z, r, s, z + 0.03, { skip: 'z', color: k });
  f(a0, y0, a0 + 0.05, y1); f(a1 - 0.05, y0, a1, y1); f(a0 + 0.05, y1 - 0.05, a1 - 0.05, y1); if (o.split) f((a0 + a1) / 2 - 0.02, y0, (a0 + a1) / 2 + 0.02, y1 - 0.05);
  g.box('steel', a1 - 0.2, y0 + 0.98, z, a1 - 0.16, y0 + 1.12, z + 0.07);
}
// Bracket floodlight on a wall at (u, y): arm, housing, lens (lit at night).
function wallLamp(g, u, y, z = 0, reach = 0.55) {
  g.bar('metal_paint', [u, y - 0.25, z], [u, y, z + reach], 0.02, 0.02, { seg: 4, color: ZINC });
  g.box('metal_paint', u - 0.16, y - 0.04, z + reach - 0.12, u + 0.16, y + 0.06, z + reach + 0.2, { color: [0.3, 0.31, 0.32] }); g.box('lamp_lens', u - 0.13, y - 0.05, z + reach - 0.09, u + 0.13, y - 0.04, z + reach + 0.17, { only: 'y' });
}
// External downpipe: hopper head, pipe on brackets, shoe above the ground; z = wall face.
function downpipe(g, u, yTop, yBot, z = 0, c = ZINC) {
  g.box('metal_paint', u - 0.14, yTop - 0.3, z + 0.02, u + 0.14, yTop, z + 0.3, { color: c }); g.cyl('metal_paint', u, z + 0.14, yBot + 0.35, yTop - 0.3, 0.06, 0.06, { seg: 6, color: c });
  g.bar('metal_paint', [u, yBot + 0.36, z + 0.14], [u, yBot + 0.12, z + 0.36], 0.06, 0.06, { seg: 6, color: mixc(c, RUST, 0.5) });
  for (let y = yBot + 1.2; y < yTop - 0.5; y += 2.2) g.box('metal_dark', u - 0.09, y, z, u + 0.09, y + 0.05, z + 0.2);
}
// Louvred vent in an opening (z = back of the opening): frame and sloping steel slats.
function louvre(g, a0, a1, b0, b1, z, c, lod = 0) {
  g.box('metal_dark', a0, b0, z - 0.02, a1, b1, z, { only: 'Z' }); if (lod) { g.box('metal_paint', a0, b0, z, a1, b1, z + 0.05, { only: 'Z', color: mulc(c, 0.7) }); return; }
  const n = Math.max(2, Math.round((b1 - b0) / 0.13)), d = (b1 - b0) / n;
  for (let i = 0; i < n; i++) g.quad('metal_paint', [a0, b0 + i * d, z + 0.09], [a1, b0 + i * d, z + 0.09], [a1, b0 + (i + 1) * d, z + 0.01], [a0, b0 + (i + 1) * d, z + 0.01], { color: c });
  g.box('metal_paint', a0, b0, z, a0 + 0.04, b1, z + 0.1, { skip: 'zx', color: mulc(c, 0.8) }); g.box('metal_paint', a1 - 0.04, b0, z, a1, b1, z + 0.1, { skip: 'zX', color: mulc(c, 0.8) });
}
// Roof ventilator: sheet-metal stack with a conical cowl.
function roofVent(g, x, z, y, r = 0.32, h = 0.9, lod = 0) {
  const seg = lod ? 5 : 8; g.cyl('metal_paint', x, z, y - 0.3, y + h, r, r, { seg, color: ZINC }); if (lod) return;
  g.cyl('metal_paint', x, z, y + h + 0.08, y + h + 0.4, r * 1.7, 0.02, { seg, color: mulc(ZINC, 0.85) }); g.cyl('metal_paint', x, z, y + h + 0.08, y + h + 0.081, r * 0.4, r * 1.7, { seg, color: mulc(ZINC, 0.5) });
}
// One roof slope between x0 and x1 from the eave (zE, yE) up to (zR, yR); o.under = also the underside (canopies, overhangs).
function slope(g, mat, x0, x1, zE, yE, zR, yR, o = {}) {
  const P = zE > zR ? [[x0, yE, zE], [x1, yE, zE], [x1, yR, zR], [x0, yR, zR]] : [[x1, yE, zE], [x0, yE, zE], [x0, yR, zR], [x1, yR, zR]];
  g.quad(mat, P[0], P[1], P[2], P[3], { color: o.color }); if (o.under) g.quad(o.underMat || mat, P[1], P[0], P[3], P[2], { color: o.underColor || mulc(o.color || [1, 1, 1], 0.6) });
}
// Sign-atlas panel in facade space.
function signPanel(g, word, u0, y0, w, z) { const [a, b, c, d] = signUV(Math.max(0, signIndex(word))); g.quad('sign', [u0, y0, z], [u0 + w, y0, z], [u0 + w, y0 + w / 4, z], [u0, y0 + w / 4, z], { uv: [[a, b], [c, b], [c, d], [a, d]] }); }

// projecting plinth strip u0..u1, broken at door openings
function plinth(g, u0, u1, h, ops, flat, c = [0.5, 0.48, 0.45], mat = 'concrete', d = 0.05) {
  let rects = [[u0, u1, 0, h]]; for (const op of ops) if (op[2] < h) rects = cutRect(rects, [op[0] - 0.08, op[1] + 0.08, -1, h + 1]);
  for (const [a, b] of rects) g.box(mat, a, 0, -0.01, b, h, d, { only: flat ? 'Z' : 'ZYxX', color: c });
}
function hoistBeam(g, u, y, len) {                                                     // I-beam over a gate with a tie rod and a chain hook
  const c = [0.55, 0.45, 0.14];
  g.box('metal_paint', u - 0.09, y, -0.05, u + 0.09, y + 0.025, len, { color: c }); g.box('metal_paint', u - 0.012, y + 0.025, -0.05, u + 0.012, y + 0.2, len, { skip: 'yYz', color: mulc(c, 0.8) }); g.box('metal_paint', u - 0.09, y + 0.2, -0.05, u + 0.09, y + 0.225, len, { color: c });
  g.bar('metal_dark', [u, y + 1.1, 0], [u, y + 0.22, len - 0.2], 0.018, 0.018, { seg: 4 }); g.box('metal_rust', u - 0.1, y - 0.14, len - 0.55, u + 0.1, y, len - 0.3); g.bar('metal_dark', [u, y - 0.14, len - 0.42], [u, y - 0.75, len - 0.42], 0.012, 0.012, { seg: 4 }); g.box('steel', u - 0.05, y - 0.9, len - 0.46, u + 0.05, y - 0.75, len - 0.38);
}
// roof strip beyond a gable wall, in facade space: verge overhang w with bargeboard along the line (ua, ya) - (ub, yb), ua < ub
function verge(g, mat, ua, ya, ub, yb, w, col, board = [0.42, 0.33, 0.27]) {
  g.quad(mat, [ua, ya, w], [ub, yb, w], [ub, yb, -0.02], [ua, ya, -0.02], { color: col, uv: [[0, ua], [0, ub], [w, ub], [w, ua]] }); g.quad('planks', [ua, ya - 0.03, -0.02], [ub, yb - 0.03, -0.02], [ub, yb - 0.03, w], [ua, ya - 0.03, w], { color: [0.7, 0.66, 0.6] });
  g.quad('planks', [ua, ya - 0.2, w], [ub, yb - 0.2, w], [ub, yb + 0.01, w], [ua, ya + 0.01, w], { color: board });
}
// sliding gate hung outside the wall on a top rail: opening a0..a1, height h
function slideGate(g, R, a0, a1, h, o = {}) {
  const c = o.color || R.pick(GATE_COLS), m = (a0 + a1) / 2, cd = mulc(c, 0.6);
  if (o.lod) { g.box('ind_sheet', a0 - 0.1, 0, 0.1, a1 + 0.1, h + 0.15, 0.12, { only: 'Z', color: mulc(c, 0.75) }); return; }
  g.box('metal_dark', a0, 0, -0.06, a1, h, -0.05, { only: 'Z' });
  for (const [x0, x1] of [[a0 - 0.12, m - 0.015], [m + 0.015, a1 + 0.12]]) {
    vq(g, 'ind_sheet', [[x0, 0.06, 0.1], [x1, 0.06, 0.1], [x1, 1.0, 0.1], [x0, 1.0, 0.1]], [mixc(c, RUST, 0.8), mixc(c, RUST, 0.6), mulc(c, 0.8), mulc(c, 0.8)]); g.box('ind_sheet', x0, 1.0, 0.08, x1, h + 0.14, 0.1, { only: 'Z', color: mulc(c, 0.8) });
    const rib = (p, q, r, t) => g.box('metal_paint', p, q, 0.1, r, t, 0.14, { skip: 'z', color: cd });
    rib(x0, 0.06, x0 + 0.08, h + 0.14); rib(x1 - 0.08, 0.06, x1, h + 0.14); rib(x0 + 0.08, h + 0.06, x1 - 0.08, h + 0.14); rib(x0 + 0.08, 0.06, x1 - 0.08, 0.14); rib(x0 + 0.08, h * 0.5, x1 - 0.08, h * 0.5 + 0.07);
    g.bar('metal_paint', [x0 + 0.08, 0.14, 0.12], [x1 - 0.08, h * 0.5, 0.12], 0.025, 0.025, { seg: 4, color: cd });
    for (const x of [x0 + 0.35, x1 - 0.35]) g.box('steel', x - 0.05, h + 0.14, 0.06, x + 0.05, h + 0.3, 0.16);                               // hangers
  }
  g.box('steel', a0 - 1.0, h + 0.28, 0.02, a1 + 1.0, h + 0.4, 0.2, { skip: 'z' }); for (const x of [a0 - 0.9, m, a1 + 0.9]) g.box('metal_dark', x - 0.04, h + 0.4, 0, x + 0.04, h + 0.6, 0.1);      // track and its wall brackets
  g.box('steel', a0 - 1.0, 0, 0.05, a1 + 1.0, 0.05, 0.18, { skip: 'yz' }); g.box('steel', m - 0.08, 1.1, 0.14, m + 0.08, 1.24, 0.18);
}
function warnSign(g, u, y, s, z) {                                                    // yellow triangle with a black lightning bolt
  const h = s * 0.866; g.tri('frame', [u - s / 2, y, z], [u + s / 2, y, z], [u, y + h, z], { color: [0.02, 0.02, 0.02] });
  g.tri('frame', [u - s * 0.38, y + s * 0.07, z + 0.004], [u + s * 0.38, y + s * 0.07, z + 0.004], [u, y + s * 0.07 + h * 0.76, z + 0.004], { color: [0.95, 0.68, 0.04] });
  g.tri('frame', [u - s * 0.09, y + h * 0.3, z + 0.008], [u + s * 0.03, y + h * 0.34, z + 0.008], [u + s * 0.05, y + h * 0.6, z + 0.008], { color: [0.02, 0.02, 0.02] }); g.tri('frame', [u - s * 0.03, y + h * 0.13, z + 0.008], [u + s * 0.09, y + h * 0.4, z + 0.008], [u - s * 0.04, y + h * 0.36, z + 0.008], { color: [0.02, 0.02, 0.02] });
}
// pitched sheet roof over a box L x D: mono-pitch falling to the back (rise > 0) with overhang ov, rafters showing under the front edge
function monoRoof(g, lod, L, D, yB, rise, ov, col, o = {}) {
  const p = rise / D, x0 = -L / 2 - ov, x1 = L / 2 + ov, zF = D / 2 + (o.ovF ?? ov), zB = -D / 2 - ov, yF = yB + rise + (zF - D / 2) * p, yE = yB - ov * p, mat = o.mat || 'ind_sheet';
  g.quad(mat, [x0, yF + 0.05, zF], [x1, yF + 0.05, zF], [x1, yE + 0.05, zB], [x0, yE + 0.05, zB], { color: col }); g.quad('planks', [x1, yF, zF], [x0, yF, zF], [x0, yE, zB], [x1, yE, zB], { color: [0.55, 0.5, 0.44] });
  if (lod) return; const bc = o.board || [0.4, 0.32, 0.26];
  g.box('planks', x0, yF - 0.12, zF - 0.03, x1, yF + 0.05, zF, { only: 'Zy', color: bc }); g.box('planks', x0, yE - 0.12, zB, x1, yE + 0.05, zB + 0.03, { only: 'zy', color: bc });
  for (const s of [-1, 1]) { const x = s < 0 ? x0 : x1; g.quad('planks', s < 0 ? [x, yE - 0.12, zB] : [x, yF - 0.12, zF], s < 0 ? [x, yF - 0.12, zF] : [x, yE - 0.12, zB], s < 0 ? [x, yF + 0.05, zF] : [x, yE + 0.05, zB], s < 0 ? [x, yE + 0.05, zB] : [x, yF + 0.05, zF], { color: bc }); }
  for (let x = -L / 2 + 0.25; x < L / 2; x += 0.8) g.box('planks', x - 0.035, yF - 0.14, D / 2, x + 0.035, yF - 0.01, zF - 0.03, { skip: 'zZY', color: [0.5, 0.42, 0.34] });
}
// flat concrete roof slab with a drip edge
function slabRoof(g, lod, L, D, y, ov, t = 0.16) {
  g.box('concrete', -L / 2 - ov, y, -D / 2 - ov, L / 2 + ov, y + t, D / 2 + ov, { skip: lod ? 'y' : '', color: [0.7, 0.68, 0.64] }); g.box('concrete_cracked', -L / 2 - ov, y + t, -D / 2 - ov, L / 2 + ov, y + t + 0.01, D / 2 + ov, { only: 'Y', color: FELT });
}
// brick / plastered shed. o: L, D, H, mat, col, roof 'mono' | 'slab', front [[kind, u, w], ...] kind 'door' | 'win' | 'gate' | 'slit', sides / back likewise
const SLATE = [0.44, 0.44, 0.42], PLC = [0.46, 0.43, 0.39], YEL = [0.85, 0.62, 0.08];
function bollard(g, x, z, h = 1.0) { g.cyl('metal_paint', x, z, 0, h, 0.08, 0.08, { seg: 6, caps: 't', color: YEL }); g.cyl('metal_paint', x, z, h * 0.55, h * 0.75, 0.083, 0.083, { seg: 6, color: [0.03, 0.03, 0.03] }); }
defMaterial('ind_soffit', { tex: 'corrugated_iron_02', tile: 1.4, color: [1.15, 1.15, 1.12] });                // underside of sheet roofs and canopies

// ================================================================================================================ construction grid
const F = WT / 2, inF = (g, fn) => { g.push(M.translate(0, 0, F)); fn(); g.pop(); };
const holesCut = (rs, holes) => { for (const h of holes) rs = cutRect(rs, h); return rs; };
const T = (h, k = 1.5) => hex(h).map((v) => v * k);

// ---------------------------------------------------------------------------------------------------------------- styles
// Extra style fields read by the ind_ pieces: courseH (precast / sandwich panel joints every n metres), joint (joint colour),
// band (tint of a coloured sandwich band 2.4..1.2 m under the eaves), rollTint (roller door colour), pilaster (brick piers).
const IST = (name, s) => defStyle('ind_' + name, {
  family: 'industrial', floor: 'concrete', floorTint: [0.78, 0.76, 0.72], ceil: 'concrete', trim: 'concrete', trimTint: [0.72, 0.7, 0.66], frames: STEEL_COLS,
  reveal: 0.17, glassLit: 0.05, grilles: 0.25, doorTints: GATE_COLS, window: { w: 1.2, h: 1.4, sill: 1.0 }, int: 'plaster_white', intTint: [0.92, 0.91, 0.88], ...s });
const PANEL = { ext: 'ind_panel', int: 'ind_panel', intTint: [0.72, 0.72, 0.7], plinth: 'concrete', plinthTint: [0.5, 0.48, 0.45], plinthH: 0.6, courseH: 1.2, joint: [0.28, 0.27, 0.26] };
IST('panel_grey', { ...PANEL, extTint: [0.8, 0.81, 0.82] });
IST('panel_cream', { ...PANEL, extTint: [1.0, 0.94, 0.82] });
IST('panel_white', { ...PANEL, extTint: [1.06, 1.05, 1.02] });
const BRICK = { ext: 'brick_yellow', extTint: [1, 1, 1], plinth: 'plaster_worn', plinthTint: PLC, plinthH: 0.7, pilaster: true, intTint: [0.9, 0.89, 0.85] };
IST('brick', BRICK);
IST('brick_b', { ...BRICK, ext: 'brick_yellow_b', extTint: [0.95, 0.93, 0.9] });
const PLAST = { ext: 'plaster', plinth: 'plaster_worn', plinthTint: PLC, plinthH: 0.8 };
IST('plaster_cream', { ...PLAST, extTint: T(0xdbc7a6, 1.6) });
IST('plaster_ochre', { ...PLAST, extTint: T(0xb1a26a, 1.6) });
IST('plaster_grey', { ...PLAST, ext: 'plaster_damaged', extTint: [0.92, 0.9, 0.86] });
const SAND = { ext: 'ind_sandwich', extTint: [0.97, 0.97, 0.96], int: 'ind_sandwich', intTint: [0.75, 0.75, 0.75], plinth: 'concrete', plinthTint: [0.55, 0.53, 0.5], plinthH: 0.4, courseH: 1.0, joint: [0.55, 0.55, 0.55], frames: [hex(0xe9e6da)], reveal: 0.1, rollTint: [1.5, 1.5, 1.5], grilles: 0 };
IST('sand_blue', { ...SAND, band: T(0x2f5f93, 1.3) });
IST('sand_red', { ...SAND, band: T(0xa8382e, 1.3) });
IST('sand_green', { ...SAND, band: T(0x2f6b4a, 1.3) });
IST('sand_grey', { ...SAND, extTint: [0.8, 0.82, 0.84], band: T(0x4a4d52, 1.3) });
IST('sand_orange', { ...SAND, band: T(0xc9641e, 1.3) });
const METAL = { int: 'ind_sheet', plinth: 'concrete', plinthTint: [0.6, 0.58, 0.55], plinthH: 0.15, reveal: 0.06, window: { w: 0.9, h: 0.6, sill: 1.5 } };
IST('metal_green', { ...METAL, ext: 'ind_sheet', extTint: T(0x55705a, 0.33), intTint: T(0x55705a, 0.25) });
IST('metal_blue', { ...METAL, ext: 'ind_sheet', extTint: T(0x6f8fa8, 0.33), intTint: T(0x6f8fa8, 0.25) });
IST('metal_grey', { ...METAL, ext: 'ind_sheet', extTint: [0.36, 0.37, 0.38], intTint: [0.28, 0.28, 0.28] });
IST('metal_rust', { ...METAL, ext: 'metal_rust', extTint: [0.8, 0.72, 0.66], intTint: [0.5, 0.45, 0.4] });
// two-tone painted hall of the Sergeli zone: corrugated lower wall to 4.5 m in a strong colour, cream panels above with a high ribbon
const TWO = { ext: 'ind_sandwich', extTint: T(0xd8cf9a, 1.2), int: 'ind_sandwich', intTint: [0.72, 0.72, 0.7], plinth: 'concrete', plinthTint: [0.55, 0.53, 0.5], plinthH: 0.3, lowerH: 4.5, frames: [hex(0xe9e6da), hex(0x3a3d40)], reveal: 0.1, grilles: 0, courseH: 0 };
IST('two_green', { ...TWO, lower: T(0x2f6b57, 0.36) });
IST('two_dkgreen', { ...TWO, lower: T(0x1f4a3c, 0.4) });
IST('two_blue', { ...TWO, lower: T(0x2f5f93, 0.34) });
IST('white', { ext: 'plaster_white', extTint: [1, 1, 1], plinth: 'plaster_worn', plinthTint: PLC, plinthH: 0.5, frames: [hex(0xe9e6da), hex(0x4f7797)] });
IST('block', { ext: 'concrete', extTint: [0.9, 0.9, 0.88], plinth: 'plaster_worn', plinthTint: [0.45, 0.44, 0.42], plinthH: 0.3 });
IST('cab', { ext: 'metal_paint', extTint: T(0x1f5fb0, 1.0), int: 'metal_paint', intTint: [0.5, 0.5, 0.5], plinth: 'concrete', plinthTint: [0.6, 0.58, 0.55], plinthH: 0.3 });
IST('cab_grey', { ext: 'metal_paint', extTint: T(0x8f9aa3, 1.0), int: 'metal_paint', intTint: [0.5, 0.5, 0.5], plinth: 'concrete', plinthTint: [0.6, 0.58, 0.55], plinthH: 0.3 });
IST('canopy', { ext: 'ind_sheet', extTint: [0.4, 0.42, 0.44], ceil: 'ind_soffit', plinth: 'concrete', plinthTint: [0.6, 0.59, 0.56], plinthH: 0 });
IST('site', { ext: 'brick_red', extTint: [1, 1, 1], int: 'brick_red', intTint: [0.92, 0.92, 0.92], plinth: 'concrete', plinthTint: [0.6, 0.59, 0.56], plinthH: 0, floor: 'concrete', ceil: 'concrete', trim: 'concrete' });

// ---------------------------------------------------------------------------------------------------------------- piece helpers
// Wall body for every ind_ wall piece: the slab with its holes (lod 1: solid, openings drawn flat on the face), then on the outside
// the panel joints, the sandwich colour band and weathering (grime under the eaves, splash above the plinth, a run-off streak).
function body(g, lod, c, holes, o = {}) {
  const S = c.style, x1 = o.x1 ?? CELL, h = o.y1 ?? c.h;
  wallSlab(g, lod, c, lod ? [] : holes, { x1, y1: o.y1, noPlinth: o.noPlinth });
  if (!c.outside) return;
  const plH = c.ground && S.plinth && !o.noPlinth ? Math.min(S.plinthH, h) : 0, uvo = [c.u0 || 0, c.v0 || 0];
  if (S.lower && !o.noBand) for (const [a, b, p, q] of holesCut([[0, x1, Math.min(S.plinthH, h), Math.min(S.lowerH, h)]], holes)) g.box('ind_sheet', a, p, F, b, q, F + 0.012, { only: 'Z', color: S.lower, uvo: [c.u0 || 0, c.v0 || 0] });
  if (S.band && h >= 4.4 && !o.noBand) for (const [a, b, p, q] of holesCut([[0, x1, h - 2.4, h - 1.2]], holes)) g.box('ind_band', a, p, F, b, q, F + 0.004, { only: 'Z', color: S.band, uvo });
  if (lod) return;
  const col = S.extTint, R = c.R; UVO = uvo;
  if (S.courseH) {
    const js = [], jt = S.joint || [0.3, 0.3, 0.3];
    for (let y = plH + S.courseH; y < h - 0.25; y += S.courseH) js.push([0, x1, y - 0.012, y + 0.012]);
    if (c.opt?.bay) js.push([0, 0.024, plH, h]); for (let x = 6; x < x1 - 0.1; x += 6) js.push([x - 0.012, x + 0.012, plH, h]);
    for (const [a, b, p, q] of holesCut(js, holes)) g.box(S.ext, a, p, F, b, q, F + 0.006, { only: 'Z', color: jt });
    if (R.chance(0.55)) {                                                                                         // one panel a shade off
      const nC = Math.max(1, Math.floor((h - plH) / S.courseH)), y0 = plH + S.courseH * R.int(0, nC - 1), t = R.range(0.84, 1.1);
      for (const [a, b, p, q] of holesCut([[0.03, x1 - 0.03, y0 + 0.015, Math.min(h, y0 + S.courseH) - 0.015]], holes)) g.box(S.ext, a, p, F, b, q, F + 0.002, { only: 'Z', color: mulc(col, t), uvo });
    }
  }
  const zz = F + 0.004;
  if (!o.noGrime && !holes.some((q) => q[3] > h - 0.8)) vq(g, S.ext, [[0, h - 0.8, zz], [x1, h - 0.8, zz], [x1, h, zz], [0, h, zz]], [col, col, mulc(col, 0.6), mulc(col, 0.6)]);
  if (!o.noGrime && !holes.some((q) => q[2] < plH + 0.7)) vq(g, S.ext, [[0, plH, zz], [x1, plH, zz], [x1, plH + 0.7, zz], [0, plH + 0.7, zz]], [mulc(col, 0.66), mulc(col, 0.66), col, col]);
  if (R.chance(o.streak ?? 0.3)) {
    const u = R.range(0.3, x1 - 0.3), hit = holes.find((q) => u > q[0] - 0.2 && u < q[1] + 0.2 && q[2] > plH + 0.3);
    const yT = hit ? hit[2] - 0.08 : h - 0.05, len = Math.min(yT - plH, R.range(0.8, 2.2)); if (len > 0.4 && !holes.some((q) => u > q[0] - 0.3 && u < q[1] + 0.3 && q[3] < yT && q[3] > yT - len)) streak(g, S.ext, col, u, yT, R.range(0.3, 0.6), len, 0.6, null, F + 0.005);
  }
  UVO = [0, 0];
}
// Steel factory glazing in a hole (z = glass plane inside the reveal); lod 1: a flat glass quad on the face.
function sglaze(g, lod, c, u0, u1, v0, v1, o = {}) {
  const S = c.style, R = c.R;
  if (lod) { g.box('ind_glass', u0, v0, F + 0.006, u1, v1, F + 0.007, { only: 'Z', fit: true }); return; }
  const z = F - (o.rev ?? S.reveal), lit = R.chance(S.glassLit ?? 0.05), v = R.range(0.75, 1.45);
  g.box(lit ? 'ind_glass_lit' : 'ind_glass', u0, v0, z - 0.02, u1, v1, z, { only: 'Z', color: lit ? [1, 1, 1] : [v, v * 1.02, v], fit: true });
  g.box('ind_glass', u0, v0, z - 0.03, u1, v1, z - 0.02, { only: 'z', color: [0.9, 0.9, 0.9] });
  const fc = o.frameCol || R.pick(S.frames), t = 0.05, f = (a, b, cc, d, dz = 0.04) => g.box('metal_paint', a, b, z, cc, d, z + dz, { only: 'Z', color: fc });
  f(u0, v0, u0 + t, v1); f(u1 - t, v0, u1, v1); f(u0 + t, v0, u1 - t, v0 + t); f(u0 + t, v1 - t, u1 - t, v1);
  const nx = Math.max(1, Math.round((u1 - u0) / (o.pw || 0.7))), ny = Math.max(1, Math.round((v1 - v0) / (o.ph || 0.6)));
  for (let i = 1; i < nx; i++) { const x = u0 + (u1 - u0) * i / nx; f(x - 0.018, v0 + t, x + 0.018, v1 - t, 0.03); }
  for (let j = 1; j < ny; j++) { const y = v0 + (v1 - v0) * j / ny; f(u0 + t, y - 0.014, u1 - t, y + 0.014, 0.025); }
  if (!lit) for (let k = R.chance(0.45) ? R.int(1, 2) : 0; k > 0; k--) {                                   // broken, painted-over or boarded panes
    const i = R.int(0, nx - 1), j = R.int(0, ny - 1), pw = (u1 - u0) / nx, ph = (v1 - v0) / ny, r = R();
    const [mat, col] = r < 0.3 ? ['metal_dark', [1, 1, 1]] : r < 0.6 ? ['frame', mulc(hex(R.pick([0x9aa3a2, 0x7f8f96, 0xa8a290])), R.range(0.5, 0.8))] : r < 0.8 ? ['planks', hex(0xb09a78)] : ['ind_glass', [1.9, 2.0, 2.0]];
    g.box(mat, u0 + i * pw, v0 + j * ph, z, u0 + (i + 1) * pw, v0 + (j + 1) * ph, z + 0.006, { only: 'Z', color: col });
  }
  if (c.outside && o.sill) g.box('concrete', o.sill[0], v0 - 0.07, F - 0.04, o.sill[1], v0, F + 0.06, { skip: 'z', color: [0.62, 0.6, 0.56] });
}
// outside ground in front of an opening (level frame: y = 0 is the floor, the yard is at -base): threshold slab, steps or a ramp
function apron(g, c, a0, a1, kind) {
  const b = c.bp?.base ?? 0.15;
  if (b < 0.4) { g.box('concrete', a0 - 0.2, -b, F, a1 + 0.2, 0.02, F + (kind === 'ramp' ? 1.5 : 0.5), { skip: 'yz', color: [0.6, 0.58, 0.55] }); return; }
  if (kind === 'ramp') {                                                                                        // drive-in ramp up to a raised floor
    const L = b * 6, zE = F + L, cc = [0.62, 0.6, 0.56];
    g.quad('concrete', [a0 - 0.2, -b, zE], [a1 + 0.2, -b, zE], [a1 + 0.2, 0, F], [a0 - 0.2, 0, F], { color: cc });
    for (const [x, s] of [[a0 - 0.2, -1], [a1 + 0.2, 1]]) g.tri('concrete', [x, -b, s > 0 ? F : zE], [x, -b, s > 0 ? zE : F], [x, 0, F], { color: mulc(cc, 0.85) });
    return;
  }
  const n = Math.ceil(b / 0.17), r = b / n;                                                                     // steps
  for (let i = 0; i < n; i++) g.box('concrete', a0 - 0.25, -b, F, a1 + 0.25, -i * r, F + 0.32 * (i + 1), { skip: 'yz', color: [0.66, 0.64, 0.6] });
}
// steel angle frame round a gate opening, on the outside face
function portal(g, c, a0, a1, top) {
  const col = c.style.band || [0.3, 0.31, 0.32], m = c.style.band ? 'ind_band' : 'metal_paint';
  g.box(m, a0 - 0.09, 0, F - 0.02, a0, top, F + 0.035, { skip: 'zy', color: col }); g.box(m, a1, 0, F - 0.02, a1 + 0.09, top, F + 0.035, { skip: 'zy', color: col });
  g.box(m, a0 - 0.09, top, F - 0.02, a1 + 0.09, top + 0.11, F + 0.035, { skip: 'z', color: col });
}
const guard = (g, c, x) => { const b = c.bp?.base ?? 0.15; g.cyl('concrete', x, F + 0.32, -b, 0.75, 0.15, 0.12, { seg: 6, caps: 't', color: [0.9, 0.78, 0.3] }); };
const wallPiece = (name, meta, fn) => defPiece(name, { lods: 2, ...meta }, fn);
const att = (name, meta, fn) => defPiece(name, { type: 'att', lods: 2, ...meta }, fn);

// ---------------------------------------------------------------------------------------------------------------- wall pieces
wallPiece('ind_wall', {}, (g, lod, c) => body(g, lod, c, []));
wallPiece('ind_wall4', { cells: 4 }, (g, lod, c) => body(g, lod, c, [], { x1: 4 * CELL, streak: 0.6 }));          // one 6 m blank panel bay
// ribbon windows in steel sashes: low band, high clerestory, or both on tall halls (h < 5.4: one band 1.0 .. h-1.0). Neighbours join.
const bandsFor = (h, k) => {
  if (h < 5.4) return [[1.0, h - 1.0]];
  const lo = [1.5, Math.min(4.2, h - 1.9)], hi = [h - 2.5, h - 1.1];
  return k === 'low' ? [lo] : k === 'high' ? [hi] : h >= 7 ? [lo, hi] : [lo];
};
for (const k of ['low', 'high', 'band']) wallPiece('ind_win_' + k, { open: 'window' }, (g, lod, c) => {
  const hs = bandsFor(c.h, k).map(([a, b]) => [0.05, CELL - 0.05, a, b]); body(g, lod, c, hs);
  for (const q of hs) sglaze(g, lod, c, ...q, { sill: [0, CELL], pw: 0.72 });
});
// tall steel window of a brick workshop, under a concrete lintel
wallPiece('ind_win_tall', { open: 'window' }, (g, lod, c) => {
  const top = c.h - (c.h > 5 ? 1.0 : 0.85), hole = [0.22, 1.28, 1.2, top]; body(g, lod, c, [hole]); sglaze(g, lod, c, ...hole, { sill: [0.14, 1.36], pw: 0.53, ph: 0.62 });
  if (!lod && c.outside) g.box('concrete', 0.05, top, F - 0.01, 1.45, top + 0.28, F + 0.04, { skip: 'z', color: [0.75, 0.73, 0.68] });
});
// steel personnel door
wallPiece('ind_door', { open: 'door', door: [0.3, 1.2] }, (g, lod, c) => {
  body(g, lod, c, [[0.3, 1.2, 0, 2.1]], { streak: 0.1 }); const z = lod ? F + 0.006 : F - 0.1;
  if (!c.noLeaf) manDoor(g, c.R, 0.3, 1.2, 0, 2.1, z, { lod, color: c.opt?.color || c.R.pick(c.style.doorTints || DOOR_COLS) });
  if (lod) return;
  if (!c.noLeaf) g.box('metal_paint', 0.3, 0, z - 0.03, 1.2, 2.1, z - 0.02, { only: 'z', color: [0.35, 0.35, 0.35] });
  if (c.outside) { g.box(c.style.trim, 0.18, 2.1, F - 0.01, 1.32, 2.28, F + 0.05, { skip: 'z', color: c.style.trimTint }); if (c.ground) apron(g, c, 0.3, 1.2, 'steps'); }
});
// high louvred vent
wallPiece('ind_louvre', {}, (g, lod, c) => {
  const y1 = c.h - (c.h > 4 ? 0.8 : 0.45), y0 = y1 - (c.h > 4 ? 0.8 : 0.55), hole = [0.35, 1.15, y0, y1]; body(g, lod, c, [hole]);
  louvre(g, 0.35, 1.15, y0, y1, lod ? F + 0.006 : F - 0.12, [0.48, 0.5, 0.49], lod);
});
// swing gate, 3 cells: two sheet leaves with a wicket, steel portal frame, threshold, wheel guards
wallPiece('ind_gate_swing', { cells: 3, open: 'door', door: [0.35, 4.15] }, (g, lod, c) => {
  const x1 = 3 * CELL, a0 = 0.35, a1 = 4.15, top = Math.min(4.2, c.h - 0.8), z = lod ? F + 0.006 : F - 0.14;
  body(g, lod, c, [[a0, a1, 0, top]], { x1 }); if (!c.noLeaf) swingGate(g, c.R, a0, a1, 0.02, top, z, { lod, color: c.opt?.color });
  if (lod) return;
  if (!c.noLeaf) g.box('metal_paint', a0, 0, z - 0.04, a1, top, z - 0.03, { only: 'z', color: [0.3, 0.3, 0.3] });
  if (c.outside) { portal(g, c, a0, a1, top); if (c.ground) { apron(g, c, a0, a1, 'ramp'); guard(g, c, a0 - 0.3); guard(g, c, a1 + 0.3); } }
});
// sliding gate, 3 cells: two steel leaves hung outside the wall on a top track. They are doors of their own (doors.js 'gmetal',
// grid.js leafLook.slide): open, each runs its own width aside along the wall, under the track
const slideTop = (c) => Math.min(4.0, c.h - 0.9);
wallPiece('ind_gate_slide', { cells: 3, open: 'door', door: [0.45, 4.05], leafLook: (c) => ({ look: 'gmetal', h: Math.round((slideTop(c) + 0.1) * 100) / 100, y0: 0.04, double: true, frame: false, z: F + 0.12, zB: F + 0.2, slide: -1.85 }) }, (g, lod, c) => {
  const x1 = 3 * CELL, a0 = 0.45, a1 = 4.05, top = slideTop(c);
  body(g, lod, c, [[a0, a1, 0, top]], { x1 });
  if (c.noLeaf) { if (!lod) inF(g, () => { g.box('steel', a0 - 1.95, top + 0.28, 0.02, a1 + 1.95, top + 0.4, 0.28, { skip: 'z' }); for (const x of [a0 - 1.85, a0 - 0.6, (a0 + a1) / 2, a1 + 0.6, a1 + 1.85]) g.box('metal_dark', x - 0.04, top + 0.4, 0, x + 0.04, top + 0.6, 0.1); g.box('steel', a0 - 1.95, 0, 0.05, a1 + 1.95, 0.04, 0.26, { skip: 'yz' }); }); }   // the track (and the floor guide) the leaves run on
  else inF(g, () => slideGate(g, c.R, a0, a1, top, { lod, color: c.opt?.color }));
  if (lod) return;
  g.box('metal_dark', a0, 0, F + 0.07, a1, top, F + 0.08, { only: 'z' });
  if (c.ground) apron(g, c, a0, a1, 'ramp');
});
// roller / sectional doors, 2, 3 or 4 cells wide (3.0, 4.2, 4.8 m high at most). Closed ones are solid (the game treats them as wall);
// ind_rollup* are the same doors rolled up: an open bay with the curtain wound into the hood.
for (const [n, H] of [[2, 3.0], [3, 4.2], [4, 4.8]]) wallPiece('ind_rollup' + n, { cells: n, open: 'opening' }, (g, lod, c) => {
  const x1 = n * CELL, a0 = 0.25, a1 = x1 - 0.25, top = Math.min(H, c.h - 0.7), tc = [0.25, 0.26, 0.27];
  body(g, lod, c, [[a0, a1, 0, top]], { x1 });
  if (lod) { g.box('metal_shutter', a0, top - 0.35, F + 0.004, a1, top, F + 0.006, { only: 'Z', color: c.style.rollTint || [1.4, 1.4, 1.4] }); return; }
  g.box('metal_shutter', a0, top - 0.42, F - 0.1, a1, top, F - 0.08, { only: 'Zz', color: c.style.rollTint || [1.4, 1.4, 1.4] });      // curtain stub showing under the hood
  if (!c.outside) return; portal(g, c, a0, a1, top);
  g.box('metal_paint', a0, top - 0.32, F, a1, top, F + 0.2, { skip: 'z', color: tc }); g.box('metal_paint', a0, 0, F, a0 + 0.09, top, F + 0.07, { skip: 'zx', color: tc }); g.box('metal_paint', a1 - 0.09, 0, F, a1, top, F + 0.07, { skip: 'zX', color: tc });
  if (c.ground) apron(g, c, a0, a1, 'ramp');
});
for (const [n, H] of [[2, 3.0], [3, 4.2], [4, 4.8]]) wallPiece('ind_roll' + n, { cells: n }, (g, lod, c) => {
  const x1 = n * CELL, a0 = 0.25, a1 = x1 - 0.25, top = Math.min(H, c.h - 0.7), z = lod ? F + 0.006 : F - 0.1;
  body(g, lod, c, [[a0, a1, 0, top]], { x1 }); rollDoor(g, c.R, a0, a1, 0, top, z, { lod, lights: n > 2, color: c.style.rollTint });
  if (lod) return;
  g.box('metal_paint', a0, 0, z - 0.04, a1, top, z - 0.03, { only: 'z', color: [0.4, 0.4, 0.4] });
  if (!c.outside) return; portal(g, c, a0, a1, top);
  if (c.ground && !c.opt?.dock) { apron(g, c, a0, a1, 'ramp'); if (n > 2) { bollard(g, a0 - 0.3, F + 0.4); bollard(g, a1 + 0.3, F + 0.4); } }
});
// garage door, 2 cells: steel double doors 2.6 m wide, each garage its own faded colour
wallPiece('ind_gdoor', { cells: 2, open: 'door', door: [0.2, 2.8] }, (g, lod, c) => {
  const x1 = 2 * CELL, a0 = 0.2, a1 = 2.8, top = Math.min(2.25, c.h - 0.5), z = lod ? F + 0.006 : F - 0.08, R = c.R;
  const col = c.opt?.color || mulc(R.pick([...GATE_COLS, hex(0x5a3a28), hex(0x8a8f8a), hex(0x2f4a3a)]), R.range(1.0, 1.35));
  body(g, lod, c, [[a0, a1, 0, top]], { x1, streak: 0.5 }); if (!c.noLeaf) swingGate(g, R, a0, a1, 0.02, top, z, { lod, color: col, wicket: false, rusty: R.chance(0.35) });
  if (lod) return;
  if (!c.noLeaf) g.box('metal_paint', a0, 0, z - 0.04, a1, top, z - 0.03, { only: 'z', color: [0.3, 0.3, 0.3] });
  if (c.outside) { g.box('metal_paint', a0 - 0.06, top, F - 0.02, a1 + 0.06, top + 0.08, F + 0.03, { skip: 'z', color: mulc(col, 0.6) }); apron(g, c, a0, a1, 'slab'); }
});
// transformer kiosk door: steel double door with louvres and the warning triangle
wallPiece('ind_tpdoor', { open: 'door', door: [0.12, 1.38] }, (g, lod, c) => {
  const top = Math.min(2.3, c.h - 0.5), z = lod ? F + 0.006 : F - 0.08, dc = c.opt?.color || hex(0x6f7478);
  body(g, lod, c, [[0.12, 1.38, 0, top]], { streak: 0.6 }); if (!c.noLeaf) manDoor(g, c.R, 0.12, 1.38, 0, top, z, { lod, split: true, color: dc });
  if (lod) return;
  if (!c.noLeaf) { g.box('metal_paint', 0.12, 0, z - 0.03, 1.38, top, z - 0.02, { only: 'z', color: [0.35, 0.35, 0.35] });
    for (const a of [0.24, 0.84]) louvre(g, a, a + 0.42, top - 0.6, top - 0.15, z + 0.004, mulc(dc, 0.8)); warnSign(g, 0.45, 1.0, 0.3, z + 0.035); }
  else if (c.outside) warnSign(g, 0.75, top + 0.05, 0.25, F + 0.01);
  if (c.outside && c.ground) apron(g, c, 0.12, 1.38, 'steps');
});
// steel cabinet face of a package substation: blue (or grey) panel with a white top band, louvres, warning sign
wallPiece('ind_cab', {}, (g, lod, c) => {
  const h = c.h, white = [0.86, 0.86, 0.84]; wallSlab(g, lod, c, []);
  if (!c.outside) return; g.box('metal_paint', 0, h - 0.5, F, CELL, h, F + 0.005, { only: 'Z', color: white });
  if (lod) return; const col = c.style.extTint, f = (a, b, cc, d) => g.box('metal_paint', a, b, F, cc, d, F + 0.025, { only: 'ZxX', color: white });
  const y0 = c.style.plinthH; f(0, y0, 0.05, h - 0.5); f(CELL - 0.05, y0, CELL, h - 0.5); f(0.05, h - 0.56, CELL - 0.05, h - 0.5); g.box('metal_dark', 0.74, y0, F, 0.76, h - 0.56, F + 0.01, { only: 'Z' });
  louvre(g, 0.2, CELL - 0.2, h - 1.1, h - 0.7, F + 0.01, mulc(col, 0.8)); warnSign(g, 0.45, y0 + 1.1, 0.3, F + 0.012); g.box('steel', 0.62, y0 + 0.9, F, 0.68, y0 + 1.15, F + 0.06);
  UVO = [c.u0 || 0, c.v0 || 0]; vq(g, 'metal_paint', [[0.05, y0, F + 0.006], [CELL - 0.05, y0, F + 0.006], [CELL - 0.05, y0 + 0.35, F + 0.006], [0.05, y0 + 0.35, F + 0.006]], [mixc(col, RUST, 0.7), mixc(col, RUST, 0.5), col, col]); UVO = [0, 0];
});
// unfinished brick infill between the frame of a building site: part-built to a ragged top, sometimes with a window gap
wallPiece('ind_infill', {}, (g, lod, c) => {
  const R = c.R, S = c.style, full = c.opt?.full ?? R.chance(0.45), top = full ? c.h - 0.22 : R.range(0.5, c.h - 0.7);
  const holes = full && R.chance(0.65) ? [[0.3, 1.2, 0.85, Math.min(2.25, top - 0.15)]] : [];
  wallSlab(g, lod, c, lod ? [] : holes, { y1: top, noPlinth: true });
  if (lod) { if (holes.length) g.box('metal_dark', ...[0.3, 0.85], F + 0.004, ...[1.2, holes[0][3]], F + 0.005, { only: 'Z' }); return; }
  g.box(S.ext, 0, top - 0.01, -F, CELL, top, F, { only: 'Y', color: S.extTint });
  if (!full) { let x = 0; while (x < CELL - 0.1) { const w = Math.min(CELL - x, R.range(0.25, 0.6)), hh = R.range(-0.2, 0.18); if (hh > 0.05) g.box(S.ext, x, top, -F, x + w, top + hh, F, { skip: 'y', color: S.extTint }); x += w; } }
});

// ---------------------------------------------------------------------------------------------------------------- attachments
att('ind_lamp', {}, (g, lod, c) => { if (!lod) inF(g, () => wallLamp(g, c.opt?.x ?? CELL / 2, c.opt?.y ?? Math.min(c.h - 0.4, 3.0), 0, c.opt?.reach ?? 0.45)); });
// downpipe, one storey long: hopper on the top storey, shoe and splash stain on the ground
att('ind_pipe', {}, (g, lod, c) => {
  if (lod) return; const u = c.opt?.x ?? 0.18, b = c.bp?.base ?? 0.15, y0 = c.ground ? -b + 0.25 : 0, y1 = c.top ? c.h - 0.3 : c.h, col = c.opt?.color || [0.55, 0.57, 0.58];
  inF(g, () => {
    g.cyl('metal_paint', u, 0.14, y0, y1, 0.055, 0.055, { seg: 6, color: col }); for (let y = y0 + 1.0; y < y1 - 0.3; y += 2.0) g.box('metal_dark', u - 0.08, y, 0, u + 0.08, y + 0.05, 0.2);
    if (c.top) { g.box('metal_paint', u - 0.13, y1, 0.02, u + 0.13, y1 + 0.28, 0.3, { color: col }); g.bar('metal_paint', [u, y1 + 0.26, 0.2], [u, c.h + 0.1, 0.55], 0.05, 0.05, { seg: 5, color: col }); }
    if (c.ground) g.bar('metal_paint', [u, y0 + 0.02, 0.14], [u, -b + 0.06, 0.36], 0.055, 0.055, { seg: 6, color: mixc(col, RUST, 0.5) });
  });
});
// brick pier at x = 0 (opt.x), full storey; on the ground storey with its plinth
att('ind_pilaster', {}, (g, lod, c) => {
  if (lod) return; const S = c.style, x = c.opt?.x ?? 0, y0 = c.ground && S.plinth ? S.plinthH : 0;
  g.box(S.ext, x - 0.2, y0, F, x + 0.2, c.h, F + 0.17, { skip: lod ? 'yYz' : 'yz', color: mulc(S.extTint, 0.97), uvo: [(c.u0 || 0) + 0.3, c.v0 || 0] });
  if (y0) g.box(S.plinth, x - 0.23, 0, F, x + 0.23, y0, F + 0.22, { skip: 'yz', color: S.plinthTint });
});
att('ind_hoist', {}, (g, lod, c) => { if (!lod) inF(g, () => hoistBeam(g, c.opt?.x ?? 2.25, c.opt?.y ?? Math.min(4.2, c.h - 0.8) + 0.5, 1.7)); });
// loading dock for a 2-cell roll door on a raised floor: dock face with bumpers, rubber shelter, leveller lip, wheel guides
att('ind_dock', { cells: 2 }, (g, lod, c) => {
  const b = c.bp?.base ?? 1.2, x1 = 2 * CELL, top = Math.min(3.0, c.h - 0.7);
  inF(g, () => {
    g.box('concrete', 0.1, -b, 0, x1 - 0.1, 0, 0.3, { skip: lod ? 'yz' : 'z', color: [0.62, 0.6, 0.57] });
    g.box('rubber', 0.05, top, 0, x1 - 0.05, top + 0.55, 0.6, { skip: lod ? 'zy' : 'z' }); for (const [a, d] of [[0.05, 0.38], [x1 - 0.38, x1 - 0.05]]) g.box('rubber', a, 0, 0, d, top, 0.6, { skip: 'zyY' });
    if (lod) return;
    for (const [a, d] of [[0.05, 0.38], [x1 - 0.38, x1 - 0.05]]) g.box('frame', a + 0.12, 0.2, 0.6, d - 0.12, top - 0.2, 0.605, { only: 'Z', color: YEL });
    for (const x of [0.4, x1 - 0.4]) g.box('rubber', x - 0.14, -0.5, 0.3, x + 0.14, -0.06, 0.45, { skip: 'z' }); g.box('steel', 0.5, -0.06, 0.3, x1 - 0.5, 0, 0.55, { skip: 'z' });
    for (const x of [0.1, x1 - 0.1]) { g.bar('metal_paint', [x, -b + 0.24, 0.7], [x, -b + 0.24, 3.8], 0.06, 0.06, { seg: 5, color: YEL }); for (const z of [0.8, 3.7]) g.box('metal_paint', x - 0.04, -b, z - 0.04, x + 0.04, -b + 0.24, z + 0.04, { skip: 'y', color: YEL }); }
    UVO = [c.u0 || 0, 0]; vq(g, 'concrete', [[0.4, -b, 0.302], [x1 - 0.4, -b, 0.302], [x1 - 0.4, -0.5, 0.302], [0.4, -0.5, 0.302]], [[0.62, 0.6, 0.57], [0.62, 0.6, 0.57], [0.35, 0.33, 0.31], [0.35, 0.33, 0.31]]); UVO = [0, 0];
  });
});
// cantilevered sheet canopy on tie rods over a door or a run of docks: opt.n cells, opt.y height, opt.d depth, opt.flush (no side overhang)
att('ind_canopy', {}, (g, lod, c) => {
  const n = c.opt?.n ?? 1, y = c.opt?.y ?? 2.5, d = c.opt?.d ?? 1.1, x0 = c.opt?.flush ? 0 : -0.25, x1 = n * CELL - x0, col = c.style.band || [0.62, 0.64, 0.66], m = c.style.band ? 'ind_band' : 'metal_paint';
  inF(g, () => {
    g.box('ind_sheet', x0, y, 0, x1, y + 0.04, d, { skip: lod ? 'y' : '', color: [0.42, 0.44, 0.46] });
    if (lod) return; g.box(m, x0, y - 0.12, d - 0.06, x1, y + 0.1, d, { skip: 'y', color: col });
    for (let x = x0 + 0.1; x <= x1 - 0.05; x += Math.max(1.2, (x1 - x0 - 0.2) / Math.max(1, Math.round((x1 - x0) / 3)))) g.bar('metal_dark', [x, y + Math.min(1.0, d * 0.6), 0.01], [x, y + 0.08, d - 0.1], 0.015, 0.015, { seg: 3 });
  });
});
att('ind_sign', {}, (g, lod, c) => { const w = c.opt?.w ?? 2.8, x = c.opt?.x ?? 0.2, y = c.opt?.y ?? 3.0; inF(g, () => { signPanel(g, c.opt?.word || 'OMBOR', x, y, w, 0.035); if (!lod) g.box('metal_dark', x - 0.04, y - 0.04, 0, x + w + 0.04, y + w / 4 + 0.04, 0.03, { skip: 'z' }); }); });
att('ind_gas', {}, (g, lod, c) => { if (lod) return; const y = c.opt?.y ?? 2.8; inF(g, () => { g.bar('pipe_yellow', [0, y, 0.16], [CELL, y, 0.16], 0.035, 0.035, { seg: 5 }); g.box('metal_dark', 0.7, y - 0.1, 0, 0.76, y - 0.04, 0.2); }); });
// stove flue strapped up the wall and out past the eaves (top storey)
att('ind_flue', {}, (g, lod, c) => {
  if (lod) return; const y0 = c.ground ? 1.1 : 0, y1 = c.h + 1.8;
  inF(g, () => { g.cyl('metal_rust', 0.75, 0.32, y0, y1, 0.13, 0.13, { seg: 7, color: [0.75, 0.7, 0.66] }); g.cyl('metal_paint', 0.75, 0.32, y1 + 0.08, y1 + 0.38, 0.27, 0.02, { seg: 7, color: [0.3, 0.3, 0.3] });
    if (c.ground) g.bar('metal_rust', [0.75, y0, 0.32], [0.75, y0, -0.05], 0.13, 0.13, { seg: 7, color: [0.75, 0.7, 0.66] }); for (let y = y0 + 1.4; y < c.h; y += 1.8) g.box('metal_dark', 0.55, y, 0, 0.95, y + 0.05, 0.47);
    streak(g, c.style.ext, c.style.extTint, 0.75, y0 - 0.05, 0.8, 0.8, 0.5, null, 0.004); });
});
// overhead line entry of a transformer kiosk: bracket with three insulators
att('ind_insul', {}, (g, lod, c) => {
  if (lod) return; const y = c.h - 0.35;
  inF(g, () => { g.box('metal_dark', 0.05, y, 0, 1.45, y + 0.06, 0.45); for (let i = 0; i < 3; i++) { const x = 0.25 + i * 0.5; g.cyl('frame', x, 0.38, y + 0.06, y + 0.3, 0.06, 0.045, { seg: 6, color: [0.5, 0.3, 0.2] }); g.bar('rubber', [x, y + 0.3, 0.38], [x, y + 1.6, 1.6], 0.012, 0.012, { seg: 3 }); } });
});

// ================================================================================================================ generators
// Footprint mask -> blueprint. Toolkit: straight runs of outside edges, laying pieces along a run, switchback stair cores in either
// direction, room hints for the furnisher (bp.roomHint['level:cell'] = room programme in furnish.js), hall roofs drawn by bp.draw.
// Halls: one tall level (4.5-9 m) over the whole footprint, or, with a 2-4 storey office annex, 3.0 m levels where the hall walls
// stand H high (opt.h) on level 0 and the upper levels exist only over the annex.
const AREA = (s) => s.mask.reduce((a, v) => a + v, 0) * CELL * CELL;
const inM = (m, nx, nz, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && !!m[i + j * nx];
const byLen = (a, b) => b.n - a.n;
const wpick = (R, list) => { const tot = list.reduce((a, [, w]) => a + w, 0); let r = R() * tot; for (const [v, w] of list) { r -= w; if (r <= 0 && w > 0) return v; } return list.filter(([, w]) => w > 0).pop()[0]; };
// runs: { axis, face, line, a, n, side, reg }: edges a..a+n-1 along the grid line; reg (optional per-cell region) splits runs
function runsOf(nx, nz, m, reg) {
  const out = [], A = (i, j) => inM(m, nx, nz, i, j);
  for (const axis of [0, 1]) {
    const lines = axis ? nx : nz, len = axis ? nz : nx;
    for (let l = 0; l <= lines; l++) { let cur = null;
      for (let t = 0; t <= len; t++) {
        let f = 0, ci = 0, cj = 0;
        if (t < len) { const [pi, pj, qi, qj] = axis === 0 ? [t, l - 1, t, l] : [l - 1, t, l, t]; const a = A(pi, pj), b = A(qi, qj);
          if (a && !b) { f = 1; ci = pi; cj = pj; } else if (!a && b) { f = -1; ci = qi; cj = qj; } }
        const rg = f && reg ? reg[ci + cj * nx] : 0;
        if (cur && (f !== cur.face || rg !== cur.reg)) { cur.n = t - cur.a; out.push(cur); cur = null; }
        if (f && !cur) cur = { axis, face: f, line: l, a: t, reg: rg, side: axis === 0 ? (f > 0 ? 'front' : 'back') : (f > 0 ? 'right' : 'left') };
      } }
  }
  return out;
}
const E = (r, t) => (r.axis === 0 ? [r.a + t, r.line, 0, r.face] : [r.line, r.a + t, 1, r.face]);
const IN = (r, t) => (r.axis === 0 ? [r.a + t, r.face > 0 ? r.line - 1 : r.line] : [r.face > 0 ? r.line - 1 : r.line, r.a + t]);
const OUT = (r, t) => (r.axis === 0 ? [r.a + t, r.face > 0 ? r.line : r.line - 1] : [r.face > 0 ? r.line : r.line - 1, r.a + t]);
const STEPIN = (r) => (r.axis === 0 ? [0, -r.face] : [-r.face, 0]);
function subRuns(runs, pred) {
  const out = [];
  for (const r of runs) { let s0 = -1; for (let t = 0; t <= r.n; t++) { const ok = t < r.n && pred(r, t); if (ok && s0 < 0) s0 = t; if (!ok && s0 >= 0) { out.push({ ...r, a: r.a + s0, n: t - s0 }); s0 = -1; } } }
  return out;
}
// Lay pieces along run r of level L: items [{ p, n (cells), at (wanted start), o (opt), s (style), att: [[piece, opt, dt]], ok(t) }] go to the
// free start nearest `at`; every other edge asks fill(t, r) -> piece | [piece, opt, style, att list] | null.
function lay(L, r, items, fill, style) {
  const used = new Uint8Array(r.n), placed = [];
  for (const it of items) {
    const n = it.n || 1; if (n > r.n) continue; const a = Math.max(0, Math.min(r.n - n, Math.round(it.at ?? 0))); let ok = -1;
    for (let d = 0; d < r.n && ok < 0; d++) for (const st of d ? [a + d, a - d] : [a]) {
      if (st < 0 || st + n > r.n) continue; let f = !it.ok || it.ok(st); for (let q = st; q < st + n && f; q++) if (used[q]) f = false; if (f) { ok = st; break; } }
    if (ok < 0) continue; for (let q = ok; q < ok + n; q++) used[q] = 1; placed.push([ok, it]);
    L.walls.push([...E(r, ok), it.p, it.s ?? style, it.o]); for (const [ap, ao, dt] of it.att || []) L.att.push([...E(r, ok + (dt || 0)), ap, ao]);
  }
  for (let t = 0; t < r.n; t++) if (!used[t]) {
    let f = fill(t, r); if (!f) continue; if (!Array.isArray(f)) f = [f];
    L.walls.push([...E(r, t), f[0], f[2] ?? style, f[1]]); for (const [ap, ao] of f[3] || []) L.att.push([...E(r, t), ap, ao]);
  }
  return placed;
}
// Switchback stair core (two lanes, flights alternate, landings at both ends) inside mask m, flights along z or x. coreSpot finds the
// block nearest `near`; placeCore adds the flights for every level of bp and opens the floors above. Returns the block cells or null.
function coreSpot(m, nx, nz, len, near, bad) {
  const ok = (i, j) => inM(m, nx, nz, i, j) && !(bad && bad(i, j)); let best = null, bd = 1e9;
  for (const ax of [1, 0]) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let good = true;
    for (let d = -1; d <= len && good; d++) for (let w = 0; w < 2 && good; w++) good = ax ? ok(i + w, j + d) : ok(i + d, j + w);
    if (!good) continue;
    const cx = ax ? i + 1 : i + len / 2, cz = ax ? j + len / 2 : j + 1, dd = near ? Math.hypot(cx - near[0], cz - near[1]) : 0;
    if (dd < bd - 1e-9) { bd = dd; best = [ax, i, j]; }
  }
  return best;
}
function placeCore(bp, m, near, bad) {
  const { nx, nz } = bp, LV = bp.levels; if (LV.length < 2) return new Set();
  const len = Math.max(...LV.slice(0, -1).map((L) => stairCells(L.h))), spot = coreSpot(m, nx, nz, len, near, bad); if (!spot) return null;
  const [ax, i, j] = spot, block = new Set();
  for (let d = -1; d <= len; d++) for (let w = 0; w < 2; w++) block.add(ax ? (i + w) + (j + d) * nx : (i + d) + (j + w) * nx);
  let lane = 0, fwd = true, s = ax ? j : i;
  for (let k = 0; k < LV.length - 1; k++) {
    const n = stairCells(LV[k].h), ci = ax ? i + lane : s, cj = ax ? s : j + lane;
    LV[k].stairs.push([ci, cj, ax ? (fwd ? 1 : 3) : (fwd ? 0 : 2), n]);
    for (let d = 0; d < n; d++) { const a = ax ? ci : ci + (fwd ? d : -d), b = ax ? cj + (fwd ? d : -d) : cj; LV[k + 1].floor[a + b * nx] = 0; }
    s = fwd ? s + n - 1 : s - n + 1; lane ^= 1; fwd = !fwd;
  }
  return block;
}
function clearBlock(bp, block) {
  if (!block || !block.size) return; const nx = bp.nx, has = (i, j) => i >= 0 && j >= 0 && i < nx && block.has(i + j * nx);
  for (const L of bp.levels) L.walls = L.walls.filter(([i, j, ax, face]) => face !== 0 || !(ax === 0 ? has(i, j - 1) || has(i, j) : has(i - 1, j) || has(i, j)));
}
const hint = (bp, k, m, type) => { for (let c = 0; c < m.length; c++) if (m[c]) bp.roomHint[k + ':' + c] = type; };
// partition walls (face 0) on every edge between a cell of set A and an inside cell not in A; door on the edge nearest the middle
function enclose(L, nx, nz, mask, A, opt, doorPiece = 'door', extra = null) {
  const edges = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!A[c]) continue;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (!inM(mask, nx, nz, a, b) || A[a + b * nx]) continue;
      edges.push(di ? [di > 0 ? i + 1 : i, j, 1] : [i, dj > 0 ? j + 1 : j, 0]); } }
  if (!edges.length) return;
  const mid = Math.floor(edges.length / 2);
  edges.forEach(([i, j, ax], q) => L.walls.push([i, j, ax, 0, q === mid ? doorPiece : extra && q === (mid + 2) % edges.length ? extra : 'wall', null, opt]));
}
// vertical quad on the outside (off > 0) of a run, from y0 to y1
function faceQuad(g, mat, r, y0, y1, col, off = WT / 2) {
  const a = r.a * CELL, b = (r.a + r.n) * CELL, l = r.line * CELL + r.face * off;
  if (r.axis === 0) { if (r.face > 0) g.quad(mat, [a, y0, l], [b, y0, l], [b, y1, l], [a, y1, l], { color: col }); else g.quad(mat, [b, y0, l], [a, y0, l], [a, y1, l], [b, y1, l], { color: col }); }
  else if (r.face > 0) g.quad(mat, [l, y0, b], [l, y0, a], [l, y1, a], [l, y1, b], { color: col }); else g.quad(mat, [l, y0, a], [l, y0, b], [l, y1, b], [l, y1, a], { color: col });
}
// parapet with coping on the given runs (outer edges of a flat roof)
function parapetRuns(g, lod, runs, y, S, h = 0.7) {
  if (lod >= 2) return;
  for (const r of runs) {
    faceQuad(g, S.ext, r, y, y + h, S.extTint); if (!lod) faceQuad(g, S.int === 'ind_panel' ? S.ext : 'concrete', { ...r, face: -r.face }, y, y + h, [0.6, 0.59, 0.56], -WT / 2);
    const a = r.a * CELL - 0.05, b = (r.a + r.n) * CELL + 0.05, l = r.line * CELL;
    if (r.axis === 0) g.box(S.trim, a, y + h, l - 0.18, b, y + h + 0.07, l + 0.18, { skip: lod ? 'yzZxX' : '', color: S.trimTint }); else g.box(S.trim, l - 0.18, y + h, a, l + 0.18, y + h + 0.07, b, { skip: lod ? 'yzZxX' : '', color: S.trimTint });
  }
}
// Hall roof over mask hm, wall tops at y: 'flat' (felt, deck underside), 'gable' (low pitch, ridge along the long side, trusses inside),
// 'saw' (north-light saw-tooth: glazed vertical faces), 'arch' (barrel vault of a sheet hangar). One roof per rectangle of the mask.
const ROOF_TINTS = [[0x8b9096, 1.45], [0x9aa0a4, 1.5], [0x6f8fa8, 1.3], [0x8c4a44, 1.4], [0x6b7a6a, 1.4]].map(([h, k]) => T(h, k));
function hallRoof(g, lod, bp, hm, y, kind, S, o = {}) {
  const { nx, nz } = bp, col = o.tint || [0.9, 0.92, 0.93], mat = o.mat || 'metal_corrugated', TR = [0.34, 0.36, 0.37];
  const rs = rects(nx, nz, hm); let big = null;
  for (const [i0, j0, i1, j1] of rs) {
    const x0 = i0 * CELL, x1 = i1 * CELL, z0 = j0 * CELL, z1 = j1 * CELL, area = (x1 - x0) * (z1 - z0); if (!big || area > big.area) big = { x0, x1, z0, z1, area };
    if (kind === 'flat' || (x1 - x0 < 3 && z1 - z0 < 3)) {
      g.box('concrete_cracked', x0, y - 0.02, z0, x1, y + 0.03, z1, { only: 'Y', color: FELT });
      if (lod < 2) g.box('ind_soffit', x0, y - 0.35, z0, x1, y - 0.34, z1, { only: 'y', color: [0.75, 0.75, 0.73] });
      continue;
    }
    const along = x1 - x0 >= z1 - z0;
    g.push(along ? M.translate(0, 0, 0) : M.mul(M.translate(x0 + x1, 0, 0), M.rotY(-Math.PI / 2)));
    const A0 = along ? x0 : z0, A1 = along ? x1 : z1, B0 = along ? z0 : x0, B1 = along ? z1 : x1, span = B1 - B0, bm = (B0 + B1) / 2;
    const q = (a, b, c, d, m = mat, cc = col) => { g.quad(m, a, b, c, d, { color: cc }); if (lod < 1) g.quad('ind_soffit', d, c, b, a, { color: [0.62, 0.62, 0.6] }); };
    const truss = (a, top) => { if (lod) return; g.bar('metal_paint', [a, y - 0.35, B0 + 0.15], [a, y - 0.35, B1 - 0.15], 0.05, 0.05, { seg: 3, color: TR });
      for (const [p, s] of [[B0 + 0.15, 1], [B1 - 0.15, -1]]) { g.bar('metal_paint', [a, y - 0.3, p], [a, top(bm) - 0.15, bm], 0.05, 0.05, { seg: 3, color: TR });
        for (const f of [0.33, 0.66]) { const b = p + (bm - p) * f; g.bar('metal_paint', [a, y - 0.35, b], [a, top(b) - 0.12, b + s * 0.6], 0.025, 0.025, { seg: 3, color: TR }); } } };
    if (kind === 'gable') {
      const p = o.pitch ?? 0.14, rise = span / 2 * p, ov = 0.3, yb = y - ov * p, top = y + rise, ga = 0.2;
      q([A0 - ga, yb, B1 + ov], [A1 + ga, yb, B1 + ov], [A1 + ga, top, bm], [A0 - ga, top, bm]); q([A1 + ga, yb, B0 - ov], [A0 - ga, yb, B0 - ov], [A0 - ga, top, bm], [A1 + ga, top, bm]);
      for (const a of [A0, A1]) g.tri(S.ext, [a, y, B1], [a, y, B0], [a, top - 0.03, bm], { color: S.extTint, double: true });
      if (!lod) { for (let a = A0 + 3; a < A1 - 1; a += 6) truss(a, (b) => top - Math.abs(b - bm) * p);
        for (const b of [B0 - ov, B1 + ov - 0.12]) g.box('metal_paint', A0 - ga, yb - 0.14, b, A1 + ga, yb, b + 0.12, { color: [0.55, 0.56, 0.57] }); }
    } else if (kind === 'saw') {
      const nT = Math.max(1, Math.round(span / 4.5)), w = span / nT, hs = Math.min(2.0, w * 0.45);
      for (let t = 0; t < nT; t++) {
        const bA = B0 + t * w, bB = bA + w;
        q([A0, y, bB], [A1, y, bB], [A1, y + hs, bA], [A0, y + hs, bA]);
        g.quad('ind_glass', [A1, y, bA], [A0, y, bA], [A0, y + hs, bA], [A1, y + hs, bA], { color: [1.2, 1.25, 1.25], double: lod < 1 });
        for (const a of [A0, A1]) g.tri(S.ext, [a, y, bA], [a, y + hs, bA], [a, y, bB], { color: S.extTint, double: true });
        if (!lod) { for (let a = A0 + 1.5; a < A1 - 0.2; a += 1.5) g.box('metal_paint', a - 0.03, y, bA - 0.04, a + 0.03, y + hs, bA + 0.02, { color: STEEL_COLS[0] });
          g.box('metal_paint', A0, y - 0.3, bA - 0.15, A1, y, bA + 0.15, { color: TR }); }
      }
    } else {                                                                                   // arch
      const nS = lod ? 4 : 8, rise = Math.min(4, span * 0.2), P = [];
      for (let k = 0; k <= nS; k++) { const th = Math.PI * k / nS; P.push([bm - span / 2 * Math.cos(th) * 1.02, y + rise * Math.sin(th)]); }
      for (let k = 0; k < nS; k++) { const [b0, y0] = P[k], [b1, y1] = P[k + 1]; q([A1 + 0.15, y0, b0], [A0 - 0.15, y0, b0], [A0 - 0.15, y1, b1], [A1 + 0.15, y1, b1]); }
      for (const a of [A0, A1]) for (let k = 0; k < nS; k++) g.tri(S.ext, [a, y, bm], [a, P[k][1], P[k][0]], [a, P[k + 1][1], P[k + 1][0]], { color: S.extTint, double: true });
      if (!lod) for (let a = A0 + 3; a < A1 - 1; a += 6) for (let k = 0; k < nS; k++) g.bar('metal_paint', [a, P[k][1] - 0.15, P[k][0]], [a, P[k + 1][1] - 0.15, P[k + 1][0]], 0.05, 0.05, { seg: 3, color: TR });
    }
    g.pop();
  }
  return big;
}
// overhead travelling crane on the long walls of the biggest roof rectangle (production halls 7.5 m and up)
function crane(g, b, y, R) {
  const along = b.x1 - b.x0 >= b.z1 - b.z0, Y = [0.85, 0.66, 0.1], yr = y - 1.7, s = R.range(0.25, 0.75);
  const rail = (p0, p1) => g.box('metal_paint', ...p0, ...p1, { color: [0.3, 0.3, 0.3] });
  if (along) { for (const z of [b.z0 + 0.35, b.z1 - 0.55]) rail([b.x0, yr - 0.3, z], [b.x1, yr, z + 0.2]); const x = b.x0 + (b.x1 - b.x0) * s;
    g.box('metal_paint', x - 0.35, yr, b.z0 + 0.3, x + 0.35, yr + 0.8, b.z1 - 0.3, { color: Y }); g.box('metal_paint', x - 0.5, yr - 0.5, b.z0 + (b.z1 - b.z0) * 0.4, x + 0.5, yr, b.z0 + (b.z1 - b.z0) * 0.4 + 1.0, { color: [0.3, 0.32, 0.34] });
    g.bar('metal_dark', [x, yr - 0.5, b.z0 + (b.z1 - b.z0) * 0.4 + 0.5], [x, yr - 3.2, b.z0 + (b.z1 - b.z0) * 0.4 + 0.5], 0.02, 0.02, { seg: 3 }); }
  else { for (const x of [b.x0 + 0.35, b.x1 - 0.55]) rail([x, yr - 0.3, b.z0], [x + 0.2, yr, b.z1]); const z = b.z0 + (b.z1 - b.z0) * s;
    g.box('metal_paint', b.x0 + 0.3, yr, z - 0.35, b.x1 - 0.3, yr + 0.8, z + 0.35, { color: Y }); g.box('metal_paint', b.x0 + (b.x1 - b.x0) * 0.4, yr - 0.5, z - 0.5, b.x0 + (b.x1 - b.x0) * 0.4 + 1.0, yr, z + 0.5, { color: [0.3, 0.32, 0.34] });
    g.bar('metal_dark', [b.x0 + (b.x1 - b.x0) * 0.4 + 0.5, yr - 0.5, z], [b.x0 + (b.x1 - b.x0) * 0.4 + 0.5, yr - 3.2, z], 0.02, 0.02, { seg: 3 }); }
}
// steel flue stack from the roof: banded top, guy wires
function flue(g, lod, x, z, y, h, r) {
  g.cyl('metal_paint', x, z, y - 0.3, y + h, r, r * 0.92, { seg: lod ? 6 : 10, color: [0.62, 0.63, 0.62] }); if (lod >= 2) return;
  for (const [a, c] of [[0.88, [0.62, 0.12, 0.08]], [0.94, [0.9, 0.88, 0.84]]]) g.cyl('metal_paint', x, z, y + h * a, y + h * (a + 0.06), r * 0.95, r * 0.93, { seg: lod ? 6 : 10, color: c });
  if (lod) return; for (const t of [0, 2.1, 4.2]) g.bar('metal_dark', [x, y + h * 0.65, z], [x + Math.cos(t) * h * 0.4, y, z + Math.sin(t) * h * 0.4], 0.01, 0.01, { seg: 3 });
  g.box('metal_paint', x - r * 1.4, y + h * 0.6, z - r * 1.4, x + r * 1.4, y + h * 0.6 + 0.08, z + r * 1.4, { color: [0.4, 0.4, 0.4] });
}
const roofVents = (g, lod, hm, nx, y, R, n) => { if (lod >= 2) return; const cs = []; for (let c = 0; c < hm.length; c++) if (hm[c]) cs.push(c); for (let k = 0; k < n && cs.length; k++) { const c = R.pick(cs), i = c % nx, j = (c - i) / nx; roofVent(g, (i + 0.5) * CELL, (j + 0.5) * CELL, y + 0.1, R.range(0.25, 0.4), R.range(0.6, 1.1), lod); } };

// ---------------------------------------------------------------------------------------------------------------- halls and warehouses
const SKINS = {
  panel: ['ind_panel_grey', 'ind_panel_cream', 'ind_panel_white', 'ind_panel_grey'],
  brick: ['ind_brick', 'ind_brick_b'],
  sand: ['ind_sand_grey', 'ind_sand_blue', 'ind_sand_grey', 'ind_sand_blue', 'ind_sand_red', 'ind_sand_green', 'ind_sand_orange'],
  metal: ['ind_metal_green', 'ind_metal_blue', 'ind_metal_grey', 'ind_metal_grey'],
  plaster: ['ind_plaster_cream', 'ind_plaster_ochre', 'ind_plaster_grey', 'ind_white'],
  two: ['ind_two_green', 'ind_two_green', 'ind_two_dkgreen', 'ind_two_blue'],
};
const ANNEX_STYLE = { two: ['ind_plaster_grey', 'ind_white', 'ind_plaster_cream'], panel: ['ind_panel_white', 'ind_white', 'ind_brick'], brick: ['ind_brick', 'ind_brick_b', 'ind_plaster_cream'], sand: ['ind_white', 'ind_plaster_grey', 'ind_white'], metal: ['ind_block', 'ind_white'], plaster: ['ind_plaster_cream', 'ind_white'] };
function connected(m, nx, nz) {
  let c0 = m.findIndex((v) => v); if (c0 < 0) return false; const seen = new Uint8Array(m.length), q = [c0]; seen[c0] = 1; let n = 1;
  while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (!inM(m, nx, nz, a, b) || seen[a + b * nx]) continue; seen[a + b * nx] = 1; n++; q.push(a + b * nx); } }
  return n === m.reduce((a, v) => a + (v ? 1 : 0), 0);
}
function components(m, nx, nz) {
  const id = new Int32Array(m.length).fill(-1), out = [];
  for (let c0 = 0; c0 < m.length; c0++) { if (!m[c0] || id[c0] >= 0) continue; const cm = new Uint8Array(m.length), q = [c0]; id[c0] = out.length; cm[c0] = 1; let n = 1;
    while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (!inM(m, nx, nz, a, b) || id[a + b * nx] >= 0) continue; id[a + b * nx] = out.length; cm[a + b * nx] = 1; n++; q.push(a + b * nx); } }
    out.push({ m: cm, n }); }
  return out;
}
// Multi-storey blueprint over a footprint that may fall apart into pieces: every piece that can hold a stair core rises to all levels,
// the others stay one storey ('low'). Sets the floors and the cores; returns { up, low, block }.
function stackCores(bp, mask) {
  const { nx, nz } = bp, up = new Uint8Array(nx * nz), low = new Uint8Array(nx * nz), block = new Set(), comps = components(mask, nx, nz);
  for (const c of comps) { const ok = bp.levels.length > 1 && c.n >= 10 && coreSpot(c.m, nx, nz, 3, null, null); for (let q = 0; q < c.m.length; q++) if (c.m[q]) (ok ? up : low)[q] = 1; c.ok = ok; }
  bp.levels[0].floor.set(mask); for (let k = 1; k < bp.levels.length; k++) bp.levels[k].floor.set(up);
  for (const c of comps) if (c.ok) { let cx = 0, cz = 0; for (let q = 0; q < c.m.length; q++) if (c.m[q]) { cx += q % nx; cz += Math.floor(q / nx); } const b = placeCore(bp, c.m, [cx / c.n, cz / c.n], null); if (b) for (const v of b) block.add(v); }
  return { up, low, block };
}
// office annex: a band of 4-6 cells along the street side or at one end, with room for a stair core and leaving most of the hall
function pickAnnex(s, R) {
  const { nx, nz, mask } = s, tot = mask.reduce((a, v) => a + v, 0);
  const bands = [(i, j) => j >= nz - 4, (i, j) => j >= nz - 5, (i, j) => i < 4, (i, j) => i < 5, (i, j) => i >= nx - 5, (i, j) => i >= nx - 4, (i, j) => i < 6, (i, j) => i >= nx - 6];
  const k0 = R.int(0, bands.length - 1);
  for (let q = 0; q < bands.length; q++) {
    const band = bands[(k0 + q) % bands.length], am = new Uint8Array(nx * nz); let n = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (mask[i + j * nx] && band(i, j)) { am[i + j * nx] = 1; n++; }
    if (n < 16 || n > tot * 0.45) continue;
    if (!connected(am, nx, nz)) continue;
    if (!coreSpot(am, nx, nz, 3, null, null)) continue;
    return { mask: am, n };
  }
  return null;
}
function genHall(s, prog) {
  const R = RNG((s.seed ^ 0x1d57a1) >>> 0), area = AREA(s), { nx, nz, mask } = s;
  if (Math.min(nx, nz) < 3 || area < 60) return null;
  const skin = prog === 'boiler' ? wpick(R, [['brick', 5], ['plaster', 3], ['panel', 2]])
    : prog === 'store' ? wpick(R, [['sand', 4], ['two', 4], ['panel', 2], ['metal', area < 1500 ? 2 : 0.5], ['brick', 1]])
    : wpick(R, [['two', 5], ['panel', area > 800 ? 2.5 : 1], ['brick', 3], ['sand', 2], ['metal', area < 1200 ? 1.5 : 0.3], ['plaster', area < 800 ? 2 : 0.3]]);
  const style = R.pick(SKINS[skin]), S = STYLES[style];
  let H = prog === 'boiler' ? R.pick([6, 7.5]) : area < 300 ? 4.5 : area < 1200 ? R.pick([4.5, 6, 6]) : area < 4000 ? R.pick([6, 7.5, 7.5, 9]) : R.pick([7.5, 9, 9]);
  if (skin === 'two') H = Math.max(H, 7.5);
  const ann = prog !== 'boiler' && area >= 450 && R.chance(prog === 'store' ? 0.35 : 0.5) ? pickAnnex(s, R) : null;
  let bp, n = 1;
  if (ann) { H = H <= 6 ? 6 : 9; n = Math.min(4, H / 3 + (R.chance(0.35) ? 1 : 0)); bp = newBlueprint(nx, nz, style, n, 3.0); }
  else bp = newBlueprint(nx, nz, style, 1, H);
  bp.seed = s.seed; bp.roomHint = {}; bp.roof = { type: 'flat', parapet: true }; bp.roofMask = ann ? ann.mask : new Uint8Array(nx * nz);
  const L0 = bp.levels[0]; L0.floor.set(mask); for (let k = 1; k < n; k++) bp.levels[k].floor.set(ann.mask);
  const hm = ann ? mask.map((v, c) => (v && !ann.mask[c] ? 1 : 0)) : Uint8Array.from(mask);
  const dock = prog === 'store' && !ann && area >= 600 && (skin === 'sand' || skin === 'panel') && R.chance(0.5); if (dock) bp.base = 1.2;
  const roofKind = prog === 'boiler' ? 'flat' : skin === 'two' ? 'gable' : skin === 'panel' ? wpick(R, [['flat', 4], ['gable', 4], ['saw', area > 1500 && prog === 'work' ? 1 : 0]])
    : skin === 'brick' ? wpick(R, [['gable', 6], ['flat', 3], ['saw', area > 1200 && prog === 'work' ? 0.6 : 0]]) : skin === 'sand' ? wpick(R, [['gable', 8], ['flat', 2]])
    : skin === 'metal' ? wpick(R, [['gable', 5], ['arch', area > 200 ? 1.2 : 0]]) : wpick(R, [['gable', 5], ['flat', 5]]);
  let roofK = roofKind; { const rs = rects(nx, nz, hm), tot = hm.reduce((q, v) => q + v, 0), big = Math.max(...rs.map(([a, b, c, d]) => (c - a) * (d - b)));
    if (roofK !== 'flat' && (rs.length > 6 || big < tot * 0.55)) roofK = 'flat'; }            // ragged outlines: one flat roof, not a field of little ridges
  const ho = ann ? { h: H } : undefined, oh = (o) => (ho || o ? { ...(ho || {}), ...(o || {}) } : undefined);
  // ---- hall walls (level 0, H high)
  const reg = ann ? mask.map((v, c) => (ann.mask[c] ? 2 : v ? 1 : 0)) : null;
  const runs = runsOf(nx, nz, mask, reg), hallRuns = runs.filter((r) => !ann || r.reg === 1);
  const fronts = hallRuns.filter((r) => r.side === 'front').sort(byLen);
  const main = fronts[0] && fronts[0].n >= 3 ? fronts[0] : hallRuns.slice().sort(byLen)[0];
  const GATES = prog === 'boiler' ? [['ind_gate_swing', 3]] : skin === 'sand' ? [['ind_roll4', 4], ['ind_roll3', 3], ['ind_rollup4', 4], ['ind_rollup3', 3]]
    : skin === 'metal' ? [['ind_gate_swing', 3], ['ind_rollup3', 3]] : skin === 'panel' ? [['ind_gate_swing', 3], ['ind_roll4', 4], ['ind_roll3', 3], ['ind_rollup4', 4]]
    : [['ind_gate_swing', 3], ['ind_roll3', 3], ['ind_rollup3', 3]];
  const G1 = R.pick(GATES);
  const gateFor = (len) => (G1[1] <= len - (len > 4 ? 1 : 0) ? G1 : GATES.find(([, c]) => c <= len - 1) || (len >= 3 ? [R.chance(0.5) ? 'ind_roll2' : 'ind_rollup2', 2] : null));
  const gTop = (p) => Math.min(p === 'ind_gate_swing' ? 4.2 : p.endsWith('2') ? 3.0 : p.endsWith('3') ? 4.2 : 4.8, H - (p === 'ind_gate_swing' ? 0.8 : 0.7));
  const gateItem = (G, at) => ({ p: G[0], n: G[1], at, o: oh(), att: [['ind_lamp', { x: G[1] * CELL / 2, y: Math.min(gTop(G[0]) + 0.55, (ann ? 3 : H) - 0.3) }]] });
  const doorItem = (at) => ({ p: 'ind_door', at, o: oh(), att: [['ind_canopy', { n: 1, y: 2.45, d: 1.0 }], ['ind_lamp', { y: 2.75, x: 1.2, reach: 0.4 }]] });
  const winMode = skin === 'two' ? 'high' : skin === 'panel' ? R.pick(['band', 'high', 'low']) : skin === 'sand' ? R.pick(['none', 'high', 'high']) : skin === 'metal' ? R.pick(['none', 'high']) : 'tall';
  const bay = winMode === 'tall' ? 3 : 4, pil = S.pilaster && !ann;
  const hallFill = (t, r) => {
    const back = r.side === 'back', pipe = !ann && roofK !== 'flat' && r.n >= 6 && (t === 0 || t === r.n - 1) ? [['ind_pipe', { x: t === 0 ? 0.25 : CELL - 0.25 }]] : null;
    if (t % bay === 0 || (back && R.chance(0.35))) return ['ind_wall', ho, null, pil && t % bay === 0 ? [['ind_pilaster', {}]] : pipe];
    if (winMode === 'tall') return ['ind_win_tall', ho];
    if (winMode === 'none') return [t % 7 === 3 && r.n > 6 ? 'ind_louvre' : 'ind_wall', ho, null, pipe];
    if (winMode === 'high') return ['ind_win_high', ho];
    return [H < 5.4 || winMode === 'band' ? 'ind_win_band' : 'ind_win_low', ho];
  };
  const gas = skin !== 'sand' && R.chance(0.45);
  for (const r of hallRuns) {
    const items = [];
    if (r === main) {
      if (dock) { const nd = Math.min(6, Math.max(1, Math.floor((r.n - 2) / 4))); for (let q = 0; q < nd; q++) items.push({ p: 'ind_roll2', n: 2, at: 2 + q * 4, o: { dock: true }, att: [['ind_dock', {}], ['ind_canopy', { n: 2, y: 3.35, d: 1.6 }]] }); items.unshift(doorItem(0)); }
      else { const G = gateFor(r.n), ng = G ? Math.max(1, Math.floor(r.n / (prog === 'store' ? 10 : 16))) : 0;
        for (let q = 0; q < ng; q++) { const at = (q + 0.5) * r.n / ng - G[1] / 2; items.push(gateItem(G, at)); }
        items.push(doorItem(ng ? (0.5 * r.n / ng) + G[1] / 2 + 1 : r.n / 2)); }
    } else if ((r.side === 'left' || r.side === 'right') && r.n >= 5 && R.chance(prog === 'store' ? 0.3 : 0.45)) { const G = gateFor(r.n); if (G) items.push(gateItem(G, r.n / 2 - G[1] / 2)); }
    else if (r.side === 'back' && r.n >= 3 && R.chance(0.5)) items.push({ p: 'ind_door', at: R.int(1, r.n - 2), o: oh() });
    const placed = lay(L0, r, items, hallFill, style);
    if (gas && (r === main || r.side === 'front') && r.n >= 3) { const busy = new Set(); for (const [st, it] of placed) for (let q = st; q < st + (it.n || 1); q++) busy.add(q); for (let t = 0; t < r.n; t++) if (!busy.has(t)) L0.att.push([...E(r, t), 'ind_gas', { y: 3.8 }]); }
  }
  if (!ann && prog !== 'store' && R.chance(0.5)) { const sr = (fronts[0] || main); L0.att.push([...E(sr, 0), 'ind_sign', { word: prog === 'boiler' ? 'KIRISH' : R.pick(['USTAXONA', 'OMBOR', 'QURILISH MOLLARI']), w: Math.min(3.2, sr.n * CELL - 0.4), x: 0.2, y: H - 1.1 }]); }
  if (!ann && prog === 'store' && R.chance(0.5)) L0.att.push([...E(main, 0), 'ind_sign', { word: 'OMBOR', w: Math.min(3.2, main.n * CELL - 0.4), x: 0.2, y: H - 1.1 }]);
  const hallType = prog === 'store' ? 'store' : prog === 'boiler' ? 'boiler' : R.pick(['workshop', 'machine', 'machine']);
  hint(bp, 0, hm, hallType);
  // ---- office annex (case B) or office cabin inside the hall (case A)
  let cabin = null;
  if (ann) {
    const as = R.pick(ANNEX_STYLE[skin]), am = ann.mask, annRuns = runs.filter((r) => r.reg === 2);
    let cx = 0, cz = 0; for (let c = 0; c < am.length; c++) if (am[c]) { cx += c % nx; cz += Math.floor(c / nx); } cx /= ann.n; cz /= ann.n;
    const block = placeCore(bp, am, [cx, cz], null) || new Set();
    const ent = annRuns.filter((r) => r.side === 'front').sort(byLen)[0] || annRuns.slice().sort(byLen)[0];
    const okDoor = (r) => (t) => { const [i, j] = IN(r, t); return !block.has(i + j * nx); };
    const ribbon = as.startsWith('ind_panel') && R.chance(0.6);
    for (let k = 0; k < n; k++) {
      const L = bp.levels[k], yk = k * 3.0, rr = k === 0 ? annRuns : runsOf(nx, nz, am);
      for (const r of rr) {
        const items = k === 0 && r === ent ? [{ p: R.chance(0.6) ? 'door_glass' : 'door', at: r.n / 2, ok: okDoor(r), att: [['canopy', null]] }] : [];
        lay(L, r, items, (t) => {
          const o = OUT(r, t), toHall = inM(mask, nx, nz, ...o);
          if (toHall && yk < H) return k === 0 ? null : [R.chance(0.3) ? 'win' : 'wall', null, 'ind_white'];
          const w = ribbon ? 'win_band' : (t % 3 === 2 ? 'wall' : 'win');
          return [w, null, as, k > 0 && w === 'win' && R.chance(0.12) ? [['ac', null]] : null];
        }, as);
      }
      partition(L, nx, nz, am, R, { span: 4 });
      if (k === 0) enclose(L, nx, nz, mask, am, null, 'door');
      hint(bp, k, am, 'office');
    }
    clearBlock(bp, block);
    let q = 0; for (let c = 0; c < am.length && q < 4; c++) if (am[c] && !block.has(c)) { bp.roomHint['0:' + c] = 'locker'; q++; }
  } else if (prog !== 'store' || R.chance(0.6)) {
    // a corner of 2-3 x 2-3 cells against the back or a side wall, partitioned to 3.0 m with a ceiling
    const cw = R.int(2, 3), cd = R.int(2, 3), C = new Uint8Array(nx * nz);
    outer: for (const [i0, j0] of [[0, 0], [nx - cw, 0], [0, nz - cd], [nx - cw, nz - cd]].concat(Array.from({ length: 40 }, () => [R.int(0, nx - cw), R.int(0, nz - cd)]))) {
      let ok = true; for (let j = j0; j < j0 + cd && ok; j++) for (let i = i0; i < i0 + cw && ok; i++) ok = inM(hm, nx, nz, i, j);
      let touch = false; for (let j = j0; j < j0 + cd; j++) for (let i = i0; i < i0 + cw; i++) for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (!inM(mask, nx, nz, a, b)) touch = true;
      let rest = 0; for (let c = 0; c < hm.length; c++) rest += hm[c]; if (!ok || !touch || rest - cw * cd < 12) continue;
      for (let j = j0; j < j0 + cd; j++) for (let i = i0; i < i0 + cw; i++) C[i + j * nx] = 1; cabin = [i0, j0, i0 + cw, j0 + cd]; break outer;
    }
    if (cabin) { enclose(L0, nx, nz, mask, C, { h: 3.0 }, 'door', 'win'); hint(bp, 0, C, prog === 'boiler' && R.chance(0.5) ? 'locker' : 'office'); }
  }
  // ---- roof, interior steel, flues
  const yTop = bp.base + H, y3 = bp.base + 3.0, tint = R.pick(ROOF_TINTS), pitch = R.range(0.14, 0.21);
  const outer = subRuns(runsOf(nx, nz, hm), (r, t) => !inM(mask, nx, nz, ...OUT(r, t)));
  const nflue = prog === 'boiler' ? R.int(1, 3) : 0, flues = [];
  if (nflue) { const back = []; for (let c = 0; c < hm.length; c++) if (hm[c]) back.push(c); back.sort((a, b) => Math.floor(a / nx) - Math.floor(b / nx)); for (let k = 0; k < nflue && back.length; k++) { const c = back[Math.min(back.length - 1, k * 3)]; flues.push([(c % nx + 0.5) * CELL, (Math.floor(c / nx) + 0.5) * CELL, R.range(9, 18), R.range(0.3, 0.55)]); } }
  bp.info = { skin, style, roof: roofK, annex: !!ann, H, dock };
  const RD = RNG((s.seed ^ 0x7a11) >>> 0), craneOn = prog === 'work' && H >= 7.5 && RD.chance(0.6), nv = Math.min(8, Math.round(area / 400));
  bp.draw = (g, lod) => {
    const R2 = RNG((s.seed ^ 0x51) >>> 0);
    if (ann && lod >= 2) for (const r of outer) faceQuad(g, S.ext, r, y3, yTop, S.extTint);
    const big = hallRoof(g, lod, bp, hm, yTop, roofK, S, { tint, pitch });
    if (roofK === 'flat') parapetRuns(g, lod, outer, yTop, S);
    if (cabin && lod < 2) { const [i0, j0, i1, j1] = cabin; g.box('concrete', i0 * CELL, bp.base + 3.0, j0 * CELL, i1 * CELL, bp.base + 3.16, j1 * CELL, { skip: lod ? 'xXzZ' : '', color: [0.7, 0.69, 0.66] }); }
    if (!lod && craneOn && big) crane(g, big, yTop, R2);
    if (roofK === 'flat' || roofK === 'saw') roofVents(g, lod, hm, nx, yTop, R2, nv);
    for (const [x, z, h, r] of flues) flue(g, lod, x, z, yTop, h, r);
  };
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- workshops, car services, car washes
const WS_STYLES = {
  wash: ['ind_sand_blue', 'ind_sand_grey', 'ind_white', 'ind_plaster_cream', 'ind_sand_red'],
  auto: ['ind_white', 'ind_plaster_cream', 'ind_plaster_grey', 'ind_sand_grey', 'ind_sand_blue', 'ind_brick', 'ind_block'],
  ws: ['ind_brick', 'ind_brick_b', 'ind_plaster_cream', 'ind_plaster_ochre', 'ind_plaster_grey', 'ind_block', 'ind_white'],
};
function genWs(s, mode) {
  const R = RNG((s.seed ^ 0x5e1f0) >>> 0), area = AREA(s), { nx, nz, mask } = s;
  if (area < 30) return null;
  const style = R.pick(WS_STYLES[mode]), H = area < 70 || Math.min(nx, nz) < 3 ? 3.0 : 4.5;
  const bp = newBlueprint(nx, nz, style, 1, H); bp.seed = s.seed; bp.roomHint = {}; const L0 = bp.levels[0]; L0.floor.set(mask);
  const runs = runsOf(nx, nz, mask), fronts = runs.filter((r) => r.side === 'front').sort(byLen);
  const main = fronts[0] && fronts[0].n >= 2 ? fronts[0] : runs.slice().sort(byLen)[0];
  // office strip: the last 2 cells of the main run, as deep as 4 cells
  const off = new Uint8Array(nx * nz), oc = main.n >= 5 ? 2 : 0, [si, sj] = STEPIN(main);
  for (let t = main.n - oc; t < main.n; t++) { let [i, j] = IN(main, t); for (let d = 0; d < 4 && inM(mask, nx, nz, i, j); d++, i += si, j += sj) off[i + j * nx] = 1; }
  const bays = [], items = [], avail = main.n - oc, bw = mode === 'ws' ? R.pick([2, 3]) : 3;
  const shut = mode === 'wash' ? 'ind_rollup' : mode === 'auto' ? (R.chance(0.6) ? 'ind_rollup' : 'ind_roll') : R.chance(0.3) ? 'ind_rollup' : 'ind_roll';
  if (H < 4.5 || avail < bw) { items.push({ p: avail >= 2 && H >= 3 ? 'ind_rollup2' : 'ind_door', n: avail >= 2 ? 2 : 1, at: 0 }); bays.push(0); }
  else for (let t = 0; t + bw <= avail; t += bw + 1) { items.push({ p: shut + bw, n: bw, at: t, att: [['ind_lamp', { x: bw * CELL / 2, y: Math.min(4.2, H - 0.7) + 0.3 }]] }); bays.push(t); }
  if (oc) { items.push({ p: mode === 'ws' ? 'ind_door' : 'door_glass', at: main.n - oc }); items.push({ p: 'win', at: main.n - 1 }); }
  else if (mode !== 'ws' || !items.some((it) => it.p === 'ind_door')) items.push({ p: 'ind_door', at: main.n - 1 });
  lay(L0, main, items, () => 'ind_wall', style);
  for (const r of runs) if (r !== main) lay(L0, r, r.side === 'back' && r.n >= 3 && R.chance(0.4) ? [{ p: 'ind_door', at: R.int(1, r.n - 2) }] : [],
    (t) => { const [i, j] = IN(r, t); return off[i + j * nx] ? 'win' : t % 3 === 1 && R.chance(0.6) ? (H > 3 ? 'ind_win_high' : 'win_small') : 'ind_wall'; }, style);
  if (oc) enclose(L0, nx, nz, mask, off, null, 'door');
  if (mode === 'wash') for (const t0 of bays.slice(1)) {          // partitions between wash bays, from the front inward
    let [i, j] = IN(main, t0 - 1); const [ni, nj] = IN(main, t0);
    for (let d = 0; d < 12 && inM(mask, nx, nz, i, j) && inM(mask, nx, nz, i + ni - IN(main, t0 - 1)[0], j + nj - IN(main, t0 - 1)[1]); d++, i += si, j += sj) {
      const a = i + (ni - IN(main, t0 - 1)[0]), b = j + (nj - IN(main, t0 - 1)[1]); if (off[i + j * nx] || off[a + b * nx]) break;
      L0.walls.push(main.axis === 0 ? [Math.max(i, a), j, 1, 0, 'ind_wall'] : [i, Math.max(j, b), 0, 0, 'ind_wall']);
    }
  }
  const word = mode === 'wash' ? 'MOYKA' : mode === 'auto' ? R.pick(['AVTOSERVIS', 'AVTOSERVIS', 'SHINA', 'AVTO QISMLAR']) : R.pick(['USTAXONA', 'USTAXONA', 'OMBOR']);
  if (mode !== 'ws' || R.chance(0.5)) { const w = Math.min(4.4, main.n * CELL - 0.4); L0.att.push([...E(main, 0), 'ind_sign', { word, w, x: 0.2, y: H + 0.05 }]); }
  hint(bp, 0, mask, mode === 'wash' ? 'wash' : mode === 'auto' ? 'carshop' : R.pick(['workshop', 'machine', 'store'])); hint(bp, 0, off, 'office');
  const flat = R.chance(0.65), S = STYLES[style];
  if (flat) { bp.roof = { type: 'flat', parapet: true }; bp.roofMask = mask; }
  else { bp.roof = { type: 'flat', parapet: false }; bp.roofMask = new Uint8Array(nx * nz); const tint = R.pick(ROOF_TINTS), p = R.range(0.1, 0.2); bp.draw = (g, lod) => hallRoof(g, lod, bp, mask, bp.base + H, 'gable', S, { tint, pitch: p }); }
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- garage rows
// Lock-up garages 3.0 m wide: steel double doors on the long sides, back-to-back rows in deep footprints; every cell belongs to a box.
function genGarage(s) {
  const R = RNG((s.seed ^ 0x6a4a6e) >>> 0), { nx, nz, mask } = s, area = AREA(s);
  if (area < 9 || Math.max(nx, nz) < 2 || Math.min(nx, nz) > 14) return null;      // deeper than 21 m: a shed hall, not a garage row
  if (s.struct === 'INDUSTRIAL' && !(Math.min(nx, nz) >= 3 && Math.min(nx, nz) <= 9 && Math.max(nx, nz) >= 3 * Math.min(nx, nz))) return null;
  if (s.struct === 'SMALL' && area > 30 && area < 160 && Math.max(nx, nz) < 2 * Math.min(nx, nz) && R.chance(0.5)) return null;     // squarish: a shed more often
  const style = R.pick(['ind_brick', 'ind_brick_b', 'ind_block', 'ind_plaster_grey', 'ind_white', 'ind_white', 'ind_plaster_cream']);
  const bp = newBlueprint(nx, nz, style, 1, 3.0); bp.seed = s.seed; bp.roomHint = {}; const L0 = bp.levels[0]; L0.floor.set(mask);
  bp.roof = { type: 'flat', parapet: false }; bp.roofMask = mask;
  const runs = runsOf(nx, nz, mask), ax = nx >= nz ? 0 : 1, own = new Int32Array(nx * nz).fill(-1), plan = runs.map((r) => new Array(r.n).fill(null));
  let nb = 0;
  const colLen = (r, t) => { let [i, j] = IN(r, t), d = 0; const [si, sj] = STEPIN(r); while (inM(mask, nx, nz, i, j)) { d++; i += si; j += sj; } return d; };
  for (const pass of [1, -1]) runs.forEach((r, ri) => {
    if (r.axis !== ax || r.face !== pass) return; const [si, sj] = STEPIN(r);
    for (let t = 0; t + 1 < r.n; t += 2) {
      const b = nb, cells = [];
      for (const tt of [t, t + 1]) { const L = colLen(r, tt), lim = pass > 0 && L >= 7 ? Math.floor(L / 2) : 99; let [i, j] = IN(r, tt);
        for (let d = 0; d < lim && inM(mask, nx, nz, i, j) && own[i + j * nx] < 0; d++, i += si, j += sj) cells.push(i + j * nx); }
      if (cells.length < 2) continue; for (const c of cells) own[c] = b; nb++; plan[ri][t] = 'ind_gdoor'; plan[ri][t + 1] = 'skip';
    }
  });
  const grow = () => { let q = []; for (let c = 0; c < own.length; c++) if (own[c] >= 0) q.push(c);
    while (q.length) { const nq = []; for (const c of q) { const i = c % nx, j = (c - i) / nx; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (inM(mask, nx, nz, a, b) && own[a + b * nx] < 0) { own[a + b * nx] = own[c]; nq.push(a + b * nx); } } q = nq; } };
  grow();
  for (let guard = 0; guard < 50; guard++) {                       // parts no garage door reaches: a steel door of their own
    let c0 = -1; for (let c = 0; c < own.length; c++) if (mask[c] && own[c] < 0) { c0 = c; break; } if (c0 < 0) break;
    own[c0] = nb++; grow(); let done = false;
    runs.forEach((r, ri) => { if (done) return; for (let t = 0; t < r.n && !done; t++) { const [i, j] = IN(r, t); if (own[i + j * nx] === own[c0] && !plan[ri][t]) { plan[ri][t] = 'ind_door'; done = true; } } });
  }
  runs.forEach((r, ri) => { for (let t = 0; t < r.n; t++) { const p = plan[ri][t]; if (p === 'skip') continue;
    L0.walls.push([...E(r, t), p || 'ind_wall', null, p === 'ind_gdoor' || p === 'ind_door' ? { leafCol: R.int(0, 7) } : null]); if (p === 'ind_gdoor' && R.chance(0.12)) L0.att.push([...E(r, t), 'ind_lamp', { x: 1.5, y: 2.6, reach: 0.3 }]); } });
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!mask[c]) continue;
    if (inM(mask, nx, nz, i + 1, j) && own[c + 1] !== own[c]) L0.walls.push([i + 1, j, 1, 0, 'ind_wall']);
    if (inM(mask, nx, nz, i, j + 1) && own[c + nx] !== own[c]) L0.walls.push([i, j + 1, 0, 0, 'ind_wall']); }
  hint(bp, 0, mask, 'garage');
  const S = STYLES[style];
  bp.draw = (g, lod) => { if (lod >= 2) return; for (const r of runs) if (r.axis === ax) { const a = r.a * CELL, b = (r.a + r.n) * CELL, l = r.line * CELL, y = bp.base + 3.0;   // roof slab lip over the doors
    if (ax === 0) g.box('concrete', a - 0.1, y - 0.05, r.face > 0 ? l : l - 0.45, b + 0.1, y + 0.12, r.face > 0 ? l + 0.45 : l, { skip: lod ? 'y' : '', color: [0.66, 0.65, 0.62] });
    else g.box('concrete', r.face > 0 ? l : l - 0.45, y - 0.05, a - 0.1, r.face > 0 ? l + 0.45 : l, y + 0.12, b + 0.1, { skip: lod ? 'y' : '', color: [0.66, 0.65, 0.62] }); } void S; };
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- sheds, transformer / pump buildings
function genShed(s) {
  const R = RNG((s.seed ^ 0x54ed) >>> 0), { nx, nz, mask } = s;
  const style = R.pick(['ind_brick', 'ind_block', 'ind_white', 'ind_metal_green', 'ind_metal_blue', 'ind_metal_grey', 'ind_metal_rust', 'ind_plaster_grey', 'ind_plaster_cream']);
  const bp = newBlueprint(nx, nz, style, 1, 3.0); bp.seed = s.seed; bp.roomHint = {}; bp.levels[0].floor.set(mask);
  const runs = runsOf(nx, nz, mask), fronts = runs.filter((r) => r.side === 'front').sort(byLen), main = fronts[0] || runs.slice().sort(byLen)[0];
  for (const r of runs) lay(bp.levels[0], r, r === main ? [{ p: style.includes('metal') ? 'ind_door' : R.pick(['ind_door', 'door']), at: Math.floor(r.n / 2) }] : [],
    (t) => (t % 3 === 1 && R.chance(0.35) ? 'win_small' : 'ind_wall'), style);
  if (R.chance(0.55)) { bp.roof = { type: 'mono', pitch: 0.12, mat: 'metal_corrugated', tint: R.pick(ROOF_TINTS), overhang: 0.25 }; }
  else bp.roof = { type: 'flat', parapet: false };
  bp.roofMask = mask; hint(bp, 0, mask, 'storage');
  return bp;
}
function genTP(s) {
  const R = RNG((s.seed ^ 0x7e5) >>> 0), { nx, nz, mask } = s, area = AREA(s);
  if (area > 160) return null;
  const cab = area <= 12 && R.chance(0.6), pump = !cab && R.chance(0.25);
  const style = cab ? R.pick(['ind_cab', 'ind_cab_grey']) : R.pick(['ind_brick', 'ind_brick_b', 'ind_white', 'ind_block', 'ind_plaster_grey', 'ind_plaster_cream']);
  const H = area > 60 ? 4.5 : 3.0, bp = newBlueprint(nx, nz, style, 1, H); bp.seed = s.seed; bp.roomHint = {}; bp.levels[0].floor.set(mask);
  const runs = runsOf(nx, nz, mask), fronts = runs.filter((r) => r.side === 'front').sort(byLen), main = fronts[0] || runs.slice().sort(byLen)[0];
  const backs = runs.filter((r) => r.side === 'back').sort(byLen);
  for (const r of runs) {
    const items = r === main ? [{ p: pump ? 'ind_door' : 'ind_tpdoor', at: Math.floor(r.n / 2) }] : [];
    if (r === main && r.n >= 5 && !pump) items.push({ p: 'ind_tpdoor', at: 0 });
    lay(bp.levels[0], r, items, (t) => {
      if (cab) return 'ind_cab';
      const ins = !pump && r === backs[0] && t === Math.floor(r.n / 2) && R.chance(0.5) ? [['ind_insul', null]] : null;
      return [r.side !== 'back' && t % 2 === 1 ? 'ind_louvre' : 'ind_wall', null, null, ins];
    }, style);
  }
  bp.roof = { type: 'flat', parapet: !cab && area > 30 }; bp.roofMask = mask; hint(bp, 0, mask, pump ? 'pumps' : 'tp');
  const S = STYLES[style];
  if (!cab) bp.draw = (g, lod) => { if (lod >= 2 || bp.roof.parapet) return; for (const [i0, j0, i1, j1] of rects(nx, nz, mask)) g.box('concrete', i0 * CELL - 0.25, bp.base + H, j0 * CELL - 0.25, i1 * CELL + 0.25, bp.base + H + 0.18, j1 * CELL + 0.25, { color: S.trimTint }); };
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- admin blocks, multi-storey works, offices in industrial zones
function genAdmin(s, works) {
  const R = RNG((s.seed ^ 0xad311) >>> 0), { nx, nz, mask } = s, area = AREA(s);
  if (Math.min(nx, nz) < 3 || area < 60) return null;
  let n = Math.max(1, Math.min(6, s.levels || 2)); if (!works && s.levels === 2 && area > 400 && R.chance(0.4)) n = 3;
  let cx = 0, cz = 0, cnt = 0; for (let c = 0; c < mask.length; c++) if (mask[c]) { cx += c % nx; cz += Math.floor(c / nx); cnt++; } cx /= cnt; cz /= cnt;
  if (n > 1 && !components(mask, nx, nz).some((c) => c.n >= 10 && coreSpot(c.m, nx, nz, 3, null, null))) n = 1;
  const style = R.pick(['ind_brick', 'ind_brick_b', 'ind_plaster_cream', 'ind_plaster_ochre', 'ind_white', 'ind_panel_cream', 'ind_panel_white', 'ind_panel_grey']);
  const bp = newBlueprint(nx, nz, style, n, 3.0); bp.seed = s.seed; bp.roomHint = {};
  const { up, low, block } = n > 1 ? stackCores(bp, mask) : (bp.levels[0].floor.set(mask), { up: mask, low: new Uint8Array(nx * nz), block: new Set() });
  void cx; void cz;
  const runs = runsOf(nx, nz, mask), upRuns = n > 1 ? runsOf(nx, nz, up) : runs, fronts = runs.filter((r) => r.side === 'front').sort(byLen), main = fronts[0] && fronts[0].n >= 2 ? fronts[0] : runs.slice().sort(byLen)[0];
  const perim = runs.reduce((a, r) => a + r.n, 0), share = Math.min(1, Math.max(0.25, (55000 / (perim * n) - 20) / 100));   // big blocks: fewer windows per bay
  const ribbon = style.startsWith('ind_panel') && R.chance(0.6), pat = R.int(2, 3), okDoor = (r) => (t) => { const [i, j] = IN(r, t); return !block.has(i + j * nx); };
  for (let k = 0; k < n; k++) {
    const L = bp.levels[k], km = k ? up : mask;
    for (const r of k ? upRuns : runs) {
      const items = k === 0 && r === main ? [{ p: R.chance(0.6) ? 'door_glass' : 'door', at: r.n / 2, ok: okDoor(r), att: [['canopy', null]] }]
        : k === 0 && r.side === 'back' && r.n >= 3 && R.chance(0.5) ? [{ p: 'ind_door', at: R.int(1, r.n - 2), ok: okDoor(r) }] : [];
      lay(L, r, items, (t) => { const w = (t * 0.618034) % 1 >= share ? 'wall' : ribbon ? (t % 6 === 5 ? 'wall' : 'win_band') : t % pat === pat - 1 ? 'wall' : 'win'; return [w, null, null, k > 0 && w === 'win' && R.chance(0.15) ? [['ac', null]] : null]; }, style);
    }
    partition(L, nx, nz, km, R, { span: 4 });
    hint(bp, k, km, works && k === 0 && area > 1200 ? 'machine' : 'office');
  }
  clearBlock(bp, block);
  if (!(works && area > 1200)) { let q = 0; for (let c = 0; c < mask.length && q < 3; c++) if (mask[c] && !block.has(c)) { bp.roomHint['0:' + c] = 'locker'; q++; } }
  bp.roof = { type: 'flat', parapet: true }; bp.roofMask = n > 1 ? up : mask;
  const yTop = bp.base + n * 3.0, nv = Math.min(5, Math.round(area / 250)), S = STYLES[style], lowOuter = runsOf(nx, nz, low);
  bp.draw = (g, lod) => { roofVents(g, lod, bp.roofMask, nx, yTop, RNG((s.seed ^ 0x99) >>> 0), nv);
    if (n > 1 && low.some(Boolean)) { hallRoof(g, lod, bp, low, bp.base + 3.0, 'flat', S); parapetRuns(g, lod, lowOuter, bp.base + 3.0, S); } };
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- building sites
// Concrete frame under construction: slabs, a stair core, brick infill rising floor by floor, open top storeys, a tower crane on big sites.
function genSite(s) {
  const R = RNG((s.seed ^ 0x517e) >>> 0), { nx, nz, mask } = s, area = AREA(s);
  let n = Math.max(1, Math.min(9, s.levels || 2)); if (n > 1 && !components(mask, nx, nz).some((c) => c.n >= 10 && coreSpot(c.m, nx, nz, 3, null, null))) n = 1;
  const bp = newBlueprint(nx, nz, 'ind_site', n, 3.0); bp.seed = s.seed; bp.base = 0.05; bp.roomHint = {};
  const { up } = n > 1 ? stackCores(bp, mask) : (bp.levels[0].floor.set(mask), { up: mask });
  const runs = runsOf(nx, nz, mask), upRuns = runsOf(nx, nz, up), main = runs.filter((r) => r.side === 'front').sort(byLen)[0] || runs.slice().sort(byLen)[0], open = R.int(0, Math.min(2, n - 1));
  for (let k = 0; k < n; k++) for (const r of k ? upRuns : runs) {
    if (k >= n - open) { lay(bp.levels[k], r, [], () => 'half', 'ind_site'); continue; }
    lay(bp.levels[k], r, k === 0 && r === main ? [{ p: 'opening', at: r.n / 2 }] : [], () => ['ind_infill', { full: k < n - open - 1 || R.chance(0.5) }], 'ind_site');
  }
  bp.roof = { type: 'none' };
  const verts = []; for (const r of runs) for (let t = 0; t <= r.n; t += 3) verts.push(r.axis === 0 ? [(r.a + t) * CELL, r.line * CELL] : [r.line * CELL, (r.a + t) * CELL]);
  const top = bp.base + n * 3.0, crane = area > 500 && R.chance(0.45), cc = crane ? R.pick(verts) : null, jibA = R.range(0, Math.PI * 2), CY = [0.86, 0.66, 0.12];
  bp.draw = (g, lod) => {
    if (lod < 2) for (const [x, z] of verts) g.box('concrete', x - 0.2, bp.base, z - 0.2, x + 0.2, top - (open ? 0 : 0.3), z + 0.2, { skip: 'y', color: [0.7, 0.69, 0.66] });
    if (!cc) return; const [x, z] = cc, H = top + 10, c = Math.cos(jibA), sn = Math.sin(jibA);
    if (lod) g.box('metal_paint', x - 0.8, 0, z - 0.8, x + 0.8, H, z + 0.8, { skip: 'y', color: CY });
    else { for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) g.bar('metal_paint', [x + dx, 0, z + dz], [x + dx, H, z + dz], 0.06, 0.06, { seg: 4, color: CY });
      for (let y = 0; y < H - 2; y += 2.5) for (const [a, b] of [[[-0.8, -0.8], [0.8, -0.8]], [[0.8, -0.8], [0.8, 0.8]], [[0.8, 0.8], [-0.8, 0.8]], [[-0.8, 0.8], [-0.8, -0.8]]]) g.bar('metal_paint', [x + a[0], y, z + a[1]], [x + b[0], y + 2.5, z + b[1]], 0.03, 0.03, { seg: 3, color: CY }); }
    g.push(M.mul(M.translate(x, H, z), M.rotY(jibA))); void c; void sn;
    g.box('metal_paint', -9, 0, -0.6, 32, 1.4, 0.6, { skip: lod ? 'y' : '', color: CY }); g.box('concrete', -9, -1.2, -0.9, -6, 0.2, 0.9, { color: [0.6, 0.6, 0.58] });
    g.box('metal_paint', -1, 1.4, -0.8, 1, 5, 0.8, { color: CY }); g.box('metal_paint', 0.9, -2.5, -1.0, 2.9, 0, 1.0, { color: [0.85, 0.85, 0.82] });
    if (!lod) { g.bar('metal_dark', [0, 5, 0], [30, 1.4, 0], 0.02, 0.02, { seg: 3 }); g.bar('metal_dark', [0, 5, 0], [-8, 1.4, 0], 0.02, 0.02, { seg: 3 }); g.bar('metal_dark', [18, 0, 0], [18, -H + 4, 0], 0.015, 0.015, { seg: 3 }); }
    g.pop();
  };
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- reachability
// Every room of every level must be reachable from outside (odd or split footprints, garage boxes cut off by a neighbour): walk rooms
// from the outside doors through doors, openings and stairs; a room left over gets a door in a wall it shares with a reached room, or
// a steel door in one of its outside walls.
const SOLID1 = (p) => { const P = PIECES[p]; return P && !P.open && P.blocks !== false && (P.cells || 1) === 1 && P.type !== 'att'; };
// A street-side (+z) entrance whenever the footprint has street-side walls: a steel door in the middle of the longest +z run.
function ensureFront(bp) {
  if (!bp) return bp; const L0 = bp.levels[0], pass = (p) => PIECES[p] && (PIECES[p].open === 'door' || PIECES[p].open === 'opening');
  if (L0.walls.some(([, , ax, face, p]) => ax === 0 && face > 0 && pass(p))) return bp;
  const fr = L0.walls.filter(([, , ax, face, p]) => ax === 0 && face > 0 && SOLID1(p)); if (!fr.length) return bp;
  const lines = new Map(); for (const w of fr) { const k = w[1]; if (!lines.has(k)) lines.set(k, []); lines.get(k).push(w); }
  const best = [...lines.values()].sort((a, b) => b.length - a.length)[0].sort((a, b) => a[0] - b[0]);
  best[Math.floor(best.length / 2)][4] = 'ind_door'; return bp;
}
function fixReach(bp) {
  if (!bp) return bp; const { nx, nz } = bp, LV = bp.levels;
  const pass = (P) => P && (P.open === 'door' || P.open === 'opening' || P.blocks === false);
  for (let guard = 0; guard < 240; guard++) {                       // one door per pass; big office floors need many
    delete bp._rooms; delete bp._entr;
    const RM = LV.map((_, k) => levelRooms(bp, k)), seen = RM.map((r) => new Uint8Array(r.rooms.length)), q = [];
    const roomAt = (k, i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? RM[k].id[i + j * nx] : -1);
    const sidesOf = (i, j, ax) => (ax === 0 ? [[i, j - 1], [i, j]] : [[i - 1, j], [i, j]]);
    const visit = (k, r) => { if (r >= 0 && !seen[k][r]) { seen[k][r] = 1; q.push([k, r]); } };
    const each = (k, fn) => { for (const w of LV[k].walls) { const P = PIECES[w[4]]; const n = Math.max(1, (P && P.cells) || 1); for (let t = 0; t < n; t++) { const ei = w[2] ? w[0] : w[0] + t, ej = w[2] ? w[1] + t : w[1]; fn(w, P, sidesOf(ei, ej, w[2])); } } };
    each(0, (w, P, sd) => { if (w[3] !== 0 && pass(P)) for (const [a, b] of sd) visit(0, roomAt(0, a, b)); });
    while (q.length) { const [k, r] = q.pop();
      each(k, (w, P, [A, B]) => { if (w[3] !== 0 || !pass(P)) return; const ra = roomAt(k, ...A), rb = roomAt(k, ...B); if (ra === r) visit(k, rb); if (rb === r) visit(k, ra); });
      for (const kk of [k - 1, k]) { if (kk < 0 || kk + 1 >= LV.length) continue;
        for (const [si, sj, dir, n] of LV[kk].stairs) { const len = n || stairCells(LV[kk].h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
          const foot = roomAt(kk, si - dx, sj - dz), head = roomAt(kk + 1, si + dx * len, sj + dz * len); if (kk === k && foot === r) visit(kk + 1, head); if (kk + 1 === k && head === r) visit(kk, foot); } } }
    let fixed = false;
    for (let k = 0; k < LV.length && !fixed; k++) RM[k].rooms.forEach((room, r) => {
      if (fixed || seen[k][r]) return;
      for (const w of LV[k].walls) { if (w[3] !== 0 || !SOLID1(w[4])) continue; const [A, B] = sidesOf(w[0], w[1], w[2]), ra = roomAt(k, ...A), rb = roomAt(k, ...B);
        if ((ra === r && rb >= 0 && seen[k][rb]) || (rb === r && ra >= 0 && seen[k][ra])) { w[4] = 'door'; fixed = true; return; } }
      if (k === 0) for (const w of LV[k].walls) { if (w[3] === 0 || !SOLID1(w[4])) continue; const [A, B] = sidesOf(w[0], w[1], w[2]);
        if (roomAt(0, ...A) === r || roomAt(0, ...B) === r) { w[4] = 'ind_door'; fixed = true; return; } }
      for (const w of LV[k].walls) { if (w[3] !== 0 || !SOLID1(w[4])) continue; const [A, B] = sidesOf(w[0], w[1], w[2]); if (roomAt(k, ...A) === r || roomAt(k, ...B) === r) { w[4] = 'door'; fixed = true; return; } }
    });
    if (!fixed) break;
  }
  delete bp._rooms; delete bp._entr; delete bp._lv;
  return bp;
}

// ---------------------------------------------------------------------------------------------------------------- use rules
// Map buildings (world/build/building_stats.json): struct INDUSTRIAL 7,996 (levels 1-2 is the map default: 2 above 400 m2), SMALL 1,209 (mostly
// SHED: garages, sheds, guard huts), CONSTRUCTION 229. HARDWARE in PUBLIC / INDUSTRIAL / SMALL footprints = car services, car washes.
const NONIND = ['OFFICE', 'MED', 'SCHOOL', 'POLICE', 'CULTURE', 'RELIGIOUS', 'HOTEL', 'MALL', 'RETAIL', 'FOOD', 'GROCERY', 'FUEL'];
defGenerator('ind_hall', { use: { struct: ['INDUSTRIAL'], levels: [1, 2], area: [120, 1e9], weight: 5 }, gen: (s) => fixReach(ensureFront(genHall(s, 'work'))) });
defGenerator('ind_wh', { use: { struct: ['INDUSTRIAL'], levels: [1, 2], area: [250, 1e9], weight: 3 }, gen: (s) => fixReach(ensureFront(genHall(s, 'store'))) });
defGenerator('ind_boiler', { use: { struct: ['INDUSTRIAL'], levels: [1, 2], area: [90, 1400], weight: 0.5 }, gen: (s) => fixReach(ensureFront(genHall(s, 'boiler'))) });
defGenerator('ind_ws', { use: { struct: ['INDUSTRIAL'], levels: [1, 2], area: [30, 700], weight: 2.5 }, gen: (s) => fixReach(ensureFront(genWs(s, 'ws'))) });
defGenerator('ind_autoservice', { use: { struct: ['INDUSTRIAL', 'PUBLIC', 'SMALL', 'HOUSE'], kinds: ['HARDWARE'], levels: [1, 2], area: [30, 2500], weight: 6 }, gen: (s) => fixReach(ensureFront(genWs(s, 'auto'))) });
defGenerator('ind_carwash', { use: { struct: ['INDUSTRIAL', 'PUBLIC', 'SMALL', 'HOUSE'], kinds: ['HARDWARE'], levels: [1, 2], area: [40, 1500], weight: 3 }, gen: (s) => fixReach(ensureFront(genWs(s, 'wash'))) });
defGenerator('ind_garage', { use: { struct: ['SMALL', 'INDUSTRIAL'], kinds: ['SHED', 'INDUSTRIAL'], levels: [1, 99], area: [9, 1e9], weight: 4 }, gen: (s) => fixReach(genGarage(s)) });
defGenerator('ind_shed', { use: { struct: ['SMALL', 'INDUSTRIAL'], kinds: ['SHED', 'INDUSTRIAL', 'TRANSPORT', 'CONSTRUCTION'], levels: [1, 99], area: [0, 300], weight: 3 }, gen: (s) => fixReach(ensureFront(genShed(s))) });
defGenerator('ind_tp', { use: { struct: ['SMALL', 'INDUSTRIAL'], kinds: ['SHED', 'INDUSTRIAL'], levels: [1, 99], area: [2, 120], weight: 1 }, gen: (s) => fixReach(ensureFront(genTP(s))) });
defGenerator('ind_shedhall', { use: { struct: ['SMALL'], kinds: ['SHED'], area: [300, 1e9], weight: 2 }, gen: (s) => fixReach(ensureFront(genHall(s, 'store'))) });   // big sheds, covered storage
defGenerator('ind_admin', { use: { struct: ['INDUSTRIAL'], levels: [3, 12], weight: 4 }, gen: (s) => fixReach(ensureFront(genAdmin(s, true))) });
defGenerator('ind_admin2', { use: { struct: ['INDUSTRIAL'], levels: [2, 2], area: [150, 2500], depth: [9, 24], weight: 1.2 }, gen: (s) => fixReach(ensureFront(genAdmin(s, false))) });
defGenerator('ind_office', { use: { struct: ['INDUSTRIAL'], kinds: NONIND, levels: [1, 12], area: [60, 6000], weight: 4 }, gen: (s) => fixReach(ensureFront(genAdmin(s, false))) });
defGenerator('ind_site', { use: { struct: ['CONSTRUCTION'], weight: 2 }, gen: (s) => fixReach(ensureFront(genSite(s))) });
