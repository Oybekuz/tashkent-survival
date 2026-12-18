// Rain and snow round the camera. One instanced mesh of thin quads in a box that wraps round the camera: the GPU moves every
// drop from its seed and the time, so the CPU only sets uniforms (one draw call, a few thousand triangles). Rain is a streak
// along its fall (stretched with the wind, facing the camera), snow a small soft flake that drifts and wobbles.
// A roof map (ROOF x ROOF metres at 1 m round the camera) holds the roof height of every city building and every deck players
// built (plank floors and roofs): a drop under a roof is not drawn, so it does not rain in a room but does outside its window.
// The map is redrawn when the camera has moved a few metres or something was built / taken down (markDirty).
import * as THREE from 'three';

const N = 9000;            // drops at full strength
const BOX = 36, H = 22;    // metres round the camera (wrap), height of the falling column
const ROOF = 64;           // roof map: metres (= texels) across

export class Precip {
  constructor(scene) {
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(N * 4);
    let s = 0x2545f491; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < N * 4; i++) seed[i] = rnd();
    quad.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    quad.instanceCount = 0;
    this.roof = new Float32Array(ROOF * ROOF).fill(-1e4);
    this.roofTex = new THREE.DataTexture(this.roof, ROOF, ROOF, THREE.RedFormat, THREE.FloatType);
    this.roofTex.magFilter = this.roofTex.minFilter = THREE.NearestFilter; this.roofTex.needsUpdate = true;
    this.u = {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(0.8, 0.3) }, uSnow: { value: 0 },
      uRoof: { value: this.roofTex }, uRoofO: { value: new THREE.Vector2() }, uLight: { value: 1 }, uAlpha: { value: 1 }, uScale: { value: 1 },   // uScale: debug size of the drops
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 seed; uniform float uTime, uSnow, uScale; uniform vec3 uCam; uniform vec2 uWind, uRoofO; uniform sampler2D uRoof;
        varying vec2 vUv; varying float vFade;
        void main() {
          float speed = mix(8.5 + seed.w * 2.5, 1.0 + seed.w * 0.6, uSnow);
          vec2 drift = uWind * mix(0.12, 0.9, uSnow);                          // sideways m per m fallen
          float fall = fract(seed.z + uTime * speed / ${H.toFixed(1)});          // 0 at the top of the column, 1 at the bottom
          float y = uCam.y + ${(H * 0.55).toFixed(2)} - fall * ${H.toFixed(1)};
          vec2 xz = seed.xy * ${BOX.toFixed(1)} + drift * (fall * ${H.toFixed(1)});
          xz += uSnow * 0.35 * vec2(sin(uTime * 1.3 + seed.w * 40.0), cos(uTime * 1.1 + seed.z * 31.0));
          xz = uCam.xz + (fract((xz - uCam.xz) / ${BOX.toFixed(1)}) - 0.5) * ${BOX.toFixed(1)};   // wrap round the camera
          vec2 ruv = (xz - uRoofO) / ${ROOF.toFixed(1)};
          float roof = (ruv.x > 0.0 && ruv.y > 0.0 && ruv.x < 1.0 && ruv.y < 1.0) ? texture2D(uRoof, ruv).r : -1e4;
          vec3 p = vec3(xz.x, y, xz.y);
          vec3 vel = normalize(vec3(-drift.x, -1.0, -drift.y) * speed);
          vec3 toCam = normalize(uCam - p); float d0 = length(p - uCam);
          vec3 side = normalize(cross(vel, toCam));
          float len = mix(0.45 + seed.w * 0.3, 0.085, uSnow), wid = mix(0.016, 0.085, uSnow) * (1.0 + d0 * 0.05);   // wider far away: at least a pixel
          vec3 up = mix(-vel, normalize(cross(toCam, side)), uSnow);           // rain: along the fall; snow: a square facing the camera
          vec3 w = p + (side * position.x * wid + up * position.y * len) * uScale;
          float d = length(p - uCam);
          vFade = smoothstep(mix(1.5, 0.5, uSnow), mix(4.0, 1.5, uSnow), d) * (1.0 - smoothstep(${(BOX * 0.36).toFixed(1)}, ${(BOX * 0.5).toFixed(1)}, d)) * step(roof, y - 0.05);
          vUv = position.xy + vec2(0.5, 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
          if (vFade <= 0.0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);           // under a roof: dropped
        }`,
      fragmentShader: /* glsl */`
        uniform float uSnow, uLight, uAlpha; varying vec2 vUv; varying float vFade;
        void main() {
          float a;
          if (uSnow > 0.5) { vec2 c = vUv - vec2(0.5); a = smoothstep(0.25, 0.1, length(c)) * 0.9; }
          else a = (1.0 - abs(vUv.x - 0.5) * 2.0) * smoothstep(0.0, 0.35, vUv.y) * 0.3;
          vec3 col = mix(vec3(0.85, 0.88, 0.93), vec3(0.97, 0.98, 1.0), uSnow) * uLight;
          gl_FragColor = vec4(col, a * vFade * uAlpha);
          #include <colorspace_fragment>
        }`,
    });
    // DoubleSide: the streak's side vector flips with the view, so half the quads would face away
    this.mesh = new THREE.Mesh(quad, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.geo = quad; this.cx = 1e9; this.cz = 1e9; this.dirty = true; this.t = 0; this.age = 0;
  }
  markDirty() { this.dirty = true; }

  // amt 0..1 (rain or snow), snow: true for snow; light: 0..1 (night dims the drops); under: the camera is underground;
  // roofSource: a function giving the shelters (below), roofKey: changes when they do
  update(dt, cam, amt, snow, light, under, roofSource, roofKey) {
    this.t += dt; const u = this.u;
    const n = under ? 0 : Math.round(N * Math.min(1, amt) * (snow ? 0.8 : 1));
    this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (!n) return;
    u.uTime.value = this.t; u.uCam.value.copy(cam.position); u.uSnow.value = snow ? 1 : 0; u.uLight.value = light;
    u.uAlpha.value = Math.min(1, amt * 1.4);
    const x = cam.position.x, z = cam.position.z;
    this.age += dt;
    if (roofKey !== this.key) { this.key = roofKey; this.dirty = true; }
    if (this.dirty || this.age > 5 || Math.abs(x - this.cx) > 6 || Math.abs(z - this.cz) > 6) {
      this.dirty = false; this.age = 0; this.cx = Math.round(x); this.cz = Math.round(z);
      const ox = this.cx - ROOF / 2, oz = this.cz - ROOF / 2; u.uRoofO.value.set(ox, oz);
      this.drawRoofs(ox, oz, roofSource && roofSource());
    }
  }

  // roofSource: { buildings: [{ cx, cz, ux, uz, nx, nz, mask, top, minx, maxx, minz, maxz }], decks: [{ x, z, ux, uz, h, y }],
  //   rects: [{ x, z, ux, uz, hx, hz, y }] }
  drawRoofs(ox, oz, src) {
    const R = this.roof; R.fill(-1e4);
    if (src) {
      for (const b of src.buildings) {
        if (b.maxx < ox || b.minx > ox + ROOF || b.maxz < oz || b.minz > oz + ROOF) continue;
        const i0 = Math.max(0, Math.floor(b.minx - ox)), i1 = Math.min(ROOF - 1, Math.ceil(b.maxx - ox)), j0 = Math.max(0, Math.floor(b.minz - oz)), j1 = Math.min(ROOF - 1, Math.ceil(b.maxz - oz));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const dx = ox + i + 0.5 - b.cx, dz = oz + j + 0.5 - b.cz, lx = dx * b.ux + dz * b.uz + b.nx * 0.75, lz = -dx * b.uz + dz * b.ux + b.nz * 0.75;
          const ci = Math.floor(lx / 1.5), cj = Math.floor(lz / 1.5);
          if (ci >= 0 && cj >= 0 && ci < b.nx && cj < b.nz && b.mask[ci + cj * b.nx]) { const k = i + j * ROOF; if (b.top > R[k]) R[k] = b.top; }
        }
      }
      for (const d of src.rects || []) {      // roofs as oriented rectangles: the elevated metro stations
        const r = Math.hypot(d.hx, d.hz); if (d.x + r < ox || d.x - r > ox + ROOF || d.z + r < oz || d.z - r > oz + ROOF) continue;
        for (let j = Math.max(0, Math.floor(d.z - r - oz)); j <= Math.min(ROOF - 1, Math.ceil(d.z + r - oz)); j++) for (let i = Math.max(0, Math.floor(d.x - r - ox)); i <= Math.min(ROOF - 1, Math.ceil(d.x + r - ox)); i++) {
          const dx = ox + i + 0.5 - d.x, dz = oz + j + 0.5 - d.z;
          if (Math.abs(dx * d.ux + dz * d.uz) < d.hx && Math.abs(-dx * d.uz + dz * d.ux) < d.hz) { const k = i + j * ROOF; if (d.y > R[k]) R[k] = d.y; }
        }
      }
      for (const d of src.decks) {
        const r = d.h * 1.42; if (d.x + r < ox || d.x - r > ox + ROOF || d.z + r < oz || d.z - r > oz + ROOF) continue;
        for (let j = Math.max(0, Math.floor(d.z - r - oz)); j <= Math.min(ROOF - 1, Math.ceil(d.z + r - oz)); j++) for (let i = Math.max(0, Math.floor(d.x - r - ox)); i <= Math.min(ROOF - 1, Math.ceil(d.x + r - ox)); i++) {
          const dx = ox + i + 0.5 - d.x, dz = oz + j + 0.5 - d.z;
          if (Math.abs(dx * d.ux + dz * d.uz) < d.h && Math.abs(-dx * d.uz + dz * d.ux) < d.h) { const k = i + j * ROOF; if (d.y > R[k]) R[k] = d.y; }
        }
      }
      // grow every roof by one texel: walls stand on the footprint's edge and neighbouring parts meet there, so the 1 m raster
      // would leave drops falling inside along walls and in the seams between parts
      const T = this.tmp || (this.tmp = new Float32Array(ROOF * ROOF)); T.set(R);
      for (let j = 0; j < ROOF; j++) for (let i = 0; i < ROOF; i++) {
        let m = T[i + j * ROOF];
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < ROOF && jj < ROOF && T[ii + jj * ROOF] > m) m = T[ii + jj * ROOF]; }
        R[i + j * ROOF] = m;
      }
    }
    this.roofTex.needsUpdate = true;
  }

  // the same roof map on the CPU: is (x, y, z) under a roof (or a built deck)?
  sheltered(x, y, z) {
    const i = Math.floor(x - this.u.uRoofO.value.x), j = Math.floor(z - this.u.uRoofO.value.y);
    if (i < 0 || j < 0 || i >= ROOF || j >= ROOF) return false;
    return this.roof[i + j * ROOF] > y + 0.3;
  }
}
