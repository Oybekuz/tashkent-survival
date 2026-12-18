// Multiplayer for the game (index.html) on the Go server: the server owns the world — zombies, doors, windows, barricades,
// containers, ground piles — and the character (inventory, health, needs, skills; server/gamechar.go). This client moves its
// own player smoothly, predicts its actions and proposes them (hits, doors, eating, taking ...), and takes what the server sends
// as the truth (server/gamenet.go and gamechar.go list the messages).
import { Net, login, serverAvailable } from './w/net.js';
import { TILE, mulberry32 } from './util.js';
import { playerLook, playerPose } from './bodies.js';
import { ITEMS } from './items.js';
import * as THREE from 'three';

const ZSTATE = ['idle', 'wander', 'alert', 'chase', 'attack', 'thump', 'stagger', 'down', 'rise', 'climb', 'dead'];
const ZTYPE = ['walk', 'fast', 'run'];
const SAVE = 'toshkent_mp_v2:';      // + account name: this browser's notes for the character (Game.save); the character is on the server
const CHAR_KEYS = ['hp', 'hunger', 'thirst', 'fatigue', 'sick', 'drunk', 'painkill', 'infected', 'infT', 'infLen', 'inj', 'inv', 'skills', 'occ', 'kills', 'read', 'flashBat'];
const VIT_KEYS = ['hp', 'hunger', 'thirst', 'fatigue', 'sick', 'drunk', 'painkill', 'infected', 'infT', 'infLen', 'inj', 'flashBat', 'body', 'wet', 'felt'];

// Connects to the game server, logging in first when needed (again when the saved session has expired). The game is
// multiplayer only: when there is no server or no answer this throws, with a message for the player. ?offline (tools only:
// tour.mjs, pick.mjs, the parity tests on the static server) skips the server and returns null: the city renders and the
// player can walk, nothing else can be done.
export async function startMulti(game) {
  if (game.q.has('offline')) return null;
  if (!(await serverAvailable())) throw new Error('Cannot reach the game server.');
  for (let tries = 0; tries < 2; tries++) {
    const mp = new Multi(game, await login());
    await Promise.race([mp.welcomed, new Promise((r) => { mp.onKicked = r; }), new Promise((r) => setTimeout(r, 15000))]);
    if (mp.ready) return mp;
    mp.close();
    if (!mp.expired) throw new Error(mp.kicked ? 'The server refused the connection: ' + mp.kicked : 'The game server did not answer.');
  }
  throw new Error('Could not log in to the game server.');
}

export class Multi {
  constructor(game, session) {
    this.g = game; this.session = session; this.ready = false; this.zById = new Map(); this.zq = new Map(); this.gsubbed = new Set(); this.sendT = 0; this.pending = new Map();
    this.wearOf = new Map();                                             // account id -> what that player wears (server "pwear")
    this.welcomed = new Promise((res) => { this.onWelcomed = res; });
    this.net = new Net(game.scene, session, {
      onWelcome: (m) => this.welcome(m), onClock: (c) => this.clock(c), onGame: (m) => this.onMsg(m), onBinary: (b) => this.onBinary(b),
      onChat: (name, text) => (game.chat ? game.chat.add(name, text) : game.msg(`${name}: ${text}`, '')), onKick: (r) => { this.kicked = r; if (!this.net.everOpen) this.expired = true; game.msg('Disconnected from the server: ' + r, 'bad'); if (this.onKicked) this.onKicked(r); },
      onStatus: (s) => this.onStatus(s),
      onJoin: (name) => game.chat && game.chat.add('', `${name} joined the game.`), onLeave: (name) => game.chat && game.chat.add('', `${name} left.`),
    }, { mode: 'game' });
  }
  get name() { return this.session.name; }
  send(m) { this.net.send(m); }
  close() { this.net.kicked = true; try { this.net.ws.close(); } catch (e) { /* not open */ } }      // gave up connecting: no more retries

  // ------------------------------------------------------------------ session
  welcome(m) {
    const again = this.ready || this.lost;                    // a reconnect, not the first welcome
    this.ready = true; this.seed = m.seed; this.spawn = m.spawn || null; this.clock(m.clock); this.char = m.char || null; this.uid = m.id;   // (my account: the pieces I built)
    // cars the server keeps (moved or changed): where they are now
    this.cars = {}; for (const [id, x, y, z, yaw, fuel, hp, hot, glass, driver] of m.cars || []) this.cars[id] = { x, y, z, yaw, fuel, hp, hot, glass, driver };
    this.fires = m.fires || []; if (this.g.running) this.g.setFires(this.fires);
    this.rainc = m.rainc || []; if (this.g.running) this.g.setRainc(this.rainc);
    this.plants = m.plants || []; if (this.g.running) this.g.setPlants(this.plants);
    this.bodies = new Map(); for (const b of m.bodies || []) this.bodies.set(b.id, b);   // dead players' bodies (server/gamebody.go)
    if (m.env) this.env(m.env);
    if (again && this.g.running) this.rejoin(m);
    this.gsubbed.clear(); this.zById.clear(); this.zq.clear(); this.zOff = undefined;   // the server starts this connection's zombie updates afresh
    for (const t of this.g.world.nearTiles || []) this.gsub(t.key);
    this.onWelcomed();
  }
  clock(c) {
    if (!c) return; this.time = { day: c.day, hour: c.hours }; this.rate = c.rate;
    const G = this.g; if (G.running) { G.time.day = c.day; G.time.hour = c.hours; }
    if (c.rate) G.opts.dayLen = 24 / c.rate;               // seconds per game day: the local clock runs at the server's speed
  }
  // the world as the server has it: seed (locked doors are rolled from it) and clock
  applyWorld() { const G = this.g; G.state.seed = this.seed; G.state.piles = []; G.state.gpiles = {}; if (this.time) G.time = { ...this.time }; G.setFires(this.fires || []); G.setRainc(this.rainc || []); G.setPlants(this.plants || []); if (this.envMsg) G.applyEnv(this.envMsg); }
  // power grid, tap water and weather: the server's (server/gameworld.go)
  env(m) { this.envMsg = m; if (this.g.running) this.g.applyEnv(m); }
  saveKey() { return SAVE + this.name.toLowerCase(); }
  // a new character: the old one (if the server still has it alive) is given up, then the server makes the new one here
  spawnHere(occ) { const P = this.g.player.pos; this.send({ t: 'respawn' }); this.send({ t: 'spawn', x: P.x, y: P.y, z: P.z, occ }); }
  // an action on my character; the server answers with the new state (char / vit / note)
  op(m) { this.send(m); }

  // ------------------------------------------------------------------ dropped connections
  // Lost: a note on screen, and my player and car stand still (nothing to undo afterwards); the connection retries by itself.
  onStatus(s) {
    this.status = s;
    let el = document.getElementById('netstate');
    if (!el) { el = document.createElement('div'); el.id = 'netstate'; document.body.appendChild(el); }
    if (s === 'disconnected' && this.welcomedOnce) {
      this.lost = true; el.textContent = this.kicked ? 'Disconnected: ' + this.kicked : 'Connection lost — reconnecting…'; el.classList.add('on');
    }
    if (s === 'online') el.textContent = 'Reconnecting…';
  }
  // back: the server's copy of everything replaces what this browser had; a car seat is taken again
  rejoin(m) {
    const G = this.g, P = G.player, Z = G.zombies;
    this.lost = false;
    const el = document.getElementById('netstate'); if (el) el.classList.remove('on');
    for (let i = Z.list.length - 1; i >= 0; i--) if (Z.list[i].sid) Z.removeAt(i);       // fresh puppets come with the next update
    if (m.char) this.applyChar(m.char);
    G.setFires(this.fires); G.setRainc(this.rainc || []); G.setPlants(this.plants || []);
    if (G.ui.cont && G.ui.cont.mp) G.ui.close(true);         // the server forgot what was open
    const car = P.vehicle;
    if (car) {
      const driver = P.seat === 0;
      G.vehicles.op(car, 'enter', { seat: driver ? 'driver' : 'pass' });
      if (driver && car.on) { car.on = false; G.vehicles.op(car, 'start'); }                // the engine stopped when I dropped
    }
    G.msg('Reconnected.', 'good');
  }

  // ------------------------------------------------------------------ my character (the server's copy is the truth)
  applyChar(c) {
    const P = this.g.player, G = this.g;
    this.char = c;
    if (!c) return;
    const wasW = P.weapon && P.weapon.uid;
    for (const k of CHAR_KEYS) if (c[k] !== undefined) P[k] = c[k];
    P.primary = c.primary || null;
    P.worn = {}; for (const k of ['head', 'torso', 'legs', 'feet', 'hands', 'back']) P.worn[k] = (c.worn && c.worn[k]) || null;
    if ((P.weapon && P.weapon.uid) !== wasW && G.view) G.view.setWeapon(P.weapon);
    G.ui.dirty = true; if (G.ui.win) G.ui.refresh();
  }
  applyVit(m) { const P = this.g.player; for (const k of VIT_KEYS) if (m[k] !== undefined) P[k] = m[k]; this.g.ui.dirty = true; if (this.g.ui.win === 'health') this.g.ui.refresh(); }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const G = this.g, P = G.player;
    this.sendT += dt;
    if (this.ready) this.welcomedOnce = true;
    if (this.lost || !this.net.ready) { if (this.welcomedOnce) { G.input.keys = {}; G.input.mb = [false, false, false]; } }   // offline: stand still
    if (this.ready && this.sendT > 0.1 && G.running && !P.dead) {
      this.sendT = 0; const car = P.vehicle;
      this.send({ t: 'pos', x: +P.pos.x.toFixed(2), y: +(P.pos.y || 0).toFixed(2), z: +P.pos.z.toFixed(2), yaw: +P.yaw.toFixed(3), pitch: +P.pitch.toFixed(3), cr: !!P.crouch, lt: P.light || '', car: !!car });
    }
    this.net.update(dt, null, null, null);                  // other players' figures
    if (G.running) this.updateLights();
    // game state of newly loaded tiles
    const want = []; for (const t of G.world.nearTiles || []) if (!this.gsubbed.has(t.key)) { this.gsubbed.add(t.key); want.push(t.key); }
    for (const k of this.gsubbed) if (!G.world.gtiles.has(k)) this.gsubbed.delete(k);
    if (want.length && this.ready) this.send({ t: 'gsub', tiles: want });
  }
  gsub(k) { this.gsubbed.delete(k); }

  // ------------------------------------------------------------------ zombies (puppets of the server's)
  // Positions come as samples stamped with the server's tick (10 a second); each puppet is drawn a little in the past, between
  // the two samples around that moment, so it moves evenly whatever rate it is sent at (every tick near, every 2nd / 4th
  // farther: server/zsnap.go). The delay is one sending interval plus a margin for uneven arrival.
  zUpdate(dt) {
    const Z = this.g.zombies, now = performance.now();
    const st = this.zOff === undefined ? 0 : (now - this.zOff) / 100;      // the server's tick now
    for (let i = Z.list.length - 1; i >= 0; i--) {
      const z = Z.list[i];
      if (now - z.seen > (z.dead ? 90000 : 6000)) { this.zById.delete(z.sid); Z.removeAt(i); continue; }      // out of range or gone (a corpse stays a while)
      const ox = z.x, oz = z.z, nb = z.nb;
      if (nb && nb.length) {
        const want = (z.per || 1) + 0.7;
        z.dl = z.dl === undefined ? want : z.dl + (want - z.dl) * Math.min(1, dt * 2);
        const rt = st - z.dl;
        let j = 0; while (j < nb.length && nb[j].t <= rt) j++;
        if (j > 1) { nb.splice(0, j - 1); j = 1; }                          // older samples are done with
        let x, y, zz, yaw;
        if (j === 0) ({ x, y, z: zz, yaw } = nb[0]);
        else if (j >= nb.length) ({ x, y, z: zz, yaw } = nb[nb.length - 1]);
        else {
          const a = nb[j - 1], b = nb[j], f = (rt - a.t) / Math.max(1e-6, b.t - a.t);
          x = a.x + (b.x - a.x) * f; y = a.y + (b.y - a.y) * f; zz = a.z + (b.z - a.z) * f;
          let d = b.yaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw = a.yaw + d * f;
        }
        z.x = x; z.y = y; z.z = zz;
        let d = yaw - z.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); z.yaw += d * Math.min(1, dt * 20);
      }
      if (z.dead && z.carry && z.carry === this.net.id && this.g.player.carry === z.sid) this.carryFollow(z);
      const sp = Math.hypot(z.x - ox, z.z - oz) / Math.max(dt, 1e-3); z.phase += dt * (z.state === 'thump' ? 6 : Math.min(sp, 8) * 3.4);
      if (z.dead) z.pitch += (z.pitchT - z.pitch) * Math.min(1, dt * 9);
      else if (z.state === 'down') z.pitch += (z.pitchT - z.pitch) * Math.min(1, dt * 10);
      else if (z.state === 'rise') z.pitch += (0 - z.pitch) * Math.min(1, dt * 3.2);
      else z.pitch = 0;
    }
    Z.awareCount = 0; for (const z of Z.list) if (!z.dead && (z.state === 'chase' || z.state === 'attack' || z.state === 'thump')) Z.awareCount++;
  }
  // the server's zombie message (binary, server/zsnap.go): per zombie only what changed since it last told this client
  onBinary(buf) {
    const v = new DataView(buf); if (v.byteLength < 5 || v.getUint8(0) !== 1) return;
    const now = performance.now(), tick = v.getUint32(1, true);
    const off = now - tick * 100;                                         // local time of tick 0: from the fastest message, creeping up slowly
    if (this.zOff === undefined || off < this.zOff || off - this.zOff > 3000) this.zOff = off; else this.zOff += Math.min(off - this.zOff, 0.5);
    let o = 5;
    while (o < v.byteLength) {
      let id = 0, mul = 1, b; do { b = v.getUint8(o++); id += (b & 127) * mul; mul *= 128; } while (b & 128);
      const fl = v.getUint8(o++);
      if (fl & 32) { this.zq.delete(id); const z = this.zById.get(id); if (z && !z.dead) z.seen = -1e9; continue; }   // out of range or gone (a body stays a while)
      let q = this.zq.get(id);
      if (fl & 1) {
        q = { x: v.getInt32(o, true), y: v.getInt32(o + 4, true), z: v.getInt32(o + 8, true), yaw: v.getUint8(o + 12), st: v.getUint8(o + 13), pitch: v.getInt8(o + 14), ty: v.getUint8(o + 15), look: v.getInt32(o + 16, true), vs: v.getInt8(o + 20) };
        o += 21; this.zq.set(id, q);
      } else {
        const n = (fl & 2 ? 6 : 0) + (fl & 4 ? 1 : 0) + (fl & 8 ? 1 : 0) + (fl & 16 ? 1 : 0);
        if (!q) { o += n; continue; }                                       // (cannot happen: the server starts every zombie with a full record)
        if (fl & 2) { q.x += v.getInt16(o, true); q.y += v.getInt16(o + 2, true); q.z += v.getInt16(o + 4, true); o += 6; }
        if (fl & 4) q.yaw = v.getUint8(o++);
        if (fl & 8) q.st = v.getUint8(o++);
        if (fl & 16) q.pitch = v.getInt8(o++);
      }
      q.per = [1, 2, 4, 4][fl >> 6];
      this.zSample(id, q, tick, fl & 23, now);
    }
  }
  zSample(id, q, tick, moved, now) {
    const Z = this.g.zombies, x = q.x / 100, y = q.y / 100, zz = q.z / 100, yaw = q.yaw * Math.PI / 128, pitch = q.pitch / 50;
    let z = this.zById.get(id);
    if (!z) {
      z = Z.make(x, zz, mulberry32(q.look * 2654435761 >>> 0), { y, vs: q.vs, look: q.look }); if (!z) return;   // vs: what it wears (variant * 2 + 1 for a woman); look: also rolls its hat, gloves, bag (bodies.js variantWorn)
      z.sid = id; z.type = ZTYPE[q.ty] || 'walk'; z.yaw = yaw; this.zById.set(id, z);
    }
    z.per = q.per; z.seen = now;
    if (!z.nb) z.nb = [];
    if (moved || !z.nb.length) {
      const nb = z.nb, last = nb[nb.length - 1];
      if (last && tick - last.t > q.per) nb.push({ t: tick - q.per, x: last.x, y: last.y, z: last.z, yaw: last.yaw });   // it stood still until then
      if (last && tick <= last.t) nb.length = 0;
      nb.push({ t: tick, x, y, z: zz, yaw }); if (nb.length > 16) nb.shift();
    }
    z.nx = x; z.ny = y; z.nz = zz; z.nyaw = yaw;
    const s = ZSTATE[q.st] || 'idle';
    z.aware = s === 'chase' || s === 'attack' || s === 'thump' || s === 'alert';
    if (s === 'dead' && !z.dead) { z.dead = true; z.corpseT = 0; z.pitchT = pitch || -1.5; }
    if (z.carry === undefined && this.carriers) { for (const [pid, zid] of this.carriers) if (zid === id) z.carry = pid; }
    if (s === 'down' && z.state !== 'down') z.pitchT = pitch || -1.5;
    if (!z.dead) z.state = s;
  }
  zombie(id) { return this.zById.get(id) || null; }
  // bodies on someone's shoulders: carriers (player id -> zombie id) for their pose; mine follows my own position each frame
  carryEvent(e) {
    if (!this.carriers) this.carriers = new Map();
    for (const [pid, zid] of this.carriers) if (zid === e.id) this.carriers.delete(pid);
    const z = this.zombie(e.id), P = this.g.player;
    if (e.v) this.carriers.set(e.v, e.id);
    if (z) { z.carry = e.v || 0; if (e.v) z.pitchT = 1.5; }
    if (e.v === this.net.id) { P.carry = e.id; this.g.msg('Carrying a body: X puts it down, click throws it.', ''); }
    else if (P.carry === e.id) P.carry = 0;
  }
  // the body I carry, across my shoulders where my browser has me (the server's copy lags a little behind)
  carryFollow(z) {
    const P = this.g.player;
    z.x = P.pos.x; z.y = P.pos.y + 1.3; z.z = P.pos.z; z.yaw = P.yaw + Math.PI / 2; z.pitch = z.pitchT = 1.5;
  }

  // ------------------------------------------------------------------ other players' lights and other cars' headlights
  // A fixed pool of lights (three flashlights, two candles, two pairs of headlights) given each frame to the nearest players
  // and cars that have theirs on; unused ones stay in the scene at zero (the light count never changes: no shader rebuilds).
  lightPool() {
    if (this.lp) return this.lp;
    const scene = this.g.scene, mk = (o) => { o.castShadow = false; o.intensity = 0; scene.add(o); if (o.target) scene.add(o.target); return o; };
    this.lp = {
      flash: [0, 1, 2].map(() => mk(new THREE.SpotLight(0xfff1d6, 0, 40, 0.5, 0.65, 1.25))),
      candle: [0, 1].map(() => mk(new THREE.PointLight(0xffb060, 0, 10, 1.4))),
      car: [0, 1].map(() => mk(new THREE.SpotLight(0xfff2d8, 0, 70, 0.62, 0.5, 1.1))),
    };
    return this.lp;
  }
  updateLights() {
    const L = this.lightPool(), me = this.g.player.pos, t = this.g.clock;
    const flash = [], candle = [];
    for (const o of this.net.others.values()) {
      const fl = o.fl || 0; if (!(fl & 2) || fl & 24 || !o.g.visible) continue;
      const d = Math.hypot(o.g.position.x - me.x, o.g.position.z - me.z); if (d > 70) continue;
      (fl & 32 ? candle : flash).push([d, o]);
    }
    flash.sort((a, b) => a[0] - b[0]); candle.sort((a, b) => a[0] - b[0]);
    L.flash.forEach((l, i) => {
      const o = flash[i] && flash[i][1]; if (!o) { l.intensity = 0; return; }
      const p = o.g.position, yaw = o.g.rotation.y, pt = o.pitch || 0, cp = Math.cos(pt);
      l.position.set(p.x - Math.sin(yaw) * 0.25, p.y + 1.45, p.z - Math.cos(yaw) * 0.25);
      l.target.position.set(p.x - Math.sin(yaw) * cp * 10, p.y + 1.45 + Math.sin(pt) * 10, p.z - Math.cos(yaw) * cp * 10); l.target.updateMatrixWorld();
      l.intensity = 150;
    });
    L.candle.forEach((l, i) => {
      const o = candle[i] && candle[i][1]; if (!o) { l.intensity = 0; return; }
      const p = o.g.position; l.position.set(p.x, p.y + 1.25, p.z); l.intensity = 7 + Math.sin(t * 9 + i) * 1.2 + Math.sin(t * 23) * 0.7;
    });
    // headlights of cars others drive (and the one I ride in)
    const P = this.g.player, cars = [];
    for (const c of this.g.vehicles.list) {
      if (!c.net || !c.net.buf.length || (P.vehicle === c && P.seat === 0)) continue;
      if (!c.net.buf[c.net.buf.length - 1].lt) continue;
      const d = Math.hypot(c.x - me.x, c.z - me.z); if (d < 150) cars.push([d, c]);
    }
    cars.sort((a, b) => a[0] - b[0]);
    L.car.forEach((l, i) => {
      const c = cars[i] && cars[i][1]; if (!c) { l.intensity = 0; return; }
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), y = (c.y || 0);
      l.position.set(c.x + fx * c.type.L * 0.5, y + 0.8, c.z + fz * c.type.L * 0.5);
      l.target.position.set(c.x + fx * 30, y, c.z + fz * 30); l.target.updateMatrixWorld();
      l.intensity = 260;
    });
  }

  // ------------------------------------------------------------------ other players' bodies (drawn in the zombies' pass)
  // flags from the server: 1 crouching, 2 torch on, 4 driving, 8 dead, 16 not in the world yet
  drawPlayers(B, dt, P) {
    for (const o of this.net.others.values()) {
      const g = o.g, fl = o.fl || 0, tag = g.userData.tag;
      if (tag) tag.visible = !(fl & 24);                                       // loading or dead: no name over their head
      if (fl & 4 && !(fl & 24) && this.drawSeated(B, o, fl, P)) { o.lx = undefined; continue; }   // in a car: sitting in their seat
      if (!g.visible || fl & 28) { o.lx = undefined; continue; }              // dead: their body is drawn below (bodies)
      if (!o.look) o.look = playerLook(o.id, this.wearOf.get(o.id));
      const x = g.position.x, z = g.position.z;
      const sp = o.lx === undefined ? 0 : Math.hypot(x - o.lx, z - o.lz) / Math.max(dt, 1e-3); o.lx = x; o.lz = z;
      o.sp = (o.sp || 0) + (Math.min(sp, 9) - (o.sp || 0)) * Math.min(1, dt * 6);
      o.ph = ((o.ph || 0) + dt * o.sp * 3.3) % (Math.PI * 2000);
      for (const k in P) P[k] = 0;
      P.x = x; P.y = g.position.y; P.z = z; P.yaw = g.rotation.y + Math.PI;
      playerPose(P, o.sp, o.ph, fl, o.pitch);
      if (this.carriers && this.carriers.has(o.id)) { P.aLx = P.aRx = -2.3; P.eL = P.eR = 1.7; P.aLz = -0.35; P.aRz = 0.35; P.lean = 0.12; }   // a body across the shoulders, held with both hands
      B.add(o.look, P);
    }
    // dead players' bodies: the same for everyone, where they fell
    const me = this.g.player.pos;
    for (const b of this.bodies.values()) {
      if (Math.abs(b.x - me.x) + Math.abs(b.z - me.z) > 200) continue;
      if (b.carry && b.carry === this.net.id && !this.g.player.vehicle) continue;   // on my own shoulders: out of my first-person view
      if (!b.look) b.look = playerLook(b.acct, b.wear || this.wearOf.get(b.acct));
      for (const k in P) P[k] = 0;
      P.x = b.x; P.y = b.y; P.z = b.z; P.yaw = b.yaw + Math.PI;
      playerPose(P, 0, 0, 8, 0);
      if (b.carry) {                                                         // across someone's shoulders: as zombies' bodies (zombies.js)
        P.yaw = b.yaw; P.pitch = 1.5; P.y = b.y + 0.18; P.x -= Math.sin(b.yaw) * 0.85; P.z -= Math.cos(b.yaw) * 0.85;
        P.aLx = P.aRx = -1.35; P.eL = P.eR = 0.25; P.aLz = -0.1; P.aRz = 0.1;
        P.lLx = P.lRx = -1.0; P.kL = P.kR = 0.7; P.fL = P.fR = 0.3; P.hx = 0.6;
      }
      B.add(b.look, P);
    }
  }
  // a player in a car, drawn in their seat of the car as this browser shows it (so they move with it, no lag between)
  drawSeated(B, o, fl, P) {
    const seat = ((fl >> 6) & 15) - 1; if (seat < 0) return false;
    let car = null, bd = 4;
    for (const c of this.g.vehicles.list) { const d = Math.hypot(c.x - o.tx, c.z - o.tz); if (d < bd) { bd = d; car = c; } }
    if (!car || !car.model) return false;
    if (!o.look) o.look = playerLook(o.id, this.wearOf.get(o.id));
    const s = this.g.vehicles.seatAt(car, seat), cy = Math.cos(car.yaw), sy = Math.sin(car.yaw);
    const sz = s.z - 0.12;                                                   // the hips sit a little behind the eye
    for (const k in P) P[k] = 0;
    P.x = car.x + s.x * cy + sz * sy; P.z = car.z - s.x * sy + sz * cy; P.y = (car.y || 0) + (car.bodyG ? car.bodyG.position.y : 0) + s.y - 1.57;
    P.yaw = car.yaw; P.s = 1; P.w = 1;
    P.lLx = P.lRx = -1.45; P.kL = P.kR = 1.45; P.fL = P.fR = 0.1;          // sitting: thighs forward, knees bent
    if (seat === 0) { P.aLx = P.aRx = -1.05; P.eL = P.eR = 0.5; P.aLz = 0.12; P.aRz = -0.12; }   // hands on the wheel
    else { P.aLx = P.aRx = -0.45; P.eL = P.eR = 0.9; }
    P.hx = -Math.max(-0.5, Math.min(0.5, o.pitch || 0)) * 0.5;
    B.add(o.look, P);
    return true;
  }
  // a hit of mine on another player (when the server allows it): it decides what it does
  pvpHit(o, dmg, opts) { this.send({ t: 'phit', id: o.id, dmg: Math.round(dmg * 10) / 10, gun: !!opts.gun, head: !!opts.head, legs: !!opts.legs }); }
  // other players I could hit: alive, in the world, on foot
  targets() { const out = []; if (!(this.g.env && this.g.env.pvp)) return out; for (const o of this.net.others.values()) { const fl = o.fl || 0; if (o.g.visible && !(fl & 28)) out.push(o); } return out; }
  bodyEvent(e) {
    const P = this.g.player, key = 'pb:' + e.s;
    if (e.d[0] < 0) { this.bodies.delete(e.s); if (P.carry === key) P.carry = 0; return; }
    let b = this.bodies.get(e.s);
    if (b) { b.n = e.d[0]; b.x = e.x; b.y = e.y; b.z = e.z; b.yaw = e.v || 0; } else this.bodies.set(e.s, b = { id: e.s, acct: e.id, x: e.x, y: e.y, z: e.z, yaw: e.v || 0, n: e.d[0] });
    // carried (server/gamebody.go): d[1] = the carrier, for their pose and, if it is me, my hands
    const by = e.d[1] || 0;
    if (!this.carriers) this.carriers = new Map();
    if (b.carry && b.carry !== by && this.carriers.get(b.carry) === key) this.carriers.delete(b.carry);
    b.carry = by;
    if (by) this.carriers.set(by, key);
    if (by === this.net.id && P.carry !== key) { P.carry = key; this.g.msg('Carrying a body: X puts it down, click throws it.', ''); }
    else if (by !== this.net.id && P.carry === key) P.carry = 0;
  }
  body(b) { return this.openServer('', 'pb:' + b.id, b.name ? `${b.name}'s body` : 'Body'); }
  // a blow / shot of mine landed on a zombie: the server decides what it does
  zDamage(z, dmg, o) {
    if (!z.sid) return;
    this.lastHit = z.sid;
    this.send({ t: 'zdmg', id: z.sid, dmg: Math.round(dmg * 10) / 10, dx: +(o.dirX || 0).toFixed(3), dz: +(o.dirZ || 0).toFixed(3), knock: o.knock || 0, push: o.push || 0, head: !!o.head, legs: !!o.legs, crit: !!o.crit, gun: !!o.gun, stab: dmg >= 999, stomp: !!o.stomp });
  }
  zShove(z, dx, dz, power) { if (z.sid) this.send({ t: 'zshove', id: z.sid, dx: +dx.toFixed(3), dz: +dz.toFixed(3), power }); }
  noise(x, z, r, kind) { this.send({ t: 'noise', x: +x.toFixed(1), z: +z.toFixed(1), r: Math.round(r), kind }); }

  // ------------------------------------------------------------------ doors / windows / containers
  door(t, i, open) { this.send({ t: 'door', tile: t.key, i, open, unlock: open }); }
  win(t, i, state) { this.send({ t: 'win', tile: t.key, i, state }); }
  bars(t, kind, i, n) { this.send({ t: 'bars', tile: t.key, kind, i, n }); }
  bash(t, kind, i, dmg) { this.send({ t: 'bash', tile: t.key, kind, i, dmg: Math.round(dmg) }); }
  // containers live on the server: furniture (tile + id), bodies ('z:<zombie id>'), ground piles ('g:..'), car boots and
  // gloveboxes ('car:<car id>:trunk|glove'). Items move one by one (take / put / drop); the server answers with both sides.
  container(t, f, name) { return this.openServer(t ? t.key : '', f.id, name); }
  openServer(tile, id, name, extra) {
    const c = { name, items: [], mp: true, tile, id, loading: true };
    this.pending.set(tile + '/' + id, c); this.send({ t: 'cont', tile, id, ...(extra || {}) });
    return c;
  }
  corpse(z) { return z.sid ? this.openServer('', 'z:' + z.sid, 'Body') : { name: 'Body', items: [], noPut: true }; }
  carBox(car, which, name) { return this.openServer('', 'car:' + car.id + ':' + which, name); }
  pile(p) { return this.openServer(p.tile, p.id, 'Ground'); }
  ground() {                                              // the nearest pile, or bare ground (a drop there starts a pile)
    const P = this.g.player;
    for (const p of this.g.state.piles) if (Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < 1.7 && Math.abs((p.y || 0) - (P.pos.y || 0)) < 1.5) return this.pile(p);
    return { name: 'Ground', items: [], mp: true, ground: true, x: P.pos.x + P.fwd.x * 0.6, z: P.pos.z + P.fwd.z * 0.6 };
  }
  containerClosed(c) { if (c.mp && !c.busy) this.send({ t: 'contclose' }); }
  // item moves between my bag and the open container
  take(c, it, q) { this.send(q >= 1e9 ? { t: 'take', uid: it.uid } : { t: 'take', uid: it.uid, q }); }
  takeAll() { this.send({ t: 'takeall' }); }
  put(c, it, q) { const m = { t: c.ground ? 'drop' : 'put', uid: it.uid }; if (q < 1e9) m.q = q; if (c.ground) { m.x = +c.x.toFixed(2); m.z = +c.z.toFixed(2); } this.send(m); }
  drop(it) { const P = this.g.player; this.send({ t: 'drop', uid: it.uid, x: +(P.pos.x + P.fwd.x * 0.6).toFixed(2), z: +(P.pos.z + P.fwd.z * 0.6).toFixed(2) }); }
  // ground piles as the server has them (drawn as boxes, searched as containers)
  setPiles(tile, list) { const G = this.g; G.state.gpiles[tile] = list.map((p) => ({ ...p, tile })); this.flatPiles(); }
  pileEvent(e) {
    const G = this.g, l = G.state.gpiles[e.tile] || (G.state.gpiles[e.tile] = []), i = l.findIndex((p) => p.id === e.s);
    if (!e.v) { if (i >= 0) l.splice(i, 1); } else if (i >= 0) l[i].n = e.v; else l.push({ id: e.s, tile: e.tile, x: e.x, y: e.y, z: e.z, n: e.v });
    this.flatPiles();
  }
  flatPiles() { const G = this.g; G.state.piles = [].concat(...Object.values(G.state.gpiles)); G.rebuildPiles(); }

  // ------------------------------------------------------------------ messages
  onMsg(m) {
    const G = this.g, W = G.world;
    switch (m.t) {
      case 'ev': for (const e of m.e) this.event(e); break;
      case 'zhit': if (!G.player.dead && G.running) G.player.zombieHitFx(m); break;            // the server applied the wound
      case 'crush': {                                                      // something fell on me (the wound comes as char / vit)
        const P = G.player; if (P.dead) break;
        P.shakeAmt = 1; G.fx.blood(P.pos.x, (P.pos.y || 0) + 1.5, P.pos.z, 10, 2, 0, 0); if (G.view.impact) G.view.impact();
        G.msg('Something heavy comes down on you.', 'bad'); break;
      }
      case 'phit': {                                                       // another player hit me (the wound comes as char / vit)
        const P = G.player; if (P.dead) break;
        G.audio.play(m.gun ? 'hit' : 'hitBlade', P.pos.x, P.pos.z, 1); P.shakeAmt = Math.min(1, (P.shakeAmt || 0) + 0.5);
        G.fx.blood(P.pos.x, (P.pos.y || 0) + 1.2, P.pos.z, 8, 2, 0, 0); if (G.view.impact) G.view.impact();
        const what = m.type === 'deep' ? ' - a deep wound' : m.type ? ' - a cut' : '';
        G.msg(m.by + (m.gun ? ' shot you' : ' hit you') + what + '.', 'bad'); break;
      }
      case 'pong': this.ping = performance.now() - m.c; break;                       // the ping counter (main.js perfHud)
      case 'pwear': { this.wearOf.set(m.id, m.w); const o = this.net.others.get(m.id); if (o) o.look = null; break; }   // others draw them in those clothes
      case 'char': this.applyChar(m.c); break;
      case 'cm': G.vehicles.netMove(m.c); break;
      case 'seat': G.vehicles.onSeat(m.id, m.seat); break;
      case 'cfix': G.vehicles.onFix(m); break;
      case 'cst': G.vehicles.onState(m); break;
      case 'env': this.env(m); break;
      case 'vit': this.applyVit(m); break;
      case 'note': if (m.text) G.msg(m.text, m.cls || ''); if (m.do === 'levelup') G.audio.play('levelup'); else if (m.do === 'lightoff') G.player.light = false; else if (m.do === 'broke') { G.audio.play('woodBreak', G.player.pos.x, G.player.pos.z, 0.5); } break;
      case 'die': if (this.char) this.char.dead = true; if (!G.player.dead) G.player.die(m.cause); break;
      case 'fix': { const P = G.player; if (P.vehicle) break; if (P.climb && !m.arrive) break; P.pos.x = m.x; P.pos.y = m.y; P.pos.z = m.z; P.vy = 0; if (m.arrive) { if (G.links) G.links.arrive(); } else this.fixes = (this.fixes || 0) + 1; break; }
      case 'linked': if (G.links) G.links.onLinked(m); break;                       // a ladder / lift answer (server/gametower.go)
      case 'gtiles': for (const k in m.states) { const st = m.states[k]; for (const b of st.pb || []) if (!this.bodies.has(b.id)) this.bodies.set(b.id, b); if (st.g) this.setPiles(k, st.g); if (st.v) { G.state.tiles[k] = { ...(G.state.tiles[k] || {}), v: st.v }; G.vehicles.applyTileStates(k, st.v); } G.state.tiles[k] = { ...(G.state.tiles[k] || {}), ...st }; const gt = W.gtiles.get(k); if (gt) W.applyTileState(gt, st); if (G.build && gt) G.build.setTile(k, st.b || {}); } break;
      case 'bres': if (G.build) G.build.onResult(m); break;                          // build mode (src/build.js)
      case 'cont': {
        const items = (m.items || []).filter((it) => it && ITEMS[it.id]);
        if (m.upd) {                                        // after a take / put / drop: the open container as it really is now
          const c = G.ui.cont;
          if (c && c.mp && (c.ground || (c.id === m.id && c.tile === m.tile))) { c.ground = false; c.tile = m.tile; c.id = m.id; c.items = items; c.loading = false; if (G.ui.win === 'inv') G.ui.renderInv(); }
          break;
        }
        const c = this.pending.get(m.tile + '/' + m.id); if (!c) break; this.pending.delete(m.tile + '/' + m.id);
        c.loading = false;
        if (m.busy) { c.busy = true; G.msg('Someone else is searching this.', 'warn'); G.ui.close(true); break; }
        if (m.gone) { c.busy = true; G.msg('There is nothing there any more.', 'warn'); G.ui.close(true); break; }
        c.items.push(...items); G.ui.dirty = true; if (G.ui.renderInv && G.ui.win === 'inv') G.ui.renderInv();
        break;
      }
    }
  }
  event(e) {
    const G = this.g, W = G.world, A = G.audio;
    switch (e.t) {
      case 'sound': A.play(e.s, e.x, e.z, e.v || 1); if (e.s === 'woodBreak') G.fx.splinters(e.x, e.y, e.z, 14); break;
      case 'kill': {
        A.play(e.s || 'bodyfall', e.x, e.z, 0.9); G.fx.decal(e.x, e.z, 0.9 + Math.random() * 0.8, e.y); G.fx.blood(e.x, e.y + 0.6, e.z, 10, 2, 0, 0);
        if (e.id === this.lastHit) G.ui.dirty = true;                       // my kill: the count comes with the server's char
        const z = this.zombie(e.id); if (z && !z.dead) { z.dead = true; z.corpseT = 0; z.pitchT = -1.5; z.seen = performance.now(); }   // the server sends dead ones only within 60 m
        break;
      }
      case 'zdmg': { const z = this.zombie(e.id); if (z && e.id !== this.lastHit) G.fx.blood(z.x, z.y + 1.1, z.z, 8, 2.2, 0, 0); break; }   // someone else's hit
      case 'door': { const gt = W.gtiles.get(e.tile); if (!gt) break; const i = gt.nd.doors[e.i] && gt.nd.doors[e.i].id === e.s ? e.i : gt.nd.doors.findIndex((d) => d.id === e.s); if (i >= 0) W.applyDoorState(gt, i, e.d); break; }
      case 'win': { const gt = W.gtiles.get(e.tile); if (!gt) break; const i = gt.nd.wins[e.i] && gt.nd.wins[e.i].id === e.s ? e.i : gt.nd.wins.findIndex((w) => w.id === e.s); if (i >= 0) W.applyWinState(gt, i, e.d); break; }
      case 'pile': this.pileEvent(e); break;
      case 'pbody': this.bodyEvent(e); break;
      case 'phurt': if (e.id !== this.net.id) G.fx.blood(e.x, e.y + 1.2, e.z, 8, 2, 0, 0); break;
      case 'gone': { const z = this.zombie(e.id); if (z) z.seen = -1e9; break; }      // a body the server cleared away
      case 'carry': this.carryEvent(e); break;                                       // a body picked up (v: the carrier) or put down (server/game/carry.go)
      case 'thud': A.play('bodyfall', e.x, e.z, 0.8); break;                         // a thrown or dropped body landed after a fall
      case 'bp': case 'bx': case 'bk': if (G.build) G.build.onEvent(e); break;
      case 'fall': if (G.build) G.build.onFall(e); break;                           // something lost its support (support.go)      // built pieces, knocked-down walls (src/build.js)
      case 'car': { const t = G.state.tiles[e.tile] || (G.state.tiles[e.tile] = {}); (t.v || (t.v = {}))[e.s] = { l: e.d[0], t: e.d[1], k: e.d[2] }; G.vehicles.onEvent(e); break; }
      case 'carp': G.vehicles.onPark(e); break;
      case 'fire': G.fireEvent(e); break;
      case 'rainc': G.raincEvent(e); break;
      case 'plant': G.plantEvent(e); break;
    }
  }
}
export const tileOf = (x, z) => Math.floor(x / TILE) + '_' + Math.floor(z / TILE);
