// Plane trees (chinor): branching tube skeleton + instanced alpha-to-coverage leaf sprays; also ground litter and weeds.
import * as THREE from 'three';
import { RNG, canvas } from './util.js';
import { U } from './mats.js';

function leafPath(g, s) {      // a five-lobed plane leaf, tip up, size s, origin at the petiole
  const L = [[-1.25, 0.52], [-0.62, 0.86], [0, 1.0], [0.62, 0.86], [1.25, 0.52]];
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-0.16 * s, -0.02 * s);
  let prev = null;
  for (let i = 0; i < L.length; i++) {
    const [a, r] = L[i]; const tx = Math.sin(a) * r * s, ty = -Math.cos(a) * r * s - 0.12 * s;
    if (prev !== null) { const am = (prev + a) / 2; g.lineTo(Math.sin(am) * 0.44 * s, -Math.cos(am) * 0.44 * s - 0.1 * s); }
    const w = 0.2 * s; const nx = Math.cos(a), ny = Math.sin(a);
    g.lineTo(tx * 0.62 - nx * w, ty * 0.62 - ny * w + 0.0); g.lineTo(tx * 0.8 - nx * w * 0.9, ty * 0.8 - ny * w * 0.9); g.lineTo(tx, ty); g.lineTo(tx * 0.8 + nx * w * 0.9, ty * 0.8 + ny * w * 0.9); g.lineTo(tx * 0.62 + nx * w, ty * 0.62 + ny * w);
    prev = a;
  }
  g.lineTo(0.16 * s, -0.02 * s); g.closePath();
}
function drawLeaf(g, R, x, y, rot, s, hue, light) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = `hsl(${hue},${R.range(34, 50)}%,${light}%)`; leafPath(g, s); g.fill();
  g.strokeStyle = `hsla(${hue - 8},45%,${light + 13}%,0.75)`; g.lineWidth = Math.max(1, s * 0.022);
  for (const a of [-1.25, -0.62, 0, 0.62, 1.25]) { g.beginPath(); g.moveTo(0, -0.05 * s); g.lineTo(Math.sin(a) * 0.86 * (a === 0 ? 1 : 0.8) * s, -Math.cos(a) * 0.86 * (a === 0 ? 1 : 0.8) * s - 0.1 * s); g.stroke(); }
  g.restore();
}
export function leafTexture(aniso) {
  const S = 1024, c = canvas(S, S, (g) => {
    const R = RNG(4242);
    for (let cell = 0; cell < 3; cell++) {
      const ox = (cell % 2) * 512, oy = Math.floor(cell / 2) * 512;
      g.save(); g.beginPath(); g.rect(ox + 2, oy + 2, 508, 508); g.clip();
      // twig
      g.strokeStyle = '#4a3c2a'; g.lineWidth = 5; g.beginPath(); g.moveTo(ox + 256, oy + 500); g.quadraticCurveTo(ox + 256 + R.range(-40, 40), oy + 300, ox + 256 + R.range(-50, 50), oy + 120); g.stroke();
      const n = 34;
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
        const t = i / (n - 1); const side = i % 2 ? 1 : -1;
        const x = ox + 256 + side * R.range(10, 200) * (0.6 + 0.4 * Math.sin(t * 3.0)), y = oy + 452 - t * 372 + R.range(-36, 36);
        const sz = R.range(58, 88) * (pass ? 0.95 : 1.0);
        drawLeaf(g, R, x, y, side * R.range(0.2, 1.3) + R.range(-0.3, 0.3), sz, R.range(82, 104), pass ? R.range(24, 38) : R.range(13, 21));
      }
      g.restore();
    }
    // cell 3: one leaf (ground litter)
    drawLeaf(g, RNG(1), 512 + 256, 512 + 470, 0, 400, 60, 46);
  });
  const g = c.getContext('2d'); const img = g.getImageData(0, 0, S, S); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 10) { d[i] = 50; d[i + 1] = 74; d[i + 2] = 32; } }
  // flip rows: DataTexture has no flipY
  const out = new Uint8Array(d.length); for (let y = 0; y < S; y++) out.set(d.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
  const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

// material for every foliage card: per-instance shading normal, baked exposure, back-lit translucency
export function cardMaterial(map, { trans = 1, alphaTest = 0.4 } = {}) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSunDir = U.uSunDir; s.uniforms.uSunCol = U.uSunCol; s.uniforms.uLeafTint = U.uLeafTint; s.uniforms.uTrans = U.uTrans;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aN; attribute vec3 aInfo; varying float vExpo; varying vec3 vWN; varying vec3 vWP;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * 0.5 + aInfo.yz; vExpo = aInfo.x; vWN = aN;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = aN;')
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * aN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uLeafTint; uniform float uTrans; varying float vExpo; varying vec3 vWN; varying vec3 vWP;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float distA = length(vWP - cameraPosition);
        diffuseColor.a *= 1.0 + smoothstep(25.0, 110.0, distA) * 0.55;            // keep crowns from thinning out in the mips
        diffuseColor.rgb *= uLeafTint * mix(0.34, 1.0, vExpo);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 Vw = normalize(cameraPosition - vWP);
        float through = 0.15 + 0.85 * pow(max(dot(Vw, -uSunDir), 0.0), 2.0);
        float sunny = clamp(dot(normalize(vWN), uSunDir) * 0.5 + 0.65, 0.0, 1.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.35, 1.25, 0.35) * uSunCol * (${trans.toFixed(2)} * uTrans * through * sunny * vExpo * vExpo);`);
  };
  m.customProgramCacheKey = () => 'card' + trans;
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 });
  d.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aInfo;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * 0.5 + aInfo.yz;'); };
  m.userData.depth = d;
  return m;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
export class CardSet {      // collects cards, builds one InstancedMesh
  constructor() { this.mats = []; this.aN = []; this.info = []; this.col = []; }
  add(pos, normal, size, shadeN, expo, cell, color, spin = 0) {
    _q.setFromUnitVectors(_z, normal); if (spin) _q.multiply(new THREE.Quaternion().setFromAxisAngle(_z, spin));
    _m.compose(pos, _q, _s.set(size, size, size)); this.mats.push(..._m.elements);
    this.aN.push(shadeN.x, shadeN.y, shadeN.z); this.info.push(expo, (cell % 2) * 0.5, cell < 2 ? 0.5 : 0.0); this.col.push(color.r, color.g, color.b);
  }
  build(material, opts = {}) {
    const g = new THREE.PlaneGeometry(1, 1); if (opts.pivotBottom) g.translate(0, 0.5, 0);
    const n = this.aN.length / 3; const mesh = new THREE.InstancedMesh(g, material, n);
    mesh.instanceMatrix.array.set(this.mats); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.col), 3);
    g.setAttribute('aN', new THREE.InstancedBufferAttribute(new Float32Array(this.aN), 3)); g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(this.info), 3));
    mesh.castShadow = opts.cast ?? true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.customDepthMaterial = material.userData.depth;
    return mesh;
  }
}

// ---- wood
class Wood {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  tube(pts, radii, radial, v0 = 0) {
    const base = this.pos.length / 3; const n = pts.length; const T = new THREE.Vector3(), N = new THREE.Vector3(), Bn = new THREE.Vector3(); let ref = new THREE.Vector3(1, 0, 0.2).normalize(); let v = v0;
    for (let i = 0; i < n; i++) {
      T.copy(pts[Math.min(i + 1, n - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
      N.copy(ref).addScaledVector(T, -ref.dot(T)).normalize(); Bn.crossVectors(T, N); ref.copy(N);
      if (i) v += pts[i].distanceTo(pts[i - 1]);
      for (let k = 0; k <= radial; k++) {
        const a = k / radial * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); const r = radii[i];
        this.pos.push(pts[i].x + (N.x * c + Bn.x * s) * r, pts[i].y + (N.y * c + Bn.y * s) * r, pts[i].z + (N.z * c + Bn.z * s) * r);
        this.nor.push(N.x * c + Bn.x * s, N.y * c + Bn.y * s, N.z * c + Bn.z * s); this.uv.push(k / radial * Math.max(1, Math.round(r * 5)), v);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < radial; k++) { const a = base + i * (radial + 1) + k, b = a + radial + 1; this.idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.pos.length).fill(1), 3)); g.setIndex(this.idx);
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
  }
}

function perp(d, R) { const a = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5); a.addScaledVector(d, -a.dot(d)); return a.normalize(); }

export function buildTrees(list, barkMat, leafMat, tintBase, reject) {
  const wood = new Wood(), cards = new CardSet(); const col = new THREE.Color();
  for (const t of list) {
    const R = RNG(t.seed); const base = new THREE.Vector3(t.x, t.y ?? 0.1, t.z); const H = t.h, CR = t.r; const k = H / 15;
    const forkH = t.fork ?? R.range(4.6, 6.2) * k; const cc = new THREE.Vector3(t.x + (t.lean?.[0] ?? 0), forkH + (H - forkH) * 0.52, t.z + (t.lean?.[1] ?? 0));
    const treeTint = [R.range(0.86, 1.1), R.range(0.9, 1.1), R.range(0.75, 1.05)]; const dens = t.dens ?? 1;
    const leaf = (p, sz) => {
      if (reject && reject(p, R)) return;
      const out = _p.copy(p).sub(cc); out.y *= 1.25; const dist = out.length() / CR; out.normalize();
      const sn = new THREE.Vector3(out.x + (R() - 0.5) * 0.7, out.y + 0.45 + (R() - 0.5) * 0.5, out.z + (R() - 0.5) * 0.7).normalize();
      const n = new THREE.Vector3(out.x * 0.5 + (R() - 0.5) * 1.4, out.y * 0.5 + 0.35 + (R() - 0.5) * 1.2, out.z * 0.5 + (R() - 0.5) * 1.4).normalize();
      const expo = THREE.MathUtils.clamp(0.25 + dist * 0.62 + out.y * 0.22 + (R() - 0.5) * 0.2, 0.08, 1);
      const v = R.range(0.68, 1.22); col.setRGB(tintBase.r * treeTint[0] * v, tintBase.g * treeTint[1] * v, tintBase.b * treeTint[2] * v);
      const nf = n.clone(); if (nf.dot(sn) < 0) nf.negate(); sn.multiplyScalar(0.62).addScaledVector(nf, 0.5).normalize();
      const yl = 1 + 0.35 * Math.max(0, expo - 0.6); col.r *= yl * 1.04; col.g *= yl;
      cards.add(p.clone(), n, sz, sn, expo, R.int(0, 2), col, R() * 6.28);
    };
    const grow = (p0, dir, len, r0, depth) => {
      const segs = depth === 0 ? 7 : depth === 1 ? 6 : 4; const pts = [p0.clone()], radii = [r0 * (depth === 0 ? 1.32 : 1)]; const d = dir.clone(); const p = p0.clone();
      for (let s = 1; s <= segs; s++) {
        const j = depth === 0 ? 0.05 : depth === 1 ? 0.2 : 0.3; d.x += (R() - 0.5) * j; d.y += (R() - 0.5) * j + (depth === 1 ? 0.07 : depth === 2 ? 0.02 : -0.03); d.z += (R() - 0.5) * j;
        if (depth >= 1) { const toC = _p.copy(p).sub(cc); const far = toC.length() / CR; if (far > 0.95) d.addScaledVector(toC.normalize(), -0.35 * (far - 0.95) * 4); }
        d.normalize(); p.addScaledVector(d, len / segs); pts.push(p.clone());
        const tt = s / segs; radii.push(r0 * (depth === 0 ? (1 - 0.22 * tt) * (1 + 0.32 * Math.pow(1 - tt, 6)) : 1 - 0.6 * tt));
        if (depth >= 2 && tt > 0.2) { const nl = Math.round((depth === 3 ? 5.2 : 2.4) * dens * (0.6 + R())); for (let q = 0; q < nl; q++) leaf(new THREE.Vector3(p.x + (R() - 0.5) * 1.7, p.y + (R() - 0.5) * 1.3, p.z + (R() - 0.5) * 1.7), R.range(0.8, 1.3) * (t.card ?? 1)); }
      }
      if (depth === 3 && reject && reject(p, R) && reject(pts[2], R)) return;      // no bare twigs inside the sight-line window
      wood.tube(pts, radii, depth === 0 ? 12 : depth === 1 ? 7 : depth === 2 ? 5 : 3);
      if (depth === 3) { for (let q = 0; q < Math.round(6 * dens); q++) leaf(new THREE.Vector3(p.x + (R() - 0.5) * 1.4, p.y + (R() - 0.5) * 1.1, p.z + (R() - 0.5) * 1.4), R.range(0.85, 1.35) * (t.card ?? 1)); return; }
      const nCh = depth === 0 ? R.int(3, 4) : depth === 1 ? R.int(3, 4) : R.int(2, 3); const a0 = R() * 6.28;
      for (let c = 0; c < nCh; c++) {
        if (depth === 0) {
          const az = a0 + c / nCh * Math.PI * 2 + R.range(-0.3, 0.3), el = R.range(0.38, 0.8);
          const cd = new THREE.Vector3(Math.cos(az) * Math.sin(el), Math.cos(el), Math.sin(az) * Math.sin(el)); if (t.lean) cd.add(new THREE.Vector3(t.lean[0], 0, t.lean[1]).multiplyScalar(0.06)).normalize();
          grow(pts[segs - (c % 2)].clone(), cd, (H - forkH) * R.range(0.62, 0.8), r0 * R.range(0.5, 0.62), 1);
        } else {
          const ti = Math.max(1, Math.round(segs * R.range(0.4, 1.0))); const cd = d.clone().multiplyScalar(0.75).add(perp(d, R).multiplyScalar(R.range(0.5, 0.95))).normalize(); if (depth === 1) cd.y = Math.abs(cd.y) * 0.6 + 0.12; cd.normalize();
          grow(pts[ti].clone(), cd, len * R.range(0.5, 0.72), radii[ti] * R.range(0.5, 0.66), depth + 1);
        }
      }
    };
    const td = new THREE.Vector3((t.lean?.[0] ?? 0) * 0.04 + (R() - 0.5) * 0.06, 1, (t.lean?.[1] ?? 0) * 0.04 + (R() - 0.5) * 0.06).normalize();
    grow(base.clone().setY(base.y - 0.25), td, forkH + 0.25, t.tr ?? 0.31 * k * R.range(0.9, 1.15), 0);
  }
  const woodMesh = wood.mesh(barkMat); const leafMesh = cards.build(leafMat);
  return { woodMesh, leafMesh, count: cards.aN.length / 3 };
}

// weeds / dry grass tufts texture
export function tuftTexture(aniso) {
  const S = 256; const c = canvas(S * 2, S * 2, (g) => {
    const R = RNG(88);
    for (let cell = 0; cell < 4; cell++) {
      const ox = (cell % 2) * S, oy = Math.floor(cell / 2) * S; g.save(); g.beginPath(); g.rect(ox + 1, oy + 1, S - 2, S - 2); g.clip();
      const n = cell === 3 ? 26 : 46;
      for (let i = 0; i < n; i++) {
        const x0 = ox + S / 2 + R.range(-40, 40), y0 = oy + S - 2; const h = R.range(70, 235) * (cell === 3 ? 0.6 : 1), lean = R.range(-80, 80);
        g.strokeStyle = `hsl(${R.range(44, 86)},${R.range(22, 40)}%,${R.range(20, 40)}%)`; g.lineWidth = R.range(2.0, 4.5);
        g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0 + lean * 0.2, y0 - h * 0.6, x0 + lean, y0 - h); g.stroke();
        if (cell === 2 && R.chance(0.4)) { g.fillStyle = 'hsl(48,48%,58%)'; g.beginPath(); g.ellipse(x0 + lean, y0 - h, 4, 11, lean * 0.01, 0, 7); g.fill(); }
      }
      g.restore();
    }
  });
  const g = c.getContext('2d'); const img = g.getImageData(0, 0, S * 2, S * 2); const d = img.data; const W = S * 2;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 10) { d[i] = 120; d[i + 1] = 118; d[i + 2] = 62; }
  const out = new Uint8Array(d.length); for (let y = 0; y < W; y++) out.set(d.subarray((W - 1 - y) * W * 4, (W - y) * W * 4), y * W * 4);
  const t = new THREE.DataTexture(out, W, W, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}
