// Screenshot of any page of the game served by the main server (no login): node tools/pageshot.mjs <out.jpg> <path?query> [waitMs=6000]; PORT=... for another server
import puppeteer from 'puppeteer-core';
const [out, path, ms = 6000] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('pageerror', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
await p.goto('http://localhost:' + (process.env.PORT || 8080) + '/' + path); await new Promise((r) => setTimeout(r, Number(ms)));
await p.screenshot({ path: out, type: 'jpeg', quality: 88 }); await b.close();
