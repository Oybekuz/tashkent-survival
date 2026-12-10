// Static tile meshes merged per material over CH x CH tiles (3 x 3): the whole-tile kits of middle and far tiles (detail 1 and 2) and every
// tile's street meshes. One draw per material per chunk instead of one per tile. Each tile keeps its own meshes as the source: a
// new or changed tile is drawn by itself until its chunk is merged again (once the chunk has been quiet for a moment), and a tile
// that leaves is collapsed out of the merged mesh at once, so nothing goes missing or doubles in between.
import * as THREE from 'three';
import { TILE } from './tilebuild.js';
import { standIns, plainCaster, collapse } from './shadowproxy.js';
import { fastSphere } from './bounds.js';

const CH = (() => { try { const q = new URLSearchParams(location.search).get('kch'); return q !== null && +q >= 0 ? Math.floor(+q) : 3; } catch (e) { return 3; } })();   // ?kch=0: off
const QUIET = 600;
const STD = new Set(['position', 'normal', 'uv', 'color']);                         // ms a chunk must go unchanged before it is merged again

export class KitMerge {
  constructor(group, shadows) { this.group = group; this.shadows = shadows; this.chunks = new Map(); this.on = CH > 0; }
  // a tile's meshes of one kind ('kit', 'street'): call whenever they were replaced (an empty list when gone) or edited in place
  set(t, kind, meshes) {
    if (!this.on) return;
    const k = Math.floor(t.tx / CH) + '_' + Math.floor(t.tz / CH), id = t.tx + '_' + t.tz + ':' + kind; let c = this.chunks.get(k);
    if (!c) { if (!meshes.length) return; c = { cx: Math.floor(t.tx / CH), cz: Math.floor(t.tz / CH), members: new Map(), merged: [], changed: 0 }; this.chunks.set(k, c); }
    this.cut(c, id);
    if (meshes.length) c.members.set(id, { tx: t.tx, tz: t.tz, meshes }); else c.members.delete(id);
    for (const m of meshes) m.visible = true;
    c.changed = performance.now(); c.ver = (c.ver || 0) + 1;           // ver: a merge in progress (steps) is given up
    if (!c.members.size) { this.clear(c); this.chunks.delete(k); }
  }
  // collapse one member's vertices in the merged meshes (its triangles vanish until the chunk is merged again)
  cut(c, id) {
    for (const S of c.stand || []) { const r = S.ranges.get(id); if (r) { S.ranges.delete(id); collapse(S.mesh, r); } }
    for (const M of c.merged) {
      const r = M.ranges.get(id); if (!r) continue; M.ranges.delete(id);
      const pa = M.mesh.geometry.attributes.position, P = pa.array;
      for (let v = r[0] + 1; v < r[1]; v++) { P[v * 3] = P[r[0] * 3]; P[v * 3 + 1] = P[r[0] * 3 + 1]; P[v * 3 + 2] = P[r[0] * 3 + 2]; }
      pa.addUpdateRange(r[0] * 3, (r[1] - r[0]) * 3); pa.needsUpdate = true;
    }
  }
  clear(c) {
    for (const M of c.merged) { this.group.remove(M.mesh); M.mesh.geometry.dispose(); } c.merged = [];
    for (const S of c.stand || []) { this.shadows.remove(S.mesh); S.mesh.geometry.dispose(); } c.stand = [];
  }
  // the plain materials of a merged chunk cast through one stand-in per side setting (until then the merged meshes cast)
  stand(c) {
    c.standDue = false; const ox = c.cx * CH * TILE, oz = c.cz * CH * TILE;
    c.stand = standIns(c.merged.filter((M) => plainCaster(M.mesh)).map((M) => ({ m: M.mesh, sub: M.ranges })), true);
    for (const S of c.stand) { S.mesh.position.set(ox, 0, oz); S.mesh.updateMatrix(); this.shadows.add(S.mesh); }
    for (const M of c.merged) if (plainCaster(M.mesh)) { M.mesh.castShadow = false; M.mesh.userData.viaStandIn = true; }   // (sky occlusion still counts it)
  }
  update() {
    if (!this.on) return; const now = performance.now();
    if (this.job) { try { if (this.job.next().done) this.job = null; } catch (e) { this.job = null; console.error(e); } return; }   // a merge in progress
    for (const c of this.chunks.values()) if (c.standDue) { this.stand(c); return; }
    for (const c of this.chunks.values()) if (c.changed && now - c.changed > QUIET) { c.changed = 0; this.job = this.steps(c); return; }   // one chunk at a time
  }
  merge(c) { for (const _ of this.steps(c)); }
  // in steps of about 150k vertices (update runs one a frame): the merged meshes are built off the scene and replace the old ones
  // at the end; given up when a member changes or the chunk goes meanwhile (it is merged again once quiet)
  *steps(c) {
    const ver = c.ver, key = c.cx + '_' + c.cz, out = []; let done = 0;
    const ox = c.cx * CH * TILE, oz = c.cz * CH * TILE, byMat = new Map();
    for (const [id, mb] of [...c.members].sort((a, b) => (a[0] < b[0] ? -1 : 1))) for (const m of mb.meshes) {
      let L = byMat.get(m.material); if (!L) byMat.set(m.material, L = []); L.push({ id, m, dx: mb.tx * TILE - ox, dz: mb.tz * TILE - oz });
    }
    for (const [mat, L] of byMat) {
      let nv = 0, ni = 0; for (const e of L) { nv += e.m.geometry.attributes.position.count; ni += e.m.geometry.index.count; }
      const a0 = L[0].m.geometry.attributes, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
      const col = new a0.color.array.constructor(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), ranges = new Map();
      const extra = Object.keys(a0).filter((k) => !STD.has(k)).map((k) => ({ k, a: new a0[k].array.constructor(nv * a0[k].itemSize), n: a0[k].itemSize, norm: a0[k].normalized }));   // kmat (texture-array materials)
      let v = 0, i = 0;
      for (const e of L) {
        const g = e.m.geometry, A = g.attributes, n = A.position.count, P = A.position.array, I = g.index.array;
        for (let j = 0; j < n; j++) { pos[(v + j) * 3] = P[j * 3] + e.dx; pos[(v + j) * 3 + 1] = P[j * 3 + 1]; pos[(v + j) * 3 + 2] = P[j * 3 + 2] + e.dz; }
        nor.set(A.normal.array, v * 3); uv.set(A.uv.array, v * 2); col.set(A.color.array, v * 3); for (const x of extra) x.a.set(A[x.k].array, v * x.n);
        for (let j = 0; j < I.length; j++) idx[i + j] = I[j] + v;
        const r = ranges.get(e.id); ranges.set(e.id, r ? [Math.min(r[0], v), v + n] : [v, v + n]);   // a member's meshes of one material sit together
        v += n; i += I.length;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3, a0.color.normalized)); g.setIndex(new THREE.BufferAttribute(idx, 1)); fastSphere(g);
      for (const x of extra) g.setAttribute(x.k, new THREE.BufferAttribute(x.a, x.n, x.norm));
      const src = L[0].m, m = new THREE.Mesh(g, mat); m.position.set(ox, 0, oz); m.matrixAutoUpdate = false; m.updateMatrix();
      m.castShadow = src.castShadow; m.receiveShadow = src.receiveShadow; m.renderOrder = src.renderOrder; if (src.customDepthMaterial) m.customDepthMaterial = src.customDepthMaterial;
      out.push({ mesh: m, ranges });
      if ((done += nv) > 150000) { done = 0; yield; if (c.ver !== ver || this.chunks.get(key) !== c) { for (const M of out) M.mesh.geometry.dispose(); return; } }
    }
    if (this.precompile && out.length) {                       // (the game sets it: World.precompile) shaders first, in the background
      const tmp = new THREE.Group(); for (const M of out) tmp.add(M.mesh);
      let ready = false; const t1 = performance.now(); this.precompile(tmp).then(() => { ready = true; }, () => { ready = true; });
      while (!ready && performance.now() - t1 < 10000) { yield; if (c.ver !== ver || this.chunks.get(key) !== c) { for (const M of out) M.mesh.geometry.dispose(); return; } }
    }
    this.clear(c); for (const M of out) this.group.add(M.mesh); c.merged = out;
    if (this.shadows) c.standDue = true;     // its shadow stand-ins come a frame later (the merge is enough work for one)
    for (const mb of c.members.values()) for (const m of mb.meshes) { m.visible = false; m.geometry.dispose(); }   // GPU copy freed; the arrays stay as the source
  }
}
