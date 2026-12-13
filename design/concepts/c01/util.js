// Shared helpers: seeded RNG, noise, geometry accumulation, canvas textures, PBR sets, and the common material patch.
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.chance = (p) => f() < p;
  return f;
}

// ---- value noise / fbm (CPU, used to paint canvases)
function h2(x, y) { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
export function vnoise(x, y, wrap = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (a) => (wrap ? ((a % wrap) + wrap) % wrap : a);
  const a = h2(w(xi), w(yi)), b = h2(w(xi + 1), w(yi)), c = h2(w(xi), w(yi + 1)), d = h2(w(xi + 1), w(yi + 1));
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4, wrap = 0) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, wrap ? wrap * f : 0); n += a; a *= 0.5; f *= 2; }
  return s / n;
}

// ---- geometry accumulator. Positions are given in a local frame and transformed by .m; UVs are planar in the local frame.
export class Geo {
  constructor(uvScale = 1) { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; this.s = uvScale; this.col = [1, 1, 1]; this.m = null; this.nm = new THREE.Matrix3(); }
  setMatrix(m) { this.m = m; if (m) this.nm.getNormalMatrix(m); return this; }
  color(r, g, b) { if (r.isColor) { this.col = [r.r, r.g, r.b]; } else if (g === undefined) { const c = new THREE.Color(r); this.col = [c.r, c.g, c.b]; } else this.col = [r, g, b]; return this; }
  vert(x, y, z, nx, ny, nz, u, v) {
    if (this.m) {
      const e = this.m.elements, n = this.nm.elements;
      const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
      const NX = n[0] * nx + n[3] * ny + n[6] * nz, NY = n[1] * nx + n[4] * ny + n[7] * nz, NZ = n[2] * nx + n[5] * ny + n[8] * nz;
      const l = Math.hypot(NX, NY, NZ) || 1;
      this.p.push(X, Y, Z); this.n.push(NX / l, NY / l, NZ / l);
    } else { this.p.push(x, y, z); this.n.push(nx, ny, nz); }
    this.uv.push(u, v); this.c.push(this.col[0], this.col[1], this.col[2]);
    return this.p.length / 3 - 1;
  }
  // a,b,c,d counter-clockwise seen from outside. uvs: optional [[u,v] x4]
  quad(a, b, c, d, uvs) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), s = this.s;
    const pts = [a, b, c, d], idx = [];
    for (let k = 0; k < 4; k++) {
      const q = pts[k]; let u, v;
      if (uvs) { u = uvs[k][0]; v = uvs[k][1]; }
      else if (ay >= ax && ay >= az) { u = q[0] / s; v = -q[2] / s; }
      else if (ax >= az) { u = -q[2] * Math.sign(nx) / s; v = q[1] / s; }
      else { u = q[0] * Math.sign(nz) / s; v = q[1] / s; }
      idx.push(this.vert(q[0], q[1], q[2], nx, ny, nz, u, v));
    }
    this.i.push(idx[0], idx[1], idx[2], idx[0], idx[2], idx[3]);
    return this;
  }
  // axis-aligned box in the local frame; skip: string of faces to omit among 'l r d u b f' (‑x +x ‑y +y ‑z +z)
  box(x0, y0, z0, x1, y1, z1, skip = '') {
    if (!skip.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    if (!skip.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!skip.includes('u')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (!skip.includes('d')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    if (!skip.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    if (!skip.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    return this;
  }
  // box whose every face maps to the same uv rectangle [u0,v0,u1,v1]
  boxUV(x0, y0, z0, x1, y1, z1, r, skip = '') {
    const q = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    if (!skip.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], q);
    if (!skip.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], q);
    if (!skip.includes('u')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], q);
    if (!skip.includes('d')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], q);
    if (!skip.includes('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], q);
    if (!skip.includes('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], q);
    return this;
  }
  // cylinder between two points (local frame), n sides, optional end caps
  tube(a, b, ra, rb, n = 8, caps = false) {
    const ax = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = ax.length(); ax.normalize();
    const t = Math.abs(ax.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(ax, t).normalize(), v = new THREE.Vector3().crossVectors(ax, u);
    const base = this.p.length / 3;
    for (let k = 0; k <= n; k++) {
      const th = (k / n) * Math.PI * 2, cx = Math.cos(th), sx = Math.sin(th);
      const nx = u.x * cx + v.x * sx, ny = u.y * cx + v.y * sx, nz = u.z * cx + v.z * sx;
      this.vert(a[0] + nx * ra, a[1] + ny * ra, a[2] + nz * ra, nx, ny, nz, (k / n) * Math.max(1, Math.round(6.28 * ra / this.s)), 0);
      this.vert(b[0] + nx * rb, b[1] + ny * rb, b[2] + nz * rb, nx, ny, nz, (k / n) * Math.max(1, Math.round(6.28 * ra / this.s)), len / this.s);
    }
    for (let k = 0; k < n; k++) { const i0 = base + k * 2; this.i.push(i0, i0 + 2, i0 + 3, i0, i0 + 3, i0 + 1); }
    if (caps) {
      for (const [pt, r, sgn] of [[a, ra, -1], [b, rb, 1]]) {
        const c0 = this.vert(pt[0], pt[1], pt[2], ax.x * sgn, ax.y * sgn, ax.z * sgn, 0.5, 0.5); const ring = [];
        for (let k = 0; k <= n; k++) { const th = (k / n) * Math.PI * 2, cx = Math.cos(th), sx = Math.sin(th); ring.push(this.vert(pt[0] + (u.x * cx + v.x * sx) * r, pt[1] + (u.y * cx + v.y * sx) * r, pt[2] + (u.z * cx + v.z * sx) * r, ax.x * sgn, ax.y * sgn, ax.z * sgn, 0.5 + cx * 0.5, 0.5 + sx * 0.5)); }
        for (let k = 0; k < n; k++) { if (sgn > 0) this.i.push(c0, ring[k], ring[k + 1]); else this.i.push(c0, ring[k + 1], ring[k]); }
      }
    }
    return this;
  }
  // append an existing BufferGeometry (already in local frame)
  add(geom, matrix) {
    const g = geom.index ? geom.toNonIndexed() : geom; const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    const base = this.p.length / 3;
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k); n.fromBufferAttribute(nor, k);
      if (matrix) { v.applyMatrix4(matrix); n.applyMatrix3(nm).normalize(); }
      this.vert(v.x, v.y, v.z, n.x, n.y, n.z, uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0);
    }
    for (let k = 0; k < pos.count; k++) this.i.push(base + k);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

// material-keyed set of accumulators
export class Kit {
  constructor() { this.geos = {}; this.scales = {}; this.m = null; }
  scale(name, s) { this.scales[name] = s; return this; }
  use(m) { this.m = m; return this; }
  g(name) { let g = this.geos[name]; if (!g) { g = this.geos[name] = new Geo(this.scales[name] || 1); } g.setMatrix(this.m); return g; }
  meshes(mats, opts = {}) {
    const out = [];
    for (const k in this.geos) {
      const geo = this.geos[k]; if (!geo.i.length) continue;
      const mat = mats[k]; if (!mat) { console.error('no material for', k); continue; }
      const mesh = new THREE.Mesh(geo.build(), mat); mesh.name = k;
      mesh.castShadow = opts.cast !== false && !(mat.userData && mat.userData.noCast); mesh.receiveShadow = true;
      out.push(mesh);
    }
    return out;
  }
}

// ---- textures
const tl = new THREE.TextureLoader();
let maxAniso = 8;
export const pending = [];
export function setAniso(a) { maxAniso = a; }
export function loadTex(url, srgb, rx = 1, ry = rx) {
  let res; pending.push(new Promise((r) => { res = r; }));
  const t = tl.load(url, () => res(), undefined, () => { console.error('texture failed', url); res(); });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const setCache = {};
export function pbr(id, extra = {}) {
  let s = setCache[id];
  if (!s) s = setCache[id] = { d: loadTex(`/assets/tex/${id}_d.jpg`, true), n: loadTex(`/assets/tex/${id}_n.jpg`, false), arm: loadTex(`/assets/tex/${id}_arm.jpg`, false) };
  return new THREE.MeshStandardMaterial({ map: s.d, normalMap: s.n, aoMap: s.arm, roughnessMap: s.arm, metalnessMap: s.arm, roughness: 1, metalness: 1, ...extra });
}
export function canvasTex(w, h, draw, { srgb = true, repeat = false, mips = true } = {}) {
  // software canvases: a GPU-backed 2D canvas can be dropped when the GPU process is busy, which would blank the texture
  const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d', { willReadFrequently: true });
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = mips; if (!mips) t.minFilter = THREE.LinearFilter;
  return t;
}
// tiling smooth noise in RGBA (4 decorrelated channels)
export function noiseTex(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    data[i] = 255 * fbm(x / 32, y / 32, 5, 8);
    data[i + 1] = 255 * fbm(x / 16 + 40, y / 16 + 9, 4, 16);
    data[i + 2] = 255 * fbm(x / 64 + 7, y / 64 + 77, 5, 4);
    data[i + 3] = 255 * fbm(x / 8 + 3, y / 8 + 31, 3, 32);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// ---- shadow filter: five bilinear comparisons on a disc. Wide, smooth penumbrae (leaf dapples are pinhole images of the sun)
// without the stair-stepping of the stock filter at 3-4 cm texels.
{
  const src = THREE.ShaderChunk.shadowmap_pars_fragment;
  const a = src.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), b = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (a < 0 || b < 0) console.error('shadow chunk changed');
  const soft = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
      vec2 ts = vec2( 1.0 ) / shadowMapSize;
      float r_ = max( shadowRadius, 1.0 );
      float s_ = 0.0;
      #define BIL( o ) { vec2 q_ = shadowCoord.xy + ( o ) * ts * r_; vec2 f_ = fract( q_ * shadowMapSize + 0.5 ); vec2 c_ = ( floor( q_ * shadowMapSize + 0.5 ) - 0.5 ) * ts; \
        float lb_ = texture2DCompare( shadowMap, c_, shadowCoord.z ); float rb_ = texture2DCompare( shadowMap, c_ + vec2( ts.x, 0.0 ), shadowCoord.z ); \
        float lt_ = texture2DCompare( shadowMap, c_ + vec2( 0.0, ts.y ), shadowCoord.z ); float rt_ = texture2DCompare( shadowMap, c_ + ts, shadowCoord.z ); \
        s_ += mix( mix( lb_, rb_, f_.x ), mix( lt_, rt_, f_.x ), f_.y ); }
      BIL( vec2( 0.0, 0.0 ) ) BIL( vec2( 0.85, 0.35 ) ) BIL( vec2( -0.35, 0.85 ) ) BIL( vec2( -0.85, -0.35 ) ) BIL( vec2( 0.35, -0.85 ) )
      shadow = s_ / 5.0;
    `;
  THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, a) + soft + src.slice(b);
}

// ---- globals shared by every patched material
export const G = {
  uNoise: { value: null },
  uCanopy: { value: null },          // top-down sky visibility under the tree crowns
  uCanopyRect: { value: new THREE.Vector4(-60, -200, 160, 240) }, // x0, z0, width, depth
  uWet: { value: 0 },
  uSkyAmb: { value: 1 },
  uBounce: { value: new THREE.Color(0, 0, 0) },      // light bounced off sunlit ground and walls, and filtered through the crowns
  uLeafAmb: { value: new THREE.Color(0, 0, 0) },     // sky light transmitted through leaf blades
  uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflOn: { value: 0 },   // planar reflection of the street (rain only)
};

// Common shader patch. Options:
//  macro: large-scale albedo variation strength (breaks texture tiling)       wall: variation projected on walls rather than ground
//  gain / tint: albedo lift            whitewash: lime-washed trunk base        leaf: foliage shading (bent normals + transmission)
//  puddles: ground gets standing water when wet                                 dust: dust settling on up-facing surfaces
export function patch(mat, o = {}) {
  const key = JSON.stringify({ ...o, uniforms: undefined, tint: undefined });
  mat.customProgramCacheKey = () => 'p:' + key;
  const u = { uGain: { value: o.gain ?? 1 }, uTint: { value: new THREE.Color(o.tint ?? 0xffffff) }, uMacro: { value: o.macro ?? 0 }, uDust: { value: o.dust ?? 0 }, uTrans: { value: new THREE.Color(o.trans ?? 0x000000) } };
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G, u, o.uniforms || {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${o.leaf ? 'attribute vec3 aBent; attribute vec2 aUvOff; varying vec3 vBent;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 wp_ = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix * wp_;
        #endif
        vWPos = ( modelMatrix * wp_ ).xyz; }
        ${o.leaf ? 'vBent = normalize( normalMatrix * aBent );' : ''}`);
    if (o.leaf) sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = uv * 0.5 + aUvOff;
        #endif
        #ifdef USE_ALPHAMAP
          vAlphaMapUv = uv * 0.5 + aUvOff;
        #endif`);
    let f = sh.fragmentShader;
    f = f.replace('#include <common>', `#include <common>
      varying vec3 vWPos;
      uniform sampler2D uNoise; uniform sampler2D uCanopy; uniform vec4 uCanopyRect; uniform float uWet; uniform float uSkyAmb; uniform vec3 uBounce; uniform vec3 uLeafAmb;
      uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflOn; float gWet_ = 0.0; float gPud_ = 0.0;
      uniform float uGain; uniform vec3 uTint; uniform float uMacro; uniform float uDust; uniform vec3 uTrans;
      ${o.leaf ? 'varying vec3 vBent;' : ''}
      float canopyOcc( vec3 p ) {
        vec2 uv = ( p.xz - uCanopyRect.xy ) / uCanopyRect.zw;
        float c = texture2D( uCanopy, uv ).r;
        return mix( c, 1.0, smoothstep( 6.0, 15.0, p.y ) );
      }`);
    f = f.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb = diffuseColor.rgb * uGain * uTint;
      ${o.macro ? `{
        vec2 mp = ${o.wall ? 'vec2( vWPos.x + vWPos.z, vWPos.y * 1.3 )' : 'vWPos.xz'};
        vec4 nz = texture2D( uNoise, mp * 0.013 ); vec4 nz2 = texture2D( uNoise, mp * 0.071 + 0.37 );
        float mv = nz.r * 0.65 + nz2.g * 0.35;
        diffuseColor.rgb *= 1.0 + uMacro * ( mv - 0.5 ) * 2.0;
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.06, 1.0, 0.9 ), uMacro * nz.b );
      }` : ''}
      ${o.whitewash ? `{
        float wn = texture2D( uNoise, vec2( vWPos.x + vWPos.z, vWPos.y ) * 0.9 ).a;
        float ww = 1.0 - smoothstep( 1.18, 1.38, vWPos.y + ( wn - 0.5 ) * 0.22 );
        float chip = smoothstep( 0.3, 0.44, texture2D( uNoise, vec2( vWPos.x - vWPos.z, vWPos.y * 0.5 ) * 0.33 ).r * 0.7 + texture2D( uNoise, vec2( vWPos.x - vWPos.z, vWPos.y ) * 1.3 ).b * 0.3 + ( 1.0 - vWPos.y ) * 0.1 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.80, 0.79, 0.74 ) * ( 0.72 + 0.28 * dot( diffuseColor.rgb, vec3( 2.2 ) ) ), ww * chip * 0.94 );
      }` : ''}`);
    // wetness + dust need the shading normal
    f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      ${o.leaf ? `normal = normalize( mix( normal, normalize( vBent ), 0.7 ) ); if ( dot( normal, normalize( vViewPosition ) ) < 0.0 ) normal = - normal;` : ''}
      {
        vec3 wn_ = inverseTransformDirection( normal, viewMatrix );
        float up_ = smoothstep( 0.35, 0.9, wn_.y );
        ${o.dust ? `{ float dn = texture2D( uNoise, vWPos.xz * 0.21 ).g; float d_ = up_ * uDust * smoothstep( 0.25, 0.7, dn ) * ( 1.0 - uWet );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.50, 0.44, 0.34 ), d_ ); roughnessFactor = mix( roughnessFactor, 1.0, d_ ); }` : ''}
        if ( uWet > 0.0 ) {
          float sheltered = 1.0 - canopyOcc( vWPos ) ;
          float w_ = uWet * mix( 0.45, 1.0, up_ ) * ( 1.0 - 0.35 * sheltered );
          float pud = 0.0;
          ${o.puddles ? `{ float pn = texture2D( uNoise, vWPos.xz * 0.045 ).r * 0.7 + texture2D( uNoise, vWPos.xz * 0.17 ).b * 0.3;
            pud = smoothstep( ${(o.puddles === true ? 0.52 : o.puddles).toFixed(3)}, ${((o.puddles === true ? 0.52 : o.puddles) + 0.05).toFixed(3)}, pn ) * up_ * uWet; }` : ''}
          ${o.leaf ? 'w_ *= 0.45;' : ''} gWet_ = w_; gPud_ = pud;
          diffuseColor.rgb *= mix( 1.0, ${o.leaf ? '0.85' : '0.52'}, w_ );
          diffuseColor.rgb *= mix( 1.0, 0.7, pud );
          roughnessFactor = mix( roughnessFactor, ${o.leaf ? '0.3' : '0.34'} * roughnessFactor + 0.06, w_ );
          roughnessFactor = mix( roughnessFactor, 0.02, pud );
          normal = normalize( mix( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ), pud * 0.97 ) );
        }
      }`);
    f = f.replace('#include <aomap_fragment>', `#include <aomap_fragment>
      { float co_ = ${o.leaf ? '1.0' : 'canopyOcc( vWPos )'};
        reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * co_ * uSkyAmb + uBounce * ( 1.0 - 0.62 * co_ ) * BRDF_Lambert( material.diffuseColor );
        reflectedLight.indirectSpecular *= mix( co_, 1.0, 0.3 );
        ${o.puddles ? `if ( uReflOn > 0.0 ) {
          vec3 wn2_ = inverseTransformDirection( normal, viewMatrix );
          vec4 rc_ = uReflMat * vec4( vWPos, 1.0 );
          vec2 ruv_ = rc_.xy / rc_.w + wn2_.xz * 0.045;
          vec3 refl_ = texture2D( uRefl, clamp( ruv_, 0.002, 0.998 ) ).rgb;
          float ndv_ = saturate( dot( normal, normalize( vViewPosition ) ) );
          float fr_ = 0.04 + 0.96 * pow( 1.0 - ndv_, 5.0 );
          float k_ = clamp( gPud_ * 0.96 + gWet_ * 0.42 * ( 1.0 - material.roughness ), 0.0, 1.0 );
          reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, refl_ * fr_, k_ );
        }` : ''}
        ${o.leaf ? 'reflectedLight.indirectDiffuse += uLeafAmb * BRDF_Lambert( material.diffuseColor );' : ''} }`);
    if (o.wear) f = f.replace('#include <map_fragment>', `#include <map_fragment>
      { float wn_ = texture2D( uNoise, vWPos.xz * 0.11 ).r * 0.55 + texture2D( uNoise, vWPos.xz * 0.9 ).g * 0.3 + texture2D( uNoise, vWPos.xz * 3.7 ).a * 0.15;
        diffuseColor.a *= 1.0 - 0.9 * smoothstep( 0.4, 0.6, wn_ ); }`);
    if (o.leaf) {
      // foliage: wrapped diffuse and light transmitted through the blade when it is lit from behind
      const chunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `float wrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );
         reflectedLight.directDiffuse += directLight.color * wrapNL * BRDF_Lambert( material.diffuseColor );
         float backNL = saturate( dot( - geometryNormal, directLight.direction ) * 0.8 + 0.2 );
         float fwd = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 3.0 );
         reflectedLight.directDiffuse += directLight.color * ( backNL * 0.75 + fwd * 0.5 ) * uTrans * BRDF_Lambert( material.diffuseColor );`);
      if (chunk === THREE.ShaderChunk.lights_physical_pars_fragment) console.error('leaf patch: lighting chunk changed');
      f = f.replace('#include <lights_physical_pars_fragment>', chunk);
      // inner leaves keep a share of the sun: stands in for light scattered from leaf to leaf inside the crown
      const lb = THREE.ShaderChunk.lights_fragment_begin.replace('? getShadow( directionalShadowMap[ i ]', '? 0.15 + 0.85 * getShadow( directionalShadowMap[ i ]');
      if (lb === THREE.ShaderChunk.lights_fragment_begin) console.error('leaf patch: shadow call changed');
      f = f.replace('#include <lights_fragment_begin>', lb);
      f = f.replace('#include <alphamap_fragment>', 'diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv, -1.0 ).g;');
    }
    if (o.frag) f = o.frag(f);
    sh.fragmentShader = f;
  };
  return mat;
}
