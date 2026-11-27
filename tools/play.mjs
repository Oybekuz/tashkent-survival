// Scripted playtest driver.  node tools/play.mjs <scenario.mjs> [query]
// The scenario exports default async ({ page, shot, ev, wait, key, log }) => {...}
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
const [scn, query = 'auto=1&spawn=0&occ=builder'] = process.argv.slice(2);
const SP = process.env.SHOTS || path.resolve('tools/shots');
fs.mkdirSync(SP, { recursive: true });
const PORT = 8123;
const up = await new Promise((r) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
let srv = null;
if (!up) { srv = spawn('node', ['server.js', String(PORT)], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 500)); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
const errors = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') { if (!/GPU stall|GL Driver|404|Context|WebGL: /.test(t)) errors.push(`[${m.type()}] ${t}`); } });
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')));
await page.goto(`http://127.0.0.1:${PORT}/index.html?${query}`, { waitUntil: 'load', timeout: 60000 });
try { await page.waitForFunction('window.__game && window.__game.testReady()', { timeout: 90000, polling: 200 }); } catch (e) { errors.push('ready timeout'); }
const api = {
  page,
  log: (...a) => console.log(...a),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  ev: (fn, ...args) => page.evaluate(fn, ...args),
  shot: async (name) => { await page.screenshot({ path: path.join(SP, name + '.png') }); },
  key: async (code, ms = 60) => { await page.evaluate((c) => { const g = window.__game; g.input.keys[c] = true; g.input.pressed.add(c); }, code); await new Promise((r) => setTimeout(r, ms)); await page.evaluate((c) => { window.__game.input.keys[c] = false; }, code); },
};
try { const mod = await import(path.resolve(scn)); await mod.default(api); } catch (e) { errors.push('[scenario] ' + (e.stack || e.message)); }
const uniq = [...new Set(errors)];
console.log(uniq.length ? 'ERRORS (' + uniq.length + '):\n' + uniq.slice(0, 25).join('\n') : 'NO ERRORS');
await browser.close();
if (srv) srv.kill();
