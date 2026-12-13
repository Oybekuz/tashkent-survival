// The same windows in their three looks (intact, smashed with shards in the frame, glass cleared out), from outside and inside,
// against a game server (the states go through the game's own calls and the server).
//   node tools/winlook.mjs <outdir> [base=http://localhost:8090] [x,z=-2500,1500] [n=4]     KIND=HOUSE: only windows of that
//   building kind. Ground-floor windows only (the server takes a smash only from a player in reach).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [out, base = 'http://localhost:8090', at = '-2500,1500', nArg = '4'] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const [x0, z0] = at.split(',').map(Number), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'wl' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
await p.goto(`${base}/index.html?auto=1&x=${x0}&z=${z0}&occ=builder&time=${process.env.TIME || 11}`);
await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready && window.__game.testReady()', { timeout: 240000, polling: 500 });
await p.addStyleTag({ content: '#hud,#menu,#msgs,#log,#cross,#prompt,#moodles{display:none!important}' });
await p.evaluate(() => {
  const g = window.__game, P = g.player; window.__cam = null; g.ui.locked = () => true;
  const up = P.update.bind(P);
  P.update = function (dt) { const c = window.__cam; if (!c) return up(dt); this.pos.x = c.x; this.pos.z = c.z; this.pos.y = c.y - 1.66; g.camera.position.set(c.x, c.y, c.z); g.camera.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); };
});
await wait(3000);
// windows near the start: no grille, no planks, intact, a free spot 2.6 m out and 1.4 m in; a mix of storeys
const picks = await p.evaluate((n, kind) => {
  const g = window.__game, W = g.world, all = [];
  for (const t of W.nearTiles) for (const [i, w] of t.nd.wins.entries()) {
    if (kind && !t.nd.buildings.some((b) => b.kindName === kind && b.wins.includes(i))) continue;
    if (w.state !== 0 || w.bars || w.grille || w.w < 0.6) continue;
    const ox = w.x + w.nx * 2.6, oz = w.z + w.nz * 2.6, ix = w.x - w.nx * 1.4, iz = w.z - w.nz * 1.4;
    const fl = W.floorAt(ix, iz, w.y0); if (fl == null || w.y0 - fl > 1.6 || w.y0 - fl < 0.2) continue;
    if (!W.col.free(ix, iz, 0.3, fl)) continue;
    all.push({ key: t.key, i, id: w.id, x: w.x, z: w.z, nx: w.nx, nz: w.nz, yc: (w.y0 + w.y1) / 2, fl, d: Math.hypot(w.x - g.player.pos.x, w.z - g.player.pos.z), up: w.y0 - (W.floorAt(ox, oz, null) ?? 0) > 2.2 });
  }
  all.sort((a, b) => a.d - b.d);
  const res = []; for (const a of all) if (!a.up && res.length < n && !res.some((r) => r.id.split(':')[0] === a.id.split(':')[0] && res.length < 2)) res.push(a);
  return res;
}, Number(nArg), process.env.KIND || '');
console.log('windows', picks.map((w) => w.id).join(' '));
const look = (from, at) => ({ x: from[0], y: from[1], z: from[2], yaw: Math.atan2(-(at[0] - from[0]), -(at[2] - from[2])), pitch: Math.atan2(at[1] - from[1], Math.hypot(at[0] - from[0], at[2] - from[2])) });
const settle = async () => { await wait(800); await p.waitForFunction('window.__game.testReady()', { timeout: 90000 }).catch(() => {}); await wait(1500); };
for (const [n, w] of picks.entries()) {
  const views = [['out', look([w.x + w.nx * 2.6 + w.nz * 0.5, w.yc + 0.1, w.z + w.nz * 2.6 - w.nx * 0.5], [w.x, w.yc, w.z])],
    ['in', look([w.x - w.nx * 1.4, w.fl + 1.66, w.z - w.nz * 1.4], [w.x, w.yc, w.z])]];
  for (const st of [0, 2, 3]) {
    if (st) {                                                     // in reach outside (the server checks it), then the game's call
      await p.evaluate((c) => { window.__cam = c; }, look([w.x + w.nx * 1.1, w.fl + 1.66, w.z + w.nz * 1.1], [w.x, w.yc, w.z])); await wait(1500);
      await p.evaluate((w, st) => { const g = window.__game, t = g.world.gtiles.get(w.key); if (st === 2) g.breakWindow(t, w.i); else g.world.setWindow(t, w.i, 3); }, w, st);
      await settle();
    }
    for (const [vn, c] of views) { await p.evaluate((c) => { window.__cam = c; }, c); await settle(); await p.screenshot({ path: `${out}/w${n}_${vn}_${st}.jpg`, type: 'jpeg', quality: 85 }); }
  }
  const s = await p.evaluate((w) => { const t = window.__game.world.gtiles.get(w.key); return t.nd.wins[w.i].state; }, w);
  console.log(n, w.id, w.up ? 'upper' : 'ground', 'final state', s);
}
await b.close();
