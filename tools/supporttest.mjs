// Roofs in three sizes, support and collapse, doors taken off and hung again (server/game/support.go, build.go, gamebuild.go):
//   GAME_TEST_GIVE=1 on the server, then  node tools/supporttest.mjs [base=http://localhost:8090] [outdir]
// In the open next to the spawn: a 3 x 3 room of wall frames, a 3 x 3 plank roof on it (walked on like a floor, a frame built on
// it), a row of one-cell roofs reaching east (the fourth cell out is refused: too far from the walls), the east wall taken
// away (the far roofs fall, the near ones hang on), every wall taken away (all falls, the player inside is hurt). Then a city
// door is taken off its hinges, a second one too, and the first one is hung in the second doorway.
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://localhost:8090', out = process.argv[3] || null;
if (out) (await import('node:fs')).mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const errs = [];
async function open(query) {
  const s = await acct('sup' + Date.now().toString(36).slice(-6)); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/index.html?${query}`);
  await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
  await p.evaluate(() => {
    const g = window.__game, B = g.build; g.ui.locked = () => true;
    window.__res = []; window.__msgs = []; window.__ev = [];
    const or = B.onResult.bind(B); B.onResult = (m) => { window.__res.push(m); or(m); };
    const om = g.msg.bind(g); g.msg = (t, c) => { window.__msgs.push(t); return om(t, c); };
    const oe = B.onEvent.bind(B); B.onEvent = (e) => { window.__ev.push({ t: e.t, s: e.s }); oe(e); };
    // one timed action through the protocol: start, wait the action time, finish; the server's answer
    window.__act = async (what, secs, msg) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); window.__res.length = 0;
      g.mp.send({ t: 'build', op: 'start', what }); await sleep(secs * 1000 + 250); g.mp.send({ t: 'build', ...msg });
      for (let k = 0; k < 60 && !window.__res.length; k++) await sleep(100);
      return window.__res[0] || { ok: false, why: g.player.dead ? 'dead' : 'no answer' };
    };
    // walk (small steps the server accepts)
    window.__walk = async (x, z) => {
      const P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let k = 0; k < 400; k++) { const dx = x - P.pos.x, dz = z - P.pos.z, d = Math.hypot(dx, dz); if (d < 0.05) break; const s = Math.min(1, 0.35 / d); P.pos.x += dx * s; P.pos.z += dz * s; await sleep(90); }
    };
  });
  return p;
}
const shot = async (p, name) => { if (!out) return; await wait(600); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 84 }); };

let page = await open('auto=1&x=339.75&z=757.43&occ=builder&time=11');   // City Centre (run it on a server with few zombies)
await wait(4000);
await page.evaluate(() => { const g = window.__game; for (const [id, q] of [['plank', 120], ['nails', 200], ['saw', 1], ['screwdriver', 1]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
await page.waitForFunction(() => window.__game.player.count('plank') >= 120 && window.__game.player.count('screwdriver') > 0, { timeout: 15000 });
// carpentry 3 for the big roof (the builder starts with 3)
const carp = await page.evaluate(() => window.__game.player.lv('carpentry'));
check('builder has carpentry 3', carp >= 3, carp);

// a free 6 x 3 cell site on the world grid near the spawn: every frame of the room and the roof row would be accepted
const site = await page.evaluate(() => {
  const g = window.__game, P = g.player, y = Math.round(P.pos.y * 100) / 100;
  const free = (ci, cj) => {
    // free ground: no wall segment, no surface above the feet, the terrain level within 0.3 m over the whole site
    const W = g.world;
    for (let i = ci; i <= ci + 7; i++) for (let j = cj; j <= cj + 3; j++) {
      const x = i * 1.5 + 0.75, z = j * 1.5 + 0.75, gr = W.city.ground(x, z);
      if (gr === null || Math.abs(gr - y) > 0.35 || W.buildingAt(x, z)) return false;
      if (W.col.query(x - 0.9, z - 0.9, x + 0.9, z + 0.9).some((s) => (s.block & 1) && s.y1 > y + 0.2 && s.y0 < y + 3)) return false;
      if (W.surf.top(x, z, y + 4, 0) > y + 0.3) return false;
    }
    return true;
  };
  const c0 = [Math.floor(P.pos.x / 1.5), Math.floor(P.pos.z / 1.5)];
  for (let r = 2; r < 60; r++) for (let a = 0; a < 16; a++) { const ci = c0[0] + Math.round(Math.cos(a / 16 * 6.283) * r), cj = c0[1] + Math.round(Math.sin(a / 16 * 6.283) * r); if (free(ci, cj)) return { ci, cj, y }; }
  return null;
});
check('found a free building site', !!site, site);
if (!site) { await browser.close(); process.exit(1); }
const { ci, cj, y } = site;
// the doors for the last part: two wooden doors of one width within 3.5 m of each other, on a ground floor
const doorPair = await page.evaluate(() => {
  const g = window.__game, P = g.player, L = [];
  for (const t of g.world.nearTiles) t.nd.doors.forEach((d, i) => { const gr = g.world.city.ground(d.cx, d.cz); if (!d.broken && d.kind === 0 && !d.locked && !d.bars && gr !== null && Math.abs(d.y - gr) < 1) L.push({ tile: t.key, i, x: d.cx, z: d.cz, y: d.y, w: d.w, nx: d.nx, nz: d.nz, d: Math.hypot(d.cx - P.pos.x, d.cz - P.pos.z) }); });
  L.sort((a, b) => a.d - b.d);
  for (const a of L) for (const b of L) if (a !== b && a.tile === b.tile && Math.abs(a.w - b.w) < 0.05 && Math.hypot(a.x - b.x, a.z - b.z) < 3.5 && Math.hypot(a.x - b.x, a.z - b.z) > 0.8) return [a, b];
  return null;
});
await page.close();
const P2 = await open(`auto=1&x=${((ci + 1.5) * 1.5).toFixed(2)}&z=${((cj + 1.5) * 1.5).toFixed(2)}&occ=builder&time=11`);
await wait(3000);
await P2.evaluate(() => { const g = window.__game; for (const [id, q] of [['plank', 120], ['nails', 200], ['saw', 1]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
await P2.waitForFunction(() => window.__game.player.count('plank') >= 120 && window.__game.player.count('saw') > 0, { timeout: 15000 });
const page2 = P2;
const build = (k, i, j, a, yy, secs) => page2.evaluate((k, i, j, a, yy, secs) => window.__act('place:' + k, secs, { op: 'place', k, g: '', i, j, a, y: yy }), k, i, j, a, yy, secs);
const ids = {};
// the room: 9 frames from the middle of the room, then out through the open east side and its 3 frames from outside
let okFrames = 0;
const frames = async (list) => { for (const [i, j, a, side] of list) { const r = await build('frame', i, j, a, y, 5 * 0.85); if (r.ok) { okFrames++; (ids[side] || (ids[side] = [])).push(r.id); } else console.log('     frame', i, j, a, r.why); } };
await frames([0, 1, 2].flatMap((k) => [[ci + k, cj, 0, 's'], [ci + k, cj + 3, 0, 'n'], [ci, cj + k, 1, 'w']]));
await page2.evaluate((x, z) => window.__walk(x, z), (ci + 3.6) * 1.5, (cj + 1.5) * 1.5);
await frames([0, 1, 2].map((k) => [ci + 3, cj + k, 1, 'e']));
check('a 3 x 3 room of wall frames', okFrames === 12, okFrames);
let r = await build('roof3', ci, cj, 0, y + 3, 30 * 0.85);
check('a 3 x 3 plank roof on the room', r.ok, r.why); ids.roof3 = r.id;
await shot(page2, 'sup_room_inside');
// the row of one-cell roofs east of the room (walk along under them)
const row = [];
for (let i = ci + 3; i <= ci + 6; i++) {
  if (i === ci + 5) await page2.evaluate((x, z) => window.__walk(x, z), (ci + 5.5) * 1.5, (cj + 1.5) * 1.5 - 1.2);
  r = await build('roof', i, cj + 1, 0, y + 3, i === ci + 6 ? 0.2 : 6 * 0.85);
  row.push(r);
}
check('roof cells reaching east: on the wall, one and two cells out', row.slice(0, 3).every((q) => q.ok), row.slice(0, 3).map((q) => q.why || q.id));
check('the third cell out is refused (too far from the walls)', !row[3].ok && /Too far from the walls/.test(row[3].why || ''), row[3].why);
// stand on the big roof: it is a floor (a frame built on it)
const onRoof = await page2.evaluate((x, z, y) => window.__game.world.floorAt(x, z, y + 3.3), (ci + 1.5) * 1.5, (cj + 1.5) * 1.5, y);
check('the roof is a floor to stand on', onRoof !== null && Math.abs(onRoof - (y + 3)) < 0.05, onRoof);
await page2.evaluate((x, z) => window.__walk(x, z), (ci + 0.5) * 1.5, (cj - 0.6) * 1.5);
if (out) { await page2.evaluate((x, z) => { const P = window.__game.player; P.yaw = Math.atan2(-(x - P.pos.x), -(z - P.pos.z)); P.pitch = 0.05; }, (ci + 4) * 1.5, (cj + 1.5) * 1.5); await shot(page2, 'sup_room_outside'); }
// the east wall goes: the two far roof cells fall, the near one and the big roof stay
await page2.evaluate((x, z) => window.__walk(x, z), (ci + 3.6) * 1.5, (cj + 1.5) * 1.5);
const dis = (id) => page2.evaluate((id) => window.__act('dismantle:' + id, 4 * 0.85, { op: 'dismantle', id }), id);
for (const id of ids.e) { r = await dis(id); if (!r.ok) console.log('     dismantle', id, r.why); }
await wait(3000);
const fell = await page2.evaluate(() => window.__ev.filter((e) => e.t === 'bx').map((e) => e.s));
check('east wall gone: the cells two and three out fall', fell.includes(row[1].id) && fell.includes(row[2].id), fell);
check('the cell on the wall line and the big roof hang on', !fell.includes(row[0].id) && !fell.includes(ids.roof3), { r0: row[0].id, big: ids.roof3 });
// every wall goes, from inside the room (in through the open east side): everything falls on the player
await page2.evaluate((x, z) => window.__walk(x, z), (ci + 3.6) * 1.5, (cj + 1.5) * 1.5);
await page2.evaluate((x, z) => window.__walk(x, z), (ci + 1.5) * 1.5, (cj + 1.5) * 1.5);
const hp0 = await page2.evaluate(() => window.__game.player.hp);
for (const id of [...ids.s, ...ids.n, ...ids.w]) { r = await dis(id); if (!r.ok) console.log('     dismantle', id, r.why); }
await wait(4000);
const fell2 = await page2.evaluate(() => window.__ev.filter((e) => e.t === 'bx').map((e) => e.s));
const hp1 = await page2.evaluate(() => window.__game.player.hp);
check('every wall gone: the big roof and the last cell fall', fell2.includes(ids.roof3) && fell2.includes(row[0].id), fell2.slice(-4));
check('the player under the roof is hurt', hp1 < hp0 - 5 && (await page2.evaluate(() => window.__msgs.some((m) => /comes down on you/.test(m)))), { hp0, hp1 });
const mine = [...Object.values(ids).flat(), ...row.map((q) => q.id)].filter(Boolean);
const left = await page2.evaluate((mine) => mine.filter((id) => window.__game.build.find(id)), mine);
check('nothing built is left floating', left.length === 0, left);

// doors: a player between two wooden doors takes the first off, then the second, and hangs the first in the second doorway
check('two wooden doors of one width side by side', !!doorPair, doorPair);
if (doorPair) {
  const [first, second] = doorPair, mx = (first.x + second.x) / 2 + (first.nx + second.nx) * 0.35, mz = (first.z + second.z) / 2 + (first.nz + second.nz) * 0.35;
  const page = await open(`auto=1&x=${mx.toFixed(2)}&z=${mz.toFixed(2)}&occ=builder&time=11`);
  await wait(3000);
  console.log('     between the doors', await page.evaluate(() => { const P = window.__game.player; return [+P.pos.x.toFixed(2), +P.pos.z.toFixed(2)]; }), [+mx.toFixed(2), +mz.toFixed(2)]);
  await page.evaluate(() => window.__game.mp.send({ t: 'build', op: 'give', id: 'screwdriver', q: 1 }));
  await page.waitForFunction(() => window.__game.player.count('screwdriver') > 0, { timeout: 15000 });
  const stateOf = (d) => page.evaluate((d) => { const t = window.__game.world.gtiles.get(d.tile), x = t.nd.doors[d.i]; return { broken: x.broken, open: x.open, blk: t.doorSeg[d.i] && t.doorSeg[d.i].block }; }, d);
  let r = await page.evaluate((d) => window.__act(`unhinge:${d.tile}/door/${d.i}`, 8, { op: 'unhinge', tile: d.tile, i: d.i }), first);
  await wait(600);
  const item = await page.evaluate(() => window.__game.player.inv.find((it) => it.id === 'door_wood'));
  const s1 = await stateOf(first);
  check('a door taken off its hinges (the doorway is open, the door is in the bag)', r.ok && item && Math.abs(item.dw - first.w) < 0.02 && s1.broken && s1.blk === 0, { why: r.why, item, s1 });
  r = await page.evaluate((d) => window.__act(`hang:${d.tile}/door/${d.i}`, 0.3, { op: 'hang', tile: d.tile, i: d.i, uid: 0 }), first);
  check('hanging refused without a door / the action time', !r.ok, r.why);
  r = await page.evaluate((d) => window.__act(`unhinge:${d.tile}/door/${d.i}`, 8, { op: 'unhinge', tile: d.tile, i: d.i }), second);
  check('the second door off too', r.ok, r.why);
  await wait(600);
  const uid = await page.evaluate(() => window.__game.player.inv.find((it) => it.id === 'door_wood').uid);
  r = await page.evaluate((d, uid) => window.__act(`hang:${d.tile}/door/${d.i}`, 10, { op: 'hang', tile: d.tile, i: d.i, uid }), second, uid);
  await wait(800);
  const s2 = await stateOf(second), n = await page.evaluate(() => window.__game.player.inv.filter((it) => it.id === 'door_wood').length);
  check('a door hung in the second doorway (closed, blocks, one door left in the bag)', r.ok && !s2.broken && s2.blk === 7 && n === 1, { why: r.why, s2, n });
  if (out) { await page.evaluate((d) => { const P = window.__game.player; P.yaw = Math.atan2(-(d.x - P.pos.x), -(d.z - P.pos.z)); P.pitch = -0.1; }, second); await shot(page, 'sup_door_hung'); }
}
for (const e of errs.slice(0, 6)) console.log('ERR', e);
check('no page errors', errs.length === 0, errs.length);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
