// Shops and places to eat on the construction grid: fast food (fried chicken / burgers, lavash / doner), pizza, bakery-cafes,
// cafes and restaurants, wedding halls, small groceries and kiosks, pharmacies, phone / electronics shops and bank branches.
// Research: design/research/retail/NOTES.md. Chains appear in their colours and style under their real name or a name that
// plays on it, as agreed with the owner (docs/DESIGN.md "Chains"; kitcanvas.js RETAIL_SIGNS); our own lettering, no logo files.
//
//   PIECES      retail_glass / retail_door (glazed shop front, door with a glass leaf), retail_service (steel back door),
//               retail_panel (composite cladding), retail_kiosk_win; interior: retail_ctr (counter line, several looks),
//               retail_ctr_gap (lift flap), retail_menuwall (partition with lit menu boards), retail_pass (kitchen hatch);
//               attachments: retail_fascia, retail_canopy, retail_steps, retail_cross (pharmacy cross), retail_atm_wall
//   FURNITURE   furn_retail_* (kitchen equipment, display cases, tables, booths, ATMs ...), loot through FURN_LOOT
//   GENERATORS  retail_fastfood, retail_lavash, retail_pizza, retail_bakery, retail_cafe, retail_toyxona, retail_grocery,
//               retail_kiosk, retail_pharmacy, retail_store (phones / electronics / other shops), retail_pickup (parcel pickup
//               points: worker's desk, try-on booth, a store of parcel shelves), retail_bank
//
// Plan of every place (shopPlan): the footprint is cut into zones by depth from the street (+z): customers in front, then a
// counter line (wall pieces you can see over), the serving strip behind it, then kitchen / bakery / back office, store room,
// toilets and a staff room. Zones become rooms (partitions with doors, checked for reachability) and each room gets a
// furniture programme through bp.roomHint, so the furnisher (furnish.js) fills it with walk tests.
import { M, RNG, hex } from './geo.js';
import { def } from './index.js';
import { defMaterial } from './materials.js';
import { CELL, WT, defPiece, defStyle, defGenerator, newBlueprint, wallSlab, glaze, stairCells, PIECES, rects, levelRooms, allLevels, GEN_HOOKS } from './grid.js';
import { partition } from './grid_base.js';
import { FURN, FURN_LOOT } from './furniture.js';
import { defProgram, FURNISH_HOOKS } from './furnish.js';
import { RETAIL_SIGNS, retailSignUV, retailMenuUV, retailBadgeUV } from '../w/kitcanvas.js';
import { grade } from './palette.js';
import { acUnit } from './bld.js';

defMaterial('retail_panel', { tile: 1, color: [1, 1, 1], rough: 0.4, metal: 0.12 });     // aluminium composite cladding (tinted per building)
defMaterial('retail_gloss', { tile: 1, color: [1, 1, 1], rough: 0.1, metal: 0 });        // goods, cakes, screens
defMaterial('retail_brand', { canvas: 'retail_brands', tile: 1, color: [1, 1, 1], rough: 0.5, metal: 0, emissive: 'windows', emissiveCanvas: 'retail_brands_glow' });   // name signs: only chain signs glow
defMaterial('retail_brand_on', { canvas: 'retail_brands', tile: 1, color: [1, 1, 1], rough: 0.5, metal: 0, emissive: 'windows', emissiveCanvas: 'retail_brands_glow_all' });   // the same signs of a shop whose light is on: all glow
defMaterial('retail_paint', { tile: 1, color: [1, 1, 1], rough: 0.85, metal: 0 });                     // smooth painted plaster inside shops (tinted per style)
defMaterial('retail_menu', { canvas: 'retail_menu', tile: 1, color: [1, 1, 1], rough: 0.25, metal: 0, emissive: 'fixtures', emissiveCanvas: 'retail_menu' });     // lit menu boards (glow while powered)

const PI = Math.PI, Z0 = WT / 2;
const grey = (v) => [v, v, v];
const T = (h, k = 1.5, a = 0.3) => hex(grade(h, a)).map((v) => v * k);       // wall tints, multiplied on light textures
const C = (h) => hex(h);                                                        // accent colours (brand fascias): not graded
const SIX = Object.fromEntries(RETAIL_SIGNS.map((s, i) => [s[0], i]));
const ALU = C(0x3a3d42), ALU_L = C(0xb8bcc0), STEEL = [0.62, 0.63, 0.64];
function brand(g, word, x0, x1, yc, z, o = {}) {          // name sign quad (4 : 1), centred at yc, facing +z
  const i = SIX[word]; if (i === undefined) return; const [u0, v0, u1, v1] = retailSignUV(i), h = (x1 - x0) / 4;
  g.quad('retail_brand', [x0, yc - h / 2, z], [x1, yc - h / 2, z], [x1, yc + h / 2, z], [x0, yc + h / 2, z], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], double: o.double });
}
function menu(g, i, x0, y0, x1, y1, z) { const [u0, v0, u1, v1] = retailMenuUV(i); g.quad('retail_menu', [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }); }

// ------------------------------------------------------------------------------------------------ looks (invented brands)
// sign: atlas word; fascia / accent / counter front colours (sRGB hex); menu: menu board cell; chairs / booth: furniture colour keys
const LOOK = {
  chicken: { sign: 'CRISPY BIRD', fascia: 0xc8102e, accent: 0xc8102e, ctr: 0xc8102e, top: 0xf2f2f2, menu: 0, chairs: 'white', booth: 'red', style: 'retail_white', floor: 0x5a5a5a },
  burger: { sign: 'GRILL BOX', fascia: 0x2b2b2b, accent: 0xf5b800, ctr: 0x2b2b2b, top: 0xe8e8e8, menu: 1, chairs: 'yellow', booth: 'black', style: 'retail_dark', floor: 0x4a4a4a },
  burger2: { sign: 'MEGA BITE', fascia: 0x5b3a8f, accent: 0xf5b800, ctr: 0x5b3a8f, top: 0x2b2b2b, menu: 1, chairs: 'purple', booth: 'black', style: 'retail_dark', floor: 0x3a3a3a },
  lavash: { sign: 'LAVASH BOR', fascia: 0x0f7a45, accent: 0x0f9d58, ctr: 0x0f9d58, top: 0xf2f2f2, menu: 2, chairs: 'wood', booth: 'green', style: 'retail_white', floor: 0x8a8580 },
  doner: { sign: 'DONERCHI', fascia: 0xb3261e, accent: 0x1a1a1a, ctr: 0xb3261e, top: 0x1a1a1a, menu: 2, chairs: 'black', booth: 'red', style: 'retail_dark', floor: 0x55504a },
  pizza: { sign: 'PIZZA ROSSO', fascia: 0xb3261e, accent: 0xf2f2ee, ctr: 0x2b2b2b, top: 0x8c7a68, menu: 3, chairs: 'white', booth: 'black', style: 'retail_cream', floor: 0xbdb8b0 },
  pizza2: { sign: 'PIZZA SOL', fascia: 0x1a1a1a, accent: 0xf5c400, ctr: 0x1a1a1a, top: 0x8c7a68, menu: 3, chairs: 'white', booth: 'black', style: 'retail_dark', floor: 0xbdb8b0 },
  bakery: { sign: 'Nafis', fascia: 0x3a3f45, accent: 0xd58a2f, ctr: 0xb58a5a, top: 0xf0ece4, menu: 4, chairs: 'white', booth: 'camel', style: 'retail_cream', floor: 0xd9d4cb },
  bakery2: { sign: 'Shirin', fascia: 0xf0e6d2, accent: 0x7a4a2a, ctr: 0xb27a4a, top: 0xf0ece4, menu: 4, chairs: 'wood', booth: 'camel', style: 'retail_white', floor: 0xc9b8a0 },
  cafe: { sign: 'Cafe Luma', fascia: 0x1f2f4a, accent: 0xe9c5b8, ctr: 0x1f2f4a, top: 0xe4dfd6, menu: 5, chairs: 'cream', booth: 'navy', style: 'retail_cream', floor: 0xe4dfd6 },
  resto: { sign: 'RESTORAN', fascia: 0x2e2622, accent: 0xe0c070, ctr: 0x5a3a28, top: 0x2b2b2b, menu: 5, chairs: 'wood', booth: 'teal', style: 'retail_cream', floor: 0xedede8 },
  toy: { sign: 'ZARIN SAROYI', fascia: 0x2b2420, accent: 0xe0c070, ctr: 0x5a3a28, top: 0xf0ece4, menu: 5, chairs: 'white', booth: 'teal', style: 'retail_toy', floor: 0xe8e2d8 },
  toy2: { sign: 'TO\'YXONA', fascia: 0x7a5a1e, accent: 0xe0c070, ctr: 0x5a3a28, top: 0xf0ece4, menu: 5, chairs: 'white', booth: 'teal', style: 'retail_toy', floor: 0xe8e2d8 },
  pharm: { sign: 'SOG\'LOM DORIXONA', fascia: 0x0b8a8f, accent: 0x0b8a8f, ctr: 0xf2f2f2, top: 0xf2f2f2, menu: 6, chairs: 'white', booth: 'teal', style: 'retail_white', floor: 0xc8cbce },
  pharm2: { sign: 'DORIXONA 24', fascia: 0xf2f2ee, accent: 0x1d7a54, ctr: 0xf2f2f2, top: 0xf2f2f2, menu: 6, chairs: 'white', booth: 'teal', style: 'retail_brick', floor: 0xc8cbce },
  phone: { sign: 'MOBIL OLAM', fascia: 0x1a1a1a, accent: 0x58c1e8, ctr: 0x1a1a1a, top: 0xf2f2f2, menu: 7, chairs: 'black', booth: 'black', style: 'retail_dark', floor: 0xe9e9e9 },
  phone2: { sign: 'TELEFONLAR', fascia: 0x1a1a1a, accent: 0xffffff, ctr: 0xf2f2f2, top: 0xf2f2f2, menu: 7, chairs: 'black', booth: 'black', style: 'retail_white', floor: 0xd9d9d9 },
  elec: { sign: 'TEXNO UY', fascia: 0xffc20e, accent: 0x1a1a1a, ctr: 0x1a1a1a, top: 0xffc20e, menu: 7, chairs: 'black', booth: 'black', style: 'retail_white', floor: 0xe9e9e9 },
  bank: { sign: 'BARQAROR BANK', fascia: 0x1e5a3c, accent: 0x1e8a4a, ctr: 0xd9b98c, top: 0xf2f2f2, menu: 7, chairs: 'green', booth: 'green', style: 'retail_stone', floor: 0xe6e0d2 },
  bank2: { sign: 'SAMO BANK', fascia: 0x1b4f9b, accent: 0x1b4f9b, ctr: 0xf2f2f2, top: 0xf2f2f2, menu: 7, chairs: 'navy', booth: 'navy', style: 'retail_glassbox', floor: 0xf0f0f0 },
  // chains (docs/DESIGN.md "Chains"; colours from the chains' own sites and shopfronts)
  sapi: { sign: 'Sapi', fascia: 0x3b3632, accent: 0xe9b43a, ctr: 0x1a1a1a, top: 0xf9f8f6, menu: 4, chairs: 'cream', booth: 'camel', style: 'retail_cream', floor: 0xe6e0d4 },
  savatcha: { sign: 'savatcha', fascia: 0xe4002b, accent: 0xf6e81f, ctr: 0xdcdcdf, top: 0x302e33, menu: 0, chairs: 'white', booth: 'red', style: 'retail_white', floor: 0xdcdcdf },
  kefsi: { sign: 'KEFSI', fascia: 0xc8102e, accent: 0xc8102e, ctr: 0xc8102e, top: 0xf2f2f2, menu: 0, chairs: 'white', booth: 'red', style: 'retail_white', floor: 0x5a5a5a },
  mayiz: { sign: 'mayiz', fascia: 0x2b2b2e, accent: 0x7b2ff2, ctr: 0x6e6e70, top: 0xc8a878, menu: 7, chairs: 'black', booth: 'black', style: 'retail_white', floor: 0xdedede },
  barakalla: { sign: 'Barakalla pitsa', fascia: 0xd7141a, accent: 0xd7141a, ctr: 0xd7141a, top: 0xf2f2f2, menu: 3, chairs: 'white', booth: 'red', style: 'retail_white', floor: 0xd9d4cb },     // Bellissimo: red band, white letters, red frames
  yevos: { sign: 'Yevos', fascia: 0x00843d, accent: 0x00843d, ctr: 0x00843d, top: 0xf2f2f2, menu: 2, chairs: 'wood', booth: 'green', style: 'retail_white', floor: 0x8a8580 },                // Evos: green and white, glass pavilions
  qoratepa: { sign: 'Qoratepa Lavash', fascia: 0xe30613, accent: 0x3a3a3c, ctr: 0xe30613, top: 0x2b2b2b, menu: 2, chairs: 'black', booth: 'red', style: 'retail_dark', floor: 0x6a6560 }, // Oqtepa: red and dark grey
  feedtepa: { sign: 'FeedTepa', fascia: 0x141414, accent: 0xe30613, ctr: 0x141414, top: 0x8c6a48, menu: 1, chairs: 'wood', booth: 'red', style: 'retail_dark', floor: 0x5a4a3c },        // Feed Up: black, yellow and red, wood inside
  maksyol: { sign: 'Maks Yo\'l', fascia: 0x4a2a8a, accent: 0xffd400, ctr: 0x4a2a8a, top: 0xf2f2f2, menu: 1, chairs: 'yellow', booth: 'black', style: 'retail_dark', floor: 0x3a3a3a },    // Max Way: violet and yellow
  havas: { sign: 'Havas', fascia: 0x2fa83a, accent: 0xffe600, ctr: 0xb8b2a6, top: 0x9a9690, menu: 0, chairs: 'white', booth: 'green', style: 'retail_white', floor: 0xc9c6bd },            // Havas: bright green and yellow
  loothere: { sign: 'Loot here', fascia: 0xd71920, accent: 0xffd200, ctr: 0xd71920, top: 0xffd200, menu: 0, chairs: 'yellow', booth: 'red', style: 'retail_white', floor: 0x8a8580 },   // Look: yellow letters on a red band
  pickup: { sign: 'BUYURTMA', fascia: 0x2b2b2b, accent: 0xffffff, ctr: 0xf2f2f2, top: 0xf2f2f2, menu: 7, chairs: 'black', booth: 'black', style: 'retail_white', floor: 0xd9d9d9 },   // parcel pickup point
  groc: { sign: 'MINI MARKET', fascia: 0xf4f1e6, accent: 0xc8102e, ctr: 0xb8b2a6, top: 0x9a9690, menu: 0, chairs: 'white', booth: 'red', style: 'retail_brick', floor: 0xb9b2a6 },
  groc2: { sign: 'DO\'KON', fascia: 0x1f4f8f, accent: 0xf4d24a, ctr: 0xb8b2a6, top: 0x9a9690, menu: 0, chairs: 'white', booth: 'red', style: 'retail_plaster', floor: 0xa8644e },
  groc3: { sign: 'OZIQ-OVQAT', fascia: 0x2f6b2f, accent: 0xfff3c4, ctr: 0xb8b2a6, top: 0x9a9690, menu: 0, chairs: 'white', booth: 'red', style: 'retail_white', floor: 0xb9b2a6 },
  groc4: { sign: '24 SOAT', fascia: 0x1a1a1a, accent: 0x39d353, ctr: 0x3a3d42, top: 0x9a9690, menu: 0, chairs: 'white', booth: 'red', style: 'retail_dark', floor: 0x9a9690 },
};

// ------------------------------------------------------------------------------------------------ styles
const PLINTH_GRANITE = T(0x6a5a52, 1.3, 0.2), IW = C(0xe9e6df);
defStyle('retail_white', { ext: 'retail_panel', extTint: grey(0.9), int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: grey(0.45), plinthH: 0.3, trim: 'metal_paint', trimTint: grey(0.6), floor: 'marble', floorTint: grey(0.78), glassLit: 0.15, grilles: 0, window: { w: 1.2, h: 1.6, sill: 0.8 } });
defStyle('retail_dark', { ext: 'retail_panel', extTint: C(0x3a3d42).map((v) => v * 1.3), int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: grey(0.3), plinthH: 0.3, trim: 'metal_paint', trimTint: grey(0.3), floor: 'marble', floorTint: grey(0.45), glassLit: 0.15, grilles: 0, window: { w: 1.2, h: 1.6, sill: 0.8 } });
defStyle('retail_cream', { ext: 'plaster', extTint: T(0xe8dcc6), int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: PLINTH_GRANITE, plinthH: 0.4, trim: 'concrete', floor: 'wood', floorTint: T(0xd8c4a8, 1.0), glassLit: 0.15, grilles: 0.1 });
defStyle('retail_plaster', { ext: 'plaster', extTint: T(0xdbc7a6), int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'plaster_worn', plinthTint: C(0x6b3a30), plinthH: 0.5, trim: 'concrete', floor: 'tiles_floor', floorTint: T(0xa8644e, 2.0), grilles: 0.6 });
defStyle('retail_brick', { ext: 'brick_yellow', extTint: [1, 1, 1], int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: PLINTH_GRANITE, plinthH: 0.45, trim: 'concrete', floor: 'tiles_floor', floorTint: grey(0.9), grilles: 0.5 });
defStyle('retail_stone', { ext: 'concrete_panel', extTint: T(0xe6dfcf, 1.05), int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: grey(0.5), plinthH: 0.6, trim: 'marble', trimTint: grey(0.85), floor: 'marble', floorTint: grey(0.95), glassLit: 0.12, grilles: 0, window: { w: 1.25, h: 2.0, sill: 0.6 } });
defStyle('retail_glassbox', { ext: 'retail_panel', extTint: C(0xdfe3e6), int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: grey(0.35), plinthH: 0.3, trim: 'metal_paint', trimTint: grey(0.5), floor: 'marble', floorTint: grey(1.0), glassLit: 0.15, grilles: 0, window: { w: 1.3, h: 2.2, sill: 0.4 } });
defStyle('retail_toy', { ext: 'plaster_white', extTint: T(0xf2eee4, 1.02), int: 'retail_paint', intTint: C(0xefe4cf), ceil: 'retail_paint', plinth: 'marble', plinthTint: grey(0.75), plinthH: 0.6, trim: 'marble', trimTint: grey(0.9), floor: 'marble', floorTint: grey(1.0), frames: [C(0x4a3020)], glassLit: 0.2, grilles: 0, window: { w: 1.1, h: 3.4, sill: 0.6 } });

// ------------------------------------------------------------------------------------------------ wall pieces
const glassTop = (c) => (c.h >= 4 ? Math.min(c.h - 1.15, 3.4) : c.h - 0.4);
// head wall above a full-width opening (front face, back face, soffit), so neighbouring cells join without reveal fins
function headWall(g, lod, c, ht) {
  const S = c.style, ext = c.outside ? S.ext : S.int, et = c.outside ? S.extTint : S.intTint;
  g.box(ext, 0, ht, Z0 - 0.01, CELL, c.h, Z0, { only: 'Z', color: et, uvo: [c.u0 || 0, c.v0 || 0] });
  if (!lod) { g.box(S.int, 0, ht, -Z0, CELL, c.h, -Z0 + 0.01, { only: 'z', color: S.intTint }); g.box(S.trim, 0, ht - 0.02, -Z0, CELL, ht, Z0, { only: 'y', color: S.trimTint }); }
}
function sillStrip(g, lod, c, y1) {
  const S = c.style; if (y1 <= 0) return;
  g.box(c.outside ? S.plinth : S.int, 0, 0, -0.04, CELL, y1, Z0 + 0.02, { only: lod ? 'Z' : 'ZYz', color: c.outside ? S.plinthTint : S.intTint });
}
// shop-front cell: floor-to-head glazing between slim aluminium mullions; opt.vinyl = colour of a frosted band; opt.riser
defPiece('retail_glass', { open: 'window', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, ht = glassTop(c), sill = o.riser ?? (c.ground ? 0.12 : 0.1), fc = o.frame || ALU;
  headWall(g, lod, c, ht); sillStrip(g, lod, c, sill);
  if (lod) { g.box('glass', 0, sill, -0.01, CELL, ht, 0.0, { only: 'Z', fit: true }); return; }
  g.box('glass', 0.04, sill, -0.006, CELL - 0.04, ht, 0.006, { only: 'Zz', fit: true });
  for (const [a, b] of [[0, 0.04], [CELL - 0.04, CELL]]) g.box('metal_paint', a, sill, -0.06, b, ht, 0.06, { skip: 'yY', color: fc });
  g.box('metal_paint', 0, sill, -0.05, CELL, sill + 0.05, 0.05, { only: 'ZYz', color: fc });
  if (ht > 2.9) g.box('metal_paint', 0.04, 2.55, -0.04, CELL - 0.04, 2.6, 0.04, { only: 'ZYyz', color: fc });
  if (o.vinyl) g.box('retail_gloss', 0.04, 1.05, -0.012, CELL - 0.04, 1.2, -0.008, { only: 'Zz', color: o.vinyl });
});
// glazed shop door: aluminium frame, glass transom; the swinging glass leaf comes from the assembler (meta.leaf)
defPiece('retail_door', { open: 'door', door: [0.15, 1.35], leafLook: { look: 'glass', h: 2.12 }, lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, ht = glassTop(c), fc = o.frame || ALU;
  headWall(g, lod, c, ht);
  if (lod) { g.box('glass', 0, 2.2, -0.01, CELL, ht, 0, { only: 'Z', fit: true }); g.box('metal_paint', 0, 0, -0.01, 0.15, 2.2, 0, { only: 'Z', color: fc }); g.box('metal_paint', 1.35, 0, -0.01, CELL, 2.2, 0, { only: 'Z', color: fc }); return; }
  for (const [a, b] of [[0, 0.15], [1.35, CELL]]) g.box('metal_paint', a, 0, -0.06, b, ht, 0.06, { skip: 'yY', color: fc });
  g.box('metal_paint', 0.15, 2.14, -0.06, 1.35, 2.22, 0.06, { only: 'ZYyz', color: fc });
  if (ht > 2.4) g.box('glass', 0.15, 2.22, -0.006, 1.35, ht, 0.006, { only: 'Zz', fit: true });
  g.box('marble', 0, -0.01, -Z0, CELL, 0.012, Z0 + 0.05, { only: 'Y', color: grey(0.55) });           // threshold
  if (c.outside && o.hours !== false) brand(g, 'OCHIQ', 1.38, 1.48, 1.55, 0.065);
});
// steel service door at the back, with a hood lamp outside
defPiece('retail_service', { open: 'door', door: [0.25, 1.25], leafLook: { look: 'metal', h: 2.08 }, lods: 2 }, (g, lod, c) => {
  wallSlab(g, lod, c, [[0.25, 1.25, 0, 2.1]]);
  if (c.outside && !lod) { g.box('metal_paint', 0.15, 2.3, Z0, 1.35, 2.38, Z0 + 0.45, { color: grey(0.35) }); g.box('lamp_lens', 0.65, 2.26, Z0 + 0.2, 0.85, 2.3, Z0 + 0.32, { only: 'y' }); }
});
// composite cladding wall with joints
defPiece('retail_panel', { lods: 2 }, (g, lod, c) => {
  wallSlab(g, lod, c);
  if (!c.outside || lod) return;
  g.box('frame', -0.006, c.ground ? c.style.plinthH : 0, Z0, 0.006, c.h, Z0 + 0.006, { only: 'Z', color: grey(0.16) });
  for (let y = 1.5; y < c.h - 0.2; y += 1.5) g.box('frame', 0, y - 0.006, Z0, CELL, y + 0.006, Z0 + 0.006, { only: 'Z', color: grey(0.16) });
});
// kiosk serving window: sliding sash over a steel shelf
defPiece('retail_kiosk_win', { open: 'window', lods: 2 }, (g, lod, c) => {
  const y1 = Math.min(c.h - 0.5, 2.3); wallSlab(g, lod, c, [[0.12, 1.38, 0.95, y1]]);
  glaze(g, lod, c, 0.12, 0.75, 0.95, y1, { plain: true, sill: false, glass: 'glass' });
  if (lod) return; g.box('glass', 0.7, 0.98, 0.04, 1.36, y1 - 0.03, 0.05, { only: 'Zz', fit: true });
  g.box('steel', 0.1, 0.92, 0, 1.4, 0.95, Z0 + 0.32, { color: STEEL }); for (const x of [0.25, 1.25]) g.bar('steel', [x, 0.93, Z0 + 0.28], [x, 0.7, Z0], 0.012, 0.012, { seg: 4 });
});

// ------------------------------------------------------------------------------------------------ interior pieces
// Counter line (face 0, customers on the +z side): a counter you can see and lean over but not walk through (open 'window':
// blocks walking, not sight). opt: look ff | cake | pharm | bank | bar | groc, col (front), top, till, menu
const CTR_H = 1.05;
defPiece('retail_ctr', { open: 'window', h: 1.1, lods: 1 }, (g, lod, c) => {
  const o = c.opt || {}, look = o.look || 'ff', col = o.col ? C(o.col) : grey(0.85), top = o.top ? C(o.top) : grey(0.92), zb = -0.38, zf = 0.3;
  g.box('plastic', 0, 0, zb, CELL, 0.1, zf - 0.05, { only: 'Zz', color: grey(0.12) });                              // kick plinth
  if (look === 'cake' || look === 'groc' || look === 'pharm') {                                                     // display counter
    const glassTopY = look === 'cake' ? 1.38 : 1.0;
    g.box(look === 'cake' ? 'wood' : 'plastic', 0, 0.1, zb, CELL, 0.78, zf, { skip: 'xXy', color: col });
    g.box('steel', 0, 0.78, zb, CELL, 0.82, zf + 0.02, { only: 'YZ', color: grey(0.8) });
    if (look === 'cake') {
      g.quad('glass', [0, 0.82, zf], [CELL, 0.82, zf], [CELL, glassTopY, zf - 0.28], [0, glassTopY, zf - 0.28], { double: true });
      g.box('glass', 0, glassTopY - 0.01, zb, CELL, glassTopY, zf - 0.28, { only: 'Y' });
      g.box('lamp_room_lit', 0.02, glassTopY - 0.03, zb + 0.05, CELL - 0.02, glassTopY - 0.02, zb + 0.25, { only: 'y' });
      for (let s = 0; s < 2; s++) { const y = 0.82 + s * 0.26; if (s) g.box('glass', 0.02, y, zb + 0.02, CELL - 0.02, y + 0.012, zf - 0.2, { only: 'Y' });
        for (let x = 0.2; x < CELL - 0.1; x += 0.36) { const cc = [[0.48, 0.28, 0.16], [0.95, 0.92, 0.85], [0.85, 0.35, 0.4], [0.9, 0.75, 0.45]][Math.floor(x * 7 + s * 3) % 4];
          g.cyl('retail_gloss', x, -0.08 + s * -0.08, y + 0.012, y + 0.12, 0.13, 0.13, { seg: 7, caps: 't', color: cc }); } }
    } else {
      g.box('glass', 0, 0.82, zf - 0.01, CELL, glassTopY, zf, { only: 'Zz', fit: true });
      g.box('glass', 0, glassTopY, zb, CELL, glassTopY + 0.02, zf + 0.02, { only: 'Y' });
      for (let x = 0.1; x < CELL - 0.12; x += 0.22) g.box('retail_gloss', x, 0.83, zf - 0.25, x + 0.16, 0.83 + (look === 'pharm' ? 0.1 : 0.08), zf - 0.05, { color: look === 'pharm' ? [[0.9, 0.9, 0.92], [0.3, 0.55, 0.8], [0.9, 0.4, 0.3]][Math.floor(x * 5) % 3] : [[0.85, 0.3, 0.2], [0.95, 0.8, 0.3], [0.4, 0.25, 0.15]][Math.floor(x * 5) % 3] });
    }
  } else {
    g.box(look === 'bar' || look === 'bank' ? 'wood' : 'retail_panel', 0, 0.1, zb, CELL, CTR_H - 0.04, zf, { skip: 'xXy', color: col });
    if (look === 'bar') for (let x = 0.06; x < CELL; x += 0.12) g.box('wood', x, 0.1, zf, x + 0.05, CTR_H - 0.06, zf + 0.025, { skip: 'yY', color: col.map((v) => v * 0.8) });
    g.box(look === 'bar' ? 'marble' : 'plastic', 0, CTR_H - 0.04, zb - 0.02, CELL, CTR_H, zf + 0.05, { skip: 'xX', color: top });
    if (look === 'ff' && o.accent) g.box('retail_gloss', 0, CTR_H - 0.1, zf, CELL, CTR_H - 0.06, zf + 0.01, { only: 'Z', color: C(o.accent) });
    if (look === 'bank') {                                                                                           // teller glass with a slot
      g.box('glass', 0.02, CTR_H, -0.02, CELL - 0.02, 1.95, 0.0, { only: 'Zz', fit: true }); g.box('metal_paint', 0, CTR_H, -0.03, 0.03, 1.95, 0.01, { color: grey(0.7) });
      g.box('plastic', 0.2, 0.74, zb, 1.3, 0.77, zb + 0.4, { color: grey(0.9) });                                     // staff desk shelf
      g.box('plastic', 0.45, 0.77, zb + 0.05, 0.95, 1.12, zb + 0.08, { color: grey(0.1) });                           // monitor
    }
  }
  if (o.till) { g.box('plastic', 0.5, CTR_H, -0.15, 0.85, CTR_H + 0.08, 0.1, { color: grey(0.1) }); g.box('plastic', 0.53, CTR_H + 0.08, -0.06, 0.82, CTR_H + 0.3, -0.03, { color: grey(0.08) }); g.box('retail_gloss', 0.55, CTR_H + 0.1, -0.03, 0.8, CTR_H + 0.28, -0.025, { only: 'Z', color: [0.3, 0.5, 0.7] }); }
  if (o.capL) g.box('plastic', 0, 0, zb, 0.03, CTR_H, zf + 0.05, { only: 'xyY', color: col });
  if (o.capR) g.box('plastic', CELL - 0.03, 0, zb, CELL, CTR_H, zf + 0.05, { only: 'XyY', color: col });
});
// lift flap in the counter line: end caps for the neighbouring counters and the raised flap
defPiece('retail_ctr_gap', { open: 'opening', h: 1.1, lods: 1 }, (g, lod, c) => {
  const o = c.opt || {}, col = o.col ? C(o.col) : grey(0.85);
  for (const [a, b] of [[0, 0.05], [CELL - 0.05, CELL]]) g.box('plastic', a, 0, -0.38, b, CTR_H, 0.35, { skip: 'y', color: col });
  g.box('plastic', 0.05, CTR_H, -0.38, 0.09, CTR_H + 0.62, 0.3, { color: o.top ? C(o.top) : grey(0.9) });
});
// partition behind the serving strip with lit menu boards on its +z face (toward the customers)
defPiece('retail_menuwall', { lods: 1 }, (g, lod, c) => {
  wallSlab(g, lod, c); const o = c.opt || {}; if (c.h < 2.9) return; const y0 = Math.min(2.05, c.h - 1.0), y1 = y0 + 0.62;
  g.box('metal_paint', 0.06, y0 - 0.03, Z0, CELL - 0.06, y1 + 0.03, Z0 + 0.07, { skip: 'z', color: grey(0.08) });
  menu(g, o.menu || 0, 0.09, y0, CELL - 0.09, y1, Z0 + 0.072);
  if (o.wood) for (let x = 0.03; x < CELL; x += 0.1) g.box('wood', x, 0.95, Z0, x + 0.06, y0 - 0.15, Z0 + 0.02, { skip: 'yY', color: C(0x8a5a3b) });
});
// kitchen hatch: a wall with a pass-through and a steel shelf (blocks walking, not sight)
defPiece('retail_pass', { open: 'window', lods: 1 }, (g, lod, c) => {
  wallSlab(g, lod, c, [[0.2, 1.3, 1.0, 1.75]]);
  g.box('steel', 0.2, 0.98, -0.3, 1.3, 1.02, 0.3, { color: STEEL });
  g.box('metal_paint', 0.25, 1.68, -0.12, 1.25, 1.75, 0.12, { color: grey(0.2) }); g.box('lamp_room_lit', 0.3, 1.66, -0.1, 1.2, 1.68, 0.1, { only: 'y' });
});

// ------------------------------------------------------------------------------------------------ attachments
// fascia band over the shop front: opt.col band colour (sRGB hex), opt.sign word, opt.a..b sign span (may run past this cell),
// opt.y0 bottom, opt.fh height, opt.ends 'l' / 'r' close the band
defPiece('retail_fascia', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, ht = c.h >= 4 ? Math.min(c.h - 1.15, 3.4) : c.h - 0.4, y0 = o.y0 ?? ht + 0.06, fh = o.fh ?? Math.min(1.0, c.h - y0 - 0.02), z1 = Z0 + 0.16;
  const col = C(o.col ?? 0x2b2b2b), ends = o.ends || '';
  g.box('retail_panel', 0, y0, Z0, CELL, y0 + fh, z1, { skip: 'z' + (ends.includes('l') ? '' : 'x') + (ends.includes('r') ? '' : 'X'), color: col });
  if (o.sign) brand(g, o.sign, o.a, o.b, y0 + fh / 2, z1 + 0.006);
  if (o.badge) {        // KEFSI: a square lightbox with the chef, lit at night while powered
    // 'band': on the fascia itself (a block's upper floors have balconies), else above it
    const sz = o.badge === 'band' ? 1.12 : 1.3, b0 = o.badge === 'band' ? y0 + fh / 2 - sz / 2 : y0 + fh + 0.35, xa = CELL / 2 - sz / 2, [u0, v0, u1, v1] = retailBadgeUV(SIX['KEFSI badge']);;
    g.box('retail_panel', xa - 0.04, b0 - 0.04, Z0, xa + sz + 0.04, b0 + sz + 0.04, Z0 + 0.2, { skip: 'z', color: grey(0.92) });
    g.quad('retail_brand', [xa, b0, Z0 + 0.206], [xa + sz, b0, Z0 + 0.206], [xa + sz, b0 + sz, Z0 + 0.206], [xa, b0 + sz, Z0 + 0.206], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
  }
  if (!lod) { g.box('metal_paint', 0, y0 - 0.03, Z0, CELL, y0, z1, { only: 'yZ', color: grey(0.15) }); g.box('lamp_lens', 0.55, y0 - 0.035, z1 - 0.1, 0.95, y0 - 0.03, z1 - 0.04, { only: 'y' }); }
});
// flat entrance canopy (glass on steel brackets), depth opt.d
defPiece('retail_canopy', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, y = o.y ?? Math.min(glassTop(c) - 0.05, 3.0), d = o.d ?? 1.4, col = C(o.col ?? 0x3a3d42);
  g.box('metal_paint', -0.05, y, Z0, CELL + 0.05, y + 0.14, Z0 + d, { skip: 'z', color: col });
  if (!lod) { g.box('lamp_lens', 0.6, y - 0.005, Z0 + d * 0.5, 0.9, y, Z0 + d * 0.5 + 0.2, { only: 'y' }); for (const x of [0.1, CELL - 0.1]) g.bar('steel', [x, y + 0.14, Z0 + d - 0.05], [x, y + 0.9, Z0], 0.012, 0.012, { seg: 4 }); }
});
// steps from the shop floor down to the ground (bp.base), one cell wide; opt.land = landing depth
defPiece('retail_steps', { type: 'att', lods: 2 }, (g, lod, c) => {
  const base = c.bp ? c.bp.base || 0 : 0.3; if (base < 0.08) return; const n = Math.max(1, Math.round(base / 0.16)), rise = base / n, land = c.opt?.land ?? 0.35, S = c.style;
  for (let s = 0; s < n; s++) { const y1 = -s * rise, d = land + s * 0.3; g.box('marble', -0.1, y1 - rise, Z0, CELL + 0.1, y1, Z0 + d + 0.3, { skip: 'y' + (lod ? 'xX' : ''), color: S.plinthTint.map((v) => Math.min(1, v * 1.4)) }); }
});
// pharmacy cross: projecting green lightbox on a bracket
defPiece('retail_cross', { type: 'att', lods: 2 }, (g, lod, c) => {
  const y = c.opt?.y ?? 3.0, z = Z0 + 0.45, col = C(c.opt?.col ?? 0x1d9a5a);
  g.box('metal_paint', 0.7, y - 0.04, Z0, 0.8, y + 0.04, z, { color: grey(0.3) });
  g.box('retail_gloss', 0.6, y - 0.3, z - 0.06, 0.9, y + 0.3, z + 0.06, { color: col }); g.box('retail_gloss', 0.45, y - 0.15, z - 0.06, 1.05, y + 0.15, z + 0.06, { color: col });
});
// cash machine set into the facade
defPiece('retail_atm_wall', { type: 'att', lods: 1 }, (g, lod, c) => {
  const col = C(c.opt?.col ?? 0x1e5a3c);
  g.box('retail_panel', 0.3, 0.0, Z0, 1.2, 2.1, Z0 + 0.12, { skip: 'z', color: col });
  g.box('plastic', 0.42, 0.95, Z0 + 0.12, 1.08, 1.75, Z0 + 0.14, { only: 'Z', color: grey(0.85) }); g.box('retail_gloss', 0.55, 1.35, Z0 + 0.14, 0.95, 1.65, Z0 + 0.145, { only: 'Z', color: [0.25, 0.45, 0.7] });
  g.box('plastic', 0.42, 0.95, Z0 + 0.12, 1.08, 1.0, Z0 + 0.32, { color: grey(0.2) });
  brand(g, 'BANKOMAT', 0.4, 1.1, 1.92, Z0 + 0.125);
});

// ------------------------------------------------------------------------------------------------ furniture
// Instanced parts placed by furnish.js (front +z, back -z against a wall). Colours sRGB 0..1 (converted like furniture.js).
const lin1 = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
function srgb(g) {
  const w = (f) => (...a) => { const o = a[a.length - 1]; if (o && typeof o === 'object' && !Array.isArray(o) && o.color) a[a.length - 1] = { ...o, color: o.color.map(lin1) }; return f.apply(g, a); };
  return { box: w(g.box), quad: w(g.quad), bar: w(g.bar), cyl: w(g.cyl), lathe: w(g.lathe), push: (m) => g.push(m), pop: () => g.pop() };
}
// F(name, [w, d, h, flags, aisle?], loot (table name, (kind) => name, or null), build)
const DRAWN_W = { retail_pickup_desk_s: 1.6, retail_med_wall: 1.5, retail_shelf_steel: 1.5, retail_bread_rack: 1.5, retail_phone_wall: 1.5, retail_coffee: 1.6, retail_till_rack: 1.4 };   // modelled wider than the footprint: squeezed to fit
function F(n, fp, loot, build) { FURN[n] = fp; if (loot) FURN_LOOT[n] = loot; const sx = DRAWN_W[n] ? fp[0] / DRAWN_W[n] : 1;
  def('furn_' + n, { kind: 'instance', lods: 2, maxDist: 60, size: fp.slice(0, 3) }, (g, lod) => { if (sx !== 1) g.push(M.scale(sx, 1, 1)); build(srgb(g), lod); if (sx !== 1) g.pop(); }); }
const W1 = [0.93, 0.93, 0.92], BLK = [0.1, 0.1, 0.11], SS = [0.72, 0.73, 0.74], SSD = [0.45, 0.46, 0.47];
const SHELF_LOOT = (kind) => ({ MED: 'shelf_med', RETAIL: 'shelf_misc', OFFICE: 'filing' }[kind] || 'shelf_food');
const steelBox = (g, x0, y0, z0, x1, y1, z1, col = SS) => g.box('steel', x0, y0, z0, x1, y1, z1, { color: col });
const legs = (g, w, d, h, col = SS, r = 0.025) => { for (const [x, z] of [[-w / 2 + 0.05, -d / 2 + 0.05], [w / 2 - 0.05, -d / 2 + 0.05], [-w / 2 + 0.05, d / 2 - 0.05], [w / 2 - 0.05, d / 2 - 0.05]]) g.box('steel', x - r, 0, z - r, x + r, h, z + r, { color: col }); };
// --- kitchens
F('retail_fryer', [0.9, 0.75, 1.1, 'wall'], 'stove', (g, lod) => {
  steelBox(g, -0.45, 0, -0.37, 0.45, 0.9, 0.37); g.box('metal_dark', -0.4, 0.9, -0.25, 0.4, 0.91, 0.3, { only: 'Y', color: [0.25, 0.2, 0.1] });
  if (!lod) { for (const x of [-0.2, 0.2]) { steelBox(g, x - 0.17, 0.92, -0.2, x + 0.17, 1.02, 0.2, SSD); g.bar('steel', [x, 1.0, 0.2], [x, 1.08, 0.38], 0.012, 0.012, { seg: 4 }); } g.box('steel', -0.45, 0.9, -0.37, 0.45, 1.1, -0.32, { color: SS }); }
});
F('retail_griddle', [1.2, 0.75, 1.0, 'wall'], 'stove', (g, lod) => {
  steelBox(g, -0.6, 0, -0.37, 0.6, 0.86, 0.37); g.box('metal_dark', -0.58, 0.86, -0.3, 0.58, 0.9, 0.35, { color: [0.15, 0.15, 0.15] });
  if (!lod) { g.box('steel', -0.6, 0.9, -0.37, 0.6, 1.0, -0.33, { color: SS }); for (let x = -0.45; x < 0.5; x += 0.3) g.cyl('plastic', x, 0.38, 0.55, 0.6, 0.025, 0.025, { seg: 5, color: BLK }); }
});
F('retail_combi', [0.95, 0.8, 1.75, 'wall'], 'stove', (g, lod) => {
  legs(g, 0.9, 0.75, 0.6); steelBox(g, -0.45, 0.6, -0.38, 0.45, 0.62, 0.38);
  steelBox(g, -0.47, 0.62, -0.4, 0.47, 1.75, 0.4); g.box('glass', -0.38, 0.75, 0.4, 0.2, 1.6, 0.405, { only: 'Z', color: [0.2, 0.2, 0.22] });
  if (!lod) { g.box('retail_gloss', 0.26, 1.35, 0.4, 0.42, 1.6, 0.405, { only: 'Z', color: [0.15, 0.3, 0.45] }); g.bar('steel', [0.17, 0.9, 0.44], [0.17, 1.45, 0.44], 0.012, 0.012, { seg: 4 }); }
});
F('retail_pizza_oven', [1.6, 1.15, 1.9, 'wall'], 'stove', (g, lod) => {
  legs(g, 1.5, 1.0, 0.5, BLK); for (let k = 0; k < 2; k++) { const y = 0.5 + k * 0.62; g.box('metal_dark', -0.8, y, -0.57, 0.8, y + 0.6, 0.55, { color: [0.18, 0.18, 0.19] });
    g.box('steel', -0.7, y + 0.18, 0.55, 0.7, y + 0.42, 0.57, { only: 'Z', color: SS }); if (!lod) g.bar('steel', [-0.5, y + 0.45, 0.62], [0.5, y + 0.45, 0.62], 0.012, 0.012, { seg: 4 }); }
  g.box('steel', -0.3, 1.74, -0.3, 0.3, 1.9, 0.1, { color: SS });
});
F('retail_deck_oven', [1.5, 1.05, 1.9, 'wall'], 'tandoor', (g, lod) => {
  legs(g, 1.4, 0.95, 0.35, BLK); for (let k = 0; k < 3; k++) { const y = 0.35 + k * 0.48; steelBox(g, -0.75, y, -0.52, 0.75, y + 0.46, 0.5, SS);
    g.box('glass', -0.6, y + 0.1, 0.5, 0.45, y + 0.36, 0.505, { only: 'Z', color: [0.3, 0.2, 0.12] }); if (!lod) g.bar('steel', [-0.55, y + 0.4, 0.56], [0.4, y + 0.4, 0.56], 0.01, 0.01, { seg: 4 }); }
  if (!lod) g.box('retail_gloss', 0.5, 0.5, 0.5, 0.7, 1.6, 0.505, { only: 'Z', color: [0.15, 0.15, 0.15] });
});
F('retail_doner', [0.8, 0.7, 1.5, 'wall'], 'freezer', (g, lod) => {
  steelBox(g, -0.4, 0, -0.35, 0.4, 0.9, 0.35); steelBox(g, -0.35, 0.9, -0.34, 0.35, 1.5, -0.24, SSD);
  g.box('metal_dark', -0.3, 0.95, -0.24, 0.3, 1.45, -0.18, { only: 'Z', color: [0.8, 0.35, 0.1] });             // heating panel glow
  g.cyl('retail_gloss', 0, 0.05, 0.95, 1.42, 0.17, 0.11, { seg: lod ? 5 : 9, caps: 't', color: [0.55, 0.32, 0.16] });
  g.bar('steel', [0, 0.92, 0.05], [0, 1.48, 0.05], 0.01, 0.01, { seg: 4 });
});
F('retail_prep', [1.8, 0.7, 0.95, 'low'], 'counter', (g, lod) => {
  legs(g, 1.8, 0.7, 0.9); steelBox(g, -0.9, 0.88, -0.35, 0.9, 0.92, 0.35); steelBox(g, -0.88, 0.15, -0.33, 0.88, 0.18, 0.33, SSD);
  if (!lod) { g.box('wood', -0.5, 0.92, -0.15, -0.05, 0.95, 0.15, { color: [0.85, 0.8, 0.7] }); for (let x = 0.2; x < 0.8; x += 0.2) g.box('plastic', x, 0.92, -0.25, x + 0.15, 1.0, -0.05, { color: [0.95, 0.95, 0.95] }); }
});
F('retail_sink2', [1.4, 0.65, 1.05, 'low'], null, (g, lod) => {
  legs(g, 1.4, 0.65, 0.88); steelBox(g, -0.7, 0.88, -0.32, 0.7, 0.92, 0.32); g.box('steel', -0.6, 0.72, -0.25, 0.6, 0.9, 0.25, { only: 'Y', color: SSD });
  steelBox(g, -0.7, 0.92, -0.32, 0.7, 1.05, -0.29); if (!lod) { g.bar('steel', [0, 0.92, -0.26], [0, 1.25, -0.26], 0.012, 0.012, { seg: 4 }); g.bar('steel', [0, 1.25, -0.26], [0, 1.2, -0.05], 0.012, 0.012, { seg: 4 }); }
});
F('retail_fridge2', [1.3, 0.8, 2.0, 'wall'], 'fridge', (g, lod) => {
  steelBox(g, -0.65, 0.1, -0.4, 0.65, 2.0, 0.4); g.box('plastic', -0.6, 0, -0.35, 0.6, 0.1, 0.35, { color: BLK });
  if (!lod) { g.box('steel', -0.003, 0.15, 0.4, 0.003, 1.95, 0.405, { only: 'Z', color: SSD }); for (const x of [-0.08, 0.08]) g.bar('steel', [x, 1.0, 0.44], [x, 1.5, 0.44], 0.012, 0.012, { seg: 4 }); g.box('retail_gloss', -0.5, 1.82, 0.4, -0.3, 1.9, 0.405, { only: 'Z', color: [0.2, 0.6, 0.3] }); }
});
F('retail_chest_freezer', [1.4, 0.7, 0.9, 'low'], 'freezer', (g, lod) => {
  g.box('plastic', -0.7, 0.05, -0.35, 0.7, 0.85, 0.35, { skip: 'y', color: W1 }); g.box('glass', -0.65, 0.85, -0.3, 0.65, 0.86, 0.3, { only: 'Y' });
  if (!lod) { g.box('retail_gloss', -0.6, 0.5, -0.28, 0.6, 0.83, 0.28, { only: 'Y', color: [0.85, 0.45, 0.55] }); g.box('retail_gloss', -0.7, 0.35, 0.35, 0.7, 0.65, 0.355, { only: 'Z', color: [0.2, 0.45, 0.75] }); }
});
F('retail_cooler', [0.7, 0.7, 2.0, 'wall'], 'shelf_drink', (g, lod) => {
  const c = [[0.78, 0.06, 0.12], [0.1, 0.25, 0.55], [0.93, 0.93, 0.92]][0];
  g.box('plastic', -0.35, 0, -0.35, 0.35, 2.0, 0.35, { skip: 'Z', color: c }); g.box('plastic', -0.35, 0, 0.33, 0.35, 0.2, 0.35, { only: 'Z', color: c }); g.box('plastic', -0.35, 1.72, 0.33, 0.35, 2.0, 0.35, { only: 'Z', color: c });
  g.box('glass', -0.32, 0.2, 0.345, 0.32, 1.72, 0.35, { only: 'Z' });
  for (let k = 0; k < 4; k++) { const y = 0.3 + k * 0.36; g.box('retail_gloss', -0.3, y, 0.0, 0.3, y + 0.24, 0.32, { only: 'Z', color: [[0.75, 0.1, 0.1], [0.95, 0.7, 0.1], [0.2, 0.5, 0.25], [0.9, 0.9, 0.9]][k] }); }
  if (!lod) g.box('lamp_room_lit', -0.3, 1.74, 0.34, 0.3, 1.95, 0.355, { only: 'Z' });
});
F('retail_soda', [1.5, 0.7, 1.6, 'wall'], 'vending', (g, lod) => {
  g.box('retail_panel', -0.75, 0, -0.35, 0.75, 0.9, 0.35, { color: [0.2, 0.2, 0.21] }); steelBox(g, -0.75, 0.9, -0.35, 0.75, 0.93, 0.35);
  g.box('plastic', -0.6, 0.93, -0.32, 0.1, 1.6, 0.05, { color: [0.75, 0.08, 0.1] }); if (!lod) { for (let x = -0.5; x < 0.05; x += 0.15) g.box('steel', x, 1.1, 0.05, x + 0.05, 1.2, 0.12, { color: SS }); for (let x = 0.25; x < 0.7; x += 0.12) g.cyl('plastic', x, 0.0, 0.93, 1.2, 0.045, 0.04, { seg: 6, color: W1 }); }
});
F('retail_holding', [1.8, 0.7, 1.6, 'wall'], 'counter', (g, lod) => {
  steelBox(g, -0.9, 0, -0.35, 0.9, 0.9, 0.35); steelBox(g, -0.85, 0.9, -0.3, 0.85, 1.55, 0.2, SSD);
  for (let k = 0; k < 2; k++) { const y = 1.0 + k * 0.27; g.box('glass', -0.8, y, 0.2, 0.8, y + 0.22, 0.205, { only: 'Z', color: [0.9, 0.6, 0.3] }); if (!lod) for (let x = -0.7; x < 0.75; x += 0.25) g.box('retail_gloss', x, y + 0.02, -0.15, x + 0.18, y + 0.12, 0.15, { color: [0.8, 0.5, 0.2] }); }
  g.box('lamp_room_lit', -0.8, 1.54, -0.25, 0.8, 1.55, 0.15, { only: 'y' });
});
F('retail_shelf_steel', [1.38, 0.6, 1.9, 'wall'], SHELF_LOOT, (g, lod) => {
  for (const x of [-0.73, 0.71]) for (const z of [-0.28, 0.26]) g.box('steel', x, 0, z, x + 0.02, 1.9, z + 0.02, { color: SS });
  for (let y = 0.15; y < 1.9; y += 0.45) { g.box('steel', -0.75, y, -0.3, 0.75, y + 0.02, 0.3, { color: SS });
    if (!lod && y < 1.8) for (let x = -0.68; x < 0.6; x += 0.34) g.box('cloth', x, y + 0.02, -0.25, x + 0.3, y + 0.02 + 0.15 + ((x * 10) & 1) * 0.12, 0.22, { color: [[0.66, 0.53, 0.36], [0.85, 0.82, 0.75], [0.7, 0.2, 0.15]][Math.abs(Math.round(x * 3 + y * 2)) % 3] }); }
});
// ---- parcel pickup points (owner, 2026-12-02: a simple place, a worker's desk and a store of parcels with ordinary things people order)
const PARCEL_COLS = [[0.62, 0.47, 0.3], [0.7, 0.55, 0.36], [0.55, 0.42, 0.28], [0.86, 0.86, 0.84], [0.42, 0.43, 0.46], [0.36, 0.2, 0.45]];   // cardboard, white and grey mailer bags, a few coloured ones
function parcels(g, x0, x1, y, z0, z1, k0) {          // a row of boxes and soft bags of different sizes on a shelf at height y
  let x = x0, k = k0;
  while (x < x1 - 0.12) { const h = (k * 37) % 7, w = Math.min(x1 - x, 0.16 + (h % 4) * 0.08), soft = h % 3 === 2, d = soft ? z1 - z0 : (z1 - z0) * (0.6 + (h % 2) * 0.35);
    const c = soft ? PARCEL_COLS[3 + (k % 3)] : PARCEL_COLS[k % 3];
    g.box(soft ? 'cloth' : 'retail_gloss', x, y, z1 - d, x + w - 0.02, y + (soft ? 0.07 + (h % 2) * 0.05 : 0.12 + (h % 3) * 0.08), z1, { color: c }); x += w; k++; }
}
F('retail_parcel_shelf', [1.38, 0.6, 1.9, 'wall'], 'parcels', (g, lod) => {
  for (const x of [-0.73, 0.71]) for (const z of [-0.28, 0.26]) g.box('steel', x, 0, z, x + 0.02, 1.9, z + 0.02, { color: SS });
  let k = 0; for (let y = 0.12; y < 1.9; y += 0.44) { g.box('steel', -0.75, y, -0.3, 0.75, y + 0.02, 0.3, { color: SS });
    if (y < 1.8) { if (lod) g.box('retail_gloss', -0.68, y + 0.02, -0.24, 0.66, y + 0.22, 0.24, { color: PARCEL_COLS[k % 3] }); else parcels(g, -0.68, 0.68, y + 0.02, -0.25, 0.25, k * 5 + 1); } k++; }
});
function pickupDesk(g, lod) {      // the worker's place: counter to the customers (+z), desk, computer, scanner and an office chair behind it
  g.box('marble', -0.8, 0, 0.3, 0.8, 1.05, 0.38, { color: [0.42, 0.42, 0.43] }); g.box('wood', -0.82, 1.05, 0.12, 0.82, 1.09, 0.42, { color: [0.72, 0.55, 0.36] });   // grey stone-look front, wooden top
  g.box('wood', -0.8, 0.72, -0.3, 0.8, 0.75, 0.3, { color: [0.82, 0.8, 0.76] }); for (const x of [-0.78, 0.74]) g.box('retail_panel', x, 0, -0.3, x + 0.04, 0.72, 0.3, { color: [0.93, 0.93, 0.92] });
  g.box('plastic', -0.3, 0.75, -0.05, 0.25, 1.1, -0.02, { color: BLK }); g.box('plastic', -0.05, 0.75, -0.02, 0.0, 0.85, 0.02, { color: BLK });   // monitor facing the worker
  if (!lod) { g.box('plastic', -0.25, 0.77, -0.22, 0.2, 0.79, -0.08, { color: BLK }); g.box('plastic', 0.45, 0.75, -0.1, 0.52, 0.93, -0.04, { color: [0.95, 0.75, 0.1] });     // keyboard, scanner
    parcels(g, -0.75, -0.35, 1.09, 0.14, 0.38, 3); }
  g.box('plastic', -0.24, 0.42, -0.86, 0.24, 0.48, -0.42, { color: BLK }); g.box('plastic', -0.24, 0.48, -0.92, 0.24, 1.0, -0.86, { color: BLK }); g.box('steel', -0.03, 0, -0.67, 0.03, 0.42, -0.61, { color: SSD });
  if (!lod) g.box('steel', -0.28, 0, -0.67, 0.28, 0.04, -0.61, { color: SSD });
}
F('retail_pickup_desk', [1.6, 1.3, 1.25, 'free'], 'parcel_desk', pickupDesk);
F('retail_pickup_desk_s', [1.05, 1.3, 1.25, 'free'], 'parcel_desk', pickupDesk);   // the same desk squeezed, for one-cell units the full one does not fit
F('retail_fitting', [1.0, 1.0, 2.2, 'wall'], null, (g, lod) => {        // a try-on booth: mirror on the wall, curtain on a frame
  for (const x of [-0.5, 0.48]) g.box('steel', x, 0, 0.46, x + 0.02, 2.2, 0.48, { color: SSD }); g.box('steel', -0.5, 2.18, -0.5, 0.5, 2.2, 0.48, { color: SSD });
  g.box('glass', -0.3, 0.3, -0.5, 0.3, 1.9, -0.48, { color: [0.75, 0.8, 0.82] });
  for (const x of [-0.5, 0.48]) g.box('cloth', x, 0.15, -0.45, x + 0.02, 2.15, 0.46, { color: [0.3, 0.3, 0.33] });
  g.box('cloth', -0.48, 0.15, 0.44, lod ? 0.48 : -0.05, 2.15, 0.46, { color: [0.3, 0.3, 0.33] });
  if (!lod) g.box('wood', 0.15, 0, -0.35, 0.45, 0.45, -0.05, { color: [0.7, 0.6, 0.45] });
});
F('retail_mixer', [0.8, 0.9, 1.3, 'wall'], null, (g, lod) => {
  g.box('metal_paint', -0.35, 0, -0.45, 0.35, 0.7, 0.2, { color: [0.85, 0.85, 0.82] }); g.box('metal_paint', -0.2, 0.7, -0.45, 0.2, 1.3, -0.2, { color: [0.85, 0.85, 0.82] });
  g.box('metal_paint', -0.2, 1.05, -0.2, 0.2, 1.3, 0.25, { color: [0.85, 0.85, 0.82] }); g.cyl('steel', 0, 0.15, 0.7, 1.0, 0.25, 0.28, { seg: lod ? 6 : 10, color: SS });
});
F('retail_trolley', [0.6, 0.8, 1.8, 'wall'], 'tandoor', (g, lod) => {
  for (const x of [-0.28, 0.26]) for (const z of [-0.38, 0.36]) g.box('steel', x, 0.1, z, x + 0.02, 1.8, z + 0.02, { color: SS });
  for (let y = 0.3; y < 1.75; y += lod ? 0.45 : 0.15) { g.box('steel', -0.28, y, -0.38, 0.28, y + 0.01, 0.38, { color: SSD }); if (!lod) for (let z = -0.3; z < 0.3; z += 0.15) g.box('retail_gloss', -0.2, y + 0.01, z, -0.05, y + 0.07, z + 0.1, { color: [0.82, 0.58, 0.3] }); }
});
F('retail_coffee', [1.38, 0.65, 1.5, 'wall'], 'counter', (g, lod) => {
  g.box('wood', -0.8, 0, -0.32, 0.8, 0.9, 0.32, { color: [0.35, 0.25, 0.18] }); g.box('marble', -0.8, 0.9, -0.32, 0.8, 0.94, 0.32, { color: [0.9, 0.88, 0.85] });
  steelBox(g, -0.7, 0.94, -0.28, 0.05, 1.42, 0.12); g.box('plastic', -0.62, 1.02, 0.12, -0.03, 1.12, 0.2, { color: BLK });
  if (!lod) { g.cyl('plastic', 0.3, -0.1, 0.94, 1.4, 0.08, 0.1, { seg: 6, color: BLK }); for (let x = 0.5; x < 0.75; x += 0.1) g.cyl('plastic', x, 0.1, 0.94, 1.02, 0.04, 0.04, { seg: 6, color: W1 }); }
});
F('retail_bread_rack', [1.38, 0.5, 1.9, 'wall'], 'tandoor', (g, lod) => {
  g.box('wood', -0.75, 0, -0.25, 0.75, 1.9, -0.22, { color: [0.62, 0.45, 0.3] }); for (const x of [-0.75, 0.72]) g.box('wood', x, 0, -0.25, x + 0.03, 1.9, 0.25, { color: [0.62, 0.45, 0.3] });
  for (let k = 0; k < 4; k++) { const y = 0.3 + k * 0.42; g.box('wood', -0.72, y, -0.22, 0.72, y + 0.03, 0.25, { color: [0.62, 0.45, 0.3] });
    if (!lod) for (let x = -0.62; x < 0.6; x += 0.22) g.cyl('retail_gloss', x, 0.0, y + 0.03, y + 0.09, 0.09, 0.08, { seg: 6, caps: 't', color: k === 3 ? [0.86, 0.66, 0.38] : [0.78, 0.5, 0.25] }); }
});
F('retail_cake_case', [1.5, 0.8, 1.35, 'free', 1.2], 'shelf_food', (g, lod) => {
  g.box('wood', -0.75, 0, -0.4, 0.75, 0.82, 0.4, { color: [0.71, 0.54, 0.35] }); g.box('glass', -0.73, 0.82, -0.38, 0.73, 1.33, 0.38, { skip: 'y' });
  if (!lod) for (let s = 0; s < 2; s++) { const y = 0.84 + s * 0.24; for (let x = -0.5; x < 0.6; x += 0.36) g.cyl('retail_gloss', x, -0.12 + s * 0.2, y, y + 0.11, 0.13, 0.13, { seg: 7, caps: 't', color: [[0.48, 0.28, 0.16], [0.95, 0.92, 0.85], [0.85, 0.35, 0.4]][Math.floor((x + 1) * 3 + s) % 3] }); }
});
// --- shops
F('retail_med_wall', [1.38, 0.5, 2.3, 'wall'], 'shelf_med', (g, lod) => {
  g.box('plastic', -0.75, 0, -0.25, 0.75, 0.9, 0.25, { color: [0.6, 0.63, 0.66] }); g.box('plastic', -0.75, 0.9, -0.25, 0.75, 2.3, -0.2, { color: W1 });
  for (const x of [-0.75, 0.72]) g.box('plastic', x, 0.9, -0.25, x + 0.03, 2.3, 0.1, { color: W1 });
  for (let k = 0; k < 4; k++) { const y = 1.0 + k * 0.33; g.box('plastic', -0.72, y, -0.2, 0.72, y + 0.02, 0.1, { color: W1 }); g.box('retail_gloss', -0.72, y - 0.02, 0.1, 0.72, y + 0.02, 0.11, { only: 'Z', color: [0.95, 0.77, 0.0] });
    if (!lod) for (let x = -0.68; x < 0.66; x += 0.11) g.box('retail_gloss', x, y + 0.02, -0.15, x + 0.08, y + 0.14 + (Math.round(x * 20) % 3) * 0.03, 0.05, { color: [[0.95, 0.95, 0.95], [0.3, 0.55, 0.8], [0.9, 0.4, 0.3], [0.4, 0.7, 0.45]][Math.abs(Math.round(x * 9 + k)) % 4] }); }
});
F('retail_phone_table', [1.8, 0.9, 1.0, 'free', 1.2], 'shelf_misc', (g, lod) => {
  g.box('wood', -0.9, 0.85, -0.45, 0.9, 0.9, 0.45, { color: [0.93, 0.93, 0.92] }); g.box('wood', -0.85, 0, -0.4, 0.85, 0.85, 0.4, { skip: 'y', color: [0.25, 0.25, 0.27] });
  if (!lod) for (let x = -0.7; x < 0.75; x += 0.35) for (const z of [-0.2, 0.2]) { g.box('plastic', x - 0.04, 0.9, z - 0.02, x + 0.04, 1.0, z + 0.02, { color: BLK }); g.box('retail_gloss', x - 0.04, 0.92, z + 0.02, x + 0.04, 1.0, z + 0.025, { only: 'Z', color: [0.2, 0.4, 0.6] }); }
});
F('retail_phone_wall', [1.38, 0.4, 2.2, 'wall'], 'shelf_misc', (g, lod) => {
  g.box('plastic', -0.75, 0, -0.2, 0.75, 0.9, 0.2, { color: [0.15, 0.15, 0.16] }); g.box('wood', -0.75, 0.9, -0.2, 0.75, 2.2, -0.17, { color: W1 });
  if (!lod) for (let y = 1.0; y < 2.0; y += 0.22) for (let x = -0.65; x < 0.6; x += 0.2) g.box('retail_gloss', x, y, -0.17, x + 0.12, y + 0.17, -0.12, { color: [[0.15, 0.15, 0.2], [0.85, 0.85, 0.88], [0.35, 0.55, 0.85], [0.9, 0.3, 0.3]][Math.abs(Math.round(x * 10 + y * 7)) % 4] });
  g.box('lamp_room_lit', -0.7, 2.15, -0.17, 0.7, 2.2, 0.0, { only: 'y' });
});
F('retail_tv_rack', [1.8, 0.8, 1.9, 'free', 1.4], 'shelf_misc', (g, lod) => {
  const Y = [1.0, 0.76, 0.05], K = [0.1, 0.1, 0.1];
  for (const x of [-0.9, 0.86]) g.box('metal_paint', x, 0, -0.4, x + 0.04, 1.9, 0.4, { color: Y }); g.box('metal_paint', -0.9, 1.75, -0.4, 0.9, 1.9, 0.4, { color: Y });
  for (const y of [0.05, 0.75]) g.box('metal_paint', -0.86, y, -0.38, 0.86, y + 0.04, 0.38, { color: K });
  for (const s of [-1, 1]) { g.box('plastic', -0.8, 0.9, s * 0.05 - 0.02, 0.8, 1.6, s * 0.05 + 0.02, { color: K }); g.box('retail_gloss', -0.78, 0.92, s > 0 ? 0.072 : -0.077, 0.78, 1.58, s > 0 ? 0.077 : -0.072, { only: s > 0 ? 'Z' : 'z', color: [0.2, 0.35, 0.5] }); }
  if (!lod) for (const x of [-0.45, 0.45]) g.box('plastic', x - 0.3, 0.09, -0.3, x + 0.3, 0.7, 0.3, { color: W1 });
});
F('retail_till_rack', [1.3, 0.35, 2.0, 'wall'], 'shelf_food', (g, lod) => {
  g.box('wood', -0.7, 0, -0.17, 0.7, 2.0, -0.14, { color: [0.3, 0.22, 0.16] }); for (let y = 0.4; y < 2.0; y += 0.3) { g.box('wood', -0.7, y, -0.14, 0.7, y + 0.02, 0.17, { color: [0.3, 0.22, 0.16] });
    if (!lod) for (let x = -0.65; x < 0.6; x += 0.09) g.box('retail_gloss', x, y + 0.02, -0.1, x + 0.07, y + 0.13, 0.12, { color: [[0.9, 0.9, 0.9], [0.8, 0.2, 0.15], [0.2, 0.3, 0.6], [0.95, 0.75, 0.2]][Math.abs(Math.round(x * 13 + y * 5)) % 4] }); }
});
F('retail_produce', [1.5, 0.9, 1.0, 'low'], 'fridge', (g, lod) => {
  g.box('wood', -0.75, 0, -0.45, 0.75, 0.55, 0.45, { color: [0.35, 0.24, 0.15] });
  for (let k = 0; k < 2; k++) for (let x = -0.62; x < 0.7; x += 0.42) { const y = 0.55 + k * 0.22, z = k ? -0.22 : 0.18; g.box('plastic', x - 0.18, y, z - 0.2, x + 0.18, y + 0.2, z + 0.2, { skip: 'y', color: [0.2, 0.4, 0.6] });
    g.box('retail_gloss', x - 0.16, y + 0.18, z - 0.18, x + 0.16, y + 0.24, z + 0.18, { only: 'Y', color: [[0.8, 0.15, 0.1], [0.95, 0.6, 0.1], [0.4, 0.65, 0.2], [0.7, 0.55, 0.3]][Math.abs(Math.round(x * 5 + k)) % 4] }); }
});
// --- bank
F('retail_atm', [0.8, 0.75, 1.75, 'wall'], 'register', (g, lod) => {
  g.box('retail_panel', -0.4, 0, -0.37, 0.4, 1.75, 0.3, { color: [0.12, 0.36, 0.24] }); g.box('plastic', -0.33, 0.95, 0.3, 0.33, 1.5, 0.32, { only: 'Z', color: [0.85, 0.85, 0.85] });
  g.box('retail_gloss', -0.22, 1.2, 0.32, 0.22, 1.45, 0.325, { only: 'Z', color: [0.25, 0.45, 0.7] }); g.box('plastic', -0.33, 0.95, 0.3, 0.33, 1.0, 0.45, { color: [0.2, 0.2, 0.2] });
});
F('retail_safe', [0.9, 0.75, 1.5, 'wall'], 'register', (g, lod) => {
  g.box('metal_paint', -0.45, 0, -0.37, 0.45, 1.5, 0.37, { color: [0.3, 0.32, 0.3] }); if (!lod) { g.cyl('steel', 0.15, 0.37, 0.85, 0.87, 0.1, 0.1, { seg: 8, color: SS }); g.box('steel', -0.43, 0.05, 0.37, -0.4, 1.45, 0.39, { color: SS }); }
});
F('retail_bench', [2.0, 0.6, 0.85, 'low'], null, (g, lod) => {
  g.box('steel', -1.0, 0.02, -0.1, 1.0, 0.06, 0.1, { color: SSD }); for (const x of [-0.85, 0.85]) g.box('steel', x - 0.03, 0, -0.2, x + 0.03, 0.42, 0.2, { color: SSD });
  for (let k = 0; k < 4; k++) { const x = -0.75 + k * 0.5; g.box('plastic', x - 0.22, 0.42, -0.2, x + 0.22, 0.47, 0.25, { color: [0.12, 0.35, 0.22] }); g.box('plastic', x - 0.22, 0.47, -0.28, x + 0.22, 0.85, -0.22, { color: [0.12, 0.35, 0.22] }); }
});
F('retail_locker', [0.9, 0.5, 1.9, 'wall'], 'locker', (g, lod) => {
  g.box('metal_paint', -0.45, 0, -0.25, 0.45, 1.9, 0.25, { color: [0.55, 0.6, 0.62] }); if (!lod) for (const x of [-0.15, 0.15]) g.box('metal_paint', x - 0.003, 0.05, 0.25, x + 0.003, 1.85, 0.255, { only: 'Z', color: [0.3, 0.32, 0.33] });
});
// --- halls
F('retail_stage', [4.0, 2.2, 2.6, 'wall'], null, (g, lod) => {
  g.box('wood', -2.0, 0, -1.1, 2.0, 0.6, 1.1, { skip: 'y', color: [0.3, 0.2, 0.15] }); g.box('cloth', -2.0, 0.6, -1.1, 2.0, 2.6, -1.05, { color: [0.75, 0.62, 0.4] });
  if (!lod) for (const x of [-1.7, 1.7]) { g.cyl('plastic', x, -0.7, 0.6, 1.4, 0.2, 0.18, { seg: 6, color: BLK }); }
});
F('retail_round10', [3.0, 3.0, 1.0, 'free', 0.8], null, (g, lod) => {
  g.cyl('cloth', 0, 0, 0.0, 0.76, 0.85, 0.9, { seg: 12, caps: 't', color: [0.95, 0.93, 0.88] });
  const n = lod ? 0 : 10; for (let k = 0; k < n; k++) { const a = k / n * PI * 2, x = Math.cos(a) * 1.25, z = Math.sin(a) * 1.25;
    g.box('cloth', x - 0.2, 0.45, z - 0.2, x + 0.2, 0.5, z + 0.2, { color: [0.95, 0.93, 0.88] }); const bx = Math.cos(a) * 1.44, bz = Math.sin(a) * 1.44; g.bar('cloth', [bx, 0.5, bz], [bx, 1.0, bz], 0.13, 0.11, { seg: 6, color: [0.95, 0.93, 0.88] }); g.bar('cloth', [bx, 0.68, bz], [bx, 0.76, bz], 0.15, 0.15, { seg: 6, color: [0.85, 0.7, 0.4] }); }
});
// --- tables and seats in brand colours: retail_t4_<c> (four chairs), retail_t2_<c>, retail_round2_<c>, retail_booth_<c>, retail_sofa_<c>, retail_bar_<c>
const CH = { white: W1, red: [0.78, 0.06, 0.12], yellow: [0.96, 0.72, 0.0], black: [0.13, 0.13, 0.14], wood: [0.62, 0.45, 0.3], purple: [0.42, 0.25, 0.63], cream: [0.91, 0.86, 0.8], green: [0.12, 0.35, 0.24], navy: [0.11, 0.23, 0.42] };
const UPH = { red: [0.83, 0.13, 0.23], black: [0.1, 0.1, 0.1], green: [0.1, 0.45, 0.3], camel: [0.84, 0.54, 0.18], navy: [0.12, 0.18, 0.29], teal: [0.35, 0.48, 0.5] };
function seat(g, x, z, f, lod, col, frame = BLK) {                                // f = +1 faces +z, -1 faces -z
  g.box('plastic', x - 0.21, 0.43, z - 0.2, x + 0.21, 0.47, z + 0.2, { color: col }); g.box('plastic', x - 0.21, 0.47, z - f * 0.2 - 0.02, x + 0.21, 0.85, z - f * 0.2 + 0.02, { color: col });
  if (!lod) for (const [dx, dz] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) g.box('steel', x + dx - 0.015, 0, z + dz - 0.015, x + dx + 0.015, 0.43, z + dz + 0.015, { color: frame });
}
const tableTop = (g, w, d, col, lod, round) => { if (round) g.cyl('plastic', 0, 0, 0.72, 0.75, w / 2, w / 2, { seg: lod ? 6 : 12, caps: 't', color: col }); else g.box('plastic', -w / 2, 0.72, -d / 2, w / 2, 0.75, d / 2, { color: col }); g.cyl('steel', 0, 0, 0, 0.72, 0.035, 0.035, { seg: 5, color: BLK }); g.cyl('steel', 0, 0, 0, 0.02, 0.25, 0.25, { seg: 6, caps: 't', color: BLK }); };
for (const [k, col] of Object.entries(CH)) {
  const top = k === 'wood' || k === 'cream' ? [0.7, 0.55, 0.4] : k === 'black' || k === 'purple' ? [0.15, 0.15, 0.15] : [0.94, 0.94, 0.93];
  F('retail_t4_' + k, [1.7, 1.7, 0.95, 'free', 0.7], null, (g, lod) => { tableTop(g, 0.8, 0.8, top, lod); for (const [x, z, f] of [[0, -0.62, 1], [0, 0.62, -1]]) seat(g, x, z, f, lod, col);
    for (const s of [-1, 1]) { g.push(M.rotY(PI / 2)); seat(g, 0, s * 0.62, -s, lod, col); g.pop(); } });
  F('retail_t2_' + k, [0.75, 1.55, 0.95, 'free', 0.6], null, (g, lod) => { tableTop(g, 0.7, 0.6, top, lod); seat(g, 0, -0.55, 1, lod, col); seat(g, 0, 0.55, -1, lod, col); });
  F('retail_round2_' + k, [1.55, 0.8, 0.95, 'free', 0.6], null, (g, lod) => { tableTop(g, 0.75, 0.75, top, lod, true); g.push(M.rotY(PI / 2)); seat(g, 0, -0.58, 1, lod, col); seat(g, 0, 0.58, -1, lod, col); g.pop(); });
}
for (const [k, col] of Object.entries(UPH)) {
  F('retail_booth_' + k, [1.75, 1.25, 0.95, 'low'], null, (g, lod) => {                      // two benches facing each other across a table, end against the wall
    for (const s of [-1, 1]) { g.box('cloth', s * 0.62 - 0.25, 0.1, -0.62, s * 0.62 + 0.25, 0.46, 0.6, { color: col }); g.box('cloth', s > 0 ? 0.77 : -0.87, 0.46, -0.62, s > 0 ? 0.87 : -0.77, 0.95, 0.6, { color: col });
      g.box('plastic', s * 0.62 - 0.25, 0, -0.6, s * 0.62 + 0.25, 0.1, 0.58, { color: BLK }); }
    g.box('wood', -0.35, 0.72, -0.62, 0.35, 0.75, 0.45, { color: [0.85, 0.82, 0.78] }); g.box('steel', -0.03, 0, 0.3, 0.03, 0.72, 0.36, { color: BLK });
  });
  F('retail_sofa_' + k, [1.6, 1.45, 0.95, 'low'], null, (g, lod) => {                      // banquette on the wall, table, two chairs
    g.box('cloth', -0.8, 0.1, -0.72, 0.8, 0.46, -0.25, { color: col }); g.box('cloth', -0.8, 0.46, -0.72, 0.8, 0.95, -0.6, { color: col });
    g.push(M.translate(0, 0, 0.05)); tableTop(g, 0.7, 0.6, [0.88, 0.85, 0.8], lod); g.pop();
    for (const x of [-0.3, 0.3]) seat(g, x, 0.52, -1, lod, [0.91, 0.86, 0.8], [0.4, 0.3, 0.2]);
  });
}
F('retail_bar_black', [1.5, 0.8, 0.95, 'low'], null, (g, lod) => {                          // high counter shelf with three stools (along a window)
  g.box('wood', -0.75, 1.05, -0.4, 0.75, 1.09, -0.05, { color: [0.62, 0.45, 0.3] }); for (const x of [-0.7, 0.66]) g.box('steel', x, 0, -0.38, x + 0.04, 1.05, -0.1, { color: BLK });
  for (const x of [-0.5, 0, 0.5]) { g.cyl('plastic', x, 0.2, 0.72, 0.76, 0.18, 0.18, { seg: 8, caps: 't', color: BLK }); g.cyl('steel', x, 0.2, 0, 0.72, 0.02, 0.02, { seg: 4, color: BLK }); }
});

// ------------------------------------------------------------------------------------------------ room programmes
// [item, mode, min, max, chance] (furnish.js). One set per trade and look; names retail_<trade>_<zone>[_<look>]
const P = (name, list) => defProgram(name, list.filter((r) => r[0].split('|').some((n) => FURN[n.split('@')[0]]) || ['counter', 'shelf', 'gondola', 'desk', 'cabinet', 'toilet', 'basin', 'table_set', 'pallet', 'office'].includes(r[0])));
P('retail_wc', [['toilet', 'low', 1, 1, 1], ['basin', 'low', 1, 1, 1]]);
P('retail_staff', [['retail_locker', 'wall', 1, 3, 1], ['table_set', 'free', 0, 1, 0.6]]);
P('retail_store', [['retail_shelf_steel', 'wall', 1, 6, 1], ['retail_chest_freezer', 'low', 0, 1, 0.4], ['pallet', 'free', 0, 1, 0.4]]);
P('retail_store_food', [['retail_shelf_steel', 'wall', 1, 6, 1], ['retail_fridge2', 'wall', 0, 1, 0.5], ['retail_chest_freezer', 'low', 1, 2, 0.8], ['pallet', 'free', 0, 1, 0.4]]);
P('retail_office', [['desk', 'grid', 1, 4, 1], ['cabinet', 'wall', 1, 3, 0.8], ['retail_safe', 'wall', 0, 1, 0.3]]);
P('retail_vault', [['retail_safe', 'wall', 1, 4, 1], ['cabinet', 'wall', 1, 2, 0.7]]);
const KITCHEN = {
  ff: [['retail_fryer', 'wall', 1, 3, 1], ['retail_griddle', 'wall', 1, 1, 0.8], ['retail_prep', 'low', 1, 2, 1], ['retail_fridge2', 'wall', 1, 2, 1], ['retail_sink2', 'low', 1, 1, 0.9], ['retail_chest_freezer', 'low', 0, 1, 0.6], ['retail_shelf_steel', 'wall', 0, 2, 0.6]],
  lavash: [['retail_prep', 'low', 1, 3, 1], ['retail_fridge2', 'wall', 1, 2, 1], ['retail_fryer', 'wall', 1, 1, 0.8], ['retail_sink2', 'low', 1, 1, 0.9], ['retail_griddle', 'wall', 0, 1, 0.6], ['retail_shelf_steel', 'wall', 0, 2, 0.6]],
  pizza: [['retail_prep', 'low', 1, 2, 1], ['retail_fridge2', 'wall', 1, 2, 1], ['retail_combi', 'wall', 0, 1, 0.5], ['retail_sink2', 'low', 1, 1, 0.9], ['retail_shelf_steel', 'wall', 1, 2, 0.8]],
  bakery: [['retail_deck_oven', 'wall', 1, 2, 1], ['retail_mixer', 'wall', 1, 1, 0.9], ['retail_trolley', 'wall', 1, 3, 1], ['retail_prep', 'low', 1, 2, 1], ['retail_fridge2', 'wall', 1, 1, 0.9], ['retail_sink2', 'low', 1, 1, 0.8]],
  cafe: [['retail_combi', 'wall', 1, 1, 0.9], ['retail_griddle', 'wall', 1, 1, 0.8], ['retail_fryer', 'wall', 0, 1, 0.6], ['retail_prep', 'low', 1, 3, 1], ['retail_fridge2', 'wall', 1, 2, 1], ['retail_sink2', 'low', 1, 1, 0.9], ['retail_shelf_steel', 'wall', 0, 2, 0.6]],
  toy: [['retail_combi', 'wall', 1, 2, 1], ['retail_griddle', 'wall', 1, 2, 0.9], ['retail_prep', 'grid', 2, 4, 1], ['retail_fridge2', 'wall', 2, 3, 1], ['retail_sink2', 'low', 1, 2, 1], ['retail_shelf_steel', 'wall', 1, 3, 0.8]],
};
for (const [k, list] of Object.entries(KITCHEN)) P('retail_kitchen_' + k, list);
const SERVE = {
  ff: [['retail_holding', 'wall', 1, 2, 1], ['retail_soda', 'wall', 1, 1, 1], ['retail_fryer', 'wall', 0, 2, 0.6], ['retail_cooler', 'wall', 0, 1, 0.5]],
  lavash: [['retail_doner', 'wall', 1, 2, 1], ['retail_griddle', 'wall', 1, 1, 0.8], ['retail_soda', 'wall', 1, 1, 0.9], ['retail_cooler', 'wall', 0, 1, 0.6]],
  pizza: [['retail_pizza_oven', 'wall', 1, 1, 1], ['retail_prep', 'low', 1, 1, 0.8], ['retail_soda', 'wall', 1, 1, 0.8], ['retail_cooler', 'wall', 0, 1, 0.5]],
  bakery: [['retail_coffee', 'wall', 1, 1, 1], ['retail_bread_rack', 'wall', 1, 2, 1], ['retail_cooler', 'wall', 1, 2, 0.8]],
  cafe: [['retail_coffee', 'wall', 1, 1, 1], ['retail_cooler', 'wall', 1, 1, 0.8], ['retail_shelf_steel', 'wall', 0, 1, 0.4]],
  pharm: [['retail_med_wall', 'wall', 2, 8, 1]],
  groc: [['retail_till_rack', 'wall', 1, 1, 1], ['shelf', 'wall', 1, 6, 1], ['retail_cooler', 'wall', 0, 1, 0.5]],
  bank: [['desk', 'grid', 1, 6, 1], ['cabinet', 'wall', 1, 3, 0.8]],
};
for (const [k, list] of Object.entries(SERVE)) P('retail_serve_' + k, list);
// customer rooms depend on the look's colours
const DINE = (lk, kind) => {
  const L = LOOK[lk], ch = L.chairs, bo = L.booth;
  if (kind === 'bakery') return [['retail_cake_case', 'free', 0, 1, 0.5], ['retail_sofa_' + bo, 'low', 1, 3, 0.7], ['retail_round2_' + ch, 'grid', 2, 10, 1]];
  if (kind === 'cafe') return [['retail_sofa_' + bo, 'low', 1, 4, 0.8], ['retail_t4_' + ch, 'grid', 2, 12, 1], ['retail_t2_' + ch, 'grid', 0, 4, 0.5]];
  if (kind === 'toy') return [['retail_stage', 'wall', 1, 1, 1], ['retail_round10', 'grid', 3, 30, 1]];
  if (kind === 'upper') return [['retail_booth_' + bo, 'low', 1, 4, 0.7], ['retail_t4_' + ch, 'grid', 2, 12, 1], ['retail_t2_' + ch, 'grid', 0, 4, 0.5]];
  return [['retail_booth_' + bo, 'low', 1, 4, 0.85], ['retail_bar_black', 'low', 0, 2, 0.4], ['retail_t4_' + ch, 'grid', 1, 10, 1], ['retail_t2_' + ch, 'grid', 0, 4, 0.6], ['retail_cooler', 'wall', 0, 1, 0.3]];
};
for (const lk of Object.keys(LOOK)) for (const kd of ['ff', 'bakery', 'cafe', 'toy', 'upper']) P('retail_dine_' + kd + '_' + lk, DINE(lk, kd));
P('retail_sales_pharm', [['retail_med_wall', 'wall', 1, 4, 0.9], ['retail_bench', 'low', 0, 1, 0.4], ['retail_cooler', 'wall', 0, 1, 0.3]]);
P('retail_sales_groc', [['retail_cooler', 'wall', 1, 3, 1], ['shelf', 'wall', 1, 6, 1], ['retail_chest_freezer', 'low', 0, 1, 0.7], ['retail_produce', 'low', 0, 2, 0.6], ['gondola', 'grid', 0, 8, 0.8]]);
P('retail_sales_groc_self', [['counter', 'free', 1, 1, 1], ['retail_cooler', 'wall', 1, 3, 1], ['shelf', 'wall', 2, 8, 1], ['retail_chest_freezer', 'low', 0, 1, 0.7], ['retail_produce', 'low', 0, 2, 0.6], ['gondola', 'grid', 1, 12, 0.9]]);
P('retail_sales_phone', [['counter', 'free', 1, 1, 1], ['retail_phone_wall', 'wall', 2, 6, 1], ['retail_phone_table', 'grid', 1, 4, 0.9]]);
P('retail_sales_elec', [['counter', 'free', 1, 1, 1], ['retail_phone_wall', 'wall', 1, 6, 1], ['retail_tv_rack', 'grid', 1, 10, 1], ['retail_phone_table', 'grid', 0, 3, 0.6]]);
P('retail_sales_shop', [['counter', 'free', 1, 1, 1], ['shelf', 'wall', 2, 8, 1], ['gondola', 'grid', 1, 10, 0.9]]);
P('retail_hall_bank', [['retail_bench', 'low', 1, 3, 1], ['retail_atm', 'wall', 1, 2, 0.9], ['retail_sofa_green', 'low', 0, 1, 0.3]]);
P('retail_kiosk_groc', [['retail_till_rack', 'wall', 1, 1, 0.8], ['retail_cooler', 'wall', 1, 1, 0.8], ['shelf', 'wall', 0, 2, 0.8]]);
P('retail_kiosk_food', [['retail_doner', 'wall', 0, 1, 0.5], ['retail_griddle', 'wall', 0, 1, 0.6], ['retail_cooler', 'wall', 1, 1, 0.9], ['retail_prep', 'low', 0, 1, 0.6]]);
// single-room shop units (ground floors of apartment blocks, which leave the trade to this family): weights from the research counts
P('retail_unit_pharm', [['counter', 'free', 1, 1, 1], ['retail_med_wall', 'wall', 2, 6, 1], ['retail_bench', 'low', 0, 1, 0.3]]);
P('retail_unit_groc', [['counter', 'free', 1, 1, 1], ['retail_cooler', 'wall', 1, 2, 1], ['shelf', 'wall', 2, 6, 1], ['retail_till_rack', 'wall', 0, 1, 0.5], ['retail_chest_freezer', 'low', 0, 1, 0.6], ['gondola', 'grid', 0, 4, 0.6]]);
P('retail_unit_phone', [['counter', 'free', 1, 1, 1], ['retail_phone_wall', 'wall', 2, 5, 1], ['retail_phone_table', 'grid', 0, 2, 0.7]]);
P('retail_unit_cafe', [['counter', 'free', 1, 1, 1], ['retail_cooler', 'wall', 1, 1, 0.8], ['retail_coffee', 'wall', 0, 1, 0.6], ['retail_t4_white', 'grid', 1, 6, 1], ['retail_booth_red', 'low', 0, 2, 0.5]]);
P('retail_unit_bakery', [['retail_cake_case', 'free', 1, 2, 1], ['retail_bread_rack', 'wall', 1, 2, 1], ['retail_coffee', 'wall', 0, 1, 0.6], ['retail_round2_wood', 'grid', 0, 4, 0.7]]);
P('retail_unit_pickup', [['retail_pickup_desk|retail_pickup_desk_s|retail_pickup_desk_s@wall', 'free', 1, 1, 1], ['retail_parcel_shelf', 'wall', 2, 8, 1], ['retail_fitting', 'wall', 0, 1, 0.5], ['retail_bench', 'low', 0, 1, 0.4]]);
P('retail_sales_pickup', [['retail_pickup_desk|retail_pickup_desk_s|retail_pickup_desk_s@wall', 'free', 1, 1, 1], ['retail_fitting', 'wall', 0, 2, 0.8], ['retail_bench', 'low', 0, 1, 0.6], ['retail_parcel_shelf', 'wall', 0, 3, 0.6]]);
P('retail_store_pickup', [['retail_parcel_shelf', 'wall', 2, 14, 1], ['pallet', 'free', 0, 1, 0.3]]);
P('retail_unit_bank', [['retail_atm', 'wall', 1, 2, 1], ['desk', 'grid', 1, 4, 1], ['retail_bench', 'low', 0, 2, 0.6], ['cabinet', 'wall', 0, 2, 0.5]]);
const UNIT_POI = { outpost: 'pickup', pharmacy: 'pharm', chemist: 'pharm', convenience: 'groc', supermarket: 'groc', kiosk: 'groc', mobile_phone: 'phone', electronics: 'phone', cafe: 'cafe', fast_food: 'cafe', restaurant: 'cafe', ice_cream: 'cafe', bakery: 'bakery', pastry: 'bakery', confectionery: 'bakery', bank: 'bank' };
const UNIT_W = [['pharm', 3], ['groc', 4], ['phone', 1.5], ['cafe', 2], ['bakery', 1], ['bank', 1]];
P('retail_unit_sapi', [['retail_cake_case', 'free', 1, 2, 1], ['retail_bread_rack', 'wall', 1, 2, 1], ['retail_coffee', 'wall', 1, 1, 0.8], ['retail_round2_cream', 'grid', 1, 6, 0.9], ['retail_sofa_camel', 'low', 0, 2, 0.6]]);
P('retail_unit_savatcha', [['counter', 'free', 1, 2, 1], ['retail_cooler', 'wall', 2, 6, 1], ['shelf', 'wall', 2, 10, 1], ['gondola', 'grid', 1, 10, 1], ['retail_produce', 'low', 0, 3, 0.8], ['retail_chest_freezer', 'low', 0, 2, 0.7]]);
// fast-food chain units: their kitchen line, a counter, tables and booths in the chain's colours
for (const [look, line] of [['yevos', 'retail_doner'], ['qoratepa', 'retail_doner'], ['barakalla', 'retail_pizza_oven'], ['feedtepa', 'retail_holding'], ['maksyol', 'retail_holding'], ['loothere', 'retail_holding']]) {
  const L = LOOK[look]; P('retail_unit_' + look, [[line, 'wall', 1, 1, 1], ['retail_soda', 'wall', 1, 1, 0.9], ['counter', 'free', 1, 1, 1], ['retail_t4_' + L.chairs, 'grid', 1, 6, 1], ['retail_booth_' + L.booth, 'low', 0, 2, 0.6]]);
}
P('retail_unit_kefsi', [['retail_holding', 'wall', 1, 1, 1], ['retail_soda', 'wall', 1, 1, 0.9], ['counter', 'free', 1, 1, 1], ['retail_t4_white', 'grid', 1, 6, 1], ['retail_booth_red', 'low', 0, 2, 0.6]]);

// ------------------------------------------------------------------------------------------------ tenants
// Places mapped in an apartment block (spec.pois: [tag, name, chain, i, j], s8buildings.go) take its ground-floor shop units
// (owner, 2026-12-02). Rules: chains first, Safia before Korzinka before Uzum before KFC, then the rest in map order; each takes
// the free unit nearest the cell it is mapped in, so a later one moves to the next unit when the nearest is taken. Korzinka (the
// small "mahalla" format) joins neighbouring units up to ~140 m2. A chain's unit gets a glass front in its colours with a fascia,
// its sign and steps up to the door (the block's ground floor is raised); Safia glazes every outside edge of its unit. Ordinary
// places keep the family's shopfront and get their trade's furniture. The front of a building with a chain faces the biggest road
// near it (s8buildings.go), and the shop units are on the front.
const TENANT_PRIO = { safia: 0, korzinka: 1, havas: 1, uzum: 2, kfc: 3, look: 3, evos: 4, oqtepa: 4, bellissimo: 4, feedup: 4, maxway: 4 };
const CHAIN_PROG = { safia: 'retail_unit_sapi', korzinka: 'retail_unit_savatcha', uzum: 'retail_unit_pickup', kfc: 'retail_unit_kefsi', havas: 'retail_unit_savatcha',
  look: 'retail_unit_loothere', evos: 'retail_unit_yevos', oqtepa: 'retail_unit_qoratepa', bellissimo: 'retail_unit_barakalla', feedup: 'retail_unit_feedtepa', maxway: 'retail_unit_maksyol' };
const SHOPISH = /_shop|shutter|retail_glass|retail_door/;
const ATT_SHOP = /fascia|awning|canopy|shut|sign|board|porch|steps|visor|cross/;      // the family's shop dressing on edges a chain glazes
// cell inside the building next to cell t of a wall [i, j, axis, face] (face > 0: inside is below / left of the edge)
const wallCell = (w, t) => { const [i, j, ax, face] = w; return ax === 0 ? [i + t, face > 0 ? j - 1 : j] : [face > 0 ? i - 1 : i, j + t]; };
function tenantsOf(bp, spec) {
  if (spec.struct !== 'BLOCK' || !spec.pois || !spec.pois.length || !bp.levels) return;
  const k0 = bp.basement ? 1 : 0, L = allLevels(bp)[k0]; if (!L) return;
  const nx = bp.nx, rm = levelRooms(bp, k0), idOf = (i, j) => (i >= 0 && j >= 0 && i < nx && j < bp.nz ? rm.id[i + j * nx] : -1);
  const units = new Map();          // room id -> { cells: Set }
  for (const w of L.walls) { if (!w[3]) continue; const P = PIECES[w[4]]; if (!P || !SHOPISH.test(P.name || w[4])) continue;
    for (let t = 0; t < Math.max(1, P.cells || 1); t++) { const [i, j] = wallCell(w, t), r = idOf(i, j); if (r < 0 || rm.rooms[r].stair || rm.rooms[r].cells.length < 2) continue; if (!units.has(r)) units.set(r, { cells: new Set(rm.rooms[r].cells) }); } }
  // a passage one cell wide (straight or bent) is no shop unit: nothing fits in it. A unit needs a 2 x 2 block of floor.
  for (const [r] of [...units]) { const cs = new Set(rm.rooms[r].cells);
    if (![...cs].some((c) => c % nx < nx - 1 && cs.has(c + 1) && cs.has(c + nx) && cs.has(c + nx + 1))) units.delete(r); }
  // a room with the block's own entrance door is its stair hall / corridor, not a shop unit
  for (const w of L.walls) { if (!w[3]) continue; const P = PIECES[w[4]]; if (!P || P.open !== 'door' || /_shop|retail|shutter/.test(w[4])) continue;
    for (let t = 0; t < Math.max(1, P.cells || 1); t++) { const [i, j] = wallCell(w, t), r = idOf(i, j); if (r >= 0) units.delete(r); } }
  if (!units.size) return;
  const list = spec.pois.map((p, q) => ({ tag: p[0], chain: p[2] || '', i: p[3], j: p[4], q })).filter((p) => CHAIN_PROG[p.chain] || UNIT_POI[p.tag])
    .sort((a, b) => (TENANT_PRIO[a.chain] ?? 9) - (TENANT_PRIO[b.chain] ?? 9) || a.q - b.q);
  const free = new Set(units.keys()), near = (u, p) => { let d = 1e9; for (const c of u.cells) { const ci = c % nx, cj = (c - ci) / nx; d = Math.min(d, (ci - p.i) ** 2 + (cj - p.j) ** 2); } return Number.isFinite(d) ? d : 0; };
  const out = [];
  for (const p of list) {
    if (!free.size) break;
    const pick = [...free].sort((a, b) => near(units.get(a), p) - near(units.get(b), p) || a - b)[0]; free.delete(pick);
    const cells = new Set(units.get(pick).cells);
    if (p.chain === 'korzinka') {        // the mahalla format: neighbouring free units joined into one hall (partitions between them go)
      for (let n = 0; n < 3 && cells.size * CELL * CELL < 140; n++) {
        const adj = [...free].filter((r) => [...units.get(r).cells].some((c) => { const i = c % nx, j = (c - i) / nx; return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => cells.has(i + a + (j + b) * nx) && i + a >= 0 && i + a < nx); }));
        if (!adj.length) break; const r = adj.sort((a, b) => near(units.get(a), p) - near(units.get(b), p))[0]; free.delete(r); for (const c of units.get(r).cells) cells.add(c);
      }
      L.walls = L.walls.filter((w) => { if (w[3]) return true; const n = Math.max(1, (PIECES[w[4]] && PIECES[w[4]].cells) || 1);
        for (let t = 0; t < n; t++) { const a = w[2] === 0 ? [w[0] + t, w[1] - 1] : [w[0] - 1, w[1] + t], b = w[2] === 0 ? [w[0] + t, w[1]] : [w[0], w[1] + t];
          if (cells.has(a[0] + a[1] * nx) && cells.has(b[0] + b[1] * nx)) return false; } return true; });
    }
    const look = CHAIN_LOOK[p.chain];
    out.push({ cells, prog: CHAIN_PROG[p.chain] || 'retail_unit_' + UNIT_POI[p.tag], look, chain: p.chain });
    if (look) shopfront(bp, L, cells, LOOK[look], p.chain === 'safia');
  }
  bp._rooms = undefined; bp.tenants = out;
}
// a chain's glass front on the outside edges of its unit: shopfront edges (all outside edges for Safia), a door, fascia, sign, steps
function shopfront(bp, L, cells, L0, all) {
  const nx = bp.nx, keep = [], edges = [], plain = [];   // plain: our unit's outside wall cells that stay wall (they carry the fascia too)
  for (const w of L.walls) {
    const P = PIECES[w[4]], n = Math.max(1, (P && P.cells) || 1); let ours = false;
    if (w[3]) for (let t = 0; t < n; t++) { const [i, j] = wallCell(w, t); if (cells.has(i + j * nx)) ours = true; }
    const door = P && P.open === 'door';
    if (!ours || !(all || SHOPISH.test(w[4])) || (door && !/_shop|retail/.test(w[4]))) { keep.push(w);       // the block's own entrances stay
      if (ours && !door) for (let t = 0; t < n; t++) plain.push({ i: w[2] === 0 ? w[0] + t : w[0], j: w[2] === 1 ? w[1] + t : w[1], ax: w[2], face: w[3] }); continue; }
    for (let t = 0; t < n; t++) edges.push({ i: w[2] === 0 ? w[0] + t : w[0], j: w[2] === 1 ? w[1] + t : w[1], ax: w[2], face: w[3], door: door && t === 0 });
  }
  if (!edges.length) return;
  L.walls = keep;
  const key = (e) => e.ax + ':' + e.face + ':' + (e.ax === 0 ? e.j : e.i);
  const onLine = (p) => edges.some((e) => e.ax === p.ax && e.face === p.face && (e.ax ? e.i === p.i : e.j === p.j));
  const fas = [...edges, ...plain.filter(onLine)];     // fascia edges: the glazed ones and plain wall cells on the same facade lines
  const lines = new Map(); for (const e of fas) { const k = key(e); if (!lines.has(k)) lines.set(k, []); lines.get(k).push(e); }
  // runs: consecutive edges of one facade line (a unit can sit on both sides of another shop: two runs, each with its fascia)
  const runs = new Map(); let rn = 0;
  for (const line of lines.values()) { line.sort((a, b) => (a.ax ? a.j - b.j : a.i - b.i)); let cur = null, last = -9;
    for (const e of line) { const p = e.ax ? e.j : e.i; if (!cur || p !== last + 1) runs.set(rn++, cur = []); cur.push(e); last = p; } }
  let doorE = edges.find((e) => e.door);
  if (!doorE) { const front = [...runs.values()].sort((a, b) => (b[0].ax === 0 && b[0].face > 0) - (a[0].ax === 0 && a[0].face > 0) || b.length - a.length)[0]; front.sort((a, b) => (a.ax ? a.j - b.j : a.i - b.i)); doorE = front[Math.floor(front.length / 2)]; }
  const frame = C([0x1a1a1a, 0x2b2b2e, 0x3b3632].includes(L0.fascia) ? 0x1a1a1a : 0x3a3d42), sapi = L0.sign === 'Sapi', kefsi = L0.sign === 'KEFSI';
  // Sapi: black frames, a yellow frosted band across the glass; KEFSI: a red door frame (after street photos, owner 2026-12-03)
  for (const e of edges) L.walls.push([e.i, e.j, e.ax, e.face, e === doorE ? 'retail_door' : 'retail_glass', null, { frame: kefsi && e === doorE ? C(0xc8102e) : frame, ...(sapi && e !== doorE ? { vinyl: C(0xe9b43a) } : {}) }]);
  L.att = (L.att || []).filter((a) => !(ATT_SHOP.test(a[4]) && fas.some((e) => e.i === a[0] && e.j === a[1] && e.ax === a[2])));
  // a neighbour's sign wider than its own cell would run in behind our fascia: keep it inside its cell
  for (const a of L.att) { if (!ATT_SHOP.test(a[4]) || !a[5] || a[5].sign == null) continue;
    if (!fas.some((e) => e.ax === a[2] && e.face === a[3] && (e.ax ? e.i === a[0] && Math.abs(e.j - a[1]) <= 2 : e.j === a[1] && Math.abs(e.i - a[0]) <= 2))) continue;
    a[5] = { ...a[5], half: 0.7, ...(a[5].a != null ? { a: Math.max(0.05, a[5].a), b: Math.min(CELL - 0.05, a[5].b) } : {}) }; }
  for (const run of runs.values()) {
    run.sort((a, b) => (a.ax ? a.j - b.j : a.i - b.i)); const n = run.length, mid = Math.floor((n - 1) / 2), w = Math.min(3.4, n % 2 ? n * CELL - 0.4 : (n - 1) * CELL - 0.2);   // centred on the middle cell, inside the run
    // a long run repeats its sign about every 15 m (one 3.4 m sign is lost on a 40 m band)
    const k = n >= 14 && L0.sign !== 'KEFSI' ? Math.round(n / 10) : 1, at = new Set(k > 1 ? Array.from({ length: k }, (_, t) => Math.floor((t + 0.5) * n / k)) : [mid]);
    run.forEach((e, q) => { const opt = { col: L0.fascia, ends: (q === 0 ? 'l' : '') + (q === n - 1 ? 'r' : ''), fh: 1.0 };
      if (at.has(q)) Object.assign(opt, n >= 2 ? { sign: L0.sign, a: CELL / 2 - w / 2, b: CELL / 2 + w / 2 } : { sign: L0.sign, a: 0.1, b: CELL - 0.1 });   // centred on the middle cell (either way round)
      if (L0.sign === 'KEFSI' && n >= 3 && q === n - 1 - (n >= 5 ? 1 : 0) && !runs.badge) { opt.badge = 'band'; runs.badge = true; }   // one badge, near the run's end
      L.att.push([e.i, e.j, e.ax, e.face, 'retail_fascia', opt]); });
  }
  L.att.push([doorE.i, doorE.j, doorE.ax, doorE.face, 'retail_steps', { land: 1.2 }]);
}
GEN_HOOKS.after.push((bp, spec) => { try { tenantsOf(bp, spec); } catch (e) { bp.tenants = undefined; } });

// shop units of a block: a tenant's unit gets its trade (above); without tenants the places mapped in the block (use.pois) take the
// first units, one each; the other units get a random trade
FURNISH_HOOKS.shopRoom = (bp, k, room, ri, use, si = ri) => {
  if (bp.tenants) { const t = bp.tenants.find((t) => room.cells.some((c) => t.cells.has(c))); if (t) return t.prog; }
  const pois = bp.tenants ? [] : ((use && use.pois) || []).filter((p) => UNIT_POI[Array.isArray(p) ? p[0] : p]);
  if (si < pois.length) { const p = pois[si]; return 'retail_unit_' + UNIT_POI[Array.isArray(p) ? p[0] : p]; }
  const R = RNG(((bp.seed >>> 0) * 7919 + k * 131 + ri * 977 + 17) >>> 0); let r = R() * UNIT_W.reduce((s, w) => s + w[1], 0);
  for (const [t, w] of UNIT_W) { r -= w; if (r <= 0) return 'retail_unit_' + t; } return 'retail_unit_groc';
};

// ------------------------------------------------------------------------------------------------ plan helpers
// Footprint analysis: jf[i] = frontmost (street side, highest j) cell of column i, dep[i] = contiguous depth from it (-1: empty)
function analyse(spec) {
  const { nx, nz, mask } = spec; const at = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx] ? 1 : 0);
  const jf = new Int32Array(nx).fill(-1), dep = new Int32Array(nx);
  for (let i = 0; i < nx; i++) { for (let j = nz - 1; j >= 0; j--) if (at(i, j)) { jf[i] = j; break; } if (jf[i] >= 0) { let d = 0; while (at(i, jf[i] - d)) d++; dep[i] = d; } }
  let area = 0; for (const v of mask) area += v;
  return { nx, nz, at, jf, dep, area, dmax: Math.max(0, ...dep) };
}
const rectsOf = (nx, nz, m, base) => rects(nx, nz, Uint8Array.from(m, (v, c) => (v && base[c] ? 1 : 0)));
const edgeKey = (i, j, ax) => i + ',' + j + ',' + ax;
// edges between two cells: axis 0 edge (i, j) separates (i, j-1) and (i, j); axis 1 edge (i, j) separates (i-1, j) and (i, j)
function interiorEdges(A, inLevel) {
  const out = [];
  for (let j = 1; j < A.nz; j++) for (let i = 0; i < A.nx; i++) if (inLevel(i, j - 1) && inLevel(i, j)) out.push([i, j, 0, [i, j - 1], [i, j]]);
  for (let i = 1; i < A.nx; i++) for (let j = 0; j < A.nz; j++) if (inLevel(i - 1, j) && inLevel(i, j)) out.push([i, j, 1, [i - 1, j], [i, j]]);
  return out;
}
// reachability of one level: flood from `seeds` (cells) across edges with no wall or with a passable piece; then join every
// unreached region by turning one plain wall into a door (preferring walls toward staff rooms over the customer hall)
function connectLevel(L, A, inLevel, seeds, zoneOf) {
  for (let guard = 0; guard < 60; guard++) {
    const wmap = new Map(); for (const w of L.walls) wmap.set(edgeKey(w[0], w[1], w[2]), w);
    const pass = (i, j, ax) => { const w = wmap.get(edgeKey(i, j, ax)); if (!w) return true; const P = PIECES[w[4]]; return !P || P.open === 'door' || P.open === 'opening' || P.blocks === false; };
    const seen = new Uint8Array(A.nx * A.nz), q = [];
    for (const [i, j] of seeds) if (inLevel(i, j) && !seen[i + j * A.nx]) { seen[i + j * A.nx] = 1; q.push([i, j]); }
    while (q.length) { const [i, j] = q.pop();
      for (const [a, b, ei, ej, ax] of [[i + 1, j, i + 1, j, 1], [i - 1, j, i, j, 1], [i, j + 1, i, j + 1, 0], [i, j - 1, i, j, 0]]) {
        if (!inLevel(a, b) || seen[a + b * A.nx] || !pass(ei, ej, ax)) continue; seen[a + b * A.nx] = 1; q.push([a, b]); } }
    let best = null, bs = -1e9;
    for (const w of L.walls) { if (w[3] !== 0 || (w[4] !== 'wall' && w[4] !== 'retail_ctr' && w[4] !== 'retail_menuwall')) continue; const [i, j, ax] = w; const a = ax === 0 ? [i, j - 1] : [i - 1, j], b = [i, j];
      if (!inLevel(...a) || !inLevel(...b)) continue; const sa = seen[a[0] + a[1] * A.nx], sb = seen[b[0] + b[1] * A.nx]; if (sa === sb) continue;
      const other = sa ? b : a, from = sa ? a : b; const zf = zoneOf ? zoneOf(...from) : '', zo = zoneOf ? zoneOf(...other) : '';
      const s = (w[4] === 'retail_ctr' ? -20 : 0) + (zf[0] === 'C' && zo[0] !== 'W' ? -5 : 0) + (zf[0] === 'C' && zo[0] === 'W' ? 3 : 0) + (zf[0] === 'K' || zf[0] === 'S' ? 2 : 0) - Math.abs(ax === 0 ? i - A.nx / 2 : j - A.nz / 2) * 0.01;
      if (s > bs) { bs = s; best = w; } }
    if (!best) {                                                                         // a region with no inner wall to open: a back door
      const out = L.walls.find((w) => { if (w[3] === 0 || PIECES[w[4]]?.open) return false; const [i, j, ax, face] = w; const c = ax === 0 ? (face > 0 ? [i, j - 1] : [i, j]) : (face > 0 ? [i - 1, j] : [i, j]); return inLevel(...c) && !seen[c[0] + c[1] * A.nx]; });
      if (!out) return seen; out[4] = 'retail_service'; { const [i, j, ax, face] = out; seeds.push(ax === 0 ? (face > 0 ? [i, j - 1] : [i, j]) : (face > 0 ? [i - 1, j] : [i, j])); } continue;
    }
    if (best[4] === 'retail_ctr') { best[4] = 'retail_ctr_gap'; continue; }
    best[4] = 'door'; best[6] = null;
  }
}
// straight stair flight on level k: cells (landing, flight x len, arrival) all inside `ok(i, j)`; prefers runs along an outside wall
function findFlight(A, len, okLow, okHigh, avoid) {
  let best = null, bs = -1e9;
  for (let j = 0; j < A.nz; j++) for (let i = 0; i < A.nx; i++) for (const dir of [0, 1, 2, 3]) {
    const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0; let ok = true, wall = 0;
    for (let d = -1; d <= len && ok; d++) { const a = i + dx * d, b = j + dz * d; ok = d < len ? okLow(a, b) : okHigh(a, b);
      if (ok && avoid && d >= -1 && d < len && avoid.has(a + b * A.nx)) ok = false;
      if (ok && d >= 0 && d < len) { const sa = dx ? [a, b + 1] : [a + 1, b], sb = dx ? [a, b - 1] : [a - 1, b]; if (!A.at(...sa) || !A.at(...sb)) wall++; } }
    if (!ok) continue; const s = wall * 2 - (dz ? 0.5 : 0) - Math.abs(i - A.nx / 2) * 0.01;
    if (s > bs) { bs = s; best = [i, j, dir, len]; }
  }
  return best;
}
function placeFlight(bp, k, f) {
  const [i, j, dir, len] = f, dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
  bp.levels[k].stairs.push([i, j, dir, len]); for (let d = 0; d < len; d++) bp.levels[k + 1].floor[(i + dx * d) + (j + dz * d) * bp.nx] = 0;
  const cells = new Set(); for (let d = -1; d <= len; d++) cells.add((i + dx * d) + (j + dz * d) * bp.nx); return cells;
}

// ------------------------------------------------------------------------------------------------ trades
// zone layout per trade: front = share of depth for customers, serve = rows behind the counter, ctr = counter look,
// kitchen = kitchen programme, wc / staff / store rooms, upper = use of upper storeys
const TRADE = {
  fastfood: { looks: ['chicken', 'chicken', 'burger', 'burger2'], front: 0.55, serve: 2, ctr: 'ff', kitchen: 'ff', serveProg: 'ff', dine: 'ff', wc: true, staff: true, menu: true, upper: 'dine', glazeSides: true, minArea: 50 },
  lavash: { looks: ['lavash', 'lavash', 'doner'], front: 0.55, serve: 2, ctr: 'ff', kitchen: 'lavash', serveProg: 'lavash', dine: 'ff', wc: true, staff: true, menu: true, upper: 'dine', glazeSides: true, minArea: 30 },
  pizza: { looks: ['pizza', 'pizza2'], front: 0.55, serve: 2, ctr: 'ff', kitchen: 'pizza', serveProg: 'pizza', dine: 'ff', wc: true, staff: true, menu: true, upper: 'dine', glazeSides: true, minArea: 40 },
  bakery: { looks: ['bakery', 'bakery', 'bakery2'], front: 0.55, serve: 2, ctr: 'cake', kitchen: 'bakery', serveProg: 'bakery', dine: 'bakery', wc: true, staff: true, menu: false, upper: 'dine', glazeSides: true, minArea: 40 },
  cafe: { looks: ['cafe', 'resto', 'resto'], front: 0.62, serve: 1, ctr: 'bar', kitchen: 'cafe', serveProg: 'cafe', dine: 'cafe', wc: true, staff: true, menu: false, upper: 'dine', glazeSides: false, minArea: 60 },
  toy: { looks: ['toy', 'toy2'], front: 0.72, serve: 0, ctr: null, kitchen: 'toy', dine: 'toy', wc: true, staff: true, menu: false, upper: 'office', hall: 6.0, minArea: 500 },
  groc: { looks: ['groc', 'groc2', 'groc3', 'groc4'], front: 0.5, serve: 2, ctr: 'groc', serveProg: 'groc', sales: 'groc', wc: false, staff: false, store: true, upper: 'office', minArea: 12 },
  pharm: { looks: ['pharm', 'pharm', 'pharm2'], front: 0.45, serve: 2, ctr: 'pharm', serveProg: 'pharm', sales: 'pharm', wc: true, staff: false, store: true, upper: 'office', cross: true, minArea: 18 },
  phone: { looks: ['phone', 'phone2', 'elec'], front: 0.75, serve: 0, ctr: null, sales: 'phone', wc: false, staff: false, store: true, upper: 'office', glazeSides: true, minArea: 15 },
  shop: { looks: ['groc3', 'phone2', 'groc2'], front: 0.75, serve: 0, ctr: null, sales: 'shop', wc: false, staff: false, store: true, upper: 'office', minArea: 15 },
  pickup: { looks: ['pickup'], front: 0.5, serve: 0, ctr: null, sales: 'pickup', storeProg: 'retail_store_pickup', wc: false, staff: false, store: true, upper: 'office', minArea: 12 },
  bank: { looks: ['bank', 'bank2'], front: 0.42, serve: 3, ctr: 'bank', serveProg: 'bank', sales: 'bank', wc: true, staff: false, vault: true, store: false, upper: 'office', atm: true, minArea: 60 },
};

// One building of a trade. Returns a blueprint or null when the footprint does not suit.
function shopPlan(spec, tradeName, o = {}) {
  const A0 = analyse(spec), selfService = tradeName === 'groc' && A0.area * CELL * CELL > 70;    // bigger groceries are self-service minimarkets
  const tr = selfService ? { ...TRADE.groc, ctr: null, serve: 0, front: 0.78 } : TRADE[tradeName], A = A0, R = RNG((spec.seed * 2654435761 + 0x7e7a11) >>> 0), nx = A.nx, nz = A.nz;
  const area = A.area * CELL * CELL; if (area < tr.minArea || A.dmax < 2) return null;
  const lookName = o.look || R.pick(tr.looks), L0 = LOOK[lookName];
  const levels = Math.max(1, Math.min(spec.levels || 1, o.maxLevels || 4));
  const bp = newBlueprint(nx, nz, L0.style, levels, 3.0); bp.seed = spec.seed >>> 0; bp.base = o.base ?? (R.chance(0.5) ? 0.3 : 0.15); bp.roomHint = {}; bp.retail = { trade: tradeName, look: lookName };
  bp.levels[0].h = tr.hall || 4.5; for (let k = 0; k < levels; k++) bp.levels[k].floor.set(spec.mask);
  const zone = new Array(nx * nz).fill(null), Z = (i, j) => (A.at(i, j) ? zone[i + j * nx] || '' : '');
  // ---- zones by depth from the street
  let serve = tr.serve, dC = Math.max(2, Math.round(A.dmax * tr.front));
  const back = () => A.dmax - dC - serve;
  if (back() < 1 && serve > 1 && tr.kitchen) serve = 1;
  if (A.dmax - dC < serve + (tr.kitchen ? 1 : 0)) dC = Math.max(2, A.dmax - serve - (tr.kitchen ? 1 : 0));
  if (A.dmax - dC < serve) serve = Math.max(0, A.dmax - dC);
  const backCols = []; for (let i = 0; i < nx; i++) if (A.dep[i] > dC) backCols.push(i);
  // toilets: one or two columns at the end of the back strip (two rows deep), opening to the customers
  let wcCols = [];
  if (tr.wc && backCols.length >= 4 && A.dmax - dC >= 2) {
    const nW = backCols.length >= 7 ? 2 : 1, left = R.chance(0.5), cand = left ? backCols.slice(0, nW) : backCols.slice(-nW);
    if (cand.every((i, q) => q === 0 || Math.abs(i - cand[q - 1]) === 1) && cand.every((i) => A.dep[i] >= dC + 2)) wcCols = cand;
  }
  const rest = backCols.filter((i) => !wcCols.includes(i));
  const kRows = A.dmax - dC - serve;
  let storeCols = [];
  if ((tr.store || tr.kitchen) && kRows < 4 && rest.length >= 6) storeCols = wcCols.length && wcCols[0] === backCols[0] ? rest.slice(-2) : rest.slice(0, 2);
  for (let i = 0; i < nx; i++) { if (A.jf[i] < 0) continue;
    for (let j = 0; j < nz; j++) { if (!A.at(i, j)) continue; const d = A.jf[i] - j;
      let z;
      if (d >= A.dep[i]) z = 'T';                                                       // cells behind a gap in the column: store
      else if (A.dep[i] <= dC || d < dC) z = 'C';
      else if (wcCols.includes(i)) z = d < dC + 2 ? 'W' + wcCols.indexOf(i) : tr.staff ? 'F' : 'T';
      else if (d < dC + serve) z = 'S';
      else if (tr.vault && d >= dC + serve && storeCols.length === 0 && kRows >= 2 && d === A.dep[i] - 1 && i <= rest[Math.min(rest.length - 1, 2)]) z = 'V';
      else if (storeCols.includes(i) || (kRows >= 4 && d >= dC + serve + 3)) z = tr.kitchen || tr.store ? 'T' : 'O';
      else z = tr.kitchen ? 'K' : tr.vault ? 'O' : tr.store ? 'T' : 'C';
      zone[i + j * nx] = z; } }
  // a kitchen of fewer than four cells is not worth a partition: it becomes part of an open serving strip
  { let nk = 0; for (const z of zone) if (z === 'K') nk++; if (nk && nk < 4) for (let c = 0; c < zone.length; c++) if (zone[c] === 'K') zone[c] = serve ? 'S' : 'C'; }
  // a counter line needs at least two cells of counter: otherwise the serving strip joins the customers
  const ctrEdges = []; if (tr.ctr) for (let i = 0; i < nx; i++) for (let j = 1; j < nz; j++) if (Z(i, j) === 'C' && Z(i, j - 1) === 'S') ctrEdges.push([i, j]);
  if (tr.ctr && ctrEdges.length < 2) { for (let c = 0; c < zone.length; c++) if (zone[c] === 'S') zone[c] = 'C'; ctrEdges.length = 0; }
  // ---- ground floor walls
  const G = bp.levels[0], inG = (i, j) => A.at(i, j) === 1;
  const front = []; for (let i = 0; i < nx; i++) if (A.jf[i] >= 0) front.push(i);
  const runs = []; for (const i of front) { const r = runs[runs.length - 1]; if (r && r.j === A.jf[i] && r.i1 === i - 1) r.i1 = i; else runs.push({ j: A.jf[i], i0: i, i1: i }); }
  const main = runs.slice().sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0))[0];
  const doorCols = new Set(); { const n = main.i1 - main.i0 + 1, mid = Math.floor((main.i0 + main.i1 + (R.chance(0.5) ? 1 : 0)) / 2); doorCols.add(Math.min(main.i1, Math.max(main.i0, mid))); if (n >= 14) { doorCols.add(main.i0 + 1); } }
  const glazed = (i, j, side) => side === 'front' ? j - 1 === A.jf[i] && Z(i, j - 1) === 'C' : false;
  const svc = { done: false };
  const fasciaRuns = [];
  const pickG = (i, j, axis, face, side) => {
    const ci = axis === 1 ? (face > 0 ? i - 1 : i) : i, cj = axis === 0 ? (face > 0 ? j - 1 : j) : j, z = Z(ci, cj), zc = z[0];
    if (side === 'front' && glazed(i, j, side)) {
      if (doorCols.has(i) && j - 1 === main.j) return 'retail_door';
      return tradeName === 'toy' ? 'win_tall' : 'retail_glass';
    }
    if ((side === 'left' || side === 'right') && zc === 'C' && tr.glazeSides && A.jf[ci] - cj < 2 && A.dep[ci] > 2) return 'retail_glass';
    if (zc === 'W') return 'win_small';
    if (zc === 'C') return tradeName === 'toy' ? 'win_tall' : L0.style === 'retail_white' || L0.style === 'retail_dark' || L0.style === 'retail_glassbox' ? 'retail_panel' : R.chance(0.3) ? 'win' : 'wall';
    if (zc === 'S' && tradeName !== 'bank') return L0.style === 'retail_white' || L0.style === 'retail_dark' ? 'retail_panel' : 'wall';   // shelves behind the counter
    if (zc === 'O' || zc === 'S') return R.chance(0.4) ? 'win' : 'wall';
    return R.chance(0.2) ? 'win_small' : L0.style === 'retail_white' || L0.style === 'retail_dark' ? 'retail_panel' : 'wall';
  };
  for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) { const a = A.at(i, j - 1), b = A.at(i, j); if (a !== b) { const face = a ? 1 : -1; G.walls.push([i, j, 0, face, pickG(i, j, 0, face, face > 0 ? 'front' : 'back')]); } }
  for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) { const a = A.at(i - 1, j), b = A.at(i, j); if (a !== b) { const face = a ? 1 : -1; G.walls.push([i, j, 1, face, pickG(i, j, 1, face, face > 0 ? 'right' : 'left')]); } }
  // service door: an outside edge of the kitchen / store / staff room, the back first
  { const cands = []; for (const w of G.walls) { if (w[3] === 0) continue; const [i, j, ax, face] = w; const ci = ax === 1 ? (face > 0 ? i - 1 : i) : i, cj = ax === 0 ? (face > 0 ? j - 1 : j) : j; const zc = Z(ci, cj)[0];
      if (!'KTFSOV'.includes(zc) || zc === 'V') continue; const s = (ax === 0 && face < 0 ? 3 : 1) + (zc === 'K' ? 2 : zc === 'T' ? 1.5 : zc === 'F' ? 1 : 0) + R() * 0.5; cands.push([s, w]); }
    cands.sort((a, b) => b[0] - a[0]); if (cands.length) { cands[0][1][4] = 'retail_service'; svc.done = true; } }
  // interior partitions between zones
  const pairs = new Map();
  for (const [i, j, ax, a, b] of interiorEdges(A, inG)) {
    const za = Z(...a), zb = Z(...b); if (za === zb) continue;
    if (ax === 0 && za === 'S' && zb === 'C') continue;                                   // counter line, below
    const key = [za, zb].sort().join('|'); if (!pairs.has(key)) pairs.set(key, []); pairs.get(key).push([i, j, ax, za, zb]);
    G.walls.push([i, j, ax, 0, ax === 0 && za === 'K' && zb === 'S' && tr.menu ? 'retail_menuwall' : 'wall', null, ax === 0 && za === 'K' && zb === 'S' ? { menu: L0.menu, wood: lookName === 'chicken' } : null]);
  }
  const wallAt = (i, j, ax) => G.walls.find((w) => w[3] === 0 && w[0] === i && w[1] === j && w[2] === ax);
  // the counter: pieces along every customer / serving edge, a lift flap at one end
  if (ctrEdges.length) {
    ctrEdges.sort((a, b) => a[0] - b[0]);
    const gapAt = wcCols.length && wcCols[0] < ctrEdges[0][0] ? 0 : ctrEdges.length - 1;
    ctrEdges.forEach(([i, j], q) => {
      const prev = ctrEdges[q - 1], next = ctrEdges[q + 1];
      const opt = { look: tr.ctr, col: L0.ctr, top: L0.top, accent: L0.accent, till: q % 2 === 1 && q !== gapAt, capL: !prev || prev[0] !== i - 1 || q - 1 === gapAt, capR: !next || next[0] !== i + 1 || q + 1 === gapAt };
      G.walls.push([i, j, 0, 0, q === gapAt ? 'retail_ctr_gap' : 'retail_ctr', null, opt]);
    });
    // queue space in front of the counter stays clear
    G.clear = new Set(ctrEdges.map(([i, j]) => i + j * nx));
  }
  // doors: one per zone pair (toilets: one per cubicle, from the customers), kitchen hatch beside the door to the serving strip
  const door = (list, prefer) => { if (!list.length) return null; const l = list.slice().sort((a, b) => (prefer ? prefer(a) - prefer(b) : 0)); const e = l[Math.floor(l.length / 2)]; const w = wallAt(e[0], e[1], e[2]); if (w) { w[4] = 'door'; w[6] = null; } return e; };
  for (const [key, list] of pairs) {
    const [a, b] = key.split('|'); const has = (x) => a[0] === x || b[0] === x, both = (x, y) => (a[0] === x && b[0] === y) || (a[0] === y && b[0] === x);
    if (has('W')) { if (both('C', 'W')) door(list.filter((e) => e[2] === 0)); continue; }       // cubicles: only toward the customers
    if (both('C', 'K') || both('C', 'O') || both('C', 'T') || both('C', 'F') || both('C', 'V')) { if (tradeName === 'toy' && both('C', 'K')) { door(list); const p = list.filter((e) => e[2] === 0); if (p.length >= 4) { const e = p[Math.floor(p.length / 4)]; const w = wallAt(e[0], e[1], e[2]); if (w && w[4] === 'wall') w[4] = 'door'; } } else if (!both('C', 'T') || !tr.kitchen) door(list); continue; }
    if (both('K', 'S')) { const e = door(list.filter((x) => x[2] === 0).length ? list.filter((x) => x[2] === 0) : list, (x) => -x[0]);
      const p = list.filter((x) => x[2] === 0 && (!e || Math.abs(x[0] - e[0]) >= 2)); if (p.length) { const x = p[Math.floor(p.length / 2)]; const w = wallAt(x[0], x[1], x[2]); if (w) { w[4] = 'retail_pass'; w[6] = null; } } continue; }
    if (both('S', 'V')) continue;                                                       // the vault opens from the back office only
    door(list);
  }
  // reachability: customers from the street door, staff zones through the service door / counter flap
  const seeds = []; for (const w of G.walls) { if (w[3] === 0) continue; const P = PIECES[w[4]]; if (!P || (P.open !== 'door' && P.open !== 'opening')) continue; const [i, j, ax, face] = w; seeds.push(ax === 0 ? (face > 0 ? [i, j - 1] : [i, j]) : (face > 0 ? [i - 1, j] : [i, j])); }
  connectLevel(G, A, inG, seeds, Z);
  // ---- room programmes
  const dineProg = tr.dine ? 'retail_dine_' + tr.dine + '_' + lookName : 'retail_sales_' + tr.sales + (tr.sales === 'groc' && !ctrEdges.length ? '_self' : '') + (tr.sales === 'phone' && lookName === 'elec' ? '' : '');
  const progOf = { C: tr.sales === 'phone' && lookName === 'elec' ? 'retail_sales_elec' : tr.sales === 'bank' ? 'retail_hall_bank' : dineProg, S: tr.serveProg ? 'retail_serve_' + tr.serveProg : null, K: tr.kitchen ? 'retail_kitchen_' + tr.kitchen : null,
    T: tr.storeProg || (tr.kitchen ? 'retail_store_food' : 'retail_store'), W: 'retail_wc', F: 'retail_staff', O: 'retail_office', V: 'retail_vault' };
  for (let c = 0; c < zone.length; c++) if (zone[c]) bp.roomHint['0:' + c] = progOf[zone[c][0]];
  // ---- upper storeys
  let y0 = 0;
  for (let k = 1; k < levels; k++) {
    const L = bp.levels[k], Lb = bp.levels[k - 1]; L.h = tr.upper === 'dine' && k === 1 ? 3.0 : 3.0;
    const len = stairCells(Lb.h), okLow = (i, j) => A.at(i, j) && Lb.floor[i + j * nx] && (k > 1 || Z(i, j) === 'C') && !(k === 1 && G.clear && G.clear.has(i + j * nx)) && !(k === 1 && j === A.jf[i] && doorCols.has(i));
    const okHigh = (i, j) => A.at(i, j) && L.floor[i + j * nx];
    const f = findFlight(A, len, okLow, okHigh, null); if (!f) { if (k === 1) return null; bp.levels.length = k; break; }
    placeFlight(bp, k - 1, f);
  }
  const UL = bp.levels.length;
  for (let k = 1; k < UL; k++) {
    const L = bp.levels[k], inL = (i, j) => A.at(i, j) === 1, dine = tr.upper === 'dine' && k === 1;
    const pickU = (i, j, axis, face, side) => {
      if (side === 'front' && axis === 0 && j - 1 === A.jf[i]) return dine || tr.atm ? 'retail_glass' : i % 2 ? 'win' : L0.style === 'retail_white' || L0.style === 'retail_dark' ? 'retail_panel' : 'wall';
      return R.chance(0.35) ? 'win' : L0.style === 'retail_white' || L0.style === 'retail_dark' ? 'retail_panel' : 'wall';
    };
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) { const a = A.at(i, j - 1), b = A.at(i, j); if (a !== b) { const face = a ? 1 : -1; L.walls.push([i, j, 0, face, pickU(i, j, 0, face, face > 0 ? 'front' : 'back')]); } }
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) { const a = A.at(i - 1, j), b = A.at(i, j); if (a !== b) { const face = a ? 1 : -1; L.walls.push([i, j, 1, face, pickU(i, j, 1, face, face > 0 ? 'right' : 'left')]); } }
    // stair cells of this level (flight up from here, arrival from below) stay out of rooms' partitions
    const keep = new Set(); for (const [si, sj, dir, n] of [...(L.stairs || []), ...(bp.levels[k - 1].stairs || [])]) { const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0; for (let d = -1; d <= n; d++) keep.add((si + dx * d) + (sj + dz * d) * nx); }
    if (dine) {                                                                             // upper dining room with one toilet at the back
      const uz = new Array(nx * nz).fill('U');
      const wcc = backCols.length ? (wcCols.length ? wcCols[0] : backCols[backCols.length - 1]) : -1;
      if (wcc >= 0 && A.dep[wcc] >= 4) { const jb = A.jf[wcc] - A.dep[wcc] + 1; if (!keep.has(wcc + jb * nx) && !keep.has(wcc + (jb + 1) * nx)) { uz[wcc + jb * nx] = 'W'; uz[wcc + (jb + 1) * nx] = 'W'; } }
      for (const [i, j, ax, a, b] of interiorEdges(A, inL)) { const za = uz[a[0] + a[1] * nx], zb = uz[b[0] + b[1] * nx]; if (za !== zb) L.walls.push([i, j, ax, 0, ax === 0 && (za === 'U' ? a : b)[1] > (za === 'U' ? b : a)[1] ? 'door' : 'wall']); }
      for (let c = 0; c < nx * nz; c++) if (A.at(c % nx, Math.floor(c / nx))) bp.roomHint[k + ':' + c] = uz[c] === 'W' ? 'retail_wc' : 'retail_dine_upper_' + lookName;
    } else {
      const m = Uint8Array.from(spec.mask); partition(L, nx, nz, m, R, { span: 4 });
      L.walls = L.walls.filter(([wi, wj, ax, face]) => face !== 0 || !(ax === 0 ? keep.has(wi + wj * nx) || keep.has(wi + (wj - 1) * nx) : keep.has(wi + wj * nx) || keep.has(wi - 1 + wj * nx)));
      for (let c = 0; c < nx * nz; c++) if (A.at(c % nx, Math.floor(c / nx))) bp.roomHint[k + ':' + c] = 'retail_office';
    }
    const seedsU = []; for (const [si, sj, dir, n] of bp.levels[k - 1].stairs) { const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0; seedsU.push([si + dx * n, sj + dz * n]); }
    connectLevel(L, A, (i, j) => A.at(i, j) === 1 && L.floor[i + j * nx] === 1, seedsU, null);
  }
  // ---- outside: fascia with the name over every glazed front run, steps, canopy, cross, cash machine, kitchen exhaust
  const fasciaCells = []; for (const w of G.walls) if (w[2] === 0 && w[3] > 0 && (w[4] === 'retail_glass' || w[4] === 'retail_door' || (tradeName === 'toy' && w[4] === 'win_tall'))) fasciaCells.push(w[0] + ',' + w[1]);
  const fset = new Set(fasciaCells); const fruns = [];
  for (const key of fasciaCells.sort((a, b) => { const [ai, aj] = a.split(',').map(Number), [bi, bj] = b.split(',').map(Number); return aj - bj || ai - bi; })) {
    const [i, j] = key.split(',').map(Number); const r = fruns[fruns.length - 1]; if (r && r.j === j && r.i1 === i - 1) r.i1 = i; else fruns.push({ j, i0: i, i1: i }); }
  const glow = bp.levels[0].h; const fh = tradeName === 'toy' ? 1.2 : 1.0;
  for (const r of fruns) {
    const n = r.i1 - r.i0 + 1, w = Math.min(n * CELL - 0.6, fh * 4 * 0.85, 4.8), mid = (r.i0 + r.i1 + 1) / 2 * CELL, signCell = Math.min(r.i1, Math.max(r.i0, Math.floor(mid / CELL)));
    for (let i = r.i0; i <= r.i1; i++) {
      const opt = { col: L0.fascia, ends: (i === r.i0 ? 'l' : '') + (i === r.i1 ? 'r' : ''), fh };
      if (i === signCell && n >= 2) Object.assign(opt, { sign: L0.sign, a: mid - w / 2 - i * CELL, b: mid + w / 2 - i * CELL });
      G.att.push([i, r.j, 0, 1, 'retail_fascia', opt]);
    }
  }
  for (const w of G.walls) if (w[3] !== 0 && (w[4] === 'retail_door' || w[4] === 'retail_service')) { G.att.push([w[0], w[1], w[2], w[3], 'retail_steps', { land: w[4] === 'retail_door' ? 1.2 : 0.4 }]); if (w[4] === 'retail_door' && tradeName !== 'toy' && (tradeName === 'bank' || tradeName === 'cafe' || R.chance(0.3))) G.att.push([w[0], w[1], w[2], w[3], 'retail_canopy', { col: L0.fascia }]); }
  if (tr.cross) { const d = G.walls.find((w) => w[4] === 'retail_door'); if (d) { const nb = G.walls.find((w) => w[2] === 0 && w[3] > 0 && w[1] === d[1] && Math.abs(w[0] - d[0]) === 1 && w[4] !== 'retail_door'); if (nb) G.att.push([nb[0], nb[1], 0, 1, 'retail_cross', { y: Math.min(3.2, glow - 1.3) }]); } }
  if (tr.atm) { const sideW = G.walls.filter((w) => w[3] !== 0 && w[4] === 'retail_panel' && w[2] === 1); const w = sideW[0] || G.walls.find((x) => x[3] > 0 && x[2] === 0 && x[4] === 'retail_glass'); if (w && w[4] !== 'retail_glass') G.att.push([w[0], w[1], w[2], w[3], 'retail_atm_wall', { col: L0.fascia }]); }
  for (const w of G.walls) if (w[3] !== 0 && (w[4] === 'wall' || w[4] === 'retail_panel') && !(w[2] === 0 && w[3] > 0) && R.chance(0.12)) G.att.push([w[0], w[1], w[2], w[3], 'ac', { y: 2.2 }]);
  // ---- roof: flat with parapet, rooftop units and a kitchen exhaust
  bp.roof = { type: 'flat', parapet: true };
  const kitchen = []; for (let c = 0; c < zone.length; c++) if (zone[c] === 'K') kitchen.push(c);
  const top = bp.base + bp.levels.reduce((s, L) => s + L.h, 0);
  const units = []; { const Rr = RNG((bp.seed ^ 0x51ed) >>> 0); const cells = []; for (let c = 0; c < nx * nz; c++) if (spec.mask[c]) cells.push(c);
    const n = Math.min(4, Math.max(1, Math.round(cells.length / 40))); for (let q = 0; q < n; q++) { const c = cells[Math.floor(Rr() * cells.length)], i = c % nx, j = (c - i) / nx; if (A.at(i + 1, j) && A.at(i, j + 1) && A.at(i - 1, j) && A.at(i, j - 1)) units.push([(i + 0.5) * CELL, (j + 0.5) * CELL]); } }
  const hood = kitchen.length ? kitchen[Math.floor(kitchen.length / 2)] : -1;
  // wedding hall: crystal chandeliers over the hall, a columned porch over the main door
  const chand = [], porch = [];
  if (tradeName === 'toy') {
    for (let c = 0; c < zone.length; c++) { const i = c % nx, j = (c - i) / nx; if (zone[c] === 'C' && i % 4 === 2 && (A.jf[i] - j) % 4 === 2) chand.push([(i + 0.5) * CELL, (j + 0.5) * CELL]); }
    const d = [...doorCols][0], jz = (main.j + 1) * CELL; if (d !== undefined) porch.push((d - 1) * CELL, (d + 2) * CELL, jz);
  }
  const hallTop = bp.base + bp.levels[0].h - 0.235;
  // ceilings: dark open ceiling in fast food, plain or tiled suspended ceiling elsewhere (lod 0, under every slab)
  const ceilMat = ['fastfood', 'lavash', 'pizza'].includes(tradeName) ? ['metal_paint', grey(0.09)] : ['retail_paint', C(tradeName === 'bakery' || tradeName === 'cafe' || tradeName === 'toy' ? 0xf2ece0 : 0xf4f4f2)];
  const ceils = []; { let y = bp.base; for (let k = 0; k < bp.levels.length; k++) { y += bp.levels[k].h; const above = bp.levels[k + 1] ? bp.levels[k + 1].floor : spec.mask; ceils.push([y - 0.235, rectsOf(nx, nz, above, spec.mask)]); } }
  bp.draw = (g, lod) => {
    if (!lod) for (const [x, z] of chand) { g.cyl('steel', x, z, hallTop - 0.9, hallTop, 0.01, 0.01, { seg: 3 }); g.lathe('gold', x, z, [[0.05, hallTop - 1.5], [0.55, hallTop - 1.3], [0.6, hallTop - 1.1], [0.35, hallTop - 0.95], [0.05, hallTop - 0.9]], { seg: 10 }); g.cyl('lamp_room_lit', x, z, hallTop - 1.42, hallTop - 1.12, 0.45, 0.5, { seg: 10 }); }
    if (porch.length) { const [x0, x1, z0] = porch, y1 = bp.base + Math.min(bp.levels[0].h - 0.6, 5.2), dz = 3.0;
      g.box('marble', x0 - 0.3, y1, z0, x1 + 0.3, y1 + 0.55, z0 + dz + 0.3, { skip: 'z', color: grey(0.92) });
      for (const x of [x0, x1]) g.lathe('marble', x, z0 + dz, [[0.32, 0], [0.32, 0.25], [0.24, 0.35], [0.22, y1 - 0.35], [0.3, y1 - 0.2], [0.34, y1]], { seg: lod ? 6 : 12, color: grey(0.95) });
      g.box('marble', x0 - 0.5, -0.6, z0, x1 + 0.5, bp.base, z0 + dz + 0.5, { skip: 'y', color: grey(0.8) }); }
    if (!lod) for (const [y, rs] of ceils) for (const [i0, j0, i1, j1] of rs) g.box(ceilMat[0], i0 * CELL, y - 0.01, j0 * CELL, i1 * CELL, y, j1 * CELL, { only: 'y', color: ceilMat[1] });
    for (const [x, z] of units) { g.box('metal_paint', x - 0.6, top, z - 0.45, x + 0.6, top + 1.0, z + 0.45, { skip: 'y', color: grey(0.75) }); if (!lod) g.cyl('metal_dark', x, z + 0.46, top + 0.3, top + 0.8, 0.22, 0.22, { seg: 8, color: grey(0.2) }); }
    if (hood >= 0) { const i = hood % nx, j = (hood - i) / nx, x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; g.cyl('steel', x, z, top, top + 1.6, 0.25, 0.25, { seg: lod ? 5 : 8 }); if (!lod) g.cyl('steel', x, z, top + 1.6, top + 1.85, 0.42, 0.1, { seg: 8 }); }
  };
  bp.use = { kind: spec.kind, struct: spec.struct, shop: spec.shop };
  return bp;
}

// ------------------------------------------------------------------------------------------------ kiosk (pavilion up to ~40 m2)
function kioskPlan(spec) {
  const A = analyse(spec), nx = A.nx, nz = A.nz, R = RNG((spec.seed * 2246822519 + 0x4b105c) >>> 0);
  if (A.area * CELL * CELL > 48 || A.area < 2) return null;
  const food = spec.kind === 'FOOD', lookName = food ? R.pick(['lavash', 'doner', 'burger']) : spec.kind === 'MED' ? 'pharm2' : R.pick(['groc', 'groc4', 'groc2']), L0 = LOOK[lookName];
  const bp = newBlueprint(nx, nz, 'retail_white', 1, 3.0); bp.seed = spec.seed >>> 0; bp.base = 0.15; bp.levels[0].floor.set(spec.mask); bp.roomHint = {}; bp.retail = { trade: 'kiosk', look: lookName };
  const G = bp.levels[0]; let doorDone = false;
  const sideDoor = (() => { for (let j = nz - 1; j >= 0; j--) for (const i of [nx - 1, 0]) if (A.at(i, j)) return [i, j]; return null; })();
  for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) { const a = A.at(i, j - 1), b = A.at(i, j); if (a !== b) { const face = a ? 1 : -1; G.walls.push([i, j, 0, face, face > 0 && j - 1 === A.jf[i] ? 'retail_kiosk_win' : 'retail_panel']); } }
  for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) { const a = A.at(i - 1, j), b = A.at(i, j); if (a !== b) { const face = a ? 1 : -1;
    const isDoor = !doorDone && sideDoor && j === sideDoor[1] && (face > 0 ? i - 1 === sideDoor[0] : i === sideDoor[0]); if (isDoor) doorDone = true; G.walls.push([i, j, 1, face, isDoor ? 'retail_service' : 'retail_panel']); } }
  if (!doorDone) { const w = G.walls.find((x) => x[3] < 0); if (w) w[4] = 'retail_service'; }
  const fr = []; for (let i = 0; i < nx; i++) if (A.jf[i] === A.jf[0] && A.jf[i] >= 0 && (i === 0 || fr.includes(i - 1))) fr.push(i);
  const mid = (fr[0] + fr[fr.length - 1] + 1) / 2 * CELL, w = Math.min(fr.length * CELL - 0.3, 2.6);
  for (const i of fr) G.att.push([i, A.jf[i] + 1, 0, 1, 'retail_fascia', { col: L0.fascia, y0: 2.45, fh: 0.55, ends: (i === fr[0] ? 'l' : '') + (i === fr[fr.length - 1] ? 'r' : ''), ...(L0.sign === 'KEFSI' && fr.length >= 4 && i === fr[fr.length - 2] ? { badge: true } : {}), ...(i === Math.floor(mid / CELL) || fr.length === 1 ? { sign: L0.sign, a: mid - w / 2 - i * CELL, b: mid + w / 2 - i * CELL } : {}) }]);
  for (let c = 0; c < nx * nz; c++) if (spec.mask[c]) bp.roomHint['0:' + c] = food ? 'retail_kiosk_food' : spec.kind === 'MED' ? 'retail_unit_pharm' : 'retail_kiosk_groc';
  bp.roof = { type: 'flat', parapet: false };
  const top = bp.base + 3.0; bp.draw = (g, lod) => { g.box('retail_panel', -0.15, top, -0.15, nx * CELL + 0.15, top + 0.12, nz * CELL + 0.6, { color: C(L0.fascia === 0xf4f1e6 ? 0xd9d6cc : L0.fascia) }); };
  bp.use = { kind: spec.kind, struct: spec.struct, shop: spec.shop };
  return bp;
}

// ------------------------------------------------------------------------------------------------ generators
// spec.tag / spec.cuisine / spec.brand / spec.name come from the map when the pipeline provides them; without them the trade
// is chosen by size and kind (use weights). A generator declines (null) a building whose tag names another trade.
// chains: key (server/worldgen/classify.go ChainOf) -> look, and the trade each look belongs to
const CHAIN_RX = [['safia', /safia|сафия/], ['korzinka', /korzinka|корзинка/], ['uzum', /uzum/], ['kfc', /\bkfc\b|кфс/], ['havas', /havas|хавас/],
  ['bellissimo', /bellissimo|беллиссимо/], ['evos', /\bevos\b|эвос/], ['oqtepa', /oqtepa|oq tepa|октепа|ок тепа/], ['feedup', /feed ?up|фид ?ап/], ['maxway', /max ?way|макс ?вей/], ['look', /\blooo*k\b/]];
const chainOf = (t) => (CHAIN_RX.find(([, rx]) => rx.test(t)) || [''])[0];
const CHAIN_LOOK = { safia: 'sapi', korzinka: 'savatcha', kfc: 'kefsi', uzum: 'mayiz', havas: 'havas', look: 'loothere', evos: 'yevos', oqtepa: 'qoratepa',
  bellissimo: 'barakalla', feedup: 'feedtepa', maxway: 'maksyol' };
const LOOK_TRADE = { sapi: 'bakery', savatcha: 'groc', kefsi: 'fastfood', mayiz: 'pickup', havas: 'groc', loothere: 'fastfood', yevos: 'lavash', qoratepa: 'lavash',
  barakalla: 'pizza', feedtepa: 'fastfood', maksyol: 'fastfood' };
const tagOf = (s) => (s.tag || '').toLowerCase(), cuis = (s) => ((s.cuisine || '') + ' ' + (s.brand || '') + ' ' + (s.name || '')).toLowerCase();
const FOODTAGS = ['fast_food', 'cafe', 'restaurant', 'ice_cream', 'food_court', 'canteen', 'bar', 'pub'];
const lookFor = (s, trade) => {
  const t = cuis(s), tr = TRADE[trade];
  const ch = CHAIN_LOOK[chainOf(t)]; if (ch && TRADE[trade] && LOOK_TRADE[ch] === trade) return ch;
  if (trade === 'fastfood') { if (/chicken|wing|kfc|ailes/.test(t)) return 'chicken'; if (/burger|wendy|max ?way|feed ?up/.test(t)) return /max/.test(t) ? 'burger2' : 'burger'; }
  if (trade === 'lavash' && /doner|döner|kebab|shawarma/.test(t)) return 'doner';
  if (trade === 'bank' && /nbu|milliy|ipoteka|kapital|hamkor|asaka|blue/.test(t)) return 'bank2';
  if (trade === 'phone' && /texno|media|elektron|electronics/.test(t + ' ' + tagOf(s))) return 'elec';
  return tr ? null : null;
};
const isLavash = (s) => /lavash|doner|döner|kebab|shawarma|shaurma|evos|oqtepa/.test(cuis(s)), isPizza = (s) => /pizza|bellissimo|sariq bola/.test(cuis(s));
const isChain = (s) => /chicken|burger|kfc|ailes|wendy|max ?way|feed ?up/.test(cuis(s)), isBakery = (s) => ['bakery', 'pastry', 'confectionery'].includes(tagOf(s)) || /safia|bon!|bakery|pekarn|non |shirin/.test(cuis(s));
const gen = (trade, test, o) => (spec) => { if (test && !test(spec)) return null; return shopPlan(spec, trade, { ...o, look: lookFor(spec, trade) || undefined }); };
const PUB = ['PUBLIC', 'SMALL', 'HOUSE'];   // HOUSE: one- and two-storey house-type buildings the map tags as a shop or café
defGenerator('retail_fastfood', { use: { struct: PUB, kinds: ['FOOD'], tags: ['fast_food'], levels: [1, 3], area: [50, 1500], weight: 3 },
  gen: gen('fastfood', (s) => (!tagOf(s) || tagOf(s) === 'fast_food') && !isLavash(s) && !isPizza(s) && !isBakery(s)) });
defGenerator('retail_lavash', { use: { struct: PUB, kinds: ['FOOD'], tags: ['fast_food'], levels: [1, 2], area: [30, 900], weight: 2.5 },
  gen: gen('lavash', (s) => (!tagOf(s) || (tagOf(s) === 'fast_food' && !isChain(s))) && !isPizza(s) && !isBakery(s)) });
defGenerator('retail_pizza', { use: { struct: PUB, kinds: ['FOOD'], levels: [1, 3], area: [40, 900], weight: 1.2 },
  gen: gen('pizza', (s) => (!tagOf(s) && !isLavash(s) && !isChain(s)) || isPizza(s)) });
defGenerator('retail_bakery', { use: { struct: PUB, kinds: ['FOOD', 'GROCERY'], tags: ['bakery', 'pastry', 'confectionery'], levels: [1, 3], area: [40, 1200], weight: 1.5 },
  gen: gen('bakery', (s) => (s.kind === 'GROCERY' ? isBakery(s) || (!tagOf(s) && (s.seed % 7) === 0) : !tagOf(s) || ['cafe', 'fast_food'].includes(tagOf(s)) && isBakery(s) || ['bakery', 'pastry', 'confectionery'].includes(tagOf(s)))) });
defGenerator('retail_cafe', { use: { struct: PUB, kinds: ['FOOD'], tags: ['cafe', 'restaurant', 'bar', 'pub', 'canteen'], levels: [1, 3], area: [60, 3000], weight: 3 },
  gen: gen('cafe', (s) => !tagOf(s) || (['cafe', 'restaurant', 'bar', 'pub', 'canteen', 'ice_cream', 'food_court'].includes(tagOf(s)) && !isBakery(s))) });
defGenerator('retail_toyxona', { use: { struct: PUB, kinds: ['FOOD'], tags: ['restaurant'], levels: [1, 3], area: [600, 9000], weight: 4 },
  gen: gen('toy', (s) => !tagOf(s) || tagOf(s) === 'restaurant', { base: 0.6, maxLevels: 2 }) });
defGenerator('retail_grocery', { use: { struct: PUB, kinds: ['GROCERY'], tags: ['convenience', 'kiosk', 'general', 'greengrocer', 'butcher', 'beverages', 'alcohol', 'dairy'], levels: [1, 3], area: [12, 600], weight: 4 },
  gen: gen('groc', (s) => !['supermarket', 'marketplace', 'bakery', 'pastry', 'confectionery'].includes(tagOf(s))) });
defGenerator('retail_kiosk', { use: { struct: ['SMALL', 'PUBLIC'], kinds: ['GROCERY', 'FOOD', 'RETAIL', 'MED'], tags: ['kiosk'], levels: [1, 2], area: [3, 40], weight: 6 }, gen: kioskPlan });
defGenerator('retail_pharmacy', { use: { struct: PUB, kinds: ['MED'], tags: ['pharmacy', 'chemist'], levels: [1, 2], area: [18, 350], weight: 4 },
  gen: gen('pharm', (s) => !tagOf(s) || ['pharmacy', 'chemist', 'medical_supply'].includes(tagOf(s))) });
defGenerator('retail_store', { use: { struct: PUB, kinds: ['RETAIL'], tags: ['mobile_phone', 'electronics', 'computer', 'appliance'], levels: [1, 3], area: [15, 2500], weight: 3 },
  gen: (s) => tagOf(s) === 'outpost' ? null : shopPlan(s, ['mobile_phone', 'electronics', 'computer', 'appliance'].includes(tagOf(s)) || !tagOf(s) && (s.seed % 3) ? 'phone' : 'shop', { look: lookFor(s, 'phone') || undefined }) });
defGenerator('retail_pickup', { use: { struct: PUB, kinds: ['RETAIL'], tags: ['outpost'], levels: [1, 3], area: [12, 600], weight: 1 },
  gen: gen('pickup', (s) => tagOf(s) === 'outpost') });
defGenerator('retail_bank', { use: { struct: ['PUBLIC', 'BLOCK'], kinds: ['OFFICE'], tags: ['bank', 'bureau_de_change'], levels: [1, 4], area: [80, 2500], weight: 0.4 },
  gen: gen('bank', (s) => !tagOf(s) || ['bank', 'bureau_de_change'].includes(tagOf(s))) });

export { shopPlan, kioskPlan, TRADE, LOOK };
