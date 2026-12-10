// Glass-front commercial buildings on the construction grid: the ordinary business and shopping buildings of 2-6 storeys on
// Tashkent's main streets (the Muqimiy 1A type). A glass street front (shop glazing on a 4.5 m ground floor under a band of shop
// signs, curtain wall or ribbon windows above), aluminium composite cladding on the sides and back, a glass entrance under a
// steel-and-glass canopy, a flat roof with a parapet, a stair house and rooftop units.
//
//   GENERATORS  gf_front  (a) curtain wall over the whole street front, wrapping one cell round the corners
//               gf_ribbon (b) glass ground floor, ribbon windows in composite bands above (front and front half of the sides)
//               gf_corner (c) a glass corner tower over one street corner (glass on both faces, fins, a glass crown above the
//                         roof), ribbon windows on the rest of the front; declines when no corner of 3 x 3 cells fits
//               Kinds MALL / RETAIL / OFFICE (GROCERY only for a supermarket-type building of 3+ storeys), PUBLIC / BLOCK
//               footprints, 2-6 storeys, 300-6,000 m2. accept() takes a share of them per kind (see there).
//   PIECES      gf_glass (curtain wall cell, any storey height), gf_shop (shop glazing; the name marks a shopfront for furnish.js),
//               gf_shop_door / gf_entry (glass doors with transom), gf_acp (composite panel wall), gf_ribbon (ribbon window
//               cell); attachments gf_band (sign fascia with a down-light), gf_canopy (glass entrance canopy), gf_fin (fin).
//   STYLES      gf_silver, gf_white, gf_sand, gf_champagne, gf_graphite: cladding, mullion, glass and fascia colours.
//   PLAN        a switchback stair core (the addStairs rule of grid_base.js: two columns, landings at both ends) with a hall
//               around it on every level. Ground floor: shop units along the street front, each with its own glass door, a lobby
//               from the main entrance to the core, store rooms behind. Upper floors: a corridor through the core hall with
//               shops (shopping kinds) or offices on both sides. Doors are added from the hall outward until every room is
//               reached (connect()), so every floor cell can be walked to on any footprint shape.
// Edge frame of a wall piece (grid.js): x 0..1.5 along the edge, y up from the floor of the level, wall centred on z = 0, outside z = +WT/2.
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { GLASS } from './bld.js';
import { CELL, WT, HOLES, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, stairCells, GEN_HOOKS } from './grid.js';
import { RETAIL_SIGNS, retailSignUV, signIndex, signUV } from '../w/kitcanvas.js';
import { gradeRGB } from './palette.js';

// shared materials (registered by fam_public.js / fam_retail.js; the same definitions, so loading order does not matter)
defMaterial('public_acp', { color: [1, 1, 1], rough: 0.36, metal: 0.25 });
defMaterial('retail_paint', { tile: 1, color: [1, 1, 1], rough: 0.85, metal: 0 });
defMaterial('retail_brand', { canvas: 'retail_brands', tile: 1, color: [1, 1, 1], rough: 0.5, metal: 0, emissive: 'windows', emissiveCanvas: 'retail_brands_glow' });

const F = WT / 2, ZG = F + 0.03;                    // outside face of the wall; plane of curtain glass (in front of the slab edges)
const grey = (v) => [v, v, v];
const G0 = 0.12, GTOP = 3.35, DOORTOP = 2.22;       // ground floor: glass from the riser to the head panel; door head
const glassMat = (c) => ((GLASS.lit !== null ? GLASS.lit : c.R() < (c.style.glassLit ?? 0.12)) ? 'glass_lit' : 'glass');

// ------------------------------------------------------------------------------------------------ wall pieces
// Glass cell. Ground floors taller than 3.6 m: glass from a granite riser up to 3.35 m with a transom at the door head, then an
// opaque composite head panel (the backing of the sign band). Upper floors: a dark spandrel at the slab, vision glass to the
// next slab, a transom at 3.0 m on taller storeys. Half mullions at both ends, so neighbours share one mullion.
function glassCell(g, lod, c) {
  const S = c.style, h = c.h, ground = c.ground && h > 3.6, v0 = ground ? G0 : Math.min(0.75, h * 0.25), v1 = ground ? Math.min(GTOP, h - 0.6) : h;
  const mc = S.mull || grey(0.15), gt = S.glassTint || [1, 1, 1], mat = glassMat(c);
  HOLES.push([0.03, CELL - 0.03, v0, v1]);           // the window record (smash, board up, climb through)
  g.box(mat, 0, v0, ZG - 0.01, CELL, v1, ZG, { only: 'Z', fit: true, color: gt });
  if (ground) { g.box(S.plinth, 0, 0, F - 0.04, CELL, v0, ZG, { only: lod ? 'Z' : 'ZY', color: S.plinthTint }); g.box(S.ext, 0, v1, F - 0.01, CELL, h, F, { only: 'Z', color: S.extTint, uvo: [c.u0 || 0, c.v0 || 0] }); }
  else g.box('glass', 0, 0, ZG - 0.01, CELL, v0, ZG, { only: 'Z', color: S.spandTint || [0.45, 0.48, 0.5] });
  if (lod) return;
  g.box('frame', 0, 0, ZG, 0.035, v1, ZG + 0.09, { only: 'ZX', color: mc }); g.box('frame', CELL - 0.035, 0, ZG, CELL, v1, ZG + 0.09, { only: 'Zx', color: mc });
  const bars = ground ? [v0, DOORTOP, v1 - 0.03] : h > 3.6 ? [v0, 3.0, h - 0.04] : [v0, h - 0.04];
  for (const y of bars) g.box('frame', 0.035, y - 0.03, ZG, CELL - 0.035, y + 0.03, ZG + 0.06, { only: 'ZyY', color: mc });
  // inside: the back of the glass, the inner face of the spandrel / head panel and its sill
  g.box('glass_in', 0, v0, ZG - 0.04, CELL, v1, ZG - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  if (ground) { g.box(S.int, 0, v1, -F, CELL, h, -F + 0.01, { only: 'z', color: S.intTint }); g.box(S.int, 0, v1, -F, CELL, v1 + 0.01, ZG - 0.03, { only: 'y', color: S.intTint }); }
  else { g.box(S.int, 0, 0, -F, CELL, v0, -F + 0.01, { only: 'z', color: S.intTint }); g.box(S.int, 0, v0 - 0.02, -F, CELL, v0, ZG - 0.03, { only: 'Y', color: S.intTint }); }
}
defPiece('gf_glass', { open: 'window', lods: 2 }, glassCell);
defPiece('gf_shop', { open: 'window', lods: 2 }, glassCell);          // shop glazing: same cell; the name marks a shopfront for furnish.js / fam_retail.js
// Glass door with a transom light (opening 0.15..1.35, the swinging glass leaf comes from the assembler); gf_shop_door is a shop
// unit's own door, gf_entry the building's main entrance (two of them side by side under the canopy).
function doorCell(g, lod, c) {
  const S = c.style, h = c.h, v1 = c.ground && h > 3.6 ? Math.min(GTOP, h - 0.6) : h - 0.3, mc = S.mull || grey(0.15);
  if (v1 > DOORTOP + 0.1) g.box(glassMat(c), 0.15, DOORTOP, ZG - 0.01, 1.35, v1, ZG, { only: 'Z', fit: true, color: S.glassTint || [1, 1, 1] });
  g.box(S.ext, 0, v1, F - 0.01, CELL, h, F, { only: 'Z', color: S.extTint, uvo: [c.u0 || 0, c.v0 || 0] });
  g.box(S.plinth, 0, 0, F - 0.04, 0.15, G0, ZG, { only: 'Z', color: S.plinthTint }); g.box(S.plinth, 1.35, 0, F - 0.04, CELL, G0, ZG, { only: 'Z', color: S.plinthTint });
  if (lod) { g.box('glass', 0, G0, ZG - 0.01, 0.15, v1, ZG, { only: 'Z', fit: true, color: S.glassTint || [1, 1, 1] }); g.box('glass', 1.35, G0, ZG - 0.01, CELL, v1, ZG, { only: 'Z', fit: true, color: S.glassTint || [1, 1, 1] }); return; }
  for (const [a, b] of [[0, 0.035], [0.11, 0.15], [1.35, 1.39], [CELL - 0.035, CELL]]) g.box('frame', a, 0, ZG, b, v1, ZG + 0.09, { only: 'ZxX', color: mc });
  for (const [a, b] of [[0.035, 0.11], [1.39, CELL - 0.035]]) g.box('glass', a, G0, ZG - 0.01, b, v1, ZG, { only: 'Z', fit: true, color: S.glassTint || [1, 1, 1] });
  g.box('frame', 0.15, DOORTOP - 0.08, -F, 1.35, DOORTOP, ZG + 0.06, { only: 'ZYyz', color: mc });
  g.box('frame', 0.035, v1 - 0.06, ZG, CELL - 0.035, v1, ZG + 0.06, { only: 'Zy', color: mc });
  g.box('marble', 0, -0.01, -F, CELL, 0.012, ZG + 0.05, { only: 'Y', color: grey(0.5) });                                        // threshold
  if (v1 > DOORTOP + 0.1) g.box('glass_in', 0.15, DOORTOP, ZG - 0.04, 1.35, v1, ZG - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  g.box(S.int, 0, v1, -F, CELL, h, -F + 0.01, { only: 'z', color: S.intTint }); g.box(S.int, 0, v1, -F, CELL, v1 + 0.01, ZG - 0.03, { only: 'y', color: S.intTint });
  for (const [a, b] of [[0, 0.15], [1.35, CELL]]) g.box(S.int, a, 0, -F, b, v1, -F + 0.01, { only: 'z', color: S.intTint });     // inner face beside the opening
}
const LEAF = { look: 'glass', h: 2.12 };
defPiece('gf_shop_door', { open: 'door', door: [0.15, 1.35], leafLook: LEAF, lods: 2 }, doorCell);
defPiece('gf_entry', { open: 'door', door: [0.15, 1.35], leafLook: LEAF, lods: 2 }, doorCell);
// Composite cladding wall: flat panels with dark joints (one vertical at the cell edge, horizontals every 1.5 m).
defPiece('gf_acp', { lods: 2 }, (g, lod, c) => {
  wallSlab(g, lod, c);
  if (!c.outside || lod) return; const jc = c.style.joint || grey(0.12), y0 = c.ground ? c.style.plinthH : 0;
  g.box('frame', -0.006, y0, F, 0.006, c.h, F + 0.004, { only: 'Z', color: jc });
  for (let y = 1.5; y < c.h - 0.2; y += 1.5) g.box('frame', 0, y - 0.006, F, CELL, y + 0.006, F + 0.004, { only: 'Z', color: jc });
});
// Ribbon window cell: composite bands under and over a continuous strip of glass set back 6 cm, a sill flashing, a slim mullion
// at each end (neighbours join into one ribbon).
defPiece('gf_ribbon', { open: 'window', lods: 2 }, (g, lod, c) => {
  const S = c.style, h = c.h, v0 = 0.9, v1 = c.ground ? Math.min(h - 1.0, GTOP) : h > 3.6 ? h - 0.75 : Math.min(h - 0.5, 2.5), zg = F - 0.06, mc = S.mull || grey(0.15);
  HOLES.push([0.03, CELL - 0.03, v0, v1]);
  const pl = c.ground ? S.plinthH : 0;
  if (pl) g.box(S.plinth, 0, 0, F - 0.01, CELL, pl, F + 0.02, { only: 'Z', color: S.plinthTint });
  g.box(S.ext, 0, pl, F - 0.01, CELL, v0, F, { only: 'Z', color: S.extTint, uvo: [c.u0 || 0, c.v0 || 0] });
  g.box(S.ext, 0, v1, F - 0.01, CELL, h, F, { only: 'Z', color: S.extTint, uvo: [c.u0 || 0, c.v0 || 0] });
  g.box(glassMat(c), 0, v0, zg - 0.01, CELL, v1, zg, { only: 'Z', fit: true, color: S.glassTint || [1, 1, 1] });
  if (lod) return;
  g.box('metal_paint', 0, v0 - 0.02, zg, CELL, v0, F + 0.05, { only: 'ZY', color: S.trimTint });
  g.box(S.ext, 0, v1, zg, CELL, v1 + 0.01, F, { only: 'y', color: S.extTint });
  g.box('frame', 0, v0, zg, 0.03, v1, zg + 0.05, { only: 'ZX', color: mc }); g.box('frame', CELL - 0.03, v0, zg, CELL, v1, zg + 0.05, { only: 'Zx', color: mc });
  g.box('glass_in', 0, v0, zg - 0.03, CELL, v1, zg - 0.02, { only: 'z', color: [0.6, 0.62, 0.62] });
  g.box(S.int, 0, 0, -F, CELL, v0, -F + 0.01, { only: 'z', color: S.intTint }); g.box(S.int, 0, v1, -F, CELL, h, -F + 0.01, { only: 'z', color: S.intTint });
  g.box(S.int, 0, v0 - 0.01, -F, CELL, v0, zg - 0.02, { only: 'Y', color: S.intTint }); g.box(S.int, 0, v1, -F, CELL, v1 + 0.01, zg - 0.02, { only: 'y', color: S.intTint });
});

// ------------------------------------------------------------------------------------------------ attachments
// Sign fascia over the shop glazing (one cell): a box in the unit's colour with a down-light strip under it (lit at night while
// the district has power); opt.sign = { mat, uv, a, b }: a sign quad from u = a to b (it may run over the neighbouring cells).
defPiece('gf_band', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, y0 = GTOP + 0.08, y1 = Math.min(c.h - 0.1, GTOP + 1.0), d = 0.24;
  g.push(M.translate(0, 0, F));
  const only = 'ZYy' + (o.ends && o.ends.includes('l') ? 'x' : '') + (o.ends && o.ends.includes('r') ? 'X' : '');
  g.box('metal_paint', -0.001, y0, 0.02, CELL + 0.001, y1, d, { only: lod ? 'Z' : only, color: o.col || c.style.fascia || grey(0.12) });
  if (!lod && o.light !== false) g.box('lamp_strip', 0.15, y0 - 0.025, d - 0.09, CELL - 0.15, y0, d - 0.04, { only: 'y', color: [0.9, 0.88, 0.8] });
  const sg = o.sign; if (sg) { const w = sg.b - sg.a, hh = Math.min(w / 4, y1 - y0 - 0.1), ww = hh * 4, a = (sg.a + sg.b) / 2 - ww / 2, yc = (y0 + y1) / 2, [u0, v0, u1, v1] = sg.uv;
    g.quad(sg.mat, [a, yc - hh / 2, d + 0.005], [a + ww, yc - hh / 2, d + 0.005], [a + ww, yc + hh / 2, d + 0.005], [a, yc + hh / 2, d + 0.005], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }); }
  g.pop();
});
// Entrance canopy over opt.n cells (running +x from this edge): a steel edge beam round a glass roof, tie rods back to the wall
// above, two down-lights.
defPiece('gf_canopy', { type: 'att', lods: 2 }, (g, lod, c) => {
  const o = c.opt || {}, W = (o.n || 2) * CELL, d = o.d || 2.1, y = o.y || 3.05, col = c.style.mull || grey(0.15);
  g.push(M.translate(0, 0, F));
  g.box('metal_paint', -0.25, y, d - 0.14, W + 0.25, y + 0.22, d, { skip: lod ? 'zxXy' : 'z', color: col });
  for (const x of [-0.25, W + 0.11]) g.box('metal_paint', x, y, 0.02, x + 0.14, y + 0.22, d - 0.14, { skip: lod ? 'zyY' : 'z', color: col });
  g.box('glass', -0.11, y + 0.16, 0.02, W + 0.11, y + 0.18, d - 0.14, { only: lod ? 'Y' : 'Yy', fit: true, color: [1.3, 1.4, 1.4] });
  if (!lod) {
    for (const x of [0.2, W - 0.2]) { g.bar('steel', [x, y + 1.15, 0.02], [x, y + 0.22, d - 0.2], 0.018, 0.018, { seg: 4 }); g.box('lamp_lens', x - 0.12, y - 0.02, d * 0.5 - 0.12, x + 0.12, y, d * 0.5 + 0.12, { only: 'y' }); }
    g.box('steel', -0.25, y + 1.05, 0.0, W + 0.25, y + 1.2, 0.08, { skip: 'z' });
  }
  g.pop();
});
// Vertical aluminium fin at the start of the edge (corner tower, curtain walls).
defPiece('gf_fin', { type: 'att', lods: 2 }, (g, lod, c) => {
  const col = c.style.mull || grey(0.15), d = c.opt?.d ?? 0.38;
  g.box('frame', -0.035, 0, ZG, 0.035, c.h, ZG + d, { only: lod ? 'xX' : 'xXZ', color: col });
});

// ------------------------------------------------------------------------------------------------ styles
const IW = hex(0xe9e6df);
const ST = (name, o) => defStyle('gf_' + name, {
  family: 'gf', ext: 'public_acp', int: 'retail_paint', intTint: IW, ceil: 'retail_paint', plinth: 'marble', plinthTint: grey(0.3), plinthH: 0.3,
  trim: 'metal_paint', trimTint: grey(0.55), floor: 'marble', floorTint: grey(0.8), window: { w: 1.2, h: 1.9, sill: 0.8 }, reveal: 0.08, grilles: 0, glassLit: 0.14, ...o,
  frames: [o.mull], extTint: gradeRGB(o.extTint, 0.15, 1),
});
ST('silver', { extTint: [0.72, 0.74, 0.76], mull: grey(0.16), glassTint: [1, 1, 1], spandTint: [0.42, 0.46, 0.5], fascia: grey(0.1) });
ST('white', { extTint: [0.88, 0.88, 0.86], mull: [0.5, 0.52, 0.53], glassTint: [0.85, 1.0, 0.95], spandTint: [0.5, 0.56, 0.55], fascia: [0.16, 0.17, 0.19], joint: grey(0.3) });
ST('sand', { extTint: [0.8, 0.73, 0.6], mull: grey(0.22), glassTint: [1.05, 1.0, 0.92], spandTint: [0.48, 0.46, 0.44], fascia: [0.2, 0.17, 0.14], joint: grey(0.25), floorTint: hex(0xc9c1b2) });
ST('champagne', { extTint: [0.66, 0.56, 0.4], mull: hex(0x3a2c20), glassTint: [1.25, 1.0, 0.8], spandTint: [0.4, 0.34, 0.28], fascia: hex(0x2a2018), floorTint: hex(0xd8cfc0) });
ST('graphite', { extTint: [0.15, 0.16, 0.17], mull: grey(0.05), glassTint: [1.05, 1.0, 0.95], spandTint: [0.3, 0.32, 0.34], fascia: grey(0.04), joint: grey(0.04), trimTint: grey(0.25), plinthTint: grey(0.2) });
const STYLE_W = [['gf_silver', 3], ['gf_white', 3], ['gf_sand', 2], ['gf_champagne', 2], ['gf_graphite', 1.5]];
// unit fascia colours (dark, graded; the sign carries the colour)
const FASCIA = [0x1f2226, 0x2b2d30, 0x1f3550, 0x4a1e1e, 0x23412f, 0x3a3d42].map((h) => gradeRGB(hex(h), 0.2, 1));

// ------------------------------------------------------------------------------------------------ trades of the shop units
// programme (furnish.js / fam_retail.js / fam_market.js) and generic sign words: R = retail sign atlas (lit letters), S = sign atlas
const TRADE = {
  clothes: { prog: 'mkt_clothes', signs: [['S', 'KIYIM']], w: 3 },
  groc: { prog: 'retail_unit_groc', signs: [['R', 'MINI MARKET'], ['R', 'OZIQ-OVQAT'], ['R', 'DO\'KON'], ['R', '24 SOAT']], w: 2 },
  phone: { prog: 'retail_unit_phone', signs: [['R', 'TELEFONLAR'], ['S', 'TELEFON']], w: 2 },
  pharm: { prog: 'retail_unit_pharm', signs: [['R', 'DORIXONA 24'], ['S', 'DORIXONA']], w: 2 },
  cafe: { prog: 'retail_unit_cafe', signs: [['R', 'KAFE']], w: 2 },
  shoes: { prog: 'mkt_shoes', signs: [['S', 'POYABZAL']], w: 1.5 },
  home: { prog: 'mkt_home', signs: [['S', 'XO\'JALIK MOLLARI']], w: 1 },
  bank: { prog: 'retail_unit_bank', signs: [['S', 'BANK']], w: 1 },
  bakery: { prog: 'retail_unit_bakery', signs: [['R', 'NON VA SHIRINLIK']], w: 1 },
  flowers: { prog: 'shop', signs: [['S', 'GULLAR']], w: 0.6 },
  books: { prog: 'shop', signs: [['S', 'KITOBLAR']], w: 0.4 },
  pickup: { prog: 'retail_unit_pickup', signs: [['R', 'BUYURTMA']], w: 0 },
};
const TRADE_W = Object.entries(TRADE).filter(([, t]) => t.w > 0).map(([k, t]) => [k, t.w]);
const POI_TRADE = { outpost: 'pickup', pharmacy: 'pharm', chemist: 'pharm', convenience: 'groc', supermarket: 'groc', kiosk: 'groc', mobile_phone: 'phone', electronics: 'phone',
  cafe: 'cafe', fast_food: 'cafe', restaurant: 'cafe', ice_cream: 'cafe', bakery: 'bakery', pastry: 'bakery', confectionery: 'bakery', bank: 'bank', clothes: 'clothes', shoes: 'shoes',
  florist: 'flowers', books: 'books', hardware: 'home', houseware: 'home', furniture: 'home', cosmetics: 'pharm' };
const UPPER_TRADES = [['clothes', 4], ['shoes', 2], ['phone', 1.5], ['home', 1.5], ['pharm', 0.5], ['cafe', 0.7]];
const RIX = Object.fromEntries(RETAIL_SIGNS.map((s, i) => [s[0], i]));
function signOf(word, atlas) {
  if (atlas === 'R') { const i = RIX[word]; return i === undefined ? null : { mat: 'retail_brand', uv: retailSignUV(i) }; }
  const i = signIndex(word); return i < 0 ? null : { mat: 'sign', uv: signUV(i) };
}
const pickW = (R, list) => { let r = R() * list.reduce((t, [, w]) => t + w, 0); for (const [k, w] of list) { r -= w; if (r <= 0) return k; } return list[list.length - 1][0]; };   // list: [[key, weight], ...]

// ------------------------------------------------------------------------------------------------ which buildings
// A share of the buildings in range per kind, decided once per building (all three variants agree, so a building one of them
// declines goes on to the other families). Before this family: OFFICE went to pub_office_sov / _glass / _classic (and walk-ups on
// BLOCK footprints), RETAIL to retail_store (1-3 storeys, up to 2,500 m2) or else the generic box, MALL to mkt_mall.
//   MALL: all that reach us (the mall generators weigh 60 each, so about one in seven).
//   RETAIL: PUBLIC with 4+ storeys or over 2,500 m2 always (nothing else serves them: generic boxes); else 40 % (BLOCK 35 %).
//   OFFICE: shop street 60 %, 3+ storeys 25 %, 2 storeys 8 % (about one office in nine).
//   GROCERY: 3+ storeys, 600 m2+, a supermarket or untagged (a shopping building, not a corner shop in a block): 60 %.
const SALT = 0x6f1a5;
const areaOf = (s) => s.mask.reduce((t, v) => t + v, 0) * CELL * CELL;
export function gfAccept(s) {
  if (s.landmark || s.sub === 'market' || s.sub === 'cinema' || s.sub === 'fuel' || s.sub === 'cng') return false;
  // a building of a named chain keeps its own look (Savatcha, Havas, Sapi, Mayiz, KEFSI... in fam_market / fam_retail)
  if ((s.pois || []).some((p) => p[2]) || /korzinka|корзинка|havas|хавас|safia|сафия|uzum|evos|oqtepa|bellissimo|max ?way|feed ?up|\bkfc\b|looo*k\b/i.test((s.brand || '') + ' ' + (s.name || ''))) return false;
  const u = RNG(((s.seed >>> 0) ^ SALT) >>> 0)(), a = areaOf(s), lv = s.levels || 1, tag = s.tag || '';
  if (s.kind === 'MALL') return true;
  if (s.kind === 'RETAIL') return s.struct === 'PUBLIC' && (lv >= 4 || a > 2500) ? true : u < (s.struct === 'BLOCK' ? 0.35 : 0.4);
  if (s.kind === 'OFFICE') return u < (s.shop ? 0.6 : lv >= 3 ? 0.25 : 0.08);
  if (s.kind === 'GROCERY') return lv >= 3 && a >= 600 && ['', 'supermarket', 'department_store', 'mall', 'general'].includes(tag) && u < 0.6;
  return false;
}

// ------------------------------------------------------------------------------------------------ plan
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function analyse(s) {
  const { nx, nz, mask } = s, at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx] === 1;
  const jf = new Int32Array(nx).fill(-1), dep = new Int32Array(nx);
  for (let i = 0; i < nx; i++) { for (let j = nz - 1; j >= 0; j--) if (at(i, j)) { jf[i] = j; break; } if (jf[i] >= 0) { let d = 0; while (at(i, jf[i] - d)) d++; dep[i] = d; } }
  const df = new Int16Array(nx * nz).fill(-1); let n = 0, first = -1;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (at(i, j)) { df[i + j * nx] = jf[i] - j; n++; if (first < 0) first = i + j * nx; }
  // one piece? (a footprint in several parts goes to another family)
  const seen = new Uint8Array(nx * nz), q = [first]; seen[first] = 1; let cnt = 0;
  while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx; cnt++; for (const [a, b] of N4) if (at(i + a, j + b) && !seen[i + a + (j + b) * nx]) { seen[i + a + (j + b) * nx] = 1; q.push(i + a + (j + b) * nx); } }
  const deps = [...dep].filter((d) => d > 0).sort((a, b) => a - b);
  return { nx, nz, mask, at, jf, dep, df, n, connected: cnt === n, depth: deps[Math.floor(deps.length / 2)] || 0 };
}
// Outside edges with side, inside cell, street flag (front edge of the frontmost cell of its column) and their run along the line.
function outsideEdges(A) {
  const lv = { walls: [] }; perimeter(lv, A.nx, A.nz, A.mask, (i, j, axis, face, side) => side);
  const E = lv.walls.map(([i, j, axis, face, side]) => {
    const ci = axis ? (face > 0 ? i - 1 : i) : i, cj = axis ? j : face > 0 ? j - 1 : j;
    return { i, j, axis, face, side, ci, cj, c: ci + cj * A.nx, street: axis === 0 && face > 0 && cj === A.jf[ci], t: axis ? j : i, line: axis ? i : j };
  });
  const groups = new Map(); for (const e of E) { const k = e.axis + ':' + e.face + ':' + e.line; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  for (const list of groups.values()) { list.sort((p, q) => p.t - q.t); let s0 = 0;
    for (let n = 1; n <= list.length; n++) if (n === list.length || list[n].t !== list[n - 1].t + 1) { for (let t = s0; t < n; t++) { list[t].idx = t - s0; list[t].len = n - s0; } s0 = n; } }
  return E;
}
// Stair core: a block of 2 x 7 cells (flights of up to 5 cells with a landing row at each end) plus a ring of cells on at least
// one long side, all inside the footprint. Flights along z (axis 1) in deep buildings, along x (axis 0) in shallow ones; the
// block sits behind the shop units where it can, near the middle of the street front.
function findCore(A, dU, xmid, avoid) {
  const { nx, nz, at, df } = A, L = 7; let best = null;
  const all = (cells) => cells.every(([i, j]) => at(i, j));
  for (const axis of [1, 0]) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const block = [], sideA = [], sideB = [];
    for (let a = 0; a < L; a++) for (let b = 0; b < 2; b++) block.push(axis ? [i + b, j + a] : [i + a, j + b]);
    for (let a = 0; a < L; a++) { sideA.push(axis ? [i - 1, j + a] : [i + a, j - 1]); sideB.push(axis ? [i + 2, j + a] : [i + a, j + 2]); }
    if (!all(block)) continue; const okA = all(sideA), okB = all(sideB); if (!okA && !okB) continue;
    let dmin = 99, xs = 0, hit = 0; for (const [a, b] of block) { dmin = Math.min(dmin, df[a + b * nx]); xs += a; if (avoid && avoid.has(a + b * nx)) hit++; }
    const xc = xs / block.length + 0.5, pref = A.depth >= 10 ? 1 : 0;
    const sc = -Math.abs(xc - xmid) * 0.6 - (dmin < dU ? 40 + (dU - dmin) * 6 : 0) - (axis !== pref ? 6 : 0) + (okA && okB ? 1.5 : 0) - hit * 4 - (dmin === 0 ? 30 : 0);
    if (!best || sc > best.sc) best = { sc, axis, i, j, block, ring: [...(okA ? sideA : []), ...(okB ? sideB : [])] };
  }
  return best;
}
// Switchback flights in the block (the rule of addStairs in grid_base.js): from the landing at one end, the first flight rises
// along the first column, the next returns along the second column from beside its top, and so on; the floor above each flight
// is left open. Returns the cells of every flight per level.
function addCore(bp, core) {
  const nx = bp.nx, { axis, i, j } = core; let col = 0, dir = 1, pos = (axis ? j : i) + 1; const flights = [];
  for (let k = 0; k < bp.levels.length - 1; k++) {
    const len = stairCells(bp.levels[k].h), lo = dir > 0 ? pos : pos - len + 1, cells = [];
    if (axis) bp.levels[k].stairs.push([i + col, pos, dir > 0 ? 1 : 3, len]); else bp.levels[k].stairs.push([pos, j + col, dir > 0 ? 0 : 2, len]);
    for (let d = 0; d < len; d++) { const c = axis ? i + col + (lo + d) * nx : lo + d + (j + col) * nx; cells.push(c); bp.levels[k + 1].floor[c] = 0; }
    flights.push(cells);
    pos = dir > 0 ? pos + len - 1 : pos - len + 1; col ^= 1; dir = -dir;
  }
  return flights;
}
// Zones of one level: id 0 = the hall (core, ring, lobby / corridor); rooms are runs of `span` columns on each side of `split`
// (a row: cells in front of it / behind it), cut into connected pieces; pieces under 3 cells join a neighbour.
function zonesOf(A, hall0, side, span, R, seed) {
  const { nx, nz, mask } = A, N = nx * nz, id = new Int32Array(N).fill(-1);
  // the hall is the part of `hall` connected to the core (seed cell); pieces cut off from it (a corridor row crossing a courtyard)
  // become corridor zones of their own, which get doors like rooms
  { const q = [seed]; id[seed] = 0; while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx;
    for (const [a, b] of N4) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue; const d = ii + jj * nx; if (id[d] < 0 && hall0.has(d)) { id[d] = 0; q.push(d); } } } }
  const hall = [...hall0].filter((c) => id[c] === 0), loose = new Set([...hall0].filter((c) => id[c] < 0));
  const bounds = new Int32Array(nx); for (let i = 0, seg = 0, n = 0, sp = R.pick(span); i < nx; i++) { if (n >= sp) { seg++; n = 0; sp = R.pick(span); } bounds[i] = seg; n++; }
  const key = (c) => (loose.has(c) ? -1 : side(c) * 1000 + bounds[c % nx]);
  let next = 1; const info = [{ kind: 'hall', cells: hall }];
  for (let c0 = 0; c0 < N; c0++) {
    if (!mask[c0] || id[c0] >= 0) continue; const k0 = key(c0), z = next++, q = [c0], cells = []; id[c0] = z;
    while (q.length) { const c = q.pop(), i = c % nx, j = (c - i) / nx; cells.push(c);
      for (const [a, b] of N4) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue; const d = ii + jj * nx; if (mask[d] && id[d] < 0 && key(d) === k0) { id[d] = z; q.push(d); } } }
    info[z] = { kind: loose.has(c0) ? 'hall' : side(c0) ? 'front' : 'back', cells };
  }
  // tiny pieces join the neighbour they share most edges with (the hall first on a tie)
  for (let z = 1; z < info.length; z++) {
    const I = info[z]; if (!I || I.cells.length >= 3) continue; const cnt = new Map();
    for (const c of I.cells) { const i = c % nx, j = (c - i) / nx; for (const [a, b] of N4) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue; const d = id[ii + jj * nx]; if (d >= 0 && d !== z) cnt.set(d, (cnt.get(d) || 0) + (d === 0 ? 1.5 : 1)); } }
    const to = [...cnt.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]; if (!to) continue;
    for (const c of I.cells) { id[c] = to[0]; info[to[0]].cells.push(c); } info[z] = null;
  }
  return { id, info };
}
// Interior walls between zones, then doors outward from the reached zones (a breadth-first tree), never on an edge whose cell
// on either side is a stair flight cell. Returns the walls.
function wallsAndDoors(A, Z, reached, stairCellsSet) {
  const { nx, nz, mask } = A, walls = [], pairs = new Map();
  const add = (c1, c2, w) => { const a = Z.id[c1], b = Z.id[c2]; if (a === b) return; walls.push(w); const k = Math.min(a, b) + ':' + Math.max(a, b); if (!pairs.has(k)) pairs.set(k, []); if (!stairCellsSet.has(c1) && !stairCellsSet.has(c2)) pairs.get(k).push(w); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!mask[c]) continue;
    if (i + 1 < nx && mask[c + 1]) add(c, c + 1, [i + 1, j, 1, 0, 'wall']);
    if (j + 1 < nz && mask[c + nx]) add(c, c + nx, [i, j + 1, 0, 0, 'wall']); }
  const nb = new Map(); for (const k of pairs.keys()) { const [a, b] = k.split(':').map(Number); (nb.get(a) || nb.set(a, []).get(a)).push(b); (nb.get(b) || nb.set(b, []).get(b)).push(a); }
  const q = [...reached].sort((a, b) => a - b);
  while (q.length) { const a = q.shift();
    for (const b of (nb.get(a) || []).sort((x, y) => x - y)) { if (reached.has(b)) continue; const list = pairs.get(Math.min(a, b) + ':' + Math.max(a, b)); if (!list.length) continue;
      list[Math.floor(list.length / 2)][4] = 'door'; reached.add(b); q.push(b); } }
  return walls;
}

// ------------------------------------------------------------------------------------------------ the generator
const SHOPPING = ['MALL', 'RETAIL', 'GROCERY'];
function gen(s, variant) {
  if (!gfAccept(s)) return null;
  const A = analyse(s); if (!A.connected || A.depth < 4) return null;
  const { nx, nz, at, df, jf } = A, N = nx * nz, R = RNG(((s.seed >>> 0) ^ (SALT * 7)) >>> 0), n = Math.max(2, Math.min(6, s.levels || 2));
  const shopping = SHOPPING.includes(s.kind), shopsBelow = shopping || s.shop;
  const E = outsideEdges(A);
  // main street run: the longest run of street edges, preferring the street-most line
  const runs = []; { const st = E.filter((e) => e.street).sort((p, q) => p.j - q.j || p.i - q.i); let r = null;
    for (const e of st) { if (r && e.j === r.j && e.i === r.b) { r.b++; r.edges.push(e); } else { r = { a: e.i, b: e.i + 1, j: e.j, edges: [e] }; runs.push(r); } } }
  if (!runs.length) return null;
  const jmax = Math.max(...runs.map((r) => r.j)); runs.sort((p, q) => (q.b - q.a - 2.5 * (jmax - q.j)) - (p.b - p.a - 2.5 * (jmax - p.j)) || p.a - q.a); const run = runs[0];
  // corner tower (variant c): 3-4 x 3-4 cells at one end of the main run where the footprint ends (a real corner)
  let tower = null;
  if (variant === 'c') {
    const tw = run.b - run.a >= 12 ? 4 : 3, td = Math.min(tw, A.depth - 1);
    for (const end of R.chance(0.5) ? ['l', 'r'] : ['r', 'l']) {
      const i0 = end === 'l' ? run.a : run.b - tw, jt = run.j - 1, cells = [];
      if (end === 'l' ? at(i0 - 1, jt) : at(i0 + tw, jt)) continue;
      for (let a = 0; a < tw; a++) for (let b = 0; b < td; b++) cells.push([i0 + a, jt - b]);
      if (td >= 3 && cells.every(([i, j]) => at(i, j) && jf[i] === jt)) { tower = { end, i0, i1: i0 + tw, j0: jt - td + 1, j1: jt + 1, set: new Set(cells.map(([i, j]) => i + j * nx)) }; break; }
    }
    if (!tower) return null;
  }
  // storeys: a 4.5 m ground floor; 4.5 m sales floors in shopping buildings up to 4 storeys, 3.0 m office floors otherwise
  const hUp = shopping && n <= 4 ? 4.5 : 3.0;
  const style = (() => { let r = R() * STYLE_W.reduce((t, x) => t + x[1], 0); for (const [nm, w] of STYLE_W) { r -= w; if (r <= 0) return nm; } return 'gf_silver'; })();
  const bp = newBlueprint(nx, nz, style, n, hUp); bp.seed = s.seed; bp.base = 0.15; bp.roofMask = s.mask; bp.stairStyle = 2; bp.levels[0].h = 4.5;
  for (const L of bp.levels) L.floor.set(s.mask);
  // shop units are dU cells deep, the core sits behind them
  let dU = Math.max(3, Math.min(6, Math.round(A.depth * 0.45))); if (A.depth - dU < 3) dU = Math.max(2, A.depth - 3);
  const xmid = (run.a + run.b) / 2, core = findCore(A, dU, xmid, tower && tower.set); if (!core) return null;
  const flights = addCore(bp, core), blockSet = new Set(core.block.map(([i, j]) => i + j * nx)), ringSet = new Set(core.ring.map(([i, j]) => i + j * nx));
  const coreHall = new Set([...blockSet, ...ringSet]), coreSeed = core.block[0][0] + core.block[0][1] * nx;
  const flightOn = (k) => new Set([...(flights[k] || []), ...(k > 0 ? flights[k - 1] : [])]);      // cells of this level's flight and the opening of the one below
  // main entrance: 2 cells (1 on short runs) near the core's x, on cells not taken by the core block
  const w = run.b - run.a >= 4 ? 2 : 1, xc = core.block.reduce((t, [i]) => t + i, 0) / core.block.length;
  const ents = []; for (let i = run.a; i + w <= run.b; i++) { let ok = true; for (let t = 0; t < w; t++) if (blockSet.has(i + t + (run.j - 1) * nx) || (tower && tower.set.has(i + t + (run.j - 1) * nx))) ok = false; if (ok) ents.push(i); }
  if (!ents.length) return null;
  const e0 = ents.sort((p, q) => Math.abs(p + w / 2 - xc - 1) - Math.abs(q + w / 2 - xc - 1) || p - q)[0], ej = run.j - 1;
  // lobby: shortest path of cells from the entrance to the core hall, two cells wide through the shop strip
  const lobby = new Set(); { const prev = new Int32Array(N).fill(-2), q = []; for (let t = 0; t < w; t++) { const c = e0 + t + ej * nx; prev[c] = -1; q.push(c); }
    let hit = -1; for (let h = 0; h < q.length && hit < 0; h++) { const c = q[h]; if (coreHall.has(c)) { hit = c; break; } const i = c % nx, j = (c - i) / nx;
      for (const [a, b] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) { const ii = i + a, jj = j + b; if (!at(ii, jj)) continue; const d = ii + jj * nx; if (prev[d] !== -2 || flights[0].includes(d)) continue; prev[d] = c; q.push(d); } }
    if (hit < 0) return null; for (let c = hit; c >= 0; c = prev[c]) lobby.add(c);
    for (const c of [...lobby]) { const i = c % nx; if (df[c] < dU) for (let t = 0; t < w; t++) if (at(e0 + t, (c - i) / nx)) lobby.add(e0 + t + ((c - i) / nx) * nx); } }
  const isOffice = !shopping;
  // ---- zones per level
  const zones = [];
  { const hall = new Set([...coreHall, ...lobby]); const Z = zonesOf(A, hall, (c) => (df[c] < dU ? 1 : 0), shopping ? [4, 5, 6] : [4, 5], R, coreSeed); zones.push(Z); }
  // corridor band of the upper floors: the landing row of the block nearest the middle of the depth (axis 1), or the ring row
  // (axis 0), across the whole footprint; a second row in deep buildings
  let band = []; { const B = core.block, rowsB = B.map(([, j]) => j), j0 = Math.min(...rowsB), j1 = Math.max(...rowsB);
    const mid = Math.max(...[...jf].filter((v) => v >= 0)) - A.depth / 2;
    let rows = core.axis ? [j0, j1] : [...new Set(core.ring.map(([, j]) => j))]; rows.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)); const jb = rows[0];
    band = [jb]; if (A.depth >= 12) band.push(jb + (jb < mid ? 1 : -1)); }
  const bandSet = new Set(); for (const jb of band) for (let i = 0; i < nx; i++) if (at(i, jb)) bandSet.add(i + jb * nx);
  const openPlan = isOffice && R.chance(variant === 'b' ? 0.25 : 0.45);
  for (let k = 1; k < n; k++) { const hall = new Set([...coreHall, ...bandSet]); zones.push(zonesOf(A, hall, (c) => ((c - c % nx) / nx > band[0] ? 1 : 0), openPlan ? [9, 12] : shopping ? [4, 5, 6] : [3, 4], R, coreSeed)); }
  // ---- outside walls
  const doorOf = new Map();                         // unit zone -> its street door edge
  const Z0 = zones[0], units = new Map();         // shop units: zone -> { cells, edges (street), trade }
  for (const e of E) if (e.street) { const z = Z0.id[e.c]; if (z > 0 && Z0.info[z].kind === 'front') { if (!units.has(z)) units.set(z, { z, edges: [] }); units.get(z).edges.push(e); } }
  for (const u of units.values()) { u.edges.sort((p, q) => p.j - q.j || p.i - q.i); const ed = u.edges.filter((e) => !blockSet.has(e.c)); if (ed.length) doorOf.set(u.z, ed[Math.floor((ed.length - 1) / 2)]); }
  // trades: places mapped in the building first (public buildings; fam_retail.js gives tenants of blocks their units), then random
  const pois = (s.pois || []).map((p) => POI_TRADE[p[0]]).filter(Boolean); let pi = 0;
  const unitList = [...units.values()].sort((p, q) => p.edges[0].i - q.edges[0].i);
  for (const u of unitList) {
    if (shopsBelow || Math.abs(u.edges[0].i - e0) <= 6 && pi < 2) { u.trade = pi < pois.length ? pois[pi] : isOffice && !s.shop ? R.pick(['bank', 'cafe', 'pharm', 'phone']) : pickW(R, TRADE_W); pi++; }
  }
  const back = (() => { const c = E.filter((e) => !e.street && e.side !== 'front' && Z0.id[e.c] === 0 && !blockSet.has(e.c) && !lobby.has(e.c));
    const b = c.filter((e) => e.side === 'back'); const l = b.length ? b : c; if (l.length) return l[Math.floor(l.length / 2)];
    const o = E.filter((e) => !e.street && !blockSet.has(e.c)); return o.length ? o[Math.floor(o.length / 2)] : null; })();
  const framed = variant === 'a' && R.chance(0.5);                  // (a): the curtain wall either sits in a frame of panels or wraps round the corners
  const sideGlass = (e) => variant === 'a' && !framed && e.axis === 1 && df[e.c] <= 1;
  for (let k = 0; k < n; k++) {
    const L = bp.levels[k], Z = zones[k];
    for (const e of E) {
      const inTower = tower && tower.set.has(e.c) && (e.street || (e.axis === 1 && (tower.end === 'l' ? e.face < 0 : e.face > 0)));
      let p;
      if (k === 0) {
        const z = Z.id[e.c], u = units.get(z);
        if (e.street && e.j - 1 === ej && e.i >= e0 && e.i < e0 + w) p = 'gf_entry';
        else if (u && doorOf.get(z) === e) p = 'gf_shop_door';
        else if (e === back) p = 'door';
        else if (e.street) p = u && u.trade ? 'gf_shop' : 'gf_glass';
        else if (inTower || sideGlass(e)) p = 'gf_glass';
        else if (variant === 'b' && e.axis === 1 && df[e.c] < dU) p = 'gf_ribbon';
        else p = e.idx % 3 === 1 && !blockSet.has(e.c) ? 'win' : 'gf_acp';
      } else {
        const frame = framed && e.street && e.len >= 8 && (e.idx === 0 || e.idx === e.len - 1);
        if (inTower) p = 'gf_glass';
        else if (e.street) p = variant === 'a' ? (frame ? 'gf_acp' : 'gf_glass') : 'gf_ribbon';
        else if (sideGlass(e)) p = 'gf_glass';
        else if (variant !== 'a' && e.axis === 1 && df[e.c] <= Math.max(2, A.depth * 0.5)) p = 'gf_ribbon';
        else if (e.side === 'back') p = e.idx % 2 === 1 ? 'win' : 'gf_acp';
        else p = e.idx % 2 === 1 ? 'win_tall' : 'gf_acp';
      }
      L.walls.push([e.i, e.j, e.axis, e.face, p]);
      if (k > 0 && /^win/.test(p) && R.chance(0.22)) L.att.push([e.i, e.j, e.axis, e.face, 'ac']);
      if (inTower && (e.idx % 2 === 0)) L.att.push([e.i, e.j, e.axis, e.face, 'gf_fin']);
      else if (k > 0 && variant === 'a' && e.street && p === 'gf_glass' && e.idx % 2 === 0 && bp.style !== 'gf_graphite') L.att.push([e.i, e.j, e.axis, e.face, 'gf_fin', { d: 0.22 }]);
    }
    // inside walls and doors: from the hall (and, on the ground floor, from every unit with its own street door)
    const reached = new Set([0]); if (k === 0) for (const z of doorOf.keys()) reached.add(z);
    L.walls.push(...wallsAndDoors(A, Z, reached, flightOn(k)));
  }
  // ground floor dressing: the sign band over the street front (a sign per shop unit), the canopy over the entrance
  const L0 = bp.levels[0]; const signAt = new Map();
  for (const u of unitList) {
    const col = R.pick(FASCIA), m = u.edges.length, mid = Math.floor((m - 1) / 2), wd = Math.min(3.6, m * CELL - 0.5);
    const t = u.trade && TRADE[u.trade], sg = t && (() => { const [atl, word] = R.pick(t.signs); return signOf(word, atl); })();
    u.edges.forEach((e, q) => { const opt = { col, ends: (q === 0 ? 'l' : '') + (q === m - 1 ? 'r' : '') };
      if (sg && q === mid) { const a = m % 2 ? CELL / 2 - wd / 2 : CELL - wd / 2; opt.sign = { ...sg, a, b: a + wd }; signAt.set(u.z, opt); }
      L0.att.push([e.i, e.j, 0, 1, 'gf_band', opt]); });
  }
  for (const e of E) if (e.street && !units.has(Z0.id[e.c])) L0.att.push([e.i, e.j, 0, 1, 'gf_band', { col: STYLE_FASCIA(bp.style), light: e.i >= e0 - 1 && e.i <= e0 + w }]);
  L0.att.push([e0, run.j, 0, 1, 'gf_canopy', { n: w, d: w === 2 ? 2.2 : 1.6 }]);
  bp.roof = { type: 'flat', parapet: true };
  bp.draw = roofKit(bp, A, R, core, tower);
  // rooms: halls, shop units with their trade, store rooms behind the units, sales floors upstairs (shopping kinds), offices
  const tradeOf = new Map(); for (const u of unitList) if (u.trade) tradeOf.set(u.z, u.trade);
  const upTrade = new Map();
  bp.gfPlan = { variant, zones, units: unitList, core, tower, entrance: [e0, ej, w], signAt, flights };
  bp.roomType = (k, room, type) => {
    const kk = k - (bp.basement ? 1 : 0); if (kk < 0 || !zones[kk]) return type;
    const Z = zones[kk], cnt = new Map(); for (const c of room.cells) { const z = Z.id[c]; if (z >= 0) cnt.set(z, (cnt.get(z) || 0) + 1); }
    const z = [...cnt.entries()].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0]; if (z === undefined) return type;
    if (z === 0) return kk === 0 ? (isOffice ? 'lobby' : 'mkt_hall') : isOffice ? 'corridor' : 'mkt_hall';
    if (Z.info[z] && Z.info[z].kind === 'hall') return isOffice ? 'corridor' : 'mkt_hall';
    if (room.cells.length <= 3) return 'bath';
    if (type === 'corridor') return isOffice ? 'corridor' : 'mkt_hall';           // a strip with doors at both ends stays a passage
    if (kk === 0) {
      if (bp.tenants && bp.tenants.some((t) => room.cells.some((c) => t.cells.has(c)))) return type;          // a mapped place's unit (fam_retail.js)
      if (tradeOf.has(z)) return TRADE[tradeOf.get(z)].prog;
      if (isOffice) return Z.info[z] && Z.info[z].kind === 'back' && room.cells.length <= 6 ? 'storage' : 'office';
      if (room.cells.length <= 6) return 'retail_staff';
      const key = '0:' + z; if (!upTrade.has(key)) { const r = RNG(((s.seed >>> 0) * 31 + z * 131) >>> 0); upTrade.set(key, r.chance(0.3) ? 'mkt_stock' : TRADE[pickW(r, UPPER_TRADES)].prog); }
      return upTrade.get(key);                                   // inner shops off the lobby hall, some store rooms
    }
    if (isOffice) return type || 'office';
    const key = kk + ':' + z; if (!upTrade.has(key)) { const r = RNG(((s.seed >>> 0) * 31 + kk * 977 + z * 131) >>> 0); upTrade.set(key, r.chance(0.12) ? 'mkt_stock' : TRADE[pickW(r, UPPER_TRADES)]?.prog || 'shop'); }
    return upTrade.get(key);
  };
  return bp;
}
const STYLE_FASCIA = (st) => ({ gf_silver: grey(0.1), gf_white: [0.16, 0.17, 0.19], gf_sand: [0.2, 0.17, 0.14], gf_champagne: hex(0x2a2018), gf_graphite: grey(0.04) })[st] || grey(0.1);

// Roof: a stair house over the core (composite cladding, a steel door), condensers and a few bigger air-handling units, the glass
// crown of the corner tower. Light shapes only at far detail.
function roofKit(bp, A, R, core, tower) {
  const { nx, at } = A, top = bp.base + bp.levels.reduce((t, L) => t + L.h, 0);
  const bi = core.block.map(([i]) => i), bj = core.block.map(([, j]) => j), hut = [Math.min(...bi), Math.min(...bj), Math.max(...bi) + 1, Math.max(...bj) + 1];
  const used = new Set(); for (let i = hut[0] - 1; i <= hut[2]; i++) for (let j = hut[1] - 1; j <= hut[3]; j++) used.add(i + j * nx);
  if (tower) for (const c of tower.set) used.add(c);
  const units = []; const area = A.n * CELL * CELL, want = Math.max(2, Math.min(12, Math.round(area / 220)));
  const cand = []; for (const [i0, j0, i1, j1] of rects(nx, A.nz, A.mask)) for (let i = i0 + 1; i < i1 - 1; i++) for (let j = j0 + 1; j < j1 - 1; j++) cand.push([i, j]);
  for (let t = 0; t < want * 4 && units.length < want && cand.length; t++) {
    const [i, j] = cand[Math.floor(R() * cand.length)], big = R.chance(0.25); if (used.has(i + j * nx) || (big && (!at(i + 1, j) || used.has(i + 1 + j * nx)))) continue;
    used.add(i + j * nx); if (big) used.add(i + 1 + j * nx); units.push([i, j, big, R.chance(0.5)]);
  }
  const ext = bp.style, tint = { gf_silver: [0.72, 0.74, 0.76], gf_white: [0.88, 0.88, 0.86], gf_sand: [0.8, 0.73, 0.6], gf_champagne: [0.66, 0.56, 0.4], gf_graphite: [0.25, 0.26, 0.27] }[ext] || grey(0.75);
  const crown = tower ? (() => { const out = []; const i0 = tower.i0, i1 = tower.i1, j0 = tower.j0, j1 = tower.j1;
    out.push([[i0 * CELL, j1 * CELL + ZG], [i1 * CELL, j1 * CELL + ZG]]);                                                   // street face
    const xs = tower.end === 'l' ? i0 * CELL - ZG : i1 * CELL + ZG; out.push(tower.end === 'l' ? [[xs, j0 * CELL], [xs, j1 * CELL]] : [[xs, j1 * CELL], [xs, j0 * CELL]]);
    return out; })() : null;
  return (g, lod) => {
    const [x0, z0, x1, z1] = [hut[0] * CELL + 0.3, hut[1] * CELL + 0.3, hut[2] * CELL - 0.3, hut[3] * CELL - 0.3];
    g.box('public_acp', x0, top, z0, x1, top + 2.7, z1, { skip: 'y', color: tint });
    if (lod < 2) { g.box('metal_paint', x0 - 0.1, top + 2.7, z0 - 0.1, x1 + 0.1, top + 2.8, z1 + 0.1, { skip: 'y', color: grey(0.35) }); if (!lod) g.box('metal_paint', x0 + 0.4, top, z1, x0 + 1.4, top + 2.1, z1 + 0.02, { only: 'Z', color: grey(0.3) }); }
    for (const [i, j, big, rot] of units) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      if (big) { g.box('metal_corrugated', x - 0.6, top + 0.25, z - 0.7, x + CELL + 0.6, top + 1.75, z + 0.7, { skip: 'y', color: grey(0.86) }); if (!lod) g.box('metal_paint', x - 0.7, top, z - 0.75, x + CELL + 0.7, top + 0.25, z + 0.75, { skip: 'yY', color: grey(0.3) }); continue; }
      if (lod > 1) continue;
      const [hx, hz] = rot ? [0.5, 0.4] : [0.4, 0.5];
      g.box('metal_paint', x - hx, top + 0.15, z - hz, x + hx, top + 1.0, z + hz, { skip: 'y', color: grey(0.88) });
      if (!lod) { g.cyl('metal_dark', x, z, top + 1.0, top + 1.03, 0.3, 0.3, { seg: 8, caps: 't' }); g.box('metal_paint', x - hx, top, z - hz, x + hx, top + 0.15, z + hz, { only: 'xXzZ', color: grey(0.3) }); }
    }
    if (crown) {
      const yb = top + 0.62, yt = top + (lod > 1 ? 2.6 : 2.6);
      for (const [[ax, az], [bx, bz]] of crown) {
        g.quad('glass', [ax, yb, az], [bx, yb, bz], [bx, yt, bz], [ax, yt, az], { color: (STYLES_GT[ext] || [1, 1, 1]), double: lod < 1, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] });
        if (lod > 1) continue;
        const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, nxv = -uz, nzv = ux;      // outward normal
        g.box('frame', Math.min(ax, bx) - 0.06, yt, Math.min(az, bz) - 0.06, Math.max(ax, bx) + 0.06, yt + 0.12, Math.max(az, bz) + 0.06, { color: STYLES_MULL[ext] || grey(0.15) });
        if (!lod) for (let t = 0; t <= len + 0.01; t += CELL) { const px = ax + ux * t + nxv * 0.05, pz = az + uz * t + nzv * 0.05; g.box('frame', px - 0.04, yb, pz - 0.04, px + 0.04, yt, pz + 0.04, { skip: 'yY', color: STYLES_MULL[ext] || grey(0.15) }); }
      }
    }
  };
}
const STYLES_GT = { gf_silver: [1, 1, 1], gf_white: [0.85, 1.0, 0.95], gf_sand: [1.05, 1.0, 0.92], gf_champagne: [1.25, 1.0, 0.8], gf_graphite: [1.05, 1.0, 0.95] };
const STYLES_MULL = { gf_silver: grey(0.16), gf_white: [0.5, 0.52, 0.53], gf_sand: grey(0.22), gf_champagne: hex(0x3a2c20), gf_graphite: grey(0.05) };

// The places mapped in a block take its ground-floor units (fam_retail.js tenantsOf, run just before this hook): the unit's sign
// follows its tenant's trade. (Chain tenants get their own branded front from fam_retail.js, which removes our band there.)
const PROG_TRADE = Object.fromEntries(Object.entries(TRADE).map(([k, t]) => [t.prog, k]));
GEN_HOOKS.after.push((bp) => {
  if (!bp.gfPlan || !bp.tenants) return;
  for (const t of bp.tenants) { if (t.look) continue; const tr = PROG_TRADE[t.prog]; if (!tr) continue;
    const u = bp.gfPlan.units.find((u) => [...bp.gfPlan.zones[0].info[u.z].cells].some((c) => t.cells.has(c))); if (!u) continue;
    const opt = bp.gfPlan.signAt.get(u.z); if (!opt) continue; const [atl, word] = TRADE[tr].signs[0], sg = signOf(word, atl); if (sg) opt.sign = { ...sg, a: opt.sign.a, b: opt.sign.b }; }
});

// ------------------------------------------------------------------------------------------------ registration
// One use range for all three variants; the weights split the family's share (15) between them. accept() decides per building.
const USE = { struct: ['PUBLIC', 'BLOCK'], kinds: ['MALL', 'RETAIL', 'OFFICE', 'GROCERY'], levels: [2, 6], area: [300, 6000], depth: [6, 400] };
defGenerator('gf_front', { use: { ...USE, weight: 6 }, gen: (s) => gen(s, 'a') });
defGenerator('gf_ribbon', { use: { ...USE, weight: 5 }, gen: (s) => gen(s, 'b') });
defGenerator('gf_corner', { use: { ...USE, weight: 4 }, gen: (s) => gen(s, 'c') });
