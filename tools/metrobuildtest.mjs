// Building in the metro (server/game/metrobuild.go, public/src/build.js; HANDOFF 13i): walls across a tunnel, a barricaded platform.
//   PORT=8094 TESTDIR=data/test_m tools/testserver.sh --build --fresh       (GAME_TEST_GIVE=1: the test hands itself materials)
//   node tools/metrobuildtest.mjs http://localhost:8094 [shotdir]
// Protocol: a player put underground (a fresh character spawns where it says) builds frames and walls across both cells of a
// twin tunnel near Xalqlar do'stligi (m06); refused in the rock, on the world grid underground, through a wall into the open;
// walking through is sent back. Another closes the platform with a row of frames + walls across it and barricades along its edge.
// Browser (with a shot dir): the client's own aim and check build more pieces in the tunnel and on the platform; screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] || 'http://localhost:8094', out = process.argv[3] || null;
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
const TIME = { frame: 5, wall: 6, barrier: 5, floor: 5 }, CARP = 3;          // build.go PieceDefs, the builder's carpentry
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
check('in the rock: refused', (await probe(A, fr(3, bed(1.5)))) === 'That would be inside the rock.');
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
  await tun.close();
  for (const e of errs.slice(0, 8)) console.log('ERR', e);
  check('browser: no page errors', errs.length === 0, errs.length);
  await browser.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
