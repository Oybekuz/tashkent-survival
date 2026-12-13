// Rain frozen at uTime = T: one shot, and the drops a CPU replica of the precip vertex shader says are drawn within D metres
// in view (world position, roof map value, screen pixel): to find drops drawn where they should not be (under a roof).
//   node tools/rainprobe.mjs <out.jpg> <fx,fy,fz> <ax,ay,az> [T=100] [D=8]
import puppeteer from 'puppeteer-core';
const [out, f, a, T = 100, D = 8] = process.argv.slice(2); const F = f.split(',').map(Number), A = a.split(',').map(Number);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`http://localhost:8080/index.html?auto=1&offline&time=13&weather=rain&x=${F[0]}&z=${F[2]}`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 150000 });
await p.addStyleTag({ content: '#hud,#menu,#msgs,#log,#cross{display:none!important}' });
await p.evaluate((F, A, T) => {
  const g = window.__game, P = g.player, yaw = Math.atan2(-(A[0] - F[0]), -(A[2] - F[2])), pitch = Math.atan2(A[1] - F[1], Math.hypot(A[0] - F[0], A[2] - F[2]));
  P.update = function () { this.pos.x = F[0]; this.pos.z = F[2]; this.pos.y = F[1] - 1.66; g.camera.position.set(F[0], F[1], F[2]); g.camera.rotation.set(pitch, yaw, 0, 'YXZ'); };
  const R = g.sky.precip, up = R.update.bind(R); R.update = function (...a) { up(...a); this.u.uTime.value = T; };
}, F, A, Number(T));
await p.waitForFunction('window.__game.testReady()', { timeout: 90000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 4000));
await p.screenshot({ path: out, type: 'jpeg', quality: 85 });
console.log(await p.evaluate(async (D) => {
  const g = window.__game, THREE = await import('three'), P = g.sky.precip, u = P.u, s = P.geo.attributes.seed.array, BOX = 36, H = 22, res = [];
  const fr = (v) => v - Math.floor(v), cam = g.camera; cam.updateMatrixWorld();
  for (let k = 0; k < P.geo.instanceCount; k++) {
    const sw = s[k * 4 + 3], speed = 8.5 + sw * 2.5, dr = [u.uWind.value.x * 0.12, u.uWind.value.y * 0.12];
    const fall = fr(s[k * 4 + 2] + u.uTime.value * speed / H), y = u.uCam.value.y + H * 0.55 - fall * H;
    let x = s[k * 4] * BOX + dr[0] * fall * H, z = s[k * 4 + 1] * BOX + dr[1] * fall * H;
    x = u.uCam.value.x + (fr((x - u.uCam.value.x) / BOX) - 0.5) * BOX; z = u.uCam.value.z + (fr((z - u.uCam.value.z) / BOX) - 0.5) * BOX;
    const i = Math.floor(x - u.uRoofO.value.x), j = Math.floor(z - u.uRoofO.value.y), roof = (i >= 0 && j >= 0 && i < 64 && j < 64) ? P.roof[i + j * 64] : -1e4;
    const d = Math.hypot(x - u.uCam.value.x, y - u.uCam.value.y, z - u.uCam.value.z);
    if (roof > y - 0.05 || d > D || d < 1.5) continue;
    const v = new THREE.Vector3(x, y, z).project(cam); if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) continue;
    res.push([k, x.toFixed(2), y.toFixed(2), z.toFixed(2), roof.toFixed(2), Math.round((v.x + 1) * 640), Math.round((1 - v.y) * 360), d.toFixed(1)]);
  }
  return JSON.stringify({ uCam: u.uCam.value, O: u.uRoofO.value, wind: u.uWind.value, n: P.geo.instanceCount, res });
}, Number(D)));
await b.close();
