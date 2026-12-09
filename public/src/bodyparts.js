// Geometry of the procedural human body (drawn by public/src/bodies.js): every segment (pelvis, torso with neck, head with face,
// upper arm, forearm, hands, thigh, shin, shoe), hair, hats and clothing layers, at three levels of detail:
//   hi  — close up (a few metres): a sculpted face (sockets, lids, eyeballs, nose, lips, teeth, ears), five-fingered hands with
//         knuckles and nails, shoes with soles and laces, and clothing as real shells (collars, cuffs, hems, a jacket over a
//         shirt, sleeves with thickness);
//   mid — up to ~30 m: the same shapes with far fewer rings, clothing painted on;
//   lo  — the crowd far away: a few hundred triangles.
// Segments are rigid; joints overlap. Clothing shells carry a layer id (vertex attribute `rb`.z): the shader collapses the
// layers a body does not wear, so one instanced mesh serves every outfit. Female body shapes and the infected's face (a little
// gaunter) are morph deltas (`mF`/`nF`, `mZ`/`nZ`) on the same vertices. `rb`.w is how much a vertex
// follows the upper-back bend (the hunch), see BEND in public/src/bodies.js.
import * as THREE from 'three';

// vertex regions (colour rules in public/src/bodies.js)
export const SKIN = 0, SHIRT = 1, PANTS = 2, HAIR = 3, SHOE = 4, SOLE = 5, HAT = 6, EYE = 7, PUPIL = 8, MOUTH = 9, TEETH = 10,
  BELT = 11, SLEEVE = 12, LIP = 13, DRESS = 14, DOPPI = 15, PACK = 16, VISOR = 17, BADGE = 18, BUCKLE = 19, BROW = 20,
  JACKET = 21, VEST = 22, NAIL = 23, LACE = 24, LID = 25, ARM = 26, OUTER = 27, SOCK = 28, NOSTRIL = 29, COLLAR = 30, MASK = 31, FILTER = 32;
// clothing layers (bit k-1 of a body's outfit mask)
export const LAY = { collar: 1, jacket: 2, long: 3, short: 4, hood: 5, vest: 6, untuck: 7, belt: 8, stand: 9 };
// the reference head (head frame: origin at the top of the neck)
export const HEAD_C = [0, 0.09, 0.012], HS = [0.08, 0.117, 0.103];
export const BEND = { y: 0.16, y0: 0.08, y1: 0.36 };          // upper-back bend: pivot height and ramp in the torso frame
export const EYE_POS = [0.0318, 0, 0];                         // filled in by the head builder (x, y, z of the right eyeball)

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gs = (d2) => Math.exp(-d2);
const Y = (y, rx, rz, z = 0, sq = 2, x = 0) => ({ c: [x, y, z], u: [1, 0, 0], v: [0, 0, 1], a: rx, b: rz, sq });
const Zr = (z, rx, ry, cy, sq = 2) => ({ c: [0, cy, z], u: [1, 0, 0], v: [0, 1, 0], a: rx, b: ry, sq });
// smooth pseudo-noise from a few sines (deterministic, cheap; for cloth drape)
const wob = (a, b, s) => Math.sin(a * 1.7 + s) * 0.5 + Math.sin(a * 3.1 + b * 2.3 + s * 1.3) * 0.3 + Math.sin(b * 5.3 - a * 0.7 + s * 2.1) * 0.2;
const bendW = (y) => sm(BEND.y0, BEND.y1, y);
const torsoSq = (y) => 2 + 0.38 * sm(0.42, 0.3, y);               // a little boxy at the chest, round at the neck and shoulders (blended: no sheared rings)

// Catmull-Rom resample of a profile table to m rows (ends kept)
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
function resample(rows, m) {
  if (m <= rows.length) return rows;
  const out = [], L = rows.length - 1;
  for (let i = 0; i < m; i++) {
    const t = i / (m - 1) * L, k = Math.min(L - 1, Math.floor(t)), f = t - k;
    const p0 = rows[Math.max(0, k - 1)], p1 = rows[k], p2 = rows[k + 1], p3 = rows[Math.min(L, k + 2)];
    out.push(p1.map((_, c) => cr(p0[c], p1[c], p2[c], p3[c], f)));
  }
  return out;
}
const thin = (rows, keep) => rows.filter((_, i) => keep(i, rows.length));
// rows for a level: hi resamples to `n` rows, otherwise thins with `keep`
const rowsFor = (rows, lv, n, keepMid, keepLo) => (lv === 'hi' ? resample(rows, n) : thin(rows, lv === 'mid' ? keepMid : keepLo));

// rings → closed surface (caps at both ends unless o.open0 / o.open1), outward-facing whatever the ring order.
// fn(q, k, t) may move q and returns a region, or [region, layer]; region -1 cuts the vertex out. o.ang maps j/n to the angle.
function loft(rings, n, fn, o = {}) {
  const p = [], r = [], l = [], idx = [], L = rings.length;
  const put = (q, k, t) => { const g = fn ? fn(q, k, t) : SKIN; p.push(q[0], q[1], q[2]); if (Array.isArray(g)) { r.push(g[0]); l.push(g[1]); } else { r.push(typeof g === 'number' ? g : SKIN); l.push(0); } };
  for (let k = 0; k < L; k++) {
    const R = rings[k], e = 2 / (R.sq || 2);
    for (let j = 0; j < n; j++) {
      const t = o.ang ? o.ang(j / n) : j / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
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
  const cen = [];
  for (let k = 0; k < L; k++) { let x = 0, y = 0, z = 0; for (let j = 0; j < n; j++) { const q = (k * n + j) * 3; x += p[q]; y += p[q + 1]; z += p[q + 2]; } cen.push([x / n, y / n, z / n]); }
  let s = 0;
  for (let i = 0; i < side; i += 3) {
    const A = idx[i] * 3, Bq = idx[i + 1] * 3, C = idx[i + 2] * 3, k = Math.floor(idx[i] / n), cc = cen[k];
    const ux = p[Bq] - p[A], uy = p[Bq + 1] - p[A + 1], uz = p[Bq + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    s += nx * (p[A] - cc[0]) + ny * (p[A + 1] - cc[1]) + nz * (p[A + 2] - cc[2]);
  }
  if ((s < 0) !== !!o.inward) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  if (r.includes(-1)) {
    const keep = []; for (let i = 0; i < idx.length; i += 3) if (r[idx[i]] >= 0 && r[idx[i + 1]] >= 0 && r[idx[i + 2]] >= 0) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    for (let i = 0; i < r.length; i++) if (r[i] < 0) r[i] = o.cutReg ?? SKIN;
    return { p, r, l, idx: keep };
  }
  return { p, r, l, idx };
}
// a tube along points (radius per point); frames keep `side` as the second axis. fn(q, k, t) as in loft
function tube(pts, rad, n, side, reg = SKIN, fn = null, flat = 1) {
  const rings = pts.map((q, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), v = new THREE.Vector3(...side), u = new THREE.Vector3().crossVectors(v, t).normalize();
    v.crossVectors(t, u).normalize();
    return { c: q, u: u.toArray(), v: v.toArray(), a: rad[i] * flat, b: rad[i], sq: 2 };
  });
  const last = pts[pts.length - 1], prev = pts[pts.length - 2], d = Math.hypot(last[0] - prev[0], last[1] - prev[1], last[2] - prev[2]) || 1, e = rad[rad.length - 1] * 0.85;
  const tip = last.map((x, i) => x + (last[i] - prev[i]) / d * e);
  return loft(rings, n, fn || (() => reg), { cap1: tip });
}
// a parametric sheet: f(i, j) → [x, y, z, reg, lay]; `hint(x, y, z)` gives a direction its front should face
function sheet(nu, nv, f, hint, closedU = false) {
  const p = [], r = [], l = [], idx = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = f(i, j); p.push(q[0], q[1], q[2]); r.push(q[3] ?? SKIN); l.push(q[4] ?? 0); }
  const NU = closedU ? nu : nu - 1;
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < NU; i++) { const a = j * nu + i, b = j * nu + (i + 1) % nu, c = a + nu, d = b + nu; idx.push(a, b, c, b, d, c); }
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3;
    const ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
    const h = hint(p[A], p[A + 1], p[A + 2]);
    s += (uy * vz - uz * vy) * h[0] + (uz * vx - ux * vz) * h[1] + (ux * vy - uy * vx) * h[2];
  }
  if (s < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  return { p, r, l, idx };
}
function mirrorX(P) {
  const p = P.p.slice(); for (let i = 0; i < p.length; i += 3) p[i] = -p[i];
  const idx = P.idx.slice(); for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  return { ...P, p, idx };
}
function xform(P, m) {
  const v = new THREE.Vector3(), p = P.p.slice();
  for (let i = 0; i < p.length; i += 3) { v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(m); p[i] = v.x; p[i + 1] = v.y; p[i + 2] = v.z; }
  return { ...P, p };
}
const lay = (P, k) => { P.lay = k; return P; };

// pieces → one geometry; normals are smooth within a piece and hard between pieces.
// bias(x, y, z, reg) gives where blood gathers; bend(x, y, z) how much the vertex follows the upper-back bend
function build(pieces, bias, bend) {
  const pos = [], nor = [], reg = [], bld = [], ly = [], bn = [], idx = []; let off = 0;
  for (const P of pieces) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P.p, 3)); g.setIndex(P.idx); g.computeVertexNormals();
    const N = g.attributes.normal.array;
    if (P.flatAbove !== undefined || P.flatBelow !== undefined) {   // joint balls shaded like the limb's side (see `ball`)
      for (let i = 0; i < N.length; i += 3) {
        const y = P.p[i + 1]; if (!(y > (P.flatAbove ?? 1e9) || y < (P.flatBelow ?? -1e9))) continue;
        const x = P.p[i], z = P.p[i + 2], l = Math.hypot(x, z); if (l < 1e-6) continue;
        const t = y > (P.flatAbove ?? 1e9) ? sm(P.flatAbove, P.flatAbove + 0.012, y) : sm(P.flatBelow, P.flatBelow - 0.012, y);
        const nx = N[i] + (x / l - N[i]) * t, ny = N[i + 1] * (1 - t), nz = N[i + 2] + (z / l - N[i + 2]) * t, nl = Math.hypot(nx, ny, nz) || 1;
        N[i] = nx / nl; N[i + 1] = ny / nl; N[i + 2] = nz / nl;
      }
    }
    for (let i = 0; i < P.p.length; i++) { pos.push(P.p[i]); nor.push(N[i]); }
    for (let i = 0; i < P.r.length; i++) {
      const x = P.p[i * 3], y = P.p[i * 3 + 1], z = P.p[i * 3 + 2];
      reg.push(P.r[i]); bld.push(bias ? bias(x, y, z, P.r[i]) : 0); ly.push(P.lay || (P.l ? P.l[i] : 0) || 0); bn.push(bend ? bend(x, y, z) : 0);
    }
    for (const i of P.idx) idx.push(i + off);
    off += P.p.length / 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const rb = new Float32Array(reg.length * 4);                      // region, blood bias, clothing layer, bend weight
  for (let i = 0; i < reg.length; i++) { rb[i * 4] = reg[i]; rb[i * 4 + 1] = bld[i]; rb[i * 4 + 2] = ly[i]; rb[i * 4 + 3] = bn[i]; }
  g.setAttribute('rb', new THREE.Float32BufferAttribute(rb, 4));
  g.setIndex(idx);
  return g;
}
// morph deltas: the same builder run for a variant (female shape / infected face) → position and normal differences
function morph(g, gF, gZ) {
  const n = g.attributes.position.count, P = g.attributes.position.array, N = g.attributes.normal.array;
  for (const [key, gv] of [['F', gF], ['Z', gZ]]) {
    const dm = new Float32Array(n * 3), dn = new Float32Array(n * 3);
    if (gv) {
      if (gv.attributes.position.count !== n) throw new Error('morph topology differs');
      const Pv = gv.attributes.position.array, Nv = gv.attributes.normal.array;
      for (let i = 0; i < n * 3; i++) { dm[i] = Pv[i] - P[i]; dn[i] = Nv[i] - N[i]; }
    }
    g.setAttribute('m' + key, new THREE.Float32BufferAttribute(dm, 3)); g.setAttribute('n' + key, new THREE.Float32BufferAttribute(dn, 3));
  }
  return g;
}

// ---------------------------------------------------------------------------------------------------------- head
// the hairline on the unit sphere (front high on the forehead, down to the nape at the back; not over the ears)
function hairDist(x, y, z, fem) {
  const ax = Math.abs(x), hairY = -0.42 + 1.18 * sm(-0.55, 0.78, z) + (fem ? -0.05 : 0.06 * ax * (z > 0.3 ? 1 : 0));
  const side = fem ? 0 : sm(0.72, 0.95, ax) * sm(0.4, 0.2, y) * sm(-0.6, -0.35, z);   // round the ears
  return y - hairY - 0.3 * side;
}
// width factor of the lower face (the shader undoes it to find the face's features: public/src/bodies.js)
export const jawK = (y, z, fem) => (1 + (fem ? 0.1 : 0.2) * sm(-0.3, -0.92, y) * sm(-0.1, 0.5, z)) * (1 - (fem ? 0.25 : 0.2) * sm(-0.05, -0.92, y));   // (the same numbers in bodies.js bodyColour)
// unit-sphere direction q → head surface point (mutates q), returns the region. v: { fem, zom }; shell: extra radius (m);
// o.noOpen: no eye openings (used to seat the eyeballs)
function headShape(q, v, shell = 0, o = {}) {
  const [x, y, z] = q, ax = Math.abs(x), fem = v.fem || 0, zom = v.zom || 0;
  const reg = SKIN;
  const fz = sm(0.3, 0.65, z);
  const m2 = (x / 0.255) ** 2 + ((y + 0.468) / 0.042) ** 2, inMouth = z > 0.55 && m2 < 1;

  let X = x * HS[0], Yy = y * HS[1], Z = z * HS[2];
  const jw = sm(-0.05, -0.92, y);
  X *= jawK(y, z, fem);                                            // a squarer lower face, the jaw narrower towards the chin
  if (z < 0.25) Z *= 1 - 0.5 * jw * sm(0.25, -0.6, z);             // under the skull at the back: into the neck
  if (z > 0) Z += (fem ? 0.009 : 0.013) * jw * z * sm(-0.5, -0.88, y);   // chin forward
  if (z < 0 && y > -0.25) Z *= 1.06;                               // back of the skull
  X *= 1 - 0.06 * gs(((y - 0.2) / 0.3) ** 2) * sm(0.1, 0.7, z);   // temples
  Z *= 1 - 0.05 * sm(0.35, 0.85, y) * sm(0.3, 0.9, z);             // forehead slopes back
  let out = 0;
  for (const s of [-1, 1]) {
    const dx = x - s * 0.37;
    out -= (0.0115 + 0.0035 * zom) * gs((dx / 0.2) ** 2 + ((y - 0.08) / 0.14) ** 2) * fz;                       // eye socket
    out -= 0.003 * gs(((x - s * 0.22) / 0.08) ** 2 + ((y - 0.15) / 0.08) ** 2) * fz;                            // its inner corner, beside the bridge of the nose
    out += (0.0072 - 0.0035 * zom - 0.0007 * fem) * gs(((x - s * 0.6) / 0.2) ** 2 + ((y + 0.05) / 0.11) ** 2) * sm(0, 0.5, z);   // cheekbone
    out -= (fem ? 0.0006 : 0.0016) * (1 - zom) * gs(((x - s * 0.55) / 0.15) ** 2 + ((y + 0.3) / 0.11) ** 2) * sm(0, 0.5, z);   // under it, a slight hollow
    out -= 0.0012 * zom * gs(((x - s * 0.56) / 0.17) ** 2 + ((y + 0.33) / 0.13) ** 2) * sm(0, 0.5, z);           // a trace of hollow in the cheek
    out += 0.0072 * gs(((x - s * 0.112) / 0.07) ** 2 + ((y + 0.235) / 0.058) ** 2) * fz;                       // nostril wings
    // nasolabial fold: from the nostril wing to the mouth corner
    const t = Math.min(1, Math.max(0, ((ax - 0.2) * 0.13 + (-(y) - 0.25) * 0.25) / (0.13 * 0.13 + 0.25 * 0.25))), fx = 0.2 + 0.13 * t, fy = -0.25 - 0.25 * t;
    if (s * x > 0) out -= (0.0012 + 0.001 * zom) * gs(((ax - fx) ** 2 + (y - fy) ** 2) / 0.0012) * fz;
  }
  out += (fem ? 0.0032 : 0.0068) * gs(((y - 0.275) / 0.085) ** 2) * sm(0.55, 0.8, z) * (1 - 0.6 * x * x);       // brow ridge
  // nose: bridge between the eyes to the tip, then a short underside back to the lip
  const nw = 0.048 + 0.09 * sm(0.08, -0.22, y);
  let nh = y > -0.19 ? 0.0035 + 0.0185 * Math.pow(Math.min(1, Math.max(0, (0.2 - y) / 0.39)), 1.35) : 0.022 * sm(-0.3, -0.19, y);
  if (y > 0.2) nh = 0.0035 * sm(0.34, 0.2, y);
  out += nh * (fem ? 0.82 : 1) * gs((x / nw) ** 2) * sm(0.6, 0.86, z);
  out += 0.0028 * gs((x / 0.07) ** 2 + ((y + 0.175) / 0.06) ** 2) * fz;                                       // round tip
  // lips, philtrum, chin
  const lm = gs((x / 0.25) ** 4) * fz;
  out += lm * ((0.0018 + 0.0008 * fem) * gs(((y + 0.43) / 0.03) ** 2) + (0.0024 + 0.0008 * fem) * gs(((y + 0.508) / 0.036) ** 2));
  out -= 0.0012 * gs((x / 0.035) ** 2) * gs(((y + 0.355) / 0.05) ** 2) * fz;
  out += (fem ? 0.0038 : 0.0064) * gs((x / 0.34) ** 2 + ((y + 0.79) / 0.12) ** 2) * fz;                         // chin
  out -= 0.0014 * gs((x / 0.16) ** 2 + ((y + 0.62) / 0.04) ** 2) * fz;                                       // the groove under the lower lip
  out += (fem ? 0.001 : 0.0035) * gs(((ax - 0.72) / 0.16) ** 2 + ((y + 0.6) / 0.16) ** 2) * sm(-0.3, 0.2, z);   // angle of the jaw
  if (inMouth) out -= (0.0012 + zom * 0.0008) * Math.pow(Math.max(0, 1 - m2), 0.6);                      // a closed line
  out += 0.0025 * sm(-0.06, 0.06, hairDist(x, y, z, fem));
  const l = Math.hypot(X, Yy, Z) || 1, k = (l + out + shell) / l;
  q[0] = HEAD_C[0] + X * k; q[1] = HEAD_C[1] + Yy * k; q[2] = HEAD_C[2] + Z * k;
  if (o.eyeC && z > 0.5) {                                          // the lids wrap the eyeball; inside the opening the surface tucks behind it
    const s = x < 0 ? 0 : 1, C = o.eyeC[s], ex = (ax - 0.37) / EYE_OPEN[0], eyy = (y - 0.083) / EYE_OPEN[1] / Math.max(0.25, 1 - 0.5 * ex * ex), a = ex * ex + eyy * eyy;
    const v = [q[0] - C[0], q[1] - C[1], q[2] - C[2]], d = Math.hypot(...v) || 1, R = EYE_R + shell;
    const want = a < 1 ? EYE_R - 0.0025 : R + 0.0008 + 0.0014 * gs(((a - 1.5) / 0.35) ** 2) * (eyy > 0 ? 1 : 0.5);
    const f = a < 1 ? 1 : sm(2.8, 1.25, a);
    if (a < 1 || d < want) { const t = d + (want - d) * f; q[0] = C[0] + v[0] / d * t; q[1] = C[1] + v[1] / d * t; q[2] = C[2] + v[2] / d * t; }
  }
  return reg;
}
const EYE_R = 0.0118, EYE_OPEN = [0.14, 0.075];   // the head tucks behind the eyeball here; the lids are painted on the ball (public/src/bodies.js)
// eyeball centres for a head variant (right, left order: [x<0, x>0])
function eyeCentres(v) {
  const dir = [0.37, 0.083, 0]; dir[2] = Math.sqrt(1 - dir[0] * dir[0] - dir[1] * dir[1]);
  return [-1, 1].map((s) => { const S = [s * dir[0], dir[1], dir[2]]; headShape(S, v, 0); return [S[0] * 0.985, S[1], S[2] - EYE_R * 0.92]; });
}
// sphere rings, polar angle warped to put more rings around the face's middle (k2 > 0)
function sphereRings(nh, k2 = 0) {
  const R = [];
  for (let k = 1; k < nh; k++) { const t0 = k / nh * Math.PI, t = t0 + k2 / 2 * Math.sin(2 * t0); R.push(Y(Math.cos(t), Math.sin(t), Math.sin(t))); }
  return R;
}
// longitudes denser at the front (+z, angle π/2)
const faceAng = (k) => (f) => { const ph = f * Math.PI * 2 - Math.PI / 2; return ph - k * Math.sin(ph) + Math.PI / 2; };

function headPieces(lv, v) {
  const hi = lv === 'hi', mid = lv === 'mid';
  const [nh, nl] = hi ? [42, 58] : mid ? [15, 20] : [8, 10];
  const eyeC = eyeCentres(v);
  const P = [loft(sphereRings(nh, hi ? 0.38 : mid ? 0.2 : 0), nl, (q) => headShape(q, v, 0, lv === 'lo' ? {} : { eyeC }), { cap0: [0, 1, 0], cap1: [0, -1, 0], ang: hi ? faceAng(0.5) : mid ? faceAng(0.3) : null })];
  if (!hi) {                                                        // a simple nose for the lighter levels
    P.push(loft([[0.024, .007, .006, .101], [0.0, .009, .011, .105], [-0.022, .013, .015, .108], [-0.036, .014, .014, .106], [-0.044, .011, .01, .1]]
      .map(([y, rx, rz, z]) => Y(y + HEAD_C[1], rx * 0.9, rz * 0.9, z * 0.93 + HEAD_C[2])), mid ? 6 : 4, () => SKIN));
  }
  // ears: a curled shell with a bowl and a rim
  const earRows = [[0.034, 0.003, 0.006], [0.03, 0.0075, 0.0125], [0.021, 0.0085, 0.0165], [0.009, 0.009, 0.0172], [-0.004, 0.0088, 0.0158], [-0.015, 0.0082, 0.0132], [-0.024, 0.0078, 0.0105], [-0.031, 0.0068, 0.0078], [-0.036, 0.0035, 0.0035]];
  for (const s of [-1, 1]) {
    const rows = hi ? resample(earRows, 14) : mid ? thin(earRows, (i) => i % 2 === 0) : thin(earRows, (i) => i % 4 === 0 || i === 8);
    let e = loft(rows.map(([y, a, b]) => Y(y, a, b)), hi ? 14 : mid ? 6 : 4, (q) => {
      if (hi && q[0] > 0) { const w = Math.abs(q[2]) / 0.017, h = sm(-0.034, -0.018, q[1]) * sm(0.032, 0.018, q[1]); q[0] -= 0.0062 * Math.max(0, 1 - w * w * 1.3) * h; }
      return SKIN;
    });
    const m = new THREE.Matrix4().makeTranslation(s * (HS[0] + 0.001), HEAD_C[1] + 0.0, HEAD_C[2] - 0.016)
      .multiply(new THREE.Matrix4().makeRotationY(s * -0.42)).multiply(new THREE.Matrix4().makeRotationZ(s * -0.1)).multiply(new THREE.Matrix4().makeScale(1, 1.08, 1.08));
    if (s < 0) e = mirrorX(e);
    P.push(xform(e, m));
  }
  if (lv !== 'lo') {
    // eyeballs, seated in the sockets (behind the lids)
    const er = EYE_R;
    for (const s of [-1, 1]) {
      const c = eyeC[s < 0 ? 0 : 1];
      if (s > 0 && !v.fem && !v.zom) { EYE_POS[0] = c[0]; EYE_POS[1] = c[1]; EYE_POS[2] = c[2]; }
      // rings round the forward axis, so the front of the ball is smooth
      const nr = hi ? 14 : 5, R = [];
      for (let k = 1; k < nr; k++) { const t = k / nr * Math.PI; R.push({ c: [0, 0, Math.cos(t) * er], u: [1, 0, 0], v: [0, 1, 0], a: Math.sin(t) * er, b: Math.sin(t) * er, sq: 2 }); }
      const e = loft(R, hi ? 20 : 6, (q) => (q[2] > er * 0.55 ? PUPIL : EYE), { cap0: [0, 0, er], cap1: [0, 0, -er] });
      for (let i = 0; i < e.p.length; i += 3) { e.p[i] += c[0]; e.p[i + 1] += c[1]; e.p[i + 2] += c[2]; }
      P.push(e);
    }
  }
  if (hi) {
    // teeth: an upper and a lower row behind the lips (seen when the jaw hangs open)
    for (const up of [1, -1]) {
      const jd = up < 0 ? 0.0075 * (v.zom || 0) : 0;
      P.push(sheet(9, 3, (i, j) => {
        const u = (i / 8 - 0.5) * 0.36, q = [u, -0.47 + up * j * 0.035, 0]; q[2] = Math.sqrt(Math.max(0, 1 - u * u - q[1] * q[1]));
        headShape(q, { ...v, zom: 0 }, 0);
        return [q[0] * 0.9, q[1] - jd, q[2] - 0.0065 - Math.abs(u) * 0.01, TEETH];
      }, () => [0, 0, 1]));
    }
  }
  return P;
}
// hair: a shell over the scalp, thin at the hairline; long hair adds a low bun at the back
function hairPieces(lv, long, v = {}, fall = false) {
  const hi = lv === 'hi', mid = lv === 'mid', [nh, nl] = hi ? [42, 58] : mid ? [15, 20] : [8, 10];
  const P = [loft(sphereRings(nh, hi ? 0.38 : mid ? 0.2 : 0), nl, (q) => {
    const [x, y, z] = q, ax = Math.abs(x);
    const hv = hairDist(x, y, z, long ? 1 : 0) / 0.2;
    if (hv < -0.7) return -1;                                      // (cut well under the skin: the visible edge is where it leaves the scalp)
    let t = long ? 0.006 + 0.009 * sm(-0.3, 0.8, y) : 0.003 + 0.008 * sm(-0.2, 0.9, y) - 0.002 * sm(0.3, 0.9, z) * sm(0.6, 0.9, y);
    t = t * sm(0.15, 1.0, hv) + 0.0012 * sm(0.15, 0.35, hv) - 0.001 - 0.003 * sm(0.0, -0.4, hv);   // the thin edge lies under the scalp
    const w = hi ? 0.0005 * Math.sin(Math.atan2(x, z) * 17 + y * 7 + Math.sin(y * 13) * 1.5) * sm(0, 1, hv) : 0;   // clumps
    headShape(q, v, t + w);
    return HAIR;
  }, { cap0: [0, 1, 0], cap1: [0, -1, 0], cutReg: HAIR, ang: hi ? faceAng(0.5) : mid ? faceAng(0.3) : null })];
  if (long && fall) {                                               // long hair falling down the back to the shoulder blades
    const R = [[0.07, .072, .03, -0.078], [0.02, .078, .032, -0.088], [-0.04, .074, .028, -0.1], [-0.1, .07, .022, -0.118], [-0.16, .064, .016, -0.13], [-0.2, .05, .01, -0.134]];
    P.push(loft((hi ? resample(R, 10) : R).map(([y, rx, rz, z]) => Y(y, rx, rz, z)), hi ? 24 : mid ? 10 : 6, (q) => {
      if (hi) { const w = 0.0016 * Math.sin(q[0] * 160 + q[1] * 20); q[2] += w; }
      return HAIR;
    }));
  } else if (long) P.push(loft(rowsFor([[0.04, .012, .012], [0.03, .03, .022], [0.0, .038, .03], [-0.03, .033, .026], [-0.045, .015, .012]], lv, 9, () => true, (i) => i % 2 === 0)
    .map(([y, rx, rz]) => Y(y + HEAD_C[1] - 0.035, rx, rz, -HS[2] - 0.03 + HEAD_C[2])), hi ? 16 : 6, () => HAIR));
  return P;
}

// ---------------------------------------------------------------------------------------------------------- torso
const TORSO = [[-0.05, .150, .100, 0], [0.02, .152, .102, 0], [0.10, .158, .106, .002], [0.18, .168, .112, .006], [0.26, .180, .119, .010], [0.33, .190, .121, .010],
  [0.385, .198, .114, .004], [0.41, .203, .108, .002], [0.432, .19, .1, -.001], [0.449, .162, .092, -.003], [0.462, .125, .083, -.004], [0.474, .095, .076, -.004], [0.485, .078, .07, -.003], [0.495, .07, .066, 0],
  [0.505, .061, .06, 0], [0.54, .0545, .0555, .004], [0.575, .05, .0515, .006]];
// torso surface offset: shape the cross-sections (fem morph, chest, back, neck); `shell` pushes outward (clothing over it)
function torsoShape(q, v, hi, shell = 0, loose = 0) {
  const [x, y, z] = q, ax = Math.abs(x), fem = v.fem || 0;
  let dz = 0, sx = 1;
  if (fem) {
    if (z > 0) dz += 0.026 * gs(((ax - 0.072) / 0.058) ** 2 + ((y - 0.285) / 0.062) ** 2) - 0.004 * gs(((y - 0.2) / 0.04) ** 2);   // bust
    sx *= 1 - 0.075 * gs(((y - 0.12) / 0.1) ** 2) - 0.07 * sm(0.3, 0.42, y) * sm(0.47, 0.44, y);                                    // waist, shoulders
    if (y > 0.47) sx *= 0.93;
  }
  if (hi) {
    if (z > 0) dz += (fem ? 0.004 : 0.008) * gs(((ax - 0.075) / 0.06) ** 2 + ((y - 0.33) / 0.05) ** 2) + 0.006 * gs((x / 0.1) ** 2 + ((y - 0.07) / 0.08) ** 2);   // chest, belly
    else { dz -= 0.006 * gs(((ax - 0.08) / 0.05) ** 2 + ((y - 0.35) / 0.06) ** 2); dz += 0.003 * gs((x / 0.02) ** 2) * (y < 0.44 ? 1 : 0); }
    if (y > 0.48) {                                                  // neck: the cords from behind the ears to the breastbone, the larynx
      const a = Math.atan2(x, z);
      const r = 0.0025 * (gs(((a - 0.75) / 0.3) ** 2) + gs(((a + 0.75) / 0.3) ** 2)) + (fem ? 0 : 0.005 * gs((x / 0.012) ** 2 + ((y - 0.515) / 0.012) ** 2) * (z > 0 ? 1 : 0));
      const l = Math.hypot(x, z) || 1; q[0] += x / l * r; q[2] += z / l * r;
    }
  }
  q[0] *= sx; q[2] += dz;
  if (shell || loose) {
    const l = Math.hypot(q[0], q[2] - 0.006) || 1, a = Math.atan2(q[0], q[2]);
    const d = shell + loose * (0.5 + 0.5 * wob(a * 2.2, y * 9, 1.7));
    q[0] += q[0] / l * d; q[2] += (q[2] - 0.006) / l * d;
  }
}
function torsoPieces(lv, v) {
  const hi = lv === 'hi', mid = lv === 'mid';
  const rows = rowsFor(TORSO, lv, 40, (i) => i !== 1, (i) => i % 2 === 0 || i >= 10);
  const base = loft(rows.map(([y, rx, rz, z]) => Y(y, rx, rz, z, torsoSq(y))), hi ? 44 : mid ? 20 : 8, (q) => {
    const y = q[1];
    torsoShape(q, v, hi);
    if (y > 0.499) return SKIN;
    return hi ? SHIRT : OUTER;
  }, { cap1: [0, 0.578, 0.006] });
  const P = [base];
  if (!hi) return P;
  // clothing shells (hi only)
  const shellRows = (y0, y1, n) => resample(TORSO.filter(([y]) => y >= y0 - 0.08 && y <= y1 + 0.08), n).filter(([y]) => y >= y0 && y <= y1);
  const ring = (a, y, d) => { const [, rx, rz, zc] = lerpRow(TORSO, y), e = 2 / torsoSq(y), s = Math.sin(a), c = Math.cos(a); return [Math.sign(s) * Math.abs(s) ** e * (rx + d), y, Math.sign(c) * Math.abs(c) ** e * (rz + d) + zc]; };
  // jacket: open in front, lapels, a hem below the waist (hangs over the belt)
  {
    const nu = 36, rws = resample([[-0.125, .162, .112, 0], [-0.08, .158, .108, 0], ...TORSO.filter(([y]) => y > 0 && y < 0.465)], 26), nr = rws.length;
    P.push(lay(sheet(nu + 2, nr + 2, (i, j) => {
      const jj = Math.min(nr - 1, Math.max(0, j - 1)), [y, rx, rz, zc] = rws[jj];
      const open = 0.16 + 0.26 * sm(0.18, 0.42, y);                              // half-angle of the front opening (rad)
      const ii = Math.min(nu - 1, Math.max(0, i - 1)), a = open + (Math.PI * 2 - 2 * open) * ii / (nu - 1);   // angle from the front (+z)
      const s = Math.sin(a), c = Math.cos(a), e = 2 / torsoSq(y);
      const q = [Math.sign(s) * Math.abs(s) ** e * rx, y, Math.sign(c) * Math.abs(c) ** e * rz + zc];
      const lap = sm(0.22, 0.4, y) * (ii < 4 || ii > nu - 5 ? 1 : 0);
      torsoShape(q, v, true, 0.016 + 0.004 * lap + 0.006 * sm(0.0, -0.12, y) - 0.006 * sm(0.44, 0.47, y), 0.004);
      const fold = i === 0 || i === nu + 1 || j === 0 || j === nr + 1;
      if (fold) { const l = Math.hypot(q[0], q[2]) || 1; q[0] -= q[0] / l * 0.006; q[2] -= q[2] / l * 0.006; if (j === 0) q[1] += 0.008; }
      return [q[0], q[1], q[2], JACKET];
    }, (x, y, z) => [x, 0, z]), LAY.jacket));
    // the jacket collar: a band round the back of the neck turning into the lapels
    P.push(lay(sheet(30, 3, (i, j) => {
      const a = 0.55 + (Math.PI * 2 - 1.1) * i / 29, f = Math.max(0, Math.cos(a)), y = [0.462, 0.48, 0.498][j] - 0.035 * f * [1, 0.6, 0.5][j];
      return [...ring(a, y, [0.02, 0.016, 0.014][j] + 0.004 * f), JACKET];
    }, (x, y, z) => [x, 0.3, z]), LAY.jacket));
  }
  // shirt collar: a stand band and the fold-down collar with points at the front
  P.push(lay(sheet(40, 3, (i, j) => {
    const a = 0.3 + (Math.PI * 2 - 0.6) * i / 39, y = [0.474, 0.487, 0.5][j];
    return [...ring(a, y, [0.0025, 0.004, 0.007][j]), COLLAR];
  }, (x, y, z) => [x, 0, z]), LAY.collar));
  P.push(lay(sheet(40, 3, (i, j) => {
    const a = 0.3 + (Math.PI * 2 - 0.6) * i / 39, f = Math.max(0, Math.cos(a)), pt = sm(0.75, 1, f);
    const y = [0.501, 0.486, 0.468 - 0.04 * pt][j];
    return [...ring(a, y, [0.009, 0.011, 0.006][j]), COLLAR];
  }, (x, y, z) => [x, 0.6, z]), LAY.collar));
  // stand-up collar (tracksuit, work jacket): open a little at the zip
  P.push(lay(sheet(40, 4, (i, j) => {
    const a = 0.12 + (Math.PI * 2 - 0.24) * i / 39, y = [0.466, 0.48, 0.494, 0.508][j];
    return [...ring(a, Math.min(y, 0.5), [0.004, 0.005, 0.006, 0.007][j]).map((v, k) => (k === 1 ? y : v)), COLLAR];
  }, (x, y, z) => [x, 0, z]), LAY.stand));
  // a hood lying on the upper back
  P.push(lay(tube(Array.from({ length: 13 }, (_, i) => { const a = -1.75 + 3.5 * i / 12; return [Math.sin(a) * 0.108, 0.452 - 0.02 * (1 - Math.cos(a)), -Math.cos(a) * 0.098 - 0.012]; }),
    Array.from({ length: 13 }, (_, i) => 0.01 + 0.026 * Math.sin(Math.PI * i / 12)), 14, [0, 1, 0], COLLAR, null, 0.55), LAY.hood));
  // hi-vis vest: armholes and neck cut out
  P.push(lay(loft(shellRows(0.0, 0.455, 22).map(([y, rx, rz, z]) => Y(y, rx, rz, z, torsoSq(y))), 34, (q) => {
    const [x, y] = q, ax = Math.abs(x);
    torsoShape(q, v, true, 0.009);
    if (y > 0.3 && ax > 0.128) return -1;
    if ((y > 0.38 && ax < 0.072 && q[2] > 0) || (y > 0.44 && ax < 0.07)) return -1;
    return VEST;
  }, { open0: true, open1: true, cutReg: VEST }), LAY.vest));
  // untucked hem: hangs over the waistband
  P.push(lay(loft([Y(0.04, .155, .104), Y(0.0, .163, .11), Y(-0.04, .172, .117), Y(-0.078, .178, .121), Y(-0.08, .174, .117), Y(-0.068, .17, .113)], 48, (q, k) => {
    if (v.fem) q[0] *= 1 + 0.06 * sm(0.02, -0.08, q[1]);
    torsoShape(q, v, true, 0.002, k < 4 ? 0.003 : 0);
    // clear of the hips when the body leans forward (the torso turns about the waist: the hem's front swings back into them)
    { const a = Math.atan2(q[0], q[2]), l = Math.hypot(q[0], q[2]) || 1, d = (0.006 + 0.007 * Math.max(0, Math.cos(a)) + 0.005 * Math.max(0, -Math.cos(a))) * sm(0.045, 0.0, q[1]); q[0] += q[0] / l * d; q[2] += q[2] / l * d; }
    return SHIRT;
  }, { open0: true, open1: true }), LAY.untuck));
  return P;
}
// ---------------------------------------------------------------------------------------------------------- pelvis, skirt
const PELVIS = [[0.075, .148, .100, 0], [0.062, .160, .107, 0], [0.03, .163, .108, 0], [0.0, .166, .107, -.002], [-0.04, .168, .104, -.006], [-0.08, .156, .096, -.01], [-0.105, .122, .082, -.012], [-0.122, .07, .06, -.012], [-0.13, .03, .03, -.012]];
function pelvisPieces(lv, v) {
  const hi = lv === 'hi', fem = v.fem || 0;
  const P = [loft(rowsFor(PELVIS, lv, 17, () => true, (i) => i % 2 === 0).map(([y, rx, rz, z]) => Y(y, rx, rz, z, 2.4)), hi ? 38 : lv === 'mid' ? 16 : 8, (q) => {
    const [x, y, z] = q, ax = Math.abs(x);
    if (fem) { q[0] *= 1 + 0.07 * sm(0.03, -0.06, y); if (z < 0) q[2] -= 0.008 * gs(((ax - 0.06) / 0.07) ** 2 + ((y + 0.06) / 0.06) ** 2); }
    if (hi && z < 0) q[2] -= 0.006 * gs(((ax - 0.06) / 0.06) ** 2 + ((y + 0.06) / 0.06) ** 2);   // seat
    return q[1] > 0.028 && q[1] < 0.066 && !hi ? BELT : PANTS;
  }, { cap1: [0, -0.132, -0.012] })];
  if (hi) {
    P.push(lay(loft([Y(0.068, .151, .103), Y(0.066, .153, .105), Y(0.028, .1555, .1065), Y(0.026, .153, .104)], 38, (q) => { if (fem) q[0] *= 1 + 0.07 * sm(0.03, -0.06, q[1]); return BELT; }, { open0: true, open1: true }), LAY.belt));
    P.push(lay(loft([Zr(0.104, .024, .017, 0.047, 6), Zr(0.119, .024, .017, 0.047, 6)], 12, () => BUCKLE), LAY.belt));
  }
  return P;
}
function skirtPieces(lv) {
  const hi = lv === 'hi';
  const rows = [[0.08, .158, .108], [0.06, .172, .118], [0.0, .182, .126], [-0.1, .196, .152], [-0.25, .22, .19], [-0.4, .26, .25], [-0.53, .28, .275], [-0.545, .282, .277], [-0.54, .276, .27]];
  const R = hi ? [...resample(rows.slice(0, 7), 24), rows[7], rows[8]] : lv === 'mid' ? rows.slice(0, 7) : rows.filter((_, i) => i % 2 === 0 && i < 7);
  return [loft(R.map(([y, rx, rz]) => Y(y, rx, rz)), hi ? 56 : lv === 'mid' ? 20 : 10, (q) => {
    if (hi) { const y = q[1], a = Math.atan2(q[0], q[2]), f = 0.012 * sm(-0.05, -0.5, y) * (Math.sin(a * 9 + Math.sin(a * 4) * 0.8) * 0.7 + Math.sin(a * 5 + 1) * 0.3), l = Math.hypot(q[0], q[2]) || 1; q[0] += q[0] / l * f; q[2] += q[2] / l * f; }
    return DRESS;
  }, { open1: true })];
}

// ---------------------------------------------------------------------------------------------------------- arms, hands
// Elbows and knees: the upper piece ends in a half ball round the joint, the lower one starts in a slightly smaller half ball
// round the same centre, so the two meet in one smooth surface at any bend (flat caps of the same size cut through each other
// in a jagged line). ball(yj, rx, rz, r, dir): rows of a half ball below (dir -1) or above (+1) the joint at yj
const ball = (yj, rx, rz, r, dir, z) => [30, 60, 80].map((d) => { const t = d * Math.PI / 180, c = Math.cos(t); const row = [yj + dir * r * Math.sin(t), rx * c, rz * c]; if (z !== undefined) row.push(z); return row; });
const UPPER = [[0.022, .024, .026], [0.013, .041, .044], [0, .051, .053], [-0.05, .052, .053], [-0.12, .048, .049], [-0.2, .045, .046], [-0.26, .042, .044], [-0.29, .04, .042], ...ball(-0.29, .04, .042, .04, -1)];
const FORE = [...ball(0, .0385, .0405, .039, 1).reverse(), [0, .0385, .0405], [-0.06, .045, .042], [-0.12, .04, .036], [-0.19, .032, .028], [-0.205, .031, .027], [-0.24, .027, .0225], [-0.255, .0262, .022], ...ball(-0.255, .0262, .022, .02, -1)];
// a profile row at height y, by linear interpolation (tables run top-down, as UPPER, or bottom-up, as TORSO); clamped at the ends
const lerpRow = (rows, y) => {
  for (let i = 0; i < rows.length - 1; i++) { const a = rows[i], b = rows[i + 1]; if ((y - a[0]) * (y - b[0]) <= 0 && a[0] !== b[0]) { const t = (y - a[0]) / (b[0] - a[0]); return a.map((v, k) => v + (b[k] - v) * t); } }
  const f = rows[0], l = rows[rows.length - 1]; return Math.abs(y - f[0]) < Math.abs(y - l[0]) ? f : l;
};
// a sleeve shell from y0 down to y1 around a limb profile; thickness d, flare at the end, a turned-in hem
function sleeve(rows, y0, y1, d, flare, n, m, reg, wr = 0.0015, hem = true, shape = null) {
  const R = [], top = rows[0][0] + 0.005 + d;
  for (let i = 0; i <= m; i++) {
    const y = y0 + (y1 - y0) * i / m, [, rx, rz] = lerpRow(rows, y), f = d + flare * sm(0.55, 1, i / m);
    R.push(Y(y, rx + f, rz + f));
  }
  const [, rx, rz] = lerpRow(rows, y1), f = d + flare;
  if (hem) R.push(Y(y1 - 0.003, rx + f - 0.002, rz + f - 0.002), Y(y1 + 0.008, rx + f - 0.005, rz + f - 0.005));
  else R.push(Y(y1 - 0.012, rx * 0.85, rz * 0.85));
  return loft(R, n, (q, k) => {
    if (shape) shape(q);                                            // over the muscles of the arm under it
    if (k >= 0 && k <= m && wr) {
      const a = Math.atan2(q[0], q[2]), w = wr * (hem ? 1 : 1 - sm(0.7, 1, k / m)) * wob(a * 2, q[1] * 40, 2.3), l = Math.hypot(q[0], q[2]) || 1; q[0] += q[0] / l * w; q[2] += q[2] / l * w; }
    return reg;
  }, { cap0: [0, top, 0], open1: true });
}
function armPieces(lv) {
  const hi = lv === 'hi', mid = lv === 'mid', reg = hi ? SKIN : ARM;
  // muscles (both arms share these meshes, so the shape is the same on either side in x): biceps in front, triceps behind,
  // the elbow narrow with its point behind; the forearm full below the elbow and flat at the wrist
  const push = (q, d) => { const l = Math.hypot(q[0], q[2]) || 1; q[0] += q[0] / l * d; q[2] += q[2] / l * d; };
  const upperShape = (q) => {
    if (lv === 'lo') return reg;
    const [x, y, z] = q, l = Math.hypot(x, z) || 1, cz = z / l, cx = Math.abs(x) / l;
    push(q, 0.0065 * gs(((y + 0.13) / 0.06) ** 2) * Math.max(0, cz) ** 1.5 + 0.005 * gs(((y + 0.1) / 0.07) ** 2) * Math.max(0, -cz) ** 1.5
      + 0.004 * gs(((y + 0.02) / 0.04) ** 2) * cx - 0.002 * gs(((y + 0.23) / 0.035) ** 2) * cx);
    if (z < 0) push(q, 0.004 * gs(((y + 0.285) / 0.02) ** 2) * gs((x / 0.02) ** 2));             // the point of the elbow
    return reg;
  };
  const foreShape = (q) => {
    if (lv === 'lo') return reg;
    const [x, y, z] = q, l = Math.hypot(x, z) || 1, cz = z / l, cx = Math.abs(x) / l;
    push(q, 0.006 * gs(((y + 0.06) / 0.055) ** 2) * (0.4 + 0.6 * cx) + 0.0025 * gs(((y + 0.05) / 0.05) ** 2) * Math.max(0, cz) - 0.003 * sm(-0.15, -0.22, y) * Math.abs(cz));
    return reg;
  };
  const upper = [loft(rowsFor(UPPER, lv, 22, (i) => i !== 3 && i !== 6, (i) => i % 2 === 0).map(([y, rx, rz]) => Y(y, rx, rz)), hi ? 28 : mid ? 8 : 5, upperShape, { cap0: [0, 0.026, 0], cap1: [0, -0.331, 0] })];
  upper[0].flatBelow = -0.292;
  const fore = [loft(rowsFor(FORE, lv, 24, (i) => i !== 4 && i !== 7 && i !== 10 && i !== 11, (i) => i % 2 === 1 || i === 12).map(([y, rx, rz]) => Y(y, rx, rz)), hi ? 28 : mid ? 8 : 5, foreShape, { cap0: [0, 0.04, 0], cap1: [0, -0.276, 0] })];
  fore[0].flatAbove = -0.002; fore[0].flatBelow = -0.257;
  if (hi) {
    upper.push(lay(sleeve(UPPER, 0.03, -0.135, 0.011, 0.003, 22, 8, SLEEVE, 0.0015, true, upperShape), LAY.short));
    upper.push(lay(sleeve(UPPER, 0.03, -0.3, 0.008, 0, 22, 14, SLEEVE, 0.0015, false, upperShape), LAY.long));
    upper.push(lay(sleeve(UPPER, 0.03, -0.305, 0.016, 0, 22, 14, JACKET, 0.002, false, upperShape), LAY.jacket));
    fore.push(lay(sleeve(FORE, 0.025, -0.228, 0.0075, 0.0025, 22, 12, SLEEVE, 0.0015, true, foreShape), LAY.long));
    fore.push(lay(sleeve(FORE, 0.025, -0.218, 0.0145, 0.002, 22, 12, JACKET, 0.002, true, foreShape), LAY.jacket));
  }
  return { upper, fore };
}
// right hand (palm towards -x, thumb forward); the left one is its mirror
function handPieces(lv) {
  const hi = lv === 'hi';
  if (!hi) {
    const mid = lv === 'mid', rows = mid ? [[0.01, .018, .026], [-0.02, .019, .034], [-0.05, .018, .04], [-0.08, .016, .041], [-0.092, .013, .036]] : [[0.01, .018, .026], [-0.05, .018, .04], [-0.12, .014, .036], [-0.16, .009, .024]];
    const hand = [loft(rows.map(([y, rx, rz]) => Y(y, rx, rz)), mid ? 8 : 6, () => SKIN, { cap1: mid ? [0, -0.096, 0] : [-0.004, -0.165, 0] })];
    if (mid) hand.push(tube([[0, -0.082, 0], [-0.006, -0.108, 0], [-0.016, -0.132, 0], [-0.03, -0.148, 0]], [0.038, 0.036, 0.032, 0.024], 8, [0, 0, 1], SKIN, null, 0.33));   // the fingers together
    hand.push(tube([[-0.004, -0.012, 0.026], [-0.014, -0.035, 0.042], [-0.022, -0.055, 0.05], [-0.028, -0.07, 0.052]], [0.011, 0.01, 0.009, 0.008], mid ? 5 : 4, [1, 0, 0]));
    return hand;
  }
  // palm: wrist → knuckles, flatter than wide, with the thumb's ball
  const palm = loft(resample([[0.026, .009, .012], [0.019, .016, .02], [0.008, .0185, .025], [-0.005, .019, .03], [-0.025, .018, .036], [-0.05, .0162, .0395], [-0.072, .015, .0405], [-0.082, .014, .039], [-0.088, .0115, .034]], 16).map(([y, rx, rz]) => Y(y, rx, rz, 0, 2.1)), 22, (q) => {
    const [x, y, z] = q;
    if (x < 0) q[0] -= 0.004 * gs(((z - 0.022) / 0.014) ** 2 + ((y + 0.028) / 0.02) ** 2);    // thenar (ball of the thumb)
    if (x > 0 && y < -0.07) q[0] += 0.0025 * (0.5 + 0.5 * Math.cos(z * 175));              // knuckles
    return SKIN;
  }, { cap0: [0, 0.028, 0], cap1: [0, -0.092, 0] });
  palm.flatAbove = 0.006;                                            // the wrist shaded as the forearm (no ledge)
  const hand = [palm];
  // fingers: three phalanges, knuckle bulges, nails on the back (+x)
  const finger = (zo, len, r, curl, spread) => {
    const pts = [], rad = [], seg = [0.45, 0.32, 0.23]; let a = 0.1, x = 0.002, y = -0.074, z = zo;
    pts.push([x, y, z]); rad.push(r * 1.05);
    for (let s = 0; s < 3; s++) {
      a += curl * [0.3, 0.38, 0.32][s];
      const l = len * seg[s];
      for (let k = 1; k <= 3; k++) {
        const f = k / 3; pts.push([x - Math.sin(a) * l * f, y - Math.cos(a) * l * f, z + spread * l * f]);
        rad.push(r * (1 - 0.07 * (s + f)) * (k === 3 && s < 2 ? 1.06 : 1));
      }
      x -= Math.sin(a) * l; y -= Math.cos(a) * l; z += spread * l;
    }
    const nP = pts.length;
    return tube(pts, rad, 8, [0, 0, 1], SKIN, (q, k, t) => (k >= nP - 3 && k < nP && Math.cos(t) > 0.35 ? NAIL : SKIN), 0.88);
  };
  [[0.024, 0.072, .0093, 1.05, 0.012], [0.008, 0.08, .0096, 1.18, 0.0], [-0.008, 0.076, .0092, 1.3, -0.008], [-0.0235, 0.06, .0082, 1.45, -0.02]].forEach(([zo, l, r, c, sp]) => hand.push(finger(zo, l, r, c, sp)));
  // thumb: from the palm's side, two joints, curling towards the fingers
  const tp = [[-0.004, -0.008, 0.02], [-0.009, -0.022, 0.031], [-0.015, -0.036, 0.04], [-0.021, -0.048, 0.045], [-0.027, -0.058, 0.046], [-0.032, -0.067, 0.044], [-0.035, -0.074, 0.04]];
  hand.push(tube(tp, [0.0118, 0.011, 0.0098, 0.0092, 0.0087, 0.0082, 0.0074], 12, [1, 0, 0], SKIN, (q, k, t) => (k >= 5 && k < 7 && Math.cos(t) < -0.3 ? NAIL : SKIN)));
  return hand;
}

// ---------------------------------------------------------------------------------------------------------- legs, shoes
const THIGH = [[0.04, .07, .075], [0, .088, .09], [-0.06, .088, .088], [-0.16, .08, .082], [-0.28, .068, .07], [-0.38, .058, .06], [-0.42, .053, .055], ...ball(-0.42, .053, .055, .053, -1)];
const SHIN = [...ball(0, .0515, .0535, .052, 1, 0).reverse(), [0, .0515, .0535, 0], [-0.06, .0525, .057, -0.003], [-0.14, .0515, .0565, -0.005], [-0.24, .05, .054, -0.003], [-0.33, .0495, .052, 0], [-0.37, .051, .053, 0], [-0.4, .053, .055, 0.003]];   // a straight trouser cut (the calf under it)
function legPieces(lv) {
  const hi = lv === 'hi', mid = lv === 'mid';
  const thigh = [loft(rowsFor(THIGH, lv, 26, (i) => true, (i) => i % 2 === 1 || i === 7).map(([y, rx, rz]) => Y(y, rx, rz)), hi ? 30 : mid ? 9 : 5, (q) => {
    if (hi) { const [x, y, z] = q, a = Math.atan2(x, z), l = Math.hypot(x, z) || 1, w = 0.0018 * wob(a * 1.5, y * 14, 0.7) + 0.003 * gs(((y + 0.42) / 0.035) ** 2) * Math.max(0, Math.cos(a)); q[0] += x / l * w; q[2] += z / l * w; }
    return PANTS;
  }, { cap0: [0, 0.05, 0], cap1: [0, -0.474, 0] })];
  thigh[0].flatBelow = -0.422;
  let shinRows = rowsFor(SHIN, lv, 26, (i) => true, (i) => i % 2 === 1 || i === 7);
  if (hi) shinRows = [...shinRows, [-0.404, .05, .052, 0.003], [-0.39, .047, .049, 0.002]];
  const n = shinRows.length;
  const shin = [loft(shinRows.map(([y, rx, rz, z]) => Y(y, rx, rz, z)), hi ? 30 : mid ? 9 : 5, (q, k) => {
    if (hi && k < n - 2) {                                            // drape, and the trouser leg bunching over the shoe
      const [x, y, z] = q, a = Math.atan2(x, z - 0.0), l = Math.hypot(x, z) || 1;
      const w = 0.0015 * wob(a * 1.5, y * 12, 3.1) + 0.0024 * sm(-0.3, -0.38, y) * Math.sin(y * 230 + Math.sin(a * 2) * 2) + 0.002 * gs(((y - 0.0) / 0.04) ** 2) * Math.max(0, Math.cos(a));
      q[0] += x / l * w; q[2] += z / l * w;
    }
    return PANTS;
  }, hi ? { cap0: [0, 0.053, 0], open1: true } : { cap0: [0, 0.053, 0], cap1: [0, -0.4, 0] })];
  shin[0].flatAbove = -0.002;
  return { thigh, shin };
}
const FOOT = [[-0.075, .028, .03, -0.045], [-0.068, .037, .043, -0.036], [-0.045, .042, .054, -0.026], [0.0, .044, .06, -0.02], [0.05, .047, .045, -0.035], [0.10, .047, .034, -0.046], [0.145, .041, .026, -0.053], [0.178, .031, .021, -0.057], [0.198, .017, .014, -0.059]];
function footPieces(lv) {
  const hi = lv === 'hi';
  const P = [loft(rowsFor(FOOT, lv, 22, (i) => true, (i) => i % 2 === 0).map(([z, rx, ry, cy]) => Zr(z, rx, ry, cy, 2.5)), hi ? 20 : lv === 'mid' ? 10 : 6, (q) => {
    const [x, y, z] = q;
    if (hi) {
      if (y < -0.064) { q[0] *= 1.07; if (y < -0.074) q[1] = Math.max(q[1], -0.08 + 0.008 * sm(0.13, 0.2, z)); }   // the sole: a welt, flat underneath, toe spring
      if (y > -0.04 && z > 0.0 && z < 0.12 && Math.abs(x) < 0.018) return LACE;
    }
    return q[1] < -0.066 ? SOLE : SHOE;
  }, { cap1: [0, -0.058, 0.204] })];
  return P;
}

// ---------------------------------------------------------------------------------------------------------- hats, pack
function hatPieces(lv) {
  const hi = lv === 'hi', n = (a, b, c) => (hi ? a : lv === 'mid' ? b : c), out = {};
  const sc = (P, k = 1.04) => { for (let i = 0; i < P.p.length; i += 3) { P.p[i] *= k; P.p[i + 1] = HEAD_C[1] + (P.p[i + 1] - HEAD_C[1]) * 1.01; P.p[i + 2] = HEAD_C[2] + (P.p[i + 2] - HEAD_C[2]) * k; } return P; };
  const rs = (rows, m) => (hi ? resample(rows, m) : rows);
  out.doppi = [sc(loft(rs([[0.146, .094, .108, 5], [0.17, .093, .107, 5], [0.2, .088, .1, 5], [0.218, .079, .09, 5], [0.226, .056, .064, 4]], 12).map(([y, a, b, q]) => Y(y, a, b, .012, q)), n(32, 12, 8), () => DOPPI, { cap1: [0, 0.228, 0.012] }))];
  const scarf = loft(sphereRings(n(44, 12, 8)), n(60, 16, 10), (q) => {
    const [x, y, z] = q, e = (x / 0.64) ** 2 + ((y + 0.1) / 0.66) ** 2, inn = sm(-0.05, 0.25, z) * sm(1.7, 0.85, e);
    headShape(q, { fem: 1 }, 0.016 + 0.007 * sm(0.3, -0.5, z) - 0.03 * inn);   // round the face it dips under the skin: a smooth edge
    if (y < -0.3 && z < 0.5) { q[1] -= 0.075 * sm(-0.3, -1, y); q[2] -= 0.025 * sm(-0.3, -1, y); }
    if (hi) { const w = 0.002 * Math.sin(Math.atan2(x, z) * 7 + y * 5) * sm(0, -0.8, y) * (1 - inn); q[0] += x * w * 8; q[2] += z * w * 8; }
    return z > 0.05 && e < 0.75 ? -1 : HAT;
  }, { cap0: [0, 1, 0], cap1: [0, -1, 0], cutReg: HAT });
  out.scarf = [scarf]; if (lv !== 'lo') out.scarf.push(loft([Y(0.02, .02, .016, -0.115), Y(0.0, .03, .024, -0.12), Y(-0.03, .022, .018, -0.115)], 10, () => HAT));
  const crown = loft(rs([[0.128, .1, .118, .014], [0.16, .1, .117, .012], [0.2, .091, .105, .008], [0.225, .068, .08, .006], [0.238, .034, .041, .006]], 14).map(([y, a, b, z]) => Y(y, a, b, z)), n(32, 12, 8), (q) => {
    if (hi) { const a = Math.atan2(q[0], q[2]); const s = 0.0012 * Math.max(0, Math.cos(a * 3)) * sm(0.14, 0.2, q[1]); q[0] += Math.sin(a) * s; q[2] += Math.cos(a) * s; }
    return HAT;
  }, { cap1: [0, 0.241, 0.006] });
  out.cap = [crown, loft([Zr(0.105, .083, .006, 0.142), Zr(0.14, .079, .006, 0.137), Zr(0.175, .066, .005, 0.128), Zr(0.193, .045, .004, 0.123)], n(20, 8, 6), () => VISOR)];
  out.police = [
    loft([Y(0.128, .1, .117, .012), Y(0.175, .101, .118, .012)], n(32, 12, 8), (q) => (q[2] > 0.1 && Math.abs(q[0]) < 0.018 ? BADGE : HAT)),
    loft(rs([[0.17, .098, .112, .015], [0.195, .124, .14, .022], [0.215, .127, .142, .024], [0.222, .1, .112, .024]], 8).map(([y, a, b, z]) => Y(y, a, b, z)), n(32, 12, 8), () => HAT),
    loft([Zr(0.1, .09, .006, 0.138), Zr(0.15, .08, .006, 0.128), Zr(0.18, .055, .004, 0.121)], n(20, 8, 6), () => VISOR)];
  // combat helmet: a dome cut above the ears, a slight rim
  out.helmet = [loft(rs([[0.11, .112, .128, .004], [0.115, .116, .133, .004], [0.15, .118, .134, .006], [0.192, .108, .123, .006], [0.228, .082, .094, .006], [0.252, .04, .046, .006]], 14).map(([y, a, b, z]) => Y(y, a, b, z)), n(36, 12, 8), () => HAT, { cap1: [0, 0.258, 0.006], cap0: [0, 0.135, 0.004] })];
  // scrub cap: a soft cap tied at the back
  out.scrubcap = [sc(loft(rs([[0.13, .094, .11, 3], [0.16, .094, .109, 3], [0.2, .089, .102, 3], [0.222, .076, .088, 3], [0.232, .05, .058, 2.5]], 12).map(([y, a, b, q]) => Y(y, a, b, .01, q)), n(32, 12, 8), () => HAT, { cap1: [0, 0.234, 0.01] }), 1.06)];
  // full-face respirator: a rubber shell over the face (the visor is drawn by the shader), a filter canister at the mouth
  const gm = [loft(sphereRings(n(24, 10, 6), hi ? 0.3 : 0), n(36, 14, 8), (q) => {
    const [x, y, z] = q;
    if (!(z > 0.12 && (x / 0.8) ** 2 + ((y + 0.12) / 0.86) ** 2 < 1)) return -1;
    headShape(q, { fem: 0 }, 0.012 + 0.012 * gs((x / 0.35) ** 2 + ((y + 0.48) / 0.3) ** 2) + 0.004 * sm(0.7, 0.95, (x / 0.8) ** 2 + ((y + 0.12) / 0.86) ** 2));
    return MASK;
  }, { cap0: [0, 1, 0], cap1: [0, -1, 0], cutReg: MASK, open0: true, open1: true })];
  const my = HEAD_C[1] - 0.5 * HS[1], mz = HEAD_C[2] + HS[2] + 0.028;
  gm.push(loft([Zr(mz - 0.01, .02, .02, my, 2), Zr(mz + 0.004, .03, .03, my - 0.004, 2), Zr(mz + 0.03, .031, .031, my - 0.012, 2), Zr(mz + 0.034, .026, .026, my - 0.013, 2)], n(20, 10, 6), () => FILTER, { cap1: [0, my - 0.013, mz + 0.036] }));
  out.gasmask = gm;
  return out;
}
// a knee-length coat below the waist (pelvis frame), open in front
function coatPieces(lv) {
  const hi = lv === 'hi', nu = hi ? 30 : lv === 'mid' ? 14 : 8, rows = hi ? 10 : lv === 'mid' ? 4 : 2;
  return [sheet(nu + 2, rows + 2, (i, j) => {
    const ii = Math.min(nu - 1, Math.max(0, i - 1)), jj = Math.min(rows, Math.max(0, j - 1)), t = jj / rows, y = 0.06 - 0.53 * t;
    const open = 0.3 + 0.25 * t, a = open + (Math.PI * 2 - 2 * open) * ii / (nu - 1);
    const rx = 0.178 + 0.05 * t, rz = 0.13 + 0.05 * t, sa = Math.sin(a), ca = Math.cos(a);
    let x = sa * rx, z = ca * rz - 0.004;
    if (hi) { const w = 0.006 * t * Math.sin(a * 5 + 1); x += sa * w; z += ca * w; }
    if (i === 0 || i === nu + 1 || j === rows + 1) { x *= 0.96; z *= 0.96; }
    return [x, y + (j === rows + 1 ? 0.01 : 0), z, JACKET];
  }, (x, y, z) => [x, 0, z])];
}
function packPieces(lv) {
  const hi = lv === 'hi';
  return [loft([Y(0.12, .1, .05, -0.17, 4), Y(0.14, .13, .068, -0.175, 4), Y(0.36, .13, .072, -0.178, 4), Y(0.4, .115, .06, -0.172, 4)], hi ? 28 : lv === 'mid' ? 14 : 8, () => PACK, { cap0: [0, 0.115, -0.17], cap1: [0, 0.41, -0.172] }),
    ...(lv !== 'lo' ? [loft([Y(0.16, .095, .02, -0.25, 4), Y(0.28, .095, .022, -0.252, 4)], 14, () => VISOR)] : [])];
}

// ---------------------------------------------------------------------------------------------------------- all segments
// level 'hi' | 'mid' | 'lo' → { segment key: BufferGeometry }
export function buildParts(lv) {
  const V0 = { fem: 0, zom: 0 }, VF = { fem: 1, zom: 0 }, VZ = { fem: 0, zom: 1 }, out = {};
  const tb = (x, y, z) => bendW(y);
  out.torso = morph(build(torsoPieces(lv, V0), (x, y, z) => (z > 0 && y > 0.22 ? 0.8 * sm(0.22, 0.4, y) : 0), tb), build(torsoPieces(lv, VF), null, tb), null);
  out.pelvis = morph(build(pelvisPieces(lv, V0)), build(pelvisPieces(lv, VF)), null);
  out.skirt = morph(build(skirtPieces(lv)));
  out.coat = morph(build(coatPieces(lv)));
  const hb = (x, y, z, r) => (r === TEETH || (Math.abs(y - (HEAD_C[1] - 0.47 * HS[1])) < 0.016 && z > 0.07 && Math.abs(x) < 0.032) ? 1 : y < HEAD_C[1] - 0.05 && z > 0.03 ? 0.7 : 0);
  out.head = morph(build(headPieces(lv, V0), hb), build(headPieces(lv, VF)), build(headPieces(lv, VZ)));
  out.hairS = morph(build(hairPieces(lv, false)));
  out.hairL = morph(build(hairPieces(lv, true, VF)));
  out.hairF = morph(build(hairPieces(lv, true, VF, true)));
  const hats = hatPieces(lv);
  for (const k in hats) out[k] = morph(build(hats[k]));
  const arms = armPieces(lv);
  out.upper = morph(build(arms.upper));
  out.fore = morph(build(arms.fore, (x, y) => (y < -0.15 ? 0.6 : 0)));
  const hand = handPieces(lv).filter(Boolean);
  out.handR = morph(build(hand, () => 0.8));
  out.handL = morph(build(hand.map(mirrorX), () => 0.8));
  const legs = legPieces(lv);
  out.thigh = morph(build(legs.thigh));
  out.shin = morph(build(legs.shin, (x, y) => (y < -0.3 ? 0.5 : 0)));
  out.foot = morph(build(footPieces(lv)));
  out.pack = morph(build(packPieces(lv)));
  return out;
}
