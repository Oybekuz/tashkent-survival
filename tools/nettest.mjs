// Chat and dropped connections, with players in browsers:
//   node tools/nettest.mjs <outdir> [base=http://localhost:8080] [spawnIdx=3]
// Checks: A opens the chat with Enter, types, sends; B sees the line (the name and the text, not HTML); too many lines at once
// are held back by the server with a note; B sees A leave and come back. A's connection goes silent (nothing in or out, as when
// the network drops) while A keeps walking: the watchdog notices, the player stands still, it reconnects by itself, the server
// takes A's position without sending A back, and B sees A where A is. Then A drives (a taxi driver with a key), the
// connection drops while the car rolls: it brakes, comes back, A has the wheel again with the engine running, no snap back.
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:8080', spawn = '3'] = process.argv.slice(2);
(await import('node:fs')).mkdirSync(out, { recursive: true });
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=800,450', '--mute-audio'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [];
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
async function open(tag, query) {
  const s = await acct(tag + '_' + Date.now().toString(36).slice(-6)); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 800, height: 450 });
  p.on('pageerror', (e) => errs.push(tag + ': ' + e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?gfx=low&${query}`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await p.evaluate(() => { window.__game.ui.locked = () => true; });
  return { p, name: s.name };
}
// cut the connection the way a dropped network does: nothing arrives, nothing leaves (the socket itself stays "open")
const cut = (P) => P.evaluate(() => { const n = window.__game.mp.net; window.__cut = true; const ws = n.ws; ws.onmessage = null; ws.onclose = null; const send = n.send.bind(n); n.send = (m) => { if (!window.__cut || n.ws !== ws) send(m); }; });

// a scout finds a car with clear road ahead; A (a taxi driver) starts beside it, B stands near
// (the world is persistent and zombies wander: try the spawn points in turn until one has a calm car near it)
let near = null;
for (const sp of [spawn, ...[0, 1, 2, 3, 4, 5].map(String).filter((q) => q !== spawn)]) {
  const S = await open('nsc', `auto=1&spawn=${sp}&occ=builder`);
  await wait(8000);                                                  // (the zombies around arrive from the server too)
  near = await findCar(S.p);
  await S.p.close();
  if (near) break;
}
if (!near) { console.log('FAIL no calm car near any spawn point'); await browser.close(); process.exit(1); }
function findCar(page) { return page.evaluate(() => { const g = window.__game, P = g.player; const clear = (c) => { const h = g.world.col.ray(c.x, c.z, c.x + Math.sin(c.yaw) * 25, c.z + Math.cos(c.yaw) * 25, 1, c.seg, (c.y || 0) + 0.8); return !h || h.t >= 1; }; const calm = (c) => !g.zombies.list.some((z) => !z.dead && Math.hypot(z.x - c.x, z.z - c.z) < 35); const l = g.vehicles.list.filter((c) => !c.wreck && clear(c) && calm(c) && Math.hypot(c.x - P.pos.x, c.z - P.pos.z) < 150).map((c) => ({ id: c.id, x: c.x, z: c.z, yaw: c.yaw, W: c.type.W, d: Math.hypot(c.x - P.pos.x, c.z - P.pos.z) })).sort((a, b) => a.d - b.d); return l[0] || null; }); }
const ax = near.x + Math.cos(near.yaw) * (near.W / 2 + 0.9), az = near.z - Math.sin(near.yaw) * (near.W / 2 + 0.9);
const A = await open('nta', `auto=1&occ=driver&x=${ax.toFixed(2)}&z=${az.toFixed(2)}`);
const B = await open('ntb', `auto=1&occ=builder&x=${(ax + Math.cos(near.yaw) * 3).toFixed(2)}&z=${(az - Math.sin(near.yaw) * 3).toFixed(2)}`);
await wait(3000);
// A's key, for the drive at the end (now, while A stands by that car: the server gives the nearest car's key)
await A.p.evaluate(() => window.__game.giveTaxi());
await A.p.waitForFunction(() => window.__game.player.inv.some((i) => i.id === 'carkey'), { timeout: 20000 }).catch(() => {});
{ const k = await A.p.evaluate(() => { const g = window.__game, i = g.player.inv.find((q) => q.id === 'carkey'); const c = i && g.vehicles.list.find((q) => q.id === i.car); return c ? { id: c.id, x: c.x, z: c.z, yaw: c.yaw, W: c.type.W } : null; }); if (k) near = k; }   // (the key is for the nearest car: drive that one)

// chat: Enter, type, Enter
await A.p.keyboard.press('Enter'); await wait(300);
const opened = await A.p.evaluate(() => window.__game.chat.open && document.activeElement === window.__game.chat.input);
await A.p.keyboard.type('salom <b>hammaga</b>'); await A.p.keyboard.press('Enter'); await wait(900);
const bLines = await B.p.evaluate(() => [...document.querySelectorAll('#chat .chat-lines div')].map((d) => ({ text: d.textContent, html: d.innerHTML })));
check('A opens the chat with Enter', opened, await A.p.evaluate(() => ({ dead: window.__game.player.dead, hp: Math.round(window.__game.player.hp) })));
check('B reads A\'s line (as text, no HTML)', bLines.some((l) => l.text === `${A.name}: salom <b>hammaga</b>` && !l.html.includes('<b>hammaga')), bLines.slice(-2));
const moved = await A.p.evaluate(() => window.__game.player.pos.x);
await A.p.evaluate(() => { for (let i = 0; i < 6; i++) window.__game.mp.net.chat('spam ' + i); });
await wait(1200);
const spam = await B.p.evaluate(() => [...document.querySelectorAll('#chat .chat-lines div')].filter((d) => d.textContent.includes('spam')).length);
const note = await A.p.evaluate(() => [...document.querySelectorAll('#chat .chat-lines div')].some((d) => /Slow down/.test(d.textContent)));
check('six lines at once: the server passes a few and tells A to slow down', spam >= 2 && spam <= 4 && note, { spam, note });

// a silent drop while walking
const f0 = await A.p.evaluate(() => window.__game.mp.fixes || 0);
await cut(A.p);
const walk = await A.p.evaluate(async () => { const g = window.__game, P = g.player; const x0 = P.pos.x, z0 = P.pos.z; for (let i = 0; i < 12; i++) { P.pos.x += 0.35; await new Promise((r) => setTimeout(r, 100)); } return { x0, z0 }; });
// (read the banner in the same poll that sees the drop: the reconnect can be done before a separate call reaches a busy page)
const during = await A.p.waitForFunction(() => window.__game.mp.lost && { lost: true, banner: document.getElementById('netstate') && document.getElementById('netstate').textContent }, { timeout: 12000 }).then((h) => h.jsonValue()).catch(() => ({ lost: false }));
check('the drop is noticed and shown', during.lost && /reconnect/i.test(during.banner || ''), during);
await A.p.evaluate(() => { window.__cut = false; });
await A.p.waitForFunction(() => !window.__game.mp.lost && window.__game.mp.net.ready, { timeout: 20000 }).catch(() => {});
await wait(1500);
const back = await A.p.evaluate((f0) => { const g = window.__game, P = g.player; return { ready: g.mp.net.ready, lost: g.mp.lost, fixes: (g.mp.fixes || 0) - f0, x: P.pos.x, z: P.pos.z, log: [...document.querySelectorAll('#log div')].slice(-2).map((d) => d.textContent) }; }, f0);
check('back by itself, not sent back to where the server last had A', back.ready && !back.lost && back.fixes === 0 && back.log.some((l) => /Reconnected/.test(l)), back);
const aid = await A.p.evaluate(() => window.__game.mp.net.id);
const bSees = await B.p.evaluate((aid) => { const o = window.__game.mp.net.others.get(aid); return o ? { x: o.tx, z: o.tz } : null; }, aid);
check('B sees A where A is', bSees && Math.hypot(bSees.x - back.x, bSees.z - back.z) < 1.5, { bSees, a: [back.x, back.z] });
const bLog = await B.p.evaluate(() => [...document.querySelectorAll('#chat .chat-lines div')].map((d) => d.textContent).slice(-4));
check('B is told A left and came back', bLog.some((l) => /left/.test(l)) && bLog.some((l) => /joined/.test(l)), bLog);

// driving through a drop
const drv = await A.p.evaluate(async (id) => {
  const g = window.__game, V = g.vehicles, c = V.list.find((q) => q.id === id), P = g.player, sl = (ms) => new Promise((r) => setTimeout(r, ms));
  const tx = c.x + Math.cos(c.yaw) * (c.type.W / 2 + 0.9), tz = c.z - Math.sin(c.yaw) * (c.type.W / 2 + 0.9);
  for (let i = 0; i < 80; i++) { const dx = tx - P.pos.x, dz = tz - P.pos.z, d = Math.hypot(dx, dz); if (d < 0.3) break; const k = Math.min(1, 0.45 / d); P.pos.x += dx * k; P.pos.z += dz * k; await sl(100); }   // walk back to the door
  await sl(600);
  V.enter(c); await sl(1200);
  g.input.keys.KeyW = true; await sl(300); g.input.keys.KeyW = false; for (let i = 0; i < 30 && !c.on; i++) await sl(100);
  g.input.keys.KeyW = true; await sl(2500);
  return { seat: P.seat, on: c.on, v: +(c.vf || 0).toFixed(1), res: V.lastRes, key: P.inv.some((i) => i.id === 'carkey' && i.car === id) };
}, near.id);
check('A drives off', drv.seat === 0 && drv.on && drv.v > 5, drv);
const fx0 = await A.p.evaluate(() => window.__game.vehicles.fixes || 0);
await cut(A.p);
// while offline the car brakes (the reconnect comes within a second or so: watch the speed until then). Waiting for the
// drop and watching happen in one call in the page: on a busy computer a second call can arrive after the reconnect.
const brake = await A.p.evaluate(async () => {
  const g = window.__game, c = g.player.vehicle, sl = () => new Promise((r) => setTimeout(r, 30));
  for (const t = performance.now(); !g.mp.lost && performance.now() - t < 12000;) await sl();
  if (!g.mp.lost) return { noticed: false, v: +Math.abs(c.vf || 0).toFixed(2) };
  const v0 = Math.abs(c.vf || 0), t0 = performance.now(), c0 = g.clock; g.input.keys = {};
  while (g.mp.lost && performance.now() - t0 < 8000) await sl();
  return { v0: +v0.toFixed(2), v1: +Math.abs(c.vf || 0).toFixed(2), secs: +((performance.now() - t0) / 1000).toFixed(2), game: +(g.clock - c0).toFixed(2) };
});
// (expected slowing by the game's own clock: slow frames are capped at 1/20 s, so a busy page simulates less than the wall clock shows)
check('offline, the car brakes', brake.v0 !== undefined && (brake.v1 < brake.v0 - Math.min(4, 5 * brake.game) || brake.v1 < 0.5), brake);
// back: stop the car, then compare
await A.p.evaluate(async () => {   // brake against the way it moves (S alone runs on into reverse when the car stops between two looks)
  const g = window.__game, K = g.input.keys;
  for (let i = 0; i < 300; i++) { const v = g.player.vehicle.vf || 0; if (Math.abs(v) < 0.3) break; K.KeyS = v > 0; K.KeyW = v < 0; await new Promise((r) => setTimeout(r, 20)); }
  K.KeyS = false; K.KeyW = false;
});
const stopped = await A.p.evaluate(() => { const c = window.__game.player.vehicle; return { v: +(c.vf || 0).toFixed(2), x: c.x, z: c.z }; });
await A.p.evaluate(() => { window.__cut = false; });
await wait(2500);
const after = await A.p.evaluate((fx0) => { const g = window.__game, c = g.player.vehicle; return c ? { seat: g.player.seat, on: c.on, fixes: (g.vehicles.fixes || 0) - fx0, why: g.vehicles.lastFix, x: c.x, z: c.z } : null; }, fx0);
check('back at the wheel, the engine running again, no snap back', after && after.seat === 0 && after.on && after.fixes === 0 && Math.hypot(after.x - stopped.x, after.z - stopped.z) < 2, { after, stopped });
const bCar = await B.p.evaluate((id) => { const c = window.__game.vehicles.list.find((q) => q.id === id); return c ? { x: c.x, z: c.z, driver: c.driver } : null; }, near.id);
check('B sees the car where A has it, driven by A', bCar && bCar.driver === aid && Math.hypot(bCar.x - after.x, bCar.z - after.z) < 2, bCar);
await A.p.screenshot({ path: `${out}/net_a.jpg`, type: 'jpeg', quality: 80 });
await B.p.screenshot({ path: `${out}/net_b.jpg`, type: 'jpeg', quality: 80 });
for (const e of errs.slice(0, 8)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
