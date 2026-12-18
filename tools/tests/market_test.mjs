// Large retail (public/src/kit/fam_market.js): supermarkets, hypermarkets, malls, bazaars, unit markets, fuel stations.
//   node tools/tests/market_test.mjs [--quick]
// Checks over several footprints, storeys and seeds, with and without the map's finer use tag (spec.sub): the generator serves the
// building, no NaN, stairs land on floors with nothing across the flights, every floor cell is reachable (ground floor from the
// street, upper floors from the stairs), interiors are furnished with containers that map to loot tables, the city's generator
// choice picks the market generators for their buildings, triangle budgets, piece lod ratios.
import assert from 'node:assert/strict';
import { loadAll, GENERATORS, PIECES, STYLES, assemble, pickGenerator, CELL } from '../../public/src/kit/load.js';
import { G, RNG } from '../../public/src/kit/geo.js';
import { stairCells, allLevels, fixEntrances } from '../../public/src/kit/grid.js';
import { containerType } from '../../public/src/gamedata.js';

const failed = await loadAll((m) => console.error('LOAD:', m));
assert.equal(failed.length, 0, 'all kit files load');
const quick = process.argv.includes('--quick');

function makeMask(nx, nz, shape) {
  const m = new Uint8Array(nx * nz), a = Math.floor(nx / 3), b = Math.floor(nz / 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let on = 1;
    if (shape === 'L') on = !(i >= a && j < b); else if (shape === 'U') on = !(i >= a && i < nx - a && j < b);
    else if (shape === 'T') on = j >= b || (i >= a && i < nx - a); else if (shape === 'notch') on = !(i < 3 && j > nz - 3);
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
  const { nx, nz } = bp, LV = allLevels(bp), inF = (L, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && L.floor && L.floor[i + j * nx];
  for (let k = 0; k < LV.length - 1; k++) {
    const L = LV[k], U = LV[k + 1];
    for (const [si, sj, dir, n] of L.stairs) {
      const len = n || stairCells(L.h), [dx, dz] = DIRS[dir];
      assert.ok(inF(L, si - dx, sj - dz), `${label} L${k}: stair foot (${si - dx},${sj - dz}) not on floor`);
      assert.ok(inF(U, si + dx * len, sj + dz * len), `${label} L${k}: stair head (${si + dx * len},${sj + dz * len}) not on the floor above`);
      const cells = new Set(); for (let d = 0; d < len; d++) { const i = si + dx * d, j = sj + dz * d; cells.add(i + ',' + j); assert.ok(!inF(U, i, j), `${label} L${k}: floor above not open over the flight at (${i},${j})`); assert.ok(inF(L, i, j), `${label} L${k}: flight cell (${i},${j}) off the floor`); }
      for (const Lv of [L, U]) for (const [wi, wj, ax, face, piece] of Lv.walls) {
        const P = PIECES[piece]; if (face !== 0 || !P || P.open || P.blocks === false) continue;
        const across = ax === 0 ? cells.has(wi + ',' + (wj - 1)) && cells.has(wi + ',' + wj) : cells.has((wi - 1) + ',' + wj) && cells.has(wi + ',' + wj);
        assert.ok(!across, `${label} L${k}: wall ${piece} across a flight at (${wi},${wj},${ax})`);
      }
    }
  }
}
// every floor cell reachable: ground floor from outside, other levels from their stairs (flights are ramps between levels)
function checkReach(bp, label) {
  fixEntrances(bp);
  const { nx, nz } = bp, LV = allLevels(bp), N = nx * nz, g0 = bp.basement ? 1 : 0;
  const pass = (P) => !P || P.open === 'door' || P.open === 'opening' || P.blocks === false || P.name === 'arch';
  const walls = LV.map((L) => { const m = new Map(); for (const w of L.walls) { const P = PIECES[w[4]], n = Math.max(1, (P && P.cells) || 1); for (let t = 0; t < n; t++) m.set(w[2] + ':' + (w[2] ? w[0] : w[0] + t) + ':' + (w[2] ? w[1] + t : w[1]), P); } return m; });
  const seen = LV.map(() => new Uint8Array(N)); const q = [];
  const has = (k, c) => LV[k].floor && LV[k].floor[c];
  const nb = (i, j) => [[0, i, j, i, j - 1], [0, i, j + 1, i, j + 1], [1, i, j, i - 1, j], [1, i + 1, j, i + 1, j]];
  for (let c = 0; c < N; c++) { if (!has(g0, c)) continue; const i = c % nx, j = (c - i) / nx;
    for (const [ax, ei, ej, ni, nj] of nb(i, j)) { const out = ni < 0 || nj < 0 || ni >= nx || nj >= nz || !has(g0, ni + nj * nx); if (out && pass(walls[g0].get(ax + ':' + ei + ':' + ej))) { seen[g0][c] = 1; q.push([g0, c]); break; } } }
  assert.ok(q.length, `${label}: no way in from the street`);
  while (q.length) {
    const [k, c] = q.pop(), i = c % nx, j = (c - i) / nx;
    for (const [ax, ei, ej, ni, nj] of nb(i, j)) { if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue; const d = ni + nj * nx; if (seen[k][d] || !has(k, d)) continue; if (!pass(walls[k].get(ax + ':' + ei + ':' + ej))) continue; seen[k][d] = 1; q.push([k, d]); }
    // stairs: foot cell on level k <-> head cell on level k+1 (and back down)
    for (const [kk, up] of [[k, true], [k - 1, false]]) { if (kk < 0 || kk >= LV.length - 1) continue;
      for (const [si, sj, dir, n] of LV[kk].stairs) { const len = n || stairCells(LV[kk].h), [dx, dz] = DIRS[dir], foot = (si - dx) + (sj - dz) * nx, head = (si + dx * len) + (sj + dz * len) * nx;
        if (up && c === foot && !seen[kk + 1][head]) { seen[kk + 1][head] = 1; q.push([kk + 1, head]); }
        if (!up && c === head && !seen[kk][foot]) { seen[kk][foot] = 1; q.push([kk, foot]); } } }
  }
  for (let k = 0; k < LV.length; k++) { let miss = 0, tot = 0; for (let c = 0; c < N; c++) if (has(k, c)) { tot++; if (!seen[k][c]) miss++; } assert.ok(miss === 0, `${label}: ${miss} of ${tot} floor cells of level ${k} cannot be reached`); }
}

console.log('--- pieces: lod 1 under 25 % of lod 0 ---');
for (const pn of Object.keys(PIECES).filter((n) => n.startsWith('mkt_'))) {
  const P = PIECES[pn], t = [];
  for (let lod = 0; lod < P.lods; lod++) { const g = new G(); P.build(g, lod, { style: STYLES.mkt_mall_white, h: 4.5, R: RNG(3), outside: true, ground: true, top: false, level: 0, opt: { sign: 26, a: 0, b: 4.5, ends: true }, cells: P.cells || 1, bp: { base: 0.3 } }); t.push(tris(g, pn + lod)); }
  assert.ok(t[0] <= 400, `${pn}: lod 0 ${t[0]} triangles`);
  if (t.length > 1 && t[0] > 24) assert.ok(t[1] <= t[0] * 0.25 + 4, `${pn}: lod1 ${t[1]} vs lod0 ${t[0]}`);
  console.log(`  ${pn.padEnd(18)} lod0=${String(t[0]).padStart(4)} lod1=${t[1] ?? '-'}`);
}

// generator, struct, kind, sub, footprints [nx, nz, shape], levels, budget (lod 0 exterior + interior triangles)
const CASES = [
  ['mkt_supermarket', 'PUBLIC', 'GROCERY', null, [[26, 18, 'rect'], [34, 22, 'L'], [20, 14, 'notch']], [1, 2], 60000],
  ['mkt_supermarket', 'BLOCK', 'GROCERY', 'supermarket', [[30, 20, 'rect']], [3], 60000],
  ['mkt_hypermarket', 'INDUSTRIAL', 'GROCERY', 'supermarket', [[70, 50, 'rect'], [60, 44, 'T']], [1, 2], 160000],
  ['mkt_hypermarket', 'PUBLIC', 'HARDWARE', 'buildmat', [[56, 40, 'rect']], [1], 160000],
  ['mkt_mall', 'BLOCK', 'MALL', null, [[60, 40, 'rect'], [48, 36, 'L'], [80, 50, 'rect']], [2, 4], 260000],
  ['mkt_mall', 'PUBLIC', 'MALL', 'mall', [[40, 30, 'rect'], [100, 60, 'rect']], [1, 5], 320000],
  ['mkt_mall_small', 'PUBLIC', 'MALL', null, [[20, 14, 'rect'], [16, 12, 'L']], [1, 3], 60000],
  ['mkt_mall', 'BLOCK', 'MALL', null, [[44, 12, 'rect'], [30, 30, 'U']], [3], 200000],
  ['mkt_tradecentre', 'PUBLIC', 'RETAIL', null, [[40, 28, 'rect']], [3], 200000],
  ['mkt_bazaar', 'PUBLIC', 'GROCERY', null, [[44, 32, 'rect'], [60, 40, 'L']], [1, 2], 120000],
  ['mkt_bazaar_tagged', 'INDUSTRIAL', 'GROCERY', 'market', [[50, 40, 'rect'], [30, 24, 'U']], [1], 120000],
  ['mkt_shed', 'CANOPY', 'CANOPY', 'market', [[30, 14, 'rect']], [1], 40000],
  ['mkt_shed', 'CANOPY', 'CANOPY', null, [[24, 12, 'rect']], [1], 40000],
  ['mkt_units', 'PUBLIC', 'HARDWARE', null, [[30, 8, 'rect'], [40, 14, 'rect'], [24, 12, 'L']], [1, 2], 60000],
  ['mkt_units_tagged', 'INDUSTRIAL', 'HARDWARE', 'carparts', [[36, 12, 'rect']], [1], 60000],
  ['mkt_fuel', 'PUBLIC', 'FUEL', null, [[18, 13, 'rect'], [6, 5, 'rect'], [24, 16, 'L']], [1], 40000],
  ['mkt_fuel', 'SMALL', 'FUEL', 'cng', [[30, 20, 'rect']], [1], 40000],
  ['mkt_fuel_canopy', 'CANOPY', 'CANOPY', 'fuel', [[14, 9, 'rect']], [1], 20000],
  ['mkt_fuel_canopy', 'CANOPY', 'CANOPY', 'cng', [[20, 10, 'rect']], [1], 20000],
];
const seeds = quick ? [1] : [1, 2, 3];
let built = 0, items = 0, conts = 0, slow = 0, slides = 0, shutters = 0; const byGen = {};
console.log('\n--- generators ---');
for (const [gname, struct, kind, sub, foots, lvls, budget] of CASES) for (const [nx, nz, shape] of foots) for (const levels of lvls) for (const seed of seeds) {
  const mask = makeMask(nx, nz, shape), label = `${gname} ${struct}/${kind}${sub ? '/' + sub : ''} ${nx}x${nz}${shape} L${levels} s${seed}`;
  const spec = { nx, nz, mask, levels, struct, kind, seed, shop: true, sub };
  const bp = GENERATORS[gname].gen(spec); assert.ok(bp, `${label}: generator declined`);
  bp.use = { kind, struct, shop: true };
  checkStairs(bp, label); checkReach(bp, label);
  const t0 = Date.now(); const g = new G(); const st = assemble(g, bp, 0, 'ext'); const ms = Date.now() - t0; const te = tris(g, label);
  const gi = new G(); assemble(gi, bp, 0, 'int'); const ti = tris(gi, label + ' int');
  const g1 = new G(); assemble(g1, bp, 1); const t1 = tris(g1, label + ' lod1'); const g2 = new G(); assemble(g2, bp, 2); tris(g2, label + ' lod2');
  assert.ok(te + ti <= budget, `${label}: ${te} + ${ti} triangles over the budget ${budget}`);
  assert.ok(t1 <= (te + ti) * 0.3 || t1 <= 1500, `${label}: lod1 ${t1} vs lod0 ${te + ti}`);
  // automatic sliding doors: every mkt_glass_door gets two sliding leaves (doors of their own, grid.js leafLook.slide)
  const slideKeys = new Set((st.leaves || []).filter((l) => l.name.startsWith('door_slide_') && l.slide < 0).map((l) => l.key));
  allLevels(bp).forEach((L, k) => { for (const [i, j, ax, , pc] of L.walls) if (pc === 'mkt_glass_door') { const key = k + ':' + i + ':' + j + ':' + ax; assert.ok(slideKeys.has(key) && slideKeys.has(key + 'b'), `${label}: sliding door ${key} has no sliding leaves`); slides++; } });
  // roller shutters (shop units, loading bays): a rolling leaf each (doors.js 'roll', grid.js leafLook.roll), its top under the roll box
  const rolls = new Map((st.leaves || []).filter((l) => l.name.startsWith('door_roll_') && l.roll).map((l) => [l.key, l]));
  allLevels(bp).forEach((L, k) => { for (const [i, j, ax, , pc] of L.walls) if (pc === 'mkt_shutter' || pc === 'mkt_loading') { const key = k + ':' + i + ':' + j + ':' + ax, l = rolls.get(key); assert.ok(l, `${label}: ${pc} ${key} has no shutter leaf`); assert.ok(Math.abs(l.w - (pc === 'mkt_shutter' ? 1.3 : 2.5)) < 0.01 && l.h > 2 && l.h <= 3.4, `${label}: ${pc} ${key} leaf ${l.w} x ${l.h}`); shutters++; } });
  const f = st.furniture || []; items += f.length; let nc = 0; for (const x of f) if (containerType(x.n, kind)) nc++; conts += nc;
  if (!/canopy|shed/.test(gname) || sub === 'market') assert.ok(f.length >= 3, `${label}: only ${f.length} furniture items`);
  if (!/fuel_canopy/.test(gname) && !(gname === 'mkt_shed' && !sub)) assert.ok(nc >= 1, `${label}: no lootable container`);
  if (ms > 6000) { slow++; console.log(`  slow: ${label} ${ms} ms`); }
  built++; (byGen[gname] ||= []).push([label, te, ti, t1, f.length, nc, ms]);
}
for (const [gname, rows] of Object.entries(byGen)) { const r = rows[0]; console.log(`  ${r[0].padEnd(58)} ext=${String(r[1]).padStart(6)} int=${String(r[2]).padStart(6)} lod1=${String(r[3]).padStart(5)} furniture=${String(r[4]).padStart(4)} loot=${String(r[5]).padStart(4)} ${r[6]} ms`); }
console.log(`  ${built} buildings, ${items} furniture items, ${conts} containers, ${slides} sliding doors, ${shutters} roller shutters, ${slow} slow`);
assert.ok(slides > 0, 'no sliding doors in any market');
assert.ok(shutters > 0, 'no roller shutters in any market');

console.log('\n--- the city picks the market generators (with and without spec.sub) ---');
const PICK = [
  [{ struct: 'PUBLIC', kind: 'MALL', levels: 4 }, 60, 40, /^mkt_mall$/],
  [{ struct: 'BLOCK', kind: 'MALL', levels: 5 }, 60, 40, /^mkt_mall$/],
  [{ struct: 'PUBLIC', kind: 'FUEL', levels: 1 }, 18, 13, /^mkt_fuel$/],
  [{ struct: 'CANOPY', kind: 'CANOPY', levels: 1, sub: 'fuel' }, 14, 9, /^mkt_fuel_canopy$/],
  [{ struct: 'CANOPY', kind: 'CANOPY', levels: 1, sub: 'cng' }, 20, 10, /^mkt_fuel_canopy$/],
  [{ struct: 'PUBLIC', kind: 'GROCERY', levels: 1, sub: 'market' }, 50, 40, /^mkt_bazaar/],
  [{ struct: 'PUBLIC', kind: 'GROCERY', levels: 1, sub: 'supermarket' }, 26, 18, /^mkt_supermarket$/],
  [{ struct: 'INDUSTRIAL', kind: 'GROCERY', levels: 1, sub: 'supermarket' }, 70, 50, /^mkt_hypermarket$/],
  [{ struct: 'PUBLIC', kind: 'HARDWARE', levels: 1, sub: 'buildmat' }, 30, 10, /^mkt_units/],
  [{ struct: 'PUBLIC', kind: 'GROCERY', levels: 2 }, 26, 18, /^mkt_/],
];
for (const [o, nx, nz, re] of PICK) {
  let hit = 0; const n = 12;
  for (let seed = 1; seed <= n; seed++) { const bp = pickGenerator({ nx, nz, mask: makeMask(nx, nz, 'rect'), seed, shop: true, ...o }); if (bp && re.test(bp.gen)) hit++; }
  console.log(`  ${JSON.stringify(o).padEnd(72)} ${hit}/${n}`);
  assert.ok(hit >= n * 0.75, `${JSON.stringify(o)}: market generator chosen only ${hit} of ${n} times`);
}
console.log('\nmarket_test: all checks passed');
