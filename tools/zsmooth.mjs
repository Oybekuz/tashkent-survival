// How smoothly zombies move on screen (the puppets of the server's zombies, public/src/mp.js): the game headless at a spawn
// point, the positions of the zombies within [near, far] m every frame for a few seconds. Per zombie: speed, and the jerk —
// how far each frame's position is from the midpoint of the frames before and after (0 for even movement; a puppet that
// stops and jumps on every update shows centimetres). It shouts now and then so the zombies around come. Run against a test
// server, never the main one.
//   BASE=http://localhost:8097 node tools/zsmooth.mjs [spawnIdx=0] [seconds=8] [near=0] [far=150]
import puppeteer from 'puppeteer-core';
const [spawn = 0, secs = 8, near = 0, far = 150] = process.argv.slice(2).map(Number);
const base = process.env.BASE || 'http://localhost:8090';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
const name = 'zs' + Date.now().toString(36).slice(-6); let sess;
for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) { sess = await r.json(); break; } }
await p.goto(`${base}/index.html`); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), sess);
await p.goto(`${base}/index.html?auto=1&spawn=${spawn}&occ=builder&time=12`, { waitUntil: 'load' });
await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 180000, polling: 500 });
await new Promise((r) => setTimeout(r, 6000));
// a loud noise where I stand, now and then: the zombies around come (and some run), so there is movement to look at
await p.evaluate((secs) => { const g = window.__game; let n = 0; const f = () => { const P = g.player.pos; g.mp.noise(P.x, P.z, 60, 'shout'); if (++n < secs + 4) setTimeout(f, 1000); }; f(); }, secs);
await new Promise((r) => setTimeout(r, 4000));
const r = await p.evaluate((secs, near, far) => new Promise((done) => {
  const g = window.__game, P = g.player.pos, tr = new Map(), t0 = performance.now();
  const frame = () => {
    const t = performance.now();
    for (const z of g.zombies.list) {
      if (z.dead) continue; const d = Math.hypot(z.x - P.x, z.z - P.z); if (d < near || d > far) continue;
      if (!tr.has(z.sid)) tr.set(z.sid, []); tr.get(z.sid).push([t, z.x, z.z, d]);
    }
    if (t - t0 < secs * 1000) requestAnimationFrame(frame); else done([...tr.values()]);
  };
  requestAnimationFrame(frame);
}), secs, near, far);
const rows = [];
for (const s of r) {
  if (s.length < 30) continue;
  let dist = 0, jerk = 0, n = 0, worst = 0;
  for (let i = 1; i < s.length - 1; i++) {
    const [ta, xa, za] = s[i - 1], [tb, xb, zb] = s[i], [tc, xc, zc] = s[i + 1], f = (tb - ta) / Math.max(1e-6, tc - ta);
    const e = Math.hypot(xb - (xa + (xc - xa) * f), zb - (za + (zc - za) * f)); jerk += e; worst = Math.max(worst, e); n++;
    dist += Math.hypot(xb - xa, zb - za);
  }
  const T = (s[s.length - 1][0] - s[0][0]) / 1000;
  if (dist / T < 0.2) continue;                                    // standing: nothing to see
  rows.push({ d: Math.round(s[0][3]), speed: +(dist / T).toFixed(2), jerkMm: +(jerk / n * 1000).toFixed(1), worstMm: +(worst * 1000).toFixed(0) });
}
rows.sort((a, b) => a.d - b.d);
console.log(JSON.stringify({ moving: rows.length, meanJerkMm: rows.length ? +(rows.reduce((a, r) => a + r.jerkMm, 0) / rows.length).toFixed(1) : null, zombies: rows.slice(0, 20) }, null, 1));
await b.close();
