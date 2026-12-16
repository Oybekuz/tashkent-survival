// Furniture: instanced parts placed by furnish.js. Local frame: origin at the centre of the footprint on the floor, front toward +z,
// back toward -z (against a wall). Sizes are real (metres). Each part's footprint is FURN[name] = [w, d, h, flags]; flags:
//   low   fits under a window sill (h <= 0.9)       wall  must stand against a wall      free  stands in the room (tables, gondolas)
// Colours come from the instance tint (vertex colour x tint), so one part serves many finishes.
import { def, PARTS } from './index.js';

export const FURN = {};
// Loot of furniture registered by family files: FURN_LOOT[name] = loot table type, or (kind) => type (gamedata.js containerType falls back to it)
export const FURN_LOOT = {};
// colours below are written as sRGB (what you see); the builder converts them to the linear values the kit stores
const lin1 = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const linC = (c) => c && c.map(lin1);
function srgb(g) {
  const w = (f) => (...a) => { const o = a[a.length - 1]; if (o && typeof o === 'object' && !Array.isArray(o) && o.color) a[a.length - 1] = { ...o, color: linC(o.color) }; return f.apply(g, a); };
  return { box: w(g.box), quad: w(g.quad), bar: w(g.bar), cyl: w(g.cyl) };
}
export const SOFT = new Set(['sofa', 'armchair', 'bed_double', 'floor_carpet', 'wall_carpet', 'sufa']);
const W = (n, fp, build) => { FURN[n] = fp; def('furn_' + n, { kind: 'instance', lods: 2, maxDist: 60, size: fp.slice(0, 3) }, (g, lod, o) => build(srgb(g), lod, o)); };
const wood = [0.62, 0.45, 0.3], dark = [0.32, 0.22, 0.15], white = [0.92, 0.91, 0.88], steel = [0.55, 0.56, 0.57], black = [0.08, 0.08, 0.09];
const fabric = [0.62, 0.55, 0.48];

// ---- homes
W('sofa', [2.0, 0.88, 0.85, 'low wall'], (g, lod) => {
  g.box('cloth', -1.0, 0.1, -0.44, 1.0, 0.45, 0.44, { color: fabric });                 // seat block
  g.box('cloth', -1.0, 0.45, -0.44, 1.0, 0.85, -0.22, { color: fabric });               // back
  for (const s of [-1, 1]) g.box('cloth', s * 1.0 - (s > 0 ? 0.2 : 0), 0.1, -0.44, s * 1.0 + (s < 0 ? 0.2 : 0), 0.65, 0.44, { color: fabric.map((v) => v * 0.9) });   // arms
  if (!lod) { for (const x of [-0.45, 0.45]) g.box('cloth', x - 0.38, 0.45, -0.2, x + 0.38, 0.55, 0.4, { color: fabric.map((v) => v * 1.06) });          // cushions
    for (const [x, z] of [[-0.9, -0.38], [0.9, -0.38], [-0.9, 0.38], [0.9, 0.38]]) g.box('wood', x - 0.03, 0, z - 0.03, x + 0.03, 0.1, z + 0.03, { color: dark }); }
});
W('armchair', [0.85, 0.85, 0.85, 'low wall'], (g, lod) => {
  g.box('cloth', -0.42, 0.1, -0.42, 0.42, 0.45, 0.42, { color: fabric }); g.box('cloth', -0.42, 0.45, -0.42, 0.42, 0.85, -0.22, { color: fabric });
  for (const s of [-1, 1]) g.box('cloth', s * 0.42 - (s > 0 ? 0.13 : 0), 0.1, -0.42, s * 0.42 + (s < 0 ? 0.13 : 0), 0.62, 0.42, { color: fabric.map((v) => v * 0.9) });
});
W('bed_double', [1.65, 2.1, 1.0, 'wall'], (g, lod) => {
  g.box('wood', -0.82, 0, -1.05, 0.82, 0.32, 1.05, { color: wood });                       // frame
  g.box('cloth', -0.78, 0.32, -1.0, 0.78, 0.52, 1.0, { color: white });                   // mattress + sheet
  g.box('cloth', -0.8, 0.52, -0.25, 0.8, 0.56, 1.02, { color: [0.55, 0.32, 0.3] });        // blanket
  g.box('wood', -0.82, 0, -1.05, 0.82, 1.0, -0.98, { color: wood });                       // headboard
  if (!lod) for (const x of [-0.4, 0.4]) g.box('cloth', x - 0.3, 0.52, -0.95, x + 0.3, 0.64, -0.6, { color: white });   // pillows
});
W('bed_single', [0.95, 2.05, 0.9, 'low wall'], (g, lod) => {
  g.box('metal_paint', -0.47, 0, -1.02, 0.47, 0.35, 1.02, { color: [0.3, 0.32, 0.35] }); g.box('cloth', -0.44, 0.35, -0.98, 0.44, 0.5, 0.98, { color: white });
  g.box('cloth', -0.46, 0.5, -0.2, 0.46, 0.53, 1.0, { color: [0.35, 0.4, 0.5] }); g.box('metal_paint', -0.47, 0, -1.02, 0.47, 0.9, -0.98, { color: [0.3, 0.32, 0.35] });
  if (!lod) g.box('cloth', -0.3, 0.5, -0.94, 0.3, 0.6, -0.65, { color: white });
});
W('wardrobe', [1.2, 0.6, 2.1, 'wall'], (g, lod) => {
  g.box('wood', -0.6, 0, -0.3, 0.6, 2.1, 0.3, { color: wood });
  if (!lod) { g.box('wood', -0.003, 0.05, 0.3, 0.003, 2.05, 0.305, { only: 'Z', color: dark }); for (const x of [-0.06, 0.06]) g.box('steel', x - 0.01, 1.0, 0.3, x + 0.01, 1.2, 0.33, { color: steel }); }
});
W('chest', [1.0, 0.5, 0.85, 'low wall'], (g, lod) => {
  g.box('wood', -0.5, 0.05, -0.25, 0.5, 0.85, 0.25, { color: wood });
  if (!lod) for (const y of [0.25, 0.5, 0.72]) { g.box('wood', -0.48, y - 0.005, 0.25, 0.48, y + 0.005, 0.255, { only: 'Z', color: dark }); g.box('steel', -0.08, y + 0.08, 0.25, 0.08, y + 0.1, 0.28, { color: steel }); }
});
W('tv_stand', [1.4, 0.45, 1.15, 'low wall'], (g, lod) => {
  g.box('wood', -0.7, 0, -0.22, 0.7, 0.5, 0.22, { color: dark });
  g.box('plastic', -0.5, 0.52, -0.08, 0.5, 1.12, -0.03, { color: black }); g.box('plastic', -0.12, 0.5, -0.12, 0.12, 0.52, 0.0, { color: black });
  if (!lod) g.box('glass', -0.48, 0.54, -0.03, 0.48, 1.1, -0.028, { only: 'Z' });
});
W('table_set', [1.9, 1.8, 0.95, 'free'], (g, lod) => {                     // dining table with four chairs
  g.box('wood', -0.6, 0.72, -0.4, 0.6, 0.76, 0.4, { color: wood });
  for (const [x, z] of [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]]) g.box('wood', x - 0.03, 0, z - 0.03, x + 0.03, 0.72, z + 0.03, { color: wood });
  for (const [x, z, f] of [[-0.3, -0.72, 1], [0.3, -0.72, 1], [-0.3, 0.72, -1], [0.3, 0.72, -1]]) chair(g, x, z, f, lod, wood);
});
function chair(g, x, z, f, lod, col) {
  g.box('wood', x - 0.21, 0.43, z - 0.2, x + 0.21, 0.47, z + 0.2, { color: col });
  g.box('wood', x - 0.21, 0.47, z - f * 0.2 - 0.02, x + 0.21, 0.92, z - f * 0.2 + 0.02, { color: col });
  if (!lod) for (const [dx, dz] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) g.box('wood', x + dx - 0.02, 0, z + dz - 0.02, x + dx + 0.02, 0.43, z + dz + 0.02, { color: col });
}
W('kitchen', [2.4, 0.62, 2.2, 'wall'], (g, lod) => {                        // counter run: cupboards, sink, stove, wall cabinets
  g.box('wood', -1.2, 0.08, -0.3, 1.2, 0.86, 0.3, { color: white }); g.box('marble', -1.2, 0.86, -0.31, 1.2, 0.9, 0.31, { color: [0.75, 0.73, 0.7] });
  g.box('plastic', -1.2, 0, -0.26, 1.2, 0.08, 0.26, { color: [0.2, 0.2, 0.2] });
  g.box('steel', -0.9, 0.84, -0.2, -0.4, 0.905, 0.2, { only: 'Y', color: steel });                                     // sink
  g.box('metal_dark', 0.35, 0.9, -0.25, 0.95, 0.92, 0.25, { color: black });                                              // hob
  g.box('wood', -1.2, 1.45, -0.3, 1.2, 2.15, 0.02, { color: white });                                                     // wall cabinets
  if (!lod) { for (let x = -0.9; x < 1.2; x += 0.6) { g.box('wood', x - 0.002, 0.1, 0.3, x + 0.002, 0.84, 0.305, { only: 'Z', color: [0.7, 0.7, 0.68] }); g.box('steel', x + 0.2, 0.7, 0.3, x + 0.36, 0.72, 0.32, { color: steel }); }
    g.bar('steel', [-0.55, 0.9, -0.22], [-0.55, 1.15, -0.22], 0.012, 0.012, { seg: 4 }); g.bar('steel', [-0.55, 1.15, -0.22], [-0.55, 1.12, -0.05], 0.012, 0.012, { seg: 4 }); }
});
W('fridge', [0.6, 0.65, 1.8, 'wall'], (g, lod) => {
  g.box('plastic', -0.3, 0, -0.32, 0.3, 1.8, 0.32, { color: white });
  if (!lod) { g.box('plastic', -0.29, 1.15, 0.32, 0.29, 1.16, 0.33, { only: 'Z', color: [0.7, 0.7, 0.7] }); g.box('steel', 0.2, 1.25, 0.32, 0.23, 1.55, 0.36, { color: steel }); g.box('steel', 0.2, 0.75, 0.32, 0.23, 1.05, 0.36, { color: steel }); }
});
W('bath', [1.7, 0.75, 0.6, 'low wall'], (g, lod) => {
  g.box('plastic', -0.85, 0, -0.37, 0.85, 0.58, 0.37, { skip: 'Y', color: white });
  g.box('plastic', -0.78, 0.2, -0.3, 0.78, 0.58, 0.3, { only: 'Y', color: [0.8, 0.82, 0.82] });
  for (const [x0, x1, z0, z1] of [[-0.85, 0.85, -0.37, -0.3], [-0.85, 0.85, 0.3, 0.37], [-0.85, -0.78, -0.3, 0.3], [0.78, 0.85, -0.3, 0.3]]) g.box('plastic', x0, 0.56, z0, x1, 0.6, z1, { color: white });
});
W('toilet', [0.42, 0.68, 0.8, 'low wall'], (g, lod) => {
  g.box('plastic', -0.17, 0, -0.05, 0.17, 0.4, 0.3, { color: white }); g.box('plastic', -0.19, 0.4, -0.08, 0.19, 0.44, 0.33, { color: white });
  g.box('plastic', -0.2, 0.4, -0.34, 0.2, 0.8, -0.14, { color: white });
});
W('basin', [0.55, 0.45, 0.88, 'low wall'], (g, lod) => {
  g.box('plastic', -0.1, 0, -0.22, 0.1, 0.78, -0.08, { color: white }); g.box('plastic', -0.27, 0.78, -0.22, 0.27, 0.88, 0.22, { color: white });
  g.box('steel', -0.02, 0.88, -0.2, 0.02, 1.0, -0.12, { color: steel });
});
W('bookshelf', [0.9, 0.35, 1.9, 'wall'], (g, lod) => {
  g.box('wood', -0.45, 0, -0.17, 0.45, 1.9, -0.15, { color: wood });
  for (const x of [-0.45, 0.43]) g.box('wood', x, 0, -0.17, x + 0.02, 1.9, 0.17, { color: wood });
  for (let y = 0; y <= 1.9; y += 0.38) g.box('wood', -0.43, y, -0.15, 0.43, y + 0.02, 0.17, { color: wood });
  if (!lod) { const cols = [[0.5, 0.2, 0.18], [0.2, 0.3, 0.45], [0.7, 0.62, 0.45], [0.25, 0.35, 0.25]]; let k = 0;
    for (let y = 0.02; y < 1.8; y += 0.38) for (let x = -0.42; x < 0.38; x += 0.07 + (k % 3) * 0.01) g.box('frame', x, y, -0.12, x + 0.05, y + 0.22 + (k % 4) * 0.025, 0.12, { color: cols[k++ % 4] }); }
});
W('desk', [1.3, 1.25, 1.0, 'free'], (g, lod) => {                          // desk + chair in front of it
  g.box('wood', -0.65, 0.72, -0.62, 0.65, 0.75, -0.02, { color: wood }); g.box('wood', -0.65, 0, -0.62, -0.6, 0.72, -0.02, { color: wood }); g.box('wood', 0.6, 0, -0.62, 0.65, 0.72, -0.02, { color: wood });
  g.box('wood', 0.15, 0.05, -0.6, 0.6, 0.72, -0.1, { color: wood }); chair(g, 0, 0.3, -1, lod, dark);
});
W('cabinet', [0.5, 0.6, 1.3, 'wall'], (g, lod) => {                         // filing cabinet
  g.box('metal_paint', -0.25, 0, -0.3, 0.25, 1.3, 0.3, { color: [0.6, 0.62, 0.6] });
  if (!lod) for (let y = 0.32; y < 1.3; y += 0.32) g.box('steel', -0.08, y - 0.04, 0.3, 0.08, y - 0.02, 0.33, { color: steel });
});
// ---- Uzbek touches
W('wall_carpet', [1.6, 0.04, 2.1, 'wall'], (g, lod) => { g.box('carpet', -0.8, 0.5, -0.02, 0.8, 2.1, 0.0, { only: 'Z', fit: true, color: [0.75, 0.25, 0.22] }); });
W('floor_carpet', [2.5, 3.5, 0.02, 'free floor'], (g, lod) => { g.box('carpet', -1.25, 0, -1.75, 1.25, 0.012, 1.75, { only: 'Y', fit: true, color: [0.7, 0.22, 0.2] }); });
W('sufa', [2.6, 2.0, 0.4, 'free'], (g, lod) => {                           // xontaxta (low table) with kurpacha mattresses on three sides
  g.box('wood', -0.6, 0.3, -0.4, 0.6, 0.35, 0.4, { color: dark });
  for (const [x, z] of [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]]) g.box('wood', x - 0.03, 0, z - 0.03, x + 0.03, 0.3, z + 0.03, { color: dark });
  const kc = [[0.6, 0.18, 0.2], [0.18, 0.3, 0.55], [0.75, 0.55, 0.15]];
  for (const [x0, x1, z0, z1, ci] of [[-1.3, 1.3, -1.0, -0.55, 0], [-1.3, -0.85, -0.5, 0.95, 1], [0.85, 1.3, -0.5, 0.95, 2]]) g.box('cloth', x0, 0, z0, x1, 0.1, z1, { color: kc[ci] });
});
W('guest_table', [3.0, 2.3, 0.77, 'free'], (g, lod) => {                    // long table for guests (dasturxon), eight chairs; h = the table top (the chair backs reach 0.95 but are not stood on)
  g.box('wood', -1.4, 0.72, -0.48, 1.4, 0.76, 0.48, { color: wood }); g.box('cloth', -1.42, 0.76, -0.5, 1.42, 0.765, 0.5, { color: [0.92, 0.9, 0.84] });
  for (const [x, z] of [[-1.3, -0.4], [1.3, -0.4], [-1.3, 0.4], [1.3, 0.4]]) g.box('wood', x - 0.035, 0, z - 0.035, x + 0.035, 0.72, z + 0.035, { color: wood });
  for (const x of [-1.05, -0.35, 0.35, 1.05]) { chair(g, x, -0.82, 1, lod, wood); chair(g, x, 0.82, -1, lod, wood); }
});
W('vitrine', [1.6, 0.45, 1.9, 'wall'], (g, lod) => {                       // glass-front display cabinet for crockery
  g.box('wood', -0.8, 0, -0.22, 0.8, 1.9, 0.22, { skip: 'Z', color: dark }); g.box('wood', -0.8, 0, 0.18, 0.8, 0.85, 0.22, { only: 'Z', color: dark });
  g.box('glass', -0.78, 0.87, 0.2, 0.78, 1.85, 0.205, { only: 'Z', fit: true });
  if (!lod) for (const y of [1.18, 1.5]) { g.box('wood', -0.78, y, -0.2, 0.78, y + 0.02, 0.18, { color: dark }); for (let x = -0.65; x < 0.7; x += 0.22) g.box('plastic', x - 0.06, y + 0.02, -0.05, x + 0.06, y + 0.14, 0.05, { color: white }); }
});
// ---- shops, offices, schools, hospitals
W('shelf', [1.5, 0.5, 1.9, 'wall'], (g, lod) => goodsShelf(g, lod, 1.5, 0.5, 1.9, false));
W('gondola', [1.5, 1.0, 1.6, 'free'], (g, lod) => goodsShelf(g, lod, 1.5, 1.0, 1.6, true));
function goodsShelf(g, lod, w, d, h, two) {
  const z0 = -d / 2, z1 = d / 2, back = two ? 0 : z0;
  g.box('metal_paint', -w / 2, 0, back - 0.02, w / 2, h, back + 0.02, { color: [0.85, 0.85, 0.83] });
  for (let y = 0.12; y < h; y += 0.42) {
    for (const [a, b] of two ? [[z0, -0.02], [0.02, z1]] : [[z0 + 0.02, z1]]) {
      g.box('metal_paint', -w / 2, y, a, w / 2, y + 0.025, b, { color: [0.85, 0.85, 0.83] });
      if (!lod) { const cols = [[0.8, 0.3, 0.2], [0.9, 0.75, 0.3], [0.3, 0.5, 0.7], [0.4, 0.6, 0.3], [0.85, 0.85, 0.8]]; let k = Math.floor(y * 7);
        for (let x = -w / 2 + 0.05; x < w / 2 - 0.12; x += 0.14) { const c = cols[k++ % cols.length], hh = 0.12 + (k % 3) * 0.06; g.box('plastic', x, y + 0.025, a + 0.04, x + 0.11, y + 0.025 + hh, b - 0.04, { color: c }); } }
    }
  }
  for (const x of [-w / 2, w / 2 - 0.03]) g.box('metal_paint', x, 0, z0, x + 0.03, h, z1, { color: [0.7, 0.7, 0.7] });
}
W('counter', [1.8, 0.6, 1.25, 'free'], (g, lod) => {                      // shop counter with a till
  g.box('wood', -0.9, 0, -0.3, 0.9, 1.0, 0.3, { color: [0.75, 0.72, 0.68] }); g.box('marble', -0.92, 1.0, -0.32, 0.92, 1.04, 0.32, { color: [0.6, 0.58, 0.55] });
  g.box('plastic', 0.3, 1.04, -0.15, 0.65, 1.12, 0.15, { color: black }); g.box('plastic', 0.35, 1.12, -0.12, 0.6, 1.25, -0.08, { color: black });
});
W('school_desk', [1.2, 1.05, 0.95, 'free'], (g, lod) => {                 // two-seat school desk with two chairs behind it (pupils face -z)
  g.box('wood', -0.6, 0.7, -0.5, 0.6, 0.73, -0.05, { color: [0.75, 0.62, 0.42] });
  for (const x of [-0.56, 0.56]) g.box('metal_paint', x - 0.02, 0, -0.45, x + 0.02, 0.7, -0.1, { color: [0.2, 0.35, 0.5] });
  for (const x of [-0.3, 0.3]) chair(g, x, 0.25, -1, lod, [0.2, 0.35, 0.5]);
});
W('blackboard', [2.4, 0.08, 2.1, 'wall'], (g, lod) => {
  g.box('wood', -1.2, 0.85, -0.04, 1.2, 2.05, 0.0, { color: dark }); g.box('frame', -1.15, 0.9, 0.0, 1.15, 2.0, 0.005, { only: 'Z', color: [0.12, 0.2, 0.16] });
  if (!lod) g.box('wood', -1.2, 0.84, -0.04, 1.2, 0.87, 0.08, { color: dark });
});
W('hospital_bed', [1.0, 2.1, 1.0, 'low wall'], (g, lod) => {
  g.box('metal_paint', -0.48, 0.3, -1.03, 0.48, 0.5, 1.03, { color: white }); g.box('cloth', -0.45, 0.5, -1.0, 0.45, 0.62, 1.0, { color: [0.8, 0.86, 0.88] });
  for (const z of [-1.03, 1.0]) g.box('metal_paint', -0.48, 0.0, z, 0.48, z < 0 ? 1.0 : 0.8, z + 0.03, { color: white });
  if (!lod) for (const [x, z] of [[-0.42, -0.95], [0.42, -0.95], [-0.42, 0.95], [0.42, 0.95]]) g.box('steel', x - 0.02, 0, z - 0.02, x + 0.02, 0.3, z + 0.02, { color: steel });
});
// ---- industrial
W('rack', [2.7, 1.0, 3.0, 'free'], (g, lod) => {                          // pallet rack with goods
  const o = [0.95, 0.45, 0.12];
  for (const x of [-1.35, 1.32]) for (const z of [-0.5, 0.47]) g.box('metal_paint', x, 0, z, x + 0.03, 3.0, z + 0.03, { color: [0.2, 0.35, 0.6] });
  for (const y of [0.1, 1.5, 2.9]) for (const z of [-0.5, 0.45]) g.box('metal_paint', -1.35, y, z, 1.35, y + 0.08, z + 0.05, { color: o });
  for (const y of [0.18, 1.58]) for (const x of [-0.7, 0.7]) { g.box('planks', x - 0.6, y, -0.4, x + 0.6, y + 0.12, 0.4, { color: [0.8, 0.7, 0.55] }); g.box('cloth', x - 0.55, y + 0.12, -0.38, x + 0.55, y + 0.95 - (x > 0 ? 0.2 : 0), 0.38, { color: [0.66, 0.53, 0.36] }); }   // goods in cardboard
});
W('pallet', [1.2, 0.8, 0.9, 'free'], (g, lod) => {
  g.box('planks', -0.6, 0, -0.4, 0.6, 0.14, 0.4, { color: [0.8, 0.7, 0.55] });
  g.box('cloth', -0.55, 0.14, -0.36, 0.05, 0.62, 0.36, { color: [0.62, 0.5, 0.36] }); g.box('cloth', 0.08, 0.14, -0.36, 0.55, 0.9, 0.36, { color: [0.58, 0.47, 0.34] });
});
W('workbench', [2.0, 0.8, 1.0, 'wall'], (g, lod) => {
  g.box('wood', -1.0, 0.85, -0.4, 1.0, 0.9, 0.4, { color: [0.55, 0.42, 0.28] });
  for (const x of [-0.95, 0.9]) for (const z of [-0.35, 0.3]) g.box('metal_paint', x, 0, z, x + 0.05, 0.85, z + 0.05, { color: [0.3, 0.32, 0.34] });
  g.box('metal_paint', -1.0, 0.2, -0.4, 1.0, 0.23, 0.4, { color: [0.3, 0.32, 0.34] });
  if (!lod) { g.box('metal_dark', 0.5, 0.9, -0.2, 0.8, 1.0, 0.1, { color: [0.2, 0.25, 0.4] }); g.box('steel', -0.6, 0.9, -0.1, -0.2, 0.93, 0.0, { color: steel }); }
});
// industrial rooms (fam_industrial.js): machine tools, lockers, tyre stacks, boilers, pumps, transformers
W('lathe', [2.0, 0.8, 1.35, 'free'], (g, lod) => {                         // engine lathe in machine-shop green: two pedestals, bed, headstock, chuck, tailstock
  const c = [0.42, 0.52, 0.47];
  for (const x of [-0.95, 0.45]) g.box('metal_paint', x, 0, -0.32, x + 0.5, 0.8, 0.32, { color: c });
  g.box('metal_paint', -1.0, 0.8, -0.28, 1.0, 0.98, 0.22, { color: [0.36, 0.44, 0.4] }); g.box('metal_paint', -1.0, 0.98, -0.35, -0.45, 1.35, 0.25, { color: c });
  g.box('metal_paint', 0.55, 0.98, -0.18, 0.85, 1.22, 0.12, { color: c }); g.box('metal_dark', -0.9, 0.3, 0.32, 0.9, 0.36, 0.38, {});
  if (!lod) { g.cyl('steel', -0.4, -0.03, 1.08, 1.12, 0.16, 0.16, { seg: 8, color: steel }); g.box('steel', -0.3, 1.05, -0.06, 0.55, 1.09, 0.0, { color: steel }); g.box('metal_paint', -0.2, 0.98, 0.0, 0.1, 1.1, 0.3, { color: [0.3, 0.36, 0.33] }); }
});
W('locker', [0.9, 0.5, 1.85, 'wall'], (g, lod) => {                        // steel locker bank, three doors with vents
  const c = [0.6, 0.64, 0.68]; g.box('metal_paint', -0.45, 0.05, -0.25, 0.45, 1.85, 0.25, { color: c }); g.box('metal_paint', -0.43, 0, -0.22, 0.43, 0.05, 0.22, { color: black });
  if (!lod) for (let i = 0; i < 3; i++) { const x = -0.45 + i * 0.3; g.box('metal_dark', x + 0.003, 0.08, 0.25, x + 0.007, 1.82, 0.252, {}); g.box('steel', x + 0.22, 0.95, 0.25, x + 0.25, 1.05, 0.27, { color: steel });
    for (const y of [1.55, 1.6, 1.65]) g.box('metal_dark', x + 0.08, y, 0.25, x + 0.22, y + 0.015, 0.252, {}); }
});
W('tyres', [0.7, 0.7, 0.86, 'free'], (g, lod) => {                         // stack of four car tyres
  for (let k = 0; k < 4; k++) { const y = k * 0.215; g.cyl('rubber', (k % 2) * 0.02, 0, y, y + 0.2, 0.33, 0.33, { seg: lod ? 6 : 12, color: [0.22, 0.22, 0.21] }); }
});
W('boiler', [2.4, 1.3, 2.0, 'free'], (g, lod) => {                         // horizontal fire-tube boiler on saddles, burner at one end, flue up
  const c = [0.78, 0.79, 0.78]; g.bar('metal_paint', [-1.0, 1.0, 0], [1.0, 1.0, 0], 0.6, 0.6, { seg: lod ? 6 : 12, color: c });
  for (const x of [-0.7, 0.7]) g.box('metal_paint', x - 0.12, 0, -0.5, x + 0.12, 0.6, 0.5, { color: [0.3, 0.3, 0.32] });
  g.box('metal_paint', -1.2, 0.6, -0.35, -1.0, 1.4, 0.35, { color: [0.7, 0.18, 0.12] });
  if (!lod) { g.cyl('steel', 0.7, 0, 1.6, 2.0, 0.18, 0.18, { seg: 8, color: [0.5, 0.5, 0.5] }); g.box('metal_dark', -1.18, 1.1, 0.35, -1.02, 1.3, 0.4, {}); g.bar('metal_paint', [0.2, 0.6, 0.62], [0.2, 1.6, 0.62], 0.05, 0.05, { seg: 6, color: [0.2, 0.35, 0.6] }); }
});
W('pump', [1.3, 0.6, 0.9, 'free'], (g, lod) => {                           // centrifugal pump on a base frame: motor, coupling guard, volute
  g.box('metal_paint', -0.65, 0, -0.3, 0.65, 0.15, 0.3, { color: [0.3, 0.3, 0.32] });
  g.bar('metal_paint', [-0.6, 0.45, 0], [0.05, 0.45, 0], 0.25, 0.25, { seg: lod ? 6 : 10, color: [0.2, 0.38, 0.62] }); g.cyl('metal_paint', 0.35, 0, 0.15, 0.85, 0.28, 0.24, { seg: lod ? 6 : 10, color: [0.2, 0.38, 0.62] });
  if (!lod) { g.box('metal_paint', 0.05, 0.3, -0.12, 0.12, 0.6, 0.12, { color: [0.85, 0.65, 0.1] }); g.bar('steel', [0.35, 0.5, 0], [0.35, 0.5, -0.3], 0.1, 0.1, { seg: 8, color: steel }); }
});
W('transformer', [1.6, 1.1, 1.9, 'free'], (g, lod) => {                   // oil-filled distribution transformer: tank, cooling fins, three bushings
  const c = [0.52, 0.55, 0.56]; g.box('metal_paint', -0.6, 0.1, -0.35, 0.6, 1.4, 0.35, { color: c }); g.box('metal_paint', -0.7, 0, -0.45, 0.7, 0.1, 0.45, { color: [0.3, 0.3, 0.3] });
  for (const s of [-1, 1]) g.box('metal_paint', -0.55, 0.2, s > 0 ? 0.35 : -0.5, 0.55, 1.25, s > 0 ? 0.5 : -0.35, { color: c.map((v) => v * 0.9) });
  for (let i = 0; i < 3; i++) g.cyl('frame', -0.35 + i * 0.35, 0, 1.4, 1.75, 0.05, 0.035, { seg: lod ? 4 : 6, color: [0.55, 0.32, 0.22] });
  if (!lod) { g.cyl('metal_paint', 0.45, -0.2, 1.4, 1.65, 0.12, 0.12, { seg: 8, color: c }); for (let x = -0.5; x <= 0.5; x += 0.1) for (const s of [-1, 1]) g.box('metal_paint', x, 0.2, s > 0 ? 0.5 : -0.52, x + 0.015, 1.25, s > 0 ? 0.52 : -0.5, { color: c.map((v) => v * 0.8) }); }
});
// ---- the fire board (pozharniy shchit, owner 2026-12-16): fire regulations put one by the entrance of warehouses, workshops,
// garages, schools and markets. A red steel board with a fire axe, a crowbar, a hook, two conical buckets and a shovel, and the red
// sand box beside it. Placed by furnish.js (fireRooms) on a free solid wall of a big building's ground floor; loot 'fireboard'.
// Fixtures players do not build: player: false.
const X = (n, fp, loot, build) => { FURN[n] = fp; if (loot) FURN_LOOT[n] = loot; def('furn_' + n, { kind: 'instance', lods: 2, maxDist: 60, size: fp.slice(0, 3), player: false }, (g, lod, o) => build(srgb(g), lod, o)); };
const fred = [0.66, 0.13, 0.1], fredD = [0.48, 0.09, 0.07], fwhite = [0.9, 0.88, 0.84];
X('fireboard', [1.95, 0.45, 1.95, 'wall'], 'fireboard', (g, lod) => {
  const z0 = -0.225, zb = z0 + 0.04, zt = zb + 0.035;                       // board back on the wall, its face, where the tools hang
  g.box('metal_paint', -0.975, 0.35, z0, 0.425, 1.85, zb, { color: fred });                                   // the board
  if (!lod) { for (const [x0, x1, y0, y1] of [[-0.975, 0.425, 1.8, 1.85], [-0.975, 0.425, 0.35, 0.4], [-0.975, -0.925, 0.35, 1.85], [0.375, 0.425, 0.35, 1.85]])
      g.box('metal_paint', x0, y0, zb, x1, y1, zb + 0.012, { color: fwhite });                                // white rim
    for (const [x, y] of [[-0.82, 1.9], [-0.66, 1.62], [-0.46, 1.3], [-0.2, 1.8], [0.06, 1.76], [0.3, 1.76]]) g.box('steel', x - 0.012, y - 0.012, zb, x + 0.012, y + 0.012, zt + 0.03, { color: [0.4, 0.4, 0.42] }); }   // hooks
  // the hook (bagor): a long red pole with an iron hook and spike at the top
  g.bar('wood', [-0.82, 0.38, zt], [-0.82, 1.92, zt], 0.018, 0.018, { seg: lod ? 4 : 8, color: fred });
  g.box('steel', -0.835, 1.9, zt - 0.015, -0.805, 2.02, zt + 0.015, { color: [0.25, 0.25, 0.27] }); g.box('steel', -0.835, 1.84, zt - 0.015, -0.72, 1.87, zt + 0.015, { color: [0.25, 0.25, 0.27] });
  // the crowbar: black with a bent claw
  g.bar('steel', [-0.66, 0.5, zt], [-0.66, 1.62, zt], 0.014, 0.014, { seg: 6, color: [0.12, 0.12, 0.13] }); g.box('steel', -0.68, 0.46, zt - 0.014, -0.58, 0.5, zt + 0.014, { color: [0.12, 0.12, 0.13] });
  // the fire axe: red haft and head, the blade edge bare
  g.bar('wood', [-0.46, 0.62, zt], [-0.46, 1.32, zt], 0.016, 0.018, { seg: lod ? 4 : 8, color: fred });
  g.box('metal_paint', -0.6, 1.2, zt - 0.018, -0.43, 1.33, zt + 0.018, { color: fred }); g.box('steel', -0.7, 1.15, zt - 0.012, -0.6, 1.38, zt + 0.012, { color: [0.72, 0.73, 0.74] });
  if (!lod) g.box('metal_paint', -0.4, 1.25, zt - 0.012, -0.3, 1.29, zt + 0.012, { color: fredD });       // the spike at the back
  // the shovel: red handle, dark blade
  g.bar('wood', [-0.2, 0.92, zt], [-0.2, 1.8, zt], 0.016, 0.016, { seg: lod ? 4 : 8, color: fred });
  g.box('metal_paint', -0.33, 0.48, zt - 0.01, -0.07, 0.94, zt + 0.01, { color: [0.2, 0.2, 0.21] });
  // two conical buckets hanging point down
  for (const x of [0.06, 0.3]) { const zc = zb + 0.12; g.cyl('metal_paint', x, zc, 1.32, 1.74, 0.012, 0.115, { seg: lod ? 6 : 12, color: fred }); if (!lod) g.bar('steel', [x - 0.11, 1.74, zc], [x, 1.78, zb + 0.02], 0.004, 0.004, { seg: 3, color: [0.3, 0.3, 0.3] }); }
  // the sand box: red, a lid, a white label strip; a scoop on the lid
  g.box('wood', 0.475, 0.0, -0.225, 0.975, 0.55, 0.205, { color: fred }); g.box('wood', 0.465, 0.55, -0.235, 0.985, 0.59, 0.215, { color: fredD });
  if (!lod) { g.box('frame', 0.56, 0.3, 0.205, 0.89, 0.42, 0.21, { color: fwhite }); g.box('steel', 0.6, 0.59, -0.05, 0.8, 0.62, 0.1, { color: [0.3, 0.3, 0.3] }); }
});
// ---- abandoned survivor camps (public/src/w/camps.js): bedding, a cold fire ring, a crate and a bag, sometimes a dead survivor
// under a blanket. 'flat': low things you step over, no collision (gamedata.js); the crate is solid.
X('camp_bedroll', [0.8, 2.0, 0.22, 'free flat'], null, (g, lod) => {        // a sleeping bag on a foam mat, the top half folded open
  g.box('cloth', -0.36, 0, -0.98, 0.36, 0.02, 0.98, { color: [0.3, 0.42, 0.52] });                            // foam mat
  g.box('cloth', -0.32, 0.02, -0.92, 0.32, 0.16, 0.5, { color: [0.36, 0.4, 0.26] });                          // the bag
  g.box('cloth', -0.32, 0.02, 0.5, 0.32, 0.07, 0.92, { color: [0.62, 0.5, 0.28] });                           // its open flap (lining)
  if (!lod) { g.box('cloth', -0.24, 0.16, -0.88, 0.24, 0.26, -0.62, { color: [0.7, 0.68, 0.62] }); g.box('cloth', -0.33, 0.16, -0.2, 0.33, 0.2, 0.5, { color: [0.3, 0.33, 0.22] }); }   // rolled jacket for a pillow, the fold
});
X('camp_mattress', [0.95, 1.95, 0.2, 'free flat'], null, (g, lod) => {      // an old mattress with a crumpled blanket
  g.box('cloth', -0.46, 0, -0.96, 0.46, 0.14, 0.96, { color: [0.72, 0.66, 0.56] });
  g.box('cloth', -0.42, 0.14, -0.3, 0.44, 0.2, 0.7, { color: [0.5, 0.24, 0.2] });
  if (!lod) { g.box('cloth', -0.3, 0.14, -0.9, 0.2, 0.24, -0.62, { color: [0.78, 0.76, 0.7] }); g.box('cloth', -0.43, 0.2, 0.1, 0.4, 0.26, 0.45, { color: [0.46, 0.22, 0.18] }); }
});
X('camp_firering', [1.0, 1.0, 0.3, 'free flat'], null, (g, lod) => {        // a ring of stones and bricks, ash, charred sticks, a blackened pot
  const n = lod ? 7 : 11;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = 0.4, s = 0.07 + (i % 3) * 0.015, x = Math.cos(a) * r, z = Math.sin(a) * r;
    g.box(i % 4 === 1 ? 'brick_red' : 'concrete', x - s, 0, z - s, x + s, 0.1 + (i % 2) * 0.04, z + s, { color: i % 4 === 1 ? [0.7, 0.45, 0.35] : [0.6, 0.58, 0.55] }); }
  g.box('earth', -0.3, 0, -0.3, 0.3, 0.025, 0.3, { color: [0.22, 0.21, 0.2] });                              // ash
  if (!lod) { for (const [a, l] of [[0.3, 0.5], [1.4, 0.45], [2.6, 0.4]]) g.bar('wood', [Math.cos(a) * -l / 2, 0.04, Math.sin(a) * -l / 2], [Math.cos(a) * l / 2, 0.07, Math.sin(a) * l / 2], 0.022, 0.022, { seg: 5, color: [0.1, 0.09, 0.08] });
    g.cyl('metal_dark', 0.52, 0.36, 0, 0.16, 0.11, 0.12, { seg: 10, color: [0.16, 0.16, 0.16] }); }          // a blackened pot set aside
});
X('camp_crate', [0.7, 0.5, 0.62, 'free'], 'camp_crate', (g, lod) => {        // a wooden crate, its lid pushed back, tins inside
  g.box('planks', -0.35, 0, -0.25, 0.35, 0.48, 0.25, { color: [0.68, 0.56, 0.4] });
  g.box('planks', -0.35, 0.48, -0.25, 0.35, 0.52, 0.05, { color: [0.6, 0.48, 0.34] });
  if (!lod) { for (const x of [-0.2, 0.0, 0.2]) g.cyl('steel', x, 0.15, 0.48, 0.6, 0.05, 0.05, { seg: 8, color: [0.75, 0.74, 0.7] });
    for (const x of [-0.35, 0.33]) g.box('planks', x, 0, -0.26, x + 0.02, 0.48, 0.26, { color: [0.5, 0.4, 0.28] }); }
});
X('camp_bag', [0.62, 0.42, 0.45, 'free flat'], 'camp_bag', (g, lod) => {    // a stuffed hiking pack lying on its back, a bottle beside it
  g.box('cloth', -0.24, 0, -0.18, 0.2, 0.3, 0.18, { color: [0.28, 0.32, 0.36] });
  g.box('cloth', -0.22, 0.3, -0.16, 0.18, 0.42, 0.14, { color: [0.24, 0.27, 0.3] });
  if (!lod) { g.box('cloth', -0.2, 0.05, 0.18, 0.16, 0.22, 0.21, { color: [0.2, 0.22, 0.25] }); g.cyl('plastic', 0.27, 0.0, 0, 0.3, 0.04, 0.04, { seg: 8, color: [0.6, 0.75, 0.85] }); }
});
X('camp_body', [0.7, 1.85, 0.32, 'free flat'], 'corpse_survivor', (g, lod) => {   // someone who did not make it, under a grey blanket, boots showing
  g.box('cloth', -0.3, 0, -0.85, 0.3, 0.2, 0.6, { color: [0.45, 0.45, 0.43] });
  g.box('cloth', -0.18, 0, -0.92, 0.18, 0.24, -0.6, { color: [0.42, 0.42, 0.4] });                           // the head end, a little higher
  g.box('cloth', -0.32, 0, 0.55, 0.32, 0.1, 0.66, { color: [0.4, 0.4, 0.38] });
  for (const x of [-0.11, 0.11]) g.box('rubber', x - 0.06, 0, 0.66, x + 0.06, 0.12 + (x > 0 ? 0.02 : 0), 0.9, { color: [0.18, 0.15, 0.12] });
});
X('camp_tarp', [2.4, 2.4, 1.45, 'free flat'], null, (g, lod) => {          // a lean-to: a blue tarp on two poles and a ridge line, pegged down at the back
  const blue = [0.2, 0.36, 0.55];
  for (const x of [-1.1, 1.1]) g.bar('wood', [x, 0, 0.9], [x, 1.42, 0.9], 0.025, 0.025, { seg: lod ? 4 : 6, color: [0.45, 0.36, 0.25] });
  g.bar('frame', [-1.15, 1.4, 0.9], [1.15, 1.4, 0.9], 0.012, 0.012, { seg: 4, color: [0.3, 0.3, 0.3] });
  const A = [-1.15, 1.4, 0.92], B = [1.15, 1.4, 0.92], C = [1.15, 0.02, -1.15], D = [-1.15, 0.02, -1.15];
  g.quad('cloth', A, B, C, D, { color: blue, double: true });
  if (!lod) for (const x of [-1.1, 1.1]) g.bar('frame', [x, 1.4, 0.9], [x * 1.25, 0, 1.6], 0.006, 0.006, { seg: 3, color: [0.8, 0.8, 0.75] });   // guy lines
});
export const FURN_NAMES = Object.keys(FURN);
export const furnPart = (n) => 'furn_' + n;
export const hasFurn = (n) => !!PARTS['furn_' + n];
