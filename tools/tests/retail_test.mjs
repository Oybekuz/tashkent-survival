// Retail family (public/src/kit/fam_retail.js): every generator on many footprints, storeys and seeds.
// Checks: loads cleanly, no NaN, stairs land on floors with open slabs above, no solid wall across a flight, every floor cell
// reachable from a street door (stairs included), counters with a flap, rooms get programmes and furniture, loot types exist,
// triangle budgets (lod 0 / lod 1), the shop-room hook for apartment ground floors. Run: node tools/tests/retail_test.mjs
import assert from 'node:assert/strict';
import { loadAll, GENERATORS, PIECES } from '../../public/src/kit/load.js';
import { G } from '../../public/src/kit/geo.js';
import { assemble, stairCells, pickGenerator, levelRooms } from '../../public/src/kit/grid.js';
import { FURN, FURN_LOOT } from '../../public/src/kit/furniture.js';
import { FURNISH_HOOKS } from '../../public/src/kit/furnish.js';
import { containerType } from '../../public/src/gamedata.js';
import { T as LOOT } from '../../public/src/items.js';

const failed = await loadAll((m) => { if (/fam_retail/.test(m)) console.error('LOAD:', m); });
assert.ok(!failed.some((f) => /fam_retail/.test(f)), 'fam_retail.js loads');

function makeMask(nx, nz, shape) {
  const m = new Uint8Array(nx * nz), a = Math.floor(nx / 3), b = Math.floor(nz / 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let on = 1;
    if (shape === 'L') on = !(i >= a && j < b); else if (shape === 'U') on = !(i >= a && i < nx - a && j < b); else if (shape === 'T') on = j >= b || (i >= a && i < nx - a);
    else if (shape === 'step') on = j >= (i % 5 < 2 ? 1 : 0);
    m[i + j * nx] = on ? 1 : 0;
  }
  return m;
}
const tris = (bp, lod) => { const g = new G(); assemble(g, bp, lod); const p = g.part(); for (const m of Object.values(p.meshes)) for (const v of m.pos) if (!Number.isFinite(v)) throw new Error('NaN vertex'); return p.tris; };
const passable = (P) => !P || P.open === 'door' || P.open === 'opening' || P.blocks === false;
function checkStairs(bp, label) {
  const { nx, nz } = bp, on = (fl, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && fl[i + j * nx] === 1;
  for (let k = 0; k < bp.levels.length - 1; k++) for (const [si, sj, dir, n] of bp.levels[k].stairs) {
    const len = n || stairCells(bp.levels[k].h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
    assert.ok(on(bp.levels[k].floor, si - dx, sj - dz), `${label}: stair foot on floor`);
    assert.ok(on(bp.levels[k + 1].floor, si + dx * len, sj + dz * len), `${label}: stair arrives on floor`);
    const cells = new Set(); for (let d = 0; d < len; d++) { cells.add((si + dx * d) + ',' + (sj + dz * d)); assert.equal(bp.levels[k + 1].floor[(si + dx * d) + (sj + dz * d) * nx], 0, `${label}: slab open over the flight`); }
    for (const L of [bp.levels[k], bp.levels[k + 1]]) for (const [wi, wj, ax, face, p] of L.walls) {
      if (face !== 0 || passable(PIECES[p])) continue;
      const a = ax === 0 ? `${wi},${wj - 1}` : `${wi - 1},${wj}`, b = `${wi},${wj}`;
      assert.ok(!(cells.has(a) && cells.has(b)), `${label}: wall ${p} across a flight`);
    }
  }
}
// flood over all levels: start inside every street door, cross passable edges, ride stairs up
function checkReach(bp, label) {
  const { nx, nz } = bp, LV = bp.levels, seen = LV.map(() => new Uint8Array(nx * nz)), q = [];
  const wmaps = LV.map((L) => { const m = new Map(); for (const w of L.walls) m.set(w[0] + ',' + w[1] + ',' + w[2], w); return m; });
  const push = (k, i, j) => { if (i < 0 || j < 0 || i >= nx || j >= nz) return; const c = i + j * nx; const hole = k > 0 && LV[k - 1].stairs.some(([si, sj, dir, n]) => { const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0; for (let d = 0; d < (n || stairCells(LV[k - 1].h)); d++) if (si + dx * d === i && sj + dz * d === j) return true; return false; });
    if ((!LV[k].floor[c] && !hole) || seen[k][c]) return; seen[k][c] = 1; q.push([k, i, j]); };
  for (const [i, j, ax, face, p] of LV[0].walls) { if (face === 0 || !PIECES[p] || (PIECES[p].open !== 'door')) continue; if (ax === 0) push(0, i, face > 0 ? j - 1 : j); else push(0, face > 0 ? i - 1 : i, j); }
  while (q.length) {
    const [k, i, j] = q.pop(), W = wmaps[k];
    for (const [a, b, key] of [[i + 1, j, `${i + 1},${j},1`], [i - 1, j, `${i},${j},1`], [i, j + 1, `${i},${j + 1},0`], [i, j - 1, `${i},${j},0`]]) { const w = W.get(key); if (w && !passable(PIECES[w[4]])) continue; push(k, a, b); }
    for (const [si, sj, dir, n] of LV[k].stairs) { const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0, len = n || stairCells(LV[k].h); if (si - dx === i && sj - dz === j) push(k + 1, si + dx * len, sj + dz * len); }
  }
  for (let k = 0; k < LV.length; k++) for (let c = 0; c < nx * nz; c++) if (LV[k].floor[c]) assert.ok(seen[k][c], `${label}: level ${k} cell ${c % nx},${Math.floor(c / nx)} unreachable`);
}

const RETAIL = Object.keys(GENERATORS).filter((n) => n.startsWith('retail_'));
assert.ok(RETAIL.length >= 11, 'eleven retail generators');
const KIND = { retail_fastfood: 'FOOD', retail_lavash: 'FOOD', retail_pizza: 'FOOD', retail_bakery: 'FOOD', retail_cafe: 'FOOD', retail_toyxona: 'FOOD', retail_grocery: 'GROCERY', retail_kiosk: 'GROCERY', retail_pharmacy: 'MED', retail_store: 'RETAIL', retail_bank: 'OFFICE' };
const SIZES = { retail_kiosk: [[2, 2], [3, 2], [4, 3], [3, 4]], retail_toyxona: [[22, 16], [30, 20], [18, 24]], retail_pharmacy: [[4, 4], [5, 6], [8, 6], [10, 8]], retail_grocery: [[3, 3], [4, 6], [8, 7], [12, 10]] };
let n = 0, maxPerM2 = 0, worst = '';
for (const gname of RETAIL) {
  const sizes = SIZES[gname] || [[6, 5], [9, 8], [13, 10], [16, 12], [20, 16], [8, 14]];
  for (const [nx, nz] of sizes) for (const shape of ['rect', 'L', 'U', 'T', 'step']) for (const levels of [1, 2, 3]) for (const seed of [1, 7]) {
    const spec = { nx, nz, mask: makeMask(nx, nz, shape), levels, kind: KIND[gname], struct: 'PUBLIC', seed, shop: false };
    const label = `${gname} ${nx}x${nz} ${shape} L${levels} s${seed}`;
    let bp; try { bp = GENERATORS[gname].gen(spec); } catch (e) { throw new Error(label + ': ' + e.stack); }
    if (!bp) continue; n++;
    checkStairs(bp, label); checkReach(bp, label);
    const t0 = tris(bp, 0), t1 = tris(bp, 1); const area = spec.mask.reduce((s, v) => s + v, 0) * 2.25 * bp.levels.length;
    assert.ok(t1 < t0 * 0.45, `${label}: lod 1 (${t1}) under 45 % of lod 0 (${t0})`);
    const per = t0 / (2500 + 28 * area); if (per > maxPerM2) { maxPerM2 = per; worst = label + ' ' + t0; }
    assert.ok(per < 1, `${label}: ${t0} triangles over the budget 2500 + 28 per m2 of floor (${Math.round(2500 + 28 * area)})`);
    // programmes on every ground-floor cell, counters have one flap
    for (let c = 0; c < nx * nz; c++) if (spec.mask[c]) assert.ok(bp.roomHint['0:' + c], `${label}: cell ${c} has no room programme`);
    const ctr = bp.levels[0].walls.filter((w) => w[4] === 'retail_ctr').length, gap = bp.levels[0].walls.filter((w) => w[4] === 'retail_ctr_gap').length;
    if (ctr) assert.ok(gap >= 1, `${label}: a counter flap`);
    // furniture: something to loot in every building of 30 m2 or more
    const g = new G(); const st = assemble(g, bp, 0);
    if (spec.mask.reduce((s, v) => s + v, 0) * 2.25 >= 30) assert.ok(st.furniture.some((f) => containerType(f.n, KIND[gname])), `${label}: no container`);
    for (const f of st.furniture) { const t = containerType(f.n, KIND[gname]); if (t) assert.ok(LOOT[t], `${label}: loot table ${t} of ${f.n} exists`); }
  }
}
assert.ok(n > 300, `enough blueprints built (${n})`);
// every retail furniture part: footprint, loot table if any
for (const [name, fp] of Object.entries(FURN)) if (name.startsWith('retail_')) { assert.equal(fp.length >= 4, true, name); const L = FURN_LOOT[name]; if (L) for (const k of ['FOOD', 'GROCERY', 'MED', 'RETAIL', 'OFFICE']) assert.ok(LOOT[typeof L === 'function' ? L(k) : L], `${name}: loot ${k}`); }
// city picking: the map kinds reach retail generators, map tags steer the trade
const pickCount = {}; for (let s = 1; s <= 200; s++) for (const [kind, nx, nz] of [['FOOD', 10, 8], ['GROCERY', 4, 5], ['MED', 5, 5], ['RETAIL', 8, 6], ['OFFICE', 12, 9]]) {
  const bp = pickGenerator({ nx, nz, mask: new Uint8Array(nx * nz).fill(1), levels: 1, kind, struct: 'PUBLIC', seed: s }); if (bp) pickCount[bp.gen] = (pickCount[bp.gen] || 0) + 1; }
for (const g of ['retail_fastfood', 'retail_cafe', 'retail_grocery', 'retail_pharmacy', 'retail_store', 'retail_bank']) assert.ok(pickCount[g] > 0, `${g} is picked by the city`);
const tagged = (tag, extra = {}) => pickGenerator({ nx: 10, nz: 8, mask: new Uint8Array(80).fill(1), levels: 1, kind: tag === 'bank' ? 'OFFICE' : tag === 'pharmacy' ? 'MED' : 'FOOD', struct: 'PUBLIC', seed: 11, tag, ...extra });
assert.equal(tagged('fast_food', { cuisine: 'chicken' }).retail.look, 'chicken', 'cuisine picks the look');
assert.equal(tagged('fast_food', { name: 'Lavash Center', cuisine: 'doner' }).retail.trade, 'lavash', 'doner places are lavash trade');
assert.equal(tagged('cafe', { name: 'Shirin', tag: 'bakery' }).retail.trade, 'bakery', 'bakery tag');
assert.equal(tagged('pharmacy').retail.trade, 'pharm', 'pharmacy tag');
// apartment ground-floor shop rooms get a trade
const names = new Set(); for (let s = 0; s < 60; s++) names.add(FURNISH_HOOKS.shopRoom({ seed: s }, 0, { cells: [] }, s % 3, { kind: 'APT' }));
assert.ok(names.size >= 4, 'shop units in apartment blocks vary: ' + [...names].join(' '));
assert.equal(FURNISH_HOOKS.shopRoom({ seed: 1 }, 0, { cells: [] }, 0, { kind: 'APT', pois: [['pharmacy', 'x']] }), 'retail_unit_pharm', 'map POI decides the unit');
console.log(`retail_test: ${n} blueprints OK; picked ${JSON.stringify(pickCount)}; fullest ${(maxPerM2 * 100).toFixed(0)} % of budget (${worst})`);
