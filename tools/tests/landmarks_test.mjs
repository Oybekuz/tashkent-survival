// Landmark models (public/src/kit/fam_landmark.js): every landmark generates for its real map record (read from public/world/tiles),
// stays inside its mask, keeps its triangle budgets, its collision is sane, its doors are reachable and its ground floor can be
// walked from outside.   node tools/tests/landmarks_test.mjs [key,key...]
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { loadAll, assemble, pickGenerator, getPart } from '../../public/src/kit/load.js';
import { G } from '../../public/src/kit/geo.js';
import { blueprintPhysics, CELL } from '../../public/src/kit/grid.js';
import { LANDMARKS, LM_DATA } from '../../public/src/kit/fam_landmark.js';

const failed = await loadAll((m) => console.error('LOAD:', m));
assert.equal(failed.length, 0, 'All kit files should load cleanly');
const only = process.argv[2] ? process.argv[2].split(',') : null;
// budgets: [exterior lod 0, lod 1, lod 2] triangles (the generic families drew these records with 100 k - 800 k at lod 0)
const BUDGET = { default: [160000, 30000, 6000] };

const tdir = fileURLToPath(new URL('../../public/world/tiles/', import.meta.url));
if (!fs.existsSync(tdir + '../meta.json')) { console.log('no world in public/world: skipped'); process.exit(0); }
const meta = JSON.parse(fs.readFileSync(tdir + '../meta.json', 'utf8'));

function tris(g, label) {
  const part = g.part();
  for (const [mat, m] of Object.entries(part.meshes)) { for (let i = 0; i < m.pos.length; i++) if (!Number.isFinite(m.pos[i])) throw new Error(`NaN vertex in ${label} ${mat}`); }
  return part;
}
// every vertex of the drawing over a mask cell, or within `tol` metres of one (walls stand on the mask's edges)
function insideMask(part, spec, tol, label) {
  const { nx, nz, mask } = spec, at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[i + j * nx];
  let bad = 0, worst = null;
  for (const [mat, m] of Object.entries(part.meshes)) for (let v = 0; v < m.pos.length; v += 3) {
    const x = m.pos[v], z = m.pos[v + 2], i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    if (at(i, j)) continue;
    let ok = false; for (let a = i - 1; a <= i + 1 && !ok; a++) for (let b = j - 1; b <= j + 1 && !ok; b++) if (at(a, b)) { const dx = Math.max(a * CELL - x, 0, x - (a + 1) * CELL), dz = Math.max(b * CELL - z, 0, z - (b + 1) * CELL); if (Math.hypot(dx, dz) <= tol) ok = true; }
    if (!ok) { bad++; if (!worst) worst = `${mat} (${x.toFixed(2)}, ${m.pos[v + 1].toFixed(2)}, ${z.toFixed(2)})`; }
  }
  assert.equal(bad, 0, `${label}: ${bad} vertices outside the mask, first ${worst}`);
}
// walking on a 0.25 m raster round the building: blocked within 0.3 m of a wall segment (grid walls of the ground floor and the
// landmark's own collision) up to 1.8 m; start outside, every exterior door and every ground-floor cell must be reached
function walkCheck(bp, spec, label) {
  const P = blueprintPhysics(bp), segs = []; const y0 = P.levels[bp.basement ? 1 : 0][0];
  for (let i = 0; i < P.segs.length; i += 7) { const s = P.segs.slice(i, i + 7); if (s[4] <= y0 + 1.0 && s[5] > y0 + 0.4) segs.push(s); }
  const T = bp.towerPhysics; if (T) for (let i = 0; i < T.segs.length; i += 7) { const s = T.segs.slice(i, i + 7); if (s[4] < 1.8 && s[5] > 0.4) segs.push(s); }
  const S = 0.25, M = 6, W = Math.ceil((spec.nx * CELL + 2 * M) / S), H = Math.ceil((spec.nz * CELL + 2 * M) / S), blk = new Uint8Array(W * H);
  const cell = (x, z) => [Math.floor((x + M) / S), Math.floor((z + M) / S)];
  for (const s of segs) { const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / 0.1));
    for (let t = 0; t <= n; t++) { const x = s[0] + (s[2] - s[0]) * t / n, z = s[1] + (s[3] - s[1]) * t / n, [ci, cj] = cell(x, z);
      for (let b = cj - 2; b <= cj + 2; b++) for (let a = ci - 2; a <= ci + 2; a++) if (a >= 0 && b >= 0 && a < W && b < H && Math.hypot((a + 0.5) * S - M - x, (b + 0.5) * S - M - z) < 0.32) blk[a + b * W] = 1; } }
  const seen = new Uint8Array(W * H), q = [0]; seen[0] = 1;
  while (q.length) { const c = q.pop(), a = c % W, b = (c - a) / W; for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = a + da, y = b + db; if (x < 0 || y < 0 || x >= W || y >= H) continue; const d = x + y * W; if (!blk[d] && !seen[d]) { seen[d] = 1; q.push(d); } } }
  const reached = (x, z) => { const [a, b] = cell(x, z); for (let bb = b - 1; bb <= b + 1; bb++) for (let aa = a - 1; aa <= a + 1; aa++) if (seen[aa + bb * W]) return true; return false; };
  const g = new G(), st = assemble(g, bp, 0, 'ext'), doors = st.doors.filter((d) => d[4] === (bp.basement ? 1 : 0));
  const ext = bp.levels[0].walls.filter((w) => w[3] !== 0 && /door/.test(w[4]));
  assert.ok(ext.length >= 1 || bp.openLandmark, `${label}: no outside door`);   // open landmarks (a colonnade): no walls, the floor only
  let lostDoor = 0; for (const w of ext) { const [i, j, ax, face] = w, cx = ax ? i * CELL : (i + 0.5) * CELL, cz = ax ? (j + 0.5) * CELL : j * CELL, ox = ax ? face * 0.8 : 0, oz = ax ? 0 : face * 0.8;
    if (!reached(cx + ox, cz + oz) || !reached(cx - ox, cz - oz)) lostDoor++; }
  assert.equal(lostDoor, 0, `${label}: ${lostDoor} of ${ext.length} outside doors cannot be reached from the street`);
  const fl = bp.levels[0].floor; let lost = 0, n = 0;
  for (let j = 0; j < spec.nz; j++) for (let i = 0; i < spec.nx; i++) if (fl[i + j * spec.nx]) { n++; if (!reached((i + 0.5) * CELL, (j + 0.5) * CELL)) lost++; }
  assert.ok(lost <= n * 0.01, `${label}: ${lost} of ${n} ground-floor cells cannot be walked to`);
  return { doors: ext.length, cells: n, lost, segs: T ? T.segs.length / 7 : 0 };
}

const found = {};
for (const f of fs.readdirSync(tdir)) {
  if (!f.endsWith('.json')) continue; const [tx, tz] = f.slice(0, -5).split('_').map(Number);
  if (!Object.values(LM_DATA).some((D) => D.tile[0] === tx && D.tile[1] === tz)) continue;
  const t = JSON.parse(fs.readFileSync(tdir + f, 'utf8'));
  (t.b || []).forEach((r, ri) => { if (r[12] && LANDMARKS[r[12]] && !(LM_DATA[r[12]].id && t.bi && t.bi[ri] !== LM_DATA[r[12]].id)) found[r[12]] = r;
    // a record that gets its key only with the next world build (LM_DATA.id): found by its map id, given the key here
    for (const [k, D] of Object.entries(LM_DATA)) if (D.id && t.bi && t.bi[ri] === D.id && D.tile[0] === tx && D.tile[1] === tz && !found[k]) { const c = r.slice(); c[12] = k; found[k] = c; } });
}
for (const key of Object.keys(LANDMARKS)) {
  if (only && !only.includes(key)) continue;
  const r = found[key]; assert.ok(r, `${key}: map record not found in tile ${LM_DATA[key].tile}`);
  const [, , , , nx, nz, levels, seed, flags, kind, struct, runs, lm] = r;
  const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
  const spec = { nx, nz, mask, levels, kind: meta.kinds[kind], struct: meta.structs[struct], seed, shop: !!(flags & 1), landmark: lm };
  const t0 = Date.now(), bp = pickGenerator(spec), ms = Date.now() - t0;
  assert.equal(bp.gen, 'lm_' + key, `${key}: answered by ${bp.gen}`);
  const B = BUDGET[key] || BUDGET.default, tr = [];
  for (let lod = 0; lod <= 2; lod++) { const g = new G(); assemble(g, bp, lod, lod ? 'all' : 'ext'); const p = tris(g, key + ' lod' + lod); tr.push(p.tris); insideMask(p, spec, 0.55, `${key} lod${lod}`); }
  const gi = new G(); assemble(gi, bp, 0, 'int'); const ti = tris(gi, key + ' int').tris;
  assert.ok(tr[0] <= B[0], `${key}: exterior lod0 ${tr[0]} over ${B[0]}`); assert.ok(tr[1] <= B[1], `${key}: lod1 ${tr[1]} over ${B[1]}`); assert.ok(tr[2] <= B[2], `${key}: lod2 ${tr[2]} over ${B[2]}`);
  assert.ok(tr[1] < tr[0] * 0.5, `${key}: lod1 should be well under lod0`);
  const w = walkCheck(bp, spec, key);
  const g0 = new G(), st = assemble(g0, bp, 0, 'ext'), furn = st.furniture.length;
  assert.ok(furn >= 5 || bp.openLandmark, `${key}: ground floor nearly empty (${furn} pieces of furniture)`);
  const part = getPart('lm_' + key, 0); assert.ok(part.tris > 0, `${key}: part lm_${key} draws nothing`);
  // determinism
  const again = pickGenerator(spec); for (let lod = 0; lod <= 2; lod++) assemble(new G(), again, lod, lod ? 'all' : 'ext'); assemble(new G(), again, 0, 'int'); assemble(new G(), again, 0, 'ext');   // the same steps as bp (assembling may open a door to a closed room)
  assert.equal(JSON.stringify(again.levels.map((L) => L.walls)), JSON.stringify(bp.levels.map((L) => L.walls)), `${key}: not deterministic`);
  console.log(`  ${key.padEnd(15)} ${nx}x${nz}  ext lod0 ${String(tr[0]).padStart(6)}  int ${String(ti).padStart(6)}  lod1 ${String(tr[1]).padStart(6)}  lod2 ${String(tr[2]).padStart(5)}  doors ${w.doors}  floor cells ${w.cells}  furniture ${furn}  collision segs ${w.segs}  ${ms} ms`);
}
// the Amir Temur statue (fam_statue.js): placed by the tile builder in its tile, budgets per lod, collision of the plinth
if (!only || only.includes('amir_timur')) {
  const { monumentTile, MONUMENTS, PLINTH } = await import('../../public/src/kit/fam_statue.js');
  const mo = MONUMENTS[0], tx = Math.floor(mo.x / 256), tz = Math.floor(mo.z / 256);
  const T = monumentTile(tx, tz, () => 10), none = monumentTile(tx + 1, tz, () => 10);
  assert.equal(T.draws.length, 1, 'statue: drawn once in its tile'); assert.equal(none.draws.length, 0, 'statue: not in other tiles');
  const B = [150000, 15000, 2000], tr = [];
  for (let lod = 0; lod <= 2; lod++) { const p = getPart(mo.part, lod); tr.push(p.tris); assert.ok(p.tris <= B[lod], `statue lod${lod}: ${p.tris} triangles > ${B[lod]}`); }
  assert.ok(tr[0] > 60000, 'statue lod0 should be detailed');
  // steps: a floor per step, each a small rise above the last; walls round the plinth body from the top step up past the horse
  const fl = []; for (let i = 0; i < T.phys.floors.length; i += 7) fl.push(T.phys.floors[i + 6] - 10);
  assert.deepEqual(fl.map((y) => +y.toFixed(2)), PLINTH.steps.map((s) => s[2]), 'statue: one floor per step');
  for (let i = 1; i < fl.length; i++) assert.ok(fl[i] - fl[i - 1] <= 0.25, 'statue: steps can be climbed');
  for (const [L, W] of PLINTH.steps) assert.ok(Math.min(L - PLINTH.L, W - PLINTH.W) / 2 >= 0.5, 'statue: every step is wide enough to stand on');
  const sg = T.phys.segs; let len = 0; for (let i = 0; i < sg.length; i += 7) { len += Math.hypot(sg[i + 2] - sg[i], sg[i + 3] - sg[i + 1]); assert.ok(sg[i + 4] - 10 <= fl[fl.length - 1] + 0.01 && sg[i + 5] - 10 >= PLINTH.slab + 7, 'statue: plinth walls from the top step past the horse'); }
  const perim = 2 * (PLINTH.L + PLINTH.W) - (8 - 2 * Math.PI) * PLINTH.r; assert.ok(Math.abs(len - perim) < 0.6, `statue: walls close round the plinth (${len.toFixed(1)} of ${perim.toFixed(1)} m)`);
  // walk round the plinth on the top step: every point 0.4 m outside the body is free of the walls
  const lx = mo.x - tx * 256, lz = mo.z - tz * 256, c = mo.dir[0] / Math.hypot(...mo.dir), s = -mo.dir[1] / Math.hypot(...mo.dir);
  const dSeg = (px, pz, i) => { const ax = sg[i], az = sg[i + 1], bx = sg[i + 2], bz = sg[i + 3], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(ax + dx * t - px, az + dz * t - pz); };
  for (let a = 0; a < 64; a++) { const u = Math.cos(a / 64 * 2 * Math.PI), v = Math.sin(a / 64 * 2 * Math.PI), k = Math.min((PLINTH.L / 2 + 0.4) / Math.abs(u || 1e-9), (PLINTH.W / 2 + 0.4) / Math.abs(v || 1e-9));
    const x = lx + u * k * c + v * k * s, z = lz - u * k * s + v * k * c; let m = 1e9; for (let i = 0; i < sg.length; i += 7) m = Math.min(m, dSeg(x, z, i)); assert.ok(m > 0.25, 'statue: the top step is walkable round the plinth'); }
  console.log(`  amir_timur statue  lod0 ${tr[0]}  lod1 ${tr[1]}  lod2 ${tr[2]}  steps ${fl.length}  wall segs ${sg.length / 7}`);
}
console.log('All tests passed!');
