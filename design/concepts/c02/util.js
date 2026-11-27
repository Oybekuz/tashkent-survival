// Shared helpers: seeded RNG, canvas textures, a batching geometry builder.
import * as THREE from 'three';

export function RNG(seed) {
  let s = seed >>> 0;
  const r = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => Math.floor(r.range(a, b + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.chance = (p) => r() < p;
  return r;
}

export function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); draw(g, w, h); return c;
}
export function canvasTex(w, h, draw, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas(w, h, draw));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
// speckle / grime helper for canvases
export function grime(g, w, h, R, n, colors, amin, amax, smin, smax) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = R.range(amin, amax); g.fillStyle = R.pick(colors);
    const s = R.range(smin, smax); g.beginPath(); g.ellipse(R() * w, R() * h, s, s * R.range(0.4, 1.6), R() * 3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
}

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color();

// Accumulates geometry per material key; UVs are in metres (materials set texture.repeat = 1 / tile size).
export class Batch {
  constructor() { this.b = new Map(); this.m = new THREE.Matrix4(); this.nm = new THREE.Matrix3(); this.stack = []; }
  setMatrix(m) { this.m.copy(m); this.nm.getNormalMatrix(this.m); }
  push(m) { this.stack.push(this.m.clone()); this.m.multiply(m); this.nm.getNormalMatrix(this.m); }
  pop() { this.m.copy(this.stack.pop()); this.nm.getNormalMatrix(this.m); }
  _get(k) { let o = this.b.get(k); if (!o) { o = { pos: [], nor: [], uv: [], col: [], idx: [] }; this.b.set(k, o); } return o; }
  _vert(o, x, y, z, nx, ny, nz, u, v, col) {
    _v.set(x, y, z).applyMatrix4(this.m); _n.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    o.pos.push(_v.x, _v.y, _v.z); o.nor.push(_n.x, _n.y, _n.z); o.uv.push(u, v); o.col.push(col.r, col.g, col.b);
  }
  // axis-aligned box in local space. opts: color, only ('xXyYzZ' subset), skip, fit (uv 0..1 per face), uvo [du,dv]
  box(k, x0, y0, z0, x1, y1, z1, opts = {}) {
    const o = this._get(k); const col = _c.set(opts.color ?? 0xffffff);
    const only = opts.only, skip = opts.skip || ''; const fit = opts.fit; const s = opts.uvs || 1;
    const F = [
      ['X', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], (p) => [-p[2], p[1]]],
      ['x', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], (p) => [p[2], p[1]]],
      ['Y', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], (p) => (opts.swapY ? [-p[2], p[0]] : [p[0], -p[2]])],
      ['y', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], (p) => [p[0], p[2]]],
      ['Z', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], (p) => [p[0], p[1]]],
      ['z', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], (p) => [-p[0], p[1]]],
    ];
    const fuv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [id, a, b, c, d, n, uvf] of F) {
      if (only ? !only.includes(id) : skip.includes(id)) continue;
      const base = o.pos.length / 3; const P = [a, b, c, d];
      for (let i = 0; i < 4; i++) {
        const uv = fit ? fuv[i] : uvf(P[i]);
        this._vert(o, P[i][0], P[i][1], P[i][2], n[0], n[1], n[2], uv[0] * s, uv[1] * s, col);
      }
      o.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return this;
  }
  // free quad a,b,c,d (counter-clockwise seen from the front), uv fitted 0..1 unless uvs given
  quad(k, a, b, c, d, opts = {}) {
    const o = this._get(k); const col = _c.set(opts.color ?? 0xffffff);
    const e1 = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), e2 = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = e1.cross(e2).normalize(); const base = o.pos.length / 3;
    const uv = opts.uv || [[0, 0], [1, 0], [1, 1], [0, 1]]; const P = [a, b, c, d];
    for (let i = 0; i < 4; i++) this._vert(o, P[i][0], P[i][1], P[i][2], n.x, n.y, n.z, uv[i][0], uv[i][1], col);
    o.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (opts.double) o.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    return this;
  }
  // any BufferGeometry (with position, normal, uv), transformed by mat (local) then the batch matrix
  geom(k, g, mat, color = 0xffffff, uvScale = null) {
    const o = this._get(k); const col = _c.set(color); const base = o.pos.length / 3;
    const p = g.attributes.position, nn = g.attributes.normal, uv = g.attributes.uv;
    const M = mat ? this.m.clone().multiply(mat) : this.m; const NM = new THREE.Matrix3().getNormalMatrix(M);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(M); _n.fromBufferAttribute(nn, i).applyMatrix3(NM).normalize();
      o.pos.push(_v.x, _v.y, _v.z); o.nor.push(_n.x, _n.y, _n.z);
      const su = uvScale ? uvScale[0] : 1, sv = uvScale ? uvScale[1] : 1;
      o.uv.push(uv ? uv.getX(i) * su : 0, uv ? uv.getY(i) * sv : 0);
      if (g.attributes.color) o.col.push(g.attributes.color.getX(i) * col.r, g.attributes.color.getY(i) * col.g, g.attributes.color.getZ(i) * col.b);
      else o.col.push(col.r, col.g, col.b);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) o.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) o.idx.push(base + i);
    return this;
  }
  // cylinder along local Y from y0 to y1 at (x,z)
  cyl(k, x, z, y0, y1, r0, r1, seg = 8, color = 0xffffff) {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, 1, false);
    this.geom(k, g, new THREE.Matrix4().makeTranslation(x, (y0 + y1) / 2, z), color, [Math.PI * 2 * r0, y1 - y0]);
    g.dispose(); return this;
  }
  build(mats, parent, flags = {}) {
    const out = {};
    for (const [k, o] of this.b) {
      if (!o.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
      g.setIndex(o.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(o.idx, 1) : new THREE.Uint16BufferAttribute(o.idx, 1));
      const mat = mats[k]; if (!mat) { console.error('missing material', k); continue; }
      const m = new THREE.Mesh(g, mat); m.name = k;
      m.castShadow = !(mat.userData.noCast || flags.noCast); m.receiveShadow = !mat.userData.noReceive;
      parent.add(m); out[k] = m;
    }
    return out;
  }
}

// GLSL noise shared by several shaders
export const GLSL_NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return s; }
`;
