// Road tunnels and their open-cut ramps, drawn from the tile records of stage 3b (tools/world/s3b_streets.py):
//   rt  depressed parts of a way: [cls, hw_dm, wall_dm, clear_cm, roof_cm, first sample index, [x, z, y, yl, yr, state, tx, tz] * n, samples in way]
//       state 0 at grade, 1 open cut, 2 covered; yl / yr = slab top beside the left / right wall; t = direction x1000
//   rh  portals: [x, z, y, ys, ux, uz, wall_dm, clear_cm, roof_cm, own]   (u x1000 points from the open cut into the tunnel)
//   rs  pavement slabs beside the open cuts: [[x, z, y, ...] outer, [hole] ...]
//   rf  walkable strips on those slabs: [cx, cz, ux, uz, hx_dm, hz_dm, y_cm, gx, gz]
// Horizontal positions are tile-local decimetres, heights centimetres. The terrain over an open cut is carved by the bake
// (tools/world/bake_terrain.py); the slope it leaves at the edges is hidden under the slabs and, at a portal, by a terrain hole.
//
// buildRoadTunnels(json, ctx): ctx = { g, detail, ox, oz, phys (tilebuild phys or null), holes (world rectangles), lights, tagAt,
//   groundAt (tile-local terrain height, optional) }
// Geometry goes into ctx.g in tile-local metres. Gameplay: the deck as sloped surfaces, the walls and parapets as wall segments
// (left out where they would cross another piece's corridor: forks, junctions), the slabs as surfaces, a surface on the ground
// over covered pieces, and at each portal a 'TRANSPORT' building record (4.5 m over the cut, 3 m into the tunnel) so floorAt
// prefers the deck to the carved terrain there.
// Everything here is a one-off civil structure (player: false); nothing is a grid piece.
import { M } from './geo.js';

const WALL = 0.4, LEDGE = 0.15, DECK = 0.02, PARAPET = 1.0, HEAD = 0.5;
const CONC = [0.86, 0.85, 0.82], CEIL = [0.74, 0.74, 0.72], TILE_W = [0.95, 0.95, 0.92];

// quad a b c d whose front faces along `want` (approximately); world-metre uvs given per vertex
function face(g, mat, a, b, c, d, want, uv, col) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) g.quad(mat, a, b, c, d, { uv, color: col });
  else g.quad(mat, d, c, b, a, { uv: [uv[3], uv[2], uv[1], uv[0]], color: col });
}

// ------------------------------------------------------------------ plane geometry (x, z) for the junction and overlap rules
// twice the signed area of a polygon [[x, z, ...], ...]
const area2 = (v) => { let s = 0; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; s += p[0] * q[1] - q[0] * p[1]; } return s; };
// plane y = a x + b z + c through a triangle [[x, z, y] * 3]
function plane(t) {
  const [p, q, r] = t, ux = q[0] - p[0], uz = q[1] - p[1], uy = q[2] - p[2], vx = r[0] - p[0], vz = r[1] - p[1], vy = r[2] - p[2], d = ux * vz - uz * vx;
  const a = (uy * vz - uz * vy) / d, b = (ux * vy - uy * vx) / d;
  return [a, b, p[2] - a * p[0] - b * p[1]];
}
// a triangle's inside as half-planes [a, b, c]: a x + b z + c < 0 for every one
function triHP(t) {
  const s = Math.sign(area2(t)), out = [];
  for (let i = 0; i < 3; i++) { const p = t[i], q = t[(i + 1) % 3], ex = q[0] - p[0], ez = q[1] - p[1]; out.push([s * ez, -s * ex, -s * (ez * p[0] - ex * p[1])]); }
  return out;
}
// the part of a convex polygon { v: [[x, z]], e: [tag of edge i -> i+1] } where a x + b z + c <= 0; new edges on the line get `tag`
function clipHP(p, h, tag) {
  const v = p.v, e = p.e, n = v.length, ov = [], oe = [], f = v.map((q) => h[0] * q[0] + h[1] * q[1] + h[2]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, fa = f[i], fb = f[j];
    if (fa <= 0) { ov.push(v[i]); oe.push(e[i]); }
    if ((fa <= 0) !== (fb <= 0)) { const t = fa / (fa - fb), q = [v[i][0] + (v[j][0] - v[i][0]) * t, v[i][1] + (v[j][1] - v[i][1]) * t]; ov.push(q); oe.push(fa <= 0 ? tag : e[i]); }
  }
  return ov.length < 3 ? null : { v: ov, e: oe };
}
// the parts of convex polygon p outside the convex region K (half-planes, inside: < 0); p itself if they do not meet
function subtract(p, K, tag) {
  let rest = p;
  for (const h of K) { rest = clipHP(rest, h, tag); if (!rest || Math.abs(area2(rest.v)) < 1e-7) return [p]; }
  const out = []; rest = p;
  for (const h of K) {
    const o = clipHP(rest, [-h[0], -h[1], -h[2]], tag); if (o && Math.abs(area2(o.v)) > 1e-7) out.push(o);
    rest = clipHP(rest, h, tag); if (!rest) break;
  }
  return out;
}
const inConvex = (v, x, z) => { let s = 0; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length], c = (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]); if (Math.abs(c) < 1e-9) continue; if (s === 0) s = Math.sign(c); else if (Math.sign(c) !== s) return false; } return true; };
// triangle a b c whose front faces along `want`
function faceTri(g, mat, a, b, c, want, uv, col) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) g.tri(mat, a, b, c, { uv, color: col });
  else g.tri(mat, a, c, b, { uv: [uv[0], uv[2], uv[1]], color: col });
}
// draw the pieces left of a deck (off = DECK, facing up) or a tunnel ceiling (off = clear, facing down), with a riser along
// every edge where the piece was cut and the neighbouring piece's surface is lower (deck) or higher (ceiling) than this one
function drawPieces(g, PS, off, ceil, mat, col, UVh) {
  const want = [0, ceil ? -1 : 1, 0];
  for (const p of PS) {
    const pl = p.pl, Y = (q) => pl[0] * q[0] + pl[1] * q[1] + pl[2] + off, V = (q) => [q[0], Y(q), q[1]], v = p.v;
    for (let i = 1; i + 1 < v.length; i++) { const a = V(v[0]), b = V(v[i]), c = V(v[i + 1]); faceTri(g, mat, a, b, c, want, [UVh(a), UVh(b), UVh(c)], col); }
    let cx = 0, cz = 0; for (const q of v) { cx += q[0] / v.length; cz += q[1] / v.length; }
    for (let i = 0; i < v.length; i++) {
      const tag = p.e[i]; if (!tag) continue;
      const q0 = v[i], q1 = v[(i + 1) % v.length], o0 = tag.pc[0] * q0[0] + tag.pc[1] * q0[1] + tag.pc[2] + off, o1 = tag.pc[0] * q1[0] + tag.pc[1] * q1[1] + tag.pc[2] + off;
      const y0 = Y(q0), y1 = Y(q1), sg = ceil ? -1 : 1;                  // deck: own above the other; ceiling: own below
      if (sg * (y0 - o0) < 0.005 && sg * (y1 - o1) < 0.005) continue;
      const b0 = ceil ? Math.max(y0, o0) + 0.03 : Math.min(y0, o0) - 0.03, b1 = ceil ? Math.max(y1, o1) + 0.03 : Math.min(y1, o1) - 0.03;
      const mx = (q0[0] + q1[0]) / 2 - cx, mz = (q0[1] + q1[1]) / 2 - cz, L = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]);
      face(g, mat, [q0[0], y0, q0[1]], [q1[0], y1, q1[1]], [q1[0], b1, q1[1]], [q0[0], b0, q0[1]], [mx, 0, mz], [[0, y0], [L, y1], [L, b1], [0, b0]], col);
    }
  }
}

// roadTunnelBelow(json, pts, y): true when one of the tile-local points [x, z, ...] lies over a covered piece (walls included)
// whose roof top is above y. The tile builder gives no basement to a building standing over a road tunnel.
export function roadTunnelBelow(json, pts, y) {
  for (const r of json.rt || []) {
    const p = r[6], R = r[2] / 10 + WALL + 0.8, top = (r[3] + r[4]) / 100;
    for (let k = 0; k + 1 < p.length / 8; k++) {
      if (p[k * 8 + 5] !== 2 || p[k * 8 + 13] !== 2 || Math.max(p[k * 8 + 2], p[k * 8 + 10]) / 100 + top <= y) continue;
      const x0 = p[k * 8] / 10, z0 = p[k * 8 + 1] / 10, dx = p[k * 8 + 8] / 10 - x0, dz = p[k * 8 + 9] / 10 - z0, L2 = dx * dx + dz * dz; if (L2 < 1e-4) continue;
      for (let i = 0; i < pts.length; i += 2) {
        const t = ((pts[i] - x0) * dx + (pts[i + 1] - z0) * dz) / L2; if (t < 0 || t > 1) continue;
        if (Math.abs((pts[i] - x0) * dz - (pts[i + 1] - z0) * dx) / Math.sqrt(L2) < R) return true;
      }
    }
  }
  return false;
}

export function buildRoadTunnels(json, ctx) {
  const { g, detail, ox = 0, oz = 0 } = ctx, P = ctx.phys;
  const wall = (x0, z0, x1, z1, y0, y1) => { if (P) { P.segs.push(x0, z0, x1, z1, y0, y1, 0); P.segIds.push(''); } };
  // ------------------------------------------------------------------ records
  const RT = (json.rt || []).map((r) => {
    const [, hwdm, wfdm, clcm, rfcm, gi0, pts, nway] = r, n = pts.length / 8;
    const R = { hw: hwdm / 10, wf: wfdm / 10, clear: clcm / 100, roof: rfcm / 100, gi0, nway, n, X: [], Z: [], Y: [], YL: [], YR: [], ST: [], TX: [], TZ: [], SL: [0], key: [] };
    for (let i = 0; i < n; i++) {
      const o = i * 8; R.X.push(pts[o] / 10); R.Z.push(pts[o + 1] / 10); R.Y.push(pts[o + 2] / 100); R.YL.push(pts[o + 3] / 100); R.YR.push(pts[o + 4] / 100); R.ST.push(pts[o + 5]);
      const l = Math.hypot(pts[o + 6], pts[o + 7]) || 1; R.TX.push(pts[o + 6] / l); R.TZ.push(pts[o + 7] / l); R.key.push(pts[o] + ',' + pts[o + 1]);
      if (i) R.SL.push(R.SL[i - 1] + Math.hypot(R.X[i] - R.X[i - 1], R.Z[i] - R.Z[i - 1]));
    }
    return R;
  });
  const Pt = (R, i, u, y) => [R.X[i] - R.TZ[i] * u, y, R.Z[i] + R.TX[i] * u];
  const top = (R, i, sd) => {                                  // top of the wall on side sd (-1 left, +1 right) at sample i
    if (R.ST[i] === 2) return R.Y[i] + R.clear;
    const ys = sd < 0 ? R.YL[i] : R.YR[i], drop = Math.max(0, ys - 0.12 - R.Y[i]);
    return Math.max(R.Y[i] + 0.25, ys + Math.min(PARAPET, drop));
  };
  // corridors as rectangles (only for the wall ends of a way, below)
  const COR = [];
  RT.forEach((R, ri) => {
    for (let k = 0; k + 1 < R.n; k++) {
      const x0 = R.X[k], z0 = R.Z[k], dx = R.X[k + 1] - x0, dz = R.Z[k + 1] - z0, L = Math.hypot(dx, dz);
      if (L > 0.05) COR.push({ ri, k, x0, z0, ux: dx / L, uz: dz / L, L, wf: R.wf, y0: R.Y[k], sl: (R.Y[k + 1] - R.Y[k]) / L });
    }
  });
  const inOther = (ri, k, x, z, y) => COR.some((c) => {
    if (c.ri === ri && c.k === k) return false;
    const dx = x - c.x0, dz = z - c.z0, al = dx * c.ux + dz * c.uz;
    return al > 0 && al < c.L && Math.abs(-dx * c.uz + dz * c.ux) < c.wf - 0.1 && Math.abs(c.y0 + c.sl * al - y) < 1.5;
  });

  // ------------------------------------------------------------------ junctions
  // A junction node is a sample shared by three or more arms (pieces leaving it) of two or more records: a fork, a ramp
  // joining another, a T. Each record cuts its pieces on the line through the sample square to its own direction, so at a
  // junction the pieces of different records left wedge-shaped holes between their ends (no deck, kerb or wall: a kerb end
  // over a dark hole) and lay over each other elsewhere. There the arms are sorted round the node and, per gap between two
  // neighbouring arms:
  // - 60 degrees or more (the angle under which stage 3 makes the profiles of two branches agree): both arms end on the
  //   gap's bisector, at the true mitre of their edges (the deck edges, kerbs and walls meet in one corner). The corner is at
  //   the mean of the two arms' profiles there, the node at its own height: the decks meet without a step (twisted a little
  //   if the grades differ, as on any bend).
  // - under 60 degrees (a fork): the bisector corner would lie far out, past the arms' first pieces. Both arms end square
  //   at the node and overlap over the wedge; the overlap is split exactly (see the decks and walls below).
  const JN = new Map();
  RT.forEach((R, ri) => {
    for (let i = 0; i < R.n; i++) {
      let J = JN.get(R.key[i]); if (!J) JN.set(R.key[i], J = { x: R.X[i], z: R.Z[i], ys: [], arms: [] });
      J.ys.push(R.Y[i]);
      for (const [j, k, fwd] of [[i - 1, i - 1, false], [i + 1, i, true]]) {
        if (j < 0 || j >= R.n) continue; const dx = R.X[j] - R.X[i], dz = R.Z[j] - R.Z[i], L = Math.hypot(dx, dz); if (L < 0.05) continue;
        J.arms.push({ ri, i, k, fwd, j, L, dx: dx / L, dz: dz / L, ang: Math.atan2(dz, dx), s: (R.Y[j] - R.Y[i]) / L });
      }
    }
  });
  const JS = new Map(), CORN = new Map();          // junction samples 'ri:i' -> node; arm side corners 'ri:k:i:sd' -> rule
  for (const J of JN.values()) {
    const A = J.arms; if (A.length < 3 || new Set(A.map((a) => a.ri)).size < 2) continue;
    J.y = J.ys.reduce((s, v) => s + v, 0) / J.ys.length;
    A.sort((p, q) => p.ang - q.ang);
    for (const a of A) JS.set(a.ri + ':' + a.i, J);
    for (let m = 0; m < A.length; m++) {
      const a = A[m], b = A[(m + 1) % A.length];
      let gam = b.ang - a.ang; if (m === A.length - 1) gam += 2 * Math.PI;
      const sa = a.fwd ? 1 : -1;                                       // side of a facing the gap (+90 deg)
      const sdb = b.fwd ? -1 : 1, far = Math.max(RT[a.ri].wf, RT[b.ri].wf) + WALL;
      const mitre = gam >= Math.PI / 3 && far / Math.tan(gam / 2) < 0.9 * Math.min(a.L, b.L);
      if (mitre) {
        const bx = Math.cos(a.ang + gam / 2), bz = Math.sin(a.ang + gam / 2), f = Math.min(2, 1 / Math.sin(gam / 2)), c = Math.cos(gam / 2);
        const rule = { J, bx, bz, f, c, s: (a.s + b.s) / 2, tops: [[a.ri, a.i, sa], [b.ri, b.i, sdb]] };
        CORN.set(a.ri + ':' + a.k + ':' + a.i + ':' + sa, rule); CORN.set(b.ri + ':' + b.k + ':' + b.i + ':' + sdb, rule);
      } else {
        CORN.set(a.ri + ':' + a.k + ':' + a.i + ':' + sa, { J, nx: -a.dz, nz: a.dx });          // a turned +90 deg
        CORN.set(b.ri + ':' + b.k + ':' + b.i + ':' + sdb, { J, nx: b.dz, nz: -b.dx });         // b turned -90 deg
      }
    }
  }
  // corner of piece k at its sample i, side sd, offset u from the centre line: [x, z, y]
  const corner = (ri, k, i, sd, u) => {
    const R = RT[ri], c = CORN.get(ri + ':' + k + ':' + i + ':' + sd);
    if (!c) { const p = Pt(R, i, sd * u, 0); return [p[0], p[2], R.Y[i]]; }
    if (c.bx !== undefined) { const d = u * c.f; return [c.J.x + c.bx * d, c.J.z + c.bz * d, c.J.y + c.s * d * c.c]; }
    return [c.J.x + c.nx * u, c.J.z + c.nz * u, c.J.y];
  };
  const topAt = (ri, k, i, sd) => {                              // wall top at a piece end; a shared corner takes the higher one
    const c = CORN.get(ri + ':' + k + ':' + i + ':' + sd);
    if (!c || !c.tops) return top(RT[ri], i, sd);
    return Math.max(...c.tops.map(([r, j, s]) => top(RT[r], j, s)));
  };
  const isJ = (ri, i) => JS.has(ri + ':' + i);

  // ------------------------------------------------------------------ piece outlines
  // Outline of piece k at offset u (hw: the deck, wf: the corridor between the wall faces, wf + WALL: the wall backs) as
  // triangles of [x, z, y] (y = deck height without the asphalt). An ordinary piece is the quad between the cut lines at its
  // samples; a piece ending at a junction is a fan from the node over its other end (both ends: split in the middle).
  const TRIS = new Map();
  const segTris = (ri, k, u) => {
    const key = ri + ':' + k + ':' + u; let T = TRIS.get(key); if (T) return T;
    const R = RT[ri], a = k, b = k + 1, ja = isJ(ri, a), jb = isJ(ri, b);
    const Ka = [corner(ri, k, a, -1, u), corner(ri, k, a, 1, u)], Kb = [corner(ri, k, b, -1, u), corner(ri, k, b, 1, u)];
    if (!ja && !jb) T = [[Ka[0], Kb[0], Kb[1]], [Ka[0], Kb[1], Ka[1]]];
    else {
      let Fa = Ka, Fb = Kb;
      if (ja && jb) {                                            // a straight cut in the middle
        const mx = (R.X[a] + R.X[b]) / 2, mz = (R.Z[a] + R.Z[b]) / 2, L = Math.hypot(R.X[b] - R.X[a], R.Z[b] - R.Z[a]), nx = -(R.Z[b] - R.Z[a]) / L, nz = (R.X[b] - R.X[a]) / L, my = (R.Y[a] + R.Y[b]) / 2;
        Fa = Fb = [[mx - nx * u, mz - nz * u, my], [mx + nx * u, mz + nz * u, my]];
      }
      T = [];
      const fan = (J, K, F) => { const N = [J.x, J.z, J.y]; T.push([N, K[0], F[0]], [N, F[0], F[1]], [N, F[1], K[1]]); };
      if (ja) fan(JS.get(ri + ':' + a), Ka, jb ? Fa : Kb);
      if (jb) fan(JS.get(ri + ':' + b), Kb, ja ? Fb : Ka);
    }
    T = T.filter((t) => Math.abs(area2(t)) > 1e-6); T.forEach((t, m) => { t.id = ri + ':' + k + ':' + m; });
    TRIS.set(key, T); return T;
  };
  const SEG = [];                                                  // pieces with their bounding boxes (incl. the wall backs)
  RT.forEach((R, ri) => {
    for (let k = 0; k + 1 < R.n; k++) {
      if (R.SL[k + 1] - R.SL[k] < 0.05) continue;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const t of segTris(ri, k, R.wf + WALL)) for (const p of t) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      const L = R.SL[k + 1] - R.SL[k], ux = (R.X[k + 1] - R.X[k]) / L, uz = (R.Z[k + 1] - R.Z[k]) / L;
      SEG.push({ ri, k, x0, z0, x1, z1, ux, uz, line: [-uz, ux, R.X[k] * uz - R.Z[k] * ux] });   // line: signed distance from the centre line
    }
  });
  const SEGK = new Map(SEG.map((s) => [s.ri + ':' + s.k, s]));
  // the pieces another piece meets: not itself, not its neighbour in the record (they meet on their cut line) unless the
  // two meet at a junction node (their ends are cut by the junction rule there)
  const others = (ri, k) => {
    const s = SEGK.get(ri + ':' + k); if (!s) return [];
    return SEG.filter((c) => (c.ri !== ri || (c.k !== k && (Math.abs(c.k - k) > 1 || isJ(ri, Math.max(c.k, k))))) &&
      c.x0 < s.x1 && c.x1 > s.x0 && c.z0 < s.z1 && c.z1 > s.z0);
  };

  // ------------------------------------------------------------------ overlaps
  // Where two pieces overlap (the wedge of a fork, a hairpin, the outer corner of a sharp bend beside the way that goes on
  // straight) each point belongs to the piece whose centre line is nearer: a piece leaves out the part of its outline that
  // lies in another's outline, nearer that one's centre line, unless the other deck is more than half a metre higher or more
  // than 1.5 m lower there (another level: a body on this deck keeps it). Both decks then meet on the bisector of their centre
  // lines, nothing is drawn twice (no z-fighting), and the split is exact (cells left a staircase seam). Where the decks differ
  // in height on that line the higher one gets a riser down to the other. Same rule for the corridor (the tunnel ceiling and
  // the deck surfaces of the game).
  const PIECES = new Map();
  const pieces = (ri, k, u) => {
    const key = ri + ':' + k + ':' + u; let out = PIECES.get(key); if (out) return out;
    const s = SEGK.get(ri + ':' + k), R = RT[ri], du = u - R.hw;    // the same offset beyond the deck edge for the other pieces
    const os = others(ri, k); out = []; let cut = false;
    for (const T of segTris(ri, k, u)) {
      const pl = plane(T); let ps = [{ v: T.map((p) => [p[0], p[1]]), e: [null, null, null] }];
      const a0 = Math.abs(area2(T));
      for (const c of os) {
        const Rc = RT[c.ri], lo = s.line, lc = c.line;
        for (const Tc of segTris(c.ri, c.k, Rc.hw + du)) {
          const pc = plane(Tc), tag = { pc, up: 0 }, hp = triHP(Tc);
          const dy = [pc[0] - pl[0], pc[1] - pl[1], pc[2] - pl[2]];           // other minus own height
          const height = [[dy[0], dy[1], dy[2] - 0.5], [-dy[0], -dy[1], -dy[2] - 1.5]];
          for (const sg of [1, -1]) {                                    // |dist other| < |dist own|, as two convex parts
            const near = [[sg * (lc[0] - lo[0]), sg * (lc[1] - lo[1]), sg * (lc[2] - lo[2])], [-sg * (lc[0] + lo[0]), -sg * (lc[1] + lo[1]), -sg * (lc[2] + lo[2])]];
            const K = [...hp, ...near, ...height];
            const nps = []; for (const p of ps) for (const q of subtract(p, K, tag)) nps.push(q);
            ps = nps;
          }
        }
      }
      const a1 = ps.reduce((sum, p) => sum + Math.abs(area2(p.v)), 0); if (a0 - a1 > 1e-3) cut = true;
      for (const p of ps) if (Math.abs(area2(p.v)) > 1e-5) out.push({ v: p.v, e: p.e, pl });
    }
    out.cut = cut; PIECES.set(key, out); return out;
  };
  // the parts [t0, t1] of the line p0 -> p1 ([x, z]) that lie outside every one of the given outlines (lists of triangles);
  // y(t): height on the line, tested against each outline (only those within 1.5 m count). `same` (a Map, optional) keeps
  // that decision per triangle: the back line of a wall takes the face line's, so both end at the same piece.
  const outside = (p0, p1, y, sets, same) => {
    const cuts = [];
    for (const T of sets) for (const t of T) {
      let t0 = 0, t1 = 1; const hp = triHP(t);
      for (const [a, b, c] of hp) {
        const f0 = a * p0[0] + b * p0[1] + c, f1 = a * p1[0] + b * p1[1] + c;   // inside: f < 0
        if (f0 >= -1e-6 && f1 >= -1e-6) { t1 = -1; break; }
        if (f0 >= -1e-6) t0 = Math.max(t0, f0 / (f0 - f1)); else if (f1 >= -1e-6) t1 = Math.min(t1, f0 / (f0 - f1));
      }
      if (t1 - t0 < 1e-4) continue;
      const tm = (t0 + t1) / 2, pl = plane(t), yo = pl[0] * (p0[0] + (p1[0] - p0[0]) * tm) + pl[1] * (p0[1] + (p1[1] - p0[1]) * tm) + pl[2];
      const id = same && same.has(t.id) ? same.get(t.id) : Math.abs(yo - y(tm)) < 1.5;
      if (same && !same.has(t.id)) same.set(t.id, id);
      if (id) cuts.push([t0, t1]);
    }
    cuts.sort((p, q) => p[0] - q[0]);
    const keep = []; let at = 0;
    for (const [c0, c1] of cuts) { if (c0 > at + 1e-4) keep.push([at, c0]); at = Math.max(at, c1); }
    if (at < 1 - 1e-4) keep.push([at, 1]);
    return keep;
  };
  // a wall or kerb strip between an inner and an outer line, each clipped on its own: the kept parts in pairs (the two
  // lines of one strip are cut by the same pieces, so they have the same number of parts; if not, the inner line's parts)
  const pairs = (ki, ko, len) => {
    const big = (l) => l.filter(([a, b]) => (b - a) * len > 0.02);
    const i = big(ki), o = big(ko);
    return i.length === o.length ? i.map((p, m) => [p, o[m]]) : i.map((p) => [p, p]);
  };

  // ------------------------------------------------------------------ cuts and tunnels
  RT.forEach((R, ri) => {
    const { hw, wf, clear, n, X, Z, Y, YL, YR, ST, TX, TZ, SL, gi0, nway } = R;
    if (n < 2) return;
    const s0 = gi0 * 6;                                         // texture offset along the way (samples are at most 6 m apart)
    const UVh = (p) => [p[0] + ox, p[2] + oz];
    // wall ends where the way ends (the next way may have its walls at another offset): close the wall body. Not at a
    // junction node: the walls there end on the other arms' walls.
    for (const i of [0, n - 1]) {
      const gi = gi0 + i; if (!(gi === 0 || (nway && gi === nway - 1)) || ST[i] === 0 || isJ(ri, i)) continue;
      for (const sd of [-1, 1]) {
        const mc = Pt(R, i, sd * (wf + WALL / 2), 0); if (inOther(ri, Math.min(i, n - 2), mc[0], mc[2], Y[i])) continue;   // the way goes on in another piece's corridor
        const t = top(R, i, sd), A = Pt(R, i, sd * wf, Y[i] + LEDGE), B = Pt(R, i, sd * (wf + WALL), Y[i] + LEDGE), C = Pt(R, i, sd * (wf + WALL), t), D = Pt(R, i, sd * wf, t);
        g.quad('concrete', A, B, C, D, { double: true, color: CONC, uv: [[0, A[1]], [WALL, A[1]], [WALL, t], [0, t]] });
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const a = k, b = k + 1, covered = ST[a] === 2 && ST[b] === 2, gk = gi0 + k;
      if (covered && detail >= 2) continue;
      const L = SL[b] - SL[a]; if (L < 0.05) continue;
      const junction = isJ(ri, a) || isJ(ri, b);
      const PD = pieces(ri, k, hw), PC = pieces(ri, k, wf);
      // deck (asphalt): the quad as before, or the pieces left after the junction and overlap rules
      if (!junction && !PD.cut) { const A = Pt(R, a, -hw, Y[a] + DECK), B = Pt(R, b, -hw, Y[b] + DECK), C = Pt(R, b, hw, Y[b] + DECK), D = Pt(R, a, hw, Y[a] + DECK);
        face(g, 'asphalt', A, B, C, D, [0, 1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)]); }
      else drawPieces(g, PD, DECK, false, 'asphalt', null, UVh);
      const SA = SL[a] + s0, SB = SL[b] + s0;
      // service ledges (kerbs) at the deck's sides. Where they run into another piece: this one's kerb goes on to the other
      // deck's edge if it comes first in the tile, else it stops at the other piece's wall line (the two kerbs meet without
      // overlapping, and nothing is left open between them). The kerb's top is cut as an area, its face along the deck as a line.
      for (const sd of [-1, 1]) {
        const I0 = corner(ri, k, a, sd, hw), I1 = corner(ri, k, b, sd, hw), O0 = corner(ri, k, a, sd, wf), O1 = corner(ri, k, b, sd, wf);
        const set = others(ri, k).map((c) => segTris(c.ri, c.k, c.ri > ri || (c.ri === ri && c.k > k) ? RT[c.ri].hw : RT[c.ri].wf));
        const yI = (t) => I0[2] + (I1[2] - I0[2]) * t, tx = I1[0] - I0[0], tz = I1[1] - I0[1], tl = Math.hypot(tx, tz) || 1;
        const kept = [];
        for (const T of [[I0, I1, O1], [I0, O1, O0]]) {
          if (Math.abs(area2(T)) < 1e-6) continue;
          const pl = plane(T), tag = { pc: pl }; let ps = [{ v: T.map((p) => [p[0], p[1]]), e: [null, null, null] }];
          for (const Tc of set.flat()) {
            const pc = plane(Tc), cx = (Tc[0][0] + Tc[1][0] + Tc[2][0]) / 3, cz = (Tc[0][1] + Tc[1][1] + Tc[2][1]) / 3;
            if (Math.abs(pc[0] * cx + pc[1] * cz + pc[2] - (pl[0] * cx + pl[1] * cz + pl[2])) >= 1.5) continue;
            const K = triHP(Tc), nps = []; for (const p of ps) for (const q of subtract(p, K, tag)) nps.push(q); ps = nps;
          }
          for (const p of ps) if (Math.abs(area2(p.v)) > 1e-5) kept.push({ v: p.v, e: p.e, pl });
        }
        for (const p of kept) {
          const V = (q, d) => [q[0], p.pl[0] * q[0] + p.pl[1] * q[1] + p.pl[2] + d, q[1]], v = p.v;
          for (let i = 1; i + 1 < v.length; i++) { const A = V(v[0], LEDGE), B = V(v[i], LEDGE), C = V(v[i + 1], LEDGE); faceTri(g, 'concrete', A, B, C, [0, 1, 0], [UVh(A), UVh(B), UVh(C)], CONC); }
          let cx = 0, cz = 0; for (const q of v) { cx += q[0] / v.length; cz += q[1] / v.length; }
          for (let i = 0; i < v.length; i++) {                     // ends cut by another piece: the kerb's end face
            if (!p.e[i]) continue; const q0 = v[i], q1 = v[(i + 1) % v.length];
            face(g, 'concrete', V(q0, DECK), V(q1, DECK), V(q1, LEDGE), V(q0, LEDGE), [(q0[0] + q1[0]) / 2 - cx, 0, (q0[1] + q1[1]) / 2 - cz], [[0, 0], [WALL, 0], [WALL, LEDGE], [0, LEDGE]], CONC);
          }
        }
        const nrm = [sd * tz / tl, 0, -sd * tx / tl];
        for (const [f0, f1] of outside(I0, I1, yI, set)) {
          if ((f1 - f0) * tl < 0.02) continue;
          const at = (f, d) => [I0[0] + tx * f, yI(f) + d, I0[1] + tz * f], sa = SA + (SB - SA) * f0, sb = SA + (SB - SA) * f1;
          face(g, 'concrete', at(f0, DECK), at(f1, DECK), at(f1, LEDGE), at(f0, LEDGE), nrm, [[sa, 0], [sb, 0], [sb, LEDGE], [sa, LEDGE]], CONC);
        }
      }
      // walls: inner face (tiled in the tunnel, bare concrete in the cut); in the cut also the coping and the face above the
      // slab. A wall is left out where it would stand in another piece's corridor at about the same level (a fork, a
      // junction): its face line up to the other piece's wall face, its back line up to the other's wall back, so two walls
      // meeting at an angle close in a mitre (cut in 1 m steps before: a gap at the fork's nose, trees seen through it).
      for (const sd of [-1, 1]) {
        const W0 = corner(ri, k, a, sd, wf), W1 = corner(ri, k, b, sd, wf), O0 = corner(ri, k, a, sd, wf + WALL), O1 = corner(ri, k, b, sd, wf + WALL);
        const os = others(ri, k), yW = (t) => W0[2] + (W1[2] - W0[2]) * t, yO = (t) => O0[2] + (O1[2] - O0[2]) * t;
        const ta0 = covered ? W0[2] + clear : topAt(ri, k, a, sd), tb0 = covered ? W1[2] + clear : topAt(ri, k, b, sd);
        const tx = W1[0] - W0[0], tz = W1[1] - W0[1], tl = Math.hypot(tx, tz) || 1, inward = [-sd * -tz / tl, 0, -sd * tx / tl];
        const ysA = (sd < 0 ? YL[a] : YR[a]) - 0.2, ysB = (sd < 0 ? YL[b] : YR[b]) - 0.2;
        const same = new Map(), ki = outside(W0, W1, yW, os.map((c) => segTris(c.ri, c.k, RT[c.ri].wf)), same), ko = outside(O0, O1, yO, os.map((c) => segTris(c.ri, c.k, RT[c.ri].wf + WALL)), same);
        for (const [[f0, f1], [g0, g1]] of pairs(ki, ko, tl)) {
          const at = (P0, P1, f, y) => [P0[0] + (P1[0] - P0[0]) * f, y, P0[1] + (P1[1] - P0[1]) * f];
          const Tf = (f) => ta0 + (tb0 - ta0) * f, Yf = (f) => yW(f), sa = SA + (SB - SA) * f0, sb = SA + (SB - SA) * f1;
          const A = at(W0, W1, f0, Yf(f0) + LEDGE), B = at(W0, W1, f1, Yf(f1) + LEDGE), C = at(W0, W1, f1, Tf(f1)), D = at(W0, W1, f0, Tf(f0));
          face(g, 'concrete', A, B, C, D, inward, [[sa, A[1]], [sb, B[1]], [sb, C[1]], [sa, D[1]]], covered ? TILE_W : CONC);
          const E = at(O0, O1, g0, Tf(g0)), F = at(O0, O1, g1, Tf(g1));
          if (!covered) {
            face(g, 'concrete', D, C, F, E, [0, 1, 0], [UVh(D), UVh(C), UVh(F), UVh(E)], CONC);
            const ysa = ysA + (ysB - ysA) * g0, ysb = ysA + (ysB - ysA) * g1;
            if (E[1] > ysa + 0.25 || F[1] > ysb + 0.25) { const G2 = at(O0, O1, g0, Math.min(E[1], ysa)), H2 = at(O0, O1, g1, Math.min(F[1], ysb));
              face(g, 'concrete', G2, H2, F, E, [-inward[0], 0, -inward[2]], [[sa, G2[1]], [sb, H2[1]], [sb, F[1]], [sa, E[1]]], CONC); }
          }
          // ends cut by another piece: close the wall body (on a mitre the other wall's end is in the same place)
          for (const [f, g2, Pt0, Pt1] of [[f0, g0, A, D], [f1, g1, B, C]]) {
            if (f < 1e-3 || f > 1 - 1e-3) continue;
            const Q0 = at(O0, O1, g2, Pt0[1]), Q1 = at(O0, O1, g2, Pt1[1]);
            face(g, 'concrete', Pt0, Q0, Q1, Pt1, [f === f0 ? -tx : tx, 0, f === f0 ? -tz : tz], [[0, Pt0[1]], [WALL, Q0[1]], [WALL, Q1[1]], [0, Pt1[1]]], covered ? TILE_W : CONC);
          }
          wall(A[0], A[2], B[0], B[2], Math.min(Yf(f0), Yf(f1)) - 0.3, Math.max(Tf(f0), Tf(f1)));
        }
      }
      if (covered) {
        if (!junction && !PC.cut) { const A = Pt(R, a, -wf, Y[a] + clear), B = Pt(R, b, -wf, Y[b] + clear), C = Pt(R, b, wf, Y[b] + clear), D = Pt(R, a, wf, Y[a] + clear);
          face(g, 'concrete', A, B, C, D, [0, -1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)], CEIL); }
        else drawPieces(g, PC, clear, true, 'concrete', CEIL, UVh);
        if (detail < 2 && gk % 2 === 0) {                        // ceiling lamps over the lane edges, every other sample
          for (const sd of hw > 3 ? [-1, 1] : [0]) {
            const u = sd * hw * 0.5, p = Pt(R, a, u, Y[a] + clear), ang = Math.atan2(TZ[a], TX[a]), t = ctx.tagAt ? ctx.tagAt(p[0], p[2]) : null;
            g.push(M.mul(M.translate(p[0], p[1], p[2]), M.rotY(-ang)));
            g.box('steel', -0.6, -0.14, -0.13, 0.6, 0, 0.13, { color: [0.5, 0.5, 0.5] });
            if (t) g.remap = t.remap;
            g.box('lamp_room_lit', -0.55, -0.15, -0.1, 0.55, -0.14, 0.1, { only: 'y' });
            g.remap = null; g.pop();
            if (t && ctx.lights && gk % 6 === 0 && sd >= 0) ctx.lights.push(p[0], p[1] - 0.3, p[2], t.di, 0);
          }
        }
      }
      // gameplay: the ground over a covered piece is solid. A sloped surface just under the terrain over the corridor: a body
      // standing on the ground there stays on it even inside a building record above (a portal record, a building over the
      // tunnel, an underpass), which would otherwise hand it the deck below. It lies 0.08 m under every terrain sample (1 m
      // apart), so in the open floorAt keeps the terrain itself.
      if (P && covered && ctx.groundAt) {
        const Rr = wf + WALL, ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L, m = Math.max(2, Math.ceil(L));
        const A0 = Pt(R, a, 0, 0), B0 = Pt(R, b, 0, 0); let ga = 1e9, gb = 1e9;
        for (const u of [-Rr, -Rr / 2, 0, Rr / 2, Rr]) { const p = Pt(R, a, u, 0), q = Pt(R, b, u, 0); ga = Math.min(ga, ctx.groundAt(p[0], p[2])); gb = Math.min(gb, ctx.groundAt(q[0], q[2])); }
        let drop = 0;
        for (let i = 0; i <= m; i++) for (const u of [-Rr, -Rr / 2, 0, Rr / 2, Rr]) {
          const f = i / m, x = A0[0] + (B0[0] - A0[0]) * f - TZ[a] * u, z = A0[2] + (B0[2] - A0[2]) * f + TX[a] * u;
          drop = Math.max(drop, ga + (gb - ga) * f - ctx.groundAt(x, z));
        }
        ga -= drop + 0.08; gb -= drop + 0.08; let hz = Rr;
        // where the terrain dips under that (a building pad lower than the street) the roof top itself: the bake keeps the
        // ground over the corridor at least 0.05 m above it
        if (Math.min(ga - Y[a], gb - Y[b]) < clear + R.roof + 0.03) { ga = Y[a] + clear + R.roof + 0.03; gb = Y[b] + clear + R.roof + 0.03; hz = wf; }
        const k3 = (gb - ga) / L; P.ramps.push((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2, ux, uz, L / 2 + 0.3, hz, (ga + gb) / 2, ux * k3, uz * k3);
      }
      // gameplay: the deck as a sloped surface between the wall faces
      if (P && !junction && !PC.cut) {
        // The drawn deck quads meet on the lines through each sample square to its direction (T). The surfaces follow them:
        // strips across the way, each from the cut line at a to the one at b plus 0.1 m, so a bend leaves no gap on its outer
        // side (a gap under a covered tunnel would hand the body back to the terrain above) and on its inner side the strips
        // overlap little (one rectangle per piece reached up to a step above the deck there on steep, sharp bends).
        const ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L, nx = -uz, nz = ux;
        const cut = (i, u) => -u * (nx * TX[i] + nz * TZ[i]) / Math.max(0.2, ux * TX[i] + uz * TZ[i]);
        const ta = (u) => cut(a, u), tb = (u) => L + cut(b, u);
        const spread = Math.abs(ta(wf) - ta(-wf)) + Math.abs(tb(wf) - tb(-wf));
        const ns = Math.min(12, Math.max(1, Math.ceil(Math.abs(Y[b] - Y[a]) / L * spread / 0.08)));
        for (let si = 0; si < ns; si++) {
          const u0 = -wf + 2 * wf * si / ns, u1 = u0 + 2 * wf / ns, um = (u0 + u1) / 2;
          const t0 = Math.min(ta(u0), ta(u1)) - 0.1, t1 = Math.max(tb(u0), tb(u1)) + 0.1, k2 = (Y[b] - Y[a]) / Math.max(0.05, tb(um) - ta(um));
          const hz = (u1 - u0) / 2 + (ns > 1 ? 0.05 : 0), tm = (t0 + t1) / 2;
          P.ramps.push(X[a] + ux * tm + nx * um, Z[a] + uz * tm + nz * um, ux, uz, (t1 - t0) / 2, hz, Y[a] + k2 * (tm - ta(um)) + DECK, ux * k2, uz * k2);
        }
      } else if (P) {
        // at a junction or where pieces overlap: cells of about 0.5 x 0.6 m over the piece's corridor, each kept if any of its
        // corners or its centre lies in what is left of the corridor after the overlap rule (no holes along the split), sloped
        // like the drawn deck under its centre
        const ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L, nx = -uz, nz = ux;
        let t0 = 1e9, t1 = -1e9; for (const t of segTris(ri, k, wf)) for (const p of t) { const tt = (p[0] - X[a]) * ux + (p[1] - Z[a]) * uz; t0 = Math.min(t0, tt); t1 = Math.max(t1, tt); }
        const nt = Math.max(1, Math.ceil((t1 - t0) / 0.5)), nu = Math.max(1, Math.ceil(2 * wf / 0.6)), dt = (t1 - t0) / nt, dv = 2 * wf / nu;
        const W = (t, u) => [X[a] + ux * t + nx * u, Z[a] + uz * t + nz * u];
        for (let i = 0; i < nt; i++) for (let j = 0; j < nu; j++) {
          const tc = t0 + (i + 0.5) * dt, uc = -wf + (j + 0.5) * dv;
          const pts = [W(tc, uc), W(tc - dt / 2, uc - dv / 2), W(tc + dt / 2, uc - dv / 2), W(tc + dt / 2, uc + dv / 2), W(tc - dt / 2, uc + dv / 2)];
          const m = pts[0], hc = PC.find((p) => inConvex(p.v, m[0], m[1]));
          if (hc) { const pc = hc.pl; P.ramps.push(m[0], m[1], ux, uz, dt / 2 + 0.02, dv / 2 + 0.02, pc[0] * m[0] + pc[1] * m[1] + pc[2] + DECK, pc[0], pc[1]); continue; }
          // the centre lies past the split (or the edge): a flat top at the lowest of the corners inside. It only fills what
          // the neighbour does not cover; a sloped one extrapolated a twisted corner's plane up to 0.2 m above the deck there.
          let y = 1e9; for (const q of pts) { const h = PC.find((p) => inConvex(p.v, q[0], q[1])); if (h) y = Math.min(y, h.pl[0] * q[0] + h.pl[1] * q[1] + h.pl[2]); }
          if (y < 1e8) P.ramps.push(m[0], m[1], ux, uz, dt / 2 + 0.02, dv / 2 + 0.02, y + DECK, 0, 0);
        }
      }
    }
  });
  // ------------------------------------------------------------------ portals: headwall, terrain hole, building record
  for (const r of json.rh || []) {
    const [xd, zd, yc, ysc, uxm, uzm, wfdm, clcm, , own] = r, x = xd / 10, z = zd / 10, y = yc / 100, ys = ysc / 100, wf = wfdm / 10, clear = clcm / 100;
    const l = Math.hypot(uxm, uzm) || 1, ux = uxm / l, uz = uzm / l, hz = wf + WALL + 0.05;
    if (ctx.holes && detail < 2) ctx.holes.push(x + ox, z + oz, ux, uz, 3.1, hz);
    if (!own) continue;
    const ang = Math.atan2(uz, ux), y0 = y + clear, y1 = Math.max(y0 + 0.4, ys + PARAPET);
    g.push(M.mul(M.translate(x, 0, z), M.rotY(-ang)));
    g.box('concrete', -HEAD, y0, -hz, 0, y1, hz, { color: CONC });
    g.box('concrete', -HEAD - 0.15, y0 - 0.25, -wf, 0.02, y0, wf, { color: CEIL, only: 'yx' });    // lintel band
    g.pop();
    if (P) {
      const nx = -uz, nz = ux, cx = x - ux * HEAD / 2, cz = z - uz * HEAD / 2;
      wall(cx - nx * wf, cz - nz * wf, cx + nx * wf, cz + nz * wf, y0, y1);
      // 4.5 m over the cut, 3 m into the tunnel: as far as the 2 m terrain raster can lie within a step of the deck there
      // (a carved sample at the portal line, interpolated across one cell). Further in, the record would drop a body standing
      // on the ground over the tunnel onto the deck below.
      const nX = Math.ceil(6.2 / 1.5), nZ = Math.ceil(2 * hz / 1.5), back = nX * 0.75 - 3.0;
      P.buildings.push({ id: 'rtun' + Math.round((x + ox) * 10) + '_' + Math.round((z + oz) * 10), c: [x - ux * back, z - uz * back], u: [ux, uz], nx: nX, nz: nZ, mask: new Array(nX * nZ).fill(1),
        y0: y, base: y, top: ys, kind: 'TRANSPORT', struct: 'PUBLIC', levels: [[y, Math.max(0.5, ys - y)]] });
    }
  }
  // ------------------------------------------------------------------ slabs at ground level beside the cuts
  // The slab's hole is the trench (its edge on the wall faces), stored in decimetres: a ring point up to 0.12 m in front of a
  // wall face showed the slab's edge as a hairline across the wall. Such points go 3 cm behind the face.
  const behindWall = (x, z, y) => {
    for (const c of COR) {
      const dx = x - c.x0, dz = z - c.z0, al = dx * c.ux + dz * c.uz, d = -dx * c.uz + dz * c.ux;
      if (al < -0.3 || al > c.L + 0.3 || Math.abs(d) < c.wf - 0.12 || Math.abs(d) >= c.wf + 0.03 || y < c.y0 + c.sl * Math.max(0, Math.min(c.L, al))) continue;
      const e = Math.sign(d) * (c.wf + 0.03) - d; return [x - c.uz * e, z + c.ux * e];
    }
    return [x, z];
  };
  for (const rec of json.rs || []) {
    const flat = [], ys = [], holes = [];
    for (let ri = 0; ri < rec.length; ri++) { if (ri) holes.push(flat.length / 2); const ring = rec[ri]; for (let k = 0; k < ring.length; k += 3) { const p = behindWall(ring[k] / 10, ring[k + 1] / 10, ring[k + 2] / 100); flat.push(p[0], p[1]); ys.push(ring[k + 2] / 100); } }
    const tris = ctx.earcut(flat, holes.length ? holes : null, 2);
    const V = (i) => [flat[i * 2], ys[i], flat[i * 2 + 1]];
    for (let k = 0; k < tris.length; k += 3) {
      const A = V(tris[k]), B = V(tris[k + 1]), C = V(tris[k + 2]);
      const cr = (B[0] - A[0]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[0] - A[0]);
      const q = cr > 0 ? [A, C, B] : [A, B, C];
      g.tri('pavers', q[0], q[1], q[2], { uv: q.map((p) => [p[0] + ox, p[2] + oz]) });
    }
    if (detail >= 2) continue;
    // a short skirt round every ring, except where the ring's edge runs inside a trench wall: the slab's hole is the trench,
    // so on straight runs that edge lies in the plane of the wall's inner face and the skirt z-fought with it (a dashed seam
    // about a metre under the wall top); the wall hides that edge anyway
    const inWall = (p) => COR.some((c) => { const dx = p[0] - c.x0, dz = p[2] - c.z0, al = dx * c.ux + dz * c.uz, d = Math.abs(-dx * c.uz + dz * c.ux);
      return al > -0.3 && al < c.L + 0.3 && d > c.wf - 0.12 && d < c.wf + WALL + 0.05 && p[1] > c.y0 + c.sl * Math.max(0, Math.min(c.L, al)); });
    let start = 0;
    for (let ri = 0; ri < rec.length; ri++) {
      const m = rec[ri].length / 3;
      for (let i = 0; i < m; i++) {
        const A = V(start + i), B = V(start + (i + 1) % m);
        if (inWall(A) && inWall(B) && inWall([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2])) continue;
        g.quad('concrete', A, B, [B[0], B[1] - 0.5, B[2]], [A[0], A[1] - 0.5, A[2]], { double: true, color: CONC });
      }
      start += m;
    }
  }
  if (P) for (const f of json.rf || []) P.ramps.push(f[0] / 10, f[1] / 10, f[2] / 1000, f[3] / 1000, f[4] / 10, f[5] / 10, f[6] / 100, f[7] / 1000, f[8] / 1000);
}
