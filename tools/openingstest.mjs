// Built doors and windows, locks, opening windows, pitched roofs over the network (server/game/builtopen.go, slope.go,
// server/gamebuild.go; public/src/build.js). Protocol only; a throwaway server with GAME_TEST_GIVE=1 (tools/testserver.sh).
//   node tools/openingstest.mjs [base=http://localhost:8090]
// A builds a door and a window on frames near the City Centre spawn. Door: bolted from A's side, B on the other side cannot open
// or unbolt it, pries it with a crowbar (timed); planks across it (timed, materials), a door with planks does not open, a plank
// pried off comes back. Window: opened (B climbs through: accepted), closed (B's climb back is sent back), smashed and cleared,
// planked (no climb). Roof: a sloped roof cell on the door's wall top, a gable on a frame beside it, a slope held only at its high
// edge refused; a hip corner on the window's wall top joined to the slope, a ridge cell in the air refused.
// The tile state a later subscriber gets carries all of it.
import fsMeta from 'node:fs';
const base = process.argv[2] || 'http://localhost:8090';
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
function keep(S, p) { S.at = p; S.timer = setInterval(() => S.send({ t: 'pos', x: S.at.x, y: S.at.y, z: S.at.z, yaw: 0, pitch: 0, cr: false, lt: '', car: false }), 100); }
async function walk(S, x, z) { const p = S.at, f0 = S.fixes.length; for (;;) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d < 0.01) break; const k = Math.min(1, 0.45 / d); S.at = { ...p, x: p.x + dx * k, z: p.z + dz * k }; Object.assign(p, S.at); await wait(110); if (S.fixes.length > f0) { const f = S.fixes[S.fixes.length - 1]; if (process.env.DEBUG) console.log('     walk sent back', f, 'going to', x, z); await wait(300); Object.assign(S.at, { x: f.x, y: f.y, z: f.z }); return false; } } return true; }
const piece = (S, id) => { const e = S.events.filter((q) => q.t === 'bp' && q.s === id).pop(); return e && e.b; };
// timed actions: announce, wait, finish (builder: carpentry 3 -> 0.85 of the time)
async function timedOp(S, what, secs, m) { S.send({ t: 'build', op: 'start', what }); await wait(secs * 1000 + 150); return answer(S, m); }

// a free patch for a door and a window side by side along u, with room on both sides (no city wall within a cell) and for a
// gable frame at the west end
const s0 = JSON.parse(fsMeta.readFileSync(new URL('../public/world/meta.json', import.meta.url))).spawns.find((q) => q.name === 'City Centre');
const tag = Date.now().toString(36).slice(-5);
let A, B, sp, e0 = null, baseY = s0.y, n = 0;
const place = (k, i, j, a, y = baseY, extra = {}) => ({ t: 'build', op: 'place', k, g: '', i, j, a, y, ...extra });
// candidate patches on a coarse grid around the City Centre spawn (same ground height); A is put down in the cell south of
// the door (0.75 m from the edges), B a cell further south
const c0 = [Math.floor(s0.x / 1.5), Math.floor(s0.z / 1.5)];
for (const [oi, oj] of [[0, 2], [0, -3], [6, 2], [-6, 2], [0, 8], [0, -9], [6, 8], [-6, 8], [6, -9], [-6, -9], [12, 2], [-12, 2], [0, 14], [0, -15], [12, 14], [-12, 14], [12, -15], [-12, -15], [18, 2], [-18, 2]]) {
  const i = c0[0] + oi, j = c0[1] + oj; n++;
  sp = { x: (i + 1) * 1.5, y: s0.y, z: (j - 0.5) * 1.5 };
  if (n === 1) { A = await connect((await acct('opn_a' + tag)).token); B = await connect((await acct('opn_b' + tag)).token); }
  else for (const S of [A, B]) { clearInterval(S.timer); S.send({ t: 'respawn' }); S.char = null; }   // (accounts are rate limited: the same two start again)
  await wait(300);
  A.send({ t: 'spawn', ...sp, occ: 'builder' }); B.send({ t: 'spawn', x: sp.x, y: sp.y, z: sp.z - 1.5, occ: 'unemployed' });
  await until(() => A.char && B.char);
  keep(A, { ...sp }); keep(B, { x: sp.x, y: sp.y, z: sp.z - 1.5 });
  for (const [id, q] of [['plank', 60], ['nails', 120], ['saw', 1], ['hammer', 1]]) A.send({ t: 'build', op: 'give', id, q });
  await until(() => count(A, 'plank') >= 60 && count(A, 'saw') >= 1);
  if (n === 1) {
    for (let k = 0; k < 90; k++) { const q = await answer(A, place('wall', i, j, 0)); if (q.why !== 'Too far away.') break; await wait(1000); }   // tiles load
  }
  let lastWhy = '', ok = true;
  for (const e of [[i, j, 0], [i + 1, j, 0], [i, j - 1, 0], [i + 1, j - 1, 0], [i, j + 1, 0], [i + 1, j + 1, 0], [i, j, 1], [i, j - 1, 1], [i + 2, j, 1], [i + 2, j - 1, 1]]) {
    lastWhy = (await answer(A, place('frame', ...e))).why || '';
    if (!/stopped working/.test(lastWhy)) { if (process.env.DEBUG) console.log('     not here', oi, oj, e, lastWhy); ok = false; break; }
  }
  if (ok) { e0 = [i, j]; console.log('     at', oi, oj, 'cells from the City Centre spawn'); break; }
}
check('two free edges for a door and a window', !!e0, e0);
if (!e0) { console.log(`${fails} FAILED`); process.exit(1); }
const [ei, ej] = e0;
let r = await timedOp(A, 'place:frame', 5 * 0.85, place('frame', ei, ej, 0));
r = await timedOp(A, 'place:door', 9 * 0.85, place('door', ei, ej, 0));
check('a door on a frame', r.ok, r.why);
const doorId = r.id;
r = await timedOp(A, 'place:frame', 5 * 0.85, place('frame', ei + 1, ej, 0));
r = await timedOp(A, 'place:window', 7 * 0.85, place('window', ei + 1, ej, 0));
check('a window on a frame', r.ok, r.why);
const winId = r.id;
await until(() => piece(B, doorId) && piece(B, winId));
const door = piece(B, doorId), win = piece(B, winId);
const nx = (p) => -p.uz, nz = (p) => p.ux, mid = (p) => [p.x + p.ux * 0.75, p.z + p.uz * 0.75];
const sideOf = (p, x, z) => ((x - p.x) * -p.uz + (z - p.z) * p.ux >= 0 ? 1 : -1);
const sA = sideOf(door, A.at.x, A.at.z);
// B goes round the end of the two pieces to the other side of the door
{
  // round the free end of the door (west) or of the window (east), whichever the city leaves open
  const [dx, dz] = mid(door), o = -sA;
  let bf0 = B.fixes.length;                 // a route the city blocks is given up (the server sends B back): only the route taken counts
  for (const e of [-1.0, 2 * 1.5 + 1.0, -2.5, 2 * 1.5 + 2.5]) {
    bf0 = B.fixes.length;
    const endX = door.x + door.ux * e, endZ = door.z + door.uz * e;
    if (await walk(B, endX + nx(door) * sA * 1.2, endZ + nz(door) * sA * 1.2) && await walk(B, endX + nx(door) * o * 1.2, endZ + nz(door) * o * 1.2) &&
      await walk(B, dx + nx(door) * o * 1.0, dz + nz(door) * o * 1.0)) break;
  }
  await walk(A, dx + nx(door) * sA * 1.0, dz + nz(door) * sA * 1.0);
  await wait(400);
  check('B on the other side of the door', sideOf(door, B.at.x, B.at.z) === o && B.fixes.length === bf0, { b: sideOf(door, B.at.x, B.at.z), fixes: B.fixes.slice(bf0, bf0 + 2) });
}
// 1. the bolt
r = await answer(A, { t: 'build', op: 'lock', id: doorId, on: true });
await until(() => (piece(B, doorId) || {}).lock);
check('A bolts the door from their side', r.ok && piece(B, doorId).lock === sA, [r.why, piece(B, doorId)]);
B.send({ t: 'build', op: 'door', id: doorId, open: true, unlock: true }); await wait(600);
check('B cannot open it from the other side', !(piece(B, doorId) || {}).open);
r = await answer(B, { t: 'build', op: 'lock', id: doorId, on: false });
check('B cannot unbolt it from the other side', !r.ok && /other side/.test(r.why || ''), r.why);
r = await answer(B, { t: 'build', op: 'pry', id: doorId });
check('prying needs a crowbar', !r.ok && /crowbar/.test(r.why || ''), r.why);
B.send({ t: 'build', op: 'give', id: 'crowbar', q: 1 }); await until(() => count(B, 'crowbar') > 0);
r = await answer(B, { t: 'build', op: 'pry', id: doorId });
check('prying takes time', !r.ok && /stopped/.test(r.why || ''), r.why);
r = await timedOp(B, 'pry:' + doorId, 4.5, { t: 'build', op: 'pry', id: doorId });
await wait(300);
check('B pries the bolted door (timed)', r.ok && !piece(B, doorId).lock, [r.why, piece(B, doorId)]);
// 2. planks across the door
r = await answer(A, { t: 'build', op: 'bar', id: doorId });
check('a plank needs the action timer', !r.ok && /stopped/.test(r.why || ''), r.why);
const pl0 = count(A, 'plank');
r = await timedOp(A, 'bar:' + doorId, 3.4 - 3 * 0.2, { t: 'build', op: 'bar', id: doorId });
await until(() => (piece(B, doorId) || {}).bars === 1);
check('a plank nailed across the door (a plank, on A\'s side)', r.ok && piece(B, doorId).bars === 1 && piece(B, doorId).bs === sA && count(A, 'plank') === pl0 - 1, [r.why, piece(B, doorId), count(A, 'plank') - pl0]);
B.events.length = 0; B.send({ t: 'build', op: 'door', id: doorId, open: true }); await wait(600);
check('a planked door does not open', !(piece(B, doorId) || { open: false }).open);
r = await timedOp(A, 'unbar:' + doorId, 2.2, { t: 'build', op: 'unbar', id: doorId });
await until(() => count(A, 'plank') === pl0);
check('the plank pried off and given back', r.ok && count(A, 'plank') === pl0, r.why);
// 3. the window: open, climb through, closed: no climb back
const [wx, wz] = mid(win), ws = sideOf(win, B.at.x, B.at.z);
const viaW = await walk(B, wx + nx(win) * ws * 1.6, wz + nz(win) * ws * 1.6) && await walk(B, wx + nx(win) * ws * 0.6, wz + nz(win) * ws * 0.6); await wait(400);
check('B walks up to the window', viaW, B.at);
r = await answer(A, { t: 'build', op: 'win', id: winId, state: 1 });
await until(() => (piece(B, winId) || {}).w === 1);
check('A opens the built window', r.ok && piece(B, winId).w === 1, r.why);
B.fixes.length = 0; clearInterval(B.timer);
B.send({ t: 'pos', x: wx - nx(win) * ws * 0.6, y: win.y, z: wz - nz(win) * ws * 0.6, yaw: 0, pitch: 0, cr: false, lt: '', car: false });
await wait(1200);
check('B climbs through the open window (accepted)', B.fixes.length === 0, B.fixes[0]);
keep(B, B.fixes[0] ? { x: B.fixes[0].x, y: B.fixes[0].y, z: B.fixes[0].z } : { x: wx - nx(win) * ws * 0.6, y: win.y, z: wz - nz(win) * ws * 0.6 });
await wait(1200);
r = await answer(A, { t: 'build', op: 'win', id: winId, state: 0 });
await until(() => (piece(B, winId) || {}).w === undefined || (piece(B, winId) || {}).w === 0);
B.fixes.length = 0; clearInterval(B.timer);
B.send({ t: 'pos', x: wx + nx(win) * ws * 0.6, y: win.y, z: wz + nz(win) * ws * 0.6, yaw: 0, pitch: 0, cr: false, lt: '', car: false });
await until(() => B.fixes.length > 0, 2000);
check('a closed window: the climb back is sent back', r.ok && B.fixes.length > 0, r.why);
keep(B, B.fixes[0] ? { x: B.fixes[0].x, y: B.fixes[0].y, z: B.fixes[0].z } : B.at);
r = await answer(A, { t: 'build', op: 'win', id: winId, state: 3 });
check('the glass of a whole window cannot be "cleared"', !r.ok);
r = await answer(A, { t: 'build', op: 'win', id: winId, state: 2 });
await until(() => (piece(B, winId) || {}).w === 2);
check('smashed', r.ok && piece(B, winId).w === 2 && B.events.some((e) => e.t === 'sound' && e.s === 'glass'));
r = await answer(A, { t: 'build', op: 'win', id: winId, state: 3 });
await until(() => (piece(B, winId) || {}).w === 3);
check('the glass cleared out', r.ok && piece(B, winId).w === 3);
for (let k = 0; k < 2; k++) r = await timedOp(A, 'bar:' + winId, 3.4 - 3 * 0.2, { t: 'build', op: 'bar', id: winId });
await until(() => (piece(B, winId) || {}).bars === 2);
check('two planks across the window', r.ok && piece(B, winId).bars === 2, r.why);
B.fixes.length = 0; clearInterval(B.timer);
B.send({ t: 'pos', x: wx + nx(win) * ws * 0.6, y: win.y, z: wz + nz(win) * ws * 0.6, yaw: 0, pitch: 0, cr: false, lt: '', car: false });
await until(() => B.fixes.length > 0, 2000);
check('no climb through a planked window', B.fixes.length > 0);
keep(B, B.fixes[0] ? { x: B.fixes[0].x, y: B.fixes[0].y, z: B.fixes[0].z } : B.at);
// B batters the planks: unarmed blows (rate limited) until one comes off
let bars0 = piece(B, winId).bars;
for (let k = 0; k < 40 && (piece(B, winId) || {}).bars === bars0; k++) { B.send({ t: 'bash', kind: 'built', id: winId, dmg: 50 }); await wait(260); }
check('blows on the window take its planks off one by one', (piece(B, winId) || {}).bars === bars0 - 1, piece(B, winId));
// 4. pitched roof: a slope on the door's wall top, rising away from it; a frame beside, a gable on it; a slope in the air
const sl = (i, j, a, y = door.y + 3) => place('slope', i, j, a, y);
let slopeId = null, cell = null;
for (const [i, j, a] of [[ei, ej, 1], [ei, ej - 1, 3]]) { r = await answer(A, sl(i, j, a)); if (/stopped working/.test(r.why || '')) { cell = [i, j, a]; break; } console.log('     slope', i, j, a, r.why); }
if (cell) { r = await timedOp(A, 'place:slope', 7 * 0.85, sl(...cell)); slopeId = r.id; }
check('a sloped roof cell on the door\'s wall top', !!slopeId, [cell, r.why]);
r = await answer(A, sl(ei, ej - 1, 1));
check('a slope whose only wall is under its high edge is refused', !r.ok && !/stopped/.test(r.why || ''), r.why);
r = await answer(A, sl(ei, ej - 1, 3));
check('the same cell sloping the other way (low edge on the wall) would go', /stopped working/.test(r.why || ''), r.why);
let gableId = null;
if (cell) {
  const cj2 = cell[1];                                                 // a side edge of the slope cell (west, else east)
  let gi = null;
  for (const e of [[ei, cj2, 1], [ei + 1, cj2, 1], [ei, cj2 + 1, 1]]) { r = await answer(A, place('frame', ...e)); if (/stopped working/.test(r.why || '')) { gi = e; break; } console.log('     gable frame', e, r.why); }
  if (gi) r = await timedOp(A, 'place:frame', 5 * 0.85, place('frame', ...gi));
  if (gi && r.ok) { r = await timedOp(A, 'place:gable', 6 * 0.85, place('gable', gi[0], gi[1], gi[2] | (cell[2] === 3 ? 2 : 0), door.y + 3, { h: 0 })); gableId = r.id; }
  check('a gable on a frame under the slope\'s side', !!gableId, r.why);
}
// hip roofs (slope.go roofPlanes): a hip corner on the window's wall top beside the slope (low along the wall and at its far
// side, its other side rising with the slope's), and a ridge cell with no wall under it refused
let hipId = null;
if (cell && cell[2] === 1) {
  r = await timedOp(A, 'place:hip', 7 * 0.85, place('hip', ei + 1, ej, 1, door.y + 3));
  hipId = r.id;
  check('a hip corner on the window\'s wall top, joined to the slope', r.ok && !!hipId, r.why);
  await until(() => piece(B, hipId), 3000);
  check('the hip corner is sent to the others', (piece(B, hipId) || {}).k === 'hip', piece(B, hipId));
}
r = await answer(A, place('ridge', ei + 1, ej - 2, 1, door.y + 3));
check('a ridge cell in the air is refused', !r.ok && !/stopped/.test(r.why || ''), r.why);
// 5. a later subscriber gets it all in the tile state
const C = await connect((await acct('opn_c' + tag)).token);
C.send({ t: 'spawn', ...sp, occ: 'unemployed' }); await until(() => C.char); keep(C, { ...sp }); await wait(1000); if (C.fixes.length) C.at = { ...C.fixes[C.fixes.length - 1] };
const wt = tileOf(...mid(door)); C.send({ t: 'gsub', tiles: [wt] }); await until(() => C.tiles[wt], 10000);
const b = (C.tiles[wt] || {}).b || {};
check('tile state: door, window (cleared, 1 plank), slope, gable, hip', b[doorId] && b[doorId].k === 'door' && b[winId] && b[winId].w === 3 && b[winId].bars === 1 && (!slopeId || b[slopeId].k === 'slope') && (!gableId || b[gableId].k === 'gable') && (!hipId || b[hipId].k === 'hip'), Object.values(b).map((p) => [p.k, p.w, p.bars, p.lock, p.a, p.h]));
for (const S of [A, B, C]) { clearInterval(S.timer); S.ws.close(); }
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
