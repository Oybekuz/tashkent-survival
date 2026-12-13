// Interior check: finds furniture of a given type near a spot, stands in its room facing it, and takes a screenshot.
//   node tools/roomshot.mjs <out.jpg> "<world.html query>" <furniture name> [nth]      BASE=http://localhost:8123 (the static server)
import puppeteer from 'puppeteer-core';
const [out, query, name, nth = '0'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900'] });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 }); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto((process.env.BASE || 'http://localhost:8123') + '/world.html?' + query + '&rings=2&hud=0'); await p.waitForFunction('window.__ready === true', { timeout: 120000 });
const r = await p.evaluate((name, nth) => {
  const v = window.__view, c = v.camera.position, all = [];
  for (const t of v.world.tiles.values()) { const a = t.inst && t.inst['furn_' + name]; if (!a) continue; for (let i = 0; i < a.length; i += 8) all.push([a[i] + t.tx * 256, a[i + 1], a[i + 2] + t.tz * 256, a[i + 3]]); }
  const below = new URLSearchParams(location.search).get("below"); const pool = below ? all.filter((q) => { const gy = v.world.ground(q[0], q[2]); return gy !== null && q[1] < gy - 1.5; }) : all;
  pool.sort((p, q) => Math.hypot(p[0] - c.x, p[2] - c.z) - Math.hypot(q[0] - c.x, q[2] - c.z)); const f = pool[+nth]; if (!f) return null;
  const fx = Math.sin(f[3]), fz = Math.cos(f[3]); const d = +(new URLSearchParams(location.search).get("camd") || 2.6);                         // stand in front of it (its +z faces into the room)
  v.st.walk = false; v.st.x = f[0] + fx * d; v.st.z = f[2] + fz * d; v.st.y = f[1] + 1.65; v.st.yaw = Math.atan2(fx, fz); v.st.pitch = -0.2; v.setTime && v.setTime(+(new URLSearchParams(location.search).get("time") ?? 13));
  return { at: f.map((q) => +q.toFixed(1)), n: all.length };
}, name, nth);
console.log(name, JSON.stringify(r)); await new Promise((r2) => setTimeout(r2, 3500));
console.log('adapted', await p.evaluate(() => { const q = window.__view.env.post; return q.adaptedLum ? +q.adaptedLum().toFixed(3) : null; }));
await p.screenshot({ path: out, type: 'jpeg', quality: 85 }); await b.close();
