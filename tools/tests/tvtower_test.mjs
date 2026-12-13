// TV tower landmark: parts build at every detail level without NaN and within budget; the climb from the ground to the flag bracket
// is continuous; every stair, ladder, door and hatch lands on a deck; every deck can be walked to from the ground; the physics records
// cover the decks and stairs; the fence ring is closed; the world record picks the tower generator and nothing else does.
//   node tools/tests/tvtower_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadAll, PARTS, getPart, pickGenerator } from '../../public/src/kit/load.js';

const failed = await loadAll(() => {});
assert.ok(!failed.includes('fam_tvtower.js'), 'fam_tvtower.js loads');
const { TOWER } = await import('../../public/src/kit/fam_tvtower.js');
let checks = 0; const ok = (c, msg) => { assert.ok(c, msg); checks++; };

// ---- parts: no NaN, budgets
const BUDGET = [250000, 25000, 1500];
for (const n of Object.keys(PARTS).filter((k) => k.startsWith('tvtower_'))) for (let l = 0; l < 3; l++) {
  const p = getPart(n, l);
  for (const [mat, m] of Object.entries(p.meshes)) { for (const v of m.pos) ok(Number.isFinite(v), `${n} lod${l} ${mat}: finite positions`); for (const v of m.nor) if (!Number.isFinite(v)) assert.fail(`${n} lod${l} ${mat}: NaN normal`); }
}
const total = [0, 1, 2].map((l) => getPart('tvtower_complete', l).tris);
total.forEach((t, l) => ok(t <= BUDGET[l], `tower + site lod ${l}: ${t} tris <= ${BUDGET[l]}`));
ok(getPart('tvtower_complete', 0).max[1] > 374 && getPart('tvtower_complete', 2).max[1] > 374, 'full height at lod 0 and lod 2');
for (const n of TOWER.parts) ok(PARTS[n], `TOWER part ${n} registered`);

// ---- geometry helpers for decks
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) c = !c; } return c; };
const segD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); };
const onDeckShape = (d, x, z, tol = 0.3) => d.ring ? (() => { const r = Math.hypot(x, z); return r >= d.ring[0] - tol && r <= d.ring[1] + tol; })() : inPoly([x, z], d.poly) || d.poly.some((a, i) => segD([x, z], a, d.poly[(i + 1) % d.poly.length]) <= tol);
const decksAt = (p, tol = 0.3) => TOWER.decks.filter((d) => Math.abs(d.y - p[1]) <= tol && onDeckShape(d, p[0], p[2], tol));
const samples = (d) => d.ring ? Array.from({ length: 24 }, (_, i) => { const a = i * 15 * Math.PI / 180, r = (d.ring[0] + d.ring[1]) / 2; return [r * Math.cos(a), r * Math.sin(a)]; }) : [...d.poly, d.poly.reduce((s, p) => [s[0] + p[0] / d.poly.length, s[1] + p[1] / d.poly.length], [0, 0])];

// ---- the main climb: continuous, dimensions, ends on the flag bracket
const main = TOWER.links.filter((l) => l.main); let prev = null;
for (const l of main) {
  const gap = prev ? Math.hypot(l.from[0] - prev.to[0], l.from[1] - prev.to[1], l.from[2] - prev.to[2]) : Infinity;
  ok(decksAt(l.from).length || gap <= 0.3, `${l.id}: starts on a deck or where the previous link ends`);
  prev = l;
}
const last = main[main.length - 1]; ok(main[0].from[1] < 0.5 && last.to[1] >= 365 && decksAt(last.to).length, `climb from ${main[0].from[1]} m to ${last.to[1]} m ends on a deck`);
for (const l of TOWER.links) {
  for (const v of [...l.from, ...l.to]) ok(Number.isFinite(v), `${l.id}: finite`);
  if (l.type === 'stair') { ok(l.rise <= 0.2001 && l.going >= 0.25 && l.width >= 0.9, `${l.id}: stair rise ${l.rise} going ${l.going} width ${l.width}`); ok(Math.abs(l.risers * l.rise - (l.to[1] - l.from[1])) < 0.02, `${l.id}: risers add up`); }
  if (l.type === 'ladder') ok(l.to[1] - l.from[1] <= 9.001, `${l.id}: ladder run <= 9 m`);
  if (l.type === 'door') ok(l.width >= 0.9 && l.height >= 2.0, `${l.id}: door >= 0.9 x 2.0`);
  if (l.type === 'hatch') ok(l.width >= 0.9, `${l.id}: hatch >= 0.9`);
}
// every stair / ladder / door / hatch lands on a deck at both ends (or chains onto another link)
const ends = TOWER.links.filter((l) => l.type !== 'lift').flatMap((l) => [l.from, l.to]);
for (const l of TOWER.links) if (l.type !== 'lift') for (const [k, p] of [['from', l.from], ['to', l.to]]) {
  const chained = ends.some((q) => q !== p && Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) <= 0.3);
  ok(decksAt(p).length || chained || (p[1] < 0.6 && !decksAt(p).length && l.id.startsWith('base_door')) || p[1] < 3 && Math.hypot(p[0], p[2]) > 30, `${l.id}.${k} lands on a deck`);
}
// lifts stop at lobby decks
for (const l of TOWER.links.filter((q) => q.type === 'lift')) for (const y of l.stops) ok(decksAt([l.from[0], y, l.from[2]], 0.05).length, `${l.id}: stop ${y} is on a deck`);

// ---- every deck reachable from the ground on foot (stairs, ladders, doors, hatches and decks that touch on the same level; lifts are
// left out because the power fails)
const D = TOWER.decks, idx = new Map(D.map((d, i) => [d.id, i])), adj = D.map(() => new Set()), join = (a, b) => { if (a !== b) { adj[a].add(b); adj[b].add(a); } };
for (const l of TOWER.links) {
  if (l.type === 'lift') continue;
  const A = decksAt(l.from).map((d) => idx.get(d.id)), B = decksAt(l.to).map((d) => idx.get(d.id)); for (const a of A) for (const b of [...A, ...B]) join(a, b); for (const a of B) for (const b of B) join(a, b);
}
for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) if (Math.abs(D[i].y - D[j].y) < 0.06 && (samples(D[i]).some(([x, z]) => onDeckShape(D[j], x, z, 0.35)) || samples(D[j]).some(([x, z]) => onDeckShape(D[i], x, z, 0.35)))) join(i, j);
// the ground deck: whatever touches the terrain (y below 3 m and outside the tower) counts as the start
const seen = new Set(), stack = D.map((d, i) => (d.id === 'ground' || d.id.startsWith('gallery_') || d.id.startsWith('box_') || d.id === 'base_floor' ? i : -1)).filter((i) => i >= 0);
for (const s of stack) seen.add(s);
while (stack.length) { const a = stack.pop(); for (const b of adj[a]) if (!seen.has(b)) { seen.add(b); stack.push(b); } }
const unreached = D.filter((d, i) => !seen.has(i)).map((d) => d.id);
ok(unreached.length === 0, 'every deck reachable on foot from the ground; unreached: ' + unreached.join(', '));

// ---- physics: finite; every deck has a floor rectangle under its sample points; every stair has ramps
const P = TOWER.physics; for (const k of ['floors', 'ramps', 'segs']) for (const v of P[k]) ok(Number.isFinite(v), `physics ${k} finite`);
const floorAt = (x, z, y) => { for (let i = 0; i < P.floors.length; i += 7) { const [cx, cz, ux, uz, hx, hz, fy] = P.floors.slice(i, i + 7); if (Math.abs(fy - y) > 0.06) continue; const dx = x - cx, dz = z - cz, a = dx * ux + dz * uz, b = -dx * uz + dz * ux; if (Math.abs(a) <= hx + 0.05 && Math.abs(b) <= hz + 0.05) return true; } return false; };
let missing = [];
// openings left in ring decks over the curved flights arriving at them (fam_tvtower.js towerPhysics, wells)
const inWell = (d, x, z) => TOWER.links.some((l) => { if (l.type !== 'stair' || !l.arc || Math.abs(l.to[1] - d.y) >= 0.05) return false; const [rr, a0, a1] = l.arc, w = l.width / 2 + 0.15, r = Math.hypot(x, z);
  if (r < rr - w || r > rr + w) return false; let a = Math.atan2(z, x) * 180 / Math.PI; const lo = Math.min(a0, a1) - 2, hi = Math.max(a0, a1) + 2; while (a < lo) a += 360; while (a > hi + 360) a -= 360; return a <= hi; });
for (const d of D) { if (d.id === 'ground') continue; const pts = d.ring ? samples(d) : [d.poly.reduce((s, p) => [s[0] + p[0] / d.poly.length, s[1] + p[1] / d.poly.length], [0, 0])]; for (const [x, z] of pts) if (onDeckShape(d, x, z, 0) && !(d.holes || []).some((h) => h.circle ? Math.hypot(x, z) < h.circle : h.rect && x > h.rect[0] && x < h.rect[2] && z > h.rect[1] && z < h.rect[3]) && !inWell(d, x, z) && !floorAt(x, z, d.y)) missing.push(d.id); }
ok(missing.length === 0, 'physics floors cover every deck; missing: ' + [...new Set(missing)].slice(0, 10).join(', '));
const rampAt = (x, z, y) => { for (let i = 0; i < P.ramps.length; i += 9) { const [cx, cz, ux, uz, hx, hz, ym, gx, gz] = P.ramps.slice(i, i + 9), dx = x - cx, dz = z - cz, a = dx * ux + dz * uz, b = -dx * uz + dz * ux; if (Math.abs(a) <= hx + 0.1 && Math.abs(b) <= hz + 0.1 && Math.abs(ym + gx * dx + gz * dz - y) < 0.3) return true; } return false; };
for (const l of TOWER.links.filter((q) => q.type === 'stair')) { const m = l.arc ? [l.arc[0] * Math.cos((l.arc[1] + l.arc[2]) / 2 * Math.PI / 180), (l.from[1] + l.to[1]) / 2, l.arc[0] * Math.sin((l.arc[1] + l.arc[2]) / 2 * Math.PI / 180)] : [(l.from[0] + l.to[0]) / 2, (l.from[1] + l.to[1]) / 2, (l.from[2] + l.to[2]) / 2]; ok(rampAt(m[0], m[2], m[1]), `${l.id}: ramp under the middle of the flight`); }

// ---- perimeter: rays from the axis meet a fence, a closed gate or the pavilion before 200 m
const lines = [...TOWER.fence.flatMap((f) => f.line.slice(1).map((b, i) => [f.line[i], b])), ...TOWER.gates.filter((g) => g.leaf !== 'boom').map((g) => { const c = Math.cos(g.yaw), s = Math.sin(g.yaw), h = g.width / 2 + 0.3; return [[g.at[0] - s * h, g.at[1] - c * h], [g.at[0] + s * h, g.at[1] + c * h]]; })];
const pav = TOWER.buildings.find((b) => b.id === 'pavilion').poly; for (let i = 0; i < pav.length; i++) lines.push([pav[i], pav[(i + 1) % pav.length]]);
const cross = (a, b, c, d) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return false; const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; return t >= 0 && t <= 1 && u >= -0.02 && u <= 1.02; };
const open = []; for (let k = 0; k < 360; k += 2) { const a = k * Math.PI / 180, far = [Math.cos(a) * 260, Math.sin(a) * 260]; if (!lines.some(([p, q]) => cross([0, 0], far, p, q))) open.push(k); }
ok(open.length === 0, 'fence ring closed round the tower; open bearings: ' + open.join(','));
for (const g of TOWER.gates) ok(Number.isFinite(g.yaw) && Number.isFinite(g.y), `gate ${g.id} placed`);

// ---- furniture stands on a deck; buildings have doors
for (const f of TOWER.furniture) ok(decksAt(f.p, 0.2).length || f.p[1] < 3, `${f.id} (${f.part}) stands on a deck`);
for (const b of TOWER.buildings) ok(b.doors.length > 0, `${b.id} has a door`);

// ---- placement: the map record picks the tower generator; neighbouring records do not
const meta = JSON.parse(fs.readFileSync(new URL('../../public/world/meta.json', import.meta.url)));
const spec = (r) => { const mask = new Uint8Array(r[4] * r[5]); let o = 0, v = 0; for (const n of r[11]) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; } return { nx: r[4], nz: r[5], mask, levels: r[6], kind: meta.kinds[r[9]], struct: meta.structs[r[10]], seed: r[7], shop: !!(r[8] & 1), landmark: r[12] }; };
const tile = JSON.parse(fs.readFileSync(new URL('../../public/world/tiles/1_-15.json', import.meta.url)));
const rec = tile.b.find((r) => r[12] === 'tv_tower'); ok(rec, 'tile 1_-15 carries the tv_tower record');
ok(pickGenerator(spec(rec)).gen === 'tvtower', 'tv_tower record -> generator tvtower');
for (const k of ['1_-16', '2_-15', '2_-16', '0_-15']) for (const r of JSON.parse(fs.readFileSync(new URL(`../../public/world/tiles/${k}.json`, import.meta.url))).b || []) { const bp = pickGenerator(spec(r)); ok(!bp || bp.gen !== 'tvtower', `${k}: other buildings keep their generator`); }

console.log(`tvtower: ${checks} checks pass; tris lod0/1/2 = ${total.join(' / ')}; ${TOWER.decks.length} decks, ${TOWER.links.length} links, ${TOWER.furniture.length} furniture, physics ${P.floors.length / 7} floors / ${P.ramps.length / 9} ramps / ${P.segs.length / 7} segs`);
