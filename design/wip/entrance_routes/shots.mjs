// Renders of changed entrance routes: eye 1.6 m over the walkable surface at `from`, looking at `to`.
//   node design/wip/entrance_routes/shots.mjs [name ...]      (needs the static server on :8123; renders through tools/slot.sh gpu)
import { loadAll } from '../../../src/kit/load.js';
import * as ME from '../../../src/kit/fam_metroentry.js';
import fs from 'node:fs'; import zlib from 'node:zlib'; import { execFileSync } from 'node:child_process';
const NS = 129, NA = 131, GCELL = 2;
function decodeBin(buf) { const d = new Int16Array(buf, 0, NA * NA), h = new Float32Array(NA * NA); for (let j = 0; j < NA; j++) { let q = j === 0 ? d[0] : Math.round(h[(j - 1) * NA] * 100) + d[j * NA]; h[j * NA] = q / 100; for (let i = 1; i < NA; i++) { q += d[j * NA + i]; h[j * NA + i] = q / 100; } } return { h }; }
function hAt(h, x, z) { const fx = Math.min(Math.max(x / GCELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max(z / GCELL, 0), NS - 1.0001) + 1, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NA + i; return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * b; }
const terrain = (tx, tz) => { const f = new URL(`../../../world/tiles/${tx}_${tz}.bin.gz`, import.meta.url); if (!fs.existsSync(f)) return null; const raw = zlib.gunzipSync(fs.readFileSync(f)); const bin = decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); return (x, z) => hAt(bin.h, x, z); };
await loadAll(() => {});
// walkable level at world (x, z): highest entrance floor / ramp not above yref
function level(x, z, yref) {
  const tx = Math.floor(x / 256), tz = Math.floor(z / 256); let best = null;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const g = terrain(tx + i, tz + j); if (!g) continue; const T = ME.mentryTile(tx + i, tz + j, g), lx = x - (tx + i) * 256, lz = z - (tz + j) * 256, R = T.phys.ramps, F = T.phys.floors;
    for (let q = 0; q < R.length; q += 9) { const dx = lx - R[q], dz = lz - R[q + 1], u = dx * R[q + 2] + dz * R[q + 3], v = -dx * R[q + 3] + dz * R[q + 2]; if (Math.abs(u) <= R[q + 4] && Math.abs(v) <= R[q + 5]) { const y = R[q + 6] + dx * R[q + 7] + dz * R[q + 8]; if (y <= yref) best = best === null ? y : Math.max(best, y); } }
    for (let q = 0; q < F.length; q += 7) { const dx = lx - F[q], dz = lz - F[q + 1], u = dx * F[q + 2] + dz * F[q + 3], v = -dx * F[q + 3] + dz * F[q + 2]; if (Math.abs(u) <= F[q + 4] && Math.abs(v) <= F[q + 5] && F[q + 6] <= yref) best = best === null ? F[q + 6] : Math.max(best, F[q + 6]); }
  }
  return best;
}
// name: [from x, z], [to x, z], yref (a level a little above the floor wanted), pitch[, floor y when not on an entrance floor]
const SHOTS = {
  ref_toshkent_m39AR_unchanged: [[627.2, 2062.0], [627.0, 2040.0], -17, -4],
  ref_toshkent_m39AR_junction: [[627.3, 2072.0], [630.0, 2084.0], -17, -6],
  toshkent_m39AE2_trunk_out: [[525.5, 2150.0], [537.0, 2134.6], -17, -4],
  toshkent_m39AE2_hub: [[531.5, 2142.0], [521.5, 2150.0], -17, -6],
  toshkent_m39AE2_spur: [[521.2, 2149.5], [530.5, 2143.0], -17, -4],
  abdulla_m44BE2_link: [[252.0, -1219.2], [238.0, -1223.0], 3, -4],
  abdulla_m44BE2_trunk: [[230.0, -1202.0], [240.5, -1221.0], 3, -2],
  amir_temur_m03BE_junction: [[236.5, -121.8], [229.5, -110.5], 0, -4],
  milliy_bog_m07AR_junction: [[-3672.0, 780.0], [-3660.5, 790.5], -14, -4],
  chilonzor_m10BE_junction: [[-6280.3, 4152.0], [-6281.0, 4166.0], -21, -4],
  bodomzor_side_hall: [[380.9, -2806.2], [385.9, -2811.5], 9.5, -8],
  bodomzor_side_stair: [[385.4, -2811.6], [378.2, -2809.3], 9.5, 4],
  novza_side_hall: [[-4725.3, 2194.3], [-4724.9, 2189.4], -14.5, -6],
  novza_side_stair: [[-4724.6, 2189.6], [-4721.9, 2194.1], -14.5, 4],
  beruniy_side_hall: [[-6156.7, -3634.1], [-6159.0, -3636.5], -9.5, -6],
  minor_lobby: [[319.55, -1788.6], [322.3, -1792.2], 7, 8, 4.8],
  bodomzor_side_up: [[377.6, -2806.3], [378.74, -2812.7], 9.5, 14],
};
const only = process.argv.slice(2);
for (const [name, [from, to, yref, pitch, yfix]] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue;
  const y = yfix ?? level(from[0], from[1], yref); if (y === null) { console.log(name, 'no floor at', from); continue; }
  const dx = to[0] - from[0], dz = to[1] - from[1], yaw = Math.atan2(-dx, -dz) * 180 / Math.PI;
  const url = `world.html?offline=1&x=${from[0]}&z=${from[1]}&y=${(y + 1.6).toFixed(2)}&yaw=${yaw.toFixed(1)}&pitch=${pitch}&time=12&rings=1&hud=0`;
  console.log(name, url);
  execFileSync('tools/slot.sh', ['gpu', 'node', 'tools/cshot.mjs', `design/progress/entrance_routes/${name}.jpg`, url, '9000'], { stdio: 'inherit' });
}
