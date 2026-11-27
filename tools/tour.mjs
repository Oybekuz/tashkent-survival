// Building tour for visual checks: free camera around the buildings near a spot, one screenshot per view.
//   node tools/tour.mjs <outdir> <spawnIdx | x,z> [buildings=4] [base=http://localhost:8080]
// Per building: a corner from across the street, the corner close up, the wall base (terrain contact), the roof line from
// above, and one interior view on the ground floor. Runs the game page offline (same kit and renderer, no server moves).
import puppeteer from 'puppeteer-core';
import fs from 'fs';
const [out = '.', where = '0', nb = '4', base = 'http://localhost:8080'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const q = where.includes(',') ? `x=${where.split(',')[0]}&z=${where.split(',')[1]}` : `spawn=${where}`;
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${base}/index.html?auto=1&offline&nz=1&god=1&time=13&weather=clear&${q}`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 150000 });
await p.addStyleTag({ content: '#hud,#menu,#msgs,#log,#cross{display:none!important}' });
// free camera: the player stands where the camera is (tiles stream around it) and does nothing else
await p.evaluate(() => {
  const g = window.__game, P = g.player; window.__cam = null; g.view.render = () => {}; g.sky.setWeather('clear'); g.weatherT = 1e9;
  P.update = function () { const c = window.__cam; if (!c) return; this.pos.x = c.x; this.pos.z = c.z; this.pos.y = c.y - 1.66; g.camera.position.set(c.x, c.y, c.z); g.camera.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); g.time.hour = 13; };
});
const blds = await p.evaluate((nb) => {
  const g = window.__game, P = g.player, seen = new Set(), all = [];
  for (const t of g.world.nearTiles) for (const b of t.nd.buildings) if (!seen.has(t.key + b.id)) { seen.add(t.key + b.id); all.push({ ...b, mask: undefined, pts: b.pts, tile: t.key, d: Math.hypot(b.cx - P.pos.x, b.cz - P.pos.z) }); }
  all.sort((a, c) => a.d - c.d);
  const pick = [], kinds = new Set();                                  // nearest first, but prefer different kinds
  for (const b of all) if (pick.length < nb && !kinds.has(b.kindName) && b.d < 180) { pick.push(b); kinds.add(b.kindName); }
  for (const b of all) if (pick.length < nb && !pick.includes(b) && b.d < 180) pick.push(b);
  const doorIn = (b) => { const all = b.doors.map((i) => g.world.gtiles.get(b.tile).nd.doors[i]); const ds = all.filter((d) => d.outside && Math.abs(d.y - b.base) < 0.8); const d = ds[0] || all[0]; if (!d) return null;
    const dx = b.cx - d.cx, dz = b.cz - d.cz, l = Math.hypot(dx, dz) || 1; return [d.cx + dx / l * 1.3, d.y, d.cz + dz / l * 1.3, d.cx + dx / l * 6, d.cz + dz / l * 6]; };
  return pick.map((b) => ({ door: doorIn(b), id: b.id, tile: b.tile, kind: b.kindName, levels: b.levels, cx: b.cx, cz: b.cz, ux: b.ux, uz: b.uz, hx: b.nx * 0.75, hz: b.nz * 0.75, base: b.base, top: b.top, y0: b.y0, d: Math.round(b.d) }));
}, +nb);
const look = (from, at) => ({ x: from[0], y: from[1], z: from[2], yaw: Math.atan2(-(at[0] - from[0]), -(at[2] - from[2])), pitch: Math.atan2(at[1] - from[1], Math.hypot(at[0] - from[0], at[2] - from[2])) });
async function shot(name, cam) {
  await p.evaluate((c) => { window.__cam = c; }, cam);
  await p.waitForFunction('window.__game.testReady()', { timeout: 60000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1200));
  await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 82 });
}
const ground = (x, z) => p.evaluate((x, z) => window.__game.world.city.ground(x, z), x, z);
const log = [];
for (const [n, B] of blds.entries()) {
  const vx = -B.uz, vz = B.ux;                                         // building axes: u (hx) and v (hz)
  const corner = (su, sv) => [B.cx + B.ux * su * B.hx + vx * sv * B.hz, B.cz + B.uz * su * B.hx + vz * sv * B.hz];
  const c = corner(1, 1), dir = [B.ux + vx, B.uz + vz], dl = Math.hypot(...dir), ox = dir[0] / dl, oz = dir[1] / dl;
  const H = (B.top ?? B.base + 3 * (B.levels || 1)) - B.base, far = Math.max(14, H * 1.3);
  const g1 = (await ground(c[0] + ox * far, c[1] + oz * far)) ?? B.base;
  await shot(`b${n}_1corner`, look([c[0] + ox * far, g1 + 1.7, c[1] + oz * far], [c[0], B.base + H * 0.45, c[1]]));
  const g2 = (await ground(c[0] + ox * 3.2, c[1] + oz * 3.2)) ?? B.base;
  await shot(`b${n}_2close`, look([c[0] + ox * 3.2, g2 + 1.7, c[1] + oz * 3.2], [c[0], B.base + 1.4, c[1]]));
  const m = corner(0, -1), g3 = (await ground(m[0] - vx * 4, m[1] - vz * 4)) ?? B.base;     // middle of the -v wall, low, along it
  const s3 = corner(-0.7, -1);
  await shot(`b${n}_3base`, look([s3[0] - vx * 2.2, g3 + 1.1, s3[1] - vz * 2.2], [m[0] + B.ux * B.hx * 0.6, B.base + 0.2, m[1] + B.uz * B.hx * 0.6]));
  const r = corner(-1, -1);
  await shot(`b${n}_4roof`, look([r[0] - (B.ux + vx) * 6, B.base + H + 6, r[1] - (B.uz + vz) * 6], [B.cx, B.base + H, B.cz]));
  if (B.door) await shot(`b${n}_5inside`, look([B.door[0], B.door[1] + 1.6, B.door[2]], [B.door[3], B.door[1] + 1.3, B.door[4]]));
  const e = corner(1, 0), short = B.hx > B.hz;                      // an end wall's top (gables, parapets, eaves)
  const ec = short ? e : corner(0, 1), en = short ? [B.ux, B.uz] : [vx, vz];
  const g6 = (await ground(ec[0] + en[0] * 6, ec[1] + en[1] * 6)) ?? B.base;
  await shot(`b${n}_6end`, look([ec[0] + en[0] * 6, g6 + 1.7, ec[1] + en[1] * 6], [ec[0], B.base + H * 0.85, ec[1]]));
  log.push(`b${n} ${B.tile}/${B.id} ${B.kind} levels ${B.levels} size ${(B.hx * 2).toFixed(1)}x${(B.hz * 2).toFixed(1)} base ${B.base?.toFixed(2)} y0 ${B.y0?.toFixed?.(2)} top ${B.top?.toFixed?.(2)} dist ${B.d} at ${B.cx.toFixed(1)},${B.cz.toFixed(1)} u ${B.ux.toFixed(3)},${B.uz.toFixed(3)}`);
}
fs.writeFileSync(`${out}/tour.txt`, log.join('\n') + '\n'); console.log(log.join('\n'));
await b.close();
