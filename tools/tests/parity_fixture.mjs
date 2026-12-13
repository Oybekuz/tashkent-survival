// Fixture for the Go port (server/game/parity_test.go): the browser game answers floor / collision / ray / path queries on
// the full-detail tiles around a spawn; the same tiles are generated for the server (gamegen, same seed) next to it.
//   node tools/tests/parity_fixture.mjs [outdir=server/game/testdata] [query]
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const [out = 'server/game/testdata', query = 'auto=1&offline&spawn=3&occ=builder&time=13'] = process.argv.slice(2);   // offline: on the static server
const base = process.env.BASE || 'http://localhost:8123';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${base}/index.html?${query}`); await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000 });
await new Promise((r) => setTimeout(r, 6000));
const fx = await p.evaluate(() => {
  const g = window.__game, W = g.world;
  for (const c of g.vehicles.list) if (c.seg) W.col.remove(c.seg);         // cars are server entities, not tile data
  let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const tiles = W.nearTiles.filter((t) => t.ct.detail === 0), Q = { seed: g.state.seed, tiles: W.nearTiles.map((t) => [t.tx, t.tz]), floor: [], free: [], ray: [], path: [] };
  // buildings the browser holds at mid detail (no interiors): keep queries 12 m away from them
  const partial = W.nearTiles.filter((t) => t.ct.detail !== 0).flatMap((t) => t.nd.buildings);
  const nearPartial = (x, z) => partial.some((b) => x > b.minx - 12 && x < b.maxx + 12 && z > b.minz - 12 && z < b.maxz + 12);
  for (const t of tiles) {
    const ox = t.tx * 256, oz = t.tz * 256;
    for (let n = 0; n < 400; n++) {
      const x = ox + 12 + rnd() * 232, z = oz + 12 + rnd() * 232; if (nearPartial(x, z)) continue; const b = W.buildingAt(x, z);
      const ys = b ? b.levels.map((l) => l[0]) : [W.city.ground(x, z)];
      const y = ys[Math.floor(rnd() * ys.length)] + 0.1;
      Q.floor.push([x, z, y, W.floorAt(x, z, y)]);
      Q.free.push([x, z, 0.3, y, W.col.free(x, z, 0.3, y)]);
      const a = rnd() * 6.283, L = 1 + rnd() * 7, x1 = x + Math.cos(a) * L, z1 = z + Math.sin(a) * L, h = W.col.ray(x, z, x1, z1, 1, null, y + 1);
      Q.ray.push([x, z, x1, z1, y + 1, h ? +h.t.toFixed(4) : -1]);
    }
    for (const b of t.nd.buildings) {
      if (b.nx * b.nz > 900) continue;
      for (let n = 0; n < 3; n++) {
        const lv = b.levels[Math.floor(rnd() * b.levels.length)][0], pick = () => { for (let k = 0; k < 40; k++) { const [x, z] = W.fromCell(b, rnd() * b.nx, rnd() * b.nz); if (W.buildingAt(x, z) === b) return [x, z]; } return null; };
        const A = pick(), B = pick(); if (!A || !B) continue;
        const pts = W.navPath(b, lv, A[0], A[1], B[0], B[1]);
        Q.path.push([b.id, t.tx, t.tz, lv, A[0], A[1], B[0], B[1], pts ? pts.length : -1]);
      }
    }
  }
  return Q;
});
await b.close();
fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'parity.json'), JSON.stringify(fx));
for (const [tx, tz] of fx.tiles) console.log(execFileSync('node', ['tools/gamegen.mjs', `${tx},${tz}`, '--seed', String(fx.seed), '--dir', path.join(out, 'tiles')]).toString().trim());
console.log(`fixture: ${fx.tiles.length} tiles, ${fx.floor.length} floor, ${fx.ray.length} ray, ${fx.path.length} path queries (seed ${fx.seed})`);
