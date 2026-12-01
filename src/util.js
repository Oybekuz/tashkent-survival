// Small shared helpers (used by both the main thread and the tile workers).

export const TILE = 256;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length) % arr.length];

export function angDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function pointInPoly(x, z, pts) {
  // pts: flat [x0,z0,x1,z1,...]
  let inside = false;
  const n = pts.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function polyArea(pts) {
  let a = 0;
  const n = pts.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) a += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  return a / 2;
}

export function distToSeg(px, pz, x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - x0) * dx + (pz - z0) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = x0 + dx * t, cz = z0 + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

export function fmtTime(hours) {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

// Building kinds (ground-floor use) and structural classes, mirrored from tools/build_tiles.py
export const K = {
  HOUSE: 0, APT: 1, GROCERY: 2, FOOD: 3, MED: 4, POLICE: 5, HARDWARE: 6, INDUSTRIAL: 7, SCHOOL: 8, OFFICE: 9,
  RETAIL: 10, FUEL: 11, RELIGIOUS: 12, HOTEL: 13, FIRE: 14, CULTURE: 15, SHED: 16, TRANSPORT: 17, CANOPY: 18,
  CONSTRUCTION: 19, MALL: 20, GUNSHOP: 21,
};
export const S = { HOUSE: 0, BLOCK: 1, PUBLIC: 2, INDUSTRIAL: 3, SMALL: 4, CANOPY: 5, CONSTRUCTION: 6 };
export const KIND_NAMES = ['House', 'Apartment block', 'Grocery', 'Eatery', 'Clinic / Pharmacy', 'Police post', 'Workshop', 'Industrial building',
  'School', 'Office', 'Shop', 'Fuel station', 'Mosque', 'Hotel', 'Fire station', 'Public hall', 'Shed', 'Station', 'Canopy',
  'Construction site', 'Shopping mall', 'Hunting shop'];

// Texture-array layer ids of the old flat map, still used by geo.js boxes (the quarantine line in landmarks.js).
export const L = {
  ASPHALT: 0, ROAD_DASH: 1, ROAD_MAJOR: 2, SIDEWALK: 3, GRASS: 4, FOREST: 5, FIELD: 6, PLAZA: 7, PARKING: 8, RAIL: 9,
  WATER: 10, PATH: 11, GROUND: 12, PITCH: 13,
  PLASTER: 14, PLASTER_WIN: 15, PANEL_WIN: 16, PANEL: 17, BRICK_WIN: 18, BRICK: 19, GLASS: 20, OFFICE_WIN: 21,
  METAL: 22, CLAY: 23, MARBLE: 24, MAJOLICA: 25, LATTICE: 26, CONCRETE: 27,
  ROOF_FLAT: 28, ROOF_METAL: 29, FLOOR_WOOD: 30, FLOOR_TILE: 31, WALL_INT: 32, WHITE: 33, DOME: 34, CLAY_WIN: 35,
  WOOD: 36, RUNWAY: 37, CARPET: 38, CEMETERY: 39,
  COUNT: 40,
};
