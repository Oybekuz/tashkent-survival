// Toshkent: So'nggi Kunlar — game bootstrap and main loop.
import * as THREE from 'three';
// Multiplayer only: the Go server (server/) owns the world and the character; this client moves its own player, predicts its
// actions and draws what the server sends (public/src/mp.js).
import { clamp, lerp } from './util.js';
import { GameWorld, EnvSky } from './gworld.js';
import { Power } from './w/power.js';
import { Chat } from './chat.js';
import { startMulti } from './mp.js';
import { AudioSys } from './audio.js';
import { Player } from './player.js';
import { Zombies } from './zombies.js';
import { Vehicles } from './vehicles.js';
import { FX } from './fx.js';
import { ViewModel } from './viewmodel.js';
import { UI, putInto, dateStr } from './ui.js';
import { Landmarks } from './landmarks.js';
import { Build } from './build.js';
import { debugInfo, copyText } from './debuginfo.js';
import { Links } from './links.js';
import { ITEMS, makeItem } from './items.js';
import { RNG } from './kit/geo.js';
import { GATE_KIND0, wicketFree } from './gamedata.js';
import { loadOpts, saveOpts, usePreset, gfxFrom, applySettings, PRESETS } from './settings.js';

const FURN_NAMES = {
  fridge: 'Fridge', counter: 'Kitchen cupboard', stove: 'Stove', sink: 'Sink', wardrobe: 'Wardrobe', bed: 'Bed', hbed: 'Hospital bed', bookshelf: 'Bookshelf', dresser: 'Dresser',
  chest: 'Sandiq chest', sofa: 'Sofa', medcab: 'Medicine cabinet', shelf_food: 'Food shelves', shelf_drink: 'Drinks shelves', shelf_med: 'Pharmacy shelves', shelf_tools: 'Hardware shelves',
  shelf_clothes: 'Clothes rack', shelf_misc: 'Shelves', freezer: 'Freezer', register: 'Counter', crate: 'Crate', metalshelf: 'Storage rack', toolcab: 'Tool cabinet', locker: 'Lockers',
  gunlocker: 'Gun locker', desk: 'Desk', filing: 'Filing cabinet', vending: 'Vending machine', tandoor: 'Tandoor oven', kazan: 'Kazan', dumpster: 'Dumpster',
  fireboard: 'Fire board', camp_crate: 'Supply crate', camp_bag: 'Backpack', corpse_survivor: 'Dead survivor',
};
const BROADCAST = [
  "O'zbekiston 24: Citizens must stay indoors. The ring road is closed in both directions. Do not approach the checkpoints.",
  'Emergency frequency: hospitals in Chilonzor and Yunusobod are no longer accepting patients. Do not go there.',
  'Emergency frequency: power stations are running on skeleton crews. Expect cuts. Fill every container with water now.',
  'Emergency frequency: the infected are drawn to noise. Engines, glass, gunfire. Stay quiet. Stay dark.',
  'Emergency frequency: a helicopter will survey the city for survivors. Do NOT signal it from the street.',
  '...this is an automated message. The Toshkent emergency commission has relocated. There will be no further broadcasts...',
];

class Input {
  constructor(game) {
    this.keys = {}; this.pressed = new Set(); this.mb = [false, false, false]; this.mpressed = new Set(); this.mdx = 0; this.mdy = 0; this.wheel = 0;
    addEventListener('keydown', (e) => {
      if (e.repeat) { if (e.code === 'Tab') e.preventDefault(); return; }
      game.audio.init();
      if (game.chat && game.chat.onKey(e)) return;              // Enter / T: say something (public/src/chat.js)
      if (e.code === 'F8' && game.running) { e.preventDefault(); game.copyDebug(); return; }   // copy debug info without pausing
      if (game.sleeping && !game.ui.menu) { game.wake('You force yourself awake.'); return; }
      if (game.build && game.build.onKey(e)) return;          // build mode: N menu, R rotate, Esc cancel (public/src/build.js)
      if (game.ui.onKey(e)) return;
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      this.keys[e.code] = true; this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; this.mb = [false, false, false]; });
    addEventListener('mousemove', (e) => { if (document.pointerLockElement) { this.mdx += e.movementX; this.mdy += e.movementY; } });
    addEventListener('mousedown', (e) => { game.audio.init(); if (document.pointerLockElement) { this.mb[e.button] = true; this.mpressed.add(e.button); } });
    addEventListener('mouseup', (e) => { this.mb[e.button] = false; });
    addEventListener('wheel', (e) => { if (document.pointerLockElement) this.wheel = Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  end() { this.pressed.clear(); this.mpressed.clear(); this.mdx = 0; this.mdy = 0; this.wheel = 0; }
}

class Game {
  constructor() {
    const q = new URLSearchParams(location.search);
    this.q = q;
    this.opts = loadOpts();                                             // the player's settings (public/src/settings.js)
    this.opts.auto = q.has('auto');
    // tools: ?gfx=<preset> (its graphics switches, the view distance stays), ?rings=1..5 or the older ?rb= (rings + 3)
    this.optsFromQuery = PRESETS[q.get('gfx')] || q.has('rb') || q.has('rings');
    if (PRESETS[q.get('gfx')]) { const rings = this.opts.rings; usePreset(this.opts, q.get('gfx')); this.opts.rings = rings; }
    if (q.has('rb')) this.opts.rings = Math.max(1, Math.min(5, Number(q.get('rb')) - 3));
    if (q.has('rings')) this.opts.rings = Math.max(1, Math.min(5, Number(q.get('rings'))));
    const canvas = document.getElementById('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: this.opts.auto });
    this.renderer.setPixelRatio(1);   // (the world is drawn into a 4x MSAA target in w/post.js; antialias above covers the hands and weapon drawn on top)
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.toneMapping = THREE.NoToneMapping;                 // the post stack grades the image
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.gfx = gfxFrom(this.opts); this.renderer.gfxName = this.opts.preset;   // graphics switches (src/settings.js), read by Env, Post and Mats (src/w/env.js gfxOf)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.opts.fov, innerWidth / innerHeight, 0.08, 9000);
    this.scene.add(this.camera);
    this.torch = new THREE.SpotLight(0xffd9a8, 0, 46, 0.5, 0.65, 1.25);
    this.torch.position.set(0.22, -0.18, 0.1); this.torchT = new THREE.Object3D(); this.torchT.position.set(0, -0.05, -1);
    this.camera.add(this.torch, this.torchT); this.torch.target = this.torchT;
    this.candle = new THREE.PointLight(0xffb060, 0, 10, 1.4); this.candle.position.set(0.2, -0.2, -0.3); this.camera.add(this.candle);
    // campfire light: a fixed pool given to the nearest lit fires (a light per fire changed the scene's light count, and every
    // lit shader was compiled again: a freeze of seconds whenever a fire was laid or came into the list)
    this.fireLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9a40, 0, 16, 1.5); this.scene.add(l); return l; });
    this.clock = 0; this.last = performance.now(); this.hitStopT = 0;
    this.running = false; this.paused = false; this.sleeping = false; this.sleepQuality = 1;
    this.time = { day: 0, hour: 9 };
    this.state = this.freshState();
    this.input = new Input(this);
    this.audio = new AudioSys(this); this.audio.setVolumes(this.opts.volume, this.opts.volFx, this.opts.volAmb);
    this.world = new GameWorld(this);
    this.sky = { setWeather() {}, update() {}, weather: 'clear', rain: 0, darkness: 0, sun: { shadow: { mapSize: { set() {} } } } };   // EnvSky after the world is loaded
    this.fx = new FX(this);
    this.player = new Player(this);
    this.zombies = new Zombies(this);
    this.vehicles = new Vehicles(this);
    this.chat = new Chat(this);
    this.view = new ViewModel(this);
    this.ui = new UI(this);
    this.landmarks = new Landmarks(this);
    this.build = new Build(this);
    this.links = new Links(this);                       // ladders and lifts of set pieces (public/src/links.js)
    this.pileMeshes = []; this.fires = [];
    this.promptHtml = '';
    this.menuAng = Math.random() * 6.28;
    addEventListener('resize', () => { this.renderer.setSize(innerWidth, innerHeight); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });
    canvas.addEventListener('click', () => { this.audio.init(); if (this.running && !this.paused && !this.ui.win && !this.ui.menu) this.ui.relock(); });
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.running && !this.paused && !this.ui.win && !this.ui.menu && !this.ui.ctxWorld && document.getElementById('note').classList.contains('hidden') && !this.opts.auto) this.pause();
    });
    addEventListener('beforeunload', () => { if (this.running && !this.player.dead) this.save(); });
  }

  // seed and tiles (door / window / piece states), piles and fires: what the server sent; home, spawnName, visited and flags
  // (the helicopter's day): this browser's notes for the character (save())
  freshState() { return { seed: Math.floor(Math.random() * 1e9), tiles: {}, piles: [], fires: [], rainc: [], plants: [], home: null, visited: {}, flags: { heli: 3 + Math.floor(Math.random() * 4), heliHour: 10 + Math.random() * 7 } }; }

  async init() {
    this.ui.showMenu('load'); this.ui.loading(0.1, 'Unrolling the map of Tashkent…');
    await this.world.init();
    { const w = this.sky.weather; this.sky = new EnvSky(this, this.world); this.sky.setWeather(w); }
    this.applyOpts();                                               // detail distances, lights, volumes ... from the settings
    this.landmarks.init();
    try { this.overview = await (await fetch('overview.json')).json(); } catch (e) { this.overview = null; }
    this.ui.loading(0.5, 'Loading the city centre…');
    window.__game = this;
    this.ui.loading(0.55, 'Connecting to the server…');
    try { this.mp = await startMulti(this); } catch (e) { this.ui.failed(e.message); requestAnimationFrame((t) => this.frame(t)); return; }   // no game without the server
    if (this.mp) this.msg(`Online as ${this.mp.name}.`, 'good');      // null only with ?offline (tools: the city renders, nothing to play)
    if (this.opts.auto) {
      const q = this.q;
      await this.newGame(Number(q.get('spawn') || 0), q.get('occ') || 'builder', q.has('x') ? { x: Number(q.get('x')), z: Number(q.get('z')), level: q.has('y') ? Number(q.get('y')) : null } : null);
      if (q.has('time')) this.time.hour = Number(q.get('time'));
      if (q.has('yaw')) this.player.yaw = Number(q.get('yaw')) * Math.PI / 180;
      if (q.has('pitch')) this.player.pitch = Number(q.get('pitch')) * Math.PI / 180;
      if (q.has('weather')) this.sky.setWeather(q.get('weather'));
    } else this.ui.showMenu('main');
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ options / save
  saveOpts() { if (!this.optsFromQuery) saveOpts(this.opts); }                // (not the values a tool's address set)
  // a settings change: in place at once (true when some of it shows only after a reload)
  applyOpts() { this.renderer.gfxName = this.opts.preset; return applySettings(this); }
  hasSave() { return !!(this.mp && this.mp.char && !this.mp.char.dead); }     // a live character on the server
  // The character and the world are the server's. This browser keeps only its notes for the character that the server does not
  // have, per account: the home marker (map, compass), where the story began, the landmarks discovered, the helicopter's day.
  save() {
    if (!this.running || this.player.dead || !this.mp) return;
    const s = this.state, notes = { home: s.home, spawnName: s.spawnName, visited: s.visited, flags: s.flags };
    try { localStorage.setItem(this.mp.saveKey(), JSON.stringify(notes)); } catch (e) { console.warn('save failed', e); }
  }

  resetWorldState() {
    this.zombies.clear(); this.vehicles.clear();
    for (const t of this.world.nearTiles.slice()) this.world.dropNear(t);
    for (const m of this.pileMeshes) this.scene.remove(m); this.pileMeshes = [];
    for (const f of this.fires) this.scene.remove(f.mesh); this.fires = [];
    for (const r of this.raincs || []) this.scene.remove(r.mesh); this.raincs = [];
    for (const m of this.plantMeshes || []) this.scene.remove(m); this.plantMeshes = [];
    this.sleeping = false; this.ui.sleep(false); this.heli = null; this.curLm = null; this.outT = 0;
  }

  async enterWorld() {
    const P = this.player;
    this.ui.showMenu('load');
    this.running = false; this.paused = false;
    this.camera.position.set(P.pos.x, (P.pos.y || 0) + 1.66, P.pos.z);
    // stream until the surroundings are ready. Only this place is streamed meanwhile: the menu backdrop (frame) orbits it
    // instead of the city centre, otherwise the two fight over the tiles and every one is dropped as soon as it is built.
    this.loadAt = { x: P.pos.x, z: P.pos.z };
    if (this.mp && this.mp.lightPool) this.mp.lightPool();          // every light the game will use is in the scene before the shaders are made
    this.vehicles.worldOcc();                                       // and every material has its final shader code
    this.world.prewarm();                                           // bodies, cars, lights: their shaders compile while the city loads
    const t0 = performance.now(); let shown = 0;
    await new Promise((res) => {
      const tick = () => {
        this.world.update(P.pos.x, P.pos.z, 0.3, true);
        shown = Math.max(shown, 0.6 + 0.38 * this.world.readyShare(P.pos.x, P.pos.z));   // the bar only moves forward
        this.ui.loading(shown, 'Waking up in Tashkent…');
        if (this.world.ready(P.pos.x, P.pos.z) || performance.now() - t0 > 60000) res(); else setTimeout(tick, 60);
      };
      tick();
    });
    this.loadAt = null;
    { const fy = this.world.standAt(P.pos.x, P.pos.z, P.pos.y && P.loadedY ? P.pos.y + 0.3 : null); if (fy !== null) { P.pos.y = fy; P.settle = false; } P.vy = 0; P.loadedY = false; }   // stand on the real floor now that the surroundings are loaded
    this.rebuildPiles(); this.rebuildFires();
    this.view.setWeapon(P.weapon);
    this.running = true; this.last = performance.now();
    this.world.prewarm();                                           // and whatever the loaded tiles added
    this.ui.back = null; this.ui.showMenu(null);
    this.ui.relock();
    this.autosaveT = 45;
  }

  async newGame(spawnIdx, occ, at) {
    this.resetWorldState();
    this.state = this.freshState();
    this.time = { day: 0, hour: 9 };
    this.sky.setWeather('clear');
    if (this.mp) this.mp.applyWorld();                                // the server's seed, clock, fires, power, water and weather
    const sp = at || this.world.meta.spawns[spawnIdx] || this.world.meta.spawns[0];
    this.player.newCharacter(occ, sp);
    this.state.home = { x: sp.x, z: sp.z };
    this.state.spawnName = sp.name || '';
    await this.enterWorld();
    // make sure we are standing somewhere valid
    const P = this.player;
    if (!this.world.col.free(P.pos.x, P.pos.z, 0.32)) for (let r = 0.5; r < 6; r += 0.5) { let ok = false; for (let a = 0; a < 6.28; a += 0.5) { const x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r; if (this.world.col.free(x, z, 0.32)) { P.pos.x = x; P.pos.z = z; ok = true; break; } } if (ok) break; }
    if (this.mp) this.mp.spawnHere(occ);               // the server makes the character (before the taxi key below); its copy replaces this one
    if (!at) {
      this.ui.banner(sp.name, `${dateStr(this.time.day, (this.env && this.env.dpm) || 10)} · Day ${this.time.day + 1}`);
      this.msg('Your home. The streets outside are not safe.', '');
      this.msg('Search the house (E), then decide where to go. Press M for the map.', '');
      // a driver starts with a working car outside
      if (occ === 'driver') this.giveTaxi();
    }
    this.save();
  }

  giveTaxi() {
    const P = this.player, V = this.vehicles;
    let best = null, bd = 1e9;
    for (const c of V.list) { const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (!c.wreck && !c.type.special && d < bd) { bd = d; best = c; } }
    if (!best) return;
    best.key = 0; best.locked = 0; best.fuel = Math.max(best.fuel, best.type.tank * 0.5); best.hp = Math.max(best.hp, 80); best.dirty = true;
    this.mp.op({ t: 'carkey', car: best.id, label: best.type.n });       // the server gives the key
    this.msg(`Your ${best.type.n.toLowerCase()} is parked ${Math.round(bd)} m away. You have the key.`, 'good');
  }

  async continueGame() {
    const mp = this.mp;
    if (!this.hasSave()) { this.ui.showMenu('main'); return; }
    let notes = null; try { notes = JSON.parse(localStorage.getItem(mp.saveKey())); } catch (e) { notes = null; }
    this.resetWorldState();
    this.state = Object.assign(this.freshState(), notes && (notes.state || notes));     // (older records kept the notes under "state")
    this.player.reset(); mp.applyChar(mp.char);
    mp.applyWorld(); const s = mp.spawn; if (s) { const P = this.player; P.pos.x = s.x; P.pos.y = s.y; P.pos.z = s.z; P.loadedY = true; P.settle = false; }   // the server knows where I was
    await this.enterWorld();
    this.msg(`Day ${this.time.day + 1}. Still alive.`, '');
  }

  pause() { if (!this.running || this.paused || this.player.dead) return; this.paused = true; this.save(); this.ui.close(true); this.ui.showMenu('pause'); }
  resume() { this.paused = false; this.ui.back = null; this.ui.showMenu(null); this.last = performance.now(); this.ui.relock(); }
  quitToMenu() { if (!this.player.dead) this.save(); this.running = false; this.paused = false; this.resetWorldState(); this.ui.back = null; this.ui.showMenu('main'); }

  onDeath() {
    const P = this.player, t = this.time;
    try { if (this.mp) localStorage.removeItem(this.mp.saveKey()); } catch (e) { /* ignore */ }
    this.audio.play('bodyfall');
    this.ui.close(true);
    setTimeout(() => {
      const hrs = Math.floor(t.hour - 9 + t.day * 24);
      this.ui.death(`You survived <b>${Math.floor(hrs / 24)} days and ${((hrs % 24) + 24) % 24} hours</b> in ${this.state.spawnName || 'Tashkent'}.<br>Infected destroyed: <b>${P.kills}</b>.<br>Killed by ${P.deathCause}.` + (P.infected ? '<br><br>Before long you get back up. You are not you any more.' : ''));
    }, 2600);
  }

  // ------------------------------------------------------------------ helpers
  gameHours(dt) { return dt * 24 / this.opts.dayLen; }               // the server's clock rate (Multi.clock); sleeping does not speed it up
  msg(text, cls) { this.ui.log(text, cls); }
  // "Copy debug info" (pause menu, F8): position, view, screen, graphics, errors -> clipboard (public/src/debuginfo.js)
  async copyDebug(btn) {
    let text; try { text = await debugInfo(this); } catch (e) { text = 'debug info failed: ' + (e.stack || e.message); }
    const ok = await copyText(text); console.log(text);
    if (btn) { const t = btn.textContent; btn.textContent = ok ? 'Copied' : 'Copy failed (see console, F12)'; setTimeout(() => { btn.textContent = t; }, 1800); }
    else this.msg(ok ? 'Debug info copied: paste it where you report the problem.' : 'Could not copy: the debug info is in the browser console (F12).', ok ? 'good' : 'warn');
  }
  hitStop(t) { this.hitStopT = Math.max(this.hitStopT, t); }
  powerOn(x, z) {                                                     // the district under the player (or x, z) still has power
    const td = this.time.day + this.time.hour / 24, P = this.player;
    return this.world.power.level(this.world.city.districtAt(x ?? P.pos.x, z ?? P.pos.z), td) > 0;
  }
  waterOn() {                                                         // the server's water settings (env)
    const now = this.time.day + this.time.hour / 24, w = this.env && this.env.water;
    if (!w) return true;
    return w.mode === 'on' ? true : w.mode === 'off' ? false : now < w.offDay;
  }
  testReady() { return this.running && this.world.ready(this.player.pos.x, this.player.pos.z) && !this.world.queue.length && !this.world.results.length; }

  noise(x, z, r, kind) {
    if (r <= 0) return;
    if (this.mp) this.mp.noise(x, z, r, kind);                       // the server's zombies hear it
    if (this.sleeping && kind !== 'step' && Math.hypot(x - this.player.pos.x, z - this.player.pos.z) < 30) this.wake('A noise jolts you awake.');
  }

  onTileNear(t) { return this.vehicles.spawnTile(t); }       // steps (GameWorld.applyGame runs them)
  onTileFar(t) { this.zombies.dropTile(t); this.vehicles.dropTile(t); }

  // ------------------------------------------------------------------ doors / windows
  breakWindow(t, i) {
    const w = t.nd.wins[i];
    if (w.state >= 2) return;
    this.world.setWindow(t, i, 2); this.fx.shards(w.x, (w.y0 + w.y1) / 2, w.z, w.nx, w.nz);     // the server sounds it
  }

  // my blow on a door (zombies' blows are the server's): the server checks it and breaks the door or its planks
  hitDoor(t, i, dmg) {
    const d = t.nd.doors[i];
    if (d.broken || d.open) return;
    this.mp.bash(t, 'door', i, dmg); this.fx.splinters(d.cx, (d.y || 0) + 1.2, d.cz, 4);
  }

  // ------------------------------------------------------------------ containers (rolled, kept and locked by the server)
  getContainer(t, i) { const f = t.furn[i]; return this.mp.container(t, f, FURN_NAMES[f.t] || 'Container'); }

  groundContainer() {
    const car = this.player.vehicle;
    if (car) return this.vehicles.openStorage(car, 'glove', true) || { name: car.type.n, items: [], noPut: true };    // in a car: its glovebox, seats, load space
    return this.mp.ground();
  }
  pileContainer(p) { return this.mp.pile(p); }
  containerClosed(c) { if (c && c.mp) this.mp.containerClosed(c); }

  rebuildPiles() {
    for (const m of this.pileMeshes) this.scene.remove(m);
    this.pileMeshes = [];
    if (!this.pileGeo) { this.pileGeo = new THREE.BoxGeometry(0.42, 0.26, 0.34); this.pileMat = new THREE.MeshLambertMaterial({ color: 0x8a7350 }); }
    for (const p of this.state.piles) { const m = new THREE.Mesh(this.pileGeo, this.pileMat); m.position.set(p.x, (p.y || 0) + 0.19, p.z); m.rotation.y = (p.x * 7 + p.z) % 3; m.castShadow = true; this.scene.add(m); this.pileMeshes.push(m); }
  }

  // ------------------------------------------------------------------ campfires / heat / crafting
  placeCampfire(it) {
    const P = this.player, x = P.pos.x + P.fwd.x * 1.3, z = P.pos.z + P.fwd.z * 1.3;
    if (!this.world.col.free(x, z, 0.5)) { this.msg('No room for a fire here.', 'warn'); return; }
    this.mp.op({ t: 'fire', what: 'place', uid: it.uid, x: +x.toFixed(2), z: +z.toFixed(2) }); this.msg('Campfire laid. Light it with a lighter or matches.', '');   // the server makes it (fireEvent)
  }

  rebuildFires() {
    for (const f of this.fires) this.scene.remove(f.mesh);
    this.fires = [];
    for (const s of this.state.fires) {
      const g = new THREE.Group();
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; const st = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.16), new THREE.MeshLambertMaterial({ color: 0x77736c })); st.position.set(Math.cos(a) * 0.42, 0.07, Math.sin(a) * 0.42); st.rotation.y = a; g.add(st); }
      for (let i = 0; i < 3; i++) { const lg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.09, 0.1), new THREE.MeshLambertMaterial({ color: 0x4a3524 })); lg.position.y = 0.1 + i * 0.04; lg.rotation.y = i * 1.05; g.add(lg); }
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 6), new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.85 })); flame.position.y = 0.42; g.add(flame);
      g.position.set(s.x, s.y || 0, s.z);
      this.scene.add(g);
      this.fires.push({ s, mesh: g, flame });
    }
  }

  // campfires are the server's (server/gamefire.go)
  setFires(list) { this.state.fires = list.map((f) => ({ id: f.id, x: f.x, y: f.y, z: f.z, lit: f.lit ? 1 : 0, fuel: f.fuel })); this.rebuildFires(); }
  fireEvent(e) {
    const l = this.state.fires, i = l.findIndex((f) => f.id === e.s);
    if (e.v < 0) { if (i >= 0) { l.splice(i, 1); this.rebuildFires(); } return; }
    if (i < 0) { l.push({ id: e.s, x: e.x, y: e.y, z: e.z, lit: e.v ? 1 : 0, fuel: e.d ? e.d[0] : 4 }); this.rebuildFires(); return; }
    const f = l[i]; if (e.v && !f.lit) this.audio.play('fire', f.x, f.z); f.lit = e.v ? 1 : 0; f.fuel = e.d ? e.d[0] : f.fuel; this.ui.dirty = true;
  }
  // rain barrels are the server's too (server/gamerain.go): a plank barrel with a sheet funnel and the water level inside
  placeRainc(it) {
    const P = this.player, x = P.pos.x + P.fwd.x * 1.3, z = P.pos.z + P.fwd.z * 1.3;
    if (!this.world.col.free(x, z, 0.45)) { this.msg('No room for the barrel here.', 'warn'); return; }
    this.mp.op({ t: 'rainc', what: 'place', uid: it.uid, x: +x.toFixed(2), z: +z.toFixed(2) }); this.msg('Rain barrel set down. Rain and snow will fill it where nothing is over it.', '');
  }
  setRainc(list) { this.state.rainc = list.map((r) => ({ id: r.id, x: r.x, y: r.y, z: r.z, l: r.l || 0 })); this.rebuildRainc(); }
  raincEvent(e) {
    const l = this.state.rainc, i = l.findIndex((r) => r.id === e.s);
    if (e.v < 0) { if (i >= 0) { l.splice(i, 1); this.rebuildRainc(); } return; }
    if (i < 0) { l.push({ id: e.s, x: e.x, y: e.y, z: e.z, l: e.v || 0 }); this.rebuildRainc(); return; }
    l[i].l = e.v || 0; const r = (this.raincs || []).find((q) => q.s === l[i]); if (r) this.raincLevel(r); this.ui.dirty = true;
  }
  rebuildRainc() {
    for (const r of this.raincs || []) this.scene.remove(r.mesh);
    this.raincs = [];
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.85 }), hoop = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.5, metalness: 0.6 });
    const sheet = new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.7, side: THREE.DoubleSide }), water = new THREE.MeshStandardMaterial({ color: 0x2d4650, roughness: 0.08, metalness: 0.3 });
    for (const s of this.state.rainc) {
      const g = new THREE.Group();
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.9, 14, 1, true), wood); barrel.position.y = 0.45; g.add(barrel);
      const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.3, 14), wood); bottom.rotation.x = -Math.PI / 2; bottom.position.y = 0.03; g.add(bottom);
      for (const y of [0.15, 0.75]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.015, 4, 18), hoop); h.rotation.x = Math.PI / 2; h.position.y = y; g.add(h); }
      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.3, 0.22, 14, 1, true), sheet); funnel.position.y = 1.0; g.add(funnel);
      const lvl = new THREE.Mesh(new THREE.CircleGeometry(0.31, 14), water); lvl.rotation.x = -Math.PI / 2; g.add(lvl);
      g.position.set(s.x, s.y || 0, s.z);
      const r = { s, mesh: g, lvl }; this.raincLevel(r); this.scene.add(g); this.raincs.push(r);
    }
  }
  raincLevel(r) { const f = Math.min(1, r.s.l / 60); r.lvl.visible = f > 0.01; r.lvl.position.y = 0.05 + f * 0.82; }
  // planted beds (server/gameplant.go): dug soil, leaves that grow with the stage, fruit when ripe, brown when dying
  sowPlant(it) {
    const P = this.player, crop = ITEMS[it.id].crop, x = P.pos.x + P.fwd.x * 1.2, z = P.pos.z + P.fwd.z * 1.2;
    if (!P.has('ketmon') && !P.has('shovel')) { this.msg('You need a heavy hoe or a shovel to dig a bed.', 'warn'); return; }
    P.startAction('Digging a bed', 5, () => this.mp.op({ t: 'plant', what: 'sow', crop, x: +x.toFixed(2), z: +z.toFixed(2) }), { sound: 'rip' });
  }
  setPlants(list) { this.state.plants = list.map((p) => ({ id: p.id, crop: p.crop, x: p.x, y: p.y, z: p.z, stage: p.stage || 0, water: p.water || 0, health: p.health == null ? 1 : p.health })); this.rebuildPlants(); }
  plantEvent(e) {
    const l = this.state.plants, i = l.findIndex((p) => p.id === e.s);
    if (e.v < 0) { if (i >= 0) { l.splice(i, 1); this.rebuildPlants(); } return; }
    const d = e.d || [0, 1], o = { id: e.s, crop: e.s.split('_')[1], x: e.x, y: e.y, z: e.z, stage: e.v || 0, water: d[0] || 0, health: d[1] || 0 };
    if (i < 0) l.push(o); else l[i] = o;
    this.rebuildPlants(); this.ui.dirty = true;
  }
  rebuildPlants() {
    for (const m of this.plantMeshes || []) this.scene.remove(m);
    this.plantMeshes = [];
    const PM = this._plantMats || (this._plantMats = {
      soil: new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), wet: new THREE.MeshStandardMaterial({ color: 0x2e2118, roughness: 0.6 }),
      leaf: new THREE.MeshStandardMaterial({ color: 0x4f8a2c, roughness: 0.8, side: THREE.DoubleSide }), dry: new THREE.MeshStandardMaterial({ color: 0x8a7440, roughness: 0.9, side: THREE.DoubleSide }),
      tomato: new THREE.MeshStandardMaterial({ color: 0xc8301e, roughness: 0.4 }), watermelon: new THREE.MeshStandardMaterial({ color: 0x2f5a22, roughness: 0.5 }),
      carrot: new THREE.MeshStandardMaterial({ color: 0xe07820, roughness: 0.7 }), onion: new THREE.MeshStandardMaterial({ color: 0xd8b880, roughness: 0.6 }), potato: new THREE.MeshStandardMaterial({ color: 0xf2f0e6, roughness: 0.8 }),
    });
    const leafG = this._leafG || (this._leafG = new THREE.ConeGeometry(0.05, 1, 4, 1, true)), bed = this._bedG || (this._bedG = new THREE.SphereGeometry(0.42, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2));
    for (const p of this.state.plants) {
      const g = new THREE.Group(), r = RNG(p.id.length * 977 + Math.round(p.x * 13 + p.z * 7));
      const mound = new THREE.Mesh(bed, p.water > 0.3 ? PM.wet : PM.soil); mound.scale.set(1, 0.22, 0.75); g.add(mound);
      const dead = p.health <= 0, h = 0.06 + 0.5 * Math.min(1, p.stage) * (p.crop === 'watermelon' ? 0.5 : p.crop === 'tomato' ? 1.4 : 1), n = p.crop === 'onion' || p.crop === 'carrot' ? 9 : 6;
      const lm = dead || p.health < 0.4 ? PM.dry : PM.leaf;
      for (let i = 0; i < n; i++) {
        const lf = new THREE.Mesh(leafG, lm), a = r() * 6.28, d = 0.05 + r() * 0.2;
        lf.scale.set(p.crop === 'onion' || p.crop === 'carrot' ? 0.6 : 1.6, h * (0.7 + r() * 0.5) * (dead ? 0.5 : 1), 1);
        lf.position.set(Math.cos(a) * d, 0.08 + lf.scale.y / 2, Math.sin(a) * d * 0.7);
        lf.rotation.set((r() - 0.5) * (dead ? 1.6 : 0.6), r() * 6, (r() - 0.5) * (dead ? 1.6 : 0.6)); g.add(lf);
      }
      if (p.stage >= 1 && !dead) {
        const fm = PM[p.crop] || PM.tomato, big = p.crop === 'watermelon', k = big ? 2 : p.crop === 'tomato' ? 6 : 4;
        for (let i = 0; i < k; i++) {
          const a = r() * 6.28, d = big ? 0.25 : 0.12 + r() * 0.12, s = big ? 0.17 : p.crop === 'tomato' ? 0.035 : p.crop === 'potato' ? 0.02 : 0.03;
          const f = new THREE.Mesh(this._fruitG || (this._fruitG = new THREE.SphereGeometry(1, 8, 6)), fm); f.scale.set(s * (big ? 1.4 : 1), s, s);
          f.position.set(Math.cos(a) * d, big ? 0.1 : p.crop === 'tomato' ? 0.2 + r() * 0.35 : p.crop === 'potato' ? h + 0.08 : 0.08, Math.sin(a) * d * 0.7); g.add(f);
        }
      }
      g.position.set(p.x, p.y || 0, p.z); g.rotation.y = r() * 6.28;
      this.scene.add(g); this.plantMeshes.push(g);
    }
  }
  // power grid, tap water and weather as the server decides them (server/gameworld.go)
  applyEnv(m) {
    this.env = m;
    const W = this.world;
    if (W.power && m.power && W.meta) { const old = W.power; W.power = new Power(W.meta.districts || ['Outskirts'], m.power.seed || 1, m.power); W.power.gens = old.gens || []; if (W.city) W.city.power = W.power; }
    if (m.weather && this.sky.weather !== m.weather) this.sky.setWeather(m.weather);
    if (W.city && W.ringsFor) W.city.rings = W.ringsFor(m.view);   // the server's view distance caps how far the city is drawn
  }

  heatNearby() {
    const P = this.player;
    for (const f of this.state.fires) if (f.lit && Math.hypot(f.x - P.pos.x, f.z - P.pos.z) < 3.2) return 'campfire';
    if (this.powerOn()) for (const t of this.world.nearTiles) if (t.furn) for (const f of t.furn) if ((f.t === 'stove' || f.t === 'tandoor') && Math.hypot(f.x - P.pos.x, f.z - P.pos.z) < 3.2) return f.t === 'stove' ? 'stove' : 'tandoor';
    for (const t of this.world.nearTiles) if (t.furn) for (const f of t.furn) if (f.t === 'tandoor' && this.state.fires.some((s) => s.lit && Math.hypot(s.x - f.x, s.z - f.z) < 4)) return 'tandoor';
    return '';
  }

  craft(r, uid) {   // uid: the item chosen for it (the item menu's "Rip into rags")
    const P = this.player;
    P.startAction(r.n, r.time * (1 - P.lv(r.skill) * 0.04), () => { this.mp.op({ t: 'craft', id: r.id, heat: !!this.heatNearby(), ...(uid ? { uid } : {}) }); this.audio.play('pickup'); },   // the server checks and makes it
      { sound: r.heat ? 'fire' : 'rip', loop: 1.2 });
  }

  // ------------------------------------------------------------------ interaction
  outside(o) { const P = this.player, x = o.cx !== undefined ? o.cx : o.x, z = o.cz !== undefined ? o.cz : o.z; return (P.pos.x - x) * o.nx + (P.pos.z - z) * o.nz > 0; }
  canBarricade() { const P = this.player; return P.has('hammer') && P.count('nails') >= 2 && P.has('plank'); }

  actionsFor(tg) {
    if (tg.build) return this.build.actions(tg);
    if (tg.type === 'ladder' || tg.type === 'lift') return this.links.actions(tg);                // built pieces, city walls (src/build.js)
    const P = this.player, W = this.world, A = [];
    if (tg.type === 'switch') { A.push([tg.o.on ? 'Switch the light off' : 'Switch the light on', () => { W.toggleSwitch(tg.t, tg.o); this.audio.play('pluck', P.pos.x, P.pos.z, 0.3, 2.5); }]); return A; }
    if (tg.type === 'door') {
      const d = tg.o, t = tg.t, i = tg.i, out = this.outside(d);
      if (!wicketFree(d, t.nd.doors)) { A.push(['Try the wicket', () => { this.audio.play('locked', d.cx, d.cz); this.msg('The planks across the gate hold the wicket shut.', 'warn'); }]); return A; }
      if (d.bars > 0) A.push(['Remove a plank', () => this.unbar(t, 'door', i)]);
      else if (d.open) A.push(['Close door', () => { W.setDoorOpen(t, i, false); this.audio.play('doorClose', d.cx, d.cz); this.noise(d.cx, d.cz, 5, 'door'); }]);
      else if (d.locked && out) {
        if (P.inv.some((it) => ITEMS[it.id].pry)) A.push(['Pry open with crowbar', () => this.build.pry({ tile: t.key, i })]);   // the server times it and opens it (gamebuild.go buildPry)
        A.push(['Try the door', () => { this.audio.play('locked', d.cx, d.cz); this.noise(d.cx, d.cz, 6, 'door'); this.msg('Locked. Break a window, pry it, or batter it down.', 'warn'); }]);
      } else A.push([d.locked ? 'Unlock and open' : 'Open door', () => { d.locked = 0; W.setDoorOpen(t, i, true); this.audio.play('doorOpen', d.cx, d.cz); this.noise(d.cx, d.cz, 6, 'door'); }]);
      if (!d.open && !d.locked && !d.bars && !out) A.push(['Lock door', () => { this.mp.send({ t: 'build', op: 'lock', tile: t.key, i, on: true }); this.audio.play('locked', d.cx, d.cz, 0.5); }]);   // from the inside (server: LockDoor)
      if (!d.open && d.bars < 4 && this.canBarricade()) A.push(['Barricade with a plank', () => this.bar(t, 'door', i)]);
    } else if (tg.type === 'window') {
      // tap E: the first entry; hold E: climb through (windowHold). States: 0 closed, 1 open, 2 broken, 3 glass cleared out
      const w = tg.o, t = tg.t, i = tg.i;
      if (w.bars > 0) A.push(['Remove a plank', () => this.unbar(t, 'win', i)]);
      else if (w.state === 0) {
        A.push(['Open window', () => this.tryOpenWindow(t, i)]);
        A.push(['Smash window', () => { this.breakWindow(t, i); if (!P.weapon && Math.random() < 0.5 && Math.random() > P.protection('hands', false)) { P.injure('cut', 'hands'); P.hurt(3, 'broken glass'); } }]);
      } else if (w.state === 1) {
        A.push(['Close window', () => { W.setWindow(t, i, 0); this.audio.play('doorClose', w.x, w.z, 0.5); }]);
        if (!w.grille) A.push(['Climb through', () => this.climb(w)]);
      } else if (w.state === 2) {
        A.push(['Clear the glass', () => this.clearGlass(t, i)]);
        if (!w.grille) A.push(['Climb through the glass', () => this.climb(w)]);
      } else if (!w.grille) A.push(['Climb through', () => this.climb(w)]);
      if (w.bars < 4 && this.canBarricade()) A.push(['Barricade with a plank', () => this.bar(t, 'win', i)]);
    } else if (tg.type === 'furn') {
      const f = tg.o;
      if (f.t === 'bed' || f.t === 'hbed' || f.t === 'sofa') A.push(['Sleep', () => this.trySleep(f.t === 'bed' ? 1 : f.t === 'hbed' ? 0.9 : 0.75)]);
      else if (f.t === 'sink') {
        A.push(['Drink from the tap', () => { if (!this.waterOn()) { this.msg('The tap coughs air. The water is off.', 'warn'); return; } P.startAction('Drinking', 1.6, () => this.mp.op({ t: 'fill', what: 'tap' }), { sound: 'drink' }); }]);
        A.push(['Fill bottles', () => { if (!this.waterOn()) this.msg('The water is off.', 'warn'); else P.fillBottles(true); }]);
      } else A.push([`Search ${(FURN_NAMES[f.t] || 'container').toLowerCase()}`, () => this.search(tg.t, tg.i)]);
    } else if (tg.type === 'pump') {
      A.push(['Fill jerry can', () => { const can = P.inv.find((it) => it.id === 'gascan' && it.u < 10); if (!can) { this.msg(P.has('gascan') ? 'The jerry can is full.' : 'You need a jerry can.', 'warn'); return; } P.startAction('Pumping fuel', this.powerOn() ? 4 : 9, () => this.mp.op({ t: 'fill', what: 'pump' }), { sound: 'drink', loop: 1 }); }]);
    } else if (tg.type === 'car') return this.vehicles.actions(tg.o);
    else if (tg.type === 'corpse') { A.push(['Search body', () => this.ui.openContainer(this.mp.corpse(tg.o))]); if (!P.carry && tg.o.sid && !tg.o.carry) A.push(['Pick up body', () => this.pickUpBody(tg.o)]); }
    else if (tg.type === 'pile') A.push(['Pick up', () => this.ui.openContainer(this.pileContainer(tg.o))]);
    else if (tg.type === 'pbody') { A.push([`Search ${tg.o.name ? tg.o.name + "'s body" : 'the body'}`, () => this.ui.openContainer(this.mp.body(tg.o))]); if (!P.carry && !tg.o.carry) A.push(['Pick up body', () => this.pickUpBody(tg.o, true)]); }
    else if (tg.type === 'fire') {
      const s = tg.o;                                                // the server lights, feeds and removes it
      if (!s.lit) A.push(['Light the fire', () => { if (!P.inv.some((it) => ITEMS[it.id].fire)) { this.msg('You need a lighter or matches.', 'warn'); return; } this.mp.op({ t: 'fire', what: 'light', id: s.id }); }]);
      else A.push(['Cook (crafting)', () => this.ui.open('craft')]);
      if (P.has('plank')) A.push(['Add a plank', () => this.mp.op({ t: 'fire', what: 'feed', id: s.id })]);
      A.push(['Dismantle', () => this.mp.op({ t: 'fire', what: 'dismantle', id: s.id })]);
      return A;
    } else if (tg.type === 'plant') {
      const s = tg.o;                                                // the server waters, harvests and pulls it up
      if (s.health > 0 && s.water <= 0.9) A.push(['Water', () => { if (!P.inv.some((it) => (it.id === 'water' || it.id === 'dirtywater') && it.u >= 2)) { this.msg('You need a bottle of water (two sips a bed).', 'warn'); return; } P.startAction('Watering', 2, () => this.mp.op({ t: 'plant', what: 'water', id: s.id }), { sound: 'drink' }); }]);
      if (s.stage >= 1 && s.health > 0) A.push(['Harvest', () => P.startAction('Harvesting', 3, () => this.mp.op({ t: 'plant', what: 'harvest', id: s.id }), { sound: 'rip' })]);
      A.push([s.health > 0 ? 'Pull it up' : 'Clear the dead plants', () => this.mp.op({ t: 'plant', what: 'pull', id: s.id })]);
      return A;
    } else if (tg.type === 'rainc') {
      const s = tg.o;                                                // the server fills, pours and takes it apart
      const fillable = (it) => it.id === 'water' || it.id === 'dirtywater' || it.id === 'bucketwater' || it.id === 'bucketdirty';   // (a fire bucket fills too)
      if (s.l >= 1.5 || P.inv.some(fillable)) A.push(['Fill bottles', () => { if (!P.has('bottle') && !P.has('bucket') && !P.inv.some(fillable)) { this.msg('You have no bottle to fill.', 'warn'); return; } this.mp.op({ t: 'rainc', what: 'fill', id: s.id }); this.audio.play('drink'); }]);
      if (s.l >= 0.5) A.push(['Drink', () => P.startAction('Drinking', 1.6, () => this.mp.op({ t: 'rainc', what: 'drink', id: s.id }), { sound: 'drink' })]);
      A.push(['Take it apart', () => this.mp.op({ t: 'rainc', what: 'dismantle', id: s.id })]);
      return A;
    }
    this.build.extraActions(tg, A);           // repairs, knocking doorways down, dismantling furniture (public/src/build.js)
    return A;
  }

  plantTitle(p) {
    const N = { potato: 'Potatoes', carrot: 'Carrots', onion: 'Onions', tomato: 'Tomatoes', watermelon: 'Watermelons' }[p.crop] || 'Plants';
    if (p.health <= 0) return `${N} · dead`;
    const st = p.stage >= 1 ? 'ripe' : `growing ${Math.round(p.stage * 100)} %`;
    return `${N} · ${st}${p.water < 0.1 ? ' · dry' : ''}${p.health < 0.5 ? ' · wilting' : ''}`;
  }
  targetTitle(tg) {
    if (tg.build) return tg.title;
    if (tg.type === 'door') return tg.o.parent >= 0 ? 'Wicket' : tg.o.kind >= GATE_KIND0 ? (tg.o.kind === 9 ? 'Garden gate' : tg.o.kind === 10 ? 'Roller shutter' : 'Gate') : 'Door'; if (tg.type === 'window') return 'Window'; if (tg.type === 'switch') return 'Light switch';
    if (tg.type === 'furn') return FURN_NAMES[tg.o.t] || 'Object';
    if (tg.type === 'car') return tg.o.type.n; if (tg.type === 'corpse') return 'Body'; if (tg.type === 'pump') return 'Fuel pump';
    if (tg.type === 'pbody') return tg.o.name ? `${tg.o.name}'s body` : 'Body';
    if (tg.type === 'fire') return 'Campfire'; if (tg.type === 'rainc') return `Rain barrel · ${tg.o.l.toFixed(1)} L`; if (tg.type === 'plant') return this.plantTitle(tg.o); return 'Ground';
  }

  search(t, i) {
    const c = this.getContainer(t, i), P = this.player;
    if (c.seen) { this.ui.openContainer(c); return; }
    P.startAction('Searching', 0.7, () => { c.seen = true; this.ui.openContainer(c); this.audio.play('doorOpen', undefined, undefined, 0.3); }, { sound: 'equip' });
  }

  bar(t, kind, i) {
    const P = this.player, o = kind === 'door' ? t.nd.doors[i] : t.nd.wins[i];
    const act = P.startAction('Barricading', 3.4 - P.lv('carpentry') * 0.2, () => {
      if (!this.canBarricade()) return;
      P.consume('plank', 1); P.consume('nails', 2);
      this.world.setBars(t, kind, i, o.bars + 1); o.barHp = o.bars * 70 * (1 + P.lv('carpentry') * 0.12);
      this.ui.dirty = true;
    }, { sound: 'hammer', loop: 0.7 });
    if (act) P.action.noise = 20;
  }

  unbar(t, kind, i) {
    const P = this.player, o = kind === 'door' ? t.nd.doors[i] : t.nd.wins[i];
    if (!P.has('hammer') && !P.inv.some((it) => ITEMS[it.id].pry)) { this.msg('You need a hammer or crowbar.', 'warn'); return; }
    P.startAction('Removing plank', 2.2, () => { this.world.setBars(t, kind, i, Math.max(0, o.bars - 1)); P.add(makeItem('plank')); this.ui.dirty = true; }, { sound: 'hammer' });
  }

  // Through an open or broken window: the sill within reach of the feet (the server's windowPass), then onto the floor on the other
  // side, a body's room there (only what stands at that floor's height counts: not the furniture of the storeys above or below),
  // straight across or a little to the side of something in the way; a floor above a step is climbed up onto.
  climb(w) {
    const P = this.player, W = this.world, out = this.outside(w), sgn = out ? -1 : 1;
    if (w.state === 0 || w.bars > 0 || w.grille) return;
    if (P.pos.y > w.y1 || P.pos.y + 2.0 < w.y0) { this.msg('The window is out of reach from here.', 'warn'); return; }
    let to = null;
    for (const [d, s] of [[0.75, 0], [1.0, 0], [0.75, 0.3], [0.75, -0.3], [1.05, 0.35], [1.05, -0.35]]) {
      if (Math.abs(s) > w.w / 2) continue;
      const x1 = w.x + w.nx * d * sgn + w.nz * s, z1 = w.z + w.nz * d * sgn - w.nx * s, fy = W.floorAt(x1, z1, w.y0);
      if (fy != null && W.col.free(x1, z1, 0.28, fy)) { to = { x1, z1, fy }; break; }
    }
    if (!to) { this.msg('Something is in the way on the other side.', 'warn'); return; }
    const { x1, z1, fy } = to;
    P.climb = { t: 0, dur: w.state === 2 ? 1.1 : 0.85, x0: P.pos.x, z0: P.pos.z, x1, z1, ...(fy > P.pos.y + 0.3 ? { y0: P.pos.y, y1: fy } : {}) };
    this.audio.play('climb', P.pos.x, P.pos.z); this.noise(P.pos.x, P.pos.z, 6, 'step');
    // through the shards left in the frame: hands, legs or the body may be cut (clothing helps); clearing the glass first is safe
    if (w.state === 2 && Math.random() < 0.6) {
      const zone = ['hands', 'hands', 'legs', 'torso'][Math.floor(Math.random() * 4)];
      if (Math.random() > P.protection(zone, false)) { const deep = Math.random() < 0.2; P.injure(deep ? 'laceration' : 'cut', zone); P.hurt(deep ? 8 : 4, 'broken glass'); this.msg(deep ? 'The glass sliced you open climbing through.' : 'The broken glass cut you.', 'bad'); }
    }
  }
  // try to open a closed window (E). Easy ones open at once; stiff ones take effort and may not give (the server rolls each
  // try); shut ones never open. then: what to do once it is open (climbing through, when E was held)
  tryOpenWindow(t, i, then) {
    const P = this.player, W = this.world, w = t.nd.wins[i], lock = w.lock || 0;
    if (w.state !== 0) { if (then) then(); return; }
    const done = () => { this.audio.play('doorOpen', w.x, w.z, 0.6); this.noise(w.x, w.z, 4, 'door'); if (then) then(); };
    P.startAction('Opening the window', lock === 0 ? 0.5 : Math.max(0.9, 1.6 - P.lv('strength') * 0.08), () => {
      if (w.state !== 0) { if (then) then(); return; }
      if (lock >= 2) { w.triedShut = true; this.audio.play('locked', w.x, w.z, 0.6); this.noise(w.x, w.z, 4, 'door'); this.msg('It will not open: shut fast. Smash it or find another way in.', 'warn'); return; }
      if (lock === 0) { W.setWindow(t, i, 1); done(); return; }
      this.winTry = { id: w.id, t, i, done, until: this.clock + 2 }; this.mp.win(t, i, 1);       // stiff: the server decides
    }, lock ? { sound: 'locked', loop: 0.8 } : {});
  }
  // the server answered a try (its window event): open, or still closed = stuck this time
  onWinState(t, i) {
    const q = this.winTry, w = t.nd.wins[i]; if (!q || q.id !== w.id) return; this.winTry = null;
    if (w.state === 1) q.done(); else this.msg('It is stuck. Try again.', 'warn');
  }
  clearGlass(t, i) {
    const P = this.player, w = t.nd.wins[i];
    P.startAction('Clearing the glass', P.weapon ? 1.4 : 2.2, () => { if (w.state === 2) { this.world.setWindow(t, i, 3); this.audio.play('glass', w.x, w.z, 0.35); this.noise(w.x, w.z, 10, 'glass'); } }, { sound: 'scrape', loop: 0.6 });
  }
  // hold E at a window: climb through it, opening it first when it is closed
  windowHold(t, i) {
    const w = t.nd.wins[i];
    if (w.bars > 0) { this.msg('It is boarded up: take the planks off first.', 'warn'); return; }
    if (w.grille) { this.msg('There are iron bars over this window.', 'warn'); return; }
    if (w.state === 0) this.tryOpenWindow(t, i, () => this.climb(t.nd.wins[i])); else this.climb(w);
  }

  trySleep(q) {
    const P = this.player;
    if (P.fatigue < 22) { this.msg('You are not tired enough to sleep.', ''); return; }
    if (this.zombies.awareCount > 0 || this.zombies.countNear(P.pos.x, P.pos.z, 12) > 0) { this.msg('You cannot sleep with them so close.', 'warn'); return; }
    if (P.pain > 55) { this.msg('The pain will not let you sleep.', 'warn'); return; }
    this.mp.op({ t: 'sleep', on: true, q });
    this.sleeping = true; this.sleepQuality = q; this.sleepStart = this.time.day * 24 + this.time.hour; this.sleepHp = P.hp;
    this.ui.sleep(true, 'Sleeping…');
  }

  wake(why) {
    if (!this.sleeping) return;
    this.sleeping = false; this.ui.sleep(false);
    this.mp.op({ t: 'sleep', on: false });
    const hrs = this.time.day * 24 + this.time.hour - this.sleepStart;
    this.msg(`${why} (${hrs.toFixed(1)} h of sleep)`, '');
    this.save();
  }

  updateInteract() {
    const P = this.player, inp = this.input, ui = this.ui;
    if (!ui.locked() || P.dead || this.sleeping) { this.promptHtml = ui.menu || ui.win || P.dead || this.opts.auto ? '' : '<small>click to take control</small>'; P.target = null; return; }
    if (P.vehicle) {
      const c = P.vehicle;
      this.promptHtml = P.seat > 0 ? '' : c.on ? '' : `<kbd>W</kbd>${this.vehicles.hasKey(c) ? 'Start engine' : 'Hotwire'} &nbsp; <kbd>E</kbd>Get out &nbsp; <kbd>Tab</kbd>Car storage`;
      if (inp.pressed.has('KeyE')) this.vehicles.exit();
      return;
    }
    if (this.winTry && this.clock > this.winTry.until) { this.winTry = null; this.msg('It is stuck. Try again.', 'warn'); }
    if (P.action || P.climb) { this.promptHtml = ''; return; }
    const tg = this.world.pick(this.camera.position, P.fwd, 2.7, (test) => {
      for (const c of this.vehicles.list) {
        if (Math.abs(c.x - P.pos.x) > 8 || Math.abs(c.z - P.pos.z) > 8) continue;
        // aim point: the spot on the car body nearest to the player
        const s = c.seg, ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez || 1;
        const t = clamp(((P.pos.x - s.x0) * ex + (P.pos.z - s.z0) * ez) / l2, 0, 1), ax = s.x0 + ex * t, az = s.z0 + ez * t;
        const dx = P.pos.x - ax, dz = P.pos.z - az, dl = Math.hypot(dx, dz) || 1, k = Math.min(c.type.W / 2, dl * 0.9);
        test(ax + dx / dl * k, (c.y || 0) + 1.0, az + dz / dl * k, 1.1, () => ({ type: 'car', o: c }));
      }
      for (const z of this.zombies.near(P.pos.x, P.pos.z, 3)) if (z.dead) { const hx = z.x + Math.sin(z.yaw) * (z.pitchT > 0 ? 0.8 : -0.8), hz = z.z + Math.cos(z.yaw) * (z.pitchT > 0 ? 0.8 : -0.8); test(hx, (z.y || 0) + 0.25, hz, 0.85, () => ({ type: 'corpse', o: z })); }
      for (const p of this.state.piles) if (Math.abs(p.x - P.pos.x) < 3 && Math.abs(p.z - P.pos.z) < 3) test(p.x, (p.y || 0) + 0.2, p.z, 0.6, () => ({ type: 'pile', o: p }));
      if (this.mp && this.mp.bodies) for (const b of this.mp.bodies.values()) if (!b.carry && Math.abs(b.x - P.pos.x) < 3 && Math.abs(b.z - P.pos.z) < 3) test(b.x, (b.y || 0) + 0.25, b.z, 0.85, () => ({ type: 'pbody', o: b }));
      for (const f of this.state.fires) if (Math.abs(f.x - P.pos.x) < 3 && Math.abs(f.z - P.pos.z) < 3) test(f.x, (f.y || 0) + 0.3, f.z, 0.8, () => ({ type: 'fire', o: f }));
      for (const p of this.state.plants) if (Math.abs(p.x - P.pos.x) < 3 && Math.abs(p.z - P.pos.z) < 3) test(p.x, (p.y || 0) + 0.2, p.z, 0.45, () => ({ type: 'plant', o: p }));
      for (const r of this.state.rainc) if (Math.abs(r.x - P.pos.x) < 3 && Math.abs(r.z - P.pos.z) < 3) test(r.x, (r.y || 0) + 0.6, r.z, 0.7, () => ({ type: 'rainc', o: r }));
      this.build.pickTest(test);
      this.links.pickTest(test);
    });
    P.target = tg;
    // bodies: X picks up the one looked at, or puts down the one carried (server/game/carry.go)
    if (inp.pressed.has('KeyX')) { if (P.carry) this.putDownBody(); else if (tg && tg.type === 'corpse' && tg.o.sid && !tg.o.carry) this.pickUpBody(tg.o); else if (tg && tg.type === 'pbody' && !tg.o.carry) this.pickUpBody(tg.o, true); }
    if (P.carry && P.vehicle) P.carry = 0;
    if (P.carry && (!tg || tg.type === 'corpse' || tg.type === 'pbody')) { this.promptHtml = '<kbd>X</kbd>put the body down &nbsp; <kbd>click</kbd>throw it'; if (inp.pressed.has('KeyQ')) this.shout(); return; }
    if (!tg) { this.promptHtml = ''; if (inp.pressed.has('KeyQ')) this.shout(); return; }
    const A = this.actionsFor(tg);
    if (!A.length) { this.promptHtml = ''; return; }
    let extra = '';
    if (tg.type === 'door' && tg.o.locked && !tg.o.open && this.outside(tg.o)) extra = '<small>locked</small>';
    const win = tg.type === 'window' && !tg.build && !tg.o.bars;
    if (win) extra = (tg.o.grille || /^Climb/.test(A[0][0]) ? '' : ' &nbsp; hold <kbd>E</kbd>climb through') + (tg.o.grille ? '<small>barred</small>' : tg.o.state === 0 && tg.o.triedShut ? '<small>shut fast</small>' : tg.o.state === 2 ? '<small>broken glass</small>' : '');
    if (tg.type === 'car') extra = `<small>${tg.o.wreck ? 'burnt-out wreck' : tg.o.locked ? 'locked' : `fuel ${tg.o.fuel.toFixed(0)} L · engine ${tg.o.hp.toFixed(0)}%`}</small>`;
    if ((tg.type === 'corpse' && tg.o.sid || tg.type === 'pbody') && !P.carry && !tg.o.carry) extra += ' &nbsp; <kbd>X</kbd>pick up';
    else if (P.carry) extra += ' &nbsp; <kbd>X</kbd>put the body down';
    this.promptHtml = `<kbd>E</kbd>${A[0][0]}${A.length > 1 ? ' &nbsp; <kbd>G</kbd>more' : ''}${extra}`;
    // windows: a tap runs the first action, holding E (0.35 s) climbs through; anything else acts on the key press
    if (win) {
      if (inp.pressed.has('KeyE') && !P.carry) this.eHold = { id: tg.o.id, t0: performance.now() };   // no climbing through with a body
      const h = this.eHold;
      if (h && h.id === tg.o.id) {
        if (!inp.keys.KeyE) { this.eHold = null; A[0][1](); }
        else if (performance.now() - h.t0 >= 350) { this.eHold = null; this.windowHold(tg.t, tg.i); }
      }
    } else { this.eHold = null; if (inp.pressed.has('KeyE')) A[0][1](); }
    if (inp.pressed.has('KeyG')) ui.worldMenu(this.targetTitle(tg), A);
    if (inp.pressed.has('KeyQ')) this.shout();
  }

  pickUpBody(z, player) { const P = this.player; if (P.vehicle) return; this.mp.op(player ? { t: 'carry', what: 'pick', b: z.id } : { t: 'carry', what: 'pick', id: z.sid }); P.cancelAction && P.action && P.cancelAction(); }   // player: a dead player's body (server/gamebody.go)
  putDownBody() { const P = this.player; this.mp.op({ t: 'carry', what: 'drop', dx: -Math.sin(P.yaw), dz: -Math.cos(P.yaw) }); this.audio.play('bodyfall', P.pos.x, P.pos.z, 0.5); }
  shout() { const P = this.player; this.audio.play('snarl', P.pos.x, P.pos.z, 0.5, 1.6); this.noise(P.pos.x, P.pos.z, 34, 'shout'); this.msg('"HEY! OVER HERE!"', 'warn'); }

  // ------------------------------------------------------------------ world events
  updateEvents(dt) {
    const P = this.player, t = this.time, f = this.state.flags;
    const now = t.day + t.hour / 24;
    {                                                                 // the server's grid: tell when my district's power changes
      const W = this.world, di = W.city.districtAt(P.pos.x, P.pos.z), st = W.power.state(di, now);
      if (this.pState !== undefined && st !== this.pState && di === this.pDist) {
        if (st === 'blackout') { this.msg('The hum of the city stops. The electricity is gone.', 'bad'); this.audio.play('thump', undefined, undefined, 0.5); }
        else if (st === 'outage') this.msg('The lights die. A power cut.', 'warn');
        else if (st === 'on' && (this.pState === 'outage' || this.pState === 'blackout')) this.msg('The fridges hum again: the power is back.', 'good');
        else if (st === 'brownout') this.msg('The lights flicker and dim.', 'warn');
      }
      this.pState = st; this.pDist = di;
      const wOn = this.waterOn(); if (this.wOn === true && !wOn) this.msg('The pipes rattle and fall silent. No more tap water.', 'bad'); this.wOn = wOn;
    }
    // weather is the server's (applyEnv)
    if (this.sky.rain > 0.6 && Math.random() < dt * 0.02) this.audio.play('thunder', undefined, undefined, 0.5 + Math.random() * 0.4);
    // radio
    if (P.has('radio')) { const slot = t.day * 2 + (t.hour >= 20 ? 1 : t.hour >= 8 ? 0 : -1); if (slot > (this.state.radioSlot === undefined ? -1 : this.state.radioSlot)) { this.state.radioSlot = slot; this.radioBroadcast(false); } }
    // helicopter
    if (!f.heliDone && t.day >= f.heli && t.hour >= f.heliHour && t.hour < 19 && !this.heli) this.startHeli();
    if (this.heli) this.updateHeli(dt);
    // campfires
    for (const fi of this.fires) {
      const s = fi.s;
      if (s.lit) { s.fuel -= this.gameHours(dt); if (s.fuel <= 0) { s.lit = 0; s.fuel = 0; } }
      fi.flame.visible = !!s.lit;
      if (s.lit) fi.flame.scale.set(1 + Math.sin(this.clock * 17) * 0.12, 1 + Math.sin(this.clock * 11) * 0.2, 1);
    }
    { const lit = this.fires.filter((fi) => fi.s.lit && Math.hypot(fi.s.x - P.pos.x, fi.s.z - P.pos.z) < 120);
      if (lit.length > this.fireLights.length) lit.sort((a, b) => Math.hypot(a.s.x - P.pos.x, a.s.z - P.pos.z) - Math.hypot(b.s.x - P.pos.x, b.s.z - P.pos.z));
      this.fireLights.forEach((l, i) => { const fi = lit[i]; if (!fi) { l.intensity = 0; return; } l.position.set(fi.s.x, (fi.s.y || 0) + 0.8, fi.s.z); l.intensity = 26 + Math.sin(this.clock * 13 + i) * 4 + Math.sin(this.clock * 29 + i) * 3; }); }
    // the quarantine line
    if (!this.world.insideBoundary(P.pos.x, P.pos.z)) {
      this.outT += dt;
      if (this.outT > 2 && !this.outWarn) { this.outWarn = true; this.msg('QUARANTINE LINE. A loudspeaker crackles: "TURN BACK OR WE FIRE."', 'bad'); }
      if (this.outT > 9) { this.outT = 6.5; this.audio.play('rifle', P.pos.x + 40, P.pos.z + 40, 1.4); if (Math.random() < 0.7) { P.hurt(28 + Math.random() * 20, 'the quarantine guns'); if (!P.dead) P.injure('deep', Math.random() < 0.5 ? 'torso' : 'legs'); } }
    } else { this.outT = Math.max(0, this.outT - dt); if (this.outT === 0) this.outWarn = false; }
    // sleep bookkeeping
    if (this.sleeping) {
      const hrs = t.day * 24 + t.hour - this.sleepStart;
      this.ui.sleep(true, `${String(Math.floor(t.hour)).padStart(2, '0')}:${String(Math.floor(t.hour % 1 * 60)).padStart(2, '0')}`);
      if (P.fatigue <= 2 || hrs > 11) this.wake('You wake up rested.');
      else if (P.hp < this.sleepHp - 1.5) this.wake('Pain tears you out of sleep!');
      else if (this.zombies.countNear(P.pos.x, P.pos.z, 5) > 0) { P.panic = 80; this.wake('SOMETHING IS IN THE ROOM!'); }
      else if (P.thirst > 85 || P.hunger > 88) this.wake('Hunger and thirst wake you.');
    }
    this.autosaveT -= dt;
    if (this.autosaveT <= 0) { this.autosaveT = 45; this.save(); }
  }

  radioBroadcast(manual) {
    const d = this.time.day;
    this.audio.play('radio');
    if (d >= 9) { this.msg('…static…', 'radio'); return; }
    const i = Math.min(BROADCAST.length - 1, Math.floor(d * 0.7 + (manual ? Math.random() * 1.5 : 0)));
    this.msg('📻 ' + BROADCAST[i], 'radio');
  }

  startHeli() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 7), new THREE.MeshLambertMaterial({ color: 0x4a5a44 })); g.add(body);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 6), body.material); tail.position.set(0, 0.4, -6); g.add(tail);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.1, 0.5), new THREE.MeshLambertMaterial({ color: 0x1a1a1a })); rotor.position.y = 1.6; g.add(rotor);
    this.scene.add(g);
    this.heli = { g, rotor, t: 0, ang: Math.random() * 6.28, snd: 0, nz: 0 };
    this.msg('A helicopter! It is circling low over the district… and everything hears it.', 'bad');
  }

  updateHeli(dt) {
    const h = this.heli, P = this.player;
    h.t += dt; h.ang += dt * 0.32;
    const r = 70 + Math.sin(h.t * 0.2) * 30, x = P.pos.x + Math.cos(h.ang) * r, z = P.pos.z + Math.sin(h.ang) * r;
    const y = h.t < 6 ? lerp(200, 55, h.t / 6) : h.t > 80 ? lerp(55, 300, (h.t - 80) / 10) : 55;
    h.g.position.set(x, y, z); h.g.rotation.y = -h.ang; h.rotor.rotation.y += dt * 30;
    h.snd -= dt; if (h.snd <= 0) { h.snd = 0.85; this.audio.play('chopper', undefined, undefined, clamp(1.3 - y / 200, 0.15, 1)); }
    h.nz -= dt; if (h.nz <= 0 && h.t > 5 && h.t < 80) { h.nz = 2.5; this.noise(x, z, 170, 'alarm'); }
    if (h.t > 90) { this.scene.remove(h.g); this.heli = null; this.state.flags.heliDone = 1; this.msg('The helicopter turns away to the north. It did not see you.', ''); }
  }

  checkLandmark() {
    const P = this.player, lm = this.landmarks.at(P.pos.x, P.pos.z);
    if (lm && this.curLm !== lm.key) {
      this.curLm = lm.key;
      this.ui.banner(lm.name, lm.local);
      this.audio.play('pluck', undefined, undefined, 0.5, 1); setTimeout(() => this.audio.play('pluck', undefined, undefined, 0.5, 1.498), 240); setTimeout(() => this.audio.play('pluck', undefined, undefined, 0.5, 2), 520);
      if (!this.state.visited[lm.key]) { this.state.visited[lm.key] = 1; const n = Object.keys(this.state.visited).length; this.msg(`Discovered: ${lm.name} (${n}/${this.world.meta.landmarks.length})`, 'good'); }
    } else if (!lm) this.curLm = null;
  }

  // ------------------------------------------------------------------ main loop
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (dt <= 0) dt = 0.001;
    this.clock += dt;
    const P = this.player, cam = this.camera;
    if (!this.running) {
      // menu backdrop: slow orbit over the city centre at dusk; while a game loads, over the place being loaded (enterWorld
      // streams it, so the backdrop must not ask for other tiles)
      this.menuAng += dt * 0.035;
      const L = this.loadAt, r = L ? 70 : 150, cx = L ? L.x : 60, cz = L ? L.z : 40;
      const gy = this.world.lastGround ?? 0;
      cam.position.set(cx + Math.cos(this.menuAng) * r, gy + (L ? 38 : 46), cz + Math.sin(this.menuAng) * r);
      cam.lookAt(cx, gy + (L ? 4 : 16), cz);
      if (!L) this.world.update(cam.position.x, cam.position.z, dt);
      this.sky.update(17.4, dt, cam, false);
      this.audio.update(dt, { indoors: false, rain: 0, engine: 0, tension: 0, night: 0, panic: 0, music: this.ui.menu === 'main' || this.ui.menu === 'new' || this.ui.menu === 'dead' ? 1 : 0 });
      this.renderer.autoClear = true; this.world.render(this.scene, cam, this.clock);
      this.input.end();
      return;
    }
    if (!this.paused) {
      let sdt = dt;
      if (this.hitStopT > 0) { this.hitStopT -= dt; sdt = dt * 0.06; }
      this.time.hour += this.gameHours(sdt);
      if (this.time.hour >= 24) { this.time.hour -= 24; this.time.day++; this.newDay(); }
      this.world.update(P.pos.x, P.pos.z, dt);
      this.build.update(dt);                      // before the player: a click in build mode places, not swings
      P.update(sdt);
      this.vehicles.update(sdt);
      if (P.vehicle) P.applyCamera(sdt);
      this.zombies.update(sdt);
      if (this.mp) this.mp.update(dt);
      this.chat.update(dt);
      this.fx.update(sdt);
      this.updateInteract();
      this.updateEvents(dt);
      const indoors = !!P.indoor;
      this.sky.update(this.time.hour, dt, cam, indoors);
      // lights
      const flick = 1 + Math.sin(this.clock * 23) * 0.02;
      this.torch.intensity = P.light === 'flash' ? 150 * flick * clamp(P.flashBat / 15, 0.35, 1) : 0;
      this.candle.intensity = P.light === 'candle' ? 7 + Math.sin(this.clock * 9) * 1.2 + Math.sin(this.clock * 23) * 0.7 : 0;
      this.audio.setListener(P.pos.x, P.pos.z, P.yaw, indoors);
      const car = P.vehicle;
      const nearCar = !car && this.vehicles.near;                    // the nearest running car someone else drives
      this.audio.update(dt, { indoors, rain: this.sky.rain, engine: car && car.on ? car.rpm || 0.15 : nearCar ? nearCar.rpm : 0, engineVol: car ? 1 : nearCar ? nearCar.vol * nearCar.vol : 1, load: car && car.on ? car.load || 0 : 0, skid: car ? car.skid || 0 : 0, tension: clamp(this.zombies.awareCount / 7, 0, 1), night: this.sky.darkness, panic: P.panic, music: P.dead ? 1 : 0.25 });
      this.view.update(sdt, P);
      this.ui.update(dt);
    }
    this.renderer.autoClear = true;
    this.world.render(this.scene, cam, this.clock);
    this.renderer.autoClear = false;
    this.view.render(this.renderer);
    this.input.end();
    if (this.opts.showFps) this.perfHud(now);
    this.slowHint(now);
  }

  // a slow machine: after the first half minute, two 20 s stretches under 22 fps suggest a lower preset (once per visit)
  slowHint(now) {
    const h = this.slowH || (this.slowH = { t0: now + 30000, n: 0, bad: 0 });
    if (h.done || now < h.t0) { if (now < h.t0) h.n = 0; return; }
    if (this.sleeping || document.hidden) { h.t0 = now; h.n = 0; return; }
    h.n++;
    if (now - h.t0 < 20000) return;
    const fps = h.n * 1000 / (now - h.t0); h.t0 = now; h.n = 0;
    h.bad = fps < 22 ? h.bad + 1 : 0;
    if (h.bad < 2) return;
    h.done = true;
    const order = ['verylow', 'low', 'medium', 'high', 'ultra'], i = order.indexOf(this.opts.preset), lower = i > 0 ? order[i - 1] : this.opts.preset === 'custom' ? 'low' : null;
    if (lower) this.msg(`The game runs slowly here (${fps.toFixed(0)} fps). Esc → Settings → Quality preset "${{ verylow: 'Very low', low: 'Low', medium: 'Medium', high: 'High' }[lower]}" should help.`, 'warn');
  }

  // the FPS / ping counter (settings): frames per second over half a second, the worst frame, the round trip to the server
  perfHud(now) {
    const h = this.perfH || (this.perfH = { t0: now, n: 0, worst: 0, el: document.getElementById('perf') });
    h.n++; h.worst = Math.max(h.worst, now - (h.prev || now)); h.prev = now;
    if (this.mp && this.mp.ready && now - (h.pingAt || 0) > 2000) { h.pingAt = now; this.mp.send({ t: 'ping', c: Math.round(now) }); }
    if (now - h.t0 < 500 || !h.el) return;
    const fps = h.n * 1000 / (now - h.t0), ping = this.mp && this.mp.ping != null ? Math.round(this.mp.ping) + ' ms' : '–';
    h.el.textContent = `${fps.toFixed(0)} fps · ${h.worst.toFixed(0)} ms worst · ping ${ping}`;
    h.t0 = now; h.n = 0; h.worst = 0;
  }

  newDay() {
    this.msg(`Day ${this.time.day + 1}.`, '');
  }
}

const game = new Game();
game.init().catch((e) => { console.error(e); document.getElementById('load-t').textContent = 'Failed to start: ' + e.message; });
void putInto;
