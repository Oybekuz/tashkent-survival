// Tashkent metro: tunnels (twin single-track cells), underground stations (platform hall, stairs / escalators, vestibule with
// turnstiles, ticket office, staff rooms), portals (headwall, U-trench, ramps), at-grade and embankment track, viaducts and
// canal bridges, elevated stations, depot yard tracks, parked trains.
//
// Data: tile key `mt` (server/worldgen/metro.go -> world/metro/<tx>_<tz>.json, merged into the tile json by the loaders):
//   a: [{ p, pair, i0, x, z, y, g, gs, gm, sep, tx, tz, typ, own: [[k0, k1], ...] }]  window of one alignment piece, every 3 m,
//      world metres; y = rail top; typ 0 tunnel, 1 station hall, 2 open cut, 3 at grade, 4 embankment, 5 viaduct,
//      6 elevated station, 7 canal bridge; own = global segment ranges this tile draws (so neighbours meet exactly)
//   s: stations owned by this tile; t: parked trains; h: terrain holes [cx, cz, ux, uz, hx, hz]; y: yard tracks; o: openings
// buildMetro(mt, ctx) draws everything into ctx.g (tile-local metres) and adds gameplay records (walls, floors, stairs,
// containers, lights, terrain holes). Custom infrastructure: every piece here is player: false.
import { G, M, RNG, hex } from './geo.js';
import { def, PARTS } from './index.js';
import { defMaterial } from './materials.js';
import { FURN, FURN_LOOT } from './furniture.js';
import { Earcut } from '../../vendor/earcut.js';
import { stationStyle } from './metro_styles.js';

// ---------------------------------------------------------------------------------------------------- materials
defMaterial('metro_lining', { tex: 'concrete_wall_008', tile: [1.5, 2.4], color: [0.86, 0.85, 0.82] });   // tunnel rings
defMaterial('metro_bed', { tex: 'cracked_concrete', tile: [2.0, 2.0], color: [0.55, 0.53, 0.5] });            // track bed
defMaterial('metro_ballast', { tex: 'gravel_floor', tile: [1.6, 1.6], color: [0.72, 0.7, 0.66] });
defMaterial('metro_sleeper', { tex: 'concrete_wall_008', tile: [1.0, 1.0], color: [0.62, 0.6, 0.56] });
defMaterial('metro_stone', { tex: 'marble_01', tile: [1.6, 1.6] });                                        // station cladding (tinted)
defMaterial('metro_granite', { tex: 'marble_01', tile: [2.4, 2.4], color: [0.8, 0.79, 0.77] });             // polished granite floors (tinted)
defMaterial('metro_plaster', { tex: 'white_plaster_02', tile: [3.0, 3.0], color: [1.1, 1.08, 1.02] });
defMaterial('metro_rail', { color: [0.33, 0.31, 0.29], rough: 0.35, metal: 0.9 });
defMaterial('metro_ceil', { color: [1, 1, 1], rough: 0.85, metal: 0.0 });                                   // smooth painted hall ceilings / vaults
defMaterial('metro_paint', { color: [1, 1, 1], rough: 0.5, metal: 0.25 });
defMaterial('metro_glass', { color: [0.07, 0.10, 0.12], rough: 0.06, metal: 0.92, noCast: true });          // glazing lets the sun through
defMaterial('metro_amber', { color: [1, 1, 1], rough: 0.3, metal: 0.0, noCast: true });                       // amber glass candle tubes (Pushkin)
defMaterial('metro_slat', { tex: 'painted_metal_shutter', tile: [1.2, 1.2], color: [1, 1, 1], rough: 0.45, metal: 0.3 });      // linear metal slat ceiling (closed Halqa vaults)
defMaterial('metro_perf', { tex: 'gravel_floor', tile: [0.45, 0.45], color: [1, 1, 1], rough: 0.6 });               // perforated metal soffit panels (speckle)
defMaterial('metro_frost', { color: [1, 1, 1], rough: 0.7, metal: 0.0, noCast: true });                     // frosted roof glazing seen from below
defMaterial('metro_earth', { tex: 'sparse_grass', tile: [2.5, 2.5], color: [0.9, 0.88, 0.8] });
defMaterial('metro_train', { color: [1, 1, 1], rough: 0.45, metal: 0.3 });
defMaterial('metro_seat', { tex: 'denim_fabric', tile: [0.8, 0.8], color: [0.9, 0.9, 0.9] });

const D = 3.0, PLAT_H = 1.1, BED = -0.18;      // sample spacing, platform above rail top, walkable bed below rail top
const lin = (h) => hex(typeof h === 'string' ? parseInt(h.slice(1), 16) : h);
const HALL_LIFT = 1.45;          // station finishes are polished and lit: their tints are lifted (the scanned stone textures read dark underground)
const linH = (h) => mul(lin(h), HALL_LIFT);
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
// cell profile around one track (u lateral from the track centre, positive away from the other track; v above rail top):
// 5.2 m clear between the walls, crown 5.3 m over the rail top (Soviet-standard running tunnels: 5.1-5.6 m); with the 5.4 m
// track spacing (server/worldgen/metro.go mSEP) the central wall between the twin cells is 0.5 m thick
const CELL_IN = -2.45, CELL_WALK = -1.6, CELL_OUT = 2.75, SPRING = 3.9, CROWN = 5.3;
const WALK_TOP = PLAT_H;
function cellProfile(lod) {
  const n = lod ? 4 : 8, pts = [[CELL_WALK, BED], [CELL_OUT, BED], [CELL_OUT, SPRING]];
  const a = (CELL_OUT - CELL_IN) / 2, c = (CELL_OUT + CELL_IN) / 2, r = (a * a + (CROWN - SPRING) ** 2) / (2 * (CROWN - SPRING)), yc = CROWN - r, t0 = Math.atan2(SPRING - yc, a);
  for (let i = 1; i < n; i++) { const t = t0 + (Math.PI - 2 * t0) * i / n; pts.push([c + r * Math.cos(t), yc + r * Math.sin(t)]); }
  pts.push([CELL_IN, SPRING], [CELL_IN, WALK_TOP], [CELL_WALK, WALK_TOP], [CELL_WALK, BED]);
  return pts;
}
const CELL_PTS = [cellProfile(0), cellProfile(1)];
// materials per profile edge (index of the edge starting at point i)
function cellMat(i, n) { if (i === 0) return 'metro_bed'; if (i === n - 3) return 'metro_lining'; if (i === n - 2) return 'metro_bed'; if (i === n - 1) return 'metro_bed'; return 'metro_lining'; }

// ---------------------------------------------------------------------------------------------------- low-level emitters
// add a quad with an explicit wanted normal direction (winding fixed to match); uv per corner in metres
function q4(g, mat, a, b, c, d, n, uv, col) {
  const o = g._buf(mat), C = col || [1, 1, 1];
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const N = Array.isArray(n[0]) ? n : null, nn = N ? [N[0][0] + N[2][0], N[0][1] + N[2][1], N[0][2] + N[2][2]] : n;     // per-corner normals: their mean decides the winding
  const flip = cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2] < 0;
  const P = [a, b, c, d], U = uv || [[0, 0], [1, 0], [1, 1], [0, 1]];
  const v = P.map((p, i) => g._v(o, p[0], p[1], p[2], (N ? N[i] : n)[0], (N ? N[i] : n)[1], (N ? N[i] : n)[2], U[i][0], U[i][1], C));
  if (flip) { o.i.push(v[0], v[2], v[1], v[0], v[3], v[2]); } else { o.i.push(v[0], v[1], v[2], v[0], v[2], v[3]); }
}
// one strip between two rings: ring = [[x, y, z], ...] per profile point, nrm = per point normal, s0/s1 = chainage, pl = profile lengths
function strip(g, mats, R0, R1, N0, N1, s0, s1, pl, col, skip) {
  for (let i = 0; i < R0.length - 1; i++) {
    if (skip && skip(i)) continue;
    const m = typeof mats === 'string' ? mats : mats(i, R0.length - 1); if (!m) continue;
    const n = [N0[i], N0[i + 1], N1[i + 1], N1[i]].map((v, k) => v);
    const a = R0[i], b = R0[i + 1], c = R1[i + 1], d = R1[i];
    const avg = [(n[0][0] + n[1][0] + n[2][0] + n[3][0]), (n[0][1] + n[1][1] + n[2][1] + n[3][1]), (n[0][2] + n[1][2] + n[2][2] + n[3][2])];
    const o = g._buf(m), C = col ? (typeof col === 'function' ? col(i) : col) : [1, 1, 1];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = cr[0] * avg[0] + cr[1] * avg[1] + cr[2] * avg[2] < 0;
    const vs = [[a, n[0], s0, pl[i]], [b, n[1], s0, pl[i + 1]], [c, n[2], s1, pl[i + 1]], [d, n[3], s1, pl[i]]].map(([p, nn, u, w]) => g._v(o, p[0], p[1], p[2], nn[0], nn[1], nn[2], u, w, C));
    if (flip) o.i.push(vs[0], vs[2], vs[1], vs[0], vs[3], vs[2]); else o.i.push(vs[0], vs[1], vs[2], vs[0], vs[2], vs[3]);
  }
}
// profile (2D points) -> ring in tile space at a sample; lat(u) maps the profile u to the lateral offset; interior point for normals
function ring(S, k, pts, lat, sgn, inside) {
  const x = S.x(k), z = S.z(k), y = S.y(k), rx = -S.tz(k), rz = S.tx(k), R = [], N = [];
  const nrm2 = (i) => {          // averaged edge normals at point i, pointing toward `inside` in profile space (or away when inside = null)
    const acc = [0, 0];
    for (const j of [i - 1, i]) {
      if (j < 0 || j >= pts.length - 1) continue; const [u0, v0] = pts[j], [u1, v1] = pts[j + 1]; let nu = v1 - v0, nv = -(u1 - u0); const l = Math.hypot(nu, nv) || 1; nu /= l; nv /= l;
      const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2; if (inside && (inside[0] - mu) * nu + (inside[1] - mv) * nv < 0) { nu = -nu; nv = -nv; }
      acc[0] += nu; acc[1] += nv;
    }
    const l = Math.hypot(acc[0], acc[1]) || 1; return [acc[0] / l, acc[1] / l];
  };
  for (let i = 0; i < pts.length; i++) {
    const [u, v] = pts[i], L = lat(u, k); R.push([x + rx * L, y + v, z + rz * L]);
    const [nu, nv] = nrm2(i); N.push([rx * nu * sgn, nv, rz * nu * sgn]);
  }
  return [R, N];
}
// sharp (per-edge) normals: duplicate rings per edge handled by giving each edge its own normal
function ringEdges(S, k, pts, lat, sgn, inside) {
  const x = S.x(k), z = S.z(k), y = S.y(k), rx = -S.tz(k), rz = S.tx(k), R = [], N = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [u0, v0] = pts[i], [u1, v1] = pts[i + 1]; let nu = v1 - v0, nv = -(u1 - u0); const l = Math.hypot(nu, nv) || 1; nu /= l; nv /= l;
    const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2; if (inside && (inside[0] - mu) * nu + (inside[1] - mv) * nv < 0) { nu = -nu; nv = -nv; }
    const A = lat(u0, k), B = lat(u1, k);
    R.push([[x + rx * A, y + v0, z + rz * A], [x + rx * B, y + v1, z + rz * B]]); N.push([rx * nu * sgn, nv, rz * nu * sgn]);
  }
  return [R, N];
}
function sweepEdges(g, S, k, pts, lat, sgn, inside, mats, col, skip) {
  const [R0, N0] = ringEdges(S, k, pts, lat, sgn, inside), [R1, N1] = ringEdges(S, k + 1, pts, lat, sgn, inside);
  let w = 0; const s0 = k * D, s1 = (k + 1) * D;
  for (let i = 0; i < R0.length; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (!(skip && skip(i))) { const m = typeof mats === 'string' ? mats : mats(i); if (m) q4(g, m, R0[i][0], R0[i][1], R1[i][1], R1[i][0], [N0[i], N0[i], N1[i], N1[i]], [[s0, w], [s0, w + len], [s1, w + len], [s1, w]], typeof col === 'function' ? col(i) : col); }
    w += len;
  }
}
function profLen(pts) { const o = [0]; for (let i = 1; i < pts.length; i++) o.push(o[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return o; }
// world box at an arbitrary yaw (axis a = (ax, az)): centre, half sizes along a / across / up
function obox(g, mat, cx, cy, cz, ax, az, ha, hu, hy, col, skip = '') {
  g.push(M.mul(M.translate(cx, cy, cz), M.rotY(Math.atan2(-az, ax))));
  g.box(mat, -ha, -hy, -hu, ha, hy, hu, { color: col, skip }); g.pop();
}

// ---------------------------------------------------------------------------------------------------- gameplay records
class Phys {
  constructor(ctx) { this.c = ctx; this.p = ctx.phys; }
  wall(x0, z0, x1, z1, y0, y1, low = false) { if (!this.p) return; this.p.segs.push(x0, z0, x1, z1, y0, y1, low ? 1 : 0); this.p.segIds.push(''); }
  floor(cx, cz, ux, uz, hx, hz, y) { if (!this.p) return; this.p.floors.push(cx, cz, ux, uz, Math.max(0.01, hx - 0.13), Math.max(0.01, hz - 0.13), y); }   // deriveGame pads floors by 0.13
  ramp(cx, cz, ux, uz, hx, hz, y, gx, gz) { if (!this.p) return; this.p.ramps.push(cx, cz, ux, uz, hx, hz, y, gx, gz); }
  // A room players may build in (public/src/build.js, server/game/metrobuild.go): its own construction grid (origin x, z = the
  // corner of cell 0, 0; u axis ux, uz; v = (-uz, ux)), its extent a0..a1 along u and l0..l1 along v, the lowest floor y0 and the
  // ceiling c (heights at evenly spaced points from l0 to l1), both at a = 0 and rising by gy per metre along u. id: the grid id,
  // shared by the rooms of one station (hall and vestibules); stable while the world is frozen (alignment piece + sample, station id).
  // flags: fl 1 = a stair flight (only walls, across it), e 1 = above the ground (an elevated station: its roof keeps the rain
  // off, public/src/w/precip.js), out 1 = under a roof but in the outside air (an elevated platform)
  space(id, x, z, ux, uz, a0, a1, l0, l1, y0, gy, c, flags = null) {
    if (!this.p) return; const r = (v) => Math.round(v * 1000) / 1000;
    (this.p.spaces || (this.p.spaces = [])).push({ id, x: r(x), z: r(z), ux: Math.round(ux * 1e6) / 1e6, uz: Math.round(uz * 1e6) / 1e6, a0: r(a0), a1: r(a1), l0: r(l0), l1: r(l1), y0: r(y0), gy: Math.round(gy * 1e5) / 1e5, c: c.map(r), ...(flags || {}) });
  }
  // a box nothing may be built in (a parked train car): centre, u axis, half sizes, heights
  nobuild(cx, cz, ux, uz, hx, hz, y0, y1) {
    if (!this.p) return; const r = (v) => Math.round(v * 1000) / 1000;
    (this.p.nobuild || (this.p.nobuild = [])).push({ x: r(cx), z: r(cz), ux: Math.round(ux * 1e6) / 1e6, uz: Math.round(uz * 1e6) / 1e6, hx: r(hx), hz: r(hz), y0: r(y0), y1: r(y1) });
  }
}
// A stair flight as a room of its own on grid `id` (origin o = [x, z] on frame F's axes): from the foot af (floor y0) to the head ah
// (y1), across u0..u1 (the steps' width, from the origin). Only walls go there, across the flight (server/game/metrobuild.go); its
// ceiling follows the steps FLIGHT_HEAD over them. It stops 0.1 m short of both ends, so a wall on the landing's grid line belongs
// to the room of the landing.
const FLIGHT_HEAD = 2.6;
function flightSpace(P, id, o, F, af, ah, u0, u1, y0, y1, flags = null) {
  if (!P.p) return;
  const dx = o[0] - F.X(0, 0), dz = o[1] - F.Z(0, 0), a00 = dx * F.ax + dz * F.az;     // the origin's offset along the frame
  const s = (y1 - y0) / (ah - af), lo = Math.min(af, ah) - a00 + 0.1, hi = Math.max(af, ah) - a00 - 0.1, yA = y0 + s * (a00 - af);
  P.space(id, o[0], o[1], F.ax, F.az, lo, hi, u0, u1, yA - 0.05, s, [yA + FLIGHT_HEAD], { fl: 1, ...(flags || {}) });
}
// ceiling of the twin-cell tunnel over lateral l from the centreline (sep: track centres apart), above rail top: the cell's arch
// between its springings (circular, through the crown), the springing height over the central wall
function cellCeil(l, sep) {
  const u = Math.abs(l) - sep / 2, a = (CELL_OUT - CELL_IN) / 2, c = (CELL_OUT + CELL_IN) / 2, h = CROWN - SPRING, r = (a * a + h * h) / (2 * h);
  return Math.abs(u - c) >= a ? SPRING : CROWN - r + Math.sqrt(r * r - (u - c) * (u - c));
}
const SPACE_N = 17;                                    // ceiling samples across a space
const spaceCeil = (l0, l1, f) => Array.from({ length: SPACE_N }, (_, i) => f(l0 + (l1 - l0) * i / (SPACE_N - 1)));
// the room of one alignment segment k (tunnel cells or an open cut): its grid starts on the centreline at sample k, along the segment
function segSpace(ctx, rec, S, k, open) {
  if (!ctx.P.p) return;
  const x0 = S.x(k), z0 = S.z(k), dx = S.x(k + 1) - x0, dz = S.z(k + 1) - z0, L = Math.hypot(dx, dz); if (L < 0.5) return;
  const sep = Math.max(S.sep(k), S.sep(k + 1)), W = sep / 2 + CELL_OUT, y = S.y(k);
  ctx.P.space(`mt:t${rec.p}.${k}`, x0, z0, dx / L, dz / L, 0, L, -W, W, y + BED - 0.05, (S.y(k + 1) - y) / L, spaceCeil(-W, W, (l) => open ? y + 40 : y + cellCeil(l, S.sep(k))));
}

// ---------------------------------------------------------------------------------------------------- sample access
function sampler(rec, ox, oz) {
  const i0 = rec.i0, n = rec.x.length, L = (k) => Math.min(n - 1, Math.max(0, k - i0));
  return {
    i0, n, lo: i0, hi: i0 + n - 1,
    ln: rec.ln || '', x: (k) => rec.x[L(k)] - ox, z: (k) => rec.z[L(k)] - oz, y: (k) => rec.y[L(k)], g: (k) => rec.g[L(k)], gs: (k) => rec.gs[L(k)], gm: (k) => (rec.gm ? rec.gm[L(k)] : rec.g[L(k)]),
    sep: (k) => rec.sep[L(k)], tx: (k) => rec.tx[L(k)], tz: (k) => rec.tz[L(k)], typ: (k) => rec.typ[L(k)], has: (k) => k >= i0 && k < i0 + n,
  };
}
const TUN = (t) => t === 0, CUT = (t) => t === 2, GROUND = (t) => t === 3 || t === 4, DECK = (t) => t === 5 || t === 7;
function segKind(S, k) {
  const a = S.typ(k), b = S.typ(k + 1);
  if (a === 1 && b === 1) return 'hall';
  if (a === 6 && b === 6) return 'estation';
  if ((TUN(a) || TUN(b)) && a !== 6 && b !== 6) return 'cell';
  if (CUT(a) && CUT(b)) return 'cut';
  if (DECK(a) || DECK(b) || a === 6 || b === 6) return 'deck';
  if (CUT(a) || CUT(b)) return 'ground';
  return 'ground';
}

// ---------------------------------------------------------------------------------------------------- track (rails, sleepers, contact rail)
function track(g, S, k, lat, lod, contactSide, bedV = BED) {
  const s0 = k * D, s1 = s0 + D, sg = contactSide;
  const P = (kk, u, v) => { const L = lat(u, kk); return [S.x(kk) - S.tz(kk) * L, S.y(kk) + v, S.z(kk) + S.tx(kk) * L]; };
  const up = [0, 1, 0];
  for (const ur of [-0.762, 0.762]) {               // 1520 mm gauge: rail centres 0.762 m from the track centre
    const w = 0.036, h = 0.16;
    for (const [u0, u1, v0, v1] of [[ur - w, ur + w, 0, 0], [ur - w, ur - w, -h, 0], [ur + w, ur + w, 0, -h]]) {
      const a = P(k, u0, v0), b = P(k, u1, v1), c = P(k + 1, u1, v1), d = P(k + 1, u0, v0);
      const n = u0 === u1 ? [-S.tz(k) * (lat(u0 + 0.01, k) - lat(u0, k) > 0 ? 1 : -1) * (u0 < ur ? -1 : 1), 0, S.tx(k) * (lat(u0 + 0.01, k) - lat(u0, k) > 0 ? 1 : -1) * (u0 < ur ? -1 : 1)] : up;
      q4(g, 'metro_rail', a, b, c, d, n, [[s0, 0], [s0, 0.1], [s1, 0.1], [s1, 0]]);
    }
  }
  if (sg && !lod) {                                   // contact (third) rail with its cover board
    const uc = 1.55 * sg, a = P(k, uc - 0.12, 0.05), b = P(k, uc + 0.12, 0.05), c = P(k + 1, uc + 0.12, 0.05), d = P(k + 1, uc - 0.12, 0.05);
    q4(g, 'metro_paint', a, b, c, d, up, [[s0, 0], [s0, 0.2], [s1, 0.2], [s1, 0]], [0.30, 0.22, 0.12]);
    const e = P(k, uc + 0.12 * sg, 0.05), f = P(k + 1, uc + 0.12 * sg, 0.05), e2 = P(k, uc + 0.12 * sg, -0.12), f2 = P(k + 1, uc + 0.12 * sg, -0.12);
    const nn = [-S.tz(k) * Math.sign(lat(1, k) - lat(0, k)) * sg, 0, S.tx(k) * Math.sign(lat(1, k) - lat(0, k)) * sg];
    q4(g, 'metro_paint', e2, f2, f, e, nn, [[s0, 0], [s1, 0], [s1, 0.2], [s0, 0.2]], [0.30, 0.22, 0.12]);
  }
  if (lod) return;
  // sleepers every 0.75 m (concrete), top at -0.16, bottom in the bed
  for (let t = 0.375; t < D; t += 0.75) {
    const f = t / D, x = S.x(k) + (S.x(k + 1) - S.x(k)) * f, z = S.z(k) + (S.z(k + 1) - S.z(k)) * f, y = S.y(k) + (S.y(k + 1) - S.y(k)) * f;
    const tx = S.tx(k) + (S.tx(k + 1) - S.tx(k)) * f, tz = S.tz(k) + (S.tz(k + 1) - S.tz(k)) * f, l = Math.hypot(tx, tz);
    const L = (lat(0, k) + lat(0, k + 1)) / 2, cx = x - tz / l * L, cz = z + tx / l * L;
    obox(g, 'metro_sleeper', cx, y + (bedV - 0.16) / 2 - 0.0, cz, tx / l, tz / l, 0.13, 1.25, Math.max(0.02, (-0.16 - bedV) / 2 + 0.02), [1, 1, 1], 'y');
  }
}

// ---------------------------------------------------------------------------------------------------- tunnel cells
function cellLat(S, side) { return (u, k) => side * (S.sep(k) / 2 + u); }
function drawCell(ctx, S, k, side, lod) {
  const g = ctx.g, pts = CELL_PTS[0], lat = cellLat(S, side), n = pts.length - 1;      // one section at every detail level, so neighbouring tiles meet
  const door = ctx.doorAt(S, k);                       // cross passage in the inner wall of this segment?
  const innerWall = n - 3;                            // edge index of the inner wall (CELL_IN, SPRING) -> (CELL_IN, WALK_TOP)
  const [R0, N0] = ring(S, k, pts, lat, side, [0, 2]), [R1, N1] = ring(S, k + 1, pts, lat, side, [0, 2]);
  const pl = profLen(pts);
  // lining and arch smooth, flat parts sharp
  for (let i = 0; i < n; i++) {
    const m = cellMat(i, n); if (door && i === innerWall) continue;
    const flat = i === 0 || i === 1 || i >= n - 3;
    if (flat) { sweepEdges(g, S, k, pts.slice(i, i + 2), lat, side, [0, 2], m); continue; }
    strip(g, m, R0.slice(i, i + 2), R1.slice(i, i + 2), N0.slice(i, i + 2), N1.slice(i, i + 2), k * D, (k + 1) * D, pl.slice(i, i + 2));
  }
  if (door) drawDoorWall(ctx, S, k, side);
  track(g, S, k, lat, lod, 1);
  if (!door) {         // cable trays and the walkway handrail stop at a cross passage (the doorway stays clear)
    // cable trays on the outer wall: three shelves with cables
    for (const v of [1.55, 2.05, 2.55]) {
      const tray = [[CELL_OUT, v], [CELL_OUT - 0.28, v], [CELL_OUT - 0.28, v + 0.07]];
      sweepEdges(g, S, k, tray, lat, side, [0, 5], 'metro_paint', [0.36, 0.37, 0.38]);
      sweepEdges(g, S, k, [[CELL_OUT - 0.02, v + 0.02], [CELL_OUT - 0.22, v + 0.02], [CELL_OUT - 0.22, v + 0.1]], lat, side, [0, 5], 'metro_rail', [0.25, 0.24, 0.23]);
    }
    // walkway handrail on the inner wall
    sweepEdges(g, S, k, [[CELL_IN + 0.05, WALK_TOP + 0.95], [CELL_IN + 0.11, WALK_TOP + 0.95], [CELL_IN + 0.11, WALK_TOP + 1.0]], lat, side, [0, 2], 'metro_paint', [0.55, 0.5, 0.2]);
  }
  // wall lamp every 4 samples (12 m), a real light every 10 samples
  if (k % 4 === 0) {
    const L = lat(CELL_OUT - 0.12, k), x = S.x(k) - S.tz(k) * L, z = S.z(k) + S.tx(k) * L, y = S.y(k) + 3.15;
    ctx.lamp(x, y, z, S.tx(k), S.tz(k), 0.35, 0.09, 0.12, k % 10 === 0 ? 1 : 0, side);
  }
  // gameplay: bed and walkway (sloped rectangles), walls
  if (ctx.P.p) {
    const P = ctx.P, x0 = S.x(k), z0 = S.z(k), x1 = S.x(k + 1), z1 = S.z(k + 1), dx = x1 - x0, dz = z1 - z0, Lg = Math.hypot(dx, dz), ux = dx / Lg, uz = dz / Lg;
    const dy = (S.y(k + 1) - S.y(k)) / Lg, ym = (S.y(k) + S.y(k + 1)) / 2, mid = (u) => { const L = (lat(u, k) + lat(u, k + 1)) / 2; return [(x0 + x1) / 2 - uz * L, (z0 + z1) / 2 + ux * L]; };
    // strips follow the track (in a flare it runs at an angle to the centreline): rectangle between the strip's own end points
    const stripR = (u, hw, v) => { const pa = lat(u, k), pb = lat(u, k + 1), A = [x0 - S.tz(k) * pa, z0 + S.tx(k) * pa], B = [x1 - S.tz(k + 1) * pb, z1 + S.tx(k + 1) * pb];
      const ex = B[0] - A[0], ez = B[1] - A[1], el = Math.hypot(ex, ez), g2 = (S.y(k + 1) - S.y(k)) / el;
      P.ramp((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, ex / el, ez / el, el / 2 + 0.08, hw, ym + v, ex / el * g2, ez / el * g2); };
    stripR((CELL_WALK + CELL_OUT) / 2, (CELL_OUT - CELL_WALK) / 2, BED); stripR((CELL_IN + CELL_WALK) / 2, (CELL_WALK - CELL_IN) / 2, WALK_TOP);
    // a tunnel spawn point every 30 m on the track bed (the walkway is too narrow to stand a zombie on): the metro's first population
    // (on the track centre, between the rails: camps.js lays a survivor camp out along it)
    if (P.p.zmet && k % 10 === 5 && !door) { const c = mid(0); P.p.zmet.push(c[0], ym + BED, c[1], 2); }
    const W = (u, ya, yb, low, f0 = 0, f1 = 1) => { const p0 = lat(u, k), p1 = lat(u, k + 1);
      const A = [x0 + dx * f0 - S.tz(k) * p0, z0 + dz * f0 + S.tx(k) * p0], B = [x0 + dx * f1 - S.tz(k + 1) * p1, z0 + dz * f1 + S.tx(k + 1) * p1];
      P.wall(A[0], A[1], B[0], B[1], ym + ya, ym + yb, low); };
    W(CELL_OUT, BED - 0.5, CROWN, false);
    if (door) { W(CELL_IN, WALK_TOP - 0.2, CROWN, false, 0, 0.3); W(CELL_IN, WALK_TOP - 0.2, CROWN, false, 0.7, 1); W(CELL_IN, WALK_TOP + 2.2, CROWN, false, 0.3, 0.7); }
    else W(CELL_IN, WALK_TOP - 0.2, CROWN, false);
    W(CELL_WALK, BED - 0.3, WALK_TOP, true);
    // steps from the bed up to the walkway every 120 m
    if (k % 40 === 20 && !door) {
      const sc = mid(CELL_WALK + 0.35), h = WALK_TOP - BED;
      P.ramp(sc[0], sc[1], ux, uz, 1.2, 0.34, ym + BED + h / 2, ux * (h / 2.4) + ux * dy, uz * (h / 2.4) + uz * dy);
      ctx.steps(S, k, lat, CELL_WALK, CELL_WALK + 0.7, BED, WALK_TOP);
    }
  }
}
// inner wall of a segment with a cross-passage door (1.2 m wide, 2.2 m high above the walkway), and the passage through the central wall
function drawDoorWall(ctx, S, k, side) {
  const g = ctx.g, lat = cellLat(S, side);
  const P = (f, u, v) => { const x = S.x(k) + (S.x(k + 1) - S.x(k)) * f, z = S.z(k) + (S.z(k + 1) - S.z(k)) * f, y = S.y(k) + (S.y(k + 1) - S.y(k)) * f;
    const tx = S.tx(k) + (S.tx(k + 1) - S.tx(k)) * f, tz = S.tz(k) + (S.tz(k + 1) - S.tz(k)) * f, l = Math.hypot(tx, tz), sep = S.sep(k) + (S.sep(k + 1) - S.sep(k)) * f, L = side * (sep / 2 + u);
    return [x - tz / l * L, y + v, z + tx / l * L]; };
  const nIn = [-S.tz(k) * -side, 0, S.tx(k) * -side];   // the inner wall faces away from the other track (into this cell): normal toward +u... into cell = +side*u direction
  const nn = [-S.tz(k) * side, 0, S.tx(k) * side];
  const s0 = k * D, f0 = 0.3, f1 = 0.7, vt = WALK_TOP + 2.2;
  const quad = (fa, fb, va, vb) => q4(g, 'metro_lining', P(fa, CELL_IN, va), P(fb, CELL_IN, va), P(fb, CELL_IN, vb), P(fa, CELL_IN, vb), nn, [[s0 + fa * D, va], [s0 + fb * D, va], [s0 + fb * D, vb], [s0 + fa * D, vb]]);
  quad(0, f0, WALK_TOP, SPRING); quad(f1, 1, WALK_TOP, SPRING); quad(f0, f1, vt, SPRING);
  // passage reveals: through the central wall up to the middle (each cell draws its half)
  const um = -(S.sep(k) / 2);          // u of the central wall's middle plane (lateral 0)
  const jamb = (f) => { const a = P(f, CELL_IN, WALK_TOP), b = P(f, um, WALK_TOP), c = P(f, um, vt), d = P(f, CELL_IN, vt); q4(g, 'metro_plaster', a, b, c, d, [S.tx(k) * (f < 0.5 ? 1 : -1), 0, S.tz(k) * (f < 0.5 ? 1 : -1)], [[0, 0], [1, 0], [1, 2.2], [0, 2.2]], [0.8, 0.8, 0.78]); };
  jamb(f0); jamb(f1);
  q4(g, 'metro_plaster', P(f0, CELL_IN, vt), P(f1, CELL_IN, vt), P(f1, um, vt), P(f0, um, vt), [0, -1, 0], null, [0.8, 0.8, 0.78]);
  q4(g, 'metro_bed', P(f0, CELL_IN, WALK_TOP), P(f1, CELL_IN, WALK_TOP), P(f1, um, WALK_TOP), P(f0, um, WALK_TOP), [0, 1, 0], null);
  // a steel door frame and a sign plate
  for (const f of [f0, f1]) { const a = P(f, CELL_IN + 0.01, WALK_TOP), b = P(f, CELL_IN + 0.01, vt); g.bar('metro_paint', a, b, 0.04, 0.04, { seg: 4, color: [0.25, 0.35, 0.3] }); }
  if (ctx.P.p) {
    const A = P(0.5, CELL_IN - 0.05, 0), B = P(0.5, um, 0);
    ctx.P.floor((A[0] + B[0]) / 2, (A[2] + B[2]) / 2, S.tx(k), S.tz(k), 0.6, Math.abs(um - CELL_IN) / 2 + 0.2, (S.y(k) + S.y(k + 1)) / 2 + WALK_TOP);
    if (ctx.P.p.zmet) ctx.P.p.zmet.push((A[0] + B[0]) / 2, (S.y(k) + S.y(k + 1)) / 2 + WALK_TOP, (A[2] + B[2]) / 2, 2);   // a tunnel spawn point (rarely used) at each cross passage
    for (const f of [f0, f1]) { const a = P(f, CELL_IN, 0), b = P(f, um, 0); ctx.P.wall(a[0], a[2], b[0], b[2], A[1] + WALK_TOP - 0.2, A[1] + vt + 0.5); }
  }
}

// ---------------------------------------------------------------------------------------------------- headwall (tunnel mouth) with the two cell openings
function polyWall(g, mat, outer, holes, frame, nrm, col) {
  // outer / holes: [[a, b], ...] in a wall plane; frame(a, b) -> [x, y, z]
  const flat = [], hi = [];
  for (const p of outer) flat.push(p[0], p[1]);
  for (const h of holes) { hi.push(flat.length / 2); for (const p of h) flat.push(p[0], p[1]); }
  const tris = Earcut.triangulate(flat, hi.length ? hi : null, 2), o = g._buf(mat), C = col || [1, 1, 1], base = [];
  for (let i = 0; i < flat.length; i += 2) { const p = frame(flat[i], flat[i + 1]); base.push(g._v(o, p[0], p[1], p[2], nrm[0], nrm[1], nrm[2], flat[i], flat[i + 1], C)); }
  for (let i = 0; i < tris.length; i += 3) {
    const a = frame(flat[tris[i] * 2], flat[tris[i] * 2 + 1]), b = frame(flat[tris[i + 1] * 2], flat[tris[i + 1] * 2 + 1]), c = frame(flat[tris[i + 2] * 2], flat[tris[i + 2] * 2 + 1]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] < 0) o.i.push(base[tris[i]], base[tris[i + 2]], base[tris[i + 1]]); else o.i.push(base[tris[i]], base[tris[i + 1]], base[tris[i + 2]]);
  }
}
// wall across the line at sample k (lateral u, height v above rail), with cell-shaped holes; dir = +1 faces forward (+chainage);
// cap(u): the holes stop at this height (a station hall lower than the tunnel's crown)
function crossWall(g, S, k, outer, dir, mat, col, lod, cap = null) {
  const sep = S.sep(k), pts = CELL_PTS[0];
  const holes = [-1, 1].map((side) => { const h = pts.slice(0, -1).map(([u, v]) => { const l = side * (sep / 2 + u); return [l, cap ? Math.min(v, cap(l)) : v]; }); return side < 0 ? h : h.slice().reverse(); });
  const x = S.x(k), z = S.z(k), y = S.y(k), rx = -S.tz(k), rz = S.tx(k);
  polyWall(g, mat, outer, holes, (u, v) => [x + rx * u, y + v, z + rz * u], [S.tx(k) * dir, 0, S.tz(k) * dir], col);
}

// ---------------------------------------------------------------------------------------------------- open cut (U-trench), at grade, embankment
function halfW(S, k) { return S.sep(k) / 2 + CELL_OUT; }
function drawCut(ctx, S, k, lod) {
  const g = ctx.g, W0 = halfW(S, k), W1 = halfW(S, k + 1), lat = (u) => u;
  const top = (kk) => Math.max(S.gm(kk), S.g(kk)) + 0.35 - S.y(kk);      // wall top above rail (covers the terrain at the hole edge)
  const s0 = k * D, s1 = s0 + D;
  const P = (kk, u, v) => [S.x(kk) - S.tz(kk) * u, S.y(kk) + v, S.z(kk) + S.tx(kk) * u];
  for (const sd of [-1, 1]) {
    const Wk = (kk) => halfW(S, kk) * sd, n0 = [S.tz(k) * sd, 0, -S.tx(k) * sd];
    // inner face of the retaining wall
    q4(g, 'concrete_precast', P(k, Wk(k), BED - 0.05), P(k + 1, Wk(k + 1), BED - 0.05), P(k + 1, Wk(k + 1), top(k + 1)), P(k, Wk(k), top(k)), n0, [[s0, 0], [s1, 0], [s1, top(k + 1)], [s0, top(k)]]);
    // coping (top) and outer lip down 0.4 m (hides the terrain edge)
    const Wo = (kk) => (halfW(S, kk) + 0.55) * sd;
    q4(g, 'concrete', P(k, Wk(k), top(k)), P(k + 1, Wk(k + 1), top(k + 1)), P(k + 1, Wo(k + 1), top(k + 1)), P(k, Wo(k), top(k)), [0, 1, 0], [[s0, 0], [s1, 0], [s1, 0.55], [s0, 0.55]]);
    q4(g, 'concrete', P(k, Wo(k), top(k)), P(k + 1, Wo(k + 1), top(k + 1)), P(k + 1, Wo(k + 1), top(k + 1) - 0.6), P(k, Wo(k), top(k) - 0.6), [-n0[0], 0, -n0[2]], [[s0, 0], [s1, 0], [s1, 0.6], [s0, 0.6]]);
    // railing on the coping: posts every 3 m and two rails
    if (!lod) {
      const pa = P(k, Wk(k) + 0.25 * sd, top(k)); g.bar('metro_paint', pa, [pa[0], pa[1] + 1.1, pa[2]], 0.03, 0.03, { seg: 4, color: [0.5, 0.55, 0.52] });
      for (const hh of [0.55, 1.1]) g.bar('metro_paint', [pa[0], pa[1] + hh, pa[2]], (() => { const b = P(k + 1, Wk(k + 1) + 0.25 * sd, top(k + 1)); return [b[0], b[1] + hh, b[2]]; })(), 0.025, 0.025, { seg: 4, color: [0.5, 0.55, 0.52] });
    }
    if (ctx.P.p) { const a = P(k, Wk(k) + 0.25 * sd, 0), b = P(k + 1, Wk(k + 1) + 0.25 * sd, 0), ya = Math.min(S.y(k), S.y(k + 1)) + BED - 0.3, yb = Math.max(S.y(k) + top(k), S.y(k + 1) + top(k + 1)) + 1.1; ctx.P.wall(a[0], a[2], b[0], b[2], ya, yb, false); }
  }
  // floor (concrete) across the whole trench; tracks
  q4(g, 'metro_bed', P(k, -W0, BED), P(k, W0, BED), P(k + 1, W1, BED), P(k + 1, -W1, BED), [0, 1, 0], [[s0, -W0], [s0, W0], [s1, W1], [s1, -W1]]);
  for (const side of [-1, 1]) track(g, S, k, (u, kk) => side * (S.sep(kk) / 2 + u), lod, 1);
  ctx.bedFloor(S, k, -W0, W0, BED);
  // light every 4 samples on the walls, at night lit
  if (k % 8 === 0) { const L = halfW(S, k) - 0.1, x = S.x(k) - S.tz(k) * L, z = S.z(k) + S.tx(k) * L; ctx.lamp(x, S.y(k) + Math.min(3, top(k) - 0.4), z, S.tx(k), S.tz(k), 0.3, 0.08, 0.1, k % 16 === 0 ? 1 : 0, 1); }
}
// ballast prism (at grade) or embankment, both tracks
function drawGround(ctx, S, k, lod) {
  const g = ctx.g, s0 = k * D, s1 = s0 + D, P = (kk, u, v) => [S.x(kk) - S.tz(kk) * u, S.y(kk) + v, S.z(kk) + S.tx(kk) * u];
  const top = -0.33, Wt = (kk) => S.sep(kk) / 2 + 1.9;
  const foot = (kk) => Math.min(S.g(kk), S.gs(kk) + 0.7) - 0.35 - S.y(kk);       // below the terrain
  q4(g, 'metro_ballast', P(k, -Wt(k), top), P(k, Wt(k), top), P(k + 1, Wt(k + 1), top), P(k + 1, -Wt(k + 1), top), [0, 1, 0], [[s0, -3], [s0, 3], [s1, 3], [s1, -3]]);
  for (const sd of [-1, 1]) {
    const h0 = top - foot(k), h1 = top - foot(k + 1), emb = Math.max(h0, h1) > 1.2;
    const o0 = (Wt(k) + Math.max(0.6, h0 * 1.5)) * sd, o1 = (Wt(k + 1) + Math.max(0.6, h1 * 1.5)) * sd;
    // ballast shoulder (short), then an earth slope when it is an embankment
    const sh0 = (Wt(k) + 0.7) * sd, sh1 = (Wt(k + 1) + 0.7) * sd, ysh = top - 0.45;
    q4(g, 'metro_ballast', P(k, Wt(k) * sd, top), P(k + 1, Wt(k + 1) * sd, top), P(k + 1, sh1, ysh), P(k, sh0, ysh), [S.tz(k) * -sd * 0.6, 0.8, S.tx(k) * sd * 0.6], [[s0, 0], [s1, 0], [s1, 0.8], [s0, 0.8]]);
    if (emb) q4(g, 'metro_earth', P(k, sh0, ysh), P(k + 1, sh1, ysh), P(k + 1, o1 + 0.7 * sd, foot(k + 1)), P(k, o0 + 0.7 * sd, foot(k)), [S.tz(k) * -sd * 0.55, 0.83, S.tx(k) * sd * 0.55], [[s0, 0], [s1, 0], [s1, 4], [s0, 4]], [0.95, 0.92, 0.85]);
    else q4(g, 'metro_ballast', P(k, sh0, ysh), P(k + 1, sh1, ysh), P(k + 1, sh1 + 0.6 * sd, foot(k + 1)), P(k, sh0 + 0.6 * sd, foot(k)), [S.tz(k) * -sd * 0.6, 0.8, S.tx(k) * sd * 0.6], null);
    // fence along the line on embankments and at grade (precast panels on posts), 2 m outside the shoulder
    if (!lod && !ctx.noFence) {
      const fo0 = (Wt(k) + 3.2 + Math.max(0, h0 * 1.5)) * sd, fo1 = (Wt(k + 1) + 3.2 + Math.max(0, h1 * 1.5)) * sd;
      const a = P(k, fo0, 0), b = P(k + 1, fo1, 0), ga = S.g(k) - 0.2, gb = S.g(k + 1) - 0.2;
      q4(g, 'concrete_panel', [a[0], ga, a[2]], [b[0], gb, b[2]], [b[0], gb + 2.2, b[2]], [a[0], ga + 2.2, a[2]], [S.tz(k) * sd, 0, -S.tx(k) * sd], [[s0, 0], [s1, 0], [s1, 2.2], [s0, 2.2]]);
      q4(g, 'concrete_panel', [b[0], gb, b[2]], [a[0], ga, a[2]], [a[0], ga + 2.2, a[2]], [b[0], gb + 2.2, b[2]], [-S.tz(k) * sd, 0, S.tx(k) * sd], [[s1, 0], [s0, 0], [s0, 2.2], [s1, 2.2]]);
      if (ctx.P.p) ctx.P.wall(a[0], a[2], b[0], b[2], Math.min(ga, gb) - 0.5, Math.max(ga, gb) + 2.4, false);
    }
  }
  for (const side of [-1, 1]) track(g, S, k, (u, kk) => side * (S.sep(kk) / 2 + u), lod, 1, top);
  ctx.bedFloor(S, k, -Wt(k), Wt(k), -0.2);
}

// ---------------------------------------------------------------------------------------------------- viaduct deck, columns, abutments
const DECK_TOP = -0.30;
function deckHW(S, k) { return S.sep(k) / 2 + 2.6; }
function drawDeck(ctx, S, k, lod) {
  const g = ctx.g, s0 = k * D, s1 = s0 + D, H0 = deckHW(S, k), H1 = deckHW(S, k + 1);
  const P = (kk, u, v) => [S.x(kk) - S.tz(kk) * u, S.y(kk) + v, S.z(kk) + S.tx(kk) * u];
  const low = S.typ(k) === 7 && S.typ(k + 1) === 7, depth = low ? 1.2 : 2.0;
  // profile from the left parapet top round the girder to the right parapet top, outward faces
  const prof = (H) => [[-(H - 0.25), 1.05], [-(H - 0.25), DECK_TOP], [H - 0.25, DECK_TOP], [H - 0.25, 1.05], [H, 1.05], [H, -0.55], [H - 1.4, -depth], [-(H - 1.4), -depth], [-H, -0.55], [-H, 1.05], [-(H - 0.25), 1.05]];
  const p0 = prof(H0), p1 = prof(H1);
  const mats = ['concrete', 'metro_bed', 'concrete', 'concrete', 'concrete', 'concrete', 'concrete', 'concrete', 'concrete', 'concrete'];
  const inside = [0, 0.3];
  let w = 0;
  for (let i = 0; i < p0.length - 1; i++) {
    const a = P(k, ...p0[i]), b = P(k, ...p0[i + 1]), c = P(k + 1, ...p1[i + 1]), d = P(k + 1, ...p1[i]);
    let nu = p0[i + 1][1] - p0[i][1], nv = -(p0[i + 1][0] - p0[i][0]); const l = Math.hypot(nu, nv) || 1; nu /= l; nv /= l;
    const mu = (p0[i][0] + p0[i + 1][0]) / 2, mv = (p0[i][1] + p0[i + 1][1]) / 2;
    const outward = i !== 1 && i !== 0 && i !== 2;        // deck top and parapet inner faces look in; the girder looks out
    const tow = (inside[0] - mu) * nu + (inside[1] - mv) * nv > 0;
    if (tow !== !outward) { nu = -nu; nv = -nv; }
    const len = Math.hypot(p0[i + 1][0] - p0[i][0], p0[i + 1][1] - p0[i][1]);
    q4(g, mats[i], a, b, c, d, [-S.tz(k) * nu, nv, S.tx(k) * nu], [[s0, w], [s0, w + len], [s1, w + len], [s1, w]], i === 1 ? null : [0.92, 0.91, 0.88]);
    w += len;
  }
  for (const side of [-1, 1]) track(g, S, k, (u, kk) => side * (S.sep(kk) / 2 + u), lod, 1, DECK_TOP);
  // railing panels above the parapet (blue / white ornamental) and lamp posts every 30 m
  if (!lod) for (const sd of [-1, 1]) {
    const H = (kk) => (deckHW(S, kk) - 0.12) * sd;
    const a = P(k, H(k), 1.05), b = P(k + 1, H(k + 1), 1.05);
    g.bar('metro_paint', [a[0], a[1] + 0.55, a[2]], [b[0], b[1] + 0.55, b[2]], 0.035, 0.035, { seg: 4, color: [0.18, 0.36, 0.6] });
    for (const f of [0, 0.5]) { const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f; g.bar('metro_paint', [x, y, z], [x, y + 0.55, z], 0.02, 0.02, { seg: 4, color: [0.92, 0.92, 0.9] }); }
    if (k % 10 === 5) {
      const x = a[0], z = a[2], y = a[1];
      g.bar('metro_paint', [x, y, z], [x, y + 6.5, z], 0.08, 0.06, { seg: 6, color: [0.85, 0.87, 0.88] });
      const ix = -S.tz(k) * -sd * 1.4, iz = S.tx(k) * -sd * 1.4;
      g.bar('metro_paint', [x, y + 6.4, z], [x + ix, y + 6.7, z + iz], 0.04, 0.04, { seg: 4, color: [0.2, 0.4, 0.65] });
      ctx.lamp(x + ix, y + 6.55, z + iz, S.tx(k), S.tz(k), 0.25, 0.08, 0.5, 2, 0, true);
    }
  }
  if (ctx.P.p) {
    for (const sd of [-1, 1]) { const a = P(k, (H0 - 0.25) * sd, 0), b = P(k + 1, (H1 - 0.25) * sd, 0); ctx.P.wall(a[0], a[2], b[0], b[2], Math.min(S.y(k), S.y(k + 1)) + DECK_TOP - 0.3, Math.max(S.y(k), S.y(k + 1)) + 1.6, true); }
    ctx.bedFloor(S, k, -(H0 - 0.25), H0 - 0.25, DECK_TOP);
  }
  // column every 10 samples (30 m)
  if (k % 10 === 0 && DECK(S.typ(k)) && (DECK(S.typ(k - 1)) || S.typ(k - 1) === 6) && (DECK(S.typ(k + 1)) || S.typ(k + 1) === 6)) column(ctx, S, k, depth, lod);
  // abutments where the deck meets the ground
  for (const kk of [k, k + 1]) {
    const t = S.typ(kk), o = kk === k ? S.typ(k - 1) : S.typ(k + 2);
    if (DECK(t) && (GROUND(o) || CUT(o)) && ((kk === k && !ctx.owns(k - 1)) || kk === k + 1 || true)) {
      if (kk === k && GROUND(S.typ(k - 1))) continue;     // drawn by the neighbouring ground segment's side? no: draw once at the deck end owned here
    }
  }
}
function column(ctx, S, k, depth, lod) {
  const g = ctx.g, x = S.x(k), z = S.z(k), yb = S.y(k) - depth, gy = S.g(k) - 1.0, H = deckHW(S, k);
  if (yb - gy < 1.0) return;
  if (S.ln === 'halqa') {          // Halqa: a pair of white "tulip" piers (rectangular shaft, flared fork head, a small tile panel)
    for (const sd of [-1, 1]) { const L = sd * S.sep(k) / 2, px = x - S.tz(k) * L, pz = z + S.tx(k) * L;
      obox(g, 'concrete', px, (gy + yb - 2.0) / 2, pz, S.tx(k), S.tz(k), 0.6, 0.9, (yb - 2.0 - gy) / 2, [1.0, 1.0, 0.98]);
      for (let i = 0; i < 4; i++) { const t0 = i / 4, y0 = yb - 2.0 + 2.0 * t0, w = 0.9 + 1.1 * t0 * t0; obox(g, 'concrete', px, y0 + 0.25, pz, S.tx(k), S.tz(k), 0.6, w, 0.25, [1.0, 1.0, 0.98]); }
      if (!lod) obox(g, 'tiles_blue', px - S.tx(k) * 0.61, gy + 3.0, pz - S.tz(k) * 0.61, S.tx(k), S.tz(k), 0.01, 0.4, 0.9, [1.3, 1.3, 1.3]);
      if (ctx.P.p) { ctx.P.wall(px - 0.6 * S.tx(k), pz - 0.6 * S.tz(k), px + 0.6 * S.tx(k), pz + 0.6 * S.tz(k), gy, yb); } }
    return;
  }
  g.cyl('concrete', x, z, gy, yb - 1.1, 0.9, 0.9, { seg: lod ? 8 : 14, color: [0.93, 0.92, 0.9] });
  obox(g, 'concrete', x, yb - 0.55, z, S.tx(k), S.tz(k), 0.8, H - 1.6, 0.55, [0.93, 0.92, 0.9]);
  if (ctx.P.p) { ctx.P.wall(x - 0.6, z, x + 0.6, z, gy, yb, false); ctx.P.wall(x, z - 0.6, x, z + 0.6, gy, yb, false); }
}
function abutment(ctx, S, k, dir) {
  const H = deckHW(S, k), y0 = S.g(k) - 1.0, y1 = S.y(k) + DECK_TOP - 0.02;
  if (y1 - y0 < 0.3) return;
  const ax = S.tx(k), az = S.tz(k), cx = S.x(k) - ax * dir * 0.6, cz = S.z(k) - az * dir * 0.6;
  obox(ctx.g, 'concrete', cx, (y0 + y1) / 2, cz, ax, az, 0.6, H + 0.3, (y1 - y0) / 2, [0.9, 0.89, 0.86]);
}

// ---------------------------------------------------------------------------------------------------- lamps
function makeLamp(ctx) {
  return (x, y, z, tx, tz, w, h, d, real, side, street = false) => {
    const g = ctx.g, t = ctx.tagAt(x, z), mat = street ? 'lamp_lens' : 'lamp_room_lit';
    g.remap = t.remap;
    obox(g, 'metro_paint', x, y, z, tx, tz, w / 2, d / 2, h / 2, [0.3, 0.3, 0.3]);
    obox(g, mat, x, y - h / 2 - 0.005, z, tx, tz, w / 2 - 0.02, d / 2 - 0.02, 0.006, [1, 1, 1]);
    g.remap = null;
    if (real && ctx.lights) ctx.lights.push(x, y - 0.1, z, t.di, 0);
  };
}

// ---------------------------------------------------------------------------------------------------- the station frame
function frame(st, ox, oz) {
  const ax = st.ax, az = st.az, rx = -az, rz = ax, cx = st.cx - ox, cz = st.cz - oz;
  return { ax, az, rx, rz, P: (a, u, y) => [cx + ax * a + rx * u, y, cz + az * a + rz * u], X: (a, u) => cx + ax * a + rx * u, Z: (a, u) => cz + az * a + rz * u, yaw: Math.atan2(-az, ax) };
}
// box in station coordinates: a0..a1 along, u0..u1 across, y0..y1
function sbox(g, F, mat, a0, a1, u0, u1, y0, y1, col, skip = '') {
  if (a0 > a1) [a0, a1] = [a1, a0]; if (u0 > u1) [u0, u1] = [u1, u0]; if (y0 > y1) [y0, y1] = [y1, y0];
  g.push(M.mul(M.translate(F.X(0, 0), 0, F.Z(0, 0)), M.rotY(F.yaw)));
  g.box(mat, a0, y0, u0, a1, y1, u1, { color: col, skip }); g.pop();
}
// quad in station coordinates (corners as [a, u, y]); normal given in station axes [na, nu, ny]
function squad(g, F, mat, c, n, col, uv) {
  const P = c.map(([a, u, y]) => F.P(a, u, y)), N = [F.ax * n[0] + F.rx * n[1], n[2], F.az * n[0] + F.rz * n[1]];
  q4(g, mat, P[0], P[1], P[2], P[3], N, uv || [[c[0][0], c[0][2]], [c[1][0], c[1][2]], [c[2][0], c[2][2]], [c[3][0], c[3][2]]], col);
}
function swall(P, F, a0, u0, a1, u1, y0, y1, low = false) { const A = F.P(a0, u0, 0), B = F.P(a1, u1, 0); P.wall(A[0], A[2], B[0], B[2], y0, y1, low); }
// zombie spawn points (used once, when the server first populates a tile; never for respawns): kind 1 station, 2 tunnel
function zspawn(P, F, a, u, y, kind) { if (!P.p || !P.p.zmet) return; const c = F.P(a, u, 0); P.p.zmet.push(c[0], y, c[2], kind); }
function sfloor(P, F, a0, a1, u0, u1, y) { const c = F.P((a0 + a1) / 2, (u0 + u1) / 2, 0); P.floor(c[0], c[2], F.ax, F.az, Math.abs(a1 - a0) / 2 + 0.13, Math.abs(u1 - u0) / 2 + 0.13, y); }
function sramp(P, F, a0, a1, u0, u1, y0, y1) {         // stair / ramp rising from a0 (y0) to a1 (y1)
  const c = F.P((a0 + a1) / 2, (u0 + u1) / 2, 0), L = a1 - a0, k = (y1 - y0) / L;
  P.ramp(c[0], c[2], F.ax, F.az, Math.abs(L) / 2, Math.abs(u1 - u0) / 2, (y0 + y1) / 2, F.ax * k, F.az * k);
}

// ---------------------------------------------------------------------------------------------------- underground station
function column3(g, F, sty, a, u, y0, y1, lod, ctx) {
  const c = sty.col, w = c.w, col = linH(c.color), mat = c.mat === 'metal' ? 'metro_paint' : c.mat === 'plaster' ? 'metro_plaster' : 'metro_stone';
  const shape = c.shape, p0 = F.P(a, u, 0);
  if (!lod && c.base) g.cyl('metro_stone', p0[0], p0[2], y0, y0 + 0.8, w / 2 + 0.12, w / 2 + 0.08, { seg: shape === 'square' ? 4 : 8, color: lin(c.base) });            // carved base band
  if (!lod && c.band) for (const sd of [-1, 1]) squad(g, F, 'metro_stone', [[a - 0.08, u + sd * (w / 2 + 0.01), y0 + 0.3], [a + 0.08, u + sd * (w / 2 + 0.01), y0 + 0.3], [a + 0.08, u + sd * (w / 2 + 0.01), y1 - 0.3], [a - 0.08, u + sd * (w / 2 + 0.01), y1 - 0.3]], [0, sd, 0], lin(c.band));   // vertical strip
  if (c.capital === 'lantern' && ctx) {          // bronze and frosted-glass lantern capital
    const t = ctx.tagAt(p0[0], p0[2]); g.cyl('gold', p0[0], p0[2], y1 - 1.5, y1 - 1.3, w / 2 + 0.05, w / 2 + 0.25, { seg: 8, color: [0.6, 0.45, 0.28] });
    g.remap = t.remap; g.cyl('lamp_room_lit', p0[0], p0[2], y1 - 1.3, y1 - 0.75, w / 2 + 0.2, w / 2 + 0.42, { seg: 8 }); g.remap = null;
    g.cyl('gold', p0[0], p0[2], y1 - 0.75, y1 - 0.6, w / 2 + 0.44, w / 2 + 0.46, { seg: 8, color: [0.6, 0.45, 0.28] }); g.cyl('gold', p0[0], p0[2], y1 - 0.6, y1, w / 2 + 0.1, w / 2 + 0.3, { seg: 8, color: [0.55, 0.42, 0.26] });
    y1 -= 1.5; if (ctx.lights && ctx.lightsUsed++ % 4 === 0) ctx.lights.push(p0[0], y1 + 1.0, p0[2], t.di, 0);
  }
  if (c.capital === 'cup') {                      // flared metal cup capital (perforated bronze / gilt)
    g.cyl(c.capMetal ? 'gold' : 'metro_ceil', p0[0], p0[2], y1 - 1.0, y1, w / 2 + 0.02, w / 2 + 0.45, { seg: shape === 'square' ? 4 : 12, color: linH(c.capColor || '#b59a4a') }); y1 -= 1.0; }
  if (c.capital === 'ceramic') {                  // glazed ceramic relief band at the head of the column
    g.cyl('majolica', p0[0], p0[2], y1 - 0.8, y1, w / 2 + 0.06, w / 2 + 0.06, { seg: shape === 'square' ? 4 : 12, color: lin(c.capColor || '#2d5fb0') }); y1 -= 0.8; }
  if (c.capital === 'tulip') {                    // white faceted tulip capital flaring into the ceiling
    g.cyl(mat, p0[0], p0[2], y1 - 1.6, y1, w / 2, w * 1.1, { seg: 12, color: col }); y1 -= 1.6; }
  if (c.capital === 'candles' && ctx && !lod) {    // candelabra brackets on both long faces: dark scroll arms, gold sleeves, amber glowing candle tubes
    const gold = lin('#c89a2e'), iron = [0.09, 0.08, 0.07];
    for (const sd of [-1, 1]) {
      const uc = u + sd * (w / 2 + 0.42), yb = y0 + 2.55, f = F.P(a, u + sd * w / 2, 0), pc = F.P(a, uc, 0), t = ctx.tagAt(pc[0], pc[2]);
      g.bar('metro_paint', [f[0], yb - 0.55, f[2]], [pc[0], yb - 0.05, pc[2]], 0.035, 0.035, { seg: 4, color: iron });          // scroll arm under the cluster
      g.bar('metro_paint', [f[0], yb + 0.15, f[2]], [pc[0], yb, pc[2]], 0.03, 0.03, { seg: 4, color: iron });
      g.cyl('metro_paint', pc[0], pc[2], yb - 0.35, yb, 0.03, 0.14, { seg: 8, color: iron });                                    // drip bowl / finial
      g.cyl('gold', pc[0], pc[2], yb - 0.02, yb + 0.06, 0.34, 0.36, { seg: 10, color: gold });                                    // gold ring tray
      const cand = [[0, 0, 1.15, 0.2]];                                                                                          // [du, da, height, base lift]
      for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2; cand.push([Math.cos(an) * 0.27, Math.sin(an) * 0.27, i % 2 ? 0.75 : 0.9, i % 2 ? 0 : 0.08]); }
      for (const [du, da, h, lift] of cand) {
        const q = F.P(a + da, uc + du * sd, 0), yc0 = yb + 0.06 + lift;
        g.cyl('gold', q[0], q[2], yc0, yc0 + 0.22, 0.075, 0.06, { seg: 6, color: gold });                                        // cast sleeve
        g.cyl('metro_amber', q[0], q[2], yc0 + 0.22, yc0 + h - 0.14, 0.06, 0.06, { seg: 6, color: [2.2, 1.55, 0.35] });           // amber glass tube
        g.remap = t.remap; g.cyl('lamp_room_lit', q[0], q[2], yc0 + h - 0.14, yc0 + h, 0.05, 0.035, { seg: 6 }); g.remap = null;  // glowing tip
      }
      if (ctx.lights && ctx.lightsUsed++ % 4 === 0) ctx.lights.push(pc[0], yb + 0.7, pc[2], t.di, 0);
    }
  }
  if (c.capital === 'brackets' && ctx) {          // curved plaster brackets carrying small tiered chandeliers
    for (const sd of [-1, 1]) { const q = F.P(a + sd * (w / 2 + 0.4), u, 0); sbox(g, F, 'metro_plaster', a + sd * w / 2, a + sd * (w / 2 + 0.7), u - 0.15, u + 0.15, y1 - 0.9, y1 - 0.6, [1.05, 1.03, 1.0]);
      chandelier(ctx, F, 'tiered', a + sd * (w / 2 + 0.55), u, y1 - 0.6, 0.2, sty); }
  }
  if (shape === 'round' || shape === 'fluted') {
    const p = F.P(a, u, 0); g.cyl(mat, p[0], p[2], y0, y1, w / 2, w / 2, { seg: lod ? 8 : (shape === 'fluted' ? 20 : 16), color: col });
    if (!lod) { g.cyl(mat, p[0], p[2], y1 - 0.5, y1, w / 2, w / 2 + 0.35, { seg: 16, color: col }); g.cyl('metro_granite', p[0], p[2], y0, y0 + 0.3, w / 2 + 0.06, w / 2 + 0.06, { seg: 16, caps: 't', color: mul(col, 0.6) }); }
  } else if (shape === 'octagon') {
    const p = F.P(a, u, 0); g.cyl(mat, p[0], p[2], y0, y1, w / 2, w / 2, { seg: 8, color: col });
    if (!lod) g.cyl(mat, p[0], p[2], y1 - 0.6, y1, w / 2, w / 2 + 0.45, { seg: 8, color: col });
  } else if (shape === 'flared') {
    const p = F.P(a, u, 0); g.cyl(mat, p[0], p[2], y0, y1 - 1.4, w / 2, w / 2, { seg: lod ? 6 : 12, color: col });
    g.cyl(mat, p[0], p[2], y1 - 1.4, y1, w / 2, w * 1.4, { seg: lod ? 6 : 12, color: col });
  } else {
    sbox(g, F, mat, a - w / 2, a + w / 2, u - w / 2, u + w / 2, y0, y1, col, 'y');
    if (!lod) { sbox(g, F, mat, a - w / 2 - 0.12, a + w / 2 + 0.12, u - w / 2 - 0.12, u + w / 2 + 0.12, y1 - 0.35, y1, mul(col, 0.95), 'Y');
      sbox(g, F, 'metro_granite', a - w / 2 - 0.05, a + w / 2 + 0.05, u - w / 2 - 0.05, u + w / 2 + 0.05, y0, y0 + 0.25, mul(col, 0.55), 'y'); }
  }
}
function chandelier(ctx, F, kind, a, u, yTop, drop, sty) {
  const g = ctx.g, p = F.P(a, u, 0), t = ctx.tagAt(p[0], p[2]), gold = [0.85, 0.7, 0.42];
  g.remap = t.remap;
  if (kind === 'chandeliers') {
    g.bar('gold', [p[0], yTop, p[2]], [p[0], yTop - drop, p[2]], 0.025, 0.025, { seg: 4 });
    g.cyl('gold', p[0], p[2], yTop - drop - 0.15, yTop - drop, 0.55, 0.65, { seg: 12, color: gold });
    for (let i = 0; i < 8; i++) { const an = i / 8 * Math.PI * 2, x = p[0] + Math.cos(an) * 0.6, z = p[2] + Math.sin(an) * 0.6; g.cyl('lamp_room_lit', x, z, yTop - drop - 0.35, yTop - drop - 0.12, 0.09, 0.11, { seg: 6, caps: 'b' }); }
    g.cyl('lamp_room_lit', p[0], p[2], yTop - drop - 0.7, yTop - drop - 0.15, 0.28, 0.12, { seg: 10, caps: 'b' });
  } else if (kind === 'globes') {
    g.bar('metro_paint', [p[0], yTop, p[2]], [p[0], yTop - drop, p[2]], 0.02, 0.02, { seg: 4, color: [0.2, 0.2, 0.2] });
    g.lathe('lamp_room_lit', p[0], p[2], [[0.01, yTop - drop - 0.45], [0.2, yTop - drop - 0.38], [0.25, yTop - drop - 0.22], [0.2, yTop - drop - 0.06], [0.05, yTop - drop]], { seg: 10 });
  } else if (kind === 'rods') {               // a recessed square ceiling panel holding a block of hanging glass rods
    obox(g, 'metro_plaster', p[0], yTop - 0.05, p[2], F.ax, F.az, 1.25, 1.25, 0.05, [1.05, 1.0, 0.95]);
    obox(g, 'lamp_room_lit', p[0], yTop - 0.35, p[2], F.ax, F.az, 0.9, 0.9, 0.22, [1, 1, 1]);
    if (!ctx.lod) for (let i = -3; i <= 3; i++) for (const j of [-1, 1]) { const q1 = F.P(a + i * 0.28, u + j * 0.95, 0), q2 = F.P(a + j * 0.95, u + i * 0.28, 0);
      for (const q of [q1, q2]) g.bar('metro_glass', [q[0], yTop - 0.1, q[2]], [q[0], yTop - 0.75, q[2]], 0.025, 0.025, { seg: 4 }); }
  } else if (kind === 'tiered') {             // octagonal tiered bronze pendant with frosted glass
    g.bar('gold', [p[0], yTop, p[2]], [p[0], yTop - drop, p[2]], 0.03, 0.03, { seg: 4 });
    for (const [r0, r1, y0, y1] of [[0.75, 0.55, 0.35, 0.0], [0.5, 0.35, 0.75, 0.4]]) { g.cyl('gold', p[0], p[2], yTop - drop - y0, yTop - drop - y1, r0, r1, { seg: 8, color: gold }); g.cyl('lamp_room_lit', p[0], p[2], yTop - drop - y0 + 0.06, yTop - drop - y1 - 0.06, r0 - 0.03, r1 - 0.03, { seg: 8 }); }
  } else if (kind === 'downlight') {
    obox(g, 'lamp_room_lit', p[0], yTop - 0.02, p[2], F.ax, F.az, 0.08, 0.08, 0.02, [1, 1, 1]);
  } else if (kind === 'lanterns') {
    g.bar('gold', [p[0], yTop, p[2]], [p[0], yTop - drop, p[2]], 0.02, 0.02, { seg: 4 });
    obox(g, 'gold', p[0], yTop - drop - 0.03, p[2], F.ax, F.az, 0.34, 0.34, 0.04, gold);
    obox(g, 'lamp_room_lit', p[0], yTop - drop - 0.32, p[2], F.ax, F.az, 0.26, 0.26, 0.26, [1, 1, 1]);
    obox(g, 'gold', p[0], yTop - drop - 0.6, p[2], F.ax, F.az, 0.3, 0.3, 0.03, gold);
  }
  g.remap = null;
  if (ctx.lights && ctx.lightsUsed++ % 3 === 0) ctx.lights.push(p[0], yTop - drop - 0.5, p[2], t.di, 0);
}
function standard(ctx, F, a, u, y0, sty) {         // a cup-tree lamp standard on the platform with round stools around it
  const g = ctx.g, p = F.P(a, u, 0), t = ctx.tagAt(p[0], p[2]), mc = lin(sty.wall.accent);
  g.cyl('metro_paint', p[0], p[2], y0, y0 + 3.0, 0.09, 0.07, { seg: 8, color: mc }); g.cyl('metro_paint', p[0], p[2], y0, y0 + 0.4, 0.3, 0.1, { seg: 10, color: mc });
  g.remap = t.remap;
  for (let i = 0; i < 3; i++) { const an = i / 3 * Math.PI * 2, x = p[0] + Math.cos(an) * 0.55, z = p[2] + Math.sin(an) * 0.55;
    g.bar('metro_paint', [p[0], y0 + 2.6, p[2]], [x, y0 + 3.1, z], 0.04, 0.04, { seg: 4, color: mc }); g.cyl('metro_paint', x, z, y0 + 3.1, y0 + 3.45, 0.12, 0.3, { seg: 10, color: mc }); g.cyl('lamp_room_lit', x, z, y0 + 3.42, y0 + 3.44, 0.27, 0.27, { seg: 10, caps: 't' }); }
  g.remap = null;
  if (!ctx.lod) for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2 + 0.3, x = p[0] + Math.cos(an) * 1.5, z = p[2] + Math.sin(an) * 1.5; g.cyl('wood', x, z, y0, y0 + 0.45, 0.25, 0.25, { seg: 10, caps: 't', color: [0.8, 0.6, 0.4] }); }
  if (ctx.P.p) { ctx.P.wall(p[0] - 0.1, p[2], p[0] + 0.1, p[2], y0, y0 + 3.4); }
  if (ctx.lights && ctx.lightsUsed++ % 2 === 0) ctx.lights.push(p[0], y0 + 3.0, p[2], t.di, 0);
}
function hallLightStrip(ctx, F, a0, a1, u, y) {
  const g = ctx.g, p = F.P((a0 + a1) / 2, u, 0), t = ctx.tagAt(p[0], p[2]); g.remap = t.remap;
  sbox(g, F, 'lamp_room_lit', a0, a1, u - 0.18, u + 0.18, y - 0.06, y, [1, 1, 1], 'Y'); g.remap = null;
  if (ctx.lights) for (let a = a0 + 6; a < a1; a += 24) { const q = F.P(a, u, 0); ctx.lights.push(q[0], y - 0.3, q[2], t.di, 0); }
}

function drawStationU(ctx, st, lod) {
  const g = ctx.g, F = frame(st, ctx.ox, ctx.oz), sty = stationStyle(st.name, 'u'), P = ctx.P;
  const yr = st.yr, yb = yr + BED, yp = yr + PLAT_H, A0 = st.A0, A1 = st.A1, sep = st.sep, Wh = sep / 2 + CELL_OUT, Wp = st.Wp, Lp = st.Lp;
  const vests = st.vest || [], yvMin = Math.min(...vests.map((v) => v.y), yp + 6.0);
  const yc = Math.min(yp + (sty.hallH || 5.0), yvMin - 0.6), wall = linH(sty.wall.color), acc = lin(sty.wall.accent), ceilC = mul(lin(sty.ceil.color), 1.1);
  const isVault = sty.hall === 'vault', isV3 = sty.ceil.shape === 'vault3' && sty.hall !== 'vault', cRow = Wp / 2 - 1.6;
  const yS = isVault ? Math.min(yp + 3.2, yc - 1.4) : isV3 ? yc - 1.8 : yc;
  const vr = (() => { const w = Wh, h = yc - yS; return h > 0 ? (h * h + w * w) / (2 * h) : 1e9; })();
  const vaultY = (u) => isVault ? yc - vr + Math.sqrt(Math.max(0, vr * vr - u * u)) : isV3 ? (Math.abs(u) < cRow ? yS + 1.8 * Math.cos(Math.PI * u / (2 * cRow)) : yS + 1.0 * Math.sin(Math.PI * Math.min(1, (Math.abs(u) - cRow) / (Wh - cRow)))) : yc;
  const wallMat = sty.wall.mat === 'tiles' ? 'tiles_floor' : sty.wall.mat === 'plaster' ? 'metro_ceil' : 'metro_stone';
  // the hall as a room players build in (Phys.space): its grid on the station axes, the vault as the ceiling
  if (P.p) { const o = F.P(0, 0, 0);
    for (const v of vests) { const w = st.esc ? 2.9 : 3.0; flightSpace(P, 'mt:s' + st.id, [o[0], o[2]], F, v.a_foot, v.a_head, -w, w, yp, v.y); }   // the stair wells (drawVestibule)
    P.space('mt:s' + st.id, o[0], o[2], F.ax, F.az, A0, A1, -Wh, Wh, yb - 0.05, 0, spaceCeil(-Wh, Wh, vaultY)); }
  // stair wells (ceiling holes) per vestibule
  const wells = vests.map((v) => { const slope = v.rise / Math.abs(v.a_head - v.a_foot), ca = v.a_foot + Math.sign(v.a_head - v.a_foot) * Math.max(0, (yc - 2.3 - yp) / slope); return { v, a0: Math.min(ca, v.a_head), a1: Math.max(ca, v.a_head), u: 3.3 }; });
  // ---- track walls (both sides) and the track zone
  for (const sd of [-1, 1]) {
    const u = Wh * sd, n = [0, -sd, 0];
    squad(g, F, 'metro_bed', [[A0, u, yb], [A1, u, yb], [A1, u, yp + 0.25], [A0, u, yp + 0.25]], n, [0.42, 0.4, 0.38]);
    squad(g, F, wallMat, [[A0, u, yp + 0.25], [A1, u, yp + 0.25], [A1, u, yS], [A0, u, yS]], n, wall);
    if (sty.wall.base) squad(g, F, 'metro_stone', [[A0, u - sd * 0.01, yp + 0.25], [A1, u - sd * 0.01, yp + 0.25], [A1, u - sd * 0.01, yp + 1.0], [A0, u - sd * 0.01, yp + 1.0]], n, lin(sty.wall.base));      // dark stone plinth
    // ornament panels per column bay on the track walls
    if (!lod && sty.wall.ornament !== 'none') {
      const step = sty.col.step || 6;
      for (let a = -Lp / 2 + step / 2; a < Lp / 2 - 1; a += step) {
        const h0 = yp + 1.6, h1 = Math.min(yc - 0.5, yp + 3.6), hw = step * 0.3, uu = u - sd * 0.03;
        const m = sty.wall.ornament === 'majolica' ? 'majolica' : sty.wall.ornament === 'medallions' ? 'majolica' : 'metro_stone';
        if (sty.wall.ornament === 'medallions') {          // round ceramic medallion: a disc of triangles in the wall plane
          const yc0 = (h0 + h1) / 2, r = Math.min(0.95, (h1 - h0) / 2), N = 20, ring = [];
          for (let i = 0; i <= N; i++) { const t = i / N * Math.PI * 2; ring.push([a + Math.cos(t) * r, uu - sd * 0.01, yc0 + Math.sin(t) * r]); }
          for (let i = 0; i < N; i++) { const c = [a, uu - sd * 0.01, yc0], p1 = ring[i], p2 = ring[i + 1];
            squad(g, F, m, [c, p1, p2, c], n, acc, [[0.5, 0.5], [0.5 + (p1[0] - a) / r / 2, 0.5 + (p1[2] - yc0) / r / 2], [0.5 + (p2[0] - a) / r / 2, 0.5 + (p2[2] - yc0) / r / 2], [0.5, 0.5]]); }
          squad(g, F, 'gold', [[a - r - 0.06, uu - sd * 0.005, yc0 - r - 0.06], [a + r + 0.06, uu - sd * 0.005, yc0 - r - 0.06], [a + r + 0.06, uu - sd * 0.005, yc0 + r + 0.06], [a - r - 0.06, uu - sd * 0.005, yc0 + r + 0.06]], n, [0.35, 0.33, 0.3]);
        }
        else squad(g, F, m, [[a - hw, uu, h0], [a + hw, uu, h0], [a + hw, uu, h1], [a - hw, uu, h1]], n, acc, sty.wall.ornament === 'majolica' ? [[0, 0], [1, 0], [1, 1], [0, 1]] : null);
      }
      // station name band
      squad(g, F, 'metro_paint', [[-Lp / 4, u - sd * 0.04, yp + 3.9], [Lp / 4, u - sd * 0.04, yp + 3.9], [Lp / 4, u - sd * 0.04, yp + 4.3], [-Lp / 4, u - sd * 0.04, yp + 4.3]], n, mul(acc, 0.6));
    }
    swall(P, F, A0, u, A1, u, yb - 0.5, yc);
    // track bed, rails along the hall
    const ut = (sep / 2) * sd;
    squad(g, F, 'metro_bed', [[A0, ut - 1.45 * sd, yb], [A1, ut - 1.45 * sd, yb], [A1, u, yb], [A0, u, yb]], [0, 0, 1], [0.6, 0.58, 0.55]);
    if (P.p) sfloor(P, F, A0, A1, Math.min(ut - 1.45 * sd, u), Math.max(ut - 1.45 * sd, u), yb);
    for (const ur of [-0.762, 0.762]) sbox(g, F, 'metro_rail', A0, A1, ut + ur - 0.036, ut + ur + 0.036, yr - 0.16, yr, [1, 1, 1], 'yxX');
    if (!lod) for (let a = A0 + 0.375; a < A1; a += 0.75) sbox(g, F, 'metro_sleeper', a - 0.13, a + 0.13, ut - 1.25, ut + 1.25, yb, yr - 0.16, [1, 1, 1], 'y');
    sbox(g, F, 'metro_paint', A0, A1, ut + 1.55 * sd - 0.12, ut + 1.55 * sd + 0.12, yr + 0.02, yr + 0.06, [0.3, 0.22, 0.12], 'y');
    // platform edge face (dark), with the under-platform recess
    const ue = (Wp / 2) * sd;
    squad(g, F, 'metro_bed', [[A0, ue, yb], [A1, ue, yb], [A1, ue, yp], [A0, ue, yp]], [0, sd, 0], [0.35, 0.34, 0.33]);
    if (P.p) swall(P, F, A0, ue, A1, ue, yb - 0.2, yp, true);
    // the tunnel walkway face (0.15 m behind the platform edge) meets the hall end walls: close the slot between them, both faces
    for (const aa of [A0, A1]) { const uw2 = (sep / 2 + CELL_WALK) * sd;
      for (const nd of [-1, 1]) squad(g, F, 'metro_bed', [[aa, uw2, yb - 0.05], [aa, ue, yb - 0.05], [aa, ue, yp], [aa, uw2, yp]], [nd, 0, 0], [0.35, 0.34, 0.33]); }
    // steps from the track up to the platform at both hall ends (staff use)
    for (const e of [-1, 1]) {
      const aa = e > 0 ? A1 - 1.0 : A0 + 1.0, a0 = aa - e * 2.4, uo = ue + sd * 0.75;
      for (let i = 0; i < 6; i++) { const f0 = i / 6, f1 = (i + 1) / 6, y1 = yb + (yp - yb) * f1; sbox(g, F, 'concrete', Math.min(a0 + e * 2.4 * f0, a0 + e * 2.4 * f1), Math.max(a0 + e * 2.4 * f0, a0 + e * 2.4 * f1), Math.min(ue, uo), Math.max(ue, uo), yb, y1, [0.7, 0.7, 0.68], 'y'); }
      if (P.p) sramp(P, F, a0, aa, Math.min(ue, uo), Math.max(ue, uo), yb, yp);
    }
  }
  // ---- platform top (granite pattern), edge strips
  const fc = sty.floor.colors.map(linH), pat = sty.floor.pattern;
  const lampSpots = [];                             // lamp standards (Bodomzor): one group every 16 m, clear of the stair wells and floor openings
  if (sty.lights === 'standards') for (let a = -Lp / 2 + 18; a < Lp / 2 - 10; a += 16) if (!wells.some((w) => a > Math.min(w.v.a_foot, w.v.a_head) - 4 && a < Math.max(w.v.a_foot, w.v.a_head) + 4) && !(st.phole || []).some((h) => a > h.a0 - 3 && a < h.a1 + 3)) lampSpots.push(a);
  const stripW = 1.0;
  // openings in the platform floor (stairs down to a direct transfer tunnel): every floor quad / surface is cut around them
  const pholes = (st.phole || []).map((h) => [h.a0, h.a1, -h.w / 2, h.w / 2]);
  const pcut = (r) => { let out = [r]; for (const [h0, h1, v0, v1] of pholes) { const nx = []; for (const [a0, a1, u0, u1] of out) {
      if (a1 <= h0 || a0 >= h1 || u1 <= v0 || u0 >= v1) { nx.push([a0, a1, u0, u1]); continue; }
      if (a0 < h0) nx.push([a0, h0, u0, u1]); if (a1 > h1) nx.push([h1, a1, u0, u1]);
      const b0 = Math.max(a0, h0), b1 = Math.min(a1, h1); if (u0 < v0) nx.push([b0, b1, u0, v0]); if (u1 > v1) nx.push([b0, b1, v1, u1]); } out = nx; } return out.filter((q) => q[1] - q[0] > 1e-3 && q[3] - q[2] > 1e-3); };
  const pq = (a0, a1, u0, u1, col) => { for (const [b0, b1, v0, v1] of pcut([a0, a1, u0, u1])) squad(g, F, 'metro_granite', [[b0, v0, yp], [b1, v0, yp], [b1, v1, yp], [b0, v1, yp]], [0, 0, 1], col); };
  for (const sd of [-1, 1]) squad(g, F, 'metro_granite', [[A0, (Wp / 2 - 0.45) * sd, yp], [A1, (Wp / 2 - 0.45) * sd, yp], [A1, (Wp / 2) * sd, yp], [A0, (Wp / 2) * sd, yp]], [0, 0, 1], lin('#d8cfae'));
  const uIn = Wp / 2 - 0.45;
  if (pat === 'checker' && !lod) {
    const n = Math.max(2, Math.round(uIn * 2 / 2.4));
    for (let a = A0, ia = 0; a < A1 - 1e-6; a += 2.4, ia++) for (let j = 0; j < n; j++) { const u0 = -uIn + j * uIn * 2 / n, u1 = u0 + uIn * 2 / n; pq(a, Math.min(A1, a + 2.4), u0, u1, fc[(ia + j) % fc.length]); }
  } else if (pat === 'stripes' && !lod) {
    const n = Math.max(3, Math.round(uIn * 2 / stripW)); for (let j = 0; j < n; j++) { const u0 = -uIn + j * uIn * 2 / n, u1 = u0 + uIn * 2 / n; pq(A0, A1, u0, u1, fc[j % fc.length]); }
  } else if (pat === 'stars' && !lod) {            // light stone with two dark lines along the platform and 8-point star inlays under the lamp groups
    pq(A0, A1, -uIn, uIn, fc[0]);
    for (const sd of [-1, 1]) { const uc = (uIn - 1.0) * sd; squad(g, F, 'metro_granite', [[A0, uc - 0.18, yp + 0.003], [A1, uc - 0.18, yp + 0.003], [A1, uc + 0.18, yp + 0.003], [A0, uc + 0.18, yp + 0.003]], [0, 0, 1], fc[1 % fc.length]); }
    const star = (ac, R, y, col) => { const N = 16, rIn = R * Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8);
      for (let i = 0; i < N; i++) { const t0 = i / N * Math.PI * 2 + Math.PI / 8, t1 = (i + 1) / N * Math.PI * 2 + Math.PI / 8, r0 = i % 2 ? rIn : R, r1 = i % 2 ? R : rIn;
        squad(g, F, 'metro_granite', [[ac, 0, y], [ac + Math.cos(t0) * r0, Math.sin(t0) * r0, y], [ac + Math.cos(t1) * r1, Math.sin(t1) * r1, y], [ac, 0, y]], [0, 0, 1], col); } };
    for (const ac of lampSpots) if (!pholes.some(([h0, h1]) => ac > h0 - 3 && ac < h1 + 3)) { star(ac, 2.6, yp + 0.005, fc[1 % fc.length]); star(ac, 2.25, yp + 0.008, fc[2 % fc.length]); }
  } else if (pat === 'border' && !lod) {
    pq(A0, A1, -uIn, -uIn + 1.2, fc[1 % fc.length]); pq(A0, A1, uIn - 1.2, uIn, fc[1 % fc.length]); pq(A0, A1, -uIn + 1.2, uIn - 1.2, fc[0]);
  } else pq(A0, A1, -uIn, uIn, fc[0]);
  if (P.p) for (const [b0, b1, v0, v1] of pcut([A0, A1, -Wp / 2, Wp / 2])) sfloor(P, F, b0, b1, v0, v1, yp);
  // the far end of each floor opening (where the flight is deepest) gets a railing; its sides are the flight's parapets
  for (const h of st.phole || []) { const far = h.top === h.a0 ? h.a1 : h.a0;
    sbox(g, F, 'metro_stone', far - 0.12, far + 0.12, -h.w / 2 - 0.3, h.w / 2 + 0.3, yp, yp + 1.0, wall, 'y');
    if (P.p) swall(P, F, far, -h.w / 2 - 0.3, far, h.w / 2 + 0.3, yp - 0.2, yp + 1.1, true);
    const ds = Math.sign(far - h.top); sign(g, F, 'METRO', h.top - ds * 1.0, 0, yp + 2.4, -ds, true); }
  for (let a = A0 + 6; a < A1 - 5; a += 9) if (!pholes.some(([h0, h1]) => a > h0 - 1 && a < h1 + 1)) zspawn(P, F, a, 0, yp, 1);       // along the platform
  // ---- ceiling with the stair wells cut out
  const ceilMat = sty.ceil.shape === 'flat' || sty.ceil.shape === 'coffered' ? 'metro_ceil' : 'metro_ceil';
  const cut = [A0, ...wells.flatMap((w) => [w.a0, w.a1]), A1].sort((a, b) => a - b);
  const NV = lod ? 6 : 16;
  const ceilStrip = (a0, a1, u0, u1) => {
    if (!isVault && !isV3) { squad(g, F, ceilMat, [[a0, u0, yc], [a1, u0, yc], [a1, u1, yc], [a0, u1, yc]], [0, 0, -1], ceilC); return; }
    const n = Math.max(isV3 ? 6 : 2, Math.round((isV3 ? 2 : 1) * NV * (u1 - u0) / (2 * Wh)));
    for (let i = 0; i < n; i++) { const ua = u0 + (u1 - u0) * i / n, ub = u0 + (u1 - u0) * (i + 1) / n, ya = vaultY(ua), yb = vaultY(ub), nu = -(ya - yb) , nv = -(ub - ua), l = Math.hypot(nu, nv);
      const sl = (yb - ya) / ((ub - ua) || 1), nl = Math.hypot(sl, 1); squad(g, F, ceilMat, [[a0, ua, ya], [a1, ua, ya], [a1, ub, yb], [a0, ub, yb]], [0, sl / nl, -1 / nl], ceilC, [[a0, ua], [a1, ua], [a1, ub], [a0, ub]]); }
  };
  for (let i = 0; i < cut.length - 1; i++) {
    const a0 = cut[i], a1 = cut[i + 1], inWell = wells.some((w) => a0 >= w.a0 - 1e-6 && a1 <= w.a1 + 1e-6);
    if (inWell) { ceilStrip(a0, a1, -Wh, -3.3); ceilStrip(a0, a1, 3.3, Wh); }
    else ceilStrip(a0, a1, -Wh, Wh);
  }
  if (!lod && sty.ceil.bands && (isVault || isV3)) for (let a = -Lp / 2 + (sty.ceil.bandStep || 6) / 2; a < Lp / 2; a += sty.ceil.bandStep || 6) {    // transverse arch bands / ribs on the vault
    if (wells.some((w) => a > w.a0 - 1 && a < w.a1 + 1)) continue; const bc = lin(sty.ceil.bands), N2 = 16;
    for (let i = 0; i < N2; i++) { const ua = -Wh + 2 * Wh * i / N2, ub = -Wh + 2 * Wh * (i + 1) / N2, ya = vaultY(ua) - 0.04, yb = vaultY(ub) - 0.04; const bw = (sty.ceil.bandW || 0.9) / 2; squad(g, F, sty.ceil.bandMat || 'metro_ceil', [[a - bw, ua, ya], [a + bw, ua, ya], [a + bw, ub, yb], [a - bw, ub, yb]], [0, 0, -1], bc, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  }
  for (const w of wells) {                           // well sides up to the vestibule floor
    const yv = w.v.y, yw = vaultY(3.3);
    for (const sd of [-1, 1]) squad(g, F, 'metro_ceil', [[w.a0, 3.3 * sd, yw], [w.a1, 3.3 * sd, yw], [w.a1, 3.3 * sd, yv], [w.a0, 3.3 * sd, yv]], [0, -sd, 0], ceilC);
    const ai = w.v.e > 0 ? w.a0 : w.a1; squad(g, F, 'metro_ceil', [[ai, -3.3, yw], [ai, 3.3, yw], [ai, 3.3, yv], [ai, -3.3, yv]], [w.v.e, 0, 0], ceilC);
  }
  // ceiling detail: coffers / ribs / vault ribs between the column rows (visual only, below yc)
  const rows = sty.hall === 'columns' ? [-(Wp / 2 - 1.6), Wp / 2 - 1.6] : sty.hall === 'columns2' ? [0] : [];
  const step = sty.col.step || 6;
  if (!lod && !isVault && !isV3 && (sty.ceil.shape === 'coffered' || sty.ceil.shape === 'ribs' || sty.ceil.shape === 'vault' || sty.ceil.shape === 'domes')) {
    for (let a = -Lp / 2 + step; a < Lp / 2 - 0.5; a += step) {
      if (wells.some((w) => a > w.a0 - 0.5 && a < w.a1 + 0.5)) continue;
      sbox(g, F, 'metro_ceil', a - 0.2, a + 0.2, -Wh, Wh, yc - 0.45, yc, mul(ceilC, 0.93), 'Y');
    }
    if (sty.ceil.shape === 'coffered') for (const u of [-(Wp / 2 - 1.6), Wp / 2 - 1.6]) sbox(g, F, 'metro_ceil', A0, A1, u - 0.25, u + 0.25, yc - 0.45, yc, mul(ceilC, 0.93), 'Y');
    if (sty.ceil.shape === 'domes') for (let a = -Lp / 2 + step * 1.5; a < Lp / 2 - step; a += step * 2) {
      if (wells.some((w) => a > w.a0 - 3 && a < w.a1 + 3)) continue;
      // domed bay seen from below: a ceramic disc on the ceiling inside a moulded ring
      const p = F.P(a, 0, 0); g.cyl('metro_ceil', p[0], p[2], yc - 0.4, yc, 2.25, 2.25, { seg: 24, color: mul(ceilC, 0.92) });
      const N = 24; for (let i = 0; i < N; i++) { const t0 = i / N * Math.PI * 2, t1 = (i + 1) / N * Math.PI * 2, c = [a, 0, yc - 0.01], q1 = [a + Math.cos(t0) * 2.2, Math.sin(t0) * 2.2, yc - 0.01], q2 = [a + Math.cos(t1) * 2.2, Math.sin(t1) * 2.2, yc - 0.01];
        squad(g, F, 'majolica', [c, q1, q2, c], [0, 0, -1], acc, [[0.5, 0.5], [0.5 + Math.cos(t0) / 2, 0.5 + Math.sin(t0) / 2], [0.5 + Math.cos(t1) / 2, 0.5 + Math.sin(t1) / 2], [0.5, 0.5]]); }
    }
  }
  // ---- columns / pylons and lights
  const colTop = isV3 ? yS : yc - (sty.ceil.shape === 'flat' ? 0 : 0.45);
  for (let a = -Lp / 2 + step; a < Lp / 2 - 0.5; a += step) {
    if (wells.some((w) => a > Math.min(w.v.a_foot, w.v.a_head) - 4.5 && a < Math.max(w.v.a_foot, w.v.a_head) + 4.5)) continue;
    for (const u of rows) {
      if (Math.abs(u) < 2.5 && (st.phole || []).some((h) => a > h.a0 - 2 && a < h.a1 + 2)) continue;
      column3(g, F, sty, a, u, yp, colTop, lod, ctx);
      if (P.p) { const w = sty.col.w / 2; swall(P, F, a - w, u, a + w, u, yp, colTop); swall(P, F, a, u - w, a, u + w, yp, colTop); }
    }
    if (sty.hall === 'pylons') for (const sd of [-1, 1]) { { const pl = (sty.col.pl || 3.0) / 2, pd = (sty.col.pd || 1.8) / 2; sbox(g, F, 'metro_stone', a - pl, a + pl, (Wp / 2 - 2.4) * sd - pd, (Wp / 2 - 2.4) * sd + pd, yp, isV3 ? yS : yc, linH(sty.col.color), 'y'); if (P.p) { swall(P, F, a - pl, (Wp / 2 - 2.4) * sd, a + pl, (Wp / 2 - 2.4) * sd, yp, isV3 ? yS : yc); swall(P, F, a, (Wp / 2 - 2.4) * sd - pd, a, (Wp / 2 - 2.4) * sd + pd, yp, isV3 ? yS : yc); } } }
  }
  ctx.lightsUsed = 0;
  if (sty.lights === 'strips' || sty.lights === 'coffers') { for (const u of sty.hall === 'columns' ? [0, -(Wh - 1.2), Wh - 1.2] : isVault ? [-(Wh - 2.2), Wh - 2.2] : [-(Wp / 4), Wp / 4]) { const yl = isVault || isV3 ? vaultY(u) - 0.02 : yc - (sty.ceil.shape === 'flat' ? 0 : 0.45); let a0 = A0 + 2; for (const w of [...wells].sort((x, y) => x.a0 - y.a0)) { if (w.a0 > a0 + 1) hallLightStrip(ctx, F, a0, w.a0 - 0.6, u, yl); a0 = Math.max(a0, w.a1 + 0.6); } if (A1 - 2 > a0 + 1) hallLightStrip(ctx, F, a0, A1 - 2, u, yl); } }
  else if (sty.lights === 'coves') { for (const sd of [-1, 1]) hallLightStrip(ctx, F, A0 + 2, A1 - 2, (Wh - 0.5) * sd, yc - 0.02); for (let a = -Lp / 2 + 3; a < Lp / 2 - 2; a += 6) for (const u of [-2.5, 2.5]) chandelier(ctx, F, 'downlight', a, u, yc, 0, sty); }
  else if (sty.lights === 'standards') { for (const a of lampSpots) standard(ctx, F, a, 0, yp, sty);
    for (const sd of [-1, 1]) hallLightStrip(ctx, F, A0 + 2, A1 - 2, (Wh - 2.2) * sd, vaultY((Wh - 2.2) * sd) - 0.02); }
  else for (let a = -Lp / 2 + step * 1.5; a < Lp / 2 - step / 2; a += sty.lightStep || (sty.lights === 'rods' ? step : step * 2)) { if (wells.some((w) => a > w.a0 - 1.5 && a < w.a1 + 1.5)) continue; chandelier(ctx, F, sty.lights, a, 0, yc, Math.max(0.05, Math.min(isVault || isV3 ? 1.6 : sty.lights === 'rods' ? 0.05 : 0.9, yc - yp - 3.4)), sty); if (sty.hall === 'columns' && !isV3 && sty.lights !== 'rods') for (const sd of [-1, 1]) chandelier(ctx, F, sty.lights, a, (Wh - 1.8) * sd, yc, 0.6, sty); }
  if (sty.sconces) for (let a = -Lp / 2 + step; a < Lp / 2 - step / 2; a += step) for (const sd of [-1, 1]) {   // bowl chandeliers on brackets along the track walls
    const p = F.P(a, (Wh - 0.45) * sd, 0), q = F.P(a, (Wh - 0.02) * sd, 0), y = Math.min(yp + 2.9, yS - 0.4), t = ctx.tagAt(p[0], p[2]), gold = lin(sty.sconces);
    g.bar('gold', [q[0], y + 0.25, q[2]], [p[0], y + 0.05, p[2]], 0.04, 0.04, { seg: 4, color: gold }); g.remap = t.remap;
    g.cyl('gold', p[0], p[2], y - 0.25, y, 0.12, 0.42, { seg: 12, color: gold }); g.cyl('lamp_room_lit', p[0], p[2], y - 0.02, y + 0.02, 0.4, 0.4, { seg: 12 }); g.remap = null;
    if (ctx.lights && ctx.lightsUsed++ % 4 === 0) ctx.lights.push(p[0], y + 0.3, p[2], t.di, 0);
  }
  // benches on the platform between columns (drawn near only; their collision at every detail, so the camps (camps.js) fit the same)
  for (let a = -Lp / 2 + step * 2.5; a < Lp / 2 - step * 2; a += step * 3) {
    if (wells.some((w) => a > Math.min(w.v.a_foot, w.v.a_head) - 7 && a < Math.max(w.v.a_foot, w.v.a_head) + 7)) continue;
    if ((st.phole || []).some((h) => a > h.a0 - 3 && a < h.a1 + 3)) continue;
    if (!lod) { sbox(g, F, 'wood', a - 1.2, a + 1.2, -0.25, 0.25, yp + 0.42, yp + 0.47, [0.75, 0.55, 0.35], ''); sbox(g, F, 'metro_stone', a - 1.0, a + 1.0, -0.2, 0.2, yp, yp + 0.42, wall, 'y'); }
    if (P.p) swall(P, F, a - 1.2, 0, a + 1.2, 0, yp, yp + 0.5, true);
  }
  // ---- end walls with the two cell openings
  const capV = (l) => (isVault || isV3 ? vaultY(l) : yc) - yr - 0.02;          // the hall's ceiling over the cell openings (above rail)
  for (const [a, dir] of [[A0, 1], [A1, -1]]) {
    const outer = [[-Wh, BED], [Wh, BED], [Wh, yc - yr], [-Wh, yc - yr]];
    const S1 = { sep: () => sep, x: () => F.X(a, 0), z: () => F.Z(a, 0), y: () => yr, tx: () => F.ax, tz: () => F.az };
    crossWall(g, S1, 0, outer, dir, wallMat, wall, lod, capV);
    // where the tunnel's arch rises above the hall's ceiling, a lintel closes the cell at the hall end (seen from the tunnel)
    const arch = CELL_PTS[0].slice(2, -3);                                      // (CELL_OUT, SPRING) over the crown to (CELL_IN, SPRING)
    for (const sd of [-1, 1]) for (let i = 0; i < arch.length - 1; i++) {
      const l0 = sd * (sep / 2 + arch[i][0]), l1 = sd * (sep / 2 + arch[i + 1][0]), v0 = arch[i][1], v1 = arch[i + 1][1], c0 = Math.min(v0, capV(l0)), c1 = Math.min(v1, capV(l1));
      if (v0 - c0 < 0.005 && v1 - c1 < 0.005) continue;
      const q = [[a, l0, yr + c0], [a, l1, yr + c1], [a, l1, yr + v1], [a, l0, yr + v0]];      // the first triangle must not be degenerate
      squad(g, F, wallMat, v1 - c1 < 0.005 ? [q[3], q[0], q[1], q[2]] : q, [-dir, 0, 0], wall);
    }
    if (P.p) for (const sd of [-1, 1]) swall(P, F, a, sd * (sep / 2 + CELL_IN), a, sd * (sep / 2 - CELL_WALK + 0.0) * 0 + sd * 0.01, yb - 0.5, yc);
  }
  // ---- stairs / escalators and the vestibules
  for (const v of vests) drawVestibule(ctx, st, F, sty, v, yp, yc, Wh, lod);
}

function drawVestibule(ctx, st, F, sty, v, yp, yc, Wh, lod) {
  const g = ctx.g, P = ctx.P, e = v.e, yv = v.y, H = v.h, hw = v.w / 2, a0 = Math.min(v.a0, v.a1), a1 = Math.max(v.a0, v.a1), af = v.a_foot, ah = v.a_head;
  const wall = linH(sty.wall.color), acc = lin(sty.wall.accent), fc = sty.floor.colors.map(linH);
  const wellA0 = Math.min(af, ah), wellA1 = Math.max(af, ah), uw = 3.0;
  const slope = (yv - yp) / Math.abs(ah - af);
  if (P.p) { const o = F.P(0, 0, 0); P.space('mt:s' + st.id, o[0], o[2], F.ax, F.az, a0, a1, -hw, hw, yv - 0.05, 0, [yv + H]); }   // on the station's grid
  // ---- stair / escalator from the platform (foot) to the vestibule (head)
  const yAt = (a) => yp + (yv - yp) * Math.min(1, Math.max(0, (a - af) / (ah - af)));
  if (st.esc) {
    for (const [u0, u1] of [[-2.9, -1.9], [-0.5, 0.5], [1.9, 2.9]]) {
      // step band (ribbed metal), balustrades
      const c = [[af, u0, yp + 0.05], [ah, u0, yv + 0.05], [ah, u1, yv + 0.05], [af, u1, yp + 0.05]];
      squad(g, F, 'metal_corrugated', [c[0], c[3], c[2], c[1]].map((q) => q), [-(slope) * Math.sign(ah - af), 0, 1], [0.5, 0.5, 0.52], [[0, 0], [1, 0], [1, 8], [0, 8]]);
      for (const ub of [u0 - 0.1, u1 + 0.1]) {
        for (const sd of [-1, 1]) squad(g, F, 'metro_paint', [[af - e * 0.0, ub + sd * 0.06, yp], [ah, ub + sd * 0.06, yv], [ah, ub + sd * 0.06, yv + 1.0], [af, ub + sd * 0.06, yp + 1.0]], [0, sd, 0], [0.75, 0.73, 0.7]);
        squad(g, F, 'rubber', [[af, ub - 0.06, yp + 1.0], [ah, ub - 0.06, yv + 1.0], [ah, ub + 0.06, yv + 1.0], [af, ub + 0.06, yp + 1.0]], [0, 0, 1], null);
        if (P.p) swall(P, F, af, ub, ah, ub, yp - 0.2, yv + 1.1, true);
      }
    }
    // fixed stair between the escalators
    stairFlight(g, F, af, ah, -1.75, -0.65, yp, yv, 'metro_granite', fc[0]);
    stairFlight(g, F, af, ah, 0.65, 1.75, yp, yv, 'metro_granite', fc[0]);
    if (P.p) { sramp(P, F, af, ah, -2.9, 2.9, yp, yv); }
  } else {
    stairFlight(g, F, af, ah, -uw, uw, yp, yv, 'metro_granite', fc[0], lod);
    if (P.p) sramp(P, F, af, ah, -uw, uw, yp, yv);
    if (!lod) for (const u of [-uw, 0, uw]) { const A = F.P(af, u, yp + 0.95), B = F.P(ah, u, yv + 0.95); g.bar('metro_paint', A, B, 0.03, 0.03, { seg: 5, color: [0.75, 0.7, 0.5] }); }
  }
  // the flight is a solid block: side walls (inner and outer faces, top), and a closed end under the stair head
  const uo = uw + 0.6;
  for (const sd of [-1, 1]) {
    squad(g, F, 'metro_stone', [[af, uw * sd + 0.3 * sd, yp], [ah, uw * sd + 0.3 * sd, yp], [ah, uw * sd + 0.3 * sd, yv], [af, uw * sd + 0.3 * sd, yAt(af)]], [0, -sd, 0], wall);
    squad(g, F, 'metro_stone', [[af, uo * sd, yp], [ah, uo * sd, yp], [ah, uo * sd, yv + 0.15], [af, uo * sd, yp + 0.15]], [0, sd, 0], wall);
    squad(g, F, 'metro_stone', [[af, (uw + 0.3) * sd, yp + 0.15], [ah, (uw + 0.3) * sd, yv + 0.15], [ah, uo * sd, yv + 0.15], [af, uo * sd, yp + 0.15]], [-(yv - yp) / (ah - af), 0, 1], mul(wall, 0.9));
    squad(g, F, 'metro_stone', [[af, (uw + 0.3) * sd, yp], [af, uo * sd, yp], [af, uo * sd, yp + 0.15], [af, (uw + 0.3) * sd, yp + 0.15]], [-Math.sign(ah - af), 0, 0], wall);
    if (P.p) swall(P, F, af, (uw + 0.3) * sd, ah, (uw + 0.3) * sd, yp - 0.2, yv + 1.2, true);
  }
  squad(g, F, 'metro_stone', [[ah, -uo, yp], [ah, uo, yp], [ah, uo, yv], [ah, -uo, yv]], [Math.sign(ah - af), 0, 0], wall);
  if (P.p) swall(P, F, ah, -uo, ah, uo, yp - 0.2, yv - 0.3, false);
  // ---- vestibule floor (minus the well), ceiling, walls
  const floorCol = fc[fc.length > 1 ? 1 : 0];
  const parts = [[a0, wellA0, -hw, hw], [wellA1, a1, -hw, hw], [wellA0, wellA1, -hw, -uw - 0.3], [wellA0, wellA1, uw + 0.3, hw]].filter((p) => p[1] - p[0] > 0.05);
  // the well end beyond the stair head is open (head lands on the floor)
  for (const [b0, b1, u0, u1] of parts) {
    squad(g, F, 'metro_granite', [[b0, u0, yv], [b1, u0, yv], [b1, u1, yv], [b0, u1, yv]], [0, 0, 1], floorCol);
    if (P.p) sfloor(P, F, b0, b1, u0, u1, yv);
    if (b1 - b0 > 3 && u1 - u0 > 3) zspawn(P, F, (b0 + b1) / 2, (u0 + u1) / 2, yv, 1);   // the vestibule
  }
  squad(g, F, 'metro_plaster', [[a0, -hw, yv + H], [a1, -hw, yv + H], [a1, hw, yv + H], [a0, hw, yv + H]], [0, 0, -1], lin(sty.ceil.color));
  // railing round the well on the vestibule floor (sides and the inner end)
  if (!lod) {
    const inner = e > 0 ? wellA0 : wellA1;
    for (const sd of [-1, 1]) { sbox(g, F, 'metro_stone', wellA0, wellA1, (uw + 0.3) * sd - 0.12, (uw + 0.3) * sd + 0.12, yv, yv + 1.0, wall, 'y'); }
    sbox(g, F, 'metro_stone', inner - 0.12, inner + 0.12, -(uw + 0.42), uw + 0.42, yv, yv + 1.0, wall, 'y');
  }
  if (P.p) { for (const sd of [-1, 1]) swall(P, F, wellA0, (uw + 0.3) * sd, wellA1, (uw + 0.3) * sd, yv - 0.1, yv + 1.1, true); const inner = e > 0 ? wellA0 : wellA1; swall(P, F, inner, -(uw + 0.3), inner, uw + 0.3, yv - 0.1, yv + 1.1, true); }
  // walls with openings: side walls u = ±hw, the outer end wall a = v.a1, the inner end wall a = v.a0
  const opens = [...(v.open || []), ...(v.xfer || [])];          // street openings and transfer passages
  const wallRun = (side, from, to, fixed, isEnd) => {
    // wall along a (side walls) or along u (end walls), split at openings on that wall
    const gaps = opens.filter((o) => o.side === side).map((o) => isEnd ? [o.u - o.w / 2, o.u + o.w / 2, o.h] : [o.a - o.w / 2, o.a + o.w / 2, o.h]).sort((x, y) => x[0] - y[0]);
    let c = from; const segs = [];
    for (const [g0, g1, h] of gaps) { if (g0 > c) segs.push([c, g0, 0]); segs.push([g0, g1, h]); c = g1; }
    if (to > c) segs.push([c, to, 0]);
    for (const [s0, s1, h] of segs) {
      const lo = h ? yv + h : yv;
      const C = (s, y) => isEnd ? [fixed, s, y] : [s, fixed, y];
      const nrm = isEnd ? [fixed > 0 ? -1 : 1, 0, 0] : [0, fixed > 0 ? -1 : 1, 0];
      squad(g, F, h ? 'metro_plaster' : 'metro_stone', [C(s0, lo), C(s1, lo), C(s1, yv + H), C(s0, yv + H)], nrm, h ? lin(sty.ceil.color) : wall);
      if (!h && !lod) squad(g, F, 'metro_granite', [C(s0, yv), C(s1, yv), C(s1, yv + 0.15), C(s0, yv + 0.15)].map(([a, u, y]) => isEnd ? [a + (fixed > 0 ? -0.01 : 0.01), u, y] : [a, u + (fixed > 0 ? -0.01 : 0.01), y]), nrm, mul(floorCol, 0.6));
      if (P.p) { const A = C(s0, 0), B = C(s1, 0); swall(P, F, A[0], A[1], B[0], B[1], h ? yv + h : yv - 0.3, yv + H + 0.3); }
      if (h) {                                 // reveal of the opening through the 0.3 m wall, and the floor in it
        const t = fixed > 0 ? 0.3 : -0.3;
        const R = (s, y, d) => isEnd ? [fixed + d, s, y] : [s, fixed + d, y];
        squad(g, F, 'metro_granite', [R(s0, yv, 0), R(s1, yv, 0), R(s1, yv, t), R(s0, yv, t)], [0, 0, 1], floorCol);
        for (const s of [s0, s1]) squad(g, F, 'metro_stone', [R(s, yv, 0), R(s, yv, t), R(s, yv + h, t), R(s, yv + h, 0)], isEnd ? [0, s === s0 ? 1 : -1, 0] : [s === s0 ? 1 : -1, 0, 0], wall);
        squad(g, F, 'metro_plaster', [R(s0, yv + h, 0), R(s1, yv + h, 0), R(s1, yv + h, t), R(s0, yv + h, t)], [0, 0, -1], wall);
        if (P.p) { const c0 = R((s0 + s1) / 2, 0, t / 2); const cc = isEnd ? F.P(c0[0], c0[1], 0) : F.P(c0[0], c0[1], 0); P.floor(cc[0], cc[2], F.ax, F.az, isEnd ? 0.15 + 0.13 : (s1 - s0) / 2 + 0.13, isEnd ? (s1 - s0) / 2 + 0.13 : 0.15 + 0.13, yv);
          for (const s of [s0, s1]) { const A = R(s, 0, 0), B = R(s, 0, t); swall(P, F, A[0], A[1], B[0], B[1], yv - 0.3, yv + H + 0.3); } }
      }
    }
  };
  wallRun('L', a0, a1, -hw, false); wallRun('R', a0, a1, hw, false);
  wallRun('E', -hw, hw, e > 0 ? a1 : a0, true);
  // inner end wall (no openings)
  const ai = e > 0 ? a0 : a1;
  squad(g, F, 'metro_stone', [[ai, -hw, yv], [ai, hw, yv], [ai, hw, yv + H], [ai, -hw, yv + H]], [e, 0, 0], wall);
  if (P.p) swall(P, F, ai, -hw, ai, hw, yv - 0.3, yv + H + 0.3);
  // ---- turnstile line, ticket office, staff rooms
  const at = e * (st.Lp / 2 + 5.5), gates = Math.abs(v.a1) >= st.Lp / 2 + 7.5;      // a short hall (an entrance stair right beyond it) is exit-only: no turnstiles
  const nT = 8, span = 2 * hw - 5.0, gap = span / nT;
  for (let i = 0; i <= nT && gates; i++) {
    const u = -hw + 2.5 + i * gap;
    sbox(g, F, 'metro_paint', at - 0.5, at + 0.5, u - 0.12, u + 0.12, yv, yv + 1.0, [0.62, 0.64, 0.66], 'y');
    if (!lod) { sbox(g, F, 'metro_glass', at - 0.3, at + 0.3, u - 0.1, u + 0.1, yv + 1.0, yv + 1.02, [1, 1, 1]); sbox(g, F, 'lamp_room_lit', at - 0.48 * e, at - 0.42 * e, u - 0.05, u + 0.05, yv + 0.8, yv + 0.9, [0.3, 1.0, 0.4]); }
    if (P.p) swall(P, F, at - 0.5, u, at + 0.5, u, yv, yv + 1.0, true);
  }
  for (const sd of gates ? [-1, 1] : []) {                // glass barrier from the end turnstiles to the walls, with a staff gate gap 1 m
    const u0 = sd * (hw - 2.5), u1 = sd * (hw - 0.9);
    sbox(g, F, 'metro_glass', at - 0.03, at + 0.03, Math.min(u0, u1), Math.max(u0, u1), yv, yv + 1.1, [1, 1, 1]);
    if (P.p) swall(P, F, at, u0, at, u1, yv, yv + 1.1, true);
  }
  // ticket office booth on the free side, against the left wall beyond the turnstiles
  const kb0 = at + e * 3.0, kb1 = at + e * 6.0;
  if (gates && Math.abs(v.a1) >= Math.abs(kb1) + 0.5 && !opens.some((o) => o.side === 'L' && Math.abs(o.a - (kb0 + kb1) / 2) < 4.5)) {
    const b0 = Math.min(kb0, kb1), b1 = Math.max(kb0, kb1);
    sbox(g, F, 'metro_stone', b0, b1, -hw, -hw + 2.2, yv, yv + 1.1, wall, 'y');
    sbox(g, F, 'metro_glass', b0, b1, -hw + 2.17, -hw + 2.23, yv + 1.1, yv + 2.4, [1, 1, 1]);
    sbox(g, F, 'metro_stone', b0, b1, -hw, -hw + 2.2, yv + 2.4, yv + H, wall, '');
    squad(g, F, 'sign', [[b0 + 0.3, -hw + 2.24, yv + 2.45], [b1 - 0.3, -hw + 2.24, yv + 2.45], [b1 - 0.3, -hw + 2.24, yv + 2.85], [b0 + 0.3, -hw + 2.24, yv + 2.85]], [0, 1, 0], [1, 1, 1], signQuadUV('KASSA'));
    if (P.p) { swall(P, F, b0, -hw + 2.2, b1, -hw + 2.2, yv, yv + H); swall(P, F, b0, -hw, b0, -hw + 2.2, yv, yv + H); swall(P, F, b1, -hw, b1, -hw + 2.2, yv, yv + H); }
    ctx.furn('metro_kassa', F.P((b0 + b1) / 2, -hw + 1.2, yv), F.yaw + Math.PI / 2, st.id + v.e);
  }
  // staff rooms: the strips beside the well, behind partitions with a doorway
  for (const sd of [-1, 1]) {
    const u0 = (uw + 0.3) * sd + 0.12 * sd, b0 = wellA0 + 0.5, b1 = wellA1 - 0.5;
    if (b1 - b0 < 4 || hw - Math.abs(u0) < 2.5) continue;
    // partition along the well side (the well railing is replaced by a full wall), doorway near the inner end
    const da = e > 0 ? b0 + 1.0 : b1 - 2.0;
    const segs = [[b0, da], [da + 1.0, b1]];
    for (const [s0, s1] of segs) if (s1 - s0 > 0.05) { sbox(g, F, 'metro_plaster', s0, s1, Math.min(u0, u0 + 0.12 * sd), Math.max(u0, u0 + 0.12 * sd), yv, yv + H, lin('#d8d2c4'), 'y'); if (P.p) swall(P, F, s0, u0, s1, u0, yv, yv + H); }
    sbox(g, F, 'metro_plaster', da, da + 1.0, Math.min(u0, u0 + 0.12 * sd), Math.max(u0, u0 + 0.12 * sd), yv + 2.1, yv + H, lin('#d8d2c4'), 'y');
    // end partitions closing the room toward the hall side
    for (const bb of [b0, b1]) { sbox(g, F, 'metro_plaster', bb - 0.06, bb + 0.06, Math.min(u0, hw * sd), Math.max(u0, hw * sd), yv, yv + H, lin('#d8d2c4'), 'y'); if (P.p) swall(P, F, bb, u0, bb, hw * sd, yv, yv + H); }
    sign(g, F, 'YOPIQ', (da + da + 1) / 2, u0 + 0.07 * -sd, yv + 2.3, -sd);
    // furniture: lockers along the outer wall, a desk, a shelf
    const R = RNG((st.id.charCodeAt(1) * 31 + st.id.charCodeAt(2)) * 7 + (e + 1) * 3 + (sd + 1));
    const uo = (hw - 0.3) * sd, n = Math.floor((b1 - b0 - 1.0) / 0.95);
    for (let i = 0; i < Math.min(n, 3); i++) ctx.furn('metro_locker', F.P(b0 + 0.6 + i * 0.95, uo, yv), F.yaw + (sd > 0 ? Math.PI : 0) + Math.PI / 2 * 0 - (sd > 0 ? Math.PI / 2 : -Math.PI / 2), st.id + 'l' + e + sd + i);
    ctx.furn(R.chance(0.6) ? 'desk' : 'cabinet', F.P((b0 + b1) / 2 + 1.0, (Math.abs(u0) + hw) / 2 * sd, yv), F.yaw + Math.PI / 2 * sd, st.id + 'd' + e + sd);
    ctx.furn('shelf', F.P(b1 - 0.9, uo, yv), F.yaw - (sd > 0 ? Math.PI / 2 : -Math.PI / 2), st.id + 's' + e + sd);
  }
  // lamps on the vestibule ceiling
  ctx.lightsUsed = 0;
  for (let a = a0 + 3; a < a1 - 1; a += 6) for (const u of [-hw / 2, hw / 2]) { const p = F.P(a, u, 0), t = ctx.tagAt(p[0], p[2]); g.remap = t.remap; sbox(g, F, 'lamp_room_lit', a - 1.0, a + 1.0, u - 0.25, u + 0.25, yv + H - 0.05, yv + H, [1, 1, 1], 'Y'); g.remap = null; if (ctx.lights && ctx.lightsUsed++ % 2 === 0) ctx.lights.push(p[0], yv + H - 0.3, p[2], t.di, 0); }
  // "METRO" sign above the openings, "CHIQISH" (exit) sign over the stair head
  for (const o of opens) { if (o.side === 'E') sign(g, F, 'METRO', e > 0 ? a1 - 0.02 : a0 + 0.02, o.u, yv + o.h + 0.1, -e, true); }
  sign(g, F, 'CHIQISH', ah + e * 1.5, 0, yv + H - 0.5, -e, true, true);
}
function stairFlight(g, F, a0, a1, u0, u1, y0, y1, mat, col, lod) {
  const n = Math.max(2, Math.round(Math.abs(y1 - y0) / 0.15)), da = (a1 - a0) / n, dy = (y1 - y0) / n;
  if (lod) { squad(g, F, mat, [[a0, u0, y0], [a1, u0, y1], [a1, u1, y1], [a0, u1, y0]], [-(y1 - y0) / (a1 - a0), 0, 1], col); return; }
  for (let i = 0; i < n; i++) {
    const s0 = a0 + da * i, s1 = s0 + da, y = y0 + dy * (i + 1);
    squad(g, F, mat, [[s0, u0, y], [s1, u0, y], [s1, u1, y], [s0, u1, y]], [0, 0, 1], col);
    squad(g, F, mat, [[s0, u0, y - dy], [s0, u1, y - dy], [s0, u1, y], [s0, u0, y]], [-Math.sign(da), 0, 0], mul(col, 0.85));
  }
  for (const u of [u0, u1]) squad(g, F, 'metro_stone', [[a0, u, y0 - 0.02], [a1, u, y1 - 0.02], [a1, u, y1 + 0.12], [a0, u, y0 + 0.12]], [0, u === u0 ? 1 : -1, 0], mul(col, 0.8));
}
// sign plates (generic words of the sign atlas)
import { SIGNS } from '../w/kitcanvas.js';
function signQuadUV(word) { const i = Math.max(0, SIGNS.findIndex((s) => s[0] === word)), c = i % 4, r = Math.floor(i / 4), u0 = c / 4, u1 = (c + 1) / 4, v0 = 1 - (r + 1) / 14, v1 = 1 - r / 14; return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]; }
function sign(g, F, word, a, u, y, facing, alongA = false, hanging = false) {
  // facing: +1 / -1 along u (plate in the a-y plane), or along a when alongA
  const w = 1.6, h = 0.4;
  if (alongA) squad(g, F, 'sign', [[a, u + w / 2 * facing, y], [a, u - w / 2 * facing, y], [a, u - w / 2 * facing, y + h], [a, u + w / 2 * facing, y + h]].map(([aa, uu, yy]) => [aa, uu, yy]), [facing, 0, 0], [1, 1, 1], signQuadUV(word));
  else squad(g, F, 'sign', [[a - w / 2 * facing, u, y], [a + w / 2 * facing, u, y], [a + w / 2 * facing, u, y + h], [a - w / 2 * facing, u, y + h]], [0, facing, 0], [1, 1, 1], signQuadUV(word));
}

// station names on direction boards: a 5 x 7 pixel font drawn as flat quads (rows of lit pixels merged into runs)
const FONT5 = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], "'": [4, 4, 8, 0, 0, 0, 0], ' ': [0, 0, 0, 0, 0, 0, 0],
  '>': [4, 2, 1, 31, 1, 2, 4],                     // arrow (drawn 5 wide)
};
const signText = (s) => s.toUpperCase().replace(/[ʻʼ‘’`]/g, "'").split('').filter((c) => FONT5[c]);
// text on a plate facing along a (normal na): starts at u0 and runs along du (+1 / -1), baseline y, pixel size p
function pixText(g, F, chars, a, na, u0, du, y, p, col, mirror = false) {
  chars.forEach((ch, i) => FONT5[ch].forEach((bits, r) => {
    for (let c = 0; c < 5;) { const on = (k) => (bits >> (mirror ? k : 4 - k)) & 1; if (!on(c)) { c++; continue; } let e = c; while (e < 5 && on(e)) e++;
      const ua = u0 + du * (i * 6 + c) * p, ub = u0 + du * (i * 6 + e) * p, yt = y + (7 - r) * p;
      squad(g, F, 'metro_paint', [[a, ua, yt - p], [a, ub, yt - p], [a, ub, yt], [a, ua, yt]], [na, 0, 0], col); c = e; }
  }));
}
// blue-and-white double direction sign on the platform pylon: two boards across the platform, names toward the track whose trains
// go there (right-hand running: looking along +a, the right board names the next station along +a), arrows at the outer ends
function directionSign(g, F, dirs, yb) {
  const bw = 2.2, bh = 0.75, blue = [0.06, 0.2, 1.1], white = [1.5, 1.5, 1.5], ink = [0.05, 0.22, 1.3];
  sbox(g, F, 'metro_paint', -0.22, 0.22, -0.32, 0.32, yb, yb + bh + 0.35, [1.45, 1.45, 1.45], 'y');                  // head block between the boards
  for (const k of [0, 1, 2]) sbox(g, F, 'metro_paint', -0.225, 0.225, -0.325, 0.325, yb + bh + 0.06 + k * 0.1, yb + bh + 0.11 + k * 0.1, blue, 'yY');
  sbox(g, F, 'metro_paint', -0.23, 0.23, -0.06, 0.06, yb, yb + bh + 0.35, blue, 'yY');                               // blue spine
  for (const su of [-1, 1]) {
    const name = signText(dirs[su > 0 ? 1 : 0] || ''), uIn = su * 0.32, uOut = su * (0.32 + bw);
    sbox(g, F, 'metro_paint', -0.05, 0.05, uIn, uOut, yb, yb + bh, white, '');
    sbox(g, F, 'metro_paint', -0.055, 0.055, uIn, uOut, yb + bh - 0.07, yb + bh, blue, '');                       // blue top edge
    if (!name.length) continue;
    for (const na of [-1, 1]) {
      const af = na * 0.06, rdir = -na;                 // viewer's right runs along +u when looking along +a (face normal -a)
      // arrow tile at the outer end
      const ua = uOut - su * 0.08, ub = uOut - su * 0.46; squad(g, F, 'metro_paint', [[af, ua, yb + 0.12], [af, ub, yb + 0.12], [af, ub, yb + 0.5], [af, ua, yb + 0.5]], [na, 0, 0], blue);
      const pa = 0.045, ac = (ua + ub) / 2, mir = su * rdir < 0;             // arrow points outward (+su): as text it reads left-to-right along rdir
      pixText(g, F, ['>'], af + na * 0.006, na, ac - rdir * 2.5 * pa, rdir, yb + 0.31 - 3.5 * pa, pa, white, mir);
      // name centred in the rest of the board
      const room = bw - 0.75, p = Math.min(0.04, room / (name.length * 6)), wTxt = (name.length * 6 - 1) * p, uc = (uIn + ub) / 2;
      pixText(g, F, name, af + na * 0.003, na, uc - rdir * wTxt / 2, rdir, yb + bh / 2 - 0.05 - 3.5 * p, p, ink);
    }
  }
}

// ---------------------------------------------------------------------------------------------------- elevated station, island platform
// The Halqa design (design/research/metro/stations/halqa_common/NOTES.md): one 10 m island platform under a barrel vault (A: glazed
// lattice with a timber soffit strip at the crown; B: dark standing-seam metal with a glazed band), guard rails of a 0.5 m parapet
// and white louvres, a closed plinth building under the deck holding the two ground-floor vestibules; at one end a 3-ribbon
// escalator in a glazed tube, at the other a stair beside the lift tower; turnstiles and glass doors at the street ends.
function drawStationEI(ctx, st, lod) {
  const g = ctx.g, F = frame(st, ctx.ox, ctx.oz), sty = stationStyle(st.name, 'e'), P = ctx.P;
  const yr = st.yr, yd = yr + DECK_TOP, yp = yr + PLAT_H, A0 = st.A0, A1 = st.A1, sep = st.sep, Wp = st.Wp, Lp = st.Lp, ge = st.ground;
  const uT = sep / 2, uE = Wp / 2, uO = uT + 2.6, yBox = Math.max(ge + 3.2, yd - 2.2);
  const wall = linH(sty.wall.color), acc = lin(sty.wall.accent), fc = sty.floor.colors.map(linH), roofC = lin(sty.ceil.color);
  const roofB = sty.roof === 'B', climb = yp - ge, escEnd = sty.escEnd || 1;
  // access flights at both platform ends: escalators at escEnd, a stair beside the lift tower at the other
  const acc2 = [escEnd, -escEnd].map((e, i) => { const esc = i === 0, run = climb * (esc ? 1.73 : 2.0), aH = e * (Lp / 2 - 4), aF = aH - e * run;      // aH: top (platform), aF: bottom (ground)
    return { e, esc, aTop: e * (Lp / 2 - 4 - run), aBot: e * (Lp / 2 - 4), w: esc ? 4.6 : 3.2, run }; });
  // stair holes through platform and deck: [a0, a1, u0, u1]
  const holes = acc2.map((h) => [Math.min(h.aTop, h.aBot), Math.max(h.aTop, h.aBot), -h.w / 2, h.w / 2]);
  // rooms players build in (Phys.space): the flights, the platform level under the vault (in the outside air), the vestibules
  if (P.p) { const o = F.P(0, 0, 0), g0 = 'mt:s' + st.id;
    for (const h of acc2) flightSpace(P, g0, [o[0], o[2]], F, h.aTop, h.aBot, -h.w / 2, h.w / 2, yp, ge + 0.02, { e: 1 });
    const spring = yp + 1.2, crown = yp + 6.8;
    P.space(g0, o[0], o[2], F.ax, F.az, A0, A1, -uO, uO, yd - 0.05, 0, spaceCeil(-uO, uO, (u) => spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - (u / uO) ** 2))), { e: 1, out: 1 });
    P.space(g0, o[0], o[2], F.ax, F.az, A0, A1, -(uO + 0.3), uO + 0.3, ge + 0.02 - 0.05, 0, [yBox], { e: 1 }); }
  const pcut = (r) => { let out = [r]; for (const [h0, h1, v0, v1] of holes) { const nx = []; for (const [a0, a1, u0, u1] of out) {
      if (a1 <= h0 || a0 >= h1 || u1 <= v0 || u0 >= v1) { nx.push([a0, a1, u0, u1]); continue; }
      if (a0 < h0) nx.push([a0, h0, u0, u1]); if (a1 > h1) nx.push([h1, a1, u0, u1]);
      const b0 = Math.max(a0, h0), b1 = Math.min(a1, h1); if (u0 < v0) nx.push([b0, b1, u0, v0]); if (u1 > v1) nx.push([b0, b1, v1, u1]); } out = nx; } return out.filter((q) => q[1] - q[0] > 1e-3 && q[3] - q[2] > 1e-3); };
  // ---- deck: tracks, girder, guard rails
  for (const [a0, a1, u0, u1] of pcut([A0, A1, -uO, uO])) sbox(g, F, 'concrete', a0, a1, u0, u1, yd - 2.2, yd, [0.95, 0.95, 0.93], '');
  for (const sd of [-1, 1]) {
    const ut = uT * sd;
    for (const ur of [-0.762, 0.762]) sbox(g, F, 'metro_rail', A0, A1, ut + ur - 0.036, ut + ur + 0.036, yr - 0.16, yr, [1, 1, 1], 'yxX');
    if (!lod) for (let a = A0 + 0.375; a < A1; a += 0.75) sbox(g, F, 'metro_sleeper', a - 0.13, a + 0.13, ut - 1.25, ut + 1.25, yd, yr - 0.16, [1, 1, 1], 'y');
    sbox(g, F, 'metro_ballast', A0, A1, ut - 1.6, ut + 1.6, yd, yd + 0.12, [1, 1, 1], 'y');
    sbox(g, F, 'metro_paint', A0, A1, ut + 1.55 * sd - 0.12, ut + 1.55 * sd + 0.12, yr + 0.02, yr + 0.06, [0.3, 0.22, 0.12], 'y');
    // guard rail on the deck edge: grey parapet 0.5 m and a white louvre screen to 1.2 m
    const ug = (uO - 0.15) * sd;
    sbox(g, F, 'concrete', A0, A1, ug - 0.15, ug + 0.15, yd, yd + 0.5 + (yp - yd), lin('#a7aaad'), 'y');
    if (!lod) for (let a = A0 + 0.6; a < A1; a += 1.2) sbox(g, F, 'metro_paint', a - 0.02, a + 0.02, ug - 0.08, ug + 0.08, yp + 0.5, yp + 1.2, [1.6, 1.6, 1.6], 'y');
    sbox(g, F, 'metro_paint', A0, A1, ug - 0.05, ug + 0.05, yp + 1.15, yp + 1.22, [1.6, 1.6, 1.6], 'y');
    if (P.p) swall(P, F, A0, ug, A1, ug, yd - 0.3, yp + 1.3, false);
    if (P.p) sfloor(P, F, A0, A1, Math.min(ut - 1.45, ut + 1.45 * sd), Math.max(ut - 1.45, ut + 1.45 * sd), yd);
  }
  // ---- island platform: granite, tactile strips, edge faces, floor cut round the flights
  for (const [a0, a1, u0, u1] of pcut([-Lp / 2, Lp / 2, -uE, uE])) { sbox(g, F, 'concrete', a0, a1, u0, u1, yd, yp, [0.75, 0.75, 0.73], 'y');
    squad(g, F, 'metro_granite', [[a0, u0, yp + 0.004], [a1, u0, yp + 0.004], [a1, u1, yp + 0.004], [a0, u1, yp + 0.004]], [0, 0, 1], mul(fc[0], roofB ? 2.0 : 1.5));   // polished light floor under the roof's shade (B: the closed vault keeps it darker)
    if (P.p) sfloor(P, F, a0, a1, u0, u1, yp); }
  for (const sd of [-1, 1]) { const u = (uE - 0.6) * sd; squad(g, F, 'metro_granite', [[-Lp / 2, u - 0.25, yp + 0.008], [Lp / 2, u - 0.25, yp + 0.008], [Lp / 2, u + 0.25, yp + 0.008], [-Lp / 2, u + 0.25, yp + 0.008]], [0, 0, 1], lin('#d9c25a'));
    if (P.p) swall(P, F, -Lp / 2, uE * sd, Lp / 2, uE * sd, yd - 0.2, yp, true); }
  // ---- roof
  const springY = yp + 1.2, crown = yp + 6.8, Rw = uO, nSeg = lod ? 6 : 12, ribStep = 4.0;
  const arcY = (u) => springY + (crown - springY) * Math.sqrt(Math.max(0, 1 - (u / Rw) ** 2));
  for (let i = 0; i < nSeg; i++) {
    const u0 = -Rw + 2 * Rw * i / nSeg, u1 = -Rw + 2 * Rw * (i + 1) / nSeg, y0 = arcY(u0), y1 = arcY(u1), nu = -(y1 - y0), nv = u1 - u0, l = Math.hypot(nu, nv);
    const band = Math.max(y0, y1) < springY + 1.6;           // the lowest panels (B: the glazed band)
    for (let a = A0; a < A1 - 0.01; a += ribStep) {
      const b = Math.min(A1, a + ribStep), glass = roofB ? band : true;
      const m = glass ? 'metro_glass' : roofB ? 'roof_metal' : 'metro_paint', c = glass ? [1, 1, 1] : roofB ? lin('#3a3f48') : [1.5, 1.52, 1.55], cIn = roofB ? mul(lin(sty.roofUnder || '#3a3f48'), 1.8) : c;
      squad(g, F, m, [[a, u0, y0], [a, u1, y1], [b, u1, y1], [b, u0, y0]], [0, nu / l, nv / l], c);
      if (!glass) squad(g, F, roofB ? 'metro_slat' : m, [[b, u0, y0 - 0.03], [b, u1, y1 - 0.03], [a, u1, y1 - 0.03], [a, u0, y0 - 0.03]], [0, -nu / l, -nv / l], cIn, roofB ? [[b, u0], [b, u1], [a, u1], [a, u0]] : undefined);   // B: linear metal slat ceiling
      if (glass) { const fr = !roofB && !band;          // A: lattice panes read as pale frosted glazing from below (clear glass rendered as black holes)
        squad(g, F, fr ? 'metro_frost' : 'metro_glass', [[b, u0, y0 - 0.01], [b, u1, y1 - 0.01], [a, u1, y1 - 0.01], [a, u0, y0 - 0.01]], [0, -nu / l, -nv / l], fr ? [1.45, 1.62, 1.8] : [1, 1, 1]);
        if (fr && !lod) { const q0 = F.P(a, u0, 0), q1 = F.P(b, u1, 0), q2 = F.P(a, u1, 0), q3 = F.P(b, u0, 0);      // slim white diagonal lattice across each pane
          g.bar('metro_paint', [q0[0], y0 - 0.06, q0[2]], [q1[0], y1 - 0.06, q1[2]], 0.035, 0.035, { seg: 4, color: [1.6, 1.62, 1.65] }); g.bar('metro_paint', [q2[0], y1 - 0.06, q2[2]], [q3[0], y0 - 0.06, q3[2]], 0.035, 0.035, { seg: 4, color: [1.6, 1.62, 1.65] }); } }
    }
  }
  if (!lod) for (let a = A0; a <= A1 + 0.01; a += ribStep) for (let i = 0; i < nSeg; i++) {                  // steel arch ribs
    const u0 = -Rw + 2 * Rw * i / nSeg, u1 = -Rw + 2 * Rw * (i + 1) / nSeg; const p0 = F.P(a, u0, 0), p1 = F.P(a, u1, 0);
    g.bar('metro_paint', [p0[0], arcY(u0) - 0.12, p0[2]], [p1[0], arcY(u1) - 0.1, p1[2]], 0.08, 0.08, { seg: 6, color: [1.6, 1.62, 1.65] }); }
  if (!roofB && sty.soffitMat === 'perf') {          // perforated metal crown panel (beige) with flush square LED panels
    const ys = crown - 0.4; squad(g, F, 'metro_perf', [[A0, -3.0, ys], [A1, -3.0, ys], [A1, 3.0, ys], [A0, 3.0, ys]], [0, 0, -1], linH(sty.soffit || '#d8d0c0'), [[A0, -3], [A1, -3], [A1, 3], [A0, 3]]);
    for (const sd of [-1, 1]) sbox(g, F, 'metro_paint', A0, A1, sd * 3.0 - 0.06, sd * 3.0 + 0.06, ys - 0.12, ys, [1.3, 1.3, 1.28], '');
    if (!lod) for (let a = A0 + 2; a < A1 - 1; a += 4) for (const u of [-1.6, 1.6]) { const p = F.P(a, u, 0), t = ctx.tagAt(p[0], p[2]); g.remap = t.remap; sbox(g, F, 'lamp_room_lit', a - 0.3, a + 0.3, u - 0.3, u + 0.3, ys - 0.03, ys - 0.005, [1, 1, 1], 'Y'); g.remap = null; }
  } else if (!roofB) {                                // timber slat soffit strip at the crown with white lattice trusses under it
    squad(g, F, 'wood', [[A0, -2, crown - 0.35], [A1, -2, crown - 0.35], [A1, 2, crown - 0.35], [A0, 2, crown - 0.35]], [0, 0, -1], lin(sty.soffit || '#8a4a38'));
    if (!lod) { const wc = [1.6, 1.62, 1.65], yt = crown - 0.75;
      for (const ue of [-1.8, 1.8]) { const q0 = F.P(A0, ue, 0), q1 = F.P(A1, ue, 0); g.bar('metro_paint', [q0[0], yt, q0[2]], [q1[0], yt, q1[2]], 0.05, 0.05, { seg: 4, color: wc }); }
      for (let a = A0; a < A1 - 0.01; a += ribStep) { const b = Math.min(A1, a + ribStep), qa = F.P(a, -1.8, 0), qb = F.P(a, 1.8, 0), qm = F.P((a + b) / 2, 0, 0), qc = F.P(b, -1.8, 0), qd = F.P(b, 1.8, 0);
        g.bar('metro_paint', [qa[0], yt, qa[2]], [qb[0], yt, qb[2]], 0.05, 0.05, { seg: 4, color: wc });
        for (const [x0, x1] of [[qa, qm], [qm, qd], [qb, qm], [qm, qc]]) g.bar('metro_paint', [x0[0], yt, x0[2]], [x1[0], crown - 0.4, x1[2]], 0.03, 0.03, { seg: 4, color: wc }); } }
  }
  if (roofB && !lod) for (const u of [-5.2, -3.9, -1.3, 0, 1.3, 3.9, 5.2]) {      // B: rows of slim linear LEDs set into the slat ceiling
    const yy = arcY(u) - 0.05, p = F.P(0, u, 0), t = ctx.tagAt(p[0], p[2]); g.remap = t.remap;
    for (let a = A0 + 1; a < A1 - 1; a += 3.0) sbox(g, F, 'lamp_room_lit', a, a + 1.8, u - 0.03, u + 0.03, yy - 0.03, yy, [1, 1, 1], 'Y');
    g.remap = null; }
  ctx.lightsUsed = 0;
  for (const u of [-2.6, 2.6]) hallLightStrip(ctx, F, -Lp / 2 + 3, Lp / 2 - 3, u, crown - 0.5);
  // ---- platform furniture: mid-platform pylon with blue boards, round planter benches near the ends
  if (!lod) {
    sbox(g, F, 'metro_plaster', -0.32, 0.32, -0.42, 0.42, yp, yp + 3.3, [1.1, 1.1, 1.08], 'y');                 // white pylon with blue bands
    for (const [y0, y1] of [[0.55, 0.62], [2.55, 2.65]]) sbox(g, F, 'metro_paint', -0.335, 0.335, -0.435, 0.435, yp + y0, yp + y1, lin('#1f4fa8'), 'yY');
    directionSign(g, F, sty.dirs || [], yp + 3.3);                                                         // double direction sign on top of the pylon
    if (P.p) swall(P, F, 0, -0.42, 0, 0.42, yp, yp + 3);
    for (const e of [-1, 1]) { const a = e * 14, p = F.P(a, 0, 0); g.cyl('metro_plaster', p[0], p[2], yp, yp + 0.42, 1.5, 1.5, { seg: 16, caps: 't', color: [1.1, 1.1, 1.08] }); g.cyl('wood', p[0], p[2], yp + 0.42, yp + 0.47, 1.5, 1.5, { seg: 16, caps: 't', color: lin('#a0562f') });
      g.cyl('wood', p[0], p[2], yp + 0.47, yp + 1.0, 0.8, 0.7, { seg: 16, caps: 't', color: lin('#a0562f') }); if (P.p) { swall(P, F, a - 1.4, 0, a + 1.4, 0, yp, yp + 1.0, true); swall(P, F, a, -1.4, a, 1.4, yp, yp + 1.0, true); } }
  }
  // ---- plinth building under the deck: clad walls, glass doors at both street ends; ground-floor vestibules inside
  const uB = uO + 0.3, gTop = yBox;
  for (const sd of [-1, 1]) { squad(g, F, sty.wall.mat === 'plaster' ? 'metro_plaster' : 'metro_stone', [[A1, uB * sd, ge - 0.3], [A0, uB * sd, ge - 0.3], [A0, uB * sd, gTop], [A1, uB * sd, gTop]].map((q) => sd > 0 ? q : [q[1] === q[1] ? q[0] : q[0], q[1], q[2]]), [0, sd, 0], wall);
    if (!lod) for (let a = A0 + 6; a < A1 - 3; a += 25) sbox(g, F, 'metro_stone', a - 0.6, a + 0.6, uB * sd - 0.15, uB * sd + 0.15, ge, gTop, mul(wall, 0.9), 'y');
    if (!lod) squad(g, F, 'metro_paint', [[A1, uB * sd + sd * 0.02, gTop - 1.0], [A0, uB * sd + sd * 0.02, gTop - 1.0], [A0, uB * sd + sd * 0.02, gTop - 0.7], [A1, uB * sd + sd * 0.02, gTop - 0.7]], [0, sd, 0], acc);
    if (P.p) swall(P, F, A0, uB * sd, A1, uB * sd, ge - 0.3, gTop); }
  for (const [aE, e] of [[A0, -1], [A1, 1]]) {
    for (const [u0, u1] of [[-uB, -1.75], [1.75, uB]]) { squad(g, F, 'metro_stone', [[aE, u0, ge - 0.3], [aE, u1, ge - 0.3], [aE, u1, gTop], [aE, u0, gTop]], [e, 0, 0], wall); if (P.p) swall(P, F, aE, u0, aE, u1, ge - 0.3, gTop); }
    squad(g, F, 'metro_stone', [[aE, -1.75, ge + 2.8], [aE, 1.75, ge + 2.8], [aE, 1.75, gTop], [aE, -1.75, gTop]], [e, 0, 0], wall);
    if (!lod) { for (const u of [-1.75, 0, 1.75]) sbox(g, F, 'metro_paint', aE - 0.05, aE + 0.05, u - 0.05, u + 0.05, ge, ge + 2.8, [0.5, 0.52, 0.55], 'y');
      sign(g, F, 'METRO', aE + e * 0.06, 0, ge + 3.0, e, true); }
    // turnstiles between the doors and the flight landing; ticket windows on the side wall
    const at = e * (Lp / 2 + 0.5); const span = 2 * uB - 3.0, gap = span / 6;
    for (let i = 0; i <= 6; i++) { const u = -uB + 1.5 + i * gap; sbox(g, F, 'metro_paint', at - 0.5, at + 0.5, u - 0.12, u + 0.12, ge, ge + 1.0, [0.62, 0.64, 0.66], 'y'); if (P.p) swall(P, F, at - 0.5, u, at + 0.5, u, ge, ge + 1.0, true); }
  }
  // vestibule floor (grey granite with dark diamonds) and the dark grid ceiling with LED squares
  squad(g, F, 'metro_granite', [[A0, -uB, ge + 0.02], [A1, -uB, ge + 0.02], [A1, uB, ge + 0.02], [A0, uB, ge + 0.02]], [0, 0, 1], linH('#a8a9ac'));
  if (P.p) sfloor(P, F, A0, A1, -uB, uB, ge + 0.02);
  for (const [a0, a1, u0, u1] of pcut([A0, A1, -uB, uB])) squad(g, F, 'metal_dark', [[a0, u0, gTop - 0.02], [a0, u1, gTop - 0.02], [a1, u1, gTop - 0.02], [a1, u0, gTop - 0.02]], [0, 0, -1], [1, 1, 1]);
  for (let a = A0 + 2; a < A1 - 1; a += 4) for (const u of [-3, 3]) { if (holes.some(([h0, h1, v0, v1]) => a > h0 - 0.5 && a < h1 + 0.5 && Math.abs(u) < v1 + 0.5)) continue; const p = F.P(a, u, 0), t = ctx.tagAt(p[0], p[2]); g.remap = t.remap; sbox(g, F, 'lamp_room_lit', a - 0.3, a + 0.3, u - 0.3, u + 0.3, gTop - 0.05, gTop - 0.02, [1, 1, 1], 'Y'); g.remap = null; if (ctx.lights && ctx.lightsUsed++ % 4 === 0) ctx.lights.push(p[0], gTop - 0.3, p[2], t.di, 0); }
  // ---- the flights: escalator bank in a glazed tube, or a stair; glass lift tower on the platform beside the stair
  for (const h of acc2) {
    const e = h.e, top = h.aTop, bot = h.aBot, w = h.w / 2;
    if (h.esc) {
      for (const [u0, u1] of [[-2.2, -1.2], [-0.5, 0.5], [1.2, 2.2]]) { squad(g, F, 'metal_corrugated', [[top, u0, yp + 0.05], [top, u1, yp + 0.05], [bot, u1, ge + 0.05], [bot, u0, ge + 0.05]], [-e * (climb / h.run), 0, 1], [0.55, 0.55, 0.57], [[0, 0], [1, 0], [1, 8], [0, 8]]);
        for (const ub of [u0 - 0.1, u1 + 0.1]) squad(g, F, 'metro_paint', [[top, ub, yp], [bot, ub, ge], [bot, ub, ge + 1.0], [top, ub, yp + 1.0]], [0, 1, 0], [0.8, 0.8, 0.8]); }
      // glazed barrel tube over the escalator on the platform
      if (!lod) for (let i = 0; i < 6; i++) { const t0 = i / 6 * Math.PI, t1 = (i + 1) / 6 * Math.PI, ua = -Math.cos(t0) * (w + 0.2), ub = -Math.cos(t1) * (w + 0.2), ya = yp + 1.0 + Math.sin(t0) * 1.6, yb = yp + 1.0 + Math.sin(t1) * 1.6;
        squad(g, F, 'metro_glass', [[top, ua, ya], [top, ub, yb], [bot + e * 1.0, ub, yb], [bot + e * 1.0, ua, ya]], [0, -(ub + ua) / 2, 1], [1, 1, 1]); }
    } else {
      stairFlight(g, F, top, bot, -w, w, yp, ge, 'metro_granite', fc[0], lod);
      // glass lift tower on the platform, beyond the stair's top end
      const lt = bot + e * 2.0; sbox(g, F, 'metro_glass', lt - 1.5, lt + 1.5, -1.5, 1.5, yp, yp + 4.5, [1, 1, 1], ''); sbox(g, F, 'metro_paint', lt - 1.55, lt + 1.55, -1.55, 1.55, yp + 4.5, yp + 4.7, lin('#7d8085'), '');      // beyond the stair's deep end, at the platform end
      if (P.p) { swall(P, F, lt - 1.5, -1.5, lt + 1.5, -1.5, yp, yp + 4.5); swall(P, F, lt - 1.5, 1.5, lt + 1.5, 1.5, yp, yp + 4.5); swall(P, F, lt - 1.5, -1.5, lt - 1.5, 1.5, yp, yp + 4.5); swall(P, F, lt + 1.5, -1.5, lt + 1.5, 1.5, yp, yp + 4.5); }
    }
    for (const sd of [-1, 1]) {                       // side walls of the shaft (platform rim down to the ground floor) and parapets
      squad(g, F, 'metro_stone', [[top, (w + 0.05) * sd, ge], [bot, (w + 0.05) * sd, ge], [bot, (w + 0.05) * sd, yp + 1.0], [top, (w + 0.05) * sd, yp + 1.0]], [0, -sd, 0], wall);
      if (P.p) swall(P, F, top, (w + 0.05) * sd, bot, (w + 0.05) * sd, ge - 0.3, yp + 1.1, true);
    }
    sbox(g, F, 'metro_stone', bot, bot + e * 0.25, -w - 0.1, w + 0.1, yp, yp + 1.0, wall, 'y');                 // railing across the deep end (the flight is entered at its top)
    if (P.p) { sramp(P, F, top, bot, -w, w, yp, ge + 0.02); swall(P, F, bot + e * 0.1, -w - 0.1, bot + e * 0.1, w + 0.1, yp - 0.2, yp + 1.1, true); }
  }
  // columns under the box ends (the deck continues as the viaduct)
  for (const a of [A0, A1]) sbox(g, F, 'concrete', a - 0.15, a + 0.15, -uO - 0.3, uO + 0.3, gTop, yd, wall, '');
}

function drawStationE(ctx, st, lod) {
  if (st.island) return drawStationEI(ctx, st, lod);
  const g = ctx.g, F = frame(st, ctx.ox, ctx.oz), sty = stationStyle(st.name, 'e'), P = ctx.P;
  const yr = st.yr, yd = yr + DECK_TOP, yp = yr + PLAT_H, A0 = st.A0, A1 = st.A1, sep = st.sep, Wp = st.Wp, Lp = st.Lp;
  const island = false, ge = st.ground;          // elevated stations: side platforms
  const uTrack = sep / 2, uEdge = island ? Wp / 2 : uTrack + 1.45, uOut = island ? uTrack + 2.6 : uEdge + Wp;      // platform edge, deck edge
  const wall = lin(sty.wall.color), acc = lin(sty.wall.accent), fc = sty.floor.colors.map(lin), roofC = lin(sty.ceil.color);
  // ---- deck slab and girder under the whole station
  sbox(g, F, 'concrete', A0, A1, -uOut - 0.3, uOut + 0.3, yd - 2.2, yd, [0.92, 0.91, 0.88], '');
  // tracks
  for (const sd of [-1, 1]) {
    const ut = uTrack * sd;
    for (const ur of [-0.762, 0.762]) sbox(g, F, 'metro_rail', A0, A1, ut + ur - 0.036, ut + ur + 0.036, yr - 0.16, yr, [1, 1, 1], 'yxX');
    if (!lod) for (let a = A0 + 0.375; a < A1; a += 0.75) sbox(g, F, 'metro_sleeper', a - 0.13, a + 0.13, ut - 1.25, ut + 1.25, yd, yr - 0.16, [1, 1, 1], 'y');
    sbox(g, F, 'metro_paint', A0, A1, ut + 1.55 * (island ? sd : -sd) - 0.12, ut + 1.55 * (island ? sd : -sd) + 0.12, yr + 0.02, yr + 0.06, [0.3, 0.22, 0.12], 'y');
  }
  if (P.p) { sfloor(P, F, A0, A1, -uEdge + (island ? -2.9 : 0), uEdge + (island ? 2.9 : 0), yd); }
  // ---- platforms
  const plats = island ? [[-Wp / 2, Wp / 2]] : [[-uOut, -uEdge], [uEdge, uOut]];
  for (const [u0, u1] of plats) {
    sbox(g, F, 'concrete', -Lp / 2, Lp / 2, u0, u1, yd, yp, [0.7, 0.7, 0.68], 'y');
    const n = Math.max(2, Math.round((u1 - u0) / 1.2));
    for (let j = 0; j < n; j++) { const a = u0 + (u1 - u0) * j / n, b = a + (u1 - u0) / n; squad(g, F, 'metro_granite', [[-Lp / 2, a, yp + 0.005], [Lp / 2, a, yp + 0.005], [Lp / 2, b, yp + 0.005], [-Lp / 2, b, yp + 0.005]], [0, 0, 1], mul(fc[j % fc.length], 1.5)); }
    for (const ue of [u0, u1]) if (Math.abs(Math.abs(ue) - uEdge) < 0.01) { const s = ue > 0 ? -1 : 1; squad(g, F, 'metro_granite', [[-Lp / 2, ue + s * 0.4, yp + 0.008], [Lp / 2, ue + s * 0.4, yp + 0.008], [Lp / 2, ue, yp + 0.008], [-Lp / 2, ue, yp + 0.008]], [0, 0, 1], lin('#d9c25a')); if (P.p) swall(P, F, -Lp / 2, ue, Lp / 2, ue, yd - 0.2, yp, true); }
    if (P.p) sfloor(P, F, -Lp / 2, Lp / 2, u0, u1, yp);
    for (let a = -Lp / 2 + 6; a < Lp / 2 - 5; a += 12) zspawn(P, F, a, (u0 + u1) / 2, yp, 1);   // elevated platforms
  }
  // ---- outer walls: parapet + glazing, with a doorway (3 m) at the station centre to the stair tower on each side
  const roofY = yp + 4.6, DW = 1.5;
  for (const sd of [-1, 1]) {
    const u = (uOut + 0.15) * sd;
    for (const [b0, b1] of [[A0, -DW], [DW, A1]]) {
      sbox(g, F, 'concrete', b0, b1, u - 0.15, u + 0.15, yd, yp + 1.0, wall, 'y');
      if (P.p) swall(P, F, b0, u, b1, u, yd - 0.3, yp + 2.5, false);
      const c0 = Math.max(b0, -Lp / 2), c1 = Math.min(b1, Lp / 2);
      squad(g, F, 'metro_glass', [[c0, u, yp + 1.0], [c1, u, yp + 1.0], [c1, u, roofY - 0.4], [c0, u, roofY - 0.4]], [0, sd, 0], [1, 1, 1]);
      squad(g, F, 'metro_glass', [[c1, u - 0.02 * sd, yp + 1.0], [c0, u - 0.02 * sd, yp + 1.0], [c0, u - 0.02 * sd, roofY - 0.4], [c1, u - 0.02 * sd, roofY - 0.4]], [0, -sd, 0], [1, 1, 1]);
    }
    sbox(g, F, 'concrete', -DW, DW, u - 0.15, u + 0.15, yd, yp, wall, 'y');                 // threshold under the doorway
    sbox(g, F, 'metro_paint', -DW, DW, u - 0.16, u + 0.16, yp + 2.6, roofY - 0.4, acc, '');   // lintel
    if (P.p) { sfloor(P, F, -DW, DW, Math.min(u - 0.15, u + 0.15), Math.max(u - 0.15, u + 0.15), yp); swall(P, F, -DW, u, DW, u, yp + 2.6, roofY); }
    if (!lod) for (let a = -Lp / 2; a <= Lp / 2 + 0.01; a += 4.5) if (Math.abs(a) > DW + 0.1) sbox(g, F, 'metro_paint', a - 0.06, a + 0.06, u - 0.06, u + 0.06, yp + 1.0, roofY, acc, 'y');
  }
  for (let a = -Lp / 2 + 4.5; a < Lp / 2; a += 9) for (const u of island ? [0] : [-(uOut - 0.6), uOut - 0.6]) {
    if (Math.abs(a) < DW + 1.0) continue;               // keep the doorway clear
    const p = F.P(a, u, 0); g.cyl('metro_paint', p[0], p[2], yp, roofY, 0.22, 0.22, { seg: lod ? 6 : 10, color: lin(sty.col.color) });
    if (P.p) { swall(P, F, a - 0.2, u, a + 0.2, u, yp, roofY); swall(P, F, a, u - 0.2, a, u + 0.2, yp, roofY); }
  }
  // vaulted roof: segments across the full width
  const n = lod ? 6 : 14, Rw = uOut + 0.6, rise = sty.ceil.shape === 'vault' ? 1.6 : 0.4;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, u0 = -Rw + 2 * Rw * t0, u1 = -Rw + 2 * Rw * t1, y0 = roofY + rise * Math.sin(Math.PI * t0), y1 = roofY + rise * Math.sin(Math.PI * t1);
    const nu = -(y1 - y0), nv = u1 - u0, l = Math.hypot(nu, nv);
    squad(g, F, 'roof_metal', [[-Lp / 2 - 1, u0, y0], [-Lp / 2 - 1, u1, y1], [Lp / 2 + 1, u1, y1], [Lp / 2 + 1, u0, y0]], [0, nu / l, nv / l], roofC);
    squad(g, F, 'metro_ceil', [[-Lp / 2 - 1, u1, y1 - 0.08], [-Lp / 2 - 1, u0, y0 - 0.08], [Lp / 2 + 1, u0, y0 - 0.08], [Lp / 2 + 1, u1, y1 - 0.08]], [0, -nu / l, -nv / l], mul(roofC, 1.3));
    if (!lod) for (let k = 0; k < 4; k++) { const uu = u0 + (u1 - u0) * (k + 0.5) / 4, yy = y0 + (y1 - y0) * (k + 0.5) / 4 - 0.14; sbox(g, F, 'metro_paint', -Lp / 2, Lp / 2, uu - 0.04, uu + 0.04, yy - 0.06, yy, [1.3, 1.32, 1.35], ''); }   // longitudinal ceiling slats
  }
  ctx.lightsUsed = 0;
  for (const u of island ? [-Wp / 4, Wp / 4] : [-(uEdge + Wp / 2), uEdge + Wp / 2]) hallLightStrip(ctx, F, -Lp / 2 + 3, Lp / 2 - 3, u, roofY - 0.1);
  // station name sign boards on the platforms
  if (!lod) for (const a of [-Lp / 4, Lp / 4]) for (const [u0, u1] of plats) sign(g, F, 'METRO', a, (u0 + u1) / 2, yp + 2.6, 1, false);
  // ---- stair towers outside the deck, one per side: landing at platform level, two flights (switchback), glass pavilion at the street
  const climb = yp - ge, half = climb / 2, run = Math.max(4, half * 1.85), yl = yp - half;
  if (P.p) {   // rooms players build in (Phys.space): the platforms and the tracks between them under the roof, in the outside air
    const o = F.P(0, 0, 0), W = uOut + 0.3;
    P.space('mt:s' + st.id, o[0], o[2], F.ax, F.az, -Lp / 2, Lp / 2, -W, W, yd - 0.05, 0, spaceCeil(-W, W, (u) => roofY + rise * Math.sin(Math.PI * (u + Rw) / (2 * Rw)) - 0.1), { e: 1, out: 1 });
  }
  for (const su of [-1, 1]) {
    const U = (d) => (uOut + 0.3 + d) * su, lo = (d0, d1) => [Math.min(U(d0), U(d1)), Math.max(U(d0), U(d1))];
    const [w0, w1] = lo(0, 3.0), [f10, f11] = lo(0, 1.5), [f20, f21] = lo(1.5, 3.0), aS = DW, aE = DW + run;
    if (P.p) {   // the tower as rooms on a grid of its own, flush with its walls: the two flights, the landings and the street floor
      const o = F.P(0, w0, 0), id = 'mt:s' + st.id + '.t' + (su > 0 ? 1 : 0);
      flightSpace(P, id, [o[0], o[2]], F, aS, aE, f10 - w0, f11 - w0, yp, yl, { e: 1 }); flightSpace(P, id, [o[0], o[2]], F, aE, aS, f20 - w0, f21 - w0, yl, ge, { e: 1 });
      P.space(id, o[0], o[2], F.ax, F.az, -DW - 0.5, aE + 2.0, 0, 3.0, ge - 0.05, 0, [roofY], { e: 1 });
    }
    // landing at platform level (outside the doorway), flight 1 down along +a, landing 2, flight 2 back along -a to the street
    sbox(g, F, 'concrete', -DW - 0.5, aS, w0, w1, yp - 0.3, yp, [0.85, 0.85, 0.82]);
    squad(g, F, 'metro_granite', [[-DW - 0.5, w0, yp + 0.005], [aS, w0, yp + 0.005], [aS, w1, yp + 0.005], [-DW - 0.5, w1, yp + 0.005]], [0, 0, 1], fc[0]);
    stairFlight(g, F, aS, aE, f10, f11, yp, yl, 'metro_granite', fc[0], lod);
    sbox(g, F, 'concrete', aE, aE + 2.0, w0, w1, yl - 0.3, yl, [0.85, 0.85, 0.82]);
    squad(g, F, 'metro_granite', [[aE, w0, yl + 0.005], [aE + 2.0, w0, yl + 0.005], [aE + 2.0, w1, yl + 0.005], [aE, w1, yl + 0.005]], [0, 0, 1], fc[0]);
    stairFlight(g, F, aE, aS, f20, f21, yl, ge, 'metro_granite', fc[0], lod);
    // enclosure: glass on the outer side and the ends, roof above the upper landing, the separating wall between the flights
    const outer = U(3.0) + 0.05 * su;
    squad(g, F, 'metro_glass', [[-DW - 0.5, outer, ge], [aE + 2.0, outer, ge], [aE + 2.0, outer, roofY], [-DW - 0.5, outer, roofY]], [0, su, 0], [1, 1, 1]);
    squad(g, F, 'metro_glass', [[aE + 2.0, outer - 0.02 * su, ge], [-DW - 0.5, outer - 0.02 * su, ge], [-DW - 0.5, outer - 0.02 * su, roofY], [aE + 2.0, outer - 0.02 * su, roofY]], [0, -su, 0], [1, 1, 1]);
    sbox(g, F, 'metro_glass', aE + 2.0, aE + 2.05, w0, w1, ge, roofY, [1, 1, 1]);
    sbox(g, F, 'roof_metal', -DW - 0.7, aE + 2.2, Math.min(U(-0.1), U(3.2)), Math.max(U(-0.1), U(3.2)), roofY, roofY + 0.2, roofC);
    sbox(g, F, 'metro_plaster', aS, aE, Math.min(U(1.45), U(1.55)), Math.max(U(1.45), U(1.55)), ge, yp + 1.0, wall, '');
    sbox(g, F, 'metro_paint', -DW - 0.5, -DW - 0.45, w0, w1, ge + 2.6, roofY, acc, '');
    for (const a of [aS, aE + 1.9]) for (const d of [0.15, 2.85]) { const p = F.P(a, U(d), 0); g.cyl('metro_paint', p[0], p[2], ge, roofY, 0.08, 0.08, { seg: 6, color: acc }); }
    sign(g, F, 'METRO', -DW - 0.55, U(1.5), ge + 2.8, -1, true);
    if (P.p) {
      sfloor(P, F, -DW - 0.5, aS, w0, w1, yp); sramp(P, F, aS, aE, f10, f11, yp, yl); sfloor(P, F, aE, aE + 2.0, w0, w1, yl); sramp(P, F, aE, aS, f20, f21, yl, ge);
      sfloor(P, F, -DW - 0.5, aS, f20, f21, ge + 0.02);
      swall(P, F, -DW - 0.5, outer, aE + 2.0, outer, ge - 0.3, roofY);                                   // outer glass
      swall(P, F, aE + 2.0, U(0), aE + 2.0, U(3.0), ge - 0.3, roofY);                                     // far end
      swall(P, F, aS, U(1.5), aE, U(1.5), ge - 0.3, yp + 1.0);                                            // between the flights
      swall(P, F, aS, U(0), aE + 2.0, U(0), ge - 0.3, yl - 0.4);                                          // deck side below flight 1
      swall(P, F, -DW - 0.5, U(0), -DW - 0.5, U(1.5), yp - 0.3, yp + 1.1, true);                       // upper landing end rail
    }
  }
  // columns under the station (twin, every 15 m)
  if (yd - 2.2 - (ge - 1) > 0.5) for (let a = -Lp / 2 + 7.5; a < Lp / 2; a += 15) for (const u of [-(uOut - 2.0), uOut - 2.0]) {      // (a station at grade has none)
    const p = F.P(a, u, 0); g.cyl('concrete', p[0], p[2], ge - 1, yd - 2.2, 0.75, 0.75, { seg: lod ? 8 : 14, color: [0.93, 0.92, 0.9] });
    if (P.p) { ctx.P.wall(p[0] - 0.55, p[2], p[0] + 0.55, p[2], ge - 1, yd - 2.2); ctx.P.wall(p[0], p[2] - 0.55, p[0], p[2] + 0.55, ge - 1, yd - 2.2); }
  }
  // end walls of the station deck box (the viaduct deck meets them)
  for (const a of [A0, A1]) sbox(g, F, 'concrete', a - 0.15, a + 0.15, -uOut - 0.3, uOut + 0.3, yd - 2.2, yp + 1.0, wall, '');
}

// ---------------------------------------------------------------------------------------------------- transfer passages
// rec: { pts: [[x, z, y], ...] floor centre line (world), w, h, exit } from metro.go; floors steeper than 1:8 are stairs (0.15 / 0.30)
function drawTransfer(ctx, rec, lod) {
  const g = ctx.g, P = ctx.P, w = rec.w / 2, H = rec.h, pts = rec.pts.map(([x, z, y]) => [x - ctx.ox, z - ctx.oz, y]), n = pts.length;
  const st = stationStyle(rec.an || '', 'u'), wall = lin(st.wall.color), floorC = lin(st.floor.colors[0]), ceilC = lin(st.ceil.color);
  // mitred side offsets at every vertex
  const dirs = []; for (let i = 0; i < n - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz) || 1; dirs.push([dx / l, dz / l, l]); }
  const off = pts.map((p, i) => { const a = dirs[Math.max(0, i - 1)], b = dirs[Math.min(n - 2, i)]; let nx = -(a[1] + b[1]), nz = a[0] + b[0]; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const c = Math.max(0.5, nx * -b[1] + nz * b[0]); return [nx / c, nz / c]; });            // left = (-dz, dx) * w / cos
  const side = (i, s) => [pts[i][0] + off[i][0] * w * s, pts[i][1] + off[i][1] * w * s];
  const openTop = (i) => (rec.exit && i >= n - 3) || (rec.direct && (i <= 1 || i >= n - 3));   // flights that come up into the street or through a platform
  let acc = 0;
  for (let i = 0; i < n - 1; i++) {
    const [ux, uz, L] = dirs[i], y0 = pts[i][2], y1 = pts[i + 1][2], stair = Math.abs(y1 - y0) / L > 0.125;
    const L0 = side(i, 1), R0 = side(i, -1), L1 = side(i + 1, 1), R1 = side(i + 1, -1);
    const at = (A, B, t, y) => [A[0] + (B[0] - A[0]) * t, y, A[1] + (B[1] - A[1]) * t];
    if (!stair) q4(g, 'metro_granite', [L0[0], y0, L0[1]], [R0[0], y0, R0[1]], [R1[0], y1, R1[1]], [L1[0], y1, L1[1]], [0, 1, 0], [[0, acc], [w * 2, acc], [w * 2, acc + L], [0, acc + L]], floorC);
    else {
      const ns = Math.max(2, Math.round(Math.abs(y1 - y0) / 0.15));
      for (let k = 0; k < ns; k++) {
        const t0 = k / ns, t1 = (k + 1) / ns, yA = y0 + (y1 - y0) * t0, yB = y0 + (y1 - y0) * t1, yt = y1 > y0 ? yB : yA;
        q4(g, 'metro_granite', at(L0, L1, t0, yt), at(R0, R1, t0, yt), at(R1, R0, 1 - t1, yt), at(L1, L0, 1 - t1, yt), [0, 1, 0], null, floorC);
        const tr = y1 > y0 ? t0 : t1;                           // riser at the low side of each tread
        q4(g, 'metro_granite', at(L0, L1, tr, yA < yB ? yA : yB), at(R0, R1, tr, yA < yB ? yA : yB), at(R0, R1, tr, yA < yB ? yB : yA), at(L0, L1, tr, yA < yB ? yB : yA), [-ux * Math.sign(y1 - y0), 0, -uz * Math.sign(y1 - y0)], null, mul(floorC, 0.85));
      }
      if (!lod) for (const s of [1, -1]) { const a = side(i, s * 0.93), b = side(i + 1, s * 0.93); g.bar('metro_paint', [a[0], y0 + 0.9, a[1]], [b[0], y1 + 0.9, b[1]], 0.03, 0.03, { seg: 5, color: [0.75, 0.7, 0.5] }); }
    }
    // walls (inner faces) and ceiling; the open top part has walls up to 1 m above the street and no ceiling
    const top0 = openTop(i) ? Math.max(y0, y1) + 1.0 : y0 + H, top1 = openTop(i) ? Math.max(y0, y1) + 1.0 : y1 + H;
    for (const s of [1, -1]) { const A = s > 0 ? L0 : R0, B = s > 0 ? L1 : R1, nn = [off[i][0] * -s, 0, off[i][1] * -s];
      q4(g, 'metro_stone', [A[0], y0 - 0.05, A[1]], [B[0], y1 - 0.05, B[1]], [B[0], top1, B[1]], [A[0], top0, A[1]], nn, [[acc, y0], [acc + L, y1], [acc + L, top1], [acc, top0]], wall);
      if (!lod) q4(g, 'metro_granite', [A[0] - nn[0] * 0.01, y0, A[1] - nn[2] * 0.01], [B[0] - nn[0] * 0.01, y1, B[1] - nn[2] * 0.01], [B[0] - nn[0] * 0.01, y1 + 0.15, B[1] - nn[2] * 0.01], [A[0] - nn[0] * 0.01, y0 + 0.15, A[1] - nn[2] * 0.01], nn, null, mul(floorC, 0.6));
      if (P.p) P.wall(A[0], A[1], B[0], B[1], Math.min(y0, y1) - 0.3, Math.max(top0, top1) + 0.3, false); }
    if (!openTop(i)) q4(g, 'metro_plaster', [L0[0], y0 + H, L0[1]], [L1[0], y1 + H, L1[1]], [R1[0], y1 + H, R1[1]], [R0[0], y0 + H, R0[1]], [0, -1, 0], [[0, acc], [0, acc + L], [w * 2, acc + L], [w * 2, acc]], ceilC);
    else for (const s of [1, -1]) { const A = s > 0 ? L0 : R0, B = s > 0 ? L1 : R1, nn = [off[i][0] * s, 0, off[i][1] * s];                  // outer face and coping of the parapet
      q4(g, 'metro_stone', [A[0] + nn[0] * 0.3, top0 - 1.6, A[1] + nn[2] * 0.3], [B[0] + nn[0] * 0.3, top1 - 1.6, B[1] + nn[2] * 0.3], [B[0] + nn[0] * 0.3, top1, B[1] + nn[2] * 0.3], [A[0] + nn[0] * 0.3, top0, A[1] + nn[2] * 0.3], nn, null, wall);
      q4(g, 'concrete', [A[0], top0, A[1]], [B[0], top1, B[1]], [B[0] + nn[0] * 0.3, top1, B[1] + nn[2] * 0.3], [A[0] + nn[0] * 0.3, top0, A[1] + nn[2] * 0.3], [0, 1, 0], null, [0.85, 0.85, 0.82]); }
    // lamps every 6 m on the ceiling; real lights every 18 m; spawn points in long passages
    if (!openTop(i)) for (let d = 3 - (acc % 6); d < L; d += 6) {
      const t = d / L, x = pts[i][0] + ux * d, z = pts[i][1] + uz * d, y = y0 + (y1 - y0) * t + H, tg = ctx.tagAt(x, z); g.remap = tg.remap;
      obox(g, 'lamp_room_lit', x, y - 0.03, z, ux, uz, 0.9, 0.25, 0.03, [1, 1, 1]); g.remap = null;
      if (ctx.lights && Math.round((acc + d) / 6) % 3 === 0) ctx.lights.push(x, y - 0.3, z, tg.di, 0);
    }
    if (P.p) {
      P.space(`mt:x${rec.id}.${i}`, pts[i][0], pts[i][1], ux, uz, 0, L, -w, w, y0 - 0.05, (y1 - y0) / L, [y0 + (openTop(i) ? 40 : H)], stair ? { fl: 1 } : null);   // a room players build in (a stair leg: walls across it only)
      const k = stair ? (y1 - y0) / L : (y1 - y0) / L, cx = (pts[i][0] + pts[i + 1][0]) / 2, cz = (pts[i][1] + pts[i + 1][1]) / 2;
      P.ramp(cx, cz, ux, uz, L / 2 + 0.2, w + 0.05, (y0 + y1) / 2, ux * k, uz * k);
      if (P.p.zmet && !stair && L > 12) for (let d = 10; d < L - 5; d += 25) P.p.zmet.push(pts[i][0] + ux * d, y0 + (y1 - y0) * d / L, pts[i][1] + uz * d, 1);
    }
    acc += L;
  }
  // where an open flight meets a covered passage, close the gap between the passage ceiling and the open shaft's rim
  for (let i = 1; i < n - 1; i++) {
    const oa = openTop(i - 1), ob = openTop(i); if (oa === ob) continue;
    const L0 = side(i, 1), R0 = side(i, -1), y = pts[i][2], o = oa ? i - 1 : i, rim = Math.max(pts[o][2], pts[o + 1][2]) + 1.0, d = dirs[oa ? i - 1 : i], s = oa ? -1 : 1;
    q4(g, 'metro_stone', [L0[0], y + H, L0[1]], [R0[0], y + H, R0[1]], [R0[0], rim, R0[1]], [L0[0], rim, L0[1]], [d[0] * s, 0, d[1] * s], null, wall);
  }
  // signs at both ends: "METRO" toward the other line
  if (!lod && !rec.direct) for (const [i, j] of [[1, 2], [n - 2, n - 3]]) { if (j < 0 || j >= n) continue; const [x, z, y] = pts[i], d = [pts[j][0] - x, pts[j][1] - z], l = Math.hypot(...d); if (l < 0.1) continue;
    const F2 = { ax: d[0] / l, az: d[1] / l, rx: -d[1] / l, rz: d[0] / l, P: (a, u, yy) => [x + d[0] / l * a - d[1] / l * u, yy, z + d[1] / l * a + d[0] / l * u] };
    const uvq = signQuadUV('METRO'); squad(g, F2, 'sign', [[0.4, 0.8, y + H - 0.6], [0.4, -0.8, y + H - 0.6], [0.4, -0.8, y + H - 0.2], [0.4, 0.8, y + H - 0.2]], [-1, 0, 0], [1, 1, 1], [uvq[1], uvq[0], uvq[3], uvq[2]]); }
}

// ---------------------------------------------------------------------------------------------------- trains (static, lootable)
const CAR = { L: 19.2, W: 2.7, H: 3.65, floor: 1.1 };
function trainCar(g, lod, model, cab) {
  const L = CAR.L / 2, W = CAR.W / 2, f = CAR.floor, top = CAR.H;
  const body = model === 'old' ? hex(0x2f6fb0) : hex(0xd8dde0), band = model === 'old' ? hex(0xe8e6de) : hex(0x2f7fd0), roof = hex(0x8a8d90);
  // shell: sides with window band and door openings (4 doors per side), ends, roof, floor
  const doors = [-7.0, -2.3, 2.3, 7.0], dw = 0.65;
  for (const s of [-1, 1]) {
    const z = W * s, n = [0, 0, s];
    let a = -L; const cuts = [...doors.map((d) => [d - dw, d + dw]), [L, L]];
    for (const [c0, c1] of cuts) {
      if (c0 > a) {
        g.quad('metro_train', [a, 0.6, z], [c0, 0.6, z], [c0, f + 0.9, z], [a, f + 0.9, z], { color: body, double: true });
        g.quad('metro_glass', [a, f + 0.9, z], [c0, f + 0.9, z], [c0, f + 1.9, z], [a, f + 1.9, z], { double: true });
        g.quad('metro_train', [a, f + 1.9, z], [c0, f + 1.9, z], [c0, top - 0.3, z], [a, top - 0.3, z], { color: band, double: true });
        if (s < 0) { /* winding for the far side */ }
      }
      if (c1 < L) g.quad('metro_train', [c0, f + 2.0, z], [c1, f + 2.0, z], [c1, top - 0.3, z], [c0, top - 0.3, z], { color: band, double: true });
      a = c1;
    }
    // doors: open leaves pushed aside (outside the opening)
    if (!lod) for (const d of doors) for (const o of [-1, 1]) { const x0 = d + o * dw, x1 = d + o * (dw + 0.62), z0 = z - 0.02 * s, z1 = z + 0.04 * s; g.box('metro_train', Math.min(x0, x1), f, Math.min(z0, z1), Math.max(x0, x1), f + 2.0, Math.max(z0, z1), { color: body }); }
  }
  // fix winding of the -z side by drawing the same quads double-sided is expensive; instead draw both sides explicitly mirrored
  g.box('metro_train', -L, 0.6, -W, L, 0.75, W, { color: hex(0x333538), only: 'y' });
  g.box('metro_train', -L - 0.1, top - 0.3, -W, L + 0.1, top, W, { color: roof, skip: 'y' });
  for (const s of [-1, 1]) {
    const x = s * L;
    g.quad('metro_train', [x, 0.6, -W * s], [x, 0.6, W * s], [x, top - 0.3, W * s], [x, top - 0.3, -W * s], { color: cab && s > 0 ? body : hex(0x4a4c4f), double: true });
    if (cab && s > 0) g.quad('metro_glass', [x + 0.01, f + 0.9, -W * 0.8], [x + 0.01, f + 0.9, W * 0.8], [x + 0.01, f + 1.9, W * 0.8], [x + 0.01, f + 1.9, -W * 0.8], { double: true });
    if (cab && s > 0) {          // cab front: headlights, red tail lamps, number plate, coupler
      for (const zz of [-0.95, 0.95]) { g.box('lamp_lens', x, f + 0.35, zz - 0.14, x + 0.06, f + 0.6, zz + 0.14, {}); g.box('metro_paint', x, f + 0.05, zz - 0.08, x + 0.05, f + 0.2, zz + 0.08, { color: [0.6, 0.05, 0.04] }); }
      g.box('metro_paint', x, f + 0.62, -0.35, x + 0.03, f + 0.82, 0.35, { color: [0.95, 0.95, 0.9] });
      g.box('metal_dark', x, 0.55, -0.2, x + 0.45, 0.85, 0.2, {});
    }
  }
  // interior: floor, ceiling, longitudinal seats, grab poles, lamps
  g.box('rubber', -L + 0.1, f - 0.05, -W + 0.08, L - 0.1, f, W - 0.08, { only: 'Y', color: [3.5, 3.5, 3.6] });
  g.box('metro_plaster', -L + 0.1, top - 0.6, -W + 0.08, L - 0.1, top - 0.58, W - 0.08, { only: 'y' });
  if (!lod) {
    for (let x = -L + 3; x < L - 2; x += 4.65) g.box('lamp_room_lit', x - 1, top - 0.62, -0.15, x + 1, top - 0.6, 0.15, {});
    for (const d of doors) for (const s of [-1, 1]) g.cyl('steel', d, (W - 0.8) * s, f, top - 0.6, 0.02, 0.02, { seg: 5 });
    g.bar('steel', [-L + 0.5, top - 0.85, 0.5], [L - 0.5, top - 0.85, 0.5], 0.015, 0.015, { seg: 4 });
    g.bar('steel', [-L + 0.5, top - 0.85, -0.5], [L - 0.5, top - 0.85, -0.5], 0.015, 0.015, { seg: 4 });
    // bogies and wheels under the car
    for (const b of [-6, 6]) { g.box('metal_dark', b - 1.3, 0.2, -1.1, b + 1.3, 0.6, 1.1, { color: [1, 1, 1] }); for (const w of [-1, 1]) for (const s of [-1, 1]) g.push(M.mul(M.translate(b + w * 1.05, 0.42, s * 0.76), M.rotX(Math.PI / 2))).cyl('metal_dark', 0, 0, -0.08, 0.08, 0.42, 0.42, { seg: 10, caps: 'tb' }).pop(); }
  }
}
def('metro_car_old', { lods: 2, player: false, size: [CAR.L, CAR.H, CAR.W] }, (g, lod) => trainCar(g, lod, 'old', false));
def('metro_car_new', { lods: 2, player: false, size: [CAR.L, CAR.H, CAR.W] }, (g, lod) => trainCar(g, lod, 'new', false));
def('metro_cab_old', { lods: 2, player: false, size: [CAR.L, CAR.H, CAR.W] }, (g, lod) => trainCar(g, lod, 'old', true));
def('metro_cab_new', { lods: 2, player: false, size: [CAR.L, CAR.H, CAR.W] }, (g, lod) => trainCar(g, lod, 'new', true));
// furniture with loot: train seat benches, staff lockers, the ticket office counter
const FW = (n, fp, loot, build) => { FURN[n] = fp; FURN_LOOT[n] = loot; def('furn_' + n, { kind: 'instance', lods: 2, maxDist: 60, size: fp.slice(0, 3), player: false }, build); };
FW('metro_seat', [3.4, 0.55, 0.9, 'wall'], 'sofa', (g, lod) => {
  g.box('metro_seat', -1.7, 0.42, -0.27, 1.7, 0.5, 0.27, { color: [0.55, 0.42, 0.3] });
  g.box('metro_seat', -1.7, 0.5, -0.27, 1.7, 0.95, -0.2, { color: [0.55, 0.42, 0.3] });
  g.box('metro_paint', -1.65, 0, -0.25, 1.65, 0.42, 0.2, { color: [0.4, 0.4, 0.42] });
});
FW('metro_locker', [0.9, 0.5, 1.85, 'wall'], 'locker', (g, lod) => { const p = PARTS.furn_locker; if (p) p.build(g, lod, p); else g.box('metro_paint', -0.45, 0, -0.25, 0.45, 1.85, 0.25, { color: [0.45, 0.5, 0.48] }); });
FW('metro_kassa', [2.6, 0.6, 1.1, 'wall'], 'register', (g, lod) => { g.box('wood', -1.3, 0, -0.3, 1.3, 1.05, 0.3, { color: [0.7, 0.55, 0.4] }); g.box('metro_paint', -0.4, 1.05, -0.2, 0.0, 1.3, 0.1, { color: [0.2, 0.2, 0.22] }); });
FW('metro_cabdesk', [2.4, 0.8, 1.0, 'free'], 'desk', (g, lod) => { g.box('metro_paint', -1.2, 0, -0.4, 1.2, 0.95, 0.4, { color: [0.3, 0.32, 0.34] }); g.box('metro_paint', -1.1, 0.95, -0.35, 1.1, 1.05, 0.0, { color: [0.15, 0.15, 0.16] }); });

function drawTrain(ctx, tr, lod) {
  const g = ctx.g, P = ctx.P, n = tr.cars.length;
  tr.cars.forEach(([x, y, z, yaw, pitch], i) => {
    const cab = i === 0 || i === n - 1, flip = i === 0;
    const name = 'metro_' + (cab ? 'cab_' : 'car_') + tr.model, lx = x - ctx.ox, lz = z - ctx.oz;
    const m = M.mul(M.translate(lx, y + 0.0, lz), M.mul(M.rotY(yaw - Math.PI / 2 + (flip ? Math.PI : 0)), M.rotZ(flip ? -pitch : pitch)));
    g.push(m); g.add(getPartCached(name, lod)); g.pop();
    // gameplay: floor inside, side walls with door gaps, end walls; seats as containers
    const ux = Math.sin(yaw), uz = Math.cos(yaw), rx = uz, rz = -ux, fy = y + CAR.floor;
    if (P.p) {
      P.ramp(lx, lz, ux, uz, CAR.L / 2 - 0.1, CAR.W / 2 - 0.1, fy, ux * Math.tan(pitch), uz * Math.tan(pitch));
      for (const s of [-1, 1]) {
        let a = -CAR.L / 2; for (const d of [-7.0, -2.3, 2.3, 7.0, 99]) { const b = Math.min(CAR.L / 2, d - 0.65); if (b > a) P.wall(lx + ux * a + rx * s * 1.3, lz + uz * a + rz * s * 1.3, lx + ux * b + rx * s * 1.3, lz + uz * b + rz * s * 1.3, fy - 0.5, fy + 2.4); a = d + 0.65; }
      }
      for (const e of [-1, 1]) P.wall(lx + ux * e * CAR.L / 2 - rx * 1.3, lz + uz * e * CAR.L / 2 - rz * 1.3, lx + ux * e * CAR.L / 2 + rx * 1.3, lz + uz * e * CAR.L / 2 + rz * 1.3, fy - 1.2, fy + 2.4);
      // the car body blocks walking along the track bed
      for (const s of [-1, 1]) P.wall(lx - ux * CAR.L / 2 + rx * s * 1.35, lz - uz * CAR.L / 2 + rz * s * 1.35, lx + ux * CAR.L / 2 + rx * s * 1.35, lz + uz * CAR.L / 2 + rz * s * 1.35, fy - 1.6, fy - 0.1);
      // nothing is built in, on or under a car (server/game/metrobuild.go trainAt): its box, tilted ends included
      const tilt = Math.abs(Math.tan(pitch)) * CAR.L / 2;
      P.nobuild(lx, lz, ux, uz, CAR.L / 2 + 0.1, CAR.W / 2 + 0.1, y - tilt, y + CAR.H + tilt);
    }
    for (const a of [-4.65, 0, 4.65]) for (const s of [-1, 1]) ctx.furn('metro_seat', [lx + ux * a + rx * s * 1.02, fy + a * Math.tan(pitch), lz + uz * a + rz * s * 1.02], yaw + (s > 0 ? -Math.PI / 2 : Math.PI / 2) + 0, tr.id + ':' + i + ':' + a + ':' + s);
    if (cab) { const e = flip ? -1 : 1; ctx.furn('metro_cabdesk', [lx + ux * e * (CAR.L / 2 - 1.2), fy, lz + uz * e * (CAR.L / 2 - 1.2)], yaw + (e > 0 ? 0 : Math.PI), tr.id + ':cab' + i); }
  });
}
import { getPart } from './index.js';
const partCache = new Map();
function getPartCached(name, lod) { return getPart(name, Math.min(1, lod)); }

// ---------------------------------------------------------------------------------------------------- yard tracks (single, at grade)
function drawYard(ctx, y, lod) {
  const S = { x: (k) => y.x[k] - ctx.ox, z: (k) => y.z[k] - ctx.oz, y: (k) => y.y[k], tx: (k) => y.tx[k], tz: (k) => y.tz[k], sep: () => 0 };
  for (let k = 0; k < y.x.length - 1; k++) {
    const P = (kk, u, v) => [S.x(kk) - S.tz(kk) * u, S.y(kk) + v, S.z(kk) + S.tx(kk) * u], s0 = k * D, s1 = s0 + D;
    q4(ctx.g, 'metro_ballast', P(k, -1.9, -0.33), P(k, 1.9, -0.33), P(k + 1, 1.9, -0.33), P(k + 1, -1.9, -0.33), [0, 1, 0], [[s0, -2], [s0, 2], [s1, 2], [s1, -2]]);
    for (const sd of [-1, 1]) q4(ctx.g, 'metro_ballast', P(k, 1.9 * sd, -0.33), P(k + 1, 1.9 * sd, -0.33), P(k + 1, 2.6 * sd, -0.9), P(k, 2.6 * sd, -0.9), [S.tz(k) * -sd * 0.6, 0.8, S.tx(k) * sd * 0.6], null);
    track(ctx.g, S, k, (u) => u, lod, 0, -0.33);
  }
}

// ---------------------------------------------------------------------------------------------------- entry point
export function buildMetro(mt, ctx0) {
  if (!mt || !mt.v) return;
  const detail = ctx0.detail, lod = detail >= 1 ? 1 : 0, ctx = { ...ctx0, P: new Phys(ctx0), lightsUsed: 0, lod };
  const ox = ctx.ox, oz = ctx.oz;
  ctx.lamp = makeLamp(ctx);
  ctx.furn = (n, p, yaw, key) => {
    if (detail >= 2 || !ctx.furniture) return;
    const lp = [p[0], p[1], p[2]], id = 'mt:' + n + '@' + Math.round((lp[0] + ox) * 10) + ',' + Math.round(lp[1] * 10) + ',' + Math.round((lp[2] + oz) * 10);
    if (ctx.gone && ctx.gone[id]) return;
    ctx.furniture.push({ n, p: lp, yaw, id });
  };
  ctx.doorAt = (S, k) => S.typ(k) === 0 && S.typ(k + 1) === 0 && S.typ(k - 3) === 0 && S.typ(k + 4) === 0 && k % 25 === 12 && Math.abs(S.sep(k) - 5.4) < 0.01 && Math.abs(S.sep(k + 1) - 5.4) < 0.01;
  ctx.steps = (S, k, lat, u0, u1, v0, v1) => {
    for (let i = 0; i < 7; i++) { const f = (i + 1) / 7, a0 = 0.3 + 2.4 * i / 7, a1 = a0 + 2.4 / 7; const P = (ff, u, v) => { const x = S.x(k) + (S.x(k + 1) - S.x(k)) * ff, z = S.z(k) + (S.z(k + 1) - S.z(k)) * ff, y = S.y(k) + (S.y(k + 1) - S.y(k)) * ff, L = (lat(u, k) + lat(u, k + 1)) / 2; return [x - S.tz(k) * L, y + v, z + S.tx(k) * L]; };
      const v = v0 + (v1 - v0) * f, fa = a0 / D, fb = a1 / D;
      q4(ctx.g, 'concrete', P(fa, u0, v), P(fb, u0, v), P(fb, u1, v), P(fa, u1, v), [0, 1, 0], null, [0.75, 0.75, 0.72]);
      q4(ctx.g, 'concrete', P(fa, u0, v - (v1 - v0) / 7), P(fa, u1, v - (v1 - v0) / 7), P(fa, u1, v), P(fa, u0, v), [-S.tx(k), 0, -S.tz(k)], null, [0.7, 0.7, 0.68]);
      // a solid flight: the side towards the track down to the bed, and the back of the top step (open treads looked like floating plates)
      const s0 = P(fa, u1, v0), s1 = P(fa, u1 + 1, v0), sn = [s1[0] - s0[0], 0, s1[2] - s0[2]];
      q4(ctx.g, 'concrete', s0, P(fb, u1, v0), P(fb, u1, v), P(fa, u1, v), sn, null, [0.66, 0.66, 0.64]);
      if (i === 6) q4(ctx.g, 'concrete', P(fb, u0, v0), P(fb, u1, v0), P(fb, u1, v1), P(fb, u0, v1), [S.tx(k), 0, S.tz(k)], null, [0.66, 0.66, 0.64]); }
  };
  ctx.clearRect = (cx, cz, ux, uz, hl, hw) => {
    if (!ctx.foot) return; const rx = -uz, rz = ux, nx = Math.ceil(hl * 2 / 1.5), nz = Math.ceil(hw * 2 / 1.5);
    const o = [cx - ux * nx * 0.75 - rx * nz * 0.75, cz - uz * nx * 0.75 - rz * nz * 0.75];
    ctx.foot.push({ m: [ux, 0, rx, o[0], 0, 1, 0, 0, uz, 0, rz, o[1]], nx, nz, f: new Uint8Array(nx * nz).fill(1) });
  };
  ctx.bedFloor = (S, k, u0, u1, v) => {
    if (!ctx.P.p) return; const x0 = S.x(k), z0 = S.z(k), x1 = S.x(k + 1), z1 = S.z(k + 1), dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, dy = (S.y(k + 1) - S.y(k)) / L;
    const um = (u0 + u1) / 2, cx = (x0 + x1) / 2 - uz * um, cz = (z0 + z1) / 2 + ux * um;
    ctx.P.ramp(cx, cz, ux, uz, L / 2 + 0.06, (u1 - u0) / 2, (S.y(k) + S.y(k + 1)) / 2 + v, ux * dy, uz * dy);
  };
  for (const rec of mt.a || []) {
    const S = sampler(rec, ox, oz);
    ctx.owns = (k) => rec.own.some(([a, b]) => k >= a && k < b);
    for (const [ka, kb] of rec.own) for (let k = ka; k < kb; k++) {
      const kind = rec.pair ? segKind(S, k) : (DECK(S.typ(k)) || DECK(S.typ(k + 1)) ? 'deck1' : 'ground1');
      if (ctx.foot && kind !== 'cell' && kind !== 'hall') {        // no trees in trenches, on the track or through a deck
        const t = S.typ(k), hw = (S.sep(k) / 2 || 0) + (kind === 'deck' || kind === 'deck1' || t === 6 ? 7.5 : kind === 'cut' ? 3.2 : 4.5);
        ctx.clearRect((S.x(k) + S.x(k + 1)) / 2, (S.z(k) + S.z(k + 1)) / 2, S.tx(k), S.tz(k), D / 2 + 0.8, hw);
      }
      if (lod && detail >= 2 && (kind === 'cell' || kind === 'hall')) continue;        // far tiles: nothing underground
      if (kind === 'cell' || kind === 'cut') segSpace(ctx, rec, S, k, kind === 'cut');
      if (kind === 'cell') {
        for (const side of [-1, 1]) drawCell(ctx, S, k, side, lod);
        // mouth: cells end at a non-tunnel sample -> headwall facing out
        for (const [kk, dir] of [[k + 1, 1], [k, -1]]) {
          const t = S.typ(kk);
          if (t === 0 || t === 1 || t === 6) continue;
          const W = halfW(S, kk), top = Math.max(S.gm(kk), S.g(kk)) + 0.4 - S.y(kk);
          crossWall(ctx.g, S, kk, [[-W - 0.6, BED - 0.3], [W + 0.6, BED - 0.3], [W + 0.6, top], [-W - 0.6, top]], dir, 'concrete_precast', [0.92, 0.9, 0.86], lod);
          // coping on the headwall top
          const P = (u, v, a) => [S.x(kk) - S.tz(kk) * u + S.tx(kk) * a, S.y(kk) + v, S.z(kk) + S.tx(kk) * u + S.tz(kk) * a];
          q4(ctx.g, 'concrete', P(-W - 0.6, top, -0.6 * dir), P(W + 0.6, top, -0.6 * dir), P(W + 0.6, top, 0.05 * dir), P(-W - 0.6, top, 0.05 * dir), [0, 1, 0], null);
          // portal frame (the line's colour band) round the openings
          if (!lod) { const p0 = P(-W, CROWN + 0.4, 0.04 * dir), p1 = P(W, CROWN + 0.4, 0.04 * dir); ctx.g.bar('metro_paint', p0, p1, 0.12, 0.12, { seg: 4, color: [0.75, 0.2, 0.18] }); }
        }
      } else if (kind === 'cut') drawCut(ctx, S, k, lod);
      else if (kind === 'ground') {
        drawGround(ctx, S, k, lod);
        // the far end of an open cut: close the trench (skirt from the bed up past the terrain)
        for (const [kk, dir] of [[k, -1], [k + 1, 1]]) if (CUT(S.typ(kk)) && !CUT(S.typ(kk + dir)) ) {}
        for (const [kk, o] of [[k, k - 1], [k + 1, k + 2]]) if (CUT(S.typ(kk)) && GROUND(S.typ(o === k - 1 ? k + 1 : k))) {
          const W = halfW(S, kk), top = Math.max(S.gm(kk), S.g(kk)) + 0.35 - S.y(kk), dir = kk === k ? -1 : 1;
          if (top > BED + 0.05) { const P = (u, v) => [S.x(kk) - S.tz(kk) * u, S.y(kk) + v, S.z(kk) + S.tx(kk) * u]; q4(ctx.g, 'concrete', P(-W, -0.33), P(W, -0.33), P(W, top), P(-W, top), [-S.tx(kk) * dir, 0, -S.tz(kk) * dir], null, [0.8, 0.8, 0.78]); }
        }
      } else if (kind === 'deck') {
        drawDeck(ctx, S, k, lod);
        for (const [kk, o] of [[k, k - 1], [k + 1, k + 2]]) if (DECK(S.typ(kk)) && (GROUND(S.typ(o)) || CUT(S.typ(o)))) abutment(ctx, S, kk, kk === k ? 1 : -1);
      } else if (kind === 'deck1' || kind === 'ground1') {
        const S1 = { ...S, sep: () => 0 };
        if (kind === 'deck1') { drawDeck(ctx, { ...S, sep: () => 0, typ: S.typ }, k, lod); }
        else drawGround(ctx, S1, k, lod);
      }
    }
  }
  for (const st of mt.s || []) if (st.kind === 'e') { const F = frame(st, ox, oz), c = F.P((st.A0 + st.A1) / 2, 0, 0); ctx.clearRect(c[0], c[2], F.ax, F.az, (st.A1 - st.A0) / 2 + 3, st.sep / 2 + st.Wp + 14); }
  for (const st of mt.s || []) { try { if (st.kind === 'u') { if (detail < 2) drawStationU(ctx, st, lod); } else drawStationE(ctx, st, lod); } catch (e) { if (ctx.warn) ctx.warn('metro station ' + st.name + ': ' + (e && e.stack || e)); } }
  if (detail < 2) for (const xr of mt.x || []) { try { drawTransfer(ctx, xr, lod); } catch (e) { if (ctx.warn) ctx.warn('metro transfer: ' + (e && e.stack || e)); } }
  if (detail < 2) for (const tr of mt.t || []) { try { drawTrain(ctx, tr, lod); } catch (e) { if (ctx.warn) ctx.warn('metro train: ' + e); } }
  for (const y of mt.y || []) drawYard(ctx, y, lod);
  if (ctx.holes) for (const h of mt.h || []) ctx.holes.push(...h);
}
