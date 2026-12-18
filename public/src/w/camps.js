// Abandoned survivor camps (owner, 2026-12-16: "Add some survivors leftover in tunnels and open spaces in map"): bedding round a
// cold fire ring, a crate and a bag with what they left (loot camp_crate / camp_bag), sometimes a dead survivor under a blanket
// (corpse_survivor), on the surface a tarp lean-to over one bed. In metro tunnels (on the track bed), on station platforms and in
// open ground on the surface (grass, bare earth, woods, courtyards: parks, yards, waste ground, under bridges; inside the
// quarantine line, insideLine), never on roads,
// footpaths, in buildings or plots, in water or over anything already there. A few per district: CAMPS.* is the chance per tile.
//
// Pure and deterministic, from the tile key only (no Math.random, no world seed): the tile builder calls campTile after everything
// else of the tile is placed, so the browser and the server's tile generator (tools/gamegen.mjs runs this same builder) get the same
// camps. The items are tile furniture records (stable ids `camp:<part>@x,y,z` in world decimetres; dismantled ones, S.gone, are
// left out) and their collision and containers come from FURN in gamedata.js like any other furniture. Generated once: the world
// keeps them (containers are rolled and stored by the server).
import { FURN } from '../kit/furniture.js';

export const CAMPS = { surface: 0.012, tunnel: 0.2, station: 0.5, body: 0.35, tarp: 0.6 };
const TILE = 256, CELL = 2, NA = 131, OPEN = new Set([0, 1, 2, 11]);          // earth, grass, wood, yard (tilebuild.js COVER)

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// layouts in the camp's frame: a along its axis, u across; long items lie along a ('a') or across ('u')
// [part, a, u, lies, required]
const LINE = [['camp_firering', 0, 0, 'a', 1], ['camp_bedroll', -1.75, 0, 'a', 1], ['camp_mattress|camp_bedroll', 1.75, 0, 'a', 0], ['camp_crate', 3.4, 0, 'a', 1], ['camp_bag', -3.25, 0, 'u', 0], ['camp_body', 5.1, 0, 'a', 0]];
const CLUSTER = [['camp_firering', 0, 0, 'a', 1], ['camp_bedroll', 0, 1.4, 'a', 1], ['camp_mattress|camp_bedroll', 0, -1.45, 'a', 0], ['camp_crate', 1.95, 0, 'u', 1], ['camp_bag', -1.75, 0.3, 'u', 0], ['camp_body', 3.3, -1.5, 'u', 0], ['camp_tarp', 0, 1.45, 't', 0]];

// Surface camps stay inside the quarantine line (world/meta.json boundary, flat [x, z, ...] in world metres) and LINE_GAP m
// away from it: nobody camps in the soldiers' field of fire. A tile far from the line is tested once; without a boundary all
// ground counts (offline tools).
const LINE_GAP = 20;
function insideLine(B, ox, oz) {
  if (!B || B.length < 6) return () => true;
  const n = B.length / 2, d2 = (x, z) => { let m = Infinity; for (let i = 0, j = n - 1; i < n; j = i++) { const ax = B[j * 2], az = B[j * 2 + 1], ex = B[i * 2] - ax, ez = B[i * 2 + 1] - az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), qx = ax + ex * t - x, qz = az + ez * t - z; m = Math.min(m, qx * qx + qz * qz); } return m; };
  const inPoly = (x, z) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = B[i * 2], zi = B[i * 2 + 1], xj = B[j * 2], zj = B[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const cx = ox + TILE / 2, cz = oz + TILE / 2, far = TILE * 0.71 + LINE_GAP;
  if (inPoly(cx, cz) && d2(cx, cz) > far * far) return () => true;          // the whole tile is well inside
  return (x, z) => inPoly(ox + x, oz + z) && d2(ox + x, oz + z) > LINE_GAP * LINE_GAP;
}

// rectangle of a part at (x, z) turned by yaw, grown by m: the four corners
function corners(n, x, z, yaw, m = 0) {
  const [w, d] = FURN[n], c = Math.cos(yaw), s = Math.sin(yaw), hw = w / 2 + m, hd = d / 2 + m, out = [];
  for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) out.push([x + u * c + v * s, z - u * s + v * c]);
  return out;
}
const segHitsRect = (P, x0, z0, x1, z1, r) => {          // segment within r of the convex quad P
  for (let t = 0; t <= 1.0001; t += 0.1) { const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (inQuad(P, x, z, r)) return true; }
  return false;
};
function inQuad(P, x, z, r = 0) {                         // point inside the quad grown by r (edges as half-planes)
  for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1;
    if (((x - a[0]) * ez - (z - a[1]) * ex) / l > r) return false; }
  return true;
}

// env: { tx, tz, ox, oz, H(x, z) ground (tile-local), cover (Uint8Array NA x NA or null), json, phys { segs, floors, ramps, zmet } (tile-local),
//        holes (world rects, 6 per), inFoot(x, z), furniture (records so far, tile-local p), gone }
export function campTile(env) {
  const key = env.tx + '_' + env.tz, out = { furniture: [], camps: [] };
  const R = rng(hashStr(key + ':camps')), P = env.phys || { segs: [], floors: [], ramps: [], zmet: [] };
  // obstacles in an 8 m grid: walls (with their heights), furniture footprints, trunks and street objects
  const GS = 8, grid = new Map(), gk = (i, j) => i * 1024 + j;
  const put = (o, x0, z0, x1, z1) => { for (let i = Math.floor(Math.min(x0, x1) / GS); i <= Math.floor(Math.max(x0, x1) / GS); i++) for (let j = Math.floor(Math.min(z0, z1) / GS); j <= Math.floor(Math.max(z0, z1) / GS); j++) { const k = gk(i, j); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(o); } };
  const near = (x, z, r) => { const s = new Set(); for (let i = Math.floor((x - r) / GS); i <= Math.floor((x + r) / GS); i++) for (let j = Math.floor((z - r) / GS); j <= Math.floor((z + r) / GS); j++) for (const o of grid.get(gk(i, j)) || []) s.add(o); return s; };
  const S = P.segs || []; for (let i = 0; i < S.length; i += 7) put({ seg: [S[i], S[i + 1], S[i + 2], S[i + 3]], y0: S[i + 4], y1: S[i + 5] }, S[i] - 0.2, S[i + 1] - 0.2, S[i + 2] + 0.2, S[i + 3] + 0.2);
  for (const f of env.furniture || []) { if (!FURN[f.n]) continue; const q = corners(f.n, f.p[0], f.p[2], f.yaw); put({ quad: q, y: f.p[1] }, Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1])), Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))); }
  const J = env.json || {}, T = J.t || []; for (let i = 0; i < T.length; i += 4) { const x = T[i + 1] / 10, z = T[i + 2] / 10; put({ pt: [x, z], r: 1.0 }, x - 1, z - 1, x + 1, z + 1); }
  const SF = J.f || []; for (let i = 0; i < SF.length; i += 4) { const x = SF[i + 1] / 10, z = SF[i + 2] / 10; put({ pt: [x, z], r: 1.2 }, x - 1.2, z - 1.2, x + 1.2, z + 1.2); }
  const ramps = []; const RA = P.ramps || []; for (let i = 0; i < RA.length; i += 9) ramps.push(RA.slice(i, i + 9));
  const floors = []; const FL = P.floors || []; for (let i = 0; i < FL.length; i += 7) floors.push([...FL.slice(i, i + 7), 0, 0]);
  const surfs = floors.concat(ramps);
  const holes = []; const HO = env.holes || []; for (let i = 0; i < HO.length; i += 6) holes.push([HO[i] - env.ox, HO[i + 1] - env.oz, HO[i + 2], HO[i + 3], HO[i + 4] + 1.0, HO[i + 5] + 1.0]);
  // roads (s3streets.go r: [cls, width_dm, flags (1 bridge, 4 tunnel), lanes, name, [x, z, y_cm ...]]) and 3.5 m beside them; tunnels
  // are underground; under a bridge deck is fine where there is headroom (the deck's height kept per piece)
  const roads = []; for (const r of J.r || []) { if (r[2] & 4) continue; const w = (r[1] || 0) / 10, p = r[5] || [], br = r[2] & 1;
    for (let i = 0; i + 5 < p.length; i += 3) roads.push([p[i] / 10, p[i + 1] / 10, p[i + 3] / 10, p[i + 4] / 10, w / 2 + 3.5, br ? Math.min(p[i + 2], p[i + 5]) / 100 : null]); }
  const walks = (J.sw || []).map((p) => p.map((r) => r.map((v) => v / 10)));
  const inPoly = (pts, x, z) => { let c = false; for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1]; if ((zi > z) !== (zj > z) && x < xi + (z - zi) * (xj - xi) / (zj - zi)) c = !c; } return c; };
  const onWalk = (x, z) => walks.some((poly) => poly.some((ring) => ring.length >= 6 && inPoly(ring, x, z)));
  const water = (J.w || []).map((w) => { const ring = w[2], pts = []; for (let i = 0; i < ring.length; i += 3) pts.push(ring[i] / 10, ring[i + 1] / 10); return pts; });
  const segD2 = (px, pz, x0, z0, x1, z1) => { const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / l2)), qx = x0 + dx * t - px, qz = z0 + dz * t - pz; return qx * qx + qz * qz; };
  const coverAt = (x, z) => { if (!env.cover) return -1; const i = Math.round(x / CELL) + 1, j = Math.round(z / CELL) + 1; return i < 0 || j < 0 || i >= NA || j >= NA ? -1 : env.cover[j * NA + i]; };
  const surfAt = (x, z, y) => {                           // a floor or a gentle ramp at (x, z) within 0.3 m of y: its height, else NaN
    for (const s of surfs) { const dx = x - s[0], dz = z - s[1], lx = dx * s[2] + dz * s[3], lz = -dx * s[3] + dz * s[2]; if (Math.abs(lx) > s[4] || Math.abs(lz) > s[5]) continue;
      const g = Math.hypot(s[7], s[8]), h = s[6] + dx * s[7] + dz * s[8]; if (g < 0.08 && Math.abs(h - y) < 0.3) return h; }
    return NaN;
  };
  const stairNear = (x, z, y, r) => ramps.some((s) => Math.hypot(s[7], s[8]) > 0.1 && Math.abs(s[6] - y) < 6 && Math.abs((x - s[0]) * s[2] + (z - s[1]) * s[3]) < s[4] + r && Math.abs(-(x - s[0]) * s[3] + (z - s[1]) * s[2]) < s[5] + r);

  // one item: free where it would stand? (surface: open ground; under: on the metro's floors). Returns its y or NaN.
  const fits = (n, x, z, yaw, y0, under, taken) => {
    const q = corners(n, x, z, yaw, 0.05), qm = corners(n, x, z, yaw, 0.35), xs = q.map((p) => p[0]), zs = q.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    if (!under && (x0 < 6 || z0 < 6 || x1 > TILE - 6 || z1 > TILE - 6)) return NaN;
    if (x0 < 0.5 || z0 < 0.5 || x1 > TILE - 0.5 || z1 > TILE - 0.5) return NaN;
    let y = y0;
    const pts = []; for (let a = 0; a <= 1.0001; a += 0.25) for (let b = 0; b <= 1.0001; b += 0.25) { const p = q[0], u = [q[1][0] - p[0], q[1][1] - p[1]], v = [q[3][0] - p[0], q[3][1] - p[1]]; pts.push([p[0] + u[0] * a + v[0] * b, p[1] + u[1] * a + v[1] * b]); }
    if (under) {
      for (const [px, pz] of pts) { const h = surfAt(px, pz, y0); if (Number.isNaN(h)) return NaN; }
      y = surfAt(x, z, y0); if (Number.isNaN(y) || stairNear(x, z, y, 3)) return NaN;
    } else {
      let lo = 1e9, hi = -1e9;
      for (const [px, pz] of [...pts, ...qm]) {
        if (!OPEN.has(coverAt(px, pz)) || (env.inFoot && env.inFoot(px, pz)) || onWalk(px, pz)) return NaN;
        for (const h of holes) { const dx = px - h[0], dz = pz - h[1]; if (Math.abs(dx * h[2] + dz * h[3]) < h[4] && Math.abs(-dx * h[3] + dz * h[2]) < h[5]) return NaN; }
        for (const w of water) if (inPoly(w, px, pz)) return NaN;
        const g = env.H(px, pz); lo = Math.min(lo, g); hi = Math.max(hi, g);
      }
      if (hi - lo > 0.35 || Math.abs(env.H(x, z) - y0) > 0.6) return NaN;
      y = env.H(x, z);
      for (const r of roads) if (segD2(x, z, r[0], r[1], r[2], r[3]) < (r[4] + Math.max(x1 - x0, z1 - z0) / 2) ** 2 && !(r[5] !== null && r[5] - y > 4)) return NaN;
    }
    for (const o of near((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + 1.5)) {
      if (o.seg) { if (o.y1 < y + 0.05 || o.y0 > y + 2.2) continue; if (segHitsRect(q, ...o.seg, 0.3)) return NaN; }
      else if (o.quad) { if (Math.abs(o.y - y) > 2) continue; if (o.quad.some((p) => inQuad(qm, p[0], p[1])) || q.some((p) => inQuad(o.quad, p[0], p[1], 0.3))) return NaN; }
      else if (o.pt) { if (inQuad(q, o.pt[0], o.pt[1], o.r)) return NaN; }
    }
    for (const t of taken) if (t.some((p) => inQuad(q, p[0], p[1])) || q.some((p) => inQuad(t, p[0], p[1]))) return NaN;
    return y;
  };
  // a whole camp at (cx, cz) along (ax, az): every required item must fit, the others where they do
  const camp = (cx, cz, cy, ax, az, layout, under, h) => {
    const rnd = rng(h), items = [], taken = [];
    for (const [names, a, u, lies, req] of layout) {
      let n = names.split('|')[rnd() < 0.5 ? 0 : names.split('|').length - 1];
      if (n === 'camp_body' && rnd() >= CAMPS.body) continue;
      if (n === 'camp_tarp' && (under || rnd() >= CAMPS.tarp)) continue;
      const x = cx + ax * a - az * u, z = cz + az * a + ax * u;
      // a part's local z (its long side) along the camp axis ('a'), across it ('u'), or the tarp's open side toward the fire ('t')
      let yaw = lies === 'a' ? Math.atan2(ax, az) : lies === 'u' ? Math.atan2(-az, ax) : Math.atan2(az * Math.sign(u || 1), -ax * Math.sign(u || 1));
      if (n === 'camp_firering' || n === 'camp_crate' || n === 'camp_bag') yaw += (rnd() - 0.5) * (under ? 0.2 : 0.6);
      const y = fits(n, x, z, yaw, cy, under, n === 'camp_tarp' ? [] : taken);
      if (Number.isNaN(y)) { if (req) return null; continue; }
      if (n !== 'camp_tarp') taken.push(corners(n, x, z, yaw, 0.02));
      items.push({ n, p: [x, y + (n === 'camp_tarp' ? 0 : 0.01), z], yaw });
    }
    return items;
  };
  const add = (items, kind) => {
    for (const f of items) {
      const id = 'camp:' + f.n + '@' + Math.round((f.p[0] + env.ox) * 10) + ',' + Math.round(f.p[1] * 10) + ',' + Math.round((f.p[2] + env.oz) * 10);
      if (!(env.gone && env.gone[id])) out.furniture.push({ ...f, id });
    }
    out.camps.push({ kind, x: items[0].p[0] + env.ox, y: items[0].p[1], z: items[0].p[2] + env.oz, n: items.length });
  };
  // the camp's axis underground: along the nearest long wall (a tunnel's lining, the platform edge)
  const axisAt = (x, z, y) => { let best = 1e9, dir = null;
    for (const o of near(x, z, 6)) { if (!o.seg || o.y1 < y + 0.5 || o.y0 > y + 1.5) continue; const [x0, z0, x1, z1] = o.seg, L = Math.hypot(x1 - x0, z1 - z0); if (L < 2.5) continue;
      const d = segD2(x, z, x0, z0, x1, z1); if (d < best) { best = d; dir = [(x1 - x0) / L, (z1 - z0) / L]; } }
    return best < 36 ? dir : null; };
  const metro = (kind, chance) => {
    const Z = P.zmet || [], pts = []; for (let i = 0; i + 3 < Z.length; i += 4) if (Z[i + 3] === (kind === 'station' ? 1 : 2)) pts.push([Z[i], Z[i + 1], Z[i + 2]]);
    if (!pts.length || R() >= chance) return;
    const h0 = hashStr(key + ':' + kind);
    for (let t = 0; t < Math.min(pts.length, 12); t++) {
      const [x, y, z] = pts[(h0 + t * 7) % pts.length];
      // a platform's points come every 9 m along it (fam_metro.js): the nearest one on the same level gives the axis
      let dir = null, bd = kind === 'station' ? 15 : 0; for (const q of pts) { const d = Math.hypot(q[0] - x, q[2] - z); if (d > 3 && d < bd && Math.abs(q[1] - y) < 0.3) { bd = d; dir = [(q[0] - x) / d, (q[2] - z) / d]; } }
      if (!dir) dir = axisAt(x, z, y); if (!dir) continue;
      // in a tunnel the point is on the track centre and the camp stays between the rails (1.45 m clear: nothing in the line is wider)
      for (const s of kind === 'station' ? [0, 0.8, -0.8, 1.6, -1.6] : [0]) for (const L of kind === 'station' ? [CLUSTER, LINE] : [LINE]) {
        const items = camp(x - dir[1] * s, z + dir[0] * s, y, dir[0], dir[1], L, true, h0 + t); if (items) { add(items, kind); return; } }
    }
  };
  metro('tunnel', CAMPS.tunnel);
  metro('station', CAMPS.station);
  if (R() < CAMPS.surface && env.H) {
    const h0 = hashStr(key + ':surface'), cand = [], inside = insideLine(env.boundary, env.ox, env.oz);
    for (let j = 10; j < TILE - 10; j += 6) for (let i = 10; i < TILE - 10; i += 6) if (OPEN.has(coverAt(i, j)) && inside(i, j)) cand.push([i, j, hashStr(key + ':' + i + ',' + j)]);
    cand.sort((a, b) => a[2] - b[2]);
    for (const [x, z, hc] of cand.slice(0, 80)) {
      const a = (hc % 628) / 100, ax = Math.cos(a), az = Math.sin(a), items = camp(x, z, env.H(x, z), ax, az, CLUSTER, false, h0 ^ hc);
      if (items) { add(items, 'surface'); break; }
    }
  }
  return out;
}
