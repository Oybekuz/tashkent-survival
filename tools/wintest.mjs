// Windows in the game (public/src/main.js window actions, server/gamenet.go "win", sim.go windowPass):
//   tools/testserver.sh --build --fresh; node tools/wintest.mjs [base=http://localhost:8090] [shotdir=data/test/out/win]
// From outside a house: tap E opens an easy window, holding E climbs in (the server keeps the player inside); a window of the
// same house that is shut fast does not open; smash it, tap E clears the glass, hold E climbs in.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || 'data/test/out/win';
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'wn' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] });
const errs = [], newPage = async () => { const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => errs.push(e.message)); return p; };
let page = await newPage(), loads = 0;
await page.goto(base + '/index.html'); await page.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
const enter = async (x, z) => {
  // a fresh tab for each visit: loading the game a third time in the same tab can stall in Chrome (a module request never sent)
  if (loads++) { const old = page; page = await newPage(); await old.close(); }
  await page.goto(`${base}/index.html?auto=1&x=${x}&z=${z}&occ=builder&time=11`);
  await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready && window.__game.testReady()', { timeout: 180000, polling: 500 });
  await page.evaluate(() => { window.__game.ui.locked = () => true; }); await wait(3000);
};
// 1. a mahalla: a house with an easy ground-floor window and a shut one, both with free ground on both sides
await enter(-2500, 1500);
const pick = await page.evaluate(() => {
  const g = window.__game, W = g.world, P = g.player, all = [];
  for (const t of W.nearTiles) for (const [i, w] of t.nd.wins.entries()) {
    if (w.state !== 0 || w.bars || w.grille) continue;
    const ox = w.x + w.nx * 0.9, oz = w.z + w.nz * 0.9, ix = w.x - w.nx * 0.9, iz = w.z - w.nz * 0.9, gy = W.lastGround ?? 0;
    if (!W.col.free(ox, oz, 0.3) || !W.col.free(ix, iz, 0.3)) continue;
    const fl = W.floorAt ? W.floorAt(ix, iz, w.y0) : null; if (fl == null || w.y0 - fl > 1.6 || w.y0 - fl < 0.3) continue;      // a ground-floor sill
    const og = W.floorAt(ox, oz, w.y0 + 2); if (og == null || w.y0 - og > 1.6 || w.y0 - og < 0.3) continue;                               // reachable from the street, not a basement light well
    all.push({ key: t.key, i, id: w.id, lock: w.lock, b: w.id.split(':')[0], ox, oz, ix, iz, d: Math.hypot(w.x - P.pos.x, w.z - P.pos.z), gy });
  }
  all.sort((a, b) => a.d - b.d);
  const easy = all.find((a) => a.lock === 0 && all.some((s) => s.b === a.b && s.lock === 2));
  return easy ? { easy, shuts: all.filter((s) => s.b === easy.b && s.lock === 2).slice(0, 6), locks: [0, 1, 2].map((k) => all.filter((a) => a.lock === k).length) } : { none: true, n: all.length, locks: [0, 1, 2].map((k) => all.filter((a) => a.lock === k).length) };
});
check('windows have easy, stiff and shut ones', !pick.none && pick.locks.every((n) => n > 0), pick.locks);
if (pick.none) { await browser.close(); process.exit(1); }
// a ground-floor window behind an iron grille: holding E does not climb (nor start opening it to climb)
const gr = await page.evaluate(() => { const g = window.__game; for (const t of g.world.nearTiles) for (const [i, w] of t.nd.wins.entries()) if (w.grille && !w.bars) {
  const n0 = document.querySelectorAll('#log div').length; g.windowHold(t, i); const msg = [...document.querySelectorAll('#log div')].slice(n0).map((d) => d.textContent).join(' ');
  return { msg, action: !!g.player.action, climb: !!g.player.climb, n: g.world.nearTiles.reduce((a, t) => a + t.nd.wins.filter((x) => x.grille).length, 0) }; } return null; });
check('a window with a grille cannot be climbed through', gr && /iron bars/.test(gr.msg) && !gr.action && !gr.climb, gr);
// stand outside the easy one, facing it
await enter(pick.easy.ox.toFixed(2), pick.easy.oz.toFixed(2));
const aim = async (id) => page.evaluate(async (id) => {
  const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let w = null; for (const t of g.world.nearTiles) for (const x of t.nd.wins) if (x.id === id) w = x;
  const eye = g.camera.position, dx = w.x - eye.x, dz = w.z - eye.z, dy = (w.y0 + w.y1) / 2 - eye.y;
  P.yaw = Math.atan2(-dx, -dz); P.pitch = Math.atan2(dy, Math.hypot(dx, dz)); await sleep(400);
  return { target: P.target && P.target.type === 'window' && P.target.o.id === id, prompt: g.promptHtml, state: w.state };
}, id);
const press = async (holdMs) => page.evaluate(async (holdMs) => {
  const g = window.__game, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  g.input.keys.KeyE = true; g.input.pressed.add('KeyE'); await sleep(holdMs); g.input.keys.KeyE = false;
}, holdMs);
const state = async (id) => page.evaluate((id) => { const g = window.__game, P = g.player; let w = null; for (const t of g.world.nearTiles) for (const x of t.nd.wins) if (x.id === id) w = x;
  return { state: w.state, outside: g.outside(w), fixes: g.mp.fixes || 0, inj: P.inj.length, log: [...document.querySelectorAll('#log div')].slice(-2).map((d) => d.textContent) }; }, id);
let a = await aim(pick.easy.id);
check('looking at a closed window: "Open window", hold E to climb through', a.target && /Open window/.test(a.prompt) && /hold/.test(a.prompt), a);
await press(60); await wait(1800);
let s = await state(pick.easy.id);
check('tap E opens an easy window', s.state === 1, s);
const f0 = s.fixes; await aim(pick.easy.id); await press(500); await wait(2500);
s = await state(pick.easy.id);
check('hold E climbs in and the server keeps the player inside', !s.outside && s.fixes === f0, s);
await page.screenshot({ path: `${out}/climbed_in.jpg`, type: 'jpeg', quality: 84 });
// 2. outside the shut window of the same house: it does not open; smash it, tap E clears the glass, hold E climbs in
let sh = null;                                                    // the nearest one not hidden behind a downpipe or a porch post
for (const c of pick.shuts) { sh = c; await enter(sh.ox.toFixed(2), sh.oz.toFixed(2)); a = await aim(sh.id); if (a.target) break; }
if (a.target) {
  await press(60); await wait(2500);
  s = await state(sh.id);
  check('a window shut fast does not open (and says so)', s.state === 0 && s.log.some((l) => /shut fast/.test(l)), s);
  await page.evaluate((id) => { const g = window.__game; const tg = g.player.target; if (tg && tg.o.id === id) g.actionsFor(tg).find((x) => /Smash/.test(x[0]))[1](); }, sh.id);
  await wait(1500); s = await state(sh.id);
  check('smashed', s.state === 2, s);
  a = await aim(sh.id);
  check('a broken window offers "Clear the glass"', /Clear the glass/.test(a.prompt), a.prompt);
  await press(60); await wait(3500); s = await state(sh.id);
  check('tap E clears the glass', s.state === 3, s);
  await page.screenshot({ path: `${out}/glass_cleared.jpg`, type: 'jpeg', quality: 84 });
  const f1 = s.fixes, inj = s.inj; await aim(sh.id); await press(500); await wait(2500); s = await state(sh.id);
  check('hold E climbs in through the cleared window, unhurt, and the server agrees', !s.outside && s.fixes === f1 && s.inj === inj, s);
} else check('looking at the shut window', false, a);
for (const e of errs.slice(0, 5)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
