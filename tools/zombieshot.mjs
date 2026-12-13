// A new character at a given place and level on a test server (index.html?x=&z=&y=), then a screenshot facing the nearest zombie
// of a variant on that level (default: soldiers; the metro's first population). Prints the zombies seen while it waits.
//   node tools/zombieshot.mjs <base, e.g. http://localhost:8095> <x> <y> <z> <out.jpg> [variant regexp=milit]
// Never against the live server: it registers a throwaway account.
import puppeteer from 'puppeteer-core';
const [base, x, y, z, out, vre = 'milit'] = process.argv.slice(2); 
const name = 'pz_' + Date.now().toString(36).slice(-6);
let s; for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { s = await r.json(); break; } }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio'] });
const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport({ width: 1600, height: 900 });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
await p.goto(`${base}/index.html?auto=1&occ=builder&x=${x}&z=${z}&y=${y}`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 240000 });
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const r = await p.evaluate((src) => { const vr = new RegExp(src); const g = window.__game, P = g.player.pos, L = g.zombies.list;
    const mil = L.filter((z) => z.vari && vr.test(JSON.stringify(z.vari).slice(0, 80))).map((z) => [z.x, z.y, z.z].map((v) => +v.toFixed(1)));
    return { p: [P.x, P.y, P.z].map((v) => +v.toFixed(1)), n: L.length, mil: mil.length, under: L.filter((z) => z.y < P.y + 3 && z.y > P.y - 3).length, milpos: mil.filter((q) => Math.abs(q[1] - P.y) < 3) }; }, vre);
  console.log(JSON.stringify(r));
  if (r.mil >= 1 && i > 6) break;
}
await p.evaluate((src) => { const vr = new RegExp(src); const g = window.__game, P = g.player.pos; const L = g.zombies.list.map((z) => ({ z, x: z.x ?? z.pos?.x, y: z.y ?? z.pos?.y, zz: z.z ?? z.pos?.z }));
  const mil = L.filter((o) => o.z.vari && vr.test(JSON.stringify(o.z.vari).slice(0, 80)) && Math.abs(o.y - P.y) < 2);
  mil.sort((a, b) => Math.hypot(a.x - P.x, a.zz - P.z) - Math.hypot(b.x - P.x, b.zz - P.z)); const t = mil[0]; if (!t) return;
  const yaw = Math.atan2(-(t.x - P.x), -(t.zz - P.z)); g.player.yaw = yaw; if (g.player.pitch !== undefined) g.player.pitch = -0.05; }, vre);
await new Promise((r) => setTimeout(r, 1200));
await p.screenshot({ path: out, type: 'jpeg', quality: 85 });
await browser.close();
