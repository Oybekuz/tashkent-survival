// Road tunnels and their open-cut ramps, drawn from the tile records of stage 3b (tools/world/s3b_streets.py):
//   rt  depressed parts of a way: [cls, hw_dm, wall_dm, clear_cm, roof_cm, first sample index, [x, z, y, yl, yr, state, tx, tz] * n, samples in way]
//       state 0 at grade, 1 open cut, 2 covered; yl / yr = slab top beside the left / right wall; t = direction x1000
//   rh  portals: [x, z, y, ys, ux, uz, wall_dm, clear_cm, roof_cm, own]   (u x1000 points from the open cut into the tunnel)
//   rs  pavement slabs beside the open cuts: [[x, z, y, ...] outer, [hole] ...]
//   rf  walkable strips on those slabs: [cx, cz, ux, uz, hx_dm, hz_dm, y_cm, gx, gz]
// Horizontal positions are tile-local decimetres, heights centimetres. The terrain over an open cut is carved by the bake
// (tools/world/bake_terrain.py); the slope it leaves at the edges is hidden under the slabs and, at a portal, by a terrain hole.
//
// buildRoadTunnels(json, ctx): ctx = { g, detail, ox, oz, phys (tilebuild phys or null), holes (world rectangles), lights, tagAt }
// Geometry goes into ctx.g in tile-local metres. Gameplay: the deck as sloped surfaces, the walls and parapets as wall segments,
// the slabs as surfaces, and over each portal a 'TRANSPORT' building record so floorAt prefers the deck to the carved terrain.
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

export function buildRoadTunnels(json, ctx) {
  const { g, detail, ox = 0, oz = 0 } = ctx, P = ctx.phys;
  const wall = (x0, z0, x1, z1, y0, y1) => { if (P) { P.segs.push(x0, z0, x1, z1, y0, y1, 0); P.segIds.push(''); } };
  // ------------------------------------------------------------------ cuts and tunnels
  for (const r of json.rt || []) {
    const [, hwdm, wfdm, clcm, , gi0, pts, nway] = r, hw = hwdm / 10, wf = wfdm / 10, clear = clcm / 100, n = pts.length / 8;
    if (n < 2) continue;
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
        face(g, 'asphalt', A, B, C, D, [0, 1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)]); }
      for (const sd of [-1, 1]) {
        const u0 = sd * hw, u1 = sd * wf, yt = (i) => Y[i] + LEDGE;
        const A = Pt(a, u0, yt(a)), B = Pt(b, u0, yt(b)), C = Pt(b, u1, yt(b)), D = Pt(a, u1, yt(a));
        face(g, 'concrete', A, B, C, D, [0, 1, 0], [UVh(A), UVh(B), UVh(C), UVh(D)], CONC);
        const E = Pt(a, u0, Y[a] + DECK), F = Pt(b, u0, Y[b] + DECK), nrm = [TZ[a] * sd, 0, -TX[a] * sd];
        face(g, 'concrete', E, F, B, A, nrm, [[SL[a] + s0, 0], [SL[b] + s0, 0], [SL[b] + s0, LEDGE], [SL[a] + s0, LEDGE]], CONC);
      }
      // walls: inner face (tiled in the tunnel, bare concrete in the cut); in the cut also the coping and the face above the slab
      for (const sd of [-1, 1]) {
        const u = sd * wf, ta = covered ? Y[a] + clear : top(a, sd), tb = covered ? Y[b] + clear : top(b, sd), yb = (i) => Y[i] + LEDGE;
        const A = Pt(a, u, yb(a)), B = Pt(b, u, yb(b)), C = Pt(b, u, tb), D = Pt(a, u, ta), inward = [TZ[a] * sd, 0, -TX[a] * sd];
        const uv = [[SL[a] + s0, yb(a)], [SL[b] + s0, yb(b)], [SL[b] + s0, tb], [SL[a] + s0, ta]];
        face(g, 'concrete', A, B, C, D, inward, uv, covered ? TILE_W : CONC);
        if (!covered) {
          const uo = sd * (wf + WALL), E = Pt(a, uo, ta), F = Pt(b, uo, tb);
          face(g, 'concrete', D, C, F, E, [0, 1, 0], [UVh(D), UVh(C), UVh(F), UVh(E)], CONC);
          const ysa = (sd < 0 ? YL[a] : YR[a]) - 0.2, ysb = (sd < 0 ? YL[b] : YR[b]) - 0.2;
          if (ta > ysa + 0.25 || tb > ysb + 0.25) { const G2 = Pt(a, uo, Math.min(ta, ysa)), H2 = Pt(b, uo, Math.min(tb, ysb));
            face(g, 'concrete', G2, H2, F, E, [-inward[0], 0, -inward[2]], [[SL[a] + s0, G2[1]], [SL[b] + s0, H2[1]], [SL[b] + s0, tb], [SL[a] + s0, ta]], CONC); }
        }
        wall(A[0], A[2], B[0], B[2], Math.min(Y[a], Y[b]) - 0.3, Math.max(ta, tb));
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
      // gameplay: the deck as a sloped surface between the wall faces
      if (P) {
        // rectangles overlap at bends (a gap under a covered tunnel would hand the body back to the terrain above)
        const ux = (X[b] - X[a]) / L, uz = (Z[b] - Z[a]) / L, k2 = (Y[b] - Y[a]) / L;
        const bend = Math.max(Math.abs(ux * TZ[a] - uz * TX[a]), Math.abs(ux * TZ[b] - uz * TX[b]));      // sine of the turn at either end
        P.ramps.push((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2, ux, uz, L / 2 + 0.3 + wf * Math.min(1, bend * 1.2), wf, (Y[a] + Y[b]) / 2 + DECK, ux * k2, uz * k2);
      }
    }
  }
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
      const nX = Math.ceil(6.2 / 1.5), nZ = Math.ceil(2 * hz / 1.5);
      P.buildings.push({ id: 'rtun' + Math.round((x + ox) * 10) + '_' + Math.round((z + oz) * 10), c: [x, z], u: [ux, uz], nx: nX, nz: nZ, mask: new Array(nX * nZ).fill(1),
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
