// The character on the server, over the game protocol only (no browser):
//   node tools/chartest.mjs [base=http://localhost:8080]
// A new account spawns as a builder at the City Centre and checks: the starting kit; that the server refuses a gun hit without
// a gun, an item it does not have, a recipe without materials; equipping; dropping onto the ground (a pile other players
// see) and taking it back; drinking; crafting; that the character is the same after reconnecting; that giving it up ends it.
import fsMeta from 'node:fs';
const base = process.argv[2] || 'http://localhost:8080';
const ws0 = base.replace(/^http/, 'ws');
const name = 'chk_' + Date.now().toString(36).slice(-6);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };

const acct = async () => { const r = await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); return r.json(); };
function connect(token) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${ws0}/ws?token=${encodeURIComponent(token)}&mode=game`);
    const S = { ws, char: null, msgs: [], conts: [], notes: [], events: [], send: (m) => ws.send(JSON.stringify(m)) };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;          // binary zombie / player updates (server/zsnap.go): not needed here
      const m = JSON.parse(e.data); S.msgs.push(m);
      if (m.t === 'welcome') { S.welcome = m; S.char = m.char; res(S); }
      if (m.t === 'char') S.char = m.c;
      if (m.t === 'vit' && S.char) Object.assign(S.char, m);
      if (m.t === 'cont') S.conts.push(m);
      if (m.t === 'note') S.notes.push(m.text);
      if (m.t === 'ev') S.events.push(...m.e);
      if (m.t === 'die') S.died = m.cause;
    };
    ws.onerror = rej;
  });
}
const has = (S, id) => S.char.inv.filter((i) => i.id === id);
const until = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100); } return false; };

const sess = await acct();
let S = await connect(sess.token);
check('a new account has no character', S.welcome.char == null);
const sp = (() => { const s = JSON.parse(fsMeta.readFileSync(new URL('../public/world/meta.json', import.meta.url))).spawns.find((q) => q.name === 'City Centre'); return { x: s.x, y: s.y, z: s.z }; })();   // City Centre spawn (public/world/meta.json: follows the terrain)
S.send({ t: 'spawn', ...sp, occ: 'builder' });
await until(() => S.char);
check('builder kit from the server', S.char && has(S, 'hammer').length === 1 && has(S, 'nails')[0]?.q === 12 && has(S, 'water').length === 1, S.char && S.char.inv.map((i) => i.id));
check('clothes worn, hammer in hand', S.char.worn.torso > 0 && S.char.worn.feet > 0 && S.char.primary === has(S, 'hammer')[0].uid);
check('carpentry level 3', S.char.skills.carpentry.lv === 3);
// keep reporting the position so the server keeps the player in the world (and loads the tiles around)
const pos = setInterval(() => S.send({ t: 'pos', x: sp.x, y: sp.y, z: sp.z, yaw: 0, pitch: 0, cr: false, lt: '', car: false }), 100);

// refused: an item it does not have, a gun hit without a gun, a recipe without materials
const n0 = S.char.inv.length;
S.send({ t: 'use', uid: 2 ** 41 + 12345 }); S.send({ t: 'fire' }); S.send({ t: 'craft', id: 'spear' });
await wait(600);
check('unknown item / no gun / missing materials change nothing', S.char.inv.length === n0 && has(S, 'spear').length === 0);

// equip: the hammer goes away, then comes back
const hammer = has(S, 'hammer')[0].uid;
S.send({ t: 'equip', uid: hammer }); await until(() => S.char.primary === 0);
check('put the hammer away', S.char.primary === 0);
S.send({ t: 'equip', uid: hammer }); await until(() => S.char.primary === hammer);
check('hammer back in hand', S.char.primary === hammer);

// drink: one sip
const water = has(S, 'water')[0]; const u0 = water.u;
S.send({ t: 'use', uid: water.uid }); await until(() => has(S, 'water')[0]?.u === u0 - 1);
check('drinking takes one use', has(S, 'water')[0]?.u === u0 - 1, { before: u0, after: has(S, 'water')[0]?.u });

// drop 5 nails onto the ground (waits for the tile to be loaded on the server), take them back
const nails = has(S, 'nails')[0];
let pile = null;
// the server ignores the drop until the area is generated; resend only while the nails are still all in the inventory, so a
// slow first answer does not drop them twice
for (let k = 0; k < 60 && !pile; k++) {
  const q0 = has(S, 'nails')[0]?.q;
  if (q0 === 12) { S.conts.length = 0; S.send({ t: 'drop', uid: nails.uid, q: 5, x: sp.x + 0.5, z: sp.z }); }
  await until(() => S.conts.some((c) => c.upd && c.id.startsWith('g:')), 1000);
  pile = S.conts.find((c) => c.upd && c.id.startsWith('g:'));
}
// (the world is persistent: an earlier run may have left a pile here, so check what changed)
check('dropped 5 nails into a ground pile', pile && pile.items.some((i) => i.id === 'nails' && i.q >= 5) && has(S, 'nails')[0]?.q === 7, pile && { id: pile.id, items: pile.items });
check('the pile is announced to players near', S.events.some((e) => e.t === 'pile' && e.s === pile?.id && e.v >= 1));
if (pile) {
  const inPile = pile.items.find((i) => i.id === 'nails'), nPile = inPile.q;
  S.conts.length = 0; S.send({ t: 'take', uid: inPile.uid }); await until(() => S.conts.some((c) => c.upd));
  check('took them back', has(S, 'nails')[0]?.q === 7 + nPile, has(S, 'nails')[0]?.q);
  const n1 = has(S, 'nails')[0]?.q;
  S.send({ t: 'take', uid: inPile.uid }); await wait(400);
  check('taking the same nails twice gives nothing', has(S, 'nails')[0]?.q === n1);
  S.conts.length = 0; S.send({ t: 'takeall' }); await until(() => S.conts.some((c) => c.upd)); await wait(300);
  check('emptied: the pile is gone', S.events.some((e) => e.t === 'pile' && e.s === pile.id && !e.v));
  S.send({ t: 'contclose' });
}

// craft a spear: needs a plank and a knife. Not carried -> refused; the barricade path gives planks only with a hammer on a real window
S.send({ t: 'craft', id: 'campfire' }); await wait(400);
check('campfire kit refused without planks', has(S, 'campfirekit').length === 0);

// a fall the browser saw: the server applies it, and fractures a leg
S.send({ t: 'hurt', amt: 20, cause: 'a fall', inj: 'fracture', zone: 'legs' }); await until(() => S.char.hp <= 80.5 && S.char.inj.length > 0);
check('reported fall: hp and a fracture', S.char.hp <= 80.5 && S.char.inj.some((j) => j.type === 'fracture'), { hp: S.char.hp, inj: S.char.inj.map((j) => j.type) });

// reconnect: the same character (inventory, wound) comes back from the database
const before = JSON.stringify(S.char.inv.map((i) => [i.uid, i.id, i.q, i.u]));
clearInterval(pos); S.ws.close(); await wait(800);
S = await connect(sess.token);
check('character kept across a reconnect', S.welcome.char && JSON.stringify(S.welcome.char.inv.map((i) => [i.uid, i.id, i.q, i.u])) === before && S.welcome.char.inj.some((j) => j.type === 'fracture'));

// giving up the character ends it; a new one starts fresh
S.send({ t: 'respawn' }); S.send({ t: 'spawn', ...sp, occ: 'nurse' }); await until(() => S.char && S.char.occ === 'nurse');
check('a new character (nurse) replaces the old one', S.char.occ === 'nurse' && has(S, 'bandage')[0]?.q === 3 && S.char.inj.length === 0);
S.ws.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
