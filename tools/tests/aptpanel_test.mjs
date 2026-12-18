import assert from 'node:assert/strict';
import { loadAll, GENERATORS, PIECES, STYLES, assemble, CELL, STOREY } from '../../public/src/kit/load.js';
import { stairCells, allLevels } from '../../public/src/kit/grid.js';
import { G, RNG } from '../../public/src/kit/geo.js';

await loadAll((m) => console.error('loadAll:', m));

function makeMask(nx, nz, shape) {
  const mask = new Uint8Array(nx * nz);
  const a = Math.floor(nx / 3), b = Math.floor(nz / 2);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let on = 1;
      if (shape === 'L') on = !(i >= a && j < b);
      else if (shape === 'U') on = !(i >= a && i < nx - a && j < b);
      else if (shape === 'T') on = j >= b || (i >= a && i < nx - a);
      else if (shape === 'H') on = i < a || i >= nx - a || (j >= Math.floor(nz / 3) && j < nz - Math.floor(nz / 3));
      else if (shape === 'O') on = i < 2 || j < 2 || i >= nx - 2 || j >= nz - 2;
      mask[i + j * nx] = on ? 1 : 0;
    }
  }
  return mask;
}

function checkBuild(g, label) {
  const b = g.part();
  for (const [mat, s] of Object.entries(b.meshes)) {
    for (let i = 0; i < s.pos.length; i++) {
      if (!Number.isFinite(s.pos[i])) throw new Error(`NaN/Inf vertex in ${label} (${mat})`);
    }
  }
  return b.tris;
}

function checkStairs(bp, label) {
  const { nx, nz, levels } = bp;
  for (let k = 0; k < levels.length - 1; k++) {
    const L = levels[k], Lnext = levels[k + 1];
    for (const [si, sj, dir, cellsOpt] of L.stairs) {
      const len = cellsOpt || stairCells(L.h);
      const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0;
      const dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
      // Start cell must have floor on level k
      assert.ok(L.floor[si + sj * nx] === 1, `${label} L${k}: stair start (${si},${sj}) has no floor`);
      // Arrival cell on level k+1 is one cell past the flight end
      const ai = si + dx * len, aj = sj + dz * len;
      assert.ok(ai >= 0 && aj >= 0 && ai < nx && aj < nz, `${label} L${k}: stair arrival (${ai},${aj}) out of bounds`);
      assert.ok(Lnext.floor[ai + aj * nx] === 1, `${label} L${k}: stair arrival (${ai},${aj}) has no floor on L${k + 1}`);
      // Flight cells on level k+1 must be open (floor === 0)
      for (let d = 0; d < len; d++) {
        const fi = si + dx * d, fj = sj + dz * d;
        assert.equal(Lnext.floor[fi + fj * nx], 0, `${label} L${k}: L${k + 1} floor not cleared at (${fi},${fj}) above stair`);
      }
      // No interior partition wall crossing the flight or blocking start/arrival
      for (const [wi, wj, ax, face] of L.walls) {
        if (face !== 0) continue;
        if (dx === 0 && ax === 0 && wi === si) {
          const minJ = Math.min(sj, aj), maxJ = Math.max(sj, aj);
          assert.ok(!(wj > minJ && wj <= maxJ), `${label} L${k}: partition wall at (${wi},${wj},0) crosses stair`);
        }
      }
    }
  }
}

console.log('=== Per-piece triangle counts (aptpanel_brick / aptpanel_st_cream) ===');
const pieceNames = Object.keys(PIECES).filter((n) => n.startsWith('aptpanel_')).sort();
for (const pn of pieceNames) {
  const P = PIECES[pn];
  const stName = pn.startsWith('aptpanel_s') && pn !== 'aptpanel_stair' && !pn.startsWith('aptpanel_shop') && !pn.startsWith('aptpanel_shut') ? 'aptpanel_st_cream' : 'aptpanel_brick';
  const S = STYLES[stName];
  const g0 = new G(), g1 = new G();
  P.build(g0, 0, { style: S, h: STOREY, R: RNG(7), outside: true, ground: false, top: false, level: 1, opt: { seed: 7 }, bp: { base: 0.9 } });
  P.build(g1, 1, { style: S, h: STOREY, R: RNG(7), outside: true, ground: false, top: false, level: 1, opt: { seed: 7 }, bp: { base: 0.9 } });
  const t0 = checkBuild(g0, pn + ' lod0'), t1 = checkBuild(g1, pn + ' lod1');
  const ratio = t0 > 0 ? ((t1 / t0) * 100).toFixed(1) + '%' : '-';
  console.log(`  ${pn.padEnd(20)} (${P.type.padEnd(4)}): lod0=${String(t0).padStart(4)}  lod1=${String(t1).padStart(4)}  (${ratio})`);
}

console.log('\n=== Generator tests ===');
const cases = [
  { gen: 'aptpanel_walkup', nx: 39, nz: 8, levels: 4, shape: 'rect', shop: false, seeds: [1, 2, 3, 4, 5, 6] },
  { gen: 'aptpanel_walkup', nx: 39, nz: 8, levels: 5, shape: 'rect', shop: true, seeds: [1, 2, 3, 4] },
  { gen: 'aptpanel_walkup', nx: 20, nz: 8, levels: 3, shape: 'rect', shop: false, seeds: [1, 2, 3] },
  { gen: 'aptpanel_walkup', nx: 24, nz: 10, levels: 4, shape: 'L', shop: true, seeds: [1, 2] },
  { gen: 'aptpanel_walkup', nx: 24, nz: 10, levels: 4, shape: 'U', shop: false, seeds: [1, 2] },
  { gen: 'aptpanel_walkup', nx: 16, nz: 10, levels: 3, shape: 'O', shop: false, seeds: [1, 2] },
  { gen: 'aptpanel_stalinka', nx: 11, nz: 9, levels: 2, shape: 'rect', shop: false, seeds: [1, 2, 3] },
  { gen: 'aptpanel_stalinka', nx: 20, nz: 9, levels: 3, shape: 'rect', shop: true, seeds: [1, 2, 3] },
  { gen: 'aptpanel_stalinka', nx: 18, nz: 10, levels: 3, shape: 'L', shop: false, seeds: [1] },
];

let totalRuns = 0;
const LEAFED = { aptpanel_entr: 1, aptpanel_shopdoor: 2, aptpanel_bdoor: 1, aptpanel_sdoor: 1, aptpanel_shut: 1 }, leafed = {};   // leaves per piece
for (const tc of cases) {
  const mask = makeMask(tc.nx, tc.nz, tc.shape);
  for (const seed of tc.seeds) {
    const label = `${tc.gen} ${tc.nx}x${tc.nz} L${tc.levels} ${tc.shape} shop=${tc.shop ? 1 : 0} s=${seed}`;
    const bp = GENERATORS[tc.gen].gen({ nx: tc.nx, nz: tc.nz, mask, levels: tc.levels, struct: 'BLOCK', kind: 'APT', seed, shop: tc.shop });
    assert.ok(bp, `${label}: returned null`);

    const g0 = new G(), g1 = new G(), g2 = new G();
    const st0 = assemble(g0, bp, 0);
    assemble(g1, bp, 1);
    assemble(g2, bp, 2);

    const t0 = checkBuild(g0, label + ' lod0');
    const t1 = checkBuild(g1, label + ' lod1');
    const t2 = checkBuild(g2, label + ' lod2');
    checkStairs(bp, label);

    // entrance, shop and balcony doors are door leaves of their own (grid.js leafLook): open, shut, locked and pried like any door
    const leafKeys = new Set((st0.leaves || []).map((l) => l.key));
    allLevels(bp).forEach((L, k) => { for (const [i, j, ax, , pc] of L.walls) if (LEAFED[pc]) { const key = k + ':' + i + ':' + j + ':' + ax; assert.ok(leafKeys.has(key) && (LEAFED[pc] < 2 || leafKeys.has(key + 'b')), `${label}: ${pc} at ${key} has no door leaf`); leafed[pc] = (leafed[pc] || 0) + 1; } });
    const groundDoors = st0.doors.filter((d) => d[4] === 0);
    assert.ok(groundDoors.length >= 1, `${label}: no ground-floor exterior doors`);

    assert.ok(t1 < t0, `${label}: lod1 (${t1}) not cheaper than lod0 (${t0})`);
    assert.ok(t2 < t1, `${label}: lod2 (${t2}) not cheaper than lod1 (${t1})`);
    if (tc.gen === 'aptpanel_walkup' && tc.nx === 39 && tc.nz === 8 && tc.levels === 4 && !tc.shop) {
      // exterior (drawn within ~110 m) and interior (within ~45 m: floors, partitions, stairs, lamps, switches) budgeted apart
      const ge = new G(); assemble(ge, bp, 0, 'ext'); const te = checkBuild(ge, label + ' ext');
      const gi = new G(); assemble(gi, bp, 0, 'int'); const ti = checkBuild(gi, label + ' int');
      assert.ok(te < 40000, `${label}: exterior over 40k budget (${te} tris)`);
      assert.ok(ti < 30000, `${label}: interior over 30k budget (${ti} tris)`);
    }
    totalRuns++;
    if (seed === tc.seeds[0]) {
      console.log(`  PASS ${label.padEnd(50)} | style=${bp.style.padEnd(22)} | tris: lod0=${String(t0).padStart(5)}, lod1=${String(t1).padStart(5)}, lod2=${String(t2).padStart(4)} | doors=${groundDoors.length}`);
    }
  }
}

// Showcase generator
const showBp = GENERATORS.aptpanel_show.gen({ nx: 11, nz: 4, mask: makeMask(11, 4, 'rect'), levels: 2, struct: 'BLOCK', kind: 'aptpanel_brick', seed: 1 });
const gs0 = new G();
assemble(gs0, showBp, 0);
const showTris = checkBuild(gs0, 'aptpanel_show');
console.log(`  PASS aptpanel_show | tris=${showTris}`);
console.log(`  door leaves: ${JSON.stringify(leafed)}`);
assert.ok(leafed.aptpanel_entr > 0 && leafed.aptpanel_bdoor > 0, 'no entrance or balcony doors met');
console.log(`\nAll ${totalRuns + 1} tests passed!`);
