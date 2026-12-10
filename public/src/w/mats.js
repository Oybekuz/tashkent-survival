// World material library: scanned PBR sets, the splatted terrain, water. UVs everywhere are in metres.
import * as THREE from 'three';
import { U, GLSL_NOISE, OCC, OCC_GLSL, OCC_APPLY, SNOW_GLSL, SNOW_APPLY, FROST_GLSL, FROST_APPLY, gfxOf } from './env.js';
import { MATERIALS } from '../kit/materials.js';
import { CANVAS } from './kitcanvas.js';

// kit texture arrays (Mats.arrayMat): layer size, table size, ?karr=0 turns them off
const KSIZE = 1024, KMAX = 128;
const KARR = (() => { try { return new URLSearchParams(location.search).get('karr') !== '0'; } catch (e) { return true; } })();
const arrayable = (name, d) => !d.canvas && !d.alpha && !d.emissive && !d.emissiveCanvas && !d.foliage && !d.noCast && !name.startsWith('glass');
const FLAT = '(flat)';                 // the layer of untextured materials: white, a flat normal, arm 1 (their roughness and metalness come from the table)
// terrain holes per tile (basement stairs, metro entrance pits and open cuts, road tunnel portals); busy tiles have ~50
const MAX_HOLES = 64, MAX_CLIPS = 32;   // clips: building footprints the terrain must not rise through (tilebuild floorClips)
export class Mats {
  constructor(renderer) {
    this.renderer = renderer;
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()); this.tl = new THREE.TextureLoader(); this.cache = new Map(); this.m = {};
    this.pending = 0; this.skyOcc = gfxOf(renderer).skyOcc;
    this.m.terrain = this.terrain();
    this.m.water = this.water(0x24352c, 0.86); this.m.pool = this.water(0x2a8fa0, 0.78);
    this.streets();
    for (const k of ['asphalt', 'asphalt2', 'dirtroad', 'paver', 'verge', 'kerbtop', 'concrete', 'ariq', 'kerb']) { this.m[k].color.multiplyScalar(2); this.m[k].name = k; }   // vertex colours are stored at half scale
    for (const k in this.m) if (k !== 'water' && k !== 'pool') this.occ(this.m[k]);
    this.kit = {};                       // kit materials, created on first use
  }
  // Sky occlusion (env.js SkyOcc): sky and IBL light fade under roofs and slabs. Chained after the material's own patch.
  occ(m) {
    if (!this.skyOcc || m.userData.occ) return m;
    m.userData.occ = true; const prev = m.onBeforeCompile;
    m.onBeforeCompile = function (s, r) {
      if (prev) prev.call(this, s, r);
      Object.assign(s.uniforms, OCC); s.uniforms.uSnowCover = U.uSnowCover;
      s.fragmentShader = s.fragmentShader.replace('#include <packing>', '#include <packing>\n' + OCC_GLSL + SNOW_GLSL).replace('#include <lights_fragment_end>', OCC_APPLY + '\n#include <lights_fragment_end>');
      // lying snow: only where the shader has a roughness / metalness to set (standard materials) and the light is computed after
      if (s.fragmentShader.includes('#include <lights_physical_fragment>') && !this.userData.noSnow) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', SNOW_APPLY + '\n#include <lights_physical_fragment>');
    };
    return m;
  }
  // window frost after a while of snow (env.js FROST_GLSL): on whole panes, not on shards
  frost(m) {
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = function (s, r) {
      if (prev) prev.call(this, s, r);
      s.uniforms.uFrost = U.uFrost;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FROST_GLSL).replace('#include <lights_physical_fragment>', FROST_APPLY + '\n#include <lights_physical_fragment>');
    };
    return m;
  }
  // Material for a kit part, from the table in public/src/kit/materials.js. Vertex colours carry the per-part tint (stored at half scale).
  kitMat(name) {
    let m = this.kit[name]; if (m) return m;
    const [base, tag] = name.split('#');                // 'glass_lit#5': a lit material of power district 5 ('#g' = generator)
    const d = MATERIALS[base]; if (!d) { console.warn('unknown kit material', name); return this.get(name); }
    if (d.tex) m = this.pbr(d.tex, 1);
    else m = new THREE.MeshStandardMaterial({ roughness: d.rough ?? 0.7, metalness: d.metal ?? 0, vertexColors: true });
    const c = d.color || [1, 1, 1]; m.color.setRGB(c[0] * 2, c[1] * 2, c[2] * 2);
    if (d.canvas) m.map = this.canvas(d.canvas);
    if (d.double) m.side = THREE.DoubleSide;
    // glass: clear panes are see-through (you can look out of a window, and into lit shops); every pane is two-sided,
    // since many pieces draw only the outer face. Curtained and lit panes stay opaque: the curtain blocks the view.
    if (base.startsWith('glass')) { m.side = THREE.DoubleSide; m.userData.noCast = true;
      // both faces in one pass: two-pass double-sided transparency re-derives the program for each pane every frame (three.js)
      if (base === 'glass' || base === 'glass_warm') { m.transparent = true; m.opacity = 0.22; m.depthWrite = false; m.forceSinglePass = true; m.roughness = 0.04; m.metalness = 0.9; m.envMapIntensity = 1.4; } }
    if (base.startsWith('glass') && base !== 'glass_broken') this.frost(m);
    if (d.alpha) { m.alphaTest = 0.4; m.alphaToCoverage = true; }
    // shards: blended like the clear pane (their canvas alpha is about its opacity), the hole cut out
    if (base === 'glass_broken') { m.transparent = true; m.depthWrite = false; m.forceSinglePass = true; m.alphaTest = 0.02; m.alphaToCoverage = false; m.envMapIntensity = 1.4; }
    if (d.noCast) m.userData.noCast = true;
    if (d.emissive) { m.emissive = new THREE.Color(d.emissiveColor ?? (d.emissive === 'lamps' ? 0xffb060 : d.emissive === 'fixtures' ? 0xffbd7a : 0xffffff)); m.emissiveIntensity = 0; m.userData.emissive = d.emissive; m.userData.tag = tag; if (d.emissiveCanvas) m.emissiveMap = this.canvas(d.emissiveCanvas); }
    if (d.foliage) this.foliage(m);
    m.name = name; this.occ(m); this.kit[name] = m; if (m.userData.emissive) this.glow(m); return m;
  }
  // ---- kit texture arrays: every kit material whose look is its texture set (or plain white) x a tint draws with one shared material
  // (one per side setting). Its three maps are texture arrays with a layer per texture set (all 1024 x 1024); each vertex carries
  // its material's number (attribute `kmat`), which picks the layer and the tint from a table. Meshes of different materials can
  // then be merged into one draw. Off with ?karr=0.
  arrayMat(name) {
    const d = MATERIALS[name]; if (!KARR || !d || !arrayable(name, d)) return null;
    const A = this.kitArrays(); if (!A || !A.layer.has(d.tex || FLAT)) return null;
    let id = A.ids.get(name);
    if (id === undefined) {
      id = A.ids.size; if (id >= KMAX) return null; A.ids.set(name, id); const c = d.color || [1, 1, 1];
      A.tab[id].set(c[0] * 2, c[1] * 2, c[2] * 2, A.layer.get(d.tex || FLAT)); A.rm[id].set(d.tex ? 1 : d.rough ?? 0.7, d.tex ? 1 : d.metal ?? 0, 0, 0);
    }
    const side = d.double ? 'd' : 'f'; return { mat: A.mats[side] || (A.mats[side] = this.arrayMaterial(A, !!d.double)), id };
  }
  kitArrays() {
    if (this.ka !== undefined) return this.ka;
    const sets = []; for (const k in MATERIALS) { const d = MATERIALS[k]; if (arrayable(k, d) && d.tex && !sets.includes(d.tex)) sets.push(d.tex); }
    sets.push(FLAT);
    if (!sets.length || !this.renderer || !this.renderer.capabilities.isWebGL2) return (this.ka = null);
    const mk = (srgb) => {
      const t = new THREE.DataArrayTexture(null, KSIZE, KSIZE, sets.length); t.source.dataReady = false;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; this.renderer.initTexture(t); return t;
    };
    const A = this.ka = { layer: new Map(sets.map((s, i) => [s, i])), d: mk(true), n: mk(false), a: mk(false), tab: Array.from({ length: KMAX }, () => new THREE.Vector4(1, 1, 1, 0)), rm: Array.from({ length: KMAX }, () => new THREE.Vector4(1, 1, 0, 0)), ids: new Map(), mats: {} };
    const load = () => sets.forEach((s, i) => { if (s === FLAT) { this.flatLayer(A, i); return; } this.layerLoad(`/assets/tex/${s}_d.jpg`, A.d, i, true); this.layerLoad(`/assets/tex/${s}_n.jpg`, A.n, i, false); this.layerLoad(`/assets/tex/${s}_arm.jpg`, A.a, i, false); });
    load();
    // the arrays keep no copy of their pixels: after a lost GPU context comes back (three makes every texture again) load the layers again
    this.renderer.domElement.addEventListener('webglcontextrestored', () => { for (const t of [A.d, A.n, A.a]) this.renderer.initTexture(t); load(); });
    return A;
  }
  async layerLoad(file, tex, i, srgb) {
    this.pending++;
    try {
      const b = await (await fetch(file)).blob();
      const img = await createImageBitmap(b, { imageOrientation: 'flipY', colorSpaceConversion: srgb ? 'default' : 'none', resizeWidth: KSIZE, resizeHeight: KSIZE, resizeQuality: 'high' });
      this.renderer.copyTextureToTexture(new THREE.Texture(img), tex, null, new THREE.Vector3(0, 0, i)); img.close();   // (mipmaps of the whole array are made again)
    } catch (e) { console.error('texture failed', file, e); }
    this.pending--;
  }
  flatLayer(A, i) {
    const px = (r, g, b) => { const a = new Uint8Array(KSIZE * KSIZE * 4); for (let j = 0; j < a.length; j += 4) { a[j] = r; a[j + 1] = g; a[j + 2] = b; a[j + 3] = 255; } return new THREE.DataTexture(a, KSIZE, KSIZE); };
    for (const [t, c] of [[A.d, [255, 255, 255]], [A.n, [128, 128, 255]], [A.a, [255, 255, 255]]]) this.renderer.copyTextureToTexture(px(...c), t, null, new THREE.Vector3(0, 0, i));
  }
  arrayMaterial(A, double) {
    const dummy = this.dummy || (this.dummy = Object.assign(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), { needsUpdate: true }));
    const m = new THREE.MeshStandardMaterial({ map: dummy, normalMap: dummy, aoMap: dummy, roughnessMap: dummy, metalnessMap: dummy, roughness: 1, metalness: 1, vertexColors: true, side: double ? THREE.DoubleSide : THREE.FrontSide });
    const C = THREE.ShaderChunk, arr = (chunk, from, to) => C[chunk].split(from).join(to);
    m.onBeforeCompile = (s) => {
      s.uniforms.uKitTab = { value: A.tab }; s.uniforms.uKitRM = { value: A.rm }; s.uniforms.kArrD = { value: A.d }; s.uniforms.kArrN = { value: A.n }; s.uniforms.kArrA = { value: A.a };
      s.vertexShader = s.vertexShader.replace('#include <color_pars_vertex>', `#include <color_pars_vertex>\nattribute float kmat;\nuniform vec4 uKitTab[${KMAX}];\nuniform vec4 uKitRM[${KMAX}];\nvarying float vKL;\nvarying vec2 vKRM;`)
        .replace('#include <color_vertex>', '#include <color_vertex>\n{ int ki = int(kmat + 0.5); vec4 kt = uKitTab[ki]; vColor.rgb *= kt.rgb; vKL = kt.w; vKRM = uKitRM[ki].xy; }');
      s.fragmentShader = s.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform highp sampler2DArray kArrD;\nuniform highp sampler2DArray kArrN;\nuniform highp sampler2DArray kArrA;\nvarying float vKL;\nvarying vec2 vKRM;')
        .replace('#include <map_fragment>', arr('map_fragment', 'texture2D( map, vMapUv )', 'texture( kArrD, vec3( vMapUv, vKL ) )'))
        .replace('#include <aomap_fragment>', arr('aomap_fragment', 'texture2D( aoMap, vAoMapUv )', 'texture( kArrA, vec3( vAoMapUv, vKL ) )'))
        .replace('#include <roughnessmap_fragment>', arr('roughnessmap_fragment', 'texture2D( roughnessMap, vRoughnessMapUv )', 'texture( kArrA, vec3( vRoughnessMapUv, vKL ) )') + '\nroughnessFactor *= vKRM.x;')
        .replace('#include <metalnessmap_fragment>', arr('metalnessmap_fragment', 'texture2D( metalnessMap, vMetalnessMapUv )', 'texture( kArrA, vec3( vMetalnessMapUv, vKL ) )') + '\nmetalnessFactor *= vKRM.y;')
        .replace('#include <normal_fragment_maps>', arr('normal_fragment_maps', 'texture2D( normalMap, vNormalMapUv )', 'texture( kArrN, vec3( vNormalMapUv, vKL ) )'));
    };
    m.customProgramCacheKey = () => 'kitArray' + (double ? 'D' : 'F'); m.name = 'kitArray'; m.userData.kitArray = true;
    return this.occ(m);
  }
  canvas(name) {
    const key = 'canvas:' + name; let t = this.cache.get(key);
    if (!t) { const c = CANVAS[name](); t = new THREE.CanvasTexture(c); c.onRedraw = () => { t.needsUpdate = true; }; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; this.cache.set(key, t); }
    return t;
  }
  // Leaf cards: the stored normal is a soft shading normal, vertex colour carries tint x exposure; back-lit leaves glow toward the sun.
  foliage(m) {
    m.roughness = 0.8; m.userData.foliage = true;
    m.onBeforeCompile = (s) => {
      s.uniforms.uSunDir = U.uSunDir; s.uniforms.uSunCol = U.uSunCol; s.uniforms.uLeafTint = U.uLeafTint; s.uniforms.uTrans = U.uTrans; s.uniforms.uTime = U.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vWN; varying vec3 vWP;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 wp0 = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          #else
            vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #endif
          float sway = sin(uTime * 1.3 + wp0.x * 0.35 + wp0.z * 0.27) * 0.5 + sin(uTime * 2.9 + wp0.x * 1.7 + wp0.y * 1.1) * 0.25;
          transformed.xz += sway * 0.035 * smoothstep(2.0, 9.0, position.y);`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vWP = wp0;
          #ifdef USE_INSTANCING
            vWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          #else
            vWN = normalize(mat3(modelMatrix) * normal);
          #endif`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uLeafTint; uniform float uTrans; varying vec3 vWN; varying vec3 vWP;')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float distA = length(vWP - cameraPosition);
          diffuseColor.a *= 1.0 + smoothstep(25.0, 110.0, distA) * 0.55;
          diffuseColor.rgb *= uLeafTint;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 Vw = normalize(cameraPosition - vWP);
          float through = 0.15 + 0.85 * pow(max(dot(Vw, -uSunDir), 0.0), 2.0);
          float sunny = clamp(dot(normalize(vWN), uSunDir) * 0.5 + 0.65, 0.0, 1.0);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.35, 1.25, 0.35) * uSunCol * (0.2 * uTrans * through * sunny);`);
    };
    m.customProgramCacheKey = () => 'foliage';
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: m.map, alphaTest: 0.5 }); m.userData.depth = d;
  }
  // night lighting of emissive kit materials (windows, lamp lenses), called when the environment changes
  // windows and street lamps follow the night factor; ceiling lamps glow whenever powered. Each is scaled by its tag's supply.
  setEmissive(windows, lamps) { this.emis = [windows, lamps]; this.glowAll(); }
  // supply(tag) -> 0..1 for a power tag (district index as a string, or 'g'); untagged materials are always fully powered
  setPower(supply) { this.supply = supply; this.glowAll(); }
  glow(m) {
    const e = this.emis || [0, 0], kind = m.userData.emissive, tag = m.userData.tag;
    const p = tag === undefined || !this.supply ? 1 : this.supply(tag);
    m.emissiveIntensity = p * (kind === 'lamps' ? e[1] * 22 : kind === 'fixtures' ? 1.3 : e[0]);
  }
  glowAll() { for (const k in this.kit) if (this.kit[k].userData.emissive) this.glow(this.kit[k]); }
  // Street surfaces. Flat tops do not cast shadows (nothing lies under them); kerbs, walls and bridge concrete do.
  streets() {
    const M = this.m; const flatTop = (m) => { m.userData.noCast = true; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; return m; };
    M.asphalt = flatTop(this.ground(this.pbr('asphalt_02', 4.2), 'ROAD')); M.asphalt.color.setRGB(1.02, 1.01, 1.0);
    M.asphalt2 = flatTop(this.ground(this.pbr('asphalt_02', 3.4), 'ROAD2')); M.asphalt2.color.setRGB(1.22, 1.19, 1.13);
    M.dirtroad = flatTop(this.ground(this.pbr('dry_ground_01', 3.0), 'EARTH')); M.dirtroad.color.setRGB(0.9, 0.82, 0.7);
    M.paver = flatTop(this.ground(this.pbr('concrete_pavers', 1.3), 'PAVER')); M.paver.color.setRGB(1.5, 1.44, 1.32);
    M.verge = flatTop(this.ground(this.pbr('gravel_floor', 2.6), 'EARTH')); M.verge.color.setRGB(0.5, 0.49, 0.46); M.verge.normalScale.set(0.6, 0.6);
    M.kerbtop = this.pbr('concrete_wall_008', 2.0); M.kerbtop.color.setRGB(1.05, 1.03, 0.98);
    M.concrete = this.pbr('concrete_wall_008', 2.6); M.concrete.color.setRGB(1.0, 0.98, 0.94);
    M.ariq = this.pbr('cracked_concrete', 1.6); M.ariq.color.setRGB(0.86, 0.83, 0.78); M.ariq.side = THREE.DoubleSide;
    // painted kerb face: black / white segments with a 2 m period, paint worn back to bare concrete
    M.kerb = this.pbr('concrete_wall_008', 2.0);
    M.kerb.map = this.canvasTex(512, 128, (g, w, h, R) => {
      g.fillStyle = '#9b978c'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#e4e1d6'; g.fillRect(4, 0, w / 2 - 8, h); g.fillStyle = '#2b2c2f'; g.fillRect(w / 2 + 4, 0, w / 2 - 8, h);
      for (let i = 0; i < 260; i++) { g.globalAlpha = 0.2 + R() * 0.6; g.fillStyle = ['#9b978c', '#8a8479', '#a9a498'][i % 3]; const r = 1.5 + R() * 6; g.beginPath(); g.ellipse(R() * w, R() * h, r, r * (0.4 + R()), R() * 3, 0, 7); g.fill(); }
      g.globalAlpha = 0.5; g.fillStyle = '#6e6046'; g.fillRect(0, h * 0.8, w, h * 0.2); g.globalAlpha = 1;
    }, [2, 0.18]);
  }
  canvasTex(w, h, draw, tile) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
    let sd = 7; const R = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    draw(g, w, h, R); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso;
    t.repeat.set(1 / tile[0], 1 / tile[1]); return t;
  }
  // Ground-surface patch: large-scale tone variation, repair patches and stains on asphalt, moss on pavers, wetness and puddles.
  ground(mat, kind) {
    mat.defines = { ...(mat.defines || {}), [kind]: 1 };
    mat.onBeforeCompile = (s) => {
      s.uniforms.uWet = U.uWet; s.uniforms.uTime = U.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uWet; uniform float uTime;\n' + GLSL_NOISE)
        .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
          vec2 wp = vWPos.xz;
          float macro = fbm(wp * 0.13), fine = fbm(wp * 1.9 + 4.0);
          diffuseColor.rgb *= mix(0.80, 1.15, macro) * mix(0.91, 1.07, fine);
          float pudN = fbm(wp * 0.27 + 9.0);
          #if defined(ROAD) || defined(ROAD2)
            vec2 cs = wp / vec2(5.0, 9.0); vec2 cell = floor(cs), cuv = fract(cs); float hr = hash12(cell);
            vec2 c0 = vec2(0.25 + 0.5 * hash12(cell + 3.1), 0.25 + 0.5 * hash12(cell + 7.7)), hs = vec2(0.10 + 0.22 * hash12(cell + 1.3), 0.05 + 0.16 * hash12(cell + 5.9));
            vec2 dd = abs(cuv - c0) - hs; float dbox = max(dd.x, dd.y);
            #ifdef ROAD2
              float has = step(0.35, hr);
            #else
              float has = step(0.72, hr);
            #endif
            float inP = (1.0 - smoothstep(-0.004, 0.0, dbox)) * has; float tar = (1.0 - smoothstep(0.0, 0.012, abs(dbox))) * has;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.63, 0.68), inP);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035), tar * 0.7);
            float stain = smoothstep(0.62, 0.8, fbm(wp * vec2(0.5, 0.45) + 31.0)); diffuseColor.rgb *= 1.0 - stain * 0.35;
            float dust = smoothstep(0.55, 0.78, fbm(wp * 0.35 + 50.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.44, 0.33), dust * 0.45 * (1.0 - uWet * 0.6));
            pudN += inP * 0.06;
          #endif
          #ifdef EARTH
            float lit = smoothstep(0.45, 0.7, fbm(wp * 0.9 + 2.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.60, 0.44), lit * 0.5);
            float speck = smoothstep(0.62, 0.75, fbm(wp * 9.0)); diffuseColor.rgb *= 1.0 - speck * 0.28;
          #endif
          #ifdef PAVER
            float moss = smoothstep(0.55, 0.8, fbm(wp * 0.6 + 12.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.62), moss * 0.6);
          #endif
          float pud = smoothstep(0.44, 0.52, pudN) * uWet;
          diffuseColor.rgb *= mix(1.0, 0.42, uWet * 0.85);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.38, uWet); roughnessFactor = mix(roughnessFactor, 0.03, pud);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.8, pud); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.52, 0.55), pud);`);
    };
    mat.customProgramCacheKey = () => 'ground' + kind;
    return mat;
  }
  // one shared texture per file; `tile` = metres covered by one repeat
  tex(file, srgb, tile = 1) {
    const key = file + '|' + tile; let t = this.cache.get(key);
    if (!t) {
      this.pending++;
      t = this.tl.load(file, () => { this.pending--; }, undefined, () => { this.pending--; console.error('texture failed', file); });
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; t.repeat.set(1 / tile, 1 / tile);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      this.cache.set(key, t);
    }
    return t;
  }
  pbr(id, tile = 1, extra = {}) {
    const arm = this.tex(`/assets/tex/${id}_arm.jpg`, false, tile);
    return new THREE.MeshStandardMaterial({ map: this.tex(`/assets/tex/${id}_d.jpg`, true, tile), normalMap: this.tex(`/assets/tex/${id}_n.jpg`, false, tile),
      aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1, vertexColors: true, ...extra });
  }
  // Terrain: four layers blended by per-vertex weights, world-space UVs, macro variation, wetness.
  // terrain with holes (basement stair openings): holes = [cx, cz, ux, uz, hx, hz] * n in world metres (u = unit axis of the rectangle)
  terrainHoles(holes, clips) {
    const n = Math.min(MAX_HOLES, holes.length / 6), nc = Math.min(MAX_CLIPS, clips ? clips.length / 7 : 0); if (!n && !nc) return this.m.terrain;
    const m = this.terrain(); const A = [], B = [];
    for (let i = 0; i < MAX_HOLES; i++) { const o = i * 6; A.push(i < n ? new THREE.Vector4(holes[o], holes[o + 1], holes[o + 2], holes[o + 3]) : new THREE.Vector4()); B.push(i < n ? new THREE.Vector2(holes[o + 4], holes[o + 5]) : new THREE.Vector2()); }
    const CA = [], CB = []; for (let i = 0; i < MAX_CLIPS; i++) { const o = i * 7; CA.push(i < nc ? new THREE.Vector4(clips[o], clips[o + 1], clips[o + 2], clips[o + 3]) : new THREE.Vector4()); CB.push(i < nc ? new THREE.Vector3(clips[o + 4], clips[o + 5], clips[o + 6]) : new THREE.Vector3()); }
    m.userData.holes = { uHoleN: { value: n }, uHoleA: { value: A }, uHoleB: { value: B }, uClipN: { value: nc }, uClipA: { value: CA }, uClipB: { value: CB } }; return this.occ(m);
  }
  terrain() {
    const L = [['gravel_floor', 2.6, [0.78, 0.75, 0.70], 0.95], ['sparse_grass', 2.4, [0.92, 0.95, 0.74], 0.92], ['forest_leaves_02', 2.2, [0.95, 0.9, 0.8], 0.9], ['dry_ground_01', 3.0, [0.85, 0.82, 0.76], 0.95]];
    const uni = { uWet: U.uWet };
    L.forEach((l, i) => { uni['tA' + i] = { value: this.tex(`/assets/tex/${l[0]}_d.jpg`, true) }; uni['tN' + i] = { value: this.tex(`/assets/tex/${l[0]}_n.jpg`, false) }; });
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uni, mat.userData.holes || { uHoleN: { value: 0 }, uHoleA: { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector4()) }, uHoleB: { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector2()) },
        uClipN: { value: 0 }, uClipA: { value: Array.from({ length: MAX_CLIPS }, () => new THREE.Vector4()) }, uClipB: { value: Array.from({ length: MAX_CLIPS }, () => new THREE.Vector3()) } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 wgt; varying vec4 vWgt; varying vec3 vWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWgt = wgt; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vWgt; varying vec3 vWPos; uniform float uWet; uniform sampler2D tA0, tA1, tA2, tA3, tN0, tN1, tN2, tN3; vec3 gTN; float gRough;
        uniform int uHoleN; uniform vec4 uHoleA[${MAX_HOLES}]; uniform vec2 uHoleB[${MAX_HOLES}]; uniform int uClipN; uniform vec4 uClipA[${MAX_CLIPS}]; uniform vec3 uClipB[${MAX_CLIPS}];
        ${GLSL_NOISE}`)
        .replace('#include <map_fragment>', /* glsl */`
          for (int i = 0; i < ${MAX_HOLES}; i++) { if (i >= uHoleN) break; vec2 d = vWPos.xz - uHoleA[i].xy; vec2 u = uHoleA[i].zw;
            if (abs(dot(d, u)) < uHoleB[i].x && abs(dot(d, vec2(-u.y, u.x))) < uHoleB[i].y) discard; }     // basement stair openings
          for (int i = 0; i < ${MAX_CLIPS}; i++) { if (i >= uClipN) break; vec2 d = vWPos.xz - uClipA[i].xy; vec2 u = uClipA[i].zw;
            if (vWPos.y > uClipB[i].z && abs(dot(d, u)) < uClipB[i].x && abs(dot(d, vec2(-u.y, u.x))) < uClipB[i].y) discard; }     // no ground above a ground floor
          vec2 wp = vWPos.xz; float macro = fbm(wp * 0.11), mid = fbm(wp * 0.7 + 3.0), fine = fbm(wp * 2.3 + 9.0);
          vec4 w = max(vWgt, vec4(0.0)); w.y *= 0.55 + 1.2 * mid; w.z *= 0.6 + 0.9 * fine; w.w *= 0.5 + 1.3 * macro; w.x *= 0.7 + 0.6 * fbm(wp * 0.33 + 21.0);
          w = pow(w, vec4(1.6)); w /= (w.x + w.y + w.z + w.w + 1e-5);
          vec2 u0 = wp / ${L[0][1].toFixed(2)}, u1 = wp / ${L[1][1].toFixed(2)}, u2 = wp / ${L[2][1].toFixed(2)}, u3 = wp / ${L[3][1].toFixed(2)};
          vec3 c0 = texture2D(tA0, u0).rgb * vec3(${L[0][2]}), c3 = texture2D(tA3, u3).rgb * vec3(${L[3][2]});
          c0 = mix(vec3(dot(c0, vec3(0.3, 0.5, 0.2))), c0, 0.5) * vec3(0.78, 0.70, 0.57); c3 = mix(vec3(dot(c3, vec3(0.3, 0.5, 0.2))), c3, 0.55) * vec3(0.80, 0.71, 0.57);     // city dirt: warm loess dust (concepts c01/c02), darker than sand
          vec3 alb = c0 * w.x + texture2D(tA1, u1).rgb * vec3(${L[1][2]}) * w.y + texture2D(tA2, u2).rgb * vec3(${L[2][2]}) * w.z + c3 * w.w;
          gTN = (texture2D(tN0, u0).xyz * w.x + texture2D(tN1, u1).xyz * w.y + texture2D(tN2, u2).xyz * w.z + texture2D(tN3, u3).xyz * w.w) * 2.0 - 1.0;
          alb *= mix(0.80, 1.14, macro) * mix(0.92, 1.07, fine);
          float pud = smoothstep(0.50, 0.58, fbm(wp * 0.27 + 9.0)) * uWet * (1.0 - w.y);
          alb *= mix(1.0, 0.45, uWet * 0.85);
          diffuseColor.rgb *= alb; gRough = mix(0.95, 0.03, pud) * mix(1.0, 0.5, uWet);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <normal_fragment_maps>', /* glsl */`
          vec3 nW = inverseTransformDirection(normal, viewMatrix);
          nW = normalize(nW + vec3(gTN.x, 0.0, gTN.y) * 0.9);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`);
    };
    mat.customProgramCacheKey = () => 'terrain';
    return mat;
  }
  // Water: dark, glossy, slightly transparent, with moving ripples in the normal.
  water(color, opacity) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.2, metalness: 0, transparent: true, opacity });   // rough enough that sun glints stay soft
    mat.userData.noCast = true;
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = U.uTime;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; uniform float uTime;\n' + GLSL_NOISE)
        .replace('#include <normal_fragment_maps>', /* glsl */`
          vec2 wp = vWPos.xz; float t = uTime * 0.35;
          // ripples finer than a pixel far away only sparkle and flicker: fade them out with distance (and blur the glints)
          float far = smoothstep(30.0, 180.0, length(vWPos - cameraPosition)), fine = 0.35 * (1.0 - far), amp = 0.32 * (1.0 - 0.93 * far);
          float e = 0.12; float h0 = fbm(wp * 0.9 + vec2(t, t * 0.6)) + fine * fbm(wp * 2.6 - vec2(t * 1.3, t));
          float hx = fbm((wp + vec2(e, 0.0)) * 0.9 + vec2(t, t * 0.6)) + fine * fbm((wp + vec2(e, 0.0)) * 2.6 - vec2(t * 1.3, t));
          float hz = fbm((wp + vec2(0.0, e)) * 0.9 + vec2(t, t * 0.6)) + fine * fbm((wp + vec2(0.0, e)) * 2.6 - vec2(t * 1.3, t));
          vec3 nW = normalize(vec3((h0 - hx) * amp, e, (h0 - hz) * amp));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness + 0.06 * smoothstep(30.0, 180.0, length(vWPos - cameraPosition));')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.35;');   // the sun's mirror image: soft, not blinding
    };
    mat.customProgramCacheKey = () => 'water';
    return mat;
  }
  get(name) {
    if (name.startsWith('k:')) return this.kitMat(name.slice(2));
    if (!this.m[name]) { console.warn('unknown material', name); this.m[name] = new THREE.MeshStandardMaterial({ color: 0xff00ff }); }
    return this.m[name];
  }
}
