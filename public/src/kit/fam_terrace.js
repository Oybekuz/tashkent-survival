// Outdoor dressing in front of cafes and supermarkets (owner, 2026-12-03), placed by public/src/w/apron.js in the free ground the
// world build found (server/worldgen/s11aprons.go): cafe terraces (a deck, tables with parasols, a low planter fence) and small car
// parks (asphalt bays with painted lines, a trolley shelter). Instanced furniture parts; the tables are the retail family's
// furn_retail_t4_* / furn_retail_round2_*. Colliding parts have a FURN footprint (gamedata.js turns it into collision on both
// sides); flat parts (decks, bays) have none.
//
//   furn_terrace_parasol_<scheme>  square market parasol on a pole through the table (2.3 m): sapi (black, gold valance, cream
//                                  underside), cream, green, terra, red
//   furn_terrace_planter_<k>       1.5 m planter box with a clipped hedge (black steel, wood)
//   furn_terrace_deck_<k>          2.5 x 2.4 m terrace floor tile, 5 cm proud, with a skirt for sloping ground (wood, pavers)
//   furn_cp_bay, furn_cp_bay_end   2.5 x 5.0 m asphalt parking bay, a painted line on its -x side (the end bay: on both sides)
//   furn_cp_trolley                trolley shelter in Savatcha red (2.4 x 1.3 m) with nested trolleys
import { def } from './index.js';
import { FURN } from './furniture.js';

const lin1 = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const hexs = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => v / 255);
function srgb(g) {
  const w = (f) => (...a) => { const o = a[a.length - 1]; if (o && typeof o === 'object' && !Array.isArray(o) && o.color) a[a.length - 1] = { ...o, color: o.color.map(lin1) }; return f.apply(g, a); };
  return { box: w(g.box), quad: w(g.quad), tri: w(g.tri), bar: w(g.bar), cyl: w(g.cyl) };
}
// fp = collision footprint [w, d, h] (null: walk over it); size = drawn box; far = drawing distance (m)
const P = (n, fp, size, far, build) => { if (fp) FURN[n] = fp; def('furn_' + n, { kind: 'instance', lods: 2, maxDist: far, size }, (g, lod) => build(srgb(g), lod)); };

const BLACK = [0.09, 0.09, 0.1], STEEL = [0.6, 0.61, 0.62];
// ---------------------------------------------------------------------------------------------- parasols
export const PARASOL = {
  sapi: { top: hexs(0x1a1a1a), band: hexs(0xd5b26f), under: hexs(0xf3ece0), pole: hexs(0x1a1a1a) },
  cream: { top: hexs(0xeee6d6), band: hexs(0xe2d8c4), under: hexs(0xf2ece0), pole: hexs(0x8a8580) },
  green: { top: hexs(0x2f5a3e), band: hexs(0xe9e3d3), under: hexs(0x3a6a4a), pole: hexs(0x3a3a3a) },
  terra: { top: hexs(0xb05a3a), band: hexs(0xe9dcc6), under: hexs(0xc06a48), pole: hexs(0x5a4a3a) },
  red: { top: hexs(0xc8102e), band: hexs(0xf2f2f2), under: hexs(0xd0283e), pole: hexs(0x3a3a3a) },
};
const HS = 1.15, Y0 = 2.15, YA = 2.55;          // half span, canopy edge height, apex
for (const [k, c] of Object.entries(PARASOL)) {
  P('terrace_parasol_' + k, [0.12, 0.12, 2.6], [2.3, 2.7, 2.3], 140, (g, lod) => {
    g.cyl('metal_paint', 0, 0, 0, YA + 0.1, 0.025, 0.025, { seg: lod ? 4 : 6, color: c.pole });
    const E = [[-HS, -HS], [HS, -HS], [HS, HS], [-HS, HS]];
    for (let i = 0; i < 4; i++) {
      const a = E[i], b = E[(i + 1) % 4];
      g.tri('cloth', [a[0], Y0, a[1]], [0, YA, 0], [b[0], Y0, b[1]], { color: c.top });                     // top, seen from above
      if (!lod) g.tri('cloth', [a[0], Y0 - 0.02, a[1]], [b[0], Y0 - 0.02, b[1]], [0, YA - 0.02, 0], { color: c.under });   // underside
      g.quad('cloth', [a[0], Y0 - 0.16, a[1]], [b[0], Y0 - 0.16, b[1]], [b[0], Y0, b[1]], [a[0], Y0, a[1]], { color: c.band, double: true });   // valance
    }
    if (!lod) { g.cyl('metal_paint', 0, 0, YA, YA + 0.16, 0.05, 0.02, { seg: 6, caps: 't', color: c.pole });
      for (const [x, z] of E) g.bar('metal_paint', [x * 0.92, Y0 - 0.03, z * 0.92], [0, 1.65, 0], 0.008, 0.008, { seg: 3, color: c.pole }); }   // ribs to the runner
  });
}
// ---------------------------------------------------------------------------------------------- planter fence
for (const [k, box, trim] of [['black', BLACK, hexs(0xd5b26f)], ['wood', hexs(0x8a6a4a), hexs(0x6a5038)]]) {
  P('terrace_planter_' + k, [1.5, 0.45, 0.8], [1.5, 0.85, 0.45], 140, (g, lod) => {
    g.box(k === 'wood' ? 'planks' : 'metal_paint', -0.74, 0, -0.21, 0.74, 0.45, 0.21, { color: box });
    if (!lod) g.box('metal_paint', -0.75, 0.45, -0.22, 0.75, 0.48, 0.22, { color: trim });
    g.box('cloth', -0.7, 0.45, -0.17, 0.7, lod ? 0.8 : 0.78, 0.17, { color: hexs(0x4a6a32) });                  // clipped box hedge
    if (!lod) for (let x = -0.55; x <= 0.56; x += 0.37) g.box('cloth', x - 0.13, 0.75, -0.13, x + 0.13, 0.84, 0.13, { color: hexs(0x56783a) });
  });
}
// ---------------------------------------------------------------------------------------------- terrace floor
const DX = 1.25, DZ = 1.2;
P('terrace_deck_wood', null, [2.5, 0.45, 2.4], 160, (g, lod) => {
  g.box('planks', -DX, -0.4, -DZ, DX, 0.05, DZ, { color: hexs(0x7a5c44), skip: 'y' });
  if (!lod) for (let z = -DZ + 0.15; z < DZ; z += 0.3) g.box('planks', -DX, 0.05, z - 0.004, DX, 0.052, z + 0.004, { only: 'Y', color: hexs(0x4a3828) });   // board joints
});
P('terrace_deck_pavers', null, [2.5, 0.45, 2.4], 160, (g, lod) => {
  g.box('pavers', -DX, -0.4, -DZ, DX, 0.05, DZ, { color: hexs(0xd8cfc0), skip: 'y' });
});
// ---------------------------------------------------------------------------------------------- car park
const BW = 1.25, BD = 2.5, LINE = [0.93, 0.92, 0.86];
function bay(g, lod, both) {
  g.box('asphalt', -BW, -0.35, -BD, BW, 0.03, BD, { color: [0.95, 0.95, 0.95], skip: 'y' });
  for (const x of both ? [-BW, BW] : [-BW]) g.box('concrete', x + (x < 0 ? 0.02 : -0.12), 0.03, -BD + 0.35, x + (x < 0 ? 0.12 : -0.02), 0.036, BD - 0.1, { only: 'Y', color: LINE });
  if (!lod) g.box('concrete', -BW + 0.6, 0.03, -BD + 0.4, -BW + 1.9, 0.18, -BD + 0.55, { color: [0.7, 0.68, 0.64] });   // wheel stop at the building end
}
P('cp_bay', null, [2.5, 0.4, 5.0], 220, (g, lod) => bay(g, lod, false));
P('cp_bay_end', null, [2.5, 0.4, 5.0], 220, (g, lod) => bay(g, lod, true));
P('cp_trolley', [2.4, 1.3, 2.1], [2.4, 2.2, 1.3], 160, (g, lod) => {
  const red = hexs(0xe4002b);
  for (const x of [-1.15, 1.15]) for (const z of [-0.6, 0.6]) g.box('metal_paint', x - 0.04, 0, z - 0.04, x + 0.04, 2.1, z + 0.04, { color: STEEL });
  g.box('metal_paint', -1.25, 2.1, -0.7, 1.25, 2.18, 0.7, { color: red });                                   // roof
  g.box('metal_paint', -1.25, 1.95, 0.66, 1.25, 2.1, 0.7, { color: hexs(0xf6e81f) });                        // yellow band
  if (!lod) for (const z of [-0.6, 0.6]) g.box('steel', -1.15, 0.85, z - 0.02, 1.15, 0.9, z + 0.02, { color: STEEL });   // guide rails
  for (let k = 0; k < (lod ? 1 : 4); k++) {                                                                  // nested trolleys
    const x = -0.75 + k * 0.32;
    g.box('steel', x - 0.25, 0.35, -0.42, x + 0.25, 0.95, 0.38, { color: [0.72, 0.73, 0.74], skip: 'y' });
    if (!lod) { g.box('plastic', x - 0.26, 0.95, 0.38, x + 0.26, 1.0, 0.44, { color: red }); for (const zz of [-0.35, 0.3]) g.box('rubber', x - 0.2, 0, zz - 0.05, x + 0.2, 0.1, zz + 0.05, { color: BLACK }); }
  }
});
