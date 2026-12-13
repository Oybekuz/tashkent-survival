// Material library: scanned PBR sets + canvas-painted details + shader patches (wetness, road paint, whitewash).
import * as THREE from 'three';
import { RNG, canvasTex, grime, GLSL_NOISE } from './util.js';

export const U = {           // uniforms shared by every patched material
  uWet: { value: 0 }, uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uLeafTint: { value: new THREE.Color(1, 1, 1) }, uTrans: { value: 1 },
};

export function makeMaterials(renderer, manager) {
  const tl = new THREE.TextureLoader(manager); const aniso = renderer.capabilities.getMaxAnisotropy();
  const cache = {};
  const clones = {};
  function tex(id, suf, srgb, tile) {
    const key = id + suf; let base = cache[key];
    if (!base) { clones[key] = []; base = cache[key] = tl.load(`/assets/tex/${id}${suf}.jpg`, () => { for (const c of clones[key]) c.needsUpdate = true; }); }
    const t = base.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / tile[0], 1 / tile[1]); t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    clones[key].push(t); if (base.image) t.needsUpdate = true;
    return t;
  }
  function pbr(id, tile = 1, extra = {}) {
    const tt = Array.isArray(tile) ? tile : [tile, tile];
    const arm = tex(id, '_arm', false, tt);
    return new THREE.MeshStandardMaterial({
      map: tex(id, '_d', true, tt), normalMap: tex(id, '_n', false, tt), aoMap: arm, roughnessMap: arm, metalnessMap: arm,
      roughness: 1, metalness: 1, vertexColors: true, ...extra,
    });
  }
  const flat = (color, rough = 0.7, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, vertexColors: true, ...extra });
  const R = RNG(77);
  const M = {};

  // ---------- walls
  M.brick = pbr('yellow_bricks', 1.55); M.brick.color.setRGB(1.10, 1.02, 0.86);
  M.brickFar = pbr('yellow_brick', 2.2); M.brickFar.color.setRGB(1.15, 1.02, 0.78);
  M.conc = pbr('concrete_wall_008', 2.6); M.conc.color.setRGB(1.0, 0.98, 0.94);
  M.concW = pbr('white_plaster_02', 3.1); M.concW.color.setRGB(1.18, 1.12, 0.98);
  M.plaster = pbr('painted_plaster_wall', 3.0);
  M.plinth = pbr('worn_plaster_wall', 3.2); M.plinth.color.setRGB(0.95, 0.9, 0.82);
  M.panel = pbr('concrete_panels', 5.5); M.panel.color.setRGB(1.12, 1.04, 0.90);
  M.peel = pbr('peeling_painted_wall', 2.0);
  M.shutter = pbr('painted_metal_shutter', 1.6);
  M.corr = pbr('corrugated_iron_02', 1.4);
  M.rust = pbr('rusty_metal_02', 1.5);
  M.planks = pbr('weathered_planks', 1.6);
  M.mBrick = pbr('yellow_brick', 3.4); M.mBrick.color.setRGB(1.25, 1.1, 0.86);
  M.frame = flat(0xffffff, 0.62, 0);
  M.metalDark = flat(0x24262a, 0.55, 0.7);
  M.steel = flat(0x8a8f92, 0.5, 0.85);
  M.pipeY = flat(0xd8a51c, 0.5, 0.1);
  M.cloth = flat(0xffffff, 0.9, 0, { side: THREE.DoubleSide });
  M.rubber = flat(0x1a1a1a, 0.92, 0);

  // ---------- glass: opaque, reflective, three variants (dark room / curtain / the few that stay lit at night)
  const curtain = canvasTex(256, 256, (g, w, h) => {
    const r = RNG(5); g.fillStyle = '#8f989a'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 6) { g.globalAlpha = r.range(0.05, 0.3); g.fillStyle = r.chance(0.5) ? '#dfe3e0' : '#39424a'; g.fillRect(x, 0, r.range(2, 6), h); }
    g.globalAlpha = 0.35; g.fillStyle = '#20262c'; g.fillRect(0, h * 0.72, w, h * 0.28); g.globalAlpha = 1;
  }, { repeat: [1 / 1.4, 1 / 1.6] });
  M.glass = flat(0x4a5860, 0.06, 0.92);
  M.glassCurt = flat(0xd8dcda, 0.16, 0.35, { map: curtain });
  const litTex = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ffb45a'); gr.addColorStop(0.6, '#f08a2a'); gr.addColorStop(1, '#5a2a08');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = RNG(9); for (let x = 0; x < w; x += 9) { g.globalAlpha = r.range(0.05, 0.35); g.fillStyle = '#3a1800'; g.fillRect(x, 0, r.range(2, 7), h); }
    g.globalAlpha = 0.55; g.fillStyle = '#120800'; g.fillRect(w * 0.55, h * 0.45, w * 0.3, h * 0.55); g.globalAlpha = 1;   // a silhouette of furniture
  }, { repeat: [1 / 1.5, 1 / 1.6] });
  M.glassLit = new THREE.MeshStandardMaterial({ color: 0x70767a, roughness: 0.15, metalness: 0.5, map: curtain, emissive: 0xffffff, emissiveMap: litTex, emissiveIntensity: 0, vertexColors: true });
  M.glassCold = new THREE.MeshStandardMaterial({ color: 0x70767a, roughness: 0.15, metalness: 0.5, map: curtain, emissive: 0x7fb4ff, emissiveMap: litTex, emissiveIntensity: 0, vertexColors: true });

  // ---------- air conditioner box
  M.ac = new THREE.MeshStandardMaterial({
    roughness: 0.55, metalness: 0.1, vertexColors: true, map: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#d9d6cc'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#8f8c84'; g.lineWidth = 2; for (let y = 14; y < h - 10; y += 9) { g.beginPath(); g.moveTo(10, y); g.lineTo(w - 10, y); g.stroke(); }
      g.fillStyle = '#d9d6cc'; g.beginPath(); g.arc(w * 0.4, h * 0.5, 96, 0, 7); g.fill();
      g.fillStyle = '#2c2e30'; g.beginPath(); g.arc(w * 0.4, h * 0.5, 88, 0, 7); g.fill();
      g.strokeStyle = '#b9b6ad'; g.lineWidth = 3; for (let r = 12; r < 88; r += 12) { g.beginPath(); g.arc(w * 0.4, h * 0.5, r, 0, 7); g.stroke(); }
      for (let a = 0; a < 6; a++) { g.beginPath(); g.moveTo(w * 0.4, h * 0.5); g.lineTo(w * 0.4 + Math.cos(a) * 88, h * 0.5 + Math.sin(a) * 88); g.stroke(); }
      grime(g, w, h, R, 60, ['#6a5a40', '#3c3a34'], 0.03, 0.12, 6, 40);
      g.fillStyle = 'rgba(90,60,30,0.25)'; g.fillRect(0, h - 26, w, 26);
    }),
  });

  // ---------- painted kerb: black / white segments, 2 m period, paint worn to bare concrete
  M.kerb = pbr('concrete_wall_008', [2, 2]);
  M.kerb.map = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#9b978c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e4e1d6'; g.fillRect(4, 0, w / 2 - 8, h); g.fillStyle = '#26272a'; g.fillRect(w / 2 + 4, 0, w / 2 - 8, h);
    grime(g, w, h, R, 220, ['#9b978c', '#8a8479', '#a9a498'], 0.2, 0.8, 1.5, 7);
    grime(g, w, h, R, 30, ['#6e6048'], 0.08, 0.2, 10, 40);
    g.fillStyle = 'rgba(110,96,70,0.5)'; g.fillRect(0, h * 0.82, w, h * 0.18);
  }, { repeat: [1 / 2, 1 / 0.45] });
  M.kerb.color.setRGB(1, 1, 1);

  // ---------- ground family (patched: macro variation, wetness, puddles, road paint)
  M.road = pbr('asphalt_02', 4.2); M.road.color.setRGB(1.08, 1.07, 1.05);
  M.paver = pbr('concrete_pavers', 1.3); M.paver.color.setRGB(1.55, 1.48, 1.36);
  M.earth = pbr('gravel_floor', 2.6); M.earth.color.setRGB(0.84, 0.81, 0.74); M.earth.normalScale.set(0.6, 0.6);
  M.yard = pbr('gravel_floor', 3.0); M.yard.color.setRGB(0.78, 0.72, 0.62);
  M.plaza = pbr('herringbone_pavement_03', 3.0); M.plaza.color.setRGB(1.5, 1.4, 1.22);
  patchGround(M.road, 'ROAD'); patchGround(M.paver, 'PAVER'); patchGround(M.earth, 'EARTH'); patchGround(M.yard, 'EARTH'); patchGround(M.plaza, 'PAVER');
  M.water = new THREE.MeshStandardMaterial({ color: 0x1c2a22, roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.86 });
  M.water.userData.noCast = true;

  // ---------- bark with lime whitewash below ~1.3 m
  M.bark = pbr('bark_platanus', [0.9, 1.3]); M.bark.color.setRGB(1.9, 1.9, 1.75);
  M.bark.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n' + GLSL_NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float bl = dot(diffuseColor.rgb, vec3(0.33));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(bl) * vec3(1.0, 1.0, 0.9), 0.55);
        float flakes = smoothstep(0.50, 0.56, fbm(vec2(atan(vWPos.x, vWPos.z) * 2.0 + vWPos.x * 3.0, vWPos.y * 1.6 + vWPos.z * 3.0) + 7.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.56, 0.42) * (0.6 + 0.8 * bl), flakes * 0.5);
        float limeN = fbm(vec2(atan(vWPos.x, vWPos.z) * 3.0 + vWPos.x * 6.0, vWPos.y * 5.0 + vWPos.z * 6.0));
        float lime = smoothstep(1.55, 1.3, vWPos.y + (limeN - 0.5) * 0.35) * smoothstep(0.1, 0.45, limeN + 0.25);
        lime *= smoothstep(-0.02, 0.22, vWPos.y + (limeN - 0.5) * 0.2) * 0.75 + 0.25;
        vec3 limeCol = vec3(0.90, 0.89, 0.84) * (0.66 + 0.34 * diffuseColor.g) * (0.86 + 0.2 * fbm(vec2(atan(vWPos.x, vWPos.z) * 14.0, vWPos.y * 1.5))) * mix(vec3(0.72, 0.66, 0.55), vec3(1.0), smoothstep(0.1, 0.55, vWPos.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, limeCol, lime * 0.93);`);
  };
  M.bark.customProgramCacheKey = () => 'bark';

  // ---------- shop signs (generic words only), mural, mosque tile
  M.sign = new THREE.MeshStandardMaterial({
    roughness: 0.7, vertexColors: true, map: canvasTex(1024, 256, (g, w, h) => {
      const words = [['NON', '#b33a2b', '#f1e6c8'], ['DORIXONA', '#e9e6dc', '#1d7a54'], ['OZIQ-OVQAT', '#1f4f8f', '#f4d24a'], ['SARTAROSH', '#d8c48a', '#3a2a22']];
      for (let i = 0; i < 4; i++) {
        const x = i * w / 4; g.fillStyle = words[i][1]; g.fillRect(x, 0, w / 4, h);
        g.fillStyle = words[i][2]; g.font = `bold ${i === 2 ? 34 : 44}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(words[i][0], x + w / 8, h / 2);
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 6; g.strokeRect(x + 3, 3, w / 4 - 6, h - 6);
      }
      g.fillStyle = 'rgba(214,200,170,0.38)'; g.fillRect(0, 0, w, h);                       // sun fade
      grime(g, w, h, R, 260, ['#c9bda0', '#8a7a5a', '#efe8d6'], 0.05, 0.4, 3, 30);
    }),
  });
  M.mural = new THREE.MeshStandardMaterial({
    roughness: 0.85, vertexColors: true, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    map: canvasTex(512, 1024, (g, w, h) => {
      // an original faded mosaic: a sun, cotton bolls and a band of girih — nothing borrowed
      g.clearRect(0, 0, w, h); const T = 16;
      const cx = w / 2, cy = h * 0.34;
      const paint = (col, fn) => { g.fillStyle = col; fn(); };
      paint('#c9b48a', () => g.fillRect(0, 0, w, h));
      paint('#2f7f8c', () => g.fillRect(0, h * 0.62, w, h * 0.38));
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; paint(i % 2 ? '#d99a2b' : '#c2552d', () => { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a - 0.09) * 420, cy + Math.sin(a - 0.09) * 420); g.lineTo(cx + Math.cos(a + 0.09) * 420, cy + Math.sin(a + 0.09) * 420); g.fill(); }); }
      paint('#e8c14a', () => { g.beginPath(); g.arc(cx, cy, 120, 0, 7); g.fill(); });
      paint('#f3e7c4', () => { g.beginPath(); g.arc(cx, cy, 78, 0, 7); g.fill(); });
      for (let k = 0; k < 5; k++) { const bx = 70 + k * 93, by = h * 0.66 + (k % 2) * 60; paint('#f2efe4', () => { for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(bx + Math.cos(j * 1.57) * 22, by + Math.sin(j * 1.57) * 22, 26, 0, 7); g.fill(); } }); paint('#5a4a2a', () => g.fillRect(bx - 4, by + 30, 8, 150)); }
      g.strokeStyle = '#1d4f66'; g.lineWidth = 10; for (let x = 0; x <= w; x += 64) { g.beginPath(); g.moveTo(x, h * 0.9); g.lineTo(x + 32, h * 0.86); g.lineTo(x + 64, h * 0.9); g.lineTo(x + 32, h * 0.94); g.closePath(); g.stroke(); }
      // tesserae grid + losses
      g.strokeStyle = 'rgba(60,50,40,0.35)'; g.lineWidth = 1; for (let x = 0; x < w; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y < h; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.fillStyle = 'rgba(205,192,165,0.42)'; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-out'; const r = RNG(31);
      for (let i = 0; i < 520; i++) { const edge = r.chance(0.6); const x = Math.floor((edge ? (r.chance(0.5) ? r() * 0.12 : 1 - r() * 0.12) : r()) * w / T) * T, y = Math.floor(r() * h / T) * T; g.fillRect(x, y, T * r.int(1, 3), T * r.int(1, 3)); }
      g.globalCompositeOperation = 'source-over';
    }),
  });
  M.mural.userData.noCast = true;
  M.tile = new THREE.MeshStandardMaterial({
    roughness: 0.28, vertexColors: true, map: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#1d5fa0'; g.fillRect(0, 0, w, h); const n = 8, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = i * s + s / 2, y = j * s + s / 2;
        g.fillStyle = (i + j) % 2 ? '#22a6a0' : '#f0ead6'; g.beginPath();
        for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, rr = (k % 2 ? 0.2 : 0.46) * s; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill();
        g.fillStyle = '#0d2f66'; g.beginPath(); g.arc(x, y, s * 0.09, 0, 7); g.fill();
      }
      g.strokeStyle = '#e9c35a'; g.lineWidth = 3; for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
    }, { repeat: [1 / 4, 1 / 4] }),
  });
  M.dome = new THREE.MeshStandardMaterial({
    color: 0x17b5aa, roughness: 0.3, metalness: 0.0, vertexColors: true, map: canvasTex(256, 256, (g, w, h) => {
      const r = RNG(3); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = 205 + r.int(-28, 30); g.fillStyle = `rgb(${v - 20},${v},${v - 4})`; g.fillRect(x * 16, y * 16, 16, 16); }
      g.strokeStyle = 'rgba(20,60,70,0.5)'; g.lineWidth = 1; for (let i = 0; i <= 16; i++) { g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.moveTo(0, i * 16); g.lineTo(w, i * 16); g.stroke(); }
    }, { repeat: [6, 3] }),
  });
  M.gold = flat(0xd9a93a, 0.35, 1.0);
  M.farBlock = new THREE.MeshStandardMaterial({
    roughness: 0.9, vertexColors: true, map: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#cfc6b2'; g.fillRect(0, 0, w, h); const r = RNG(12);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = r.chance(0.2) ? '#8d9aa0' : '#56626a'; g.fillRect(x * 32 + 7, y * 32 + 8, 18, 15); g.fillStyle = '#b9b09c'; g.fillRect(x * 32 + 4, y * 32 + 24, 24, 3); }
    }, { repeat: [1 / 26, 1 / 23] }),
  });
  for (const k in M) M[k].name = k;
  return M;
}

function patchGround(mat, kind) {
  mat.defines = { ...(mat.defines || {}), [kind]: 1 };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uWet = U.uWet; s.uniforms.uTime = U.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uWet; uniform float uTime;\n' + GLSL_NOISE)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        vec2 wp = vWPos.xz;
        float macro = fbm(wp * 0.13), fine = fbm(wp * 1.9 + 4.0);
        diffuseColor.rgb *= mix(0.78, 1.16, macro) * mix(0.90, 1.08, fine);
        float pudN = fbm(wp * 0.27 + 9.0);
        #ifdef ROAD
          vec2 cs = vec2(wp.x / 4.0 + 0.5, wp.y / 11.0); vec2 cell = floor(cs), cuv = fract(cs); float hr = hash12(cell);
          vec2 c0 = vec2(0.25 + 0.5 * hash12(cell + 3.1), 0.25 + 0.5 * hash12(cell + 7.7)), hs = vec2(0.10 + 0.22 * hash12(cell + 1.3), 0.05 + 0.16 * hash12(cell + 5.9));
          vec2 dd = abs(cuv - c0) - hs; float dbox = max(dd.x, dd.y); float has = step(0.5, hr);
          float inP = (1.0 - smoothstep(-0.004, 0.0, dbox)) * has;
          float tar = (1.0 - smoothstep(0.0, 0.012, abs(dbox))) * has;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.60, 0.61, 0.66), inP);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035), tar * 0.75);
          float flake = smoothstep(0.36, 0.60, fbm(wp * vec2(6.0, 2.2) + 3.0));
          float dash = step(fract(wp.y / 7.5 + 0.15), 0.42) * (1.0 - smoothstep(0.06, 0.08, abs(wp.x)));
          float edgeL = (1.0 - smoothstep(0.05, 0.07, abs(abs(wp.x) - 3.5))) * 0.55;
          float paint = max(dash, edgeL) * flake * (1.0 - inP);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.79, 0.73), paint * 0.88);
          float stain = smoothstep(0.62, 0.8, fbm(wp * vec2(0.9, 0.35) + 31.0)) * smoothstep(1.2, 2.6, abs(wp.x));
          diffuseColor.rgb *= 1.0 - stain * 0.45;
          float dust = smoothstep(2.3, 3.98, abs(wp.x) + (fbm(wp * vec2(1.6, 0.22)) - 0.5) * 2.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.45, 0.33), dust * 0.8 * (1.0 - uWet * 0.6));
          pudN += 0.10 * smoothstep(1.5, 3.9, abs(wp.x)) + inP * 0.06;
        #endif
        #ifdef EARTH
          float lit = smoothstep(0.45, 0.7, fbm(wp * 0.9 + 2.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.70, 0.58, 0.42), lit * 0.55);
          float speck = smoothstep(0.62, 0.75, fbm(wp * 9.0)); diffuseColor.rgb *= 1.0 - speck * 0.3;
        #endif
        #ifdef PAVER
          float moss = smoothstep(0.55, 0.8, fbm(wp * 0.6 + 12.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.74, 0.62), moss * 0.6);
        #endif
        float pud = smoothstep(0.44, 0.52, pudN) * uWet;
        diffuseColor.rgb *= mix(1.0, 0.42, uWet * 0.85);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.38, uWet);
        roughnessFactor = mix(roughnessFactor, 0.03, pud);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.8, pud); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.52, 0.55), pud);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (pud > 0.0) {
          vec2 rc = floor(wp * 2.2), rf = fract(wp * 2.2) - 0.5; float rh = hash12(rc);
          float rt = fract(uTime * 1.3 + rh); float rr = length(rf - (vec2(hash12(rc + 2.0), hash12(rc + 5.0)) - 0.5) * 0.5);
          float ring = sin((rr - rt * 0.45) * 60.0) * smoothstep(0.08, 0.0, abs(rr - rt * 0.45)) * (1.0 - rt);
          vec3 flatN = normalize(nonPerturbedNormal + vec3(dFdx(ring), dFdy(ring), 0.0) * 0.6);
          normal = normalize(mix(normal, flatN, pud));
        }`);
  };
  mat.customProgramCacheKey = () => 'ground' + kind;
}
