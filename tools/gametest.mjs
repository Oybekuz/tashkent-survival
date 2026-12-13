// Starts index.html (the game in the new city) headless, waits until the player stands in the world, runs an optional script,
// prints errors and takes a screenshot.   node tools/gametest.mjs <out.jpg> "<query>" [js to evaluate after ready]
import puppeteer from 'puppeteer-core';
const [out, query = 'auto=1&spawn=3&occ=builder', js = ''] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:8080';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 });
const errs = []; p.on('pageerror', (e) => errs.push('pageerror ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')));
p.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push('console ' + m.text().slice(0, 300)); });
// the game is multiplayer: log in as a throwaway test account first (the server must be running at BASE)
const name = 'test' + Date.now().toString(36).slice(-6); let sess;
for (const ep of ['register', 'login']) { try { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { sess = await r.json(); break; } } catch (e) { errs.push(`no game server at ${base} (${e.message}); start one: tools/testserver.sh, then BASE=http://localhost:8090`); } }
if (sess) { await p.goto(`${base}/index.html`); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess); }
await p.goto(`${base}/index.html?${query}`, { waitUntil: 'load' });
const t0 = Date.now();
try { await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000, polling: 500 }); } catch (e) { errs.push('not ready after ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s'); }
console.log('ready in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await new Promise((r) => setTimeout(r, 2500));
if (js) { try { console.log('eval:', JSON.stringify(await p.evaluate(js))); } catch (e) { errs.push('eval ' + e.message.slice(0, 300)); } await new Promise((r) => setTimeout(r, 1500)); }
console.log('state:', JSON.stringify(await p.evaluate(() => { const g = window.__game; if (!g) return null; const P = g.player; return { pos: [P.pos.x, P.pos.y, P.pos.z].map((v) => +(+v).toFixed(2)), hp: Math.round(P.hp), zombies: g.zombies.list.length, cars: g.vehicles.list.length, tiles: g.world.nearTiles.length, indoor: !!P.indoor, street: g.world.streetAt ? g.world.streetAt(P.pos.x, P.pos.z) : '', prompt: g.promptHtml, fps: g.fps }; })));
await p.screenshot({ path: out, type: 'jpeg', quality: 85 });
for (const e of errs.slice(0, 12)) console.log(e);
await b.close();
