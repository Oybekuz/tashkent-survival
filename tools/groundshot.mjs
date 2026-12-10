// Looks at where a building meets low ground (see tools/groundcheck.mjs): per spot, the camera stands a few metres out from the
// lowest ground point at eye height and looks at it at the building's level, in daylight, offline.
//   node tools/groundshot.mjs <outdir> <cx,cz,lx,lz,y> [<cx,cz,lx,lz,y> ...]      (building centre, low point, building level)
//   IN=1: the camera stands inside at the centre, 1.6 m over the floor, and looks at the point (terrain poking through floors)
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const [out, ...spots] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const base = process.env.BASE || 'http://localhost:8080';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => console.log('pageerror', e.message));
const [c0x, c0z] = spots[0].split(',').map(Number);
await p.goto(`${base}/index.html?auto=1&offline&time=${process.env.TIME || 13}&weather=${process.env.WEATHER || "clear"}&x=${c0x}&z=${c0z}`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 150000 });
await p.addStyleTag({ content: '#hud,#menu,#msgs,#log,#cross{display:none!important}' });
await p.evaluate(() => {
  const g = window.__game, P = g.player; window.__cam = null; g.sky.setWeather(new URLSearchParams(location.search).get('weather') || 'clear');
  P.update = function () { const c = window.__cam; if (!c) return; this.pos.x = c.x; this.pos.z = c.z; this.pos.y = c.y - 1.66; g.camera.position.set(c.x, c.y, c.z); g.camera.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); g.time.hour = 13; };
});
const look = (from, at) => ({ x: from[0], y: from[1], z: from[2], yaw: Math.atan2(-(at[0] - from[0]), -(at[2] - from[2])), pitch: Math.atan2(at[1] - from[1], Math.hypot(at[0] - from[0], at[2] - from[2])) });
for (const [n, s] of spots.entries()) {
  const [cx, cz, lx, lz, y] = s.split(',').map(Number);
  let dx = lx - cx, dz = lz - cz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  if (process.env.IN) {
    const at = [lx, y + 0.2, lz], from = [cx + (cx - lx) * 0.1, y + 1.75, cz + (cz - lz) * 0.1];
    await p.evaluate((c) => { window.__cam = c; }, look(from, at)); await new Promise((r) => setTimeout(r, 300));
    await p.waitForFunction('window.__game.testReady()', { timeout: 90000 }).catch(() => {}); await new Promise((r) => setTimeout(r, 1500));
    await p.screenshot({ path: `${out}/s${n}in.jpg`, type: 'jpeg', quality: 82 }); continue;
  }
  for (const [k, d, side] of [['a', 6, 0.6], ['b', 3.5, -0.8]]) {           // two views: from out and a little to each side
    const fx = lx + dx * d - dz * d * side, fz = lz + dz * d + dx * d * side;
    await p.evaluate((c) => { window.__cam = c; }, { x: fx, y: 0, z: fz, yaw: 0, pitch: 0 });
    await new Promise((r) => setTimeout(r, 300));
    await p.waitForFunction('window.__game.testReady()', { timeout: 90000 }).catch(() => {});
    const gy = (await p.evaluate((x, z) => window.__game.world.city.ground(x, z), fx, fz)) ?? y;
    await p.evaluate((c) => { window.__cam = c; }, look([fx, Math.max(gy, y - 1) + 1.6, fz], [lx, y - 0.3, lz]));
    await new Promise((r) => setTimeout(r, 1500));
    await p.screenshot({ path: `${out}/s${n}${k}.jpg`, type: 'jpeg', quality: 82 });
  }
}
await b.close();
