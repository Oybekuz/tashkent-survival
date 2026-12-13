// Interaction check for world.html: walks up to the nearest door / switch / window and uses it, with screenshots.
//   node tools/usetest.mjs <outdir> "<world.html query>"
import puppeteer from 'puppeteer-core';
const [out, query] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900'] });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto('http://localhost:8123/world.html?' + query + '&rings=2'); await p.waitForFunction('window.__ready === true', { timeout: 120000 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// stand 1.4 m in front of the nearest part of a kind, looking at it
async function faceNearest(kind, side = 1) {
  return p.evaluate((kind, side) => {
    const v = window.__view, c = v.camera.position; const all = v.world.partsNear(c.x, c.z, 40).filter((o) => o.kind === kind && Math.abs(o.y - c.y) < 1.3);
    if (!all.length) return null; all.sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z)); const o = all[0];
    let nx, nz; if (kind === 'door') { const ya = o.rec.yaw; nx = Math.sin(ya); nz = Math.cos(ya); } else { const ya = o.rec.yaw; nx = Math.sin(ya); nz = Math.cos(ya); }
    const d = kind === 'switch' ? 1.1 : 1.6; v.st.x = o.x + nx * d * side; v.st.z = o.z + nz * d * side;
    v.st.yaw = Math.atan2(-(o.x - v.st.x), -(o.z - v.st.z)); v.st.pitch = Math.atan2(o.y - (v.camera.position.y), d) * 0.9; return { kind, id: o.rec.id, x: o.x, z: o.z };
  }, kind, side);
}
const shot = (n) => p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });
for (const [kind, key, n] of [['door', 'KeyE', 'door'], ['switch', 'KeyE', 'switch'], ['window', 'KeyE', 'board'], ['window', 'KeyV', 'smash']]) {
  const f = await faceNearest(kind, n === 'smash' ? -1 : 1); console.log(n, JSON.stringify(f)); if (!f) continue;
  await wait(1500); const pr = await p.evaluate(() => document.getElementById('use').textContent); console.log('  prompt:', pr); await shot(n + '_before');
  await p.evaluate((k) => window.__view_use.use(k), key); await wait(2500); await shot(n + '_after');
  console.log('  after:', await p.evaluate(() => document.getElementById('use').textContent));
}
await b.close();
