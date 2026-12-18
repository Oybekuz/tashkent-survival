// Roller shutters are doors (doors.js 'roll', door kind 10; grid.js leafLook.roll, tilebuild.js leafPose) through the real client:
//   GAME_TEST_GIVE=1 on the server, then  node tools/shuttertest.mjs [base=http://localhost:8090] [outdir]
// The nearest roller shutter on the ground round the City Centre spawn (shop units of bazaars and panel blocks, loading bays).
// From inside: opened (the leaf rolls up: its foot rises, its height shrinks under the box), closed, locked. From outside with a
// crowbar: it does not open, it is pried open (timed), closed again and barricaded with a plank; a planked shutter does not open.
// Screenshots (outdir): the shutter shut and rolled up, from outside.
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
async function enter(x, z) {
  const s = await acct('sh' + Date.now().toString(36).slice(-6));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?auto=1&x=${x}&z=${z}&occ=builder&time=10`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await wait(3000);
  await p.evaluate(() => { const g = window.__game; g.ui.locked = () => true; window.__res = []; const B = g.build, or = B.onResult.bind(B); B.onResult = (m) => { window.__res.push(m); or(m); }; });
}
await enter(339.75, 757.43);
console.log('     in the game');
// every roller shutter in the tiles round the spawn on the ground (a floor on both sides), the nearest first
const list = await p.evaluate(() => {
  const g = window.__game, P = g.player, W = g.world, L = [];
  for (const gt of W.nearTiles) gt.nd.doors.forEach((d, i) => {
    if (d.kind !== 10 || d.broken || d.bars) return;
    const fl = (s) => W.floorAt(d.cx + d.nx * s, d.cz + d.nz * s, d.y + 0.5), a = fl(1.1), b = fl(-1.1);
    if (a == null || b == null || Math.abs(a - d.y) > 0.25 || Math.abs(b - d.y) > 0.25) return;
    L.push({ tile: gt.key, i, cx: d.cx, cz: d.cz, y: d.y, nx: d.nx, nz: d.nz, w: d.w, locked: d.locked, look: d.leaf.name, dist: Math.hypot(d.cx - P.pos.x, d.cz - P.pos.z) });
  });
  return L.sort((a, b) => a.dist - b.dist);
});
check('roller shutters round the spawn', list.length > 0, list.length);
if (!list.length) { await browser.close(); process.exit(1); }
const S = list[0]; console.log('     shutter', S.look, 'locked', S.locked, Math.round(S.dist), 'm from the spawn');
const st = () => p.evaluate((S) => {
  const g = window.__game, gt = g.world.gtiles.get(S.tile), d = gt.nd.doors[S.i], a = g.world.city.tiles.get(S.tile)?.inst?.[d.leaf.name], o = d.leaf.idx * 8;
  return { open: !!d.open, locked: !!d.locked, bars: d.bars || 0, y: a ? a[o + 1] : null, s: a ? a[o + 4] : null, y0: d.leaf.p[1], h: d.leaf.h };
}, S);
const face = (k) => p.evaluate((S, k) => { const P = window.__game.player; P.yaw = Math.atan2(-(S.cx - P.pos.x), -(S.cz - P.pos.z)); P.pitch = k; }, S, k);
const back = (m) => p.evaluate(async (S, m) => { const P = window.__game.player, x = P.pos.x + S.nx * m, z = P.pos.z + S.nz * m; for (let k = 0; k < 200; k++) { const dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz); if (d < 0.05) break; const q = Math.min(1, 0.3 / d); P.pos.x += dx * q; P.pos.z += dz * q; await new Promise((r) => setTimeout(r, 90)); } }, S, m);   // walk straight out (+) or in (-)
const shot = async (name) => { if (!out) return; await wait(1200); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 86 }); };
const setOpen = (on) => p.evaluate((S, on) => { const g = window.__game, gt = g.world.gtiles.get(S.tile); if (on) gt.nd.doors[S.i].locked = 0; g.world.setDoorOpen(gt, S.i, on); }, S, on);
const lock = (on = true) => p.evaluate(async (S, on) => { window.__res.length = 0; window.__game.mp.send({ t: 'build', op: 'lock', tile: S.tile, i: S.i, on }); for (let k = 0; k < 40 && !window.__res.length; k++) await new Promise((r) => setTimeout(r, 100)); return window.__res[0] || { ok: false, why: 'no answer' }; }, S, on);

// inside (the leaf's normal points out of the building: server/gamenet.go)
await enter(S.cx - S.nx * 1.0, S.cz - S.nz * 1.0);
let s0 = await st();
check('a closed shutter hangs from under its box', !s0.open && Math.abs(s0.s - 1) < 1e-6 && Math.abs(s0.y - s0.y0) < 1e-6, s0);
await setOpen(true); await wait(2500);
let s1 = await st();
check('opened from inside: rolled up under its box', s1.open && s1.s < 0.1 && Math.abs(s1.y + s1.s * s1.h - (s0.y0 + s0.h)) < 0.01, s1);
await setOpen(false); await wait(2500);
s1 = await st();
check('closed again: down to the floor', !s1.open && Math.abs(s1.s - 1) < 1e-6 && Math.abs(s1.y - s1.y0) < 1e-6, s1);
let r = s1.locked ? { ok: true } : await lock(); await wait(500);
check('locked from inside', r.ok && (await st()).locked, r);

// outside with a crowbar
await enter(S.cx + S.nx * 1.3, S.cz + S.nz * 1.3);
await p.evaluate(() => { const g = window.__game; for (const [id, q] of [['crowbar', 1], ['plank', 4], ['nails', 10], ['hammer', 1]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
await p.waitForFunction(() => window.__game.player.count('crowbar') > 0 && window.__game.player.count('plank') >= 4, { timeout: 15000 });
await p.evaluate(() => { const t = window.__game.time; Object.defineProperty(t, 'hour', { get: () => 10.5, set: () => {} }); });   // daylight for the pictures
if (out) { await back(3); await face(-0.15); await shot('shutter_closed'); await back(-3); }
r = await lock(false);
check('it cannot be unlocked from outside', !r.ok, r.why);
await p.evaluate((S) => { const g = window.__game; g.mp.send({ t: 'door', tile: S.tile, i: S.i, open: true, unlock: false }); }, S); await wait(1500);
check('it does not open from outside', !(await st()).open);
await p.evaluate(async (S) => { window.__res.length = 0; window.__game.build.pry({ tile: S.tile, i: S.i }); }, S);
await p.waitForFunction(() => window.__res.some((m) => m.op === 'pry'), { timeout: 15000 }).catch(() => {});
r = await p.evaluate(() => window.__res.find((m) => m.op === 'pry') || { ok: false, why: 'no answer' }); await wait(1500);
s1 = await st();
check('pried open with the crowbar: unlocked and rolled up', r.ok && s1.open && !s1.locked && s1.s < 0.1, { r, s1 });
if (out) { await back(3); await face(-0.15); await shot('shutter_open'); await back(-3); }
await setOpen(false); await wait(2000);
await p.evaluate((S) => { const g = window.__game; g.bar(g.world.gtiles.get(S.tile), 'door', S.i); }, S);
await p.waitForFunction((S) => window.__game.world.gtiles.get(S.tile).nd.doors[S.i].bars > 0, { timeout: 15000 }, S).catch(() => {});
await wait(1500);
check('barricaded with a plank', (await st()).bars > 0);
await p.evaluate((S) => { const g = window.__game; g.mp.send({ t: 'door', tile: S.tile, i: S.i, open: true, unlock: true }); }, S); await wait(1500);
check('a planked shutter does not open', !(await st()).open);
check('no script errors', errs.length === 0, errs.slice(0, 3));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
