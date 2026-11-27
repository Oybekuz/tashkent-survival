// Cars in the game: model, storage, locks, driving and both views.
//   node tools/cartest.mjs <outdir> [spawnIdx=3]
// A survivor starts next to the nearest unlocked car: a shot from outside, then in the driver's seat, the storage window
// (glovebox / seats / boot tabs), locking from inside (the server's state), a drive with a handbrake turn in both views.
import puppeteer from 'puppeteer-core';
const [out = '.', spawn = '3'] = process.argv.slice(2);
const base = 'http://localhost:8080';
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [], R = {};
async function open(query) {
  const s = await acct('car_' + Date.now().toString(36).slice(-6)); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?${query}`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await p.evaluate(() => { const g = window.__game; g.ui.locked = () => true; });       // headless: no pointer lock
  return p;
}
const shot = async (p, name) => { await wait(400); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 }); };

// 1. find a car near the spawn point
let p = await open(`auto=1&spawn=${spawn}&occ=driver`);
await wait(4000);
const car = await p.evaluate(() => {
  const g = window.__game, P = g.player;
  const l = g.vehicles.list.filter((c) => !c.wreck).map((c) => ({ id: c.id, x: c.x, z: c.z, y: c.y, yaw: c.yaw, type: c.type.id, W: c.type.W, L: c.type.L, locked: c.locked, d: Math.hypot(c.x - P.pos.x, c.z - P.pos.z) })).sort((a, b) => a.d - b.d);
  return { n: g.vehicles.list.length, types: [...new Set(g.vehicles.list.map((c) => c.type.id))], pick: l.find((c) => !c.locked) || l[0] };
});
R.cars = { n: car.n, types: car.types, pick: car.pick && { id: car.pick.id, type: car.pick.type, d: +car.pick.d.toFixed(1) } };
await p.close();
if (!car.pick) { console.log(JSON.stringify(R)); await browser.close(); process.exit(1); }
// 2. stand beside it (driver's side), facing it
const c = car.pick, lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw), sx = c.x + lx * (c.W / 2 + 2.2) + Math.sin(c.yaw) * 1.2, sz = c.z + lz * (c.W / 2 + 2.2) + Math.cos(c.yaw) * 1.2;
const yaw = Math.atan2(-(c.x - sx), -(c.z - sz)) * 180 / Math.PI;
p = await open(`auto=1&occ=driver&x=${sx.toFixed(2)}&z=${sz.toFixed(2)}&yaw=${yaw.toFixed(1)}&pitch=-12&time=11`);
await wait(3500);
await shot(p, 'car_outside');
if (process.env.GLASS) { R.glass = await p.evaluate(() => { const g = window.__game, V = g.vehicles, m = V.glassMat; const c = V.list.find((q) => q.glassMesh); m.color.set(0xff0000); m.opacity = 1; m.transparent = false; m.metalness = 0; m.needsUpdate = true; return { visible: c && c.glassMesh.visible, parent: c && !!c.glassMesh.parent, layers: c && c.glassMesh.layers.mask, ro: c && c.glassMesh.renderOrder, camLayers: g.camera.layers.mask }; }); await shot(p, 'car_glass_red'); console.log(JSON.stringify(R.glass)); await browser.close(); process.exit(0); }
R.outside = await p.evaluate((id) => { const g = window.__game, car = g.vehicles.list.find((q) => q.id === id); const tg = g.player.target; return { found: !!car, locked: car && car.locked, target: tg && tg.type, actions: car ? g.vehicles.actions(car).map((a) => a[0]) : [] }; }, c.id);
// 3. in the driver's seat
R.enter = await p.evaluate(async (id) => {
  const g = window.__game, V = g.vehicles, car = V.list.find((q) => q.id === id);
  g.giveTaxi(); await new Promise((r) => setTimeout(r, 1500));      // the key of the nearest car (this one): the server unlocks and fuels it
  V.enter(car); await new Promise((r) => setTimeout(r, 900));
  return { in: g.player.vehicle === car, view: V.view };
}, c.id);
await p.evaluate(() => { window.__game.vehicles.view = 'seat'; });
await shot(p, 'car_seat');
// 4. storage window with tabs; lock from inside
R.storage = await p.evaluate(async () => {
  const g = window.__game; g.ui.open('inv'); await new Promise((r) => setTimeout(r, 900));
  const c = g.ui.cont; return { name: c && c.name, tabs: c && c.tabs ? c.tabs.map((t) => t.label) : null, items: c ? c.items.map((i) => i.id) : null, loading: c && c.loading };
});
await shot(p, 'car_storage');
R.storageSeats = await p.evaluate(async () => { const g = window.__game; const i = g.ui.cont.tabs.findIndex((t) => t.label === 'Seats'); if (i < 0) return null; g.ui.switchTab(i); await new Promise((r) => setTimeout(r, 700)); const c = g.ui.cont; g.ui.close(true); return { name: c.name, loading: c.loading, items: c.items.length }; });
R.lock = await p.evaluate(async () => {
  const g = window.__game, car = g.player.vehicle, V = g.vehicles;
  V.setLock(car, true, true); await new Promise((r) => setTimeout(r, 700));
  const after = car.locked; const sv = V.serverState(car.id);
  V.setLock(car, true, false); await new Promise((r) => setTimeout(r, 700));
  return { lockedThenServer: [after, sv && sv[0]], unlocked: car.locked, server2: V.serverState(car.id) };
});
// 5. drive: start (as if the key was there), accelerate, then a handbrake turn; chase view
R.drive = await p.evaluate(async () => {
  const g = window.__game, car = g.player.vehicle, inp = g.input, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  inp.keys.KeyW = true; await sleep(300); inp.keys.KeyW = false;   // start through the server
  for (let i = 0; i < 40 && !car.on; i++) await sleep(100);
  if (!car.on) return { started: false, res: g.vehicles.lastRes };
  const x0 = car.x, z0 = car.z;
  inp.keys.KeyW = true; await sleep(2500);
  const v1 = car.vf, rpm = car.rpm, gear = car.gear, pitch = car.susp.px;
  window.__mid = { v1, rpm, gear };
  return { moved: +Math.hypot(car.x - x0, car.z - z0).toFixed(1), speedKmh: Math.round(v1 * 3.6), rpm: +rpm.toFixed(2), gear, bodyPitch: +pitch.toFixed(3) };
});
await shot(p, 'car_driving_seat');
R.turn = await p.evaluate(async () => {
  const g = window.__game, car = g.player.vehicle, inp = g.input, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  g.vehicles.view = 'chase';
  inp.keys.KeyD = true; inp.keys.Space = true; await sleep(700);
  const skid = car.skid, roll = car.susp.rx, yawRate = car.yawRate;
  return { skid: +skid.toFixed(2), roll: +roll.toFixed(3), yawRate: +yawRate.toFixed(2) };
});
await shot(p, 'car_chase_turn');
R.stop = await p.evaluate(async () => {
  const g = window.__game, car = g.player.vehicle, inp = g.input, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  inp.keys.KeyW = false; inp.keys.KeyD = false; inp.keys.Space = false; inp.keys.KeyS = true; await sleep(1300); inp.keys.KeyS = false;
  const v = car.vf; g.vehicles.exit(); return { speedAfterBrake: +v.toFixed(2), out: !g.player.vehicle };
});
await shot(p, 'car_after');
console.log(JSON.stringify(R, null, 1));
for (const e of errs.slice(0, 8)) console.log('ERR', e);
await browser.close();
