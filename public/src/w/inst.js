// GPU-instanced kit objects (trees, lamps, street furniture, door leaves). Each tile hands over its instance lists; every instance
// is drawn at the detail level its distance calls for, re-sorted whenever the viewer has moved a few metres. Tiles are pooled in
// chunks of CH x CH tiles: one instanced mesh per part, detail level and material serves the whole chunk (fewer draw calls than
// one per tile; the chunk's corner is the mesh origin, so instance positions stay small).
import * as THREE from 'three';
import { TILE } from './tilebuild.js';
import { getPart, PARTS } from '../kit/index.js';
import { MATERIALS } from '../kit/materials.js';
import { ensureDoorPart, farLeaf } from '../kit/doors.js';

const LOD0 = 70, LOD1 = 300;            // metres: full detail / simplified / silhouette
// distance scales from the player's settings (public/src/settings.js): kit objects, trees and low plants; Instances.relod applies a change
export const INST_LOD = { kit: 1, trees: 1 };
// Trees switch earlier (a plane tree is ~2,400 triangles in full and ~450 simplified, a dozen as a silhouette), and low plants
// (grass, weeds, shrubs, hedges, young trees) are not drawn at all past a few hundred metres, where they are under a pixel
const TREE_LOD0 = 50, TREE_LOD1 = 170;
function treeDist(name) {
  const P = PARTS[name]; if (!name.startsWith('tree_') || !P) return null; const h = P.size ? P.size[1] : 10;
  return { l0: TREE_LOD0, l1: TREE_LOD1, max: h < 1.6 ? 160 : h < 4.5 ? 400 : 0 };
}
const CH = (() => { try { const v = +new URLSearchParams(location.search).get('ich'); return v >= 1 ? Math.floor(v) : 12; } catch (e) { return 12; } })();
const _m = new THREE.Matrix4(), _c = new THREE.Color();
// A part's far stand-in from detail level `lod` on: door leaves of one look share a plain leaf (70 m on); a tree with a
// whitewashed trunk draws as the same tree without it past 300 m (the band is under a pixel there)
const farCache = new Map();
function farOf(name) {
  let f = farCache.get(name); if (f !== undefined) return f; f = null;
  if (name.startsWith('door_')) { const d = farLeaf(name); if (d) f = { ...d, lod: 1 }; }
  else if (name.startsWith('tree_') && name.endsWith('_w') && PARTS[name.slice(0, -2)]) f = { name: name.slice(0, -2), sx: 1, sy: 1, col: null, lod: 2 };
  farCache.set(name, f); return f;
}
// A part's group: the parts whose instances may share a mesh (far door leaves of one look and colour), sorted together
const groupOf = (name) => { const f = farOf(name.split('#')[0]); return f ? f.name : name; };

// one geometry from a part's meshes of texture-array materials ([{ s: { pos, nor, uv, col, idx }, id }]); kmat = material number
function joinGeo(L) {
  let nv = 0, ni = 0; for (const { s } of L) { nv += s.pos.length / 3; ni += s.idx.length; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new L[0].s.col.constructor(nv * 3), km = new Uint8Array(nv), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, i = 0;
  for (const { s, id } of L) {
    const n = s.pos.length / 3; pos.set(s.pos, v * 3); nor.set(s.nor, v * 3); uv.set(s.uv, v * 2); col.set(s.col, v * 3); km.fill(id, v, v + n);
    for (let j = 0; j < s.idx.length; j++) idx[i + j] = s.idx[j] + v;
    v += n; i += s.idx.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true)); g.setAttribute('kmat', new THREE.BufferAttribute(km, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// Each instanced mesh gets its own geometry object over the part's shared attributes: three.js keeps one vertex array per
// geometry and program, so meshes sharing a geometry (one per chunk) re-bound every attribute on each draw. The GPU buffers
// stay shared; dropOwn releases a mesh's vertex arrays without deleting them.
function ownGeo(geo) {
  const g = new THREE.BufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.groups = geo.groups; g.drawRange = geo.drawRange; g.boundingBox = geo.boundingBox; g.boundingSphere = geo.boundingSphere; return g;
}
function dropOwn(g) { g.index = null; g.attributes = {}; g.dispose(); }

export class Instances {
  constructor(scene, mats) { this.scene = scene; this.mats = mats; this.tiles = new Map(); this.chunks = new Map(); this.dirty = new Map(); this.flushed = 0; this.geo = new Map(); this.last = new THREE.Vector3(1e9, 0, 0); this.group = new THREE.Group(); scene.add(this.group);
    // drawn after the other opaque meshes: three.js sorts by group order before material, so instanced and plain meshes of one
    // material (texture arrays, glass, leaves) no longer alternate, and each alternation was a program switch
    this.group.renderOrder = 1; }
  geometry(name, lod) {
    const key = name + '#' + lod; let g = this.geo.get(key);
    if (!g) {
      const [base, tag] = name.split('#');            // 'street_lamp_arm#5': the lamp's lit materials belong to power district 5
      const part = getPart(base, lod); g = []; const arr = new Map();   // texture-array materials: one geometry per side setting
      for (const k in part.meshes) {
        const s = part.meshes[k], A = this.mats.arrayMat(k);
        if (A) { let L = arr.get(A.mat); if (!L) arr.set(A.mat, L = []); L.push({ s, id: A.id }); continue; }
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); bg.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3)); bg.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
        bg.setAttribute('color', new THREE.BufferAttribute(s.col, 3, true)); bg.setIndex(new THREE.BufferAttribute(s.idx, 1));
        g.push({ geo: bg, mat: this.mats.kitMat(tag !== undefined && MATERIALS[k] && MATERIALS[k].emissive ? k + '#' + tag : k) });
      }
      for (const [mat, L] of arr) g.push({ geo: joinGeo(L), mat });
      this.geo.set(key, g);
    }
    return g;
  }
  chunkOf(tx, tz) {
    const cx = Math.floor(tx / CH), cz = Math.floor(tz / CH), k = cx + '_' + cz; let c = this.chunks.get(k);
    if (!c) { c = { k, cx, cz, tiles: new Set(), meshes: new Map(), groups: new Map(), zone: -1, sphere: new THREE.Sphere(new THREE.Vector3(CH * TILE / 2, 0, CH * TILE / 2), CH * TILE * 0.75 + 150) }; this.chunks.set(k, c); }
    return c;
  }
  setTile(key, tx, tz, lists) {
    this.removeTile(key);
    const t = { key, tx, tz, parts: [], chunk: this.chunkOf(tx, tz) };
    for (const name in lists) { const base = name.split('#')[0]; if (!PARTS[base] && !ensureDoorPart(base)) continue; const a = lists[name]; const td = treeDist(base); t.parts.push({ name, a, n: a.length / 8, lods: Math.min(3, PARTS[base].lods), max: PARTS[base].maxDist || (td ? td.max : 0), l0: td ? td.l0 : LOD0, l1: td ? td.l1 : LOD1, far: farOf(base), tree: !!td, roll: base.startsWith('door_roll_') }); }
    if (!t.parts.length) return;
    if (!t.chunk.tiles.size) t.chunk.sphere.center.y = t.parts[0].a[1];
    this.tiles.set(key, t); t.chunk.tiles.add(key); this.mark(t.chunk, t.parts.map((p) => p.name));
  }
  // chunks to sort again (the parts a tile brought or took away); done together a few times a second, not per arriving tile
  mark(c, names) { let D = this.dirty.get(c); if (!D) this.dirty.set(c, D = new Set()); for (const n of names) D.add(n); }
  flush() { for (const [c, D] of this.dirty) this.sortChunk(c, this.last, D); this.dirty.clear(); this.flushed = performance.now(); }
  // re-upload a tile's instances after its arrays were changed in place (a door swinging): only the named parts when given
  refresh(key, names) {
    const t = this.tiles.get(key); if (!t) return; const N = names || t.parts.map((p) => p.name);
    if (this.held) { let D = this.held.get(t.chunk); if (!D) this.held.set(t.chunk, D = new Set()); for (const n of N) D.add(n); return; }
    this.sortChunk(t.chunk, this.last, new Set(N));
  }
  // refreshes inside fn sort each chunk once at the end (a tile's doors all set at once would sort its chunk once per door)
  batch(fn) {
    if (this.held) return fn();
    this.held = new Map();
    try { return fn(); } finally { const H = this.held; this.held = null; for (const [c, D] of H) this.sortChunk(c, this.last, D); }
  }
  removeTile(key) {
    const t = this.tiles.get(key); if (!t) return;
    this.tiles.delete(key); t.chunk.tiles.delete(key); this.mark(t.chunk, t.parts.map((p) => p.name));
  }
  meshSet(c, name, lod, n, group) {
    let L = c.meshes.get(name); if (!L) { L = [null, null, null]; c.meshes.set(name, L); let G = c.groups.get(group); if (!G) c.groups.set(group, G = new Set()); G.add(name); }
    if (L[lod] && L[lod][0].instanceMatrix.count < n) { for (const m of L[lod]) { this.group.remove(m); m.dispose(); dropOwn(m.geometry); } L[lod] = null; }
    if (!L[lod]) {
      const cap = Math.max(16, Math.ceil(n * 1.25));
      L[lod] = this.geometry(name, lod).map(({ geo, mat }) => {
        const m = new THREE.InstancedMesh(ownGeo(geo), mat, cap); m.position.set(c.cx * CH * TILE, 0, c.cz * CH * TILE); m.matrixAutoUpdate = false; m.updateMatrix();
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.boundingSphere = c.sphere; m.count = 0;
        m.castShadow = lod < (name.startsWith('door') ? 1 : 2) && !mat.userData.noCast; m.receiveShadow = true; m.userData.inst = name.split('#')[0] + '@' + lod; if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth;   // a door leaf past 70 m sits in its wall's shadow
        this.group.add(m); this.warmUp(m, mat); return m;
      });
    }
    return L[lod];
  }
  // the first instanced mesh of a material: its instanced shader compiles in the background (precompile, set by the game) and the
  // mesh (and any other made meanwhile) stays hidden until then; drawn at once, the compile stalls the frame (half a second on D3D11)
  warmUp(m, mat) {
    if (!this.precompile) return; const W = this.warm || (this.warm = new Map()); let w = W.get(mat.uuid);
    if (!w) { w = { done: false, wait: [] }; W.set(mat.uuid, w); const fin = () => { w.done = true; for (const q of w.wait) { q.userData.cold = false; q.visible = q.count > 0; } w.wait = []; }; w.wait.push(m); m.userData.cold = true; this.precompile(m).then(fin, fin); }
    else if (!w.done) { w.wait.push(m); m.userData.cold = true; }
  }
  // distribute a chunk's instances over the detail levels by distance from the viewer (all parts, or only those in `only`)
  sortChunk(c, cam, only = null) {
    const og = only ? new Set([...only].map(groupOf)) : null, by = new Map();
    for (const key of [...c.tiles].sort()) for (const p of this.tiles.get(key).parts) { const g = groupOf(p.name); if (og && !og.has(g)) continue; let L = by.get(g); if (!L) by.set(g, L = []); L.push([this.tiles.get(key), p]); }
    for (const g of c.groups.keys()) if (!by.has(g) && (!og || og.has(g))) by.set(g, []);
    const ox = c.cx * CH * TILE, oz = c.cz * CH * TILE;
    for (const [g, list] of by) {
      const total = list.reduce((s, [, p]) => s + p.n, 0), cnt = new Map();
      for (const [t, p] of list) {
        const a = p.a, dx = t.tx * TILE - ox, dz = t.tz * TILE - oz, cx = cam.x - t.tx * TILE, cz = cam.z - t.tz * TILE, sets = [null, null, null];
        const K = p.tree ? INST_LOD.trees : INST_LOD.kit, l0 = p.l0 * K, l1 = p.l1 * K, mx = p.max * (p.tree ? INST_LOD.trees : 1);
        for (let i = 0; i < p.n; i++) {
          const o = i * 8, d2 = (a[o] - cx) ** 2 + (a[o + 2] - cz) ** 2; if (mx && d2 > mx * mx) continue; let lod = d2 < l0 * l0 ? 0 : d2 < l1 * l1 ? 1 : 2; if (lod >= p.lods) lod = p.lods - 1;
          const far = p.far && lod >= p.far.lod, mn = far ? p.far.name : p.name, ck = mn + '#' + lod;
          const set = sets[lod] || (sets[lod] = this.meshSet(c, mn, lod, total, g)); const k = cnt.get(ck) || 0; cnt.set(ck, k + 1);
          const s = a[o + 4], sw = p.roll ? 1 : s, sx = far ? s * p.far.sx : sw, sy = far ? s * p.far.sy : s, co = Math.cos(a[o + 3]), si = Math.sin(a[o + 3]);   // a roller shutter's scale is its height only (tilebuild.js leafPose)
          _m.set(co * sx, 0, si * sw, a[o] + dx, 0, sy, 0, a[o + 1], -si * sx, 0, co * sw, a[o + 2] + dz, 0, 0, 0, 1); const fc = far && p.far.col; _c.setRGB(fc ? a[o + 5] * fc[0] : a[o + 5], fc ? a[o + 6] * fc[1] : a[o + 6], fc ? a[o + 7] * fc[2] : a[o + 7]);
          for (const m of set) { m.setMatrixAt(k, _m); m.setColorAt(k, _c); }
        }
      }
      const G = c.groups.get(g); if (!G) continue;
      for (const mn of G) { const L = c.meshes.get(mn); for (let l = 0; l < 3; l++) if (L[l]) { const n = cnt.get(mn + '#' + l) || 0; for (const m of L[l]) { m.count = n; m.visible = n > 0 && !m.userData.cold; if (n) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } } } }
    }
  }
  // the distance scales changed: every chunk sorts again at the next update
  relod() { this.last.set(1e9, 0, 0); for (const c of this.chunks.values()) c.zone = -1; }
  update(cam) {
    if (Math.abs(cam.x - this.last.x) + Math.abs(cam.z - this.last.z) < 7) { if (this.dirty.size && !(performance.now() - this.flushed < 250)) this.flush(); return; }
    this.last.copy(cam);
    for (const c of this.chunks.values()) {
      const x0 = c.cx * CH * TILE, z0 = c.cz * CH * TILE, S = CH * TILE;
      const d = Math.hypot(Math.max(x0 - cam.x, 0, cam.x - x0 - S), Math.max(z0 - cam.z, 0, cam.z - z0 - S));
      const K = Math.max(INST_LOD.kit, INST_LOD.trees), zone = d < LOD0 * K ? 0 : d < LOD1 * K ? 1 : 2;
      if (this.dirty.has(c) || (c.tiles.size && (zone < 2 || c.zone !== zone))) { this.sortChunk(c, cam); c.zone = zone; }
    }
    this.dirty.clear(); this.flushed = performance.now();
  }
}
