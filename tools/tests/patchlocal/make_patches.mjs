// (tools/tests/patchlocal/run.sh) test patches near the centre: remove one building, reshape another, add a school in a park and a lane to it
import fs from 'node:fs';
import path from 'node:path';

const LAT0 = 41.31115, LON0 = 69.27970, KX = 111320.0 * Math.cos(LAT0 * Math.PI / 180), KZ = 110540.0;
const proj = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
const unproj = (x, z) => [LON0 + x / KX, LAT0 - z / KZ];
const dec = (a) => { const p = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { if (i === 0) { x = a[0]; y = a[1]; } else { x += a[i]; y += a[i + 1]; } p.push([x / 1e7, y / 1e7]); } return p; };
// the raw map data areas, in their original order
const A = [];
for (const f of fs.readdirSync('map/data/osm').filter((f) => f.endsWith('.jsonl')).sort()) {
  for (const line of fs.readFileSync(path.join('map/data/osm', f), 'utf8').split('\n')) {
    if (!line) continue;
    const o = JSON.parse(line);
    if (o.k === 'a') A.push({ n: o.n, id: +o.id.slice(1), fw: o.id[0] === 'w', rings: o.g.map((r) => [dec(r[0]), r[1].map(dec)]), t: o.t });
  }
}
A.sort((a, b) => a.n - b.n);
const area = (r) => { let s = 0; for (let i = 0; i + 1 < r.length; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(s) / 2; };
const inside = (r, [x, z]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const [cx, cz] = proj(69.2797, 41.3115);
const bs = []; let park = null;
for (const a of A) {
  const [x, z] = proj(...a.rings[0][0][0]);
  const d = (x - cx) ** 2 + (z - cz) ** 2;
  if (d > 1200 ** 2) continue;
  if (a.fw && a.t.building === 'yes' && a.rings.length === 1) bs.push([d, a.id, a.rings[0][0]]);
  if (a.fw && a.t.leisure === 'park' && !park) {
    const p = a.rings[0][0].map((q) => proj(...q));
    if (area(p) > 20000) park = [a.id, p];
  }
}
bs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const rm = bs[5], rs = bs[9];
const ring = rs[2], m = ring.length - 1;
const mx = ring.slice(0, -1).reduce((s, q) => s + q[0], 0) / m, my = ring.slice(0, -1).reduce((s, q) => s + q[1], 0) / m;
const grown = ring.map((q) => [mx + (q[0] - mx) * 1.3, my + (q[1] - my) * 1.3]);
// a point inside the park: the middle of the widest stretch of a scan line through the middle of its extent
const P = park[1], zs = P.map((p) => p[1]), zmid = (Math.min(...zs) + Math.max(...zs)) / 2;
const xs = []; for (let i = 0; i + 1 < P.length; i++) { const [a, b] = [P[i], P[i + 1]]; if ((a[1] > zmid) !== (b[1] > zmid)) xs.push(a[0] + (zmid - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
xs.sort((a, b) => a - b);
let c = null; for (let i = 0; i + 1 < xs.length; i += 2) if (!c || xs[i + 1] - xs[i] > c[2]) c = [(xs[i] + xs[i + 1]) / 2, zmid, xs[i + 1] - xs[i]];
if (!inside(P, c)) throw new Error('no point inside the park');
const sq = [[-15, -10], [15, -10], [15, 10], [-15, 10], [-15, -10]].map(([dx, dz]) => unproj(c[0] + dx, c[1] + dz));
const lane = [unproj(c[0] - 15, c[1] + 10), unproj(c[0] - 15, c[1] + 60)];
const out = { patches: [
  { osm: `w${rm[1]}`, op: 'remove', why: 'Test: a demolished building.' },
  { osm: `w${rs[1]}`, op: 'reshape', why: 'Test: the footprint is 30 % larger.', geometry: { type: 'Polygon', coordinates: [grown] } },
  { id: 'x-test-school', op: 'add', why: 'Test: a new school in a park.', tags: { building: 'school', 'building:levels': '3', name: 'Test school' },
    geometry: { type: 'Polygon', coordinates: [sq] } },
  { id: 'x-test-lane', op: 'add', why: 'Test: a lane to the new school.', tags: { highway: 'service' }, geometry: { type: 'LineString', coordinates: lane } },
] };
fs.mkdirSync('data/test/patches', { recursive: true });
fs.writeFileSync('data/test/patches/test.json', JSON.stringify(out, null, 1));
console.log(`remove w${rm[1]}, reshape w${rs[1]}, park w${park[0]} at ${c[0].toFixed(0)} ${c[1].toFixed(0)}`);
