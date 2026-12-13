// Industrial family (public/src/kit/fam_industrial.js): pieces, every generator on many footprint shapes / sizes / seeds, real map footprints.
// Checks: no NaN, lod budgets, stairs land on floors and nothing crosses a flight, a ground-floor entrance on the street side when the
// footprint has one, every room of every level reachable from outside (doors, openings, stairs), furniture placed, use rules pick ind_*.
//   node tools/tests/industrial_test.mjs [--quick]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadAll, GENERATORS, PIECES, STYLES, assemble, pickGenerator, CELL } from '../../public/src/kit/load.js';
import { G, RNG } from '../../public/src/kit/geo.js';
import { stairCells, levelRooms, allLevels } from '../../public/src/kit/grid.js';

const QUICK = process.argv.includes('--quick');
const failed = await loadAll((m) => console.error('LOAD:', m));
assert.equal(failed.length, 0, 'All kit files should load cleanly');

function makeMask(nx, nz, shape, seed = 1) {
  const m = new Uint8Array(nx * nz), a = Math.floor(nx / 3), b = Math.floor(nz / 2), R = RNG(seed * 7 + 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let on = 1;
    if (shape === 'L') on = !(i >= a && j < b);
    else if (shape === 'U') on = !(i >= a && i < nx - a && j < b);
    else if (shape === 'T') on = j >= b || (i >= a && i < nx - a);
    else if (shape === 'H') on = i < a || i >= nx - a || (j >= Math.floor(nz / 3) && j < nz - Math.floor(nz / 3));
    else if (shape === 'O') on = !(i >= 3 && i < nx - 3 && j >= 3 && j < nz - 3);
    else if (shape === 'step') on = i + j < nx + nz / 3 && i - j < nx * 0.7;
    m[i + j * nx] = on ? 1 : 0;
  }
  if (shape === 'blob') { m.fill(0); for (let k = 0; k < 4; k++) { const w = R.int(2, Math.max(2, nx - 1)), d = R.int(2, Math.max(2, nz - 1)), i0 = R.int(0, nx - w), j0 = R.int(0, nz - d); for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) m[i + j * nx] = 1; } }
  return m;
}
function tris(g, label) {
  const part = g.part();
  for (const [mat, m] of Object.entries(part.meshes)) for (const v of m.pos) if (!Number.isFinite(v)) throw new Error(`NaN vertex in ${label} (${mat})`);
  return part.tris;
}
const dirStep = (dir) => [dir === 0 ? 1 : dir === 2 ? -1 : 0, dir === 1 ? 1 : dir === 3 ? -1 : 0];
function checkStairs(bp, label) {
  const { nx, nz } = bp, LV = allLevels(bp), inside = (fl, i, j) => fl && i >= 0 && j >= 0 && i < nx && j < nz && fl[i + j * nx] === 1;
  for (let k = 0; k < LV.length; k++) for (const [si, sj, dir, n] of LV[k].stairs || []) {
    const cells = n || stairCells(LV[k].h), [dx, dz] = dirStep(dir), U = LV[k + 1];
    assert.ok(U, `${label} L${k}: stair on the top level`);
    assert.ok(inside(LV[k].floor, si - dx, sj - dz), `${label} L${k}: stair foot (${si - dx},${sj - dz}) not on floor`);
    assert.ok(inside(U.floor, si + dx * cells, sj + dz * cells), `${label} L${k}: stair head not on L${k + 1} floor`);
    const set = new Set(); for (let d = 0; d < cells; d++) { const ci = si + dx * d, cj = sj + dz * d; set.add(ci + ',' + cj); assert.equal(U.floor[ci + cj * nx], 0, `${label} L${k + 1} floor not open over the flight`); }
    for (const Lv of [LV[k], U]) for (const [wi, wj, ax, face, piece] of Lv.walls) {
      if (face !== 0) continue; const P = PIECES[piece]; if (P && (P.open === 'opening' || P.open === 'door')) continue;
      if (ax === 0 && set.has(`${wi},${wj - 1}`) && set.has(`${wi},${wj}`)) throw new Error(`${label}: wall ${piece} crosses a flight at (${wi},${wj})`);
      if (ax === 1 && set.has(`${wi - 1},${wj}`) && set.has(`${wi},${wj}`)) throw new Error(`${label}: wall ${piece} crosses a flight at (${wi},${wj})`);
    }
  }
}
// every room of every level reachable from the street through doors / openings / low walls and stairs
function checkReach(bp, label) {
  const { nx, nz } = bp, LV = allLevels(bp), RM = LV.map((_, k) => levelRooms(bp, k)), seen = LV.map((_, k) => new Uint8Array(RM[k].rooms.length));
  const pass = (P) => P && (P.open === 'door' || P.open === 'opening' || P.blocks === false || P.name === 'arch');
  const q = [];
  const visit = (k, r) => { if (r >= 0 && !seen[k][r]) { seen[k][r] = 1; q.push([k, r]); } };
  const sides = (i, j, ax) => (ax === 0 ? [[i, j - 1], [i, j]] : [[i - 1, j], [i, j]]);
  const roomAt = (k, i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? RM[k].id[i + j * nx] : -1);
  let ext = 0;
  for (let k = 0; k < LV.length; k++) for (const [i, j, ax, face, piece] of LV[k].walls) {
    const P = PIECES[piece]; if (!pass(P) || face === 0) continue; const n = Math.max(1, P.cells || 1);
    for (let t = 0; t < n; t++) { const ei = ax ? i : i + t, ej = ax ? j + t : j; for (const [a, b] of sides(ei, ej, ax)) { const r = roomAt(k, a, b); if (r >= 0 && (k === 0 || P.blocks !== false)) { if (k === 0) ext++; if (k === 0) visit(k, r); } } }
  }
  while (q.length) {
    const [k, r] = q.pop();
    for (const [i, j, ax, face, piece] of LV[k].walls) { const P = PIECES[piece]; if (!pass(P) || face !== 0) continue; const n = Math.max(1, P.cells || 1);
      for (let t = 0; t < n; t++) { const ei = ax ? i : i + t, ej = ax ? j + t : j; const [A, B] = sides(ei, ej, ax), ra = roomAt(k, ...A), rb = roomAt(k, ...B); if (ra === r) visit(k, rb); if (rb === r) visit(k, ra); } }
    for (const kk of [k - 1, k]) { if (kk < 0 || kk + 1 >= LV.length) continue;
      for (const [si, sj, dir, n] of LV[kk].stairs || []) { const len = n || stairCells(LV[kk].h), [dx, dz] = dirStep(dir), foot = roomAt(kk, si - dx, sj - dz), head = roomAt(kk + 1, si + dx * len, sj + dz * len);
        if (kk === k && foot === r) visit(kk + 1, head); if (kk + 1 === k && head === r) visit(kk, foot); } }
  }
  assert.ok(ext > 0, `${label}: no entrance on the ground floor`);
  for (let k = 0; k < LV.length; k++) RM[k].rooms.forEach((room, r) => assert.ok(seen[k][r], `${label}: level ${k} room ${r} (${room.cells.length} cells) cannot be reached`));
}
function frontDoor(bp, mask) {           // when the footprint has street-side (+z) edges, an entrance on one of them or beside them
  const L0 = bp.levels[0]; const pass = (p) => PIECES[p] && (PIECES[p].open === 'door' || PIECES[p].open === 'opening');
  const any = L0.walls.some(([, , , face, p]) => face !== 0 && pass(p)), front = L0.walls.some(([, , ax, face, p]) => ax === 0 && face > 0 && pass(p));
  return { any, front };
}

// ---------------------------------------------------------------------------------------------------------------- pieces
console.log('--- pieces (lod 0 / lod 1 triangles, in a few styles) ---');
const pieces = Object.keys(PIECES).filter((n) => n.startsWith('ind_'));
for (const pn of pieces) {
  const P = PIECES[pn]; let worst = 0, t0max = 0;
  for (const st of ['ind_panel_grey', 'ind_brick', 'ind_sand_blue', 'ind_metal_green']) {
    const t = [];
    for (let lod = 0; lod < P.lods; lod++) { const g = new G(); P.build(g, lod, { style: STYLES[st], h: 6.0, R: RNG(7), outside: true, ground: true, top: true, level: 0, opt: {}, cells: P.cells || 1, bp: { base: 0.15 } }); t.push(tris(g, pn)); }
    t0max = Math.max(t0max, t[0]); if (P.lods > 1 && t[0] > 40) worst = Math.max(worst, t[1] / t[0]);
    assert.ok(t[0] <= 260 * (P.cells || 1) + 120, `${pn} (${st}): lod0 ${t[0]} triangles over budget`);
  }
  assert.ok(worst <= 0.3, `${pn}: lod1 is ${(worst * 100).toFixed(0)} % of lod0`);
  console.log(`  ${pn.padEnd(18)} lod0<=${String(t0max).padStart(4)}  lod1/lod0<=${(worst * 100).toFixed(0)}%`);
}

// ---------------------------------------------------------------------------------------------------------------- generators
const CASES = {
  ind_hall: [[40, 16, 1], [24, 12, 2], [60, 30, 1], [12, 8, 1]], ind_wh: [[40, 20, 1], [70, 36, 2], [20, 14, 1]], ind_boiler: [[16, 10, 1], [24, 12, 2]],
  ind_ws: [[10, 6, 1], [16, 8, 1], [6, 4, 1]], ind_autoservice: [[16, 8, 1], [24, 10, 1], [8, 5, 1]], ind_carwash: [[18, 8, 1], [12, 6, 1]],
  ind_garage: [[40, 4, 1], [30, 9, 1], [2, 4, 1], [6, 20, 1]], ind_shed: [[4, 3, 1], [6, 6, 1], [2, 2, 1], [8, 5, 1]], ind_tp: [[2, 2, 1], [4, 3, 1], [6, 5, 1]],
  ind_admin: [[24, 9, 3], [30, 14, 4], [16, 12, 5]], ind_admin2: [[20, 9, 2], [14, 10, 2]], ind_office: [[20, 10, 2], [12, 8, 1]], ind_site: [[20, 10, 5], [12, 8, 2], [30, 20, 8]],
};
const STRUCT = { ind_garage: 'SMALL', ind_shed: 'SMALL', ind_tp: 'SMALL', ind_site: 'CONSTRUCTION', ind_autoservice: 'PUBLIC', ind_carwash: 'PUBLIC' };
const KIND = { ind_garage: 'SHED', ind_shed: 'SHED', ind_tp: 'SHED', ind_site: 'CONSTRUCTION', ind_autoservice: 'HARDWARE', ind_carwash: 'HARDWARE', ind_office: 'OFFICE' };
const SHAPES = QUICK ? ['rect', 'L', 'blob'] : ['rect', 'L', 'U', 'T', 'H', 'O', 'step', 'blob'];
const SEEDS = QUICK ? [1, 2] : [1, 2, 3, 4];
const stats = {}; let built = 0, furnished = 0;
function exercise(gname, spec, label, quiet) {
  const bp = GENERATORS[gname].gen(spec); if (!bp) return null;
  bp.use = { kind: spec.kind, struct: spec.struct };
  checkStairs(bp, label); checkReach(bp, label);
  const t = [];
  let st0 = null;
  for (let lod = 0; lod <= 2; lod++) { const g = new G(); const st = assemble(g, bp, lod); if (!lod) st0 = st; t.push(tris(g, `${label} lod${lod}`)); }
  const ge = new G(); assemble(ge, bp, 0, 'ext'); const te = tris(ge, label + ' ext');
  const area = spec.mask.reduce((a, v) => a + v, 0) * CELL * CELL, edges = bp.levels.reduce((a, L) => a + L.walls.length, 0);
  assert.ok(t[0] < Math.max(9000, edges * 260 + area * 1.6), `${label}: lod0 ${t[0]} over budget (${edges} wall pieces)`);
  assert.ok(te < 80000 && t[0] < 120000, `${label}: lod0 ${t[0]} / exterior ${te} over the block budget`);
  assert.ok(t[1] <= Math.max(700, t[0] * 0.3), `${label}: lod1 ${t[1]} > 30 % of lod0 ${t[0]}`);
  assert.ok(t[2] <= Math.max(600, t[0] * 0.12), `${label}: lod2 ${t[2]} too heavy`);
  const fd = frontDoor(bp, spec.mask), hasFront = spec.mask.some((v, c) => v && (Math.floor(c / spec.nx) === spec.nz - 1 || !spec.mask[c + spec.nx]));
  assert.ok(fd.any, `${label}: no outside door`);
  if (hasFront && gname !== 'ind_garage' && gname !== 'ind_tp' && gname !== 'ind_shed') assert.ok(fd.front || !spec.mask.some((v, c) => v && Math.floor(c / spec.nx) === spec.nz - 1), `${label}: no entrance on the street side`);
  const f = st0.furniture.length; if (f) furnished++; built++;
  const s = (stats[gname] ||= { n: 0, t0: 0, t1: 0, t2: 0, f: 0, max: 0 }); s.n++; s.t0 += t[0]; s.t1 += t[1]; s.t2 += t[2]; s.f += f; s.max = Math.max(s.max, t[0]);
  if (!quiet) console.log(`  ${label.padEnd(40)} lod0=${String(t[0]).padStart(6)} ext=${String(te).padStart(6)} lod1=${String(t[1]).padStart(5)} lod2=${String(t[2]).padStart(4)} furn=${f} lv=${bp.levels.length}`);
  return bp;
}
console.log('\n--- generators x shapes x seeds ---');
for (const [gname, list] of Object.entries(CASES)) {
  let ok = 0, tried = 0;
  for (const [nx, nz, levels] of list) for (const shape of SHAPES) for (const seed of SEEDS) {
    if ((shape === 'O' && (nx < 8 || nz < 8)) || (shape !== 'rect' && (nx < 4 || nz < 4))) continue;
    const mask = makeMask(nx, nz, shape, seed); if (!mask.some(Boolean)) continue; tried++;
    const spec = { nx, nz, mask, levels, struct: STRUCT[gname] || 'INDUSTRIAL', kind: KIND[gname] || 'INDUSTRIAL', seed: seed * 1009 + nx * 31 + nz };
    if (exercise(gname, spec, `${gname} ${nx}x${nz} ${shape} L${levels} s${seed}`, !(seed === 1 && (shape === 'rect' || shape === 'L')))) ok++;
  }
  assert.ok(ok >= tried * 0.6, `${gname}: declined ${tried - ok} of ${tried}`);
}

// ---------------------------------------------------------------------------------------------------------------- use rules
console.log('\n--- use rules: map-like specs pick an industrial generator ---');
const picks = {};
for (let seed = 1; seed <= (QUICK ? 60 : 200); seed++) {
  const R = RNG(seed), sm = [['INDUSTRIAL', 'INDUSTRIAL'], ['INDUSTRIAL', 'INDUSTRIAL'], ['SMALL', 'SHED'], ['INDUSTRIAL', 'OFFICE'], ['PUBLIC', 'HARDWARE'], ['CONSTRUCTION', 'CONSTRUCTION']][seed % 6];
  const nx = R.int(2, 50), nz = R.int(2, 30), levels = sm[0] === 'CONSTRUCTION' ? R.int(2, 7) : sm[0] === 'PUBLIC' ? 1 : nx * nz * 2.25 > 400 ? 2 : 1;
  const spec = { nx, nz, mask: makeMask(nx, nz, R.pick(['rect', 'rect', 'L', 'blob']), seed), levels, struct: sm[0], kind: sm[1], seed };
  const bp = pickGenerator(spec); assert.ok(bp, `no blueprint for ${sm} ${nx}x${nz}`);
  (picks[bp.gen] ||= 0); picks[bp.gen]++;
  if (sm[0] !== 'PUBLIC') assert.ok(bp.gen && bp.gen.startsWith('ind_'), `${sm.join('/')} ${nx}x${nz} L${levels} fell to ${bp.gen}`);
}
console.log('  ', JSON.stringify(picks));

// ---------------------------------------------------------------------------------------------------------------- real map footprints
console.log('\n--- real map footprints ---');
const meta = JSON.parse(fs.readFileSync(new URL('../../public/world/meta.json', import.meta.url)));
const dir = new URL('../../public/world/tiles/', import.meta.url), files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const want = QUICK ? 120 : 500, served = {}; let seen = 0, t0 = Date.now();
for (let fi = 0; fi < files.length && seen < want; fi += 7) {
  const j = JSON.parse(fs.readFileSync(new URL(files[fi], dir)));
  for (const r of j.b || []) {
    const [, , , , nx, nz, levels, seed, flags, kind, struct, runs] = r, S = meta.structs[struct], K = meta.kinds[kind];
    if (!(S === 'INDUSTRIAL' || S === 'CONSTRUCTION' || (S === 'SMALL' && K === 'SHED') || K === 'HARDWARE')) continue;
    const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
    const spec = { nx, nz, mask, levels, kind: K, struct: S, seed, shop: !!(flags & 1) };
    const bp = pickGenerator(spec); if (!bp || !bp.gen || !bp.gen.startsWith('ind_')) { (served[bp?.gen || 'none'] ||= 0); served[bp?.gen || 'none']++; continue; }
    (served[bp.gen] ||= 0); served[bp.gen]++;
    exercise(bp.gen, spec, `map ${files[fi]} ${S}/${K} ${nx}x${nz} L${levels}`, true); seen++;
    if (seen >= want) break;
  }
}
console.log(`   ${seen} map buildings checked in ${((Date.now() - t0) / 1000).toFixed(1)} s:`, JSON.stringify(served));

console.log('\n--- averages per generator ---');
for (const [n, s] of Object.entries(stats)) console.log(`  ${n.padEnd(16)} n=${String(s.n).padStart(4)} lod0 avg ${Math.round(s.t0 / s.n)} max ${s.max}  lod1 ${Math.round(s.t1 / s.n)}  lod2 ${Math.round(s.t2 / s.n)}  furniture ${(s.f / s.n).toFixed(1)}`);
assert.ok(furnished >= built * 0.6, `only ${furnished} of ${built} buildings got furniture`);
console.log(`\nindustrial: all passed (${built} blueprints)`);
