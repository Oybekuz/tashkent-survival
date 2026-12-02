// Tall housing (public/src/kit/fam_newbuild.js): generators tower / newbuild / highrise over many footprints, storeys and seeds.
// Checks: no NaN, stairs start and land on floors with open slabs above, no wall across a flight, an exterior entrance on the
// ground floor, every floor cell reachable on every level (lift shafts excepted), lod 1 / lod 2 budgets, per-piece lod ratio.
import assert from 'node:assert/strict';
import { loadAll, GENERATORS, PIECES, STYLES, assemble, CELL } from '../../public/src/kit/load.js';
import { G, RNG } from '../../public/src/kit/geo.js';
import { stairCells } from '../../public/src/kit/grid.js';

const failed = await loadAll((m) => console.error('LOAD:', m));
assert.ok(!failed.some((f) => /newbuild/.test(String(f))), 'fam_newbuild.js must load');

function makeMask(nx, nz, shape) {
  const m = new Uint8Array(nx * nz), a = Math.floor(nx / 3), b = Math.floor(nz / 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let on = 1;
    if (shape === 'L') on = !(i >= a && j < b); if (shape === 'U') on = !(i >= a && i < nx - a && j < b); if (shape === 'T') on = j >= b || (i >= a && i < nx - a);
    if (shape === 'H') on = i < a || i >= nx - a || (j >= Math.floor(nz / 3) && j < nz - Math.floor(nz / 3)); if (shape === 'O') on = i < 8 || j < 8 || i >= nx - 8 || j >= nz - 8;
    if (shape === 'step') on = !(i < 3 && j < 3) && !(i >= nx - 3 && j >= nz - 3);
    m[i + j * nx] = on ? 1 : 0;
  }
  return m;
}
function tris(g, label) {
  const p = g.part();
  for (const [mat, m] of Object.entries(p.meshes)) { for (const v of m.pos) if (!Number.isFinite(v)) throw new Error(`NaN vertex in ${label} (${mat})`); for (const v of m.nor) if (!Number.isFinite(v)) throw new Error(`NaN normal in ${label} (${mat})`); }
  return p.tris;
}
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function checkStairs(bp, label) {
  const { nx, nz } = bp, on = (f, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && f[i + j * nx] === 1;
  for (let k = 0; k < bp.levels.length; k++) {
    const L = bp.levels[k];
    for (const [si, sj, dir, n] of L.stairs) {
      assert.ok(k + 1 < bp.levels.length, `${label} L${k}: flight on the top level`);
      const U = bp.levels[k + 1], len = n || stairCells(L.h), [dx, dz] = DIRS[dir];
      assert.equal(len, stairCells(L.h), `${label} L${k}: flight length must follow the storey height`);
      assert.ok(on(L.floor, si - dx, sj - dz), `${label} L${k}: flight foot not on a floor`);
      assert.ok(on(U.floor, si + dx * len, sj + dz * len), `${label} L${k}: flight head not on the floor above`);
      const cells = new Set(); for (let d = 0; d < len; d++) { const ci = si + dx * d, cj = sj + dz * d; cells.add(ci + ',' + cj); assert.equal(U.floor[ci + cj * nx], 0, `${label} L${k}: slab above the flight not open`); }
      for (const [wi, wj, ax, face, piece] of L.walls) {
        if (face !== 0 || PIECES[piece]?.blocks === false) continue;
        const a = ax === 0 ? `${wi},${wj - 1}` : `${wi - 1},${wj}`, b = `${wi},${wj}`;
        if (cells.has(a) && cells.has(b)) throw new Error(`${label} L${k}: wall ${piece} across the flight at ${wi},${wj}`);
      }
    }
  }
}
// every floor cell reachable from the entrance / the arriving flight; only 1-cell pockets (lift shafts) may stay closed
function checkReach(bp, label) {
  const { nx, nz } = bp;
  for (let k = 0; k < bp.levels.length; k++) {
    const L = bp.levels[k], blocked = new Set();
    for (const [i, j, ax, , piece] of L.walls) { const P = PIECES[piece]; if (!P || P.open === 'door' || P.open === 'opening' || P.blocks === false) continue; blocked.add(ax + ':' + i + ':' + j); }
    const fl = Uint8Array.from(L.floor); if (k > 0) for (const [si, sj, dir, n] of bp.levels[k - 1].stairs) { const [dx, dz] = DIRS[dir]; for (let d = 0; d < (n || 3); d++) fl[si + dx * d + (sj + dz * d) * nx] = 1; }
    let start = -1;
    if (k === 0) { const e = L.walls.find((w) => w[3] !== 0 && PIECES[w[4]]?.open === 'door' && /door/.test(w[4]) && !/shop/.test(w[4])); assert.ok(e, `${label}: no residents' entrance`); const [i, j, ax, f] = e; start = ax === 0 ? i + (f > 0 ? j - 1 : j) * nx : (f > 0 ? i - 1 : i) + j * nx; }
    else { const [si, sj, dir, n] = bp.levels[k - 1].stairs[0], [dx, dz] = DIRS[dir], l = n || 3; start = si + dx * l + (sj + dz * l) * nx; }
    const seen = new Uint8Array(nx * nz), q = [start]; seen[start] = 1;
    for (let h = 0; h < q.length; h++) { const c = q[h], i = c % nx, j = (c - i) / nx;
      for (const [di, dj, key] of [[1, 0, '1:' + (i + 1) + ':' + j], [-1, 0, '1:' + i + ':' + j], [0, 1, '0:' + i + ':' + (j + 1)], [0, -1, '0:' + i + ':' + j]]) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const d = a + b * nx; if (!fl[d] || seen[d] || blocked.has(key)) continue; seen[d] = 1; q.push(d); } }
    const lost = new Set(); for (let c = 0; c < nx * nz; c++) if (fl[c] && !seen[c]) lost.add(c);
    // pockets of one cell are the lift shafts
    let big = 0; for (const c of lost) { const i = c % nx, j = (c - i) / nx; if ([[1, 0, '1:' + (i + 1) + ':' + j], [-1, 0, '1:' + i + ':' + j], [0, 1, '0:' + i + ':' + (j + 1)], [0, -1, '0:' + i + ':' + j]].some(([di, dj, key]) => lost.has(i + di + (j + dj) * nx) && !blocked.has(key))) big++; }
    assert.equal(big, 0, `${label} L${k}: ${big} floor cells cannot be reached`);
  }
}

console.log('--- pieces: lod 1 under 20 % of lod 0 (35 % for pieces under 50 triangles) ---');
for (const pn of Object.keys(PIECES).filter((n) => PIECES[n].family === 'newbuild')) {
  const P = PIECES[pn], t = [];
  for (const st of ['nb_white', 'tower_white', 'hr_glass_blue']) for (let lod = 0; lod < P.lods; lod++) {
    const g = new G(); const h = /shop|hr_door/.test(pn) ? 4.5 : pn === 'tower_attic' ? 1.5 : 3.0;
    P.build(g, lod, { style: STYLES[st], h, R: RNG(7), outside: true, ground: false, top: false, level: 2, opt: {}, cells: 1, bp: { base: 0.9 } });
    if (st === 'nb_white') t.push(tris(g, pn + lod));
  }
  if (P.lods > 1 && t[0] > 20) assert.ok(t[1] <= t[0] * (t[0] > 50 ? 0.2 : 0.35), `${pn}: lod1 ${t[1]} too heavy for lod0 ${t[0]}`);   // tiny pieces: 35 %
  console.log(`  ${pn.padEnd(16)} lod0=${String(t[0]).padStart(4)}  lod1=${t[1] ?? '-'}`);
}

console.log('\n--- generators ---');
const cases = [
  ['tower', 17, 14, 'rect', 16], ['tower', 20, 12, 'rect', 12], ['tower', 17, 17, 'step', 14], ['tower', 40, 11, 'rect', 16], ['tower', 22, 20, 'L', 12],
  ['newbuild', 17, 11, 'rect', 9], ['newbuild', 17, 13, 'rect', 16], ['newbuild', 17, 14, 'rect', 25], ['newbuild', 40, 11, 'rect', 20],
  ['newbuild', 40, 22, 'L', 16], ['newbuild', 40, 22, 'U', 12], ['newbuild', 40, 24, 'H', 16], ['newbuild', 40, 22, 'T', 14], ['newbuild', 40, 30, 'O', 12],
  ['highrise', 22, 18, 'rect', 40], ['highrise', 20, 16, 'step', 30], ['highrise', 30, 24, 'L', 25],
];
const budget = {};
for (const [gn, nx, nz, shape, levels] of cases) for (const seed of [1, 2, 3]) for (const shop of [false, true]) {
  if (shop && seed === 3) continue;
  const label = `${gn} ${shape}${nx}x${nz} L${levels} s${seed}${shop ? ' shop' : ''}`;
  const bp = GENERATORS[gn].gen({ nx, nz, mask: makeMask(nx, nz, shape), levels, struct: 'BLOCK', kind: 'APT', seed, shop });
  assert.ok(bp, `${label}: declined`);
  bp.use = { kind: 'APT', struct: 'BLOCK', shop };
  assert.equal(bp.levels.length, levels + 1, `${label}: storeys + roof level`);
  checkStairs(bp, label); checkReach(bp, label);
  const t = [0, 1, 2].map((lod) => { const g = new G(); assemble(g, bp, lod); return tris(g, label + ' lod' + lod); });
  assert.ok(t[1] < t[0] * 0.15, `${label}: lod1 ${t[1]} not under 15 % of lod0 ${t[0]}`);
  assert.ok(t[2] < 100 * levels, `${label}: lod2 ${t[2]} too heavy for a skyline`);
  if (seed === 1 && !shop) {
    const ge = new G(), gi = new G(); const st = assemble(ge, bp, 0, 'ext'); assemble(gi, bp, 0, 'int'); const te = tris(ge, label), ti = tris(gi, label);
    // budgets per storey: exterior per facade edge (wall piece + attachments + posts), interior per floor cell
    const m = makeMask(nx, nz, shape), cells = m.reduce((x, v) => x + v, 0); let edges = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (m[i + j * nx]) for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a < 0 || b < 0 || a >= nx || b >= nz || !m[a + b * nx]) edges++;
    assert.ok(te / levels / edges < 110, `${label}: exterior ${te} over 110 triangles per facade edge and storey`);
    assert.ok(ti / levels / cells < 32, `${label}: interior ${ti} over 32 triangles per cell and storey`);
    assert.ok(st.furniture.length > levels, `${label}: hardly any furniture`);
    console.log(`  ${label.padEnd(36)} lod0 ext=${te} int=${ti}  lod1=${t[1]}  lod2=${t[2]}  doors=${st.doors.length} furniture=${st.furniture.length}`);
    if (levels === 25) budget[label] = { te, ti, l1: t[1], l2: t[2] };
  }
}
console.log('\n--- use rules ---');
assert.equal(GENERATORS.tower.gen({ nx: 6, nz: 6, mask: makeMask(6, 6, 'rect'), levels: 16, struct: 'BLOCK', kind: 'APT', seed: 1 }), null, 'tiny tower must decline');
assert.equal(GENERATORS.newbuild.gen({ nx: 30, nz: 3, mask: makeMask(30, 3, 'rect'), levels: 16, struct: 'BLOCK', kind: 'APT', seed: 1 }), null, 'a 4.5 m wing cannot hold a core');
assert.deepEqual(GENERATORS.tower.use.levels, [11, 18]); assert.deepEqual(GENERATORS.highrise.use.levels, [20, 60]);
console.log('25-storey budgets:', JSON.stringify(budget));
console.log('All newbuild tests passed!');
