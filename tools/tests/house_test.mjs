import { loadAll, GENERATORS, assemble } from '../../public/src/kit/load.js';
import { G, RNG } from '../../public/src/kit/geo.js';
import { CELL, PIECES } from '../../public/src/kit/grid.js';
import { ARCHETYPES, planPlot, plotBlueprint, plotTreeSpots, plot } from '../../public/src/kit/fam_house.js';

await loadAll((m) => { throw new Error('loadAll failed: ' + m); });

function triCount(g) {
  let t = 0;
  for (const b of g.b.values()) t += b.i.length / 3;
  return t;
}

function checkNoNaN(g, label) {
  for (const [mat, b] of g.b.entries()) {
    for (let k = 0; k < b.p.length; k++) {
      if (!Number.isFinite(b.p[k])) throw new Error(`NaN/Inf vertex in ${label} (${mat})`);
    }
    for (let k = 0; k < b.n.length; k++) {
      if (!Number.isFinite(b.n[k])) throw new Error(`NaN/Inf normal in ${label} (${mat})`);
    }
  }
}

function checkStairs(bp, label) {
  if (bp.levels.length < 2) return;
  const L0 = bp.levels[0], L1 = bp.levels[1], nx = bp.nx, nz = bp.nz;
  for (const [si, sj, dir, len] of L0.stairs) {
    const dx = dir === 0 ? 1 : dir === 2 ? -1 : 0;
    const dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
    if (!L0.floor[si + sj * nx]) throw new Error(`Stair start not on L0 floor: ${label}`);
    for (let d = 0; d < len; d++) {
      const ci = si + dx * d, cj = sj + dz * d;
      if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) throw new Error(`Stair out of bounds: ${label}`);
      if (L1.floor[ci + cj * nx]) throw new Error(`Stair flight cell (${ci},${cj}) not open on L1 floor: ${label}`);
    }
    const ai = si + dx * len, aj = sj + dz * len;
    if (ai < 0 || aj < 0 || ai >= nx || aj >= nz || !L1.floor[ai + aj * nx]) {
      throw new Error(`Stair arrival (${ai},${aj}) has no L1 floor: ${label}`);
    }
  }
}

function checkStreetEntry(st, bp, label) {
  const streetZ = bp.nz * CELL;
  const hasEntry = st.doors.some(([x, z, yaw, w, lv]) => lv === 0 && Math.abs(z - streetZ) < 0.8);
  if (!hasEntry) throw new Error(`No street-side gate/door found: ${label}`);
}

const stats = {
  total: 0,
  lod0: { sum: 0, max: 0, worst: '' },
  lod1: { sum: 0, max: 0, worst: '' },
  lod2: { sum: 0, max: 0, worst: '' },
  byArch: {},
};

const R = RNG(42);

// 1. Test all 19 archetypes x 10 random sizes/flags each = 190 plots
for (const arch of ARCHETYPES) {
  stats.byArch[arch] = { count: 0, lod0Sum: 0, lod0Max: 0, lod1Max: 0, lod2Max: 0 };
  for (let t = 0; t < 10; t++) {
    const W = R.range(6, 25);
    const D = R.range(10, 50);
    const p = {
      arch,
      W,
      D,
      seed: (t + 1) * 997 + arch.charCodeAt(0) * 31 + arch.charCodeAt(1),
      left: R.chance(0.5),
      right: R.chance(0.5),
      rear: R.chance(0.5),
      narrow: R.chance(0.2),
      gas: R.int(0, 3),
      verge: R.range(0, 5),
    };
    const label = `${arch} W=${W.toFixed(1)} D=${D.toFixed(1)} seed=${p.seed}`;
    const bp = plotBlueprint(p);
    checkStairs(bp, label);

    const g0 = new G();
    const st0 = assemble(g0, bp, 0);
    checkNoNaN(g0, label + ' lod0');
    checkStreetEntry(st0, bp, label);
    const t0 = triCount(g0);

    const g1 = new G();
    assemble(g1, bp, 1);
    checkNoNaN(g1, label + ' lod1');
    const t1 = triCount(g1);

    const g2 = new G();
    assemble(g2, bp, 2);
    checkNoNaN(g2, label + ' lod2');
    const t2 = triCount(g2);

    const spots = plotTreeSpots(p);
    if (!Array.isArray(spots)) throw new Error('plotTreeSpots failed');

    stats.total++;
    stats.lod0.sum += t0; if (t0 > stats.lod0.max) { stats.lod0.max = t0; stats.lod0.worst = label; }
    stats.lod1.sum += t1; if (t1 > stats.lod1.max) { stats.lod1.max = t1; stats.lod1.worst = label; }
    stats.lod2.sum += t2; if (t2 > stats.lod2.max) { stats.lod2.max = t2; stats.lod2.worst = label; }

    const ba = stats.byArch[arch];
    ba.count++;
    ba.lod0Sum += t0;
    if (t0 > ba.lod0Max) ba.lod0Max = t0;
    if (t1 > ba.lod1Max) ba.lod1Max = t1;
    if (t2 > ba.lod2Max) ba.lod2Max = t2;
  }
}

// 1b. Gate passages (darvozaxona, 2026-12-03): a gate in the house's street wall leads through a covered passage to the yard. For
// every plot with one: no ground floor, stairs or ground-floor furniture in it, and every ground-floor room reachable from the yard through doors
// (walls and windows block; doors, openings and low fences do not; checked after assemble, which settles the entrances).
function groundReach(bp) {
  const { nx, nz } = bp, L0 = bp.levels[0], N = nx * nz, cut = new Set();
  for (const [i, j, axis, , piece] of L0.walls) {
    const P = PIECES[piece]; if (!P || P.open === 'door' || P.open === 'opening' || P.blocks === false) continue;
    for (let t = 0; t < Math.max(1, P.cells || 1); t++) cut.add(axis === 0 ? `h${i + t},${j}` : `v${i},${j + t}`);
  }
  const seen = new Uint8Array(N), q = []; for (let c = 0; c < N; c++) if (!L0.floor[c]) { seen[c] = 1; q.push(c); }
  while (q.length) {
    const c = q.pop(), i = c % nx, j = (c - i) / nx;
    for (const [ni, nj, k] of [[i + 1, j, `v${i + 1},${j}`], [i - 1, j, `v${i},${j}`], [i, j + 1, `h${i},${j + 1}`], [i, j - 1, `h${i},${j}`]]) {
      if (ni < 0 || nj < 0 || ni >= nx || nj >= nz || cut.has(k) || seen[ni + nj * nx]) continue; seen[ni + nj * nx] = 1; q.push(ni + nj * nx);
    }
  }
  let miss = 0; for (let c = 0; c < N; c++) if (L0.floor[c] && !seen[c]) miss++; return miss;
}
function checkPassage(p) {
  const bp = plotBlueprint(p), label = `passage ${p.arch} seed=${p.seed}`;
  const st = assemble(new G(), bp, 0), miss = groundReach(bp);
  if (!bp.passage) return { made: false, miss };
  const P = new Set(bp.passage), nx = bp.nx;
  for (const c of bp.passage) if (bp.levels[0].floor[c]) throw new Error(`${label}: floor in the passage`);
  for (const [si, sj] of bp.levels[0].stairs) if (P.has(si + sj * nx)) throw new Error(`${label}: stairs in the passage`);
  for (const f of st.furniture) if (f.p[1] < (bp.base ?? 0.15) + 1 && P.has(Math.floor(f.p[0] / CELL) + Math.floor(f.p[2] / CELL) * nx)) throw new Error(`${label}: ${f.n} in the passage`);
  if (bp.levels.length > 1 && !bp.levels[0].stairs.length) throw new Error(`${label}: no stairs`);
  if (miss) throw new Error(`${label}: ${miss} ground-floor cells cannot be reached from the yard`);
  checkStairs(bp, label);
  for (const lod of [1, 2]) { const g = new G(); assemble(g, plotBlueprint(p), lod); checkNoNaN(g, label + ' lod' + lod); }
  return { made: true, miss };
}
{
  const RP = RNG(7); let n = 0, tried = 0, other = 0;
  for (const arch of ARCHETYPES) for (let t = 0; t < 20; t++) {
    const p = { arch, W: RP.range(6, 25), D: RP.range(10, 50), seed: 5000 + t * 131 + arch.charCodeAt(1), left: RP.chance(0.5), right: RP.chance(0.5), rear: RP.chance(0.5), gas: RP.int(0, 3) };
    const r = checkPassage(p); tried++; if (r.made) n++; else if (r.miss) other++;
  }
  console.log(`Gate passages: ${n} of ${tried} plots, every ground-floor room reachable` + (other ? ` (${other} plots without a passage have cells not reachable from the yard; not checked here)` : ''));
  if (!n) throw new Error('no gate passage made');
}

// 2. Test GENERATORS.plot (without spec.plot) & house_gallery
{
  const bp = GENERATORS.plot.gen({ struct: 'PLOT', kind: 'O3', nx: 9, nz: 12, mask: new Uint8Array(108).fill(1), levels: 1, seed: 123 });
  const g = new G();
  assemble(g, bp, 0);
  checkNoNaN(g, 'GENERATORS.plot(O3)');

  const bg = GENERATORS.house_gallery.gen({ struct: 'NONE', kind: 'house_render_cream_maroon', nx: 20, nz: 4, seed: 1 });
  const gg = new G();
  assemble(gg, bg, 0);
  checkNoNaN(gg, 'house_gallery');

  const gp = new G();
  plot(gp, 0, { arch: 'G1', W: 14, D: 28, seed: 77 });
  checkNoNaN(gp, 'plot()');
}

console.log(`Tested ${stats.total} plots across all ${ARCHETYPES.length} archetypes: ALL PASSED`);
console.log(`LOD 0: avg ${(stats.lod0.sum / stats.total).toFixed(0)} tris, max ${stats.lod0.max} (${stats.lod0.worst})`);
console.log(`LOD 1: avg ${(stats.lod1.sum / stats.total).toFixed(0)} tris, max ${stats.lod1.max} (${stats.lod1.worst})`);
console.log(`LOD 2: avg ${(stats.lod2.sum / stats.total).toFixed(0)} tris, max ${stats.lod2.max} (${stats.lod2.worst})`);
console.log('\nPer-archetype summary (avg LOD0 / max LOD0 / max LOD1 / max LOD2):');
for (const arch of ARCHETYPES) {
  const b = stats.byArch[arch];
  console.log(`  ${arch.padEnd(3)}: avg0=${Math.round(b.lod0Sum / b.count).toString().padStart(4)}  max0=${b.lod0Max.toString().padStart(4)}  max1=${b.lod1Max.toString().padStart(3)}  max2=${b.lod2Max.toString().padStart(3)}`);
}
