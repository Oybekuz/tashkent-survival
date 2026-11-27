// Sky dome, sun / moon lighting, fog and weather.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './util.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
const DAY = { zen: C(0.16, 0.36, 0.74), hor: C(0.62, 0.73, 0.84), sun: C(1.0, 0.95, 0.86), hemiS: C(0.62, 0.72, 0.92), hemiG: C(0.42, 0.37, 0.30) };
const DUSK = { zen: C(0.16, 0.20, 0.42), hor: C(0.92, 0.52, 0.28), sun: C(1.0, 0.56, 0.26), hemiS: C(0.50, 0.44, 0.52), hemiG: C(0.30, 0.22, 0.18) };
const NIGHT = { zen: C(0.006, 0.010, 0.028), hor: C(0.020, 0.028, 0.052), sun: C(0.42, 0.52, 0.80), hemiS: C(0.10, 0.14, 0.26), hemiG: C(0.03, 0.03, 0.04) };

export class Sky {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    this.fog = scene.fog = new THREE.Fog(0x9fb4c8, 300, 1400);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sm = game.opts.shadowSize || 2048;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    this.shadowR = 95;
    sc.left = -this.shadowR; sc.right = this.shadowR; sc.top = this.shadowR; sc.bottom = -this.shadowR; sc.near = 120; sc.far = 480;
    this.sun.shadow.bias = -0.00022; this.sun.shadow.normalBias = 0.045;
    scene.add(this.sun); scene.add(this.sun.target);
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.weather = 'clear'; this.cloud = 0.25; this.rain = 0; this.fogAmt = 0;
    this.darkness = 0;
    this.uni = {
      uZenith: { value: C(0, 0, 0) }, uHorizon: { value: C(0, 0, 0) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: C(1, 1, 1) },
      uNight: { value: 0 }, uCloud: { value: 0.3 }, uTime: { value: 0 }, uCloudCol: { value: C(1, 1, 1) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        precision highp float;
        varying vec3 vDir;
        uniform vec3 uZenith, uHorizon, uSunDir, uSunCol, uCloudCol; uniform float uNight, uCloud, uTime;
        float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*n2(p); p=p*2.03+vec2(17.0,5.0); a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.42));
          float sd = max(dot(d, uSunDir), 0.0);
          float clear = 1.0 - smoothstep(0.55, 0.95, uCloud);
          col += uSunCol * (pow(sd, 900.0) * 14.0 + pow(sd, 40.0) * 0.35 + pow(sd, 6.0) * 0.10) * clear * (1.0 - uNight * 0.6);
          // moon + stars
          vec3 md = normalize(vec3(-uSunDir.x, abs(uSunDir.y) * 0.8 + 0.25, -uSunDir.z));
          float mo = max(dot(d, md), 0.0);
          col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9993, 0.9996, mo) * 1.6 + pow(mo, 60.0) * 0.12) * uNight * clear;
          vec3 sp = floor(d * 260.0);
          float st = step(0.9982, h3(sp)) * (0.5 + 0.5 * h3(sp + 3.0));
          col += vec3(st) * uNight * smoothstep(0.02, 0.3, d.y) * clear * 0.9;
          if (d.y > 0.0) {
            vec2 uv = d.xz / (d.y + 0.18) * 1.1 + vec2(uTime * 0.006, uTime * 0.002);
            float c = fbm(uv);
            float cov = smoothstep(1.0 - uCloud * 0.95 - 0.12, 1.0 - uCloud * 0.95 + 0.28, c + 0.25);
            vec3 cc = uCloudCol * (0.62 + 0.38 * fbm(uv * 2.3 + 9.0)) + uSunCol * pow(sd, 8.0) * 0.25 * (1.0 - uNight);
            col = mix(col, cc, cov * smoothstep(0.0, 0.16, d.y));
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), mat);
    this.dome.renderOrder = -100; this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.tmp = { zen: C(0, 0, 0), hor: C(0, 0, 0), sun: C(0, 0, 0), hemiS: C(0, 0, 0), hemiG: C(0, 0, 0) };
    // rain streaks
    const N = 1400, pos = new Float32Array(N * 6);
    this.rainSeed = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) this.rainSeed[i] = Math.random();
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rainMesh = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaebccc, transparent: true, opacity: 0.35, fog: false, depthWrite: false }));
    this.rainMesh.frustumCulled = false; this.rainMesh.visible = false;
    scene.add(this.rainMesh);
  }

  setWeather(w) { this.weather = w; }

  update(hour, dt, cam, indoors) {
    const t = this.tmp, u = this.uni;
    // sun path: rises 06:00 in the east (+x), culminates in the south (+z), sets 19:00
    const dayT = (hour - 6) / 13;
    const ang = Math.PI * dayT;
    const el = Math.sin(ang) * 0.96 - (dayT < 0 || dayT > 1 ? 0.25 : 0);
    const elev = dayT >= 0 && dayT <= 1 ? Math.sin(ang) * 0.96 : -0.3;
    const sdir = this.sunDir.set(Math.cos(ang) * Math.cos(Math.max(elev, 0)), Math.sin(Math.max(elev, -0.3)), Math.sin(ang) * Math.cos(Math.max(elev, 0)) * 0.9 + 0.12).normalize();
    void el;
    const e = sdir.y;                                  // -0.3 .. 0.8
    const dayK = smooth(clamp((e - 0.02) / 0.3, 0, 1));    // 0 at horizon -> 1 full day
    const nightK = smooth(clamp((0.1 - e) / 0.22, 0, 1));  // 1 at night
    const duskK = clamp(1 - dayK - nightK, 0, 1);
    for (const k of ['zen', 'hor', 'sun', 'hemiS', 'hemiG']) {
      t[k].setRGB(DAY[k].r * dayK + DUSK[k].r * duskK + NIGHT[k].r * nightK, DAY[k].g * dayK + DUSK[k].g * duskK + NIGHT[k].g * nightK, DAY[k].b * dayK + DUSK[k].b * duskK + NIGHT[k].b * nightK);
    }
    // weather targets
    const W = this.weather;
    const cloudT = W === 'clear' ? 0.22 : W === 'cloudy' ? 0.6 : 1.0;
    const rainT = W === 'rain' ? 1 : 0, fogT = W === 'fog' ? 1 : 0;
    const k = Math.min(1, dt * 0.25);
    this.cloud = lerp(this.cloud, cloudT, k); this.rain = lerp(this.rain, rainT, k); this.fogAmt = lerp(this.fogAmt, fogT, k);
    const oc = smooth(clamp((this.cloud - 0.45) / 0.5, 0, 1));    // overcast factor
    const grey = (t.zen.r + t.zen.g + t.zen.b) / 3 * 1.7 + 0.02 * dayK;
    t.zen.lerp(C(grey * 0.9, grey * 0.95, grey), oc * 0.85);
    t.hor.lerp(C(grey * 1.25, grey * 1.3, grey * 1.35), oc * 0.8);
    u.uZenith.value.copy(t.zen); u.uHorizon.value.copy(t.hor); u.uSunDir.value.copy(sdir); u.uSunCol.value.copy(t.sun);
    u.uNight.value = nightK; u.uCloud.value = this.cloud; u.uTime.value += dt;
    u.uCloudCol.value.setRGB(lerp(1.0, 0.42, oc) * (dayK + duskK * 0.6 + 0.03), lerp(1.0, 0.44, oc) * (dayK + duskK * 0.5 + 0.035), lerp(1.0, 0.48, oc) * (dayK + duskK * 0.5 + 0.05));
    // lights
    const sunI = (dayK * 3.2 + duskK * 1.6 + nightK * 0.22) * (1 - oc * 0.78);
    this.sun.color.copy(t.sun); this.sun.intensity = sunI;
    this.hemi.color.copy(t.hemiS); this.hemi.groundColor.copy(t.hemiG);
    this.hemi.intensity = (dayK * 1.25 + duskK * 0.8 + nightK * 0.55) * (1 + oc * 0.25);
    this.darkness = nightK;
    const ld = e > 0.02 ? sdir : this._moon || (this._moon = new THREE.Vector3());
    if (e <= 0.02) ld.set(-sdir.x, Math.abs(sdir.y) * 0.8 + 0.45, -sdir.z).normalize();
    // keep the shadow frustum centred on the player, snapped to texels to stop shimmer
    const texel = (this.shadowR * 2) / this.sun.shadow.mapSize.x;
    const cx = Math.round(cam.position.x / texel / 4) * texel * 4, cz = Math.round(cam.position.z / texel / 4) * texel * 4;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx + ld.x * 300, ld.y * 300, cz + ld.z * 300);
    this.sun.target.updateMatrixWorld();
    // fog
    const fc = this.fog.color.copy(t.hor);
    const view = this.game.world ? this.game.world.RB * 256 : 1280;
    this.fog.near = lerp(lerp(view * 0.22, 14, this.fogAmt), 60, this.rain * 0.6);
    this.fog.far = lerp(lerp(view * 1.06, 130, this.fogAmt), 480, this.rain * 0.5);
    void fc;
    this.dome.position.copy(cam.position);
    this.game.renderer.toneMappingExposure = lerp(0.95, 1.25, nightK);
    // rain
    this.rainMesh.visible = this.rain > 0.05 && !indoors;
    if (this.rainMesh.visible) {
      const p = this.rainMesh.geometry.attributes.position.array, s = this.rainSeed, n = s.length / 3, tm = u.uTime.value;
      const cnt = Math.floor(n * this.rain);
      for (let i = 0; i < cnt; i++) {
        const x = cam.position.x + (s[i * 3] - 0.5) * 34, z = cam.position.z + (s[i * 3 + 1] - 0.5) * 34;
        const y = cam.position.y + 9 - ((tm * 19 + s[i * 3 + 2] * 16) % 16);
        p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z; p[i * 6 + 3] = x + 0.06; p[i * 6 + 4] = y - 0.75; p[i * 6 + 5] = z;
      }
      this.rainMesh.geometry.setDrawRange(0, cnt * 2);
      this.rainMesh.geometry.attributes.position.needsUpdate = true;
    }
  }
}
