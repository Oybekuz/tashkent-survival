// Views of a landmark in the offline world viewer: node tools/lmshot.mjs <out.jpg> <camX> <camZ> <camH> <lookX> <lookZ> <lookY> [time=11] [waitMs=25000]
// PORT = a static server of public/ (python3 -m http.server). Positions are public map data (world/meta.json landmarks).
import { spawnSync } from 'node:child_process';
const [out, cx, cz, ch, lx, lz, ly, time = 11, ms = 25000] = process.argv.slice(2);
const dx = lx - cx, dz = lz - cz, yaw = Math.atan2(-dx, -dz) * 180 / Math.PI, pitch = Math.atan2(ly - ch, Math.hypot(dx, dz)) * 180 / Math.PI;
const q = `x=${cx}&z=${cz}&h=${ch}&yaw=${yaw.toFixed(1)}&pitch=${pitch.toFixed(1)}&time=${time}`;
const r = spawnSync('node', [new URL('./farshot.mjs', import.meta.url).pathname, out, q, String(ms)], { stdio: 'inherit' });
process.exit(r.status || 0);
