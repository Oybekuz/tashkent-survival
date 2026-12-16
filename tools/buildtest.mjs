// Build mode over the network (server/gamebuild.go, server/game/build.go, public/src/build.js).
//   GAME_TEST_GIVE=1 on the server (the test hands itself materials); then
//   node tools/buildtest.mjs [base=http://localhost:8080] [outdir]        protocol checks, then a browser pass with screenshots
//   RESTART="<shell command that restarts the server>" also checks that built pieces survive a server restart.
// Protocol: refused without materials / without a tool / too early (the action timer); a wall frame, then a wall on it, seen by a
// second player (event and tile state); a move through the wall is sent back (fix); kept across a restart; dismantling gives
// materials back; knocking down needs a sledgehammer. Browser: the snap preview (green / red), every piece built through the
// real client, a city wall knocked down with a sledgehammer (collision gone on both sides).
import fsMeta from 'node:fs';
import { execSync } from 'node:child_process';
const base = process.argv[2] || 'http://localhost:8080', out = process.argv[3] || null;
if (out) (await import('node:fs')).mkdirSync(out, { recursive: true });
const ws0 = base.replace(/^http/, 'ws');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
function connect(token) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${ws0}/ws?token=${encodeURIComponent(token)}&mode=game`);
    const S = { ws, char: null, res: [], events: [], fixes: [], tiles: {}, send: (m) => ws.readyState === 1 && ws.send(JSON.stringify(m)) };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;          // binary zombie / player updates (server/zsnap.go): not needed here
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') { S.welcome = m; S.char = m.char; res(S); }
      if (m.t === 'char') S.char = m.c;
      if (m.t === 'bres') S.res.push(m);
      if (m.t === 'ev') S.events.push(...m.e);
      if (m.t === 'fix') S.fixes.push(m);
      if (m.t === 'gtiles') Object.assign(S.tiles, m.states);
    };
    ws.onerror = rej;
  });
}
const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100); } return false; };
const count = (S, id) => S.char.inv.filter((i) => i.id === id).reduce((a, i) => a + (i.q || 1), 0);
const tileOf = (x, z) => Math.floor(x / 256) + '_' + Math.floor(z / 256);
async function answer(S, m) { S.res.length = 0; S.send(m); await until(() => S.res.length > 0, 4000); return S.res[0] || {}; }
// keep a player in the world at a position (the server unloads tiles nobody reports from)
function keep(S, p) { S.at = p; S.timer = setInterval(() => S.send({ t: 'pos', x: S.at.x, y: S.at.y, z: S.at.z, yaw: 0, pitch: 0, cr: false, lt: '', car: false }), 100); }
async function walk(S, x, z) { const p = S.at; for (;;) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d < 0.01) break; const k = Math.min(1, 0.45 / d); S.at = { ...p, x: p.x + dx * k, z: p.z + dz * k }; Object.assign(p, S.at); await wait(110); } }

const sp = (() => { const s = JSON.parse(fsMeta.readFileSync(new URL('../public/world/meta.json', import.meta.url))).spawns.find((q) => q.name === 'City Centre'); return { x: s.x, y: s.y, z: s.z }; })();   // City Centre spawn (public/world/meta.json: follows the terrain)
const tag = Date.now().toString(36).slice(-5);
const sa = await acct('bld_a' + tag), sb = await acct('bld_b' + tag);
let A = await connect(sa.token); const B = await connect(sb.token);
A.send({ t: 'spawn', ...sp, occ: 'builder' }); B.send({ t: 'spawn', x: sp.x + 3, y: sp.y, z: sp.z, occ: 'unemployed' });
await until(() => A.char && B.char);
keep(A, { ...sp }); keep(B, { x: sp.x + 3, y: sp.y, z: sp.z });
await wait(2500);                                            // tiles load on the server
// where the frame goes: an edge of the world grid ~2 m in front of A (the first one the server would accept)
const ci = Math.floor(sp.x / 1.5), cj = Math.floor(sp.z / 1.5);
const placeMsg = (k, i, j, a) => ({ t: 'build', op: 'place', k, g: '', i, j, a, y: sp.y });

// 1. refusals
let r = await answer(A, placeMsg('frame', ci, cj + 2, 0));
check('refused without planks', !r.ok && /planks/.test(r.why || ''), r.why);
B.send({ t: 'build', op: 'give', id: 'plank', q: 6 }); B.send({ t: 'build', op: 'give', id: 'nails', q: 10 }); await until(() => count(B, 'plank') >= 6);
r = await answer(B, { ...placeMsg('frame', ci, cj + 2, 0) });
check('refused without a hammer', !r.ok && /Hammer/i.test(r.why || ''), r.why);
for (const [id, q] of [['plank', 40], ['nails', 80], ['saw', 1]]) A.send({ t: 'build', op: 'give', id, q });
await until(() => count(A, 'plank') >= 40 && count(A, 'saw') >= 1);
check('test materials given (GAME_TEST_GIVE=1 on the server)', count(A, 'plank') >= 40, { planks: count(A, 'plank') });
for (let k = 0; k < 90; k++) { const q = await answer(A, placeMsg('wall', ci, cj + 2, 0)); if (q.why !== 'Too far away.') break; await wait(1000); }   // the server generates and loads the tiles
r = await answer(A, placeMsg('wall', ci, cj + 2, 0));
check('a wall needs a frame first', !r.ok && /frame/.test(r.why || ''), r.why);
r = await answer(A, placeMsg('frame', ci + 40, cj, 0));
check('refused far away', !r.ok && /far/.test(r.why || ''), r.why);
// find an edge the server accepts: with no action started the only refusal left is the timer
let edge = null;
for (const [di, dj, a] of [[0, 2, 0], [0, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 2, 0], [-1, 2, 0], [0, 3, 0], [0, -2, 0], [2, 0, 1], [-2, 0, 1]]) {
  r = await answer(A, placeMsg('frame', ci + di, cj + dj, a));
  if (/stopped working/.test(r.why || '')) { edge = [ci + di, cj + dj, a]; break; }
  console.log('     edge', di, dj, a, r.why);
}
check('found a free edge (refused only for the missing action timer)', !!edge, edge);
if (!edge) { console.log(`${fails} FAILED`); process.exit(1); }
const [ei, ej, ea] = edge;
// 2. a frame (timed), then a wall on it
const planks0 = count(A, 'plank'), nails0 = count(A, 'nails');
A.send({ t: 'build', op: 'start', what: 'place:frame' }); await wait(1000);
r = await answer(A, placeMsg('frame', ei, ej, ea));
check('refused when finished too early', !r.ok && /stopped/.test(r.why || ''), r.why);
A.send({ t: 'build', op: 'start', what: 'place:frame' }); await wait(5 * (1 - 0.15) * 1000);
r = await answer(A, placeMsg('frame', ei, ej, ea));
check('wall frame built', r.ok && /^pb/.test(r.id || ''), r);
await until(() => count(A, 'plank') === planks0 - 2);
check('frame cost 2 planks, 4 nails', count(A, 'plank') === planks0 - 2 && count(A, 'nails') === nails0 - 4, { planks: count(A, 'plank'), nails: count(A, 'nails') });
A.send({ t: 'build', op: 'start', what: 'place:wall' }); await wait(6 * 0.85 * 1000);
r = await answer(A, placeMsg('wall', ei, ej, ea));
check('wooden wall built on the frame', r.ok, r);
const wallId = r.id;
await until(() => B.events.some((e) => e.t === 'bp' && e.s === wallId));
const ev = B.events.find((e) => e.t === 'bp' && e.s === wallId), bx = B.events.find((e) => e.t === 'bx');
check('the second player is told about the wall (and the frame going)', ev && ev.b.k === 'wall' && !!bx, ev && ev.b);
const wall = ev.b, wt = tileOf(wall.x + wall.ux * 0.75, wall.z + wall.uz * 0.75);
B.send({ t: 'gsub', tiles: [wt] }); await until(() => B.tiles[wt]);
check('the wall is in the tile state for players subscribing later', B.tiles[wt] && B.tiles[wt].b && B.tiles[wt].b[wallId] && B.tiles[wt].b[wallId].k === 'wall');
r = await answer(A, placeMsg('frame', ei, ej, ea));
check('the edge is taken now', !r.ok && /already/.test(r.why || ''), r.why);
// 3. collision: walk up to the wall and try to step through it
const mx = wall.x + wall.ux * 0.75, mz = wall.z + wall.uz * 0.75, nx = -wall.uz, nz = wall.ux;
const side = Math.sign((A.at.x - mx) * nx + (A.at.z - mz) * nz) || 1;
await walk(A, mx + nx * 0.55 * side, mz + nz * 0.55 * side); await wait(400);
A.fixes.length = 0;
clearInterval(A.timer); A.send({ t: 'pos', x: mx - nx * 0.55 * side, y: sp.y, z: mz - nz * 0.55 * side, yaw: 0, pitch: 0, cr: false, lt: '', car: false });
await until(() => A.fixes.length > 0, 2000);
check('a move through the wall is sent back (fix)', A.fixes.length > 0, A.fixes[0]);
const back = A.fixes[0] || A.at; keep(A, { x: back.x, y: back.y, z: back.z });
// 4. a built door opens and blocks only when closed (on a second frame next to the wall)
let di2 = null, rd = {};
for (const e of ea === 0 ? [[ei + 1, ej, 0], [ei - 1, ej, 0], [ei, ej, 1], [ei + 1, ej, 1], [ei, ej - 1, 1]] : [[ei, ej + 1, 1], [ei, ej - 1, 1], [ei, ej, 0], [ei, ej + 1, 0], [ei - 1, ej, 0]]) {
  r = await answer(A, placeMsg('frame', ...e)); if (/stopped working/.test(r.why || '')) { di2 = e; break; }
  console.log('     door edge', e, r.why);
}
if (di2) {
  A.send({ t: 'build', op: 'start', what: 'place:frame' }); await wait(4300);
  r = await answer(A, placeMsg('frame', ...di2));
  A.send({ t: 'build', op: 'start', what: 'place:door' }); await wait(9 * 0.85 * 1000);
  rd = await answer(A, placeMsg('door', ...di2));
}
check('a doorway with a door on a second frame', r.ok && rd.ok, [r.why, rd.why]);
const doorId = rd.id;
if (doorId) {
  A.events.length = 0; A.send({ t: 'build', op: 'door', id: doorId, open: true });
  await until(() => A.events.some((e) => e.t === 'bp' && e.s === doorId && e.b.open));
  check('the door opens (event to players near)', A.events.some((e) => e.t === 'bp' && e.s === doorId && e.b.open));
}
// 4b. a plank roof on the wall top next to the wall, a plank barricade: a plank off, repaired, the rest off
const roofCells = ea === 1 ? [[ei - 1, ej], [ei, ej]] : [[ei, ej - 1], [ei, ej]];
let roofAt = null;
for (const [i, j] of roofCells) { r = await answer(A, { t: 'build', op: 'place', k: 'roof', g: '', i, j, a: 0, y: sp.y + 3 }); if (/stopped working/.test(r.why || '')) { roofAt = [i, j]; break; } console.log('     roof cell', i, j, r.why); }
if (roofAt) { A.send({ t: 'build', op: 'start', what: 'place:roof' }); await wait(6 * 0.85 * 1000); r = await answer(A, { t: 'build', op: 'place', k: 'roof', g: '', i: roofAt[0], j: roofAt[1], a: 0, y: sp.y + 3 }); }
check('a plank roof on the wall top', roofAt && r.ok, [roofAt, r.why]);
r = await answer(A, { t: 'build', op: 'place', k: 'roof', g: '', i: ci + 3, j: cj - 3, a: 0, y: sp.y + 3 });
check('a roof with no wall under it is refused', !r.ok && /walls under it|far|way/.test(r.why || ''), r.why);
let barId = null;
for (const e of [[ci - 2, cj, 1], [ci + 2, cj, 1], [ci, cj - 2, 0], [ci - 1, cj + 1, 0], [ci + 1, cj - 1, 0], [ci - 2, cj - 1, 1]]) {
  r = await answer(A, placeMsg('barrier', ...e)); if (!/stopped working/.test(r.why || '')) { console.log('     barrier edge', e, r.why); continue; }
  A.send({ t: 'build', op: 'start', what: 'place:barrier' }); await wait(5 * 0.85 * 1000); r = await answer(A, placeMsg('barrier', ...e)); barId = r.ok ? r.id : null; break;
}
check('a plank barricade', !!barId, r.why);
if (barId) {
  r = await answer(A, { t: 'build', op: 'repair', id: barId });
  check('repair refused when it is sound', !r.ok && /good repair/.test(r.why || ''), r.why);
  const p0 = count(A, 'plank');
  A.send({ t: 'build', op: 'start', what: 'unbar:' + barId }); await wait(2300);
  r = await answer(A, { t: 'build', op: 'unbar', id: barId }); await until(() => count(A, 'plank') === p0 + 1);
  const ev2 = A.events.filter((e) => e.t === 'bp' && e.s === barId).pop();
  check('a plank pried off the barricade (plank back, 2 left, weaker)', r.ok && count(A, 'plank') === p0 + 1 && ev2 && ev2.b.n === 2 && ev2.b.hp < 120, ev2 && ev2.b);
  A.send({ t: 'build', op: 'start', what: 'repair:' + barId }); await wait(4 * 0.85 * 1000);
  r = await answer(A, { t: 'build', op: 'repair', id: barId }); await wait(300);
  const ev3 = A.events.filter((e) => e.t === 'bp' && e.s === barId).pop();
  check('repaired with a plank and 2 nails', r.ok && ev3 && ev3.b.hp === 120, [r.why, ev3 && ev3.b.hp]);
  for (let k = 0; k < 2; k++) { A.send({ t: 'build', op: 'start', what: 'unbar:' + barId }); await wait(2300); r = await answer(A, { t: 'build', op: 'unbar', id: barId }); }
  await until(() => A.events.some((e) => e.t === 'bx' && e.s === barId));
  check('the last plank off takes the barricade down', A.events.some((e) => e.t === 'bx' && e.s === barId));
}
// 5. restart
if (process.env.RESTART) {
  clearInterval(A.timer); clearInterval(B.timer); A.ws.close(); B.ws.close();
  execSync(process.env.RESTART, { stdio: 'inherit' }); await wait(2500);
  A = await connect(sa.token); keep(A, { ...A.at }); A.send({ t: 'gsub', tiles: [wt] });
  await until(() => A.tiles[wt], 15000);
  const b = A.tiles[wt] && A.tiles[wt].b;
  check('built pieces kept across a server restart', b && b[wallId] && b[wallId].k === 'wall' && (!doorId || (b[doorId] && b[doorId].open)), b && Object.values(b).map((p) => p.k));
  await wait(1500);
} else console.log('skip restart check (set RESTART)');
// 6. dismantle the wall: half the planks (its frame's too) and a few nails back
await until(() => A.char);
const p1 = count(A, 'plank'), n1 = count(A, 'nails');
r = await answer(A, { t: 'build', op: 'dismantle', id: wallId });
check('dismantle refused without the action timer', !r.ok, r.why);
A.send({ t: 'build', op: 'start', what: 'dismantle:' + wallId }); await wait(4 * 0.85 * 1000);
r = await answer(A, { t: 'build', op: 'dismantle', id: wallId });
await until(() => count(A, 'plank') > p1);
check('dismantled: 3 planks and 3 nails back', r.ok && count(A, 'plank') === p1 + 3 && count(A, 'nails') === n1 + 3, { ok: r.ok, why: r.why, planks: count(A, 'plank') - p1, nails: count(A, 'nails') - n1 });
// 7. knocking down needs a sledgehammer (the browser pass knocks a real wall down)
r = await answer(A, { t: 'build', op: 'knock', tile: wt, pid: 'x:w0:0:0:0' });
check('knocking down refused without a sledgehammer', !r.ok && /sledgehammer/i.test(r.why || ''), r.why);
A.send({ t: 'build', op: 'give', id: 'sledgehammer', q: 1 }); await until(() => count(A, 'sledgehammer') > 0);
r = await answer(A, { t: 'build', op: 'knock', tile: wt, pid: 'nope:w0:0:0:0' });
check('an unknown wall piece is refused', !r.ok && /no wall/.test(r.why || ''), r.why);
clearInterval(A.timer); clearInterval(B.timer); A.ws.close(); B.ws.close();
console.log(fails ? `protocol: ${fails} FAILED` : 'protocol: all passed');

// ------------------------------------------------------------------------------------------------ browser pass
if (out) {
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
  async function knockIt(site) {
    const g = window.__game, P = g.player, B = g.build, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tg = P.target, seen = tg && tg.pid === site.id;
    B.lastWhy = undefined; B.knock({ pid: site.id, tile: site.tile }); await sleep(300); const acting = !!P.action;
    while (P.action) await sleep(200);
    for (let k = 0; k < 40 && B.lastWhy === undefined; k++) await sleep(100);
    await sleep(1500);
    const t = g.state.tiles[site.tile]; return { seen, target: tg && tg.type, acting, why: B.lastWhy, gone: !!(t && t.p && t.p[site.id] === 0), state: !!(g.world.city.tileState(site.tile).gone || {})[site.id] };
  };  const errs = [];
  const open = async (query) => {
    const s = await acct('bldp' + Date.now().toString(36).slice(-6)); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
    await p.goto(`${base}/index.html?${query}`);
    await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
    await p.evaluate(() => { const g = window.__game; g.ui.locked = () => true; });
    await p.evaluate(`window.__knockIt = ${knockIt.toString()}; import('/src/build.js').then((m) => { window.__stairKey = m.stairKey; })`); await wait(300);
    return p;
  };
  const shot = async (p, name) => { await wait(500); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 84 }); };
  const page = await open('auto=1&spawn=0&occ=builder&time=11');
  await wait(4000);
  await page.evaluate(() => { const g = window.__game; for (const [id, q] of [['plank', 60], ['nails', 120], ['saw', 1], ['sledgehammer', 1]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
  await page.waitForFunction(() => window.__game.player.count('plank') >= 60, { timeout: 10000 });
  // build each piece through the client: aim around until the preview is green, then click (the real place path)
  const R = await page.evaluate(async () => {
    const g = window.__game, B = g.build, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    const tryBuild = async (kind, rot, yaws, pitch = -38) => {
      B.mode = { kind, rot }; B.rot = rot; const tried = [];
      for (const yd of yaws) {
        P.yaw = yd * Math.PI / 180; P.pitch = pitch * Math.PI / 180; await sleep(250);
        const p = B.aim(kind, rot), why = B.check(p);
        if (why) continue;
        const n0 = [...B.tiles.values()].reduce((a, m) => a + m.size, 0);
        B.lastWhy = undefined; g.input.mpressed.add(0); await sleep(150);
        while (P.action) await sleep(200);
        for (let k = 0; k < 40 && B.lastWhy === undefined; k++) await sleep(100);
        await sleep(300);
        const kinds = [...B.tiles.values()].flatMap((m) => [...m.values()].map((r) => r.p.k));
        if (B.lastWhy === '' && kinds.includes(kind)) return { ok: true, at: [p.i, p.j, p.a, +p.y.toFixed(2)], g: p.g, yaw: yd };
        tried.push(B.lastWhy);
      }
      return { ok: false, why: B.check(B.aim(kind, rot)), tried };
    };
    const yaws = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
    out.frame = await tryBuild('frame', 0, yaws);
    if (out.frame.ok) { const y0 = out.frame.yaw; out.wall = await tryBuild('wall', 0, [y0]); out.frame2 = await tryBuild('frame', 1, yaws); if (out.frame2.ok) out.window = await tryBuild('window', 1, [out.frame2.yaw]); }
    out.floor = await tryBuild('floor', 0, yaws, -50);
    out.barrier = await tryBuild('barrier', 1, yaws);
    out.stairs = await tryBuild('stairs', 2, yaws, -30);
    B.mode = null; B.hideGhost();
    out.pieces = [...B.tiles.values()].flatMap((m) => [...m.values()].map((r) => r.p.k));
    return out;
  });
  check('browser: frame, wall, window, floor, barricade, stairs built through the client', ['frame', 'wall', 'window', 'floor', 'barrier', 'stairs'].every((k) => R[k] && R[k].ok), R);
  // look at what was built; a green and a red preview
  await page.evaluate(() => { const g = window.__game, P = g.player; P.yaw += Math.PI; });
  await page.evaluate(async () => { const g = window.__game, P = g.player; P.pitch = -0.2; });
  await shot(page, 'build_pieces_a');
  await page.evaluate(() => { const g = window.__game, P = g.player; P.yaw += Math.PI * 0.5; });
  await shot(page, 'build_pieces_b');
  await page.evaluate(() => { const g = window.__game, B = g.build, P = g.player; B.mode = { kind: 'frame', rot: 0 }; P.pitch = -0.6; });
  await shot(page, 'build_preview_a');
  await page.evaluate(() => { const g = window.__game, B = g.build, P = g.player; B.mode = { kind: 'stairs', rot: 1 }; P.yaw += Math.PI * 0.5; });
  await shot(page, 'build_preview_b');
  await page.evaluate(() => { const g = window.__game; g.build.mode = null; g.build.hideGhost(); g.build.openMenu(); });
  await shot(page, 'build_menu');
  // a city wall piece near the player: plain wall (no door / window), ground level, free ground outside
  const cand = await page.evaluate(() => {
    const g = window.__game, W = g.world, P = g.player, keys = new Set();
    for (const t of W.nearTiles) { for (const d of t.nd.doors) keys.add(d.id.replace(/b$/, '')); for (const w of t.nd.wins) keys.add(w.id); }
    let best = null;
    for (const t of W.nearTiles) for (const s of t.segs) {
      if (!s.pid || s.pid.startsWith('pb') || s.type !== 0 || s.block !== 7 || Math.hypot(s.x1 - s.x0, s.z1 - s.z0) < 1.3) continue;
      const i = s.pid.indexOf(':w'), key = s.pid.slice(0, i) + ':' + s.pid.slice(i + 2); if (keys.has(key)) continue;
      const mx = (s.x0 + s.x1) / 2, mz = (s.z0 + s.z1) / 2, d = Math.hypot(mx - P.pos.x, mz - P.pos.z); if (d > 120 || (best && d > best.d)) continue;
      const ex = s.x1 - s.x0, ez = s.z1 - s.z0, l = Math.hypot(ex, ez), nx = -ez / l, nz = ex / l;
      for (const sg of [1, -1]) {
        const x = mx + nx * 0.95 * sg, z = mz + nz * 0.95 * sg, fy = W.floorAt(x, z, s.y0 + 0.3), gr = W.city.ground(x, z);
        if (fy === null || Math.abs(fy - s.y0) > 0.3 || gr === null || Math.abs(gr - fy) > 0.3 || W.buildingAt(x, z) || !W.col.free(x, z, 0.4, fy)) continue;
        best = { d, pid: s.pid, tile: t.key, x, z, yaw: Math.atan2(-(mx - x), -(mz - z)) * 180 / Math.PI, mx, mz, y: s.y0 }; break;
      }
    }
    return best;
  });
  check('browser: found a plain city wall to knock down', !!cand, cand);
  if (cand) {
    const p2 = await open(`auto=1&occ=builder&x=${cand.x.toFixed(2)}&z=${cand.z.toFixed(2)}&yaw=${cand.yaw.toFixed(1)}&pitch=-2&time=11`);
    await wait(4000);
    await p2.evaluate(() => window.__game.mp.send({ t: 'build', op: 'give', id: 'sledgehammer', q: 1 }));
    await p2.waitForFunction(() => window.__game.player.has('sledgehammer'), { timeout: 10000 });
    await wait(600);
    const before = await p2.evaluate((c) => { const g = window.__game, P = g.player, tg = P.target; return { target: tg && tg.type, pid: tg && tg.pid, want: c.pid, prompt: g.promptHtml, segs: g.world.gtiles.get(c.tile).segs.filter((s) => s.pid === c.pid).length }; }, cand);
    await shot(p2, 'knock_before');
    const K = await p2.evaluate(async (c) => {
      const g = window.__game, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const tg = P.target && P.target.type === 'cwall' ? P.target : { type: 'cwall', build: true, pid: c.pid, tile: c.tile, title: 'Wall' };
      g.build.knock(tg); await sleep(300); const acting = !!P.action;
      while (P.action) await sleep(200);
      for (let k = 0; k < 40 && g.world.gtiles.get(c.tile).segs.some((s) => s.pid === c.pid); k++) await sleep(100);
      return { acting, pid: tg.pid, segsLeft: g.world.gtiles.get(c.tile).segs.filter((s) => s.pid === tg.pid).length, bricks: P.count('brick') };
    }, cand);
    check('browser: the wall piece under the crosshair is offered with a sledgehammer', before.target === 'cwall', before);
    check('browser: knocked down: collision gone, bricks in the bag', K.acting && K.segsLeft === 0 && K.bricks >= 2, K);
    await p2.evaluate(() => { const P = window.__game.player; P.pitch = -0.1; });
    await shot(p2, 'knock_after');
    // the server agrees: walk through the gap
    const thru = await p2.evaluate(async (c) => {
      const g = window.__game, P = g.player, mp = g.mp, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const f0 = mp.fixes || 0;
      const dx = c.mx - P.pos.x, dz = c.mz - P.pos.z; for (let k = 1; k <= 8; k++) { P.pos.x = c.x + dx * k / 4; P.pos.z = c.z + dz * k / 4; await sleep(140); }
      await sleep(600); return { fixes: (mp.fixes || 0) - f0, at: [+P.pos.x.toFixed(2), +P.pos.z.toFixed(2)] };
    }, cand);
    check('browser: the server lets the player walk through the gap', thru.fixes === 0, thru);
    await p2.close();
  }
  // taking a building apart: a ceiling, a stair flight, a piece of furniture, the roof; repairing a bashed door
  const sites = await page.evaluate(() => {
    const g = window.__game, W = g.world, P = g.player, B = g.build, out = {};
    const free = (x, z, y) => W.col.free(x, z, 0.4, y) && Math.abs((W.floorAt(x, z, y + 0.3) ?? -99) - y) < 0.1;
    const near = (a) => a.sort((p, q) => p.d - q.d)[0] || null;
    const ceil = [], stair = [], furn = [], roof = [], door = [];
    for (const t of W.nearTiles) {
      for (const b of t.nd.buildings) {
        const d = Math.hypot(b.cx - P.pos.x, b.cz - P.pos.z); if (d > 150) continue;
        const L = b.levels, gy = W.floorAt(b.cx, b.cz, null);
        const k0 = L.findIndex((l) => Math.abs(l[0] - (L.find((q) => q[0] > -50) || L[0])[0]) < 0.01);
        for (let j = 1; j < b.nz - 1 && ceil.length < 40; j++) for (let i = 1; i < b.nx - 1; i++) {
          if (!b.mask[i + j * b.nx] || L.length < 2) continue;
          const [x, z] = W.fromCell(b, i + 0.5, j + 0.5), y0 = W.floorAt(x, z, null); if (y0 === null) continue;
          const k = L.findIndex((l) => Math.abs(l[0] - y0) < 0.12); if (k < 0 || k + 1 >= L.length) continue;
          const y1 = L[k + 1][0], h = W.surf.top(x, z, y1 + 0.05, 0); if (h < y1 - 0.06 || !free(x, z, y0)) continue;
          if (W.col.query(x - 1.5, z - 1.5, x + 1.5, z + 1.5).some((q) => q.type === 3 && Math.abs(q.y0 - y1) < 0.3 && Math.hypot((q.x0 + q.x1) / 2 - x, (q.z0 + q.z1) / 2 - z) < 1.1)) continue;
          ceil.push({ d, x, z, y: y0, id: `${b.id}:f${k + 1}:${i}:${j}`, tile: t.key, y1 });
        }
        if (L.length === 1 || (L.length === 2 && L[0][0] < L[1][0] - 1 && gy !== null && Math.abs(gy - L[1][0]) < 0.3)) {
          const top = L[L.length - 1][0];
          for (let j = 1; j < b.nz - 1; j++) for (let i = 1; i < b.nx - 1; i++) { if (!b.mask[i + j * b.nx]) continue; const [x, z] = W.fromCell(b, i + 0.5, j + 0.5); if (free(x, z, top) && W.buildingAt(x, z) === b) { roof.push({ d, x, z, y: top, id: b.id + ':roof', tile: t.key }); i = b.nx; j = b.nz; } }
        }
      }
      for (const s of t.surfs) {
        if (!(s.gx || s.gz)) continue; const b = W.buildingAt(s.cx, s.cz); if (!b) continue; const key = window.__stairKey(b, s); if (!key) continue;
        const gl = Math.hypot(s.gx, s.gz), run = Math.abs(s.gx * s.ux + s.gz * s.uz) < 0.5 * gl ? s.hz : s.hx, fx = s.cx - s.gx / gl * (run + 1.0), fz = s.cz - s.gz / gl * (run + 1.0), fy = s.y - gl * run;
        if (free(fx, fz, fy) && W.buildingAt(fx, fz) === b) stair.push({ d: Math.hypot(fx - P.pos.x, fz - P.pos.z), x: fx, z: fz, y: fy, id: b.id + ':' + key, tile: t.key, cx: s.cx, cz: s.cz });
      }
      const cont = new Set(t.furn.map((f) => f.id));
      for (const s of t.segs) {
        if (s.type !== 3 || !s.pid || cont.has(s.pid)) continue; const mx = (s.x0 + s.x1) / 2, mz = (s.z0 + s.z1) / 2;
        for (const a of [0, 1.57, 3.14, 4.71]) { const x = mx + Math.cos(a) * (s.r + 0.9), z = mz + Math.sin(a) * (s.r + 0.9); if (free(x, z, s.y0)) { furn.push({ d: Math.hypot(mx - P.pos.x, mz - P.pos.z), x, z, y: s.y0, id: s.pid, tile: t.key, mx, mz }); break; } }
      }
      t.nd.doors.forEach((dd, i) => { if (dd.broken || dd.kind !== 0 || dd.bars) return; for (const sg of [1, -1]) { const x = dd.cx + dd.nx * 1.1 * sg, z = dd.cz + dd.nz * 1.1 * sg; if (free(x, z, dd.y)) { door.push({ d: Math.hypot(dd.cx - P.pos.x, dd.cz - P.pos.z), x, z, y: dd.y, i, tile: t.key, cx: dd.cx, cz: dd.cz, hp: dd.hp }); break; } } });
    }
    return { ceil: near(ceil), stair: near(stair), furn: near(furn), roof: near(roof), door: near(door) };
  });
  console.log('     sites', JSON.stringify(Object.fromEntries(Object.entries(sites).map(([k, v]) => [k, v && v.id || (v && v.i)]))));
  const yawTo = (s, tx, tz) => (Math.atan2(-(tx - s.x), -(tz - s.z)) * 180 / Math.PI).toFixed(1);
  const work = async (site, pitch, tx, tz, fn, name) => {
    const pg = await open(`auto=1&occ=builder&x=${site.x.toFixed(2)}&z=${site.z.toFixed(2)}&yaw=${yawTo(site, tx, tz)}&pitch=${pitch}&time=11`);
    await wait(4000);
    await pg.evaluate(() => { const g = window.__game; for (const [id, q] of [['sledgehammer', 1], ['plank', 10], ['nails', 20]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
    await pg.waitForFunction(() => window.__game.player.has('sledgehammer') && window.__game.player.count('plank') >= 10, { timeout: 10000 });
    await wait(800);
    const res = await pg.evaluate(fn, site);
    await shot(pg, name); await pg.close(); return res;
  };

  if (sites.ceil) {
    const R2 = await work(sites.ceil, 75, sites.ceil.x, sites.ceil.z + 0.01, async (site) => {
      const r = await window.__knockIt(site); const W = window.__game.world; r.hole = W.surf.top(site.x, site.z, site.y1 + 0.05, 0) < site.y1 - 0.06; return r;
    }, 'demo_ceiling');
    check('browser: a ceiling cell broken through from below (floor surface gone, left out of the drawing)', R2.gone && R2.hole && R2.state, R2);
  } else check('browser: found a ceiling to break', false);
  if (sites.stair) {
    const R3 = await work(sites.stair, -40, sites.stair.cx, sites.stair.cz, async (site) => {
      const r = await window.__knockIt(site); const W = window.__game.world, t = W.gtiles.get(site.tile); r.rampLeft = t.surfs.some((s) => (s.gx || s.gz) && Math.hypot(s.cx - site.cx, s.cz - site.cz) < 0.2 && Math.abs(s.y - site.y - 1.5) < 1); return r;
    }, 'demo_stairs');
    check('browser: a stair flight offered and knocked down (ramp gone)', R3.target === 'cstair' && R3.gone && !R3.rampLeft, R3);
  } else check('browser: found stairs to knock down', false);
  if (sites.furn) {
    const R4 = await work(sites.furn, -25, sites.furn.mx, sites.furn.mz, async (site) => {
      const r = await window.__knockIt(site); const W = window.__game.world; r.segLeft = W.gtiles.get(site.tile).segs.some((s) => s.pid === site.id); return r;
    }, 'demo_furniture');
    check('browser: furniture dismantled (collision gone, left out of the drawing)', R4.gone && !R4.segLeft && R4.state, R4);
  } else check('browser: found furniture to dismantle', false);
  if (sites.door) {
    const R5 = await work(sites.door, -5, sites.door.cx, sites.door.cz, async (site) => {
      const g = window.__game, B = g.build, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), d = () => g.world.gtiles.get(site.tile).nd.doors[site.i];
      const rep = async () => { B.lastWhy = undefined; B.repair({ tile: site.tile, kind: 'door', i: site.i }); await sleep(300); while (g.player.action) await sleep(200); for (let k = 0; k < 30 && B.lastWhy === undefined; k++) await sleep(100); return B.lastWhy; };
      const sound = await rep();
      g.mp.send({ t: 'bash', tile: site.tile, kind: 'door', i: site.i, dmg: 20 }); await sleep(800);
      const offered = g.actionsFor({ type: 'door', t: g.world.gtiles.get(site.tile), i: site.i, o: d() }).map((a) => a[0]);
      const why = await rep(); await sleep(500);
      return { sound, offered, why, hp: d().hp };
    }, 'repair_door');
    check('browser: a sound door needs no repair; bashed, it is repaired', /good repair/.test(R5.sound || '') && R5.why === '' && R5.hp === 90 && R5.offered.some((a) => /Repair door/.test(a)), R5);
  } else check('browser: found a door to repair', false);
  if (sites.roof) {
    const R6 = await work(sites.roof, 80, sites.roof.x, sites.roof.z + 0.01, async (site) => window.__knockIt(site), 'demo_roof');
    check('browser: the roof torn down from the top floor', R6.gone && R6.state, R6);
  } else check('browser: found a roof to tear down', false);
  {
  }
  for (const e of errs.slice(0, 8)) console.log('ERR', e);
  check('browser: no page errors', errs.length === 0, errs.length);
  await browser.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
