// Procedural sky dome: gradient with azimuth-dependent horizon, sun / moon discs, cirrus, stars. Also the source of the IBL.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 );
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */`
varying vec3 vDir;
uniform vec3 uSunDir, uMoonDir;
uniform vec3 uZenith, uHorizon, uHorizonSun, uGround, uSunColor, uGlowColor, uCloudColor, uCloudShade, uMoonColor;
uniform float uHorPow, uSunDisc, uGlow, uCloud, uCloudCover, uStars, uMoonDisc, uForEnv, uOvercast;
float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float hash3( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float fbm( vec2 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 6; i ++ ) { s += a * vn( p ); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize( vDir );
  float h = max( d.y, 0.0 );
  vec2 az = normalize( d.xz + 1e-5 ); vec2 saz = normalize( uSunDir.xz + 1e-5 );
  float toSun = dot( az, saz ) * 0.5 + 0.5;
  vec3 hor = mix( uHorizon, uHorizonSun, pow( toSun, 2.0 ) );
  vec3 col = mix( hor, uZenith, pow( h, uHorPow ) );
  // a second, tighter band right at the horizon: dust
  col = mix( col, hor * 1.04, exp( - h * 14.0 ) * 0.55 );
  float sd = max( dot( d, uSunDir ), 0.0 );
  col += uGlowColor * uGlow * ( pow( sd, 6.0 ) * 0.18 + pow( sd, 40.0 ) * 0.5 + pow( sd, 400.0 ) * 2.0 );
  // cirrus: stretched fbm on a plane
  if ( uCloud > 0.0 && d.y > 0.0 ) {
    vec2 cp = d.xz / ( d.y + 0.12 );
    float c1 = fbm( cp * vec2( 0.55, 1.7 ) + vec2( 3.1, 0.0 ) );
    float c2 = fbm( cp * 2.4 + c1 * 1.5 );
    float c = smoothstep( 1.0 - uCloudCover, 1.0 - uCloudCover + 0.42, c1 * 0.72 + c2 * 0.38 );
    c *= smoothstep( 0.0, 0.16, d.y );
    float lit = 0.55 + 0.45 * smoothstep( 0.3, 0.8, c2 );
    vec3 cc = mix( uCloudShade, uCloudColor, lit ) + uGlowColor * pow( sd, 5.0 ) * 0.35 * uGlow;
    col = mix( col, cc, c * uCloud );
  }
  if ( uOvercast > 0.0 ) {
    vec2 cp = d.xz / ( abs( d.y ) + 0.25 );
    float c1 = fbm( cp * 1.3 + 4.0 ), c2 = fbm( cp * 3.1 + c1 * 2.0 );
    vec3 oc = mix( uCloudShade, uCloudColor, smoothstep( 0.25, 0.8, c1 * 0.6 + c2 * 0.4 ) );
    oc = mix( oc, uHorizon, exp( - h * 5.0 ) );
    col = mix( col, oc, uOvercast );
  }
  if ( uStars > 0.0 && d.y > 0.0 ) {
    vec3 sp = d * 310.0; vec3 ip = floor( sp ); float r = hash3( ip );
    float star = step( 0.9965, r ) * smoothstep( 0.62, 0.05, length( fract( sp ) - 0.5 ) );
    float tw = 0.35 + 0.65 * hash3( ip + 7.0 ); tw = tw * tw * tw * 3.0;
    vec3 sc = mix( vec3( 1.0, 0.86, 0.72 ), vec3( 0.72, 0.84, 1.0 ), hash3( ip + 3.0 ) );
    float band = exp( - pow( dot( d, normalize( vec3( 0.62, 0.25, 0.74 ) ) ), 2.0 ) * 14.0 );
    col += sc * star * tw * uStars * smoothstep( 0.02, 0.3, d.y ) * ( 0.45 + band * 0.8 ) * ( 1.0 - uForEnv );
    col += vec3( 0.34, 0.4, 0.6 ) * band * 0.016 * uStars * ( 0.4 + fbm( d.xz * 9.0 + d.y * 5.0 ) );
  }
  if ( uMoonDisc > 0.0 ) {
    float md = dot( d, uMoonDir );
    float halo = pow( max( md, 0.0 ), 60.0 ) * 0.06 + pow( max( md, 0.0 ), 900.0 ) * 0.5;
    col += uMoonColor * halo * uMoonDisc;
    float disc = smoothstep( 0.99974, 0.99982, md );
    if ( disc > 0.0 && uForEnv < 0.5 ) {
      vec3 t1 = normalize( cross( uMoonDir, vec3( 0.0, 1.0, 0.0 ) ) ), t2 = cross( uMoonDir, t1 );
      vec2 mp = vec2( dot( d, t1 ), dot( d, t2 ) ) / 0.0215;
      float mare = fbm( mp * 2.2 + 5.0 );
      float limb = sqrt( max( 0.0, 1.0 - dot( mp, mp ) * 0.85 ) );
      float phase = smoothstep( -0.25, 0.2, mp.x * 0.9 + sqrt( max( 0.0, 1.0 - mp.y * mp.y ) ) * 0.55 );
      col = mix( col, uMoonColor * ( 0.5 + 0.5 * limb ) * mix( 0.5, 1.0, smoothstep( 0.35, 0.65, mare ) ) * uMoonDisc * 22.0 * phase + col * ( 1.0 - phase ), disc );
    }
  }
  float disc = smoothstep( uSunDisc, uSunDisc + 0.00004, dot( d, uSunDir ) );
  col += uSunColor * disc * ( 1.0 - uForEnv );
  // below the horizon: the ground as the sky sees it (drives bounce light in the IBL)
  col = mix( col, uGround, smoothstep( 0.0, -0.06, d.y ) );
  gl_FragColor = vec4( col, 1.0 );
}`;

export function createSky(renderer) {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uHorizonSun: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() }, uGlowColor: { value: new THREE.Color() },
    uCloudColor: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() }, uMoonColor: { value: new THREE.Color(0.8, 0.88, 1.0) },
    uHorPow: { value: 0.5 }, uSunDisc: { value: 0.99996 }, uGlow: { value: 1 }, uCloud: { value: 0 }, uCloudCover: { value: 0.4 },
    uStars: { value: 0 }, uMoonDisc: { value: 0 }, uForEnv: { value: 0 }, uOvercast: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -1000;
  const envScene = new THREE.Scene();
  const envMesh = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), mat);
  envScene.add(envMesh);
  let pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;
  function apply(s) {
    for (const k in s) { const u = uniforms[k]; if (!u) continue; if (u.value && u.value.isColor) u.value.setRGB(s[k][0], s[k][1], s[k][2]); else if (u.value && u.value.isVector3) u.value.copy(s[k]); else u.value = s[k]; }
  }
  // fresh = true after a WebGL context restore: render-target contents (and the generator's own targets) are gone
  function bakeEnv(fresh) {
    if (fresh) { pmrem = new THREE.PMREMGenerator(renderer); envRT = null; }
    uniforms.uForEnv.value = 1;
    const old = envRT; envRT = pmrem.fromScene(envScene, 0, 1, 200); if (old) old.dispose();
    uniforms.uForEnv.value = 0;
    return envRT.texture;
  }
  return { mesh, uniforms, apply, bakeEnv };
}
