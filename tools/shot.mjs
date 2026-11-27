// Headless screenshot helper.  node tools/shot.mjs <out.png> "<url path + query>" [waitMs] [evalJs]
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
const [out, urlPath, waitMs = '0', evalJs = ''] = process.argv.slice(2);
const PORT = 8123;
const up = await new Promise((r) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
let srv = null;
if (!up) { srv = spawn('node', ['server.js', String(PORT)], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 500)); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-unsafe-swiftshader', '--window-size=1600,900', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/Download the React|GPU stall|GL Driver Message/.test(t)) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
page.on('requestfailed', (r) => { if (!/tiles\//.test(r.url())) logs.push('[reqfail] ' + r.url()); });
await page.goto(`http://127.0.0.1:${PORT}/${urlPath}`, { waitUntil: 'load', timeout: 60000 });
const t0 = Date.now();
try {
  await page.waitForFunction('(window.__dev && window.__dev.ready()) || (window.__game && window.__game.testReady && window.__game.testReady())', { timeout: 90000, polling: 250 });
} catch (e) { logs.push('[shot] ready timeout'); }
if (evalJs) { try { const r = await page.evaluate(evalJs); if (r !== undefined) logs.push('[eval] ' + JSON.stringify(r)); } catch (e) { logs.push('[eval error] ' + e.message); } }
await new Promise((r) => setTimeout(r, 600 + Number(waitMs)));
const info = await page.evaluate(() => { const g = window.__dev || window.__game; if (!g || !g.renderer) return null; const gl = g.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return { gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, geos: g.renderer.info.memory.geometries, tex: g.renderer.info.memory.textures }; });
await page.screenshot({ path: out });
console.log('ready in', Date.now() - t0, 'ms', JSON.stringify(info));
for (const l of logs.slice(0, 40)) console.log(l);
await browser.close();
if (srv) srv.kill();
