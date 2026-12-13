// Spawn at a menu spawn point on the Go server and trace the player's height for a few seconds:
//   node tools/spawntest.mjs <spawnIdx> [base=http://localhost:8080] [shot.jpg]
import puppeteer from 'puppeteer-core';
const [idx = '0', base = 'http://localhost:8080', shot] = process.argv.slice(2);
const name = process.env.NAME || 'sp_' + Date.now().toString(36).slice(-6);
let s; for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { s = await r.json(); break; } }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
await p.goto(`${base}/index.html?auto=1&spawn=${idx}&occ=builder`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 180000 });
for (let i = 0; i < (+process.env.N || 16); i++) {
  console.log(JSON.stringify(await p.evaluate(() => { const g = window.__game, P = g.player, W = g.world, x = P.pos.x, z = P.pos.z;
    return { t: +g.clock?.toFixed?.(1), x: +x.toFixed(2), y: +P.pos.y.toFixed(2), z: +z.toFixed(2), vy: +(P.vy || 0).toFixed(2), hp: Math.round(P.health ?? P.hp ?? -1), dead: P.dead, terr: W.city.ground(x, z), floor: W.floorAt(x, z, P.pos.y + 0.3), top: W.floorAt(x, z), bld: !!W.buildingAt(x, z), fixes: g.mp && g.mp.fixes || 0 }; })));
  await new Promise((r) => setTimeout(r, 500));
}
if (shot) await p.screenshot({ path: shot, type: 'jpeg', quality: 80 });
await browser.close();
