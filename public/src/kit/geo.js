// Kit geometry builder. Pure JavaScript (no three.js, no DOM): runs in the browser, in workers and under Node.
//
// A part is built by calling methods on a G; geometry is collected per material name. Units are metres, +y is up.
// Building parts use: origin at the centre of the footprint on the ground, +x along the facade, +z toward the FRONT.
// UVs are written in metres and divided by the material's tile size (materials.js), so textures need no repeat setting.
// Colours are linear multipliers on the material (1,1,1 = unchanged); vertex colours let one material serve many tints.
import { MATERIALS } from './materials.js';

// window panes by glass: 1 clear (becomes shards), 2 net curtain / lit blind (shards in front, the curtain stays), 0 the inner glass
// seen from inside (goes with the pane). See G._pane. glass_in is drawn as glass (one material, one draw): the name only marks it.
const PANE = { glass: 1, glass_warm: 1, glass_curtain: 2, glass_lit: 2, glass_in: 0 };
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];                   // 3x4 affine, row-major
function mul(a, b) {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  return o;
}
export const M = {
  translate: (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z],
  scale: (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0],
  rotY: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; },
  rotX: (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; },
  rotZ: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; },
  mul,
};
export function RNG(seed) {
  let s = seed >>> 0;
  const r = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (a, b) => a + (b - a) * r(); r.int = (a, b) => Math.floor(r.range(a, b + 1)); r.pick = (arr) => arr[Math.floor(r() * arr.length)]; r.chance = (p) => r() < p;
  return r;
}
export const hex = (h) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return [f((h >> 16) & 255), f((h >> 8) & 255), f(h & 255)]; };   // sRGB hex -> linear rgb
const WHITE = [1, 1, 1];

export class G {
  constructor() { this.b = new Map(); this.m = ID.slice(); this.stack = []; this.det = 1; this.tag = null; this.tagReg = null; }
  // piece tags: while g.tag is set, the vertices drawn are recorded as that piece's (per material: runs of [first vertex, tag
  // index]), so the world can hide one piece (a wall the player knocked down) without rebuilding. tagReg may be shared by
  // several builders so their indices agree: { list: [names], map: Map(name -> index) }.
  _tagId(t) { const R = this.tagReg || (this.tagReg = { list: [], map: new Map() }); let i = R.map.get(t); if (i === undefined) { i = R.list.length; R.list.push(t); R.map.set(t, i); } return i; }
  // ---- transform stack
  push(m) { this.stack.push(this.m); this.m = mul(this.m, m); this._det(); return this; }
  pop() { this.m = this.stack.pop(); this._det(); return this; }
  at(x, y, z, fn, ry = 0) { this.push(ry ? mul(M.translate(x, y, z), M.rotY(ry)) : M.translate(x, y, z)); fn(this); return this.pop(); }
  _det() { const m = this.m; this.det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]); }
  // remap: optional { material: 'material#tag' } applied to every piece drawn while it is set (the world tags lit materials
  // with the building's power district, e.g. glass_lit -> glass_lit#5); the base name before '#' must exist in MATERIALS
  _buf(k) { if (this.remap && this.remap[k] === null) return { p: [], n: [], uv: [], c: [], i: [], tile: [1, 1], runs: null, lt: null };   // remapped to nothing: not drawn
    if (this.remap && this.remap[k]) k = this.remap[k]; if (k === 'glass_in') k = 'glass'; let o = this.b.get(k); if (!o) { const base = k.split('#')[0]; if (!MATERIALS[base]) throw new Error('unknown material "' + k + '"'); o = { p: [], n: [], uv: [], c: [], i: [], tile: MATERIALS[base].tile || [1, 1], runs: null, lt: null }; this.b.set(k, o); }
    if (o.lt !== this.tag) { o.lt = this.tag; (o.runs || (o.runs = [])).push(o.p.length / 3, this.tag === null ? -1 : this._tagId(this.tag)); }
    return o; }
  _v(o, x, y, z, nx, ny, nz, u, v, col) {
    const m = this.m;
    o.p.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
    let ax = m[0] * nx + m[1] * ny + m[2] * nz, ay = m[4] * nx + m[5] * ny + m[6] * nz, az = m[8] * nx + m[9] * ny + m[10] * nz; const l = Math.hypot(ax, ay, az) || 1;
    o.n.push(ax / l, ay / l, az / l); o.uv.push(u / o.tile[0], v / o.tile[1]); o.c.push(col[0], col[1], col[2]);
    return o.p.length / 3 - 1;
  }
  _tri(o, a, b, c) { if (this.det < 0) o.i.push(a, c, b); else o.i.push(a, b, c); }

  // ---- primitives
  // Axis-aligned box. opts.only / opts.skip: faces by letter (x X = -x +x, y Y = bottom top, z Z = back front); opts.color [r,g,b];
  // opts.fit: UV 0..1 over each face instead of metres (multiplied by opts.uvs); opts.uvo [du, dv]: UV offset in metres.
  box(k, x0, y0, z0, x1, y1, z1, opts = {}) {
    if (this.pane && PANE[k] !== undefined) return this._pane(k, x0, y0, z0, x1, y1, z1, opts);
    const o = this._buf(k); const col = opts.color || WHITE; const only = opts.only, skip = opts.skip || ''; const du = opts.uvo ? opts.uvo[0] : 0, dv = opts.uvo ? opts.uvo[1] : 0;
    const F = [
      ['X', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], (p) => [-p[2], p[1]]],
      ['x', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], (p) => [p[2], p[1]]],
      ['Y', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], (p) => [p[0], -p[2]]],
      ['y', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], (p) => [p[0], p[2]]],
      ['Z', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], (p) => [p[0], p[1]]],
      ['z', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], (p) => [-p[0], p[1]]],
    ];
    const fuv = [[0, 0], [1, 0], [1, 1], [0, 1]]; const s = opts.uvs || 1;
    for (const [id, a, b, c, d, n, uvf] of F) {
      if (only ? !only.includes(id) : skip.includes(id)) continue;
      const P = [a, b, c, d]; const q = [];
      for (let i = 0; i < 4; i++) { const uv = opts.fit ? [fuv[i][0] * s * o.tile[0], fuv[i][1] * s * o.tile[1]] : uvf(P[i]); q.push(this._v(o, P[i][0], P[i][1], P[i][2], n[0], n[1], n[2], uv[0] + du, uv[1] + dv, col)); }
      this._tri(o, q[0], q[1], q[2]); this._tri(o, q[0], q[2], q[3]);
    }
    return this;
  }
  // A smashed window (grid.js assemble sets g.pane = { cleared, remap } for its piece): the pane keeps its place and size, its glass
  // turns into jagged shards (fitted to the pane), or goes once cleared out; a net curtain or a lit blind stays, hung just behind
  // where the glass was (drawn with the piece's own remap, so a lit one keeps its power district). The inner glass (glass_in, the
  // pane's face seen from the room) goes with the pane. Frames, sills and grilles are drawn as they are.
  _pane(k, x0, y0, z0, x1, y1, z1, opts) {
    const P = this.pane, r = this.remap, kind = PANE[k]; this.pane = null;
    const d = [x1 - x0, y1 - y0, z1 - z0], a = d.indexOf(Math.min(...d)), L = 'XYZ'[a], only = opts.only && !opts.only.toUpperCase().includes(L) ? opts.only : opts.only && !opts.only.includes(L) ? L.toLowerCase() : L;
    const sh = (v) => { const o = [x0, y0, z0, x1, y1, z1]; o[a] -= v; o[a + 3] -= v; return o; };
    if (kind === 2) { this.remap = P.remap; this.box(k, ...sh(0.035), opts); this.remap = r; }
    if (kind && !P.cleared) this.box('glass_broken', x0, y0, z0, x1, y1, z1, { ...opts, only, fit: true, uvs: 1, uvo: null });
    this.pane = P; return this;
  }
  // Free quad a, b, c, d (counter-clockwise seen from the front). opts.uv: four [u, v] in metres (default: fitted to edge lengths);
  // opts.double: also the back face; opts.color.
  quad(k, a, b, c, d, opts = {}) {
    const o = this._buf(k); const col = opts.color || WHITE;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    const w = Math.hypot(...e1), h = Math.hypot(...e2); const uv = opts.uv || [[0, 0], [w, 0], [w, h], [0, h]]; const P = [a, b, c, d]; const q = [];
    for (let i = 0; i < 4; i++) q.push(this._v(o, P[i][0], P[i][1], P[i][2], n[0], n[1], n[2], uv[i][0], uv[i][1], col));
    this._tri(o, q[0], q[1], q[2]); this._tri(o, q[0], q[2], q[3]);
    if (opts.double) { const r = []; for (let i = 0; i < 4; i++) r.push(this._v(o, P[i][0], P[i][1], P[i][2], -n[0], -n[1], -n[2], uv[i][0], uv[i][1], col)); this._tri(o, r[0], r[2], r[1]); this._tri(o, r[0], r[3], r[2]); }
    return this;
  }
  tri(k, a, b, c, opts = {}) {
    const o = this._buf(k); const col = opts.color || WHITE;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    const uv = opts.uv || [[0, 0], [Math.hypot(...e1), 0], [0, Math.hypot(...e2)]]; const P = [a, b, c];
    const q = P.map((p, i) => this._v(o, p[0], p[1], p[2], n[0], n[1], n[2], uv[i][0], uv[i][1], col)); this._tri(o, q[0], q[1], q[2]);
    if (opts.double) { const r = P.map((p, i) => this._v(o, p[0], p[1], p[2], -n[0], -n[1], -n[2], uv[i][0], uv[i][1], col)); this._tri(o, r[0], r[2], r[1]); }
    return this;
  }
  // Cylinder / cone / frustum along +y from y0 to y1 at (x, z). opts: seg (8), caps 'tb' (default none), color, arc [a0, a1] radians.
  cyl(k, x, z, y0, y1, r0, r1 = r0, opts = {}) {
    const o = this._buf(k); const col = opts.color || WHITE; const seg = opts.seg || 8; const a0 = opts.arc ? opts.arc[0] : 0, a1 = opts.arc ? opts.arc[1] : Math.PI * 2;
    const slope = (r0 - r1) / (y1 - y0 || 1); const ring = [];
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (a1 - a0) * i / seg, c = Math.cos(a), s = Math.sin(a); const nl = Math.hypot(1, slope); const u = a * Math.max(r0, r1);
      ring.push([this._v(o, x + c * r0, y0, z + s * r0, c / nl, slope / nl, s / nl, u, 0, col), this._v(o, x + c * r1, y1, z + s * r1, c / nl, slope / nl, s / nl, u, y1 - y0, col)]);
    }
    for (let i = 0; i < seg; i++) { const [a, b] = ring[i], [c, d] = ring[i + 1]; this._tri(o, a, b, d); this._tri(o, a, d, c); }
    for (const cap of opts.caps || '') {
      const top = cap === 't', y = top ? y1 : y0, r = top ? r1 : r0; if (r <= 0) continue;
      const cc = this._v(o, x, y, z, 0, top ? 1 : -1, 0, 0, 0, col); const vs = [];
      for (let i = 0; i <= seg; i++) { const a = a0 + (a1 - a0) * i / seg; vs.push(this._v(o, x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0, top ? 1 : -1, 0, Math.cos(a) * r, Math.sin(a) * r, col)); }
      for (let i = 0; i < seg; i++) { if (top) this._tri(o, cc, vs[i + 1], vs[i]); else this._tri(o, cc, vs[i], vs[i + 1]); }
    }
    return this;
  }
  // Round bar between two points (pipes, rails, cables, branches). r1 defaults to r0.
  bar(k, a, b, r0, r1 = r0, opts = {}) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const L = Math.hypot(...d); if (L < 1e-6) return this;
    const yaw = Math.atan2(d[0], d[2]), pitch = Math.acos(Math.max(-1, Math.min(1, d[1] / L)));
    this.push(mul(M.translate(a[0], a[1], a[2]), mul(M.rotY(yaw), M.rotX(pitch)))); this.cyl(k, 0, 0, 0, L, r0, r1, opts); return this.pop();
  }
  // Surface of revolution about the y axis at (x, z): profile = [[r, y], ...] from bottom to top (domes, finials, urns).
  lathe(k, x, z, profile, opts = {}) {
    const o = this._buf(k); const col = opts.color || WHITE; const seg = opts.seg || 16; const rows = [];
    let vlen = 0;
    for (let j = 0; j < profile.length; j++) {
      const [r, y] = profile[j]; const pr = profile[Math.max(0, j - 1)], nx = profile[Math.min(profile.length - 1, j + 1)];
      const dr = nx[0] - pr[0], dy = nx[1] - pr[1], l = Math.hypot(dr, dy) || 1; const nr = dy / l, ny = -dr / l;
      if (j) vlen += Math.hypot(r - profile[j - 1][0], y - profile[j - 1][1]);
      const row = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); row.push(this._v(o, x + c * r, y, z + s * r, c * nr, ny, s * nr, a * (opts.ur || 1), vlen, col)); }
      rows.push(row);
    }
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) { const a = rows[j][i], b = rows[j + 1][i], c = rows[j][i + 1], d = rows[j + 1][i + 1]; this._tri(o, a, b, d); this._tri(o, a, d, c); }
    return this;
  }
  // Prism: a convex or simple polygon outline [[x, z], ...] (counter-clockwise seen from above) extruded from y0 to y1.
  // opts.caps 'tb' adds top/bottom fans (convex outlines only); opts.color.
  prism(k, outline, y0, y1, opts = {}) {
    const n = outline.length; let u = 0;
    for (let i = 0; i < n; i++) {
      const a = outline[i], b = outline[(i + 1) % n]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.quad(k, [b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], { color: opts.color, uv: [[u + L, y0], [u, y0], [u, y1], [u + L, y1]] }); u += L;
    }
    const o = this._buf(k), col = opts.color || WHITE;
    for (const cap of opts.caps || '') {
      const top = cap === 't', y = top ? y1 : y0; const vs = outline.map((p) => this._v(o, p[0], y, p[1], 0, top ? 1 : -1, 0, p[0], p[1], col));
      for (let i = 1; i < n - 1; i++) { if (top) this._tri(o, vs[0], vs[i + 1], vs[i]); else this._tri(o, vs[0], vs[i], vs[i + 1]); }
    }
    return this;
  }
  // Copy another G (or a finished part) into this one under the current transform, optionally tinted.
  // only: a Set of material names the tint applies to (default: all).
  add(other, color = null, only = null) {
    const src = other instanceof G ? other.b : new Map(Object.entries(other.meshes).map(([k, v]) => [k, { p: v.pos, n: v.nor, uv: v.uv, c: v.col, i: v.idx, raw: true }]));
    for (const [k, s] of src) {
      const o = this._buf(k); const base = o.p.length / 3; const m = this.m; const nv = s.p.length / 3; const tc = color && (!only || only.has(k)) ? color : null;
      for (let i = 0; i < nv; i++) {
        const x = s.p[i * 3], y = s.p[i * 3 + 1], z = s.p[i * 3 + 2], nx = s.n[i * 3], ny = s.n[i * 3 + 1], nz = s.n[i * 3 + 2];
        o.p.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
        const ax = m[0] * nx + m[1] * ny + m[2] * nz, ay = m[4] * nx + m[5] * ny + m[6] * nz, az = m[8] * nx + m[9] * ny + m[10] * nz, l = Math.hypot(ax, ay, az) || 1;
        o.n.push(ax / l, ay / l, az / l); o.uv.push(s.uv[i * 2], s.uv[i * 2 + 1]);
        const cs = s.raw ? 1 / 127.5 : 1; o.c.push(s.c[i * 3] * cs * (tc ? tc[0] : 1), s.c[i * 3 + 1] * cs * (tc ? tc[1] : 1), s.c[i * 3 + 2] * cs * (tc ? tc[2] : 1));
      }
      for (let i = 0; i < s.i.length; i += 3) this._tri(o, base + s.i[i], base + s.i[i + 1], base + s.i[i + 2]);
    }
    return this;
  }
  get triangles() { let t = 0; for (const o of this.b.values()) t += o.i.length / 3; return t; }
  // Finished part: typed arrays per material + bounding box. Colours are stored as 0..255 with 255 = 2.0 (so tints up to 2x survive).
  part() {
    const meshes = {}; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let tris = 0;
    for (const [k, o] of this.b) {
      if (!o.i.length) continue;
      const pos = new Float32Array(o.p); for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) { if (pos[i + a] < lo[a]) lo[a] = pos[i + a]; if (pos[i + a] > hi[a]) hi[a] = pos[i + a]; }
      const col = new Uint8Array(o.c.length); for (let i = 0; i < col.length; i++) col[i] = Math.max(0, Math.min(255, Math.round(o.c[i] * 127.5)));
      meshes[k] = { pos, nor: new Float32Array(o.n), uv: new Float32Array(o.uv), col, idx: pos.length / 3 > 65535 ? new Uint32Array(o.i) : new Uint16Array(o.i) }; tris += o.i.length / 3;
      if (o.runs && o.runs.some((v, i) => i % 2 && v >= 0)) meshes[k].runs = new Int32Array(o.runs);
    }
    return { meshes, min: lo, max: hi, tris };
  }
}
