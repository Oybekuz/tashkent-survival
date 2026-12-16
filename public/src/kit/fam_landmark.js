// Landmark models of the city: the named places of world/meta.json "landmarks" whose map building carries spec.landmark = <key>
// (tilebuild.js; server/worldgen/s8buildings.go writes the key). Each landmark is one generator with use.landmark = its key:
// pickGenerator (grid.js) asks it first for that record and never offers it to any other building, so no other building changes.
// Reference notes: design/research/landmarks/NOTES.md (private).
//
// How a landmark is made (same rules as every family):
//   - the part a player walks into is grid pieces on the 1.5 m grid (walls, glass, doors, floors, furniture from room programmes):
//     at least an enterable, furnished ground floor inside the record's mask;
//   - the signature elements (sun-screens, colonnades, domes, bowls, upper storeys nobody reaches) are custom geometry drawn by
//     bp.draw, registered as a kit part 'lm_<key>' with player: false (viewer, glTF export), with their own collision
//     (bp.towerPhysics in the blueprint frame, the hook the TV tower uses) where a player can touch them;
//   - shapes follow the real outline (the map polygon, public data, below), inset so that everything stays inside the mask.
// A record whose grid size differs from the one recorded here (another map) is declined: the generic families draw it.
import { def } from './index.js';
import { M, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { Earcut } from '../../vendor/earcut.js';
import { CELL, defStyle, defGenerator, newBlueprint, perimeter } from './grid.js';
import { defProgram } from './furnish.js';

defMaterial('lm_glass', { color: [0.06, 0.09, 0.11], rough: 0.08, metal: 0.9 });                 // dark curtain glass behind screens and colonnades

// ------------------------------------------------------------------------------------------------------------------------------
// Map records: tile, record (x, z tile-local m, a rad, grid nx x nz) and the outline in world metres (world/meta.json landmarks)
// ------------------------------------------------------------------------------------------------------------------------------
export const LM_DATA = {
  hotel_uz: { tile: [1, -1], rec: { x: -1.1, z: 233.1, a: 1.485, nx: 60, nz: 25 }, poly: [233.2, -60.5, 248.5, -24.1, 248.7, -16.4, 239.9, 17.1, 258.2, 21.8, 268, -14, 273.6, -14.3, 272.5, -33.1, 264.1, -32.6, 248.8, -67.5] },
};

// ------------------------------------------------------------------------------------------------------------------------------
// Geometry helpers (blueprint frame: x along i, z along j, metres; y up from the record's pad)
// ------------------------------------------------------------------------------------------------------------------------------
// world outline -> blueprint frame (same transform as fam_tvtower.js towerToRecord, inverted)
export function toBp(D) {
  const { rec, tile, poly } = D, c = Math.cos(rec.a), s = Math.sin(rec.a), out = [];
  for (let i = 0; i < poly.length; i += 2) { const dx = poly[i] - tile[0] * 256 - rec.x, dz = poly[i + 1] - tile[1] * 256 - rec.z; out.push([c * dx + s * dz + rec.nx * CELL / 2, -s * dx + c * dz + rec.nz * CELL / 2]); }
  return out;
}
const area2 = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
export function inPoly(x, z, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < xi + (z - zi) * (xj - xi) / (zj - zi)) c = !c; } return c; }
// every edge moved inward by d (mitred corners); vertex i of the result belongs to vertex i of P
export function inset(P, d) {
  const n = P.length, sg = area2(P) > 0 ? 1 : -1, out = [];
  const nrm = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); return [-dz / L * sg, dx / L * sg]; };   // inward normal
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], n1 = nrm(a, b), n2 = nrm(b, c);
    const m = [n1[0] + n2[0], n1[1] + n2[1]], k = d / Math.max(0.25, (m[0] * n1[0] + m[1] * n1[1]));
    out.push([b[0] + m[0] * k, b[1] + m[1] * k]);
  }
  return out;
}
// edges with their outward normal: { a, b, L, u: unit along, n: unit outward }
export function facets(P) {
  const sg = area2(P) > 0 ? 1 : -1;
  return P.map((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); return { a, b, L, u: [dx / L, dz / L], n: [dz / L * sg, -dx / L * sg] }; });
}
// facet frame: local x along the edge from a, y up, local z outward
export const facetM = (f, y = 0) => [f.u[0], 0, f.n[0], f.a[0], 0, 1, 0, y, f.u[1], 0, f.n[1], f.a[1]];
// a wall quad on segment A-B from y0 to y1 facing n (outward unit [x, z])
export function wallQuad(g, mat, A, B, y0, y1, n, o = {}) {
  const cr = -(B[1] - A[1]) * n[0] + (B[0] - A[0]) * n[1] > 0;          // quad (A, B) faces (-dz, dx): flip when that is not n
  const [P, Q] = cr ? [A, B] : [B, A], L = Math.hypot(B[0] - A[0], B[1] - A[1]), u0 = o.u0 || 0;
  g.quad(mat, [P[0], y0, P[1]], [Q[0], y0, Q[1]], [Q[0], y1, Q[1]], [P[0], y1, P[1]], { color: o.color, uv: [[u0, y0], [u0 + L, y0], [u0 + L, y1], [u0, y1]] });
}
// side walls of an outline (outward) and its flat caps (earcut, any simple outline)
export function extrude(g, mat, P, y0, y1, o = {}) { for (const f of facets(P)) wallQuad(g, mat, f.a, f.b, y0, y1, f.n, o); }
export function cap(g, mat, P, y, up, o = {}) {
  const flat = []; for (const p of P) flat.push(p[0], p[1]); const t = Earcut.triangulate(flat, null, 2), col = o.color || [1, 1, 1];
  for (let k = 0; k < t.length; k += 3) {
    const A = P[t[k]], B = P[t[k + 1]], C = P[t[k + 2]], cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    const q = (cr < 0) === up ? [A, B, C] : [A, C, B];                  // +y normal: (B-A) x (C-A) has y = -cr
    g.tri(mat, [q[0][0], y, q[0][1]], [q[1][0], y, q[1][1]], [q[2][0], y, q[2][1]], { color: col, uv: q.map((p) => [p[0], p[1]]) });
  }
}
// collision in the blueprint frame, in the game's format (tilebuild.js towerPhysics): floors [cx, cz, ux, uz, hx, hz, y],
// ramps [cx, cz, ux, uz, hx, hz, ymid, gx, gz], segs [x0, z0, x1, z1, y0, y1, kind] (0 solid, 2 glass, 6 railing / low wall)
export class Phys {
  constructor() { this.floors = []; this.ramps = []; this.segs = []; }
  seg(a, b, y0, y1, kind = 0) { this.segs.push(r3(a[0]), r3(a[1]), r3(b[0]), r3(b[1]), r3(y0), r3(y1), kind); return this; }
  ring(P, y0, y1, kind = 0) { for (let i = 0; i < P.length; i++) this.seg(P[i], P[(i + 1) % P.length], y0, y1, kind); return this; }
  // a column / pier: square outline of half size h at (x, z), turned to the unit axis u
  post(x, z, h, y0, y1, u = [1, 0], hw = h) { const v = [-u[1], u[0]]; const c = (a, b) => [x + u[0] * a + v[0] * b, z + u[1] * a + v[1] * b]; return this.ring([c(-h, -hw), c(h, -hw), c(h, hw), c(-h, hw)], y0, y1); }
  floor(cx, cz, u, hx, hz, y) { this.floors.push(r3(cx), r3(cz), r3(u[0]), r3(u[1]), r3(hx), r3(hz), r3(y)); return this; }
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------------------------------------------------------------------------
// Grid helpers: the enterable part
// ------------------------------------------------------------------------------------------------------------------------------
// cells of the record whose four corners lie inside outline P (and inside the mask)
export function cellsIn(spec, P) {
  const { nx, nz, mask } = spec, m = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (mask[i + j * nx] && inPoly(i * CELL, j * CELL, P) && inPoly((i + 1) * CELL, j * CELL, P) && inPoly(i * CELL, (j + 1) * CELL, P) && inPoly((i + 1) * CELL, (j + 1) * CELL, P)) m[i + j * nx] = 1;
  return keepLargest(m, nx, nz);
}
export function keepLargest(m, nx, nz) {             // the largest 4-connected part of a cell mask (no islands to get lost in)
  const id = new Int32Array(nx * nz).fill(-1); let best = -1, bestN = 0, n = 0;
  for (let s = 0; s < nx * nz; s++) { if (!m[s] || id[s] >= 0) continue; const q = [s]; id[s] = n; let c = 0;
    while (q.length) { const p = q.pop(), i = p % nx, j = (p - i) / nx; c++; for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const t = a + b * nx; if (m[t] && id[t] < 0) { id[t] = n; q.push(t); } } }
    if (c > bestN) { bestN = c; best = n; } n++; }
  const out = new Uint8Array(nx * nz); for (let s = 0; s < nx * nz; s++) out[s] = id[s] === best && best >= 0 ? 1 : 0; return out;
}
// one-storey (or taller) enterable hall on cell mask fm: perimeter of `piece`, doors from o.doors (points [x, z] in metres: the
// outside wall nearest to each point becomes o.door), partitions o.cuts ([axis, index, door every n cells]) and room programmes
// (largest room o.main, the rest by size)
export function hall(spec, fm, o) {
  const { nx, nz } = spec, h = o.h || 4.5, bp = newBlueprint(nx, nz, o.style, 1, h);
  bp.seed = spec.seed; bp.basementTried = true; bp.roof = { type: o.roof || 'none' }; bp.base = o.base ?? 0.15; bp.stairStyle = 2;
  const L = bp.levels[0]; L.floor.set(fm);
  const walls = perimeter(L, nx, nz, fm, (i, j, axis, face, side) => (typeof o.piece === 'function' ? o.piece(i, j, axis, face, side) : o.piece || 'win_tall'));
  const at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && fm[i + j * nx];
  for (const [ax, k, every] of o.cuts || []) {           // a straight partition across the plan (axis 1: the line x = k cells)
    let run = [];
    const flush = () => { if (run.length > 1) { const d = new Set(); for (let t = Math.floor((every || 6) / 2); t < run.length; t += every || 6) d.add(run[t]); if (!d.size) d.add(run[run.length >> 1]);
      for (const w of run) L.walls.push(ax ? [k, w, 1, 0, d.has(w) ? 'door' : 'wall', null] : [w, k, 0, 0, d.has(w) ? 'door' : 'wall', null]); } run = []; };
    const len = ax ? nz : nx; for (let t = 0; t < len; t++) { const ok = ax ? at(k - 1, t) && at(k, t) : at(t, k - 1) && at(t, k); if (ok) run.push(t); else flush(); } flush();
  }
  const mid = (w) => (w[2] === 0 ? [(w[0] + 0.5) * CELL, w[1] * CELL] : [w[0] * CELL, (w[1] + 0.5) * CELL]);
  for (const p of o.doors || []) {
    let best = null, bd = 1e9; for (const w of walls) { if (w[4] === (o.door || 'door_glass')) continue; const m = mid(w), d = Math.hypot(m[0] - p[0], m[1] - p[1]); if (d < bd) { bd = d; best = w; } }
    if (best) best[4] = o.door || 'door_glass';
  }
  const main = o.main || 'lm_lobby', other = o.other || ((n) => (n <= 3 ? 'bath' : n <= 16 ? 'office' : 'storage'));
  bp.roomTypes = (k, rm, info) => { const t = [], big = info.filter((r) => !r.stair).sort((a, b) => b.n - a.n); let wc = 0;
    big.forEach((r, x) => { t[r.ri] = x === 0 ? main : r.n < 2 ? null : r.n <= 3 && wc++ ? 'storage' : other(r.n, r); }); return t; };
  return bp;
}
defProgram('lm_lobby', [['counter', 'free', 1, 2, 1], ['sofa', 'low', 2, 8, 0.95], ['armchair', 'low', 2, 8, 0.85], ['table_set', 'grid', 1, 2, 0.8], ['terrace_planter_black', 'free', 2, 6, 0.8], ['cabinet', 'wall', 0, 2, 0.4], ['retail_atm', 'wall', 0, 1, 0.5]]);
defProgram('lm_foyer', [['sofa', 'low', 1, 6, 0.8], ['mkt_bench', 'free', 2, 8, 0.9], ['counter', 'free', 0, 1, 0.6], ['cabinet', 'wall', 0, 2, 0.3]]);
defProgram('lm_hall', [['mkt_seats', 'free', 4, 40, 1]]);

// ------------------------------------------------------------------------------------------------------------------------------
// Registration
// ------------------------------------------------------------------------------------------------------------------------------
export const LANDMARKS = {};
// o.model(F) -> { draw(g, lod), phys? } from the outline alone (F = { P: outline in the blueprint frame, W, D }); o.grid(spec, F, model)
// -> the blueprint's grid part. The part 'lm_<key>' draws the custom geometry centred like a building part (viewer, export).
export function defLandmark(key, o) {
  const D = LM_DATA[key], F = { P: toBp(D), W: D.rec.nx * CELL, D: D.rec.nz * CELL, D0: D }; let model = null;
  const get = () => model || (model = o.model(F));
  LANDMARKS[key] = { key, F, get, height: o.height || 30 };
  def('lm_' + key, { kind: 'merge', lods: 3, player: false, size: [F.W, o.height || 30, F.D] }, (g, lod) => { g.push(M.translate(-F.W / 2, 0, -F.D / 2)); get().draw(g, lod); g.pop(); });
  defGenerator('lm_' + key, {
    use: { landmark: key },
    gen(spec) {
      if (spec.nx !== D.rec.nx || spec.nz !== D.rec.nz) return null;
      const m = get(), bp = o.grid(spec, F, m); if (!bp) return null;
      bp.landmark = key; bp.draw = (g, lod) => m.draw(g, lod);
      if (m.phys && m.phys.segs.length + m.phys.floors.length) { bp.towerPhysics = m.phys; bp.towerMatrix = M.translate(0, 0, 0); }
      return bp;
    },
  });
}

// ==============================================================================================================================
// Hotel Uzbekistan (1974): 17-storey slab bent toward Amir Timur Square (+z here), the full-height suspended sun-screen of
// precast frames with pointed arches over every bay of every storey, blind gables, a service block behind; the screen stands on
// pilotis over a recessed glass lobby.
// ==============================================================================================================================
defStyle('lm_hotel', { ext: 'concrete_precast', extTint: [1.08, 1.05, 0.98], int: 'plaster_white', plinth: 'concrete', plinthTint: [0.55, 0.55, 0.54], plinthH: 0.3,
  floor: 'marble', floorTint: [0.92, 0.9, 0.86], frames: [hex(0x2a2c2e)], glassLit: 0.3, window: { w: 1.2, h: 2.4, sill: 0.4 } });
const HOTEL = { y0: 4.65, st: 3.3, n: 16, bay: 3.0, screen: 1.0, top: 1.4, col: [1.3, 1.28, 1.22], gable: [1.18, 1.15, 1.1], soffit: [0.78, 0.77, 0.74] };
HOTEL.yt = HOTEL.y0 + HOTEL.st * HOTEL.n;
defLandmark('hotel_uz', {
  height: HOTEL.yt + 6,
  model(F) {
    const H = HOTEL, P1 = inset(F.P, 1.0), P2 = inset(F.P, 1.0 + H.screen), f1 = facets(P1), f2 = facets(P2);
    // outline indices: 0-1-2-3 the concave front (+z), 3-4 and 9-0 gables, 4-5 and 8-9 the back, 5-6-7-8 the service block
    const SCREEN = [0, 1, 2, 4, 8], GABLE = [3, 9], SLAB = [0, 1, 2, 3, 4, 5, 8, 9].map((i) => P1[i]), ANNEX = [5, 6, 7, 8].map((i) => P1[i]);
    const phys = new Phys(), cols = [];
    // pilotis: every second fin of the screen facets, and the gable corners
    for (const k of SCREEN) { const f = f1[k], nb = Math.max(1, Math.round(f.L / H.bay)); for (let b = 0; b <= nb; b += 2) cols.push([f, b * f.L / nb]); }
    for (const [f, u] of cols) { const x = f.a[0] + f.u[0] * u - f.n[0] * 0.4, z = f.a[1] + f.u[1] * u - f.n[1] * 0.4; phys.post(x, z, 0.2, 0, H.y0, f.u, 0.4); }
    function screen(g, lod, k) {
      const f = f1[k], nb = Math.max(1, Math.round(f.L / H.bay)), bw = f.L / nb, d = H.screen; g.push(facetM(f));
      for (let b = 0; b <= nb; b++) g.box('concrete_precast', b * bw - 0.16, H.y0 - 0.6, -d, b * bw + 0.16, H.yt, 0.02, { skip: 'yz', color: H.col });          // fins
      for (let s = 0; s <= H.n; s++) { const y = H.y0 + s * H.st; g.box('concrete_precast', 0, y - 0.18, -d, f.L, y + 0.22, 0.04, { skip: 'xXz' + (s === H.n ? 'Y' : ''), color: H.col }); }   // storey bands
      if (lod === 0) for (let s = 0; s < H.n; s++) for (let b = 0; b < nb; b++) arch(g, b * bw + 0.16, (b + 1) * bw - 0.16, H.y0 + s * H.st + 0.22, H.y0 + (s + 1) * H.st - 0.18);
      else for (let s = 0; s < H.n; s++) g.box('concrete_precast', 0, H.y0 + (s + 1) * H.st - 0.95, -0.12, f.L, H.y0 + (s + 1) * H.st - 0.18, 0, { only: 'Z', color: H.col.map((v) => v * 0.93) });
      g.box('concrete_precast', -0.1, H.yt, -d, f.L + 0.1, H.yt + H.top, 0.06, { skip: 'xXzy', color: H.col });                                                  // crown band
      g.pop();
      wallQuad(g, 'lm_glass', f2[k].a, f2[k].b, H.y0, H.yt, f2[k].n);                                                                                         // curtain glass behind
      if (lod === 0) for (let s = 0; s < H.n; s++) { const y = H.y0 + s * H.st; wallQuad(g, 'concrete', f2[k].a, f2[k].b, y, y + 0.9, f2[k].n.map((v) => v), { color: [0.62, 0.62, 0.6] }); }   // spandrels
    }
    // one cell's sun-screen: a panel over the cell with a pointed (equilateral) arch cut out of its lower edge, 0.15 m thick
    function arch(g, ua, ub, yb, yt) {
      const r = (ub - ua) / 2, ys = yt - 1.3, ya = yt - 0.28, n = 3, pts = [];
      for (let i = 0; i <= 2 * n; i++) { const u = ua + (ub - ua) * i / (2 * n), du = i <= n ? ub - u : u - ua, y = ys + Math.sqrt(Math.max(0, 4 * r * r - du * du)) / (Math.sqrt(3) * r) * (ya - ys); pts.push([u, Math.min(ya, y)]); }
      for (let i = 0; i < 2 * n; i++) {
        const [u0, c0] = pts[i], [u1, c1] = pts[i + 1];
        g.quad('concrete_precast', [u0, c0, 0], [u1, c1, 0], [u1, yt, 0], [u0, yt, 0], { color: HOTEL.col });
        g.quad('concrete_precast', [u0, c0, -0.15], [u1, c1, -0.15], [u1, c1, 0], [u0, c0, 0], { color: HOTEL.col.map((v) => v * 0.9) });
      }
      g.box('concrete_precast', ua, yb, -0.1, ub, yb + 0.45, 0, { only: 'ZY', color: HOTEL.col });                                                              // low sill panel
    }
    function draw(g, lod) {
      const H = HOTEL;
      if (lod >= 2) {                                                                                                            // far: the volume, its banding
        extrude(g, 'concrete_precast', SLAB, H.y0 - 0.6, H.yt + H.top, { color: H.col.map((v) => v * 0.82) }); cap(g, 'concrete_cracked', SLAB, H.yt + H.top, true, { color: [0.6, 0.6, 0.58] });
        extrude(g, 'concrete_precast', ANNEX, H.y0 - 0.6, H.yt + 4.5, { color: H.gable }); cap(g, 'concrete_cracked', ANNEX, H.yt + 4.5, true, { color: [0.6, 0.6, 0.58] });
        cap(g, 'concrete', SLAB, H.y0 - 0.6, false, { color: H.soffit });
        return;
      }
      for (const k of SCREEN) screen(g, lod, k);
      for (const k of GABLE) { const f = f1[k]; wallQuad(g, 'concrete_precast', f.a, f.b, H.y0 - 0.6, H.yt + H.top, f.n, { color: H.gable });
        if (!lod) { g.push(facetM(f)); for (const t of [0.2, 0.4, 0.6, 0.8]) g.box('concrete_precast', t * f.L - 0.2, H.y0, 0, t * f.L + 0.2, H.yt, 0.25, { skip: 'yz', color: H.gable.map((v) => v * 0.95) }); g.pop(); } }
      // service block: plain concrete with a glazed stair slot, up past the roof (lift machine rooms)
      for (const k of [4, 5, 6, 7]) { const f = f1[k]; if (k === 4) continue; wallQuad(g, 'concrete_precast', f.a, f.b, H.y0 - 0.6, H.yt + 4.5, f.n, { color: H.gable }); }
      { const f = f1[6], m = f.L / 2; g.push(facetM(f)); g.box('lm_glass', m - 1.2, H.y0 + 0.5, 0, m + 1.2, H.yt - 0.5, 0.03, { only: 'Z' }); if (!lod) for (let s = 0; s <= H.n; s++) g.box('concrete_precast', m - 1.3, H.y0 + s * H.st - 0.1, 0, m + 1.3, H.y0 + s * H.st + 0.15, 0.08, { skip: 'yz', color: H.gable }); g.pop(); }
      // soffit over the arcade, fascia, roof, roof plant
      cap(g, 'concrete', [...SLAB.slice(0, 6), ...ANNEX.slice(1, 3), ...SLAB.slice(6)], H.y0 - 0.6, false, { color: H.soffit });
      cap(g, 'concrete_cracked', SLAB, H.yt + H.top - 0.02, true, { color: [0.6, 0.6, 0.58] }); cap(g, 'concrete_cracked', ANNEX, H.yt + 4.5, true, { color: [0.6, 0.6, 0.58] });
      const c = SLAB.reduce((s, p) => [s[0] + p[0] / SLAB.length, s[1] + p[1] / SLAB.length], [0, 0]);
      g.box('concrete_precast', c[0] - 5, H.yt + H.top - 0.02, c[1] - 4, c[0] + 5, H.yt + H.top + 2.6, c[1] + 1, { skip: 'y', color: H.gable });
      // pilotis
      for (const [f, u] of cols) { g.push(M.mul(facetM(f), M.translate(u, 0, 0))); g.box('concrete_precast', -0.2, 0, -0.8, 0.2, H.y0 - 0.6, 0, { skip: 'yY', color: H.col }); g.pop(); }
    }
    return { draw, phys };
  },
  grid(spec, F) {
    const fm = cellsIn(spec, inset(F.P, 3.2)), c = F.P;
    // main door toward the square in the middle of the concave front, side doors at the wing ends, a service door at the back
    const mid = [(c[1][0] + c[2][0]) / 2, (c[1][1] + c[2][1]) / 2 - 3.2], we = [c[0][0] * 0.8 + c[1][0] * 0.2, c[0][1] * 0.8 + c[1][1] * 0.2 - 3], ee = [c[3][0] * 0.8 + c[2][0] * 0.2, c[3][1] * 0.8 + c[2][1] * 0.2 - 3];
    const back = [(c[6][0] + c[7][0]) / 2, c[6][1] + 3];
    const bp = hall(spec, fm, { style: 'lm_hotel', h: 4.5, piece: 'win_tall', doors: [mid, [mid[0] + 1.5, mid[1]], we, ee, back], cuts: [[1, 9, 4], [1, 51, 4], [0, 9, 6]], main: 'lm_lobby' });
    return bp;
  },
});
