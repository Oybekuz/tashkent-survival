// Time a new game started from the menu (the backdrop loop is running, as for a real player):
//   node tools/loadtest.mjs <spawnIdx> [base=http://localhost:8080]
// Prints seconds until playable, tiles dropped while loading (should be ~0), the progress bar trace (should only grow) and
// how far the camera jumped between frames on the loading screen (flicker).
import puppeteer from 'puppeteer-core';
const [idx = '0', base = 'http://localhost:8080'] = process.argv.slice(2);
const name = 'ld_' + Date.now().toString(36).slice(-6);
let s; for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { s = await r.json(); break; } }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
await p.goto(`${base}/index.html`);
await p.waitForFunction('window.__game && window.__game.ui.menu === "main"', { timeout: 180000 });
await new Promise((r) => setTimeout(r, 4000));                 // the menu backdrop streams the centre, as when a player reads the menu
const r = await p.evaluate(async (idx) => {
  const g = window.__game, C = g.world.city, bar = document.getElementById('load-bar'), cam = g.camera.position;
  let drops = 0; const d0 = C.drop.bind(C); C.drop = (k) => { if (g.ui.menu === 'load') drops++; return d0(k); };
  const trace = [], t0 = performance.now(); let jumps = 0, last = null, lastBar = -1, backwards = 0;
  const watch = () => { if (g.running) return; const b = parseFloat(bar.style.width) || 0; if (b < lastBar) backwards++; if (b !== lastBar) trace.push(b); lastBar = b;
    if (last && Math.hypot(cam.x - last.x, cam.z - last.z) > 50) jumps++; last = { x: cam.x, z: cam.z }; requestAnimationFrame(watch); };
  requestAnimationFrame(watch);
  await g.newGame(idx, 'builder');
  return { secs: +((performance.now() - t0) / 1000).toFixed(1), drops, cameraJumps: jumps, barBackwards: backwards, bar: trace.join(' '), near: g.world.nearTiles.length };
}, +idx);
console.log(JSON.stringify(r));
await browser.close();
