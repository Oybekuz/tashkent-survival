// Zombies follow the player to another floor: for a few buildings with stairs near the spawn, the player stands on the upper
// floor, one aware zombie starts on the floor below; pass = it reaches the player's floor within 25 s.
//   node tools/zstairs.mjs [query] [up|down|cellar]   (down: player below, zombie above; cellar: down, basement flights only)
import puppeteer from 'puppeteer-core';
const [query = 'auto=1&spawn=3&occ=builder&time=13&nz=1&god=1', mode = 'up'] = process.argv.slice(2);
const base = process.env.BASE || 'http://localhost:8123';
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--mute-audio'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push((e.stack || e.message).split('\n').slice(0, 2).join(' | ')));
await p.goto(`${base}/index.html?${query}`); await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady()', { timeout: 150000 });
await new Promise((r) => setTimeout(r, 2000));
const cases = await p.evaluate((mode) => {
  const g = window.__game, W = g.world, P = g.player, out = [];
  for (const t of W.nearTiles) for (const b of t.nd.buildings) for (const s of b.stairs || []) if (s.ty - s.by > 2 && Math.hypot(s.bx - P.pos.x, s.bz - P.pos.z) < 400 && (mode !== 'cellar' || s.by < b.base - 0.5)) out.push({ t: t.key, id: b.id, s });
  out.sort((a, c) => Math.hypot(a.s.bx - P.pos.x, a.s.bz - P.pos.z) - Math.hypot(c.s.bx - P.pos.x, c.s.bz - P.pos.z));
  const seen = new Set(); return out.filter((c) => !seen.has(c.id) && seen.add(c.id)).slice(0, 8);
}, mode);
const res = [];
for (const c of cases) {
  const r = await p.evaluate(async (c, mode) => {
    const g = window.__game, W = g.world, P = g.player, s = c.s, Z = g.zombies;
    for (const z of Z.list) z.dead = true;
    // a free spot on a floor: search rings around a point at height y
    const spot = (x0, z0, y, avoid) => { for (let r = 1.5; r < 7; r += 0.75) for (let a = 0; a < 6.28; a += 0.5) { const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r; const fy = W.floorAt(x, z, y + 0.2); if (Math.abs(fy - y) < 0.15 && W.col.free(x, z, 0.4, fy) && W.buildingAt(x, z) && (!avoid || Math.hypot(x - avoid[0], z - avoid[1]) > 2.5)) return [x, z, fy]; } return null; };
    const top = spot(s.tx + s.dx * 1.2, s.tz + s.dz * 1.2, s.ty), bot = spot(s.bx - s.dx * 1.5, s.bz - s.dz * 1.5, s.by, [s.bx, s.bz]);
    if (!top || !bot) return { skip: !top ? 'no top spot' : 'no bottom spot' };
    const [pp, zp] = mode === 'up' ? [top, bot] : [bot, top];
    P.pos.x = pp[0]; P.pos.z = pp[1]; P.pos.y = pp[2]; P.vy = 0;
    const z = Z.make(zp[0], zp[1], Math.random, { y: zp[2] }); if (!z) return { skip: 'no slot' };
    z.aware = true; z.mem = 30; z.state = 'chase'; z.tx = P.pos.x; z.tz = P.pos.z; z.ty = P.pos.y; z.speed = 1.6;
    const t0 = performance.now(); let reached = false, minDy = 99; const tr = [];
    while (performance.now() - t0 < 25000) { await new Promise((q) => setTimeout(q, 250)); const dy = Math.abs(z.y - P.pos.y); minDy = Math.min(minDy, dy); if (dy < 0.4 && Math.hypot(z.x - P.pos.x, z.z - P.pos.z) < 3) { reached = true; break; } P.hp = 100; tr.push([+z.x.toFixed(1), +z.y.toFixed(2), +z.z.toFixed(1), z.state[0], z.via ? z.via.kind[0] + '@' + z.via.x.toFixed(1) + ',' + z.via.z.toFixed(1) : '-', z.thump ? 'T' : '', z.hitSeg ? z.hitSeg.type : '']); }
    const o = { reached, secs: +((performance.now() - t0) / 1000).toFixed(1), dy: +(s.ty - s.by).toFixed(2), minDy: +minDy.toFixed(2), zEnd: [+z.x.toFixed(1), +z.y.toFixed(2), +z.z.toFixed(1)], via: z.via ? z.via.kind : null, state: z.state };
    if (!reached) { o.P = [P.pos.x, P.pos.y, P.pos.z].map((v) => +v.toFixed(1)); o.flight = [s.bx, s.by, s.bz, s.tx, s.ty, s.tz].map((v) => +v.toFixed(1)); o.tr = tr.filter((_, i) => i % 4 === 0); }
    z.dead = true; return o;
  }, c, mode);
  res.push({ b: c.id, ...r }); console.log(JSON.stringify(res[res.length - 1]));
}
console.log('passed', res.filter((r) => r.reached).length, 'of', res.filter((r) => !r.skip).length);
for (const e of errs.slice(0, 6)) console.log('ERR', e);
await b.close();
