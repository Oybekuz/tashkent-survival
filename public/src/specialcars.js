// Service vehicles parked on purpose: National Guard vehicles at police and security sites (kind POLICE, which also takes
// military land), ambulances at clinics and hospitals (MED), fire engines at fire stations (FIRE). Pure (no three.js, no game
// state), called at the end of deriveGame (public/src/gamedata.js), so the browser and the server's tile generator
// (tools/gamegen.mjs -> Go) get the same list: the vehicles are appended to the tile's cars as [x, z, a, code] after the
// ordinary parked cars, which stay exactly as they were. a: the heading, atan2(dz, dx) (forward = (cos a, sin a)); code:
// SPECIAL_CODE + index in SPECIAL_TYPES, which puts 's<n>' at the end of the car's id (carId), and rollCar / Go RollCar read the
// type from that. Everything here is decided by building ids and positions only (no random numbers shared with anything else).
//
// For other placements (event scenes, ...), from inside deriveGame or a function it calls:
//   const P = parking(D, tx, tz, ground);      D: deriveGame's result so far (buildings, segs, doors, water, cars)
//   P.fits('ambulance', x, z, a)                -> true when the vehicle fits there (in this tile, off buildings, walls, trees,
//                                                  water, other cars and doorways, on fairly flat ground)
//   P.park('ambulance', x, z, a, force)         -> the car's id, or null when it does not fit (force: skip the checks)
//   P.spot('ambulance', x, z, a, r)             -> [x, z, a] the nearest free spot within r metres of (x, z) (a or turned
//                                                  round), or null
// The vehicle's id is carId(tileKey, x, z, code), so its position must be unique to the decimetre.
import { TILE, pointInPoly } from './util.js';
import { CAR_TYPES, SPECIAL_CODE, SPECIAL_TYPES, carId } from './cartypes.js';

const strHash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };
const typeOf = (id) => CAR_TYPES.find((t) => t.id === id);
const codeOf = (id) => SPECIAL_CODE + SPECIAL_TYPES.findIndex((t) => t.id === id);
// squared distance between segments p0-p1 and q0-q1 (2D)
function segDist2(ax, az, bx, bz, cx, cz, dx, dz) {
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz;
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz, d = ux * wx + uz * wz, e = vx * wx + vz * wz, D = a * c - b * b;
  let s, t;
  if (a < 1e-9 && c < 1e-9) { s = 0; t = 0; }
  else if (a < 1e-9) { s = 0; t = Math.min(1, Math.max(0, e / c)); }
  else if (c < 1e-9) { t = 0; s = Math.min(1, Math.max(0, -d / a)); }
  else {
    s = D > 1e-9 ? Math.min(1, Math.max(0, (b * e - c * d) / D)) : 0;
    t = (b * s + e) / c;
    if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -d / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - d) / a)); }
  }
  const px = wx + s * ux - t * vx, pz = wz + s * uz - t * vz;
  return px * px + pz * pz;
}

export function parking(D, tx, tz, ground) {
  const ox = tx * TILE, oz = tz * TILE, key = tx + '_' + tz, B = D.buildings;
  const inB = (b, x, z) => { const dx = x - b.cx, dz = z - b.cz, lx = dx * b.ux + dz * b.uz + b.nx * 0.75, lz = -dx * b.uz + dz * b.ux + b.nz * 0.75; const i = Math.floor(lx / 1.5), j = Math.floor(lz / 1.5); return i >= 0 && j >= 0 && i < b.nx && j < b.nz && !!b.mask[i + j * b.nx]; };
  // obstacles in a 32 m grid, built once: wall / furniture / trunk segments and outside doors
  const G = new Map(), cell = 32, gk = (i, j) => i * 4096 + j;
  const put = (o, x0, z0, x1, z1) => { for (let i = Math.floor(Math.min(x0, x1) / cell); i <= Math.floor(Math.max(x0, x1) / cell); i++) for (let j = Math.floor(Math.min(z0, z1) / cell); j <= Math.floor(Math.max(z0, z1) / cell); j++) { const k = gk(i, j); if (!G.has(k)) G.set(k, []); G.get(k).push(o); } };
  for (const s of D.segs) { const r = (s.r || 0.13) + 0.1; put(s, s.x0 - r, s.z0 - r, s.x1 + r, s.z1 + r); }
  for (const d of D.doors) if (d.outside) put({ door: d }, d.cx - 1, d.cz - 1, d.cx + 1, d.cz + 1);
  const near = (x, z, r) => { const out = new Set(); for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) for (const o of G.get(gk(i, j)) || []) out.add(o); return out; };
  function fits(typeId, x, z, a) {
    const T = typeOf(typeId); if (!T) return false;
    const fx = Math.cos(a), fz = Math.sin(a), h = T.L / 2, hw = T.W / 2, hc = Math.max(0, h - hw);
    if (x - ox < h + 1 || z - oz < h + 1 || x - ox > TILE - h - 1 || z - oz > TILE - h - 1) return false;
    // the footprint (and 0.3 m round it) off every building and on fairly flat ground
    let gmin = 1e9, gmax = -1e9;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0], [0.5, -1], [-0.5, -1], [0.5, 1], [-0.5, 1]]) {
      const px = x + fx * u * (h + 0.3) - fz * v * (hw + 0.3), pz = z + fz * u * (h + 0.3) + fx * v * (hw + 0.3);
      for (const b of B) if (px >= b.minx - 0.5 && px <= b.maxx + 0.5 && pz >= b.minz - 0.5 && pz <= b.maxz + 0.5 && inB(b, px, pz)) return false;
      for (const w of D.water || []) if (pointInPoly(px, pz, w)) return false;
      const g = ground(px, pz); gmin = Math.min(gmin, g); gmax = Math.max(gmax, g);
    }
    if (gmax - gmin > 0.5) return false;
    const gy = ground(x, z), ax = x - fx * hc, az = z - fz * hc, bx = x + fx * hc, bz = z + fz * hc;
    for (const o of near(x, z, h + 4)) {
      if (o.door) { if (segDist2(ax, az, bx, bz, o.door.cx, o.door.cz, o.door.cx, o.door.cz) < (hw + 2.6) ** 2) return false; continue; }
      if (o.y1 < gy + 0.2 || o.y0 > gy + T.H) continue;                  // under the ground (basements) or overhead (a canopy, a bridge)
      const r = hw + (o.r || 0.13) + 0.25;
      if (segDist2(ax, az, bx, bz, o.x0, o.z0, o.x1, o.z1) < r * r) return false;
    }
    const C = D.cars;
    for (let i = 0; i < C.length; i += 4) {
      const t2 = C[i + 3] >= SPECIAL_CODE ? SPECIAL_TYPES[C[i + 3] - SPECIAL_CODE] : null, L2 = t2 ? t2.L : 4.6, W2 = t2 ? t2.W : 1.9;
      if (Math.abs(C[i] - x) > h + L2 && Math.abs(C[i + 1] - z) > h + L2) continue;
      const gx = Math.cos(C[i + 2]), gz = Math.sin(C[i + 2]), hc2 = Math.max(0, L2 / 2 - W2 / 2), r = hw + W2 / 2 + 0.6;
      if (segDist2(ax, az, bx, bz, C[i] - gx * hc2, C[i + 1] - gz * hc2, C[i] + gx * hc2, C[i + 1] + gz * hc2) < r * r) return false;
    }
    return true;
  }
  function park(typeId, x, z, a, force) {
    const code = codeOf(typeId); if (code < SPECIAL_CODE) return null;
    x = Math.round(x * 10) / 10; z = Math.round(z * 10) / 10;
    if (!force && !fits(typeId, x, z, a)) return null;
    const id = carId(key, x, z, code);
    for (let i = 0; i < D.cars.length; i += 4) if (Math.round(D.cars[i] * 10) === Math.round(x * 10) && Math.round(D.cars[i + 1] * 10) === Math.round(z * 10)) return null;
    D.cars.push(x, z, a, code);
    return id;
  }
  function spot(typeId, x, z, a, r = 8) {
    for (let d = 0; d <= r; d += 1) for (let k = 0; k < Math.max(1, Math.round(d * 6)); k++) {
      const q = k / Math.max(1, Math.round(d * 6)) * Math.PI * 2, px = x + Math.cos(q) * d, pz = z + Math.sin(q) * d;
      for (const aa of [a, a + Math.PI]) if (fits(typeId, px, pz, aa)) return [px, pz, aa];
    }
    return null;
  }
  return { fits, park, spot };
}

// Which sites get vehicles: per building kind, the share of buildings (by id) that get one, a second one for big sites, the
// types (weights), and at most this many of the kind per tile.
export const SITES = {
  POLICE: { p: 35, big: 150, p2: 35, types: [['guard4x4', 6], ['guardtruck', 4]], cap: 3 },
  MED: { p: 22, big: 200, p2: 30, types: [['ambulance', 1]], cap: 2 },
  FIRE: { p: 85, big: 60, p2: 60, types: [['firetruck', 1]], cap: 3 },
};

// specialCars: park the service vehicles of this tile into D.cars (called by deriveGame). Returns their ids.
export function specialCars(D, tx, tz, ground) {
  const ids = [], n = {};
  const list = D.buildings.filter((b) => SITES[b.kindName] && b.nx * b.nz >= 12).sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  if (!list.length) return ids;
  const P = parking(D, tx, tz, ground);
  for (const b of list) {
    const S = SITES[b.kindName], h = strHash(String(b.id) + ':svc');
    let want = h % 100 < S.p ? 1 : 0;
    if (want && b.nx * b.nz >= S.big && (h >>> 8) % 100 < S.p2) want = 2;
    want = Math.min(want, S.cap - (n[b.kindName] || 0)); if (want <= 0) continue;
    // spots along the four sides of the building's grid box, parallel to the side, 1 to 3 m out; nearest an outside door first
    const doors = b.doors.map((i) => D.doors[i]).filter((d) => d && d.outside);
    for (let k = 0; k < want; k++) {
      const tot = S.types.reduce((s, t) => s + t[1], 0); let r = ((h >>> (12 + k * 5)) % 1000) / 1000 * tot, typeId = S.types[0][0];
      for (const [t, w] of S.types) { r -= w; if (r < 0) { typeId = t; break; } }
      const T = typeOf(typeId), cand = [];
      for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = b.ux * sx - b.uz * sz, nz = b.uz * sx + b.ux * sz;          // outward normal of the side
        const half = (sx ? b.nx : b.nz) * 0.75, len = (sx ? b.nz : b.nx) * 0.75, tx2 = -nz, tz2 = nx;
        for (const off of [T.W / 2 + 1.0, T.W / 2 + 2.2, T.W / 2 + 3.4]) for (let u = -len + T.L / 2; u <= len - T.L / 2 + 1e-6; u += 1.5) {
          const x = b.cx + nx * (half + off) + tx2 * u, z = b.cz + nz * (half + off) + tz2 * u;
          let dd = 30; for (const d of doors) dd = Math.min(dd, Math.hypot(d.cx - x, d.cz - z));
          const a = Math.atan2(tz2, tx2) + (((h >>> (20 + k)) & 1) ? Math.PI : 0);
          cand.push([Math.abs(dd - 7) + off * 0.3 + Math.abs(u) * 0.01, x, z, a]);
        }
      }
      cand.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
      for (const [, x, z, a] of cand) { const id = P.park(typeId, x, z, a); if (id) { ids.push(id); n[b.kindName] = (n[b.kindName] || 0) + 1; break; } }
    }
  }
  return ids;
}
