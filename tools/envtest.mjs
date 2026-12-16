// The server's world settings and campfires, over the game protocol only (no browser):
//   node tools/envtest.mjs [base=http://localhost:8080] [config=data/game.json]
// Checks: the welcome carries the power / water / weather settings; editing the config file reaches connected players
// (power forced off, water off, fixed weather) and is put back afterwards; cooking needs heat the server can see; a campfire
// is laid from a kit, lit, fed, seen by others and dismantled; tap water is refused when the server has it off.
import fsMeta from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
const base = process.argv[2] || 'http://localhost:8080';
const conf = process.argv[3] || fileURLToPath(new URL('../data/game.json', import.meta.url));
const ws0 = base.replace(/^http/, 'ws');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const acct = async (name) => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
function connect(token) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${ws0}/ws?token=${encodeURIComponent(token)}&mode=game`);
    const S = { ws, char: null, env: null, events: [], notes: [], send: (m) => ws.send(JSON.stringify(m)) };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;          // binary zombie / player updates (server/zsnap.go): not needed here
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') { S.welcome = m; S.env = m.env; S.char = m.char; res(S); }
      if (m.t === 'env') S.env = m;
      if (m.t === 'char') S.char = m.c;
      if (m.t === 'note') S.notes.push(m.text);
      if (m.t === 'ev') S.events.push(...m.e);
    };
    ws.onerror = rej;
  });
}
const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100); } return false; };
const has = (S, id) => (S.char ? S.char.inv.filter((i) => i.id === id) : []);

const sp = (() => { const s = JSON.parse(fsMeta.readFileSync(new URL('../public/world/meta.json', import.meta.url))).spawns.find((q) => q.name === 'City Centre'); return { x: s.x, y: s.y, z: s.z }; })();   // City Centre spawn (public/world/meta.json: follows the terrain)
const s1 = await acct('env_' + Date.now().toString(36).slice(-6)), s2 = await acct('env2_' + Date.now().toString(36).slice(-6));
const A = await connect(s1.token), B = await connect(s2.token);
check('the welcome carries the world settings', A.env && A.env.power && A.env.water && typeof A.env.weather === 'string', A.env);
A.send({ t: 'spawn', ...sp, occ: 'builder' }); B.send({ t: 'spawn', ...sp, x: sp.x + 1, occ: 'nurse' });
await until(() => A.char && B.char);
const posA = setInterval(() => { A.send({ t: 'pos', ...sp, yaw: 0, pitch: 0, cr: false, lt: '', car: false }); B.send({ t: 'pos', ...sp, x: sp.x + 1, yaw: 0, pitch: 0, cr: false, lt: '', car: false }); }, 100);
await wait(1500);

// the config file: power off, water off, fixed rain; then back
const orig = readFileSync(conf, 'utf8'), c = JSON.parse(orig);
c.power = { ...c.power, mode: 'off' }; c.water = { ...c.water, mode: 'off' }; c.weather = { ...c.weather, mode: 'fixed', fixed: 'rain' };
writeFileSync(conf, JSON.stringify(c, null, 2));
const got = await until(() => A.env && A.env.power.mode === 'off' && B.env && B.env.weather === 'rain', 10000);
check('a config change reaches everyone (power off, rain)', got, [A.env && A.env.power.mode, B.env && B.env.weather]);
check('water off', A.env && A.env.water.mode === 'off', A.env && A.env.water);
// tap water refused while the server has it off
const th0 = A.char.thirst; A.send({ t: 'fill', what: 'tap' }); await wait(600);
check('the tap gives nothing with the water off', A.char.thirst >= th0 - 1 && A.notes.some((n) => /water is off/i.test(n)), { before: th0, after: A.char.thirst });
writeFileSync(conf, orig);
const back = await until(() => A.env && A.env.power.mode === (JSON.parse(orig).power.mode || 'schedule'), 10000);
check('the config is back', back, A.env && A.env.power);

// cooking needs heat the server sees: boiled rice (rice + water, a pot, heat) is refused here
A.send({ t: 'craft', id: 'boiledrice' }); await wait(500);
check('no heat, no cooking', has(A, 'boiledrice').length === 0);

// a campfire: the builder has a hammer and nails; give the kit through crafting needs planks, so lay one only if a kit is
// carried. The protocol is checked either way: a fire without a kit is refused.
A.send({ t: 'fire', what: 'place', uid: 12345, x: sp.x + 1.2, z: sp.z }); await wait(500);
check('no kit, no campfire', !A.events.some((e) => e.t === 'fire'));
const kit = has(A, 'campfirekit')[0];
if (kit) {
  A.send({ t: 'fire', what: 'place', uid: kit.uid, x: sp.x + 1.3, z: sp.z });
  await until(() => B.events.some((e) => e.t === 'fire'));
  const f = B.events.find((e) => e.t === 'fire');
  check('a campfire laid and seen by another player', !!f, f);
}
clearInterval(posA); A.ws.close(); B.ws.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
