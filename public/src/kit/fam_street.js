// Street furniture: everything that stands along Tashkent streets and in block courtyards. All parts are instanced
// (`kind: 'instance'`), origin on the ground at the base, and for things that face the road +z points to the carriageway.
// Detail levels: lod 0 up close, lod 1 beyond ~60 m (under 30 % of the triangles), lod 2 beyond ~250 m (bare silhouette);
// small things have no lod 2 and simply disappear.
// meta: size [x, y, z]; collide [radius] or [halfX, halfZ] for things that block walking, centred on the origin unless two
//       more numbers give the centre: [.., .., cx, cz]; walls [[cx, cz, halfX, halfZ], ...] where one box is not enough;
//       light [x, y, z] = first lamp head, lights = all heads; face [x, z] = the direction a sign or signal head looks;
//       step = spacing at which a fence / rail / pipe segment tiles along +x (segments are centred on the origin and carry
//       their post at the -x end; `endPost` names the part that closes a run); clear = headroom under a portal;
//       posts [[x, z], ...] = legs of open structures; doors as in building parts; cables = wire attachment points;
//       pit [x0, z0, x1, z1, depth] = hole the ground needs under a stair, stair = [[x, y] top, [x, y] bottom].
import { def } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { signIndex, signUV } from '../w/kitcanvas.js';
import { wall, acUnit } from './bld.js';

defMaterial('street_polycarb', { color: [1, 1, 1], rough: 0.24, metal: 0.12, double: true });      // milky polycarbonate sheet, tinted per vertex
defMaterial('street_iron', { color: [1, 1, 1], rough: 0.55, metal: 0.45, double: true });          // flat bar, wire and thin sheet drawn two-sided
defMaterial('street_glass', { color: [0.42, 0.52, 0.55], rough: 0.08, metal: 0.35, double: true });         // pale tinted safety glass of shelters and kiosks (opaque, like all kit glass)
defMaterial('street_peel', { tex: 'peeling_painted_wall', tile: [1.3, 1.3], color: [1.2, 4.0, 4.9] });  // cracked, flaking paint brought to neutral grey: tint per vertex

// ---------------------------------------------------------------------------------------------------------------- helpers
const TAU = Math.PI * 2, WHITE = [1, 1, 1];
const sc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const jit = (R, c, a = 0.08) => { const k = 1 + R.range(-a, a); return [c[0] * k, c[1] * k, c[2] * k]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const seedOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

const GALV = hex(0x8d9296), DARK = hex(0x4a4e52), BLACK = hex(0x18191a), POLE_BLUE = hex(0x2c5ea6), WASH = hex(0xeeeae0), GREEN = hex(0x2f8a55);
const GAS = hex(0xe2b21e), OXIDE = hex(0x8a3a2c), GRANITE = hex(0x8a5548), RUSTC = [0.66, 0.46, 0.34];
const rt = (c, k = 2.1) => [Math.min(2, c[0] * k), Math.min(2, c[1] * k), Math.min(2, c[2] * k)];      // paint colour as a tint for the rust-speckled steel texture
const PRIM = [0xc23a2e, 0x2f6fb8, 0xe0b82a, 0x3f9a55].map(hex);                                         // playground paint: red, blue, yellow, green

// Tube along a polyline with smooth joints. rad: number or one radius per point. o: seg, color, caps ('s' start, 'e' end),
// up (first reference direction), flat (squash factor across the reference direction: 1 = round).
function sweep(g, mat, pts, rad, o = {}) {
  const seg = o.seg || 6, col = o.color || WHITE, buf = g._buf(mat), n = pts.length, fl = o.flat || 1; let u = null, len = 0; const rings = [], tans = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; const t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); tans.push(t);
    if (!u) u = o.up || (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    const d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2]; u = unit([u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d]); const v = cross(t, u);
    if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]);
    const r = Array.isArray(rad) ? rad[i] : rad; const ring = [];
    for (let j = 0; j <= seg; j++) {
      const an = j / seg * TAU, cu = Math.cos(an), sv = Math.sin(an);
      ring.push(g._v(buf, p[0] + (u[0] * cu + v[0] * sv * fl) * r, p[1] + (u[1] * cu + v[1] * sv * fl) * r, p[2] + (u[2] * cu + v[2] * sv * fl) * r,
        u[0] * cu * fl + v[0] * sv, u[1] * cu * fl + v[1] * sv, u[2] * cu * fl + v[2] * sv, an * r, len, col));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = rings[i][j], b = rings[i + 1][j], c = rings[i][j + 1], d = rings[i + 1][j + 1]; g._tri(buf, a, d, b); g._tri(buf, a, c, d); }
  for (const cap of o.caps || '') {
    const e = cap === 'e', i = e ? n - 1 : 0, t = tans[i], p = pts[i], s = e ? 1 : -1; const r = Array.isArray(rad) ? rad[i] : rad; if (r <= 0) continue;
    const cc = g._v(buf, p[0], p[1], p[2], t[0] * s, t[1] * s, t[2] * s, 0, 0, col); const vs = [];
    for (let j = 0; j <= seg; j++) { const q = rings[i][j] * 3; vs.push(g._v(buf, 0, 0, 0, t[0] * s, t[1] * s, t[2] * s, 0, 0, col)); const k = vs[j] * 3; buf.p[k] = buf.p[q]; buf.p[k + 1] = buf.p[q + 1]; buf.p[k + 2] = buf.p[q + 2]; }
    for (let j = 0; j < seg; j++) { if (e) g._tri(buf, cc, vs[j], vs[j + 1]); else g._tri(buf, cc, vs[j + 1], vs[j]); }
  }
}
// points on an arc in the plane spanned by ax and ay around centre c: c + ax cos a + ay sin a
const arc = (c, ax, ay, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n, cs = Math.cos(a), sn = Math.sin(a); return [c[0] + ax[0] * cs + ay[0] * sn, c[1] + ax[1] * cs + ay[1] * sn, c[2] + ax[2] * cs + ay[2] * sn]; });
// Flat two-sided ribbon from a to b, width w, lying in the plane whose normal is nrm (material must be double-sided).
function rib(g, a, b, w, color, nrm = [0, 0, 1], mat = 'street_iron') {
  const s = unit(cross(nrm, [b[0] - a[0], b[1] - a[1], b[2] - a[2]])); const h = w / 2;
  g.quad(mat, [a[0] - s[0] * h, a[1] - s[1] * h, a[2] - s[2] * h], [b[0] - s[0] * h, b[1] - s[1] * h, b[2] - s[2] * h], [b[0] + s[0] * h, b[1] + s[1] * h, b[2] + s[2] * h], [a[0] + s[0] * h, a[1] + s[1] * h, a[2] + s[2] * h], { color });
}
const ribs = (g, pts, w, color, nrm, mat) => { for (let i = 0; i < pts.length - 1; i++) rib(g, pts[i], pts[i + 1], w, color, nrm, mat); };
// Disc facing +z in the current frame.
function disc(g, mat, x, y, z, r, seg, color = WHITE) {
  const o = g._buf(mat); const c = g._v(o, x, y, z, 0, 0, 1, 0, 0, color); const vs = [];
  for (let j = 0; j <= seg; j++) { const a = j / seg * TAU; vs.push(g._v(o, x + Math.cos(a) * r, y + Math.sin(a) * r, z, 0, 0, 1, Math.cos(a) * r, Math.sin(a) * r, color)); }
  for (let j = 0; j < seg; j++) g._tri(o, c, vs[j], vs[j + 1]);
}
// Rectangular frustum: half-sizes (x0, z0) at y0 and (x1, z1) at y1, centred on (cx, cz). o: color, top (cap), cx, cz.
function taper(g, mat, x0, z0, x1, z1, y0, y1, o = {}) {
  const cx = o.cx || 0, cz = o.cz || 0, q = (a, b, c, d) => g.quad(mat, a, b, c, d, { color: o.color });
  const B = (sx, sz) => [cx + sx * x0, y0, cz + sz * z0], T = (sx, sz) => [cx + sx * x1, y1, cz + sz * z1];
  q(B(-1, 1), B(1, 1), T(1, 1), T(-1, 1)); q(B(1, 1), B(1, -1), T(1, -1), T(1, 1)); q(B(1, -1), B(-1, -1), T(-1, -1), T(1, -1)); q(B(-1, -1), B(-1, 1), T(-1, 1), T(-1, -1));
  if (o.top !== false) q(T(-1, 1), T(1, 1), T(1, -1), T(-1, -1));
}
// Painted steel tube with worn bands: at lod 0 it is cut into pieces, some showing an older coat or bare rust.
function ptube(g, R, lod, a, b, r, col, o = {}) {
  const seg = lod ? (lod > 1 ? 3 : 4) : (o.seg || 6); const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = lod ? 1 : Math.max(1, Math.round(L / (o.step || 0.7))); const rust = o.rust ?? 0.4, chip = o.chip ?? 0.07; let t0 = 0;
  for (let i = 0; i < n; i++) {
    const t1 = i === n - 1 ? 1 : (i + 1 + R.range(-0.3, 0.3)) / n; const p = lerp3(a, b, t0), q = lerp3(a, b, t1); const k = lod ? 1 : R();
    if (k < rust) g.bar('metal_rust', p, q, r, r, { seg, color: k < rust * 0.3 ? RUSTC : rt(jit(R, col, 0.08)) });
    else g.bar('metal_paint', p, q, r, r, { seg, color: k < rust + chip ? jit(R, o.under || sc(col, 0.55), 0.1) : lod ? col : jit(R, col, 0.07) });
    t0 = t1;
  }
}
// Painted board / slat along x cut into pieces of slightly different shade (worn paint, replaced boards).
function slat(g, R, lod, mat, x0, y0, z0, x1, y1, z1, col, o = {}) {
  const n = lod ? 1 : Math.max(1, Math.round((x1 - x0) / (o.step || 0.8))); let a = x0;
  for (let i = 0; i < n; i++) {
    const b = i === n - 1 ? x1 : x0 + (x1 - x0) * (i + 1 + R.range(-0.3, 0.3)) / n; const k = lod ? 1 : R();
    const bare = k < (o.bare ?? 0.2); g.box(bare && o.bareMat ? o.bareMat : mat, a, y0, z0, b, y1, z1, { skip: (i ? 'x' : '') + (i < n - 1 ? 'X' : '') + (o.skip || ''), color: bare ? jit(R, o.under || [0.75, 0.7, 0.62], 0.1) : lod ? col : jit(R, col, 0.1) });
    a = b;
  }
}
// Word from the sign atlas on a quad facing +z (cells are 4 : 1).
function signQ(g, word, x0, y0, x1, y1, z, color) {
  const [u0, v0, u1, v1] = signUV(signIndex(word)); g.quad('sign', [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], color });
}
// Flat painted patch facing +z, and a painted stroke between two points (road-sign artwork).
const patch = (g, x0, y0, x1, y1, z, c, mat = 'frame') => g.box(mat, x0, y0, z - 0.002, x1, y1, z, { only: 'Z', color: c });
function stroke(g, x0, y0, x1, y1, w, z, c, mat = 'frame') { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2; g.quad(mat, [x0 - nx, y0 - ny, z], [x1 - nx, y1 - ny, z], [x1 + nx, y1 + ny, z], [x0 + nx, y0 + ny, z], { color: c }); }

// Irregular flat patch facing +z in the current frame: a bloom of rust, flaked paint, bare render.
function blotch(g, R, mat, x, y, z, rx, ry, color = WHITE, n = 6) {
  const o = g._buf(mat), c = g._v(o, x, y, z, 0, 0, 1, x, y, color), vs = [], a0 = R() * TAU;
  for (let j = 0; j < n; j++) { const a = a0 + j / n * TAU, k = R.range(0.5, 1.1), px = x + Math.cos(a) * rx * k, py = y + Math.sin(a) * ry * k; vs.push(g._v(o, px, py, z, 0, 0, 1, px, py, color)); }
  for (let j = 0; j < n; j++) g._tri(o, c, vs[j], vs[(j + 1) % n]);
}
// Ragged band of rust creeping up a round post from y0.
function rustFoot(g, R, x, z, y0, r, h, seg = 6) {
  const o = g._buf('metal_rust'), ring = [], hs = []; r *= 1.04;
  for (let j = 0; j < seg; j++) hs.push(h * R.range(0.3, 1)); hs.push(hs[0]);
  for (let j = 0; j <= seg; j++) { const a = j / seg * TAU, c = Math.cos(a), s = Math.sin(a); ring.push([g._v(o, x + c * r, y0, z + s * r, c, 0, s, a * r, 0, RUSTC), g._v(o, x + c * r, y0 + hs[j], z + s * r, c, 0, s, a * r, hs[j], RUSTC)]); }
  for (let i = 0; i < seg; i++) { const [a, b] = ring[i], [c, d] = ring[i + 1]; g._tri(o, a, b, d); g._tri(o, a, d, c); }
}
// Dirt and wear: every vertex is shaded by a hash of its position (so shared corners agree), and darkened and browned
// toward the ground where rain splashes mud. Emissive, sign and leaf materials are left clean.
const CLEAN = new Set(['lamp_lens', 'sign', 'leaves']);
function weather(g, seed, o = {}) {
  const amt = o.amt ?? 0.2, splash = o.splash ?? 0.3, sh = o.splashH ?? 0.45;
  for (const [k, b] of g.b) {
    if (CLEAN.has(k)) continue; const a = k === 'glass' || k === 'street_polycarb' ? amt * 0.5 : amt;
    for (let i = 0; i < b.p.length; i += 3) {
      const x = Math.round(b.p[i] * 7), y = Math.round(b.p[i + 1] * 7), z = Math.round(b.p[i + 2] * 7);
      let h = Math.imul(x * 374761393 + y * 668265263 + z * 2147483647 + seed, 1274126177); h = ((h ^ (h >>> 13)) >>> 0) / 4294967296;
      let f = 1 + (h - 0.5) * 2 * a; const yy = b.p[i + 1]; const d = splash && yy < sh ? splash * (1 - Math.max(0, yy) / sh) : 0; f *= 1 - d;
      b.c[i] *= f; b.c[i + 1] *= f * (1 - d * 0.12); b.c[i + 2] *= f * (1 - d * 0.3);
    }
  }
}
// Register an instanced street part; build(g, lod, R). wo = options for the wear pass.
function S(name, meta, build, wo) {
  def('street_' + name, { kind: 'instance', lods: 3, ...meta }, (g, lod) => { build(g, lod, RNG(seedOf(name))); weather(g, seedOf(name), wo); });
}

// ------------------------------------------------------------------------------------------------------------------ lamps
// Steel lighting column: concrete footing, flange with rusty bolts, wider base section with the service hatch, tapered shaft.
function mast(g, lod, R, h, r0, r1, col, o = {}) {
  const seg = [o.seg || 8, 5, 3][lod], bh = o.baseH ?? 1.3, bc = o.baseCol || col;
  if (lod === 2) { g.cyl('metal_paint', 0, 0, 0, h, r0 * 1.2, r1, { seg, color: col }); return; }
  const fr = r0 * 2.7; g.cyl('concrete', 0, 0, 0, 0.12, fr + 0.04, fr, { seg, caps: 't' });
  if (lod) { g.cyl('metal_paint', 0, 0, 0.12, bh, r0 * 1.22, r0 * 1.18, { seg, color: bc }); g.cyl('metal_paint', 0, 0, bh, h, r0, r1, { seg, color: col }); return; }
  g.box('metal_paint', -r0 * 2, 0.12, -r0 * 2, r0 * 2, 0.145, r0 * 2, { skip: 'y', color: sc(col, 0.75) });
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.cyl('metal_rust', sx * r0 * 1.55, sz * r0 * 1.55, 0.145, 0.2, 0.024, 0.024, { seg: 4, caps: 't', color: RUSTC });
  g.cyl('metal_rust', 0, 0, 0.145, bh, r0 * 1.24, r0 * 1.2, { seg, color: rt(bc) }); g.cyl('metal_rust', 0, 0, bh, bh + 0.1, r0 * 1.2, r0 * 0.98, { seg, color: rt(sc(bc, 0.85)) });
  g.box('metal_rust', -0.055, 0.5, -r0 * 1.24 - 0.008, 0.055, 0.86, -r0, { skip: 'Z', color: rt(sc(bc, 0.8)) });                       // hatch on the pavement side
  g.box('metal_rust', -0.03, 0.2, -r0 * 1.24 - 0.004, 0.03, 0.5, -r0 * 1.2, { only: 'z', color: RUSTC });                             // rust streak under it
  const hm = bh + 0.1 + (h - bh) * 0.45, rm = r0 * 0.98 + (r1 - r0 * 0.98) * 0.45;
  g.cyl('metal_paint', 0, 0, bh + 0.1, hm, r0 * 0.98, rm, { seg, color: jit(R, col, 0.04) }); g.cyl('metal_paint', 0, 0, hm, h, rm, r1, { seg, color: jit(R, col, 0.05) });
  if (o.sticker !== false) { g.box('frame', -0.07, 1.5, r0 * 0.93, 0.07, 1.72, r0 * 0.93 + 0.004, { only: 'Z', color: [0.8, 0.78, 0.7] }); g.box('frame', -0.04, 1.86, -r0 * 0.9 - 0.004, 0.06, 1.98, -r0 * 0.9, { only: 'z', color: [0.75, 0.6, 0.5] }); }   // torn notices
}
// LED head: starts at the origin of the current frame and points along +z; lens underneath.
function ledHead(g, lod, L = 0.78, W = 0.32) {
  if (lod) { g.box('metal_paint', -W / 2, -0.04, 0, W / 2, 0.05, L, { color: DARK }); if (lod === 1) g.box('lamp_lens', -W * 0.36, -0.045, 0.17, W * 0.36, -0.04, L * 0.9, { only: 'y' }); return; }
  sweep(g, 'metal_paint', [[0, 0, -0.08], [0, 0.012, 0.14], [0, 0.016, L * 0.62], [0, 0.004, L]], [0.05, W * 0.5, W * 0.5, W * 0.3], { seg: 8, up: [1, 0, 0], flat: 0.3, color: DARK, caps: 'se' });
  g.box('lamp_lens', -W * 0.36, -0.05, 0.17, W * 0.36, -0.038, L * 0.9, { only: 'y' });
  if (!lod) for (const x of [-0.07, 0, 0.07]) g.box('metal_paint', x - 0.007, 0.03, 0.18, x + 0.007, 0.085, L * 0.58, { skip: 'y', color: sc(DARK, 0.8) });   // heat-sink fins
}
// curved arm: leaves the pole top vertically and bends over toward +z
const armPts = (y0, rise, reach, n, a1 = 1.3) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * a1; return [0, y0 + Math.sin(a) * rise / Math.sin(a1), (1 - Math.cos(a)) * reach / (1 - Math.cos(a1))]; });
const armTilt = (rise, reach, a1 = 1.3) => Math.atan2(Math.cos(a1) * rise / Math.sin(a1), Math.sin(a1) * reach / (1 - Math.cos(a1)));
function armHead(g, lod, y0, rise, reach, r, col, yaw = 0) {
  g.push(M.rotY(yaw));
  sweep(g, 'metal_paint', armPts(y0, rise, reach, [6, 3, 2][lod]), r, { seg: [6, 4, 3][lod], color: col });
  g.push(M.mul(M.translate(0, y0 + rise, reach), M.rotX(-armTilt(rise, reach)))); ledHead(g, lod); g.pop(); g.pop();
}

// Single curved-arm kerb-side lamp, 9.5 m: galvanised column, arm reaching 2 m over the road, LED head.
S('lamp_arm', { size: [0.6, 9.5, 2.9], light: [0, 9.25, 2.4], lights: [[0, 9.25, 2.4]], collide: [0.2] }, (g, lod, R) => {
  mast(g, lod, R, 8.45, 0.095, 0.062, GALV, { baseCol: hex(0x7d8488) });
  if (!lod) g.cyl('metal_paint', 0, 0, 8.25, 8.5, 0.078, 0.074, { seg: 8, color: sc(GALV, 0.85) });
  armHead(g, lod, 8.45, 0.85, 1.95, 0.05, GALV);
});
// Double-arm pole in the median of an avenue, 12 m, base painted blue.
S('lamp_median', { size: [0.7, 12, 6.2], light: [0, 11.75, 2.7], lights: [[0, 11.75, 2.7], [0, 11.75, -2.7]], collide: [0.25] }, (g, lod, R) => {
  mast(g, lod, R, 10.9, 0.125, 0.075, GALV, { baseCol: POLE_BLUE, baseH: 1.5 });
  if (!lod) { g.cyl('metal_paint', 0, 0, 10.6, 10.95, 0.095, 0.09, { seg: 8, color: sc(GALV, 0.85) }); g.cyl('metal_paint', 0, 0, 10.95, 11.2, 0.09, 0.0, { seg: 8, color: sc(GALV, 0.85) }); }
  armHead(g, lod, 10.9, 0.9, 2.25, 0.055, GALV); armHead(g, lod, 10.9, 0.9, 2.25, 0.055, GALV, Math.PI);
});
// Decorative avenue pole, 11 m: tall arm with a blue lattice "wing" between the column and the arm.
S('lamp_deco', { size: [0.7, 11.4, 3.4], light: [0, 11.0, 2.9], lights: [[0, 11.0, 2.9]], collide: [0.25] }, (g, lod, R) => {
  const blue = hex(0x2a56a8), wing = hex(0x3d6cc4);
  mast(g, lod, R, 9.4, 0.12, 0.07, hex(0xd9dde0), { baseCol: blue, baseH: 1.6, sticker: false });
  if (lod === 2) { sweep(g, 'metal_paint', [[0, 9.4, 0], [0, 10.6, 0.9], [0, 11.05, 2.45]], 0.06, { seg: 3, color: GALV }); g.at(0, 11.05, 2.45, () => ledHead(g, 2)); return; }
  if (!lod) for (const y of [0.3, 1.5, 1.72]) g.cyl('metal_paint', 0, 0, y, y + 0.07, 0.185, 0.185, { seg: 8, color: hex(0xd8b23c) });                 // gilded collars
  const A = (t) => { const a = t * 1.25; return [0, 9.4 + Math.sin(a) * 1.75, (1 - Math.cos(a)) * 3.6]; };                                   // main arm
  const n = lod ? 3 : 7, arm = Array.from({ length: n + 1 }, (_, i) => A(i / n));
  sweep(g, 'metal_paint', arm, arm.map((_, i) => 0.06 - 0.02 * i / n), { seg: lod ? 4 : 6, color: hex(0xd9dde0) });
  const end = arm[n]; g.push(M.mul(M.translate(end[0], end[1], end[2]), M.rotX(-0.2))); ledHead(g, lod); g.pop();
  // the wing: a stay rising from the column at 5.8 m to the arm, the gap filled with a criss-cross lattice
  const stay = (t) => [0, 5.8 + 4.95 * t, 0.07 + 1.75 * Math.pow(t, 1.7) + 0.25 * Math.sin(t * Math.PI)];
  const inner = (t) => (t < 0.72 ? [0, 5.8 + 3.6 * t / 0.72, 0.07] : A((t - 0.72) / 0.28 * 0.62));
  const m = lod ? 4 : 10, sp = Array.from({ length: m + 1 }, (_, i) => stay(i / m));
  sweep(g, 'metal_paint', sp, 0.022, { seg: lod ? 3 : 4, color: blue });
  if (lod) { for (let i = 0; i < m; i++) { rib(g, stay(i / m), inner((i + 1) / m), 0.09, wing, [1, 0, 0]); rib(g, inner(i / m), stay((i + 1) / m), 0.09, wing, [1, 0, 0]); } return; }
  for (let i = 0; i < m; i++) { if (i + 2 <= m) { rib(g, stay(i / m), inner((i + 2) / m), 0.03, wing, [1, 0, 0]); rib(g, inner(i / m), stay((i + 2) / m), 0.03, wing, [1, 0, 0]); } }
  for (let i = 2; i < m; i += 2) rib(g, stay(i / m), inner(i / m), 0.022, sc(wing, 1.2), [1, 0, 0]);
});
// Cast-iron lantern cluster, 4.5 m: fluted black column, four scroll arms, five white globes (bridges, squares, parks).
const GLOBES = [[0, 4.05, 0], [0.48, 3.55, 0], [-0.48, 3.55, 0], [0, 3.55, 0.48], [0, 3.55, -0.48]];
S('lamp_globes', { size: [1.4, 4.55, 1.4], light: [0, 4.2, 0], lights: GLOBES.map(([x, y, z]) => [x, y + 0.22, z]), collide: [0.3] }, (g, lod) => {
  const iron = hex(0x1c1d1f);
  if (lod === 2) { g.cyl('metal_paint', 0, 0, 0, 4.0, 0.16, 0.06, { seg: 3, color: iron }); g.lathe('lamp_lens', 0, 0, [[0.0, 3.5], [0.6, 3.85], [0.0, 4.5]], { seg: 4 }); return; }
  const seg = lod ? 5 : 8;
  g.lathe('metal_paint', 0, 0, lod ? [[0.26, 0], [0.2, 0.5], [0.09, 0.9], [0.06, 3.4], [0.05, 4.05]] : [[0.245, 0.58], [0.1, 0.8], [0.075, 2.7], [0.11, 2.78], [0.06, 2.9], [0.06, 3.3], [0.12, 3.42], [0.045, 3.58], [0.045, 4.05]], { seg: lod ? 5 : 7, color: iron });
  if (!lod) g.lathe('metal_rust', 0, 0, [[0.275, 0], [0.275, 0.12], [0.205, 0.2], [0.205, 0.52], [0.245, 0.58]], { seg: 7, color: [0.16, 0.15, 0.15] });
  for (const [x, y, z] of GLOBES) {
    if (x || z) {
      const d = [Math.sign(x), 0, Math.sign(z)];
      if (!lod) { sweep(g, 'metal_paint', arc([d[0] * 0.24, 3.42, d[2] * 0.24], [-d[0] * 0.24, 0, -d[2] * 0.24], [0, -0.2, 0], 0.25, Math.PI, 4), 0.022, { seg: 3, color: iron }); ribs(g, arc([d[0] * 0.3, 3.3, d[2] * 0.3], [-d[0] * 0.08, 0, -d[2] * 0.08], [0, 0.08, 0], 0, 4.6, 5), 0.024, iron, [d[2], 0, d[0]]); }
      else g.bar('metal_paint', [0, 3.35, 0], [x, 3.5, z], 0.025, 0.025, { seg: 3, color: iron });
    }
    if (!lod) g.cyl('metal_paint', x, z, y - 0.07, y + 0.03, 0.03, 0.085, { seg: 5, color: iron });
    g.lathe('lamp_lens', x, z, lod ? [[0.08, y], [0.19, y + 0.2], [0.0, y + 0.47]] : [[0.07, y + 0.02], [0.17, y + 0.11], [0.195, y + 0.24], [0.12, y + 0.4], [0.0, y + 0.47]], { seg: lod ? 4 : 6 });
  }
});
// Concrete utility pole, 8.5 m, leaning: cross-arm with insulators and cable stubs, a small bracket lamp, whitewashed foot.
const UT_LEAN = 0.035;
S('pole_utility', { size: [2.4, 8.6, 1.7], light: [0.25, 7.15, 1.35], lights: [[0.25, 7.15, 1.35]], collide: [0.2], cables: [[-0.32, 8.1, 0.26], [0.88, 8.1, 0.26]] }, (g, lod, R) => {
  const conc = [0.95, 0.93, 0.88];
  g.push(M.mul(M.rotZ(-UT_LEAN), M.rotX(0.02)));
  if (lod === 2) { taper(g, 'concrete', 0.13, 0.1, 0.08, 0.07, 0, 8.5, { color: conc, top: false }); g.box('metal_paint', -0.6, 8.05, -0.03, 0.6, 8.12, 0.03, { color: DARK, skip: 'xX' }); g.pop(); return; }
  taper(g, 'concrete', 0.14, 0.11, 0.132, 0.103, 0, 1.3, { color: sc(WASH, 1.25), top: false }); taper(g, 'concrete', 0.132, 0.103, 0.085, 0.075, 1.3, 8.5, { color: conc });
  g.box('metal_paint', -0.62, 8.06, 0.075, 0.62, 8.12, 0.125, { color: DARK });                                                                 // cross-arm
  g.box('metal_paint', -0.03, 7.2, 0.07, 0.03, 7.26, 1.0, { color: GALV, skip: 'z' });                                                            // lamp bracket
  g.push(M.mul(M.translate(0, 7.24, 0.95), M.rotX(-0.12))); ledHead(g, Math.max(1, lod), 0.5, 0.24); g.pop();
  if (!lod) {
    g.bar('metal_paint', [0, 6.8, 0.08], [0, 7.2, 0.6], 0.014, 0.014, { seg: 3, color: GALV });
    for (const x of [-0.55, -0.2, 0.2, 0.55]) { g.cyl('plastic', x, 0.1, 8.12, 8.24, 0.035, 0.022, { seg: 5, caps: 't', color: hex(0x6b3a22) }); for (const s of [-1, 1]) sweep(g, 'rubber', [[x, 8.2, 0.1], [x + s * 0.9, 8.1 - Math.abs(x) * 0.05, 0.1], [x + s * 1.9, 8.07, 0.1 + x * 0.1]], 0.011, { seg: 3 }); }
    g.box('metal_paint', -0.1, 6.0, -0.09, 0.1, 6.05, 0.09, { color: sc(DARK, 0.8), skip: 'yY' });                                              // band carrying the telecom bundle
    for (const s of [-1, 1]) sweep(g, 'rubber', [[0, 6.02, 0.1], [s * 0.9, 5.88, 0.14], [s * 1.9, 5.82, 0.2]], 0.026, { seg: 4 });
    g.box('metal_rust', -0.05, 0.25, 0.111, 0.04, 0.75, 0.114, { only: 'Z', color: RUSTC });                                                    // spalled concrete, rusty reinforcement
    g.box('frame', -0.1, 1.45, 0.103, 0.08, 1.75, 0.106, { only: 'Z', color: [0.82, 0.8, 0.74] });
  }
  g.pop();
});

// ---------------------------------------------------------------------------------------------------------------- traffic
const SIG_COLS = [hex(0x8a1712), hex(0x8a6410), hex(0x1faa58)];
// Signal head facing +z, bottom centre at the origin of the current frame: lamps of pitch s stacked top-down.
function sigHead(g, lod, cols, s = 0.3, board = true) {
  const n = cols.length, w = s * 0.5, h = n * s, blk = hex(0x0e0f10);
  if (lod === 2) { g.box('metal_paint', -w - 0.1, -0.06, -0.12, w + 0.1, h + 0.06, 0.04, { color: blk }); return; }
  if (board) { g.box('metal_paint', -w - 0.13, -0.1, -0.03, w + 0.13, h + 0.1, -0.012, { color: blk, skip: lod ? 'xXyY' : '' }); if (!lod) g.box('frame', -w - 0.15, -0.12, -0.02, w + 0.15, h + 0.12, -0.016, { only: 'Z', color: [0.85, 0.85, 0.82] }); }
  g.box('metal_paint', -w, 0, -0.17, w, h, 0.03, { color: blk, skip: lod ? 'y' : '' });
  for (let i = 0; i < n; i++) {
    const y = h - (i + 0.5) * s; disc(g, 'plastic', 0, y, 0.034, s * 0.37, lod ? 6 : 10, cols[i]);
    if (!lod) { g.push(M.mul(M.translate(0, y, 0.03), M.rotX(Math.PI / 2))); g.cyl('street_iron', 0, 0, 0, s * 0.5, s * 0.42, s * 0.44, { seg: 5, arc: [Math.PI * 0.9, Math.PI * 2.1], color: blk }); g.pop(); }
  }
}
// Kerb-side signal, 3.8 m: three-lamp head toward oncoming traffic (+x), pedestrian head toward the crossing (+z).
S('signal_pole', { lods: 2, size: [0.7, 3.8, 0.7], face: [1, 0], collide: [0.15] }, (g, lod, R) => {
  mast(g, lod, R, 2.86, 0.06, 0.055, GALV, { baseH: 0.5, sticker: false });
  g.push(M.mul(M.translate(0.07, 2.86, 0), M.rotY(Math.PI / 2))); sigHead(g, lod, SIG_COLS); g.pop();
  g.push(M.translate(0, 2.05, 0.26)); sigHead(g, lod, [SIG_COLS[0], SIG_COLS[2]], 0.25, false); g.pop();
  if (lod) return;
  g.box('metal_paint', -0.03, 2.2, 0.05, 0.03, 2.25, 0.1, { color: DARK }); g.box('metal_paint', -0.03, 2.4, 0.05, 0.03, 2.45, 0.1, { color: DARK });
  g.box('metal_paint', -0.1, 1.6, 0.09, 0.1, 1.98, 0.3, { color: hex(0x0e0f10) }); patch(g, -0.07, 1.66, 0.07, 1.92, 0.303, hex(0x3a1a10));          // countdown timer
  g.box('metal_paint', -0.06, 1.05, 0.055, 0.06, 1.25, 0.12, { color: hex(0xd8a81c) }); disc(g, 'steel', 0, 1.13, 0.122, 0.025, 6);                   // push button
  g.bar('rubber', [0.0, 0.5, -0.062], [0.0, 2.8, -0.058], 0.012, 0.012, { seg: 3 });
});
// Cantilever mast: arm reaching 7 m over the carriageway with two heads, a lane sign between them, a third head on the pole.
S('signal_mast', { size: [0.9, 7.1, 7.6], face: [1, 0], collide: [0.25] }, (g, lod, R) => {
  mast(g, lod, R, 6.75, 0.13, 0.1, GALV, { baseH: 1.2 });
  g.bar('metal_paint', [0, 6.25, 0.05], [0, 6.6, 7.2], lod === 2 ? 0.1 : 0.085, 0.05, { seg: [8, 4, 3][lod], color: GALV });
  for (const [z, y] of [[3.7, 6.43], [6.85, 6.58]]) { g.push(M.mul(M.translate(0.1, y - 0.45, z), M.rotY(Math.PI / 2))); sigHead(g, lod, SIG_COLS); g.pop(); if (!lod) g.box('metal_paint', -0.02, y - 0.2, z - 0.03, 0.1, y + 0.2, z + 0.03, { color: DARK }); }
  if (lod === 2) return;
  g.push(M.mul(M.translate(0.07, 6.2, 5.25), M.rotY(Math.PI / 2))); g.box('metal_paint', -0.3, 0, -0.012, 0.3, 0.6, 0, { color: GALV, skip: lod ? 'xXyY' : '' }); patch(g, -0.3, 0, 0.3, 0.6, 0.003, SIGN_BLUE); stroke(g, 0, 0.1, 0, 0.42, 0.07, 0.006, SIGN_WHITE); g.tri('frame', [-0.13, 0.36, 0.006], [0.13, 0.36, 0.006], [0, 0.54, 0.006], { color: SIGN_WHITE }); g.pop();
  g.push(M.mul(M.translate(0.15, 2.6, 0), M.rotY(Math.PI / 2))); sigHead(g, lod, SIG_COLS); g.pop();
  g.push(M.translate(0, 2.1, 0.32)); sigHead(g, lod, [SIG_COLS[0], SIG_COLS[2]], 0.25, false); g.pop();
  if (lod) return;
  g.bar('metal_paint', [0, 5.2, 0.1], [0, 6.35, 2.2], 0.03, 0.03, { seg: 4, color: GALV });                                                       // stay
  g.cyl('metal_paint', 0, 0, 6.1, 6.75, 0.118, 0.112, { seg: 8, color: sc(GALV, 0.85) }); g.cyl('metal_paint', 0, 0, 6.75, 6.8, 0.12, 0.12, { seg: 8, caps: 't', color: sc(GALV, 0.8) });
  g.box('metal_paint', -0.14, 0.9, -0.36, 0.14, 1.5, -0.14, { color: hex(0x9aa0a4) });                                                           // controller box strapped to the pole
});
// Road signs on posts, faces toward oncoming traffic (+x). Artwork is flat geometry.
function signPost(g, lod, R, h, art, lean = 0) {
  g.push(M.rotZ(lean));
  if (lod) g.cyl('metal_paint', 0, 0, 0, h, 0.03, 0.03, { seg: 3, color: GALV }); else { g.cyl('concrete', 0, 0, 0, 0.06, 0.16, 0.13, { seg: 6, caps: 't' }); ptube(g, R, 0, [0, 0.06, 0], [0, h, 0], 0.03, GALV, { step: 1.1, under: sc(GALV, 0.7), rust: 0.15 }); g.cyl('metal_paint', 0, 0, h, h + 0.01, 0.032, 0.032, { seg: 6, caps: 't', color: DARK }); }
  g.push(M.mul(M.translate(0.034, 0, 0), M.rotY(Math.PI / 2))); art(); g.pop(); g.pop();
}
const SIGN_BACK = hex(0x9a9ea0), SIGN_BLUE = hex(0x3560a4), SIGN_RED = hex(0xb4423a), SIGN_WHITE = [0.8, 0.8, 0.76];
S('sign_crossing', { lods: 2, size: [0.2, 3.2, 0.9], face: [1, 0], collide: [0.08] }, (g, lod, R) => signPost(g, lod, R, 3.15, () => {
  const y = 2.25; g.box('metal_paint', -0.44, y, 0, 0.44, y + 0.88, 0.012, { color: SIGN_BACK, skip: 'Z' }); patch(g, -0.44, y, 0.44, y + 0.88, 0.014, hex(0xb9cc52)); patch(g, -0.35, y + 0.09, 0.35, y + 0.79, 0.016, SIGN_BLUE);
  g.tri('frame', [-0.3, y + 0.15, 0.018], [0.3, y + 0.15, 0.018], [0, y + 0.72, 0.018], { color: SIGN_WHITE });
  if (!lod) { blotch(g, R, 'metal_rust', 0.36, y + 0.8, 0.02, 0.07, 0.06, RUSTC, 5); blotch(g, R, 'metal_rust', -0.3, y + 0.05, 0.02, 0.09, 0.04, RUSTC, 5); }
  if (lod) return; const k = BLACK, z = 0.02;
  disc(g, 'frame', 0.025, y + 0.565, z, 0.034, 6, k); stroke(g, 0.02, y + 0.53, -0.015, y + 0.38, 0.055, z, k); stroke(g, -0.015, y + 0.39, -0.1, y + 0.24, 0.035, z, k); stroke(g, -0.015, y + 0.39, 0.07, y + 0.24, 0.035, z, k); stroke(g, 0.015, y + 0.5, 0.1, y + 0.42, 0.028, z, k); stroke(g, 0.01, y + 0.5, -0.07, y + 0.44, 0.028, z, k);
  for (const x of [-0.17, -0.06, 0.05, 0.16]) patch(g, x - 0.035, y + 0.185, x + 0.035, y + 0.215, z, k);
  g.box('metal_paint', -0.2, y + 0.3, -0.03, 0.2, y + 0.34, 0, { color: DARK, skip: 'Z' }); g.box('metal_paint', -0.2, y + 0.6, -0.03, 0.2, y + 0.64, 0, { color: DARK, skip: 'Z' });
}, 0.02));
S('sign_giveway', { lods: 2, size: [0.2, 3.0, 0.9], face: [1, 0], collide: [0.08] }, (g, lod, R) => signPost(g, lod, R, 2.95, () => {
  const y = 2.15, T = (s, z, c, m = 'frame') => g.tri(m, [-0.45 * s, y + 0.52 + 0.26 * s, z], [0, y + 0.52 - 0.52 * s, z], [0.45 * s, y + 0.52 + 0.26 * s, z], { color: c });
  T(1, 0.012, SIGN_RED); T(0.66, 0.014, SIGN_WHITE); if (!lod) blotch(g, R, 'metal_rust', 0.0, y + 0.08, 0.016, 0.05, 0.07, RUSTC, 5); g.push(M.rotY(Math.PI)); g.tri('metal_paint', [-0.45, y + 0.78, 0], [0, y, 0], [0.45, y + 0.78, 0], { color: SIGN_BACK }); g.pop();
  if (lod) return; g.box('metal_paint', -0.25, y + 0.62, -0.03, 0.25, y + 0.66, 0, { color: DARK, skip: 'Z' });
}, -0.045));
S('sign_speed', { lods: 2, size: [0.2, 3.1, 0.8], face: [1, 0], collide: [0.08] }, (g, lod, R) => signPost(g, lod, R, 3.0, () => {
  const y = 2.6, k = BLACK, z = 0.018, w = 0.04, seg = lod ? 6 : 16; disc(g, 'frame', 0, y, 0.012, 0.35, seg, SIGN_RED); disc(g, 'frame', 0, y, 0.014, 0.265, seg, SIGN_WHITE); if (!lod) blotch(g, R, 'metal_rust', 0.2, y - 0.27, 0.016, 0.07, 0.05, RUSTC, 5);
  g.push(M.rotY(Math.PI)); disc(g, 'metal_paint', 0, y, 0, 0.35, seg, SIGN_BACK); g.pop();
  stroke(g, -0.17, y + 0.15, -0.17, y - 0.02, w, z, k); stroke(g, -0.19, y - 0.02, -0.03, y - 0.02, w, z, k); stroke(g, -0.07, y + 0.15, -0.07, y - 0.15, w, z, k);        // 4
  stroke(g, 0.04, y + 0.15, 0.04, y - 0.15, w, z, k); stroke(g, 0.16, y + 0.15, 0.16, y - 0.15, w, z, k); stroke(g, 0.02, y + 0.13, 0.18, y + 0.13, w, z, k); stroke(g, 0.02, y - 0.13, 0.18, y - 0.13, w, z, k);   // 0
  if (lod) return; g.box('metal_paint', -0.2, y - 0.02, -0.03, 0.2, y + 0.02, 0, { color: DARK, skip: 'Z' });
}, 0.03));
// One face of a poster board, w x h, facing +z with its lower-left corner at (-w/2, 0): sun-faded sheets, a word, peeled patches.
function poster(g, lod, R, w, h, word, cols) {
  const n = lod ? 1 : Math.round(w / 1.0), base = cols;
  for (let i = 0; i < n; i++) patch(g, -w / 2 + w * i / n, 0, -w / 2 + w * (i + 1) / n, h, 0, lod ? base : jit(R, base, 0.06), 'frame');
  const sw = Math.min(w * 0.72, h * 0.42 * 4), sy = h * R.range(0.12, 0.2); signQ(g, word, -sw / 2, sy, sw / 2, sy + sw / 4, 0.004, [0.9, 0.88, 0.84]);
  if (lod) return;
  patch(g, -w * 0.4, h * 0.6, w * 0.4, h * 0.86, 0.004, sc(base, 1.35), 'frame'); disc(g, 'frame', w * R.range(-0.25, 0.25), h * 0.73, 0.006, h * 0.1, 8, [0.85, 0.75, 0.5]);
  for (let i = 0; i < 3; i++) { const x = R.range(-w / 2, w / 2 - w * 0.2), y = h * R.range(0.5, 0.82); patch(g, x, y, x + w * R.range(0.06, 0.16), y + h * R.range(0.06, 0.16), 0.008, sc(base, R.range(0.75, 1.2)), 'frame'); }
}
const FADED = [0x8fa6b8, 0xb8a58a, 0x9ab09a, 0xb89a9a, 0xa8a4b8].map(hex);
// Single-pole billboard, board 3 x 6 m across the direction of travel (faces +x and -x), service walkway and floodlights.
S('billboard', { size: [1.6, 9.6, 6.3], face: [1, 0], collide: [0.4] }, (g, lod, R) => {
  const seg = [8, 5, 4][lod]; g.cyl('concrete', 0, 0, 0, 0.25, 0.75, 0.7, { seg, caps: 't' }); g.cyl('metal_paint', 0, 0, 0.25, 6.3, 0.3, 0.27, { seg, color: hex(0x6f757a) });
  if (lod === 2) { g.box('frame', -0.3, 6.2, -3.05, 0.3, 9.3, 3.05, { color: sc(FADED[0], 0.95) }); return; }
  g.box('metal_paint', -0.3, 6.2, -3.05, 0.3, 9.3, 3.05, { color: hex(0x3c4044), skip: 'xX' });
  for (const s of [1, -1]) { g.push(M.mul(M.translate(s * 0.305, 6.25, 0), M.rotY(s * Math.PI / 2))); poster(g, lod, R, 6.0, 3.0, s > 0 ? 'SUPERMARKET' : 'MEHMONXONA', FADED[s > 0 ? 0 : 1]); g.pop(); }
  if (lod) return;
  for (const s of [1, -1]) {
    g.box('metal_rust', s * 0.3, 6.08, -3.0, s * 0.95, 6.12, 3.0, { color: [0.7, 0.68, 0.66], skip: 'xX' });                                               // walkway grating
    g.bar('metal_paint', [s * 0.95, 6.12, -3.0], [s * 0.95, 6.12, 3.0], 0.02, 0.02, { seg: 3, color: DARK });
    for (const z of [-2.2, 0, 2.2]) { g.bar('metal_paint', [s * 0.3, 9.32, z], [s * 1.1, 9.5, z], 0.02, 0.02, { seg: 3, color: DARK }); g.box('metal_paint', s * 1.02, 9.38, z - 0.14, s * 1.22, 9.5, z + 0.14, { color: DARK }); g.box('lamp_lens', s * 1.03, 9.375, z - 0.12, s * 1.2, 9.38, z + 0.12, { only: 'y' }); }
  }
  for (const y of [1.2, 3.4]) g.cyl('metal_paint', 0, 0, y, y + 0.05, 0.31, 0.31, { seg, color: hex(0x5a6066) });
});
// Camera gantry: lattice arm 8.5 m over the carriageway carrying speed cameras that watch oncoming traffic (+x).
S('camera_gantry', { size: [0.9, 7.1, 9.0], face: [1, 0], collide: [0.3] }, (g, lod, R) => {
  mast(g, lod, R, 7.0, 0.16, 0.13, GALV, { baseH: 1.2 });
  const y0 = 6.1, y1 = 6.6, z1 = 8.6, hw = 0.2;
  if (lod === 2) { g.box('metal_paint', -hw * 0.6, y0 + 0.12, 0, hw * 0.6, y1 - 0.12, z1, { color: sc(GALV, 0.8), skip: 'zZ' }); return; }
  for (const [x, y] of [[-hw, y0], [hw, y0], [-hw, y1], [hw, y1]]) g.box('metal_paint', x - 0.03, y - 0.03, 0.1, x + 0.03, y + 0.03, z1, { color: GALV, skip: 'z' });
  const n = lod ? 4 : 10;
  for (let i = 0; i < n; i++) {
    const a = 0.15 + (z1 - 0.15) * i / n, b = 0.15 + (z1 - 0.15) * (i + 1) / n, up = i % 2 === 0;
    for (const x of [-hw, hw]) { if (lod) rib(g, [x, up ? y0 : y1, a], [x, up ? y1 : y0, b], 0.05, GALV, [1, 0, 0]); else g.bar('metal_paint', [x, up ? y0 : y1, a], [x, up ? y1 : y0, b], 0.018, 0.018, { seg: 3, color: GALV }); }
    if (!lod) { g.bar('metal_paint', [up ? -hw : hw, y1, a], [up ? hw : -hw, y1, b], 0.016, 0.016, { seg: 3, color: GALV }); }
  }
  for (const z of [3.0, 5.2, 7.4]) {
    g.box('metal_paint', -0.05, y0 - 0.42, z - 0.09, 0.42, y0 - 0.2, z + 0.09, { color: hex(0xdfe1e0) });                                                  // camera housing looking down the road
    if (lod) continue;
    g.box('metal_paint', 0.0, y0 - 0.2, z - 0.02, 0.06, y0 - 0.03, z + 0.02, { color: DARK }); g.box('metal_paint', -0.07, y0 - 0.19, z - 0.11, 0.5, y0 - 0.17, z + 0.11, { color: hex(0xdfe1e0) });
    g.push(M.mul(M.translate(0.421, y0 - 0.31, z), M.rotY(Math.PI / 2))); disc(g, 'glass', 0, 0, 0, 0.06, 8); g.pop();
    g.box('metal_paint', 0.0, y0 - 0.4, z + 0.16, 0.14, y0 - 0.18, z + 0.42, { color: hex(0x101112) });                                                   // infra-red flash
  }
  if (!lod) g.box('metal_paint', -0.16, 1.4, -0.44, 0.16, 2.2, -0.17, { color: hex(0x9aa0a4) });
});

// -------------------------------------------------------------------------------------------------------------- bus stops
// Older shelter, 4 x 1.8 x 2.6 m: green tube frame, arched polycarbonate roof, sheet back, plank bench. Open side to the road.
const roofY = (z) => 2.12 + 0.5 * (1 - Math.pow((z - 0.05) / 0.95, 2));
S('busstop_old', { size: [4.3, 2.7, 2.0], collide: [2.0, 0.12, 0, -0.8] }, (g, lod, R) => {
  const gr = hex(0x2f8f5a), sheet = [0.3, 0.7, 0.45], milk = [0.78, 0.86, 0.8];
  const zs = lod === 2 ? [-0.9, 0.05, 1.0] : [-0.9, -0.55, -0.15, 0.25, 0.65, 1.0];
  for (let i = 0; i < zs.length - 1; i++) for (const [x0, x1] of (lod ? [[-2.12, 2.12]] : [[-2.12, 0.1], [0.1, 2.12]])) {
    const a = zs[i], b = zs[i + 1]; g.quad('street_polycarb', [x0, roofY(a) + 0.03, a], [x0, roofY(b) + 0.03, b], [x1, roofY(b) + 0.03, b], [x1, roofY(a) + 0.03, a], { color: lod ? sheet : jit(R, sheet, 0.1) });
  }
  const posts = [[-1.95, -0.8], [0, -0.8], [1.95, -0.8], [-1.95, 0.8], [1.95, 0.8]];
  if (lod === 2) { for (const [x, z] of posts) rib(g, [x, 0, z], [x, roofY(z), z], 0.07, gr); g.box('metal_paint', -1.95, 0.3, -0.81, 1.95, 2.0, -0.79, { only: 'zZ', color: sc(gr, 0.9) }); return; }
  for (const [x, z] of posts) { ptube(g, R, lod, [x, 0, z], [x, roofY(z), z], 0.03, gr, { seg: 5, step: 0.8, under: hex(0x6f8f9a) }); if (!lod) rustFoot(g, R, x, z, 0, 0.03, 0.4, 5); }
  for (const x of lod ? [-1.95, 1.95] : [-1.95, 0, 1.95]) sweep(g, 'metal_paint', (lod ? [-0.9, -0.3, 0.4, 1.0] : zs).map((z) => [x, roofY(z), z]), 0.026, { seg: lod ? 3 : 4, color: gr });
  g.box('metal_rust', -1.95, 0.3, -0.812, 1.95, 1.15, -0.79, { only: 'zZ', color: rt(gr) });
  g.box('street_polycarb', -1.95, 1.15, -0.8, lod ? 1.95 : 0, 2.0, -0.799, { only: 'Z', color: milk });
  g.box('planks', -1.6, 0.44, -0.68, 1.6, 0.48, -0.3, { color: [1.5, 1.4, 1.2], skip: lod ? 'y' : '' });
  if (lod) return;
  g.box('street_polycarb', 0.7, 1.15, -0.8, 1.95, 2.0, -0.799, { only: 'Z', color: sc(milk, 0.85) });                                               // one sheet of the back is missing
  for (const z of [-0.9, -0.3, 0.35, 1.0]) g.bar('metal_paint', [-2.05, roofY(z) + 0.005, z], [2.05, roofY(z) + 0.005, z], 0.018, 0.018, { seg: 4, color: gr });
  for (const y of [0.3, 1.15, 2.0]) g.bar('metal_paint', [-1.95, y, -0.8], [1.95, y, -0.8], 0.02, 0.02, { seg: 4, color: sc(gr, 0.9) });
  for (const x of [-1.95, 1.95]) { g.box('street_polycarb', x, 0.35, -0.8, x + 0.001, 2.0, -0.05, { only: 'xX', color: milk }); g.bar('metal_paint', [x, 0.35, -0.05], [x, 2.0, -0.05], 0.016, 0.016, { seg: 4, color: gr }); g.bar('metal_paint', [x, 0.35, -0.8], [x, 0.35, -0.05], 0.016, 0.016, { seg: 4, color: gr }); }
  for (const x of [-1.4, 0, 1.4]) { g.box('metal_rust', x - 0.02, 0, -0.34, x + 0.02, 0.44, -0.3, { color: rt(gr), skip: 'y' }); g.box('metal_rust', x - 0.02, 0.4, -0.8, x + 0.02, 0.44, -0.3, { color: rt(gr), skip: 'Z' }); }
  g.box('planks', -1.6, 0.445, -0.5, 1.6, 0.485, -0.485, { only: 'Y', color: [0.3, 0.28, 0.25] });                                                  // gap between the two boards
  g.box('metal_paint', -0.62, 2.03, 0.985, 0.62, 2.37, 1.0, { color: hex(0x1f4f8f) }); signQ(g, 'AVTOBUS', -0.6, 2.05, 0.6, 2.35, 1.002, [0.9, 0.9, 0.88]);
  g.box('frame', -1.951, 1.2, -0.7, -1.95, 1.75, -0.3, { only: 'xX', color: [0.86, 0.84, 0.76] }); g.box('frame', 1.6, 1.3, -0.798, 1.9, 1.7, -0.797, { only: 'Z', color: [0.8, 0.7, 0.6] });   // timetable, torn notice
});
// Newer shelter, 6 x 1.8 x 2.7 m: dark steel posts, flat roof, glass back, advertising light box at one end.
S('busstop_new', { size: [6.4, 2.75, 2.1], collide: [3.0, 0.12, 0, -0.82], lights: [[2.9, 1.3, -0.1]] }, (g, lod, R) => {
  const ds = hex(0x2a2d31), gl = [1, 1, 1];
  g.box('metal_paint', -3.2, 2.52, -1.0, 3.2, 2.72, 1.05, { color: ds });
  if (lod === 2) { g.box('street_glass', -3.0, 0.2, -0.82, 3.0, 2.52, -0.819, { only: 'Z', color: gl }); g.box('metal_paint', 2.82, 0.3, -0.75, 2.98, 2.3, 0.55, { color: ds, skip: 'yY' }); return; }
  for (const x of [-2.9, 0, 2.9]) { g.box('metal_paint', x - 0.05, 0, -0.87, x + 0.05, 2.52, -0.77, { color: ds, skip: 'yY' }); if (!lod) { g.box('metal_rust', x - 0.11, 0, -0.93, x + 0.11, 0.015, -0.71, { skip: 'y', color: [0.6, 0.55, 0.5] }); g.box('metal_paint', x - 0.04, 2.38, -0.77, x + 0.04, 2.52, 0.95, { color: ds, skip: 'Yz' }); } }
  for (const [a, b] of [[-2.85, -0.05], [0.05, 2.85]]) g.box('street_glass', a, 0.3, -0.82, b, 2.3, -0.819, { only: 'Z', color: gl });
  g.box('metal_paint', 2.82, 0.3, -0.75, 2.98, 2.3, 0.55, { color: ds });                                                                             // light box
  for (const s of [1, -1]) { g.push(M.mul(M.translate(2.9 + s * 0.082, 0.42, -0.1), M.rotY(s * Math.PI / 2))); poster(g, lod, R, 1.14, 1.72, s > 0 ? 'KAFE' : 'GULLAR', FADED[s > 0 ? 2 : 3]); g.pop(); }
  g.box('steel', -1.5, 0.43, -0.62, 1.5, 0.47, -0.25, { skip: lod ? 'y' : '' });
  if (lod) return;
  g.box('lamp_lens', 2.815, 2.16, -0.67, 2.985, 2.2, 0.47, { only: 'xX' });
  g.box('frame', -3.18, 2.5, -0.98, 3.18, 2.515, 1.03, { only: 'y', color: [0.8, 0.8, 0.78] });                                                         // soffit
  for (const y of [0.3, 2.3]) g.box('metal_paint', -2.85, y - 0.025, -0.845, 2.85, y + 0.025, -0.795, { color: ds, skip: 'xX' });
  for (const x of [-1.2, 1.2]) { g.box('metal_paint', x - 0.03, 0, -0.5, x + 0.03, 0.43, -0.38, { color: ds, skip: 'yY' }); g.box('metal_rust', x - 0.08, 0, -0.56, x + 0.08, 0.012, -0.32, { skip: 'y', color: [0.6, 0.55, 0.5] }); }
  for (const z of [-0.5, -0.37]) g.box('metal_dark', -1.5, 0.471, z - 0.006, 1.5, 0.472, z + 0.006, { only: 'Y' });
  signQ(g, 'AVTOBUS', -3.0, 2.535, -2.12, 2.705, 1.052); 
  g.box('street_glass', -2.9, 0.3, -0.8, -2.899, 2.3, 0.1, { only: 'X', color: gl }); g.box('metal_paint', -2.93, 0.3, 0.08, -2.89, 2.3, 0.12, { color: ds });
  g.box('frame', -2.6, 1.15, -0.808, -2.05, 2.0, -0.806, { only: 'Z', color: [0.9, 0.9, 0.86] }); patch(g, -2.6, 1.86, -2.05, 2.0, -0.804, hex(0x1f4f8f));   // route panel
  for (let i = 0; i < 6; i++) patch(g, -2.55, 1.25 + i * 0.1, -2.55 + R.range(0.25, 0.45), 1.28 + i * 0.1, -0.804, [0.2, 0.2, 0.22]);
  g.box('frame', 0.9, 1.0, -0.808, 1.25, 1.45, -0.806, { only: 'Z', color: [0.85, 0.8, 0.7] }); g.box('frame', 1.3, 0.9, -0.808, 1.5, 1.2, -0.806, { only: 'Z', color: [0.7, 0.75, 0.8] });   // stickers on the glass
  g.cyl('metal_paint', 2.5, 0.75, 0.12, 0.72, 0.16, 0.18, { seg: 8, color: ds }); g.cyl('metal_dark', 2.5, 0.75, 0.66, 0.67, 0.17, 0.17, { seg: 8, caps: 't' }); g.cyl('metal_paint', 2.5, 0.75, 0, 0.12, 0.05, 0.05, { seg: 4, color: ds });   // litter bin
});
// Sign-only stop: blue bus plate on a pole, the word AVTOBUS, a timetable plate. The flag points toward the carriageway.
S('busstop_sign', { lods: 2, size: [0.2, 2.9, 0.7], face: [1, 0], collide: [0.08] }, (g, lod, R) => {
  g.push(M.rotZ(0.025));
  if (lod) g.cyl('metal_paint', 0, 0, 0, 2.85, 0.03, 0.03, { seg: 3, color: GALV }); else { g.cyl('concrete', 0, 0, 0, 0.06, 0.16, 0.13, { seg: 6, caps: 't' }); ptube(g, R, 0, [0, 0.06, 0], [0, 2.85, 0], 0.03, GALV, { step: 0.9, under: hex(0x3a62a0) }); }
  g.box('metal_paint', -0.012, 2.05, 0.03, 0.012, 2.8, 0.66, { color: SIGN_BACK, skip: 'xX' });
  for (const s of [1, -1]) {
    g.push(M.mul(M.translate(s * 0.013, 0, 0.345), M.rotY(s * Math.PI / 2)));
    patch(g, -0.31, 2.22, 0.31, 2.8, 0.002, SIGN_BLUE, 'frame'); patch(g, -0.24, 2.3, 0.24, 2.72, 0.004, SIGN_WHITE, 'frame'); signQ(g, 'AVTOBUS', -0.31, 2.05, 0.31, 2.205, 0.002, [0.9, 0.9, 0.88]);
    if (!lod) { const k = BLACK, z = 0.006; patch(g, -0.17, 2.42, 0.17, 2.62, z, k, 'frame'); patch(g, -0.14, 2.52, 0.14, 2.59, z + 0.002, [0.75, 0.82, 0.88], 'frame'); disc(g, 'frame', -0.1, 2.41, z, 0.035, 6, k); disc(g, 'frame', 0.1, 2.41, z, 0.035, 6, k); }
    g.pop();
  }
  if (!lod) { g.box('frame', -0.14, 1.25, 0.031, 0.14, 1.7, 0.036, { color: [0.86, 0.85, 0.8] }); for (let i = 0; i < 5; i++) patch(g, -0.11, 1.32 + i * 0.07, -0.11 + R.range(0.1, 0.2), 1.34 + i * 0.07, 0.038, [0.25, 0.25, 0.28], 'frame'); }
  g.pop();
});

// -------------------------------------------------------------------------------------------------------------- furniture
// Park bench with a back, 1.9 m: cast side frames, painted timber slats (one missing). The seat faces +z.
S('bench_back', { lods: 2, size: [1.95, 0.9, 0.65], collide: [0.95, 0.3] }, (g, lod, R) => {
  const iron = hex(0x2a2c2e), wood = hex(0x3f6f4a), under = [1.35, 1.25, 1.1];
  for (const x of [-0.78, 0.78]) {
    if (lod) { g.box('metal_paint', x - 0.025, 0, -0.3, x + 0.025, 0.43, 0.26, { color: iron, skip: 'yY' }); continue; }
    g.box('metal_rust', x - 0.025, 0, 0.2, x + 0.025, 0.42, 0.26, { color: rt(iron), skip: 'yY' }); g.box('metal_rust', x - 0.025, 0.39, -0.24, x + 0.025, 0.435, 0.26, { color: rt(iron) });
    g.bar('metal_rust', [x, 0, -0.3], [x, 0.43, -0.2], 0.028, 0.028, { seg: 4, color: rt(iron) }); g.bar('metal_rust', [x, 0.4, -0.2], [x, 0.9, -0.34], 0.026, 0.022, { seg: 4, color: rt(iron) });
    sweep(g, 'metal_rust', [[x, 0.42, 0.24], [x, 0.62, 0.27], [x, 0.66, 0.15], [x, 0.64, -0.26]], 0.018, { seg: 4, color: rt(iron) });                 // armrest
    g.box('metal_rust', x - 0.07, 0, 0.16, x + 0.07, 0.012, 0.3, { skip: 'y', color: RUSTC });
  }
  for (const z of [-0.14, -0.02, 0.1, 0.22]) slat(g, R, lod, 'street_peel', -0.94, 0.435, z - 0.045, 0.94, 0.47, z + 0.045, wood, { under, bareMat: 'planks', bare: 0.3, step: 0.7, skip: lod ? 'y' : '' });
  g.push(M.mul(M.translate(0, 0.43, -0.2), M.rotX(-0.27)));
  for (const y of lod ? [0.2, 0.42] : [0.14, 0.4]) slat(g, R, lod, 'street_peel', -0.94, y, -0.005, 0.94, y + (lod ? 0.12 : 0.085), 0.03, wood, { under, bareMat: 'planks', step: 0.7 });
  if (!lod) slat(g, R, 0, 'street_peel', -0.94, 0.27, -0.005, 0.3, 0.355, 0.03, wood, { under, bareMat: 'planks', step: 0.6 });                                                // the middle board is broken off
  g.pop();
});
// Home-made courtyard bench: two grey boards on pipe legs set in the ground, slightly askew.
S('bench_plank', { lods: 2, size: [1.9, 0.5, 0.4], collide: [0.9, 0.2] }, (g, lod, R) => {
  g.push(M.rotZ(0.02));
  for (const x of [-0.65, 0.62]) { if (lod) g.box('metal_paint', x - 0.03, 0, -0.03, x + 0.03, 0.42, 0.03, { color: hex(0x5a4a40), only: 'zZ' }); else { for (const z of [-0.11, 0.11]) g.cyl('metal_rust', x, z, -0.02, 0.43, 0.024, 0.024, { seg: 5, color: [0.9, 0.75, 0.65] }); g.box('metal_rust', x - 0.025, 0.415, -0.16, x + 0.025, 0.44, 0.16, { color: [0.9, 0.75, 0.65] }); } }
  slat(g, R, lod, 'planks', -0.92, 0.44, -0.185, 0.9, 0.485, -0.01, [1.5, 1.45, 1.35], { under: [1.2, 1.3, 1.45], bare: 0.3, step: 0.6 });
  slat(g, R, lod, 'planks', -0.88, 0.44, 0.01, 0.95, 0.48, 0.18, [1.25, 1.2, 1.1], { under: [1.2, 1.3, 1.45], bare: 0.3, step: 0.7 });
  g.pop();
});
// Tilting litter bin: steel drum hung on pivots between two posts.
S('bin_tilt', { lods: 2, size: [0.65, 0.95, 0.45], collide: [0.3] }, (g, lod, R) => {
  const col = hex(0x3d6f56), seg = lod ? 6 : 10;
  for (const x of [-0.27, 0.27]) { if (lod) g.cyl('metal_paint', x, 0, 0, 0.9, 0.02, 0.02, { seg: 3, color: col }); else { ptube(g, R, 0, [x, 0, 0], [x, 0.9, 0], 0.02, col, { seg: 5, step: 0.45 }); rustFoot(g, R, x, 0, 0, 0.02, 0.2, 5); g.cyl('metal_paint', x, 0, 0.9, 0.91, 0.022, 0.0, { seg: 5, color: col }); } }
  g.push(M.mul(M.translate(0, 0.6, 0), M.rotX(0.14)));
  g.cyl('metal_rust', 0, 0, -0.33, 0.25, 0.165, 0.2, { seg, caps: 'b', color: rt(col) });
  if (!lod) {
    g.cyl('metal_rust', 0, 0, 0.23, 0.26, 0.208, 0.208, { seg, color: rt(sc(col, 0.8)) }); g.cyl('street_iron', 0, 0, -0.3, 0.25, 0.16, 0.195, { seg, color: [0.12, 0.1, 0.09] });
    g.cyl('earth', 0, 0, 0.0, 0.05, 0.17, 0.17, { seg, caps: 't', color: [0.5, 0.45, 0.4] }); g.box('frame', -0.06, 0.03, -0.03, 0.05, 0.11, 0.05, { color: [0.8, 0.78, 0.7] }); g.box('plastic', 0.02, 0.04, -0.1, 0.1, 0.09, -0.04, { color: hex(0x3a6fb8) });
    g.bar('steel', [-0.27, 0.0, 0], [-0.19, 0.0, 0], 0.014, 0.014, { seg: 4 }); g.bar('steel', [0.19, 0.0, 0], [0.27, 0.0, 0], 0.014, 0.014, { seg: 4 });
  } else g.cyl('metal_dark', 0, 0, 0.2, 0.21, 0.19, 0.19, { seg, caps: 't' });
  g.pop();
});
// Three hooded recycling bins (yellow, green, red), 0.5 x 0.5 x 0.9 m each, on a common frame.
S('bins_recycle', { lods: 2, size: [1.75, 1.0, 0.55], collide: [0.85, 0.28] }, (g, lod, R) => {
  const cols = [0xd8b020, 0x3f9550, 0xb8382c].map(hex);
  if (!lod) { g.box('metal_rust', -0.84, 0.08, -0.24, 0.84, 0.11, 0.24, { color: [0.6, 0.55, 0.5], skip: 'y' }); for (const x of [-0.8, 0, 0.8]) for (const z of [-0.2, 0.2]) g.box('metal_rust', x - 0.02, 0, z - 0.02, x + 0.02, 0.08, z + 0.02, { skip: 'yY', color: RUSTC }); }
  cols.forEach((c, i) => {
    const x = (i - 1) * 0.57;
    if (lod) { taper(g, 'metal_paint', 0.24, 0.23, 0.26, 0.25, 0.1, 0.92, { color: c, cx: x }); return; }
    taper(g, 'metal_rust', 0.235, 0.225, 0.255, 0.245, 0.11, 0.62, { color: rt(c), cx: x, top: false });
    taper(g, 'metal_rust', 0.265, 0.255, 0.2, 0.19, 0.62, 0.93, { color: rt(sc(c, 0.9)), cx: x });                                                       // hood
    g.push(M.mul(M.translate(x, 0.66, 0.253), M.rotX(-0.207))); patch(g, -0.15, 0.03, 0.15, 0.17, 0.004, [0.02, 0.02, 0.02], 'frame'); g.pop();     // flap opening
    g.box('frame', x - 0.12, 0.3, 0.238, x + 0.12, 0.48, 0.242, { only: 'Z', color: [0.85, 0.84, 0.8] });                                                // label
    g.box('metal_paint', x - 0.27, 0.6, -0.26, x + 0.27, 0.63, 0.26, { color: sc(c, 0.6), skip: 'yY' });
  });
});
// Wheeled steel rubbish container, about 1.2 x 0.9 x 1.2 m: tapered body, half-round lid with one flap gone.
function container(g, lod, R, col, open = true) {
  if (lod === 2) { g.box('metal_paint', -0.6, 0.15, -0.45, 0.6, 1.15, 0.45, { color: col, skip: 'y' }); return; }
  taper(g, lod ? 'metal_paint' : 'metal_rust', 0.5, 0.36, 0.6, 0.44, 0.16, 1.0, { color: lod ? col : rt(col), top: false });
  const lid = (x0, x1, c) => { const n = lod ? 2 : 4, p = arc([0, 1.0, 0], [0, 0, 0.44], [0, 0.2, 0], 0, Math.PI, n); for (let i = 0; i < n; i++) g.quad('street_iron', [x0, p[i][1], p[i][2]], [x1, p[i][1], p[i][2]], [x1, p[i + 1][1], p[i + 1][2]], [x0, p[i + 1][1], p[i + 1][2]], { color: c });
    for (const x of [x0, x1]) for (let i = 1; i < n; i++) g.tri('street_iron', [x, 1.0, 0.44], [x, p[i][1], p[i][2]], [x, p[i + 1][1], p[i + 1][2]], { color: c }); };
  lid(-0.6, open ? 0 : 0.6, sc(col, 0.75));
  if (lod) { if (open) g.box('metal_dark', 0, 0.99, -0.44, 0.6, 1.0, 0.44, { only: 'Y' }); return; }
  g.box('metal_rust', -0.5, 0.16, -0.36, 0.5, 0.17, 0.36, { only: 'y', color: RUSTC });
  for (const [x0, z0, x1, z1] of [[-0.63, 0.42, 0.63, 0.47], [-0.63, -0.47, 0.63, -0.42], [-0.63, -0.42, -0.58, 0.42], [0.58, -0.42, 0.63, 0.42]]) g.box('metal_rust', x0, 0.97, z0, x1, 1.02, z1, { color: rt(sc(col, 0.8)), skip: 'y' });   // rim
  if (open) { g.quad('street_iron', [0, 0.25, -0.38], [0.52, 0.25, -0.38], [0.6, 1.0, -0.43], [0, 1.0, -0.43], { color: [0.1, 0.09, 0.08] }); g.quad('street_iron', [0.51, 0.25, -0.37], [0.51, 0.25, 0.37], [0.59, 1.0, 0.43], [0.59, 1.0, -0.43], { color: [0.12, 0.1, 0.09] });
    g.box('earth', 0, 0.78, -0.42, 0.57, 0.8, 0.42, { only: 'Y', color: [0.35, 0.33, 0.3] }); g.box('plastic', 0.1, 0.78, -0.2, 0.42, 0.98, 0.15, { color: [0.03, 0.03, 0.035], skip: 'y' }); g.box('plastic', 0.2, 0.78, 0.18, 0.5, 0.92, 0.38, { color: hex(0x7a90b0), skip: 'y' }); }
  for (const s of [-1, 1]) { g.bar('steel', [s * 0.6, 0.85, 0], [s * 0.7, 0.85, 0], 0.025, 0.025, { seg: 5 }); g.box('metal_rust', s * 0.55 - 0.04, 0.5, 0.3, s * 0.55 + 0.04, 0.53, 0.42, { color: RUSTC }); }
  for (const x of [-0.42, 0.42]) for (const z of [-0.3, 0.3]) { sweep(g, 'rubber', [[x - 0.025, 0.07, z], [x + 0.025, 0.07, z]], 0.07, { seg: 6, caps: 'se' }); g.box('metal_dark', x - 0.035, 0.07, z - 0.015, x + 0.035, 0.17, z + 0.015, { skip: 'yY' }); }
  g.box('frame', -0.3, 0.5, 0.404, 0.05, 0.72, 0.408, { only: 'Z', color: [0.82, 0.8, 0.74] });                                                         // stencilled number panel
}
S('container', { size: [1.4, 1.2, 0.95], collide: [0.65, 0.47] }, (g, lod, R) => container(g, lod, R, hex(0x2f6b4a)));
// Rubbish point: three-sided sheet enclosure 6 x 3 m on a concrete pad, lean-to roof, four containers and spilled bags. Open to +z.
S('rubbish_point', { size: [6.2, 2.6, 3.2], collide: [3.1, 1.6] }, (g, lod, R) => {
  const wall = hex(0x4a6f5c), cc = [0x2f6b4a, 0x35608a, 0x2f6b4a, 0x6a6f74].map(hex);
  if (lod === 2) { g.box('frame', -3, 0, -1.5, 3, 2.0, 1.4, { color: sc(wall, 0.8), skip: 'yYZ' }); g.quad('frame', [-3.2, 2.2, 1.6], [3.2, 2.2, 1.6], [3.2, 2.5, -1.6], [-3.2, 2.5, -1.6], { color: [0.1, 0.11, 0.1] }); g.box('metal_paint', -2.7, 0.1, -1.1, 2.7, 1.1, -0.2, { color: cc[0], skip: 'y' }); return; }
  g.box('concrete_cracked', -3.1, 0, -1.6, 3.1, 0.07, 1.6, { skip: 'y' });
  const panels = [[-3, -1.5, -1, -1.5], [-1, -1.5, 1, -1.5], [1, -1.5, 3, -1.5], [-3, 1.4, -3, -1.5], [3, -1.5, 3, 1.4]];
  for (const [x0, z0, x1, z1] of panels) {
    const c = lod ? wall : jit(R, wall, 0.12), q = (y0, y1, m, col) => { g.quad(m, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], { color: col }); g.quad(m, [x1, y0, z1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z1], { color: col }); };
    q(lod ? 0.07 : 0.4, 2.0, 'metal_corrugated', lod ? [0.8, 1.9, 1.3] : jit(R, [0.8, 1.85, 1.3], 0.08)); if (!lod) q(0.12, 0.4, 'metal_rust', RUSTC);
  }
  for (const [x, z] of [[-3, -1.5], [-1, -1.5], [1, -1.5], [3, -1.5], [-3, 1.4], [3, 1.4]]) g.box('metal_paint', x - 0.04, 0.07, z - 0.04, x + 0.04, z > 0 ? 2.2 : 2.5, z + 0.04, { color: sc(wall, 0.6), skip: 'y' });
  g.quad('metal_corrugated', [-3.25, 2.2, 1.65], [3.25, 2.2, 1.65], [3.25, 2.52, -1.7], [-3.25, 2.52, -1.7], { color: [0.9, 0.88, 0.85] }); g.quad('metal_corrugated', [3.25, 2.19, 1.65], [-3.25, 2.19, 1.65], [-3.25, 2.51, -1.7], [3.25, 2.51, -1.7], { color: [0.5, 0.5, 0.5] });
  const xs = [-2.15, -0.75, 0.68, 2.1];
  xs.forEach((x, i) => { g.push(M.mul(M.translate(x, 0.07, -0.75 + (i % 2) * 0.12), M.rotY([0.05, -0.08, 0.03, 0.12][i]))); container(g, lod, R, cc[i], i !== 2); g.pop(); });
  if (lod) return;
  for (const y of [0.45, 1.95]) { g.box('metal_paint', -3, y, -1.53, 3, y + 0.04, -1.49, { color: sc(wall, 0.6), skip: 'xX' }); for (const x of [-3, 3]) g.box('metal_paint', x - 0.02, y, -1.5, x + 0.02, y + 0.04, 1.4, { color: sc(wall, 0.6), skip: 'zZ' }); }
  for (const x of [-3, 3]) g.bar('metal_paint', [x, 2.5, -1.5], [x, 2.2, 1.4], 0.025, 0.025, { seg: 4, color: sc(wall, 0.6) });
  for (const [x, z, s, c] of [[1.45, 0.5, 0.26, [0.03, 0.03, 0.035]], [1.85, 0.75, 0.2, hex(0x5a7ab0)], [1.2, 0.85, 0.22, [0.03, 0.03, 0.035]], [-2.6, 0.4, 0.24, [0.85, 0.85, 0.8]]]) g.lathe('plastic', x, z, [[s * 0.8, 0.07], [s, 0.07 + s * 0.35], [s * 0.92, 0.07 + s * 0.8], [s * 0.5, 0.07 + s * 1.2], [s * 0.14, 0.07 + s * 1.35], [s * 0.2, 0.07 + s * 1.55]], { seg: 6, color: c });   // rubbish bags
  g.box('planks', -1.6, 0.07, 0.6, -1.0, 0.36, 1.05, { color: [1.6, 1.3, 0.9], skip: 'y' });                                                              // cardboard box
  g.box('frame', -0.6, 1.3, -1.488, 0.6, 1.75, -1.484, { only: 'Z', color: [0.85, 0.85, 0.8] }); patch(g, -0.5, 1.6, 0.5, 1.68, -1.48, hex(0x2f6b4a), 'frame'); patch(g, -0.4, 1.42, 0.3, 1.48, -1.48, [0.3, 0.3, 0.3], 'frame');
});
// Concrete jersey barrier, 3 m x 0.8 m, yellow panel with black chevrons on both faces, lifting loops.
S('barrier_jersey', { size: [3.0, 0.82, 0.6], collide: [1.5, 0.3] }, (g, lod, R) => {
  const P = [[0.3, 0], [0.3, 0.08], [0.165, 0.3], [0.075, 0.8], [-0.075, 0.8], [-0.165, 0.3], [-0.3, 0.08], [-0.3, 0]], cc = [1.15, 1.12, 1.05];
  if (lod === 2) { g.box('concrete', -1.5, 0, -0.22, 1.5, 0.8, 0.22, { color: cc, skip: 'y' }); return; }
  const xs = lod ? [-1.5, 1.5] : [-1.5, -0.55, 0.5, 1.5];
  for (let k = 0; k < xs.length - 1; k++) for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1]; g.quad('concrete', [xs[k], a[1], a[0]], [xs[k + 1], a[1], a[0]], [xs[k + 1], b[1], b[0]], [xs[k], b[1], b[0]], { color: lod ? cc : jit(R, cc, 0.05) }); }
  for (const s of [-1, 1]) for (let i = 1; i < P.length - 2; i++) { const a = [s * 1.5, P[0][1], P[0][0]], b = [s * 1.5, P[i][1], P[i][0]], c = [s * 1.5, P[i + 1][1], P[i + 1][0]]; if (s > 0) g.tri('concrete', a, c, b, { color: cc }); else g.tri('concrete', a, b, c, { color: cc }); }
  for (const s of [0, Math.PI]) {
    g.push(M.mul(M.rotY(s), M.mul(M.translate(0, 0.3, 0.165), M.rotX(-0.178))));
    patch(g, -1.3, 0.05, 1.3, 0.45, 0.004, hex(0xd8a818), 'street_peel');
    if (!lod) for (let i = 0; i < 6; i++) { const x = -1.2 + i * 0.44; stroke(g, x, 0.05, x + 0.2, 0.25, 0.11, 0.007, [0.05, 0.05, 0.05], 'frame'); stroke(g, x + 0.2, 0.25, x, 0.45, 0.11, 0.007, [0.05, 0.05, 0.05], 'frame'); }
    g.pop();
  }
  if (lod) return;
  for (const x of [-0.9, 0.9]) { sweep(g, 'metal_rust', [[x - 0.09, 0.79, 0], [x - 0.06, 0.88, 0], [x + 0.06, 0.88, 0], [x + 0.09, 0.79, 0]], 0.011, { seg: 3, color: RUSTC }); for (const z of [0.301, -0.301]) g.box('metal_dark', x - 0.14, 0, Math.min(z, z * 0.99), x + 0.14, 0.07, Math.max(z, z * 0.99), { only: z > 0 ? 'Z' : 'z' }); }
}, { splash: 0.4, splashH: 0.35 });

// The quarantine line around the sealed city (placed by public/src/landmarks.js along world/meta.json "boundary").
// Precast concrete T-wall, 3 m: an inverted-T foot buried 0.25 m, a 3 m panel tapering toward the top, a faded red band on both
// faces, lifting loops, and razor wire coiled along the top. Tiles along +x (step 3), centred on the origin.
const QW = 1.5;
S('quarantine_wall', { step: 3.0, size: [3.0, 3.6, 1.2], collide: [1.5, 0.2] }, (g, lod, R) => {
  const c = [1.06, 1.04, 0.99], foot = 0.45, top = 3.25, t0 = 0.17, t1 = 0.11;
  if (lod === 2) { g.box('concrete', -QW, -0.25, -t0, QW, top, t0, { color: c, skip: 'y' }); return; }
  g.box('concrete', -QW, -0.25, -0.6, QW, foot - 0.25, 0.6, { color: sc(c, 0.9), skip: 'y' + (lod ? 'xX' : '') });       // the foot
  const yb = foot - 0.25;                                                                 // faces (corners counter-clockwise seen from outside)
  g.quad('concrete', [-QW, yb, t0], [QW, yb, t0], [QW, top, t1], [-QW, top, t1], { color: lod ? c : jit(R, c, 0.05) });
  g.quad('concrete', [QW, yb, -t0], [-QW, yb, -t0], [-QW, top, -t1], [QW, top, -t1], { color: lod ? c : jit(R, c, 0.05) });
  g.quad('concrete', [-QW, top, t1], [QW, top, t1], [QW, top, -t1], [-QW, top, -t1], { color: c });                       // top edge
  if (!lod) { g.quad('concrete', [-QW, yb, -t0], [-QW, yb, t0], [-QW, top, t1], [-QW, top, -t1], { color: sc(c, 0.85) }); g.quad('concrete', [QW, yb, t0], [QW, yb, -t0], [QW, top, -t1], [QW, top, t1], { color: sc(c, 0.85) }); }
  for (const s of [0, Math.PI]) { g.push(M.rotY(s)); patch(g, -QW + 0.02, 2.2, QW - 0.02, 2.45, 0.129 + 0.003, [0.62, 0.2, 0.16], 'street_peel'); g.pop(); }
  if (lod) { for (let i = 0; i < 4; i++) { const x0 = -QW + i * 0.75; rib(g, [x0, top + 0.05, 0], [x0 + 0.375, top + 0.45, 0], 0.05, GALV); rib(g, [x0 + 0.375, top + 0.45, 0], [x0 + 0.75, top + 0.05, 0], 0.05, GALV); } return; }
  for (const x of [-0.8, 0.8]) sweep(g, 'metal_rust', [[x - 0.12, top, 0], [x - 0.08, top + 0.14, 0], [x + 0.08, top + 0.14, 0], [x + 0.12, top, 0]], 0.014, { seg: 3, color: RUSTC });
  const N = 60, r = 0.21, turns = 7, pts = [];                                         // razor wire: a loose helix resting on the edge
  for (let i = 0; i <= N; i++) { const a = i / N * turns * TAU; pts.push([-QW + 3 * i / N, top + 0.2 + r * Math.sin(a), r * Math.cos(a) * 1.15]); }
  sweep(g, 'street_iron', pts, 0.006, { seg: 3, color: GALV });
  for (const x of [-1.1, 0, 1.1]) g.bar('metal_rust', [x, top, 0], [x, top + 0.42, 0], 0.012, 0.012, { seg: 3, color: RUSTC });   // stakes holding the coil
}, { amt: 0.3, splash: 0.4, splashH: 0.7 });
// Floodlight mast of the quarantine line, 8 m: lattice-free steel tube on a concrete footing, two dark lamp boxes facing out.
S('quarantine_mast', { size: [0.8, 8.4, 0.8], collide: [0.2] }, (g, lod, R) => {
  if (lod === 2) { g.cyl('metal_paint', 0, 0, 0, 8.2, 0.12, 0.08, { seg: 4, color: DARK }); return; }   // x, z, y0, y1
  g.box('concrete', -0.3, -0.2, -0.3, 0.3, 0.25, 0.3, { color: [1, 0.98, 0.93], skip: 'y' });
  g.cyl('metal_paint', 0, 0, 0.25, 8.0, 0.11, 0.07, { seg: lod ? 5 : 8, color: DARK });
  for (const x of [-0.24, 0.24]) {
    g.box('metal_paint', x - 0.17, 7.85, 0.02, x + 0.17, 8.15, 0.3, { color: hex(0x2b2d2f) });
    if (!lod) g.box('glass', x - 0.14, 7.88, 0.301, x + 0.14, 8.12, 0.302, { only: 'Z', color: [0.55, 0.55, 0.5] });
  }
  if (!lod) { g.bar('metal_paint', [-0.4, 7.82, 0], [0.4, 7.82, 0], 0.03, 0.03, { seg: 4, color: DARK }); rustFoot(g, R, 0, 0, 0.25, 0.12, 0.5); }
});
// Painted concrete hemisphere bollard, 0.4 m across, paint flaking.
S('bollard_dome', { lods: 2, size: [0.42, 0.22, 0.42], collide: [0.2] }, (g, lod) => {
  if (lod) { g.lathe('plaster', 0, 0, [[0.2, 0], [0.17, 0.11], [0.0, 0.21]], { seg: 5, color: [1.5, 1.45, 1.3] }); return; }
  g.lathe('plaster', 0, 0, [[0.205, 0], [0.2, 0.04], [0.18, 0.1], [0.135, 0.16]], { seg: 10, color: [1.6, 1.55, 1.4] }); g.lathe('concrete', 0, 0, [[0.135, 0.16], [0.07, 0.198], [0.0, 0.21]], { seg: 10, color: [1.1, 1.05, 0.95] });   // paint worn through on top
}, { splash: 0.12, splashH: 0.1 });
// Old tyre half sunk into the ground on edge, painted (yard borders, playground edges).
S('tyre', { lods: 2, size: [0.75, 0.38, 0.22], collide: [0.36, 0.1] }, (g, lod) => {
  sweep(g, 'street_peel', arc([0, -0.02, 0], [0.27, 0, 0], [0, 0.27, 0], -0.08, Math.PI + 0.08, lod ? 4 : 9), 0.1, { seg: lod ? 4 : 7, up: [0, 0, 1], flat: 0.92, color: [0.55, 0.8, 1.25] });
  if (!lod) sweep(g, 'rubber', arc([0, -0.02, 0], [0.175, 0, 0], [0, 0.175, 0], -0.1, Math.PI + 0.1, 7), 0.03, { seg: 4, up: [0, 0, 1], flat: 2.2 });
}, { splash: 0.4, splashH: 0.2 });
// Steel post with a sagging chain to the next post (in front of shops). Tiles every 2 m; the post stands at the -x end.
function chainPost(g, lod, R, x) {
  const col = hex(0x23252a);
  if (lod) { g.cyl('metal_paint', x, 0, 0, 0.78, 0.035, 0.035, { seg: 3, color: col }); return; }
  ptube(g, R, 0, [x, 0, 0], [x, 0.72, 0], 0.032, col, { seg: 6, step: 0.36, under: hex(0xc8a020) }); rustFoot(g, R, x, 0, 0, 0.032, 0.18); g.lathe('metal_paint', x, 0, [[0.02, 0.72], [0.05, 0.76], [0.045, 0.81], [0.0, 0.84]], { seg: 6, color: col });
}
S('post_chain', { lods: 2, size: [2.0, 0.85, 0.1], step: 2, endPost: 'street_post_chain_end', collide: [1.0, 0.05] }, (g, lod, R) => {
  chainPost(g, lod, R, -1);
  const n = lod ? 3 : 10, pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [-1 + 2 * t, 0.66 - 0.26 * 4 * t * (1 - t), 0]; });
  sweep(g, 'metal_rust', pts, pts.map((_, i) => (lod ? 0.014 : i % 2 ? 0.017 : 0.008)), { seg: 3, color: [0.4, 0.36, 0.33] });
});
S('post_chain_end', { lods: 2, size: [0.1, 0.85, 0.1], collide: [0.05] }, (g, lod, R) => chainPost(g, lod, R, 0));

// ----------------------------------------------------------------------------------------------------------------- kiosks
// Kiosk shell: w x d x h sheet-metal box on a steel skid, flaking paint, rust along the bottom; the front (+z) wall has
// openings [[x0, x1, y0, y1], ...] with reveals, their inside closed by a dark back. o.over = roof overhang at the front.
function kioskShell(g, lod, R, o) {
  const { w, d, h, wc, trim } = o, hw = w / 2, hd = d / 2, rev = o.rev ?? 0.32;
  if (lod === 2) { g.box('frame', -hw, 0, -hd, hw, h + 0.07, hd, { color: sc(wc, 0.55), skip: 'y' }); return; }
  const wm = lod ? 'frame' : 'plaster', wl = lod ? sc(wc, 0.55) : wc; g.box(wm, -hw, 0.14, -hd, hw, h, hd, { skip: 'Zy', color: wl });
  g.push(M.translate(0, 0, hd)); wall(g, wm, -hw, hw, 0.14, h, lod ? [] : o.open, { rev, color: wl }); g.pop();
  g.box('metal_paint', -hw - 0.08, h, -hd - 0.08, hw + 0.08, h + 0.07, hd + 0.08 + (o.over || 0), { color: trim, skip: lod ? 'y' : '' });
  if (lod) { for (const [a, b, c, e] of o.open) g.box('metal_dark', a, c, hd, b, e, hd + 0.005, { only: 'Z' }); return; }
  for (const [a, b, c, e] of o.open) g.box('frame', a, c, hd - rev - 0.01, b, e, hd - rev, { only: 'Z', color: [0.2, 0.17, 0.14] });
  g.box('metal_rust', -hw + 0.05, 0, -hd + 0.05, hw - 0.05, 0.14, hd - 0.05, { skip: 'yY', color: [0.5, 0.45, 0.4] });
  for (const x of [-hw, hw]) for (const z of [-hd, hd]) g.box('metal_paint', x - 0.03, 0.14, z - 0.03, x + 0.03, h, z + 0.03, { color: trim, skip: 'yY' });
  g.box('metal_rust', -hw - 0.004, 0.14, -hd - 0.004, hw + 0.004, 0.3, hd + 0.004, { skip: 'yY', color: sc(wc, 0.8) });
  for (const x of [-hw + 0.25, hw - 0.25]) g.box('concrete', x - 0.15, 0, -hd + 0.1, x + 0.15, 0.06, hd - 0.1, { skip: 'y' });
  // rust blooms and flaked paint on the four walls
  const faces = [[0, hd, 0, w], [Math.PI / 2, hw, 0, d], [Math.PI, hd, 0, w], [-Math.PI / 2, hw, 0, d]];
  for (const [ry, off, , len] of faces) { g.push(M.mul(M.rotY(ry), M.translate(0, 0, off + 0.003))); for (let i = 0; i < 3; i++) { const x = R.range(-len / 2 + 0.15, len / 2 - 0.15), low = R.chance(0.6); blotch(g, R, 'metal_rust', x, low ? R.range(0.3, 0.45) : R.range(h - 0.4, h - 0.1), 0, R.range(0.06, 0.16), R.range(0.05, 0.12), low ? sc(wc, 0.8) : sc(wc, 0.7), 8); } g.pop(); }
}
// door leaf on the -x wall, with handle and a concrete step
function kioskDoor(g, hw, z0, z1, col) {
  g.box('metal_paint', -hw - 0.025, 0.16, z0, -hw, 2.08, z1, { color: col, skip: 'X' }); g.box('metal_paint', -hw - 0.035, 0.16, z0 - 0.04, -hw, 2.12, z0, { color: sc(col, 0.6), skip: 'X' }); g.box('metal_paint', -hw - 0.035, 0.16, z1, -hw, 2.12, z1 + 0.04, { color: sc(col, 0.6), skip: 'X' });
  g.box('steel', -hw - 0.07, 1.05, z1 - 0.14, -hw - 0.025, 1.2, z1 - 0.1); g.box('concrete', -hw - 0.45, 0, z0 - 0.05, -hw, 0.14, z1 + 0.05, { skip: 'yX' });
}
// striped fabric awning over x0..x1 from the wall at (yw, zw) down to (yf, zf), with a hanging valance
function awning(g, lod, x0, x1, yw, zw, yf, zf, ca, cb) {
  const n = lod ? 1 : Math.round((x1 - x0) / 0.3);
  for (let i = 0; i < n; i++) { const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n, c = lod ? sc(ca, 0.9) : i % 2 ? cb : ca; g.quad('cloth', [a, yf, zf], [b, yf, zf], [b, yw, zw], [a, yw, zw], { color: c }); if (!lod) g.quad('cloth', [a, yf - 0.13, zf + 0.01], [b, yf - 0.13, zf + 0.01], [b, yf, zf], [a, yf, zf], { color: sc(c, 0.9) }); }
  if (lod) return;
  for (const x of [x0, x1]) { g.bar('metal_paint', [x, yf, zf], [x, yw, zw], 0.012, 0.012, { seg: 3, color: DARK }); g.bar('metal_paint', [x, yf, zf], [x, yw - 0.55, zw], 0.012, 0.012, { seg: 3, color: DARK }); }
  g.bar('metal_paint', [x0, yf, zf], [x1, yf, zf], 0.012, 0.012, { seg: 3, color: DARK });
}
const BREAD = hex(0xc98a3a);
// Bread kiosk (NON), 2.6 x 2.2 x 2.6 m: cream box, open serving window with loaves on shelves, striped awning.
S('kiosk_bread', { size: [3.0, 2.7, 3.2], collide: [1.3, 1.1], doors: [[-1.3, -0.1, -Math.PI / 2, 0.8]] }, (g, lod, R) => {
  const wc = sc(hex(0xe9dcb8), 1.7), trim = hex(0x8a3a2c), hw = 1.3, hd = 1.1, h = 2.55;
  kioskShell(g, lod, R, { w: 2.6, d: 2.2, h, wc, trim, open: [[-0.95, 0.95, 0.95, 2.0]] });
  awning(g, lod, -1.2, 1.2, 2.04, hd + 0.02, 1.78, hd + 0.95, hex(0xb8382c), hex(0xe8e0cc));
  signQ(g, 'NON', -0.9, 2.08, 0.9, 2.53, hd + (lod ? 0.01 : 0.045));
  if (lod) return;
  g.box('metal_paint', -0.94, 2.06, hd, 0.94, 2.55, hd + 0.04, { color: trim, skip: 'zZ' });
  g.box('steel', -1.0, 0.93, hd - 0.05, 1.0, 0.96, hd + 0.24); for (const x of [-0.85, 0.85]) g.bar('metal_paint', [x, 0.93, hd + 0.2], [x, 0.7, hd], 0.012, 0.012, { seg: 3, color: DARK });
  g.box('street_glass', 0.2, 0.97, hd - 0.07, 0.95, 2.0, hd - 0.069, { only: 'Z' }); for (const x of [0.2, -0.95, 0.91]) g.box('frame', x, 0.96, hd - 0.08, x + 0.04, 2.0, hd - 0.04, { color: [0.85, 0.85, 0.82], skip: 'yY' });
  for (const y of [1.28, 1.6]) g.box('planks', -0.93, y, hd - 0.31, 0.18, y + 0.025, hd - 0.1, { color: [1.6, 1.4, 1.1], skip: 'zxX' });
  for (const [x, y, z] of [[-0.75, 0.96, 0.2], [-0.75, 1.0, 0.2], [-0.74, 1.04, 0.2], [-0.45, 0.96, 0.21], [-0.45, 1.0, 0.2], [-0.78, 1.305, 0.2], [-0.5, 1.305, 0.21], [-0.22, 1.305, 0.2], [0.04, 1.305, 0.2], [-0.7, 1.625, 0.2], [-0.4, 1.625, 0.21], [-0.05, 1.625, 0.2]]) g.cyl('frame', x, hd - z, y, y + 0.04, 0.125, 0.085, { seg: 6, caps: 't', color: jit(R, BREAD, 0.15) });
  kioskDoor(g, hw, -0.5, 0.3, sc(wc, 0.45));
  g.push(M.mul(M.translate(hw, 0, hd), M.rotY(Math.PI / 2))); acUnit(g, R, 0.9, 1.75, 0, 0); g.box('frame', 0.2, 1.1, 0.002, 0.65, 1.7, 0.005, { only: 'Z', color: [0.86, 0.84, 0.78] }); g.pop();
  g.box('frame', -1.22, 1.15, hd + 0.002, -1.02, 1.6, hd + 0.005, { only: 'Z', color: [0.88, 0.86, 0.8] });                                                 // price list
  g.cyl('metal_paint', 0.8, -0.6, h + 0.07, h + 0.3, 0.06, 0.06, { seg: 6, color: GALV }); g.cyl('metal_paint', 0.8, -0.6, h + 0.3, h + 0.36, 0.11, 0.02, { seg: 6, color: GALV });
  sweep(g, 'rubber', [[-1.2, h + 0.05, -1.0], [-1.25, h + 0.6, -1.3], [-1.3, h + 1.0, -2.2]], 0.012, { seg: 3 });
});
// Drinks / phone top-up kiosk, 3.2 x 2.4 x 2.7 m: white with blue trim, serving hatch, display half shuttered, a drinks fridge outside.
S('kiosk_drinks', { size: [4.0, 2.8, 3.3], collide: [1.95, 1.2, 0.3, 0], doors: [[-1.6, -0.1, -Math.PI / 2, 0.8]] }, (g, lod, R) => {
  const wc = sc(hex(0xe2e6e6), 1.65), trim = hex(0x2a5a9a), hw = 1.6, hd = 1.2, h = 2.65;
  kioskShell(g, lod, R, { w: 3.2, d: 2.4, h, wc, trim, open: [[-1.4, -0.35, 0.95, 2.05], [-0.15, 1.4, 0.95, 2.05]], over: 0.75 });
  signQ(g, 'TELEFON', -1.0, 2.13, 1.0, 2.63, hd + (lod ? 0.01 : 0.045));
  g.box('metal_paint', hw + 0.08, 0.04, hd - 0.62, hw + 0.7, 1.95, hd, { color: hex(0xa8281e), skip: lod ? 'y' : '' });                                         // fridge
  if (lod === 2) return;
  g.box('street_glass', hw + 0.13, 0.25, hd, hw + 0.65, 1.6, hd + 0.012, { only: 'Z' });
  if (lod) { g.box('metal_shutter', -0.15, 1.5, hd, 1.4, 2.05, hd + 0.01, { only: 'Z', color: [0.9, 0.95, 1.1] }); return; }
  g.box('metal_paint', -1.02, 2.11, hd, 1.02, 2.65, hd + 0.04, { color: trim, skip: 'zZ' });
  g.box('metal_shutter', -0.15, 1.52, hd - 0.06, 1.4, 2.05, hd - 0.04, { only: 'Z', color: [0.9, 0.95, 1.1] }); g.box('metal_paint', -0.15, 1.49, hd - 0.07, 1.4, 1.53, hd - 0.03, { color: DARK, skip: 'xX' });
  g.box('steel', -1.45, 0.93, hd - 0.05, 1.45, 0.96, hd + 0.2);
  const goods = [0xc23a2e, 0xe0b82a, 0x3f9a55, 0x2f6fb8, 0xe8e4d8, 0xd9742a, 0x7a4a9a].map(hex);
  for (const [y, n, hh] of [[0.96, 9, 0.24], [1.26, 10, 0.2]]) { g.box('frame', -0.14, y + 0.28, hd - 0.31, 1.39, y + 0.3, hd - 0.12, { color: [0.8, 0.8, 0.78], skip: 'zxX' }); for (let i = 0; i < n; i++) { const x = -0.06 + 1.42 * i / n, y0 = y + (y > 1 ? 0.04 : 0), bh = hh * R.range(0.75, 1), r = 0.045, c = R.pick(goods); g.lathe('plastic', x, hd - 0.2, [[r, y0], [r, y0 + bh * 0.62], [r * 0.4, y0 + bh * 0.85], [r * 0.4, y0 + bh]], { seg: 5, color: c }); g.cyl('plastic', x, hd - 0.2, y0 + bh * 0.2, y0 + bh * 0.45, r + 0.002, r + 0.002, { seg: 5, color: [0.85, 0.85, 0.8] }); } }
  for (let i = 0; i < 6; i++) { const x = -1.3 + i * 0.165, c = R.pick(goods); g.lathe('plastic', x, hd - 0.24, [[0.055, 1.44], [0.055, 1.66], [0.022, 1.74], [0.022, 1.8]], { seg: 5, color: c }); g.cyl('plastic', x, hd - 0.24, 1.5, 1.6, 0.057, 0.057, { seg: 5, color: [0.85, 0.85, 0.8] }); }        // cards hung inside the hatch
  g.box('frame', -1.39, 1.42, hd - 0.31, -0.36, 1.44, hd - 0.2, { color: [0.8, 0.8, 0.78], skip: 'zxX' });
  for (const x of [-1.5, 1.5]) g.bar('metal_paint', [x, h, hd + 0.8], [x, 2.2, hd], 0.014, 0.014, { seg: 3, color: trim });
  g.box('metal_dark', hw + 0.08, 1.62, hd, hw + 0.7, 1.95, hd + 0.014, { only: 'Z' }); g.box('frame', hw + 0.12, 1.68, hd + 0.015, hw + 0.66, 1.9, hd + 0.018, { only: 'Z', color: [0.85, 0.3, 0.25] });
  for (const y of [0.6, 0.95, 1.3]) g.box('frame', hw + 0.13, y, hd + 0.013, hw + 0.65, y + 0.015, hd + 0.016, { only: 'Z', color: [0.75, 0.8, 0.82] });
  g.box('metal_paint', hw + 0.6, 0.5, hd + 0.012, hw + 0.63, 1.4, hd + 0.04, { color: [0.7, 0.7, 0.7] });
  kioskDoor(g, hw, -0.5, 0.3, sc(wc, 0.45));
  g.push(M.mul(M.translate(-hw, 0, -hd), M.rotY(-Math.PI / 2))); signQ(g, '24 SOAT', 1.5, 1.7, 2.3, 1.9, 0.004); g.pop();
  g.push(M.mul(M.translate(hw, 0, -hd), M.rotY(Math.PI))); acUnit(g, R, 0.4, 1.8, 0, 0); g.pop();
});
// Shoe-repair booth, 1.7 x 1.6 x 2.3 m: old green steel booth, glazed band of small panes, door ajar, sign on the roof edge.
S('kiosk_shoe', { size: [2.0, 2.75, 2.3], collide: [0.85, 0.8], doors: [[0.42, 0.8, 0, 0.72]] }, (g, lod, R) => {
  const gc = hex(0x3d6650), hw = 0.85, hd = 0.8, gl = [0.8, 0.85, 0.85];
  if (lod === 2) { g.box('frame', -hw, 0, -hd, hw, 2.25, hd, { color: gc, skip: 'y' }); return; }
  const m = lod ? 'metal_paint' : 'metal_rust', c = lod ? gc : rt(gc);
  g.box(m, -hw, 0.1, -hd, hw, 1.0, hd, { color: c, skip: 'yYZ' }); g.box(m, -hw, 0.1, hd - 0.01, 0.06, 1.0, hd, { color: c, only: 'Z' });
  g.box(m, -hw, 1.9, -hd, hw, 2.2, hd, { color: c, skip: 'y' });
  g.quad('metal_corrugated', [-hw - 0.12, 2.32, hd + 0.3], [hw + 0.12, 2.32, hd + 0.3], [hw + 0.12, 2.2, -hd - 0.12], [-hw - 0.12, 2.2, -hd - 0.12], { color: [0.85, 0.83, 0.8] }); g.box(m, -hw - 0.12, 2.2, hd + 0.26, hw + 0.12, 2.32, hd + 0.3, { color: c, skip: 'y' });
  g.box('street_glass', -hw + 0.01, 1.0, -hd + 0.01, hw - 0.01, 1.9, hd - 0.01, { skip: 'yYZ', color: gl }); g.box('street_glass', -hw, 1.0, hd - 0.02, 0.06, 1.9, hd - 0.01, { only: 'Z', color: gl });
  signQ(g, 'POYABZAL', -0.8, 2.34, 0.8, 2.74, hd + 0.28); g.box('metal_paint', -0.82, 2.32, hd + 0.25, 0.82, 2.76, hd + 0.275, { color: sc(gc, 0.6), skip: lod ? 'y' : '' });
  // the door, open about 35 degrees, hinged at the right corner
  g.push(M.mul(M.translate(hw - 0.03, 0.12, hd), M.rotY(-0.62))); g.box(m, -0.72, 0, -0.015, 0, 0.9, 0.015, { color: c }); g.box('street_glass', -0.72, 0.9, -0.005, 0, 1.78, 0.005, { only: 'zZ', color: gl }); if (!lod) { g.box('metal_paint', -0.72, 0.88, -0.02, 0, 0.93, 0.02, { color: sc(gc, 0.7) }); g.box('metal_paint', -0.72, 1.76, -0.02, 0, 1.8, 0.02, { color: sc(gc, 0.7) }); g.box('metal_paint', -0.74, 0, -0.02, -0.7, 1.8, 0.02, { color: sc(gc, 0.7) }); g.box('steel', -0.69, 0.95, 0.02, -0.65, 1.1, 0.06); } g.pop();
  if (lod) return;
  for (const x of [-hw, hw]) for (const z of [-hd, hd]) g.box('metal_rust', x - 0.03, 0.1, z - 0.03, x + 0.03, 2.2, z + 0.03, { color: rt(sc(gc, 0.75)), skip: 'yY' });
  g.box('metal_rust', 0.06, 0.1, hd - 0.03, 0.11, 1.9, hd + 0.03, { color: rt(sc(gc, 0.75)), skip: 'yY' });
  for (const [x0, z0, x1, z1] of [[-hw, -hd, hw, -hd], [-hw, -hd, -hw, hd], [hw, -hd, hw, hd], [-hw, hd, 0.06, hd]]) {
    const o = 0.012, nx = z1 !== z0 ? Math.sign(x0) * o : 0, nz = z1 === z0 ? Math.sign(z0) * o : 0, n = z1 === z0 && z0 > 0 ? 2 : 3;
    for (let i = 1; i < n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; g.box('metal_paint', x - 0.018 + nx, 1.0, z - 0.018 + nz, x + 0.018 + nx, 1.9, z + 0.018 + nz, { color: sc(gc, 0.7), skip: 'yY' }); }
    g.box('metal_paint', Math.min(x0, x1) - (nx ? 0.018 - nx : 0), 1.42, Math.min(z0, z1) - (nz ? 0.018 - nz : 0), Math.max(x0, x1) + (nx ? 0.018 + nx : 0), 1.455, Math.max(z0, z1) + (nz ? 0.018 + nz : 0), { color: sc(gc, 0.7), skip: 'yY' });
  }
  g.box('planks', -hw - 0.006, 1.46, -0.25, -hw, 1.9, 0.27, { only: 'x', color: [1.5, 1.3, 1.0] });                                                         // a pane replaced with plywood
  g.quad('concrete', [0.1, 0.11, hd], [0.82, 0.11, hd], [0.82, 0.11, -hd + 0.02], [0.1, 0.11, -hd + 0.02], { color: [0.5, 0.5, 0.5] }); g.quad('frame', [0.08, 0.1, -hd + 0.03], [0.84, 0.1, -hd + 0.03], [0.84, 1.9, -hd + 0.03], [0.08, 1.9, -hd + 0.03], { color: [0.3, 0.28, 0.24] }); g.quad('frame', [0.08, 0.1, hd], [0.08, 0.1, -hd], [0.08, 1.9, -hd], [0.08, 1.9, hd], { color: [0.26, 0.24, 0.2] });
  g.box('planks', 0.1, 0.1, -0.7, 0.5, 0.75, -0.3, { color: [1.2, 1.0, 0.8], skip: 'y' }); g.box('rubber', 0.15, 0.75, -0.6, 0.27, 0.83, -0.38); g.box('frame', 0.3, 0.75, -0.62, 0.4, 0.86, -0.4, { color: hex(0x6a3a22) });
  g.box('steel', -0.75, 0.98, hd - 0.02, 0.0, 1.0, hd + 0.16); for (const x of [-0.6, -0.42, -0.2]) g.box('frame', x, 1.0, hd + 0.02, x + 0.1, 1.07, hd + 0.13, { color: hex(R.pick([0x2a2422, 0x5a3520, 0x18191a])), skip: 'y' });   // shoes on the sill
  g.box('concrete', -hw + 0.1, 0, -hd + 0.1, hw - 0.1, 0.1, hd - 0.1, { skip: 'yY' });
  for (const z of [0.25, 0.55]) for (const x of [1.0, 1.26]) g.cyl('metal_rust', x, hd + z, 0, 0.4, 0.012, 0.012, { seg: 3, color: RUSTC }); g.box('planks', 0.96, 0.4, hd + 0.2, 1.3, 0.43, hd + 0.6, { color: [1.4, 1.2, 1.0] });   // stool
});

// ------------------------------------------------------------------------------------------------------ fences and rails
// All segments are 2.5 m, centred on the origin, tiling along +x; a post (where the type has one) stands at the -x end.
const FL = 1.25, FMETA = { step: 2.5, collide: [1.25, 0.08] };
const xy = (p) => [p[0], p[1], p[2] || 0];
const ring2 = (g, cx, cy, r, n, w, col, a0 = 0, a1 = TAU) => ribs(g, arc([cx, cy, 0], [r, 0, 0], [0, r, 0], a0, a1, n), w, col);
// row of vertical bars; lod 0 round, lod 1 sparse ribbons
function pickets(g, lod, x0, x1, y0, y1, step, r, col, mat = 'metal_paint') {
  const n = Math.round((x1 - x0) / step);
  if (lod) { for (let i = 1; i < n; i += 3) rib(g, [x0 + (x1 - x0) * i / n, y0, 0], [x0 + (x1 - x0) * i / n, y1, 0], r * 5, col); return; }
  for (let i = 1; i < n; i++) g.bar(mat, [x0 + (x1 - x0) * i / n, y0, 0], [x0 + (x1 - x0) * i / n, y1, 0], r, r, { seg: 3, color: col });
}
// Low black ornamental avenue fence, 0.9 m: flat-bar rails, diamonds with rings, gilded spear tips.
S('fence_avenue', { ...FMETA, size: [2.5, 0.95, 0.08] }, (g, lod, R) => {
  const k = hex(0x141516), gold = hex(0xc8a030), grn = hex(0x2f7f52);
  if (lod === 2) { rib(g, [-FL, 0.8, 0], [FL, 0.8, 0], 0.07, k); rib(g, [-FL, 0.45, 0], [FL, 0.45, 0], 0.3, sc(k, 3)); return; }
  for (const y of [0.13, 0.8]) g.box('metal_paint', -FL, y - 0.02, -0.012, FL, y + 0.02, 0.012, { color: k, skip: 'xX' });
  g.box(lod ? 'metal_paint' : 'metal_rust', -FL - 0.03, 0, -0.03, -FL + 0.03, 0.92, 0.03, { color: lod ? k : rt(k), skip: 'yY' });
  const n = 6, w = 2.44 / n;
  for (let i = 0; i < n; i++) {
    const cx = -FL + 0.03 + w * (i + 0.5), a = cx - w / 2, b = cx + w / 2;
    if (lod) { ribs(g, [[cx, 0.15, 0], [b, 0.465, 0], [cx, 0.78, 0], [a, 0.465, 0], [cx, 0.15, 0]], 0.04, k); continue; }
    ribs(g, [[cx, 0.15, 0], [b - 0.01, 0.465, 0], [cx, 0.78, 0], [a + 0.01, 0.465, 0], [cx, 0.15, 0]], 0.02, k); ring2(g, cx, 0.465, 0.085, 6, 0.018, i % 2 ? grn : k);
    g.bar('metal_paint', [b, 0.13, 0], [b, 0.88, 0], 0.009, 0.009, { seg: 3, color: k }); g.cyl('metal_paint', b, 0, 0.88, 0.95, 0.018, 0.0, { seg: 4, color: gold });
    ribs(g, [[a + 0.02, 0.2, 0], [a + 0.07, 0.15, 0]], 0.014, k); ribs(g, [[b - 0.02, 0.2, 0], [b - 0.07, 0.15, 0]], 0.014, k); ribs(g, [[a + 0.02, 0.73, 0], [a + 0.07, 0.78, 0]], 0.014, k); ribs(g, [[b - 0.02, 0.73, 0], [b - 0.07, 0.78, 0]], 0.014, k);
  }
  if (!lod) { g.cyl('metal_paint', -FL, 0, 0.92, 0.99, 0.045, 0.0, { seg: 4, color: gold }); rustFoot(g, R, -FL, 0, 0, 0.04, 0.15, 4); }
});
// Pedestrian guard rail, 1.1 m: grey tube frame, plain vertical bars.
S('rail_guard', { ...FMETA, size: [2.5, 1.1, 0.07] }, (g, lod, R) => {
  const c = hex(0x6f757a);
  if (lod === 2) { rib(g, [-FL, 1.07, 0], [FL, 1.07, 0], 0.06, c); rib(g, [-FL, 0.6, 0], [FL, 0.6, 0], 0.5, sc(c, 1.5)); return; }
  if (lod) { g.cyl('metal_paint', -FL, 0, 0, 1.1, 0.03, 0.03, { seg: 3, color: c }); rib(g, [-FL, 1.07, 0], [FL, 1.07, 0], 0.06, c); rib(g, [-FL, 0.18, 0], [FL, 0.18, 0], 0.05, c); }
  else { ptube(g, R, 0, [-FL, 0, 0], [-FL, 1.1, 0], 0.03, c, { step: 0.55, under: hex(0xc8a020) }); rustFoot(g, R, -FL, 0, 0, 0.03, 0.2, 5); ptube(g, R, 0, [-FL, 1.07, 0], [FL, 1.07, 0], 0.025, c, { seg: 5, step: 0.9 }); g.bar('metal_paint', [-FL, 0.18, 0], [FL, 0.18, 0], 0.018, 0.018, { seg: 4, color: c }); }
  pickets(g, lod, -FL, FL, 0.18, 1.07, 0.125, 0.008, c);
});
// Bridge railing of white steel tube, 1.1 m: thick handrail, mid rail, vertical bars below, kick plate.
S('rail_tube', { ...FMETA, size: [2.5, 1.12, 0.1] }, (g, lod, R) => {
  const c = hex(0xdcdcd4);
  if (lod === 2) { rib(g, [-FL, 1.08, 0], [FL, 1.08, 0], 0.08, c); rib(g, [-FL, 0.5, 0], [FL, 0.5, 0], 0.6, sc(c, 0.8)); return; }
  if (lod) { g.cyl('metal_paint', -FL, 0, 0, 1.1, 0.035, 0.035, { seg: 3, color: c }); for (const y of [1.08, 0.75, 0.16]) rib(g, [-FL, y, 0], [FL, y, 0], 0.07, c); }
  else { ptube(g, R, 0, [-FL, 0, 0], [-FL, 1.08, 0], 0.035, c, { step: 0.5, under: hex(0x7fa8c8) }); g.box('metal_rust', -FL - 0.08, 0, -0.08, -FL + 0.08, 0.015, 0.08, { skip: 'y', color: RUSTC });
    ptube(g, R, 0, [-FL, 1.08, 0], [FL, 1.08, 0], 0.035, c, { step: 0.8, under: hex(0x7fa8c8) }); g.bar('metal_paint', [-FL, 0.75, 0], [FL, 0.75, 0], 0.02, 0.02, { seg: 4, color: c }); g.bar('metal_paint', [-FL, 0.16, 0], [FL, 0.16, 0], 0.02, 0.02, { seg: 4, color: c });
    g.box('metal_rust', -FL, 0.0, -0.004, FL, 0.1, 0.004, { only: 'zZ', color: rt(c) }); }
  pickets(g, lod, -FL, FL, 0.16, 0.75, 0.14, 0.009, c);
});
// Granite post with a ball finial (0.5 x 0.5 x 1.3 m) and a black cast-iron panel 1 m high (Anhor bridges).
function granitePost(g, lod, x) {
  const c = [0.5, 0.23, 0.21];
  if (lod === 2) { g.box('marble', x - 0.25, 0, -0.25, x + 0.25, 1.3, 0.25, { color: c, skip: 'y' }); return; }
  g.box('marble', x - 0.25, 0, -0.25, x + 0.25, 1.22, 0.25, { color: c, skip: 'yY' }); g.box('marble', x - 0.29, 1.22, -0.29, x + 0.29, 1.3, 0.29, { color: sc(c, 0.9), skip: lod ? 'y' : '' });
  if (lod) return; g.box('marble', x - 0.28, 0, -0.28, x + 0.28, 0.14, 0.28, { color: sc(c, 0.85), skip: 'y' });
  g.lathe('marble', x, 0, [[0.07, 1.3], [0.16, 1.42], [0.14, 1.58], [0.0, 1.65]], { seg: 6, color: sc(c, 0.8) });
}
S('rail_granite', { ...FMETA, size: [2.5, 1.65, 0.58], endPost: 'street_rail_granite_post' }, (g, lod, R) => {
  const k = hex(0x121314); granitePost(g, lod, -FL);
  if (lod === 2) { rib(g, [-1.0, 0.55, 0], [FL, 0.55, 0], 0.9, sc(k, 3)); return; }
  g.box('marble', -1.0, 0, -0.1, FL, 0.12, 0.1, { color: [0.45, 0.2, 0.19], skip: 'yxX' });
  for (const y of [0.16, 1.02]) { if (lod) rib(g, [-1.0, y, 0], [FL, y, 0], 0.05, k); else g.box('metal_paint', -1.0, y - 0.022, -0.015, FL, y + 0.022, 0.015, { color: k, skip: 'xX' }); }
  const n = 5, w = 2.25 / n;
  for (let i = 0; i < n; i++) {
    const cx = -1.0 + w * (i + 0.5), a = cx - w / 2;
    if (lod) { rib(g, [a, 0.16, 0], [a, 1.02, 0], 0.04, k); ring2(g, cx, 0.6, 0.15, 4, 0.05, k); continue; }
    g.bar('metal_paint', [a, 0.16, 0], [a, 1.02, 0], 0.012, 0.012, { seg: 3, color: k });
    for (const s of [-1, 1]) { ribs(g, arc([cx + s * 0.02, 0.42, 0], [s * 0.16, 0, 0], [0, 0.24, 0], -1.45, 1.75, 3), 0.022, k); ribs(g, arc([cx + s * 0.075, 0.86, 0], [s * 0.07, 0, 0], [0, 0.11, 0], 1.3, 5.2, 3), 0.018, k); }
    ring2(g, cx, 0.45, 0.065, 4, 0.018, k, 0.785, TAU + 0.785); ribs(g, [[cx, 0.515, 0], [cx, 1.02, 0]], 0.016, k);
  }
});
S('rail_granite_post', { lods: 3, size: [0.58, 1.65, 0.58], collide: [0.25, 0.25] }, (g, lod) => granitePost(g, lod, 0));
// White precast railing with a swag top and scroll infill, 1.1 m (Burjar bridges): post with ball cap, solid base course.
S('rail_scroll', { ...FMETA, size: [2.5, 1.25, 0.2] }, (g, lod, R) => {
  const c = [1.5, 1.5, 1.45], sw = (x) => 0.66 + 0.4 * Math.pow(Math.abs(x - 0.09) / 1.16, 1.8);
  if (lod === 2) { g.box('frame', -FL, 0, -0.06, FL, 0.75, 0.06, { color: c, only: 'zZ' }); return; }
  g.box('plaster', -FL - 0.09, 0, -0.09, -FL + 0.09, 1.12, 0.09, { color: c, skip: 'yY' }); g.box('plaster', -FL + 0.09, 0, -0.07, FL - 0.09, 0.34, 0.07, { color: sc(c, 0.86), skip: 'yxX' });
  const n = lod ? 4 : 8, pts = Array.from({ length: n + 1 }, (_, i) => { const x = -1.16 + 2.32 * i / n + 0.09 * 0; return [x + 0.0, sw(x + 0.09), 0]; });
  sweep(g, 'plaster', pts, 0.04, { seg: lod ? 3 : 4, color: c });
  if (lod) { for (let i = 0; i < 5; i++) { const x = -0.92 + i * 0.46, r = Math.min(0.2, (sw(x + 0.09) - 0.4) / 2); ring2(g, x, 0.36 + r, r, 4, 0.07, sc(c, 0.5), 0.785, TAU + 0.785); } return; }
  g.lathe('plaster', -FL, 0, [[0.11, 1.12], [0.11, 1.16], [0.05, 1.18], [0.085, 1.24], [0.0, 1.3]], { seg: 6, color: c });
  for (let i = 0; i < 7; i++) { const x = -0.99 + i * 0.33, top = sw(x + 0.09) - 0.04, r = Math.min(0.13, (top - 0.36) / 2); ring2(g, x, 0.36 + r, r, 8, 0.03, c); if (top - 0.36 - 2 * r > 0.06) ring2(g, x, 0.36 + 2 * r + (top - 0.36 - 2 * r) / 2, (top - 0.36 - 2 * r) / 2, 6, 0.026, c); if (i < 6) ribs(g, [[x + 0.165, 0.34, 0], [x + 0.165, sw(x + 0.255) - 0.03, 0]], 0.03, c); }
});
// Steel road guardrail: galvanised W-beam on a post, dented, with a reflector.
S('guardrail', { ...FMETA, size: [2.5, 0.78, 0.25], collide: [1.25, 0.12] }, (g, lod, R) => {
  const c = hex(0x9a9fa2), P = [[0.44, 0], [0.49, 0.05], [0.55, 0.05], [0.6, 0.005], [0.65, 0.05], [0.71, 0.05], [0.76, 0]];
  if (lod === 2) { rib(g, [-FL, 0.6, 0.05], [FL, 0.6, 0.05], 0.32, c); return; }
  const xs = lod ? [-FL, FL] : [-FL, -0.3, 0.35, FL], dz = [0, -0.03, 0.012, 0];
  for (let k = 0; k < xs.length - 1; k++) for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], d0 = lod ? 0 : dz[k], d1 = lod ? 0 : dz[k + 1]; const A = [xs[k], a[0], a[1] + 0.06 + d0], B = [xs[k + 1], a[0], a[1] + 0.06 + d1], C = [xs[k + 1], b[0], b[1] + 0.06 + d1], D = [xs[k], b[0], b[1] + 0.06 + d0]; if (lod) g.quad('street_iron', A, B, C, D, { color: c }); else { const cc = rt(jit(R, c, 0.06)); g.quad('metal_rust', A, B, C, D, { color: cc }); g.quad('metal_rust', B, A, D, C, { color: sc(cc, 0.8) }); } }
  g.box(lod ? 'metal_paint' : 'metal_rust', -FL - 0.04, 0, -0.07, -FL + 0.04, 0.72, 0.0, { color: lod ? c : rt(c), skip: 'yY' });
  if (lod) return;
  g.box('metal_rust', -FL - 0.05, 0.5, 0.0, -FL + 0.05, 0.7, 0.06, { color: rt(c), skip: 'zZ' }); g.box('plastic', -FL + 0.3, 0.57, 0.066, -FL + 0.38, 0.63, 0.07, { only: 'Z', color: hex(0xc83020) });
  for (const x of [-FL + 0.06, -FL + 0.16]) disc(g, 'metal_rust', x, 0.6, 0.068, 0.016, 5, RUSTC);
});
// Estate wall, 2.2 m: plastered and limewashed, darker plinth, pier at the joint, red clay-tile coping; plaster fallen off in places.
S('wall_estate', { ...FMETA, size: [2.5, 2.25, 0.5], collide: [1.25, 0.2] }, (g, lod, R) => {
  const c = sc(hex(0xdbc7a6), 1.7);
  if (lod === 2) { g.box('plaster', -FL, 0, -0.13, FL, 2.0, 0.13, { color: c, skip: 'yxX' }); g.box('roof_metal', -FL, 2.0, -0.22, FL, 2.2, 0.22, { skip: 'yxX', color: [1.2, 0.8, 0.7] }); return; }
  g.box('plaster', -FL, 0.4, -0.13, FL, 2.0, 0.13, { color: c, only: 'zZ' }); g.box('plaster_worn', -FL, 0, -0.16, FL, 0.4, 0.16, { color: [0.75, 0.6, 0.52], skip: 'yxX' });
  for (const s of [1, -1]) g.quad('roof_metal', [s > 0 ? -FL : FL, 2.0, s * 0.25], [s > 0 ? FL : -FL, 2.0, s * 0.25], [s > 0 ? FL : -FL, 2.2, 0], [s > 0 ? -FL : FL, 2.2, 0], { color: [1.25, 0.85, 0.75] });
  g.box('plaster', -FL - 0.2, 0, -0.2, -FL + 0.2, 2.06, 0.2, { color: sc(c, 0.95), skip: 'yY' });
  if (lod) return;
  g.box('concrete', -FL - 0.24, 2.06, -0.24, -FL + 0.24, 2.14, 0.24, {}); g.box('concrete', -FL + 0.2, 1.96, -0.17, FL, 2.0, 0.17, { only: 'yzZ' });
  g.push(M.translate(0, 0, 0.1335)); blotch(g, R, 'brick_red', 0.55, 0.85, 0, 0.5, 0.42, WHITE, 8); blotch(g, R, 'brick_red', -0.2, 0.55, 0, 0.3, 0.16, WHITE, 6); g.pop();
  g.push(M.mul(M.rotY(Math.PI), M.translate(0, 0, 0.1335))); blotch(g, R, 'brick_red', 0.3, 0.7, 0, 0.45, 0.3, WHITE, 7); blotch(g, R, 'plaster_worn', -0.5, 1.5, 0, 0.4, 0.35, [0.9, 0.82, 0.7], 7); g.pop();
  g.push(M.translate(0, 0, 0.1337)); blotch(g, R, 'plaster_worn', -0.3, 1.75, 0, 0.6, 0.22, [0.85, 0.78, 0.66], 7); blotch(g, R, 'plaster_worn', 0.9, 0.55, 0, 0.3, 0.14, [0.8, 0.72, 0.6], 6); g.pop();
  g.box('frame', -0.9, 1.25, 0.131, -0.62, 1.62, 0.134, { only: 'Z', color: [0.6, 0.58, 0.52] });
}, { splash: 0.35, splashH: 0.6 });
// Building-site hoarding, 2.5 m: profiled sheets on steel posts and rails, concrete feet, a torn notice.
S('hoarding', { ...FMETA, size: [2.5, 2.55, 0.5], collide: [1.25, 0.1] }, (g, lod, R) => {
  const c = [0.75, 1.8, 1.25];
  if (lod === 2) { g.box('metal_corrugated', -FL, 0.05, 0, FL, 2.5, 0.02, { color: c, only: 'zZ' }); return; }
  for (const [a, b, y1, o] of lod ? [[-FL, FL, 2.5, 0]] : [[-FL, 0.0, 2.5, 0], [0.0, FL, 2.46, 0.012]]) g.box('metal_corrugated', a, 0.06, o, b, y1, o + 0.006, { color: lod ? c : jit(R, c, 0.1), only: 'zZ' });
  g.box('metal_paint', -FL - 0.03, 0, -0.07, -FL + 0.03, 2.4, -0.01, { color: hex(0x4a4640), skip: 'yY' });
  if (lod) return;
  for (const y of [0.5, 1.9]) g.box('metal_rust', -FL, y, -0.045, FL, y + 0.04, -0.005, { color: RUSTC, skip: 'xXZ' });
  g.box('concrete', -FL - 0.2, 0, -0.3, -FL + 0.2, 0.18, 0.12, { skip: 'y' }); g.bar('metal_rust', [-FL, 1.5, -0.04], [-FL, 0.05, -0.75], 0.02, 0.02, { seg: 4, color: RUSTC });
  g.box('metal_rust', -FL + 0.02, 0.06, 0.0065, FL, 0.3, 0.008, { only: 'Z', color: RUSTC });
  g.box('frame', -0.6, 1.2, 0.02, 0.1, 1.75, 0.022, { only: 'Z', color: [0.6, 0.59, 0.55] }); patch(g, -0.52, 1.6, 0.02, 1.68, 0.024, hex(0x1f4f8f), 'frame'); for (let i = 0; i < 3; i++) patch(g, -0.52, 1.3 + i * 0.09, -0.1 - i * 0.1, 1.33 + i * 0.09, 0.024, [0.25, 0.25, 0.28], 'frame');
});
// Chain-link fence, 1.9 m: tube post with a cranked top, tension wires, galvanised mesh sagging a little.
S('fence_chainlink', { ...FMETA, size: [2.5, 2.0, 0.2], collide: [1.25, 0.06] }, (g, lod, R) => {
  const c = hex(0x8a8f8c), y0 = 0.06, y1 = 1.82;
  if (lod === 2) { g.quad('street_iron', [-FL, y0, 0], [FL, y0, 0], [FL, y1, 0], [-FL, y1, 0], { color: sc(c, 0.5) }); return; }
  if (lod) g.cyl('metal_paint', -FL, 0, 0, 1.9, 0.03, 0.03, { seg: 3, color: c }); else { ptube(g, R, 0, [-FL, 0, 0], [-FL, 1.86, 0], 0.03, c, { step: 0.6, seg: 5 }); g.bar('metal_paint', [-FL, 1.86, 0], [-FL, 2.0, 0.14], 0.026, 0.026, { seg: 5, color: c }); rustFoot(g, R, -FL, 0, 0, 0.03, 0.25, 5); }
  for (const y of [y0, y1]) rib(g, [-FL, y, 0], [FL, y, 0], lod ? 0.04 : 0.012, c);
  const st = lod ? 0.56 : 0.14, w = lod ? 0.03 : 0.009, H = y1 - y0;
  for (let k = st / 2; k < 2.5 + H; k += st) {                                           // both diagonal families, clipped to the panel
    const xa = Math.max(0, k - H), xb = Math.min(2.5, k);
    rib(g, [-FL + xa, y0 + (k - xa), 0], [-FL + xb, y0 + (k - xb), 0], w, c); rib(g, [FL - xa, y0 + (k - xa), 0], [FL - xb, y0 + (k - xb), 0], w, c);
  }
  if (!lod) { rib(g, [-FL, 0.95, 0], [FL, 0.95, 0], 0.01, c); g.box('metal_rust', -FL + 0.03, 0.2, -0.004, -FL + 0.05, 1.8, 0.004, { color: RUSTC, skip: 'yY' }); }
});
// Precast concrete panel fence, 2 m: panel of raised diamonds between posts, on concrete sockets, limewashed long ago.
S('fence_concrete', { ...FMETA, size: [2.5, 2.05, 0.3], collide: [1.25, 0.1] }, (g, lod, R) => {
  const c = [1.3, 1.27, 1.18];
  if (lod === 2) { g.box('concrete', -FL, 0.1, -0.06, FL, 2.0, 0.06, { color: c, only: 'zZ' }); return; }
  g.box('concrete', -FL + 0.08, 0.14, -0.06, FL - 0.08, 2.0, 0.06, { color: c, skip: lod ? 'xXyZ' : 'xXy' + 'Z' });
  g.box('concrete', -FL - 0.09, 0, -0.09, -FL + 0.09, 2.05, 0.09, { color: sc(c, 0.92), skip: 'y' });
  const nx = lod ? 1 : 4, ny = lod ? 1 : 3, x0 = -FL + 0.2, x1 = FL - 0.2, ya = 0.3, yb = 1.72, z = 0.06;
  // front face: border strips around the field, then one low pyramid per cell
  g.quad('concrete', [-FL + 0.08, 0.14, z], [FL - 0.08, 0.14, z], [x1, ya, z], [x0, ya, z], { color: c }); g.quad('concrete', [x0, yb, z], [x1, yb, z], [FL - 0.08, 2.0, z], [-FL + 0.08, 2.0, z], { color: c });
  g.quad('concrete', [-FL + 0.08, 0.14, z], [x0, ya, z], [x0, yb, z], [-FL + 0.08, 2.0, z], { color: c }); g.quad('concrete', [x1, ya, z], [FL - 0.08, 0.14, z], [FL - 0.08, 2.0, z], [x1, yb, z], { color: c });
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const a = x0 + (x1 - x0) * i / nx, b = x0 + (x1 - x0) * (i + 1) / nx, d = ya + (yb - ya) * j / ny, e = ya + (yb - ya) * (j + 1) / ny, m = [(a + b) / 2, (d + e) / 2, z + (lod ? 0 : 0.05)], cc = lod ? c : jit(R, c, 0.05);
    g.tri('concrete', [a, d, z], [b, d, z], m, { color: cc }); g.tri('concrete', [b, d, z], [b, e, z], m, { color: cc }); g.tri('concrete', [b, e, z], [a, e, z], m, { color: cc }); g.tri('concrete', [a, e, z], [a, d, z], m, { color: cc });
  }
  if (lod) return;
  g.box('concrete', -FL - 0.16, 0, -0.16, -FL + 0.16, 0.22, 0.16, { color: sc(c, 0.8), skip: 'y' });
  for (let i = 0; i < 6; i++) g.box('metal_dark', -0.9 + i * 0.36, 1.8, -0.061, -0.72 + i * 0.36, 1.92, 0.061, { only: 'zZ' });                               // slots under the top edge
  g.box('metal_rust', 0.4, 0.14, 0.061, 0.75, 0.3, 0.063, { only: 'Z', color: RUSTC });
}, { splash: 0.35, splashH: 0.7 });
// School-yard fence, 1.8 m: rendered post with a cap, low plinth wall, painted bars with every other one taller.
function schoolPost(g, lod, x) {
  const c = sc(hex(0xd8cdb4), 1.6);
  g.box('plaster', x - 0.2, 0, -0.2, x + 0.2, lod ? 1.93 : 1.85, 0.2, { color: c, skip: lod ? 'y' : 'yY' });
  if (lod) return; g.box('concrete', x - 0.25, 1.85, -0.25, x + 0.25, 1.93, 0.25, {}); { taper(g, 'concrete', 0.2, 0.2, 0.04, 0.04, 1.93, 2.02, { cx: x }); g.box('plaster_worn', x - 0.22, 0, -0.22, x + 0.22, 0.45, 0.22, { color: [0.7, 0.58, 0.5], skip: 'y' }); }
}
S('fence_school', { ...FMETA, size: [2.5, 2.02, 0.5], collide: [1.25, 0.15], endPost: 'street_fence_school_post' }, (g, lod, R) => {
  const c = hex(0x3f7f5a); schoolPost(g, lod, -FL);
  if (lod === 2) { g.box('plaster_worn', -1.05, 0, -0.12, FL, 0.45, 0.12, { color: [0.9, 0.8, 0.7], only: 'zZY' }); rib(g, [-1.05, 1.05, 0], [FL, 1.05, 0], 1.1, sc(c, 1.6)); return; }
  g.box('plaster_worn', -1.05, 0, -0.13, FL, 0.45, 0.13, { color: [0.95, 0.85, 0.74], skip: 'yxX' }); g.box('concrete', -1.05, 0.45, -0.16, FL, 0.5, 0.16, { skip: 'xX' + (lod ? 'y' : '') });
  for (const y of [0.62, 1.5]) { if (lod) rib(g, [-1.05, y, 0], [FL, y, 0], 0.05, c); else g.box('metal_paint', -1.05, y - 0.018, -0.012, FL, y + 0.018, 0.012, { color: c, skip: 'xX' }); }
  const n = 16;
  for (let i = 0; i < n; i++) { const x = -1.05 + 2.3 * (i + 0.5) / n, top = i % 2 ? 1.62 : 1.76; if (lod) { if (i % 3 === 0) rib(g, [x, 0.5, 0], [x, top, 0], 0.05, c); continue; } g.bar(i % 5 === 2 ? 'metal_rust' : 'metal_paint', [x, 0.5, 0], [x, top, 0], 0.009, 0.009, { seg: 3, color: i % 5 === 2 ? rt(c) : c }); if (!(i % 2)) g.cyl('metal_paint', x, 0, top, top + 0.07, 0.02, 0.0, { seg: 4, color: hex(0xe8e4d8) }); }
});
S('fence_school_post', { lods: 3, size: [0.5, 2.02, 0.5], collide: [0.2, 0.2] }, (g, lod) => schoolPost(g, lod, 0));
// Yard gate, 5 m: two rendered posts and a double leaf of steel bars; one leaf stands slightly open, a chain hangs on the other.
S('gate_double', { size: [6.0, 2.6, 1.0], collide: [3.0, 0.25], doors: [[0, 0, 0, 5.0]] }, (g, lod, R) => {
  const c = hex(0x2f5f8a), pc = sc(hex(0xd8cdb4), 1.6);
  for (const s of [-1, 1]) { g.box('plaster', s * 2.75 - 0.25, 0, -0.25, s * 2.75 + 0.25, 2.4, 0.25, { color: pc, skip: 'y' + (lod === 2 ? '' : 'Y') }); if (lod < 2) g.box('concrete', s * 2.75 - 0.3, 2.4, -0.3, s * 2.75 + 0.3, 2.5, 0.3, { skip: lod ? 'y' : '' }); if (!lod) { taper(g, 'concrete', 0.25, 0.25, 0.05, 0.05, 2.5, 2.6, { cx: s * 2.75 }); g.box('plaster_worn', s * 2.75 - 0.27, 0, -0.27, s * 2.75 + 0.27, 0.5, 0.27, { color: [0.7, 0.58, 0.5], skip: 'yY' }); } }
  for (const s of [-1, 1]) {
    g.push(M.mul(M.translate(s * 2.5, 0, 0), M.rotY(s > 0 ? 0.16 : 0))); const e = -s * 2.48;                                // leaf local: hinge at x = 0, free edge at x = e
    if (lod === 2) { rib(g, [0, 1.05, 0], [e, 1.05, 0], 1.8, sc(c, 1.4)); g.pop(); continue; }
    const a = Math.min(0, e), b = Math.max(0, e);
    if (lod) { for (const y of [0.15, 1.95]) rib(g, [a, y, 0], [b, y, 0], 0.07, c); rib(g, [a, 0.15, 0], [b, 1.95, 0], 0.05, c); }
    else { for (const y of [0.15, 1.95]) ptube(g, R, 0, [a, y, 0], [b, y, 0], 0.024, c, { seg: 4, step: 2.6, under: hex(0x6f8f6a) }); for (const x of [a + 0.02, b - 0.02]) ptube(g, R, 0, [x, 0.15, 0], [x, 1.95, 0], 0.024, c, { seg: 4, step: 1.0, under: hex(0x6f8f6a) }); g.bar('metal_paint', [0, 0.15, 0], [e, 1.95, 0], 0.014, 0.014, { seg: 3, color: c }); g.bar('metal_paint', [a, 1.05, 0], [b, 1.05, 0], 0.016, 0.016, { seg: 3, color: c }); }
    g.push(M.translate(a, 0, 0)); pickets(g, lod, 0.02, 2.46, 0.15, 1.95, 0.245, 0.009, c); g.pop();
    g.pop();
  }
  if (!lod) sweep(g, 'metal_rust', [[-0.05, 1.1, 0.03], [-0.04, 0.85, 0.05], [0.02, 0.8, 0.06], [0.06, 0.9, 0.04]], [0.012, 0.008, 0.012, 0.008], { seg: 3, color: [0.7, 0.66, 0.62] });
});

// ---------------------------------------------------------------------------------------------------- courtyard utilities
// Yellow gas pipe on posts along a courtyard drive: 6 m of pipe at 2.8 m, the post at the -x end, a branch stub to a house.
function gasPost(g, lod, R, x, h, stripes) {
  if (lod) { g.cyl('metal_paint', x, 0, 0, h, 0.035, 0.035, { seg: 3, color: OXIDE }); return; }
  ptube(g, R, 0, [x, 0, 0], [x, h, 0], 0.035, OXIDE, { seg: 5, step: h > 3 ? 0.8 : 0.55, under: stripes ? GAS : hex(0x6a3a30), chip: stripes ? 0.45 : 0.1, rust: 0.3 }); rustFoot(g, R, x, 0, 0, 0.035, 0.3);
  g.cyl('concrete', x, 0, 0, 0.08, 0.16, 0.13, { seg: 6, caps: 't' }); g.box('metal_rust', x - 0.07, h - 0.02, -0.06, x + 0.07, h + 0.0, 0.06, { color: RUSTC });
}
S('gas_run', { size: [6.0, 2.9, 0.6], step: 6, collide: [0.06, 0.06, -3, 0] }, (g, lod, R) => {
  if (lod === 2) { g.bar('metal_paint', [-3, 2.8, 0], [3, 2.8, 0], 0.07, 0.07, { seg: 3, color: GAS }); return; }
  gasPost(g, lod, R, -3, 2.75, false);
  ptube(g, R, lod, [-3, 2.8, 0], [3, 2.8, 0], 0.045, GAS, { seg: 6, step: 1.0, under: hex(0xb89a30), rust: 0.45 });
  if (lod) return;
  g.push(M.rotZ(Math.PI / 2)); for (const x of [-0.6, 2.2]) g.cyl('metal_rust', 2.8, 0, -x - 0.02, -x + 0.02, 0.058, 0.058, { seg: 6, color: rt(GAS) }); g.pop();                 // welded collars
  sweep(g, 'metal_paint', [[1.0, 2.8, 0], [1.0, 2.8, -0.12], [1.0, 2.72, -0.2], [1.0, 2.55, -0.2]], 0.02, { seg: 4, color: GAS }); g.box('metal_paint', 0.96, 2.42, -0.24, 1.04, 2.55, -0.16, { color: hex(0xb8281e) });   // drop with a red valve
  sweep(g, 'metal_paint', [[1.0, 2.42, -0.2], [1.0, 2.3, -0.2], [1.0, 2.22, -0.28], [1.0, 2.22, -0.6]], 0.02, { seg: 4, color: GAS });
});
// Gas-pipe portal over a drive entrance: the run climbs to 4.8 m between two tall striped posts. Same 6 m step as the run.
S('gas_portal', { size: [6.0, 4.9, 0.3], step: 6, collide: [0.06, 0.06, -2.6, 0], clear: 4.6 }, (g, lod, R) => {
  const pts = [[-3, 2.8, 0], [-2.75, 2.8, 0], [-2.6, 2.95, 0], [-2.6, 4.65, 0], [-2.45, 4.8, 0], [2.45, 4.8, 0], [2.6, 4.65, 0], [2.6, 2.95, 0], [2.75, 2.8, 0], [3, 2.8, 0]];
  sweep(g, 'metal_paint', lod === 2 ? [pts[0], [-2.6, 2.8, 0], [-2.6, 4.8, 0], [2.6, 4.8, 0], [2.6, 2.8, 0], pts[9]] : pts, lod === 2 ? 0.07 : 0.045, { seg: lod ? 3 : 6, color: GAS });
  if (!lod) for (const [a, b] of [[[-2.6, 3.3, 0], [-2.6, 4.0, 0]], [[-1.6, 4.8, 0], [-0.4, 4.8, 0]], [[1.0, 4.8, 0], [1.9, 4.8, 0]], [[2.6, 4.3, 0], [2.6, 3.5, 0]]]) g.bar('metal_rust', a, b, 0.047, 0.047, { seg: 6, color: rt(jit(R, GAS, 0.1)) });   // stretches where the paint has gone
  if (lod === 2) return;
  for (const s of [-1, 1]) { g.push(M.translate(s * 0.14, 0, 0)); gasPost(g, lod, R, s * 2.6, 4.72, true); g.pop(); if (!lod) { g.box('metal_rust', s * 2.6 - 0.02, 4.7, -0.05, s * 2.74 + 0.04 * s, 4.74, 0.05, { color: RUSTC }); g.box('metal_rust', s * 2.6 - 0.02, 3.4, -0.05, s * 2.74 + 0.04 * s, 3.44, 0.05, { color: RUSTC }); } }
});
// Heating mains: a pair of lagged pipes in silver wrap on low concrete sleepers, 6 m; the wrap is torn in one place.
const SILVER = [0.4, 0.41, 0.43];
function heatPipes(g, lod, R, path) {             // path(z) -> polyline for the pipe at offset z
  for (const z of [-0.34, 0.34]) {
    const pts = path(z);
    if (lod) { sweep(g, 'metal_paint', pts, lod === 2 ? 0.3 : 0.25, { seg: lod === 2 ? 4 : 5, color: SILVER }); continue; }
    for (let i = 0; i < pts.length - 1; i++) {
      const torn = z > 0 && i === 2 && pts.length < 8;
      if (torn) { const m = lerp3(pts[i], pts[i + 1], 0.55); g.bar('metal_paint', pts[i], m, 0.25, 0.25, { seg: 8, color: jit(R, SILVER, 0.06) }); g.bar('earth', m, pts[i + 1], 0.21, 0.19, { seg: 8, color: [1.6, 1.3, 0.5] }); g.bar('metal_rust', lerp3(pts[i], pts[i + 1], 0.75), pts[i + 1], 0.2, 0.2, { seg: 8, color: RUSTC }); }
      else g.bar('metal_paint', pts[i], pts[i + 1], 0.25 + (i % 2) * 0.008, 0.25 + (i % 2) * 0.008, { seg: 8, color: jit(R, SILVER, 0.07) });
    }
  }
}
function sleeper(g, lod, x) { if (lod === 2) return; g.box('concrete', x - 0.15, 0, -0.75, x + 0.15, 0.5, 0.75, { skip: 'y' }); if (!lod) for (const z of [-0.34, 0.34]) g.box('metal_rust', x - 0.06, 0.5, z - 0.3, x + 0.06, 0.54, z + 0.3, { color: RUSTC, skip: 'y' }); }
S('heat_run', { size: [6.0, 1.1, 1.5], step: 6, collide: [3.0, 0.6] }, (g, lod, R) => {
  sleeper(g, lod, -3); sleeper(g, lod, 0);
  heatPipes(g, lod, R, (z) => (lod ? [[-3, 0.79, z], [3, 0.79, z]] : [-3, -2, -1, 0, 1, 2, 3].map((x) => [x, 0.79, z])));
  if (lod < 2) for (const z of [-0.34, 0.34]) for (const s of [-1, 1]) { g.push(M.mul(M.translate(s * 3, 0.79, z), M.rotY(s * Math.PI / 2))); disc(g, 'metal_paint', 0, 0, 0, 0.25, lod ? 5 : 8, sc(SILVER, 0.6)); g.pop(); }
  if (!lod) for (const z of [-0.34, 0.34]) { g.push(M.rotZ(Math.PI / 2)); for (const x of [-2, -1, 1, 2]) g.cyl('metal_dark', 0.79, z, -x - 0.015, -x + 0.015, 0.262, 0.262, { seg: 8 }); g.pop(); }
});
// Heating-main portal: both pipes climb to 5 m to cross a road and come down again (also the expansion loop). 6 m step.
S('heat_portal', { size: [6.0, 5.4, 1.5], step: 6, collide: [3.0, 0.6], clear: 4.7 }, (g, lod, R) => {
  const path = (z) => (lod ? [[-3, 0.79, z], [-2.5, 0.79, z], [-2.5, 5.05, z], [2.5, 5.05, z], [2.5, 0.79, z], [3, 0.79, z]] : [[-3, 0.79, z], [-2.85, 0.79, z], [-2.5, 1.15, z], [-2.5, 4.7, z], [-2.15, 5.05, z], [2.15, 5.05, z], [2.5, 4.7, z], [2.5, 1.15, z], [2.85, 0.79, z], [3, 0.79, z]]);
  if (lod) heatPipes(g, lod, R, path);
  else for (const z of [-0.34, 0.34]) { const pts = path(z); sweep(g, 'metal_paint', pts, 0.25, { seg: 8, color: SILVER }); for (const [x, y] of [[-2.5, 2.0], [-2.5, 3.4], [2.5, 2.2], [2.5, 3.6]]) g.cyl('metal_dark', x, z, y, y + 0.03, 0.262, 0.262, { seg: 8 }); }
  if (lod === 2) return;
  for (const s of [-1, 1]) {                                                                                            // lattice trestles carrying the risers
    for (const z of [-0.7, 0.7]) { if (lod) g.bar('metal_paint', [s * 2.05, 0, z], [s * 2.05, 4.75, z], 0.05, 0.05, { seg: 3, color: hex(0x5a5a56) }); else ptube(g, R, 0, [s * 2.05, 0, z], [s * 2.05, 4.75, z], 0.045, hex(0x6a6a64), { step: 1.2, seg: 5 }); }
    if (lod) continue;
    for (let i = 0; i < 4; i++) g.bar('metal_rust', [s * 2.05, 0.3 + i * 1.1, i % 2 ? 0.7 : -0.7], [s * 2.05, 1.4 + i * 1.1, i % 2 ? -0.7 : 0.7], 0.02, 0.02, { seg: 3, color: RUSTC });
    g.box('metal_rust', s * 2.05 - 0.05, 4.72, -0.75, s * 2.05 + 0.05, 4.8, 0.75, { color: RUSTC }); g.box('concrete', s * 2.05 - 0.3, 0, -0.95, s * 2.05 + 0.3, 0.2, 0.95, { skip: 'y' });
  }
  sleeper(g, lod, -3);
});
// Drying-line posts: two T posts 4 m apart with four lines and some washing.
S('drying_posts', { lods: 2, size: [4.2, 2.1, 1.2], collide: [0.06, 0.06, -2, 0] }, (g, lod, R) => {
  const c = hex(0x4f6f8a), CL = [0xb8382e, 0xe8e4d8, 0x2f5f93, 0xd9b23a, 0xe6e6e6, 0xd98a9a].map(hex);
  for (const s of [-1, 1]) { g.push(M.mul(M.translate(s * 2, 0, 0), M.rotZ(s * 0.03)));
    if (lod) { g.cyl('metal_paint', 0, 0, 0, 2.0, 0.03, 0.03, { seg: 3, color: c }); g.bar('metal_paint', [0, 2.0, -0.55], [0, 2.0, 0.55], 0.025, 0.025, { seg: 3, color: c }); }
    else { ptube(g, R, 0, [0, 0, 0], [0, 2.0, 0], 0.03, c, { step: 0.5 }); rustFoot(g, R, 0, 0, 0, 0.03, 0.3); ptube(g, R, 0, [0, 2.0, -0.55], [0, 2.0, 0.55], 0.022, c, { step: 0.4, seg: 5 }); for (const z of [-0.3, 0.3]) g.bar('metal_paint', [0, 1.7, 0], [0, 2.0, z], 0.012, 0.012, { seg: 3, color: c }); }
    g.pop(); }
  const zs = [-0.5, -0.17, 0.17, 0.5], sag = (x) => 1.97 - 0.1 * (1 - (x / 2) * (x / 2));
  for (const z of zs) ribs(g, [-2, -1, 0, 1, 2].map((x) => [x, sag(x), z]), lod ? 0.03 : 0.008, [0.75, 0.75, 0.72], [0, 0, 1]);
  if (lod) { g.quad('cloth', [-1.2, 1.2, 0.17], [0.6, 1.2, 0.17], [0.6, 1.88, 0.17], [-1.2, 1.88, 0.17], { color: CL[1] }); return; }
  for (const [x, z, w, h, ci] of [[-1.4, -0.5, 0.9, 0.75, 1], [-0.3, -0.5, 0.5, 0.55, 0], [0.5, -0.17, 0.7, 0.9, 2], [-1.0, 0.17, 0.45, 0.6, 3], [0.1, 0.5, 1.1, 0.8, 4], [1.25, 0.5, 0.35, 0.5, 5], [-1.6, 0.5, 0.4, 0.45, 2]]) {
    const y0 = sag(x), y1 = sag(x + w), b = R.range(-0.05, 0.05); g.quad('cloth', [x, y0 - h, z + b], [x + w, y1 - h, z - b], [x + w, y1 - 0.01, z], [x, y0 - 0.01, z], { color: jit(R, CL[ci], 0.08) });
  }
});
// leaf card for the vine: quad centred on p, half-sizes hw x hh along r and u, one of the three spray cells
function leaf(g, p, r, u, hw, hh, cell, col) {
  const o = g._buf('leaves'), u0 = (cell % 2) / 2, v0 = 1 - (Math.floor(cell / 2) + 1) / 2, id = [];
  for (let i = 0; i < 4; i++) { const a = i === 0 || i === 3 ? -1 : 1, b = i < 2 ? -1 : 1; id.push(g._v(o, p[0] + r[0] * a * hw + u[0] * b * hh, p[1] + r[1] * a * hw + u[1] * b * hh, p[2] + r[2] * a * hw + u[2] * b * hh, r[0] * a * 0.3 + u[0] * b * 0.3, 1, r[2] * a * 0.3 + u[2] * b * 0.3, a < 0 ? u0 : u0 + 0.5, b < 0 ? v0 : v0 + 0.5, col)); }
  g._tri(o, id[0], id[1], id[2]); g._tri(o, id[0], id[2], id[3]);
}
// Grape trellis over a parking bay, 3 x 6 m: pipe posts, welded top frame with wires, an old vine covering most of it.
S('pergola', { size: [3.4, 3.0, 6.4], collide: [0.06, 0.06, -1.5, -3] , posts: [[-1.5, -3], [1.5, -3], [-1.5, 0], [1.5, 0], [-1.5, 3], [1.5, 3]] }, (g, lod, R) => {
  const c = hex(0x6a4a3a), H = 2.5, lc = [0.5, 0.6, 0.36];
  if (lod === 2) { for (const [z, cell] of [[-2, 0], [0, 1], [1.6, 2]]) leaf(g, [0, H + 0.15, z], [1, 0, 0], [0, 0, 1], 1.9, 1.4, cell, lc); for (const x of [-1.5, 1.5]) for (const z of [-3, 3]) rib(g, [x, 0, z], [x, H, z], 0.08, c); return; }
  for (const x of [-1.5, 1.5]) for (const z of [-3, 0, 3]) { if (lod) g.cyl('metal_paint', x, z, 0, H, 0.03, 0.03, { seg: 3, color: c }); else { ptube(g, R, 0, [x, 0, z], [x, H, z], 0.028, c, { step: 0.85, seg: 5, rust: 0.6 }); rustFoot(g, R, x, z, 0, 0.028, 0.3, 5); } }
  for (const x of [-1.5, 1.5]) g.bar(lod ? 'metal_paint' : 'metal_rust', [x, H, -3.1], [x, H, 3.1], 0.024, 0.024, { seg: lod ? 3 : 4, color: lod ? c : rt(c) });
  for (const z of lod ? [-3, 3] : [-3, -1.5, 0, 1.5, 3]) g.bar(lod ? 'metal_paint' : 'metal_rust', [-1.6, H + 0.03, z], [1.6, H + 0.03, z], 0.02, 0.02, { seg: lod ? 3 : 4, color: lod ? c : rt(c) });
  if (!lod) for (const x of [-1.0, -0.5, 0, 0.5, 1.0]) rib(g, [x, H + 0.055, -3.1], [x, H + 0.055, 3.1], 0.008, [0.5, 0.48, 0.45], [0, 1, 0]);
  // the vine: a trunk twisting up one post, arms along the frame
  const bark = [1.1, 1.0, 0.9];
  sweep(g, 'bark_dark', [[-1.42, 0, -2.85], [-1.56, 0.6, -2.95], [-1.44, 1.3, -3.06], [-1.55, 2.0, -2.96], [-1.4, 2.56, -2.8], [-1.0, 2.6, -2.0], [-0.3, 2.62, -0.6]], [0.06, 0.05, 0.045, 0.04, 0.035, 0.03, 0.02], { seg: lod ? 3 : 5, color: bark });
  if (!lod) { sweep(g, 'bark_dark', [[-1.0, 2.6, -2.0], [0.4, 2.62, -2.3], [1.3, 2.6, -1.2], [1.2, 2.62, 0.8]], [0.028, 0.024, 0.02, 0.012], { seg: 4, color: bark }); sweep(g, 'bark_dark', [[-0.3, 2.62, -0.6], [-1.1, 2.62, 0.6], [-0.6, 2.62, 2.2], [0.5, 2.6, 2.9]], [0.02, 0.018, 0.015, 0.01], { seg: 4, color: bark }); }
  const n = lod ? 8 : 26;
  for (let i = 0; i < n; i++) {
    const x = R.range(-1.5, 1.5), z = -3.0 + 6.0 * (i + R.range(0.1, 0.9)) / n, a = R.range(0, TAU), s = R.range(0.75, 1.15) * (lod ? 1.5 : 1), t = R.range(-0.18, 0.18), k = R.range(0.75, 1.1);
    if (!lod && z > 1.6 && x > 0.4) continue;                                                                             // one corner the vine has not reached
    leaf(g, [x, H + 0.1 + R.range(0, 0.35), z], [Math.cos(a), t * 2, Math.sin(a)], [-Math.sin(a), R.range(-0.35, 0.35), Math.cos(a)], s, s, i % 3, sc(lc, k));
  }
  if (lod) return;
  for (let i = 0; i < 9; i++) { const side = i % 2 ? 1 : -1, z = -2.8 + i * 0.62 + R.range(-0.1, 0.1), s = R.range(0.4, 0.6); if (z > 1.6 && side > 0) continue; leaf(g, [side * 1.55, H - s * 0.75, z], [0, 0, 1], [side * 0.15, -1, 0], s, s, i % 3, sc(lc, R.range(0.6, 0.9))); }   // sprays hanging over the edges
  for (const [x, z] of [[-0.8, -1.4], [0.3, -0.2], [-0.4, 1.0], [0.9, -2.2]]) g.lathe('plastic', x, z, [[0.0, H - 0.34], [0.05, H - 0.26], [0.07, H - 0.14], [0.03, H - 0.02]], { seg: 5, color: hex(R.pick([0x5a3a6a, 0x8aa040])) });   // grape bunches
});
// Tapchan: raised timber platform, 2.4 x 2 m, rails on three sides, quilts along the edges and a low table.
S('tapchan', { size: [2.5, 1.0, 2.1], collide: [1.2, 1.0] }, (g, lod, R) => {
  const blue = [0.55, 0.85, 1.3], wood = [1.5, 1.35, 1.1];
  if (lod === 2) { g.box('planks', -1.2, 0.3, -1.0, 1.2, 0.5, 1.0, { color: wood }); g.box('planks', -1.2, 0.5, -1.0, 1.2, 0.95, -0.94, { color: wood, skip: 'y' }); return; }
  for (const x of [-1.15, 1.15]) for (const z of [-0.95, 0.95]) g.box(lod ? 'planks' : 'street_peel', x - 0.05, 0, z - 0.05, x + 0.05, z < 0 || !lod ? 0.95 : 0.95, z + 0.05, { color: lod ? wood : blue, skip: 'y' });
  if (lod) { g.box('planks', -1.2, 0.36, -1.0, 1.2, 0.46, 1.0, { color: wood }); g.box('planks', -1.2, 0.62, -1.0, 1.2, 0.9, -0.96, { color: wood, skip: 'y' }); return; }
  for (let i = 0; i < 8; i++) { const a = -1.2 + i * 0.3; g.box('planks', a + 0.005, 0.42, -1.0, a + 0.295, 0.455, 1.0, { color: jit(R, wood, 0.12), skip: 'y' }); }
  g.box('street_peel', -1.2, 0.34, -1.0, 1.2, 0.42, 1.0, { color: blue, skip: 'yY' });                                                                   // apron
  const rail = (x0, z0, x1, z1) => { g.box('street_peel', Math.min(x0, x1) - 0.025, 0.88, Math.min(z0, z1) - 0.025, Math.max(x0, x1) + 0.025, 0.94, Math.max(z0, z1) + 0.025, { color: blue }); const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.19); for (let i = 1; i < n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; g.box('street_peel', x - 0.02, 0.455, z - 0.02, x + 0.02, 0.88, z + 0.02, { color: i % 4 === 1 ? sc(blue, 0.7) : blue, skip: 'yY' }); } };
  rail(-1.15, -0.95, 1.15, -0.95); rail(-1.15, -0.95, -1.15, 0.95); rail(1.15, -0.95, 1.15, 0.95);
  const Q = [0xa8282e, 0x2f4f93, 0xc8a030, 0x7a2a5a].map(hex);
  for (const [x0, z0, x1, z1, ci] of [[-1.08, -0.88, -0.5, 0.85, 0], [0.5, -0.88, 1.08, 0.85, 1], [-0.48, -0.88, 0.48, -0.35, 2]]) { g.box('cloth', x0, 0.455, z0, x1, 0.51, z1, { color: Q[ci], skip: 'y' }); const lw = x1 - x0 > z1 - z0; for (let i = 1; i < 4; i++) { if (lw) g.box('cloth', x0 + (x1 - x0) * i / 4 - 0.03, 0.511, z0, x0 + (x1 - x0) * i / 4 + 0.03, 0.512, z1, { only: 'Y', color: Q[(ci + i) % 4] }); else g.box('cloth', x0, 0.511, z0 + (z1 - z0) * i / 4 - 0.03, x1, 0.512, z0 + (z1 - z0) * i / 4 + 0.03, { only: 'Y', color: Q[(ci + i) % 4] }); } }
  g.box('cloth', -1.05, 0.51, -0.9, -0.6, 0.66, -0.6, { color: Q[3], skip: 'y' });                                                                        // bolster
  g.box('wood', -0.42, 0.7, -0.05, 0.42, 0.74, 0.5, { color: [1.2, 0.9, 0.6] }); for (const x of [-0.36, 0.36]) for (const z of [0.0, 0.45]) g.box('wood', x - 0.025, 0.455, z - 0.025, x + 0.025, 0.7, z + 0.025, { color: [1.1, 0.8, 0.55], skip: 'yY' });   // low table
  g.lathe('plastic', 0.1, 0.25, [[0.05, 0.74], [0.085, 0.79], [0.075, 0.86], [0.03, 0.89], [0.0, 0.9]], { seg: 6, color: [0.9, 0.9, 0.95] }); g.bar('plastic', [0.17, 0.83, 0.25], [0.24, 0.87, 0.25], 0.012, 0.008, { seg: 3, color: [0.9, 0.9, 0.95] });   // teapot
  for (const [x, z] of [[-0.15, 0.15], [-0.05, 0.36]]) g.cyl('plastic', x, z, 0.74, 0.78, 0.025, 0.045, { seg: 5, color: [0.9, 0.9, 0.95] });
  g.box('street_peel', -0.3, 0, 1.0, 0.3, 0.2, 1.25, { color: blue, skip: 'y' });                                                                         // step
});
// Home-made carport, 3 x 5.5 m: pipe posts, angle-iron frame, mismatched roof sheets, an old banner as a side screen.
S('carport', { size: [3.3, 2.5, 5.8], collide: [0.06, 0.06, -1.45, -2.7], posts: [[-1.45, -2.7], [1.45, -2.7], [-1.45, 2.7], [1.45, 2.7]] }, (g, lod, R) => {
  const c = hex(0x5a5048), hy = (z) => 2.12 + (z + 2.7) / 5.4 * 0.28;
  if (lod === 2) { g.quad('metal_paint', [-1.65, hy(-2.9), -2.9], [-1.65, hy(2.9), 2.9], [1.65, hy(2.9), 2.9], [1.65, hy(-2.9), -2.9], { color: [0.17, 0.18, 0.17] }); g.quad('metal_paint', [-1.65, hy(-2.9) - 0.02, -2.9], [1.65, hy(-2.9) - 0.02, -2.9], [1.65, hy(2.9) - 0.02, 2.9], [-1.65, hy(2.9) - 0.02, 2.9], { color: [0.3, 0.28, 0.26] }); for (const x of [-1.45, 1.45]) for (const z of [-2.7, 2.7]) rib(g, [x, 0, z], [x, hy(z), z], 0.08, c); return; }
  for (const x of [-1.45, 1.45]) for (const z of [-2.7, 2.7]) { if (lod) g.cyl('metal_paint', x, z, 0, hy(z), 0.03, 0.03, { seg: 3, color: c }); else { g.push(M.mul(M.translate(x, 0, z), M.rotZ(x * 0.012))); ptube(g, R, 0, [0, 0, 0], [0, hy(z), 0], 0.03, c, { step: 0.8, seg: 5, rust: 0.7 }); rustFoot(g, R, 0, 0, 0, 0.03, 0.35, 5); g.pop(); } }
  const sheets = lod ? [[-1.65, 1.65, 'metal_corrugated', [0.95, 0.92, 0.88]]] : [[-1.65, -0.55, 'metal_corrugated', [1.0, 0.98, 0.95]], [-0.6, 0.52, 'metal_rust', [0.9, 0.8, 0.72]], [0.47, 1.65, 'metal_corrugated', [0.7, 0.85, 1.0]]];
  sheets.forEach(([a, b, m, col], i) => { const o = i * 0.012, z0 = -2.95 + (i === 1 ? 0.15 : 0), z1 = 2.95 - (i === 2 ? 0.3 : 0); g.quad(m, [a, hy(z0) + 0.04 + o, z0], [a, hy(z1) + 0.04 + o, z1], [b, hy(z1) + 0.04 + o, z1], [b, hy(z0) + 0.04 + o, z0], { color: col }); g.quad(m, [b, hy(z0) + 0.035 + o, z0], [b, hy(z1) + 0.035 + o, z1], [a, hy(z1) + 0.035 + o, z1], [a, hy(z0) + 0.035 + o, z0], { color: sc(col, 0.6) }); });
  for (const x of [-1.45, 0, 1.45]) g.bar(lod ? 'metal_paint' : 'metal_rust', [x, hy(-2.7), -2.7], [x, hy(2.7), 2.7], 0.022, 0.022, { seg: lod ? 3 : 4, color: lod ? c : RUSTC });
  if (lod) return;
  for (const z of [-2.7, -0.9, 0.9, 2.7]) g.bar('metal_rust', [-1.45, hy(z) + 0.02, z], [1.45, hy(z) + 0.02, z], 0.018, 0.018, { seg: 4, color: RUSTC });
  for (const [x, z, s] of [[-1.45, -2.7, 1], [1.45, -2.7, 1], [-1.45, 2.7, -1], [1.45, 2.7, -1]]) g.bar('metal_rust', [x, hy(z) - 0.5, z], [x, hy(z + s * 0.5), z + s * 0.5], 0.014, 0.014, { seg: 3, color: RUSTC });
  g.quad('cloth', [-1.46, 0.5, -2.6], [-1.46, 0.45, 0.6], [-1.46, 1.95, 0.6], [-1.46, 2.0, -2.6], { color: [0.2, 0.27, 0.36] }); g.quad('cloth', [-1.465, 1.0, -2.0], [-1.465, 1.0, -0.2], [-1.465, 1.6, -0.2], [-1.465, 1.6, -2.0], { color: [0.38, 0.4, 0.42] });
  g.box('planks', 0.9, 0, -2.6, 1.35, 0.5, -1.9, { color: [1.2, 1.1, 0.95], skip: 'y' }); sweep(g, 'rubber', arc([0.5, 0.3, -2.62], [0.3, 0, 0], [0, 0.3, 0.05], 0, TAU, 8), 0.08, { seg: 5 });   // crate and a spare tyre against the back
});

// -------------------------------------------------------------------------------------------------------------- playground
// Soviet-era steel-tube play equipment, repainted many times in primary colours.
const [P_RED, P_BLUE, P_YEL, P_GRN] = PRIM;
const play = (g, R, lod, a, b, r, col, o = {}) => ptube(g, R, lod, a, b, r, col, { seg: 5, step: 0.6, chip: 0.2, rust: 0.35, under: R.pick(PRIM), ...o });
S('play_swing', { size: [2.9, 2.3, 1.9], collide: [1.4, 0.9] }, (g, lod, R) => {
  for (const s of [-1, 1]) for (const z of [-0.85, 0.85]) play(g, R, lod, [s * 1.4, 0, z], [s * 1.25, 2.15, 0], 0.03, P_BLUE);
  play(g, R, lod, [-1.3, 2.15, 0], [1.3, 2.15, 0], 0.032, P_BLUE, { step: 0.9 });
  if (lod === 2) return;
  for (const s of [-1, 1]) { if (lod) continue; play(g, R, 0, [s * 1.36, 0.55, -0.63], [s * 1.36, 0.55, 0.63], 0.02, P_YEL, { step: 0.5 }); for (const z of [-0.85, 0.85]) rustFoot(g, R, s * 1.4, z, 0, 0.03, 0.3, 5); }
  for (const [x, ang, seat] of [[-0.55, 0.22, true], [0.55, -0.06, false]]) {
    g.push(M.mul(M.translate(x, 2.15, 0), M.rotX(ang)));
    for (const dx of [-0.2, 0.2]) { g.bar(lod ? 'metal_paint' : 'metal_rust', [dx, 0, 0], [dx, -1.68, 0], lod ? 0.02 : 0.011, lod ? 0.02 : 0.011, { seg: 3, color: lod ? DARK : RUSTC }); if (!lod) g.cyl('metal_rust', dx, 0, -0.05, 0.04, 0.045, 0.045, { seg: 5, color: RUSTC }); }
    if (seat) g.box('planks', -0.25, -1.72, -0.11, 0.25, -1.68, 0.11, { color: [1.4, 1.2, 0.9] }); else if (!lod) g.bar('metal_rust', [-0.2, -1.68, 0], [0.2, -1.68, 0], 0.011, 0.011, { seg: 3, color: RUSTC });   // the second seat is gone
    g.pop();
  }
});
S('play_slide', { size: [1.0, 2.5, 4.6], collide: [0.5, 2.2] }, (g, lod, R) => {
  // tower at z = -0.4..0.4, ladder on the -z side, chute running down toward +z
  const H = 1.45;
  for (const x of [-0.4, 0.4]) for (const z of [-0.4, 0.4]) play(g, R, lod, [x, 0, z], [x, lod === 2 ? H : H + 0.9, z], 0.026, P_RED);
  const ch = [[0.4, H], [1.2, H - 0.42], [2.6, 0.42], [3.3, 0.24], [3.8, 0.22]];
  for (let i = 0; i < ch.length - 1; i++) { const [z0, y0] = ch[i], [z1, y1] = ch[i + 1]; g.quad('street_iron', [-0.26, y0, z0], [0.26, y0, z0], [0.26, y1, z1], [-0.26, y1, z1], { color: [0.34, 0.35, 0.36] }); }
  if (lod === 2) return;
  g.box('planks', -0.42, H - 0.04, -0.42, 0.42, H, 0.42, { color: [1.3, 1.15, 0.9], skip: lod ? 'y' : '' });
  for (const x of [-0.26, 0.26]) { const lip = ch.map(([z, y]) => [x, y + 0.11, z]); if (lod) ribs(g, lip, 0.2, P_GRN, [1, 0, 0]); else { for (let i = 0; i < lip.length - 1; i++) g.quad('metal_rust', x < 0 ? [x, ch[i][1], ch[i][0]] : [x, ch[i + 1][1], ch[i + 1][0]], x < 0 ? [x, ch[i + 1][1], ch[i + 1][0]] : [x, ch[i][1], ch[i][0]], x < 0 ? [x, ch[i + 1][1] + 0.13, ch[i + 1][0]] : [x, ch[i][1] + 0.13, ch[i][0]], x < 0 ? [x, ch[i][1] + 0.13, ch[i][0]] : [x, ch[i + 1][1] + 0.13, ch[i + 1][0]], { color: rt(P_GRN) }); for (let i = 0; i < lip.length - 1; i++) g.quad('street_iron', [x, ch[i][1], ch[i][0]], [x, ch[i + 1][1], ch[i + 1][0]], [x, ch[i + 1][1] + 0.13, ch[i + 1][0]], [x, ch[i][1] + 0.13, ch[i][0]], { color: sc(P_GRN, 0.5) }); } }
  for (const x of [-0.4, 0.4]) { play(g, R, lod, [x, 0, -1.25], [x, H + 0.9, -0.4], 0.024, P_YEL); if (!lod) { play(g, R, 0, [x, H + 0.9, -0.4], [x, H + 0.9, 0.4], 0.022, P_RED, { step: 0.5 }); play(g, R, 0, [x, H + 0.45, -0.4], [x, H + 0.45, 0.4], 0.018, P_RED, { step: 0.5 }); g.bar('metal_paint', [x * 0.65, 0, 2.3], [x * 0.65, 0.6, 2.3], 0.02, 0.02, { seg: 4, color: P_GRN }); } }
  if (lod) return;
  for (let i = 1; i <= 6; i++) { const t = i / 7; g.bar('metal_paint', [-0.4, t * H, -1.25 + t * 0.52], [0.4, t * H, -1.25 + t * 0.52], 0.016, 0.016, { seg: 4, color: jit(R, i % 2 ? P_GRN : P_YEL, 0.1) }); }
  g.bar('metal_rust', [-0.26, 0.6, 2.3], [0.26, 0.6, 2.3], 0.018, 0.018, { seg: 4, color: RUSTC });
  for (const x of [-0.4, 0.4]) for (const z of [-0.4, 0.4]) rustFoot(g, R, x, z, 0, 0.026, 0.3, 5);
  g.box('metal_rust', -0.26, 0.3, 3.0, 0.26, 0.31, 3.4, { only: 'Y', color: RUSTC });                                                                      // rusted-through patch on the run-out
}, { amt: 0.22 });
S('play_ladder', { size: [1.1, 2.4, 2.6], collide: [0.5, 1.25] }, (g, lod, R) => {
  // two wall bars joined overhead by a horizontal ladder (monkey bars)
  for (const z of [-1.2, 1.2]) for (const x of [-0.45, 0.45]) play(g, R, lod, [x, 0, z], [x, 2.3, z], 0.028, P_BLUE);
  for (const x of [-0.45, 0.45]) play(g, R, lod, [x, 2.3, -1.2], [x, 2.3, 1.2], 0.028, P_BLUE, { step: 0.8 });
  if (lod === 2) return;
  const rung = (a, b, c) => g.bar('metal_paint', a, b, lod ? 0.025 : 0.016, lod ? 0.025 : 0.016, { seg: lod ? 3 : 4, color: c });
  for (const z of [-1.2, 1.2]) for (let i = 1; i <= (lod ? 3 : 6); i++) { const y = lod ? i * 0.6 : 0.05 + i * 0.32; rung([-0.45, y, z], [0.45, y, z], lod ? P_YEL : jit(R, [P_YEL, P_GRN, P_RED][i % 3], 0.1)); }
  for (let i = 1; i <= (lod ? 2 : 6); i++) { const z = lod ? -1.2 + i * 0.8 : -1.2 + i * 0.343; rung([-0.45, 2.3, z], [0.45, 2.3, z], lod ? P_YEL : jit(R, [P_YEL, P_GRN][i % 2], 0.1)); }
  if (!lod) for (const z of [-1.2, 1.2]) for (const x of [-0.45, 0.45]) rustFoot(g, R, x, z, 0, 0.028, 0.3, 5);
});
S('play_seesaw', { lods: 2, size: [0.6, 1.0, 3.1], collide: [0.3, 1.5] }, (g, lod, R) => {
  const piv = 0.52;
  for (const x of [-0.16, 0.16]) for (const z of [-0.22, 0.22]) play(g, R, lod, [x, 0, z], [x * 0.75, piv, 0], 0.024, P_GRN, { step: 0.3 });
  if (!lod) g.bar('metal_rust', [-0.17, piv, 0], [0.17, piv, 0], 0.022, 0.022, { seg: 5, color: RUSTC });
  g.push(M.mul(M.translate(0, piv + 0.04, 0), M.rotX(0.2)));
  for (const [a, b] of lod ? [[-1.5, 1.5]] : [[-1.5, -0.5], [-0.5, 0.6], [0.6, 1.5]]) g.box(lod ? 'metal_paint' : 'street_peel', -0.1, 0, a, 0.1, 0.045, b, { color: lod ? P_YEL : rt(jit(R, P_YEL, 0.1), 1.6), skip: (a > -1.5 ? 'z' : '') + (b < 1.5 ? 'Z' : '') });
  if (!lod) for (const s of [-1, 1]) { sweep(g, 'metal_rust', [[-0.13, 0.045, s * 1.05], [-0.13, 0.3, s * 1.05], [0.13, 0.3, s * 1.05], [0.13, 0.045, s * 1.05]], 0.014, { seg: 4, color: rt(P_RED) }); g.box('planks', -0.14, 0.045, s * 1.2, 0.14, 0.07, s * 1.48, { color: [1.3, 1.1, 0.9], skip: 'y' }); }
  g.pop();
  if (!lod) sweep(g, 'rubber', arc([0, -0.03, -1.5], [0.2, 0, 0], [0, 0.2, 0], 0, Math.PI, 5), 0.07, { seg: 4, up: [0, 0, 1] });                              // half-buried tyre as a bump stop
});
S('play_sandbox', { size: [2.6, 2.2, 2.6], collide: [1.3, 1.3] }, (g, lod, R) => {
  const cols = [P_RED, P_YEL, P_BLUE, P_GRN];
  if (lod === 2) { g.box('planks', -1.25, 0, -1.25, 1.25, 0.25, 1.25, { color: [1.4, 1.2, 0.9], skip: 'y' }); g.cyl('metal_paint', 0, 0, 1.75, 2.15, 0.85, 0.02, { seg: 5, color: P_RED }); g.cyl('metal_paint', 0, 0, 0, 1.75, 0.04, 0.04, { seg: 3, color: P_BLUE }); return; }
  const sides = [[-1.25, -1.25, 1.25, -1.2], [-1.25, 1.2, 1.25, 1.25], [-1.25, -1.2, -1.2, 1.2], [1.2, -1.2, 1.25, 1.2]];
  sides.forEach(([x0, z0, x1, z1], i) => { if (lod) { g.box('planks', x0, 0, z0, x1, 0.26, z1, { color: [1.4, 1.2, 0.9], skip: 'y' }); return; } const lw = x1 - x0 > z1 - z0; for (let k = 0; k < 2; k++) { const a = k / 2, b = (k + 1) / 2; g.box('street_peel', lw ? x0 + (x1 - x0) * a : x0, 0, lw ? z0 : z0 + (z1 - z0) * a, lw ? x0 + (x1 - x0) * b : x1, 0.26 - (i === 1 && k ? 0.05 : 0), lw ? z1 : z0 + (z1 - z0) * b, { color: rt(jit(R, cols[(i + k) % 4], 0.1), 1.5), skip: 'y' }); } });
  g.box('earth', -1.2, 0, -1.2, 1.2, 0.14, 1.2, { only: 'Y', color: [1.75, 1.6, 1.3] });
  if (!lod) { for (const [sx, sz] of [[-1, -1], [1, 1]]) g.prism('planks', sx * sz > 0 && sx < 0 ? [[-1.25, -1.25], [-1.25, -0.75], [-0.75, -1.25]] : [[1.25, 1.25], [1.25, 0.75], [0.75, 1.25]], 0.26, 0.29, { caps: 't', color: [1.4, 1.25, 1.0] });
    g.lathe('earth', 0.45, -0.4, [[0.3, 0.14], [0.2, 0.24], [0.0, 0.3]], { seg: 6, color: [1.7, 1.55, 1.25] }); g.cyl('plastic', -0.5, 0.5, 0.14, 0.3, 0.09, 0.11, { seg: 6, color: P_RED }); }
  // the "mushroom": steel umbrella on a post in the middle
  play(g, R, lod, [0, 0, 0], [0, 1.8, 0], 0.04, P_BLUE, { step: 0.6 }); g.cyl(lod ? 'metal_paint' : 'metal_rust', 0, 0, 1.75, 2.15, 0.9, 0.03, { seg: lod ? 6 : 10, color: lod ? P_RED : rt(P_RED) });
  if (!lod) { g.cyl('street_iron', 0, 0, 1.75, 2.14, 0.89, 0.03, { seg: 10, color: sc(P_RED, 0.45) }); for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.3; g.push(M.mul(M.translate(Math.cos(a) * 0.5, 1.975, Math.sin(a) * 0.5), M.mul(M.rotY(Math.PI / 2 - a), M.rotX(-1.14)))); disc(g, 'frame', 0, 0, 0.012, 0.09, 6, [0.9, 0.9, 0.85]); g.pop(); } }
});

// -------------------------------------------------------------------------------------------------- ground-level pieces
// Slab over the ariq at a gate: 1.5 m along the street, 1.2 m across the ditch (z). Concrete and steel-grate versions.
S('ariq_slab', { lods: 2, size: [1.5, 0.1, 1.2], walk: 0.09 }, (g, lod, R) => {
  if (lod) { g.box('concrete_cracked', -0.75, 0, -0.6, 0.75, 0.09, 0.6, { skip: 'y', color: [1.15, 1.12, 1.05] }); return; }
  for (const [a, b] of [[-0.75, -0.02], [0.01, 0.75]]) g.box('concrete_cracked', a, -0.03, -0.6, b, 0.09 - (a > 0 ? 0.012 : 0), 0.6, { skip: 'y', color: jit(R, [1.15, 1.12, 1.05], 0.06) });   // two planks, one settled
  for (const [x, z] of [[-0.55, -0.35], [-0.2, 0.35], [0.25, -0.35], [0.55, 0.35]]) sweep(g, 'metal_rust', [[x - 0.05, 0.07, z], [x - 0.03, 0.115, z], [x + 0.03, 0.115, z], [x + 0.05, 0.07, z]], 0.008, { seg: 3, color: RUSTC });
  g.push(M.mul(M.translate(0, 0.0905, 0), M.rotX(-Math.PI / 2))); blotch(g, R, 'earth', -0.35, 0.1, 0, 0.22, 0.3, [0.8, 0.75, 0.65]); blotch(g, R, 'earth', 0.5, -0.3, -0.011, 0.15, 0.2, [0.7, 0.66, 0.6]); g.pop();
}, { splash: 0 });
S('ariq_grate', { lods: 2, size: [1.5, 0.08, 1.2], walk: 0.06 }, (g, lod, R) => {
  const c = [0.2, 0.19, 0.18];
  if (lod) { g.box('metal_paint', -0.75, 0, -0.6, 0.75, 0.06, 0.6, { skip: 'y', color: c }); return; }
  for (const [x0, z0, x1, z1] of [[-0.75, -0.6, 0.75, -0.55], [-0.75, 0.55, 0.75, 0.6], [-0.75, -0.55, -0.7, 0.55], [0.7, -0.55, 0.75, 0.55]]) g.box('metal_rust', x0, 0, z0, x1, 0.06, z1, { color: rt(c), skip: 'y' });
  for (let i = 0; i < 23; i++) { const x = -0.67 + i * 0.061; rib(g, [x, 0.055, -0.55], [x + (i === 9 ? 0.03 : 0), 0.055 - (i === 9 ? 0.02 : 0), 0.55], 0.03, i % 4 === 1 ? [0.3, 0.2, 0.14] : c, [0, 1, 0]); }
  for (const z of [-0.2, 0.2]) g.box('metal_rust', -0.7, 0.01, z - 0.02, 0.7, 0.045, z + 0.02, { color: RUSTC, skip: 'xXy' });
  g.box('metal_dark', -0.7, -0.25, -0.55, 0.7, -0.24, 0.55, { only: 'Y' });
}, { splash: 0 });
// Cast-iron manhole cover in a concrete collar, flush with the paving.
S('manhole', { lods: 2, size: [0.9, 0.03, 0.9] }, (g, lod, R) => {
  const c = [0.5, 0.44, 0.4];
  g.push(M.rotX(-Math.PI / 2));
  disc(g, 'concrete_cracked', 0, 0, 0.008, 0.45, lod ? 8 : 12, [1.0, 0.97, 0.9]); disc(g, lod ? 'metal_paint' : 'metal_rust', 0, 0, 0.016, 0.33, lod ? 8 : 12, lod ? sc(c, 0.5) : c);
  if (!lod) { ring2(g, 0, 0, 0.345, 12, 0.03, [0.25, 0.23, 0.22]); for (const r of [0.12, 0.24]) ribs(g, arc([0, 0, 0.022], [r, 0, 0], [0, r, 0], 0, TAU, 10), 0.022, [0.3, 0.27, 0.25]);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.2; rib(g, [Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.022], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.022], 0.022, [0.3, 0.27, 0.25]); }
    for (const s of [-1, 1]) patch(g, s * 0.27 - 0.02, -0.012, s * 0.27 + 0.02, 0.012, 0.024, [0.02, 0.02, 0.02], 'frame'); }
  g.pop();
}, { splash: 0 });
// Fire hydrant stub: red standpipe with two capped outlets, paint burnt off by the sun.
S('hydrant', { lods: 2, size: [0.5, 0.8, 0.35], collide: [0.15] }, (g, lod, R) => {
  const red = hex(0xb8281e), m = lod ? 'metal_paint' : 'metal_rust', c = lod ? red : rt(red, 1.9), seg = lod ? 5 : 8;
  g.push(M.rotZ(0.03));
  g.lathe(m, 0, 0, lod ? [[0.11, 0], [0.085, 0.1], [0.085, 0.6], [0.0, 0.78]] : [[0.14, 0], [0.14, 0.035], [0.09, 0.05], [0.085, 0.56], [0.11, 0.58], [0.11, 0.62], [0.08, 0.7], [0.03, 0.74], [0.03, 0.79], [0.0, 0.79]], { seg, color: c });
  for (const s of [-1, 1]) { sweep(g, m, [[s * 0.06, 0.42, 0], [s * 0.17, 0.42, 0], [s * 0.2, 0.42, 0]], [0.05, 0.05, 0.06], { seg: lod ? 4 : 6, caps: 'e', color: lod ? red : rt(sc(red, 0.8), 1.9) }); }
  if (lod) { g.pop(); return; }
  sweep(g, 'metal_rust', [[0, 0.42, 0.06], [0, 0.42, 0.14]], [0.06, 0.07], { seg: 6, caps: 'e', color: rt(sc(red, 0.8), 1.9) });
  for (const [x, z] of [[0.11, 0], [-0.11, 0], [0, 0.11], [0, -0.11]]) g.cyl('metal_rust', x, z, 0.035, 0.06, 0.015, 0.015, { seg: 4, caps: 't', color: RUSTC });
  sweep(g, 'metal_rust', [[0.2, 0.4, 0.02], [0.17, 0.26, 0.05], [0.1, 0.3, 0.08], [0.085, 0.38, 0.03]], 0.006, { seg: 3, color: [0.6, 0.55, 0.5] });
  g.pop();
});
// Entrance to a pedestrian underpass or metro station: stair between low granite walls under a barrel vault of polycarbonate
// on steel arches, 12 x 6 m. The long axis runs along x (parallel to the road); the open end is at +x and the stair goes down
// toward -x. The ground must be cut out over `pit`.
const VX = [-6, -4, -2, 0, 2, 4, 6], vault = (a) => [1.08 + 2.25 * Math.sin(a), 2.85 * Math.cos(a)];
function canopy(g, lod, R, metro) {
  const gran = [0.5, 0.23, 0.21], pc = [0.3, 0.345, 0.375], steel = hex(0x8a9094), na = lod === 2 ? 4 : lod ? 6 : 8;
  const A = Array.from({ length: na + 1 }, (_, i) => vault(Math.PI * i / na));
  const bays = lod ? [[-6.1, 6.1]] : VX.slice(0, -1).map((x, i) => [x - (i ? 0 : 0.1), VX[i + 1] + (i === 5 ? 0.1 : 0)]);
  for (const [x0, x1] of bays) for (let i = 0; i < na; i++) { if (!lod && x0 === 0 && i === 5) continue; g.quad('street_polycarb', [x0, A[i][0] + 0.05, A[i][1]], [x1, A[i][0] + 0.05, A[i][1]], [x1, A[i + 1][0] + 0.05, A[i + 1][1]], [x0, A[i + 1][0] + 0.05, A[i + 1][1]], { color: lod ? pc : jit(R, x0 === 2 && i === 1 ? sc(pc, 0.7) : pc, 0.07) }); }
  for (const s of [-1, 1]) g.box('marble', -6, 0, s > 0 ? 2.7 : -3.0, 6, 1.0, s > 0 ? 3.0 : -2.7, { color: gran, skip: lod === 2 ? 'yxX' + (s > 0 ? 'z' : 'Z') : 'y' });
  g.box('marble', -6, 0, -2.7, -5.7, 1.0, 2.7, { color: gran, skip: lod === 2 ? 'yzZX' : 'yzZ' });
  if (lod === 2) return;
  for (let i = 1; i < na; i++) g.tri('street_polycarb', [-6, 1.08, 2.85], [-6, A[i + 1][0], A[i + 1][1]], [-6, A[i][0], A[i][1]], { color: sc(pc, 0.9) });   // glazed end
  for (const x of lod ? [-6, -2, 2, 6] : VX) sweep(g, 'metal_paint', A.map(([y, z]) => [x, y, z]), 0.045, { seg: lod ? 3 : 4, color: steel });
  // the stair pit: steps down from x = 4.5, landing, the dark mouth of the tunnel
  const n = 18, rise = 0.16, go = 0.33, xb = 4.5 - n * go, yb = -n * rise;
  if (lod) { g.quad('concrete', [4.5, 0, 2.7], [4.5, 0, -2.7], [xb, yb, -2.7], [xb, yb, 2.7], { color: [1.1, 1.08, 1.0] }); }
  else for (let i = 0; i < n; i++) g.box('concrete', 4.5 - (i + 1) * go, -(i + 1) * rise - 0.05, -2.7, 4.5 - i * go, -(i + 1) * rise, 2.7, { only: 'YX', color: jit(R, [1.15, 1.12, 1.05], 0.04) });
  g.quad('concrete', [xb, yb, 2.7], [xb, yb, -2.7], [-5.7, yb, -2.7], [-5.7, yb, 2.7], { color: [0.95, 0.93, 0.88] });
  for (const s of [-1, 1]) g.quad('tiles_floor', s > 0 ? [4.5, yb, 2.7] : [-5.7, yb, -2.7], s > 0 ? [-5.7, yb, 2.7] : [4.5, yb, -2.7], s > 0 ? [-5.7, 0, 2.7] : [4.5, 0, -2.7], s > 0 ? [4.5, 0, 2.7] : [-5.7, 0, -2.7], { color: [1.1, 1.05, 0.95] });
  g.quad('tiles_floor', [-5.7, yb, 2.7], [-5.7, yb, -2.7], [-5.7, 0, -2.7], [-5.7, 0, 2.7], { color: [1.0, 0.96, 0.88] }); g.quad('metal_dark', [-5.69, yb, 2.2], [-5.69, yb, -2.2], [-5.69, yb + 2.4, -2.2], [-5.69, yb + 2.4, 2.2]);
  if (lod) { if (metro) metroSign(g, lod); return; }
  for (const s of [-1, 1]) g.box('marble', -6.05, 1.0, s > 0 ? 2.65 : -3.05, 6.05, 1.08, s > 0 ? 3.05 : -2.65, { color: sc(gran, 0.85) }); g.box('marble', -6.05, 1.0, -2.65, -5.65, 1.08, 2.65, { color: sc(gran, 0.85), skip: 'zZ' });
  for (const a of [Math.PI / 2, Math.PI * 0.27, Math.PI * 0.73]) { const [y, z] = vault(a); g.bar('metal_paint', [-6, y - 0.03, z * 0.985], [6, y - 0.03, z * 0.985], 0.03, 0.03, { seg: 4, color: steel }); }
  for (const z of [-2.62, 0, 2.62]) {                                                                                     // handrails
    ptube(g, R, 0, [4.4, 0.9, z], [xb, yb + 0.9, z], 0.022, hex(0x9aa0a4), { seg: 4, step: 1.5, rust: 0.3 }); g.bar('metal_paint', [xb, yb + 0.9, z], [-5.6, yb + 0.9, z], 0.022, 0.022, { seg: 4, color: hex(0x9aa0a4) });
    if (!z) for (let i = 0; i <= 3; i++) { const x = 4.4 - i * 1.95; g.bar('metal_paint', [x, -(4.5 - x) / go * rise - 0.05, 0], [x, -(4.5 - x) / go * rise + 0.9, 0], 0.02, 0.02, { seg: 4, color: hex(0x9aa0a4) }); }
  }
  g.box('marble', 4.5, -0.06, -2.7, 4.8, 0.0, 2.7, { only: 'Y', color: [1.3, 1.2, 1.1] });                                                                  // threshold strip
  g.push(M.mul(M.translate(-5.69, 0, 0), M.rotY(Math.PI / 2))); signQ(g, metro ? 'METRO' : 'CHIQISH', -0.8, yb + 2.45, 0.8, yb + 2.85, 0.01); g.pop();
  for (const [x, zs] of [[-1, 1], [3, -1]]) { g.push(M.mul(M.translate(x, 0, zs * 3.003), M.rotY(zs > 0 ? 0 : Math.PI))); blotch(g, R, 'concrete', 0, 0.3, 0, 0.5, 0.25, [0.9, 0.85, 0.8]); g.box('frame', 0.9, 0.35, 0, 1.3, 0.85, 0.003, { only: 'Z', color: [0.85, 0.83, 0.76] }); g.pop(); }
  if (metro) metroSign(g, lod);
}
function metroSign(g, lod) {
  const red = hex(0xb3261e);
  g.cyl('metal_paint', 6.6, 3.4, 0, 3.4, 0.06, 0.05, { seg: lod ? 3 : 6, color: hex(0x8a9094) });
  g.box('metal_paint', 6.52, 3.4, 2.6, 6.68, 4.1, 4.2, { color: red, skip: lod ? 'y' : '' });
  for (const s of [1, -1]) { g.push(M.mul(M.translate(6.6 + s * 0.082, 0, 3.4), M.rotY(s * Math.PI / 2))); signQ(g, 'METRO', -0.78, 3.55, 0.78, 3.94, 0.002); g.pop(); }
  if (lod) return;
  g.cyl('concrete', 6.6, 3.4, 0, 0.1, 0.2, 0.17, { seg: 6, caps: 't' });
  g.push(M.mul(M.translate(6.07, 0, 0), M.rotY(Math.PI / 2))); g.box('metal_paint', -1.25, 2.68, -0.03, 1.25, 3.3, 0, { color: red }); signQ(g, 'METRO', -1.2, 2.7, 1.2, 3.28, 0.004); g.pop();           // board over the entrance arch
}
const CANOPY = { size: [12.2, 3.4, 6.2], walls: [[0, 2.85, 6, 0.15], [0, -2.85, 6, 0.15], [-5.85, 0, 0.15, 3]], pit: [-5.7, -2.7, 4.5, 2.7, 2.9], stair: [[4.5, 0], [-1.44, -2.88]] };
S('underpass_canopy', { ...CANOPY }, (g, lod, R) => canopy(g, lod, R, false), { splash: 0.25 });
S('metro_canopy', { ...CANOPY, size: [13.4, 4.1, 7.4] }, (g, lod, R) => canopy(g, lod, R, true), { splash: 0.25 });
