// Gameplay check in the new city (index.html): walking + collision, doors, containers, stairs, zombies.
//   node tools/playtest2.mjs <outdir> [query]
import puppeteer from 'puppeteer-core';
const [out = '.', query = 'auto=1&spawn=3&occ=builder&time=13&nz=1'] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:8123';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 });
const errs = []; p.on('pageerror', (e) => errs.push((e.stack || e.message).split('\n').slice(0, 2).join(' | ')));
await p.goto(`${base}/index.html?${query}`); await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (fn, ...a) => p.evaluate(fn, ...a);
const hold = async (code, ms) => { await ev((c) => { window.__game.input.keys[c] = true; }, code); await wait(ms); await ev((c) => { window.__game.input.keys[c] = false; }, code); };
const press = async (code) => { await ev((c) => { const g = window.__game; g.input.keys[c] = true; g.input.pressed.add(c); }, code); await wait(120); await ev((c) => { window.__game.input.keys[c] = false; }, code); };
const R = {};
await wait(2000);
// 1. walk 3 s in four directions: position changes, never ends inside a wall
R.walk = [];
for (const yaw of [0, 1.57, 3.14, 4.71]) {
  await ev((y) => { window.__game.player.yaw = y; }, yaw); const a = await ev(() => ({ ...window.__game.player.pos })); await hold('KeyW', 1500); const c = await ev(() => { const g = window.__game, P = g.player; return { ...P.pos, free: g.world.col.free(P.pos.x, P.pos.z, 0.2, P.pos.y) }; });
  R.walk.push({ moved: +Math.hypot(c.x - a.x, c.z - a.z).toFixed(2), dy: +(c.y - a.y).toFixed(2), free: c.free });
}
// 2. nearest closed door: stand in front, look at it, press E, check it opened
R.door = await ev(() => {
  const g = window.__game, P = g.player; let best = null, bd = 1e9;
  for (const t of g.world.nearTiles) t.nd.doors.forEach((d, i) => { const dist = Math.hypot(d.cx - P.pos.x, d.cz - P.pos.z) + Math.abs(d.y - P.pos.y) * 5; if (!d.broken && !d.locked && !d.open && dist < bd) { bd = dist; best = { t, i, d }; } });
  if (!best) return null; const d = best.d; P.pos.x = d.cx + d.nx * 1.1; P.pos.z = d.cz + d.nz * 1.1; P.pos.y = d.y; P.yaw = Math.atan2(-(d.cx - P.pos.x), -(d.cz - P.pos.z)); P.pitch = -0.1;
  window.__doorT = best; return { dist: +bd.toFixed(1), y: d.y };
});
await wait(600); R.doorPrompt = await ev(() => window.__game.promptHtml); await press('KeyE'); await wait(900);
R.doorOpen = await ev(() => { const s = window.__doorT; return s ? s.d.open : null; });
await p.screenshot({ path: `${out}/pt_door.jpg`, type: 'jpeg', quality: 80 });
// 3. nearest container on this floor: look at it, press E, check that a container window opened with items
R.cont = await ev(() => {
  const g = window.__game, P = g.player; let best = null, bd = 1e9;
  for (const t of g.world.nearTiles) t.furn.forEach((f, i) => { const dist = Math.hypot(f.x - P.pos.x, f.z - P.pos.z) + Math.abs(f.y - P.pos.y) * 5; if (dist < bd) { bd = dist; best = { t, i, f }; } });
  if (!best) return null; const f = best.f; const a = f.a; P.pos.x = f.x + Math.sin(a) * 1.2; P.pos.z = f.z + Math.cos(a) * 1.2; P.pos.y = f.y; P.yaw = Math.atan2(-(f.x - P.pos.x), -(f.z - P.pos.z)); P.pitch = -0.35;
  return { type: f.t, dist: +bd.toFixed(1) };
});
await wait(700); R.contPrompt = await ev(() => window.__game.promptHtml); await press('KeyE'); await wait(900);
R.contWin = await ev(() => { const g = window.__game; return { win: g.ui.win, items: g.ui.cont ? g.ui.cont.items.length : (g.ui.other ? g.ui.other.items.length : null) }; });
await p.screenshot({ path: `${out}/pt_cont.jpg`, type: 'jpeg', quality: 80 }); await ev(() => window.__game.ui.close(true)); await wait(300);
// 4. stairs: put the player at the foot of the nearest flight that rises from a floor, walk up it, check height rose
R.stairs = await ev(() => {
  const g = window.__game, P = g.player, W = g.world; let best = null, bd = 1e9;
  for (const [k, a] of W.surf.cells) for (const s of a) if (s.gx || s.gz) { const d = Math.hypot(s.cx - P.pos.x, s.cz - P.pos.z); if (d < bd && Math.hypot(s.gx, s.gz) > 0.4) { bd = d; best = s; } }
  if (!best) return null; const gl = Math.hypot(best.gx, best.gz), dx = best.gx / gl, dz = best.gz / gl, run = (Math.abs(best.hx * best.ux * dx + best.hx * best.uz * dz) > 0.5 ? best.hx : best.hz);
  const sx = best.cx - dx * (run + 0.6), sz = best.cz - dz * (run + 0.6); P.pos.x = sx; P.pos.z = sz; P.pos.y = W.floorAt(sx, sz, best.y - gl * run + 0.2); P.yaw = Math.atan2(-dx, -dz); P.pitch = 0;
  window.__stair = { y0: P.pos.y, top: best.y + gl * run }; return { dist: +bd.toFixed(1), y0: +P.pos.y.toFixed(2), top: +(best.y + gl * run).toFixed(2) };
});
await hold('KeyW', 2600);
R.stairsAfter = await ev(() => +window.__game.player.pos.y.toFixed(2));
await p.screenshot({ path: `${out}/pt_stairs.jpg`, type: 'jpeg', quality: 80 });
R.fps = await ev(() => window.__stats ? window.__stats.fps : null);
console.log(JSON.stringify(R, null, 1)); for (const e of errs.slice(0, 8)) console.log('ERR', e);
await b.close();
