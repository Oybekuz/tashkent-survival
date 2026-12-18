// Build mode (Project Zomboid style) on the construction grid of public/src/kit/grid.js: 1.5 m cells, 3.0 m storeys, walls on cell
// edges, floors on cells, stairs three cells long. Everything is decided by the server (server/game/build.go, gamebuild.go):
// this file draws the pieces players built, gives them collision and surfaces (the same layout the server derives), shows the
// snap preview, the build menu and the actions (build, dismantle, open a built door, knock a city wall down with a sledgehammer).
//
// A piece snaps to the grid of the building under the crosshair (that building's own rotated grid) or, in the open, to the world
// grid. Walls, windows and doors are the kit's own pieces ('wall', 'win', 'door') in a plank style, so the city and the player
// build with the same pieces; frames, barricades, floors and stairs are drawn here with the kit's geometry builder.
import * as THREE from 'three';
import { G as Geo, M, RNG, hex } from './kit/geo.js';
import { PIECES, STYLES, defStyle, WT } from './kit/grid.js';
import { SEG } from './collide.js';
import { ITEMS } from './items.js';
import { TILE } from './util.js';
import { DOOR_HP } from './gamedata.js';

const CELL = 1.5, STOREY = 3.0;
const STAIR_DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
// what each piece costs and needs: the same table as PieceDefs in server/game/build.go
export const PIECE_DEFS = {
  frame: { n: 'Wall frame', planks: 2, nails: 4, tools: ['hammer'], skill: 0, time: 5, hp: 60, wall: true, d: 'Studs on a cell edge. Walls, windows and doors are built on a frame.' },
  wall: { n: 'Wooden wall', planks: 3, nails: 6, tools: ['hammer'], skill: 1, time: 6, hp: 200, wall: true, onFrame: true, d: 'Planks nailed over a frame.' },
  window: { n: 'Window', planks: 2, nails: 4, tools: ['hammer', 'saw'], skill: 2, time: 7, hp: 90, wall: true, onFrame: true, d: 'A wall with a glazed window, on a frame.' },
  door: { n: 'Doorway with a door', planks: 4, nails: 6, tools: ['hammer', 'saw'], skill: 2, time: 9, hp: 140, wall: true, onFrame: true, d: 'A plank door that opens and closes, on a frame.' },
  barrier: { n: 'Plank barricade', planks: 3, nails: 4, tools: ['hammer'], skill: 0, time: 5, hp: 120, wall: true, d: 'A waist-high barricade on a cell edge. Blocks the way.' },
  floor: { n: 'Floor', planks: 2, nails: 4, tools: ['hammer'], skill: 1, time: 5, hp: 150, d: 'One cell of plank floor. Needs the ground, a wall below or a floor beside it.' },
  roof: { n: 'Plank roof', planks: 3, nails: 4, tools: ['hammer'], skill: 1, time: 6, hp: 120, d: 'A flat roof of planks over one cell, on wall tops or next to another roof. Keeps the rain off; walk and build on it like a floor.' },
  roof2: { n: 'Plank roof 2 × 2', planks: 10, nails: 14, tools: ['hammer', 'saw'], skill: 2, time: 16, hp: 360, size: 2, d: 'Four cells of flat plank roof in one piece. Also the floor of the next level.' },
  roof3: { n: 'Plank roof 3 × 3', planks: 21, nails: 30, tools: ['hammer', 'saw'], skill: 3, time: 30, hp: 700, size: 3, d: 'Nine cells of flat plank roof in one piece, on the walls of a room. Also the floor of the next level.' },
  stairs: { n: 'Wooden stairs', planks: 8, nails: 12, tools: ['hammer', 'saw'], skill: 3, time: 14, hp: 200, d: 'A flight up one storey, three cells long.' },
  slope: { n: 'Sloped roof', planks: 3, nails: 5, tools: ['hammer', 'saw'], skill: 2, time: 7, hp: 130, d: 'One cell of pitched plank roof, rising 0.75 m across the cell (R turns it). On wall tops; the next row goes on its high edge, two rows meet in a ridge. Keeps the rain off; you can walk on it.' },
  gable: { n: 'Gable end', planks: 2, nails: 4, tools: ['hammer', 'saw'], skill: 2, time: 6, hp: 140, wall: true, d: 'Planks on a wall top closing the end of a sloped roof (R turns it); its top follows the slope over it.' },
  hip: { n: 'Hip corner', planks: 3, nails: 5, tools: ['hammer', 'saw'], skill: 2, time: 7, hp: 130, d: 'The outer corner of a roof sloping on all four sides: low along two edges, rising to the inner corner (R turns it).' },
  valley: { n: 'Valley corner', planks: 3, nails: 5, tools: ['hammer', 'saw'], skill: 2, time: 7, hp: 130, d: 'The inner corner of an L-shaped hip roof: low at one corner, the valley running up from it (R turns it).' },
  ridge: { n: 'Ridge cell', planks: 3, nails: 5, tools: ['hammer', 'saw'], skill: 2, time: 7, hp: 130, d: 'A cell sloping up from both sides to a ridge along its middle: the top row of a roof an odd number of cells wide (R turns it).' },
  hipend: { n: 'Hip end', planks: 3, nails: 5, tools: ['hammer', 'saw'], skill: 2, time: 7, hp: 130, d: 'The end of a ridge: slopes up from its end and both sides (R turns it).' },
};
const ORDER = ['frame', 'wall', 'window', 'door', 'barrier', 'floor', 'roof', 'roof2', 'roof3', 'slope', 'hip', 'valley', 'ridge', 'hipend', 'gable', 'stairs'];
export const SLOPE_RISE = 0.75;                                  // server/game/slope.go SlopeRise
// pitched roof cells (slope.go roofPlanes): the planes each rises along (0 = the piece's u, 1 its v, 2 / 3 the opposite ways), and
// whether the roof is the lowest of them (hips, ridges) or the highest (a valley)
const ROOF_PLANES = { slope: [[0], false], hip: [[0, 1], false], valley: [[0, 1], true], ridge: [[1, 3], false], hipend: [[0, 1, 3], false] };
const isRoofCell = (k) => !!ROOF_PLANES[k];
const planeDir = (p, d) => [[p.ux, p.uz], [-p.uz, p.ux], [-p.ux, -p.uz], [p.uz, -p.ux]][d & 3];
const isOpening = (k) => k === 'door' || k === 'window';
const sizeOf = (k) => (PIECE_DEFS[k] && PIECE_DEFS[k].size) || 1;
const isDeck = (k) => k === 'floor' || k === 'roof' || k === 'roof2' || k === 'roof3';
const isRoof = (k) => k === 'roof' || k === 'roof2' || k === 'roof3';
export const buildTime = (k, carp) => PIECE_DEFS[k].time * (1 - carp * 0.05);
export const dismantleTime = (carp) => 4 * (1 - carp * 0.05);
export const repairTime = (carp) => 4 * (1 - carp * 0.05);
// taking the city apart: the same table as DemoDefs in server/game/demolish.go
const DEMO = {
  wall: { n: 'Knocking down the wall', tools: ['sledgehammer'], time: 10 }, floor: { n: 'Breaking up the floor', tools: ['sledgehammer'], time: 8 },
  stair: { n: 'Knocking down the stairs', tools: ['sledgehammer'], time: 14 }, roof: { n: 'Tearing down the roof', tools: ['sledgehammer', 'crowbar'], time: 25 },
  furn: { n: 'Dismantling', tools: ['hammer', 'crowbar', 'sledgehammer'], time: 6 },
};
export const demoTime = (kind, str) => (kind === 'furn' ? DEMO.furn.time : DEMO[kind].time * (1 - str * 0.05));
export const knockTime = (str) => demoTime('wall', str);
// what a removable id names (demolish.go DemoKind)
export function demoKind(id) {
  const i = id.indexOf(':'); if (i < 0 || id.startsWith('pb')) return '';
  const r = id.slice(i + 1);
  if (r.includes('@')) return 'furn'; if (r === 'roof') return 'roof';
  if (/^w-?\d/.test(r)) return 'wall'; if (/^f\d/.test(r)) return 'floor'; if (/^s\d/.test(r)) return 'stair'; return '';
}
const condition = (f) => (f >= 0.95 ? 'sound' : f >= 0.6 ? 'scuffed' : f >= 0.3 ? 'damaged' : 'falling apart');
const furnName = (id) => { const n = id.slice(id.indexOf(':') + 1, id.indexOf('@')).replace(/_/g, ' '); return n.charAt(0).toUpperCase() + n.slice(1); };
// cut one 1.5 m cell out of the floor surface under its centre (demolish.go cutFloor)
function cutFloor(W, gt, x, z, y) {
  const s = gt.surfs.find((q) => !q.gx && !q.gz && Math.abs(q.y - y) < 0.06 && Math.abs((x - q.cx) * q.ux + (z - q.cz) * q.uz) < q.hx && Math.abs(-(x - q.cx) * q.uz + (z - q.cz) * q.ux) < q.hz);
  if (!s) return false;
  const ex = s.hx - 0.13, ez = s.hz - 0.13, a = (x - s.cx) * s.ux + (z - s.cz) * s.uz, b = -(x - s.cx) * s.uz + (z - s.cz) * s.ux, h = CELL / 2, parts = [];
  const add = (x0, x1, z0, z1) => { if (x1 - x0 > 0.05 && z1 - z0 > 0.05) parts.push([x0, x1, z0, z1]); };
  add(-ex, a - h, -ez, ez); add(a + h, ex, -ez, ez); add(Math.max(-ex, a - h), Math.min(ex, a + h), -ez, b - h); add(Math.max(-ex, a - h), Math.min(ex, a + h), b + h, ez);
  W.surf.remove(s); gt.surfs.splice(gt.surfs.indexOf(s), 1);
  for (let [x0, x1, z0, z1] of parts) {
    if (x0 <= -ex + 1e-6) x0 -= 0.13; if (x1 >= ex - 1e-6) x1 += 0.13; if (z0 <= -ez + 1e-6) z0 -= 0.13; if (z1 >= ez - 1e-6) z1 += 0.13;
    const ca = (x0 + x1) / 2, cb = (z0 + z1) / 2;
    W.addSurf(gt, { cx: s.cx + s.ux * ca - s.uz * cb, cz: s.cz + s.uz * ca + s.ux * cb, ux: s.ux, uz: s.uz, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, y: s.y, gx: 0, gz: 0 });
  }
  return true;
}
// "sK:i:j" of a stair flight's ramp surface in building b (demolish.go StairKey)
export function stairKey(b, s) {
  const gl = Math.hypot(s.gx, s.gz); if (gl < 0.3) return '';
  const dx = s.cx - b.cx, dz = s.cz - b.cz, u = (dx * b.ux + dz * b.uz) / CELL + b.nx / 2, v = (-dx * b.uz + dz * b.ux) / CELL + b.nz / 2;
  const along = Math.abs(s.ux * b.ux + s.uz * b.uz) > 0.5; let hu = s.hx / CELL, hv = s.hz / CELL; if (!along) [hu, hv] = [hv, hu];
  const i0 = Math.round(u - hu), i1 = Math.round(u + hu), j0 = Math.round(v - hv), j1 = Math.round(v + hv);
  const gu = s.gx * b.ux + s.gz * b.uz, gv = -s.gx * b.uz + s.gz * b.ux, run = Math.abs(s.gx * s.ux + s.gz * s.uz) < 0.5 * gl ? s.hz : s.hx;
  const base = s.y - gl * run, k = b.levels.findIndex((l) => Math.abs(l[0] - base) < 0.12); if (k < 0) return '';
  let si = i0, sj = j0; if (Math.abs(gu) > Math.abs(gv)) { if (gu < 0) si = i1 - 1; } else if (gv < 0) sj = j1 - 1;
  return `s${k}:${si}:${sj}`;
}

// the player's plank style for the kit pieces
if (!STYLES.player_planks) defStyle('player_planks', { ext: 'planks', extTint: hex(0xcdb79a), int: 'planks', intTint: hex(0xc4ae92), plinth: null, trim: 'planks', trimTint: hex(0x9a7a58), frames: [hex(0x6b4a2a)], window: { w: 0.9, h: 1.4, sill: 0.95 }, floor: 'planks', grilles: 0 });

const isWall = (k) => !!(PIECE_DEFS[k] && PIECE_DEFS[k].wall);
export const midOf = (p) => (isWall(p.k) ? [p.x + p.ux * CELL / 2, p.z + p.uz * CELL / 2] : [p.x, p.z]);

// the grid of a building (or the world grid): origin = corner of cell (0, 0), u axis; v = (-uz, ux)  (GridFrame in build.go)
function frameOf(b) {
  if (!b) return { g: '', ox: 0, oz: 0, ux: 1, uz: 0 };
  const hx = b.nx * 0.75, hz = b.nz * 0.75;
  return { g: (b.tile ? b.tile.key : '') + '/' + b.id, ox: b.cx - b.ux * hx + b.uz * hz, oz: b.cz - b.uz * hx - b.ux * hz, ux: b.ux, uz: b.uz };
}
// world geometry of a piece from its grid position (GridFrame.Place)
function placeOn(f, p) {
  const at = (u, v) => [f.ox + f.ux * u * CELL - f.uz * v * CELL, f.oz + f.uz * u * CELL + f.ux * v * CELL];
  if (isWall(p.k)) { [p.x, p.z] = at(p.i, p.j); [p.ux, p.uz] = (p.a & 1) === 0 ? [f.ux, f.uz] : [-f.uz, f.ux]; }
  else if (isDeck(p.k)) { const h = sizeOf(p.k) / 2; [p.x, p.z] = at(p.i + h, p.j + h); p.ux = f.ux; p.uz = f.uz; }
  else if (isRoofCell(p.k)) { const d = STAIR_DIR[p.a & 3]; [p.x, p.z] = at(p.i + 0.5, p.j + 0.5); p.ux = f.ux * d[0] - f.uz * d[1]; p.uz = f.uz * d[0] + f.ux * d[1]; }
  else { const d = STAIR_DIR[p.a & 3]; [p.x, p.z] = at(p.i + 0.5 + d[0], p.j + 0.5 + d[1]); p.ux = f.ux * d[0] - f.uz * d[1]; p.uz = f.uz * d[0] + f.ux * d[1]; }
  return p;
}
function slots(p) {
  const y = Math.round(p.y * 10);
  if (isWall(p.k)) return [`${p.g || ''}|${y}|e|${p.i}|${p.j}|${p.a & 1}`];
  if (p.k === 'stairs') { const d = STAIR_DIR[p.a & 3]; return [0, 1, 2].map((k) => `${p.g || ''}|${y}|c|${p.i + k * d[0]}|${p.j + k * d[1]}`); }
  const n = sizeOf(p.k), out = []; for (let dj = 0; dj < n; dj++) for (let di = 0; di < n; di++) out.push(`${p.g || ''}|${y}|c|${p.i + di}|${p.j + dj}`);
  return out;
}
// collision along a wall-type piece: [u0, u1, y0, y1, block, r, leaf]  (wallSegs in build.go)
function wallSegs(p) {
  switch (p.k) {
    case 'frame': return [[0, CELL, 0, STOREY, 1, 0.08]];
    case 'wall': return [[0, CELL, 0, STOREY, 7, 0.13]];
    case 'barrier': return [[0, CELL, 0, 1.2, 1, 0.12]];
    case 'window': return [[0, CELL, 0, 0.95, 7, 0.13], [0, 0.3, 0.95, STOREY, 7, 0.13], [1.2, CELL, 0.95, STOREY, 7, 0.13], [0.3, 1.2, 2.35, STOREY, 7, 0.13], [0.3, 1.2, 0.95, 2.35, (p.bars || 0) >= 2 ? 3 : 1, 0.1, true]];
    case 'door': return [[0, 0.25, 0, STOREY, 7, 0.13], [1.25, CELL, 0, STOREY, 7, 0.13], [0.25, 1.25, 2.1, STOREY, 7, 0.13], [0.25, 1.25, 0, 2.1, p.open && !p.bars ? 0 : 7, 0.07, true]];
    case 'gable': return [0, 1, 2].map((k) => { const u0 = k * CELL / 3, u1 = (k + 1) * CELL / 3; let t = (u0 + u1) / 2 / CELL; if (p.a & 2) t = 1 - t; return [u0, u1, 0, Math.max(0.2, (p.h || 0) * SLOPE_RISE + t * SLOPE_RISE), 7, 0.1]; });   // slope.go gableSegs
  }
  return [];
}
function pieceSurfs(p) {
  if (isDeck(p.k)) { const h = sizeOf(p.k) * CELL / 2 + 0.01; return [{ cx: p.x, cz: p.z, ux: p.ux, uz: p.uz, hx: h, hz: h, y: p.y, gx: 0, gz: 0 }]; }
  if (p.k === 'stairs') { const k = STOREY / (3 * CELL); return [{ cx: p.x, cz: p.z, ux: p.ux, uz: p.uz, hx: 1.5 * CELL, hz: 0.72, y: p.y + STOREY / 2, gx: p.ux * k, gz: p.uz * k }]; }
  if (isRoofCell(p.k)) {                                         // one surface per plane, cut to where it is the roof (slope.go slopeSurfs)
    const [dirs, max] = ROOF_PLANES[p.k], k = SLOPE_RISE / CELL;
    return dirs.map((d) => {
      const [dx, dz] = planeDir(p, d), cut = [];
      for (const e of dirs) if (e !== d) { const [ex, ez] = planeDir(p, e); if (max) cut.push(ex - dx, ez - dz, 0.002); else cut.push(dx - ex, dz - ez, 0.002); }
      return { cx: p.x, cz: p.z, ux: p.ux, uz: p.uz, hx: CELL / 2 + 0.01, hz: CELL / 2 + 0.01, y: p.y + SLOPE_RISE / 2, gx: dx * k, gz: dz * k, ...(cut.length ? { cut } : {}) };
    });
  }
  return [];
}
// height of a roof cell over (x, z): its lowest plane there, a valley's highest (slope.go slopeH)
function slopeH(p, x, z) {
  const [dirs, max] = ROOF_PLANES[p.k] || ROOF_PLANES.slope; let h = 0;
  dirs.forEach((d, i) => { const [dx, dz] = planeDir(p, d), w = (x - p.x) * dx + (z - p.z) * dz + CELL / 2; if (i === 0 || (max ? w > h : w < h)) h = w; });
  return p.y + h * SLOPE_RISE / CELL;
}
// which side of a wall-type piece's edge (x, z) is on: 1 its normal side (-uz, ux), -1 the other (builtopen.go SideOf)
export const sideOf = (p, x, z) => ((x - p.x) * -p.uz + (z - p.z) * p.ux >= 0 ? 1 : -1);
// ------------------------------------------------------------------------------------------------ metro rooms
// The metro's rooms (gamedata.js spaces, from fam_metro.js Phys.space): every tunnel segment, station (hall and vestibules) and
// transfer passage leg has its own grid, so pieces follow the tunnel; the rules are server/game/metrobuild.go's.
const isRoomGrid = (g) => !!g && g.startsWith('mt:');
const roomLocal = (sp, x, z) => { const dx = x - sp.x, dz = z - sp.z; return [dx * sp.ux + dz * sp.uz, -dx * sp.uz + dz * sp.ux]; };
function roomCeil(sp, a, l) {
  const C = sp.c, n = C.length; if (!n) return 1e9; let c = C[0];
  if (n > 1 && sp.l1 > sp.l0) { const f = Math.max(0, Math.min(n - 1, (l - sp.l0) / (sp.l1 - sp.l0) * (n - 1))); const i = Math.min(n - 2, Math.floor(f)), t = f - i; c = C[i] * (1 - t) + C[i + 1] * t; }
  return c + sp.gy * a;
}
function roomIn(sp, x, z, y) { const [a, l] = roomLocal(sp, x, z); if (a < sp.a0 - 0.05 || a >= sp.a1 - 0.05 || l < sp.l0 || l > sp.l1) return false; return y >= sp.y0 + sp.gy * a - 0.6 && y <= roomCeil(sp, a, l) + 0.3; }
const roomFrame = (sp) => ({ g: sp.id, ox: sp.x, oz: sp.z, ux: sp.ux, uz: sp.uz });
const structural = (s) => !s.owner && s.type === SEG.WALL;   // the city's or the metro's own (lining, platform edges, columns, trains)
const segDist = (x, z, s) => { const ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez; const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.x0) * ex + (z - s.z0) * ez) / l2)) : 0; return Math.hypot(x - s.x0 - ex * t, z - s.z0 - ez * t); };

// ------------------------------------------------------------------------------------------------ geometry (kit builder)
function drawPiece(k, seed = 1, v = {}) {
  const g = new Geo(), wood = hex(0xc9ad8a), dark = hex(0x8f6e4e);
  const c = { style: STYLES.player_planks, h: STOREY, R: RNG(seed), outside: true, ground: false, top: false, level: 0, bp: { seed }, opt: null, u0: 0, v0: 0, cells: 1 };
  const frame = () => {
    g.box('planks', 0, 0, -0.045, CELL, 0.09, 0.045, { color: dark }); g.box('planks', 0, STOREY - 0.09, -0.045, CELL, STOREY, 0.045, { color: dark });
    for (const x of [0, 0.705, 1.41]) g.box('planks', x, 0.09, -0.045, x + 0.09, STOREY - 0.09, 0.045, { color: wood });
    g.push(M.mul(M.translate(0.75, 1.5, 0), M.rotZ(Math.atan2(2.6, 1.3)))); g.box('planks', -1.45, -0.04, -0.03, 1.45, 0.04, 0.03, { color: dark }); g.pop();
  };
  const caps = () => {                                           // a lone piece shows its ends and top (city walls join neighbours)
    g.box('planks', 0, STOREY - 0.02, -WT / 2, CELL, STOREY, WT / 2, { only: 'Y', color: dark });
    g.box('planks', 0, 0, -WT / 2, 0.001, STOREY, WT / 2, { only: 'x', color: dark }); g.box('planks', CELL - 0.001, 0, -WT / 2, CELL, STOREY, WT / 2, { only: 'X', color: dark });
  };
  g.remap = { glass_lit: 'glass', glass_curtain: 'glass', glass_warm: 'glass', glow_warm: 'lamp_room', glow_warm_dim: 'lamp_room' };       // no curtains or lit panes (they belong to the power grid)
  if (k === 'wall' || k === 'window' || k === 'door') caps();
  switch (k) {
    case 'frame': frame(); break;
    case 'wall': PIECES.wall.build(g, 0, c); break;
    case 'window': {                                             // v.w: 0 closed, 1 open (sash swung in), 2 smashed, 3 glass cleared out
      const w = v.w || 0, r0 = g.remap;
      if (w >= 2) { g.pane = { cleared: w === 3, remap: r0 }; g.remap = { ...r0, glass: w === 3 ? null : 'glass_broken', glass_in: null, ...(w === 3 ? { glass_broken: null } : {}) }; }
      else if (w === 1) g.remap = { ...r0, glass: null, glass_in: null };
      PIECES.win.build(g, 0, c); g.pane = null; g.remap = r0;
      if (w === 1) {                                             // the casement, hinged at the left jamb, open into the -z side
        g.push(M.mul(M.translate(0.3, 0.95, -WT / 2 + 0.03), M.rotY(1.25)));
        for (const [a, b, p, q] of [[0, 0.06, 0, 1.4], [0.84, 0.9, 0, 1.4], [0.06, 0.84, 0, 0.06], [0.06, 0.84, 1.34, 1.4]]) g.box('planks', a, p, -0.025, b, q, 0.025, { color: dark });
        g.box('glass', 0.06, 0.06, -0.004, 0.84, 1.34, 0.004, { only: 'Zz', fit: true }); g.pop();
      }
      break;
    }
    case 'door': PIECES.door.build(g, 0, c); g.box('planks', 0.18, 2.1, -WT / 2 - 0.02, 1.32, 2.2, WT / 2 + 0.02, { color: dark }); break;
    case 'barrier':
      for (const x of [0.02, 1.38]) g.box('planks', x, 0, -0.06, x + 0.1, 1.2, 0.06, { color: dark });
      for (const [y, a] of [[0.25, 0.04], [0.62, -0.05], [0.98, 0.03]]) { g.push(M.mul(M.translate(0.75, y, 0.09), M.rotZ(a))); g.box('planks', -0.8, -0.1, -0.025, 0.8, 0.1, 0.025, { color: wood }); g.pop(); }
      break;
    case 'floor':
      g.box('planks', -0.75, -0.06, -0.75, 0.75, 0, 0.75, { color: wood });
      for (const z of [-0.6, 0, 0.6]) g.box('planks', -0.75, -0.22, z - 0.05, 0.75, -0.06, z + 0.05, { color: dark });
      break;
    case 'roof': case 'roof2': case 'roof3': {
      // flat: joists under boards laid side by side, edge to edge with the next cell (a row of roofs reads as one); a bigger
      // roof is the same cells in one piece, with a beam along every cell line underneath
      const n = sizeOf(k), H = n * CELL / 2, shade = [1, 0.93, 1.05, 0.97, 1.02, 0.9, 0.96, 1.04, 0.92];
      for (let c = 0; c < n; c++) for (const x of [0.25, 1.25]) { const x0 = -H + c * CELL + x; g.box('planks', x0 - 0.045, -0.15, -H, x0 + 0.045, -0.03, H, { color: dark }); }
      for (let c = 1; c < n; c++) g.box('planks', -H, -0.21, -H + c * CELL - 0.06, H, -0.15, -H + c * CELL + 0.06, { color: dark });
      for (let b = 0; b < 6 * n; b++) { const x0 = -H + b * 0.25; g.box('planks', x0 + 0.004, -0.03, -H, x0 + 0.246, 0.0, H, { color: wood.map((v) => v * shade[(b * 7 + n) % 9]) }); }
      break;
    }
    case 'slope': {
      // boards down the slope on two rafters, a fascia board along the low edge and half a ridge cap on the high edge (two
      // slopes meeting make the whole cap); local x up the slope, the cell centred on the origin
      const L = Math.hypot(CELL, SLOPE_RISE), a = Math.atan2(SLOPE_RISE, CELL), H = L / 2, shade = [1, 0.93, 1.05, 0.97, 1.02, 0.9];
      g.push(M.mul(M.translate(0, SLOPE_RISE / 2, 0), M.rotZ(a)));
      for (const z of [-0.6, 0.6]) g.box('planks', -H, -0.17, z - 0.045, H, -0.03, z + 0.045, { color: dark });
      for (let b = 0; b < 6; b++) { const z0 = -CELL / 2 + b * 0.25; g.box('planks', -H, -0.03, z0 + 0.004, H, 0, z0 + 0.246, { color: wood.map((q) => q * shade[(b * 7) % 6]) }); }
      g.box('planks', -H - 0.02, -0.16, -CELL / 2, -H + 0.02, 0.01, CELL / 2, { color: dark });
      g.pop();
      g.push(M.mul(M.translate(CELL / 2, SLOPE_RISE, 0), M.rotZ(a))); g.box('planks', -0.16, 0, -CELL / 2, 0.005, 0.035, CELL / 2, { color: dark }); g.pop();
      break;
    }
    case 'hip': case 'valley': case 'ridge': case 'hipend': roofCellGeo(g, k, wood, dark); break;
    case 'gable': {
      // planks on the wall top, the top edge following the slope (v.h rows under it, high end at x = 1.5 unless v.hi)
      const y0 = (v.h || 0) * SLOPE_RISE, top = (x) => y0 + SLOPE_RISE * (v.hi ? 1 - x / CELL : x / CELL), t = WT / 2 - 0.02;
      const A = [0, 0], B = [CELL, 0], C = [CELL, top(CELL)], D = [0, top(0)];
      g.quad('planks', [A[0], A[1], t], [B[0], B[1], t], [C[0], C[1], t], [D[0], D[1], t], { color: wood });
      g.quad('planks', [B[0], B[1], -t], [A[0], A[1], -t], [D[0], D[1], -t], [C[0], C[1], -t], { color: wood });
      g.quad('planks', [D[0], D[1], t], [C[0], C[1], t], [C[0], C[1], -t], [D[0], D[1], -t], { color: dark });
      if (D[1] > 0.01) g.quad('planks', [0, 0, -t], [0, 0, t], [0, D[1], t], [0, D[1], -t], { color: dark });
      if (C[1] > 0.01) g.quad('planks', [CELL, 0, t], [CELL, 0, -t], [CELL, C[1], -t], [CELL, C[1], t], { color: dark });
      for (const x of [0.5, 1.0]) g.box('planks', x - 0.04, 0, t, x + 0.04, top(x) - 0.03, t + 0.02, { color: dark });   // battens
      break;
    }
    case 'stairs': {
      const n = 16, rise = STOREY / n, go = 3 * CELL / n, L = Math.hypot(3 * CELL, STOREY), a = Math.atan2(STOREY, 3 * CELL);
      for (const s of [-0.68, 0.68]) { g.push(M.mul(M.translate(0, STOREY / 2 - 0.08, s), M.rotZ(a))); g.box('planks', -L / 2, -0.14, -0.035, L / 2, 0.1, 0.035, { color: dark }); g.pop(); }
      for (let i = 0; i < n; i++) { const x0 = -1.5 * CELL + i * go, top = (i + 1) * rise; g.box('planks', x0 - 0.02, top - 0.045, -0.7, x0 + go + 0.02, top, 0.7, { color: wood }); }
      break;
    }
  }
  return g.part();
}
// a hip roof cell (hip, valley, ridge, hip end), centred on the origin, x along its u: each plane's face (the part of the cell
// where it is the roof) as boards running down the slope with a dark underside, a fascia along every eave, a cap along every hip
// or ridge line and a dark flashing in a valley
function roofCellGeo(g, k, wood, dark) {
  const [dirs, max] = ROOF_PLANES[k], h = CELL / 2, K = SLOPE_RISE / CELL, D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const W = (d, a, b) => a * D[d][0] + b * D[d][1];
  const H = (a, b) => { let r = 0; dirs.forEach((d, i) => { const w = W(d, a, b) + h; if (i === 0 || (max ? w > r : w < r)) r = w; }); return r * K; };
  // convex polygon [[a, b], ...] clipped to n . (a, b) <= c
  const clip = (P, nx, nz, c) => {
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const A = P[i], B = P[(i + 1) % P.length], fa = nx * A[0] + nz * A[1] - c, fb = nx * B[0] + nz * B[1] - c;
      if (fa <= 0) out.push(A);
      if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    }
    return out;
  };
  const up = (P, dy, col, down) => {                              // fan of triangles over the roof at dy, facing up (or down)
    for (let i = 1; i + 1 < P.length; i++) {
      let a = P[0], b = P[i], c = P[i + 1];
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);   // > 0: a, b, c turn from +x toward +z (seen from above: clockwise)
      if ((cr > 0) !== !!down) [b, c] = [c, b];
      const v = (q) => [q[0], H(q[0], q[1]) + dy, q[1]];
      g.tri('planks', v(a), v(b), v(c), { color: col, uv: [a, b, c].map((q) => [q[0], q[1]]) });
    }
  };
  const shade = [1, 0.93, 1.05, 0.97, 1.02, 0.9, 0.96, 1.04];
  for (const d of dirs) {
    let P = [[-h, -h], [h, -h], [h, h], [-h, h]];
    for (const e of dirs) if (e !== d) { const s = max ? -1 : 1; P = clip(P, s * (D[d][0] - D[e][0]), s * (D[d][1] - D[e][1]), 0); }
    if (P.length < 3) continue;
    const px = -D[d][1], pz = D[d][0];                            // across the slope: boards 0.25 m wide, side by side
    for (let n = 0; n < 6; n++) {
      const c0 = -h + n * 0.25; let S = clip(P, px, pz, c0 + 0.246); S = clip(S, -px, -pz, -(c0 + 0.004));
      if (S.length >= 3) up(S, 0, wood.map((q) => q * shade[(n * 5 + d) % 8]));
    }
    up(P, -0.03, dark, true);
    // the creases of this face with the others: caps over hips and ridges, a dark flashing in a valley
    for (const e of dirs) {
      if (e <= d) continue;
      const nx = D[d][0] - D[e][0], nz = D[d][1] - D[e][1];
      const on = P.filter((q) => Math.abs(nx * q[0] + nz * q[1]) < 1e-6); if (on.length < 2) continue;
      const [a, b] = [on[0], on[on.length - 1]], A = [a[0], H(a[0], a[1]), a[1]], B = [b[0], H(b[0], b[1]), b[1]];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); if (L < 0.05) continue;
      const yaw = Math.atan2(-(B[2] - A[2]), B[0] - A[0]), pitch = Math.atan2(B[1] - A[1], Math.hypot(B[0] - A[0], B[2] - A[2]));
      g.push(M.mul(M.translate(A[0], A[1], A[2]), M.mul(M.rotY(yaw), M.rotZ(pitch))));
      if (max) g.box('planks', 0, -0.005, -0.09, L, 0.004, 0.09, { color: dark.map((q) => q * 0.8) });
      else g.box('planks', 0, 0, -0.08, L, 0.04, 0.08, { color: dark });
      g.pop();
    }
  }
  // eaves: a fascia board along every edge at the foot of the roof
  for (const [a0, b0, a1, b1] of [[-h, -h, -h, h], [h, -h, h, h], [-h, -h, h, -h], [-h, h, h, h]]) {
    if (H(a0, b0) > 1e-6 || H(a1, b1) > 1e-6 || H((a0 + a1) / 2, (b0 + b1) / 2) > 1e-6) continue;
    const ax = Math.abs(a1 - a0) < 1e-6;                          // the edge runs along z (at a = a0) or along x (at b = b0)
    if (ax) g.box('planks', a0 - 0.02, -0.16, -h, a0 + 0.02, 0.01, h, { color: dark });
    else g.box('planks', -h, -0.16, b0 - 0.02, h, 0.01, b0 + 0.02, { color: dark });
  }
}
// planks nailed across a built door (u 0.25..1.25, 0..2.1) or window (0.3..1.2, 0.95..2.35): n of them on the +z side, crooked
function barsPart(k, n) {
  const g = new Geo(), [u0, u1, v0, v1] = k === 'door' ? [0.25, 1.25, 0.1, 2.0] : [0.3, 1.2, 1.0, 2.3], R = RNG(n * 31 + (k === 'door' ? 7 : 3));
  for (let b = 0; b < n; b++) {
    const y = v0 + (b + 0.5) * (v1 - v0) / n, tilt = (R() - 0.5) * 0.3, z = WT / 2 + 0.03 + b * 0.012;
    g.push(M.mul(M.translate((u0 + u1) / 2, y, z), M.rotZ(tilt))); g.box('planks', -(u1 - u0) / 2 - 0.12, -0.09, -0.012, (u1 - u0) / 2 + 0.12, 0.09, 0.012, { color: hex(0xc2a27c) });
    for (const x of [-(u1 - u0) / 2 - 0.06, (u1 - u0) / 2 + 0.06]) g.box('steel', x - 0.008, -0.008, 0.012, x + 0.008, 0.008, 0.016, { only: 'Z' }); g.pop();
  }
  return g.part();
}
function leafPart() { const g = new Geo(); g.box('planks', 0, 0.01, -0.025, 1.0, 2.08, 0.025, { color: hex(0xa58462) }); g.box('metal_dark', 0.85, 0.98, 0.025, 0.93, 1.02, 0.07); return g.part(); }
function toGeos(part) {
  const out = [];
  for (const name in part.meshes) {
    const s = part.meshes[name], geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(s.col, 3, true)); geo.setIndex(new THREE.BufferAttribute(s.idx, 1));
    geo.computeBoundingSphere(); out.push({ geo, name });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ build mode
export class Build {
  constructor(game) {
    this.g = game; this.tiles = new Map(); this.rebuildQ = new Set(); this.protos = {}; this.mode = null; this.rot = 0; this.sweepT = 0; this.ghosts = {};
    this.ghostOk = new THREE.MeshBasicMaterial({ color: 0x6fd68f, transparent: true, opacity: 0.38, depthWrite: false });
    this.ghostBad = new THREE.MeshBasicMaterial({ color: 0xe0644a, transparent: true, opacity: 0.38, depthWrite: false });
    this.hint = document.getElementById('buildhint');
    const ph = document.querySelector('#win-craft .ph');
    if (ph) { const b = document.createElement('button'); b.textContent = 'Build (N)'; b.onclick = () => this.openMenu(); ph.appendChild(b); }
  }
  get W() { return this.g.world; }

  // ---------------------------------------------------------------------------------------------- pieces from the server
  // the look of a piece: its kind and what changes its drawing (a window's state, a gable's shape)
  static look(p) { return p.k === 'window' ? 'window:' + (p.w || 0) : p.k === 'gable' ? `gable:${p.h || 0}:${(p.a & 2) ? 1 : 0}` : p.k; }
  proto(key) {
    if (!this.protos[key]) {
      const [k, a, b] = key.split(':');
      this.protos[key] = { geos: toGeos(k === 'bars' ? barsPart(a, +b) : drawPiece(k, 7, k === 'window' ? { w: +a } : k === 'gable' ? { h: +a, hi: +b } : {})), leaf: k === 'door' ? toGeos(leafPart()) : null };
    }
    return this.protos[key];
  }
  meshGroup(p, mat) {
    const key = typeof p === 'string' ? p : Build.look(p), P = this.proto(key), grp = new THREE.Group(), mats = this.W.mats;
    grp.userData.look = key;
    const put = (geos, to) => { for (const { geo, name } of geos) { const m = new THREE.Mesh(geo, mat || mats.get('k:' + name)); m.castShadow = !mat; m.receiveShadow = !mat; to.add(m); } };
    put(P.geos, grp);
    if (P.leaf) { const pivot = new THREE.Group(); pivot.position.set(0.25, 0, 0); grp.add(pivot); grp.userData.leaf = pivot; put(P.leaf, pivot); }
    if (!mat && typeof p !== 'string' && isOpening(p.k) && p.bars > 0) {     // planks across it, on the side they were nailed from
      const bars = new THREE.Group(); put(this.proto(`bars:${p.k}:${Math.min(4, p.bars)}`).geos, bars);
      if ((p.bs || 1) < 0) { bars.position.set(CELL, 0, 0); bars.rotation.y = Math.PI; }
      grp.add(bars);
    }
    return grp;
  }
  pose(grp, p) { grp.position.set(p.x, p.y, p.z); grp.rotation.set(0, Math.atan2(-p.uz, p.ux), 0); if (grp.userData.leaf) grp.userData.leaf.rotation.y = p.open ? -1.45 : 0; grp.updateMatrixWorld(true); }
  add(key, id, p) {
    const W = this.W; if (!W.col) return;
    const tm = this.tiles.get(key) || new Map(); this.tiles.set(key, tm);
    const r = { id, key, p, segs: [], surfs: [], leaf: null };
    for (const [u0, u1, y0, y1, block, rad, leaf] of wallSegs(p)) {
      const s = W.col.make(p.x + p.ux * u0, p.z + p.uz * u0, p.x + p.ux * u1, p.z + p.uz * u1, SEG.WALL, 0);
      s.y0 = p.y + y0; s.y1 = p.y + y1; s.block = block; s.r = rad; s.pid = id; s.owner = r; W.col.add(s); r.segs.push(s); if (leaf) r.leaf = s;
    }
    for (const s of pieceSurfs(p)) { s.built = true; W.surf.add(s); r.surfs.push(s); }
    r.group = this.meshGroup(p); this.pose(r.group, p); this.g.scene.add(r.group);
    tm.set(id, r);
  }
  remove(key, id) {
    const tm = this.tiles.get(key), r = tm && tm.get(id); if (!r) return;
    for (const s of r.segs) this.W.col.remove(s); for (const s of r.surfs) this.W.surf.remove(s);
    this.g.scene.remove(r.group); tm.delete(id);
  }
  upsert(key, id, p) {
    const r = this.tiles.get(key) && this.tiles.get(key).get(id);
    if (r && r.p.k === p.k && r.p.x === p.x && r.p.z === p.z && r.p.y === p.y && Build.look(r.p) === Build.look(p) && (r.p.bars || 0) === (p.bars || 0) && (r.p.bs || 0) === (p.bs || 0)) { r.p = { ...p }; this.setOpen(r, !!p.open); return; }
    if (r) this.remove(key, id);
    this.add(key, id, p);
  }
  setOpen(r, open) { r.p.open = open; if (r.leaf && r.p.k === 'door') r.leaf.block = open && !r.p.bars ? 0 : 7; this.pose(r.group, r.p); }
  // the whole tile as the server has it (gtiles): built pieces, and the city pieces players took away (`p`)
  setTile(key, b) {
    const tm = this.tiles.get(key);
    if (tm) for (const id of [...tm.keys()]) if (!b[id]) this.remove(key, id);
    for (const id in b) this.upsert(key, id, b[id]);
    const gt = this.W.gtiles.get(key); if (gt) this.afterGame(gt);
  }
  // after the tile's gameplay data is (re)built (gworld.applyGame): put every removal into it again
  afterGame(gt) {
    const P = (this.g.state.tiles[gt.key] || {}).p || {}; let changed = false;
    for (const id in P) if (P[id] === 0 && this.applyGone(gt, id)) changed = true;
    if (changed) this.W.city.rebuildTile(gt.key);
  }
  // one removal (demolish.go applyGone): collision, surfaces, the window / door in a wall; returns true when the kit must be
  // redrawn without it (floors, stairs, roofs and furniture are left out of the drawing through the tile state `gone`)
  applyGone(gt, id) {
    const W = this.W, kind = demoKind(id); if (!kind) return false;
    if (kind === 'wall' || kind === 'furn') W.removePiece(gt, id, true);
    if (kind === 'wall') {
      const key = id.replace(':w', ':');
      gt.nd.wins.forEach((w, i) => { if (w.id === key && !w.gone) { w.gone = true; w.state = 2; w.bars = 0; if (gt.winSeg[i]) gt.winSeg[i].block = 0; W.planksDirty = true; } });
      return false;
    }
    const b = gt.nd.buildings.find((q) => q.id === id.slice(0, id.indexOf(':')));
    if (kind === 'floor' && b) { const [k, i, j] = id.slice(id.indexOf(':') + 2).split(':').map(Number); if (b.levels[k]) { const [x, z] = W.fromCell(b, i + 0.5, j + 0.5); cutFloor(W, gt, x, z, b.levels[k][0]); b.nav = null; } }
    if (kind === 'stair' && b) { const key = id.slice(id.indexOf(':') + 1); for (const s of gt.surfs.slice()) if ((s.gx || s.gz) && stairKey(b, s) === key) { W.surf.remove(s); gt.surfs.splice(gt.surfs.indexOf(s), 1); } }
    const S = W.city.tileState(gt.key), gone = S.gone || (S.gone = {});
    if (gone[id]) return false;
    gone[id] = 1; return true;
  }
  onEvent(e) {
    const G = this.g, W = this.W;
    if (e.t === 'bp') { if (W.gtiles.has(e.tile)) this.upsert(e.tile, e.s, e.b); }
    else if (e.t === 'bx') this.remove(e.tile, e.s);
    else if (e.t === 'bk') {                                     // a piece of the city taken down (demolish.go)
      const s = G.state.tiles[e.tile] || (G.state.tiles[e.tile] = {}); (s.p || (s.p = {}))[e.s] = 0;
      const gt = W.gtiles.get(e.tile); if (gt && this.applyGone(gt, e.s)) this.rebuildQ.add(e.tile);   // redrawn once per frame (a collapse sends many)
      G.fx.splinters(e.x, e.y + 1.2, e.z, 18);
    }
  }
  onResult(m) {
    this.lastWhy = m.ok ? '' : m.why || 'refused';
    if (!m.ok && m.why) this.g.msg(m.why, 'warn');
    const K = { wall: 'The wall comes down. You pick what is usable out of the rubble.', floor: 'The floor gives way.', stair: 'The stairs come down.', roof: 'The roof is off. Rain will come in.', furn: 'Taken apart for planks and nails.' };
    if (m.ok && m.op === 'knock') this.g.msg(K[demoKind(m.id)] || 'Done.', 'good');
    if (m.ok && m.op === 'dismantle') this.g.msg('Taken apart.', '');
    if (m.ok && m.op === 'repair') this.g.msg('Repaired.', 'good');
    if (m.ok && m.op === 'unbar') this.g.msg('You pry a plank off.', '');
    if (m.ok && m.op === 'bar') this.g.msg('Nailed a plank across it.', '');
    if (m.ok && m.op === 'pry') this.g.msg('The lock gives with a crack.', 'good');
    if (m.ok && m.op === 'lock') this.g.msg('Click.', '');
    if (m.ok && m.op === 'unhinge') this.g.msg('The door comes off its hinges.', 'good');
    if (m.ok && m.op === 'hang') this.g.msg('The door hangs in the doorway again.', 'good');
  }
  find(id) { for (const tm of this.tiles.values()) if (tm.has(id)) return tm.get(id); return null; }

  // ---------------------------------------------------------------------------------------------- keys, menu
  onKey(e) {
    const G = this.g, ui = G.ui;
    if (!G.running || G.paused || ui.menu || G.player.dead) return false;
    if (e.code === 'KeyN' && !G.player.vehicle) { if (ui.win === 'build') ui.close(); else this.openMenu(); return true; }
    if (!this.mode || ui.win) return false;
    if (e.code === 'Escape') { this.cancel(); return true; }
    if (e.code === 'KeyR') { this.rot = (this.rot + 1) % 4; this.mode.rot = this.rot; G.audio.play('ui'); return true; }
    return false;
  }
  openMenu() {
    const G = this.g; this.cancel(true);
    G.ui.open('build'); this.renderMenu();
  }
  // what is missing for a piece (empty: can build)
  missing(k) {
    const P = this.g.player, d = PIECE_DEFS[k], miss = [];
    if (P.lv('carpentry') < d.skill) miss.push(`carpentry ${d.skill}`);
    for (const t of d.tools) if (!P.has(t)) miss.push(ITEMS[t].n.toLowerCase());
    if (P.count('plank') < d.planks) miss.push(`${d.planks} planks`);
    if (P.count('nails') < d.nails) miss.push(`${d.nails} nails`);
    return miss;
  }
  renderMenu() {
    const G = this.g, P = G.player, el = document.getElementById('list-build'); if (!el) return;
    document.getElementById('buildnote').textContent = `Carpentry ${P.lv('carpentry')} · ${P.count('plank')} planks · ${P.count('nails')} nails`;
    el.innerHTML = '';
    for (const k of ORDER) {
      const d = PIECE_DEFS[k], miss = this.missing(k), have = (ok, s) => `<span class="${ok ? '' : 'miss'}">${s}</span>`;
      const parts = [have(P.count('plank') >= d.planks, `${d.planks}× Plank`), have(P.count('nails') >= d.nails, `${d.nails}× Nails`), ...d.tools.map((t) => have(P.has(t), 'tool: ' + ITEMS[t].n)), have(P.lv('carpentry') >= d.skill, `carpentry ${d.skill}`)];
      const row = document.createElement('div'); row.className = 'recipe' + (miss.length ? ' no' : '');
      row.innerHTML = `<b>${d.n}</b><small>${d.d}</small><small>${parts.join(' · ')}${d.onFrame ? ' · on a wall frame' : ''}</small>`;
      row.onclick = () => { if (miss.length) { G.msg(`${d.n}: you need ${miss.join(', ')}.`, 'warn'); return; } G.ui.close(); this.mode = { kind: k, rot: this.rot }; G.msg(`${d.n}: aim and click to build. R rotates, Esc cancels.`, ''); };
      el.appendChild(row);
    }
    const sl = P.has('sledgehammer');
    const kn = document.createElement('div'); kn.className = 'recipe' + (sl ? '' : ' no');
    kn.innerHTML = `<b>Take the city apart</b><small>With a sledgehammer: walls (doorways and windows go with them), floors (look down) and ceilings (look up), stairs, and the roof from the top floor. Furniture with a hammer or crowbar (containers empty). Press E on it, G for more. The lowest floor and basement walls stay.</small><small><span class="${sl ? '' : 'miss'}">tool: Sledgehammer</span> · bricks, planks, nails</small>`;
    el.appendChild(kn);
  }
  cancel(silent) { if (!this.mode) return; this.mode = null; this.hideGhost(); if (!silent) this.g.msg('Building cancelled.', ''); }
  hideGhost() { for (const k in this.ghosts) this.ghosts[k].visible = false; if (this.hint) this.hint.classList.remove('on'); }

  // ---------------------------------------------------------------------------------------------- placement
  // where the crosshair puts a piece: grid, cell / edge, height
  aim(kind, rot) {
    const G = this.g, P = G.player, W = this.W, o = G.camera.position, d = P.fwd, feet = P.pos.y || 0;
    let px, pz;
    const high = isRoof(kind) || isRoofCell(kind) || kind === 'gable';   // goes on the wall tops: aim up at them
    if (high && d.y > 0.05) { const s = (feet + STOREY - o.y) / d.y; px = o.x + d.x * s; pz = o.z + d.z * s; }
    else if (d.y < -0.08) { const s = (feet - o.y) / d.y; px = o.x + d.x * s; pz = o.z + d.z * s; }
    else { const h = Math.hypot(d.x, d.z) || 1; px = o.x + d.x / h * 2.6; pz = o.z + d.z / h * 2.6; }
    const hd = Math.hypot(px - P.pos.x, pz - P.pos.z); if (hd > 3.0) { px = P.pos.x + (px - P.pos.x) * 3.0 / hd; pz = P.pos.z + (pz - P.pos.z) * 3.0 / hd; }
    // in the metro: the room under the crosshair (its own grid along the tunnel); else a building's grid or the world grid
    const sp = this.spaceAt(px, pz, feet + 0.3);
    let b = null;
    if (!sp) { b = W.buildingAt(px, pz); if (!b) for (const [ox, oz] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) { b = W.buildingAt(px + ox, pz + oz); if (b) break; } }
    const snap = (f) => {
      const rx = px - f.ox, rz = pz - f.oz, u = (rx * f.ux + rz * f.uz) / CELL, v = (-rx * f.uz + rz * f.ux) / CELL;
      const p = { k: kind, g: f.g, a: 0, i: 0, j: 0, y: feet };
      if (isWall(kind)) { p.a = rot & (kind === 'gable' ? 3 : 1); if ((p.a & 1) === 0) { p.i = Math.floor(u); p.j = Math.round(v); } else { p.i = Math.round(u); p.j = Math.floor(v); } }
      else if (isDeck(kind)) { const n = sizeOf(kind); p.i = Math.floor(u - (n - 1) / 2); p.j = Math.floor(v - (n - 1) / 2); }
      else { p.a = rot & 3; p.i = Math.floor(u); p.j = Math.floor(v); }
      placeOn(f, p);
      // height: the floor under the piece when it is near the feet, else the level of the feet (building into the air from a stair top)
      const [mx, mz] = midOf(p), fy = W.floorAt(mx, mz, feet + 0.3);
      if (isRoof(kind) || (high && d.y > 0.05)) p.y = feet + STOREY;
      else if (fy !== null && Math.abs(fy - feet) < 0.45) p.y = fy;
      else if (isRoomGrid(f.g)) { const fs = W.floorAt(mx, mz, feet + 2.0), sp2 = fs !== null && Math.abs(fs - feet) < 1.9 ? this.spaceAt(mx, mz, fs + 0.3) : null; if (sp2 && sp2.fl) p.y = fs; }   // up or down a flight: on the step there
      if (isRoofCell(kind)) {                                     // the next row up: the height that joins it edge to edge with the roof cells beside it
        placeOn(f, p); const votes = new Map();
        for (const r of this.near(mx, mz, 3)) {
          const q = r.p; if (!isRoofCell(q.k) || q.g !== p.g || Math.abs(q.y - p.y) > 2.5) continue;
          const dl = Math.hypot(q.x - p.x, q.z - p.z); if (dl < CELL - 0.1 || dl > CELL + 0.1) continue;
          const ex = (q.x + p.x) / 2, ez = (q.z + p.z) / 2, tx = -(q.z - p.z) / CELL, tz = (q.x - p.x) / CELL, y0 = p.y;
          const off = [-0.6, 0, 0.6].map((t) => slopeH(q, ex + tx * t, ez + tz * t) - (slopeH(p, ex + tx * t, ez + tz * t) - y0));
          if (Math.max(...off) - Math.min(...off) > 0.06) continue;
          const y = Math.round(off[1] * 100) / 100; votes.set(y, (votes.get(y) || 0) + 1);
        }
        let best = null; for (const [y, n] of votes) if (best === null || n > votes.get(best) || (n === votes.get(best) && y > best)) best = y;
        if (best !== null) p.y = best;
      }
      if (kind === 'gable') {                                     // closing a slope: its rows and its high end from the slope over the edge
        placeOn(f, p);
        for (const r of this.near(mx, mz, 3)) {
          const q = r.p; if (!isRoofCell(q.k) || q.g !== p.g || q.y < p.y - 0.05 || q.y > p.y + 4 * SLOPE_RISE) continue;
          const ex = mx - q.x, ez = mz - q.z;
          if (Math.abs(ex * q.ux + ez * q.uz) > 0.1 || Math.abs(Math.hypot(ex, ez) - CELL / 2) > 0.1) continue;   // a side edge of q
          p.h = Math.round((q.y - p.y) / SLOPE_RISE); p.a = (p.a & 1) | (q.ux * p.ux + q.uz * p.uz < 0 ? 2 : 0); break;
        }
      }
      if (PIECE_DEFS[kind].onFrame) { for (const r of this.near(mx, mz, 2)) if (r.p.k === 'frame' && r.p.g === p.g && r.p.i === p.i && r.p.j === p.j && r.p.a === p.a && Math.abs(r.p.y - p.y) < 0.8) p.y = r.p.y; }
      p.y = Math.round(p.y * 100) / 100;
      placeOn(f, p);
      return p;
    };
    let p = snap(sp ? roomFrame(sp) : frameOf(b));
    if (sp) {                                                     // a tunnel segment's grid ends at the next sample: past it, the next one's
      const [mx, mz] = midOf(p);
      if (!this.roomOf(p.g, mx, mz, p.y + 0.3)) { const sp2 = this.spaceAt(mx, mz, p.y + 0.3); if (sp2 && sp2.id !== p.g) p = snap(roomFrame(sp2)); }
    }
    return p;
  }
  // the metro rooms of the loaded tiles around (x, z): the first f accepts, a stair flight before any other (metrobuild.go roomWhere)
  rooms(x, z, f) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE); let out = null;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const gt = this.W.gtiles.get((tx + dx) + '_' + (tz + dz)), S = gt && gt.D && gt.D.spaces; if (!S) continue;
      for (const sp of S) if (f(sp)) { if (sp.fl) return sp; if (!out) out = sp; }
    }
    return out;
  }
  // metrobuild.go trainAt: a piece in, on or under a parked train car (the tiles' no-build boxes), tested over its footprint
  trainAt(p, h) {
    const pts = [];
    if (isWall(p.k)) for (let k = 0; k < 9; k++) { const u = 0.22 + 1.06 * k / 8; pts.push([p.x + p.ux * u, p.z + p.uz * u, p.y + 0.1, p.y + h - 0.1]); }
    else {
      const y1 = p.k === 'stairs' ? p.y + STOREY : p.k === 'slope' ? p.y + SLOPE_RISE : p.y + 0.1, vx = -p.uz, vz = p.ux, n = sizeOf(p.k);
      const cells = p.k === 'stairs' ? [[-1, 0], [0, 0], [1, 0]] : []; if (p.k !== 'stairs') for (let dj = 0; dj < n; dj++) for (let di = 0; di < n; di++) cells.push([di - (n - 1) / 2, dj - (n - 1) / 2]);
      for (const [ca, cb] of cells) for (const [oa, ob] of [[0, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) { const a = ca * CELL + oa, l = cb * CELL + ob; pts.push([p.x + p.ux * a + vx * l, p.z + p.uz * a + vz * l, p.y - 0.1, y1]); }
    }
    const tx = Math.floor(p.x / TILE), tz = Math.floor(p.z / TILE);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const gt = this.W.gtiles.get((tx + dx) + '_' + (tz + dz)), N = gt && gt.D && gt.D.nobuild; if (!N) continue;
      for (const n of N) for (const [x, z, y0, y1] of pts) { const ex = x - n.x, ez = z - n.z; if (Math.abs(ex * n.ux + ez * n.uz) <= n.hx && Math.abs(-ex * n.uz + ez * n.ux) <= n.hz && y1 > n.y0 && y0 < n.y1) return 'There is a train in the way.'; }
    }
    return '';
  }
  spaceAt(x, z, y) { return this.rooms(x, z, (sp) => roomIn(sp, x, z, y)); }
  roomOf(g, x, z, y) { return this.rooms(x, z, (sp) => sp.id === g && roomIn(sp, x, z, y)); }
  *near(x, z, r) { for (const tm of this.tiles.values()) for (const q of tm.values()) { const [mx, mz] = midOf(q.p); if (Math.abs(mx - x) < r + 3 && Math.abs(mz - z) < r + 3) yield q; } }
  slotOwner(p) { const want = new Set(slots(p)), [mx, mz] = midOf(p); for (const q of this.near(mx, mz, 3)) for (const s of slots(q.p)) if (want.has(s)) return q; return null; }
  // a quick local version of CheckPlace (build.go) for the preview colour and the message; the server decides
  check(p) {
    const miss = this.missing(p.k); if (miss.length) return 'You need ' + miss.join(', ') + '.';
    const G = this.g, W = this.W, P = G.player, d = PIECE_DEFS[p.k], [mx, mz] = midOf(p);
    const own = this.slotOwner(p); let skip = null;
    if (own) { if (d.onFrame && own.p.k === 'frame') skip = own; else return 'Something is already built there.'; } else if (d.onFrame) return 'Build a wall frame there first.';
    const blocked = (x, z, r, y0, y1) => !!this.blockedSeg(x, z, r, y0, y1, skip);
    const wallTop = (x, z, y) => this.wallTop(x, z, y);
    const surfAt = (x, z, y, dy) => { const h = W.surf.top(x, z, y + dy, 0); return h > -1e8 && h >= y - dy; };
    const h = p.k === 'barrier' ? 1.2 : p.k === 'gable' ? ((p.h || 0) + 1) * SLOPE_RISE : STOREY;
    { const why = this.trainAt(p, h); if (why) return why; }                     // parked trains (metrobuild.go)
    const room = isRoomGrid(p.g) ? this.roomOf(p.g, mx, mz, p.y + 0.3) : null;   // in the metro (metrobuild.go)
    if (isRoomGrid(p.g)) { if (!room) return 'That would be inside the rock.'; const why = this.roomCheck(room, p, h, skip); if (why) return why; }
    if (d.wall) {
      if (!room) for (const u of [0.22, 0.75, 1.28]) if (blocked(p.x + p.ux * u, p.z + p.uz * u, 0.06, p.y + 0.3, p.y + h - 0.2)) return 'Something is in the way.';
      const nx = -p.uz, nz = p.ux; let ok = false;
      for (const sg of [0.45, -0.45]) {                                         // a floor at the foot (within 0.15: support.go wallHeld), or the ground up to 0.6 below
        const x = mx + nx * sg, z = mz + nz * sg, f = W.floorAt(x, z, p.y + 0.3); if (f === null || f > p.y + 0.3) continue;
        if (f >= p.y - 0.15) ok = true; else if (!room && f >= p.y - 0.6) { const g = W.city.ground(x, z); if (g !== null && Math.abs(f - g) < 0.05) ok = true; }
      }
      if (!ok && !wallTop(mx, mz, p.y)) return 'It needs a floor or the ground under it.';
      const gr = W.city.ground(mx, mz); if (!room && gr !== null && gr > p.y + 0.4 && !W.buildingAt(mx, mz)) return 'The ground is in the way.';
    } else if (isDeck(p.k)) {
      const vx = -p.uz, vz = p.ux, n = sizeOf(p.k), H = n * 0.75;
      for (let cj = 0; cj < n; cj++) for (let ci = 0; ci < n; ci++) {
        const ca = (ci - (n - 1) / 2) * CELL, cb = (cj - (n - 1) / 2) * CELL;
        for (const [a, b] of room ? [[0, 0]] : [[0, 0], [0.45, 0.45], [-0.45, 0.45], [0.45, -0.45], [-0.45, -0.45]]) if (surfAt(p.x + p.ux * (ca + a) + vx * (cb + b), p.z + p.uz * (ca + a) + vz * (cb + b), p.y, 0.15)) return 'There is a floor here already.';
      }
      let ok = false; const gr = W.city.ground(p.x, p.z); if (p.k === 'floor' && gr !== null && gr >= p.y - 0.8 && gr <= p.y + 0.15) ok = true;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const o of [-0.7, 0, 0.7]) {
        const ex = p.ux * a + vx * b, ez = p.uz * a + vz * b, ox = (p.ux * b - vx * a) * o * H, oz = (p.uz * b - vz * a) * o * H;   // along the edge
        if (wallTop(p.x + ex * H + ox, p.z + ez * H + oz, p.y) || surfAt(p.x + ex * (H + 0.3) + ox, p.z + ez * (H + 0.3) + oz, p.y, 0.25)) ok = true;
      }
      if (room) for (let cj = 0; cj < n; cj++) for (let ci = 0; ci < n; ci++) { const ca = (ci - (n - 1) / 2) * CELL, cb = (cj - (n - 1) / 2) * CELL; if (this.roomHolds(room, p.x + p.ux * ca + vx * cb, p.z + p.uz * ca + vz * cb, p.ux, p.uz, p.y)) ok = true; }
      if (!ok) return p.k !== 'floor' ? 'A roof needs walls under it (or a roof next to it).' : 'A floor needs the ground, a wall or another floor next to it.';
      if (!this.held(p, wallTop)) return 'Too far from the walls holding it up. Build a wall under it first.';
    } else if (isRoofCell(p.k)) {
      const vx = -p.uz, vz = p.ux;
      for (const [a, b] of [[0, 0], [0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]) { const x = p.x + p.ux * a + vx * b, z = p.z + p.uz * a + vz * b; if (surfAt(x, z, slopeH(p, x, z), 0.12)) return 'There is a roof or a floor here already.'; }
      if (!this.slopeHeld(p)) return 'A sloped roof needs a wall under one of its edges (or a roof next to it).';
    } else {
      const f = W.floorAt(p.x - p.ux * CELL, p.z - p.uz * CELL, p.y + 0.3); if (f === null || f < p.y - 0.4 || f > p.y + 0.3) return 'The stairs need a floor or the ground at the foot.';
      const vx = -p.uz, vz = p.ux;
      for (let k = 0; k < 3; k++) { const x = p.x + p.ux * (k - 1) * CELL, z = p.z + p.uz * (k - 1) * CELL, ry = p.y + STOREY * (k + 0.5) / 3; for (const o of [-0.4, 0, 0.4]) { if (blocked(x + vx * o, z + vz * o, 0.3, ry + 0.2, ry + 1.8)) return 'Something is in the way.'; const h = W.surf.top(x + vx * o, z + vz * o, ry + 2.0, 0); if (h > ry + 0.35) return 'There is no headroom for stairs here.'; } }
    }
    if (d.wall && Math.abs(-(P.pos.x - p.x) * p.uz + (P.pos.z - p.z) * p.ux) < 0.45) { const u = (P.pos.x - p.x) * p.ux + (P.pos.z - p.z) * p.uz; if (u > -0.3 && u < CELL + 0.3) return 'You are standing in the way.'; }
    if (isDeck(p.k) && P.pos.y < p.y - 0.05 && P.pos.y > p.y - 1.9 && Math.abs((P.pos.x - p.x) * p.ux + (P.pos.z - p.z) * p.uz) < 1.05 && Math.abs(-(P.pos.x - p.x) * p.uz + (P.pos.z - p.z) * p.ux) < 1.05) return 'You are standing in the way.';
    return '';
  }
  // the support rule of server/game/support.go, roughly: every cell of a deck within 2 cells (through floors of its level) of a
  // cell with a wall under an edge or the ground just below (inside city buildings the slabs reach further: the server decides)
  held(p, wallTop) {
    const W = this.W, n = sizeOf(p.k), vx = -p.uz, vz = p.ux, y = p.y;
    const at = (a, b) => [p.x + p.ux * (a - (n - 1) / 2) * CELL + vx * (b - (n - 1) / 2) * CELL, p.z + p.uz * (a - (n - 1) / 2) * CELL + vz * (b - (n - 1) / 2) * CELL];
    const own = (a, b) => a >= 0 && b >= 0 && a < n && b < n;
    const exists = (a, b) => { if (own(a, b)) return true; const [x, z] = at(a, b); const h = W.surf.top(x, z, y + 0.07, 0); return h > y - 0.07; };
    const anchored = (a, b) => {
      const [x, z] = at(a, b), sp = this.spaceAt(x, z, y + 0.3);
      if (sp) { if (this.roomHolds(sp, x, z, p.ux, p.uz, y)) return true; }       // in the metro the earth above is not the ground
      else { const gr = W.city.ground(x, z); if (gr !== null && gr >= y - 0.8) return true; }
      for (const [ea, eb] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) for (const t of [-0.3, 0, 0.3]) { const [ex, ez] = at(a + ea + (eb ? t : 0), b + eb + (ea ? t : 0)); if (wallTop(ex, ez, y)) return true; }
      return false;
    };
    for (let a0 = 0; a0 < n; a0++) for (let b0 = 0; b0 < n; b0++) {
      const [cx, cz] = at(a0, b0), cap = W.buildingAt(cx, cz) ? 6 : 2;
      let found = anchored(a0, b0); const seen = new Set([a0 + ',' + b0]); let front = [[a0, b0]];
      for (let d = 0; d < cap && !found && front.length; d++) {
        const next = [];
        for (const [a, b] of front) for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (a + da) + ',' + (b + db); if (seen.has(k) || !exists(a + da, b + db)) continue; seen.add(k); if (anchored(a + da, b + db)) { found = true; break; } next.push([a + da, b + db]); }
        front = next;
      }
      if (!found) return false;
    }
    return true;
  }
  // slope.go slopeHeld: a wall top under one of its edges at the slope's height there, a flat roof / floor its low edge rests on,
  // or slopes joined edge to edge (at most 2 away) to one that is
  slopeAnchored(p) {
    const W = this.W, h = CELL / 2, vx = -p.uz, vz = p.ux, at = (a, b) => [p.x + p.ux * a + vx * b, p.z + p.uz * a + vz * b];
    for (const [[a0, b0], [a1, b1]] of [[[-h, -h], [-h, h]], [[h, -h], [h, h]], [[-h, -h], [h, -h]], [[-h, h], [h, h]]]) {
      const [sx, sz] = at(a0, b0), [ex, ez] = at(a1, b1), low = Math.abs(slopeH(p, sx, sz) - p.y) < 0.02 && Math.abs(slopeH(p, ex, ez) - p.y) < 0.02;
      const ox = (sx + ex) / 2 - p.x, oz = (sz + ez) / 2 - p.z, ol = Math.hypot(ox, oz);
      for (const t of [0.2, 0.5, 0.8]) {
        const [x, z] = at(a0 + (a1 - a0) * t, b0 + (b1 - b0) * t);
        if (this.wallTop(x, z, slopeH(p, x, z))) return true;
        if (low) { const q = W.surf.top(x + ox / ol * 0.3, z + oz / ol * 0.3, p.y + 0.08, 0); if (q > p.y - 0.08) return true; }   // an eave on a deck
      }
    }
    const gr = W.city.ground(p.x, p.z); return gr !== null && gr >= p.y - 0.3;
  }
  slopeNeighbours(p) {
    const out = [];
    for (const r of this.near(p.x, p.z, 2)) {
      const o = r.p; if (o === p || !isRoofCell(o.k) || o.g !== p.g) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < CELL - 0.1 || d > CELL + 0.1) continue;
      const mx = (o.x + p.x) / 2, mz = (o.z + p.z) / 2, ex = -(o.z - p.z) / CELL, ez = (o.x - p.x) / CELL;
      if ([-0.6, 0, 0.6].every((t) => Math.abs(slopeH(o, mx + ex * t, mz + ez * t) - slopeH(p, mx + ex * t, mz + ez * t)) <= 0.06)) out.push(o);
    }
    return out;
  }
  slopeHeld(p) {
    if (this.slopeAnchored(p)) return true;
    const seen = new Set([p]); let front = [p];
    for (let d = 0; d < 2 && front.length; d++) { const next = []; for (const c of front) for (const n of this.slopeNeighbours(c)) { if (seen.has(n)) continue; seen.add(n); if (this.slopeAnchored(n)) return true; next.push(n); } front = next; }
    return false;
  }
  // a blocking segment near (x, z) over heights y0..y1 (build.go blockedAt), not one of `skip`'s
  blockedSeg(x, z, r, y0, y1, skip) {
    for (const s of this.W.col.query(x - r - 0.6, z - r - 0.6, x + r + 0.6, z + r + 0.6)) if (((s.block & 1) || s.type === SEG.DOOR || s.type === SEG.WINDOW) && s.y1 > y0 && s.y0 < y1 && !(skip && s.owner === skip) && segDist(x, z, s) < r + s.r) return s;
    return null;
  }
  wallTop(x, z, y) { return this.W.col.query(x - 0.8, z - 0.8, x + 0.8, z + 0.8).some((s) => s.type === SEG.WALL && (s.block & 1) && Math.abs(s.y1 - y) < 0.45 && segDist(x, z, s) < 0.3); }
  // metrobuild.go roomCheck: walls clip into the structure only at their ends, floors and roofs stay under the ceiling and out of
  // the structure, stairs need head room
  roomCheck(sp, p, h, skip) {
    const W = this.W, [mx, mz] = midOf(p);
    if (sp.fl) {                                                  // a stair flight: walls across it only
      if (!isWall(p.k) || p.k === 'gable') return 'Only walls go on stairs, across them.';
      if (Math.abs(p.ux * sp.ux + p.uz * sp.uz) > 0.5) return 'Walls on stairs go across them.';
    }
    if (isWall(p.k)) {
      const n = 9, open = [], hit = [];
      for (let k = 0; k < n; k++) {
        const u = 0.22 + 1.06 * k / (n - 1), x = p.x + p.ux * u, z = p.z + p.uz * u, f = W.floorAt(x, z, p.y + 0.3);
        open[k] = (f !== null && f >= p.y - 0.6 && f <= p.y + 0.3) || this.wallTop(x, z, p.y);
        hit[k] = this.blockedSeg(x, z, 0.06, p.y + 0.3, p.y + h - 0.2, skip);
        if (sp.fl && hit[k] && structural(hit[k])) { const [, l] = roomLocal(sp, x, z); if (l > sp.l0 + 0.05 && l < sp.l1 - 0.05) hit[k] = null; }   // a flight's own handrails
        if (open[k] && !hit[k] && W.surf.top(x, z, p.y + h - 0.2, 0) > p.y + 0.3) return 'Something is in the way.';
      }
      const mid = (n - 1) / 2;
      if (!open[mid]) { const f = W.floorAt(p.x + p.ux * 0.75, p.z + p.uz * 0.75, p.y + 0.3); return f !== null && f < p.y && f > p.y - 4 ? 'It needs a floor or the ground under it.' : 'That would be inside the rock.'; }
      if (hit[mid]) return 'Something is in the way.';
      for (const dir of [-1, 1]) {
        let k = mid + dir; while (k >= 0 && k < n && open[k] && !hit[k]) k += dir;
        for (; k >= 0 && k < n; k += dir) if ((hit[k] && !structural(hit[k])) || (open[k] && !hit[k])) return 'Something is in the way.';
      }
      const [a, l] = roomLocal(sp, mx, mz); if (p.y + h > roomCeil(sp, a, l) + 0.6) return 'The ceiling is in the way.';
    } else if (p.k === 'stairs') {
      for (let k = -1; k <= 1; k++) { const [a, l] = roomLocal(sp, p.x + p.ux * k * CELL, p.z + p.uz * k * CELL); if (p.y + STOREY * (k + 1.5) / 3 + 1.8 > roomCeil(sp, a, l)) return 'There is no headroom for stairs here.'; }
    } else {
      const n = sizeOf(p.k), vx = -p.uz, vz = p.ux;
      for (let cj = 0; cj < n; cj++) for (let ci = 0; ci < n; ci++) {
        const ca = (ci - (n - 1) / 2) * CELL, cb = (cj - (n - 1) / 2) * CELL, x = p.x + p.ux * ca + vx * cb, z = p.z + p.uz * ca + vz * cb, [a, l] = roomLocal(sp, x, z);
        if (l < sp.l0 || l > sp.l1) return 'That would be inside the rock.';
        const s = this.blockedSeg(x, z, 0.05, p.y - 0.1, p.y + 0.1, null); if (s && structural(s)) return 'That would be inside the rock.';
        if (p.y > roomCeil(sp, a, l) + 0.1) return 'The ceiling is in the way.';
      }
    }
    return '';
  }
  // metrobuild.go roomHolds: the room itself holds a deck cell (centre x, z; grid axis ux, uz) resting on its floor, wedged under
  // the vault, or with an edge in the lining or against a station wall
  roomHolds(sp, x, z, ux, uz, y) {
    const W = this.W, a = W.surf.cells.get(W.surf.key(Math.floor(x / 16), Math.floor(z / 16)));
    if (a) for (const s of a) {
      if (s.built) continue; const dx = x - s.cx, dz = z - s.cz;
      if (Math.abs(dx * s.ux + dz * s.uz) > s.hx || Math.abs(-dx * s.uz + dz * s.ux) > s.hz) continue;
      const hh = s.y + dx * s.gx + dz * s.gz; if (hh >= y - 0.8 && hh <= y + 0.05) return true;
    }
    const [a0, l0] = roomLocal(sp, x, z); if (y >= roomCeil(sp, a0, l0) - 0.6) return true;
    const vx = -uz, vz = ux;
    for (const [eu, ev] of [[-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]]) {
      const ex = x + (ux * eu + vx * ev) * CELL, ez = z + (uz * eu + vz * ev) * CELL, [, l] = roomLocal(sp, ex, ez);
      if (l < sp.l0 || l > sp.l1) return true;
      if (W.col.query(ex - 0.6, ez - 0.6, ex + 0.6, ez + 0.6).some((s) => structural(s) && (s.block & 1) && s.y0 < y - 0.05 && s.y1 > y + 0.05 && segDist(ex, ez, s) < 0.35 + s.r)) return true;
    }
    return false;
  }
  ghost(key) {
    if (!this.ghosts[key]) { const g = this.meshGroup(key, this.ghostOk); g.renderOrder = 6; this.g.scene.add(g); this.ghosts[key] = g; }
    return this.ghosts[key];
  }
  // something lost its support and came down (server/game/support.go): dust and debris
  onFall(e) {
    const G = this.g, n = Math.min(40, 10 + Math.round((e.v || 1) * 3));
    G.fx.puff(e.x, e.y + 0.4, e.z, 0x9a9184, n); G.fx.puff(e.x, e.y - 1.2, e.z, 0x8a8276, Math.round(n / 2)); G.fx.splinters(e.x, e.y, e.z, n);
    const d = Math.hypot(G.player.pos.x - e.x, G.player.pos.z - e.z); if (d < 25) G.player.shakeAmt = Math.min(1, (G.player.shakeAmt || 0) + 0.35 * (1 - d / 25));
  }
  update(dt) {
    const G = this.g, P = G.player, inp = G.input;
    if (this.rebuildQ.size) { for (const k of this.rebuildQ) if (this.W.gtiles.has(k)) this.W.city.rebuildTile(k); this.rebuildQ.clear(); }
    this.sweepT -= dt;
    if (this.sweepT <= 0) { this.sweepT = 1; for (const [k, tm] of this.tiles) if (!this.W.gtiles.has(k)) { for (const id of [...tm.keys()]) this.remove(k, id); this.tiles.delete(k); } }
    if (!this.mode || P.dead || P.vehicle || G.sleeping) { if (this.mode && (P.dead || P.vehicle)) this.cancel(true); this.hideGhost(); return; }
    const m = this.mode, p = P.action && this.pending ? this.pending : this.aim(m.kind, m.rot), why = P.action ? '' : this.check(p);
    const gk = Build.look(p);
    for (const k in this.ghosts) if (k !== gk) this.ghosts[k].visible = false;
    const gh = this.ghost(gk); gh.visible = !G.ui.win; this.pose(gh, p);
    const mat = why ? this.ghostBad : this.ghostOk; gh.traverse((o) => { if (o.isMesh) o.material = mat; });
    const d = PIECE_DEFS[m.kind];
    if (this.hint) { this.hint.classList.add('on'); this.hint.innerHTML = `<b>${d.n}</b> ${d.planks} planks · ${d.nails} nails${why ? ` <span class="bad">${why}</span>` : ''}<small><kbd>Click</kbd>build <kbd>R</kbd>rotate <kbd>N</kbd>menu <kbd>Esc</kbd>cancel</small>`; }
    inp.mb[0] = false;                                            // no swing with the tool in hand while placing
    if (inp.mpressed.has(2)) { inp.mpressed.delete(2); this.cancel(); return; }
    if (inp.mpressed.has(0)) {
      inp.mpressed.delete(0); if (P.action || !G.ui.locked()) return;
      if (why) { G.msg(why, 'warn'); G.audio.play('ui'); return; }
      this.place(p);
    }
  }
  place(p) {
    const G = this.g, P = G.player, d = PIECE_DEFS[p.k];
    if (!G.mp) { G.msg('Building needs the server.', 'warn'); return; }
    G.mp.send({ t: 'build', op: 'start', what: 'place:' + p.k });
    this.pending = p;
    const ok = P.startAction(`Building: ${d.n.toLowerCase()}`, buildTime(p.k, P.lv('carpentry')), () => {
      this.pending = null;
      G.mp.send({ t: 'build', op: 'place', k: p.k, g: p.g, i: p.i, j: p.j, a: p.a, y: p.y, ...(p.k === 'gable' ? { h: p.h || 0 } : {}) });
    }, { sound: 'hammer', loop: 0.7 });
    if (ok) P.action.noise = 20; else this.pending = null;
  }

  // ---------------------------------------------------------------------------------------------- targets and actions (main.js pick / actionsFor)
  // a tile's furniture segments that are not containers, kept until its segments or furniture change (pickTest runs every frame
  // and a tile has thousands of segments)
  furnSegs(t) {
    const c = this.fsCache || (this.fsCache = new WeakMap()), e = c.get(t);
    if (e && e.segs === t.segs && e.n === t.segs.length && e.furn === t.furn && e.nf === t.furn.length) return e.list;
    const cont = new Set(t.furn.map((f) => f.id)), list = t.segs.filter((s) => s.type === SEG.FURN && s.pid && !cont.has(s.pid));
    c.set(t, { segs: t.segs, n: t.segs.length, furn: t.furn, nf: t.furn.length, list });
    return list;
  }
  gone(key, id) { const t = this.g.state.tiles[key]; return !!(t && t.p && t.p[id] === 0); }
  pickTest(test) {
    const G = this.g, P = G.player, W = this.W, o = G.camera.position, d = P.fwd, feet = P.pos.y || 0;
    for (const r of this.near(P.pos.x, P.pos.z, 3)) {
      const p = r.p, [mx, mz] = midOf(p), mk = () => ({ type: 'bpiece', build: true, r, title: PIECE_DEFS[p.k].n });
      if (isWall(p.k)) test(mx, p.y + (p.k === 'barrier' ? 0.75 : p.k === 'gable' ? ((p.h || 0) + 0.5) * SLOPE_RISE : 1.3), mz, 0.8, mk);
      else if (isRoofCell(p.k)) { if (d.y > 0.4) test(p.x, p.y + 0.2, p.z, 0.75, mk); else if (d.y < -0.55 && Math.abs(slopeH(p, P.pos.x, P.pos.z) - feet) < 0.5) test(p.x, slopeH(p, p.x, p.z) + 0.05, p.z, 0.75, mk); }
      else if (p.k === 'floor') { if (d.y < -0.55 && Math.abs(p.y - feet) < 0.3) test(p.x, p.y + 0.05, p.z, 0.72, mk); }
      else if (isRoof(p.k)) { if (d.y > 0.4) test(p.x, p.y - 0.1, p.z, 0.75 * sizeOf(p.k), mk); else if (d.y < -0.55 && Math.abs(p.y - feet) < 0.3) test(p.x, p.y + 0.05, p.z, 0.75 * sizeOf(p.k), mk); }
      else test(p.x, p.y + 1.6, p.z, 1.0, mk);
    }
    if (this.mode) return;
    const sledge = P.has('sledgehammer'), furnTool = sledge || P.has('hammer') || P.has('crowbar');
    // furniture that is not a container (containers get "Dismantle" next to "Search")
    if (furnTool) for (const t of W.nearTiles) {
      if (W.rectDist(t, P.pos.x, P.pos.z) > 4 + W.spill(t)) continue;
      for (const s of this.furnSegs(t)) {
        if (Math.abs(s.x0 - P.pos.x) > 3.5 || Math.abs(s.z0 - P.pos.z) > 3.5 || Math.abs(s.y0 - feet) > 1) continue;
        test((s.x0 + s.x1) / 2, s.y0 + Math.min(0.6, (s.y1 - s.y0) / 2), (s.z0 + s.z1) / 2, 0.55, () => ({ type: 'cfurn', build: true, pid: s.pid, tile: t.key, title: furnName(s.pid) }));
      }
    }
    // a broken doorway, when I carry a door to hang in it
    if (P.inv.some((it) => it.id.startsWith('door_'))) for (const t of W.nearTiles) {
      if (W.rectDist(t, P.pos.x, P.pos.z) > 4 + W.spill(t)) continue;
      t.nd.doors.forEach((dd, i) => { if (dd.broken && dd.kind < 3 && Math.abs(dd.cx - P.pos.x) < 3 && Math.abs(dd.cz - P.pos.z) < 3 && Math.abs(dd.y - feet) < 1.2) test(dd.cx, dd.y + 1.1, dd.cz, 0.55, () => ({ type: 'cdoorway', build: true, t, i, o: dd, title: 'Empty doorway' })); });
    }
    if (!sledge && !P.has('crowbar')) return;
    // a city wall piece under the crosshair
    const hd = Math.hypot(d.x, d.z);
    if (sledge && hd > 0.2) {
      const L = 2.4, h = W.col.ray(o.x, o.z, o.x + d.x / hd * L, o.z + d.z / hd * L, 1, null, o.y);
      if (h && h.seg.pid && demoKind(h.seg.pid) === 'wall' && h.seg.type === SEG.WALL && h.seg.tile) {
        const along = h.t * L / hd, y = o.y + d.y * along;
        if (y >= h.seg.y0 && y <= h.seg.y1) test(h.x, y, h.z, 0.5, () => ({ type: 'cwall', build: true, pid: h.seg.pid, tile: h.seg.tile.key, title: 'Wall' }));
      }
    }
    // the floor in front of the feet (looking down) or the ceiling above (looking up)
    if (sledge && Math.abs(d.y) > 0.55) {
      const b0 = W.buildingAt(P.pos.x, P.pos.z) || W.buildingAt(o.x + d.x * 2, o.z + d.z * 2);
      if (b0 && b0.tile) {
        const lv = b0.levels; let y = null;
        if (d.y < 0) y = feet; else for (const l of lv) if (l[0] > feet + 1.2 && (y === null || l[0] < y)) y = l[0];
        const k = y === null ? -1 : lv.findIndex((l) => Math.abs(l[0] - y) < 0.12);
        if (k > 0) {
          const s = (y - o.y) / d.y, x = o.x + d.x * s, z = o.z + d.z * s;
          const [u, v] = W.toCell(b0, x, z), [pu, pv] = W.toCell(b0, P.pos.x, P.pos.z), i = Math.floor(u), j = Math.floor(v);
          const own = d.y < 0 && i === Math.floor(pu) && j === Math.floor(pv), id = `${b0.id}:f${k}:${i}:${j}`, h = W.surf.top(x, z, y + 0.05, 0);
          if (!own && Math.hypot(x - P.pos.x, z - P.pos.z) < 3.2 && h > y - 0.06 && !this.gone(b0.tile.key, id)) test(x, y, z, 0.6, () => ({ type: 'cfloor', build: true, pid: id, tile: b0.tile.key, title: d.y < 0 ? 'Floor' : 'Ceiling' }));
        }
      }
    }
    // stair flights
    if (sledge) for (const t of W.nearTiles) {
      if (W.rectDist(t, P.pos.x, P.pos.z) > 4 + W.spill(t)) continue;
      for (const s of t.surfs) {
        if (!(s.gx || s.gz) || Math.abs(s.cx - P.pos.x) > 4 || Math.abs(s.cz - P.pos.z) > 4 || Math.abs(s.y - feet) > 2.5) continue;
        const b = t.nd.buildings.find((q) => W.toCell(q, s.cx, s.cz).every((c, n) => c >= 0 && c <= (n ? q.nz : q.nx))); if (!b) continue;
        const key = stairKey(b, s); if (!key) continue;
        const gl = Math.hypot(s.gx, s.gz), ax = s.gx / gl, az = s.gz / gl, run = Math.abs(ax * s.ux + az * s.uz) > 0.5 ? s.hx : s.hz;
        const u = Math.max(-run, Math.min(run, (P.pos.x - s.cx) * ax + (P.pos.z - s.cz) * az));          // the part of the flight nearest to me
        test(s.cx + ax * u, s.y + gl * u + 0.4, s.cz + az * u, 1.0, () => ({ type: 'cstair', build: true, pid: b.id + ':' + key, tile: t.key, title: 'Stairs' }));
      }
    }
    // the roof, from the top floor, looking up
    const bt = W.buildingAt(P.pos.x, P.pos.z);
    if (bt && bt.tile && d.y > 0.6 && bt.levels.length && Math.abs(feet - bt.levels[bt.levels.length - 1][0]) < 0.6 && !this.gone(bt.tile.key, bt.id + ':roof'))
      test(o.x + d.x * 1.2, o.y + d.y * 1.2, o.z + d.z * 1.2, 0.5, () => ({ type: 'croof', build: true, pid: bt.id + ':roof', tile: bt.tile.key, title: 'Roof' }));
  }
  actions(tg) {
    const G = this.g, P = G.player, A = [];
    const D = { cwall: 'Knock down the wall', cfloor: tg.title === 'Ceiling' ? 'Break through the ceiling' : 'Break up the floor', cstair: 'Knock down the stairs', croof: 'Tear down the roof', cfurn: 'Dismantle' };
    if (D[tg.type]) { A.push([D[tg.type], () => this.knock(tg)]); return A; }
    if (tg.type === 'cdoorway') { A.push(['Hang a door here', () => this.hang(tg)]); return A; }
    const r = tg.r, p = r.p, d = PIECE_DEFS[p.k], hp = Math.max(0, Math.round(p.hp));
    const side = sideOf(p, P.pos.x, P.pos.z), mine = G.mp && p.by && p.by === G.mp.uid, bars = p.bars || 0;
    const canBar = P.has('hammer') && P.count('nails') >= 2 && P.has('plank'), pry = P.inv.some((it) => ITEMS[it.id].pry);
    if (bars > 0) A.push([`Remove a plank (${bars} on it)`, () => this.unbar(r)]);
    if (p.k === 'door' && !bars) {
      const canUnlock = !p.lock || p.lock === side || mine;
      if (p.open) A.push(['Close door', () => this.door(r, false)]);
      else if (canUnlock) A.push([p.lock ? 'Unlock and open' : 'Open door', () => this.door(r, true)]);
      else {
        if (pry) A.push(['Pry open with crowbar', () => this.pry({ id: r.id })]);
        A.push(['Try the door', () => { G.audio.play('locked', p.x, p.z); G.msg('Bolted from the other side. Pry it or batter it down.', 'warn'); }]);
      }
      if (!p.open && !p.lock) A.push(['Lock (bolt it from this side)', () => this.lock(r, true)]);
      if (!p.open && p.lock && canUnlock) A.push(['Unlock', () => this.lock(r, false)]);
    }
    if (p.k === 'window' && !bars) {
      const w = this.winOf(r);
      if (p.w === 1) { A.push(['Close window', () => this.win(r, 0)]); A.push(['Climb through', () => G.climb(w)]); }
      else if (!p.w) { A.push(['Open window', () => this.win(r, 1)]); A.push(['Smash window', () => this.win(r, 2)]); }
      else if (p.w === 2) { A.push(['Clear the glass', () => this.clearGlass(r)]); A.push(['Climb through the glass', () => G.climb(w)]); }
      else A.push(['Climb through', () => G.climb(w)]);
    }
    if (isOpening(p.k) && bars < 4 && !(p.k === 'door' && p.open) && canBar) A.push(['Barricade with a plank', () => this.bar(r)]);
    if (p.k === 'barrier') A.push([`Remove a plank (${p.n || d.planks} left)`, () => this.unbar(r)]);
    A.push([`Inspect (${hp} / ${d.hp})`, () => G.msg(`${d.n}: ${condition(hp / d.hp)} (${hp} / ${d.hp}).`, '')]);
    if (hp < d.hp) A.push(['Repair (plank, 2 nails)', () => this.repair({ id: r.id })]);
    A.push(['Dismantle', () => this.dismantle(r)]);
    return A;
  }
  // more actions on the game's own targets (main.js actionsFor): repairs, the doorway / window wall, dismantling containers
  extraActions(tg, A) {
    const G = this.g, P = G.player;
    if (tg.type === 'door' && !tg.o.broken) {
      const d = tg.o, max = DOOR_HP[d.kind] || 90;
      if (d.bars > 0) A.push(['Repair the barricade', () => this.repair({ tile: tg.t.key, kind: 'door', i: tg.i })]);
      else A.push([d.hp < max ? `Repair door (${Math.round(d.hp)} / ${max})` : 'Repair door', () => this.repair({ tile: tg.t.key, kind: 'door', i: tg.i })]);   // blows are not sent one by one: the server knows
    }
    if (tg.type === 'door' && !tg.o.broken && tg.o.kind < 3 && (P.has('screwdriver') || P.has('hammer') || P.has('crowbar'))) A.push(['Take the door off its hinges', () => this.unhinge(tg)]);
    if (tg.type === 'window' && tg.o.bars > 0) A.push(['Repair the barricade', () => this.repair({ tile: tg.t.key, kind: 'win', i: tg.i })]);
    if ((tg.type === 'door' || tg.type === 'window') && P.has('sledgehammer')) {
      const pid = tg.o.id.replace(/[bw]$/, '').replace(/^([^:]*):/, '$1:w');
      A.push([tg.type === 'door' ? 'Knock down the doorway' : 'Knock out the window wall', () => this.knock({ type: 'cwall', pid, tile: tg.t.key })]);
    }
    if (tg.type === 'furn' && (P.has('hammer') || P.has('crowbar') || P.has('sledgehammer'))) A.push(['Dismantle (must be empty)', () => this.knock({ type: 'cfurn', pid: tg.o.id, tile: tg.t.key })]);
  }
  door(r, open) {
    const G = this.g, [mx, mz] = midOf(r.p);
    this.setOpen(r, open); G.mp.send({ t: 'build', op: 'door', id: r.id, open, unlock: open && !!r.p.lock });
    G.audio.play(open ? 'doorOpen' : 'doorClose', mx, mz); G.noise(mx, mz, 6, 'door');
  }
  // a built window as the game's window climb sees it (main.js climb): opening, normal, sill and head heights, state
  winOf(r) { const p = r.p, [x, z] = midOf(p); return { id: r.id, x, z, nx: -p.uz, nz: p.ux, y0: p.y + 0.95, y1: p.y + 2.35, w: 0.9, state: p.w || 0, bars: p.bars || 0, grille: false }; }
  lock(r, on) { const G = this.g, [mx, mz] = midOf(r.p); G.mp.send({ t: 'build', op: 'lock', id: r.id, on }); G.audio.play('locked', mx, mz, 0.5); }
  win(r, state) {
    const G = this.g, [mx, mz] = midOf(r.p);
    G.mp.send({ t: 'build', op: 'win', id: r.id, state });
    if (state === 2) { G.fx.shards(mx, r.p.y + 1.65, mz, -r.p.uz, r.p.ux); const P = G.player; if (!P.weapon && Math.random() < 0.5 && Math.random() > P.protection('hands', false)) { P.injure('cut', 'hands'); P.hurt(3, 'broken glass'); } }
    else G.audio.play(state ? 'doorOpen' : 'doorClose', mx, mz, 0.5);
  }
  clearGlass(r) { const G = this.g, P = G.player; P.startAction('Clearing the glass', P.weapon ? 1.4 : 2.2, () => { if (r.p.w === 2) G.mp.send({ t: 'build', op: 'win', id: r.id, state: 3 }); }, { sound: 'scrape', loop: 0.6 }); }
  bar(r) {
    const G = this.g, P = G.player;
    G.mp.send({ t: 'build', op: 'start', what: 'bar:' + r.id });
    const ok = P.startAction('Barricading', Math.max(1.6, 3.4 - P.lv('carpentry') * 0.2), () => G.mp.send({ t: 'build', op: 'bar', id: r.id }), { sound: 'hammer', loop: 0.7 });
    if (ok) P.action.noise = 20;
  }
  // a locked door forced with a crowbar (gamebuild.go buildPry): o = { id } a built door, { tile, i } a city door
  pry(o) {
    const G = this.g, P = G.player, key = o.id || `${o.tile}/door/${o.i}`;
    G.mp.send({ t: 'build', op: 'start', what: 'pry:' + key });
    const ok = P.startAction('Prying the door', Math.max(2.2, 4.5 - P.lv('strength') * 0.25), () => G.mp.send({ t: 'build', op: 'pry', ...o }), { sound: 'locked', loop: 0.9 });
    if (ok) P.action.noise = 14;
  }
  // the built door / window / barricade / wall under a swing (player.js): the nearest piece whose edge the ray crosses within reach
  hitTarget(o, d, reach) {
    let best = null, bt = reach;
    for (const r of this.near(o.x, o.z, reach + 2)) {
      const p = r.p; if (!isWall(p.k) || p.k === 'frame') continue;
      const nx = -p.uz, nz = p.ux, den = d.x * nx + d.z * nz; if (Math.abs(den) < 1e-4) continue;
      const t = ((p.x - o.x) * nx + (p.z - o.z) * nz) / den; if (t < 0 || t > bt) continue;
      const x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t, u = (x - p.x) * p.ux + (z - p.z) * p.uz;
      const top = p.k === 'barrier' ? 1.2 : p.k === 'gable' ? ((p.h || 0) + 1) * SLOPE_RISE : STOREY;
      if (u < 0 || u > CELL || y < p.y || y > p.y + top) continue;
      if (p.k === 'door' && p.open && !p.bars && u > 0.25 && u < 1.25 && y < p.y + 2.1) continue;   // through the open doorway
      best = r; bt = t;
    }
    return best;
  }
  bash(r, dmg) { const G = this.g, [mx, mz] = midOf(r.p); G.mp.send({ t: 'bash', kind: 'built', id: r.id, dmg: Math.round(dmg) }); G.fx.splinters(mx, r.p.y + 1.2, mz, 4); }
  dismantle(r) {
    const G = this.g, P = G.player;
    if (!P.has('hammer') && !P.has('crowbar')) { G.msg('You need a hammer or a crowbar.', 'warn'); return; }
    G.mp.send({ t: 'build', op: 'start', what: 'dismantle:' + r.id });
    P.startAction('Dismantling', dismantleTime(P.lv('carpentry')), () => G.mp.send({ t: 'build', op: 'dismantle', id: r.id }), { sound: 'hammer', loop: 0.8 });
  }
  repair(o) {
    const G = this.g, P = G.player;
    if (!P.has('hammer')) { G.msg('You need a hammer.', 'warn'); return; }
    if (P.count('plank') < 1 || P.count('nails') < 2) { G.msg('You need a plank and 2 nails.', 'warn'); return; }
    const key = o.id || `${o.tile}/${o.kind}/${o.i}`;
    G.mp.send({ t: 'build', op: 'start', what: 'repair:' + key });
    const ok = P.startAction('Repairing', repairTime(P.lv('carpentry')), () => G.mp.send({ t: 'build', op: 'repair', ...o }), { sound: 'hammer', loop: 0.7 });
    if (ok) P.action.noise = 18;
  }
  unbar(r) {
    const G = this.g, P = G.player;
    if (!P.has('hammer') && !P.has('crowbar')) { G.msg('You need a hammer or a crowbar.', 'warn'); return; }
    G.mp.send({ t: 'build', op: 'start', what: 'unbar:' + r.id });
    P.startAction('Removing plank', 2.2, () => G.mp.send({ t: 'build', op: 'unbar', id: r.id }), { sound: 'hammer', loop: 0.8 });
  }
  // a city door off its hinges (it becomes an item to hang in a broken doorway elsewhere)
  unhinge(tg) {
    const G = this.g, P = G.player, key = `${tg.t.key}/door/${tg.i}`;
    if (tg.o.bars > 0) { G.msg('Take the planks off first.', 'warn'); return; }
    G.mp.send({ t: 'build', op: 'start', what: 'unhinge:' + key });
    const ok = P.startAction('Taking the door off', 8, () => G.mp.send({ t: 'build', op: 'unhinge', tile: tg.t.key, i: tg.i }), { sound: 'hammer', loop: 1.0 });
    if (ok) P.action.noise = 12;
  }
  hang(tg) {
    const G = this.g, P = G.player, d = tg.o, want = ['door_wood', 'door_glass', 'door_metal'][d.kind] || 'door_wood', key = `${tg.t.key}/door/${tg.i}`;
    const fits = P.inv.filter((it) => it.id === want).sort((a, b) => Math.abs((a.dw || 0) - d.w) - Math.abs((b.dw || 0) - d.w));
    if (!fits.length) { G.msg(`This doorway takes a ${ITEMS[want].n.toLowerCase()} (${d.w.toFixed(2)} m).`, 'warn'); return; }
    if (!P.has('hammer') && !P.has('screwdriver')) { G.msg('You need a hammer or a screwdriver.', 'warn'); return; }
    G.mp.send({ t: 'build', op: 'start', what: 'hang:' + key });
    const ok = P.startAction('Hanging the door', 10, () => G.mp.send({ t: 'build', op: 'hang', tile: tg.t.key, i: tg.i, uid: fits[0].uid }), { sound: 'hammer', loop: 0.9 });
    if (ok) P.action.noise = 16;
  }
  // take a piece of the city down (walls, floors, stairs, roof, furniture)
  knock(tg) {
    const G = this.g, P = G.player, kind = demoKind(tg.pid), dd = DEMO[kind]; if (!dd) return;
    if (!dd.tools.some((t) => P.has(t))) { G.msg('You need a ' + dd.tools.map((t) => ITEMS[t].n.toLowerCase()).join(' or a ') + '.', 'warn'); return; }
    G.mp.send({ t: 'build', op: 'start', what: 'knock:' + tg.pid });
    const ok = P.startAction(dd.n, demoTime(kind, P.lv('strength')) * (kind === 'wall' ? wallKnockK(this.W.gtiles.get(tg.tile), tg.pid) : 1), () => G.mp.send({ t: 'build', op: 'knock', tile: tg.tile, pid: tg.pid }), { sound: kind === 'furn' ? 'hammer' : 'thump', loop: kind === 'furn' ? 0.8 : 1.1 });
    if (ok) P.action.noise = kind === 'furn' ? 16 : 30;
  }
}
// low walls / fences 0.4, yard walls and pieces up to 2.8 m 0.6, storey walls 1 (server/game/demolish.go WallKnockK; owner, 2026-12-03)
function wallKnockK(t, pid) {
  const segs = t ? t.segs.filter((s) => s.pid === pid) : []; if (!segs.length) return 1;
  const walk = segs.every((s) => !(s.block & 2)), h = Math.max(...segs.map((s) => s.y1 - s.y0));
  return walk ? 0.4 : h <= 2.8 ? 0.6 : 1;
}
export const tileKeyOf = (x, z) => Math.floor(x / TILE) + '_' + Math.floor(z / TILE);
