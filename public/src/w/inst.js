// GPU-instanced kit objects (trees, lamps, street furniture). Each tile hands over its instance lists; every instance is drawn at the
// detail level its distance calls for, re-sorted whenever the viewer has moved a few metres.
import * as THREE from 'three';
import { TILE } from './tilebuild.js';
import { getPart, PARTS } from '../kit/index.js';
import { MATERIALS } from '../kit/materials.js';
import { ensureDoorPart } from '../kit/doors.js';

const LOD0 = 70, LOD1 = 300;            // metres: full detail / simplified / silhouette
const _m = new THREE.Matrix4(), _c = new THREE.Color();

export class Instances {
  constructor(scene, mats) { this.scene = scene; this.mats = mats; this.tiles = new Map(); this.geo = new Map(); this.last = new THREE.Vector3(1e9, 0, 0); this.group = new THREE.Group(); scene.add(this.group); }
  geometry(name, lod) {
    const key = name + '#' + lod; let g = this.geo.get(key);
    if (!g) {
      const [base, tag] = name.split('#');            // 'street_lamp_arm#5': the lamp's lit materials belong to power district 5
      const part = getPart(base, lod); g = [];
      for (const k in part.meshes) {
        const s = part.meshes[k]; const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); bg.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3)); bg.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
        bg.setAttribute('color', new THREE.BufferAttribute(s.col, 3, true)); bg.setIndex(new THREE.BufferAttribute(s.idx, 1));
        g.push({ geo: bg, mat: this.mats.kitMat(tag !== undefined && MATERIALS[k] && MATERIALS[k].emissive ? k + '#' + tag : k) });
      }
      this.geo.set(key, g);
    }
    return g;
  }
  setTile(key, tx, tz, lists) {
    this.removeTile(key);
    const t = { tx, tz, parts: [], sphere: new THREE.Sphere(new THREE.Vector3(TILE / 2, 0, TILE / 2), TILE) };
    for (const name in lists) { const base = name.split('#')[0]; if (!PARTS[base] && !ensureDoorPart(base)) continue; const a = lists[name]; t.parts.push({ name, a, n: a.length / 8, lods: Math.min(3, PARTS[base].lods), max: PARTS[base].maxDist || 0, meshes: [null, null, null] }); if (t.parts.length === 1) t.sphere.center.y = a[1]; }
    if (t.parts.length) { this.tiles.set(key, t); this.sort(t, this.last); }
  }
  // re-upload a tile's instances after its arrays were changed in place (a door swinging)
  refresh(key) { const t = this.tiles.get(key); if (t) this.sort(t, this.last); }
  removeTile(key) {
    const t = this.tiles.get(key); if (!t) return;
    for (const p of t.parts) for (const set of p.meshes) if (set) for (const m of set) { this.group.remove(m); m.dispose(); }
    this.tiles.delete(key);
  }
  meshSet(t, p, lod) {
    if (!p.meshes[lod]) {
      p.meshes[lod] = this.geometry(p.name, lod).map(({ geo, mat }) => {
        const m = new THREE.InstancedMesh(geo, mat, p.n); m.position.set(t.tx * TILE, 0, t.tz * TILE); m.matrixAutoUpdate = false; m.updateMatrix();
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(p.n * 3), 3); m.boundingSphere = t.sphere; m.count = 0;
        m.castShadow = lod < 2 && !mat.userData.noCast; m.receiveShadow = true; if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
        this.group.add(m); return m;
      });
    }
    return p.meshes[lod];
  }
  // distribute a tile's instances over the detail levels by distance from the viewer
  sort(t, cam) {
    const cx = cam.x - t.tx * TILE, cz = cam.z - t.tz * TILE;
    for (const p of t.parts) {
      const cnt = [0, 0, 0]; const a = p.a; const sets = [null, null, null];
      for (let i = 0; i < p.n; i++) {
        const o = i * 8, d2 = (a[o] - cx) ** 2 + (a[o + 2] - cz) ** 2; if (p.max && d2 > p.max * p.max) continue; let lod = d2 < LOD0 * LOD0 ? 0 : d2 < LOD1 * LOD1 ? 1 : 2; if (lod >= p.lods) lod = p.lods - 1;
        const set = sets[lod] || (sets[lod] = this.meshSet(t, p, lod)); const k = cnt[lod]++;
        const c = Math.cos(a[o + 3]) * a[o + 4], s = Math.sin(a[o + 3]) * a[o + 4];
        _m.set(c, 0, s, a[o], 0, a[o + 4], 0, a[o + 1], -s, 0, c, a[o + 2], 0, 0, 0, 1); _c.setRGB(a[o + 5], a[o + 6], a[o + 7]);
        for (const m of set) { m.setMatrixAt(k, _m); m.setColorAt(k, _c); }
      }
      for (let l = 0; l < 3; l++) if (p.meshes[l]) for (const m of p.meshes[l]) { m.count = cnt[l]; m.visible = cnt[l] > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    }
  }
  update(cam) {
    if (Math.abs(cam.x - this.last.x) + Math.abs(cam.z - this.last.z) < 7) return;
    this.last.copy(cam);
    for (const t of this.tiles.values()) {
      const dx = Math.max(t.tx * TILE - cam.x, 0, cam.x - (t.tx + 1) * TILE), dz = Math.max(t.tz * TILE - cam.z, 0, cam.z - (t.tz + 1) * TILE); const d = Math.hypot(dx, dz);
      const zone = d < LOD0 ? 0 : d < LOD1 ? 1 : 2;
      if (zone < 2 || t.zone !== zone) { this.sort(t, cam); t.zone = zone; }
    }
  }
}
