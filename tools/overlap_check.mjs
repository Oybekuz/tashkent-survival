// Buildings that overlap each other in the built city (public/world/tiles): every kit building's grid footprint (mask cells of
// 1.5 m, rotated) and every plain outline (bx) is sampled on a 0.5 m raster; a pair counts when they share more than MIN m2.
//   node tools/overlap_check.mjs [MIN m2, default 2] [--list N]     prints counts by kind pair and the worst pairs (ids, area)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json'), 'utf8'));
const TILE = meta.tile, CELL = 1.5, STEP = 0.5, MIN = Number(process.argv[2]) || 2, LIST = process.argv.includes('--list') ? Number(process.argv[process.argv.indexOf('--list') + 1]) : 20;
const dir = path.join(ROOT, 'public/world/tiles'), B = [];
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.json')) continue;
  const [tx, tz] = f.slice(0, -5).split('_').map(Number), j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), ox = tx * TILE, oz = tz * TILE;
  (j.b || []).forEach((r, i) => {
    const [x, z, , a, nx, nz, , , , kind, , runs] = r, A = -a / 1000, c = Math.cos(A), s = Math.sin(A);
    const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
    const cx = ox + x / 10, cz = oz + z / 10;
    // local (u along x, w along z) -> world: rotY(A): x' = u cos + w sin, z' = -u sin + w cos
    const inside = (px, pz) => { const dx = px - cx, dz = pz - cz, u = dx * c - dz * s + nx * CELL / 2, w = dx * s + dz * c + nz * CELL / 2;
      if (u < 0 || w < 0 || u >= nx * CELL || w >= nz * CELL) return false; return !!mask[Math.floor(w / CELL) * nx + Math.floor(u / CELL)]; };
    const R = Math.hypot(nx, nz) * CELL / 2;
    B.push({ id: (j.bi && j.bi[i]) || `${f}:b${i}`, kind: meta.kinds[kind], x0: cx - R, x1: cx + R, z0: cz - R, z1: cz + R, inside });
  });
  for (const r of j.bx || []) {
    const [kind, , , , , ring] = r, n = ring.length / 2, P = []; for (let k = 0; k < n; k++) P.push([ox + ring[2 * k] / 10, oz + ring[2 * k + 1] / 10]);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [px, pz] of P) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
    const inside = (px, pz) => { let w = false; for (let k = 0, l = n - 1; k < n; l = k++) { const [ax, az] = P[k], [bx, bz] = P[l]; if ((az > pz) !== (bz > pz) && px < (bx - ax) * (pz - az) / (bz - az) + ax) w = !w; } return w; };
    B.push({ id: `${f}:bx`, kind: meta.kinds[kind] + '(outline)', x0, x1, z0, z1, inside });
  }
}
const G = new Map(), S = 64, key = (i, k) => i * 100003 + k;
B.forEach((b, n) => { for (let i = Math.floor(b.x0 / S); i <= Math.floor(b.x1 / S); i++) for (let k = Math.floor(b.z0 / S); k <= Math.floor(b.z1 / S); k++) { const q = key(i, k); if (!G.has(q)) G.set(q, []); G.get(q).push(n); } });
const seen = new Set(), pairs = [];
for (const list of G.values()) for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
  const a = B[list[p]], b = B[list[q]], id = list[p] < list[q] ? list[p] * 1e6 + list[q] : list[q] * 1e6 + list[p];
  if (seen.has(id)) continue; seen.add(id);
  const x0 = Math.max(a.x0, b.x0), x1 = Math.min(a.x1, b.x1), z0 = Math.max(a.z0, b.z0), z1 = Math.min(a.z1, b.z1); if (x0 >= x1 || z0 >= z1) continue;
  let n = 0; for (let x = x0 + STEP / 2; x < x1; x += STEP) for (let z = z0 + STEP / 2; z < z1; z += STEP) if (a.inside(x, z) && b.inside(x, z)) n++;
  const area = n * STEP * STEP; if (area > MIN) pairs.push({ a, b, area });
}
const by = {}; for (const p of pairs) { const k = [p.a.kind, p.b.kind].sort().join(' x '); by[k] = (by[k] || 0) + 1; }
console.log(`${B.length} buildings, ${pairs.length} overlapping pairs (> ${MIN} m2)`);
for (const [k, n] of Object.entries(by).sort((u, v) => v[1] - u[1])) console.log(`  ${n}\t${k}`);
pairs.sort((u, v) => v.area - u.area); for (const p of pairs.slice(0, LIST)) console.log(`  ${p.area.toFixed(1)} m2  ${p.a.id} (${p.a.kind})  x  ${p.b.id} (${p.b.kind})`);
