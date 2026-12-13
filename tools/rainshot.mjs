// Shots of one view a second apart in some weather (the rain moves between them), offline:
//   node tools/rainshot.mjs <outprefix> <fx,fy,fz> <ax,ay,az> [weather=rain] [n=4]      (camera at f looking at a)
//   JS="..." runs in the page first (e.g. to change the precip uniforms)
import puppeteer from 'puppeteer-core';
const [out, f, a, weather = 'rain', n = 4] = process.argv.slice(2); const F = f.split(',').map(Number), A = a.split(',').map(Number);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`http://localhost:8080/index.html?auto=1&offline&time=${process.env.TIME || 13}&weather=${weather}${process.env.Q ? "&" + process.env.Q : ""}&x=${F[0]}&z=${F[2]}`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 150000 });
await p.addStyleTag({ content: '#hud,#menu,#msgs,#log,#cross{display:none!important}' });
await p.evaluate((F, A) => {
  const g = window.__game, P = g.player, yaw = Math.atan2(-(A[0] - F[0]), -(A[2] - F[2])), pitch = Math.atan2(A[1] - F[1], Math.hypot(A[0] - F[0], A[2] - F[2]));
  P.update = function () { this.pos.x = F[0]; this.pos.z = F[2]; this.pos.y = F[1] - 1.66; g.camera.position.set(F[0], F[1], F[2]); g.camera.rotation.set(pitch, yaw, 0, 'YXZ'); };
}, F, A);
await p.waitForFunction('window.__game.testReady()', { timeout: 90000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 2500));
if (process.env.JS) console.log(await p.evaluate(process.env.JS));
for (let i = 0; i < Number(n); i++) { await p.screenshot({ path: `${out}${i}.jpg`, type: 'jpeg', quality: 85 }); await new Promise((r) => setTimeout(r, 700)); }
await b.close();
