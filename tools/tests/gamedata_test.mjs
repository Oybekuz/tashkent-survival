// Client and server build the same city: node tools/tests/gamedata_test.mjs [query]
//   1. Node, same tile twice with another tile built in between: identical (no hidden state, no randomness)
//   2. Browser (index.html, the worker + gworld) against Node (tools/gamegen.mjs) for every tile loaded around a spawn:
//      identical ids, door / window / container sets, lock states, wall and floor counts
// Needs the static server on BASE (default http://localhost:8123).
import puppeteer from 'puppeteer-core';
import { generate } from '../gamegen.mjs';
import { fingerprint } from '../../public/src/gamedata.js';
const query = process.argv[2] || 'auto=1&offline&spawn=3&occ=builder&time=13';     // offline: the static server has no game server behind it
const base = process.env.BASE || 'http://localhost:8123';
let fails = 0; const bad = (m) => { fails++; console.log('FAIL', m); };
const diff = (A, B, label) => {
  for (const k of Object.keys(A)) {
    const a = A[k], b = B[k];
    if (Array.isArray(a)) { const sb = new Set(b), sa = new Set(a); const onlyA = a.filter((x) => !sb.has(x)), onlyB = b.filter((x) => !sa.has(x)); if (onlyA.length || onlyB.length) bad(`${label} ${k}: ${onlyA.length} only in first (${onlyA.slice(0, 2).join(' ; ')}), ${onlyB.length} only in second (${onlyB.slice(0, 2).join(' ; ')})`); }
    else if (a !== b) bad(`${label} ${k}: ${a} vs ${b}`);
  }
};
// 1. repeatability in Node
const A1 = fingerprint(generate(1, 2, 99)); generate(-16, -10, 99); const A2 = fingerprint(generate(1, 2, 99)); diff(A1, A2, 'node repeat 1_2');
// 2. browser vs Node
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] });
const p = await b.newPage(); p.on('pageerror', (e) => bad('pageerror ' + e.message + ' ' + (process.env.STACK ? e.stack : ''))); if (process.env.STACK) p.on('console', (m) => { if (/NOPROG/.test(m.text())) console.log(m.text()); });
await p.goto(`${base}/index.html?${query}`); await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000 });
await new Promise((r) => setTimeout(r, 6000));
const page = await p.evaluate(async () => {
  const { fingerprint } = await import('/src/gamedata.js'); const g = window.__game;
  return { seed: g.state.seed, tiles: g.world.nearTiles.filter((t) => t.D).map((t) => ({ key: t.key, tx: t.tx, tz: t.tz, detail: t.ct.detail, fp: fingerprint(t.D) })) };
});
await b.close();
let n = 0;
let skipped = 0;
for (const t of page.tiles) { if (t.detail !== 0) { skipped++; continue; }    // mid-detail tiles carry no interiors in the browser (the server always has them)
  const N = fingerprint(generate(t.tx, t.tz, page.seed)); diff(t.fp, N, `tile ${t.key} (browser detail ${t.detail}) vs node`); n++; }
console.log(fails ? `gamedata: ${fails} differences` : `gamedata: identical (node repeat + ${n} full-detail tiles browser vs node, seed ${page.seed}; ${skipped} mid-detail tiles skipped)`);
process.exit(fails ? 1 : 0);
