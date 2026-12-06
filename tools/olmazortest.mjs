// Olmazor underpass in the game (public/src/kit/fam_metroentry.js networks, design/wip/olmazor_underpass/NOTES.md):
//   tools/testserver.sh --build --fresh; node tools/olmazortest.mjs [base=http://localhost:8090] [shotdir=design/progress/olmazor_underpass]
// A player walks from the street at the bus-station entrance (1777846030) down its stair, along the underpass, into the
// sunken plaza, across it and on to the station vestibule doorway. The server checks every move: the walk must end where it
// was aimed (no invisible wall stops it), at the right floor height, without corrections from the server.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || fileURLToPath(new URL('../design/progress/olmazor_underpass', import.meta.url));
fs.mkdirSync(out, { recursive: true });
// the route as the game builds it (same code): stair head, stair direction, corridor points, plaza
const R = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('./tests/olmazor_route.mjs', import.meta.url))]).toString().trim().split('\n').pop());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'olm' + Date.now().toString(36).slice(-5), password: 'secret123' }) }); const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const errs = [];
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 }); page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base + '/index.html'); await page.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
const [hx, hz] = R.head, [dx, dz] = R.dir;
const start = [hx - dx * 4, hz - dz * 4];                           // on the pavement 4 m before the stair head
await page.goto(`${base}/index.html?auto=1&x=${start[0].toFixed(2)}&z=${start[1].toFixed(2)}&occ=builder&time=11`);
await page.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
await page.evaluate(() => { const g = window.__game; g.ui.locked = () => true; });
await wait(4000);
// the server takes moves only on tiles it has generated (Sim.Ready) and corrects the rest; on a busy machine it is behind the
// browser: wait until it stops correcting the player (the client reports its place every 0.1 s, also standing still)
const settle = () => page.evaluate(async () => { const g = window.__game, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let f = g.mp.fixes || 0, quiet = 0; for (let t = 0; t < 360 && quiet < 6; t++) { await sleep(500); const n = g.mp.fixes || 0; quiet = n === f ? quiet + 1 : 0; f = n; } });
await settle();
const state = () => page.evaluate(() => { const g = window.__game, P = g.player; return { x: +P.pos.x.toFixed(2), y: +P.pos.y.toFixed(2), z: +P.pos.z.toFixed(2), fixes: g.mp.fixes || 0 }; });
// walk like a player: small steps toward each point, the game's own collision and floor following decide where we end up
const walk = (pts) => page.evaluate(async (pts) => {
  const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const [x, z] of pts) for (let k = 0; k < 400; k++) {
    const dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz); if (d < 0.15) break;
    const s = Math.min(1, 0.3 / d);                                  // 4.3 m/s: a run (the server allows up to 9 m/s)
    g.world.col.move(P.pos, 0.3, dx * s, dz * s);                   // the game's own collision: walls stop the step
    const f = g.world.floorAt(P.pos.x, P.pos.z, P.pos.y); if (f !== null && f <= P.pos.y + 0.55) P.pos.y = f;
    await sleep(70);
  }
}, pts);
const shot = async (name, yaw, pitch) => { await page.evaluate((yaw, pitch) => { const P = window.__game.player; P.yaw = yaw; P.pitch = pitch; }, yaw, pitch); await wait(900); await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 84 }); };
const near = (s, p, r = 0.6) => Math.hypot(s.x - p[0], s.z - p[1]) < r;

const s0 = await state(); check('spawned on the pavement by the bus-station entrance', near(s0, start, 3), { s0, start });
const fx0 = s0.fixes;
await walk([[hx + dx * 0.5, hz + dz * 0.5], R.pts[0]]);
const s1 = await state(); check('down the stair to its foot', near(s1, R.pts[0]) && Math.abs(s1.y - (R.y0 - R.depth)) < 0.3, { s1, foot: R.pts[0], y: R.y0 - R.depth });
const gate = R.pts.findIndex((p) => Math.hypot(p[0] + 7070.29, p[1] - 5946.22) < 0.5);           // the plaza centre in the route
await walk(R.pts.slice(1, gate));
await shot('walk_1_at_plaza_gate', Math.atan2(-(R.pts[gate][0] - R.pts[gate - 1][0]), -(R.pts[gate][1] - R.pts[gate - 1][1])), 0.02);
await walk([R.pts[gate]]);
const s2 = await state(); check('along the underpass into the sunken plaza (its centre)', near(s2, R.pts[gate], 1.5), { s2, centre: R.pts[gate] });
await shot('walk_2_in_plaza', 0.6, 0.15);
await walk(R.pts.slice(gate + 1, -1));
const s3 = await state(), last = R.pts[R.pts.length - 2];
check('across the plaza and on to the vestibule doorway', near(s3, last, 1.0) && Math.abs(s3.y - R.oy) < 0.3, { s3, last, y: R.oy });
await shot('walk_3_vestibule_doorway', Math.atan2(-(R.pts[R.pts.length - 1][0] - last[0]), -(R.pts[R.pts.length - 1][1] - last[1])), 0);
await wait(1500);
check('no corrections from the server on the way', (await state()).fixes === fx0, { before: fx0, after: (await state()).fixes });
for (const e of errs.slice(0, 5)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
