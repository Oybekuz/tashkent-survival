// Trees and shrubs of Tashkent. Instanced parts, origin at the base of the trunk on the ground, three detail levels:
//   lod 0 (to ~60 m)    branching wood + leaf cards
//   lod 1 (to ~250 m)   trunk and main limbs + a blanket of fewer, larger cards over the same crown outline
//   lod 2 (beyond)      trunk prism + three crossed quads
// Leaf cards are quads on material `leaves` (a 2 x 2 atlas of sprays). Their vertex normal is a soft shading normal that points
// outward and upward from the crown centre and their vertex colour is species tint x exposure (inner and lower cards darker),
// so a crown shades as one rounded mass instead of as a pile of flat quads.
// meta: size, collide [trunk radius], crown [radius, base height, top height], species, whitewash.
import { def } from './index.js';
import { RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';

// Opaque foliage skin for clipped and dense plants (thuja, juniper, box hedge): a fine leafy scan tinted green by vertex colour.
defMaterial('tree_dense', { tex: 'leafy_grass', tile: [0.6, 0.6], color: [0.2, 0.4, 0.17], double: true });

const TAU = Math.PI * 2, WHITE = [1, 1, 1];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mixf = (a, b, t) => a + (b - a) * t;
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = (a) => Math.hypot(a[0], a[1], a[2]), vnorm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const vlerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const ctint = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

// Atlas rectangles [u0, v0, u1, v1]: one spray, two sprays side by side (2 : 1 card), two sprays stacked (1 : 2 card).
const E = 0.004;
const CELL = [[E, 0.5 + E, 0.5 - E, 1 - E], [0.5 + E, 0.5 + E, 1 - E, 1 - E], [E, E, 0.5 - E, 0.5 - E]];
const WIDE = [[E, 0.5 + E, 1 - E, 1 - E], [0.5 + E, 0.5 + E, 1.5 - E, 1 - E]];
const TALL = [E, E, 0.5 - E, 1 - E];
const SOLID = [[0.665, 0.222], [0.705, 0.222], [0.685, 0.256]];          // plain patch inside the single leaf: grass blades, petals
const LIME = [2, 2, 1.95], LIME_LOW = [1.7, 1.6, 1.4];                   // whitewash (vertex colours saturate at 2)

// ------------------------------------------------------------------------------------------------ geometry helpers
// Tube along a polyline with smooth normals. o.col: colour or (ring, k) => colour; o.lobe(ring, angle): radius factor;
// o.axial(ring, k): shift along the axis (uneven edges); o.cap: colour of a flat end cap.
// o.ref: the first ring's reference direction (to continue another tube's rings without a twist); returns the last ring's.
function tube(g, mat, pts, radii, seg, o = {}) {
  const buf = g._buf(mat), n = pts.length, rows = []; let ref = o.ref || [1, 0, 0.2], v = o.v0 || 0, T, N, B;
  let ra = 0; for (const r of radii) ra += r / n; const wrap = Math.max(1, Math.round(TAU * ra / buf.tile[0])) * buf.tile[0];
  for (let i = 0; i < n; i++) {
    T = vnorm(vsub(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)]));
    N = vsub(ref, vmul(T, vdot(ref, T))); if (vlen(N) < 0.05) N = vcross(T, [0, 1, 0.1]); N = vnorm(N); B = vcross(T, N); ref = N;
    if (i) v += vlen(vsub(pts[i], pts[i - 1]));
    const row = [];
    for (let k = 0; k <= seg; k++) {
      const kk = k % seg, a = kk / seg * TAU, c = Math.cos(a), s = Math.sin(a), d = [N[0] * c + B[0] * s, N[1] * c + B[1] * s, N[2] * c + B[2] * s];
      const r = radii[i] * (o.lobe ? o.lobe(i, a) : 1), ax = o.axial ? o.axial(i, kk) : 0, col = typeof o.col === 'function' ? o.col(i, kk) : o.col || WHITE;
      row.push(g._v(buf, pts[i][0] + d[0] * r + T[0] * ax, pts[i][1] + d[1] * r + T[1] * ax, pts[i][2] + d[2] * r + T[2] * ax, d[0], d[1], d[2], k / seg * wrap, v + ax, col));
    }
    rows.push(row);
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k], d = rows[i + 1][k + 1]; g._tri(buf, a, b, c); g._tri(buf, b, d, c); }
  if (o.cap) disc(g, o.capMat || mat, pts[n - 1], T, N, radii[n - 1], seg, o.cap);
  return N;
}
// Flat disc (sawn or broken end), facing along t.
function disc(g, mat, c, t, nrm, r, seg, col, lobe) {
  const buf = g._buf(mat), b = vcross(t, nrm), ids = [], cc = g._v(buf, c[0], c[1], c[2], t[0], t[1], t[2], 0, 0, col);
  for (let k = 0; k <= seg; k++) { const a = (k % seg) / seg * TAU, rr = r * (lobe ? lobe(a) : 1), x = Math.cos(a) * rr, y = Math.sin(a) * rr; ids.push(g._v(buf, c[0] + nrm[0] * x + b[0] * y, c[1] + nrm[1] * x + b[1] * y, c[2] + nrm[2] * x + b[2] * y, t[0], t[1], t[2], x, y, col)); }
  for (let k = 0; k < seg; k++) g._tri(buf, cc, ids[k], ids[k + 1]);
}
// One leaf card. L: { p centre, r right, u up (unit), hw, hh half sizes, uv rectangle, sn shading normal, col }.
// The twig end of the spray (bottom edge) is a little darker than the tips; the normal fans out slightly across the card.
function card(g, L) {
  const o = g._buf('leaves'), uv = L.uv, id = [];
  for (let i = 0; i < 4; i++) {
    const a = i === 0 || i === 3 ? -1 : 1, b = i < 2 ? -1 : 1, x = a * L.hw, y = b * L.hh, sh = b < 0 ? 0.84 : 1.08;
    id.push(g._v(o, L.p[0] + L.r[0] * x + L.u[0] * y, L.p[1] + L.r[1] * x + L.u[1] * y, L.p[2] + L.r[2] * x + L.u[2] * y,
      L.sn[0] + (L.r[0] * a + L.u[0] * b) * 0.28, L.sn[1] + (L.r[1] * a + L.u[1] * b) * 0.28, L.sn[2] + (L.r[2] * a + L.u[2] * b) * 0.28,
      a < 0 ? uv[0] : uv[2], b < 0 ? uv[1] : uv[3], [L.col[0] * sh, L.col[1] * sh, L.col[2] * sh]));
  }
  g._tri(o, id[0], id[1], id[2]); g._tri(o, id[0], id[2], id[3]);
}
// Card axes from a face normal and the direction the spray should grow in.
function frame(n, h) { let r = vcross(h, n); if (vlen(r) < 1e-3) r = vcross([0.31, 1, 0.17], n); r = vnorm(r); return [r, vcross(n, r)]; }
// Grass blade / petal: a triangle in the plain part of the single-leaf cell.
function blade(g, a, b, tip, sn, c0, c1) {
  const o = g._buf('leaves');
  const i0 = g._v(o, a[0], a[1], a[2], sn[0], sn[1], sn[2], SOLID[0][0], SOLID[0][1], c0), i1 = g._v(o, b[0], b[1], b[2], sn[0], sn[1], sn[2], SOLID[1][0], SOLID[1][1], c0), i2 = g._v(o, tip[0], tip[1], tip[2], sn[0], sn[1], sn[2], SOLID[2][0], SOLID[2][1], c1);
  g._tri(o, i0, i1, i2);
}
function along(pts, t) { const f = clamp(t, 0, 1) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)); return vlerp(pts[i], pts[i + 1], f - i); }

// ------------------------------------------------------------------------------------------------ crown model
// A model is { tubes: [{ pts, radii, depth }], raw: [{ p, a anchor, sz, n?, up?, shape?, sn?, expo?, tint?, keep? }] }.
function crownStats(raw) {
  let sx = 0, sz = 0, top = -1e9; for (const l of raw) { sx += l.p[0]; sz += l.p[2]; top = Math.max(top, l.p[1] + l.sz * 0.4); }
  const cx = sx / raw.length, cz = sz / raw.length, pc = (arr, f) => arr.sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(arr.length * f))];
  return { cx, cz, top, r: pc(raw.map((l) => Math.hypot(l.p[0] - cx, l.p[2] - cz) + l.sz * 0.3), 0.95), base: pc(raw.map((l) => l.p[1] - l.sz * 0.4), 0.03) };
}
// Turns raw leaf points into shaded cards (the port of the concept's leaf logic), keeps the outermost S.cards of them.
function finish(M, S) {
  const R = RNG((S.seed * 2654435761) >>> 0), raw = M.raw, rnd = () => R() - 0.5; M.leaves = [];
  if (!raw.length) return M;
  const st = M.st = crownStats(raw), cc = M.cc = [st.cx, st.base + (st.top - st.base) * (S.ccy ?? 0.5), st.cz], rx = st.r, ry = Math.max(0.2, (st.top - st.base) * 0.56);
  const T = S.tint, tree = [R.range(0.92, 1.08), R.range(0.94, 1.06), R.range(0.82, 1.05)];
  for (const l of raw) { const q = [(l.p[0] - cc[0]) / rx, (l.p[1] - cc[1]) / ry, (l.p[2] - cc[2]) / rx]; l.dist = vlen(q); l.out = vnorm([q[0] / rx, q[1] / ry, q[2] / rx]); l.imp = l.dist + R() * 0.3 + (l.keep || 0); }
  raw.sort((a, b) => b.imp - a.imp); if (S.cards && raw.length > S.cards) raw.length = S.cards;
  for (const l of raw) {
    const out = l.out;
    let sn = l.sn || vnorm([out[0] + rnd() * 0.7, out[1] + 0.45 + rnd() * 0.5, out[2] + rnd() * 0.7]);
    const n = l.n ? vnorm(l.n) : vnorm([out[0] * 0.5 + rnd() * 1.4, out[1] * 0.5 + 0.35 + rnd() * 1.2, out[2] * 0.5 + rnd() * 1.4]);
    const expo = l.expo ?? clamp(0.25 + l.dist * 0.62 + out[1] * 0.22 + rnd() * 0.2, 0.08, 1);
    if (!l.sn) { const nf = vdot(n, sn) < 0 ? vmul(n, -1) : n; sn = vnorm(vadd(vmul(sn, 0.62), vmul(nf, 0.5))); }
    const yl = 1 + (S.yellow ?? 0.35) * Math.max(0, expo - 0.6), e = mixf(0.34, 1, expo) * R.range(0.78, 1.16) * (l.tint || 1);   // sun-yellowed where exposed
    const col = [T[0] * tree[0] * yl * 1.04 * e, T[1] * tree[1] * yl * e, T[2] * tree[2] * e];
    const h = l.up || vadd(vadd(vsub(l.p, l.a), vmul(out, 0.6)), [rnd() * 0.5, rnd() * 0.5, rnd() * 0.5]), [r, u] = frame(n, h);
    const shape = l.shape ?? (l.dist > 0.5 && R.chance(S.wide || 0) ? 1 : 0);
    M.leaves.push({ p: l.p, r, u, hw: l.hw || (shape === 1 ? l.sz : l.sz / 2), hh: l.hh || (shape === 2 ? l.sz : l.sz / 2), uv: shape === 1 ? WIDE[R.int(0, 1)] : shape === 2 ? TALL : CELL[R.int(0, 2)], sn, col, dist: l.dist, out, shape, expo });
  }
  return M;
}
// lod 1: an even blanket of S.cards1 large cards over the outer shell (farthest-point sampling), each with the mean colour of the cards it replaces.
function blanket(M, S) {
  if (M.leaves1) return M.leaves1;
  const L = M.leaves, res = M.leaves1 = [], n1 = Math.min(S.cards1 || 0, L.length); if (!n1) return res;
  const R = RNG(S.seed + 977), rnd = () => R() - 0.5, pool = L.slice(0, Math.max(n1, Math.ceil(L.length * 0.62)));
  const dm = new Float64Array(pool.length).fill(1e9), pick = []; let cur = 0; for (let i = 1; i < pool.length; i++) if (pool[i].p[1] > pool[cur].p[1]) cur = i;
  for (let i = 0; i < n1; i++) { pick.push(cur); const c = pool[cur].p; let best = 0, bd = -1; for (let j = 0; j < pool.length; j++) { const d = d2(pool[j].p, c); if (d < dm[j]) dm[j] = d; if (dm[j] > bd) { bd = dm[j]; best = j; } } cur = best; }
  let sp = 0; for (const a of pick) { let m = 1e9; for (const b of pick) if (a !== b) m = Math.min(m, d2(pool[a].p, pool[b].p)); sp += Math.sqrt(m) / n1; }
  if (n1 < 2) sp = M.st.r;
  for (const i of pick) {
    const c = pool[i], col = [0, 0, 0]; let w = 0; for (const l of pool) if (d2(l.p, c.p) < sp * sp) { col[0] += l.col[0]; col[1] += l.col[1]; col[2] += l.col[2]; w++; }
    const sz = sp * (S.k1 || 1.35), shape = c.shape === 2 ? 2 : R.chance(S.wide1 ?? 0.6) ? 1 : 0, s1 = shape ? sz : sz * 1.25;
    const n = c.shape === 2 ? vnorm(vcross(c.r, c.u)) : vnorm([c.out[0] + rnd() * 0.8, c.out[1] + rnd() * 0.8, c.out[2] + rnd() * 0.8]), [r, u] = frame(n, c.u);
    const g1 = S.gain1 || 0.92;
    res.push({ p: vlerp(c.p, M.cc, S.pull1 ?? 0.07), r, u, hw: shape === 1 ? s1 : s1 / 2, hh: shape === 2 ? s1 : s1 / 2, uv: shape === 1 ? WIDE[R.int(0, 1)] : shape === 2 ? TALL : CELL[R.int(0, 2)], sn: c.sn, col: [col[0] / w * g1, col[1] / w * g1, col[2] / w * g1] });
  }
  return res;
}
// lod 2: crossed quads over the crown, shaded like a ball by their corner normals, + a three-sided trunk.
function far(g, M, S, wash) {
  const trunk = M.tubes[0], bc = S.barkCol || WHITE;
  if (M.leaves.length) {
    const st = M.st, cc = M.cc, top = [0, 0, 0], bot = [0, 0, 0]; let nt = 0, nb = 0;
    for (const l of M.leaves) if (l.dist > 0.55) { if (l.p[1] > cc[1]) { top[0] += l.col[0]; top[1] += l.col[1]; top[2] += l.col[2]; nt++; } else { bot[0] += l.col[0]; bot[1] += l.col[1]; bot[2] += l.col[2]; nb++; } }
    const gn = S.gain2 || 0.82, ct = vmul(top, gn / Math.max(1, nt)), cb = nb ? vmul(bot, gn * 0.9 / nb) : vmul(ct, 0.6);
    const o = g._buf('leaves'), hw = st.r * (S.farW || 1.08), hh = st.top - st.base, y0 = st.base - hh * 0.04, y1 = st.top + hh * 0.03, nq = S.farQuads || 3;
    for (let i = 0; i < nq; i++) {
      const a = S.seed * 1.7 + i * Math.PI / nq, c = Math.cos(a), s = Math.sin(a), uv = S.farTall ? TALL : S.farCell ? CELL[i % 3] : WIDE[i % 2], id = [];   // two sprays side by side: smaller leaves, a lobed outline
      for (let k = 0; k < 4; k++) { const sx = k === 0 || k === 3 ? -1 : 1, up = k > 1; id.push(g._v(o, cc[0] + c * hw * sx, up ? y1 : y0, cc[2] + s * hw * sx, c * sx, up ? 0.8 : -0.1, s * sx, sx < 0 ? uv[0] : uv[2], up ? uv[3] : uv[1], up ? ct : cb)); }
      g._tri(o, id[0], id[1], id[2]); g._tri(o, id[0], id[2], id[3]);
    }
  }
  if (!trunk || S.noFarTrunk) return;
  const P = trunk.pts, iT = trunk.trunkN ? trunk.trunkN - 1 : P.length - 1, top = trunk.trunkN && M.cc ? [M.cc[0], Math.max(P[iT][1], M.cc[1]), M.cc[2]] : P[iT], rt = trunk.radii[iT] * (trunk.trunkN ? 0.6 : 1), r1 = trunk.radii[Math.min(1, trunk.radii.length - 1)], mat = S.bark || 'bark';
  if (wash) { const pw = vlerp(P[0], top, (S.washH + 0.3) / (top[1] + 0.3)); tube(g, S.lime || mat, [P[0], pw], [r1 * 1.15, r1], 3, { col: S.lime ? [0.95, 0.95, 0.93] : LIME }); tube(g, mat, [pw, top], [r1, rt], 3, { col: bc }); }
  else tube(g, mat, [P[0], top], [r1 * 1.15, rt], 3, { col: bc });
  if (S.farLimbs) for (const t of M.tubes) if (t.depth === 1 && t.big) tube(g, mat, [t.pts[0], t.pts[t.pts.length - 1]], [t.radii[0], t.radii[0] * 0.3], 3, { col: bc });
}
// Wood: all branches at lod 0, trunk and main limbs at lod 1. Whitewash is a vertex colour below an uneven ring at S.washH.
function wood(g, M, S, lod, wash) {
  const R = RNG(S.seed + 55), mat = S.bark || 'bark', bc = S.barkCol || WHITE, maxD = lod ? S.limbs1 ?? 1 : 9, RAD = lod ? S.rad1 || [6, 4, 3, 3] : S.rad || [9, 5, 3, 3]; let bi = 0;
  for (const t of M.tubes) {
    if (t.depth > maxD || (lod && t.depth >= 2 && S.thin1 && (bi++ % S.thin1))) continue;
    let pts = t.pts, radii = t.radii; const seg = RAD[Math.min(3, t.depth)], col = t.col || (t.depth ? S.limbCol || bc : bc), o = { col };
    if (lod && t.depth >= 2) { pts = [pts[0], pts[pts.length - 1]]; radii = [radii[0], radii[radii.length - 1]]; }
    else if (lod && pts.length > 3) { const keep = t.depth === 0 ? [0, 1] : [0]; for (let i = 3; i < pts.length - 1; i += 3) keep.push(i); keep.push(pts.length - 1); pts = keep.map((i) => t.pts[i]); radii = keep.map((i) => t.radii[i]); }
    if (t.depth === 0) {
      const ph = R() * TAU; o.lobe = (i, a) => (i === 0 ? 1 + 0.13 * Math.sin(3 * a + ph) + 0.07 * Math.sin(5 * a + ph * 2.3) : 1);       // root flare
      const barkAt = (q) => (S.limbCol && S.fork && q[1] > S.fork + 0.01 ? S.limbCol : col); o.col = (i) => (i === 0 ? vmul(col, 0.7) : barkAt(pts[i]));
      if (wash) {
        let i = 0; while (i < pts.length - 2 && pts[i + 1][1] < S.washH) i++;
        const f = clamp((S.washH - pts[i][1]) / (pts[i + 1][1] - pts[i][1]), 0.05, 0.95), pa = vlerp(pts[i], pts[i + 1], f), ra = mixf(radii[i], radii[i + 1], f), dir = vnorm(vsub(pts[i + 1], pts[i])), iA = i + 1;
        pts = [...pts.slice(0, iA), pa, vadd(pa, vmul(dir, 0.03)), ...pts.slice(iA)]; radii = [...radii.slice(0, iA), ra, ra, ...radii.slice(iA)];
        const wave = []; for (let k = 0; k < seg; k++) wave.push(R.range(-0.15, 0.13));
        o.axial = (ii, k) => (ii === iA || ii === iA + 1 ? wave[k] : 0);
        o.col = (ii, k) => (ii === 0 ? LIME_LOW : ii <= iA ? vmul(LIME, 0.9 + 0.1 * ((k * 7 + ii * 3) % 5) / 4) : col);
        if (S.lime) {                                                                              // lime coat as its own skin below the uneven ring
          o.ref = tube(g, S.lime, pts.slice(0, iA + 1), radii.slice(0, iA + 1).map((r) => r * 1.012), seg, { lobe: o.lobe, axial: (ii, k) => (ii === iA ? wave[k] : 0), col: (ii, k) => (ii === 0 ? [0.62, 0.55, 0.45] : vmul([1, 1, 0.98], 0.86 + 0.14 * ((k * 7 + ii * 3) % 5) / 4)) });
          // the bark goes on from the coat's wavy top ring, 2 cm lower and inside it, in the same ring frame: a gap between the two
          // open tubes showed what is behind the tree (owner, 2026-12-02)
          pts = pts.slice(iA); radii = radii.slice(iA); o.axial = (ii, k) => (ii === 0 ? wave[k] - 0.02 : 0); o.col = (ii) => barkAt(pts[ii]); o.lobe = null; o.v0 = S.washH;
        }
      }
    }
    if (t.cap) o.cap = t.cap;
    tube(g, t.mat || mat, pts, radii, seg, o);
  }
}
function emit(g, M, S, lod, wash) {
  if (lod === 2) { if (S.far) S.far(g, M, S); else far(g, M, S, wash); return; }
  wood(g, M, S, lod, wash);
  for (const l of lod ? blanket(M, S) : M.leaves) card(g, l);
  if (S.extra) S.extra(g, lod, M, S);
}

// ------------------------------------------------------------------------------------------------ generators
// Broadleaf tree. The crown is a dome on a flatter underside; leaf masses ("puffs") are spread evenly over it and the wood is
// then led to them: trunk -> 3-5 arching limbs -> a branch to every puff (branches fork off each other on the way out).
function broadleaf(S) {
  const R = RNG(S.seed), tubes = [], raw = [], rnd = () => R() - 0.5, H = S.h, CR = S.r, forkH = S.fork, lean = S.lean || [0, 0], tilt = S.tilt || [lean[0] * 0.04, lean[1] * 0.04];
  const tp = [[0, -0.3, 0]], tr = [S.tr * 1.32]; let d = [tilt[0] + rnd() * 0.06, 1, tilt[1] + rnd() * 0.06];
  for (let s = 1; s <= 6; s++) {                                                                   // a leaning trunk straightens as it climbs
    d = [d[0] + rnd() * 0.06 - tilt[0] * (S.rise || 0), 1, d[2] + rnd() * 0.06 - tilt[1] * (S.rise || 0)]; tp.push(vadd(tp[s - 1], vmul(d, (forkH + 0.3) / 6)));
    const tt = s / 6; tr.push(S.tr * (1 - 0.22 * tt) * (1 + 0.32 * (1 - tt) ** 6));
  }
  tubes.push({ pts: tp, radii: tr, depth: 0 }); const fork = tp[6];
  const pr = S.puff, yc = forkH + (H - forkH) * (S.ccy ?? 0.36), cc = [fork[0] + lean[0], yc, fork[2] + lean[1]];
  const rU = H - yc - pr * 0.9, rL = yc - forkH + (S.skirt ?? 0.6) - pr * 0.5, rH = CR - pr * 0.95, ph = R() * TAU, irr = S.irr ?? 0.1, K = S.puffs, puffs = [];
  for (let i = 0; i < K; i++) {
    const yN = 1 - (i + 0.5) / K * (1 + (S.under ?? 0.45)), a = i * 2.39996 + rnd() * 0.6, rh = Math.sqrt(1 - yN * yN), k = R.range(0.76, 1.03) * (1 + irr * Math.sin(a * 2 + ph) + irr * 0.6 * Math.sin(a * 3 + ph * 1.7));
    puffs.push({ c: [cc[0] + Math.cos(a) * rh * rH * k, yc + yN * (yN > 0 ? rU : rL * R.range(0.6, 1.7)) * k, cc[2] + Math.sin(a) * rh * rH * k], yN, r: pr * R.range(0.85, 1.15), tint: R.range(0.84, 1.14) });
  }
  const core = []; for (let i = 0; i < (S.core || 0); i++) { const a = i * 2.39996 + ph, yN = R.range(0.15, 0.75), rh = Math.sqrt(1 - yN * yN) * R.range(0.3, 0.55); core.push({ c: [cc[0] + Math.cos(a) * rh * rH, yc + yN * rU * R.range(0.45, 0.6), cc[2] + Math.sin(a) * rh * rH], yN, r: pr * 1.1, keep: 0.3, tint: 1 }); }   // inner masses close the view through the crown
  // limbs, each serving the puffs nearest in azimuth (the leader takes the top of the crown)
  const lim = S.limbs || [3, 4], nL = R.int(lim[0], lim[1]), a0 = R() * TAU, L = [], angd = (a, b) => Math.abs((((a - b) % TAU) + TAU * 1.5) % TAU - Math.PI);
  for (let i = 0; i < nL; i++) L.push({ az: a0 + i / nL * TAU + R.range(-0.3, 0.3), puffs: [], leader: !!S.leader && i === 0, s: null });
  for (const q of puffs) { const az = Math.atan2(q.c[2] - fork[2], q.c[0] - fork[0]); let best = null, bd = 99; for (const l of L) { const dd = l.leader ? (q.yN > 0.72 ? -1 : 50) : angd(az, l.az); if (dd < bd) { bd = dd; best = l; } } best.puffs.push(q); }
  const r0 = tr[6]; let stem = tp, li = 0;
  for (const l of L) {
    if (!l.puffs.length) { if (l === L[0]) stem = [fork, fork, fork]; continue; }
    let e = [0, 0, 0]; for (const q of l.puffs) e = vadd(e, vmul(q.c, 1 / l.puffs.length));
    const main = l === L[0], s = main ? fork : [tp[5], tp[6], stem[1], tp[6], stem[2]][(li++) % 5], kx = l.leader ? 0.5 : R.range(0.2, 0.5), ky = l.leader ? 0.5 : R.range(0.5, 0.78), len = vlen(vsub(e, s));
    const c1 = [s[0] + (e[0] - s[0]) * kx + rnd() * len * 0.12, s[1] + (e[1] - s[1]) * ky, s[2] + (e[2] - s[2]) * kx + rnd() * len * 0.12];
    const n = S.limbSeg || 5, pts = [], radii = [], rl = main ? r0 * 0.9 : r0 * R.range(0.52, 0.64) * (nL < 4 ? 1.12 : 1), nodes = [];
    for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; pts.push(i ? [u * u * s[0] + 2 * u * t * c1[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c1[1] + t * t * e[1], u * u * s[2] + 2 * u * t * c1[2] + t * t * e[2]] : s); radii.push(rl * (1 - (main ? 0.68 : 0.55) * t)); }
    const limb = { pts, radii, depth: 1, big: true };
    if (main) { stem = pts; tubes[0].pts = tp.concat(pts.slice(1)); tubes[0].radii = tr.concat(radii.slice(1)); tubes[0].trunkN = 7; } else tubes.push(limb);   // the first limb continues the trunk
    if (S.dead && !main && R.chance(S.dead * 0.5)) { const k = R.int(3, n - 1); pts.length = k + 1; radii.length = k + 1; limb.cap = [1.5, 1.35, 1.1]; }                    // limb snapped off
    for (let i = 1; i < pts.length * 2 - 1; i++) { const f = i / 2, i0 = Math.floor(f), i1 = Math.min(pts.length - 1, i0 + 1); if (f / n >= (main ? 0.3 : 0.45)) nodes.push({ p: vlerp(pts[i0], pts[i1], f - i0), r: mixf(radii[i0], radii[i1], f - i0), d: 0 }); }
    for (const nd of nodes) nd.d = vlen(vsub(nd.p, s));
    if (!nodes.length) continue;
    l.puffs.sort((a, b) => (a.yN < 0 ? 1e6 : 0) + d2(a.c, s) - (b.yN < 0 ? 1e6 : 0) - d2(b.c, s));
    for (const q of l.puffs) {
      const dq = vlen(vsub(q.c, s)); let best = null, bd = 1e9; for (const nd of nodes) {
        let dd; if (q.yN < 0) { if (nd.p[1] < q.c[1] + 0.3 || (q.c[0] - nd.p[0]) * (nd.p[0] - s[0]) + (q.c[2] - nd.p[2]) * (nd.p[2] - s[2]) < 0) continue; dd = (nd.p[0] - q.c[0]) ** 2 + (nd.p[2] - q.c[2]) ** 2 + 0.3 * (nd.p[1] - q.c[1]) ** 2; }   // skirt masses hang from the branches above them
        else { if (nd.d > dq * 0.97 || vdot(vsub(q.c, nd.p), vsub(nd.p, s)) < 0) continue; dd = d2(nd.p, q.c) * (nd.twig ? 1.1 : 1); }                // others only fork outward
        if (dd < bd) { bd = dd; best = nd; }
      }
      if (!best) best = nodes[0];
      const bl = Math.sqrt(d2(best.p, q.c)), rb = Math.min(best.r * 0.8, 0.045 + 0.032 * bl) * (S.thick || 1), mid = vlerp(best.p, q.c, 0.5); mid[0] += rnd() * bl * 0.12; mid[1] += bl * R.range(0.04, 0.16); mid[2] += rnd() * bl * 0.12;
      const br = S.branchSeg === 1 ? { pts: [best.p, q.c], radii: [rb, rb * 0.4], depth: 2 } : { pts: [best.p, mid, q.c], radii: [rb, rb * 0.75, rb * 0.4], depth: 2 }; tubes.push(br);
      if (bl > 3.2 && S.branchSeg !== 1) { const m2 = vlerp(mid, q.c, 0.5); m2[0] += rnd() * bl * 0.08; m2[1] += bl * R.range(-0.02, 0.07); m2[2] += rnd() * bl * 0.08; br.pts = [best.p, mid, m2, q.c]; br.radii = [rb, rb * 0.78, rb * 0.6, rb * 0.4]; }   // long branches get a second bend
      if (S.dead && R.chance(S.dead)) { br.pts.length = 2; br.radii.length = 2; br.cap = [1.5, 1.35, 1.1]; continue; }
      nodes.push({ p: mid, r: rb * 0.72, d: vlen(vsub(mid, s)) }, { p: q.c, r: rb * 0.5, d: dq, twig: true });
      for (let i = 0; i < (S.twigs || 0); i++) { const o = vnorm(vadd(vnorm(vsub(q.c, cc)), [rnd() * 1.6, rnd() * 1.2 + 0.2, rnd() * 1.6])), tl = q.r * R.range(0.6, 1.1), m2 = vadd(q.c, vmul(o, tl * 0.5)), e2 = vadd(q.c, [o[0] * tl + rnd() * 0.4, o[1] * tl + R.range(-0.1, 0.4), o[2] * tl + rnd() * 0.4]); tubes.push({ pts: S.dead ? [q.c, m2, e2] : [q.c, e2], radii: S.dead ? [rb * 0.4, rb * 0.28, 0.01] : [rb * 0.4, 0.01], depth: 3 }); }
    }
  }
  if (!S.dead) {
    const per = S.cards * 1.12 / (K + (S.core || 0));
    for (const q of puffs.concat(core)) {
      const o = vnorm(vsub(q.c, cc)), n = Math.round(per * R.range(0.8, 1.2));
      for (let i = 0; i < n; i++) { const dir = vnorm([rnd() * 2 + o[0] * 0.7, rnd() * 2 + o[1] * 0.7 + (q.yN < 0 ? -0.25 : 0.15), rnd() * 2 + o[2] * 0.7]), rr = q.r * R.range(0.4, 1); raw.push({ p: [q.c[0] + dir[0] * rr * 1.15, q.c[1] + dir[1] * rr * 0.85, q.c[2] + dir[2] * rr * 1.15], a: q.c, sz: R.range(0.8, 1.3) * (S.card || 1), keep: q.keep, tint: q.tint }); }
    }
  }
  return { tubes, raw };
}
// Pyramidal poplar: a straight stem, steep limbs and a spindle of upright sprays.
function poplar(S) {
  const R = RNG(S.seed), tubes = [], raw = [], H = S.h, base = S.base, Rm = S.r, wob = [R.range(-1, 1) * 0.15, R.range(-1, 1) * 0.15], ph = R() * TAU, rnd = () => R() - 0.5;
  const axis = (y) => { const t = y / H; return [wob[0] * Math.sin(t * 4), y, wob[1] * Math.sin(t * 3 + 1)]; };
  const pts = [], radii = []; for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(axis(-0.3 + t * (H * 0.9 + 0.3))); radii.push(S.tr * (i === 0 ? 1.3 : 1) * (1 - 0.9 * t)); }
  tubes.push({ pts, radii, depth: 0 });
  const prof = (t) => Math.min(1, 0.42 + t * 4) * Math.min(1, (1 - t) * 2.4) ** 0.75;      // quickly full, long taper to the tip
  const nl = S.limbs || 9;
  for (let i = 0; i < nl; i++) {
    const y = base * 0.75 + (H * 0.62 - base) * (i + R()) / nl, a = i * 2.4 + R(), L = R.range(3, 6) * H / 22, o = axis(y), reach = Rm * prof(clamp((y + L * 0.5 - base) / (H - base), 0, 1)) * 0.8, c = Math.cos(a), s = Math.sin(a);
    tubes.push({ pts: [o, [o[0] + c * reach * 0.65, y + L * 0.45, o[2] + s * reach * 0.65], [o[0] + c * reach, y + L, o[2] + s * reach]], radii: [0.3, 0.2, 0.07].map((x) => x * S.tr), depth: 1 });
  }
  const N = Math.round(S.cards * 1.08);
  for (let i = 0; i < N; i++) {
    const sz = R.range(0.85, 1.2) * S.card, t = (i + R()) / N, y = Math.min(base + t * (H - base), H - sz * 0.75), a = i * 2.39996 + R() * 0.6, c = Math.cos(a), s = Math.sin(a), o = axis(y);
    const inner = R.chance(0.28), rr = Rm * prof(t) * (1 + 0.2 * Math.sin(a * 2 + t * 9 + ph)) * (inner ? R.range(0.2, 0.55) : R.range(0.68, 1));
    raw.push({ p: [o[0] + c * rr, y, o[2] + s * rr], a: o, sz, n: [c + rnd() * 1.1, 0.1 + rnd() * 0.5, s + rnd() * 1.1], up: [c * 0.25 + rnd() * 0.35, 1, s * 0.25 + rnd() * 0.35], shape: 2 });
  }
  return { tubes, raw };
}
// Pine: straight or slightly crooked stem, whorls of near-horizontal branches, needle masses (dark cards) on pads at the branch ends.
function pine(S) {
  const R = RNG(S.seed), tubes = [], raw = [], H = S.h, base = S.base, Rm = S.r, crook = S.crook || 0.15, ph = R() * TAU, rnd = () => R() - 0.5, s0 = S.card;
  const axis = (y) => { const t = clamp(y / H, 0, 1); return [crook * Math.sin(t * 3.3 + ph) * t * 2 + (S.leanX || 0) * t * t, y, crook * Math.sin(t * 2.6 + ph * 2) * t * 2]; };
  const pts = [], radii = []; for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(axis(-0.3 + t * (H - 0.1))); radii.push(S.tr * (i === 0 ? 1.3 : 1) * (1 - 0.86 * t)); }
  tubes.push({ pts, radii, depth: 0 });
  const needles = (c, dir, k = 1) => {                                                              // a brush of long narrow cards: the spray squeezed into needle streaks
    const d0 = vnorm(dir);
    for (let i = 0; i < S.tuft; i++) {
      const up = vnorm([d0[0] + rnd() * 1.5, d0[1] + rnd() * 1.1 + 0.25, d0[2] + rnd() * 1.5]), len = R.range(0.8, 1.2) * s0 * k;
      if (i === 0) raw.push({ p: [c[0] + d0[0] * len * 0.25, c[1] + 0.08, c[2] + d0[2] * len * 0.25], a: c, sz: len, hw: len * 0.45, hh: len * 0.5, n: [rnd() * 0.4, 1, rnd() * 0.4], up: [d0[0], 0.1, d0[2]], keep: 1, shape: 0 });   // flat pad: the dark underside of the mass
      else raw.push({ p: vadd(c, vmul(up, len * 0.42)), a: c, sz: len, hw: len * R.range(0.24, 0.36), hh: len * 0.5, n: [rnd() * 2, rnd() * 2, rnd() * 2], up, shape: 0 });
    }
  };
  let y = base, az = R() * TAU;
  while (y < H - 0.8) {
    const t = (y - base) / (H - base), nb = t > 0.8 ? 3 : R.int(4, 5), pr = S.prof(t), o = axis(y);
    for (let b = 0; b < nb; b++) {
      if (S.gap && R.chance(S.gap)) continue;
      const a = az + b / nb * TAU + R.range(-0.25, 0.25), L = Math.max(0.5, Rm * pr * R.range(0.7, 1.08)), c = Math.cos(a), s = Math.sin(a);
      const p1 = [o[0] + c * L * 0.6, y + L * 0.6 * (R.range(-0.1, 0.1) - 0.12 * (1 - t)), o[2] + s * L * 0.6], p2 = [o[0] + c * L, p1[1] + L * 0.4 * (R.range(0.15, 0.4) + t * 0.3), o[2] + s * L], br = (0.16 + 0.26 * (1 - t)) * S.tr;
      tubes.push({ pts: S.branchSeg === 1 ? [o, p2] : [o, p1, p2], radii: S.branchSeg === 1 ? [br, br * 0.25] : [br, br * 0.65, br * 0.25], depth: 1 });
      const nc = L > 2.2 ? 3 : L > 1.2 ? 2 : 1;
      for (let q = 0; q < nc; q++) { const f = 1 - q * 0.3, bp = f > 0.6 ? vlerp(p1, p2, (f - 0.6) / 0.4) : vlerp(o, p1, f / 0.6), side = q ? rnd() * L * 0.6 : 0; needles([bp[0] - s * side, bp[1] + 0.05, bp[2] + c * side], [c, 0.35, s]); }
    }
    y += S.whorl * R.range(0.8, 1.2) * (1 - 0.35 * t); az += 0.8 + R();
  }
  needles(axis(H - 0.75), [0.2, 1, 0.1], 0.9); needles(axis(H - 0.45), [-0.1, 1, 0.2], 0.75);
  return { tubes, raw };
}

// ------------------------------------------------------------------------------------------------ registration
const SIZES = {};
function tree(name, S, washable) {
  let M = null; const model = () => M || (M = finish(S.gen(S), S)), m = model(), r2 = (v) => Math.round(v * 10) / 10;
  let st = m.st; if (!st) { st = { r: 0, top: 0, base: S.fork || 0 }; for (const t of m.tubes) for (const q of t.pts) { st.r = Math.max(st.r, Math.hypot(q[0], q[2])); st.top = Math.max(st.top, q[1]); } }
  if (washable) S.washH = S.washH || 1.3;
  const meta = { kind: 'instance', lods: 3, size: [r2(st.r * 2), r2(st.top), r2(st.r * 2)], collide: [S.collide ?? Math.round(S.tr * 100) / 100], crown: [r2(st.r), r2(st.base), r2(st.top)], species: S.species, ...(S.meta || {}) };
  def(name, meta, (g, lod) => emit(g, model(), S, lod, false));
  if (washable) def(name + '_w', { ...meta, whitewash: true }, (g, lod) => emit(g, model(), S, lod, true));
  SIZES[name] = meta;
}

// ---- Oriental plane (chinor): the street tree. Two size classes, mottled pale bark, broad dense crown on a high fork.
const PLANE = { gen: broadleaf, species: 'plane', bark: 'bark', barkCol: [1.12, 1.1, 1.04], limbCol: [1.2, 1.18, 1.08], tint: [0.88, 0.9, 0.6], wide: 0.45, irr: 0.16, ccy: 0.33, under: 0.5, skirt: 0.9, lime: 'plaster_white' };
tree('tree_plane_a', { ...PLANE, seed: 11, h: 13, r: 5.0, fork: 4.4, tr: 0.27, puffs: 24, core: 3, puff: 1.6, cards: 600, cards1: 120, card: 1.05, rad: [8, 5, 3, 3], limbSeg: 4, lean: [0.4, -0.3] }, true);
tree('tree_plane_b', { ...PLANE, seed: 23, h: 13.6, r: 5.5, fork: 4.9, tr: 0.31, puffs: 24, core: 3, puff: 1.7, cards: 600, cards1: 120, card: 1.05, rad: [8, 5, 3, 3], limbSeg: 4, lean: [-0.7, 0.5], leader: true }, true);
tree('tree_plane_c', { ...PLANE, seed: 37, h: 18.5, r: 6.6, fork: 6.0, tr: 0.4, puffs: 33, core: 5, puff: 2.0, cards: 830, cards1: 175, card: 1.25, limbs: [4, 4], leader: true }, true);
tree('tree_plane_d', { ...PLANE, seed: 41, h: 21.5, r: 7.6, fork: 7.0, tr: 0.48, puffs: 33, core: 5, puff: 2.3, cards: 830, cards1: 175, card: 1.35, limbs: [4, 5], lean: [0.8, 0.6] }, true);

// ---- Courtyard trees (mulberry, elm, ash): 9-12 m, dark furrowed bark, leaning trunk, low fork, lopsided crown.
const YARD = { gen: broadleaf, bark: 'bark_dark', lime: 'plaster_white', rad: [7, 4, 3, 3], rad1: [5, 3, 3, 3], limbSeg: 4, wide: 0.4, under: 0.6, skirt: 0.9, rise: 0.13, limbs: [3, 3] };
tree('tree_yard_a', { ...YARD, species: 'mulberry', seed: 5, h: 9, r: 4.3, fork: 2.4, tr: 0.2, tilt: [0.26, 0.08], lean: [0.9, 0.3], irr: 0.26, puffs: 17, core: 2, puff: 1.35, cards: 345, cards1: 68, card: 0.9, tint: [0.62, 0.86, 0.42], barkCol: [1.5, 1.4, 1.25] }, true);
tree('tree_yard_b', { ...YARD, species: 'elm', seed: 19, h: 11.5, r: 4.8, fork: 3.1, tr: 0.24, tilt: [-0.2, 0.16], lean: [-1.3, 0.7], irr: 0.3, puffs: 18, core: 2, puff: 1.45, cards: 340, cards1: 68, card: 0.9, tint: [0.72, 0.82, 0.5], barkCol: [1.25, 1.2, 1.12], ccy: 0.4 }, true);
tree('tree_yard_c', { ...YARD, species: 'ash', seed: 29, h: 10.2, r: 3.8, fork: 3.3, tr: 0.17, tilt: [0.1, -0.2], lean: [0.3, -0.9], irr: 0.2, puffs: 17, core: 2, puff: 1.25, cards: 345, cards1: 68, card: 0.85, tint: [0.84, 0.98, 0.52], barkCol: [1.7, 1.65, 1.5], ccy: 0.44, leader: true }, true);

// ---- Pyramidal poplar: 20-25 m column, grown in rows along canals and fences.
const POPLAR = { gen: poplar, species: 'poplar', bark: 'bark_dark', barkCol: [1.75, 1.75, 1.55], tint: [0.74, 0.96, 0.5], rad: [7, 3, 3, 3], rad1: [5, 3, 3, 3], limbs1: 0, farTall: true, farW: 1.15, yellow: 0.25 };
tree('tree_poplar_a', { ...POPLAR, seed: 3, h: 22, r: 2.0, base: 2.6, tr: 0.28, cards: 480, cards1: 96, card: 1.0 });
tree('tree_poplar_b', { ...POPLAR, seed: 8, h: 25, r: 2.3, base: 3.2, tr: 0.33, cards: 500, cards1: 100, card: 1.1 });

// ---- Pines: dark needle masses in whorls. a = Crimean pine (dense, broad cone), b = Eldar pine (crooked, open, grey-green).
const PINE = { farCell: true, gen: pine, bark: 'bark_dark', branchSeg: 1, rad: [6, 3, 3, 3], rad1: [5, 3, 3, 3], limbs1: 0, yellow: 0.1, k1: 1.25, wide1: 0.3 };
tree('tree_pine_a', { ...PINE, species: 'pine_crimean', seed: 13, h: 10.5, r: 2.7, base: 3.0, tr: 0.19, whorl: 0.95, tuft: 5, card: 1.3, cards: 440, cards1: 96, crook: 0.08, tint: [0.2, 0.4, 0.46], barkCol: [1.5, 1.2, 1.0], prof: (t) => (0.55 + 0.45 * Math.min(1, t * 5)) * (1 - t) ** 0.6 });
tree('tree_pine_b', { ...PINE, species: 'pine_eldar', seed: 31, h: 7.6, r: 2.5, base: 2.1, tr: 0.15, whorl: 0.8, tuft: 5, card: 1.25, cards: 400, cards1: 60, crook: 0.25, leanX: 0.7, gap: 0.25, tint: [0.3, 0.48, 0.46], barkCol: [1.3, 1.15, 1.0], prof: (t) => Math.sin(Math.PI * (0.2 + 0.72 * t)) ** 0.7 });

// ---- Young street tree, 3.5 m, tied to three stakes.
function stakes(g, lod, M, S) {
  const R = RNG(S.seed + 3), seg = lod ? 3 : 4, wood = hex(0xb39a72);
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * TAU + 0.4, x = Math.cos(a) * 0.32, z = Math.sin(a) * 0.32, h = R.range(1.45, 1.6);
    g.cyl('planks', x, z, -0.2, h, 0.028, 0.028, { seg, color: wood, caps: lod ? '' : 't' });
    if (!lod) g.bar('rubber', [x, h - 0.2, z], [0.0, h - 0.12, 0.0], 0.012, 0.012, { seg: 3 });
  }
}
const YOUNG = { farCell: true, gen: broadleaf, species: 'young', bark: 'bark_dark', barkCol: [1.6, 1.5, 1.3], tint: [0.8, 0.98, 0.5], rad: [5, 3, 3, 3], rad1: [3, 3, 3, 3], limbs1: 0, limbSeg: 2, branchSeg: 1, limbs: [2, 3], extra: stakes, farQuads: 2, under: 0.5, skirt: 0.2, k1: 1.2 };
tree('tree_young_a', { ...YOUNG, seed: 2, h: 3.6, r: 0.95, fork: 1.9, tr: 0.035, puffs: 7, puff: 0.5, cards: 44, cards1: 6, card: 0.6 });
tree('tree_young_b', { ...YOUNG, seed: 6, h: 4.1, r: 1.15, fork: 2.1, tr: 0.045, puffs: 8, puff: 0.55, cards: 46, cards1: 6, card: 0.65, tint: [0.7, 0.9, 0.46] });

// ---- Dead tree: bare branching wood, limbs snapped off, bark greyed.
tree('tree_dead_a', { gen: broadleaf, species: 'dead', bark: 'bark_dark', barkCol: [1.7, 1.6, 1.45], seed: 17, h: 11, r: 4.2, fork: 3.4, tr: 0.26, puffs: 24, puff: 1.2, twigs: 2, dead: 0.22, limbs: [3, 4], irr: 0.3, rad: [8, 5, 4, 3], rad1: [5, 3, 3, 3], limbs1: 2, thin1: 3, farLimbs: true, tilt: [0.1, 0.05] });
tree('tree_dead_b', { gen: broadleaf, species: 'dead', bark: 'bark', barkCol: [1.0, 1.0, 0.98], seed: 44, h: 14, r: 4.6, fork: 4.6, tr: 0.33, puffs: 22, puff: 1.4, twigs: 2, dead: 0.4, limbs: [3, 3], irr: 0.3, rad: [8, 5, 4, 3], rad1: [5, 3, 3, 3], limbs1: 2, thin1: 3, farLimbs: true, leader: true });

// ------------------------------------------------------------------------------------------------ shrubs and vines (leaf cards)
// Loose shrub: stems fanning from the ground, cards over a dome.
function shrub(S) {
  const R = RNG(S.seed), tubes = [], raw = [], rnd = () => R() - 0.5, H = S.h, Rr = S.r;
  for (let i = 0; i < S.stems; i++) {
    const a = i / S.stems * TAU + R(), c = Math.cos(a), s = Math.sin(a), reach = Rr * R.range(0.3, 0.75), top = H * R.range(0.55, 0.88);
    tubes.push({ pts: [[c * 0.07, -0.08, s * 0.07], [c * reach * 0.4 + rnd() * 0.1, top * 0.55, s * reach * 0.4 + rnd() * 0.1], [c * reach, top, s * reach]], radii: [S.tr, S.tr * 0.7, S.tr * 0.3], depth: 1 });
  }
  for (let i = 0; i < S.n; i++) {
    const yN = R.range(-0.25, 1), a = i * 2.39996 + rnd(), rh = Math.sqrt(1 - yN * yN), k = R.range(0.5, 1) * (1 + (S.irr || 0.15) * Math.sin(a * 2 + S.seed)), sz = R.range(0.8, 1.25) * S.card;
    raw.push({ p: [Math.cos(a) * rh * (Rr - sz * 0.3) * k, Math.max(sz * 0.3, H * 0.42 + yN * (H * 0.58 - sz * 0.35) * k), Math.sin(a) * rh * (Rr - sz * 0.3) * k], a: [0, H * 0.3, 0], sz });
  }
  return { tubes, raw };
}
const SHRUB = { farCell: true, gen: shrub, bark: 'bark_dark', barkCol: [1.4, 1.3, 1.15], rad: [3, 3, 3, 3], limbs1: -1, noFarTrunk: true, farQuads: 2, farW: 1.1, k1: 1.25 };
tree('tree_shrub_a', { ...SHRUB, species: 'shrub', seed: 9, h: 1.9, r: 1.15, stems: 7, tr: 0.022, n: 96, cards: 96, cards1: 24, card: 0.6, tint: [0.7, 0.9, 0.45], wide: 0.25, collide: 0.5 });
tree('tree_shrub_b', { ...SHRUB, species: 'shrub', seed: 15, h: 1.3, r: 0.9, stems: 6, tr: 0.018, n: 84, cards: 84, cards1: 20, card: 0.5, tint: [0.8, 0.86, 0.5], wide: 0.25, irr: 0.3, collide: 0.4 });
// Rose bush: small leaves and blooms.
function blooms(g, lod, M, S) {
  const R = RNG(S.seed + 21), every = lod ? 3 : 1, k = lod ? 1.5 : 1; let i = 0;
  for (const l of M.leaves) {
    if (l.expo < 0.5 || l.p[1] < S.h * 0.4 || !R.chance(S.bloom)) continue; if (i++ % every) continue;
    const c = vmul(R.pick(S.petals), R.range(0.8, 1.1)), s = R.range(0.036, 0.052) * k, n = vnorm([l.sn[0], l.sn[1] + 0.3, l.sn[2]]), [r, u] = frame(n, [0.3, 1, 0.2]), o = vadd(l.p, vmul(n, 0.07)), ap = vadd(o, vmul(n, s * 0.6));
    const q = [vadd(o, vadd(vmul(r, -s), vmul(u, -s))), vadd(o, vadd(vmul(r, s), vmul(u, -s))), vadd(o, vadd(vmul(r, s), vmul(u, s))), vadd(o, vadd(vmul(r, -s), vmul(u, s)))];
    for (let e = 0; e < 4; e++) g.tri('cloth', q[e], q[(e + 1) % 4], ap, { color: c });
  }
}
tree('tree_rose_a', { ...SHRUB, species: 'rose', seed: 12, h: 1.15, r: 0.7, stems: 5, tr: 0.012, n: 70, cards: 70, cards1: 13, card: 0.42, tint: [0.55, 0.8, 0.4], extra: blooms, bloom: 0.75, petals: [hex(0xc2182c), hex(0xd6304a), hex(0xb01030)], collide: 0.3 });
tree('tree_rose_b', { ...SHRUB, species: 'rose', seed: 27, h: 1.0, r: 0.65, stems: 5, tr: 0.012, n: 66, cards: 66, cards1: 13, card: 0.4, tint: [0.6, 0.82, 0.42], extra: blooms, bloom: 0.7, petals: [hex(0xf2c6cf), hex(0xe89aae), hex(0xf6ead8)], collide: 0.3 });

// Vine mass for trellises. `top`: a 3 x 2 m slab lying on a pergola (origin = centre of the trellis plane, leaves 0..0.35 m above it,
// tendrils hanging below). `wall`: a 3 m wide, 2 m high sheet on a fence or wall trellis (origin at its foot, wall plane z = 0, leaves toward +z).
function vine(S) {
  const R = RNG(S.seed), tubes = [], raw = [], rnd = () => R() - 0.5;
  if (S.plane === 'top') {
    for (let i = 0; i < S.n; i++) {
      const hang = i % 5 === 0, x = rnd() * 2.75, z = rnd() * 1.75, y = hang ? R.range(-0.3, 0) : R.range(0.06, 0.3), a = R() * TAU;
      raw.push({ p: [x, y, z], a: [x, y, z], sz: R.range(0.55, 0.85), n: hang ? [Math.cos(a), 0.15, Math.sin(a)] : [rnd() * 0.8, 1, rnd() * 0.8], up: hang ? [rnd() * 0.5, -1, rnd() * 0.5] : [Math.cos(a), 0, Math.sin(a)], sn: vnorm([rnd() * 0.6, hang ? 0.5 : 1, rnd() * 0.6]), expo: hang ? R.range(0.25, 0.5) : clamp(0.5 + y * 1.5 + rnd() * 0.25, 0.3, 1), shape: 0 });
    }
    for (let i = 0; i < 3; i++) { const z = (i - 1) * 0.6 + rnd() * 0.2, pts = []; for (let k = 0; k <= 3; k++) pts.push([-1.45 + k * 0.95 + rnd() * 0.1, 0.03 + R() * 0.05, z + rnd() * 0.3]); tubes.push({ pts, radii: [0.03, 0.026, 0.02, 0.012], depth: 1 }); }
  } else {
    for (let i = 0; i < S.n; i++) {
      const x = rnd() * 2.8, y = 0.25 + 1.7 * R() ** 0.75, z = R.range(0.04, 0.26);
      raw.push({ p: [x, y, z], a: [x, y, z], sz: R.range(0.55, 0.85), n: [rnd() * 0.9, rnd() * 0.5 + 0.2, 1], up: [rnd() * 0.9, -0.8, 0.25], sn: vnorm([rnd() * 0.5, 0.5, 1]), expo: clamp(0.38 + y * 0.16 + z * 1.2 + rnd() * 0.25, 0.25, 1), shape: 0 });
    }
    for (let i = 0; i < 2; i++) { const x0 = (i ? 0.7 : -0.8) + rnd() * 0.3, pts = [[x0, -0.08, 0.05]]; for (let k = 1; k <= 3; k++) pts.push([x0 + rnd() * 0.5 * k, k * 0.6, 0.05 + R() * 0.05]); tubes.push({ pts, radii: [0.035, 0.03, 0.022, 0.012], depth: 1 }); }
  }
  return { tubes, raw };
}
function vineFar(g, M, S) {
  const o = g._buf('leaves'), c = [0, 0, 0]; for (const l of M.leaves) { c[0] += l.col[0] / M.leaves.length; c[1] += l.col[1] / M.leaves.length; c[2] += l.col[2] / M.leaves.length; }
  const top = S.plane === 'top', P = top ? [[-1.6, 0.15, 1.1], [1.6, 0.15, 1.1], [1.6, 0.15, -1.1], [-1.6, 0.15, -1.1]] : [[-1.6, 2.15, 0.12], [1.6, 2.15, 0.12], [1.6, 0.05, 0.12], [-1.6, 0.05, 0.12]], n = top ? [0, 1, 0] : [0, 0.45, 1], uv = WIDE[0];
  const id = P.map((q, i) => g._v(o, q[0], q[1], q[2], n[0], n[1], n[2], i === 0 || i === 3 ? uv[0] : uv[2], i < 2 ? uv[1] : uv[3], c)); g._tri(o, id[0], id[1], id[2]); g._tri(o, id[0], id[2], id[3]);
}
const VINE = { gen: vine, species: 'vine', bark: 'bark_dark', barkCol: [1.3, 1.15, 1.0], rad: [3, 3, 3, 3], limbs1: -1, far: vineFar, tint: [0.72, 0.95, 0.42], k1: 1.2, wide1: 0.5, pull1: 0, yellow: 0.3 };
tree('tree_vine_top', { ...VINE, seed: 4, plane: 'top', n: 105, cards: 105, cards1: 24, collide: 0, meta: { size: [3, 0.65, 2], collide: [0], crown: [1.5, -0.3, 0.35] } });
tree('tree_vine_wall', { ...VINE, seed: 10, plane: 'wall', n: 100, cards: 100, cards1: 24, collide: 0, meta: { size: [3, 2.1, 0.4], collide: [0], crown: [1.5, 0.1, 2.1] } });

// ------------------------------------------------------------------------------------------------ dense geometry: thuja, juniper, clipped globe, box hedge
// Bumpy surface of revolution in the opaque foliage skin. prof(t) -> [radius, y]. Creases are darker than bumps;
// o.flute pushes every other column in (frond plates).
function denseLathe(g, R, prof, rows, seg, o) {
  const buf = g._buf('tree_dense'), amp = o.amp ?? 0.1, P = [], B = []; let rMax = 0;
  for (let j = 0; j <= rows; j++) {
    const [r, y] = prof(j / rows), row = [], brow = []; rMax = Math.max(rMax, r);
    for (let k = 0; k < seg; k++) {
      const a = (k + (o.twist || 0) * j) / seg * TAU, b = (j === rows ? 0 : (R() - 0.5) * 2) + (o.flute ? (k % 2 ? -o.flute : o.flute) / amp : 0), rr = r * (1 + amp * b);
      row.push([Math.cos(a) * rr, y + (j && j < rows ? (R() - 0.5) * amp * 0.4 : 0), Math.sin(a) * rr]); brow.push(b);
    }
    P.push(row); B.push(brow);
  }
  const wrap = Math.max(1, Math.round(TAU * rMax * 0.8 / buf.tile[0])) * buf.tile[0], V = [];
  for (let j = 0; j <= rows; j++) {
    const row = [];
    for (let k = 0; k <= seg; k++) {
      const kk = k % seg, p = P[j][kk], tan = vsub(P[j][(kk + 1) % seg], P[j][(kk + seg - 1) % seg]), up = vsub(P[Math.min(rows, j + 1)][kk], P[Math.max(0, j - 1)][kk]);
      let n = vcross(up, tan); if (vlen(n) < 1e-6) n = [0, 1, 0]; n = vnorm(n); if (j === rows) n = vnorm([n[0] * 0.5, 1, n[2] * 0.5]);
      const sh = clamp(0.74 + 0.38 * B[j][kk] * (o.flute ? amp / (o.flute + amp) : 1), 0.42, 1.25) * mixf(o.low ?? 0.6, 1.08, Math.min(1, j / rows * 1.6));
      row.push(g._v(buf, p[0], p[1], p[2], n[0], n[1], n[2], k / seg * wrap, p[1], vmul(o.tint, sh)));
    }
    V.push(row);
  }
  for (let j = 0; j < rows; j++) for (let k = 0; k < seg; k++) { g._tri(buf, V[j][k], V[j + 1][k], V[j][k + 1]); g._tri(buf, V[j][k + 1], V[j + 1][k], V[j + 1][k + 1]); }
}
// Frond shell: tiers of pointed flaps growing up and out of a dark core, each overlapping the tier above (thuja, juniper).
// o: tiers, per (flaps in the widest tier), reach (tiers a flap spans), fin (share of flaps standing as radial vertical plates).
function fronds(g, R, prof, o) {
  const buf = g._buf('tree_dense'); let rMax = 0; for (let i = 0; i <= 10; i++) rMax = Math.max(rMax, prof(i / 10)[0]);
  for (let j = 0; j < o.tiers; j++) {
    const t = j / o.tiers, [r0, ya] = prof(t), [r1, yb] = prof(Math.min(1, t + o.reach / o.tiers)), n = Math.max(4, Math.round(o.per * (0.4 + 0.6 * r0 / rMax)));
    for (let k = 0; k < n; k++) {
      const a = (k + (j % 2) * 0.5 + (R() - 0.5) * 0.5) / n * TAU, c = Math.cos(a), s = Math.sin(a), fin = R.chance(o.fin || 0), w = TAU * r0 / n * (o.wide || 1.3) / 2, kc = R.range(0.82, 1.15);
      const tipR = r1 * 0.96 + r0 * (o.flare ?? 0.1) * R.range(0.3, 1.6), tipY = yb + (R() - 0.5) * 0.5 * (yb - ya) + (t > 0.85 ? 0.04 : 0), inR = r0 * (o.core || 0.7);
      const A = fin ? [c * r0 * 0.35, ya, s * r0 * 0.35] : [c * inR - s * w, ya, s * inR + c * w], B = fin ? [c * r0 * 1.02, ya + (yb - ya) * 0.15, s * r0 * 1.02] : [c * inR + s * w, ya, s * inR - c * w], T = [c * tipR, tipY, s * tipR];
      const nb = fin ? vnorm([c * 0.5 - s * 0.6, 0.35, s * 0.5 + c * 0.6]) : vnorm([c, 0.3, s]), nt = vnorm([c, 0.75, s]), cb = vmul(o.tint, 0.5 * kc * mixf(o.low ?? 0.65, 1, Math.min(1, t * 2))), ct = vmul(o.tint, 1.15 * kc);
      const i0 = g._v(buf, A[0], A[1], A[2], nb[0], nb[1], nb[2], 0, 0, cb), i1 = g._v(buf, B[0], B[1], B[2], nb[0], nb[1], nb[2], w * 2, 0, fin ? vlerp(cb, ct, 0.6) : cb), i2 = g._v(buf, T[0], T[1], T[2], nt[0], nt[1], nt[2], w, tipY - ya, ct);
      g._tri(buf, i0, i1, i2);
    }
  }
}
function conifer(name, S) {
  def(name, { kind: 'instance', lods: 3, size: [S.r * 2, S.h, S.r * 2], collide: [Math.round(S.r * 70) / 100], crown: [S.r, 0, S.h], species: S.species }, (g, lod) => {
    const R = RNG(S.seed), prof = (t) => [S.r * S.prof(t), (S.stem || 0) + t * (S.h - (S.stem || 0))];
    if (S.tiers) {                                                                                   // frond shell over a dark core
      denseLathe(g, R, (t) => { const q = prof(t); return [q[0] * [0.74, 0.86, 0.95][lod], q[1]]; }, lod === 0 ? 4 : lod === 1 ? 3 : 2, lod === 0 ? 6 : lod === 1 ? 5 : 4, { tint: vmul(S.tint, [0.5, 0.7, 0.85][lod]), amp: 0, low: 0.7 });
      if (lod < 2) fronds(g, R, prof, lod ? { ...S, tiers: 3, per: 6, wide: 1.8, reach: 1.3 } : S);
      return;
    }
    const rows = lod === 0 ? S.rows : lod === 1 ? 3 : 2, seg = lod === 0 ? S.seg : lod === 1 ? 6 : 4;
    denseLathe(g, R, prof, rows, seg, { tint: S.tint, amp: lod === 0 ? S.amp : S.amp * 0.4, flute: lod === 0 ? S.flute : 0, twist: lod === 0 ? S.twist : 0, low: S.low });
    if (lod) return;
    for (let i = 0; i < (S.fringe || 0); i++) {                                                      // sprigs over the clipped skin
      const t = R.range(0.08, 0.9), a = R() * TAU, r = S.r * S.prof(t) * 0.96, c = Math.cos(a), sn = Math.sin(a), len = R.range(0.3, 0.45) * (S.fr || 1), up = vnorm([c * 0.3 + (R() - 0.5) * 0.3, 1, sn * 0.3 + (R() - 0.5) * 0.3]), [rr, u] = frame(vnorm([c + (R() - 0.5), 0.2, sn + (R() - 0.5)]), up);
      card(g, { p: [c * r, t * S.h + len * 0.3, sn * r], r: rr, u, hw: len * 0.5, hh: len * 0.5, uv: CELL[i % 3], sn: vnorm([c, 0.6, sn]), col: vmul(S.leaf, R.range(0.8, 1.1) * mixf(0.65, 1, t)) });
    }
  });
}
// Oriental thuja (biota): egg-shaped, built of upright frond plates, yellowish green. Very common in forecourts.
conifer('tree_thuja_a', { species: 'thuja', seed: 1, h: 2.7, r: 0.85, tiers: 14, per: 21, reach: 2.6, fin: 0.4, flare: 0.07, wide: 1.5, tint: [1.15, 1.12, 0.8], prof: (t) => Math.sin(Math.PI * (0.08 + 0.92 * t) ** 0.8) ** 0.8 * 0.98 + 0.02 });
// Western thuja: narrow cone, fresh green.
conifer('tree_thuja_b', { species: 'thuja', seed: 7, h: 2.0, r: 0.55, tiers: 14, per: 16, reach: 2.0, fin: 0.15, flare: 0.08, wide: 1.5, tint: [0.85, 1.08, 0.85], prof: (t) => Math.min(1, 0.72 + t * 2.2) * (1 - t) ** 0.85 * 0.97 + 0.03 });
// Columnar juniper, blue-grey green, shaggy.
conifer('tree_juniper_a', { species: 'juniper', seed: 3, h: 3.8, r: 0.62, tiers: 20, per: 14, reach: 2.2, fin: 0.1, flare: 0.16, wide: 1.5, tint: [0.62, 0.9, 1.4], prof: (t) => Math.min(1, 0.6 + t * 3) * Math.min(1, (1 - t) * 2.2) ** 0.6 * 0.96 + 0.04 });
// Clipped globe, 1.5 m.
conifer('tree_globe_a', { species: 'globe', seed: 5, h: 1.5, r: 0.76, rows: 8, seg: 12, amp: 0.045, low: 0.5, tint: [0.8, 1.0, 0.85], fringe: 36, fr: 0.55, leaf: [0.3, 0.48, 0.22], prof: (t) => Math.sqrt(Math.max(0.0016, 1 - (2 * (0.06 + 0.94 * t) - 1) ** 2)) });

// Clipped box hedge segment: 2.5 m long (x), 0.5 m deep, 0.6 m high; both ends are flat so segments butt together.
def('tree_hedge_a', { kind: 'instance', lods: 3, size: [2.5, 0.6, 0.5], collide: [0.25], crown: [1.25, 0, 0.6], species: 'hedge', box: [2.5, 0.6, 0.5] }, (g, lod) => {
  const R = RNG(61), L = 2.5, tint = [0.8, 1.02, 0.8], leaf = [0.32, 0.5, 0.22], buf = g._buf('tree_dense'), nx = lod === 0 ? 8 : 1;
  const prof = lod === 0 ? [[0.25, 0], [0.262, 0.22], [0.258, 0.46], [0.225, 0.575], [0.1, 0.612], [-0.1, 0.612], [-0.225, 0.575], [-0.258, 0.46], [-0.262, 0.22], [-0.25, 0]] : [[0.25, 0], [0.25, 0.58], [-0.25, 0.58], [-0.25, 0]];   // [z, y]
  const m = prof.length, P = [], B = [];
  for (let i = 0; i <= nx; i++) { const row = [], brow = []; for (let s = 0; s < m; s++) { const e = lod || i === 0 || i === nx ? 0 : 1, b = (R() - 0.5) * 2; row.push([-L / 2 + L * i / nx + e * (R() - 0.5) * 0.08, prof[s][1] * (1 + (s > 0 && s < m - 1 ? e * b * 0.045 : 0)), prof[s][0] * (1 + e * b * 0.07)]); brow.push(b); } P.push(row); B.push(brow); }
  const V = [];
  for (let i = 0; i <= nx; i++) { const row = []; for (let s = 0; s < m; s++) {
    const p = P[i][s], dx = vsub(P[Math.min(nx, i + 1)][s], P[Math.max(0, i - 1)][s]), ds = vsub(P[i][Math.min(m - 1, s + 1)], P[i][Math.max(0, s - 1)]), n = vnorm(vcross(dx, ds));
    row.push(g._v(buf, p[0], p[1], p[2], n[0], n[1], n[2], p[0], s * 0.19, vmul(tint, (0.84 + 0.2 * B[i][s]) * (p[1] < 0.05 ? 0.5 : 1)))); } V.push(row); }
  for (let i = 0; i < nx; i++) for (let s = 0; s < m - 1; s++) { g._tri(buf, V[i][s], V[i + 1][s], V[i][s + 1]); g._tri(buf, V[i + 1][s], V[i + 1][s + 1], V[i][s + 1]); }
  for (const end of [0, nx]) {                                                                       // flat ends
    const sx = end ? 1 : -1, ids = P[end].map((p) => g._v(buf, p[0], p[1], p[2], sx, 0, 0, p[2], p[1], vmul(tint, 0.8)));
    for (let s = 1; s < m - 1; s++) { if (end) g._tri(buf, ids[0], ids[s + 1], ids[s]); else g._tri(buf, ids[0], ids[s], ids[s + 1]); }
  }
  if (lod) return;
  for (let i = 0; i < 34; i++) {                                                                     // stray shoots break the clipped outline
    const x = (R() - 0.5) * (L - 0.3), side = R.int(0, 2), z = side === 0 ? (R() - 0.5) * 0.4 : (side === 1 ? 0.24 : -0.24), y = side === 0 ? 0.6 : R.range(0.2, 0.55), out = side === 0 ? [0, 1, 0] : [0, 0.3, side === 1 ? 1 : -1];
    const n = vnorm([R() - 0.5, (R() - 0.5) * 0.6, R() - 0.5]), [r, u] = frame(n, vadd(out, [(R() - 0.5) * 0.8, 0, (R() - 0.5) * 0.3])), sz = R.range(0.1, 0.16);
    card(g, { p: vadd([x, y, z], vmul(u, sz * 0.55)), r, u, hw: sz, hh: sz, uv: CELL[R.int(0, 2)], sn: vnorm(vadd(out, [0, 0.6, 0])), col: vmul(leaf, R.range(0.85, 1.15)) });
  }
});

// ------------------------------------------------------------------------------------------------ weeds, dry grass
// Tuft of blades. S: n blades, h height, r radius, w blade width, c0 / c1 colour at base / tip (multipliers on the plain olive patch).
function tuft(g, lod, S, seed, ox = 0, oz = 0) {
  const R = RNG(seed), n = lod === 0 ? S.n : lod === 1 ? Math.max(3, Math.round(S.n * 0.18)) : 2, wk = lod === 0 ? 1 : lod === 1 ? 2.6 : 5;
  for (let i = 0; i < n; i++) {
    const a = R() * TAU, d = R() ** 0.7 * S.r * 0.55, bx = ox + Math.cos(a) * d, bz = oz + Math.sin(a) * d, h = S.h * R.range(0.45, 1), la = a + (R() - 0.5) * 1.4, lean = R.range(0.08, 0.5) * h, pa = la + Math.PI / 2 + (R() - 0.5), w = S.w * R.range(0.7, 1.3) * wk;
    const cx = Math.cos(la), cz = Math.sin(la), wx = Math.cos(pa) * w / 2, wz = Math.sin(pa) * w / 2, sn = vnorm([cx * 0.5, 1, cz * 0.5]), k = R.range(0.75, 1.15), c0 = vmul(S.c0, k), c1 = vmul(S.c1, k), cm = vlerp(c0, c1, 0.55);
    const mid = [bx + cx * lean * 0.3, h * 0.6, bz + cz * lean * 0.3], tip = [bx + cx * lean, h * (lod ? 1 : R.range(0.82, 1)), bz + cz * lean];
    if (lod) { blade(g, [bx - wx, 0, bz - wz], [bx + wx, 0, bz + wz], tip, sn, c0, c1); continue; }
    blade(g, [bx - wx, 0, bz - wz], [bx + wx, 0, bz + wz], mid, sn, c0, cm); blade(g, [mid[0] - wx * 0.45, mid[1] - 0.02, mid[2] - wz * 0.45], [mid[0] + wx * 0.45, mid[1] - 0.02, mid[2] + wz * 0.45], tip, sn, cm, c1);
  }
}
// A few small leaf sprays (weed leaves, dry seed heads).
function sprigs(g, lod, S, seed) {
  const R = RNG(seed), n = lod === 0 ? S.n : lod === 1 ? Math.max(2, Math.round(S.n * 0.2)) : 2, k = lod === 0 ? 1 : lod === 1 ? 1.9 : 2.6;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + R(), d = R() * S.r * (lod ? 0.3 : 0.6), y = S.y0 + R() * (S.y1 - S.y0), sz = R.range(0.75, 1.2) * S.sz * k / 2, out = [Math.cos(a), 0.2, Math.sin(a)];
    const nrm = lod === 2 ? [Math.cos(i * Math.PI / 2), 0, Math.sin(i * Math.PI / 2)] : vnorm([R() - 0.5 + out[0] * 0.3, R() * 0.9, R() - 0.5 + out[2] * 0.3]), [r, u] = frame(nrm, [out[0] * S.splay, 1, out[2] * S.splay]);
    card(g, { p: lod === 2 ? [0, sz, 0] : [Math.cos(a) * d, Math.max(sz * 0.9, y), Math.sin(a) * d], r, u, hw: sz, hh: sz, uv: CELL[i % 3], sn: vnorm([out[0] * 0.6, 1, out[2] * 0.6]), col: vmul(S.tint, R.range(0.8, 1.15) * mixf(0.6, 1, clamp(y / S.y1, 0, 1))) });
  }
}
const DRY = { c0: [0.95, 0.9, 1.2], c1: [1.5, 1.3, 1.9] }, GREEN = { c0: [0.3, 0.5, 0.5], c1: [0.6, 0.85, 0.8] }, STRAW = { c0: [1.1, 0.95, 1.3], c1: [1.75, 1.5, 2.0] };
const small = (name, size, species, build) => def(name, { kind: 'instance', lods: 3, size, collide: [0], crown: [size[0] / 2, 0, size[1]], species }, build);
small('tree_grass_a', [0.7, 0.45, 0.7], 'grass_dry', (g, lod) => tuft(g, lod, { n: 40, h: 0.45, r: 0.3, w: 0.034, ...DRY }, 101));
small('tree_grass_b', [1.0, 0.7, 1.0], 'grass_dry', (g, lod) => { tuft(g, lod, { n: 32, h: 0.7, r: 0.4, w: 0.036, ...STRAW }, 102); tuft(g, lod, { n: 16, h: 0.35, r: 0.5, w: 0.034, ...GREEN }, 103); });
small('tree_grass_c', [1.6, 0.5, 1.2], 'grass_dry', (g, lod) => { for (let i = 0; i < 3; i++) tuft(g, lod, { n: 18, h: 0.3 + i * 0.09, r: 0.3, w: 0.032, ...(i === 1 ? STRAW : DRY) }, 110 + i, (i - 1) * 0.5, (i % 2) * 0.35 - 0.15); });
small('tree_weed_a', [0.9, 0.7, 0.9], 'weed', (g, lod) => { sprigs(g, lod, { n: 11, r: 0.4, y0: 0.15, y1: 0.6, sz: 0.5, splay: 0.6, tint: [1.0, 1.05, 0.7] }, 121); if (lod < 2) tuft(g, lod, { n: 12, h: 0.4, r: 0.45, w: 0.034, ...GREEN }, 122); });
small('tree_weed_b', [0.8, 1.3, 0.8], 'weed_dry', (g, lod) => { tuft(g, lod, { n: 18, h: 1.25, r: 0.3, w: 0.03, ...STRAW }, 131); if (lod < 2) sprigs(g, lod, { n: 9, r: 0.35, y0: 0.5, y1: 1.15, sz: 0.34, splay: 0.3, tint: [2.0, 0.85, 0.5] }, 132); });
small('tree_weed_c', [1.2, 0.95, 1.2], 'weed', (g, lod) => { sprigs(g, lod, { n: 14, r: 0.55, y0: 0.2, y1: 0.85, sz: 0.6, splay: 0.5, tint: [0.95, 0.98, 0.62] }, 141); if (lod < 2) tuft(g, lod, { n: 10, h: 0.9, r: 0.5, w: 0.03, ...DRY }, 142); });

// ------------------------------------------------------------------------------------------------ stump with sawn rounds
def('tree_stump_a', { kind: 'instance', lods: 3, size: [2.3, 0.55, 1.9], collide: [0.42], crown: [0, 0, 0], species: 'stump' }, (g, lod) => {
  const R = RNG(88), seg = lod === 0 ? 10 : lod === 1 ? 5 : 3, cut = [2, 1.82, 1.45], ph = 1.3;
  const lobe = (i, a) => (i === 0 ? 1.18 : 1) * (1 + 0.1 * Math.sin(3 * a + ph) + 0.06 * Math.sin(5 * a + 0.4)), pts = lod ? [[0, -0.2, 0], [0.01, 0.5, 0.02]] : [[0, -0.2, 0], [0, 0.18, 0], [0.01, 0.5, 0.02]];
  tube(g, 'bark', pts, lod ? [0.5, 0.4] : [0.5, 0.41, 0.39], seg, { lobe, col: (i) => (i === 0 ? [0.8, 0.78, 0.72] : [1.1, 1.08, 1.02]) });
  disc(g, 'planks', pts[pts.length - 1], [0.03, 1, 0.04].map((v, i) => (i === 1 ? 0.999 : v)), [1, 0, 0], 0.39 * (lod ? 1.03 : 1), seg, cut, (a) => lobe(1, a));
  if (lod === 2) return;
  const rounds = [[0.95, 0.1, 0.5, 0.33, 0.42], [-0.75, 0.65, 2.1, 0.28, 0.45], [0.35, -0.85, 1.2, 0.3, 0.38], [1.35, -0.45, 2.9, 0.22, 0.5]];
  for (let i = 0; i < (lod ? 1 : rounds.length); i++) {
    const [x, z, yaw, r, len] = rounds[i], dx = Math.cos(yaw), dz = Math.sin(yaw), sg = lod ? 4 : 8, a = [x - dx * len / 2, r * 0.97, z - dz * len / 2], b = [x + dx * len / 2, r * 0.97, z + dz * len / 2];
    tube(g, 'bark', [a, b], [r, r * 0.97], sg, { col: [1.1, 1.08, 1.02] });
    disc(g, 'planks', b, [dx, 0, dz], [0, 1, 0], r * 0.97, sg, vmul(cut, R.range(0.85, 1.05))); disc(g, 'planks', a, [-dx, 0, -dz], [0, 1, 0], r, sg, vmul(cut, R.range(0.85, 1.05)));
  }
});
