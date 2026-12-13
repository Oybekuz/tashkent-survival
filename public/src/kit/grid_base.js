// Base styles and the generic generator: any footprint mask + storeys + use -> a plausible building of grid pieces.
// Typology files (fam_*.js) register better generators for their building types; this one catches everything else.
import { hex, RNG } from './geo.js';
import { CELL, STOREY, WT, defStyle, defGenerator, defPiece, newBlueprint, perimeter, STYLES, stairCells, wallSlab } from './grid.js';
import { signUV } from '../w/kitcanvas.js';

const T = (h, k = 1.5) => hex(h).map((v) => v * k);          // wall tints are multiplied on a light texture
defStyle('brick_yellow', { ext: 'brick_yellow', extTint: [1, 1, 1], trim: 'concrete', plinthTint: hex(0x6b3a30) });
defStyle('brick_red', { ext: 'brick_red', extTint: [1, 1, 1], trim: 'concrete', plinthTint: hex(0x3d3a38) });
defStyle('plaster_cream', { ext: 'plaster', extTint: T(0xdbc7a6), plinthTint: hex(0x6b3a30) });
defStyle('plaster_ochre', { ext: 'plaster', extTint: T(0xb1a26a), plinthTint: hex(0x5a3a2a) });
defStyle('plaster_white', { ext: 'plaster_white', extTint: [1, 1, 1], plinthTint: hex(0x5a5c5e) });
defStyle('plaster_pink', { ext: 'plaster', extTint: T(0xd9b0a0), plinthTint: hex(0x6b3a30) });
defStyle('plaster_blue', { ext: 'plaster', extTint: T(0xbfd3de), plinthTint: hex(0x3d4a5a) });
defStyle('panel_white', { ext: 'concrete_panel', extTint: [1.05, 1.05, 1.03], plinthTint: hex(0x3d5a4c), trim: 'concrete' });
defStyle('panel_grey', { ext: 'concrete_precast', extTint: [1, 1, 1], plinthTint: hex(0x55585a) });
defStyle('mud_lime', { ext: 'plaster_worn', extTint: T(0xeae4d6, 1.2), plinth: 'clay', plinthTint: [0.8, 0.72, 0.6], plinthH: 0.4, frames: [hex(0x6b4a2a), hex(0x4f7797), hex(0x8aa3a8)], floor: 'clay' });
defStyle('mud_clay', { ext: 'clay', extTint: [1, 1, 1], plinth: 'clay', plinthTint: [0.75, 0.68, 0.56], plinthH: 0.3, frames: [hex(0x6b4a2a), hex(0x4f7797)], floor: 'clay' });
defStyle('block_grey', { ext: 'concrete', extTint: [0.92, 0.92, 0.9], plinthTint: hex(0x55585a), grilles: 0.9 });
defStyle('render_grey', { ext: 'plaster_damaged', extTint: [0.9, 0.9, 0.88], plinthTint: hex(0x4a4c4e) });
defStyle('office_glass', { ext: 'concrete_panel', extTint: [0.85, 0.88, 0.92], plinthTint: hex(0x2f3134), window: { w: 1.3, h: 2.1, sill: 0.5 }, glassLit: 0.12 });
defStyle('shed_metal', { ext: 'metal_sheet', extTint: [0.85, 0.9, 0.95], plinth: 'concrete', plinthTint: [0.8, 0.8, 0.8], plinthH: 0.4, floor: 'concrete', window: { w: 1.2, h: 0.9, sill: 2.0 } });
defStyle('shed_panel', { ext: 'concrete_precast', extTint: [0.95, 0.95, 0.93], plinth: 'concrete', plinthTint: [0.7, 0.7, 0.7], floor: 'concrete', window: { w: 1.3, h: 1.2, sill: 2.4 } });

const PALETTE = {
  HOUSE: ['plaster_cream', 'plaster_ochre', 'plaster_white', 'plaster_pink', 'plaster_blue', 'mud_lime', 'render_grey', 'brick_yellow'],
  BLOCK: ['brick_yellow', 'plaster_cream', 'panel_white', 'panel_grey', 'plaster_ochre'],
  PUBLIC: ['plaster_cream', 'plaster_white', 'panel_white', 'office_glass', 'brick_yellow', 'plaster_ochre'],
  INDUSTRIAL: ['shed_panel', 'shed_metal', 'brick_yellow', 'block_grey'],
  SMALL: ['block_grey', 'brick_yellow', 'shed_metal', 'plaster_cream'],
  CANOPY: ['shed_metal'], CONSTRUCTION: ['block_grey'],
};
const ROOF = [[0x8c4a44, 1.6], [0x3f8a5a, 1.6], [0x8b9096, 1.4], [0x6b6f74, 1.4], [0x7a5a48, 1.6]].map(([h, k]) => T(h, k));
const SIGN_FOR = { GROCERY: [2, 0, 4, 5, 26, 27, 31], RETAIL: [14, 15, 22, 13, 20, 21], FOOD: [6, 7, 30, 44, 45, 46, 47], MED: [1, 9], POLICE: [10], OFFICE: [12, 11], SCHOOL: [8, 32], HARDWARE: [16, 17, 23, 28], FUEL: [18, 19], HOTEL: [25] };

// Rooms: cross walls every `span` cells along x and, if deep enough, a spine wall along x; doors put in every wall that splits a room.
export function partition(level, nx, nz, mask, R, o = {}) {
  const span = o.span || 4, inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx];
  const xs = []; for (let i = span; i < nx - 1; i += span + (R.chance(0.3) ? 1 : 0)) xs.push(i);
  for (const i of xs) {
    const run = []; for (let j = 0; j < nz; j++) if (inside(i - 1, j) && inside(i, j)) run.push(j);
    if (run.length < 2) continue; const door = run[Math.floor(run.length / 2)];
    for (const j of run) level.walls.push([i, j, 1, 0, j === door ? 'door' : 'wall', null]);
  }
  if (nz >= 7) {
    const jm = Math.floor(nz / 2); const bounds = [0, ...xs, nx];
    for (let b = 0; b < bounds.length - 1; b++) {
      const cells = []; for (let i = bounds[b]; i < bounds[b + 1]; i++) if (inside(i, jm - 1) && inside(i, jm)) cells.push(i);
      if (cells.length < 2) continue; const door = cells[Math.floor(cells.length / 2)];
      for (const i of cells) level.walls.push([i, jm, 0, 0, i === door ? 'door' : 'wall', null]);
    }
  }
}
// Switchback stair cores: flights alternate between two neighbouring columns (i and i+1), turning on landings at both ends, so every
// storey can be climbed and each flight arrives on solid floor. One core per `every` cells of building length. The core needs a block
// of 2 x (longest flight + 2) cells inside the footprint; partition walls are cleared from that block on every level.
export function addStairs(bp, mask, every = 14) {
  const { nx, nz } = bp; if (bp.levels.length < 2 || nz < 6 || nx < 3) return [];
  const inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx];
  const Lmax = Math.max(...bp.levels.slice(0, -1).map((L) => stairCells(L.h)));
  const want = Math.max(1, Math.floor(nx / every)); const cores = [];
  for (let n = 0; n < nx && cores.length < want; n++) {
    const i = (Math.floor(nx / 2) - 1 + n * every + (n % 2 ? 7 : 0)) % (nx - 1); if (cores.some((c) => Math.abs(c[0] - i) < 3)) continue;
    let j0 = -1;
    for (let j = 1; j + Lmax < nz && j0 < 0; j++) {            // block rows j-1 .. j+Lmax (landings at both ends)
      let ok = true; for (let jj = j - 1; jj <= j + Lmax && ok; jj++) ok = inside(i, jj) && inside(i + 1, jj);
      if (ok) j0 = j;
    }
    if (j0 >= 0) cores.push([i, j0]);
  }
  for (const [i, j0] of cores) {
    // clear partitions inside the core block on every level
    for (const L of bp.levels) L.walls = L.walls.filter(([wi, wj, ax, face]) => face !== 0 || !(ax === 1 ? wi >= i && wi <= i + 2 && wj >= j0 - 1 && wj <= j0 + Lmax : wi >= i && wi <= i + 1 && wj >= j0 - 1 && wj <= j0 + Lmax + 1));
    let col = i, dir = 1, jb = j0;
    for (let k = 0; k < bp.levels.length - 1; k++) {
      const len = stairCells(bp.levels[k].h);
      bp.levels[k].stairs.push([col, jb, dir, len]);
      const lo = dir === 1 ? jb : jb - len + 1;
      for (let d = 0; d < len; d++) bp.levels[k + 1].floor[col + (lo + d) * nx] = 0;          // opening above the flight
      // the next flight starts beside this one's top end and runs back the other way
      const top = dir === 1 ? jb + len - 1 : jb - len + 1;
      col = col === i ? i + 1 : i; dir = dir === 1 ? 3 : 1; jb = top;
    }
  }
  return cores;
}
// The generic generator.
defGenerator('generic', {
  use: { weight: 0.001 },
  gen(s) {
    const R = RNG(s.seed >>> 0); const pal = PALETTE[s.struct] || PALETTE.PUBLIC; const style = R.pick(pal);
    const small = s.struct === 'SMALL' || s.struct === 'CANOPY'; const levels = Math.max(1, Math.min(s.levels || 1, 40));
    const shop = s.shop || ['GROCERY', 'RETAIL', 'FOOD', 'HARDWARE', 'MALL', 'GUNSHOP', 'FUEL'].includes(s.kind);
    const bp = newBlueprint(s.nx, s.nz, style, levels); bp.seed = s.seed; bp.roofMask = s.mask;
    if (shop && levels > 1) bp.levels[0].h = 4.5; if (s.struct === 'INDUSTRIAL') for (const L of bp.levels) L.h = 4.5;
    if (s.struct === 'CANOPY') { bp.levels[0].h = 4.5; bp.levels[0].floor = null; bp.roof = { type: 'mono', pitch: 0.08, mat: 'metal_corrugated', tint: [0.8, 0.82, 0.85], overhang: 0.3 }; bp.base = 0; bp.draw = canopyPosts(s); return bp; }
    for (const L of bp.levels) L.floor.set(s.mask);
    const sign = SIGN_FOR[s.kind];
    for (let k = 0; k < levels; k++) {
      const L = bp.levels[k]; const ground = k === 0; let frontDoor = false, backDoor = false;
      const runLen = {};
      perimeter(L, s.nx, s.nz, s.mask, (i, j, axis, face, side) => {
        const along = axis === 0 ? i : j; const r = R();
        if (ground && side === 'front' && shop && !small) return 'shop';
        if (ground && !frontDoor && side === 'front' && along >= Math.floor((axis === 0 ? s.nx : s.nz) / 2)) { frontDoor = true; return s.struct === 'PUBLIC' ? 'door_glass' : 'door'; }
        if (ground && !backDoor && side === 'back' && along >= Math.floor(s.nx / 3)) { backDoor = true; return 'door'; }
        if (s.struct === 'INDUSTRIAL') return r < 0.35 ? 'win_small' : 'wall';
        if (small) return r < 0.3 ? 'win_small' : 'wall';
        if (s.struct === 'PUBLIC' && style === 'office_glass') return 'win_band';
        return (along % 2 === 0 || r < 0.25) ? 'win' : (r < 0.55 ? 'win' : 'wall');
      });
      if (!frontDoor && ground) { const w = L.walls.find((w) => w[4] !== 'shop'); if (w) w[4] = 'door'; }
      if (ground && shop && sign) for (const w of L.walls) if (w[4] === 'shop' && w[0] % 3 === 1) { const [u0, v0, u1, v1] = signUV(R.pick(sign)); L.att.push([w[0], w[1], w[2], w[3], 'fascia', { sign: 1, uv: [u0, v0, u1, v1], a: -1.2, b: CELL + 1.2, tint: hex(R.pick([0x2b2d30, 0x1f4f8f, 0x7a1f1f, 0x1c7a3f])) }]); }
      if (!small && s.struct !== 'INDUSTRIAL' && s.nx * s.nz > 12) partition(L, s.nx, s.nz, s.mask, R, { span: s.struct === 'PUBLIC' ? 5 : 4 });
      if (s.struct === 'CONSTRUCTION') { for (const w of L.walls) if (/^win/.test(w[4])) w[4] = 'win_hole'; else if (/^door/.test(w[4])) w[4] = 'opening'; continue; }   // unfinished: bare holes, no doors, nothing fitted
      if (!ground && s.struct !== 'INDUSTRIAL') for (const w of L.walls) if (w[3] !== 0 && w[4] === 'win' && R.chance(0.25)) L.att.push([w[0], w[1], w[2], w[3], 'ac']);
    }
    addStairs(bp, s.mask);
    const area = s.mask.reduce((a, v) => a + v, 0) * CELL * CELL;
    if (levels >= 3 || area > 600 || s.struct === 'INDUSTRIAL' || s.struct === 'CONSTRUCTION') bp.roof = { type: 'flat', parapet: true };
    else bp.roof = { type: R.chance(0.6) ? 'hip' : 'gable', pitch: R.range(0.3, 0.5), tint: R.pick(ROOF), mat: R.chance(0.5) ? 'roof_metal' : 'metal_corrugated' };
    if (s.struct === 'CONSTRUCTION') { bp.roof = { type: 'none' }; }
    return bp;
  },
});
function canopyPosts(s) {
  return (g, lod) => { for (let i = 0; i <= s.nx; i += 4) for (let j = 0; j <= s.nz; j += Math.max(1, s.nz)) g.cyl('metal_paint', Math.min(i, s.nx) * CELL, Math.min(j, s.nz) * CELL, 0, 4.5, 0.06, 0.06, { seg: lod ? 4 : 6, color: [0.4, 0.42, 0.45] }); };
}

// ---------------------------------------------------------------------------------------------------------- basements
// Underground walls: the inside face is the basement wall, the outside face shows only where it rises above ground (the plinth band).
defPiece('basement_wall', { player: true }, (g, lod, c) => {
  const S = c.style, h = c.h;
  g.box(S.int || 'plaster', 0, 0, -WT / 2, CELL, h, -WT / 2 + 0.01, { only: 'z', color: (S.intTint || [0.9, 0.9, 0.88]).map((v) => v * 0.85) });
  g.box(S.plinth || 'concrete', 0, h - 0.6, WT / 2 - 0.01, CELL, h, WT / 2, { only: 'Z', color: S.plinthTint || [0.5, 0.5, 0.5] });
});
// addBasement(bp, R, kind): adds bp.basement = a level under the ground floor, reached by a stair that continues the building's stair
// core downwards (or, in houses without a core, a cellar flight inside a room). Returns false when no stair fits.
//   'podval' (apartment blocks, public buildings): the whole footprint, 2.4 m, partitioned into store rooms, with pipes
//   'cellar' (houses): a small room of about 3 x 4 cells under the house
export function addBasement(bp, R, kind = 'podval') {
  const { nx, nz } = bp, L0 = bp.levels[0]; if (!L0 || !L0.floor) return false;
  const hb = kind === 'cellar' ? 2.3 : 2.5, len = stairCells(hb);
  const inF = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && L0.floor[i + j * nx];
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const stairCellsOf = (S, h) => { const set = new Set(); for (const [si, sj, d, n] of S || []) { const [dx, dz] = DIRS[d]; for (let t = 0; t < (n || stairCells(h)); t++) set.add((si + dx * t) + ',' + (sj + dz * t)); } return set; };
  const busy = stairCellsOf(L0.stairs, L0.h);
  const hasExtDoor = (i, j) => L0.walls.some(([wi, wj, ax, face, piece]) => face !== 0 && /door|entr|gate|shop/.test(piece) && ((ax === 0 && wi === i && (wj === j || wj === j + 1)) || (ax === 1 && wj === j && (wi === i || wi === i + 1))));
  // candidate flights: next to the ground flight of the core (switchback continues down), else any straight run in the ground floor
  const cands = [];
  for (const [si, sj, d] of L0.stairs || []) { const [dx, dz] = DIRS[d]; for (const [ox, oz] of [[dz, -dx], [-dz, dx]]) cands.push({ top: [si + ox, sj + oz], d: (d + 2) % 4, land: [si + ox - dx, sj + oz - dz] }); }
  if (!cands.length) for (let k = 0; k < 60; k++) { const i = R.int(1, nx - 2), j = R.int(1, nz - 2), d = R.int(0, 3), [dx, dz] = DIRS[d]; cands.push({ top: [i, j], d: (d + 2) % 4, land: [i - dx, j - dz] }); }
  let pick = null;
  for (const c of cands) {
    const [bx, bz] = DIRS[c.d]; const cells = []; for (let t = 0; t < len; t++) cells.push([c.top[0] - bx * t, c.top[1] - bz * t]);   // flight runs from bottom (last) up to top
    if (!inF(...c.land) || busy.has(c.land.join(','))) continue;
    if (cells.some(([i, j]) => !inF(i, j) || busy.has(i + ',' + j) || hasExtDoor(i, j))) continue;
    const bot = cells[len - 1]; if (!inF(bot[0] - bx, bot[1] - bz)) continue;       // a landing at the foot too, under the house (not the end wall)
    pick = { ...c, cells }; break;
  }
  if (!pick) return false;
  // basement mask
  let mask;
  if (kind === 'cellar') { mask = new Uint8Array(nx * nz); const xs = pick.cells.map((c) => c[0]), zs = pick.cells.map((c) => c[1]);
    const i0 = Math.min(...xs) - 1, i1 = Math.max(...xs) + 1, j0 = Math.min(...zs) - 1, j1 = Math.max(...zs) + 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inF(i, j)) mask[i + j * nx] = 1; }
  else mask = Uint8Array.from(L0.floor);
  const B = { h: hb, floor: Uint8Array.from(mask), walls: [], att: [], stairs: [], basement: kind };
  perimeter(B, nx, nz, mask, () => 'basement_wall');
  if (kind === 'podval') partition(B, nx, nz, mask, R, { span: 5 });
  // keep partitions off the flight and its landing
  const keep = new Set([...pick.cells.map((c) => c.join(',')), [pick.cells[pick.cells.length - 1][0] - DIRS[pick.d][0], pick.cells[pick.cells.length - 1][1] - DIRS[pick.d][1]].join(',')]);
  const touches = ([wi, wj, ax]) => { const a = ax === 0 ? [[wi, wj - 1], [wi, wj]] : [[wi - 1, wj], [wi, wj]]; return a.some((c) => keep.has(c.join(','))); };
  B.walls = B.walls.filter((w) => w[3] !== 0 || !touches(w));
  // every basement cell reachable from the foot of the flight: a sealed room gets a door into a reached neighbour (partition
  // puts one door per wall run; split runs and the flight's keep-out can leave a room with none)
  { const bot0 = pick.cells[pick.cells.length - 1], start = (bot0[0] - DIRS[pick.d][0]) + (bot0[1] - DIRS[pick.d][1]) * nx;
    const wallAt = new Map(); for (const w of B.walls) if (w[3] === 0) wallAt.set(w[2] + ':' + w[0] + ':' + w[1], w);
    const edge = (a, b) => { const ai = a % nx, aj = (a - ai) / nx, bi = b % nx, bj = (b - bi) / nx;
      return ai === bi ? '0:' + ai + ':' + Math.max(aj, bj) : '1:' + Math.max(ai, bi) + ':' + aj; };
    const open = (w) => !w || /door|opening/.test(w[4]);
    const nbs = (c) => { const i = c % nx, j = (c - i) / nx, o = []; for (const [dx, dz] of DIRS) { const a = i + dx, b = j + dz; if (a >= 0 && b >= 0 && a < nx && b < nz && mask[a + b * nx]) o.push(a + b * nx); } return o; };
    for (let guard = 0; guard < 64 && mask[start]; guard++) {
      const seen = new Uint8Array(nx * nz), q = [start]; seen[start] = 1;
      while (q.length) { const c = q.pop(); for (const d of nbs(c)) if (!seen[d] && open(wallAt.get(edge(c, d)))) { seen[d] = 1; q.push(d); } }
      let fix = null; for (let c = 0; c < nx * nz && !fix; c++) if (seen[c]) for (const d of nbs(c)) if (!seen[d]) { const w = wallAt.get(edge(c, d)); if (w && w[4] === 'wall') { fix = w; break; } }
      if (!fix) break; fix[4] = 'door';
    } }
  // the flight (from its bottom cell, running toward the top) and the opening in the ground floor above it
  const bottom = pick.cells[pick.cells.length - 1]; B.stairs.push([bottom[0], bottom[1], pick.d, len]);
  for (const [i, j] of pick.cells) L0.floor[i + j * nx] = 0;
  L0.walls = L0.walls.filter((w) => w[3] !== 0 || !(w[2] === 0 ? pick.cells.some(([i, j]) => w[0] === i && (w[1] === j || w[1] === j + 1)) : pick.cells.some(([i, j]) => w[1] === j && (w[0] === i || w[0] === i + 1))));
  // the terrain is cut over the flight, one cell either side and the landing at its foot (as far as the basement and the
  // ground floor reach): from the upper steps the eye is at floor level and looks under the ground floor, where the
  // ground surface would otherwise run through the room at street level
  const [bx, bz] = DIRS[pick.d], sx = Math.abs(bz), sz = Math.abs(bx), bot = pick.cells[pick.cells.length - 1];
  const under = (i, j) => inF(i, j) && mask[i + j * nx];
  const cut = [...pick.cells, [bot[0] - bx, bot[1] - bz]];
  const run = cut.slice();
  for (const side of [1, -1]) { const row = run.map(([i, j]) => [i + sx * side, j + sz * side]); if (row.every(([i, j]) => under(i, j))) cut.push(...row); }
  bp.basement = B; bp.basementHole = under(bot[0] - bx, bot[1] - bz) ? cut : pick.cells;
  return true;
}
// Which buildings get a basement (deterministic per building): apartment blocks of 3+ storeys mostly have a podval,
// public buildings often, mahalla houses often have a cellar under one room.
export function maybeBasement(bp, use = {}) {
  if (bp.basement || bp.basementTried) return !!bp.basement; bp.basementTried = true;
  const R = RNG(((bp.seed >>> 0) ^ 0x5ba5e) >>> 0), s = use.struct, k = use.kind, n = bp.levels.length;
  let kind = null;
  if (s === 'PLOT' || k === 'HOUSE') kind = R.chance(0.45) ? 'cellar' : null;
  else if (s === 'BLOCK' && n >= 3) kind = R.chance(0.85) ? 'podval' : null;
  else if (s === 'PUBLIC' && n >= 2) kind = R.chance(0.4) ? 'podval' : null;
  return kind ? addBasement(bp, R, kind) : false;
}
