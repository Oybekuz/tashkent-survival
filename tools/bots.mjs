// Load test: simulated players. N bots log in, spawn around the district spawn points and walk the streets like players: a
// position report 10 times a second at walking or running pace on the terrain, game-state subscriptions for the tiles around
// them, a new heading whenever the server corrects them (a wall), a new character when one dies. Every 10 s it prints what the
// bots receive and the server's load from /api/status (busy share of the game loop, tick time).
//   node tools/bots.mjs <count> [base=http://localhost:8080] [seconds=120] [spread=300 m around a spawn point]
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const [N = 10, base = 'http://localhost:8080', secs = 120, spread = 300] = process.argv.slice(2).map((v, i) => (i === 1 ? v : +v));
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json'), 'utf8'));
const TILE = 256, CELL = 2, NS = 129, NA = 131;

// terrain heights, decoded as server/game/tiledata.go LoadTerrain
const terr = new Map();
function terrain(tx, tz) {
  const k = tx + '_' + tz; if (terr.has(k)) return terr.get(k);
  let h = null; const f = path.join(ROOT, 'public/world/tiles', k + '.bin.gz');
  if (fs.existsSync(f)) {
    const b = zlib.gunzipSync(fs.readFileSync(f)), d = (i) => b.readInt16LE(i * 2); h = new Float32Array(NA * NA);
    for (let j = 0; j < NA; j++) { let q = j === 0 ? d(0) : Math.round(h[(j - 1) * NA] * 100) + d(j * NA); h[j * NA] = q / 100; for (let i = 1; i < NA; i++) { q += d(j * NA + i); h[j * NA + i] = q / 100; } }
  }
  terr.set(k, h); return h;
}
function ground(x, z) {
  const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), h = terrain(tx, tz); if (!h) return null;
  const fx = Math.min(Math.max((x - tx * TILE) / CELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max((z - tz * TILE) / CELL, 0), NS - 1.0001) + 1;
  const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, c = fz - j, o = j * NA + i;
  return (h[o] * (1 - a) + h[o + 1] * a) * (1 - c) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * c;
}

const stats = { msgs: 0, bytes: 0, fixes: 0, deaths: 0, kicks: 0, types: {} }, bots = [];
async function token(i) {                    // the login rate limit is per address: each bot its own (X-Forwarded-For counts from this machine)
  const name = 'lbot' + i;
  for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', headers: { 'X-Forwarded-For': `10.77.${i >> 8}.${i & 255}` }, body: JSON.stringify({ name, password: 'loadtest1' }) }); if (r.ok) return (await r.json()).token; }
  throw new Error('no account for ' + name);
}
function spawnPoint(i) {
  const sp = meta.spawns[i % meta.spawns.length];
  for (let k = 0; k < 50; k++) { const a = Math.random() * 6.283, r = Math.random() * spread, x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r, y = ground(x, z); if (y !== null) return { x, y, z }; }
  return { x: sp.x, y: sp.y, z: sp.z };
}
function start(i, tok) {
  const b = { i, ws: new WebSocket(base.replace(/^http/, 'ws') + '/ws?token=' + tok + '&mode=game'), pos: null, yaw: Math.random() * 6.283, run: false, subs: new Set(), tile: '', open: false };
  const send = (m) => { if (b.ws.readyState === 1) b.ws.send(JSON.stringify(m)); };
  const spawn = () => { b.pos = spawnPoint(i); send({ t: 'spawn', ...b.pos, occ: 'builder' }); b.subs.clear(); b.tile = ''; };
  b.ws.onopen = () => { b.open = true; };
  b.ws.onclose = () => { b.open = false; };
  b.ws.binaryType = 'arraybuffer';
  b.ws.onmessage = (e) => {
    if (typeof e.data !== 'string') { const n = e.data.byteLength, k = new Uint8Array(e.data, 0, 1)[0] === 2 ? 'players' : 'z'; stats.msgs++; stats.bytes += n; stats.types[k] = (stats.types[k] || 0) + n; return; }   // binary: zombies and players near (server/zsnap.go)
    const s = e.data; stats.msgs++; stats.bytes += s.length; let m; try { m = JSON.parse(s); } catch { return; }
    stats.types[m.t] = (stats.types[m.t] || 0) + s.length;
    if (m.t === 'welcome') { if (m.char && !m.char.dead && m.spawn) b.pos = { x: m.spawn.x, y: m.spawn.y, z: m.spawn.z }; else spawn(); }
    else if (m.t === 'fix') { stats.fixes++; if (b.pos) { b.pos = { x: m.x, y: m.y, z: m.z }; b.yaw += 1.57 + Math.random() * 3.14; } }
    else if (m.t === 'kick') stats.kicks++;
    else if ((m.t === 'char' && m.char && m.char.dead) || (m.t === 'welcome' && m.char && m.char.dead)) { stats.deaths++; send({ t: 'respawn' }); spawn(); }
  };
  b.step = () => {
    if (!b.open || !b.pos) return;
    if (Math.random() < 0.02) b.yaw += (Math.random() - 0.5) * 2; if (Math.random() < 0.01) b.run = !b.run;
    const v = (b.run ? 4.5 : 1.5) * 0.1, x = b.pos.x - Math.sin(b.yaw) * v, z = b.pos.z - Math.cos(b.yaw) * v, y = ground(x, z);
    if (y === null) { b.yaw += 3.14; return; }
    b.pos = { x, y: Math.max(y, b.pos.y - 0.4), z };
    send({ t: 'pos', x: +x.toFixed(2), y: +b.pos.y.toFixed(2), z: +z.toFixed(2), yaw: +b.yaw.toFixed(3), pitch: 0, cr: false, lt: '', car: false });
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), tk = tx + '_' + tz;
    if (tk !== b.tile) {        // the tiles around me, as the game's near ring
      b.tile = tk; const want = [];
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const k = (tx + dx) + '_' + (tz + dz); if (!b.subs.has(k)) { b.subs.add(k); want.push(k); } }
      if (want.length) send({ t: 'gsub', tiles: want });
    }
  };
  bots.push(b);
}

for (let i = 0; i < N; i++) { start(i, await token(i)); await new Promise((r) => setTimeout(r, 100)); }
const tick = setInterval(() => { for (const b of bots) b.step(); }, 100);
const t0 = Date.now(); let last = { ...stats, t: t0 };
const report = setInterval(async () => {
  const now = Date.now(), dt = (now - last.t) / 1000; let st = {}; try { st = await (await fetch(base + '/api/status')).json(); } catch { }
  const on = bots.filter((b) => b.open).length, L = st.load || {};
  console.log(`[${Math.round((now - t0) / 1000)} s] bots ${on}/${N} | server: ${st.players} players, loop busy ${L.busy ?? '?'} %, tick ${L.tickMs ?? '?'} ms (worst ${L.tickMaxMs ?? '?'}) | per bot in: ${(((stats.bytes - last.bytes) / dt / Math.max(1, on)) / 1024).toFixed(1)} KB/s, ${((stats.msgs - last.msgs) / dt / Math.max(1, on)).toFixed(1)} msg/s | fixes ${((stats.fixes - last.fixes) / dt).toFixed(1)}/s, deaths ${stats.deaths}, kicks ${stats.kicks}`);
  last = { ...stats, t: now };
}, 10000);
setTimeout(() => {
  clearInterval(tick); clearInterval(report); for (const b of bots) b.ws.close();
  const top = Object.entries(stats.types).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${(v / 1024 / 1024).toFixed(1)} MB`).join(', ');
  console.log(`done: ${(stats.bytes / 1024 / 1024).toFixed(1)} MB received; by type: ${top}`); setTimeout(() => process.exit(0), 500);
}, secs * 1000);
