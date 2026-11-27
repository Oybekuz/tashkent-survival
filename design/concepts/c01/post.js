// Post stack: MSAA HDR scene -> GTAO -> volumetric shadow march (half res, blurred) -> atmosphere composite + exposure
//             -> bloom -> filmic grade (tone map, split tone, vignette, grain) -> FXAA
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

const COMMON = /* glsl */`
uniform sampler2D tDepth; uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform vec3 uCamPos;
uniform float uFogD; uniform float uFogK; uniform float uFogY0; uniform float uSkyDist;
vec3 worldAt( vec2 uv, float d ) { vec4 c = uProjInv * vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 ); c /= c.w; return ( uCamWorld * c ).xyz; }
// optical depth of exponential height fog along a ray of length t
float opt( vec3 ro, vec3 rd, float t ) {
  float ky = uFogK * rd.y; float base = uFogD * exp( - uFogK * ( ro.y - uFogY0 ) );
  return base * ( abs( ky ) < 1e-4 ? t : ( 1.0 - exp( - ky * t ) ) / ky );
}`;

const SHAFT_FS = /* glsl */`
#include <packing>
varying vec2 vUv;
${COMMON}
uniform sampler2D tShadow; uniform mat4 uShadowMat; uniform float uMaxDist; uniform float uTime;
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
void main() {
  float d = texture2D( tDepth, vUv ).x;
  vec3 wp = worldAt( vUv, d ); vec3 rd = wp - uCamPos; float dist = length( rd ); rd /= dist;
  if ( d >= 1.0 ) dist = uSkyDist;
  float L = min( dist, uMaxDist );
  const int N = 20; float jit = ign( gl_FragCoord.xy );
  float acc = 0.0; float Tprev = 1.0;
  for ( int i = 0; i < N; i ++ ) {
    float t0 = L * pow( float( i ) / float( N ), 1.6 ), t1 = L * pow( float( i + 1 ) / float( N ), 1.6 );
    float t = mix( t0, t1, jit );
    vec3 p = uCamPos + rd * t;
    vec4 sc = uShadowMat * vec4( p, 1.0 ); sc.xyz /= sc.w;
    float lit = 1.0;
    if ( sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0 ) lit = step( sc.z - 0.0006, unpackRGBAToDepth( texture2D( tShadow, sc.xy ) ) );
    float T1 = exp( - opt( uCamPos, rd, t1 ) );
    acc += ( 1.0 - lit ) * ( Tprev - T1 ); Tprev = T1;
  }
  gl_FragColor = vec4( acc, 0.0, 0.0, 1.0 );
}`;

const BLUR_FS = /* glsl */`
varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uDir;
void main() {
  float s = 0.0; float w[5]; w[0] = 0.227; w[1] = 0.194; w[2] = 0.121; w[3] = 0.054; w[4] = 0.016;
  s += texture2D( tDiffuse, vUv ).r * w[0];
  for ( int i = 1; i < 5; i ++ ) { s += texture2D( tDiffuse, vUv + uDir * float( i ) * 1.5 ).r * w[i]; s += texture2D( tDiffuse, vUv - uDir * float( i ) * 1.5 ).r * w[i]; }
  gl_FragColor = vec4( s, 0.0, 0.0, 1.0 );
}`;

const ATMO_FS = /* glsl */`
varying vec2 vUv;
${COMMON}
uniform sampler2D tColor; uniform sampler2D tAO; uniform sampler2D tShaft;
uniform vec3 uFogAmb; uniform vec3 uFogSun; uniform vec3 uLightDir; uniform float uPhaseBase; uniform float uPhaseFwd; uniform float uPhasePow;
uniform float uAO; uniform float uExposure; uniform float uSkyFog; uniform float uShaft;
uniform vec3 uFlashPos; uniform vec3 uFlashDir; uniform vec3 uFlashCol; uniform vec2 uFlashCos;
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
void main() {
  vec3 col = texture2D( tColor, vUv ).rgb;
  if ( ! ( col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0 ) ) col = vec3( 0.0 );   // never let a bad texel reach the bloom chain
  col = min( col, vec3( 64.0 ) );
  float d = texture2D( tDepth, vUv ).x;
  vec3 wp = worldAt( vUv, d ); vec3 rd = wp - uCamPos; float dist = length( rd ); rd /= dist;
  bool sky = d >= 1.0;
  if ( sky ) dist = uSkyDist;
  float ao = texture2D( tAO, vUv ).r;
  if ( ! sky ) col *= mix( 1.0, ao, uAO * exp( - dist * 0.012 ) );
  float T = exp( - opt( uCamPos, rd, dist ) );
  if ( sky ) T = mix( 1.0, T, uSkyFog );
  float ph = uPhaseBase + uPhaseFwd * pow( max( dot( rd, uLightDir ), 0.0 ), uPhasePow );
  float shadowed = texture2D( tShaft, vUv ).r * uShaft;
  vec3 ins = uFogAmb * ( 1.0 - T ) + uFogSun * ph * max( ( 1.0 - T ) - shadowed, 0.0 );
  col = col * T + ins;
  // the flashlight beam itself: single scattering in the dusty air, marched along the view ray
  if ( uFlashCol.r > 0.0 ) {
    float L = min( dist, 26.0 ); float j = ign( gl_FragCoord.xy ); float acc = 0.0;
    for ( int i = 0; i < 12; i ++ ) {
      float t = L * ( float( i ) + j ) / 12.0; vec3 v = uCamPos + rd * t - uFlashPos; float dl = length( v );
      float ca = dot( v / max( dl, 1e-3 ), uFlashDir );
      float cone = smoothstep( uFlashCos.x, uFlashCos.y, ca ); cone *= cone;
      acc += cone / ( 0.6 + dl * dl * 0.22 );
    }
    col += uFlashCol * acc * ( L / 12.0 );
  }
  gl_FragColor = vec4( col * uExposure, 1.0 );
}`;

const GRADE_FS = /* glsl */`
varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uTime;
uniform vec3 uWB; uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform vec3 uLift;
uniform float uGamma; uniform float uContrast; uniform float uSat; uniform float uVignette; uniform float uGrain; uniform float uCA; uniform float uToe;
vec3 RRTAndODTFit( vec3 v ) { vec3 a = v * ( v + 0.0245786 ) - 0.000090537; vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081; return a / b; }
vec3 aces( vec3 color ) {
  const mat3 ACESInputMat = mat3( vec3( 0.59719, 0.07600, 0.02840 ), vec3( 0.35458, 0.90834, 0.13383 ), vec3( 0.04823, 0.01566, 0.83777 ) );
  const mat3 ACESOutputMat = mat3( vec3( 1.60475, -0.10208, -0.00327 ), vec3( -0.53108, 1.10813, -0.07276 ), vec3( -0.07367, -0.00605, 1.07602 ) );
  color = ACESInputMat * ( color / 0.6 ); color = RRTAndODTFit( color ); color = ACESOutputMat * color; return clamp( color, 0.0, 1.0 );
}
float hash( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
void main() {
  vec2 c = vUv - 0.5; float r2 = dot( c, c );
  vec3 col;
  col.r = texture2D( tDiffuse, vUv - c * uCA * r2 ).r; col.g = texture2D( tDiffuse, vUv ).g; col.b = texture2D( tDiffuse, vUv + c * uCA * r2 ).b;
  col *= uWB;
  float vig = 1.0 - uVignette * smoothstep( 0.18, 0.95, length( c * vec2( 1.0, 0.82 ) ) * 1.35 );
  col *= vig;
  // blend of ACES and a softer desaturating shoulder keeps white walls from clipping to paper
  col = pow( max( col, 0.0 ), vec3( uGamma ) );   // opens the shade before the filmic curve: the game is played in shadow
  vec3 tm = aces( col );
  float l = dot( tm, vec3( 0.2126, 0.7152, 0.0722 ) );
  tm = mix( vec3( l ), tm, uSat );
  tm *= mix( uShadowTint, uHighTint, smoothstep( 0.0, 0.55, l ) );
  tm = pow( max( tm, 0.0 ), vec3( 1.0 / 2.2 ) );
  vec3 sc = tm * tm * ( 3.0 - 2.0 * tm );
  tm = mix( tm, sc, uContrast );
  tm = tm * ( 1.0 - uLift ) + uLift;
  tm = max( tm - uToe, 0.0 ) / ( 1.0 - uToe );
  float g = hash( gl_FragCoord.xy + fract( uTime ) * 91.7 ) - 0.5;
  tm += g * uGrain * ( 1.0 - 0.6 * dot( tm, vec3( 0.333 ) ) );
  gl_FragColor = vec4( clamp( tm, 0.0, 1.0 ), 1.0 );
}`;

export function createPost(renderer, scene, camera, W, H) {
  const depthTex = new THREE.DepthTexture(W, H); depthTex.type = THREE.UnsignedIntType; depthTex.format = THREE.DepthFormat;
  const sceneRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, depthTexture: depthTex });
  const rtA = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
  const rtL = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }); rtL.texture.minFilter = rtL.texture.magFilter = THREE.LinearFilter;
  const hw = Math.floor(W / 2), hh = Math.floor(H / 2);
  const rtS = [0, 1].map(() => new THREE.WebGLRenderTarget(hw, hh, { type: THREE.HalfFloatType, depthBuffer: false }));

  const gtao = new GTAOPass(scene, camera, W, H);
  gtao.setGBuffer(depthTex, undefined);        // reuse the scene depth (alpha-tested foliage included); normals are rebuilt from depth
  gtao.setSize(W >> 1, H >> 1);                 // half-resolution occlusion, upsampled in the composite
  gtao.output = GTAOPass.OUTPUT.Off;
  gtao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.4, thickness: 1.4, scale: 1.2, samples: 8, distanceFallOff: 1.0, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2.5, normalPhi: 4, radius: 5, rings: 2, samples: 8 });

  const camU = { tDepth: { value: depthTex }, uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() }, uFogD: { value: 0.001 }, uFogK: { value: 0.05 }, uFogY0: { value: 0 }, uSkyDist: { value: 900 } };
  const shaftMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SHAFT_FS, depthTest: false, depthWrite: false, uniforms: { ...camU, tShadow: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uMaxDist: { value: 110 }, uTime: { value: 0 } } });
  const blurMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } } });
  const atmoMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: ATMO_FS, depthTest: false, depthWrite: false, uniforms: { ...camU, tColor: { value: sceneRT.texture }, tAO: { value: null }, tShaft: { value: rtS[0].texture },
    uFogAmb: { value: new THREE.Color() }, uFogSun: { value: new THREE.Color() }, uLightDir: { value: new THREE.Vector3() }, uPhaseBase: { value: 0.5 }, uPhaseFwd: { value: 1 }, uPhasePow: { value: 6 }, uAO: { value: 1 }, uExposure: { value: 1 }, uSkyFog: { value: 0.3 }, uShaft: { value: 1 },
    uFlashPos: { value: new THREE.Vector3() }, uFlashDir: { value: new THREE.Vector3(0, 0, -1) }, uFlashCol: { value: new THREE.Color(0, 0, 0) }, uFlashCos: { value: new THREE.Vector2(0.9, 0.99) } } });
  const gradeMat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: GRADE_FS, depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: rtA.texture }, uTime: { value: 0 }, uWB: { value: new THREE.Color(1, 1, 1) }, uShadowTint: { value: new THREE.Color(1, 1, 1) }, uHighTint: { value: new THREE.Color(1, 1, 1) }, uLift: { value: new THREE.Color(0, 0, 0) },
    uGamma: { value: 1 }, uContrast: { value: 0.2 }, uSat: { value: 1 }, uVignette: { value: 0.3 }, uGrain: { value: 0.02 }, uCA: { value: 0.004 }, uToe: { value: 0 } } });
  const fxaaMat = new THREE.ShaderMaterial({ vertexShader: FXAAShader.vertexShader, fragmentShader: FXAAShader.fragmentShader, depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: rtL.texture }, resolution: { value: new THREE.Vector2(1 / W, 1 / H) } } });
  const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.2, 0.6, 1.0);
  const quad = new FullScreenQuad(shaftMat);
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); quad.render(renderer); };
  const U = { atmo: atmoMat.uniforms, grade: gradeMat.uniforms, shaft: shaftMat.uniforms, cam: camU, bloom, gtao };

  function render(light, time) {
    renderer.setRenderTarget(sceneRT); renderer.clear(); renderer.render(scene, camera);
    camU.uProjInv.value.copy(camera.projectionMatrixInverse); camU.uCamWorld.value.copy(camera.matrixWorld); camU.uCamPos.value.copy(camera.position);
    if (U.atmo.uAO.value > 0) { gtao.render(renderer, null, sceneRT); atmoMat.uniforms.tAO.value = gtao.pdRenderTarget.texture; }
    if (light && light.shadow && light.shadow.map && U.atmo.uShaft.value > 0) {
      shaftMat.uniforms.tShadow.value = light.shadow.map.texture; shaftMat.uniforms.uShadowMat.value.copy(light.shadow.matrix);
      pass(shaftMat, rtS[0]);
      blurMat.uniforms.tDiffuse.value = rtS[0].texture; blurMat.uniforms.uDir.value.set(1 / hw, 0); pass(blurMat, rtS[1]);
      blurMat.uniforms.tDiffuse.value = rtS[1].texture; blurMat.uniforms.uDir.value.set(0, 1 / hh); pass(blurMat, rtS[0]);
    }
    pass(atmoMat, rtA);
    bloom.render(renderer, null, rtA, 0, false);
    gradeMat.uniforms.uTime.value = time;
    pass(gradeMat, rtL);
    pass(fxaaMat, null);
  }
  return { render, U };
}
