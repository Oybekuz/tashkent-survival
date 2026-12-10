// Climbing over walls and through windows in the game, against a game server (public/src/player.js tryVault, main.js climb,
// gworld.js climbRoom; server/game/sim.go Accept, climb.go ClimbRoom):
//   tools/testserver.sh --build --fresh; node tools/climbcheck.mjs [base=http://localhost:8090] [shotdir=data/test/out/climb]
// Spots in a mahalla west of the centre (frozen map data):
//   yard wall    a 2.3 m yard wall: running into it climbs over, the server keeps the player there
//   party wall   a 1.5 m wall right under the neighbour's ground-floor wall (it goes on up beside the low one): no climb into
//                that house through its wall
//   under slab   a sunken ground floor's outer wall, 2.3 m, with the next floor's slab on it: no climb out through the slab
//   window in    a house window with something close to the wall inside at another height (only what stands at the floor's
//                height counts now): smashed, cleared, held E climbs in
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || 'data/test/out/climb';
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'cl' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const errs = [], newPage = async () => { const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => errs.push(e.message)); return p; };
let page = await newPage(), loads = 0;
await page.goto(base + '/index.html'); await page.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
const enter = async (x, z) => {
  if (loads++) { const old = page; page = await newPage(); await old.close(); }   // a fresh tab per visit (a third load in one tab can stall)
  await page.goto(`${base}/index.html?auto=1&x=${x}&z=${z}&occ=builder&time=11`);
  await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready && window.__game.testReady()', { timeout: 240000, polling: 500 });
  await page.evaluate(() => { window.__game.ui.locked = () => true; }); await wait(3000);
  // the server takes moves only on tiles it has generated: wait until it stops correcting the player
  await page.evaluate(async () => { const g = window.__game, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let f = g.mp.fixes || 0, quiet = 0; for (let t = 0; t < 360 && quiet < 6; t++) { await sleep(500); const n = g.mp.fixes || 0; quiet = n === f ? quiet + 1 : 0; f = n; } });
};
// run at the wall piece `pid` (the segment nearest the player), straight at it, sprinting; where does the player end up?
const runAt = (pid) => page.evaluate(async (pid) => {
  const g = window.__game, W = g.world, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let best = null, bd = 1e9;
  for (const t of W.nearTiles) for (const s of t.segs) if (s.pid === pid) {
    const ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez, k = Math.max(0.1, Math.min(0.9, ((P.pos.x - s.x0) * ex + (P.pos.z - s.z0) * ez) / l2)), px = s.x0 + ex * k, pz = s.z0 + ez * k, d = Math.hypot(P.pos.x - px, P.pos.z - pz);
    if (d < bd) { bd = d; best = { px, pz, top: Math.max(s.y0, s.y1) }; }
  }
  if (!best) return { none: true };
  const sx = P.pos.x, sz = P.pos.z;
  const f0 = g.mp.fixes || 0, y0 = P.pos.y; P.yaw = Math.atan2(-(best.px - P.pos.x), -(best.pz - P.pos.z)); P.pitch = 0.15;
  g.input.keys.KeyW = true; g.input.keys.ShiftLeft = true;
  let climbed = false; for (let i = 0; i < 50; i++) { await sleep(50); if (P.climb && P.climb.vault) climbed = true; }
  g.input.keys.KeyW = false; g.input.keys.ShiftLeft = false; await sleep(2500);
  const crossed = ((P.pos.x - best.px) * (sx - best.px) + (P.pos.z - best.pz) * (sz - best.pz)) < 0;
  return { climbed, crossed, top: +(best.top - y0).toFixed(2), y: +P.pos.y.toFixed(2), fixes: (g.mp.fixes || 0) - f0, inside: (W.buildingAt(P.pos.x, P.pos.z) || {}).id || null };
}, pid);
// 1. a yard wall
await enter(-2801.54, 1520.89);
let r = await runAt('hw1355290707:w0:9:14:0');
await page.screenshot({ path: `${out}/yard_wall.jpg`, type: 'jpeg', quality: 84 });
check('climbs over a 2.3 m yard wall and the server keeps the player there', r.climbed && r.crossed && r.fixes === 0, r);
// 2. a low wall under the neighbour's ground-floor wall
await enter(-2805.84, 1620.72);
r = await runAt('hw1075952174:w0:0:4:1');
await page.screenshot({ path: `${out}/party_wall.jpg`, type: 'jpeg', quality: 84 });
check('no climb over a low wall into the house whose wall stands on it', !r.climbed && !r.crossed && r.inside !== 'hw1075952173', r);
// 3. from a sunken ground floor (1.9 m below the street) at its 2.3 m outer wall: the next floor's slab rests on it, no climb
// out to the street through it
await enter(-2700.2, 1769.3);
await page.evaluate(async () => { const g = window.__game, P = g.player; P.pos.y = g.world.floorAt(P.pos.x, P.pos.z, -7.5); P.vy = 0; await new Promise((r) => setTimeout(r, 1500)); });   // the spawn is on the floor above
r = await runAt('hw964905446:w0:1:21:0');
await page.screenshot({ path: `${out}/under_slab.jpg`, type: 'jpeg', quality: 84 });
check('no climb over a wall into the slab of the floor above', !r.climbed && !r.crossed, r);
// 4. through a ground-floor window (smashed, glass cleared, hold E)
const WIN = 'hw1101059947:0:4:7:0';
const wp = [-2402.94, 1510.23, -0.9842, 0.1769];                    // the window's point (outer face) and its outward normal
await enter((wp[0] + wp[2] * 1.0).toFixed(2), (wp[1] + wp[3] * 1.0).toFixed(2));
r = await page.evaluate(async (id) => {
  const g = window.__game, W = g.world, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let t = null, i = -1; for (const tt of W.nearTiles) tt.nd.wins.forEach((w, k) => { if (w.id === id) { t = tt; i = k; } });
  if (!t) return { none: true };
  const w = t.nd.wins[i]; if (w.state < 2) { g.breakWindow(t, i); await sleep(1500); } if (w.state === 2) { W.setWindow(t, i, 3); await sleep(1500); }
  const n0 = document.querySelectorAll('#log div').length, f0 = g.mp.fixes || 0, out0 = g.outside(w);
  P.yaw = Math.atan2(-(w.x - P.pos.x), -(w.z - P.pos.z)); g.windowHold(t, i); await sleep(2500);
  return { state: w.state, wasOutside: out0, outside: g.outside(w), fixes: (g.mp.fixes || 0) - f0, y: +P.pos.y.toFixed(2), log: [...document.querySelectorAll('#log div')].slice(n0).map((d) => d.textContent) };
}, WIN);
await page.screenshot({ path: `${out}/window_in.jpg`, type: 'jpeg', quality: 84 });
check('climbs in through a cleared ground-floor window, the server agrees', r.state === 3 && r.wasOutside && !r.outside && r.fixes === 0, r);
for (const e of errs.slice(0, 5)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
