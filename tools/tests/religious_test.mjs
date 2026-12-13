// Places of worship (public/src/kit/fam_religious.js): pieces, generators on many footprints, walkability, stairs, budgets, and the real
// RELIGIOUS footprints of the map (read from public/world/tiles when present).   node tools/tests/religious_test.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { loadAll, GENERATORS, PIECES, STYLES, assemble, pickGenerator } from '../../public/src/kit/load.js';
import { G, RNG } from '../../public/src/kit/geo.js';
import { stairCells, allLevels } from '../../public/src/kit/grid.js';

const failed = await loadAll((m) => console.error('LOAD:', m));
assert.equal(failed.length, 0, 'All kit files should load cleanly');

// ---------------------------------------------------------------------------------------------- footprints
function makeMask(nx, nz, shape, seed = 1) {
  const m = new Uint8Array(nx * nz), a = Math.floor(nx / 3), b = Math.floor(nz / 2), R = RNG(seed);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let on = 1;
    if (shape === 'L') on = !(i >= a && j < b);
    else if (shape === 'U') on = !(i >= a && i < nx - a && j < b);                 // notch at the back
    else if (shape === 'Uf') on = !(i >= a && i < nx - a && j >= b);               // court open to the street
    else if (shape === 'T') on = j >= b || (i >= a && i < nx - a);
    else if (shape === 'H') on = i < a || i >= nx - a || (j >= Math.floor(nz / 3) && j < nz - Math.floor(nz / 3));
    else if (shape === 'O') on = i < 2 || j < 2 || i >= nx - 2 || j >= nz - 2;
    else if (shape === 'blob') { const dx = (i + 0.5) / nx - 0.5, dz = (j + 0.5) / nz - 0.5; on = dx * dx + dz * dz < 0.2 + 0.05 * Math.sin(i * 1.7 + j); }
    m[i + j * nx] = on ? 1 : 0;
  }
  if (shape === 'ragged') for (let n = 0; n < nx * nz / 6; n++) m[R.int(0, nx - 1) + R.int(0, nz - 1) * nx] = 0;
  return m;
}
const cellsOf = (m) => m.reduce((a, v) => a + (v ? 1 : 0), 0);

function tris(g, label) {
  const part = g.part();
  for (const [mat, m] of Object.entries(part.meshes)) {
    for (let i = 0; i < m.pos.length; i++) if (!Number.isFinite(m.pos[i])) throw new Error(`NaN/Inf vertex in ${label} mat=${mat}`);
    for (let i = 0; i < m.nor.length; i++) if (!Number.isFinite(m.nor[i])) throw new Error(`NaN/Inf normal in ${label} mat=${mat}`);
  }
  return part.tris;
}

// ---------------------------------------------------------------------------------------------- walkability
// Every floor cell of every level must be reachable on foot from outside the footprint: cells join across edges without a blocking
// wall (doors, openings, arches, low walls pass), the ground outside is one walkable area round the grid (courts included, behind
// their gates), and a stair flight joins its foot cell on its level to its arrival cell on the level above.
const passable = (P) => !P || P.open === 'door' || P.open === 'opening' || P.name === 'arch' || P.blocks === false;
function walk(bp, label) {
  const { nx, nz } = bp, LV = allLevels(bp), W = nx + 2, H = nz + 2;     // cells shifted by one: a ring of ground round the grid
  const id = (k, i, j) => k * W * H + (i + 1) + (j + 1) * W, seen = new Uint8Array(LV.length * W * H);
  const blocked = LV.map((L) => { const s = new Set(); for (const [i, j, ax, , p] of L.walls) { const P = PIECES[p]; if (passable(P)) continue; const n = Math.max(1, P.cells || 1); for (let t = 0; t < n; t++) s.add(ax === 0 ? `h${i + t},${j}` : `v${i},${j + t}`); } return s; });
  const floor = (k, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && LV[k].floor && LV[k].floor[i + j * nx];
  const ground = (k, i, j) => k === (bp.basement ? 1 : 0) && !floor(k, i, j);
  const stairLinks = new Map();
  for (let k = 0; k < LV.length - 1; k++) for (const [si, sj, dir, n] of LV[k].stairs || []) {
    const len = n || stairCells(LV[k].h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
    const a = id(k, si - dx, sj - dz), b = id(k + 1, si + dx * len, sj + dz * len);
    stairLinks.set(a, [...(stairLinks.get(a) || []), b]); stairLinks.set(b, [...(stairLinks.get(b) || []), a]);
  }
  const q = [id(bp.basement ? 1 : 0, -1, -1)]; seen[q[0]] = 1;
  while (q.length) {
    const c = q.pop(), k = Math.floor(c / (W * H)), r = c % (W * H), i = (r % W) - 1, j = Math.floor(r / W) - 1;
    for (const [a, b, e] of [[i + 1, j, `v${i + 1},${j}`], [i - 1, j, `v${i},${j}`], [i, j + 1, `h${i},${j + 1}`], [i, j - 1, `h${i},${j}`]]) {
      if (a < -1 || b < -1 || a > nx || b > nz) continue;
      const here = floor(k, i, j) || ground(k, i, j), there = floor(k, a, b) || ground(k, a, b);
      if (!here || !there || blocked[k].has(e)) continue;
      const d = id(k, a, b); if (!seen[d]) { seen[d] = 1; q.push(d); }
    }
    for (const d of stairLinks.get(c) || []) if (!seen[d]) { seen[d] = 1; q.push(d); }
  }
  const lost = [];
  for (let k = 0; k < LV.length; k++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (floor(k, i, j) && !seen[id(k, i, j)]) lost.push(`L${k}(${i},${j})`);
  assert.equal(lost.length, 0, `${label}: ${lost.length} floor cells cannot be reached: ${lost.slice(0, 8).join(' ')}`);
}
function checkStairs(bp, label) {
  const { nx, nz } = bp, LV = allLevels(bp), inside = (fl, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && fl && fl[i + j * nx] === 1;
  for (let k = 0; k < LV.length - 1; k++) for (const [si, sj, dir, n] of LV[k].stairs || []) {
    const cells = n || stairCells(LV[k].h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
    assert.equal(cells, stairCells(LV[k].h), `${label}: flight length must follow the storey height`);
    assert.ok(inside(LV[k].floor, si - dx, sj - dz), `${label} L${k}: stair foot not on floor`);
    assert.ok(inside(LV[k + 1].floor, si + dx * cells, sj + dz * cells), `${label} L${k}: stair arrival not on floor`);
    const flight = new Set(); for (let d = 0; d < cells; d++) { flight.add(`${si + dx * d},${sj + dz * d}`); assert.equal(LV[k + 1].floor[si + dx * d + (sj + dz * d) * nx], 0, `${label}: slab not open over the flight`); }
    for (const Lv of [LV[k], LV[k + 1]]) for (const [wi, wj, ax, face, p] of Lv.walls) {
      if (face !== 0 || passable(PIECES[p])) continue;
      if (ax === 0 && dz && flight.has(`${wi},${wj - 1}`) && flight.has(`${wi},${wj}`)) throw new Error(`${label}: wall ${p} across a stair flight`);
      if (ax === 1 && dx && flight.has(`${wi - 1},${wj}`) && flight.has(`${wi},${wj}`)) throw new Error(`${label}: wall ${p} across a stair flight`);
    }
  }
}
function build(bp, label, budget) {
  const t = []; let st0 = null;
  for (let lod = 0; lod <= 2; lod++) { const g = new G(); const st = assemble(g, bp, lod); if (!lod) st0 = st; t.push(tris(g, `${label}_lod${lod}`)); }
  const ge = new G(); assemble(ge, bp, 0, 'ext'); const te = tris(ge, label + '_ext');
  const gi = new G(); assemble(gi, bp, 0, 'int'); const ti = tris(gi, label + '_int');
  assert.ok(st0.doors.some((d) => d[4] === 0), `${label}: needs ground-floor doors`);
  assert.ok(t[1] < t[0] * 0.25, `${label}: lod1 (${t[1]}) must be < 25% of lod0 (${t[0]})`);
  assert.ok(t[2] < 2500, `${label}: lod2 (${t[2]}) over 2,500`);
  assert.ok(te < budget, `${label}: exterior lod0 ${te} over ${budget}`);
  assert.ok(ti < 60000, `${label}: interior lod0 ${ti} over 60,000`);
  return { t, te, ti, st0 };
}

// ---------------------------------------------------------------------------------------------- pieces
console.log('--- pieces (every style, lod 0 / lod 1) ---');
const relStyles = Object.keys(STYLES).filter((n) => n.startsWith('relig_'));
for (const pn of Object.keys(PIECES).filter((n) => n.startsWith('relig_'))) {
  const P = PIECES[pn]; let worst = 0, l0 = 0, l1 = 0;
  for (const sn of relStyles) for (const outside of [true, false]) {
    const c = (lod) => ({ style: STYLES[sn], h: 4.5, R: RNG(7), outside, ground: true, top: true, level: 0, opt: { d: 2.75, c0: true, c1: true }, cells: P.cells || 1, bp: { base: 0.45 } });
    const g0 = new G(); P.build(g0, 0, c(0)); const a = tris(g0, `${pn} ${sn} lod0`);
    const g1 = new G(); P.build(g1, Math.min(1, P.lods - 1), c(1)); const b = tris(g1, `${pn} ${sn} lod1`);
    if (a > 12 && P.lods > 1) worst = Math.max(worst, b / a); l0 = Math.max(l0, a); l1 = Math.max(l1, b);
  }
  assert.ok(worst <= 0.35, `${pn}: lod1 / lod0 = ${(worst * 100).toFixed(0)} %`);
  assert.ok(l0 <= (P.type === 'att' ? 1200 : 700), `${pn}: ${l0} triangles at lod 0`);
  if (P.player === false) assert.ok(pn !== 'relig_arch_win', 'ordinary pieces stay player pieces');
  console.log(`  ${pn.padEnd(18)} lod0 <= ${String(l0).padStart(4)}  lod1 <= ${String(l1).padStart(4)}  ${P.player === false ? 'custom' : 'player'}`);
}
for (const pn of ['relig_mihrab', 'relig_blank', 'relig_icons']) assert.equal(PIECES[pn].player, false, `${pn} must be a custom piece`);

// ---------------------------------------------------------------------------------------------- generators on test footprints
console.log('\n--- generators x footprints x seeds ---');
const shapes = ['rect', 'L', 'U', 'Uf', 'T', 'H', 'O', 'blob', 'ragged'];
const sizes = [[3, 3], [5, 4], [8, 7], [12, 10], [16, 13], [22, 18], [30, 24], [44, 34]];
const runs = [
  ['relig_mahalla', 'muslim', (A) => A <= 1500],
  ['relig_friday', 'muslim', (A) => A >= 900],
  ['relig_church', 'orth', () => true],
  ['relig_kirche', 'kirche', () => true],
  ['relig_prayer', 'house', () => true],
  ['relig_prayer', 'syn', () => true],
];
let built = 0, maxExt = 0;
for (const [gname, faith, fits] of runs) {
  for (const [nx, nz] of sizes) for (const shape of shapes) for (const seed of [1, 2, 3]) {
    const mask = makeMask(nx, nz, shape, seed), A = cellsOf(mask) * 2.25;
    if (cellsOf(mask) < 4 || !fits(A) || (shape === 'ragged' && nx > 16)) continue;     // random holes: small plans only (map outlines are polygons)
    const spec = { nx, nz, mask, levels: 2, struct: 'PUBLIC', kind: 'RELIGIOUS', seed, faith, landmark: undefined };
    const label = `${gname}/${faith} ${shape} ${nx}x${nz} s${seed}`;
    const bp = GENERATORS[gname].gen(spec);
    assert.ok(bp, `${label}: declined a footprint inside its use rule`);
    checkStairs(bp, label); walk(bp, label);
    const budget = A > 2500 ? 150000 : A > 900 ? 90000 : 60000;
    const r = build(bp, label, budget); built++; maxExt = Math.max(maxExt, r.te);
    if (seed === 1 && (shape === 'rect' || shape === 'Uf')) console.log(`  ${label.padEnd(40)} lod0 ${String(r.t[0]).padStart(6)}  ext ${String(r.te).padStart(6)}  int ${String(r.ti).padStart(5)}  lod1 ${String(r.t[1]).padStart(5)}  lod2 ${String(r.t[2]).padStart(4)}  levels ${bp.levels.length}${bp.mosque ? '  ' + JSON.stringify(bp.mosque) : ''}`);
  }
}
console.log(`  ${built} buildings checked, largest exterior ${maxExt} triangles`);

// faith rules: a church seed never becomes a mosque and the other way round (map context: the spec carries a landmark key)
const m10 = makeMask(12, 10, 'rect');
assert.equal(GENERATORS.relig_mahalla.gen({ nx: 12, nz: 10, mask: m10, levels: 1, kind: 'RELIGIOUS', struct: 'PUBLIC', seed: 1873974068, landmark: undefined }), null, 'Orthodox church seed must not be a mosque');
assert.equal(GENERATORS.relig_church.gen({ nx: 12, nz: 10, mask: m10, levels: 1, kind: 'RELIGIOUS', struct: 'PUBLIC', seed: 5, landmark: undefined }), null, 'a mosque seed must not be a church');
assert.equal(GENERATORS.relig_mahalla.gen({ nx: 30, nz: 24, mask: makeMask(30, 24, 'rect'), levels: 1, kind: 'RELIGIOUS', struct: 'PUBLIC', seed: 5, landmark: 'minor' }), null, 'landmarks go to the Friday generator');
const minor = GENERATORS.relig_friday.gen({ nx: 30, nz: 24, mask: makeMask(30, 24, 'rect'), levels: 5, kind: 'RELIGIOUS', struct: 'PUBLIC', seed: 5, landmark: 'minor' });
assert.equal(minor.style, 'relig_marble', 'Minor mosque is white marble');
// determinism
const a1 = JSON.stringify(GENERATORS.relig_mahalla.gen({ nx: 16, nz: 13, mask: makeMask(16, 13, 'L'), levels: 1, kind: 'RELIGIOUS', struct: 'PUBLIC', seed: 9, faith: 'muslim' }).levels);
const a2 = JSON.stringify(GENERATORS.relig_mahalla.gen({ nx: 16, nz: 13, mask: makeMask(16, 13, 'L'), levels: 1, kind: 'RELIGIOUS', struct: 'PUBLIC', seed: 9, faith: 'muslim' }).levels);
assert.equal(a1, a2, 'generation must be deterministic');

// ---------------------------------------------------------------------------------------------- the map's RELIGIOUS buildings
const tdir = fileURLToPath(new URL('../../public/world/tiles/', import.meta.url));
if (fs.existsSync(tdir + '../meta.json')) {
  console.log('\n--- the map: every RELIGIOUS footprint through pickGenerator ---');
  const meta = JSON.parse(fs.readFileSync(tdir + '../meta.json', 'utf8')), KR = meta.kinds.indexOf('RELIGIOUS');
  const count = {}, ext = []; let total = 0;
  for (const f of fs.readdirSync(tdir)) {
    if (!f.endsWith('.json')) continue;
    const t = JSON.parse(fs.readFileSync(tdir + f, 'utf8'));
    for (const r of t.b || []) {
      if (r[9] !== KR) continue;
      const [, , , , nx, nz, levels, seed, flags, kind, struct, runs, lm] = r;
      const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
      const spec = { nx, nz, mask, levels, kind: meta.kinds[kind], struct: meta.structs[struct], seed, shop: !!(flags & 1), landmark: lm };
      const bp = pickGenerator(spec), label = `${f} seed ${seed} ${nx}x${nz}${lm ? ' ' + lm : ''}`;
      assert.ok(bp, `${label}: no blueprint`); total++;
      count[bp.gen] = (count[bp.gen] || 0) + 1;
      if (!bp.gen.startsWith('relig_')) continue;                  // taken by a family that accepts every kind (reported, not ours to check)
      checkStairs(bp, label); walk(bp, label);
      const g = new G(); assemble(g, bp, 0, 'ext'); ext.push(tris(g, label));
      if (lm) console.log(`  landmark ${lm}: ${bp.gen} ${bp.style} ${JSON.stringify(bp.mosque || {})}`);
    }
  }
  ext.sort((a, b) => a - b);
  console.log(`  ${total} buildings: ${Object.entries(count).map(([k, v]) => k + ' ' + v).join(', ')}; exterior lod0 median ${ext[ext.length >> 1]}, max ${ext.at(-1)}`);
  assert.ok(!count.generic, 'no RELIGIOUS building should fall back to the generic generator');
  const ours = Object.entries(count).filter(([k]) => k.startsWith('relig_')).reduce((a, [, v]) => a + v, 0);
  assert.ok(ours >= total * 0.8, `only ${ours} of ${total} served by this family`);
}
console.log('All tests passed!');
