// The infected: spawning, senses, steering, door/window breaching, instanced animated rendering, corpses.
import * as THREE from 'three';
import { TILE, K, clamp, lerp, angDiff, hash2, mulberry32 } from './util.js';
import { SEG, BLOCK } from './collide.js';
import { rollLoot } from './items.js';
import { Bodies, makeLook, newPose, walk, F_LONG, F_DRESS, F_POLICE, F_BALD } from './bodies.js';

const MAX = 280, MAXC = 46;
const SKIN = [0x8f9a80, 0x9aa08a, 0x7f8a78, 0xa79f88, 0x868f84, 0x9c917c];
const SHIRT = [0x6b6f76, 0x7a2f2a, 0x2f4a6b, 0x566b3a, 0xb0a78f, 0x3a3a40, 0x8a6a3a, 0xc8c2b4, 0x4f3a5a, 0x2f5a58, 0xa35a2a];
const PANTS = [0x2e3440, 0x3d3a34, 0x4a4f5a, 0x27303a, 0x5a5046, 0x1f1f24];
const HAIR = [0x16120e, 0x2a2018, 0x3a3a3a, 0x0c0c0c];
const SCARF = [0xa8322c, 0x2f6a8a, 0xd8c8a0, 0x6a3a7a, 0x2f7a52, 0xc88a2a];

// shared behaviour for zombie records
const ZP = {
  // is the point (x, z) behind this zombie?
  facingAway(x, z) { return Math.abs(angDiff(Math.atan2(x - this.x, z - this.z), this.yaw)) > 1.9; },
  // (dx, dz) points from the attacker to the zombie: true when the zombie has its back to the attacker
  facingAwayDir(dx, dz) { return Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz > 0.3; },
};

export class Zombies {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.free = [];
    for (let i = MAX - 1; i >= 0; i--) this.free.push(i);
    this.grid = new Map();
    this.groanT = 0; this.awareCount = 0;
    this.bodies = new Bodies(game.scene, { max: MAX + 32, maxNear: 32, near: 30 });   // + other players (src/mp.js draws them in this pass)
    this.pose = newPose();
    this.spawned = new Set();
  }

  // ------------------------------------------------------------------ spawning
  make(x, z, rnd, o = {}) {
    if (!this.free.length) return null;
    const g = this.game, day = g.time.day;
    const r = rnd();
    const type = r < 0.06 + Math.min(0.1, day * 0.004) ? 'run' : r < 0.3 ? 'fast' : 'walk';
    const zb = Object.assign(Object.create(ZP), {
      slot: this.free.pop(), x, z, y: o.y ?? ((g.world.floorAt && g.world.floorAt(x, z, null)) ?? 0), yaw: rnd() * 6.28, r: 0.34, h: 1.62 + rnd() * 0.22, wide: 0.9 + rnd() * 0.3,
      hp: (70 + rnd() * 60) * (1 + Math.min(0.5, day * 0.012)), type,
      speed: type === 'run' ? 4.3 + rnd() * 0.8 : type === 'fast' ? 1.7 + rnd() * 0.5 : 0.85 + rnd() * 0.45,
      state: rnd() < 0.5 ? 'idle' : 'wander', t: rnd() * 3, think: rnd() * 0.4, phase: rnd() * 6, aware: false, mem: 0,
      tx: x, tz: z, vx: 0, vz: 0, lx: x, lz: z, stuck: 0, avoid: null, via: null, thump: null, atkCool: 0, fall: 0, pitch: 0,
      skin: SKIN[Math.floor(rnd() * SKIN.length)], shirt: SHIRT[Math.floor(rnd() * SHIRT.length)], pants: PANTS[Math.floor(rnd() * PANTS.length)],
      hair: HAIR[Math.floor(rnd() * HAIR.length)], hat: 0, hatCol: 0, loll: (rnd() - 0.5) * 0.7, police: !!o.police, home: o.home, loot: null, seed: Math.floor(rnd() * 1e9),
      groan: 2 + rnd() * 14, bld: undefined, bldT: 0, dead: false, corpseT: 0,
    });
    const hr = rnd();
    if (o.police) { zb.shirt = 0x3a4f6a; zb.pants = 0x2a3442; zb.hat = 3; zb.hatCol = 0x2a3a52; zb.hp *= 1.2; }
    else if (hr < 0.03) { zb.hat = 1; zb.hatCol = 0x14140f; }             // skullcap (an older man, now and then)
    else if (hr < 0.12) { zb.hat = 2; zb.hatCol = SCARF[Math.floor(rnd() * SCARF.length)]; }   // headscarf
    else if (hr < 0.3) { zb.hat = 3; zb.hatCol = SHIRT[Math.floor(rnd() * SHIRT.length)]; }   // cap
    this.list.push(zb);
    this.paint(zb);
    return zb;
  }

  paint(z) {
    const h = (k) => (Math.imul(z.seed + Math.imul(k, 0x9e3779b9), 2654435761) >>> 24) / 255;   // one hashed byte per k (seeds are < 2^30: their own high bytes were nearly constant)
    let flags = 0;
    if (z.hat === 2 || z.police || z.seed % 3) flags |= F_LONG;
    if ((z.hat === 2 && h(23) < 0.5) || (!z.hat && h(27) < 0.1)) flags |= F_DRESS;   // a dress: some of the women
    if (z.police) flags |= F_POLICE;
    if (!z.hat && h(19) < 0.12) flags |= F_BALD;
    z.look = makeLook({ skin: z.skin, shirt: z.shirt, pants: z.pants, hair: z.hair, hat: z.hat, hatCol: z.hat ? z.hatCol : SCARF[z.seed % SCARF.length], seed: z.seed, gore: 0.45 + h(11) * 0.55, flags });
  }

  // multiplayer (game.mp): zombies live on the server; these records are puppets drawn from its snapshots (src/mp.js)
  get remote() { return this.game.mp || null; }

  spawnTile(t) {
    const g = this.game;
    if (this.spawned.has(t.key) || g.opts.noZombies || this.remote) return;
    this.spawned.add(t.key);
    const nd = t.nd, st = g.state.tiles[t.key] || {};
    const rnd = mulberry32(hash2(t.tx, t.tz, g.state.seed + g.time.day));
    const lm = g.landmarkBoost(t);
    const dens = g.opts.zDensity;
    let n = Math.round((2 + Math.min(150, t.base.pop) * 0.15) * dens * (1 + Math.min(1.2, g.time.day * 0.035)) * lm);
    n = clamp(n, lm > 1 ? 10 : 0, 46);
    const killed = st.k || 0;
    n = Math.max(Math.round(n * 0.15), n - killed);
    const px = g.player.pos.x, pz = g.player.pos.z, safe = g.safeRadius();
    const zo = nd.zout, zi = nd.zin, B = nd.buildings;
    for (let k = 0; k < n; k++) {
      if (this.list.length - this.corpses() >= MAX - 30) break;
      let x, z, police = false;
      if (zi.length && rnd() < 0.36) {
        const j = Math.floor(rnd() * (zi.length / 3)) * 3;
        x = zi[j]; z = zi[j + 1];
        const b = B[zi[j + 2]]; var zy = b && b.y0 !== undefined && g.world.floorAt ? g.world.floorAt(x, z, b.base + 0.1) : undefined;
        if (b && (b.k === K.POLICE)) police = rnd() < 0.6;
      } else if (zo.length) { const j = Math.floor(rnd() * (zo.length / 2)) * 2; x = zo[j] + (rnd() - 0.5) * 2; z = zo[j + 1] + (rnd() - 0.5) * 2; zy = undefined; }
      else continue;
      if (Math.hypot(x - px, z - pz) < safe) continue;
      if (zy == null && g.world.floorAt) zy = g.world.floorAt(x, z, null);
      if (!g.world.col.free(x, z, 0.36, zy)) continue;
      this.make(x, z, rnd, { police, home: t.key, y: zy });
    }
  }

  dropTile(t) {
    this.spawned.delete(t.key);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i];
      if (Math.floor(z.x / TILE) === t.tx && Math.floor(z.z / TILE) === t.tz) this.removeAt(i);
    }
  }

  removeAt(i) {
    const z = this.list[i];
    this.free.push(z.slot);
    this.list[i] = this.list[this.list.length - 1]; this.list.pop();
    z.gone = true;
  }

  clear() { for (let i = this.list.length - 1; i >= 0; i--) this.removeAt(i); this.spawned.clear(); }
  corpses() { let n = 0; for (const z of this.list) if (z.dead) n++; return n; }

  // ------------------------------------------------------------------ queries
  near(x, z, r) {
    const out = [], c0x = Math.floor((x - r) / 4), c1x = Math.floor((x + r) / 4), c0z = Math.floor((z - r) / 4), c1z = Math.floor((z + r) / 4);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const a = this.grid.get(cx * 73856093 ^ cz * 19349663);
      if (a) for (const zb of a) if (Math.abs(zb.x - x) <= r + 1 && Math.abs(zb.z - z) <= r + 1) out.push(zb);
    }
    return out;
  }
  countNear(x, z, r) { let n = 0; for (const zb of this.near(x, z, r)) if (!zb.dead && Math.hypot(zb.x - x, zb.z - z) <= r) n++; return n; }
  threat(x, z) {
    let t = 0;
    for (const zb of this.near(x, z, 13)) { if (zb.dead) continue; const d = Math.hypot(zb.x - x, zb.z - z); if (d < 13) t += (zb.aware ? 1 : 0.35) * (d < 5 ? 1.5 : 1); }
    return Math.min(4, t);
  }

  rayHits(ex, ey, ez, dir, maxT) {
    const hits = [], A = dir[0] * dir[0] + dir[2] * dir[2];
    if (A < 1e-8) return hits;
    for (const z of this.list) {
      if (z.dead) continue;
      const fx = ex - z.x, fz = ez - z.z;
      if (Math.abs(fx) > maxT + 1 || Math.abs(fz) > maxT + 1) continue;
      const lying = z.state === 'down' || z.state === 'rise';
      const rr = lying ? 0.7 : 0.36 * z.wide;
      const Bq = 2 * (fx * dir[0] + fz * dir[2]), C = fx * fx + fz * fz - rr * rr, disc = Bq * Bq - 4 * A * C;
      if (disc < 0) continue;
      const t = (-Bq - Math.sqrt(disc)) / (2 * A);
      if (t < 0 || t > maxT) continue;
      const tm = -Bq / (2 * A);     // closest approach: judge height there
      const y = ey + dir[1] * tm - (z.y || 0), top = lying ? 0.55 : z.h + 0.06;      // height above the zombie's floor
      if (y < 0 || y > top) continue;
      hits.push({ z, t, y, x: ex + dir[0] * t, zz: ez + dir[2] * t });
    }
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  // ------------------------------------------------------------------ reactions
  hear(x, z, r, kind, y) {
    if (this.remote) return;                                           // the server hears for its zombies
    const P = this.game.player; if (y === undefined) y = Math.hypot(x - P.pos.x, z - P.pos.z) < 4 ? P.pos.y : undefined;     // noise floor
    const loud = kind === 'gun' || kind === 'crash' || kind === 'alarm';
    for (const zb of this.list) {
      if (zb.dead || zb.state === 'down') continue;
      const d = Math.hypot(zb.x - x, zb.z - z);
      if (d > r) continue;
      if (zb.aware && zb.mem > 4 && !loud) continue;
      if (zb.state === 'chase' && zb.sees) continue;
      if (zb.thump && zb.aware && !loud) continue;                      // busy breaking through to someone it is after
      const j = loud ? Math.min(14, d * 0.12) : 1.2;
      zb.tx = x + (Math.random() - 0.5) * j * 2; zb.tz = z + (Math.random() - 0.5) * j * 2;
      zb.state = 'alert'; zb.mem = loud ? 28 : 9; zb.via = null; zb.heard = true; zb.ty = y !== undefined ? y : zb.aware ? zb.ty : undefined;
      if (zb.think > 0.3) zb.think = Math.random() * 0.3;
    }
  }

  damage(z, dmg, o = {}) {
    if (z.dead) return false;
    const g = this.game, P = g.player;
    if (this.remote) {                                                // the server applies it; blood shows at once
      const by = (z.y || 0) + (o.y !== undefined ? o.y : (z.state === 'down' ? 0.3 : z.h * (o.head ? 0.92 : 0.7)));
      g.fx.blood(o.x !== undefined ? o.x : z.x, by, o.zz !== undefined ? o.zz : z.z, o.crit || o.gun ? 16 : 9, o.gun ? 3.4 : 2.4, o.dirX || 0, o.dirZ || 0);
      this.remote.zDamage(z, dmg, o); return false;
    }
    z.hp -= dmg;
    const bx = o.x !== undefined ? o.x : z.x - (o.dirX || 0) * 0.2, bz = o.zz !== undefined ? o.zz : z.z - (o.dirZ || 0) * 0.2;
    const by = (z.y || 0) + (o.y !== undefined ? o.y : (z.state === 'down' ? 0.3 : z.h * (o.head ? 0.92 : 0.7)));
    g.fx.blood(bx, by, bz, o.crit || o.gun ? 16 : 9, o.gun ? 3.4 : 2.4, o.dirX || 0, o.dirZ || 0);
    z.aware = true; z.mem = 12; z.tx = P.pos.x; z.tz = P.pos.z;
    if (z.state !== 'down' && z.state !== 'rise') { z.vx += (o.dirX || 0) * (o.push || 1) * 3.2; z.vz += (o.dirZ || 0) * (o.push || 1) * 3.2; }
    if (z.hp <= 0) { this.kill(z, o); return true; }
    if (z.state === 'down' || z.state === 'rise') { z.t = Math.min(z.t, 0.2); z.state = 'down'; return false; }
    const kd = (o.knock || 0) + (o.legs ? 0.45 : 0) + (z.state === 'stagger' ? 0.2 : 0);
    if (Math.random() < kd) this.knockDown(z, o.dirX || 0, o.dirZ || 0);
    else { z.state = 'stagger'; z.t = 0.3 + Math.random() * 0.3; z.thump = null; }
    return false;
  }

  knockDown(z, dx, dz) {
    const behind = z.facingAwayDir(dx, dz);
    z.state = 'down'; z.t = 1.8 + Math.random() * 2.2; z.fall = 0; z.thump = null; z.via = null;
    // fall along the push direction: on the back if hit from the front
    z.pitchT = behind ? 1.5 : -1.5;
    this.game.audio.play('bodyfall', z.x, z.z, 0.7);
  }

  shove(z, dx, dz, power) {
    if (z.dead) return;
    if (this.remote) { this.remote.zShove(z, dx, dz, power); return; }
    z.aware = true; z.mem = 10;
    z.vx += dx * 6.5 * power; z.vz += dz * 6.5 * power;
    if (z.state === 'stagger' || z.facingAwayDir(dx, dz) || Math.random() < 0.2 * power) this.knockDown(z, dx, dz);
    else { z.state = 'stagger'; z.t = 0.75; z.thump = null; }
  }

  kill(z, o = {}) {
    const g = this.game;
    z.dead = true; z.state = 'dead'; z.aware = false; z.thump = null;
    if (z.pitchT === undefined || Math.abs(z.pitch) < 0.5) z.pitchT = z.facingAwayDir(o.dirX || 0, o.dirZ || 0) ? 1.5 : -1.5;
    z.vx += (o.dirX || 0) * 2.5; z.vz += (o.dirZ || 0) * 2.5;
    z.corpseT = 0;
    g.audio.play(o.head || o.stomp ? 'headshot' : 'bodyfall', z.x, z.z, 0.9);
    g.fx.decal(z.x, z.z, 0.9 + Math.random() * 0.8, z.y);
    g.fx.blood(z.x, (z.y || 0) + 0.6, z.z, 10, 2, o.dirX || 0, o.dirZ || 0);
    g.player.kills++; g.state.kills = (g.state.kills || 0) + 1;
    if (z.home) { const s = g.state.tiles[z.home] || (g.state.tiles[z.home] = {}); s.k = (s.k || 0) + 1; }
    // cap corpse count
    let nc = 0, oldest = null;
    for (const c of this.list) if (c.dead) { nc++; if (!oldest || c.corpseT > oldest.corpseT) oldest = c; }
    if (nc > MAXC && oldest) oldest.sink = true;
    g.ui.dirty = true;
  }

  corpseLoot(z) {
    if (!z.loot) z.loot = { name: 'Corpse', items: rollLoot(z.police ? 'corpse_police' : 'corpse', 0, z.seed, this.game.time.day), opened: true };
    return z.loot;
  }

  // ------------------------------------------------------------------ simulation
  update(dt) {
    if (this.remote) { this.remote.zUpdate(dt); this.grid.clear(); for (const z of this.list) { const k = Math.floor(z.x / 4) * 73856093 ^ Math.floor(z.z / 4) * 19349663; let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(z); } this.render(dt); return; }
    const g = this.game, P = g.player, col = g.world.col, list = this.list;
    // rebuild spatial grid
    this.grid.clear();
    for (const z of list) {
      const k = Math.floor(z.x / 4) * 73856093 ^ Math.floor(z.z / 4) * 19349663;
      let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(z);
    }
    const px = P.pos.x, pz = P.pos.z;
    const night = g.sky.darkness, pTarget = !P.dead && !g.opts.ghost;
    let sight = lerp(26, 10, night) * (P.crouch ? 0.6 : 1) * (g.sky.fogAmt > 0.5 ? 0.6 : 1);
    if (P.light && night > 0.4) sight = Math.max(sight, 24);
    if (P.vehicle) sight = 34;
    let aware = 0;
    this.groanT -= dt;
    this.atkWin = (this.atkWin || 0) - dt; if (this.atkWin <= 0) { this.atkWin = 0.9; this.atkFrame = 0; }
    for (let i = list.length - 1; i >= 0; i--) {
      const z = list[i];
      if (z.dead) {
        z.corpseT += dt; z.pitch = lerp(z.pitch, z.pitchT, clamp(dt * 9, 0, 1));
        if (Math.abs(z.vx) + Math.abs(z.vz) > 0.05) { col.move(z, z.r, z.vx * dt, z.vz * dt); z.vx *= 1 - clamp(dt * 7, 0, 1); z.vz *= 1 - clamp(dt * 7, 0, 1); }
        if (z.sink || z.corpseT > 600) { z.sinkY = (z.sinkY || 0) + dt * 0.25; if (z.sinkY > 0.5) { this.removeAt(i); continue; } }
        continue;
      }
      const dx = px - z.x, dz = pz - z.z, d = Math.hypot(dx, dz);
      z.t -= dt; z.atkCool -= dt;
      // knockback
      if (Math.abs(z.vx) + Math.abs(z.vz) > 0.05) { col.move(z, z.r, z.vx * dt, z.vz * dt); const k = 1 - clamp(dt * 6, 0, 1); z.vx *= k; z.vz *= k; }
      if (z.state === 'down') { z.pitch = lerp(z.pitch, z.pitchT, clamp(dt * 10, 0, 1)); if (z.t <= 0) { z.state = 'rise'; z.t = 1.1; } continue; }
      if (z.state === 'rise') { z.pitch = lerp(z.pitch, 0, clamp(dt * 3.2, 0, 1)); if (z.t <= 0) { z.state = z.aware ? 'chase' : 'wander'; z.pitch = 0; } continue; }
      if (z.state === 'stagger') { if (z.t <= 0) z.state = z.aware ? 'chase' : 'wander'; continue; }
      if (z.state === 'climb') {
        const c = z.climb; c.t += dt / 1.5;
        const k = clamp(c.t, 0, 1);
        z.x = lerp(c.x0, c.x1, k); z.z = lerp(c.z0, c.z1, k);
        if (k >= 1) { z.state = 'chase'; z.climb = null; z.via = null; }
        continue;
      }
      // --- thinking
      z.think -= dt;
      if (z.think <= 0) {
        z.think = d < 30 ? 0.16 + Math.random() * 0.1 : 0.4 + Math.random() * 0.3;
        z.sees = false;
        if (pTarget && d < sight) {
          const facing = Math.abs(angDiff(Math.atan2(dx, dz), z.yaw)) < 1.5 || d < 3.2 || z.aware;
          if (facing && Math.abs((z.y || 0) - (P.pos.y || 0)) < 2.2 && (d < 1.2 || col.los(z.x, z.z, px, pz, (z.y || 0) + 1.5))) z.sees = true;   // same floor only
        }
        if (z.sees) {
          if (!z.aware && this.groanT <= 0) { g.audio.play('snarl', z.x, z.z, 0.9); this.groanT = 0.35; this.alertNeighbours(z); }
          z.aware = true; z.mem = 9; z.tx = px; z.tz = pz; z.ty = P.pos.y;
          if (z.state !== 'attack' && z.state !== 'thump') z.state = 'chase';
        } else if (z.aware && pTarget && d < 22 && z.bld && P.indoor === z.bld && Math.abs(P.pos.y - (z.y || 0)) > 1.5 && (P.speed > 1.2 || d < 6)) {
          z.tx = px; z.tz = pz; z.ty = P.pos.y; z.mem = Math.max(z.mem, 6); if (z.state !== 'thump') z.state = 'chase';   // footsteps through the floor
        } else if (z.aware) {
          z.mem -= z.think;
          if (z.mem <= 0) { z.aware = false; z.state = 'wander'; z.t = 0; z.via = null; z.thump = null; }
        } else if (z.state === 'alert') {
          z.mem -= z.think;
          if (z.mem <= 0 || Math.hypot(z.tx - z.x, z.tz - z.z) < 1.2) { z.state = 'wander'; z.t = 1 + Math.random() * 3; z.thump = null; z.via = null; }
        }
        if (z.state === 'idle' && z.t <= 0) { z.state = 'wander'; z.t = 3 + Math.random() * 6; const a = Math.random() * 6.28, r = 2 + Math.random() * 7; z.tx = z.x + Math.cos(a) * r; z.tz = z.z + Math.sin(a) * r; }
        else if (z.state === 'wander' && (z.t <= 0 || Math.hypot(z.tx - z.x, z.tz - z.z) < 0.8)) { z.state = 'idle'; z.t = 2 + Math.random() * 9; }
        // stuck detection -> sidestep along the obstacle, or route through an opening
        const moved = Math.hypot(z.x - z.lx, z.z - z.lz);
        z.lx = z.x; z.lz = z.z;
        const moving = z.state === 'chase' || z.state === 'alert' || z.state === 'wander';
        if (moving && moved < z.speed * z.think * 0.3) z.stuck += z.think; else z.stuck = Math.max(0, z.stuck - z.think * 2);
        if ((z.state === 'chase' || z.state === 'alert') && !z.via && !z.thump) {
          z.bldT -= z.think;
          if (z.bldT <= 0) { z.bld = g.world.buildingAt(z.x, z.z); z.bldT = 0.8; }
          const otherFloor = z.ty !== undefined && Math.abs(z.ty - (z.y || 0)) > 1.5;
          if (otherFloor && z.bld && z.bld.stairs && z.bld.stairs.length) this.routeStairs(z, z.bld);
          else {
            const tb = z.state === 'chase' && z.sees ? P.indoor : g.world.buildingAt(z.tx, z.tz);       // where the target is (or was last seen)
            if (z.stuck > 0.25 && z.bld && tb === z.bld && g.world.navPath) this.routeInside(z, z.bld, z.tx, z.tz);
            else if (z.bld !== tb && (z.bld || tb) && z.stuck > 0.25) this.routeVia(z, z.bld || tb);
          }
        }
        if (z.stuck > 0.5 && moving && !z.thump) {
          if (z.state === 'wander') { z.state = 'idle'; z.t = 1 + Math.random() * 3; z.stuck = 0; }
          else if (!z.avoid && z.hitSeg) {
            const s = z.hitSeg, ex = s.x1 - s.x0, ez = s.z1 - s.z0, l = Math.hypot(ex, ez) || 1;
            const sgn = z.avoidSide || (Math.random() < 0.5 ? 1 : -1);
            z.avoidSide = sgn;
            z.avoid = l > 0.01 ? { dx: ex / l * sgn, dz: ez / l * sgn, t: 0.8 + Math.random() * 1.2 } : { dx: -dz / (d || 1) * sgn, dz: dx / (d || 1) * sgn, t: 0.7 };
            if (z.stuck > 2.5) { z.avoidSide = -sgn; z.stuck = 0.5; }
          }
        }
        if (z.aware) aware++;
      } else if (z.aware) aware++;

      // --- groans
      z.groan -= dt;
      if (z.groan <= 0) { z.groan = (z.aware ? 2.5 : 7) + Math.random() * 12; if (d < 55 && this.groanT <= 0) { g.audio.play('groan', z.x, z.z, z.aware ? 0.8 : 0.5, 0.8 + (z.seed % 100) / 180); this.groanT = 0.3; } }

      // --- thumping on a door / window
      if (z.thump) { this.doThump(z, dt); continue; }

      // --- attack
      if (z.state === 'attack') {
        z.yaw += angDiff(Math.atan2(dx, dz), z.yaw) * clamp(dt * 8, 0, 1);
        if (z.t <= 0) {
          z.state = 'chase'; z.atkCool = 1.3 + Math.random() * 0.9;
          // a moving target is harder to catch; only a few can reach you at once
          const dodge = (P.speed > 4 ? 0.45 : P.speed > 2 ? 0.25 : 0.05) + (this.atkFrame > 1 ? 0.5 : 0);
          if (pTarget && d < 1.35 && !P.climb && Math.abs((z.y || 0) - (P.pos.y || 0)) < 1.2 && Math.random() > dodge && (d < 0.9 || col.los(z.x, z.z, px, pz, (z.y || 0) + 1.5))) {
            this.atkFrame = (this.atkFrame || 0) + 1;
            if (P.vehicle) g.vehicles.zombieHit(P.vehicle, z);
            else { const behind = Math.abs(angDiff(Math.atan2(-dx, -dz), Math.atan2(-Math.sin(P.yaw), -Math.cos(P.yaw)))) > 2.0; P.zombieHit(z, behind); }
          }
        }
        continue;
      }
      if (z.state === 'chase' && z.sees && d < 1.05 + (P.vehicle ? 1.2 : 0) && z.atkCool <= 0 && pTarget) { z.state = 'attack'; z.t = 0.48; g.audio.play('snarl', z.x, z.z, 0.6); continue; }

      // --- movement
      let gx, gz, sp = 0;
      if (z.state === 'chase') { sp = z.speed * (z.sees ? 1 : 0.85); gx = z.sees ? px : z.tx; gz = z.sees ? pz : z.tz; }
      else if (z.state === 'alert') { sp = z.speed * 0.8; gx = z.tx; gz = z.tz; }
      else if (z.state === 'wander') { sp = Math.min(z.speed, 1.1) * 0.55; gx = z.tx; gz = z.tz; }
      if (sp > 0) {
        if (z.via) {
          const v = z.via, dv = Math.hypot(v.x - z.x, v.z - z.z);
          gx = v.x; gz = v.z;
          if (dv < 0.55) { this.arriveVia(z); if (z.thump || z.state === 'climb') continue; }
          v.t -= dt; if (v.t <= 0) z.via = null;
        }
        let mx = gx - z.x, mz = gz - z.z; const ml = Math.hypot(mx, mz);
        if (ml > 0.15) {
          mx /= ml; mz /= ml;
          if (z.avoid) { z.avoid.t -= dt; mx = z.avoid.dx * 0.9 + mx * 0.3; mz = z.avoid.dz * 0.9 + mz * 0.3; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l; if (z.avoid.t <= 0) z.avoid = null; }
          if (g.world.inWater(z.x, z.z)) sp *= 0.5;
          const hit = col.move(z, z.r, mx * sp * dt, mz * sp * dt);
          z.hitSeg = hit || z.hitSeg;
          if (!hit) { if (z.stuck < 0.2) z.hitSeg = null; }
          else if ((hit.type === SEG.DOOR || hit.type === SEG.WINDOW) && (z.state === 'chase' || z.state === 'alert') && hit.tile && hit.tile.nd) {
            // the thing we want is on the other side: break through
            const ex = hit.x1 - hit.x0, ez = hit.z1 - hit.z0, cx = (hit.x0 + hit.x1) / 2, cz = (hit.z0 + hit.z1) / 2;
            const side = (gx - cx) * -ez + (gz - cz) * ex, mine = (z.x - cx) * -ez + (z.z - cz) * ex;
            if (side * mine < 0) this.startThump(z, hit);
          }
          z.yaw += angDiff(Math.atan2(mx, mz), z.yaw) * clamp(dt * 6, 0, 1);
          z.phase += dt * sp * 3.4;
        }
      }
      // separation from player and other zombies
      if (d < 0.62 && pTarget && !P.vehicle) { const k = (0.62 - d) / (d || 1); col.move(z, z.r, -dx * k, -dz * k); }
    }
    this.separate();
    this.awareCount = aware;
    this.render(dt);
  }

  alertNeighbours(z) {
    for (const o of this.near(z.x, z.z, 11)) {
      if (o === z || o.dead || o.aware) continue;
      if (Math.hypot(o.x - z.x, o.z - z.z) < 11 && o.state !== 'down') { o.state = 'alert'; o.mem = 8; o.tx = this.game.player.pos.x; o.tz = this.game.player.pos.z; }
    }
  }

  separate() {
    for (const cell of this.grid.values()) {
      const n = cell.length;
      for (let i = 0; i < n; i++) {
        const a = cell[i];
        if (a.dead || a.state === 'down' || a.state === 'climb') continue;
        for (let j = i + 1; j < n; j++) {
          const b = cell[j];
          if (b.dead || b.state === 'down' || b.state === 'climb') continue;
          const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
          if (d2 > 0.42 || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), k = (0.65 - d) / d * 0.5 * 0.5;
          a.sx = (a.sx || 0) - dx * k; a.sz = (a.sz || 0) - dz * k; b.sx = (b.sx || 0) + dx * k; b.sz = (b.sz || 0) + dz * k;
        }
      }
    }
    // apply the pushes through the collision world so a crowd cannot squeeze anyone through a wall or a shut door
    const col = this.game.world.col;
    for (const z of this.list) if (z.sx || z.sz) { col.move(z, z.r, z.sx, z.sz); z.sx = 0; z.sz = 0; }
  }

  // choose a door / window of building b to get through
  routeVia(z, b) {
    const t = b.tile, nd = t && t.nd;
    if (!nd) return;
    let best = null, bs = 1e9;
    const consider = (kind, i, o, x, zz) => {
      let s = Math.hypot(x - z.x, zz - z.z) + Math.hypot(x - z.tx, zz - z.tz) * 0.7;
      const openNow = kind === 'door' ? (o.open || o.broken) : (o.state !== 0 && !o.bars);
      if (openNow) s -= 6;
      if (o.bars) s += o.bars * 3;
      if (s < bs) { bs = s; best = { kind, i, o, x, z: zz, tile: t }; }
    };
    const zy = z.y || 0;
    for (const i of b.doors || []) { const o = nd.doors[i]; if (o.outside !== false && Math.abs(o.y - zy) < 1.7) consider('door', i, o, o.cx, o.cz); }
    for (const i of b.wins || []) { const o = nd.wins[i]; if (!o.grille && (o.y0 === undefined || (o.y0 - zy < 1.6 && o.y0 - zy > -0.5))) consider('win', i, o, o.x, o.z); }   // never through a grille
    if (!best) return;
    const o = best.o, inside = !!z.bld;
    const sgn = inside ? -1 : 1;
    z.via = { x: best.x + o.nx * 0.75 * sgn, z: best.z + o.nz * 0.75 * sgn, kind: best.kind, i: best.i, tile: best.tile, sgn, t: 14 };
    if (inside && this.game.world.navPath) { const pts = this.game.world.navPath(b, z.y || 0, z.x, z.z, z.via.x, z.via.z); if (pts) z.via = this.chain(pts, z.via); }   // through the rooms to it
    z.avoid = null; z.stuck = 0;
  }

  // waypoints (cell centres from GameWorld.navPath) chained in front of `last`, or ending at the path's last point
  chain(pts, last) {
    let v = last || null;
    for (let k = pts.length - 1; k >= 0; k--) { if (last && k === pts.length - 1) continue; v = { kind: 'wp', x: pts[k][0], z: pts[k][1], t: 8, next: v }; }
    return v;
  }
  // walk to the flight that leads toward the target's floor (shortest walk on this floor), then along it to the other end
  routeStairs(z, b) {
    const W = this.game.world, zy = z.y || 0, up = z.ty > zy, cand = [];
    for (const s of b.stairs) {
      if (Math.abs((up ? s.by : s.ty) - zy) > 0.7) continue; const k = up ? 1 : -1, dx = s.dx * k, dz = s.dz * k;
      const x0 = up ? s.bx : s.tx, z0 = up ? s.bz : s.tz, ax = x0 - dx * 0.6, az = z0 - dz * 0.6;
      cand.push({ s, dx, dz, ax, az, e: Math.hypot(ax - z.x, az - z.z) });
    }
    if (!cand.length) return;
    cand.sort((a, c) => a.e - c.e); let best = null, bl = 1e9;
    for (const c of cand.slice(0, 4)) {
      const pts = W.navPath ? W.navPath(b, zy, z.x, z.z, c.ax, c.az) : null; if (!pts) continue;
      let l = 0, px = z.x, pz = z.z; for (const [x, q] of pts) { l += Math.hypot(x - px, q - pz); px = x; pz = q; }
      if (l < bl) { bl = l; best = { ...c, pts }; }
    }
    const c = best || cand[0], s = c.s, up1 = up ? [s.tx, s.tz] : [s.bx, s.bz];
    const stair = { kind: 'stair', x: c.ax, z: c.az, t: 16, next: { kind: 'pass', x: up1[0] + c.dx * 0.9, z: up1[1] + c.dz * 0.9, t: 6 } };
    z.via = best ? this.chain(best.pts, stair) : stair; z.avoid = null; z.stuck = 0;
  }
  // around the walls of this floor to a point in the same building
  routeInside(z, b, x, q) {
    const pts = this.game.world.navPath(b, z.y || 0, z.x, z.z, x, q); if (!pts || !pts.length) return;
    z.via = this.chain(pts, null); z.avoid = null; z.stuck = 0;
  }

  arriveVia(z) {
    const v = z.via; if (v.kind === 'stair' || v.kind === 'wp') { z.via = v.next || null; return; }
    if (!v.tile) { z.via = null; return; }
    const nd = v.tile.nd;
    if (!nd) { z.via = null; return; }
    const o = v.kind === 'door' ? nd.doors[v.i] : nd.wins[v.i];
    if (v.kind === 'door') {
      if (o.open || o.broken) { z.via = { x: (o.cx) - o.nx * 1.1 * v.sgn, z: (o.cz) - o.nz * 1.1 * v.sgn, kind: 'pass', t: 3, tile: v.tile, sgn: v.sgn }; return; }
      const s = v.tile.doorSeg[v.i]; if (s) this.startThump(z, s); else z.via = null;
    } else if (v.kind === 'win') {
      if (o.state !== 0 && !o.bars) { z.state = 'climb'; z.climb = { t: 0, x0: z.x, z0: z.z, x1: o.x - o.nx * 0.9 * v.sgn, z1: o.z - o.nz * 0.9 * v.sgn }; this.game.audio.play('climb', z.x, z.z, 0.6); return; }
      const s = v.tile.winSeg[v.i]; if (s) this.startThump(z, s); else z.via = null;
    } else if (v.kind === 'stair') z.via = v.next;
    else z.via = null;
  }

  startThump(z, seg) {
    z.thump = { seg, t: 0.3 + Math.random() * 0.5 };
    z.via = null; z.avoid = null;
  }

  doThump(z, dt) {
    const g = this.game, th = z.thump, s = th.seg, t = s.tile, nd = t && t.nd;
    if (!nd || (!z.aware && z.state !== 'alert')) { z.thump = null; return; }
    const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
    z.yaw += angDiff(Math.atan2(cx - z.x, cz - z.z), z.yaw) * clamp(dt * 6, 0, 1);
    if (Math.hypot(cx - z.x, cz - z.z) > 1.7) { z.thump = null; return; }
    z.phase += dt * 6;
    th.t -= dt;
    if (th.t > 0) return;
    th.t = 0.75 + Math.random() * 0.5;
    if (s.type === SEG.DOOR) {
      const d = nd.doors[s.ref];
      if (d.open || d.broken) { z.thump = null; z.via = { x: d.cx - d.nx * 1.1 * Math.sign((z.x - d.cx) * d.nx + (z.z - d.cz) * d.nz || 1), z: d.cz - d.nz * 1.1 * Math.sign((z.x - d.cx) * d.nx + (z.z - d.cz) * d.nz || 1), kind: 'pass', t: 3, tile: t }; return; }
      g.hitDoor(t, s.ref, 5 + Math.random() * 6, false);
    } else {
      const w = nd.wins[s.ref];
      const side = Math.sign((z.x - w.x) * w.nx + (z.z - w.z) * w.nz || 1);
      if (w.bars > 0) { g.hitBars(t, 'win', s.ref, 7 + Math.random() * 6); }
      else if (w.state === 0) { if (Math.random() < 0.55) g.breakWindow(t, s.ref); else { g.audio.play('thump', w.x, w.z, 0.6); g.noise(w.x, w.z, 14, 'thump'); } }
      else { z.thump = null; z.state = 'climb'; z.climb = { t: 0, x0: z.x, z0: z.z, x1: w.x - w.nx * 0.9 * side, z1: w.z - w.nz * 0.9 * side }; g.audio.play('climb', z.x, z.z, 0.6); }
    }
  }

  // ------------------------------------------------------------------ rendering
  // how a zombie holds itself this frame (src/bodies.js pose)
  posture(z, P) {
    const h = (k) => ((z.seed >>> k) & 255) / 255, ph = z.phase;
    for (const k in P) P[k] = 0;
    P.x = z.x; P.y = z.y || 0; P.z = z.z; P.yaw = z.yaw; P.s = z.h / 1.75; P.w = z.wide;
    P.hz = z.loll; P.hx = 0.12 + h(21) * 0.2;
    const lying = z.dead || z.state === 'down' || z.state === 'rise';
    if (lying) {
      P.pitch = z.pitch; P.y += 0.13 * Math.min(1, Math.abs(z.pitch) / 1.4) - (z.sinkY || 0);
      if (z.state === 'rise') { P.aLx = P.aRx = -1.1; P.eL = P.eR = 0.9; P.aLz = -0.3; P.aRz = 0.3; P.kL = P.kR = 1.1; P.lLx = P.lRx = -0.6; P.fL = P.fR = -0.4; return; }
      P.aLz = -(0.25 + h(1) * 1.1); P.aRz = 0.25 + h(2) * 1.1; P.aLx = (h(9) - 0.5) * 1.4; P.aRx = (h(10) - 0.5) * 1.4; P.eL = h(12) * 1.5; P.eR = h(13) * 1.3;
      P.wL = (h(14) - 0.5) * 1.2; P.wR = (h(15) - 0.5) * 1.2;
      P.lLz = -(0.08 + h(4) * 0.35); P.lRz = 0.08 + h(6) * 0.35; P.kL = h(8) * 0.9; P.kR = h(16) * 0.5; P.lLx = -P.kL * 0.4; P.lRx = -P.kR * 0.4; P.fL = 0.5; P.fR = 0.6;
      P.hy = (h(17) - 0.5) * 1.4; P.hx = (h(18) - 0.5) * 0.4; P.hz = 0;
      return;
    }
    const limp = h(3) < 0.35 ? (h(5) < 0.5 ? -1 : 1) : 0, dangle = h(7) < 0.25;
    if (z.state === 'stagger') {
      walk(P, ph * 2, 0.5); P.lean = -0.3; P.aLx = -0.8 + Math.sin(ph * 3) * 0.6; P.aRx = -0.6 - Math.sin(ph * 3) * 0.6; P.aLz = -0.5; P.aRz = 0.5; P.eL = P.eR = 0.5; P.hx = -0.4;
    } else if (z.state === 'attack') {
      const k = 1 - clamp(z.t / 0.48, 0, 1);
      P.lean = 0.15 + k * 0.5; P.aLx = P.aRx = -1.45 - k * 0.35; P.aLz = -0.12; P.aRz = 0.12; P.eL = P.eR = 0.7 - k * 0.55; P.wL = P.wR = 0.2; P.hx = -0.3;
      P.lLx = -0.35 * k; P.kL = 0.2 + 0.3 * k; P.lRx = 0.25; P.kR = 0.15; P.fL = -P.lLx - P.kL; P.fR = -P.lRx - P.kR;
    } else if (z.thump) {
      const s = Math.sin(ph); P.lean = 0.2; P.aLx = -2.0 + s * 0.7; P.aRx = -2.0 - s * 0.7; P.aLz = -0.2; P.aRz = 0.2; P.eL = 0.3 + Math.max(0, s) * 0.9; P.eR = 0.3 + Math.max(0, -s) * 0.9; P.hx = -0.2;
      P.lLx = -0.2; P.kL = 0.25; P.fL = -0.05; P.lRx = 0.15; P.kR = 0.1; P.fR = -0.25;
    } else if (z.state === 'climb') {
      P.lean = 1.0; P.aLx = P.aRx = -2.4; P.eL = P.eR = 0.4; if (z.climb) P.y += 0.5 * Math.sin(clamp(z.climb.t, 0, 1) * Math.PI);   // server zombies: the height comes from the snapshots
      P.lLx = -1.1; P.kL = 1.4; P.lRx = 0.2; P.kR = 0.4;
    } else {
      const mov = z.state === 'idle' ? 0.06 : 1, run = z.aware ? (z.type === 'run' ? 1 : z.type === 'fast' ? 0.35 : 0) : 0, sw = Math.sin(ph);
      walk(P, ph, mov, run);
      if (limp) { const L = limp < 0; if (L) { P.lLx *= 0.55; P.kL *= 0.3; P.fL += 0.2; } else { P.lRx *= 0.55; P.kR *= 0.3; P.fR += 0.2; } P.side = limp * 0.08 * mov; P.drop += 0.02 * Math.max(0, limp * sw) * mov; }
      P.roll = sw * 0.06 * mov;
      if (z.aware) {
        P.lean = 0.24 + run * 0.25; P.aLx = -1.35 + sw * 0.14; P.aRx = -1.2 - sw * 0.14; P.aLz = -0.1; P.aRz = 0.1;
        P.eL = 0.2 + h(1) * 0.4; P.eR = 0.15 + h(2) * 0.4; P.wL = 0.35 + h(9) * 0.4; P.wR = 0.3 + h(10) * 0.4; P.hx = -0.1;
      } else {
        P.lean = 0.12 + h(20) * 0.12; P.aLx *= 0.6; P.aRx *= 0.6; P.aLz = -0.06 - h(1) * 0.12; P.aRz = 0.06 + h(2) * 0.12;
        P.eL = 0.15 + h(12) * 0.35; P.eR = 0.15 + h(13) * 0.35; P.wL = 0.25; P.wR = 0.25;
        if (dangle) { P.aRx = 0.04; P.eR = 0.02; P.aRz = 0.16; P.wR = 0.1; }
      }
      P.hz = z.loll + Math.sin(ph * 0.5) * 0.06 * mov;
    }
  }

  render(dt) {
    const B = this.bodies, cam = this.game.camera.position, GW = this.game.world, P = this.pose;
    B.begin(cam);
    for (const z of this.list) {
      if (GW.floorAt && !z.dead && z.state !== 'climb' && !this.remote) { const fy = GW.floorAt(z.x, z.z, z.y || 0) ?? (z.y || 0); z.y = fy < (z.y || 0) - 0.05 ? Math.max(fy, (z.y || 0) - dt * 6) : fy; }   // walk up steps, drop down
      const dist = Math.abs(z.x - cam.x) + Math.abs(z.z - cam.z);
      if (dist > 190) continue;
      if (!z.look) this.paint(z);
      this.posture(z, P);
      B.add(z.look, P);
    }
    if (this.remote) this.remote.drawPlayers(B, dt, P);
    B.end();
  }
}
