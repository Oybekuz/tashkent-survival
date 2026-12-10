// Human bodies — the infected and other players. Each body is a chain of rigid, smoothly shaped segments (pelvis, torso with
// neck, head with face, upper arm, forearm, hand with fingers, thigh, shin, shoe) joined at the hips, waist, neck, shoulders,
// elbows, wrists, knees and ankles. Every segment type is one instanced mesh, so all bodies on screen cost one draw per
// segment type. Three levels of detail (geometry: public/src/bodyparts.js): the close-up model within `close` metres, a medium one
// within `near`, a light one for the crowd beyond.
// Colours come per body (skin, clothes, hair, hat, a second clothing colour); outfits are clothing layers switched per body
// in the vertex shader; seams, prints, wrinkles, blood, bruises and dirt are drawn in the shader from the segment-local
// position, so no textures are needed.
import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { ITEMS, variantRoll } from './items.js';
import { buildParts, LAY, BEND, HEAD_C, HS, EYE_POS } from './bodyparts.js';

// look flags (F_FEM is set by makeLook)
export const F_LONG = 1, F_DRESS = 2, F_PLAYER = 4, F_POLICE = 8, F_BALD = 16, F_FEM = 32, F_SCARF = 64, F_PACK = 128, F_SHORTS = 256;
// worn items (applyWorn): camouflage on the top / on the trousers, a skirt in the trousers' colour, gloves (2 bits: 1 work,
// 2 leather) and shoes (3 bits: 1 leather shoes, 2 trainers, 3 boots, 4 rubber galoshes; 0: picked from the seed)
export const F_CAMOT = 512, F_CAMOL = 1024, F_SKIRT = 2048, F_GLOVE1 = 4096, F_SHOE1 = 16384;
export const HATS = ['', 'doppi', 'scarf', 'cap', 'police', 'helmet', 'scrubcap'];
// outfits: which clothing layers they wear
export const OUTFITS = ['tee', 'shirt', 'jacket', 'track', 'work', 'dress', 'police', 'hoodie', 'blouse', 'smart', 'smartF', 'hazmat', 'doctor', 'military',
  'polo', 'sweater', 'cardigan', 'puffer', 'trench', 'leather', 'denim', 'football', 'longtee', 'flannel', 'overalls', 'builder', 'courier', 'guard', 'cook', 'apron', 'driver', 'tunic', 'wintercoat', 'fire'];
const O = Object.fromEntries(OUTFITS.map((k, i) => [k, i]));
const bit = (k) => 1 << (LAY[k] - 1);

// The reference body is 1.75 m tall, standing on y = 0, facing +z. Joints (metres):
//   pelvis origin y 0.95; waist (torso origin) +0.05 above it; neck top (head origin) 0.53 above the waist;
//   shoulders ±0.178, 0.405 above the waist; hips ±0.10, 0.07 below the pelvis origin;
//   upper arm 0.29, forearm 0.255, thigh 0.42, shin 0.38 (ankle 0.08 above the ground).
export const J = { pelvis: 0.95, waist: 0.05, neck: 0.53, shX: 0.178, shY: 0.405, hipX: 0.10, hipY: -0.07, upper: 0.29, fore: 0.255, thigh: 0.42, shin: 0.38 };
// segment kinds (told to the shader with each instance, with the body side)
const K_UPPER = 1, K_FORE = 2, K_THIGH = 3, K_SHIN = 4, K_HAND = 5, K_FOOT = 6, K_HEAD = 7, K_TORSO = 8, K_HAIR = 9;

// ---------------------------------------------------------------------------------------------------------- material
const glslDefs = () => `
#define BEND_Y ${BEND.y.toFixed(4)}
#define HEAD_C vec3(${HEAD_C.map((v) => v.toFixed(4)).join(', ')})
#define HEAD_S vec3(${HS.map((v) => v.toFixed(4)).join(', ')})
#define EYE_X ${EYE_POS[0].toFixed(4)}
#define EYE_Y ${EYE_POS[1].toFixed(4)}
#define EYE_Z ${(EYE_POS[2] + 0.004).toFixed(4)}
${OUTFITS.map((k, i) => `#define O_${k.toUpperCase()} ${i}`).join('\n')}
`;
const VERT_HEAD = /* glsl */`
attribute vec4 rb; attribute vec3 mF; attribute vec3 nF; attribute vec3 mZ; attribute vec3 nZ;
// per body: iA skin, shirt, trousers, hair colours (0xrrggbb sRGB); iB hat colour, second clothing colour, seed, gore;
// iC look flags, outfit mask (layers | outfit << 16), hunch (rad), segment kind + 3 × side
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;
vec3 bRGB(float f) { float r = floor(f / 65536.0), g = floor((f - r * 65536.0) / 256.0), b = f - r * 65536.0 - g * 256.0; vec3 c = vec3(r, g, b) / 255.0;
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
`;
const VARY = /* glsl */`
flat varying vec3 vCol; flat varying vec3 vAlt; flat varying vec3 vSkin; flat varying vec3 vHair; flat varying float vSeg; flat varying int vReg; flat varying int vOut;
flat varying vec3 vTx; flat varying vec3 vTy; flat varying vec3 vTz;   // the segment's axes in view space (for the wrinkle relief)
varying vec3 vLoc; varying vec4 vInfo;
`;
// female shape and the infected's face (morphs), the upper-back bend, clothing layers a body does not wear (collapsed)
const VERT_DEFORM = /* glsl */`
int bMask = int(iC.y + 0.5);
float bFem = mod(floor(iC.x / 32.0 + 0.001), 2.0), bZom = step(0.01, iB.w);
transformed += mF * bFem + mZ * bZom;
if (rb.w > 0.0) { float bA = iC.z * rb.w, bc = cos(bA), bs = sin(bA); vec3 bd = transformed - vec3(0.0, BEND_Y, 0.0); transformed = vec3(bd.x, bd.y * bc - bd.z * bs, bd.y * bs + bd.z * bc) + vec3(0.0, BEND_Y, 0.0); }
int bL = int(rb.z + 0.5);
if (bL > 0 && ((bMask >> (bL - 1)) & 1) == 0) transformed = vec3(0.0);
#ifdef BODY_MAIN
if (iC.w > 50.0) transformed = vec3(0.0);                          // a close-up body's shadow caster: shadow pass only
#endif
`;
const VERT_NORMAL = /* glsl */`
{ float bFem = mod(floor(iC.x / 32.0 + 0.001), 2.0), bZom = step(0.01, iB.w);
  objectNormal = normalize(objectNormal + nF * bFem + nZ * bZom);
  if (rb.w > 0.0) { float bA = iC.z * rb.w, bc = cos(bA), bs = sin(bA); objectNormal = vec3(objectNormal.x, objectNormal.y * bc - objectNormal.z * bs, objectNormal.y * bs + objectNormal.z * bc); } }
`;
const VERT_COLOUR = /* glsl */`
vec3 iSkin = bRGB(iA.x), iShirt = bRGB(iA.y), iPants = bRGB(iA.z), iHair = bRGB(iA.w), iHat = bRGB(iB.x), iAlt = bRGB(iB.y);
{ mat3 bM = mat3(modelViewMatrix) * mat3(instanceMatrix); vTx = bM[0]; vTy = bM[1]; vTz = bM[2]; }
vLoc = position; vReg = int(rb.x + 0.5); vOut = bMask; vInfo = vec4(iB.z, iB.w, iC.x, rb.y); vAlt = iAlt; vSkin = iSkin; vHair = iHair; vSeg = iC.w;
bool bJk = ((bMask >> 1) & 1) == 1, bVest = ((bMask >> 5) & 1) == 1, bBelt = ((bMask >> 7) & 1) == 1;
int bOutf = bMask >> 16;
float bShK = mod(floor(iC.x / 16384.0 + 0.001), 8.0), bShR = fract(iB.z * 13.7);   // the shoes worn (F_SHOE1), else from the seed
float bSh = bShK > 3.5 ? 0.05 : bShK > 2.5 ? 0.12 + 0.3 * step(0.6, bShR) : bShK > 1.5 ? (bShR < 0.45 ? 0.55 : bShR < 0.75 ? 0.75 : 0.9) : bShK > 0.5 ? (bShR < 0.6 ? 0.1 : 0.35)
  : bOutf == O_SMART || bOutf == O_SMARTF ? 0.1 : bOutf == O_MILITARY ? 0.32 + 0.1 * step(0.5, fract(iB.z * 7.0)) : bShR;                                  // shoe kind: leather black / brown, sneakers white / dark / grey
vec3 c = iSkin;
if (vReg == 1 || vReg == 12 || vReg == 30) c = bJk ? iAlt : iShirt;      // shirt (under a jacket: the second colour)
else if (vReg == 14) c = bOutf == O_SMARTF || mod(floor(iC.x / 2048.0 + 0.001), 2.0) > 0.5 ? iPants : bOutf == O_DOCTOR ? iAlt : iShirt;   // (a tunic's hem: the top's colour)          // dress, or a knee-length skirt
else if (vReg == 21 || vReg == 26) c = iShirt;    // jacket, dress, painted sleeves
else if (vReg == 22) c = iAlt;                                  // hi-vis vest
else if (vReg == 27) c = bVest ? iAlt : iShirt;             // the outermost layer (painted levels)
else if (vReg == 2) c = iPants;
else if (vReg == 11) c = bBelt ? vec3(0.03, 0.018, 0.012) : iPants;
else if (vReg == 3) c = iHair;
else if (vReg == 20) c = mix(iHair, iSkin * 0.45, 0.3);
else if (vReg == 4) c = bSh < 0.3 ? vec3(0.02, 0.018, 0.016) : bSh < 0.45 ? vec3(0.09, 0.05, 0.028) : bSh < 0.65 ? vec3(0.55, 0.55, 0.53) : bSh < 0.85 ? vec3(0.035, 0.035, 0.04) : vec3(0.2, 0.21, 0.22);
else if (vReg == 5) c = bSh < 0.45 ? vec3(0.025) : vec3(0.62, 0.6, 0.56);
else if (vReg == 24) c = bSh < 0.45 ? vec3(0.02) : bSh < 0.65 ? vec3(0.6) : vec3(0.5, 0.5, 0.48);   // laces
else if (vReg == 28) c = vec3(0.05, 0.05, 0.055);
else if (vReg == 6 || vReg == 15 || vReg == 16) c = iHat;
else if (vReg == 17) c = iHat * 0.45;
else if (vReg == 19) c = vec3(0.22, 0.2, 0.17);
else if (vReg == 31) c = vec3(0.03, 0.03, 0.032);                   // respirator rubber
else if (vReg == 32) c = vec3(0.09, 0.095, 0.075);                  // filter canister
if (bOutf == O_HAZMAT && (vReg == 4 || vReg == 5 || vReg == 24)) c = iAlt * (vReg == 5 ? 0.7 : 1.0);   // boots
else if (vReg == 18) c = vec3(0.6, 0.45, 0.1);
vCol = c;
`;
const FRAG = /* glsl */`
float bHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float bNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bHash(i), bHash(i + vec3(1, 0, 0)), f.x), mix(bHash(i + vec3(0, 1, 0)), bHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bHash(i + vec3(0, 0, 1)), bHash(i + vec3(1, 0, 1)), f.x), mix(bHash(i + vec3(0, 1, 1)), bHash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float bFbm(vec3 p) { return bNoise(p) * 0.55 + bNoise(p * 2.07) * 0.3 + bNoise(p * 4.3) * 0.15; }
int bSegK() { return int(floor((vSeg + 1.5) / 3.0)); }
float bSide() { return vSeg - float(bSegK()) * 3.0; }
bool bWorn(int k) { return ((vOut >> (k - 1)) & 1) == 1; }
bool bCloth(int r) { return r == 1 || r == 2 || r == 12 || r == 14 || r == 21 || r == 22 || r == 26 || r == 27 || r == 30; }
// wound on the infected: which segment, where (segment frame), how big
vec4 bWound(float seed, out int seg, out float side) {
  float h = fract(seed * 5.71 + 0.13), s = fract(seed * 9.13) < 0.5 ? -1.0 : 1.0; side = s;
  if (h < 0.3) { seg = 8; return vec4(s * 0.052, 0.515, 0.02, 0.024); }        // neck
  if (h < 0.55) { seg = 2; return vec4(0.0, -0.12, 0.035, 0.026); }             // forearm (a bite while fending off)
  if (h < 0.75) { seg = 8; return vec4(s * 0.13, 0.42, 0.03, 0.03); }          // shoulder
  if (h < 0.88) { seg = 7; return vec4(s * 0.058, 0.055, 0.075, 0.018); }       // cheek
  seg = 3; return vec4(0.0, -0.2, 0.08, 0.03);                                  // thigh
}
// a plain seven-segment digit in the unit square
float bDigit(vec2 p, int d) {
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 0.0;
  int m = d == 0 ? 63 : d == 1 ? 6 : d == 2 ? 91 : d == 3 ? 79 : d == 4 ? 102 : d == 5 ? 109 : d == 6 ? 125 : d == 7 ? 7 : d == 8 ? 127 : 111;
  float w = 0.2, on = 0.0;
  if ((m & 1) != 0 && p.y > 1.0 - w) on = 1.0;
  if ((m & 2) != 0 && p.x > 1.0 - w && p.y > 0.5) on = 1.0;
  if ((m & 4) != 0 && p.x > 1.0 - w && p.y < 0.5) on = 1.0;
  if ((m & 8) != 0 && p.y < w) on = 1.0;
  if ((m & 16) != 0 && p.x < w && p.y < 0.5) on = 1.0;
  if ((m & 32) != 0 && p.x < w && p.y > 0.5) on = 1.0;
  if ((m & 64) != 0 && abs(p.y - 0.5) < w * 0.5) on = 1.0;
  return on;
}
// cloth folds (metres of relief): soft ridges with sharper valleys where cloth gathers — under the arms, inside the elbows,
// behind the knees, across the waist and the crotch, bunched above the shoes — bent by noise and different on every body
float bRidge(float x) { float s = sin(x); return s - 0.35 * s * s * s - 0.2; }   // flatter tops, narrower valleys
// (w, w2: the slow noise that bends the folds, worked out once per pixel by the caller)
float bodyFolds(vec3 L, int seg, float ang, float w, float w2) {
  float sd = bSide(), inn = -L.x * sd, h = 0.0;
  if (seg == 1) {                                                       // upper arm: drape from the armpit, gathered above the elbow
    h += 0.003 * bRidge(L.y * 55.0 - L.z * 30.0 + w * 5.0) * smoothstep(-0.13, -0.01, L.y) * smoothstep(-0.015, 0.03, inn);
    h += 0.0028 * bRidge(L.y * 80.0 + ang + w * 6.0) * smoothstep(-0.17, -0.27, L.y) * (0.35 + 0.65 * smoothstep(-0.02, 0.03, L.z));
  } else if (seg == 2) {                                                 // forearm: the elbow's inside, the cuff bunched at the wrist
    h += 0.0032 * bRidge(L.y * 85.0 + L.x * sd * 25.0 + w * 6.0) * smoothstep(-0.09, 0.0, L.y) * (0.3 + 0.7 * smoothstep(-0.02, 0.03, L.z));
    h += 0.002 * bRidge(L.y * 110.0 + ang + w2 * 6.0) * smoothstep(-0.17, -0.23, L.y);
  } else if (seg == 3) {                                                 // thigh: folds from the crotch, behind the knee
    h += 0.003 * bRidge(L.y * 45.0 + inn * 60.0 + w * 5.0) * smoothstep(-0.14, -0.01, L.y) * smoothstep(-0.01, 0.04, inn) * smoothstep(-0.03, 0.03, L.z);
    h += 0.003 * bRidge(L.y * 75.0 + ang + w * 5.0) * smoothstep(-0.3, -0.4, L.y) * (0.3 + 0.7 * smoothstep(0.02, -0.03, L.z));
    h += 0.0015 * bRidge(L.y * 28.0 + L.x * 20.0 + w2 * 7.0) * smoothstep(-0.05, -0.15, L.y) * smoothstep(-0.38, -0.28, L.y);   // long, loose
  } else if (seg == 4) {                                                 // shin: the knee, the trouser leg bunched above the shoe
    h += 0.0025 * bRidge(L.y * 70.0 + ang + w * 5.0) * smoothstep(-0.08, 0.0, L.y);
    h += 0.004 * bRidge(L.y * 70.0 + ang * 2.0 + w * 7.0 + w2 * 3.0) * smoothstep(-0.24, -0.34, L.y);
    h += 0.0015 * bRidge(L.y * 25.0 + L.x * 25.0 + w2 * 6.0) * smoothstep(-0.03, -0.12, L.y) * smoothstep(-0.3, -0.22, L.y);
  } else if (seg == 8) {                                                 // torso: across the waist, diagonals from the armpits, the back
    float ax = abs(L.x);
    h += 0.003 * bRidge(L.y * 60.0 + ax * 18.0 + w * 5.0) * smoothstep(0.17, 0.03, L.y) * smoothstep(0.0, 0.07, ax + 0.03);
    h += 0.0028 * bRidge((L.y - ax * 1.3) * 70.0 + w * 6.0) * smoothstep(0.24, 0.31, L.y) * smoothstep(0.4, 0.33, L.y) * smoothstep(0.08, 0.15, ax);
    h += 0.0018 * bRidge(L.x * 45.0 + L.y * 12.0 + w2 * 6.0) * smoothstep(0.02, -0.04, L.z) * smoothstep(0.1, 0.2, L.y) * smoothstep(0.42, 0.3, L.y);
  } else if (seg == 0) {                                                 // pelvis: the crotch, the seat
    h += 0.0025 * bRidge((abs(L.x) * 70.0 - L.y * 60.0) + w * 5.0) * smoothstep(-0.02, -0.09, L.y);
  }
  return h;
}
// the wobble of the folds: crossed sine waves (value noise has square cells, which showed as blocks on light cloth)
vec2 bFoldW(vec3 L) { vec3 p = L + vInfo.x * 3.7;
  float a = sin(dot(p, vec3(11.0, 7.3, 13.1)) + 1.6 * sin(dot(p, vec3(-6.1, 15.2, 4.7)))), b = sin(dot(p, vec3(23.0, -17.5, 29.1)) + 1.6 * sin(dot(p, vec3(19.7, 31.3, -13.9))));
  return 0.5 + 0.22 * vec2(a, b); }                                  // (a gentle wobble: more bends the folds into marble swirls)
// hair combed back: strands run along great circles through the front and the back of the head; x = across, y = along
vec2 bHairUV(vec3 L) { vec3 d = normalize((L - HEAD_C) / HEAD_S); return vec2(atan(d.x, d.y + 0.3), d.z); }
float bHairStrands(vec3 L) { vec2 u = bHairUV(L); float n = bNoise(vec3(u.x * 7.0, u.y * 2.5, 3.1)); float m = bNoise(vec3(u.x * 40.0, u.y * 6.0, 0.0)); return (0.5 + 0.5 * sin(u.x * 260.0 + n * 9.0 + m * 3.0)) * (0.35 + 0.65 * bNoise(vec3(u.x * 120.0, u.y * 9.0, 2.0))) * 0.6 + 0.4 * bNoise(vec3(u.x * 420.0, u.y * 14.0, 5.0)); }
float bodyHeight(vec3 L, vec2 fw) {                                             // (continuous everywhere: any jump would draw a line)
  int r = vReg, seg = bSegK(); float h = 0.0;
  if (bCloth(r)) {
    float a = atan(L.z, L.x) * 2.0;                                     // whole turns only: no seam at the branch cut
    if (seg == 1) h += 0.0009 * sin(L.y * 190.0 + a + bNoise(L * 45.0) * 3.0) * smoothstep(-0.18, -0.29, L.y);
    if (seg == 2) h += 0.0008 * sin(L.y * 170.0 + a + bNoise(L * 45.0) * 3.0) * (smoothstep(-0.03, 0.02, L.y) + 0.7 * smoothstep(-0.17, -0.22, L.y));
    if (seg == 3) h += 0.0009 * sin(L.y * 160.0 + a + bNoise(L * 40.0) * 3.0) * smoothstep(-0.34, -0.44, L.y) * (0.4 + 0.6 * smoothstep(0.02, -0.02, L.z));
    if (seg == 4) h += 0.0012 * sin(L.y * 200.0 + a + bNoise(L * 40.0) * 3.0) * smoothstep(-0.27, -0.38, L.y);
    if (seg == 8) h += 0.0006 * sin(L.y * 150.0 + a + bNoise(L * 35.0) * 2.5) * smoothstep(0.14, 0.0, L.y) - 0.0004 * smoothstep(0.005, 0.0, abs(L.z)) * smoothstep(0.1, 0.13, abs(L.x));
    if (seg == 0) h += 0.0006 * sin((L.y + abs(L.x) * 0.8) * 160.0) * smoothstep(-0.04, -0.08, L.y) * smoothstep(-0.01, 0.02, L.z);
    if (seg == 3 || seg == 4) { float s = abs(atan(L.z, L.x * bSide())); h -= 0.0005 * (smoothstep(0.035, 0.0, s) + smoothstep(0.035, 0.0, abs(s - 3.14159))); }
    h += 2.2 * bodyFolds(L, seg, a * 0.5, fw.x, fw.y);
  }
  if (r == 3) { vec2 u = bHairUV(L); h += (0.00028 * bHairStrands(L) + 0.0007 * bNoise(vec3(u.x * 22.0, u.y * 5.0, 7.0))) * smoothstep(9.0, 3.0, length(vViewPosition)); }   // strands and clumps
  if (r == 21 && (vOut >> 16) == O_PUFFER) h += 0.003 * abs(sin(L.y * (bSegK() == 8 ? 42.0 : 55.0)));   // quilting
  return h;
}
// relief from the height field's gradient in the segment's own frame (no screen derivatives: no seams at triangle edges)
vec3 bodyBump(vec3 n, float faceDir) {
  float fade = 1.0 - smoothstep(7.0, 16.0, length(vViewPosition));
  if (fade <= 0.0) return n;
  const float e = 0.0006;
  vec2 fw = bFoldW(vLoc);
  float h = bodyHeight(vLoc, fw);
  vec3 g = vec3(bodyHeight(vLoc + vec3(e, 0.0, 0.0), fw) - h, bodyHeight(vLoc + vec3(0.0, e, 0.0), fw) - h, bodyHeight(vLoc + vec3(0.0, 0.0, e), fw) - h) / e;
  vec3 G = (normalize(vTx) * g.x + normalize(vTy) * g.y + normalize(vTz) * g.z) * fade;
  return normalize(n - (G - n * dot(n, G)));
}
// pixel-aware lines: how much of this pixel a band |d| < w covers (a line thinner than a pixel fades to its share
// instead of breaking into dots), and a fade for fine repeating patterns once a pixel spans a good part of one period
float bPx;
float bBand(float d, float w) { float p = max(bPx, 1e-5); return clamp((w - abs(d)) / p + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / p); }
float bFine(float period) { return smoothstep(period * 0.5, period * 0.2, bPx); }
vec3 bodyColour() {
  bPx = length(fwidth(vLoc)) * 0.7;
  vec3 c = vCol, sk = vSkin; int r = vReg, seg = bSegK(); float side = bSide(), seed = vInfo.x, gore = vInfo.y, fl = floor(vInfo.z + 0.5);   // (flags: whole numbers, interpolation can leave them a hair below)
  int outfit = vOut >> 16; bool zom = gore > 0.01, fem = mod(floor(fl / 32.0), 2.0) > 0.5, player = mod(floor(fl / 4.0), 2.0) > 0.5;
  bool longS = bWorn(3), jk = bWorn(2), vest = bWorn(6);
  vec3 L = vLoc;
  float h1 = fract(seed * 7.31), h2 = fract(seed * 3.17 + 0.3), h3 = fract(seed * 11.9 + 0.7);
  bool skin = r == 0;
  bool packed = mod(floor(fl / 128.0), 2.0) > 0.5, skirtP = mod(floor(fl / 2048.0), 2.0) > 0.5;   // skirtP: a skirt of its own (not the dress)
  int glove = int(mod(floor(fl / 4096.0), 4.0) + 0.5);
  if (seg == 5 && glove > 0) { c = glove == 1 ? vec3(0.4, 0.34, 0.22) : vec3(0.06, 0.045, 0.035); skin = false; }   // work gloves (suede), leather gloves
  else if (outfit == O_HAZMAT && seg == 5) { c = vAlt * 1.2; skin = false; }   // the suit's rubber gloves
  // painted sleeves (lighter levels): bare below the hem
  if (r == 26) { bool sl = seg == 1 ? (longS || L.y > -0.13) : (longS && L.y > -0.228); if (!sl) { c = sk; skin = true; } else if (seg == 2 && L.y < -0.205) c *= 0.88; }
  // necklines
  if ((r == 1 || r == 27) && seg == 8) {
    float front = smoothstep(-0.01, 0.05, L.z), ax = abs(L.x), y0 = 0.47 + 0.014 * (1.0 - front);
    bool tie = outfit == O_SMART && h2 < 0.55;
    if (tie) y0 += 0.03;
    else if (outfit == O_SHIRT || outfit == O_POLICE || outfit == O_SMART || outfit == O_SMARTF || (outfit == O_JACKET && bWorn(1))) y0 -= (fem ? 0.045 : 0.062) * front * max(0.0, 1.0 - ax / 0.045);
    else if (outfit == O_DRESS || outfit == O_BLOUSE || outfit == O_DOCTOR || outfit == O_TUNIC || outfit == O_POLO) y0 -= 0.045 * front * max(0.0, 1.0 - ax / 0.085);
    else if (outfit == O_TRACK || outfit == O_WORK || outfit == O_HAZMAT || outfit == O_COOK || outfit == O_COURIER) y0 += 0.04;
    else y0 -= 0.022 * front * max(0.0, 1.0 - pow(ax / 0.08, 2.0)) - 0.006 * (1.0 - front);   // a round crew neck
    if (L.y > y0) { c = sk; skin = true; }
    else if (L.y > y0 - 0.007 && outfit != O_SHIRT && outfit != O_POLICE && outfit != O_SMART && outfit != O_SMARTF) c *= 0.82;
  }
  bool top = !skin && (r == 1 || r == 12 || r == 14 || r == 21 || r == 22 || r == 26 || r == 27 || r == 30);
  if (top) {
    if (r == 27 && jk && seg == 8 && L.z > 0.0) {                      // an open jacket, painted: the shirt shows down the front
      float w = 0.018 + 0.06 * smoothstep(0.16, 0.43, L.y);
      if (abs(L.x) < w && L.y > -0.04) c = vAlt; else if (abs(L.x) < w + 0.014 && L.y > 0.22) c *= 0.82;
    }
    bool front = seg == 8 && L.z > 0.0, shirtLike = r == 1 || r == 27;
    if (front && shirtLike && (outfit == O_SHIRT || outfit == O_POLICE || outfit == O_SMART || outfit == O_SMARTF || (outfit == O_JACKET && bWorn(1) && r == 1))) {   // placket and buttons
      c *= 1.0 - 0.06 * bBand(L.x, 0.012) - 0.22 * bBand(L.x, 0.0015);
      c = mix(c, vec3(0.75, 0.73, 0.68), 0.6 * bBand(L.x, 0.004) * bBand((fract(L.y / 0.072 + 0.45) - 0.5) * 0.072, 0.0036));   // buttons
      if (outfit == O_POLICE && L.y > 0.29 && L.y < 0.335 && abs(L.x - 0.085) < 0.022) c = vec3(0.55, 0.42, 0.12);
      if (abs(abs(L.x) - 0.075) < 0.03 && L.y > 0.27 && L.y < 0.33) c *= 1.0 - 0.25 * bBand(L.y - 0.325, 0.003);   // chest pocket
    }
    if (front && outfit == O_SMART && shirtLike) {
      if (h2 < 0.55 && L.y > 0.17 && L.y < 0.485) {                   // a tie: knot at the collar, widening down
        float w = L.y > 0.455 ? 0.011 : 0.007 + 0.016 * smoothstep(0.44, 0.2, L.y);
        if (abs(L.x) < w && L.y > 0.17 + abs(L.x) * 0.9) c = vAlt * (1.0 - 0.2 * bBand(L.x, 0.0012));
      }
      if (h3 > 0.5) {                                                   // a lanyard and its card
        float lx = mix(0.045, 0.012, smoothstep(0.45, 0.3, L.y));
        if (L.y > 0.29 && L.y < 0.47) c = mix(c, vec3(0.12, 0.2, 0.42), bBand(abs(L.x) - lx, 0.003));
        if (abs(L.x) < 0.024 && L.y > 0.235 && L.y < 0.295) c = abs(L.y - 0.27) < 0.012 && abs(L.x) < 0.015 ? vec3(0.4, 0.42, 0.45) : vec3(0.8, 0.8, 0.78);
      }
    }
    if (front && (outfit == O_TRACK || outfit == O_WORK || outfit == O_HAZMAT || outfit == O_PUFFER || outfit == O_LEATHER || outfit == O_COURIER || outfit == O_FIRE) ) c = mix(c, vec3(0.6, 0.6, 0.58), 0.7 * bBand(L.x, 0.0025));   // zip
    if (front && outfit == O_HOODIE && shirtLike) {
      float pw = 0.1 - (L.y - 0.0) * 0.25;
      if (L.y > -0.0 && L.y < 0.155 && abs(L.x) < pw + 0.004) c *= 1.0 - 0.25 * max(bBand(abs(L.x) - pw, 0.004), bBand(L.y - 0.15, 0.004) * step(abs(L.x), pw));   // pocket
      if (L.y > 0.34 && L.y < 0.47) c = mix(c, vec3(0.78, 0.77, 0.74), bBand(abs(L.x) - 0.032, 0.0022));   // drawstrings
    }
    if (outfit == O_TEE && h1 < 0.3 && (shirtLike || r == 12 || r == 26)) c = mix(c, vAlt, bBand((fract(L.y / 0.05 + 0.61) - 0.5) * 0.05, 0.0095));   // stripes
    if (outfit == O_TEE && h1 > 0.72 && front && shirtLike && abs(L.x) < 0.065 && L.y > 0.22 && L.y < 0.34) c = mix(c, vAlt, 0.85);   // a print
    if (((outfit == O_SHIRT && h1 < 0.45) || (outfit == O_BLOUSE && h1 < 0.3)) && !(r == 14 && skirtP)) {   // checks (not on a separate skirt)
      vec2 q = seg == 8 ? L.xy : vec2(atan(L.z, L.x) * 0.045, L.y);
      float gx = step(0.62, fract(q.x / 0.028)), gy = step(0.62, fract(q.y / 0.028));
      c = mix(c, vAlt, mix(0.3, 0.45 * max(gx, gy) + 0.2 * gx * gy, bFine(0.028)));
    }
    if (outfit == O_TRACK && (seg == 1 || seg == 2)) { float a = abs(atan(L.z, L.x * side)); if ((a > 0.05 && a < 0.11) || (a > 0.16 && a < 0.22)) c = vAlt; }
    if (outfit == O_DRESS) {
      if (h1 < 0.3) {                                                   // patterned silk: feathered zig-zag bands
        float a = atan(L.z, L.x), u = a * 4.5 + sin(L.y * 30.0 + a * 3.0) * 0.35 + (bNoise(vec3(L.y * 95.0, a * 6.0, seed * 50.0)) - 0.5) * 0.18;
        float k = mod(floor(u), 3.0), f = fract(u);
        vec3 base = k < 0.5 ? c : k < 1.5 ? mix(c, vAlt, 0.7) : c * 0.55;
        c = mix(mix(c, vec3(0.7, 0.66, 0.58), 0.6), base, smoothstep(0.0, 0.1, f) * smoothstep(1.0, 0.9, f));
      } else if (h1 < 0.6) { vec3 q = L * 38.0 + seed * 7.0; float d = length(fract(q.xy + floor(q.z) * 0.37) - 0.5); c = mix(c, vAlt, smoothstep(0.24, 0.18, d)); }   // a small print
    }
    if (packed && seg == 8 && abs(abs(L.x) - 0.088) < 0.016 && L.y > 0.12 && L.y < 0.47 && (r == 1 || r == 21 || r == 27 || r == 22)) c = vec3(0.07, 0.065, 0.06);   // backpack straps
  }
  if (outfit == O_FIRE && !skin && r != 5) {                         // turnout gear: reflective bands round the coat, sleeves and legs
    float bd = 0.0;
    if (r == 30) bd = bBand(L.y + 0.4, 0.016);
    else if (seg == 8) bd = max(bBand(L.y - 0.3, 0.016), bBand(L.y - 0.05, 0.016));
    else if (seg == 2) bd = bBand(L.y + 0.17, 0.014);
    else if (seg == 4) bd = bBand(L.y + 0.3, 0.016);
    c = mix(c, vAlt * 1.15, bd);
  }
  if ((r == 22 || (r == 27 && vest && seg == 8)) && outfit != O_MILITARY) { if (abs(L.y - 0.14) < 0.014 || abs(L.y - 0.25) < 0.014) c = vec3(0.66, 0.68, 0.64); }   // reflective bands
  if (r == 2) {
    float a = abs(atan(L.z, L.x * side));
    if (outfit == O_TRACK && (seg == 3 || seg == 4)) { if (a > 0.04 && a < 0.1) c = vAlt; }
    else if (seg == 3 || seg == 4) { float rr = length(L.xz); c *= 1.0 - 0.18 * bBand(a * rr, 0.02 * rr); if (h2 < 0.5) c = mix(c, vec3(0.5, 0.36, 0.16), 0.5 * bBand((a - 0.0325) * rr, 0.0075 * rr)); }   // outer seam (jeans: stitching)
    if (outfit == O_WORK && seg == 3 && L.y < -0.12 && L.y > -0.27 && a < 0.5) c *= (a > 0.47 || L.y > -0.135 || L.y < -0.265) ? 0.7 : 0.95;   // cargo pocket
    if (seg == 0) {
      if (L.y < 0.0 && L.z > 0.0 && L.y > -0.1) c *= 1.0 - 0.3 * bBand(L.x, 0.004);                   // fly
      if (L.z < 0.0 && abs(abs(L.x) - 0.075) < 0.045 && L.y < -0.005 && L.y > -0.085 && (abs(abs(L.x) - 0.075) > 0.04 || L.y > -0.01 || L.y < -0.08)) c *= 0.72;   // back pockets
    }
  }
  // uniforms and work clothes
  bool cl = !skin && (bCloth(r) || r == 6);
  bool camo = r == 11 ? false : r == 2 ? mod(floor(fl / 1024.0), 2.0) > 0.5 : mod(floor(fl / 512.0), 2.0) > 0.5;   // army jacket / army trousers worn
  if (!player && outfit == O_MILITARY && gore > 0.01 && fl < 512.0) camo = true;                              // (an old-style soldier look)
  if (camo && cl && !(r == 22 || (r == 27 && vest && L.y > 0.06 && L.y < 0.44))) {   // digital camouflage
    vec3 q = floor(L * 95.0 + seed * 31.0) / 95.0;
    float n = bNoise(q * 14.0 + seed * 3.0) * 0.7 + bNoise(q * 40.0) * 0.3;
    c = n < 0.4 ? vec3(0.1, 0.105, 0.065) : n < 0.53 ? vec3(0.17, 0.15, 0.1) : n < 0.64 ? vec3(0.055, 0.058, 0.042) : vec3(0.13, 0.11, 0.075);
  }
  if (outfit == O_MILITARY && (r == 22 || (r == 27 && vest)) && seg == 8 && L.z > 0.0 && L.y > 0.08 && L.y < 0.2) {   // pouches on the plate carrier
    float px = fract(L.x / 0.055 + 0.5); if (px < 0.08 || abs(L.y - 0.195) < 0.006) c *= 0.6;
  }
  if (outfit == O_HAZMAT && cl) {                                       // taped cuffs and ankles
    if (seg == 2 && L.y < -0.18 && L.y > -0.232) c = vec3(0.3, 0.3, 0.28);
    if (seg == 4 && L.y < -0.3 && L.y > -0.37) c = vec3(0.3, 0.3, 0.28);
  }
  if (outfit == O_DOCTOR && seg == 8 && h3 < 0.6) {                    // a stethoscope round the neck
    float fx = mix(0.062, 0.032, smoothstep(0.47, 0.34, L.y));
    c = mix(c, vec3(0.05), L.z > 0.0 ? bBand(abs(L.x) - fx, 0.0032) * step(0.33, L.y) * step(L.y, 0.48) : bBand(L.y - 0.483, 0.004));
    if (L.z > 0.0 && length(vec2(L.x - 0.032, L.y - 0.322)) < 0.011) c = vec3(0.35, 0.36, 0.38);
  }
  if (cl && seg == 8 && L.z > 0.0) {
    float ax = abs(L.x);
    if (outfit == O_POLO && L.y > 0.38) c *= 1.0 - 0.08 * bBand(ax, 0.011) - 0.22 * bBand(ax, 0.0015);                   // polo placket
    if (outfit == O_COOK && (r == 1 || r == 27) && L.y > 0.12) c = mix(c, vec3(0.6), bBand(ax - 0.045, 0.004) * bBand((fract(L.y / 0.06 + 0.375) - 0.5) * 0.06, 0.0075));   // two rows of buttons
    if (outfit == O_DENIM && r == 21 && L.y > 0.28 && L.y < 0.34 && abs(ax - 0.09) < 0.035) c *= (L.y > 0.33 || abs(ax - 0.09) > 0.032) ? 0.7 : 0.92;   // chest pockets
    if (outfit == O_TRENCH && r == 21 && abs(L.y - 0.03) < 0.018) c *= 0.8;                               // the belt
    if (outfit == O_GUARD && (r == 1 || r == 27) && L.x < -0.05 && L.x > -0.11 && L.y > 0.27 && L.y < 0.32) c = vec3(0.42, 0.42, 0.4);   // a plain patch
    if (outfit == O_DRIVER && (r == 1 || r == 27) && abs(ax - 0.08) < 0.03) c *= 1.0 - 0.3 * bBand(L.y - 0.33, 0.003);                       // pockets
  }
  if (outfit == O_DRIVER && cl && seg == 8 && abs(L.x) > 0.12 && L.y > 0.39) c = vAlt;                         // shoulder straps
  if ((outfit == O_GUARD) && cl && seg == 1 && L.y < -0.05 && L.y > -0.11 && abs(atan(L.z, L.x * side)) < 0.45) c = vec3(0.4, 0.4, 0.38);   // sleeve patch
  if ((outfit == O_SWEATER || outfit == O_CARDIGAN) && cl) {           // knit: fine ribs, ribbed hem and cuffs
    float a = atan(L.z, L.x);
    c *= mix(0.965, 0.93 + 0.07 * step(0.5, fract(L.y * 260.0 + sin(a * 40.0) * 0.4)), bFine(0.0038));
    if ((seg == 8 && L.y < 0.03) || (seg == 2 && L.y < -0.2)) c *= mix(0.925, 0.85 + 0.15 * step(0.5, fract(a * 30.0)), bFine(0.2 * length(L.xz)));
  }
  if (outfit == O_FLANNEL && cl && r != 2) {                            // bold checks
    vec2 q = seg == 8 ? L.xy : vec2(atan(L.z, L.x) * 0.045, L.y);
    float gx = step(0.55, fract(q.x / 0.04)), gy = step(0.55, fract(q.y / 0.04));
    c = mix(c, vAlt, mix(0.37, 0.55 * max(gx, gy) + 0.25 * gx * gy, bFine(0.04)));
  }
  if (outfit == O_FOOTBALL) {
    if (cl && (seg == 8 || seg == 1) && r != 2) { if ((seg == 1 && L.y < -0.11) || (seg == 8 && abs(L.x) < 0.09 && L.y > 0.43)) c = vAlt; }   // contrast trims
    if (cl && seg == 8 && L.z < 0.0) { vec2 p = vec2(L.x, L.y - 0.2) / vec2(0.05, 0.1); int nm = 2 + int(fract(seed * 17.3) * 97.0);
      if (bDigit(p + vec2(1.15, 0.0), nm / 10) + bDigit(p - vec2(0.15, 0.0), nm - (nm / 10) * 10) > 0.5) c = vAlt; }   // a plain number on the back
  }
  if (mod(floor(fl / 256.0), 2.0) > 0.5 && r == 2 && (seg == 4 || (seg == 3 && L.y < -0.2))) { c = sk; skin = true; }   // plain shorts (a player with no trousers on)
  if ((outfit == O_OVERALLS) && (r == 1 || r == 27 || r == 30) && seg == 8) {   // bib and straps
    float ax = abs(L.x);
    if ((L.z > 0.0 && ax < 0.085 && L.y < 0.34) || L.y < 0.05 || (abs(ax - 0.075) < 0.016 && L.y > 0.28)) c = vAlt;
  }
  if ((outfit == O_APRON || outfit == O_COOK) && (cl || r == 2)) {      // an apron: bib (shop) or waist (kitchen)
    vec3 ap = outfit == O_COOK ? vec3(0.78, 0.78, 0.76) : vAlt;
    if (seg == 8 && L.z > 0.0 && outfit == O_APRON && ((abs(L.x) < 0.1 && L.y < 0.36) || (abs(abs(L.x) - 0.06) < 0.008 && L.y > 0.36))) c = ap;
    if (seg == 0 && L.z > 0.02) c = ap;
    if (seg == 3 && L.z > 0.0 && L.y > -0.36) c = ap;
  }
  if (r == 31) {                                                       // respirator: a wide visor in the rubber face piece
    vec3 d = normalize((L - HEAD_C) / HEAD_S); float vx = d.x / 0.62, vy = (d.y - 0.12) / 0.26, e = pow(abs(vx), 3.0) + pow(abs(vy), 3.0);
    if (e < 1.0) c = mix(vec3(0.05, 0.065, 0.07), vec3(0.2, 0.22, 0.22), smoothstep(0.3, 0.9, d.x * 0.5 + d.y + 0.2) * 0.5);
    else if (e < 1.35) c = vec3(0.015);
  }
  if (outfit == O_COOK && r == 2 && !(seg == 3 && L.z > 0.0 && L.y > -0.36) && !(seg == 0 && L.z > 0.02)) c *= mix(0.875, 0.75 + 0.5 * step(0.5, fract(L.y / 0.01)) * step(0.5, fract(atan(L.z, L.x) * 6.0)), bFine(0.01));   // small checks
  // face and hands
  if (r == 7 || r == 8) {                                             // eyeball, and the lids over it (an almond opening)
    vec2 e = vec2(abs(L.x) - EYE_X, L.y - EYE_Y); float d = length(e);
    // a relaxed opening: the upper lid over the top of the iris, the lower one at its edge
    float ox = e.x / 0.0112, oy0 = e.y + 0.0006, oy = oy0 / ((oy0 > 0.0 ? 0.0047 : 0.0058) * max(0.2, 1.0 - 0.55 * ox * ox)), oa = ox * ox + oy * oy;
    if (oa > 1.0 || L.z < EYE_Z) {
      vec3 lid = sk * (zom ? vec3(0.9, 0.86, 0.88) : vec3(0.96, 0.92, 0.9));
      return mix(zom ? vec3(0.025, 0.02, 0.024) : sk * (oy > 0.0 ? 0.2 : 0.55), lid, smoothstep(1.0, oy > 0.0 ? 1.3 : 1.15, oa)) * (oy > 0.0 ? 0.9 : 1.0);
    }
    if (zom) {                                                        // the infected: the whole eye black and wet, a soft catchlight
      c = vec3(0.012, 0.011, 0.013) + vec3(0.03) * smoothstep(1.0, 0.0, oa);
      c += vec3(0.2, 0.21, 0.22) * smoothstep(0.0022, 0.0008, length(e - vec2(-0.0022, 0.0018)));
      return c;
    }
    c = vec3(0.5, 0.48, 0.45);
    c *= 0.75 + 0.25 * smoothstep(1.0, 0.4, oa);
    vec3 iris = mix(vec3(0.14, 0.08, 0.035), vec3(0.32, 0.24, 0.12), h2);
    if (d < 0.0059) c = mix(iris, iris * 0.6, smoothstep(0.004, 0.0059, d));
    if (d < 0.0026) c = vec3(0.015);
    c *= 1.0 - 0.38 * smoothstep(-0.1, 0.95, oy);                     // in the upper lid's shade
    return c;
  }
  if (r == 10) c = zom ? vec3(0.66, 0.62, 0.52) * (0.8 + 0.2 * step(0.18, fract(L.x / 0.0042))) : vec3(0.82, 0.8, 0.72);
  if (r == 23) { c = zom ? mix(sk, vec3(0.3, 0.26, 0.2), 0.5) : mix(sk * vec3(1.0, 0.86, 0.84), vec3(0.85, 0.8, 0.74), 0.35); }
  if (skin && seg == 7) {                                              // the face, drawn on the head's skin
    vec3 u = (L - HEAD_C) / HEAD_S;
    u.x /= (1.0 + (fem ? 0.1 : 0.2) * smoothstep(-0.3, -0.92, u.y) * smoothstep(-0.1, 0.5, u.z)) * (1.0 - (fem ? 0.25 : 0.2) * smoothstep(-0.05, -0.92, u.y));   // (bodyparts.js jawK)
    vec3 d = normalize(u);
    if (mod(floor(fl / 64.0), 2.0) < 0.5) {                             // scalp: hair colour up to the hairline (not under a headscarf)
      float hy = -0.42 + 1.18 * smoothstep(-0.55, 0.78, d.z) + (fem ? -0.05 : 0.06 * abs(d.x) * step(0.3, d.z));
      float sd = fem ? 0.0 : smoothstep(0.8, 0.9, abs(d.x)) * smoothstep(0.36, 0.26, d.y) * smoothstep(-0.55, -0.4, d.z);
      c = mix(c, vHair * (0.9 + 0.1 * bNoise(L * 300.0)), smoothstep(-0.02, 0.025, d.y - hy - 0.3 * sd) * (0.85 + 0.15 * bNoise(L * 450.0)));
    }
    if (zom && d.y < -0.47) d.y += 0.017 * smoothstep(-0.47, -0.53, d.y);   // the slack jaw
    float ax = abs(d.x), front = smoothstep(0.42, 0.6, d.z);
    float ex = (ax - 0.37) / 0.15, eyy = (d.y - 0.083) / 0.052 / max(0.25, 1.0 - 0.5 * ex * ex), ea = ex * ex + eyy * eyy;
    c *= 1.0 - (zom ? 0.24 : 0.16) * exp(-pow((ax - 0.37) / 0.19, 2.0) - pow((d.y - 0.07) / 0.13, 2.0)) * front;   // the sockets in shade
    c *= mix(1.0, 0.8, smoothstep(0.3, 0.0, abs(ea - 1.55)) * step(0.0, eyy) * front);                            // lid crease
    if (zom) c = mix(c, c * vec3(0.7, 0.66, 0.7), smoothstep(0.4, 0.0, abs(ea - 1.08)) * 0.4 * front);          // darker rims
    if (ea < 1.0) c = mix(c, zom ? vec3(0.03, 0.025, 0.03) : sk * 0.6, front);
    float bx = (ax - 0.37) / 0.2, by = d.y - (0.268 + 0.035 * (1.0 - bx * bx) - 0.025 * max(0.0, bx)), bt = (fem ? 0.022 : 0.034) - 0.012 * abs(bx);
    float brow = smoothstep(1.05, 0.8, abs(bx)) * smoothstep(bt, bt * 0.45, abs(by)) * front;
    c = mix(c, mix(vHair, sk * 0.5, 0.25), brow * (0.65 + 0.35 * bNoise(vec3(L.x * 2500.0, L.y * 600.0, 0.0))));
    float ns = pow((ax - 0.06) / 0.034, 2.0) + pow((d.y + 0.262) / 0.028, 2.0);
    c *= 1.0 - 0.65 * smoothstep(1.0, 0.5, ns) * step(0.75, d.z);                                                   // nostrils
    float m2 = pow(d.x / 0.25, 2.0) + pow((d.y + 0.468) / 0.042, 2.0), l2 = pow(d.x / 0.265, 2.0) * 0.85 + pow((d.y + 0.47) / 0.095, 2.0);
    vec3 lip = sk * (zom ? vec3(0.86, 0.76, 0.78) : fem ? vec3(0.95, 0.66, 0.66) : vec3(0.93, 0.74, 0.71));
    // the lips' outline: a bow on the upper lip, a fuller lower lip, both thinning to the corners
    float lu = max(0.0, 1.0 - pow(ax / 0.25, 2.0));
    float yt = -0.468 + 0.034 * pow(lu, 0.6) + 0.009 * exp(-pow((ax - 0.065) / 0.035, 2.0)) * lu - 0.007 * exp(-pow(ax / 0.022, 2.0));
    float yb = -0.468 - (fem ? 0.056 : 0.05) * pow(max(0.0, 1.0 - pow(ax / 0.235, 2.0)), 0.6);
    float lipM = smoothstep(-0.007, 0.005, yt - d.y) * smoothstep(-0.008, 0.006, d.y - yb) * smoothstep(0.27, 0.23, ax);
    c = mix(c, lip * (d.y > -0.468 ? 0.84 : 1.03), lipM * front);                                  // the upper lip faces down: darker
    c *= 1.0 - (0.28 * exp(-pow((ax - 0.25) / 0.045, 2.0) - pow((d.y + 0.47) / 0.03, 2.0))          // mouth corners
      + 0.13 * exp(-pow(d.x / 0.24, 2.0) - pow((d.y + 0.59) / 0.035, 2.0))                           // under the lower lip
      + 0.12 * exp(-pow(d.x / 0.12, 2.0) - pow((d.y + 0.3) / 0.03, 2.0))) * front;                  // under the nose
    c *= 1.0 - 0.4 * smoothstep(0.012, 0.0, abs(d.y + 0.468)) * smoothstep(1.0, 0.55, pow(d.x / 0.25, 2.0)) * front;
    if (outfit == O_DOCTOR && h2 > 0.55 && d.z > -0.2 && d.y < -0.62 + 0.15 * smoothstep(0.5, 0.9, ax)) {   // a surgical mask pulled under the chin
      c = vec3(0.4, 0.56, 0.66) * (0.9 + 0.1 * step(0.5, fract(d.y * 40.0))); skin = false;
    }
    if (!fem && d.z > -0.3 && skin) {                                  // stubble / beard
      float b = h3 < 0.4 ? 0.3 : h3 < 0.58 ? 0.85 : 0.0;
      float m = smoothstep(-0.1, -0.3, d.y + 0.2 * ax) * smoothstep(-0.3, 0.2, d.z) * smoothstep(1.0, 0.75, l2 * 0.9);
      c = mix(c, vHair * 0.8 + sk * 0.12, m * b * (0.75 + 0.25 * bNoise(L * 900.0)));
    }
    if (!zom) { float ch = exp(-pow((ax - 0.55) / 0.2, 2.0) - pow((d.y + 0.15) / 0.18, 2.0)) * step(0.0, d.z); c *= mix(vec3(1.0), vec3(1.05, 0.93, 0.9), ch * 0.6); }   // a little colour in the cheeks
  }
  if (skin) {
    c *= 0.93 + 0.07 * bNoise(L * 90.0 + seed * 9.0);
    if (zom) {
      c *= mix(vec3(1.0), vec3(0.93, 0.92, 0.95), smoothstep(0.4, 0.7, bNoise(L * 22.0 + seed * 5.0)));                     // mottled
      c *= mix(vec3(1.0), vec3(0.8, 0.74, 0.82), smoothstep(0.65, 0.88, bNoise(L * 35.0 + seed * 3.0)) * gore * 0.35);         // bruises
      float v = abs(bNoise(L * 55.0 + seed * 13.0) - 0.5), near = 0.0;
      if (seg == 7) {
        vec2 e = vec2(abs(L.x) - EYE_X, L.y - EYE_Y + 0.004); float el = length(e * vec2(0.8, 1.15));
        c *= mix(vec3(0.74, 0.7, 0.75), vec3(1.0), smoothstep(0.008, 0.024, el));                                            // shadowed eyes
        near = smoothstep(0.05, 0.012, el);
      }
      if (seg == 8) near = smoothstep(0.42, 0.5, L.y) * 0.6;                                                                 // the neck
      c = mix(c, c * vec3(0.38, 0.36, 0.42), smoothstep(0.022, 0.0, v) * ((seg == 7 ? 0.0 : 0.12) * smoothstep(0.45, 0.7, bNoise(L * 18.0 + seed * 7.0)) + 0.3 * near));    // faint dark veins, most round the eyes
    }
  }
  if (r == 24) c *= mix(0.78, 0.55 + 0.45 * smoothstep(0.3, 0.5, abs(fract(L.z / 0.012 + abs(L.x) * 40.0) - 0.5) * 2.0), bFine(0.012));   // crossed laces
  if (r == 4 || r == 5 || r == 24) c *= 0.9 + 0.1 * bNoise(L * 60.0);
  else if (r == 3) { vec2 u = bHairUV(L); c *= (0.86 + 0.22 * mix(0.5, bHairStrands(L), smoothstep(12.0, 4.0, length(vViewPosition)))) * (0.88 + 0.24 * bNoise(vec3(u.x * 22.0, u.y * 5.0, 7.0))); }   // lighter and darker strands
  else if (!skin) c *= 0.94 + 0.06 * bNoise(L * 24.0 + seed * 17.0);                                                // cloth
  if (bCloth(r) && !skin && length(vViewPosition) < 16.0) { vec2 fw = bFoldW(L); c *= 1.0 + 0.16 * clamp(bodyFolds(L, seg, atan(L.z, L.x), fw.x, fw.y) / 0.003, -1.3, 1.0); }           // fold valleys in shade
  // wear: dust low on the legs and on the shoes, knees
  if (r == 2 || r == 4 || r == 5 || r == 24) {
    float dust = (seg == 4 ? smoothstep(-0.2, -0.4, L.y) * 0.5 : 0.0) + (seg == 6 ? 0.35 : 0.0) + (seg == 4 && L.z > 0.0 ? exp(-pow(L.y / 0.05, 2.0)) * 0.3 : 0.0);
    dust *= (zom ? 0.6 + gore * 0.6 : 0.35) * smoothstep(0.3, 0.7, bNoise(L * 30.0 + seed));
    c = mix(c, vec3(0.36, 0.32, 0.27), dust);
  }
  if (zom) {
    if (bCloth(r) && !skin) {                                           // tears
      float t = bFbm(L * vec3(26.0, 18.0, 26.0) + seed * 31.0);
      float th = 0.84 - gore * 0.05 + (seg == 4 && abs(L.y) < 0.06 ? -0.08 : 0.0) + (seg == 2 || seg == 1 ? -0.03 : 0.0);
      if (t > th) c = mix(sk * 0.6, vec3(0.05, 0.045, 0.04), smoothstep(th + 0.03, th, t) * 0.8 + 0.2 * step(t, th + 0.006));
    }
    c *= 1.0 - gore * 0.12 * bNoise(L * 6.0 + seed * 23.0);            // grime
  }
  return c;
}
`;
// how rough / metallic each surface is (PBR, as the rest of the world): skin a soft sheen, cloth matt, leather and rubber
// with a gloss, wet eyes, metal buckles and badges
const ROUGH = /* glsl */`
vec2 bodyRough() {
  int r = vReg, outfit = vOut >> 16; bool zom = vInfo.y > 0.01;
  if (r == 7 || r == 8) return vec2(zom ? 0.12 : 0.08, 0.0);                    // eyes
  if (r == 13) return vec2(zom ? 0.6 : 0.42, 0.0);                              // lips
  if (r == 0 || r == 25 || r == 29) return vec2(zom ? 0.66 : 0.52, 0.0);      // skin
  if (r == 3 || r == 20) return vec2(0.5, 0.0);                                 // hair: a soft sheen
  if (r == 10) return vec2(0.35, 0.0);  if (r == 23) return vec2(0.38, 0.0);    // teeth, nails
  if (r == 18 || r == 19) return vec2(0.32, 0.85);                              // badge, buckle
  if (r == 31) return vec2(0.5, 0.0);  if (r == 32) return vec2(0.45, 0.35);    // respirator, filter
  if (r == 4) return vec2(fract(vInfo.x * 13.7) < 0.45 ? 0.4 : 0.75, 0.0);     // shoes: leather or trainers
  if (r == 5) return vec2(0.85, 0.0);
  if (r == 16 || r == 11) return vec2(0.7, 0.0);                                // pack, belt
  if (r == 17) return vec2(0.45, 0.0);                                          // visor
  if (r == 6 || r == 15) return vec2(0.82, 0.0);
  if (outfit == O_LEATHER && (r == 21 || r == 27)) return vec2(0.42, 0.0);
  if (outfit == O_HAZMAT) return vec2(0.48, 0.0);
  if (outfit == O_PUFFER && (r == 21 || r == 27)) return vec2(0.55, 0.0);
  if (r == 22) return vec2(0.7, 0.0);
  return vec2(0.9, 0.0);                                                        // cloth
}
`;
function patchVert(s, colour) {
  return VERT_HEAD + (colour ? '#define BODY_MAIN\n' + VARY : '') + glslDefs() + s
    .replace('#include <beginnormal_vertex>', colour ? '#include <beginnormal_vertex>\n' + VERT_NORMAL : '#include <beginnormal_vertex>')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_DEFORM + (colour ? VERT_COLOUR : ''));
}
// pbr: the close-up and medium models (roughness per surface, the sky's reflections); the far crowd keeps the cheaper Lambert
function bodyMaterial(double, pbr = true) {
  const side = double ? THREE.DoubleSide : THREE.FrontSide;
  const m = pbr ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side }) : new THREE.MeshLambertMaterial({ color: 0xffffff, side });
  m.onBeforeCompile = (s) => {
    s.vertexShader = patchVert(s.vertexShader, true);
    s.fragmentShader = s.fragmentShader.replace('void main() {', VARY + glslDefs() + FRAG + ROUGH + 'void main() {')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n{ vec2 bR = bodyRough(); roughnessFactor = bR.x; metalnessFactor = bR.y; }')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bodyBump(normal, faceDirection);')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= bodyColour();');
  };
  m.customProgramCacheKey = () => 'body3' + (double ? 'd' : '') + (pbr ? 'p' : '');
  return m;
}
// shadows: the same deformation (layers not worn must not cast shadows)
function depthMaterial() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => { s.vertexShader = patchVert(s.vertexShader, false); };
  m.customProgramCacheKey = () => 'body2depth';
  return m;
}

// ---------------------------------------------------------------------------------------------------------- looks
const INNER = [0xe8e6e0, 0xc9d3dc, 0xd8d0bc, 0x9aa0a6, 0x2a2c30, 0xe2dccb, 0x7d8a96];
const STRIPE = [0xe6e4de, 0xd8d6d0, 0x2a2a2a, 0xc8b878];
const VESTC = [0xe8641c, 0xd8e030, 0xf07820];
const pickW = (r, list) => { let s = 0; for (const [, w] of list) s += w; let x = r() * s; for (const [v, w] of list) { x -= w; if (x <= 0) return v; } return list[0][0]; };
// a body's colours and outfit as the shader wants them (colours 0xrrggbb). hat: 0 none, 1 doppi, 2 scarf, 3 cap, 4 police cap.
// outfit (index into OUTFITS), alt (second clothing colour) and fem are picked from the seed when not given.
export function makeLook({ skin, shirt, pants, hair, hat = 0, hatCol = 0, seed = 0, gore = 0, flags = 0, outfit, alt, fem, sub }) {
  const r = mulberry32(((seed >>> 0) ^ 0x5bd1e995) >>> 0), zombie = gore > 0.01 && !(flags & F_PLAYER);
  if (fem === undefined) fem = flags & F_DRESS || hat === 2 ? 1 : flags & (F_BALD | F_POLICE | F_PLAYER) || hat === 1 ? 0 : r() < 0.5 ? 1 : 0;   // about half the people are women
  const long = !!(flags & F_LONG);
  if ((outfit === O.smartF || outfit === O.tunic) && !fem) outfit = outfit === O.smartF ? O.smart : O.shirt;   // a skirt or tunic only on a woman's look
  if (outfit === O.football && fem) outfit = O.track;
  if (outfit === O.dress && !fem) outfit = O.shirt;                // modest wear: women's sportswear is a tracksuit
  // a few uniforms among the infected: protective suits, hospital staff, soldiers (their own hash: the other picks stay as they were)
  if (outfit === undefined && zombie && !(flags & F_POLICE)) {
    const v = mulberry32(((seed >>> 0) ^ 0x2c1b3c6d) >>> 0)(), dr = !!(flags & F_DRESS);
    if (v < 0.015 && !dr) outfit = O.hazmat; else if (v < 0.05) outfit = O.doctor; else if (v < 0.08 && !dr) outfit = O.military;
  }
  if (outfit === undefined) {
    if (flags & F_POLICE) outfit = O.police;
    else if (flags & F_DRESS) outfit = O.dress;
    else if (flags & F_PLAYER) outfit = pickW(r, [[O.jacket, 30], [O.track, 25], [O.hoodie, 25], [O.work, 12], [O.shirt, 8]]);
    else if (!long) outfit = fem ? pickW(r, [[O.tee, 24], [O.blouse, 12], [O.smartF, 5], [O.polo, 8], [O.tunic, 12], [O.track, 2], [O.apron, 3], [O.cook, 2], [O.overalls, 2], [O.driver, 1]])
      : pickW(r, [[O.tee, 28], [O.shirt, 8], [O.smart, 5], [O.polo, 14], [O.football, 7], [O.driver, 6], [O.apron, 3], [O.cook, 2], [O.builder, 5], [O.overalls, 3], [O.courier, 3]]);
    else outfit = fem ? pickW(r, [[O.blouse, 16], [O.jacket, 12], [O.track, 8], [O.hoodie, 8], [O.shirt, 4], [O.smartF, 8], [O.sweater, 7], [O.cardigan, 6], [O.puffer, 5], [O.trench, 4], [O.denim, 4], [O.leather, 3], [O.longtee, 6], [O.tunic, 10], [O.wintercoat, 4], [O.apron, 2], [O.cook, 1], [O.courier, 1], [O.guard, 1]])
      : pickW(r, [[O.shirt, 12], [O.jacket, 12], [O.track, 11], [O.hoodie, 8], [O.work, 6], [O.tee, 3], [O.smart, 7], [O.sweater, 6], [O.cardigan, 2], [O.puffer, 5], [O.trench, 2], [O.leather, 4], [O.denim, 4], [O.longtee, 6], [O.flannel, 6], [O.overalls, 3], [O.builder, 3], [O.courier, 3], [O.guard, 3], [O.cook, 2], [O.apron, 2], [O.wintercoat, 4]]);
  }
  const k = OUTFITS[outfit], u = r(), u2 = r();
  let mask = 0, a = alt, coat = false, gasmask = false, pack = !!(flags & F_PLAYER), tunic = false;
  const pk = (l) => l[Math.floor(u2 * l.length) % l.length], beanie = (col) => { if (!hat && u < 0.22) { hat = 6; hatCol = col; } };
  if (k === 'tee') { mask = bit('short') | (u < 0.6 ? bit('untuck') : 0) | (u2 < 0.5 ? bit('belt') : 0); a ??= STRIPE[Math.floor(u2 * STRIPE.length)]; }
  else if (k === 'shirt') { mask = bit('collar') | (long ? bit('long') : bit('short')) | bit('belt') | (u < 0.2 ? bit('untuck') : 0); a ??= _mix(shirt, u2 < 0.5 ? 0xffffff : 0x000000, 0.35); }
  else if (k === 'jacket') { mask = bit('jacket') | bit('long') | (u < 0.5 ? bit('collar') : 0) | bit('belt'); a ??= INNER[Math.floor(u2 * INNER.length)]; }
  else if (k === 'track') { mask = bit('stand') | bit('long') | bit('untuck'); a ??= STRIPE[Math.floor(u2 * 3)]; if (u < 0.7) pants = _mix(shirt, 0x000000, 0.25); }
  else if (k === 'work') { mask = bit('vest') | bit('long') | bit('stand') | bit('belt'); a ??= VESTC[Math.floor(u2 * VESTC.length)]; }
  else if (k === 'dress') { mask = long ? bit('long') : bit('short'); a ??= _mix(shirt, 0xd8c8a0, 0.6); }
  else if (k === 'police') { if (!(flags & F_PLAYER)) { shirt = u2 < 0.6 ? 0x3a4f6a : 0x34465e; pants = 0x2a3442; } mask = bit('collar') | bit('long') | bit('belt'); a ??= 0x2a3442; }
  else if (k === 'smart') {                                         // a white or light-blue shirt, dark trousers, sometimes a tie and a lanyard badge
    shirt = u < 0.6 ? 0xe4e4e0 : 0xb4c8dc; pants = u2 < 0.5 ? 0x1f2024 : 0x2a2e38;
    mask = bit('collar') | (long ? bit('long') : bit('short')) | bit('belt'); a ??= u2 < 0.5 ? 0x2a3550 : 0x5a1e22;
  } else if (k === 'smartF') {                                      // a white blouse, a dark knee-length skirt, dark tights and shoes
    shirt = u < 0.7 ? 0xe8e6e0 : 0xd8d0c0; pants = u2 < 0.6 ? 0x16161a : 0x22263a;
    mask = bit('collar') | (long ? bit('long') : bit('short')); a ??= 0x2a3550;
  }
  else if (k === 'hazmat') {                                        // a one-piece protective suit with a hood, gloves, boots and a respirator
    shirt = pants = [0xd4b42c, 0x5a6638, 0xdcdcd4][Math.floor(u * 3)]; a ??= u2 < 0.6 ? 0x1c1c1e : 0x2e4a2a;
    mask = bit('long'); hat = 2; hatCol = shirt; gasmask = true;
  } else if (k === 'doctor') {
    if (sub === 'coat' || (sub !== 'scrubs' && (u < 0.55 || flags & F_DRESS))) {   // a white coat, open, over a shirt (or a dress)
      a = flags & F_DRESS ? shirt : alt ?? INNER[Math.floor(u2 * INNER.length)]; shirt = 0xe6e6e2;
      mask = bit('jacket') | bit('long') | (!(flags & F_DRESS) && u2 < 0.5 ? bit('collar') : 0) | (flags & F_DRESS ? 0 : bit('belt')); coat = true;
    } else {                                                         // scrubs, often a scrub cap
      shirt = pants = [0x4a8a78, 0x5a7fa8, 0x3e7c86][Math.floor(u2 * 3)]; a ??= 0xd0d8e0;
      mask = bit('short') | bit('untuck'); if (u2 < 0.6 && hat !== 2) { hat = 6; hatCol = shirt; }
    }
  } else if (k === 'military') {                                     // a camouflage uniform, boots, a belt; often a plate carrier and a helmet or field cap
    shirt = pants = 0x5a5e44; a ??= u2 < 0.5 ? 0x6b6248 : 0x4c5238;
    mask = bit('long') | bit('belt') | bit('collar') | (u < 0.6 ? bit('vest') : 0);
    hat = u2 < 0.45 ? 5 : u2 < 0.7 ? 3 : 0; hatCol = hat === 3 ? 0x5a5e44 : 0x4f5440;
  }
  else if (k === 'polo') { mask = bit('collar') | bit('short') | (u < 0.5 ? bit('untuck') : bit('belt')); a ??= _mix(shirt, 0xffffff, 0.5); }
  else if (k === 'sweater') { mask = bit('long') | bit('untuck'); a ??= _mix(shirt, 0x000000, 0.3); beanie(_mix(shirt, 0x202020, 0.5)); }
  else if (k === 'cardigan') { shirt = pk([0x6a5a4a, 0x7a6a5a, 0x4a4a52, 0x8a7a60, 0x5a3a3a]); a ??= pk([0xe8e6e0, 0xc9d3dc, 0xd8d0bc, 0x9aa0a6]); mask = bit('jacket') | bit('long') | (u < 0.6 ? bit('collar') : 0) | bit('belt'); }
  else if (k === 'puffer') { shirt = pk([0x1e2028, 0x2a3a52, 0x5a2a2a, 0x3a4a3a, 0x6a6a70, 0x8a5a2a]); a ??= shirt; mask = bit('jacket') | bit('long') | bit('belt'); beanie(0x202024); }
  else if (k === 'trench') { shirt = pk([0xa89070, 0x8a7a60, 0x5a5a50, 0x3a3a40]); a ??= pk([0xe8e6e0, 0x9aa0a6, 0x2a2c30]); mask = bit('jacket') | bit('long') | bit('collar'); coat = true; }
  else if (k === 'wintercoat') { shirt = pk([0x2a2c32, 0x2a3446, 0x5a4636, 0x3a3a3a, 0x6a5040]); a ??= pk([0x9aa0a6, 0x2a2c30, 0xd8d0bc]); mask = bit('jacket') | bit('long') | bit('belt'); coat = true; beanie(0x2a2a2e); }
  else if (k === 'leather') { shirt = pk([0x1a1614, 0x2a1c14, 0x3a2418]); a ??= pk([0x2a2c30, 0xe8e6e0, 0x7d8a96]); mask = bit('jacket') | bit('long') | bit('belt'); }
  else if (k === 'denim') { shirt = pk([0x3a5478, 0x4a6488, 0x2e4466]); a ??= pk([0xe8e6e0, 0x2a2c30, 0x9aa0a6]); mask = bit('jacket') | bit('long') | bit('collar') | bit('belt'); }
  else if (k === 'football') { a ??= pk([0xe8e6e0, 0x1a1a1a, 0xd8c040]); mask = bit('short'); pants = _mix(shirt, 0x000000, 0.4); }
  else if (k === 'longtee') { mask = bit('long') | (u < 0.6 ? bit('untuck') : bit('belt')); a ??= pk(STRIPE); beanie(_mix(shirt, 0x101010, 0.6)); }
  else if (k === 'flannel') { shirt = pk([0x8a2a24, 0x2a4a6a, 0x3a5a3a, 0x6a4a2a]); a ??= 0x161616; mask = bit('collar') | bit('long') | (u < 0.6 ? bit('untuck') : bit('belt')); }
  else if (k === 'overalls') { pants = pk([0x2e4466, 0x3a4a5a, 0x4a5a3a, 0x5a4a3a]); a ??= pants; mask = (long ? bit('long') : bit('short')); }
  else if (k === 'builder') { a ??= pk(VESTC); mask = bit('vest') | (long ? bit('long') : bit('short')) | bit('belt'); if (!hat || hat === 3) { hat = 5; hatCol = pk([0xe8e6e0, 0xd8b830, 0xe07020]); } }
  else if (k === 'courier') { shirt = pk([0xd8b020, 0x3a8a3a, 0xd05a20, 0xb02a2a, 0x2a6ab0]); a ??= shirt; mask = bit('jacket') | bit('long') | bit('stand'); pack = true; if (hat !== 3) hatCol = shirt; }
  else if (k === 'fire') {                                          // turnout gear: a heavy coat and trousers with reflective bands, a helmet
    shirt = pants = u < 0.6 ? 0x23262c : 0x7a6a48; a ??= 0xc8d040; mask = bit('long') | bit('stand'); coat = true;
    if (!(flags & F_PLAYER) || hat === 5) { hat = 5; hatCol = pk([0xd8b020, 0xe8e6e0, 0xb0241c, 0xd8b020]); }
  }
  else if (k === 'guard') { shirt = pk([0x1a1c22, 0x22283a, 0x2a2a2a]); pants = shirt; a ??= 0x6a6a6a; mask = bit('collar') | bit('long') | bit('belt'); }
  else if (k === 'cook') { shirt = 0xe8e8e4; pants = pk([0x2a2a2a, 0x3a3a3a]); a ??= pk([0xe8e8e4, 0x2a3a5a]); mask = bit('stand') | (long ? bit('long') : bit('short')); if (u < 0.3 && !hat) { hat = 6; hatCol = 0xe8e8e4; } }
  else if (k === 'apron') { a ??= pk([0x2a5a3a, 0x2a3a6a, 0x7a2a2a, 0x3a3a3a, 0xd8d0bc]); mask = (long ? bit('collar') | bit('long') : bit('short')) | bit('belt'); }
  else if (k === 'driver') { shirt = pk([0xb4c8dc, 0xd8ccb0, 0xc8d0c0]); pants = pk([0x2a2e38, 0x3a3a3a]); a ??= _mix(shirt, 0x000000, 0.4); mask = bit('collar') | bit('short') | bit('belt'); }
  else if (k === 'tunic') { a ??= _mix(shirt, 0xd8c8a0, 0.5); mask = (long ? bit('long') : bit('short')); tunic = true; }
  else if (k === 'hoodie') { mask = bit('hood') | bit('long') | bit('untuck'); a ??= 0xd8d6d0; }
  else { mask = (long ? bit('long') : bit('short')) | bit('untuck'); a ??= _mix(shirt, 0xffffff, 0.4); }
  if (mask & bit('untuck')) mask &= ~bit('belt');                     // a belt under a loose top is not seen (and would show through)
  if (fem) flags |= F_FEM;
  if (hat === 2) flags |= F_SCARF;
  if (pack) flags |= F_PACK;
  const A = new Float32Array([skin, shirt, pants, flags & F_BALD ? _mix(skin, 0, 0.15) : hair, hatCol || 0x303030, a, (seed % 9973) / 9973, gore, flags, mask | (outfit << 16), 0, 0]);
  // how this body holds itself (the infected: hunched, uneven; the living: upright)
  const post = zombie ? { hunch: 0.16 + r() * 0.26, side: (r() - 0.5) * 0.14, twist: (r() - 0.5) * 0.14, head: (r() - 0.5) * 0.22, knee: 0.05 + r() * 0.12, armIn: 0.08 + r() * 0.3, drop: (r() < 0.5 ? -1 : 1) * (0.008 + r() * 0.018), fwd: 0.008 + r() * 0.012 }
    : { hunch: 0.04, side: 0, twist: 0, head: 0, knee: 0, armIn: 0, drop: 0, fwd: 0 };
  return { a: A, hat, hair: flags & F_BALD ? 0 : fem ? ((Math.imul((seed >>> 0) ^ 0x45d9f3b, 0x9e3779b1) >>> 24) < 140 ? 3 : 2) : 1, fem: !!fem, z: zombie, outfit: k, dress: !!(flags & F_DRESS) || k === 'dress' || k === 'smartF' || tunic, skirt: k === 'smartF' ? 1 : tunic ? 2 : 0, coat, gasmask, pack, post };
}
function _mix(a, b, t) { const ar = a >> 16, ag = (a >> 8) & 255, ab = a & 255, br = b >> 16, bg = (b >> 8) & 255, bb = b & 255; return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t); }

// a pose: where the body stands and how each joint is bent (radians). Unset joints are 0.
export function newPose() {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, s: 1, w: 1, drop: 0, lean: 0, twist: 0, side: 0, hx: 0, hy: 0, hz: 0,
    aLx: 0, aLy: 0, aLz: 0, aRx: 0, aRy: 0, aRz: 0, eL: 0, eR: 0, wL: 0, wR: 0, lLx: 0, lLz: 0, lRx: 0, lRz: 0, kL: 0, kR: 0, fL: 0, fR: 0 };
}

// ---------------------------------------------------------------------------------------------------------- renderer
const ATTR = ['iA', 'iB', 'iC'];
const SEGS = { pelvis: 1, torso: 1, head: 1, hairS: 1, hairL: 1, hairF: 1, upper: 2, fore: 2, handL: 1, handR: 1, thigh: 2, shin: 2, foot: 2, doppi: 1, scarf: 1, cap: 1, police: 1, skirt: 1, pack: 1, helmet: 1, scrubcap: 1, gasmask: 1, coat: 1 };
const TYPICAL = { pelvis: 1, torso: 1, head: 1, hairS: 1, upper: 2, fore: 2, handL: 1, handR: 1, thigh: 2, shin: 2, foot: 2 };
// clothing rules (checked by tools/tests/bodies_mix_test.mjs): modest everyday wear. Skirts and dresses reach the knee or
// below (hem height above the ground, reference body), shorts only with the men's sports kit, every top has sleeves.
const SKIRT_Y = 0.97;
export const KNEE_Y = J.pelvis + J.hipY - J.thigh, SHORTS = ['football'];
export function hemHeight(look) { return look.skirt === 1 ? J.pelvis - 0.53 * SKIRT_Y : look.skirt === 2 ? null : look.dress ? J.pelvis - 0.53 : null; }
const HATKEY = [null, 'doppi', 'scarf', 'cap', 'police', 'helmet', 'scrubcap'];
export const LEVELS = ['hi', 'mid', 'lo'];

export class Bodies {
  // close: bodies nearer than this (metres) get the close-up model, at most maxClose of them;
  // near: then the medium model up to this distance, at most maxNear; the rest the light one (at most max)
  constructor(scene, { max = 300, maxNear = 48, near = 34, close = 11, maxClose = 16, shadow = true } = {}) {
    this.near = near; this.close = close; this.sets = [];
    const geos = LEVELS.map((lv) => buildParts(lv));                // (builds EYE_POS used by the shader)
    const mat = bodyMaterial(false), matD = bodyMaterial(true), matL = bodyMaterial(false, false), matLD = bodyMaterial(true, false), depth = depthMaterial();
    this.materials = [mat, matD, matL, matLD];                                   // (the world adds its sky occlusion to them: public/src/vehicles.js)
    for (const [li, n] of [[0, maxClose], [1, maxNear], [2, max]].map(([i, n]) => [i, Math.max(0, n)])) {
      // the medium set also carries the close-up bodies' shadow casters (cheaper shadows; the close-up meshes cast none)
      const geo = geos[li], set = { name: LEVELS[li], n, used: 0, m: {} }, extra = li === 1 ? Math.max(0, maxClose) : 0;
      for (const k in SEGS) {
        const g = geo[k], cap = Math.max(1, (n + extra) * SEGS[k]);
        for (const a of ATTR) g.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
        const m = new THREE.InstancedMesh(g, k === 'skirt' || k === 'coat' ? (li === 2 ? matLD : matD) : (li === 2 ? matL : mat), cap);
        m.customDepthMaterial = depth;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow && li !== 0; m.receiveShadow = true; m.count = 0; m.visible = false;
        m.name = 'body:' + k + ':' + LEVELS[li];
        scene.add(m); set.m[k] = m;
      }
      this.sets.push(set);
    }
    // triangles per body: worst case (every hat, hair, skirt and pack at once) and a typical one (trousers, short hair, no hat)
    this.tris = {}; this.typical = {};
    for (const s of this.sets) {
      let t = 0, ty = 0; for (const k in SEGS) { const n = s.m[k].geometry.index.count / 3; t += n * SEGS[k]; ty += n * (TYPICAL[k] || 0); }
      this.tris[s.name] = Math.round(t); this.typical[s.name] = Math.round(ty);
    }
    this._b = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this.M = Array.from({ length: 8 }, () => new THREE.Matrix4()); this._t = new THREE.Matrix4(); this._w = new THREE.Matrix4();
    this.cam = new THREE.Vector3(); this._P = newPose(); this._h = 0; this.shadow = shadow;
  }
  begin(cam) { if (cam) this.cam.copy(cam); for (const s of this.sets) { s.used = 0; for (const k in s.m) s.m[k].count = 0; } }
  end() {
    for (const s of this.sets) for (const k in s.m) {
      const m = s.m[k]; m.visible = m.count > 0; if (!m.count) continue;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true;
      for (const a of ATTR) { const at = m.geometry.attributes[a]; at.clearUpdateRanges(); at.addUpdateRange(0, m.count * 4); at.needsUpdate = true; }
    }
  }
  // kind: segment kind + 3 × body side (the shader draws seams, stripes and wounds from it)
  put(set, key, mat, look, kind = 0) {
    if (set === this.sets[0] && this.shadow) this.put(this.sets[1], key, mat, look, kind + 100);
    const m = set.m[key], i = m.count++;
    mat.toArray(m.instanceMatrix.array, i * 16);
    const g = m.geometry.attributes, a = look.a, o = i * 4;
    for (let j = 0; j < 3; j++) { const arr = g[ATTR[j]].array, s = j * 4; arr[o] = a[s]; arr[o + 1] = a[s + 1]; arr[o + 2] = a[s + 2]; arr[o + 3] = a[s + 3]; }
    g.iC.array[o + 2] = this._h; g.iC.array[o + 3] = kind;
  }
  // child = parent · translate(x, y, z) · rotate(euler)
  joint(out, parent, x, y, z, rx, ry, rz, order = 'XYZ') {
    this._e.set(rx, ry, rz, order); this._q.setFromEuler(this._e); this._v.set(x, y, z); this._s.set(1, 1, 1);
    this._t.compose(this._v, this._q, this._s); return out.multiplyMatrices(parent, this._t);
  }
  scaled(m, sx, sy, sz) { return this._w.copy(m).scale(this._v.set(sx, sy, sz)); }
  add(look, P0) {
    const d = Math.hypot(P0.x - this.cam.x, P0.y - this.cam.y, P0.z - this.cam.z), S = this.sets;
    const set = d < this.close && S[0].used < S[0].n ? S[0] : d < this.near && S[1].used < S[1].n ? S[1] : S[2];
    if (set.used >= set.n) return; set.used++;
    const P = this._P; for (const k in P0) P[k] = P0[k];
    // posture: the infected stoop, hang their arms inwards, carry one shoulder low, keep their knees soft
    const T = look.post || { hunch: 0, side: 0, twist: 0, head: 0, knee: 0, armIn: 0, drop: 0, fwd: 0 }, lying = Math.abs(P.pitch || 0) > 0.7;
    let hunch = T.hunch * (lying ? 0.25 : 1);
    if (!lying && look.z) {
      P.side += T.side; P.twist += T.twist; P.hz += T.head; P.hx -= hunch * 0.5;
      P.aLy += T.armIn; P.aRy -= T.armIn;
      const kb = (P.drop || 0) > 0.1 ? 0 : T.knee; P.kL += kb; P.kR += kb; P.lLx -= kb * 0.5; P.lRx -= kb * 0.5; P.fL -= kb * 0.5; P.fR -= kb * 0.5; P.drop = (P.drop || 0) + kb * kb * 0.25;
    }
    this._h = hunch;
    const [base, pel, tor, a, b, c, torU] = this.M, W = P.w || 1, fem = look.fem;
    const sc = (P.s || 1) * (fem ? 0.93 : 1);
    this._e.set(P.pitch, P.yaw, P.roll, 'YXZ'); this._q.setFromEuler(this._e); this._v.set(P.x, P.y, P.z); this._s.set(sc, sc, sc);
    base.compose(this._v, this._q, this._s);
    this.joint(pel, base, 0, J.pelvis - (P.drop || 0), 0, 0, 0, 0);
    this.put(set, 'pelvis', this.scaled(pel, W, 1, W), look);
    if (look.dress || look.coat) {                                  // skirts and coat tails swing with the legs
      this.joint(a, pel, 0, 0, 0, Math.min(0.25, Math.max(-0.35, (P.lLx + P.lRx) * 0.35)), 0, (P.lLz + P.lRz) * -0.3);
      if (look.dress) this.put(set, 'skirt', look.skirt === 1 ? this.scaled(a, 0.88 * W, SKIRT_Y, 0.8 * W) : look.skirt === 2 ? this.scaled(a, 0.96 * W, 0.5, 0.88 * W) : a, look);
      if (look.coat) this.put(set, 'coat', this.scaled(a, W, 1, W), look);
    }
    this.joint(tor, pel, 0, J.waist, 0, P.lean, P.twist, P.side, 'YXZ');
    this.put(set, 'torso', this.scaled(tor, W, 1, 0.94 + W * 0.06), look, K_TORSO * 3);
    // the upper back bent forward by `hunch` about BEND.y (the shader bends the torso mesh the same way)
    this._t.makeTranslation(0, BEND.y, 0); torU.multiplyMatrices(tor, this._t); this._t.makeRotationX(hunch); torU.multiply(this._t); this._t.makeTranslation(0, -BEND.y, 0); torU.multiply(this._t);
    if (look.pack) this.put(set, 'pack', this.scaled(torU, W, 1, 1), look);
    this.joint(a, torU, 0, J.neck, 0, P.hx, P.hy, P.hz, 'YXZ');
    this.put(set, 'head', a, look, K_HEAD * 3);
    if (look.hair && look.hat !== 2) this.put(set, look.hair === 3 ? 'hairF' : look.hair === 2 ? 'hairL' : 'hairS', a, look, K_HAIR * 3);
    if (look.hat) this.put(set, HATKEY[look.hat], a, look);
    if (look.gasmask) this.put(set, 'gasmask', a, look, K_HEAD * 3);
    const st = look.dress && !look.skirt ? 0.6 : 1;                                // a long dress: shorter steps
    for (const sd of [-1, 1]) {
      const L = sd < 0, dr = look.z && !lying && (T.drop < 0) === L ? -Math.abs(T.drop) : 0;
      this.joint(a, torU, sd * J.shX * W * (fem ? 0.88 : 1), J.shY + dr, look.z && !lying ? T.fwd : 0, L ? P.aLx : P.aRx, L ? P.aLy : P.aRy, L ? P.aLz : P.aRz);
      this.put(set, 'upper', a, look, K_UPPER * 3 + sd);
      this.joint(b, a, 0, -J.upper, 0, -(L ? P.eL : P.eR), 0, 0);
      this.put(set, 'fore', b, look, K_FORE * 3 + sd);
      this.joint(c, b, 0, -J.fore, 0, L ? P.wL : P.wR, 0, 0);
      this.put(set, L ? 'handL' : 'handR', c, look, K_HAND * 3 + sd);
      this.joint(a, pel, sd * J.hipX * W * (fem ? 1.1 : 1), J.hipY, 0, (L ? P.lLx : P.lRx) * (P.drop > 0.1 ? 1 : st), 0, L ? P.lLz : P.lRz);
      this.put(set, 'thigh', a, look, K_THIGH * 3 + sd);
      this.joint(b, a, 0, -J.thigh, 0, L ? P.kL : P.kR, 0, 0);
      this.put(set, 'shin', b, look, K_SHIN * 3 + sd);
      this.joint(c, b, 0, -J.shin, 0, L ? P.fL : P.fR, 0, 0);
      this.put(set, 'foot', c, look, K_FOOT * 3 + sd);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------- poses
// walking / running legs and arms. phase in radians (one stride = 2π), amt 0..1 (idle .. full stride), run 0..1
export function walk(P, phase, amt, run = 0) {
  const A = (0.42 + run * 0.25) * amt, sL = Math.sin(phase), sR = Math.sin(phase + Math.PI);
  const kn = (s, c) => (0.12 + Math.max(0, -c) * (0.75 + run * 0.7)) * amt + 0.04;
  P.lLx = sL * A; P.lRx = sR * A;
  P.kL = kn(sL, Math.cos(phase)); P.kR = kn(sR, Math.cos(phase + Math.PI));
  P.fL = -(P.lLx + P.kL) + sL * 0.22 * amt; P.fR = -(P.lRx + P.kR) + sR * 0.22 * amt;          // flat-ish foot: toe-off behind, heel-strike in front
  P.aLx = -sL * (0.35 + run * 0.5) * amt; P.aRx = -sR * (0.35 + run * 0.5) * amt;
  P.aLz = -0.08; P.aRz = 0.08; P.eL = 0.2 + run * 1.1 + Math.max(0, -P.aLx) * 0.4; P.eR = 0.2 + run * 1.1 + Math.max(0, -P.aRx) * 0.4;
  P.drop = Math.abs(Math.cos(phase)) * 0.025 * amt * (1 + run) - 0.012 * amt;
  P.lean = 0.04 + run * 0.22; P.twist = sL * 0.08 * amt;
}
// crouch: hips drop by d (m) with both knees bent so the feet stay flat on the ground
export function crouch(P, d) {
  const a = Math.acos(Math.min(1, Math.max(0.2, (J.thigh + J.shin - d) / (J.thigh + J.shin))));
  P.drop = d; P.lLx += -a; P.lRx += -a; P.kL += 2 * a; P.kR += 2 * a; P.fL += -a; P.fR += -a; P.lean += a * 0.55;
}

// ---------------------------------------------------------------- other players (shared by the game and body.html)
const PSKIN = [0xd9b08c, 0xc89a78, 0xb5835e, 0xe3c0a0, 0x9a6a4a, 0xc08a68], PPANTS = [0x2f3f5a, 0x3a3f48, 0x2a2a2e, 0x4a4436, 0x3c4a36], PHAIR = [0x16120e, 0x2a2018, 0x3a2a1c, 0x0c0c0c, 0x5a4630];
const PJACKET = [0x4a5a3a, 0x2f3f52, 0x6a3a2a, 0x5a5a5e, 0x8a6a3a, 0x2e4a4a, 0x7a2a2a, 0x3a3440];
const PPACK = [0x2a3a2a, 0x3a2a1e, 0x1e2a3a, 0x4a4a42, 0x6a4a1e];
// what each worn item (items.js ids) looks like: a top is an outfit (+ its sub-kind), trousers a colour, a head item a hat
// ([HATKEY index, colour or null for the body's own, colour when none]).
const WEAR_TORSO = { tshirt: ['tee'], hoodie: ['hoodie'], shirt: ['shirt'], tracktop: ['track'], sweater: ['sweater'], jacket: ['jacket'], coat: ['wintercoat'],
  labcoat: ['doctor', 'coat'], scrubs: ['doctor', 'scrubs'], hazmat: ['hazmat'], armyjacket: ['military'], hivis: ['builder'], uniform: ['guard'], apron: ['apron'],
  denim: ['denim'], puffer: ['puffer'], leather: ['leather'], vest: ['police'], policeshirt: ['police'], polo: ['polo'], longtee: ['longtee'], footballshirt: ['football'],
  flannel: ['flannel'], officeshirt: ['smart'], blouse: ['blouse'], officeblouse: ['smartF'], tunic: ['tunic'], cardigan: ['cardigan'], trench: ['trench'],
  workjacket: ['work'], firecoat: ['fire'], chefjacket: ['cook'], drivershirt: ['driver'], courierjacket: ['courier'], overalls: ['overalls'], dress: ['dress'] };
const WEAR_LEGS = { firepants: 0x23262c, jeans: 0x2f3f5a, trackpants: 0x26272e, trousers: 0x3a3f48, armypants: 0x5a5e44, workpants: 0x4a4436, skirt: 0x2a2c34 };
const WEAR_HEAD = { doppi: [1, 0x14140f], cap: [3, null], headscarf: [2, null], hardhat: [5, null, 0xd8b830], armyhelmet: [5, 0x4f5440], firehelmet: [5, null, 0xd8b020], helmet: [5, 0x1e1e22],
  beanie: [6, null], scrubcap: [6, null], chefcap: [6, 0xe8e8e4], policecap: [4, 0x2a3a52], respirator: [0, 0] };
const SUITS = new Set(['hazmat', 'scrubs', 'overalls', 'dress']);           // tops that are the trousers too
const SHOEK = { shoes: 1, sneakers: 2, boots: 3, kalish: 4 }, GLOVEK = { workgloves: 1, leathergloves: 2 };
const SCARFC = [0xa8322c, 0x2f6a8a, 0xd8c8a0, 0x6a3a7a, 0x2f7a52, 0xc88a2a];
const JEANS = [0x2f3f5a, 0x3a4c6a, 0x26344a, 0x48566a];
// dress a look (makeLook) in worn items w = { head, torso, legs, feet, hands, back, vest } (the top must be the look's outfit):
// the hat, respirator, gloves, shoes, bag, body armour, camouflage, skirt and the trousers' colour. Women's items only on a woman.
// o.hatCol: a cap's or knit hat's colour; o.pants: the trousers' colour (players: none means plain shorts).
export function applyWorn(look, w, { fem = 0, hatCol = 0x303030, player = false } = {}) {
  const A = look.a, fit = (id) => id && ITEMS[id] && (!ITEMS[id].fem || fem) ? id : undefined;
  const head = fit(w.head), legs = fit(w.legs), torso = w.torso, suit = SUITS.has(torso);
  let fl = A[8] & ~(F_SCARF | F_PACK | F_CAMOT | F_CAMOL | F_SKIRT | 3 * F_GLOVE1 | 7 * F_SHOE1 | F_SHORTS);
  const H = WEAR_HEAD[head];
  if (H && H[0]) { const own = look.hat === H[0] ? A[4] : null; look.hat = H[0]; A[4] = H[1] ?? own ?? (H[0] === 2 ? SCARFC[Math.floor(A[6] * 6) % 6] : H[0] === 6 && torso === 'scrubs' ? A[1] : H[0] === 6 ? _mix(A[1], 0x202024, 0.55) : H[0] === 3 && look.outfit === 'military' ? 0x5a5e44 : H[2] ?? hatCol); }
  else if (torso !== 'hazmat') look.hat = 0;                                // (a protective suit keeps its hood)
  if (look.hat === 2) fl |= F_SCARF;
  look.gasmask = head === 'respirator';
  const vest = w.vest === 'vest' || torso === 'vest';                      // body armour: over a police shirt, or a plate carrier on a soldier
  if (look.outfit === 'police' || look.outfit === 'military') { A[9] = vest ? A[9] | bit('vest') : A[9] & ~bit('vest'); if (vest && look.outfit === 'police') A[5] = 0x1c2230; }
  if (torso === 'armyjacket') fl |= F_CAMOT;
  if (!suit) {
    if (legs) A[2] = player ? WEAR_LEGS[legs] ?? 0x3a3f48 : legs === 'jeans' ? JEANS[Math.floor(A[6] * 4) % 4] : legs === 'workpants' || legs === 'armypants' ? WEAR_LEGS[legs] : A[2];
    else if (player) { A[2] = 0x161618; fl |= F_SHORTS; }                    // never naked: plain black shorts
    if (legs === 'armypants') fl |= F_CAMOL;
  }
  if (legs === 'skirt' && !suit) { look.dress = true; look.skirt = 0; fl |= F_SKIRT; }   // a long skirt in the trousers' colour
  else if (look.outfit === 'tunic') { look.dress = true; look.skirt = 2; }
  else if (torso !== 'dress' && !(fl & F_DRESS)) { look.dress = false; look.skirt = 0; }
  if (SHOEK[w.feet]) fl += SHOEK[w.feet] * F_SHOE1;
  if (GLOVEK[w.hands]) fl += GLOVEK[w.hands] * F_GLOVE1;
  look.pack = !!w.back; if (w.back) fl |= F_PACK;
  A[8] = fl;
  return look;
}
// an infected's clothes from its server variant (items.js ZOMBIE_VARIANTS): the first top, trousers and shoes always; a hat,
// gloves, a bag or a vest when the roll gives it — the same roll as server/game/zombievar.go VariantDrops (from the look number),
// so a zombie drawn with a cap drops a cap
export function variantWorn(V, lookNo, fem) {
  const w = {};
  for (const { id, got } of variantRoll(V, lookNo, fem)) {
    const d = ITEMS[id], s = id === 'vest' ? 'vest' : d && d.slot;      // (body armour goes over the top)
    if (!s || w[s]) continue;
    if (s === 'torso' || s === 'legs' || s === 'feet' || got) w[s] = id;
  }
  return w;
}
// an infected in its server variant: colours from the caller (o: skin, shirt, pants, hair, hatCol, seed, gore), clothes by variantWorn
export function variantLook(V, lookNo, fem, o) {
  const w = variantWorn(V, lookNo, fem), h = (k) => (Math.imul(o.seed + Math.imul(k, 0x9e3779b9), 2654435761) >>> 24) / 255;
  let flags = 0;
  if (w.head === 'headscarf' || o.seed % 3) flags |= F_LONG;
  if (V.dress) flags |= F_DRESS | F_LONG;
  if (!fem && !w.head && h(19) < 0.12) flags |= F_BALD;
  const look = makeLook({ ...o, hat: 0, hatCol: 0, flags, fem, outfit: OUTFITS.indexOf(V.outfit), sub: V.sub });
  look.worn = w;
  return applyWorn(look, w, { fem, hatCol: o.hatCol });
}
// a player's look: face, skin and hair from the account id (the same on every screen); with `wear` (the server's "pwear":
// head,torso,legs,feet,hands,back item ids) the clothes are what they wear, otherwise clothes picked from the id.
// fem: a woman (every character is a man for now; women's items are only drawn on a woman)
export function playerLook(id, wear, fem = 0) {
  const r = mulberry32((id * 2654435761) >>> 0), pick = (a) => a[Math.floor(r() * a.length)];
  const skin = pick(PSKIN), shirt = pick(PJACKET), pants = pick(PPANTS), hair = pick(PHAIR), pack = pick(PPACK), hr = r(), seed = Math.floor(r() * 1e9);
  if (wear === undefined) return makeLook({ skin, shirt, pants, hair, hat: hr < 0.3 ? 3 : 0, hatCol: hr < 0.3 ? pack : 0x14140f, seed, gore: 0, flags: F_LONG | F_PLAYER, fem });
  let [head, torso, legs, feet, hands, back] = wear.split(',');
  if (torso && ITEMS[torso] && ITEMS[torso].fem && !fem) torso = '';      // women's clothes only on a woman
  const T = WEAR_TORSO[torso], WHITE = 0xeeeeea;
  // never naked: with nothing on the torso a plain white t-shirt
  const look = makeLook({ skin, shirt: T ? shirt : WHITE, alt: T ? undefined : WHITE, pants, hair, seed, gore: 0, flags: F_LONG | F_PLAYER, fem,
    outfit: OUTFITS.indexOf(T ? T[0] : 'tee'), sub: T && T[1] });
  if (!T) look.a[9] = (look.a[9] & ~0xffff) | bit('short');                // a plain tee: short sleeves, tucked in, no belt
  return applyWorn(look, { head, torso: T ? torso : '', legs, feet, hands, back }, { fem, hatCol: pack, player: true });
}
// a player's pose from what the server sends: sp ground speed (m/s), ph walk phase, fl flags (1 crouch, 2 torch, 8 dead), pitch of the view
// P must already hold x, y, z, yaw with the other fields zeroed
export function playerPose(P, sp, ph, fl, pitch) {
  P.s = 1; P.w = 1;
  if (fl & 8) { P.pitch = -1.45; P.y += 0.13; P.aLz = -0.6; P.aRz = 0.9; P.eL = 0.4; P.lLz = -0.2; P.lRz = 0.15; P.kL = 0.3; P.hy = 0.5; return; }
  walk(P, ph, Math.min(1, sp / 1.1), Math.min(1, Math.max(0, (sp - 2.6) / 2)));
  if (fl & 1) { crouch(P, 0.34); P.aLx -= 0.3; P.aRx -= 0.3; }
  P.hx = -Math.max(-0.7, Math.min(0.7, pitch || 0)) * 0.6;
  if (fl & 2) { P.aRx = -1.2; P.eR = 0.6; P.aRz = 0.15; }                   // holding a torch up
}
