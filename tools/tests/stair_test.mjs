// Stairs are walkable: node tools/tests/stair_test.mjs [tiles...]   (prints failures; exit 1 if any)
// For real buildings from the map, every flight (basement included) is checked for:
//   - no wall of its own level across the flight (between two of its cells), none across its foot
//   - no wall of the level above across its head, and a floor cell to step onto at the head
//   - every flight cell inside the building
import fs from 'node:fs';
import { loadAll, pickGenerator, GENERATORS } from '../../public/src/kit/load.js';
import { PIECES, stairCells, allLevels, fixEntrances } from '../../public/src/kit/grid.js';
import { maybeBasement } from '../../public/src/kit/grid_base.js';
await loadAll();
const meta = JSON.parse(fs.readFileSync(new URL('../../public/world/meta.json', import.meta.url)));
const tiles = process.argv.slice(2).length ? process.argv.slice(2).map((s) => s.split(',').map(Number)) : [[2, -5], [-32, 20], [10, 7], [-16, -10], [1, 6], [1, 2]];
const fails = {}; let flights = 0, buildings = 0;
const solid = (piece) => { const P = PIECES[piece]; return P && P.open !== 'opening' && P.name !== 'arch' && P.open !== 'door'; };
// walls of a level as edge keys: 'x,i,j' = edge on x = i (between cells i-1 and i) at row j;  'z,i,j' = edge on z = j at column i
function edges(L) {
  const E = new Map();
  for (const [i, j, axis, face, piece] of L.walls) { const P = PIECES[piece]; if (!P) continue; const n = Math.max(1, P.cells || 1);
    for (let d = 0; d < n; d++) E.set(axis ? `x,${i},${j + d}` : `z,${i + d},${j}`, piece); }
  return E;
}
function check(bp, label) {
  buildings++; fixEntrances(bp);
  const LV = allLevels(bp), nx = bp.nx, nz = bp.nz;
  const bad = (why) => { (fails[why] || (fails[why] = [])).push(label); };
  for (let k = 0; k < LV.length; k++) {
    const L = LV[k], up = LV[k + 1], E = edges(L), EU = up ? edges(up) : null;
    for (const [i, j, dir, n] of L.stairs || []) {
      flights++; const len = n || stairCells(L.h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
      const cell = (d) => [i + dx * d, j + dz * d];
      // the edge between cell d-1 and d along the flight
      const edge = (d) => { const [ci, cj] = cell(d); return dx > 0 ? `x,${ci},${cj}` : dx < 0 ? `x,${ci + 1},${cj}` : dz > 0 ? `z,${ci},${cj}` : `z,${ci},${cj + 1}`; };
      const below = new Set(); if (k) for (const [bi, bj, bd, bn] of LV[k - 1].stairs || []) for (let d = 0; d < (bn || stairCells(LV[k - 1].h)); d++) below.add((bi + (bd === 0 ? d : bd === 2 ? -d : 0)) + ',' + (bj + (bd === 1 ? d : bd === 3 ? -d : 0)));
      const own = new Set(); for (const [bi, bj, bd, bn] of L.stairs || []) for (let d = 0; d < (bn || stairCells(L.h)); d++) own.add((bi + (bd === 0 ? d : bd === 2 ? -d : 0)) + ',' + (bj + (bd === 1 ? d : bd === 3 ? -d : 0)));
      const inside = (Lv, ci, cj) => ci >= 0 && cj >= 0 && ci < nx && cj < nz && Lv.floor && Lv.floor[ci + cj * nx];
      for (let d = 0; d < len; d++) { const [ci, cj] = cell(d); if (!inside(L, ci, cj) && !below.has(ci + ',' + cj)) { bad('flight off its floor'); break; } }
      for (const [Lv, nm] of up ? [[L, 'own level'], [up, 'level above']] : [[L, 'own level']]) { const Ev = Lv === L ? E : EU; for (let d = 1; d < len; d++) if (solid(Ev.get(edge(d)))) { bad(`wall across the flight, ${nm} (${Ev.get(edge(d))})`); break; } }
      if (solid(E.get(edge(0)))) {
        const [fi, fj] = cell(0), sides = dx ? [[`z,${fi},${fj}`, fi, fj - 1], [`z,${fi},${fj + 1}`, fi, fj + 1]] : [[`x,${fi},${fj}`, fi - 1, fj], [`x,${fi + 1},${fj}`, fi + 1, fj]];
        if (!sides.some(([e, ni, nj]) => inside(L, ni, nj) && !own.has(ni + ',' + nj) && !solid(E.get(e)))) bad(`foot closed (${E.get(edge(0))})`);
      }
      if (up) {
        const he = edge(len); if (solid(EU.get(he))) bad(`wall across the head (${EU.get(he)})`);
        const [hi, hj] = cell(len); if (!inside(up, hi, hj)) bad('no floor at the head');
      }
    }
  }
}
for (const [tx, tz] of tiles) {
  const j = JSON.parse(fs.readFileSync(new URL(`../../public/world/tiles/${tx}_${tz}.json`, import.meta.url)));
  (j.b || []).forEach((r, bi) => {
    const [x, z, y, a, nx, nz, lv, seed, flags, kind, struct, runs] = r; const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
    const spec = { nx, nz, mask, levels: lv, kind: meta.kinds[kind], struct: meta.structs[struct], seed, shop: !!(flags & 1) };
    let bp = null; try { bp = pickGenerator(spec); } catch (e) { bp = GENERATORS.generic.gen(spec); } if (!bp) return;
    bp.use = { kind: spec.kind, struct: spec.struct, shop: spec.shop }; maybeBasement(bp, bp.use); check(bp, `${tx},${tz} b${bi} ${bp.family || ''}${spec.kind}/${spec.struct}`);
  });
  (j.hp || []).slice(0, 60).forEach((r, pi) => {
    const [ai, , , , , W, D, seed, flags, verge] = r; const p = { arch: meta.archetypes[ai], W: W / 10, D: D / 10, seed, left: !!(flags & 1), right: !!(flags & 2), rear: !!(flags & 4), narrow: !!(flags & 8), gas: (flags >> 4) & 3, verge: verge / 10 };
    const bp = GENERATORS.plot.gen({ struct: 'PLOT', kind: 'HOUSE', nx: 8, nz: 12, mask: new Uint8Array(96).fill(1), levels: 1, seed, plot: p }); bp.use = { kind: 'HOUSE', struct: 'PLOT' }; maybeBasement(bp, bp.use); check(bp, `${tx},${tz} plot${pi} ${p.arch}`);
  });
}
const nf = Object.values(fails).reduce((a, b) => a + b.length, 0);
for (const [why, l] of Object.entries(fails)) console.log(`${l.length} x ${why}: ${[...new Set(l)].slice(0, 5).join(' | ')}`);
console.log(nf ? `stairs: ${nf} problems in ${flights} flights of ${buildings} buildings` : `stairs: all passed (${flights} flights, ${buildings} buildings)`);
process.exit(nf ? 1 : 0);
