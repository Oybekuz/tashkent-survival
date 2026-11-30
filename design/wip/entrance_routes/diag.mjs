// Diagnostics for entrance routes: networks rejected (ME.NET_BAD) and walls crossing walking routes.
//   node design/wip/entrance_routes/diag.mjs [station]
import { loadAll } from '../../../src/kit/load.js';
import * as ME from '../../../src/kit/fam_metroentry.js';
import { ENTRANCES } from '../../../src/kit/metroentry_data.js';
import fs from 'node:fs'; import zlib from 'node:zlib';
const NS = 129, NA = 131, GCELL = 2;
function decodeBin(buf) { const d = new Int16Array(buf, 0, NA * NA), h = new Float32Array(NA * NA); for (let j = 0; j < NA; j++) { let q = j === 0 ? d[0] : Math.round(h[(j - 1) * NA] * 100) + d[j * NA]; h[j * NA] = q / 100; for (let i = 1; i < NA; i++) { q += d[j * NA + i]; h[j * NA + i] = q / 100; } } return { h }; }
function hAt(h, x, z) { const fx = Math.min(Math.max(x / GCELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max(z / GCELL, 0), NS - 1.0001) + 1, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NA + i; return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * b; }
const terrain = (tx, tz) => { const f = new URL(`../../../world/tiles/${tx}_${tz}.bin.gz`, import.meta.url); if (!fs.existsSync(f)) return null; const raw = zlib.gunzipSync(fs.readFileSync(f)); const bin = decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); return (x, z) => hAt(bin.h, x, z); };
await loadAll(() => {});
const only = process.argv[2];
ME.mentryNets();
for (const b of ME.NET_BAD) if (!only || b.st === only) console.log('NET_BAD', b.id, b.st, 'members', b.members.map((m) => m.id).join(','), '|', b.bad.join('; '));
for (const n of ME.mentryNets()) if (!only || n.st === only) console.log('NET', n.id, n.st, n.kind, 'members', n.members.map((m) => m.id).join(','));
const TT = new Map(), tileOf = (tx, tz) => { const k = tx + '_' + tz; if (!TT.has(k)) { const g = terrain(tx, tz); TT.set(k, g ? ME.mentryTile(tx, tz, g) : null); } return TT.get(k); };
const cross = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < -1e-9 && o(c, d, a) * o(c, d, b) < -1e-9; };
for (const e of ENTRANCES) {
  if (e.t === 'bldg' || e.t === 'none' || (only && e.st !== only)) continue;
  const p = ME.mentryPlace(e), tx = Math.floor(p.x / 256), tz = Math.floor(p.z / 256), g = terrain(tx, tz); if (!g) continue;
  const ED = ME.entranceDepth(e, g(p.x - tx * 256, p.z - tz * 256)), rt = ED.rt; if (!rt) continue;
  const hits = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const T = tileOf(tx + i, tz + j); if (!T) continue; const S = T.phys.segs, ox = (tx + i) * 256, oz = (tz + j) * 256;
    for (let q = 0; q < S.length; q += 7) { const s = [S[q] + ox, S[q + 1] + oz, S[q + 2] + ox, S[q + 3] + oz, S[q + 4], S[q + 5]];
      for (let k = 1; k < rt.pts.length - 2; k++) if (s[5] > rt.o.y - 1 && s[4] < rt.o.y + 8 && cross(rt.pts[k], rt.pts[k + 1], [s[0], s[1]], [s[2], s[3]])) hits.push('leg' + k + ':' + T.phys.segIds[q / 7] + '@y' + s[4].toFixed(1) + '..' + s[5].toFixed(1)); } }
  const kind = rt.net ? 'net ' + rt.net : rt.stub ? 'stub' : 'run';
  if (hits.length || only) console.log(e.id, e.st, kind, 'open', rt.o.id, 'oy', rt.o.y.toFixed(2), 'pts', rt.pts.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' '), hits.length ? '\n   HITS ' + hits.join(' ') : '');
}
