// Fights between players, people seen in cars, and the server's zombie settings:
//   node tools/pvptest.mjs <outdir> [base=http://localhost:8080] [config=data/game.json]   (DB=<server.db> for another server)
// Checks: with pvp off, A's blow does nothing to B; with pvp on (config edited, then put back) it wounds B (the server's
// numbers) and B is told; A sits in a car and B sees A drawn in that seat; zombie migration where nobody is: with fast
// settings the saved zombies of unloaded tiles move toward the centre and new ones appear on the outskirts (read from the
// database), then the settings go back.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const sqlite = await import('node:sqlite').catch(() => null);   // Node 22.5+; older: the sqlite3 command
const [out = '.', base = 'http://localhost:8080', confArg] = process.argv.slice(2);
(await import('node:fs')).mkdirSync(out, { recursive: true });
const conf = confArg || fileURLToPath(new URL('../data/game.json', import.meta.url)), db = process.env.DB || fileURLToPath(new URL('../data/server.db', import.meta.url));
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
const orig = readFileSync(conf, 'utf8');
const setConf = async (f) => { const c = JSON.parse(readFileSync(conf, 'utf8')); f(c); writeFileSync(conf, JSON.stringify(c, null, 2)); await wait(4000); };
try {
  // A (builder, a hammer) and B face each other a metre apart
  const A = await open('pva', `auto=1&spawn=3&occ=builder`);
  await wait(2500);
  const a0 = await A.evaluate(() => { const P = window.__game.player; return { x: P.pos.x, z: P.pos.z, id: window.__game.mp.net.id }; });
  const B = await open('pvb', `auto=1&occ=nurse&x=${(a0.x + 1.1).toFixed(2)}&z=${a0.z.toFixed(2)}`);
  await wait(3500);
  const bid = await B.evaluate(() => window.__game.mp.net.id);
  const swing = () => A.evaluate(async (bid) => {
    const g = window.__game, P = g.player, o = g.mp.net.others.get(bid); if (!o) return { seen: false };
    P.yaw = Math.atan2(-(o.g.position.x - P.pos.x), -(o.g.position.z - P.pos.z)); P.pitch = 0;
    const w = P.inv.find((i) => i.uid === P.primary), d = w && (await import('/src/items.js')).ITEMS[w.id];
    for (let i = 0; i < 3; i++) { P.meleeHit(w, d); await new Promise((r) => setTimeout(r, 700)); }
    return { seen: true, weapon: w && w.id };
  }, bid);
  const hp0 = await B.evaluate(() => window.__game.player.hp);
  await setConf((c) => { c.players.pvp = false; });
  const s0 = await swing(); await wait(1200);
  const hp1 = await B.evaluate(() => window.__game.player.hp);
  check('pvp off: blows do nothing', s0.seen && hp1 >= hp0 - 0.5, { hp0, hp1, s0 });
  await setConf((c) => { c.players.pvp = true; });
  const pvpOn = await A.evaluate(() => !!(window.__game.env && window.__game.env.pvp));
  await swing(); await wait(1500);
  const b2 = await B.evaluate(() => { const P = window.__game.player; return { hp: P.hp, log: [...document.querySelectorAll('#log div')].slice(-3).map((d) => d.textContent) }; });
  check('pvp on: the hammer wounds B (server numbers), B is told', pvpOn && b2.hp < hp1 - 3 && b2.log.some((l) => /hit you/.test(l)), { pvpOn, before: hp1, after: b2.hp, log: b2.log });
  await setConf((c) => { c.players.pvp = false; });

  // D starts beside the nearest unlocked car and sits in it; B sees D in that seat
  const car = await B.evaluate(() => { const g = window.__game, P = g.player; const l = g.vehicles.list.filter((c) => !c.wreck && !c.locked).map((c) => ({ id: c.id, x: c.x, z: c.z, yaw: c.yaw, W: c.type.W, d: Math.hypot(c.x - P.pos.x, c.z - P.pos.z) })).sort((a, b) => a.d - b.d); return l[0] || null; });
  if (car) {
    const dx = car.x + Math.cos(car.yaw) * (car.W / 2 + 0.9), dz = car.z - Math.sin(car.yaw) * (car.W / 2 + 0.9);
    const D = await open('pvd', `auto=1&occ=builder&x=${dx.toFixed(2)}&z=${dz.toFixed(2)}`);
    await wait(2500);
    const sit = await D.evaluate(async (id) => { const g = window.__game, V = g.vehicles, c = V.list.find((q) => q.id === id); if (!c) return { found: false }; V.enter(c); await new Promise((r) => setTimeout(r, 1500)); return { id, seat: g.player.seat, in: g.player.vehicle === c }; }, car.id);
    await wait(1500);
    const seen = await B.evaluate(async () => {
      const mp = window.__game.mp; let n = 0; const orig = mp.drawSeated.bind(mp);
      mp.drawSeated = (...a) => { const r = orig(...a); if (r) n++; return r; };
      await new Promise((r) => setTimeout(r, 1000)); mp.drawSeated = orig; return { frames: n };
    });
    check('B sees D sitting in the car', sit.in && seen.frames > 10, { sit, seen, carDist: Math.round(car.d) });
    await B.evaluate((c) => { const g = window.__game, P = g.player; P.yaw = Math.atan2(-(c.x - P.pos.x), -(c.z - P.pos.z)); P.pitch = -0.1; }, car);
    // and a close look from beside the car
    const E = await open('pve', `auto=1&occ=builder&x=${(car.x + Math.cos(car.yaw) * (car.W / 2 + 2.2)).toFixed(2)}&z=${(car.z - Math.sin(car.yaw) * (car.W / 2 + 2.2)).toFixed(2)}`);
    await wait(3000);
    await E.evaluate((c) => { const g = window.__game, P = g.player; P.yaw = Math.atan2(-(c.x - P.pos.x), -(c.z - P.pos.z)); P.pitch = -0.12; }, car);
    await wait(800); await E.screenshot({ path: `${out}/pvp_seated.jpg`, type: 'jpeg', quality: 80 });
    await D.evaluate(() => window.__game.vehicles.exit(true));
  } else console.log('skip  no unlocked car near');

  // migration where nobody is: fast settings for a moment, read the saved zombies
  // the saved zombie lists: with Node's own SQLite (Node 22.5+), else the sqlite3 command
  const popLists = () => {
    if (!sqlite) return execSync(`sqlite3 -separator '|' ${db} "select tile, zombies from game_pop"`, { maxBuffer: 1 << 28 }).toString().trim().split('\n').map((row) => row.slice(row.indexOf('|') + 1));
    const d = new sqlite.DatabaseSync(db, { readOnly: true });
    try { return d.prepare('select zombies from game_pop').all().map((r) => (r.zombies == null ? '' : typeof r.zombies === 'string' ? r.zombies : Buffer.from(r.zombies).toString())); } finally { d.close(); }
  };
  const sample = () => {
    const C = [339.75, 757.43]; let n = 0, dsum = 0; const pos = {};
    for (const z of popLists()) { const l = JSON.parse(z || '[]') || []; for (const r of l) { if (r.Dead) continue; n++; dsum += Math.hypot(r.X - C[0], r.Z - C[1]); pos[r.Seed] = [r.X, r.Z]; } }
    return { n, meanD: n ? dsum / n : 0, pos };
  };
  const m0 = sample();
  await setConf((c) => { c.zombies.metresPerHour = 4000; c.zombies.tilesPerSecond = 120; });
  await wait(15000);
  const m1 = sample();
  // new ones on the outskirts (walking at the normal pace, so few leave the saved lists meanwhile)
  await setConf((c) => { const o = JSON.parse(orig).zombies; Object.assign(c.zombies, o); c.zombies.respawnOutsidePerHour = 3000; });
  const r0 = sample(); await wait(10000); const r1 = sample();
  await setConf((c) => { const o = JSON.parse(orig).zombies; Object.assign(c.zombies, o); });
  // most of those saved in both samples moved (how many are saved depends on the tiles earlier tests left)
  // they wander everywhere; only outside the city (beyond ~9 km here) are they pulled toward the centre (server/game/zombies.go)
  let moved = 0, both = 0, outMoved = 0, outCloser = 0;
  for (const k in m1.pos) if (m0.pos[k]) { both++; const a = m0.pos[k], b = m1.pos[k]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 5) { moved++; const da = Math.hypot(a[0] - 339.75, a[1] - 757.43);
    if (da > 9000) { outMoved++; if (Math.hypot(b[0] - 339.75, b[1] - 757.43) < da) outCloser++; } } }
  check('saved zombies of unloaded tiles walked on (outside the city mostly toward the centre)', both >= 10 && moved > Math.min(20, both * 0.8) && (outMoved < 20 || outCloser > outMoved * 0.6), { both, moved, outMoved, outCloser });
  check('new zombies appeared outside the city', r1.n > r0.n + 50, { before: r0.n, after: r1.n });
} finally {
  writeFileSync(conf, orig);
}
for (const e of errs.slice(0, 8)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
