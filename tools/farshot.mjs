// Screenshot of world.html with its console (warnings included): node tools/farshot.mjs <out.jpg> <query> [waitMs]; PORT=... (default 8080)
import puppeteer from 'puppeteer-core';
import { devSession } from './devlogin.mjs';
const [out, query, ms = 20000] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('pageerror', e.message)); p.on('console', (m) => { if (m.type() !== 'log' || /far|tower/i.test(m.text())) console.log(m.type(), m.text().slice(0, 300)); });
// on a game server (it answers /api/status) log in with the dev account (tools/devlogin.mjs); a static server needs none
const port = process.env.PORT || 8080;
if (await fetch(`http://localhost:${port}/api/status`).then((r) => r.ok, () => false)) { const s = await devSession(port); await p.evaluateOnNewDocument((v) => localStorage.setItem('tashkent.session', v), JSON.stringify(s)); }
await p.goto('http://localhost:' + port + '/world.html?' + query); await new Promise((r) => setTimeout(r, Number(ms)));
await p.screenshot({ path: out, type: 'jpeg', quality: 88 }); await b.close();
