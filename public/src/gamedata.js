// Gameplay data of one tile, derived from what the tile builder produces (tilebuild.js: game + parts). Pure: no three.js, no
// game state. The browser (gworld.js) and the server's tile generator (tools/gamegen.mjs -> Go) both call deriveGame, so every
// id, wall, floor, door and container is the same on both sides (tools/tests/gamedata_test.mjs checks it).
//
// deriveGame(G, parts, tx, tz, heights, seed, boundary) -> {
//   buildings: [{ id, cx, cz, ux, uz, nx, nz, mask, y0, base, top, levels, k, kindName, minx, maxx, minz, maxz, pts, doors, wins, stairs }],
//   segs:  [{ x0, z0, x1, z1, y0, y1, type, ref, block, r, pid }]  walls (pid: piece id 'bid:wLevel:i:j:axis'), furniture, trunks, bins
//   surfs: [{ cx, cz, ux, uz, hx, hz, y, gx, gz }]                  floors, stair flights, entrance steps
//   doors: [{ id, x, z, ex, ez, cx, cz, w, h, y, kind, nx, nz, outside, locked, hp, leaf, parent, wk, sx, sz }]
//          parent / wk: index of a wicket's gate leaf / of a gate leaf's wicket (-1 none); sx, sz: where the leaf's segment starts
//   wins:  [{ id, x, z, y0, y1, w, nx, nz, broken }]
//   furn:  [{ id, t, x, z, y, a, b, n }]                            containers (t = loot table type)
//   spaces: [{ id, x, z, ux, uz, a0, a1, l0, l1, y0, gy, c, fl, e, out }]  metro rooms players build in (fam_metro.js Phys.space; build.js)
//   nobuild: [{ x, z, ux, uz, hx, hz, y0, y1 }]                         boxes nothing may be built in (parked train cars)
//   zout, zin, cars, water, streets, pop, switches,
//   qwall: { slabs: [x, y, z, yaw, ...], masts: [...] } }    the quarantine line in this tile (boundary = meta.boundary; drawn by landmarks.js)
// All positions are world metres. Door / window collision segments are made by the caller from these records.
import { TILE, hash2, pointInPoly } from './util.js';
import { SEG } from './collide.js';
import { heightAt } from './w/tilebuild.js';
import { FURN, FURN_LOOT } from './kit/furniture.js';
import { specialCars } from './specialcars.js';
import { eventScene } from './events.js';

export const K_INDEX = ['HOUSE', 'APT', 'GROCERY', 'FOOD', 'MED', 'POLICE', 'HARDWARE', 'INDUSTRIAL', 'SCHOOL', 'OFFICE', 'RETAIL', 'FUEL', 'RELIGIOUS', 'HOTEL', 'FIRE', 'CULTURE', 'SHED', 'TRANSPORT', 'CANOPY', 'CONSTRUCTION', 'MALL', 'GUNSHOP'];
export const DOOR_KIND = { wood: 0, house: 0, glass: 1, pvc: 1, slide: 1, roll: 10, metal: 2, gsheet: 4, gplank: 5, gwood: 6, gped: 6, gmetal: 7, gwicket: 7, gwdoor: 7, gforged: 8, gfence: 9 };
// hp per kind; 4.. are yard gate leaves (owner, 2026-12-03): sheet metal and planks are weak, timber medium, steel and forged strong;
// 10 roller shutters (steel slats: like a gate, never taken off its hinges)
// (server/game/demolish.go doorMaxHP and server/game/doors.go repeat these). A broken leaf is gone and the opening passable.
export const DOOR_HP = [90, 45, 240, 0, 70, 60, 160, 320, 450, 50, 200];
export const GATE_KIND0 = 4;
// Wickets (owner, 2026-12-03): the small door in a steel gate leaf is a door of its own (parent = the leaf). While the leaf is open or
// broken the wicket goes with it and never blocks; planks on the leaf hold the wicket shut too; a broken leaf takes its wicket.
// server/game/doors.go DoorBlocks / WicketFree repeat these.
export function doorBlocks(d, doors) {
  const p = d.parent >= 0 ? doors[d.parent] : null;
  if (p) { if (p.open || p.broken) return false; if (p.bars > 0) return true; }
  return !d.open && !d.broken;
}
// can the wicket be used (opened, locked, barricaded, hit) at all? Other doors always.
export function wicketFree(d, doors) { const p = d.parent >= 0 ? doors[d.parent] : null; return !p || (!p.open && !p.broken && !(p.bars > 0)); }
// Barricaded homes (owner, 2026-12-03): this share of mahalla house plots start with planks over the house door and the ground-floor
// windows and the yard gate locked (half of them planked shut too). Seeded by the world seed and the plot's id: the same here, in
// the browser and on the server (which reads the planks from tools/gamegen.mjs). The planks are ordinary barricade planks.
export const BARRED_PCT = 10;
export function strHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
export function barredPlot(id, seed) { return hash2(strHash(String(id)) | 0, 4241, seed || 1) % 100 < BARRED_PCT; }
const SHOP_SHELF = { GROCERY: 'shelf_food', FOOD: 'shelf_food', MALL: 'shelf_food', MED: 'shelf_med', HARDWARE: 'shelf_tools', RETAIL: 'shelf_clothes', GUNSHOP: 'shelf_tools', FUEL: 'shelf_drink' };
// new furniture -> loot table type (items.js); null = not a container
export function containerType(n, kind) {
  switch (n) {
    case 'wardrobe': return 'wardrobe'; case 'chest': case 'tv_stand': case 'vitrine': return 'dresser'; case 'fridge': return 'fridge';
    case 'kitchen': return 'counter'; case 'bookshelf': return 'bookshelf'; case 'cabinet': return kind === 'MED' ? 'medcab' : kind === 'POLICE' ? 'locker' : 'filing';
    case 'shelf': case 'gondola': return SHOP_SHELF[kind] || 'shelf_misc'; case 'counter': return 'register'; case 'bed_double': case 'bed_single': return 'bed';
    case 'hospital_bed': return 'hbed'; case 'desk': case 'school_desk': return 'desk'; case 'rack': return 'metalshelf'; case 'pallet': return 'crate';
    case 'workbench': case 'lathe': return 'toolcab'; case 'locker': return 'locker'; case 'sofa': case 'armchair': return 'sofa'; case 'basin': return 'medcab'; case 'sufa': return 'chest';
    default: { const L = FURN_LOOT[n]; return L ? (typeof L === 'function' ? L(kind) : L) : null; }
  }
}
const seg = (x0, z0, x1, z1, y0, y1, type, ref, block, r) => ({ x0, z0, x1, z1, y0, y1, type, ref, block, r });

export function deriveGame(G, parts, tx, tz, heights, seed, boundary) {
  const ox = tx * TILE, oz = tz * TILE;
  const ground = (x, z) => heightAt(heights, Math.min(TILE, Math.max(0, x - ox)), Math.min(TILE, Math.max(0, z - oz)));   // this tile's terrain only (same on both sides)
  // buildings
  const B = G.buildings.map((b) => {
    const cx = b.c[0] + ox, cz = b.c[1] + oz, ux = b.u[0], uz = b.u[1], hx = b.nx * 0.75, hz = b.nz * 0.75;
    const plot = b.struct === 'PLOT' && b.kind === 'HOUSE';
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [cx + ux * sx * hx - uz * sz * hz, cz + uz * sx * hx + ux * sz * hz]);
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    return { id: b.id, cx, cz, ux, uz, nx: b.nx, nz: b.nz, mask: b.mask, y0: b.y0, base: b.base, top: b.top, levels: b.levels, k: Math.max(0, K_INDEX.indexOf(b.kind)), kindName: b.kind,
      minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs), pts: pts.flat(), doors: [], wins: [], stairs: [], barred: plot && barredPlot(b.id, seed) ? 1 : 0 };
  });
  const inB = (b, x, z) => { const dx = x - b.cx, dz = z - b.cz, lx = dx * b.ux + dz * b.uz + b.nx * 0.75, lz = -dx * b.uz + dz * b.ux + b.nz * 0.75; const i = Math.floor(lx / 1.5), j = Math.floor(lz / 1.5); return i >= 0 && j >= 0 && i < b.nx && j < b.nz && b.mask[i + j * b.nx]; };
  const bAt = (x, z) => { for (let i = 0; i < B.length; i++) if (inB(B[i], x, z)) return i; return -1; };
  const segs = [], surfs = [];
  // walls: kind 0 solid; others (window edges, low walls) block walking only (the window has its own segment)
  const S = G.segs;
  for (let i = 0; i < S.length; i += 7) { const o = seg(S[i] + ox, S[i + 1] + oz, S[i + 2] + ox, S[i + 3] + oz, S[i + 4], S[i + 5], SEG.WALL, 0, S[i + 6] !== 0 ? 1 : 7, 0.13); o.pid = G.segIds ? G.segIds[i / 7] : null; segs.push(o); }   // pid: the wall piece (edits remove it)
  // walkable surfaces: floors, then stair flights (their foot and head go to the building, for zombie routes)
  const F = G.floors; for (let i = 0; i < F.length; i += 7) surfs.push({ cx: F[i] + ox, cz: F[i + 1] + oz, ux: F[i + 2], uz: F[i + 3], hx: F[i + 4] + 0.13, hz: F[i + 5] + 0.13, y: F[i + 6], gx: 0, gz: 0 });
  const R = G.ramps; for (let i = 0; i < R.length; i += 9) {
    const s = { cx: R[i] + ox, cz: R[i + 1] + oz, ux: R[i + 2], uz: R[i + 3], hx: R[i + 4], hz: R[i + 5], y: R[i + 6], gx: R[i + 7], gz: R[i + 8] }; surfs.push(s);
    const gl = Math.hypot(s.gx, s.gz); if (gl < 0.3) continue; const dx = s.gx / gl, dz = s.gz / gl, run = Math.abs(dx * s.ux + dz * s.uz) > 0.5 ? s.hx : s.hz, bi = bAt(s.cx, s.cz);
    if (bi >= 0) B[bi].stairs.push({ bx: s.cx - dx * run, bz: s.cz - dz * run, by: s.y - gl * run, tx: s.cx + dx * run, tz: s.cz + dz * run, ty: s.y + gl * run, dx, dz });
  }
  // doors: the kit's swinging leaves
  const doors = [], doorIdx = new Map(), nS0 = surfs.length;
  // a floor at the level y, or a stair flight between 3 m under y and just over it, at (x, z) (not a door's step ramp, not paving below)
  const surfNear = (x, z, y) => { for (let i = 0; i < nS0; i++) { const f = surfs[i], dx = x - f.cx, dz = z - f.cz, lx = dx * f.ux + dz * f.uz, lz = -dx * f.uz + dz * f.ux; if (Math.abs(lx) > f.hx || Math.abs(lz) > f.hz) continue; const h = f.y + dx * f.gx + dz * f.gz; if (h > (f.gx || f.gz ? y - 3 : y - 0.35) && h < y + 0.35) return true; } return false; };
  for (const l of parts.leaves) {
    const look = l.name.split('_')[1], kind = DOOR_KIND[look] ?? 0, x = l.p[0] + ox, z = l.p[2] + oz, c = Math.cos(l.yaw), s = Math.sin(l.yaw);
    const d = { id: l.id, x, z, ex: x + c * l.w, ez: z - s * l.w, w: l.w, h: 2.1, y: l.p[1], kind, nx: s, nz: c, leaf: l, hp: DOOR_HP[kind], parent: -1, wk: -1, sx: x, sz: z };
    d.cx = (d.x + d.ex) / 2; d.cz = (d.z + d.ez) / 2;
    const pi = l.parent ? doorIdx.get(l.parent) ?? -1 : -1;
    if (pi >= 0) {                                                     // a wicket in a gate leaf: locked like the leaf; the leaf's planks cover it
      const p = doors[pi]; d.parent = pi; p.wk = doors.length; p.sx = d.ex; p.sz = d.ez;   // the leaf's own segment starts past the wicket
      d.outside = p.outside; d.locked = p.locked; d.bars0 = 0; doorIdx.set(l.id, doors.length);
      const bi = B.findIndex((b) => b.doors.includes(pi)); if (bi >= 0) B[bi].doors.push(doors.length);
      doors.push(d); continue;
    }
    doorIdx.set(l.id, doors.length);
    let fwd = bAt(d.cx + s * 0.9, d.cz + c * 0.9), back = bAt(d.cx - s * 0.9, d.cz - c * 0.9);
    if (fwd >= 0 && back >= 0) {                                       // both sides in a building's 1.5 m cells (a facade door the cells reach past):
      const nf = !surfNear(d.cx + s * 0.9, d.cz + c * 0.9, d.y), nb = !surfNear(d.cx - s * 0.9, d.cz - c * 0.9, d.y);   // the side with no floor is outdoors
      if (nf && !nb) fwd = -1; else if (nb && !nf) back = -1;          // (its entrance steps had no ramp: they could not be walked up)
    }
    d.outside = fwd < 0 || back < 0;
    d.locked = d.outside && kind !== 1 && (hash2(Math.round(x * 10), Math.round(z * 10), seed || 1) % 100) < 30 ? 1 : 0;
    let bi = bAt(d.cx - s * 0.5, d.cz - c * 0.5); if (bi < 0) bi = bAt(d.cx + s * 0.5, d.cz + c * 0.5);
    d.bars0 = 0;
    if (bi >= 0 && B[bi].barred && l.out) {                            // a barricaded home's outer doors: locked, the house door planked, the gate half the time
      const r = hash2(Math.round(x * 10) + 31, Math.round(z * 10), seed || 1);
      d.locked = 1; d.bars0 = kind >= GATE_KIND0 ? (r % 2 ? 2 : 0) : 2 + (r % 2);
    }
    if (d.outside) {                                                   // steps outside a raised ground floor: a ramp from the threshold to the terrain
      const sgn = fwd < 0 ? 1 : -1, gy = ground(d.cx + s * sgn * 1.8, d.cz + c * sgn * 1.8);
      if (d.y - gy > 0.15 && d.y - gy < 2.5) { const L = 1.7, k = (d.y - gy) / L; surfs.push({ cx: d.cx + s * sgn * (L / 2 + 0.12), cz: d.cz + c * sgn * (L / 2 + 0.12), ux: c, uz: -s, hx: d.w / 2 + 0.35, hz: L / 2, y: (d.y + gy) / 2, gx: -s * sgn * k, gz: -c * sgn * k }); }
    }
    if (bi >= 0) B[bi].doors.push(doors.length);
    doors.push(d);
  }
  // windows
  const wins = [];
  for (const r of parts.windows) {
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw), x = r.p[0] + ox, z = r.p[2] + oz;
    let bi = bAt(x - s * 0.5, z - c * 0.5); if (bi < 0) bi = bAt(x + s * 0.5, z + c * 0.5); if (bi >= 0) B[bi].wins.push(wins.length);
    // lock: how the window opens. 0 easily, 1 stiff (each try may fail), 2 shut fast (painted, screwed or locked: smash it).
    // A building whose outside doors are locked has most of its windows shut too.
    const shutB = bi >= 0 && B[bi].doors.some((di) => doors[di].locked), roll = hash2(Math.round(x * 10) + 7919, Math.round(z * 10), seed || 1) % 100;
    const lock = shutB ? (roll < 80 ? 2 : roll < 92 ? 1 : 0) : (roll < 15 ? 2 : roll < 45 ? 1 : 0);
    const bars0 = bi >= 0 && B[bi].barred && !r.grille && r.p[1] - r.h / 2 < B[bi].base + 2.5 ? 2 + (roll % 2) : 0;   // ground-floor windows of a barricaded home
    wins.push({ id: r.id, x, z, y0: r.p[1] - r.h / 2, y1: r.p[1] + r.h / 2, w: r.w, nx: s, nz: c, broken: !!r.broken, lock, grille: !!r.grille, rec: r, bars0 });
  }
  // containers + furniture collision
  const furn = [];
  for (const f of G.furniture) {
    const fp = FURN[f.n]; if (!fp) continue; const x = f.p[0] + ox, z = f.p[2] + oz, y = f.p[1], b = bAt(x, z);
    const ty = containerType(f.n, b >= 0 ? B[b].kindName : null);
    if (ty) furn.push({ id: f.id, t: ty, x, z, y, a: f.yaw, b, n: f.n });
    if (/carpet/.test(f.n) || /\bflat\b/.test(fp[3] || '')) continue;                   // carpets and low camp things (furniture.js 'flat'): stepped over
    const [w, dd, h] = fp, r = Math.min(w, dd) / 2, half = Math.max(0, Math.max(w, dd) / 2 - r), c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const along = w >= dd ? [c, -s] : [s, c];
    const fs = seg(x - along[0] * half, z - along[1] * half, x + along[0] * half, z + along[1] * half, y, y + Math.max(0.4, h), SEG.FURN, Math.max(0.12, r - 0.02), h > 1.2 ? 3 : 1, Math.max(0.12, r - 0.02)); fs.pid = f.id; segs.push(fs);   // pid: players can dismantle it (public/src/build.js)
  }
  const BI = G.bins || []; for (let i = 0; i < BI.length; i += 3) {
    const x = BI[i] + ox, z = BI[i + 1] + oz, y = ground(x, z); furn.push({ id: 'bin' + Math.round(x) + '_' + Math.round(z), t: 'dumpster', x, z, y, a: BI[i + 2], b: -1 });
    segs.push(seg(x - 0.35, z, x + 0.35, z, y, y + 1.3, SEG.FURN, 0.5, 1, 0.5));
  }
  // trunks and posts stand on the ground: they do not reach down into basements, tunnels and stations under them
  const CO = G.cols || []; for (let i = 0; i < CO.length; i += 3) { const r = CO[i + 2], x = CO[i] + ox, z = CO[i + 1] + oz, gy = ground(x, z); segs.push(seg(x, z, x, z, gy - 1.5, gy + 8, SEG.ROUND, r, r > 0.22 ? 5 : 1, r)); }
  // spawn points, cars, water, streets
  const zout = []; for (let i = 0; i < (G.zout || []).length; i += 2) zout.push(G.zout[i] + ox, G.zout[i + 1] + oz);
  const zin = []; for (let i = 0; i < (G.zin || []).length; i += 3) zin.push(G.zin[i] + ox, G.zin[i + 1] + oz, G.zin[i + 2]);
  const cars = []; for (let i = 0; i < (G.cars || []).length; i += 4) cars.push(G.cars[i] + ox, G.cars[i + 1] + oz, G.cars[i + 2], G.cars[i + 3]);
  const water = (G.water || []).map((p) => p.map((v, i) => v + (i % 2 ? oz : ox)));
  const streets = (G.streets || []).map((st) => ({ n: st.n, pts: st.pts.map((v, i) => v + (i % 2 ? oz : ox)) }));
  const switches = (parts.switches || []).map((w) => ({ ...w, x: w.p[0] + ox, y: w.p[1], z: w.p[2] + oz }));
  // ladders and lifts of set pieces (the TV tower): world metres, y absolute
  const links = (G.links || []).map((l) => ({ id: l.id, type: l.type, a: [l.a[0] + ox, l.a[1], l.a[2] + oz], b: [l.b[0] + ox, l.b[1], l.b[2] + oz], stops: l.stops, power: l.power }));
  const zmet = []; for (let i = 0; i < (G.zmet || []).length; i += 4) zmet.push(G.zmet[i] + ox, G.zmet[i + 1], G.zmet[i + 2] + oz, G.zmet[i + 3]);   // metro spawn points (first population only)
  // the quarantine line: one solid segment per slab (to the top of the razor wire), a post per floodlight mast
  const qwall = boundary ? quarantineLine(boundary, tx, tz, ground) : { slabs: [], masts: [] };
  for (let i = 0, Q = qwall.slabs; i < Q.length; i += 4) {
    const c = Math.cos(Q[i + 3]) * Q_STEP / 2, s = Math.sin(Q[i + 3]) * Q_STEP / 2;
    segs.push(seg(Q[i] - c, Q[i + 2] + s, Q[i] + c, Q[i + 2] - s, Q[i + 1] - 0.25, Q[i + 1] + 3.7, SEG.WALL, 0, 7, 0.15));
  }
  for (let i = 0, Q = qwall.masts; i < Q.length; i += 4) segs.push(seg(Q[i], Q[i + 2], Q[i], Q[i + 2], Q[i + 1], Q[i + 1] + 8.4, SEG.ROUND, 0.2, 5, 0.2));
  // metro rooms players build in (fam_metro.js Phys.space): their grid origin to world metres
  const spaces = (G.spaces || []).map((s) => ({ ...s, x: s.x + ox, z: s.z + oz }));
  const nobuild = (G.nobuild || []).map((s) => ({ ...s, x: s.x + ox, z: s.z + oz }));   // boxes nothing is built in (parked trains)
  const out = { buildings: B, segs, surfs, doors, wins, furn, zout, zin, cars, water, streets, pop: G.pop || 0, switches, links, zmet, qwall, spaces, nobuild,
    holes: G.holes || [] };   // holes in the terrain (stair openings, metro entrance pits): [cx, cz, ux, uz, hx, hz] * n, world metres
  specialCars(out, tx, tz, ground);                                    // ambulances, fire engines, National Guard: after the ordinary cars
  out.zev = []; out.scene = eventScene(out, tx, tz, ground);           // now and then a scene: service vehicles and uniformed infected (events.js)
  return out;
}

// The quarantine line along the boundary ring (flat [x, z, ...]): precast slabs every Q_STEP m along each edge (kit part
// street_quarantine_wall, which runs along its +x) and a floodlight mast (street_quarantine_mast) every Q_MAST_EVERY slabs, set
// Q_MAST_IN m inside. Returns what lies in tile tx, tz (a slab by its centre), y on that tile's ground: a slab stands on the lowest
// ground under it (its foot is buried, so on a slope it sinks a little at the high end instead of floating at the low one).
// The last slab of an edge may run past the corner a little; the next edge's first slab meets it there (no gap).
export const Q_STEP = 3.0, Q_MAST_EVERY = 18, Q_MAST_IN = 1.4;
export function quarantineLine(b, tx, tz, ground) {
  const n = b.length / 2, x0t = tx * TILE, z0t = tz * TILE, M = 4, slabs = [], masts = []; let k = 0;
  const inTile = (x, z) => x >= x0t && x < x0t + TILE && z >= z0t && z < z0t + TILE;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x0 = b[i * 2], z0 = b[i * 2 + 1], x1 = b[j * 2], z1 = b[j * 2 + 1], len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.5) continue;
    const cnt = Math.ceil((len - 0.3) / Q_STEP);                                               // slabs on this edge
    if (Math.max(x0, x1) + M < x0t || Math.min(x0, x1) - M > x0t + TILE || Math.max(z0, z1) + M < z0t || Math.min(z0, z1) - M > z0t + TILE) { k += cnt; continue; }
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len, yaw = Math.atan2(-uz, ux);             // instances turn +x to (cos yaw, -sin yaw)
    let inX = -uz, inZ = ux;                                                                  // inward normal: the side that is inside the city
    if (!pointInPoly((x0 + x1) / 2 + inX * 4, (z0 + z1) / 2 + inZ * 4, b)) { inX = -inX; inZ = -inZ; }
    for (let m = 0; m < cnt; m++, k++) {
      const sd = Q_STEP / 2 + m * Q_STEP, x = x0 + ux * sd, z = z0 + uz * sd, h = Q_STEP / 2;
      if (inTile(x, z)) slabs.push(x, Math.min(ground(x, z), ground(x - ux * h, z - uz * h), ground(x + ux * h, z + uz * h)), z, yaw);
      if (k % Q_MAST_EVERY === Q_MAST_EVERY / 2) { const mx = x + inX * Q_MAST_IN, mz = z + inZ * Q_MAST_IN; if (inTile(mx, mz)) masts.push(mx, ground(mx, mz), mz, Math.atan2(inX, inZ) + Math.PI); }
    }
  }
  return { slabs, masts };
}

// A compact, order-independent fingerprint of derived data (ids and rounded geometry), for the determinism test.
export function fingerprint(D) {
  const r = (v) => Math.round(v * 100);
  return {
    buildings: D.buildings.map((b) => `${b.id}:${r(b.cx)},${r(b.cz)}:${b.doors.length}/${b.wins.length}/${b.stairs.length}`).sort(),
    doors: D.doors.map((d) => `${d.id}:${r(d.x)},${r(d.z)},${r(d.y)}:${d.kind}${d.locked}${d.outside ? 'o' : ''}${d.bars0 ? 'b' + d.bars0 : ''}${d.parent >= 0 ? 'p' + D.doors[d.parent].id : ''}`).sort(),
    wins: D.wins.map((w) => `${w.id}:${r(w.x)},${r(w.z)},${r(w.y0)}:${w.lock ?? ''}${w.grille ? 'g' : ''}${w.bars0 ? 'b' + w.bars0 : ''}`).sort(),
    furn: D.furn.map((f) => `${f.id}:${f.t}`).sort(),
    segs: D.segs.length, surfs: D.surfs.length,
    segSum: D.segs.reduce((a, s) => a + r(s.x0) + r(s.z1) * 3 + r(s.y0 > -1e8 ? s.y0 : 0) * 7, 0) % 1e9,
    zin: D.zin.length, zout: D.zout.length, cars: D.cars.length,
  };
}
