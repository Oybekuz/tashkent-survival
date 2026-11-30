// Dumps the 2D layout of one station's entrances (stairs, vestibules, walls, routes, networks) as JSON for plot.py.
//   node design/wip/entrance_routes/dump.mjs <station> > /tmp/x.json
import { loadAll } from '../../../src/kit/load.js';
import * as ME from '../../../src/kit/fam_metroentry.js';
import { ENTRANCES, OPENINGS } from '../../../src/kit/metroentry_data.js';
import fs from 'node:fs'; import zlib from 'node:zlib';
const NS = 129, NA = 131, GCELL = 2;
function decodeBin(buf) { const d = new Int16Array(buf, 0, NA * NA), h = new Float32Array(NA * NA); for (let j = 0; j < NA; j++) { let q = j === 0 ? d[0] : Math.round(h[(j - 1) * NA] * 100) + d[j * NA]; h[j * NA] = q / 100; for (let i = 1; i < NA; i++) { q += d[j * NA + i]; h[j * NA + i] = q / 100; } } return { h }; }
function hAt(h, x, z) { const fx = Math.min(Math.max(x / GCELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max(z / GCELL, 0), NS - 1.0001) + 1, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NA + i; return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * b; }
const terrain = (tx, tz) => { const f = new URL(`../../../world/tiles/${tx}_${tz}.bin.gz`, import.meta.url); if (!fs.existsSync(f)) return null; const raw = zlib.gunzipSync(fs.readFileSync(f)); const bin = decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); return (x, z) => hAt(bin.h, x, z); };
await loadAll(() => {});
const st = process.argv[2], out = { st, stairs: [], vest: [], open: [], walls: [], routes: [], nets: [], bad: [] };
const mine = ENTRANCES.filter((e) => e.st === st && e.t !== 'none');
const tiles = new Set();
for (const e of mine) {
  const p = ME.mentryPlace(e), tx = Math.floor(p.x / 256), tz = Math.floor(p.z / 256), g = terrain(tx, tz); tiles.add(tx + '_' + tz);
  if (e.t === 'bldg') continue;
  const ED = ME.entranceDepth(e, g(p.x - tx * 256, p.z - tz * 256)), sp = ME.VARIANTS[ED.name], P = ME.stairPlan(ED.depth, sp), xo = (sp.w || 4.2) / 2 + ME.WALL, fr = sp.front ?? 0.5;
  const L2W = (x, z) => [p.x + p.c * x + p.s * z, p.z - p.s * x + p.c * z];
  out.stairs.push({ id: e.id, poly: [L2W(-xo, fr), L2W(xo, fr), L2W(xo, P.zFoot), L2W(-xo, P.zFoot)], head: [p.x, p.z], foot: L2W(0, P.zFoot), y0: g(p.x - tx * 256, p.z - tz * 256), depth: ED.depth });
  if (ED.rt) out.routes.push({ id: e.id, pts: ED.rt.pts, net: ED.rt.net || null, stub: !!ED.rt.stub, open: ED.rt.o.id });
}
const codes = new Set(mine.map((e) => ME.openingOf(e.id)).filter(Boolean).map((o) => o.station));
const seen = new Set();
for (const o of OPENINGS) if (codes.has(o.station)) {
  out.open.push({ id: o.id, x: o.x, z: o.z, nx: o.nx, nz: o.nz, w: o.w, y: o.y, ent: o.ent });
  if (o.vest && o.frame && !seen.has(o.station + o.vest.e)) { seen.add(o.station + o.vest.e); const b = o.frame, a0 = Math.min(o.vest.a0, o.vest.a1), a1 = Math.max(o.vest.a0, o.vest.a1), r = o.vest.w / 2 + 0.3;
    const F = (a, rr) => [b.cx + b.ax * a - b.az * rr, b.cz + b.az * a + b.ax * rr]; out.vest.push([F(a0, -r), F(a1, -r), F(a1, r), F(a0, r)]); }
  tiles.add(Math.floor(o.x / 256) + '_' + Math.floor(o.z / 256));
}
const tt = new Set(); for (const k of tiles) { const [x, z] = k.split('_').map(Number); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) tt.add((x + i) + '_' + (z + j)); }
for (const k of tt) { const [tx, tz] = k.split('_').map(Number), g = terrain(tx, tz); if (!g) continue; const T = ME.mentryTile(tx, tz, g), S = T.phys.segs;
  for (let q = 0; q < S.length; q += 7) { const id = T.phys.segIds[q / 7]; out.walls.push([S[q] + tx * 256, S[q + 1] + tz * 256, S[q + 2] + tx * 256, S[q + 3] + tz * 256, S[q + 4], S[q + 5], id]); } }
for (const n of ME.mentryNets()) if (n.st === st) out.nets.push({ id: n.id, kind: n.kind, nodes: n.nodes.map((d) => ({ p: d.p, kind: d.kind, t: d.t, rc: d.pl ? d.pl.rc : 0 })), edges: n.edges.map((d) => [d.a, d.b]), members: n.members.map((m) => [m.id, m.node]) });
for (const n of ME.NET_BAD) if (n.st === st) out.bad.push({ id: n.id, bad: n.bad, nodes: n.nodes.map((d) => ({ p: d.p, kind: d.kind, t: d.t, rc: d.pl ? d.pl.rc : 0 })), edges: n.edges.map((d) => [d.a, d.b]), members: n.members.map((m) => [m.id, m.node]) });
console.log(JSON.stringify(out));
