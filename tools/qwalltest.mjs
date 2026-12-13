// Quarantine wall collision: walks into the wall (kit parts placed by quarantineLine in gamedata.js) from inside, sprinting for 6 s,
// at two spots on the boundary, and checks the player stops just inside it. Screenshots of each spot go to <outdir>.
//   node tools/qwalltest.mjs <base> <outdir>   (a running game server, e.g. tools/testserver.sh)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || 'data/test/out/qwall';
fs.mkdirSync(out, { recursive: true });
const b = JSON.parse(fs.readFileSync('public/world/meta.json')).boundary, n = b.length / 2;
const spots = [[0, 0.2247], [5, 0.5]].map(([e, t]) => {                       // [edge index, fraction] -> point 3 m inside, facing out
  const A = [b[e * 2], b[e * 2 + 1]], B = [b[((e + 1) % n) * 2], b[((e + 1) % n) * 2 + 1]], len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const ux = (B[0] - A[0]) / len, uz = (B[1] - A[1]) / len, P = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
  return { P, ux, uz };
});
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'qk' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] });
const errs = [], newPage = async () => { const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => errs.push(e.message)); return p; };
let page = await newPage();
await page.goto(base + '/index.html'); await page.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
let fail = 0;
for (const [i, s] of spots.entries()) {
  // a fresh tab for each spot: loading the game a third time in the same tab can stall in Chrome (a module request never sent)
  if (i > 0) { const old = page; page = await newPage(); await old.close(); }
  // which side is inside: decided in the page (insideBoundary)
  await page.goto(`${base}/index.html?auto=1&x=${s.P[0].toFixed(1)}&z=${s.P[1].toFixed(1)}&occ=builder`);
  await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready && window.__game.testReady()', { timeout: 180000, polling: 500 });
  await page.evaluate(() => { window.__game.ui.locked = () => true; });
  await new Promise((r) => setTimeout(r, 3000));
  const r = await page.evaluate(async (P, ux, uz) => {
    const g = window.__game, Pl = g.player, sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    let inX = -uz, inZ = ux; if (!g.world.insideBoundary(P[0] + inX * 4, P[1] + inZ * 4)) { inX = -inX; inZ = -inZ; }
    const sx = P[0] + inX * 3, sz = P[1] + inZ * 3; Pl.pos.x = sx; Pl.pos.z = sz; await sleep(1500);
    const dist = () => (Pl.pos.x - P[0]) * inX + (Pl.pos.z - P[1]) * inZ;    // metres inside the line
    const d0 = dist(); Pl.yaw = Math.atan2(inX, inZ); Pl.pitch = 0;          // face outward
    g.input.keys.KeyW = true; g.input.keys.ShiftLeft = true; await sleep(6000); g.input.keys.KeyW = false; g.input.keys.ShiftLeft = false; await sleep(1500);
    const d1 = dist();
    return { d0: +d0.toFixed(2), d1: +d1.toFixed(2), inside: g.world.insideBoundary(P[0] + inX * d1, P[1] + inZ * d1), y: +Pl.pos.y.toFixed(1) };
  }, s.P, s.ux, s.uz);
  const ok = r.d1 > 0.1 && r.d1 < 1.5;
  if (!ok) fail++;
  console.log(ok ? 'ok  ' : 'FAIL', `spot ${i}: started ${r.d0} m inside, after 6 s walking out ${r.d1} m inside`, JSON.stringify(r));
  await page.screenshot({ path: `${out}/walk${i}.jpg`, type: 'jpeg', quality: 85 });
}
console.log('page errors', errs.length, errs.slice(0, 3));
await browser.close(); process.exit(fail ? 1 : 0);
