// The infected as this browser draws them: puppets of the server's zombies (server/game/zombies.go owns their AI; public/src/mp.js
// feeds them from its snapshots), my hits proposed to the server, instanced animated rendering, corpses.
import { TILE, clamp, angDiff } from './util.js';
import { Bodies, makeLook, variantLook, newPose, walk, F_LONG, F_DRESS, F_POLICE, F_BALD } from './bodies.js';
import { ZOMBIE_VARIANTS } from './items.js';

const MAX = 280;
// skin of the infected: the city's own tones, drained pale and grey (no green: they are sick people, not corpses)
const SKIN = [0xc6b2a2, 0xb5a08e, 0xa08a78, 0xd0c0b2, 0xb8a69a, 0x957f6d];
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
    this.awareCount = 0;                                               // chasing / attacking near me (public/src/mp.js zUpdate): music, sleep
    this.bodies = new Bodies(game.scene, { max: MAX + 32, maxNear: 32, near: 30 });   // + other players (public/src/mp.js draws them in this pass)
    this.pose = newPose();
  }

  // ------------------------------------------------------------------ puppets
  // a record for a server zombie (public/src/mp.js zSample); rnd is seeded by its look, so every browser draws it the same (keep the
  // order of the rnd() calls)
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
    if (o.vs !== undefined && ZOMBIE_VARIANTS[o.vs >> 1]) {              // the server says what it wears (server/game/zombievar.go)
      zb.vari = ZOMBIE_VARIANTS[o.vs >> 1]; zb.fem = o.vs & 1; zb.lookNo = o.look ?? 0;
      if (!zb.hatCol) zb.hatCol = SHIRT[zb.seed % SHIRT.length];        // (hats come from the variant: variantWorn)
    }
    this.list.push(zb);
    this.paint(zb);
    return zb;
  }

  paint(z) {
    const h = (k) => (Math.imul(z.seed + Math.imul(k, 0x9e3779b9), 2654435761) >>> 24) / 255;   // one hashed byte per k (seeds are < 2^30: their own high bytes were nearly constant)
    const V = z.vari;
    if (V) {                                                           // dressed as the server's variant, in exactly what it can drop
      z.look = variantLook(V, z.lookNo, z.fem, { skin: z.skin, shirt: z.shirt, pants: z.pants, hair: z.hair, hatCol: z.hatCol, seed: z.seed, gore: 0.25 + h(11) * 0.45 });
      return;
    }
    let flags = 0;                                                     // (no variant from the server: the old look)
    if (z.hat === 2 || z.police || z.seed % 3) flags |= F_LONG;
    if ((z.hat === 2 && h(23) < 0.5) || (!z.hat && h(27) < 0.1)) flags |= F_DRESS;   // a dress: some of the women
    if (z.police) flags |= F_POLICE;
    if (!z.hat && h(19) < 0.12) flags |= F_BALD;
    z.look = makeLook({ skin: z.skin, shirt: z.shirt, pants: z.pants, hair: z.hair, hat: z.hat, hatCol: z.hat ? z.hatCol : SCARF[z.seed % SCARF.length], seed: z.seed, gore: 0.25 + h(11) * 0.45, flags });
  }

  dropTile(t) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i];
      if (Math.floor(z.x / TILE) === t.tx && Math.floor(z.z / TILE) === t.tz) this.removeAt(i);
    }
  }

  removeAt(i) {
    const z = this.list[i], mp = this.game.mp;
    this.free.push(z.slot);
    this.list[i] = this.list[this.list.length - 1]; this.list.pop();
    z.gone = true;
    if (mp && z.sid !== undefined && mp.zById.get(z.sid) === z) mp.zById.delete(z.sid);    // its next snapshot makes a new puppet
  }

  clear() { for (let i = this.list.length - 1; i >= 0; i--) this.removeAt(i); }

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

  // ------------------------------------------------------------------ my hits (the server applies them; blood shows at once)
  damage(z, dmg, o = {}) {
    if (z.dead) return false;
    const g = this.game, by = (z.y || 0) + (o.y !== undefined ? o.y : (z.state === 'down' ? 0.3 : z.h * (o.head ? 0.92 : 0.7)));
    g.fx.blood(o.x !== undefined ? o.x : z.x, by, o.zz !== undefined ? o.zz : z.z, o.crit || o.gun ? 16 : 9, o.gun ? 3.4 : 2.4, o.dirX || 0, o.dirZ || 0);
    if (g.mp) g.mp.zDamage(z, dmg, o);
    return false;
  }
  shove(z, dx, dz, power) { if (!z.dead && this.game.mp) this.game.mp.zShove(z, dx, dz, power); }

  // ------------------------------------------------------------------ per frame: move the puppets (public/src/mp.js), index, draw
  update(dt) {
    const mp = this.game.mp;
    if (mp) mp.zUpdate(dt);
    this.grid.clear();
    for (const z of this.list) { const k = Math.floor(z.x / 4) * 73856093 ^ Math.floor(z.z / 4) * 19349663; let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(z); }
    this.render(dt);
  }

  // ------------------------------------------------------------------ rendering
  // how a zombie holds itself this frame (public/src/bodies.js pose)
  posture(z, P) {
    const h = (k) => ((z.seed >>> k) & 255) / 255, ph = z.phase;
    for (const k in P) P[k] = 0;
    P.x = z.x; P.y = z.y || 0; P.z = z.z; P.yaw = z.yaw; P.s = z.h / 1.75; P.w = z.wide;
    P.hz = z.loll; P.hx = 0.12 + h(21) * 0.2;
    const lying = z.dead || z.state === 'down' || z.state === 'rise';
    if (lying) {
      P.pitch = z.pitch; P.y += 0.13 * Math.min(1, Math.abs(z.pitch) / 1.4) - (z.sinkY || 0);
      if (z.carry) {                                                     // across someone's shoulders (mp.js carryEvent): arms and legs hang
        P.pitch = 1.5; P.y = (z.y || 0) + 0.18; P.x -= Math.sin(z.yaw) * 0.85 * P.s; P.z -= Math.cos(z.yaw) * 0.85 * P.s;   // its middle on the shoulders
        P.aLx = P.aRx = -1.35; P.eL = P.eR = 0.25; P.aLz = -0.1; P.aRz = 0.1;
        P.lLx = P.lRx = -1.0; P.kL = P.kR = 0.7; P.fL = P.fR = 0.3; P.hx = 0.6; return;
      }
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
    } else if (z.state === 'thump') {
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
    const B = this.bodies, cam = this.game.camera.position, P = this.pose;
    B.begin(cam);
    for (const z of this.list) {
      const dist = Math.abs(z.x - cam.x) + Math.abs(z.z - cam.z);
      if (dist > 190) continue;
      if (z.carry && z.sid === this.game.player.carry && !this.game.player.vehicle) continue;   // the body on my own shoulders: out of my first-person view
      if (!z.look) this.paint(z);
      this.posture(z, P);
      B.add(z.look, P);
    }
    if (this.game.mp) this.game.mp.drawPlayers(B, dt, P);
    B.end();
  }
}
