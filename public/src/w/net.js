// Multiplayer client for the Go server (server/): login, one shared world, other players, shared changes.
// Works only when the page is served by the Go server (/api/status answers); otherwise the viewer stays single-player.
import * as THREE from 'three';
import { TILE } from './tilebuild.js';

export async function serverAvailable() {
  try { const r = await fetch('/api/status', { cache: 'no-store' }); return r.ok && (await r.json()).players !== undefined; } catch (e) { return false; }
}

// Login / register overlay. Resolves with { token, name }. A saved token is reused until the server refuses it.
export function login() {
  return new Promise((resolve) => {
    let saved = null; try { saved = JSON.parse(localStorage.getItem('tashkent.session') || 'null'); } catch (e) { saved = null; }
    if (saved && saved.token) { resolve(saved); return; }
    const el = document.createElement('div'); el.id = 'login';
    el.innerHTML = `<form><h1>Toshkent</h1><p>One city, everyone in it. Log in or create a survivor.</p>
      <input name="name" placeholder="Name" autocomplete="username" maxlength="20" required>
      <input name="password" type="password" placeholder="Password (6+ characters)" autocomplete="current-password" required>
      <div class="row"><button name="login" type="submit">Log in</button><button name="register" type="button">Create account</button></div>
      <p class="err"></p></form>`;
    document.body.appendChild(el);
    const f = el.querySelector('form'), err = el.querySelector('.err');
    const go = async (what) => {
      err.textContent = '';
      try {
        const r = await fetch('/api/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name.value.trim(), password: f.password.value }) });
        const d = await r.json(); if (!r.ok) { err.textContent = d.error || 'failed'; return; }
        try { localStorage.setItem('tashkent.session', JSON.stringify(d)); } catch (e) { /* private window: stays logged in for this page only */ }
        el.remove(); resolve(d);
      } catch (e) { err.textContent = 'cannot reach the server'; }
    };
    f.addEventListener('submit', (e) => { e.preventDefault(); go('login'); });
    f.register.addEventListener('click', () => go('register'));
    for (const i of el.querySelectorAll('input')) i.addEventListener('keydown', (e) => e.stopPropagation());
    f.name.focus();
  });
}
export function logout() { try { localStorage.removeItem('tashkent.session'); } catch (e) { /* ignore */ } }

// Other players: a simple figure (legs, body, head) per player with a name tag, smoothly following the server's positions.
// In the game (tagOnly) the figure is just the name tag: the body is drawn with the zombies' instanced bodies (public/src/mp.js).
function figure(name, hue, tagOnly) {
  const g = new THREE.Group(); const col = new THREE.Color().setHSL(hue, 0.35, 0.42);
  if (!tagOnly) {
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 }), skin = new THREE.MeshStandardMaterial({ color: 0xc89a78, roughness: 0.7 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 4, 10), mat); body.position.y = 1.18;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), skin); head.position.y = 1.68;
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.8, 0.2), dark); legs.position.y = 0.42;
  for (const m of [body, head, legs]) { m.castShadow = true; g.add(m); }
  }
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = '600 30px system-ui, sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,0.45)'; const w = Math.min(250, x.measureText(name).width + 24); x.fillRect(128 - w / 2, 10, w, 44);
  x.fillStyle = '#fff'; x.fillText(name, 128, 43);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); tag.scale.set(1.2, 0.3, 1); tag.position.y = 2.1; tag.renderOrder = 10; g.add(tag); g.userData.tag = tag;
  return g;
}

export class Net {
  // hooks: { onWelcome(w), onSet(tile, path, value, mine), onTiles(states), onGens(gens), onClock(c), onChat(name, text), onKick(reason), onStatus(text), onBinary(arrayBuffer) }
  // opts.mode 'game': the game client (server-side simulation, server/gamenet.go); messages Net does not know go to hooks.onGame
  constructor(scene, session, hooks, opts = {}) {
    this.mode = opts.mode || ''; this.scene = scene; this.session = session; this.h = hooks; this.others = new Map(); this.id = null; this.subbed = new Set(); this.sendT = 0; this.ready = false;
    this.connect();
  }
  connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(this.session.token)}${this.mode ? '&mode=' + this.mode : ''}`); this.ws = ws;
    ws.binaryType = 'arraybuffer';                               // the game server's zombie updates are binary (server/zsnap.go)
    ws.onmessage = (e) => { this.quiet = 0; if (typeof e.data !== 'string') { if (new Uint8Array(e.data, 0, 1)[0] === 2) this.playersBin(e.data); else if (this.h.onBinary) this.h.onBinary(e.data); return; } let m; try { m = JSON.parse(e.data); } catch (x) { return; } this.onMsg(m); };
    ws.onclose = (e) => {
      this.ready = false; this.h.onStatus && this.h.onStatus('disconnected');
      if (this.kicked) return;
      if (e.code === 1006 && !this.everOpen) { logout(); this.h.onKick && this.h.onKick('session expired, log in again'); return; }
      this.backoff = Math.min(8000, (this.backoff || 700) * 1.6);   // reconnect: soon, then less often
      setTimeout(() => this.connect(), this.backoff);
    };
    ws.onopen = () => { this.everOpen = true; this.quiet = 0; this.h.onStatus && this.h.onStatus('online'); };
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  onMsg(m) {
    switch (m.t) {
      case 'welcome': this.id = m.id; this.ready = true; this.backoff = 0; this.pq = new Map(); for (const p of m.players) this.add(p.id, p.name, p); this.subbed.clear(); this.h.onWelcome && this.h.onWelcome(m); break;
      case 'join': this.add(m.id, m.name); this.h.onJoin && this.h.onJoin(m.name); break;
      case 'leave': { const o = this.others.get(m.id); if (o) { this.scene.remove(o.g); this.others.delete(m.id); this.h.onLeave && this.h.onLeave(o.name); } break; }
      case 'players': for (const [id, x, y, z, yaw, pitch, fl] of m.p) { const o = this.others.get(id); if (o) { o.tx = x; o.ty = y; o.tz = z; o.tyaw = yaw; o.pitch = pitch || 0; o.fl = fl || 0; o.seen = performance.now(); if (!o.placed) { o.g.position.set(x, y, z); o.placed = true; } } } break;
      case 'tiles': this.h.onTiles && this.h.onTiles(m.states); break;
      case 'set': this.h.onSet && this.h.onSet(m.tile, m.path, m.value, m.by === this.id); break;
      case 'gens': this.h.onGens && this.h.onGens(m.gens); break;
      case 'clock': this.h.onClock && this.h.onClock(m); break;
      case 'chat': this.h.onChat && this.h.onChat(m.name, m.text); break;
      case 'kick': this.kicked = true; this.h.onKick && this.h.onKick(m.reason); break;
      default: this.h.onGame && this.h.onGame(m);
    }
  }
  // other players near (game server, binary: server/zsnap.go): per player only what changed; the figures ease toward it
  playersBin(buf) {
    const v = new DataView(buf), now = performance.now(), Q = this.pq || (this.pq = new Map()); let o = 5;
    while (o < v.byteLength) {
      let id = 0, mul = 1, b; do { b = v.getUint8(o++); id += (b & 127) * mul; mul *= 128; } while (b & 128);
      const f = v.getUint8(o++);
      if (f & 32) { Q.delete(id); const p = this.others.get(id); if (p) p.seen = -1e9; continue; }   // out of range
      const q = Q.get(id) || { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fl: 0 }; Q.set(id, q);
      if (f & 1) { q.x = v.getInt32(o, true); q.y = v.getInt32(o + 4, true); q.z = v.getInt32(o + 8, true); o += 12; }
      else if (f & 2) { q.x += v.getInt16(o, true); q.y += v.getInt16(o + 2, true); q.z += v.getInt16(o + 4, true); o += 6; }
      if (f & 4) { q.yaw = v.getUint16(o, true); q.pitch = v.getInt16(o + 2, true); o += 4; }
      if (f & 8) { q.fl = v.getUint16(o, true); o += 2; }
      const p = this.others.get(id); if (!p) continue;
      p.tx = q.x / 100; p.ty = q.y / 100; p.tz = q.z / 100; p.tyaw = q.yaw * Math.PI / 32768; p.pitch = q.pitch / 10000; p.fl = q.fl; p.seen = now;
      if (!p.placed) { p.g.position.set(p.tx, p.ty, p.tz); p.placed = true; }
    }
  }
  add(id, name, p) {
    if (id === this.id || this.others.has(id)) return;
    const g = figure(name, ((id * 0.61803) % 1), this.mode === 'game'); this.scene.add(g); const o = { id, g, name, tx: 0, ty: 0, tz: 0, tyaw: 0, pitch: 0, fl: 0, placed: false, seen: 0 };
    if (p) { g.position.set(p.x, p.y, p.z); o.tx = p.x; o.ty = p.y; o.tz = p.z; o.tyaw = p.yaw; o.placed = true; }
    this.others.set(id, o);
  }
  // per frame: send my position (10 Hz), move the others toward their latest positions, ask for the state of newly loaded tiles
  update(dt, cam, st, world) {
    this.sendT += dt;
    // the game server talks every tenth of a second: six seconds of silence is a dead connection (close it, reconnect).
    // A page that froze (a long frame) has not been listening: a frame counts for at most one second of silence (what
    // arrived meanwhile is handled between frames and clears the count). Long frames must not restart the count: on a busy
    // computer, driving into new tiles gives one every few seconds, and a dead connection was then never noticed.
    const now = performance.now(); this.quiet = (this.quiet || 0) + Math.min(1000, now - (this.lastUpd || now)); this.lastUpd = now;
    if (this.mode === 'game' && this.ready && this.quiet > 6000) {
      this.ready = false; this.h.onStatus && this.h.onStatus('disconnected');
      const old = this.ws; old.onclose = old.onmessage = null; try { old.close(); } catch (e) { /* it is gone anyway */ }   // (a dead socket can take long to report closing)
      setTimeout(() => this.connect(), 500);
    }
    if (this.ready && st && this.sendT > 0.1) { this.sendT = 0; this.send({ t: 'pos', x: +cam.x.toFixed(2), y: +(cam.y - st.eye).toFixed(2), z: +cam.z.toFixed(2), yaw: +st.yaw.toFixed(3), pitch: +st.pitch.toFixed(3) }); }
    const k = 1 - Math.exp(-dt * 10);
    for (const o of this.others.values()) {
      const g = o.g; g.position.x += (o.tx - g.position.x) * k; g.position.y += (o.ty - g.position.y) * k; g.position.z += (o.tz - g.position.z) * k;
      let d = o.tyaw - g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); g.rotation.y += d * k;
      g.visible = performance.now() - o.seen < 5000;               // out of range (the server says so, or stops sending): hide
    }
    if (this.ready && world) {
      const want = []; for (const [key, t] of world.tiles) if (t.state === 'ready' && !this.subbed.has(key)) { this.subbed.add(key); want.push(key); }
      for (const key of this.subbed) if (!world.tiles.has(key)) this.subbed.delete(key);
      if (want.length) this.send({ t: 'sub', tiles: want });
    }
  }
  set(tile, path, value) { this.send({ t: 'set', tile, path, value }); }
  generator(x, z) { this.send({ t: 'gen', x, z }); }
  chat(text) { this.send({ t: 'chat', text }); }
  get count() { return this.others.size + 1; }
}
export const tileKey = (x, z) => Math.floor(x / TILE) + '_' + Math.floor(z / TILE);
