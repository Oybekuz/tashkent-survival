// Large retail on the construction grid: supermarkets, hypermarkets, shopping malls, covered and neighbourhood bazaars,
// building-material / car-parts markets and fuel stations (petrol and methane). Prefix mkt_.
// Research: design/research/market/NOTES.md. Work notes: design/wip/market/NOTES.md.
//
// Every building is grid pieces (walls on edges, floors, stairs, roofs). A few one-off elements that make no sense as a player piece
// are custom geometry drawn by the generator (bp.draw) and also registered as def() parts with player: false for the glTF export:
// atrium skylight, escalator balustrades, fuel canopy, price totem, bazaar roof trusses.
// Interiors: each level carries a zone per cell (L.mz); bp.roomType maps a room to the zone most of its cells belong to, and
// bp.fixedFurn hands the furnisher planned rows (checkouts, aisles, counters, seats, pumps). Every item still passes the walk tests.
import { M, RNG, hex } from './geo.js';
import { def } from './index.js';
import { defMaterial } from './materials.js';
import { grade, WALL, ACCENT } from './palette.js';
import { signUV, signIndex, RETAIL_SIGNS, retailSignUV } from '../w/kitcanvas.js';
import { CELL, WT, PIECES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, stairCells, allLevels } from './grid.js';
import { addBasement } from './grid_base.js';
import { FURN, FURN_LOOT } from './furniture.js';
import { defProgram } from './furnish.js';

const Z0 = WT / 2;
defMaterial('mkt_acp', { tile: [1, 1], color: [0.8, 0.8, 0.8], rough: 0.35, metal: 0.25 });                 // aluminium composite cladding (tinted)
defMaterial('mkt_sign_lit', { tile: [1, 1], color: [1, 1, 1], rough: 0.6, metal: 0, canvas: 'signs', emissive: 'windows', emissiveCanvas: 'signs' });
defMaterial('mkt_ceil', { tile: [1, 1], color: [0.86, 0.86, 0.84], rough: 0.85, metal: 0 });                   // suspended ceiling panels
defMaterial('mkt_deck', { tex: 'corrugated_iron_02', tile: 1.4, color: [1.05, 1.05, 1.05] });                  // underside of a sheet roof deck
defMaterial('mkt_skylight', { tile: [1, 1], color: [0.62, 0.7, 0.74], rough: 0.1, metal: 0.2, double: true });

const C = (h, k = 1.5) => hex(grade(h, WALL)).map((v) => v * k);      // wall tints, graded toward the concepts
const A = (h) => hex(grade(h, ACCENT));                                // accent colours (fascias, trim)
const lin = (h) => hex(h);
const grey = (v) => [v, v, v];
const ALU = lin(0x3a3d40), ALU_L = lin(0xa9adb0);
// fascia schemes of real chains: colour + sign shape (names: generic words, or a chain's agreed name, docs/DESIGN.md)
const FASCIA = { red: A(0xb3261e), green: A(0x1c7a3f), orange: A(0xc9541e), blue: A(0x1f4f8f), dark: A(0x2b2d30), white: lin(0xe9e6dc), yellow: A(0xe2b21e) };

// ------------------------------------------------------------------------------------------------ styles
defStyle('mkt_super_white', { ceil: 'mkt_ceil', int: 'mkt_ceil', intTint: [1.12, 1.1, 1.06], ext: 'mkt_acp', extTint: grey(1.15), plinth: 'concrete', plinthTint: grey(0.55), plinthH: 0.35, trim: 'metal_paint', trimTint: grey(0.6), floor: 'tiles_floor', floorTint: [1.05, 1.04, 1.02], window: { w: 1.2, h: 1.6, sill: 0.9 }, glassLit: 0.2, grilles: 0, family: 'mkt' });
defStyle('mkt_super_cream', { ceil: 'mkt_ceil', int: 'mkt_ceil', intTint: [1.12, 1.1, 1.06], ext: 'plaster', extTint: C(0xdbc7a6), plinth: 'concrete', plinthTint: grey(0.5), plinthH: 0.35, trim: 'metal_paint', trimTint: grey(0.55), floor: 'tiles_floor', glassLit: 0.2, grilles: 0.1, family: 'mkt' });
defStyle('mkt_box_grey', { ceil: 'mkt_ceil', ext: 'metal_sheet', extTint: C(0xd8d4ca, 1.1), plinth: 'concrete', plinthTint: grey(0.55), plinthH: 0.5, trim: 'metal_paint', trimTint: grey(0.5), floor: 'tiles_floor', floorTint: grey(0.95), window: { w: 1.2, h: 1.0, sill: 2.4 }, glassLit: 0.1, grilles: 0, family: 'mkt' });
defStyle('mkt_mall_white', { ceil: 'mkt_ceil', int: 'mkt_ceil', intTint: [1.12, 1.1, 1.06], ext: 'mkt_acp', extTint: grey(1.2), plinth: 'marble', plinthTint: grey(0.45), plinthH: 0.4, trim: 'metal_paint', trimTint: grey(0.75), floor: 'marble', floorTint: [1.02, 1.0, 0.97], ceil: 'plaster_white', window: { w: 1.3, h: 2.2, sill: 0.4 }, glassLit: 0.3, grilles: 0, family: 'mkt' });
defStyle('mkt_mall_beige', { ceil: 'mkt_ceil', int: 'mkt_ceil', intTint: [1.12, 1.1, 1.06], ext: 'mkt_acp', extTint: C(0xd9ccb4, 1.3), plinth: 'marble', plinthTint: grey(0.4), plinthH: 0.4, trim: 'metal_paint', trimTint: lin(0x6b5a48), floor: 'marble', glassLit: 0.3, grilles: 0, family: 'mkt' });
defStyle('mkt_mall_dark', { ceil: 'mkt_ceil', int: 'mkt_ceil', intTint: [1.12, 1.1, 1.06], ext: 'mkt_acp', extTint: lin(0x4a4d52).map((v) => v * 1.4), plinth: 'marble', plinthTint: grey(0.35), plinthH: 0.4, trim: 'metal_paint', trimTint: grey(0.3), floor: 'marble', floorTint: grey(0.92), glassLit: 0.3, grilles: 0, family: 'mkt' });
defStyle('mkt_bazaar_ochre', { ceil: 'mkt_deck', ext: 'plaster', extTint: C(0xd6b25e), plinth: 'concrete', plinthTint: grey(0.5), plinthH: 0.5, trim: 'metal_paint', trimTint: A(0x2f6b4a), floor: 'concrete', floorTint: grey(0.9), window: { w: 1.1, h: 1.5, sill: 1.0 }, glassLit: 0.1, grilles: 0.5, family: 'mkt' });
defStyle('mkt_bazaar_white', { ceil: 'mkt_deck', ext: 'plaster_white', extTint: [1, 1, 1], plinth: 'concrete', plinthTint: grey(0.5), plinthH: 0.5, trim: 'metal_paint', trimTint: A(0x3f7f86), floor: 'concrete', floorTint: grey(0.9), glassLit: 0.1, grilles: 0.4, family: 'mkt' });
defStyle('mkt_bazaar_brick', { ceil: 'mkt_deck', ext: 'brick_yellow', extTint: [1, 1, 1], plinth: 'concrete', plinthTint: grey(0.5), trim: 'concrete', floor: 'concrete', floorTint: grey(0.9), glassLit: 0.08, grilles: 0.6, family: 'mkt' });
defStyle('mkt_units_block', { ext: 'concrete', extTint: [0.95, 0.94, 0.9], plinth: 'concrete', plinthTint: grey(0.45), trim: 'concrete', floor: 'concrete', floorTint: grey(0.85), glassLit: 0.05, grilles: 0.7, family: 'mkt' });
defStyle('mkt_units_sheet', { ceil: 'mkt_deck', ext: 'metal_sheet', extTint: C(0xc9cfd2, 1.0), plinth: 'concrete', plinthTint: grey(0.5), plinthH: 0.4, trim: 'metal_paint', trimTint: grey(0.45), floor: 'concrete', floorTint: grey(0.85), glassLit: 0.05, grilles: 0.3, family: 'mkt' });
defStyle('mkt_fuel_white', { ceil: 'mkt_ceil', int: 'mkt_ceil', intTint: [1.12, 1.1, 1.06], ext: 'mkt_acp', extTint: grey(1.2), plinth: 'concrete', plinthTint: grey(0.5), plinthH: 0.3, trim: 'metal_paint', trimTint: grey(0.6), floor: 'tiles_floor', glassLit: 0.3, grilles: 0, family: 'mkt' });
const SUPER_STYLES = ['mkt_super_white', 'mkt_super_white', 'mkt_super_cream', 'mkt_box_grey'];
const MALL_STYLES = ['mkt_mall_white', 'mkt_mall_beige', 'mkt_mall_dark', 'mkt_mall_white'];

// ------------------------------------------------------------------------------------------------ wall pieces
const posters = (g, R, u0, u1, y0, y1, z) => {               // promotional posters stuck behind shop glass
  const cols = [lin(0xd23a2a), lin(0xf2c230), lin(0x2a7fd2), lin(0xf0eee8), lin(0x30a050)];
  const w = R.range(0.5, 0.9), x = R.range(u0 + 0.05, Math.max(u0 + 0.06, u1 - w - 0.05)), h = R.range(0.7, 1.2), y = R.range(y0 + 0.3, Math.max(y0 + 0.31, y1 - h - 0.1));
  g.box('plastic', x, y, z, x + w, y + h, z + 0.004, { only: 'Z', color: R.pick(cols) });
  g.box('plastic', x + 0.06, y + h * 0.55, z + 0.004, x + w - 0.06, y + h * 0.85, z + 0.006, { only: 'Z', color: R.pick(cols) });
};
const mullion = (g, x0, x1, y0, y1, z0, z1, col = ALU) => g.box('metal_paint', x0, y0, z0, x1, y1, z1, { skip: 'yY', color: col });
// full-height shopfront glazing of a tall ground floor (supermarkets, malls, fuel shops); the top band is wall for the fascia
defPiece('mkt_glass', { open: 'window' }, (g, lod, c) => {      // opt: lit, posters, frame (colour), vinyl (colour of a frosted band)
  const o = c.opt || {}, fc = o.frame || ALU, top = Math.min(c.h - 0.9, 3.7), b = 0.3; wallSlab(g, lod, c, [[0.02, CELL - 0.02, b, top]]);
  const zg = Z0 - 0.07, gl = o.lit ?? c.R.chance(0.5);
  g.box(o.warm ? 'glass_warm' : gl ? 'glass_lit' : 'glass', 0.02, b, zg, CELL - 0.02, top, zg + 0.01, { only: 'Zz', fit: true });
  if (lod) return;
  mullion(g, 0, 0.05, b, top, zg - 0.05, Z0 + 0.01, fc); mullion(g, CELL - 0.05, CELL, b, top, zg - 0.05, Z0 + 0.01, fc);
  g.box('metal_paint', 0, top - 0.06, zg - 0.05, CELL, top, Z0 + 0.01, { skip: 'xX', color: fc });
  g.box('metal_paint', 0, Math.min(2.7, top - 0.5), zg - 0.03, CELL, Math.min(2.7, top - 0.5) + 0.05, zg + 0.03, { skip: 'xX', color: fc });
  g.box('metal_paint', 0, b - 0.05, zg - 0.05, CELL, b, Z0 + 0.01, { skip: 'xX', color: fc });
  if (o.vinyl) g.box('retail_gloss', 0.05, 1.05, zg - 0.008, CELL - 0.05, 1.2, zg - 0.004, { only: 'Zz', color: o.vinyl });
  if (o.warm) {        // a café behind the glass: warm lit ceiling panels and wood soffit just inside (lit with the building's power)
    // cheap warm interior: a softly glowing suspended ceiling and an upper back glow (above furniture height); no real light
    g.box('glow_warm', 0, top + 0.02, zg - 2.6, CELL, top + 0.04, zg - 0.02, { only: 'y' });
    g.box('glow_warm_dim', 0, 0.322, zg - 2.6, CELL, 0.326, zg - 0.08, { only: 'Y' });   // the floor just inside, as if lit from above
    for (const z of [zg - 0.5, zg - 1.2]) g.box('lamp_room_lit', 0.35, top - 0.005, z - 0.12, CELL - 0.35, top + 0.02, z + 0.12, { only: 'y' });
    for (const x of [0.4, CELL - 0.4]) { const y = top - 0.75 - (x > 1 ? 0.15 : 0);     // warm pendant lamps
      g.bar('steel', [x, y + 0.3, zg - 0.7], [x, top + 0.02, zg - 0.7], 0.006, 0.006, { seg: 3 }); g.box('lamp_room_lit', x - 0.13, y, zg - 0.83, x + 0.13, y + 0.3, zg - 0.57, { color: [1, 0.78, 0.45] }); }
  }
  if (o.posters ?? c.R.chance(0.35)) posters(g, c.R, 0.1, CELL - 0.1, b, Math.min(2.6, top - 0.6), zg - 0.012);
});
// automatic sliding door; a sensor box above, a mat inside. Its two leaves are doors of their own (doors.js 'slide', grid.js leafLook):
// they run in the track behind the fixed panes, apart from the middle, and are opened and shut by hand (the power is off); the second
// leaf runs a little further in, so the leaves of two doors side by side pass each other.
const SLIDE_Z = Z0 - 0.185;
defPiece('mkt_glass_door', { open: 'door', door: [0.1, 1.4], leafLook: { look: 'slide', h: 2.46, y0: 0.02, double: true, frame: false, ci: 0, z: SLIDE_Z, zB: SLIDE_Z - 0.05, slide: -0.68 } }, (g, lod, c) => {
  const top = Math.min(c.h - 0.9, 3.7), dh = 2.5; wallSlab(g, lod, c, [[0.02, CELL - 0.02, 0, top]]);
  const zg = Z0 - 0.07;
  g.box('glass', 0.02, dh + 0.12, zg, CELL - 0.02, top, zg + 0.01, { only: 'Zz', fit: true });
  if (lod) return;
  g.box('metal_paint', 0, dh, c.noLeaf ? SLIDE_Z - 0.09 : zg - 0.08, CELL, dh + 0.12, zg + 0.06, { color: ALU });   // door head with the sliding track (over the leaves)
  g.box('plastic', 0.6, dh - 0.06, zg + 0.06, 0.9, dh, zg + 0.1, { color: grey(0.1) });                    // sensor
  mullion(g, 0, 0.05, 0, top, zg - 0.05, Z0 + 0.01); mullion(g, CELL - 0.05, CELL, 0, top, zg - 0.05, Z0 + 0.01);
  if (!c.noLeaf) for (const [a, b] of [[-0.62, 0.08], [1.42, 2.12]]) { g.box('glass', a, 0.02, zg - 0.12, b, dh - 0.02, zg - 0.11, { only: 'Zz', fit: true }); g.box('metal_paint', a, 0.02, zg - 0.125, b, 0.12, zg - 0.105, { color: ALU }); }   // leaves slid behind the fixed panes
  g.box('rubber', 0.1, 0.0, -Z0 - 1.2, 1.4, 0.012, -Z0 - 0.02, { only: 'Y' });                              // entrance mat inside
});
// sandwich / composite panel wall: plain slab in the style's cladding with panel joints
defPiece('mkt_panel', {}, (g, lod, c) => {
  wallSlab(g, lod, c);
  if (lod || !c.outside) return;
  const j = grey(0.35), z = Z0 + 0.004;
  g.box('metal_paint', -0.008, 0.4, Z0, 0.008, c.h, z, { only: 'Z', color: j });
  for (let y = 1.5; y < c.h - 0.2; y += 1.5) g.box('metal_paint', 0, y - 0.008, Z0, CELL, y + 0.008, z, { only: 'Z', color: j });
});
// loading door 3 m wide (two cells): a roller shutter inside (doors.js 'roll', a door of its own that rolls up into the box over it),
// rubber bumpers and a hood lamp outside
const loadH = (c) => Math.min(c.h - 0.4, 3.4), shutH = (c) => Math.min(c.h - 0.5, 3.0);
defPiece('mkt_loading', { open: 'door', door: [0.25, 2.75], cells: 2, leafLook: (c) => ({ look: 'roll', h: Math.round(loadH(c) * 100) / 100, frame: false, z: -Z0 + 0.04, roll: true }) }, (g, lod, c) => {
  const L = 2 * CELL, h = loadH(c); wallSlab(g, lod, c, [[0.25, L - 0.25, 0, h]], { x1: L });
  if (lod) return;
  const sc = c.opt?.col || grey(0.75), down = c.R.range(0.0, 0.45);                                       // the curtain hangs at most 0.45 m into the opening
  if (!c.noLeaf) g.box('metal_shutter', 0.25, h - down, -Z0 + 0.02, L - 0.25, h, -Z0 + 0.06, { only: 'zZ', color: sc });
  g.box('metal_paint', 0.15, h, -Z0 - 0.45, L - 0.15, h + 0.4, -Z0 - 0.02, { color: sc.map((v) => v * 0.8) });   // roll box inside
  for (const x of [0.25, L - 0.31]) g.box('metal_paint', x, 0, -Z0, x + 0.06, h, -Z0 + 0.08, { color: grey(0.4) });   // guides
  for (const x of [0.05, L - 0.25]) g.box('rubber', x, 0.6, Z0, x + 0.2, 1.1, Z0 + 0.12);                 // bumpers
  g.box('metal_paint', 0.6, h + 0.2, Z0, L - 0.6, h + 0.3, Z0 + 0.9, { color: grey(0.5) });                // hood
  g.box('lamp_lens', L / 2 - 0.2, h + 0.17, Z0 + 0.3, L / 2 + 0.2, h + 0.2, Z0 + 0.6, { only: 'y' });
  g.box('concrete', 0.25, -0.15, Z0, L - 0.25, 0.0, Z0 + 1.2, { skip: 'y', color: grey(0.7) });           // apron
});
// curtain wall of a mall: glass storey high, dark spandrel band over the slab, vertical aluminium mullions
defPiece('mkt_curtain', { open: 'window' }, (g, lod, c) => {
  const sp = 0.7, b = c.ground ? 0.25 : 0.0, zg = Z0 - 0.04; wallSlab(g, lod, c, [[0, CELL, b, c.h - sp]], { noPlinth: true });
  g.box(c.opt?.lit ? 'glass_lit' : 'glass', 0, b, zg, CELL, c.h - sp, zg + 0.01, { only: 'Zz', fit: true });
  g.box('glass', 0, c.h - sp, Z0 + 0.01, CELL, c.h, Z0 + 0.02, { only: 'Z', fit: true, color: [0.5, 0.52, 0.55] });   // spandrel glass in front of the slab edge
  if (lod) return;
  mullion(g, 0, 0.05, 0, c.h, zg - 0.04, Z0 + 0.06); g.box('metal_paint', 0, c.h - sp - 0.05, zg - 0.04, CELL, c.h - sp, Z0 + 0.05, { skip: 'xX', color: ALU });
});
// interior shopfront of a mall unit (face 0): glass below a solid bulkhead
defPiece('mkt_unit_glass', { open: 'window' }, (g, lod, c) => {
  const top = Math.min(c.h - 0.6, 3.2); wallSlab(g, lod, c, [[0.03, CELL - 0.03, 0.1, top]]);
  g.box('glass', 0.03, 0.1, -0.005, CELL - 0.03, top, 0.005, { only: 'Zz', fit: true, color: [0.75, 0.8, 0.8] });
  if (lod) return;
  mullion(g, 0, 0.04, 0, top, -0.04, 0.04, ALU); g.box('metal_paint', 0, 0, -0.04, CELL, 0.1, 0.04, { skip: 'xX', color: ALU });
});
// interior shop entrance (face 0): wide opening with a bulkhead, roller grille rolled up inside the head
defPiece('mkt_unit_door', { open: 'opening' }, (g, lod, c) => {
  const top = Math.min(c.h - 0.6, 3.0); wallSlab(g, lod, c, [[0.08, CELL - 0.08, 0, top]]);
  if (!lod) g.box('metal_paint', 0.08, top - 0.25, -0.1, CELL - 0.08, top, 0.1, { color: ALU });
});
// shop unit front of a bazaar row / building-material market: a roller shutter (doors.js 'roll', a door of its own: open, it rolls up
// into the steel box over the opening), guides either side
defPiece('mkt_shutter', { open: 'door', door: [0.1, 1.4], leafLook: (c) => ({ look: 'roll', h: Math.round(shutH(c) * 100) / 100, frame: false, z: Z0 + 0.135, roll: true }) }, (g, lod, c) => {
  const top = shutH(c); wallSlab(g, lod, c, [[0.1, CELL - 0.1, 0, top]]);
  if (lod) return;
  const sc = c.opt?.col || c.R.pick([grey(0.7), lin(0x6f8fa8), lin(0x7a8f6a), grey(0.55)]); const down = c.R.range(0, 0.35);
  g.box('metal_paint', 0.02, top, Z0, CELL - 0.02, top + 0.35, Z0 + 0.3, { color: sc.map((v) => v * 0.85) });   // roll box
  if (down > 0.05 && !c.noLeaf) g.box('metal_shutter', 0.1, top - down, Z0 + 0.12, CELL - 0.1, top, Z0 + 0.15, { only: 'zZ', color: sc });
  for (const x of [0.1, CELL - 0.16]) g.box('metal_paint', x, 0, Z0, x + 0.06, top, Z0 + 0.1, { color: grey(0.45) });
});
// plant-room wall with a louvred grille (compressor halls, mall service)
defPiece('mkt_louvre', { open: null }, (g, lod, c) => {
  wallSlab(g, lod, c, [[0.2, CELL - 0.2, 1.2, 2.4]]);
  g.box('metal_dark', 0.2, 1.2, -0.02, CELL - 0.2, 2.4, 0.0, { only: 'Zz' });
  if (!lod) for (let y = 1.25; y < 2.4; y += 0.12) g.box('metal_paint', 0.2, y, Z0 - 0.06, CELL - 0.2, y + 0.02, Z0 + 0.02, { color: grey(0.6) });
});
// bazaar gate (two cells): tall portal with a pointed arch frieze over a square opening
defPiece('mkt_gate', { open: 'opening', cells: 2 }, (g, lod, c) => {
  const L = 2 * CELL, h = Math.min(c.h - 0.8, 3.8); wallSlab(g, lod, c, [[0.3, L - 0.3, 0, h]], { x1: L });
  if (lod || !c.outside) return;
  const S = c.style, t = S.trimTint, z = Z0;
  g.box('metal_paint', 0.12, 0, z, 0.3, h + 0.15, z + 0.12, { color: t }); g.box('metal_paint', L - 0.3, 0, z, L - 0.12, h + 0.15, z + 0.12, { color: t });
  g.box('metal_paint', 0.12, h, z, L - 0.12, h + 0.15, z + 0.12, { color: t });
  const ya = h + 0.15, rise = Math.min(0.9, c.h - ya - 0.15), n = 6;                                      // pointed arch outline in relief over the head
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const a0 = i / n, a1 = (i + 1) / n, f = (a) => [L / 2 + s * (L / 2 - 0.3) * (1 - Math.sin(a * Math.PI / 2)), ya + rise * (1 - Math.cos(a * Math.PI / 2))];
    const [x0, y0] = f(a0), [x1, y1] = f(a1); g.bar('metal_paint', [x0, y0, z + 0.06], [x1, y1, z + 0.06], 0.05, 0.05, { seg: 4, color: t });
  }
});

// ------------------------------------------------------------------------------------------------ attachments
// fascia band at the top of a tall ground floor; opt: { col, sign: atlas index, a, b (sign extent in this cell's x), lit }
defPiece('mkt_fascia', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, y1 = c.h - 0.08, y0 = Math.max(c.h - 1.15, 2.9), z = Z0, d = 0.18, col = o.col || FASCIA.red;
  g.box('mkt_acp', 0, y0, z, CELL, y1, z + d, { skip: o.ends ? '' : 'xX', color: col });
  if (!lod) g.box('metal_paint', 0, y0 - 0.05, z, CELL, y0, z + d + 0.03, { skip: 'xX', color: grey(0.85) });
  if (o.sign != null) {
    const [u0, v0, u1, v1] = signUV(o.sign), w = o.b - o.a, hh = Math.min(w / 4, y1 - y0 - 0.12), ym = (y0 + y1) / 2, ww = hh * 4, xa = (o.a + o.b) / 2 - ww / 2, xb = xa + ww;
    g.quad(o.lit ? 'mkt_sign_lit' : 'sign', [xa, ym - hh / 2, z + d + 0.006], [xb, ym - hh / 2, z + d + 0.006], [xb, ym + hh / 2, z + d + 0.006], [xa, ym + hh / 2, z + d + 0.006], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
  }
});
// flat entrance canopy, d deep, at height y, with downlights
defPiece('mkt_canopy', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, d = o.d || 2.4, y = o.y ?? Math.min(c.h - 1.25, 3.3), col = o.col || grey(0.85);
  g.box('mkt_acp', -0.05, y, Z0, CELL + 0.05, y + 0.18, Z0 + d, { skip: o.ends ? '' : 'xX', color: col });
  if (!lod) { g.box('lamp_lens', CELL / 2 - 0.15, y - 0.01, Z0 + d / 2 - 0.15, CELL / 2 + 0.15, y, Z0 + d / 2 + 0.15, { only: 'y' }); if (o.rod) g.bar('steel', [0.1, y + 0.18, Z0 + d - 0.1], [0.1, y + 1.2, Z0], 0.012, 0.012, { seg: 4 }); }
});
// vertical fin (pilaster) in front of a curtain wall, storey high, at the cell's left end
defPiece('mkt_fin', { type: 'att', lods: 2 }, (g, lod, c) => { const d = c.opt?.d ?? 0.55, w = 0.32; g.box('mkt_acp', -w / 2, 0, Z0, w / 2, c.h + (c.top ? 0.7 : 0), Z0 + d, { skip: 'y', color: c.opt?.col || grey(1.2) }); });
// billboard panel on a blank upper wall (cells a..b in this edge's x, painted as coloured blocks, lit by two lamps)
defPiece('mkt_billboard', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, R = RNG(o.seed || 7), y0 = o.y0 ?? 0.5, y1 = o.y1 ?? c.h - 0.5, z = Z0 + 0.08, a = o.a ?? 0.1, b = o.b ?? CELL - 0.1;
  g.box('metal_paint', a - 0.08, y0 - 0.08, Z0, b + 0.08, y1 + 0.08, z, { color: grey(0.2) });
  const cols = [lin(0xe8e4da), lin(0xd23a2a), lin(0x2a7fd2), lin(0xf2c230), lin(0x2f6b4a), lin(0x6b2f5a)], bg = R.pick(cols);
  g.box('plastic', a, y0, z, b, y1, z + 0.005, { only: 'Z', color: bg });
  if (lod) return;
  for (let i = 0; i < 3; i++) { const w = (b - a) * R.range(0.2, 0.5), h = (y1 - y0) * R.range(0.15, 0.45), x = R.range(a, b - w), y = R.range(y0, y1 - h); g.box('plastic', x, y, z + 0.005, x + w, y + h, z + 0.01, { only: 'Z', color: R.pick(cols.filter((q) => q !== bg)) }); }
});

// ------------------------------------------------------------------------------------------------ custom set pieces (player: false)
// escalator dressing over a walkable stair flight: steel side skirts, glass balustrades, black handrails, comb plates
function escalator(g, lod, len, h) {
  const z0 = 0.02, z1 = CELL - 0.02, up = (x) => x / len * h, ext = 0.9;
  for (const z of [z0, z1 - 0.1]) {
    const pts = (yo) => [[-ext, yo], [0, yo], [len, h + yo], [len + ext, h + yo]];
    const lo = pts(-0.25), hi = pts(1.0);
    for (let s = 0; s < 3; s++) {                                                                        // skirt panel and glass balustrade per segment
      const [xa, ya] = lo[s], [xb, yb] = lo[s + 1], [, ha] = hi[s], [, hb] = hi[s + 1];
      g.quad('metal_paint', [xa, ya, z], [xb, yb, z], [xb, (yb + hb) / 2 - 0.35, z], [xa, (ya + ha) / 2 - 0.35, z], { color: grey(0.7), double: true });
      if (!lod) g.quad('mkt_skylight', [xa, (ya + ha) / 2 - 0.35, z + 0.05], [xb, (yb + hb) / 2 - 0.35, z + 0.05], [xb, hb - 0.02, z + 0.05], [xa, ha - 0.02, z + 0.05], { double: true, color: [0.8, 0.9, 0.92] });
      g.bar('rubber', [xa, ha, z + 0.05], [xb, hb, z + 0.05], 0.04, 0.04, { seg: lod ? 3 : 6 });
    }
  }
  if (!lod) for (const [x, y] of [[-0.6, 0], [len + 0.6, h]]) g.box('steel', x - 0.3, y, z0 + 0.1, x + 0.3, y + 0.012, z1 - 0.1, { only: 'Y' });
}
def('mkt_escalator', { player: false, lods: 2, size: [8, 5.5, 1.5] }, (g, lod) => escalator(g, lod, 5 * CELL, 4.5));
// atrium skylight: a glass pyramid with steel ribs over a w x d opening, standing on the roof upstand
function skylight(g, lod, x0, z0, x1, z1, y) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = Math.min(x1 - x0, z1 - z0) * 0.3, top = [cx, y + H, cz], P = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
  for (let i = 0; i < 4; i++) { g.tri('mkt_skylight', P[(i + 1) % 4], P[i], top, { double: true }); if (!lod) g.bar('metal_paint', P[i], top, 0.05, 0.05, { seg: 4, color: grey(0.85) }); }
  if (!lod) for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; for (let t = 0.25; t < 1; t += 0.25) { const p = [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]; g.bar('metal_paint', p, [p[0] + (top[0] - p[0]) * 0.98, y + H * 0.98, p[2] + (top[2] - p[2]) * 0.98], 0.025, 0.025, { seg: 3, color: grey(0.85) }); } }
}
def('mkt_skylight', { player: false, lods: 2, size: [9, 3, 9] }, (g, lod) => skylight(g, lod, -4.5, -4.5, 4.5, 4.5, 0));
// fuel canopy over a rectangle: deck with a coloured fascia, white soffit with lamp panels, clad columns at the given points
function fuelCanopy(g, lod, x0, z0, x1, z1, y, col, cols, cng) {
  const fh = 1.0, ov = 0.4;
  g.box('mkt_acp', x0 - ov, y, z0 - ov, x1 + ov, y + fh, z1 + ov, { skip: 'yY', color: col }); g.box('mkt_acp', x0 - ov, y + fh - 0.02, z0 - ov, x1 + ov, y + fh, z1 + ov, { only: 'Y', color: grey(0.95) });
  g.box('mkt_acp', x0 - ov, y + fh * (cng ? 0.55 : 0.75), z1 + ov, x1 + ov, y + fh * (cng ? 0.7 : 0.88), z1 + ov + 0.01, { only: 'Z', color: grey(1.25) });   // white stripe on the fascia
  g.box('mkt_ceil', x0 - ov, y, z0 - ov, x1 + ov, y + 0.02, z1 + ov, { only: 'y' });
  for (const [x, z] of cols) { g.box('mkt_acp', x - 0.25, 0, z - 0.25, x + 0.25, y, z + 0.25, { skip: 'yY', color: grey(1.15) }); if (!lod) g.box('mkt_acp', x - 0.26, 0, z - 0.26, x + 0.26, 0.9, z + 0.26, { skip: 'yY', color: col }); }
  if (lod) return;
  for (let x = x0 + 1.5; x < x1 - 0.5; x += 3) for (let z = z0 + 1.5; z < z1 - 0.5; z += 3) g.box('lamp_lens', x - 0.5, y - 0.015, z - 0.25, x + 0.5, y, z + 0.25, { only: 'y' });
}
def('mkt_fuel_canopy', { player: false, lods: 2, size: [18, 6, 10] }, (g, lod) => fuelCanopy(g, lod, -9, -5, 9, 5, 5.0, FASCIA.green, [[-4.5, 0], [4.5, 0]], false));
// price totem: a slab 1.6 m wide, sign on top, price rows with lit digits, both faces
function totem(g, lod, x, z, yaw, word, col) {
  g.push(M.mul(M.translate(x, 0, z), M.rotY(yaw)));
  g.box('concrete', -0.9, 0, -0.3, 0.9, 0.5, 0.3, { skip: 'y', color: grey(0.7) });
  g.box('mkt_acp', -0.8, 0.5, -0.2, 0.8, 6.8, 0.2, { skip: 'y', color: grey(1.2) });
  g.box('mkt_acp', -0.82, 5.0, -0.22, 0.82, 6.8, 0.22, { skip: 'y', color: col });
  const si = signIndex(word); if (si >= 0) { const [u0, v0, u1, v1] = signUV(si); for (const s of [1, -1]) { const zz = s * 0.225; const a = [-0.75 * s, 5.7, zz], b = [0.75 * s, 5.7, zz]; g.quad('mkt_sign_lit', a, b, [0.75 * s, 6.075, zz], [-0.75 * s, 6.075, zz], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }); } }
  if (!lod) for (let r = 0; r < 3; r++) for (const s of [1, -1]) { const y = 4.3 - r * 0.75; g.box('metal_dark', -0.7, y, s * 0.2, 0.7, y + 0.55, s * 0.21, { only: s > 0 ? 'Z' : 'z' }); g.box('plastic', 0.0, y + 0.08, s * 0.211, 0.62, y + 0.47, s * 0.213, { only: s > 0 ? 'Z' : 'z', color: [1.0, 0.35, 0.05] }); }
  g.pop();
}
def('mkt_totem', { player: false, lods: 2, size: [1.8, 6.8, 0.6] }, (g, lod) => totem(g, lod, 0, 0, 0, 'BENZIN', FASCIA.green));
// steel roof truss across a span (bazaar halls): top chords, bottom chord, diagonals
// parallel-chord steel truss under the roof deck: top chord at y, bottom chord `depth` lower, zig-zag web
function truss(g, lod, x, z0, z1, y, depth, col) {
  const n = Math.max(4, Math.round((z1 - z0) / 1.5)), yb = y - depth;
  g.box('metal_paint', x - 0.06, y - 0.12, z0, x + 0.06, y, z1, { skip: 'Y', color: col }); g.box('metal_paint', x - 0.05, yb, z0 + 0.3, x + 0.05, yb + 0.1, z1 - 0.3, { color: col });
  if (lod) return;
  for (let i = 0; i < n; i++) { const za = z0 + (z1 - z0) * i / n, zb = z0 + (z1 - z0) * (i + 1) / n; g.bar('metal_paint', [x, i % 2 ? yb + 0.05 : y - 0.1, za], [x, i % 2 ? y - 0.1 : yb + 0.05, zb], 0.03, 0.03, { seg: 3, color: col }); }
}
def('mkt_truss', { player: false, lods: 2, size: [0.2, 1.2, 15] }, (g, lod) => truss(g, lod, 0, -7.5, 7.5, 1.2, 1.2, A(0x2f6b4a)));

// ------------------------------------------------------------------------------------------------ furniture (instanced, looted)
const lin1 = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
function srgb(g) { const w = (f) => (...a) => { const o = a[a.length - 1]; if (o && typeof o === 'object' && !Array.isArray(o) && o.color) a[a.length - 1] = { ...o, color: o.color.map(lin1) }; return f.apply(g, a); }; return { box: w(g.box), quad: w(g.quad), bar: w(g.bar), cyl: w(g.cyl) }; }
const F = (n, fp, loot, build) => { FURN[n] = fp; if (loot) FURN_LOOT[n] = loot; def('furn_' + n, { kind: 'instance', lods: 2, maxDist: 60, size: fp.slice(0, 3) }, (g, lod, o) => build(srgb(g), lod, o)); };
const WHITE = [0.92, 0.91, 0.88], STEEL = [0.6, 0.62, 0.63], BLACK = [0.08, 0.08, 0.09], CARD = [0.66, 0.53, 0.36];
const GOODS = [[0.82, 0.25, 0.18], [0.92, 0.76, 0.3], [0.25, 0.48, 0.72], [0.38, 0.62, 0.3], [0.9, 0.88, 0.82], [0.55, 0.3, 0.55], [0.95, 0.55, 0.15]];
function goodsRow(g, x0, x1, y, z0, z1, k = 0, hmax = 0.3) { for (let x = x0; x < x1 - 0.08; x += 0.13) { const c = GOODS[k++ % GOODS.length], h = 0.1 + ((k * 7) % 5) * hmax / 6; g.box('plastic', x, y, z0, x + 0.11, y + h, z1, { color: c }); } }
const lootBy = (map, dflt) => (kind) => map[kind] || dflt;
// checkout: belt counter with till, scanner, bagging end and the cashier's chair; length along z (customers walk along +x side)
F('mkt_checkout', [0.95, 2.1, 1.25, 'free'], 'register', (g, lod) => {
  g.box('plastic', -0.45, 0, -1.05, 0.45, 0.85, 1.05, { color: [0.86, 0.86, 0.84] });
  g.box('rubber', -0.4, 0.85, -0.95, 0.4, 0.87, 0.3, {}); g.box('steel', -0.45, 0.85, 0.3, 0.45, 0.88, 1.05, { color: STEEL });
  g.box('plastic', -0.42, 0.88, 0.35, -0.05, 1.15, 0.65, { color: BLACK }); g.box('plastic', -0.4, 1.15, 0.4, -0.1, 1.25, 0.45, { color: [0.15, 0.17, 0.2] });
  if (!lod) { g.box('plastic', 0.1, 0.88, 0.45, 0.35, 0.95, 0.75, { color: [0.2, 0.2, 0.22] }); g.bar('steel', [0.4, 0.85, -0.95], [0.4, 1.9, -0.95], 0.015, 0.015, { seg: 4 }); g.box('plastic', 0.34, 1.9, -1.0, 0.46, 2.08, -0.9, { color: [0.85, 0.15, 0.12] }); }
});
// multi-deck chiller with glass doors (dairy, drinks)
F('mkt_fridge_wall', [2.5, 0.9, 2.1, 'wall'], lootBy({ FUEL: 'shelf_drink', MALL: 'shelf_drink' }, 'fridge'), (g, lod) => {
  g.box('plastic', -1.25, 0, -0.45, 1.25, 2.1, 0.45, { skip: 'Z', color: WHITE }); g.box('plastic', -1.25, 0, 0.38, 1.25, 0.25, 0.45, { only: 'Z', color: [0.2, 0.2, 0.22] });
  g.box('plastic', -1.25, 1.9, 0.38, 1.25, 2.1, 0.45, { only: 'Z', color: [0.82, 0.15, 0.12] });
  if (lod) { g.box('glass', -1.2, 0.25, 0.43, 1.2, 1.9, 0.44, { only: 'Z' }); return; }
  for (let y = 0.35; y < 1.85; y += 0.38) { g.box('metal_paint', -1.2, y, -0.4, 1.2, y + 0.02, 0.35, { color: STEEL }); goodsRow(g, -1.18, 1.18, y + 0.02, -0.3, 0.25, Math.floor(y * 9), 0.26); }
  for (let x = -1.25; x < 1.2; x += 0.625) g.box('metal_paint', x, 0.25, 0.4, x + 0.03, 1.9, 0.45, { color: STEEL });
  g.box('glass', -1.25, 0.25, 0.44, 1.25, 1.9, 0.445, { only: 'Z', color: [0.7, 0.75, 0.78] });
});
// chest freezer island
F('mkt_freezer', [2.0, 0.95, 0.9, 'free'], 'freezer', (g, lod) => {
  g.box('plastic', -1.0, 0, -0.47, 1.0, 0.82, 0.47, { color: WHITE }); g.box('glass', -0.95, 0.83, -0.42, 0.95, 0.9, 0.42, { only: 'Y' });
  if (!lod) { goodsRow(g, -0.9, 0.9, 0.62, -0.35, 0.0, 3, 0.12); goodsRow(g, -0.9, 0.9, 0.62, 0.05, 0.38, 5, 0.12); }
});
// produce stand: tilted crates of fruit and vegetables on a stepped stand
F('mkt_produce', [1.8, 1.2, 0.95, 'free'], (kind) => (kind === 'GROCERY' ? 'crate' : 'shelf_food'), (g, lod) => {
  g.box('wood', -0.9, 0, -0.6, 0.9, 0.55, 0.6, { color: [0.55, 0.4, 0.26] }); g.box('wood', -0.9, 0.55, -0.6, 0.9, 0.9, -0.1, { color: [0.55, 0.4, 0.26] });
  const fr = [[0.85, 0.2, 0.12], [0.95, 0.6, 0.1], [0.45, 0.65, 0.2], [0.9, 0.8, 0.25], [0.55, 0.2, 0.35], [0.95, 0.4, 0.3]];
  for (let i = 0; i < 4; i++) for (const [z0, z1, y] of [[-0.55, -0.12, 0.9], [-0.05, 0.55, 0.55]]) { const x = -0.88 + i * 0.44; g.box('plastic', x, y, z0, x + 0.42, y + 0.05, z1, { color: CARD }); if (!lod) g.box('cloth', x + 0.03, y + 0.05, z0 + 0.03, x + 0.39, y + 0.14, z1 - 0.03, { color: fr[(i * 2 + (y > 0.6 ? 1 : 0)) % fr.length] }); }
});
// bread rack
F('mkt_bread', [1.5, 0.6, 1.8, 'wall'], 'shelf_food', (g, lod) => {
  g.box('wood', -0.75, 0, -0.3, 0.75, 1.8, -0.27, { color: [0.6, 0.45, 0.3] }); for (const x of [-0.75, 0.72]) g.box('wood', x, 0, -0.3, x + 0.03, 1.8, 0.3, { color: [0.6, 0.45, 0.3] });
  for (let y = 0.3; y < 1.8; y += 0.38) { g.box('wood', -0.72, y, -0.27, 0.72, y + 0.02, 0.3, { color: [0.6, 0.45, 0.3] }); if (!lod) for (let x = -0.66; x < 0.6; x += 0.24) g.box('cloth', x, y + 0.02, -0.2, x + 0.2, y + 0.1, 0.2, { color: [0.85, 0.62, 0.32] }); }
});
// drinks gondola (bottles)
F('mkt_drinks', [1.5, 1.0, 1.7, 'free'], 'shelf_drink', (g, lod) => {
  g.box('metal_paint', -0.75, 0, -0.02, 0.75, 1.7, 0.02, { color: [0.85, 0.85, 0.83] });
  for (let y = 0.12; y < 1.6; y += 0.4) for (const [a, b] of [[-0.5, -0.02], [0.02, 0.5]]) { g.box('metal_paint', -0.75, y, a, 0.75, y + 0.02, b, { color: [0.85, 0.85, 0.83] }); if (!lod) for (let x = -0.7; x < 0.66; x += 0.1) g.cyl('plastic', x + 0.04, (a + b) / 2, y + 0.02, y + 0.32, 0.035, 0.03, { seg: 4, color: GOODS[Math.floor((x + 1) * 7 + y * 3) % GOODS.length] }); }
});
// tall warehouse rack of a hypermarket: goods on the lower shelves, shrink-wrapped pallets on top
F('mkt_rack_goods', [2.7, 1.1, 3.6, 'free'], lootBy({ HARDWARE: 'shelf_tools', RETAIL: 'shelf_misc', MALL: 'shelf_misc' }, 'shelf_food'), (g, lod) => {
  const o = [0.95, 0.45, 0.12], b = [0.2, 0.35, 0.6];
  for (const x of [-1.35, 1.32]) for (const z of [-0.55, 0.52]) g.box('metal_paint', x, 0, z, x + 0.03, 3.6, z + 0.03, { color: b });
  for (const y of [0.1, 0.75, 1.4, 2.2]) { g.box('metal_paint', -1.35, y, -0.55, 1.35, y + 0.06, 0.55, { color: y < 2 ? [0.85, 0.85, 0.83] : o }); if (!lod && y < 2) for (const [a, c] of [[-0.5, -0.03], [0.03, 0.5]]) goodsRow(g, -1.3, 1.3, y + 0.06, a, c, Math.floor(y * 10), 0.4); }
  g.box('planks', -1.25, 2.26, -0.45, -0.05, 2.38, 0.45, { color: [0.8, 0.7, 0.55] }); g.box('cloth', -1.2, 2.38, -0.42, -0.1, 3.2, 0.42, { color: CARD });
  g.box('planks', 0.05, 2.26, -0.45, 1.25, 2.38, 0.45, { color: [0.8, 0.7, 0.55] }); g.box('cloth', 0.1, 2.38, -0.42, 1.2, 3.0, 0.42, { color: [0.75, 0.75, 0.78] });
});
// a few shopping trolleys nested in a row (no loot)
F('mkt_trolleys', [1.6, 0.65, 1.0, 'free'], null, (g, lod) => {
  for (let i = 0; i < (lod ? 1 : 4); i++) { const x = -0.6 + i * 0.3; g.box('steel', x - 0.25, 0.35, -0.28, x + 0.25, 0.85, 0.28, { only: 'yxXzZ', color: STEEL }); if (!lod) g.bar('plastic', [x - 0.3, 1.0, -0.3], [x - 0.3, 1.0, 0.3], 0.02, 0.02, { seg: 4, color: [0.85, 0.15, 0.12] }); }
  g.box('steel', -0.8, 0, -0.3, 0.8, 0.35, 0.3, { only: 'Y', color: STEEL });
});
// bazaar counter: concrete counter with tiled top, produce piled in heaps and crates, a scale
F('mkt_counter', [3.0, 1.0, 1.0, 'free'], (kind) => (kind === 'GROCERY' ? 'crate' : 'shelf_food'), (g, lod) => {
  g.box('concrete', -1.5, 0, -0.5, 1.5, 0.85, 0.5, { color: [0.8, 0.78, 0.74] }); g.box('tiles_floor', -1.52, 0.85, -0.52, 1.52, 0.9, 0.52, { color: [0.95, 0.95, 0.92] });
  const fr = [[0.85, 0.2, 0.12], [0.95, 0.6, 0.1], [0.45, 0.65, 0.2], [0.9, 0.8, 0.25], [0.55, 0.2, 0.35], [0.85, 0.75, 0.5]];
  for (let i = 0; i < 5; i++) { const x = -1.35 + i * 0.6, c = fr[i % fr.length]; g.box('plastic', x, 0.9, -0.4, x + 0.5, 1.0, 0.4, { color: CARD });
    if (lod) g.box('cloth', x + 0.04, 1.0, -0.34, x + 0.46, 1.06, 0.34, { color: c }); else for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) { const h = 0.06 + ((a * 3 + b * 5 + i) % 4) * 0.025, px = x + 0.06 + a * 0.14, pz = -0.32 + b * 0.16; g.box('cloth', px, 1.0, pz, px + 0.12, 1.0 + h, pz + 0.13, { color: c.map((v, q) => v * (0.85 + ((a + b + q) % 3) * 0.08)) }); } }
  if (!lod) { g.box('plastic', 1.15, 0.9, 0.05, 1.45, 0.98, 0.35, { color: WHITE }); g.box('steel', 1.2, 0.98, 0.08, 1.4, 1.0, 0.32, { color: STEEL }); }
});
// butcher / dairy counter: glass-fronted chilled display
F('mkt_meat', [2.0, 1.0, 1.25, 'free'], 'freezer', (g, lod) => {
  g.box('plastic', -1.0, 0, -0.5, 1.0, 0.8, 0.5, { color: WHITE }); g.box('steel', -1.0, 0.8, -0.5, 1.0, 0.85, 0.5, { color: STEEL });
  g.quad('glass', [-1.0, 0.85, 0.5], [1.0, 0.85, 0.5], [1.0, 1.25, 0.1], [-1.0, 1.25, 0.1], { double: true });
  if (!lod) for (let i = 0; i < 4; i++) g.box('cloth', -0.9 + i * 0.46, 0.85, -0.3, -0.5 + i * 0.46, 0.95, 0.35, { color: i % 2 ? [0.72, 0.22, 0.2] : [0.95, 0.9, 0.8] });
});
// lockable stall cabin of a covered bazaar: steel box with an open shutter and goods inside (back against a wall)
F('mkt_stall', [2.8, 1.8, 2.5, 'wall'], 'bazaar_stall', (g, lod) => {
  const c = [0.72, 0.76, 0.78];
  g.box('metal_sheet', -1.4, 0, -0.9, 1.4, 2.5, -0.86, { color: c }); for (const x of [-1.4, 1.36]) g.box('metal_sheet', x, 0, -0.9, x + 0.04, 2.5, 0.9, { color: c });
  g.box('metal_sheet', -1.4, 2.46, -0.9, 1.4, 2.5, 0.9, { color: c }); g.box('metal_shutter', -1.36, 2.1, 0.85, 1.36, 2.46, 0.9, { color: c });
  g.box('wood', -1.36, 0, 0.3, 1.36, 0.9, 0.86, { color: [0.6, 0.45, 0.3] });
  if (!lod) { for (const y of [1.0, 1.5, 1.95]) { g.box('wood', -1.36, y, -0.86, 1.36, y + 0.02, -0.5, { color: [0.6, 0.45, 0.3] }); goodsRow(g, -1.3, 1.3, y + 0.02, -0.82, -0.55, Math.floor(y * 9), 0.28); } goodsRow(g, -1.3, 1.3, 0.9, 0.35, 0.8, 2, 0.2); }
});
// folding market tent with a table of goods (outdoor stall rows)
F('mkt_tent', [2.6, 2.6, 2.6, 'free'], (kind) => (kind === 'GROCERY' ? 'crate' : 'shelf_misc'), (g, lod) => {
  const col = [[0.2, 0.42, 0.75], [0.92, 0.92, 0.9], [0.75, 0.2, 0.18]][0];
  for (const [x, z] of [[-1.25, -1.25], [1.25, -1.25], [-1.25, 1.25], [1.25, 1.25]]) g.bar('steel', [x, 0, z], [x, 2.1, z], 0.02, 0.02, { seg: 4 });
  g.quad('cloth', [-1.3, 2.1, 1.3], [1.3, 2.1, 1.3], [0, 2.6, 0], [0, 2.6, 0], { color: col, double: true }); g.quad('cloth', [1.3, 2.1, -1.3], [-1.3, 2.1, -1.3], [0, 2.6, 0], [0, 2.6, 0], { color: col, double: true });
  g.quad('cloth', [-1.3, 2.1, -1.3], [-1.3, 2.1, 1.3], [0, 2.6, 0], [0, 2.6, 0], { color: col, double: true }); g.quad('cloth', [1.3, 2.1, 1.3], [1.3, 2.1, -1.3], [0, 2.6, 0], [0, 2.6, 0], { color: col, double: true });
  g.box('wood', -1.0, 0.75, -0.4, 1.0, 0.8, 0.4, { color: [0.7, 0.6, 0.45] }); for (const x of [-0.95, 0.9]) g.box('steel', x, 0, -0.35, x + 0.04, 0.75, 0.35, {});
  if (!lod) goodsRow(g, -0.95, 0.95, 0.8, -0.3, 0.3, 1, 0.2);
});
// mall shop fittings
F('mkt_clothes', [1.6, 0.6, 1.6, 'free'], 'shelf_clothes', (g, lod) => {
  for (const x of [-0.75, 0.75]) g.bar('steel', [x, 0, 0], [x, 1.55, 0], 0.02, 0.02, { seg: 4 }); g.bar('steel', [-0.78, 1.55, 0], [0.78, 1.55, 0], 0.015, 0.015, { seg: 4 }); g.box('steel', -0.8, 0, -0.25, 0.8, 0.03, 0.25, { color: STEEL });
  const cl = [[0.2, 0.25, 0.4], [0.8, 0.78, 0.72], [0.55, 0.15, 0.15], [0.15, 0.15, 0.16], [0.4, 0.5, 0.35], [0.75, 0.6, 0.45]];
  for (let x = -0.7; x < 0.7; x += lod ? 0.35 : 0.09) g.box('cloth', x, 0.55, -0.22, x + 0.06, 1.5, 0.22, { color: cl[Math.floor((x + 1) * 11) % cl.length] });
});
F('mkt_display', [1.6, 0.6, 1.0, 'free'], 'shelf_misc', (g, lod) => {                   // glass display counter (phones, watches)
  g.box('plastic', -0.8, 0, -0.3, 0.8, 0.55, 0.3, { color: WHITE }); g.box('glass', -0.8, 0.55, -0.3, 0.8, 0.98, 0.3, { skip: 'y' });
  if (!lod) for (let x = -0.7; x < 0.7; x += 0.2) g.box('plastic', x, 0.58, -0.08, x + 0.08, 0.6, 0.08, { color: BLACK });
});
F('mkt_pharmacy', [1.5, 0.45, 2.0, 'wall'], 'shelf_med', (g, lod) => {
  g.box('plastic', -0.75, 0, -0.22, 0.75, 2.0, -0.2, { color: WHITE }); for (const x of [-0.75, 0.73]) g.box('plastic', x, 0, -0.22, x + 0.02, 2.0, 0.22, { color: WHITE });
  for (let y = 0.4; y < 2.0; y += 0.32) { g.box('plastic', -0.73, y, -0.2, 0.73, y + 0.02, 0.22, { color: WHITE }); if (!lod) for (let x = -0.7; x < 0.66; x += 0.09) g.box('plastic', x, y + 0.02, -0.12, x + 0.07, y + 0.13, 0.1, { color: x * 7 % 2 > 1 ? [0.95, 0.95, 0.95] : [0.3, 0.55, 0.75] }); }
});
// food court: table with four chairs; kiosk counter with menu board and drinks
F('mkt_fc_table', [1.7, 1.7, 0.95, 'free'], null, (g, lod) => {
  g.box('plastic', -0.45, 0.72, -0.45, 0.45, 0.75, 0.45, { color: [0.92, 0.9, 0.86] }); g.bar('steel', [0, 0, 0], [0, 0.72, 0], 0.04, 0.04, { seg: 5 });
  for (const [x, z] of [[0, -0.72], [0, 0.72], [-0.72, 0], [0.72, 0]]) { g.box('plastic', x - 0.2, 0.44, z - 0.2, x + 0.2, 0.47, z + 0.2, { color: [0.9, 0.55, 0.15] }); if (!lod) g.box('plastic', x - 0.2 + (x > 0 ? 0.36 : x < 0 ? 0 : 0), 0.47, z - 0.2 + (z > 0 ? 0.36 : z < 0 ? 0 : 0), x - 0.2 + (x > 0 ? 0.4 : x < 0 ? 0.04 : 0.4), 0.85, z - 0.2 + (z > 0 ? 0.4 : z < 0 ? 0.04 : 0.4), { color: [0.9, 0.55, 0.15] }); }
});
F('mkt_fc_counter', [2.4, 0.8, 1.15, 'free'], 'fastfood', (g, lod) => {
  g.box('plastic', -1.2, 0, -0.4, 1.2, 1.05, 0.4, { color: [0.85, 0.3, 0.15] }); g.box('marble', -1.22, 1.05, -0.42, 1.22, 1.1, 0.42, { color: [0.3, 0.3, 0.3] });
  if (!lod) { g.box('plastic', 0.5, 1.1, -0.2, 0.8, 1.25, 0.1, { color: BLACK }); g.box('steel', -1.0, 1.1, -0.35, -0.3, 1.15, -0.05, { color: STEEL }); }
});
// food-court counters of the fast-food chains: counter in the chain's colour, its name on a lit board above
// (chain key -> [look, colour, sign word, stripe colour on the counter front])
const FC_CHAINS = { kfc: ['kefsi', 0xc8102e, 'KEFSI', 0xf2f2f2], evos: ['yevos', 0x00843d, 'Yevos', 0xf2f2f2], oqtepa: ['qoratepa', 0xe30613, 'Qoratepa Lavash', 0x3a3a3c],
  bellissimo: ['barakalla', 0xd7141a, 'Barakalla pitsa', 0xf2f2f2], feedup: ['feedtepa', 0x141414, 'FeedTepa', 0xffcc00], maxway: ['maksyol', 0x4a2a8a, 'Maks Yo\'l', 0xffd400],
  look: ['loothere', 0xd71920, 'Loot here', 0xffd200] };
for (const [look, col, word, stripe] of Object.values(FC_CHAINS)) F('mkt_fc_' + look, [2.4, 0.8, 2.6, 'free'], 'fastfood', (g, lod) => {
  g.box('plastic', -1.2, 0, -0.4, 1.2, 1.05, 0.4, { color: lin(col) }); g.box('marble', -1.22, 1.05, -0.42, 1.22, 1.1, 0.42, { color: [0.85, 0.85, 0.85] });
  if (!lod) for (let k = 0; k < 6; k++) g.box('plastic', -1.1 + k * 0.4, 0.15, 0.4, -0.95 + k * 0.4, 0.95, 0.41, { only: 'Z', color: lin(stripe) });
  g.box('steel', -0.05, 1.1, -0.35, 0.05, 2.0, -0.3, { color: STEEL });
  const i = RETAIL_SIGNS.findIndex((x) => x[0] === word), [u0, v0, u1, v1] = retailSignUV(i);
  g.quad('retail_brand', [-1.0, 2.0, -0.3], [1.0, 2.0, -0.3], [1.0, 2.5, -0.3], [-1.0, 2.5, -0.3], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], double: true });
});
// cinema: a row of six seats facing +z, and the screen on its wall
F('mkt_seats', [4.2, 0.9, 1.05, 'free'], null, (g, lod) => {
  for (let i = 0; i < 6; i++) { const x = -1.75 + i * 0.7; g.box('cloth', x - 0.3, 0.2, -0.35, x + 0.3, 0.45, 0.35, { color: [0.55, 0.12, 0.14] }); g.box('cloth', x - 0.3, 0.45, -0.45, x + 0.3, 1.05, -0.3, { color: [0.55, 0.12, 0.14] }); if (!lod) g.box('plastic', x + 0.3, 0, -0.4, x + 0.36, 0.65, 0.3, { color: BLACK }); }
});
F('mkt_screen', [6.0, 0.15, 3.8, 'wall'], null, (g, lod) => { g.box('plastic', -3.0, 0.8, -0.07, 3.0, 3.8, -0.03, { color: BLACK }); g.box('plastic', -2.85, 0.95, -0.03, 2.85, 3.65, -0.02, { only: 'Z', color: [0.88, 0.88, 0.86] }); });
// mall bench (galleries)
F('mkt_bench', [1.8, 0.6, 0.45, 'free'], null, (g, lod) => { g.box('wood', -0.9, 0.38, -0.3, 0.9, 0.45, 0.3, { color: [0.55, 0.38, 0.25] }); for (const x of [-0.75, 0.7]) g.box('steel', x, 0, -0.25, x + 0.05, 0.38, 0.25, { color: STEEL }); });
// fuel: dispenser on an island kerb (no loot), cylinder rack of a methane compressor yard, concrete blast wall between lanes
F('mkt_pump', [1.3, 0.7, 2.1, 'free'], null, (g, lod) => {
  g.box('concrete', -0.65, 0, -0.35, 0.65, 0.18, 0.35, { color: [0.85, 0.82, 0.3] });
  g.box('mkt_acp', -0.45, 0.18, -0.22, 0.45, 1.9, 0.22, { color: [0.95, 0.95, 0.95] }); g.box('mkt_acp', -0.46, 1.6, -0.23, 0.46, 2.1, 0.23, { color: [0.15, 0.48, 0.25] });
  for (const s of [1, -1]) { g.box('metal_dark', -0.3, 1.1, s * 0.22, 0.3, 1.45, s * 0.225, { only: s > 0 ? 'Z' : 'z' }); if (!lod) { g.bar('rubber', [0.42 * s, 1.2, s * 0.1], [0.55 * s, 0.6, s * 0.3], 0.02, 0.02, { seg: 4 }); g.box('plastic', 0.4 * s - 0.04, 0.9, -0.05, 0.4 * s + 0.04, 1.1, 0.05, { color: BLACK }); } }
});
F('mkt_cng_rack', [3.0, 1.3, 2.3, 'free'], null, (g, lod) => {
  for (const x of [-1.4, 1.35]) g.box('metal_paint', x, 0, -0.6, x + 0.05, 2.3, 0.6, { color: [0.3, 0.32, 0.34] });
  for (let r = 0; r < 4; r++) for (let q = 0; q < 3; q++) g.bar('metal_paint', [-1.35, 0.3 + r * 0.5, -0.4 + q * 0.4], [1.35, 0.3 + r * 0.5, -0.4 + q * 0.4], 0.17, 0.17, { seg: lod ? 4 : 8, color: [0.85, 0.85, 0.82] });
  if (!lod) g.bar('pipe_yellow', [-1.4, 2.25, 0], [1.4, 2.25, 0], 0.05, 0.05, { seg: 6 });
});
F('mkt_blastwall', [3.0, 0.3, 2.0, 'free'], null, (g, lod) => { g.box('concrete', -1.5, 0, -0.15, 1.5, 2.0, 0.15, { color: [0.85, 0.83, 0.8] }); if (!lod) g.box('metal_paint', -1.5, 1.95, -0.16, 1.5, 2.0, 0.16, { color: [0.85, 0.75, 0.2] }); });
F('mkt_vending', [1.0, 0.85, 1.9, 'wall'], 'vending', (g, lod) => {
  g.box('plastic', -0.5, 0, -0.42, 0.5, 1.9, 0.42, { color: [0.78, 0.15, 0.12] }); g.box('glass', -0.42, 0.7, 0.42, 0.25, 1.8, 0.425, { only: 'Z' });
  if (!lod) for (let y = 0.8; y < 1.75; y += 0.24) goodsRow(g, -0.4, 0.22, y, 0.2, 0.4, Math.floor(y * 8), 0.12);
});
// building materials and car parts
F('mkt_bricks', [1.2, 1.0, 1.1, 'free'], 'buildmat', (g, lod) => { g.box('planks', -0.6, 0, -0.5, 0.6, 0.14, 0.5, { color: [0.8, 0.7, 0.55] }); g.box('brick_red', -0.55, 0.14, -0.45, 0.55, 1.05, 0.45, { color: [1.1, 1.0, 0.95] }); });
F('mkt_cement', [1.2, 1.0, 0.9, 'free'], 'buildmat', (g, lod) => {
  g.box('planks', -0.6, 0, -0.5, 0.6, 0.14, 0.5, { color: [0.8, 0.7, 0.55] });
  for (let l = 0; l < (lod ? 1 : 5); l++) for (const x of [-0.3, 0.3]) g.box('cloth', x - 0.27, 0.14 + l * 0.15, -0.45, x + 0.27, 0.28 + l * 0.15, 0.45, { color: l % 2 ? [0.78, 0.76, 0.7] : [0.72, 0.68, 0.58] });
  if (lod) g.box('cloth', -0.57, 0.28, -0.45, 0.57, 0.88, 0.45, { color: [0.75, 0.72, 0.64] });
});
F('mkt_pipes', [3.0, 1.0, 1.5, 'free'], 'metalshelf', (g, lod) => {
  for (const x of [-1.3, 0, 1.3]) { g.box('metal_paint', x - 0.04, 0, -0.45, x + 0.04, 1.5, -0.37, { color: [0.3, 0.35, 0.5] }); g.box('metal_paint', x - 0.04, 0, 0.37, x + 0.04, 1.5, 0.45, { color: [0.3, 0.35, 0.5] }); g.box('metal_paint', x - 0.04, 0.6, -0.45, x + 0.04, 0.65, 0.45, { color: [0.3, 0.35, 0.5] }); }
  for (let q = 0; q < (lod ? 2 : 7); q++) for (const y of [0.7, 0.05]) g.bar(q % 2 ? 'steel' : 'plastic', [-1.5, y + 0.06 + (q % 3) * 0.1, -0.35 + q * 0.11], [1.5, y + 0.06 + (q % 3) * 0.1, -0.35 + q * 0.11], 0.045, 0.045, { seg: 5, color: q % 2 ? STEEL : [0.85, 0.85, 0.8] });
});
F('mkt_tyre_rack', [2.0, 0.6, 2.0, 'wall'], 'metalshelf', (g, lod) => {
  for (const x of [-1.0, 0.97]) g.box('metal_paint', x, 0, -0.3, x + 0.03, 2.0, 0.3, { color: [0.8, 0.45, 0.12] });
  for (const y of [0.05, 1.0]) { g.box('metal_paint', -1.0, y, -0.3, 1.0, y + 0.05, 0.3, { color: [0.8, 0.45, 0.12] }); for (let x = -0.8; x < 0.9; x += 0.4) g.bar('rubber', [x, y + 0.42, -0.28], [x, y + 0.42, 0.28], 0.33, 0.33, { seg: lod ? 6 : 10 }); }
});
F('mkt_parts', [2.0, 0.6, 2.2, 'wall'], (kind) => (kind === 'HARDWARE' ? 'metalshelf' : 'carparts'), (g, lod) => {
  g.box('metal_paint', -1.0, 0, -0.3, 1.0, 2.2, -0.28, { color: [0.45, 0.5, 0.55] }); for (const x of [-1.0, 0.97]) g.box('metal_paint', x, 0, -0.3, x + 0.03, 2.2, 0.3, { color: [0.45, 0.5, 0.55] });
  for (let y = 0.1; y < 2.1; y += 0.5) { g.box('metal_paint', -0.97, y, -0.28, 0.97, y + 0.03, 0.3, { color: [0.45, 0.5, 0.55] }); if (!lod) for (let x = -0.9; x < 0.85; x += 0.3) g.box('plastic', x, y + 0.03, -0.2, x + 0.24, y + 0.2 + ((x * 10) % 3) * 0.04, 0.22, { color: x > 0 ? CARD : [0.25, 0.27, 0.3] }); }
});
// parking basement column (concrete, striped) — no loot
F('mkt_column', [0.6, 0.6, 2.9, 'free'], null, (g, lod) => { g.box('concrete', -0.3, 0, -0.3, 0.3, 2.9, 0.3, { skip: 'y', color: [0.85, 0.84, 0.82] }); if (!lod) g.box('metal_paint', -0.31, 0, -0.31, 0.31, 0.8, 0.31, { skip: 'yY', color: [0.85, 0.7, 0.15] }); });

// ------------------------------------------------------------------------------------------------ room programmes
defProgram('mkt_sales', [['shelf', 'wall', 2, 8, 0.9], ['mkt_bread', 'wall', 1, 2, 0.6], ['mkt_drinks', 'free', 0, 2, 0.5]]);
defProgram('mkt_hyper', [['shelf', 'wall', 2, 10, 0.8], ['mkt_fridge_wall', 'wall', 1, 4, 0.7]]);
defProgram('mkt_stock', [['rack', 'grid', 2, 20, 1], ['pallet', 'free', 1, 6, 0.8], ['mkt_trolleys', 'free', 0, 1, 0.4]]);
defProgram('mkt_staff', [['table_set', 'free', 1, 1, 0.8], ['cabinet', 'wall', 1, 2, 0.8], ['fridge', 'wall', 1, 1, 0.6], ['desk', 'free', 0, 1, 0.5]]);
defProgram('mkt_entry', [['mkt_trolleys', 'free', 1, 2, 0.8], ['mkt_vending', 'wall', 0, 1, 0.5]]);
defProgram('mkt_hall', [['mkt_bench', 'free', 0, 2, 0.4]]);                     // mall galleries and corridors stay clear
defProgram('mkt_clothes', [['shelf', 'wall', 1, 4, 0.6], ['mkt_clothes', 'grid', 2, 10, 1], ['counter', 'free', 1, 1, 0.9]]);
defProgram('mkt_phones', [['mkt_display', 'grid', 2, 6, 1], ['shelf', 'wall', 1, 3, 0.8], ['counter', 'free', 0, 1, 0.5]]);
defProgram('mkt_shoes', [['shelf', 'wall', 2, 8, 1], ['mkt_bench', 'free', 1, 2, 0.7], ['counter', 'free', 1, 1, 0.8]]);
defProgram('mkt_pharm', [['mkt_pharmacy', 'wall', 2, 6, 1], ['counter', 'free', 1, 1, 1]]);
defProgram('mkt_home', [['shelf', 'wall', 2, 6, 1], ['gondola', 'grid', 1, 6, 0.8], ['counter', 'free', 1, 1, 0.8]]);
defProgram('mkt_minimart', [['shelf', 'wall', 2, 6, 1], ['mkt_fridge_wall', 'wall', 1, 1, 0.8], ['gondola', 'grid', 1, 4, 0.8], ['counter', 'free', 1, 1, 1]]);
defProgram('mkt_fc', [['mkt_fc_table', 'free', 1, 3, 0.5]]);
for (const [look] of Object.values(FC_CHAINS)) defProgram('mkt_fc_unit_' + look, [['mkt_fc_' + look, 'free', 1, 1, 1], ['fridge', 'wall', 1, 1, 0.8], ['kitchen', 'wall', 1, 2, 0.8]]);
defProgram('mkt_savatcha', [['counter', 'free', 1, 3, 1], ['mkt_fridge_wall', 'wall', 1, 3, 1], ['shelf', 'wall', 2, 12, 1], ['gondola', 'grid', 2, 14, 1], ['retail_produce', 'low', 0, 3, 0.7]]);
defProgram('mkt_fc_unit', [['mkt_fc_counter', 'free', 1, 1, 1], ['fridge', 'wall', 1, 1, 0.8], ['kitchen', 'wall', 1, 1, 0.7], ['mkt_vending', 'wall', 0, 1, 0.4]]);
defProgram('mkt_cinema', [['mkt_screen', 'wall', 0, 0, 0]]);
defProgram('mkt_cine_lobby', [['counter', 'free', 1, 2, 1], ['mkt_vending', 'wall', 1, 2, 0.8], ['sofa', 'low', 1, 2, 0.6]]);
defProgram('mkt_parking', [['mkt_column', 'free', 0, 0, 0]]);
defProgram('mkt_bazaar', [['mkt_stall', 'wall', 2, 12, 1], ['mkt_meat', 'free', 0, 2, 0.5]]);
defProgram('mkt_bshop', [['shelf', 'wall', 1, 4, 1], ['mkt_counter', 'free', 0, 1, 0.5], ['pallet', 'free', 0, 1, 0.4]]);
defProgram('mkt_buildmat', [['mkt_pipes', 'free', 0, 1, 0.6], ['mkt_bricks', 'free', 1, 3, 0.9], ['mkt_cement', 'free', 1, 3, 0.9], ['shelf', 'wall', 1, 3, 0.8], ['counter', 'free', 0, 1, 0.5]]);
defProgram('mkt_carparts', [['mkt_parts', 'wall', 1, 4, 1], ['mkt_tyre_rack', 'wall', 1, 2, 0.8], ['tyres', 'free', 0, 3, 0.7], ['counter', 'free', 1, 1, 0.8]]);
defProgram('mkt_fuelshop', [['mkt_fridge_wall', 'wall', 1, 2, 0.9], ['shelf', 'wall', 1, 4, 1], ['mkt_vending', 'wall', 0, 1, 0.6], ['gondola', 'grid', 1, 3, 0.8]]);
defProgram('mkt_forecourt', [['mkt_column', 'free', 0, 0, 0]]);
defProgram('mkt_yard', [['mkt_cng_rack', 'grid', 1, 6, 1]]);
defProgram('mkt_upper', [['cabinet', 'wall', 1, 3, 0.8], ['desk', 'grid', 1, 6, 1], ['shelf', 'wall', 0, 2, 0.5]]);
// zone -> programme (null: left empty; stair cores and passages)
const ZONE = { sales: 'mkt_sales', hyper: 'mkt_hyper', stock: 'mkt_stock', staff: 'mkt_staff', wc: 'bath', entry: 'mkt_entry', hall: 'mkt_hall', clothes: 'mkt_clothes', phones: 'mkt_phones',
  shoes: 'mkt_shoes', pharm: 'mkt_pharm', home: 'mkt_home', minimart: 'mkt_minimart', fc: 'mkt_fc', fcunit: 'mkt_fc_unit', cinema: 'mkt_cinema', cinelobby: 'mkt_cine_lobby',
  parking: 'mkt_parking', bazaar: 'mkt_bazaar', bshop: 'mkt_bshop', buildmat: 'mkt_buildmat', carparts: 'mkt_carparts', fuelshop: 'mkt_fuelshop', forecourt: 'mkt_forecourt',
  yard: 'mkt_yard', office: 'mkt_upper', core: null, pass: null, void: null,
  savatcha: 'mkt_savatcha', havas: 'mkt_savatcha', sapi: 'retail_unit_sapi', mayiz: 'retail_unit_pickup',
  ...Object.fromEntries(Object.values(FC_CHAINS).flatMap(([l]) => [[l, 'retail_unit_' + l], ['fc' + l, 'mkt_fc_unit_' + l]])) };   // chains (mallTenants)
const UNIT_KINDS = ['clothes', 'clothes', 'clothes', 'shoes', 'phones', 'phones', 'home', 'pharm', 'minimart'];

// ------------------------------------------------------------------------------------------------ planning helpers
const inMask = (nx, nz, m, i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? m[i + j * nx] : 0);
const areaOf = (m) => { let n = 0; for (const v of m) n += v ? 1 : 0; return n * CELL * CELL; };
// frontmost / backmost cell of every column (+z is the street)
function columns(nx, nz, m) { const jf = new Int32Array(nx).fill(-1), jb = new Int32Array(nx).fill(-1); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (m[i + j * nx]) { if (jb[i] < 0) jb[i] = j; jf[i] = j; } return { jf, jb }; }
// fresh blueprint with zones and planned furniture per level
function blueprint(s, style, levels, h) {
  const bp = newBlueprint(s.nx, s.nz, style, levels, h); bp.seed = s.seed; bp.basementTried = true;
  for (const L of bp.levels) { L.mz = new Array(s.nx * s.nz).fill(null); L.mf = []; }
  bp.roomType = (k, room, t) => {
    const L = allLevels(bp)[k]; if (!L || !L.mz) return t; const cnt = {};
    for (const c of room.cells) { const z = L.mz[c]; if (z) cnt[z] = (cnt[z] || 0) + 1; }
    let best = null, bn = 0; for (const z in cnt) if (cnt[z] > bn) { bn = cnt[z]; best = z; }
    return best === null || t === 'corridor' ? t : ZONE[best] === undefined ? t : ZONE[best];           // corridors stay clear
  };
  bp.fixedFurn = (k, room) => { const L = allLevels(bp)[k]; if (!L || !L.mf || !L.mf.length) return null; const set = new Set(room.cells); return L.mf.filter((f) => set.has(Math.floor(f[1] / CELL) + Math.floor(f[2] / CELL) * s.nx)); };
  return bp;
}
const sub = (s) => s.sub || null;
// Interior walls between zones of one level: every edge between two floor cells with different zone labels gets a wall; per pair of
// labels one doorway (piece from door(pair) or 'door') near the middle of their boundary, at an edge door(pair) accepts.
function zoneWalls(L, nx, nz, o = {}) {
  const lab = L.mz, fl = L.floor, groups = new Map();
  const key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  const unit = o.unit || ((c) => lab[c]);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = i + j * nx; if (!fl[c] && lab[c] !== 'core') continue;
    for (const [axis, ni, nj] of [[0, i, j - 1], [1, i - 1, j]]) {
      if (ni < 0 || nj < 0) continue; const d = ni + nj * nx; if (!fl[d] && lab[d] !== 'core') continue; const ua = unit(c), ub = unit(d); if (ua === ub || ua == null || ub == null) continue;
      const k = key(String(ua), String(ub)); if (!groups.has(k)) groups.set(k, { a: ua, b: ub, za: lab[c], zb: lab[d], edges: [] }); groups.get(k).edges.push([i, j, axis, c, d]);
    }
  }
  for (const gr of groups.values()) {
    const pieces = o.piece ? o.piece(gr) : { wall: 'wall', door: 'door' };
    const E = gr.edges.sort((p, q) => p[2] - q[2] || p[0] - q[0] || p[1] - q[1]);
    const ok = E.filter((e) => !o.doorOk || o.doorOk(e, gr)); const nd = pieces.doors || 1; const doors = new Set();
    if (pieces.door && ok.length) for (let t = 0; t < nd; t++) doors.add(ok[Math.min(ok.length - 1, Math.floor((t + 0.5) * ok.length / nd))]);
    for (const e of E) L.walls.push([e[0], e[1], e[2], 0, doors.has(e) ? pieces.door : (pieces.wallAt ? pieces.wallAt(e) : pieces.wall)]);
  }
}
// One switchback stair core at column i (flights in columns i and i+1, landings at both ends), the block j0-1 .. j0+len inside the
// mask on every level; the core's cells get zone 'core' (walled off by zoneWalls, doors only onto the landings). Returns the core or null.
function core(bp, mask, i, j0) {
  const { nx } = bp, Lmax = Math.max(...bp.levels.slice(0, -1).map((L) => stairCells(L.h)));
  for (let jj = j0 - 1; jj <= j0 + Lmax; jj++) for (const ii of [i, i + 1]) if (!inMask(nx, bp.nz, mask, ii, jj)) return null;
  for (const L of bp.levels) for (let jj = j0 - 1; jj <= j0 + Lmax; jj++) for (const ii of [i, i + 1]) { if (L.mz[ii + jj * nx] === 'void') return null; }
  for (const L of bp.levels) for (let jj = j0 - 1; jj <= j0 + Lmax; jj++) for (const ii of [i, i + 1]) L.mz[ii + jj * nx] = 'core';
  let col = i, dir = 1, jb = j0;
  for (let k = 0; k < bp.levels.length - 1; k++) {
    const len = stairCells(bp.levels[k].h); bp.levels[k].stairs.push([col, jb, dir, len]);
    const lo = dir === 1 ? jb : jb - len + 1; for (let d = 0; d < len; d++) bp.levels[k + 1].floor[col + (lo + d) * nx] = 0;
    const top = dir === 1 ? jb + len - 1 : jb - len + 1; col = col === i ? i + 1 : i; dir = dir === 1 ? 3 : 1; jb = top;
  }
  return { i, j0, j1: j0 + Lmax, land: new Set([j0 - 1, j0 + Lmax]) };
}
// remove the interior walls standing across a flight (on its level and the level above)
function clearFlight(bp, k, i, j, dir, len) {
  const cells = new Set(); for (let d = 0; d < len; d++) cells.add((i + [1, 0, -1, 0][dir] * d) + ',' + (j + [0, 1, 0, -1][dir] * d));
  for (const L of [bp.levels[k], bp.levels[k + 1]]) if (L) L.walls = L.walls.filter(([wi, wj, ax, face]) => face !== 0 || !(ax === 0 ? cells.has(wi + ',' + (wj - 1)) && cells.has(wi + ',' + wj) : cells.has((wi - 1) + ',' + wj) && cells.has(wi + ',' + wj)));
}
// try cores at the given columns (each with every j), first that fits wins
function placeCore(bp, mask, cols, rowPref = 'back') {
  if (bp.levels.length < 2) return null; const Lmax = Math.max(...bp.levels.slice(0, -1).map((L) => stairCells(L.h)));
  for (const i of cols) { if (i < 0 || i + 1 >= bp.nx) continue; const js = []; for (let j = 1; j + Lmax < bp.nz; j++) js.push(j); if (rowPref !== 'back') js.reverse();
    for (const j of js) { const c = core(bp, mask, i, j); if (c) return c; } }
  return null;
}
const coreDoorOk = (cores, nx) => (e, gr) => {             // a door into a stair core only where it opens onto a landing row
  if (gr.za !== 'core' && gr.zb !== 'core') return true;
  const [i, j, axis, c, d] = e; const cc = gr.za === 'core' ? c : d, ci = cc % nx, cj = (cc - ci) / nx;
  return cores.some((K) => ci >= K.i && ci <= K.i + 1 && K.land.has(cj));
};
// Reachability per level: flood over floor cells across edges with no wall or a passable piece. Unreached regions get a door in a
// wall to a reached one (interior first, then an outside door on the ground floor). Seeds: the outside (ground), stair arrivals.
const PASS = new Set(['door', 'opening', 'mkt_glass_door', 'mkt_unit_door', 'mkt_shutter', 'mkt_loading', 'mkt_gate', 'rail', 'half']);
function connectLevel(bp, k, PIECES) {
  const L = bp.levels[k], { nx, nz } = bp, fl = L.floor; const em = new Map();
  for (const w of L.walls) { const n = Math.max(1, (PIECES[w[4]] && PIECES[w[4]].cells) || 1); for (let t = 0; t < n; t++) em.set(w[2] + ':' + (w[2] ? w[0] : w[0] + t) + ':' + (w[2] ? w[1] + t : w[1]), w); }
  const passable = (w) => !w || PASS.has(w[4]) || (PIECES[w[4]] && (PIECES[w[4]].open === 'door' || PIECES[w[4]].open === 'opening' || PIECES[w[4]].blocks === false));
  const stairC = new Set(); for (const [i, j, dir, n] of L.stairs) for (let d = 0; d < n; d++) stairC.add((i + [1, 0, -1, 0][dir] * d) + (j + [0, 1, 0, -1][dir] * d) * nx);
  if (k > 0) for (const [i, j, dir, n] of bp.levels[k - 1].stairs) { const ti = i + [1, 0, -1, 0][dir] * n, tj = j + [0, 1, 0, -1][dir] * n; stairC.add(ti + tj * nx); }
  const has = (c) => fl[c] || stairC.has(c);
  for (let guard = 0; guard < 200; guard++) {
    const seen = new Uint8Array(nx * nz), q = [];
    for (let c = 0; c < nx * nz; c++) { if (!has(c)) continue; const i = c % nx, j = (c - i) / nx;
      if (k === 0) { for (const [ax, ei, ej, ni, nj] of [[0, i, j, i, j - 1], [0, i, j + 1, i, j + 1], [1, i, j, i - 1, j], [1, i + 1, j, i + 1, j]]) if (!inMask(nx, nz, fl, ni, nj) && passable(em.get(ax + ':' + ei + ':' + ej))) { seen[c] = 1; q.push(c); break; } }
      else if (stairC.has(c)) { seen[c] = 1; q.push(c); } }
    if (k === 0 && !q.length) { const w = L.walls.find((w) => w[3] !== 0 && PIECES[w[4]] && !PIECES[w[4]].cells); if (w) { w[4] = 'door'; continue; } return; }
    while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx;
      for (const [ax, ei, ej, ni, nj] of [[0, i, j, i, j - 1], [0, i, j + 1, i, j + 1], [1, i, j, i - 1, j], [1, i + 1, j, i + 1, j]]) { if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue; const d = ni + nj * nx; if (seen[d] || !has(d)) continue; if (!passable(em.get(ax + ':' + ei + ':' + ej))) continue; seen[d] = 1; q.push(d); } }
    let fixed = false;
    for (let c = 0; c < nx * nz && !fixed; c++) { if (!has(c) || seen[c]) continue; const i = c % nx, j = (c - i) / nx;
      for (const [ax, ei, ej, ni, nj] of [[0, i, j, i, j - 1], [0, i, j + 1, i, j + 1], [1, i, j, i - 1, j], [1, i + 1, j, i + 1, j]]) { if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue; const d = ni + nj * nx; if (!seen[d]) continue; const w = em.get(ax + ':' + ei + ':' + ej); if (w && w[3] === 0 && !(PIECES[w[4]] && PIECES[w[4]].cells > 1)) { w[4] = L.mz[c] === 'core' || L.mz[d] === 'core' ? 'door' : (PIECES.mkt_unit_door && /^mkt_unit/.test(w[4]) ? 'mkt_unit_door' : 'door'); fixed = true; break; } } }
    if (!fixed && k === 0) for (let c = 0; c < nx * nz && !fixed; c++) { if (!has(c) || seen[c]) continue; const i = c % nx, j = (c - i) / nx;
      for (const [ax, ei, ej, ni, nj] of [[0, i, j, i, j - 1], [0, i, j + 1, i, j + 1], [1, i, j, i - 1, j], [1, i + 1, j, i + 1, j]]) { if (inMask(nx, nz, fl, ni, nj)) continue; const w = em.get(ax + ':' + ei + ':' + ej); if (w && w[3] !== 0 && !(PIECES[w[4]] && PIECES[w[4]].cells > 1)) { w[4] = 'door'; fixed = true; break; } } }
    if (!fixed) return;
  }
}
// sign atlas helpers
const SI = (w) => Math.max(0, signIndex(w));
// fascia along a run of front edges [i0..i1] on row j (axis 0, face +1) with one sign centred on [sa..sb] (cells)
function fasciaRun(L, i0, i1, j, col, word, lit, face = 1) {
  const n = i1 - i0 + 1, sw = Math.min(n, Math.max(3, Math.min(6, Math.round(n * 0.4)))), sa = i0 + Math.floor((n - sw) / 2);
  for (let i = i0; i <= i1; i++) {
    const o = { col, ends: i === i0 || i === i1 }; if (word && i === sa) { o.sign = SI(word); o.a = 0; o.b = sw * CELL; o.lit = lit; }
    L.att.push([i, j, 0, face, 'mkt_fascia', o]);
  }
}
// edge pickers for perimeter(): which side of the footprint an outside edge belongs to
function sideOf(cols, i, j, axis, face) {
  if (axis === 0 && face > 0 && cols.jf[i] === j - 1) return 'front';
  if (axis === 0 && face < 0 && cols.jb[i] === j) return 'back';
  if (axis === 0) return 'inner'; return face > 0 ? 'right' : 'left';
}
// longest run of front edges: [i0, i1, j]
function frontRuns(nx, cols) { const runs = []; let cur = null; for (let i = 0; i < nx; i++) { const j = cols.jf[i]; if (j < 0) { cur = null; continue; } if (cur && cur.j === j + 1 && cur.i1 === i - 1) cur.i1 = i; else { cur = { i0: i, i1: i, j: j + 1 }; runs.push(cur); } } return runs.sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0)); }
function backRuns(nx, cols) { const runs = []; let cur = null; for (let i = 0; i < nx; i++) { const j = cols.jb[i]; if (j < 0) { cur = null; continue; } if (cur && cur.j === j && cur.i1 === i - 1) cur.i1 = i; else { cur = { i0: i, i1: i, j }; runs.push(cur); } } return runs.sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0)); }
// the largest rectangle of cells with zone z on a level (exclusive ends)
function bigRect(L, nx, nz, z) { const m = new Uint8Array(nx * nz); for (let c = 0; c < nx * nz; c++) m[c] = L.floor[c] && L.mz[c] === z ? 1 : 0; let best = null, ba = 0; for (const r of rects(nx, nz, m)) { const a = (r[2] - r[0]) * (r[3] - r[1]); if (a > ba) { ba = a; best = r; } } return best; }
// rows of free items with aisles inside a rectangle (metres): items of size w x d, yaw 0 (long side along x) or 90 degrees
function rowsIn(out, name, x0, z0, x1, z1, yaw, gapX, gapZ) {
  const [w, d] = FURN[name], rot = Math.abs(Math.sin(yaw)) > 0.5, ex = rot ? d : w, ez = rot ? w : d;
  for (let z = z0 + ez / 2; z + ez / 2 <= z1 + 1e-6; z += ez + gapZ) for (let x = x0 + ex / 2; x + ex / 2 <= x1 + 1e-6; x += ex + gapX) out.push([name, x, z, yaw]);
}

// fluorescent strips under the ceiling of the big rooms (zones listed), every 3 m, as flat panels
function ceilingLights(g, bp, zones) {
  const { nx, nz } = bp; let y = bp.base ?? 0.15;
  for (const L of bp.levels) {
    if (L.mz) for (const z of zones) for (const [i0, j0, i1, j1] of rects(nx, nz, Uint8Array.from(L.mz, (v, c) => (v === z && L.floor[c] ? 1 : 0)))) {
      if (i1 - i0 < 3 || j1 - j0 < 3) continue; const yy = y + L.h - 0.24;
      for (let zz = j0 * CELL + 1.5; zz < j1 * CELL - 1; zz += 3) g.box('lamp_room', i0 * CELL + 1.2, yy - 0.01, zz - 0.15, i1 * CELL - 1.2, yy, zz + 0.15, { only: 'y' });
    }
    y += L.h;
  }
}
// ================================================================================================ supermarket / hypermarket
// One tall sales hall behind a glazed street front (entrance doors + fascia with a sign), stockroom strip at the back with loading
// doors, staff room and toilet in a corner; upper floors (if any) are other shops or offices around a stair core.
function genStore(s, hyper) {
  const { nx, nz, mask } = s; const R = RNG((s.seed ^ 0x51a7e) >>> 0); const cols = columns(nx, nz, mask);
  const levels = Math.max(1, Math.min(hyper ? 2 : 3, s.levels || 1)); const H0 = hyper ? 6.0 : 4.5;
  const style = hyper ? R.pick(['mkt_box_grey', 'mkt_box_grey', 'mkt_super_white']) : R.pick(SUPER_STYLES);
  const bp = blueprint(s, style, levels, 3.0); bp.levels[0].h = H0; bp.base = hyper ? 0.2 : 0.3; bp.roof = { type: 'flat', parapet: true }; bp.roofMask = mask;
  for (const L of bp.levels) L.floor.set(mask);
  const L0 = bp.levels[0], runs = frontRuns(nx, cols); if (!runs.length) return null;
  // zones of the ground floor: sales (front), stock (back strip), staff + wc (back corner)
  const D = (i) => cols.jf[i] - cols.jb[i] + 1;
  const kind = s.kind === 'HARDWARE' ? 'hard' : s.kind === 'RETAIL' || s.kind === 'MALL' ? 'ret' : 'groc';
  for (let i = 0; i < nx; i++) { if (cols.jf[i] < 0) continue; const d = D(i), db = d >= 8 ? Math.max(2, Math.min(hyper ? 7 : 5, Math.round(d * (hyper ? 0.22 : 0.27)))) : 0;
    for (let j = cols.jb[i]; j <= cols.jf[i]; j++) if (mask[i + j * nx]) L0.mz[i + j * nx] = cols.jf[i] - j < d - db ? (hyper ? 'hyper' : 'sales') : 'stock'; }
  // staff room + toilet: the left end of the stock strip
  const stockCols = []; for (let i = 0; i < nx; i++) if (cols.jb[i] >= 0 && L0.mz[i + cols.jb[i] * nx] === 'stock') stockCols.push(i);
  if (stockCols.length >= 8) { const e = R.chance(0.5) ? stockCols.slice(0, 3) : stockCols.slice(-3); for (const i of e) for (let j = cols.jb[i]; j <= cols.jf[i]; j++) if (L0.mz[i + j * nx] === 'stock') L0.mz[i + j * nx] = i === e[1] ? 'staff' : (i === e[0] ? 'wc' : 'staff'); }
  // a Sapi beside a Korzinka of its own: the front third nearer its map point (the same choice as its fascia below) becomes the
  // bakery-café room (zone 'sapi' -> retail_unit_sapi), 4 cells deep, walled off from the sales hall with a door, own street door
  let sapiCols = null;
  { const front0 = runs[0], txt = (s.brand || '') + ' ' + (s.name || ''), sf0 = (s.pois || []).find((p) => p[2] === 'safia'), kz0 = (s.pois || []).find((p) => p[2] === 'korzinka');
    const sideRun = sf0 && runs.filter((r) => r !== front0).sort((a, b) => (b.i1 - b.i0) - (a.i1 - a.i0))[0];
    if (kind === 'groc' && /korzinka|корзинка/i.test(txt) && sf0 && !sideRun && front0.i1 - front0.i0 + 1 >= 6) {
      const n = front0.i1 - front0.i0 + 1, k = Math.max(3, Math.floor(n / 3)), left = kz0 ? sf0[3] < kz0[3] : sf0[3] < (front0.i0 + front0.i1) / 2;
      sapiCols = []; for (let i = left ? front0.i0 : front0.i1 - k + 1, q = 0; q < k; q++, i++) if (cols.jf[i] === front0.j) sapiCols.push(i);
      for (const i of sapiCols) for (let j = cols.jf[i]; j > cols.jf[i] - 4 && j >= cols.jb[i]; j--) if (L0.mz[i + j * nx] === 'sales' || L0.mz[i + j * nx] === 'hyper') L0.mz[i + j * nx] = 'sapi';
      if (sapiCols.length < 3) sapiCols = null;
    } }
  // upper floors: one stair core at an end of the back, other shops / offices
  let cores = [];
  if (levels > 1) {
    const cs = []; for (let n = 0; n < nx - 1; n++) cs.push(n % 2 ? nx - 2 - (n >> 1) : (n >> 1));
    const c0 = placeCore(bp, mask, cs, 'back'); if (!c0) return null; cores.push(c0);
    for (let k = 1; k < levels; k++) { const L = bp.levels[k], uw = R.int(5, 7); for (let c = 0; c < nx * nz; c++) if (mask[c] && L.mz[c] !== 'core') L.mz[c] = 'u' + Math.floor((c % nx) / uw) + (Math.floor(c / nx) > nz / 2 ? 'f' : 'b'); }
  }
  // ground walls
  const front = runs[0], doorAt = front.i0 + Math.max(0, Math.floor((front.i1 - front.i0 + 1) / 2) - (R.chance(0.5) ? 1 : 0) - (front.i1 - front.i0 > 6 && R.chance(0.4) ? 2 : 0));
  const docks = hyper ? Math.max(2, Math.min(5, Math.floor(nx / 10))) : 1; let dockN = 0, staffDoor = false;
  const bruns = backRuns(nx, cols); const dockAt = new Set();
  for (const br of bruns) for (let i = br.i0 + 1; i + 1 <= br.i1 - 1 && dockN < docks; i += Math.max(3, Math.floor((br.i1 - br.i0) / (docks + 1)))) { if (L0.mz[i + br.j * nx] !== 'stock' || L0.mz[i + 1 + br.j * nx] !== 'stock') continue; dockAt.add(i + ',' + br.j); dockN++; }
  const skip = new Set();
  perimeter(L0, nx, nz, mask, (i, j, axis, face) => {
    const side = sideOf(cols, i, j, axis, face); if (skip.has(axis + ':' + i + ':' + j)) return null;
    if (side === 'front') { if (j === front.j && (i === doorAt || i === doorAt + 1)) return 'mkt_glass_door';
      if (sapiCols && j === front.j && i === sapiCols[Math.floor(sapiCols.length / 2)]) return 'mkt_glass_door';      // Sapi's own street door
      return j === front.j || R.chance(0.6) ? 'mkt_glass' : 'mkt_panel'; }
    if (side === 'back') { if (dockAt.has(i + ',' + j)) { skip.add('0:' + (i + 1) + ':' + j); return 'mkt_loading'; } const z = L0.mz[i + j * nx]; if (!staffDoor && (z === 'staff')) { staffDoor = true; return 'door'; } return 'mkt_panel'; }
    if (side === 'left' || side === 'right') { const c = side === 'left' ? i + j * nx : i - 1 + j * nx; const f = cols.jf[c % nx]; return f - j <= 1 && R.chance(0.7) ? 'mkt_glass' : 'mkt_panel'; }
    return 'mkt_panel';
  });
  zoneWalls(L0, nx, nz, { piece: (gr) => { const p = [gr.za, gr.zb].sort().join('|'); if (p === 'hyper|stock' || p === 'sales|stock') return { wall: 'wall', door: 'door', doors: hyper ? 3 : 2 }; return { wall: 'wall', door: 'door' }; }, doorOk: coreDoorOk(cores, nx) });
  // fascia + sign over the entrance run, canopy over the doors, signs on the other runs
  const col = hyper ? R.pick([FASCIA.red, FASCIA.blue, FASCIA.orange, FASCIA.dark]) : R.pick([FASCIA.red, FASCIA.red, FASCIA.green, FASCIA.orange, FASCIA.white]);
  const word = kind === 'hard' ? 'QURILISH MOLLARI' : kind === 'ret' ? R.pick(['KIYIM', 'TELEFON', 'XO\'JALIK MOLLARI']) : R.pick(['SUPERMARKET', 'SUPERMARKET', 'OZIQ-OVQAT', '24 SOAT']);
  for (const r of runs) fasciaRun(L0, r.i0, r.i1, r.j, col, r === front || r.i1 - r.i0 >= 7 ? word : null, true);
  if (kind !== 'hard' && kind !== 'ret' && /korzinka|корзинка/i.test((s.brand || '') + ' ' + (s.name || ''))) {      // a Korzinka of its own: Savatcha
    const [, ccol, cword] = MALL_CHAINS.korzinka;
    const fas = (r) => L0.att.filter((a) => a[4] === 'mkt_fascia' && a[1] === r.j && a[0] >= r.i0 && a[0] <= r.i1 && a[3] === 1).sort((a, b) => a[0] - b[0]);
    // a Safia in the same building: its sign over the third of the front nearer its map point (or another side), Savatcha on the rest
    const sf = (s.pois || []).find((p) => p[2] === 'safia'), kz = (s.pois || []).find((p) => p[2] === 'korzinka');
    // bp.chainFronts: which outside edges [i, j, axis, face] belong to which chain (public/src/w/apron.js puts a terrace / car park
    // in front of them)
    const cf = bp.chainFronts = [], mark = (chain, f) => { if (f.length) cf.push({ chain, edges: f.map((a) => [a[0], a[1], a[2], a[3]]) }); };
    const side = sf && runs.filter((r) => r !== front).sort((a, b) => (b.i1 - b.i0) - (a.i1 - a.i0))[0];
    for (const r of runs) {
      if (r === side) { const fs = fas(r); chainRun(fs, MALL_CHAINS.safia[1], MALL_CHAINS.safia[2], true, L0); mark('safia', fs); continue; }
      let f = fas(r);
      if (sf && !side && r === front && f.length >= 6) {
        const k = Math.max(3, Math.floor(f.length / 3)), left = kz ? sf[3] < kz[3] : sf[3] < (r.i0 + r.i1) / 2;
        const sl = left ? f.slice(0, k) : f.slice(-k); chainRun(sl, MALL_CHAINS.safia[1], MALL_CHAINS.safia[2], true, L0); mark('safia', sl); f = left ? f.slice(k) : f.slice(0, -k);
      }
      chainRun(f, ccol, cword, r === front || r.i1 - r.i0 >= 7); mark('korzinka', f);
    }
  }
  else if (kind !== 'hard' && kind !== 'ret' && /havas|хавас/i.test((s.brand || '') + ' ' + (s.name || ''))) {      // a Havas of its own: green fascias, its sign
    const fas = (r) => L0.att.filter((a) => a[4] === 'mkt_fascia' && a[1] === r.j && a[0] >= r.i0 && a[0] <= r.i1 && a[3] === 1).sort((a, b) => a[0] - b[0]);
    for (const r of runs) chainRun(fas(r), MALL_CHAINS.havas[1], MALL_CHAINS.havas[2], r === front || r.i1 - r.i0 >= 7);
  }
  for (const i of [doorAt, doorAt + 1]) L0.att.push([i, front.j, 0, 1, 'mkt_canopy', { d: hyper ? 3.0 : 2.2, y: H0 - 1.35, ends: true }]);
  // upper floors: windows on the front, panels elsewhere; partitions between units with doors; the stair core walled off
  for (let k = 1; k < levels; k++) {
    const L = bp.levels[k];
    perimeter(L, nx, nz, mask, (i, j, axis, face) => { const side = sideOf(cols, i, j, axis, face); return side === 'front' ? (R.chance(0.8) ? 'win_band' : 'mkt_panel') : R.chance(0.35) ? 'win' : 'mkt_panel'; });
    zoneWalls(L, nx, nz, { piece: () => ({ wall: 'wall', door: 'door' }), doorOk: coreDoorOk(cores, nx) });
    const kinds = {}; for (let c = 0; c < nx * nz; c++) { const z = L.mz[c]; if (z && z[0] === 'u') { kinds[z] = kinds[z] || R.pick(['office', 'clothes', 'shoes', 'phones', 'home']); } }
    L.mzOut = kinds;
  }
  // planned furniture of the sales hall
  planSales(bp, L0, nx, nz, hyper, R, doorAt, front, kind);
  bp.draw = (g, lod) => { if (!lod) ceilingLights(g, bp, ['sales', 'hyper', 'stock']); };
  for (let k = 0; k < levels; k++) connectLevel(bp, k, PIECES);
  for (let k = 1; k < levels; k++) { const L = bp.levels[k]; for (let c = 0; c < nx * nz; c++) if (L.mz[c] && L.mz[c][0] === 'u') L.mz[c] = L.mzOut[L.mz[c]]; }
  return bp;
}
function planSales(bp, L, nx, nz, hyper, R, doorAt, front, kind = 'groc') {
  const z = hyper ? 'hyper' : 'sales', r = bigRect(L, nx, nz, z); if (!r) return;
  const [i0, j0, i1, j1] = r; const x0 = i0 * CELL + 0.6, x1 = i1 * CELL - 0.6, zf = j1 * CELL, zb = j0 * CELL;
  if (x1 - x0 < 6 || zf - zb < 9) return;
  // checkouts: a row of lanes 3.2 m behind the glass, the gap at the doors left open (entry path); trolleys by the doors
  const zc = zf - 3.2, dx0 = doorAt * CELL - 1.2, dx1 = (doorAt + 2) * CELL + 1.2; const lanes = [];
  for (let x = x0 + 0.5; x + 0.5 < x1; x += hyper ? 2.4 : 2.1) { if (x > dx0 - 0.5 && x < dx1 + 0.5) continue; lanes.push(x); }
  const maxL = kind === 'ret' ? 3 : hyper ? 24 : 8; const pick = lanes.length > maxL ? lanes.filter((_, n) => n < maxL) : lanes;
  for (const x of pick) L.mf.push(['mkt_checkout', x, zc, 0]);
  if (front.j === j1) { L.mf.push(['mkt_trolleys', Math.max(x0 + 0.8, dx0 - 0.3), zf - 0.9, 0]); }
  // produce stands in the first aisle zone, aisles of gondolas (supermarket) or tall racks (hypermarket) behind
  const za = zc - 1.05 - 2.2, zback = zb + 0.6 + (hyper ? 0 : 0.9) + 2.0;
  if (!hyper && kind === 'groc') for (let x = x0 + 1.5; x + 1 < x1 && x < x0 + 9; x += 3.2) L.mf.push(['mkt_produce', x, za - 0.6, 0]);
  const aisleTop = hyper ? za : za - 1.2 - 1.6;
  if (aisleTop - zback > 3) {
    const name = kind === 'ret' && !hyper ? 'mkt_clothes' : hyper ? 'mkt_rack_goods' : 'gondola', gx = hyper ? 2.6 : 2.0;
    const items = []; rowsIn(items, name, x0 + 1.0, zback, x1 - 1.0, aisleTop, Math.PI / 2, gx, hyper ? 0 : 0);
    // cross aisle every ~10 m of row length
    const seg = hyper ? 4 : 5; let n = 0; let lastX = null;
    for (const it of items) { if (it[1] !== lastX) { n = 0; lastX = it[1]; } if (++n % (seg + 1) === 0) continue; L.mf.push(it); }
    if (!hyper && R.chance(0.6)) for (let x = x0 + 4; x + 2 < x1; x += 7) L.mf.push(['mkt_drinks', x, aisleTop + 0.9, 0]);
  }
  if (kind !== 'groc') return;
  // chillers along the back wall of the hall, freezers in the back cross aisle
  for (let x = x0 + 1.4; x + 1.3 < x1; x += 2.55) L.mf.push(['mkt_fridge_wall', x, zb + Z0 + 0.47, 0]);
  for (let x = x0 + 3; x + 1.1 < x1; x += hyper ? 7 : 9) L.mf.push(['mkt_freezer', x, zb + 0.95 + 1.6, 0]);
}

// ================================================================================================ shopping mall
// Ring of galleries round a central atrium (void through the upper floors, glass pyramid on the roof), a spine corridor from the
// street entrance through the building, shop units behind glass fronts, escalators on the galleries (walkable stair flights with
// escalator balustrades), fire stair cores at the ends, a food court and (4+ storeys) a cinema floor at the top, a parking basement
// under large malls, loading doors at the back.
function genMall(s, storey = 4.5) {
  const { nx, nz, mask } = s; const R = RNG((s.seed ^ 0x3a11) >>> 0); const cols = columns(nx, nz, mask);
  if (nx < 10 || nz < 10) return null;
  const levels = Math.max(1, Math.min(8, s.levels || 2)); const style = R.pick(MALL_STYLES), glassy = R.chance(0.55); const finCol = R.pick([grey(1.2), grey(1.2), FASCIA.red, grey(0.35)]);       // glazed front with white fins, or clad with billboards
  const bp = blueprint(s, style, levels, storey); bp.base = 0.3; bp.stairStyle = 2;
  for (const L of bp.levels) L.floor.set(mask);
  // atrium: centred rectangle fully inside the mask with a 2-cell gallery round it
  let aw = Math.max(3, Math.min(8, Math.round(nx * 0.22))), ad = Math.max(3, Math.min(7, Math.round(nz * 0.28)));
  let atr = null;
  for (let t = 0; t < 4 && !atr; t++) {
    const ia = Math.floor((nx - aw) / 2), ja = Math.floor((nz - ad) / 2); let ok = true;
    for (let j = ja - 3; j < ja + ad + 3 && ok; j++) for (let i = ia - 3; i < ia + aw + 3 && ok; i++) ok = !!inMask(nx, nz, mask, i, j);
    if (ok) atr = [ia, ja, ia + aw, ja + ad]; else { aw = Math.max(3, aw - 1); ad = Math.max(3, ad - 1); }
  }
  const [ia0, ja0, ia1, ja1] = atr || [0, 0, 0, 0];
  const isAtr = (i, j) => atr && i >= ia0 && i < ia1 && j >= ja0 && j < ja1;
  const nearAtr = (i, j, r) => atr && i >= ia0 - r && i < ia1 + r && j >= ja0 - r && j < ja1 + r;
  // spine: corridor rows through the atrium's middle along x, and an entrance corridor from the front to the atrium
  const jm = atr ? Math.floor((ja0 + ja1) / 2) - 1 : Math.floor(nz / 2) - 1, im = atr ? Math.floor((ia0 + ia1) / 2) - 1 : Math.floor(nx / 2) - 1;
  const runs = frontRuns(nx, cols); if (!runs.length) return null; const front = runs[0];
  const ent = Math.max(front.i0, Math.min(front.i1 - 1, im));               // entrance columns ent, ent+1
  const top = levels - 1, cinema = levels >= 4 && areaOf(mask) > 2500, fcLevel = levels >= 3 ? (cinema ? top - 1 : top) : -1;
  const svc = (i, j) => cols.jb[i] >= 0 && j - cols.jb[i] < 3 && nz >= 14;         // service strip at the back
  for (let k = 0; k < levels; k++) {
    const L = bp.levels[k], uw = R.int(4, 6);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!mask[c]) continue;
      let z = null;
      if (isAtr(i, j)) z = k === 0 ? 'hall' : 'void';
      else if (nearAtr(i, j, 2) || ((j === jm || j === jm + 1) && !svc(i, j)) || (k === 0 && (i === ent || i === ent + 1) && j >= jm)) z = 'hall';
      else if (k === fcLevel && nearAtr(i, j, 5)) z = 'fc';
      else if (svc(i, j)) z = 'stock';
      else { const side = j > jm ? 'f' : 'b'; z = 'u' + k + side + Math.floor(i / uw); }
      L.mz[c] = z; if (z === 'void') L.floor[c] = 0; }
  }
  // the ground-floor entrance hall in front of the atrium
  // escalators along the galleries (front gallery row for even k, back row for odd k): flight cells over solid gallery floor
  const esc = [];
  if (atr && levels > 1) {
    const len = stairCells(storey);
    for (let k = 0; k < levels - 1; k++) {
      const row = k % 2 ? ja0 - 1 : ja1, dir = k % 2 ? 2 : 0, a = dir === 0 ? ia0 - 1 : ia1;   // foot cell a-1 (dir 0) or a+1 (dir 2)
      const cells = []; for (let d = 0; d < len; d++) cells.push(dir === 0 ? a + d : a - d);
      const foot = dir === 0 ? a - 1 : a + 1, head = dir === 0 ? a + len : a - len;
      const L = bp.levels[k], U = bp.levels[k + 1]; let ok = inMask(nx, nz, L.floor, foot, row) && inMask(nx, nz, U.floor, head, row);
      for (const i of cells) ok = ok && inMask(nx, nz, L.floor, i, row) && inMask(nx, nz, U.floor, i, row);
      if (!ok) continue;
      L.stairs.push([cells[0], row, dir, len]); for (const i of cells) U.floor[i + row * nx] = 0;
      esc.push([k, cells[0], row, dir, len]);
    }
  }
  // fire stair cores at both ends, in the back half
  const cores = [];
  if (levels > 1) {
    for (const pref of [[1, 2, 3, 4, 5, 6], [nx - 3, nx - 4, nx - 5, nx - 6, nx - 7]]) { const c = placeCore(bp, mask, pref, 'back'); if (c) cores.push(c); }
    if (!cores.length && !esc.length) return null;
  }
  // a parking basement under large malls (stair continues the first core down)
  const big = areaOf(mask) > 5000 && cores.length && R.chance(0.65);
  // walls
  const L0 = bp.levels[0]; const bruns = backRuns(nx, cols); const dockAt = new Set(); let dn = 0;
  for (const br of bruns) for (let i = br.i0 + 2; i + 2 <= br.i1 && dn < Math.max(1, Math.floor(nx / 14)); i += 7) { dockAt.add(i + ',' + br.j); dn++; }
  for (let k = 0; k < levels; k++) {
    const L = bp.levels[k]; const skip = new Set(); let bb = 0;
    perimeter(L, nx, nz, mask, (i, j, axis, face) => {
      if (skip.has(axis + ':' + i + ':' + j)) return null; const side = sideOf(cols, i, j, axis, face);
      const entCol = side === 'front' && j === front.j && i >= ent - 1 && i <= ent + 2;
      if (k === 0) {
        if (entCol) return i === ent || i === ent + 1 ? 'mkt_glass_door' : 'mkt_curtain';
        if (side === 'front') { const z = L.mz[i + (j - 1) * nx]; return z && z[0] === 'u' ? 'mkt_glass' : 'mkt_curtain'; }
        if (side === 'back') { if (dockAt.has(i + ',' + j)) { skip.add('0:' + (i + 1) + ':' + j); return 'mkt_loading'; } return 'mkt_panel'; }
        if ((side === 'left' || side === 'right') && (j === jm || j === jm + 1)) return j === jm ? 'mkt_glass_door' : 'mkt_curtain';
        return 'mkt_panel';
      }
      if (entCol) return 'mkt_curtain';
      if (side === 'front' && (glassy || (i + k) % 9 < 2)) return 'mkt_curtain';
      return 'mkt_panel';
    });
    // billboards on blank front panels, alternating per level
    if (glassy && k > 0) for (const w of L.walls) if (w[2] === 0 && w[3] > 0 && w[4] === 'mkt_curtain' && w[0] % 2 === 0) L.att.push([w[0], w[1], 0, 1, 'mkt_fin', { col: finCol }]);
    // one or two large billboards on the blank front panels of the top floors; shop fascias with signs on the ground-floor fronts
    if (k > 0 && k >= levels - 2) { const fw = L.walls.filter((w) => w[2] === 0 && w[3] > 0 && (w[4] === 'mkt_panel' || (glassy && w[4] === 'mkt_curtain' && w[0] > 2))).sort((a, b) => a[0] - b[0]); let placed = 0, run = [];
      for (const w of fw) { if (run.length && (w[0] !== run[run.length - 1][0] + 1 || w[1] !== run[0][1])) run = []; run.push(w); if (run.length === 5 && placed < 2 && (k + placed + run[0][0]) % 2 === 0) { L.att.push([run[0][0], run[0][1], 0, 1, 'mkt_billboard', { a: 0.3, b: 5 * CELL - 0.3, y0: 0.5, y1: L.h - 0.6, seed: s.seed + run[0][0] * 7 + k }]); placed++; run = []; } } }
    if (k === 0) { let run = null; const flush = () => { if (run && run.i1 - run.i0 >= 2) fasciaRun(L, run.i0, run.i1, run.j, R.pick([FASCIA.dark, FASCIA.white, FASCIA.blue, FASCIA.dark]), R.pick(['KIYIM', 'POYABZAL', 'TELEFON', 'DORIXONA', 'KAFE', 'SUPERMARKET']), true); run = null; };
      for (const w of L.walls.filter((w) => w[2] === 0 && w[3] > 0 && w[4] === 'mkt_glass').sort((a, b) => a[1] - b[1] || a[0] - b[0])) { if (run && w[1] === run.j && w[0] === run.i1 + 1 && run.i1 - run.i0 < 6) run.i1++; else { flush(); run = { i0: w[0], i1: w[0], j: w[1] }; } } flush();
      for (let i = ent - 1; i <= ent + 2; i++) L.att.push([i, front.j, 0, 1, 'mkt_canopy', { d: 3.2, y: 3.0, ends: i === ent - 1 || i === ent + 2, rod: true, col: grey(0.6) }]);
      fasciaRun(L, ent - 1, ent + 2, front.j, FASCIA.dark, 'KIRISH', true); }
    // interior: units behind glass fronts with an opening onto the gallery; service strip with doors; cores walled off
    zoneWalls(L, nx, nz, { piece: (gr) => {
      const a = String(gr.za), b = String(gr.zb), hallSide = a === 'hall' || b === 'hall' || a === 'fc' || b === 'fc';
      if (a === 'void' || b === 'void') return { wall: null, door: null };
      if ((a[0] === 'u' || b[0] === 'u') && hallSide) return { wall: 'mkt_unit_glass', door: 'mkt_unit_door', doors: gr.edges.length >= 5 ? 2 : 1 };
      if ((a === 'hall' && b === 'fc') || (a === 'fc' && b === 'hall')) return { wall: null, door: null };
      return { wall: 'wall', door: 'door' };
    }, doorOk: coreDoorOk(cores, nx) });
    L.walls = L.walls.filter((w) => w[4]);
  }
  if (big) addParking(bp, R);
  // unit and floor programmes
  for (let k = 0; k < levels; k++) { const L = bp.levels[k]; const m = {}, sizes = {};
    for (let c = 0; c < nx * nz; c++) { const z = L.mz[c]; if (z && z[0] === 'u') sizes[z] = (sizes[z] || 0) + 1; }
    for (const z in sizes) m[z] = k === top && cinema ? (sizes[z] >= 24 ? 'cinema' : 'cinelobby') : k === fcLevel ? 'fcunit' : R.pick(UNIT_KINDS);
    L.mzOut = m; L.sizes = sizes; }
  mallTenants(bp, s, levels, fcLevel);
  // planned furniture: food court tables, cinema seat rows, gallery benches
  for (let k = 0; k < levels; k++) planMallLevel(bp, k, R);
  for (let k = 0; k < levels; k++) connectLevel(bp, k, PIECES);
  for (let k = 0; k < levels; k++) { const L = bp.levels[k]; for (let c = 0; c < nx * nz; c++) if (L.mz[c] && L.mz[c][0] === 'u') L.mz[c] = L.mzOut[L.mz[c]]; }
  // roof: flat over everything except the atrium (its upstand is the parapet round the hole), glass pyramid over the atrium
  const rm = Uint8Array.from(mask); if (atr && levels > 1) for (let j = ja0; j < ja1; j++) for (let i = ia0; i < ia1; i++) rm[i + j * nx] = 0;
  bp.roofMask = rm; bp.roof = { type: 'flat', parapet: true };
  const H = bp.levels.reduce((a, L) => a + L.h, 0), base = bp.base;
  const ys = []; { let y = base; for (const L of bp.levels) { ys.push(y); y += L.h; } }
  bp.draw = (g, lod) => {
    if (atr && levels > 1) skylight(g, Math.min(lod, 1), ia0 * CELL, ja0 * CELL, ia1 * CELL, ja1 * CELL, base + H + 0.62);
    if (lod >= 2) return;
    for (const [k, i, j, dir, len] of esc) { g.push(M.mul(M.translate(i * CELL + (dir === 0 ? 0 : CELL), ys[k], j * CELL + (dir === 0 ? 0 : CELL)), M.rotY(dir === 0 ? 0 : Math.PI))); escalator(g, lod, len * CELL, bp.levels[k].h); g.pop(); }
    if (big && bp.basement && !lod) parkingLines(g, bp);
    if (!lod) ceilingLights(g, bp, ['hall', 'fc']);
  };
  return bp;
}
function planMallLevel(bp, k, R) {
  const L = bp.levels[k], { nx, nz } = bp;
  // food court: tables on a 2.6 m grid over the fc cells (furnish drops any that block a path)
  const fc = bigRect(L, nx, nz, 'fc'); if (fc) { const [i0, j0, i1, j1] = fc; rowsIn(L.mf, 'mkt_fc_table', i0 * CELL + 0.5, j0 * CELL + 0.5, i1 * CELL - 0.5, j1 * CELL - 0.5, 0, 1.1, 1.1); }
  // cinema halls: rows of seats facing the front (+z) wall, the screen on it
  for (const z of Object.keys(L.mzOut || {})) if (L.mzOut[z] === 'cinema') {
    const r = bigRect(L, nx, nz, z); if (!r) continue; const [i0, j0, i1, j1] = r; if (i1 - i0 < 4 || j1 - j0 < 4) continue;
    const xm = (i0 + i1) / 2 * CELL; L.mf.push(['mkt_screen', xm, j1 * CELL - Z0 - 0.09, Math.PI]);
    for (let zz = j1 * CELL - 4.0; zz > j0 * CELL + 1.2; zz -= 1.25) for (let x = i0 * CELL + 1.4 + 2.1; x + 2.1 < i1 * CELL - 1.0; x += 5.2) L.mf.push(['mkt_seats', x, zz, Math.PI]);
  }
  // benches on the galleries next to the atrium rail
  if (k > 0 && R.chance(0.7)) { const h = bigRect(L, nx, nz, 'hall'); if (h) { const [i0, j0, i1, j1] = h; if (i1 - i0 >= 6) L.mf.push(['mkt_bench', (i0 + i1) / 2 * CELL, (j0 + 0.5) * CELL, 0]); } }
}
// chains mapped in the mall (s.pois: [tag, name, chain, i, j], owner 2026-12-02): Korzinka is the biggest unit on the ground floor,
// Safia and Uzum ground-floor units, KFC (and other fast food) a food-court unit (a ground-floor unit when the mall has no food
// court); the mall's street fascias show their signs
const MALL_CHAINS = { korzinka: ['savatcha', 0xe4002b, 'savatcha'], havas: ['havas', 0x2fa83a, 'Havas'], safia: ['sapi', 0x3b3632, 'Sapi'], uzum: ['mayiz', 0x2b2b2e, 'mayiz'],
  ...Object.fromEntries(Object.entries(FC_CHAINS).map(([c, [l, col, w]]) => [c, [l, col, w]])) };
function mallTenants(bp, s, levels, fcLevel) {
  const chains = [...new Set((s.pois || []).map((p) => p[2]).filter((c) => MALL_CHAINS[c]))].sort((a, b) => Object.keys(MALL_CHAINS).indexOf(a) - Object.keys(MALL_CHAINS).indexOf(b));
  if (!chains.length) return;
  const L0 = bp.levels[0], used = new Set(), bySize = (L) => Object.keys(L.mzOut || {}).filter((z) => !used.has(L === L0 ? z : '')).sort((a, b) => L.sizes[b] - L.sizes[a]);
  for (const c of chains) {
    if (FC_CHAINS[c] && fcLevel >= 0) { const F = bp.levels[fcLevel], z = Object.keys(F.mzOut || {}).find((z) => F.mzOut[z] === 'fcunit'); if (z) { F.mzOut[z] = 'fc' + FC_CHAINS[c][0]; continue; } }   // each fast-food chain its own food-court unit
    const free = bySize(L0); if (!free.length) break;
    const z = c === 'korzinka' || c === 'havas' ? free[0] : free[free.length - 1]; used.add(z); L0.mzOut[z] = MALL_CHAINS[c][0];
  }
  // street fascias: one run per chain gets its colour and sign (retail_fascia, the retail sign atlas)
  const runs = []; for (const a of L0.att.filter((a) => a[4] === 'mkt_fascia').sort((a, b) => a[1] - b[1] || a[3] - b[3] || a[0] - b[0])) {
    const r = runs[runs.length - 1]; if (r && r[0][1] === a[1] && r[0][3] === a[3] && r[r.length - 1][0] === a[0] - 1) r.push(a); else runs.push([a]); }
  const free = runs.filter((r) => r.length >= 2 && !r.some((a) => a[5] && a[5].sign === SI('KIRISH'))).sort((a, b) => b.length - a.length);
  chains.forEach((c, q) => { if (!free[q]) return; chainRun(free[q], MALL_CHAINS[c][1], MALL_CHAINS[c][2], true, L0);
    // a mall's Sapi / Savatcha street run (any side): apron.js puts a terrace / car park in front of it
    const f = free[q].filter((a) => a[3]);
    if (f.length && (c === 'safia' || c === 'korzinka')) (bp.chainFronts = bp.chainFronts || []).push({ chain: c, edges: f.map((a) => [a[0], a[1], a[2], a[3]]) }); });
}
// a run of mkt_fascia attachments (one per cell) turned into the chain's fascia (retail_fascia), its sign on the middle cell
function chainRun(r, col, word, sign, L0) {
  // Sapi (given its level): clear glass in black frames with a yellow frosted band under the fascia (after a street photo, owner 2026-12-03)
  if (L0 && word === 'Sapi') for (const a of r) for (const w of L0.walls) if (w[0] === a[0] && w[1] === a[1] && w[2] === a[2] && w[3] === a[3] && w[4] === 'mkt_glass') w[6] = { ...(w[6] || {}), lit: false, posters: false, warm: true, frame: grey(0.1), vinyl: hex(0xe9b43a) };
  const mid = Math.floor((r.length - 1) / 2), w = Math.min(r.length * CELL - 0.6, 4.8);
  r.forEach((a, n) => { a[4] = 'retail_fascia'; a[5] = { col, ends: (n === 0 ? 'l' : '') + (n === r.length - 1 ? 'r' : ''), fh: 1.0, ...(sign && n === mid ? { sign: word, a: CELL / 2 - w / 2, b: CELL / 2 + w / 2 } : {}) }; });
}
// parking basement: grid_base's podval stair search (continuing a core down), then the store rooms removed and columns planned
function addParking(bp, R) {
  if (!addBasement(bp, R, 'podval')) return; const B = bp.basement, { nx, nz } = bp; B.h = 3.0; B.basement = 'parking';
  B.walls = B.walls.filter((w) => w[3] !== 0); B.mz = new Array(nx * nz).fill(null); B.mf = [];
  for (let c = 0; c < nx * nz; c++) if (B.floor[c]) B.mz[c] = 'parking';
  for (let x = 8.1; x < nx * CELL - 2; x += 8.1) for (let z = 7.2; z < nz * CELL - 2; z += 7.2) B.mf.push(['mkt_column', x, z, 0]);
}
function parkingLines(g, bp) {
  const B = bp.basement, { nx, nz } = bp, y = (bp.base ?? 0.15) - B.h + 0.006;
  for (const [i0, j0, i1, j1] of rects(nx, nz, B.floor)) { if (i1 - i0 < 4 || j1 - j0 < 4) continue;
    for (let x = i0 * CELL + 1.0; x < i1 * CELL - 1; x += 2.7) for (const [za, zb] of [[j0 * CELL + 0.3, j0 * CELL + 5.3], [j1 * CELL - 5.3, j1 * CELL - 0.3]]) g.box('metal_paint', x, y, za, x + 0.1, y + 0.004, zb, { only: 'Y', color: grey(0.9) }); }
}

// ================================================================================================ bazaar
// Gate building along the street (two storeys: shops with roller shutters facing the street, a gate passage in the middle), behind
// it the trading hall: a covered hall (tall walls with clerestory windows, hipped green roof, steel trusses) or open sheds on posts,
// with rows of produce counters, stall cabins along the walls and butcher counters. Upper floor of the gate: storage and offices.
function genBazaar(s, variant) {
  const { nx, nz, mask } = s; const R = RNG((s.seed ^ 0xb0a2) >>> 0); const cols = columns(nx, nz, mask);
  if (nx < 8 || nz < 8) return null;
  variant = variant || R.pick(['hall', 'hall', 'sheds', 'modern']);
  const style = variant === 'modern' ? 'mkt_bazaar_white' : R.pick(['mkt_bazaar_ochre', 'mkt_bazaar_ochre', 'mkt_bazaar_brick']);
  const bp = blueprint(s, style, 2, 3.0); bp.levels[0].h = 4.5; bp.base = 0.15;
  const L0 = bp.levels[0], L1 = bp.levels[1]; L0.floor.set(mask);
  const dg = nz >= 12 ? 3 : 2, runs = frontRuns(nx, cols); if (!runs.length) return null; const front = runs[0];
  const gate = (i, j) => cols.jf[i] >= 0 && cols.jf[i] - j < dg && cols.jf[i] - cols.jb[i] + 1 > dg + 3;
  const gm = Math.max(front.i0 + 1, Math.min(front.i1 - 2, Math.floor((front.i0 + front.i1) / 2)));      // gate passage columns gm, gm+1
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!mask[c]) continue;
    if (gate(i, j)) { const pass = (i === gm || i === gm + 1) && cols.jf[i] === front.j - 1; L0.mz[c] = pass ? 'pass' : 'g' + Math.floor((i - front.i0 + 30) / 3); L1.floor[c] = 1; L1.mz[c] = 'office'; }
    else L0.mz[c] = 'bazaar'; }
  let gateCells = 0; for (const v of L1.floor) gateCells += v; if (gateCells < 6) return null;
  // walls, ground: shutters on the gate building front, the gate itself, hall walls with doors / tall windows (or open sheds)
  const sideDoor = new Set(); const skip = new Set();
  perimeter(L0, nx, nz, mask, (i, j, axis, face) => {
    if (skip.has(axis + ':' + i + ':' + j)) return null; const side = sideOf(cols, i, j, axis, face);
    const z = L0.mz[side === 'front' ? i + (j - 1) * nx : side === 'back' ? i + j * nx : (face > 0 ? i - 1 : i) + j * nx];
    if (side === 'front' && i === gm && j === front.j) { skip.add('0:' + (gm + 1) + ':' + j); return 'mkt_gate'; }
    if (z && z[0] === 'g') return side === 'front' ? 'mkt_shutter' : R.chance(0.3) ? 'win' : 'wall';
    if (z === 'pass') return 'wall';
    if (variant === 'sheds') return null;                                        // open sheds: no walls round the trading floor
    if ((side === 'left' || side === 'right' || side === 'back') && (axis ? j : i) % 9 === 4 && !sideDoor.has(side)) { sideDoor.add(side); return 'opening'; }
    return (axis ? j : i) % 3 === 1 ? 'win_tall' : variant === 'modern' ? 'mkt_panel' : 'wall';
  });
  // level 1: gate building rooms (walls on its own outline), clerestory band round the hall (hall cells have no floor: double height)
  const g1 = Uint8Array.from(L1.floor);
  perimeter(L1, nx, nz, g1, (i, j, axis, face) => { const side = sideOf(columns(nx, nz, g1), i, j, axis, face); return side === 'front' ? 'win' : R.chance(0.3) ? 'win' : 'wall'; });
  if (variant !== 'sheds') {                                                      // clerestory walls of the hall on level 1 (no floor there)
    const hall = new Uint8Array(nx * nz); for (let c = 0; c < nx * nz; c++) hall[c] = mask[c] && !g1[c] ? 1 : 0;
    const lv = { walls: [] }; perimeter(lv, nx, nz, hall, () => (variant === 'modern' ? 'win_band' : 'win_band'));
    for (const w of lv.walls) { const [i, j, axis, face] = w; const oi = axis ? (face > 0 ? i : i - 1) : i, oj = axis ? j : (face > 0 ? j : j - 1);
      if (!inMask(nx, nz, g1, oi, oj)) L1.walls.push(w); }
  }
  zoneWalls(L0, nx, nz, { piece: (gr) => { const a = String(gr.za), b = String(gr.zb);
    if ((a === 'pass' && b === 'bazaar') || (a === 'bazaar' && b === 'pass')) return { wall: 'opening', door: 'opening' };
    if (a === 'bazaar' || b === 'bazaar') return { wall: 'wall', door: 'door' };
    if (a === 'pass' || b === 'pass') return { wall: 'wall', door: null };
    return { wall: 'wall', door: null }; } });
  // stairs to the gate building's upper floor: a flight inside one end shop, running along x
  const len = stairCells(4.5); let st = null;
  for (const i0 of [front.i0 + 1, front.i1 - len - 1, front.i0 + 2]) { const j = front.j - 1; if (j < 0) continue; let ok = !!inMask(nx, nz, mask, i0 - 1, j) && L0.mz[i0 - 1 + j * nx] !== 'pass';
    for (let d = 0; d <= len; d++) ok = ok && !!inMask(nx, nz, g1, i0 + d, j) && L0.mz[i0 + d + j * nx] !== 'pass';
    if (ok) { st = [i0, j]; break; } }
  if (st) { L0.stairs.push([st[0], st[1], 0, len]); for (let d = 0; d < len; d++) L1.floor[st[0] + d + st[1] * nx] = 0; clearFlight(bp, 0, st[0], st[1], 0, len); }
  // gate building shops: retype by unit, the street shops are bazaar shops; rooms of level 1 storage / offices
  const map = {}; for (let c = 0; c < nx * nz; c++) { const z = L0.mz[c]; if (z && z[0] === 'g') map[z] = map[z] || R.pick(['bshop', 'bshop', 'minimart', 'clothes', 'pharm']); }
  // signs: BOZOR over the gate on a fascia across the gate building, other shops' fascias without words
  for (const r of runs) fasciaRun(L0, r.i0, r.i1, r.j, variant === 'modern' ? FASCIA.blue : FASCIA.green, r === front ? 'BOZOR' : null, true);
  // planned furniture of the trading floor: counter rows with aisles; butcher counters near the gate; tents in open sheds
  const hr = bigRect(L0, nx, nz, 'bazaar');
  if (hr) { const [i0, j0, i1, j1] = hr; const x0 = i0 * CELL + 2.4, x1 = i1 * CELL - 2.4, z0 = j0 * CELL + 2.6, z1 = j1 * CELL - 2.2;
    if (x1 - x0 > 4 && z1 - z0 > 3) { const items = []; rowsIn(items, 'mkt_counter', x0, z0, x1, z1, 0, 0.0, 2.6); let n = 0; for (const it of items) if (++n % 4) L0.mf.push(it); }
    if (variant === 'sheds' && R.chance(0.8)) for (let x = i0 * CELL + 1.5; x + 1.3 < i1 * CELL; x += 3.4) L0.mf.push(['mkt_tent', x, j0 * CELL + 1.4, 0]);
  }
  connectLevel(bp, 0, PIECES); connectLevel(bp, 1, PIECES);
  for (let c = 0; c < nx * nz; c++) { const z = L0.mz[c]; if (z && z[0] === 'g') L0.mz[c] = map[z]; }
  // roof: hipped green sheet over the hall (covered hall), gable sheets on trusses (sheds), flat with a light lantern (modern)
  bp.roofMask = mask;
  if (variant === 'hall') bp.roof = { type: 'hip', pitch: 0.22, overhang: 0.6, mat: 'roof_metal', tint: C(0x3f8a5a, 1.4) };
  else if (variant === 'sheds') bp.roof = { type: 'gable', pitch: 0.2, overhang: 0.8, mat: 'metal_corrugated', tint: R.pick([C(0x6f8fa8, 1.3), C(0x3f8a5a, 1.3), grey(0.9)]) };
  else bp.roof = { type: 'flat', parapet: true };
  const yTop = bp.base + 4.5 + 3.0, tc = A(0x2f6b4a);
  bp.draw = (g, lod) => {
    if (lod >= 2 || !hr) return; const [i0, j0, i1, j1] = hr;
    if (!lod) for (let x = i0 * CELL + 4.5; x < i1 * CELL - 1; x += 4.5) truss(g, lod, x, j0 * CELL, j1 * CELL, yTop - 0.22, Math.min(1.5, (j1 - j0) * CELL * 0.06), tc);
    if (variant === 'sheds') for (let x = i0 * CELL; x <= i1 * CELL + 0.01; x += 4.5) for (const z of [j0 * CELL + 0.15, j1 * CELL - 0.15]) g.box('metal_paint', x - 0.1, 0, z - 0.1, x + 0.1, yTop, z + 0.1, { skip: 'y', color: tc });
  };
  return bp;
}

// ================================================================================================ building-material / car-parts market
// Rows of lock-up units, each 2-4 cells wide with roller-shutter fronts; deep footprints get a covered alley along x with units on
// both sides facing it; signs on fascias. Goods: brick and cement pallets, pipe racks, parts shelving, tyres.
function genUnits(s, trade) {
  const { nx, nz, mask } = s; const R = RNG((s.seed ^ 0x7e11) >>> 0); const cols = columns(nx, nz, mask);
  if (nx < 4 || nz < 3) return null;
  trade = trade || (R.chance(0.55) ? 'buildmat' : 'carparts');
  const style = R.pick(['mkt_units_block', 'mkt_units_sheet', 'mkt_bazaar_brick']);
  const bp = blueprint(s, style, 1, 4.5); bp.base = 0.15; const L = bp.levels[0]; L.floor.set(mask);
  const alley = nz >= 10; const ja = Math.floor(nz / 2) - 1, uw = R.int(2, 4);                                 // alley rows ja, ja+1
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!mask[c]) continue;
    if (alley && (j === ja || j === ja + 1)) { L.mz[c] = 'hall'; continue; }
    const half = !alley ? (nz >= 6 && j < Math.floor(nz / 2) ? 'b' : 'f') : j > ja ? 'f' : 'b'; L.mz[c] = 'u' + half + Math.floor(i / uw); }
  const runs = frontRuns(nx, cols);
  perimeter(L, nx, nz, mask, (i, j, axis, face) => {
    const side = sideOf(cols, i, j, axis, face);
    if (side === 'front') return 'mkt_shutter';
    if (side === 'back') return !alley && nz >= 6 ? 'mkt_shutter' : 'wall';
    if (alley && (j === ja || j === ja + 1)) return j === ja ? 'mkt_shutter' : 'wall';
    return 'wall';
  });
  zoneWalls(L, nx, nz, { piece: (gr) => { const a = String(gr.za), b = String(gr.zb); if (a === 'hall' || b === 'hall') return { wall: 'mkt_shutter', door: 'mkt_shutter' }; return { wall: 'wall', door: null }; } });
  // alley shutter edges face the alley; zoneWalls writes face 0 which is fine for interior units
  connectLevel(bp, 0, PIECES);
  const m = {}; for (let c = 0; c < nx * nz; c++) { const z = L.mz[c]; if (z && z[0] === 'u') m[z] = m[z] || (R.chance(0.85) ? trade : R.pick(['buildmat', 'carparts', 'home'])); }
  for (let c = 0; c < nx * nz; c++) { const z = L.mz[c]; if (z && z[0] === 'u') L.mz[c] = m[z]; }
  const word = trade === 'buildmat' ? ['QURILISH MOLLARI', 'XO\'JALIK MOLLARI', 'OMBOR'] : ['AVTO QISMLAR', 'SHINA', 'AVTO QISMLAR'];
  for (const r of runs) fasciaRun(L, r.i0, r.i1, r.j, R.pick([FASCIA.dark, FASCIA.blue, FASCIA.orange, FASCIA.yellow]), R.pick(word), false);
  bp.roofMask = mask; bp.roof = alley && R.chance(0.5) ? { type: 'gable', pitch: 0.15, overhang: 0.5, mat: 'metal_corrugated', tint: grey(0.85) } : { type: 'flat', parapet: true };
  return bp;
}

// ================================================================================================ fuel station
// Shop at the back of the footprint (glass front toward the forecourt, counter, chillers, shelves), the forecourt in front under a
// canopy with pump islands; methane stations get blast walls between the lanes, green-white fascia and a cylinder yard at one side.
// A footprint too small for a forecourt is the shop alone. CANOPY footprints tagged as fuel get the canopy and pumps only.
function genFuel(s, mode) {
  const { nx, nz, mask } = s; const R = RNG((s.seed ^ 0xf0e1) >>> 0); const cols = columns(nx, nz, mask);
  const cng = mode === 'cng' || (mode !== 'fuel' && sub(s) == null && R.chance(0.3));
  const canopyOnly = s.struct === 'CANOPY';
  const bp = blueprint(s, 'mkt_fuel_white', 1, canopyOnly ? 4.5 : 4.5); bp.base = canopyOnly ? 0.05 : 0.2; const L = bp.levels[0]; L.floor.set(mask);
  const area = areaOf(mask), fore = canopyOnly || (area >= 150 && nx >= 6 && nz >= 7);
  // shop block: back rows, part of the width
  const ds = canopyOnly ? 0 : fore ? Math.max(3, Math.min(5, Math.round(nz * 0.35))) : nz;
  const ws = Math.max(4, Math.min(10, Math.round(nx * 0.5))), si0 = R.chance(0.5) ? 0 : nx - ws;
  const shop = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!mask[c]) continue;
    const isShop = !canopyOnly && (!fore || (j - cols.jb[i] < ds && i >= si0 && i < si0 + ws)); shop[c] = isShop ? 1 : 0; L.mz[c] = isShop ? 'fuelshop' : 'forecourt'; }
  let sc = 0; for (const v of shop) sc += v; if (!canopyOnly && sc < 4) return null;
  // cylinder yard: the side strip of the forecourt beside the shop on methane stations with room
  if (cng && fore && !canopyOnly && area >= 500) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (mask[c] && !shop[c] && j - cols.jb[i] < ds) L.mz[c] = 'yard'; }
  if (!canopyOnly) {
    const scol = columns(nx, nz, shop);
    perimeter(L, nx, nz, shop, (i, j, axis, face) => {
      const side = sideOf(scol, i, j, axis, face);
      if (side === 'front') return 'mkt_glass';
      return 'mkt_panel';
    });
    // the door: the middle of the shop's front run
    const fr = frontRuns(nx, scol)[0]; if (fr) { const dm = Math.floor((fr.i0 + fr.i1) / 2); for (const w of L.walls) if (w[2] === 0 && w[3] > 0 && w[1] === fr.j && w[0] === dm) w[4] = 'mkt_glass_door';
      fasciaRun(L, fr.i0, fr.i1, fr.j, cng ? FASCIA.green : R.pick([FASCIA.green, FASCIA.blue, FASCIA.red, FASCIA.orange]), R.pick(['KASSA', '24 SOAT', cng ? 'METAN' : 'BENZIN']), true); }
    // a back room (store + toilet) when the shop is deep enough
    const scs = []; for (let c = 0; c < nx * nz; c++) if (shop[c]) scs.push(c);
    if (ds >= 4 && ws >= 5) { for (const c of scs) { const i = c % nx, j = (c - i) / nx; if (j === cols.jb[i] && (i === si0 || i === si0 + ws - 1)) L.mz[c] = i === si0 ? 'wc' : 'stock'; } }
    zoneWalls(L, nx, nz, { piece: (gr) => { const a = String(gr.za), b = String(gr.zb); if (a === 'forecourt' || b === 'forecourt' || a === 'yard' || b === 'yard') return { wall: null, door: null };
      if ((a === 'forecourt' && b === 'yard') || (a === 'yard' && b === 'forecourt')) return { wall: null, door: null }; return { wall: 'wall', door: 'door' }; } });
    L.walls = L.walls.filter((w) => w[4]);
    connectLevel(bp, 0, PIECES);
  }
  // pump islands: lanes along x, islands every ~6.5 m across z, blast walls between lanes on methane stations
  const fm = new Uint8Array(nx * nz); for (let c = 0; c < nx * nz; c++) fm[c] = L.mz[c] === 'forecourt' ? 1 : 0;
  let fr = null, fa = 0; for (const r of rects(nx, nz, fm)) { const a = (r[2] - r[0]) * (r[3] - r[1]); if (a > fa) { fa = a; fr = r; } }
  const canopyCols = []; let can = null;
  if (fr && (fr[2] - fr[0]) >= 4 && (fr[3] - fr[1]) >= 3) {
    const [i0, j0, i1, j1] = fr, x0 = i0 * CELL, x1 = i1 * CELL, z0 = j0 * CELL, z1 = j1 * CELL;
    const nIsl = Math.max(1, Math.min(4, Math.floor((x1 - x0) / 8))), nRow = Math.max(1, Math.min(2, Math.floor((z1 - z0) / 8)));
    for (let a = 0; a < nIsl; a++) for (let b = 0; b < nRow; b++) {
      const x = x0 + (a + 0.5) * (x1 - x0) / nIsl, z = z0 + (b + 0.5) * (z1 - z0) / nRow;
      L.mf.push(['mkt_pump', x, z, 0]);
      if (cng && a < nIsl - 1) L.mf.push(['mkt_blastwall', x + (x1 - x0) / nIsl / 2, z, Math.PI / 2]);
      canopyCols.push([x, z - 0.9]);
    }
    can = [x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3];
  }
  const yr = bigRect(L, nx, nz, 'yard'); if (yr) { const [i0, j0, i1, j1] = yr; rowsIn(L.mf, 'mkt_cng_rack', i0 * CELL + 0.6, j0 * CELL + 0.6, i1 * CELL - 0.6, j1 * CELL - 0.6, 0, 1.0, 1.4); }
  bp.roofMask = canopyOnly ? new Uint8Array(nx * nz) : shop; bp.roof = canopyOnly ? { type: 'none' } : { type: 'flat', parapet: true };
  const col = cng ? FASCIA.green : R.pick([FASCIA.green, FASCIA.blue, FASCIA.red, FASCIA.orange]);
  const tz = nz * CELL - 0.8, tx = si0 === 0 ? nx * CELL - 1.2 : 1.2, word = cng ? 'METAN' : 'BENZIN';
  bp.draw = (g, lod) => {
    if (can) fuelCanopy(g, Math.min(lod, 1), can[0], can[1], can[2], can[3], bp.base + 5.0, col, canopyCols, cng);
    if (lod >= 2) return;
    if (!canopyOnly && fore) totem(g, lod, tx, tz, 0, word, col);
    if (!lod) for (const [i0, j0, i1, j1] of rects(nx, nz, fm)) g.box('asphalt', i0 * CELL, bp.base + 0.004, j0 * CELL, i1 * CELL, bp.base + 0.006, j1 * CELL, { only: 'Y', color: [0.95, 0.95, 0.95] });
  };
  return bp;
}

// ================================================================================================ generators and the city's use rules
const fit = (s, a, b) => { const A0 = areaOf(s.mask); return A0 >= a && A0 <= b; };
const deep = (s) => Math.min(s.nx, s.nz) * CELL;
// supermarket: the neighbourhood chain box (450-5,000 m2), 1-3 storeys
// 4-5 storey buildings mapped as a supermarket (a store building with offices above, like Muqimiy 1A): the store, at most 3 storeys
defGenerator('mkt_supermarket', { use: { struct: ['PUBLIC', 'INDUSTRIAL', 'BLOCK'], kinds: ['GROCERY', 'RETAIL', 'MALL'], levels: [1, 5], area: [450, 5000], weight: 30 }, gen(s) {
  const t = sub(s); if (t && t !== 'supermarket') return null; if (!t && s.kind !== 'GROCERY') return null;
  if (s.levels > 3) { if (t !== 'supermarket' && (s.tag || '') !== 'supermarket') return null; s = { ...s, levels: 3 }; }
  if (['bakery', 'pastry', 'confectionery'].includes((s.tag || '').toLowerCase()) || /safia|сафия/i.test((s.brand || '') + ' ' + (s.name || ''))) return null;   // a bakery-café (Sapi), not a supermarket
  if (s.struct === 'BLOCK' && deep(s) < 20) return null; if (s.nx < 8 || s.nz < 8) return null;
  return genStore(s, false); } });
// hypermarket / big box with a car park in front of the footprint: 5,000-40,000 m2, 1-2 storeys
defGenerator('mkt_hypermarket', { use: { struct: ['PUBLIC', 'INDUSTRIAL', 'BLOCK'], kinds: ['GROCERY', 'RETAIL', 'MALL', 'HARDWARE'], levels: [1, 2], area: [4000, 40000], weight: 30 }, gen(s) {
  const t = sub(s); if (t && !['supermarket', 'buildmat'].includes(t)) return null; if (s.struct === 'BLOCK' && deep(s) < 30) return null;
  if (!t && s.kind === 'GROCERY' && RNG((s.seed ^ 0x99) >>> 0).chance(0.45)) return null;            // untagged big grocery buildings: also bazaars
  return genStore(s, true); } });
// shopping mall / trade centre: MALL buildings (any structure) and tall, deep retail boxes
// a mall footprint where no 4.5 m stair core fits gets 3.0 m storeys (shorter flights), else one storey
const mallAny = (s) => genMall(s) || genMall(s, 3.0) || genMall({ ...s, levels: 1 });
defGenerator('mkt_mall', { use: { kinds: ['MALL'], levels: [1, 10], area: [1200, 90000], weight: 60 }, gen(s) { const t = sub(s); if (t && t !== 'mall' && t !== 'cinema') return null; return mallAny(s); } });
// small malls / department stores (under 1,200 m2): the store layout with shop words
defGenerator('mkt_mall_small', { use: { kinds: ['MALL'], levels: [1, 10], area: [100, 1200], weight: 60 }, gen(s) { if (s.nx < 6 || s.nz < 6) return null; return genStore({ ...s, levels: Math.min(3, s.levels || 1) }, false) || genStore({ ...s, levels: 1 }, false); } });
defGenerator('mkt_tradecentre', { use: { struct: ['PUBLIC', 'BLOCK', 'INDUSTRIAL'], kinds: ['GROCERY', 'RETAIL'], levels: [3, 8], area: [3000, 60000], depth: [28, 400], weight: 20 }, gen(s) { const t = sub(s); if (t && t !== 'mall') return null; return mallAny(s); } });
// bazaars: marketplaces (tagged) and big low grocery buildings
defGenerator('mkt_bazaar', { use: { struct: ['PUBLIC', 'INDUSTRIAL', 'BLOCK'], kinds: ['GROCERY', 'RETAIL'], levels: [1, 3], area: [1200, 200000], weight: 30 }, gen(s) {
  const t = sub(s); if (t && t !== 'market') return null; if (!t && (s.kind !== 'GROCERY' || areaOf(s.mask) < 2500)) return null; if (s.struct === 'BLOCK' && deep(s) < 24) return null;
  return genBazaar(s); } });
defGenerator('mkt_bazaar_tagged', { use: { struct: ['PUBLIC', 'INDUSTRIAL', 'BLOCK', 'HOUSE', 'SMALL'], levels: [1, 3], area: [300, 200000], weight: 80 }, gen(s) { if (sub(s) !== 'market') return null; return areaOf(s.mask) >= 900 ? genBazaar(s) : genUnits(s, 'buildmat'); } });
// market sheds on canopies tagged as marketplace; plain open sheds for large untagged canopies
defGenerator('mkt_shed', { use: { struct: ['CANOPY'], levels: [1, 3], area: [250, 50000], weight: 5 }, gen(s) {
  const t = sub(s); if (t && t !== 'market') return null; if (s.nx < 6 || s.nz < 6) return null; return genShed(s, t === 'market'); } });
// building-material / car-parts markets
// (small HARDWARE buildings are mostly car services: the retail family's; large ones are markets)
defGenerator('mkt_units', { use: { struct: ['PUBLIC', 'INDUSTRIAL', 'SMALL'], kinds: ['HARDWARE'], levels: [1, 2], area: [250, 1500], weight: 3 }, gen(s) {
  const t = sub(s); if (t && t !== 'buildmat' && t !== 'carparts') return null; return genUnits(s, t || null); } });
defGenerator('mkt_units_big', { use: { struct: ['PUBLIC', 'INDUSTRIAL', 'SMALL'], kinds: ['HARDWARE'], levels: [1, 2], area: [1500, 20000], weight: 20 }, gen(s) {
  const t = sub(s); if (t && t !== 'buildmat' && t !== 'carparts') return null; return genUnits(s, t || null); } });
defGenerator('mkt_units_tagged', { use: { levels: [1, 3], area: [150, 40000], weight: 80 }, gen(s) { const t = sub(s); if (t !== 'buildmat' && t !== 'carparts') return null; if (s.struct === 'BLOCK' && s.levels > 2) return null; return genUnits(s, t); } });
// fuel stations (shop + forecourt) and fuel canopies
defGenerator('mkt_fuel', { use: { struct: ['PUBLIC', 'HOUSE', 'SMALL', 'INDUSTRIAL', 'BLOCK'], kinds: ['FUEL'], levels: [1, 2], area: [15, 4000], weight: 40 }, gen(s) { const t = sub(s); return genFuel(s, t === 'cng' ? 'cng' : t === 'fuel' ? 'fuel' : null); } });
defGenerator('mkt_fuel_canopy', { use: { struct: ['CANOPY'], levels: [1, 3], area: [40, 6000], weight: 80 }, gen(s) { const t = sub(s); if (t !== 'fuel' && t !== 'cng') return null; return genFuel(s, t); } });

// open market shed: trusses on posts, a gable sheet roof, counters (tagged market) or an empty floor
function genShed(s, stalls) {
  const { nx, nz, mask } = s; const R = RNG((s.seed ^ 0x5ed) >>> 0);
  const bp = blueprint(s, 'mkt_units_sheet', 1, 4.5); bp.base = 0.05; const L = bp.levels[0]; L.floor.set(mask);
  for (let c = 0; c < nx * nz; c++) if (mask[c]) L.mz[c] = stalls ? 'bazaar' : 'pass';
  bp.roofMask = mask; bp.roof = { type: 'gable', pitch: 0.18, overhang: 0.6, mat: 'metal_corrugated', tint: R.pick([C(0x6f8fa8, 1.3), C(0x3f8a5a, 1.3), grey(0.9)]) };
  const tc = R.pick([A(0x2f6b4a), grey(0.5), A(0x1f4f8f)]);
  if (stalls) { const r = bigRect(L, nx, nz, 'bazaar'); if (r) { const [i0, j0, i1, j1] = r; const items = []; rowsIn(items, 'mkt_counter', i0 * CELL + 1.6, j0 * CELL + 1.6, i1 * CELL - 1.6, j1 * CELL - 1.6, 0, 0, 2.6); let n = 0; for (const it of items) if (++n % 4) L.mf.push(it); } }
  bp.draw = (g, lod) => {
    if (lod >= 2) return;
    for (const [i0, j0, i1, j1] of rects(nx, nz, mask)) { if (i1 - i0 < 2 || j1 - j0 < 2) continue;
      for (let x = i0 * CELL; x <= i1 * CELL + 0.01; x += 4.5) for (const z of [j0 * CELL + 0.15, j1 * CELL - 0.15]) g.box('metal_paint', Math.min(x, i1 * CELL - 0.1) - 0.1, 0, z - 0.1, Math.min(x, i1 * CELL - 0.1) + 0.1, bp.base + 4.5, z + 0.1, { skip: 'y', color: tc });
      if (!lod) for (let x = i0 * CELL + 4.5; x < i1 * CELL - 1; x += 4.5) truss(g, lod, x, j0 * CELL, j1 * CELL, bp.base + 4.5 - 0.22, Math.min(1.2, (j1 - j0) * CELL * 0.06), tc); }
  };
  return bp;
}
