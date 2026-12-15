// Runs a test character at a terrain pit (a metro entrance) from its four sides with sprint and jumps and reports any time it
// stays at street height over the pit (the old mid-air vault bug). Needs the game server (PORT, default 8080). Give the pit as
// the hole record from the gameplay data: node tools/pitjump.mjs cx cz ux uz hx hz. Pick a public entrance; never paste own positions.
import puppeteer from 'puppeteer-core';
const [CX, CZ, UX, UZ, HX, HZ] = process.argv.slice(2).map(Number);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`http://localhost:' + (process.env.PORT || 8080) + '/index.html?auto=1&offline&occ=builder&time=13&x=${CX + 8}&z=${CZ + 8}`); await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000 });
await new Promise((r) => setTimeout(r, 5000));
await p.evaluate(() => { const g = window.__game; g.ui.locked = () => true; });
const vx = -UZ, vz = UX;   // along the pit
const starts = { side_plus: [HX + 1.6, 0], side_minus: [-HX - 1.6, 0], front: [0, HZ + 1.6], back: [0, -HZ - 1.6] };
for (const [name, [a, c]] of Object.entries(starts).filter(([n]) => n.startsWith('side'))) {
  for (const off of [2.5, 1, 4]) {
    const sx = CX + a * UX + c * vx + (a ? off * vx : off * UX), sz = CZ + a * UZ + c * vz + (a ? off * vz : off * UZ);
    const dx = -Math.sign(a) * UX - Math.sign(c) * vx, dz = -Math.sign(a) * UZ - Math.sign(c) * vz;
    const yaw = Math.atan2(-dx, -dz);
    await p.evaluate(([sx, sz, yaw]) => { const g = window.__game, P = g.player; P.pos.x = sx; P.pos.z = sz; P.pos.y = g.world.standAt(sx, sz, null); P.vy = 0; P.yaw = yaw; P.endur = 100; P.climb = null; P.vaultCool = 0; }, [sx, sz, yaw]);
    await new Promise((r) => setTimeout(r, 300));
    await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft');
    const ys = [];
    for (let i = 0; i < 16; i++) { if (i % 3 === 1) { await p.keyboard.down('Space'); await new Promise((r) => setTimeout(r, 40)); await p.keyboard.up('Space'); } await new Promise((r) => setTimeout(r, 120));
      ys.push(await p.evaluate(([CX, CZ, UX, UZ]) => { const g = window.__game, P = g.player, W = g.world; const ex = P.pos.x - CX, ez = P.pos.z - CZ;
        return [+(ex * UX + ez * UZ).toFixed(1), +(-ex * UZ + ez * UX).toFixed(1), +(P.pos.y - W.city.ground(P.pos.x, P.pos.z)).toFixed(2), +(W.floorAt(P.pos.x, P.pos.z, P.pos.y) - W.city.ground(P.pos.x, P.pos.z)).toFixed(2), P.climb ? 'C' : ''].join(' '); }, [CX, CZ, UX, UZ])); }
    await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
    const inHoleHigh = ys.filter((s) => { const [a, c, dy, fl] = s.split(' ').map(Number); return Math.abs(a) < HX && Math.abs(c) < HZ && dy > -0.3 && fl < -1; });
    console.log(name, off, inHoleHigh.length ? 'FLOATS ' + inHoleHigh.join(' | ') : 'ok', '  last:', ys.slice(-2).join(' | '));
  }
}
await b.close();
