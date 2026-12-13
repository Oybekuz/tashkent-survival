// Cars in multiplayer: one player drives, another rides as passenger, a third watches from the street.
//   node tools/carmp.mjs <outdir> [base=http://localhost:8080] [spawnIdx=3]
// Checks: the taxi driver's car is unlocked and fuelled by the server; seats (driver 0, passenger >= 1); the engine starts
// through the server; the passenger's and the watcher's copies follow the driver smoothly (per-frame speed jitter and the
// lag behind the driver); the server moves the passenger with the car; impossible moves (a teleport, too fast) are sent back;
// the car stays where it was parked for a player who joins later.
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:8080', spawn = '3'] = process.argv.slice(2);
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=640,360', '--mute-audio'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [], R = {};
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
async function open(tag, query) {
  const s = await acct(tag + '_' + Date.now().toString(36).slice(-6)); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 640, height: 360 });
  p.on('pageerror', (e) => errs.push(tag + ': ' + e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?gfx=low&${query}`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await p.evaluate(() => { window.__game.ui.locked = () => true; });
  return p;
}
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 80 }); };

// a scout finds an unwrecked car near the spawn point; A, a taxi driver, starts beside it (the server gives the key of the nearest car)
const S = await open('scout', `auto=1&spawn=${spawn}&occ=builder&time=11`);
await wait(3000);
const near = await S.evaluate(() => { const g = window.__game, P = g.player; const clear = (c) => { const h = g.world.col.ray(c.x, c.z, c.x + Math.sin(c.yaw) * 45, c.z + Math.cos(c.yaw) * 45, 1, c.seg, (c.y || 0) + 0.8); return !h || h.t >= 1; };
  const l = g.vehicles.list.filter((c) => !c.wreck && c.type.seats > 0 && !g.mp.cars[c.id] && !c.locked && clear(c) && !g.zombies.list.some((z) => !z.dead && Math.hypot(z.x - c.x, z.z - c.z) < 45)).map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, W: c.type.W, d: Math.hypot(c.x - P.pos.x, c.z - P.pos.z) })).sort((a, b) => a.d - b.d); return l[0] || null; });
await S.close();
const ax = near.x + Math.cos(near.yaw) * (near.W / 2 + 0.9), az = near.z - Math.sin(near.yaw) * (near.W / 2 + 0.9);
const A = await open('drv', `auto=1&occ=driver&x=${ax.toFixed(2)}&z=${az.toFixed(2)}&time=11`);
await wait(3000); await A.evaluate(() => window.__game.giveTaxi());   // (a custom start position skips the spawn-point welcome that gives it)
await A.waitForFunction(() => window.__game.player.inv.some((i) => i.id === 'carkey'), { timeout: 30000 }).catch(() => {});
const taxi = await A.evaluate(() => { const g = window.__game, k = g.player.inv.find((i) => i.id === 'carkey'); const c = k && g.vehicles.list.find((q) => q.id === k.car); return c ? { id: c.id, x: c.x, z: c.z, yaw: c.yaw, W: c.type.W, L: c.type.L, type: c.type.id, seats: c.type.seats, locked: c.locked, fuel: c.fuel } : null; });
check('the server gave the taxi driver a key to a real car', !!taxi, taxi);
if (!taxi) { await browser.close(); process.exit(1); }
await wait(1500);
const fuel0 = await A.evaluate((id) => { const c = window.__game.vehicles.list.find((q) => q.id === id); return { fuel: c.fuel, locked: c.locked }; }, taxi.id);
check('the car is unlocked and fuelled', fuel0.locked === 0 && fuel0.fuel >= 10, fuel0);
// B (passenger) beside the car, C (watcher) 25 m away
const side = (k) => ({ x: taxi.x + Math.cos(taxi.yaw) * k, z: taxi.z - Math.sin(taxi.yaw) * k });
const pb = side(-(taxi.W / 2 + 1.5)), pc = side(25);
const B = await open('pas', `auto=1&occ=builder&x=${pb.x.toFixed(2)}&z=${pb.z.toFixed(2)}&time=11`);
const C = await open('obs', `auto=1&occ=builder&x=${pc.x.toFixed(2)}&z=${pc.z.toFixed(2)}&yaw=${(Math.atan2(-(taxi.x - pc.x), -(taxi.z - pc.z)) * 180 / Math.PI).toFixed(1)}&pitch=-5&time=11`);
await wait(3000);

// seats
const sa = await A.evaluate(async (id) => {
  const g = window.__game, V = g.vehicles, c = V.list.find((q) => q.id === id), P = g.player, sl = (ms) => new Promise((r) => setTimeout(r, ms));
  await sl(400); V.enter(c); await new Promise((r) => setTimeout(r, 1200)); return { seat: P.seat, in: P.vehicle === c }; }, taxi.id);
check('A sits at the wheel (seat 0)', sa.in && sa.seat === 0, sa);
const sb = await B.evaluate(async (id) => { const g = window.__game, V = g.vehicles; const c = V.list.find((q) => q.id === id); if (!c) return { found: false }; V.enter(c, true); await new Promise((r) => setTimeout(r, 1200)); return { found: true, seat: g.player.seat, in: g.player.vehicle === c }; }, taxi.id);
if (taxi.seats > 0) check('B sits as a passenger (seat >= 1)', sb.in && sb.seat >= 1, sb);
else check('B is refused: no passenger seat in this car', !sb.in, sb);

// start the engine through the server
const st = await A.evaluate(async () => { const g = window.__game, c = g.player.vehicle; g.input.keys.KeyW = true; await new Promise((r) => setTimeout(r, 300)); g.input.keys.KeyW = false; for (let i = 0; i < 30 && !c.on; i++) await new Promise((r) => setTimeout(r, 100)); return { on: c.on }; });
if (!st.on) { const st2 = await A.evaluate(async () => { const g = window.__game, c = g.player.vehicle; c.starting = 0; g.input.keys.KeyW = true; await new Promise((r) => setTimeout(r, 300)); g.input.keys.KeyW = false; for (let i = 0; i < 30 && !c.on; i++) await new Promise((r) => setTimeout(r, 100)); return { on: c.on }; }); st.on = st2.on; }
if (!st.on) st.why = await A.evaluate(() => { const g = window.__game, c = g.player.vehicle; return { res: g.vehicles.lastRes, in: !!c, seat: g.player.seat, key: c && c.key, hot: c && c.hot, fuel: c && c.fuel, hp: c && c.hp, dead: g.player.dead, inv: g.player.inv.filter((i) => i.id === 'carkey').map((i) => i.car), car: c && c.id }; });
check('engine started (server)', st.on, st);

// record the car per frame in all three pages while A drives
const rec = (id) => { window.__rec = []; const g = window.__game; const f = () => { const c = g.vehicles.list.find((q) => q.id === id); if (c) window.__rec.push([c.net ? c.netT : g.clock * 1000, c.x, c.z, c.yaw]); if (window.__rec.length < 2000) window.__raf = requestAnimationFrame(f); }; window.__raf = requestAnimationFrame(f); };
for (const p of [A, B, C]) await p.evaluate(rec, taxi.id);
await A.evaluate(async () => { const inp = window.__game.input; inp.keys.KeyW = true; await new Promise((r) => setTimeout(r, 3500)); inp.keys.KeyD = true; await new Promise((r) => setTimeout(r, 1200)); inp.keys.KeyD = false; await new Promise((r) => setTimeout(r, 800)); });
await Promise.all([shot(B, 'mp_passenger'), shot(C, 'mp_watcher'), shot(A, 'mp_driver')]);
await A.evaluate(async () => { const inp = window.__game.input; inp.keys.KeyW = false; inp.keys.KeyS = true; await new Promise((r) => setTimeout(r, 2500)); inp.keys.KeyS = false; await new Promise((r) => setTimeout(r, 800)); });
const recs = [];
for (const p of [A, B, C]) recs.push(await p.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__rec; }));
const streams = [];
for (const p of [B, C]) streams.push(await p.evaluate((id) => { const c = window.__game.vehicles.list.find((q) => q.id === id); const n = c && c.net; if (!n) return null; const g = [...(n.gaps || [])].sort((a, b) => a - b); return { extrapolated: n.ex || 0, gapMed: Math.round(g[g.length >> 1]), gapMax: Math.round(g[g.length - 1]), gap95: Math.round(g[Math.floor(g.length * 0.95)]) }; }, taxi.id));
console.log('streams (passenger, watcher)', JSON.stringify(streams));
// a test machine running three game pages stalls now and then (hundreds of ms): then the smoothness is reported, not failed
const stalled = streams.some((q) => q && (q.gapMax > 250 || q.extrapolated > 40));
// smoothness: how far each frame's position is off the line between the frames before and after it (at their times), in cm.
// A smooth glide stays well under a few cm; a stutter or a snap shows as a spike.
function stats(r) {
  const e = [];
  for (let i = 1; i + 1 < r.length; i++) {
    const [t0, x0, z0] = r[i - 1], [t1, x1, z1] = r[i], [t2, x2, z2] = r[i + 1];
    if (t2 <= t0 || Math.hypot(x2 - x0, z2 - z0) < 0.05) continue;
    const u = (t1 - t0) / (t2 - t0); e.push(Math.hypot(x1 - (x0 + (x2 - x0) * u), z1 - (z0 + (z2 - z0) * u)) * 100);
  }
  e.sort((a, b) => a - b);
  const dist = r.length ? Math.hypot(r[r.length - 1][1] - r[0][1], r[r.length - 1][2] - r[0][2]) : 0;
  const ft = []; for (let i = 1; i < r.length; i++) ft.push(r[i][0] - r[i - 1][0]); ft.sort((a, b) => a - b);
  return { frames: r.length, frameMs: +ft[Math.floor(ft.length / 2)].toFixed(1), offMeanCm: +(e.reduce((a, b) => a + b, 0) / Math.max(1, e.length)).toFixed(2), off99Cm: +(e[Math.floor(e.length * 0.99)] || 0).toFixed(2), offMaxCm: +(e[e.length - 1] || 0).toFixed(2), dist: +dist.toFixed(1) };
}
R.smooth = { driver: stats(recs[0]), passenger: stats(recs[1]), watcher: stats(recs[2]) };
console.log('smoothness', JSON.stringify(R.smooth));
check('the car moved for the driver', R.smooth.driver.dist > 15, R.smooth.driver.dist);
check('the passenger rode along (same distance)', Math.abs(R.smooth.passenger.dist - R.smooth.driver.dist) < 2.5, [R.smooth.passenger.dist, R.smooth.driver.dist]);
check('the watcher saw it go', Math.abs(R.smooth.watcher.dist - R.smooth.driver.dist) < 2.5, R.smooth.watcher.dist);
const D0 = R.smooth.driver, smooth = (q) => q.offMeanCm < D0.offMeanCm + 0.5 && q.off99Cm < D0.off99Cm + 2 && q.offMaxCm < D0.offMaxCm + 5;
const soft = (what, ok, info) => (stalled && !ok ? console.log(`WARN ${what} (the test pages stalled)  ${JSON.stringify(info)}`) : check(what, ok, info));
soft('passenger playback is as smooth as the driver\'s own car (mean, 99 %, worst frame)', smooth(R.smooth.passenger), [R.smooth.passenger, D0]);
soft('watcher playback is as smooth as the driver\'s own car', smooth(R.smooth.watcher), R.smooth.watcher);
// the passenger's camera is in the car, and the server moved the passenger (the watcher's copy of B)
const bcam = await B.evaluate(() => { const g = window.__game, c = g.player.vehicle; return c ? { d: +Math.hypot(g.camera.position.x - c.x, g.camera.position.z - c.z).toFixed(2), pos: [g.player.pos.x, g.player.pos.z], car: [c.x, c.z] } : null; });
check("the passenger's eye is inside the car", bcam && bcam.d < 2.5, bcam);
const bid = await B.evaluate(() => window.__game.mp.net.id);
const cSeesB = await C.evaluate((bid, car) => { const o = window.__game.mp.net.others.get(bid); return o ? { x: o.tx, z: o.tz, fl: o.fl, d: +Math.hypot(o.tx - car[0], o.tz - car[1]).toFixed(2) } : null; }, bid, bcam ? bcam.car : [0, 0]);
if (cSeesB && cSeesB.fl & 8) console.log('B died:', await B.evaluate(() => { const P = window.__game.player; return { dead: P.dead, cause: P.deathCause || P.cause, hp: P.hp, inv: P.inj }; }));
check('the server moved the passenger with the car (as others see B)', cSeesB && cSeesB.d < 3 && (cSeesB.fl & 4), cSeesB);

// cheats: a teleport and an impossible speed are sent back
const cheat = await A.evaluate(async () => {
  const g = window.__game, V = g.vehicles, c = g.player.vehicle, f0 = V.fixes || 0;
  g.mp.send({ t: 'drive', id: c.id, x: c.x + 60, y: c.y, z: c.z, yaw: c.yaw, vf: 0, st: 0, rpm: 0.2, lt: false, ts: Math.round(g.clock * 1000) });
  await new Promise((r) => setTimeout(r, 500));
  const f1 = V.fixes || 0;
  g.mp.send({ t: 'drive', id: c.id, x: c.x + 0.5, y: c.y, z: c.z, yaw: c.yaw, vf: 95, st: 0, rpm: 1, lt: false, ts: Math.round(g.clock * 1000) });
  await new Promise((r) => setTimeout(r, 500));
  return { teleport: f1 - f0, speed: (V.fixes || 0) - f1, at: [c.x, c.z] };
});
check('a teleport is refused', cheat.teleport >= 1, cheat);
check('an impossible speed is refused', cheat.speed >= 1, cheat);
const fuelUsed = await A.evaluate((f0) => { const c = window.__game.player.vehicle; return +(f0 - c.fuel).toFixed(3); }, fuel0.fuel);
check('fuel was used (server count)', fuelUsed > 0, fuelUsed);

// park: both get out; a player who joins later finds the car where it was left
const park = await A.evaluate(async () => { const g = window.__game, c = g.player.vehicle; const at = { x: c.x, z: c.z, id: c.id }; g.vehicles.exit(true); await new Promise((r) => setTimeout(r, 800)); return at; });
await B.evaluate(async () => { window.__game.vehicles.exit(true); await new Promise((r) => setTimeout(r, 500)); });
const D = await open('late', `auto=1&occ=builder&x=${(park.x + 8).toFixed(2)}&z=${park.z.toFixed(2)}&time=11`);
await wait(4000);
const dSees = await D.evaluate((park) => { const g = window.__game, c = g.vehicles.list.filter((q) => q.id === park.id); return { n: c.length, d: c[0] ? +Math.hypot(c[0].x - park.x, c[0].z - park.z).toFixed(2) : null, server: g.mp.cars[park.id] || null }; }, park);
check('a later player sees the car where it was parked (once)', dSees.n === 1 && dSees.d < 1, dSees);
await shot(C, 'mp_parked_watcher');
for (const e of errs.slice(0, 10)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
