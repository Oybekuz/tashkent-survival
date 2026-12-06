// Road tunnels and their open-cut ramps (tools/world/s3_roads.py, s3b_streets.py, bake_terrain.py; public/src/kit/fam_roadtunnel.js).
//   node tools/tests/roadtunnel_test.mjs [--all]
// 1. Data, every tile: covered parts lie under the terrain (roof top below the ground), open cuts are carved under the deck
//    (both not inside a portal's terrain hole: the ground is carved up to the portal line, the 2 m raster blends the two),
//    no street polygon is drawn over an open cut (over a covered tunnel the streets that cross it at grade are drawn as
//    usual), no NaN.
// 2. Tiles with a portal (all tiles with tunnel records with --all): built with the browser's tile builder + deriveGame, then a
//    body walks every depressed piece with the server's floorAt rule (public/src/gworld.js, server/game/mapdata.go): it stays on the
//    deck, no wall crosses the way, a body standing on the ground over a covered tunnel does not drop into it (it may stand on a
//    building floor or a pavement slab up to a step above the terrain), and the portal's
//    terrain hole is among the 16 the terrain draws.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const warn = console.warn; console.warn = () => {};
const TB = await import(pathToFileURL(path.join(ROOT, 'public/src/w/tilebuild.js')).href); await TB.kitReady; console.warn = warn;
const { deriveGame } = await import(pathToFileURL(path.join(ROOT, 'public/src/gamedata.js')).href);
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json')));
const ALL = process.argv.includes('--all');
let checks = 0; const fails = new Map();
const ok = (c, name, info) => { checks++; if (!c) { const f = fails.get(name) || { n: 0, ex: [] }; f.n++; if (f.ex.length < 3) f.ex.push(info); fails.set(name, f); } };
const bin = (k) => { const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, `public/world/tiles/${k}.bin.gz`))); return TB.decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); };
const inRing = (r, x, z) => { let c = false; const n = r.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = r[i * 2] / 10, zi = r[i * 2 + 1] / 10, xj = r[j * 2] / 10, zj = r[j * 2 + 1] / 10; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const inPoly = (p, x, z) => inRing(p[0], x, z) && !p.slice(1).some((h) => inRing(h, x, z));

// ------------------------------------------------------------------------------------------ 1. data
const tiles = []; let npts = 0;
for (const f of fs.readdirSync(path.join(ROOT, 'public/world/tiles'))) {
  if (!f.endsWith('.json')) continue; const k = f.slice(0, -5); const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/tiles', f)));
  if (!j.rt && !j.rh) continue; tiles.push([k, j]);
  const b = bin(k);
  for (const r of j.rt || []) {
    const [, hw, wf, clear, roof, , pts] = r;
    ok(hw > 0 && wf > hw && clear > 250 && roof > 0, 'record header sane', `${k} ${r.slice(0, 5)}`);
    for (let i = 0; i < pts.length; i += 8) {
      const x = pts[i] / 10, z = pts[i + 1] / 10, y = pts[i + 2] / 100, st = pts[i + 5]; npts++;
      ok(pts.slice(i, i + 8).every(Number.isFinite), 'no NaN', k);
      if (x < 0.5 || z < 0.5 || x > 255.5 || z > 255.5) continue;
      const g = TB.heightAt(b.h, x, z);
      const atPortal = (j.rh || []).some((h) => { const l = Math.hypot(h[4], h[5]) || 1, dx = x - h[0] / 10, dz = z - h[1] / 10, al = (dx * h[4] + dz * h[5]) / l, ac = (-dx * h[5] + dz * h[4]) / l; return Math.abs(al) < 3.1 && Math.abs(ac) < h[6] / 10 + 0.45; });
      if (st === 2 && !atPortal) ok(y + clear / 100 + roof / 100 <= g + 0.05, 'covered: roof under the ground', `${k} ${x},${z} road ${y} ground ${g.toFixed(2)}`);
      if (st === 1 && !atPortal) ok(g <= y + 0.02, 'open cut: ground carved under the deck', `${k} ${x},${z} road ${y} ground ${g.toFixed(2)}`);
      if (st === 1) for (const key of ['sa', 'sb', 'sd']) ok(!(j[key] || []).some((p) => inPoly(p, x, z)), 'no street surface over a depressed road', `${k} ${key} ${x},${z}`);
    }
  }
}
console.log(`road tunnel data: ${tiles.length} tiles, ${npts} points`);

// ------------------------------------------------------------------------------------------ 2. build + walk
const STEP_UP = 0.55;
function world(k, j) {
  const [tx, tz] = k.split('_').map(Number), b = bin(k), mf = path.join(ROOT, `public/world/metro/${k}.json`);
  if (fs.existsSync(mf)) j = { ...j, mt: JSON.parse(fs.readFileSync(mf)) };
  const t = TB.buildTile(b, j, tx, tz, { kinds: META.kinds, structs: META.structs, archetypes: META.archetypes, physics: true, state: {}, gens: [] }, 0);
  const D = deriveGame(t.game, t.parts, tx, tz, b.h, 1);
  return { tx, tz, b, t, D };
}
const cache = new Map();
const W = (k) => { if (!cache.has(k)) { const e = tiles.find((q) => q[0] === k); const p = path.join(ROOT, `public/world/tiles/${k}.json`); if (!fs.existsSync(p)) return null; cache.set(k, world(k, e ? e[1] : JSON.parse(fs.readFileSync(p)))); if (cache.size > 12) cache.delete(cache.keys().next().value); } return cache.get(k); };
function near(x, z) {      // own tile, plus a neighbour only within 12 m of its edge (nothing of a tile reaches further over)
  const tx = Math.floor(x / 256), tz = Math.floor(z / 256), fx = x - tx * 256, fz = z - tz * 256, M = 12, out = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if ((dx < 0 && fx > M) || (dx > 0 && fx < 256 - M) || (dz < 0 && fz > M) || (dz > 0 && fz < 256 - M)) continue; const w = W(`${tx + dx}_${tz + dz}`); if (w) out.push(w); }
  return out;
}
function ground(x, z) { const w = W(`${Math.floor(x / 256)}_${Math.floor(z / 256)}`); return w ? TB.heightAt(w.b.h, x - w.tx * 256, z - w.tz * 256) : null; }
function top(ws, x, z, y) { let best = -1e9; for (const w of ws) for (const s of w.D.surfs) { const dx = x - s.cx, dz = z - s.cz, lx = dx * s.ux + dz * s.uz, lz = -dx * s.uz + dz * s.ux; if (Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue; const h = s.y + dx * s.gx + dz * s.gz; if (h <= y + STEP_UP && h > best) best = h; } return best; }
function inB(b, x, z) { const dx = x - b.cx, dz = z - b.cz, lx = dx * b.ux + dz * b.uz + b.nx * 0.75, lz = -dx * b.uz + dz * b.ux + b.nz * 0.75; const i = Math.floor(lx / 1.5), j = Math.floor(lz / 1.5); return i >= 0 && j >= 0 && i < b.nx && j < b.nz && !!b.mask[i + j * b.nx]; }
function floorAt(ws, x, z, y) {
  const terr = ground(x, z), best = top(ws, x, z, y);
  if (best > -1e8 && (terr === null || best >= terr - 0.05 || terr > y + STEP_UP)) return best;
  if (best > -1e8 && ws.some((w) => w.D.buildings.some((b) => inB(b, x, z)))) return best;
  return terr ?? best;
}
const cross = (ax, az, bx, bz, cx, cz, dx, dz) => { const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(d) < 1e-9) return false; const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d; return t >= 0 && t <= 1 && u >= 0 && u <= 1; };
const pickT = tiles.filter(([, j]) => ALL || j.rh);
let walks = 0, holeTiles = 0;
for (const [k, j] of pickT) {
  const w = W(k); if (!w) continue; const { tx, tz } = w, ox = tx * 256, oz = tz * 256;
  // portal holes: inside the 16 the terrain shader reads
  for (const r of j.rh || []) { const x = r[0] / 10 + ox, z = r[1] / 10 + oz, H = w.t.holes; let found = -1; for (let i = 0; i < H.length; i += 6) if (Math.hypot(H[i] - x, H[i + 1] - z) < 0.05) { found = i / 6; break; } ok(found >= 0 && found < 16, 'portal hole among the first 16', `${k} ${x.toFixed(1)},${z.toFixed(1)} index ${found}`); holeTiles++; }
  for (const r of j.rt || []) {
    const pts = r[6], n = pts.length / 8, clear = r[3] / 100, wf = r[2] / 10;
    const P = (i) => ({ x: pts[i * 8] / 10 + ox, z: pts[i * 8 + 1] / 10 + oz, y: pts[i * 8 + 2] / 100, st: pts[i * 8 + 5], tx: pts[i * 8 + 6] / 1000, tz: pts[i * 8 + 7] / 1000 });
    for (const lane of [0, -0.6]) {                                    // the centre line and a lane further left
      let y = null, label = `${k} rt ${r[5]} lane ${lane}`;
      for (let i = 0; i < n - 1; i++) {
        const a = P(i), b = P(i + 1); if (a.st === 0 && b.st === 0) continue;
        const L = Math.hypot(b.x - a.x, b.z - a.z), m = Math.max(1, Math.ceil(L / 0.5));
        for (let s = 0; s <= m; s++) {
          const f = s / m, cx = a.x + (b.x - a.x) * f, cz = a.z + (b.z - a.z) * f, nx = -(a.tz + (b.tz - a.tz) * f), nz = a.tx + (b.tx - a.tx) * f, off = lane * (r[1] / 10);
          const x = cx + nx * off, z = cz + nz * off, yr = a.y + (b.y - a.y) * f;
          const ws = near(x, z); if (y === null) y = yr + 0.02;
          const yn = floorAt(ws, x, z, y);
          ok(Math.abs(yn - (yr + 0.02)) < 0.25, 'walk: stays on the deck', `${label} at ${x.toFixed(1)},${z.toFixed(1)} floor ${yn.toFixed(2)} deck ${(yr + 0.02).toFixed(2)} state ${a.st}${b.st}`);
          if (s > 0) {
            const px = x - (b.x - a.x) / m, pz = z - (b.z - a.z) / m;
            const hit = ws.some((q) => q.D.segs.some((sg) => sg.type !== undefined && sg.y1 > yn + 0.3 && sg.y0 < yn + 1.6 && cross(px, pz, x, z, sg.x0, sg.z0, sg.x1, sg.z1)));
            ok(!hit, 'walk: no wall across the way', `${label} at ${x.toFixed(1)},${z.toFixed(1)}`);
          }
          y = Math.abs(yn - (yr + 0.02)) < 0.25 ? yn : yr + 0.02;
          const inHole = (j.rh || []).some((h) => { const l = Math.hypot(h[4], h[5]) || 1, dx = x - ox - h[0] / 10, dz = z - oz - h[1] / 10; return Math.abs((dx * h[4] + dz * h[5]) / l) < 3.1 && Math.abs((-dx * h[5] + dz * h[4]) / l) < h[6] / 10 + 0.45; });
          if (s === m >> 1 && a.st === 2 && b.st === 2 && !inHole) {     // on the ground over the tunnel (not in a portal's terrain hole: the slab is the ground there)
            const g = ground(x, z); if (g !== null) { const f = floorAt(ws, x, z, g + 0.05); ok(f > g - 0.3, 'ground over a covered tunnel holds', `${label} at ${x.toFixed(1)},${z.toFixed(1)} ground ${g.toFixed(2)} floor ${f.toFixed(2)}`); }
          }
        }
      }
      walks++;
    }
    ok(wf > 0 && clear > 0, 'piece ok', k);
  }
}
console.log(`walked ${walks} piece lanes on ${pickT.length} tiles, ${holeTiles} portal holes`);
for (const [name, f] of fails) console.log('FAIL', name + ':', f.n, ' e.g.', f.ex.join(' | '));
console.log(fails.size ? `${[...fails.values()].reduce((s, f) => s + f.n, 0)} of ${checks} checks failed` : `all ${checks} checks pass`);
process.exit(fails.size ? 1 : 0);
