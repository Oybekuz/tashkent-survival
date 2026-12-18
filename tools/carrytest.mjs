// Bodies over the game protocol (server/game/carry.go): node tools/carrytest.mjs [base=http://localhost:8080]
// Needs a test server (tools/testserver.sh: GAME_TEST_GIVE=1 lets it lay a body). A new builder at the City Centre gets a
// body beside it, picks it up, walks with it
// (the body rides on the shoulders), throws it (back the way it came: it lands a few metres off, on the ground) and checks that a second player
// cannot take a body someone carries, and that no blow lands while both hands hold a body. Then the same with a dead player's
// body (server/gamebody.go): picked up, carried, thrown, landing on the ground.
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:8080';
const ws0 = base.replace(/^http/, 'ws');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100); } return false; };
const acct = async (name) => (await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) })).json();

function connect(token) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${ws0}/ws?token=${encodeURIComponent(token)}&mode=game`);
    ws.binaryType = 'arraybuffer';
    const S = { ws, char: null, events: [], Z: new Map(), send: (m) => ws.send(JSON.stringify(m)) };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { zombies(S, e.data); return; }
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') { S.id = m.id; S.char = m.char; res(S); }
      if (m.t === 'char') S.char = m.c;
      if (m.t === 'ev') S.events.push(...m.e);
      if (m.t === 'fix') S.at = { ...S.at, x: m.x, y: m.y, z: m.z };
      if (m.t === 'testbody') { if (m.b) S.testpb = m.b; else S.testbody = m.id; }
    };
    ws.onerror = rej;
  });
}
// the binary zombie message (server/zsnap.go), as public/src/mp.js reads it
function zombies(S, buf) {
  const v = new DataView(buf); if (v.byteLength < 5 || v.getUint8(0) !== 1) return;
  let o = 5;
  while (o < v.byteLength) {
    let id = 0, mul = 1, b; do { b = v.getUint8(o++); id += (b & 127) * mul; mul *= 128; } while (b & 128);
    const fl = v.getUint8(o++);
    if (fl & 32) { S.Z.delete(id); continue; }
    let q = S.Z.get(id);
    if (fl & 1) { q = { x: v.getInt32(o, true), y: v.getInt32(o + 4, true), z: v.getInt32(o + 8, true), st: v.getUint8(o + 13) }; o += 21; S.Z.set(id, q); }
    else {
      if (!q) { o += (fl & 2 ? 6 : 0) + (fl & 4 ? 1 : 0) + (fl & 8 ? 1 : 0) + (fl & 16 ? 1 : 0); continue; }
      if (fl & 2) { q.x += v.getInt16(o, true); q.y += v.getInt16(o + 2, true); q.z += v.getInt16(o + 4, true); o += 6; }
      if (fl & 4) o++;
      if (fl & 8) q.st = v.getUint8(o++);
      if (fl & 16) o++;
    }
  }
}
const zpos = (S, id) => { const q = S.Z.get(id); return q && { x: q.x / 100, y: q.y / 100, z: q.z / 100, dead: q.st === 10 }; };
const keep = (S) => { S.timer = setInterval(() => S.send({ t: 'pos', x: S.at.x, y: S.at.y, z: S.at.z, yaw: S.yaw || 0, pitch: 0, cr: false, lt: '', car: false }), 100); };

const sp = JSON.parse(fs.readFileSync(new URL('../public/world/meta.json', import.meta.url))).spawns.find((q) => q.name === 'City Centre');
const tag = Date.now().toString(36).slice(-6);
const A = await connect((await acct('carry_' + tag)).token);
A.at = { x: sp.x, y: sp.y, z: sp.z };
A.send({ t: 'spawn', x: sp.x, y: sp.y, z: sp.z, occ: 'builder' });
await until(() => A.char);
keep(A);
await wait(3000);
A.at = { ...A.at };            // (a fix after spawning moves the reported position)

// a body next to the player (test servers only: GAME_TEST_GIVE=1 lays one 1 m east)
A.send({ t: 'carry', what: 'testbody' });
await until(() => A.testbody);
const zid = A.testbody;
check('a test body was laid', !!zid);
if (!zid) process.exit(1);
await until(() => zpos(A, zid), 4000);
const lie = zpos(A, zid);
check('the body is known with its place', !!lie && lie.dead, lie);

// pick it up (walk to it first)
A.at = { ...A.at, x: lie.x + 1.2, z: lie.z };
await wait(600);
A.events.length = 0;
A.send({ t: 'carry', what: 'pick', id: zid });
check('picked up: everyone is told who carries it', await until(() => A.events.some((e) => e.t === 'carry' && e.id === zid && e.v === A.id), 3000));

// a second player cannot take it
const B = await connect((await acct('carry2_' + tag)).token);
B.at = { x: A.at.x - 1, y: A.at.y, z: A.at.z };
B.send({ t: 'spawn', x: B.at.x, y: B.at.y, z: B.at.z, occ: 'builder' });
await until(() => B.char);
keep(B);
await wait(1500);
A.events.length = 0;
B.send({ t: 'carry', what: 'pick', id: zid });
await wait(800);
check('nobody takes a body someone carries', !A.events.some((e) => e.t === 'carry' && e.id === zid && e.v === B.id));

// no blows with both hands full
const other = [...A.Z.entries()].find(([id, q]) => id !== zid && q.st !== 10);
if (other) {
  A.events.length = 0;
  A.send({ t: 'zdmg', id: other[0], dmg: 30, dx: 1, dz: 0, kind: 'blunt' });
  await wait(500);
  check('no blow lands while carrying', !A.events.some((e) => e.t === 'zdmg' && e.id === other[0] && e.v === 30));
}

// walk 4 m east with it: the body rides on the shoulders
for (let i = 0; i < 20; i++) { A.at = { ...A.at, x: A.at.x + 0.2 }; await wait(100); }
await wait(600);
const c = zpos(A, zid);
check('the body moves with its carrier, on the shoulders', c && Math.hypot(c.x - A.at.x, c.z - A.at.z) < 0.6 && c.y - A.at.y > 1.0 && c.y - A.at.y < 1.6, { body: c, me: A.at });

// throw it back west, the way just walked (known to be clear)
A.yaw = Math.PI / 2;
A.events.length = 0;
A.send({ t: 'carry', what: 'throw', dx: -1, dz: 0 });
check('thrown: everyone is told nobody carries it', await until(() => A.events.some((e) => e.t === 'carry' && e.id === zid && !e.v), 3000));
await wait(3000);
const t = zpos(A, zid);
check('the thrown body lands ahead, on the ground', t && A.at.x - t.x > 1.2 && A.at.x - t.x < 5 && Math.abs(t.y - lie.y) < 0.4, { body: t, me: A.at, ground: lie.y });

// a dead player's body: the same carrying (server/gamebody.go; events {t:"pbody", s: id, d:[things, carrier]})
const pbEv = (id) => A.events.filter((e) => e.t === 'pbody' && e.s === id);
A.events.length = 0;
A.send({ t: 'carry', what: 'testbody', player: '1' });
await until(() => A.testpb);
const pid = A.testpb;
check('a test player body was laid', !!pid);
await wait(1500);
const pl = pbEv(pid).at(-1);
check('it settles on the ground', pl && Math.abs(pl.y - A.at.y) < 0.4, pl);
A.at = { ...A.at, x: pl.x + 1.2, z: pl.z };
await wait(600);
A.events.length = 0;
A.send({ t: 'carry', what: 'pick', b: pid });
check('a player body picked up: its carrier is told', await until(() => pbEv(pid).some((e) => e.d[1] === A.id), 3000));
for (let i = 0; i < 20; i++) { A.at = { ...A.at, x: A.at.x + 0.2 }; await wait(100); }
await wait(400);
const pc = pbEv(pid).at(-1);
check('it rides on the shoulders', pc && Math.hypot(pc.x - A.at.x, pc.z - A.at.z) < 0.6 && pc.y - A.at.y > 1.0 && pc.y - A.at.y < 1.6, { body: pc, me: A.at });
A.events.length = 0;
B.send({ t: 'carry', what: 'pick', b: pid });
await wait(600);
check('nobody else takes it', !pbEv(pid).some((e) => e.d[1] === B.id));
A.events.length = 0;
A.send({ t: 'carry', what: 'throw', dx: -1, dz: 0 });
await wait(3000);
const pt = pbEv(pid).at(-1);
check('thrown: it lands ahead, on the ground, carried by nobody', pt && !pt.d[1] && A.at.x - pt.x > 1.2 && A.at.x - pt.x < 5 && Math.abs(pt.y - pl.y) < 0.4, { body: pt, me: A.at });

clearInterval(A.timer); clearInterval(B.timer); A.ws.close(); B.ws.close();
console.log(fails ? `${fails} FAILED` : 'carry: all passed');
process.exit(fails ? 1 : 0);
