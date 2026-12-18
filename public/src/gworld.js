// The game's world, built on the city (public/src/w/, public/src/kit/). It gives the game systems (player, zombies, vehicles, UI, items)
// collision, gameplay records and heights (floors, stairs, basements, the terrain relief); doors, windows and barricades are
// shown at once and sent to the server, whose states (tile states, events) are the truth.
//
//   col            Collision with a vertical range per segment (walls of other floors do not block)
//   nearTiles      tiles with gameplay data: nd.doors / nd.wins / nd.buildings / nd.zout / nd.zin / nd.cars, furn, base
//   floorAt(x, z, y)  walkable height under a body whose feet are at y (floors, stair flights, entrance steps, terrain)
//   pick, buildingAt, inWater, streetAt, insideBoundary, setDoorOpen, setWindow, setBars, persistDoor, persistWin
import * as THREE from 'three';
import { TILE, pointInPoly, distToSeg, hash2 } from './util.js';
import { Collision, SEG } from './collide.js';
import { Mats } from './w/mats.js';
import { World as City } from './w/world.js';
import { Env, U } from './w/env.js';
import { Precip } from './w/precip.js';
import { Post } from './w/post.js';
import { Power } from './w/power.js';
import { LightPool } from './w/lights.js';
import { deriveGame, doorBlocks, wicketFree } from './gamedata.js';

const OPEN = 1.62;                       // radians a door leaf swings open
const STEP_UP = 0.55;                    // highest step a body walks up without climbing
// a floor below the terrain inside a building (a basement, a metro entrance's stair or underpass) is taken only within this
// drop of the feet: stairs lead down to it a step at a time, while the street over an underpass stays the street (server: basementDrop)
const BASEMENT_DROP = 1.2;
const CLIMB_HEAD = 0.9, CLIMB_BODY = 1.8;  // room a climber needs over a wall top, and to stand up where they land (climbRoom)

// ------------------------------------------------------------------------------------------------ height surfaces (16 m hash)
// cut half-planes of a surface (ax, az, c): inside where ax * dx + az * dz <= c, offsets from its centre (mapdata.go Surf.inCut)
const inCut = (C, dx, dz) => { for (let i = 0; i + 2 < C.length; i += 3) if (C[i] * dx + C[i + 1] * dz > C[i + 2]) return false; return true; };
class Surfaces {
  constructor() { this.cells = new Map(); }
  key(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
  add(s) {
    const r = Math.hypot(s.hx, s.hz) + 0.1; s.cells = [];
    for (let cz = Math.floor((s.cz - r) / 16); cz <= Math.floor((s.cz + r) / 16); cz++) for (let cx = Math.floor((s.cx - r) / 16); cx <= Math.floor((s.cx + r) / 16); cx++) {
      const k = this.key(cx, cz); let a = this.cells.get(k); if (!a) { a = []; this.cells.set(k, a); } a.push(s); s.cells.push(k);
    }
  }
  remove(s) { for (const k of s.cells || []) { const a = this.cells.get(k); if (!a) continue; const i = a.indexOf(s); if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); } if (!a.length) this.cells.delete(k); } s.cells = null; }
  // highest surface at (x, z) that is at most `up` above y
  top(x, z, y, up) {
    const a = this.cells.get(this.key(Math.floor(x / 16), Math.floor(z / 16))); let best = -1e9;
    if (a) for (const s of a) {
      const dx = x - s.cx, dz = z - s.cz, lx = dx * s.ux + dz * s.uz, lz = -dx * s.uz + dz * s.ux;
      if (Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue;
      if (s.cut && !inCut(s.cut, dx, dz)) continue;                // a hip roof's face: only where it is the roof
      const h = s.y + dx * s.gx + dz * s.gz; if (h <= y + up && h > best) best = h;
    }
    return best;
  }
}

// Tops of furniture and bins low enough to climb onto (GameWorld.standAt): a rectangle over the collision capsule at its top
// height. Taller pieces (wardrobes, shelves, bins) have none: up to 1.15 m a zombie on the floor can still bite (the server's
// bite reach is 1.2 m of height, server/game/zombies.go)
const FURN_TOP = 1.15;
function furnTop(sg) {
  if (sg.type !== SEG.FURN || sg.y1 - sg.y0 > FURN_TOP) return null;
  const ex = sg.x1 - sg.x0, ez = sg.z1 - sg.z0, L = Math.hypot(ex, ez), ux = L > 1e-4 ? ex / L : 1, uz = L > 1e-4 ? ez / L : 0;
  return { cx: (sg.x0 + sg.x1) / 2, cz: (sg.z0 + sg.z1) / 2, ux, uz, hx: L / 2 + sg.r + 0.04, hz: sg.r + 0.04, y: sg.y1, gx: 0, gz: 0, seg: sg };
}

// ------------------------------------------------------------------------------------------------ sky / lighting adapter
// The game's old Sky interface (update, setWeather, weather, rain, darkness, sun) on the new environment + post stack.
export class EnvSky {
  constructor(game, gw) {
    this.game = game; this.gw = gw; this.weather = 'clear'; this.rain = 0; this.snowFall = 0; this.cloud = 0; this.darkness = 0; this.lastH = -99; this.lastW = null;
    this.env = new Env(game.renderer, game.scene, gw.post);
    this.precip = new Precip(game.scene);
    this.sun = this.env.sun || { shadow: { mapSize: { set() {} }, map: null } };
  }
  setWeather(w) { this.weather = w; }
  update(hour, dt, cam, indoors) {
    const w = this.weather === 'rain' || this.weather === 'fog' || this.weather === 'snow' ? this.weather : 'clear';
    if (Math.abs(hour - this.lastH) > 0.02 || w !== this.lastW) {
      this.lastH = hour; this.lastW = w; this.env.set(hour, w); this.gw.mats.setEmissive(this.env.C.windows, this.env.C.lamps);
    }
    this.rain += ((w === 'rain' ? 1 : 0) - this.rain) * Math.min(1, dt * 0.3); this.snowFall += ((w === 'snow' ? 1 : 0) - this.snowFall) * Math.min(1, dt * 0.3); this.cloud += ((this.weather === 'clear' ? 0.2 : 0.8) - this.cloud) * Math.min(1, dt * 0.3);
    const sunUp = hour > 6.5 && hour < 19.5; this.darkness = sunUp ? 0 : hour > 21 || hour < 5 ? 1 : 0.6;
    this.env.update(cam, this.game.clock, this.gw.lastGround ?? 0, this.game.powerOn && this.game.powerOn(cam.position.x, cam.position.z) ? 1 : 0);
    // lying snow: the server's depth (cm; ?snow=cm offline) -> cover 0..1, a full cover from about 6 cm, eased in and out
    const E = this.game.env, cm = E && E.snow != null ? E.snow : Number((this.game.q && this.game.q.get('snow')) || 0);
    U.uSnowCover.value += (Math.min(1, Math.max(0, cm / 6)) - U.uSnowCover.value) * Math.min(1, dt * 0.5);
    U.uFrost.value = E && E.frost != null ? E.frost : Number((this.game.q && this.game.q.get('frost')) || 0);   // minutes of snowfall: windows ice over
    // rain / snow drops (w/precip.js): off underground (metro, road tunnels); dimmer at night
    const under = cam.position.y < (this.gw.lastGround ?? -1e9) - 2.5, fall = Math.max(this.rain, this.snowFall);
    this.precip.update(dt, cam, fall, this.snowFall > this.rain, 1 - this.darkness * 0.8, under, () => this.roofSource(), this.roofKey());
  }
}

// changes when a near tile (its buildings) or a player's build comes or goes: the roof map is redrawn at once
EnvSky.prototype.roofKey = function () {
  let k = 0; for (const t of this.gw.nearTiles) k = (k * 31 + (t.nd ? t.nd.buildings.length + 1 : 0) + (t.D ? 5 : 0) + t.tx * 7 + t.tz * 13) | 0;
  const B = this.game.build; if (B) for (const tm of B.tiles.values()) k = (k * 31 + tm.size) | 0;
  return k;
};

// what shelters from rain and snow round the camera: city buildings of the near tiles and the decks (floors, roofs) players built
EnvSky.prototype.roofSource = function () {
  const buildings = [], decks = [];
  for (const t of this.gw.nearTiles) if (t.nd) for (const b of t.nd.buildings) if (b.top !== undefined && b.cx !== undefined) buildings.push(b);
  const B = this.game.build;
  if (B) for (const tm of B.tiles.values()) for (const r of tm.values()) { const p = r.p; if (p && /^(floor|roof)/.test(p.k)) decks.push({ x: p.x, z: p.z, ux: p.ux, uz: p.uz, h: (p.k === 'roof2' ? 2 : p.k === 'roof3' ? 3 : 1) * 0.75 + 0.01, y: p.y }); }
  // the roofs of the elevated metro stations: their rooms above the ground (gamedata spaces with e, fam_metro.js)
  const rects = [];
  for (const t of this.gw.nearTiles) { const S = t.D && t.D.spaces; if (S) for (const sp of S) if (sp.e && !sp.fl) {
    const am = (sp.a0 + sp.a1) / 2, lm = (sp.l0 + sp.l1) / 2;
    rects.push({ x: sp.x + sp.ux * am - sp.uz * lm, z: sp.z + sp.uz * am + sp.ux * lm, ux: sp.ux, uz: sp.uz, hx: (sp.a1 - sp.a0) / 2, hz: (sp.l1 - sp.l0) / 2, y: Math.max(...sp.c) }); } }
  return { buildings, decks, rects };
};

export class GameWorld {
  constructor(game) {
    this.game = game; this.scene = game.scene; this.col = new Collision(); this.surf = new Surfaces(); this.fsurf = new Surfaces();   // fsurf: furniture tops (standAt)
    this.gtiles = new Map(); this.nearTiles = []; this.animDoors = []; this.planksDirty = true; this.loadedBase = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }
  // tile rings the city is drawn to: the player's view setting, but no farther than the server's view distance (metres)
  ringsFor(view) { const mine = Math.max(1, Math.min(5, this.game.opts.rings || 2)); return view ? Math.min(mine, Math.max(1, Math.ceil(view / 256))) : mine; }
  // the post stack at the render scale of the settings (again after a resize or a change of scale, samples or AO)
  makePost() {
    const g = this.game, k = (g.renderer.gfx && g.renderer.gfx.scale) || 1;
    if (this.post) this.post.dispose();
    this.post = new Post(g.renderer, Math.max(64, Math.round(innerWidth * k)), Math.max(64, Math.round(innerHeight * k)));
    if (g.sky && g.sky.env) { g.sky.env.post = this.post; g.sky.env.apply(); }
  }
  async init() {
    const g = this.game;
    this.mats = new Mats(g.renderer);
    this.makePost();
    this.city = new City(this.scene, this.mats, { rings: this.ringsFor(g.env && g.env.view) });     // view distance setting 5 -> 2 rings (5 x 5 tiles, ~500 m); draw calls grow fast with more
    this.city.physics = true;                                       // the worker adds gameplay records (walls, floors, stairs, spawns)
    this.meta = await this.city.init();
    this.boundary = this.meta.boundary;
    const pm = g.env && g.env.power;                                  // multiplayer: the server's grid settings
    this.power = new Power(this.meta.districts || ['Outskirts'], pm ? pm.seed || 1 : (g.state && g.state.seed) || 1, pm || {}); this.city.power = this.power;
    this.pool = new LightPool(this.scene, g.opts.lights || 8);
    this.city.onGameTile = (t, data, parts) => this.applyGame(t, data, parts);   // steps, run by the city (World.arrive)
    this.city.precompile = this.city.merge.precompile = this.city.inst.precompile = (obj) => this.prewarm(obj);   // a tile's new kit (and merged chunks) compile in the background before they are shown
    this.city.onDropTile = (t) => this.dropGame(t.tx + '_' + t.tz);
    // barricade planks (one pool for doors and windows)
    this.planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.17, 0.045), new THREE.MeshStandardMaterial({ color: 0x9a7650, roughness: 0.85 }), 600);
    this.planks.count = 0; this.planks.frustumCulled = false; this.planks.castShadow = true; this.scene.add(this.planks);
    addEventListener('resize', () => this.makePost());
  }
  get queue() { return this.city.queue; }
  get results() { return this.city.jobs; }                         // tiles back from the workers, not all in place yet
  render(scene, cam, t) { this.post.render(scene, cam, t); }
  // Compile the shaders an object (by default the whole scene, hidden meshes too) will need, in the background
  // (KHR_parallel_shader_compile) and for the target the scene is drawn into, so the first frame that draws them does not wait
  // for the driver. On Windows every shader is translated for D3D11 and a lit body or leaf shader took 0.5 - 4.5 s: the game
  // froze when the first zombie came near or a tile with a new material came into view.
  prewarm(obj = this.scene) {
    const r = this.game.renderer, prev = r.getRenderTarget();
    // compileAsync resolves when each material's current program is ready, but a material drawn in two variants (plain and
    // instanced) has only one current program: the frame may draw the other first. So: until no program is still compiling.
    const settled = () => new Promise((res) => { const t0 = performance.now(); const poll = () => { const P = r.info.programs || []; if (P.every((p) => !p.isReady || p.isReady()) || performance.now() - t0 > 10000) res(); else setTimeout(poll, 10); }; poll(); });
    // compile (not compileAsync): the compile starts in the background either way and `settled` waits for it; compileAsync's own
    // poll throws (an uncaught "reading 'isReady'") when the WebGL context was lost and restored meanwhile
    try { r.setRenderTarget(this.post.sceneRT); r.compile(obj, this.game.camera, this.scene); return settled(); }
    catch (e) { console.warn('prewarm', e); return Promise.resolve(); }
    finally { r.setRenderTarget(prev); }
  }

  // ---------------------------------------------------------------------------------------------- streaming
  update(px, pz, dt, force) {
    const cam = this.game.camera.position; this.px = px; this.pz = pz;
    this.city.budget = force ? Infinity : 5;                          // while a game loads, arrived tiles go in at once
    this.city.update({ x: px, y: cam.y, z: pz });
    const gy = this.city.ground(px, pz); if (gy !== null) this.lastGround = gy;
    // door swings
    if (this.animDoors.length) this.city.inst.batch(() => { for (let i = this.animDoors.length - 1; i >= 0; i--) {
      const a = this.animDoors[i], d = a.t.nd && a.t.nd.doors[a.i]; if (!d) { this.animDoors.splice(i, 1); continue; }
      const target = d.open ? 1 : 0; d.sw += Math.sign(target - d.sw) * dt * 4.5;
      if ((target === 1 && d.sw >= 1) || (target === 0 && d.sw <= 0)) { d.sw = target; this.animDoors.splice(i, 1); }
      this.showDoor(a.t, d);
    } });
    if (this.planksDirty) this.rebuildPlanks();
    // power and real lights follow the game clock
    const g = this.game, td = g.time.day + g.time.hour / 24, sec = g.clock;
    this.mats.setPower((tag) => (tag === 'g' ? 1 : this.power.level(+tag, td) * this.power.flicker(+tag, td, sec)));
    if (g.sky && g.sky.env) this.pool.update(this.city, cam, (di, x, z) => (di < 0 ? 1 : this.power.at(di, x, z, td)), (di) => (di < 0 ? 1 : this.power.flicker(di, td, sec)), Math.min(1, g.sky.env.C.lamps || 0), dt);
  }
  ready(px, pz) {
    const tx = Math.floor(px / TILE), tz = Math.floor(pz / TILE);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const k = (tx + dx) + '_' + (tz + dz); if (!this.city.have.has(k)) continue;
      const t = this.city.tiles.get(k); if (!t || t.state !== 'ready') return false;
    }
    return this.gtiles.has(tx + '_' + tz) && this.city.ground(px, pz) !== null;
  }
  // share (0..1) of what ready() waits for: the 3 x 3 tiles built and the player's own tile with its game data
  readyShare(px, pz) {
    const tx = Math.floor(px / TILE), tz = Math.floor(pz / TILE); let n = 1, ok = this.gtiles.has(tx + '_' + tz) ? 1 : 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const k = (tx + dx) + '_' + (tz + dz); if (!this.city.have.has(k)) continue;
      n++; const t = this.city.tiles.get(k); if (t && t.state === 'ready') ok++;
    }
    return ok / n;
  }
  dropNear(gt) { this.dropGame(gt.key); }

  // ---------------------------------------------------------------------------------------------- tile gameplay data
  // in steps (a generator: World.arrive runs one step per call): the records are derived and the collision made first; the step
  // after `yield 'swap'` runs together with the kit swap and replaces the old collision, doors and windows at once; door poses
  // and the tile's cars come after
  *applyGame(ct, G, parts) {
    const key = ct.tx + '_' + ct.tz, g = this.game; let D = null;
    if (G && ct.heights) {
      // kit-only rebuilds do not resend the outdoor records: keep them from the first build
      if (G.zout) ct.outdoor = { zout: G.zout, cars: G.cars, water: G.water, pop: G.pop, bins: G.bins, cols: G.cols, streets: G.streets }; else if (ct.outdoor) G = { ...G, ...ct.outdoor };
      D = deriveGame(G, parts || ct.parts || { leaves: [], windows: [], switches: [] }, ct.tx, ct.tz, ct.heights, g.state.seed, this.boundary);
    }
    yield;
    // the collision segments are made a step ahead and only registered at the swap (a piece knocked down meanwhile goes again in
    // build.afterGame below)
    const col = this.col, saved0 = g.state.tiles[key] || {}, pre = [];
    const removed = new Set(Object.keys(saved0.p || {}).filter((k) => saved0.p[k] === 0));        // wall pieces knocked down (saved edits)
    const gt = { key, world2: true, tx: ct.tx, tz: ct.tz, ct, near: true, segs: [], surfs: [], fsurfs: [], doorSeg: [], winSeg: [], signs: [] };
    const make = (o) => { const sg = col.make(o.x0, o.z0, o.x1, o.z1, o.type, o.ref); sg.y0 = o.y0; sg.y1 = o.y1; sg.block = o.block; sg.r = o.r; sg.pid = o.pid; sg.tile = gt; return sg; };
    let nseg = 0;                                                    // a big tile's segments over a few steps (one took 40 ms)
    if (D) for (const o of D.segs) if (!(o.pid && removed.has(o.pid))) { const sg = make(o), top = furnTop(sg); pre.push(sg); if (top) { sg.top = top; gt.fsurfs.push(top); } if (++nseg % 2000 === 0) yield; }
    yield 'swap';                                                    // World.arrive: the next step swaps the kit too
    this.dropGame(key, true);
    if (!D) return;
    const saved = g.state.tiles[key] || {};                          // door and window states may have come meanwhile
    const addSeg = (o) => { if (o.pid && removed.has(o.pid)) return null; const sg = make(o); col.add(sg); gt.segs.push(sg); return sg; };
    for (const sg of pre) { col.add(sg); gt.segs.push(sg); }
    for (const s of gt.fsurfs) this.fsurf.add(s);
    for (const s of D.surfs) this.addSurf(gt, s);
    // doors / windows: saved states by id, then their own collision segments
    D.doors.forEach((d, i) => {
      d.open = 0; d.sw = 0; d.swing = 1; d.bars = d.bars0 || 0; d.broken = false;   // bars0: a barricaded home's planks (gamedata.js)
      const sv = saved.d && saved.d[d.id]; if (sv) { d.open = sv[0]; d.locked = sv[1]; d.hp = sv[2]; d.bars = sv[3]; d.broken = !!sv[4]; }
      d.sw = d.open ? 1 : 0;
      gt.doorSeg[i] = addSeg({ x0: d.sx, z0: d.sz, x1: d.ex, z1: d.ez, y0: d.y, y1: d.y + 2.2, type: SEG.DOOR, ref: i, block: doorBlocks(d, D.doors) ? 7 : 0, r: 0.07 });   // sx, sz: a gate leaf's segment starts past its wicket
    });
    D.wins.forEach((w, i) => {
      w.state = w.broken ? 2 : 0; w.bars = w.bars0 || 0;
      const sv = saved.w && saved.w[w.id]; if (sv) { w.state = sv[0]; w.bars = sv[1]; }
      const c = w.nz, s = w.nx;
      gt.winSeg[i] = addSeg({ x0: w.x - c * w.w / 2, z0: w.z + s * w.w / 2, x1: w.x + c * w.w / 2, z1: w.z - s * w.w / 2, y0: w.y0 - 1.2, y1: w.y1, type: SEG.WINDOW, ref: i, block: 1 | (w.bars >= 2 ? 2 : 0), r: 0.13 });
    });
    gt.nd = { doors: D.doors, wins: D.wins, buildings: D.buildings, zout: D.zout, zin: D.zin, cars: D.cars, streets: D.streets, switches: D.switches, links: D.links || [] };
    if (removed.size) this.city.hidePieces(key, removed);
    gt.D = D; gt.furn = D.furn; gt.base = { pop: D.pop, water: D.water, bins: [], fuel: [], signs: [], cols: [] };
    // doors not in the pose the new kit draws them in (open, broken) at once, every door a step later (one sort of the instance
    // chunk, not one per door)
    const off = (d) => d.sw || d.broken || (d.parent >= 0 && D.doors[d.parent].broken);
    if (D.doors.some(off)) this.city.inst.batch(() => { for (const d of D.doors) if (off(d)) this.showDoor(gt, d); });
    // windows the player broke earlier: make the new kit draw them broken
    let rebuild = false;
    for (const w of D.wins) if (w.state >= 2 && !w.rec.broken) { const [bid, ...rest] = w.id.split(':'), st = this.city.tileState(key); (st.windows[bid] || (st.windows[bid] = {}))[rest.join(':')] = { broken: true, cleared: w.state === 3 }; rebuild = true; }
    this.gtiles.set(key, gt); this.nearTiles.push(gt); this.loadedBase++; this.planksDirty = true;
    if (g.landmarks) g.landmarks.showWall(gt, D.qwall);                // the quarantine line, on this tile's terrain
    if (rebuild) this.city.rebuildTile(key);
    if (g.build) g.build.afterGame(gt);                              // pieces players took away (public/src/build.js)
    yield; if (this.gtiles.get(key) !== gt) return;                  // dropped meanwhile
    this.city.inst.batch(() => { for (const d of D.doors) this.showDoor(gt, d); });
    yield; if (this.gtiles.get(key) !== gt) return;
    if (!ct.gameSeen) { ct.gameSeen = true; const S = g.onTileNear(gt); if (S && S.next) for (let r = S.next(); !r.done; r = S.next()) { yield; if (this.gtiles.get(key) !== gt) return; } }
  }
  addSurf(gt, s) { this.surf.add(s); gt.surfs.push(s); }
  // Knock a wall piece down: its triangles vanish, its collision goes, zombie paths of that building are recomputed. Saved as an
  // edit (state.tiles[key].p[pieceId] = 0), applied again whenever the tile loads. Returns false if there is no such piece.
  removePiece(t, pid, fromServer) {
    const segs = t.segs.filter((s) => s.pid === pid); if (!segs.length) return false;
    for (const s of segs) { this.col.remove(s); t.segs.splice(t.segs.indexOf(s), 1); if (s.top) { this.fsurf.remove(s.top); t.fsurfs.splice(t.fsurfs.indexOf(s.top), 1); } }
    this.city.hidePieces(t.key, [pid]);
    const bid = pid.split(':')[0]; for (const b of t.nd.buildings) if (b.id === bid) b.nav = null;
    const s = this.saveSlot(t); (s.p || (s.p = {}))[pid] = 0; return true;
  }
  dropGame(key, keepSpawned) {
    const gt = this.gtiles.get(key); if (!gt) return;
    if (!keepSpawned) { this.game.onTileFar(gt); if (gt.ct) gt.ct.gameSeen = false; }
    for (const s of gt.segs) this.col.remove(s); for (const s of gt.surfs) this.surf.remove(s); for (const s of gt.fsurfs || []) this.fsurf.remove(s);
    if (this.game.landmarks) this.game.landmarks.dropWall(key);
    this.gtiles.delete(key); const i = this.nearTiles.indexOf(gt); if (i >= 0) this.nearTiles.splice(i, 1); this.planksDirty = true;
  }

  // ---------------------------------------------------------------------------------------------- heights
  // walkable height under feet at y (null y: the highest ground-level surface, used for spawning)
  floorAt(x, z, y = null) {
    const terr = this.city.ground(x, z); if (terr === null && y === null) return null;   // not loaded yet
    const yy = y === null ? terr + 0.3 : y;
    const best = this.surf.top(x, z, yy, STEP_UP);
    if (best > -1e8 && (terr === null || best >= terr - 0.05 || terr > yy + STEP_UP)) return best;
    if (best > -1e8 && yy - best <= BASEMENT_DROP && this.buildingAt(x, z)) return best;   // below the terrain inside a building: a basement
    if (best > -1e8 && this.inHole(x, z)) return best;               // an opening in the terrain (a stairwell, a metro entrance pit): the floor below
    return terr ?? (best > -1e8 ? best : null);                       // nothing loaded here yet: unknown, not 0
  }
  // in a hole of the terrain (gamedata.js holes: stair openings, metro entrance pits): no ground there, only the floors below it
  inHole(x, z) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const gt = this.gtiles.get((tx + dx) + '_' + (tz + dz)), H = gt && gt.D && gt.D.holes; if (!H) continue;
      for (let i = 0; i + 5 < H.length; i += 6) { const ex = x - H[i], ez = z - H[i + 1]; if (Math.abs(ex * H[i + 2] + ez * H[i + 3]) < H[i + 4] && Math.abs(-ex * H[i + 3] + ez * H[i + 2]) < H[i + 5]) return true; }
    }
    return false;
  }
  // where the player stands at y: the floor, or the top of a piece of furniture under the feet (in reach of a step, so a jump or
  // a climb gets there first; walking into it, its collision stops the body before the feet are over it)
  standAt(x, z, y = null) {
    const f = this.floorAt(x, z, y); if (f === null || y === null) return f;
    const t = this.fsurf.top(x, z, y, STEP_UP); return t > f ? t : f;
  }
  // Room to climb over a wall (player.js tryVault; the server's Map.ClimbRoom, server/game/climb.go, is the same rule): from feet
  // at (x0, z0, y) over a wall whose top is at `top`, crossed at (hx, hz), onto the floor fy at (x1, z1). The body needs room to
  // stand where it lands and about a crouched body's height over the wall top: no wall going on above it (the storey above, a
  // taller pier), no floor slab over the wall or the landing, and no room on either side whose ceiling (the slab or the roof
  // resting on the wall) is that low. So a house wall never leads into its roof or under the next floor.
  climbRoom(x0, z0, y, hx, hz, top, x1, z1, fy) {
    if (!this.col.free(x1, z1, 0.28, fy)) return false;
    const hi = top + CLIMB_HEAD, segs = this.col.query(hx - 0.8, hz - 0.8, hx + 0.8, hz + 0.8);
    for (const s of segs) {
      if (!(s.block & 1) || s.type === SEG.FURN || s.type === SEG.CAR || s.y1 <= top + 0.15 || s.y0 >= hi) continue;
      const ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez, t = l2 > 0 ? Math.max(0, Math.min(1, ((hx - s.x0) * ex + (hz - s.z0) * ez) / l2)) : 0;
      if (Math.hypot(hx - s.x0 - ex * t, hz - s.z0 - ez * t) < 0.1 + s.r) return false;
    }
    if (this.surf.top(hx, hz, hi, 0) > top - 0.05 || this.surf.top(x1, z1, Math.max(fy + CLIMB_BODY, hi), 0) > fy + 0.1) return false;
    if (this.ceilingAt(x1, z1, fy) < Math.max(fy + CLIMB_BODY, hi)) return false;
    return this.ceilingAt(x0, z0, this.floorAt(x0, z0, y)) >= hi;
  }
  // the ceiling over a building's floor at height f (its storey's top: the next slab or the roof); Infinity off a building's floor
  // and on an open roof (a top level lower than a room: parapets and railings round a flat roof)
  ceilingAt(x, z, f) {
    const b = f == null ? null : this.buildingAt(x, z); if (!b || Math.abs(this.surf.top(x, z, f + 0.05, 0) - f) > 0.06) return Infinity;
    for (const [ly, lh] of b.levels) if (Math.abs(ly - f) < 0.06) return lh < 2 ? Infinity : ly + lh;
    return Infinity;
  }

  // ---------------------------------------------------------------------------------------------- doors / windows
  showDoor(gt, d) {
    const ct = gt.ct; if (!ct || !ct.inst) return;
    const a = ct.inst[d.leaf.name];
    if (d.wk >= 0) this.showDoor(gt, gt.nd.doors[d.wk]);                // the wicket hides / shows with its leaf (the swing carries it)
    if (d.broken || (d.parent >= 0 && gt.nd.doors[d.parent].broken)) { if (a) { if (a[d.leaf.idx * 8 + 4] > 0.001) d.leafS = a[d.leaf.idx * 8 + 4]; a[d.leaf.idx * 8 + 4] = 0.0001; this.city.inst.refresh(gt.key, [d.leaf.name]); } return; }
    if (a && a[d.leaf.idx * 8 + 4] < 0.001) { a[d.leaf.idx * 8 + 4] = d.leafS || 1; this.city.inst.refresh(gt.key, [d.leaf.name]); }   // a door hung again
    this.city.swingLeaf(ct, d.leaf, d.sw * OPEN);
  }
  // the copy of the server's tile state (game.state.tiles): applied again when the tile loads again
  saveSlot(t) { return this.game.state.tiles[t.key] || (this.game.state.tiles[t.key] = {}); }
  persistDoor(t, i) { const d = t.nd.doors[i], s = this.saveSlot(t); (s.d || (s.d = {}))[d.id] = [d.open ? 1 : 0, d.locked ? 1 : 0, Math.round(d.hp), d.bars, d.broken ? 1 : 0]; }
  persistWin(t, i) { const w = t.nd.wins[i], s = this.saveSlot(t); (s.w || (s.w = {}))[w.id] = [w.state, w.bars]; }
  // a door's segment and its wicket's follow its state (gamedata.js doorBlocks; the server does the same)
  doorSegs(t, i) {
    const D = t.nd.doors, d = D[i];
    for (const k of [i, d.wk]) if (k >= 0 && t.doorSeg[k]) t.doorSeg[k].block = doorBlocks(D[k], D) ? 7 : 0;
  }
  setDoorOpen(t, i, open) {
    const d = t.nd.doors[i]; if (d.broken || d.open === (open ? 1 : 0) || !wicketFree(d, t.nd.doors)) return;
    d.open = open ? 1 : 0; this.doorSegs(t, i);
    if (!this.animDoors.some((a) => a.t === t && a.i === i)) this.animDoors.push({ t, i });
    this.persistDoor(t, i);
    this.game.mp.door(t, i, !!open);                                // shown at once, confirmed (or undone) by the server
  }
  // ---- states from the server (server/gamenet.go events and tile states)
  applyDoorState(t, i, s) {
    const d = t.nd.doors[i], [open, locked, hp, bars, broken] = s;
    d.locked = locked; d.hp = hp;
    if (broken && !d.broken) { d.broken = true; d.open = 1; d.bars = 0; this.showDoor(t, d); }
    else if (!broken && d.broken) { d.broken = false; d.open = open; d.sw = open; this.showDoor(t, d); }   // a door hung in a broken doorway
    else if (!broken && (d.open ? 1 : 0) !== open) { d.open = open; if (!this.animDoors.some((a) => a.t === t && a.i === i)) this.animDoors.push({ t, i }); }
    if (d.bars !== bars) { d.bars = bars; d.barHp = bars * 70; this.planksDirty = true; }
    this.doorSegs(t, i);
    this.persistDoor(t, i);
  }
  applyWinState(t, i, s) {
    const w = t.nd.wins[i], [state, bars] = s;
    if (w.state !== state) { if (state >= 2) this.setWindow(t, i, state, true); else { w.state = state; this.persistWin(t, i); } }
    if (this.game.onWinState) this.game.onWinState(t, i);                // a pending try to open it learns the server's answer
    if (w.bars !== bars) { w.bars = bars; w.barHp = bars * 70; if (t.winSeg[i]) t.winSeg[i].block = 1 | (bars >= 2 ? 2 : 0); this.planksDirty = true; this.persistWin(t, i); }
  }
  applyTileState(t, st) {
    const D = st.d || {}, Wn = st.w || {}, Pc = st.p || {};
    t.nd.doors.forEach((d, i) => { if (D[d.id]) this.applyDoorState(t, i, D[d.id]); });
    t.nd.wins.forEach((w, i) => { if (Wn[w.id]) this.applyWinState(t, i, Wn[w.id]); });
    for (const pid in Pc) if (Pc[pid] === 0) this.removePiece(t, pid, true);
  }
  setWindow(t, i, state, fromServer) {
    // states: 0 closed, 1 open, 2 broken (shards in the frame), 3 broken with the glass cleared out
    const w = t.nd.wins[i]; if (w.state === state || (w.state === 3 && state === 2)) return; w.state = state; this.persistWin(t, i);
    if (!fromServer) this.game.mp.win(t, i, state);
    if (state >= 2) { const [bid, ...rest] = w.id.split(':'), st = this.city.tileState(t.key); (st.windows[bid] || (st.windows[bid] = {}))[rest.join(':')] = { broken: true, cleared: state === 3 }; this.city.rebuildTile(t.key); }
  }
  setBars(t, kind, i, bars) {
    const o = kind === 'door' ? t.nd.doors[i] : t.nd.wins[i]; if (o.bars !== bars) this.game.mp.bars(t, kind, i, bars); o.bars = bars; o.barHp = bars * 70;
    if (kind === 'win') { if (t.winSeg[i]) t.winSeg[i].block = 1 | (bars >= 2 ? 2 : 0); this.persistWin(t, i); } else { this.doorSegs(t, i); this.persistDoor(t, i); }
    this.planksDirty = true;
  }
  rebuildPlanks() {
    this.planksDirty = false; let n = 0;
    const put = (x, z, nx, nz, w, ys, seed, out) => {
      for (let k = 0; k < ys.length && n < 600; k++) {
        this._e.set(0, Math.atan2(nx, nz), ((hash2(seed, k) % 100) / 100 - 0.5) * 0.14); this._q.setFromEuler(this._e);
        this._p.set(x + nx * out, ys[k], z + nz * out); this._s.set(w + 0.5, 1, 1); this._m.compose(this._p, this._q, this._s); this.planks.setMatrixAt(n++, this._m);
      }
    };
    for (const t of this.nearTiles) {
      t.nd.wins.forEach((w, i) => { if (w.bars > 0) { const ys = []; for (let k = 0; k < w.bars; k++) ys.push(w.y0 + (k + 0.5) * (w.y1 - w.y0) / 4); put(w.x, w.z, w.nx, w.nz, w.w, ys, i * 13, 0.1); } });
      t.nd.doors.forEach((d, i) => { if (d.bars > 0 && !d.broken) { const ys = []; for (let k = 0; k < d.bars; k++) ys.push(d.y + 0.5 + k * 0.45); put(d.cx, d.cz, d.nx, d.nz, d.w, ys, i * 17 + 5, -0.16); } });
    }
    this.planks.count = n; this.planks.instanceMatrix.needsUpdate = true;
  }
  // light switches (new): flip a room's light through the city's tile state
  toggleSwitch(t, sw) {
    const [bid, ...rest] = sw.id.split(':'), st = this.city.tileState(t.key); sw.on = !sw.on;
    (st.rooms[bid] || (st.rooms[bid] = {}))[rest.join(':')] = sw.on; this.city.rebuildTile(t.key);
    const s = this.saveSlot(t); (s.rooms || (s.rooms = {}))[sw.id] = sw.on;
  }

  // ---------------------------------------------------------------------------------------------- queries
  nearTileAt(x, z) { return this.gtiles.get(Math.floor(x / TILE) + '_' + Math.floor(z / TILE)) || null; }
  buildingAt(x, z) {
    for (const t of this.nearTiles) {
      if (x < t.tx * TILE - 120 || x > (t.tx + 1) * TILE + 120 || z < t.tz * TILE - 120 || z > (t.tz + 1) * TILE + 120) continue;
      const B = t.nd.buildings;
      for (let i = 0; i < B.length; i++) {
        const b = B[i]; if (x < b.minx || x > b.maxx || z < b.minz || z > b.maxz) continue;
        const dx = x - b.cx, dz = z - b.cz, lx = dx * b.ux + dz * b.uz + b.nx * 0.75, lz = -dx * b.uz + dz * b.ux + b.nz * 0.75, ci = Math.floor(lx / 1.5), cj = Math.floor(lz / 1.5);
        if (ci >= 0 && cj >= 0 && ci < b.nx && cj < b.nz && b.mask[ci + cj * b.nx]) { b.tile = t; b.idx = i; return b; }
      }
    }
    return null;
  }
  // ---------------------------------------------------------------------------------------------- navigation inside a building
  // A path over the building's 1.5 m cells on the floor at height y, from (x0, z0) to (x1, z1): cell centres to walk through, the
  // last point being (x1, z1); null when the goal cannot be reached. Walls block a cell edge when they cover most of it (a door's
  // stubs do not, so doorways are passable: zombies thump closed doors on the way). Grids are cached per building and floor.
  navPath(b, y, x0, z0, x1, z1) {
    const g = this.navGrid(b, y); if (!g) return null;
    const { nx, nz, walk, V, H } = g, cellOf = (x, z) => { const [u, v] = this.toCell(b, x, z); const i = Math.floor(u), j = Math.floor(v); return i >= 0 && j >= 0 && i < nx && j < nz ? i + j * nx : -1; };
    const s = cellOf(x0, z0), e = cellOf(x1, z1); if (s < 0 || e < 0) return null; if (s === e) return [[x1, z1]];
    const prev = new Int32Array(nx * nz).fill(-1); prev[s] = s; const q = [s];
    for (let h = 0; h < q.length && prev[e] < 0; h++) {
      const c = q[h], i = c % nx, j = (c - i) / nx;
      const step = (n, open) => { if (open && prev[n] < 0 && (walk[n] || n === e)) { prev[n] = c; q.push(n); } };
      if (i + 1 < nx) step(c + 1, !V[i + 1 + j * (nx + 1)]); if (i > 0) step(c - 1, !V[i + j * (nx + 1)]);
      if (j + 1 < nz) step(c + nx, !H[i + (j + 1) * nx]); if (j > 0) step(c - nx, !H[i + j * nx]);
    }
    if (prev[e] < 0) return null;
    const cells = []; for (let c = e; c !== s; c = prev[c]) cells.push(c); cells.reverse(); cells.pop();
    // keep the corners only
    const pts = []; let last = s;
    for (let k = 0; k < cells.length; k++) { const c = cells[k], n = k + 1 < cells.length ? cells[k + 1] : e; if (n - c !== c - last) pts.push(this.fromCell(b, (c % nx) + 0.5, Math.floor(c / nx) + 0.5)); last = c; }
    pts.push([x1, z1]); return pts;
  }
  toCell(b, x, z) { const dx = x - b.cx, dz = z - b.cz; return [(dx * b.ux + dz * b.uz) / 1.5 + b.nx / 2, (-dx * b.uz + dz * b.ux) / 1.5 + b.nz / 2]; }
  fromCell(b, u, v) { const lx = (u - b.nx / 2) * 1.5, lz = (v - b.nz / 2) * 1.5; return [b.cx + b.ux * lx - b.uz * lz, b.cz + b.uz * lx + b.ux * lz]; }
  navGrid(b, y) {
    const t = b.tile || this.nearTiles.find((q) => q.nd.buildings.includes(b)); if (!t) return null;
    const key = Math.round(y * 4), cache = b.nav || (b.nav = new Map()); if (cache.has(key)) return cache.get(key);
    const nx = b.nx, nz = b.nz, V = new Float32Array((nx + 1) * nz), H = new Float32Array(nx * (nz + 1)), mid = y + 1.0;
    for (const sg of t.segs) {
      if (sg.type !== SEG.WALL || !(sg.block & 1) || sg.y0 > mid || sg.y1 < mid) continue;
      if (Math.max(sg.x0, sg.x1) < b.minx - 0.5 || Math.min(sg.x0, sg.x1) > b.maxx + 0.5 || Math.max(sg.z0, sg.z1) < b.minz - 0.5 || Math.min(sg.z0, sg.z1) > b.maxz + 0.5) continue;
      const [u0, v0] = this.toCell(b, sg.x0, sg.z0), [u1, v1] = this.toCell(b, sg.x1, sg.z1);
      if (Math.abs(u0 - u1) < 0.05 && Math.abs(u0 - Math.round(u0)) < 0.12) {            // on a line x = i: blocks moving along u
        const i = Math.round(u0); if (i < 0 || i > nx) continue; const a = Math.min(v0, v1), c = Math.max(v0, v1);
        for (let j = Math.max(0, Math.floor(a)); j < Math.min(nz, Math.ceil(c)); j++) V[i + j * (nx + 1)] += Math.max(0, Math.min(c, j + 1) - Math.max(a, j));
      } else if (Math.abs(v0 - v1) < 0.05 && Math.abs(v0 - Math.round(v0)) < 0.12) {
        const j = Math.round(v0); if (j < 0 || j > nz) continue; const a = Math.min(u0, u1), c = Math.max(u0, u1);
        for (let i = Math.max(0, Math.floor(a)); i < Math.min(nx, Math.ceil(c)); i++) H[i + j * nx] += Math.max(0, Math.min(c, i + 1) - Math.max(a, i));
      }
    }
    for (let k = 0; k < V.length; k++) V[k] = V[k] > 0.8 ? 1 : 0; for (let k = 0; k < H.length; k++) H[k] = H[k] > 0.8 ? 1 : 0;      // 0.8 of a cell: doorway stubs stay open
    const walk = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!b.mask[i + j * nx]) continue; const [x, z] = this.fromCell(b, i + 0.5, j + 0.5), h = this.surf.top(x, z, y + 0.3, STEP_UP); if (h > y - 0.6 && h < y + 0.6) walk[i + j * nx] = 1; }
    const g = { nx, nz, V, H, walk }; cache.set(key, g); return g;
  }
  inWater(x, z) { const t = this.nearTileAt(x, z); if (!t) return false; for (const w of t.base.water) if (pointInPoly(x, z, w)) return true; return false; }
  streetAt(x, z) {
    let best = '', bd = 26;
    for (const t of this.nearTiles) { if (Math.abs((t.tx + 0.5) * TILE - x) > TILE || Math.abs((t.tz + 0.5) * TILE - z) > TILE) continue;
      for (const s of t.nd.streets) { const p = s.pts; for (let k = 0; k < p.length - 2; k += 2) { const d = distToSeg(x, z, p[k], p[k + 1], p[k + 2], p[k + 3]); if (d < bd) { bd = d; best = s.n; } } } }
    return best;
  }
  insideBoundary(x, z) { return pointInPoly(x, z, this.boundary); }
  rectDist(t, x, z) { return Math.hypot(Math.max(t.tx * TILE - x, 0, x - (t.tx + 1) * TILE), Math.max(t.tz * TILE - z, 0, z - (t.tz + 1) * TILE)); }
  // how far a tile's doors, windows and furniture reach past its square (they belong to the tile their building stands in, and a
  // building can reach over the edge), kept until the tile's data changes
  spill(t) {
    if (t._spill && t._spill[0] === t.nd && t._spill[1] === t.furn) return t._spill[2];
    const x0 = t.tx * TILE, z0 = t.tz * TILE, out = (x, z) => Math.max(x0 - x, 0, x - x0 - TILE, z0 - z, z - z0 - TILE);
    let m = 0; for (const a of t.nd.doors) m = Math.max(m, out(a.cx, a.cz)); for (const a of t.nd.wins) m = Math.max(m, out(a.x, a.z));
    for (const a of t.furn) m = Math.max(m, out(a.x, a.z)); for (const a of t.nd.switches) m = Math.max(m, out(a.x, a.z));
    t._spill = [t.nd, t.furn, m]; return m;
  }
  // closest interactable to the view ray (heights are absolute now)
  pick(o, d, reach = 2.7, extra) {
    let best = null, bs = 1e9;
    const test = (x, y, z, rad, mk) => {
      const vx = x - o.x, vy = y - o.y, vz = z - o.z, along = vx * d.x + vy * d.y + vz * d.z; if (along < -0.2 || along > reach) return;
      const perp = Math.hypot(vx - d.x * along, vy - d.y * along, vz - d.z * along); if (perp > rad) return;
      const sc = perp / rad + along * 0.12; if (sc < bs) { bs = sc; best = mk(); best.x = x; best.y = y; best.z = z; best.dist = along; }
    };
    for (const t of this.nearTiles) {
      if (this.rectDist(t, o.x, o.z) > reach + 1 + this.spill(t)) continue;
      t.nd.doors.forEach((dd, i) => {
        if (dd.broken || Math.abs(dd.cx - o.x) > reach + 1 || Math.abs(dd.cz - o.z) > reach + 1 || Math.abs(dd.y + 1 - o.y) > 2.5) return;
        if (dd.parent >= 0) { const p = t.nd.doors[dd.parent]; if (p.broken || p.open || p.sw > 0.02) return; }   // a wicket: only in a shut leaf
        const sl = dd.leaf.slide || 0, pk = (dd.leaf.pk ?? dd.w * 0.5) + sl * dd.sw, a0 = dd.leaf.yaw + (sl || dd.leaf.roll ? 0 : dd.leaf.sign * dd.sw * OPEN);   // pk: a gate leaf is picked past its wicket; a sliding leaf where it has run to; a shutter does not turn
        const x = dd.x + Math.cos(a0) * pk, z = dd.z - Math.sin(a0) * pk;
        test(x, dd.y + (dd.parent >= 0 ? 0.85 : 1.15), z, dd.parent >= 0 ? 0.6 : 0.85, () => ({ type: 'door', t, i, o: dd }));
      });
      t.nd.wins.forEach((w, i) => { if (w.gone || Math.abs(w.x - o.x) > reach + 1 || Math.abs(w.z - o.z) > reach + 1) return; test(w.x, (w.y0 + w.y1) / 2, w.z, 0.8, () => ({ type: 'window', t, i, o: w })); });
      t.furn.forEach((f, i) => { if (f.gone || Math.abs(f.x - o.x) > reach + 1 || Math.abs(f.z - o.z) > reach + 1) return; const y = f.y + (f.t === 'medcab' ? 1.2 : f.t === 'bed' || f.t === 'hbed' ? 0.5 : 0.85); test(f.x, y, f.z, 0.8, () => ({ type: 'furn', t, i, o: f })); });
      t.nd.switches.forEach((w, i) => { if (Math.abs(w.x - o.x) > reach || Math.abs(w.z - o.z) > reach) return; test(w.x, w.y, w.z, 0.3, () => ({ type: 'switch', t, i, o: w })); });
    }
    if (extra) extra(test);
    if (best && (best.type === 'furn' || best.type === 'switch')) { const h = this.col.ray(o.x, o.z, best.x, best.z, 2, null, o.y); if (h && h.t < 0.92) return null; }
    return best;
  }
}
