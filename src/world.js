// World streaming: loads OSM tiles through the worker pool, owns static meshes, doors, windows and collision.
import * as THREE from 'three';
import { TILE, K, L, pointInPoly, distToSeg, hash2 } from './util.js';
import { buildTextureArray, makeArrayMaterial } from './textures.js';
import { Collision, SEG } from './collide.js';

const NEAR_IN = 150, NEAR_OUT = 235;
const DOOR_HP = [90, 45, 240, 0];
const DOOR_COL = [0x7a5638, 0x58788a, 0x6e757c, 0x000000];
const SIGN_BG = { [K.GROCERY]: '#1f7a3a', [K.FOOD]: '#a8321e', [K.MED]: '#f4f4f4', [K.POLICE]: '#1d3f7a', [K.HARDWARE]: '#c98a12', [K.RETAIL]: '#6a2c7a', [K.FUEL]: '#c8102e', [K.HOTEL]: '#3a2a1c', [K.MALL]: '#12242e', [K.GUNSHOP]: '#3c4a2a', [K.SCHOOL]: '#27506e', [K.FIRE]: '#b0281e' };

function mkMesh(g, mat) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3));
  geo.setAttribute('uv3', new THREE.BufferAttribute(g.uv3, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(g.col, 3, true));
  geo.setIndex(new THREE.BufferAttribute(g.idx, 1));
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, mat);
  m.matrixAutoUpdate = false;
  return m;
}

export class World {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.col = new Collision();
    this.tiles = new Map();
    this.tileSet = new Map();
    this.queue = [];
    this.results = [];
    this.jobs = new Map();
    this.jobId = 0;
    this.RB = game.opts.viewTiles || 5;
    this.animDoors = [];
    this.nearTiles = [];
    this.planksDirty = true;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
    this.lastUpd = -1;
    this.loadedBase = 0;
  }

  async init() {
    const g = this.game;
    this.base = new URL('.', location.href).href;
    this.meta = await (await fetch(this.base + 'data/meta.json')).json();
    for (const t of this.meta.tiles) this.tileSet.set(t[0] + '_' + t[1], t[2]);
    this.boundary = this.meta.boundary;
    this.tex = buildTextureArray(g.renderer);
    this.matWorld = makeArrayMaterial(this.tex, { shadowSide: THREE.DoubleSide });   // both faces cast, so interiors are sealed from sunlight
    this.matGround = makeArrayMaterial(this.tex, { depthWrite: false, depthTest: false });
    for (const m of [this.matWorld, this.matGround]) {
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh) => { prev(sh); sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));'); };
    }
    this.matGlass = new THREE.MeshPhongMaterial({ color: 0x22323c, transparent: true, opacity: 0.42, shininess: 120, specular: 0xb8ccd8, side: THREE.DoubleSide, depthWrite: false });
    this.matDoor = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.geoGlass = new THREE.PlaneGeometry(1, 1);
    this.geoDoor = new THREE.BoxGeometry(1, 1, 0.06); this.geoDoor.translate(0.5, 0.5, 0);
    // endless base ground following the player
    const gg = new THREE.BufferGeometry(), R = 4096;
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-R, 0, -R, R, 0, -R, R, 0, R, -R, 0, R]), 3));
    gg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    gg.setAttribute('uv3', new THREE.BufferAttribute(new Float32Array([-R / 8, -R / 8, L.GROUND, R / 8, -R / 8, L.GROUND, R / 8, R / 8, L.GROUND, -R / 8, R / 8, L.GROUND]), 3));
    gg.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12).fill(255), 3, true));
    gg.setIndex([0, 2, 1, 0, 3, 2]);
    this.ground = new THREE.Mesh(gg, this.matGround);
    this.ground.renderOrder = -40; this.ground.frustumCulled = false; this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    // barricade planks (global pool)
    this.planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.17, 0.045), new THREE.MeshLambertMaterial({ color: 0x9a7650 }), 600);
    this.planks.count = 0; this.planks.frustumCulled = false; this.planks.castShadow = true;
    this.scene.add(this.planks);
    const nw = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
    this.workers = [];
    for (let i = 0; i < nw; i++) {
      const w = new Worker(new URL('./tileworker.js', import.meta.url), { type: 'module' });
      w.busy = false;
      w.onmessage = (e) => { w.busy = false; this.results.push(e.data); this.pump(); };
      w.onerror = (e) => { w.busy = false; console.error('tile worker error', e.message); };
      this.workers.push(w);
    }
  }

  // ------------------------------------------------------------------ streaming
  request(t, mode) {
    this.queue.push({ t, mode });
  }

  pump() {
    if (!this.queue.length) return;
    const px = this.px, pz = this.pz;
    for (const w of this.workers) {
      if (w.busy || !this.queue.length) continue;
      let bi = 0, bd = 1e18;
      for (let i = 0; i < this.queue.length; i++) {
        const j = this.queue[i], dx = (j.t.tx + 0.5) * TILE - px, dz = (j.t.tz + 0.5) * TILE - pz;
        const d = dx * dx + dz * dz - (j.mode === 'near' ? 1e9 : 0);
        if (d < bd) { bd = d; bi = i; }
      }
      const job = this.queue.splice(bi, 1)[0];
      if (job.t.dead) continue;
      w.busy = true;
      w.postMessage({ id: ++this.jobId, tx: job.t.tx, tz: job.t.tz, mode: job.mode, base: this.base, clear: this.clearZones || [] });
    }
  }

  rectDist(t, x, z) {
    const dx = Math.max(t.tx * TILE - x, 0, x - (t.tx + 1) * TILE), dz = Math.max(t.tz * TILE - z, 0, z - (t.tz + 1) * TILE);
    return Math.hypot(dx, dz);
  }

  update(px, pz, dt, force) {
    this.px = px; this.pz = pz;
    this.ground.position.set(Math.round(px / 64) * 64, 0, Math.round(pz / 64) * 64);
    // apply finished worker results (bounded per frame to avoid hitches)
    let budget = force ? 999 : 2;
    while (this.results.length && budget-- > 0) this.apply(this.results.shift());
    this.lastUpd += dt;
    if (this.lastUpd > 0.3 || force) {
      this.lastUpd = 0;
      const ptx = Math.floor(px / TILE), ptz = Math.floor(pz / TILE), RB = this.RB;
      for (let dz = -RB; dz <= RB; dz++) for (let dx = -RB; dx <= RB; dx++) {
        if (dx * dx + dz * dz > (RB + 0.5) * (RB + 0.5)) continue;
        const tx = ptx + dx, tz = ptz + dz, key = tx + '_' + tz;
        if (this.tiles.has(key) || !this.tileSet.has(key)) continue;
        const t = { tx, tz, key, st: 'q', group: new THREE.Group(), near: false, nearReq: false, segs: [], signs: [] };
        t.group.matrixAutoUpdate = false;
        this.tiles.set(key, t);
        this.request(t, 'base');
      }
      for (const t of this.tiles.values()) {
        const ddx = t.tx - ptx, ddz = t.tz - ptz;
        if (ddx * ddx + ddz * ddz > (RB + 2) * (RB + 2)) { this.unload(t); continue; }
        if (t.st !== 'base') continue;
        const d = this.rectDist(t, px, pz);
        if (!t.near && !t.nearReq && d < NEAR_IN) { t.nearReq = true; this.request(t, 'near'); }
        else if (t.near && d > NEAR_OUT) this.dropNear(t);
      }
      this.pump();
    }
    // door swing animation
    for (let i = this.animDoors.length - 1; i >= 0; i--) {
      const a = this.animDoors[i], d = a.t.nd && a.t.nd.doors[a.i];
      if (!d) { this.animDoors.splice(i, 1); continue; }
      const target = d.open ? 1 : 0;
      d.sw += Math.sign(target - d.sw) * dt * 4.5;
      if ((target === 1 && d.sw >= 1) || (target === 0 && d.sw <= 0)) { d.sw = target; this.animDoors.splice(i, 1); }
      this.setDoorMatrix(a.t, a.i); a.t.doorMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.planksDirty) this.rebuildPlanks();
  }

  ready(px, pz) {
    // true once every tile around the player has its detailed geometry
    const ptx = Math.floor(px / TILE), ptz = Math.floor(pz / TILE);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const key = (ptx + dx) + '_' + (ptz + dz);
      if (!this.tileSet.has(key)) continue;
      const t = this.tiles.get(key);
      if (!t || t.st !== 'base') return false;
      if (this.rectDist(t, px, pz) < NEAR_IN && !t.near) return false;
    }
    return true;
  }

  apply(r) {
    const t = this.tiles.get(r.tx + '_' + r.tz);
    if (r.error) { console.error('tile build failed', r.tx, r.tz, r.error); if (t) { t.st = 'base'; t.failed = true; } return; }
    if (!t || t.dead) return;
    if (r.mode === 'base') {
      const add = (g, mat, order, shadow) => {
        if (!g) return null;
        const m = mkMesh(g, mat);
        if (order) m.renderOrder = order;
        m.receiveShadow = true; m.castShadow = !!shadow;
        t.group.add(m); return m;
      };
      add(r.areas, this.matGround, -30); add(r.walks, this.matGround, -20); add(r.roads, this.matGround, -10);
      t.far = add(r.far, this.matWorld, 0, true);
      t.props = add(r.props, this.matWorld, 0, true);
      t.base = { cols: r.cols, lamps: r.lamps, water: r.water, signs: r.signs, fuel: r.fuel, bins: r.bins, pop: r.pop, nb: r.nb };
      t.st = 'base';
      this.scene.add(t.group);
      this.loadedBase++;
    } else {
      t.nearReq = false;
      if (t.st !== 'base' || this.rectDist(t, this.px, this.pz) > NEAR_OUT) return;
      this.applyNear(t, r);
    }
  }

  applyNear(t, r) {
    const g = this.game, col = this.col, saved = g.state.tiles[t.key] || {};
    t.nd = r; t.near = true;
    if (r.bld) { t.nearMesh = mkMesh(r.bld, this.matWorld); t.nearMesh.castShadow = t.nearMesh.receiveShadow = true; t.group.add(t.nearMesh); }
    if (t.far) t.far.visible = false;
    // collision
    const S = r.segs;
    t.doorSeg = []; t.winSeg = [];
    for (let i = 0; i < S.length; i += 6) {
      const s = col.make(S[i], S[i + 1], S[i + 2], S[i + 3], S[i + 4], S[i + 5]);
      s.tile = t;
      if (s.type === SEG.DOOR) t.doorSeg[s.ref] = s; else if (s.type === SEG.WINDOW) t.winSeg[s.ref] = s;
      col.add(s); t.segs.push(s);
    }
    const C = t.base.cols;
    for (let i = 0; i < C.length; i += 3) { const s = col.make(C[i], C[i + 1], C[i], C[i + 1], SEG.ROUND, C[i + 2]); s.tile = t; col.add(s); t.segs.push(s); }
    // doors
    const nd = r.doors.length;
    if (nd) {
      t.doorMesh = new THREE.InstancedMesh(this.geoDoor, this.matDoor, nd);
      t.doorMesh.castShadow = true; t.doorMesh.receiveShadow = true;
      const c = new THREE.Color();
      for (let i = 0; i < nd; i++) {
        const d = r.doors[i], sv = saved.d && saved.d[i];
        d.hp = DOOR_HP[d.kind]; d.bars = 0; d.broken = d.kind === 3;
        if (sv) { d.open = sv[0]; d.locked = sv[1]; d.hp = sv[2]; d.bars = sv[3]; d.broken = !!sv[4]; }
        d.sw = d.open ? 1 : 0;
        const ddx = d.ex - d.x, ddz = d.ez - d.z;
        d.swing = (ddz * -d.nx + -ddx * -d.nz) > 0 ? 1 : -1;
        d.cx = (d.x + d.ex) / 2; d.cz = (d.z + d.ez) / 2;
        this.setDoorMatrix(t, i);
        t.doorMesh.setColorAt(i, c.setHex(DOOR_COL[d.kind]));
        if (t.doorSeg[i]) t.doorSeg[i].block = d.open || d.broken ? 0 : 7;
      }
      t.doorMesh.instanceMatrix.needsUpdate = true;
      t.group.add(t.doorMesh);
    }
    // windows
    const nw = r.wins.length;
    if (nw) {
      t.glass = new THREE.InstancedMesh(this.geoGlass, this.matGlass, nw);
      for (let i = 0; i < nw; i++) {
        const w = r.wins[i], sv = saved.w && saved.w[i];
        w.bars = 0;
        if (sv) { w.state = sv[0]; w.bars = sv[1]; }
        this.setGlassMatrix(t, i);
        if (t.winSeg[i]) t.winSeg[i].block = 1 | (w.bars >= 2 ? 2 : 0);
      }
      t.glass.instanceMatrix.needsUpdate = true;
      t.glass.renderOrder = 5;
      t.group.add(t.glass);
    }
    // containers: furniture + street bins
    t.furn = r.furn;
    const B = t.base.bins || [];
    for (let i = 0; i < B.length; i += 3) {
      t.furn.push({ t: 'dumpster', x: B[i], z: B[i + 1], a: B[i + 2], b: -1 });
      const c = Math.cos(B[i + 2]) * 0.35, s2 = Math.sin(B[i + 2]) * 0.35;
      const s = col.make(B[i] - c, B[i + 1] - s2, B[i] + c, B[i + 1] + s2, SEG.FURN, 0.55); s.tile = t; col.add(s); t.segs.push(s);
    }
    for (const sg of r.signs.concat(t.base.signs || [])) this.addSign(t, sg);
    this.nearTiles.push(t);
    this.planksDirty = true;
    g.onTileNear(t);
  }

  dropNear(t) {
    if (!t.near) return;
    this.game.onTileFar(t);
    for (const s of t.segs) this.col.remove(s);
    t.segs = [];
    for (const k of ['nearMesh', 'doorMesh', 'glass']) {
      const m = t[k];
      if (!m) continue;
      t.group.remove(m);
      if (k === 'nearMesh') m.geometry.dispose();
      if (m.dispose) m.dispose();
      t[k] = null;
    }
    for (const s of t.signs) { t.group.remove(s); s.material.map.dispose(); s.material.dispose(); s.geometry.dispose(); }
    t.signs = [];
    if (t.far) t.far.visible = true;
    t.near = false; t.nd = null; t.furn = null;
    const i = this.nearTiles.indexOf(t);
    if (i >= 0) this.nearTiles.splice(i, 1);
    this.planksDirty = true;
  }

  unload(t) {
    this.dropNear(t);
    t.dead = true;
    this.scene.remove(t.group);
    t.group.traverse((o) => { if (o.geometry && o.geometry !== this.geoDoor && o.geometry !== this.geoGlass) o.geometry.dispose(); });
    this.tiles.delete(t.key);
  }

  // ------------------------------------------------------------------ doors / windows
  setDoorMatrix(t, i) {
    const d = t.nd.doors[i];
    const a0 = Math.atan2(-(d.ez - d.z), d.ex - d.x);
    this._e.set(0, a0 + d.swing * d.sw * 1.85, 0);
    this._q.setFromEuler(this._e);
    this._p.set(d.x, 0.05, d.z);
    if (d.broken) this._s.set(0, 0, 0); else this._s.set(d.w, d.h, 1);
    this._m.compose(this._p, this._q, this._s);
    t.doorMesh.setMatrixAt(i, this._m);
  }

  setGlassMatrix(t, i) {
    const w = t.nd.wins[i];
    this._e.set(0, Math.atan2(w.nx, w.nz), 0);
    this._q.setFromEuler(this._e);
    const h = w.y1 - w.y0;
    if (w.state === 2) { this._s.set(0, 0, 0); this._p.set(w.x, 0, w.z); }
    else if (w.state === 1) { this._s.set(w.w, h * 0.16, 1); this._p.set(w.x, w.y1 - h * 0.08, w.z); }
    else { this._s.set(w.w, h, 1); this._p.set(w.x, (w.y0 + w.y1) / 2, w.z); }
    this._m.compose(this._p, this._q, this._s);
    t.glass.setMatrixAt(i, this._m);
  }

  saveSlot(t) { return this.game.state.tiles[t.key] || (this.game.state.tiles[t.key] = {}); }
  persistDoor(t, i) { const d = t.nd.doors[i], s = this.saveSlot(t); (s.d || (s.d = {}))[i] = [d.open ? 1 : 0, d.locked ? 1 : 0, Math.round(d.hp), d.bars, d.broken ? 1 : 0]; }
  persistWin(t, i) { const w = t.nd.wins[i], s = this.saveSlot(t); (s.w || (s.w = {}))[i] = [w.state, w.bars]; }

  setDoorOpen(t, i, open) {
    const d = t.nd.doors[i];
    if (d.broken || d.open === (open ? 1 : 0)) return;
    d.open = open ? 1 : 0;
    if (t.doorSeg[i]) t.doorSeg[i].block = open ? 0 : 7;
    if (!this.animDoors.some((a) => a.t === t && a.i === i)) this.animDoors.push({ t, i });
    this.persistDoor(t, i);
  }

  breakDoor(t, i) {
    const d = t.nd.doors[i];
    d.broken = true; d.open = 1; d.bars = 0; d.locked = 0;
    if (t.doorSeg[i]) t.doorSeg[i].block = 0;
    this.setDoorMatrix(t, i); t.doorMesh.instanceMatrix.needsUpdate = true;
    this.persistDoor(t, i); this.planksDirty = true;
  }

  setWindow(t, i, state) {
    const w = t.nd.wins[i];
    w.state = state;
    this.setGlassMatrix(t, i); t.glass.instanceMatrix.needsUpdate = true;
    this.persistWin(t, i);
  }

  setBars(t, kind, i, bars) {
    const o = kind === 'door' ? t.nd.doors[i] : t.nd.wins[i];
    o.bars = bars; o.barHp = bars * 70;
    if (kind === 'win') { if (t.winSeg[i]) t.winSeg[i].block = 1 | (bars >= 2 ? 2 : 0); this.persistWin(t, i); } else this.persistDoor(t, i);
    this.planksDirty = true;
  }

  rebuildPlanks() {
    this.planksDirty = false;
    let n = 0;
    const put = (x, z, nx, nz, w, ys, seed) => {
      for (let k = 0; k < ys.length && n < 600; k++) {
        this._e.set(0, Math.atan2(nx, nz), ((hash2(seed, k) % 100) / 100 - 0.5) * 0.14);
        this._q.setFromEuler(this._e);
        this._p.set(x - nx * 0.16, ys[k], z - nz * 0.16);
        this._s.set(w + 0.5, 1, 1);
        this._m.compose(this._p, this._q, this._s);
        this.planks.setMatrixAt(n++, this._m);
      }
    };
    for (const t of this.nearTiles) {
      if (!t.nd) continue;
      t.nd.wins.forEach((w, i) => { if (w.bars > 0) { const ys = []; for (let k = 0; k < w.bars; k++) ys.push(w.y0 + (k + 0.5) * (w.y1 - w.y0) / 4); put(w.x, w.z, w.nx, w.nz, w.w, ys, i * 13); } });
      t.nd.doors.forEach((d, i) => { if (d.bars > 0 && !d.broken) { const ys = []; for (let k = 0; k < d.bars; k++) ys.push(0.5 + k * 0.45); put(d.cx, d.cz, d.nx, d.nz, d.w, ys, i * 17 + 5); } });
    }
    this.planks.count = n;
    this.planks.instanceMatrix.needsUpdate = true;
  }

  addSign(t, s) {
    const ratio = s.w / s.h, cw = 512, ch = Math.max(48, Math.round(cw / ratio));
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
    const c = cv.getContext('2d', { willReadFrequently: true });
    const bg = s.bg || SIGN_BG[s.k] || '#2a2622', fg = s.fg || (s.k === K.MED ? '#1f7a3a' : '#f3ead6');
    c.fillStyle = bg; c.fillRect(0, 0, cw, ch);
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 4; c.strokeRect(4, 4, cw - 8, ch - 8);
    let fs = Math.floor(ch * (s.big ? 0.9 : 0.6));
    c.font = `700 ${fs}px "Segoe UI", "Noto Sans", Arial, sans-serif`;
    while (c.measureText(s.text).width > cw - 36 && fs > 12) { fs -= 2; c.font = `700 ${fs}px "Segoe UI", "Noto Sans", Arial, sans-serif`; }
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(s.text, cw / 2, ch / 2 + fs * 0.04);
    // grime
    c.fillStyle = 'rgba(40,30,20,0.18)'; for (let i = 0; i < 26; i++) c.fillRect(Math.random() * cw, Math.random() * ch, 2 + Math.random() * 30, 1 + Math.random() * 3);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshLambertMaterial({ map: tex }));
    m.position.set(s.x, s.y, s.z); m.rotation.y = Math.atan2(s.nx, s.nz);
    m.updateMatrix(); m.matrixAutoUpdate = false;
    t.group.add(m); t.signs.push(m);
  }

  // ------------------------------------------------------------------ queries
  nearTileAt(x, z) {
    const t = this.tiles.get(Math.floor(x / TILE) + '_' + Math.floor(z / TILE));
    return t && t.near ? t : null;
  }

  // building containing the point (near tiles only)
  buildingAt(x, z) {
    for (const t of this.nearTiles) {
      if (!t.nd || x < t.tx * TILE - 80 || x > (t.tx + 1) * TILE + 80 || z < t.tz * TILE - 80 || z > (t.tz + 1) * TILE + 80) continue;
      const B = t.nd.buildings;
      for (let i = 0; i < B.length; i++) {
        const b = B[i];
        if (x < b.minx || x > b.maxx || z < b.minz || z > b.maxz || !b.enter) continue;
        if (pointInPoly(x, z, b.pts)) { b.tile = t; b.idx = i; return b; }
      }
    }
    return null;
  }

  inWater(x, z) {
    const t = this.tiles.get(Math.floor(x / TILE) + '_' + Math.floor(z / TILE));
    if (!t || !t.base) return false;
    for (const w of t.base.water) if (pointInPoly(x, z, w)) return true;
    return false;
  }

  streetAt(x, z) {
    const t = this.nearTileAt(x, z);
    if (!t) return '';
    let best = '', bd = 26;
    for (const s of t.nd.streets) {
      const p = s.pts;
      for (let k = 0; k < p.length - 2; k += 2) { const d = distToSeg(x, z, p[k], p[k + 1], p[k + 2], p[k + 3]); if (d < bd) { bd = d; best = s.n; } }
    }
    return best;
  }

  insideBoundary(x, z) { return pointInPoly(x, z, this.boundary); }

  // closest interactable to the view ray. o = origin vec3, d = direction vec3 (normalised)
  pick(o, d, reach = 2.7, extra) {
    let best = null, bs = 1e9;
    const test = (x, y, z, rad, mk) => {
      const vx = x - o.x, vy = y - o.y, vz = z - o.z;
      const along = vx * d.x + vy * d.y + vz * d.z;
      if (along < -0.2 || along > reach) return;
      const px = vx - d.x * along, py = vy - d.y * along, pz = vz - d.z * along;
      const perp = Math.hypot(px, py, pz);
      if (perp > rad) return;
      const sc = perp / rad + along * 0.12;
      if (sc < bs) { bs = sc; best = mk(); best.x = x; best.y = y; best.z = z; best.dist = along; }
    };
    for (const t of this.nearTiles) {
      if (!t.nd || this.rectDist(t, o.x, o.z) > reach + 1) continue;
      const D = t.nd.doors;
      for (let i = 0; i < D.length; i++) {
        const dd = D[i];
        if (Math.abs(dd.cx - o.x) > reach + 1 || Math.abs(dd.cz - o.z) > reach + 1 || dd.kind === 3) continue;
        if (dd.broken) continue;
        // an open leaf hangs off the hinge: aim at where the leaf actually is
        let x = dd.cx, z = dd.cz;
        if (dd.sw > 0.5) { const a0 = Math.atan2(-(dd.ez - dd.z), dd.ex - dd.x) + dd.swing * dd.sw * 1.85; x = dd.x + Math.cos(a0) * dd.w * 0.5; z = dd.z - Math.sin(a0) * dd.w * 0.5; }
        test(x, 1.15, z, 0.85, () => ({ type: 'door', t, i, o: dd }));
      }
      const W = t.nd.wins;
      for (let i = 0; i < W.length; i++) {
        const w = W[i];
        if (Math.abs(w.x - o.x) > reach + 1 || Math.abs(w.z - o.z) > reach + 1) continue;
        test(w.x, (w.y0 + w.y1) / 2, w.z, 0.8, () => ({ type: 'window', t, i, o: w }));
      }
      const F = t.furn;
      for (let i = 0; i < F.length; i++) {
        const f = F[i];
        if (Math.abs(f.x - o.x) > reach + 1 || Math.abs(f.z - o.z) > reach + 1) continue;
        if (f.t === 'table' || f.gone) continue;
        const y = f.t === 'medcab' ? 1.6 : f.t === 'bed' || f.t === 'hbed' ? 0.5 : 0.85;
        test(f.x, y, f.z, 0.8, () => ({ type: 'furn', t, i, o: f }));
      }
      const FU = t.base.fuel || [];
      for (let i = 0; i < FU.length; i += 2) test(FU[i], 1.0, FU[i + 1], 0.8, () => ({ type: 'pump', t, i }));
    }
    if (extra) extra(test);
    // must be visible (not through a wall)
    if (best && best.type === 'furn') {
      const h = this.col.ray(o.x, o.z, best.x, best.z, 2);
      if (h && h.t < 0.92) return null;
    }
    return best;
  }
}
