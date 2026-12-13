// Car bodies. Each type is a lofted shell: stations along the car (z, +z forward), a ring of 18 points around each (half the car,
// mirrored), so the surfaces run on without steps: sill, door, shoulder, belt, window frames, roof. The ends are rounded over
// with a fillet and closed by a face grid that carries the grille, lamps, plate and rear windows. Glass, lamps and grooves
// (door shut lines) are rows / stations of the same grid, set back a few millimetres, so frames and reveals are real geometry.
// Every model comes in two versions: near (glass separate and see-through, interior, door handles, mirrors, wipers) and far
// (one opaque mesh, few stations). Vertex attributes: position, normal, color, rm (roughness, metalness per vertex: paint,
// plastic, chrome, lenses and cloth share one material, see carMaterial).
import * as THREE from 'three';

// ------------------------------------------------------------------ materials per vertex
const RM = { paint: [0.3, 0.32], trim: [0.72, 0], gloss: [0.22, 0.1], chrome: [0.16, 1], lens: [0.1, 0.35], rubber: [0.9, 0],
  cloth: [0.95, 0], dash: [0.78, 0], plate: [0.45, 0.05], glassFar: [0.08, 0.55], rust: [0.95, 0.15], soot: [1, 0], metal: [0.42, 0.85] };
const C = { trim: 0x202224, rubber: 0x141516, groove: 0x0e0e0f, under: 0x18191a, liner: 0x121314, gloss: 0x0c0d0f, chrome: 0xc8ccd2,
  lensHead: 0xc2cad0, lensInd: 0xd88a2a, lensTail: 0xb3160f, lensTail2: 0x6e0d0a, housing: 0x3c4248, lensRev: 0xe8e8e8, plate: 0xeeeeea, plateTxt: 0x2a2c30, glassFar: 0x1d2730,
  seat: 0x2c2a28, seat2: 0x3a3733, dash: 0x1e1f21, door: 0x34332f, pillar: 0x6a6862, liner2: 0x8e8a82, floor: 0x1c1b1a, screen: 0x08090b };

const _c = new THREE.Color();
function lin(hex) { _c.setHex(hex); return [_c.r, _c.g, _c.b]; }

// triangle soup with per-vertex normal, colour and roughness / metalness
class Buf {
  constructor() { this.p = []; this.n = []; this.c = []; this.r = []; }
  v(p, n, c, rm) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]); this.r.push(rm[0], rm[1]); }
  // a triangle; degenerate ones (zero area) are dropped
  tri(a, b, c, na, nb, nc, col, rm) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-12) return;
    if (typeof col === 'function') { this.v(a, na, col(a, na), rm); this.v(b, nb, col(b, nb), rm); this.v(c, nc, col(c, nc), rm); return; }   // per-vertex colour
    this.v(a, na, col, rm); this.v(b, nb, col, rm); this.v(c, nc, col, rm);
  }
  // any three.js geometry, moved by matrix m, in one colour (or a function of the vertex position)
  geo(g, col, rm, m) {
    g = g.index ? g.toNonIndexed() : g.clone();
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 9) {
      const a = [P[i], P[i + 1], P[i + 2]], b = [P[i + 3], P[i + 4], P[i + 5]], c = [P[i + 6], P[i + 7], P[i + 8]];
      const cc = typeof col === 'function' ? col(a, b, c) : col;
      this.tri(a, b, c, [N[i], N[i + 1], N[i + 2]], [N[i + 3], N[i + 4], N[i + 5]], [N[i + 6], N[i + 7], N[i + 8]], cc, rm);
    }
    g.dispose();
  }
  append(o) { this.p.push(...o.p); this.n.push(...o.n); this.c.push(...o.c); this.r.push(...o.r); }
  get count() { return this.p.length / 3; }
  build(withColor = true) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    if (withColor) { g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('rm', new THREE.Float32BufferAttribute(this.r, 2)); }
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ------------------------------------------------------------------ helpers
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
// monotone cubic through [[z, y], ...] (sorted by z), flat outside
function curve(pts) {
  const n = pts.length, X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]);
  if (n === 1) return () => Y[0];
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1];
    let i = 0; while (x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * Y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
// small deterministic value noise (wrecks: rust, soot and dents)
function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t, h = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
const M4 = () => new THREE.Matrix4();
const at = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => M4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
// a rounded box (sides bevelled): an extruded rounded rectangle, w across x, h in y, d along z
function rbox(w, h, d, r = 0.02, seg = 2) {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
  s.moveTo(-x, -h / 2); s.lineTo(x, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -y); s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, h / 2, x, h / 2);
  s.lineTo(-x, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -h / 2, -x, -h / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-3, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r * 0.6, bevelSegments: seg, curveSegments: seg });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}
// a side profile (points in z, y) extruded across x from x0 to x1, bevelled
function profileX(pts, x0, x1, bevel = 0.02, seg = 2) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  const w = x1 - x0, b = Math.min(bevel, w / 4);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-3, w - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: seg, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); g.translate(x1 - b, 0, 0);
  return g;
}

// ------------------------------------------------------------------ ring rows (half section, bottom centre to top centre)
const UC = 0, UE = 1, SB = 2, SL = 3, LD = 4, SH = 5, UP = 6, BE = 7, F0 = 8, G0 = 9, GM = 10, G1 = 11, F1 = 12, RC = 13, RS = 14, RG = 15, RMID = 16, CN = 17;
const NR = 18;
const FAR_ROWS = [UC, SB, LD, SH, BE, G0, G1, RC, RG, CN];

// ------------------------------------------------------------------ the types
// Lengths in metres, z forward from the car's centre. Profiles are [z, y] points through monotone cubics:
//   sill: bottom line, shoulder: widest line, belt: hood / window line / deck, top: greenhouse top (windshield, roof, rear window)
//   cab: [ws windshield base, rf roof front, rb roof back, rw rear window base] (z), win: side window ranges, pil: black pillars,
//   doors: shut lines (z), handles: z of door handles, F / R: fillet radii of the front / rear ends {t, s, b},
//   head / tail: lamp depth around the corner, face: regions on the end faces (x half-width, mirrored), arches over the wheels.
function specFor(type) {
  const { L, W, H } = type, hw = W / 2, zf = L / 2, zr = -L / 2;
  const base = { tw: 0.2, rimR: 0.62, archGap: 0.06, shoulderIn: 0.05, tumble: 0.18, crownH: 0.05, crownR: 0.045, frame: 'paint',
    F: { t: 0.2, s: 0.26, b: 0.08 }, R: { t: 0.12, s: 0.2, b: 0.08 }, sillTrim: false, cladding: false, z0: zr, z1: zf, bpil: 'black' };
  const S = (o) => Object.assign({}, base, o);
  switch (type.id) {
    case 'sedan': return S({
      wr: 0.31, tw: 0.195, axF: 1.33, axR: -1.29, archGap: 0.05,
      sill: [[zr, 0.34], [zr + 0.3, 0.25], [zr + 0.6, 0.21], [zf - 0.6, 0.2], [zf - 0.3, 0.23], [zf, 0.29]],
      shoulder: [[zr, 0.8], [zr + 0.4, 0.8], [-0.5, 0.77], [0.8, 0.76], [zf - 0.5, 0.74], [zf - 0.3, 0.68], [zf, 0.63]],
      belt: [[zr, 0.965], [zr + 0.35, 0.995], [-1.3, 0.995], [0, 0.955], [1.15, 0.92], [1.6, 0.88], [zf - 0.25, 0.83], [zf, 0.8]],
      top: [[-1.3, 0.995], [-1.08, 1.2], [-0.78, 1.35], [-0.45, 1.405], [0, 1.42], [0.38, 1.395], [0.62, 1.3], [0.9, 1.11], [1.15, 0.92]],
      cab: [1.15, 0.4, -0.72, -1.3], win: [[0.03, 0.98], [-0.86, -0.05]], pil: [[-0.05, 0.03]], doors: [0.88, -0.01, -0.9], handles: [0.15, -0.72],
      hood: [zf - 0.2], boot: -1.32, tumble: 0.2, F: { t: 0.1, s: 0.12, b: 0.07 }, R: { t: 0.07, s: 0.1, b: 0.07 }, planF: { r: 0.5, a: 0.17 }, planR: { r: 0.4, a: 0.13 },
      head: 0.34, tail: 0.28, mirror: 1.0,
      face: { f: [
        { x0: 0.38, x1: 0.9, y0: 0.6, y1: 0.7, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.34, y0: 0.6, y1: 0.69, k: 'grille', inset: 0.02, bars: 2, chrome: 1 },
        { x0: 0, x1: 0.46, y0: 0.35, y1: 0.46, k: 'grille', inset: 0.03, bars: 1 },
        { x0: 0, x1: 0.26, y0: 0.48, y1: 0.58, k: 'plate', inset: -0.008 },
        { x0: 0.52, x1: 0.62, y0: 0.37, y1: 0.44, k: 'fog', inset: 0.01 },
      ], r: [
        { x0: 0.46, x1: 0.9, y0: 0.8, y1: 0.95, k: 'tail', inset: 0.008 },
        { x0: 0, x1: 0.26, y0: 0.6, y1: 0.71, k: 'plate', inset: 0.012 },
        { x0: 0, x1: 0.9, y0: 0.755, y1: 0.765, k: 'groove', inset: 0.004 },
        { x0: 0, x1: 0.9, y0: 0.32, y1: 0.38, k: 'trim', inset: -0.004 },
        { x0: 0.6, x1: 0.72, y0: 0.42, y1: 0.46, k: 'tail', inset: 0.004 },
      ] } });
    case 'hatch': return S({
      wr: 0.29, tw: 0.165, axF: 1.12, axR: -1.2, rimR: 0.6, archGap: 0.05,
      sill: [[zr, 0.38], [zr + 0.25, 0.25], [zr + 0.5, 0.2], [zf - 0.5, 0.2], [zf - 0.25, 0.23], [zf, 0.33]],
      shoulder: [[zr, 0.82], [-1.1, 0.8], [0, 0.77], [0.8, 0.75], [zf - 0.45, 0.73], [zf - 0.3, 0.68], [zf, 0.6]],
      belt: [[zr, 0.98], [zr + 0.16, 1.02], [-1.0, 1.02], [0, 0.97], [0.9, 0.94], [1.3, 0.87], [zf - 0.15, 0.79], [zf, 0.76]],
      top: [[-1.62, 1.02], [-1.55, 1.2], [-1.45, 1.36], [-1.25, 1.43], [-0.6, 1.45], [0.1, 1.44], [0.32, 1.38], [0.6, 1.17], [0.9, 0.94]],
      cab: [0.9, 0.2, -1.32, -1.62], win: [[-0.02, 0.8], [-0.95, -0.12], [-1.38, -1.08]], pil: [[-0.12, -0.02]], doors: [0.76, -0.07, -1.02], handles: [0.08, -0.85],
      hood: [zf - 0.18], tumble: 0.15, F: { t: 0.11, s: 0.12, b: 0.08 }, R: { t: 0.07, s: 0.1, b: 0.08 }, planF: { r: 0.45, a: 0.15 }, planR: { r: 0.3, a: 0.1 }, head: 0.4, tail: 0.18, mirror: 0.78,
      face: { f: [
        { x0: 0.36, x1: 0.8, y0: 0.6, y1: 0.73, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.32, y0: 0.62, y1: 0.7, k: 'grille', inset: 0.015, bars: 1, chrome: 1 },
        { x0: 0, x1: 0.36, y0: 0.27, y1: 0.43, k: 'grille', inset: 0.03, bars: 2 },
        { x0: 0, x1: 0.26, y0: 0.45, y1: 0.56, k: 'plate', inset: -0.008 },
      ], r: [
        { x0: 0, x1: 0.53, y0: 1.06, y1: 1.4, k: 'glass', inset: 0.012 },
        { x0: 0.48, x1: 0.8, y0: 0.8, y1: 1.02, k: 'tail', inset: 0.008 },
        { x0: 0, x1: 0.26, y0: 0.66, y1: 0.77, k: 'plate', inset: 0.012 },
        { x0: 0, x1: 0.8, y0: 0.29, y1: 0.36, k: 'trim', inset: -0.004 },
      ] } });
    case 'microvan': return S({
      wr: 0.26, tw: 0.15, axF: 1.02, axR: -0.84, rimR: 0.58, shoulderIn: 0.02, tumble: 0.06, crownH: 0.03, crownR: 0.035,
      sill: [[zr, 0.33], [zr + 0.2, 0.23], [zr + 0.45, 0.21], [zf - 0.4, 0.21], [zf - 0.15, 0.24], [zf, 0.3]],
      shoulder: [[zr, 0.78], [0, 0.76], [zf - 0.25, 0.74], [zf, 0.7]],
      belt: [[zr, 1.0], [0.6, 0.99], [1.32, 0.97], [1.45, 0.92], [zf - 0.12, 0.86], [zf, 0.84]],
      top: [[zr, 1.84], [zr + 0.25, 1.88], [0.2, 1.9], [0.62, 1.86], [0.92, 1.66], [1.2, 1.3], [1.32, 0.97]],
      cab: [1.32, 0.68, zr, zr], win: [[0.38, 1.17], [-0.62, 0.3], [-1.55, -0.7]], pil: [], doors: [1.2, 0.33, -0.66], handles: [0.42, -0.58],
      hood: [], frame: 'paint', bpil: 'paint', F: { t: 0.12, s: 0.1, b: 0.07 }, R: { t: 0.06, s: 0.07, b: 0.06 }, planF: { r: 0.25, a: 0.06 }, planR: { r: 0.15, a: 0.03 }, head: 0.1, tail: 0.06, mirror: 1.22, slide: 1,
      face: { f: [
        { x0: 0.4, x1: 0.65, y0: 0.6, y1: 0.73, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.34, y0: 0.6, y1: 0.73, k: 'grille', inset: 0.015, bars: 3 },
        { x0: 0, x1: 0.24, y0: 0.4, y1: 0.5, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 0.7, y0: 0.27, y1: 0.34, k: 'trim', inset: -0.006 },
      ], r: [
        { x0: 0, x1: 0.62, y0: 1.08, y1: 1.72, k: 'glass', inset: 0.012 },
        { x0: 0.58, x1: 0.7, y0: 0.62, y1: 0.9, k: 'tail', inset: 0.006 },
        { x0: 0, x1: 0.24, y0: 0.55, y1: 0.65, k: 'plate', inset: 0.01 },
        { x0: 0, x1: 0.7, y0: 0.27, y1: 0.33, k: 'trim', inset: -0.006 },
      ] } });
    case 'minitruck': return S({
      wr: 0.26, tw: 0.15, axF: 1.02, axR: -0.92, rimR: 0.58, shoulderIn: 0.02, tumble: 0.06, crownH: 0.03, crownR: 0.035,
      z0: 0.48, bed: { z0: zr, z1: 0.42, y: 0.74, h: 0.36 },
      sill: [[0.48, 0.24], [zf - 0.4, 0.22], [zf - 0.15, 0.25], [zf, 0.31]],
      shoulder: [[0.48, 0.77], [zf - 0.25, 0.74], [zf, 0.7]],
      belt: [[0.48, 0.99], [1.32, 0.97], [1.45, 0.92], [zf - 0.12, 0.86], [zf, 0.84]],
      top: [[0.48, 1.86], [0.62, 1.88], [0.86, 1.84], [1.05, 1.64], [1.22, 1.3], [1.32, 0.97]],
      cab: [1.32, 0.88, 0.48, 0.48], win: [[0.62, 1.2]], pil: [], doors: [1.22, 0.56], handles: [0.66],
      frame: 'paint', bpil: 'paint', F: { t: 0.12, s: 0.1, b: 0.07 }, R: { t: 0.05, s: 0.05, b: 0.05 }, planF: { r: 0.25, a: 0.06 }, planR: { r: 0.05, a: 0 }, head: 0.1, tail: 0, mirror: 1.24,
      face: { f: [
        { x0: 0.38, x1: 0.62, y0: 0.6, y1: 0.73, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.32, y0: 0.6, y1: 0.73, k: 'grille', inset: 0.015, bars: 3 },
        { x0: 0, x1: 0.24, y0: 0.4, y1: 0.5, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 0.68, y0: 0.27, y1: 0.34, k: 'trim', inset: -0.006 },
      ], r: [
        { x0: 0, x1: 0.42, y0: 1.32, y1: 1.62, k: 'glass', inset: 0.01 },
      ] } });
    case 'minibus': return S({
      wr: 0.36, tw: 0.2, axF: 1.72, axR: -1.4, rimR: 0.55, shoulderIn: 0.03, tumble: 0.07, crownH: 0.06, crownR: 0.05, dual: 1,
      sill: [[zr, 0.42], [zr + 0.3, 0.32], [zr + 0.6, 0.29], [zf - 0.6, 0.29], [zf - 0.25, 0.33], [zf, 0.42]],
      shoulder: [[zr, 0.98], [0, 0.98], [1.9, 0.98], [zf - 0.3, 0.86], [zf, 0.8]],
      belt: [[zr, 1.24], [1.5, 1.24], [1.92, 1.2], [2.2, 1.1], [zf - 0.12, 1.0], [zf, 0.97]],
      top: [[zr, 2.28], [zr + 0.3, 2.33], [0.6, 2.35], [1.2, 2.32], [1.45, 2.18], [1.7, 1.72], [1.92, 1.2]],
      cab: [1.92, 1.25, zr, zr], win: [[1.2, 1.78], [0.3, 0.98], [-0.6, 0.18], [-1.5, -0.72], [-2.5, -1.62]], pil: [], doors: [1.82, 1.12], doorsR: [1.06, 0.0], handles: [1.2], handlesR: [0.1],
      frame: 'black', bpil: 'black', F: { t: 0.14, s: 0.13, b: 0.09 }, R: { t: 0.08, s: 0.08, b: 0.07 }, planF: { r: 0.6, a: 0.16 }, planR: { r: 0.2, a: 0.04 }, head: 0.32, tail: 0.06, mirror: 1.84, bigMirror: 1,
      face: { f: [
        { x0: 0.5, x1: 0.92, y0: 0.82, y1: 0.95, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.46, y0: 0.62, y1: 0.92, k: 'grille', inset: 0.025, bars: 3 },
        { x0: 0, x1: 0.26, y0: 0.47, y1: 0.58, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 0.98, y0: 0.38, y1: 0.46, k: 'trim', inset: -0.006 },
      ], r: [
        { x0: 0.03, x1: 0.78, y0: 1.32, y1: 2.06, k: 'glass', inset: 0.012 },
        { x0: 0, x1: 0.012, y0: 0.44, y1: 2.15, k: 'groove', inset: 0.004 },
        { x0: 0.84, x1: 0.96, y0: 0.62, y1: 1.08, k: 'tail', inset: 0.006 },
        { x0: 0.05, x1: 0.31, y0: 0.62, y1: 0.73, k: 'plate', inset: 0.01 },
        { x0: 0, x1: 0.98, y0: 0.4, y1: 0.48, k: 'trim', inset: -0.008 },
      ] } });
    case 'suv': return S({
      wr: 0.37, tw: 0.225, axF: 1.38, axR: -1.33, rimR: 0.6, cladding: true, sillTrim: true, archGap: 0.07,
      sill: [[zr, 0.5], [zr + 0.35, 0.34], [zr + 0.6, 0.3], [zf - 0.6, 0.3], [zf - 0.3, 0.33], [zf, 0.44]],
      shoulder: [[zr, 0.96], [-1.2, 0.94], [0, 0.9], [0.9, 0.88], [zf - 0.35, 0.8], [zf, 0.74]],
      belt: [[zr, 1.1], [zr + 0.25, 1.14], [-1.5, 1.14], [0, 1.1], [1.1, 1.07], [1.55, 1.02], [zf - 0.2, 0.96], [zf, 0.93]],
      top: [[-2.12, 1.14], [-2.04, 1.38], [-1.92, 1.6], [-1.7, 1.69], [-0.5, 1.71], [0.3, 1.7], [0.5, 1.66], [0.78, 1.42], [1.1, 1.07]],
      cab: [1.1, 0.52, -1.82, -2.12], win: [[0.02, 0.95], [-0.95, -0.1], [-1.82, -1.08]], pil: [[-0.1, 0.02]], doors: [0.92, -0.04, -1.0], handles: [0.14, -0.84],
      hood: [zf - 0.22], tumble: 0.16, F: { t: 0.1, s: 0.12, b: 0.08 }, R: { t: 0.08, s: 0.1, b: 0.08 }, planF: { r: 0.5, a: 0.16 }, planR: { r: 0.35, a: 0.1 }, head: 0.4, tail: 0.24, mirror: 0.98, rails: 1,
      face: { f: [
        { x0: 0.46, x1: 0.94, y0: 0.76, y1: 0.89, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.42, y0: 0.66, y1: 0.88, k: 'grille', inset: 0.025, bars: 3, chrome: 1 },
        { x0: 0, x1: 0.26, y0: 0.5, y1: 0.61, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 0.95, y0: 0.36, y1: 0.47, k: 'trim', inset: -0.006 },
        { x0: 0.62, x1: 0.74, y0: 0.5, y1: 0.58, k: 'fog', inset: 0.01 },
      ], r: [
        { x0: 0, x1: 0.62, y0: 1.2, y1: 1.6, k: 'glass', inset: 0.012 },
        { x0: 0.6, x1: 0.94, y0: 0.92, y1: 1.1, k: 'tail', inset: 0.008 },
        { x0: 0, x1: 0.26, y0: 0.74, y1: 0.85, k: 'plate', inset: 0.012 },
        { x0: 0, x1: 0.95, y0: 0.36, y1: 0.48, k: 'trim', inset: -0.006 },
      ] } });
    case 'pickup': return S({
      wr: 0.38, tw: 0.22, axF: 1.55, axR: -1.5, rimR: 0.6, sillTrim: true, archGap: 0.07,
      bedOpen: [zr, -0.52], bed: { z0: zr + 0.05, z1: -0.55, y: 0.8, inner: 1 },
      sill: [[zr, 0.5], [zr + 0.25, 0.38], [zr + 0.5, 0.33], [zf - 0.6, 0.33], [zf - 0.3, 0.36], [zf, 0.46]],
      shoulder: [[zr, 0.98], [-0.6, 0.97], [0.9, 0.9], [zf - 0.35, 0.84], [zf, 0.78]],
      belt: [[zr, 1.1], [-0.6, 1.1], [0, 1.08], [1.15, 1.06], [1.6, 1.0], [zf - 0.2, 0.96], [zf, 0.93]],
      top: [[-0.52, 1.1], [-0.47, 1.6], [-0.4, 1.67], [0, 1.7], [0.5, 1.68], [0.68, 1.6], [0.9, 1.36], [1.15, 1.06]],
      cab: [1.15, 0.58, -0.4, -0.52], win: [[-0.4, 1.0]], pil: [], doors: [0.98, -0.47], handles: [-0.25],
      hood: [zf - 0.22], tumble: 0.14, F: { t: 0.1, s: 0.12, b: 0.08 }, R: { t: 0.04, s: 0.06, b: 0.06 }, planF: { r: 0.5, a: 0.15 }, planR: { r: 0.12, a: 0.02 }, head: 0.38, tail: 0.04, mirror: 1.02,
      face: { f: [
        { x0: 0.48, x1: 0.9, y0: 0.78, y1: 0.9, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.44, y0: 0.66, y1: 0.89, k: 'grille', inset: 0.025, bars: 2, chrome: 1 },
        { x0: 0, x1: 0.26, y0: 0.5, y1: 0.61, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 0.92, y0: 0.4, y1: 0.48, k: 'trim', inset: -0.006 },
      ], r: [
        { x0: 0.8, x1: 0.9, y0: 0.72, y1: 1.02, k: 'tail', inset: 0.006 },
        { x0: 0, x1: 0.26, y0: 0.6, y1: 0.71, k: 'plate', inset: 0.01 },
        { x0: 0, x1: 0.9, y0: 0.4, y1: 0.5, k: 'chrome', inset: -0.03 },
        { x0: 0, x1: 0.92, y0: 0.53, y1: 0.54, k: 'groove', inset: 0.004 },
        { x0: 0.1, x1: 0.2, y0: 0.98, y1: 1.02, k: 'trim', inset: 0.006 },
      ] } });
    case 'lorry': return S({
      wr: 0.44, tw: 0.24, axF: 2.3, axR: -1.2, rimR: 0.55, shoulderIn: 0.03, tumble: 0.08, crownH: 0.03, crownR: 0.05, dual: 1, archGap: 0.08,
      z0: 1.58, cabW: 2.06, box: { z0: zr, z1: 1.5, y0: 1.12, y1: H }, chassis: 1,
      sill: [[1.58, 0.6], [3.0, 0.6], [zf, 0.5]],
      shoulder: [[1.58, 1.14], [zf, 1.1]],
      belt: [[1.58, 1.42], [3.1, 1.42], [zf, 1.38]],
      top: [[1.58, 2.5], [1.8, 2.54], [2.85, 2.54], [3.02, 2.47], [3.1, 2.2], [3.18, 1.42]],
      cab: [3.18, 2.92, 1.58, 1.58], win: [[2.08, 3.0]], pil: [], doors: [3.0, 1.9], handles: [2.1],
      frame: 'black', bpil: 'black', F: { t: 0.06, s: 0.08, b: 0.05 }, R: { t: 0.06, s: 0.06, b: 0.05 }, planF: { r: 0.3, a: 0.06 }, planR: { r: 0.05, a: 0 }, head: 0.12, tail: 0, mirror: 3.02, bigMirror: 1,
      face: { f: [
        { x0: 0.62, x1: 0.92, y0: 0.82, y1: 1.0, k: 'head', inset: 0.015 },
        { x0: 0, x1: 0.56, y0: 0.88, y1: 1.3, k: 'grille', inset: 0.025, bars: 4 },
        { x0: 0, x1: 0.26, y0: 0.66, y1: 0.77, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 1.02, y0: 0.5, y1: 0.64, k: 'trim', inset: -0.02 },
      ], r: [] } });
    // ---- service vehicles (cartypes.js special): parts in specialParts
    case 'guardtruck': return S({       // armoured tactical truck on a heavy pickup chassis: short bonnet, tall armoured box, turret
      wr: 0.5, tw: 0.34, axF: 1.95, axR: -1.85, rimR: 0.55, archGap: 0.09, cladding: true, sillTrim: true, rim: 0x3c3c3c, seatUp: 0.2,
      shoulderIn: 0.02, tumble: 0.05, crownH: 0.02, crownR: 0.025, frame: 'paint', bpil: 'paint', matte: 1,
      sill: [[zr, 0.78], [zr + 0.3, 0.64], [zr + 0.6, 0.6], [zf - 0.6, 0.6], [zf - 0.3, 0.66], [zf, 0.82]],
      shoulder: [[zr, 1.35], [0, 1.35], [zf - 0.3, 1.32], [zf, 1.28]],
      belt: [[zr, 1.9], [0.05, 1.9], [0.3, 1.62], [1.75, 1.62], [zf - 0.15, 1.5], [zf, 1.46]],
      top: [[zr, 2.4], [zr + 0.12, 2.46], [1.28, 2.47], [1.42, 2.44], [1.5, 2.3], [1.62, 2.0], [1.75, 1.62]],
      cab: [1.75, 1.45, zr, zr], win: [[0.66, 1.32], [-0.95, -0.35], [-2.4, -1.8]], pil: [], doors: [1.42, 0.55, -0.05, -1.25], handles: [0.68, -1.1],
      hood: [zf - 0.12], F: { t: 0.06, s: 0.05, b: 0.05 }, R: { t: 0.05, s: 0.04, b: 0.05 }, planF: { r: 0.12, a: 0.03 }, planR: { r: 0.06, a: 0.01 },
      head: 0, tail: 0, mirror: 1.55, bigMirror: 1, grilleWin: [1, 2], ports: [[-0.65, 1.55], [-2.75, 1.6], [-1.5, 1.6]], emblem: [0.98, 1.58, 0.14], number: ['07', -2.1, 1.58, 0.13],
      face: { f: [
        { x0: 0.7, x1: 0.98, y0: 1.12, y1: 1.3, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.56, y0: 0.95, y1: 1.4, k: 'grille', inset: 0.03, bars: 3 },
        { x0: 0, x1: 0.26, y0: 0.82, y1: 0.92, k: 'plate', inset: -0.008 },
      ], r: [
        { x0: 0, x1: 0.26, y0: 0.9, y1: 1.0, k: 'plate', inset: 0.01 },
        { x0: 0, x1: 0.012, y0: 0.85, y1: 2.3, k: 'groove', inset: 0.004 },
        { x0: 0.18, x1: 0.48, y0: 1.85, y1: 2.12, k: 'glass', inset: 0.012 },
        { x0: 1.0, x1: 1.1, y0: 1.0, y1: 1.32, k: 'tail', inset: 0.006 },
        { x0: 0.6, x1: 0.62, y0: 0.85, y1: 2.3, k: 'groove', inset: 0.004 },
      ] } });
    case 'guard4x4': return S({         // armoured 4x4 patrol car: long squared bonnet, slab sides, four doors, mesh over the windows
      wr: 0.5, tw: 0.34, axF: 1.72, axR: -1.68, rimR: 0.55, archGap: 0.09, cladding: true, sillTrim: true, rim: 0x3c3c3c, seatUp: 0.2,
      shoulderIn: 0.02, tumble: 0.06, crownH: 0.02, crownR: 0.025, frame: 'paint', bpil: 'paint', matte: 1,
      sill: [[zr, 0.78], [zr + 0.3, 0.62], [zr + 0.6, 0.56], [zf - 0.6, 0.56], [zf - 0.3, 0.62], [zf, 0.8]],
      shoulder: [[zr, 1.3], [0, 1.3], [zf - 0.3, 1.28], [zf, 1.24]],
      belt: [[zr, 1.58], [0.95, 1.55], [zf - 0.2, 1.46], [zf, 1.42]],
      top: [[zr, 2.2], [zr + 0.1, 2.26], [0, 2.28], [0.5, 2.27], [0.6, 2.2], [0.78, 1.9], [0.95, 1.55]],
      cab: [0.95, 0.58, zr, zr], win: [[-0.25, 0.55], [-1.45, -0.5], [-2.45, -1.8]], pil: [], doors: [0.95, -0.38, -1.6], handles: [-0.22, -1.45],
      hood: [zf - 0.1], F: { t: 0.06, s: 0.05, b: 0.05 }, R: { t: 0.05, s: 0.05, b: 0.05 }, planF: { r: 0.15, a: 0.03 }, planR: { r: 0.1, a: 0.02 },
      head: 0, tail: 0, mirror: 0.85, grilleWin: [0, 1, 2], emblem: [0.3, 1.42, 0.12], number: ['352', -0.05, 1.42, 0.11], bulge: 1, bullbar: 1,
      face: { f: [
        { x0: 0, x1: 0.44, y0: 0.95, y1: 1.36, k: 'grille', inset: 0.03 },
        { x0: 0, x1: 0.26, y0: 0.82, y1: 0.92, k: 'plate', inset: -0.008 },
      ], r: [
        { x0: 0.15, x1: 0.55, y0: 1.72, y1: 2.05, k: 'glass', inset: 0.012 },
        { x0: 0, x1: 0.26, y0: 0.9, y1: 1.0, k: 'plate', inset: 0.01 },
        { x0: 0.95, x1: 1.08, y0: 1.05, y1: 1.3, k: 'tail', inset: 0.006 },
        { x0: 0.88, x1: 0.9, y0: 0.85, y1: 2.12, k: 'groove', inset: 0.004 },
      ] } });
    case 'ambulance': return S({        // high-roof panel van: semi-bonnet, sliding side door, twin rear doors, red band, light bar
      wr: 0.36, tw: 0.21, axF: 1.85, axR: -1.55, rimR: 0.58, shoulderIn: 0.03, tumble: 0.07, crownH: 0.04, crownR: 0.04, band: [SH, UP, 0xc4161c],
      sill: [[zr, 0.45], [zr + 0.3, 0.36], [zr + 0.6, 0.33], [zf - 0.6, 0.33], [zf - 0.25, 0.37], [zf, 0.46]],
      shoulder: [[zr, 1.0], [0, 1.0], [2.0, 0.99], [zf - 0.3, 0.88], [zf, 0.82]],
      belt: [[zr, 1.28], [1.55, 1.28], [1.95, 1.22], [2.25, 1.1], [zf - 0.12, 1.02], [zf, 0.99]],
      top: [[zr, 2.55], [zr + 0.3, 2.6], [0.8, 2.62], [1.3, 2.58], [1.55, 2.4], [1.8, 1.75], [1.95, 1.22]],
      cab: [1.95, 1.4, zr, zr], win: [[1.2, 1.85], [0.12, 0.85]], pil: [], doors: [1.88, 1.12, 0.98, -0.05], handles: [1.2, 0.08],
      frame: 'paint', bpil: 'paint', F: { t: 0.14, s: 0.13, b: 0.09 }, R: { t: 0.08, s: 0.06, b: 0.07 }, planF: { r: 0.55, a: 0.15 }, planR: { r: 0.15, a: 0.03 },
      head: 0.3, tail: 0.05, mirror: 1.86, bigMirror: 1, lightbar: [1.15, 1.3, 1], number: ['03', -1.0, 1.75, 0.3, 0xc4161c], numberR: ['03', 1.2, 0.36, 0xc4161c], stretcher: 1,
      face: { f: [
        { x0: 0.52, x1: 0.9, y0: 0.82, y1: 0.95, k: 'head', inset: 0.012 },
        { x0: 0, x1: 0.46, y0: 0.62, y1: 0.92, k: 'grille', inset: 0.025, bars: 3 },
        { x0: 0, x1: 0.26, y0: 0.47, y1: 0.58, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 0.98, y0: 0.38, y1: 0.46, k: 'trim', inset: -0.006 },
      ], r: [
        { x0: 0.08, x1: 0.72, y0: 1.62, y1: 2.12, k: 'glass', inset: 0.012 },
        { x0: 0, x1: 0.012, y0: 0.46, y1: 2.4, k: 'groove', inset: 0.004 },
        { x0: 0.82, x1: 0.94, y0: 0.7, y1: 1.3, k: 'tail', inset: 0.006 },
        { x0: 0.05, x1: 0.31, y0: 0.6, y1: 0.71, k: 'plate', inset: 0.01 },
        { x0: 0, x1: 0.98, y0: 0.38, y1: 0.48, k: 'trim', inset: -0.008 },
      ] } });
    case 'firetruck': return S({        // medium fire engine: red crew cab over the engine, locker body with roll-up shutters, roof ladder
      wr: 0.48, tw: 0.3, axF: 2.75, axR: -1.75, rimR: 0.55, shoulderIn: 0.03, tumble: 0.06, crownH: 0.03, crownR: 0.05, dual: 1, archGap: 0.08,
      z0: 1.45, cabW: 2.36, fire: { z0: zr, z1: 1.38, y0: 1.0, y1: 2.78 }, band: [UP, BE, 0xeeeeea], seatUp: 0,
      sill: [[1.45, 0.75], [3.0, 0.75], [zf, 0.62]],
      shoulder: [[1.45, 1.3], [zf, 1.26]],
      belt: [[1.45, 1.68], [3.3, 1.68], [zf, 1.62]],
      top: [[1.45, 2.72], [1.65, 2.78], [3.15, 2.78], [3.32, 2.7], [3.4, 2.35], [3.48, 1.66]],
      cab: [3.48, 3.2, 1.45, 1.45], win: [[2.42, 3.25], [1.6, 2.18]], pil: [], doors: [3.35, 2.28, 1.52], handles: [2.45, 1.65],
      frame: 'black', bpil: 'paint', F: { t: 0.06, s: 0.08, b: 0.05 }, R: { t: 0.06, s: 0.06, b: 0.05 }, planF: { r: 0.3, a: 0.06 }, planR: { r: 0.05, a: 0 },
      head: 0.1, tail: 0, mirror: 3.3, bigMirror: 1, lightbar: [3.0, 1.6, 2], number: ['01', 1.9, 1.08, 0.2, 0xeeeeea],
      face: { f: [
        { x0: 0.7, x1: 1.0, y0: 0.95, y1: 1.12, k: 'head', inset: 0.015 },
        { x0: 0, x1: 0.6, y0: 1.0, y1: 1.45, k: 'grille', inset: 0.025, bars: 4 },
        { x0: 0, x1: 0.26, y0: 0.82, y1: 0.93, k: 'plate', inset: -0.008 },
        { x0: 0, x1: 1.16, y0: 0.64, y1: 0.8, k: 'chrome', inset: -0.02 },
      ], r: [] } });
  }
  return specFor({ ...type, id: 'sedan' });
}

// ------------------------------------------------------------------ the loft
function makeShape(type, sp) {
  const { W } = type, hw = (sp.cabW || W) / 2;
  const sill = curve(sp.sill), shoulder = curve(sp.shoulder), belt = curve(sp.belt), top = curve(sp.top);
  const [zws, zrf, zrb, zrw] = sp.cab;
  const arches = [sp.axF, sp.axR].map((z) => ({ z, r: sp.wr + sp.archGap })).filter((a) => a.z - a.r < sp.z1 && a.z + a.r > sp.z0);
  const hRef = Math.max(0.3, top((zrf + zrb) / 2) - belt((zrf + zrb) / 2));
  // half width at the shoulder: a little less toward the ends (plan view)
  // plan view: the corners round in over the last pr metres by up to pa (elliptical), the same for every row
  const pf = sp.planF || { r: 0.45, a: 0.15 }, pr = sp.planR || { r: 0.35, a: 0.11 };
  const ell = (d, P) => (d <= 0 ? 0 : P.a * (1 - Math.sqrt(Math.max(0, 1 - (d / P.r) ** 2))));
  const wS = (z) => hw - ell(z - (sp.z1 - pf.r), pf) - ell((sp.z0 + pr.r) - z, pr);
  const yT = (z) => (z <= zws + 1e-6 && z >= zrw - 1e-6 ? Math.max(belt(z), top(z)) : belt(z));
  const archY = (z) => { let y = -1; for (const a of arches) { const d = Math.abs(z - a.z); if (d < a.r) y = Math.max(y, sp.wr + Math.sqrt(a.r * a.r - d * d)); } return y; };
  // the ring at z: 18 points [x, y]
  function ring(z) {
    const yb0 = sill(z), ys = shoulder(z), yB = belt(z), yt = yT(z), hG = Math.max(0, yt - yB), w = wS(z), wB = w - sp.shoulderIn;
    const ab = Math.max(yb0, archY(z)), yb = Math.min(ab, ys - 0.03);
    const xg = (h) => wB - 0.012 - sp.tumble * h / hRef, wT = xg(hG);
    const g = (v, f) => Math.min(v, hG * f);
    const cr = (x, c) => c * (1 - (x / Math.max(wT, 0.1)) ** 2);
    const crown = hG > 0.05 ? sp.crownR : sp.crownH;
    const drop = Math.min(0.012, hG * 0.1);
    const yR = (x) => yt + cr(x, crown);
    const p = new Array(NR);
    const tuck = 0.035 * clamp((ys - yb) / Math.max(0.05, ys - yb0), 0, 1) ** 2;
    p[UC] = [0, yb]; p[UE] = [w - 0.1, yb]; p[SB] = [w - 0.006 - (tuck - 0.006 * (tuck / 0.035)), yb]; p[SL] = [w - 0.006, yb + Math.min(0.05, (ys - yb) * 0.3)];
    p[LD] = [w - 0.003, yb + (ys - yb) * 0.55]; p[SH] = [w, ys]; p[UP] = [w - 0.014, ys + (yB - ys) * 0.55]; p[BE] = [wB, yB];
    const hF0 = g(0.012, 0.08), hG0 = g(0.032, 0.2), hG1 = hG - g(0.07, 0.4), hF1 = hG - g(0.035, 0.2);
    p[F0] = [xg(hF0), yB + hF0]; p[G0] = [xg(hG0), yB + hG0]; p[GM] = [xg((hG0 + hG1) / 2), yB + (hG0 + hG1) / 2]; p[G1] = [xg(hG1), yB + hG1]; p[F1] = [xg(hF1), yB + hF1];
    const xRC = wT - 0.03, xRS = wT - 0.036, xRG = wT - 0.075;
    p[RC] = [xRC, yR(xRC) - drop]; p[RS] = [xRS, yR(xRS) - drop * 0.6]; p[RG] = [xRG, yR(xRG)]; p[RMID] = [wT * 0.5, yR(wT * 0.5)]; p[CN] = [0, yR(0)];
    return { p, hG, yB, ys, w };
  }
  return { ring, arches, wS, belt, shoulder, sill, yT, top, hRef, zws, zrf, zrb, zrw };
}

// 2D outward normals of a half ring (by neighbours, skipping coincident points)
function ringNormals(p) {
  const n = [];
  for (let j = 0; j < p.length; j++) {
    if (j === 0) { n.push([0, -1]); continue; }
    if (j === p.length - 1) { n.push([0, 1]); continue; }
    let a = j - 1, b = j + 1;
    while (a > 0 && Math.hypot(p[a][0] - p[j][0], p[a][1] - p[j][1]) < 1e-4) a--;
    while (b < p.length - 1 && Math.hypot(p[b][0] - p[j][0], p[b][1] - p[j][1]) < 1e-4) b++;
    const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], l = Math.hypot(dx, dy) || 1;
    n.push([dy / l, -dx / l]);
  }
  return n;
}

// station z positions: key lines (doors, windows, lamps, arches) and a fill; fillets are added separately
function stations(sp, sh, lod) {
  const z0 = sp.z0, z1 = sp.z1, RF = Math.max(sp.F.t, sp.F.s, sp.F.b), RR = Math.max(sp.R.t, sp.R.s, sp.R.b);
  const a = z0 + RR + 0.002, b = z1 - RF - 0.002, Z = [a, b];
  const d = 0.022, gap = 0.006;
  const add = (z) => { if (z > a && z < b) Z.push(z); };
  const [zws, zrf, zrb, zrw] = sp.cab;
  const glassRange = (lo, hi) => { add(lo); add(hi); if (!lod) { add(lo + d); add(hi - d); } };
  if (zrf < zws - 0.05) glassRange(zrf, zws);
  if (zrw < zrb - 0.05) glassRange(zrw, zrb);
  for (const [lo, hi] of sp.win) glassRange(lo, hi);
  for (const [lo, hi] of sp.pil) { add(lo); add(hi); }
  add(zws); add(zrf); add(zrb); add(zrw);
  if (!lod) {
    for (const z of [...sp.doors, ...(sp.doorsR || [])]) { add(z - gap); add(z); add(z + gap); }
    sp.hood = (sp.hood || []).filter((z) => z < b - 0.01); if (sp.boot && sp.boot < a + 0.01) sp.boot = 0;
    for (const z of sp.hood) { add(z - gap); add(z); add(z + gap); }
    if (sp.boot) { add(sp.boot - gap); add(sp.boot); add(sp.boot + gap); }
    if (sp.head) add(z1 - sp.head); if (sp.tail) add(z0 + sp.tail);
  }
  if (sp.bedOpen) { add(sp.bedOpen[1]); add(sp.bedOpen[1] + 0.05); }
  for (const ar of sh.arches) {
    const n = lod ? 3 : 12;
    for (let k = 0; k <= n; k++) add(ar.z + ar.r * Math.cos(k * Math.PI / n));
    if (!lod) { add(ar.z + ar.r + 0.012); add(ar.z - ar.r - 0.012); }
  }
  Z.sort((p, q) => p - q);
  // fill long gaps (curved profiles need stations)
  const out = [], step = lod ? 0.9 : 0.22;
  for (let i = 0; i < Z.length; i++) {
    if (out.length && Z[i] - out[out.length - 1] < 0.0015) continue;
    if (out.length) { const prev = out[out.length - 1], g = Z[i] - prev, n = Math.floor(g / step); for (let k = 1; k <= n; k++) out.push(prev + g * k / (n + 1)); }
    out.push(Z[i]);
  }
  return out;
}

// ------------------------------------------------------------------ building a model
// opts: { lod: 0 near / 1 far, wreck }
// A car that is not a wreck takes its colour only as the colour (and roughness / metalness) of its paint vertices: it is built once
// per type and detail in a reference colour and repainted (a build is 10-35 ms, a repaint about one; parked cars of a new type and
// colour stalled the frame they came in). Wrecks, the yellow taxi (its markings) and service vehicles are built as before.
const REF_PAINT = 0x3d6b8a, refCars = new Map();
export function buildPainted(type, color, wreck, lod) {
  if (wreck || type.special || color === 0xd8b020 || color === REF_PAINT) return buildCar(type, color, wreck, lod);
  const key = type.id + ':' + lod; let R = refCars.get(key); if (!R) refCars.set(key, R = buildCar(type, REF_PAINT, false, lod));
  const B = R.body, C = B.attributes.color.array, M = B.attributes.rm.array, f = lin(REF_PAINT).map(Math.fround), to = lin(color);
  const rm0 = [M[0], M[1]]; let pi = -1;                     // the paint's roughness / metalness: those of the first paint vertex
  for (let v = 0; v < C.length / 3; v++) if (C[v * 3] === f[0] && C[v * 3 + 1] === f[1] && C[v * 3 + 2] === f[2]) { pi = v; break; }
  if (pi < 0) return buildCar(type, color, wreck, lod);
  rm0[0] = M[pi * 2]; rm0[1] = M[pi * 2 + 1];
  const matte = Math.abs(rm0[0] - 0.66) < 1e-6, light = color === 0xe8e8e4 || color === 0xc8c0a8 || color === 0xeeeeea;
  const rmTo = matte ? rm0 : light ? [0.32, 0.12] : RM.paint;
  const c = new Float32Array(C), r = new Float32Array(M);
  for (let v = 0; v < c.length / 3; v++) if (C[v * 3] === f[0] && C[v * 3 + 1] === f[1] && C[v * 3 + 2] === f[2] && M[v * 2] === rm0[0] && M[v * 2 + 1] === rm0[1]) {
    c[v * 3] = to[0]; c[v * 3 + 1] = to[1]; c[v * 3 + 2] = to[2]; r[v * 2] = rmTo[0]; r[v * 2 + 1] = rmTo[1];
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', B.attributes.position); g.setAttribute('normal', B.attributes.normal);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('rm', new THREE.BufferAttribute(r, 2));
  if (B.index) g.setIndex(B.index); g.boundingSphere = B.boundingSphere && B.boundingSphere.clone(); g.boundingBox = B.boundingBox && B.boundingBox.clone();
  return { ...R, body: g, S: { ...R.S } };
}
export function buildCar(type, color, wreck, lod) {
  if (type.Lb) type = { ...type, L: type.Lb };            // the body's length (L also counts bumpers, racks and the spare wheel)
  const sp = specFor(type), sh = makeShape(type, sp);
  const { W, L } = type, near = !lod;
  const body = new Buf(), glass = new Buf(), lamps = new Buf(), inner = new Buf(), wheelB = new Buf();
  const paintRM = sp.matte ? [0.66, 0.12] : color === 0xe8e8e4 || color === 0xc8c0a8 || color === 0xd8b020 || color === 0xeeeeea ? [0.32, 0.12] : RM.paint;
  const paint = lin(color);
  const [zws, zrf, zrb, zrw] = sp.cab;
  const rows = near ? [...Array(NR).keys()] : FAR_ROWS;
  // ---- stations: the fill plus the fillets at both ends
  const Zs = stations(sp, sh, lod);
  const fil = near ? [0, 0.2, 0.4, 0.6, 0.8, 1] : [0, 0.5, 1];
  const endRing = (end) => ring(end > 0 ? sp.z1 : sp.z0);
  const ring = sh.ring;
  // fillets: each end ring is scaled toward the middle of its section (x by the side radius, y by the top / bottom radius);
  // an affine shrink cannot fold over itself. Each row runs back in z by as much as it moves in, along a quarter circle.
  const endFit = (end) => {
    const R = end > 0 ? sp.F : sp.R, p = endRing(end).p;
    const ymin = Math.min(...p.map((q) => q[1])), ymax = Math.max(...p.map((q) => q[1])), wmax = Math.max(...p.map((q) => q[0])), yc = (ymin + ymax) / 2;
    const sx = 1 - R.s / wmax, st = 1 - R.t / (ymax - yc), sb = 1 - R.b / (yc - ymin);
    const tgt = (q) => [q[0] * sx, yc + (q[1] - yc) * (q[1] >= yc ? st : sb)];
    const d = p.map((q) => { const t = tgt(q); return Math.hypot(t[0] - q[0], t[1] - q[1]); });
    return { tgt, d };
  };
  const fitF = endFit(1), fitR = endFit(-1);
  const filRing = (end, u) => {
    const F = end > 0 ? fitF : fitR, zE = end > 0 ? sp.z1 : sp.z0, th = u * Math.PI / 2, out = [];
    for (const j of rows) {
      const z = zE - end * F.d[j] * (1 - Math.sin(th)), q = ring(z).p[j], t = F.tgt(q), k = 1 - Math.cos(th);
      out.push([q[0] + (t[0] - q[0]) * k, q[1] + (t[1] - q[1]) * k, z]);
    }
    return out;
  };
  const G = [];
  for (let k = fil.length - 1; k >= 0; k--) G.push(filRing(-1, fil[k]));
  for (const z of Zs) { const r = ring(z); G.push(rows.map((j) => [r.p[j][0], r.p[j][1], z])); }
  for (let k = 0; k < fil.length; k++) G.push(filRing(1, fil[k]));
  // centre rows exactly on x = 0
  for (const r of G) { r[0][0] = 0; r[r.length - 1][0] = 0; }
  const NI = G.length, NJ = rows.length;
  // ---- smooth normals of the (not yet inset) surface
  const Nv = G.map((r) => r.map(() => [0, 0, 0]));
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) {
    const a = G[i][j], b = G[i + 1][j], c = G[i + 1][j + 1], d = G[i][j + 1];
    const n = crs(sub(c, a), sub(b, d));   // outward for this winding (checked: side faces point +x)
    for (const [ii, jj] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]) { const t = Nv[ii][jj]; t[0] += n[0]; t[1] += n[1]; t[2] += n[2]; }
  }
  for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) {
    const t = Nv[i][j]; if (j === 0 || j === NJ - 1) t[0] = 0;
    const l = Math.hypot(t[0], t[1], t[2]);
    if (l < 1e-9) { t[0] = 0; t[1] = j < NJ / 2 ? -1 : 1; t[2] = 0; } else { t[0] /= l; t[1] /= l; t[2] /= l; }
  }
  // ---- what each quad is
  const inR = (z, r) => z > r[0] && z < r[1];
  const jSH = rows.indexOf(SH), jBE = rows.indexOf(BE), jCN = rows.length - 1;
  const hasG = (i) => G[i][jCN][1] - G[i][jBE][1] > 0.12 || G[i + 1][jCN][1] - G[i + 1][jBE][1] > 0.12;
  const inAny = (z, list) => list.some((r) => inR(z, r));
  const head = sp.head, tail = sp.tail;
  const bedOpen = sp.bedOpen;
  // returns [kind, colour, rm] ; kind: 'b' body, 'g' glass (or a window when not inset), 'l:head' lamp, 'x' skip, 'v' groove
  function quad(i, j0, j1) {
    const z = (G[i][j0][2] + G[i + 1][j0][2] + G[i][j1][2] + G[i + 1][j1][2]) / 4, jl = rows[j0], jh = rows[j1];
    if (bedOpen && jl >= RS && z > bedOpen[0] - 0.01 && z < bedOpen[1]) return ['x'];
    if (jl < UE) return ['b', C.under, RM.trim];
    // lamps around the corners: between shoulder and belt
    if (jl >= SH && jl < BE) {
      if (head && z > sp.z1 - head) return jl === SH || !near ? ['l:head', C.lensHead, RM.lens] : ['b', C.housing, RM.gloss];
      if (tail && z < sp.z0 + tail) return jl === SH || !near ? ['l:tail', C.lensTail, RM.lens] : ['l:tail', C.lensTail2, RM.lens];
    }
    const groove = (list) => list.some((zz) => Math.abs(z - zz) < 0.0062);
    const ym = (G[i][j0][1] + G[i][j1][1] + G[i + 1][j0][1] + G[i + 1][j1][1]) / 4;
    if (jl < BE) {
      if (jl < SL && (sp.sillTrim || sp.cladding)) return ['b', C.trim, RM.trim];
      if (jl < UP && near && (groove(sp.doors) || (sp.doorsR && groove(sp.doorsR)))) return ['v', C.groove, RM.trim];
      if (sp.band && jl >= sp.band[0] && jl < sp.band[1]) return ['b', lin(sp.band[2]), [0.34, 0.1]];   // a painted stripe
      return ['b', paint, paintRM];
    }
    // belt moulding under the side windows
    if (jl < F0) return z > zrw && z < zws && hasG(i) ? ['b', C.rubber, RM.trim] : ['b', paint, paintRM];
    // side greenhouse
    if (jl < F1) {
      if (sp.win.some((r) => inR(z, r))) return ['g'];
      if (inAny(z, sp.pil)) return ['b', C.gloss, RM.gloss];
      if (z > sp.win.reduce((m, r) => Math.max(m, r[1]), -99) && z < zws) return ['b', C.gloss, RM.gloss];   // mirror sail
      return sp.frame === 'black' ? ['b', C.gloss, RM.gloss] : ['b', paint, paintRM];
    }
    // roof rail and the corner over the side windows
    if (jl < RS) {
      if (near && jl === RC && sp.hood && sp.hood.length && z > zws + 0.01 && z < sp.hood[0]) return ['v', C.groove, RM.trim];
      if (near && jl === RC && sp.boot && z < sp.boot - 0.01 && z > sp.z0 + sp.R.t + 0.03) return ['v', C.groove, RM.trim];
      if (inR(z, [zrf, zws]) || inR(z, [zrw, zrb])) return jl >= RC || sp.frame === 'black' ? ['b', C.gloss, RM.gloss] : ['b', paint, paintRM];
      return ['b', paint, paintRM];
    }
    // across the top: windshield, roof, rear window, hood, deck
    if (inR(z, [zrf, zws]) || inR(z, [zrw, zrb])) return jl >= RG ? ['g'] : ['b', C.gloss, RM.gloss];
    if (near && sp.hood && groove(sp.hood) && z > zws) return ['v', C.groove, RM.trim];
    if (near && sp.boot && groove([sp.boot])) return ['v', C.groove, RM.trim];
    return ['b', paint, paintRM];
  }
  const Q = [];
  for (let i = 0; i < NI - 1; i++) { Q.push([]); for (let j = 0; j < NJ - 1; j++) Q[i].push(quad(i, j, j + 1)); }
  // ---- inset: a vertex whose quads are all glass sits 12 mm in; grooves 4 mm
  const P = G.map((r) => r.map((p) => p.slice()));
  const kindAt = (i, j) => (i >= 0 && j >= 0 && i < NI - 1 && j < NJ - 1 ? Q[i][j][0] : null);
  const isGlassV = new Array(NI).fill(0).map(() => new Array(NJ).fill(false));
  for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) {
    const ks = [kindAt(i - 1, j - 1), kindAt(i, j - 1), kindAt(i - 1, j), kindAt(i, j)].filter((k) => k !== null);
    let d = 0;
    if (ks.length === 4 && ks.every((k) => k === 'g')) { d = near ? 0.012 : 0; isGlassV[i][j] = true; }
    else if (ks.length && ks.every((k) => k === 'v')) d = 0.004;
    if (d) { const n = Nv[i][j]; P[i][j][0] -= n[0] * d; P[i][j][1] -= n[1] * d; P[i][j][2] -= n[2] * d; }
  }
  // wreck: dents and a sagging roof, then burnt colours
  const wreckCol = (p, n, base) => {
    const x = p[0], y = p[1], z = p[2];
    const r = noise3(x * 2.1 + 7, y * 2.6, z * 2.1), s = noise3(x * 4.3 + 3, y * 4.3 + 5, z * 4.3), t = noise3(x * 1.3, y * 1.7 + 9, z * 1.3);
    let c = lerp3(lin(0x3a2219), lin(0x7a3c1e), r * r);                    // rust, mostly dark
    c = lerp3(c, lin(0x1c1a19), clamp((s - 0.35) * 2, 0, 1) * 0.9);        // soot
    if (n[1] > 0.6) c = lerp3(c, lin(0x6d6862), clamp((t - 0.5) * 2, 0, 1) * 0.6);   // ash on top
    if (base && y < 0.55) c = lerp3(c, base.map((v) => v * 0.55), clamp((0.55 - y) * 3 * (t + 0.2), 0, 0.85));   // paint left low down
    return c;
  };
  if (wreck) for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) {
    const p = P[i][j], n = Nv[i][j], k = (noise3(p[0] * 2.3 + 11, p[1] * 2.3, p[2] * 2.3) - 0.5) * 0.05;
    p[0] -= n[0] * k; p[1] -= n[1] * k; p[2] -= n[2] * k;
    if (rows[j] >= RC && p[1] > sp.wr * 2) p[1] -= 0.05 * Math.sin(clamp((p[2] - zrb) / Math.max(0.1, zrf - zrb), 0, 1) * Math.PI);
  }
  // ---- emit the shell (both halves)
  const emit = (buf, a, b, c, d, na, nb, nc, nd, col, rm, flip) => {
    const M = (p) => [-p[0], p[1], p[2]];
    if (!flip) { buf.tri(a, d, c, na, nd, nc, col, rm); buf.tri(a, c, b, na, nc, nb, col, rm); buf.tri(M(a), M(c), M(d), M(na), M(nc), M(nd), col, rm); buf.tri(M(a), M(b), M(c), M(na), M(nb), M(nc), col, rm); }
    else { buf.tri(a, c, d, na, nc, nd, col, rm); buf.tri(a, b, c, na, nb, nc, col, rm); buf.tri(M(a), M(d), M(c), M(na), M(nd), M(nc), col, rm); buf.tri(M(a), M(c), M(b), M(na), M(nc), M(nb), col, rm); }
  };
  const lampKind = (k) => (k.startsWith('l:') ? k.slice(2) : null);
  for (let i = 0; i < NI - 1; i++) for (let j = 0; j < NJ - 1; j++) {
    const q = Q[i][j]; if (q[0] === 'x') continue;
    const a = P[i][j], b = P[i + 1][j], c = P[i + 1][j + 1], d = P[i][j + 1];
    const na = Nv[i][j], nb = Nv[i + 1][j], nc = Nv[i + 1][j + 1], nd = Nv[i][j + 1];
    let col = q[1], rm = q[2], buf = body;
    if (q[0] === 'g') {
      const all = isGlassV[i][j] && isGlassV[i + 1][j] && isGlassV[i + 1][j + 1] && isGlassV[i][j + 1];
      if (near && all) { if (!wreck) emit(glass, a, b, c, d, na, nb, nc, nd, [1, 1, 1], [0, 0]); continue; }
      if (!near) { col = wreck ? lin(0x0c0b0a) : lin(C.glassFar); rm = RM.glassFar; } else { col = lin(C.rubber); rm = RM.trim; }
      if (wreck && near) { col = lin(0x161312); rm = RM.soot; }
      emit(buf, a, b, c, d, na, nb, nc, nd, col, rm);
      continue;
    }
    const lk = lampKind(q[0]);
    if (typeof col === 'number') col = lin(col);
    if (wreck) { const pc = q[1] === paint || col === paint ? paint : null; col = lk ? lin(0x0e0d0c) : (p, n) => wreckCol([Math.abs(p[0]), p[1], p[2]], n, pc); rm = lk ? RM.soot : RM.rust; }
    emit(buf, a, b, c, d, na, nb, nc, nd, col, rm);
    if (lk && !wreck && near) {
      const o = (p, n) => [p[0] + n[0] * 0.002, p[1] + n[1] * 0.002, p[2] + n[2] * 0.002];
      emit(lamps, o(a, na), o(b, nb), o(c, nc), o(d, nd), na, nb, nc, nd, lin(lk === 'head' ? 0xfff4dc : 0xff2010), [0, 0]);
    }
  }
  // ---- the end faces
  endFace(+1, G[NI - 1], sp.face ? sp.face.f : [], sp.z1);
  endFace(-1, G[0], sp.face ? sp.face.r : [], sp.z0);
  function endFace(end, outline, regions, zE) {
    // outline: the last ring (rows), half; heights from bottom centre to top centre
    const pts = outline.map((p) => [p[0], p[1]]);
    const ymin = pts[0][1], ymax = pts[pts.length - 1][1];
    const xo = (y) => {
      let best = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const [x1, y1] = pts[k], [x2, y2] = pts[k + 1];
        if ((y >= Math.min(y1, y2) - 1e-7) && (y <= Math.max(y1, y2) + 1e-7)) { const t = Math.abs(y2 - y1) < 1e-7 ? 1 : (y - y1) / (y2 - y1); best = Math.max(best, x1 + (x2 - x1) * clamp(t, 0, 1)); }
      }
      return best;
    };
    const regs = (near ? regions : regions.filter((r) => r.k !== 'groove')) || [];
    const ysS = new Set(pts.map((p) => +p[1].toFixed(5)));
    const xsS = new Set([0]);
    const e = 0.012;
    for (const r of regs) {
      for (const y of [r.y0, r.y1]) if (y > ymin && y < ymax) ysS.add(+y.toFixed(5));
      if (near && r.inset) for (const y of [r.y0 + e, r.y1 - e]) if (y > ymin && y < ymax && r.y1 - r.y0 > 3 * e) ysS.add(+y.toFixed(5));
      for (const x of [r.x0, r.x1]) xsS.add(+x.toFixed(5));
      if (near && r.inset) for (const x of [r.x0 + e, r.x1 - e]) if (r.x1 - r.x0 > 3 * e && x > 0) xsS.add(+x.toFixed(5));
    }
    const Y = [...ysS].sort((a, b) => a - b), X = [...xsS].sort((a, b) => a - b);
    const xmax = Math.max(...pts.map((p) => p[0]));
    const bul = 0.035;
    const zAt = (x) => zE + end * bul * (1 - (x / xmax) ** 2) * 0 ;
    // grid points: rows Y, columns X clamped to the outline, plus the outline point
    const grid = Y.map((y) => { const xm = xo(y); const row = X.filter((x) => x < xm - 1e-4).map((x) => x); row.push(xm); return row.map((x) => [x, y]); });
    const regionAt = (x, y) => regs.find((r) => x >= r.x0 - 1e-6 && x <= r.x1 + 1e-6 && y >= r.y0 - 1e-6 && y <= r.y1 + 1e-6);
    const strictly = (x, y, r) => x > r.x0 + e * 0.5 && x < r.x1 - e * 0.5 && y > r.y0 + e * 0.5 && y < r.y1 - e * 0.5 && (r.x0 > 0 || x > r.x0 + e * 0.5);
    const vtx = (x, y) => {
      let z = zAt(x); const r = regionAt(x, y);
      let ins = 0;
      if (r && r.inset && near) {
        const core = r.x0 === 0 ? (x < r.x1 - e * 0.5 && y > r.y0 + e * 0.5 && y < r.y1 - e * 0.5) : strictly(x, y, r);
        if (core || (r.inset < 0 && x >= r.x0 - 1e-6 && x <= r.x1 + 1e-6 && y >= r.y0 - 1e-6 && y <= r.y1 + 1e-6)) ins = r.inset;
      }
      return [x, y, z - end * ins, ins];
    };
    const nrm = [0, 0, end];
    for (let k = 0; k < grid.length - 1; k++) {
      const A = grid[k], B = grid[k + 1];
      // walk both rows by column x (they may have different lengths at the outline)
      const xsA = A.map((p) => p[0]), xsB = B.map((p) => p[0]);
      const cols = [...new Set([...xsA, ...xsB])].sort((a, b) => a - b);
      const xmA = xsA[xsA.length - 1], xmB = xsB[xsB.length - 1];
      for (let c = 0; c < cols.length - 1; c++) {
        const xl = cols[c], xr = cols[c + 1];
        const pa = [Math.min(xl, xmA), A[0][1]], pb = [Math.min(xr, xmA), A[0][1]], pc = [Math.min(xr, xmB), B[0][1]], pd = [Math.min(xl, xmB), B[0][1]];
        const cx = (pa[0] + pb[0] + pc[0] + pd[0]) / 4, cy = (pa[1] + pc[1]) / 2;
        const r = regionAt(cx, cy);
        const va = vtx(...pa), vb = vtx(...pb), vc = vtx(...pc), vd = vtx(...pd);
        let col = paint, rm = paintRM, buf = body, lk = null;
        const allIn = r && r.inset && near && va[3] === r.inset && vb[3] === r.inset && vc[3] === r.inset && vd[3] === r.inset;
        if (r) {
          if (r.k === 'glass') { if (allIn || !near) { if (near) { if (!wreck) faceQuad(glass, va, vb, vc, vd, nrm, [1, 1, 1], [0, 0], end); continue; } col = lin(C.glassFar); rm = RM.glassFar; } else { col = lin(C.rubber); rm = RM.trim; } }
          else if (r.k === 'head' || r.k === 'tail') { lk = r.k; col = lin(allIn || !near ? (r.k === 'head' ? C.lensHead : C.lensTail) : (r.k === 'head' ? C.housing : C.lensTail2)); rm = allIn || !near ? RM.lens : RM.gloss; if (!(allIn || !near)) lk = null; }
          else if (r.k === 'fog') { col = lin(allIn ? C.lensHead : C.trim); rm = allIn ? RM.lens : RM.trim; }
          else if (r.k === 'grille') { col = lin(allIn || !near ? 0x0b0c0d : (r.chrome ? C.chrome : C.trim)); rm = allIn || !near ? RM.trim : (r.chrome ? RM.chrome : RM.trim); }
          else if (r.k === 'plate') { col = lin(C.plate); rm = RM.plate; }
          else if (r.k === 'trim') { col = lin(C.trim); rm = RM.trim; }
          else if (r.k === 'chrome') { col = lin(C.chrome); rm = RM.chrome; }
          else if (r.k === 'groove') { col = lin(C.groove); rm = RM.trim; }
        } else if (cy < ymin + 0.03) { col = lin(C.under); rm = RM.trim; }
        if (typeof col === 'number') col = lin(col);
        if (wreck) { const isPaint = col === paint; col = lk || (r && r.k === 'glass') ? lin(0x0e0d0c) : (p, n) => wreckCol([Math.abs(p[0]), p[1], p[2]], n, isPaint ? paint : null); rm = RM.rust; lk = null; }
        faceQuad(buf, va, vb, vc, vd, nrm, col, rm, end);
        if (lk && near) faceQuad(lamps, [va[0], va[1], va[2] + end * 0.002], [vb[0], vb[1], vb[2] + end * 0.002], [vc[0], vc[1], vc[2] + end * 0.002], [vd[0], vd[1], vd[2] + end * 0.002], nrm, lin(lk === 'head' ? 0xfff4dc : 0xff2010), [0, 0], end);
        // the reveal: inset cells meet their neighbours with a step; close it with side walls
        if (near && r && r.inset && allIn) {
          for (const [p, q] of [[va, vb], [vb, vc], [vc, vd], [vd, va]]) {
            const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
            void mx; void my;
          }
        }
      }
    }
    // grille bars, plate digits
    if (near) for (const r of regs) {
      if (r.k === 'grille' && r.bars && !wreck) {
        const zb = zE - end * 0.006, w2 = r.x1, hh = (r.y1 - r.y0);
        for (let k = 1; k <= r.bars; k++) {
          const y = r.y0 + hh * k / (r.bars + 1);
          body.geo(rbox(2 * w2 - 0.03, Math.min(0.018, hh / (r.bars + 2)), 0.02, 0.006, 1), lin(r.chrome && k === 1 ? C.chrome : C.gloss), r.chrome && k === 1 ? RM.chrome : RM.gloss, at(0, y, zb));
        }
      }
      if (r.k === 'plate' && !wreck) {
        const zp = zE + end * (r.inset < 0 ? -r.inset + 0.0015 : -r.inset + 0.0015);
        const y = (r.y0 + r.y1) / 2, n = 6;
        for (let k = 0; k < n; k++) { const x = -r.x1 * 0.72 + (k + 0.5) * (r.x1 * 1.44) / n; body.geo(new THREE.PlaneGeometry(r.x1 * 1.44 / n * 0.62, (r.y1 - r.y0) * 0.5), lin(C.plateTxt), RM.trim, at(x, y, zp, 0, end > 0 ? 0 : Math.PI)); }
      }
    }
  }
  function faceQuad(buf, a, b, c, d, n, col, rm, end) {
    // a, b on the lower row (left to right in x), c, d on the upper row; mirrored half too
    const A = [a[0], a[1], a[2]], B = [b[0], b[1], b[2]], Cc = [c[0], c[1], c[2]], D = [d[0], d[1], d[2]];
    const M = (p) => [-p[0], p[1], p[2]];
    if (end > 0) { buf.tri(A, B, Cc, n, n, n, col, rm); buf.tri(A, Cc, D, n, n, n, col, rm); buf.tri(M(A), M(Cc), M(B), n, n, n, col, rm); buf.tri(M(A), M(D), M(Cc), n, n, n, col, rm); }
    else { buf.tri(A, Cc, B, n, n, n, col, rm); buf.tri(A, D, Cc, n, n, n, col, rm); buf.tri(M(A), M(B), M(Cc), n, n, n, col, rm); buf.tri(M(A), M(Cc), M(D), n, n, n, col, rm); }
  }

  // ---- wheel wells: dark liners so the arches are not see-through
  for (const a of sh.arches) {
    const w = sh.wS(a.z), xo = w - 0.03, xi = Math.max(0.15, W / 2 - sp.tw - 0.12), n = near ? 10 : 5, col = lin(C.liner);
    const yb = sh.sill(a.z);
    for (let k = 0; k < n; k++) {
      const p0 = k / n * Math.PI, p1 = (k + 1) / n * Math.PI;
      const z0 = a.z + a.r * Math.cos(p0), y0 = sp.wr + a.r * Math.sin(p0), z1 = a.z + a.r * Math.cos(p1), y1 = sp.wr + a.r * Math.sin(p1);
      const n0 = [0, -Math.sin(p0), -Math.cos(p0)], n1 = [0, -Math.sin(p1), -Math.cos(p1)];
      for (const s of [1, -1]) {
        const A = [s * xo, y0, z0], B = [s * xo, y1, z1], Cq = [s * xi, y1, z1], D = [s * xi, y0, z0];
        // both faces: the arch from outside, the wheelhouse from inside the cabin
        const m0 = n0.map((v) => -v), m1 = n1.map((v) => -v);
        body.tri(A, Cq, B, s > 0 ? n0 : m0, s > 0 ? n1 : m1, s > 0 ? n1 : m1, col, RM.trim); body.tri(A, D, Cq, s > 0 ? n0 : m0, s > 0 ? n0 : m0, s > 0 ? n1 : m1, col, RM.trim);
        body.tri(A, B, Cq, s > 0 ? m0 : n0, s > 0 ? m1 : n1, s > 0 ? m1 : n1, col, RM.trim); body.tri(A, Cq, D, s > 0 ? m0 : n0, s > 0 ? m1 : n1, s > 0 ? m0 : n0, col, RM.trim);
        // inner wall (the arch seen from outside ends here)
        const c0 = [s * xi, Math.min(yb, sp.wr * 0.4), a.z];
        const nn = [s, 0, 0];
        const nm = [-s, 0, 0];
        body.tri(c0, [s * xi, y1, z1], [s * xi, y0, z0], s > 0 ? nn : nm, s > 0 ? nn : nm, s > 0 ? nn : nm, col, RM.trim); body.tri(c0, [s * xi, y0, z0], [s * xi, y1, z1], s > 0 ? nm : nn, s > 0 ? nm : nn, s > 0 ? nm : nn, col, RM.trim);
      }
    }
  }

  if (sp.cladding) for (const a of sh.arches) for (const s of [1, -1]) {
    const sh2 = new THREE.Shape(), r0 = a.r - 0.005, r1 = a.r + 0.07, n = near ? 14 : 6;
    for (let k = 0; k <= n; k++) { const f = k / n * Math.PI; const p = [Math.cos(f) * r1, Math.sin(f) * r1]; k ? sh2.lineTo(p[0], p[1]) : sh2.moveTo(p[0], p[1]); }
    for (let k = n; k >= 0; k--) { const f = k / n * Math.PI; sh2.lineTo(Math.cos(f) * r0, Math.sin(f) * r0); }
    const g = new THREE.ExtrudeGeometry(sh2, { depth: 0.05, bevelEnabled: near, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 1, curveSegments: 1 });
    g.rotateY(Math.PI / 2);           // the arch in the z-y plane, 5 cm thick along x
    const w = sh.wS(a.z);
    body.geo(g, wreck ? lin(0x151210) : lin(C.trim), RM.trim, at(s > 0 ? w - 0.035 : -(w - 0.035) - 0.05, sp.wr, a.z));
  }
  // ---- parts: load beds, boxes, chassis
  if (sp.bed) bedParts(body, type, sp, sh, paint, paintRM, wreck, near, wreckCol);
  if (sp.box) boxParts(body, lamps, type, sp, wreck, near, wreckCol);
  if (type.special) specialParts(body, glass, lamps, type, sp, sh, paint, paintRM, wreck, near);
  // ---- small parts near only
  const mirrorZ = sp.mirror;
  for (const s of [1, -1]) {
    const yB = sh.belt(mirrorZ), wB = sh.wS(mirrorZ) - sp.shoulderIn;
    const big = sp.bigMirror, mw = big ? 0.13 : 0.17, mh = big ? 0.3 : 0.1, md = big ? 0.06 : 0.075;
    const mx = s * (wB + (big ? 0.2 : 0.1)), my = yB + (big ? 0.35 : 0.08), mz = mirrorZ - 0.05;
    const mc = wreck ? lin(0x161312) : lin(C.gloss), mrm = wreck ? RM.soot : RM.gloss;
    if (near) {
      body.geo(rbox(mw, mh, md, Math.min(mh, md) * 0.45, 2), mc, mrm, at(mx, my, mz, 0, s * 0.12));
      body.geo(new THREE.CylinderGeometry(1, 1, 0.01, 12).rotateX(Math.PI / 2).scale(mw / 2 * 0.86, mh / 2 * 0.82, 1), wreck ? lin(0x111111) : lin(0x8a96a0), RM.chrome, at(mx, my, mz - md / 2 + 0.004));
      body.geo(rbox(big ? 0.2 : 0.1, 0.025, 0.04, 0.008, 1), lin(C.trim), RM.trim, at(s * (wB + (big ? 0.1 : 0.04)), my - (big ? 0.12 : 0.02), mz));
    } else body.geo(new THREE.BoxGeometry(mw, mh, md), mc, mrm, at(mx, my, mz));
  }
  if (near) {
    const handles = [...sp.handles.map((z) => [z, 1]), ...sp.handles.map((z) => [z, -1])];
    if (sp.handlesR) { for (const z of sp.handlesR) handles.push([z, -1]); }
    if (sp.slide) handles.push([-0.58, -1]);
    for (const [z, s] of handles) {
      const y = sh.shoulder(z) + 0.035, x = sh.wS(z) + 0.004;
      body.geo(rbox(0.024, 0.028, 0.16, 0.01, 2), wreck ? lin(0x1a1614) : (type.id === 'suv' || type.id === 'pickup' ? lin(C.chrome) : paint), wreck ? RM.rust : (type.id === 'suv' || type.id === 'pickup' ? RM.chrome : paintRM), at(s * x, y, z));
      body.geo(new THREE.PlaneGeometry(0.09, 0.035), lin(C.groove), RM.trim, at(s * (x - 0.004 + 0.0005), y, z, 0, s * Math.PI / 2));
    }
    // wipers on the windshield
    if (!wreck && zws - zrf > 0.1) for (const xw of [0.12, -0.42]) {
      const z = zws - 0.08, y = sh.yT(z) + 0.012;
      body.geo(rbox(0.55, 0.012, 0.018, 0.005, 1), lin(C.gloss), RM.gloss, at(xw + 0.25, y, z, 0, 0, 0.06));
    }
    // roof rails (off-roader)
    if (sp.rails && !wreck) for (const s of [1, -1]) {
      const z0r = zrb + 0.12, z1r = zrf - 0.1, x = s * (sh.ring((z0r + z1r) / 2).p[RS][0] - 0.06), y = sh.top((z0r + z1r) / 2) + 0.045;
      body.geo(rbox(0.035, 0.03, z1r - z0r, 0.012, 1), lin(C.gloss), RM.gloss, at(x, y, (z0r + z1r) / 2));
      for (const zz of [z0r + 0.05, z1r - 0.05]) body.geo(rbox(0.04, 0.05, 0.1, 0.012, 1), lin(C.gloss), RM.gloss, at(x, y - 0.025, zz));
    }
    // taxi sign
    if (color === 0xd8b020 && !wreck && (type.id === 'sedan' || type.id === 'hatch')) {
      const z = (zrf + zrb) / 2; body.geo(rbox(0.5, 0.13, 0.17, 0.03, 2), lin(0xf2ecd8), RM.lens, at(0, sh.top(z) + 0.11, z));
      body.geo(rbox(0.46, 0.02, 0.13, 0.008, 1), lin(0x1c1c1c), RM.trim, at(0, sh.top(z) + 0.05, z));
    }
  }
  // ---- interior (seen through the glass and from the driver's seat)
  let seatInfo = null, swGeo = null;
  if (near) { const r = interior(body, inner, type, sp, sh, wreck); seatInfo = r.seat; swGeo = r.sw; }
  else seatInfo = interiorSeat(type, sp, sh);
  // inner shell: the cabin seen from inside (headliner, pillars, door trims)
  if (near) innerShell(inner, P, Nv, Q, rows, sp, wreck);
  body.append(inner);
  const nBody = body.count;
  if (swGeo) body.append(swGeo);
  const g = body.build();
  return {
    body: g, nBody, glass: glass.build(false), lamps: lamps.build(),
    S: { wr: sp.wr, tw: sp.tw, axF: sp.axF, axR: sp.axR, rimR: sp.rimR, dual: !!sp.dual, sink: 0, rim: sp.rim },
    seat: seatInfo.seat, wheelAt: seatInfo.wheelAt, lampY: (sh.shoulder(sp.z1) + sh.belt(sp.z1)) / 2,
  };
}
function lerp3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

// headliner, pillar and door trims: the shell's quads inside the cabin, 3 cm in and facing in
function innerShell(buf, P, Nv, Q, rows, sp, wreck) {
  const [zws, , , zrw] = sp.cab, NI = P.length, NJ = P[0].length;
  const zA = Math.max(zrw, sp.z0) - 0.02, zB = zws + 0.02;
  for (let i = 0; i < NI - 1; i++) {
    for (let j = 0; j < NJ - 1; j++) {
      const z = (P[i][j][2] + P[i + 1][j][2]) / 2; if (z < zA || z > zB) continue;
      const jl = rows[j]; if (jl < SB) continue;
      const q = Q[i][j]; if (q[0] === 'g' || q[0] === 'x') continue;
      const col = lin(wreck ? 0x141110 : jl >= RC ? C.liner2 : jl >= BE ? C.pillar : C.door), rm = RM.cloth;
      const o = (ii, jj) => { const p = P[ii][jj], n = Nv[ii][jj]; return [p[0] - n[0] * 0.03, p[1] - n[1] * 0.03, p[2] - n[2] * 0.03]; };
      const ni = (ii, jj) => { const n = Nv[ii][jj]; return [-n[0], -n[1], -n[2]]; };
      const a = o(i, j), b = o(i + 1, j), c = o(i + 1, j + 1), d = o(i, j + 1), na = ni(i, j), nb = ni(i + 1, j), nc = ni(i + 1, j + 1), nd = ni(i, j + 1);
      const M = (p) => [-p[0], p[1], p[2]];
      buf.tri(a, c, d, na, nc, nd, col, rm); buf.tri(a, b, c, na, nb, nc, col, rm);
      buf.tri(M(a), M(d), M(c), M(na), M(nd), M(nc), col, rm); buf.tri(M(a), M(c), M(b), M(na), M(nc), M(nb), col, rm);
    }
  }
}

// where the driver sits and the steering wheel is (also for the far version, which has no interior)
function interiorSeat(type, sp, sh) {
  const [zws] = sp.cab, W = sp.cabW || type.W;
  const back = { lorry: 0.95, microvan: 0.85, minitruck: 0.8, minibus: 1.0, ambulance: 1.1, firetruck: 0.95 }[type.id] || 1.3;
  const floor = sh.sill(zws - 0.6) + 0.12 + (sp.seatUp || 0);
  const roofIn = sh.yT(zws - back) - 0.06;
  const zSeat = zws - back;
  const xs = W * 0.22;
  const eye = Math.min(roofIn - 0.16, floor + (type.id === 'lorry' ? 1.0 : 0.98));
  return { seat: { x: xs, y: eye, z: zSeat + 0.02 }, wheelAt: { x: xs, y: eye - 0.4, z: zSeat + 0.48 }, floor, roofIn, zSeat, xs, W };
}

// the steering wheel (also used by the game for the car the player drives)
export function steeringWheelGeometry() {
  const b = new Buf(), dk = lin(0x1a1a1c);
  b.geo(new THREE.TorusGeometry(0.18, 0.017, 6, 20), dk, RM.dash);
  b.geo(new THREE.CylinderGeometry(0.055, 0.06, 0.05, 12).rotateX(Math.PI / 2), dk, RM.dash, at(0, 0, 0.005));
  for (const a of [0, Math.PI, -Math.PI / 2]) b.geo(new THREE.BoxGeometry(0.15, 0.03, 0.015), dk, RM.dash, at(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0, 0, 0, a));
  b.geo(new THREE.CylinderGeometry(0.03, 0.035, 0.3, 8).rotateX(Math.PI / 2), dk, RM.dash, at(0, 0, 0.17));
  return b;
}

function interior(body, inner, type, sp, sh, wreck) {
  const I = interiorSeat(type, sp, sh), [zws, , , zrw] = sp.cab;
  const W = I.W, iw = W / 2 - 0.1, fl = I.floor, seatC = lin(wreck ? 0x1c1714 : C.seat), seat2 = lin(wreck ? 0x16120f : C.seat2), dash = lin(wreck ? 0x15110e : C.dash);
  const zBack = sp.bed || sp.box || sp.fire ? sp.z0 + 0.06 : Math.max(zrw, sp.z0) + 0.15;
  // floor
  body.geo(new THREE.BoxGeometry(2 * iw + 0.12, 0.03, zws - zBack), lin(wreck ? 0x110f0e : C.floor), RM.cloth, at(0, fl, (zws + zBack) / 2));
  // dashboard: a profile across the cabin from the windshield base back to the instruments, down to the floor
  const yB = sh.belt(zws - 0.3), zd = zws - 0.05, zf = I.zSeat + 0.75;
  const dp = [[zd, yB - 0.02], [zd - 0.12, yB + 0.05], [zf + 0.08, yB + 0.07], [zf, yB + 0.02], [zf + 0.02, yB - 0.14], [zf + 0.12, yB - 0.26], [zf + 0.16, fl], [zd, fl]];
  body.geo(profileX(dp, -iw, iw, 0.02, 1), dash, RM.dash);
  // instrument hood and gauges in front of the driver; a screen in the middle
  if (!wreck) {
    body.geo(rbox(0.34, 0.05, 0.12, 0.02, 2), dash, RM.dash, at(I.xs, yB + 0.075, zf + 0.07));
    for (const dx of [-0.08, 0.08]) body.geo(new THREE.CircleGeometry(0.045, 14), lin(0x0a0a0c), RM.gloss, at(I.xs + dx, yB + 0.07, zf - 0.005, 0, Math.PI));
    body.geo(new THREE.PlaneGeometry(0.2, 0.12), lin(C.screen), RM.gloss, at(0, yB - 0.04, zf + 0.005 - 0.01, -0.15, Math.PI));
    body.geo(rbox(0.2, 0.25, 0.5, 0.04, 1), dash, RM.dash, at(0, fl + 0.12, I.zSeat + 0.15));   // centre console
  }
  // seats: front pair, then benches (or rows of a minibus)
  const seat = (x, z, w, head, lean = 0.22) => {
    const ch = fl + 0.3, cz0 = z - 0.02, cz1 = z + 0.48;
    let bh = 0.55; for (let k = 0; k < 6; k++) { const bz2 = z - Math.tan(lean) * bh; if (sh.yT(bz2 - 0.08) - 0.1 >= ch + bh) break; bh -= 0.06; }
    body.geo(profileX([[cz0, fl + 0.05], [cz1, fl + 0.05], [cz1 + 0.02, ch - 0.01], [cz1 - 0.06, ch + 0.03], [cz0 + 0.06, ch - 0.02], [cz0, ch - 0.03]], x - w / 2, x + w / 2, 0.035, 2), seatC, RM.cloth);
    const bt = ch + bh, bz = z - Math.tan(lean) * bh;
    body.geo(profileX([[z - 0.06, ch - 0.05], [z + 0.06, ch - 0.02], [bz + 0.06, bt], [bz - 0.06, bt - 0.02]], x - w / 2 + 0.01, x + w / 2 - 0.01, 0.04, 2), seat2, RM.cloth);
    if (head && !wreck) body.geo(rbox(w * 0.52, 0.17, 0.09, 0.035, 2), seatC, RM.cloth, at(x, bt + 0.12, bz - 0.02, -lean * 0.6));
  };
  const zs = I.zSeat;
  seat(I.xs, zs, 0.5, 1); seat(-I.xs, zs, 0.5, 1);
  if (type.id === 'minibus') { for (let z = zs - 0.9; z > zBack + 0.3; z -= 0.78) { seat(iw - 0.24, z, 0.44, 1, 0.15); seat(-iw + 0.45, z, 0.88, 1, 0.15); } }
  else if (type.id === 'guardtruck' || type.id === 'ambulance') rearCompartment(body, type, sp, sh, I, iw, zBack, seatC, seat2, dash, wreck);
  else if (type.id === 'firetruck') seat(0, zBack + 0.32, 2 * iw - 0.1, 1, 0.12);
  else if (type.seats > 1 && zs - 0.85 > zBack + 0.15) seat(0, zs - 0.88, 2 * iw - 0.1, 0);
  if (type.id === 'microvan' && zs - 1.7 > zBack + 0.1) seat(0, zs - 1.7, 2 * iw - 0.1, 0);
  if (type.id === 'sedan') { const z0p = zrw - 0.02, z1p = zs - 1.12; body.geo(new THREE.BoxGeometry(2 * iw, 0.02, z1p - z0p), dash, RM.dash, at(0, sh.belt(z0p) - 0.005, (z0p + z1p) / 2)); }
  // the steering wheel: kept last in the body so the driven car can hide it (the game animates its own)
  const sw = steeringWheelGeometry(), out = new Buf();
  const m = at(I.wheelAt.x, I.wheelAt.y, I.wheelAt.z); m.multiply(M4().makeRotationX(0.5));
  {
    const g = sw.build(); g.applyMatrix4(m);
    const pp = g.attributes.position.array, nn = g.attributes.normal.array, cc = g.attributes.color.array, rr = g.attributes.rm.array;
    for (let i = 0; i < pp.length / 3; i++) out.v([pp[i * 3], pp[i * 3 + 1], pp[i * 3 + 2]], [nn[i * 3], nn[i * 3 + 1], nn[i * 3 + 2]], [cc[i * 3], cc[i * 3 + 1], cc[i * 3 + 2]], [rr[i * 2], rr[i * 2 + 1]]);
    g.dispose();
  }
  void inner;
  return { seat: I, sw: out };
}

// open load beds (pickup: inside the body's sides; mini truck: a flat deck with drop sides)
function bedParts(body, type, sp, sh, paint, paintRM, wreck, near, wreckCol) {
  const b = sp.bed, W = type.W, col = (c) => (wreck ? wreckCol([0, 0.8, 0], [0, 1, 0], null) : c), rmx = (r) => (wreck ? RM.rust : r);
  const zl = b.z1 - b.z0, zc = (b.z0 + b.z1) / 2;
  if (b.inner) {
    // pickup: the floor and inner walls (the shell's sides are the outside)
    const xi = sh.ring(zc).p[RS][0] - 0.01, top = sh.belt(zc) - 0.01;
    body.geo(new THREE.BoxGeometry(2 * xi, 0.04, zl), col(lin(0x2a2a2c)), rmx(RM.trim), at(0, b.y, zc));
    for (const s of [1, -1]) body.geo(new THREE.BoxGeometry(0.03, top - b.y, zl), col(paint), rmx(paintRM), at(s * (xi - 0.015), (top + b.y) / 2, zc));
    body.geo(new THREE.BoxGeometry(2 * xi, top - b.y, 0.03), col(paint), rmx(paintRM), at(0, (top + b.y) / 2, b.z1 + 0.01));
    body.geo(new THREE.BoxGeometry(2 * xi, top - b.y, 0.03), col(paint), rmx(paintRM), at(0, (top + b.y) / 2, b.z0 - 0.02));
    if (near && !wreck) for (let k = -3; k <= 3; k++) body.geo(new THREE.BoxGeometry(0.04, 0.012, zl - 0.05), lin(0x343436), RM.trim, at(k * xi / 4, b.y + 0.026, zc));
    return;
  }
  // mini truck: chassis rails, deck, drop sides with hinges, a headboard with a guard
  const y = b.y, hw = W / 2, h = b.h;
  for (const s of [1, -1]) body.geo(new THREE.BoxGeometry(0.08, 0.12, zl), lin(C.under), RM.trim, at(s * 0.38, y - 0.1, zc));
  body.geo(new THREE.BoxGeometry(W, 0.05, zl), col(lin(0x3a3a3c)), rmx(RM.trim), at(0, y, zc));
  const side = near ? (w, hh, d) => rbox(w, hh, d, 0.012, 1) : (w, hh, d) => new THREE.BoxGeometry(w, hh, d);
  for (const s of [1, -1]) {
    body.geo(side(0.04, h, zl), col(paint), rmx(paintRM), at(s * (hw - 0.02), y + h / 2, zc));
    if (near && !wreck) for (const k of [0.3, 0.7]) body.geo(new THREE.BoxGeometry(0.012, h * 0.7, 0.015), lin(C.groove), RM.trim, at(s * hw, y + h / 2, b.z0 + zl * k));
    if (near && !wreck) body.geo(new THREE.BoxGeometry(0.012, 0.02, zl - 0.04), lin(C.groove), RM.trim, at(s * hw, y + h * 0.5, zc));
  }
  body.geo(side(W, h, 0.04), col(paint), rmx(paintRM), at(0, y + h / 2, b.z0 + 0.02));
  if (near && !wreck) body.geo(new THREE.BoxGeometry(W - 0.04, 0.02, 0.012), lin(C.groove), RM.trim, at(0, y + h * 0.5, b.z0));
  body.geo(side(W, h + 0.06, 0.05), col(paint), rmx(paintRM), at(0, y + (h + 0.06) / 2, b.z1 - 0.025));
  // guard frame above the headboard, in front of the cab's rear window
  const gy0 = y + h + 0.06, gy1 = 1.72;
  for (const x of [-hw + 0.06, hw - 0.06]) body.geo(new THREE.CylinderGeometry(0.02, 0.02, gy1 - gy0, 6), col(lin(0x2a2b2d)), rmx(RM.gloss), at(x, (gy0 + gy1) / 2, b.z1 - 0.03));
  body.geo(new THREE.CylinderGeometry(0.02, 0.02, W - 0.12, 6).rotateZ(Math.PI / 2), col(lin(0x2a2b2d)), rmx(RM.gloss), at(0, gy1, b.z1 - 0.03));
  if (near) for (let k = 1; k < 5; k++) body.geo(new THREE.CylinderGeometry(0.012, 0.012, gy1 - gy0, 5), col(lin(0x2a2b2d)), rmx(RM.gloss), at(-hw + 0.06 + k * (W - 0.12) / 5, (gy0 + gy1) / 2, b.z1 - 0.03));
  // tail lamps and plate on the rear of the deck
  const tail = [[1, C.lensTail], [-1, C.lensTail]];
  for (const [s, c] of tail) body.geo(rbox(0.16, 0.08, 0.04, 0.01, 1), wreck ? lin(0x0e0d0c) : lin(c), wreck ? RM.soot : RM.lens, at(s * (hw - 0.14), y - 0.1, b.z0 - 0.01));
  body.geo(new THREE.BoxGeometry(0.5, 0.11, 0.012), wreck ? lin(0x1c1816) : lin(C.plate), RM.plate, at(0, y - 0.12, b.z0 - 0.02));
  body.geo(new THREE.BoxGeometry(W, 0.05, 0.05), lin(C.trim), RM.trim, at(0, y - 0.24, b.z0 + 0.04));      // rear bar
  // mud flaps and fuel tank between the wheels
  body.geo(new THREE.BoxGeometry(0.3, 0.25, 0.35), lin(0x1a1a1b), RM.trim, at(-0.3, 0.42, (sp.axF + sp.axR) / 2 + 0.2));
}

// box lorry: the box with ribs, roll-up rear door, chassis rails, fuel tank, rear lamps, side guards
function boxParts(body, lamps, type, sp, wreck, near, wreckCol) {
  const b = sp.box, W = type.W, zl = b.z1 - b.z0, zc = (b.z0 + b.z1) / 2, hb = b.y1 - b.y0;
  const boxC = wreck ? null : lin(0xdedcd4);
  const bc = (p) => (wreck ? wreckCol(p, [0, 1, 0], null) : boxC);
  body.geo(near ? rbox(W, hb, zl, 0.04, 2) : new THREE.BoxGeometry(W, hb, zl), (a) => bc(a), wreck ? RM.rust : [0.5, 0.15], at(0, (b.y0 + b.y1) / 2, zc));
  if (near && !wreck) {
    for (let k = 1; k < 7; k++) for (const s of [1, -1]) body.geo(new THREE.BoxGeometry(0.02, hb - 0.06, 0.05), lin(0xc8c6be), [0.5, 0.2], at(s * (W / 2 + 0.008), (b.y0 + b.y1) / 2, b.z0 + zl * k / 7));
    for (const y of [b.y0 + 0.04, b.y1 - 0.04]) for (const s of [1, -1]) body.geo(new THREE.BoxGeometry(0.03, 0.06, zl), lin(0xb8b8b4), RM.metal, at(s * (W / 2 + 0.01), y, zc));
    // roll-up door: slats
    for (let k = 0; k < 12; k++) body.geo(new THREE.BoxGeometry(W - 0.16, 0.006, 0.01), lin(0xa8a6a0), [0.6, 0.2], at(0, b.y0 + 0.12 + k * (hb - 0.24) / 11, b.z0 - 0.004));
    body.geo(new THREE.BoxGeometry(W - 0.2, 0.04, 0.03), lin(0x8a8a86), RM.metal, at(0, b.y0 + 0.2, b.z0 - 0.015));
  }
  // chassis and under-run guard
  for (const s of [1, -1]) body.geo(new THREE.BoxGeometry(0.1, 0.22, 6.0), lin(C.under), RM.trim, at(s * 0.45, 0.9, 0.2));
  body.geo(new THREE.BoxGeometry(W - 0.3, 0.1, 0.08), lin(0x1c1c1c), RM.trim, at(0, 0.55, b.z0 + 0.15));
  for (const s of [1, -1]) {
    body.geo(new THREE.BoxGeometry(0.05, 0.08, 1.6), lin(0x2a2a2a), RM.trim, at(s * (W / 2 - 0.1), 0.62, (sp.axF + sp.axR) / 2 - 0.1));
    if (s < 0) body.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.7, near ? 14 : 8).rotateX(Math.PI / 2), wreck ? lin(0x2a2420) : lin(0x8e9196), RM.metal, at(-0.75, 0.75, 0.6));
    body.geo(new THREE.BoxGeometry(0.2, 0.3, 0.5), lin(0x1a1a1b), RM.trim, at(s * 0.75, 0.78, 0.0));   // battery / tool box
    // rear lamps on the under-run bar
    body.geo(rbox(0.28, 0.11, 0.05, 0.01, 1), wreck ? lin(0x0e0d0c) : lin(C.lensTail), wreck ? RM.soot : RM.lens, at(s * (W / 2 - 0.3), 0.72, b.z0 + 0.02));
    if (near && !wreck) lamps.geo(new THREE.PlaneGeometry(0.26, 0.09), lin(0xff2010), [0, 0], at(s * (W / 2 - 0.3), 0.72, b.z0 - 0.007, 0, Math.PI));
  }
  body.geo(new THREE.BoxGeometry(0.52, 0.11, 0.012), wreck ? lin(0x1c1816) : lin(C.plate), RM.plate, at(0, 0.72, b.z0 + 0.02 - 0.03));
  // mud flaps behind the rear wheels
  for (const s of [1, -1]) body.geo(new THREE.BoxGeometry(0.42, 0.4, 0.015), lin(0x151515), RM.rubber, at(s * (W / 2 - 0.3), 0.42, sp.axR - 0.62));
  // rear wheel arches (fenders) for the twin wheels
  for (const s of [1, -1]) {
    const g = new THREE.CylinderGeometry(sp.wr + 0.08, sp.wr + 0.08, 0.6, near ? 12 : 6, 1, true, -Math.PI / 2, Math.PI); g.rotateZ(Math.PI / 2); g.rotateX(0);
    body.geo(g, lin(0x1c1c1d), RM.trim, at(s * (W / 2 - 0.33), sp.wr, sp.axR));
  }
}

// ------------------------------------------------------------------ wheels (instanced by the game)
// unit tyre: radius 1, width 1 along x, the outer face at +x; vertex colours (sidewall, tread)
export function tyreGeometry(far, rimR = 0.62) {
  const b = new Buf(), seg = far ? 14 : 24;
  const prof = far ? [[rimR, -0.45], [0.92, -0.5], [1, -0.4], [1, 0.4], [0.92, 0.5], [rimR, 0.45]]
    : [[rimR + 0.02, -0.44], [0.8, -0.5], [0.95, -0.46], [1, -0.36], [1, -0.16], [0.975, -0.15], [0.975, -0.08], [1, -0.07], [1, 0.36], [0.95, 0.46], [0.8, 0.5], [rimR + 0.02, 0.44]];
  const side = lin(0x1d1d1f), tread = lin(0x111112), rm = RM.rubber;
  for (let k = 0; k < seg; k++) {
    const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2;
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, x0] = prof[i], [r1, x1] = prof[i + 1];
      const tr = (r0 >= 0.97 && r1 >= 0.97);
      // tread blocks: every other segment slightly lower on the tread
      const dr = !far && tr && k % 2 ? 0.012 : 0;
      const P = (r, x, a) => [x, Math.cos(a) * (r - (r >= 0.99 ? dr : 0)), Math.sin(a) * (r - (r >= 0.99 ? dr : 0))];
      const nx = -(r1 - r0), nr = (x1 - x0), l = Math.hypot(nx, nr) || 1;
      const N = (a) => [nx / l, Math.cos(a) * nr / l, Math.sin(a) * nr / l];
      const A = P(r0, x0, a0), B = P(r1, x1, a0), Cc = P(r1, x1, a1), D = P(r0, x0, a1);
      const col = tr ? tread : side;
      b.tri(A, Cc, B, N(a0), N(a1), N(a0), col, rm); b.tri(A, D, Cc, N(a0), N(a1), N(a1), col, rm);
    }
  }
  const g = b.build(); return g;
}
// unit rim: the face at +x (5 spokes), a dark barrel and brake disc behind
export function rimGeometry(far, rimR = 0.62) {
  const b = new Buf(), silver = lin(0xc4c8cd), dark = lin(0x2a2b2d), disc = lin(0x5a5c60);
  const R = rimR, seg = far ? 10 : 20;
  if (far) {
    b.geo(new THREE.CylinderGeometry(R, R, 0.9, seg).rotateZ(Math.PI / 2), silver, RM.metal, at(0, 0, 0));
    return b.build();
  }
  // face: a disc with five windows between the spokes, extruded a little
  const s = new THREE.Shape(), circ = (r, a0, a1, n) => { const o = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; o.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)); } return o; };
  s.setFromPoints(circ(R * 0.98, 0, Math.PI * 2, seg).slice(0, seg));
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2 + Math.PI / 5, r0 = R * 0.36, r1 = R * 0.84, da = Math.PI / 5 * 0.66;
    const pts = [...circ(r1, a - da, a + da, 4), ...circ(r0, a + da * 0.5, a - da * 0.5, 1)];
    s.holes.push(new THREE.Path(pts.reverse()));
  }
  const face = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.012, bevelSegments: 1, curveSegments: 1 });
  face.rotateY(Math.PI / 2);                 // extruded along +x
  b.geo(face, silver, RM.metal, at(0.22, 0, 0));
  // the outer lip and the barrel
  b.geo(new THREE.TorusGeometry(R * 0.99, 0.03, 3, seg).rotateY(Math.PI / 2), silver, RM.metal, at(0.36, 0, 0));
  const barrel = new THREE.CylinderGeometry(R * 0.97, R * 0.97, 0.75, seg, 1, true).rotateZ(Math.PI / 2);
  b.geo(barrel, dark, RM.trim, at(-0.05, 0, 0));
  b.geo(new THREE.CircleGeometry(R * 0.97, seg).rotateY(Math.PI / 2), dark, RM.trim, at(-0.1, 0, 0));
  b.geo(new THREE.CylinderGeometry(R * 0.7, R * 0.7, 0.06, 14, 1, true).rotateZ(Math.PI / 2), disc, RM.metal, at(0.08, 0, 0));
  b.geo(new THREE.CircleGeometry(R * 0.7, 14).rotateY(Math.PI / 2), disc, RM.metal, at(0.11, 0, 0));
  b.geo(new THREE.CylinderGeometry(R * 0.2, R * 0.2, 0.1, 10).rotateZ(Math.PI / 2), silver, RM.metal, at(0.3, 0, 0));   // centre cap
  return b.build();
}

// where the wheels are: [x, z, front, wheel index] for a type and its model
export function wheelSpots(type, S) {
  const tw = S.tw, x = type.W / 2 - tw / 2 - 0.03, out = [[x, S.axF, 1], [-x, S.axF, 1], [x, S.axR, 0], [-x, S.axR, 0]];
  if (S.dual) { out.push([x - tw - 0.02, S.axR, 0], [-(x - tw - 0.02), S.axR, 0]); }
  return out;
}

// ------------------------------------------------------------------ material
// MeshStandardMaterial with per-vertex roughness / metalness from the 'rm' attribute
export function carMaterial(opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 1.0, ...opts });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 rm;\nvarying vec2 vRM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM = rm;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRM;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vRM.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vRM.y;');
  };
  m.customProgramCacheKey = () => 'car-rm';
  return m;
}

// ------------------------------------------------------------------ service vehicles (cartypes.js special)
// National Guard truck and patrol car, ambulance, fire engine: the parts on top of the loft. Invented generic designs, no
// badges or text: the round door emblem is a plain red disc in a gold ring, numbers are drawn as seven-segment strokes.
const SEG7 = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
function specialParts(body, glass, lamps, type, sp, sh, paint, paintRM, wreck, near) {
  const W = type.W, L = type.L, zf = L / 2, zr = -L / 2, [zws, zrf] = sp.cab;
  const wc = (hex) => (wreck ? lin(hex === 'paint' ? 0x2e2019 : 0x221a16) : hex === 'paint' ? paint : lin(hex));
  const wr = (rm) => (wreck ? RM.rust : rm);
  const P = (hex) => [wc(hex), wr(hex === 'paint' ? paintRM : RM.trim)];
  const box = (w, h, d, hex, m, rm) => body.geo(new THREE.BoxGeometry(w, h, d), wc(hex), wr(rm || (hex === 'paint' ? paintRM : RM.trim)), m);
  const tube = (a, b, r, hex, rm, seg = 8) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(); if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const m = M4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(1, 1, 1));
    body.geo(near ? new THREE.CylinderGeometry(r, r, len, seg, 1, true) : new THREE.BoxGeometry(2 * r, len, 2 * r), wc(hex), wr(rm || RM.gloss), m);
  };
  const steel = 0x1c1d1f, gun = 0x18191b;
  const thin = (a, b) => tube(a, b, 0.0055, steel, RM.gloss, 3);         // a mesh wire: a three-sided prism
  // x of the body side at (z, y), between the sill and the roof edge
  const sideX = (z, y) => {
    const p = sh.ring(z).p;
    for (let j = SB; j < RC; j++) { const a = p[j], b = p[j + 1]; if (y >= a[1] && y <= b[1]) return a[0] + (b[0] - a[0]) * (y - a[1]) / Math.max(1e-6, b[1] - a[1]); }
    return y < p[SB][1] ? p[SB][0] : p[RC][0];
  };
  // seven-segment numbers: centre c, reading direction (rx, rz), turned by ry so that the plane faces out; on body or lamps
  const digits = (str, c, rx, rz, ry, h, hex, xAt) => {
    if (wreck || !near) return;
    const w = h * 0.55, t = h * 0.14, adv = w + h * 0.22, n = str.length;
    for (let k = 0; k < n; k++) {
      const u0 = (k - (n - 1) / 2) * adv, S7 = SEG7[+str[k]] || '';
      const segs = { a: [0, h / 2 - t / 2, w, t], d: [0, -h / 2 + t / 2, w, t], g: [0, 0, w, t], f: [-w / 2 + t / 2, h / 4, t, h / 2], e: [-w / 2 + t / 2, -h / 4, t, h / 2], b: [w / 2 - t / 2, h / 4, t, h / 2], c: [w / 2 - t / 2, -h / 4, t, h / 2] };
      for (const ch of S7) {
        const [u, v, sw, shh] = segs[ch], z = c[2] + rz * (u0 + u);
        const x = xAt ? xAt(z, c[1] + v - shh / 2, c[1] + v + shh / 2) : c[0] + rx * (u0 + u);      // on a side that leans in: clear of its lowest point
        body.geo(new THREE.PlaneGeometry(sw, shh), lin(hex), [0.4, 0], at(x, c[1] + v, z, 0, ry));
      }
    }
  };
  const sideNumber = (num) => { if (!num) return; const [str, z, y, h, col] = num; for (const s of [1, -1]) digits(str, [0, y, z], 0, -s, s * Math.PI / 2, h, col ?? 0xf2f2ee, (zz, ya, yb) => s * (Math.max(sideX(zz, ya), sideX(zz, yb)) + 0.004)); };
  // ---- emblem on the front doors: a red disc in a gold ring (abstract), the unit number
  if (sp.emblem && near && !wreck) for (const s of [1, -1]) {
    const [z, y, r] = sp.emblem, x = s * (sideX(z, y) + 0.003);
    body.geo(new THREE.CylinderGeometry(r, r, 0.006, 24).rotateZ(Math.PI / 2), lin(0xc9a23a), RM.chrome, at(x, y, z));
    body.geo(new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.006, 24).rotateZ(Math.PI / 2), lin(0xb3161a), [0.4, 0.05], at(x + s * 0.002, y, z));
  }
  sideNumber(sp.number);
  if (sp.numberR) { const [str, y, h, col] = sp.numberR; digits(str, [0, y, zr - 0.006], -1, 0, Math.PI, h, col); }
  // ---- steel mesh over side windows (index into sp.win)
  if (sp.grilleWin && near) for (const wi of sp.grilleWin) {
    const [lo, hi] = sp.win[wi], zm = (lo + hi) / 2, p = sh.ring(zm).p, y0 = p[G0][1] - 0.01, y1 = p[G1][1] + 0.02, xg = Math.max(p[F0][0], p[BE][0]) + 0.014;
    for (const s of [1, -1]) {
      const x = s * xg;
      for (const [a, b] of [[[x, y0, lo], [x, y0, hi]], [[x, y1, lo], [x, y1, hi]], [[x, y0, lo], [x, y1, lo]], [[x, y0, hi], [x, y1, hi]]]) box(0.02, Math.abs(b[1] - a[1]) + 0.025, Math.abs(b[2] - a[2]) + 0.025, steel, at(x, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2));
      if (!wreck) {
        const nz = Math.max(2, Math.round((hi - lo) / 0.075)), ny = Math.max(2, Math.round((y1 - y0) / 0.075));
        for (let k = 1; k < nz; k++) { const z = lo + (hi - lo) * k / nz; thin([x, y0, z], [x, y1, z]); }
        for (let k = 1; k < ny; k++) { const y = y0 + (y1 - y0) * k / ny; thin([x, y, lo], [x, y, hi]); }
      }
    }
  }
  // ---- split windscreen: a centre post
  if (type.id === 'guardtruck' || type.id === 'guard4x4') {
    const a = [0, sh.yT(zws - 0.02) - 0.01, zws - 0.02], b = [0, sh.top(zrf + 0.03) + 0.005, zrf + 0.03];
    const d = Math.hypot(b[1] - a[1], b[2] - a[2]), ny = (a[2] - b[2]) / d, nz = (b[1] - a[1]) / d;      // the glass normal (up and forward)
    box(0.05, 0.035, d, 'paint', at(0, (a[1] + b[1]) / 2 + ny * 0.012, (a[2] + b[2]) / 2 + nz * 0.012, Math.atan2(b[1] - a[1], a[2] - b[2])));
  }
  // ---- firing ports on the armoured box
  if (sp.ports && near) for (const [z, y] of sp.ports) for (const s of [1, -1]) {
    const x = s * (sideX(z, y) + 0.012);
    box(0.024, 0.16, 0.16, 'paint', at(x, y, z));
    if (!wreck) box(0.026, 0.05, 0.05, 0x0a0a0b, at(x + s * 0.002, y, z));
  }
  // ---- light bar (ambulance, fire engine): dark base, blue and red lenses that glow with the lights
  if (sp.lightbar) {
    const [z, len] = sp.lightbar, y = sh.top(z) + 0.02;
    box(len, 0.05, 0.26, 0x202224, at(0, y + 0.025, z));
    if (!wreck) for (const s of [1, -1]) {
      const g = new THREE.BoxGeometry(len / 2 - 0.04, 0.07, 0.22), m = at(s * len / 4, y + 0.085, z), col = s > 0 ? 0x1f4fd8 : 0xd81f1f;
      body.geo(g, lin(col), RM.lens, m);
      if (near) lamps.geo(new THREE.BoxGeometry(len / 2 - 0.03, 0.075, 0.225), lin(s > 0 ? 0x4a7aff : 0xff3a2a), [0, 0], m);
    }
  }
  if (type.id === 'guardtruck') guardTruckParts();
  if (type.id === 'guard4x4') guard4x4Parts();
  if (sp.fire) fireParts();
  if (type.id === 'ambulance' && near && !wreck) {      // amber flashers at the rear corners, a step under the rear doors
    for (const s of [1, -1]) body.geo(rbox(0.1, 0.1, 0.05, 0.015, 1), lin(0xd88a2a), RM.lens, at(s * (W / 2 - 0.12), sh.top(zr) - 0.1, zr - 0.01));
  }
  if (type.id === 'ambulance') box(W - 0.4, 0.05, 0.2, 0x1a1a1b, at(0, 0.42, zr - 0.05));

  function guardTruckParts() {
    // push bumper: a heavy base, a tubular ram frame with wings, steel mesh over the whole front
    const zb = zf + 0.22;
    box(W - 0.06, 0.26, 0.3, steel, at(0, 0.72, zf + 0.08));
    for (const x of [-0.6, 0.6]) box(0.1, 0.1, 0.26, steel, at(x, 1.0, zf + 0.1));
    for (const x of [-1.02, -0.36, 0.36, 1.02]) tube([x, 0.62, zb], [x, 1.62, zb], 0.04, steel);
    for (const y of [0.86, 1.22, 1.62]) tube([-1.02, y, zb], [1.02, y, zb], 0.035, steel);
    for (const s of [1, -1]) for (const y of [0.9, 1.6]) tube([s * 1.02, y, zb], [s * 1.14, y, zf - 0.18], 0.035, steel);
    if (near && !wreck) {
      for (let k = 0; k <= 28; k++) { const x = -0.98 + k * 1.96 / 28; thin([x, 0.88, zb - 0.01], [x, 1.6, zb - 0.01]); }
      for (let k = 0; k <= 10; k++) { const y = 0.88 + k * 0.72 / 10; thin([-0.98, y, zb - 0.01], [0.98, y, zb - 0.01]); }
    }
    // running boards and a rear step
    for (const s of [1, -1]) box(0.24, 0.05, 1.0, steel, at(s * (W / 2 - 0.06), 0.6, 0.98));
    box(W - 0.2, 0.08, 0.28, steel, at(0, 0.7, zr - 0.1));
    // roof: a mesh railing round the edge, the hatch and a small turret with a machine gun (a prop)
    const yR = sh.top(-0.5) + 0.01, xr = 1.04, za = zr + 0.15, zb2 = zrf - 0.15;
    for (const s of [1, -1]) {
      tube([s * xr, yR + 0.24, za], [s * xr, yR + 0.24, zb2], 0.02, steel);
      for (let k = 0; k <= 5; k++) { const z = za + (zb2 - za) * k / 5; tube([s * xr, yR, z], [s * xr, yR + 0.24, z], 0.02, steel, RM.gloss, 6); }
      if (near && !wreck) for (let k = 1; k < 30; k++) { const z = za + (zb2 - za) * k / 30; thin([s * xr, yR + 0.01, z], [s * xr, yR + 0.23, z]); }
    }
    for (const z of [za, zb2]) { tube([-xr, yR + 0.24, z], [xr, yR + 0.24, z], 0.02, steel); if (near && !wreck) for (let k = 1; k < 14; k++) { const x = -xr + 2 * xr * k / 14; thin([x, yR + 0.01, z], [x, yR + 0.23, z]); } }
    const zt = -0.7;
    body.geo(new THREE.CylinderGeometry(0.45, 0.48, 0.1, near ? 20 : 8), ...P('paint'), at(0, yR + 0.05, zt));
    // shield: front plate and two angled side plates, little vision windows
    const ys = yR + 0.1, sh0 = 0.36, zfp = zt + 0.5;
    const plate = (w, x, z, ry) => body.geo(near ? rbox(w, sh0, 0.035, 0.008, 1) : new THREE.BoxGeometry(w, sh0, 0.035), ...P('paint'), at(x, ys + sh0 / 2, z, 0, ry));
    plate(0.9, 0, zfp, 0);
    for (const s of [1, -1]) plate(0.6, s * 0.6, zfp - 0.22, s * 1.15);
    if (near && !wreck) {
      for (const x of [-0.24, 0.24]) {
        glass.geo(new THREE.PlaneGeometry(0.15, 0.07), [1, 1, 1], [0, 0], at(x, ys + 0.25, zfp + 0.02));
        body.geo(new THREE.BoxGeometry(0.19, 0.11, 0.02), lin(0x101012), RM.trim, at(x, ys + 0.25, zfp + 0.012));
      }
    }
    // the gun: post, cradle, receiver, barrel with a shroud and a flash hider, an ammunition box
    const yg = ys + 0.4;
    tube([0, yR + 0.05, zt + 0.1], [0, yg - 0.05, zt + 0.1], 0.035, gun, RM.metal, 8);
    box(0.13, 0.15, 0.5, gun, at(0, yg, zt + 0.05), [0.5, 0.55]);
    tube([0, yg + 0.01, zt + 0.3], [0, yg + 0.01, zt + 1.35], 0.022, gun, [0.45, 0.65], 8);
    tube([0, yg + 0.01, zt + 0.3], [0, yg + 0.01, zt + 0.62], 0.04, gun, [0.5, 0.55], 10);
    tube([0, yg + 0.01, zt + 1.3], [0, yg + 0.01, zt + 1.42], 0.032, gun, [0.45, 0.65], 8);
    box(0.12, 0.15, 0.24, 0x3a3f33, at(-0.16, yg - 0.03, zt + 0.02), RM.trim);
    if (near) for (const s of [1, -1]) tube([s * 0.04, yg, zt - 0.2], [s * 0.04, yg + 0.09, zt - 0.27], 0.014, gun, RM.trim, 6);
  }

  function guard4x4Parts() {
    // bonnet bulge, vertical-slot grille, round lamps in a tubular bull-bar with a winch
    const zm = (zws + 0.1 + zf - 0.12) / 2, len = zf - 0.12 - zws - 0.1, ang = Math.atan2(sh.belt(zws + 0.1) - sh.belt(zf - 0.12), len);
    body.geo(near ? rbox(0.86, 0.08, len, 0.03, 2) : new THREE.BoxGeometry(0.86, 0.08, len), ...P('paint'), at(0, sh.belt(zm) + 0.02, zm, ang));
    if (near) for (let k = 0; k < 10; k++) box(0.035, 0.4, 0.03, 'paint', at(-0.38 + k * 0.76 / 9, 1.155, zf - 0.01));
    for (const s of [1, -1]) {
      const x = s * 0.82, y = 1.15;
      body.geo(new THREE.CylinderGeometry(0.125, 0.125, 0.08, near ? 18 : 8).rotateX(Math.PI / 2), wc(C.gloss), wr(RM.gloss), at(x, y, zf + 0.03));
      if (!wreck) body.geo(new THREE.CircleGeometry(0.1, near ? 18 : 8), lin(C.lensHead), RM.lens, at(x, y, zf + 0.072));
      if (near && !wreck) lamps.geo(new THREE.CircleGeometry(0.1, 18), lin(0xfff4dc), [0, 0], at(x, y, zf + 0.075));
    }
    const zb = zf + 0.2;
    box(W - 0.12, 0.24, 0.24, steel, at(0, 0.78, zf + 0.1));
    for (const x of [-0.6, -0.24, 0.24, 0.6]) tube([x, 0.88, zb], [x, 1.42, zb], 0.035, steel);
    tube([-0.6, 1.42, zb], [0.6, 1.42, zb], 0.035, steel);
    for (const s of [1, -1]) { tube([s * 0.6, 1.42, zb], [s * 1.0, 1.3, zf + 0.06], 0.03, steel); tube([s * 0.6, 1.0, zb], [s * 1.0, 1.0, zf + 0.06], 0.03, steel); }
    body.geo(new THREE.CylinderGeometry(0.09, 0.09, 0.44, near ? 12 : 6).rotateZ(Math.PI / 2), wc(gun), wr(RM.metal), at(0, 0.98, zf + 0.2));
    if (near) box(0.06, 0.08, 0.08, 0x8a8c90, at(0, 0.86, zf + 0.3), RM.metal);
    // roof hatches and a low rack
    for (const z of [-0.35, -1.65]) body.geo(new THREE.CylinderGeometry(0.33, 0.35, 0.06, near ? 18 : 8), ...P('paint'), at(0, sh.top(z) + 0.02, z));
    const yr = sh.top(-1.8) + 0.1, z0 = zr + 0.3, z1 = -2.0;
    for (const s of [1, -1]) { tube([s * 0.88, yr, z0], [s * 0.88, yr, z1], 0.02, steel); for (const z of [z0, z1]) tube([s * 0.88, yr - 0.1, z], [s * 0.88, yr, z], 0.02, steel, RM.gloss, 6); }
    for (const z of [z0, (z0 + z1) / 2, z1]) tube([-0.88, yr, z], [0.88, yr, z], 0.018, steel);
    // the rear: spare wheel and jerry cans on a carrier, a step bumper
    box(W - 0.2, 0.2, 0.22, steel, at(0, 0.78, zr - 0.08));
    box(1.7, 0.06, 0.08, steel, at(0, 1.02, zr - 0.08));
    body.geo(new THREE.CylinderGeometry(0.44, 0.44, 0.3, near ? 20 : 10).rotateX(Math.PI / 2), lin(wreck ? 0x0e0d0c : 0x161617), RM.rubber, at(-0.45, 1.32, zr - 0.22));
    if (!wreck) body.geo(new THREE.CylinderGeometry(0.25, 0.25, 0.31, near ? 16 : 8).rotateX(Math.PI / 2), lin(0x26272a), RM.trim, at(-0.45, 1.32, zr - 0.22));
    for (const x of [0.36, 0.62]) body.geo(near ? rbox(0.17, 0.46, 0.34, 0.02, 1) : new THREE.BoxGeometry(0.17, 0.46, 0.34), wc(0x3b4232), wr([0.6, 0.1]), at(x, 1.3, zr - 0.2));
  }

  function fireParts() {
    // the locker body: red, three roll-up shutters a side and one at the back, a white stripe, a ladder on the roof
    const f = sp.fire, zl = f.z1 - f.z0, zc = (f.z0 + f.z1) / 2, hb = f.y1 - f.y0, alu = 0xb4b8bc;
    body.geo(near ? rbox(W, hb, zl, 0.04, 2) : new THREE.BoxGeometry(W, hb, zl), ...P('paint'), at(0, (f.y0 + f.y1) / 2, zc));
    const xo = W / 2 + (near ? 0.026 : 0), sy0 = f.y0 + 0.18, sy1 = f.y1 - 0.22, n = 3, gap = 0.1, pw = (zl - 0.3 - gap * (n - 1)) / n;
    for (const s of [1, -1]) {
      for (let k = 0; k < n; k++) {
        const z = f.z0 + 0.15 + pw / 2 + k * (pw + gap);
        box(0.02, sy1 - sy0, pw, alu, at(s * (xo + 0.004), (sy0 + sy1) / 2, z), [0.45, 0.6]);
        if (near && !wreck) {
          for (let q = 1; q < 22; q++) body.geo(new THREE.PlaneGeometry(pw - 0.02, 0.008), lin(0x6a6e72), RM.trim, at(s * (xo + 0.0155), sy0 + (sy1 - sy0) * q / 22, z, 0, s * Math.PI / 2));
          box(0.03, 0.04, pw * 0.6, 0x3a3c40, at(s * (xo + 0.02), sy0 + 0.08, z), RM.metal);
        }
      }
      if (!wreck) box(0.012, 0.1, zl - 0.1, 0xeeeeea, at(s * (xo + 0.002), f.y0 + 0.08, zc), [0.34, 0.1]);
      // rear fenders over the twin wheels, mud flaps
      const g = new THREE.CylinderGeometry(sp.wr + 0.08, sp.wr + 0.08, 0.62, near ? 12 : 6, 1, true, 0, Math.PI); g.rotateZ(Math.PI / 2);   // the upper half
      body.geo(g, wc(0x1c1c1d), wr(RM.trim), at(s * (W / 2 - 0.33), sp.wr, sp.axR));
      box(0.44, 0.4, 0.015, 0x151515, at(s * (W / 2 - 0.33), 0.42, sp.axR - 0.62), RM.rubber);
      box(0.05, 0.08, 1.6, 0x2a2a2a, at(s * (W / 2 - 0.1), 0.72, (sp.axF + sp.axR) / 2 - 0.3));
      body.geo(rbox(0.26, 0.12, 0.05, 0.01, 1), wreck ? lin(0x0e0d0c) : lin(C.lensTail), wreck ? RM.soot : RM.lens, at(s * (W / 2 - 0.25), f.y0 + 0.1, f.z0 - 0.01));
      if (near && !wreck) lamps.geo(new THREE.PlaneGeometry(0.24, 0.1), lin(0xff2010), [0, 0], at(s * (W / 2 - 0.25), f.y0 + 0.1, f.z0 - 0.037, 0, Math.PI));
    }
    box(W - 0.3, sy1 - sy0, 0.02, alu, at(0, (sy0 + sy1) / 2, f.z0 - 0.004), [0.45, 0.6]);
    if (near && !wreck) for (let q = 1; q < 22; q++) body.geo(new THREE.PlaneGeometry(W - 0.32, 0.008), lin(0x6a6e72), RM.trim, at(0, sy0 + (sy1 - sy0) * q / 22, f.z0 - 0.015, 0, Math.PI));
    box(W - 0.2, 0.08, 0.2, 0x3a3c40, at(0, f.y0 - 0.25, f.z0 - 0.06), RM.metal);
    for (const s of [1, -1]) box(0.12, 0.24, 6.4, C.under, at(s * 0.45, 0.85, 0.2));
    // ladder on the roof
    const yl = f.y1 + 0.16, l0 = f.z0 + 0.1, l1 = f.z1 + 0.2;
    for (const x of [-0.28, 0.28]) box(0.05, 0.09, l1 - l0, 0xc0c4c8, at(x, yl, (l0 + l1) / 2), RM.metal);
    for (let k = 0; k <= 15; k++) tube([-0.28, yl, l0 + (l1 - l0) * k / 15], [0.28, yl, l0 + (l1 - l0) * k / 15], 0.014, 0xc0c4c8, RM.metal, 6);
    for (const z of [l0 + 0.3, l1 - 0.5]) for (const x of [-0.3, 0.3]) box(0.05, 0.16, 0.05, 0x2a2a2c, at(x, f.y1 + 0.08, z));
    // the bumper is a face region; a hose reel on the back between the shutters' frame and the step
    if (near) body.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 14).rotateZ(Math.PI / 2), wc(0x8a1414), wr(RM.gloss), at(0, f.y0 + 0.02, f.z0 + 0.25));
  }
}

// the back of the guard truck (benches along both walls) and of the ambulance (a stretcher, a bench, cupboards)
function rearCompartment(body, type, sp, sh, I, iw, zBack, seatC, seat2, dash, wreck) {
  const fl = I.floor, z0 = zBack + 0.15, z1 = I.zSeat - 0.45, len = z1 - z0, zc = (z0 + z1) / 2;
  if (len < 0.5) return;
  const b = (w, h, d, col, x, y, z, rm = RM.cloth) => body.geo(new THREE.BoxGeometry(w, h, d), col, rm, at(x, y, z));
  if (type.id === 'guardtruck') {
    for (const s of [1, -1]) { b(0.42, 0.08, len, seatC, s * (iw - 0.26), fl + 0.42, zc); b(0.06, 0.42, len, seat2, s * (iw - 0.04), fl + 0.75, zc); b(0.3, 0.38, len, dash, s * (iw - 0.2), fl + 0.19, zc, RM.trim); }
    return;
  }
  // ambulance: the stretcher on the left, a bench and cupboards on the right
  const xs = -iw + 0.42, sl = Math.min(1.95, len - 0.1), zs = z0 + sl / 2 + 0.05;
  b(0.56, 0.06, sl, lin(wreck ? 0x1c1714 : 0x9aa0a6), xs, fl + 0.52, zs, RM.metal);
  b(0.5, 0.09, sl - 0.1, lin(wreck ? 0x1c1714 : 0x2a4a7a), xs, fl + 0.6, zs);
  for (const dz of [-1, 1]) for (const dx of [-1, 1]) b(0.03, 0.5, 0.03, lin(0x8a9096), xs + dx * 0.24, fl + 0.26, zs + dz * (sl / 2 - 0.1), RM.metal);
  b(0.42, 0.08, len * 0.6, seatC, iw - 0.26, fl + 0.42, z0 + len * 0.35);
  b(0.3, 0.38, len * 0.6, dash, iw - 0.2, fl + 0.19, z0 + len * 0.35, RM.trim);
  if (!wreck) b(0.34, 0.55, len, lin(0xd8dadc), iw - 0.18, Math.min(fl + 1.5, sh.yT(zc) - 0.4), zc, [0.5, 0.05]);
}
