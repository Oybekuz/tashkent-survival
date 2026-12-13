// In-game look at the bodies (Go server): A looks at B standing a few metres away, then at the nearest zombies.
//   node tools/bodyshot.mjs <outdir> [spawnIdx=0] [base=http://localhost:8080]
import puppeteer from 'puppeteer-core';
const [out = '.', spawn = '0', base = 'http://localhost:8080'] = process.argv.slice(2);
const acct = async (name) => { for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) return r.json(); } throw new Error('no account'); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const errs = [];
async function player(name, query) {
  const s = await acct(name); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errs.push(name + ': ' + e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => { localStorage.setItem('tashkent.session', JSON.stringify(s)); }, s);
  await p.goto(`${base}/index.html?${query}`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  return p;
}
const run = Date.now().toString(36).slice(-5);
const A = await player('cam_' + run, `auto=1&spawn=${spawn}&occ=builder&god=1`);
const pa = await A.evaluate(() => ({ ...window.__game.player.pos }));
const B = await player('pose_' + run, `auto=1&occ=builder&god=1&x=${(pa.x + 2.2).toFixed(2)}&z=${(pa.z - 0.6).toFixed(2)}`);
await wait(4000);
const look = (p, tx, ty, tz) => p.evaluate((tx, ty, tz) => { const P = window.__game.player, e = P.pos, eh = 1.6; const dx = tx - e.x, dz = tz - e.z; P.yaw = Math.atan2(-dx, -dz); P.pitch = Math.atan2(ty - (e.y + eh), Math.hypot(dx, dz)); }, tx, ty, tz);
const pb = await B.evaluate(() => ({ ...window.__game.player.pos }));
await B.evaluate(() => { window.__game.player.yaw = Math.PI / 2 + 0.5; });   // turn B roughly towards A
for (const [k, f] of [['stand', null], ['crouch', () => { window.__game.player.crouch = true; }]]) {
  if (f) await B.evaluate(f);
  for (let i = 0; i < 10; i++) { await look(A, pb.x, pb.y + 1.1, pb.z); await wait(150); }
  await A.screenshot({ path: `${out}/player_${k}.jpg`, type: 'jpeg', quality: 85 });
}
for (let i = 0; i < 40; i++) { if (await A.evaluate(() => window.__game.zombies.list.length)) break; await wait(1000); }
const zs = await A.evaluate(() => { const g = window.__game, P = g.player.pos; return g.zombies.list.map((z) => ({ x: z.x, y: z.y, z: z.z, d: Math.hypot(z.x - P.x, z.z - P.z), st: z.state, dead: z.dead })).sort((a, b) => a.d - b.d).slice(0, 3); });
console.log('zombies', JSON.stringify(zs.map((z) => ({ d: +z.d.toFixed(1), st: z.st }))));
// a fresh character may start anywhere: one per zombie, 3 m away, looking at it
let i = 0;
for (const z0 of zs) {
  const ang = [0, 1.57, 3.14, 4.71][i % 4], C = await player(`look${i}_` + run, `auto=1&occ=builder&god=1&x=${(z0.x + Math.sin(ang) * 3).toFixed(2)}&z=${(z0.z + Math.cos(ang) * 3).toFixed(2)}`);
  await wait(800);
  for (let k = 0; k < 15; k++) {
    await C.evaluate((z0) => { const g = window.__game, P = g.player, z = g.zombies.list.filter((q) => !q.dead).sort((a, b) => Math.hypot(a.x - P.pos.x, a.z - P.pos.z) - Math.hypot(b.x - P.pos.x, b.z - P.pos.z))[0] || z0;
      const dx = z.x - P.pos.x, dz = z.z - P.pos.z, d = Math.hypot(dx, dz); P.yaw = Math.atan2(-dx, -dz); P.pitch = Math.atan2(z.y + 1.0 - (P.pos.y + 1.6), d);
      g.opts.fov = Math.max(10, Math.min(60, 2 * Math.atan(2.2 / d) * 180 / Math.PI)); }, z0);
    await wait(100);
  }
  await C.screenshot({ path: `${out}/zombie_${i++}.jpg`, type: 'jpeg', quality: 85 });
  await C.close();
}
console.log('errors', errs.slice(0, 6));
await browser.close();
