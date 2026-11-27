// Geometry accumulator shared by the tile worker and the landmark builders.
// Every vertex carries position, normal, uv3 (u, v, texture layer) and an sRGB tint.
import { Earcut } from '../vendor/earcut.js';
import { L } from './util.js';

// ------------------------------------------------------------------------------------------ geometry accumulator
export class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.nv = 0; }
  v(x, y, z, nx, ny, nz, u, v, l, col) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v, l); this.c.push(col[0], col[1], col[2]);
    return this.nv++;
  }
  wall(x0, z0, x1, z1, y0, y1, nx, nz, u0, u1, v0, v1, l, col) {
    const a = this.v(x0, y0, z0, nx, 0, nz, u0, v0, l, col), b = this.v(x1, y0, z1, nx, 0, nz, u1, v0, l, col);
    const c = this.v(x1, y1, z1, nx, 0, nz, u1, v1, l, col), d = this.v(x0, y1, z0, nx, 0, nz, u0, v1, l, col);
    if (-(z1 - z0) * nx + (x1 - x0) * nz > 0) this.i.push(a, b, c, a, c, d); else this.i.push(a, c, b, a, d, c);
  }
  // arbitrary quad a,b,c,d ([x,y,z]) made to face `f`; uv from world scale unless given
  quad(a, b, c, d, l, col, f, uv) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ln = Math.hypot(nx, ny, nz) || 1; nx /= ln; ny /= ln; nz /= ln;
    let flip = false;
    if (f && nx * f[0] + ny * f[1] + nz * f[2] < 0) { flip = true; nx = -nx; ny = -ny; nz = -nz; }
    uv = uv || [0, 0, 1, 0, 1, 1, 0, 1];
    const ia = this.v(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1], l, col), ib = this.v(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[3], l, col);
    const ic = this.v(c[0], c[1], c[2], nx, ny, nz, uv[4], uv[5], l, col), id = this.v(d[0], d[1], d[2], nx, ny, nz, uv[6], uv[7], l, col);
    if (flip) this.i.push(ia, ic, ib, ia, id, ic); else this.i.push(ia, ib, ic, ia, ic, id);
  }
  tri3(a, b, c, l, col, f, uv) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const ln = Math.hypot(nx, ny, nz) || 1; nx /= ln; ny /= ln; nz /= ln;
    let flip = false;
    if (f && nx * f[0] + ny * f[1] + nz * f[2] < 0) { flip = true; nx = -nx; ny = -ny; nz = -nz; }
    uv = uv || [0, 0, 1, 0, 0.5, 1];
    const ia = this.v(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1], l, col), ib = this.v(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[3], l, col);
    const ic = this.v(c[0], c[1], c[2], nx, ny, nz, uv[4], uv[5], l, col);
    if (flip) this.i.push(ia, ic, ib); else this.i.push(ia, ib, ic);
  }
  // push triangle so that it faces +y (up) or -y
  triY(a, b, c, up) {
    const p = this.p;
    const ny = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]);
    if ((ny > 0) === up) this.i.push(a, b, c); else this.i.push(a, c, b);
  }
  // flat polygon (flat [x,z,...] with optional hole index list) at height y
  poly(flat, holes, y, up, scale, l, col) {
    const tris = Earcut.triangulate(flat, holes && holes.length ? holes : null, 2);
    const base = this.nv, ny = up ? 1 : -1;
    for (let k = 0; k < flat.length; k += 2) this.v(flat[k], y, flat[k + 1], 0, ny, 0, flat[k] * scale, flat[k + 1] * scale, l, col);
    for (let k = 0; k < tris.length; k += 3) this.triY(base + tris[k], base + tris[k + 1], base + tris[k + 2], up);
  }
  // box with bottom at cy, rotated by ang about Y. sx along local x, sz along local z.
  box(cx, cy, cz, sx, sy, sz, ang, l, col, uvs = 2, noTop = false) {
    const c = Math.cos(ang), s = Math.sin(ang), hx = sx / 2, hz = sz / 2;
    const P = (lx, lz) => [cx + lx * c - lz * s, cz + lx * s + lz * c];
    const q = [P(-hx, -hz), P(hx, -hz), P(hx, hz), P(-hx, hz)];
    const N = [[s, -c], [c, s], [-s, c], [-c, -s]];
    const len = [sx, sz, sx, sz];
    for (let k = 0; k < 4; k++) {
      const a = q[k], b = q[(k + 1) % 4];
      this.wall(a[0], a[1], b[0], b[1], cy, cy + sy, N[k][0], N[k][1], 0, len[k] / uvs, cy / uvs, (cy + sy) / uvs, l, col);
    }
    if (!noTop) {
      const y = cy + sy;
      this.quad([q[0][0], y, q[0][1]], [q[1][0], y, q[1][1]], [q[2][0], y, q[2][1]], [q[3][0], y, q[3][1]], l, col, [0, 1, 0], [0, 0, sx / uvs, 0, sx / uvs, sz / uvs, 0, sz / uvs]);
    }
  }
  cyl(cx, y0, cz, r0, r1, h, seg, l, col, cap = false) {
    const base = this.nv;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      this.v(cx + ca * r0, y0, cz + sa * r0, ca, 0, sa, k / seg * 2, y0 / 2, l, col);
      this.v(cx + ca * r1, y0 + h, cz + sa * r1, ca, 0, sa, k / seg * 2, (y0 + h) / 2, l, col);
    }
    for (let k = 0; k < seg; k++) { const a = base + k * 2; this.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    if (cap) {
      const ctr = this.v(cx, y0 + h, cz, 0, 1, 0, 0.5, 0.5, l, col), b2 = this.nv;
      for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; this.v(cx + Math.cos(a) * r1, y0 + h, cz + Math.sin(a) * r1, 0, 1, 0, 0, 0, l, col); }
      for (let k = 0; k < seg; k++) this.i.push(ctr, b2 + (k + 1) % seg, b2 + k);
    }
  }
  // low-poly ellipsoid (tree crowns); darker underneath for cheap shading
  blob(cx, cy, cz, rx, ry, seg, rings, col, jit) {
    const base = this.nv;
    for (let r = 0; r <= rings; r++) {
      const ph = (r / rings) * Math.PI, sp = Math.sin(ph), cp = Math.cos(ph);
      const sh = 0.7 + 0.3 * (1 - r / rings);
      const cc = [col[0] * sh, col[1] * sh, col[2] * sh];
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2 + r * 0.4;
        const j = (k === seg || r === 0 || r === rings) ? 1 : 1 + jit[(r * 7 + k * 3) % jit.length];
        const nx = Math.cos(a) * sp, nz = Math.sin(a) * sp;
        this.v(cx + nx * rx * j, cy + cp * ry * j, cz + nz * rx * j, nx, cp, nz, 0.5, 0.5, L.WHITE, cc);
      }
    }
    const w = seg + 1;
    for (let r = 0; r < rings; r++) for (let k = 0; k < seg; k++) {
      const a = base + r * w + k, b = a + w;
      this.i.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  cone(cx, y0, cz, r, h, seg, l, col) {
    const base = this.nv, sl = r / Math.hypot(r, h);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      this.v(cx + ca * r, y0, cz + sa * r, ca, sl, sa, k / seg * 3, 0, l, [col[0] * 0.7, col[1] * 0.7, col[2] * 0.7]);
      this.v(cx, y0 + h, cz, ca, sl, sa, k / seg * 3, 1, l, col);
    }
    for (let k = 0; k < seg; k++) { const a = base + k * 2; this.i.push(a, a + 1, a + 2); }
  }
  finish() {
    if (!this.nv) return null;
    const col = new Uint8Array(this.c.length);
    for (let k = 0; k < col.length; k++) { const v = this.c[k]; col[k] = v < 0 ? 0 : v > 255 ? 255 : v; }
    return { pos: new Float32Array(this.p), nor: new Float32Array(this.n), uv3: new Float32Array(this.u), col, idx: new Uint32Array(this.i) };
  }
}

// ---- extra primitives used by hand-built landmarks ----
// surface of revolution: profile = [[radius, y], ...] from bottom to top
Geo.prototype.lathe = function (cx, cz, profile, seg, l, col, uScale = 1, vScale = 1, y0 = 0) {
  const base = this.nv, n = profile.length;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const [r, y] = profile[k];
    if (k) acc += Math.hypot(r - profile[k - 1][0], y - profile[k - 1][1]);
    const p0 = profile[Math.max(0, k - 1)], p1 = profile[Math.min(n - 1, k + 1)];
    let ny = -(p1[0] - p0[0]), nr = p1[1] - p0[1];
    const nl = Math.hypot(ny, nr) || 1; ny /= nl; nr /= nl;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      this.v(cx + ca * r, y0 + y, cz + sa * r, ca * nr, ny, sa * nr, (j / seg) * uScale, acc * vScale, l, col);
    }
  }
  const w = seg + 1;
  for (let k = 0; k < n - 1; k++) for (let j = 0; j < seg; j++) {
    const a = base + k * w + j, b = a + w;
    this.i.push(a, b, a + 1, a + 1, b, b + 1);
  }
};
// onion / hemispherical dome sitting on a drum; r = radius, h = dome height, bulge >1 makes it onion-shaped
Geo.prototype.dome = function (cx, y, cz, r, h, seg, l, col, bulge = 1.0, uScale = 8) {
  const prof = [], N = 10;
  for (let k = 0; k <= N; k++) {
    const t = k / N, a = t * Math.PI / 2;
    let rr = Math.cos(a) * r;
    if (bulge > 1) rr *= 1 + (bulge - 1) * Math.sin(t * Math.PI) * 0.9;
    const yy = Math.sin(a) * h * (bulge > 1 ? 0.8 + 0.2 * t : 1) + (bulge > 1 ? t * t * h * 0.25 : 0);
    prof.push([Math.max(0.01, rr), yy]);
  }
  this.lathe(cx, cz, prof, seg, l, col, uScale, 0.25, y);
};
// flat disc facing up
Geo.prototype.disc = function (cx, y, cz, r, seg, l, col, scale = 0.125) {
  const c = this.v(cx, y, cz, 0, 1, 0, cx * scale, cz * scale, l, col), b = this.nv;
  for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; this.v(x, y, z, 0, 1, 0, x * scale, z * scale, l, col); }
  for (let k = 0; k < seg; k++) this.i.push(c, b + (k + 1) % seg, b + k);
};
// ring of boxes (columns, crenellations...)
Geo.prototype.ringBoxes = function (cx, cz, r, n, y, sx, sy, sz, l, col, a0 = 0) {
  for (let k = 0; k < n; k++) { const a = a0 + (k / n) * Math.PI * 2; this.box(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, sx, sy, sz, -a + Math.PI / 2, l, col); }
};
// pointed (ogee-ish) arch panel recessed into a wall: drawn as a flat tinted polygon on the wall plane
Geo.prototype.archPanel = function (x, y, z, w, h, ang, l, col, off = 0.06) {
  const c = Math.cos(ang), s = Math.sin(ang), nx = -s, nz = c, hw = w / 2, N = 8, base = this.nv;
  const pts = [[-hw, 0], [hw, 0]];
  const spring = h * 0.55;
  for (let k = 0; k <= N; k++) { const t = k / N; pts.push([hw * Math.cos(t * Math.PI / 2) * (1 - t * 0.15), spring + (h - spring) * Math.sin(t * Math.PI / 2)]); }
  for (let k = N; k >= 0; k--) { const t = k / N; pts.push([-hw * Math.cos(t * Math.PI / 2) * (1 - t * 0.15), spring + (h - spring) * Math.sin(t * Math.PI / 2)]); }
  for (const [lx, ly] of pts) this.v(x + c * lx + nx * off, y + ly, z + s * lx + nz * off, nx, 0, nz, lx / 4, ly / 4, l, col);
  for (let k = 1; k < pts.length - 1; k++) {
    const a = base, b = base + k, d = base + k + 1, P = this.p;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[d * 3] - P[a * 3], vy = P[d * 3 + 1] - P[a * 3 + 1], vz = P[d * 3 + 2] - P[a * 3 + 2];
    const cxn = uy * vz - uz * vy, czn = ux * vy - uy * vx;
    if (cxn * nx + czn * nz > 0) this.i.push(a, b, d); else this.i.push(a, d, b);
  }
};
