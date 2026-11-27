// Hand-built landmark models. Each builder receives ctx = { g: Geo, lm, col(x0,z0,x1,z1,r), signs[] }
// and draws in world coordinates, anchored to the real OSM footprint (lm.obb / lm.pole / lm.poly).
import { L } from './util.js';

const WHITE = [246, 244, 238], MARBLE = [250, 248, 244], TURQ = [255, 255, 255], BRONZE = [104, 88, 54], GOLD = [214, 170, 70], BRICK = [232, 208, 160];
const CONC = [214, 212, 206], DARK = [58, 60, 64], GLASS = [200, 226, 240], GRANITE = [150, 112, 98], STEEL = [150, 156, 162];

// local frame from an oriented bounding box [cx, cz, hw, hd, ang]
function frame(o, cx = o[0], cz = o[1]) {
  const c = Math.cos(o[4]), s = Math.sin(o[4]);
  return { cx, cz, hw: o[2], hd: o[3], ang: o[4], c, s, P: (lx, lz) => [cx + lx * c - lz * s, cz + lx * s + lz * c], dir: (lx, lz) => [lx * c - lz * s, lx * s + lz * c] };
}
// frame from a centre and a heading
function frameAt(x, z, ang) { return frame([x, z, 0, 0, ang]); }

// generic cylinder between two points
function tube(g, a, b, r0, r1, seg, layer, col) {
  let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1; dx /= len; dy /= len; dz /= len;
  let ux = -dz, uy = 0, uz = dx;
  if (Math.abs(dy) > 0.99) { ux = 1; uy = 0; uz = 0; }
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const ring = (p, r, k) => { const t = (k / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); return [p[0] + (ux * c + vx * s) * r, p[1] + (uy * c + vy * s) * r, p[2] + (uz * c + vz * s) * r]; };
  for (let k = 0; k < seg; k++) {
    const t = ((k + 0.5) / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    g.quad(ring(a, r0, k), ring(a, r0, k + 1), ring(b, r1, k + 1), ring(b, r1, k), layer, col, [ux * c + vx * s, uy * c + vy * s, uz * c + vz * s], [k / seg * 2, 0, (k + 1) / seg * 2, 0, (k + 1) / seg * 2, len / 4, k / seg * 2, len / 4]);
  }
}

function minaret(g, x, z, h, r, layer, body, capTint = TURQ) {
  g.cyl(x, 0, z, r * 1.3, r * 1.15, 3, 10, layer, body);
  g.cyl(x, 3, z, r, r * 0.72, h - 10, 12, layer, body);
  for (const k of [0.3, 0.55, 0.78]) g.cyl(x, h * k, z, r * (1 - k * 0.24) + 0.05, r * (1 - k * 0.24) + 0.05, 1.3, 12, L.MAJOLICA, WHITE);
  g.cyl(x, h - 7, z, r * 0.72, r * 1.2, 1.2, 12, layer, body);
  g.cyl(x, h - 5.8, z, r * 1.2, r * 1.2, 1.1, 12, L.MAJOLICA, WHITE, true);
  g.cyl(x, h - 4.7, z, r * 0.62, r * 0.62, 2.6, 10, layer, body);
  g.dome(x, h - 2.1, z, r * 0.78, r * 1.2, 10, L.DOME, capTint, 1.25);
  g.cyl(x, h - 0.6, z, 0.08, 0.02, 2.4, 5, L.WHITE, GOLD);
}

function domeOnDrum(g, x, y, z, r, drumH, domeH, drumLayer, drumTint, bulge = 1.12, ribs = 16) {
  g.cyl(x, y, z, r, r, drumH, 20, drumLayer, drumTint);
  g.cyl(x, y + drumH - 0.9, z, r + 0.06, r + 0.06, 0.9, 20, L.MAJOLICA, WHITE);
  g.dome(x, y + drumH, z, r * 0.98, domeH, 20, L.DOME, TURQ, bulge, ribs);
  g.cyl(x, y + drumH + domeH * (bulge > 1 ? 1.02 : 0.98), z, 0.12, 0.03, Math.max(1.5, r * 0.35), 5, L.WHITE, GOLD);
}

// tall portal (pishtaq) standing on a wall. (x, z) = centre on the wall line, (nx, nz) = outward normal.
function pishtaq(g, x, z, nx, nz, w, h, d, layer, tint) {
  const ang = Math.atan2(nz, nx) - Math.PI / 2;     // local x along the wall
  const cx = x + nx * d / 2, cz = z + nz * d / 2;
  g.box(cx, 0, cz, w, h, d, ang, layer, tint, 4);
  const pa = Math.atan2(-nx, nz);
  g.archPanel(x + nx * d, 0.2, z + nz * d, w * 0.62, h * 0.8, pa, L.WHITE, [26, 30, 40], 0.05);
  g.archPanel(x + nx * d, 0.2, z + nz * d, w * 0.74, h * 0.87, pa, L.MAJOLICA, WHITE, 0.03);
  const tx = -nz, tz = nx;
  for (const sgn of [1, -1]) g.box(x + tx * w * 0.44 * sgn + nx * (d + 0.02), h * 0.06, z + tz * w * 0.44 * sgn + nz * (d + 0.02), w * 0.08, h * 0.9, 0.06, ang, L.MAJOLICA, WHITE, 3);
  g.box(x + nx * (d + 0.02), h * 0.9, z + nz * (d + 0.02), w * 0.96, h * 0.07, 0.06, ang, L.MAJOLICA, WHITE, 3);
}

// columns around an oriented box, optionally with colliders
function colonnade(ctx, f, off, spacing, h, cw, layer, tint, collide) {
  const g = ctx.g, a = f.hw + off, b = f.hd + off;
  const side = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / spacing)); for (let k = 0; k < n; k++) { const t = k / n, p = f.P(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); g.box(p[0], 0, p[1], cw, h, cw, f.ang, layer, tint, 4); if (collide) ctx.col(p[0], p[1], p[0], p[1], cw * 0.6); } };
  side(-a, -b, a, -b); side(a, -b, a, b); side(a, b, -a, b); side(-a, b, -a, -b);
}

function ellipsePts(f, a, b, n) { const out = []; for (let k = 0; k < n; k++) { const t = (k / n) * Math.PI * 2; out.push(f.P(Math.cos(t) * a, Math.sin(t) * b)); } return out; }

function stadium(ctx, H, seatCols) {
  const { g, lm } = ctx, f = frame(lm.obb), N = 48, a = f.hw, b = f.hd;
  const O = ellipsePts(f, a, b, N), I = ellipsePts(f, a * 0.56, b * 0.5, N), R = ellipsePts(f, a * 0.72, b * 0.7, N);
  for (let k = 0; k < N; k++) {
    const j = (k + 1) % N, gap = k % 12 === 0;
    const o0 = O[k], o1 = O[j], i0 = I[k], i1 = I[j];
    const mx = (o0[0] + o1[0]) / 2 - f.cx, mz = (o0[1] + o1[1]) / 2 - f.cz, ml = Math.hypot(mx, mz) || 1, nx = mx / ml, nz = mz / ml;
    if (gap) {
      // entrance cut: side walls only
      for (const [p, q, sg] of [[o0, i0, 1], [o1, i1, -1]]) {
        const tx = (o1[0] - o0[0]) * sg, tz = (o1[1] - o0[1]) * sg;
        g.quad([p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], 1.6, q[1]], [p[0], H, p[1]], L.CONCRETE, CONC, [tx, 0, tz]);
        ctx.col(p[0], p[1], q[0], q[1]);
      }
      // lintel over the gate
      g.quad([o0[0], H * 0.55, o0[1]], [o1[0], H * 0.55, o1[1]], [o1[0], H, o1[1]], [o0[0], H, o0[1]], L.CONCRETE, CONC, [nx, 0, nz]);
      continue;
    }
    g.wall(o0[0], o0[1], o1[0], o1[1], 0, H, nx, nz, k * 2, k * 2 + 2, 0, H / 6, k % 2 ? L.CONCRETE : L.OFFICE_WIN, CONC);
    g.quad([i0[0], 1.6, i0[1]], [i1[0], 1.6, i1[1]], [o1[0], H, o1[1]], [o0[0], H, o0[1]], L.ROOF_METAL, seatCols[Math.floor(k / 3) % seatCols.length], [-nx, 1, -nz], [0, 0, 1, 0, 1, 6, 0, 6]);
    g.wall(i0[0], i0[1], i1[0], i1[1], 0, 1.6, -nx, -nz, 0, 1, 0, 0.3, L.WHITE, [236, 236, 236]);
    ctx.col(o0[0], o0[1], o1[0], o1[1]); ctx.col(i0[0], i0[1], i1[0], i1[1]);
    // canopy
    const r0 = R[k], r1 = R[j];
    g.quad([o0[0], H + 3, o0[1]], [o1[0], H + 3, o1[1]], [r1[0], H + 7, r1[1]], [r0[0], H + 7, r0[1]], L.WHITE, [240, 240, 240], [0, 1, 0]);
    g.quad([o0[0], H + 2.9, o0[1]], [o1[0], H + 2.9, o1[1]], [r1[0], H + 6.9, r1[1]], [r0[0], H + 6.9, r0[1]], L.WHITE, [176, 178, 182], [0, -1, 0]);
    if (k % 3 === 0) tube(g, [o0[0], H, o0[1]], [r0[0], H + 7, r0[1]], 0.3, 0.2, 5, L.WHITE, STEEL);
    g.wall(o0[0], o0[1], o1[0], o1[1], H, H + 3, nx, nz, 0, 1, 0, 1, L.WHITE, [226, 228, 232]);
  }
}

function airliner(ctx, x, z, yaw, tail = [0, 150, 178]) {
  const g = ctx.g, f = frameAt(x, z, yaw), Y = 3.9, W3 = (lx, y, lz) => { const p = f.P(lx, lz); return [p[0], y, p[1]]; };
  tube(g, W3(-14, Y, 0), W3(15, Y, 0), 1.95, 1.95, 12, L.WHITE, [240, 240, 238]);
  tube(g, W3(15, Y, 0), W3(19.5, Y - 0.4, 0), 1.95, 0.35, 12, L.WHITE, [240, 240, 238]);
  tube(g, W3(-14, Y, 0), W3(-21, Y + 1.0, 0), 1.95, 0.5, 12, L.WHITE, [240, 240, 238]);
  tube(g, W3(15.6, Y + 0.5, 0), W3(17.6, Y + 0.1, 0), 1.72, 1.1, 10, L.WHITE, [30, 40, 52]);   // cockpit glazing
  for (const sg of [1, -1]) {
    const pw = f.P(-1.5, 9 * sg); g.box(pw[0], Y - 1.1, pw[1], 6.2, 0.35, 17, yaw - 0.42 * sg, L.WHITE, [226, 228, 230]);
    const ps = f.P(-18.5, 4 * sg); g.box(ps[0], Y + 1.0, ps[1], 3.0, 0.25, 7, yaw - 0.5 * sg, L.WHITE, [226, 228, 230]);
    tube(g, W3(2.5, Y - 2.1, 5.6 * sg), W3(-1.4, Y - 2.1, 5.6 * sg), 1.05, 0.95, 9, L.WHITE, [200, 204, 208]);
    const gp = f.P(-2, 2.6 * sg); g.box(gp[0], 0, gp[1], 0.4, 2.2, 0.4, yaw, L.WHITE, DARK); g.box(gp[0], 0, gp[1], 1.2, 1.0, 0.5, yaw, L.WHITE, [24, 24, 26]);
  }
  const pf = f.P(-18.6, 0); g.box(pf[0], Y + 1.4, pf[1], 5.2, 6.4, 0.34, yaw, L.WHITE, tail);
  const pn = f.P(13, 0); g.box(pn[0], 0, pn[1], 0.35, 2.0, 0.35, yaw, L.WHITE, DARK);
  const pb = f.P(0, 0); g.box(pb[0], Y - 0.25, pb[1], 30, 0.18, 3.95, yaw, L.WHITE, tail, 2, true);   // cheat line
  const a = f.P(-15, 0), b = f.P(15, 0); ctx.col(a[0], a[1], b[0], b[1], 2.0);
}

function train(ctx, x, z, yaw, cars, tint = [38, 92, 158]) {
  const g = ctx.g, f = frameAt(x, z, yaw);
  let lx = -(cars * 25.5) / 2;
  for (let k = 0; k < cars; k++) {
    const loco = k === 0, len = loco ? 20 : 24.4, p = f.P(lx + len / 2, 0);
    g.box(p[0], 0.25, p[1], len * 0.86, 0.7, 2.2, yaw, L.WHITE, [34, 34, 38]);
    g.box(p[0], 0.95, p[1], len, 1.5, 3.05, yaw, L.WHITE, loco ? [176, 36, 30] : tint);
    g.box(p[0], 2.45, p[1], len, 1.15, 3.05, yaw, loco ? L.WHITE : L.OFFICE_WIN, loco ? [222, 222, 216] : [236, 240, 244], 4);
    g.box(p[0], 3.6, p[1], len, 0.55, 2.9, yaw, L.ROOF_METAL, [176, 180, 184]);
    g.box(p[0], 2.3, p[1], len + 0.02, 0.16, 3.07, yaw, L.WHITE, [40, 150, 96], 2, true);
    if (loco) { const q = f.P(lx + len - 2.2, 0); g.box(q[0], 2.45, q[1], 3.2, 1.2, 3.07, yaw, L.WHITE, [28, 36, 46], 2, true); }
    const a = f.P(lx + 1.6, 0), b = f.P(lx + len - 1.6, 0); ctx.col(a[0], a[1], b[0], b[1], 1.6);
    lx += len + 1.1;
  }
}

function lamp(g, x, z, h = 5) { g.cyl(x, 0, z, 0.09, 0.06, h, 5, L.WHITE, [40, 42, 46]); g.blob(x, h + 0.25, z, 0.3, 0.3, 6, 3, [236, 230, 200], [0]); }

export const BUILDERS = {
  // ---------------------------------------------------------------- Amir Timur Square
  amir_timur({ g, lm, col }) {
    const x = lm.x, z = lm.z;
    g.disc(x, 0.05, z, 24, 32, L.PLAZA, [255, 255, 255], 1 / 6);
    g.cyl(x, 0.05, z, 9.5, 9.5, 0.5, 24, L.MARBLE, GRANITE, true);
    g.cyl(x, 0.55, z, 7.5, 7.5, 0.5, 24, L.MARBLE, GRANITE, true);
    g.box(x, 1.05, z, 9.6, 1.4, 5.4, 0, L.MARBLE, GRANITE, 3);
    g.box(x, 2.45, z, 8.2, 3.6, 4.2, 0, L.MARBLE, [166, 124, 108], 3);
    g.box(x, 6.05, z, 8.8, 0.45, 4.8, 0, L.MARBLE, GRANITE, 3);
    const Y = 6.5, B = BRONZE, B2 = [120, 102, 62];
    // horse (facing -x, toward Sayilgoh)
    g.box(x, Y + 2.3, z, 4.4, 1.7, 1.45, 0, L.WHITE, B);
    tube(g, [x - 1.6, Y + 2.4, z - 0.45], [x - 2.0, Y, z - 0.5], 0.3, 0.2, 6, L.WHITE, B); tube(g, [x + 1.6, Y + 2.4, z - 0.45], [x + 1.9, Y, z - 0.5], 0.32, 0.2, 6, L.WHITE, B);
    tube(g, [x + 1.6, Y + 2.4, z + 0.45], [x + 1.7, Y, z + 0.5], 0.32, 0.2, 6, L.WHITE, B);
    tube(g, [x - 1.6, Y + 2.4, z + 0.45], [x - 2.6, Y + 1.5, z + 0.5], 0.3, 0.22, 6, L.WHITE, B); tube(g, [x - 2.6, Y + 1.5, z + 0.5], [x - 2.4, Y + 0.6, z + 0.5], 0.22, 0.18, 6, L.WHITE, B);  // raised foreleg
    tube(g, [x - 1.9, Y + 3.5, z], [x - 3.2, Y + 5.2, z], 0.66, 0.46, 7, L.WHITE, B);    // neck
    g.box(x - 3.75, Y + 4.95, z, 1.6, 0.75, 0.62, 0.45, L.WHITE, B);                      // head
    tube(g, [x + 2.2, Y + 3.7, z], [x + 3.4, Y + 2.0, z], 0.28, 0.1, 6, L.WHITE, B2);    // tail
    // rider
    g.box(x + 0.1, Y + 4.0, z, 1.25, 2.2, 1.1, 0, L.WHITE, B2);
    g.box(x + 0.5, Y + 3.2, z, 2.4, 2.1, 1.7, 0, L.WHITE, B);                              // cloak over the horse's back
    g.blob(x + 0.05, Y + 6.65, z, 0.42, 0.48, 8, 5, B2, [0]);
    g.cyl(x + 0.05, Y + 6.95, z, 0.46, 0.3, 0.42, 8, L.WHITE, GOLD, true);                // crown
    tube(g, [x - 0.2, Y + 5.9, z - 0.6], [x - 1.5, Y + 7.3, z - 1.2], 0.24, 0.17, 6, L.WHITE, B2);   // raised right arm
    for (const k of [-1.1, 1.1]) tube(g, [x + 0.1, Y + 4.2, z + k * 0.62], [x - 0.4, Y + 1.9, z + k * 0.8], 0.3, 0.2, 6, L.WHITE, B2);
    col(x, z, x, z, 5.2);
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283 + 0.39; lamp(g, x + Math.cos(a) * 20, z + Math.sin(a) * 20, 5.5); }
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; g.box(x + Math.cos(a) * 15, 0.05, z + Math.sin(a) * 15, 2.2, 0.45, 0.6, -a + Math.PI / 2, L.WOOD, [196, 166, 126]); }
  },

  // ---------------------------------------------------------------- Hotel Uzbekistan
  hotel_uz({ g, lm, signs }) {
    const f = frame(lm.obb), H = 3.2 + 21 * 3;
    const p = f.P(0, 0); g.box(p[0], H, p[1], f.hw * 1.1, 4, f.hd * 0.7, f.ang, L.CONCRETE, [220, 214, 200], 4);
    // rooftop letters facing the square (west)
    const w = lm.x > 0 ? -1 : 1;
    signs.push({ x: lm.x + w * 30, y: H + 2.2, z: lm.z, nx: w, nz: 0, text: "O'ZBEKISTON", w: 30, h: 3.4, bg: '#d9d2bf', fg: '#1d4f8a', big: true });
  },

  forums(ctx) {
    const { g, lm } = ctx, f = frame(lm.obb), H = 5 + 4 * 3;
    colonnade(ctx, f, 3.2, 7, H + 1, 1.3, L.MARBLE, MARBLE, true);
    const p = f.P(0, 0);
    g.box(p[0], H + 1, p[1], (f.hw + 4.4) * 2, 1.6, (f.hd + 4.4) * 2, f.ang, L.MARBLE, MARBLE, 6);
    domeOnDrum(g, p[0], H + 2.6, p[1], 13, 4, 10, L.GLASS, GLASS, 1.0, 20);
  },

  chimes({ g, lm, col }) {
    const o = lm.obb, x = o[0], z = o[1], a = o[4], T = [236, 226, 200];
    g.box(x, 0, z, 8, 9, 8, a, L.BRICK, T, 4);
    g.box(x, 9, z, 6, 15, 6, a, L.BRICK, T, 4);
    g.box(x, 24, z, 7, 0.8, 7, a, L.MARBLE, WHITE, 4);
    g.box(x, 24.8, z, 5.2, 5.2, 5.2, a, L.MARBLE, WHITE, 4);
    for (let k = 0; k < 4; k++) {     // four clock faces
      const b = a + k * Math.PI / 2, nx = Math.cos(b), nz = Math.sin(b);
      g.box(x + nx * 2.66, 25.5, z + nz * 2.66, 0.14, 3.8, 3.8, b, L.WHITE, [24, 28, 36]);
      g.box(x + nx * 2.76, 27.3, z + nz * 2.76, 0.06, 1.5, 0.16, b, L.WHITE, GOLD); g.box(x + nx * 2.76, 27.3, z + nz * 2.76, 0.06, 0.16, 1.2, b, L.WHITE, GOLD);
    }
    g.box(x, 30, z, 6.2, 0.7, 6.2, a, L.MARBLE, WHITE, 4);
    g.cyl(x, 30.7, z, 2.0, 2.0, 2.2, 10, L.MARBLE, WHITE);
    g.dome(x, 32.9, z, 2.2, 2.6, 12, L.DOME, TURQ, 1.2);
    g.cyl(x, 35.6, z, 0.1, 0.02, 4, 5, L.WHITE, GOLD);
    col(x, z, x, z, 5.4);
  },

  timurid_museum(ctx) {
    const { g, lm, col } = ctx, [x, z, r] = lm.pole, H = 4 + 2 * 3;
    g.disc(x, H, z, r + 0.3, 36, L.ROOF_FLAT, [200, 200, 200]);
    g.cyl(x, H, z, r + 0.4, r + 0.4, 1.4, 36, L.MAJOLICA, WHITE);
    g.ringBoxes(x, z, r + 0.2, 36, H + 1.4, 1.5, 1.1, 0.5, L.MARBLE, MARBLE);
    domeOnDrum(g, x, H, z, r * 0.6, 4.5, r * 0.5, L.MARBLE, MARBLE, 1.0, 28);
    for (let k = 0; k < 28; k++) { const a = k / 28 * 6.283, px = x + Math.cos(a) * (r + 3.2), pz = z + Math.sin(a) * (r + 3.2); g.cyl(px, 0, pz, 0.34, 0.3, H - 1, 8, L.MARBLE, MARBLE); col(px, pz, px, pz, 0.4); }
    g.lathe(x, z, [[r, H - 1], [r + 4, H - 1], [r + 4, H - 0.2], [r, H - 0.2]], 36, L.MARBLE, MARBLE, 20, 0.2);
  },

  // ---------------------------------------------------------------- Chorsu Bazaar
  chorsu(ctx) {
    const { g, lm, col } = ctx, [x, z, r] = lm.dome || [lm.x, lm.z, 44], H = 8;
    // the great dome
    const prof = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12, a = t * Math.PI / 2; prof.push([Math.max(0.5, Math.cos(a) * (r + 1)), Math.sin(a) * r * 0.46]); }
    g.cyl(x, H, z, r + 1.2, r + 1.2, 2.2, 40, L.MAJOLICA, WHITE);
    g.lathe(x, z, prof, 40, L.DOME, [236, 248, 244], 40, 0.12, H + 2.2);
    g.cyl(x, H + 2.2 + r * 0.46 - 0.6, z, 3.2, 3.2, 2.4, 12, L.MAJOLICA, WHITE);
    g.dome(x, H + 2.2 + r * 0.46 + 1.8, z, 3.4, 3.0, 12, L.DOME, TURQ, 1.15);
    // ring of smaller domed pavilions around the hall
    for (let k = 0; k < 9; k++) {
      const a = k / 9 * 6.283 + 0.35, px = x + Math.cos(a) * (r + 15), pz = z + Math.sin(a) * (r + 15);
      for (let j = 0; j < 6; j++) { const b = j / 6 * 6.283, qx = px + Math.cos(b) * 5.4, qz = pz + Math.sin(b) * 5.4; g.cyl(qx, 0, qz, 0.4, 0.36, 5.2, 6, L.CONCRETE, [232, 226, 210]); col(qx, qz, qx, qz, 0.45); }
      g.cyl(px, 5.2, pz, 6.4, 6.4, 1.2, 14, L.MAJOLICA, WHITE);
      g.dome(px, 6.4, pz, 6.2, 3.6, 14, L.DOME, [236, 248, 244], 1.0, 14);
      // a trader's stall under each
      g.box(px, 0, pz, 3.2, 0.9, 1.6, a, L.WOOD, [190, 160, 120]);
      g.box(px, 0.9, pz, 3.0, 0.3, 1.4, a, L.WHITE, [[196, 60, 48], [230, 180, 60], [90, 150, 70]][k % 3]);
    }
  },

  kukeldash(ctx) {
    const { g, lm, col } = ctx, f = frame(lm.obb), H = 7.5;
    // portal on the side that looks toward the bazaar (largest +z component of the outward normal)
    const sides = [[0, f.hd, 0, 1, f.hw], [0, -f.hd, 0, -1, f.hw], [f.hw, 0, 1, 0, f.hd], [-f.hw, 0, -1, 0, f.hd]].map(([lx, lz, nx, nz, half]) => ({ p: f.P(lx, lz), n: f.dir(nx, nz), half }));
    sides.sort((a, b) => (b.n[1] - b.n[0] * 0.5) - (a.n[1] - a.n[0] * 0.5));
    const S = sides[0];
    pishtaq(g, S.p[0], S.p[1], S.n[0], S.n[1], 15, 20, 4.5, L.BRICK, BRICK);
    const tx = -S.n[1], tz = S.n[0];
    for (const sg of [1, -1]) { const px = S.p[0] + tx * (S.half - 0.5) * sg, pz = S.p[1] + tz * (S.half - 0.5) * sg; minaret(g, px, pz, 17, 1.9, L.BRICK, BRICK); col(px, pz, px, pz, 2.4); }
    for (const sg of [1, -1]) { const p = [S.p[0] - S.n[0] * 9 + tx * 13 * sg, S.p[1] - S.n[1] * 9 + tz * 13 * sg]; domeOnDrum(g, p[0], H, p[1], 5, 2.6, 5, L.BRICK, BRICK, 1.15, 12); }
    col(S.p[0] + tx * 8, S.p[1] + tz * 8, S.p[0] + tx * 8 + S.n[0] * 4.5, S.p[1] + tz * 8 + S.n[1] * 4.5);
    col(S.p[0] - tx * 8, S.p[1] - tz * 8, S.p[0] - tx * 8 + S.n[0] * 4.5, S.p[1] - tz * 8 + S.n[1] * 4.5);
  },

  hazrati_imam(ctx) {
    const { g, lm, col } = ctx, f = frame(lm.obb), H = 8;
    // the Friday mosque: twin 53 m minarets and twin turquoise domes
    const sides = [[f.hw, 0, 1, 0, f.hd], [-f.hw, 0, -1, 0, f.hd]].map(([lx, lz, nx, nz, half]) => ({ p: f.P(lx, lz), n: f.dir(nx, nz), half }));
    sides.sort((a, b) => b.n[1] - a.n[1]);
    const S = sides[0], tx = -S.n[1], tz = S.n[0];
    pishtaq(g, S.p[0], S.p[1], S.n[0], S.n[1], 16, 22, 5, L.BRICK, [236, 214, 170]);
    for (const sg of [1, -1]) { const px = S.p[0] + tx * (S.half + 4) * sg + S.n[0] * 3, pz = S.p[1] + tz * (S.half + 4) * sg + S.n[1] * 3; minaret(g, px, pz, 53, 2.9, L.BRICK, [236, 214, 170]); col(px, pz, px, pz, 3.8); }
    for (const k of [-0.45, 0.45]) { const p = f.P(f.hw * k, 0); domeOnDrum(g, p[0], H, p[1], 8.5, 5, 8.5, L.BRICK, [236, 214, 170], 1.15, 16); }
    for (const sg of [1, -1]) col(S.p[0] + tx * 8.5 * sg, S.p[1] + tz * 8.5 * sg, S.p[0] + tx * 8.5 * sg + S.n[0] * 5, S.p[1] + tz * 8.5 * sg + S.n[1] * 5);
  },

  minor(ctx) {
    const { g, lm, col } = ctx, f = frame(lm.obb), H = 11, [px0, pz0] = lm.pole;
    domeOnDrum(g, px0, H, pz0, 11, 5.5, 11, L.MARBLE, MARBLE, 1.12, 18);
    const sides = [[0, f.hd, 0, 1, f.hw], [0, -f.hd, 0, -1, f.hw]].map(([lx, lz, nx, nz, half]) => ({ p: f.P(lx, lz), n: f.dir(nx, nz), half }));
    sides.sort((a, b) => (b.n[0] * (lm.pole[0] - lm.obb[0]) + b.n[1] * (lm.pole[1] - lm.obb[1])) - (a.n[0] * (lm.pole[0] - lm.obb[0]) + a.n[1] * (lm.pole[1] - lm.obb[1])));
    const S = sides[1], tx = -S.n[1], tz = S.n[0];
    pishtaq(g, S.p[0], S.p[1], S.n[0], S.n[1], 14, 19, 4, L.MARBLE, MARBLE);
    for (const sg of [1, -1]) { const x = S.p[0] + tx * 14 * sg + S.n[0] * 2, z = S.p[1] + tz * 14 * sg + S.n[1] * 2; minaret(g, x, z, 38, 2.2, L.MARBLE, MARBLE); col(x, z, x, z, 2.9); }
    for (const sg of [1, -1]) col(S.p[0] + tx * 7.5 * sg, S.p[1] + tz * 7.5 * sg, S.p[0] + tx * 7.5 * sg + S.n[0] * 4, S.p[1] + tz * 7.5 * sg + S.n[1] * 4);
  },

  // ---------------------------------------------------------------- TV Tower (375 m)
  tv_tower({ g, lm, col }) {
    const [x, z] = lm.pole, R0 = 46, steel = [150, 156, 164], conc = [206, 206, 204];
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * 6.283 + 0.6, ca = Math.cos(a), sa = Math.sin(a);
      const foot = [x + ca * R0, 0, z + sa * R0], top = [x + ca * 6.5, 96, z + sa * 6.5];
      tube(g, foot, top, 3.4, 2.0, 8, L.CONCRETE, conc);
      g.cyl(foot[0], 0, foot[2], 5, 4.4, 2.2, 10, L.CONCRETE, conc, true);
      col(foot[0], foot[2], foot[0], foot[2], 4.6);
      // bracing between neighbouring legs
      const b = (k + 1) / 3 * 6.283 + 0.6;
      for (const t of [0.22, 0.45, 0.7]) { const r = R0 + (6.5 - R0) * t, y = 96 * t; tube(g, [x + ca * r, y, z + sa * r], [x + Math.cos(b) * r, y, z + Math.sin(b) * r], 0.7, 0.7, 6, L.WHITE, steel); }
      for (const t of [0.22, 0.45]) { const r0 = R0 + (6.5 - R0) * t, r1 = R0 + (6.5 - R0) * (t + 0.24); tube(g, [x + ca * r0, 96 * t, z + sa * r0], [x + Math.cos(b) * r1, 96 * (t + 0.24), z + Math.sin(b) * r1], 0.45, 0.45, 5, L.WHITE, steel); }
    }
    g.cyl(x, 0, z, 6, 5.2, 98, 14, L.CONCRETE, conc); col(x, z, x, z, 6.2);
    // observation decks
    g.lathe(x, z, [[5.2, 0], [12.5, 4], [13, 9], [12, 14], [9, 18], [6, 20]], 20, L.GLASS, [214, 232, 240], 20, 0.2, 96);
    g.lathe(x, z, [[13.2, 8.6], [13.6, 9], [13.2, 9.4]], 20, L.WHITE, [236, 236, 236], 1, 1, 96);
    g.cyl(x, 116, z, 5.4, 3.6, 96, 12, L.CONCRETE, conc);
    g.lathe(x, z, [[3.8, 0], [7.5, 3], [7.5, 8], [4, 11]], 16, L.GLASS, [214, 232, 240], 14, 0.2, 206);
    // lattice mast with aviation bands
    for (let k = 0; k < 8; k++) { const y0 = 217 + k * 15, r0 = 3.0 - k * 0.3, col2 = k % 2 ? [236, 236, 236] : [196, 44, 36]; g.cyl(x, y0, z, r0, r0 - 0.3, 15, 6, L.WHITE, col2); }
    g.cyl(x, 337, z, 0.5, 0.08, 38, 5, L.WHITE, [196, 44, 36]);
  },

  // ---------------------------------------------------------------- Independence Square
  independence(ctx) {
    const { g, lm, col } = ctx, f = frame(lm.obb), n = 16, W = [246, 246, 244], SILV = [206, 212, 218];
    // Ezgulik arch: sixteen white columns carrying a silver arch crowned with storks
    for (let k = 0; k < n; k++) {
      const lx = -f.hw + (k + 0.5) * (2 * f.hw / n), p = f.P(lx, 0), mid = Math.abs(k - (n - 1) / 2) < 1;
      if (mid) continue;
      g.box(p[0], 0, p[1], 1.5, 0.8, 1.5, f.ang, L.MARBLE, W, 3); g.cyl(p[0], 0.8, p[1], 0.55, 0.48, 12.6, 10, L.MARBLE, W); g.box(p[0], 13.4, p[1], 1.4, 0.6, 1.4, f.ang, L.MARBLE, W, 3);
      col(p[0], p[1], p[0], p[1], 0.75);
    }
    const c = f.P(0, 0);
    g.box(c[0], 14, c[1], f.hw * 2, 1.3, 1.9, f.ang, L.MARBLE, W, 4);
    g.box(c[0], 15.3, c[1], f.hw * 2 + 1, 0.4, 2.5, f.ang, L.WHITE, SILV, 4);
    // central arch
    const A = 14;
    for (let k = 0; k < A; k++) { const t0 = k / A * Math.PI, t1 = (k + 1) / A * Math.PI, p0 = f.P(-Math.cos(t0) * 9.5, 0), p1 = f.P(-Math.cos(t1) * 9.5, 0); tube(g, [p0[0], 15.5 + Math.sin(t0) * 8, p0[1]], [p1[0], 15.5 + Math.sin(t1) * 8, p1[1]], 0.6, 0.6, 6, L.WHITE, SILV); }
    for (const sx of [-4.2, 0, 4.2]) {   // storks
      const p = f.P(sx, 0), y = 23.6 + (sx === 0 ? 1.6 : 0);
      g.blob(p[0], y, p[1], 0.9, 0.6, 6, 4, [250, 250, 250], [0]);
      tube(g, [p[0], y + 0.3, p[1]], [p[0], y + 1.9, p[1]], 0.16, 0.1, 5, L.WHITE, [250, 250, 250]);
      const w0 = f.P(sx - 2.6, 0), w1 = f.P(sx + 2.6, 0);
      tube(g, [p[0], y + 0.2, p[1]], [w0[0], y + 1.6, w0[1]], 0.36, 0.05, 4, L.WHITE, [250, 250, 250]); tube(g, [p[0], y + 0.2, p[1]], [w1[0], y + 1.6, w1[1]], 0.36, 0.05, 4, L.WHITE, [250, 250, 250]);
    }
    // the globe monument, further into the square
    const d = f.dir(0, 1), sgn = d[0] < 0 ? 1 : -1, m = f.P(0, 95 * sgn);
    g.cyl(m[0], 0.05, m[1], 14, 14, 0.5, 28, L.MARBLE, GRANITE, true);
    g.box(m[0], 0.55, m[1], 7, 8.5, 7, f.ang, L.MARBLE, [166, 124, 108], 4);
    g.blob(m[0], 13.2, m[1], 4.2, 4.2, 14, 9, [214, 176, 80], [0]);
    g.lathe(m[0], m[1], [[4.5, -0.2], [4.6, 0], [4.5, 0.2]], 16, L.WHITE, [240, 210, 110], 1, 1, 13.2);
    const mm = f.P(0, 95 * sgn - 5.5 * sgn);   // mother and child
    g.box(mm[0], 0.55, mm[1], 3.2, 2.2, 2.6, f.ang, L.MARBLE, GRANITE, 3);
    g.box(mm[0], 2.75, mm[1], 1.6, 2.2, 1.4, f.ang, L.WHITE, BRONZE); g.blob(mm[0], 5.4, mm[1], 0.5, 0.56, 7, 4, BRONZE, [0]);
    col(m[0], m[1], m[0], m[1], 5.2); col(mm[0], mm[1], mm[0], mm[1], 2.2);
  },

  navoi(ctx) {
    const { g, lm, col } = ctx, f = frame(lm.obb), H = 17;
    // portico on the end facing the fountain (west)
    const ends = [[f.hw, 0, 1, 0], [-f.hw, 0, -1, 0]].map(([lx, lz, nx, nz]) => ({ p: f.P(lx, lz), n: f.dir(nx, nz) }));
    ends.sort((a, b) => a.n[0] - b.n[0]);
    const S = ends[0], tx = -S.n[1], tz = S.n[0], T = [240, 226, 190];
    const ang = Math.atan2(tz, tx);
    g.box(S.p[0] + S.n[0] * 5, 0, S.p[1] + S.n[1] * 5, 34, 0.9, 10, ang, L.MARBLE, CONC, 4);
    for (const k of [-13.5, -4.5, 4.5, 13.5]) { const x = S.p[0] + tx * k + S.n[0] * 8, z = S.p[1] + tz * k + S.n[1] * 8; g.box(x, 0.9, z, 2.2, 14, 2.2, ang, L.BRICK, T, 4); col(x, z, x, z, 1.5); }
    g.box(S.p[0] + S.n[0] * 5, 14.9, S.p[1] + S.n[1] * 5, 32, 3.2, 10.5, ang, L.BRICK, T, 4);
    const pa = Math.atan2(-S.n[0], S.n[1]);
    for (const k of [-9, 0, 9]) g.archPanel(S.p[0] + tx * k + S.n[0] * 0.1, 0.9, S.p[1] + tz * k + S.n[1] * 0.1, 6.4, 12.5, pa, L.WHITE, [36, 34, 40], 0.08);
    for (const k of [-9, 0, 9]) g.archPanel(S.p[0] + tx * k + S.n[0] * 0.1, 0.9, S.p[1] + tz * k + S.n[1] * 0.1, 7.4, 13.4, pa, L.MAJOLICA, WHITE, 0.05);
    const c = f.P(-Math.sign(f.dir(1, 0)[0]) * -f.hw * 0.25, 0);
    g.box(c[0], H, c[1], f.hw * 0.7, 9, f.hd * 1.5, f.ang, L.BRICK, T, 5);            // fly tower
  },

  nest_one({ g, lm }) {
    const f = frame(lm.obb), H = 3.2 + 15, GL = [206, 230, 244];
    const t = f.P(-f.hw * 0.62, 0);
    g.box(t[0], H, t[1], 36, 196, 36, f.ang, L.GLASS, GL, 12.8);
    g.box(t[0], H + 196, t[1], 30, 22, 30, f.ang + 0.2, L.GLASS, [226, 240, 248], 12.8);
    g.box(t[0], H + 218, t[1], 20, 20, 20, f.ang + 0.4, L.GLASS, [236, 246, 250], 12.8);
    g.cyl(t[0], H + 238, t[1], 0.8, 0.1, 26, 6, L.WHITE, STEEL);
    for (const [lx, hh] of [[f.hw * 0.1, 96], [f.hw * 0.66, 78]]) { const p = f.P(lx, 0); g.box(p[0], H, p[1], 44, hh, 26, f.ang, L.GLASS, [214, 226, 232], 12.8); g.box(p[0], H + hh, p[1], 38, 4, 20, f.ang, L.CONCRETE, CONC, 4); }
  },

  hilton({ g, lm }) { const f = frame(lm.obb), H = 3.2 + 21 * 3, p = f.P(0, 0); g.box(p[0], H, p[1], f.hw * 1.5, 3.2, f.hd * 1.5, f.ang, L.CONCRETE, CONC, 4); g.cyl(p[0], H + 3.2, p[1], 0.3, 0.05, 12, 5, L.WHITE, STEEL); },

  // ---------------------------------------------------------------- Magic City
  magic_city(ctx) {
    const { g, lm, col } = ctx, [x, z] = lm.pole || [lm.x, lm.z];
    const PAL = [[226, 120, 150], [120, 170, 226], [240, 210, 110], [150, 200, 170]], STONE = [240, 232, 220];
    g.box(x, 0, z, 26, 11, 9, 0, L.BRICK, STONE, 4);
    col(x - 13, z, x - 4, z); col(x + 4, z, x + 13, z); col(x - 13, z - 4.5, x - 13, z + 4.5); col(x + 13, z - 4.5, x + 13, z + 4.5);
    g.archPanel(x, 0.1, z + 4.5, 6.5, 8, 0, L.WHITE, [30, 26, 36], 0.06);
    g.archPanel(x, 0.1, z - 4.5, 6.5, 8, Math.PI, L.WHITE, [30, 26, 36], 0.06);
    g.ringBoxes(x, z, 0, 1, 11, 26.6, 0.8, 9.6, L.MARBLE, WHITE);
    [[-13, 0, 3.2, 24, 0], [13, 0, 3.2, 24, 1], [-6.5, -2, 2.4, 30, 2], [6.5, -2, 2.4, 30, 3], [0, -3, 3.4, 40, 0]].forEach(([dx, dz, r, h, c]) => {
      g.cyl(x + dx, 0, z + dz, r, r * 0.9, h, 12, L.BRICK, STONE);
      g.cyl(x + dx, h, z + dz, r * 1.2, r * 1.2, 1.0, 12, L.MARBLE, WHITE, true);
      g.cone(x + dx, h + 1, z + dz, r * 1.25, r * 3.2, 12, L.ROOF_METAL, PAL[c]);
      g.cyl(x + dx, h + 1 + r * 3.2, z + dz, 0.06, 0.02, 2.5, 4, L.WHITE, GOLD);
      col(x + dx, z + dz, x + dx, z + dz, r);
    });
    // ferris wheel beside the castle
    const wx = x + 46, wz = z + 18, wy = 31, R = 26, st = [226, 230, 236];
    for (let k = 0; k < 24; k++) {
      const a0 = k / 24 * 6.283, a1 = (k + 1) / 24 * 6.283;
      for (const dz of [-1.6, 1.6]) tube(g, [wx + Math.cos(a0) * R, wy + Math.sin(a0) * R, wz + dz], [wx + Math.cos(a1) * R, wy + Math.sin(a1) * R, wz + dz], 0.28, 0.28, 5, L.WHITE, st);
      if (k % 2 === 0) { tube(g, [wx, wy, wz], [wx + Math.cos(a0) * R, wy + Math.sin(a0) * R, wz], 0.14, 0.14, 4, L.WHITE, st); g.box(wx + Math.cos(a0) * R, wy + Math.sin(a0) * R - 3.4, wz, 2.6, 2.8, 2.4, 0, L.WHITE, PAL[(k / 2) % 4]); }
    }
    for (const dz of [-3.2, 3.2]) for (const dx of [-11, 11]) tube(g, [wx + dx, 0, wz + dz], [wx, wy, wz + dz * 0.5], 0.6, 0.45, 6, L.WHITE, st);
    tube(g, [wx, wy, wz - 2.4], [wx, wy, wz + 2.4], 1.3, 1.3, 10, L.WHITE, [196, 60, 60]);
    for (const dz of [-3.2, 3.2]) for (const dx of [-11, 11]) col(wx + dx, wz + dz, wx + dx, wz + dz, 0.9);
  },

  // ---------------------------------------------------------------- railway stations
  station(ctx) {
    const { g, lm, signs } = ctx, f = frame(lm.obb), H = 17;
    const c = f.P(0, -f.hd), n = f.dir(0, -1), tx = -n[1], tz = n[0], ang = Math.atan2(tz, tx);
    // glazed entrance hall with a clock tower on the city side
    g.box(c[0] + n[0] * 7, 0, c[1] + n[1] * 7, 56, 21, 14, ang, L.GLASS, [220, 236, 244], 6.4);
    g.box(c[0] + n[0] * 7, 21, c[1] + n[1] * 7, 60, 1.4, 17, ang, L.MARBLE, MARBLE, 4);
    const pa = Math.atan2(-n[0], n[1]);
    for (const k of [-18, -6, 6, 18]) g.archPanel(c[0] + tx * k + n[0] * 14, 0.1, c[1] + tz * k + n[1] * 14, 9.5, 18, pa, L.MAJOLICA, WHITE, 0.06);
    for (const k of [-18, -6, 6, 18]) g.archPanel(c[0] + tx * k + n[0] * 14, 0.1, c[1] + tz * k + n[1] * 14, 8, 16.6, pa, L.WHITE, [34, 44, 56], 0.09);
    const t = [c[0] + tx * 36, c[1] + tz * 36];
    g.box(t[0], 0, t[1], 7, 38, 7, ang, L.MARBLE, MARBLE, 4); g.box(t[0], 38, t[1], 8, 1, 8, ang, L.MARBLE, WHITE, 4);
    g.dome(t[0], 39, t[1], 3.4, 4.2, 12, L.DOME, TURQ, 1.2);
    for (let k = 0; k < 4; k++) { const b = ang + k * Math.PI / 2; g.box(t[0] + Math.cos(b) * 3.56, 31, t[1] + Math.sin(b) * 3.56, 0.12, 4.4, 4.4, b, L.WHITE, [24, 28, 36]); }
    signs.push({ x: c[0] + n[0] * 14.3, y: 22.6, z: c[1] + n[1] * 14.3, nx: n[0], nz: n[1], text: 'TOSHKENT', w: 26, h: 3.2, bg: '#f2efe6', fg: '#1d4f8a', big: true });
    ctx.col(c[0] + tx * 28 + n[0] * 14, c[1] + tz * 28 + n[1] * 14, c[0] + tx * 28, c[1] + tz * 28); ctx.col(c[0] - tx * 28 + n[0] * 14, c[1] - tz * 28 + n[1] * 14, c[0] - tx * 28, c[1] - tz * 28);
    ctx.col(t[0], t[1], t[0], t[1], 4.6);
    // stranded trains on the platform tracks
    const d = f.dir(1, 0), ta = Math.atan2(d[1], d[0]);
    [[-60, 12, 7, [38, 92, 158]], [40, 22, 9, [44, 120, 84]], [-20, 33, 6, [150, 60, 44]]].forEach(([lx, off, cars, tint]) => { const p = f.P(lx, f.hd + off); train(ctx, p[0], p[1], ta, cars, tint); });
  },

  south_station(ctx) {
    const { g, lm, signs } = ctx, f = frame(lm.obb), c = f.P(0, 0);
    domeOnDrum(g, c[0], 17, c[1], 7, 3, 6, L.MARBLE, MARBLE, 1.1, 14);
    const n = f.dir(0, -1);
    signs.push({ x: c[0] + n[0] * (f.hd + 0.4), y: 15, z: c[1] + n[1] * (f.hd + 0.4), nx: n[0], nz: n[1], text: 'JANUBIY VOKZAL', w: 22, h: 2.4, bg: '#f2efe6', fg: '#1d4f8a', big: true });
    const d = f.dir(1, 0), p = f.P(0, f.hd + 14); train(ctx, p[0], p[1], Math.atan2(d[1], d[0]), 6);
  },

  // ---------------------------------------------------------------- airport
  airport(ctx) {
    const { g, lm, col, signs } = ctx, x = lm.x, z = lm.z;
    // control tower
    const tx = x + 30, tz = z - 70;
    g.cyl(tx, 0, tz, 4.2, 3.4, 34, 12, L.CONCRETE, CONC); col(tx, tz, tx, tz, 4.4);
    g.lathe(tx, tz, [[3.4, 0], [7.2, 2.4], [7.6, 6], [6.4, 6.4], [0.5, 8]], 12, L.GLASS, [200, 226, 236], 12, 0.3, 34);
    g.cyl(tx, 42, tz, 0.15, 0.04, 9, 5, L.WHITE, [196, 44, 36]);
    // airliners left on the apron
    // airliners left nose-in at the terminal's apron side
    airliner(ctx, x + 201, z + 227, -2.13); airliner(ctx, x + 284, z + 186, -2.13, [36, 110, 70]); airliner(ctx, x + 131, z + 289, -2.3, [170, 40, 40]);
    // baggage carts
    for (let k = 0; k < 6; k++) { const bx = x + 236 + k * 3.6, bz = z + 236 - k * 2.2; g.box(bx, 0.4, bz, 3.2, 1.3, 1.7, -0.55, L.WHITE, [[60, 90, 130], [200, 180, 60], [130, 60, 50]][k % 3]); g.box(bx, 0, bz, 2.8, 0.4, 1.5, -0.55, L.WHITE, DARK); col(bx, bz, bx, bz, 1.2); }
    void signs;
  },

  bunyodkor(ctx) { stadium(ctx, 24, [[40, 110, 170], [236, 236, 236], [40, 110, 170], [60, 150, 110]]); },
  pakhtakor(ctx) { stadium(ctx, 20, [[236, 220, 70], [30, 30, 34], [236, 220, 70], [236, 236, 236]]); },

  humo({ g, lm }) {
    const f = frame(lm.obb, lm.pole[0], lm.pole[1]), H = 5 + 4 * 3, a = Math.min(f.hw * 0.86, 84), b = lm.pole[2] * 1.02, N = 36, M = 7;
    // long low shell roof
    const P = (k, m) => { const t = k / N * 6.283, r = m / M, p = f.P(Math.cos(t) * a * r, Math.sin(t) * b * r); return [p[0], H + 13 * (1 - r * r), p[1]]; };
    for (let m = 0; m < M; m++) for (let k = 0; k < N; k++) g.quad(P(k, m + 1), P(k + 1, m + 1), P(k + 1, m), P(k, m), L.ROOF_METAL, m % 2 ? [226, 228, 232] : [206, 210, 216], [0, 1, 0], [k / 2, m, (k + 1) / 2, m, (k + 1) / 2, m + 1, k / 2, m + 1]);
    for (let k = 0; k < N; k++) { const p0 = P(k, M), p1 = P(k + 1, M); g.quad([p0[0], H - 1.2, p0[2]], [p1[0], H - 1.2, p1[2]], p1, p0, L.WHITE, [210, 176, 80], [p0[0] - f.cx, 0, p0[2] - f.cz]); }
  },

  circus({ g, lm }) {
    const [x, z, r] = lm.pole, H = 5 + 2 * 3;
    g.disc(x, H, z, r + 6, 30, L.ROOF_FLAT, [200, 200, 200]);
    g.cyl(x, H, z, r * 0.92, r * 0.92, 5, 30, L.OFFICE_WIN, [236, 232, 220]);
    g.lathe(x, z, [[r * 0.92, 0], [r * 1.02, 0.6], [r * 0.9, 4], [r * 0.6, 9], [r * 0.25, 12], [3.2, 13]], 30, L.ROOF_METAL, [214, 218, 224], 30, 0.3, H + 5);
    g.cyl(x, H + 17.6, z, 3.2, 3.2, 3, 12, L.OFFICE_WIN, WHITE);
    g.cone(x, H + 20.6, z, 3.8, 4, 12, L.ROOF_METAL, [196, 60, 50]);
    for (let k = 0; k < 20; k++) { const a = k / 20 * 6.283; tube(g, [x + Math.cos(a) * r * 0.98, H + 5, z + Math.sin(a) * r * 0.98], [x + Math.cos(a) * 3.3, H + 18.2, z + Math.sin(a) * 3.3], 0.3, 0.2, 4, L.CONCRETE, CONC); }
  },

  courage({ g, lm, col }) {
    const x = lm.x, z = lm.z;
    g.disc(x, 0.04, z, 16, 24, L.PLAZA, [236, 226, 216], 1 / 6);
    // the cracked black cube of 26 April 1966
    g.box(x - 7, 0.05, z, 2.6, 2.2, 2.6, 0.5, L.MARBLE, [44, 44, 48], 2);
    g.box(x - 7, 0.05, z, 0.14, 2.3, 2.8, 0.5, L.WHITE, [16, 16, 18]);
    for (let k = 0; k < 7; k++) g.box(x - 5.2 + k * 1.3, 0.02, z + (k % 2 ? 0.5 : -0.5), 1.5, 0.08, 0.2, k % 2 ? 0.7 : -0.7, L.WHITE, [26, 26, 28]);   // the fissure
    g.box(x + 3.4, 0.05, z, 6.4, 1.4, 4.2, 0, L.MARBLE, GRANITE, 3);
    // man shielding a woman and child
    g.box(x + 2.6, 1.45, z, 1.5, 4.6, 1.3, 0.1, L.WHITE, BRONZE); g.blob(x + 2.6, 6.5, z, 0.56, 0.62, 7, 4, BRONZE, [0]);
    tube(g, [x + 2.3, 5.6, z - 0.5], [x + 0.3, 5.9, z - 0.7], 0.34, 0.26, 6, L.WHITE, BRONZE);
    g.box(x + 4.3, 1.45, z + 0.3, 1.2, 3.8, 1.1, -0.1, L.WHITE, [116, 98, 62]); g.blob(x + 4.3, 5.7, z + 0.3, 0.48, 0.54, 7, 4, [116, 98, 62], [0]);
    g.box(x + 5.2, 1.45, z - 0.5, 0.8, 2.0, 0.7, 0, L.WHITE, BRONZE); g.blob(x + 5.2, 3.8, z - 0.5, 0.36, 0.4, 6, 4, BRONZE, [0]);
    col(x + 3.4, z, x + 3.4, z, 3.4); col(x - 7, z, x - 7, z, 1.9);
  },

  dustlik(ctx) { const { g, lm } = ctx, f = frame(lm.obb), H = 5 + 9, p = f.P(0, 0); colonnade(ctx, f, 2.4, 5.5, H + 2, 0.9, L.MARBLE, MARBLE, true); g.box(p[0], H + 2, p[1], (f.hw + 3.4) * 2, 2.4, (f.hd + 3.4) * 2, f.ang, L.MAJOLICA, WHITE, 6); g.box(p[0], H + 4.4, p[1], f.hw * 1.3, 6, f.hd * 1.3, f.ang, L.MARBLE, MARBLE, 6); },

  senate({ g, lm }) { const [x, z] = lm.pole, H = 5 + 9; domeOnDrum(g, x, H, z, 15, 7, 13, L.MARBLE, MARBLE, 1.0, 22); },

  romanov({ g, lm, col }) { const f = frame(lm.obb), H = 6.2; for (const [lx, lz] of [[-f.hw, -f.hd], [f.hw, -f.hd], [f.hw, f.hd], [-f.hw, f.hd]]) { const p = f.P(lx, lz); g.cyl(p[0], 0, p[1], 1.5, 1.4, H + 2.5, 8, L.BRICK, [226, 196, 150]); g.cone(p[0], H + 2.5, p[1], 1.8, 3.4, 8, L.ROOF_METAL, [120, 62, 50]); col(p[0], p[1], p[0], p[1], 1.6); } },

  japanese_garden({ g, lm, col }) {
    // a vermilion torii gate at the heart of the garden
    const x = lm.pole ? lm.pole[0] : lm.x, z = lm.pole ? lm.pole[1] : lm.z, R = [196, 52, 40];
    for (const dx of [-2.6, 2.6]) { g.cyl(x + dx, 0, z, 0.3, 0.26, 5.4, 8, L.WHITE, R); col(x + dx, z, x + dx, z, 0.4); }
    g.box(x, 4.2, z, 6.6, 0.36, 0.4, 0, L.WHITE, R); g.box(x, 5.2, z, 7.8, 0.44, 0.6, 0, L.WHITE, R); g.box(x, 5.64, z, 8.4, 0.2, 0.8, 0, L.WHITE, [36, 34, 36]);
  },
};
