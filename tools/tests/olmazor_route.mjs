// Prints the walking route of Olmazor's bus-station entrance as the game builds it (for tools/olmazortest.mjs): one JSON line.
import { loadAll, PARTS, getPart } from '../../public/src/kit/load.js';      // loadAll: one broken family file does not stop this test
import * as ME from '../../public/src/kit/fam_metroentry.js';
import { ENTRANCES, STATIONS, TYPES, OPENINGS } from '../../public/src/kit/metroentry_data.js';
// terrain heights of public/world/tiles (same decoding as public/src/w/tilebuild.js decodeBin / heightAt, kept here so the test does not load every kit family)
const NS = 129, NA = 131, GCELL = 2;
function decodeBin(buf) { const d = new Int16Array(buf, 0, NA * NA), h = new Float32Array(NA * NA); for (let j = 0; j < NA; j++) { let q = j === 0 ? d[0] : Math.round(h[(j - 1) * NA] * 100) + d[j * NA]; h[j * NA] = q / 100; for (let i = 1; i < NA; i++) { q += d[j * NA + i]; h[j * NA + i] = q / 100; } } return { h }; }
function hAt(h, x, z) { const fx = Math.min(Math.max(x / GCELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max(z / GCELL, 0), NS - 1.0001) + 1, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NA + i; return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * b; }
import fs from 'node:fs'; import zlib from 'node:zlib';
const terrain = (tx, tz) => { const f = new URL(`../../public/world/tiles/${tx}_${tz}.bin.gz`, import.meta.url); if (!fs.existsSync(f)) return null; const raw = zlib.gunzipSync(fs.readFileSync(f)); const bin = decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); return (x, z) => hAt(bin.h, x, z); };
await loadAll(() => {});
for (const id of [1777846030]) {
  const e = ENTRANCES.find((x) => x.id === id), p = ME.mentryPlace(e), tx = Math.floor(p.x / 256), tz = Math.floor(p.z / 256), g = terrain(tx, tz), y0 = g(p.x - tx * 256, p.z - tz * 256);
  const ED = ME.entranceDepth(e, y0); console.log(JSON.stringify({ id, head: [p.x, p.z], dir: [-p.s, -p.c], y0, depth: ED.depth, pts: ED.rt.pts, oy: ED.rt.o.y }));
}
