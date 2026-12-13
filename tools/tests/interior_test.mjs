// Interiors are playable: node tools/tests/interior_test.mjs [tiles...]
// Independent of the placer's own walk test. For real buildings from the map, every furnished level is checked for:
//   - every item inside its room (footprint inside the room's cells, clear of the wall faces)
//   - no two items overlapping (carpets excepted), nothing on stair cells (carpets neither), basement flights land on floor
//   - every doorway of every room reachable from every other doorway with a 0.6 m body (0.1 m grid)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadAll, pickGenerator, GENERATORS } from '../../public/src/kit/load.js';
import { levelRooms, PIECES, CELL, WT, stairCells as flightLen } from '../../public/src/kit/grid.js';
import { furnishLevel } from '../../public/src/kit/furnish.js';
import { maybeBasement } from '../../public/src/kit/grid_base.js';
import { allLevels } from '../../public/src/kit/grid.js';
import { FURN } from '../../public/src/kit/furniture.js';
await loadAll();
const meta = JSON.parse(fs.readFileSync(new URL('../../public/world/meta.json', import.meta.url)));
const tiles = process.argv.slice(2).length ? process.argv.slice(2).map((s) => s.split(',').map(Number)) : [[2, -5], [-32, 20], [10, 7], [-16, -10], [1, 6]];
const STEP = 0.1, BODY = 0.3;
let buildings = 0, levels = 0, items = 0, rooms = 0, basements = 0, fireBoards = 0; const fbKinds = {};
const fp = (f) => { const [w, d] = FURN[f.n]; const rot = Math.abs(Math.sin(f.yaw)) > 0.5; return [f.x - (rot ? d : w) / 2, f.z - (rot ? w : d) / 2, f.x + (rot ? d : w) / 2, f.z + (rot ? w : d) / 2]; };
function check(bp, label) {
  buildings++;
  if (maybeBasement(bp, bp.use)) basements++;
  const LVA = allLevels(bp);
  for (let k = 0; k < LVA.length; k++) {
    const rm = levelRooms(bp, k), list = furnishLevel(bp, k, 0, rm, PIECES, flightLen); levels++; items += list.length;
    const nx = bp.nx, L = LVA[k];
    const roomOf = (x, z) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); return i >= 0 && j >= 0 && i < nx && j < bp.nz ? rm.id[i + j * nx] : -1; };
    const stairCells = new Set(); for (const [S, sh] of [[L.stairs || [], L.h], [k ? LVA[k - 1].stairs || [] : [], k ? LVA[k - 1].h : 3]]) for (const [si, sj, dir, n] of S) for (let d = 0; d < (n || flightLen(sh)); d++) stairCells.add((si + (dir === 0 ? d : dir === 2 ? -d : 0)) + ',' + (sj + (dir === 1 ? d : dir === 3 ? -d : 0)));
    const boxes = list.filter((f) => !/carpet/.test(f.n)).map(fp);
    // 0. carpets never lie over a stair opening or under a flight; a basement flight has a landing at its foot (not the end wall)
    for (const f of list) { if (!/carpet/.test(f.n)) continue; const [x0, z0, x1, z1] = fp(f);
      for (let i = Math.floor(x0 / CELL); i <= Math.floor((x1 - 1e-6) / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor((z1 - 1e-6) / CELL); j++) assert.ok(!stairCells.has(i + ',' + j), `${label} L${k} ${f.n}: carpet over a stair`); }
    if (L.basement) for (const [si, sj, dir] of L.stairs || []) { const i = si - (dir === 0 ? 1 : dir === 2 ? -1 : 0), j = sj - (dir === 1 ? 1 : dir === 3 ? -1 : 0);
      assert.ok(i >= 0 && j >= 0 && i < nx && j < bp.nz && L.floor[i + j * nx], `${label} basement flight ends at a wall (no landing at its foot)`); }
    // 1. inside one room, clear of wall faces (sample the footprint)
    for (const f of list) { if (/carpet/.test(f.n)) continue; const [x0, z0, x1, z1] = fp(f); const r = roomOf(f.x, f.z);
      for (let x = x0 + 0.01; x <= x1; x += Math.max(0.05, (x1 - x0 - 0.02) / 4)) for (let z = z0 + 0.01; z <= z1; z += Math.max(0.05, (z1 - z0 - 0.02) / 4)) {
        assert.equal(roomOf(x, z), r, `${label} L${k} ${f.n}: footprint leaves its room`);
        const i = Math.floor(x / CELL), j = Math.floor(z / CELL); assert.ok(!stairCells.has(i + ',' + j), `${label} L${k} ${f.n}: stands on a stair`);
      }
    }
    // 1b. corridors (no cell with room on all four sides) hold no desks, beds, tables or shelving
    for (const f of list) { if (!/school_desk|desk|bed|table|gondola|rack|sufa/.test(f.n)) continue; const ri = roomOf(f.x, f.z); const room = rm.rooms[ri]; if (!room) continue;
      const has = (i, j) => i >= 0 && j >= 0 && i < nx && j < bp.nz && rm.id[i + j * nx] === ri;
      const core = room.cells.some((c) => { const i = c % nx, j = (c - i) / nx; return has(i + 1, j) && has(i - 1, j) && has(i, j + 1) && has(i, j - 1); });
      if (core || bp.use.struct === 'INDUSTRIAL') continue;
      let doors = 0; for (const c of room.cells) { const i = c % nx, j = (c - i) / nx;
        for (const [ax, ei, ej, oi, oj] of [[0, i, j, i, j - 1], [0, i, j + 1, i, j + 1], [1, i, j, i - 1, j], [1, i + 1, j, i + 1, j]]) { if (has(oi, oj)) continue;
          if (L.walls.some((w) => w[2] === ax && w[0] === ei && w[1] === ej && PIECES[w[4]] && PIECES[w[4]].open === 'door')) doors++; } }
      assert.ok(doors < 2 || room.cells.length < 4, `${label} L${k} ${f.n} in a corridor`);
      assert.ok(!/school_desk|hospital_bed/.test(f.n), `${label} L${k} ${f.n} in a narrow room`); }
    // 1c. no interior wall between the cells of one entrance
    for (const [i, j, axis, face, piece] of L.walls) { const P = PIECES[piece]; if (!P || face === 0 || P.open !== 'door') continue;
      const nn = Math.max(1, P.cells || 1); for (let t = 0; t < nn - 1; t++) { const ei = axis ? i : i + t, ej = axis ? j + t : j;   // vertices inside one multi-cell entrance
        const vi = axis ? ei : ei + 1, vj = axis ? ej + 1 : ej; const perp = axis ? 0 : 1;
        const inward = L.walls.some((w) => w[3] === 0 && w[2] === perp && PIECES[w[4]] && !PIECES[w[4]].open && ((perp === 1 && w[0] === vi && (w[1] === vj || w[1] === vj - 1)) || (perp === 0 && w[1] === vj && (w[0] === vi || w[0] === vi - 1))));
        assert.ok(!inward, `${label} L${k}: a wall meets the middle of entrance ${piece}`); } }
    // 1d. fire boards (furnish.js fireBoardRooms): ground floor only, back on a solid wall piece (no window, door or opening behind or
    //     beside it), clear of every doorway apron (1.1 m in front of a door)
    for (const f of list) { if (f.n !== 'fireboard') continue; fireBoards++; fbKinds[bp.use.kind] = (fbKinds[bp.use.kind] || 0) + 1;
      assert.equal(k, bp.basement ? 1 : 0, `${label} L${k}: fire board off the ground floor`);
      const bx = f.x - Math.sin(f.yaw) * (FURN.fireboard[1] / 2 + WT / 2 + 0.02), bz = f.z - Math.cos(f.yaw) * (FURN.fireboard[1] / 2 + WT / 2 + 0.02), ax = Math.abs(Math.cos(f.yaw)) > 0.5 ? 0 : 1;   // the wall line behind it
      for (let t = -0.9; t <= 0.9; t += 0.3) { const x = bx + (ax === 0 ? t : 0), z = bz + (ax === 1 ? t : 0), ei = Math.round(x / CELL), ej = Math.round(z / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
        const w = L.walls.find((q) => q[2] === ax && (ax === 0 ? q[1] === ej && ci >= q[0] && ci < q[0] + Math.max(1, (PIECES[q[4]] || {}).cells || 1) : q[0] === ei && cj >= q[1] && cj < q[1] + Math.max(1, (PIECES[q[4]] || {}).cells || 1)));
        assert.ok(w && PIECES[w[4]] && !PIECES[w[4]].open && PIECES[w[4]].blocks !== false, `${label}: fire board not against a solid wall (${w ? w[4] : 'none'})`); }
      for (const w of L.walls) { const P = PIECES[w[4]]; if (!P || (P.open !== 'door' && P.open !== 'opening')) continue; const [i, j, axis] = w, n = Math.max(1, P.cells || 1);
        const cx = axis === 0 ? (i + n / 2) * CELL : i * CELL, cz = axis === 0 ? j * CELL : (j + n / 2) * CELL, hw = n * CELL / 2;
        const [x0, z0, x1, z1] = fp(f), ex0 = cx - (axis === 0 ? hw : 1.1), ex1 = cx + (axis === 0 ? hw : 1.1), ez0 = cz - (axis === 1 ? hw : 1.1), ez1 = cz + (axis === 1 ? hw : 1.1);
        assert.ok(x1 <= ex0 + 0.02 || x0 >= ex1 - 0.02 || z1 <= ez0 + 0.02 || z0 >= ez1 - 0.02, `${label}: fire board in front of door ${w[4]} board ${[x0, z0, x1, z1].map((v) => v.toFixed(2))} door ${[ex0, ez0, ex1, ez1].map((v) => v.toFixed(2))} n ${n}`); } }
    // 2. no overlaps
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) { const A = boxes[a], B = boxes[b];
      assert.ok(A[2] <= B[0] + 0.02 || B[2] <= A[0] + 0.02 || A[3] <= B[1] + 0.02 || B[3] <= A[1] + 0.02, `${label} L${k}: furniture overlaps`); }
    // 3. doorways connected per room (only rooms the placer furnished)
    const furnished = new Set(list.map((f) => roomOf(f.x, f.z)));
    for (const ri of furnished) {
      if (ri < 0) continue; rooms++;
      const room = rm.rooms[ri]; let i0 = 1e9, j0 = 1e9, i1 = -1, j1 = -1; for (const c of room.cells) { const i = c % nx, j = (c - i) / nx; i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i); j1 = Math.max(j1, j); }
      const X0 = i0 * CELL, Z0 = j0 * CELL, W = Math.round((i1 - i0 + 1) * CELL / STEP), H = Math.round((j1 - j0 + 1) * CELL / STEP);
      const free = new Uint8Array(W * H);
      const innerWalls = []; for (const w of L.walls) { const [i, j, axis, face, piece] = w; const P = PIECES[piece]; if (!P || P.open || P.blocks === false) continue; const n = Math.max(1, P.cells || 1);
        for (let t = 0; t < n; t++) { const ei = axis ? i : i + t, ej = axis ? j + t : j, A = axis === 0 ? [ei, ej - 1] : [ei - 1, ej];
          const inR = (a, b) => a >= 0 && b >= 0 && a < nx && b < bp.nz && rm.id[a + b * nx] === ri; if (inR(A[0], A[1]) && inR(ei, ej)) innerWalls.push([axis, ei * CELL, ej * CELL]); } }
      for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) { const x = X0 + (a + 0.5) * STEP, z = Z0 + (b + 0.5) * STEP; if (roomOf(x, z) !== ri) continue;
        // keep the body off wall faces: points within WT/2 + BODY of a cell edge that has a wall are blocked
        const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), fx = x - ci * CELL, fz = z - cj * CELL, m = WT / 2 + BODY - 0.05;
        const wallAt = (di, dj) => roomOf(x + di * CELL, z + dj * CELL) !== ri;
        if ((fx < m && wallAt(-1, 0)) || (fx > CELL - m && wallAt(1, 0)) || (fz < m && wallAt(0, -1)) || (fz > CELL - m && wallAt(0, 1))) continue;
        if (false) {}
        let hit = innerWalls.some(([ax, ex, ez]) => ax === 0 ? Math.abs(z - ez) < WT / 2 + BODY - 0.05 && x > ex - 0.05 && x < ex + CELL + 0.05 : Math.abs(x - ex) < WT / 2 + BODY - 0.05 && z > ez - 0.05 && z < ez + CELL + 0.05);
        for (const B of boxes) if (x > B[0] - BODY + 0.05 && x < B[2] + BODY - 0.05 && z > B[1] - BODY + 0.05 && z < B[3] + BODY - 0.05) { hit = true; break; }
        if (!hit) free[a + b * W] = 1; }
      // doorway points: centre of each door / opening edge of the room, 0.45 m inside
      const pts = [];
      for (const w of L.walls) { const [i, j, axis, face, piece] = w; const P = PIECES[piece]; if (!P || (P.open !== 'door' && P.open !== 'opening')) continue;
        const cx = axis === 0 ? (i + 0.5) * CELL : i * CELL, cz = axis === 0 ? j * CELL : (j + 0.5) * CELL;
        for (const s of [-1, 1]) { const px = cx + (axis === 1 ? s * 0.45 : 0), pz = cz + (axis === 0 ? s * 0.45 : 0); if (roomOf(px, pz) === ri) pts.push([px, pz, piece]); } }
      if (pts.length < 2) continue;
      const idx = ([x, z]) => Math.floor((x - X0) / STEP) + Math.floor((z - Z0) / STEP) * W;
      const seen = new Uint8Array(W * H); const s0 = idx(pts[0]); assert.ok(free[s0], `${label} L${k} room ${ri}: doorway blocked (${pts[0][2]})`);
      const q = [s0]; seen[s0] = 1; while (q.length) { const c = q.pop(), a = c % W, b = (c - a) / W; for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = a + da, y = b + db; if (x < 0 || y < 0 || x >= W || y >= H) continue; const d = x + y * W; if (free[d] && !seen[d]) { seen[d] = 1; q.push(d); } } }
      for (const p of pts) assert.ok(seen[idx(p)], `${label} L${k} room ${ri}: doorway ${p[2]} cut off by furniture`);
    }
  }
}
for (const [tx, tz] of tiles) {
  const j = JSON.parse(fs.readFileSync(new URL(`../../public/world/tiles/${tx}_${tz}.json`, import.meta.url)));
  (j.b || []).forEach((r, bi) => {
    const [x, z, y, a, nx, nz, lv, seed, flags, kind, struct, runs] = r; const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
    const spec = { nx, nz, mask, levels: lv, kind: meta.kinds[kind], struct: meta.structs[struct], seed, shop: !!(flags & 1) };
    let bp = null; try { bp = pickGenerator(spec); } catch (e) { bp = GENERATORS.generic.gen(spec); } if (!bp) return;
    bp.use = { kind: spec.kind, struct: spec.struct, shop: spec.shop }; check(bp, `${tx},${tz} b${bi} ${spec.kind}/${spec.struct}`);
  });
  (j.hp || []).slice(0, 60).forEach((r, pi) => {
    const [ai, , , , , W, D, seed, flags, verge] = r; const p = { arch: meta.archetypes[ai], W: W / 10, D: D / 10, seed, left: !!(flags & 1), right: !!(flags & 2), rear: !!(flags & 4), narrow: !!(flags & 8), gas: (flags >> 4) & 3, verge: verge / 10 };
    const bp = GENERATORS.plot.gen({ struct: 'PLOT', kind: 'HOUSE', nx: 8, nz: 12, mask: new Uint8Array(96).fill(1), levels: 1, seed, plot: p }); bp.use = { kind: 'HOUSE', struct: 'PLOT' }; check(bp, `${tx},${tz} plot${pi} ${p.arch}`);
  });
}
console.log(`interiors: all passed (${buildings} buildings, ${basements} basements, ${levels} levels, ${rooms} rooms with doorways checked, ${items} items, fire boards ${fireBoards} ${JSON.stringify(fbKinds)})`);
