// Interiors: furnishes every room of a building from its blueprint, randomly but by rules, so it is always playable.
//   furnishLevel(bp, k, y, rm, PIECES) -> [{ n: furniture name, x, y, z, yaw }]   (blueprint metres; yaw turns the part's +z front)
// Rules:
//   - a room gets a type from the building's use (bp.use = { kind, struct, shop }) and its size, doors, windows and stairs
//   - wall items stand with their back on a wall face; tall ones never in front of a window, nothing in front of a door
//   - free items (tables, desks, gondolas, racks) stand in rows with aisles
//   - after every item a walk test (0.6 m body) checks that all doorways and stairs of the room still connect;
//     an item that would cut a path, close a doorway or wall someone in is not placed. Nowhere can trap the player.
import { FURN } from './furniture.js';

const CELL = 1.5, WT = 0.25;
const LVS = (bp) => (bp.basement ? (bp._lv || (bp._lv = [bp.basement, ...bp.levels])) : bp.levels);   // same list as grid.js allLevels()
function rng(seed) { let s = seed >>> 0; const r = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1)); r.pick = (a) => a[Math.floor(r() * a.length)]; r.chance = (p) => r() < p; return r; }

// room programmes: [item, mode, min, max, chance]   mode: wall | low (wall, ok under a window) | free | grid | floor
// Families may add their own room programmes: defProgram('mkt_sales', [...]) (name them with the family prefix)
export function defProgram(name, list) { PROG[name] = list; }
// L.clear (Set of cell indices on a level): floor kept free of furniture (queues in front of counters); FURN[name][4]: aisle of 'grid' items;
// FURNISH_HOOKS.shopRoom(bp, k, room, ri, use, si) -> programme name (si: the shop room's number on the floor) for a shop room (ground-floor shops of apartment blocks)
export const FURNISH_HOOKS = { shopRoom: null };
const PROG = {
  living: [['floor_carpet', 'floor', 1, 1, 0.7], ['sofa', 'low', 1, 1, 0.95], ['tv_stand', 'low', 1, 1, 0.85], ['armchair', 'low', 0, 2, 0.6], ['vitrine', 'wall', 1, 1, 0.5], ['bookshelf', 'wall', 1, 2, 0.4], ['chest', 'low', 1, 1, 0.4], ['table_set', 'free', 1, 1, 0.35]],
  // mehmonxona today: a long guest table with chairs, sofa, wall unit with crockery, TV; the low xontaxta + kurpacha is rare now
  mehmon: [['floor_carpet', 'floor', 1, 1, 0.9], ['guest_table', 'free', 1, 1, 0.9], ['vitrine', 'wall', 1, 2, 0.85], ['sofa', 'low', 1, 1, 0.6], ['tv_stand', 'low', 1, 1, 0.65], ['armchair', 'low', 1, 2, 0.3], ['wall_carpet', 'wall', 1, 1, 0.12], ['sufa', 'free', 1, 1, 0.08]],
  bedroom: [['bed_double', 'wall', 1, 1, 0.75], ['bed_single', 'low', 1, 2, 0.25], ['wardrobe', 'wall', 1, 1, 0.9], ['chest', 'low', 1, 1, 0.6], ['wall_carpet', 'wall', 1, 1, 0.35], ['floor_carpet', 'floor', 1, 1, 0.4]],
  kitchen: [['kitchen', 'wall', 1, 1, 1], ['fridge', 'wall', 1, 1, 0.9], ['table_set', 'free', 1, 1, 0.7], ['chest', 'low', 1, 1, 0.2]],
  bath: [['bath', 'low', 1, 1, 0.8], ['toilet', 'low', 1, 1, 0.9], ['basin', 'low', 1, 1, 0.9]],
  hall: [['wardrobe', 'wall', 1, 1, 0.4], ['chest', 'low', 1, 1, 0.4], ['armchair', 'low', 1, 1, 0.15]],
  shop: [['counter', 'free', 1, 1, 0.95], ['shelf', 'wall', 2, 8, 1], ['gondola', 'grid', 1, 12, 0.9]],
  office: [['cabinet', 'wall', 1, 3, 0.8], ['bookshelf', 'wall', 1, 2, 0.5], ['desk', 'grid', 1, 8, 1]],
  corridor: [['cabinet', 'wall', 1, 1, 0.12]],          // corridors stay clear: at most one cabinet against a blank wall
  lobby: [['sofa', 'low', 1, 1, 0.7], ['armchair', 'low', 1, 2, 0.6], ['cabinet', 'wall', 0, 1, 0.3]],          // entrance halls of tall blocks
  storage: [['shelf', 'wall', 1, 4, 0.9], ['cabinet', 'wall', 1, 2, 0.6], ['pallet', 'free', 1, 1, 0.3]],
  cellar: [['shelf', 'wall', 2, 4, 1], ['chest', 'low', 1, 1, 0.5], ['pallet', 'free', 1, 1, 0.3]],          // jars, potatoes, wine
  class: [['blackboard', 'board', 1, 1, 1], ['school_desk', 'class', 4, 16, 1], ['bookshelf', 'wall', 1, 2, 0.6], ['cabinet', 'wall', 1, 1, 0.4]],
  ward: [['hospital_bed', 'low', 2, 6, 1], ['cabinet', 'wall', 1, 2, 0.6]],
  store: [['rack', 'grid', 2, 30, 1], ['pallet', 'free', 2, 8, 0.8], ['workbench', 'wall', 1, 3, 0.6]],
  ablution: [['basin', 'low', 3, 10, 1], ['chest', 'low', 0, 1, 0.3]],          // wudu room of a mosque: a row of basins / taps
  workshop: [['workbench', 'wall', 2, 6, 1], ['rack', 'grid', 1, 6, 0.7], ['pallet', 'free', 1, 6, 0.8], ['cabinet', 'wall', 1, 3, 0.5]],
  // industrial rooms (fam_industrial.js sets them through bp.roomHint)
  machine: [['lathe', 'grid', 2, 8, 1], ['workbench', 'wall', 1, 4, 0.9], ['locker', 'wall', 1, 3, 0.5], ['cabinet', 'wall', 1, 2, 0.5], ['pallet', 'free', 1, 3, 0.6]],
  garage: [['workbench', 'wall', 1, 1, 0.7], ['cabinet', 'wall', 0, 2, 0.5], ['tyres', 'free', 1, 2, 0.6], ['pallet', 'free', 0, 1, 0.3]],
  carshop: [['workbench', 'wall', 2, 5, 1], ['tyres', 'free', 2, 6, 0.9], ['rack', 'free', 1, 2, 0.6], ['cabinet', 'wall', 1, 3, 0.7], ['locker', 'wall', 1, 2, 0.5], ['pallet', 'free', 0, 2, 0.4]],
  wash: [['cabinet', 'wall', 0, 1, 0.5], ['tyres', 'free', 0, 1, 0.3]],
  locker: [['locker', 'wall', 2, 8, 1], ['basin', 'low', 0, 1, 0.5], ['table_set', 'free', 0, 1, 0.3]],
  boiler: [['boiler', 'free', 1, 4, 1], ['pump', 'free', 1, 3, 0.8], ['cabinet', 'wall', 1, 2, 0.6], ['workbench', 'wall', 0, 1, 0.5]],
  tp: [['transformer', 'free', 1, 2, 1], ['cabinet', 'wall', 0, 1, 0.5]],
  pumps: [['pump', 'free', 1, 4, 1], ['cabinet', 'wall', 0, 1, 0.5]],
};

// --------------------------------------------------------------------------------------------- room geometry on a sub-grid
function roomGrid(bp, room, nx, cellsTotal) {
  const r = cellsTotal > 150 ? 0.5 : 0.25, per = Math.round(CELL / r);
  let i0 = 1e9, j0 = 1e9, i1 = -1, j1 = -1; for (const c of room.cells) { const i = c % nx, j = (c - i) / nx; i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j); }
  const W = (i1 - i0 + 1) * per, H = (j1 - j0 + 1) * per, occ = new Uint8Array(W * H);     // 0 outside, 1 free, 2 furniture, 3 keep clear
  for (const c of room.cells) { const i = c % nx, j = (c - i) / nx; for (let b = 0; b < per; b++) for (let a = 0; a < per; a++) occ[((i - i0) * per + a) + ((j - j0) * per + b) * W] = 1; }
  return { r, per, i0, j0, W, H, occ, x0: i0 * CELL, z0: j0 * CELL };
}
const sub = (G, x, z) => [Math.floor((x - G.x0) / G.r), Math.floor((z - G.z0) / G.r)];
function rectCells(G, x0, z0, x1, z1) {            // sub-cells whose centres lie in the rectangle
  const out = []; const [a0, b0] = sub(G, x0 + G.r / 2, z0 + G.r / 2), [a1, b1] = sub(G, x1 - G.r / 2, z1 - G.r / 2);
  for (let b = Math.max(0, b0); b <= Math.min(G.H - 1, b1); b++) for (let a = Math.max(0, a0); a <= Math.min(G.W - 1, a1); a++) out.push(a + b * G.W);
  return out;
}
// walk test: free sub-cells eroded by one (0.6 m body), all anchors in one component
function walkable(G) {
  const { W, H, occ } = G; const f = (a, b) => a >= 0 && b >= 0 && a < W && b < H && (occ[a + b * W] === 1 || occ[a + b * W] === 3);   // 4 = wall strip, 2 = furniture, 0 = outside
  const ok = new Uint8Array(W * H); const e = G.r <= 0.25 ? 1 : 0;
  for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) if (f(a, b) && (!e || (f(a + 1, b) && f(a - 1, b) && f(a, b + 1) && f(a, b - 1)))) ok[a + b * W] = 1;
  return ok;
}
function connected(G) {
  if (G.anchors.length < 2 && !G.anchors.length) return true;
  const ok = walkable(G); const { W, H } = G;
  const starts = G.anchors.map((cs) => cs.find((c) => ok[c])); if (starts.some((s) => s === undefined)) return false;
  const seen = new Uint8Array(W * H); const q = [starts[0]]; seen[starts[0]] = 1;
  while (q.length) { const c = q.pop(), a = c % W, b = (c - a) / W; for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = a + da, y = b + db; if (x < 0 || y < 0 || x >= W || y >= H) continue; const d = x + y * W; if (!ok[d] || seen[d]) continue; seen[d] = 1; q.push(d); } }
  return starts.every((s) => seen[s]);
}

// --------------------------------------------------------------------------------------------- fine doorway check (0.1 m, 0.6 m body)
// Every doorway of room ri must reach every other one, around walls (incl. partition stubs) and the given furniture boxes.
// The room's grid without furniture (its cells, the wall margins, the partition stubs, the doorway points) does not change
// while the room is furnished: it is built once per room and level and kept; each call only stamps its boxes on a copy.
// Same cells, same tests, same answers as building it all every call (which made furnishing large halls very slow).
const DC_BASE = new WeakMap();                     // rm -> Map('k:ri' -> base grid)
function doorsBase(bp, k, rm, ri, PIECES) {
  let M = DC_BASE.get(rm); if (!M) DC_BASE.set(rm, (M = new Map()));
  const L = LVS(bp)[k], key = k + ':' + ri, old = M.get(key);
  if (old && old.walls === L.walls && old.nw === L.walls.length && old.P === PIECES && old.bp === bp) return old;
  const STEP = 0.1, BODY = 0.3, nx = bp.nx, nz = bp.nz, room = rm.rooms[ri];
  const roomOf = (x, z) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); return i >= 0 && j >= 0 && i < nx && j < nz ? rm.id[i + j * nx] : -1; };
  const inR = (a, b) => a >= 0 && b >= 0 && a < nx && b < nz && rm.id[a + b * nx] === ri;
  let i0 = 1e9, j0 = 1e9, i1 = -1, j1 = -1; for (const c of room.cells) { const i = c % nx, j = (c - i) / nx; i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j); }
  const X0 = i0 * CELL, Z0 = j0 * CELL, W = Math.round((i1 - i0 + 1) * CELL / STEP), H = Math.round((j1 - j0 + 1) * CELL / STEP);
  const inner = []; for (const w of L.walls) { const [i, j, axis, face, piece] = w; const P = PIECES[piece]; if (!P || P.open || P.blocks === false) continue; const n = Math.max(1, P.cells || 1);
    for (let t = 0; t < n; t++) { const ei = axis ? i : i + t, ej = axis ? j + t : j, A = axis === 0 ? [ei, ej - 1] : [ei - 1, ej]; if (inR(A[0], A[1]) && inR(ei, ej)) inner.push([axis, ei * CELL, ej * CELL]); } }
  const free = new Uint8Array(W * H), m = WT / 2 + BODY - 0.05;
  for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) { const x = X0 + (a + 0.5) * STEP, z = Z0 + (b + 0.5) * STEP; if (roomOf(x, z) !== ri) continue;
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), fx = x - ci * CELL, fz = z - cj * CELL;
    if ((fx < m && !inR(ci - 1, cj)) || (fx > CELL - m && !inR(ci + 1, cj)) || (fz < m && !inR(ci, cj - 1)) || (fz > CELL - m && !inR(ci, cj + 1))) continue;
    free[a + b * W] = 1; }
  // partition stubs: the same test as before, on the cells near each stub only
  for (const [ax, ex, ez] of inner) {
    const xa = ax === 0 ? ex - 0.05 : ex - m, xb = ax === 0 ? ex + CELL + 0.05 : ex + m, za = ax === 0 ? ez - m : ez - 0.05, zb = ax === 0 ? ez + m : ez + CELL + 0.05;
    const a0 = Math.max(0, Math.floor((xa - X0) / STEP) - 1), a1 = Math.min(W - 1, Math.ceil((xb - X0) / STEP) + 1), b0 = Math.max(0, Math.floor((za - Z0) / STEP) - 1), b1 = Math.min(H - 1, Math.ceil((zb - Z0) / STEP) + 1);
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const x = X0 + (a + 0.5) * STEP, z = Z0 + (b + 0.5) * STEP;
      if (ax === 0 ? Math.abs(z - ez) < m && x > ex - 0.05 && x < ex + CELL + 0.05 : Math.abs(x - ex) < m && z > ez - 0.05 && z < ez + CELL + 0.05) free[a + b * W] = 0; }
  }
  const pts = [];
  for (const w of L.walls) { const [i, j, axis, face, piece] = w; const P = PIECES[piece]; if (!P || (P.open !== 'door' && P.open !== 'opening')) continue;
    const cx = axis === 0 ? (i + 0.5) * CELL : i * CELL, cz = axis === 0 ? j * CELL : (j + 0.5) * CELL;
    for (const sg of [-1, 1]) { const px = cx + (axis === 1 ? sg * 0.45 : 0), pz = cz + (axis === 0 ? sg * 0.45 : 0); if (roomOf(px, pz) === ri) pts.push([px, pz]); } }
  const e = { walls: L.walls, nw: L.walls.length, P: PIECES, bp, STEP, BODY, X0, Z0, W, H, free, pts, empty: undefined };
  M.set(key, e); return e;
}
function doorsReach(e, free) {
  const { STEP, X0, Z0, W, H, pts } = e, idx = ([x, z]) => Math.floor((x - X0) / STEP) + Math.floor((z - Z0) / STEP) * W;
  const seen = new Uint8Array(W * H), s0 = idx(pts[0]); if (!free[s0]) return null; const q = [s0]; seen[s0] = 1;
  while (q.length) { const c = q.pop(), a = c % W, b = (c - a) / W; for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = a + da, y = b + db; if (x < 0 || y < 0 || x >= W || y >= H) continue; const d = x + y * W; if (free[d] && !seen[d]) { seen[d] = 1; q.push(d); } } }
  return pts.every((p) => seen[idx(p)]);
}
export function doorsConnected(bp, k, rm, ri, PIECES, boxes) {
  const e = doorsBase(bp, k, rm, ri, PIECES); if (e.pts.length < 2) return true;
  const { STEP, BODY, X0, Z0, W, H } = e;
  // a room that is cut even when empty: judge only what furniture changes
  if (e.empty === undefined) { const r = doorsReach(e, e.free); e.empty = r === null ? false : r; }
  const withoutFurniture = boxes.length ? e.empty : null;
  let free = e.free;
  if (boxes.length) {
    free = e.free.slice();
    for (const B of boxes) {
      const a0 = Math.max(0, Math.floor((B[0] - BODY + 0.05 - X0) / STEP) - 1), a1 = Math.min(W - 1, Math.ceil((B[2] + BODY - 0.05 - X0) / STEP) + 1);
      const b0 = Math.max(0, Math.floor((B[1] - BODY + 0.05 - Z0) / STEP) - 1), b1 = Math.min(H - 1, Math.ceil((B[3] + BODY - 0.05 - Z0) / STEP) + 1);
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const x = X0 + (a + 0.5) * STEP, z = Z0 + (b + 0.5) * STEP;
        if (x > B[0] - BODY + 0.05 && x < B[2] + BODY - 0.05 && z > B[1] - BODY + 0.05 && z < B[3] + BODY - 0.05) free[a + b * W] = 0; }
    }
  }
  const r = doorsReach(e, free);
  if (r === null) return withoutFurniture === false;
  return r || withoutFurniture === false;
}

// --------------------------------------------------------------------------------------------- one level
export function furnishLevel(bp, k, y, rm, PIECES, stairCells = () => 3) {
  const LV = LVS(bp), L = LV[k], nx = bp.nx, nz = bp.nz, out = [], use = bp.use || {};
  if (L.open || L.bare) return out;                                    // open roofs and technical floors stay empty
  // edge map: what stands on every cell edge of this level
  const edges = new Map();
  for (const w of L.walls) { const [i, j, axis, face, piece] = w; const P = PIECES[piece]; if (!P) continue; const n = Math.max(1, P.cells || 1);
    for (let t = 0; t < n; t++) edges.set(axis + ':' + (axis ? i : i + t) + ':' + (axis ? j + t : j), { P, face }); }
  const stairs = []; for (const s of L.stairs || []) stairs.push({ s, up: true, h: L.h }); if (k > 0) for (const s of LV[k - 1].stairs || []) stairs.push({ s, up: false, h: LV[k - 1].h });
  const total = rm.rooms.reduce((a, r) => a + r.cells.length, 0);
  const types = roomTypes(bp, k, rm, edges, use, nx, nz);
  const fireRooms = fireBoardRooms(bp, k, rm, edges, types, total);
  rm.rooms.forEach((room, ri) => {
    const type = bp.roomType ? bp.roomType(k, room, types[ri]) : types[ri]; if (!type || !PROG[type]) return;   // a generator may retype rooms (lobbies, shops)
    const R = rng(((bp.seed >>> 0) * 2654435761 + k * 977 + ri * 7919) >>> 0);
    const G = roomGrid(bp, room, nx, room.cells.length); G.anchors = []; G.boxes = []; const stairSet = new Set();
    if (L.clear) for (const c of room.cells) if (L.clear.has(c)) { const ci = c % nx, cj = (c - ci) / nx; for (const s of rectCells(G, ci * CELL, cj * CELL, (ci + 1) * CELL, (cj + 1) * CELL)) if (G.occ[s] === 1) G.occ[s] = 3; }
    const inRoom = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && rm.id[i + j * nx] === ri;
    // boundary edges -> wall runs; doors -> anchors + keep-clear
    const runs = [], doorPts = [];
    for (const c of room.cells) {
      const i = c % nx, j = (c - i) / nx;
      for (const [di, dj, axis, ei, ej] of [[0, -1, 0, i, j], [0, 1, 0, i, j + 1], [-1, 0, 1, i, j], [1, 0, 1, i + 1, j]]) {
        if (inRoom(i + di, j + dj)) continue;
        const e = edges.get(axis + ':' + ei + ':' + ej); const nxv = -di, nzv = -dj;                    // inward normal
        const lx = axis === 0 ? i * CELL : ei * CELL, lz = axis === 0 ? ej * CELL : j * CELL;          // edge start
        const kind = !e ? 'none' : e.P.open === 'door' || e.P.open === 'opening' ? 'door' : e.P.open === 'window' || e.P.blocks === false || e.P.name === 'shop' ? 'low' : 'solid';
        if (kind === 'door') {                                                                         // keep a 1.1 m apron clear, anchor the path
          const cx = axis === 0 ? lx + CELL / 2 : lx, cz = axis === 0 ? lz : lz + CELL / 2;
          doorPts.push([cx, cz, e.face !== 0, axis]);
          const ax0 = cx - (axis === 0 ? 0.6 : 0) + Math.min(0, nxv) * 1.1, ax1 = cx + (axis === 0 ? 0.6 : 0) + Math.max(0, nxv) * 1.1;
          const az0 = cz - (axis === 1 ? 0.6 : 0) + Math.min(0, nzv) * 1.1, az1 = cz + (axis === 1 ? 0.6 : 0) + Math.max(0, nzv) * 1.1;
          const cs = rectCells(G, ax0, az0, ax1, az1); for (const s of cs) if (G.occ[s] === 1) G.occ[s] = 3; G.anchors.push(cs);
          continue;
        }
        // the strip along a wall face is not walkable (the wall is 0.125 m thick on this side)
        if (G.r <= 0.25) { const bx0 = axis === 0 ? lx : lx + (nxv > 0 ? 0 : -G.r), bz0 = axis === 0 ? lz + (nzv > 0 ? 0 : -G.r) : lz;
          for (const c of rectCells(G, bx0, bz0, bx0 + (axis === 0 ? CELL : G.r), bz0 + (axis === 0 ? G.r : CELL))) if (G.occ[c] === 1) G.occ[c] = 4; }
        if (kind === 'none') continue;
        runs.push({ axis, nxv, nzv, x: lx, z: lz, len: CELL, kind });
      }
    }
    // wall pieces standing inside the room (partition stubs): solid ones block a strip on both sides, doorways get aprons + anchors
    for (const [key, e] of edges) {
      const [axis, ei, ej] = key.split(':').map(Number); const A = axis === 0 ? [ei, ej - 1] : [ei - 1, ej];
      if (!inRoom(A[0], A[1]) || !inRoom(ei, ej)) continue;
      const lx = ei * CELL, lz = ej * CELL, isDoor = e.P.open === 'door' || e.P.open === 'opening';
      if (isDoor) { for (const sgn of [-1, 1]) { const x0 = axis === 0 ? lx : lx + Math.min(0, sgn) * 1.1, z0 = axis === 0 ? lz + Math.min(0, sgn) * 1.1 : lz;
          const cs = rectCells(G, x0 + (axis === 0 ? 0.15 : 0), z0 + (axis === 1 ? 0.15 : 0), x0 + (axis === 0 ? CELL - 0.15 : 1.1), z0 + (axis === 0 ? 1.1 : CELL - 0.15));
          for (const c of cs) if (G.occ[c] === 1) G.occ[c] = 3; G.anchors.push(cs); } }
      else { const t = Math.max(G.r, WT / 2 + 0.01); for (const c of rectCells(G, lx - (axis === 1 ? t : 0), lz - (axis === 0 ? t : 0), lx + (axis === 0 ? CELL : t), lz + (axis === 1 ? CELL : t))) G.occ[c] = 0; }
    }
    // stairs: flight cells and the landing cells at both ends stay clear and must connect
    for (const { s: [si, sj, dir, n], up, h: sh } of stairs) {
      const len = n || stairCells(sh); const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
      const cellsF = []; for (let d = -1; d <= len; d++) cellsF.push([si + dx * d, sj + dz * d]);
      let touched = false;
      for (let d = 0; d < len; d++) stairSet.add((si + dx * d) + ',' + (sj + dz * d));
      for (const [ci, cj] of cellsF) { if (!inRoom(ci, cj)) continue; touched = true; const cs = rectCells(G, ci * CELL, cj * CELL, (ci + 1) * CELL, (cj + 1) * CELL); for (const s of cs) if (G.occ[s] === 1) G.occ[s] = 3; }
      if (touched) { const [ci, cj] = up ? cellsF[0] : cellsF[cellsF.length - 1]; if (inRoom(ci, cj)) G.anchors.push(rectCells(G, ci * CELL, cj * CELL, (ci + 1) * CELL, (cj + 1) * CELL)); }
    }
    // merge collinear runs of the same kind
    runs.sort((a, b) => a.axis - b.axis || a.nxv - b.nxv || a.nzv - b.nzv || (a.axis ? a.x - b.x || a.z - b.z : a.z - b.z || a.x - b.x));
    const merged = []; for (const r of runs) { const m = merged[merged.length - 1];
      if (m && m.axis === r.axis && m.nxv === r.nxv && m.nzv === r.nzv && m.kind === r.kind && (r.axis ? m.x === r.x && Math.abs(m.z + m.len - r.z) < 1e-6 : m.z === r.z && Math.abs(m.x + m.len - r.x) < 1e-6)) m.len += CELL; else merged.push({ ...r }); }
    if (!connected(G)) return;                                                                         // odd shape: leave it empty rather than risk it
    const place = (name, x, z, yaw, w, d) => {                                                         // footprint test + walk test, then commit
      const rot = Math.abs(Math.sin(yaw)) > 0.5, hw = (rot ? d : w) / 2, hd = (rot ? w : d) / 2;
      const cs = rectCells(G, x - hw, z - hd, x + hw, z + hd); if (!cs.length) return false;
      for (const s of cs) if (G.occ[s] !== 1 && G.occ[s] !== 4) return false;
      // exact outline: corners and edge points must lie in this room and clear of wall faces (WT / 2)
      for (const [px, pz] of [[x - hw, z - hd], [x + hw, z - hd], [x - hw, z + hd], [x + hw, z + hd], [x, z - hd], [x, z + hd], [x - hw, z], [x + hw, z]]) {
        const qx = px + Math.sign(x - px) * 0.01, qz = pz + Math.sign(z - pz) * 0.01; if (stairSet.has(Math.floor(qx / CELL) + ',' + Math.floor(qz / CELL))) return false;
        const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL); if (!inRoom(ci, cj)) return false;
        const fx = px - ci * CELL, fz = pz - cj * CELL, m = WT / 2 + 0.005;
        if ((fx < m && !inRoom(ci - 1, cj)) || (fx > CELL - m && !inRoom(ci + 1, cj)) || (fz < m && !inRoom(ci, cj - 1)) || (fz > CELL - m && !inRoom(ci, cj + 1))) return false;
      }
      for (const B of G.boxes) if (x - hw < B[2] + 0.03 && x + hw > B[0] - 0.03 && z - hd < B[3] + 0.03 && z + hd > B[1] - 0.03) return false;   // exact footprints never touch
      if (x - hw < G.x0 - 1e-6 || z - hd < G.z0 - 1e-6) return false;
      const prev = cs.map((c) => G.occ[c]); for (const s of cs) G.occ[s] = 2;
      if (!connected(G)) { cs.forEach((c, q) => { G.occ[c] = prev[q]; }); return false; }
      out.push({ n: name, x, y, z, yaw, room: ri, box: [x - hw, z - hd, x + hw, z + hd] }); G.boxes.push([x - hw, z - hd, x + hw, z + hd]); return true;
    };
    const wallSlots = (mode) => R.chance(0.5) ? merged.slice().reverse() : merged.slice();
    const tryWall = (name, mode) => {
      const [w, d, h] = FURN[name]; const tall = h > 0.95;
      const order = wallSlots(mode), off = R.int(0, order.length - 1); for (let t = 0; t < order.length; t++) { const r = order[(t + off) % order.length];   // every run once, from a random start
        if (r.kind !== 'solid' && (tall || mode === 'wall')) continue; if (r.len < w + 0.1) continue;
        const along = r.axis === 0 ? [1, 0] : [0, 1]; const yaw = Math.atan2(r.nxv, r.nzv);
        const steps = Math.floor((r.len - w - 0.1) / 0.25); const offs = []; for (let s = 0; s <= steps; s++) offs.push(0.05 + w / 2 + s * 0.25); if (R.chance(0.5)) offs.reverse();
        for (const o of offs) { const px = r.x + along[0] * o + r.nxv * (WT / 2 + d / 2 + 0.02), pz = r.z + along[1] * o + r.nzv * (WT / 2 + d / 2 + 0.02); if (place(name, px, pz, yaw, w, d)) return true; }
      }
      return false;
    };
    const tryFree = (name) => {
      const [w, d] = FURN[name]; const cand = [];
      for (const c of room.cells) { const i = c % nx, j = (c - i) / nx; for (const [ox, oz] of [[0.75, 0.75], [1.5, 1.5], [0.75, 1.5], [1.5, 0.75]]) cand.push([i * CELL + ox, j * CELL + oz]); }
      let cx = 0, cz = 0; for (const [x, z] of cand) { cx += x; cz += z; } cx /= cand.length; cz /= cand.length;
      // nearest to the room's middle first, a little shuffled: the jitter is drawn once per spot, because a comparator that draws
      // random numbers sorts (and uses up the RNG) differently in each JavaScript engine
      const near = cand.map((p) => [Math.hypot(p[0] - cx, p[1] - cz) + (R() - 0.5) * 0.3, p]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      for (const [x, z] of near.slice(0, 40)) for (const yaw of R.chance(0.5) ? [0, Math.PI / 2] : [Math.PI / 2, 0]) if (place(name, x, z, yaw, w, d)) return true;
      return false;
    };
    const tryFloor = (name) => {                                                                       // carpets: under everything, never block walking
      const [w, d] = FURN[name]; let cx = 0, cz = 0; for (const c of room.cells) { cx += (c % nx + 0.5) * CELL; cz += (Math.floor(c / nx) + 0.5) * CELL; } cx /= room.cells.length; cz /= room.cells.length;
      for (const yaw of [0, Math.PI / 2]) { const rot = yaw > 0, hw = (rot ? d : w) / 2, hd = (rot ? w : d) / 2; const cs = rectCells(G, cx - hw, cz - hd, cx + hw, cz + hd);
        let onStair = false;                                                                           // never over a stair opening or under a flight
        for (let i = Math.floor((cx - hw) / CELL); i <= Math.floor((cx + hw - 1e-6) / CELL) && !onStair; i++) for (let j = Math.floor((cz - hd) / CELL); j <= Math.floor((cz + hd - 1e-6) / CELL); j++) if (stairSet.has(i + ',' + j)) { onStair = true; break; }
        if (!onStair && cs.length && cs.every((s) => G.occ[s] !== 0) && cs.length >= (hw * 2 / G.r) * (hd * 2 / G.r) * 0.95) { out.push({ n: name, x: cx, y: y + 0.002, z: cz, yaw }); return true; } }
      return false;
    };
    // rows of free items with aisles; 'class' rows face the blackboard
    let board = null;
    const tryGrid = (name, max, faceYaw) => {
      const [w, d] = FURN[name]; let n = 0; const yaw = faceYaw ?? (R.chance(0.5) ? 0 : Math.PI / 2); const rot = Math.abs(Math.sin(yaw)) > 0.5;
      const ai = FURN[name][4];
      const sx = (rot ? d : w) + (ai ?? (name === 'rack' ? 1.6 : name === 'gondola' ? 1.3 : 0.6)), sz = (rot ? w : d) + (ai ?? (name === 'rack' ? 1.6 : name === 'gondola' ? 1.3 : 0.5));
      const xs = G.x0 + 1.2 + (rot ? d : w) / 2, zs = G.z0 + 1.2 + (rot ? w : d) / 2;
      for (let z = zs; z < G.z0 + G.H * G.r - 1.0 && n < max; z += rot ? sx : sz) for (let x = xs; x < G.x0 + G.W * G.r - 1.0 && n < max; x += rot ? sz : sx) if (place(name, x, z, yaw, w, d)) n++;
      return n;
    };
    // generator-planned items first (checkout rows, aisles, stalls): bp.fixedFurn(k, room, type) -> [[name, x, z, yaw], ...], each still walk-tested
    if (bp.fixedFurn) for (const [name, fx, fz, fyaw] of bp.fixedFurn(k, room, type) || []) if (FURN[name]) place(name, fx, fz, fyaw, FURN[name][0], FURN[name][1]);
    // a strip of a room (no cell with the room on all four sides, e.g. a one-cell shop unit or a corridor): no rows of free items
    const inStrip = (i, j) => i >= 0 && j >= 0 && i < nx && room.cells.includes(i + j * nx);
    const strip = !room.cells.some((c) => { const i = c % nx, j = (c - i) / nx; return inStrip(i + 1, j) && inStrip(i - 1, j) && inStrip(i, j + 1) && inStrip(i, j - 1); });
    // a row's name may list fallbacks, 'big|small|small@wall': for free and wall items the first that fits is placed (@mode: placed that way)
    for (const [names, mode, a, b, p] of PROG[type]) {
      const alts = names.split('|').map((n) => n.split('@')).filter(([n]) => FURN[n]), name = alts.length ? alts[0][0] : null;
      if (!name || !R.chance(p)) continue; const cnt = R.int(a, b);
      if (strip && (mode === 'grid' || mode === 'class')) continue;
      if (mode === 'floor') { tryFloor(name); continue; }
      if (mode === 'grid') { tryGrid(name, Math.round(cnt * Math.max(1, room.cells.length / 40))); continue; }   // big halls fill up
      if (mode === 'board') { for (const r of merged.filter((m) => m.kind === 'solid' && m.len >= 2.6).sort((a, b) => b.len - a.len)) { const yaw = Math.atan2(r.nxv, r.nzv), along = r.axis === 0 ? [1, 0] : [0, 1], o = r.len / 2; if (place(name, r.x + along[0] * o + r.nxv * (WT / 2 + 0.06), r.z + along[1] * o + r.nzv * (WT / 2 + 0.06), yaw, FURN[name][0], 0.08)) { board = r; break; } } continue; }
      if (mode === 'class') {                                                                         // rows facing the board (or the longest wall)
        const ref = board || merged.slice().sort((a, b) => b.len - a.len)[0]; if (ref) tryGrid(name, Math.round(cnt * Math.max(1, room.cells.length / 24)), Math.atan2(ref.nxv, ref.nzv)); continue; }
      for (let c = 0; c < cnt; c++) if (!alts.some(([n, m = mode]) => (m === 'free' ? tryFree(n) : tryWall(n, m)))) break;
    }
    // the fire board (owner, 2026-12-16): on a solid wall as near an outside door as it fits (never in a doorway's apron, on a stair,
    // in front of a window or blocking a path: place() and the final check), after the room's own furniture so that stays as it was
    if (fireRooms.includes(ri)) {
      const [w, d] = FURN.fireboard, ext = doorPts.filter((q) => q[2]), ref = ext.length ? ext : doorPts, cand = [];
      for (const r of merged) { if (r.kind !== 'solid' || r.len < w + 0.1) continue; const along = r.axis === 0 ? [1, 0] : [0, 1], yaw = Math.atan2(r.nxv, r.nzv);
        for (let o = 0.05 + w / 2; o <= r.len - 0.05 - w / 2 + 1e-6; o += 0.25) { const px = r.x + along[0] * o + r.nxv * (WT / 2 + d / 2 + 0.02), pz = r.z + along[1] * o + r.nzv * (WT / 2 + d / 2 + 0.02);
          cand.push([ref.reduce((m, q) => Math.min(m, Math.hypot(px - q[0], pz - q[1])), 1e9), px, pz, yaw]); } }
      cand.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
      // clear of the whole doorway cell and 1.2 m in front of it on both sides (the aprons above are narrower, for chairs and shelves)
      const offDoors = (px, pz, yaw) => { const rot = Math.abs(Math.sin(yaw)) > 0.5, hw = (rot ? d : w) / 2, hd = (rot ? w : d) / 2;
        return doorPts.every(([cx, cz, , ax]) => { const ex = ax === 0 ? CELL / 2 : 1.2, ez = ax === 0 ? 1.2 : CELL / 2; return px + hw <= cx - ex || px - hw >= cx + ex || pz + hd <= cz - ez || pz - hd >= cz + ez; }); };
      for (const [, px, pz, yaw] of cand) if (offDoors(px, pz, yaw) && place('fireboard', px, pz, yaw, w, d)) break;
    }
    // final fine check of the whole room; take back the latest items until every doorway connects again
    const mine = () => out.filter((f) => f.room === ri && !/carpet/.test(f.n));
    for (const f of out) if (f.room === undefined) f.room = ri;
    let guard = 40;
    while (guard-- > 0 && !doorsConnected(bp, k, rm, ri, PIECES, mine().map((f) => f.box))) { const last = mine().pop(); if (!last) break; out.splice(out.indexOf(last), 1); }
  });
  for (const f of out) { delete f.room; delete f.box; }
  return out;
}

// --------------------------------------------------------------------------------------------- the fire board
// Fire regulations (the post-Soviet "pozharniy shchit") put a fire board by the entrance of warehouses, workshops, garages, depots,
// fuel stations, schools, markets, shops, hospitals, offices and halls. Ground floor of buildings of those kinds big enough (FIRE_BOARD:
// kind -> ground-floor cells from which they get one; 2 boards from 400 cells), 85 % of them (some were never hung or were taken):
// the rooms it goes in, best first: a corridor or lobby with an outside door, then stores and workshops, shops, offices.
export const FIRE_BOARD = { INDUSTRIAL: 40, SHED: 40, TRANSPORT: 40, FUEL: 8, FIRE: 20, CONSTRUCTION: 40, SCHOOL: 80, MALL: 80, GROCERY: 120, HARDWARE: 80, RETAIL: 160,
  CULTURE: 80, MED: 80, HOTEL: 120, OFFICE: 160, POLICE: 80 };
const FB_RANK = { corridor: 0, lobby: 0, store: 1, workshop: 1, garage: 1, carshop: 1, machine: 1, wash: 2, locker: 2, storage: 3, office: 5, class: 8 };
function fireBoardRooms(bp, k, rm, edges, types, total) {
  const use = bp.use || {}, min = FIRE_BOARD[use.kind], G0 = bp.basement ? 1 : 0;
  if (k !== G0 || !min || total < min || !FURN.fireboard) return [];
  const R = rng(((bp.seed >>> 0) ^ 0x0f1e2b0a) >>> 0); if (!R.chance(0.85)) return [];
  const nx = bp.nx, nz = bp.nz, cand = [];
  rm.rooms.forEach((room, ri) => {
    const type = bp.roomType ? bp.roomType(k, room, types[ri]) : types[ri]; if (!type || !PROG[type] || type === 'bath' || type === 'ward' || (room.stair && room.cells.length <= 12)) return;
    let ext = 0; for (const c of room.cells) { const i = c % nx, j = (c - i) / nx;
      for (const [di, dj, axis, ei, ej] of [[0, -1, 0, i, j], [0, 1, 0, i, j + 1], [-1, 0, 1, i, j], [1, 0, 1, i + 1, j]]) {
        const ni = i + di, nj = j + dj; if (ni >= 0 && nj >= 0 && ni < nx && nj < nz && rm.id[ni + nj * nx] === ri) continue;
        const e = edges.get(axis + ':' + ei + ':' + ej); if (e && e.P.open === 'door' && e.face !== 0) ext++; } }
    cand.push([(FB_RANK[type] ?? 4) * 10 - (ext ? 15 : 0) - Math.min(room.cells.length, 40) / 10, ri]);
  });
  cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return cand.slice(0, total >= 400 ? 2 : 1).map((c) => c[1]);
}

// --------------------------------------------------------------------------------------------- room types
function roomTypes(bp, k, rm, edges, use, nx, nz) {
  const kind = use.kind || 'APT', struct = use.struct || 'BLOCK', R = rng((bp.seed >>> 0) ^ (k * 0x9e3779b9)), G0 = bp.basement ? 1 : 0;
  if (LVS(bp)[k].basement) { const t = []; rm.rooms.forEach((r, ri) => { t[ri] = r.cells.length < 2 || (r.stair && r.cells.length <= 6) ? null : LVS(bp)[k].basement === 'cellar' ? 'cellar' : 'storage'; }); return t; }
  const info = rm.rooms.map((room, ri) => {
    let win = 0, door = 0, extDoor = 0, shopEdge = 0;
    for (const c of room.cells) { const i = c % nx, j = (c - i) / nx;
      for (const [di, dj, axis, ei, ej] of [[0, -1, 0, i, j], [0, 1, 0, i, j + 1], [-1, 0, 1, i, j], [1, 0, 1, i + 1, j]]) {
        const ni = i + di, nj = j + dj; if (ni >= 0 && nj >= 0 && ni < nx && nj < nz && rm.id[ni + nj * nx] === ri) continue;
        const e = edges.get(axis + ':' + ei + ':' + ej); if (!e) continue;
        if (e.P.open === 'window') win++; if (e.P.name === 'shop' || /_shop|retail_glass|retail_door/.test(e.P.name)) shopEdge++; if (e.P.open === 'door') { door++; if (e.face !== 0) extDoor++; }
      } }
    // corridor: no cell of the room has room cells on all four sides (at most 2 cells = 3 m wide), and longer than wide
    const has = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && rm.id[i + j * nx] === ri;
    const core = room.cells.some((c) => { const i = c % nx, j = (c - i) / nx; return has(i + 1, j) && has(i - 1, j) && has(i, j + 1) && has(i, j - 1); });
    const corridor = !core && room.cells.length >= 4 && door >= 2;
    return { ri, n: room.cells.length, win, door, extDoor, shopEdge, corridor, core, stair: room.stair && room.cells.length <= 12 };   // a stairwell; bigger rooms with a stair get furnished around it
  });
  if (bp.roomTypes) { const t = bp.roomTypes(k, rm, info, LVS(bp)[k]); if (t) return t; }        // a generator may type its own rooms (fam_religious)
  const types = []; for (const r of info) if (r.corridor) types[r.ri] = 'corridor';
  // room types set by the generator per cell (bp.roomHint['level:cell'], level counted from the ground floor); unhinted rooms stay empty,
  // stairwells stay clear, small hinted offices become toilets
  if (bp.roomHint) { for (const r of info) { if (r.stair) { types[r.ri] = null; continue; } let h = null; for (const c of rm.rooms[r.ri].cells) { h = bp.roomHint[(k - G0) + ':' + c]; if (h) break; }
    if (h === 'office' && r.n <= 3) h = 'bath'; types[r.ri] = h === 'office' && r.corridor ? 'corridor' : h || null; } return types; }
  const homes = struct === 'HOUSE' || struct === 'PLOT' || struct === 'SMALL' || kind === 'HOUSE' || (kind === 'APT' && struct === 'BLOCK') || kind === 'HOTEL';
  if (struct === 'INDUSTRIAL' || kind === 'INDUSTRIAL' || kind === 'SHED' || kind === 'TRANSPORT') { for (const r of info) types[r.ri] = r.stair || r.n < 4 ? null : r.n > 40 ? 'store' : R.chance(0.5) ? 'workshop' : 'store'; return types; }
  // a school with the shop flag (on a busy street in the map) gets one small unit at most, a buffet or a kiosk: the smallest
  // ground-floor room of 4-12 cells (9-27 m2), one with an outside door first; everything else stays school (owner 2026-12-02)
  if (k === G0 && use.shop && kind === 'SCHOOL') {
    const u = info.filter((r) => !r.stair && !types[r.ri] && r.n >= 4 && r.n <= 12).sort((a, b) => !!(b.extDoor || b.shopEdge) - !!(a.extDoor || a.shopEdge) || a.n - b.n || a.ri - b.ri)[0];
    if (u) types[u.ri] = R.chance(0.5) && PROG.retail_unit_cafe ? 'retail_unit_cafe' : PROG.retail_unit_groc ? 'retail_unit_groc' : 'shop';
  } else if (k === G0 && (use.shop || ['GROCERY', 'FOOD', 'RETAIL', 'HARDWARE', 'MALL', 'GUNSHOP'].includes(kind))) {
    // a mapped tenant's unit (bp.tenants: Uzum pickup points...) is a shop even when small (2-3 cells)
    const tenantRoom = (r) => bp.tenants && rm.rooms[r.ri].cells.every((c) => bp.tenants.some((t) => t.cells.has(c)));
    for (const r of info) if (!r.stair && (!types[r.ri] || (types[r.ri] === 'corridor' && r.shopEdge)) && (r.shopEdge || !homes) && (r.n >= 4 || (r.n >= 2 && tenantRoom(r)))) types[r.ri] = 'shop';   // a long unit with a shopfront is a shop, not a corridor
    if (FURNISH_HOOKS.shopRoom) { let si = 0; for (const r of info) if (types[r.ri] === 'shop') types[r.ri] = FURNISH_HOOKS.shopRoom(bp, k, rm.rooms[r.ri], r.ri, use, si++) || 'shop'; }   // shop units get a trade (fam_retail.js)
    if (!homes) { for (const r of info) if (!types[r.ri] && !r.stair && r.n >= 2) types[r.ri] = r.n <= 3 ? 'bath' : 'office'; return types; }
  }
  // public buildings: one toilet room per level, other small rooms are stores / offices
  let wc = 0; const smallRoom = () => (wc++ === 0 ? 'bath' : R.chance(0.6) ? 'storage' : 'office');
  if (kind === 'SCHOOL' || kind === 'CULTURE') { for (const r of info) if (!types[r.ri] && !r.stair) types[r.ri] = r.n >= 12 && r.core ? 'class' : r.n <= 3 ? smallRoom() : r.core ? 'office' : 'corridor'; return types; }
  if (kind === 'MED') { for (const r of info) if (!types[r.ri] && !r.stair) types[r.ri] = r.n >= 8 && r.core ? 'ward' : r.n <= 3 ? smallRoom() : r.core ? 'office' : 'corridor'; return types; }
  if (!homes) { for (const r of info) if (!types[r.ri] && !r.stair) types[r.ri] = r.n <= 3 ? smallRoom() : 'office'; return types; }
  // homes: stairwell and entrance halls empty-ish; then living (largest), kitchen, bedrooms, bathroom (smallest)
  const plot = struct === 'PLOT' || kind === 'HOUSE';
  const rest = info.filter((r) => !types[r.ri] && !r.stair && r.n >= 2).sort((a, b) => b.n - a.n);
  for (const r of rest) if (r.extDoor && r.n <= 6 && !plot) types[r.ri] = 'hall';
  const free = rest.filter((r) => !types[r.ri]);
  if (free.length) types[free[0].ri] = plot ? 'mehmon' : 'living';
  const small = free.slice(1).filter((r) => r.n <= 3); if (small.length) types[small[small.length - 1].ri] = 'bath';
  // a block level holds several flats: about one kitchen per three rooms (rooms with a window), the rest bedrooms / living rooms
  let since = 2;
  for (const r of free.slice(1)) { if (types[r.ri]) continue; since++;
    if (r.win && r.n <= 16 && since >= 3) { types[r.ri] = 'kitchen'; since = 0; } else types[r.ri] = r.n <= 3 ? 'bath' : plot ? (R.chance(0.15) ? 'mehmon' : 'bedroom') : R.chance(0.3) ? 'living' : 'bedroom'; }
  return types;
}
