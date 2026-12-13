// Movement feel and feedback in the game (public/src/player.js, public/src/viewmodel.js, public/src/ui.js; server/game/sim.go speed check):
//   tools/testserver.sh --build --fresh; node tools/movetest.mjs [base=http://localhost:8090] [shotdir=design/progress/movement]
// Sprint speed against the server (no corrections), a vault over a low wall when one is near, the melee swing phases, the
// health status with its hint (screenshots), and climbing onto furniture.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || fileURLToPath(new URL('../design/progress/movement', import.meta.url));
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'mv' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const errs = [], newPage = async () => { const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => errs.push(e.message)); return p; };
let page = await newPage();
await page.goto(base + '/index.html'); await page.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
// an open street: the City Centre spawn's street (Amir Timur area), outdoors
await page.goto(`${base}/index.html?auto=1&x=360&z=700&occ=builder&time=11`);
await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
await page.evaluate(() => { const g = window.__game; g.ui.locked = () => true; }); await wait(4000);
// the server takes moves only on tiles it has generated (Sim.Ready) and corrects the rest; on a busy machine it is behind the
// browser: wait until it stops correcting the player (the client reports its place every 0.1 s, also standing still)
const settle = () => page.evaluate(async () => { const g = window.__game, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let f = g.mp.fixes || 0, quiet = 0; for (let t = 0; t < 360 && quiet < 6; t++) { await sleep(500); const n = g.mp.fixes || 0; quiet = n === f ? quiet + 1 : 0; f = n; } });
await settle();
// 1. sprint: hold W + Shift for 2.5 s along a clear direction; measure the speed; the server must accept it
const sp = await page.evaluate(async () => {
  const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let best = null; for (let a = 0; a < 360; a += 15) { const yaw = a * Math.PI / 180, dx = -Math.sin(yaw), dz = -Math.cos(yaw); const h = g.world.col.ray(P.pos.x, P.pos.z, P.pos.x + dx * 25, P.pos.z + dz * 25, 1, null, P.pos.y); if (!h) { best = yaw; break; } }
  if (best === null) return { skipped: true };
  P.yaw = best; const f0 = g.mp.fixes || 0, x0 = P.pos.x, z0 = P.pos.z;
  g.input.keys.KeyW = true; g.input.keys.ShiftLeft = true; await sleep(500); const xa = P.pos.x, za = P.pos.z; await sleep(2000);
  const v = Math.hypot(P.pos.x - xa, P.pos.z - za) / 2.0; g.input.keys.KeyW = false; g.input.keys.ShiftLeft = false; await sleep(1500);
  return { v, fixes: (g.mp.fixes || 0) - f0, ran: Math.hypot(P.pos.x - x0, P.pos.z - z0), endur: P.endur };
});
check('sprint is a real run (>= 6.5 m/s) and the server accepts it', sp.skipped || (sp.v >= 6.5 && sp.fixes === 0), sp);
// 2. the swing: wind-up, strike, follow-through with the hammer in hand
for (const [name, k] of [['swing_1_windup', 0.22], ['swing_2_strike', 0.4], ['swing_3_follow', 0.55]]) {
  await page.evaluate((k) => { const g = window.__game; g.view.swingDur = 1e6; g.view.swingT = k; }, k); await wait(300);
  await page.evaluate((k) => { window.__game.view.swingT = k; }, k); await wait(60);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 84 });
}
await page.evaluate(() => { const v = window.__game.view; v.swingT = 1; v.swingDur = 0.5; });
// 3. health status and its hint (a cut on the arm, bleeding, hurt): shown in the HUD, top right
const hint = await page.evaluate(async () => { const g = window.__game, P = g.player; P.inj.push({ type: 'laceration', zone: 'arms', side: 1, bleed: 0.9, band: 0, dirty: 0, clean: 0, wi: 0, stitched: 0, t: 0 }); P.bleeding = 0.9; P.hp = 58; g.ui.updateMoodles(); return document.getElementById('moodles').innerText; });
await page.screenshot({ path: `${out}/health_hint.jpg`, type: 'jpeg', quality: 84 });
check('a wound shows its status and a hint with the key to press', /Bleeding/.test(hint) && /H\s*Health/.test(hint) && /bandage/.test(hint), hint.replace(/\n/g, ' | '));
// 4. over a yard wall (2.4 m, a courtyard west of the centre): run into it from one side; the client climbs, the server accepts
{
  const A = [-2442.17, 1330.03], C = [-2440.24, 1329.51];
  // a fresh tab: loading the game a third time in the same tab can stall in Chrome (a module request never sent)
  { const old = page; page = await newPage(); await old.close(); }
  await page.goto(`${base}/index.html?auto=1&x=${A[0]}&z=${A[1]}&occ=builder&time=11`);
  await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await page.evaluate(() => { window.__game.ui.locked = () => true; }); await wait(4000); await settle();
  const r = await page.evaluate(async (A, C) => {
    const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const f0 = g.mp.fixes || 0, d0 = Math.hypot(P.pos.x - C[0], P.pos.z - C[1]);
    P.yaw = Math.atan2(-(C[0] - A[0]), -(C[1] - A[1])); g.input.keys.KeyW = true; g.input.keys.ShiftLeft = true;
    let climbed = false; for (let i = 0; i < 40; i++) { await sleep(50); if (P.climb && P.climb.vault) climbed = true; }
    g.input.keys.KeyW = false; g.input.keys.ShiftLeft = false; await sleep(2500);
    const ux = C[0] - A[0], uz = C[1] - A[1], L = Math.hypot(ux, uz), along = ((P.pos.x - A[0]) * ux + (P.pos.z - A[1]) * uz) / L;   // past the wall line (half way between A and C)
    return { climbed, past: along > L / 2, along: +along.toFixed(1), fixes: (g.mp.fixes || 0) - f0 };
  }, A, C);
  await page.screenshot({ path: `${out}/over_the_wall.jpg`, type: 'jpeg', quality: 84 });
  check('climbs over a 2.3 m yard wall and the server keeps the player there', r.climbed && r.fixes === 0 && r.past, r);
}
// 5. onto furniture: Space in front of a table, bed or counter climbs onto its top (player.js tryMantle), a jump up there lands
// on it again, walking off drops to the floor; the server corrects none of it. A piece on the ground floor near here, beside free
// floor, is looked up first; the game is then opened standing in front of it (moving there in the game would be a teleport).
{
  const spot = await page.evaluate(() => {
    const g = window.__game, P = g.player, W = g.world, out = [];
    for (const gt of W.nearTiles) for (const s of gt.fsurfs || []) {
      const sg = s.seg, up = s.y - sg.y0; if (up < 0.5 || up > 1.0) continue;
      const ex = sg.x1 - sg.x0, ez = sg.z1 - sg.z0, L = Math.hypot(ex, ez) || 1, nx = -ez / L, nz = ex / L;
      for (const sgn of [1, -1]) {
        const d = 0.3 + sg.r + 0.15, x = (sg.x0 + sg.x1) / 2 + nx * d * sgn, z = (sg.z0 + sg.z1) / 2 + nz * d * sgn, fy = W.floorAt(x, z, null);
        if (fy == null || Math.abs(fy - sg.y0) > 0.05 || !W.col.free(x, z, 0.35, fy)) continue;
        out.push({ x: +x.toFixed(2), z: +z.toFixed(2), yaw: +(Math.atan2(nx * sgn, nz * sgn) * 180 / Math.PI).toFixed(1), top: s.y, up, dist: Math.hypot(x - P.pos.x, z - P.pos.z) });
      }
    }
    out.sort((a, b) => a.dist - b.dist); return out[0] || null;
  });
  if (!spot) check('onto furniture: a piece to climb near the yard wall', false, null);
  else {
    { const old = page; page = await newPage(); await old.close(); }
    await page.goto(`${base}/index.html?auto=1&x=${spot.x}&z=${spot.z}&yaw=${spot.yaw}&occ=builder&time=11`);
    await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
    await page.evaluate(() => { window.__game.ui.locked = () => true; }); await wait(4000); await settle();
    const c = await page.evaluate(async (top) => {
      const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), f0 = g.mp.fixes || 0, y0 = P.pos.y;
      g.input.pressed.add('Space'); let rise = 0, last = P.pos.y;
      for (let i = 0; i < 30; i++) { await sleep(50); rise = Math.max(rise, P.pos.y - last); last = P.pos.y; }    // the biggest rise between two looks
      const onTop = P.pos.y; P.pitch = -0.6; await sleep(400); return { f0, y0, onTop, rise };
    }, spot.top);
    await page.screenshot({ path: `${out}/on_furniture.jpg`, type: 'jpeg', quality: 84 });
    const r = await page.evaluate(async (top, c) => {
      const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), { f0, y0, onTop, rise } = c; P.pitch = 0;
      g.input.pressed.add('Space'); let peak = P.pos.y; for (let i = 0; i < 30; i++) { await sleep(50); peak = Math.max(peak, P.pos.y); }
      const afterJump = P.pos.y; g.input.keys.KeyS = true; await sleep(700); g.input.keys.KeyS = false; await sleep(1200);
      return { floor: +y0.toFixed(2), top: +top.toFixed(2), onTop: +onTop.toFixed(2), rise: +rise.toFixed(2), peak: +peak.toFixed(2), afterJump: +afterJump.toFixed(2), off: +P.pos.y.toFixed(2), fixes: (g.mp.fixes || 0) - f0 };
    }, spot.top, c);
    check('Space climbs onto furniture, a jump lands on it again, walking off drops to the floor; the server accepts all',
      Math.abs(r.onTop - r.top) < 0.03 && r.peak > r.top + 0.3 && Math.abs(r.afterJump - r.top) < 0.03 && Math.abs(r.off - r.floor) < 0.05 && r.fixes === 0, { ...r, up: +spot.up.toFixed(2) });
  }
}
for (const e of errs.slice(0, 5)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
