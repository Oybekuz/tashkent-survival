// Post stack: HDR MSAA scene -> depth AO (half res, bilateral) -> atmosphere + light shafts -> eye adaptation -> bloom ->
// grade / tone map / grain.
// Quality from renderer.gfx (GFX in env.js: AO samples, bloom, shafts, fog, MSAA samples; the game sizes it by the render scale).
// Debug views by query: look=ao (AO term), look=aoraw (AO before the blur), look=depth.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { gfxOf } from './env.js';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH_FN = /* glsl */`
  uniform sampler2D tDepth; uniform mat4 uProjInv;
  vec3 viewPos(vec2 uv){ float z = texture2D(tDepth, uv).x; vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export class Post {
  constructor(renderer, W, H) {
    this.r = renderer; this.W = W; this.H = H; const G = this.gfx = gfxOf(renderer);
    const depth = new THREE.DepthTexture(W, H, THREE.FloatType); depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.sceneRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: G.msaa ?? 4, depthTexture: depth });
    const hw = W >> 1, hh = H >> 1; const half = () => new THREE.WebGLRenderTarget(hw, hh, { type: THREE.HalfFloatType, depthBuffer: false });
    this.aoRT = half(); this.aoRT2 = half();
    this.compRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qscene = new THREE.Scene(); this.qscene.add(this.quad); this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mk = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });

    // AO: hemisphere samples around the reconstructed normal, more of them close in (contact) than far out; the sample
    // pattern turns over a 4x4 pixel tile, and the blur below averages exactly that tile, so no noise or pattern is left
    this.aoMat = mk(/* glsl */`
      varying vec2 vUv; ${DEPTH_FN}
      #define AO_N ${Math.max(1, G.ao)}
      uniform mat4 uProj; uniform vec2 uPx; uniform float uRadius, uStrength;
      float bay2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
      float bay4(vec2 a){ return bay2(0.5 * a) * 0.25 + bay2(a); }
      // positions are read at depth texel centres: this pass runs at half size, and a lookup between two texels would pick
      // either one and the reconstructed surface would step (stripes along lines of equal depth)
      vec3 vpT(vec2 uv){ return viewPos((floor(uv / uPx) + 0.5) * uPx); }
      void main(){
        vec2 uv0 = (floor(gl_FragCoord.xy) * 2.0 + 0.5) * uPx;
        float z0 = texture2D(tDepth, uv0).x; if (z0 >= 0.99999) { gl_FragColor = vec4(1.0, 1e4, 0.0, 1.0); return; }
        vec3 p = viewPos(uv0);
        vec3 px = viewPos(uv0 + vec2(uPx.x, 0.0)) - p, mx = p - viewPos(uv0 - vec2(uPx.x, 0.0));
        vec3 py = viewPos(uv0 + vec2(0.0, uPx.y)) - p, my = p - viewPos(uv0 - vec2(0.0, uPx.y));
        vec3 dx = abs(px.z) < abs(mx.z) ? px : mx, dy = abs(py.z) < abs(my.z) ? py : my;
        vec3 n = normalize(cross(dx, dy));
        float k = uProj[1][1] * 0.5;
        float sr = clamp(uRadius * k / -p.z, 5.0 * uPx.y, 0.12);           // radius on screen (uv, vertical)
        float rw = sr * -p.z / k;                                           // radius in metres actually used
        float rot = bay4(gl_FragCoord.xy) * 6.2831853, jr = bay4(gl_FragCoord.yx + vec2(1.0, 2.0));
        float occ = 0.0;
        for (int i = 0; i < AO_N; i++) {
          float t = (float(i) + jr) / float(AO_N); float a = rot + float(i) * 2.39996;
          vec2 o = vec2(cos(a) * uPx.x / uPx.y, sin(a)) * (t * t * 0.8 + t * 0.2) * sr;
          vec3 v = vpT(uv0 + o) - p; float d = length(v);
          float c = dot(v, n) / max(d, 1e-4);
          occ += max(c - 0.12, 0.0) * (1.0 - smoothstep(0.4, 1.0, d / rw));
        }
        float ao = clamp(1.0 - uStrength * occ / float(AO_N), 0.0, 1.0);
        gl_FragColor = vec4(ao * ao, -p.z, 0.0, 1.0);
      }`, { tDepth: { value: depth }, uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2(1 / W, 1 / H) }, uRadius: { value: 1.0 }, uStrength: { value: 3.0 } });

    // 4x4 bilateral box (half resolution): weights fall off with the depth difference, so AO does not bleed across edges
    this.blurMat = mk(/* glsl */`
      varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uDir;
      void main(){ vec2 c = texture2D(tAO, vUv).rg; float s = 0.0, w = 0.0;
        for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
          vec2 t = texture2D(tAO, vUv + vec2(float(x), float(y)) * uDir).rg; float ww = max(0.0, 1.0 - abs(t.g - c.g) / (0.04 * c.g + 0.08));
          s += t.r * ww; w += ww; }
        gl_FragColor = vec4(w > 0.0 ? s / w : c.r, c.g, 0.0, 1.0); }`, { tAO: { value: null }, uDir: { value: new THREE.Vector2() } });

    this.compMat = mk(/* glsl */`
      varying vec2 vUv; ${DEPTH_FN}
      uniform sampler2D tColor, tAO; uniform mat4 uViewInv; uniform vec3 uCam;
      uniform vec3 uFogCol, uFogSun, uLightDir, uShaftCol; uniform float uFogD, uFogK, uFogY0, uFogMax, uFogSunPow, uAO, uShaft, uTime; uniform vec2 uLightUV; uniform float uLightVis; uniform float uDbg, uShowAO, uLitLum;
      void main(){
        vec3 col = texture2D(tColor, vUv).rgb; if (any(isnan(col)) || any(isinf(col))) col = vec3(uDbg, 0.0, uDbg); col = min(col, vec3(120.0)); float z = texture2D(tDepth, vUv).x; bool sky = z >= 0.99999;
        vec3 vp = viewPos(vUv); vec3 rd = normalize((uViewInv * vec4(normalize(vp), 0.0)).xyz); float dist = sky ? 2500.0 : length(vp);
        float ao = texture2D(tAO, vUv).r; float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        // AO stands for blocked sky light: it shows fully in shade and only partly on sunlit surfaces (judged by brightness)
        float aoW = uAO * (1.0 - 0.5 * smoothstep(0.4, 1.2, lum / uLitLum));
        if (!sky) col *= mix(1.0, ao, aoW) * mix(vec3(1.0), vec3(0.9, 0.95, 1.06), (1.0 - ao) * aoW);
        // exponential height fog, analytic integral along the ray
        float dy = rd.y * dist; float kk = uFogK * dy; float integ = abs(kk) > 0.001 ? (1.0 - exp(-kk)) / kk : 1.0;
        float od = uFogD * exp(-uFogK * (uCam.y - uFogY0)) * dist * integ; float f = min(1.0 - exp(-od), uFogMax);
        if (sky) f *= smoothstep(0.42, 0.0, rd.y);
        float sunAmt = pow(max(dot(rd, uLightDir), 0.0), uFogSunPow);
        vec3 fc = mix(uFogCol, uFogSun, sunAmt);
        col = mix(col, fc, f);
        // light shafts: march toward the light on screen, gather sky that is not occluded
        if (uShaft > 0.0 && uLightVis > 0.0) {
          vec2 dlt = (uLightUV - vUv); float len = length(dlt); dlt *= min(1.0, 0.75 / max(len, 1e-3)) / 28.0; float j = ign(gl_FragCoord.xy + 13.0);
          float acc = 0.0; vec2 uv = vUv + dlt * j; float wgt = 1.0;
          for (int i = 0; i < 28; i++) { float zz = texture2D(tDepth, uv).x; acc += step(0.99999, zz) * wgt; wgt *= 0.965; uv += dlt; }
          float fall = exp(-len * 2.2);
          col += uShaftCol * uShaft * acc / 28.0 * fall * uLightVis;
        }
        if (uShowAO > 0.0) col = vec3(ao * 0.6);
        if (uShowAO > 1.0) col = vec3(fract(-vp.z * 8.0)) * 0.6;
        gl_FragColor = vec4(col, 1.0);
      }`, {
      tDepth: { value: depth }, tColor: { value: this.sceneRT.texture }, tAO: { value: /look=aoraw/.test(location.search) ? this.aoRT.texture : this.aoRT2.texture }, uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() },
      uFogCol: { value: new THREE.Color() }, uFogSun: { value: new THREE.Color() }, uLightDir: { value: new THREE.Vector3() }, uShaftCol: { value: new THREE.Color() },
      uFogD: { value: 0.001 }, uFogK: { value: 0.05 }, uFogY0: { value: 0 }, uFogMax: { value: 0.9 }, uFogSunPow: { value: 8 }, uAO: { value: 1 }, uShaft: { value: 0 }, uTime: { value: 0 }, uLightUV: { value: new THREE.Vector2() }, uLightVis: { value: 0 }, uDbg: { value: 0 }, uLitLum: { value: 1 }, uShowAO: { value: /look=depth/.test(location.search) ? 2 : /look=ao/.test(location.search) ? 1 : 0 },
    });

    this.finalMat = mk(/* glsl */`
      varying vec2 vUv; uniform sampler2D tColor; uniform float uExposure, uContrast, uSat, uVig, uGrain, uTime, uCA, uToe; uniform vec3 uShadowTint, uHighTint, uGain; uniform vec2 uRes;
      ${DEPTH_FN.split('\n')[3]}
      vec3 curve(vec3 x){ x = max(x, 0.0); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      void main(){
        vec2 c = vUv - 0.5; float r2 = dot(c, c);
        vec3 col; col.r = texture2D(tColor, vUv - c * uCA * r2).r; col.g = texture2D(tColor, vUv).g; col.b = texture2D(tColor, vUv + c * uCA * r2).b;
        col *= uExposure * uGain;
        // filmic curve applied partly on luminance to hold hue in the highlights
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); vec3 a = curve(col); vec3 b = col * (curve(vec3(l)).r / max(l, 1e-4));
        col = mix(a, b, 0.4);
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, col * uShadowTint * 2.0, (1.0 - smoothstep(0.0, 0.42, lum)) * 0.5) + uToe * uShadowTint * (1.0 - smoothstep(0.0, 0.25, lum));
        col *= mix(vec3(1.0), uHighTint, smoothstep(0.35, 1.0, lum));
        lum = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(lum), col, uSat);
        col = pow(max(col, 0.0), vec3(1.0 / 2.2));
        col = (col - 0.5) * uContrast + 0.5;
        col *= 1.0 - uVig * smoothstep(0.12, 0.75, r2 * 1.25);
        float g = ign(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5; col += g * uGrain * (1.0 - 0.6 * dot(col, vec3(0.333)));
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }`, {
      tColor: { value: this.compRT.texture }, uExposure: { value: 1 }, uContrast: { value: 1 }, uSat: { value: 1 }, uVig: { value: 0.2 }, uGrain: { value: 0.02 }, uTime: { value: 0 }, uCA: { value: 0.004 }, uToe: { value: 0 },
      uShadowTint: { value: new THREE.Color(0.5, 0.5, 0.5) }, uHighTint: { value: new THREE.Color(1, 1, 1) }, uGain: { value: new THREE.Color(1, 1, 1) }, uRes: { value: new THREE.Vector2(W, H) },
    });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.2, 0.6, 1.0);

    // Eye adaptation that only darkens: the exposure of each time of day is tuned for the street; a lamp-lit room or a
    // bright hall seen at night (exposure x3) would glare. The mean log brightness of the image (centre-weighted) goes down
    // to 1 x 1 in four small passes, then eases toward the new value over about a second; the final pass scales the
    // exposure down when the adapted brightness is above uKey, never up (dark places stay dark).
    const rt = (n) => new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.lumRT = [rt(64), rt(16), rt(4), rt(1)]; this.adaptRT = [rt(1), rt(1)]; this.adaptI = 0; this.lastT = -1;
    this.lumMat = mk(/* glsl */`
      varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uPx;
      void main(){ vec3 c = vec3(0.0); for (int i = 0; i < 4; i++) { vec2 o = (vec2(float(i & 1), float(i >> 1)) - 0.5) * uPx * 0.5; c += texture2D(tColor, vUv + o).rgb; }
        float l = dot(c * 0.25, vec3(0.2126, 0.7152, 0.0722)); vec2 d = vUv - 0.5; float w = 1.0 - 0.75 * smoothstep(0.05, 0.5, length(d * vec2(1.3, 1.0)));
        gl_FragColor = vec4(log(max(l, 1e-4)) * w, w, 0.0, 1.0); }`, { tColor: { value: this.compRT.texture }, uPx: { value: new THREE.Vector2(1 / 64, 1 / 64) } });
    this.downMat = mk(/* glsl */`
      varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uPx;
      void main(){ vec2 s = vec2(0.0); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) s += texture2D(tIn, vUv + (vec2(float(x), float(y)) - 1.5) * uPx).rg;
        gl_FragColor = vec4(s * 0.0625, 0.0, 1.0); }`, { tIn: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.adaptMat = mk(/* glsl */`
      varying vec2 vUv; uniform sampler2D tLum, tPrev; uniform float uK;
      void main(){ vec2 m = texture2D(tLum, vec2(0.5)).rg; float cur = exp(m.x / max(m.y, 1e-4)), prev = texture2D(tPrev, vec2(0.5)).r;
        if (!(prev > 0.0) || prev > 1e4) prev = cur;
        gl_FragColor = vec4(prev + (cur - prev) * uK, 0.0, 0.0, 1.0); }`, { tLum: { value: this.lumRT[3].texture }, tPrev: { value: null }, uK: { value: 1 } });
    Object.assign(this.finalMat.uniforms, { tAdapt: { value: this.adaptRT[0].texture }, uKey: { value: 0.3 }, uMinK: { value: 0.35 } });
    this.finalMat.fragmentShader = this.finalMat.fragmentShader
      .replace('uniform vec2 uRes;', 'uniform vec2 uRes; uniform sampler2D tAdapt; uniform float uKey, uMinK;')
      .replace('col *= uExposure * uGain;', 'float adapted = texture2D(tAdapt, vec2(0.5)).r * uExposure; col *= uExposure * uGain * (uMinK < 1.0 ? clamp(uKey / max(adapted, 1e-4), uMinK, 1.0) : 1.0);');
  }
  dispose() { for (const k of ['sceneRT', 'aoRT', 'aoRT2', 'compRT']) this[k].dispose(); for (const r of [...this.lumRT, ...this.adaptRT]) r.dispose(); this.bloom.dispose(); }
  // adapted scene brightness after exposure (for tuning uKey; reads back from the GPU, so not every frame)
  adaptedLum() { const b = new Float32Array(4); this.r.readRenderTargetPixels(this.adaptRT[this.adaptI], 0, 0, 1, 1, b); return b[0] * this.finalMat.uniforms.uExposure.value; }
  _pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.qscene, this.qcam); }
  render(scene, camera, time) {
    const r = this.r;
    r.setRenderTarget(this.sceneRT); r.render(scene, camera);
    const pinv = camera.projectionMatrixInverse;
    this.aoMat.uniforms.uProjInv.value.copy(pinv); this.aoMat.uniforms.uProj.value.copy(camera.projectionMatrix);
    if (this.gfx.ao > 0) {
      this._pass(this.aoMat, this.aoRT);
      this.blurMat.uniforms.tAO.value = this.aoRT.texture; this.blurMat.uniforms.uDir.value.set(2 / this.W, 2 / this.H); this._pass(this.blurMat, this.aoRT2);
    }
    const cu = this.compMat.uniforms; cu.uProjInv.value.copy(pinv); cu.uViewInv.value.copy(camera.matrixWorld); cu.uCam.value.copy(camera.position); cu.uTime.value = time;
    // light position on screen
    const lp = cu.uLightDir.value.clone().multiplyScalar(1000).add(camera.position).project(camera);
    const front = cu.uLightDir.value.dot(camera.getWorldDirection(new THREE.Vector3()));
    cu.uLightUV.value.set(lp.x * 0.5 + 0.5, lp.y * 0.5 + 0.5); cu.uLightVis.value = THREE.MathUtils.smoothstep(front, 0.2, 0.6);
    this._pass(this.compMat, this.compRT);
    if (this.finalMat.uniforms.uMinK.value < 1) {
      this._pass(this.lumMat, this.lumRT[0]);
      for (let i = 1; i < 4; i++) { const d = this.downMat.uniforms; d.tIn.value = this.lumRT[i - 1].texture; d.uPx.value.setScalar(1 / this.lumRT[i - 1].width); this._pass(this.downMat, this.lumRT[i]); }
      const dt = this.lastT < 0 ? 1e3 : Math.min(1, Math.max(0, time - this.lastT)); this.lastT = time;
      const a = this.adaptMat.uniforms; a.tPrev.value = this.adaptRT[this.adaptI].texture; a.uK.value = 1 - Math.exp(-dt * 2.2);
      this.adaptI ^= 1; this._pass(this.adaptMat, this.adaptRT[this.adaptI]); this.finalMat.uniforms.tAdapt.value = this.adaptRT[this.adaptI].texture;
    }
    if (this.bloom.strength > 0) this.bloom.render(r, null, this.compRT, 0, false);
    this.finalMat.uniforms.uTime.value = time;
    this._pass(this.finalMat, null);
  }
}
