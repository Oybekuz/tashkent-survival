// Cars in the game: how many there are, how they are drawn and what they cost.
//   BASE=http://localhost:8090 node tools/carperf.mjs [out.jpg] ["query"]
// Prints the car count (all / drawn / near), the car triangles drawn this frame, the renderer's draw calls and triangles,
// and the frame time over 4 s while the view turns. Optionally saves a screenshot.
import puppeteer from 'puppeteer-core';
const [out = '', query = 'auto=1&spawn=3&occ=builder&time=12'] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:8090';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 });
const errs = []; p.on('pageerror', (e) => errs.push('pageerror ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')));
const name = 'perf' + Date.now().toString(36).slice(-6); let sess;
for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { sess = await r.json(); break; } }
await p.goto(`${base}/index.html`); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
await p.goto(`${base}/index.html?${query}`, { waitUntil: 'load' });
await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 180000, polling: 500 });
await new Promise((r) => setTimeout(r, 6000));
const R = await p.evaluate(() => new Promise((res) => {
  const g = window.__game, V = g.vehicles, P = g.player, info = g.renderer.info; info.autoReset = false; info.reset();
  const tri = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  const cars = () => {
    let drawn = 0, near = 0, t = 0;
    for (const c of V.list) {
      if (!c.root.visible) continue; drawn++;
      const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (d < 40) near++;
      c.root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible) t += tri(o.geometry); });
    }
    let hot = null, hn = 0; for (const c of V.list) { const k = V.list.filter((q) => Math.hypot(q.x - c.x, q.z - c.z) < 60).length; if (k > hn) { hn = k; hot = [Math.round(c.x), Math.round(c.z)]; } }
    for (const m of [V.tyres, V.rims, V.tyresFar, V.rimsFar].filter(Boolean)) t += tri(m.geometry) * m.count;
    return { hot, hotN: hn, all: V.list.length, drawn, near40: near, carTris: Math.round(t) };
  };
  let calls = 0, tris = 0, n = 0, worst = 0, last = performance.now(); const t0 = last, ft = [];
  const f = () => {
    if (n > 0) { calls = info.render.calls; tris = info.render.triangles; } info.reset();
    const now = performance.now(); ft.push(now - last); worst = Math.max(worst, now - last); last = now; n++; P.yaw += 0.01;
    if (now - t0 > 4000) { ft.sort((a, b) => a - b); res({ ...cars(), calls, tris, fps: +(n / ((now - t0) / 1000)).toFixed(1), medMs: +ft[ft.length >> 1].toFixed(1), p95Ms: +ft[Math.floor(ft.length * 0.95)].toFixed(1), worstMs: Math.round(worst) }); }
    else requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}));
console.log(JSON.stringify(R));
if (out) await p.screenshot({ path: out, type: 'jpeg', quality: 85 });
for (const e of errs.slice(0, 8)) console.log(e);
await b.close();
