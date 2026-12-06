// Smoke test for the things that break most often: every page loads without a script error, every client module parses,
// the building kit imports without a failing family, and the server's copy of the item tables is current.
//   node tools/tests/pages_smoke.mjs [base=http://localhost:8090]       (a running game server: tools/testserver.sh)
// Pages: the game (index.html, logged in, until the player stands in the world), the world viewer, the kit viewer, the body
// and car look-dev pages. Any page error or failed module is a failure.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const base = process.argv[2] || 'http://localhost:8090';
let fails = 0; const t0 = Date.now();
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined && !ok ? '  ' + (typeof info === 'string' ? info : JSON.stringify(info)) : ''}`); if (!ok) fails++; };

// 1. every client module parses (node --check: syntax only; browser-only globals are fine)
const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|mjs)$/.test(f.name)) files.push(p); } };
walk(path.join(ROOT, 'public', 'src')); walk(path.join(ROOT, 'tools')); for (const f of ['server.js']) files.push(path.join(ROOT, f));
const bad = [];
for (const f of files) { if (f.includes('node_modules') || f.includes('.venv')) continue; try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { bad.push(path.relative(ROOT, f) + ': ' + String(e.stderr).split('\n').find((l) => /Error/.test(l))); } }
check(`all ${files.length} client / tool modules parse`, !bad.length, bad.slice(0, 5).join(' | '));
// 2. the kit imports with no failing family (the game and the server's tile generator load it)
const { loadAll } = await import(pathToFileURL(path.join(ROOT, 'public/src/kit/load.js')).href);
const failed = await loadAll(() => {});
check('building kit loads every family', !failed.length, failed);
// 3. the server's item tables (server/game/items.json, embedded) match public/src/items.js
const now = execFileSync(process.execPath, [path.join(ROOT, 'tools/export_items.mjs')]).toString();
check('server/game/items.json is current (node tools/export_items.mjs > server/game/items.json, then rebuild the server)', now === fs.readFileSync(path.join(ROOT, 'server/game/items.json'), 'utf8'));

// 4. pages in a browser: no page errors
const r0 = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name: 'smk' + Date.now().toString(36).slice(-5), password: 'secret123' }) }).catch(() => null);
if (!r0 || !r0.ok) { check('a game server answers at ' + base, false, 'start one: tools/testserver.sh --build --fresh'); process.exit(1); }
const sess = await r0.json();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] });
async function page(name, url, ready, after, timeout = 120000) {
  const p = await browser.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 160)));
  p.on('requestfailed', (r) => { if (/\.js(\?|$)/.test(r.url()) && !/ERR_ABORTED/.test((r.failure() || {}).errorText || '')) errs.push('module failed: ' + r.url().replace(base, '')); });
  if (name === 'game') await p.evaluateOnNewDocument((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);    // logged in before the one page load
  let okReady = true;
  try { await p.goto(base + '/' + url, { waitUntil: 'load', timeout }); if (ready) await p.waitForFunction(ready, { timeout }); else await new Promise((r) => setTimeout(r, 4000)); } catch (e) { okReady = false; errs.push('not ready: ' + String(e.message).slice(0, 100)); }
  await new Promise((r) => setTimeout(r, 1500));
  check(`${name}: loads without page errors`, okReady && !errs.length, errs.slice(0, 4).join(' | '));
  if (after && okReady) await after(p);
  await p.close();
}
await page('game', 'index.html?auto=1&spawn=3&occ=builder', 'window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', async (p) => {
  // the map screen and the area name over the street name come from public/overview.json
  const ov = await p.evaluate(async () => { const g = window.__game; g.ui.updatePlace(); const o = g.overview;
    return o ? { roads: o.roads.length, water: o.water.length, labels: o.labels.length, streets: o.streets.length, metro: o.metro.length, place: document.getElementById('place').textContent } : null; });
  check('game: the map has roads, water, street names, area labels and metro stations; the HUD names the area', ov && ov.roads > 1000 && ov.water > 50 && ov.streets > 50 && ov.labels > 100 && ov.metro > 20 && ov.place.length > 0, ov);
});
await page('world viewer', 'world.html?offline=1&x=340&z=760&h=1.7&rings=1', null);
await page('kit viewer', 'kit.html?gen=retail_bakery&nx=8&nz=6&levels=2&seeds=1', null);
await page('bodies', 'body.html?view=near', null);
await page('cars', 'cars.html', null);
await browser.close();
console.log(`${fails ? fails + ' FAILED' : 'all passed'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
process.exit(fails ? 1 : 0);
