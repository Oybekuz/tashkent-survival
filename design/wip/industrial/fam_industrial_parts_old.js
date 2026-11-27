// Sheds, warehouses, garages, canopies, construction sites.
//   indshed_*    factory sheds as 6 m bays (block families at several depths): precast panel, cream brick, sawtooth, sandwich panel
//   indsmall_*   outbuildings as whole prefabs (brick / sheet-metal sheds, transformer kiosks, guard booths) and lock-up garage rows
//   indcanopy_*  sheet roofs on steel posts (car parks, markets, platforms)
//   indsite_*    unfinished concrete frame: slabs, columns, part brick infill, scaffolding and green netting
// A bay part is one 6 m slice through the whole depth: front wall (+z), back wall (-z) and the roof between; end caps close the gables.
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { acUnit, windowUnit, DOOR_COLS } from './bld.js';
import { defMaterial } from './materials.js';
import { signIndex, signUV } from '../w/kitcanvas.js';

defMaterial('ind_panel', { tex: 'white_plaster_02', tile: [3.4, 3.4], color: [1.45, 1.4, 1.3] });                // precast wall panels (tinted per building)
defMaterial('ind_sheet', { tex: 'corrugated_iron_02', tile: 1.4, color: [3.0, 3.0, 2.95] });                 // pale corrugated sheet / asbestos-cement, tinted with vertex colour
defMaterial('ind_sandwich', { tex: 'painted_metal_shutter', tile: [1.5, 1.5], color: [2.3, 2.2, 2.1] });     // sandwich wall panels (fine horizontal ribs)
defMaterial('ind_band', { tex: 'painted_metal_shutter', tile: [1.5, 1.5], color: [2.3, 2.2, 2.1] });         // the coloured band and trim of a sandwich shed (tinted per building)
defMaterial('ind_glass', { color: [0.085, 0.11, 0.115], rough: 0.22, metal: 0.7 });                          // dusty factory glazing
defMaterial('ind_glass_lit', { color: [0.2, 0.2, 0.17], rough: 0.4, metal: 0.1, emissive: 'windows', emissiveCanvas: 'lit' });
defMaterial('ind_net', { tex: 'denim_fabric', tile: [1.3, 1.3], color: [0.22, 1.25, 0.5], double: true });   // green debris netting

const W = 6;                                                                    // structural bay
const FELT = [0.5, 0.49, 0.46], ZINC = [0.4, 0.42, 0.43], RUST = [0.42, 0.2, 0.09], CONC = [0.82, 0.8, 0.76], DARKJ = [0.3, 0.29, 0.27];
const GATE_COLS = [0x4f6a58, 0x5b6f86, 0x7a4a36, 0x6f7478, 0x3d5a4c, 0x86806a, 0x4a5d73].map(hex);          // faded gate paint: green, blue, oxide brown, grey
const STEEL_COLS = [0x3f4a44, 0x5a3a2a, 0x4a5560, 0x8a8f8a, 0x2f3a36].map(hex);                             // glazing bars: dark green, red lead, grey
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const face = (g, w, d, backSide, fn) => { g.push(backSide ? M.mul(M.translate(w / 2, 0, -d / 2), M.rotY(Math.PI)) : M.translate(-w / 2, 0, d / 2)); fn(); g.pop(); };

// ---------------------------------------------------------------------------------------------------------------- shared pieces
// Quad with one colour per corner (a, b, c, d counter-clockwise from the front); UVs follow x, y like the front face of a box, so it can
// lie over a wall drawn with the same material and blend into it.
function vq(g, mat, P, C, n = [0, 0, 1]) {
  const o = g._buf(mat); const q = P.map((p, i) => g._v(o, p[0], p[1], p[2], n[0], n[1], n[2], p[0], p[1], C[i]));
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

// ---------------------------------------------------------------------------------------------------------------- 1. precast-panel shed
// Soviet standard shed: 6 m precast wall panels in 1.2 m courses on a concrete frame, ribbon windows in steel sashes, a cornice slab,
// low-pitch felt roof per span with a glazed lantern along each ridge.
const PANEL = { 12: { H: 6.6, spans: 1, lant: 0 }, 20: { H: 7.8, spans: 1, lant: 5 }, 32: { H: 9.0, spans: 2, lant: 4.5 }, 50: { H: 10.2, spans: 2, lant: 6 }, 80: { H: 10.2, spans: 3, lant: 6 } };
const courses = (y0, y1, step = 1.2) => { const ys = []; for (let y = y0; y < y1 - 0.01; y += step) ys.push(+y.toFixed(3)); ys.push(y1); return ys; };
const panelShade = (base, roof) => (k, n) => (k === 0 && base ? [0.74, 0.98] : k === n - 1 && roof ? [0.97, 0.76] : [0.9, 1]);

// projecting plinth strip u0..u1, broken at door openings
function plinth(g, u0, u1, h, ops, flat, c = [0.5, 0.48, 0.45], mat = 'concrete', d = 0.05) {
  let rects = [[u0, u1, 0, h]]; for (const op of ops) if (op[2] < h) rects = cutRect(rects, [op[0] - 0.08, op[1] + 0.08, -1, h + 1]);
  for (const [a, b] of rects) g.box(mat, a, 0, -0.01, b, h, d, { only: flat ? 'Z' : 'ZYxX', color: c });
}
// one face of a panel bay in facade space, 0..W. kind: 'win' | 'gate' | 'svc' | 'blank' | 'high'
function panelFace(g, R, lod, o, kind, doors, backSide) {
  const { H, base, roof } = o, flat = lod > 0, y0 = base ? 0.6 : 0, col = [1, 1, 1], rev = 0.22, zg = flat ? 0.005 : -rev + 0.06;
  const ops = [], after = []; const hiA = H - (roof ? 2.4 : 2.4), hiB = H - 1.2; const tall = base && H > 7;
  const band = (a0, a1, b0, b1, wo = {}) => { ops.push([a0, a1, b0, b1]); after.push(() => { steelWin(g, R, a0, a1, b0, b1, zg, { lod, pw: 0.6, ph: 0.6, ...wo }); if (!lod) { g.box('concrete', a0 - 0.05, b0 - 0.07, -0.02, a1 + 0.05, b0, 0.06, { skip: 'z', color: [0.62, 0.6, 0.56] }); for (let i = 0; i < 3; i++) streak(g, 'ind_panel', col, a0 + R.range(0.1, a1 - a0 - 0.1), b0 - 0.07, R.range(0.25, 0.6), R.range(0.5, 1.1), 0.7); } }); };
  if (base) {
    if (kind === 'win') band(0.3, 5.7, 1.8, 4.2);
    else if (kind === 'gate') {
      ops.push([0.9, 5.1, 0, 4.2]); doors.push([0, 4.2, backSide]);
      after.push(() => {
        swingGate(g, R, 0.9, 5.1, 0.02, 4.2, flat ? 0.005 : -rev + 0.07, { lod }); if (lod) return;
        g.box('steel', 0.82, 0, -rev, 0.9, 4.2, 0.03, { skip: 'zy', color: [1, 1, 1] }); g.box('steel', 5.1, 0, -rev, 5.18, 4.2, 0.03, { skip: 'zy' }); g.box('steel', 0.82, 4.2, -rev, 5.18, 4.3, 0.03, { skip: 'z' });      // steel portal frame
        g.box('concrete', 0.5, 0, 0.05, 5.5, 0.07, 1.6, { skip: 'yz', color: [0.6, 0.58, 0.54] });                                                                                     // threshold slab
        for (const x of [0.62, 5.38]) { g.cyl('concrete', x, 0.3, 0, 0.75, 0.14, 0.11, { seg: 6, caps: 't', color: [0.9, 0.8, 0.3] }); }                                                // wheel guards, faded yellow
        wallLamp(g, 3, 5.0, 0);
      });
    } else if (kind === 'svc') {
      band(0.3, 3.3, 1.8, 4.2); ops.push([4.1, 5.1, 0.3, 2.4]); doors.push([1.4, 1.0, backSide]);
      after.push(() => {
        manDoor(g, R, 4.1, 5.1, 0.3, 2.4, flat ? 0.005 : -rev + 0.05, { lod }); if (lod) return;
        g.box('concrete', 3.8, 0, 0.05, 5.4, 0.3, 1.0, { skip: 'yz' }); g.box('concrete', 3.8, 0, 1.0, 5.4, 0.15, 1.3, { skip: 'yz' });                                                // steps
        g.box('ind_sheet', 3.7, 2.72, 0, 5.5, 2.76, 1.1, { color: mulc(ZINC, 1.2) }); for (const x of [3.8, 5.4]) g.bar('metal_dark', [x, 3.35, 0.02], [x, 2.76, 1.0], 0.015, 0.015, { seg: 4 });      // door canopy on tie rods
        wallLamp(g, 4.6, 3.3, 0, 0.4);
      });
    }
  }
  if (!base || tall) {                                                                                                              // upper ribbon / clerestory
    const a = base ? hiA : (roof ? H - 2.7 : 0.9), b = base ? hiB : (roof ? H - 0.9 : 2.7);
    if (kind === 'blank' && base) { if (R.chance(0.5)) band(0.3, 5.7, a, b, { wear: 0.3 }); } else band(0.3, 5.7, a, b);
  }
  if (base) plinth(g, 0, W, 0.6, ops, flat);
  pwall(g, R, 'ind_panel', 0, W, courses(y0, H), ops, { color: col, rev, flat, shade: panelShade(base, roof) }); after.forEach((f) => f());
  return ops;
}
function panelBay(g, lod, o) {
  const R = RNG(o.seed), { D, H, roof } = o, P = PANEL[D]; const doors = [];
  face(g, W, D, false, () => {
    panelFace(g, R, lod, o, o.front, doors, 0);
    if (lod) return;
    if (o.pipe === 'f') { downpipe(g, 0.16, H, o.base ? 0.6 : 0, 0); if (o.base) streak(g, 'concrete', [0.5, 0.48, 0.45], 0.16, 0.6, 0.7, 0.55, 0.6, [1.2, 0.8, 0.6], 0.062); }
    if (o.front === 'blank' && o.base) { signPanel(g, o.sign || 'OMBOR', 1.6, 4.5, 2.8, 0.03); g.box('metal_dark', 1.55, 4.45, 0, 4.45, 5.25, 0.025, { skip: 'z' }); }
  });
  face(g, W, D, true, () => {
    panelFace(g, R, lod, o, o.back, doors, 1);
    if (lod) return;
    if (o.base) { g.bar('pipe_yellow', [0, 3.4, 0.12], [W, 3.4, 0.12], 0.03, 0.03, { seg: 5 }); for (const x of [1.5, 4.5]) g.box('metal_dark', x - 0.02, 3.3, 0, x + 0.02, 3.36, 0.14); }      // gas main along the yard side
    if (o.pipe === 'b') downpipe(g, 5.84, H, o.base ? 0.6 : 0, 0);
    if (o.back === 'blank' && o.base) {                                                                                             // paired heating pipes in silver wrap rise from the ground and enter the wall
      for (const [x, yy] of [[1.2, 2.3], [1.65, 2.75]]) { g.cyl('metal_paint', x, 0.35, 0, yy, 0.11, 0.11, { seg: 6, color: [0.72, 0.73, 0.72] }); g.bar('metal_paint', [x, yy, 0.35], [4.4, yy, 0.35], 0.11, 0.11, { seg: 6, color: [0.72, 0.73, 0.72] }); g.bar('metal_paint', [4.4, yy, 0.35], [4.4, yy, -0.05], 0.11, 0.11, { seg: 6, color: [0.66, 0.67, 0.66] }); g.cyl('metal_rust', x, 0.35, yy - 0.5, yy - 0.42, 0.15, 0.15, { seg: 6 }); }
      for (const x of [2.4, 3.6]) g.box('metal_dark', x - 0.03, 2.1, 0, x + 0.03, 2.16, 0.5);
      streak(g, 'ind_panel', [1, 1, 1], 4.4, 2.2, 0.8, 1.3, 0.6, [1.15, 0.8, 0.6]);
    }
  });
  if (roof) panelRoof(g, lod, D, H, P, R, o);
  return doors;
}
// cornice slab front and back, low double pitch per span, lantern on each ridge, vents
const spanOf = (D, P, i) => { const sw = D / P.spans, zc = -D / 2 + (i + 0.5) * sw, rise = sw * 0.045; return { sw, zc, rise }; };
function panelRoof(g, lod, D, H, P, R, o) {
  const x0 = -W / 2, x1 = W / 2, yE = H + 0.2;
  for (const s of [1, -1]) g.box('concrete', x0, H, s > 0 ? D / 2 - 0.3 : -D / 2 - 0.42, x1, yE, s > 0 ? D / 2 + 0.42 : -D / 2 + 0.3, { skip: 'xX', color: [0.66, 0.64, 0.6] });
  for (let i = 0; i < P.spans; i++) {
    const { sw, zc, rise } = spanOf(D, P, i), yR = yE + rise, lw = P.lant;
    slope(g, 'concrete_cracked', x0, x1, zc + sw / 2, yE, zc, yR, { color: FELT }); slope(g, 'concrete_cracked', x0, x1, zc - sw / 2, yE, zc, yR, { color: FELT });
    if (lw) {                                                                                                                       // light-and-air lantern: upstand, steel glazing both sides, flat cap
      const yb = yR - rise * lw / sw, yt = yR + 2.1;
      for (const s of [1, -1]) {
        g.push(M.mul(M.translate(s > 0 ? x0 : x1, 0, zc + s * lw / 2), M.rotY(s > 0 ? 0 : Math.PI)));
        g.box('ind_panel', 0, yb, -0.01, W, yb + 0.5, 0, { only: 'Z', color: [0.8, 0.8, 0.8] }); g.box('ind_panel', 0, yt - 0.25, -0.01, W, yt, 0, { only: 'Z', color: [0.8, 0.8, 0.8] });
        steelWin(g, R, 0, W, yb + 0.5, yt - 0.25, lod ? 0 : -0.06, { lod, pw: 0.75, ph: 0.7, maj: 2, wear: 0.2, lit: 0 });
        g.pop();
      }
      g.box('concrete_cracked', x0, yt, zc - lw / 2 - 0.3, x1, yt + 0.12, zc + lw / 2 + 0.3, { skip: 'xX', color: mulc(FELT, 0.9) });
    } else if (!lod || o.vent) { if (o.vent) roofVent(g, R.range(-1.5, 1.5), zc + R.range(-1, 1), yR, 0.32, 0.9, lod); }
  }
  if (!lod && o.vent && P.lant) roofVent(g, R.range(-2, 2), D / 2 - R.range(2, 4), yE + 0.15, 0.3, 1.1);
}
// gable wall of the panel shed, width D centred on u = 0: one 6 m panel bay per column, gate in the middle, parapet gable per span
function panelEnd(g, lod, o) {
  const R = RNG(o.seed), { D, H, base, roof } = o, P = PANEL[D], nb = Math.round(D / 6), bw = D / nb, flat = lod > 0, y0 = base ? 0.6 : 0, rev = 0.22, col = [1, 1, 1], zg = flat ? 0.005 : -rev + 0.06, doors = [];
  const gateBay = Math.floor(nb / 2);
  for (let i = 0; i < nb; i++) {
    const u0 = -D / 2 + i * bw, u1 = u0 + bw, ops = [], after = [], m = (u0 + u1) / 2;
    const band = (a0, a1, b0, b1) => { ops.push([a0, a1, b0, b1]); after.push(() => { steelWin(g, R, a0, a1, b0, b1, zg, { lod, pw: 0.6, ph: 0.6 }); if (!lod) { g.box('concrete', a0 - 0.05, b0 - 0.07, -0.02, a1 + 0.05, b0, 0.06, { skip: 'z', color: [0.62, 0.6, 0.56] }); streak(g, 'ind_panel', col, a0 + R.range(0.3, a1 - a0 - 0.3), b0 - 0.07, R.range(0.3, 0.6), R.range(0.5, 1.1), 0.7); } }); };
    if (base && i === gateBay && bw > 5) {
      ops.push([m - 2.1, m + 2.1, 0, 4.2]); doors.push([m, 0, 0, 4.2]);
      after.push(() => { swingGate(g, R, m - 2.1, m + 2.1, 0.02, 4.2, flat ? 0.005 : -rev + 0.07, { lod }); if (lod) return; g.box('steel', m - 2.18, 0, -rev, m - 2.1, 4.2, 0.03, { skip: 'zy' }); g.box('steel', m + 2.1, 0, -rev, m + 2.18, 4.2, 0.03, { skip: 'zy' }); g.box('steel', m - 2.18, 4.2, -rev, m + 2.18, 4.3, 0.03, { skip: 'z' }); g.box('concrete', m - 2.5, 0, 0.05, m + 2.5, 0.07, 1.6, { skip: 'yz', color: [0.6, 0.58, 0.54] }); wallLamp(g, m, 5.0, 0); });
    } else if (base && (i + nb) % 2 === 1 && nb > 2) band(u0 + 0.3, u1 - 0.3, 1.8, 4.2);
    if ((!base || H > 7) && i % 2 === (nb > 3 ? 1 : 0)) { const a = base ? H - 2.4 : (roof ? H - 2.7 : 0.9), b = base ? H - 1.2 : (roof ? H - 0.9 : 2.7); band(u0 + 0.3, u1 - 0.3, a, b); }
    if (base) plinth(g, u0 - (i ? 0 : 0.05), u1 + (i < nb - 1 ? 0 : 0.05), 0.6, ops, flat);
    pwall(g, R, 'ind_panel', u0, u1, courses(y0, H), ops, { color: col, rev, flat, shade: panelShade(base, false) }); after.forEach((f) => f());
  }
  if (!lod && base && nb > 2) downpipe(g, -D / 2 + bw, H, 0.6, 0);
  if (roof) {
    const yE = H + 0.2;
    for (const s of [1, -1]) g.box('concrete', s > 0 ? D / 2 - 0.3 : -D / 2 - 0.42, H, -0.3, s > 0 ? D / 2 + 0.42 : -D / 2 + 0.3, yE, 0.06, { skip: 'z', color: [0.66, 0.64, 0.6] });      // cornice returns
    for (let i = 0; i < P.spans; i++) {
      const { sw, zc, rise } = spanOf(D, P, i), yR = yE + rise + 0.25, a = zc - sw / 2, b = zc + sw / 2, c2 = mulc(col, 0.93);
      g.tri('ind_panel', [a, H, 0], [b, H, 0], [zc, yR, 0], { color: c2, uv: [[a, H], [b, H], [zc, yR]] });
      if (!lod) for (const s of [1, -1]) { const L = Math.hypot(sw / 2, yR - H), ang = Math.atan2(yR - H, sw / 2); g.push(M.mul(M.translate(zc + s * sw / 2, H, 0), M.mul(M.rotY(s > 0 ? Math.PI : 0), M.rotZ(ang)))); g.box('metal_paint', -0.05, -0.02, s > 0 ? -0.08 : -0.3, L + 0.02, 0.06, s > 0 ? 0.3 : 0.08, { color: mulc(ZINC, 0.8) }); g.pop(); }
      if (P.lant) { const lw = P.lant, yb = yE + rise - rise * lw / sw, yt = yE + rise + 2.1; g.box('ind_panel', zc - lw / 2, yb - 0.3, -0.01, zc + lw / 2, yt, 0, { only: 'Z', color: [0.8, 0.8, 0.8] }); g.box('concrete_cracked', zc - lw / 2 - 0.3, yt, -0.3, zc + lw / 2 + 0.3, yt + 0.12, 0.25, { skip: 'z', color: mulc(FELT, 0.9) }); }
    }
  }
  return doors;
}

const S2 = { kind: 'merge', lods: 2 };
const doorMeta = (doors, d) => doors.map(([u, w, backSide]) => (backSide ? [W / 2 - u - w / 2 - (w > 3 ? 0.9 : 4.1) + 0, -d / 2, Math.PI, w] : [u - W / 2 + (w > 3 ? 3 : 4.6), d / 2, 0, w]));
for (const D of [12, 20, 32, 50, 80]) {
  const P = PANEL[D], f = 'indshed_panel' + D, multi = D <= 32; const GH = 5.4, SH = 3.6;
  const bay = (name, o, h, doors) => def(f + name, { ...S2, size: [W, h, D], ...(doors ? { doors } : {}) }, (g, lod) => { panelBay(g, lod, { D, ...o }); });
  const one = { H: P.H, base: true, roof: true };
  bay('_a', { ...one, front: 'win', back: 'high', pipe: 'f', seed: 101 + D }, P.H + 3);
  bay('_b', { ...one, front: 'gate', back: 'win', pipe: 'b', vent: true, seed: 102 + D }, P.H + 3, [[0, D / 2, 0, 4.2]]);
  bay('_c', { ...one, front: 'svc', back: 'blank', seed: 103 + D }, P.H + 3, [[1.6, D / 2, 0, 1.0]]);
  bay('_d', { ...one, front: 'blank', back: 'win', pipe: 'f', vent: true, seed: 104 + D }, P.H + 3);
  def(f + '_end', { ...S2, size: [D, P.H + 3, 0.5], doors: [[0, 0, 0, 4.2]] }, (g, lod) => { panelEnd(g, lod, { D, ...one, seed: 110 + D }); });
  const fam = { type: 'block', section: W, depth: D, storey: SH, groundH: GH, single: [f + '_a', f + '_a', f + '_b', f + '_c', f + '_d'], end: { single: f + '_end' },
    tintMats: ['ind_panel'], tints: [[1, 1, 1], [1.05, 1.0, 0.9], [0.9, 0.92, 0.95], [1.12, 1.1, 1.04], [0.95, 0.9, 0.8]] };
  if (multi) {
    bay('_g_a', { H: GH, base: true, front: 'win', back: 'win', pipe: 'f', seed: 121 + D }, GH); bay('_g_b', { H: GH, base: true, front: 'gate', back: 'svc', seed: 122 + D }, GH, [[0, D / 2, 0, 4.2], [-1.6, -D / 2, Math.PI, 1.0]]);
    bay('_m', { H: SH, front: 'win', back: 'win', pipe: 'f', seed: 123 + D }, SH); bay('_t', { H: SH, roof: true, front: 'win', back: 'win', pipe: 'f', seed: 124 + D }, SH + 3);
    def(f + '_end_g', { ...S2, size: [D, GH, 0.5], doors: [[0, 0, 0, 4.2]] }, (g, lod) => { panelEnd(g, lod, { D, H: GH, base: true, seed: 125 + D }); });
    def(f + '_end_m', { ...S2, size: [D, SH, 0.5] }, (g, lod) => { panelEnd(g, lod, { D, H: SH, seed: 126 + D }); });
    def(f + '_end_t', { ...S2, size: [D, SH + 3, 0.5] }, (g, lod) => { panelEnd(g, lod, { D, H: SH, roof: true, seed: 127 + D }); });
    Object.assign(fam, { ground: [f + '_g_a', f + '_g_a', f + '_g_b'], mid: [f + '_m'], top: [f + '_t'], end: { single: f + '_end', ground: f + '_end_g', mid: f + '_end_m', top: f + '_end_t' } });
  }
  defFamily('indpanel' + D, { ...fam, use: { struct: ['INDUSTRIAL'], kinds: ['INDUSTRIAL'], levels: [1, multi ? 4 : 3], weight: 4 }, ...(multi ? {} : { maxLevels: 1 }) });
}

// ---------------------------------------------------------------------------------------------------------------- 2. cream brick workshop
// Older workshop: yellow brick between pilasters, tall steel windows under concrete lintels, corbelled eaves, pitched asbestos-sheet roof
// with open rafter tails and a gutter. Deep ones carry two gables side by side.
const BRICKW = { 12: { H: 5.4, G: 1 }, 20: { H: 6.6, G: 1 }, 32: { H: 7.2, G: 2 } }, BP = 0.27, BOV = 0.55, SLATE = [0.44, 0.44, 0.42], BRK = 'brick_yellow', PLC = [0.46, 0.43, 0.39];
const brickShade = (base) => () => (base ? [0.8, 1] : [0.94, 1]);
function hoistBeam(g, u, y, len) {                                                     // I-beam over a gate with a tie rod and a chain hook
  const c = [0.55, 0.45, 0.14];
  g.box('metal_paint', u - 0.09, y, -0.05, u + 0.09, y + 0.025, len, { color: c }); g.box('metal_paint', u - 0.012, y + 0.025, -0.05, u + 0.012, y + 0.2, len, { skip: 'yYz', color: mulc(c, 0.8) }); g.box('metal_paint', u - 0.09, y + 0.2, -0.05, u + 0.09, y + 0.225, len, { color: c });
  g.bar('metal_dark', [u, y + 1.1, 0], [u, y + 0.22, len - 0.2], 0.018, 0.018, { seg: 4 }); g.box('metal_rust', u - 0.1, y - 0.14, len - 0.55, u + 0.1, y, len - 0.3); g.bar('metal_dark', [u, y - 0.14, len - 0.42], [u, y - 0.75, len - 0.42], 0.012, 0.012, { seg: 4 }); g.box('steel', u - 0.05, y - 0.9, len - 0.46, u + 0.05, y - 0.75, len - 0.38);
}
// kind: 'win' | 'win2' | 'blind' | 'gate' | 'door'
function brickFace(g, R, lod, o, kind) {
  const { H, base, roof } = o, flat = lod > 0, y0 = base ? 0.7 : 0, rev = 0.26, zg = flat ? 0.005 : -rev + 0.07, top = roof ? H - 0.3 : H, col = [1, 1, 1];
  const wy0 = base ? 1.7 : 0.9, wy1 = base ? Math.min(H - 1.0, wy0 + 4.2) : H - 0.7, ops = [], after = [];
  const win = (a0, a1, blind) => {
    ops.push([a0, a1, wy0, wy1]);
    after.push(() => {
      if (blind) { g.box('brick_yellow_b', a0, wy0, -0.13, a1, wy1, -0.12, { only: 'Z', color: [0.95, 0.9, 0.82] }); if (!lod) { louvre(g, a0 + 0.5, a0 + 1.3, wy1 - 1.1, wy1 - 0.4, -0.12, [0.5, 0.5, 0.5]); streak(g, 'brick_yellow_b', [0.95, 0.9, 0.82], a0 + 0.9, wy1 - 1.1, 0.7, 1.4, 0.6, null, -0.108); } }
      else steelWin(g, R, a0, a1, wy0, wy1, zg, { lod, pw: 0.6, ph: 0.62 });
      if (lod) return;
      g.box('concrete', a0 - 0.25, wy1, 0, a1 + 0.25, wy1 + 0.3, 0.04, { skip: 'z', color: [0.75, 0.73, 0.68] });                                        // lintel
      g.box('concrete', a0 - 0.08, wy0 - 0.09, -0.05, a1 + 0.08, wy0, 0.09, { skip: 'z', color: [0.66, 0.64, 0.6] });                                     // sill
      for (let i = 0; i < 2; i++) streak(g, BRK, col, a0 + R.range(0.1, a1 - a0 - 0.1), wy0 - 0.09, R.range(0.3, 0.6), R.range(0.5, 1.0), 0.66);
    });
  };
  if (kind === 'win') win(1.2, 4.8); else if (kind === 'blind') win(1.2, 4.8, true); else if (kind === 'win2' || !base) { win(0.8, 2.6); win(3.4, 5.2); }
  else if (kind === 'gate') {
    ops.push([1.1, 4.9, 0, 3.9]);
    after.push(() => {
      swingGate(g, R, 1.1, 4.9, 0.02, 3.9, flat ? 0.005 : -rev + 0.08, { lod }); if (lod) return;
      g.box('concrete', 0.8, 3.9, 0, 5.2, 4.3, 0.05, { skip: 'z', color: [0.75, 0.73, 0.68] }); g.box('concrete', 0.7, 0, 0.02, 5.3, 0.07, 1.5, { skip: 'yz', color: [0.6, 0.58, 0.54] });
      if (H > 6) hoistBeam(g, 3, 4.85, 1.7); else wallLamp(g, 3, 4.9, 0);
      if (H > 6) wallLamp(g, 5.3, 4.2, 0, 0.4);
    });
  } else if (kind === 'door') {
    ops.push([3.9, 4.9, 0.36, 2.5], [0.9, 2.7, wy0, wy0 + 1.5]);
    after.push(() => {
      manDoor(g, R, 3.9, 4.9, 0.36, 2.5, flat ? 0.005 : -rev + 0.06, { lod }); steelWin(g, R, 0.9, 2.7, wy0, wy0 + 1.5, zg, { lod, pw: 0.6, ph: 0.5 }); if (lod) return;
      g.box('concrete', 0.65, wy0 + 1.5, 0, 2.95, wy0 + 1.75, 0.04, { skip: 'z', color: [0.75, 0.73, 0.68] }); g.box('concrete', 0.82, wy0 - 0.09, -0.05, 2.78, wy0, 0.09, { skip: 'z', color: [0.66, 0.64, 0.6] });
      g.box('concrete', 3.7, 2.5, 0, 5.1, 2.72, 0.04, { skip: 'z', color: [0.75, 0.73, 0.68] });
      g.box('concrete', 3.6, 0, 0.02, 5.2, 0.36, 0.9, { skip: 'yz' }); g.box('concrete', 3.6, 0, 0.9, 5.2, 0.18, 1.2, { skip: 'yz' });
      g.box('ind_sheet', 3.5, 2.95, 0, 5.3, 2.99, 1.0, { color: SLATE }); for (const x of [3.6, 5.2]) g.bar('metal_dark', [x, 3.5, 0.02], [x, 2.99, 0.9], 0.015, 0.015, { seg: 4 });
      wallLamp(g, 4.4, 3.6, 0, 0.35);
    });
  }
  if (base) { plinth(g, 0.3, W - 0.3, 0.7, ops, flat, PLC, 'plaster_worn', 0.06); if (!flat) for (const u of [0, W - 0.3]) g.box('plaster_worn', u, 0, 0, u + 0.3, 0.7, 0.27, { only: u ? 'ZYx' : 'ZYX', color: PLC }); }
  pwall(g, R, BRK, 0, W, [y0, H], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: brickShade(base) }); after.forEach((f) => f());
  if (flat) return;
  g.box(BRK, 0, y0, 0, 0.3, top, 0.2, { only: 'ZX', color: col }); g.box(BRK, W - 0.3, y0, 0, W, top, 0.2, { only: 'Zx', color: col });                 // pilasters
  if (roof) for (let i = 0; i < 3; i++) g.box(BRK, 0, H - 0.3 + i * 0.1, 0, W, H - 0.2 + i * 0.1, 0.21 + i * 0.05, { only: 'Zy', color: mulc(col, 0.9 - i * 0.05) });      // corbelled eaves courses
  else g.box('concrete', 0, H - 0.22, 0, W, H, 0.05, { only: 'ZyY', color: [0.7, 0.68, 0.63] });                                                         // floor band
}
function brickRoof(g, lod, D, H, G, R, o) {
  const x0 = -W / 2, x1 = W / 2, gw = D / G, yW = H + 0.1;
  for (let i = 0; i < G; i++) {
    const zc = -D / 2 + (i + 0.5) * gw, yR = yW + gw / 2 * BP;
    for (const s of [1, -1]) { const outer = (s > 0 && i === G - 1) || (s < 0 && i === 0), ov = outer ? BOV : 0; slope(g, 'ind_sheet', x0, x1, zc + s * (gw / 2 + ov), yW - ov * BP, zc, yR, { color: SLATE }); }
    if (!lod) g.box('metal_paint', x0, yR - 0.03, zc - 0.15, x1, yR + 0.04, zc + 0.15, { only: 'YZz', color: mulc(ZINC, 0.9) });
    if (o.vent && (!lod || i === 0)) roofVent(g, R.range(-1.5, 1.5), zc, yR - 0.05, 0.3, 0.8, lod);
  }
  if (G > 1) g.box('metal_paint', x0, yW - 0.02, -0.25, x1, yW + 0.06, 0.25, { only: 'Y', color: mulc(ZINC, 0.7) });
  if (lod) return;
  for (const s of [1, -1]) {                                                                    // eaves: soffit boards, rafter tails, fascia, gutter
    g.push(M.scale(1, 1, s)); const zw = D / 2, zE = zw + BOV, yE = yW - BOV * BP;
    g.quad('planks', [x1, yE - 0.02, zE], [x0, yE - 0.02, zE], [x0, yW - 0.02, zw], [x1, yW - 0.02, zw], { color: [0.75, 0.7, 0.62] });
    for (let x = -2.5; x < 3; x += 1) g.box('planks', x - 0.04, yE - 0.15, zw, x + 0.04, yE - 0.03, zE - 0.03, { skip: 'zZY', color: [0.5, 0.42, 0.34] });
    g.box('planks', x0, yE - 0.17, zE - 0.03, x1, yE + 0.01, zE, { only: 'Zy', color: [0.42, 0.33, 0.27] }); g.box('metal_paint', x0, yE - 0.13, zE, x1, yE - 0.02, zE + 0.13, { skip: 'xXz', color: mulc(ZINC, 0.85) });
    g.pop();
  }
}
function brickBay(g, lod, o) {
  const R = RNG(o.seed), { D, H, roof } = o, B = BRICKW[D];
  face(g, W, D, false, () => {
    brickFace(g, R, lod, o, o.front); if (lod) return;
    if (o.pipe === 'f') { const yt = roof ? H + 0.1 - BOV * BP - 0.02 : H; g.bar('metal_paint', [0.5, yt - 0.06, BOV + 0.06], [0.5, yt - 0.5, 0.36], 0.06, 0.06, { seg: 6, color: ZINC }); downpipe(g, 0.5, yt - 0.3, o.base ? 0 : 0, 0.2); }
    if (o.ac) acUnit(g, R, 4.9, 2.9, 0);
  });
  face(g, W, D, true, () => {
    brickFace(g, R, lod, o, o.back); if (lod) return;
    if (o.base) { g.bar('pipe_yellow', [0, 3.05, 0.3], [W, 3.05, 0.3], 0.03, 0.03, { seg: 5 }); for (const x of [0.15, 5.85]) g.box('metal_dark', x - 0.02, 2.95, 0.2, x + 0.02, 3.01, 0.32); }
    if (o.flue) {                                                                               // stove flue up the wall, strapped and capped
      const yt = (roof ? H : H + 3) + 2.6; g.cyl('metal_rust', 3, 0.42, 1.1, yt, 0.16, 0.16, { seg: 7, color: [0.75, 0.7, 0.66] }); g.cyl('metal_paint', 3, 0.42, yt + 0.1, yt + 0.4, 0.3, 0.02, { seg: 7, color: mulc(ZINC, 0.6) });
      g.bar('metal_rust', [3, 1.1, 0.42], [3, 1.1, -0.1], 0.16, 0.16, { seg: 7, color: [0.75, 0.7, 0.66] }); for (const y of [2.6, 4.6, H - 0.5]) g.box('metal_dark', 2.8, y, 0, 3.2, y + 0.05, 0.6);
      streak(g, BRK, [1, 1, 1], 3, 1.0, 1.0, 0.9, 0.5, null, 0.012);
    }
  });
  if (roof) brickRoof(g, lod, D, H, B.G, R, o);
}
// roof strip beyond a gable wall, in facade space: verge overhang w with bargeboard along the line (ua, ya) - (ub, yb), ua < ub
function verge(g, mat, ua, ya, ub, yb, w, col, board = [0.42, 0.33, 0.27]) {
  g.quad(mat, [ua, ya, w], [ub, yb, w], [ub, yb, -0.02], [ua, ya, -0.02], { color: col, uv: [[0, ua], [0, ub], [w, ub], [w, ua]] }); g.quad('planks', [ua, ya - 0.03, -0.02], [ub, yb - 0.03, -0.02], [ub, yb - 0.03, w], [ua, ya - 0.03, w], { color: [0.7, 0.66, 0.6] });
  g.quad('planks', [ua, ya - 0.2, w], [ub, yb - 0.2, w], [ub, yb + 0.01, w], [ua, ya + 0.01, w], { color: board });
}
function brickEnd(g, lod, o) {
  const R = RNG(o.seed), { D, H, base, roof } = o, B = BRICKW[D], nb = Math.round(D / 6), bw = D / nb, flat = lod > 0, y0 = base ? 0.7 : 0, rev = 0.26, col = [1, 1, 1], zg = flat ? 0.005 : -rev + 0.07;
  const wy0 = base ? 1.7 : 0.9, wy1 = base ? Math.min(H - 1.0, wy0 + 4.2) : H - 0.7, gateBay = nb > 2 ? Math.floor(nb / 2) : 1;
  for (let i = 0; i < nb; i++) {
    const u0 = -D / 2 + i * bw, u1 = u0 + bw, m = (u0 + u1) / 2, ops = [], after = [], hw = Math.min(1.8, bw / 2 - 1.0);
    if (base && i === gateBay) {
      ops.push([m - 1.9, m + 1.9, 0, 3.9]);
      after.push(() => { swingGate(g, R, m - 1.9, m + 1.9, 0.02, 3.9, flat ? 0.005 : -rev + 0.08, { lod }); if (lod) return; g.box('concrete', m - 2.2, 3.9, 0, m + 2.2, 4.3, 0.05, { skip: 'z', color: [0.75, 0.73, 0.68] }); g.box('concrete', m - 2.3, 0, 0.02, m + 2.3, 0.07, 1.5, { skip: 'yz', color: [0.6, 0.58, 0.54] }); wallLamp(g, m, 4.9, 0); });
    } else if (i % 2 === 0 || nb < 4) {
      ops.push([m - hw, m + hw, wy0, wy1]);
      after.push(() => { steelWin(g, R, m - hw, m + hw, wy0, wy1, zg, { lod, pw: 0.6, ph: 0.62 }); if (lod) return; g.box('concrete', m - hw - 0.25, wy1, 0, m + hw + 0.25, wy1 + 0.3, 0.04, { skip: 'z', color: [0.75, 0.73, 0.68] }); g.box('concrete', m - hw - 0.08, wy0 - 0.09, -0.05, m + hw + 0.08, wy0, 0.09, { skip: 'z', color: [0.66, 0.64, 0.6] }); streak(g, BRK, col, m + R.range(-hw, hw) * 0.8, wy0 - 0.09, 0.5, R.range(0.5, 1.0), 0.66); });
    }
    if (base) plinth(g, u0 - (i ? 0 : 0.06), u1 + (i < nb - 1 ? 0 : 0.06), 0.7, ops, flat, PLC, 'plaster_worn', 0.06);
    pwall(g, R, BRK, u0, u1, [y0, H], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: brickShade(base) }); after.forEach((f) => f());
    if (!flat) { const a = i ? u0 - 0.3 : u0 - 0.2, b = u0 + 0.3; g.box(BRK, a, y0, 0, b, H, 0.2, { only: 'ZxX', color: col }); if (base) g.box('plaster_worn', a, 0, 0, b, 0.7, 0.27, { only: 'ZYxX', color: PLC }); }
  }
  if (!flat) { g.box(BRK, D / 2 - 0.3, y0, 0, D / 2 + 0.2, H, 0.2, { only: 'ZxX', color: col }); if (base) g.box('plaster_worn', D / 2 - 0.3, 0, 0, D / 2 + 0.2, 0.7, 0.27, { only: 'ZYxX', color: PLC }); }
  if (!flat) g.box(roof ? BRK : 'concrete', -D / 2 - 0.2, H - 0.2, 0, D / 2 + 0.2, H, roof ? 0.26 : 0.05, { only: 'ZyY', color: roof ? mulc(col, 0.85) : [0.7, 0.68, 0.63] });      // string course
  if (roof) {
    const gw = D / B.G, yW = H + 0.1;
    for (let i = 0; i < B.G; i++) {
      const zc = -D / 2 + (i + 0.5) * gw, yR = yW + gw / 2 * BP, a = zc - gw / 2, b = zc + gw / 2;
      g.tri(BRK, [a, H, 0], [b, H, 0], [zc, yR, 0], { color: mulc(col, 0.97), uv: [[a, H], [b, H], [zc, yR]] });
      if (lod) { g.quad('ind_sheet', [a, yW, 0.4], [zc, yR, 0.4], [zc, yR, 0], [a, yW, 0], { color: SLATE }); g.quad('ind_sheet', [zc, yR, 0.4], [b, yW, 0.4], [b, yW, 0], [zc, yR, 0], { color: SLATE }); continue; }
      const oa = i === 0 ? BOV : 0, ob = i === B.G - 1 ? BOV : 0;
      verge(g, 'ind_sheet', a - oa, yW - oa * BP, zc, yR, 0.4, SLATE); verge(g, 'ind_sheet', zc, yR, b + ob, yW - ob * BP, 0.4, SLATE);
      if (yR - H > 1.6) { g.box(BRK, zc - 0.5, H + 0.5, 0, zc + 0.5, H + 1.25, 0.012, { only: 'Z', color: [0.3, 0.28, 0.25] }); louvre(g, zc - 0.42, zc + 0.42, H + 0.56, H + 1.19, 0.012, [0.45, 0.47, 0.46]); }
    }
  }
}
for (const D of [12, 20, 32]) {
  const B = BRICKW[D], f = 'indshed_brick' + D, GH = 4.8, SH = 3.6, top = B.H + D / B.G / 2 * BP + 1;
  const bay = (name, o, h, doors) => def(f + name, { ...S2, size: [W, h, D], ...(doors ? { doors } : {}) }, (g, lod) => { brickBay(g, lod, { D, ...o }); });
  const one = { H: B.H, base: true, roof: true };
  bay('_a', { ...one, front: 'win', back: 'win2', pipe: 'f', seed: 201 + D }, top);
  bay('_b', { ...one, front: 'gate', back: 'win', vent: true, seed: 202 + D }, top, [[0, D / 2, 0, 3.8]]);
  bay('_c', { ...one, front: 'door', back: 'blind', flue: true, seed: 203 + D }, top + 2, [[1.4, D / 2, 0, 1.0]]);
  bay('_d', { ...one, front: 'blind', back: 'win', pipe: 'f', ac: true, seed: 204 + D }, top);
  def(f + '_end', { ...S2, size: [D, top, 0.5], doors: [[0, 0, 0, 3.8]] }, (g, lod) => { brickEnd(g, lod, { D, ...one, seed: 210 + D }); });
  bay('_g_a', { H: GH, base: true, front: 'win', back: 'win2', pipe: 'f', seed: 221 + D }, GH); bay('_g_b', { H: GH, base: true, front: 'gate', back: 'door', seed: 222 + D }, GH, [[0, D / 2, 0, 3.8], [-1.4, -D / 2, Math.PI, 1.0]]);
  bay('_m', { H: SH, front: 'win2', back: 'win2', pipe: 'f', seed: 223 + D }, SH); bay('_t', { H: SH, roof: true, front: 'win2', back: 'win2', pipe: 'f', vent: true, seed: 224 + D }, top - B.H + SH);
  def(f + '_end_g', { ...S2, size: [D, GH, 0.5], doors: [[0, 0, 0, 3.8]] }, (g, lod) => { brickEnd(g, lod, { D, H: GH, base: true, seed: 225 + D }); });
  def(f + '_end_m', { ...S2, size: [D, SH, 0.5] }, (g, lod) => { brickEnd(g, lod, { D, H: SH, seed: 226 + D }); });
  def(f + '_end_t', { ...S2, size: [D, top - B.H + SH, 0.5] }, (g, lod) => { brickEnd(g, lod, { D, H: SH, roof: true, seed: 227 + D }); });
  defFamily('indbrick' + D, { type: 'block', use: { struct: ['INDUSTRIAL'], kinds: ['INDUSTRIAL'], levels: [1, 4], weight: D > 20 ? 1.5 : 3 }, section: W, depth: D, storey: SH, groundH: GH,
    single: [f + '_a', f + '_a', f + '_b', f + '_c', f + '_d'], ground: [f + '_g_a', f + '_g_a', f + '_g_b'], mid: [f + '_m'], top: [f + '_t'], end: { single: f + '_end', ground: f + '_end_g', mid: f + '_end_m', top: f + '_end_t' },
    tintMats: [BRK], tints: [[1, 1, 1], [0.94, 0.93, 0.9], [1.05, 1.0, 0.93], [0.9, 0.86, 0.8]] });
}

// ---------------------------------------------------------------------------------------------------------------- 3. sawtooth-roof shop
// Plastered brick shop under a north-light roof: every 6 m bay is one tooth, glazed on its steep side, sheeted on the long slope;
// the street and yard walls follow the teeth as stepped gables.
const SAW = { 20: { H: 5.4 }, 32: { H: 6.0 }, 50: { H: 6.6 } }, TH = 2.5, PLS = 'plaster';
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
function sawFace(g, R, lod, o, kind, back) {
  const { H } = o, flat = lod > 0, rev = 0.24, col = [1, 1, 1], zg = flat ? 0.005 : -rev + 0.07, ops = [], after = [], wy0 = 1.5, wy1 = H - 1.1;
  const win = (a0, a1) => { ops.push([a0, a1, wy0, wy1]); after.push(() => { steelWin(g, R, a0, a1, wy0, wy1, zg, { lod, pw: 0.48, ph: 0.6, maj: 2 }); if (lod) return; g.box('concrete', a0 - 0.08, wy0 - 0.09, -0.05, a1 + 0.08, wy0, 0.09, { skip: 'z', color: [0.66, 0.64, 0.6] }); streak(g, PLS, col, a0 + R.range(0.2, a1 - a0 - 0.2), wy0 - 0.09, R.range(0.4, 0.8), R.range(0.6, 1.2), 0.62); }); };
  if (kind === 'win') { win(0.85, 2.75); win(3.25, 5.15); }
  else if (kind === 'gate') { ops.push([1.2, 4.8, 0, 3.8]); after.push(() => { slideGate(g, R, 1.2, 4.8, 3.8, { lod }); if (!lod) { g.box('concrete', 0.6, 0, 0.18, 5.4, 0.06, 1.6, { skip: 'yz', color: [0.6, 0.58, 0.54] }); wallLamp(g, 3, 4.95, 0); } }); }
  else if (kind === 'door') {
    win(0.85, 2.75); ops.push([3.8, 4.8, 0.3, 2.4]);
    after.push(() => { manDoor(g, R, 3.8, 4.8, 0.3, 2.4, flat ? 0.005 : -rev + 0.06, { lod }); if (lod) return; g.box('concrete', 3.5, 0, 0.05, 5.1, 0.3, 0.9, { skip: 'yz' }); g.box('concrete', 3.5, 0, 0.9, 5.1, 0.15, 1.2, { skip: 'yz' }); wallLamp(g, 4.3, 3.2, 0, 0.35); });
  }
  plinth(g, 0, W, 0.8, ops, flat, PLC, 'plaster_worn', 0.05);
  pwall(g, R, PLS, 0, W, [0.8, H], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: () => [0.8, 1] }); after.forEach((f) => f());
  const yT = H + TH + 0.2, yL = H + 0.4, ya = back ? yL : yT, yb = back ? yT : yL, cg = mulc(col, 0.96);                                         // the tooth gable above the string course
  vq(g, PLS, [[0, H, 0], [W, H, 0], [W, yb, 0], [0, ya, 0]], [cg, cg, mulc(col, 0.8), mulc(col, 0.8)]);
  if (flat) return;
  g.box(PLS, 0, H - 0.12, 0, W, H + 0.1, 0.07, { only: 'ZyY', color: mulc(col, 0.9) });
  for (const u of [0, W - 0.22]) g.box(PLS, u, 0.8, 0, u + 0.22, H - 0.12, 0.06, { only: u ? 'Zx' : 'ZX', color: mulc(col, 0.95) });
  const L = Math.hypot(W, yb - ya), ang = Math.atan2(yb - ya, W); g.push(M.mul(M.translate(0, ya, 0), M.rotZ(ang))); g.box('metal_paint', 0, -0.02, -0.3, L, 0.05, 0.07, { skip: 'xX', color: mulc(ZINC, 0.9) }); g.pop();      // coping on the raking parapet
  for (let i = 0; i < 2; i++) streak(g, PLS, cg, R.range(0.5, 5.5), H + 0.35, R.range(0.5, 0.9), 0.35, 0.7);
}
function sawBay(g, lod, o) {
  const R = RNG(o.seed), { D, H } = o, x0 = -W / 2, x1 = W / 2, yT = H + TH, yV = H + 0.2;
  face(g, W, D, false, () => { sawFace(g, R, lod, o, o.front, false); if (!lod && o.pipe) downpipe(g, W - 0.35, H + 0.15, 0.8, 0.07); });
  face(g, W, D, true, () => { sawFace(g, R, lod, o, o.back, true); if (!lod) { g.bar('pipe_yellow', [0, 4.3, 0.25], [W, 4.3, 0.25], 0.03, 0.03, { seg: 5 }); g.box('metal_dark', 2.98, 4.2, 0, 3.02, 4.26, 0.27); } });
  const Ls = Math.hypot(W, yT - yV);
  g.quad('ind_sheet', [x0, yT, D / 2 - 0.25], [x1, yV, D / 2 - 0.25], [x1, yV, -D / 2 + 0.25], [x0, yT, -D / 2 + 0.25], { color: SLATE, uv: [[0, 0], [0, Ls], [D, Ls], [D, 0]] });
  g.push(M.mul(M.translate(x0 + 0.02, 0, -D / 2), M.rotY(-Math.PI / 2)));                                                                       // the glazed steep side
  g.box('ind_sheet', 0.25, yV - 0.1, -0.01, D - 0.25, yV + 0.4, 0, { only: 'Z', color: mulc(ZINC, 1.2) }); g.box('ind_sheet', 0.25, yT - 0.22, -0.01, D - 0.25, yT + 0.02, 0, { only: 'Z', color: mulc(ZINC, 1.2) });
  steelWin(g, R, 0.25, D - 0.25, yV + 0.4, yT - 0.22, lod ? 0 : -0.05, { lod, pw: D > 40 ? 1.3 : 1.0, ph: 0.63, maj: 4, wear: 0.1, lit: 0 });
  g.pop();
  if (!lod) g.box('metal_paint', x1 - 0.3, yV - 0.1, -D / 2 + 0.25, x1, yV + 0.03, D / 2 - 0.25, { only: 'Yx', color: mulc(ZINC, 0.7) });           // valley gutter
  if (o.vent) roofVent(g, 0.6, R.range(-D / 4, D / 4), (yT + yV) / 2 - 0.1, 0.28, 0.8, lod);
}
function sawEnd(g, lod, o) {
  const R = RNG(o.seed), { D, H } = o, nb = Math.round(D / 6), bw = D / nb, flat = lod > 0, rev = 0.24, col = [1, 1, 1], zg = flat ? 0.005 : -rev + 0.07, wy0 = 1.5, wy1 = H - 1.1, top = H + 0.4;
  for (let i = 0; i < nb; i++) {
    const u0 = -D / 2 + i * bw, u1 = u0 + bw, m = (u0 + u1) / 2, ops = [], after = [];
    if (i === Math.floor(nb / 2)) { ops.push([m - 1.8, m + 1.8, 0, 3.8]); after.push(() => { slideGate(g, R, m - 1.8, m + 1.8, 3.8, { lod }); if (!lod) wallLamp(g, m, 4.95, 0); }); }
    else if (i % 2 === 0) for (const a of [m - 1.9, m + 0.3]) { ops.push([a, a + 1.6, wy0, wy1]); after.push(() => { steelWin(g, R, a, a + 1.6, wy0, wy1, zg, { lod, pw: 0.53, ph: 0.6, maj: 3 }); if (!lod) { g.box('concrete', a - 0.08, wy0 - 0.09, -0.05, a + 1.68, wy0, 0.09, { skip: 'z', color: [0.66, 0.64, 0.6] }); streak(g, PLS, col, a + R.range(0.3, 1.3), wy0 - 0.09, 0.6, R.range(0.6, 1.2), 0.62); } }); }
    plinth(g, u0 - (i ? 0 : 0.05), u1 + (i < nb - 1 ? 0 : 0.05), 0.8, ops, flat, PLC, 'plaster_worn', 0.05);
    pwall(g, R, PLS, u0, u1, [0.8, top], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: () => [0.8, 1] }); after.forEach((f) => f());
    if (!flat) g.box(PLS, u0 - (i ? 0.22 : 0.06), 0.8, 0, u0 + 0.22, H - 0.12, 0.06, { only: 'ZxX', color: mulc(col, 0.95) });
  }
  if (flat) return;
  g.box(PLS, D / 2 - 0.22, 0.8, 0, D / 2 + 0.06, H - 0.12, 0.06, { only: 'ZxX', color: mulc(col, 0.95) }); g.box(PLS, -D / 2 - 0.07, H - 0.12, 0, D / 2 + 0.07, H + 0.1, 0.07, { only: 'ZyYxX', color: mulc(col, 0.9) });
  g.box('metal_paint', -D / 2 - 0.07, top, -0.3, D / 2 + 0.07, top + 0.06, 0.07, { color: mulc(ZINC, 0.9) });
}
for (const D of [20, 32, 50]) {
  const H = SAW[D].H, f = 'indshed_saw' + D, top = H + TH + 1.2, one = { D, H };
  const bay = (name, o, doors) => def(f + name, { ...S2, size: [W, top, D], ...(doors ? { doors } : {}) }, (g, lod) => { sawBay(g, lod, { ...one, ...o }); });
  bay('_a', { front: 'win', back: 'win', pipe: true, seed: 301 + D }); bay('_b', { front: 'gate', back: 'win', vent: true, seed: 302 + D }, [[0, D / 2, 0, 3.6]]);
  bay('_c', { front: 'door', back: 'blank', pipe: true, seed: 303 + D }, [[1.3, D / 2, 0, 1.0]]); bay('_d', { front: 'blank', back: 'door', vent: true, seed: 304 + D }, [[-1.3, -D / 2, Math.PI, 1.0]]);
  def(f + '_end', { ...S2, size: [D, H + 0.5, 0.5], doors: [[0, 0, 0, 3.6]] }, (g, lod) => { sawEnd(g, lod, { ...one, seed: 310 + D }); });
  defFamily('indsaw' + D, { type: 'block', use: { struct: ['INDUSTRIAL'], kinds: ['INDUSTRIAL'], levels: [1, 2], weight: 1 }, section: W, depth: D, storey: 3.6, groundH: 4.8, maxLevels: 1,
    single: [f + '_a', f + '_a', f + '_b', f + '_c', f + '_d'], end: { single: f + '_end' },
    tintMats: [PLS], tints: [0xdbc7a6, 0xb1a26a, 0xd8cdb4, 0xcfc9b8, 0xb9c2c4].map((h) => hex(h).map((v) => v * 1.6)) });
}

// ---------------------------------------------------------------------------------------------------------------- 4. sandwich-panel warehouse
// Recent logistics shed: steel portal frame clad in pale horizontal sandwich panels with one coloured band, low-pitch sheet roof behind
// a box gutter, loading docks with shelters, wheel guides and a cantilevered canopy, sectional doors, few windows.
const SAND = { 12: { H: 6.0, G: 1 }, 20: { H: 7.2, G: 1 }, 32: { H: 8.4, G: 1 }, 50: { H: 9.6, G: 1 }, 80: { H: 10.8, G: 2 } }, SP = 0.07, SROOF = [0.62, 0.64, 0.66], YEL = [0.85, 0.62, 0.08];
const even = (y0, y1, step) => { const n = Math.max(1, Math.round((y1 - y0) / step)), ys = []; for (let i = 0; i <= n; i++) ys.push(y0 + (y1 - y0) * i / n); return ys; };
function sandWall(g, R, u0, u1, H, ops, flat) {
  const yb = H - 2.4, yt = H - 1.2, o = { rev: 0.12, flat, gap: 0.006, tone: 0.025, reveals: false };
  pwall(g, R, 'ind_sandwich', u0, u1, even(0.4, yb, 1.0), ops, { ...o, shade: (k) => (k ? [0.96, 1] : [0.78, 1]) }); pwall(g, R, 'ind_band', u0, u1, [yb, yt], ops, { ...o, shade: () => [0.95, 1] }); pwall(g, R, 'ind_sandwich', u0, u1, [yt, H], ops, { ...o, shade: () => [1, 0.84] });
  if (flat) return; const rc = [0.7, 0.7, 0.7];
  for (const [a0, a1, b0, b1] of ops) { g.box('ind_sandwich', a0 - 0.02, b0, -0.12, a0, b1, 0, { only: 'X', color: rc }); g.box('ind_sandwich', a1, b0, -0.12, a1 + 0.02, b1, 0, { only: 'x', color: rc }); g.box('ind_sandwich', a0, b1, -0.12, a1, b1 + 0.02, 0, { only: 'y', color: [0.5, 0.5, 0.5] }); if (b0 > 0.41) g.box('ind_sandwich', a0, b0 - 0.02, -0.12, a1, b0, 0, { only: 'Y', color: rc }); }
}
function bollard(g, x, z, h = 1.0) { g.cyl('metal_paint', x, z, 0, h, 0.08, 0.08, { seg: 6, caps: 't', color: YEL }); g.cyl('metal_paint', x, z, h * 0.55, h * 0.75, 0.083, 0.083, { seg: 6, color: [0.03, 0.03, 0.03] }); }
// kind: 'dock' | 'gate' | 'office' | 'exit' | 'blank'
function sandFace(g, R, lod, o, kind) {
  const { H } = o, flat = lod > 0, ops = [], after = [], trim = [1, 1, 1];
  if (kind === 'dock') {
    ops.push([1.5, 4.5, 1.2, 4.4]);
    after.push(() => {
      rollDoor(g, R, 1.5, 4.5, 1.2, 4.4, flat ? 0.005 : -0.07, { lod, lights: true, color: [1.5, 1.5, 1.5] });
      g.box('ind_sheet', 0.4, 5.25, 0, 5.6, 5.32, 2.4, { skip: lod ? 'zy' : 'z', color: SROOF });                                                 // canopy over the dock
      g.box('concrete', 0.9, 0, 0, 5.1, 1.2, 0.14, { only: lod ? 'Z' : 'ZYxX', color: [0.62, 0.6, 0.57] });                                       // dock face
      if (lod) { g.box('rubber', 1.2, 1.1, 0, 4.8, 4.75, 0.6, { skip: 'zy' }); return; }
      g.box('rubber', 1.2, 4.1, 0, 4.8, 4.75, 0.6, { skip: 'z' }); for (const [a, b] of [[1.2, 1.55], [4.45, 4.8]]) { g.box('rubber', a, 1.1, 0, b, 4.1, 0.6, { skip: 'zY' }); g.box('frame', a + 0.12, 1.3, 0.6, b - 0.12, 3.9, 0.605, { only: 'Z', color: YEL }); }      // dock shelter
      for (const x of [1.75, 4.25]) g.box('rubber', x - 0.14, 0.72, 0.14, x + 0.14, 1.18, 0.3); g.box('steel', 2.0, 1.15, 0.14, 4.0, 1.2, 0.5);                // bumpers, leveller lip
      for (const x of [1.2, 4.8]) { g.bar('metal_paint', [x, 0.24, 0.5], [x, 0.24, 3.6], 0.07, 0.07, { seg: 6, color: YEL }); for (const z of [0.6, 3.5]) g.cyl('metal_paint', x, z, 0, 0.24, 0.05, 0.05, { seg: 5, color: YEL }); }      // wheel guides
      for (const x of [0.6, 3.0, 5.4]) { g.box('ind_band', x - 0.05, 5.07, 0, x + 0.05, 5.25, 2.35, { skip: 'zY', color: trim }); g.bar('metal_dark', [x, 6.0, 0.02], [x, 5.3, 2.1], 0.016, 0.016, { seg: 4 }); }
      g.box('ind_band', 0.4, 5.1, 2.35, 5.6, 5.34, 2.42, { color: trim }); g.box('lamp_lens', 2.8, 5.05, 1.0, 3.2, 5.07, 1.3, { only: 'y' });
      streak(g, 'concrete', [0.62, 0.6, 0.57], 3, 1.15, 2.2, 0.9, 0.55, null, 0.152);
    });
  } else if (kind === 'gate') {
    ops.push([1.0, 5.0, 0, 4.4]);
    after.push(() => {
      rollDoor(g, R, 1.0, 5.0, 0, 4.4, flat ? 0.005 : -0.07, { lod, lights: true, color: [1.5, 1.5, 1.5] }); if (lod) return;
      g.box('ind_band', 0.86, 0, -0.02, 1.0, 4.4, 0.05, { skip: 'zy', color: trim }); g.box('ind_band', 5.0, 0, -0.02, 5.14, 4.4, 0.05, { skip: 'zy', color: trim }); g.box('ind_band', 0.86, 4.4, -0.02, 5.14, 4.56, 0.05, { skip: 'z', color: trim });
      bollard(g, 0.7, 0.5); bollard(g, 5.3, 0.5); g.box('concrete', 0.6, 0, 0.03, 5.4, 0.05, 2.0, { skip: 'yz', color: [0.6, 0.58, 0.55] }); wallLamp(g, 3, 5.2, 0);
    });
  } else if (kind === 'office') {
    const rows = H >= 7.2 ? [[1.1, 2.6], [4.3, 5.8]] : [[1.1, 2.6]];
    for (const [b0, b1] of rows) for (const a of [0.8, 3.4]) { ops.push([a, a + 1.8, b0, b1]); after.push(() => { windowUnit(g, R, a, a + 1.8, b0, b1, flat ? 0.005 : -0.07, { lod, frameCol: hex(0xe9e6da), lit: 0.12 }); if (!lod) g.box('ind_band', a - 0.04, b0 - 0.05, -0.02, a + 1.84, b0, 0.06, { skip: 'z', color: trim }); }); }
    after.push(() => { if (!lod) { acUnit(g, R, 2.65, 3.0, 0); if (rows.length > 1) acUnit(g, R, 5.15, 3.3, 0); } });
  } else if (kind === 'exit') {
    ops.push([0.9, 1.9, 0.02, 2.12]);
    after.push(() => {
      manDoor(g, R, 0.9, 1.9, 0.02, 2.12, flat ? 0.005 : -0.07, { lod, color: hex(0x5a6a72) }); if (lod) return;
      g.box('ind_band', 0.5, 2.4, 0, 2.3, 2.46, 0.9, { color: trim }); for (const x of [0.6, 2.2]) g.bar('metal_dark', [x, 2.9, 0.02], [x, 2.46, 0.8], 0.014, 0.014, { seg: 4 }); wallLamp(g, 1.4, 3.1, 0, 0.3);
      g.box('metal_paint', 2.6, 0.9, 0, 3.2, 1.7, 0.2, { skip: 'z', color: [0.6, 0.06, 0.04] }); signPanel(g, 'OMBOR', 2.9, 3.0, 2.6, 0.03); g.box('metal_dark', 2.86, 2.96, 0, 5.54, 3.69, 0.025, { skip: 'z' });
    });
  }
  g.box('concrete', 0, 0, -0.01, W, 0.4, 0.04, { only: 'Z', color: [0.55, 0.53, 0.5] }); if (!flat) for (const [a, b] of cutRect([[0, W, 0, 0.4]], ops[0] && ops[0][2] < 0.4 ? [ops[0][0], ops[0][1], -1, 1] : [9, 9, 9, 9])) g.box('concrete', a, 0.4, 0, b, 0.42, 0.04, { only: 'Y', color: [0.6, 0.58, 0.55] });
  sandWall(g, R, 0, W, H, ops, flat); after.forEach((f) => f());
  if (flat) return;
  for (const u of [0, W - 0.07]) g.box('ind_sandwich', u, 0.4, 0, u + 0.07, H, 0.025, { only: u ? 'Zx' : 'ZX', color: [0.86, 0.86, 0.86] });                  // joint cover flashings
  for (let i = 0; i < 2; i++) streak(g, 'ind_sandwich', [0.97, 0.97, 0.97], R.range(0.4, 5.6), H - 0.02, R.range(0.3, 0.7), R.range(0.5, 1.1), 0.72);
}
function sandBay(g, lod, o) {
  const R = RNG(o.seed), { D, H } = o, S = SAND[D], x0 = -W / 2, x1 = W / 2, gw = D / S.G, yE = H + 0.18;
  face(g, W, D, false, () => { sandFace(g, R, lod, o, o.front); g.box('ind_band', 0, H, 0, W, yE, 0.22, { only: lod ? 'Z' : 'ZyY' }); if (!lod && o.pipe === 'f') downpipe(g, 5.75, H, 0.4, 0, [0.75, 0.75, 0.75]); });
  face(g, W, D, true, () => { sandFace(g, R, lod, o, o.back); g.box('ind_band', 0, H, 0, W, yE, 0.22, { only: lod ? 'Z' : 'ZyY' }); if (!lod && o.pipe === 'b') downpipe(g, 0.25, H, 0.4, 0, [0.75, 0.75, 0.75]); });
  for (let i = 0; i < S.G; i++) {
    const zc = -D / 2 + (i + 0.5) * gw, yR = yE + gw / 2 * SP;
    slope(g, 'ind_sheet', x0, x1, zc + gw / 2, yE - 0.03, zc, yR, { color: SROOF }); slope(g, 'ind_sheet', x0, x1, zc - gw / 2, yE - 0.03, zc, yR, { color: SROOF });
    if (o.sky) for (const s of [1, -1]) slope(g, 'ind_sheet', -2.4, -1.3, zc + s * (gw / 2 - 1.5), yE + 1.5 * SP, zc + s * 1.5, yR - 1.5 * SP + 0.03, { color: [1.15, 1.2, 1.15] });      // translucent rooflight strip
    if (o.vent && !lod) g.box('metal_paint', 0.2, yR - 0.1, zc - 0.5, 2.6, yR + 0.45, zc + 0.5, { skip: 'y', color: mulc(ZINC, 1.3) });                                                  // ridge ventilator
  }
}
function sandEnd(g, lod, o) {
  const R = RNG(o.seed), { D, H } = o, S = SAND[D], nb = Math.round(D / 6), bw = D / nb, flat = lod > 0, gw = D / S.G, yE = H + 0.18, trim = [1, 1, 1];
  for (let i = 0; i < nb; i++) {
    const u0 = -D / 2 + i * bw, u1 = u0 + bw, m = (u0 + u1) / 2, ops = [], after = [];
    if (i === Math.floor(nb / 2)) {
      ops.push([m - 2, m + 2, 0, 4.4]);
      after.push(() => { rollDoor(g, R, m - 2, m + 2, 0, 4.4, flat ? 0.005 : -0.07, { lod, lights: true, color: [1.5, 1.5, 1.5] }); if (lod) return; g.box('ind_band', m - 2.14, 0, -0.02, m - 2, 4.4, 0.05, { skip: 'zy', color: trim }); g.box('ind_band', m + 2, 0, -0.02, m + 2.14, 4.4, 0.05, { skip: 'zy', color: trim }); g.box('ind_band', m - 2.14, 4.4, -0.02, m + 2.14, 4.56, 0.05, { skip: 'z', color: trim }); bollard(g, m - 2.3, 0.5); bollard(g, m + 2.3, 0.5); wallLamp(g, m, 5.2, 0); });
    } else if (i === 0 && nb > 1) { ops.push([m - 0.5, m + 0.5, 0.02, 2.12]); after.push(() => { manDoor(g, R, m - 0.5, m + 0.5, 0.02, 2.12, flat ? 0.005 : -0.07, { lod, color: hex(0x5a6a72) }); if (!lod) { g.box('ind_band', m - 0.9, 2.4, 0, m + 0.9, 2.46, 0.9, { color: trim }); wallLamp(g, m, 3.1, 0, 0.3); } }); }
    g.box('concrete', u0 - (i ? 0 : 0.04), 0, -0.01, u1 + (i < nb - 1 ? 0 : 0.04), 0.4, 0.04, { only: 'Z', color: [0.55, 0.53, 0.5] });
    sandWall(g, R, u0, u1, H, ops, flat); after.forEach((f) => f());
    if (!flat) { g.box('ind_sandwich', u0 - (i ? 0.07 : 0), 0.4, 0, u0 + 0.07, H, 0.025, { only: 'ZxX', color: [0.86, 0.86, 0.86] }); if (i % 2) streak(g, 'ind_sandwich', [0.97, 0.97, 0.97], m + R.range(-2, 2), H - 0.02, 0.6, R.range(0.5, 1.1), 0.72); }
  }
  for (const s of [-1, 1]) g.box('ind_band', s * D / 2 - (s > 0 ? 0.1 : 0.03), 0.4, 0, s * D / 2 + (s > 0 ? 0.03 : 0.1), H, 0.03, { only: 'ZxX', color: trim });                    // corner flashings
  for (const s of [-1, 1]) g.box('ind_band', s > 0 ? D / 2 : -D / 2 - 0.22, H, -0.2, s > 0 ? D / 2 + 0.22 : -D / 2, yE, 0.03, { skip: 'z' });                                           // gutter ends
  for (let i = 0; i < S.G; i++) {
    const zc = -D / 2 + (i + 0.5) * gw, yR = yE + gw / 2 * SP, a = zc - gw / 2, b = zc + gw / 2;
    g.quad('ind_sandwich', [a, H, 0], [b, H, 0], [b, yE, 0], [a, yE, 0], { color: [0.86, 0.86, 0.86], uv: [[a, H], [b, H], [b, yE], [a, yE]] }); g.tri('ind_sandwich', [a, yE, 0], [b, yE, 0], [zc, yR, 0], { color: [0.86, 0.86, 0.86], uv: [[a, yE], [b, yE], [zc, yR]] });
    for (const s of [1, -1]) { const L = Math.hypot(gw / 2, yR - yE), ang = Math.atan2(yR - yE, gw / 2); g.push(M.mul(M.translate(zc + s * gw / 2, yE, 0), M.mul(M.rotY(s > 0 ? Math.PI : 0), M.rotZ(ang)))); g.box('ind_band', 0, -0.2, s > 0 ? -0.04 : -0.1, L + 0.01, 0.04, s > 0 ? 0.1 : 0.04, { skip: lod ? 'xXyz' : 'x', color: trim }); g.pop(); }      // verge flashing
  }
  if (!lod && nb > 2) { signPanel(g, 'OMBOR', -D / 2 + bw * 0.5 - 1.6 + (nb > 3 ? bw : 0), H - 3.6, 3.2, 0.03); }
}
for (const D of [12, 20, 32, 50, 80]) {
  const H = SAND[D].H, f = 'indshed_sand' + D, top = H + D / SAND[D].G / 2 * SP + 0.8, one = { D, H };
  const bay = (name, o, doors) => def(f + name, { ...S2, size: [W, top, D], ...(doors ? { doors } : {}) }, (g, lod) => { sandBay(g, lod, { ...one, ...o }); });
  bay('_a', { front: 'dock', back: 'blank', pipe: 'b', sky: true, seed: 401 + D }, [[0, D / 2, 0, 3.0]]); bay('_b', { front: 'gate', back: 'exit', vent: true, seed: 402 + D }, [[0, D / 2, 0, 4.0], [1.6, -D / 2, Math.PI, 1.0]]);
  bay('_c', { front: 'office', back: 'dock', pipe: 'f', seed: 403 + D }, [[0, -D / 2, Math.PI, 3.0]]); bay('_d', { front: 'blank', back: 'blank', pipe: 'f', sky: true, seed: 404 + D }); bay('_e', { front: 'exit', back: 'office', pipe: 'b', vent: true, seed: 405 + D }, [[-1.6, D / 2, 0, 1.0]]);
  def(f + '_end', { ...S2, size: [D, top, 0.5], doors: [[0, 0, 0, 4.0]] }, (g, lod) => { sandEnd(g, lod, { ...one, seed: 410 + D }); });
  defFamily('indsand' + D, { type: 'block', use: { struct: ['INDUSTRIAL'], kinds: ['INDUSTRIAL'], levels: [1, 3], weight: 3 }, section: W, depth: D, storey: 3.6, groundH: 4.8, maxLevels: 1,
    single: [f + '_a', f + '_a', f + '_b', f + '_c', f + '_d', f + '_d', f + '_e'], end: { single: f + '_end' },
    tintMats: ['ind_band'], tints: [0x2f5f93, 0x2f5f93, 0x3f6f9f, 0x4a4d52, 0x2f6b4a, 0xa8382e, 0xc9641e, 0x6f8fa8].map((h) => hex(h).map((v) => v * 1.3)) });
}

// ---------------------------------------------------------------------------------------------------------------- 5. small outbuildings
// Whole little buildings (prefabs): origin at the centre, front = +z. Walls are drawn side by side in facade space.
function fourWalls(g, L, D, fn) {
  g.push(M.translate(-L / 2, 0, D / 2)); fn('f', L); g.pop(); g.push(M.mul(M.translate(L / 2, 0, -D / 2), M.rotY(Math.PI))); fn('b', L); g.pop();
  g.push(M.mul(M.translate(L / 2, 0, D / 2), M.rotY(Math.PI / 2))); fn('r', D); g.pop(); g.push(M.mul(M.translate(-L / 2, 0, -D / 2), M.rotY(-Math.PI / 2))); fn('l', D); g.pop();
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
function shedMasonry(g, lod, o) {
  const { L, D, H } = o, R = RNG(o.seed), flat = lod > 0, mat = o.mat || BRK, col = o.col || [1, 1, 1], rise = o.roof === 'slab' ? 0 : o.rise ?? 0.5, rev = 0.16, zg = flat ? 0.005 : -rev + 0.05;
  fourWalls(g, L, D, (side, w) => {
    const ops = [], after = [], h = side === 'f' ? H + rise : H, items = o[side] || [];
    for (const [kind, u, ww = 0.9] of items) {
      if (kind === 'door') { ops.push([u, u + ww, 0.12, 2.1]); after.push(() => { manDoor(g, R, u, u + ww, 0.12, 2.1, zg, { lod, split: ww > 1.2 }); if (!lod) { g.box('concrete', u - 0.2, 0, 0.04, u + ww + 0.2, 0.12, 0.5, { skip: 'yz' }); g.box('concrete', u - 0.15, 2.1, 0, u + ww + 0.15, 2.28, 0.03, { skip: 'z', color: [0.72, 0.7, 0.66] }); } }); }
      else if (kind === 'gate') { ops.push([u, u + ww, 0, 2.3]); after.push(() => { swingGate(g, R, u, u + ww, 0.02, 2.3, flat ? 0.005 : -rev + 0.06, { lod, wicket: false }); if (!lod) { g.box('concrete', u - 0.2, 2.3, 0, u + ww + 0.2, 2.52, 0.03, { skip: 'z', color: [0.72, 0.7, 0.66] }); g.box('concrete', u - 0.2, 0, 0.04, u + ww + 0.2, 0.05, 0.9, { skip: 'yz', color: [0.55, 0.53, 0.5] }); } }); }
      else if (kind === 'win') { ops.push([u, u + ww, 1.0, 2.0]); after.push(() => windowUnit(g, R, u, u + ww, 1.0, 2.0, zg, { lod, sill: !lod, grille: !lod && 'bars', lit: 0.1 })); }
      else if (kind === 'slit') { ops.push([u, u + ww, H - 0.75, H - 0.3]); after.push(() => louvre(g, u, u + ww, H - 0.75, H - 0.3, flat ? 0 : -0.1, [0.5, 0.52, 0.5], lod)); }
    }
    plinth(g, 0, w, 0.3, ops, flat, PLC, 'concrete', 0.04);
    pwall(g, R, mat, 0, w, [0.3, h], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: () => [0.8, 1] }); after.forEach((f) => f());
    if (rise && (side === 'r' || side === 'l')) { const ya = side === 'r' ? H + rise : H, yb = side === 'r' ? H : H + rise; vq(g, mat, [[0, H, 0], [w, H, 0], [w, yb, 0], [0, ya, 0]], [col, col, col, col]); }
    if (flat) return;
    for (let i = 0; i < 2; i++) streak(g, mat, col, R.range(0.3, w - 0.3), h, R.range(0.3, 0.7), R.range(0.5, 1.2), 0.65);
    if (side === 'f' && o.lamp !== false) wallLamp(g, (items[0] ? items[0][1] + 0.45 : w / 2), 2.75, 0, 0.3);
    if (side === (o.pipeSide || 'b') && o.roof !== 'slab') downpipe(g, w - 0.25, H - 0.05, 0.3, 0);
  });
  if (o.roof === 'slab') slabRoof(g, lod, L, D, H, 0.25); else monoRoof(g, lod, L, D, H, rise, 0.3, o.roofCol || SLATE, { ovF: 0.45 });
}
// sheet-metal shed or lock-up on a welded angle frame. o: L, D, H, col, doors [[u, w], ...] on the front, or o.endDoor (garage: doors in the +x end)
function shedMetal(g, lod, o) {
  const { L, D, H } = o, R = RNG(o.seed), c = o.col, cd = mulc(c, 0.55), rise = o.rise ?? 0.25, mat = 'ind_sheet';
  g.box('concrete', -L / 2 - 0.05, 0, -D / 2 - 0.05, L / 2 + 0.05, 0.12, D / 2 + 0.05, { skip: 'y', color: [0.6, 0.58, 0.55] });
  fourWalls(g, L, D, (side, w) => {
    const h = side === 'f' ? H + rise : H, doors = side === 'f' ? o.doors || [] : side === 'r' && o.endDoor ? [[0.3, w - 0.6]] : [];
    let rects = [[0, w, 0.12, h]]; for (const [u, dw] of doors) rects = cutRect(rects, [u, u + dw, 0, 2.05]);
    for (const [a, b, y0, y1] of rects) { const ym = Math.min(y1, y0 + (y0 < 0.2 ? R.range(0.5, 1.0) : 0)); if (y0 < 0.2 && !lod) vq(g, mat, [[a, y0, 0], [b, y0, 0], [b, ym, 0], [a, ym, 0]], [mixc(c, RUST, 0.85), mixc(c, RUST, R.range(0.4, 0.9)), c, c]); if (y1 > ym || lod) g.box(mat, a, lod ? y0 : ym, -0.01, b, y1, 0, { only: 'Z', color: c }); }
    if (rise && (side === 'r' || side === 'l')) { const ya = side === 'r' ? H + rise : H, yb = side === 'r' ? H : H + rise; vq(g, mat, [[0, H, 0], [w, H, 0], [w, yb, 0], [0, ya, 0]], [c, c, c, c]); }
    for (const [u, dw] of doors) {
      const dc = o.doorCol || c, m = u + dw / 2, z = lod ? 0.004 : -0.03;
      if (lod) { g.box(mat, u, 0.12, z - 0.01, u + dw, 2.05, z, { only: 'Z', color: mulc(dc, 0.9) }); continue; }
      for (const [x0, x1] of dw > 1.3 ? [[u + 0.04, m - 0.01], [m + 0.01, u + dw - 0.04]] : [[u + 0.04, u + dw - 0.04]]) {
        vq(g, mat, [[x0, 0.14, z], [x1, 0.14, z], [x1, 0.8, z], [x0, 0.8, z]], [mixc(dc, RUST, 0.8), mixc(dc, RUST, 0.5), dc, dc]); g.box(mat, x0, 0.8, z - 0.01, x1, 2.03, z, { only: 'Z', color: dc });
        const rib = (p, q, r, s) => g.box('metal_paint', p, q, z, r, s, z + 0.03, { skip: 'z', color: mulc(dc, 0.6) }); rib(x0, 0.14, x0 + 0.05, 2.03); rib(x1 - 0.05, 0.14, x1, 2.03); rib(x0 + 0.05, 1.97, x1 - 0.05, 2.03); rib(x0 + 0.05, 0.14, x1 - 0.05, 0.2); rib(x0 + 0.05, 1.05, x1 - 0.05, 1.1);
      }
      g.box('metal_dark', u, 0.12, -0.05, u + dw, 2.05, -0.04, { only: 'Z' }); g.box('metal_paint', u - 0.05, 0.12, -0.03, u, 2.1, 0.03, { skip: 'z', color: cd }); g.box('metal_paint', u + dw, 0.12, -0.03, u + dw + 0.05, 2.1, 0.03, { skip: 'z', color: cd }); g.box('metal_paint', u, 2.05, -0.03, u + dw, 2.1, 0.03, { skip: 'z', color: cd });
      g.box('steel', m - 0.08, 1.02, 0, m + 0.08, 1.13, 0.045); for (const x of [u + 0.02, u + dw - 0.02]) for (const y of [0.4, 1.7]) g.box('steel', x - 0.03, y, -0.01, x + 0.03, y + 0.14, 0.035);
    }
    if (lod) return;
    for (const u of [0, w - 0.05]) g.box('metal_paint', u, 0.12, 0, u + 0.05, h, 0.02, { only: u ? 'Zx' : 'ZX', color: cd });                    // corner angles
    if (side !== 'f' || !doors.length) for (let u = 1.5; u < w - 0.8; u += 1.5) g.box('metal_paint', u - 0.02, 0.12, 0, u + 0.02, H, 0.012, { only: 'ZxX', color: mulc(c, 0.7) });
    for (let i = 0; i < 2; i++) streak(g, mat, c, R.range(0.2, w - 0.2), h, R.range(0.2, 0.5), R.range(0.4, 1.0), 0.7, [1.2, 0.75, 0.5]);
  });
  monoRoof(g, lod, L, D, H, rise, 0.12, o.roofCol || mulc(ZINC, 1.3), { board: cd, ovF: 0.2 });
}
// transformer substation, brick: plastered box under a concrete slab, steel doors with louvres, high vents, wall insulators
function tpBrick(g, lod, o) {
  const { L, D, H } = o, R = RNG(o.seed), flat = lod > 0, mat = o.mat, col = o.col, rev = 0.18, dc = hex(0x6f7478), nd = L > 5 ? 2 : 1;
  fourWalls(g, L, D, (side, w) => {
    const ops = [], after = [];
    if (side === 'f') for (let i = 0; i < nd; i++) {
      const u = w * (i + 0.5) / nd - 0.8; ops.push([u, u + 1.6, 0.15, 2.4]);
      after.push(() => {
        const z = flat ? 0.005 : -rev + 0.05; manDoor(g, R, u, u + 1.6, 0.15, 2.4, z, { lod, split: true, color: dc }); if (lod) return;
        for (const a of [u + 0.15, u + 0.9]) louvre(g, a, a + 0.55, 1.75, 2.2, z, mulc(dc, 0.8)); warnSign(g, u + 0.42, 1.0, 0.34, z + 0.004); g.box('concrete', u - 0.2, 0, 0.04, u + 1.8, 0.15, 0.7, { skip: 'yz' }); g.box('steel', u + 0.74, 1.1, z + 0.03, u + 0.86, 1.2, z + 0.07);
      });
    } else if (side !== 'b') { ops.push([w / 2 - 0.6, w / 2 + 0.6, H - 1.0, H - 0.4]); after.push(() => louvre(g, w / 2 - 0.6, w / 2 + 0.6, H - 1.0, H - 0.4, flat ? 0 : -0.1, [0.45, 0.47, 0.46], lod)); }
    plinth(g, 0, w, 0.4, ops, flat, PLC, 'concrete', 0.05);
    pwall(g, R, mat, 0, w, [0.4, H], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: () => [0.78, 1] }); after.forEach((f) => f());
    if (flat) return;
    for (let i = 0; i < 3; i++) streak(g, mat, col, R.range(0.3, w - 0.3), H, R.range(0.3, 0.8), R.range(0.6, 1.5), 0.6);
    if (side === 'f') wallLamp(g, w / 2, H - 0.25, 0, 0.3);
    if (side === 'l') {                                                                                                      // overhead line entry: bracket with three insulators
      g.box('metal_dark', w / 2 - 0.8, H - 0.3, 0, w / 2 + 0.8, H - 0.24, 0.45); for (let i = -1; i <= 1; i++) { g.cyl('frame', w / 2 + i * 0.6, 0.38, H - 0.24, H - 0.02, 0.06, 0.045, { seg: 6, color: [0.5, 0.3, 0.2] }); g.cyl('frame', w / 2 + i * 0.6, 0.38, H - 0.14, H - 0.1, 0.085, 0.085, { seg: 6, color: [0.55, 0.33, 0.22] }); g.bar('rubber', [w / 2 + i * 0.6, H - 0.05, 0.38], [w / 2 + i * 0.6, H - 0.7, 0], 0.012, 0.012, { seg: 3 }); }
    }
    if (side === 'r') warnSign(g, w / 2, 1.3, 0.4, 0.012);
  });
  slabRoof(g, lod, L, D, H, 0.3, 0.18);
}
// transformer substation, steel: row of blue cabinets with white tops on a concrete base
function tpSteel(g, lod, o) {
  const { L, D, H } = o, R = RNG(o.seed), n = Math.max(2, Math.round(L / 1.6)), cw = L / n, blue = o.col || hex(0x1f5fb0), white = [0.8, 0.8, 0.78], b = 0.35;
  g.box('concrete', -L / 2 - 0.15, 0, -D / 2 - 0.15, L / 2 + 0.15, b, D / 2 + 0.15, { skip: 'y', color: [0.6, 0.58, 0.55] });
  fourWalls(g, L, D, (side, w) => {
    const long = side === 'f' || side === 'b', k = long ? n : 1, pw = w / k;
    for (let i = 0; i < k; i++) {
      const u0 = i * pw, u1 = u0 + pw;
      g.box('metal_paint', u0, b, -0.01, u1, H - 0.5, 0, { only: 'Z', color: mulc(blue, R.range(0.9, 1.05)) }); g.box('metal_paint', u0, H - 0.5, -0.01, u1, H, 0, { only: 'Z', color: white });
      if (lod) continue;
      const f = (p, q, r, s, c = white) => g.box('metal_paint', p, q, 0, r, s, 0.025, { skip: 'z', color: c });
      f(u0, b, u0 + 0.05, H); f(u1 - 0.05, b, u1, H); f(u0 + 0.05, b, u1 - 0.05, b + 0.06); f(u0 + 0.05, H - 0.53, u1 - 0.05, H - 0.47);
      if (long) { if (side === 'f') { g.box('steel', u1 - 0.2, b + 0.9, 0, u1 - 0.14, b + 1.1, 0.06); warnSign(g, (u0 + u1) / 2, b + 1.0, 0.3, 0.006); } louvre(g, u0 + 0.2, u1 - 0.2, H - 0.42, H - 0.1, 0.004, mulc(white, 0.9)); vq(g, 'metal_rust', [[u0 + 0.05, b + 0.06, 0.003], [u1 - 0.05, b + 0.06, 0.003], [u1 - 0.05, b + 0.3, 0.003], [u0 + 0.05, b + 0.3, 0.003]], [mulc(blue, 2), mulc(blue, 2.4), mulc(blue, 2.2), mulc(blue, 2)]); }
      else warnSign(g, w / 2, b + 0.9, 0.36, 0.006);
    }
  });
  g.box('metal_paint', -L / 2 - 0.12, H, -D / 2 - 0.12, L / 2 + 0.12, H + 0.07, D / 2 + 0.12, { skip: lod ? 'y' : '', color: [0.5, 0.52, 0.53] });
  if (!lod) { g.quad('metal_paint', [-L / 2, H + 0.07, D / 2], [L / 2, H + 0.07, D / 2], [L / 2, H + 0.25, 0], [-L / 2, H + 0.25, 0], { color: [0.55, 0.57, 0.58] }); g.quad('metal_paint', [L / 2, H + 0.07, -D / 2], [-L / 2, H + 0.07, -D / 2], [-L / 2, H + 0.25, 0], [L / 2, H + 0.25, 0], { color: [0.5, 0.52, 0.53] }); for (const s of [-1, 1]) g.tri('metal_paint', [s * L / 2, H + 0.07, s * D / 2], [s * L / 2, H + 0.07, -s * D / 2], [s * L / 2, H + 0.25, 0], { color: [0.45, 0.47, 0.48] }); }
}
// guard booth / gatehouse: glazed on three sides, door at the side, overhanging roof with a coloured fascia
function guardBooth(g, lod, o) {
  const { L, D, H } = o, R = RNG(o.seed), flat = lod > 0, mat = o.mat || 'plaster', col = o.col || [1.3, 1.3, 1.25], rev = 0.12, zg = flat ? 0.005 : -rev + 0.05, fc = hex(0xe9e6da), trim = o.trim || hex(0x2f5f93);
  fourWalls(g, L, D, (side, w) => {
    const ops = [], after = [];
    const win = (a, b) => { ops.push([a, b, 0.95, 2.1]); after.push(() => { windowUnit(g, R, a, b, 0.95, 2.1, zg, { lod, frameCol: fc, sill: !lod, glass: R.chance(0.3) ? 'glass_lit' : 'glass', split: 0.5 }); }); };
    if (side === 'f') { if (w > 5) { win(0.5, 2.0); win(w - 2.0, w - 0.5); } else win(0.45, w - 0.45); }
    else if (side === 'r') { ops.push([0.35, 1.2, 0.1, 2.1]); after.push(() => { manDoor(g, R, 0.35, 1.2, 0.1, 2.1, zg, { lod, color: fc }); if (!lod) { g.box('glass', 0.47, 1.1, zg + 0.031, 1.08, 1.95, zg + 0.035, { only: 'Z' }); g.box('concrete', 0.2, 0, 0.03, 1.35, 0.1, 0.6, { skip: 'yz' }); } }); if (w > 2.6) win(1.6, w - 0.4); }
    else if (side === 'l') win(0.45, w - 0.45);
    else if (w > 3.5) win(w / 2 - 0.5, w / 2 + 0.5);
    plinth(g, 0, w, 0.25, ops, flat, PLC, 'concrete', 0.03);
    pwall(g, R, mat, 0, w, [0.25, H], ops, { color: col, rev, flat, gap: 0, tone: 0, shade: () => [0.82, 1] }); after.forEach((f) => f());
    if (flat) return;
    g.box('frame', 0, 0.25, 0, w, 0.9, 0.012, { only: 'Z', color: mulc(trim, 0.9) });                                         // painted dado
    if (side === 'b') acUnit(g, R, 0.4, 1.4, 0); if (side === 'f') wallLamp(g, w / 2, H - 0.05, 0, 0.5);
  });
  if (o.hip) {                                                                                                               // hipped sheet roof
    const ov = 0.45, x = L / 2 + ov, z = D / 2 + ov, rh = 1.1, rx = L / 2 - D / 2, rc = o.roofCol || hex(0x8c4a44).map((v) => v * 2.2);
    g.box('planks', -x, H - 0.02, -z, x, H + 0.1, z, { skip: 'Y', color: [0.75, 0.72, 0.66] });
    g.quad('ind_sheet', [-x, H + 0.1, z], [x, H + 0.1, z], [rx, H + rh, 0], [-rx, H + rh, 0], { color: rc }); g.quad('ind_sheet', [x, H + 0.1, -z], [-x, H + 0.1, -z], [-rx, H + rh, 0], [rx, H + rh, 0], { color: rc });
    g.tri('ind_sheet', [x, H + 0.1, z], [x, H + 0.1, -z], [rx, H + rh, 0], { color: mulc(rc, 0.9) }); g.tri('ind_sheet', [-x, H + 0.1, -z], [-x, H + 0.1, z], [-rx, H + rh, 0], { color: mulc(rc, 0.9) });
  } else {
    const ov = 0.4; g.box('ind_sandwich', -L / 2 - ov, H, -D / 2 - ov, L / 2 + ov, H + 0.08, D / 2 + ov + 0.3, { color: [0.9, 0.9, 0.9] }); g.box('frame', -L / 2 - ov - 0.01, H + 0.08, -D / 2 - ov - 0.01, L / 2 + ov + 0.01, H + 0.3, D / 2 + ov + 0.31, { skip: 'y', color: trim });
  }
}
const SM = { kind: 'merge', lods: 2 }, small = (name, size, doors, fn) => def('indsmall_' + name, { ...SM, size, doors }, fn);
const CREAM = hex(0xdbc7a6).map((v) => v * 1.6), WHITEWASH = [1.25, 1.22, 1.12], GREYP = hex(0xb4b7ba).map((v) => v * 1.5);
small('brick_a', [3, 3.1, 3], [[-0.35, 1.5, 0, 0.9]], (g, lod) => shedMasonry(g, lod, { L: 3, D: 3, H: 2.4, seed: 501, f: [['door', 0.7, 0.9], ['slit', 2.0, 0.6]], r: [['slit', 1.1, 0.8]] }));
small('brick_b', [4, 3.2, 3], [[-0.95, 1.5, 0, 0.9]], (g, lod) => shedMasonry(g, lod, { L: 4, D: 3, H: 2.5, seed: 502, mat: 'plaster', col: CREAM, f: [['door', 0.6, 0.9], ['win', 2.2, 1.2]], l: [['slit', 1.1, 0.8]] }));
small('brick_c', [5, 3.0, 4], [[0.95, 2, 0, 0.9]], (g, lod) => shedMasonry(g, lod, { L: 5, D: 4, H: 2.7, seed: 503, mat: 'plaster_white', col: [1, 1, 1], roof: 'slab', f: [['win', 0.6, 1.3], ['door', 3.0, 0.9]], r: [['win', 1.3, 1.2]], b: [['slit', 2.0, 1.0]] }));
small('brick_d', [6, 3.3, 4], [[-2.25, 2, 0, 0.9], [2.25, 2, 0, 0.9]], (g, lod) => {                                         // public toilet: a door at each end of the front behind brick screens, vent slits
  shedMasonry(g, lod, { L: 6, D: 4, H: 2.6, seed: 504, col: [1, 1, 1], lamp: false, f: [['door', 0.3, 0.9], ['slit', 1.8, 0.7], ['slit', 3.5, 0.7], ['door', 4.8, 0.9]], b: [['slit', 1.0, 0.8], ['slit', 4.2, 0.8]], l: [['slit', 1.6, 0.8]], r: [['slit', 1.6, 0.8]] });
  for (const s of [-1, 1]) { g.box(BRK, s * 1.55 - 0.12, 0, 2, s * 1.55 + 0.12, 2.0, 3.3, { skip: 'yz' }); g.box('concrete', s * 1.55 - 0.15, 2.0, 1.98, s * 1.55 + 0.15, 2.07, 3.33, { skip: 'yz' }); }
  if (!lod) g.box('frame', -3.001, 0.3, 2.001, 3.001, 1.3, 2.012, { only: 'Z', color: [0.75, 0.78, 0.8] });
});
small('brick_e', [6, 3.4, 5], [[-1.2, 2.5, 0, 2.6], [1.85, 2.5, 0, 0.9]], (g, lod) => shedMasonry(g, lod, { L: 6, D: 5, H: 2.7, seed: 505, f: [['gate', 0.5, 2.6], ['door', 4.4, 0.9]], r: [['win', 1.8, 1.3]], b: [['slit', 2.5, 1.0]] }));
small('brick_f', [8, 3.6, 6], [[-2.3, 3, 0, 2.6], [0.9, 3, 0, 2.6]], (g, lod) => shedMasonry(g, lod, { L: 8, D: 6, H: 2.8, rise: 0.7, seed: 506, mat: 'plaster', col: GREYP, f: [['gate', 0.4, 2.6], ['gate', 3.6, 2.6], ['win', 6.5, 1.1]], l: [['win', 2.2, 1.3]], r: [['door', 1.0, 0.9], ['win', 3.4, 1.3]] }));
const MC = [0x55705a, 0x6f8fa8, 0x8a5a44, 0xb9bcc0, 0x7a7f6a].map((h) => hex(h).map((v) => v * 0.9));
small('metal_a', [3, 2.6, 3], [[0, 1.5, 0, 1.0]], (g, lod) => shedMetal(g, lod, { L: 3, D: 3, H: 2.2, col: MC[0], seed: 511, doors: [[1.0, 1.0]] }));
small('metal_b', [4, 2.6, 3], [[0, 1.5, 0, 2.2]], (g, lod) => shedMetal(g, lod, { L: 4, D: 3, H: 2.25, col: MC[3], doorCol: MC[1], seed: 512, doors: [[0.9, 2.2]] }));
small('metal_c', [6, 2.6, 3.5], [[3, 0, Math.PI / 2, 2.9]], (g, lod) => shedMetal(g, lod, { L: 6, D: 3.5, H: 2.2, col: MC[2], seed: 513, endDoor: true, rise: 0.2 }));
small('metal_d', [6, 2.7, 4], [[-1.5, 2, 0, 2.2], [1.6, 2, 0, 1.0]], (g, lod) => shedMetal(g, lod, { L: 6, D: 4, H: 2.3, col: MC[1], seed: 514, doors: [[0.4, 2.2], [4.1, 1.0]] }));
small('metal_e', [8, 3.2, 6], [[-0.5, 3, 0, 2.6]], (g, lod) => shedMetal(g, lod, { L: 8, D: 6, H: 2.6, col: MC[4], doorCol: MC[2], seed: 515, rise: 0.5, doors: [[2.2, 2.6], [6.2, 1.0]] }));
small('tp_a', [6, 3.9, 5], [[-1.5, 2.5, 0, 1.6], [1.5, 2.5, 0, 1.6]], (g, lod) => tpBrick(g, lod, { L: 6, D: 5, H: 3.6, mat: 'plaster', col: CREAM, seed: 521 }));
small('tp_b', [4.5, 3.6, 3.6], [[0, 1.8, 0, 1.6]], (g, lod) => tpBrick(g, lod, { L: 4.5, D: 3.6, H: 3.3, mat: BRK, col: [1, 1, 1], seed: 522 }));
small('tp_c', [5, 2.9, 3], [[0, 1.5, 0, 1.5]], (g, lod) => tpSteel(g, lod, { L: 5, D: 3, H: 2.6, seed: 523 }));
small('tp_d', [3.2, 2.7, 2.4], [[0, 1.2, 0, 1.5]], (g, lod) => tpSteel(g, lod, { L: 3.2, D: 2.4, H: 2.4, seed: 524, col: hex(0x6f8fa8) }));
small('guard_a', [3, 3.0, 3], [[1.5, 0.7, Math.PI / 2, 0.85]], (g, lod) => guardBooth(g, lod, { L: 3, D: 3, H: 2.6, seed: 531, mat: 'ind_sandwich', col: [0.95, 0.95, 0.95] }));
small('guard_b', [4, 3.0, 3], [[2, 0.7, Math.PI / 2, 0.85]], (g, lod) => guardBooth(g, lod, { L: 4, D: 3, H: 2.6, seed: 532, col: CREAM, trim: hex(0x3d5a4c) }));
small('guard_c', [6, 3.9, 4], [[3, 1.2, Math.PI / 2, 0.85]], (g, lod) => guardBooth(g, lod, { L: 6, D: 4, H: 2.8, seed: 533, col: WHITEWASH, trim: hex(0x6b3a30), hip: true }));
const variants = (list) => list.map(([part, L, D]) => ({ part: 'indsmall_' + part, size: [L, D], levels: 1, fill: [0.8, 1] }));
defFamily('outbrick', { type: 'prefab', use: { struct: ['SMALL'], levels: [1, 2], weight: 4 }, variants: variants([['brick_a', 3, 3], ['brick_b', 4, 3], ['brick_c', 5, 4], ['brick_d', 6, 4], ['brick_e', 6, 5], ['brick_f', 8, 6]]), tintMats: [BRK], tints: [[1, 1, 1], [0.94, 0.93, 0.9], [1.05, 1.0, 0.93]] });
defFamily('outmetal', { type: 'prefab', use: { struct: ['SMALL'], levels: [1, 1], weight: 3 }, variants: variants([['metal_a', 3, 3], ['metal_b', 4, 3], ['metal_c', 6, 3.5], ['metal_d', 6, 4], ['metal_e', 8, 6]]) });
defFamily('outtp', { type: 'prefab', use: { struct: ['SMALL'], levels: [1, 2], weight: 0.8 }, variants: variants([['tp_a', 6, 5], ['tp_b', 4.5, 3.6], ['tp_c', 5, 3], ['tp_d', 3.2, 2.4]]) });
defFamily('outguard', { type: 'prefab', use: { struct: ['SMALL'], levels: [1, 1], weight: 0.7 }, variants: variants([['guard_a', 3, 3], ['guard_b', 4, 3], ['guard_c', 6, 4]]) });
