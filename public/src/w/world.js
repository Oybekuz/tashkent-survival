// Tile streaming: asks workers for tiles around the viewer, owns their meshes, answers ground-height queries.
import * as THREE from 'three';
import { TILE, BLOCK, terrainIndex, heightAt, kitReady, leafPose } from './tilebuild.js';
import { districtAt } from './power.js';
import { Instances } from './inst.js';
import { KitMerge } from './kitmerge.js';
import { standIns, castsVia, installShadowPass, STAND_ON } from './shadowproxy.js';
import { fastSphere } from './bounds.js';
const FAR_MARKS = [{ part: 'tvtower_complete', tile: '1_-15', x: 420.6, y: 16.95, z: -3812.1 }];   // world position of the part's origin (src/kit/fam_tvtower.js)

const LOD_STRIDE = [1, 2, 4, 8, 16];
const LOD_DIST = [330, 700, 1400, 2600];          // tile-centre distance at which the next coarser terrain index takes over
const NEAR_IN = 130, NEAR_OUT = 190;              // kit detail 0 (full) within NEAR_IN of the tile's edge, back to 1 beyond NEAR_OUT
const FAR_IN = 560, FAR_OUT = 680;                // kit detail 2 (silhouette) beyond FAR_OUT, back to 1 within FAR_IN
// inside detail-0 tiles, per 128 m block (distance from the camera to the block's edge, with hysteresis):
const EXT_IN = 110, EXT_OUT = 135;                // full-detail exteriors within EXT_IN, middle-distance version beyond EXT_OUT
const INT_IN = 45, INT_OUT = 60;                  // interiors (upper floors, partitions, stairs) within INT_IN

export class World {
  constructor(scene, mats, { base = '/', rings = 5, workers = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)) } = {}) {
    this.scene = scene; this.mats = mats; this.base = base; this.rings = rings;
    this.lodK = 1; this.intIn = INT_IN;    // detail distances: scale for the kit detail levels (NEAR / FAR / EXT), interiors within intIn m (player settings)
    this.tiles = new Map(); this.state = new Map(); this.pending = 0;   // state: tile key -> { rooms, windows, doors } changed by the player
    this.queue = []; this.meta = null; this.have = new Set();
    this.jobs = []; this.budget = 5;       // tiles back from the workers, put in place a step at a time: ms of steps per update (World.work)
    this.group = new THREE.Group(); scene.add(this.group); this.inst = new Instances(scene, mats);
    this.shadows = null;                   // shadow stand-ins (shadowproxy.js): drawn only in the shadow pass
    if (STAND_ON && mats.renderer && mats.renderer.shadowMap) { this.shadows = new THREE.Group(); scene.add(this.shadows); installShadowPass(mats.renderer, this.shadows); }
    this.merge = new KitMerge(this.group, this.shadows);
    this.indices = LOD_STRIDE.map((s) => new THREE.BufferAttribute(terrainIndex(s), 1));
    this.workers = []; this.jobId = 0;
    for (let i = 0; i < workers; i++) {
      const w = new Worker(new URL('./tilework.js', import.meta.url), { type: 'module' });
      w.busy = false; w.onmessage = (e) => { w.busy = false; this.onTile(e.data); this.pump(); };
      w.onerror = (e) => console.error('tile worker failed: ' + (e.message || e.type) + ' ' + (e.filename || '') + ':' + (e.lineno || ''));
      this.workers.push(w);
    }
  }
  async init() {
    await kitReady;
    this.meta = await (await fetch(this.base + 'world/meta.json')).json();
    for (const [tx, tz] of this.meta.tiles) this.have.add(tx + '_' + tz);
    return this.meta;
  }
  key(tx, tz) { return tx + '_' + tz; }
  // landmarks seen from across the city: their far mesh stands in while their own tile is not drawn (the TV tower, 375 m)
  farMarks(pos) {
    if (!this.far) {
      this.far = [];
      kitReady.then(async () => {
        const { getPart } = await import('../kit/load.js');
        for (const L of FAR_MARKS) {
          try {
            const part = getPart(L.part, 2), grp = new THREE.Group(), grow = [];
            for (const name in part.meshes) {
              const s = part.meshes[name], g = new THREE.BufferGeometry();
              g.setAttribute('position', new THREE.BufferAttribute(s.pos.slice(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3));
              grow.push({ attr: g.attributes.position, base: s.pos, nor: s.nor });
              g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(s.col, 3, true)); g.setIndex(new THREE.BufferAttribute(s.idx, 1)); g.computeBoundingSphere(); g.boundingSphere.radius += 10;   // room for farGrow
              const m = new THREE.Mesh(g, this.mats.get('k:' + name)); m.castShadow = false; m.receiveShadow = false; grp.add(m);
            }
            grp.position.set(L.x, L.y, L.z); grp.visible = false; this.group.add(grp); this.far.push({ ...L, grp, grow, e: 0 });
          } catch (e) { console.warn('far landmark ' + L.part + ': ' + e); }
        }
      });
      return;
    }
    for (const f of this.far) {
      const t = this.tiles.get(f.tile); f.grp.visible = !(t && t.kitObjects.length);
      if (f.grp.visible && pos) this.farGrow(f, Math.hypot(pos.x - f.x, pos.z - f.z));
    }
  }
  // A lattice member a few metres thick is under a pixel from a few km and the tower would fade to a ghost, where in real life
  // the eye still sees the mast: the stand-in's surfaces move out along their normals with the distance (about a pixel and a
  // half wide), above the grounds only (the base building and fences stay true; buildings hide them from afar anyway)
  farGrow(f, d) {
    const e = Math.min(8, Math.max(0, (d - 500) * 0.0011)); if (Math.abs(e - f.e) < 0.05 + f.e * 0.04) return; f.e = e;
    for (const { attr, base, nor } of f.grow) {
      const a = attr.array;
      for (let i = 0; i < a.length; i += 3) { const y = base[i + 1], w = e * Math.min(1, Math.max(0, (y - 12) / 28)); a[i] = base[i] + nor[i] * w; a[i + 1] = y + nor[i + 1] * w; a[i + 2] = base[i + 2] + nor[i + 2] * w; }
      attr.needsUpdate = true;
    }
  }
  edgeDist(t, pos) { const dx = Math.max(t.tx * TILE - pos.x, 0, pos.x - (t.tx + 1) * TILE), dz = Math.max(t.tz * TILE - pos.z, 0, pos.z - (t.tz + 1) * TILE); return Math.hypot(dx, dz); }
  update(pos) {
    this.lastPos = pos;
    const ctx = Math.floor(pos.x / TILE), ctz = Math.floor(pos.z / TILE), R = this.rings;
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const k = this.key(ctx + dx, ctz + dz); if (!this.have.has(k) || this.tiles.has(k)) continue;
      const t = { tx: ctx + dx, tz: ctz + dz, state: 'queued', objects: [], kitObjects: [], detail: -1, kitJob: false };
      this.tiles.set(k, t); this.queue.push({ k }); this.pending++;
    }
    for (const [k, t] of this.tiles) {
      if (Math.abs(t.tx - ctx) > R + 1 || Math.abs(t.tz - ctz) > R + 1) { this.drop(k); continue; }
      const K = this.lodK, e = this.edgeDist(t, pos); const w0 = t.want ?? (e < NEAR_IN * K ? 0 : e > FAR_OUT * K ? 2 : 1); t.dist = e;
      t.want = e < NEAR_IN * K ? 0 : e > FAR_OUT * K ? 2 : w0 === 0 ? (e > NEAR_OUT * K ? 1 : 0) : w0 === 2 ? (e < FAR_IN * K ? 1 : 2) : 1;
      if (t.terrain) {
        const d = Math.hypot((t.tx + 0.5) * TILE - pos.x, (t.tz + 0.5) * TILE - pos.z);
        let l = 0; while (l < LOD_DIST.length && d > LOD_DIST[l]) l++;
        if (t.lod !== l) { t.lod = l; t.terrain.geometry.setIndex(this.indices[l]); }
        if (t.detail !== t.want && !t.kitJob) { t.kitJob = true; this.queue.push({ k, kitOnly: true, detail: t.want }); this.pending++; }
      }
    }
    const t0 = performance.now(); this.work(t0);
    this.blockLod(pos);
    // one tile's stand-ins a frame, and one chunk merge: only when the arrivals left time (they catch up once the tiles are in)
    if (this.shadows) {
      installShadowPass(this.mats.renderer, this.shadows);
      if (!this.standJob) for (const t of this.tiles.values()) if (t.standDue) { this.standJob = this.standSteps(t); break; }
      if (this.standJob && performance.now() - t0 < this.budget) try { if (this.standJob.next().done) this.standJob = null; } catch (e) { this.standJob = null; console.error(e); }
    }
    this.farMarks(pos);
    this.inst.update(pos); if (performance.now() - t0 < this.budget) this.merge.update();
    this.queue.sort((a, b) => (this.tiles.get(a.k)?.dist ?? 1e9) - (this.tiles.get(b.k)?.dist ?? 1e9));
    this.pump();
  }
  pump() {
    for (const w of this.workers) {
      if (w.busy) continue;
      let j; for (;;) { j = this.queue.shift(); if (!j) return; if (this.tiles.has(j.k)) break; this.pending--; }
      const t = this.tiles.get(j.k); if (!j.kitOnly) t.state = 'building'; w.busy = true;
      w.postMessage({ id: ++this.jobId, tx: t.tx, tz: t.tz, base: new URL(this.base, location.href).href, meta: { kinds: this.meta.kinds, structs: this.meta.structs, archetypes: this.meta.archetypes, boundary: this.meta.boundary, stairStyle: this.stairStyle, physics: !!this.physics, state: this.state.get(j.k), gens: this.power ? this.power.gens.filter((g) => g.on && g.fuel > 0).map(({ x, z, r }) => ({ x, z, r })) : [] }, detail: j.kitOnly ? j.detail : (t.want ?? 1), kitOnly: !!j.kitOnly });
    }
  }
  // per-block switching inside detail-0 tiles: '0' exterior, 'i' interior, '1' middle-distance version
  blockLod(pos) {
    for (const t of this.tiles.values()) {
      if (!t.blocks) continue;
      for (const b of t.blocks) {
        if (!b) continue;
        const x0 = t.tx * TILE + b.bx * BLOCK, z0 = t.tz * TILE + b.bz * BLOCK;
        const d = Math.hypot(Math.max(x0 - pos.x, 0, pos.x - x0 - BLOCK), Math.max(z0 - pos.z, 0, pos.z - z0 - BLOCK));
        const ext = b.ext ? d < EXT_OUT * this.lodK : d < EXT_IN * this.lodK, int = b.int ? d < this.intIn + (INT_OUT - INT_IN) : d < this.intIn;
        if (ext !== b.ext || b.ext === undefined) { b.ext = ext; for (const m of b.sets['0']) m.visible = ext; for (const m of b.sets['1']) m.visible = !ext; }
        if (int !== b.int || b.int === undefined) { b.int = int; for (const m of b.sets.i) m.visible = int; }
        if (b.stand) { for (const m of b.stand['0']) m.visible = ext; for (const m of b.stand['1']) m.visible = !ext; for (const m of b.stand.i) m.visible = int; }
      }
    }
  }
  meshes(dict, t, list, grp = this.group) {
    for (const name in dict) {
      const s = dict[name]; const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(s.col, 3, true)); g.setIndex(new THREE.BufferAttribute(s.idx, 1));
      fastSphere(g); if (s.runs) g.userData.runs = s.runs;       // piece tags (hidePieces)
      const bar = name.indexOf('|'); const blk = bar > 0 ? name.slice(bar + 1) : null;
      const mn = bar > 0 ? name.slice(0, bar) : name, A = mn.startsWith('k:') ? this.mats.arrayMat(mn.slice(2)) : null;   // texture-array material: the vertices carry the material's number
      if (A) g.setAttribute('kmat', new THREE.BufferAttribute(new Uint8Array(s.pos.length / 3).fill(A.id), 1));
      const mat = A ? A.mat : this.mats.get(mn); const m = new THREE.Mesh(g, mat); m.position.set(t.tx * TILE, 0, t.tz * TILE); m.matrixAutoUpdate = false; m.updateMatrix();
      m.castShadow = !mat.userData.noCast; m.receiveShadow = true; if (mat.transparent) m.renderOrder = 5; if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
      if (blk) {
        const bi = +blk[0], set = blk.slice(1);          // hidden sets are skipped by the shadow pass too, so interiors only cost shadows near the camera
        const blocks = t.blocks || (t.blocks = []); const b = blocks[bi] || (blocks[bi] = { bx: bi % 2, bz: bi >> 1, sets: { '0': [], i: [], '1': [] } });
        b.sets[set].push(m); m.visible = false; m.userData.blk = 1;
      }
      grp.add(m); list.push(m);
    }
  }
  // the texture-array meshes of each block set as one mesh (one draw instead of one per material); piece tags (runs) carried over.
  // In steps (a generator, one joined mesh per step): World.arrive runs it over several frames
  *joinBlocks(t, grp = this.group) {
    for (const b of t.blocks || []) {
      if (!b) continue;
      for (const s in b.sets) {
        const by = new Map(); for (const m of b.sets[s]) if (m.material.userData.kitArray) { let L = by.get(m.material); if (!L) by.set(m.material, L = []); L.push(m); }
        for (const [mat, L] of by) {
          if (L.length < 2) continue;
          let nv = 0, ni = 0; for (const m of L) { nv += m.geometry.attributes.position.count; ni += m.geometry.index.count; }
          const a0 = L[0].geometry.attributes, out = {}; for (const k in a0) out[k] = new a0[k].array.constructor(nv * a0[k].itemSize);
          const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), runs = []; let v = 0, i = 0;
          for (const m of L) {
            const g = m.geometry, n = g.attributes.position.count, I = g.index.array, R = g.userData.runs;
            for (const k in out) out[k].set(g.attributes[k].array, v * a0[k].itemSize);
            for (let j = 0; j < I.length; j++) idx[i + j] = I[j] + v;
            if (!R || R[0] !== 0) runs.push(v, -1);                                  // untagged vertices: never hidden
            if (R) for (let r = 0; r < R.length; r += 2) runs.push(R[r] + v, R[r + 1]);
            v += n; i += I.length; g.dispose(); grp.remove(m);
          }
          const g = new THREE.BufferGeometry(); for (const k in out) g.setAttribute(k, new THREE.BufferAttribute(out[k], a0[k].itemSize, a0[k].normalized));
          g.setIndex(new THREE.BufferAttribute(idx, 1)); fastSphere(g); g.userData.runs = runs;
          const m = new THREE.Mesh(g, mat), m0 = L[0]; m.position.copy(m0.position); m.matrixAutoUpdate = false; m.updateMatrix();
          m.castShadow = m0.castShadow; m.receiveShadow = m0.receiveShadow; m.visible = m0.visible; m.userData.blk = 1;
          const gone = new Set(L); b.sets[s] = b.sets[s].filter((x) => !gone.has(x)); b.sets[s].push(m);
          t.kitObjects = t.kitObjects.filter((x) => !gone.has(x)); t.kitObjects.push(m); grp.add(m); yield;
        }
      }
    }
  }
  onTile(d) {
    this.pending--;
    const k = this.key(d.tx, d.tz); const t = this.tiles.get(k);
    if (d.error) { console.error('tile', k, d.error); if (t) { t.state = 'failed'; t.kitJob = false; t.detail = t.want; } return; }
    if (!t) return;
    if (d.missing) { t.state = 'missing'; return; }
    this.jobs.push({ k, t, it: this.arrive(d, k, t) });
  }
  // put the next steps of the arrived tiles in place for about `budget` ms (at least one step); a tile dropped meanwhile is skipped
  work(t0) {
    while (this.jobs.length) {
      const J = this.jobs[0];
      let r = null; try { if (this.tiles.get(J.k) !== J.t || (r = J.it.next()).done) this.jobs.shift(); } catch (e) { this.jobs.shift(); console.error('tile', J.k, e); }
      if (r && r.value === 'wait') return;                        // its shaders are still compiling: try again next frame
      if (performance.now() - t0 >= this.budget) return;
    }
  }
  // one tile from a worker, in steps (one per yield) so a frame never takes all of it: the new kit is built off the scene and
  // swapped for the old one in a single step together with the gameplay data, so nothing goes missing or doubles in between
  *arrive(d, k, t) {
    if (!d.kitOnly) {
      t.state = 'ready'; t.heights = d.heights; t.kitJob = true;      // no kit job for it until its own kit is in (below)
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(d.terrain.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.terrain.nor, 4, true)); g.setAttribute('wgt', new THREE.BufferAttribute(d.terrain.wgt, 4, true));
      g.setIndex(this.indices[0]);
      g.boundingBox = new THREE.Box3(new THREE.Vector3(0, d.terrain.minY, 0), new THREE.Vector3(TILE, d.terrain.maxY, TILE)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, (d.holes && d.holes.length) || (d.clips && d.clips.length) ? this.mats.terrainHoles(d.holes || [], d.clips) : this.mats.get('terrain')); m.position.set(d.tx * TILE, 0, d.tz * TILE); m.receiveShadow = true; m.castShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
      t.terrain = m; t.lod = 0; this.group.add(m); t.objects.push(m);
      this.meshes(d.meshes, t, t.objects); this.merge.set(t, 'street', t.objects.filter((m) => m !== t.terrain));
      yield;
    }
    const N = { tx: t.tx, tz: t.tz, blocks: null, kitObjects: [] }, off = new THREE.Group();   // the new kit, off the scene
    let part = {}, nv = 0;                               // in parts of about 150k vertices
    for (const name in d.kit) { part[name] = d.kit[name]; nv += d.kit[name].pos.length / 3; if (nv > 150000) { this.meshes(part, N, N.kitObjects, off); part = {}; nv = 0; yield; } }
    this.meshes(part, N, N.kitObjects, off); yield;
    yield* this.joinBlocks(N, off);
    // shaders of the new kit compile in the background first (the game sets precompile): a material the scene has not drawn yet
    // would otherwise stall the frame that shows it for as long as the driver takes (seconds on D3D11); the old kit stays meanwhile
    if (this.precompile) {
      let ready = false; const t1 = performance.now(); this.precompile(off).then(() => { ready = true; }, () => { ready = true; });
      while (!ready && performance.now() - t1 < 10000) yield 'wait';
    }
    // the gameplay data (gworld.applyGame) is derived now and put in place together with the kit
    const game = this.onGameTile && d.game !== undefined ? this.onGameTile(t, d.detail >= 2 ? null : d.game, d.parts || t.parts) : null;
    if (game) { for (let r = game.next(); !r.done && r.value !== 'swap'; r = game.next()) yield; yield; }
    for (const o of t.kitObjects) { this.group.remove(o); o.geometry.dispose(); }
    t.kitObjects = N.kitObjects; t.blocks = N.blocks; t.tags = d.tags || []; if (N.kitObjects.length) this.group.add(...N.kitObjects);
    if (t.hidden && t.hidden.size) this.applyHidden(t, false);
    this.dropStand(t); t.standDue = !!t.blocks;          // the new blocks cast by themselves until their stand-ins are built (World.update)
    this.merge.set(t, 'kit', t.kitObjects.filter((m) => !m.userData.blk));
    if (this.lastPos) this.blockLod(this.lastPos);
    t.kitJob = false;
    if (t.again && t.state === 'ready') { t.again = false; this.rebuildTile(k); }   // a change arrived while this tile was being built
    if (d.inst) t.inst = d.inst;
    if (d.lights) t.lights = d.lights; if (d.dz !== undefined) t.dz = d.dz; if (d.parts) t.parts = d.parts;
    if (d.kitOnly && d.holes && t.terrain) { const old = t.terrain.material; t.terrain.material = d.holes.length || (d.clips && d.clips.length) ? this.mats.terrainHoles(d.holes, d.clips) : this.mats.get('terrain'); if (old !== this.mats.get('terrain') && old !== t.terrain.material) old.dispose(); }
    // far tiles carry their trees inside the static mesh; nearer ones draw them instanced
    if (d.detail >= 2) this.inst.removeTile(k); else if (t.inst && (d.inst || t.detail < 0 || t.detail >= 2)) this.inst.setTile(k, t.tx, t.tz, t.inst);
    t.detail = d.detail;
    if (game) for (let r = game.next(); !r.done; r = game.next()) yield;   // gameplay data (game only), after doors and instances are in place
  }
  // one shadow stand-in per block, set and side for the plain materials of a detail-0 tile's blocks (instead of one per material)
  dropStand(t) { if (this.shadows) for (const m of t.stand || []) { this.shadows.remove(m); m.geometry.dispose(); } t.stand = []; t.standTok = null; }
  blockShadows(t) { for (const _ of this.standSteps(t)); }
  // in steps, one block per step (World.update runs one a frame); stops when the tile's stand-ins are dropped meanwhile (a new kit,
  // the tile unloaded, or blockShadows again); the blocks done so far cast through theirs, the others by themselves
  *standSteps(t) {
    t.standDue = false; if (!this.shadows || this.tiles.get(t.tx + '_' + t.tz) !== t) return;
    this.dropStand(t); const tok = t.standTok = {};
    for (const b of t.blocks || []) {
      if (!b) continue; b.stand = { '0': [], i: [], '1': [] };
      for (const s in b.sets) {
        for (const { mesh } of standIns(b.sets[s].filter(castsVia).map((m) => ({ m })))) {
          mesh.position.set(t.tx * TILE, 0, t.tz * TILE); mesh.updateMatrix(); mesh.visible = s === '0' ? !!b.ext : s === '1' ? b.ext === false : !!b.int;
          this.shadows.add(mesh); t.stand.push(mesh); b.stand[s].push(mesh);
        }
      }
      yield; if (t.standTok !== tok) return;
    }
  }
  drop(k) {
    const t = this.tiles.get(k); if (!t) return; if (this.onDropTile) this.onDropTile(t);
    this.dropStand(t);
    for (const o of [...t.objects, ...t.kitObjects]) { this.group.remove(o); o.geometry.dispose(); }
    this.merge.set(t, 'kit', []); this.merge.set(t, 'street', []); this.inst.removeTile(k); this.tiles.delete(k);
  }
  // powered lights within r of a point (for the game: light draws the infected, like in Project Zomboid).
  // supply(di, x, z) -> 0..1; returns [{ x, y, z, kind, d }] (kind 0 room lamp, 1 street lamp)
  lightsNear(x, z, r, supply) {
    const out = [];
    for (const t of this.tiles.values()) {
      if (!t.lights) continue; const ox = t.tx * TILE, oz = t.tz * TILE;
      if (Math.max(ox - x, 0, x - ox - TILE) > r || Math.max(oz - z, 0, z - oz - TILE) > r) continue;
      for (let i = 0; i < t.lights.length; i += 5) { const lx = t.lights[i] + ox, lz = t.lights[i + 2] + oz, d = Math.hypot(lx - x, lz - z); if (d <= r && supply(t.lights[i + 3], lx, lz) > 0) out.push({ x: lx, y: t.lights[i + 1], z: lz, kind: t.lights[i + 4], d }); }
    }
    return out;
  }
  tileState(k) { let s = this.state.get(k); if (!s) { s = { rooms: {}, windows: {}, doors: {} }; this.state.set(k, s); } return s; }
  // rebuild one tile's kit (its buildings re-read the tile state: switched rooms, smashed or boarded windows)
  rebuildTile(k) { const t = this.tiles.get(k); if (!t) return false; if (t.kitJob || t.state !== 'ready') { t.again = true; return false; } t.kitJob = true; this.queue.unshift({ k, kitOnly: true, detail: t.want ?? t.detail }); this.pending++; this.pump(); return true; }
  // Hide pieces (walls a player knocked down, replaced by something else) in place: their vertices collapse to one point, so the
  // triangles vanish without rebuilding the tile. The set lives on the tile and is applied again to every later rebuild.
  hidePieces(k, names) {
    const t = this.tiles.get(k); if (!t) return 0; const H = t.hidden || (t.hidden = new Set()); for (const n of names) H.add(n);
    return this.applyHidden(t);
  }
  applyHidden(t, remerge = true) {
    const idx = new Set(); (t.tags || []).forEach((n, i) => { if (t.hidden.has(n)) idx.add(i); }); if (!idx.size) return 0; let n = 0, nb = false, bh = false;
    for (const m of t.kitObjects || []) {
      const R = m.geometry.userData.runs; if (!R) continue; const pa = m.geometry.attributes.position, P = pa.array, nv = pa.count; let hit = false;
      for (let r = 0; r < R.length; r += 2) {
        if (!idx.has(R[r + 1])) continue; const v0 = R[r], v1 = r + 2 < R.length ? R[r + 2] : nv;
        for (let v = v0 + 1; v < v1; v++) { P[v * 3] = P[v0 * 3]; P[v * 3 + 1] = P[v0 * 3 + 1]; P[v * 3 + 2] = P[v0 * 3 + 2]; } hit = true; n += v1 - v0;
      }
      if (hit) { pa.needsUpdate = true; if (!m.userData.blk) nb = true; else bh = true; }
    }
    if (nb && remerge) this.merge.set(t, 'kit', t.kitObjects.filter((m) => !m.userData.blk));
    if (bh && remerge) this.blockShadows(t);
    return n;
  }
  // set a door leaf's open angle (radians) in place: no rebuild, the instance just turns
  // A gate leaf carries its wicket (leaf.parent = the gate leaf's id): the wicket's instance moves with it.
  swingLeaf(t, leaf, angle) {
    const k = this.key(t.tx, t.tz); if (!t.inst || !t.inst[leaf.name]) return;
    leaf.open = angle; this.tileState(k).doors[leaf.id] = angle;
    const L = t.parts ? t.parts.leaves : [];
    // leaves by id and by parent, made once per tile (searching the list for every leaf was quadratic in its doors)
    let X = t.leafIx; if (!X || X.L !== L) { X = t.leafIx = { L, byId: new Map(), kids: new Map() }; for (const l of L) { if (!X.byId.has(l.id)) X.byId.set(l.id, l); if (l.parent) { let K = X.kids.get(l.parent); if (!K) X.kids.set(l.parent, K = []); K.push(l); } } }
    if (leaf._par === undefined) leaf._par = leaf.parent ? X.byId.get(leaf.parent) || null : null;
    if (!leaf._kids) leaf._kids = X.kids.get(leaf.id) || [];
    for (const l of [leaf, ...leaf._kids]) {
      const a = t.inst[l.name]; if (!a || l.idx === undefined) continue;
      if (l._par === undefined) l._par = l.parent ? X.byId.get(l.parent) || null : null;
      const [x, z, yaw, y, s] = leafPose(l, l._par); a[l.idx * 8] = x; a[l.idx * 8 + 2] = z; a[l.idx * 8 + 3] = yaw;
      if (l.roll) { a[l.idx * 8 + 1] = y; if (a[l.idx * 8 + 4] > 0.001) a[l.idx * 8 + 4] = s; }   // a roller shutter: its height (scale) and foot; a hidden (broken) one stays hidden
    }
    this.inst.refresh(k, [leaf, ...leaf._kids].map((l) => l.name));
  }
  // interactive parts near a point, world coordinates: [{ kind: 'door' | 'switch' | 'window', t, rec, x, y, z }]
  partsNear(x, z, r) {
    const out = [];
    for (const t of this.tiles.values()) {
      if (!t.parts) continue; const ox = t.tx * TILE, oz = t.tz * TILE;
      if (Math.max(ox - x, 0, x - ox - TILE) > r || Math.max(oz - z, 0, z - oz - TILE) > r) continue;
      for (const l of t.parts.leaves) {
        if (l.parent && l._par === undefined) l._par = t.parts.leaves.find((q) => q.id === l.parent) || null;
        if (l._par && (l._par.open || 0) > 0.05) continue;                     // a wicket is used only while its gate leaf is shut
        const ya = l.yaw + l.sign * (l.open || 0), pk = l.pk ?? l.w / 2;        // pk: a gate leaf's point lies past its wicket
        const px = l.p[0] + ox + Math.cos(ya) * pk, pz = l.p[2] + oz - Math.sin(ya) * pk; if (Math.hypot(px - x, pz - z) < r) out.push({ kind: 'door', t, rec: l, x: px, y: l.p[1] + (l.parent ? 0.8 : 1.0), z: pz });
      }
      for (const w of t.parts.switches) { const px = w.p[0] + ox, pz = w.p[2] + oz; if (Math.hypot(px - x, pz - z) < r) out.push({ kind: 'switch', t, rec: w, x: px, y: w.p[1], z: pz }); }
      for (const w of t.parts.windows) { const px = w.p[0] + ox, pz = w.p[2] + oz; if (Math.hypot(px - x, pz - z) < r) out.push({ kind: 'window', t, rec: w, x: px, y: w.p[1], z: pz }); }
    }
    return out;
  }
  // power district index at a world position (0 = outskirts or not loaded)
  districtAt(x, z) { const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE); const t = this.tiles.get(this.key(tx, tz)); return t && t.dz ? districtAt(t.dz, x - tx * TILE, z - tz * TILE) : 0; }
  // rebuild every loaded tile within r of a point (after a generator is placed or runs dry: its lights change material)
  rebuildNear(x, z, r) {
    for (const [k, t] of this.tiles) {
      const dx = Math.max(t.tx * TILE - x, 0, x - (t.tx + 1) * TILE), dz = Math.max(t.tz * TILE - z, 0, z - (t.tz + 1) * TILE);
      if (Math.hypot(dx, dz) <= r && t.state === 'ready' && !t.kitJob) { t.kitJob = true; this.queue.unshift({ k, kitOnly: true, detail: t.want ?? t.detail }); this.pending++; }
    }
    this.pump();
  }
  // ground height at a world position (null where the tile is not loaded yet)
  ground(x, z) {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE); const t = this.tiles.get(this.key(tx, tz));
    if (!t || !t.heights) return null;
    return heightAt(t.heights, x - tx * TILE, z - tz * TILE);
  }
  get ready() { return this.pending === 0 && this.mats.pending === 0; }
}
