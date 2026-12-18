// Building in the metro (server/game/metrobuild.go, public/src/build.js; HANDOFF 13i): walls across a tunnel, a barricaded platform.
//   PORT=8096 GEN=2 TESTDIR=data/test_m tools/testserver.sh --build --fresh       (GAME_TEST_GIVE=1: the test hands itself materials)
//   node tools/metrobuildtest.mjs http://localhost:8096 [shotdir]
// Protocol: a player put underground (a fresh character spawns where it says) builds frames and walls across both cells of a
// twin tunnel near Xalqlar do'stligi (m06); refused in the rock, on the world grid underground, through a wall into the open;
// walking through is sent back. Another closes the platform with a row of frames + walls across it and barricades along its edge.
// Then a stair well barricaded across the steps (none along them), a parked train refusing every piece, an elevated station's
// platform barricaded on its own grid.
// Browser (with a shot dir): the client's own aim and check build more pieces in the tunnel, on the platform, on the steps and
// on the elevated platform, refuse them in a train; the station roof keeps the rain off; screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] || 'http://localhost:8096', out = process.argv[3] || null;
if (out) fs.mkdirSync(out, { recursive: true });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = console.log, warn = console.warn;
const { generate } = await import('./gamegen.mjs'); console.log = log; console.warn = warn;   // (gamegen sends its log to stderr)
const ws0 = base.replace(/^http/, 'ws');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
function connect(token) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${ws0}/ws?token=${encodeURIComponent(token)}&mode=game`);
    const S = { ws, char: null, res: [], fixes: [], send: (m) => ws.readyState === 1 && ws.send(JSON.stringify(m)) };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;          // binary zombie / player updates (server/zsnap.go): not needed here
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') { S.char = m.char; res(S); }
      if (m.t === 'char') S.char = m.c;
      if (m.t === 'bres') S.res.push(m);
      if (m.t === 'fix') S.fixes.push(m);
    };
    ws.onerror = rej;
  });
}
const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100); } return false; };
const count = (S, id) => S.char.inv.filter((i) => i.id === id).reduce((a, i) => a + (i.q || 1), 0);
async function answer(S, m) { S.res.length = 0; S.send(m); await until(() => S.res.length > 0, 4000); return S.res[0] || {}; }
function keep(S, p) { S.at = { ...p }; S.timer = setInterval(() => S.send({ t: 'pos', x: S.at.x, y: S.at.y, z: S.at.z, yaw: 0, pitch: 0, cr: false, lt: '', car: false }), 100); }
async function walk(S, x, z, y = S.at.y) { for (;;) { const dx = x - S.at.x, dz = z - S.at.z, d = Math.hypot(dx, dz); if (d < 0.01) break; const k = Math.min(1, 0.4 / d); S.at = { x: S.at.x + dx * k, y, z: S.at.z + dz * k }; await wait(110); } }
const r2 = (v) => Math.round(v * 100) / 100;
const TIME = { frame: 5, wall: 6, door: 9, barrier: 5, floor: 5 }, CARP = 3;          // build.go PieceDefs, the builder's carpentry
// a place the server takes: everything checked but the action timer ("You stopped working.")
const probe = async (S, m) => { const r = await answer(S, { t: 'build', op: 'place', ...m }); return r.why === 'You stopped working.' ? '' : r.why; };
async function build(S, m) {
  S.send({ t: 'build', op: 'start', what: 'place:' + m.k }); await wait(TIME[m.k] * (1 - CARP * 0.05) * 1000 + 300);
  const r = await answer(S, { t: 'build', op: 'place', ...m }); return r.ok ? '' : r.why || 'no answer';
}
async function player(name, at) {
  const a = await acct(name + Date.now().toString(36).slice(-5)), S = await connect(a.token);
  S.send({ t: 'spawn', ...at, occ: 'builder' }); await until(() => S.char);
  keep(S, at); await wait(1500);
  for (const [id, q] of [['plank', 80], ['nails', 160], ['saw', 1]]) S.send({ t: 'build', op: 'give', id, q });
  await until(() => count(S, 'plank') >= 80);
  return S;
}

// ------------------------------------------------------------------------------------------------ the metro rooms used
const D = generate(-12, -1, 1), room = (id) => D.spaces.find((s) => s.id === id);
const at = (sp, a, l) => [sp.x + sp.ux * a - sp.uz * l, sp.z + sp.uz * a + sp.ux * l];
const T = room('mt:t0.2645'), H = room('mt:sm06');
check('the tile has metro rooms: tunnel segments and the station', !!(T && H), { rooms: D.spaces.length });
const bed = (a) => T.y0 + 0.05 + T.gy * a, walkway = (a) => bed(a) + 1.28;
const yp = -23.517 + 1.1;                                                   // m06: rail top + platform height

// ------------------------------------------------------------------------------------------------ 1. across the tunnel
const [ax, az] = at(T, 0.2, 2.7), A = await player('mtA', { x: ax, y: r2(bed(0.2)), z: az });
const [bx, bz] = at(T, 0.2, -2.7), B = await player('mtB', { x: bx, y: r2(bed(0.2)), z: bz });
for (let k = 0; k < 90; k++) { const w = await probe(A, { k: 'frame', g: T.id, i: 1, j: 1, a: 1, y: r2(bed(1.5)) }); if (w !== 'Too far away.') break; await wait(1000); }   // tiles load on the server
const fr = (j, y) => ({ k: 'frame', g: T.id, i: 1, j, a: 1, y: r2(y) });
check('in the rock: refused', (await probe(A, { k: 'frame', g: T.id, i: 0, j: 4, a: 0, y: r2(bed(0.75)) })) === 'That would be inside the rock.');   // beyond the outer lining
check('along the central wall: refused', (await probe(A, { k: 'frame', g: T.id, i: 0, j: 0, a: 0, y: r2(bed(0.75)) })) === 'That would be inside the rock.');
const [wx, wz] = at(T, 1.5, 3); check('on the world grid underground: refused', /ground is in the way|in the way|rock/.test(await probe(A, { k: 'frame', g: '', i: Math.floor(wx / 1.5), j: Math.floor(wz / 1.5), a: 0, y: r2(bed(1.5)) })));
{ const w = await probe(A, { k: 'frame', g: T.id, i: 2, j: 1, a: 1, y: r2(bed(3)) }); check('past the segment end on its grid: refused', w === 'That would be inside the rock.', w); }
const tunnel = [[A, 1, bed(1.5)], [A, 2, bed(1.5)], [A, 0, walkway(1.5)], [B, -2, bed(1.5)], [B, -3, bed(1.5)], [B, -1, walkway(1.5)]];
for (const [S, j, y] of tunnel) {
  const w1 = await build(S, fr(j, y)), w2 = w1 ? 'no frame' : await build(S, { ...fr(j, y), k: 'wall' });
  check(`tunnel: frame + wall across, j ${j}`, !w1 && !w2, { frame: w1, wall: w2 });
}
check('the same place again: refused', (await probe(A, fr(1, bed(1.5)))) === 'Something is already built there.');
const f0 = A.fixes.length, [tx, tz] = at(T, 3.2, 2.7); await walk(A, tx, tz, r2(bed(3.2))); await wait(800);
check('walking through the wall is sent back', A.fixes.length > f0, { fixes: A.fixes.length - f0 });
clearInterval(A.timer); clearInterval(B.timer); A.ws.close(); B.ws.close();

// ------------------------------------------------------------------------------------------------ 2. a barricaded platform
const [cx, cz] = at(H, 12, 2), C = await player('mtC', { x: cx, y: yp, z: cz });
let row = null;
for (const i of [8, 10, 12, 14, 6, 16, 18, 4, -6, -8, -10]) {
  const [px, pz] = at(H, i * 1.5 - 0.8, 0); await walk(C, px, pz, yp); await wait(300);
  const why = [];
  for (const j of [-1, 0]) why.push(await probe(C, { k: 'frame', g: H.id, i, j, a: 1, y: yp }));
  if (why.every((w) => !w)) { row = i; break; }
  console.log('     row', i, why);
}
check('found a clear row across the platform', row !== null, row);
if (row !== null) {
  for (const [l, js] of [[-2, [-3, -2, -1]], [2, [0, 1, 2]]]) {
    const [px, pz] = at(H, row * 1.5 - 0.8, l); await walk(C, px, pz, yp); await wait(300);
    for (const j of js) {
      const m = { k: 'frame', g: H.id, i: row, j, a: 1, y: yp }, w1 = await build(C, m), w2 = w1 ? 'no frame' : await build(C, { ...m, k: 'wall' });
      check(`platform: frame + wall across, j ${j}`, !w1 && !w2, { frame: w1, wall: w2 });
    }
  }
  const [px, pz] = at(H, row * 1.5 - 2.5, 3); await walk(C, px, pz, yp); await wait(300);
  for (const i of [row - 3, row - 2, row - 1]) { const w = await build(C, { k: 'barrier', g: H.id, i, j: 3, a: 0, y: yp }); check(`platform: barricade along the edge, i ${i}`, !w, w); }
}
clearInterval(C.timer); C.ws.close();

// ------------------------------------------------------------------------------------------------ 3. a barricaded stair well
// m06's west flight (fam_metro.js flightSpace): a room of its own; a row of frames + walls across the steps half-way up, none along
// them, no floor on them; climbing through the row is sent back
const loaded = async (S, m) => { for (let k = 0; k < 90; k++) { if ((await probe(S, m)) !== 'Too far away.') return; await wait(1000); } };   // a new tile loads on the server
const floorOf = (D0, x, z, y) => { let best = null; for (const f of D0.surfs) { const dx = x - f.cx, dz = z - f.cz; if (Math.abs(dx * f.ux + dz * f.uz) > f.hx + 0.13 || Math.abs(-dx * f.uz + dz * f.ux) > f.hz + 0.13) continue; const h = f.y + dx * f.gx + dz * f.gz; if (h <= y + 0.3 && (best === null || h > best)) best = h; } return best; };
const FL = D.spaces.find((s) => s.id === H.id && s.fl && s.a1 < 0), stepY = (a) => r2(FL.y0 + 0.05 + FL.gy * a);
check('the station has its stair flights as rooms', !!FL && D.spaces.filter((s) => s.fl).length >= 2, FL && { a: [FL.a0, FL.a1], gy: FL.gy });
const SR = { k: 'frame', g: H.id, a: 1 }, srow = -29, sa = srow * 1.5;                 // the row at a -43.5, half-way up
let Fp = null;
if (FL) {
  const [fx, fz] = at(H, sa + 1.0, 0.4); Fp = await player('mtF', { x: fx, y: stepY(sa + 1.0), z: fz });
  for (const j of [-2, -1, 0, 1]) {
    const m = { ...SR, i: srow, j, y: stepY(sa) }, w1 = await build(Fp, m), w2 = w1 ? 'no frame' : await build(Fp, { ...m, k: j === 1 ? 'door' : 'wall' });
    check(`stairs: frame + ${j === 1 ? 'door' : 'wall'} across the steps, j ${j}`, !w1 && !w2, { frame: w1, wall: w2 });
  }
  { const w = await probe(Fp, { ...SR, k: 'frame', i: srow + 1, j: -1, a: 0, y: stepY(sa + 1.5) }); check('stairs: a wall along the steps refused', w === 'Walls on stairs go across them.', w); }
  { const w = await probe(Fp, { k: 'floor', g: H.id, i: srow + 1, j: -1, a: 0, y: stepY(sa + 2.25) }); check('stairs: a floor on the steps refused', w === 'Only walls go on stairs, across them.', w); }
  // climb: below the row nothing is in the way, through it the server sends the walker back
  const climb = async (S, a0, a1) => { for (let k = 0; k <= 12; k++) { const a = a0 + (a1 - a0) * k / 12, [x, z] = at(H, a, 0.4); S.at = { x, y: stepY(a), z }; await wait(110); } };
  const f1 = Fp.fixes.length; await climb(Fp, sa + 1.0, sa + 1.4); await wait(600);
  const f2 = Fp.fixes.length; await climb(Fp, sa + 1.4, sa - 1.2); await wait(800);
  check('stairs: climbing through the row is sent back', f2 === f1 && Fp.fixes.length > f2, { before: f2 - f1, through: Fp.fixes.length - f2 });
  clearInterval(Fp.timer); Fp.ws.close();
}

// ------------------------------------------------------------------------------------------------ 4. parked trains
// a train in the tunnel near O'zbekiston (tile -9,-2): nothing goes in the car, on its floor or under it on the bed
const D2 = generate(-9, -2, 1), NB = (D2.nobuild || [])[0];
check('the tile has its parked train cars as no-build boxes', !!NB, { boxes: (D2.nobuild || []).length });
if (NB) {
  const yr = (NB.y0 + NB.y1) / 2 - 1.825, fy = r2(yr + 1.1);
  const inRoom = (sp, x, z, y) => { const dx = x - sp.x, dz = z - sp.z, a = dx * sp.ux + dz * sp.uz, l = -dx * sp.uz + dz * sp.ux; return a >= sp.a0 - 0.05 && a < sp.a1 - 0.05 && l >= sp.l0 && l <= sp.l1 && y >= sp.y0 + sp.gy * a - 0.6; };
  const TR = D2.spaces.find((sp) => inRoom(sp, NB.x, NB.z, fy + 0.3));
  check('the car stands in a tunnel room', !!TR, TR && TR.id);
  if (TR) {
    const lc = (x, z) => { const dx = x - TR.x, dz = z - TR.z; return [(dx * TR.ux + dz * TR.uz) / 1.5, (-dx * TR.uz + dz * TR.ux) / 1.5]; };
    const [u, v] = lc(NB.x, NB.z), G = await player('mtG', { x: NB.x + NB.ux * 0.8, y: fy, z: NB.z + NB.uz * 0.8 });
    await loaded(G, { k: 'frame', g: TR.id, i: Math.round(u), j: Math.floor(v), a: 1, y: fy });
    for (const [what, m] of [['across the car on its floor', { k: 'frame', g: TR.id, i: Math.round(u), j: Math.floor(v), a: 1, y: fy }],
      ['along the car on its floor', { k: 'frame', g: TR.id, i: Math.floor(u), j: Math.round(v), a: 0, y: fy }],
      ['a floor in the car', { k: 'floor', g: TR.id, i: Math.floor(u), j: Math.floor(v), a: 0, y: fy }],
      ['under the car on the track bed', { k: 'barrier', g: TR.id, i: Math.round(u), j: Math.floor(v), a: 1, y: r2(yr - 0.18) }]]) {
      const w = await probe(G, m); check(`train: ${what} refused`, w === 'There is a train in the way.', w);
    }
    clearInterval(G.timer); G.ws.close();
  }
}

// ------------------------------------------------------------------------------------------------ 5. an elevated station
// Texnopark (m30, tile 14,7, side platforms): its platforms are a room on the station's grid; a row of frames + walls across the
// north platform, a barricade along its edge
const D3 = generate(14, 7, 1), E = D3.spaces.find((s) => s.id === 'mt:sm30' && s.out);
check('the elevated station is a room (covered, outside air)', !!E && !!E.e, E && { id: E.id, l: [E.l0, E.l1] });
let erow = null, eyp = null;
if (E) {
  eyp = r2(floorOf(D3, ...at(E, 15, 6), 100));
  const [gx, gz] = at(E, 14.2, 6.2), Q = await player('mtE', { x: gx, y: eyp, z: gz });
  await loaded(Q, { k: 'frame', g: E.id, i: 10, j: 4, a: 1, y: eyp });
  for (const i of [10, 12, 8, 14, 6]) {
    const why = [];
    for (const j of [3, 4, 5]) why.push(await probe(Q, { k: 'frame', g: E.id, i, j, a: 1, y: eyp }));
    if (why.every((w) => !w)) { erow = i; break; }
    console.log('     elevated row', i, why);
    const [px, pz] = at(E, (i + 2) * 1.5 - 0.8, 6.2); await walk(Q, px, pz, eyp); await wait(300);
  }
  check('elevated: found a clear row across the platform', erow !== null, erow);
  if (erow !== null) {
    const [px, pz] = at(E, erow * 1.5 - 0.8, 6.2); await walk(Q, px, pz, eyp); await wait(300);
    for (const j of [3, 4, 5]) {
      const m = { k: 'frame', g: E.id, i: erow, j, a: 1, y: eyp }, w1 = await build(Q, m), w2 = w1 ? 'no frame' : await build(Q, { ...m, k: 'wall' });
      check(`elevated: frame + wall across the platform, j ${j}`, !w1 && !w2, { frame: w1, wall: w2 });
    }
    const w = await build(Q, { k: 'barrier', g: E.id, i: erow - 1, j: 3, a: 0, y: eyp }); check('elevated: barricade along the platform edge', !w, w);
  }
  clearInterval(Q.timer); Q.ws.close();
}
console.log(fails ? `protocol: ${fails} FAILED` : 'protocol: all passed');

// ------------------------------------------------------------------------------------------------ browser pass
if (out) {
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
  const errs = [];
  // a page whose fresh character spawns at `spawn` underground (the spawn message is rewritten for the server)
  const open = async (spawn, yaw, pitch) => {
    const s = await acct('mtp' + Date.now().toString(36).slice(-6)), ctx = await browser.createBrowserContext(), p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.evaluateOnNewDocument((sp) => { const send = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { try { const m = JSON.parse(d); if (m.t === 'spawn') { Object.assign(m, sp); d = JSON.stringify(m); } } catch (e) {} return send.call(this, d); }; }, spawn);
    await p.goto(base + '/index.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
    await p.goto(`${base}/index.html?auto=1&occ=builder&x=${spawn.x.toFixed(2)}&z=${spawn.z.toFixed(2)}&yaw=${yaw.toFixed(1)}&pitch=${pitch}&time=11`);
    await p.waitForFunction('window.__game && window.__game.running && window.__game.mp && window.__game.mp.ready', { timeout: 180000 });
    await p.evaluate(() => { window.__game.ui.locked = () => true; });
    // the client starts on the street above: put it down there too (the server already has it there; straight down is a fall)
    await p.evaluate((sp) => { const P = window.__game.player; P.pos.x = sp.x; P.pos.y = sp.y + 0.05; P.pos.z = sp.z; P.vy = 0; }, spawn);
    await p.waitForFunction((y) => Math.abs(window.__game.player.pos.y - y) < 0.5, { timeout: 20000 }, spawn.y).catch(() => {});
    await wait(5000);
    await p.evaluate(() => { const g = window.__game; for (const [id, q] of [['plank', 60], ['nails', 120], ['saw', 1]]) g.mp.send({ t: 'build', op: 'give', id, q }); });
    await p.waitForFunction(() => window.__game.player.count('plank') >= 60, { timeout: 10000 });
    return p;
  };
  const shot = async (p, name) => { await wait(700); await p.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 86 }); };
  const yawTo = (x0, z0, x1, z1) => Math.atan2(-(x1 - x0), -(z1 - z0)) * 180 / Math.PI;
  // aim around until the client's own preview is green, click, wait for the server
  const tryBuild = async (p, kind, rot, yaws, pitch) => p.evaluate(async (kind, rot, yaws, pitch) => {
    const g = window.__game, B = g.build, P = g.player, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tried = [];
    B.mode = { kind, rot }; B.rot = rot;
    for (const yd of yaws) {
      P.yaw = yd * Math.PI / 180; P.pitch = pitch * Math.PI / 180; await sleep(250);
      const q = B.aim(kind, rot), why = B.check(q); if (why) { tried.push(why); continue; }
      B.lastWhy = undefined; g.input.mpressed.add(0); await sleep(150);
      while (P.action) await sleep(200);
      for (let k = 0; k < 40 && B.lastWhy === undefined; k++) await sleep(100);
      if (B.lastWhy === '') { B.mode = null; B.hideGhost(); return { ok: true, g: q.g, at: [q.i, q.j, q.a, q.y], yaw: yd }; }
      tried.push('server: ' + B.lastWhy);
    }
    B.mode = null; B.hideGhost(); return { ok: false, tried: [...new Set(tried)] };
  }, kind, rot, yaws, pitch);

  // the tunnel: the walls built above, a frame put up through the client a little further on
  const [sx, sz] = at(T, -4, 2.7), [lx, lz] = at(T, 1.5, 2.7), tun = await open({ x: sx, y: r2(bed(-4)), z: sz }, yawTo(sx, sz, lx, lz), -4);
  const seen = await tun.evaluate(() => { const g = window.__game; return { y: +g.player.pos.y.toFixed(2), pieces: [...g.build.tiles.values()].reduce((a, m) => a + m.size, 0), room: !!g.build.spaceAt(g.player.pos.x, g.player.pos.z, g.player.pos.y + 0.3) }; });
  check('browser: in the tunnel, in a metro room, the built walls loaded', seen.room && seen.pieces >= 6 && Math.abs(seen.y - r2(bed(-4))) < 0.5, seen);
  await shot(tun, 'tunnel_wall');
  const ty = yawTo(sx, sz, lx, lz), Rt = await tryBuild(tun, 'frame', 1, [ty, ty + 15, ty - 15, ty + 30, ty - 30], -30);
  check('browser: a frame across the tunnel through the client (its grid follows the tunnel)', Rt.ok && /^mt:t/.test(Rt.g), Rt);
  await tun.evaluate(() => { const g = window.__game, B = g.build; B.mode = { kind: 'wall', rot: 1 }; g.player.pitch = -0.35; });
  await shot(tun, 'tunnel_preview');
  await tun.evaluate(() => { const g = window.__game, B = g.build; B.mode = { kind: 'frame', rot: 1 }; g.player.yaw += 1.2; g.player.pitch = -0.5; });
  await wait(400); const red = await tun.evaluate(() => { const g = window.__game, B = g.build, q = B.aim('frame', 1); return B.check(q); });
  await shot(tun, 'tunnel_preview_side'); await tun.evaluate(() => { const B = window.__game.build; B.mode = null; B.hideGhost(); });
  console.log('     looking at the lining:', red || 'green');
  // from the other side of the wall
  const [ox, oz] = at(T, 6, 2.7), tun2 = await open({ x: ox, y: r2(bed(6)), z: oz }, yawTo(ox, oz, lx, lz), -4);
  await shot(tun2, 'tunnel_wall_behind'); await tun2.close();

  // the platform: the row across it and the barricade along the edge; a frame through the client
  if (row !== null) {
    const [qx, qz] = at(H, row * 1.5 - 9, 0.3), [ex, ez] = at(H, row * 1.5, 1.8), plat = await open({ x: qx, y: yp, z: qz }, yawTo(qx, qz, ex, ez), -4);
    await shot(plat, 'platform_barricade');
    const [q2x, q2z] = at(H, row * 1.5 - 3, -2), pl2 = await open({ x: q2x, y: yp, z: q2z }, yawTo(q2x, q2z, ...at(H, row * 1.5, -5)), -10);
    const yd = yawTo(q2x, q2z, ...at(H, row * 1.5 - 3, -4.5)), Rp = await tryBuild(pl2, 'barrier', 0, [yd, yd + 20, yd - 20, yd + 40, yd - 40], -35);
    check('browser: a barricade on the platform through the client', Rp.ok && Rp.g === H.id, Rp);
    const [vx, vz] = at(H, row * 1.5 - 6.5, -0.5), [bx2, bz2] = at(H, row * 1.5 - 2, -4.2);   // step back and look at it
    await pl2.evaluate((x, z, yaw) => { const P = window.__game.player; P.pos.x = x; P.pos.z = z; P.yaw = yaw * Math.PI / 180; P.pitch = -0.15; }, vx, vz, yawTo(vx, vz, bx2, bz2)); await wait(1200);
    await shot(pl2, 'platform_barricade_b');
    await pl2.close(); await plat.close();
  }
  // the stair well: the row across the steps seen from the platform; through the client a wall across the steps further down,
  // a wall along them shown red
  if (FL) {
    const [wx, wz] = at(H, -36.0, 0.6), [hx, hz] = at(H, sa, 0), st = await open({ x: wx, y: yp, z: wz }, yawTo(wx, wz, hx, hz), 8);
    await shot(st, 'stairs_row');
    await st.evaluate((x, z, y) => { const P = window.__game.player; P.pos.x = x; P.pos.z = z; P.pos.y = y; P.vy = 0; }, ...at(H, sa + 3.2, -0.3), stepY(sa + 3.2)); await wait(1500);
    const yd = yawTo(...at(H, sa + 3.2, -0.3), hx, hz);          // aim 1.6 m up the steps: the grid line below the row
    let Rs = await tryBuild(st, 'frame', 1, [yd, yd + 10, yd - 10, yd + 25, yd - 25], -45);
    if (!Rs.ok) Rs = await tryBuild(st, 'frame', 1, [yd, yd + 10, yd - 10, yd + 25, yd - 25], -38);
    check('browser: a frame across the steps through the client (the flight is a room)', Rs.ok && Rs.g === H.id && Rs.at[0] === srow + 1, Rs);
    await st.evaluate((x, z, y, yaw) => { const P = window.__game.player; P.pos.x = x; P.pos.z = z; P.pos.y = y; P.vy = 0; P.yaw = yaw * Math.PI / 180; P.pitch = 0.12; }, ...at(H, sa + 5.5, 1.2), stepY(sa + 5.5), yawTo(...at(H, sa + 5.5, 1.2), hx, hz)); await wait(1500);
    await shot(st, 'stairs_rows_close');
    await st.evaluate((x, z, y, yaw) => { const P = window.__game.player; P.pos.x = x; P.pos.z = z; P.pos.y = y; P.vy = 0; P.yaw = yaw * Math.PI / 180; P.pitch = -0.35; }, ...at(H, sa + 3.2, -0.3), stepY(sa + 3.2), yd); await wait(800);
    const along = await st.evaluate(() => { const g = window.__game, B = g.build; B.mode = { kind: 'frame', rot: 0 }; B.rot = 0; const q = B.aim('frame', 0), [mx, mz] = [q.x + q.ux * 0.75, q.z + q.uz * 0.75], r = B.roomOf(q.g, mx, mz, q.y + 0.3);
      return { why: B.check(q), at: [q.i, q.j, q.a, q.y], feet: +g.player.pos.y.toFixed(2), flight: !!(r && r.fl) }; });
    check('browser: along the steps the preview is red', along.why === 'Walls on stairs go across them.', along);
    await shot(st, 'stairs_along_red'); await st.evaluate(() => { const B = window.__game.build; B.mode = null; B.hideGhost(); });
    await st.close();
  }
  // a parked train: inside the car the preview is red for the train
  if (NB) {
    const yr = (NB.y0 + NB.y1) / 2 - 1.825, fy = r2(yr + 1.1), [cx2, cz2] = [NB.x - NB.ux * 4, NB.z - NB.uz * 4];
    const tr = await open({ x: cx2, y: fy, z: cz2 }, yawTo(cx2, cz2, NB.x, NB.z), -20);
    const why = await tr.evaluate(() => { const g = window.__game, B = g.build; B.mode = { kind: 'frame', rot: 1 }; B.rot = 1; const q = B.aim('frame', 1); return B.check(q); });
    check('browser: a wall in a parked car is refused by the client too', why === 'There is a train in the way.', why);
    await shot(tr, 'train_red'); await tr.close();
  }
  // the elevated station: the rows built above, a barricade through the client, and the roof keeps the rain off the platform
  if (E && erow !== null) {
    const [vx, vz] = at(E, erow * 1.5 - 9, 7.5), el = await open({ x: vx, y: eyp, z: vz }, yawTo(vx, vz, ...at(E, erow * 1.5, 5)), -6);
    await shot(el, 'elevated_row');
    const cov = await el.evaluate((x, z, y, ox, oz) => { const g = window.__game, pr = g.sky.precip, src = g.sky.roofSource(); pr.u.uRoofO.value.set(Math.floor(x) - 32, Math.floor(z) - 32); pr.drawRoofs(Math.floor(x) - 32, Math.floor(z) - 32, src);
      return { rects: src.rects.length, platform: pr.sheltered(x, y + 1, z), outside: pr.sheltered(ox, y + 1, oz) }; }, vx, vz, eyp, ...at(E, erow * 1.5 - 9, 16));
    check('browser: the station roof keeps the rain off the platform (not beside it)', cov.platform && !cov.outside && cov.rects > 0, cov);
    const yd = yawTo(vx, vz, ...at(E, erow * 1.5 - 9, 4.5)), Re = await tryBuild(el, 'barrier', 0, [yd + 30, yd + 50, yd + 10, yd - 10], -35);
    check('browser: a barricade on the elevated platform through the client', Re.ok && Re.g === E.id, Re);
    await shot(el, 'elevated_barricade'); await el.close();
  }
  await tun.close();
  for (const e of errs.slice(0, 8)) console.log('ERR', e);
  check('browser: no page errors', errs.length === 0, errs.length);
  await browser.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
