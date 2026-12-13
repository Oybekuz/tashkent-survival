// Shadow stand-ins: the sun's shadow map needs only positions, so the meshes of many plain (opaque, untextured-for-depth)
// materials can cast as one. A stand-in holds the positions and triangles of a set of meshes, one per side setting (the depth
// pass culls by side); the meshes themselves stop casting. Stand-ins live in a group that is shown only while three draws the
// shadow maps (installShadowPass), so the main pass never draws them. Alpha-tested, foliage and custom-depth materials keep
// casting themselves (their depth needs the texture or their own shader).
import * as THREE from 'three';
import { fastSphere } from './bounds.js';

const MATS = new Map();
function standInMat(src) {
  const key = src.side + ':' + src.shadowSide; let m = MATS.get(key);
  if (!m) { m = new THREE.MeshBasicMaterial({ side: src.side }); m.shadowSide = src.shadowSide; m.name = 'shadowStandIn'; MATS.set(key, m); }
  return m;
}
// can this mesh cast through a stand-in?
export const plainCaster = (m) => m.castShadow && !m.customDepthMaterial && !m.material.alphaTest && !m.material.transparent && !m.material.userData.foliage && !m.material.userData.noCast;
// ... or does already (standIns turned its own casting off; castShadow-based filters elsewhere, as sky occlusion, check viaStandIn too)
export const castsVia = (m) => m.userData.viaStandIn || plainCaster(m);

// entries: [{ m, id, dx, dz, sub }] (meshes in one frame, offset by dx / dz; sub: Map id -> [v0, v1] of a merged mesh); returns [{ mesh, ranges: Map id -> [[v0, v1], ...] }]
// and turns the meshes' own casting off (keep: leave them as they are). The stand-in's position is set by the caller.
export function standIns(entries, keep = false) {
  const by = new Map();
  for (const e of entries) { const k = standInMat(e.m.material); let L = by.get(k); if (!L) by.set(k, L = []); L.push(e); if (!keep) { e.m.castShadow = false; e.m.userData.viaStandIn = true; } }
  const out = [];
  for (const [mat, L] of by) {
    let nv = 0, ni = 0; for (const e of L) { nv += e.m.geometry.attributes.position.count; ni += e.m.geometry.index.count; }
    if (!ni) continue;
    const pos = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), ranges = new Map(); let v = 0, i = 0;
    for (const e of L) {
      const g = e.m.geometry, P = g.attributes.position.array, I = g.index.array, n = g.attributes.position.count;
      if (e.dx || e.dz) for (let j = 0; j < n; j++) { pos[(v + j) * 3] = P[j * 3] + e.dx; pos[(v + j) * 3 + 1] = P[j * 3 + 1]; pos[(v + j) * 3 + 2] = P[j * 3 + 2] + e.dz; }
      else pos.set(P.subarray(0, n * 3), v * 3);
      for (let j = 0; j < I.length; j++) idx[i + j] = I[j] + v;
      if (e.id !== undefined) { let r = ranges.get(e.id); if (!r) ranges.set(e.id, r = []); r.push([v, v + n]); }
      if (e.sub) for (const [id, q] of e.sub) { let r = ranges.get(id); if (!r) ranges.set(id, r = []); r.push([q[0] + v, q[1] + v]); }   // a merged mesh: its members' ranges
      v += n; i += I.length;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); fastSphere(g);
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.receiveShadow = false; mesh.matrixAutoUpdate = false; mesh.userData.standIn = true; mesh.raycast = () => {};
    out.push({ mesh, ranges });
  }
  return out;
}
// collapse ranges of a stand-in (a member left or pieces were hidden): the triangles vanish until it is built again
export function collapse(mesh, list) {
  const pa = mesh.geometry.attributes.position, P = pa.array;
  for (const [a, b] of list) { for (let v = a + 1; v < b; v++) { P[v * 3] = P[a * 3]; P[v * 3 + 1] = P[a * 3 + 1]; P[v * 3 + 2] = P[a * 3 + 2]; } pa.addUpdateRange(a * 3, (b - a) * 3); }
  pa.needsUpdate = true;
}
// ?stand=0: every mesh casts by itself (for comparisons)
export const STAND_ON = (() => { try { return new URLSearchParams(location.search).get('stand') !== '0'; } catch (e) { return true; } })();
// the group of stand-ins is drawn only inside the renderer's shadow pass. Call every frame: the renderer makes a new shadow map
// object when its GPU context comes back after a loss.
export function installShadowPass(renderer, group) {
  group.visible = false; const sm = renderer.shadowMap; if (!sm || sm.__standIns === group) return;
  const orig = sm.render.bind(sm); sm.__standIns = group;
  sm.render = function (...a) { group.visible = true; try { orig(...a); } finally { group.visible = false; } };
}
