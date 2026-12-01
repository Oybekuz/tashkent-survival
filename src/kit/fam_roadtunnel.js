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
  // corridors (deck between the wall faces) of every depressed piece in the tile. Where a wall or ledge of one piece runs
  // inside another piece's corridor at about the same level (a fork, a junction, the inside of a sharp bend), that part is
  // left out: it would stand across the other way's lanes.
  const COR = [];
  (json.rt || []).forEach((r, ri) => {
    const p = r[6], wfc = r[2] / 10;
    for (let k = 0; k + 1 < p.length / 8; k++) {
      const x0 = p[k * 8] / 10, z0 = p[k * 8 + 1] / 10, dx = p[k * 8 + 8] / 10 - x0, dz = p[k * 8 + 9] / 10 - z0, L = Math.hypot(dx, dz);
      if (L > 0.05) COR.push({ ri, k, x0, z0, ux: dx / L, uz: dz / L, L, wf: wfc, y0: p[k * 8 + 2] / 100, sl: (p[k * 8 + 10] - p[k * 8 + 2]) / 100 / L });
    }
  });
  const inOther = (ri, k, x, z, y) => COR.some((c) => {
    if (c.ri === ri && c.k === k) return false;
    const dx = x - c.x0, dz = z - c.z0, al = dx * c.ux + dz * c.uz;
    return al > 0 && al < c.L && Math.abs(-dx * c.uz + dz * c.ux) < c.wf - 0.1 && Math.abs(c.y0 + c.sl * al - y) < 1.5;
  });
  // kept parts [f0, f1] of the line p0 -> p1 (deck heights y0 -> y1), tested in pieces of about 1 m
  const keep = (ri, k, p0, p1, y0, y1) => {
    const m = Math.max(1, Math.round(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]))), out = [];
    for (let i = 0; i < m; i++) {
      const f = (i + 0.5) / m; if (inOther(ri, k, p0[0] + (p1[0] - p0[0]) * f, p0[2] + (p1[2] - p0[2]) * f, y0 + (y1 - y0) * f)) continue;
      if (out.length && out[out.length - 1][1] === i / m) out[out.length - 1][1] = (i + 1) / m; else out.push([i / m, (i + 1) / m]);
    }
    return out;
  };
  // decks that overlap where two pieces meet (a junction, the outer corner of a sharp bend beside the way that goes on
  // straight): the drawn decks and their surfaces lay on top of each other, and where the other piece's deck was higher (by
  // up to a step) a body in this piece's lanes stood on it. A part of a deck (centre x, z at deck height y) is left out when
  // it lies inside another piece's corridor, nearer that piece's centre line than its own, and above that piece's deck
  // (that deck, lower, would otherwise be hidden). Pieces next to each other in one record meet on their cut lines already.
  const segD = (c, x, z) => { const dx = x - c.x0, dz = z - c.z0, al = Math.max(0, Math.min(c.L, dx * c.ux + dz * c.uz)); return Math.hypot(dx - c.ux * al, dz - c.uz * al); };
  const CORK = new Map(COR.map((c) => [c.ri + ':' + c.k, c]));
  const underOther = (ri, k, x, z, y, cs) => {
    const own = CORK.get(ri + ':' + k); if (!own) return false;
    const d0 = segD(own, x, z);
    return COR.some((c) => {
      if (c.ri === ri && Math.abs(c.k - k) <= 1) return false;
      const inC = (px, pz) => { const dx = px - c.x0, dz = pz - c.z0, al = dx * c.ux + dz * c.uz; return al > 0 && al < c.L && Math.abs(-dx * c.uz + dz * c.ux) < c.wf - 0.1; };
      if (!cs.every(([px, pz]) => inC(px, pz))) return false;
      const al = (x - c.x0) * c.ux + (z - c.z0) * c.uz, yc = c.y0 + c.sl * al;
      return segD(c, x, z) < d0 && y > yc + DECK + 0.05 && y < yc + 1.5;
    });
  };
  const hasUnder = (ri, k, A, B, C, D) => {            // any part of the deck quad A B C D (corners, deck heights) affected
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const p = bil(A, B, C, D, (i + 0.5) / 4, (j + 0.5) / 4); if (underOther(ri, k, p[0], p[2], p[1], [[p[0], p[2]]])) return true;
    }
    return false;
  };
  const bil = (A, B, C, D, f, v) => { const p = lerp(A, B, f), q = lerp(D, C, f); return lerp(p, q, v); };   // f along A->B, v across A->D
  const lerp = (A, B, f) => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f];
  // ------------------------------------------------------------------ cuts and tunnels
  (json.rt || []).forEach((r, ri) => {
    const [, hwdm, wfdm, clcm, rfcm, gi0, pts, nway] = r, hw = hwdm / 10, wf = wfdm / 10, clear = clcm / 100, roof = rfcm / 100, n = pts.length / 8;
    if (n < 2) return;
    const X = [], Z = [], Y = [], YL = [], YR = [], ST = [], TX = [], TZ = [], SL = [0];
    for (let i = 0; i < n; i++) {
      const o = i * 8; X.push(pts[o] / 10); Z.push(pts[o + 1] / 10); Y.push(pts[o + 2] / 100); YL.push(pts[o + 3] / 100); YR.push(pts[o + 4] / 100); ST.push(pts[o + 5]);
      const l = Math.hypot(pts[o + 6], pts[o + 7]) || 1; TX.push(pts[o + 6] / l); TZ.push(pts[o + 7] / l);
      if (i) SL.push(SL[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]));
    }
    const s0 = gi0 * 6;                                         // texture offset along the way (samples are at most 6 m apart)
    const Pt = (i, u, y) => [X[i] - TZ[i] * u, y, Z[i] + TX[i] * u];
    const UVh = (p) => [p[0] + ox, p[2] + oz];
    const top = (i, sd) => {                                     // top of the wall on side sd (-1 left, +1 right) at sample i
      if (ST[i] === 2) return Y[i] + clear;
      const ys = sd < 0 ? YL[i] : YR[i], drop = Math.max(0, ys - 0.12 - Y[i]);
      return Math.max(Y[i] + 0.25, ys + Math.min(PARAPET, drop));
    };
    // wall ends where the way ends (the next way may have its walls at another offset): close the wall body
    for (const [i, dir] of [[0, -1], [n - 1, 1]]) {
      const gi = gi0 + i; if (!(gi === 0 || (nway && gi === nway - 1)) || ST[i] === 0) continue;
      for (const sd of [-1, 1]) {
        const mc = Pt(i, sd * (wf + WALL / 2), 0); if (inOther(ri, Math.min(i, n - 2), mc[0], mc[2], Y[i])) continue;   // the way goes on in another piece's corridor
        const t = top(i, sd), A = Pt(i, sd * wf, Y[i] + LEDGE), B = Pt(i, sd * (wf + WALL), Y[i] + LEDGE), C = Pt(i, sd * (wf + WALL), t), D = Pt(i, sd * wf, t);
        g.quad('concrete', A, B, C, D, { double: true, color: CONC, uv: [[0, A[1]], [WALL, A[1]], [WALL, t], [0, t]] });
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const a = k, b = k + 1, covered = ST[a] === 2 && ST[b] === 2, gk = gi0 + k;
      if (covered && detail >= 2) continue;
      const L = SL[b] - SL[a]; if (L < 0.05) continue;
      // deck (asphalt) and the service ledges at its sides
      { const A = Pt(a, -hw, Y[a] + DECK), B = Pt(b, -hw, Y[b] + DECK), C = Pt(b, hw, Y[b] + DECK), D = Pt(a, hw, Y[a] + DECK);
        if (!hasUnder(ri, k, A, B, C, D)) face(g, 'asphalt', A, B, C, D, [0, 1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)]);
        else {                                                   // in cells of about 0.5 x 0.6 m, without those over another deck
          const nf = Math.max(1, Math.ceil(L / 0.5)), nv = Math.max(1, Math.ceil(2 * hw / 0.6));
          for (let j = 0; j < nv; j++) {
            let i0 = -1;
            for (let i = 0; i <= nf; i++) {
              let drop = i === nf;
              if (!drop) {
                const m = bil(A, B, C, D, (i + 0.5) / nf, (j + 0.5) / nv), cs = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([p, q]) => { const r = bil(A, B, C, D, p / nf, q / nv); return [r[0], r[2]]; });
                drop = underOther(ri, k, m[0], m[2], m[1], cs);
              }
              if (!drop && i0 < 0) i0 = i;
              if (drop && i0 >= 0) {
                const qa = bil(A, B, C, D, i0 / nf, j / nv), qb = bil(A, B, C, D, i / nf, j / nv), qc = bil(A, B, C, D, i / nf, (j + 1) / nv), qd = bil(A, B, C, D, i0 / nf, (j + 1) / nv);
                face(g, 'asphalt', qa, qb, qc, qd, [0, 1, 0], [UVh(qa), UVh(qb), UVh(qc), UVh(qd)]); i0 = -1;
              }
            }
          }
        } }
      const yA = Y[a], yB = Y[b], SA = SL[a] + s0, SB = SL[b] + s0;
      for (const sd of [-1, 1]) {
        const u0 = sd * hw, u1 = sd * wf, nrm = [TZ[a] * sd, 0, -TX[a] * sd];
        const A0 = Pt(a, u0, yA + LEDGE), B0 = Pt(b, u0, yB + LEDGE), C0 = Pt(b, u1, yB + LEDGE), D0 = Pt(a, u1, yA + LEDGE);
        for (const [f0, f1] of keep(ri, k, Pt(a, (u0 + u1) / 2, 0), Pt(b, (u0 + u1) / 2, 0), yA, yB)) {
          const A = lerp(A0, B0, f0), B = lerp(A0, B0, f1), C = lerp(D0, C0, f1), D = lerp(D0, C0, f0), sa = SA + (SB - SA) * f0, sb = SA + (SB - SA) * f1;
          face(g, 'concrete', A, B, C, D, [0, 1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)], CONC);
          const E = [A[0], A[1] - LEDGE + DECK, A[2]], F = [B[0], B[1] - LEDGE + DECK, B[2]];
          face(g, 'concrete', E, F, B, A, nrm, [[sa, 0], [sb, 0], [sb, LEDGE], [sa, LEDGE]], CONC);
        }
      }
      // walls: inner face (tiled in the tunnel, bare concrete in the cut); in the cut also the coping and the face above the slab
      for (const sd of [-1, 1]) {
        const u = sd * wf, ta0 = covered ? Y[a] + clear : top(a, sd), tb0 = covered ? Y[b] + clear : top(b, sd), inward = [TZ[a] * sd, 0, -TX[a] * sd];
        const W0 = Pt(a, u, 0), W1 = Pt(b, u, 0), O0 = Pt(a, sd * (wf + WALL), 0), O1 = Pt(b, sd * (wf + WALL), 0);
        const ysA = (sd < 0 ? YL[a] : YR[a]) - 0.2, ysB = (sd < 0 ? YL[b] : YR[b]) - 0.2;
        for (const [f0, f1] of keep(ri, k, W0, W1, yA, yB)) {
          const at = (P0, P1, f, y) => { const q = lerp(P0, P1, f); q[1] = y; return q; }, Yf = (f) => yA + (yB - yA) * f;
          const ta = ta0 + (tb0 - ta0) * f0, tb = ta0 + (tb0 - ta0) * f1, sa = SA + (SB - SA) * f0, sb = SA + (SB - SA) * f1;
          const A = at(W0, W1, f0, Yf(f0) + LEDGE), B = at(W0, W1, f1, Yf(f1) + LEDGE), C = at(W0, W1, f1, tb), D = at(W0, W1, f0, ta);
          face(g, 'concrete', A, B, C, D, inward, [[sa, A[1]], [sb, B[1]], [sb, tb], [sa, ta]], covered ? TILE_W : CONC);
          if (!covered) {
            const E = at(O0, O1, f0, ta), F = at(O0, O1, f1, tb);
            face(g, 'concrete', D, C, F, E, [0, 1, 0], [UVh(D), UVh(C), UVh(F), UVh(E)], CONC);
            const ysa = ysA + (ysB - ysA) * f0, ysb = ysA + (ysB - ysA) * f1;
            if (ta > ysa + 0.25 || tb > ysb + 0.25) { const G2 = at(O0, O1, f0, Math.min(ta, ysa)), H2 = at(O0, O1, f1, Math.min(tb, ysb));
              face(g, 'concrete', G2, H2, F, E, [-inward[0], 0, -inward[2]], [[sa, G2[1]], [sb, H2[1]], [sb, tb], [sa, ta]], CONC); }
          }
          wall(A[0], A[2], B[0], B[2], Math.min(Yf(f0), Yf(f1)) - 0.3, Math.max(ta, tb));
        }
      }
      if (covered) {
        const A = Pt(a, -wf, Y[a] + clear), B = Pt(b, -wf, Y[b] + clear), C = Pt(b, wf, Y[b] + clear), D = Pt(a, wf, Y[a] + clear);
        face(g, 'concrete', A, B, C, D, [0, -1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)], CEIL);
        if (detail < 2 && gk % 2 === 0) {                        // ceiling lamps over the lane edges, every other sample
          for (const sd of hw > 3 ? [-1, 1] : [0]) {
            const u = sd * hw * 0.5, p = Pt(a, u, Y[a] + clear), ang = Math.atan2(TZ[a], TX[a]), t = ctx.tagAt ? ctx.tagAt(p[0], p[2]) : null;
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
        const R = wf + WALL, ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L, m = Math.max(2, Math.ceil(L));
        const A0 = Pt(a, 0, 0), B0 = Pt(b, 0, 0); let ga = 1e9, gb = 1e9;
        for (const u of [-R, -R / 2, 0, R / 2, R]) { const p = Pt(a, u, 0), q = Pt(b, u, 0); ga = Math.min(ga, ctx.groundAt(p[0], p[2])); gb = Math.min(gb, ctx.groundAt(q[0], q[2])); }
        let drop = 0;
        for (let i = 0; i <= m; i++) for (const u of [-R, -R / 2, 0, R / 2, R]) {
          const f = i / m, x = A0[0] + (B0[0] - A0[0]) * f - TZ[a] * u, z = A0[2] + (B0[2] - A0[2]) * f + TX[a] * u;
          drop = Math.max(drop, ga + (gb - ga) * f - ctx.groundAt(x, z));
        }
        ga -= drop + 0.08; gb -= drop + 0.08; let hz = R;
        // where the terrain dips under that (a building pad lower than the street) the roof top itself: the bake keeps the
        // ground over the corridor at least 0.05 m above it
        if (Math.min(ga - Y[a], gb - Y[b]) < clear + roof + 0.03) { ga = Y[a] + clear + roof + 0.03; gb = Y[b] + clear + roof + 0.03; hz = wf; }
        const k3 = (gb - ga) / L; P.ramps.push((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2, ux, uz, L / 2 + 0.3, hz, (ga + gb) / 2, ux * k3, uz * k3);
      }
      // gameplay: the deck as a sloped surface between the wall faces
      if (P) {
        // The drawn deck quads meet on the lines through each sample square to its direction (T). The surfaces follow them:
        // strips across the way, each from the cut line at a to the one at b plus 0.1 m, so a bend leaves no gap on its outer
        // side (a gap under a covered tunnel would hand the body back to the terrain above) and on its inner side the strips
        // overlap little (one rectangle per piece reached up to a step above the deck there on steep, sharp bends).
        const ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L, nx = -uz, nz = ux;
        const cut = (i, u) => -u * (nx * TX[i] + nz * TZ[i]) / Math.max(0.2, ux * TX[i] + uz * TZ[i]);
        const ta = (u) => cut(a, u), tb = (u) => L + cut(b, u);
        const spread = Math.abs(ta(wf) - ta(-wf)) + Math.abs(tb(wf) - tb(-wf));
        // where the deck lies over another piece's (see underOther) the strips are cut in cells of about 0.6 x 0.5 m, and
        // the cells over the other deck are left out
        const clipD = hasUnder(ri, k, Pt(a, -wf, Y[a] + DECK), Pt(b, -wf, Y[b] + DECK), Pt(b, wf, Y[b] + DECK), Pt(a, wf, Y[a] + DECK));
        let ns = Math.min(12, Math.max(1, Math.ceil(Math.abs(Y[b] - Y[a]) / L * spread / 0.08)));
        if (clipD) ns = Math.max(ns, Math.ceil(2 * wf / 0.6));
        for (let si = 0; si < ns; si++) {
          const u0 = -wf + 2 * wf * si / ns, u1 = u0 + 2 * wf / ns, um = (u0 + u1) / 2;
          const t0 = Math.min(ta(u0), ta(u1)) - 0.1, t1 = Math.max(tb(u0), tb(u1)) + 0.1, k2 = (Y[b] - Y[a]) / Math.max(0.05, tb(um) - ta(um));
          const hz = (u1 - u0) / 2 + (ns > 1 ? 0.05 : 0), yAt = (t) => Y[a] + k2 * (t - ta(um)) + DECK;
          const push = (r0, r1) => { const tm = (r0 + r1) / 2; P.ramps.push(X[a] + ux * tm + nx * um, Z[a] + uz * tm + nz * um, ux, uz, (r1 - r0) / 2, hz, yAt(tm), ux * k2, uz * k2); };
          if (!clipD) { push(t0, t1); continue; }
          const nc = Math.max(1, Math.ceil((t1 - t0) / 0.5)), dt = (t1 - t0) / nc; let c0 = -1;
          for (let ci = 0; ci <= nc; ci++) {
            let drop = ci === nc;
            if (!drop) {
              const tc = t0 + (ci + 0.5) * dt, P2 = (t, u) => [X[a] + ux * t + nx * u, Z[a] + uz * t + nz * u], m = P2(tc, um);
              drop = underOther(ri, k, m[0], m[1], yAt(tc), [P2(tc - dt / 2, u0), P2(tc + dt / 2, u0), P2(tc + dt / 2, u1), P2(tc - dt / 2, u1)]);
            }
            if (!drop && c0 < 0) c0 = ci;
            if (drop && c0 >= 0) { push(t0 + c0 * dt, t0 + ci * dt); c0 = -1; }
          }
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
  for (const rec of json.rs || []) {
    const flat = [], ys = [], holes = [];
    for (let ri = 0; ri < rec.length; ri++) { if (ri) holes.push(flat.length / 2); const ring = rec[ri]; for (let k = 0; k < ring.length; k += 3) { flat.push(ring[k] / 10, ring[k + 1] / 10); ys.push(ring[k + 2] / 100); } }
    const tris = ctx.earcut(flat, holes.length ? holes : null, 2);
    const V = (i) => [flat[i * 2], ys[i], flat[i * 2 + 1]];
    for (let k = 0; k < tris.length; k += 3) {
      const A = V(tris[k]), B = V(tris[k + 1]), C = V(tris[k + 2]);
      const cr = (B[0] - A[0]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[0] - A[0]);
      const q = cr > 0 ? [A, C, B] : [A, B, C];
      g.tri('pavers', q[0], q[1], q[2], { uv: q.map((p) => [p[0] + ox, p[2] + oz]) });
    }
    if (detail >= 2) continue;
    let start = 0;                                               // a short skirt round every ring
    for (let ri = 0; ri < rec.length; ri++) {
      const m = rec[ri].length / 3;
      for (let i = 0; i < m; i++) { const A = V(start + i), B = V(start + (i + 1) % m); g.quad('concrete', A, B, [B[0], B[1] - 0.5, B[2]], [A[0], A[1] - 0.5, A[2]], { double: true, color: CONC }); }
      start += m;
    }
  }
  if (P) for (const f of json.rf || []) P.ramps.push(f[0] / 10, f[1] / 10, f[2] / 1000, f[3] / 1000, f[4] / 10, f[5] / 10, f[6] / 100, f[7] / 1000, f[8] / 1000);
}
