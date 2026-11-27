// Knock a wall down in the game: node tools/walltest.mjs <outdir> [query]
// Picks the solid interior wall piece nearest the player on their floor, looks at it, removes it; checks the triangles vanished
// (pixels changed), collision is gone, the edit is saved, and it stays removed after the tile is rebuilt.
import puppeteer from 'puppeteer-core';
const [out = '.', query = 'auto=1&spawn=3&occ=builder&time=13&nz=1'] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:8123';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`${base}/index.html?${query}`); await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000 });
await new Promise((r) => setTimeout(r, 3000));
const R = await p.evaluate(() => {
  const g = window.__game, W = g.world, P = g.player; let best = null, bd = 1e9;
  for (const t of W.nearTiles) for (const s of t.segs) {
    if (!s.pid || s.block !== 7 || Math.abs(s.y0 - P.pos.y) > 0.3 || Math.hypot(s.x1 - s.x0, s.z1 - s.z0) < 1.2) continue;
    const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, d = Math.hypot(cx - P.pos.x, cz - P.pos.z); if (d < bd && d > 1.5) { bd = d; best = { t, s, cx, cz }; }
  }
  if (!best) return null; const { s, cx, cz } = best, ex = s.x1 - s.x0, ez = s.z1 - s.z0, l = Math.hypot(ex, ez), nx = -ez / l, nz = ex / l;
  // stand 2.5 m in front of it on the side the player is, facing it
  const side = Math.sign((P.pos.x - cx) * nx + (P.pos.z - cz) * nz) || 1; P.pos.x = cx + nx * 2.5 * side; P.pos.z = cz + nz * 2.5 * side; P.pos.y = s.y0;
  P.yaw = Math.atan2(nx * side, nz * side); P.pitch = -0.05; window.__wall = { key: best.t.key, pid: s.pid, cx, cz, nx: nx * side, nz: nz * side, y: s.y0 };
  return window.__wall;
});
if (!R) { console.log('no wall found'); process.exit(1); }
await new Promise((r) => setTimeout(r, 1200)); await p.screenshot({ path: `${out}/wall_before.png` });
const A = await p.evaluate(() => {
  const g = window.__game, W = g.world, w = window.__wall, t = W.gtiles.get(w.key);
  const blocked = () => { const h = W.col.ray(w.cx + w.nx * 1, w.cz + w.nz * 1, w.cx - w.nx * 1, w.cz - w.nz * 1, 1, null, w.y + 1); return h ? (h.seg.pid === w.pid ? 'this wall' : 'other: type ' + h.seg.type) : false; };
  const before = blocked(), t0 = performance.now(), ok = W.removePiece(t, w.pid), ms = performance.now() - t0;
  return { before, ok, ms: +ms.toFixed(1), after: blocked(), segsLeft: t.segs.filter((q) => q.pid === w.pid).length, saved: (g.state.tiles[w.key].p || {})[w.pid] };
});
await new Promise((r) => setTimeout(r, 800)); await p.screenshot({ path: `${out}/wall_after.png` });
// rebuild the tile: still removed?
const C = await p.evaluate(async () => {
  const g = window.__game, W = g.world, w = window.__wall; W.city.rebuildTile(w.key);
  await new Promise((res) => { const f = W.city.onGameTile; W.city.onGameTile = (t, d) => { f(t, d); if (t.tx + '_' + t.tz === w.key) { W.city.onGameTile = f; res(); } }; });
  await new Promise((r) => setTimeout(r, 500));
  const t = W.gtiles.get(w.key); const h = W.col.ray(w.cx + w.nx, w.cz + w.nz, w.cx - w.nx, w.cz - w.nz, 1, null, w.y + 1); return { afterRebuild: h ? (h.seg.pid === w.pid ? 'this wall' : 'other: type ' + h.seg.type) : false, segsLeftRebuilt: t.segs.filter((q) => q.pid === w.pid).length };
});
await p.screenshot({ path: `${out}/wall_rebuilt.png` });
console.log(JSON.stringify({ wall: R.pid, ...A, ...C })); for (const e of errs.slice(0, 5)) console.log('ERR', e);
await b.close();
