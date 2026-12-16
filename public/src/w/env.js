// Sky, sun/moon, ambient light and the per-condition look. Time of day and weather blend between five tuned keyframes.
import * as THREE from 'three';

export const GLSL_NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03 + 17.1; a *= .5; } return s; }
`;

// Quality (renderer.gfx, set where the renderer is created; the game sets an object made from the player's settings,
// public/src/settings.js gfxFrom, and changes it in place; a name picks one of these for tools and viewers; default 'high').
//   shadowRes / shadowRange: sun shadow map size and half-width in metres;  shadows: false = no sun shadows
//   pcss: contact-hardening sun shadows (blocker search + filter taps); off = three's PCF soft
//   ao: screen-space AO samples (0 = off); shafts: light shafts on screen; bloom: bloom pass; fog: atmospheric haze
//   skyOcc: sky light is dimmed under roofs and floors (top-down depth map around the viewer, see SkyOcc)
//   msaa: samples of the world image; scale: render scale (Post)
export const GFX = {
  low: { shadowRes: 2048, shadowRange: 80, pcss: null, ao: 0, shafts: false, bloom: true, skyOcc: false },
  medium: { shadowRes: 2048, shadowRange: 95, pcss: { block: 8, filter: 6 }, ao: 8, shafts: true, bloom: true, skyOcc: true },
  high: { shadowRes: 4096, shadowRange: 110, pcss: { block: 12, filter: 10 }, ao: 12, shafts: true, bloom: true, skyOcc: true },
};
export const gfxOf = (renderer) => (renderer && renderer.gfx && typeof renderer.gfx === 'object' ? renderer.gfx : GFX[renderer && renderer.gfx] || GFX.high);

// Sun shadows with a contact-hardening edge. The sun's map is orthographic, so the distance from a receiver to its blocker
// is just a depth difference: the penumbra grows with it (sharp where a wall meets the ground, soft under a high canopy).
//   1. blocker search over a disc as wide as the widest penumbra; nothing found = fully lit, all found = fully dark
//   2. filter over a disc sized by the average blocker distance (never below 1.5 texels, so edges never stair-step)
// Each depth is compared against the receiver's own plane (slope from screen derivatives) so wide discs do not self-shadow
// on walls and slopes. Shadows fade out over the last few percent of the map instead of ending in a hard line.
// The light's shadow.radius carries the map's width in metres (any radius below 20 means "not ours": three's own filter runs).
const SUN_DEPTH = 690;                     // shadow camera far - near (Env keeps them at 10 / 700)
let chunkDone = null;
export function installShadows(pcss) {
  const key = pcss ? pcss.block + '/' + pcss.filter : 'off';
  if (chunkDone === key) return; if (chunkDone) console.warn('shadow quality changes need a reload'); chunkDone = key;
  if (!pcss) return;
  const C = THREE.ShaderChunk; let s = C.shadowmap_pars_fragment;
  const sig = 'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
  if (!s.includes(sig) || !s.includes('vec2 cubeToUV(')) { console.warn('shadow chunk changed: keeping three\'s shadows'); return; }
  s = s.replace(sig, sig.replace('getShadow(', 'getShadowStock('));
  s = s.replace('vec2 cubeToUV(', /* glsl */`
    #define SH_BLOCK ${pcss.block}
    #define SH_FILTER ${pcss.filter}
    #define SH_SPAN ${SUN_DEPTH.toFixed(1)}
    #define SH_TAN 0.012
    #define SH_MAXPEN 0.4
    vec2 shDisc(int i, int n){ float r = sqrt((float(i) + 0.5) / float(n)); float a = float(i) * 2.39996323; return r * vec2(cos(a), sin(a)); }
    // depth test with bilinear weights over the 4 nearest texels: smooth edges without noise
    float shCmp(sampler2D m, vec2 uv, float z, vec2 size){
      vec2 t = uv * size - 0.5, f = fract(t), b = (floor(t) + 0.5) / size, p = 1.0 / size;
      vec4 l = vec4(step(z, unpackRGBAToDepth(texture2D(m, b))), step(z, unpackRGBAToDepth(texture2D(m, b + vec2(p.x, 0.0)))),
                    step(z, unpackRGBAToDepth(texture2D(m, b + vec2(0.0, p.y)))), step(z, unpackRGBAToDepth(texture2D(m, b + p))));
      return mix(mix(l.x, l.y, f.x), mix(l.z, l.w, f.x), f.y);
    }
    float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      if (shadowRadius < 20.0) return getShadowStock(shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord);
      vec3 sc = shadowCoord.xyz / shadowCoord.w; sc.z += shadowBias;
      // receiver plane: depth slope per unit of map uv, from screen derivatives (clamped: silhouettes give wild values)
      vec3 ddx = dFdx(sc), ddy = dFdy(sc); float det = ddx.x * ddy.y - ddx.y * ddy.x;
      vec2 dz = abs(det) > 1e-12 ? vec2(ddy.y * ddx.z - ddx.y * ddy.z, ddx.x * ddy.z - ddy.x * ddx.z) / det : vec2(0.0);
      dz = clamp(dz, vec2(-8.0), vec2(8.0));
      float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
      if (edge <= 0.0 || sc.z > 1.0) return 1.0;
      float texel = shadowRadius / shadowMapSize.x, toUV = 1.0 / shadowRadius;
      vec2 sr = vec2(SH_MAXPEN * toUV);
      float bsum = 0.0, bn = 0.0;
      for (int i = 0; i < SH_BLOCK; i++) {
        vec2 o = shDisc(i, SH_BLOCK) * sr; float d = unpackRGBAToDepth(texture2D(shadowMap, sc.xy + o));
        float zr = sc.z + clamp(dot(o, dz), -0.0004, 0.0004);
        if (d < zr) { bsum += d; bn += 1.0; }
      }
      float fade = smoothstep(0.0, 0.05, edge);
      if (bn < 0.5) return 1.0;
      if (bn > float(SH_BLOCK) - 0.5) return mix(1.0, 1.0 - shadowIntensity, fade);   // the whole disc is under a blocker
      float dist = max(sc.z - bsum / bn, 0.0) * SH_SPAN;                       // metres from the receiver up to its blockers
      float pen = clamp(dist * SH_TAN, texel * 1.2, SH_MAXPEN);
      vec2 fr = vec2(pen * toUV); float lit = 0.0;
      for (int i = 0; i < SH_FILTER; i++) {
        vec2 o = shDisc(i, SH_FILTER) * fr;
        lit += shCmp(shadowMap, sc.xy + o, sc.z + clamp(dot(o, dz), -0.0004, 0.0004), shadowMapSize);
      }
      lit /= float(SH_FILTER);
      return mix(1.0, mix(1.0, lit, shadowIntensity), fade);
    }
    vec2 cubeToUV(`);
  C.shadowmap_pars_fragment = s;
}

// Sky occlusion: a top-down height map of the 160 m around the viewer, redrawn only after a few metres of movement or a couple
// of seconds. A surface with something above it (roof, floor slab, balcony, bridge, a parked car) gets only part of the sky
// and IBL light, so rooms are dark except for sun through their openings and their lamps. Trees are left out of the map
// (their shade comes from the sun shadow and AO). World materials read it through OCC (mats.js adds the lookup).
const COVER_SKY = 0.24;                   // share of sky light a covered surface keeps (bounce through doors and windows)
export const OCC = { tOcc: { value: null }, uOccMat: { value: new THREE.Matrix4().makeTranslation(9, 9, 9).multiply(new THREE.Matrix4().makeScale(0, 0, 0)) }, uOccIn: { value: new THREE.Vector3(COVER_SKY, -1e4, 1 / 160) } };
export const OCC_GLSL = /* glsl */`
  uniform sampler2D tOcc; uniform mat4 uOccMat; uniform vec3 uOccIn;      // x: sky light kept under cover, y: height base of the map (m), z: 1 / map width (m)
  float occTap(vec3 q, vec2 o){ return smoothstep(0.08, 0.5, texture2D(tOcc, q.xy + o * uOccIn.z).r - q.z); }
  // share of sky taps with something above: an inner ring (0.3 m) for contact, an outer ring (1.4 m) so that a narrow eave
  // or a car only takes part of the sky while a room (covered all round) takes all of it
  float skyVis(vec3 p){
    vec3 q = vec3((uOccMat * vec4(p, 1.0)).xy * 0.5 + 0.5, p.y - uOccIn.y);
    if (q.x <= 0.02 || q.y <= 0.02 || q.x >= 0.98 || q.y >= 0.98) return 1.0;
    float cov = occTap(q, vec2(0.3, 0.0)) + occTap(q, vec2(-0.3, 0.0)) + occTap(q, vec2(0.0, 0.3)) + occTap(q, vec2(0.0, -0.3))
              + occTap(q, vec2(1.0, 1.0)) + occTap(q, vec2(-1.0, 1.0)) + occTap(q, vec2(1.0, -1.0)) + occTap(q, vec2(-1.0, -1.0));
    return 1.0 - cov * 0.125;
  }`;
// applied just before three adds the indirect light: the lookup point is pushed off the surface along its normal (0.35 m
// sideways, 0.12 m up), so an outer wall looks at the open ground beside it and the inner face of the same wall into the room
export const OCC_APPLY = /* glsl */`
  #if defined( RE_IndirectDiffuse )
  { vec3 wN = (vec4(geometryNormal, 0.0) * viewMatrix).xyz, wP = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition;
    float sv = mix(uOccIn.x, 1.0, skyVis(wP + wN * vec3(0.35, 0.12, 0.35)));
    irradiance *= sv; iblIrradiance *= sv;
    #if defined( RE_IndirectSpecular )
      radiance *= sv;
    #endif
  }
  #endif`;
// Lying snow (needs the sky occlusion map): on surfaces that face up and have nothing above them (roofs, open ground, car roofs;
// not floors under a roof), in patches that join up as the cover grows. Applied after the normal maps, before the lighting.
export const SNOW_GLSL = /* glsl */`
  uniform float uSnowCover;
  float snH(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float snN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(snH(i), snH(i + vec2(1.0, 0.0)), f.x), mix(snH(i + vec2(0.0, 1.0)), snH(i + vec2(1.0, 1.0)), f.x), f.y); }
  float snowAt(vec3 p, vec3 n){
    if (uSnowCover <= 0.0) return 0.0;
    vec3 q = vec3((uOccMat * vec4(p, 1.0)).xy * 0.5 + 0.5, p.y - uOccIn.y);
    float open = (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) ? 1.0 : 1.0 - smoothstep(0.7, 1.2, texture2D(tOcc, q.xy).r - q.z);   // margin: texels of 0.16 m, heights in half floats (0.125 m steps)
    vec2 w = mod(p.xz, 1024.0); const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);       // octaves turned against each other: no grid
    float v = snN(w * 0.35) * 0.55 + snN(R * w * 1.3 + 7.0) * 0.3 + snN(R * R * w * 4.1 + 3.0) * 0.15;
    float t = 0.95 - uSnowCover * 1.2;
    return smoothstep(t, t + 0.12 + 0.2 * (1.0 - uSnowCover), v) * (0.6 + 0.4 * uSnowCover) * smoothstep(0.35, 0.65, n.y) * open;   // thin snow: soft, see-through patches
  }`;
export const SNOW_APPLY = /* glsl */`
  { vec3 sN = (vec4(normal, 0.0) * viewMatrix).xyz, sP = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition;
    float sn = snowAt(sP, sN);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.92), sn); roughnessFactor = mix(roughnessFactor, 0.75, sn); metalnessFactor = mix(metalnessFactor, 0.0, sn);
    normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, sn * 0.95)); }   // a smooth blanket: hides the terrain facets`;
// Window frost: each window (by its 1.5 m grid cell and storey) ices over at its own point between 10 and 20 minutes of
// snowfall, growing over 4 minutes: a faint haze first, then feathery crystals until the pane is frosted white.
export const FROST_GLSL = /* glsl */`
  uniform float uFrost;
  float frH(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float frN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(frH(i), frH(i + vec2(1.0, 0.0)), f.x), mix(frH(i + vec2(0.0, 1.0)), frH(i + vec2(1.0, 1.0)), f.x), f.y); }`;
export const FROST_APPLY = /* glsl */`
  if (uFrost > 9.9) {
    vec3 fP = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition;
    vec2 cell = floor(mod(fP.xz, 4096.0) / 1.5) + floor(fP.y / 3.0) * vec2(7.0, 13.0);
    float a = clamp((uFrost - 10.0 - 10.0 * frH(cell)) / 4.0, 0.0, 1.0);
    if (a > 0.0) {
      vec3 fN = (vec4(normal, 0.0) * viewMatrix).xyz; vec2 tg = normalize(vec2(fN.z, -fN.x) + vec2(1e-4, 0.0));
      vec2 q = vec2(mod(dot(fP.xz, tg), 512.0), fP.y);         // along the pane and up, whichever way the wall runs
      float c = frN(q * 2.5) * 0.5 + frN(q * 8.0 + 3.0) * 0.3 + frN(q * 23.0 + 7.0) * 0.2;
      float ridge = 1.0 - abs(2.0 * frN(q * vec2(11.0, 17.0) + 5.0) - 1.0);              // feathery veins
      float v = c * 0.75 + ridge * 0.35, fr = max(a * 0.25, smoothstep(1.05 - a * 0.5, 1.2 - a * 0.5, v) * 0.92);   // never a flat sheet
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.86, 0.92) * mix(0.78, 1.05, c), fr); diffuseColor.a = mix(diffuseColor.a, 0.88, fr);
      roughnessFactor = mix(roughnessFactor, 0.55, fr); metalnessFactor = mix(metalnessFactor, 0.05, fr);
    }
  }`;
const _cc = new THREE.Color();
export class SkyOcc {
  // the map stores the height of the highest surface per texel (half float, metres above a base 200 m under the viewer,
  // cleared to 0 = nothing), filtered linearly so roof edges give smooth ramps instead of texel steps
  constructor(renderer, scene, hide, size = 160, res = 1024) {
    this.r = renderer; this.scene = scene; this.hide = hide; this.size = size; this.res = res;
    this.rt = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    this.cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 300); this.cam.up.set(0, 0, -1);
    this.mat = new THREE.ShaderMaterial({ uniforms: { uBase: { value: 0 } }, side: THREE.DoubleSide,
      vertexShader: 'uniform float uBase; varying float vH; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vH = w.y - uBase; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying float vH; void main(){ gl_FragColor = vec4(max(vH, 0.001), 0.0, 0.0, 1.0); }' });
    this.at = new THREE.Vector3(1e9, 0, 0); this.age = 1e9; OCC.tOcc.value = this.rt.texture; OCC.uOccIn.value.set(COVER_SKY, -1e4, 1 / size);
    this.ms = 0;
  }
  update(pos, dt) {
    this.age += dt;
    if (this.age < 4 && Math.hypot(pos.x - this.at.x, pos.z - this.at.z) < 10 && Math.abs(pos.y - this.at.y) < 6) return;
    const t0 = performance.now(), tx = this.size / this.res;
    const x = Math.round(pos.x / tx) * tx, z = Math.round(pos.z / tx) * tx;        // texel-snapped, so a redraw does not shift edges
    this.at.copy(pos); this.age = 0;
    const c = this.cam; c.position.set(x, pos.y + 150, z); c.lookAt(x, pos.y, z); c.updateMatrixWorld(); c.updateProjectionMatrix();
    const hidden = []; this.scene.traverseVisible((o) => { if (this.hide(o)) hidden.push(o); }); for (const o of hidden) o.visible = false;
    const r = this.r, sm = r.shadowMap.autoUpdate, ov = this.scene.overrideMaterial, rt = r.getRenderTarget(), cc = r.getClearColor(_cc), ca = r.getClearAlpha();
    r.shadowMap.autoUpdate = false; this.scene.overrideMaterial = this.mat;
    const base = pos.y - 200; this.mat.uniforms.uBase.value = base;
    r.setRenderTarget(this.rt); r.setClearColor(0x000000, 0); r.clear(); r.render(this.scene, c);
    r.setRenderTarget(rt); r.setClearColor(cc, ca); this.scene.overrideMaterial = ov; r.shadowMap.autoUpdate = sm;
    for (const o of hidden) o.visible = true;
    OCC.uOccMat.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); OCC.uOccIn.value.y = base;
    this.ms = performance.now() - t0;
  }
  dispose() { this.rt.dispose(); this.mat.dispose(); }
}

// Radiometric convention: sun ~6, clear sky ~0.4 average radiance.
// adapt: the brightest the eye lets the image get (mean log brightness after exposure, see Post); a lamp-lit room at night
// is brought down to it, never brighter. Street views stay below it.
export const CONDITIONS = {
  day: {
    lightCol: [1.0, 0.955, 0.87], lightI: 6.2, skySun: [1.0, 0.95, 0.85], glow: 1.0, disc: 1, moon: [0, 0, 0], stars: 0,
    zen: [0.040, 0.135, 0.50], hor: [0.50, 0.60, 0.70], gnd: [0.34, 0.29, 0.22], hazeExp: 0.42, cloud: 0.42, cloudCol: [1.25, 1.22, 1.15], cloudDark: [0.62, 0.66, 0.74], overcast: 0,
    hemiSky: [0.55, 0.70, 1.0], hemiGnd: [1.0, 0.82, 0.58], hemiI: 1.5, envI: 1.45, leafTint: [1.0, 1.0, 1.0], trans: 1.0,
    fogCol: [0.68, 0.65, 0.57], fogSun: [1.0, 0.88, 0.66], fogD: 0.0030, fogK: 0.02, fogMax: 0.82, fogSunPow: 5,
    exposure: 0.95, bloom: [0.2, 0.55, 1.1], contrast: 1.05, sat: 0.98, vig: 0.26, grain: 0.02, shadowTint: [0.40, 0.50, 0.57], highTint: [1.06, 1.0, 0.90], toe: 0.0, adapt: 0.3,
    wet: 0, lamps: 0, lampCol: [1.0, 0.6, 0.22], windows: 0, ao: 1.0, shaft: 0.1, shaftCol: [1.0, 0.92, 0.76], rain: 0,
  },
  night: {
    lightCol: [0.55, 0.72, 1.0], lightI: 0.21, skySun: [0, 0, 0], glow: 0, disc: 0, moon: [0.62, 0.68, 0.74], stars: 1.3,
    zen: [0.0035, 0.007, 0.018], hor: [0.019, 0.034, 0.058], gnd: [0.004, 0.006, 0.009], hazeExp: 0.5, cloud: 0.36, cloudCol: [0.05, 0.07, 0.10], cloudDark: [0.008, 0.012, 0.02], overcast: 0,
    hemiSky: [0.4, 0.6, 1.0], hemiGnd: [0.35, 0.4, 0.5], hemiI: 0.115, envI: 1.0, leafTint: [0.9, 1.0, 1.0], trans: 0.5,
    fogCol: [0.011, 0.019, 0.032], fogSun: [0.06, 0.09, 0.13], fogD: 0.0034, fogK: 0.02, fogMax: 0.8, fogSunPow: 5,
    exposure: 3.3, bloom: [0.26, 0.55, 1.25], contrast: 1.04, sat: 1.0, vig: 0.42, grain: 0.035, shadowTint: [0.40, 0.50, 0.60], highTint: [1.04, 1.0, 0.94], toe: 0.012, adapt: 0.013,
    wet: 0, lamps: 1, lampCol: [1.0, 0.56, 0.20], windows: 1.6, ao: 1.0, shaft: 0.02, shaftCol: [0.5, 0.65, 0.9], rain: 0,
  },
  dusk: {
    lightCol: [1.0, 0.54, 0.23], lightI: 4.1, skySun: [1.0, 0.55, 0.22], glow: 3.5, disc: 1, moon: [0, 0, 0], stars: 0,
    zen: [0.045, 0.085, 0.27], hor: [0.80, 0.42, 0.20], gnd: [0.10, 0.07, 0.05], hazeExp: 0.55, cloud: 0.5, cloudCol: [1.5, 0.75, 0.38], cloudDark: [0.16, 0.13, 0.20], overcast: 0,
    hemiSky: [0.66, 0.62, 0.74], hemiGnd: [1.0, 0.66, 0.42], hemiI: 0.34, envI: 1.0, leafTint: [1.0, 1.0, 1.0], trans: 1.6,
    fogCol: [0.31, 0.25, 0.24], fogSun: [1.55, 0.76, 0.30], fogD: 0.0038, fogK: 0.03, fogMax: 0.86, fogSunPow: 3.2,
    exposure: 1.25, bloom: [0.26, 0.6, 1.15], contrast: 1.05, sat: 1.08, vig: 0.3, grain: 0.024, shadowTint: [0.44, 0.47, 0.60], highTint: [1.05, 0.99, 0.92], toe: 0.004, adapt: 0.06,
    wet: 0, lamps: 0.6, lampCol: [1.0, 0.6, 0.24], windows: 1.6, ao: 1.0, shaft: 0.55, shaftCol: [1.0, 0.55, 0.22], rain: 0,
  },
  rain: {
    lightCol: [0.85, 0.9, 1.0], lightI: 0.55, skySun: [0, 0, 0], glow: 0, disc: 0, moon: [0, 0, 0], stars: 0,
    zen: [0.27, 0.30, 0.34], hor: [0.44, 0.47, 0.50], gnd: [0.07, 0.07, 0.07], hazeExp: 0.7, cloud: 1.0, cloudCol: [0.62, 0.65, 0.68], cloudDark: [0.26, 0.28, 0.31], overcast: 1,
    hemiSky: [0.8, 0.88, 1.0], hemiGnd: [0.5, 0.48, 0.44], hemiI: 0.25, envI: 1.0, leafTint: [0.82, 0.95, 0.9], trans: 0.4,
    fogCol: [0.36, 0.39, 0.43], fogSun: [0.40, 0.43, 0.46], fogD: 0.0048, fogK: 0.012, fogMax: 0.93, fogSunPow: 2,
    exposure: 1.4, bloom: [0.2, 0.6, 1.1], contrast: 1.1, sat: 0.92, vig: 0.3, grain: 0.028, shadowTint: [0.44, 0.50, 0.56], highTint: [0.98, 1.0, 1.02], toe: 0.0, adapt: 0.12,
    wet: 1, lamps: 0, lampCol: [1.0, 0.6, 0.22], windows: 1.1, ao: 1.0, shaft: 0, shaftCol: [1, 1, 1], rain: 1,
  },
  snow: {   // falling snow: a bright grey overcast, soft light, close haze (the flakes are drawn by w/precip.js)
    lightCol: [0.85, 0.9, 1.0], lightI: 0.75, skySun: [0, 0, 0], glow: 0, disc: 0, moon: [0, 0, 0], stars: 0,
    zen: [0.46, 0.48, 0.52], hor: [0.70, 0.71, 0.73], gnd: [0.30, 0.30, 0.31], hazeExp: 0.7, cloud: 1.0, cloudCol: [0.62, 0.65, 0.68], cloudDark: [0.26, 0.28, 0.31], overcast: 1,
    hemiSky: [0.8, 0.88, 1.0], hemiGnd: [0.5, 0.48, 0.44], hemiI: 0.36, envI: 1.0, leafTint: [0.82, 0.95, 0.9], trans: 0.4,
    fogCol: [0.66, 0.67, 0.70], fogSun: [0.74, 0.75, 0.78], fogD: 0.0085, fogK: 0.03, fogMax: 0.93, fogSunPow: 2,
    exposure: 1.25, bloom: [0.2, 0.6, 1.1], contrast: 1.1, sat: 0.85, vig: 0.3, grain: 0.028, shadowTint: [0.44, 0.50, 0.56], highTint: [0.98, 1.0, 1.02], toe: 0.0, adapt: 0.12,
    wet: 0.3, lamps: 0, lampCol: [1.0, 0.6, 0.22], windows: 1.1, ao: 1.0, shaft: 0, shaftCol: [1, 1, 1], rain: 0,
  },
  fog: {
    lightCol: [1.0, 0.78, 0.55], lightI: 1.3, skySun: [1.0, 0.8, 0.6], glow: 0.6, disc: 0, moon: [0, 0, 0], stars: 0,
    zen: [0.30, 0.40, 0.56], hor: [0.60, 0.57, 0.53], gnd: [0.12, 0.11, 0.10], hazeExp: 0.8, cloud: 0.0, cloudCol: [1, 1, 1], cloudDark: [0.5, 0.5, 0.5], overcast: 0,
    hemiSky: [0.85, 0.9, 1.0], hemiGnd: [0.7, 0.62, 0.5], hemiI: 0.3, envI: 1.0, leafTint: [0.9, 0.98, 0.95], trans: 0.5,
    fogCol: [0.56, 0.55, 0.54], fogSun: [0.95, 0.80, 0.60], fogD: 0.015, fogK: 0.075, fogMax: 0.975, fogSunPow: 2.0,
    exposure: 1.0, bloom: [0.22, 0.7, 1.05], contrast: 1.03, sat: 0.92, vig: 0.26, grain: 0.026, shadowTint: [0.48, 0.50, 0.54], highTint: [1.03, 1.0, 0.96], toe: 0.01, adapt: 0.15,
    wet: 0.25, lamps: 0.8, lampCol: [1.0, 0.62, 0.26], windows: 1.3, ao: 0.9, shaft: 0, shaftCol: [1, 1, 1], rain: 0,
  },
};

function blend(parts) {                 // parts: [[condition, weight], ...] with weights summing to 1
  const out = {};
  for (const k in CONDITIONS.day) {
    const v0 = CONDITIONS.day[k];
    if (Array.isArray(v0)) { out[k] = v0.map((_, i) => parts.reduce((s, [c, w]) => s + c[k][i] * w, 0)); } else out[k] = parts.reduce((s, [c, w]) => s + c[k] * w, 0);
  }
  return out;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerpC = (a, b, t) => { const o = {}; for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => v + (b[k][i] - v) * t) : a[k] + (b[k] - a[k]) * t; return o; };

// Sun position for Tashkent in late summer: up at 05:50, down at 19:10, 57 deg at noon; x = east, z = south.
export function sunDirection(hours, out = new THREE.Vector3()) {
  const th = Math.PI * (hours - 5.83) / 13.33;
  const el = 57 * Math.PI / 180;
  return out.set(Math.cos(th), Math.sin(th) * Math.sin(el), Math.sin(th) * Math.cos(el)).normalize();
}

export function makeSky() {
  const u = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 1 }, uDisc: { value: 1 },
    uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() }, uHazeExp: { value: 0.5 },
    uCloud: { value: 0.3 }, uCloudCol: { value: new THREE.Color(1, 1, 1) }, uCloudDark: { value: new THREE.Color(0.5, 0.5, 0.5) }, uOvercast: { value: 0 },
    uStars: { value: 0 }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonCol: { value: new THREE.Color(0, 0, 0) }, uMoonSize: { value: 0.022 }, uCloudShift: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 0.0); gl_Position = projectionMatrix * vec4(p.xyz, 1.0); gl_Position.z = gl_Position.w * 0.999999; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSunDir, uSunCol, uZen, uHor, uGnd, uCloudCol, uCloudDark, uMoonDir, uMoonCol; uniform float uGlow, uDisc, uHazeExp, uCloud, uOvercast, uStars, uMoonSize; uniform vec2 uCloudShift;
      varying vec3 vDir;
      ${GLSL_NOISE}
      float hash13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      void main(){
        vec3 d = normalize(vDir); float h = max(d.y, 0.0);
        vec3 col = mix(uHor, uZen, pow(h, uHazeExp));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunCol * uGlow * (pow(sd, 6.0) * 0.012 + pow(sd, 48.0) * 0.05 + pow(sd, 700.0) * 0.5);
        col += uSunCol * uDisc * smoothstep(0.99988, 0.99996, sd) * 60.0;
        if (uStars > 0.0) { vec3 g = d * 190.0; vec3 c = floor(g); float s = hash13(c); float tw = step(0.9965, s); float dd = length(fract(g) - 0.5); col += vec3(0.8, 0.9, 1.0) * tw * smoothstep(0.38, 0.0, dd) * uStars * (0.4 + 2.2 * hash13(c + 7.0)) * smoothstep(0.02, 0.25, d.y); }
        float md = dot(d, uMoonDir); float mr = acos(clamp(md, -1.0, 1.0));
        if (uMoonCol.r + uMoonCol.g > 0.0) {
          float disc = smoothstep(uMoonSize, uMoonSize * 0.93, mr);
          vec3 up = normalize(cross(uMoonDir, vec3(1, 0, 0))), rt = cross(up, uMoonDir); vec2 mp = vec2(dot(d, rt), dot(d, up)) / uMoonSize;
          float maria = fbm(mp * 2.1 + 5.0); float limb = sqrt(max(0.0, 1.0 - dot(mp, mp)));
          col = mix(col, uMoonCol * (0.55 + 0.6 * smoothstep(0.35, 0.62, maria)) * (0.6 + 0.4 * limb), disc);
          col += uMoonCol * (exp(-mr * 30.0) * 0.03 + exp(-mr * 7.0) * 0.006) * (1.0 - disc);
        }
        if (uCloud > 0.0 && d.y > 0.0) {
          vec2 cuv = d.xz / (d.y + 0.16) + uCloudShift;
          float c1 = fbm(cuv * vec2(0.55, 1.6) + vec2(3.0, 1.0)), c2 = fbm(cuv * 2.4 + 11.0);
          float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.42, c1 * 0.75 + c2 * 0.35) * smoothstep(0.0, 0.12, d.y);
          vec3 lit = mix(uCloudDark, uCloudCol, smoothstep(0.3, 0.9, c2 + sd * 0.4)) + uSunCol * pow(sd, 10.0) * 0.06;
          col = mix(col, lit, cov * mix(0.72, 1.0, uOvercast));
        }
        col = mix(uGnd, col, smoothstep(-0.03, 0.0, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat); mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, u };
}

// Uniforms shared by every world material (wetness, wind time, light direction for foliage translucency).
export const U = {
  uWet: { value: 0 }, uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uLeafTint: { value: new THREE.Color(1, 1, 1) }, uTrans: { value: 1 }, uWindows: { value: 0 }, uLamps: { value: 0 },
  uSnowCover: { value: 0 }, uFrost: { value: 0 },   // uFrost: minutes of snowfall on the windows (server env.frost)          // lying snow 0..1 (patches .. all over), from the server's snow depth (gworld.js)
};

export class Env {
  constructor(renderer, scene, post, opt = {}) {
    const G = gfxOf(renderer), shadowRes = opt.shadowRes || G.shadowRes, shadowRange = opt.shadowRange || G.shadowRange;
    this.r = renderer; this.scene = scene; this.post = post; this.gfx = G;
    installShadows(G.pcss); renderer.shadowMap.type = G.pcss ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; this.pcss = G.pcss;
    this.sky = makeSky(); this.sky.mesh.scale.setScalar(4000); scene.add(this.sky.mesh);
    this.skyScene = new THREE.Scene(); this.skyProbe = makeSky(); this.skyProbe.mesh.scale.setScalar(100); this.skyScene.add(this.skyProbe.mesh);
    // the environment map: the sky probe rendered into one cube target, filtered into one reused PMREM target. (pmrem.fromScene
    // made and disposed a background material and a new target on every refresh: a shader compile, ~25-40 ms, every 0.1 hour.)
    this.pmrem = new THREE.PMREMGenerator(renderer); this.envRT = null; this.envKey = '';
    this.cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false }); this.cubeCam = new THREE.CubeCamera(0.1, 1000, this.cubeRT);
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.sun.castShadow = G.shadows !== false; renderer.shadowMap.enabled = G.shadows !== false; this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.bias = -0.00025; this.sun.shadow.normalBias = 0.05; this.range = shadowRange;
    if (G.pcss) this.sun.shadow.radius = 2 * shadowRange;           // map width in metres, read by the contact-hardening filter
    // sky occlusion map: only solid shadow casters count; the sky dome, instanced objects (trees, lamps, street furniture),
    // particles and see-through or flat ground materials are left out
    this.occ = G.skyOcc ? new SkyOcc(renderer, scene, (o) => o === this.sky.mesh || o.isPoints || o.isLine || o.isSprite || o.isInstancedMesh || o.isSkinnedMesh ||
      (o.isMesh && (!(o.castShadow || o.userData.viaStandIn) || (!Array.isArray(o.material) && o.material && (o.material.userData.foliage || o.material.transparent))))) : null;
    this.lastT = 0;
    const c = this.sun.shadow.camera; c.left = c.bottom = -shadowRange; c.right = c.top = shadowRange; c.near = 10; c.far = 700; c.updateProjectionMatrix();
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); scene.add(this.hemi);
    this.lightDir = new THREE.Vector3(0.3, 0.9, 0.3); this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3();
    this.C = null; this.hours = 13; this.weather = 'clear'; this.weatherAmt = 0;
    this.set(13, 'clear', 0);
  }
  // the sun's shadow after a settings change (renderer.gfx): on / off, map size, width. Turning shadows on or off rebuilds the
  // lit shaders (a short pause); the filter (pcss) stays as the page loaded it.
  setShadows() {
    const G = this.gfx, s = this.sun.shadow, on = G.shadows !== false;
    if (on !== this.sun.castShadow) { this.sun.castShadow = on; this.r.shadowMap.enabled = on; this.r.shadowMap.needsUpdate = true; }
    if (s.mapSize.x !== G.shadowRes) { s.mapSize.set(G.shadowRes, G.shadowRes); if (s.map) { s.map.dispose(); s.map = null; } }
    if (this.range !== G.shadowRange) {
      this.range = G.shadowRange; if (this.pcss) this.sun.shadow.radius = 2 * G.shadowRange;
      const c = s.camera; c.left = c.bottom = -G.shadowRange; c.right = c.top = G.shadowRange; c.updateProjectionMatrix();
    }
  }
  // hours 0..24; weather 'clear' | 'rain' | 'snow' | 'fog' with amount 0..1
  set(hours, weather = this.weather, amt = weather === 'clear' ? 0 : 1) {
    this.hours = hours; this.weather = weather; this.weatherAmt = amt;
    const sd = sunDirection(hours, this.sunDir); const el = Math.asin(sd.y) * 180 / Math.PI;
    const wDay = sstep(3, 24, el), wNight = sstep(-1.5, -9, el), wDusk = Math.max(0, 1 - wDay - wNight);
    let C = blend([[CONDITIONS.day, wDay], [CONDITIONS.dusk, wDusk], [CONDITIONS.night, wNight]]);
    if (amt > 0 && CONDITIONS[weather]) {
      const Wc = lerpC(CONDITIONS[weather], CONDITIONS.night, wNight * 0.9);        // weather at night stays dark
      Wc.wet = CONDITIONS[weather].wet; Wc.rain = CONDITIONS[weather].rain; Wc.fogD = CONDITIONS[weather].fogD; Wc.fogK = CONDITIONS[weather].fogK; Wc.fogMax = CONDITIONS[weather].fogMax; Wc.cloud = CONDITIONS[weather].cloud; Wc.overcast = CONDITIONS[weather].overcast;
      Wc.exposure = CONDITIONS[weather].exposure + (CONDITIONS.night.exposure - CONDITIONS[weather].exposure) * wNight;
      C = lerpC(C, Wc, amt);
    }
    // the moon rides opposite the sun, never lower than 20 degrees while it is the key light
    this.moonDir.set(-sd.x, Math.max(0.34, -sd.y * 0.9), -sd.z * 0.6 - 0.5).normalize();
    const useSun = el > -4;
    const fade = useSun ? sstep(-4, 1.5, el) : sstep(-4, -9, el);
    this.lightDir.copy(useSun ? sd : this.moonDir); if (useSun && this.lightDir.y < 0.07) { this.lightDir.y = 0.07; this.lightDir.normalize(); }
    C.lightI *= Math.max(0.001, fade);
    Object.assign(C, this.override || {});
    this.C = C; this.apply();
    return C;
  }
  apply() {
    const C = this.C; const col = (a, k = 1) => new THREE.Color(a[0] * k, a[1] * k, a[2] * k);
    for (const s of [this.sky.u, this.skyProbe.u]) {
      s.uSunDir.value.copy(this.sunDir); s.uSunCol.value.copy(col(C.skySun)); s.uGlow.value = C.glow;
      s.uZen.value.copy(col(C.zen)); s.uHor.value.copy(col(C.hor)); s.uGnd.value.copy(col(C.gnd)); s.uHazeExp.value = C.hazeExp;
      s.uCloud.value = C.cloud; s.uCloudCol.value.copy(col(C.cloudCol)); s.uCloudDark.value.copy(col(C.cloudDark)); s.uOvercast.value = C.overcast;
      s.uStars.value = C.stars; s.uMoonDir.value.copy(this.moonDir); s.uMoonCol.value.copy(col(C.moon)); s.uMoonSize.value = 0.024;
    }
    this.sky.u.uDisc.value = C.disc; this.skyProbe.u.uDisc.value = 0;
    this.sun.color.copy(col(C.lightCol)); this.sun.intensity = C.lightI;
    this.hemi.color.copy(col(C.hemiSky)); this.hemi.groundColor.copy(col(C.hemiGnd)); this.hemi.intensity = C.hemiI;
    U.uWet.value = C.wet; U.uSunDir.value.copy(this.lightDir); U.uSunCol.value.copy(col(C.lightCol, C.lightI)); U.uTrans.value = C.trans; U.uLeafTint.value.setRGB(...C.leafTint);
    U.uWindows.value = C.windows; U.uLamps.value = C.lamps;
    const key = [this.hours.toFixed(1), this.weather, this.weatherAmt.toFixed(1)].join('|');
    if (key !== this.envKey) {
      this.envKey = key; this.cubeCam.update(this.r, this.skyScene);
      this.envRT = this.pmrem.fromCubemap(this.cubeRT.texture, this.envRT); this.scene.environment = this.envRT.texture;
    }
    this.scene.environmentIntensity = C.envI;
    const p = this.post; if (!p) return;
    const c = p.compMat.uniforms; c.uFogCol.value.copy(col(C.fogCol)); c.uFogSun.value.copy(col(C.fogSun)); c.uLightDir.value.copy(this.lightDir); c.uFogD.value = C.fogD; c.uFogK.value = C.fogK; c.uFogMax.value = p.gfx.fog === false ? 0 : C.fogMax; c.uFogSunPow.value = C.fogSunPow;
    c.uAO.value = p.gfx.ao ? C.ao : 0; c.uShaft.value = p.gfx.shafts ? C.shaft : 0; c.uLitLum.value = Math.max(0.05, C.lightI * 0.32 + C.hemiI * 0.1); c.uShaftCol.value.copy(col(C.shaftCol));
    const f = p.finalMat.uniforms; f.uExposure.value = C.exposure; f.uContrast.value = C.contrast; f.uSat.value = C.sat; f.uVig.value = C.vig; f.uGrain.value = C.grain; f.uShadowTint.value.copy(col(C.shadowTint)); f.uHighTint.value.copy(col(C.highTint)); f.uToe.value = C.toe; f.uKey.value = C.adapt;
    p.bloom.strength = p.gfx.bloom ? C.bloom[0] : 0; p.bloom.radius = C.bloom[1]; p.bloom.threshold = C.bloom[2] / C.exposure;
  }
  // keep the sky and the shadow frustum centred on the viewer (snapped to shadow texels so edges do not crawl)
  // lit: 0..1 power of the district at the camera (underground halls are bright only while it is on)
  update(camera, time, groundY = camera.position.y - 1.7, lit = 1) {
    U.uTime.value = time; if (this.occ) { this.occ.update(camera.position, Math.max(0, time - this.lastT)); this.lastT = time; }
    this.sky.mesh.position.copy(camera.position); this.sky.u.uCloudShift.value.set(time * 0.0016, time * 0.0007);
    const s = this.sun, R = this.range, texel = 2 * R / s.shadow.mapSize.x;
    const d = this.lightDir; const up = Math.abs(d.y) > 0.99 ? _x : _y;
    _r.crossVectors(up, d).normalize(); _u.crossVectors(d, _r).normalize();
    const fwd = camera.getWorldDirection(_f); _c.copy(camera.position).addScaledVector(fwd.setY(0).normalize(), R * 0.55);
    const a = Math.round(_c.dot(_r) / texel) * texel, b = Math.round(_c.dot(_u) / texel) * texel, e = _c.dot(d);
    _c.set(0, 0, 0).addScaledVector(_r, a).addScaledVector(_u, b).addScaledVector(d, e);
    s.target.position.copy(_c); s.position.copy(_c).addScaledVector(d, 350); s.target.updateMatrixWorld();
    // fog thickens toward low ground (mist pools in hollows); below the street (metro, basements, underpasses) the camera would
    // sit deep inside that layer and halls fill with haze. Underground the air is clear: fog as at street level, much thinner.
    if (this.post) {
      const u = this.post.compMat.uniforms, under = Math.min(1, Math.max(0, (groundY - 1.0 - (camera.position.y - 1.7)) / 2.5));
      this.under = under;
      u.uFogY0.value = under > 0 ? Math.min(groundY, camera.position.y - 1.7) : groundY;
      if (this.C) { u.uFogD.value = this.C.fogD * (1 - 0.9 * under); u.uFogMax.value = this.post.gfx.fog === false ? 0 : this.C.fogMax * (1 - 0.6 * under); }
    }
    // Metro halls and their deep passages (5 m and more under the street) are lit by their own lamps, not by the sky: a warm
    // fill that follows the power. A house cellar or a block's podval (2.3 - 2.5 m) gets no fill: it is dark except for its
    // lamp, light down the stair and the player's own light, and covered surfaces there keep less of the sky than indoors.
    if (this.C) {
      const under = this.under || 0, C = this.C, feet = camera.position.y - 1.7, deep = sstep(4.5, 7.5, groundY - feet), fill = 0.05 + 2.2 * lit;
      this.hemi.color.setRGB(...[0, 1, 2].map((i) => C.hemiSky[i] + (WARM_FILL[0][i] - C.hemiSky[i]) * deep));
      this.hemi.groundColor.setRGB(...[0, 1, 2].map((i) => C.hemiGnd[i] + (WARM_FILL[1][i] - C.hemiGnd[i]) * deep));
      this.hemi.intensity = C.hemiI + (fill - C.hemiI) * deep;
      this.scene.environmentIntensity = C.envI + (0.1 + 0.6 * lit - C.envI) * deep;
      OCC.uOccIn.value.x = COVER_SKY * (1 - 0.7 * under * (1 - deep));
    }
  }
}
const WARM_FILL = [[1.0, 0.84, 0.64], [0.86, 0.68, 0.48]];     // metro fill, sky and ground side (warm lamp light)
const _x = new THREE.Vector3(1, 0, 0), _y = new THREE.Vector3(0, 1, 0), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _c = new THREE.Vector3();
