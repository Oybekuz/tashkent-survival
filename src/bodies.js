// Human bodies — the infected and other players. Each body is a chain of rigid, smoothly shaped segments (pelvis, torso with
// neck, head with face, upper arm, forearm, hand with fingers, thigh, shin, shoe) joined at the hips, waist, neck, shoulders,
// elbows, wrists, knees and ankles. Every segment type is one instanced mesh, so all bodies on screen cost one draw per
// segment type. Two levels of detail: full detail near the camera, a light version farther away.
// Colours come per body (skin, clothes, hair, hat); seams, blood, grime and the patterns (doppi embroidery, atlas silk)
// are drawn in the shader from the segment-local position, so no textures are needed.
import * as THREE from 'three';
import { mulberry32 } from './util.js';

// vertex regions
const SKIN = 0, SHIRT = 1, PANTS = 2, HAIR = 3, SHOE = 4, SOLE = 5, HAT = 6, EYE = 7, PUPIL = 8, MOUTH = 9, TEETH = 10,
  BELT = 11, SLEEVE = 12, LIP = 13, DRESS = 14, DOPPI = 15, PACK = 16, VISOR = 17, BADGE = 18, BUCKLE = 19, BROW = 20;
// look flags
export const F_LONG = 1, F_DRESS = 2, F_PLAYER = 4, F_POLICE = 8, F_BALD = 16;
export const HATS = ['', 'doppi', 'scarf', 'cap', 'police'];

// ---------------------------------------------------------------------------------------------------------- geometry
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gs = (d2) => Math.exp(-d2);
const Y = (y, rx, rz, z = 0, sq = 2, x = 0) => ({ c: [x, y, z], u: [1, 0, 0], v: [0, 0, 1], a: rx, b: rz, sq });
const Zr = (z, rx, ry, cy, sq = 2) => ({ c: [0, cy, z], u: [1, 0, 0], v: [0, 1, 0], a: rx, b: ry, sq });

// rings → closed surface (caps at both ends unless o.open0 / o.open1), outward-facing whatever the ring order
function loft(rings, n, fn, o = {}) {
  const p = [], r = [], idx = [], L = rings.length;
  const put = (q, k, t) => { const g = fn ? fn(q, k, t) : SKIN; p.push(q[0], q[1], q[2]); r.push(typeof g === 'number' ? g : SKIN); };
  for (let k = 0; k < L; k++) {
    const R = rings[k], e = 2 / (R.sq || 2);
    for (let j = 0; j < n; j++) {
      const t = j / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const cx = Math.sign(c) * Math.abs(c) ** e * R.a, cy = Math.sign(s) * Math.abs(s) ** e * R.b;
      put([R.c[0] + R.u[0] * cx + R.v[0] * cy, R.c[1] + R.u[1] * cx + R.v[1] * cy, R.c[2] + R.u[2] * cx + R.v[2] * cy], k, t);
    }
  }
  for (let k = 0; k < L - 1; k++) for (let j = 0; j < n; j++) {
    const a = k * n + j, b = k * n + (j + 1) % n, c = a + n, d = b + n;
    idx.push(a, c, b, b, c, d);
  }
  const side = idx.length;
  if (!o.open0) { const c0 = p.length / 3; put((o.cap0 || rings[0].c).slice(), -1, 0); for (let j = 0; j < n; j++) idx.push(c0, j, (j + 1) % n); }
  if (!o.open1) { const c1 = p.length / 3, B = (L - 1) * n; put((o.cap1 || rings[L - 1].c).slice(), L, 0); for (let j = 0; j < n; j++) idx.push(c1, B + (j + 1) % n, B + j); }
  // orientation: side faces must point away from their ring's centre (measured on the final, deformed points)
  const cen = [];
  for (let k = 0; k < L; k++) { let x = 0, y = 0, z = 0; for (let j = 0; j < n; j++) { const o = (k * n + j) * 3; x += p[o]; y += p[o + 1]; z += p[o + 2]; } cen.push([x / n, y / n, z / n]); }
  let s = 0;
  for (let i = 0; i < side; i += 3) {
    const A = idx[i] * 3, Bq = idx[i + 1] * 3, C = idx[i + 2] * 3, k = Math.floor(idx[i] / n), cc = cen[k];
    const ux = p[Bq] - p[A], uy = p[Bq + 1] - p[A + 1], uz = p[Bq + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    s += nx * (p[A] - cc[0]) + ny * (p[A + 1] - cc[1]) + nz * (p[A + 2] - cc[2]);
  }
  if (s < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  if (r.includes(-1)) {                                           // region -1: cut these vertices out (holes, e.g. the face in a headscarf)
    const keep = []; for (let i = 0; i < idx.length; i += 3) if (r[idx[i]] >= 0 && r[idx[i + 1]] >= 0 && r[idx[i + 2]] >= 0) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    for (let i = 0; i < r.length; i++) if (r[i] < 0) r[i] = o.cutReg ?? SKIN;
    return { p, r, idx: keep };
  }
  return { p, r, idx };
}
// a tube along points (radius per point); frames keep `side` as the second axis (for fingers curling in a plane)
function tube(pts, rad, n, side, reg = SKIN) {
  const rings = pts.map((q, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), v = new THREE.Vector3(...side), u = new THREE.Vector3().crossVectors(v, t).normalize();
    v.crossVectors(t, u).normalize();
    return { c: q, u: u.toArray(), v: v.toArray(), a: rad[i], b: rad[i], sq: 2 };
  });
  const last = pts[pts.length - 1], prev = pts[pts.length - 2], d = Math.hypot(last[0] - prev[0], last[1] - prev[1], last[2] - prev[2]) || 1, e = rad[rad.length - 1] * 0.9;
  const tip = last.map((x, i) => x + (last[i] - prev[i]) / d * e);
  return loft(rings, n, () => reg, { cap1: tip });
}
function mirrorX(P) {
  const p = P.p.slice(); for (let i = 0; i < p.length; i += 3) p[i] = -p[i];
  const idx = P.idx.slice(); for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  return { p, r: P.r.slice(), idx };
}
// pieces → one geometry; normals are smooth within a piece and hard between pieces; `bias` gives where blood gathers
function build(pieces, bias) {
  const pos = [], nor = [], reg = [], bld = [], idx = []; let off = 0;
  for (const P of pieces) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P.p, 3)); g.setIndex(P.idx); g.computeVertexNormals();
    const N = g.attributes.normal.array;
    for (let i = 0; i < P.p.length; i++) { pos.push(P.p[i]); nor.push(N[i]); }
    for (let i = 0; i < P.r.length; i++) { reg.push(P.r[i]); bld.push(bias ? bias(P.p[i * 3], P.p[i * 3 + 1], P.p[i * 3 + 2], P.r[i]) : 0); }
    for (const i of P.idx) idx.push(i + off);
    off += P.p.length / 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('reg', new THREE.Float32BufferAttribute(reg, 1)); g.setAttribute('bld', new THREE.Float32BufferAttribute(bld, 1));
  g.setIndex(idx);
  return g;
}

// The reference body is 1.75 m tall, standing on y = 0, facing +z. Joints (metres):
//   pelvis origin y 0.95; waist (torso origin) +0.05 above it; neck top (head origin) 0.55 above the waist;
//   shoulders ±0.19, 0.42 above the waist; hips ±0.10, 0.07 below the pelvis origin;
//   upper arm 0.29, forearm 0.255, thigh 0.42, shin 0.38 (ankle 0.08 above the ground).
export const J = { pelvis: 0.95, waist: 0.05, neck: 0.53, shX: 0.178, shY: 0.405, hipX: 0.10, hipY: -0.07, upper: 0.29, fore: 0.255, thigh: 0.42, shin: 0.38 };

const HEAD_C = [0, 0.09, 0.012], HS = [0.096, 0.118, 0.108];
// unit-sphere point → head surface; returns the region (mutates q)
function headShape(q, shell = 0) {
  const [x, y, z] = q;
  let reg = SKIN;
  const hairY = -0.42 + 0.92 * sm(-0.55, 0.85, z) + 0.08 * Math.abs(x) * (z > 0.3 ? 1 : 0);
  if (y > hairY && !(Math.abs(x) > 0.86 && y < 0.25 && z > -0.45)) reg = HAIR;
  // brows, mouth, lips
  for (const s of [-1, 1]) if (z > 0.6 && Math.abs(x - s * 0.36) < 0.2 && y > 0.25 && y < 0.36) reg = BROW;
  const mx = x / 0.3, my = (y + 0.44) / 0.085;
  if (z > 0.55 && mx * mx + my * my < 1) reg = MOUTH; else if (z > 0.55 && mx * mx * 0.8 + my * my * 0.45 < 1) reg = LIP;
  let X = x * HS[0], Yy = y * HS[1], Z = z * HS[2];
  const jw = sm(-0.05, -0.9, y);                                  // jaw: narrower towards the chin
  X *= 1 - 0.27 * jw; if (z < 0.2) Z *= 1 - 0.5 * jw * sm(0.2, -0.6, z);
  if (z > 0) Z += 0.012 * jw * z * sm(-0.5, -0.85, y);            // chin forward
  if (z < 0 && y > -0.25) Z *= 1.07;                              // back of the skull
  if (Math.abs(y) < 0.4) X *= 0.96;                               // flatter temples
  let out = 0;
  for (const s of [-1, 1]) {
    out -= 0.009 * z * gs(((x - s * 0.36) / 0.19) ** 2 + ((y - 0.11) / 0.13) ** 2) * (z > 0.4 ? 1 : 0);   // eye sockets
    out += 0.005 * gs(((x - s * 0.62) / 0.2) ** 2 + ((y + 0.06) / 0.14) ** 2) * (z > 0 ? 1 : 0);          // cheekbones
  }
  out += 0.007 * gs(((y - 0.3) / 0.08) ** 2) * sm(0.55, 0.8, z) * (1 - x * x);                            // brow ridge
  if (reg === MOUTH) out -= 0.009;
  if (reg === HAIR || reg === BROW) out += reg === HAIR ? 0.006 : 0.002;
  const l = Math.hypot(X, Yy, Z) || 1, k = (l + out + shell) / l;
  q[0] = HEAD_C[0] + X * k; q[1] = HEAD_C[1] + Yy * k; q[2] = HEAD_C[2] + Z * k;
  return reg;
}
function sphereRings(nh, ry = 1) { const R = []; for (let k = 1; k < nh; k++) { const t = k / nh * Math.PI; R.push(Y(Math.cos(t) * ry, Math.sin(t), Math.sin(t))); } return R; }

function parts(hi) {
  const N = hi ? 14 : 6, NT = hi ? 24 : 8;
  const out = {};
  // ---- torso (waist → neck top)
  const tr = [[-0.05, .150, .100, 0], [0.02, .152, .102, 0], [0.10, .158, .106, .002], [0.18, .168, .112, .006], [0.26, .180, .119, .010], [0.33, .190, .121, .010],
    [0.39, .192, .114, .004], [0.43, .182, .104, 0], [0.46, .150, .092, -.005], [0.474, .108, .08, -.004], [0.485, .082, .072, -.004], [0.497, .07, .066, 0], [0.505, .066, .063, 0], [0.54, .06, .06, .004], [0.57, .052, .053, .006]]
    .filter((r, i) => hi || i % 2 === 0 || i >= 9).map(([y, rx, rz, z]) => Y(y, rx, rz, z, y < 0.46 ? 2.6 : 2));   // 0.474..0.497: the shirt collar
  const torso = loft(tr, NT, (q) => {
    const [x, y, z] = q, ax = Math.abs(x);
    if (hi) {
      if (z > 0) q[2] += 0.011 * gs(((ax - 0.075) / 0.06) ** 2 + ((y - 0.33) / 0.05) ** 2);            // chest
      else { q[2] -= 0.007 * gs(((ax - 0.08) / 0.05) ** 2 + ((y - 0.35) / 0.06) ** 2); q[2] += 0.004 * gs((x / 0.02) ** 2) * (y < 0.44 ? 1 : 0); }   // shoulder blades, spine
    }
    if (y > 0.468 && y < 0.5) { const k = 1 + 0.07 * sm(0.468, 0.485, y) * sm(0.5, 0.49, y); q[0] *= k; q[2] = (q[2] - 0.0) * k; }   // collar
    if (y > 0.499) return SKIN;
    return SHIRT;
  }, { cap1: [0, 0.575, 0.006] });
  const tp = [torso];
  out.torso = build(tp, (x, y, z) => (z > 0 && y > 0.22 ? 0.8 * sm(0.22, 0.4, y) : 0));
  // ---- pelvis
  const pr = [[0.075, .148, .100], [0.062, .160, .107], [0.03, .163, .109], [0.0, .166, .112], [-0.04, .170, .116], [-0.08, .160, .114], [-0.11, .13, .10], [-0.13, .085, .08], [-0.14, .04, .04]]
    .filter((r, i) => hi || i % 2 === 0).map(([y, rx, rz]) => Y(y, rx, rz, 0, 2.4));
  const pel = [loft(pr, NT, (q) => (q[1] > 0.028 && q[1] < 0.066 ? BELT : PANTS), { cap1: [0, -0.143, 0] })];
  if (hi) pel.push(loft([Zr(0.104, .024, .016, 0.047, 6), Zr(0.117, .024, .016, 0.047, 6)], 12, () => BUCKLE));
  out.pelvis = build(pel);
  // ---- skirt of a dress (hangs from the pelvis)
  out.skirt = build([loft([[0.08, .158, .108], [0.06, .172, .118], [0.0, .182, .126], [-0.1, .196, .152], [-0.25, .22, .19], [-0.4, .26, .25], [-0.53, .28, .275]].map(([y, rx, rz]) => Y(y, rx, rz)), NT, () => DRESS, { open1: true })]);
  // ---- head
  const hp = [loft(sphereRings(hi ? 22 : 8), hi ? 30 : 10, (q) => headShape(q), { cap0: [0, 1, 0], cap1: [0, -1, 0] })];
  hp.push(loft([[0.024, .007, .006, .101], [0.0, .009, .011, .105], [-0.022, .013, .015, .108], [-0.036, .014, .014, .106], [-0.044, .011, .01, .1]].map(([y, rx, rz, z]) => Y(y + HEAD_C[1], rx, rz, z + HEAD_C[2])), hi ? 10 : 5, () => SKIN));  // nose
  for (const s of [-1, 1]) {
    hp.push(loft([[0.032, .004, .008], [0.02, .007, .017], [-0.005, .008, .02], [-0.025, .006, .014], [-0.035, .003, .006]].map(([y, rx, rz]) => Y(y + HEAD_C[1], rx, rz, -0.008 + HEAD_C[2], 2, s * 0.094)), hi ? 10 : 4, () => SKIN));   // ears
    if (hi) {
      const e = loft(sphereRings(8, 0.0115).map((R) => ({ ...R, a: R.a * 0.0115, b: R.b * 0.0115 })), 12, (q, k, t) => (q[2] > 0.0075 ? PUPIL : EYE), { cap0: [0, 0.0115, 0], cap1: [0, -0.0115, 0] });
      for (let i = 0; i < e.p.length; i += 3) { e.p[i] += s * 0.033; e.p[i + 1] += HEAD_C[1] + 0.012; e.p[i + 2] += 0.084 + HEAD_C[2]; }
      hp.push(e);
    }
  }
  if (hi) hp.push(loft([Zr(0.08, .022, .005, HEAD_C[1] - 0.046, 3), Zr(0.096, .02, .005, HEAD_C[1] - 0.046, 3)], 10, () => TEETH));
  out.head = build(hp, (x, y, z, r) => (r === MOUTH || r === LIP || r === TEETH ? 1 : y < HEAD_C[1] - 0.05 && z > 0.03 ? 0.7 : 0));
  // ---- hats (head frame)
  out.doppi = build([loft([Y(0.146, .101, .110, .012, 5), Y(0.17, .1, .108, .012, 5), Y(0.2, .094, .101, .012, 5), Y(0.218, .085, .092, .012, 5), Y(0.226, .06, .066, .012, 4)], hi ? 28 : 8, () => DOPPI, { cap1: [0, 0.228, 0.012] })]);
  const scarf = loft(sphereRings(hi ? 18 : 8), hi ? 26 : 10, (q) => {
    const [x, y, z] = q; headShape(q, 0.013 + 0.006 * sm(0.3, -0.5, z));
    if (y < -0.3 && z < 0.5) { q[1] -= 0.075 * sm(-0.3, -1, y); q[2] -= 0.025 * sm(-0.3, -1, y); }   // drape over the nape
    return z > 0.05 && (x / 0.7) ** 2 + ((y + 0.02) / 0.74) ** 2 < 1 ? -1 : HAT;                        // the face stays open
  }, { cap0: [0, 1, 0], cap1: [0, -1, 0], cutReg: HAT });
  const sc = [scarf]; if (hi) sc.push(loft([Y(0.02, .02, .016, -0.115), Y(0.0, .03, .024, -0.12), Y(-0.03, .022, .018, -0.115)], 10, () => HAT));   // knot
  out.scarf = build(sc);
  const crown = loft([Y(0.128, .104, .116, .014), Y(0.16, .104, .115, .012), Y(0.2, .094, .103, .008), Y(0.225, .07, .078, .006), Y(0.238, .035, .04, .006)], hi ? 24 : 8, () => HAT, { cap1: [0, 0.241, 0.006] });
  out.cap = build([crown, loft([Zr(0.105, .085, .006, 0.142), Zr(0.14, .08, .006, 0.137), Zr(0.175, .066, .005, 0.128), Zr(0.19, .045, .004, 0.124)], hi ? 16 : 6, () => VISOR)]);
  out.police = build([
    loft([Y(0.128, .103, .115, .012), Y(0.175, .104, .116, .012)], hi ? 24 : 8, (q) => (q[2] > 0.1 && Math.abs(q[0]) < 0.018 ? BADGE : HAT)),
    loft([Y(0.17, .1, .11, .015), Y(0.195, .125, .138, .022), Y(0.215, .128, .14, .024), Y(0.222, .1, .11, .024)], hi ? 24 : 8, () => HAT),
    loft([Zr(0.1, .09, .006, 0.138), Zr(0.15, .08, .006, 0.128), Zr(0.18, .055, .004, 0.121)], hi ? 16 : 6, () => VISOR)]);
  // ---- arms
  out.upper = build([loft([[0.035, .026, .028], [0.022, .043, .046], [0, .052, .054], [-0.05, .052, .053], [-0.12, .048, .049], [-0.2, .045, .046], [-0.26, .042, .044], [-0.29, .04, .042], [-0.31, .03, .032]]
    .filter((r, i) => hi || i !== 3 && i !== 6).map(([y, rx, rz]) => Y(y, rx, rz)), N, (q) => (q[1] < -0.12 ? SLEEVE : SHIRT), { cap0: [0, 0.04, 0], cap1: [0, -0.315, 0] })]);
  out.fore = build([loft([[0.025, .032, .034], [0, .043, .045], [-0.06, .045, .042], [-0.12, .04, .036], [-0.19, .032, .028], [-0.205, .033, .029], [-0.24, .028, .023], [-0.255, .026, .022]]
    .filter((r, i) => hi || i !== 2 && i !== 5).map(([y, rx, rz]) => Y(y, rx, rz)), N, (q) => (q[1] > -0.2 ? SLEEVE : SKIN), { cap0: [0, 0.03, 0], cap1: [0, -0.265, 0] })],
  (x, y) => (y < -0.15 ? 0.6 : 0));
  // right hand (palm towards -x, thumb forward); the left one is its mirror
  const hand = [loft((hi ? [[0.01, .018, .026], [-0.02, .019, .034], [-0.05, .018, .04], [-0.08, .016, .041], [-0.092, .013, .036]] : [[0.01, .018, .026], [-0.05, .018, .04], [-0.12, .014, .036], [-0.16, .009, .024]])
    .map(([y, rx, rz]) => Y(y, rx, rz)), hi ? 12 : 6, () => SKIN, { cap1: hi ? [0, -0.096, 0] : [-0.004, -0.165, 0] })];
  const finger = (zo, len, r, curl, n) => {
    const pts = [[0, -0.078, zo]], seg = [0.45, 0.32, 0.23]; let a = 0, x = 0, y = -0.078;
    for (const f of seg) { a += curl / 3; const l = len * f; x -= Math.sin(a) * l; y -= Math.cos(a) * l; pts.push([x, y, zo]); }
    return tube(pts, [r, r * 0.95, r * 0.88, r * 0.78], n, [0, 0, 1]);
  };
  if (hi) [[0.027, 0.072, .0085], [0.009, 0.08, .0088], [-0.009, 0.075, .0083], [-0.026, 0.06, .0072]].forEach(([zo, l, r], i) => hand.push(finger(zo, l, r, 0.75 + i * 0.12, 7)));
  hand.push(tube([[-0.004, -0.012, 0.026], [-0.014, -0.035, 0.042], [-0.022, -0.055, 0.05], [-0.028, -0.07, 0.052]], [0.011, 0.01, 0.009, 0.008], hi ? 7 : 4, [1, 0, 0]));
  out.handR = build(hand, () => 0.8);
  out.handL = build(hand.map(mirrorX), () => 0.8);
  // ---- legs
  out.thigh = build([loft([[0.04, .07, .075], [0, .088, .09], [-0.06, .088, .088], [-0.16, .08, .082], [-0.28, .068, .07], [-0.38, .058, .06], [-0.43, .052, .054], [-0.46, .04, .042]]
    .filter((r, i) => hi || i % 2 === 1 || i === 7).map(([y, rx, rz]) => Y(y, rx, rz)), N, () => PANTS, { cap0: [0, 0.05, 0], cap1: [0, -0.47, 0] })]);
  out.shin = build([loft([[0.03, .045, .047, 0], [0, .054, .056, 0], [-0.06, .052, .058, -0.004], [-0.14, .05, .06, -0.008], [-0.24, .043, .048, -0.004], [-0.33, .038, .04, 0], [-0.36, .041, .043, 0], [-0.385, .04, .042, 0]]
    .filter((r, i) => hi || i % 2 === 1 || i === 7).map(([y, rx, rz, z]) => Y(y, rx, rz, z)), N, () => PANTS, { cap0: [0, 0.035, 0], cap1: [0, -0.39, 0] })], (x, y) => (y < -0.3 ? 0.5 : 0));
  out.foot = build([loft([[-0.075, .028, .03, -0.045], [-0.065, .038, .045, -0.035], [-0.04, .043, .055, -0.025], [0.0, .045, .06, -0.02], [0.05, .048, .045, -0.035], [0.10, .049, .035, -0.045], [0.15, .045, .027, -0.052], [0.185, .035, .022, -0.056], [0.2, .02, .015, -0.058]]
    .filter((r, i) => hi || i % 2 === 0).map(([z, rx, ry, cy]) => Zr(z, rx, ry, cy, 2.8)), hi ? 14 : 6, (q) => (q[1] < -0.068 ? SOLE : SHOE), { cap1: [0, -0.058, 0.204] })]);
  // ---- backpack (players; torso frame)
  out.pack = build([loft([Y(0.12, .1, .05, -0.17, 4), Y(0.14, .13, .068, -0.175, 4), Y(0.36, .13, .072, -0.178, 4), Y(0.4, .115, .06, -0.172, 4)], hi ? 20 : 8, (q) => PACK, { cap0: [0, 0.115, -0.17], cap1: [0, 0.41, -0.172] }),
    ...(hi ? [loft([Y(0.16, .095, .02, -0.25, 4), Y(0.28, .095, .022, -0.252, 4)], 14, () => VISOR)] : [])]);
  return out;
}

// ---------------------------------------------------------------------------------------------------------- material
const VERT_HEAD = /* glsl */`
attribute float reg; attribute float bld;
attribute vec4 iSkin; attribute vec4 iShirt; attribute vec4 iPants; attribute vec4 iHair; attribute vec4 iHat;
varying vec3 vCol; varying vec3 vAlt; varying vec3 vLoc; varying vec4 vInfo; flat varying int vReg;
`;
const VERT_BODY = /* glsl */`
vLoc = position; vReg = int(reg + 0.5); vInfo = vec4(iSkin.w, iShirt.w, iPants.w, bld); vAlt = iHat.rgb;
float zb = step(0.01, iShirt.w), fl = iPants.w, longS = mod(fl, 2.0);
vec3 c = iSkin.rgb;
if (vReg == 1) c = iShirt.rgb;
else if (vReg == 2) c = iPants.rgb;
else if (vReg == 3) c = iHair.rgb;
else if (vReg == 20) c = mix(iHair.rgb, iSkin.rgb * 0.45, 0.25);
else if (vReg == 4) c = vec3(0.022, 0.018, 0.015) * (1.0 + floor(fract(iSkin.w * 13.7) * 3.0) * 1.6);
else if (vReg == 5) c = vec3(0.018);
else if (vReg == 6 || vReg == 15) c = iHat.rgb;
else if (vReg == 17) c = iHat.rgb * 0.45;
else if (vReg == 7) c = mix(vec3(0.82, 0.8, 0.76), vec3(0.52, 0.5, 0.34), zb);
else if (vReg == 8) c = mix(vec3(0.03, 0.02, 0.015), vec3(0.5, 0.52, 0.44), zb);
else if (vReg == 9) c = mix(iSkin.rgb * vec3(0.7, 0.42, 0.4), vec3(0.05, 0.008, 0.006), zb);
else if (vReg == 10) c = mix(iSkin.rgb * vec3(0.7, 0.42, 0.4), vec3(0.42, 0.38, 0.24), zb);
else if (vReg == 13) c = iSkin.rgb * mix(vec3(0.85, 0.6, 0.58), vec3(0.55, 0.45, 0.48), zb);
else if (vReg == 11) c = vec3(0.025, 0.015, 0.01);
else if (vReg == 19) c = vec3(0.45, 0.42, 0.34);
else if (vReg == 18) c = vec3(0.6, 0.45, 0.1);
else if (vReg == 12) c = longS > 0.5 ? iShirt.rgb : iSkin.rgb;
else if (vReg == 14) c = iShirt.rgb;
else if (vReg == 16) c = iHat.rgb;
vCol = c;
`;
const FRAG_HEAD = /* glsl */`
varying vec3 vCol; varying vec3 vAlt; varying vec3 vLoc; varying vec4 vInfo; flat varying int vReg;
float bHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float bNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bHash(i), bHash(i + vec3(1, 0, 0)), f.x), mix(bHash(i + vec3(0, 1, 0)), bHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bHash(i + vec3(0, 0, 1)), bHash(i + vec3(1, 0, 1)), f.x), mix(bHash(i + vec3(0, 1, 1)), bHash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
vec3 bodyColour() {
  vec3 c = vCol; int r = vReg; float seed = vInfo.x, gore = vInfo.y, fl = vInfo.z;
  bool longS = mod(fl, 2.0) > 0.5, dress = mod(floor(fl / 2.0), 2.0) > 0.5, player = mod(floor(fl / 4.0), 2.0) > 0.5;
  vec3 L = vLoc;
  if (r == 15) {                                                           // doppi: black with white pepper motifs and a stitched band
    float a = atan(L.x, L.z - 0.012), u = fract(a / 1.5708 + 0.5) - 0.5, v = (L.y - 0.146) / 0.072;
    vec2 q = vec2(u * 3.2, v * 2.2 - 1.05); q.x += q.y * q.y * 0.45 - 0.05;
    float d = length(vec2(q.x, q.y * 0.5));
    float w = smoothstep(0.46, 0.40, d);
    w = max(w, step(v, 0.11) * step(0.5, fract(a * 9.0)) * 0.9);
    if (L.y > 0.215) w = max(w, step(0.86, fract(length(L.xz) * 60.0)) * 0.8);
    c = mix(c, vec3(0.8, 0.78, 0.72), clamp(w, 0.0, 1.0));
  }
  if (dress && fract(seed * 7.31) < 0.25 && (r == 14 || r == 1 || (r == 12 && longS))) {   // patterned silk (some dresses): feathered zig-zag bands
    float a = atan(L.z, L.x), u = a * 4.5 + sin(L.y * 30.0 + a * 3.0) * 0.35 + (bNoise(vec3(L.y * 95.0, a * 6.0, seed * 50.0)) - 0.5) * 0.18;
    float k = mod(floor(u), 3.0), f = fract(u);
    vec3 base = k < 0.5 ? c : k < 1.5 ? mix(c, vAlt, 0.7) : c * 0.55;
    c = mix(mix(c, vec3(0.7, 0.66, 0.58), 0.6), base, smoothstep(0.0, 0.1, f) * smoothstep(1.0, 0.9, f));
  }
  if (r == 1 && !dress) {
    if (L.z > 0.085 && abs(L.x) < 0.005 && L.y < 0.47) c *= 0.72;                                        // button placket
    if (player && abs(abs(L.x) - 0.088) < 0.016 && L.y > 0.12 && L.y < 0.5) c = vAlt * 0.55;            // backpack straps
  }
  if (r == 2) { float s = abs(L.x) - 0.0; if (L.y < 0.0 && L.z > 0.0 && abs(L.x) < 0.004 && L.y > -0.1) c *= 0.7; }   // fly seam (pelvis)
  if (r == 0 || r == 13) c *= 0.93 + 0.07 * bNoise(L * 90.0 + seed * 9.0);
  else c *= 0.94 + 0.06 * bNoise(L * 24.0 + seed * 17.0);                  // cloth
  if (gore > 0.01) {
    vec3 q = L * 13.0 + vec3(seed * 91.7, seed * 37.3, seed * 11.1);
    float n = bNoise(q) * 0.6 + bNoise(q * 2.7) * 0.3 + bNoise(q * 7.3) * 0.1;
    float bl = smoothstep(0.74 - gore * 0.12, 0.8 - gore * 0.12, n);
    bl = max(bl, vInfo.w * gore * smoothstep(0.42, 0.6, n));
    vec3 blood = vec3(0.075, 0.007, 0.005) * (0.5 + 0.8 * bNoise(q * 4.0));
    if (r == 0 || r == 13) {                                               // dead skin: blotches and dark veins
      c *= mix(vec3(1.0), vec3(0.82, 0.9, 0.78), smoothstep(0.4, 0.7, bNoise(L * 22.0 + seed * 5.0)));
      c *= mix(vec3(1.0), vec3(0.78, 0.72, 0.82), smoothstep(0.55, 0.8, bNoise(L * 40.0 + seed * 3.0)) * gore);   // bruises
    }
    c = mix(c, blood, bl * 0.85);
    c *= 1.0 - gore * 0.3 * bNoise(L * 6.0 + seed * 23.0);                // grime
  }
  return c;
}
`;
function bodyMaterial(double) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: double ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = VERT_HEAD + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    s.fragmentShader = FRAG_HEAD + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= bodyColour();');
  };
  m.customProgramCacheKey = () => 'body1' + (double ? 'd' : '');
  return m;
}

// ---------------------------------------------------------------------------------------------------------- looks
const _c = new THREE.Color();
// a body's colours as the shader wants them (linear); hat: 0 none, 1 doppi, 2 scarf, 3 cap, 4 police cap
export function makeLook({ skin, shirt, pants, hair, hat = 0, hatCol = 0, seed = 0, gore = 0, flags = 0 }) {
  const a = new Float32Array(20);
  const put = (o, hex, w) => { _c.setHex(hex); a[o] = _c.r; a[o + 1] = _c.g; a[o + 2] = _c.b; a[o + 3] = w; };
  put(0, skin, (seed % 9973) / 9973); put(4, shirt, gore); put(8, pants, flags); put(12, flags & F_BALD ? skin : hair, 0); put(16, hatCol || 0x303030, 0);
  if (flags & F_BALD) { a[12] *= 0.85; a[13] *= 0.85; a[14] *= 0.85; }
  return { a, hat, dress: !!(flags & F_DRESS), pack: !!(flags & F_PLAYER) };
}

// a pose: where the body stands and how each joint is bent (radians). Unset joints are 0.
export function newPose() {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, s: 1, w: 1, drop: 0, lean: 0, twist: 0, side: 0, hx: 0, hy: 0, hz: 0,
    aLx: 0, aLy: 0, aLz: 0, aRx: 0, aRy: 0, aRz: 0, eL: 0, eR: 0, wL: 0, wR: 0, lLx: 0, lLz: 0, lRx: 0, lRz: 0, kL: 0, kR: 0, fL: 0, fR: 0 };
}

// ---------------------------------------------------------------------------------------------------------- renderer
const ATTR = ['iSkin', 'iShirt', 'iPants', 'iHair', 'iHat'];
const SEGS = { pelvis: 1, torso: 1, head: 1, upper: 2, fore: 2, handL: 1, handR: 1, thigh: 2, shin: 2, foot: 2, doppi: 1, scarf: 1, cap: 1, police: 1, skirt: 1, pack: 1 };
const HATKEY = [null, 'doppi', 'scarf', 'cap', 'police'];

export class Bodies {
  // near: bodies closer than this (metres) get the detailed model, at most maxNear of them
  constructor(scene, { max = 300, maxNear = 48, near = 34, shadow = true } = {}) {
    this.near = near; this.sets = [];
    const mat = bodyMaterial(false), matD = bodyMaterial(true);
    this.materials = [mat, matD];                            // (the world adds its sky occlusion to them: src/vehicles.js)
    for (const [hi, n] of [[true, maxNear], [false, max]]) {
      const geo = parts(hi), set = { n, used: 0, m: {} };
      for (const k in SEGS) {
        const g = geo[k], cap = n * SEGS[k];
        for (const a of ATTR) g.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
        const m = new THREE.InstancedMesh(g, k === 'skirt' ? matD : mat, cap);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.count = 0; m.visible = false;
        m.name = 'body:' + k + (hi ? '' : ':lo');
        scene.add(m); set.m[k] = m;
      }
      this.sets.push(set);
    }
    this.tris = { hi: 0, lo: 0 };
    for (const [i, s] of this.sets.entries()) { let t = 0; for (const k in SEGS) t += s.m[k].geometry.index.count / 3 * SEGS[k]; this.tris[i ? 'lo' : 'hi'] = Math.round(t); }
    this._b = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this.M = Array.from({ length: 8 }, () => new THREE.Matrix4()); this._t = new THREE.Matrix4(); this._w = new THREE.Matrix4();
    this.cam = new THREE.Vector3();
  }
  begin(cam) { if (cam) this.cam.copy(cam); for (const s of this.sets) { s.used = 0; for (const k in s.m) s.m[k].count = 0; } }
  end() {
    for (const s of this.sets) for (const k in s.m) {
      const m = s.m[k]; m.visible = m.count > 0; if (!m.count) continue;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true;
      for (const a of ATTR) { const at = m.geometry.attributes[a]; at.clearUpdateRanges(); at.addUpdateRange(0, m.count * 4); at.needsUpdate = true; }
    }
  }
  put(set, key, mat, look) {
    const m = set.m[key], i = m.count++;
    mat.toArray(m.instanceMatrix.array, i * 16);
    const g = m.geometry.attributes, a = look.a;
    for (let j = 0; j < 5; j++) { const arr = g[ATTR[j]].array, o = i * 4, s = j * 4; arr[o] = a[s]; arr[o + 1] = a[s + 1]; arr[o + 2] = a[s + 2]; arr[o + 3] = a[s + 3]; }
  }
  // child = parent · translate(x, y, z) · rotate(euler)
  joint(out, parent, x, y, z, rx, ry, rz, order = 'XYZ') {
    this._e.set(rx, ry, rz, order); this._q.setFromEuler(this._e); this._v.set(x, y, z); this._s.set(1, 1, 1);
    this._t.compose(this._v, this._q, this._s); return out.multiplyMatrices(parent, this._t);
  }
  scaled(m, sx, sy, sz) { return this._w.copy(m).scale(this._v.set(sx, sy, sz)); }
  add(look, P) {
    const d = Math.hypot(P.x - this.cam.x, P.y - this.cam.y, P.z - this.cam.z);
    let set = this.sets[d < this.near && this.sets[0].used < this.sets[0].n ? 0 : 1];
    if (set.used >= set.n) return; set.used++;
    const [base, pel, tor, a, b, c] = this.M, W = P.w || 1;
    this._e.set(P.pitch, P.yaw, P.roll, 'YXZ'); this._q.setFromEuler(this._e); this._v.set(P.x, P.y, P.z); this._s.set(P.s, P.s, P.s);
    base.compose(this._v, this._q, this._s);
    this.joint(pel, base, 0, J.pelvis - (P.drop || 0), 0, 0, 0, 0);
    this.put(set, 'pelvis', this.scaled(pel, W, 1, W), look);
    if (look.dress) this.put(set, 'skirt', this.joint(a, pel, 0, 0, 0, Math.min(0.25, Math.max(-0.35, (P.lLx + P.lRx) * 0.35)), 0, (P.lLz + P.lRz) * -0.3), look);
    this.joint(tor, pel, 0, J.waist, 0, P.lean, P.twist, P.side, 'YXZ');
    this.put(set, 'torso', this.scaled(tor, W, 1, 0.94 + W * 0.06), look);
    if (look.pack) this.put(set, 'pack', this.scaled(tor, W, 1, 1), look);
    this.joint(a, tor, 0, J.neck, 0, P.hx, P.hy, P.hz, 'YXZ');
    this.put(set, 'head', a, look);
    if (look.hat) this.put(set, HATKEY[look.hat], a, look);
    const st = look.dress ? 0.6 : 1;                                // a long dress: shorter steps
    for (const sd of [-1, 1]) {
      const L = sd < 0;
      this.joint(a, tor, sd * J.shX * W, J.shY, 0, L ? P.aLx : P.aRx, L ? P.aLy : P.aRy, L ? P.aLz : P.aRz);
      this.put(set, 'upper', a, look);
      this.joint(b, a, 0, -J.upper, 0, -(L ? P.eL : P.eR), 0, 0);
      this.put(set, 'fore', b, look);
      this.joint(c, b, 0, -J.fore, 0, L ? P.wL : P.wR, 0, 0);
      this.put(set, L ? 'handL' : 'handR', c, look);
      this.joint(a, pel, sd * J.hipX * W, J.hipY, 0, (L ? P.lLx : P.lRx) * (P.drop > 0.1 ? 1 : st), 0, L ? P.lLz : P.lRz);
      this.put(set, 'thigh', a, look);
      this.joint(b, a, 0, -J.thigh, 0, L ? P.kL : P.kR, 0, 0);
      this.put(set, 'shin', b, look);
      this.joint(c, b, 0, -J.shin, 0, L ? P.fL : P.fR, 0, 0);
      this.put(set, 'foot', c, look);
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
// a player's clothes, picked from the account id: the same on every screen
export function playerLook(id) {
  const r = mulberry32((id * 2654435761) >>> 0), pick = (a) => a[Math.floor(r() * a.length)];
  const skin = pick(PSKIN), shirt = pick(PJACKET), pants = pick(PPANTS), hair = pick(PHAIR), pack = pick(PPACK), hr = r();
  return makeLook({ skin, shirt, pants, hair, hat: hr < 0.3 ? 3 : 0, hatCol: hr < 0.3 ? pack : 0x14140f, seed: Math.floor(r() * 1e9), gore: 0, flags: F_LONG | F_PLAYER });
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
