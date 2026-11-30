// Cars: parked across the city, lootable (boot or load bed, glovebox, seats), lockable, drivable.
// Model (src/carmodels.js): a lofted body with wheel arches, glass in frames, lamps, a simple interior (seats, dashboard,
// steering wheel), and a cheap far version beyond NEAR_D metres; the wheels are shared instanced meshes that turn and steer. Driving: a light grip model (the car can slide; the handbrake lets the
// rear go), gears for the engine sound, suspension that leans the body, and two views (driver's seat, chase camera: V).
// Multiplayer (server/gamecar.go): locks, the key, fuel, engine, glass and seats are the server's; boot, glovebox and seats are
// server containers. The driver's browser drives the car (no waiting for the network) and sends it 20 times a second; the
// server checks each move and passes it on. Everyone else, passengers included, plays that stream back about 110 ms late,
// timed by the driver's own clock, so a car glides even when packets arrive bunched up.
import * as THREE from 'three';
import { TILE, clamp, lerp, rand } from './util.js';
import { SEG } from './collide.js';
import { rollLoot, makeItem } from './items.js';
import { CAR_TYPES, rollCar } from './cartypes.js';
import { buildCar, carMaterial, tyreGeometry, rimGeometry, wheelSpots, steeringWheelGeometry } from './carmodels.js';
export { CAR_TYPES };

const modelCache = new Map();
// model: { body, glass, lamps, far } geometries in car space (+z forward, +x the driver's side) and where things are.
//   body ends with the steering wheel (nBody vertices before it): the car the player drives draws its own, turning one.
function carModel(type, color, wreck) {
  const key = type.id + ':' + color + (wreck ? ':w' : '');
  if (modelCache.has(key)) return modelCache.get(key);
  const m = buildCar(type, color, wreck, 0), f = buildCar(type, color, wreck, 1);
  m.far = f.body;
  if (wreck) m.S.sink = m.S.wr * (1 - m.S.rimR);        // burnt tyres: the wreck sits on its rims
  if (wreck) for (const g of [m.body, m.far]) g.translate(0, -m.S.sink, 0);
  modelCache.set(key, m);
  return m;
}

export { carModel };
const VIEW_KEY = 'tashkent.carView';
const NEAR_D = 45;           // metres: closer cars are drawn with glass, interior and the detailed wheels

export class Vehicles {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.mat = carMaterial();
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x2c3a44, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });   // lamps of cars with their lights on
    this.head = new THREE.SpotLight(0xfff2d8, 0, 70, 0.62, 0.5, 1.1);
    this.head.castShadow = false;
    game.scene.add(this.head); game.scene.add(this.head.target);
    this.noiseT = 0; this.lights = false;
    try { this.view = localStorage.getItem(VIEW_KEY) || 'seat'; } catch (e) { this.view = 'seat'; }
    // wheels: instanced tyres and rims, a detailed pair near the player and a cheap pair further away (all cars)
    const MAXW = 480;
    this.wheelMat = carMaterial();
    this.tyres = new THREE.InstancedMesh(tyreGeometry(false), this.wheelMat, MAXW);
    this.rims = new THREE.InstancedMesh(rimGeometry(false), this.wheelMat, MAXW);
    this.tyresFar = new THREE.InstancedMesh(tyreGeometry(true), this.wheelMat, MAXW);
    this.rimsFar = new THREE.InstancedMesh(rimGeometry(true), this.wheelMat, MAXW);
    for (const m of [this.tyres, this.rims, this.tyresFar, this.rimsFar]) { m.count = 0; m.castShadow = true; m.frustumCulled = false; game.scene.add(m); }
    // the steering wheel of the car I drive
    this.steerWheel = new THREE.Mesh(steeringWheelGeometry().build(), this.mat);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v3 = new THREE.Vector3(); this.e = new THREE.Euler(); this.s3 = new THREE.Vector3();
    this.chase = new THREE.Vector3(); this.idleLook = 0;
    this.hud = null;
  }

  makeCar(id, x, z, yaw, saved) {
    const r = rollCar(id);
    const car = {
      id, x, z, yaw, type: r.type, color: r.color, roll: r, speed: 0, vx: 0, vz: 0, yawRate: 0, steer: 0, on: false,
      wreck: r.wreck, fuel: r.fuel, hp: r.hp, key: r.key, locked: r.locked, trunkLocked: r.type.open ? 0 : r.locked, hot: 0, alarm: r.alarm, glass: 3,
      trunk: null, glove: null, dirty: false, wroll: 0, susp: { px: 0, pv: 0, rx: 0, rv: 0, hy: 0, hv: 0 }, gear: 1, rpm: 0.12, skid: 0,
    };
    if (saved) Object.assign(car, saved, { type: CAR_TYPES.find((t) => t.id === saved.type) || r.type });
    car.hot = car.hot ? 1 : 0;
    if (car.wreck) { car.fuel = 0; car.hp = 0; car.locked = 0; car.trunkLocked = 0; car.key = 0; }
    const sv = this.serverState(id); if (sv) this.applyState(car, sv);
    const M = carModel(car.type, car.color, car.wreck);
    car.model = M;
    car.root = new THREE.Group(); car.bodyG = new THREE.Group(); car.root.add(car.bodyG);
    car.mesh = new THREE.Mesh(M.body, this.mat); car.mesh.castShadow = true; car.mesh.receiveShadow = true; car.bodyG.add(car.mesh); car.lod = 0;
    if (M.glass) { car.glassMesh = new THREE.Mesh(M.glass, this.glassMat); car.glassMesh.renderOrder = 2; car.bodyG.add(car.glassMesh); }
    if (M.lamps) { car.glowMesh = new THREE.Mesh(M.lamps, this.glowMat); car.glowMesh.visible = false; car.bodyG.add(car.glowMesh); }
    car.seg = this.game.world.col.make(0, 0, 0, 0, SEG.CAR, car.type.W / 2);
    car.seg.owner = car;
    this.place(car);
    this.game.scene.add(car.root);
    this.list.push(car);
    return car;
  }

  place(car) {
    const col = this.game.world.col, h = car.type.L / 2 - car.type.W / 2, fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    col.remove(car.seg);
    car.seg.x0 = car.x - fx * h; car.seg.z0 = car.z - fz * h; car.seg.x1 = car.x + fx * h; car.seg.z1 = car.z + fz * h;
    col.add(car.seg);
    if (this.game.world.floorAt) car.y = this.game.world.floorAt(car.x, car.z, car.y ?? null) ?? car.y ?? 0;
    car.root.position.set(car.x, car.y || 0, car.z); car.root.rotation.y = car.yaw;
  }

  save(car) {
    if (this.game.mp) return;                           // the server keeps cars
    const o = { x: car.x, z: car.z, yaw: car.yaw, type: car.type.id, color: car.color, wreck: car.wreck, fuel: car.fuel, hp: car.hp, key: car.key, locked: car.locked, trunkLocked: car.trunkLocked, hot: car.hot, alarm: car.alarm, glass: car.glass, trunk: car.trunk, glove: car.glove };
    this.game.state.cars[car.id] = o;
  }

  saved() { return this.game.mp ? this.game.mp.cars : this.game.state.cars; }     // multiplayer: the cars the server keeps

  spawnTile(t) {
    const g = this.game, C = t.nd.cars, saved = this.saved();
    for (let i = 0; i < C.length; i += 4) {
      const id = t.world2 ? t.key + ':c' + Math.round(C[i] * 10) + '_' + Math.round(C[i + 1] * 10) : t.key + ':' + (i / 4);     // new city: position ids
      if (saved[id]) continue;                         // handled below (it may have been driven elsewhere)
      if (this.list.some((c) => c.id === id)) continue;
      // my road angles are atan2(dz, dx); cars use yaw where forward = (sin, cos)
      this.makeCar(id, C[i], C[i + 1], Math.PI / 2 - C[i + 2], null);
    }
    for (const id in saved) {
      const s = saved[id];
      if (Math.floor(s.x / TILE) !== t.tx || Math.floor(s.z / TILE) !== t.tz) continue;
      if (this.list.some((c) => c.id === id)) continue;
      this.makeCar(id, s.x, s.z, s.yaw, s);
    }
  }

  dropTile(t) {
    const P = this.game.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (c === P.vehicle) continue;
      if (Math.floor(c.x / TILE) === t.tx && Math.floor(c.z / TILE) === t.tz) this.removeCar(i);
    }
  }

  removeCar(i) {
    const c = this.list[i];
    if (c.dirty && !this.game.mp) this.save(c);
    this.game.world.col.remove(c.seg);
    this.game.scene.remove(c.root);
    this.list.splice(i, 1);
  }

  clear() { for (let i = this.list.length - 1; i >= 0; i--) { this.game.world.col.remove(this.list[i].seg); this.game.scene.remove(this.list[i].root); } this.list = []; }

  // ------------------------------------------------------------------ server state (locks, ignition key)
  serverState(id) { const v = (this.game.state.tiles[id.split(':')[0]] || {}).v; return v && v[id] ? [v[id].l, v[id].t, v[id].k] : null; }
  applyState(car, d) { car.locked = d[0] ? 1 : 0; car.trunkLocked = car.type.open ? 0 : d[1] ? 1 : 0; car.key = d[2] ? 1 : 0; this.game.ui.dirty = true; }
  applyTileStates(tile, v) { for (const id in v) { const c = this.list.find((q) => q.id === id); if (c && !c.wreck) this.applyState(c, [v[id].l, v[id].t, v[id].k]); } }
  onEvent(e) { const c = this.list.find((q) => q.id === e.s); if (c && !c.wreck) this.applyState(c, e.d); }
  op(car, what, extra) { if (this.game.mp) this.game.mp.op({ t: 'car', id: car.id, what, ...(extra || {}) }); }
  myId() { return this.game.mp ? this.game.mp.net.id : -1; }
  drivenByOther(car) { return !!car.driver && car.driver !== this.myId(); }

  // ------------------------------------------------------------------ storage (PZ-like: glovebox, seats, boot)
  container(car, which) {
    const g = this.game, names = { trunk: car.type.open ? 'load bed' : car.wreck ? 'wreck' : 'boot', glove: 'glovebox', seat: 'seats' };
    const name = car.type.n + ' — ' + names[which];
    if (g.mp) return g.mp.carBox(car, which, name);
    if (which === 'trunk') { if (!car.trunk) { car.trunk = rollLoot('trunk', 0, car.id.length * 7919, g.time.day); car.dirty = true; } return { name, items: car.trunk, owner: car }; }
    if (which === 'seat') { if (!car.seat) car.seat = []; return { name, items: car.seat, owner: car }; }
    if (!car.glove) {
      car.glove = rollLoot('glovebox', 0, car.id.length * 104729, g.time.day);
      if (car.roll.key === 2) { const k = makeItem('carkey'); k.car = car.id; k.label = car.type.n; car.glove.push(k); }
      car.dirty = true;
    }
    return { name, items: car.glove, owner: car };
  }
  // what can be reached: from a seat the glovebox, the seats and (vans, hatchbacks) the load space; at the back the boot
  storageTabs(car, inside) {
    const T = car.type, tabs = [];
    if (car.wreck) return [['Wreck', 'trunk']];
    if (inside || !car.locked) tabs.push(['Glovebox', 'glove'], ['Seats', 'seat']);
    if ((inside && T.cabin) || (!inside && (T.open || !car.trunkLocked))) tabs.push([T.open ? 'Load bed' : 'Boot', 'trunk']);
    return tabs;
  }
  openStorage(car, which, inside) {
    const tabs = this.storageTabs(car, inside);
    let i = tabs.findIndex((t) => t[1] === which); if (i < 0) i = 0;
    if (!tabs.length) return null;
    const mk = (k) => { const c = this.container(car, tabs[k][1]); c.tabs = tabs.map((t, j) => ({ label: t[0], open: () => mk(j) })); c.tab = k; return c; };
    if (tabs[i][1] === 'trunk' && !car.wreck) this.game.audio.play('trunk', car.x, car.z, 0.8);
    return mk(i);
  }

  hasKey(car) { return car.key === 1 || car.hot || this.game.player.inv.some((i) => i.id === 'carkey' && i.car === car.id); }
  myKey(car) { return this.game.player.inv.some((i) => i.id === 'carkey' && i.car === car.id); }

  // where the player stands by the car: 'rear' near the boot, otherwise at the doors
  side(car) { const P = this.game.player, along = (P.pos.x - car.x) * Math.sin(car.yaw) + (P.pos.z - car.z) * Math.cos(car.yaw); return along < -car.type.L * 0.28 ? 'rear' : 'door'; }

  setLock(car, doors, lock) {
    const g = this.game;
    if (doors) car.locked = lock ? 1 : 0; else car.trunkLocked = lock ? 1 : 0;
    this.op(car, (doors ? '' : 't') + (lock ? 'lock' : 'unlock'));
    g.audio.play(lock ? 'carLock' : 'carUnlock', car.x, car.z);
    if (!g.player.vehicle) this.blink(car);
    g.msg(`${doors ? 'Doors' : car.type.open ? 'Load bed' : 'Boot'} ${lock ? 'locked' : 'unlocked'}.`, '');
    car.dirty = true; g.ui.dirty = true;
  }
  blink(car) { car.blinkT = 0.5; }

  actions(car) {
    const g = this.game, P = g.player, A = [], T = car.type, key = this.myKey(car);
    if (car.wreck) { A.push(['Search the wreck', () => g.ui.openContainer(this.openStorage(car, 'trunk', false))]); return A; }
    const rear = this.side(car) === 'rear';
    const boot = [];
    if (T.open) boot.push(['Search the load bed', () => g.ui.openContainer(this.openStorage(car, 'trunk', false))]);
    else if (car.trunkLocked) { if (key) boot.push(['Unlock the boot', () => this.setLock(car, false, false)]); }
    else { boot.push(['Open the boot', () => g.ui.openContainer(this.openStorage(car, 'trunk', false))]); if (key) boot.push(['Lock the boot', () => this.setLock(car, false, true)]); }
    const doors = [];
    if (car.locked) { if (key) doors.push(['Unlock the car', () => this.setLock(car, true, false)]); doors.push(['Smash a window (loud)', () => this.smash(car)]); }
    else {
      if (this.drivenByOther(car)) { if (T.seats > 0) doors.push(['Get in (passenger)', () => this.enter(car, true)]); }
      else { doors.push(['Get in (driver)', () => this.enter(car)]); if (T.seats > 0 && g.mp) doors.push(['Get in (passenger)', () => this.enter(car, true)]); }
      doors.push(['Open the door: glovebox, seats', () => { g.audio.play('carDoor', car.x, car.z, 0.6); g.ui.openContainer(this.openStorage(car, 'glove', false)); }]);
      if (key) doors.push(['Lock the car', () => this.setLock(car, true, true)]);
    }
    if (rear) A.push(...boot, ...doors); else A.push(...doors, ...boot);
    if (!A.length) A.push(['Locked', () => { g.audio.play('locked', car.x, car.z); g.msg(T.open ? 'Locked.' : 'Locked. You need its key, or break a window.', 'warn'); }]);
    const can = P.inv.find((i) => i.id === 'gascan');
    if (can) {
      if (car.fuel > 0.5 && can.u < 10) A.push(['Siphon fuel into jerry can', () => P.startAction('Siphoning', 5, () => { if (g.mp) { this.op(car, 'siphon'); return; } const n = Math.min(10 - can.u, Math.floor(car.fuel)); can.u += n; car.fuel -= n; car.dirty = true; g.msg(`Siphoned ${n} L.`, 'good'); g.ui.dirty = true; }, { sound: 'drink' })]);
      if (can.u > 0 && car.fuel < T.tank - 1) A.push(['Refuel from jerry can', () => P.startAction('Refuelling', 4, () => { if (g.mp) { this.op(car, 'refuel'); return; } const n = Math.min(can.u, Math.ceil(T.tank - car.fuel)); can.u -= n; car.fuel += n; car.dirty = true; g.msg(`Added ${n} L. Tank: ${car.fuel.toFixed(0)} L.`, 'good'); g.ui.dirty = true; }, { sound: 'drink' })]);
    }
    if (car.hp < 85 && P.has('spareparts') && P.has('wrench')) A.push(['Repair engine', () => P.startAction('Repairing engine', 9 - P.lv('mechanics') * 0.5, () => { if (g.mp) { this.op(car, 'repair'); return; } P.consume('spareparts', 1); car.hp = Math.min(100, car.hp + 30 + P.lv('mechanics') * 5); car.dirty = true; P.addXp('mechanics', 40); g.msg(`Engine at ${car.hp.toFixed(0)}%.`, 'good'); }, { sound: 'hammer', loop: 0.8 })]);
    return A;
  }

  smash(car) {
    const g = this.game;
    car.locked = 0; car.glass--; car.dirty = true; this.op(car, 'smash');
    g.fx.shards(car.x, (car.y || 0) + 1.1, car.z, Math.cos(car.yaw), -Math.sin(car.yaw), 16);
    if (!g.mp) { g.audio.play('glass', car.x, car.z); g.noise(car.x, car.z, 40, 'crash'); }
    if (car.alarm) { if (!g.mp) car.alarmT = 22; g.msg('The alarm! Everything in the district heard that.', 'bad'); }
    if (!g.player.weapon && Math.random() < 0.4 && Math.random() > g.player.protection('hands', false)) { g.player.injure('cut', 'hands'); g.player.hurt(3, 'broken glass'); }
  }

  enter(car, asPassenger) {
    const g = this.game, P = g.player;
    if (P.vehicle || car.wreck) return;
    if (car.locked) { g.audio.play('locked', car.x, car.z); g.msg('Locked.', 'warn'); return; }
    const pass = !!asPassenger || this.drivenByOther(car);
    this.op(car, 'enter', { seat: pass ? 'pass' : 'driver' });      // the server answers with the seat (onSeat)
    P.vehicle = car; P.seat = pass ? 1 : 0; P.crouch = false; P.cancelAction();
    if (!pass) {
      car.vx = car.vz = 0; car.speed = 0; car.yawRate = 0; car.net = null;
      car.mesh.add(this.steerWheel); const w = car.model.wheelAt; this.steerWheel.position.set(w.x, w.y, w.z); this.steerWheel.rotation.set(0.5, 0, 0);
      this.setLod(car, 0); car.mesh.geometry = this.driveGeo(car.model);
    }
    P.yaw = car.yaw + Math.PI; P.pitch = -0.08;
    this.chase.set(car.x - Math.sin(car.yaw) * 7, (car.y || 0) + 3, car.z - Math.cos(car.yaw) * 7);
    this.head0 = { x: 0, z: 0, vx: 0, vz: 0 };
    g.audio.play('carDoor', car.x, car.z);
    if (pass) g.msg(`${car.type.n}: you sit in the passenger seat. [E] to get out.`, '');
    else g.msg(this.hasKey(car) ? `${car.type.n}. Fuel ${car.fuel.toFixed(0)} L, engine ${car.hp.toFixed(0)}%. [W] to start.` : `${car.type.n}. No key — you could try to hotwire it [W].`, '');
    car.dirty = true;
  }
  // the server's answer: the seat I got (-1: none, out again)
  onSeat(id, seat) {
    const g = this.game, P = g.player, car = P.vehicle;
    if (!car || car.id !== id) return;
    if (seat < 0) { this.exit(true, true); g.msg('You cannot get in.', 'warn'); return; }
    if (seat === P.seat) return;
    if (P.seat === 0 && seat > 0) { car.mesh.remove(this.steerWheel); car.mesh.geometry = car.model.body; g.msg('Someone is at the wheel: you sit beside them.', ''); }
    P.seat = seat;
  }

  exit(force, quiet) {
    const g = this.game, P = g.player, car = P.vehicle;
    if (!car) return;
    if (!force && Math.abs(car.vf || car.speed || 0) > 2.5) { g.msg(P.seat > 0 ? 'Not while it is moving.' : 'Stop the car first.', 'warn'); return; }
    const driver = P.seat === 0;
    const col = g.world.col, lx = Math.cos(car.yaw), lz = -Math.sin(car.yaw);
    let done = false;
    for (const side of [1, -1, 1.6, -1.6]) {
      const x = car.x + lx * (car.type.W / 2 + 0.55) * side, z = car.z + lz * (car.type.W / 2 + 0.55) * side;
      if (col.free(x, z, 0.3)) { P.pos.x = x; P.pos.z = z; done = true; break; }
    }
    if (!done) { P.pos.x = car.x - Math.sin(car.yaw) * (car.type.L / 2 + 0.6); P.pos.z = car.z - Math.cos(car.yaw) * (car.type.L / 2 + 0.6); }
    if (driver) { car.on = false; car.speed = 0; car.vx = car.vz = 0; car.yawRate = 0; car.skid = 0; car.vf = 0; car.driver = 0; }
    P.vehicle = null; P.seat = -1;
    car.mesh.remove(this.steerWheel); car.mesh.geometry = car.model.body; car.lod = 0;
    if (!quiet) this.op(car, 'exit');
    this.head.intensity = 0;
    g.audio.play('carDoor', car.x, car.z);
    if (this.hud) this.hud.style.display = 'none';
    this.save(car);
    if (g.mp) g.mp.send({ t: 'pos', x: +P.pos.x.toFixed(2), y: +(P.pos.y || 0).toFixed(2), z: +P.pos.z.toFixed(2), yaw: +P.yaw.toFixed(3), pitch: 0, cr: false, lt: '', car: false });
  }

  // keys in the driver's seat: L locks, T the boot, K the ignition key, H the horn, V the view
  inCarKeys(car) {
    const g = this.game, inp = g.input, P = g.player;
    if (inp.pressed.has('KeyV')) { this.view = this.view === 'seat' ? 'chase' : 'seat'; try { localStorage.setItem(VIEW_KEY, this.view); } catch (e) { /* ignore */ } if (this.view === 'chase') P.pitch = -0.2; else P.pitch = -0.05; }
    if (inp.pressed.has('KeyL')) this.setLock(car, true, !car.locked);
    if (P.seat > 0) return;
    if (inp.pressed.has('KeyT') && !car.type.open) this.setLock(car, false, !car.trunkLocked);
    if (inp.pressed.has('KeyK')) {
      if (car.key === 1 && !car.on) { car.key = 0; this.op(car, 'takekey'); g.audio.play('keys'); g.msg('You take the key out of the ignition.', ''); }
      else if (car.key === 1) g.msg('Switch the engine off first (stop and press K again after it stops).', 'warn');
      else if (this.myKey(car)) { car.key = 1; this.op(car, 'putkey'); g.audio.play('keys'); g.msg('Key in the ignition.', ''); const k = P.inv.find((i) => i.id === 'carkey' && i.car === car.id); if (k) P.remove(k); }
      else g.msg('No key for this car.', 'warn');
      g.ui.dirty = true;
    }
    if (inp.pressed.has('KeyH')) { if (g.mp) this.op(car, 'horn'); else { g.audio.play('horn', car.x, car.z); g.noise(car.x, car.z, 70, 'alarm'); } }
  }

  tryStart(car) {
    const g = this.game, P = g.player;
    if (car.starting || P.action) return;
    if (!this.hasKey(car)) {
      if (P.lv('mechanics') < 1 && !P.has('screwdriver')) { g.msg('No key. Hotwiring needs a screwdriver or some Mechanics skill.', 'warn'); car.starting = 1.2; return; }
      P.startAction('Hotwiring', 10 - P.lv('mechanics') * 0.7, () => {
        if (g.mp) { this.op(car, 'hotwire'); return; }                 // the server rolls it (onState 'hot:..')
        if (Math.random() < 0.35 + P.lv('mechanics') * 0.13 + (P.has('screwdriver') ? 0.15 : 0)) { car.hot = 1; car.dirty = true; g.msg('The ignition sparks. Hotwired.', 'good'); P.addXp('mechanics', 50); }
        else { g.msg('The wires will not catch. Try again.', 'warn'); P.addXp('mechanics', 12); }
      }, { sound: 'engineFail' });
      return;
    }
    if (car.fuel <= 0) { g.msg('The tank is empty.', 'warn'); g.audio.play('engineFail', car.x, car.z); car.starting = 1.2; return; }
    car.starting = 1.1;
    if (g.mp) { this.op(car, 'start'); return; }                     // the server answers (onState)
    if (car.hp <= 5 || Math.random() < clamp((45 - car.hp) / 60, 0, 0.75)) { g.audio.play('engineFail', car.x, car.z); g.noise(car.x, car.z, 22, 'engine'); g.msg(car.hp <= 5 ? 'The engine is dead. It needs parts.' : 'The engine coughs and dies.', 'warn'); return; }
    g.audio.play('engineStart', car.x, car.z); g.noise(car.x, car.z, 30, 'engine');
    car.on = true; car.rpm = 0.5; car.gear = 1;
  }

  zombieHit(car, z) {
    const g = this.game;
    car.hp = Math.max(0, car.hp - 0.8); car.dirty = true;
    g.audio.play('thump', z.x, z.z, 0.7);
    if (car.glass > 0 && Math.random() < 0.3) { car.glass--; g.audio.play('glass', car.x, car.z, 0.7); }
    if (car.glass <= 0 && Math.random() < 0.45) g.player.zombieHit(z, false);
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game, P = g.player, car = P.vehicle;
    if (!this.occ && g.world.mats && g.world.mats.occ) {     // once: cars, wheels, bodies and planks get darker under roofs like the world
      const M = g.world.mats, B = g.zombies && g.zombies.bodies;
      for (const m of [this.mat, this.wheelMat, ...(B && B.materials ? B.materials : []), g.world.planks && g.world.planks.material].filter(Boolean)) { M.occ(m); m.needsUpdate = true; }
      this.occ = true;
    }
    for (const c of this.list) {
      const d = Math.abs(c.x - P.pos.x) + Math.abs(c.z - P.pos.z);
      c.root.visible = d < 260;                                                       // parked cars far away are not drawn
      if (c !== car) this.setLod(c, d > NEAR_D * 1.3 ? 1 : 0);                         // (Manhattan distance: 1.3 ~ NEAR_D in a straight line)
      if (c.glowMesh) c.glowMesh.visible = !c.lod && (c === car ? this.lights && P.seat === 0 && (c.on || c.hp > 0) : !!c.lit);
    }
    for (const c of this.list) if (c.alarmT > 0) { c.alarmT -= dt; c.alarmB = (c.alarmB || 0) - dt; if (c.alarmB <= 0) { c.alarmB = 0.5; g.audio.play('locked', c.x, c.z, 3); g.noise(c.x, c.z, 130, 'alarm'); } }
    const driving = car && (!g.mp || P.seat === 0);
    // cars others drive (and the one I ride in): played back from the driver's stream
    this.near = null; let nd = 45;
    for (const c of this.list) {
      if (c.net && c !== (driving ? car : null)) this.playback(c, dt);
      if (c !== car && c.on && c.root.visible) { const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (d < nd) { nd = d; this.near = { rpm: c.rpm || 0.2, vol: 1 - d / 45 }; } }
    }
    if (driving) { this.drive(car, dt); this.suspension(car, dt); this.sendDrive(car, dt); }
    else if (car && g.ui.locked()) this.inCarKeys(car);
    if (car) { P.pos.x = car.x; P.pos.z = car.z; P.pos.y = car.y || 0; P.vy = 0; }   // the world streams in around the car
    this.wheels();
    if (car) this.cameraFor(car, dt);
    this.updateHud(car);
  }

  // ------------------------------------------------------------------ multiplayer driving
  // the driver: my car to the server, 20 times a second, stamped with my game clock (the time the physics really ran: a long
  // frame is cut to 50 ms, so wall time would not match the positions)
  sendDrive(car, dt) {
    const mp = this.game.mp; if (!mp) return;
    this.sendT = (this.sendT || 0) + dt;
    if (this.sendT < 0.05) return;
    this.sendT = 0;
    mp.send({ t: 'drive', id: car.id, x: +car.x.toFixed(3), y: +(car.y || 0).toFixed(3), z: +car.z.toFixed(3), yaw: +car.yaw.toFixed(4), vf: +(car.vf || 0).toFixed(3), st: +(car.steer || 0).toFixed(3), rpm: +(car.rpm || 0).toFixed(3), lt: this.lights, ts: Math.round(this.game.clock * 1000) });
  }
  // a move of a car someone else drives: [id, x, y, z, yaw, vf, steer, rpm, flags, ts, driver]
  netMove(r) {
    const g = this.game, P = g.player, [id, x, y, z, yaw, vf, st, rpm, fl, ts, drv] = r;
    let car = this.list.find((c) => c.id === id);
    if (car && car === P.vehicle && P.seat === 0) return;          // I drive it (a late echo)
    if (!car) {
      if (!g.world.gtiles || !g.world.gtiles.has(Math.floor(x / TILE) + '_' + Math.floor(z / TILE))) return;   // not near me
      car = this.makeCar(id, x, z, yaw, g.mp && g.mp.cars[id]);
    }
    car.driver = drv;
    const now = performance.now(), nb = car.net || (car.net = { buf: [], off: Infinity, drv });
    if (nb.drv !== drv) { nb.buf.length = 0; nb.off = Infinity; nb.drv = drv; }
    if (nb.at) { const gap = now - nb.at; (nb.gaps || (nb.gaps = [])).push(gap); if (nb.gaps.length > 60) nb.gaps.shift(); } nb.at = now;
    // clock offset: the fastest packet of the last two seconds (follows a driver whose game clock runs slow on long frames)
    const o = now - ts; (nb.os || (nb.os = [])).push(o); if (nb.os.length > 40) nb.os.shift(); nb.offRaw = Math.min(...nb.os);
    if (nb.off === Infinity) nb.off = nb.offRaw;
    const b = nb.buf; if (b.length && ts <= b[b.length - 1].t) return;   // out of order
    b.push({ t: ts, x, y, z, yaw, vf, st, rpm, on: !!(fl & 1), lt: !!(fl & 2) });
    while (b.length > 40) b.shift();
    nb.changed = true;
    nb.idle = 0;
  }
  // where the car was a moment ago on the driver's clock: a smooth curve through the samples around then, or a short guess
  // forward when the stream lags. The delay follows how unevenly the moves arrive (90 - 220 ms); the clock offset and the delay
  // slide, never jump. When a late packet changes the curve under the car (after a stall), the jump is measured at the last
  // frame's time and faded out over a fraction of a second, so the car bends back instead of snapping.
  curveAt(b, t) {
    let i = b.length - 1; while (i > 0 && b[i - 1].t > t) i--;
    const B = b[i], A = i > 0 ? b[i - 1] : null;
    if (A && t <= B.t && t >= A.t) {
      const T = (B.t - A.t) / 1000, u = (t - A.t) / (B.t - A.t), u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      // tangents from the neighbouring samples (they follow slides and drifts, which the speed along the nose does not)
      const P0 = i > 1 ? b[i - 2] : null, P3 = i + 1 < b.length ? b[i + 1] : null;
      const tan = (p, q, s) => (p && q && q.t > p.t ? [(q.x - p.x) / (q.t - p.t) * 1000 * T, (q.z - p.z) / (q.t - p.t) * 1000 * T] : [Math.sin(s.yaw) * s.vf * T, Math.cos(s.yaw) * s.vf * T]);
      const [avx, avz] = tan(P0, B, A), [bvx, bvz] = tan(A, P3, B);
      let dy = B.yaw - A.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      return { x: h00 * A.x + h10 * avx + h01 * B.x + h11 * bvx, z: h00 * A.z + h10 * avz + h01 * B.z + h11 * bvz, yaw: A.yaw + dy * u, vf: lerp(A.vf, B.vf, u), st: lerp(A.st, B.st, u), y: lerp(A.y, B.y, u), ex: false };
    }
    const L = t > B.t ? b[b.length - 1] : b[0], ahead = clamp((t - L.t) / 1000, 0, 0.25);
    return { x: L.x + Math.sin(L.yaw) * L.vf * ahead, z: L.z + Math.cos(L.yaw) * L.vf * ahead, yaw: L.yaw, vf: t - L.t > 400 ? 0 : L.vf, st: L.st, y: L.y, ex: true };
  }
  playback(car, dt) {
    const nb = car.net, b = nb.buf; if (!b.length) return;
    if (nb.gaps && nb.gaps.length > 8 && (nb.delayT = (nb.delayT || 0) - dt) <= 0) {
      nb.delayT = 0.5; const g = [...nb.gaps].sort((p, q) => p - q); nb.want = clamp(g[Math.floor(g.length * 0.95)] + 45, 90, 220);
    }
    if (nb.delay === undefined) nb.delay = 120;
    if (nb.want !== undefined) nb.delay += clamp(nb.want - nb.delay, -dt * 25, dt * 60);
    nb.off += clamp(nb.offRaw - nb.off, -dt * 60, dt * 60);
    const rt = performance.now() - nb.off - nb.delay;
    car.netT = rt;                                                    // (tools/carmp.mjs measures smoothness on this clock)
    const E = nb.err || (nb.err = { x: 0, z: 0, yaw: 0 });
    if (nb.changed && nb.prev) {                                      // new samples since the last frame: did the curve move under the car?
      const q = this.curveAt(b, nb.prev.t);
      E.x += nb.prev.x - q.x; E.z += nb.prev.z - q.z; let d = nb.prev.yaw - q.yaw; E.yaw += Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.hypot(E.x, E.z) > 6) E.x = E.z = E.yaw = 0;           // far off (a correction, a teleport): just go there
    }
    nb.changed = false;
    const c = this.curveAt(b, rt);
    if (c.ex) nb.ex = (nb.ex || 0) + 1;
    nb.prev = { t: rt, x: c.x, z: c.z, yaw: c.yaw };
    const fade = Math.exp(-dt * 7); E.x *= fade; E.z *= fade; E.yaw *= fade;
    const x = c.x + E.x, z = c.z + E.z, yaw = c.yaw + E.yaw, vf = c.vf;
    const ox = car.x, oz = car.z, ovf = car.vf || 0, oyaw = car.yaw;
    const last = b[b.length - 1];
    car.x = x; car.z = z; car.yaw = yaw; car.vf = vf; car.speed = vf; car.steer = c.st; car.rpm = last.rpm; car.on = last.on; car.lit = last.lt;
    car.accel = (vf - ovf) / Math.max(dt, 1e-3); let dyaw = yaw - oyaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw)); car.yawRate = -dyaw / Math.max(dt, 1e-3); car.lat = vf * car.yawRate;
    car.wroll += vf * dt / (car.model.S.wr || 0.3);
    car.y = c.y; this.place(car); this.suspension(car, dt);
    if (Math.hypot(x - ox, z - oz) > 0.01) car.root.visible = true;
    // the driver parked or left: drop the stream once it has played out
    if (!car.driver && rt > last.t + 300) { car.net = null; car.lit = false; }
  }
  // the server would not take my move: back to where it has the car
  onFix(m) {
    const car = this.game.player.vehicle; if (!car || car.id !== m.id) return;
    car.x = m.x; car.z = m.z; car.yaw = m.yaw; car.vx = car.vz = 0; car.vf = car.speed = 0; car.yawRate = 0; car.y = m.y; this.place(car);
    this.fixes = (this.fixes || 0) + 1; this.lastFix = m.why;
  }
  // a car parked (or changed) somewhere: [fuel, hp, driver, glass]
  onPark(e) {
    const g = this.game, P = g.player, car = this.list.find((c) => c.id === e.s);
    if (g.mp) g.mp.cars[e.s] = { ...(g.mp.cars[e.s] || {}), x: e.x, y: e.y, z: e.z, yaw: e.v || 0, fuel: e.d[0], hp: e.d[1], driver: e.d[2], glass: e.d[3] };
    if (!car) { if (g.world.gtiles && g.world.gtiles.has(Math.floor(e.x / TILE) + '_' + Math.floor(e.z / TILE))) this.makeCar(e.s, e.x, e.z, e.v || 0, g.mp && g.mp.cars[e.s]); return; }
    const mine = P.vehicle === car && P.seat === 0;
    car.driver = e.d[2] || 0; car.glass = e.d[3];
    if (!mine) { car.fuel = e.d[0]; car.hp = e.d[1]; }
    if (!mine && !car.driver) {
      if (car.net && car.net.buf.length) { car.net.buf.push({ ...car.net.buf[car.net.buf.length - 1], t: car.net.buf[car.net.buf.length - 1].t + 100, x: e.x, z: e.z, y: e.y, yaw: e.v || 0, vf: 0, on: false }); car.net.changed = true; }
      else { car.x = e.x; car.z = e.z; car.yaw = e.v || 0; car.on = false; car.vf = 0; this.place(car); }
    }
  }
  // my car as the server has it (after starting, hotwiring, fuel, a crash ...)
  onState(m) {
    const g = this.game, P = g.player, car = this.list.find((c) => c.id === m.id); if (!car) return;
    car.fuel = m.fuel; car.hp = m.hp; car.hot = m.hot ? 1 : 0; car.glass = m.glass; g.ui.dirty = true;
    const res = m.res || '';
    if (res) this.lastRes = res;
    if (res === 'ok') { g.audio.play('engineStart', car.x, car.z); car.on = true; car.rpm = 0.5; car.gear = 1; }
    else if (res === 'fail' || res === 'dead') { g.audio.play('engineFail', car.x, car.z); g.msg(res === 'dead' ? 'The engine is dead. It needs parts.' : 'The engine coughs and dies.', 'warn'); car.on = false; }
    else if (res === 'empty') { if (car.on) g.msg('Out of fuel.', 'bad'); else { g.msg('The tank is empty.', 'warn'); g.audio.play('engineFail', car.x, car.z); } car.on = false; }
    else if (res === 'nokey') { g.msg('No key. Hotwire it (a screwdriver or some Mechanics skill).', 'warn'); car.on = false; }
    else if (res === 'hot:ok') { g.msg('The ignition sparks. Hotwired.', 'good'); }
    else if (res === 'hot:fail') g.msg('The wires will not catch. Try again.', 'warn');
    else if (res === 'hot:tools') g.msg('No key. Hotwiring needs a screwdriver or some Mechanics skill.', 'warn');
    else if (!m.on && car.on && P.vehicle === car && P.seat === 0 && res !== 'crash') car.on = false;
    if (res === 'crash' && car.hp <= 0) { car.on = false; g.msg('The engine is wrecked.', 'bad'); }
  }

  drive(car, dt) {
    const g = this.game, P = g.player, inp = g.input, locked = g.ui.locked(), T = car.type;
    car.starting = Math.max(0, (car.starting || 0) - dt);
    if (locked) this.inCarKeys(car);
    if (g.mp && (car.starting || 0) > 0 && !car.on && !P.action) car.starting = Math.max(car.starting, 0.3);   // waiting for the server
    const thr = locked && inp.keys.KeyW ? 1 : 0, brk = locked && inp.keys.KeyS ? 1 : 0, hb = locked && inp.keys.Space ? 1 : 0;
    const st = locked ? (inp.keys.KeyD ? 1 : 0) - (inp.keys.KeyA ? 1 : 0) : 0;
    if (locked && inp.pressed.has('KeyF')) { this.lights = !this.lights; g.audio.play('ui'); }
    if (!car.on && thr && !car.starting) this.tryStart(car);
    const power = car.on ? clamp(car.hp / 55, 0.35, 1) : 0, vmax = T.vmax * power;
    let fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
    let vf = car.vx * fx + car.vz * fz, vl = car.vx * rx + car.vz * rz;
    // along the car: engine, brakes, rolling resistance, air
    let a = 0; car.load = 0;
    car.shiftT = Math.max(0, (car.shiftT || 0) - dt);
    if (car.on && thr) {
      if (vf < -0.4) a += 11;                                            // braking out of reverse
      else { const k = clamp(vf / Math.max(vmax, 1), 0, 1); a += T.acc * power * (1.15 - k * k) * (car.shiftT > 0 ? 0.3 : 1); car.load = 1; }
    }
    if (brk) { if (vf > 0.6) a -= 12.5; else if (car.on && vf > -7 * power) { a -= T.acc * 0.65 * power; car.load = 0.6; } }
    if (hb) a -= Math.sign(vf) * 6.5;
    if (g.mp && g.mp.lost && Math.abs(vf) > 0.1) a -= Math.sign(vf) * 7;        // connection lost: the car brakes to a stop
    a -= Math.sign(vf) * (0.3 + 0.0018 * vf * vf + (thr || brk ? 0 : 1.0));     // coasting: engine braking
    const vf0 = vf; vf += a * dt;
    if (vf0 !== 0 && Math.sign(vf) !== Math.sign(vf0) && !(brk && car.on && vf0 <= 0.6) && !(thr && car.on && vf0 < 0)) vf = 0;   // brakes stop, they do not reverse
    if (Math.abs(vf) < 0.05 && !thr && !brk) vf = 0;
    // steering: a bicycle model limited by grip; the handbrake lets the rear slide out
    car.steer = lerp(car.steer, st, clamp(dt * (st === 0 ? 7 : 3.8), 0, 1));
    const maxSteer = lerp(0.62, 0.11, clamp(Math.abs(vf) / 28, 0, 1));
    const wet = g.world.inWater(car.x, car.z) ? 0.35 : g.sky.rain > 0.4 ? 0.8 : 1;
    let yr = vf / (T.L * 0.62) * Math.tan(car.steer * maxSteer);
    const latMax = 8.8 * wet * (hb ? 0.5 : 1);
    if (Math.abs(yr * vf) > latMax) yr = Math.sign(yr) * latMax / Math.max(Math.abs(vf), 0.1);
    if (hb && Math.abs(vf) > 4) yr *= 1.6;
    car.yawRate = lerp(car.yawRate, yr, clamp(dt * (hb ? 3.2 : 9), 0, 1));
    const wx = fx * vf + rx * vl, wz = fz * vf + rz * vl;               // velocity in the world, then the car turns under it
    const dyaw = -car.yawRate * dt; car.yaw += dyaw; P.yaw += dyaw;
    fx = Math.sin(car.yaw); fz = Math.cos(car.yaw); rx = Math.cos(car.yaw); rz = -Math.sin(car.yaw);
    vf = wx * fx + wz * fz; vl = wx * rx + wz * rz;
    vl *= Math.exp(-(hb ? 1.3 : 9) * wet * dt);
    if (g.world.inWater(car.x, car.z)) vf *= 1 - clamp(dt * 2.5, 0, 1);
    car.vx = fx * vf + rx * vl; car.vz = fz * vf + rz * vl;
    car.accel = (vf - (car.vf || 0)) / Math.max(dt, 1e-3); car.lat = vf * car.yawRate; car.vf = vf; car.speed = vf;
    car.skid = clamp((Math.abs(vl) - 1.4) / 4.5, 0, 1) + (brk && vf > 7 ? 0.35 : 0) + (hb && Math.abs(vf) > 3 ? 0.5 : 0);
    car.skid = clamp(car.skid, 0, 1);
    if (car.skid > 0.55 && Math.random() < dt * 14) { const k = -T.L * 0.32; g.fx.puff(car.x + fx * k + rx * (Math.random() - 0.5) * T.W, (car.y || 0) + 0.15, car.z + fz * k + rz * (Math.random() - 0.5) * T.W, 0xc8c4bc, 2); }
    // move, then push out of walls; a hit bounces and costs the engine
    const ox = car.x, oz = car.z;
    car.x += car.vx * dt; car.z += car.vz * dt;
    const col = g.world.col, h = T.L / 2 - T.W / 2, r = T.W / 2;
    let cxs = 0, czs = 0;
    for (const k of [1, 0, -1]) {
      const p = { x: car.x + fx * h * k, z: car.z + fz * h * k }, bx = p.x, bz = p.z;
      col.move(p, r, 0, 0, car);
      cxs += p.x - bx; czs += p.z - bz;
    }
    const corr = Math.hypot(cxs, czs);
    if (corr > 0.002) {
      car.x += cxs / 1.5; car.z += czs / 1.5;
      const nx = cxs / corr, nz = czs / corr, vn = car.vx * nx + car.vz * nz;
      if (vn < 0) {
        const imp = -vn;
        car.vx -= 1.3 * vn * nx; car.vz -= 1.3 * vn * nz;              // bounce off, keep sliding along
        car.vx *= 0.85; car.vz *= 0.85;
        car.yawRate += (Math.random() - 0.5) * imp * 0.08;
        car.susp.rv += (Math.random() - 0.5) * imp * 0.05; car.susp.pv += imp * 0.03 * Math.sign(vf || 1);
        if (imp > 4) {
          g.audio.play('crash', car.x, car.z, clamp(imp / 18, 0.3, 1)); g.noise(car.x, car.z, 30 + imp * 3, 'crash');
          g.fx.puff(car.x + fx * T.L * 0.5 * Math.sign(vf || 1), (car.y || 0) + 0.6, car.z + fz * T.L * 0.5 * Math.sign(vf || 1), 0xb8b0a0, 6);
          car.hp = Math.max(0, car.hp - imp * 0.9); P.shakeAmt = Math.min(1, 0.3 + imp / 15);
          if (imp > 13 && !g.mp) { P.hurt((imp - 11) * 2.2, 'a car crash'); if (Math.random() < 0.5) P.injure(imp > 20 ? 'deep' : 'laceration', Math.random() < 0.5 ? 'head' : 'torso'); }
          if (car.hp <= 0) { car.on = false; g.msg('The engine is wrecked.', 'bad'); }
        } else if (imp > 1.2) { car.scrapeT = (car.scrapeT || 0) - dt; if (car.scrapeT <= 0) { car.scrapeT = 0.3; g.audio.play('scrape', car.x, car.z, 0.6); } P.shakeAmt = Math.min(1, P.shakeAmt + 0.08); }
      }
    }
    // run over the infected
    const v = Math.abs(vf);
    if (v > 1.5) {
      const sgn = Math.sign(vf), hx = car.x + fx * (T.L / 2) * sgn, hz = car.z + fz * (T.L / 2) * sgn;
      for (const z of g.zombies.near(hx, hz, 2)) {
        if (z.dead || z.state === 'down') continue;
        const d = Math.hypot(z.x - hx, z.z - hz);
        if (d > r + 0.45) continue;
        const dead = g.zombies.damage(z, v * v * 0.55 + 10, { dirX: fx * sgn, dirZ: fz * sgn, knock: 1, push: v * 0.25, crit: v > 12 });
        g.audio.play('hit', z.x, z.z, 1, 0.7); P.shakeAmt = Math.min(1, P.shakeAmt + 0.35);
        car.vx *= 0.9; car.vz *= 0.9; car.hp = Math.max(0, car.hp - 0.6 - v * 0.04); car.susp.hv += 0.25; car.susp.pv -= 0.4 * sgn;
        if (dead) P.addXp('mechanics', 0.5);
      }
    }
    // gears and revs (for the sound): five gears forward
    if (car.on) {
      const band = T.vmax / 4.6, gear = vf < -0.3 ? -1 : clamp(Math.floor(Math.max(0, vf) / band) + 1, 1, 5);
      if (gear !== car.gear) { if (gear > car.gear && car.gear > 0) { car.shiftT = 0.16; g.audio.play('gear'); } car.gear = gear; }
      const inGear = gear < 0 ? Math.abs(vf) / 7 : (Math.max(0, vf) - (gear - 1) * band) / band;
      const target = Math.abs(vf) < 0.5 ? 0.12 + thr * 0.45 : 0.18 + clamp(inGear, 0, 1.1) * 0.78 - (car.shiftT > 0 ? 0.25 : 0);
      car.rpm = lerp(car.rpm, target, clamp(dt * 9, 0, 1));
      const dist = Math.hypot(car.x - ox, car.z - oz);
      car.fuel = Math.max(0, car.fuel - dist * 0.00028 * (T.tank / 45) * (0.7 + car.load * 0.5) - dt * 0.0006);
      if (car.fuel <= 0) { car.on = false; g.msg('Out of fuel.', 'bad'); }
      this.noiseT -= dt;
      if (this.noiseT <= 0) { this.noiseT = 0.45; g.noise(car.x, car.z, 26 + v * 2.4, 'engine'); }
      if (v > 10) P.addXp('mechanics', dt * 0.05);
    } else { car.rpm = 0; car.load = 0; }
    car.wroll += vf * dt / (car.model.S.wr || 0.3);
    const y0 = car.y || 0;
    this.place(car);
    if (car.y !== undefined) { const dy = car.y - y0; if (Math.abs(dy) > 0.02 && Math.abs(dy) < 0.6) { car.susp.hv -= dy * 6; } }
    if (v > 3 && Math.random() < dt * v * 0.12) car.susp.hv += (Math.random() - 0.5) * 0.06 * Math.min(1, v / 15);     // road surface
    // headlights
    this.head.intensity = this.lights && (car.on || car.hp > 0) ? 260 : 0;
    if (this.head.intensity) { this.head.position.set(car.x + fx * T.L * 0.5, (car.y || 0) + (car.model.lampY || 0.8), car.z + fz * T.L * 0.5); this.head.target.position.set(car.x + fx * 30, car.y || 0, car.z + fz * 30); this.head.target.updateMatrixWorld(); }
    this.steerWheel.rotation.set(0.5, 0, car.steer * 2.2, 'XYZ');
  }

  // the body leans on its springs: nose up when accelerating, down when braking, out of a turn, and bounces on bumps
  suspension(car, dt) {
    const s = car.susp, K = 70, C = 9, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    const tp = clamp(-(car.accel || 0) * 0.0065, -0.065, 0.065), tr = clamp(-(car.lat || 0) * 0.011, -0.085, 0.085);
    for (let i = 0; i < n; i++) {
      s.pv += ((tp - s.px) * K - s.pv * C) * h; s.px += s.pv * h;
      s.rv += ((tr - s.rx) * K - s.rv * C) * h; s.rx += s.rv * h;
      s.hv += ((0 - s.hy) * 110 - s.hv * 11) * h; s.hy += s.hv * h;
    }
    car.bodyG.rotation.set(s.px, 0, s.rx); car.bodyG.position.y = s.hy;
  }

  // the car's body: near (glass, interior) or far (one opaque mesh)
  setLod(c, lod) {
    if (c.lod === lod) return;
    c.lod = lod; c.mesh.geometry = lod ? c.model.far : c.model.body;
    if (c.glassMesh) c.glassMesh.visible = !lod;
  }
  // the body without its steering wheel (shares the buffers)
  driveGeo(M) {
    if (!M.drive) { const g = new THREE.BufferGeometry(); for (const k in M.body.attributes) g.setAttribute(k, M.body.attributes[k]); g.setDrawRange(0, M.nBody); g.boundingSphere = M.body.boundingSphere; M.drive = g; }
    return M.drive;
  }

  wheels() {
    const P = this.game.player, T = this.tyres, Rm = this.rims, TF = this.tyresFar, RF = this.rimsFar;
    let n = 0, nf = 0;
    const max = T.instanceMatrix.count;
    for (const c of this.list) {
      if (!c.root.visible) continue;
      const d = Math.abs(c.x - P.pos.x) + Math.abs(c.z - P.pos.z); if (d > 140) continue;
      const S = c.model.S, ty = c.type, far = c.lod === 1, spots = wheelSpots(ty, S);
      if ((far ? nf : n) + spots.length > max) continue;
      const wr = S.wr, cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), sink = S.sink || 0;
      for (const [lx, lz, front] of spots) {
        const steer = front ? (c.steer || 0) * -0.5 : 0, right = lx < 0;
        // the rim faces out on both sides: wheels on the right are turned round (and roll the other way)
        this.e.set(right ? -(c.wroll || 0) : (c.wroll || 0), c.yaw + steer + (right ? Math.PI : 0), 0, 'YXZ'); this.q.setFromEuler(this.e);
        this.v3.set(c.x + lx * cy + lz * sy, (c.y || 0) + wr - sink, c.z - lx * sy + lz * cy);
        this.s3.set(S.tw, wr, wr); this.m4.compose(this.v3, this.q, this.s3);
        if (far) { if (!c.wreck) TF.setMatrixAt(nf, this.m4); else { this.s3.set(0, 0, 0); this.m4.compose(this.v3, this.q, this.s3); TF.setMatrixAt(nf, this.m4); this.s3.set(S.tw, wr, wr); this.m4.compose(this.v3, this.q, this.s3); } RF.setMatrixAt(nf, this.m4); nf++; }
        else { if (!c.wreck) T.setMatrixAt(n, this.m4); else { this.s3.set(0, 0, 0); this.m4.compose(this.v3, this.q, this.s3); T.setMatrixAt(n, this.m4); this.s3.set(S.tw, wr, wr); this.m4.compose(this.v3, this.q, this.s3); } Rm.setMatrixAt(n, this.m4); n++; }
      }
    }
    T.count = Rm.count = n; TF.count = RF.count = nf;
    for (const m of [T, Rm, TF, RF]) m.instanceMatrix.needsUpdate = true;
  }

  // the driver's eye: the seat, with the head pushed by the car's motion; or the chase camera behind
  cameraFor(car, dt) {
    const g = this.game, P = g.player, T = car.type, cam = g.camera, inp = g.input;
    car.root.updateMatrixWorld(true);
    if (this.view === 'chase') {
      const dx = -Math.sin(P.yaw), dz = -Math.cos(P.yaw);
      if (inp.mdx || inp.mdy) this.idleLook = 0; else this.idleLook += dt;
      if (this.idleLook > 1.2 && Math.abs(car.vf || 0) > 3) { let d = car.yaw + Math.PI - P.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); P.yaw += d * clamp(dt * 2.2, 0, 1); P.pitch = lerp(P.pitch, -0.2, clamp(dt * 1.5, 0, 1)); }
      const dist = T.L * 0.5 + 3.3 + Math.abs(car.vf || 0) * 0.05, up = T.H * 0.55 + 0.85 - P.pitch * 3;
      let tx = car.x - dx * dist, tz = car.z - dz * dist;
      const hit = g.world.col.ray(car.x, car.z, tx, tz, 1, car.seg, (car.y || 0) + 1.2);
      if (hit && hit.t < 1) { tx = car.x + (tx - car.x) * hit.t * 0.92; tz = car.z + (tz - car.z) * hit.t * 0.92; }
      const k = 1 - Math.exp(-dt * 9);
      this.chase.x += (tx - this.chase.x) * k; this.chase.z += (tz - this.chase.z) * k; this.chase.y += ((car.y || 0) + up - this.chase.y) * k;
      cam.position.copy(this.chase);
      return;
    }
    // head: a spring pushed back on acceleration, forward on braking, sideways in turns
    const hd = this.head0 || (this.head0 = { x: 0, z: 0, vx: 0, vz: 0 }), K = 60, C = 10;
    const tz = clamp(-(car.accel || 0) * 0.011, -0.09, 0.09), tx = clamp((car.lat || 0) * 0.008, -0.07, 0.07);
    hd.vz += ((tz - hd.z) * K - hd.vz * C) * dt; hd.z += hd.vz * dt; hd.vx += ((tx - hd.x) * K - hd.vx * C) * dt; hd.x += hd.vx * dt;
    const s = this.seatAt(car, P.seat > 0 ? P.seat : 0), v = this.v3.set(s.x + hd.x, s.y + (T.id === 'lorry' ? 0.25 : 0) + Math.sin(g.clock * 31) * 0.0025 * Math.min(1, Math.abs(car.vf || 0) / 8), s.z + hd.z);
    car.mesh.localToWorld(v);
    cam.position.copy(v);
  }

  // eye point of a seat in car space: 0 the driver, 1 beside them, then the rows behind (left, right)
  seatAt(car, k) {
    const s = car.model.seat; if (!k) return s;
    if (k === 1) return { x: -s.x, y: s.y, z: s.z };
    const row = Math.floor((k - 2) / 2) + 1, side = (k % 2 === 0) ? 1 : -1;
    return { x: side * s.x, y: s.y - 0.02, z: Math.max(s.z - 0.85 * row, -car.type.L / 2 + 0.6) };
  }

  updateHud(car) {
    if (!car) return;
    if (!this.hud) {
      const el = document.createElement('div'); el.id = 'carx';
      el.style.cssText = 'position:fixed;right:20px;bottom:118px;font:600 12px system-ui;color:#e9dfcb;text-align:right;text-shadow:0 1px 2px #000;pointer-events:none;line-height:1.5';
      document.body.appendChild(el); this.hud = el;
    }
    this.hud.style.display = this.game.ui.locked() ? '' : 'none';
    if (this.game.player.seat > 0) { this.hud.innerHTML = `<span style="font-size:15px">Passenger</span><br>${this.drivenByOther(car) ? 'someone is driving' : 'nobody at the wheel'} · ${this.view === 'chase' ? 'chase view' : 'seat view'}<br><span style="opacity:.75">E get out · V view · L lock · Tab storage</span>`; return; }
    const gear = !car.on ? '–' : car.gear < 0 ? 'R' : Math.abs(car.vf || 0) < 0.5 && !car.load ? 'N' : String(car.gear);
    const tags = [car.locked ? '🔒 locked' : '🔓 open', car.key === 1 ? '🔑 in ignition' : this.myKey(car) ? '🔑 in pocket' : car.hot ? '⚡ hotwired' : 'no key', this.view === 'chase' ? 'chase view' : 'seat view'];
    this.hud.innerHTML = `<span style="font-size:22px">${gear}</span> &nbsp;rpm <b>${Math.round((car.rpm || 0) * 6500)}</b><br>${tags.join(' · ')}<br><span style="opacity:.75">L lock · T boot · K key · H horn · V view · Space handbrake · Tab storage</span>`;
  }
}

void rand;
