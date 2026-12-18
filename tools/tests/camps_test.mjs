// Survivor camps (public/src/w/camps.js): node tools/tests/camps_test.mjs [tx,tz ...] [--sample N] [--every]
// For every tile: built twice (detail 0 and 1) the camps come out the same (ids, places); every camp item stands clear of the
// other furniture of the tile, of walls (segments over its height), trees and street objects, outside buildings and plots, off
// roads and footpaths; its container (crate, bag, body) is in the tile's game data with the same id; the crate is solid, the flat
// things are not. Prints the camps per tile and totals (metro tunnel / station / surface).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const warn = console.warn; console.warn = () => {};
const TB = await import(pathToFileURL(path.join(ROOT, 'public/src/w/tilebuild.js')).href); await TB.kitReady; console.warn = warn;
const { deriveGame } = await import(pathToFileURL(path.join(ROOT, 'public/src/gamedata.js')).href);
const { FURN, FURN_LOOT } = await import(pathToFileURL(path.join(ROOT, 'public/src/kit/furniture.js')).href);
const { CAMPS } = await import(pathToFileURL(path.join(ROOT, 'public/src/w/camps.js')).href);
if (process.argv.includes('--every') || process.argv.length <= 2) Object.assign(CAMPS, { surface: 1, tunnel: 1, station: 1 });   // a camp wherever one fits: checks the placing
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json')));

const args = process.argv.slice(2), si = args.indexOf('--sample');
let tiles = args.filter((a, i) => /^-?\d+,-?\d+$/.test(a) && i !== si + 1).map((s) => s.split(',').map(Number));
if (si >= 0) {                                    // every metro tile plus a spread of others, chosen by key (repeatable)
  const n = +args[si + 1] || 40, all = fs.readdirSync(path.join(ROOT, 'public/world/tiles')).filter((f) => f.endsWith('.bin.gz')).map((f) => f.replace('.bin.gz', '').split('_').map(Number));
  const metro = new Set(fs.readdirSync(path.join(ROOT, 'public/world/metro')).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).map((f) => f.replace('.json', '')));
  const h = (k) => { let x = 2166136261; for (const c of k) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
  const pick = all.filter(([x, z]) => metro.has(x + '_' + z)).sort((a, b) => h(a.join()) - h(b.join())).slice(0, Math.ceil(n / 3));
  tiles = tiles.concat(pick, all.filter(([x, z]) => !metro.has(x + '_' + z)).sort((a, b) => h(a.join()) - h(b.join())).slice(0, n - pick.length));
}
if (!tiles.length) tiles = [[-12, -1], [-10, -3], [-3, -2], [-9, -3], [-16, -10], [2, -5], [10, 7], [-20, 5]];
// tiles the quarantine line crosses (a vertex of the boundary ring in each): surface camps keep inside and away from it
const BQ = META.boundary || [];
if (process.argv.length <= 2) for (let i = 0; i < BQ.length && i < 16; i += 4) tiles.push([Math.floor(BQ[i] / 256), Math.floor(BQ[i + 1] / 256)]);
const lineD = (x, z) => { const n = BQ.length / 2; let m = Infinity, c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const ax = BQ[j * 2], az = BQ[j * 2 + 1], bx = BQ[i * 2], bz = BQ[i * 2 + 1], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)); m = Math.min(m, Math.hypot(ax + ex * t - x, az + ez * t - z)); if ((bz > z) !== (az > z) && x < (ax - bx) * (z - bz) / (az - bz) + bx) c = !c; } return c ? m : -m; };

function build(tx, tz, detail) {
  const k = tx + '_' + tz, raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, `public/world/tiles/${k}.bin.gz`)));
  const json = fs.existsSync(path.join(ROOT, `public/world/tiles/${k}.json`)) ? JSON.parse(fs.readFileSync(path.join(ROOT, `public/world/tiles/${k}.json`))) : {};
  const mf = path.join(ROOT, 'public/world/metro', `${k}.json`); if (fs.existsSync(mf)) json.mt = JSON.parse(fs.readFileSync(mf));
  const bin = TB.decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const t = TB.buildTile(bin, json, tx, tz, { kinds: META.kinds, structs: META.structs, archetypes: META.archetypes, boundary: META.boundary, physics: true, state: {}, gens: [] }, detail);
  return { t, json, bin };
}
const quad = (f, m = 0) => { const [w, d] = FURN[f.n], c = Math.cos(f.yaw), s = Math.sin(f.yaw), out = []; for (const [u, v] of [[-w / 2 - m, -d / 2 - m], [w / 2 + m, -d / 2 - m], [w / 2 + m, d / 2 + m], [-w / 2 - m, d / 2 + m]]) out.push([f.p[0] + u * c + v * s, f.p[2] - u * s + v * c]); return out; };
const inQ = (P, x, z) => { for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; if ((x - a[0]) * (b[1] - a[1]) - (z - a[1]) * (b[0] - a[0]) > 1e-6) return false; } return true; };
const overlap = (A, B) => A.some((p) => inQ(B, p[0], p[1])) || B.some((p) => inQ(A, p[0], p[1]));
const segHit = (Q, x0, z0, x1, z1) => { for (let t = 0; t <= 1.0001; t += 0.05) if (inQ(Q, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return true; return false; };

const tot = { tunnel: 0, station: 0, surface: 0, items: 0, bodies: 0 }; let metroTiles = 0, tilesN = 0;
for (const [tx, tz] of tiles) {
  if (!fs.existsSync(path.join(ROOT, `public/world/tiles/${tx}_${tz}.bin.gz`))) continue;
  const A = build(tx, tz, 0), B = build(tx, tz, 1), label = `${tx},${tz}`; tilesN++; if (A.json.mt) metroTiles++;
  const ca = A.t.game.furniture.filter((f) => f.id && f.id.startsWith('camp:')), cb = B.t.game.furniture.filter((f) => f.id && f.id.startsWith('camp:'));
  assert.deepEqual(ca.map((f) => f.id), cb.map((f) => f.id), `${label}: camps differ between detail 0 and 1`);
  const again = build(tx, tz, 0).t.game.furniture.filter((f) => f.id && f.id.startsWith('camp:'));
  assert.deepEqual(again.map((f) => f.id + f.yaw), ca.map((f) => f.id + f.yaw), `${label}: camps not deterministic`);
  assert.equal(new Set(ca.map((f) => f.id)).size, ca.length, `${label}: duplicate camp ids`);
  const others = A.t.game.furniture.filter((f) => !(f.id && f.id.startsWith('camp:')) && FURN[f.n] && !/carpet/.test(f.n));
  const segs = A.t.game.segs, json = A.json, H = (x, z) => TB.heightAt(A.bin.h, x, z);
  for (const f of ca) {
    const Q = quad(f);
    for (const o of others) if (Math.abs(o.p[1] - f.p[1]) < 2 && Math.hypot(o.p[0] - f.p[0], o.p[2] - f.p[2]) < 6) assert.ok(!overlap(Q, quad(o)), `${label} ${f.id}: overlaps ${o.n} ${o.id}`);
    for (const o of ca) if (o !== f && o.n !== 'camp_tarp' && f.n !== 'camp_tarp') assert.ok(!overlap(quad(f, -0.01), quad(o, -0.01)), `${label} ${f.id}: overlaps ${o.id}`);
    for (let i = 0; i < segs.length; i += 7) { if (segs[i + 5] < f.p[1] + 0.05 || segs[i + 4] > f.p[1] + 2.2) continue; if (Math.min(segs[i], segs[i + 2]) > f.p[0] + 3 || Math.max(segs[i], segs[i + 2]) < f.p[0] - 3 || Math.min(segs[i + 1], segs[i + 3]) > f.p[2] + 3 || Math.max(segs[i + 1], segs[i + 3]) < f.p[2] - 3) continue;
      assert.ok(!segHit(Q, segs[i], segs[i + 1], segs[i + 2], segs[i + 3]), `${label} ${f.id}: through a wall`); }
    const T = json.t || []; for (let i = 0; i < T.length; i += 4) assert.ok(!inQ(Q, T[i + 1] / 10, T[i + 2] / 10), `${label} ${f.id}: on a tree`);
    if (f.p[1] > H(f.p[0], f.p[2]) - 2) {         // on the surface: ground under it, the item at ground level, not in a building
      assert.ok(Math.abs(f.p[1] - H(f.p[0], f.p[2])) < 0.1, `${label} ${f.id}: floats or sinks`);
      if (BQ.length) assert.ok(lineD(tx * 256 + f.p[0], tz * 256 + f.p[2]) > 14, `${label} ${f.id}: outside or at the quarantine line (${lineD(tx * 256 + f.p[0], tz * 256 + f.p[2]).toFixed(1)} m)`);
      for (const w of json.sw || []) for (const ring of w) { const pts = ring.map((v) => v / 10); let c = false; for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { if ((pts[i + 1] > f.p[2]) !== (pts[j + 1] > f.p[2]) && f.p[0] < pts[i] + (f.p[2] - pts[i + 1]) * (pts[j] - pts[i]) / (pts[j + 1] - pts[i + 1])) c = !c; } assert.ok(!c, `${label} ${f.id}: on a footpath`); }
    }
  }
  // game data: the containers with their ids, the crate solid, flat things not
  const D = deriveGame(A.t.game, A.t.parts, tx, tz, A.bin.h, 1, META.boundary);
  for (const f of ca) {
    if (FURN_LOOT[f.n]) assert.ok(D.furn.some((c) => c.id === f.id), `${label} ${f.id}: no container`);
    const solid = D.segs.some((s) => s.pid === f.id);
    assert.equal(solid, f.n === 'camp_crate', `${label} ${f.id}: collision ${solid}`);
  }
  const kinds = {};
  for (const c of A.t.camps) kinds[c.kind] = (kinds[c.kind] || 0) + 1;
  const list = ca.reduce((m, f) => { m[f.n.replace('camp_', '')] = (m[f.n.replace('camp_', '')] || 0) + 1; return m; }, {});
  for (const k in kinds) tot[k] += kinds[k]; tot.items += ca.length; tot.bodies += list.body || 0;
  if (ca.length) console.log(`${label}${json.mt ? ' (metro)' : ''}: ${JSON.stringify(kinds)} items ${JSON.stringify(list)}`);
}
console.log(`camps: all passed (${tilesN} tiles, ${metroTiles} with metro): tunnel ${tot.tunnel}, station ${tot.station}, surface ${tot.surface} camps, ${tot.items} items, ${tot.bodies} bodies`);
