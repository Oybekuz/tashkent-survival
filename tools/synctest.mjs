// Shared bodies, lights and cars as obstacles, with two players in browsers:
//   node tools/synctest.mjs <outdir> [base=http://localhost:8080] [spawnIdx=3]
// Checks: B sees A's flashlight and candle (a light near A, pointing where A looks); A dies -> a body with A's things lies
// where A fell, the same for B, and B can search it and take something (the body's count changes for A's new character too);
// zombies the server moves never stand inside a car (cars are in the server's collision).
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
  return p;
}
const A = await open('lit', `auto=1&spawn=${spawn}&occ=builder`);
await wait(2500);
const a0 = await A.evaluate(() => { const P = window.__game.player; return { x: P.pos.x, z: P.pos.z, id: window.__game.mp.net.id }; });
const B = await open('see', `auto=1&occ=nurse&x=${(a0.x + 3).toFixed(2)}&z=${a0.z.toFixed(2)}&yaw=90`);
await wait(3500);

// lights: A switches a flashlight on, then a candle
await A.evaluate(() => { const P = window.__game.player; P.light = 'flash'; P.flashBat = 50; });
await wait(1200);
const fl = await B.evaluate((aid) => { const mp = window.__game.mp, o = mp.net.others.get(aid), l = mp.lp && mp.lp.flash[0]; return { flags: o && o.fl, on: l ? l.intensity : 0, d: l && o ? +Math.hypot(l.position.x - o.g.position.x, l.position.z - o.g.position.z).toFixed(2) : null }; }, a0.id);
check("B sees A's flashlight (a spot light at A)", fl.on > 0 && fl.d < 1, fl);
await A.evaluate(() => { window.__game.player.light = 'candle'; });
await wait(1200);
const cd = await B.evaluate(() => { const L = window.__game.mp.lp; return { candle: L.candle[0].intensity, flash: L.flash[0].intensity }; });
check("B sees A's candle (a point light, no flashlight)", cd.candle > 0 && cd.flash === 0, cd);
await A.evaluate(() => { window.__game.player.light = false; });
await B.screenshot({ path: `${out}/sync_candle.jpg`, type: 'jpeg', quality: 80 });

// a body: A dies (two heavy falls reported), B finds the body with A's things and takes one
const inv = await A.evaluate(() => window.__game.player.inv.map((i) => i.id));
await A.evaluate(async () => { const mp = window.__game.mp; for (let i = 0; i < 4; i++) { mp.op({ t: 'hurt', amt: 80, cause: 'a test fall' }); await new Promise((r) => setTimeout(r, 1200)); } });
await A.waitForFunction(() => window.__game.player.dead, { timeout: 15000 }).catch(() => {});
await wait(1500);
const body = await B.evaluate((aid) => { const l = [...window.__game.mp.bodies.values()].filter((b) => b.acct === aid); return l[0] || null; }, a0.id);
check("A's body lies where A fell, for B", body && Math.hypot(body.x - a0.x, body.z - a0.z) < 3 && body.n === inv.length, { body, carried: inv.length });
if (body) {
  const got = await B.evaluate(async (b) => {
    const g = window.__game, P = g.player;
    for (let k = 0; k < 40; k++) { const dx = b.x - P.pos.x, dz = b.z - P.pos.z, d = Math.hypot(dx, dz); if (d < 1.2) break; const st = Math.min(0.35, d - 1.1) / d; P.pos.x += dx * st; P.pos.z += dz * st; await new Promise((r) => setTimeout(r, 100)); }   // step up to it (reach 3 m)
    await new Promise((r) => setTimeout(r, 400));
    const c = g.mp.body(b); g.ui.cont = c; for (let i = 0; i < 30 && c.loading; i++) await new Promise((r) => setTimeout(r, 100));
    const items = c.items.map((i) => i.id); const it = c.items[0]; if (it) g.mp.take(c, it, 1e9); await new Promise((r) => setTimeout(r, 900));
    return { items, took: it && it.id, mine: it && g.player.inv.some((i) => i.uid === it.uid), n: g.mp.bodies.get(b.id).n };
  }, body);
  check('B searches the body and takes something', got.items.length === inv.length && got.mine && got.n === inv.length - 1, got);
  const aSees = await A.evaluate((id) => { const b = window.__game.mp.bodies.get(id); return b ? b.n : null; }, body.id);
  check('A (dead) sees the same body with one thing fewer', aSees === inv.length - 1, aSees);
}
await B.screenshot({ path: `${out}/sync_body.jpg`, type: 'jpeg', quality: 80 });

// zombies never inside a car (sampled in B for 15 s)
const zc = await B.evaluate(async () => {
  const g = window.__game; let inside = 0, near = 0, samples = 0, worst = 9;
  for (let k = 0; k < 75; k++) {
    for (const z of g.zombies.list) {
      if (z.dead) continue;
      for (const c of g.vehicles.list) {
        const s = c.seg, ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((z.x - s.x0) * ex + (z.z - s.z0) * ez) / l2));
        const d = Math.hypot(z.x - (s.x0 + ex * t), z.z - (s.z0 + ez * t)); if (d > 4) continue;
        samples++; if (d < 2.5) near++; const pen = d - c.type.W / 2; worst = Math.min(worst, pen); if (pen < -0.1) inside++;
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { samples, near, inside, worstGap: +worst.toFixed(2) };
});
if (zc.samples) check('no zombie inside a car', zc.inside === 0, zc); else console.log('skip  no zombies came near a car (go test ./game/ -run ZombiesBumpCars covers it)');
for (const e of errs.slice(0, 8)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
