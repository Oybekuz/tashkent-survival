// The survivor: first-person controller, needs, injuries, inventory, combat and timed actions.
// The server keeps the character (server/game/char.go: the rules of needs, wounds, infection, items, skills). Here actions are
// predicted for a quick response and sent to the server (game.mp.op), which answers with the real state; health, needs,
// wounds, skills, weapon wear, body heat and wetness come only from the server. Stamina, panic and calm stay local.
import * as THREE from 'three';
import { clamp, lerp, rand, angDiff } from './util.js';
import { ITEMS, SKILLS, XP_LEVELS, OCCUPATIONS, makeItem, itemWeight, itemName, LORE } from './items.js';
import { SEG, BLOCK } from './collide.js';

export const ZONES = ['head', 'neck', 'torso', 'arms', 'hands', 'legs', 'feet'];
export const ZONE_NAMES = { head: 'Head', neck: 'Neck', torso: 'Torso', arms: 'Arm', hands: 'Hand', legs: 'Leg', feet: 'Foot' };
const INJ = {
  scratch: { n: 'Scratch', bleed: 0.35, pain: 8, heal: 14, infect: 0.07 },
  laceration: { n: 'Laceration', bleed: 1.1, pain: 16, heal: 40, infect: 0.25 },
  bite: { n: 'Bite', bleed: 0.9, pain: 22, heal: 70, infect: 1 },
  cut: { n: 'Glass cut', bleed: 0.7, pain: 10, heal: 20, infect: 0 },
  deep: { n: 'Deep wound', bleed: 1.8, pain: 26, heal: 60, infect: 0 },
  fracture: { n: 'Fracture', bleed: 0, pain: 30, heal: 120, infect: 0 },   // a hard landing
};
const R = 0.3;
// stamina costs are scaled by this (owner, 2026-12-10: players have twice the stamina; recovery stays as it was)
const STAMINA_COST = 0.5;

export class Player {
  constructor(game) {
    this.game = game;
    this.pos = { x: 0, y: 0, z: 0 }; this.vy = 0;
    this.vel = { x: 0, z: 0 };
    this.yaw = 0; this.pitch = 0;
    this.eye = 1.66; this.crouch = false;
    this.bob = 0; this.stepSide = 0;
    this.kick = 0; this.shakeAmt = 0; this.roll = 0;
    this.swing = null; this.cool = 0; this.shoveCool = 0;
    this.action = null;
    this.aiming = false; this.aimK = 0;
    this.light = false;
    this.indoor = null;
    this.slowT = 0; this.grab = 0;
    this.vehicle = null;
    this.dead = false;
    this.fwd = new THREE.Vector3(); this.tmp = new THREE.Vector3();
    this.target = null;
    this.reset();
  }

  reset() {
    this.hp = 100; this.hunger = 8; this.thirst = 8; this.fatigue = 6; this.endur = 100; this.panic = 0; this.sick = 0; this.drunk = 0;
    this.painkill = 0; this.calm = 0; this.wet = 0; this.body = 37; this.felt = 20;   // wet, body (°C), felt (°C): the server's (heat.go)
    this.infected = false; this.infT = 0; this.infLen = 60;
    this.inj = [];
    this.inv = [];
    this.primary = null;
    this.worn = { head: null, torso: null, legs: null, feet: null, hands: null, back: null };
    this.skills = {};
    for (const k in SKILLS) this.skills[k] = { lv: 0, xp: 0 };
    this.occ = 'unemployed';
    this.kills = 0; this.read = {};
    this.flashBat = 100;
    this.dead = false; this.deathCause = '';
    this.swing = null; this.action = null; this.vehicle = null;
    this.pitch = 0; this.roll = 0; this.eye = 1.66; this.crouch = false; this.kick = 0; this.shakeAmt = 0; this.vy = 0;   // the camera as it fell at death
  }

  newCharacter(occId, spawn) {
    this.reset();
    const occ = OCCUPATIONS.find((o) => o.id === occId) || OCCUPATIONS[0];
    this.occ = occ.id;
    for (const k in occ.skills) { this.skills[k].lv = occ.skills[k]; this.skills[k].xp = XP_LEVELS[occ.skills[k]]; }
    const day = 0;
    for (const e of occ.items) { const it = Array.isArray(e) ? makeItem(e[0], e[1], day) : makeItem(e, 1, day); if (it.id === 'gascan') it.u = 6; if (ITEMS[it.id].t === 'gun') it.m = ITEMS[it.id].mag; this.add(it); }
    for (const id of ['tshirt', 'jeans', 'sneakers']) { const it = makeItem(id); this.add(it); this.wear(it, true); }
    const w = this.inv.find((i) => ['melee', 'gun'].includes(ITEMS[i.id].t));
    if (w) this.primary = w.uid;
    this.pos.x = spawn.x; this.pos.z = spawn.z; const fy = this.game.world.floorAt ? this.game.world.floorAt(spawn.x, spawn.z, null) : 0; this.pos.y = fy ?? 0; this.settle = fy == null; this.vy = 0; this.loadedY = false; this.yaw = Math.random() * 6.28; this.pitch = 0;
    if (spawn.level != null && isFinite(spawn.level)) { this.pos.y = spawn.level; this.settle = false; this.loadedY = true; }   // a given level (index.html?x=&z=&y=: a metro platform, a floor)
  }

  // ------------------------------------------------------------------ inventory
  def(it) { return ITEMS[it.id]; }
  item(uid) { return uid ? this.inv.find((i) => i.uid === uid) : null; }
  get weapon() { return this.item(this.primary); }
  capacity() { const b = this.worn.back && this.item(this.worn.back); return 10 + this.skills.strength.lv * 1.2 + (b ? ITEMS[b.id].cap : 0); }
  isWorn(it) { for (const k in this.worn) if (this.worn[k] === it.uid) return true; return false; }
  weight() { let w = 0; for (const it of this.inv) w += itemWeight(it) * (this.isWorn(it) ? 0.3 : 1); return w; }
  count(id) {
    const uses = id.endsWith(':u'); if (uses) id = id.slice(0, -2);
    let n = 0;
    for (const alt of id.split('|')) for (const it of this.inv) if (it.id === alt) n += uses ? (it.u || 0) : (ITEMS[alt].uses !== undefined ? 1 : it.q);
    return n;
  }
  has(id) { return this.count(id) > 0; }
  add(it) {
    const d = ITEMS[it.id];
    if (d.uses === undefined && !d.dur && d.t !== 'gun') {
      const prev = this.inv.find((o) => o.id === it.id && o.b === it.b);
      if (prev) { prev.q += it.q; return prev; }
    }
    this.inv.push(it);
    return it;
  }
  remove(it, q = 1e9) {
    const d = ITEMS[it.id];
    if (d.uses === undefined && !d.dur && d.t !== 'gun' && it.q > q) { it.q -= q; return makeSplit(it, q); }
    const i = this.inv.indexOf(it);
    if (i >= 0) this.inv.splice(i, 1);
    if (this.primary === it.uid) this.primary = null;
    for (const k in this.worn) if (this.worn[k] === it.uid) this.worn[k] = null;
    return it;
  }
  consume(id, n) {
    const uses = id.endsWith(':u'); if (uses) id = id.slice(0, -2);
    for (const alt of id.split('|')) {
      for (let i = this.inv.length - 1; i >= 0 && n > 0; i--) {
        const it = this.inv[i];
        if (it.id !== alt) continue;
        if (uses) { const k = Math.min(n, it.u); it.u -= k; n -= k; if (it.u <= 0) this.usedUp(it); }
        else if (ITEMS[alt].uses !== undefined) { this.remove(it); n--; }
        else { const k = Math.min(n, it.q); it.q -= k; n -= k; if (it.q <= 0) this.remove(it); }
      }
    }
    return n <= 0;
  }
  usedUp(it) {
    const d = ITEMS[it.id];
    if (it.id === 'gascan') return;
    this.remove(it);
    if (d.empty) this.add(makeItem(d.empty));
  }
  equip(it) {
    this.game.mp.op({ t: 'equip', uid: it.uid });
    if (this.primary === it.uid) { this.primary = null; } else this.primary = it.uid;
    this.swing = null; this.cool = 0.3;
    this.game.audio.play('equip');
    this.game.view.setWeapon(this.weapon);
  }
  wear(it, silent) {
    const d = ITEMS[it.id];
    if (d.fem && this.worn[d.slot] !== it.uid) { this.game.msg(`${d.n}: women's clothing. Rip it into rags instead (crafting, B).`, 'warn'); return; }   // every character is a man for now (server Char.Wear)
    if (!silent) this.game.mp.op({ t: 'wear', uid: it.uid });     // silent: dressing a new character (the server dresses its own)
    if (this.worn[d.slot] === it.uid) this.worn[d.slot] = null; else this.worn[d.slot] = it.uid;
    if (!silent) this.game.audio.play('equip');
  }
  protection(zone, bite) {
    let p = 0;
    for (const k in this.worn) {
      const it = this.item(this.worn[k]);
      if (!it) continue;
      const d = ITEMS[it.id];
      if (d.zones && d.zones.includes(zone)) p = 1 - (1 - p) * (1 - (bite ? d.pb : d.ps) / 100);
    }
    return p;
  }

  // ------------------------------------------------------------------ skills
  // the server gives experience for what it sees; only mechanics (car work) is reported from here (rate-limited there)
  addXp(skill, amt) {
    const mp = this.game.mp; if (skill !== 'mechanics' || !mp) return;
    this.mxp = (this.mxp || 0) + amt; if (this.mxp >= 2) { mp.op({ t: 'xp', skill, amt: Math.min(15, this.mxp) }); this.mxp = 0; }
  }
  lv(skill) { return this.skills[skill].lv; }

  // ------------------------------------------------------------------ health
  get pain() {
    let p = 0;
    for (const j of this.inj) p += INJ[j.type].pain * (j.band ? 0.6 : 1) * (j.wi ? 1.4 : 1) * clamp(1 - j.t / (INJ[j.type].heal * 1.2), 0.25, 1);
    return clamp(p - this.painkill, 0, 100);
  }
  get bleeding() { let b = 0; for (const j of this.inj) if (!j.band && j.bleed > 0) b += j.bleed; return b; }
  hasLegInjury() { return this.inj.some((j) => (j.zone === 'legs' || j.zone === 'feet') && j.type !== 'scratch'); }

  // harm the browser sees (a fall, glass, the quarantine guns): the server wounds and tells (char / vit / note)
  injure(type, zone) { this.game.mp?.op({ t: 'hurt', amt: 0, inj: type, zone }); }
  hurt(amount, cause) {
    if (this.dead) return;
    this.game.mp?.op({ t: 'hurt', amt: Math.round(amount * 10) / 10, cause: cause || '' });
    this.game.ui.flash(Math.min(0.75, 0.25 + amount / 40)); this.shakeAmt = Math.min(1, this.shakeAmt + amount / 25);
  }

  die(cause) {
    if (this.dead) return;
    this.dead = true; this.hp = 0; this.deathCause = cause || 'your wounds';
    this.action = null;
    if (this.vehicle) this.game.vehicles.exit(true);
    this.game.onDeath();
  }

  // A zombie's attack landed and the server has applied the wound (m: type, zone, stopped). Only the feel here.
  zombieHitFx(m) {
    const g = this.game;
    this.slowT = 0.9; this.grab = 1; this.panic = Math.min(100, this.panic + 14);
    g.audio.play(m.type === 'bite' ? 'bite' : 'hurt');
    const amt = m.stopped ? 3 : m.type === 'bite' ? 16 : m.type === 'laceration' ? 11 : 6;
    g.ui.flash(Math.min(0.75, 0.25 + amt / 40)); this.shakeAmt = Math.min(1, this.shakeAmt + amt / 25);
    if (!m.stopped) g.fx.blood(this.pos.x, (this.pos.y || 0) + 1.2, this.pos.z, 6, 1.5);
  }

  // ------------------------------------------------------------------ item use
  canOpenCans() { return this.inv.some((i) => ITEMS[i.id].opener); }

  useItem(it) {
    const d = ITEMS[it.id], g = this.game, mp = g.mp;
    if (this.action) return;
    // the server applies what an item does; locally only the feel (stamina, calm) and the timing
    const srv = () => { mp.op({ t: 'use', uid: it.uid }); if (d.endur) this.endur = clamp(this.endur + d.endur, 0, 100); if (d.calm) { this.panic = Math.max(0, this.panic - d.calm); this.calm = Math.max(this.calm, d.calm * 2); } g.ui.dirty = true; };
    if (d.t === 'food' || d.t === 'drink') {
      if (d.opener && !this.canOpenCans()) { g.msg('You need a can opener or a knife.', 'warn'); return; }
      if (d.raw && !d.sick) { g.msg('It needs cooking.', 'warn'); return; }
      const drink = d.t === 'drink';
      this.startAction(drink ? 'Drinking' : 'Eating', drink ? 1.4 : 2.2, srv, { sound: drink ? 'drink' : 'eat', walk: true });
      return;
    }
    if (d.t === 'melee' || d.t === 'gun') { this.equip(it); return; }
    if (d.t === 'wear') { this.wear(it); return; }
    if (d.t === 'book') {
      if (d.lore) { const L = LORE[d.lore], e = L[(it.uid * 7 + it.q) % L.length]; g.ui.showNote(e[0], e[1]); return; }
      if (this.read[it.id]) { g.msg('You have already learned what this can teach.', 'warn'); return; }
      if (this.panic > 40) { g.msg('You are too panicked to read.', 'warn'); return; }
      if (g.sky.darkness > 0.75 && !this.light && !this.indoorLit()) { g.msg('It is too dark to read.', 'warn'); return; }
      this.startAction('Reading', 9, srv);
      return;
    }
    if (it.id === 'painkillers' || it.id === 'calmers') {
      this.startAction('Taking pills', 1.2, srv, { sound: 'eat', walk: true });
      return;
    }
    if (it.id === 'charcoal') { this.startAction('Taking charcoal', 1.2, srv, { sound: 'eat', walk: true }); return; }
    if (it.id === 'antibiotics') { this.startAction('Taking antibiotics', 1.2, srv, { sound: 'eat', walk: true }); return; }
    if (it.id === 'bandage' || it.id === 'rag' || it.id === 'disinfectant' || it.id === 'suture') { g.ui.open('health'); g.msg('Treat wounds from the health panel.', ''); return; }
    if (it.id === 'battery') { srv(); return; }
    if (it.id === 'ducttape') {
      const w = this.weapon;
      if (!w || !ITEMS[w.id].dur) { g.msg('Equip the weapon you want to repair.', 'warn'); return; }
      this.startAction('Repairing', 4, srv, { sound: 'rip' });
      return;
    }
    if (it.id === 'campfirekit') { g.placeCampfire(it); return; }
    if (it.id === 'raincollector') { g.placeRainc(it); return; }
    if (ITEMS[it.id].crop && ITEMS[it.id].t !== 'food') { g.sowPlant(it); return; }
    if (it.id === 'radio') { g.radioBroadcast(true); return; }
    if (it.id === 'bottle' || it.id === 'bucket') { this.fillBottles(); return; }
  }

  fillBottles(clean) {
    const g = this.game;
    const inWater = g.world.inWater(this.pos.x, this.pos.z);
    const tgt = this.target;
    const atSink = clean || (tgt && tgt.type === 'furn' && tgt.o.t === 'sink' && g.waterOn());
    if (!inWater && !atSink) { g.msg('Stand in a canal or use a working sink.', 'warn'); return; }
    g.mp.op({ t: 'fill', what: atSink ? 'sink' : 'canal' }); g.audio.play('drink');     // the server fills and tells
  }

  treat(j, what) {
    const g = this.game, fa = this.lv('firstaid');
    const dur = (what === 'stitch' ? 6 : 3.2) * (1 - fa * 0.05);
    // the server checks the supplies and treats; the time is spent here
    const ji = this.inj.indexOf(j), has = (...ids) => ids.some((id) => this.has(id));
    if (what === 'bandage' && !has('bandage', 'rag')) { g.msg('No bandages. Rip a bed sheet or spare clothes into rags (B craft).', 'warn'); return; }
    if (what === 'clean' && !has('disinfectant', 'vodka')) { g.msg('No disinfectant or vodka.', 'warn'); return; }
    if (what === 'stitch' && !has('suture')) { g.msg('You need a needle and thread.', 'warn'); return; }
    const names = { bandage: 'Bandaging', unband: 'Removing bandage', clean: 'Disinfecting', stitch: 'Stitching' };
    this.startAction(names[what] || 'Treating', what === 'unband' ? 1.6 : dur, () => g.mp.op({ t: 'treat', j: ji, what }), { sound: 'bandage' });
  }

  startAction(name, dur, fn, o = {}) {
    if (this.action) return false;
    this.action = { name, t: 0, dur, fn, walk: !!o.walk, sound: o.sound, sT: 0, loop: o.loop };
    this.swing = null;
    if (o.sound) this.game.audio.play(o.sound);
    return true;
  }
  cancelAction(why) { if (this.action) { this.action = null; if (why) this.game.msg(why, ''); } }

  indoorLit() { return false; }

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    const g = this.game, inp = g.input;
    if (this.dead) { this.pitch = lerp(this.pitch, -1.2, dt * 1.2); this.eye = lerp(this.eye, 0.35, dt * 1.5); this.roll = lerp(this.roll, 0.9, dt * 1.2); this.applyCamera(dt); return; }
    const locked = g.ui.locked();
    // look
    if (locked) {
      const sens = g.opts.sens * (this.aiming ? 0.6 : 1);
      this.yaw -= inp.mdx * sens; this.pitch = clamp(this.pitch - inp.mdy * sens * (g.opts.invertY ? -1 : 1), -1.5, 1.5);
    }
    if (inp.pressed.has('KeyC') || inp.pressed.has('ControlLeft')) { this.crouch = !this.crouch; }
    if (inp.pressed.has('KeyF') && locked) this.toggleLight();
    this.fwd.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));

    this.cool -= dt; this.shoveCool -= dt; this.slowT -= dt; this.vaultCool = (this.vaultCool || 0) - dt; this.jumpCool = (this.jumpCool || 0) - dt; this.grab = Math.max(0, this.grab - dt * 1.5);
    if (this.vehicle) { this.tickNeeds(dt, 0, false); this.updateAction(dt, false); this.applyCamera(dt); return; }
    if (this.climb && this.climb.kind) {                  // on a ladder (slide along it) or in a lift (held until the server moves me); windows and vaults are below
      const c = this.climb; c.t += dt; this.vy = 0;
      if (c.kind === 'ladder') { const k = Math.min(1, c.t / Math.max(0.1, c.dur)), e = k * k * (3 - 2 * k); this.pos.x = c.from[0] + (c.to[0] - c.from[0]) * e; this.pos.y = c.from[1] + (c.to[1] - c.from[1]) * k; this.pos.z = c.from[2] + (c.to[2] - c.from[2]) * e; }
      if (c.t > c.dur + 6) this.climb = null;           // no answer: walk again (the server's fix follows)
      this.tickNeeds(dt, 0, false); this.applyCamera(dt); return;
    }

    // movement
    let mx = 0, mz = 0;
    if (locked && !g.sleeping) {
      const f = (inp.keys.KeyW ? 1 : 0) - (inp.keys.KeyS ? 1 : 0), s = (inp.keys.KeyD ? 1 : 0) - (inp.keys.KeyA ? 1 : 0);
      const l = Math.hypot(f, s);
      if (l > 0) { mx = (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) / l; mz = (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) / l; }
      this.strafe = l > 0 ? s / l : 0;
    }
    const moving = mx !== 0 || mz !== 0;
    const wantSprint = inp.keys.ShiftLeft && moving && !this.crouch && this.endur > 3 && !this.aiming && !this.hasLegInjury() && !this.carry;   // carry: a body on the shoulders (mp.js carryEvent)
    this.sprinting = wantSprint;
    let sp = this.crouch ? 1.6 : wantSprint ? 6.9 + this.lv('fitness') * 0.1 : 3.3;          // sprint: a real run (server allows 9 m/s)
    const feet = this.item(this.worn.feet);
    if (feet && ITEMS[feet.id].speed) sp *= 1 + ITEMS[feet.id].speed; else if (!feet) sp *= 0.93;
    const over = this.weight() / this.capacity();
    if (over > 1) sp *= clamp(1 - (over - 1) * 1.1, 0.35, 1);
    if (this.hasLegInjury()) sp *= 0.72;
    if (this.pain > 50) sp *= 0.88;
    if (this.fatigue > 80) sp *= 0.88;
    if (this.endur < 10) sp *= 0.8;
    if (this.slowT > 0) sp *= 0.42;
    if (this.aiming) sp *= 0.6;
    if (this.carry) sp *= this.crouch ? 0.8 : 0.68;
    this.inWater = g.world.inWater(this.pos.x, this.pos.z);
    if (this.inWater) sp *= 0.48;
    if (this.action && !this.action.walk && moving) this.cancelAction();
    if (this.climb) {
      // scripted move through a window
      const c = this.climb; c.t += dt / c.dur;
      const k = clamp(c.t, 0, 1), kh = c.mantle ? clamp((k - 0.15) / 0.85, 0, 1) : k, e = kh * kh * (3 - 2 * kh);
      this.pos.x = lerp(c.x0, c.x1, e); this.pos.z = lerp(c.z0, c.z1, e);
      if (c.y1 !== undefined) { const ky = clamp(k * 1.6, 0, 1); this.pos.y = lerp(c.y0, c.y1, ky * (2 - ky)); this.vy = 0; }   // onto furniture: up first, easing out
      this.eye = lerp(this.eye, c.mantle ? 1.66 - Math.sin(k * Math.PI) * Math.min(0.45, 0.2 + c.mantle * 0.25) : c.vault ? 1.4 + Math.sin(k * Math.PI) * Math.max(0.3, c.vault - 0.3) : 1.15 + Math.sin(k * Math.PI) * 0.35, dt * 12);   // over a wall: the head goes over its top
      if (c.t >= 1) this.climb = null;
      this.vel.x = this.vel.z = 0;
    } else {
      // pick up speed a little slower than you stop; turning keeps momentum for a moment
      const cur = Math.hypot(this.vel.x, this.vel.z), want = (mx || mz) ? sp : 0, acc = want > cur + 0.05 ? (wantSprint ? 10 : 12) : 15;
      this.vel.x = lerp(this.vel.x, mx * sp, clamp(dt * acc, 0, 1)); this.vel.z = lerp(this.vel.z, mz * sp, clamp(dt * acc, 0, 1));
      const blocker = g.world.col.move(this.pos, R, this.vel.x * dt, this.vel.z * dt);
      const vaulted = !this.carry && this.tryVault(blocker, mx, mz, wantSprint || inp.pressed.has('Space'));   // with a body: no vaulting, climbing or jumping
      if (!vaulted && !this.carry && locked && !g.sleeping && inp.pressed.has('Space') && !this.tryMantle(mx, mz)) this.jump();
      this.eye = lerp(this.eye, this.crouch ? 1.08 : 1.66, dt * 9);
      if (g.world.floorAt) {                                        // floors, stairs and terrain: step up, fall down
        // unknown ground (tile still loading): stay put. A new character whose height was not known yet (settle) is put on the
        // ground once it loads, instead of falling there from the placeholder height.
        let fy = g.world.standAt(this.pos.x, this.pos.z, this.settle ? null : this.pos.y);   // floors, or the top of furniture under the feet
        if (fy == null) fy = this.pos.y; else if (this.settle) { this.settle = false; this.pos.y = fy; this.vy = 0; }
        if (this.vy <= 0 && fy >= this.pos.y - 0.04) { this.pos.y = fy; if (this.vy < -2.5) this.landDipV = Math.min(3, -this.vy * 0.28); if (this.vy < -9) this.landHard(this.vy); this.vy = 0; }
        else { this.vy -= 9.8 * dt; this.pos.y = Math.max(fy, this.pos.y + this.vy * dt); if (this.pos.y === fy) { if (this.vy < -2.5) this.landDipV = Math.min(3, -this.vy * 0.28); if (this.vy < -9) this.landHard(this.vy); this.vy = 0; } }
      }
    }
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.speed = speed;
    // footsteps + noise
    if (speed > 0.4 && !this.climb) {
      this.bob += dt * speed * 1.85;
      const side = Math.floor(this.bob / Math.PI);
      if (side !== this.stepSide) {
        this.stepSide = side;
        const snd = this.inWater ? 'stepWater' : this.indoor ? 'stepIn' : 'step';
        g.audio.play(snd, undefined, undefined, this.crouch ? 0.25 : wantSprint ? 0.9 : 0.5);
        const sneak = 1 - this.lv('sneak') * 0.06;
        g.noise(this.pos.x, this.pos.z, (this.crouch ? 2.2 : wantSprint ? 13 : 6) * sneak * (this.inWater ? 1.5 : 1), 'step');
      }
    }
    this.indoor = g.world.buildingAt(this.pos.x, this.pos.z);
    this.tickNeeds(dt, speed, wantSprint);
    this.aiming = locked && inp.mb[2] && this.weapon && ITEMS[this.weapon.id].t === 'gun' && !this.action;
    this.aimK = lerp(this.aimK, this.aiming ? 1 : 0, clamp(dt * 12, 0, 1));
    this.updateAction(dt, moving);
    if (locked && !g.sleeping && !this.climb) this.updateCombat(dt, inp);
    this.applyCamera(dt);
  }

  updateAction(dt, moving) {
    const a = this.action;
    if (!a) return;
    a.t += dt;
    if (a.loop) { a.sT += dt; if (a.sT > a.loop) { a.sT = 0; this.game.audio.play(a.sound, this.pos.x, this.pos.z); if (a.noise) this.game.noise(this.pos.x, this.pos.z, a.noise, 'work'); } }
    if (a.t >= a.dur) { this.action = null; a.fn(); }
    void moving;
  }

  // Space: a short hop (about half a metre) from the ground; crouching, Space stands up first. Against a wall it vaults instead
  // (tryVault). The server allows a body up to 3 m over the floor, so no check is needed there.
  jump() {
    const g = this.game;
    if (this.crouch) { this.crouch = false; return; }
    if (this.vy !== 0 || this.climb || this.vehicle || this.inWater || this.endur < 4 || (this.jumpCool || 0) > 0) return;
    const fy = g.world.standAt ? g.world.standAt(this.pos.x, this.pos.z, this.pos.y) : this.pos.y;
    if (fy == null || this.pos.y > fy + 0.05) return;                           // in the air already
    const k = (this.hasLegInjury() ? 0.7 : 1) * (this.weight() > this.capacity() ? 0.75 : 1);
    this.vy = 3.5 * k; this.pos.y += 0.01; this.jumpCool = 0.45;
    this.endur = Math.max(0, this.endur - 2.5 * STAMINA_COST);
    g.noise(this.pos.x, this.pos.z, 4, 'step');
  }

  // Onto furniture: Space in front of a table, bed, sofa or counter (its top up to 1.15 m above the feet, 0.95 m with an
  // injured leg or overloaded) climbs onto the top in one eased move, up first and then over the edge; a running jump lands on low
  // ones too (GameWorld.standAt). The server takes it as an ordinary move (furniture does not block moves there).
  tryMantle(mx, mz) {
    const g = this.game, W = g.world;
    if (!W.standAt || this.crouch || this.vehicle || this.climb || this.inWater || this.endur < 4 || this.vy !== 0) return false;
    let dx = mx, dz = mz; if (!dx && !dz) { dx = -Math.sin(this.yaw); dz = -Math.cos(this.yaw); }
    const L = Math.hypot(dx, dz); dx /= L; dz /= L;
    // the ray meets a piece at its middle line: reach that far, but its near edge (the line less the piece's radius) must be in reach
    // (a deep guest table's line lies 1.2 m in)
    const h = W.col.ray(this.pos.x, this.pos.z, this.pos.x + dx * (R + 2.4), this.pos.z + dz * (R + 2.4), BLOCK.MOVE, null, this.pos.y + 0.3);
    const top = h && h.seg.top; if (!top || Math.hypot(h.x - this.pos.x, h.z - this.pos.z) - (h.seg.r || 0) > R + 1.1) return false;
    const up = top.y - this.pos.y; if (up < 0.25 || up > (this.hasLegInjury() || this.weight() > this.capacity() ? 0.95 : 1.16)) return false;
    // where to land: just past the near edge (deep beds: not across), kept inside the top
    const back = Math.max(0, h.seg.r - 0.4), px = h.x - dx * back - top.cx, pz = h.z - dz * back - top.cz;
    const ix = Math.max(0, top.hx - 0.22), iz = Math.max(0, top.hz - 0.22);
    const lx = clamp(px * top.ux + pz * top.uz, -ix, ix), lz = clamp(-px * top.uz + pz * top.ux, -iz, iz);
    const tx = top.cx + lx * top.ux - lz * top.uz, tz = top.cz + lx * top.uz + lz * top.ux;
    if (Math.abs(W.standAt(tx, tz, top.y + 0.05) - top.y) > 0.06) return false;          // something else is the top there
    if (!W.col.free(tx, tz, 0.26, top.y)) return false;                                    // room for the body up there
    const w = W.col.ray(this.pos.x, this.pos.z, tx, tz, BLOCK.MOVE, h.seg, top.y + 0.9); if (w && w.seg.type !== SEG.FURN) return false;   // no wall in between
    this.climb = { t: 0, dur: 0.26 + up * 0.32, x0: this.pos.x, z0: this.pos.z, x1: tx, z1: tz, y0: this.pos.y, y1: top.y, mantle: up };
    this.endur = Math.max(0, this.endur - (1.5 + up * 2) * STAMINA_COST); this.vel.x = this.vel.z = 0;
    g.audio.play('climb', this.pos.x, this.pos.z, 0.35); g.noise(this.pos.x, this.pos.z, 4, 'step');
    return true;
  }

  // Over a wall: running into it (or Space against it) vaults a low wall or fence (top up to 1 m above the feet) and climbs a
  // yard wall up to 2.5 m (slower, costs breath, not with an injured leg or overloaded), when there is free floor right
  // behind it to land on, room to stand there and room over the wall (gworld.climbRoom). The server accepts one such hop a
  // second, by the same rule (server/game/sim.go Accept, climb.go).
  tryVault(seg, mx, mz, want) {
    const g = this.game;
    if (!seg || !want || this.crouch || this.vehicle || this.climb || (this.vaultCool || 0) > 0 || !(mx || mz) || this.endur < 5) return false;
    // from the ground only: a vault started in a jump kept the jump's rise, carried the body over a metro entrance's parapet and
    // on over the pit and the far parapet at street height, as if walking on the hidden ground
    if (this.vy !== 0) return false;
    { const sy = g.world.standAt ? g.world.standAt(this.pos.x, this.pos.z, this.pos.y) : this.pos.y; if (sy == null || this.pos.y > sy + 0.05) return false; }
    const top = Math.max(seg.y0, seg.y1) - this.pos.y; if (top < 0.3 || top > 2.5 || seg.type !== SEG.WALL) return false;
    if (top > 1.0 && (this.hasLegInjury() || this.weight() > this.capacity() || this.endur < 15)) return false;      // a wall to climb, not a fence to hop
    const ex = seg.x1 - seg.x0, ez = seg.z1 - seg.z0, L = Math.hypot(ex, ez) || 1;
    let nx = -ez / L, nz = ex / L; if ((this.pos.x - seg.x0) * nx + (this.pos.z - seg.z0) * nz > 0) { nx = -nx; nz = -nz; }   // normal away from me
    if (mx * nx + mz * nz < 0.55) return false;                                    // heading at it, not along it
    const t = clamp(((this.pos.x - seg.x0) * ex + (this.pos.z - seg.z0) * ez) / (L * L), 0.02, 0.98), px = seg.x0 + ex * t, pz = seg.z0 + ez * t;
    const x1 = px + nx * (0.3 + (seg.r || 0.13) + 0.32), z1 = pz + nz * (0.3 + (seg.r || 0.13) + 0.32);
    const fy = g.world.floorAt ? g.world.floorAt(x1, z1, this.pos.y + top + 0.1) : this.pos.y;
    if (fy == null || fy > this.pos.y + top - 0.2 || fy < this.pos.y - 2.0) return false;       // a floor to land on, not a drop
    // room for the body there and over the wall: not into a roof, under the next floor or through the storey above (gworld.climbRoom)
    if (!g.world.climbRoom(this.pos.x, this.pos.z, this.pos.y, px, pz, this.pos.y + top, x1, z1, fy)) return false;
    // onto higher ground (beyond a step): the body rises with the climb, so it ends standing on that floor
    this.climb = { t: 0, dur: top <= 1.0 ? 0.42 + top * 0.2 : 0.5 + top * 0.32, x0: this.pos.x, z0: this.pos.z, x1, z1, vault: top, ...(fy > this.pos.y + 0.3 ? { y0: this.pos.y, y1: fy } : {}) };
    this.vaultCool = 1.0; this.endur = clamp(this.endur - (top <= 1.0 ? 3 : 4 + top * 3) * STAMINA_COST, 0, 100);
    g.audio.play('climb', this.pos.x, this.pos.z, 0.55); g.noise(this.pos.x, this.pos.z, 7, 'step');
    return true;
  }

  // stamina, panic, calm: short-lived, kept here; needs, wounds, infection, body heat, wetness and the flashlight battery are the server's
  tickNeeds(dt, speed, sprint) {
    const g = this.game, fit = this.lv('fitness');
    if (sprint) this.endur = clamp(this.endur - dt * (3.8 - fit * 0.2) * (this.weight() > this.capacity() ? 1.6 : 1) * STAMINA_COST, 0, 100);
    else this.endur = clamp(this.endur + dt * (speed > 0.5 ? 1.7 : 3.4) * (1 + fit * 0.06) * (this.fatigue > 75 ? 0.6 : 1), 0, 100);
    if (this.weight() > this.capacity() * 1.25 && speed > 0.5) this.endur = clamp(this.endur - dt * 1.4 * STAMINA_COST, 0, 100);
    const near = g.zombies.threat(this.pos.x, this.pos.z);
    const des = clamp(1 - g.time.day * 0.035 - this.kills * 0.002, 0.3, 1);
    if (near > 0 && this.calm <= 0) this.panic = clamp(this.panic + dt * near * 5.5 * des, 0, 100);
    else this.panic = clamp(this.panic - dt * (near > 0 ? 2 : 7), 0, 100);
    this.calm = Math.max(0, this.calm - dt);
  }

  toggleLight() {
    const g = this.game;
    if (this.light) { this.light = false; g.audio.play('ui'); return; }
    if (this.has('flashlight') && (this.flashBat > 0 || this.has('battery'))) { this.light = 'flash'; g.audio.play('ui'); }
    else if (this.has('candle') && (this.has('lighter') || this.has('matches'))) { this.light = 'candle'; g.audio.play('fire'); }
    else g.msg(this.has('flashlight') ? 'The flashlight needs batteries.' : 'You have no light source.', 'warn');
  }

  // ------------------------------------------------------------------ combat
  updateCombat(dt, inp) {
    const g = this.game, w = this.weapon, d = w ? ITEMS[w.id] : null;
    // wheel cycles weapons
    if (inp.wheel) {
      const ws = this.inv.filter((i) => ['melee', 'gun'].includes(ITEMS[i.id].t));
      if (ws.length) { const ix = ws.findIndex((i) => i.uid === this.primary); const nx = ((ix + (inp.wheel > 0 ? 1 : -1)) % (ws.length + 1) + ws.length + 1) % (ws.length + 1); const n = ws[nx]; g.mp.op({ t: 'equip', uid: n ? n.uid : this.primary }); this.primary = n ? n.uid : null; g.view.setWeapon(this.weapon); g.audio.play('equip'); this.cool = 0.25; this.swing = null; }
    }
    // a body on the shoulders: both hands hold it; a click throws it the way I look (the server moves it)
    if (this.carry) {
      if (inp.mpressed.has(0) && !this.action) { g.mp.op({ t: 'carry', what: 'throw', dx: -Math.sin(this.yaw), dz: -Math.cos(this.yaw) }); g.audio.play('swing', undefined, undefined, 0.8, 0.7); }
      return;
    }
    // shove / stomp: V (the usual melee key), or the right mouse button when no gun is in hand (a gun aims with it); bare hands
    // shove with the left button too
    const gun = d && d.t === 'gun';
    if ((inp.pressed.has('KeyV') || (!gun && inp.mpressed.has(2)) || (!w && inp.mpressed.has(0))) && this.shoveCool <= 0 && !this.swing) { this.tryStompOrShove(); }
    if (this.swing) {
      const s = this.swing; s.t += dt;
      if (!s.done && s.t >= s.hitAt) { s.done = true; this.meleeHit(w, d); }
      if (s.t >= s.dur) this.swing = null;
      return;
    }
    if (this.action) { if (inp.mpressed.has(0)) this.cancelAction(); return; }
    if (!w) return;
    if (d.t === 'melee') {
      if (inp.mb[0] && this.cool <= 0) {
        const tired = this.endur < 12 ? 1.45 : 1;
        const dur = d.swing * tired * (1 - this.lv(d.skill) * 0.02);
        this.swing = { t: 0, dur, hitAt: dur * 0.42, done: false };
        this.cool = dur + 0.06;
        this.endur = Math.max(0, this.endur - (2.2 + d.w * 1.6) * STAMINA_COST);
        g.audio.play('swing', undefined, undefined, 0.7, 0.6 / d.swing);
        g.view.swing(dur);
      }
    } else if (d.t === 'gun') {
      if (inp.pressed.has('KeyR')) { this.reload(); return; }
      const trig = d.auto ? inp.mb[0] : inp.mpressed.has(0);
      if (trig && this.cool <= 0) {
        if (w.m <= 0) { g.audio.play('dry'); this.cool = 0.25; if (this.has(d.ammo)) this.reload(); else g.msg('Out of ammunition.', 'warn'); return; }
        this.fire(w, d);
      }
    }
  }

  reload() {
    const w = this.weapon, d = w && ITEMS[w.id], g = this.game;
    if (!w || d.t !== 'gun' || w.m >= d.mag || this.action) return;
    if (!this.has(d.ammo)) { g.msg(`No ${ITEMS[d.ammo].n.toLowerCase()}.`, 'warn'); return; }
    g.view.reload(d.reload);
    this.startAction('Reloading', d.reload * (1 - this.lv('aim') * 0.04), () => {
      const need = d.mag - w.m, have = this.count(d.ammo), n = Math.min(need, have);
      this.consume(d.ammo, n); w.m += n; g.ui.dirty = true;
      g.mp.op({ t: 'reload' });
    }, { sound: 'reload', walk: true });
  }

  aimDir(spread) {
    const f = this.fwd, a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * spread;
    // perturb within a cone
    const right = this.tmp.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const ux = f.y * right.z - f.z * right.y, uy = f.z * right.x - f.x * right.z, uz = f.x * right.y - f.y * right.x;
    const cx = Math.cos(a) * r, cy = Math.sin(a) * r;
    const dx = f.x + right.x * cx + ux * cy, dy = f.y + right.y * cx + uy * cy, dz = f.z + right.z * cx + uz * cy;
    const l = Math.hypot(dx, dy, dz);
    return [dx / l, dy / l, dz / l];
  }

  fire(w, d) {
    const g = this.game, aim = this.lv('aim');
    w.m--; this.cool = d.rof;
    g.mp.op({ t: 'fire' });                               // before the hits: the server lets this shot's pellets land
    const spread = d.spread * (this.aiming ? 0.4 : 1) * (1 + this.panic / 70) * (this.speed > 1 ? 1.6 : 1) * (1 - aim * 0.06) * (1 + this.pain / 120) * (1 + this.drunk / 60);
    const fy0 = this.pos.y || 0, ex = this.pos.x, ey = fy0 + this.eye - 0.06, ez = this.pos.z;
    const n = d.pellets || 1;
    for (let p = 0; p < n; p++) {
      const dir = this.aimDir(d.pellets ? d.spread : spread);
      const range = d.pellets ? 26 : 130;
      const hl = Math.hypot(dir[0], dir[2]) || 1e-6;
      let maxT = range;
      // walls
      const wall = g.world.col.ray(ex, ez, ex + dir[0] * range, ez + dir[2] * range, BLOCK.SHOT, null, ey);
      if (wall) maxT = wall.t * range;
      // glass in the way shatters
      const gl = g.world.col.ray(ex, ez, ex + dir[0] * maxT, ez + dir[2] * maxT, BLOCK.MOVE, null, ey);
      if (gl && gl.seg.type === SEG.WINDOW && gl.seg.tile.nd) { const wi = gl.seg.tile.nd.wins[gl.seg.ref]; const hy = ey + dir[1] * gl.t * maxT; if (wi.state === 0 && hy > wi.y0 && hy < wi.y1) g.breakWindow(gl.seg.tile, gl.seg.ref); }
      // another player in the line of fire, before the first wall (when the server allows fights between players)
      let best = null;
      for (const o of g.mp.targets()) {
        const p = o.g.position, t = ((p.x - ex) * dir[0] + (p.z - ez) * dir[2]) / (hl * hl);   // along the shot, in units of dir
        if (t <= 0 || t > maxT) continue;
        const cx = ex + dir[0] * t, cz = ez + dir[2] * t, cy = ey + dir[1] * t;
        if (Math.hypot(cx - p.x, cz - p.z) > 0.38 || cy < p.y - 0.05 || cy > p.y + 1.85) continue;
        if (!best || t < best.t) best = { o, t, y: cy - p.y };
      }
      if (best) {
        const head = best.y > 1.5, legs = best.y < 0.8, p = best.o.g.position;
        g.mp.pvpHit(best.o, rand(d.dmg[0], d.dmg[1]) * (head ? 3.2 : legs ? 0.6 : 1) * (1 - Math.min(0.5, best.t / range * 0.6)), { gun: true, head, legs });
        g.fx.blood(p.x, p.y + best.y, p.z, 8, 2, dir[0] / hl, dir[2] / hl);
        maxT = best.t;
      }
      const hits = g.zombies.rayHits(ex, ey, ez, dir, maxT);
      let pierce = d.pierce || 0, endT = maxT, hitZ = false;
      for (const h of hits) {
        const head = h.y > h.z.h * 0.83, legs = h.y < h.z.h * 0.4;
        let dmg = rand(d.dmg[0], d.dmg[1]) * (head ? 3.2 : legs ? 0.6 : 1) * (1 - Math.min(0.5, h.t / range * 0.6));
        g.zombies.damage(h.z, dmg, { dirX: dir[0] / hl, dirZ: dir[2] / hl, head, legs, gun: true, x: h.x, y: h.y, zz: h.zz });
        hitZ = true; endT = h.t;
        if (pierce-- <= 0) break; else endT = maxT;
      }
      const tx = ex + dir[0] * endT, ty = ey + dir[1] * endT, tz = ez + dir[2] * endT;
      g.fx.tracer(ex + dir[0] * 0.8 + Math.cos(this.yaw) * 0.14, ey - 0.1, ez + dir[2] * 0.8 - Math.sin(this.yaw) * 0.14, tx, ty, tz);
      if (!hitZ && ty > fy0) g.fx.puff(tx, ty, tz, 0xb8b0a0, 5); else if (!hitZ) { const k = (ey - fy0) / -dir[1]; g.fx.puff(ex + dir[0] * k, fy0 + 0.05, ez + dir[2] * k, 0x9a8f78, 5); }
    }
    g.audio.play(d.vm === 'pistol' ? 'pistol' : d.vm === 'shotgun' ? 'shotgun' : 'rifle', this.pos.x, this.pos.z);
    g.noise(this.pos.x, this.pos.z, d.noise, 'gun');
    g.fx.muzzle(ex + this.fwd.x * 0.9, ey - 0.08, ez + this.fwd.z * 0.9);
    g.view.recoil(d.recoil);
    this.kick += d.recoil * (this.aiming ? 0.7 : 1); this.shakeAmt = Math.min(1, this.shakeAmt + d.recoil * 3);
    g.ui.dirty = true;
  }

  // zombies in front within reach, sorted by distance
  targetsInArc(range, arcDeg) {
    const g = this.game, out = [], half = (arcDeg * Math.PI / 180) / 2;
    const face = Math.atan2(-Math.sin(this.yaw), -Math.cos(this.yaw));  // atan2(dx, dz) of forward
    for (const z of g.zombies.near(this.pos.x, this.pos.z, range + 0.6)) {
      if (z.state === 'dead') continue;
      const dx = z.x - this.pos.x, dz = z.z - this.pos.z, dist = Math.hypot(dx, dz);
      if (dist > range + z.r) continue;
      if (dist > 0.5 && Math.abs(angDiff(Math.atan2(dx, dz), face)) > half + 0.25 / dist) continue;
      if (Math.abs((z.y || 0) - (this.pos.y || 0)) > 1.2) continue;                 // another floor
      if (dist > 0.8 && g.world.col.ray(this.pos.x, this.pos.z, z.x, z.z, BLOCK.SHOT, null, (this.pos.y || 0) + 1.2)) continue;
      out.push({ z, dist, dx, dz });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }

  meleeHit(w, d) {
    const g = this.game;
    if (!w || !d) return;
    const sk = this.lv(d.skill), str = this.lv('strength');
    // looking down at a downed zombie favours it
    const ts = this.targetsInArc(d.range, d.arc);
    let n = 0;
    for (const t of ts) {
      if (n >= d.hits) break;
      const z = t.z, downed = z.state === 'down' || z.state === 'rise';
      if (downed && this.pitch > -0.35 && ts.some((o) => o.z.state !== 'down' && o.z.state !== 'rise')) continue;
      const l = t.dist || 1, dirX = t.dx / l, dirZ = t.dz / l;
      const behind = z.facingAway(this.pos.x, this.pos.z) && !z.aware;
      let dmg = rand(d.dmg[0], d.dmg[1]) * (1 + sk * 0.08) * (1 + str * 0.03) * (this.endur < 12 ? 0.55 : 1) * (this.panic > 65 ? 0.85 : 1) * (n > 0 ? 0.75 : 1);
      let crit = Math.random() < 0.1 + sk * 0.03 + (downed ? 0.25 : 0);
      if (d.stab && behind) { dmg = 999; crit = true; g.msg('Silent kill.', 'good'); }
      if (crit) dmg *= 2;
      if (downed) dmg *= 1.5;
      g.zombies.damage(z, dmg, { dirX, dirZ, knock: d.knock * (1 + str * 0.06) + (crit ? 0.3 : 0), crit, blade: d.skill !== 'blunt', head: crit, push: 0.5 + d.w * 0.25 });
      n++;
    }
    // players in reach (when the server allows fights between players)
    if (n < d.hits) {
      const face = Math.atan2(-Math.sin(this.yaw), -Math.cos(this.yaw)), half = (d.arc * Math.PI / 180) / 2;
      for (const o of g.mp.targets()) {
        if (n >= d.hits) break;
        const p = o.g.position, dx = p.x - this.pos.x, dz = p.z - this.pos.z, dist = Math.hypot(dx, dz);
        if (dist > d.range + 0.35 || Math.abs(p.y - (this.pos.y || 0)) > 1.2) continue;
        if (dist > 0.5 && Math.abs(angDiff(Math.atan2(dx, dz), face)) > half + 0.25 / dist) continue;
        if (dist > 0.8 && g.world.col.ray(this.pos.x, this.pos.z, p.x, p.z, BLOCK.SHOT, null, (this.pos.y || 0) + 1.2)) continue;
        const dmg = rand(d.dmg[0], d.dmg[1]) * (1 + sk * 0.08) * (1 + str * 0.03) * (this.endur < 12 ? 0.55 : 1);
        g.mp.pvpHit(o, dmg, {}); g.fx.blood(p.x, p.y + 1.2, p.z, 8, 2, dx / (dist || 1), dz / (dist || 1)); n++;
      }
    }
    if (n) {
      g.audio.play(d.skill === 'blunt' ? 'hit' : 'hitBlade', this.pos.x + this.fwd.x, this.pos.z + this.fwd.z, 1, 0.8 + Math.random() * 0.4);
      g.hitStop(0.045 + Math.min(0.03, d.w * 0.012));
      this.shakeAmt = Math.min(1, this.shakeAmt + 0.22 + d.w * 0.08);
      g.view.impact();
      g.noise(this.pos.x, this.pos.z, 9, 'hit');               // weapon wear: the server's
      return;
    }
    // no body hit: maybe a window or door
    const tgt = g.world.pick(g.camera.position, this.fwd, d.range + 0.3);
    if (tgt && tgt.type === 'window') {
      if (tgt.o.bars > 0) { g.mp.bash(tgt.t, 'win', tgt.i, rand(d.dmg[0], d.dmg[1]) * (d.chop ? 1.6 : d.skill === 'blunt' ? 0.8 : 0.3) * (1 + str * 0.05)); g.audio.play('thump', tgt.x, tgt.z, 0.6); g.noise(tgt.x, tgt.z, 14, 'thump'); }   // planks: the server breaks them
      else if (tgt.o.state === 0) { g.breakWindow(tgt.t, tgt.i); this.shakeAmt += 0.2; }
    } else if (tgt && tgt.type === 'door' && !tgt.o.open) {
      const dm = rand(d.dmg[0], d.dmg[1]) * (this.weapon && this.weapon.id === 'sledgehammer' ? 2.0 : d.chop ? 1.6 : d.skill === 'blunt' ? 0.8 : 0.3) * (1 + str * 0.05);   // sledgehammer: server SledgeDoorK (owner, 2026-12-03); the door's material is the server's
      g.hitDoor(tgt.t, tgt.i, dm);
      this.shakeAmt += 0.2; g.view.impact();
    } else if (!tgt && g.build) {                                // a piece players built: its planks, its glass, the piece (server: BashBuilt)
      const r = g.build.hitTarget(g.camera.position, this.fwd, d.range + 0.3);
      if (r) { g.build.bash(r, rand(d.dmg[0], d.dmg[1]) * (this.weapon && this.weapon.id === 'sledgehammer' ? 2.0 : d.chop ? 1.6 : d.skill === 'blunt' ? 0.8 : 0.3) * (1 + str * 0.05)); this.shakeAmt += 0.2; g.view.impact(); }
    }
  }

  tryStompOrShove() {
    const g = this.game;
    this.shoveCool = 0.62;
    // stomp a downed zombie at your feet when looking down
    if (this.pitch < -0.45) {
      const ts = this.targetsInArc(1.5, 150).filter((t) => t.z.state === 'down' || t.z.state === 'rise');
      if (ts.length) {
        const t = ts[0], l = t.dist || 1;
        g.view.stomp();
        g.zombies.damage(t.z, rand(26, 44) * (1 + this.lv('strength') * 0.05) * (this.worn.feet ? 1 : 0.7), { dirX: t.dx / l, dirZ: t.dz / l, crit: Math.random() < 0.3, head: true, stomp: true });
        g.audio.play('stomp', t.z.x, t.z.z); g.hitStop(0.05); this.shakeAmt += 0.3; this.kick -= 0.05;
        this.endur = Math.max(0, this.endur - 3 * STAMINA_COST);
        return;
      }
    }
    g.view.shove();
    this.endur = Math.max(0, this.endur - 2.5 * STAMINA_COST);
    const ts = this.targetsInArc(1.55, 110);
    let any = false;
    for (const t of ts) {
      if (t.z.state === 'down') continue;
      const l = t.dist || 1;
      g.zombies.shove(t.z, t.dx / l, t.dz / l, 1 + this.lv('strength') * 0.07);
      any = true;
    }
    if (any) { g.audio.play('shove', this.pos.x + this.fwd.x, this.pos.z + this.fwd.z); this.shakeAmt += 0.12; g.hitStop(0.02); }
    else {
      g.audio.play('swing', undefined, undefined, 0.35, 1.3);
      const tgt = g.world.pick(g.camera.position, this.fwd, 1.9);
      if (tgt && tgt.type === 'window' && tgt.o.state === 0 && tgt.o.bars === 0 && !this.weapon) {
        g.breakWindow(tgt.t, tgt.i);
        if (Math.random() > this.protection('hands', false) && Math.random() < 0.5) { this.injure('cut', 'hands'); this.hurt(3, 'broken glass'); }
      } else if (tgt && tgt.type === 'door' && !tgt.o.open) g.hitDoor(tgt.t, tgt.i, 6 + this.lv('strength') * 1.5);
      else if (!tgt && g.build) { const r = g.build.hitTarget(g.camera.position, this.fwd, 1.9); if (r) g.build.bash(r, 6 + this.lv('strength') * 1.5); }   // a kick at a built door
    }
  }

  // ------------------------------------------------------------------ camera
  applyCamera(dt) {
    const g = this.game, cam = g.camera;
    this.kick = lerp(this.kick, 0, clamp(dt * 9, 0, 1));
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 3.2);
    const sh = this.shakeAmt * this.shakeAmt * 0.035;
    const bk = clamp((this.speed || 0) / 3, 0, 1.6), bobY = Math.sin(this.bob * 2) * 0.034 * bk, bobX = Math.cos(this.bob) * 0.022 * bk;
    // the eye glides over steps and stairs instead of jumping; a landing dips it (a spring); strafing leans a little
    const y = this.pos.y || 0;
    if (this.camY === undefined || Math.abs(y - this.camY) > 0.7 || this.vehicle) this.camY = y; else this.camY += (y - this.camY) * clamp(dt * 15, 0, 1);
    this.dip = this.dip || 0; this.dipV = (this.dipV || 0) - (this.landDipV || 0); this.landDipV = 0;
    this.dipV += (-this.dip * 140 - this.dipV * 16) * dt; this.dip = clamp(this.dip + this.dipV * dt, -0.25, 0.08);
    this.lean = lerp(this.lean || 0, -(this.strafe || 0) * 0.016 * clamp((this.speed || 0) / 3, 0, 1.2), clamp(dt * 6, 0, 1));
    const drunk = this.drunk > 15 ? Math.sin(g.clock * 0.9) * this.drunk * 0.0009 : 0;
    const fever = this.infected && this.infT / this.infLen > 0.5 ? Math.sin(g.clock * 1.7) * 0.012 : 0;
    if (!this.vehicle) cam.position.set(this.pos.x + Math.cos(this.yaw) * bobX, this.camY + this.eye + bobY + this.dip, this.pos.z - Math.sin(this.yaw) * bobX);
    // the body goes with a melee swing: the head lifts a little on the wind-up and drops into the strike
    const ef = g.view && g.view.effort, swingNod = ef ? 0.03 * ef.w - 0.055 * ef.hv * ef.s - 0.02 * ef.f : 0, swingRoll = ef ? -0.02 * ef.w + 0.03 * ef.s : 0;
    const nod = Math.sin(this.bob * 2 + 0.6) * 0.0045 * bk + this.dip * 0.35 + swingNod;
    cam.rotation.set(this.pitch + this.kick + nod + (Math.random() - 0.5) * sh + fever, this.yaw + (Math.random() - 0.5) * sh + drunk, this.roll + (this.vehicle ? 0 : this.lean + swingRoll) + (Math.random() - 0.5) * sh * 0.6 + drunk * 2, 'YXZ');
    const car = this.vehicle, carFov = car ? clamp(Math.abs(car.vf || 0) * 0.3, 0, 9) : 0;
    if (car && g.vehicles.view === 'seat' && car.susp) cam.rotation.z += car.susp.rx * 0.7;   // lean with the body
    const fovT = (g.opts.fov || 75) + (this.sprinting ? 10 : 0) - this.aimK * 22 + carFov;
    if (Math.abs(cam.fov - fovT) > 0.05) { cam.fov = lerp(cam.fov, fovT, clamp(dt * 8, 0, 1)); cam.updateProjectionMatrix(); }
  }

  // a fall: more than about 4 m hurts
  landHard(vy) { const dmg = (Math.abs(vy) - 9) * 9; if (dmg > 2) { this.hurt(dmg, 'a fall'); this.game.audio.play('bodyfall', this.pos.x, this.pos.z, 0.6); if (dmg > 12 && !this.dead) this.injure('fracture', 'legs'); } }

  describe(it) { return itemName(it, this.game.time.day); }
}

function makeSplit(it, q) {
  const o = makeItem(it.id, q);
  if (it.b !== undefined) o.b = it.b;
  return o;
}

export { INJ };
