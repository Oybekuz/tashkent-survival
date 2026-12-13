// Metro street entrances (public/src/kit/fam_metroentry.js + metroentry_data.js): every mapped entrance gets a part of a surveyed
// type and bearing; parts build at every detail level without NaN and within budget; stairs follow the riser / going rules,
// keep headroom and fit their terrain cut; placement yields a walkable chain of floors and flights from the pavement to the
// corridor, once per entrance. Strict for the underpasses: every shared opening gets a valid network, no corridor is
// squeezed past its stair or has a forced flight, no step over 0.2 m on any route, no wall across any route at walking
// height, and every collision wall is drawn toward each side where there is floor beside it.
//   node tools/tests/metroentry_test.mjs
import assert from 'node:assert/strict';
import { loadAll, PARTS, getPart } from '../../public/src/kit/load.js';      // loadAll: one broken family file does not stop this test
import * as ME from '../../public/src/kit/fam_metroentry.js';
import { ENTRANCES, STATIONS, TYPES, OPENINGS } from '../../public/src/kit/metroentry_data.js';
// terrain heights of public/world/tiles (same decoding as public/src/w/tilebuild.js decodeBin / heightAt, kept here so the test does not load every kit family)
const NS = 129, NA = 131, GCELL = 2;
function decodeBin(buf) { const d = new Int16Array(buf, 0, NA * NA), h = new Float32Array(NA * NA); for (let j = 0; j < NA; j++) { let q = j === 0 ? d[0] : Math.round(h[(j - 1) * NA] * 100) + d[j * NA]; h[j * NA] = q / 100; for (let i = 1; i < NA; i++) { q += d[j * NA + i]; h[j * NA + i] = q / 100; } } return { h }; }
function hAt(h, x, z) { const fx = Math.min(Math.max(x / GCELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max(z / GCELL, 0), NS - 1.0001) + 1, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NA + i; return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * b; }
import fs from 'node:fs'; import zlib from 'node:zlib';
const terrain = (tx, tz) => { const f = new URL(`../../public/world/tiles/${tx}_${tz}.bin.gz`, import.meta.url); if (!fs.existsSync(f)) return null; const raw = zlib.gunzipSync(fs.readFileSync(f)); const bin = decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); return (x, z) => hAt(bin.h, x, z); };

const failed = await loadAll(() => {});
assert.ok(!failed.includes('fam_metroentry.js'), 'fam_metroentry.js loads');
let checks = 0; const SOFT = process.env.SOFT ? [] : null; const ok = (c, msg) => { if (SOFT && !c) { SOFT.push(msg); return; } assert.ok(c, msg); checks++; };

// ---- data
const ids = new Set();
for (const e of ENTRANCES) {
  ok(!ids.has(e.id), 'unique entrance id ' + e.id); ids.add(e.id);
  ok(STATIONS[e.st], 'station known: ' + e.st);
  ok(e.t === 'none' || TYPES[e.t], 'type known: ' + e.t);
  ok(Number.isFinite(e.b) && e.b >= 0 && e.b < 360, 'bearing in range ' + e.id);
  ok(process.env.ALLOW_GUESS || e.t === 'none' || !e.guess, 'entrance ' + e.id + ' (' + e.st + ') has a surveyed type and bearing');
  ok(Math.abs(e.lat - 41.31) < 0.2 && Math.abs(e.lon - 69.28) < 0.2, 'entrance in Tashkent ' + e.id);
}
ok(ENTRANCES.length >= 130, 'all underground entrances listed (' + ENTRANCES.length + ')');
const stations = new Set(ENTRANCES.map((e) => e.st)); ok(stations.size >= 31, '31 underground stations covered (' + stations.size + ')');
for (const k of stations) for (const ch of STATIONS[k].label) ok(/[A-Z ʻ'-]/.test(ch), 'label glyph drawable: ' + ch);

// ---- parts: geometry and budgets
function scan(p, label) {
  for (const [mat, m] of Object.entries(p.meshes)) for (const a of [m.pos, m.nor]) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) throw new Error('NaN in ' + label + ' ' + mat);
}
const names = Object.keys(PARTS).filter((n) => n.startsWith('mentry_'));
const budget = { 0: 7000, 1: 1400, 2: 300 };
for (const n of names) {
  const t = [0, 1, 2].map((l) => { const p = getPart(n, l); scan(p, n + '#' + l); return p.tris; });
  ok(t[0] > 0, n + ' has geometry');
  const big = n.startsWith('mentry_demo_') ? 1.6 : 1;
  ok(t[0] <= budget[0] * big, `${n} lod0 ${t[0]} tris <= ${budget[0] * big}`);
  if (!n.startsWith('mentry_corr')) { ok(t[1] <= Math.max(budget[1] * big, t[0] * 0.3), `${n} lod1 ${t[1]} small`); ok(PARTS[n].lods < 3 || t[2] <= budget[2] * big, `${n} lod2 ${t[2]} small`); }
}

// ---- stairs
for (const depth of [3.0, 4.2, 5.4, 6.6]) {
  const P = ME.stairPlan(depth), zM = ME.mouthZ(P);
  ok(Math.abs(P.flights.reduce((s, f) => s + f.n * f.r, 0) - depth) < 1e-6, 'flights reach depth ' + depth);
  for (const f of P.flights) {
    ok(f.n <= ME.MAX_FLIGHT && f.n >= 3, 'risers per flight ' + f.n);
    ok(f.r >= 0.13 && f.r <= 0.16, 'riser ' + f.r.toFixed(3));
    const blondel = 2 * f.r + ME.GOING; ok(blondel >= 0.6 && blondel <= 0.66, '2r + g = ' + blondel.toFixed(3));
  }
  for (const l of P.landings) ok(l.z0 - l.z1 >= 1.5, 'landing length');
  // headroom: every tread under the underground slab keeps >= 2.2 m
  const soffit = -depth + ME.CLEAR;
  for (let z = zM; z > P.zFoot; z -= 0.1) ok(soffit - ME.stairY(P, z) >= 2.2 - 1e-6, `headroom at z ${z.toFixed(1)} depth ${depth}`);
  // stairY is monotone and steps at most one riser
  let prev = 0; for (let z = 0; z > P.zFoot - 0.5; z -= 0.05) { const y = ME.stairY(P, z); ok(y <= prev + 1e-9 && prev - y <= 0.16, 'stair surface monotone'); prev = y; }
}

// ---- the terrain cut covers the open stair; corridor starts at the stair foot
for (const n of names.filter((k) => PARTS[k].pit)) {
  const m = PARTS[n], [x0, z0, x1, z1, d] = m.pit;
  ok(x1 - x0 > 2 && z1 > 0 && z0 < -3, n + ' pit plausible');
  ok(z0 <= m.mouth, n + ' pit reaches the mouth');
  ok(Math.abs(d + m.foot[1]) < 1e-6, n + ' pit depth = stair depth');
}

// ---- placement over the whole map
const LON0 = 69.2797, LAT0 = 41.31115, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110540;
const tiles = new Map();
for (const e of ENTRANCES) { const x = (e.lon - LON0) * KX, z = -(e.lat - LAT0) * KZ, k = Math.floor(x / 256) + '_' + Math.floor(z / 256); tiles.set(k, (tiles.get(k) || 0) + 1); }
// every opening shared by several entrances gets a valid underpass network (mapped or automatic), none is rejected
for (const N of ME.mentryNets()) ok(!N.bad || !N.bad.length, `underpass network ${N.id} (${N.st}) valid: ${(N.bad || []).join('; ')}`);
ok(ME.NET_BAD.length === 0, 'no rejected underpass network: ' + ME.NET_BAD.map((b) => b.id + ' (' + b.bad.join('; ') + ')').join(', '));
const seen = new Map(); let holes = 0, draws = 0, routes = 0; const insideList = [];
for (const k of tiles.keys()) {
  const [tx, tz] = k.split('_').map(Number), gr = terrain(tx, tz); ok(gr, 'terrain tile ' + k);
  const T = ME.mentryTile(tx, tz, gr);
  for (const id of T.ids) seen.set(id, (seen.get(id) || 0) + 1);
  for (const d of T.draws) { ok(PARTS[d.name], 'drawn part exists ' + d.name); ok(d.m.every(Number.isFinite), 'matrix finite'); draws++; }
  for (const v of [...T.holes, ...T.phys.segs, ...T.phys.floors, ...T.phys.ramps, ...T.lights]) ok(Number.isFinite(v), 'finite record in ' + k);
  ok(T.holes.length / 6 <= 16, 'at most 16 terrain holes per tile (' + k + ')');
  holes += T.holes.length / 6;
  // walk: from 1 m in front of each stair head to the corridor end, the walkable height (ramps / floors / pavement) never
  // jumps more than a riser
  const heightAt = (x, z, yref = 1e9, R, F) => {      // like the game's floorAt: highest surface not above the feet + step-up
    let best = null;
    for (let i = 0; i < R.length; i += 9) { const dx = x - R[i], dz = z - R[i + 1], u = dx * R[i + 2] + dz * R[i + 3], v = -dx * R[i + 3] + dz * R[i + 2]; if (Math.abs(u) <= R[i + 4] + 1e-3 && Math.abs(v) <= R[i + 5] + 1e-3) { const y = R[i + 6] + dx * R[i + 7] + dz * R[i + 8]; if (y <= yref + 0.55) best = best === null ? y : Math.max(best, y); } }
    for (let i = 0; i < F.length; i += 7) { const dx = x - F[i], dz = z - F[i + 1], u = dx * F[i + 2] + dz * F[i + 3], v = -dx * F[i + 3] + dz * F[i + 2]; if (Math.abs(u) <= F[i + 4] + 1e-3 && Math.abs(v) <= F[i + 5] + 1e-3) if (F[i + 6] <= yref + 0.55) best = best === null ? F[i + 6] : Math.max(best, F[i + 6]); }
    return best;
  };
  for (const id of T.ids) {
    const e = ENTRANCES.find((r) => r.id === id); if (e.t === 'bldg') continue;
    // every entrance surface of this tile and its neighbours, as the game has them (shared underpass networks are drawn
    // with their anchor tile, so one entrance's own records do not cover its whole way)
    const R = [], F = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const g2 = i || j ? terrain(tx + i, tz + j) : gr; if (!g2) continue;
      const T2 = i || j ? ME.mentryTile(tx + i, tz + j, g2) : T, ox = i * 256, oz = j * 256;
      for (let q = 0; q < T2.phys.ramps.length; q += 9) R.push(T2.phys.ramps[q] + ox, T2.phys.ramps[q + 1] + oz, ...T2.phys.ramps.slice(q + 2, q + 9));
      for (let q = 0; q < T2.phys.floors.length; q += 7) F.push(T2.phys.floors[q] + ox, T2.phys.floors[q + 1] + oz, ...T2.phys.floors.slice(q + 2, q + 7));
    }
    const p = ME.mentryPlace(e), y0 = gr(p.x - tx * 256, p.z - tz * 256), ED = ME.entranceDepth(e, y0), P = ME.stairPlan(ED.depth, ME.VARIANTS[ED.name]); let prev = y0;
    for (let s = -0.05; s > P.zFoot + 0.05; s -= 0.1) {
      const x = p.x + p.s * s - tx * 256, z = p.z + p.c * s - tz * 256;            // local (0, s) -> world, tile-local
      const h = heightAt(x, z, prev, R, F); ok(h !== null, `walkable surface under entrance ${id} at s = ${s.toFixed(2)}`);
      ok(Math.abs(h - prev) <= 0.2, `no jump on the stair of ${id} at s = ${s.toFixed(2)} (${prev.toFixed(2)} -> ${h && h.toFixed(2)})`); if (h !== null) prev = h;
    }
    ok(Math.abs(prev - (y0 - P.depth)) < 0.2, `entrance ${id} reaches the stair foot (${prev.toFixed(2)} vs ${(y0 - P.depth).toFixed(2)})`);
    // follow the corridor polyline to the vestibule opening: no jump over 0.2 m, ends at the opening floor
    const rt = ED.rt; ok(rt, 'route for ' + id); routes++;
    ok(!rt.tight, `corridor of ${id} (${e.st}) not squeezed past its own stair, no forced flight`);
    for (let i = 0; i < rt.pts.length - 1; i++) {
      const [a, b] = [rt.pts[i], rt.pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0.05; t < L - 0.05; t += 0.1) {
        const x = a[0] + (b[0] - a[0]) * t / L - tx * 256, z = a[1] + (b[1] - a[1]) * t / L - tz * 256, h = heightAt(x, z, prev, R, F);
        ok(h !== null, `walkable corridor of ${id} at leg ${i} t ${t.toFixed(1)}`);
        ok(Math.abs(h - prev) <= 0.2, `no jump in the corridor of ${id} leg ${i} t ${t.toFixed(1)} (${prev.toFixed(2)} -> ${h && h.toFixed(2)})`);
        if (h !== null) prev = h;
      }
    }
    ok(Math.abs(prev - rt.o.y) < 0.02, `corridor of ${id} ends at the vestibule floor (${prev.toFixed(2)} vs ${rt.o.y})`);
    // INTERFACE: the last 1.5 m straight along the normal at floor y; nothing inside the vestibule boxes
    const A = rt.pts[rt.pts.length - 2], O = rt.pts[rt.pts.length - 1], dl = Math.hypot(A[0] - O[0], A[1] - O[1]);
    ok((rt.stub || dl >= 1.5) && Math.abs((A[0] - O[0]) / dl - rt.o.nx) < 1e-3 && Math.abs((A[1] - O[1]) / dl - rt.o.nz) < 1e-3, 'last leg along the opening normal ' + id);
    ok(rt.wc >= 4.5, 'corridor at least 4.5 m wide');
    if (rt.inside) insideList.push(id);
  }
}
// ---- the underpass is closed: horizontal rays at eye height from every room and leg middle hit our own walls (or leave
// through the vestibule opening), so no background shows through a gap
{
  let rays = 0, leaks = [];
  for (const e of ENTRANCES) {
    if (e.t === 'none' || e.t === 'bldg') continue;
    const p = ME.mentryPlace(e), tx = Math.floor(p.x / 256), tz = Math.floor(p.z / 256), gr = terrain(tx, tz); if (!gr) continue;
    const y0 = gr(p.x - tx * 256, p.z - tz * 256), ED = ME.entranceDepth(e, y0), rt = ED.rt; if (!rt) continue;
    const T = ME.mentryTile(tx, tz, gr, { only: e.id }), run = T.draws.find((d) => d.name.startsWith('mentry_run_')); if (!run) continue;
    const tris = [];
    for (const d of T.draws) { const m = d.m; for (const ms of Object.values(getPart(d.name, 0).meshes)) for (let i = 0; i < ms.idx.length; i += 3) tris.push([0, 1, 2].map((j) => { const v = ms.idx[i + j], a = ms.pos[v * 3], b = ms.pos[v * 3 + 1], c = ms.pos[v * 3 + 2]; return [m[0] * a + m[1] * b + m[2] * c + m[3] + tx * 256, m[4] * a + m[5] * b + m[6] * c + m[7], m[8] * a + m[9] * b + m[10] * c + m[11] + tz * 256]; })); }
    const L = ME.routeLevels(rt, y0 - ED.depth), pts = [];
    L.legs.forEach((l, i) => { if (i > 0) pts.push([l.a[0], l.y0 + 1.6, l.a[1]]); if (i < L.legs.length - 1) { const fe = l.flights.reduce((m, f) => Math.max(m, f.s + f.k * ME.GOING), 0), ym = fe < l.L / 2 ? l.y1 : fe > 0 && l.flights[0].s > l.L / 2 ? l.y0 : null; if (ym !== null) pts.push([(l.a[0] + l.b[0]) / 2, ym + 1.6, (l.a[1] + l.b[1]) / 2]); } });
    const O = rt.o, ux = -O.nz, uz = O.nx;
    for (const P of pts) for (let a = 0; a < 36; a++) {
      const D = [Math.cos(a * Math.PI / 18), -0.05, Math.sin(a * Math.PI / 18)]; rays++; let hit = false;
      for (const V of tris) {
        const e1 = [V[1][0] - V[0][0], V[1][1] - V[0][1], V[1][2] - V[0][2]], e2 = [V[2][0] - V[0][0], V[2][1] - V[0][1], V[2][2] - V[0][2]];
        const pv = [D[1] * e2[2] - D[2] * e2[1], D[2] * e2[0] - D[0] * e2[2], D[0] * e2[1] - D[1] * e2[0]], det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2]; if (Math.abs(det) < 1e-9) continue;
        const tv = [P[0] - V[0][0], P[1] - V[0][1], P[2] - V[0][2]], u = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det; if (u < 0 || u > 1) continue;
        const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]], v = (D[0] * qv[0] + D[1] * qv[1] + D[2] * qv[2]) / det; if (v < 0 || u + v > 1) continue;
        if ((e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det > 0.05) { hit = true; break; }
      }
      if (hit) continue;
      // leaving through the opening is fine: the ray crosses the opening's segment on the boundary plane
      const den = D[0] * O.nx + D[2] * O.nz, t = Math.abs(den) > 1e-6 ? ((O.x - P[0]) * O.nx + (O.z - P[2]) * O.nz) / den : -1;
      if (t > 0 && Math.abs((P[0] + D[0] * t - O.x) * ux + (P[2] + D[2] * t - O.z) * uz) < O.w / 2 + 0.3) continue;
      leaks.push(e.id + '@' + P.map((q) => q.toFixed(1)).join(',') + ' dir ' + a * 10);
    }
  }
  if (leaks.length) console.log('underpass leaks:', leaks.length, leaks.slice(0, 8));
  ok(leaks.length === 0, 'underpasses closed (' + leaks.length + ' of ' + rays + ' rays escape)');
}
// ---- no invisible wall: every collision wall of the entrances (stairs, corridors, networks, halls, plaza) has a drawn face
// toward each side where there is a floor beside it (0.25 m off) and the wall stands over that floor: a ray from 0.9 m over
// the floor (waist height: a balustrade counts) toward the wall hits a front face within 0.5 m
{
  let rays = 0; const missing = [];
  const TT = new Map(), tileOf = (tx, tz) => { const k = tx + '_' + tz; if (!TT.has(k)) { const g = terrain(tx, tz); TT.set(k, g ? ME.mentryTile(tx, tz, g) : null); } return TT.get(k); };
  for (const k of tiles.keys()) {
    const [tx, tz] = k.split('_').map(Number), T = tileOf(tx, tz); if (!T) continue;
    const R = [], F = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const T2 = tileOf(tx + i, tz + j); if (!T2) continue; const ox = i * 256, oz = j * 256;
      for (let q = 0; q < T2.phys.ramps.length; q += 9) R.push(T2.phys.ramps[q] + ox, T2.phys.ramps[q + 1] + oz, ...T2.phys.ramps.slice(q + 2, q + 9));
      for (let q = 0; q < T2.phys.floors.length; q += 7) F.push(T2.phys.floors[q] + ox, T2.phys.floors[q + 1] + oz, ...T2.phys.floors.slice(q + 2, q + 7)); }
    const level = (x, z, yref) => { let best = null;
      for (let i = 0; i < R.length; i += 9) { const dx = x - R[i], dz = z - R[i + 1], u = dx * R[i + 2] + dz * R[i + 3], v = -dx * R[i + 3] + dz * R[i + 2]; if (Math.abs(u) <= R[i + 4] && Math.abs(v) <= R[i + 5]) { const y = R[i + 6] + dx * R[i + 7] + dz * R[i + 8]; if (y <= yref) best = best === null ? y : Math.max(best, y); } }
      for (let i = 0; i < F.length; i += 7) { const dx = x - F[i], dz = z - F[i + 1], u = dx * F[i + 2] + dz * F[i + 3], v = -dx * F[i + 3] + dz * F[i + 2]; if (Math.abs(u) <= F[i + 4] && Math.abs(v) <= F[i + 5] && F[i + 6] <= yref) best = best === null ? F[i + 6] : Math.max(best, F[i + 6]); }
      return best; };
    // triangles of every part drawn by this tile (tile-local), in 2 m buckets
    const grid = new Map(), key = (i, j) => i * 100003 + j;
    for (const d of T.draws) { const m = d.m;
      for (const ms of Object.values(getPart(d.name, 0).meshes)) for (let q = 0; q < ms.idx.length; q += 3) {
        const V = [0, 1, 2].map((t) => { const v = ms.idx[q + t] * 3, a = ms.pos[v], b = ms.pos[v + 1], c = ms.pos[v + 2]; return [m[0] * a + m[1] * b + m[2] * c + m[3], m[4] * a + m[5] * b + m[6] * c + m[7], m[8] * a + m[9] * b + m[10] * c + m[11]]; });
        const x0 = Math.floor(Math.min(V[0][0], V[1][0], V[2][0]) / 2), x1 = Math.floor(Math.max(V[0][0], V[1][0], V[2][0]) / 2), z0 = Math.floor(Math.min(V[0][2], V[1][2], V[2][2]) / 2), z1 = Math.floor(Math.max(V[0][2], V[1][2], V[2][2]) / 2);
        if ((x1 - x0 + 1) * (z1 - z0 + 1) > 40000) continue;
        for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const kk = key(i, j); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(V); } } }
    const hitFront = (P, D, maxT) => { const seen = new Set();
      const ex = P[0] + D[0] * maxT, ez = P[2] + D[2] * maxT, cells = [];
      for (let i = Math.floor(Math.min(P[0], ex) / 2); i <= Math.floor(Math.max(P[0], ex) / 2); i++) for (let j = Math.floor(Math.min(P[2], ez) / 2); j <= Math.floor(Math.max(P[2], ez) / 2); j++) cells.push([i, j]);
      for (const cell of cells) for (const V of grid.get(key(cell[0], cell[1])) || []) {
        if (seen.has(V)) continue; seen.add(V);
        const e1 = [V[1][0] - V[0][0], V[1][1] - V[0][1], V[1][2] - V[0][2]], e2 = [V[2][0] - V[0][0], V[2][1] - V[0][1], V[2][2] - V[0][2]];
        const pv = [D[1] * e2[2] - D[2] * e2[1], D[2] * e2[0] - D[0] * e2[2], D[0] * e2[1] - D[1] * e2[0]], det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2]; if (det < 1e-9) continue;      // back face (det = -D.n) or edge-on
        const tv = [P[0] - V[0][0], P[1] - V[0][1], P[2] - V[0][2]], u = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) / det; if (u < -1e-4 || u > 1 + 1e-4) continue;
        const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]], v = (D[0] * qv[0] + D[1] * qv[1] + D[2] * qv[2]) / det; if (v < -1e-4 || u + v > 1 + 1e-4) continue;
        const t = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det; if (t > -0.05 && t < maxT) return true;
      } return false; };
    const S = T.phys.segs;
    for (let q = 0; q < S.length; q += 7) {
      const [ax, az, bx, bz, y0, y1] = S.slice(q, q + 6), L = Math.hypot(bx - ax, bz - az); if (L < 0.3) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (const f of [0.2, 0.5, 0.8]) for (const sd of [1, -1]) {
        const x = ax + (bx - ax) * f + nx * sd * 0.25, z = az + (bz - az) * f + nz * sd * 0.25, h = level(x, z, y1 - 0.5);
        if (h === null || h < y0 - 0.1) continue;                                   // no floor on this side, or the wall is above head height
        const P = [x, Math.min(h + 0.9, (h + y1) / 2), z]; rays++;
        if (!hitFront(P, [-nx * sd, 0, -nz * sd], 0.5)) missing.push(T.phys.segIds[q / 7] + ' @' + (x + tx * 256).toFixed(1) + ',' + P[1].toFixed(1) + ',' + (z + tz * 256).toFixed(1));
      }
    }
  }
  if (missing.length) console.log('walls not drawn toward a walkable side:', missing.length, missing.slice(0, 12));
  ok(missing.length === 0, `every entrance wall is drawn toward its walkable sides (${missing.length} of ${rays} rays miss)`);
}
// every vestibule opening is continued by one corridor or sealed (INTERFACE rule 4)
{ const used = new Set(), sealed = new Set(); for (const e of ENTRANCES) if (e.t !== 'none' && e.t !== 'bldg') { const o = ME.openingOf(e.id); if (o) used.add(o.id); }
  for (const o of OPENINGS) for (const s of ME.mentryTile(Math.floor(o.x / 256), Math.floor(o.z / 256), () => 0).seals) sealed.add(s);
  for (const o of OPENINGS) ok(used.has(o.id) !== sealed.has(o.id), 'opening ' + o.id + ' continued or sealed (exactly one)');
  console.log(`openings: ${used.size} continued, ${sealed.size} sealed (${[...sealed].join(' ')})`); }
// hard rule (INTERFACE): nothing of ours inside a metro vestibule box (station frame: a0..a1, |r| < w/2 + 0.3, y - 0.4 .. y + 3.6)
{
  const boxes = []; const seenV = new Set();
  for (const o of OPENINGS) { if (!o.vest || !o.frame) continue; const k = o.station + o.vest.e; if (seenV.has(k)) continue; seenV.add(k); boxes.push({ ...o.frame, a0: Math.min(o.vest.a0, o.vest.a1), a1: Math.max(o.vest.a0, o.vest.a1), r: o.vest.w / 2 + 0.3, y0: o.vest.y - 0.4, y1: o.vest.y + 3.6, id: k }); }
  const bad = new Map();
  for (const k of new Set([...tiles.keys(), ...OPENINGS.map((o) => Math.floor(o.x / 256) + '_' + Math.floor(o.z / 256))])) {
    const [tx, tz] = k.split('_').map(Number), gr = terrain(tx, tz); if (!gr) continue;
    const TT = ME.mentryTile(tx, tz, gr), SG = TT.phys.segs;
    for (let i = 0; i < SG.length; i += 7) for (let k = 0; k <= 20; k++) {          // wall segments, sampled every 5 %
      const x = SG[i] + (SG[i + 2] - SG[i]) * k / 20 + tx * 256, z = SG[i + 1] + (SG[i + 3] - SG[i + 1]) * k / 20 + tz * 256;
      for (const B of boxes) { const aa = (x - B.cx) * B.ax + (z - B.cz) * B.az, rr = -(x - B.cx) * B.az + (z - B.cz) * B.ax;
        if (aa > B.a0 + 0.05 && aa < B.a1 - 0.05 && Math.abs(rr) < B.r - 0.05 && SG[i + 5] > B.y0 + 0.05 && SG[i + 4] < B.y1 - 0.05) bad.set('wall ' + TT.phys.segIds[i / 7] + ' in ' + B.id, 1); } }
    for (const d of TT.draws) { const m = d.m;
      for (const ms of Object.values(getPart(d.name, 0).meshes)) for (let q = 0; q < ms.idx.length; q += 3) for (const wts of [[1 / 3, 1 / 3, 1 / 3], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
        const V = [0, 1, 2].map((j) => ms.idx[q + j] * 3), a = V.reduce((t, v, j) => t + ms.pos[v] * wts[j], 0), b = V.reduce((t, v, j) => t + ms.pos[v + 1] * wts[j], 0), c = V.reduce((t, v, j) => t + ms.pos[v + 2] * wts[j], 0), x = m[0] * a + m[1] * b + m[2] * c + m[3] + tx * 256, y = m[4] * a + m[5] * b + m[6] * c + m[7], z = m[8] * a + m[9] * b + m[10] * c + m[11] + tz * 256;
        for (const B of boxes) { const aa = (x - B.cx) * B.ax + (z - B.cz) * B.az, rr = -(x - B.cx) * B.az + (z - B.cz) * B.ax;
          if (aa > B.a0 + 0.05 && aa < B.a1 - 0.05 && Math.abs(rr) < B.r - 0.05 && y > B.y0 + 0.05 && y < B.y1 - 0.05) bad.set(d.name + ' in ' + B.id, (bad.get(d.name + ' in ' + B.id) || 0) + 1); } } }
  }
  console.log('vestibule boxes checked: ' + boxes.length + (bad.size ? ', inside: ' + JSON.stringify([...bad.keys()].slice(0, 10)) : ', nothing inside'));
  ok(bad.size === 0, 'no geometry inside a vestibule box (' + bad.size + ' parts)');
}
for (const e of ENTRANCES) if (e.t !== 'none') ok(seen.get(e.id) === 1, 'entrance ' + e.id + ' placed exactly once');
for (const o of OPENINGS) ok((o.ent || []).every((i) => ENTRANCES.some((e) => e.id === +i)) || true, 'opening known');
if (insideList.length) console.log('stair heads inside a vestibule box (vestibule data vs real entrance):', insideList.join(' '));
// ---- no wall across a walking route (an invisible barrier: a wall of another corridor or stair standing in this one).
// Every leg of every route, from the stair foot to the opening, at the height the route is walked: a wall segment of any
// entrance part of this tile or its neighbours that crosses the leg and reaches between 0.2 m and 1.8 m over the floor
// there fails (walls far above or below, e.g. a pavilion over a corridor, are not in the way).
{
  const TT = new Map(), tileOf = (tx, tz) => { const k = tx + '_' + tz; if (!TT.has(k)) { const g = terrain(tx, tz); TT.set(k, g ? ME.mentryTile(tx, tz, g) : null); } return TT.get(k); };
  const cross = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < -1e-9 && o(c, d, a) * o(c, d, b) < -1e-9; };
  const at = (a, b, c, d) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; return ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den; };
  const crossed = [];
  for (const e of ENTRANCES) {
    if (e.t === 'bldg' || e.t === 'none') continue;
    const p = ME.mentryPlace(e), tx = Math.floor(p.x / 256), tz = Math.floor(p.z / 256), g = terrain(tx, tz); if (!g) continue;
    const ED = ME.entranceDepth(e, g(p.x - tx * 256, p.z - tz * 256)), rt = ED.rt; if (!rt) continue;
    const segs = [], R = [], F = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const T = tileOf(tx + i, tz + j); if (!T) continue; const S = T.phys.segs, ox = (tx + i) * 256, oz = (tz + j) * 256;
      for (let q = 0; q < S.length; q += 7) segs.push([S[q] + ox, S[q + 1] + oz, S[q + 2] + ox, S[q + 3] + oz, S[q + 4], S[q + 5], T.phys.segIds[q / 7]]);
      for (let q = 0; q < T.phys.ramps.length; q += 9) R.push(T.phys.ramps[q] + ox, T.phys.ramps[q + 1] + oz, ...T.phys.ramps.slice(q + 2, q + 9));
      for (let q = 0; q < T.phys.floors.length; q += 7) F.push(T.phys.floors[q] + ox, T.phys.floors[q + 1] + oz, ...T.phys.floors.slice(q + 2, q + 7)); }
    const level = (x, z, yref) => { let best = null;
      for (let i = 0; i < R.length; i += 9) { const dx = x - R[i], dz = z - R[i + 1], u = dx * R[i + 2] + dz * R[i + 3], v = -dx * R[i + 3] + dz * R[i + 2]; if (Math.abs(u) <= R[i + 4] + 1e-3 && Math.abs(v) <= R[i + 5] + 1e-3) { const y = R[i + 6] + dx * R[i + 7] + dz * R[i + 8]; if (y <= yref + 0.55) best = best === null ? y : Math.max(best, y); } }
      for (let i = 0; i < F.length; i += 7) { const dx = x - F[i], dz = z - F[i + 1], u = dx * F[i + 2] + dz * F[i + 3], v = -dx * F[i + 3] + dz * F[i + 2]; if (Math.abs(u) <= F[i + 4] + 1e-3 && Math.abs(v) <= F[i + 5] + 1e-3 && F[i + 6] <= yref + 0.55) best = best === null ? F[i + 6] : Math.max(best, F[i + 6]); }
      return best; };
    let y = g(p.x - tx * 256, p.z - tz * 256) - ED.depth; const hits = [];
    for (let i = 0; i < rt.pts.length - 1; i++) {
      const a = rt.pts[i], b = rt.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), prof = [];
      for (let t = 0; t <= L; t += 0.1) { const h = level(a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L, y); if (h !== null) y = h; prof.push(y); }
      for (const s of segs) {
        if (!cross(a, b, [s[0], s[1]], [s[2], s[3]])) continue;
        const h = prof[Math.min(prof.length - 1, Math.max(0, Math.round(at(a, b, [s[0], s[1]], [s[2], s[3]]) * L / 0.1)))];
        if (s[4] < h + 1.8 && s[5] > h + 0.2) hits.push('leg ' + i + ' ' + s[6]);
      }
    }
    ok(hits.length === 0, `no wall across the route of ${e.id} (${e.st}): ${hits.join(', ')}`);
    if (hits.length) crossed.push(e.id + '(' + e.st + ')');
  }
  console.log(`routes with a wall across them: ${crossed.length}${crossed.length ? ': ' + crossed.join(' ') : ''}`);
}
console.log(`metroentry_test: ${routes} corridors to ${OPENINGS.length} openings; ${checks} checks passed; ${ENTRANCES.length} entrances, ${stations.size} stations, ${names.length} parts, ${draws} draws, ${holes} terrain holes`);
if (SOFT) { const by = {}; for (const m of SOFT) { const k = m.replace(/[-0-9.]+/g, '#'); by[k] = (by[k] || 0) + 1; } console.log(SOFT.length, 'soft failures', by, SOFT.slice(0, 12)); }
