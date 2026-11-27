// Two players in the game on the Go server (server-side zombies, doors, containers):
//   node tools/mpgame.mjs <outdir> [base=http://localhost:8080]
// A (a police officer) and B (a builder) spawn a few metres apart. Checks: they see each other; both draw the same server
// zombies; a door A opens is open for B; a zombie A shoots is dead for B (the shot uses a round of the server's magazine); a
// container A empties item by item holds for B what A put back; a forged take changes nothing; drinking uses a sip on the
// server; the server decides when B dies; a teleport is refused (fix).
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:8080'] = process.argv.slice(2);
const acct = async (name) => { for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) return r.json(); } throw new Error('no account'); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [];
async function player(name, query) {
  const s = await acct(name); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errs.push(name + ': ' + e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => { localStorage.setItem('tashkent.session', JSON.stringify(s)); }, s);
  await p.goto(`${base}/index.html?${query}`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  return p;
}
const R = {};
const run = Date.now().toString(36).slice(-5);
const A = await player('ali_' + run, 'auto=1&spawn=3&occ=police');
const posA = await A.evaluate(() => ({ ...window.__game.player.pos }));
const B = await player('bek_' + run, `auto=1&occ=builder&x=${(posA.x + 1).toFixed(2)}&z=${posA.z.toFixed(2)}`);
// let the server load the tiles around them and spawn zombies
for (let i = 0; i < 60; i++) { const n = await A.evaluate(() => window.__game.zombies.list.length); if (n > 0) break; await wait(1000); }
await wait(3000);
// the character is the server's: occupation kit, clothes on, the pistol in hand with a full magazine
R.char = await A.evaluate(() => { const P = window.__game.player, c = window.__game.mp.char; return { occ: c && c.occ, inv: P.inv.map((i) => i.id).join(','), weapon: P.weapon && P.weapon.id, mag: P.weapon && P.weapon.m, worn: Object.values(P.worn).filter(Boolean).length, uidsFromServer: P.inv.every((i) => i.uid > 2 ** 40) }; });
R.seeEachOther = await Promise.all([A, B].map((p) => p.evaluate(() => [...window.__game.mp.net.others.values()].map((o) => o.name))));
// same zombies on both screens (ids and positions)
R.zombies = await (async () => {
  const za = await A.evaluate(() => window.__game.zombies.list.map((z) => [z.sid, +z.x.toFixed(1), +z.z.toFixed(1)]));
  const zb = await B.evaluate(() => window.__game.zombies.list.map((z) => [z.sid, +z.x.toFixed(1), +z.z.toFixed(1)]));
  const mb = new Map(zb.map((z) => [z[0], z])); let both = 0, close = 0;
  for (const z of za) { const o = mb.get(z[0]); if (o) { both++; if (Math.hypot(o[1] - z[1], o[2] - z[2]) < 1.5) close++; } }
  return { A: za.length, B: zb.length, both, samePlace: close };
})();
// A opens the nearest closed, unlocked door; B must see it open
R.door = await A.evaluate(() => {
  const g = window.__game, P = g.player; let best = null, bd = 1e9;
  for (const t of g.world.nearTiles) t.nd.doors.forEach((d, i) => { const dd = Math.hypot(d.cx - P.pos.x, d.cz - P.pos.z); if (!d.broken && !d.locked && !d.bars && Math.abs(d.y - P.pos.y) < 1 && dd < bd && dd < 3) { bd = dd; best = { t, i, d }; } });
  if (!best) return null;                                            // within reach of where A stands (the server refuses teleports)
  window.__door = { tile: best.t.key, id: best.d.id }; return window.__door;
});
await wait(1200);
if (R.door) { await A.evaluate(() => { const g = window.__game, d = window.__door, t = g.world.gtiles.get(d.tile), i = t.nd.doors.findIndex((x) => x.id === d.id); window.__door.want = t.nd.doors[i].open ? 0 : 1; g.world.setDoorOpen(t, i, !t.nd.doors[i].open); }); await wait(1500); R.door.want = await A.evaluate(() => window.__door.want);
  R.doorOnB = await B.evaluate((d) => { const t = window.__game.world.gtiles.get(d.tile); if (!t) return 'tile not loaded'; const x = t.nd.doors.find((q) => q.id === d.id); return x ? x.open : 'no door'; }, R.door); }
// A kills the nearest zombie it can reach (teleport next to it is not allowed: pick one within reach after walking there server-side is long; use a gun hit)
R.kill = await A.evaluate(async () => {
  const g = window.__game, P = g.player; const z = g.zombies.list.filter((q) => !q.dead && Math.abs(q.y - P.pos.y) < 2).sort((a, b) => Math.hypot(a.x - P.pos.x, a.z - P.pos.z) - Math.hypot(b.x - P.pos.x, b.z - P.pos.z))[0];
  if (!z) return null; const d = Math.hypot(z.x - P.pos.x, z.z - P.pos.z);
  const noShot = window.__game.mp.zombie(z.sid).dead;
  g.mp.op({ t: 'fire' }); P.weapon.m--;                              // a shot from the pistol, then its hit (a head shot: 85 x 3.2 max)
  g.zombies.damage(z, 260, { dirX: 0, dirZ: 1, gun: true, head: true }); window.__zid = z.sid; return { id: z.sid, dist: +d.toFixed(1), dy: +(z.y - P.pos.y).toFixed(1), noShot };
});
await wait(1500);
R.magAfterShot = await A.evaluate(() => window.__game.player.weapon && window.__game.player.weapon.m);
// a gun hit without a shot fired is refused
R.unfiredHit = await A.evaluate(async () => { const g = window.__game, P = g.player; const z = g.zombies.list.find((q) => !q.dead && q.sid !== window.__zid); if (!z) return null; const hp0 = z.state; g.mp.zDamage(z, 260, { gun: true, head: true }); await new Promise((r) => setTimeout(r, 900)); return { id: z.sid, dead: !!z.dead }; });
if (R.kill) R.killedOnB = await B.evaluate((id) => { const z = window.__game.mp.zombie(id); return z ? (z.dead ? 'dead' : 'alive ' + z.state) : 'not in view'; }, R.kill.id);
// containers: A opens the nearest one, takes everything, closes; B opens the same one
R.cont = await A.evaluate(async () => {
  const g = window.__game, P = g.player; let best = null, bd = 1e9;
  for (const t of g.world.nearTiles) t.furn.forEach((f, i) => { const d = Math.hypot(f.x - P.pos.x, f.z - P.pos.z); if (f.id && Math.abs(f.y - P.pos.y) < 1 && d < bd && d < 3.2) { bd = d; best = { t, i, f }; } });
  if (!best) return null;
  const c = g.getContainer(best.t, best.i); for (let k = 0; k < 40 && c.loading; k++) await new Promise((r) => setTimeout(r, 100));
  g.ui.open('inv', c); const before = c.items.map((x) => x.id), inv0 = P.inv.length;
  g.ui.takeAll(); await new Promise((r) => setTimeout(r, 700));
  const gotAll = before.every((id) => P.inv.some((i) => i.id === id)), left = c.items.length;
  // a forged take (an item that is not in there) must change nothing
  const n0 = P.inv.length; g.mp.op({ t: 'take', uid: 123456789 }); await new Promise((r) => setTimeout(r, 500)); const forged = P.inv.length - n0;
  const water = P.inv.find((i) => i.id === 'water'); g.ui.move(water, 'inv', 1e9); await new Promise((r) => setTimeout(r, 700));
  const inC = c.items.map((x) => x.id), stillHas = P.inv.some((i) => i.id === 'water');
  g.ui.close(true);
  window.__cont = { tile: best.t.key, i: best.i, id: best.f.id }; return { tile: best.t.key, i: best.i, id: best.f.id, before, gotAll, left, forged, putBack: inC, stillHasWater: stillHas, invBefore: inv0, invAfter: P.inv.length };
});
await wait(1000);
if (R.cont) R.contOnB = await B.evaluate(async (cc) => {
  const g = window.__game, t = g.world.gtiles.get(cc.tile); if (!t) return { err: 'tile not loaded', pos: { ...g.player.pos }, keys: [...g.world.gtiles.keys()], running: g.running, dead: g.player.dead }; const f = t.furn[cc.i];
  const P = g.player; if (Math.hypot(f.x - P.pos.x, f.z - P.pos.z) > 3.2) return { err: 'B out of reach', d: Math.hypot(f.x - P.pos.x, f.z - P.pos.z) };
  const c = g.getContainer(t, cc.i); for (let k = 0; k < 40 && c.loading; k++) await new Promise((r) => setTimeout(r, 100));
  const items = c.items.map((x) => x.id); g.containerClosed(c); return { items, busy: !!c.busy };
}, R.cont);
// A drops something on the ground through the inventory window; B sees the pile and finds it in it
R.pile = await A.evaluate(async () => { const g = window.__game, P = g.player; g.ui.open('inv'); const it = P.inv.find((i) => i.id === 'a9'); if (!it) return null; g.ui.move(it, 'inv', 1e9); await new Promise((r) => setTimeout(r, 900)); const c = g.ui.cont; g.ui.close(true); return { id: c.id, items: c.items.map((i) => i.id), mine: g.state.piles.length }; });
await wait(800);
R.pileOnB = await B.evaluate(async (id) => { const g = window.__game, p = g.state.piles.find((q) => q.id === id); if (!p) return { seen: false, piles: g.state.piles.length }; const c = g.mp.pile(p); for (let k = 0; k < 30 && c.loading; k++) await new Promise((r) => setTimeout(r, 100)); const items = c.items.map((i) => i.id); g.containerClosed(c); return { seen: true, n: p.n, items, meshes: g.pileMeshes.length }; }, R.pile && R.pile.id);
// drinking: the server takes a sip from the bottle and the thirst goes down
R.drink = await B.evaluate(async () => { const g = window.__game, P = g.player, w = P.inv.find((i) => i.id === 'water'); if (!w) return null; const u0 = w.u, uid = w.uid; g.mp.op({ t: 'use', uid }); await new Promise((r) => setTimeout(r, 800)); const w2 = P.inv.find((i) => i.uid === uid); return { before: u0, after: w2 && w2.u }; });
// the needs tick on the server
R.needs = await B.evaluate(async () => { const P = window.__game.player, h0 = P.hunger; await new Promise((r) => setTimeout(r, 2500)); return { hunger0: +h0.toFixed(3), hunger1: +P.hunger.toFixed(3) }; });
// the server decides death: B reports two bad falls
R.death = await B.evaluate(async () => { const g = window.__game, P = g.player; P.hurt(80, 'a fall'); P.hurt(80, 'a fall'); await new Promise((r) => setTimeout(r, 1200)); return { dead: P.dead, cause: P.deathCause, hp: P.hp, live: g.hasSave() }; });
// a teleport must be refused
R.teleport = await A.evaluate(async () => { const g = window.__game, P = g.player, f0 = g.mp.fixes || 0; const x0 = P.pos.x; P.pos.x += 60; await new Promise((r) => setTimeout(r, 800)); return { fixes: (g.mp.fixes || 0) - f0, back: Math.abs(P.pos.x - x0) < 5 }; });
await A.screenshot({ path: `${out}/mpA.jpg`, type: 'jpeg', quality: 80 }); await B.screenshot({ path: `${out}/mpB.jpg`, type: 'jpeg', quality: 80 });
console.log(JSON.stringify(R, null, 1)); for (const e of errs.slice(0, 8)) console.log('ERR', e);
console.log('server', JSON.stringify(await (await fetch(base + '/api/status')).json()));
await browser.close();
