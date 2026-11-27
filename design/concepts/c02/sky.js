// Procedural sky: dusty gradient, sun/moon, cirrus, stars. HDR output, also used to light the scene through PMREM.
import * as THREE from 'three';
import { GLSL_NOISE } from './util.js';

export function makeSky() {
  const u = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 1 }, uDisc: { value: 1 },
    uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() }, uHazeExp: { value: 0.5 },
    uCloud: { value: 0.3 }, uCloudCol: { value: new THREE.Color(1, 1, 1) }, uCloudDark: { value: new THREE.Color(0.5, 0.5, 0.5) }, uOvercast: { value: 0 },
    uStars: { value: 0 }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonCol: { value: new THREE.Color(0, 0, 0) }, uMoonSize: { value: 0.022 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position, 0.0); gl_Position = projectionMatrix * vec4(p.xyz, 1.0); gl_Position.z = gl_Position.w * 0.999999; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSunDir, uSunCol, uZen, uHor, uGnd, uCloudCol, uCloudDark, uMoonDir, uMoonCol; uniform float uGlow, uDisc, uHazeExp, uCloud, uOvercast, uStars, uMoonSize;
      varying vec3 vDir;
      ${GLSL_NOISE}
      float hash13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      void main(){
        vec3 d = normalize(vDir); float h = max(d.y, 0.0);
        vec3 col = mix(uHor, uZen, pow(h, uHazeExp));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunCol * uGlow * (pow(sd, 6.0) * 0.012 + pow(sd, 48.0) * 0.05 + pow(sd, 700.0) * 0.5);
        col += uSunCol * uDisc * smoothstep(0.99988, 0.99996, sd) * 60.0;
        // stars
        if (uStars > 0.0) { vec3 g = d * 190.0; vec3 c = floor(g); float s = hash13(c); float tw = step(0.9965, s); float dd = length(fract(g) - 0.5); col += vec3(0.8, 0.9, 1.0) * tw * smoothstep(0.38, 0.0, dd) * uStars * (0.4 + 2.2 * hash13(c + 7.0)) * smoothstep(0.02, 0.25, d.y); }
        // moon
        float md = dot(d, uMoonDir); float mr = acos(clamp(md, -1.0, 1.0));
        if (uMoonCol.r + uMoonCol.g > 0.0) {
          float disc = smoothstep(uMoonSize, uMoonSize * 0.93, mr);
          vec3 up = normalize(cross(uMoonDir, vec3(1, 0, 0))), rt = cross(up, uMoonDir); vec2 mp = vec2(dot(d, rt), dot(d, up)) / uMoonSize;
          float maria = fbm(mp * 2.1 + 5.0); float limb = sqrt(max(0.0, 1.0 - dot(mp, mp)));
          col = mix(col, uMoonCol * (0.55 + 0.6 * smoothstep(0.35, 0.62, maria)) * (0.6 + 0.4 * limb), disc);
          col += uMoonCol * (exp(-mr * 30.0) * 0.03 + exp(-mr * 7.0) * 0.006) * (1.0 - disc);
        }
        // clouds
        if (uCloud > 0.0 && d.y > 0.0) {
          vec2 cuv = d.xz / (d.y + 0.16);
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
