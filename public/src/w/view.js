// World viewer: free-fly / walk camera over the streamed world. No game systems; used to build and check the world.
// URL: world.html?x=&z=&h=(eye height above ground)&y=(absolute)&yaw=&pitch=&time=&day=&seed=&lights=&gen=1&weather=clear|rain|fog&rings=&fov=&hud=0&phys=1
// Keys: WASD move, drag look, G walk/fly, Q/Z down/up (fly), [ ] time -/+ 30 min, , . day -/+ 1, P drop a generator here,
//       E use (doors, light switches, board up / take boards off a window), V smash a window.
// day = days since the outbreak (power fails district by district, see power.js); lights = size of the real-light pool.
import * as THREE from 'three';
import { Env } from './env.js';
import { Post } from './post.js';
import { Mats } from './mats.js';
import { World } from './world.js';
import { Power } from './power.js';
import { LightPool } from './lights.js';
import { serverAvailable, login, logout, Net } from './net.js';

const q = new URLSearchParams(location.search); const num = (k, d) => (q.has(k) && !isNaN(+q.get(k)) ? +q.get(k) : d);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = q.get('shadows') !== '0'; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(num('fov', 50.5), innerWidth / innerHeight, 0.2, 9000);
let post = new Post(renderer, innerWidth, innerHeight);
const env = new Env(renderer, scene, post);
const mats = new Mats(renderer);
const world = new World(scene, mats, { rings: num('rings', 5) }); if (q.get('phys') === '1') world.physics = true;   // &phys=1: the tiles as the game builds them (metro camps, collision)
const meta = await world.init();
const power = new Power(meta.districts || ['Outskirts'], num('seed', 1)); world.power = power;
const pool = new LightPool(scene, num('lights', 8));
if (q.has('stairs')) world.stairStyle = num('stairs', 0);                // debug: force one stair look everywhere
let day = num('day', 0);
if (q.has('gen')) power.addGenerator(num('x', 0), num('z', 0));          // test: a generator running at the start position

const st = { x: num('x', 0), z: num('z', 0), h: num('h', 1.7), y: q.has('y') ? num('y', 0) : null, yaw: num('yaw', 0) * Math.PI / 180, pitch: num('pitch', 0) * Math.PI / 180, walk: !q.has('y') };
let hours = num('time', 13); const weather = q.get('weather') || 'clear';
env.override = {}; for (const [k, v] of q) if (k.startsWith('c.') && !isNaN(+v)) env.override[k.slice(2)] = +v;      // look-dev overrides, e.g. &c.ao=0
env.set(hours, weather); mats.setEmissive(env.C.windows, env.C.lamps);
window.__view = { st, env, world, camera, scene, renderer, mats, power, pool, setTime: (h) => { hours = h; env.set(h, weather); mats.setEmissive(env.C.windows, env.C.lamps); }, setDay: (d) => { day = d; } };

const keys = new Set(); let drag = false;
const toast = document.createElement('div'); toast.id = 'toast'; document.body.appendChild(toast);
toast.style.cssText = 'position:fixed;left:50%;top:14%;transform:translateX(-50%);font:15px/1.4 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;pointer-events:none;text-align:center;white-space:pre;opacity:0;transition:opacity .6s';
let toastUntil = 0; const say = (msg) => { toast.textContent = msg; toast.style.opacity = 1; toastUntil = performance.now() + 4500; };
// ---------------------------------------------------------------- multiplayer (only when served by the Go server)
let net = null, netStatus = '', serverGens = [];
const online = q.get('offline') !== '1' && await serverAvailable();
if (online) {
  const session = await login();
  await new Promise((resolve) => {
    let first = true;
    net = new Net(scene, session, {
      onWelcome: (m) => {
        day = m.clock.day; hours = m.clock.hours; net.rate = m.clock.rate; env.set(hours, weather); mats.setEmissive(env.C.windows, env.C.lamps);
        serverGens = m.gens || []; syncGens();
        if (first && m.spawn && !q.has('x')) { st.x = m.spawn.x; st.z = m.spawn.z; st.yaw = m.spawn.yaw || 0; st.walk = true; }
        else if (first && !m.spawn && !q.has('x')) { const sp = (meta.spawns || [])[3] || { x: 0, z: 0 }; st.x = sp.x; st.z = sp.z; }
        say(`Welcome, ${m.name}. ${m.players.length ? m.players.length + ' other survivor' + (m.players.length > 1 ? 's' : '') + ' online.' : 'Nobody else is online.'}`);
        if (first) { first = false; resolve(); }
      },
      onSet: (k, path, value, mine) => { if (!mine) applySet(k, path, value); },
      onTiles: (states) => { for (const k in states) { const S = world.tileState(k), d = states[k]; for (const part of ['rooms', 'windows', 'doors']) if (d[part]) S[part] = JSON.parse(JSON.stringify(d[part])); world.rebuildTile(k); } },
      onGens: (g) => { serverGens = g; syncGens(); say('A generator started up'); },
      onClock: (c) => { day = c.day; hours = c.hours; net.rate = c.rate; },
      onChat: (name, text) => say(`${name}: ${text}`),
      onKick: (reason) => { say(reason); if (/expired/.test(reason)) setTimeout(() => location.reload(), 1500); },
      onStatus: (text) => { netStatus = text; },
    });
    window.__view.net = net;
  });
}
// generators from the server: fuel follows the shared clock
function syncGens() {
  const td = day + hours / 24, before = power.gens.length;
  power.gens = serverGens.map((g, i) => ({ id: i + 1, x: g.x, z: g.z, r: g.r, until: g.until, fuel: Math.max(0, (g.until - td) * 24), on: true }));
  for (const g of power.gens) if (g.fuel > 0) world.rebuildNear(g.x, g.z, g.r + 2);
  return before;
}
const STATE_TEXT = { outage: 'power cut', restored: 'power back', brownout: 'brownout: the grid is failing', blackout: 'the power is gone for good' };
// moving through time announces the grid events in between (only the last few, if many)
function shiftTime(dh) {
  const t0 = day + hours / 24; hours += dh; while (hours >= 24) { hours -= 24; day++; } while (hours < 0) { hours += 24; day = Math.max(0, day - 1); }
  env.set(hours, weather); mats.setEmissive(env.C.windows, env.C.lamps);
  const t1 = day + hours / 24; if (t1 > t0) {
    const ev = power.events(t0, t1).slice(-3).map((e) => `${power.names[e.di]}: ${STATE_TEXT[e.state]}`);
    const dry = power.gens.filter((g) => g.fuel > 0); power.run(t1 - t0);                       // generators burn fuel as time passes
    for (const g of dry) if (g.fuel <= 0) { ev.push('A generator ran out of fuel'); world.rebuildNear(g.x, g.z, g.r + 2); }
    if (ev.length) say(ev.join('\n'));
  }
}
const chatBox = document.createElement('input'); chatBox.id = 'chat'; chatBox.maxLength = 200; chatBox.placeholder = 'Say something (Enter to send, Esc to cancel)'; document.body.appendChild(chatBox);
chatBox.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { if (chatBox.value.trim() && net) net.chat(chatBox.value.trim()); chatBox.value = ''; chatBox.style.display = 'none'; } if (e.key === 'Escape') { chatBox.value = ''; chatBox.style.display = 'none'; } });
addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && net) { chatBox.style.display = 'block'; chatBox.focus(); e.preventDefault(); return; }
  if (e.code === 'KeyL' && e.shiftKey && net) { logout(); location.reload(); return; }
  keys.add(e.code); if (e.code === 'KeyG') { st.walk = !st.walk; if (!st.walk) st.y = camera.position.y; }
  if (net && /Bracket|Period|Comma/.test(e.code)) { say('Time is shared on the server'); return; }
  if (e.code === 'BracketRight') shiftTime(0.5); if (e.code === 'BracketLeft') shiftTime(-0.5);
  if (e.code === 'Period') shiftTime(24); if (e.code === 'Comma') shiftTime(-24);
  if (e.code === 'KeyE' || e.code === 'KeyV') useTarget(e.code);
  if (e.code === 'KeyP' && net) { net.generator(camera.position.x, camera.position.z); return; }
  if (e.code === 'KeyP') { const g = power.addGenerator(camera.position.x, camera.position.z); world.rebuildNear(g.x, g.z, g.r + 2); say(`Generator running here: ${g.r} m, ${g.fuel} h of fuel`); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
renderer.domElement.addEventListener('mousedown', () => { drag = true; }); addEventListener('mouseup', () => { drag = false; });
addEventListener('mousemove', (e) => { if (!drag) return; st.yaw -= e.movementX * 0.0025; st.pitch = Math.max(-1.5, Math.min(1.5, st.pitch - e.movementY * 0.0025)); });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); post.dispose(); post = new Post(renderer, innerWidth, innerHeight); env.post = post; env.apply(); });

// ---------------------------------------------------------------- interaction: doors, light switches, windows
const useEl = document.getElementById('use'), swings = new Map();          // leaf id -> { t, leaf, from, to, s }
const OPEN = 1.62, REACH = 2.4;
let target = null;
function findTarget() {
  const p = camera.position, fx = -Math.sin(st.yaw) * Math.cos(st.pitch), fy = Math.sin(st.pitch), fz = -Math.cos(st.yaw) * Math.cos(st.pitch);
  let best = null, bs = 0;
  for (const o of world.partsNear(p.x, p.z, REACH + 1)) {
    const dx = o.x - p.x, dy = o.y - p.y, dz = o.z - p.z, d = Math.hypot(dx, dy, dz); if (d > REACH || d < 0.05) continue;
    const dot = (dx * fx + dy * fy + dz * fz) / d; const need = o.kind === 'switch' ? 0.9 : 0.8; if (dot < need) continue;
    const score = dot - d * 0.08 + (o.kind === 'switch' ? 0.05 : 0); if (score > bs) { bs = score; best = o; }
  }
  return best;
}
// One change to the shared world: path rooms/<bid>/<room> = bool, windows/<bid>/<win> = {broken, boards}, doors/<leaf id> = angle.
// Used for my own actions (then sent to the server, if online) and for changes other players make.
function applySet(k, path, value) {
  const S = world.tileState(k), t = world.tiles.get(k);
  if (path[0] === 'doors') {
    S.doors[path[1]] = value; const leaf = t && t.parts && t.parts.leaves.find((l) => l.id === path[1]);
    if (leaf && Math.abs((leaf.open || 0) - value) > 0.01) swings.set(leaf.id, { t, leaf, from: leaf.open || 0, to: value, s: 0 });
    return;
  }
  const bag = S[path[0]] || (S[path[0]] = {}); (bag[path[1]] || (bag[path[1]] = {}))[path[2]] = value;
  if (t && t.parts && path[0] === 'rooms') for (const w of t.parts.switches) if (w.id === path[1] + ':' + path[2]) w.on = value;
  world.rebuildTile(k);
}
function change(k, path, value) { applySet(k, path, value); if (net) net.set(k, path, value); }
function useTarget(code) {
  const o = target; if (!o) return; const k = world.key(o.t.tx, o.t.tz), S = world.tileState(k), r = o.rec, [bid, ...rest] = r.id.split(':'), key = rest.join(':');
  if (o.kind === 'door' && code === 'KeyE') change(k, ['doors', r.id], (r.open || 0) > 0.3 ? 0 : OPEN);
  if (o.kind === 'switch' && code === 'KeyE') change(k, ['rooms', bid, key], !r.on);
  if (o.kind === 'window') {
    const cur = (S.windows[bid] && S.windows[bid][key]) || { broken: r.broken, boards: r.boards };
    if (code === 'KeyV' && !cur.broken) { change(k, ['windows', bid, key], { ...cur, broken: true }); say('Glass breaks. That was loud.'); }
    if (code === 'KeyE') { const side = Math.sin(r.yaw) * (camera.position.x - o.x) + Math.cos(r.yaw) * (camera.position.z - o.z) >= 0 ? 1 : -1; change(k, ['windows', bid, key], { ...cur, boards: cur.boards ? 0 : side }); }
  }
}
function updateUse(dt) {
  for (const [id, a] of swings) { a.s = Math.min(1, a.s + dt / 0.45); const e = a.s < 0.5 ? 2 * a.s * a.s : 1 - (-2 * a.s + 2) ** 2 / 2; world.swingLeaf(a.t, a.leaf, a.from + (a.to - a.from) * e); if (a.s >= 1) swings.delete(id); }
  target = findTarget(); const r = target && target.rec;
  useEl.innerHTML = !target ? '' : target.kind === 'door' ? `<b>E</b> ${(r.open || 0) > 0.3 ? 'close' : 'open'} door`
    : target.kind === 'switch' ? `<b>E</b> switch the light ${r.on ? 'off' : 'on'}` + (power.at(r.di < 0 ? 0 : r.di, target.x, target.z, day + hours / 24) <= 0 && r.di >= 0 ? '  (no power here)' : '')
    : `<b>E</b> ${r.boards ? 'take the boards off' : 'board up the window'}` + (r.broken ? '' : `     <b>V</b> smash the glass`);
}
window.__view_use = { find: () => target, use: useTarget };

const hud = document.getElementById('hud'); if (q.get('hud') === '0') { for (const id of ['hud', 'view', 'use', 'dot']) document.getElementById(id).style.display = 'none'; }
// look direction + a link that reproduces this exact view (paste it to report a bug at this spot)
const lookEl = document.getElementById('look'), copyBtn = document.getElementById('copy');
const deg = (r) => Math.round(((r * 180 / Math.PI) % 360 + 540) % 360 - 180);
function viewLink() {
  const p = new URLSearchParams(); const r1 = (v) => (Math.round(v * 10) / 10).toString();
  p.set('x', r1(st.x)); p.set('z', r1(st.z));
  if (st.walk) p.set('h', r1(st.h)); else p.set('y', r1(camera.position.y));
  p.set('yaw', String(deg(st.yaw))); p.set('pitch', String(deg(st.pitch))); p.set('time', String(Math.round(hours * 100) / 100)); p.set('day', String(day));
  for (const k of ['weather', 'seed', 'rings', 'fov']) if (q.has(k)) p.set(k, q.get(k));
  return location.origin + location.pathname + '?' + p.toString();
}
copyBtn.addEventListener('mousedown', (e) => e.stopPropagation()); window.__view.viewLink = viewLink;
copyBtn.addEventListener('click', async () => {
  const link = viewLink(); let ok = false;
  try { await navigator.clipboard.writeText(link); ok = true; } catch (e) {
    const ta = document.createElement('textarea'); ta.value = link; document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove();
  }
  copyBtn.textContent = ok ? 'Copied!' : 'Copy failed'; if (!ok) prompt('Copy this link:', link);
  setTimeout(() => { copyBtn.textContent = 'Copy view link'; }, 1500);
});
const clock = new THREE.Clock(); let frames = 0, t0 = performance.now(), fps = 0, readyFrames = 0, lastGround = 0;
renderer.info.autoReset = false;
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.1, clock.getDelta()), t = clock.elapsedTime;
  // heading: yaw 0 looks north (-z), positive yaw turns left (west)
  const sp = (keys.has('ShiftLeft') ? 60 : 8) * dt * (st.walk ? 1 : 4);
  const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
  if (keys.has('KeyW')) { st.x += fx * sp; st.z += fz * sp; } if (keys.has('KeyS')) { st.x -= fx * sp; st.z -= fz * sp; }
  if (keys.has('KeyA')) { st.x += fz * sp; st.z -= fx * sp; } if (keys.has('KeyD')) { st.x -= fz * sp; st.z += fx * sp; }
  if (!st.walk) { if (keys.has('KeyZ')) st.y += sp; if (keys.has('KeyQ')) st.y -= sp; }
  const g = world.ground(st.x, st.z); if (g !== null) lastGround = g;
  camera.position.set(st.x, st.walk || st.y === null ? lastGround + st.h : st.y, st.z);
  camera.rotation.set(st.pitch, st.yaw, 0, 'YXZ');
  if (net && net.rate) {                                              // shared clock keeps running between server updates
    hours += dt * net.rate; while (hours >= 24) { hours -= 24; day++; }
    if ((frames & 31) === 0) { env.set(hours, weather); mats.setEmissive(env.C.windows, env.C.lamps); for (const g of power.gens) g.fuel = Math.max(0, (g.until - (day + hours / 24)) * 24); }
  }
  world.update(camera.position); { const di = world.districtAt(camera.position.x, camera.position.z); env.update(camera, t, lastGround, power.at(di, camera.position.x, camera.position.z, day + hours / 24)); }
  if (net) net.update(dt, camera.position, { ...st, eye: st.walk ? st.h : 0 }, world);
  // power: district supply x brownout flicker drives every lit material and the real-light pool
  const td = day + hours / 24, genOn = power.gens.some((g2) => g2.on && g2.fuel > 0);
  const supply = (di, x, z) => (di < 0 ? (genOn ? 1 : 0) : power.at(di, x, z, td));
  const flick = (di) => (di < 0 ? 1 : power.flicker(di, td, t));
  mats.setPower((tag) => (tag === 'g' ? (genOn ? 1 : 0) : power.level(+tag, td) * power.flicker(+tag, td, t)));
  pool.update(world, camera.position, supply, flick, Math.min(1, env.C.lamps), dt);
  updateUse(dt);
  if (toastUntil && performance.now() > toastUntil) { toast.style.opacity = 0; toastUntil = 0; }
  renderer.info.reset(); post.render(scene, camera, t);
  frames++; const now = performance.now();
  if (now - t0 > 500) { fps = Math.round(frames * 1000 / (now - t0)); frames = 0; t0 = now;
    const di = world.districtAt(st.x, st.z), td = day + hours / 24, d = power.d[di];
    const hh = Math.floor(hours), mm = Math.round((hours - hh) * 60), when = d ? (td < d.fail ? `blackout on day ${Math.floor(d.fail)}` : `dark since day ${Math.floor(d.fail)}`) : '';
    hud.textContent = (net ? `${net.session.name}  ${netStatus}  ${net.count} online   ` : '') + `x ${st.x.toFixed(0)}  z ${st.z.toFixed(0)}  y ${camera.position.y.toFixed(1)}  ${fps} fps  ${renderer.info.render.calls} calls  ${(renderer.info.render.triangles / 1e6).toFixed(2)}M tris  ${world.pending ? 'loading ' + world.pending : ''}\n` +
      `day ${day}  ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}   ${power.names[di] || ''}: ${power.state(di, td)} (${when})   real lights ${pool.active}${power.gens.length ? '   generators ' + power.gens.length : ''}`;
    lookEl.textContent = `yaw ${deg(st.yaw)}°  pitch ${deg(st.pitch)}°  ${st.walk ? 'walk' : 'fly'}`; }
  window.__stats = { fps, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, tiles: world.tiles.size, pending: world.pending };
  readyFrames = world.ready && g !== null ? readyFrames + 1 : 0;
  if (!window.__ready && readyFrames > 12) window.__ready = true;
});
