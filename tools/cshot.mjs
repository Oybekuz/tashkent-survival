// Screenshot helper for standalone look-dev pages.
//   node tools/cshot.mjs <out.png|out.jpg> <url path under the project root> [extraWaitMs]
// The page must set  window.__ready = true  once its first complete frame is on screen.
// Optional: window.__stats = { fps, calls, tris }  is printed if present.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [out, urlPath, waitMs = '1500'] = process.argv.slice(2);
if (!out || !urlPath) { console.log('usage: node tools/cshot.mjs <out> <url path> [extraWaitMs]'); process.exit(1); }
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.CSHOT_PORT || 8123);     // CSHOT_PORT: a static server of another checkout
const up = await new Promise((r) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
let srv = null;
if (!up) { srv = spawn('node', [path.join(root, 'server.js'), String(PORT)], { stdio: 'ignore', cwd: root }); await new Promise((r) => setTimeout(r, 600)); }
// GPU queue: at most RENDER_SLOTS renders run at once on this machine; the others wait for a free slot (stale slots expire after 3 min).
const SLOTS = Number(process.env.RENDER_SLOTS || 2), lockRoot = path.join(os.tmpdir(), 'toshkent-render-slots'); fs.mkdirSync(lockRoot, { recursive: true });
let slot = null; const t0 = Date.now();
while (slot === null) {
  for (let i = 0; i < SLOTS && slot === null; i++) {
    const d = path.join(lockRoot, 'slot' + i);
    try { fs.mkdirSync(d); slot = d; } catch { try { if (Date.now() - fs.statSync(d).mtimeMs > 180000) fs.rmSync(d, { recursive: true, force: true }); } catch {} }
  }
  if (slot === null) { if (Date.now() - t0 > 600000) { console.log('gave up waiting for a render slot'); process.exit(2); } await new Promise((r) => setTimeout(r, 700)); }
}
const freeSlot = () => { try { fs.rmSync(slot, { recursive: true, force: true }); } catch {} };
process.on('exit', freeSlot); process.on('SIGINT', () => process.exit(130)); process.on('SIGTERM', () => process.exit(143));
if (Date.now() - t0 > 2000) console.log(`waited ${((Date.now() - t0) / 1000).toFixed(0)} s for a render slot`);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new',
  args: process.env.SOFTGL // machines without a GPU: CPU WebGL through SwiftShader (slow, keep scenes small)
    ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1600,900', '--mute-audio']
    : ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver Message/.test(t)) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
page.on('requestfailed', (r) => logs.push('[request failed] ' + r.url()));
page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`); });
await page.goto(`http://127.0.0.1:${PORT}/${urlPath.replace(/^\//, '')}`, { waitUntil: 'load', timeout: 60000 });
let ready = true;
try { await page.waitForFunction('window.__ready === true', { timeout: 90000, polling: 250 }); } catch (e) { ready = false; }
await new Promise((r) => setTimeout(r, Number(waitMs)));
const stats = await page.evaluate(() => window.__stats || null);
await page.screenshot(/\.jpe?g$/.test(out) ? { path: out, type: 'jpeg', quality: 90 } : { path: out });
console.log(ready ? 'ready' : 'NOT READY (window.__ready never became true)', '| stats', JSON.stringify(stats));
for (const l of logs.slice(0, 40)) console.log(l);
await browser.close();
if (srv) srv.kill();
