// Cafe terraces and small car parks in front of shop fronts (owner, 2026-12-03). The world build (tools/world/s11_aprons.py)
// stores, per candidate building, the free ground in front of it (tile key `ap`: terrace and car park polygons, already clear
// of roads, kerbs, verges, other buildings, plots, water, trees, street objects, footpaths and the pavement's walking line).
// Here, once the building's blueprint is made, we know which unit a chain took, where its glass front and every door is, and
// lay out inside those polygons:
//   - a terrace (Sapi units and own buildings; other cafes / fast food only with room for 4+ tables and by a per-building
//     chance): deck tiles of 2.5 x 2.4 m against the glass, a table set and a parasol on each, a low planter line in front;
//   - a car park (Savatcha / Korzinka own stores and big mahalla units): a row of 2.5 x 5 m bays 2 m or more off the front,
//     as close to it as the free ground allows, a trolley shelter on the end bay nearer the door when a row has 6+.
// Door corridors (2.8 m wide, straight out from every outside door of the building) stay clear, and so does a gap to every
// wall, metro opening and object already placed in the tile. Everything goes into the tile's furniture list (stable ids
// `<building id>:<part>@x,y,z` like the furniture inside buildings), so the browser and the server's tile generator
// (tools/gamegen.mjs runs this same tile builder) derive the same collision from FURN footprints (gamedata.js).
// Pure and deterministic: no Math.random, the order follows the tile's building list.
import { PIECES, allLevels } from '../kit/grid.js';
import { LOOK } from '../kit/fam_retail.js';

const C = 1.5, PX = 2.5, PZ = 2.4, BAYW = 2.5, BAYD = 5.0;
const GLASSY = /_shop|retail_glass|retail_door|mkt_glass|win_tall/;
const CAFE_TRADES = new Set(['cafe', 'fastfood', 'lavash', 'pizza', 'bakery']);
const FOOD_CHAINS = { kfc: 'red', evos: 'green', oqtepa: 'terra', bellissimo: 'terra', feedup: 'red', maxway: 'cream', look: 'red' };
const CHAIRS = new Set(['white', 'red', 'yellow', 'black', 'wood', 'purple', 'cream', 'green', 'navy']);
export const APRON = { genericChance: 0.35, genericMin: 4, sapiMin: 2, sapiMax: 8, genericMax: 6, bayMin: 4, bayMax: 16, korzUnit: 90 };
export function hash01(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }

// what goes in front of a blueprint: [{ kind: 'terrace' | 'carpark', scheme, chairs, deck, min, max, edges: [[i, j], ...] }]
// (front edges: axis 0, outside toward +z, the unit's cell is (i, j - 1))
export function apronTargets(bp, bid) {
  const out = [], k0 = bp.basement ? 1 : 0, L = allLevels(bp)[k0]; if (!L) return out;
  const nx = bp.nx, front = new Map();
  for (const w of L.walls) { if (w[2] !== 0 || !(w[3] > 0)) continue; const P = PIECES[w[4]], n = Math.max(1, (P && P.cells) || 1); for (let t = 0; t < n; t++) front.set((w[0] + t) + ',' + w[1], w[4]); }
  const glassEdges = (keep) => [...front].filter(([k, n]) => { const [i, j] = k.split(',').map(Number); return GLASSY.test(n) && keep(i, j); }).map(([k]) => k.split(',').map(Number));
  const lucky = (bp.chainFronts || bp.tenants || bp.retail) && hash01(bid + ':terrace') < APRON.genericChance;
  const sapi = (edges) => ({ kind: 'terrace', scheme: 'sapi', chairs: 'cream', deck: 'wood', planter: 'black', min: APRON.sapiMin, max: APRON.sapiMax, edges });
  const generic = (edges, look, scheme) => { const L0 = LOOK[look] || {}; return { kind: 'terrace', scheme: scheme || ['cream', 'green', 'terra'][Math.floor(hash01(bid + ':parasol') * 3)],
    chairs: CHAIRS.has(L0.chairs) ? L0.chairs : 'white', deck: 'pavers', planter: 'wood', min: APRON.genericMin, max: APRON.genericMax, edges }; };
  if (bp.tenants) for (const t of bp.tenants) {
    const edges = glassEdges((i, j) => t.cells.has(i + (j - 1) * nx));
    if (!edges.length) continue;
    if (t.chain === 'safia') out.push(sapi(edges));
    else if ((t.chain === 'korzinka' || t.chain === 'havas') && t.cells.size * C * C >= APRON.korzUnit) out.push({ kind: 'carpark', edges });
    else if (lucky && (FOOD_CHAINS[t.chain] || /retail_unit_(cafe|bakery)$/.test(t.prog))) out.push(generic(edges, t.look, FOOD_CHAINS[t.chain]));
  }
  if (bp.chainFronts) for (const c of bp.chainFronts) {
    if (c.chain === 'safia') out.push(sapi(c.edges));
    else if (c.chain === 'korzinka') out.push({ kind: 'carpark', edges: c.edges });
  }
  if (bp.retail && CAFE_TRADES.has(bp.retail.trade)) {
    const edges = glassEdges(() => true);
    if (edges.length && bp.retail.look === 'sapi') out.push(sapi(edges));
    else if (edges.length && lucky) out.push(generic(edges, bp.retail.look, bp.retail.look === 'kefsi' || bp.retail.look === 'chicken' ? 'red' : null));
  }
  return out;
}
// door corridors in the grid frame: [x0, z0, x1, z1] straight out from every outside door of the ground floor
function corridors(bp) {
  const out = [], k0 = bp.basement ? 1 : 0, L = allLevels(bp)[k0]; if (!L) return out; const R = 25, M = 0.65;
  for (const w of L.walls) {
    const P = PIECES[w[4]]; if (!P || P.open !== 'door' || !w[3]) continue; const n = Math.max(1, P.cells || 1), [i, j, ax, f] = w;
    if (ax === 0) out.push([i * C - M, f > 0 ? j * C : j * C - R, (i + n) * C + M, f > 0 ? j * C + R : j * C]);
    else out.push([f > 0 ? i * C : i * C - R, j * C - M, f > 0 ? i * C + R : i * C, (j + n) * C + M]);
  }
  // raised ground floors (grid.js bp.terraces = [[x0, x1, z, d]]): the stone terrace and its steps (0.3 m treads) stay clear
  const b = bp.base ?? 0.15;
  if (bp.terraces && b >= 0.2) for (const [x0, x1, z, d] of bp.terraces) out.push([x0 - 0.3, z - 0.3, x1 + 0.3, z + Math.max(0, d) + Math.max(1, Math.round(b / 0.15)) * 0.3 + 0.3]);
  return out;
}
// runs of contiguous front edges on one row: [{ i0, i1, j }]
function runsOf(edges) {
  const s = edges.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]), out = [];
  for (const [i, j] of s) { const r = out[out.length - 1]; if (r && r.j === j && r.i1 === i - 1) r.i1 = i; else if (!(r && r.j === j && i >= r.i0 && i <= r.i1)) out.push({ i0: i, i1: i, j }); }
  return out;
}
const inRing = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1]; if ((zi > z) !== (zj > z) && x < xi + (z - zi) * (xj - xi) / (zj - zi)) c = !c; } return c; };
const inPolys = (P, x, z) => { for (const p of P) if (inRing(p[0], x, z)) { let hole = false; for (let h = 1; h < p.length; h++) if (inRing(p[h], x, z)) { hole = true; break; } if (!hole) return true; } return false; };
const segRect = (x0, z0, x1, z1, a, b, c, d) => {          // segment a,b - c,d touches the rectangle?
  if (Math.max(a, c) < x0 || Math.min(a, c) > x1 || Math.max(b, d) < z0 || Math.min(b, d) > z1) return false;
  const inR = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1; if (inR(a, b) || inR(c, d)) return true;
  const cr = (px, pz, qx, qz, rx, rz, sx, sz) => { const o = (ax, az, bx, bz, cx, cz) => Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax)); return o(px, pz, qx, qz, rx, rz) !== o(px, pz, qx, qz, sx, sz) && o(rx, rz, sx, sz, px, pz) !== o(rx, rz, sx, sz, qx, qz); };
  return cr(a, b, c, d, x0, z0, x1, z0) || cr(a, b, c, d, x1, z0, x1, z1) || cr(a, b, c, d, x1, z1, x0, z1) || cr(a, b, c, d, x0, z1, x0, z0);
};

// One building. ap = [b index, terrace polys, car park polys] (tile-local dm); mat = the building's matrix (tile-local);
// ctx = { H(x, z) ground, onWalk(x, z), segs (tile-local flat, 7 per wall), holes (world rectangles, 6 per), ox, oz, taken: [x, z, r ...],
// gone }. Returns { furniture: [{ n, p, yaw, id }], terraces, bays }.
export function apronLayout(bp, bid, mat, ap, ctx) {
  const res = { furniture: [], terraces: 0, tables: 0, bays: 0, carparks: 0 };
  const T = apronTargets(bp, bid); if (!T.length) return res;
  const c = mat[0], s = mat[2], tx = mat[3], tz = mat[11], yaw = Math.atan2(s, c);
  const W = (x, z) => [c * x + s * z + tx, -s * x + c * z + tz];                          // grid frame -> tile-local
  const G = (x, z) => [c * (x - tx) - s * (z - tz), s * (x - tx) + c * (z - tz)];          // tile-local -> grid frame
  const conv = (polys) => (polys || []).map((p) => p.map((r) => { const o = []; for (let i = 0; i + 1 < r.length; i += 2) o.push(...G(r[i] / 10, r[i + 1] / 10)); return o; }));
  const PT = conv(ap[1]), PC = conv(ap[2]);
  for (const P of [PT, PC]) { P.edges = []; for (const p of P) for (const r of p) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) P.edges.push(r[j], r[j + 1], r[i], r[i + 1]); }
  let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9;
  for (const P of [ap[1], ap[2]]) for (const p of P || []) for (let i = 0; i + 1 < p[0].length; i += 2) { const x = p[0][i] / 10, z = p[0][i + 1] / 10; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
  const segs = [], S = ctx.segs || [];
  for (let i = 0; i < S.length; i += 7) { if (Math.max(S[i], S[i + 2]) < bx0 - 1 || Math.min(S[i], S[i + 2]) > bx1 + 1 || Math.max(S[i + 1], S[i + 3]) < bz0 - 1 || Math.min(S[i + 1], S[i + 3]) > bz1 + 1) continue; segs.push(...G(S[i], S[i + 1]), ...G(S[i + 2], S[i + 3])); }
  const holes = []; const HO = ctx.holes || [];
  for (let i = 0; i < HO.length; i += 6) { const x = HO[i] - ctx.ox, z = HO[i + 1] - ctx.oz; if (x < bx0 - 30 || x > bx1 + 30 || z < bz0 - 30 || z > bz1 + 30) continue; holes.push([x, z, HO[i + 2], HO[i + 3], HO[i + 4] + 0.8, HO[i + 5] + 0.8]); }
  const cor = corridors(bp);
  // a rectangle in the grid frame is usable: inside the polygons (9 points), no corridor, no wall, no hole, in the tile, not taken
  const ok = (P, x0, z0, x1, z1, tk = true) => {
    if (!inPolys(P, (x0 + x1) / 2, (z0 + z1) / 2)) return false;                                  // inside: the centre is, and no edge of the
    const E = P.edges; for (let i = 0; i < E.length; i += 4) if (segRect(x0, z0, x1, z1, E[i], E[i + 1], E[i + 2], E[i + 3])) return false;   // free ground crosses the rectangle
    for (const r of cor) if (x0 < r[2] && x1 > r[0] && z0 < r[3] && z1 > r[1]) return false;
    for (let i = 0; i < segs.length; i += 4) if (segRect(x0 - 0.15, z0 - 0.15, x1 + 0.15, z1 + 0.15, segs[i], segs[i + 1], segs[i + 2], segs[i + 3])) return false;
    const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [(x0 + x1) / 2, (z0 + z1) / 2]].map(([x, z]) => W(x, z));
    for (const [x, z] of corners) {
      if (x < 0.3 || z < 0.3 || x > 255.7 || z > 255.7 || (ctx.inFoot && ctx.inFoot(x, z))) return false;
      for (const h of holes) { const dx = x - h[0], dz = z - h[1]; if (Math.abs(dx * h[2] + dz * h[3]) < h[4] && Math.abs(-dx * h[3] + dz * h[2]) < h[5]) return false; }
    }
    if (tk) { const [mx, mz] = corners[4], rr = Math.hypot(x1 - x0, z1 - z0) / 2; const K = ctx.taken; for (let i = 0; i < K.length; i += 3) if (Math.hypot(mx - K[i], mz - K[i + 1]) < rr + K[i + 2] - 0.4) return false; }
    let lo = 1e9, hi = -1e9; for (const [x, z] of corners) { const y = ctx.H(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return hi - lo <= 0.3 ? { lo, hi, corners } : false;
  };
  const put = (n, x, y, z, a = 0) => {
    const [wx, wz] = W(x, z), id = bid + ':' + n + '@' + Math.round(wx * 10) + ',' + Math.round(y * 10) + ',' + Math.round(wz * 10);
    if (ctx.gone && ctx.gone[id]) return; res.furniture.push({ n, p: [wx, y, wz], yaw: yaw + a, id, apron: 1 });
  };
  const take = (x0, z0, x1, z1) => { const [mx, mz] = W((x0 + x1) / 2, (z0 + z1) / 2); ctx.taken.push(mx, mz, Math.hypot(x1 - x0, z1 - z0) / 2); };
  // ---- terraces
  for (const t of T) {
    if (t.kind !== 'terrace' || !PT.length) continue;
    const runs = runsOf(t.edges).sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0) || a.i0 - b.i0); if (!runs.length) continue;
    const r = runs[0], ext = t.scheme === 'sapi' ? PX : 0, xa = r.i0 * C - ext, xb = (r.i1 + 1) * C + ext, zf = r.j * C + 0.35, xc = (r.i0 + r.i1 + 1) * C / 2;
    // columns: the front (one slot wider each side for Sapi) less the door corridors, packed toward the unit's middle
    const cut = cor.filter((q) => q[1] < zf + 2 * PZ && q[3] > zf).map((q) => [q[0], q[2]]).sort((p, q) => p[0] - q[0]);
    const free = []; let x = xa; for (const [u0, u1] of cut) { if (u0 > x) free.push([x, Math.min(u0, xb)]); x = Math.max(x, u1); if (x >= xb) break; } if (x < xb) free.push([x, xb]);
    const cols = [];
    for (const [u0, u1] of free) { const n = Math.floor((u1 - u0 + 1e-6) / PX); if (!n) continue;
      const start = u1 <= xc ? u1 - n * PX : u0 >= xc ? u0 : u0 + (u1 - u0 - n * PX) / 2; for (let k = 0; k < n; k++) cols.push(start + k * PX); }
    const slots = [];
    for (let row = 0; row < 2; row++) cols.forEach((x0, k) => { const z0 = zf + row * PZ, g = ok(PT, x0, z0, x0 + PX, z0 + PZ); if (g) slots.push({ row, k, x0, z0, g }); });
    let keep = slots.filter((q) => q.row === 0 || slots.some((p) => p.row === 0 && p.k === q.k));     // a second row only behind a first
    keep.sort((a, b) => a.row - b.row || Math.abs(a.x0 + PX / 2 - xc) - Math.abs(b.x0 + PX / 2 - xc) || a.x0 - b.x0); keep = keep.slice(0, t.max);
    if (keep.length < t.min) continue;
    let lo = 1e9, hi = -1e9; for (const q of keep) for (const [x, z] of q.g.corners) { const y = ctx.H(x, z) + (ctx.onWalk(x, z) ? 0.15 : 0); lo = Math.min(lo, q.g.lo); hi = Math.max(hi, y); }
    const flat = hi - lo <= 0.3;
    for (const q of keep) {
      const x = q.x0 + PX / 2, z = q.z0 + PZ / 2;
      let y = hi; if (!flat) { y = -1e9; for (const [cx, cz] of q.g.corners) y = Math.max(y, ctx.H(cx, cz) + (ctx.onWalk(cx, cz) ? 0.15 : 0)); }
      put('terrace_deck_' + t.deck, x, y, z);
      const round = t.scheme === 'sapi' && (q.k + q.row) % 3 === 2;
      put(round ? 'retail_round2_black' : 'retail_t4_' + t.chairs, x, y + 0.05, z, round ? Math.PI / 2 : 0);
      put('terrace_parasol_' + t.scheme, x, y + 0.05, z);
      take(q.x0, q.z0, q.x0 + PX, q.z0 + PZ);
    }
    // the planter line along the outer edge of the outermost slots (three tables or more)
    if (keep.length >= 3) for (const q of keep) {
      if (keep.some((p) => p.k === q.k && p.row === q.row + 1)) continue;
      const x = q.x0 + PX / 2, z0 = q.z0 + PZ + 0.05, g = ok(PT, x - 0.75, z0, x + 0.75, z0 + 0.45, false);
      if (!g) continue; let y = -1e9; for (const [cx, cz] of g.corners) y = Math.max(y, ctx.H(cx, cz) + (ctx.onWalk(cx, cz) ? 0.15 : 0));
      put('terrace_planter_' + t.planter, x, y - 0.02, z0 + 0.225); take(x - 0.75, z0, x + 0.75, z0 + 0.45);
    }
    res.terraces++; res.tables += keep.length;
  }
  // ---- car parks: one row of bays for all of the chain's front, the depth with the most bays (then the nearest)
  const cp = T.filter((t) => t.kind === 'carpark');
  if (cp.length && PC.length) {
    const runs = runsOf(cp.flatMap((t) => t.edges)); runs.sort((a, b) => b.i1 - b.i0 - (a.i1 - a.i0) || a.i0 - b.i0);
    const r = runs[0], xa = Math.min(...runs.map((q) => q.i0)) * C - 6, xb = (Math.max(...runs.map((q) => q.i1)) + 1) * C + 6, zf = Math.max(...runs.map((q) => q.j)) * C + 0.125, xm = (r.i0 + r.i1 + 1) * C / 2;
    let best = null;
    for (let z0 = zf + 2.0; z0 <= zf + 12.01; z0 += 0.5) for (const off of [0, 0.8, 1.6]) {
      const bays = []; for (let x = xa + off; x + BAYW <= xb; x += BAYW) { const g = ok(PC, x, z0, x + BAYW, z0 + BAYD); if (g) bays.push({ x, g }); }
      const groups = []; for (const b of bays) { const gr = groups[groups.length - 1]; if (gr && Math.abs(gr[gr.length - 1].x + BAYW - b.x) < 0.01) gr.push(b); else groups.push([b]); }
      const good = groups.filter((gr) => gr.length >= 3), n = good.reduce((a, gr) => a + gr.length, 0);
      if (n >= APRON.bayMin && (!best || n > best.n)) best = { n, z0, good };
    }
    if (best) {
      let all = best.good.flat().sort((a, b) => Math.abs(a.x + BAYW / 2 - xm) - Math.abs(b.x + BAYW / 2 - xm) || a.x - b.x).slice(0, APRON.bayMax).sort((a, b) => a.x - b.x);
      const groups = []; for (const b of all) { const gr = groups[groups.length - 1]; if (gr && Math.abs(gr[gr.length - 1].x + BAYW - b.x) < 0.01) gr.push(b); else groups.push([b]); }
      const z = best.z0 + BAYD / 2; let n = 0;
      for (const gr of groups.filter((g) => g.length >= 3)) {
        gr.forEach((b, q) => { put(q === gr.length - 1 ? 'cp_bay_end' : 'cp_bay', b.x + BAYW / 2, b.g.hi + 0.01, z); take(b.x, best.z0, b.x + BAYW, best.z0 + BAYD); n++; });
      }
      // trolley shelter: the end bay of the longest group (6+ bays) nearer the door holds it
      const gl = groups.filter((g) => g.length >= 6).sort((a, b) => b.length - a.length || a[0].x - b[0].x)[0];
      if (gl) { const e = [gl[0], gl[gl.length - 1]].sort((a, b) => Math.abs(a.x + BAYW / 2 - xm) - Math.abs(b.x + BAYW / 2 - xm))[0]; put('cp_trolley', e.x + BAYW / 2, e.g.hi + 0.04, z); }
      if (n) { res.carparks++; res.bays += n; }
    }
  }
  return res;
}

// Every candidate building of a tile, in the order of the tile's building list. list = [{ bp, bid, mat, ap }];
// env = { H, segs (metro entrance walls, tile-local), holes, ox, oz, inFoot(x, z) (a building body of this tile), gone }.
export function apronTile(json, list, env) {
  const sw = (json.sw || []).map((p) => p.map((r) => r.map((v) => v / 10)));
  const onWalk = (x, z) => inPolys(sw, x, z);
  const ctx = { ...env, onWalk, taken: [] }, out = { furniture: [], terraces: 0, tables: 0, carparks: 0, bays: 0 };
  for (const { bp, bid, mat, ap } of list) {
    const r = apronLayout(bp, bid, mat, ap, ctx);
    out.furniture.push(...r.furniture); out.terraces += r.terraces; out.tables += r.tables; out.carparks += r.carparks; out.bays += r.bays;
  }
  return out;
}
