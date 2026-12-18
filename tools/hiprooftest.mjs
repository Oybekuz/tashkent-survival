// Hip roofs in build mode through the real client (server/game/slope.go roofPlanes, public/src/build.js ROOF_PLANES):
//   GAME_TEST_GIVE=1 on the server, then  node tools/hiprooftest.mjs [base=http://localhost:8090] [outdir]
// In the open near the City Centre spawn: a 3 x 4 cell room of wall frames (one edge left open as a way in), roofed on all four
// sides: hip corners, slopes along the eaves, and a second row of two hip ends meeting in a short ridge. Every cell is placed
// through the server's checks; the browser's walkable surface over the roof (the same surfaces as the server's) follows the
// straight hip roof over the plan; screenshots from outside and from inside.
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || null;
if (out) (await import('node:fs')).mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const errs = [];
const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => errs.push(e.message));
// a new character at (x, z) (the way from the spawn to a free site is seldom straight: the site's character starts there)
async function enter(x, z) {
  const s = await acct('hip' + Date.now().toString(36).slice(-6));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?auto=1&x=${x}&z=${z}&occ=builder&time=10`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await wait(3000);
}
await enter(339.75, 757.43);
console.log('     in the game');
// a free site near the City Centre spawn: 3 x 4 cells and four cells round them on flat open ground
const site = await p.evaluate(() => {
  const g = window.__game, P = g.player, W = g.world, y = Math.round(P.pos.y * 100) / 100;
  const free = (ci, cj) => {
    for (let i = ci - 4; i <= ci + 6; i++) for (let j = cj - 4; j <= cj + 7; j++) {
      const x = i * 1.5 + 0.75, z = j * 1.5 + 0.75, gr = W.city.ground(x, z);
      if (gr === null || Math.abs(gr - y) > 0.3 || W.buildingAt(x, z)) return false;
      if (W.col.query(x - 0.9, z - 0.9, x + 0.9, z + 0.9).some((s) => (s.block & 1) && s.y1 > y + 0.2 && s.y0 < y + 5)) return false;
      if (W.surf.top(x, z, y + 6, 0) > y + 0.3) return false;
    }
    return true;
  };
  const c0 = [Math.floor(P.pos.x / 1.5), Math.floor(P.pos.z / 1.5)];
  for (let r = 3; r < 60; r++) for (let a = 0; a < 24; a++) { const ci = c0[0] + Math.round(Math.cos(a / 24 * 6.283) * r), cj = c0[1] + Math.round(Math.sin(a / 24 * 6.283) * r); if (free(ci, cj)) return { ci, cj, y }; }
  return null;
});
check('found a free building site', !!site, site);
if (!site) { await browser.close(); process.exit(1); }
const { ci, cj, y } = site;
await enter((site.ci + 1.5) * 1.5, (site.cj - 1.2) * 1.5);
await p.evaluate(() => {
  const g = window.__game, B = g.build; g.ui.locked = () => true; window.__res = [];
  const or = B.onResult.bind(B); B.onResult = (m) => { window.__res.push(m); or(m); };
  window.__act = async (what, secs, msg) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); window.__res.length = 0;
    g.mp.send({ t: 'build', op: 'start', what }); await sleep(secs * 1000 + 250); g.mp.send({ t: 'build', ...msg });
    for (let k = 0; k < 60 && !window.__res.length; k++) await sleep(100);
    return window.__res[0] || { ok: false, why: 'no answer' };
  };
  window.__walk = async (x, z) => {
    const P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let k = 0; k < 400; k++) { const dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz); if (d < 0.05) break; const s = Math.min(1, 0.35 / d); P.pos.x += dx * s; P.pos.z += dz * s; await sleep(90); }
  };
});
await p.evaluate(() => { const g = window.__game; for (const [id, q] of [['plank', 120], ['nails', 200], ['saw', 1]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
await p.waitForFunction(() => window.__game.player.count('plank') >= 120 && window.__game.player.count('saw') > 0, { timeout: 15000 });
const shot = async (name) => { if (!out) return; await wait(900); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 86 }); };
const walk = async (x, z) => {
  await p.evaluate((x, z) => window.__walk(x, z), x, z); await wait(300);
  const at = await p.evaluate(() => { const P = window.__game.player; return [P.pos.x, P.pos.y, P.pos.z]; });
  if (Math.hypot(at[0] - x, at[2] - z) > 0.3) console.log('     walk stopped short', at.map((v) => +v.toFixed(2)), 'of', [x, z]);
};
const build = (k, i, j, a, yy, secs) => p.evaluate((k, i, j, a, yy, secs) => window.__act('place:' + k, secs, { op: 'place', k, g: '', i, j, a, y: yy }), k, i, j, a, yy, secs);
await walk((ci + 1.5) * 1.5, (cj - 1.2) * 1.5);
await walk((ci + 1.5) * 1.5, (cj + 2) * 1.5);
// frames round the room from inside (1 m in from each edge), the south middle edge left open
const edges = [];
for (let k = 0; k < 3; k++) { if (k !== 1) edges.push([ci + k, cj, 0, ci + k + 0.5, cj + 0.7]); edges.push([ci + k, cj + 4, 0, ci + k + 0.5, cj + 3.3]); }
for (let k = 0; k < 4; k++) { edges.push([ci, cj + k, 1, ci + 0.7, cj + k + 0.5]); edges.push([ci + 3, cj + k, 1, ci + 2.3, cj + k + 0.5]); }
let okFrames = 0;
for (const [i, j, a, sx, sz] of edges) { await walk(sx * 1.5, sz * 1.5); const r = await build('frame', i, j, a, y, 5 * 0.85); if (r.ok) okFrames++; else console.log('     frame', i, j, a, r.why); }
check('a 3 x 4 room of wall frames (one edge open)', okFrames === edges.length, [okFrames, edges.length]);
// the roof: eaves first (hips at the corners), then the second row of two hip ends meeting in a ridge
await walk((ci + 1.5) * 1.5, (cj + 2) * 1.5);
const Y = y + 3, R = 0.75;
const cells = [['hip', ci, cj, 0, Y], ['hip', ci + 2, cj, 1, Y], ['hip', ci + 2, cj + 3, 2, Y], ['hip', ci, cj + 3, 3, Y], ['slope', ci + 1, cj, 1, Y], ['slope', ci + 1, cj + 3, 3, Y],
  ['slope', ci, cj + 1, 0, Y], ['slope', ci, cj + 2, 0, Y], ['slope', ci + 2, cj + 1, 2, Y], ['slope', ci + 2, cj + 2, 2, Y], ['hipend', ci + 1, cj + 1, 1, Y + R], ['hipend', ci + 1, cj + 2, 3, Y + R]];
const got = [];
for (const [k, i, j, a, yy] of cells) { const r = await build(k, i, j, a, yy, 7 * 0.85); got.push(r.ok ? k : `${k} ${i - ci},${j - cj}: ${r.why}`); }
check('the hip roof: 4 hip corners, 6 slopes, 2 hip ends', got.every((q) => !q.includes(':')), got);
await wait(500);
// the browser's walkable surface follows the hip roof over the plan (0.5 m rise per metre from the nearest eave)
const x0 = ci * 1.5, x1 = (ci + 3) * 1.5, z0 = cj * 1.5, z1 = (cj + 4) * 1.5;
const off = await p.evaluate((x0, x1, z0, z1, Y) => {
  const W = window.__game.world; let worst = 0, at = null;
  for (let x = x0 + 0.05; x < x1; x += 0.17) for (let z = z0 + 0.05; z < z1; z += 0.17) {
    const want = Y + 0.5 * Math.min(x - x0, x1 - x, z - z0, z1 - z), h = W.floorAt(x, z, want + 0.1), d = Math.abs((h ?? -99) - want);
    if (d > worst) { worst = d; at = [x, z, h, want]; }
  }
  return { worst, at };
}, x0, x1, z0, z1, Y);
check('the roof surface in the browser is the hip roof over the plan', off.worst < 0.03, off);
const covered = await p.evaluate((x, z, y) => window.__game.world.surf.top(x, z, y + 5, 0) > y + 2.5, (ci + 1.5) * 1.5, (cj + 2) * 1.5, y);
check('under the roof there is a roof over the head', covered);
if (out) {
  await p.evaluate(() => { const t = window.__game.time; Object.defineProperty(t, 'hour', { get: () => 10.5, set: () => {} }); });   // daylight for the pictures (the server's clock would set it back)
  await p.evaluate((x, z) => { const P = window.__game.player; P.yaw = Math.atan2(-(x - P.pos.x), -(z - P.pos.z)); P.pitch = 0.75; }, (ci + 0.5) * 1.5, (cj + 0.5) * 1.5);
  await shot('hip_inside');
  await walk((ci + 1.5) * 1.5, (cj - 1.2) * 1.5); await walk((ci - 3.5) * 1.5, (cj - 3.5) * 1.5);
  await p.evaluate((x, z) => { const P = window.__game.player; P.yaw = Math.atan2(-(x - P.pos.x), -(z - P.pos.z)); P.pitch = 0.12; }, (ci + 1.5) * 1.5, (cj + 2) * 1.5);
  await shot('hip_outside_sw');
  await walk((ci + 5.5) * 1.5, (cj - 3.5) * 1.5); await walk((ci + 6.5) * 1.5, (cj + 7.5) * 1.5);
  await p.evaluate((x, z) => { const P = window.__game.player; P.yaw = Math.atan2(-(x - P.pos.x), -(z - P.pos.z)); P.pitch = 0.12; }, (ci + 1.5) * 1.5, (cj + 2) * 1.5);
  await shot('hip_outside_ne');
}
check('no script errors', errs.length === 0, errs.slice(0, 3));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
