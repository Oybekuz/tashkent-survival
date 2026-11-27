// Tile worker: turns one OSM tile into render geometry, collision segments and gameplay metadata.
import { Geo } from './geo.js';
import { TILE, mulberry32, hash2, pointInPoly, polyArea, K, S, L } from './util.js';
import { LM_STYLE } from './lmstyle.js';

const WT = 0.26;          // exterior wall thickness
const BAY = 3.2, FH = 3.0; // facade bay width / upper floor height
const SEG_WALL = 0, SEG_DOOR = 1, SEG_WINDOW = 2, SEG_FURN = 3, SEG_ROUND = 4;

function xfer(list, g) { if (g) list.push(g.pos.buffer, g.nor.buffer, g.uv3.buffer, g.col.buffer, g.idx.buffer); }

// ------------------------------------------------------------------------------------------ profiles
const HOUSE_TINTS = [[236, 230, 214], [226, 214, 186], [240, 236, 228], [214, 222, 226], [232, 214, 200], [222, 226, 206], [238, 226, 196]];
const ROOF_TINTS = [[150, 70, 54], [120, 124, 128], [84, 110, 86], [140, 96, 70], [96, 108, 132], [168, 160, 150], [124, 62, 50]];
const BLOCK_TINTS = [[255, 255, 255], [236, 232, 220], [226, 232, 236], [240, 226, 204], [222, 232, 220], [244, 238, 226]];
const IND_TINTS = [[214, 220, 226], [190, 204, 214], [224, 220, 206], [186, 200, 186], [226, 206, 190]];

function pickStyle(b, rnd) {
  const r = rnd(), r2 = rnd(), r3 = rnd();
  const st = { win: L.PLASTER_WIN, plain: L.PLASTER, tint: [240, 236, 226], roof: 'flat', roofL: L.ROOF_FLAT, roofTint: [200, 200, 200], H0: 3.2 };
  const tint = (arr, x) => arr[Math.floor(x * arr.length) % arr.length];
  switch (b.s) {
    case S.HOUSE:
      st.H0 = 3.0;
      if (r < 0.28) { st.win = L.CLAY_WIN; st.plain = L.CLAY; st.tint = [244 + r2 * 10, 240, 232]; }
      else if (r < 0.4) { st.win = L.BRICK_WIN; st.plain = L.BRICK; st.tint = tint(BLOCK_TINTS, r2); }
      else st.tint = tint(HOUSE_TINTS, r2);
      st.roof = 'pitch'; st.roofL = L.ROOF_METAL; st.roofTint = tint(ROOF_TINTS, r3);
      break;
    case S.BLOCK:
      if (b.lv > 12) { if (r < 0.55) { st.win = st.plain = L.GLASS; } else { st.win = L.PLASTER_WIN; } }
      else if (r < 0.52) { st.win = L.PANEL_WIN; st.plain = L.PANEL; }
      else if (r < 0.9) { st.win = L.BRICK_WIN; st.plain = L.BRICK; }
      st.tint = tint(BLOCK_TINTS, r2);
      break;
    case S.PUBLIC:
      if (b.k === K.RELIGIOUS) { st.win = st.plain = L.PLASTER; st.tint = [248, 244, 232]; }
      else if (b.k === K.MALL || (b.lv > 6 && r < 0.6) || r < 0.14) { st.win = L.GLASS; st.plain = b.k === K.MALL ? L.CONCRETE : L.GLASS; }
      else if (r < 0.5) { st.win = L.OFFICE_WIN; st.plain = L.CONCRETE; }
      else if (r < 0.7) { st.win = L.BRICK_WIN; st.plain = L.BRICK; }
      st.tint = tint(BLOCK_TINTS, r2);
      st.H0 = b.area > 900 ? 4.2 : 3.4;
      break;
    case S.INDUSTRIAL:
      if (r < 0.6) { st.win = st.plain = L.METAL; st.tint = tint(IND_TINTS, r2); }
      else if (r < 0.8) { st.win = st.plain = L.CONCRETE; st.tint = [236, 236, 232]; }
      else { st.win = st.plain = L.BRICK; st.tint = [226, 210, 200]; }
      st.H0 = b.area > 300 ? 5.5 : 3.6; st.roofL = L.ROOF_METAL; st.roofTint = [170, 174, 178];
      break;
    case S.SMALL:
      if (r < 0.45) { st.win = st.plain = L.METAL; st.tint = tint(IND_TINTS, r2); }
      else if (r < 0.75) { st.win = st.plain = L.BRICK; st.tint = [230, 222, 206]; }
      else { st.win = st.plain = L.PLASTER; st.tint = tint(HOUSE_TINTS, r2); }
      st.H0 = 2.7; st.roofL = L.ROOF_METAL; st.roofTint = tint(ROOF_TINTS, r3);
      break;
    case S.CONSTRUCTION:
      st.win = st.plain = L.CONCRETE; st.tint = [226, 224, 220];
      break;
  }
  return st;
}

// windowProb, storefront, doorKind(0 wood 1 glass 2 metal), lockProb, partitions, floors, furniture
const PROF = {};
function prof(k, o) { PROF[k] = Object.assign({ wp: 0.6, front: false, door: 0, lock: 0.3, part: false, floor: [L.FLOOR_TILE], dens: 1 / 14, min: 2, max: 14, need: [], pool: ['crate'], rows: null }, o); }
prof(K.HOUSE, { wp: 0.62, lock: 0.42, part: true, floor: [L.FLOOR_WOOD, L.CARPET, L.FLOOR_WOOD], dens: 1 / 9, min: 3, max: 13, need: ['bed', 'fridge', 'counter', 'sink', 'wardrobe', 'stove'], pool: ['bookshelf', 'dresser', 'chest', 'sofa', 'table', 'medcab', 'bed', 'counter', 'wardrobe', 'chest', 'dresser'] });
prof(K.APT, { wp: 0.85, lock: 0.35, part: true, floor: [L.FLOOR_WOOD, L.FLOOR_TILE], dens: 1 / 11, min: 4, max: 22, need: ['bed', 'fridge', 'counter', 'sink', 'wardrobe', 'stove', 'bed', 'fridge'], pool: ['bookshelf', 'dresser', 'sofa', 'table', 'medcab', 'bed', 'counter', 'wardrobe', 'chest', 'locker'] });
prof(K.GROCERY, { wp: 0.9, front: true, door: 1, lock: 0.3, dens: 1 / 12, min: 3, max: 12, need: ['register', 'freezer', 'shelf_drink'], pool: ['shelf_food', 'shelf_food', 'shelf_drink', 'freezer', 'crate', 'fridge'], rows: ['shelf_food', 'shelf_food', 'shelf_drink', 'shelf_misc'] });
prof(K.FOOD, { wp: 0.85, front: true, door: 1, lock: 0.3, dens: 1 / 13, min: 3, max: 12, need: ['register', 'fridge', 'counter', 'stove', 'sink'], pool: ['table', 'table', 'table', 'freezer', 'tandoor', 'kazan', 'fridge', 'counter', 'crate', 'shelf_drink'] });
prof(K.MED, { wp: 0.8, front: false, door: 1, lock: 0.45, part: true, dens: 1 / 12, min: 3, max: 18, need: ['register', 'shelf_med', 'medcab', 'shelf_med'], pool: ['medcab', 'hbed', 'shelf_med', 'desk', 'locker', 'filing', 'hbed', 'sink'] });
prof(K.POLICE, { wp: 0.5, door: 2, lock: 0.75, part: true, dens: 1 / 13, min: 3, max: 16, need: ['gunlocker', 'desk', 'locker'], pool: ['locker', 'desk', 'filing', 'gunlocker', 'locker', 'crate', 'vending', 'medcab'] });
prof(K.HARDWARE, { wp: 0.5, front: true, door: 2, lock: 0.4, dens: 1 / 12, min: 3, max: 12, need: ['register', 'toolcab', 'shelf_tools'], pool: ['shelf_tools', 'crate', 'toolcab', 'metalshelf', 'crate'], rows: ['shelf_tools', 'shelf_tools', 'metalshelf'] });
prof(K.INDUSTRIAL, { wp: 0.2, door: 2, lock: 0.4, floor: [L.CONCRETE], dens: 1 / 40, min: 2, max: 16, need: ['crate', 'toolcab'], pool: ['crate', 'crate', 'metalshelf', 'metalshelf', 'toolcab', 'locker', 'desk'] });
prof(K.SCHOOL, { wp: 0.85, door: 0, lock: 0.35, part: true, floor: [L.FLOOR_WOOD], dens: 1 / 20, min: 3, max: 18, need: ['locker', 'bookshelf', 'desk'], pool: ['locker', 'bookshelf', 'desk', 'table', 'table', 'medcab', 'filing', 'vending', 'sink'] });
prof(K.OFFICE, { wp: 0.85, door: 1, lock: 0.4, part: true, dens: 1 / 18, min: 3, max: 18, need: ['desk', 'filing', 'desk'], pool: ['desk', 'filing', 'bookshelf', 'vending', 'sofa', 'table', 'locker', 'sink', 'medcab'] });
prof(K.RETAIL, { wp: 0.9, front: true, door: 1, lock: 0.35, dens: 1 / 13, min: 3, max: 12, need: ['register', 'shelf_clothes'], pool: ['shelf_clothes', 'shelf_misc', 'shelf_clothes', 'crate', 'wardrobe'], rows: ['shelf_clothes', 'shelf_misc', 'shelf_clothes'] });
prof(K.FUEL, { wp: 0.8, front: true, door: 1, lock: 0.2, dens: 1 / 10, min: 3, max: 8, need: ['register', 'shelf_food', 'shelf_drink'], pool: ['shelf_misc', 'vending', 'toolcab', 'crate'] });
prof(K.RELIGIOUS, { wp: 0.5, door: 0, lock: 0.1, floor: [L.CARPET], dens: 1 / 60, min: 1, max: 5, need: ['bookshelf'], pool: ['chest', 'bookshelf', 'sink'] });
prof(K.HOTEL, { wp: 0.85, door: 1, lock: 0.2, part: true, floor: [L.CARPET, L.FLOOR_TILE], dens: 1 / 13, min: 4, max: 20, need: ['register', 'bed', 'wardrobe', 'bed'], pool: ['bed', 'wardrobe', 'dresser', 'sofa', 'vending', 'fridge', 'table', 'medcab', 'sink'] });
prof(K.FIRE, { wp: 0.5, door: 2, lock: 0.3, floor: [L.CONCRETE], dens: 1 / 16, min: 3, max: 12, need: ['locker', 'toolcab', 'medcab'], pool: ['locker', 'toolcab', 'crate', 'bed', 'desk', 'medcab'] });
prof(K.CULTURE, { wp: 0.6, door: 1, lock: 0.3, dens: 1 / 50, min: 2, max: 12, need: ['register', 'vending'], pool: ['locker', 'vending', 'desk', 'bookshelf', 'sofa', 'crate'] });
prof(K.SHED, { wp: 0.12, door: 2, lock: 0.25, floor: [L.CONCRETE], dens: 1 / 10, min: 1, max: 3, need: ['crate'], pool: ['toolcab', 'crate', 'metalshelf'] });
prof(K.TRANSPORT, { wp: 0.8, front: true, door: 1, lock: 0.05, dens: 1 / 45, min: 2, max: 14, need: ['vending', 'register'], pool: ['locker', 'vending', 'crate', 'desk', 'sofa'] });
prof(K.CONSTRUCTION, { wp: 0, door: 3, lock: 0, floor: [L.CONCRETE], dens: 1 / 40, min: 1, max: 6, need: ['crate', 'toolcab'], pool: ['crate', 'metalshelf'] });
prof(K.MALL, { wp: 0.9, front: true, door: 1, lock: 0.1, dens: 1 / 22, min: 6, max: 26, need: ['register', 'vending', 'shelf_clothes', 'shelf_food', 'shelf_med', 'shelf_tools'], pool: ['shelf_clothes', 'shelf_misc', 'shelf_food', 'vending', 'crate', 'shelf_drink'], rows: ['shelf_clothes', 'shelf_food', 'shelf_misc', 'shelf_drink', 'shelf_tools', 'shelf_med'] });
prof(K.GUNSHOP, { wp: 0.4, front: true, door: 2, lock: 0.8, dens: 1 / 10, min: 3, max: 8, need: ['register', 'gunlocker', 'gunlocker'], pool: ['shelf_tools', 'crate', 'locker', 'gunlocker'] });
PROF[K.CANOPY] = PROF[K.SHED];

// furniture: [width along wall, depth, height, isContainer, blocksSight]
const FURN = {
  fridge: [0.72, 0.7, 1.8, 1], counter: [1.6, 0.6, 0.92, 1], stove: [0.62, 0.6, 0.9, 1], sink: [0.7, 0.55, 0.9, 0], wardrobe: [1.4, 0.6, 2.0, 1],
  bed: [1.05, 2.0, 0.55, 0], hbed: [0.95, 2.0, 0.7, 0], bookshelf: [1.2, 0.36, 1.9, 1], dresser: [1.0, 0.5, 0.9, 1], chest: [1.05, 0.55, 0.62, 1],
  sofa: [1.9, 0.85, 0.8, 0], table: [1.3, 0.8, 0.76, 0], medcab: [0.6, 0.24, 0.7, 1], shelf_food: [2.4, 0.6, 1.8, 1], shelf_drink: [2.4, 0.6, 1.8, 1],
  shelf_med: [2.4, 0.6, 1.8, 1], shelf_tools: [2.4, 0.6, 1.8, 1], shelf_clothes: [2.4, 0.6, 1.8, 1], shelf_misc: [2.4, 0.6, 1.8, 1],
  freezer: [1.8, 0.8, 0.9, 1], register: [1.5, 0.7, 1.0, 1], crate: [1.0, 1.0, 0.9, 1], metalshelf: [2.0, 0.6, 2.0, 1], toolcab: [0.9, 0.5, 1.6, 1],
  locker: [0.9, 0.5, 1.9, 1], gunlocker: [1.0, 0.5, 1.9, 1], desk: [1.5, 0.75, 0.76, 1], filing: [0.5, 0.6, 1.3, 1], vending: [0.95, 0.8, 1.9, 1],
  tandoor: [1.1, 1.1, 1.1, 1], kazan: [0.95, 0.95, 0.8, 1],
};
const PRODUCT = {
  shelf_food: [[196, 60, 48], [228, 180, 60], [240, 236, 220], [90, 150, 70], [210, 120, 50]],
  shelf_drink: [[60, 120, 190], [210, 60, 50], [240, 240, 240], [70, 160, 110], [230, 150, 40]],
  shelf_med: [[240, 240, 244], [120, 190, 210], [230, 90, 90], [240, 240, 244]],
  shelf_tools: [[60, 62, 66], [210, 150, 40], [170, 40, 36], [90, 96, 104]],
  shelf_clothes: [[60, 80, 130], [150, 60, 60], [220, 214, 200], [70, 110, 80], [40, 40, 46]],
  shelf_misc: [[150, 110, 190], [230, 200, 80], [90, 170, 190], [220, 110, 150], [240, 240, 240]],
};

function furnGeo(g, type, x, z, ang, rnd) {
  const [w, d, h] = FURN[type];
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (lx, ly, lz, sx, sy, sz, col, layer = L.WHITE) => g.box(x + lx * c - lz * s, ly, z + lx * s + lz * c, sx, sy, sz, ang, layer, col, 2);
  const WOODC = [[168, 128, 92], [140, 100, 70], [196, 160, 120], [110, 80, 58]][Math.floor(rnd() * 4)];
  switch (type) {
    case 'fridge': P(0, 0, 0, w, h, d, [232, 232, 228]); P(0, 1.15, d / 2 + 0.01, w - 0.04, 0.02, 0.02, [90, 90, 90]); P(w / 2 - 0.08, 0.6, d / 2 + 0.02, 0.03, 0.4, 0.03, [150, 150, 150]); P(w / 2 - 0.08, 1.3, d / 2 + 0.02, 0.03, 0.3, 0.03, [150, 150, 150]); break;
    case 'counter': P(0, 0, 0, w, h - 0.05, d, [214, 206, 190], L.WOOD); P(0, h - 0.05, 0.02, w + 0.04, 0.05, d + 0.04, [70, 66, 62]); P(-w / 4, 0.3, d / 2 + 0.01, 0.2, 0.03, 0.02, [60, 60, 60]); P(w / 4, 0.3, d / 2 + 0.01, 0.2, 0.03, 0.02, [60, 60, 60]); break;
    case 'stove': P(0, 0, 0, w, h, d, [226, 226, 222]); P(0, h, 0, w, 0.03, d, [30, 30, 32]); P(0, 0.2, d / 2 + 0.01, w - 0.14, 0.42, 0.02, [36, 36, 40]); break;
    case 'sink': P(0, 0, 0, w, h - 0.06, d, [220, 216, 206], L.WOOD); P(0, h - 0.06, 0, w, 0.06, d, [196, 200, 204]); P(0, h - 0.04, 0, w - 0.2, 0.05, d - 0.2, [120, 128, 134]); P(0, h, -d / 2 + 0.08, 0.04, 0.24, 0.04, [170, 174, 178]); P(0, h + 0.22, -d / 2 + 0.16, 0.04, 0.04, 0.2, [170, 174, 178]); break;
    case 'wardrobe': P(0, 0, 0, w, h, d, WOODC, L.WOOD); P(0, 0.08, d / 2 + 0.01, 0.02, h - 0.16, 0.02, [50, 36, 26]); P(-0.08, 0.95, d / 2 + 0.02, 0.03, 0.16, 0.03, [200, 180, 120]); P(0.08, 0.95, d / 2 + 0.02, 0.03, 0.16, 0.03, [200, 180, 120]); break;
    case 'bed': { const bl = [[150, 50, 50], [60, 90, 140], [90, 130, 90], [180, 150, 90], [120, 70, 120]][Math.floor(rnd() * 5)];
      P(0, 0, 0, w, 0.3, d, WOODC, L.WOOD); P(0, 0.3, 0, w - 0.06, 0.16, d - 0.06, [230, 228, 220]); P(0, 0.46, 0.3, w - 0.02, 0.06, d - 0.7, bl); P(0, 0.46, -d / 2 + 0.3, w - 0.3, 0.1, 0.36, [244, 242, 236]); P(0, 0, -d / 2 + 0.04, w, 0.95, 0.08, WOODC, L.WOOD); break; }
    case 'hbed': P(0, 0.35, 0, w, 0.08, d, [150, 156, 162]); P(0, 0.43, 0, w - 0.06, 0.14, d - 0.06, [236, 238, 240]); P(0, 0.57, -d / 2 + 0.3, w - 0.3, 0.08, 0.34, [250, 250, 250]);
      for (const lx of [-w / 2 + 0.05, w / 2 - 0.05]) for (const lz of [-d / 2 + 0.05, d / 2 - 0.05]) P(lx, 0, lz, 0.05, 0.35, 0.05, [130, 136, 142]); P(0, 0.35, -d / 2 + 0.02, w, 0.6, 0.04, [150, 156, 162]); break;
    case 'bookshelf': P(0, 0, -0.02, w, h, d - 0.04, WOODC, L.WOOD);
      for (let k = 0; k < 4; k++) { let lx = -w / 2 + 0.08; while (lx < w / 2 - 0.12) { const bw = 0.04 + rnd() * 0.07, bh = 0.2 + rnd() * 0.14; if (rnd() < 0.85) P(lx + bw / 2, 0.12 + k * 0.45, d / 2 - 0.06, bw, bh, 0.1, [60 + rnd() * 160, 50 + rnd() * 120, 40 + rnd() * 120]); lx += bw + 0.005; } } break;
    case 'dresser': P(0, 0, 0, w, h, d, WOODC, L.WOOD); for (let k = 0; k < 3; k++) { P(0, 0.12 + k * 0.27, d / 2 + 0.01, w - 0.1, 0.22, 0.015, [WOODC[0] * 0.8, WOODC[1] * 0.8, WOODC[2] * 0.8]); P(0, 0.22 + k * 0.27, d / 2 + 0.025, 0.14, 0.025, 0.02, [210, 190, 130]); } break;
    case 'chest': P(0, 0, 0, w, h, d, [130, 40, 36]); P(0, h, 0, w + 0.02, 0.04, d + 0.02, [196, 160, 80]); for (const lx of [-w / 2 + 0.1, 0, w / 2 - 0.1]) P(lx, 0, d / 2 + 0.005, 0.07, h, 0.012, [196, 160, 80]); P(0, h * 0.62, d / 2 + 0.02, 0.1, 0.12, 0.02, [220, 190, 110]); break;
    case 'sofa': { const sc = [[120, 70, 60], [70, 90, 110], [110, 104, 90], [80, 100, 80]][Math.floor(rnd() * 4)];
      P(0, 0, 0.05, w, 0.42, d - 0.1, sc); P(0, 0.42, -d / 2 + 0.12, w, 0.4, 0.22, sc); P(-w / 2 + 0.1, 0.42, 0.05, 0.2, 0.2, d - 0.1, sc); P(w / 2 - 0.1, 0.42, 0.05, 0.2, 0.2, d - 0.1, sc); break; }
    case 'table': P(0, h - 0.05, 0, w, 0.05, d, WOODC, L.WOOD); for (const lx of [-w / 2 + 0.06, w / 2 - 0.06]) for (const lz of [-d / 2 + 0.06, d / 2 - 0.06]) P(lx, 0, lz, 0.06, h - 0.05, 0.06, WOODC, L.WOOD); break;
    case 'medcab': P(0, 1.25, 0, w, h, d, [240, 240, 240]); P(0, 1.5, d / 2 + 0.005, 0.26, 0.08, 0.01, [200, 40, 40]); P(0, 1.41, d / 2 + 0.005, 0.08, 0.26, 0.01, [200, 40, 40]); break;
    case 'shelf_food': case 'shelf_drink': case 'shelf_med': case 'shelf_tools': case 'shelf_clothes': case 'shelf_misc': {
      const cols = PRODUCT[type];
      P(0, 0, 0, w, 0.12, d, [80, 82, 86]); P(0, 0.12, 0, 0.06, h - 0.12, d * 0.3, [200, 202, 204]);
      P(-w / 2 + 0.03, 0, 0, 0.05, h, d, [190, 192, 196]); P(w / 2 - 0.03, 0, 0, 0.05, h, d, [190, 192, 196]);
      for (let k = 0; k < 4; k++) {
        const y = 0.14 + k * 0.42; P(0, y, 0, w - 0.1, 0.03, d, [214, 216, 218]);
        let lx = -w / 2 + 0.1; while (lx < w / 2 - 0.3) { const bw = 0.16 + rnd() * 0.3; if (rnd() < 0.72) P(lx + bw / 2, y + 0.03, 0, bw - 0.02, 0.14 + rnd() * 0.16, d - 0.12, cols[Math.floor(rnd() * cols.length)]); lx += bw; }
      } break; }
    case 'freezer': P(0, 0, 0, w, h - 0.04, d, [236, 238, 240]); P(0, h - 0.04, 0, w, 0.04, d, [150, 190, 214]); P(0, 0.08, d / 2 + 0.005, w - 0.1, 0.1, 0.01, [40, 110, 170]); break;
    case 'register': P(0, 0, 0, w, h - 0.04, d, [120, 96, 72], L.WOOD); P(0, h - 0.04, 0, w + 0.04, 0.04, d + 0.04, [60, 56, 52]); P(w / 4, h, 0, 0.36, 0.2, 0.34, [50, 52, 56]); P(w / 4, h + 0.2, -0.1, 0.3, 0.16, 0.06, [30, 32, 36]); break;
    case 'crate': P(0, 0, 0, w, h, d, [176, 140, 96], L.WOOD); P(0, h * 0.45, d / 2 + 0.005, w, 0.1, 0.012, [130, 100, 66]); P(0, h * 0.45, -d / 2 - 0.005, w, 0.1, 0.012, [130, 100, 66]); break;
    case 'metalshelf': for (const lx of [-w / 2 + 0.03, w / 2 - 0.03]) for (const lz of [-d / 2 + 0.03, d / 2 - 0.03]) P(lx, 0, lz, 0.05, h, 0.05, [70, 90, 130]);
      for (let k = 0; k < 4; k++) { const y = 0.1 + k * 0.6; P(0, y, 0, w, 0.04, d, [200, 120, 40]); if (rnd() < 0.8) P((rnd() - 0.5) * (w - 0.9), y + 0.04, 0, 0.5 + rnd() * 0.3, 0.3 + rnd() * 0.15, d - 0.1, [168, 132, 90], L.WOOD); } break;
    case 'toolcab': P(0, 0, 0, w, h, d, [176, 40, 36]); for (let k = 0; k < 5; k++) P(0, 0.12 + k * 0.29, d / 2 + 0.008, w - 0.12, 0.03, 0.012, [220, 220, 220]); break;
    case 'locker': P(0, 0, 0, w, h, d, [130, 140, 150]); P(0, 0.05, d / 2 + 0.005, 0.015, h - 0.1, 0.01, [70, 76, 84]); for (const lx of [-w / 4, w / 4]) { P(lx, 1.5, d / 2 + 0.006, 0.22, 0.1, 0.01, [80, 86, 94]); P(lx + 0.12, 1.0, d / 2 + 0.012, 0.03, 0.1, 0.02, [40, 40, 44]); } break;
    case 'gunlocker': P(0, 0, 0, w, h, d, [62, 82, 60]); P(0, 0.05, d / 2 + 0.005, 0.015, h - 0.1, 0.01, [30, 40, 30]); P(0.14, 1.0, d / 2 + 0.014, 0.07, 0.14, 0.03, [200, 190, 120]); P(0, 1.6, d / 2 + 0.006, 0.4, 0.14, 0.01, [220, 200, 60]); break;
    case 'desk': P(0, h - 0.05, 0, w, 0.05, d, WOODC, L.WOOD); P(-w / 2 + 0.22, 0, 0, 0.42, h - 0.05, d - 0.06, WOODC, L.WOOD); P(w / 2 - 0.04, 0, 0, 0.05, h - 0.05, d - 0.06, WOODC, L.WOOD);
      for (let k = 0; k < 3; k++) P(-w / 2 + 0.22, 0.1 + k * 0.2, d / 2 - 0.02, 0.12, 0.02, 0.02, [200, 190, 150]); P(0.25, h, -0.1, 0.42, 0.3, 0.05, [28, 30, 34]); P(0.25, h, 0.1, 0.4, 0.02, 0.14, [60, 62, 66]); break;
    case 'filing': P(0, 0, 0, w, h, d, [150, 154, 150]); for (let k = 0; k < 3; k++) { P(0, 0.12 + k * 0.4, d / 2 + 0.006, w - 0.08, 0.32, 0.01, [130, 134, 130]); P(0, 0.3 + k * 0.4, d / 2 + 0.016, 0.14, 0.03, 0.02, [220, 220, 220]); } break;
    case 'vending': { const vc = rnd() < 0.5 ? [180, 40, 40] : [40, 90, 170];
      P(0, 0, 0, w, h, d, vc); P(-0.12, 0.6, d / 2 + 0.006, w - 0.36, 1.1, 0.01, [26, 30, 36]); P(w / 2 - 0.12, 1.0, d / 2 + 0.008, 0.12, 0.3, 0.012, [200, 200, 200]); P(-0.12, 0.2, d / 2 + 0.008, w - 0.4, 0.18, 0.012, [20, 20, 22]);
      for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) P(-0.36 + j * 0.16, 0.72 + k * 0.32, d / 2 + 0.012, 0.09, 0.2, 0.01, [80 + rnd() * 170, 80 + rnd() * 170, 60 + rnd() * 160]); break; }
    case 'tandoor': g.cyl(x, 0, z, 0.55, 0.5, 0.5, 10, L.CLAY, [236, 220, 200]); g.blob(x, 0.5, z, 0.5, 0.55, 8, 4, [196, 158, 112], [0]); g.cyl(x, 0.95, z, 0.2, 0.2, 0.12, 8, L.WHITE, [40, 30, 24], true); break;
    case 'kazan': for (let k = 0; k < 3; k++) { const a = k * 2.094; P(Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36, 0.06, 0.45, 0.06, [50, 50, 52]); }
      g.cyl(x, 0.4, z, 0.3, 0.47, 0.36, 10, L.WHITE, [34, 34, 38]); g.cyl(x, 0.7, z, 0.44, 0.44, 0.04, 10, L.WHITE, [200, 150, 60], true); break;
  }
}

// ------------------------------------------------------------------------------------------ tile cache / prep
const cache = new Map();

async function loadTile(base, tx, tz) {
  const key = tx + '_' + tz;
  if (cache.has(key)) return cache.get(key);
  let raw = {};
  try {
    const res = await fetch(`${base}data/tiles/${key}.json`);
    if (res.ok) raw = await res.json();
  } catch (e) { /* missing tile: empty ground */ }
  const T = prepTile(raw, tx, tz);
  cache.set(key, T);
  if (cache.size > 220) cache.delete(cache.keys().next().value);
  return T;
}

function decode(arr, ox, oz) {
  const out = new Array(arr.length);
  for (let k = 0; k < arr.length; k += 2) { out[k] = ox + arr[k] / 10; out[k + 1] = oz + arr[k + 1] / 10; }
  return out;
}

function prepTile(raw, tx, tz) {
  const ox = tx * TILE, oz = tz * TILE;
  const T = { tx, tz, ox, oz, raw, bld: [], roads: [], rails: [], seed: hash2(tx, tz, 77) };
  // roads
  for (const r of raw.r || []) T.roads.push({ cls: r[0], w: r[1] / 10, fl: r[2], name: r[3] || '', pts: decode(r[4], ox, oz) });
  for (const r of raw.rl || []) T.rails.push({ kind: r[0], pts: decode(r[1], ox, oz) });
  // road occupancy grid (2 m cells, 8 m margin)
  const GN = 136, G0x = ox - 8, G0z = oz - 8;
  const rg = new Uint8Array(GN * GN);
  const samples = [];
  for (const r of T.roads) {
    const hw = r.w / 2 + (r.cls <= 4 ? 1.6 : 0.4), cr = Math.ceil(hw / 2);
    const p = r.pts;
    for (let k = 0; k < p.length - 2; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / 1.5));
      for (let j = 0; j <= n; j++) {
        const x = p[k] + dx * j / n, z = p[k + 1] + dz * j / n;
        const gx = Math.floor((x - G0x) / 2), gz = Math.floor((z - G0z) / 2);
        for (let a = -cr; a <= cr; a++) for (let b = -cr; b <= cr; b++) {
          const xx = gx + a, zz = gz + b;
          if (xx >= 0 && zz >= 0 && xx < GN && zz < GN && (a * a + b * b) * 4 <= hw * hw + 4) rg[zz * GN + xx] = r.cls <= 6 ? 1 : (rg[zz * GN + xx] || 2);
        }
        if (j % 4 === 0 && r.cls !== 9 && r.cls !== 10) samples.push(x, z, r.cls);
      }
    }
  }
  T.onRoad = (x, z) => { const gx = Math.floor((x - G0x) / 2), gz = Math.floor((z - G0z) / 2); return gx >= 0 && gz >= 0 && gx < GN && gz < GN ? rg[gz * GN + gx] : 0; };
  T.samples = samples;

  // buildings
  const BG = 24, B0x = ox - 64, B0z = oz - 64;
  const bgrid = new Array(BG * BG);
  (raw.b || []).forEach((rec, i) => {
    const src = decode(rec[4], ox, oz);
    let pts = [];
    for (let k = 0; k < src.length; k += 2) {
      const q = (k + src.length - 2) % src.length;
      if (Math.hypot(src[k] - src[q], src[k + 1] - src[q + 1]) > 0.12) pts.push(src[k], src[k + 1]);
    }
    if (pts.length < 6) return;
    let area = polyArea(pts);
    if (area < 0) { const rv = []; for (let k = pts.length - 2; k >= 0; k -= 2) rv.push(pts[k], pts[k + 1]); pts = rv; area = -area; }
    if (area < 6) return;
    const lm = rec[5] || null, ls = lm ? LM_STYLE[lm] : null;
    if (ls && ls.hidden) return;
    const n = pts.length / 2;
    const b = { i, bi: T.bld.length, k: ls && ls.kind !== undefined ? ls.kind : rec[0], s: rec[1], lv: ls && ls.levels ? ls.levels : rec[2], name: rec[3] || '', lm, ls, pts, n, area,
      seed: hash2(tx * 131 + i, tz * 173 + i * 7, 9), dx: [], dz: [], len: [], nx: [], nz: [], ip: [], perim: 0 };
    if (b.k === K.CANOPY) b.s = S.CANOPY;
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9, sx = 0, sz = 0;
    for (let e = 0; e < n; e++) {
      const j = (e + 1) % n, x0 = pts[e * 2], z0 = pts[e * 2 + 1], dx = pts[j * 2] - x0, dz = pts[j * 2 + 1] - z0, len = Math.hypot(dx, dz) || 1e-6;
      b.dx.push(dx / len); b.dz.push(dz / len); b.len.push(len); b.nx.push(dz / len); b.nz.push(-dx / len); b.perim += len;
      if (x0 < minx) minx = x0; if (x0 > maxx) maxx = x0; if (z0 < minz) minz = z0; if (z0 > maxz) maxz = z0;
      sx += x0; sz += z0;
    }
    b.minx = minx; b.minz = minz; b.maxx = maxx; b.maxz = maxz; b.cx = sx / n; b.cz = sz / n;
    for (let v = 0; v < n; v++) {
      const e0 = (v + n - 1) % n, e1 = v;
      const mx = -b.nx[e0] - b.nx[e1], mz = -b.nz[e0] - b.nz[e1];
      let den = 1 + b.nx[e0] * b.nx[e1] + b.nz[e0] * b.nz[e1];
      if (den < 0.3) den = 0.3;
      b.ip.push(pts[v * 2] + WT * mx / den, pts[v * 2 + 1] + WT * mz / den);
    }
    T.bld.push(b);
    const gx0 = Math.max(0, Math.floor((minx - B0x) / 16)), gx1 = Math.min(BG - 1, Math.floor((maxx - B0x) / 16));
    const gz0 = Math.max(0, Math.floor((minz - B0z) / 16)), gz1 = Math.min(BG - 1, Math.floor((maxz - B0z) / 16));
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) (bgrid[gz * BG + gx] || (bgrid[gz * BG + gx] = [])).push(b);
  });
  T.inBld = (x, z, self, pad = 0) => {
    const gx = Math.floor((x - B0x) / 16), gz = Math.floor((z - B0z) / 16);
    if (gx < 0 || gz < 0 || gx >= BG || gz >= BG) return null;
    const cell = bgrid[gz * BG + gx];
    if (!cell) return null;
    for (const b of cell) {
      if (b === self || x < b.minx - pad || x > b.maxx + pad || z < b.minz - pad || z > b.maxz + pad) continue;
      if (pointInPoly(x, z, b.pts)) return b;
      if (pad && (pointInPoly(x + pad, z, b.pts) || pointInPoly(x - pad, z, b.pts) || pointInPoly(x, z + pad, b.pts) || pointInPoly(x, z - pad, b.pts))) return b;
    }
    return null;
  };
  T.doors = []; T.wins = [];
  for (const b of T.bld) {
    const rnd = mulberry32(b.seed);
    const st = b.st = pickStyle(b, rnd);
    if (b.ls) {
      if (b.ls.win !== undefined) { st.win = b.ls.win; st.plain = b.ls.plain; }
      if (b.ls.tint) st.tint = b.ls.tint;
      if (b.ls.h0) st.H0 = b.ls.h0;
      st.roof = 'flat'; st.roofL = L.ROOF_FLAT; st.roofTint = [200, 200, 200];
    }
    b.H0 = st.H0; b.H = st.H0 + (b.lv - 1) * FH;
    b.itint = b.s === S.HOUSE || b.k === K.APT ? [[206, 198, 178], [182, 196, 190], [204, 186, 172], [194, 194, 204], [210, 206, 196]][Math.floor(rnd() * 5)] : [204, 202, 196];
    planOpenings(T, b, rnd);
  }
  return T;
}

const lerp2 = (ax, az, bx, bz, t) => [ax + (bx - ax) * t, az + (bz - az) * t];
function eO(b, e, s) { return [b.pts[e * 2] + b.dx[e] * s, b.pts[e * 2 + 1] + b.dz[e] * s]; }
function eI(b, e, s) { const j = (e + 1) % b.n; return lerp2(b.ip[e * 2], b.ip[e * 2 + 1], b.ip[j * 2], b.ip[j * 2 + 1], s / b.len[e]); }
function eM(b, e, s) { const o = eO(b, e, s), i = eI(b, e, s); return [(o[0] + i[0]) / 2, (o[1] + i[1]) / 2]; }

function planOpenings(T, b, rnd) {
  const P = b.prof = PROF[b.k] || PROF[K.HOUSE];
  b.open = []; b.ns = []; b.soff = []; b.doors = []; b.wins = []; b.enter = false;
  for (let e = 0; e < b.n; e++) { b.open.push([]); b.ns.push(0); b.soff.push(0); }
  if (b.s === S.CANOPY) return;
  const slots = [];
  for (let e = 0; e < b.n; e++) {
    const Le = b.len[e], ns = Le >= 2.4 ? Math.max(1, Math.floor((Le - 1.0) / BAY)) : 0;
    b.ns[e] = ns; b.soff[e] = (Le - ns * BAY) / 2;
    for (let k = 0; k < ns; k++) {
      const sc = b.soff[e] + (k + 0.5) * BAY, o = eO(b, e, sc);
      const ox = o[0] + b.nx[e] * 1.3, oz = o[1] + b.nz[e] * 1.3;
      slots.push({ e, k, sc, x: ox, z: oz, blocked: !!T.inBld(ox, oz, b), use: 0, room: Math.min(sc, Le - sc) });
    }
  }
  if (!slots.length) return;
  let cand = slots.filter((s) => !s.blocked);
  if (!cand.length) cand = slots;
  // score candidates by distance to the street
  const sm = T.samples, near = [];
  for (let k = 0; k < sm.length; k += 3) if (sm[k] > b.minx - 50 && sm[k] < b.maxx + 50 && sm[k + 1] > b.minz - 50 && sm[k + 1] < b.maxz + 50) near.push(sm[k], sm[k + 1], sm[k + 2]);
  for (const s of cand) {
    let best = 70 - b.len[s.e] * 0.2;
    for (let k = 0; k < near.length; k += 3) { const d = Math.hypot(near[k] - s.x, near[k + 1] - s.z) + (near[k + 2] === 7 ? 5 : 0); if (d < best) best = d; }
    s.score = best + Math.abs(s.sc - b.len[s.e] / 2) * 0.15;
  }
  const open = !!(b.ls && b.ls.open) || b.s === S.CONSTRUCTION;
  const nd = b.s === S.SMALL || b.area < 170 ? 1 : b.area < 700 ? 2 : Math.min(6, 2 + Math.floor(b.perim / 90));
  const chosen = [];
  for (let d = 0; d < nd && d < cand.length; d++) {
    let best = null, bv = -1e9;
    for (const s of cand) {
      if (s.use) continue;
      let v = -s.score;
      if (chosen.length) { let md = 1e9; for (const c of chosen) md = Math.min(md, Math.hypot(c.x - s.x, c.z - s.z)); if (md < 4) continue; v = md - s.score * 0.4; }
      if (v > bv) { bv = v; best = s; }
    }
    if (!best) break;
    best.use = 1; chosen.push(best);
    let w = 1.05, h = 2.15, kind = P.door;
    if (open) { w = 2.2; h = 2.6; kind = 3; }
    else if (P.front) { w = 1.3; h = 2.2; }
    else if (b.k === K.SHED && b.area > 14) { w = 2.2; h = 2.2; }
    else if (b.k === K.INDUSTRIAL && d === 0 && b.H0 > 3.5) { w = 2.6; h = 2.8; }
    w = Math.min(w, best.room * 2 - 0.5);
    if (w < 0.8) w = 0.8;
    h = Math.min(h, b.H0 - 0.35);
    const s0 = best.sc - w / 2, s1 = best.sc + w / 2;
    const m0 = eM(b, best.e, s0), m1 = eM(b, best.e, s1);
    const ref = T.doors.length;
    T.doors.push({ b: b.bi, x: m0[0], z: m0[1], ex: m1[0], ez: m1[1], w, h, kind, nx: b.nx[best.e], nz: b.nz[best.e], locked: kind !== 3 && rnd() < P.lock ? 1 : 0, open: kind === 3 || rnd() < 0.04 ? 1 : 0 });
    b.open[best.e].push({ s0, s1, y0: 0, y1: h, t: 0, kind, ref });
    b.doors.push(ref);
    b.enter = true;
  }
  if (!open) for (const s of slots) {
    if (s.use || s.blocked) continue;
    if (rnd() >= P.wp) continue;
    let w = 1.25, y0 = 0.95, y1 = 2.2;
    if (P.front && s.room > 1.5 && b.H0 >= 3.2) { w = 2.3; y0 = 0.5; y1 = 2.5; }
    if (y1 > b.H0 - 0.3) y1 = b.H0 - 0.3;
    w = Math.min(w, s.room * 2 - 0.6);
    if (w < 0.7) continue;
    const s0 = s.sc - w / 2, s1 = s.sc + w / 2, m = eM(b, s.e, s.sc);
    const ref = T.wins.length;
    T.wins.push({ b: b.bi, x: m[0], z: m[1], y0, y1, w, dx: b.dx[s.e], dz: b.dz[s.e], nx: b.nx[s.e], nz: b.nz[s.e], state: rnd() < 0.035 ? 2 : 0 });
    b.open[s.e].push({ s0, s1, y0, y1, t: 1, ref });
    b.wins.push(ref);
  }
  for (const o of b.open) o.sort((p, q) => p.s0 - q.s0);
}

// ------------------------------------------------------------------------------------------ building shells
const DOORCOL = [[112, 78, 52], [70, 96, 110], [96, 102, 108], [22, 20, 18]];
const GLASSCOL = [36, 48, 58];

function roof(g, b) {
  const st = b.st, H = b.H, P = b.pts, n = b.n;
  if (b.ls && b.ls.roof === 'none') return;
  if (st.roof !== 'pitch') { g.poly(P, null, H, true, 1 / 8, st.roofL, st.roofTint); return; }
  const col = st.roofTint, UP = [0, 1, 0];
  let rect = n === 4;
  if (rect) for (let e = 0; e < 4; e++) if (Math.abs(b.dx[e] * b.dx[(e + 1) % 4] + b.dz[e] * b.dz[(e + 1) % 4]) > 0.3) rect = false;
  if (rect) {
    const o = b.len[0] >= b.len[1] ? 0 : 1;
    const q = (k) => [P[((k + o) % 4) * 2], P[((k + o) % 4) * 2 + 1]];
    const p0 = q(0), p1 = q(1), p2 = q(2), p3 = q(3);
    const lo = b.len[o], sh = b.len[(o + 1) % 4], dx = b.dx[o], dz = b.dz[o];
    const hw = Math.min(sh / 2, lo / 2 - 0.01), rh = Math.max(1.0, Math.min(2.6, sh * 0.28)), y = H + rh;
    const r0 = [(p3[0] + p0[0]) / 2 + dx * hw, (p3[1] + p0[1]) / 2 + dz * hw], r1 = [(p1[0] + p2[0]) / 2 - dx * hw, (p1[1] + p2[1]) / 2 - dz * hw];
    const sl = Math.hypot(sh / 2, rh) / 4;
    g.quad([p0[0], H, p0[1]], [p1[0], H, p1[1]], [r1[0], y, r1[1]], [r0[0], y, r0[1]], st.roofL, col, UP, [0, 0, lo / 4, 0, (lo - hw) / 4, sl, hw / 4, sl]);
    g.quad([p2[0], H, p2[1]], [p3[0], H, p3[1]], [r0[0], y, r0[1]], [r1[0], y, r1[1]], st.roofL, col, UP, [0, 0, lo / 4, 0, (lo - hw) / 4, sl, hw / 4, sl]);
    g.tri3([p1[0], H, p1[1]], [p2[0], H, p2[1]], [r1[0], y, r1[1]], st.roofL, col, UP, [0, 0, sh / 4, 0, sh / 8, sl]);
    g.tri3([p3[0], H, p3[1]], [p0[0], H, p0[1]], [r0[0], y, r0[1]], st.roofL, col, UP, [0, 0, sh / 4, 0, sh / 8, sl]);
  } else {
    const rh = Math.max(0.8, Math.min(2.2, Math.sqrt(b.area) * 0.12)), y = H + rh, q = [];
    for (let k = 0; k < n; k++) q.push(b.cx + (P[k * 2] - b.cx) * 0.42, b.cz + (P[k * 2 + 1] - b.cz) * 0.42);
    for (let e = 0; e < n; e++) {
      const j = (e + 1) % n, le = b.len[e] / 4;
      g.quad([P[e * 2], H, P[e * 2 + 1]], [P[j * 2], H, P[j * 2 + 1]], [q[j * 2], y, q[j * 2 + 1]], [q[e * 2], y, q[e * 2 + 1]], st.roofL, col, UP, [0, 0, le, 0, le * 0.7, 0.6, le * 0.3, 0.6]);
    }
    g.poly(q, null, y, true, 1 / 4, st.roofL, col);
  }
}

function canopy(g, b, near, segs) {
  const P = b.pts, n = b.n, top = b.lm === 'airport' ? 9 : (b.k === K.FUEL || b.area > 150 ? 5.2 : 3.4), tint = b.st.tint;
  const step = Math.max(1, Math.ceil(n / 10));
  for (let k = 0; k < n; k += step) {
    const x = P[k * 2] + (b.cx - P[k * 2]) * 0.08, z = P[k * 2 + 1] + (b.cz - P[k * 2 + 1]) * 0.08;
    g.cyl(x, 0, z, 0.16, 0.16, top, 6, L.WHITE, [196, 198, 202]);
    if (near) segs.push(x, z, x, z, SEG_ROUND, 0.24);
  }
  g.poly(P, null, top, false, 1 / 4, L.WHITE, [228, 228, 226]);
  g.poly(P, null, top + 0.4, true, 1 / 8, L.ROOF_METAL, [190, 192, 196]);
  const band = b.area > 150 ? [196, 52, 44] : tint;
  for (let e = 0; e < n; e++) { const j = (e + 1) % n; g.wall(P[e * 2], P[e * 2 + 1], P[j * 2], P[j * 2 + 1], top, top + 0.4, b.nx[e], b.nz[e], 0, 1, 0, 1, L.WHITE, band); }
}

function shell(g, T, b, near, segs) {
  if (b.s === S.CANOPY) { canopy(g, b, near, segs); return; }
  const st = b.st, n = b.n, H0 = b.H0, H = b.H, tint = st.tint, HC = H0 - 0.15;
  const jcol = [tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8];
  const detailed = near && b.enter;
  for (let e = 0; e < n; e++) {
    const Le = b.len[e], dx = b.dx[e], dz = b.dz[e], nx = b.nx[e], nz = b.nz[e];
    const outer = (sa, sb, ya, yb) => { const a = eO(b, e, sa), c = eO(b, e, sb); g.wall(a[0], a[1], c[0], c[1], ya, yb, nx, nz, sa / 6.4, sb / 6.4, ya / 6, yb / 6, st.plain, tint); };
    if (H > H0 + 0.1) {
      const ns = b.ns[e], so = b.soff[e];
      const up = (sa, sb, layer, uo) => { const a = eO(b, e, sa), c = eO(b, e, sb); g.wall(a[0], a[1], c[0], c[1], H0, H, nx, nz, (sa - uo) / 6.4, (sb - uo) / 6.4, 0, (H - H0) / 6, layer, tint); };
      if (ns > 0 && st.win !== st.plain) {
        const a = Math.max(0, so), c = Math.min(Le, so + ns * BAY);
        if (a > 0.02) up(0, a, st.plain, 0);
        up(a, c, st.win, so);
        if (c < Le - 0.02) up(c, Le, st.plain, 0);
      } else up(0, Le, st.plain, 0);
    }
    const ops = b.open[e];
    if (!detailed) {
      outer(0, Le, 0, H0);
      for (const op of ops) {
        const a = eO(b, e, op.s0), c = eO(b, e, op.s1), col = op.t === 0 ? DOORCOL[op.kind] : GLASSCOL;
        g.wall(a[0] + nx * 0.04, a[1] + nz * 0.04, c[0] + nx * 0.04, c[1] + nz * 0.04, op.y0, op.y1, nx, nz, 0, 1, 0, 1, L.WHITE, col);
      }
      if (near) { const a = eO(b, e, 0), c = eO(b, e, Le); segs.push(a[0], a[1], c[0], c[1], SEG_WALL, 0); }
      continue;
    }
    const inner = (sa, sb, ya, yb) => {
      if (yb > HC) yb = HC;
      if (yb <= ya + 0.001) return;
      const a = eI(b, e, sa), c = eI(b, e, sb);
      g.wall(a[0], a[1], c[0], c[1], ya, yb, -nx, -nz, sa / 4, sb / 4, ya / HC, yb / HC, L.WALL_INT, b.itint);
    };
    let cur = 0;
    for (const op of ops) {
      if (op.s0 > cur + 0.01) { outer(cur, op.s0, 0, H0); inner(cur, op.s0, 0, HC); }
      if (op.y0 > 0) { outer(op.s0, op.s1, 0, op.y0); inner(op.s0, op.s1, 0, op.y0); }
      outer(op.s0, op.s1, op.y1, H0); inner(op.s0, op.s1, op.y1, HC);
      const a = eO(b, e, op.s0), ai = eI(b, e, op.s0), c = eO(b, e, op.s1), ci = eI(b, e, op.s1);
      const juv = [0, op.y0 / 6, 0.05, op.y0 / 6, 0.05, op.y1 / 6, 0, op.y1 / 6];
      g.quad([a[0], op.y0, a[1]], [ai[0], op.y0, ai[1]], [ai[0], op.y1, ai[1]], [a[0], op.y1, a[1]], st.plain, jcol, [dx, 0, dz], juv);
      g.quad([c[0], op.y0, c[1]], [ci[0], op.y0, ci[1]], [ci[0], op.y1, ci[1]], [c[0], op.y1, c[1]], st.plain, jcol, [-dx, 0, -dz], juv);
      if (op.y0 > 0) g.quad([a[0], op.y0, a[1]], [c[0], op.y0, c[1]], [ci[0], op.y0, ci[1]], [ai[0], op.y0, ai[1]], L.WHITE, [214, 210, 200], [0, 1, 0]);
      g.quad([a[0], op.y1, a[1]], [c[0], op.y1, c[1]], [ci[0], op.y1, ci[1]], [ai[0], op.y1, ai[1]], st.plain, jcol, [0, -1, 0], juv);
      cur = op.s1;
    }
    if (cur < Le - 0.01) { outer(cur, Le, 0, H0); inner(cur, Le, 0, HC); }
    cur = 0;
    for (const op of ops) {
      if (op.s0 > cur + 0.01) { const a = eM(b, e, cur), c = eM(b, e, op.s0); segs.push(a[0], a[1], c[0], c[1], SEG_WALL, 0); }
      const a = eM(b, e, op.s0), c = eM(b, e, op.s1);
      if (op.t === 0) { if (op.kind !== 3) segs.push(a[0], a[1], c[0], c[1], SEG_DOOR, op.ref); }
      else segs.push(a[0], a[1], c[0], c[1], SEG_WINDOW, op.ref);
      cur = op.s1;
    }
    if (cur < Le - 0.01) { const a = eM(b, e, cur), c = eM(b, e, Le); segs.push(a[0], a[1], c[0], c[1], SEG_WALL, 0); }
  }
  roof(g, b);
}

// ------------------------------------------------------------------------------------------ interiors
function interior(g, T, b, out) {
  const P = b.pts, n = b.n, HC = b.H0 - 0.15, pr = b.prof, rnd = mulberry32(b.seed ^ 0x5bd1e995);
  const IP = b.ip;
  g.poly(P, null, 0.06, true, 1 / 4, pr.floor[Math.floor(rnd() * pr.floor.length)], [206, 204, 200]);
  g.poly(P, null, HC, false, 1 / 4, L.WHITE, [204, 202, 194]);
  const keep = [];   // spots that must stay walkable (doorways)
  for (const di of b.doors) { const d = T.doors[di]; keep.push((d.x + d.ex) / 2 - d.nx * 0.9, (d.z + d.ez) / 2 - d.nz * 0.9, 1.5); }
  const le = b.len.indexOf(Math.max(...b.len)), ax = b.dx[le], az = b.dz[le], bx = -az, bz = ax;

  if (pr.part && b.area > 55) {
    let lo = 1e9, hi = -1e9;
    for (let k = 0; k < n; k++) { const t = IP[k * 2] * ax + IP[k * 2 + 1] * az; if (t < lo) lo = t; if (t > hi) hi = t; }
    const sp = b.area > 1500 ? 11 : b.area > 400 ? 7 : 4.6;
    let t = lo + sp * (0.6 + rnd() * 0.5), guard = 0;
    while (t < hi - sp * 0.55 && guard++ < 40) {
      const hits = [];
      for (let e = 0; e < n; e++) {
        const j = (e + 1) % n, d0 = IP[e * 2] * ax + IP[e * 2 + 1] * az - t, d1 = IP[j * 2] * ax + IP[j * 2 + 1] * az - t;
        if ((d0 > 0) !== (d1 > 0)) { const f = d0 / (d0 - d1); hits.push((IP[e * 2] + (IP[j * 2] - IP[e * 2]) * f) * bx + (IP[e * 2 + 1] + (IP[j * 2 + 1] - IP[e * 2 + 1]) * f) * bz); }
      }
      hits.sort((p, q) => p - q);
      const pt = (u) => [ax * t + bx * u, az * t + bz * u];
      let bad = false;
      for (const h of hits) { const p = pt(h); for (let k = 0; k < keep.length; k += 3) if (Math.hypot(p[0] - keep[k], p[1] - keep[k + 1]) < 1.7) bad = true; }
      if (!bad) for (let k = 0; k + 1 < hits.length; k += 2) {
        const u0 = hits[k], u1 = hits[k + 1], len = u1 - u0;
        if (len < 1.9) continue;
        const gc = Math.max(u0 + 0.85, Math.min(u1 - 0.85, u0 + len * (0.2 + rnd() * 0.6)));
        const gp = pt(gc); keep.push(gp[0], gp[1], 1.25);
        const piece = (ua, ub, ya, yb) => {
          if (ub - ua < 0.05) return;
          const a = pt(ua), c = pt(ub);
          for (const sgn of [1, -1]) g.wall(a[0] + ax * 0.06 * sgn, a[1] + az * 0.06 * sgn, c[0] + ax * 0.06 * sgn, c[1] + az * 0.06 * sgn, ya, yb, ax * sgn, az * sgn, ua / 4, ub / 4, ya / HC, yb / HC, L.WALL_INT, b.itint);
          if (ya === 0) out.segs.push(a[0], a[1], c[0], c[1], SEG_WALL, 1);
        };
        piece(u0, gc - 0.55, 0, HC); piece(gc + 0.55, u1, 0, HC); piece(gc - 0.55, gc + 0.55, 2.1, HC);
        for (const ue of [gc - 0.55, gc + 0.55]) { const a = pt(ue); g.wall(a[0] - ax * 0.06, a[1] - az * 0.06, a[0] + ax * 0.06, a[1] + az * 0.06, 0, 2.1, ue < gc ? bx : -bx, ue < gc ? bz : -bz, 0, 0.03, 0, 2.1 / HC, L.WALL_INT, b.itint); }
      }
      t += sp * (0.75 + rnd() * 0.5);
    }
  }

  // furniture
  const placed = [];
  const fits = (x, z, r) => {
    for (let k = 0; k < keep.length; k += 3) if (Math.hypot(x - keep[k], z - keep[k + 1]) < r + keep[k + 2] * 0.72) return false;
    for (const p of placed) if (Math.hypot(x - p[0], z - p[1]) < r + p[2]) return false;
    return true;
  };
  const put = (type, x, z, ang, ux, uz, mx, mz) => {
    const [w, d] = FURN[type];
    furnGeo(g, type, x, z, ang, rnd);
    placed.push([x, z, Math.hypot(w, d) * 0.36]);
    out.furn.push({ t: type, x, z, a: ang, b: b.bi });
    if (type !== 'medcab') {
      if (w >= d) { const hf = w / 2 - d / 2; out.segs.push(x - ux * hf, z - uz * hf, x + ux * hf, z + uz * hf, SEG_FURN, d / 2); }
      else { const hf = d / 2 - w / 2; out.segs.push(x - mx * hf, z - mz * hf, x + mx * hf, z + mz * hf, SEG_FURN, w / 2); }
    }
  };
  let count = Math.max(pr.min, Math.min(pr.max, Math.round(b.area * pr.dens)));
  if (b.area < 16) count = 1;
  const want = pr.need.slice(0, count);
  while (want.length < count) want.push(pr.pool[Math.floor(rnd() * pr.pool.length)]);
  const cands = [];
  for (let e = 0; e < n; e++) if (b.len[e] >= 1.3) for (let s = 0.7; s < b.len[e] - 0.7; s += 0.6) cands.push([e, s, rnd()]);
  cands.sort((p, q) => p[2] - q[2]);
  for (const type of want) {
    const [w, d, h] = FURN[type];
    for (let ci = 0; ci < cands.length; ci++) {
      const cd = cands[ci];
      if (!cd) continue;
      const e = cd[0], s = cd[1], Le = b.len[e];
      if (s - w / 2 < 0.3 || s + w / 2 > Le - 0.3) continue;
      let ok = true;
      for (const op of b.open[e]) {
        if (op.t === 0) { if (s + w / 2 > op.s0 - 0.5 && s - w / 2 < op.s1 + 0.5) ok = false; }
        else if ((h > 0.95 || type === 'medcab') && s + w / 2 > op.s0 - 0.05 && s - w / 2 < op.s1 + 0.05) ok = false;
      }
      if (!ok) continue;
      const ux = b.dx[e], uz = b.dz[e], mx = -b.nx[e], mz = -b.nz[e], ib = eI(b, e, s);
      const x = ib[0] + mx * (d / 2 + 0.04), z = ib[1] + mz * (d / 2 + 0.04);
      const fx = ib[0] + mx * (d + 0.25), fz = ib[1] + mz * (d + 0.25);
      if (!pointInPoly(fx - ux * w / 2, fz - uz * w / 2, IP) || !pointInPoly(fx + ux * w / 2, fz + uz * w / 2, IP) || !pointInPoly(x, z, IP)) continue;
      if (!fits(x, z, Math.hypot(w, d) * 0.36)) continue;
      put(type, x, z, Math.atan2(uz, ux), ux, uz, mx, mz);
      cands[ci] = null;
      break;
    }
  }
  // free-standing gondola rows in shops
  if (pr.rows && b.area > 70) {
    let lo = 1e9, hi = -1e9, lob = 1e9, hib = -1e9;
    for (let k = 0; k < n; k++) { const u = IP[k * 2] * ax + IP[k * 2 + 1] * az, v = IP[k * 2] * bx + IP[k * 2 + 1] * bz; lo = Math.min(lo, u); hi = Math.max(hi, u); lob = Math.min(lob, v); hib = Math.max(hib, v); }
    let made = 0; const maxRows = Math.min(40, Math.round(b.area / 26));
    for (let v = lob + 2.3; v < hib - 2.0 && made < maxRows; v += 2.5) for (let u = lo + 2.6; u < hi - 2.4 && made < maxRows; u += 2.75) {
      const x = ax * u + bx * v, z = az * u + bz * v;
      let ok = true;
      for (const [du, dv] of [[1.9, 1.3], [-1.9, 1.3], [1.9, -1.3], [-1.9, -1.3]]) if (!pointInPoly(x + ax * du + bx * dv, z + az * du + bz * dv, IP)) { ok = false; break; }
      if (!ok || !fits(x, z, 1.45)) continue;
      put(pr.rows[(made + Math.abs(Math.floor(v))) % pr.rows.length], x, z, Math.atan2(az, ax), ax, az, bx, bz);
      made++;
    }
  }
  // interior points for zombie spawns
  const zn = Math.min(4, 1 + Math.floor(b.area / 120));
  for (let k = 0, tries = 0; k < zn && tries < 30; tries++) {
    const x = b.minx + rnd() * (b.maxx - b.minx), z = b.minz + rnd() * (b.maxz - b.minz);
    if (!pointInPoly(x, z, IP) || !fits(x, z, 0.5)) continue;
    let near = false;
    for (let e = 0; e < n && !near; e++) { const o = eO(b, e, b.len[e] / 2); if (Math.hypot(o[0] - x, o[1] - z) < 0.8) near = true; }
    if (near) continue;
    out.zin.push(x, z, b.bi); k++;
  }
}

// ------------------------------------------------------------------------------------------ ground
function ribbon(g, pts, w, layer, across, vper, col, scale, caps) {
  const n = pts.length / 2;
  if (n < 2) return;
  const hw = w / 2, base = g.nv;
  let acc = 0;
  const ends = [];
  for (let k = 0; k < n; k++) {
    const x = pts[k * 2], z = pts[k * 2 + 1];
    let dx0 = 0, dz0 = 0, dx1 = 0, dz1 = 0;
    if (k > 0) { dx0 = x - pts[k * 2 - 2]; dz0 = z - pts[k * 2 - 1]; const l = Math.hypot(dx0, dz0) || 1; dx0 /= l; dz0 /= l; acc += l; }
    if (k < n - 1) { dx1 = pts[k * 2 + 2] - x; dz1 = pts[k * 2 + 3] - z; const l = Math.hypot(dx1, dz1) || 1; dx1 /= l; dz1 /= l; }
    if (k === 0) { dx0 = dx1; dz0 = dz1; }
    if (k === n - 1) { dx1 = dx0; dz1 = dz0; }
    let tx = dx0 + dx1, tz = dz0 + dz1, tl = Math.hypot(tx, tz);
    if (tl < 1e-4) { tx = dx1; tz = dz1; tl = 1; }
    tx /= tl; tz /= tl;
    const ms = 1 / Math.max(0.5, tx * dx1 + tz * dz1);
    const px = -tz * hw * ms, pz = tx * hw * ms;
    if (across) { g.v(x + px, 0, z + pz, 0, 1, 0, 0, acc / vper, layer, col); g.v(x - px, 0, z - pz, 0, 1, 0, 1, acc / vper, layer, col); }
    else { g.v(x + px, 0, z + pz, 0, 1, 0, (x + px) * scale, (z + pz) * scale, layer, col); g.v(x - px, 0, z - pz, 0, 1, 0, (x - px) * scale, (z - pz) * scale, layer, col); }
    if (k === 0) ends.push(x, z, -dx1, -dz1, 0);
    if (k === n - 1) ends.push(x, z, dx0, dz0, acc / vper);
  }
  for (let k = 0; k < n - 1; k++) { const a = base + k * 2; g.triY(a, a + 1, a + 3, true); g.triY(a, a + 3, a + 2, true); }
  if (caps) for (let e = 0; e < ends.length; e += 5) {
    const x = ends[e], z = ends[e + 1], ox = ends[e + 2], oz = ends[e + 3], vv = ends[e + 4];
    const uvf = (px, pz) => across ? [0.2, vv] : [px * scale, pz * scale];
    const c0 = uvf(x, z), ctr = g.v(x, 0, z, 0, 1, 0, c0[0], c0[1], layer, col), b2 = g.nv;
    for (let j = 0; j <= 5; j++) {
      const a = -Math.PI / 2 + (j / 5) * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
      const px = x + (ox * ca - oz * sa) * hw, pz = z + (oz * ca + ox * sa) * hw, uv = uvf(px, pz);
      g.v(px, 0, pz, 0, 1, 0, uv[0], uv[1], layer, col);
    }
    for (let j = 0; j < 5; j++) g.triY(ctr, b2 + j, b2 + j + 1, true);
  }
}

const WHITEC = [255, 255, 255];
const AREA = {
  3: [0, L.FIELD, WHITEC, 1 / 10], 1: [1, L.GRASS, WHITEC, 1 / 8], 2: [1, L.FOREST, WHITEC, 1 / 8], 4: [1, L.CEMETERY, WHITEC, 1 / 14], 5: [2, L.PITCH, WHITEC, 1 / 10],
  10: [2, L.PATH, [236, 190, 150], 1 / 5], 6: [2, L.PARKING, WHITEC, 1 / 8], 7: [2, L.PLAZA, WHITEC, 1 / 6], 8: [2, L.FIELD, [206, 196, 180], 1 / 8], 9: [2, L.CONCRETE, [226, 226, 226], 1 / 10],
};
const ROAD_ORDER = [8, 7, 6, 5, 4, 10, 9, 3, 2, 1, 0];

function ringsToFlat(rings, ox, oz) {
  const flat = [], holes = [];
  rings.forEach((r, k) => { if (k) holes.push(flat.length / 2); for (let j = 0; j < r.length; j += 2) flat.push(ox + r[j] / 10, oz + r[j + 1] / 10); });
  return [flat, holes];
}

function buildGround(T) {
  const ga = new Geo(), gs = new Geo(), gr = new Geo(), raw = T.raw;
  const areas = (raw.g || []).filter((a) => AREA[a[0]]).sort((p, q) => AREA[p[0]][0] - AREA[q[0]][0]);
  T.areas = [];
  // scruffy lawns and weeds between the buildings
  {
    const rnd = mulberry32(T.seed ^ 0x6a55), n = T.bld.length > 2 ? 12 + Math.floor(rnd() * 8) : 5;
    for (let k = 0; k < n; k++) {
      const cx = T.ox + rnd() * TILE, cz = T.oz + rnd() * TILE, r = 5 + rnd() * 16, m = 9, flat = [], a0 = rnd() * 6.28, el = 0.5 + rnd() * 0.5, er = rnd() * 3.14;
      for (let j = 0; j < m; j++) { const a = a0 + j / m * 6.283, rr = r * (0.65 + rnd() * 0.5), lx = Math.cos(a) * rr, lz = Math.sin(a) * rr * el; flat.push(cx + lx * Math.cos(er) - lz * Math.sin(er), cz + lx * Math.sin(er) + lz * Math.cos(er)); }
      const dry = rnd();
      ga.poly(flat, null, 0, true, 1 / 8, dry < 0.25 ? L.FIELD : L.GRASS, dry < 0.25 ? [214, 206, 180] : [226 + rnd() * 29, 236, 206 + rnd() * 30]);
    }
  }
  for (const a of areas) {
    const A = AREA[a[0]], [flat, holes] = ringsToFlat(a[1], T.ox, T.oz);
    try { ga.poly(flat, holes, 0, true, A[3], A[1], A[2]); } catch (e) { /* degenerate polygon */ }
    T.areas.push({ type: a[0], flat, n0: holes.length ? holes[0] * 2 : flat.length });
  }
  T.water = [];
  for (const w of raw.w || []) {
    const [flat, holes] = ringsToFlat(w, T.ox, T.oz);
    try { ga.poly(flat, holes, 0, true, 1 / 12, L.WATER, WHITEC); } catch (e) { /* skip */ }
    T.water.push(flat.slice(0, holes.length ? holes[0] * 2 : flat.length));
  }
  for (const r of T.roads) if (r.cls >= 1 && r.cls <= 4 && r.w >= 5) ribbon(gs, r.pts, r.w + 3.6, L.SIDEWALK, false, 1, WHITEC, 1 / 6, true);
  for (const cls of ROAD_ORDER) for (const r of T.roads) {
    if (r.cls !== cls) continue;
    const one = r.fl & 2;
    if (cls === 0) { if (r.w >= 9) ribbon(gr, r.pts, r.w, one ? L.ROAD_DASH : L.ROAD_MAJOR, true, 16, WHITEC, 0, true); else ribbon(gr, r.pts, r.w, L.ASPHALT, false, 1, WHITEC, 1 / 8, true); }
    else if (cls === 1) ribbon(gr, r.pts, r.w, r.w >= 11 && !one ? L.ROAD_MAJOR : (r.w >= 6.8 ? L.ROAD_DASH : L.ASPHALT), r.w >= 6.8, 16, WHITEC, 1 / 8, true);
    else if (cls <= 3) ribbon(gr, r.pts, r.w, r.w >= 6.8 ? L.ROAD_DASH : L.ASPHALT, r.w >= 6.8, 16, WHITEC, 1 / 8, true);
    else if (cls === 4) ribbon(gr, r.pts, r.w, L.ASPHALT, false, 1, [238, 236, 232], 1 / 8, true);
    else if (cls === 5) ribbon(gr, r.pts, r.w, L.ASPHALT, false, 1, [224, 218, 208], 1 / 8, true);
    else if (cls === 6) ribbon(gr, r.pts, r.w, L.PLAZA, false, 1, WHITEC, 1 / 6, true);
    else if (cls === 7) ribbon(gr, r.pts, r.w, L.PATH, false, 1, WHITEC, 1 / 4, true);
    else if (cls === 8) ribbon(gr, r.pts, r.w, L.FIELD, false, 1, [206, 194, 172], 1 / 8, true);
    else if (cls === 9) ribbon(gr, r.pts, r.w, L.RUNWAY, true, 40, WHITEC, 0, false);
    else if (cls === 10) ribbon(gr, r.pts, r.w, L.CONCRETE, false, 1, [206, 206, 206], 1 / 10, true);
  }
  for (const r of T.rails) ribbon(gr, r.pts, r.kind ? 2.6 : 3.2, L.RAIL, true, 4.8, r.kind ? [200, 200, 200] : WHITEC, 0, false);
  return [ga.finish(), gs.finish(), gr.finish()];
}

// ------------------------------------------------------------------------------------------ trees & props
function nearestRoad(T, x, z, maxCls = 6) {
  let best = null, bd = 1e9;
  for (const r of T.roads) {
    if (r.cls > maxCls) continue;
    const p = r.pts;
    for (let k = 0; k < p.length - 2; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l2 = dx * dx + dz * dz || 1;
      let t = ((x - p[k]) * dx + (z - p[k + 1]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = p[k] + dx * t, cz = p[k + 1] + dz * t, d = Math.hypot(x - cx, z - cz);
      if (d < bd) { bd = d; const l = Math.sqrt(l2); best = { d, cx, cz, dx: dx / l, dz: dz / l, w: r.w, cls: r.cls }; }
    }
  }
  return best;
}

const JIT = [0.12, -0.1, 0.18, -0.06, 0.02, -0.16, 0.1, 0.14, -0.12, 0.06, -0.02, 0.16, -0.14];
function treeGeo(g, x, z, type, sc, rnd) {
  const v = 0.86 + rnd() * 0.28;
  if (type === 0) {
    g.cyl(x, 0, z, 0.34 * sc, 0.2 * sc, 5 * sc, 6, L.WHITE, [128, 112, 96]);
    const c = [104 * v, 148 * v, 66 * v];
    g.blob(x, 7.6 * sc, z, 4.3 * sc, 3.4 * sc, 7, 4, c, JIT);
    g.blob(x + (rnd() - 0.5) * 3.4 * sc, 6.2 * sc, z + (rnd() - 0.5) * 3.4 * sc, 2.8 * sc, 2.3 * sc, 6, 3, [c[0] * 1.1, c[1] * 1.08, c[2]], JIT);
    return 0.4 * sc;
  }
  if (type === 1) {
    g.cyl(x, 0, z, 0.24 * sc, 0.16 * sc, 3.2 * sc, 6, L.WHITE, [150, 146, 132]);
    g.blob(x, 9 * sc, z, 1.5 * sc, 6.6 * sc, 6, 5, [84 * v, 134 * v, 70 * v], JIT);
    return 0.3 * sc;
  }
  if (type === 3) {
    g.cyl(x, 0, z, 0.18 * sc, 0.14 * sc, 1.4 * sc, 5, L.WHITE, [100, 80, 62]);
    g.cone(x, 1.0 * sc, z, 2.0 * sc, 3.4 * sc, 7, L.WHITE, [62 * v, 116 * v, 74 * v]);
    g.cone(x, 3.0 * sc, z, 1.4 * sc, 3.0 * sc, 7, L.WHITE, [70 * v, 126 * v, 80 * v]);
    return 0.25 * sc;
  }
  g.cyl(x, 0, z, 0.17 * sc, 0.12 * sc, 2.2 * sc, 5, L.WHITE, [112, 92, 74]);
  g.blob(x, 3.7 * sc, z, 2.3 * sc, 1.9 * sc, 6, 4, type === 4 ? [196 * v, 170 * v, 72 * v] : [122 * v, 164 * v, 72 * v], JIT);
  return 0.24 * sc;
}

function buildProps(T, out) {
  const g = new Geo(), raw = T.raw, rnd = mulberry32(T.seed ^ 0x51ed);
  const cols = [], trees = [];
  const CZ = T.clear || [];
  const cleared = (x, z) => { for (let k = 0; k < CZ.length; k += 3) if (Math.hypot(x - CZ[k], z - CZ[k + 1]) < CZ[k + 2]) return true; return false; };
  const free = (x, z, pad = 1.2) => !T.onRoad(x, z) && !T.inBld(x, z, null, pad) && !cleared(x, z);
  const tt = raw.t || [];
  for (let k = 0; k < tt.length; k += 2) { const r = rnd(), x = T.ox + tt[k] / 10, z = T.oz + tt[k + 1] / 10; if (!cleared(x, z)) trees.push(x, z, r < 0.5 ? 0 : r < 0.65 ? 1 : r < 0.85 ? 2 : 3); }
  for (const a of T.areas) {
    const dens = a.type === 2 ? 1 / 120 : a.type === 1 ? 1 / 420 : a.type === 4 ? 1 / 520 : 0;
    if (!dens) continue;
    const ring = a.flat.slice(0, a.n0), ar = Math.abs(polyArea(ring));
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
    for (let k = 0; k < ring.length; k += 2) { minx = Math.min(minx, ring[k]); maxx = Math.max(maxx, ring[k]); minz = Math.min(minz, ring[k + 1]); maxz = Math.max(maxz, ring[k + 1]); }
    const want = Math.min(110, Math.round(ar * dens * (0.7 + rnd() * 0.6)));
    for (let k = 0, tries = 0; k < want && tries < want * 5; tries++) {
      const x = minx + rnd() * (maxx - minx), z = minz + rnd() * (maxz - minz);
      if (!pointInPoly(x, z, ring) || !free(x, z)) continue;
      const r = rnd(); trees.push(x, z, a.type === 2 ? (r < 0.4 ? 0 : r < 0.6 ? 1 : r < 0.8 ? 3 : 2) : (r < 0.35 ? 0 : r < 0.5 ? 3 : r < 0.6 ? 4 : 2)); k++;
    }
  }
  T.roads.forEach((r, ri) => {
    if (r.cls < 1 || r.cls > 4 || r.w < 5 || (r.fl & 5)) return;
    const species = hash2(ri, T.seed, 3) % 5 < 3 ? 0 : (hash2(ri, T.seed, 4) % 2 ? 1 : 2);
    const p = r.pts; let carry = rnd() * 14;
    for (let k = 0; k < p.length - 2; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
      for (let s = carry; s < len; s += 15) for (const side of [1, -1]) {
        if (rnd() > 0.55) continue;
        const off = r.w / 2 + 2.6, x = p[k] + ux * s - uz * off * side, z = p[k + 1] + uz * s + ux * off * side;
        if (free(x, z)) trees.push(x, z, species);
      }
      carry = (carry - len) % 15; if (carry < 0) carry += 15;
    }
  });
  // yard trees: Tashkent courtyards are full of mulberry, apricot and plane trees
  if (T.bld.length > 2) {
    const want = Math.min(70, 8 + Math.round(T.bld.length * 0.3));
    for (let k = 0, tries = 0; k < want && tries < want * 4; tries++) {
      const x = T.ox + rnd() * TILE, z = T.oz + rnd() * TILE;
      if (!free(x, z, 2.2)) continue;
      const r = rnd(); trees.push(x, z, r < 0.45 ? 2 : r < 0.65 ? 0 : r < 0.8 ? 1 : r < 0.9 ? 3 : 4); k++;
    }
  }
  const nt = Math.min(trees.length / 3, 340);
  for (let k = 0; k < nt; k++) {
    const x = trees[k * 3], z = trees[k * 3 + 1];
    cols.push(x, z, treeGeo(g, x, z, trees[k * 3 + 2], 0.75 + rnd() * 0.6, rnd));
  }
  // shrubs and weeds reclaiming the yards (no collision)
  const nbush = T.bld.length > 2 ? 46 : 14;
  for (let k = 0, tries = 0; k < nbush && tries < nbush * 3; tries++) {
    const x = T.ox + rnd() * TILE, z = T.oz + rnd() * TILE;
    if (T.onRoad(x, z) || T.inBld(x, z, null, 0.9) || cleared(x, z)) continue;
    const sc = 0.5 + rnd() * 0.9, v = 0.85 + rnd() * 0.3;
    g.blob(x, sc * 0.45, z, sc * 1.1, sc * 0.75, 5, 3, rnd() < 0.2 ? [150 * v, 140 * v, 76 * v] : [96 * v, 132 * v, 62 * v], JIT);
    k++;
  }
  // street lamps on larger roads
  const lamps = [];
  T.roads.forEach((r) => {
    if (r.cls > 3 || r.w < 7 || (r.fl & 4)) return;
    const p = r.pts; let carry = rnd() * 38, side = 1;
    for (let k = 0; k < p.length - 2; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
      for (let s = carry; s < len; s += 38) {
        const off = r.w / 2 + 0.9, x = p[k] + ux * s - uz * off * side, z = p[k + 1] + uz * s + ux * off * side;
        if (T.inBld(x, z, null, 0.5) || cleared(x, z)) continue;
        g.cyl(x, 0, z, 0.1, 0.06, 8, 5, L.WHITE, [92, 96, 100]);
        const hx = x + uz * 1.4 * side, hz = z - ux * 1.4 * side;
        g.box((x + hx) / 2, 7.9, (z + hz) / 2, 1.5, 0.07, 0.07, Math.atan2(-ux * side, uz * side), L.WHITE, [92, 96, 100]);
        g.box(hx, 7.78, hz, 0.6, 0.12, 0.26, Math.atan2(-ux * side, uz * side), L.WHITE, [210, 206, 190]);
        lamps.push(hx, 7.7, hz);
        side = -side;
      }
      carry = (carry - len) % 38; if (carry < 0) carry += 38;
    }
  });
  out.signs = []; out.fuel = []; out.bins = [];
  for (const p of raw.p || []) {
    let x = T.ox + p[1] / 10, z = T.oz + p[2] / 10;
    const nr = nearestRoad(T, x, z), ang = nr ? Math.atan2(nr.dz, nr.dx) : 0;
    if (p[0] === 1) {   // bus stop shelter
      let sx = 0, sz = 1;
      if (nr) { sx = x - nr.cx; sz = z - nr.cz; const l = Math.hypot(sx, sz); if (l < 0.5) { sx = -nr.dz; sz = nr.dx; } else { sx /= l; sz /= l; } const need = nr.w / 2 + 2.2; if (nr.d < need) { x = nr.cx + sx * need; z = nr.cz + sz * need; } }
      if (T.inBld(x, z, null, 1)) continue;
      const c = Math.cos(ang), s = Math.sin(ang);
      g.box(x + sx * 0.6, 0.1, z + sz * 0.6, 3.4, 2.1, 0.06, ang, L.WHITE, [84, 120, 136]);
      g.box(x, 2.3, z, 3.6, 0.1, 1.6, ang, L.WHITE, [60, 70, 78]);
      for (const k of [-1.6, 1.6]) g.box(x + c * k - sx * 0.6, 0, z + s * k - sz * 0.6, 0.08, 2.3, 0.08, ang, L.WHITE, [70, 76, 82]);
      g.box(x + sx * 0.3, 0.42, z + sz * 0.3, 2.4, 0.06, 0.4, ang, L.WOOD, [200, 170, 130]);
      cols.push(x + c * 1.6, z + s * 1.6, 0.2, x - c * 1.6, z - s * 1.6, 0.2);
      if (p[3]) out.signs.push({ x: x - sx * 0.82, y: 2.52, z: z - sz * 0.82, nx: -sx, nz: -sz, text: p[3], w: 3.2, h: 0.34, bg: '#1d4f8a', fg: '#ffffff' });
    } else if (p[0] === 2) {  // metro entrance pylon
      if (T.inBld(x, z, null, 0.5)) continue;
      g.box(x, 0, z, 0.5, 3.4, 0.5, ang, L.WHITE, [30, 80, 150]);
      g.box(x, 3.4, z, 1.5, 1.1, 0.3, ang, L.WHITE, [236, 236, 236]);
      for (const sg of [1, -1]) out.signs.push({ x: x - Math.sin(ang) * 0.16 * sg, y: 3.95, z: z + Math.cos(ang) * 0.16 * sg, nx: -Math.sin(ang) * sg, nz: Math.cos(ang) * sg, text: 'M', w: 1.2, h: 0.9, bg: '#f2f2f2', fg: '#c8102e', big: true });
      if (p[3]) out.signs.push({ x: x - Math.sin(ang) * 0.26, y: 2.6, z: z + Math.cos(ang) * 0.26, nx: -Math.sin(ang), nz: Math.cos(ang), text: p[3], w: 2.4, h: 0.36, bg: '#1d4f8a', fg: '#ffffff' });
      cols.push(x, z, 0.4);
    } else if (p[0] === 3) {  // dead traffic light
      if (nr) { let sx = -nr.dz, sz = nr.dx; if (hash2(Math.round(x), Math.round(z)) % 2) { sx = -sx; sz = -sz; } x = nr.cx + sx * (nr.w / 2 + 1.0); z = nr.cz + sz * (nr.w / 2 + 1.0); }
      if (T.inBld(x, z, null, 0.3)) continue;
      g.cyl(x, 0, z, 0.08, 0.06, 4.2, 5, L.WHITE, [70, 74, 78]);
      g.box(x, 3.2, z, 0.3, 0.95, 0.3, ang, L.WHITE, [28, 28, 30]);
      for (let k = 0; k < 3; k++) g.box(x + Math.cos(ang) * 0.16, 3.28 + k * 0.3, z + Math.sin(ang) * 0.16, 0.02, 0.18, 0.18, ang, L.WHITE, [[40, 70, 44], [80, 70, 30], [84, 34, 30]][k]);
    } else if (p[0] === 4) {  // fuel pumps
      for (const k of [-2.2, 2.2]) {
        const px = x + Math.cos(ang) * k, pz = z + Math.sin(ang) * k;
        if (T.inBld(px, pz, null, 0.4)) continue;
        g.box(px, 0, pz, 1.6, 0.16, 0.9, ang, L.CONCRETE, [220, 220, 220]);
        g.box(px, 0.16, pz, 0.9, 1.5, 0.5, ang, L.WHITE, [226, 226, 226]);
        g.box(px, 1.66, pz, 0.94, 0.3, 0.54, ang, L.WHITE, [196, 52, 44]);
        g.box(px, 0.9, pz, 0.6, 0.4, 0.52, ang, L.WHITE, [30, 34, 40]);
        cols.push(px, pz, 0.55); out.fuel.push(px, pz);
      }
    } else if (p[0] === 5) {  // fountain
      if (T.inBld(x, z, null, 2)) continue;
      g.cyl(x, 0, z, 3.0, 2.8, 0.55, 12, L.MARBLE, [236, 232, 224]);
      g.cyl(x, 0.3, z, 2.6, 2.6, 0.1, 12, L.WATER, [210, 230, 236], true);
      g.cyl(x, 0, z, 0.3, 0.2, 1.3, 8, L.MARBLE, [236, 232, 224], true);
      g.cyl(x, 1.3, z, 0.8, 0.5, 0.16, 8, L.MARBLE, [236, 232, 224], true);
      cols.push(x, z, 3.0);
    } else if (p[0] === 7) {  // bench
      if (T.inBld(x, z, null, 0.6)) continue;
      g.box(x, 0.4, z, 1.7, 0.07, 0.45, ang, L.WOOD, [190, 160, 120]);
      g.box(x - Math.sin(ang) * 0.24, 0.47, z + Math.cos(ang) * 0.24, 1.7, 0.4, 0.06, ang, L.WOOD, [190, 160, 120]);
      for (const k of [-0.7, 0.7]) g.box(x + Math.cos(ang) * k, 0, z + Math.sin(ang) * k, 0.07, 0.4, 0.4, ang, L.WHITE, [60, 62, 66]);
    } else if (p[0] === 8) {  // dumpster (lootable)
      if (T.inBld(x, z, null, 0.8) || T.onRoad(x, z) === 1) continue;
      g.box(x, 0.1, z, 1.7, 1.1, 1.0, ang, L.WHITE, [58, 104, 72]);
      g.box(x, 1.2, z, 1.74, 0.07, 1.04, ang, L.WHITE, [44, 80, 56]);
      out.bins.push(x, z, ang);
    }
  }
  out.cols = new Float32Array(cols);
  out.lamps = new Float32Array(lamps);
  return g.finish();
}

// ------------------------------------------------------------------------------------------ entry points
function buildBase(T) {
  const out = { }, tr = [];
  const [ga, gs, gr] = buildGround(T);
  const gf = new Geo();
  for (const b of T.bld) shell(gf, T, b, false, null);
  out.areas = ga; out.walks = gs; out.roads = gr; out.far = gf.finish();
  out.props = buildProps(T, out);
  out.nb = T.bld.length;
  out.water = T.water.map((w) => new Float32Array(w));
  // density hint for zombie population
  let res = 0, pub = 0;
  for (const b of T.bld) { if (b.k === K.HOUSE) res += 1; else if (b.k === K.APT) res += 2 + b.lv * 0.6; else pub += 2 + Math.min(12, b.area / 300); }
  out.pop = res + pub;
  for (const g of [ga, gs, gr, out.far, out.props]) xfer(tr, g);
  tr.push(out.cols.buffer, out.lamps.buffer);
  return [out, tr];
}

function buildNear(T) {
  const g = new Geo(), tr = [];
  const out = { segs: [], furn: [], zin: [], signs: [], buildings: [] };
  for (const b of T.bld) {
    shell(g, T, b, true, out.segs);
    if (b.enter) interior(g, T, b, out);
    out.buildings.push({ k: b.k, s: b.s, lv: b.lv, name: b.name, lm: b.lm, pts: new Float32Array(b.pts), cx: b.cx, cz: b.cz, area: b.area, minx: b.minx, minz: b.minz, maxx: b.maxx, maxz: b.maxz, h0: b.H0, enter: b.enter, doors: b.doors, wins: b.wins });
    if (b.name && b.doors.length && ((b.k !== K.HOUSE && b.k !== K.APT) || b.lm)) {
      const d = T.doors[b.doors[0]], y = Math.min(b.H0 - 0.42, Math.max(d.h + 0.42, 2.7));
      const txt = b.name.length > 30 ? b.name.slice(0, 29) + '…' : b.name;
      out.signs.push({ x: (d.x + d.ex) / 2 + d.nx * 0.2, y, z: (d.z + d.ez) / 2 + d.nz * 0.2, nx: d.nx, nz: d.nz, text: txt, w: Math.min(4.2, 0.9 + txt.length * 0.17), h: 0.5, k: b.k });
    }
  }
  out.bld = g.finish();
  out.doors = T.doors; out.wins = T.wins;
  // parked and abandoned cars
  const rnd = mulberry32(T.seed ^ 0xca75), cars = [];
  const CZc = T.clear || [];
  const carOk = (x, z) => { if (T.inBld(x, z, null, 1.6)) return false; for (let k = 0; k < CZc.length; k += 3) if (Math.hypot(x - CZc[k], z - CZc[k + 1]) < CZc[k + 2]) return false; for (let k = 0; k < cars.length; k += 4) if (Math.hypot(cars[k] - x, cars[k + 1] - z) < 6.5) return false; return true; };
  for (const r of T.roads) {
    if (r.cls > 5 || (r.fl & 4)) continue;
    const pPark = r.cls === 4 ? 0.035 : r.cls === 5 ? 0.012 : r.cls === 0 ? 0 : 0.016, pJam = r.cls <= 3 ? 0.012 : 0.002;
    const p = r.pts;
    for (let k = 0; k < p.length - 2; k += 2) {
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len, a = Math.atan2(uz, ux);
      for (let s = 3; s < len - 3; s += 7) {
        const rr = rnd();
        if (rr < pPark) { const side = rnd() < 0.5 ? 1 : -1, off = Math.max(1.0, r.w / 2 - 1.05); const x = p[k] + ux * s - uz * off * side, z = p[k + 1] + uz * s + ux * off * side; if (carOk(x, z)) cars.push(x, z, a + (side < 0 ? Math.PI : 0) + (rnd() - 0.5) * 0.08, Math.floor(rnd() * 1e6)); }
        else if (rr < pPark + pJam) { const off = (rnd() - 0.5) * Math.max(0, r.w - 3); const x = p[k] + ux * s - uz * off, z = p[k + 1] + uz * s + ux * off; if (carOk(x, z)) cars.push(x, z, a + (rnd() - 0.5) * 1.6, Math.floor(rnd() * 1e6)); }
      }
    }
  }
  for (const a of T.areas) {
    if (a.type !== 6) continue;
    const ring = a.flat.slice(0, a.n0);
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9, bl = 0, ba = 0;
    for (let k = 0; k < ring.length; k += 2) {
      minx = Math.min(minx, ring[k]); maxx = Math.max(maxx, ring[k]); minz = Math.min(minz, ring[k + 1]); maxz = Math.max(maxz, ring[k + 1]);
      const j = (k + 2) % ring.length, l = Math.hypot(ring[j] - ring[k], ring[j + 1] - ring[k + 1]); if (l > bl) { bl = l; ba = Math.atan2(ring[j + 1] - ring[k + 1], ring[j] - ring[k]); }
    }
    const want = Math.min(8, Math.round(Math.abs(polyArea(ring)) / 160));
    for (let k = 0, tries = 0; k < want && tries < want * 6; tries++) {
      const x = minx + rnd() * (maxx - minx), z = minz + rnd() * (maxz - minz);
      if (!pointInPoly(x, z, ring) || !carOk(x, z)) continue;
      cars.push(x, z, ba + Math.PI / 2 + (rnd() < 0.5 ? Math.PI : 0), Math.floor(rnd() * 1e6)); k++;
    }
  }
  out.cars = new Float32Array(cars.slice(0, 13 * 4));
  // outdoor zombie spawn points
  const zo = [];
  for (let tries = 0; tries < 400 && zo.length < 120; tries++) {
    const x = T.ox + rnd() * TILE, z = T.oz + rnd() * TILE;
    if (T.inBld(x, z, null, 0.6)) continue;
    if (T.onRoad(x, z) || rnd() < 0.25) zo.push(x, z);
  }
  out.zout = new Float32Array(zo);
  out.zin = new Float32Array(out.zin);
  out.segs = new Float32Array(out.segs);
  out.streets = T.roads.filter((r) => r.name && r.cls <= 6).map((r) => ({ n: r.name, pts: new Float32Array(r.pts) }));
  out.roadsAll = T.roads.filter((r) => r.cls <= 5).map((r) => ({ w: r.w, cls: r.cls, pts: new Float32Array(r.pts) }));
  xfer(tr, out.bld);
  tr.push(out.cars.buffer, out.zout.buffer, out.zin.buffer, out.segs.buffer);
  return [out, tr];
}

self.onmessage = async (e) => {
  const { id, tx, tz, mode, base, clear } = e.data;
  try {
    const T = await loadTile(base, tx, tz);
    T.clear = clear;
    if (mode === 'near' && !T.areas) buildGround(T);
    const [res, tr] = mode === 'base' ? buildBase(T) : buildNear(T);
    res.id = id; res.tx = tx; res.tz = tz; res.mode = mode;
    self.postMessage(res, tr);
  } catch (err) {
    self.postMessage({ id, tx, tz, mode, error: String((err && err.stack) || err) });
  }
};
