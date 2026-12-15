// Metro test: alignment data, tile ownership, seams between tiles, geometry budgets, walkable floors and connected stairs.
//   node tools/tests/metro_test.mjs [--all] [--dir world/build/metro_tiles]
// Reads world/build/metro.json (server/worldgen/metro.go) and the per-tile records (staging folder by default; after the
// rebuild use --dir public/world/metro). Builds metro-only tiles with the browser's tile builder and derives the gameplay data with
// public/src/gamedata.js (what the Go server uses), then walks: tunnel beds and walkways, platforms, platform -> stairs ->
// vestibule -> turnstiles -> every opening, elevated platform -> stairs -> street, into parked trains.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIR = path.join(ROOT, opt('--dir', 'world/build/metro_tiles')), ALL = args.includes('--all');
const warn = console.warn; console.warn = () => {};
const TB = await import(pathToFileURL(path.join(ROOT, 'public/src/w/tilebuild.js')).href); await TB.kitReady; console.warn = warn;
const { deriveGame } = await import(pathToFileURL(path.join(ROOT, 'public/src/gamedata.js')).href);
const { stationStyle } = await import(pathToFileURL(path.join(ROOT, 'public/src/kit/metro_styles.js')).href);
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json')));
const NET = JSON.parse(fs.readFileSync(path.join(ROOT, 'world/build/metro.json')));
const D = NET.D;
let fails = 0, checks = 0; const errs = {};
const ok = (c, what, detail) => { checks++; if (!c) { fails++; (errs[what] || (errs[what] = [])).push(detail); } return c; };

// ------------------------------------------------------------------------------------------ 1. alignment data
for (let pi = 0; pi < NET.pieces.length; pi++) {
  const p = NET.pieces[pi], n = p.n;
  for (let i = 0; i < n - 1; i++) {
    const L = Math.hypot(p.x[i + 1] - p.x[i], p.z[i + 1] - p.z[i]);
    ok(Math.abs(L - D) < 0.05, 'sample spacing', `piece ${pi} i ${i} L ${L.toFixed(3)}`);
    ok(Math.abs(p.y[i + 1] - p.y[i]) / D <= 0.0402, 'gradient <= 40 per mille', `piece ${pi} i ${i} ${((p.y[i + 1] - p.y[i]) / D * 1000).toFixed(1)}`);
    if (i > 0) {
      const a = Math.atan2(p.z[i] - p.z[i - 1], p.x[i] - p.x[i - 1]), b = Math.atan2(p.z[i + 1] - p.z[i], p.x[i + 1] - p.x[i]); let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d;
      ok(d < D / (p.pair ? 120 : 60), 'curvature radius >= 120 m', `piece ${pi} i ${i} R ${(D / d).toFixed(0)}`);
      ok(Math.abs(p.y[i + 1] - 2 * p.y[i] + p.y[i - 1]) < 0.02, 'vertical curves smooth (radius >= 450 m)', `piece ${pi} i ${i}`);
    }
    ok(Math.abs(Math.hypot(p.tx[i], p.tz[i]) - 1) < 1e-3, 'unit tangents', `piece ${pi} i ${i}`);
    if (p.typ[i] === 0) ok(p.y[i] + 5.8 <= p.gs[i] + 0.05, 'tunnel box under the ground', `piece ${pi} i ${i} cover ${(p.gs[i] - p.y[i] - 5.8).toFixed(2)}`);      // crown 5.3 m over the rail, 0.5 m roof
    if (p.typ[i] === 5 && p.typ[i - 1] === 5 && p.typ[i + 1] === 5) ok(p.y[i] - 2.3 - p.g[i] > 0.5, 'viaduct above the ground', `piece ${pi} i ${i}`);
  }
}
for (const st of NET.stations) {
  const p = NET.pieces[st.piece];
  for (let k = st.k0; k < st.k1; k++) ok(Math.abs(p.y[k + 1] - p.y[k]) < 0.002, 'station platform level', `${st.name} k ${k}`);
  for (let k = st.k0 + 1; k < st.k1; k++) { const c = (p.x[k] - p.x[k - 1]) * (p.z[k + 1] - p.z[k]) - (p.z[k] - p.z[k - 1]) * (p.x[k + 1] - p.x[k]); ok(Math.abs(c) < 0.02, 'station straight', `${st.name} k ${k}`); }
  if (st.kind === 'u') {
    ok(st.vest && st.vest.length > 0, 'underground station has a vestibule', st.name);
    for (const v of st.vest || []) { ok(v.open.length + (v.xfer || []).length > 0, 'vestibule has an opening (street or transfer)', st.name); ok(v.rise > 3.5 && v.rise < 14, 'vestibule rise sensible', `${st.name} ${v.rise}`); }
  }
}

// ------------------------------------------------------------------------------------------ 2. tile ownership and windows
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
const TILES = new Map(files.map((f) => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(DIR, f)))]));
const owner = NET.pieces.map((p) => new Array(p.n - 1).fill(null));
for (const [k, mt] of TILES) for (const r of mt.a) {
  const p = NET.pieces[r.p];
  for (const [a, b] of r.own) for (let i = a; i < b; i++) { ok(owner[r.p][i] === null, 'segment owned once', `piece ${r.p} seg ${i}`); owner[r.p][i] = k; }
  for (let j = 0; j < r.x.length; j++) { const i = r.i0 + j; if (!ok(r.x[j] === p.x[i] && r.z[j] === p.z[i] && r.y[j] === p.y[i] && r.sep[j] === p.sep[i] && r.tx[j] === p.tx[i] && r.typ[j] === p.typ[i], 'tile window equals the network', `${k} piece ${r.p} i ${i}`)) break; }
  for (const [a, b] of r.own) ok((a - r.i0 >= 1 || a === 0) && (b - r.i0 + 1 < r.x.length || b === p.n - 1), 'window margin round owned segments', `${k} piece ${r.p}`);
}
for (let pi = 0; pi < owner.length; pi++) ok(owner[pi].every((o) => o !== null), 'every segment owned', `piece ${pi}`);

// ------------------------------------------------------------------------------------------ 3. build tiles (metro only), seams, budgets
const meta = { kinds: META.kinds, structs: META.structs, archetypes: META.archetypes, physics: true, state: {}, gens: [] };
function bin(k) { const f = path.join(ROOT, `public/world/tiles/${k}.bin.gz`); if (!fs.existsSync(f)) return null; const raw = zlib.gunzipSync(fs.readFileSync(f)); return TB.decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); }
const built = new Map();
function build(k, det = 0) {
  const key = k + '/' + det; if (built.has(key)) return built.get(key);
  const [tx, tz] = k.split('_').map(Number), b = bin(k); if (!b) return null;
  const t = TB.buildTile(b, { mt: TILES.get(k) }, tx, tz, meta, det);
  const r = { t, tx, tz, b, D: det < 2 ? deriveGame(t.game, t.parts, tx, tz, b.h, 1) : null };
  if (built.size > 60) built.delete(built.keys().next().value);
  built.set(key, r); return r;
}
const tris = (t) => { let n = 0; for (const m in t.kit) n += t.kit[m].idx.length / 3; return n; };
// tiles to test: every tile with a station, a portal, a train or a deck, plus every 5th other tile (all with --all)
const pick = [...TILES.keys()].filter((k, i) => { const mt = TILES.get(k); return ALL || mt.s.length || mt.t.length || mt.h.length || i % 5 === 0 || mt.a.some((r) => r.typ.some((t) => t === 2 || t === 5)); });
let maxTris = [0, ''];
for (const k of pick) {
  const A = build(k, 0), B = build(k, 1); if (!A) continue;
  const n0 = tris(A.t), n1 = tris(B.t); if (n0 > maxTris[0]) maxTris = [n0, k];
  ok(n0 <= 160000, 'detail 0 metro triangles per tile <= 160k', `${k} ${n0}`);
  ok(n0 < 15000 || n1 <= n0 * 0.7, 'detail 1 at most 70 % of detail 0 (tunnel sections are the same at both, so tiles meet)', `${k} ${n1}/${n0}`);
  for (const m in A.t.kit) { let bad = 0; for (const v of A.t.kit[m].pos) if (!Number.isFinite(v)) bad++; ok(!bad, 'no NaN vertices', `${k} ${m}`); }
  for (const a of ['segs', 'floors', 'ramps']) ok(A.t.game[a].every(Number.isFinite), 'no NaN gameplay records', `${k} ${a}`);
  // every triangle faces the way its normals say (single-sided materials are culled from behind)
  for (const m in A.t.kit) { const M = A.t.kit[m]; let bad = 0, n = 0;
    for (let q = 0; q < M.idx.length; q += 3) { const [i0, i1, i2] = [M.idx[q], M.idx[q + 1], M.idx[q + 2]], P = (i) => [M.pos[i * 3], M.pos[i * 3 + 1], M.pos[i * 3 + 2]];
      const a = P(i0), b = P(i1), c = P(i2), e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...cr); if (l < 1e-6) continue;
      const nn = [0, 1, 2].map((j) => M.nor[i0 * 3 + j] + M.nor[i1 * 3 + j] + M.nor[i2 * 3 + j]); n++;
      if ((cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2]) / l < -0.2) bad++; }
    ok(bad <= n * 0.002, 'triangle winding agrees with normals', `${k} ${m} ${bad}/${n}`); }
  ok(A.t.holes.length / 6 <= 16, 'at most 16 terrain holes per tile', `${k} ${A.t.holes.length / 6}`);
}
// seams: at every sample where ownership passes from one tile to the next, the tunnel lining vertices of both tiles coincide
let seams = 0;
for (let pi = 0; pi < owner.length; pi++) {
  const p = NET.pieces[pi];
  for (let i = 1; i < owner[pi].length; i++) {
    const ka = owner[pi][i - 1], kb = owner[pi][i]; if (ka === kb) continue;
    if (!(p.typ[i - 1] === 0 && p.typ[i] === 0 && p.typ[i + 1] === 0)) continue;
    if (!ALL && seams > 40) continue;
    const A = build(ka, 0), B = build(kb, 0); if (!A || !B) continue;
    const plane = (r) => { const out = []; const m = r.t.kit['k:metro_lining']; if (!m) return out; const ox = r.tx * 256, oz = r.tz * 256;
      for (let v = 0; v < m.pos.length; v += 3) { const x = m.pos[v] + ox, z = m.pos[v + 2] + oz, d = (x - p.x[i]) * p.tx[i] + (z - p.z[i]) * p.tz[i]; if (Math.abs(d) < 0.003 && Math.hypot(x - p.x[i], z - p.z[i]) < 12) out.push([x, m.pos[v + 1], z]); } return out; };
    const va = plane(A), vb = plane(B); seams++;
    ok(va.length >= 20 && vb.length >= 20, 'lining reaches the seam from both tiles', `piece ${pi} i ${i} ${ka}|${kb} ${va.length}/${vb.length}`);
    let worst = 0; for (const a of va) { let best = 1e9; for (const b of vb) best = Math.min(best, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); worst = Math.max(worst, best); }
    ok(worst < 0.002, 'no gap at tile seams (lining vertices coincide)', `piece ${pi} i ${i} ${ka}|${kb} gap ${worst.toFixed(4)}`);
    // a near tile next to a middle-distance one: the same section, so the lining still closes
    const vb1 = plane(build(kb, 1)); let worst1 = 0;
    for (const a of va) { let best = 1e9; for (const b of vb1) best = Math.min(best, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); worst1 = Math.max(worst1, best); }
    ok(vb1.length >= 20 && worst1 < 0.002, 'no gap at seams between detail 0 and detail 1 tiles', `piece ${pi} i ${i} ${ka}|${kb} gap ${worst1.toFixed(4)}`);
  }
}

// openings sealed by the entrances' grilles (public/src/kit/fam_metroentry.js): the walk stops inside them
const sealCache = new Map();
async function sealedAt(o) {
  const tx = Math.floor(o.x / 256), tz = Math.floor(o.z / 256), k = tx + '_' + tz;
  if (!sealCache.has(k)) { let ids = []; try { const { mentryTile } = await import('../../public/src/kit/fam_metroentry.js'); ids = mentryTile(tx, tz, () => 0).seals; } catch (e) { /* no entrance kit */ } sealCache.set(k, new Set(ids)); }
  return sealCache.get(k).has(o.id);
}
// ------------------------------------------------------------------------------------------ 3b. nothing of the city reaches into a bore
// (terrain skirts, road-bridge abutments and piers, street geometry): build the full tile and test every non-metro vertex
let intrusions = 0;
for (const k of pick) {
  const [tx, tz] = k.split('_').map(Number), b = bin(k), f = path.join(ROOT, `public/world/tiles/${k}.json`); if (!b || !fs.existsSync(f)) continue;
  const mt = TILES.get(k); if (!mt.a.some((r) => r.typ.includes(0))) continue;
  const json = JSON.parse(fs.readFileSync(f)); json.mt = mt;
  const t = TB.buildTile(b, json, tx, tz, { ...meta, physics: false }, 2);
  const S = mt.a.map((r) => ({ r, n: r.x.length }));
  const inBore = (x, y, z) => { for (const { r, n } of S) for (let j = 0; j < n; j++) { if (r.typ[j] !== 0) continue; const dx = x - r.x[j], dz = z - r.z[j]; if (dx * dx + dz * dz > 40) continue;
    if (Math.abs(dx * r.tx[j] + dz * r.tz[j]) > 1.6) continue; const u = Math.abs(-dx * r.tz[j] + dz * r.tx[j]); if (u < r.sep[j] / 2 + 2.65 && y > r.y[j] - 0.1 && y < r.y[j] + 5.15) return true; } return false; };
  const ox = tx * 256, oz = tz * 256; let bad = 0, ex = '';
  const P = t.terrain.pos; for (let v = 0; v < P.length; v += 3) if (inBore(P[v] + ox, P[v + 1], P[v + 2] + oz)) { bad++; ex = 'terrain'; }
  for (const m in t.meshes) { const Q = t.meshes[m].pos; for (let v = 0; v < Q.length; v += 3) if (inBore(Q[v] + ox, Q[v + 1], Q[v + 2] + oz)) { bad++; ex = m; } }
  ok(!bad, 'no terrain or street geometry inside a tunnel bore', `${k} ${bad} vertices (${ex})`); intrusions += bad;
}

// ------------------------------------------------------------------------------------------ 4. walking (gameplay surfaces and walls as the server gets them)
function world(keys) {                     // surfaces + walls of several tiles
  const S = [], W = [];
  for (const k of new Set(keys)) { const r = build(k, 0); if (!r) continue; S.push(...r.D.surfs); for (const s of r.D.segs) if (s.block & 1 && !String(s.pid || '').startsWith('camp:')) W.push(s); }   // survivor camps (w/camps.js) are loose things in the way, walked round
  return { S, W };
}
function floorAt(Wd, x, z, y) {
  let best = -1e9;
  for (const s of Wd.S) { const dx = x - s.cx, dz = z - s.cz, lx = dx * s.ux + dz * s.uz, lz = -dx * s.uz + dz * s.ux; if (Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue; const h = s.y + dx * s.gx + dz * s.gz; if (h <= y + 0.55 && h > best) best = h; }
  return best;
}
function segDist(ax, az, bx, bz, cx, cz, dx, dz) {
  const d = (px, pz, qx, qz, rx, rz) => { const vx = rx - qx, vz = rz - qz, l = vx * vx + vz * vz || 1e-9; let t = ((px - qx) * vx + (pz - qz) * vz) / l; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - qx - vx * t, pz - qz - vz * t); };
  const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  if (o(ax, az, bx, bz, cx, cz) * o(ax, az, bx, bz, dx, dz) < 0 && o(cx, cz, dx, dz, ax, az) * o(cx, cz, dx, dz, bx, bz) < 0) return 0;
  return Math.min(d(ax, az, cx, cz, dx, dz), d(bx, bz, cx, cz, dx, dz), d(cx, cz, ax, az, bx, bz), d(dx, dz, ax, az, bx, bz));
}
// walk a polyline of [x, z] starting at height y0; every 0.25 m the floor must exist within a step and no wall may cross the way
function walk(Wd, pts, y0, label, radius = 0.25) {
  let y = floorAt(Wd, pts[0][0], pts[0][1], y0 + 0.3);
  if (!ok(y > -1e8 && Math.abs(y - y0) < 0.6, 'walk: floor at the start', `${label} start ${y.toFixed(2)} vs ${y0.toFixed(2)}`)) return null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.25));
    for (let j = 1; j <= n; j++) {
      const x0 = ax + (bx - ax) * (j - 1) / n, z0 = az + (bz - az) * (j - 1) / n, x = ax + (bx - ax) * j / n, z = az + (bz - az) * j / n;
      const h = floorAt(Wd, x, z, y);
      if (!ok(h > -1e8 && h > y - 0.7, 'walk: floor continues (no hole, no drop)', `${label} at ${x.toFixed(1)},${z.toFixed(1)} y ${y.toFixed(2)} -> ${h.toFixed(2)}`)) return null;
      for (const s of Wd.W) {
        if (s.y1 <= h + 0.25 || s.y0 >= h + 1.6) continue;
        if (segDist(x0, z0, x, z, s.x0, s.z0, s.x1, s.z1) < s.r + radius - 0.02) { ok(false, 'walk: no wall across the way', `${label} at ${x.toFixed(1)},${z.toFixed(1)} y ${h.toFixed(2)} wall ${s.x0.toFixed(1)},${s.z0.toFixed(1)}-${s.x1.toFixed(1)},${s.z1.toFixed(1)} [${s.y0.toFixed(1)},${s.y1.toFixed(1)}]`); return null; }
      }
      y = h;
    }
  }
  return y;
}
const tileOf = (x, z) => Math.floor(x / 256) + '_' + Math.floor(z / 256);
const near = (x, z, r = 140) => { const out = []; for (let dx = -r; dx <= r; dx += r) for (let dz = -r; dz <= r; dz += r) { const k = tileOf(x + dx, z + dz); if (TILES.has(k)) out.push(k); } return out; };
// 4a. tunnels: bed and walkway of both cells along a stretch of each piece near the tested tiles
let tunnelWalks = 0;
for (let pi = 0; pi < NET.pieces.length; pi++) {
  const p = NET.pieces[pi]; if (!p.pair) continue;
  for (let i = 40; i < p.n - 60 && (ALL || tunnelWalks < 12 * (pi + 1)); i += ALL ? 37 : 211) {
    if (!p.typ.slice(i - 2, i + 32).every((t) => t === 0)) continue;
    if (NET.trains.some((t) => t.piece === pi && Math.abs(t.s - (i + 15) * D) < 45 + 42)) continue;      // a parked train (80 m) blocks the bed
    const Wd = world(near(p.x[i + 15], p.z[i + 15]));
    for (const side of [-1, 1]) for (const [u, v, what] of [[0.3, -0.18, 'bed'], [-2.0, 1.1, 'walkway']]) {
      const pts = []; for (let k = i; k <= i + 30; k += 1) { const L = side * (p.sep[k] / 2 + u); pts.push([p.x[k] - p.tz[k] * L, p.z[k] + p.tx[k] * L]); }
      walk(Wd, pts, p.y[i] + v, `tunnel ${what} piece ${pi} i ${i} side ${side}`, 0.22); tunnelWalks++;
    }
  }
}
// 4b. underground stations: platform -> stair -> vestibule -> turnstile gap -> every opening
let stationWalks = 0;
for (const st of NET.stations) {
  const ax = st.ax, az = st.az, rx = -az, rz = ax, P = (a, u) => [st.cx + ax * a + rx * u, st.cz + az * a + rz * u];
  if (!bin(tileOf(st.cx, st.cz))) continue;          // outside the playable map
  const Wd = world(near(st.cx, st.cz, 160)), yp = st.yr + 1.1;
  if (st.kind === 'u') {
    { let a0 = -st.Lp / 2 + 8; const hs = (st.phole || []).slice().sort((x, y) => x.a0 - y.a0);      // along the platform, around openings in its floor
      for (const h of hs) { if (h.a0 - 1.5 > a0 + 1) walk(Wd, [P(a0, 1.3), P(h.a0 - 1.5, 1.3)], yp, `${st.name} platform`); a0 = Math.max(a0, h.a1 + 1.5); }
      if (st.Lp / 2 - 8 > a0 + 1) walk(Wd, [P(a0, 1.3), P(st.Lp / 2 - 8, 1.3)], yp, `${st.name} platform`); }
    for (const v of st.vest) {
      const e = v.e, hw = v.w / 2, at = e * (st.Lp / 2 + 5.5), span = 2 * hw - 5.0, gap = span / 8;
      let ug = 0, bu = 1e9; for (let i = 0; i < 8; i++) { const u = -hw + 2.5 + (i + 0.5) * gap; if (Math.abs(u) < bu) { bu = Math.abs(u); ug = u; } }
      for (const o of v.open) {
        const inside = [o.x - o.nx * 1.0, o.z - o.nz * 1.0];
        const a_in = (inside[0] - st.cx) * ax + (inside[1] - st.cz) * az, u_in = (inside[0] - st.cx) * rx + (inside[1] - st.cz) * rz;
        const sealed = await sealedAt(o);                                     // closed by a grille just outside (no entrance continues it)
        const end = sealed ? [o.x - o.nx * 0.3, o.z - o.nz * 0.3] : [o.x + o.nx * 0.05, o.z + o.nz * 0.05];
        const before = (o.side !== 'E' && o.a * e < at * e - 0.5) || Math.abs(v.a1) < st.Lp / 2 + 7.5;     // no turnstiles on the way (side opening before them, or an exit-only hall)
        const pts = before ? [P(v.a_foot - e * 3, 0), P(v.a_foot, 0), P(v.a_head, 0), P(v.a_head + e * 0.8, 0), P(o.side === 'E' ? v.a_head + e * 0.8 : a_in, o.side === 'E' ? o.u : 0), P(a_in, o.side === 'E' ? o.u : u_in * 0.4), inside, end]
          : [P(v.a_foot - e * 3, 0), P(v.a_foot, 0), P(v.a_head, 0), P(v.a_head + e * 1.0, 0), P(at - e * 1.2, ug), P(at + e * 1.2, ug), P(o.side === 'E' ? a_in - e * 2 : a_in, o.side === 'E' ? o.u : u_in * 0.4), inside, end];
        const y = walk(Wd, pts, yp, `${st.name} ${o.id} platform->opening`);
        if (y !== null) ok(Math.abs(y - o.y) < 0.05, 'opening floor at the interface level', `${o.id} ${y.toFixed(2)} vs ${o.y}`);
        stationWalks++;
      }
    }
    // from the platform down the staff steps to the track and into the tunnel walkway
    const pa = NET.pieces[st.piece];
    const k = st.k1 + 3; if (pa.typ[k] === 0) { const side = 1, L = side * (pa.sep[k] / 2 - 2.0); walk(Wd, [P(st.Lp / 2 - 6, st.Wp / 2 - 0.4), P(st.A1 - 0.5, st.Wp / 2 - 0.4), [pa.x[k] - pa.tz[k] * L, pa.z[k] + pa.tx[k] * L]], yp, `${st.name} platform->tunnel walkway`); }
  } else if (st.island) {                // elevated island: along the platform, then down each end's flight, through the turnstiles and out of the doors
    const sty = stationStyle(st.name, 'e'), escEnd = sty.escEnd || 1, climb = yp - st.ground, uB = st.sep / 2 + 2.6 + 0.3, gap = (2 * uB - 3.0) / 6;
    let ug = 0, bu = 1e9; for (let i = 0; i < 6; i++) { const u = -uB + 1.5 + (i + 0.5) * gap; if (Math.abs(u) < bu) { bu = Math.abs(u); ug = u; } }
    walk(Wd, [P(-st.Lp / 2 + 30, 3.4), P(st.Lp / 2 - 30, 3.4)], yp, `${st.name} elevated platform`);
    for (const e of [escEnd, -escEnd]) {
      const run = climb * (e === escEnd ? 1.73 : 2.0), aTop = e * (st.Lp / 2 - 4 - run), aBot = e * (st.Lp / 2 - 4), aEnd = e > 0 ? st.A1 : st.A0;
      const y = walk(Wd, [P(aTop - e * 3, 3.4), P(aTop - e * 3, 0), P(aTop - e * 0.5, 0), P(aBot, 0), P(aBot + e * 1.5, 0), P(aBot + e * 1.5, ug), P(e * (st.Lp / 2 + 0.5) + e * 1.5, ug), P(e * (st.Lp / 2 + 0.5) + e * 1.5, 0), P(aEnd - e * 0.4, 0)], yp, `${st.name} elevated ${e === escEnd ? 'escalator' : 'stair'} end`);
      if (y !== null) ok(Math.abs(y - st.ground) < 0.6, 'elevated exit reaches the street', `${st.name} ${y.toFixed(2)} vs ${st.ground.toFixed(2)}`);
      stationWalks++;
    }
  } else {
    const uOut = st.sep / 2 + 1.45 + st.Wp;
    for (const sd of [-1, 1]) {
      const u = sd * (st.sep / 2 + 1.45 + st.Wp / 2);
      walk(Wd, [P(-st.Lp / 2 + 6, u), P(st.Lp / 2 - 6, u)], yp, `${st.name} elevated platform ${sd}`);
      // platform -> doorway -> upper landing -> flight 1 -> landing -> flight 2 -> street
      const climb = yp - st.ground, run = Math.max(4, climb / 2 * 1.85), U = (d) => sd * (uOut + 0.3 + d);
      const y = walk(Wd, [P(-0.3, u), P(-0.3, sd * (uOut - 0.6)), P(-0.3, U(0.75)), P(1.5, U(0.75)), P(1.5 + run, U(0.75)), P(1.5 + run + 1.0, U(0.75)), P(1.5 + run + 1.0, U(2.25)), P(1.5 + run, U(2.25)), P(1.5, U(2.25)), P(-1.5, U(2.25))], yp, `${st.name} elevated stair ${sd}`);
      if (y !== null) ok(Math.abs(y - st.ground) < 0.3, 'elevated stair reaches the street', `${st.name} ${y.toFixed(2)} vs ${st.ground.toFixed(2)}`);
      stationWalks++;
    }
  }
}
// 4b2. interchange transfers: from one line's platform through the passage to the other line's platform (or up to the street)
let transferWalks = 0;
for (const xr of NET.transfers || []) {
  const A = NET.stations.find((s) => s.id === xr.a), B = NET.stations.find((s) => s.id === xr.b);
  if (!bin(tileOf(A.cx, A.cz))) continue;
  const leg = (st, toId) => { for (const v of st.vest || []) for (const o of v.xfer || []) if (o.to === toId) return { v, o }; return null; };
  const P = (st, a, u) => [st.cx + st.ax * a - st.az * u, st.cz + st.az * a + st.ax * u];
  const into = (st, l) => { const ia = (l.o.x - l.o.nx * 1.0 - st.cx) * st.ax + (l.o.z - l.o.nz * 1.0 - st.cz) * st.az; return [P(st, l.v.a_foot - l.v.e * 3, 1.0), P(st, l.v.a_foot, 0), P(st, l.v.a_head, 0), P(st, l.v.a_head + l.v.e * 0.8, 0), P(st, ia, 0), [l.o.x - l.o.nx * 1.0, l.o.z - l.o.nz * 1.0]]; };
  if (xr.direct) {                    // platform -> stair down through the platform -> passage -> stair up -> the other platform
    const pts = [P(A, xr.pts[0] ? ((xr.pts[0][0] - A.cx) * A.ax + (xr.pts[0][1] - A.cz) * A.az) - 4 * Math.sign((xr.pts[1][0] - xr.pts[0][0]) * A.ax + (xr.pts[1][1] - xr.pts[0][1]) * A.az) : 0, 0)].concat(xr.pts.map((q) => [q[0], q[1]]));
    const lastB = xr.pts[xr.pts.length - 1], prevB = xr.pts[xr.pts.length - 2], dB = Math.sign((lastB[0] - prevB[0]) * B.ax + (lastB[1] - prevB[1]) * B.az), aB = (lastB[0] - B.cx) * B.ax + (lastB[1] - B.cz) * B.az;
    pts.push(P(B, aB + dB * 4, 0));
    const keys = new Set(); for (const q of pts) for (const k of near(q[0], q[1], 60)) keys.add(k);
    const y = walk(world([...keys]), pts, A.yr + 1.1, `direct transfer ${A.name} -> ${B.name}`);
    if (y !== null) ok(Math.abs(y - (B.yr + 1.1)) < 0.1, 'direct transfer ends on the other platform', `${xr.id} ${y.toFixed(2)}`);
    transferWalks++; continue;
  }
  const la = leg(A, B.id); if (!ok(la, 'transfer opening exists', xr.id)) continue;
  let pts = into(A, la).concat(xr.pts.slice(1, -1).map((q) => [q[0], q[1]]));
  if (!xr.exit) { const lb = leg(B, A.id); if (!ok(lb, 'transfer opening exists at the other end', xr.id)) continue; pts = pts.concat(into(B, lb).reverse()); }
  else pts.push([xr.pts[xr.pts.length - 1][0], xr.pts[xr.pts.length - 1][1]]);
  const keys = new Set(); for (const q of pts) for (const k of near(q[0], q[1], 60)) keys.add(k);
  const y = walk(world([...keys]), pts, A.yr + 1.1, `transfer ${A.name} -> ${B.name}`);
  if (y !== null) ok(xr.exit ? Math.abs(y - xr.pts[xr.pts.length - 1][2]) < 0.3 : Math.abs(y - (B.yr + 1.1)) < 0.1, 'transfer ends on the other platform (or the street)', `${xr.id} ${y.toFixed(2)}`);
  transferWalks++;
}
// 4c. trains: the floor of every car is a walkable surface at the platform level (in stations)
for (const tr of NET.trains.filter((t) => t.where !== 'tunnel')) {
  const st = NET.stations.find((s) => s.id === tr.where); if (!bin(tileOf(st.cx, st.cz))) continue; const Wd = world(near(st.cx, st.cz));
  for (const [x, y, z] of tr.cars) { const h = floorAt(Wd, x, z, y + 1.2); ok(Math.abs(h - (y + 1.1)) < 0.08, 'train car floor walkable', `${tr.id} ${h.toFixed(2)} vs ${(y + 1.1).toFixed(2)}`); }
}

// ------------------------------------------------------------------------------------------ report
console.log(`metro test: transfers walked ${typeof transferWalks === 'number' ? transferWalks : 0}; ${NET.pieces.length} pieces, ${NET.stations.length} stations, ${TILES.size} tiles (${pick.length} built), ${seams} seams, ${tunnelWalks} tunnel walks, ${stationWalks} station walks`);
console.log(`largest metro tile ${maxTris[1]}: ${maxTris[0]} triangles at detail 0`);
for (const [what, list] of Object.entries(errs)) console.log(`FAIL ${what}: ${list.length}  e.g. ${list.slice(0, 3).join(' | ')}`);
console.log(fails ? `${fails} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(fails ? 1 : 0);
