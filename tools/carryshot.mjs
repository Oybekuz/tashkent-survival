// Carrying a body, as another player sees it: two players on a test server (GAME_TEST_GIVE=1 lays the body); A picks it up,
// B stands a few metres off and looks at A. Screenshots from B (and A's own view).
//   [PLAYER=1] node tools/carryshot.mjs <base, e.g. http://localhost:8089> <outPrefix>      (never against the live server)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [base, out] = process.argv.slice(2);
const sp = JSON.parse(fs.readFileSync(new URL('../public/world/meta.json', import.meta.url))).spawns.find((q) => q.name === 'City Centre');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] });
async function player(tag, x, z) {
  const name = tag + '_' + Date.now().toString(36).slice(-6);
  const s = await (await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) })).json();
  const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => console.log(tag, 'ERR', e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?auto=1&occ=builder&x=${x}&z=${z}&y=${sp.y}`);
  await p.waitForFunction('window.__game && window.__game.running', { timeout: 240000 });
  return p;
}
const A = await player('ca', sp.x, sp.z);
const B = await player('cb', sp.x - 4, sp.z + 0.5);
await wait(6000);
// A: a body 1 m east, picked up
const PB = process.env.PLAYER === '1';   // PLAYER=1: a dead player's body (server/gamebody.go) instead of a zombie's
await A.evaluate((pb) => { const g = window.__game; g.mp.op(pb ? { t: 'carry', what: 'testbody', player: '1' } : { t: 'carry', what: 'testbody' }); }, PB);
await wait(2500);
if (PB) await A.evaluate(() => { const g = window.__game, P = g.player.pos; let best = null, bd = 3; for (const b of g.mp.bodies.values()) { const d = Math.hypot(b.x - P.x, b.z - P.z); if (d < bd) { bd = d; best = b; } } if (best) g.pickUpBody(best, true); });
const picked = PB ? 'player body' : await A.evaluate(() => { const g = window.__game, P = g.player.pos; let best = null, bd = 3; for (const z of g.zombies.list) { if (!z.dead) continue; const d = Math.hypot(z.x - P.x, z.z - P.z); if (d < bd) { bd = d; best = z; } } if (!best) return null; g.pickUpBody(best); return best.sid; });
console.log('picked', picked);
await wait(2000);
// A turns to face B (the body lies across A's shoulders, side-on to B), B looks at A
await A.evaluate(() => { const g = window.__game; g.player.yaw = -Math.PI / 2; });
await wait(1500);
await B.evaluate(() => { const g = window.__game, P = g.player.pos; const o = [...g.mp.net.others.values()][0]; if (!o) return; const t = o.g.position; g.player.yaw = Math.atan2(-(t.x - P.x), -(t.z - P.z)); g.player.pitch = -0.05; });
await wait(2000);
const st = await A.evaluate(() => { const g = window.__game; return { carry: g.player.carry, prompt: g.promptHtml }; });
console.log('A', JSON.stringify(st));
const seen = await B.evaluate((sid) => { const g = window.__game; const z = g.mp.zombie(sid); const o = [...g.mp.net.others.values()][0]; return z ? { x: z.x, y: z.y, z: z.z, carry: z.carry, dead: z.dead, pitch: z.pitch, carrier: o && [o.g.position.x, o.g.position.y, o.g.position.z] } : 'not known'; }, picked);
console.log('B sees the body', JSON.stringify(seen));
await B.screenshot({ path: out + '_other.jpg', type: 'jpeg', quality: 85 });
await A.evaluate(() => { window.__game.player.pitch = -0.9; });
await wait(800);
await A.screenshot({ path: out + '_self.jpg', type: 'jpeg', quality: 85 });
await browser.close();
