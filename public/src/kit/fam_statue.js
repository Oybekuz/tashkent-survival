// Monuments on squares (set pieces that are not buildings): the equestrian statue of Amir Temur in the centre of Amir Temur Square.
// The bronze is a smooth body built from signed distance primitives (ellipsoids, round cones, shells) blended with a smooth
// minimum and meshed by surface nets (one vertex per cell crossing the surface, normals from the field's gradient); the cell
// size sets the level of detail. The polished granite plinth, its steps and the gilded inscription are ordinary geometry.
// monumentTile(tx, tz, ground) gives the tile builder (w/tilebuild.js) what to draw and the plinth's collision: walls round
// the plinth body (players climb the steps, not the horse) and a floor per step; the browser and the server build the same.
import { def } from './index.js';
import { M } from './geo.js';
import { defMaterial } from './materials.js';

defMaterial('lm_bronze', { color: [0.06, 0.047, 0.036], rough: 0.45, metal: 0.4 });
defMaterial('lm_granite_red', { color: [0.1, 0.034, 0.028], rough: 0.3, metal: 0 });
defMaterial('lm_gilt', { color: [0.95, 0.72, 0.32], rough: 0.3, metal: 0.9 });

// ------------------------------------------------------------------------------------------------------------------------------
// Signed distance primitives (life-size metres; the statue is drawn at scale S)
// ------------------------------------------------------------------------------------------------------------------------------
const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
// ellipsoid at c with radii r, turned by rz about z (pitch) then ry about y
function ellipsoid(c, r, rz = 0, ry = 0) {
  const cz = Math.cos(rz), sz = Math.sin(rz), cy = Math.cos(ry), sy = Math.sin(ry), R = Math.max(...r);
  return { bb: [c[0] - R, c[1] - R, c[2] - R, c[0] + R, c[1] + R, c[2] + R], f(x, y, z) {
    let dx = x - c[0], dy = y - c[1], dz = z - c[2];
    const ax = cy * dx - sy * dz, az = sy * dx + cy * dz; dx = ax; dz = az;          // undo ry
    const bx = cz * dx + sz * dy, by = -sz * dx + cz * dy; dx = bx; dy = by;         // undo rz
    const k0 = Math.hypot(dx / r[0], dy / r[1], dz / r[2]), k1 = Math.hypot(dx / (r[0] * r[0]), dy / (r[1] * r[1]), dz / (r[2] * r[2]));
    return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(...r);
  } };
}
// round cone from a (radius ra) to b (radius rb); sq < 1 flattens it across z about the plane z = (a.z + b.z) / 2
function cone(a, b, ra, rb, sq = 1) {
  const R = Math.max(ra, rb), zc = (a[2] + b[2]) / 2;
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2], l2 = bax * bax + bay * bay + baz * baz, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return { bb: [Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.min(a[2], b[2]) - R, Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, Math.max(a[2], b[2]) + R], f(x, y, z) {
    if (sq !== 1) z = zc + (z - zc) / sq;
    const px = x - a[0], py = y - a[1], pz = z - a[2], yy = px * bax + py * bay + pz * baz, zz = yy - l2;
    const qx = px * l2 - bax * yy, qy = py * l2 - bay * yy, qz = pz * l2 - baz * yy, x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2; let d;
    if (Math.sign(zz) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - rb;
    else if (Math.sign(yy) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - ra;
    else d = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
    return sq < 1 ? d * sq : d;
  } };
}
// rounded box (centre, half sizes, rounding), turned by ry about y
function rbox(c, h, rnd, ry = 0) {
  const cy = Math.cos(ry), sy = Math.sin(ry), R = Math.hypot(...h);
  return { bb: [c[0] - R, c[1] - R, c[2] - R, c[0] + R, c[1] + R, c[2] + R], f(x, y, z) {
    let dx = x - c[0], dz = z - c[2]; const ax = cy * dx - sy * dz, az = sy * dx + cy * dz;
    const qx = Math.abs(ax) - h[0] + rnd, qy = Math.abs(y - c[1]) - h[1] + rnd, qz = Math.abs(az) - h[2] + rnd;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - rnd;
  } };
}
// a chain of round cones through points [[x, y, z, r], ...]
const chain = (pts, sq = 1) => pts.slice(1).map((p, i) => cone(pts[i], p, pts[i][3], p[3], sq));

// A field: items [{ p: primitive, k: blend, op: 'u' | 's' }] in order; groups give named partial fields (shells use them).
class Field {
  constructor() { this.items = []; }
  add(p, k = 0.04, op = 'u') { (Array.isArray(p) ? p : [p]).forEach((q) => this.items.push({ p: q, k, op })); return this; }
  bbox() { const B = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const { p, op } of this.items) if (op === 'u') for (let i = 0; i < 3; i++) { B[i] = Math.min(B[i], p.bb[i]); B[i + 3] = Math.max(B[i + 3], p.bb[i + 3]); } return B; }
  // the field at a point using only `list` (indices into items); cull: skip primitives whose box is farther than d + k
  eval(x, y, z, list) {
    let d = 1e9; const I = this.items;
    for (let n = 0; n < list.length; n++) {
      const it = I[list[n]], b = it.p.bb;
      const ex = Math.max(b[0] - x, 0, x - b[3]), ey = Math.max(b[1] - y, 0, y - b[4]), ez = Math.max(b[2] - z, 0, z - b[5]), bd = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (it.op === 'u') { if (bd > d + it.k) continue; d = smin(d, it.p.f(x, y, z), it.k); }
      else if (bd < 0.5) d = smax(d, -it.p.f(x, y, z), it.k);              // subtraction (nostrils, eyes)
    }
    return d;
  }
}
// a shell over another field (cloth laid over the body): |g - off| - th, cut to where keep(x, y, z) <= 0
function shell(sub, off, th, keep, bb) {
  const all = sub.items.map((_, i) => i);
  return { bb, f(x, y, z) { const g = sub.eval(x, y, z, all); return Math.max(Math.abs(g - off) - th, keep(x, y, z)); } };
}

// ------------------------------------------------------------------------------------------------------------------------------
// Surface nets over a field: cells of size h, blocks of B cells skipped when far from the surface
// ------------------------------------------------------------------------------------------------------------------------------
function surfaceNets(F, h, S, emit) {
  const BB = F.bbox(), pad = 2 * h, B = 8, x0 = BB[0] - pad, y0 = BB[1] - pad, z0 = BB[2] - pad;
  const nx = Math.ceil((BB[3] + pad - x0) / h), ny = Math.ceil((BB[4] + pad - y0) / h), nz = Math.ceil((BB[5] + pad - z0) / h);
  const bx = Math.ceil(nx / B), by = Math.ceil(ny / B), bz = Math.ceil(nz / B), all = F.items.map((_, i) => i);
  const blocks = new Map(), half = Math.sqrt(3) * B * h / 2;
  for (let k = 0; k < bz; k++) for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) {
    const cx = x0 + (i + 0.5) * B * h, cy = y0 + (j + 0.5) * B * h, cz = z0 + (k + 0.5) * B * h, dc = F.eval(cx, cy, cz, all);
    if (Math.abs(dc) > half * 2.5 + 2 * h) continue;
    const list = [];
    for (let n = 0; n < F.items.length; n++) { const it = F.items[n], b = it.p.bb; const ex = Math.max(b[0] - cx, 0, cx - b[3]), ey = Math.max(b[1] - cy, 0, cy - b[4]), ez = Math.max(b[2] - cz, 0, cz - b[5]);
      if (it.op !== 'u' || Math.sqrt(ex * ex + ey * ey + ez * ez) <= Math.abs(dc) + 3 * half + it.k + 2 * h) list.push(n); }
    const V = new Float32Array((B + 1) ** 3);
    for (let c = 0; c <= B; c++) for (let b = 0; b <= B; b++) for (let a = 0; a <= B; a++) V[a + (B + 1) * (b + (B + 1) * c)] = F.eval(x0 + (i * B + a) * h, y0 + (j * B + b) * h, z0 + (k * B + c) * h, list);
    blocks.set(i + bx * (j + by * k), { V, list });
  }
  const val = (x, y, z) => {
    const i = Math.min(Math.floor(x / B), bx - 1), j = Math.min(Math.floor(y / B), by - 1), k = Math.min(Math.floor(z / B), bz - 1), bl = blocks.get(i + bx * (j + by * k));
    if (!bl) return NaN; const a = x - i * B, b = y - j * B, c = z - k * B; return bl.V[a + (B + 1) * (b + (B + 1) * c)];
  };
  const listAt = (x, y, z) => { const bl = blocks.get(Math.min(Math.floor(x / B), bx - 1) + bx * (Math.min(Math.floor(y / B), by - 1) + by * Math.min(Math.floor(z / B), bz - 1))); return bl ? bl.list : all; };
  // a vertex per cell whose corners change sign
  const vid = new Map(), P = [], N = [], C = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (const [key, bl] of blocks) {
    const bi = key % bx, bj = Math.floor(key / bx) % by, bk = Math.floor(key / (bx * by));
    for (let c = 0; c < B; c++) for (let b = 0; b < B; b++) for (let a = 0; a < B; a++) {
      const x = bi * B + a, y = bj * B + b, z = bk * B + c; if (x >= nx || y >= ny || z >= nz) continue;
      const v = []; let neg = 0;
      for (let n = 0; n < 8; n++) { const q = bl.V[(a + (n & 1)) + (B + 1) * ((b + ((n >> 1) & 1)) + (B + 1) * (c + (n >> 2)))]; v.push(q); if (q < 0) neg++; }
      if (neg === 0 || neg === 8) continue;
      let sx = 0, sy = 0, sz = 0, m = 0;
      for (const [p, q] of E) { if ((v[p] < 0) === (v[q] < 0)) continue; const t = v[p] / (v[p] - v[q]);
        sx += (p & 1) + ((q & 1) - (p & 1)) * t; sy += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t; sz += (p >> 2) + ((q >> 2) - (p >> 2)) * t; m++; }
      const px = x0 + (x + sx / m) * h, py = y0 + (y + sy / m) * h, pz = z0 + (z + sz / m) * h, L = bl.list, e = h * 0.5;
      let gx = F.eval(px + e, py, pz, L) - F.eval(px - e, py, pz, L), gy = F.eval(px, py + e, pz, L) - F.eval(px, py - e, pz, L), gz = F.eval(px, py, pz + e, L) - F.eval(px, py, pz - e, L);
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      const ao = Math.min(1, Math.max(0, 0.45 + F.eval(px + gx * 0.08, py + gy * 0.08, pz + gz * 0.08, L) / 0.12));   // crevices darker
      vid.set(x + nx * (y + ny * z), P.length / 3); P.push(px * S, py * S, pz * S); N.push(gx, gy, gz); C.push(0.55 + 0.45 * ao);
    }
  }
  // a quad per grid edge with a sign change, joining the four cells round it
  const T = [], cell = (x, y, z) => (x < 0 || y < 0 || z < 0 ? undefined : vid.get(x + nx * (y + ny * z)));
  for (const [key] of vid) {
    const x = key % nx, y = Math.floor(key / nx) % ny, z = Math.floor(key / (nx * ny));
    const v0 = val(x, y, z);
    for (let ax = 0; ax < 3; ax++) {
      const v1 = ax === 0 ? val(x + 1, y, z) : ax === 1 ? val(x, y + 1, z) : val(x, y, z + 1); if (!(v0 === v0) || !(v1 === v1) || (v0 < 0) === (v1 < 0)) continue;
      // the four cells sharing the edge from this cell's lowest corner along ax (this cell among them)
      const q = ax === 0 ? [cell(x, y - 1, z - 1), cell(x, y, z - 1), cell(x, y, z), cell(x, y - 1, z)]
        : ax === 1 ? [cell(x - 1, y, z - 1), cell(x - 1, y, z), cell(x, y, z), cell(x, y, z - 1)]
          : [cell(x - 1, y - 1, z), cell(x, y - 1, z), cell(x, y, z), cell(x - 1, y, z)];
      if (q.some((i) => i === undefined)) continue;
      for (const [a, b, c] of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {             // wound so the face looks along the field's gradient
        const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
        const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx, d = fx * (N[a * 3] + N[b * 3] + N[c * 3]) + fy * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + fz * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
        if (d >= 0) T.push(a, b, c); else T.push(a, c, b); }
    }
  }
  emit(P, N, C, T);
}

// ------------------------------------------------------------------------------------------------------------------------------
// The horse and rider (life size; +x the way the horse faces, y up, +z the horse's left)
// ------------------------------------------------------------------------------------------------------------------------------
const PITCH = 0.27, HIP = [-0.55, 1.12];                    // the forehand raised about the hips
const rp = (x, y, z = 0) => { const c = Math.cos(PITCH), s = Math.sin(PITCH), dx = x - HIP[0], dy = y - HIP[1]; return [HIP[0] + dx * c - dy * s, HIP[1] + dx * s + dy * c, z]; };
const rpt = (p) => { const q = rp(p[0], p[1], p[2]); return p.length > 3 ? [...q, p[3]] : q; };
const SADDLE = rp(0.12, 1.5);                                 // seat of the saddle
const HEAD = { poll: [1.03, 2.42], muz: [1.2, 1.93] };       // the horse's poll and muzzle (life size)
const BIT = [HEAD.muz[0] - 0.02, HEAD.muz[1] + 0.02];

function horse(F) {
  const K = 0.07;
  // trunk
  const trunk = new Field();
  trunk.add([ellipsoid(rp(0.0, 1.16), [0.74, 0.37, 0.33], PITCH), ellipsoid(rp(0.6, 1.18), [0.36, 0.44, 0.32], PITCH - 0.25), ellipsoid(rp(-0.64, 1.22), [0.42, 0.35, 0.27], PITCH + 0.1),
    ellipsoid(rp(0.22, 1.0), [0.42, 0.26, 0.27], PITCH - 0.1), ellipsoid(rp(0.48, 1.44), [0.32, 0.13, 0.12], PITCH - 0.15), ellipsoid(rp(-0.25, 1.06), [0.3, 0.22, 0.25], PITCH + 0.25)], K);
  for (const s of [1, -1]) trunk.add([ellipsoid(rp(-0.58, 1.14, 0.11 * s), [0.34, 0.3, 0.17], PITCH + 0.3), ellipsoid(rp(0.55, 1.12, 0.15 * s), [0.2, 0.36, 0.15], PITCH - 0.45),
    ellipsoid(rp(0.72, 1.02, 0.11 * s), [0.14, 0.17, 0.11], PITCH)], K);   // hindquarters, shoulders, breast muscles
  F.add(trunk.items.map((i) => i.p), K);
  // neck (arched, crest up), head carried high and tucked, the face near vertical
  const H = HEAD;
  F.add(chain([rpt([0.6, 1.3, 0, 0.27]), [0.84, 1.88, 0, 0.21], [0.95, 2.2, 0, 0.14], [H.poll[0] - 0.03, H.poll[1] - 0.02, 0, 0.1]], 0.6), 0.08);
  F.add(chain([rpt([0.5, 1.5, 0, 0.12]), [0.72, 2.05, 0, 0.12], [0.87, 2.33, 0, 0.09], [H.poll[0] - 0.05, H.poll[1] + 0.06, 0, 0.06]], 0.5), 0.08);   // crest
  F.add(ellipsoid([0.86, 1.7, 0], [0.16, 0.26, 0.15], -0.5), 0.08);                                                               // throat / underside of the neck
  F.add([ellipsoid([H.poll[0] + 0.02, H.poll[1] - 0.03, 0], [0.12, 0.12, 0.1], -1.2), ellipsoid([H.poll[0] + 0.03, H.poll[1] - 0.15, 0], [0.09, 0.12, 0.075], -1.1)], 0.05);   // poll, jowls
  F.add(cone([H.poll[0] + 0.03, H.poll[1] - 0.02, 0], [H.muz[0] - 0.01, H.muz[1] + 0.05, 0], 0.1, 0.078, 1.0), 0.05);           // face
  F.add(ellipsoid([H.muz[0], H.muz[1], 0], [0.085, 0.1, 0.08], -0.15), 0.04);                                                    // muzzle
  F.add(ellipsoid([H.muz[0] - 0.035, H.muz[1] - 0.05, 0], [0.06, 0.04, 0.05], -0.2), 0.02);                                       // lower lip / chin
  for (const s of [1, -1]) {
    F.add(cone([H.poll[0] - 0.03, H.poll[1] + 0.07, 0.055 * s], [H.poll[0] - 0.02, H.poll[1] + 0.21, 0.07 * s], 0.035, 0.008), 0.025);   // ears
    F.add(ellipsoid([H.poll[0] + 0.08, H.poll[1] - 0.1, 0.07 * s], [0.03, 0.022, 0.02], -1.1), 0.01);                                  // eyes
    F.add(ellipsoid([H.muz[0] + 0.05, H.muz[1] - 0.01, 0.04 * s], [0.022, 0.026, 0.022]), 0.015, 's');                                 // nostrils
  }
  // mane: heavy locks off the crest, lying on the right side and lifting in the wind; a forelock
  for (let i = 0; i < 11; i++) { const t = i / 10, c = rp(0.52 + 0.08 * t, 1.55 + 0.1 * t); const base = [c[0] + (H.poll[0] - 0.08 - c[0]) * t, c[1] + (H.poll[1] + 0.02 - c[1]) * t * (1.15 - 0.15 * t)];
    const tip = [base[0] - 0.12 - 0.05 * Math.sin(i * 1.9), base[1] - 0.2 + 0.06 * Math.cos(i * 2.3), -0.2 - 0.05 * Math.sin(i * 1.3)];
    F.add(chain([[base[0], base[1] + 0.04, -0.03, 0.06], [(base[0] + tip[0]) / 2 - 0.03, (base[1] + tip[1]) / 2 + 0.03, -0.14, 0.045], [...tip, 0.02]], 0.6), 0.035); }
  F.add(chain([[H.poll[0] - 0.02, H.poll[1] + 0.06, 0, 0.04], [H.poll[0] + 0.06, H.poll[1] - 0.04, -0.02, 0.03], [H.poll[0] + 0.1, H.poll[1] - 0.12, -0.04, 0.015]], 0.6), 0.02);
  // legs: [x, y, z, r] joints; hind legs carry the weight, the left foreleg reaches down to the ground, the right one is raised
  for (const s of [1, -1]) {
    const z = 0.15 * s, fw = s > 0 ? 0.03 : -0.02;
    F.add(chain([[-0.62, 1.12, z, 0.23], [-0.35 + fw, 0.76, z, 0.149], [-0.62 + fw, 0.46, z * 0.9, 0.086], [-0.66 + fw, 0.4, z * 0.9, 0.069], [-0.44 + fw, 0.13, z * 0.85, 0.048], [-0.4 + fw, 0.09, z * 0.85, 0.057], [-0.33 + fw, 0.03, z * 0.85, 0.052]]), 0.05);
    F.add(ellipsoid([-0.42 + fw, 0.7, z], [0.1, 0.16, 0.09], 0.5), 0.05);                                                         // gaskin muscle
    F.add(cone([-0.33 + fw, 0.035, z * 0.85], [-0.3 + fw, 0.0, z * 0.85], 0.06, 0.07), 0.015);                                    // hoof
  }
  const sh = (z) => rp(0.58, 1.02, z);
  F.add(chain([[...sh(-0.16), 0.13], [0.84, 0.97, -0.15, 0.115], [1.1, 0.6, -0.14, 0.075], [1.14, 0.54, -0.14, 0.069], [1.36, 0.2, -0.13, 0.048], [1.4, 0.14, -0.13, 0.057], [1.47, 0.07, -0.13, 0.052]]), 0.05);   // right fore, stepping far forward
  F.add(cone([1.47, 0.075, -0.13], [1.51, 0.035, -0.13], 0.06, 0.07), 0.015);
  F.add(chain([[...sh(0.16), 0.13], [0.82, 1.18, 0.16, 0.115], [1.12, 1.33, 0.16, 0.075], [1.16, 1.3, 0.16, 0.069], [1.05, 0.95, 0.16, 0.048], [1.06, 0.88, 0.16, 0.057], [1.14, 0.83, 0.16, 0.052]]), 0.05);   // left fore, raised
  F.add(cone([1.14, 0.83, 0.16], [1.2, 0.8, 0.16], 0.06, 0.068), 0.015);
  // tail: thick and flowing back, its end on the ground slab (a support of the bronze)
  F.add(chain([[...rp(-0.98, 1.32), 0.07], [-1.2, 1.24, -0.02, 0.1], [-1.4, 1.02, -0.05, 0.11], [-1.5, 0.72, -0.04, 0.12], [-1.48, 0.42, 0.0, 0.11], [-1.38, 0.2, 0.02, 0.09], [-1.3, 0.05, 0.0, 0.09]], 0.45), 0.06);
  for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6; F.add(chain([[-1.25 - 0.22 * t, 1.18 - 0.6 * t, -0.03, 0.05], [-1.42 - 0.12 * Math.sin(i * 1.7), 0.9 - 0.75 * t, 0.04 * Math.sin(i * 2.1), 0.045], [-1.4 - 0.1 * Math.cos(i), 0.5 - 0.4 * t, 0.03 * Math.cos(i * 1.3), 0.035]], 0.5), 0.04); }   // locks of the tail
  return trunk;
}

function rider(F, trunk) {
  const [sx, sy] = SADDLE, K = 0.04;
  // saddle cloth (shabrack) over the barrel with a scalloped lower edge, the saddle, breast collar with pendants, bridle, reins
  F.add(shell(trunk, 0.035, 0.022, (x, y, z) => { const lx = x - sx; const yl = sy - 0.52 + 0.045 * Math.abs(Math.sin(lx * 26)); return Math.max(Math.abs(lx + 0.02) - 0.55, yl - (y - (x - sx) * Math.tan(PITCH))); },
    [sx - 0.7, sy - 0.75, -0.45, sx + 0.7, sy + 0.25, 0.45]), 0.01);
  F.add([rbox([sx, sy + 0.02, 0], [0.26, 0.06, 0.21], 0.05), cone([sx + 0.2, sy + 0.04, 0], [sx + 0.27, sy + 0.17, 0], 0.05, 0.04), cone([sx - 0.24, sy + 0.04, 0], [sx - 0.3, sy + 0.14, 0], 0.06, 0.04)], 0.03);
  const bc = []; for (let i = 0; i <= 10; i++) { const a = -1.2 + 2.4 * i / 10; const c = rp(0.78 + 0.06 * Math.cos(a), 1.2, 0); bc.push([c[0] + 0.12 * Math.cos(a), c[1] - 0.05 * Math.cos(a), 0.3 * Math.sin(a), 0.022]); }
  F.add(chain(bc), 0.01);
  for (let i = 1; i < 10; i += 2) { const p = bc[i]; F.add(cone([p[0], p[1], p[2]], [p[0] + 0.01, p[1] - 0.11, p[2]], 0.012, 0.03), 0.01); }
  const H = HEAD;
  for (const s of [1, -1]) { F.add(chain([[H.poll[0] + 0.01, H.poll[1] + 0.02, 0.075 * s, 0.014], [H.poll[0] + 0.1, H.poll[1] - 0.2, 0.085 * s, 0.014], [BIT[0], BIT[1], 0.07 * s, 0.014]]), 0.008);   // cheek straps
    F.add(cone([BIT[0], BIT[1], 0.075 * s], [BIT[0], BIT[1], 0.0], 0.022, 0.022), 0.008); F.add(ellipsoid([BIT[0], BIT[1], 0.08 * s], [0.03, 0.03, 0.012]), 0.006); }   // bit rings
  F.add(chain([[H.muz[0] - 0.06, H.muz[1] + 0.12, -0.085, 0.014], [H.muz[0] + 0.03, H.muz[1] + 0.13, 0, 0.014], [H.muz[0] - 0.06, H.muz[1] + 0.12, 0.085, 0.014]]), 0.006);   // noseband
  F.add(chain([[H.poll[0] + 0.02, H.poll[1] + 0.0, -0.08, 0.013], [H.poll[0] + 0.1, H.poll[1] - 0.04, 0, 0.013], [H.poll[0] + 0.02, H.poll[1] + 0.0, 0.08, 0.013]]), 0.006);   // browband
  for (const s of [1, -1]) F.add(chain([[BIT[0], BIT[1], 0.08 * s, 0.013], [0.98, 1.95, 0.2 * s, 0.013], [sx + 0.36 * RIDER_S, sy + 0.42 * RIDER_S, 0.13 * s * RIDER_S, 0.013]]), 0.006);   // reins
  return riderBody(scaled(F, [sx, sy, 0], RIDER_S));
}
// the rider is cast a little larger than life against the horse (as on the monument)
const RIDER_S = 1.12;
function scaled(F, c, k) {
  return { add(p, kk = 0.04, op = 'u') { for (const q of Array.isArray(p) ? p : [p]) F.add({ bb: [c[0] + (q.bb[0] - c[0]) * k, c[1] + (q.bb[1] - c[1]) * k, c[2] + (q.bb[2] - c[2]) * k, c[0] + (q.bb[3] - c[0]) * k, c[1] + (q.bb[4] - c[1]) * k, c[2] + (q.bb[5] - c[2]) * k],
    f: (x, y, z) => q.f(c[0] + (x - c[0]) / k, c[1] + (y - c[1]) / k, c[2] + (z - c[2]) / k) * k }, kk * k, op); return this; }, map: (p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, c[2] + (p[2] - c[2]) * k] };
}
function riderBody(F) {
  const [sx, sy] = SADDLE, K = 0.04;
  // rider: seat, robe skirt over the thighs, torso in armour, belt, shoulders
  const px = sx - 0.02, py = sy + 0.12;
  F.add([ellipsoid([px, py, 0], [0.21, 0.14, 0.21]), ellipsoid([px + 0.02, py + 0.24, 0], [0.18, 0.21, 0.21], 0.05), ellipsoid([px + 0.04, py + 0.45, 0], [0.17, 0.18, 0.25], 0.05),
    ellipsoid([px + 0.04, py + 0.52, 0], [0.14, 0.12, 0.28])], K);
  for (const s of [1, -1]) F.add(ellipsoid([px + 0.05, py + 0.52, 0.23 * s], [0.1, 0.07, 0.09]), 0.03);                         // pauldrons
  F.add(ellipsoid([px + 0.06, py + 0.36, 0], [0.16, 0.2, 0.23], 0.1), 0.05);                                                     // breastplate
  F.add(cone([px + 0.03, py + 0.12, 0], [px - 0.02, py - 0.06, 0], 0.22, 0.27, 1), 0.05);                                           // coat skirt over the saddle
  F.add(rbox([px + 0.02, py + 0.13, 0], [0.17, 0.035, 0.2], 0.03), 0.01);                                                         // belt
  for (const s of [1, -1]) {
    const z = 0.13 * s, hip = [px, py, z], knee = [px + 0.36, py - 0.22, 0.36 * s], ank = [px + 0.24, py - 0.66, 0.38 * s], toe = [px + 0.4, py - 0.68, 0.38 * s];
    F.add(chain([[...hip, 0.11], [...knee, 0.075], [...ank, 0.055]]), K);
    F.add(chain([[...ank, 0.055], [...toe, 0.04]]), 0.03);                                                                         // boot
    F.add(cone([ank[0] - 0.02, ank[1] + 0.25, ank[2]], [ank[0] - 0.01, ank[1] + 0.02, ank[2]], 0.07, 0.06), 0.02);                // boot shaft
    F.add(chain([[px - 0.06, py + 0.05, 0.19 * s, 0.05], [knee[0] - 0.08, knee[1] - 0.06, 0.37 * s, 0.03], [knee[0] - 0.12, knee[1] - 0.25, 0.4 * s, 0.022]], 0.7), 0.04);   // robe skirt
    F.add(chain([[toe[0] - 0.1, toe[1] - 0.04, toe[2] - 0.05 * s, 0.01], [toe[0] - 0.1, toe[1] - 0.09, toe[2], 0.01], [toe[0] - 0.1, toe[1] - 0.04, toe[2] + 0.05 * s, 0.01]]), 0.004);   // stirrup
  }
  // head: neck, face with beard, helmet with a tall point and a plume swept back
  const hx = px + 0.07, hy = py + 0.86;
  F.add(cone([px + 0.05, py + 0.6, 0], [hx, hy - 0.08, 0], 0.07, 0.06), 0.03);
  F.add([ellipsoid([hx, hy, 0], [0.105, 0.12, 0.095]), ellipsoid([hx + 0.07, hy - 0.06, 0], [0.055, 0.07, 0.07]), ellipsoid([hx + 0.08, hy - 0.12, 0], [0.06, 0.07, 0.065], -0.4)], 0.03);   // skull, face, beard
  F.add(ellipsoid([hx + 0.12, hy - 0.01, 0], [0.03, 0.022, 0.016]), 0.01);                                                         // nose
  F.add(ellipsoid([hx - 0.01, hy + 0.07, 0], [0.125, 0.12, 0.12]), 0.01);                                                     // helmet bowl
  F.add(cone([hx - 0.01, hy + 0.05, 0], [hx - 0.01, hy + 0.09, 0], 0.13, 0.126), 0.008);                                          // rim band
  F.add(cone([hx - 0.015, hy + 0.14, 0], [hx - 0.025, hy + 0.24, 0], 0.07, 0.014), 0.03);                                          // point
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; F.add(ellipsoid([hx - 0.01 + Math.cos(a) * 0.128, hy + 0.08, Math.sin(a) * 0.125], [0.022, 0.03, 0.022]), 0.008); }   // crown studs
  F.add(chain([[hx - 0.025, hy + 0.22, 0, 0.02], [hx - 0.08, hy + 0.3, 0, 0.026], [hx - 0.16, hy + 0.33, 0.01, 0.02], [hx - 0.24, hy + 0.32, 0.02, 0.014]], 0.7), 0.015);   // plume swept back
  F.add(chain([[hx - 0.09, hy + 0.03, -0.09, 0.03], [hx - 0.13, hy - 0.08, -0.08, 0.025], [hx - 0.13, hy - 0.08, 0.08, 0.025], [hx - 0.09, hy + 0.03, 0.09, 0.03]], 0.9), 0.02);   // neck guard
  // right arm stretched forward and up, open palm with the fingers up; left hand holds the reins
  const shR = [px + 0.06, py + 0.5, -0.22], elR = [px + 0.33, py + 0.62, -0.3], wrR = [px + 0.6, py + 0.78, -0.34];
  F.add(chain([[...shR, 0.075], [...elR, 0.058], [...wrR, 0.045]]), K);
  F.add(rbox([wrR[0] + 0.03, wrR[1] + 0.07, wrR[2]], [0.022, 0.06, 0.05], 0.02), 0.02);                                         // palm
  for (let f = 0; f < 4; f++) { const z = wrR[2] - 0.035 + f * 0.023; F.add(cone([wrR[0] + 0.035, wrR[1] + 0.12, z], [wrR[0] + 0.045 + 0.004 * f, wrR[1] + 0.2 - 0.01 * Math.abs(f - 1.5), z + (f - 1.5) * 0.008], 0.013, 0.01), 0.006); }
  F.add(cone([wrR[0] + 0.03, wrR[1] + 0.06, wrR[2] - 0.05], [wrR[0] + 0.06, wrR[1] + 0.11, wrR[2] - 0.09], 0.014, 0.011), 0.006);   // thumb
  const shL = [px + 0.06, py + 0.5, 0.22], elL = [px + 0.15, py + 0.24, 0.29], hdL = [sx + 0.36, sy + 0.42, 0.13];
  F.add(chain([[...shL, 0.075], [...elL, 0.058], [...hdL, 0.045]]), K);
  F.add(ellipsoid(hdL, [0.055, 0.045, 0.045]), 0.02);
  // sword on the left, round shield hung on the right side by the knee
  F.add(cone([px + 0.02, py + 0.1, 0.24], [px - 0.5, py - 0.5, 0.34], 0.03, 0.025), 0.01);
  F.add(cone([px + 0.04, py + 0.12, 0.24], [px + 0.16, py + 0.24, 0.25], 0.018, 0.018), 0.005);
  F.add(ellipsoid([px - 0.12, py - 0.36, -0.44], [0.16, 0.16, 0.035]), 0.01);
  F.add(ellipsoid([px - 0.12, py - 0.36, -0.47], [0.05, 0.05, 0.035]), 0.01);
  return { shoulders: [F.map(shL), F.map(shR)], px, py };
}

// the cloak: a sheet from the shoulders blown back and a little up, folds growing toward the edge (two faces and an edge band)
function cloak(g, lod, S, sh) {
  const nu = lod >= 2 ? 4 : lod ? 10 : 36, nv = lod >= 2 ? 3 : lod ? 8 : 28, th = 0.018;
  // u from the shoulder seam back to the free edge, v across: at the seam the cloth spans the back from shoulder to shoulder,
  // further back it is gathered into a tall flag that lifts and falls, with folds running along it
  const [shL, shR] = sh;
  const pos = (u, v) => {
    const seamZ = shL[2] + (shR[2] - shL[2]) * v, seamY = shL[1] + 0.02 - 0.05 * Math.sin(v * Math.PI);
    const x = shL[0] - 0.12 - 1.45 * u - 0.1 * Math.sin(v * Math.PI) * u + 0.12 * u * u * Math.sin(v * 9), top = seamY + 0.28 * u - 0.08 * u * u, bottom = seamY - 0.78 * u + 0.18 * u * u;
    const y = top + (bottom - top) * v * Math.min(1, u * 2.2), zMid = 0.12 * u;
    const fold = (0.012 + 0.05 * u) * Math.sin(v * Math.PI * 4 + u * 3.5) * (1 - 0.4 * u * u);
    const z = seamZ * (1 - Math.min(0.75, u * 1.1)) + zMid + fold + 0.06 * u * Math.sin(u * 6);
    return [x + fold * 0.3, y + (v - 0.5) * 0.06 * (1 - u), z];
  };
  const o = g._buf('lm_bronze'), grid = [];
  for (let j = 0; j <= nv; j++) { const row = []; for (let i = 0; i <= nu; i++) row.push(pos(i / nu, j / nv)); grid.push(row); }
  const nrm = (i, j) => { const a = grid[j][Math.min(nu, i + 1)], b = grid[j][Math.max(0, i - 1)], c = grid[Math.min(nv, j + 1)][i], d = grid[Math.max(0, j - 1)][i];
    const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2]; const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1; return n.map((q) => q / l); };
  for (const side of [1, -1]) {
    const idx = [];
    for (let j = 0; j <= nv; j++) { const row = []; for (let i = 0; i <= nu; i++) { const p = grid[j][i], n = nrm(i, j), sg = side; const col = 0.75 + 0.25 * (j / nv);
      row.push(g._v(o, (p[0] + n[0] * th * sg) * S, (p[1] + n[1] * th * sg) * S, (p[2] + n[2] * th * sg) * S, n[0] * sg, n[1] * sg, n[2] * sg, i / nu, j / nv, [col, col, col])); } idx.push(row); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = idx[j][i], b = idx[j][i + 1], c = idx[j + 1][i], d = idx[j + 1][i + 1]; if (side > 0) { g._tri(o, a, c, d); g._tri(o, a, d, b); } else { g._tri(o, a, d, c); g._tri(o, a, b, d); } }
  }
}

// ------------------------------------------------------------------------------------------------------------------------------
// The monument: plinth (local frame: centre of the plinth on the ground, +x the way the horse faces)
// ------------------------------------------------------------------------------------------------------------------------------
export const PLINTH = { L: 10.2, W: 4.4, r: 0.55, steps: [[13.0, 7.2, 0.2], [12.2, 6.4, 0.4], [11.4, 5.6, 0.6]], top: 2.75, slab: 3.0, slabOut: 0.15 };
export const STATUE_S = 2.55;
const GRANITE = [1, 1, 1], SLAB = [1.25, 1.18, 1.15];
function rrPts(L, W, r, n) { const P = []; for (const [cx, cz, q] of [[L / 2 - r, W / 2 - r, 0], [-L / 2 + r, W / 2 - r, 1], [-L / 2 + r, -W / 2 + r, 2], [L / 2 - r, -W / 2 + r, 3]]) for (let k = 0; k <= n; k++) { const a = (q + k / n) * Math.PI / 2; P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } return P; }
function slabRR(g, mat, L, W, r, y0, y1, n, col) {
  const P = rrPts(L, W, r, n), o = g._buf(mat), m = P.length;
  for (let i = 0; i < m; i++) { const a = P[i], b = P[(i + 1) % m], nx = b[1] - a[1], nz = -(b[0] - a[0]), l = Math.hypot(nx, nz) || 1;
    const na = [(a[0] - Math.sign(a[0]) * (L / 2 - r)), (a[1] - Math.sign(a[1]) * (W / 2 - r))], la = Math.hypot(...na), nb = [(b[0] - Math.sign(b[0]) * (L / 2 - r)), (b[1] - Math.sign(b[1]) * (W / 2 - r))], lb = Math.hypot(...nb);
    const n1 = la > 1e-6 && r > 0 ? [na[0] / la, na[1] / la] : [nx / l, nz / l], n2 = lb > 1e-6 && r > 0 ? [nb[0] / lb, nb[1] / lb] : [nx / l, nz / l];
    const u = (p) => Math.hypot(p[0], p[1]);
    const v0 = g._v(o, a[0], y0, a[1], n1[0], 0, n1[1], u(a), y0, col), v1 = g._v(o, a[0], y1, a[1], n1[0], 0, n1[1], u(a), y1, col), v2 = g._v(o, b[0], y1, b[1], n2[0], 0, n2[1], u(b), y1, col), v3 = g._v(o, b[0], y0, b[1], n2[0], 0, n2[1], u(b), y0, col);
    g._tri(o, v0, v1, v2); g._tri(o, v0, v2, v3); }
  const c = g._v(o, 0, y1, 0, 0, 1, 0, 0, 0, col), ring = P.map((p) => g._v(o, p[0], y1, p[1], 0, 1, 0, p[0], p[1], col));
  for (let i = 0; i < m; i++) g._tri(o, c, ring[(i + 1) % m], ring[i]);
}
// gilded letters on the front face (a stroke font for the name; the motto lines as rows of small gilded marks)
const STROKES = { A: [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.22, 0.42, 0.78, 0.42]], M: [[0, 0, 0, 1], [0, 1, 0.5, 0.45], [0.5, 0.45, 1, 1], [1, 1, 1, 0]], I: [[0.5, 0, 0.5, 1]], R: [[0, 0, 0, 1], [0, 1, 0.75, 1], [0.75, 1, 0.9, 0.85], [0.9, 0.85, 0.9, 0.65], [0.9, 0.65, 0.75, 0.52], [0.75, 0.52, 0, 0.52], [0.4, 0.52, 0.95, 0]],
  T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]], E: [[0, 0, 0, 1], [0, 1, 0.9, 1], [0, 0.5, 0.75, 0.5], [0, 0, 0.9, 0]], U: [[0, 1, 0, 0.2], [0, 0.2, 0.2, 0], [0.2, 0, 0.8, 0], [0.8, 0, 1, 0.2], [1, 0.2, 1, 1]] };
function letters(g, text, x, y, h, w, sp) {
  let u = x - (text.length * (w + sp) - sp) / 2;
  for (const ch of text) { for (const [a0, b0, a1, b1] of STROKES[ch] || []) { const p = [u + a0 * w, y + b0 * h], q = [u + a1 * w, y + b1 * h], L = Math.hypot(q[0] - p[0], q[1] - p[1]), ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    g.push(M.mul(M.translate(p[0], p[1], 0), M.rotZ(ang))); g.box('lm_gilt', -0.02, -0.022, 0, L + 0.02, 0.022, 0.012, { skip: 'z' }); g.pop(); } u += w + sp; }
}
function inscription(g, lod) {
  // drawn on a plane facing +z at z = 0, centred on x; placed on the plinth's front face by the caller
  if (lod >= 2) return;
  letters(g, 'AMIR TEMUR', 0, 2.05, 0.3, 0.21, 0.07);
  if (lod) return;
  [[1.68, 2.05], [1.43, 2.35], [1.18, 1.95], [0.93, 1.4]].forEach(([y, w]) => { const n = Math.round(w / 0.085); for (let k = 0; k < n; k++) { if (k % 7 === 6) continue; const x = -w / 2 + k * w / n; g.box('lm_gilt', x, y, 0, x + w / n * 0.7, y + 0.12, 0.01, { skip: 'z' }); } });
}
let FIELD = null;
const fieldOf = () => { if (FIELD) return FIELD; const F = new Field(); const trunk = horse(F); const R = rider(F, trunk);
  F.add(rbox([0.05, -0.03, 0], [1.85, 0.07, 0.62], 0.06), 0.05);                                // the bronze ground slab
  F.add(ellipsoid([1.45, -0.02, -0.1], [0.32, 0.1, 0.3]), 0.08); F.add(ellipsoid([-1.3, -0.02, 0], [0.3, 0.08, 0.25]), 0.08);   // rock under the hooves and the tail
  FIELD = { F, R }; return FIELD; };
export function drawMonument(g, lod) {
  // plinth: three low steps, the body with rounded corners, the lighter top slab with a small overhang
  for (const [L, W, y] of PLINTH.steps) slabRR(g, 'lm_granite_red', L, W, PLINTH.r + (L - PLINTH.L) / 2, y - 0.2 - (y === 0.2 ? 0.6 : 0), y, lod ? 3 : 6, GRANITE);
  slabRR(g, 'lm_granite_red', PLINTH.L, PLINTH.W, PLINTH.r, PLINTH.steps[2][2], PLINTH.top, lod ? 3 : 8, GRANITE);
  slabRR(g, 'lm_granite_red', PLINTH.L + PLINTH.slabOut * 2, PLINTH.W + PLINTH.slabOut * 2, PLINTH.r + PLINTH.slabOut, PLINTH.top, PLINTH.slab, lod ? 3 : 8, SLAB);
  if (!lod) {                                                                                     // joints between the granite slabs of the long faces
    const y0 = PLINTH.steps[2][2], y1 = PLINTH.top, n = 6, u0 = -PLINTH.L / 2 + PLINTH.r, u1 = PLINTH.L / 2 - PLINTH.r;
    for (const sd of [1, -1]) for (let k = 1; k < n; k++) { const x = u0 + (u1 - u0) * k / n; g.box('lm_granite_red', x - 0.012, y0, sd > 0 ? PLINTH.W / 2 : -PLINTH.W / 2 - 0.004, x + 0.012, y1, sd > 0 ? PLINTH.W / 2 + 0.004 : -PLINTH.W / 2, { only: sd > 0 ? 'Z' : 'z', color: [0.7, 0.66, 0.66] }); }
  }
  g.push(M.mul(M.translate(PLINTH.L / 2 + 0.002, 0, 0), M.rotY(Math.PI / 2))); inscription(g, lod); g.pop();
  // bronze
  const { F, R } = fieldOf(), S = STATUE_S, h = lod >= 2 ? 0.19 : lod ? 0.067 : 0.021;
  g.push(M.translate(0, PLINTH.slab, 0));
  surfaceNets(F, h, S, (P, N, C, T) => { const o = g._buf('lm_bronze'), base = [];
    for (let i = 0; i < P.length / 3; i++) base.push(g._v(o, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], P[i * 3] * 0.5, P[i * 3 + 1] * 0.5, [C[i], C[i], C[i]]));
    for (let i = 0; i < T.length; i += 3) g._tri(o, base[T[i]], base[T[i + 1]], base[T[i + 2]]); });
  cloak(g, lod, S, R.shoulders);
  g.pop();
}
def('lm_amir_timur', { kind: 'merge', lods: 3, player: false, size: [11, 11, 6] }, (g, lod) => drawMonument(g, lod));

// ------------------------------------------------------------------------------------------------------------------------------
// Placement and collision
// ------------------------------------------------------------------------------------------------------------------------------
// world position of the plinth's centre and the way the horse faces (world x east, z south): the cut-out in the central lawn of
// Amir Temur Square (map object w1096697823), facing west-north-west toward Sayilgoh street
export const MONUMENTS = [{ id: 'amir_timur', part: 'lm_amir_timur', x: 4.6, z: -3.0, dir: [-0.92, -0.39] }];
export function monumentTile(tx, tz, ground) {
  const TILE = 256, ox = tx * TILE, oz = tz * TILE, out = { draws: [], phys: { segs: [], segIds: [], floors: [], ramps: [] }, ids: [] };
  for (const mo of MONUMENTS) {
    if (Math.floor(mo.x / TILE) !== tx || Math.floor(mo.z / TILE) !== tz) continue;
    const lx = mo.x - ox, lz = mo.z - oz, l = Math.hypot(...mo.dir), c = mo.dir[0] / l, s = -mo.dir[1] / l;   // local +x -> world (c, -s)
    let y0 = 1e9; for (const [ax, az] of [[0, 0], [5, 2.6], [-5, 2.6], [5, -2.6], [-5, -2.6]]) y0 = Math.min(y0, ground(lx + ax * c + az * s, lz - ax * s + az * c));   // on the lowest ground under it
    out.ids.push(mo.id); out.draws.push({ name: mo.part, m: [c, 0, s, lx, 0, 1, 0, y0, -s, 0, c, lz] });
    const W = (x, z) => [lx + x * c + z * s, lz - x * s + z * c];
    // a floor on every step; walls round the plinth body up past the horse (nobody climbs the statue)
    for (const [L, Wd, y] of PLINTH.steps) { const p = W(0, 0); out.phys.floors.push(p[0], p[1], c, -s, L / 2, Wd / 2, y0 + y); }
    const P = rrPts(PLINTH.L, PLINTH.W, PLINTH.r, 2);
    for (let i = 0; i < P.length; i++) { const a = W(...P[i]), b = W(...P[(i + 1) % P.length]); out.phys.segs.push(a[0], a[1], b[0], b[1], y0 + PLINTH.steps[2][2], y0 + PLINTH.slab + 7.5, 0); out.phys.segIds.push('mon' + mo.id + ':' + i); }
  }
  return out;
}
