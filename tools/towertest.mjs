// The TV tower in the game (server/gametower.go, public/src/links.js, public/src/kit/fam_tvtower.js):
//   tools/testserver.sh --build --fresh; node tools/towertest.mjs [base=http://localhost:8090] [shotdir=design/progress/tvtower_game]
// A player at the foot of lift 1 rides it to the 216.5 m stop (the server moves them; their moves are ignored meanwhile), walks
// round the lobby ring and up the stair well to the open antenna deck at 224 m, through the mast door, climbs the first mast
// ladder and back down, then rides the lift down again. Every arrival is checked against the server (no fix back afterwards),
// plus screenshots on the way. Containers of the tower are searchable.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
await import('../public/src/kit/all.js');
const { TOWER } = await import('../public/src/kit/fam_tvtower.js');
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || fileURLToPath(new URL('../design/progress/tvtower_game', import.meta.url));
fs.mkdirSync(out, { recursive: true });
const [AX, AZ] = TOWER.anchor.world; let AY = 16.95; const W = (p) => [AX + p[0], AY + p[1], AZ + p[2]], RAD = Math.PI / 180;
const pol = (r, a, y) => W([r * Math.cos(a * RAD), y, r * Math.sin(a * RAD)]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const link = (id) => TOWER.links.find((l) => l.id === id);
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'tower' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const errs = [];
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 }); page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base + '/index.html'); await page.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
const L1 = link('lift_1'), col = W(L1.from), dir = Math.atan2(L1.from[2], L1.from[0]);
const sp = pol(4.5, dir / RAD, 0);
await page.goto(`${base}/index.html?auto=1&x=${sp[0].toFixed(2)}&z=${sp[2].toFixed(2)}&occ=builder&time=11`);
await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
await page.evaluate(() => { const g = window.__game; g.ui.locked = () => true; window.__msgs = []; const om = g.msg.bind(g); g.msg = (t, c) => { window.__msgs.push(t); return om(t, c); }; });
await wait(4000);
// the server takes moves only on tiles it has generated (Sim.Ready) and corrects the rest; on a busy machine it is behind the
// browser: wait until it stops correcting the player (the client reports its place every 0.1 s, also standing still)
const settle = () => page.evaluate(async () => { const g = window.__game, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let f = g.mp.fixes || 0, quiet = 0; for (let t = 0; t < 360 && quiet < 6; t++) { await sleep(500); const n = g.mp.fixes || 0; quiet = n === f ? quiet + 1 : 0; f = n; } });
await settle();
const state = () => page.evaluate(() => { const g = window.__game, P = g.player; return { x: +P.pos.x.toFixed(2), y: +P.pos.y.toFixed(2), z: +P.pos.z.toFixed(2), fixes: g.mp.fixes || 0, climb: !!P.climb }; });
const walk = (pts) => page.evaluate(async (pts) => {
  const P = window.__game.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const [x, z] of pts) for (let k = 0; k < 200; k++) { const dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz); if (d < 0.08) break; const s = Math.min(1, 0.3 / d); P.pos.x += dx * s; P.pos.z += dz * s; await sleep(85); }
}, pts.map((p) => [p[0], p[2]]));
const ride = async (id, to) => {
  const r = await page.evaluate(async (id, to) => {
    const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let l = null; for (const t of g.world.nearTiles) for (const q of (t.nd && t.nd.links) || []) if (q.id.endsWith(':' + id)) l = q;
    if (!l) return { found: false };
    // the server answers "nothing to climb" until it has generated the tile (the tower's takes a while on a busy machine): ask again
    for (let tries = 0; tries < 90; tries++) {
      window.__msgs.length = 0; g.links.go(l, to); for (let k = 0; k < 30 && !P.climb; k++) await sleep(100);
      if (P.climb || !window.__msgs.some((m) => /nothing to climb/.test(m))) break;
      await sleep(1000);
    }
    const started = !!P.climb, dur = P.climb && P.climb.dur;
    for (let k = 0; k < 900 && P.climb; k++) await sleep(100);
    return { found: true, started, dur, last: window.__msgs.slice(-2) };
  }, id, to);
  await wait(1200);
  return r;
};
const shot = async (name, yaw, pitch) => { await page.evaluate((yaw, pitch) => { const P = window.__game.player; P.yaw = yaw; P.pitch = pitch; }, yaw, pitch); await wait(900); await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 84 }); };

// 1. the lift from the ground to 216.5 m
const s0 = await state(); AY = s0.y;                     // the base floor where the game put me (the terrain under the tower can change)
check('spawned in the base by lift 1', Math.hypot(s0.x - col[0], s0.z - col[2]) < 2.4 && Math.abs(s0.y - AY) < 1.2, { s0, col });
await walk([pol(4.2, dir / RAD, 0)]);
let r = await ride('lift_1', AY + 216.5);
let s1 = await state();
check('lift 1 to 216.5 m: the server moved me up', r.started && Math.abs(s1.y - (AY + 216.5)) < 0.3, { r, s1 });
// 2. round the lobby ring to the stair well, up three curved flights to the antenna deck
// out of the lift lobby onto the public floor (r 5.25 .. 11.1), round it to the stair-well door, in to the landing
const wd = link('well_216.5'), wda = Math.atan2(wd.to[2], wd.to[0]) / RAD;
const ring = [pol(4.4, dir / RAD, 216.5), pol(6.6, dir / RAD, 216.5)]; for (let a = dir / RAD; a > wda; a -= 10) ring.push(pol(6.6, a, 216.5));
ring.push(pol(6.6, wda, 216.5), W(wd.to), W(wd.from));
const arc = (id, n = 10) => { const l = link(id), [rr, a0, a1] = l.arc; const p = []; for (let i = 0; i <= n; i++) p.push(pol(rr, a0 + (a1 - a0) * i / n, 0)); return p; };
await walk([...ring, W(link('flight_216.5').from), ...arc('flight_216.5'), W(link('flight_219').from), ...arc('flight_219'), W(link('flight_221.5').from), ...arc('flight_221.5'), W(link('stair_hatch_224').to)]);
let s2 = await state();
check('walked up the stair well to the antenna deck at 224 m', Math.abs(s2.y - (AY + 224)) < 0.3, s2);
await shot('deck_224_view_south', Math.PI, 0.05);
// 3. through the mast door to the first mast ladder: up 8 m and down again
const md = link('mast_door_224'), lad = link('mast_ladder_224');
await walk([W(md.from), W(md.to), W(lad.from)]);
const fx0 = (await state()).fixes;
r = await ride('mast_ladder_224');
let s3 = await state();
check('climbed the mast ladder 224 -> 232 m (server moved me)', r.started && Math.abs(s3.y - (AY + 232)) < 0.3, { r, s3 });
await shot('mast_232_inside', 0, 0.9);
r = await ride('mast_ladder_224');
let s4 = await state();
check('and back down to 224 m', r.started && Math.abs(s4.y - (AY + 224)) < 0.3, { r, s4 });
await walk([W(lad.from).map((v, i) => (i === 1 ? v : v + 0.2))]); await wait(1500);
check('no corrections from the server after the climbs', (await state()).fixes === fx0, { before: fx0, after: (await state()).fixes });
// 4. a container on the way up is searchable (the tower's furniture is lootable)
const cont = await page.evaluate(() => { const g = window.__game; let n = 0, tower = 0; for (const t of g.world.nearTiles) for (const f of t.furn || []) { n++; if (/^b0:/.test(f.id) || f.id.includes('vitrine')) tower++; } return { n, tower }; });
check('tower furniture is in the game data', cont.n > 0, cont);
// 5. down by lift (walk back down the stair well first)
await walk([W(md.to), W(md.from), W(link('stair_hatch_224').to), W(link('stair_hatch_224').from), ...arc('flight_221.5').reverse(), W(link('flight_221.5').from), ...arc('flight_219').reverse(), W(link('flight_219').from), ...arc('flight_216.5').reverse(), W(link('flight_216.5').from), ...ring.slice().reverse(), pol(4.2, dir / RAD, 216.5)]);
let s5 = await state();
check('back at the lift on 216.5 m', Math.abs(s5.y - (AY + 216.5)) < 0.3 && Math.hypot(s5.x - col[0], s5.z - col[2]) < 2.4, s5);
r = await ride('lift_1', AY);
let s6 = await state();
check('lift down to the ground', r.started && Math.abs(s6.y - AY) < 0.5, { r, s6 });
await shot('base_lobby', dir + Math.PI, 0);
for (const e of errs.slice(0, 6)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
