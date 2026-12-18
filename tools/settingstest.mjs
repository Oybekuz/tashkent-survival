// The Settings menu in the game (public/src/settings.js, ui.js): opened from the pause menu, every preset chosen live, every
// switch changed once, no page errors; the choices are kept after a reload; the FPS / ping counter shows a ping from the
// server. Screenshot of the panel. Against a test server, never the main one:
//   BASE=http://localhost:8090 node tools/settingstest.mjs [outdir=data/test/settings]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [out = 'data/test/settings'] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:8090';
fs.mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text().slice(0, 300)); });
const name = 'st' + Date.now().toString(36).slice(-6); let sess;
for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { sess = await r.json(); break; } }
await p.goto(`${base}/index.html`); await p.evaluate((s) => { localStorage.clear(); localStorage.setItem('tashkent.session', JSON.stringify(s)); }, sess);
const open = async () => {
  await p.goto(`${base}/index.html?auto=1&spawn=2&occ=builder&time=12`, { waitUntil: 'load' });
  await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 180000, polling: 500 });
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true; const check = (what, cond, info) => { console.log((cond ? 'ok   ' : 'FAIL ') + what + (info !== undefined ? ' ' + JSON.stringify(info) : '')); if (!cond) ok = false; };
await open();
// the pause menu, then Settings
await p.evaluate(() => { const g = window.__game; g.pause(); document.getElementById('p-settings').click(); });
check('settings panel open from the pause menu', await p.evaluate(() => window.__game.ui.menu === 'settings'));
const set = (k, v) => p.evaluate((k, v) => { const el = document.querySelector(`#menu-settings [data-opt="${k}"]`); if (el.type === 'checkbox') el.checked = v; else el.value = String(v); el.dispatchEvent(new Event(el.type === 'range' ? 'input' : 'change')); }, k, v);
const cost = () => p.evaluate(async () => { const g = window.__game, r = g.renderer; for (let i = 0; i < 30; i++) await new Promise((res) => requestAnimationFrame(res)); return { post: [g.world.post.W, g.world.post.H], shadows: g.sky.env.sun.castShadow, lights: g.world.pool.n, rings: g.world.city.rings }; });
const seen = {};
for (const pr of ['verylow', 'low', 'medium', 'ultra', 'high']) { await set('preset', pr); await wait(1500); seen[pr] = await cost(); }
check('presets switch live', seen.low.post[0] < seen.high.post[0] && seen.low.lights < seen.ultra.lights && seen.low.rings <= seen.high.rings, seen);
check('very low: smaller image and fewer lights than low', seen.verylow.post[0] < seen.low.post[0] && seen.verylow.lights < seen.low.lights, { verylow: seen.verylow, low: seen.low });
// every switch once (and back to the preset)
const sw = { shadows: false, shadowQ: 'low', scale: 0.5, msaa: 0, ao: 0, bloom: false, shafts: false, fog: false, skyOcc: false, detail: 0.7, trees: 0.6, interiors: 30, lights: 2, rings: 1, fov: 90, sensUI: 2, invertY: true, showFps: true, volume: 0.5, volFx: 0.4, volAmb: 0.3 };
for (const [k, v] of Object.entries(sw)) { await set(k, v); await wait(300); }
await wait(1500);
const st = await p.evaluate(() => { const g = window.__game; return { preset: g.opts.preset, fov: g.camera.fov, castShadow: g.sky.env.sun.castShadow, post: [g.world.post.W, g.world.post.H], reload: !document.getElementById('s-reload').classList.contains('hidden'), saved: JSON.parse(localStorage.getItem('toshkent_opts_v1') || '{}') }; });
check('switches applied (custom preset, fov, shadows off, half scale)', st.preset === 'custom' && st.fov === 90 && !st.castShadow && st.post[0] === 800, st);
check('sky occlusion off asks for a reload', st.reload);
check('saved in localStorage', st.saved.fov === 90 && st.saved.invertY === true && st.saved.rings === 1);
await p.screenshot({ path: `${out}/panel.jpg`, type: 'jpeg', quality: 85 });
await p.evaluate(() => { document.getElementById('m-back2').click(); window.__game.resume(); });
await wait(4000);
const hud = await p.evaluate(() => document.getElementById('perf').textContent);
check('FPS and ping counter shows a ping', /fps .*ping \d+ ms/.test(hud), hud);
await p.screenshot({ path: `${out}/hud.jpg`, type: 'jpeg', quality: 85 });
// kept after a reload (the page starts with them)
await open();
const after = await p.evaluate(() => { const g = window.__game; return { fov: g.camera.fov, inv: g.opts.invertY, scale: g.renderer.gfx.scale, skyOcc: !!g.world.mats.skyOcc, preset: g.opts.preset }; });
check('kept after a reload', after.fov === 90 && after.inv && after.scale === 0.5 && !after.skyOcc && after.preset === 'custom', after);
await p.evaluate(() => localStorage.removeItem('toshkent_opts_v1'));
check('no page errors', !errs.length, errs.slice(0, 5));
await b.close();
console.log(ok ? 'PASS' : 'FAILED');
process.exit(ok ? 0 : 1);
