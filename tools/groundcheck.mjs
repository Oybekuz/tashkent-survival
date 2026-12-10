// Terrain contact of every building: how far the baked terrain around a building's walls lies below or above the building's
// ground level (the record's y, the bottom of its walls). Prints the distribution per kind and the worst buildings.
//   node tools/groundcheck.mjs [maxTiles=all] [worst=40]
import fs from 'node:fs'; import zlib from 'node:zlib';
import { decodeBin, heightAt, TILE } from '../public/src/w/tilebuild.js';
const [maxT = '1e9', worstN = '40'] = process.argv.slice(2);
const DIR = new URL('../public/world/tiles/', import.meta.url).pathname, meta = JSON.parse(fs.readFileSync(new URL('../public/world/meta.json', import.meta.url)));
const GC = 1.5, tiles = meta.tiles.slice(0, +maxT), H = new Map();
const hts = (tx, tz) => { const k = tx + '_' + tz; if (!H.has(k)) { const f = DIR + k + '.bin.gz'; H.set(k, fs.existsSync(f) ? decodeBin(zlib.gunzipSync(fs.readFileSync(f)).buffer.slice(0)) : null); } const b = H.get(k); return b && b.h; };
const COVERS = ['earth', 'grass', 'wood', 'field', 'street', 'waterbed', 'pad', 'paved', 'pitch', 'bank', 'sand', 'yard'];
const coverAt = (x, z) => { const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE); hts(tx, tz); const b = H.get(tx + '_' + tz); if (!b) return -1; const i = Math.round((x - tx * TILE) / 2) + 1, j = Math.round((z - tz * TILE) / 2) + 1; return b.cover[j * 131 + i]; };
const lowCover = {};
const ground = (x, z) => { const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), h = hts(tx, tz); return h ? heightAt(h, x - tx * TILE, z - tz * TILE) : null; };
const rows = [];
for (const [tx, tz] of tiles) {
  const jf = DIR + tx + '_' + tz + '.json'; if (!fs.existsSync(jf)) continue;
  const J = JSON.parse(fs.readFileSync(jf, 'utf8'));
  (J.b || []).forEach((r, ri) => {
    const [x, z, y, a, nx, nz, levels, , , kind, struct, runs] = r;
    const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
    const ang = -a / 1000, c = Math.cos(ang), s = Math.sin(ang), Y = y / 100;
    // grid (i, j) cell corner (gx, gz) in blueprint metres -> world (rotY then translate, as tilebuild's matrix)
    const W = (gx, gz) => { const lx = gx - nx * GC / 2, lz = gz - nz * GC / 2; return [tx * TILE + x / 10 + c * lx + s * lz, tz * TILE + z / 10 - s * lx + c * lz]; };
    const on = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && mask[j * nx + i];
    let lo = Infinity, hi = -Infinity, n = 0, sum = 0, lx = 0, lz = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (on(i, j)) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on(i + di, j + dj)) {
      for (const t of [0.15, 0.5, 0.85]) {                              // three points along the outer edge, 0.3 m outside the wall
        const gx = (i + 0.5 + di * 0.5 + (dj ? t - 0.5 : 0)) * GC + di * 0.3, gz = (j + 0.5 + dj * 0.5 + (di ? t - 0.5 : 0)) * GC + dj * 0.3;
        const [wx, wz] = W(gx, gz), g = ground(wx, wz); if (g === null) continue;
        if (g < lo) { lx = wx; lz = wz; } lo = Math.min(lo, g); hi = Math.max(hi, g); sum += g; n++;
      }
    }
    let inn = -Infinity, ix = 0, iz = 0;                                  // terrain inside the footprint above the ground level (through the floor)
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (on(i, j)) { const [wx, wz] = W((i + 0.5) * GC, (j + 0.5) * GC), g = ground(wx, wz); if (g !== null && g - Y > inn) { inn = g - Y; ix = +wx.toFixed(1); iz = +wz.toFixed(1); } }
    if (!n) return;
    const [cx, cz] = W(nx * GC / 2, nz * GC / 2);
    rows.push({ id: (J.bi && J.bi[ri]) || `${tx}_${tz}/b${ri}`, tile: tx + '_' + tz, kind: meta.kinds[kind], struct: meta.structs[struct], levels, nx, nz, x: Math.round(cx), z: Math.round(cz), y: Y, below: Y - lo, above: hi - Y, mean: Y - sum / n, inside: inn, ix, iz, lx: +lx.toFixed(1), lz: +lz.toFixed(1) });
  });
  // mahalla plots (json.hp: a house and its yard inside walls, W x D, centred at x, z): the terrain over the plot, 0.4 m inside its edge
  (J.hp || []).forEach((r, ri) => {
    const [ai, x, z, y, a, W0, D0] = r, W = W0 / 10, D = D0 / 10, ang = -a / 1000, c = Math.cos(ang), s = Math.sin(ang), Y = y / 100;
    let lo = Infinity, hi = -Infinity, elo = Infinity, loC = '', lx = 0, lz = 0;
    for (let u = -W / 2 + 0.4; u <= W / 2 - 0.4 + 1e-6; u += Math.max(0.5, (W - 0.8) / 8)) for (let w = -D / 2 + 0.4; w <= D / 2 - 0.4 + 1e-6; w += Math.max(0.5, (D - 0.8) / 8)) {
      const wx = tx * TILE + x / 10 + c * u + s * w, wz = tz * TILE + z / 10 - s * u + c * w, g = ground(wx, wz); if (g === null) continue;
      if (g < lo) { loC = COVERS[coverAt(wx, wz)] || '?'; lx = wx; lz = wz; }
      lo = Math.min(lo, g); hi = Math.max(hi, g);
      if (g < Y - 0.3) { const k = COVERS[coverAt(wx, wz)] || '?'; lowCover[k] = (lowCover[k] || 0) + 1; }
      if (Math.abs(u) > W / 2 - 0.5 || Math.abs(w) > D / 2 - 0.5) elo = Math.min(elo, g);
    }
    if (lo === Infinity) return;
    rows.push({ id: (J.hi && J.hi[ri]) || `${tx}_${tz}/p${ri}`, tile: tx + '_' + tz, kind: meta.archetypes[ai], struct: 'PLOT', levels: 1, nx: W, nz: D, x: Math.round(tx * TILE + x / 10), z: Math.round(tz * TILE + z / 10), y: Y, below: Y - lo, above: hi - Y, edge: Y - elo, loC, lx: +lx.toFixed(1), lz: +lz.toFixed(1) });
  });
}
const pct = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN;
console.log(`${rows.length} buildings on ${tiles.length} tiles. below = ground level minus the lowest terrain 0.3 m outside a wall (floating / exposed), above = highest terrain minus ground level (buried)`);
const groups = {}; for (const r of rows) (groups[r.struct] ||= []).push(r);
for (const [k, L] of Object.entries(groups)) {
  const b = L.map((r) => r.below).sort((p, q) => p - q), u = L.map((r) => r.above).sort((p, q) => p - q);
  const cnt = (t) => L.filter((r) => r.below > t).length;
  console.log(`${k.padEnd(13)} n ${String(L.length).padStart(6)}  below p50 ${pct(b, .5).toFixed(2)} p90 ${pct(b, .9).toFixed(2)} p99 ${pct(b, .99).toFixed(2)} max ${b[b.length - 1].toFixed(2)}  >0.3 m ${cnt(0.3)} >0.6 m ${cnt(0.6)} >1 m ${cnt(1)} >2 m ${cnt(2)}  above p99 ${pct(u, .99).toFixed(2)} >0.5 m ${L.filter((r) => r.above > 0.5).length}`);
}
const worst = rows.slice().sort((p, q) => q.below - p.below).slice(0, +worstN);
console.log('\nworst (floating):'); for (const r of worst) console.log(`  ${r.id} ${r.struct}/${r.kind} ${r.levels}L ${r.nx}x${r.nz} at ${r.x},${r.z} y ${r.y.toFixed(2)} below ${r.below.toFixed(2)} above ${r.above.toFixed(2)}`);
{ for (const st of ['HOUSE', 'BLOCK', 'PUBLIC', 'INDUSTRIAL']) { const L = rows.filter((r) => r.struct === st); console.log(`${st}: terrain inside the footprint more than 0.3 / 0.6 / 1 m above the ground level: ${L.filter((r) => r.inside > 0.3).length} / ${L.filter((r) => r.inside > 0.6).length} / ${L.filter((r) => r.inside > 1).length}`); } }
{ const by = {}; for (const r of rows) if (r.struct === 'PLOT' && r.below > 0.6) by[r.loC] = (by[r.loC] || 0) + 1; console.log('\nplots more than 0.6 m above their lowest ground, by the cover there:', JSON.stringify(by)); }
console.log('\nplot samples more than 0.3 m below the plot level, by ground cover there:', JSON.stringify(lowCover));
if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(rows));
