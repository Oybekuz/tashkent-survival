import assert from 'node:assert/strict';
import { loadAll, GENERATORS, PIECES, STYLES, assemble, CELL } from '../../public/src/kit/load.js';
import { getPart } from '../../public/src/kit/index.js';
import { G, RNG } from '../../public/src/kit/geo.js';
import { stairCells } from '../../public/src/kit/grid.js';

const failed = await loadAll((m) => console.error('LOAD:', m));
assert.equal(failed.length, 0, 'All kit files should load cleanly');

function makeMask(nx, nz, shape) {
  const mask = new Uint8Array(nx * nz);
  const a = Math.floor(nx / 3), b = Math.floor(nz / 2);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let on = 1;
      if (shape === 'L') on = !(i >= a && j < b);
      else if (shape === 'U') on = !(i >= a && i < nx - a && j < b);
      mask[i + j * nx] = on ? 1 : 0;
    }
  }
  return mask;
}

function checkNoNaN(g, label) {
  const part = g.part();
  for (const [mat, m] of Object.entries(part.meshes)) {
    for (let i = 0; i < m.pos.length; i++) {
      if (!Number.isFinite(m.pos[i])) throw new Error(`NaN/Inf vertex in ${label} mat=${mat}`);
    }
    for (let i = 0; i < m.nor.length; i++) {
      if (!Number.isFinite(m.nor[i])) throw new Error(`NaN/Inf normal in ${label} mat=${mat}`);
    }
  }
  return part.tris;
}

function checkStairs(bp, label) {
  const { nx, nz } = bp;
  const inside = (fl, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && fl[i + j * nx] === 1;
  for (let k = 0; k < bp.levels.length - 1; k++) {
    const L = bp.levels[k], Lnext = bp.levels[k + 1];
    for (const [si, sj, dir, n] of L.stairs) {
      const cells = n || stairCells(L.h);
      const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0;
      const dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
      const startI = si - dx, startJ = sj - dz;
      const endI = si + dx * cells, endJ = sj + dz * cells;
      assert.ok(inside(L.floor, startI, startJ), `${label} L${k}: stair start (${startI},${startJ}) not on floor`);
      assert.ok(inside(Lnext.floor, endI, endJ), `${label} L${k}: stair arrival (${endI},${endJ}) not on L${k + 1} floor`);
      for (let d = 0; d < cells; d++) {
        const ci = si + dx * d, cj = sj + dz * d;
        assert.equal(Lnext.floor[ci + cj * nx], 0, `${label} L${k}: L${k + 1} floor not open at (${ci},${cj})`);
      }
      // Check no solid interior wall crosses the flight cells
      const flightSet = new Set();
      for (let d = 0; d < cells; d++) flightSet.add(`${si + dx * d},${sj + dz * d}`);
      for (const [wi, wj, ax, face, piece] of L.walls) {
        if (face !== 0 || piece === 'rail') continue;
        if (ax === 1 && dx === 0) {
          // wall along z at x = wi; blocks flight if wi === si + 1? No, only if crossing inside flight
        }
        if (ax === 0 && dz !== 0) {
          // wall along x at z = wj; crosses flight in col wi if flightSet has both (wi, wj-1) and (wi, wj)
          if (flightSet.has(`${wi},${wj - 1}`) && flightSet.has(`${wi},${wj}`)) {
            throw new Error(`${label} L${k}: wall ${piece} crosses stair flight at (${wi},${wj})`);
          }
        }
        if (ax === 1 && dx !== 0) {
          if (flightSet.has(`${wi - 1},${wj}`) && flightSet.has(`${wi},${wj}`)) {
            throw new Error(`${label} L${k}: wall ${piece} crosses stair flight at (${wi},${wj})`);
          }
        }
      }
    }
  }
}

console.log('--- Checking per-piece triangle counts (lod 0 vs lod 1) ---');
const apt9Pieces = Object.keys(PIECES).filter((n) => n.startsWith('apt9_'));
for (const pn of apt9Pieces) {
  const P = PIECES[pn];
  const triCounts = [];
  for (let lod = 0; lod < P.lods; lod++) {
    const g = new G();
    P.build(g, lod, { style: STYLES.apt9_band_ochre, h: pn === 'apt9_attic' ? 1.5 : pn.startsWith('apt9_shop') || pn === 'apt9_shutter' ? 4.5 : 3.0, R: RNG(7), outside: true, ground: false, top: false, level: 1, opt: { base: 1.2 }, cells: P.cells || 1 });
    const tris = checkNoNaN(g, `${pn}_lod${lod}`);
    triCounts.push(tris);
  }
  if (P.lods > 1 && triCounts[0] > 10) {
    const ratio = triCounts[1] / triCounts[0];
    assert.ok(ratio <= 0.25, `${pn} lod1/lod0 ratio too high: ${triCounts[1]}/${triCounts[0]} (${(ratio * 100).toFixed(1)}%)`);
  }
  console.log(`  ${pn.padEnd(20)} lod0=${String(triCounts[0]).padStart(4)}  lod1=${triCounts[1] ?? '-'}`);
}

console.log('\n--- Checking generators across footprints, levels, shop, and seeds ---');
const gens = ['apt9_band', 'apt9_lattice', 'apt9_orn', 'apt9_white'];
const cases = [
  { name: 'rect40x9_L9', nx: 40, nz: 9, shape: 'rect', levels: 9, shop: false },
  { name: 'rect40x9_L9_shop', nx: 40, nz: 9, shape: 'rect', levels: 9, shop: true },
  { name: 'rect27x8_L6', nx: 27, nz: 8, shape: 'rect', levels: 6, shop: false },
  { name: 'L40x22_L10', nx: 40, nz: 22, shape: 'L', levels: 10, shop: true },
  { name: 'U40x22_L9', nx: 40, nz: 22, shape: 'U', levels: 9, shop: false },
];

for (const gname of gens) {
  for (const tc of cases) {
    for (const seed of [1, 2, 3]) {
      const mask = makeMask(tc.nx, tc.nz, tc.shape);
      const spec = { nx: tc.nx, nz: tc.nz, mask, levels: tc.levels, struct: 'BLOCK', kind: 'APT', seed, shop: tc.shop };
      const bp = GENERATORS[gname].gen(spec);
      const label = `${gname} ${tc.name} s=${seed}`;
      assert.ok(bp, `${label} should not decline`);
      checkStairs(bp, label);
      const tris = [];
      let st0 = null;
      for (let lod = 0; lod <= 2; lod++) {
        const g = new G();
        const st = assemble(g, bp, lod);
        if (lod === 0) st0 = st;
        tris.push(checkNoNaN(g, `${label}_lod${lod}`));
      }
      assert.ok(st0.doors.some((d) => d[4] === 0), `${label}: must have ground-floor doors`);
      assert.ok(tris[1] < tris[0] * 0.25, `${label}: lod1 (${tris[1]}) must be < 25% of lod0 (${tris[0]})`);
      if (tc.name === 'rect40x9_L9') {
        // the world draws the exterior within ~110 m and the interior (floors, partitions, stairs, lamps, switches) only within ~45 m:
        // budget them separately
        const ge = new G(); assemble(ge, bp, 0, 'ext'); const te = checkNoNaN(ge, label + '_ext');
        const gi = new G(); assemble(gi, bp, 0, 'int'); const ti = checkNoNaN(gi, label + '_int');
        assert.ok(te < 80000, `${label}: exterior lod0 (${te}) exceeds 80,000 budget`);
        assert.ok(ti < 72000, `${label}: interior lod0 (${ti}) exceeds 72,000 budget`);   // stair cores (solid steps, railings), slab edges + guard rails at openings, ceilings
        if (seed === 1) console.log(`  ${label.padEnd(32)} exterior=${te}  interior=${ti}`);
      }
      if (seed === 1) {
        console.log(`  ${label.padEnd(32)} lod0=${String(tris[0]).padStart(6)}  lod1=${String(tris[1]).padStart(5)} (${(tris[1] / tris[0] * 100).toFixed(1)}%)  lod2=${String(tris[2]).padStart(4)}  doors=${st0.doors.length}`);
      }
    }
  }
}

console.log('\n--- Checking decline rules ---');
assert.equal(GENERATORS.apt9_band.gen({ nx: 10, nz: 8, mask: makeMask(10, 8, 'rect'), levels: 9, struct: 'BLOCK', kind: 'APT', seed: 1 }), null, 'Short wing (<12) must decline');
assert.equal(GENERATORS.apt9_band.gen({ nx: 20, nz: 6, mask: makeMask(20, 6, 'rect'), levels: 9, struct: 'BLOCK', kind: 'APT', seed: 1 }), null, 'Narrow wing (<7) must decline');
assert.equal(GENERATORS.apt9_band.gen({ nx: 20, nz: 14, mask: makeMask(20, 14, 'rect'), levels: 9, struct: 'BLOCK', kind: 'APT', seed: 1 }), null, 'Deep wing (>13) must decline');
console.log('All tests passed!');
