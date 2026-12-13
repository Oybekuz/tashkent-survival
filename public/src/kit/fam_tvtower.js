// The Tashkent TV tower (375 m, 1978-85) and its secured grounds: the set piece the player breaches, climbs on foot and lives on.
// Specification: design/research/tv_tower/NOTES.md (M = measured there, I = invented there or here so that the climb works).
//
// One frame for everything: origin on the ground at the tower axis, +x east, +z south, +y up, metres, true scale.
// Every part is drawn in that frame, so the game places all of TOWER.parts at the origin without rotation.
// Azimuths in this file are degrees with x = r cos(a), z = r sin(a): a = compass bearing - 90 (north is -90, east 0, south 90).
//
// All dimensions come from the tables K, ST, MAST, SITE below; the geometry and the exported TOWER description are both
// derived from them (see buildRoute), so the game can trust TOWER for collision, climbing and the map.
import { def, getPart } from './index.js';
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { wall, acUnit } from './bld.js';
import { defGenerator, newBlueprint, CELL } from './grid.js';

defMaterial('tvtower_paint', { color: [1, 1, 1], rough: 0.6, metal: 0.04 });                    // painted steel plate and tube (tint with vertex colour)
defMaterial('tvtower_glass', { color: [0.035, 0.16, 0.42], rough: 0.09, metal: 0.85 });          // blue curtain-wall glass of the entrance pavilion
defMaterial('tvtower_cloth', { color: [1, 1, 1], rough: 0.85, metal: 0, double: true });        // flags
const PAINT = 'tvtower_paint', GRATE = 'metal_paint', DARK = 'metal_dark', LENS = 'lamp_lens';

// ------------------------------------------------------------------------------------------------------------------------------
// Master dimensions
// ------------------------------------------------------------------------------------------------------------------------------
const K = {
  top: 375,
  // base building ("stylobate"): triangle with cut corners (M plan); roof 7.1 (E "about 8": lowered so that the lattice ring at 10.8
  // clears a 2 m gate on the roof disc), raised roof disc +1.5
  basePoly: [[-45, -26], [-38, -36], [52, -28], [55, -23], [1, 52], [-11, 50]],
  roofY: 7.1, parapet: 0.6, storey1: 4.5, discR: 22, discY: 8.6,
  // legs (M): feet on a circle R 43.2 at ground level, axis leans in 0.40 m per metre, O 3.0 at y 8 -> O 7.0 at y 75
  legAz: [-27, 93, 213], legR0: 43.2, legSlope: 0.4, legRad: (y) => Math.max(1.3, 1.5 + (y - 8) * 2 / 67), legTop: 85,
  // rosette (M/E): sleeves round the leg heads with open mouths at 77, pointed arches to 80, neck O 15 up to the collars
  mouthY: 77, archY: 80, neckR: 7.5, neckTop: 96.95, sleeveRad: (y) => 4.9 - 0.9 * (y - 77) / 20,
  // lattice (M): O 11.2 over the tubes, 12 column lines of twin tubes O 0.35 set 0.75 apart, tier 10.8 (S), rings every 5.4
  latR: 5.6, tubeR: 0.175, twin: 0.75, tier: 10.8, half: 5.4, colAz0: 3, latTop: 199.8,
  // core (M 7.2 +-0.5: the low end is used so that two 0.9 m flights fit side by side in the gap)
  coreR: 3.35,
  // lower pod (M/E)
  podBase: 97.2, floors: [100, 105, 110, 115], obsR: 11.0, bodyR: 11.75, screenR: 13.0, screenY: [103, 121], terraceY: 120, parapetR: 12.75,
  drum1R: 9.6, drum1N: 14, terrace2Y: 125.5, drum2R: 6.0, drum2Top: 129.6, wellR: 5.25, wellTop: 123.2,
  // between the pods: boom levels (E +-4: snapped to stair landings), three brackets 120 deg apart
  boomY: [135, 167.4, 194.4], boomAz: [-102, 18, 138], boomPlat: [5.62, 8.6, 2.0], boomLen: 13,
  // upper pod (M +-5)
  bowl: [[5.6, 199.8], [6.0, 199.8], [7.2, 200.6], [7.2, 203.4], [8.5, 204.1], [10.4, 207.0], [11.5, 210.4], [11.5, 212]],
  up1R: 11.5, up2R: 10.5, upY: [212, 220.5, 229], upFloors: [212, 216.5], deckY: 224, deckR: 10.3,
};
const BAYS = Array.from({ length: 12 }, (_, k) => K.colAz0 + 15 + 30 * k);                           // bay centres (between column lines)
const RC = K.latR - K.tubeR;                                                                          // radius of the tube centres
const TWIN = Math.asin(K.twin / 2 / RC) / Math.PI * 180;                                              // half angle between twin tubes

// Stair in the 1.9 m gap between core and lattice: dog-leg of two curved flights side by side (inner lane up from the A landing
// to the B landing, outer lane back), landings at every ring (M), on the north / north-east side (M).
const ST = {
  lanes: { in: [3.38, 4.28], out: [4.32, 5.22] }, r0: 3.38, r1: 5.22,                               // each flight 0.90 m wide
  A: [-110, -96.5], B: [-47.5, -34], bayA: -102, bayB: -42,                                           // landing sectors and the bays they face
  step: 49 / 13, maxRise: 0.2, doorW: 1.0, doorH: 2.05,                                               // 3.77 deg per tread = 0.252 m going on the inner walking line
};
const laneMid = (l) => (ST.lanes[l][0] + ST.lanes[l][1]) / 2;
// lift lobby: the part of the core / well annulus outside the stair sector, at every floor the lifts serve. Three lifts in the core (S),
// door positions I; lift 1 is the service lift that runs on to 115 and the upper pod.
const LOBBY = [ST.B[1], ST.A[0] + 360], LIFT_AZ = [20, 110, 200], LIFT = { w: 1.1, h: 2.1 };
const LIFT_STOPS = [[0, 100, 105, 110], [0, 100, 105, 110, 115, 212, 216.5], [0, 100, 105, 110]];

// Mast (S diameters, M heights): five steel tubes; the ladder is inside the three wide ones, outside on step pegs above 322.6
const MAST = {
  sec: [[223.5, 264, 2.0], [264, 293, 1.5], [293, 325, 1.1], [325, 356, 0.75], [356, 375, 0.36]],
  wall: 0.05, collarR: [3.0, 2.25, 1.65, 1.15], collarY: [264, 293, 325, 356],
  rest1: [224, 232, 240, 248, 256, 264], rest2: [264, 271.25, 278.5, 285.75, 293], rest3: [293, 300.4, 307.8, 315.2, 322.6],
  ladR: [1.27, 0.9, 0.9], ladAz: [77, -103], doorAz: [-103, 137, 17], doorW: 0.9, doorH: 2.0,
  pegAz: [17, 107, -163], pegs4: [325, 332.75, 340.5, 348.25, 356], pegs5: [356, 363, 370], flagY: 370,
};

const C = {
  white: hex(0xe6e6e1), cream: hex(0xe9e4d4), coreLo: hex(0x2b3f55), coreHi: hex(0x1f7fc0), blue: hex(0x2d9fd6), flagW: hex(0xf2f0ea),
  orange: hex(0xd8603a), green: hex(0x3fae5a), gold: hex(0xc9b77a), alu: hex(0xb9bcbc), bowl: hex(0xb8b5ac), upper: hex(0xcfcfc8),
  mast: hex(0xecebe6), fenceG: hex(0x24503f), fenceT: hex(0x1f4d3a), granite: hex(0x9a4a3c), stone: hex(0xd9c7ad), panel: hex(0xe9e9e4),
  gravel: hex(0xc9bfae), screed: hex(0x9a9a94), tread: hex(0xb9b6a8), dark: [0.03, 0.035, 0.04], red: hex(0xd0201a), amber: hex(0xf2b632),
  rust: hex(0x8a5a3a), brown: hex(0x5a3a28), grey: hex(0x9a9c9a), galv: hex(0xa9aeb0),
};

// ------------------------------------------------------------------------------------------------------------------------------
// Small geometry helpers (angles in degrees)
// ------------------------------------------------------------------------------------------------------------------------------
const RAD = Math.PI / 180;
const pol = (r, a, y = 0) => [r * Math.cos(a * RAD), y, r * Math.sin(a * RAD)];
const xz = (r, a) => [+(r * Math.cos(a * RAD)).toFixed(3), +(r * Math.sin(a * RAD)).toFixed(3)];
const r3 = (v) => +v.toFixed(3);
const lerp = (a, b, t) => a + (b - a) * t;
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// annular sector slab: top at y1, underside at y0. o: n, color, top/bottom/inner/outer/ends = false to leave a face out, under (material)
function ringSlab(g, mat, r0, r1, a0, a1, y0, y1, o = {}) {
  if (a1 < a0) [a0, a1] = [a1, a0];
  const n = o.n || Math.max(1, Math.ceil((a1 - a0) / 7.5)), col = { color: o.color }, ucol = { color: o.ucolor || o.color }, um = o.under || mat;
  for (let i = 0; i < n; i++) {
    const p = lerp(a0, a1, i / n), q = lerp(a0, a1, (i + 1) / n);
    if (o.top !== false) g.quad(mat, pol(r0, p, y1), pol(r0, q, y1), pol(r1, q, y1), pol(r1, p, y1), col);
    if (o.bottom !== false) g.quad(um, pol(r0, p, y0), pol(r1, p, y0), pol(r1, q, y0), pol(r0, q, y0), ucol);
    if (y1 - y0 > 1e-3) {
      if (o.outer !== false) g.quad(um, pol(r1, q, y0), pol(r1, p, y0), pol(r1, p, y1), pol(r1, q, y1), ucol);
      if (o.inner !== false && r0 > 0.01) g.quad(um, pol(r0, p, y0), pol(r0, q, y0), pol(r0, q, y1), pol(r0, p, y1), ucol);
    }
  }
  if (o.ends !== false && y1 - y0 > 1e-3) {
    g.quad(um, pol(r1, a0, y0), pol(r0, a0, y0), pol(r0, a0, y1), pol(r1, a0, y1), ucol);
    g.quad(um, pol(r0, a1, y0), pol(r1, a1, y0), pol(r1, a1, y1), pol(r0, a1, y1), ucol);
  }
}
// vertical wall on a circle (flat facets). o.inward: faces the axis; o.both: two skins (inner at r - o.t); o.n; o.color / o.colorIn / o.matIn
function arcWall(g, mat, r, a0, a1, y0, y1, o = {}) {
  if (a1 < a0) [a0, a1] = [a1, a0];
  const n = o.n || Math.max(1, Math.ceil((a1 - a0) / 7.5)), ri = r - (o.t || 0);
  for (let i = 0; i < n; i++) {
    const p = lerp(a0, a1, i / n), q = lerp(a0, a1, (i + 1) / n), u0 = r * p * RAD, u1 = r * q * RAD;
    if (!o.inward || o.both) g.quad(mat, pol(r, q, y0), pol(r, p, y0), pol(r, p, y1), pol(r, q, y1), { color: o.color, uv: [[u1, y0], [u0, y0], [u0, y1], [u1, y1]] });
    if (o.inward || o.both) g.quad(o.matIn || mat, pol(ri, p, y0), pol(ri, q, y0), pol(ri, q, y1), pol(ri, p, y1), { color: o.colorIn || o.color, uv: [[u0, y0], [u1, y0], [u1, y1], [u0, y1]] });
  }
}
// the same with rectangular openings [{ a0, a1, y0, y1 }]; o.jamb adds the reveal faces of a wall o.t thick
function arcWallOpen(g, mat, r, a0, a1, y0, y1, ops, o = {}) {
  const cuts = [a0, a1]; for (const op of ops) for (const a of [op.a0, op.a1]) if (a > a0 + 1e-6 && a < a1 - 1e-6) cuts.push(a);
  cuts.sort((p, q) => p - q); const step = o.step || 7.5;
  for (let c = 0; c < cuts.length - 1; c++) {
    const n = Math.max(1, Math.ceil((cuts[c + 1] - cuts[c]) / step - 1e-6));
    for (let i = 0; i < n; i++) {
      const p = lerp(cuts[c], cuts[c + 1], i / n), q = lerp(cuts[c], cuts[c + 1], (i + 1) / n), m = (p + q) / 2; let y = y0;
      const hit = ops.filter((op) => m > op.a0 && m < op.a1 && op.y1 > y0 && op.y0 < y1).sort((s, t) => s.y0 - t.y0);
      for (const op of hit) { if (op.y0 > y + 1e-4) arcWall(g, mat, r, p, q, y, op.y0, { ...o, n: 1 }); y = Math.max(y, op.y1); }
      if (y1 > y + 1e-4) arcWall(g, mat, r, p, q, y, y1, { ...o, n: 1 });
    }
  }
  if (o.t && o.both) for (const op of ops) {                                                         // reveals
    const ri = r - o.t, cc = { color: o.color };
    g.quad(mat, pol(r, op.a0, op.y0), pol(ri, op.a0, op.y0), pol(ri, op.a0, op.y1), pol(r, op.a0, op.y1), cc);
    g.quad(mat, pol(ri, op.a1, op.y0), pol(r, op.a1, op.y0), pol(r, op.a1, op.y1), pol(ri, op.a1, op.y1), cc);
    g.quad(mat, pol(ri, op.a0, op.y1), pol(ri, op.a1, op.y1), pol(r, op.a1, op.y1), pol(r, op.a0, op.y1), cc);
  }
}
const tube = (g, a, b, r, color, seg = 5, mat = PAINT) => g.bar(mat, a, b, r, r, { seg, color });
const up = (p, h) => [p[0], p[1] + h, p[2]];
// railing along floor points: top rail at o.h (1.1), mid rail, posts every o.every points. o.lod >= 1: top rail only
function rail(g, pts, o = {}) {
  const h = o.h || 1.1, col = o.color || C.cream, r = o.r || 0.022, seg = o.seg || 3, every = o.every || 1;
  for (let i = 0; i < pts.length - 1; i++) {
    tube(g, up(pts[i], h), up(pts[i + 1], h), r, col, seg);
    if (o.mid !== false && !o.lod) tube(g, up(pts[i], h * 0.52), up(pts[i + 1], h * 0.52), r * 0.8, col, seg);
    if (o.kick && !o.lod) g.quad(PAINT, up(pts[i], 0.02), up(pts[i + 1], 0.02), up(pts[i + 1], 0.14), up(pts[i], 0.14), { color: col, double: true });
  }
  if (o.posts === false || o.lod) return;
  for (let i = 0; i < pts.length; i++) if (i % every === 0 || i === pts.length - 1) tube(g, pts[i], up(pts[i], h), r, col, seg);
}
const arcPts = (r, a0, a1, y, step = 7.5) => { const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / step)); return Array.from({ length: n + 1 }, (_, i) => pol(r, lerp(a0, a1, i / n), y)); };
// flat disc facing n (portholes, lamp lenses)
function disc(g, mat, p, n, r, seg, color) {
  const l = Math.hypot(...n), w = [n[0] / l, n[1] / l, n[2] / l]; let u = Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]]; const lv = Math.hypot(...v); v = v.map((c) => c / lv);
  u = [v[1] * w[2] - v[2] * w[1], v[2] * w[0] - v[0] * w[2], v[0] * w[1] - v[1] * w[0]];
  const pt = (i) => { const a = i / seg * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]; };
  for (let i = 1; i < seg - 1; i++) g.tri(mat, pt(0), pt(i), pt(i + 1), { color });
}
// smooth-shaded parametric sheet: fn(i, j) -> [x, y, z]; o.skip(i, j) drops a cell; o.flip turns it inside out; o.wrap closes it in i
function sheet(g, mat, nu, nv, fn, o = {}) {
  const buf = g._buf(mat), col = o.color || [1, 1, 1], P = [], id = [];
  for (let j = 0; j <= nv; j++) { P.push([]); for (let i = 0; i <= nu; i++) P[j].push(fn(i, j)); }
  const at = (i, j) => P[Math.max(0, Math.min(nv, j))][o.wrap ? (i + nu) % nu : Math.max(0, Math.min(nu, i))];
  for (let j = 0; j <= nv; j++) {
    id.push([]);
    for (let i = 0; i <= nu; i++) {
      const a = at(i - 1, j), b = at(i + 1, j), c = at(i, j - 1), d = at(i, j + 1), p = P[j][i];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
      let n = [e2[1] * e1[2] - e2[2] * e1[1], e2[2] * e1[0] - e2[0] * e1[2], e2[0] * e1[1] - e2[1] * e1[0]]; if (o.flip) n = n.map((v) => -v);
      id[j].push(g._v(buf, p[0], p[1], p[2], n[0], n[1], n[2], i * (o.du || 1), j * (o.dv || 1), o.colorFn ? o.colorFn(i, j) : col));
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    if (o.skip && o.skip(i, j)) continue;
    const a = id[j][i], b = id[j + 1][i], c = id[j][i + 1], d = id[j + 1][i + 1];
    if (o.flip) { g._tri(buf, a, d, b); g._tri(buf, a, c, d); } else { g._tri(buf, a, b, d); g._tri(buf, a, d, c); }
  }
}
// vertical ladder: climber at (x, z) faces `face` (degrees, direction of the wall); rungs every 0.3 from y0 to y1, stiles carried
// o.over above the top, cage hoops (O 0.75) from o.cage above the foot. o.w width (0.5)
function ladder(g, x, z, face, y0, y1, o = {}) {
  const w = o.w || 0.5, col = o.color || C.cream, over = o.over ?? 1.1, top = y1 + over, cage = o.cage ?? 2.5;
  g.push(M.mul(M.translate(x, 0, z), M.rotY(Math.atan2(-Math.cos(face * RAD), -Math.sin(face * RAD)))));          // local +z = away from the wall
  for (const s of [-1, 1]) g.box(PAINT, s * w / 2 - 0.025, y0, -0.02, s * w / 2 + 0.025, top, 0.03, { color: col, skip: 'y' });
  const n = Math.round((y1 - y0) / 0.3);
  for (let i = 1; i <= n; i++) { const y = y0 + (y1 - y0) * i / n; g.box(PAINT, -w / 2, y - 0.015, -0.012, w / 2, y + 0.015, 0.018, { color: col, skip: 'xX' }); }
  if (o.stand) for (let y = y0 + 0.6; y < y1; y += 2.4) for (const s of [-1, 1]) g.box(PAINT, s * w / 2 - 0.02, y, -o.stand, s * w / 2 + 0.02, y + 0.04, 0, { color: col });
  if (cage !== false && top - (y0 + cage) > 0.5) {
    const R = 0.375, pts = (y) => Array.from({ length: 7 }, (_, i) => { const a = Math.PI * (i / 6); return [-Math.cos(a) * w / 2 * (R / (w / 2)) * 1, y, 0.02 + Math.sin(a) * 0.72]; });
    const yb = y0 + cage, nh = Math.max(2, Math.round((top - yb) / 0.9));
    for (let k = 0; k <= nh; k++) { const y = lerp(yb, top, k / nh), p = pts(y); for (let i = 0; i < 6; i++) g.quad(PAINT, p[i], p[i + 1], up(p[i + 1], 0.05), up(p[i], 0.05), { color: col, double: true }); }
    const pb = pts(yb), pt = pts(top); for (const i of [1, 2, 3, 4, 5]) g.quad(PAINT, [pb[i][0] - 0.02, yb, pb[i][2]], [pb[i][0] + 0.02, yb, pb[i][2]], [pt[i][0] + 0.02, top, pt[i][2]], [pt[i][0] - 0.02, top, pt[i][2]], { color: col, double: true });
  }
  g.pop();
}
// step pegs on a fall-arrest rail (no cage): pegs 0.2 m each side every 0.3 m
function pegLadder(g, x, z, face, y0, y1, o = {}) {
  const col = o.color || C.galv;
  g.push(M.mul(M.translate(x, 0, z), M.rotY(Math.atan2(-Math.cos(face * RAD), -Math.sin(face * RAD)))));
  g.box(PAINT, -0.03, y0, -0.03, 0.03, y1 + 1.1, 0.03, { color: col, skip: 'y' });
  for (let y = y0 + 0.75; y < y1 + 1; y += 1.5) g.box(PAINT, -0.02, y, -(o.stand || 0.15), 0.02, y + 0.04, 0, { color: col });
  const n = Math.round((y1 - y0) / 0.3);
  for (let i = 1; i <= n; i++) { const y = y0 + (y1 - y0) * i / n; g.box(PAINT, -0.23, y - 0.014, -0.014, 0.23, y + 0.014, 0.014, { color: col }); for (const s of [-1, 1]) g.box(PAINT, s * 0.23 - 0.012, y, -0.012, s * 0.23 + 0.012, y + 0.05, 0.012, { color: col, skip: 'y' }); }
  g.pop();
}
// straight flight of steps from p0 heading (dx, dz): n risers; treads 1..n-1, the last riser lands on the upper landing.
// o: w, rails 'lr', color, lod. Returns the end point.
function flight(g, p0, dir, n, rise, going, o = {}) {
  const w = o.w || 1.0, col = o.color || C.cream, len = (n - 1) * going, h = n * rise, L = Math.hypot(dir[0], dir[1]), d = [dir[0] / L, dir[1] / L];
  g.push(M.mul(M.translate(p0[0], p0[1], p0[2]), M.rotY(Math.atan2(d[0], d[1]))));                  // local +z = up the flight, x across
  if (o.lod) g.quad(o.solid || GRATE, [-w / 2, rise, 0], [w / 2, rise, 0], [w / 2, h, len], [-w / 2, h, len], { color: C.tread, double: true });
  else {
    for (let i = 1; i < n; i++) {
      if (o.solid) g.box(o.solid, -w / 2, 0, (i - 1) * going, w / 2, i * rise, len + (o.tail ?? going), { only: 'YzxX', color: o.scolor });
      else g.box(GRATE, -w / 2, i * rise - 0.04, (i - 1) * going, w / 2, i * rise, i * going, { skip: 'xX', color: C.tread });
    }
    if (!o.solid) for (const s of [-1, 1]) g.quad(PAINT, [s * w / 2, -0.12, -0.1], [s * w / 2, h - 0.3, len], [s * w / 2, h + 0.02, len], [s * w / 2, 0.2, -0.1], { color: col, double: true });
  }
  for (const s of [-1, 1]) if ((o.rails || 'lr').includes(s < 0 ? 'l' : 'r')) rail(g, [[s * (w / 2 - 0.02), rise * 0.5, 0], [s * (w / 2 - 0.02), h * 0.5 + rise * 0.25, len / 2], [s * (w / 2 - 0.02), h, len]], { color: col, lod: o.lod });
  g.pop();
  return [p0[0] + d[0] * len, p0[1] + h, p0[2] + d[1] * len];
}
// door set in a wall: frame and a steel leaf standing open by `open` degrees. Local frame: origin at the sill centre, +z out of the wall
function doorLeaf(g, w, h, o = {}) {
  const col = o.color || hex(0x6f7478), fc = o.frame || C.white, t = 0.06;
  g.box(PAINT, -w / 2 - t, 0, -0.08, -w / 2, h + t, 0.08, { color: fc }); g.box(PAINT, w / 2, 0, -0.08, w / 2 + t, h + t, 0.08, { color: fc }); g.box(PAINT, -w / 2, h, -0.08, w / 2, h + t, 0.08, { color: fc });
  g.push(M.mul(M.translate(-w / 2, 0, 0.06), M.rotY((o.open ?? 100) * RAD)));
  g.box(PAINT, 0, 0.02, -0.025, w, h, 0.025, { color: col }); g.box('steel', w - 0.12, h * 0.48, 0.025, w - 0.06, h * 0.52, 0.09);
  g.pop();
}

// ------------------------------------------------------------------------------------------------------------------------------
// The grounds (NOTES 4-6; fence line 5.4): everything in the tower frame
// ------------------------------------------------------------------------------------------------------------------------------
const PAV = { c: [148.5, -65], r0: 43.5, r1: 59.5, a0: 180 - 38, a1: 180 + 29, h: 14.5, portalH: 16, portalW: 14, podium: 1.0 };   // crescent pavilion: facade arc r0 (concave, faces east), back r1
const TER = { x0: -150, z0: -130, d: 10, nx: 34, nz: 27, h: '46,46,46,46,46,46,51,51,51,51,51,50,50,49,48,47,46,45,43,42,40,39,37,35,34,32,29,27,27,27,27,20,14,13,46,46,46,46,46,46,50,50,50,50,50,49,48,47,46,45,44,42,41,39,38,36,33,32,30,28,26,26,21,20,17,14,11,10,46,46,46,46,46,46,47,49,49,49,48,47,47,46,45,43,42,40,39,37,36,33,31,30,27,26,23,21,19,16,13,11,7,6,46,46,46,46,46,46,47,46,46,46,46,45,45,44,43,41,39,36,35,33,31,29,27,26,24,20,19,17,15,12,10,7,4,2,46,46,46,46,46,46,46,46,46,46,46,46,43,41,39,38,37,35,33,31,29,27,26,23,21,9,9,14,11,7,7,4,1,-1,46,46,46,46,46,46,44,44,43,43,42,40,40,36,34,34,34,32,30,28,25,23,21,19,12,9,9,9,7,5,3,1,-2,-5,46,46,46,46,46,46,42,41,41,40,40,39,37,36,34,34,31,28,26,24,22,20,17,15,9,9,9,6,4,2,-2,-3,-5,-8,36,46,46,46,46,40,39,41,38,38,37,36,34,33,31,29,27,25,23,21,18,16,9,11,9,9,6,0,-1,-3,-5,-7,-9,-12,33,34,36,36,37,36,35,34,34,35,32,33,31,30,27,25,23,20,18,15,15,9,9,9,9,9,4,-2,-2,-6,-9,-12,-12,-14,31,32,32,33,32,33,32,32,32,30,30,21,28,26,24,22,20,18,16,14,11,9,8,4,4,9,2,-5,-7,-9,-12,-15,-15,-17,28,29,29,29,30,30,32,30,28,27,19,0,0,0,0,0,0,0,0,0,0,5,3,0,-2,1,-7,-9,-11,-13,-15,-17,-18,-20,25,24,26,26,26,26,25,25,23,22,21,0,0,0,0,0,0,0,0,0,0,1,-1,-4,-6,-8,-10,-12,-14,-16,-18,-20,-21,-22,20,21,22,22,22,21,21,21,20,19,17,0,0,0,0,0,0,0,0,0,0,-3,-5,-7,-9,-11,-13,-15,-17,-19,-21,-23,-24,-25,17,17,17,17,17,17,17,16,15,14,13,10,0,0,0,0,0,0,0,-1,-4,-6,-9,-11,-13,-15,-17,-18,-20,-22,-23,-24,-26,-27,13,13,13,13,12,12,11,9,11,10,9,7,0,0,0,0,0,0,-1,-6,-8,-10,-14,-14,-16,-18,-20,-21,-23,-25,-26,-27,-28,-29,9,8,8,8,5,5,7,6,4,5,4,2,1,0,0,0,0,0,-8,-10,-12,-14,-22,-21,-19,-21,-23,-24,-26,-27,-28,-29,-30,-31,4,4,3,1,2,2,0,1,0,-2,-2,-3,-5,0,0,0,0,-9,-12,-14,-16,-17,-22,-22,-64,-76,-79,-80,-76,-73,-68,-61,-57,-48,0,-4,-2,-2,-4,-3,-4,-6,-5,-7,-7,-8,-9,-7,0,0,-8,-14,-17,-18,-26,-57,-80,-80,-81,-81,-81,-82,-82,-82,-82,-82,-82,-82,-7,-5,-7,-8,-9,-10,-9,-11,-11,-11,-12,-13,-14,-15,0,0,-17,-20,-20,-35,-80,-81,-81,-82,-82,-82,-83,-83,-83,-83,-83,-83,-83,-83,-9,-11,-12,-13,-14,-16,-16,-16,-17,-17,-18,-18,-19,-19,-20,-22,-22,-25,-69,-83,-83,-83,-83,-84,-67,-56,-47,-51,-54,-58,-62,-69,-73,-37,-14,-16,-17,-20,-19,-21,-21,-21,-22,-22,-23,-23,-24,-26,-25,-25,-35,-79,-85,-85,-85,-85,-67,-35,-33,-34,-35,-35,-36,-37,-37,-38,-38,-38,-19,-22,-21,-23,-24,-25,-27,-27,-27,-28,-29,-29,-28,-28,-29,-45,-87,-88,-88,-87,-79,-40,-34,-34,-35,-36,-36,-37,-38,-38,-39,-39,-39,-39,-23,-25,-27,-28,-29,-30,-30,-33,-32,-34,-32,-33,-40,-55,-72,-91,-90,-90,-90,-75,-35,-36,-36,-36,-37,-37,-38,-38,-39,-39,-39,-40,-40,-40,-27,-29,-31,-33,-34,-35,-36,-36,-38,-36,-68,-91,-94,-93,-93,-93,-93,-92,-70,-38,-38,-38,-38,-38,-39,-39,-39,-40,-40,-40,-40,-40,-40,-40,-31,-33,-35,-37,-38,-39,-40,-43,-40,-79,-96,-96,-96,-96,-96,-95,-95,-62,-40,-40,-40,-40,-40,-40,-40,-40,-41,-41,-41,-41,-41,-41,-41,-40,-34,-37,-39,-41,-42,-43,-45,-44,-46,-98,-98,-98,-98,-98,-92,-75,-71,-43,-43,-43,-42,-42,-42,-42,-42,-42,-42,-42,-42,-42,-41,-41,-41,-41,-38,-40,-42,-44,-46,-47,-48,-75,-100,-100,-100,-97,-58,-48,-47,-84,-54,-46,-45,-45,-44,-44,-44,-43,-43,-43,-43,-42,-42,-42,-42,-42,-41,-41' };
const TERH = TER.h.split(',').map((v) => +v / 10);
// ground height of the site relative to the base pad (bilinear on the table; 0 on the base pad itself)
function ground(x, z) {
  if (inPoly([x, z], K.basePoly)) return 0;
  const u = Math.max(0, Math.min(TER.nx - 1.001, (x - TER.x0) / TER.d)), v = Math.max(0, Math.min(TER.nz - 1.001, (z - TER.z0) / TER.d)), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, H = (a, b) => TERH[b * TER.nx + a];
  return lerp(lerp(H(i, j), H(i + 1, j), fu), lerp(H(i, j + 1), H(i + 1, j + 1), fu), fv);
}
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) c = !c; } return c; }
const pav = (r, a) => [r3(PAV.c[0] + r * Math.cos(a * RAD)), r3(PAV.c[1] + r * Math.sin(a * RAD))];
const SITE = {
  // perimeter, clockwise from the pavilion's south end. kind: F1 ornamental picket 2.2, F2 bar fence 2.3 (seen), F3 concrete panel wall 2.5
  // + barbed wire, F4 low wall 0.6 + bars 1.7 (canal bank), F5 low brown sidewalk fence 1.1 (public side of the metro trough)
  fence: [
    { id: 'plaza', kind: 'F1', line: [pav(PAV.r0, PAV.a1), [128, -88], [128, -45], pav(PAV.r0, PAV.a0)] },
    // E1 / S1 / S2 follow the top of the game's canal bank 4-6 m from its edge (the game canal runs 4-40 m further north than the
    // real one, see NOTES 6 #18b); W1 / N1 as NOTES 5.4
    { id: 'E1', kind: 'F2', line: [[122.83, -42.45], [117, -5], [113, 20]] },
    { id: 'S1', kind: 'F4', line: [[113, 20], [90, 23], [60, 32], [40, 45], [20, 58]] },
    { id: 'S2', kind: 'F4', line: [[20, 58], [0, 74], [-30, 86], [-60, 98], [-100, 118], [-105, 118]] },
    { id: 'W1', kind: 'F1', line: [[-105, 118], [-125, 60], [-118, 0], [-100, -35]] },
    { id: 'N1', kind: 'F3', line: [[-100, -35], [-49, -66], [-14, -81], [15, -90], [49, -93], [94, -89.1]] },
    { id: 'metro', kind: 'F5', line: [[135, -56], [127.5, 0], [124.5, 21]] },
  ],
  heights: { F1: 2.2, F2: 2.3, F3: 2.9, F4: 2.3, F5: 1.1 }, module: { F1: 2.5, F2: 3.0, F3: 3.0, F4: 3.0, F5: 2.5 },
  // gates: id, fence it stands in ('' = free standing), centre, clear width, kind, type of leaf
  gates: [
    { id: 'G1', fence: '', at: [156, -60], dir: [0.09, 1], width: 6, kind: 'vehicle', leaf: 'boom' },                     // public boom barrier on the drive (seen)
    { id: 'G2', fence: 'plaza', at: [128, -60], width: 6, kind: 'vehicle', leaf: 'double' },                              // plaza gate
    { id: 'G2p', fence: 'plaza', at: [128, -51.5], width: 1.6, kind: 'pedestrian', leaf: 'turnstile' },                   // visitors' gate beside it
    { id: 'G4', fence: 'N1', at: [80, -90.35], width: 6, kind: 'vehicle', leaf: 'sliding' },                              // service gate on the north road
    { id: 'G5', fence: 'W1', at: [-121.5, 30], width: 5, kind: 'vehicle', leaf: 'double' },                               // west gate
    { id: 'G6', fence: 'E1', at: [115.9, 2.0], width: 1.2, kind: 'pedestrian', leaf: 'door' },                           // wicket beside the white booth
  ],
  booths: [{ id: 'booth_G4', at: [84.5, -86.2], size: [2.5, 2.5, 2.6], yaw: 0 }, { id: 'booth_G5', at: [-116.5, 25], size: [2.5, 2.5, 2.6], yaw: 90 },
    { id: 'booth_plaza', at: [125.6, -55.2], size: [2.0, 2.0, 2.5], yaw: 90 }, { id: 'booth_white', at: [113.4, 5.2], size: [1.5, 1.5, 2.3], yaw: 90 }],
  gallery: [[53.5, -25.5], [58.6, -28.6], [70, -40], [78, -52], [82.5, -65], [89.3, -65]],                                   // centre line of the covered gallery, 5.5 wide, 3.5 high: base glass door -> pavilion back door
  annex: { u: [32, 50, 56, 77], depth: 14, h: [4.5, 3.4, 4.8] },                                                          // along the north wall of the base: west block, link, generator house
  boxes: [                                                                                                                // service buildings (M): id, x0, z0, x1, z1, height, door side
    { id: 'garage', r: [-78, -100, -38, -90], h: 4.5, door: 'S', garage: 6 }, { id: 'store_n', r: [-33, -111, -17, -101], h: 3.8, door: 'S' },
    { id: 'workshop', r: [-76, -78, -59, -66], h: 4.0, door: 'E' }, { id: 'pump', r: [-72, -38, -64, -28], h: 3.5, door: 'E' },
    { id: 'guard_n', r: [-4, -75, 4, -65], h: 3.5, door: 'S' }, { id: 'substation', r: [81, 10, 90, 18], h: 3.5, door: 'W', mesh: true },
  ],
  carpark: { r: [122, -118, 152, -70], bay: [2.5, 5.0] }, drive: { z: -60, x: [128, 158], w: 7 },
  plaza: [108, -88, 128, -42], beds: { o: [-98, 12], du: [17.5, -3.6], dv: [5.5, 13.5], size: [15, 5], n: 3 },
  dishes: [[-89, 5, 7], [-82, 67, 4.5], [-35, 66, 7], [-13, 63, 3], [-10, 63, 3], [-7, 63, 3], [-4, 63, 3], [-1, 63, 3]],  // x, z, diameter
  dishDeck: { r: [-53, -11, -43, 5], h: 3, n: 10 }, dishYard: { r: [-39, 24, -24, 45], n: 7 },
  solar: { r: [95, -30, 116, 0], rows: 9 }, billboard: { a: [132, -50.5], b: [148, -49], h: 3.2 },
  flags: [[112, -47, 14], [112.5, -78, 13], [119, -62, 15]], lamps: 12, tank: [72, -50.5],
};
// cut the fence polylines at the gates: returns [{ id, kind, height, line }] and fills gate yaw (direction through the opening)
function fenceRuns() {
  const out = [];
  for (const f of SITE.fence) {
    let runs = [f.line.map((p) => p.slice())];
    for (const gt of SITE.gates.filter((q) => q.fence === f.id)) {
      const next = [];
      for (const run of runs) {
        let done = false;
        for (let i = 0; i < run.length - 1 && !done; i++) {
          const a = run[i], b = run[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
          const t = (gt.at[0] - a[0]) * d[0] + (gt.at[1] - a[1]) * d[1], off = Math.abs((gt.at[0] - a[0]) * d[1] - (gt.at[1] - a[1]) * d[0]);
          if (t < gt.width / 2 || t > L - gt.width / 2 || off > 1.5) continue;
          gt.at = [r3(a[0] + d[0] * t), r3(a[1] + d[1] * t)]; gt.dir = d; gt.yaw = r3(Math.atan2(d[1], -d[0]));       // yaw of the way through (normal of the fence)
          next.push([...run.slice(0, i + 1), [r3(a[0] + d[0] * (t - gt.width / 2)), r3(a[1] + d[1] * (t - gt.width / 2))]]);
          next.push([[r3(a[0] + d[0] * (t + gt.width / 2)), r3(a[1] + d[1] * (t + gt.width / 2))], ...run.slice(i + 1)]); done = true;
        }
        if (!done) next.push(run);
      }
      runs = next;
    }
    for (const line of runs) out.push({ id: f.id, kind: f.kind, height: SITE.heights[f.kind], line });
  }
  for (const gt of SITE.gates) if (!gt.fence) { const L = Math.hypot(...gt.dir); gt.dir = [gt.dir[0] / L, gt.dir[1] / L]; gt.yaw = r3(Math.atan2(gt.dir[1], -gt.dir[0])); }
  return out;
}
const FENCE = fenceRuns();

// ------------------------------------------------------------------------------------------------------------------------------
// The climb: every landing, flight, ladder, door and deck as data (geometry and the exported TOWER are both made from this)
// ------------------------------------------------------------------------------------------------------------------------------
const EXT = (() => {            // steel stair on the north wall of the base building: ground -> roof in two straight flights
  const a = K.basePoly[1], b = K.basePoly[2], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [u[1], -u[0]];
  const e = { a, u, n, L, u0: 13.5, w: 1.0, off: 0.65, n1: 18, n2: 18, going: 0.28, land: 1.2, rise: K.roofY / 36, gate: 1.0 };
  e.at = (s, o, y = 0) => [a[0] + u[0] * s + n[0] * o, y, a[1] + u[1] * s + n[1] * o];
  e.uMid = e.u0 + (e.n1 - 1) * e.going; e.u2 = e.uMid + e.land; e.uTop = e.u2 + (e.n2 - 1) * e.going; e.uEnd = e.uTop + e.land; e.yMid = e.rise * e.n1;
  e.discAz = Math.atan2(e.at(e.uTop + e.land / 2, -1)[2], e.at(e.uTop + e.land / 2, -1)[0]) / RAD; e.discN = 8; e.discGoing = 0.3;
  return e;
})();
const F4AZ = ST.bayB + 360 / K.drum1N, DRUM1_AP = K.drum1R * Math.cos(Math.PI / K.drum1N);          // drum face that carries the caged ladder; apothem
const SHIP = { az: ST.bayA, rTop: K.drum2R + 0.15, ang: 68, w: 0.7 };

function buildRoute() {
  const decks = [], links = [], flights = [], landings = [];
  const deck = (id, y, shape, extra = {}) => { decks.push({ id, y: r3(y), ...shape, ...extra }); };
  const link = (type, from, to, width, extra = {}) => { links.push({ type, from: from.map(r3), to: to.map(r3), width, ...extra }); };
  const sector = (r0, r1, a0, a1, n = 4) => { const p = []; for (let i = 0; i <= n; i++) p.push(xz(r0, lerp(a0, a1, i / n))); for (let i = n; i >= 0; i--) p.push(xz(r1, lerp(a0, a1, i / n))); return p; };
  const quadPoly = (pts) => pts.map((p) => [r3(p[0]), r3(p[2])]);

  // ---- ground -> base roof -> roof disc -> gate in the lattice
  const E = EXT;
  deck('ground', 0, { poly: [...SITE.fence.filter((f) => f.id !== 'metro' && f.id !== 'plaza').flatMap((f) => f.line.slice(0, -1)), [94, -89.1], pav(PAV.r1, PAV.a1), pav(PAV.r1, 180), pav(PAV.r1, PAV.a0), pav(PAV.r0, PAV.a0)] });
  deck('base_roof', K.roofY, { poly: K.basePoly });
  deck('roof_disc', K.discY, { ring: [K.coreR, K.discR] });
  deck('ext_mid', E.yMid, { poly: quadPoly([E.at(E.uMid, E.off - E.w / 2), E.at(E.u2, E.off - E.w / 2), E.at(E.u2, E.off + E.w / 2), E.at(E.uMid, E.off + E.w / 2)]) });
  deck('ext_top', K.roofY, { poly: quadPoly([E.at(E.uTop, E.off - E.w / 2 - 0.15), E.at(E.uEnd, E.off - E.w / 2 - 0.15), E.at(E.uEnd, E.off + E.w / 2), E.at(E.uTop, E.off + E.w / 2)]) });
  link('stair', E.at(E.u0, E.off, 0), E.at(E.uMid, E.off, E.yMid), E.w, { id: 'ext_1', main: true, risers: E.n1, rise: r3(E.rise), going: E.going });
  link('stair', E.at(E.u2, E.off, E.yMid), E.at(E.uTop, E.off, K.roofY), E.w, { id: 'ext_2', main: true, risers: E.n2, rise: r3(E.rise), going: E.going });
  link('door', E.at(E.uTop + E.land / 2, E.off, K.roofY), E.at(E.uTop + E.land / 2, -0.9, K.roofY), E.gate, { id: 'roof_gate', main: true, height: 2.0 });
  const dr = K.discR + (E.discN - 1) * E.discGoing;
  link('stair', pol(dr, E.discAz, K.roofY), pol(K.discR, E.discAz, K.discY), 1.4, { id: 'disc_steps', main: true, risers: E.discN, rise: r3((K.discY - K.roofY) / E.discN), going: E.discGoing });
  link('door', pol(K.latR + 0.7, ST.bayB, K.discY), pol(laneMid('out'), ST.bayB, K.discY), 1.2, { id: 'lattice_gate', main: true, height: ST.doorH });

  // ---- the stair in the annulus: two runs of alternating landings
  const levels = (list) => list.map(([y, side]) => ({ y: r3(y), side }));
  const lo = [[K.discY, 'B']]; for (let i = 0; i <= 32; i++) lo.push([10.8 + 2.7 * i, i % 2 ? 'B' : 'A']);
  for (const [y, s] of [[100, 'B'], [102.5, 'A'], [105, 'B'], [107.5, 'A'], [110, 'B'], [112.5, 'A'], [115, 'B'], [117.5, 'A'], [120, 'B']]) lo.push([y, s]);
  const hi = []; for (let i = 0; i <= 26; i++) hi.push([129.6 + 2.7 * i, i % 2 ? 'B' : 'A']);
  for (const [y, s] of [[202.24, 'B'], [204.68, 'A'], [207.12, 'B'], [209.56, 'A'], [212, 'B'], [214.25, 'A'], [216.5, 'B'], [219, 'A'], [221.5, 'B'], [224, 'A']]) hi.push([y, s]);
  const zoneOf = (y0, y1) => (y0 >= K.podBase - 0.01 && y1 <= 120.01) || y0 >= 211.99 ? 'well' : y0 >= K.latTop - 0.01 ? 'bowl' : 'open';
  const noSlab = new Set([K.discY, K.drum2Top, K.deckY]);
  const afterRun = () => {
    link('door', pol(laneMid('out'), ST.bayB, 120), pol(K.wellR + 0.6, ST.bayB, 120), ST.doorW, { id: 'well_120', main: true, height: ST.doorH });
    link('door', pol(DRUM1_AP - 0.6, ST.bayB, 120), pol(K.drum1R + 0.4, ST.bayB, 120), 0.9, { id: 'terrace_door', main: true, height: 2.1 });
    link('ladder', pol(K.drum1R, F4AZ, 120), pol(K.drum1R, F4AZ, K.terrace2Y), 0.5, { id: 'L4_caged', main: true, cage: true });
    link('hatch', pol(K.drum1R, F4AZ, K.terrace2Y), pol(K.drum1R - 0.9, F4AZ, K.terrace2Y), 0.9, { id: 'terrace2_gate', main: true });
    const run = (K.drum2Top - K.terrace2Y) / Math.tan(SHIP.ang * RAD);
    link('ladder', pol(SHIP.rTop + run, SHIP.az, K.terrace2Y), pol(SHIP.rTop, SHIP.az, K.drum2Top), SHIP.w, { id: 'L5_ship', main: true, pitch: SHIP.ang });
    link('door', pol(K.latR + 0.35, ST.bayA, K.drum2Top), pol(laneMid('out') + 0.1, ST.bayA, K.drum2Top), 1.2, { id: 'lattice_gate_130', main: true, height: ST.doorH });
  };
  for (const [ri, list] of [[0, levels(lo)], [1, levels(hi)]]) {
    list.forEach((lv, i) => {
      const nx = list[i + 1], pv = list[i - 1], A = lv.side === 'A';
      const L = { ...lv, zone: zoneOf(lv.y, lv.y), slab: !noSlab.has(lv.y), in: (A ? ST.A : ST.B).slice(), out: (A ? ST.A : ST.B).slice(), first: !pv, last: !nx, run: ri };
      if (nx) {
        const dy = nx.y - lv.y, n = Math.ceil(dy / ST.maxRise - 1e-6), lane = A ? 'in' : 'out', dir = A ? 1 : -1, a0 = A ? ST.A[1] : ST.B[0], a1 = a0 + dir * (n - 1) * ST.step;
        const f = { lane, dir, y0: lv.y, y1: nx.y, n, rise: dy / n, a0, a1, zone: zoneOf(lv.y, nx.y), run: ri }; flights.push(f); L.up = f; nx.arrive = f;
      }
      if (lv.arrive) { const f = lv.arrive; if (A) L.out[1] = Math.max(L.out[1], f.a1); else L.in[0] = Math.min(L.in[0], f.a1); L.down = f; }
      landings.push(L);
      if (L.slab) {
        const m = (ST.lanes.in[1] + ST.lanes.out[0]) / 2, p = [];
        for (let k = 0; k <= 3; k++) p.push(xz(ST.r0, lerp(L.in[0], L.in[1], k / 3)));
        p.push(xz(m, L.in[1]), xz(m, L.out[1])); for (let k = 3; k >= 0; k--) p.push(xz(ST.r1, lerp(L.out[0], L.out[1], k / 3)));
        p.push(xz(m, L.out[0]), xz(m, L.in[0]));
        deck(`landing_${lv.side}_${lv.y}`, lv.y, { poly: p }, { stair: true });
      }
      if (nx) {
        const f = L.up, rm = laneMid(f.lane);
        link('stair', pol(rm, f.a0, f.y0), pol(rm, f.a1, f.y1), 0.9, { id: `flight_${f.y0}`, main: true, risers: f.n, rise: r3(f.rise), going: r3(rm * ST.step * RAD), arc: [r3(rm), r3(f.a0), r3(f.a1)], zone: f.zone });
        if (nx.y === 212 || nx.y === K.deckY) link('hatch', pol(rm, f.a1, f.y1), pol(rm, f.a1 + f.dir * 6, f.y1), 0.9, { id: `stair_hatch_${nx.y}`, main: true });
      }
    });
    if (ri === 0) afterRun();
  }
  // decks and side doors of the lower pod
  deck('pod_base', K.podBase, { ring: [K.coreR, K.wellR] }, { note: 'plate under the pod; open over the stair sector' });
  K.floors.forEach((y, i) => { deck(`pod_${y}`, y, { ring: [K.wellR, (i ? K.bodyR : K.obsR) - 0.1] }); link('door', pol(laneMid('out'), ST.bayB, y), pol(K.wellR + 0.6, ST.bayB, y), ST.doorW, { id: `well_${y}`, height: ST.doorH }); });
  deck('drum_room_120', 120, { ring: [K.wellR, DRUM1_AP - 0.1] });
  for (const y of [...K.floors, 120, ...K.upFloors]) deck(`lobby_${y}`, y, { poly: sector(K.coreR, K.wellR, LOBBY[0], LOBBY[1], 16) }, { note: 'lift lobby' });
  deck('lobby_0', 0, { ring: [K.coreR, 8.0] }, { note: 'lift lobby in the base, inside the mosaic drum' });
  LIFT_AZ.forEach((az, k) => link('lift', pol(K.coreR + 0.5, az, LIFT_STOPS[k][0]), pol(K.coreR + 0.5, az, LIFT_STOPS[k][LIFT_STOPS[k].length - 1]), LIFT.w, { id: `lift_${k}`, stops: LIFT_STOPS[k], height: LIFT.h, power: true }));
  deck('terrace_1', K.terraceY, { ring: [K.drum1R, K.parapetR] });
  deck('terrace_2', K.terrace2Y, { ring: [K.drum2R, DRUM1_AP] });
  deck('drum_roof', K.drum2Top, { ring: [K.coreR, K.drum2R] });
  // boom levels: ring catwalk in the annulus, door through the lattice, cantilever platform
  for (const y of K.boomY) {
    deck(`boom_ring_${y}`, y, { ring: [ST.r0, ST.r1] }, { note: 'open over the stair sector' });
    for (const az of K.boomAz) {
      const [p0, p1, w] = K.boomPlat, h = Math.asin(w / 2 / p1) / RAD;
      deck(`boom_${y}_${az}`, y, { poly: [xz(ST.r1, az - 6), xz(p0, az - 6), xz(p1, az - h), xz(p1, az + h), xz(p0, az + 6), xz(ST.r1, az + 6)] });
      link('door', pol(ST.r1 - 0.4, az, y), pol(p0 + 0.6, az, y), 1.0, { id: `boom_door_${y}_${az}`, height: ST.doorH });
    }
  }
  // upper pod
  K.upFloors.forEach((y) => { deck(`upper_${y}`, y, { ring: [K.wellR, K.up1R - 0.4] }); link('door', pol(laneMid('out'), ST.bayB, y), pol(K.wellR + 0.6, ST.bayB, y), ST.doorW, { id: `well_${y}`, height: ST.doorH }); });
  deck('upper_deck', K.deckY, { ring: [MAST.sec[0][2], K.deckR] }, { note: 'open-air antenna deck behind the upper screen; slot over the arriving flight' });

  // ---- mast: door at deck level, staggered caged ladders inside sections 1-3, step pegs outside above 322.6
  const md = MAST.doorAz;
  link('door', pol(MAST.sec[0][2] + 0.6, md[0], K.deckY), pol(MAST.sec[0][2] - 0.6, md[0], K.deckY), MAST.doorW, { id: 'mast_door_224', main: true, height: MAST.doorH });
  const rests = [MAST.rest1, MAST.rest2, MAST.rest3]; let k = 0;
  rests.forEach((rs, s) => {
    const rin = MAST.sec[s][2] - MAST.wall;
    rs.forEach((y, i) => { if (s === 0 || i > 0) deck(`mast_${y}`, y, { ring: [0, r3(s < 2 && i === rs.length - 1 ? MAST.sec[s + 1][2] - MAST.wall : rin)] }); });
    for (let i = 0; i < rs.length - 1; i++, k++) { const az = MAST.ladAz[k % 2]; link('ladder', pol(MAST.ladR[s], az, rs[i]), pol(MAST.ladR[s], az, rs[i + 1]), 0.5, { id: `mast_ladder_${rs[i]}`, main: true, cage: true, inside: true }); }
  });
  MAST.collarY.forEach((y, i) => deck(`collar_${y}`, y, { ring: [MAST.sec[i + 1][2], MAST.collarR[i]] }));
  link('door', pol(MAST.sec[1][2] - 0.6, md[1], 264), pol(MAST.sec[1][2] + 0.6, md[1], 264), MAST.doorW, { id: 'mast_door_264', height: MAST.doorH });
  link('door', pol(MAST.sec[2][2] - 0.6, md[1], 293), pol(MAST.sec[2][2] + 0.6, md[1], 293), MAST.doorW, { id: 'mast_door_293', height: MAST.doorH });
  const yb = MAST.rest3[4], r3s = MAST.sec[2][2], pa = MAST.pegAz;
  link('door', pol(r3s - 0.55, md[2], yb), pol(r3s + 0.55, md[2], yb), MAST.doorW, { id: 'mast_door_322', main: true, height: MAST.doorH });
  deck('mast_balcony', yb, { poly: sector(r3s, r3s + 1.0, md[2] - 30, md[2] + 55) });
  link('ladder', pol(r3s + 0.18, pa[0] + 35, yb), pol(r3s + 0.18, pa[0] + 35, 325), 0.46, { id: 'pegs_322', main: true, cage: false });
  link('hatch', pol(r3s + 0.18, pa[0] + 35, 325), pol(r3s + 0.18, pa[0] + 62, 325), 0.9, { id: 'collar_hatch_325', main: true });
  const r4 = MAST.sec[3][2] + 0.18, r5 = MAST.sec[4][2] + 0.17;
  for (let i = 0; i < MAST.pegs4.length - 1; i++) {
    link('ladder', pol(r4, pa[1], MAST.pegs4[i]), pol(r4, pa[1], MAST.pegs4[i + 1]), 0.46, { id: `pegs_${MAST.pegs4[i]}`, main: true, cage: false });
    if (i < MAST.pegs4.length - 2) deck(`mast_ledge_${MAST.pegs4[i + 1]}`, MAST.pegs4[i + 1], { poly: sector(MAST.sec[3][2], MAST.sec[3][2] + 0.7, pa[1] + 14, pa[1] + 75) });
  }
  link('hatch', pol(r4, pa[1], 356), pol(MAST.sec[4][2] + 0.45, pa[1] + 50, 356), 0.9, { id: 'collar_hatch_356', main: true });
  for (let i = 0; i < MAST.pegs5.length - 1; i++) {
    link('ladder', pol(r5, pa[2], MAST.pegs5[i]), pol(r5, pa[2], MAST.pegs5[i + 1]), 0.46, { id: `pegs_${MAST.pegs5[i]}`, main: true, cage: false });
    deck(i ? 'flag_bracket' : `mast_ledge_${MAST.pegs5[i + 1]}`, MAST.pegs5[i + 1], { poly: sector(MAST.sec[4][2], MAST.sec[4][2] + 0.7, pa[2] + 12, pa[2] + 80) });
  }
  return { decks, links, flights, landings };
}
const ROUTE = buildRoute();

// ------------------------------------------------------------------------------------------------------------------------------
// Lattice cylinder and core
// ------------------------------------------------------------------------------------------------------------------------------
const colAz = (k) => K.colAz0 + 30 * k;
const bayIndex = (az) => BAYS.indexOf(((az % 360) + 360) % 360);
// panels (bay : half tier) left without X bracing so that a person can pass: the roof-disc level, the gate at 129.6, the boom doors
const OPEN = new Set();
for (let k = 0; k < 12; k++) OPEN.add(k + ':1');
OPEN.add(bayIndex(ST.bayA) + ':' + Math.round(K.drum2Top / K.half));
for (const y of K.boomY) for (const az of K.boomAz) OPEN.add(bayIndex(az) + ':' + Math.round(y / K.half));
const RINGS = [], HALVES = [];                    // ring levels and braced half tiers (index n: y = 5.4 n)
for (let n = 2; n <= 18; n++) { RINGS.push(n); if (n < 18) HALVES.push(n); }
for (let n = 24; n <= 37; n++) { RINGS.push(n); if (n < 37) HALVES.push(n); }

// one 10.8 m tier (two half tiers n, n + 1) of rings, X bracing, tie plates and the flanged joint at its foot
function latticeHalf(g, lod, n) {
  const y0 = n * K.half, y1 = y0 + K.half, col = C.cream, seg = lod ? 3 : 5;
  for (let k = 0; k < 12; k++) {
    const a0 = colAz(k) + TWIN, a1 = colAz(k + 1) - TWIN;
    if (!OPEN.has(k + ':' + n)) { g.bar(PAINT, pol(RC, a0, y0), pol(RC, a1, y1), 0.1, 0.1, { seg, color: col }); g.bar(PAINT, pol(RC, a1, y0), pol(RC, a0, y1), 0.1, 0.1, { seg, color: col }); }
    if (!lod) for (const f of [0.25, 0.75]) { const y = lerp(y0, y1, f), a = colAz(k); g.quad(PAINT, pol(RC, a - TWIN, y - 0.16), pol(RC, a + TWIN, y - 0.16), pol(RC, a + TWIN, y + 0.16), pol(RC, a - TWIN, y + 0.16), { color: col, double: true }); }
  }
}
function latticeRing(g, lod, n) {
  const y = n * K.half, r = n % 2 ? 0.11 : 0.15, col = C.cream;
  for (let k = 0; k < 12; k++) {
    if (lod) { g.bar(PAINT, pol(RC, colAz(k), y), pol(RC, colAz(k + 1), y), r, r, { seg: 3, color: col }); continue; }
    g.bar(PAINT, pol(RC, colAz(k) - TWIN, y), pol(RC, colAz(k) + TWIN, y), r, r, { seg: 5, color: col });
    g.bar(PAINT, pol(RC, colAz(k) + TWIN, y), pol(RC, colAz(k + 1) - TWIN, y), r, r, { seg: 5, color: col });
    if (n % 2 === 0) for (const s of [-1, 1]) { const [x, , z] = pol(RC, colAz(k) + s * TWIN); g.cyl(PAINT, x, z, y - 0.07, y + 0.07, 0.27, 0.27, { seg: 6, caps: 'tb', color: col }); }
  }
}
// mesh infill of a bay (y0..y1); gate = leave a doorway w wide in the middle with posts, lintel and a leaf standing open
function bayMesh(g, k, y0, y1, gate) {
  const a0 = colAz(k) + TWIN, a1 = colAz(k + 1) - TWIN, A = pol(RC, a0, 0), B = pol(RC, a1, 0), L = Math.hypot(B[0] - A[0], B[2] - A[2]), col = C.galv;
  g.push(M.mul(M.translate(A[0], 0, A[2]), M.rotY(Math.atan2(-(B[2] - A[2]), B[0] - A[0]))));                     // local x along the chord A -> B
  const bars = (x0, x1) => { const n = Math.max(1, Math.round((x1 - x0) / 0.22)); for (let i = 0; i <= n; i++) g.box(PAINT, lerp(x0, x1, i / n) - 0.012, y0 + 0.08, -0.012, lerp(x0, x1, i / n) + 0.012, y1 - 0.2, 0.012, { color: col, skip: 'yY' }); for (const y of [y0 + 0.08, (y0 + y1) / 2, y1 - 0.22]) g.box(PAINT, x0, y, -0.02, x1, y + 0.04, 0.02, { color: col, skip: 'xX' }); };
  if (!gate) bars(0.18, L - 0.18);
  else {
    const m = L / 2, w = gate / 2;
    if (m - w - 0.3 > 0.15) { bars(0.18, m - w - 0.06); bars(m + w + 0.06, L - 0.18); }
    for (const s of [-1, 1]) g.box(PAINT, m + s * w + (s < 0 ? -0.07 : 0), y0, -0.04, m + s * w + (s < 0 ? 0 : 0.07), y0 + ST.doorH + 0.07, 0.04, { color: C.cream });
    g.box(PAINT, m - w, y0 + ST.doorH, -0.04, m + w, y0 + ST.doorH + 0.07, 0.04, { color: C.cream });
    g.push(M.mul(M.translate(m - w, 0, 0.05), M.rotY(-105 * RAD)));                                                 // leaf swung out
    const lw = gate - 0.04; for (let i = 0; i <= 5; i++) g.box(PAINT, lw * i / 5 - 0.012, y0 + 0.1, -0.012, lw * i / 5 + 0.012, y0 + ST.doorH - 0.05, 0.012, { color: col, skip: 'yY' });
    for (const y of [y0 + 0.1, y0 + 1.0, y0 + ST.doorH - 0.09]) g.box(PAINT, 0, y, -0.02, lw, y + 0.04, 0.02, { color: col, skip: 'xX' });
    g.pop();
  }
  g.pop();
}
function buildLattice(g, lod) {
  const col = C.cream;
  if (lod === 2) {            // skyline: twin columns as ribbons round a dark core
    for (const [y0, y1] of [[K.roofY, K.podBase], [K.drum2Top, K.latTop]]) for (let k = 0; k < 12; k++) g.quad(PAINT, pol(K.latR, colAz(k) - 5.5, y0), pol(K.latR, colAz(k) + 5.5, y0), pol(K.latR, colAz(k) + 5.5, y1), pol(K.latR, colAz(k) - 5.5, y1), { color: col, double: true });
    g.cyl(PAINT, 0, 0, K.roofY, K.podBase, K.coreR + 0.6, K.coreR + 0.6, { seg: 8, color: mix(C.coreLo, col, 0.6) }); g.cyl(PAINT, 0, 0, K.drum2Top, K.latTop, K.coreR + 0.6, K.coreR + 0.6, { seg: 8, color: mix(C.coreHi, col, 0.55) });
    return;
  }
  for (let k = 0; k < 12; k++) for (const s of [-1, 1]) {
    const [x, , z] = pol(RC, colAz(k) + s * TWIN);
    if (lod) { g.cyl(PAINT, x, z, K.roofY, K.podBase, K.tubeR, K.tubeR, { seg: 4, color: col }); g.cyl(PAINT, x, z, K.drum2Top, K.latTop, K.tubeR, K.tubeR, { seg: 4, color: col }); }
    else g.cyl(PAINT, x, z, K.roofY, K.deckY - 0.12, K.tubeR, K.tubeR, { seg: 6, color: col });
  }
  for (const n of RINGS) if (!lod || n % 2 === 0) latticeRing(g, lod, n);
  if (!lod) for (const n of HALVES) latticeHalf(g, lod, n);
  else for (const n of HALVES) if (n % 2 === 0) for (let k = 0; k < 12; k++) { if (OPEN.has(k + ':' + n) || OPEN.has(k + ':' + (n + 1))) continue; const y0 = n * K.half, y1 = y0 + 2 * K.half, a0 = colAz(k) + TWIN, a1 = colAz(k + 1) - TWIN; g.bar(PAINT, pol(RC, a0, y0), pol(RC, a1, y1), 0.1, 0.1, { seg: 3, color: C.cream }); g.bar(PAINT, pol(RC, a1, y0), pol(RC, a0, y1), 0.1, 0.1, { seg: 3, color: C.cream }); }
  // core: ribbed panels, dark blue-grey below the pod, vivid blue between the pods, a joint band at every ring
  const cs = lod ? 16 : 32;
  g.cyl(GRATE, 0, 0, K.roofY, K.podBase, K.coreR, K.coreR, { seg: cs, color: shade(C.coreLo, 2.0) });
  g.cyl(GRATE, 0, 0, K.drum2Top, K.latTop, K.coreR, K.coreR, { seg: cs, color: shade(C.coreHi, 1.9) });
  if (lod) return;
  g.cyl(PAINT, 0, 0, K.podBase, K.drum2Top, K.coreR, K.coreR, { seg: cs, color: C.grey }); g.cyl(PAINT, 0, 0, K.latTop, K.deckY - 0.1, K.coreR, K.coreR, { seg: cs, color: C.grey });
  for (const n of RINGS) g.cyl(PAINT, 0, 0, n * K.half - 0.14, n * K.half + 0.14, K.coreR + 0.035, K.coreR + 0.035, { seg: cs, color: n < 20 ? shade(C.coreLo, 0.75) : shade(C.coreHi, 0.7) });
  // roof-disc level: mesh between the columns, one gate (the way in)
  for (let k = 0; k < 12; k++) bayMesh(g, k, K.discY, 2 * K.half - 0.15, k === bayIndex(ST.bayB) ? 1.2 : 0);
  // doorway frames in the other open panels
  const portal = (az, y) => { const k = bayIndex(az), A = pol(RC, colAz(k) + TWIN, y), B = pol(RC, colAz(k + 1) - TWIN, y), m = [(A[0] + B[0]) / 2, y, (A[2] + B[2]) / 2], L = Math.hypot(B[0] - A[0], B[2] - A[2]), d = [(B[0] - A[0]) / L, 0, (B[2] - A[2]) / L];
    const P = (s, h) => [m[0] + d[0] * s * 0.62, y + h, m[2] + d[2] * s * 0.62];
    for (const s of [-1, 1]) tube(g, P(s, 0), P(s, ST.doorH + 0.1), 0.04, col, 4); tube(g, P(-1, ST.doorH + 0.1), P(1, ST.doorH + 0.1), 0.04, col, 4);
    for (const s of [-1, 1]) { const E = s < 0 ? A : B; rail(g, [P(s, 0), [lerp(P(s, 0)[0], E[0], 0.8), y, lerp(P(s, 0)[2], E[2], 0.8)]], { color: col, posts: false }); } };
  portal(ST.bayA, K.drum2Top); for (const y of K.boomY) for (const az of K.boomAz) portal(az, y);
  // radial hinged links between lattice and rosette (S)
  for (let k = 0; k < 12; k++) tube(g, pol(RC, colAz(k), 90.6), pol(K.neckR - 0.05, colAz(k), 90.6), 0.09, col, 4);
}

// ------------------------------------------------------------------------------------------------------------------------------
// Stairs: the steel stair on the base, the steps onto the roof disc, the dog-leg stair in the annulus
// ------------------------------------------------------------------------------------------------------------------------------
function curvedFlight(g, f, lod) {
  const [r0, r1] = ST.lanes[f.lane], s = ST.step * f.dir, col = C.cream, nT = f.n - 1;
  const yAt = (a) => f.y0 + (a - f.a0) / s * f.rise;                                                  // line through the back edges of the treads
  if (lod) { const m = 4; for (let j = 0; j < m; j++) { const p = lerp(f.a0, f.a1, j / m), q = lerp(f.a0, f.a1, (j + 1) / m); g.quad(PAINT, pol(r0, p, yAt(p) + f.rise), pol(r1, p, yAt(p) + f.rise), pol(r1, q, yAt(q) + f.rise), pol(r0, q, yAt(q) + f.rise), { color: C.tread, double: true }); } return; }
  for (let i = 1; i <= nT; i++) { const y = f.y0 + i * f.rise; ringSlab(g, GRATE, r0, r1, f.a0 + (i - 1) * s, f.a0 + i * s, y - 0.04, y, { n: 1, inner: false, outer: false, color: C.tread }); }
  const m = Math.ceil(nT / 2), ang = (j) => lerp(f.a0, f.a1, j / m);
  for (const rr of [r0, r1]) for (let j = 0; j < m; j++) { const p = ang(j), q = ang(j + 1); g.quad(PAINT, pol(rr, p, yAt(p) - 0.24), pol(rr, q, yAt(q) - 0.24), pol(rr, q, yAt(q) + 0.04), pol(rr, p, yAt(p) + 0.04), { color: col, double: true }); }
  const line = (rr) => Array.from({ length: m + 1 }, (_, j) => pol(rr, ang(j), yAt(ang(j)) + f.rise * 0.5));
  rail(g, line(f.lane === 'in' ? r1 + 0.01 : r0 - 0.01), { color: col });
  if (f.lane === 'in') rail(g, line(r0 + 0.05), { color: col, posts: false, mid: false, h: 1.0 });
  else if (f.zone === 'well') rail(g, line(r1 - 0.05), { color: col, posts: false, mid: false, h: 1.0 });
  else rail(g, line(r1 - 0.03), { color: col });
}
function stairLanding(g, L, lod) {
  if (!L.slab) return;
  const y = L.y, t = 0.06, li = ST.lanes.in, lo = ST.lanes.out, mid = (li[1] + lo[0]) / 2, col = C.cream, A = L.side === 'A';
  ringSlab(g, GRATE, li[0], mid, L.in[0], L.in[1], y - t, y, { color: C.tread, n: lod ? 1 : 2, inner: false, outer: false, ends: !lod });
  ringSlab(g, GRATE, mid, lo[1], L.out[0], L.out[1], y - t, y, { color: C.tread, n: lod ? 1 : 2, inner: false, outer: !lod, ends: !lod });
  if (lod) return;
  const boom = K.boomY.includes(y), open = L.zone !== 'well';
  g.quad(PAINT, pol(lo[1], L.out[0], y - 0.22), pol(lo[1], L.out[1], y - 0.22), pol(lo[1], L.out[1], y), pol(lo[1], L.out[0], y), { color: col, double: true });      // fascia beam
  for (const a of [L.in[0], L.in[1]]) g.quad(PAINT, pol(li[0], a, y - 0.22), pol(lo[1], a, y - 0.22), pol(lo[1], a, y), pol(li[0], a, y), { color: col, double: true });
  if (open && !(boom && A)) rail(g, arcPts(lo[1] - 0.03, L.out[0], L.out[1], y, 5), { color: col });                                    // outer side
  if (open && !(boom && A)) { const e = A ? L.in[0] : L.out[1]; rail(g, [pol(li[0] + 0.03, e, y), pol(lo[1] - 0.03, e, y)], { color: col }); }    // closed end of the sector
  // a lane with no flight at the open edge gets a rail across it
  const inEdge = A ? L.in[1] : L.in[0], outEdge = A ? L.out[1] : L.out[0], inUsed = A ? L.up : L.down, outUsed = A ? L.down : L.up;
  if (!inUsed) rail(g, [pol(li[0] + 0.03, inEdge, y), pol(mid, inEdge, y)], { color: col });
  if (!outUsed) rail(g, [pol(mid, outEdge, y), pol(lo[1] - 0.03, outEdge, y)], { color: col });
  if (Math.abs(inEdge - outEdge) > 0.5) rail(g, [pol(mid, inEdge, y), pol(mid, outEdge, y)], { color: col, posts: false });               // step between the lanes
}
function buildStair(g, lod) {
  if (lod === 2) return;
  for (const f of ROUTE.flights) if (!lod || f.zone === 'open') curvedFlight(g, f, lod);
  for (const L of ROUTE.landings) if (!lod || L.zone === 'open') stairLanding(g, L, lod);
  // steel stair up the north wall of the base building
  const E = EXT, col = C.galv, d = E.u;
  const p1 = flight(g, E.at(E.u0, E.off, 0), d, E.n1, E.rise, E.going, { w: E.w, color: col, lod });
  flight(g, E.at(E.u2, E.off, E.yMid), d, E.n2, E.rise, E.going, { w: E.w, color: col, lod });
  for (const [s, y, len] of [[E.uMid, E.yMid, E.land], [E.uTop, K.roofY, E.land]]) {
    const o = E.at(s, E.off, 0); g.push(M.mul(M.translate(o[0], 0, o[2]), M.rotY(Math.atan2(d[0], d[1]))));
    g.box(GRATE, -E.w / 2 - (y > 5 ? 0.15 : 0), y - 0.06, 0, E.w / 2, y, len, { color: C.tread });
    if (!lod) {
      for (const [x, z] of [[-E.w / 2 + 0.05, 0.05], [E.w / 2 - 0.05, 0.05], [-E.w / 2 + 0.05, len - 0.05], [E.w / 2 - 0.05, len - 0.05]]) g.box(PAINT, x - 0.05, 0, z - 0.05, x + 0.05, y - 0.06, z + 0.05, { color: col, skip: 'yY' });
      rail(g, [[E.w / 2 - 0.02, y, 0], [E.w / 2 - 0.02, y, len]], { color: col });
      if (y > 5) rail(g, [[E.w / 2 - 0.02, y, len], [-E.w / 2 - 0.1, y, len]], { color: col }); else rail(g, [[-E.w / 2 + 0.02, y, 0], [-E.w / 2 + 0.02, y, len]], { color: col });
    }
    g.pop();
  }
  // concrete steps from the roof up onto the disc
  const dr = K.discR + (E.discN - 1) * E.discGoing, c = Math.cos(E.discAz * RAD), sn = Math.sin(E.discAz * RAD);
  flight(g, pol(dr, E.discAz, K.roofY), [-c, -sn], E.discN, (K.discY - K.roofY) / E.discN, E.discGoing, { w: 1.4, solid: 'concrete', tail: 0.06, color: col, lod });
}

// ------------------------------------------------------------------------------------------------------------------------------
// Base building (stylobate): triangle with cut corners, two storeys, roof with the raised disc, leg pads
// ------------------------------------------------------------------------------------------------------------------------------
const STONE = 'marble', STONE_COL = shade(C.stone, 1.25);
// facade space for a wall a -> b with the outside on the left hand: origin at b, u runs back toward a, +z out
function facadeM(a, b) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; return { L, n, m: M.mul(M.translate(b[0], 0, b[1]), M.rotY(Math.atan2(n[0], n[1]))) }; }
const BASE_EDGES = K.basePoly.map((a, i) => ({ a, b: K.basePoly[(i + 1) % K.basePoly.length], ...facadeM(a, K.basePoly[(i + 1) % K.basePoly.length]) }));
const BASE_DOORS = [            // edge, distance from the edge start, width, height, type
  [0, 6.1, 1.0, 2.1, 'steel'], [1, 6.5, 3.0, 3.0, 'load'], [1, 11.2, 1.0, 2.1, 'steel'], [1, 28.8, 1.0, 2.1, 'steel'], [1, 83.5, 1.0, 2.1, 'steel'],
  [2, 2.92, 2.4, 2.6, 'glass'], [3, 15, 1.0, 2.1, 'steel'], [3, 46.2, 1.0, 2.1, 'steel'], [3, 77, 1.0, 2.1, 'steel'], [4, 6.1, 1.0, 2.1, 'steel'],
  [5, 38.2, 2.0, 2.4, 'glass'], [5, 41.6, 2.0, 2.4, 'glass'], [5, 45.0, 2.0, 2.4, 'glass'],
];
const BASE_RIBBON = [[[2, 10.2]], [[2, 12.4], [27.2, 88.2]], [], [[3, 89.4]], [[2, 10.2]], [[3, 80.3]]];      // upper-storey window bands per edge
const BASE_WIN1 = [null, null, null, [3, 89.4], null, [3, 80.3]];                                              // ground-storey window rhythm per edge
const doorRecord = (edge, u, w) => { const e = edge, t = u / e.L; return [r3(lerp(e.a[0], e.b[0], t)), r3(lerp(e.a[1], e.b[1], t)), r3(Math.atan2(e.n[0], e.n[1])), w]; };

function glazing(g, lod, R, u0, u1, y0, y1, z, o = {}) {
  const k = o.glass || (R() < (o.lit ?? 0.1) ? 'glass_lit' : 'glass'); g.box(k, u0, y0, z - 0.02, u1, y1, z, { only: lod ? 'Z' : 'Zz', fit: true, color: o.tint });
  if (lod) return;
  const fc = o.frame || C.white, t = o.t || 0.06, f = (a, b, c, d) => g.box('frame', a, b, z, c, d, z + 0.05, { skip: 'z', color: fc });
  f(u0, y0, u0 + t, y1); f(u1 - t, y0, u1, y1); f(u0 + t, y0, u1 - t, y0 + t); f(u0 + t, y1 - t, u1 - t, y1);
  const n = o.mull ? Math.max(1, Math.round((u1 - u0) / o.mull)) : 1; for (let i = 1; i < n; i++) f(lerp(u0, u1, i / n) - t / 2, y0 + t, lerp(u0, u1, i / n) + t / 2, y1 - t);
  if (o.trans) f(u0 + t, o.trans - t / 2, u1 - t, o.trans + t / 2);
}
// a door in a facade opening (the opening is cut by wall()): recessed leaf of its own
function facadeDoor(g, lod, u, w, h, type, y = 0) {
  const z = lod ? 0.01 : -0.2;
  if (type === 'glass') { g.box('glass', u - w / 2, y, z - 0.02, u + w / 2, y + h, z, { only: 'Z', fit: true }); if (!lod) { const f = (a, b, c, d) => g.box('frame', a, b, z, c, d, z + 0.05, { skip: 'z', color: hex(0x3a3d40) }); f(u - w / 2, y, u - w / 2 + 0.07, y + h); f(u + w / 2 - 0.07, y, u + w / 2, y + h); f(u - 0.04, y, u + 0.04, y + h); f(u - w / 2, y + h - 0.08, u + w / 2, y + h); for (const s of [-1, 1]) g.box('steel', u + s * 0.12 - 0.015, y + 0.9, z + 0.05, u + s * 0.12 + 0.015, y + 1.3, z + 0.09); } return; }
  const col = type === 'load' ? hex(0x7d868c) : hex(0x5f6a70);
  g.box(type === 'load' ? 'metal_shutter' : PAINT, u - w / 2, y, z - 0.04, u + w / 2, y + h, z, { only: 'Z', color: col });
  if (!lod && type !== 'load') g.box('steel', u + w / 2 - 0.16, y + 0.95, z, u + w / 2 - 0.1, y + 1.12, z + 0.07);
}
function buildBase(g, lod) {
  const R = RNG(701), H1 = K.storey1, HR = K.roofY, HP = K.roofY + K.parapet;
  if (lod === 2) {
    g.prism(STONE, K.basePoly, 0, HP, { caps: 't', color: STONE_COL }); g.cyl('concrete', 0, 0, HP, K.discY, K.discR, K.discR, { seg: 16, caps: 't', color: C.gravel });
    return;
  }
  BASE_EDGES.forEach((e, ei) => {
    g.push(e.m);
    const F = (u) => e.L - u, doors = BASE_DOORS.filter((d) => d[0] === ei), ops1 = [], draw = [];
    for (const [, u, w, h, type] of doors) { ops1.push([F(u) - w / 2, F(u) + w / 2, 0, h]); draw.push(() => facadeDoor(g, lod, F(u), w, h, type)); }
    if (BASE_WIN1[ei] && !lod) for (let u = BASE_WIN1[ei][0] + 1.5; u < BASE_WIN1[ei][1] - 1; u += 4.6) {
      if (doors.some((d) => Math.abs(d[1] - u) < d[2] / 2 + 2.4) || (ei === 5 && u > 32.5 && u < 50.7)) continue;
      ops1.push([F(u) - 0.9, F(u) + 0.9, 1.1, 3.5]); draw.push(() => glazing(g, lod, R, F(u) - 0.9, F(u) + 0.9, 1.1, 3.5, -0.2, { mull: 0.9, trans: 2.9 }));
    }
    wall(g, STONE, 0, e.L, 0, H1, ops1, { flat: lod > 0, color: STONE_COL }); draw.forEach((f) => f());
    const ops2 = [], draw2 = [];
    for (const [a, b] of BASE_RIBBON[ei]) {
      const n = Math.max(1, Math.round((b - a) / 3.1)), w = (b - a) / n;
      if (lod) { g.box('glass', F(b), 5.1, 0.005, F(a), 6.4, 0.015, { only: 'Z' }); continue; }
      for (let i = 0; i < n; i++) { const u0 = F(a + (i + 1) * w) + 0.2, u1 = F(a + i * w) - 0.2; ops2.push([u0, u1, 5.1, 6.4]); draw2.push(() => glazing(g, lod, R, u0, u1, 5.1, 6.4, -0.2, { mull: 1.3, lit: 0.2 })); }
    }
    wall(g, STONE, 0, e.L, H1, HR, ops2, { flat: lod > 0, color: STONE_COL }); draw2.forEach((f) => f());
    if (!lod) { g.push(M.mul(M.translate(e.L, 0, -0.3), M.rotY(Math.PI))); const mir = (o) => [e.L - o[1], e.L - o[0], o[2], o[3]];
      wall(g, 'plaster', 0, e.L, 0, H1, ops1.map(mir), { color: C.panel, rev: 0.001 }); wall(g, 'plaster', 0, e.L, H1, HR, ops2.map(mir), { color: C.panel, rev: 0.001 }); g.pop(); }
    // granite plinth, string course, parapet with coping (gap where the steel stair lands on edge 1)
    const gaps = ei === 1 ? [[F(EXT.uTop + EXT.land / 2 + EXT.gate / 2), F(EXT.uTop + EXT.land / 2 - EXT.gate / 2)]] : []; let u = 0;
    for (const [a, b] of [...gaps, [e.L, e.L]]) { if (a > u) { g.box(STONE, u, HR, -0.3, a, HP, 0, { skip: 'y', color: STONE_COL }); if (!lod) g.box('concrete', u - 0.03, HP, -0.34, a + 0.03, HP + 0.07, 0.05, { color: C.panel }); } u = b; }
    if (!lod) {
      let p = 0; for (const o of [...ops1.filter((q) => q[2] < 0.3).sort((s, t) => s[0] - t[0]), [e.L, e.L]]) { if (o[0] > p) g.box('marble', p, 0, 0, o[0], 0.6, 0.05, { skip: 'zy', color: shade(C.granite, 1.6) }); p = o[1]; }
      g.box('concrete', 0, H1 - 0.12, 0, e.L, H1 + 0.12, 0.08, { skip: 'z', color: C.panel });
      if (ei === 5) {         // west front: the original ceremonial entrance - canopy on round columns, granite apron
        const u0 = F(50.6), u1 = F(32.6); g.box('concrete', u0, 3.25, 0, u1, 3.6, 4.2, { color: C.panel }); g.box('marble', u0 - 1, 0, 0, u1 + 1, 0.04, 5.5, { only: 'Y', color: shade(C.granite, 1.6) });
        for (let i = 0; i < 4; i++) g.cyl('concrete', lerp(u0 + 0.6, u1 - 0.6, i / 3), 3.7, 0, 3.25, 0.28, 0.28, { seg: 10, color: C.panel });
      }
    }
    g.pop();
  });
  // roof, raised disc with vents, leg pads
  polySlab(g, 'concrete', K.basePoly, HR, { holes: lod ? [] : [BI.hatch], color: shade(C.gravel, 1.15), bottom: !lod, t: 0.3, ucolor: C.panel, step: lod ? 12 : 3 });
  if (!lod) buildBaseInterior(g);
  g.cyl('concrete', 0, 0, HR, K.discY, K.discR, K.discR, { seg: lod ? 24 : 48, color: C.panel });
  ringSlab(g, 'concrete', K.coreR - 0.1, K.discR, 0, 360, K.discY, K.discY, { n: lod ? 24 : 48, bottom: false, color: shade(C.gravel, 1.25) });
  for (const az of K.legAz) { const r = K.legR0 - K.legSlope * HR, [x, , z] = pol(r, az); g.at(x, HR, z, () => g.box('concrete', -2.6, 0, -1.5, 2.4, 0.5, 1.5, { skip: 'y', color: C.white }), -az * RAD); }
  if (lod) return;
  for (const az of [-5, 7, 19, 31, 55, 67, 79, 91]) { const [x, , z] = pol(10.5, az); g.at(x, K.discY, z, () => { g.box(PAINT, -3, 0, -0.4, 3, 0.55, 0.4, { skip: 'y', color: C.alu }); g.box(PAINT, -3.05, 0.55, -0.45, 3.05, 0.6, 0.45, { color: C.grey }); }, -az * RAD); }
  // mesh gate in the parapet at the head of the steel stair
  const o = EXT.at(EXT.uTop + EXT.land / 2 - EXT.gate / 2, -0.02, HR); g.push(M.mul(M.translate(o[0], HR, o[2]), M.rotY(Math.atan2(-EXT.u[1], EXT.u[0]) + 100 * RAD)));
  for (let i = 0; i <= 4; i++) g.box(PAINT, EXT.gate * i / 4 - 0.012, 0.05, -0.012, EXT.gate * i / 4 + 0.012, 1.1, 0.012, { color: C.galv, skip: 'yY' });
  for (const y of [0.05, 1.08]) g.box(PAINT, 0, y, -0.02, EXT.gate, y + 0.04, 0.02, { color: C.galv }); g.pop();
}

// ------------------------------------------------------------------------------------------------------------------------------
// Legs and rosette
// ------------------------------------------------------------------------------------------------------------------------------
const legAxis = (az, y) => pol(K.legR0 - K.legSlope * y, az, y);
function porthole(g, p, n, r = 0.28, lod = 0) { const l = Math.hypot(...n), q = [p[0] + n[0] / l * 0.05, p[1] + n[1] / l * 0.05, p[2] + n[2] / l * 0.05]; disc(g, DARK, q, n, r, lod ? 6 : 8, [1, 1, 1]); }
function buildLegs(g, lod) {
  const seg = lod === 2 ? 8 : lod ? 12 : 20, y0 = lod ? K.roofY - 0.6 : 0, n = lod === 2 ? 1 : lod ? 3 : 14;
  for (const az of K.legAz) {
    for (let i = 0; i < n; i++) { const ya = lerp(y0, K.legTop, i / n), yb = lerp(y0, K.legTop, (i + 1) / n); g.bar(PAINT, legAxis(az, ya), legAxis(az, yb), K.legRad(ya), K.legRad(yb), { seg, color: shade(C.white, i % 2 ? 0.965 : 1) }); }
    if (lod === 2) continue;
    const t = [-Math.sin(az * RAD), 0, Math.cos(az * RAD)];
    for (const y of [19, 30, 41, 52, 63]) for (const s of [-1, 1]) { const c = legAxis(az, y), r = K.legRad(y) - 0.02; porthole(g, [c[0] + t[0] * s * r, y, c[2] + t[2] * s * r], [t[0] * s, 0, t[2] * s], 0.25, lod); }
  }
}
const SLV = (y) => { const rs = K.sleeveRad(y); return { c: K.legR0 - K.legSlope * y, a: rs * Math.sqrt(1 + K.legSlope ** 2), b: rs }; };
const slvPoint = (az, y, psi, k = 1) => { const { c, a, b } = SLV(y), u = c + a * k * Math.cos(psi * RAD), v = b * k * Math.sin(psi * RAD), ca = Math.cos(az * RAD), sa = Math.sin(az * RAD); return [u * ca - v * sa, y, u * sa + v * ca]; };
function inSleeve(p, k = 1) {
  if (p[1] < K.mouthY - 0.01) return null; const { c, a, b } = SLV(p[1]);
  for (const az of K.legAz) { const ca = Math.cos(az * RAD), sa = Math.sin(az * RAD), u = p[0] * ca + p[2] * sa - c, v = -p[0] * sa + p[2] * ca; if ((u / (a * k)) ** 2 + (v / (b * k)) ** 2 < 1) return [(u / (a * a)) * ca - (v / (b * b)) * sa, 0, (u / (a * a)) * sa + (v / (b * b)) * ca]; }
  return null;
}
function archEdge(th) { let d = (((th - K.legAz[0] - 60) % 120) + 120) % 120; if (d > 60) d = 120 - d; return d < 34 ? K.archY - 3.4 * (1 - Math.sqrt(1 - d / 34)) : K.archY - 3.4; }
function buildRosette(g, lod) {
  const col = C.white, nu = lod === 2 ? 12 : lod ? 48 : 96, nv = lod === 2 ? 1 : lod ? 3 : 6, su = lod === 2 ? 8 : lod ? 16 : 32, sv = lod === 2 ? 2 : lod ? 5 : 10;
  const neck = (r) => (i, j) => { const th = i * 360 / nu, ye = archEdge(th); return pol(r, th, lerp(ye, K.neckTop, j / nv)); };
  const P = neck(K.neckR);
  sheet(g, PAINT, nu, nv, P, { color: col, skip: (i, j) => [P(i, j), P(i + 1, j), P(i, j + 1), P(i + 1, j + 1)].every((p) => inSleeve(p, 0.97)) });
  for (const az of K.legAz) {
    const S = (i, j) => slvPoint(az, lerp(K.mouthY, K.neckTop, j / sv), i * 360 / su);
    const inNeck = (p) => Math.hypot(p[0], p[2]) < K.neckR - 0.03 && p[1] > archEdge(Math.atan2(p[2], p[0]) / RAD) + 0.05;
    sheet(g, PAINT, su, sv, S, { color: col, skip: (i, j) => [S(i, j), S(i + 1, j), S(i, j + 1), S(i + 1, j + 1)].every(inNeck) });
    if (lod === 2) continue;
    // the open mouth: dark throat between the sleeve and the leg that enters it
    const ym = K.mouthY + 1.6, rl = K.legRad(ym) * 0.99;
    sheet(g, PAINT, su, 1, (i, j) => { const psi = i * 360 / su; if (j) return slvPoint(az, ym, psi, 0.995); const c = legAxis(az, ym), ca = Math.cos(az * RAD), sa = Math.sin(az * RAD), u = rl * 1.077 * Math.cos(psi * RAD), v = rl * Math.sin(psi * RAD); return [c[0] + u * ca - v * sa, ym, c[2] + u * sa + v * ca]; }, { color: shade(col, 0.12) });
    sheet(g, PAINT, su, 1, (i, j) => slvPoint(az, K.mouthY + j * 1.6, i * 360 / su, 0.995), { color: shade(col, 0.3), flip: true });
    for (const y of [84.2, 88.6]) for (const psi of [-64, -32, 0, 32, 64]) { const p = slvPoint(az, y, psi), n = inSleeve(slvPoint(az, y, psi, 0.9)); if (n && Math.hypot(p[0], p[2]) > K.neckR + 0.3) porthole(g, p, [n[0], Math.hypot(n[0], n[2]) * 0.4 * Math.cos(psi * RAD), n[2]], 0.3, lod); }
  }
  if (lod === 2) return;
  for (const y of [92.4, 95.3]) for (let i = 0; i < 24; i++) {               // porthole rows round the neck, on whichever skin is outermost there
    const th = i * 15 + 4.5; let r = 13, n = null; while (r > K.neckR && !(n = inSleeve(pol(r, th, y)))) r -= 0.04;
    if (r > K.neckR + 0.05) porthole(g, pol(r + 0.04, th, y), [n[0], Math.hypot(n[0], n[2]) * 0.4, n[2]], 0.3, lod); else porthole(g, pol(K.neckR, th, y), pol(1, th, 0), 0.3, lod);
  }
  if (lod) return;
  const Q = (i, j) => { const th = i * 360 / 48, ye = archEdge(th); return pol(K.neckR - 0.08, th, lerp(ye, K.neckTop, j / 3)); };
  sheet(g, PAINT, 48, 3, Q, { color: shade(col, 0.55), flip: true });                                                                   // inside skin, seen from the stair
}

// ------------------------------------------------------------------------------------------------------------------------------
// Lower pod (97-130): collars, observation band, three glazed storeys behind the sunshade screen, roof terraces, two drums
// ------------------------------------------------------------------------------------------------------------------------------
// quad given by four points, turned so that it faces `toward`
function facing(g, mat, a, b, c, d, toward, o = {}) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] >= 0) g.quad(mat, a, b, c, d, o); else g.quad(mat, a, d, c, b, o);
}
// straight member lying on a cylinder of radius R between (az, y) points A and B: face w wide, o.depth > 0 adds the two cheeks
function member(g, R, A, B, w, color, o = {}) {
  const s = R * RAD, d = [(B[0] - A[0]) * s, B[1] - A[1]], L = Math.hypot(d[0], d[1]), px = -d[1] / L * w / 2 / s, py = d[0] / L * w / 2;
  const c = [[A[0] - px, A[1] - py], [A[0] + px, A[1] + py], [B[0] + px, B[1] + py], [B[0] - px, B[1] - py]], P = (q, r = R) => pol(r, q[0], q[1]), out = pol(1, (A[0] + B[0]) / 2, 0);
  facing(g, o.mat || PAINT, P(c[0]), P(c[1]), P(c[2]), P(c[3]), out, { color, double: o.double });
  if (!o.depth) return;
  const ri = R - o.depth, sc = shade(color, 0.8), m = P([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]);
  for (const [i, j] of [[0, 3], [1, 2]]) { const a = P(c[i]), b = P(c[j]); facing(g, PAINT, a, b, P(c[j], ri), P(c[i], ri), [(a[0] + b[0]) / 2 - m[0], (a[1] + b[1]) / 2 - m[1], (a[2] + b[2]) / 2 - m[2]], { color: sc }); }
}
const SCR = { n: 36, w: 0.35, depth: 0.25, v: 4.0, s: 1.5, rail: 0.5 };            // sunshade screen: 36 bays of tall hexagons, rows offset by half a bay (E)
function podScreen(g, lod) {
  const R = K.screenR, [y0, y1] = K.screenY, b = 360 / SCR.n, ya = y0 + SCR.rail, yb = y1 - SCR.rail, o = { depth: lod ? 0 : SCR.depth };
  const half = (yb - ya - 2 * SCR.v - 3 * SCR.s) / 2;                                   // half rows at the top and bottom (two full rows between)
  const band = (y) => y < y0 + 6 ? C.green : y < y0 + 12 ? C.flagW : C.blue;          // the flag: green, white, blue from the bottom
  const runs = [[ya, ya + half]]; for (let k = 0; k < 3; k++) { const t = runs[runs.length - 1][1] + SCR.s; runs.push([t, k < 2 ? t + SCR.v : yb]); }
  for (let k = 0; k < runs.length; k++) {
    const off = k % 2 ? b / 2 : 0, [r0, r1] = runs[k];
    for (let j = 0; j < SCR.n; j++) {
      const az = off + j * b + b / 2, cuts = [r0, ...[y0 + 6, y0 + 12].filter((y) => y > r0 + 0.3 && y < r1 - 0.3), r1];
      for (let c = 0; c < cuts.length - 1; c++) {
        member(g, R, [az, cuts[c]], [az, cuts[c + 1]], SCR.w, band((cuts[c] + cuts[c + 1]) / 2), o);
        if (c && !lod) member(g, R + 0.012, [az, cuts[c] - 0.14], [az, cuts[c] + 0.14], SCR.w + 0.04, C.orange, {});   // orange joint line
      }
      if (k < runs.length - 1) for (const s of [-1, 1]) member(g, R, [az, r1], [az + s * b / 2, r1 + SCR.s], SCR.w, band(r1 + SCR.s / 2), o);
    }
  }
  const seg = lod ? 36 : 72;
  g.cyl(PAINT, 0, 0, y0, y0 + SCR.rail, R, R, { seg, color: C.green }); g.cyl(PAINT, 0, 0, y1 - SCR.rail, y1, R, R, { seg, color: C.blue });
  if (!lod) { ringSlab(g, PAINT, R - SCR.depth, R, 0, 360, y1 - SCR.rail, y1, { n: 72, outer: false, ends: false, color: C.blue }); ringSlab(g, PAINT, R - SCR.depth, R, 0, 360, y0, y0 + SCR.rail, { n: 72, outer: false, bottom: false, ends: false, color: C.green }); }
}
// lattice parapet: posts, flat top rail, diamond infill. Local frame: x along, y up from the deck, z = 0 the parapet plane
function parapetRun(g, L, h, col, lod, o = {}) {
  g.box(PAINT, 0, h - 0.08, -0.125, L, h, 0.125, { color: col, skip: 'xX' });
  if (lod) return;
  g.box(PAINT, 0, 0.06, -0.03, L, 0.12, 0.03, { color: col, skip: 'xX' });
  for (const x of [0, L]) g.box(PAINT, x - 0.05, 0, -0.05, x + 0.05, h - 0.08, 0.05, { color: col, skip: 'yY' });
  const n = Math.max(1, Math.round(L / (o.cell || 0.5))), w = L / n, t = 0.035;
  for (let i = 0; i < n; i++) for (const s of [0, 1]) g.quad(PAINT, [i * w + (s ? w : 0) - t, 0.12, 0], [i * w + (s ? w : 0) + t, 0.12, 0], [i * w + (s ? 0 : w) + t, h - 0.08, 0], [i * w + (s ? 0 : w) - t, h - 0.08, 0], { color: col, double: true });
}
// lift lobby: the part of the core / well annulus outside the stair sector; three lifts in the core (S: 3 lifts; positions I)
function liftDoors(g, y, which = [0, 1, 2]) {
  for (const k of which) {
    const az = LIFT_AZ[k], p = pol(K.coreR, az, y); g.push(M.mul(M.translate(p[0], y, p[2]), M.rotY(Math.atan2(Math.cos(az * RAD), Math.sin(az * RAD)))));
    g.box('steel', -LIFT.w / 2 - 0.15, 0, -0.02, LIFT.w / 2 + 0.15, LIFT.h + 0.2, 0.04, { only: 'Z', color: [0.75, 0.75, 0.78] });                       // surround
    for (const s of [-1, 1]) g.box('steel', s < 0 ? -LIFT.w / 2 : 0.005, 0, 0.04, s < 0 ? -0.005 : LIFT.w / 2, LIFT.h, 0.07, { only: 'Zxz', color: [1.05, 1.05, 1.1] });   // two leaves
    g.box(PAINT, LIFT.w / 2 + 0.25, 1.05, 0.04, LIFT.w / 2 + 0.35, 1.3, 0.07, { only: 'Z', color: [0.2, 0.2, 0.22] });                                         // call button
    g.pop();
  }
}
function buildPodLower(g, lod) {
  const R = RNG(733), W = C.white, seg = lod === 2 ? 16 : lod ? 32 : 64, TY = K.terraceY, T2 = K.terrace2Y, N = K.drum1N, fa = 360 / N;
  g.lathe(PAINT, 0, 0, [[K.neckR - 0.1, 96.3], [9.1, 96.9], [9.1, 98.8], [10.5, 99.3], [10.5, 100.2], [K.obsR + 0.1, 100.35]], { seg, color: W });
  if (lod === 2) {
    g.cyl('glass', 0, 0, 100.35, 103, K.obsR, K.obsR, { seg }); g.lathe(PAINT, 0, 0, [[K.obsR, 103], [K.screenR, 103]], { seg, color: shade(W, 0.6) });
    [C.green, C.flagW, C.blue].forEach((c, i) => g.cyl(PAINT, 0, 0, 103 + i * 6, 109 + i * 6, K.screenR, K.screenR, { seg, color: mix(c, [0.03, 0.04, 0.05], 0.45) }));
    g.lathe(PAINT, 0, 0, [[K.screenR, 121], [K.drum1R, TY]], { seg, color: C.screed }); g.cyl(PAINT, 0, 0, TY, T2, K.drum1R, K.drum1R, { seg: N, color: C.alu });
    g.lathe(PAINT, 0, 0, [[K.drum1R, T2], [K.drum2R, T2]], { seg, color: C.screed }); g.cyl(PAINT, 0, 0, T2, K.drum2Top, K.drum2R, K.drum2R, { seg: 12, caps: 't', color: C.upper });
    return;
  }
  // ---- observation band (100-103): five panes between piers, twelve groups
  g.cyl(PAINT, 0, 0, 100.35, 100.9, K.obsR, K.obsR, { seg, color: W }); g.cyl(PAINT, 0, 0, 102.7, 103, K.obsR, K.obsR, { seg, color: W });
  const pier = 2.6;
  for (let gi = 0; gi < 12; gi++) {
    const a0 = gi * 30 + pier, a1 = gi * 30 + 30 - pier;
    arcWall(g, PAINT, K.obsR + 0.05, gi * 30 - pier, gi * 30 + pier, 100.9, 102.7, { n: 1, color: W });
    if (lod) { arcWall(g, 'glass', K.obsR - 0.03, a0, a1, 100.9, 102.7, { n: 3 }); continue; }
    for (let i = 0; i < 5; i++) { const p = lerp(a0, a1, i / 5), q = lerp(a0, a1, (i + 1) / 5); R(); arcWall(g, 'glass', K.obsR - 0.03, p, q, 100.9, 102.7, { n: 1 }); if (i) tube(g, pol(K.obsR, p, 100.9), pol(K.obsR, p, 102.7), 0.035, C.grey, 4); }
  }
  g.lathe(PAINT, 0, 0, [[K.obsR, 103], [K.screenR, 103]], { seg, color: shade(W, 0.75) });
  // ---- body: three glazed storeys with white spandrels at the floors
  const glassY = K.floors.slice(1).map((y) => [y, y + 3.2]), bs = lod ? 36 : 72; let yb = 103;
  for (const [a, b] of [...glassY, [TY, TY]]) { if (a > yb) g.cyl(PAINT, 0, 0, yb, a, K.bodyR, K.bodyR, { seg: bs, color: shade(W, 0.92) }); yb = b; }
  for (const [a, b] of glassY) {
    if (lod) { g.cyl('glass', 0, 0, a, b, K.bodyR - 0.05, K.bodyR - 0.05, { seg: bs }); continue; }
    for (let k = 0; k < 36; k++) { const r = R(), mat = r < 0.16 ? 'glass_lit' : r < 0.45 ? 'glass_curtain' : 'glass'; arcWall(g, mat, K.bodyR - 0.05, k * 10, k * 10 + 10, a, b, { n: 1 }); tube(g, pol(K.bodyR - 0.03, k * 10, a), pol(K.bodyR - 0.03, k * 10, b), 0.045, W, 4); }
    arcWall(g, 'glass', K.bodyR - 0.12, 0, 360, a, b, { inward: true, n: 36, color: [1.6, 1.8, 2] });
  }
  podScreen(g, lod);
  // ---- roof terrace 1 (120): screed deck, lattice parapet 1.2 m, faceted drum with the door
  ringSlab(g, 'concrete', DRUM1_AP - 0.15, K.screenR, 0, 360, TY, TY, { n: lod ? 36 : 72, bottom: false, color: shade(C.screed, 1.5) });
  for (let k = 0; k < 40; k++) { const a = pol(K.parapetR, k * 9, TY), b = pol(K.parapetR, k * 9 + 9, TY), L = Math.hypot(b[0] - a[0], b[2] - a[2]); g.push(M.mul(M.translate(a[0], TY, a[2]), M.rotY(Math.atan2(-(b[2] - a[2]), b[0] - a[0])))); parapetRun(g, L, 1.2, C.gold, lod); g.pop(); }
  const Wd = 2 * K.drum1R * Math.sin(Math.PI / N), faceM = (f, y) => { const phi = ST.bayB + f * fa, v = pol(K.drum1R, phi + fa / 2, y); return M.mul(M.translate(v[0], y, v[2]), M.rotY(Math.atan2(Math.cos(phi * RAD), Math.sin(phi * RAD)))); };
  const dh = T2 - TY, door = [Wd / 2 - 0.65, Wd / 2 + 0.65];
  for (let f = 0; f < N; f++) {
    g.push(faceM(f, TY));
    wall(g, PAINT, 0, Wd, 0, dh, f ? [] : [[door[0], door[1], 0, 2.1], [door[0], door[1], 2.35, 3.65]], { flat: lod > 0, color: shade(C.alu, 1.12), rev: 0.15 });
    if (!lod) for (let u = 0.25; u < Wd - 0.1; u += 0.25) if (f || u < door[0] - 0.05 || u > door[1] + 0.05) g.box(PAINT, u - 0.02, 0.26, 0, u + 0.02, dh - 0.1, 0.03, { color: shade(C.alu, 0.95), only: 'Zxz' });   // ribs
    if (!f) { g.box('glass', door[0], 2.35, lod ? 0 : -0.14, door[1], 3.65, lod ? 0.01 : -0.12, { only: 'Z', color: [0.6, 2, 1.6] }); if (lod) g.box(DARK, door[0], 0, 0, door[1], 2.1, 0.01, { only: 'Z' }); }
    if (!lod) {
      g.box(PAINT, -0.07, 0, -0.02, 0.07, dh, 0.05, { color: W, skip: 'yY' }); for (const y of [0.12, 2.22, 3.75, dh - 0.1]) g.box(PAINT, 0.07, y - 0.06, 0, Wd - 0.07, y + 0.06, 0.04, { color: W, only: 'ZyY' });
      g.box(PAINT, 0, 0, -0.01, Wd, 0.25, 0.1, { color: shade(W, 0.9), only: 'ZY' });
      // inside skin of the drum room
      if (f) g.quad(PAINT, [0.1, 0, -0.2], [Wd - 0.1, 0, -0.2], [Wd - 0.1, dh - 0.2, -0.2], [0.1, dh - 0.2, -0.2], { color: C.upper }).quad(PAINT, [Wd, 0, -0.2], [0, 0, -0.2], [0, dh - 0.2, -0.2], [Wd, dh - 0.2, -0.2], { color: C.upper });
      else { for (const [a, b, c, d] of [[0, door[0], 0, dh - 0.2], [door[1], Wd, 0, dh - 0.2], [door[0], door[1], 2.1, 2.35], [door[0], door[1], 3.65, dh - 0.2]]) g.quad(PAINT, [b, c, -0.2], [a, c, -0.2], [a, d, -0.2], [b, d, -0.2], { color: C.upper });
        g.box(PAINT, door[0] + 0.9, 0, -0.1, door[1], 2.1, -0.06, { color: hex(0x8c9296) });                                           // fixed side panel; the leaf (0.9 x 2.1) stands open
        g.push(M.translate(door[0] + 0.45, 0, -0.08)); doorLeaf(g, 0.9, 2.1, { open: -105, color: hex(0x8c9296) }); g.pop();
        g.box(PAINT, door[1] + 0.25, 1.5, 0.02, door[1] + 0.95, 1.95, 0.04, { color: hex(0xf2f2ea) });                                 // exit plate
      }
      if (f === 1) for (let i = 0; i < 3; i++) tube(g, [Wd / 2 + 0.9 + i * 0.16, 0, 0.1], [Wd / 2 + 0.9 + i * 0.16, dh + 4.2, 0.1], 0.05, [0.02, 0.02, 0.02], 5, 'rubber');      // feeder cables
      if (f === N - 1) acUnit(g, R, 1.0, 1.9, 0.02);
    }
    g.pop();
  }
  if (!lod) {
    ladder(g, ...[pol(K.drum1R, F4AZ)[0], pol(K.drum1R, F4AZ)[2]], F4AZ + 180, TY, T2, { stand: K.drum1R - DRUM1_AP, color: C.galv });
    // white pipe gantry across the walk beside the door
    const ga = ST.bayB - 9; tube(g, pol(K.parapetR - 0.3, ga, TY), pol(K.parapetR - 0.3, ga, TY + 2.7), 0.06, W, 5); tube(g, pol(K.parapetR - 0.3, ga, TY + 2.7), pol(DRUM1_AP, ga, TY + 2.7), 0.06, W, 5); tube(g, pol(K.parapetR - 0.3, ga, TY + 1.3), pol(K.parapetR - 1.2, ga, TY + 2.7), 0.04, W, 4);
    ringSlab(g, 'tiles_floor', K.wellR, DRUM1_AP - 0.15, 0, 360, TY, TY, { n: 48, bottom: false, color: [0.8, 0.8, 0.8] });                // drum room floor and ceiling
    ringSlab(g, PAINT, K.wellR, DRUM1_AP - 0.15, 0, 360, T2 - 0.2, T2 - 0.2, { n: 48, top: false, color: C.upper });
  }
  // ---- terrace 2 (125.5) on the faceted drum, round drum with square windows, its roof at the first ring of the upper lattice
  ringSlab(g, 'concrete', K.drum2R - 0.1, K.drum1R, ST.bayB + fa / 2, ST.bayB + fa / 2 + 360, T2 - 0.2, T2, { n: N, bottom: false, inner: false, ends: false, color: shade(C.screed, 1.5) });
  for (let f = 0; f < N && lod < 2; f++) {
    g.push(M.mul(faceM(f, T2), M.translate(0, 0, -0.14)));
    if (f === 1) { parapetRun(g, Wd / 2 - 0.45, 1.1, C.flagW, lod); g.push(M.translate(Wd / 2 + 0.45, 0, 0)); parapetRun(g, Wd / 2 - 0.45, 1.1, C.flagW, lod); g.pop(); } else parapetRun(g, Wd, 1.1, C.flagW, lod);
    g.pop();
  }
  g.cyl(PAINT, 0, 0, T2, K.drum2Top, K.drum2R, K.drum2R, { seg: lod ? 24 : 48, color: C.upper });
  for (let i = 0; i < 16; i++) { const a = i * 22.5 + 5; arcWall(g, !lod && R() < 0.2 ? 'glass_lit' : 'glass', K.drum2R + 0.03, a - 4.8, a + 4.8, T2 + 1.5, T2 + 2.5, { n: 1 }); if (!lod) for (const [p, q, y, yy] of [[a - 5.3, a + 5.3, T2 + 1.42, T2 + 1.5], [a - 5.3, a + 5.3, T2 + 2.5, T2 + 2.58], [a - 5.3, a - 4.8, T2 + 1.5, T2 + 2.5], [a + 4.8, a + 5.3, T2 + 1.5, T2 + 2.5], [a - 0.25, a + 0.25, T2 + 1.5, T2 + 2.5]]) arcWall(g, 'frame', K.drum2R + 0.06, p, q, y, yy, { n: 1, color: C.grey }); }
  ringSlab(g, 'concrete', K.coreR - 0.05, K.drum2R + 0.06, 0, 360, K.drum2Top - 0.12, K.drum2Top, { n: lod ? 24 : 48, bottom: false, inner: false, ends: false, color: shade(C.screed, 1.5) });
  if (lod) { ringSlab(g, PAINT, K.coreR, 9.1, 0, 360, K.podBase, K.podBase, { n: 24, top: false, color: shade(W, 0.5) }); return; }
  rail(g, arcPts(K.drum2R - 0.05, SHIP.az + 6, SHIP.az + 354, K.drum2Top, 12), { color: C.galv });
  for (const [az, s] of [[70, 1.2], [150, 0.9], [215, 1.4]]) { const [x, , z] = pol(7.9, az); g.at(x, T2, z, () => { g.box(PAINT, -s / 2, 0, -0.4, s / 2, 1.1, 0.4, { skip: 'y', color: C.alu }); g.box(PAINT, -s / 2 - 0.04, 1.1, -0.44, s / 2 + 0.04, 1.14, 0.44, { color: C.grey }); }, -az * RAD + Math.PI / 2); }
  // ship ladder (68 deg) from terrace 2 up the round drum
  { const H = K.drum2Top - T2, run = H / Math.tan(SHIP.ang * RAD), o = pol(SHIP.rTop + run, SHIP.az, T2), n = 14, w = SHIP.w / 2;
    g.push(M.mul(M.translate(o[0], T2, o[2]), M.rotY(Math.atan2(-Math.cos(SHIP.az * RAD), -Math.sin(SHIP.az * RAD)))));
    for (const s of [-1, 1]) { g.quad(PAINT, [s * w, -0.02, -0.06], [s * w, H - 0.12, run - 0.02], [s * w, H + 0.06, run + 0.04], [s * w, 0.16, 0.06], { color: C.galv, double: true }); rail(g, [[s * w, 0.1, 0.03], [s * w, H / 2, run / 2], [s * w, H, run], [s * w, H, run + 0.5]], { color: C.galv, h: 0.95, mid: false, every: 2 }); }
    for (let i = 1; i < n; i++) g.box(GRATE, -w, H * i / n - 0.03, run * i / n - 0.1, w, H * i / n, run * i / n + 0.1, { color: C.tread, skip: 'xX' });
    g.pop(); }
  // ---- inside: floors, ceilings, the plate under the pod, the stair well with a door at every floor
  const floorMat = ['tiles_floor', 'carpet', 'wood', 'concrete'], floorCol = [[0.35, 0.35, 0.36], [0.5, 1.2, 1.9], [1, 1, 1], [1, 1, 1]];
  K.floors.forEach((y, i) => {
    const ro = (i ? K.bodyR : K.obsR) - 0.12, top = i ? y + 3.2 : 103;
    ringSlab(g, floorMat[i], K.wellR, ro, 0, 360, y, y, { n: 36, bottom: false, color: floorCol[i] }); ringSlab(g, PAINT, K.wellR, ro, 0, 360, top, top, { n: 36, top: false, color: i === 1 ? hex(0x3aa7d6) : C.flagW });
    ringSlab(g, floorMat[i], K.coreR, K.wellR, LOBBY[0], LOBBY[1], y, y, { bottom: false, color: floorCol[i] }); ringSlab(g, PAINT, K.coreR, K.wellR, LOBBY[0], LOBBY[1], top, top, { top: false, color: C.flagW });
    liftDoors(g, y, i < 3 ? [0, 1, 2] : [1]);
  });
  ringSlab(g, 'tiles_floor', K.coreR, K.wellR, LOBBY[0], LOBBY[1], TY, TY, { bottom: false, color: [0.8, 0.8, 0.8] });
  arcWall(g, 'glass', K.obsR - 0.12, 0, 360, 100.9, 102.7, { inward: true, n: 48, color: [1.6, 1.8, 2] }); arcWall(g, PAINT, K.obsR - 0.12, 0, 360, 100, 100.9, { inward: true, n: 48, color: C.cream }); arcWall(g, PAINT, K.obsR - 0.12, 0, 360, 102.7, 103, { inward: true, n: 48, color: C.cream });
  ringSlab(g, PAINT, K.coreR, K.wellR, ST.B[1], ST.A[0] + 360, K.podBase - 0.06, K.podBase, { ends: true, inner: false, outer: false, color: C.grey });
  ringSlab(g, PAINT, K.wellR, 9.1, 0, 360, K.podBase, K.podBase, { n: 48, top: false, color: shade(W, 0.5) });
  const dA = Math.asin(ST.doorW / 2 / K.wellR) / RAD, ops = [...K.floors, TY].map((y) => ({ a0: ST.bayB - dA, a1: ST.bayB + dA, y0: y, y1: y + ST.doorH })), wc = hex(0x9aa39c);
  arcWallOpen(g, PAINT, K.wellR + 0.07, ST.A[0], ST.B[1], K.podBase, K.wellTop, ops, { both: true, t: 0.07, color: wc });
  for (const [az, s] of [[ST.A[0], 1], [ST.B[1], -1]]) facing(g, PAINT, pol(K.coreR, az, K.podBase), pol(K.wellR, az, K.podBase), pol(K.wellR, az, K.wellTop), pol(K.coreR, az, K.wellTop), [-Math.sin(az * RAD) * s, 0, Math.cos(az * RAD) * s], { color: wc });
  ringSlab(g, PAINT, K.coreR, K.wellR, ST.A[0], ST.B[1], K.wellTop, K.wellTop, { top: false, color: wc });
  for (const op of ops) { const p = pol(K.wellR + 0.03, ST.bayB, op.y0); g.push(M.mul(M.translate(p[0], op.y0, p[2]), M.rotY(Math.atan2(Math.cos(ST.bayB * RAD), Math.sin(ST.bayB * RAD))))); doorLeaf(g, ST.doorW - 0.04, ST.doorH - 0.03, { open: -100, frame: C.grey }); g.pop(); }
}

// ------------------------------------------------------------------------------------------------------------------------------
// Between the pods: boom levels (ring catwalk, door through the lattice, cantilever platform, stayed truss boom) and equipment
// ------------------------------------------------------------------------------------------------------------------------------
// a stayed truss boom from p (on the platform edge) pointing along azimuth az, horizontal, len long; stays to the lattice above
function trussBoom(g, lod, r0, az, y, len, o = {}) {
  const col = o.color || C.cream, d = o.depth || 0.4, P = (r, h, s = 0) => { const p = pol(r, az, y + h), t = [-Math.sin(az * RAD), 0, Math.cos(az * RAD)]; return [p[0] + t[0] * s, p[1], p[2] + t[2] * s]; };
  const r1 = r0 + len;
  if (lod) { tube(g, P(r0, d / 2), P(r1, d / 2), d * 0.35, col, 3); tube(g, P(r1 - 0.2, d / 2), P(o.stayR ?? K.latR, d / 2 + (o.stayH ?? 4)), 0.03, col, 3); return; }
  for (const [h, s] of [[0, -d / 2], [0, d / 2], [d, 0]]) tube(g, P(r0, h, s), P(r1, h * 0.6, s * 0.6), 0.045, col, 4);          // three chords, tapering
  const n = Math.max(3, Math.round(len / 0.9));
  for (let i = 0; i < n; i++) { const a = lerp(r0, r1, i / n), b = lerp(r0, r1, (i + 1) / n), k = 1 - 0.4 * (i / n), k2 = 1 - 0.4 * ((i + 1) / n); tube(g, P(a, 0, -d / 2 * k), P(b, d * k2, 0), 0.02, col, 3); tube(g, P(a, 0, d / 2 * k), P(b, d * k2, 0), 0.02, col, 3); }
  for (const f of [0.55, 0.98]) tube(g, P(lerp(r0, r1, f), d * (1 - 0.4 * f)), P(o.stayR ?? K.latR, (o.stayH ?? 4) + d), 0.016, C.galv, 3);   // stays
  const tip = P(r1 + 0.1, d * 0.6 - 0.25); g.cyl(PAINT, tip[0], tip[2], tip[1], tip[1] + 0.5, 0.16, 0.12, { seg: 6, caps: 't', color: C.white });   // sensor at the tip
}
function buildBooms(g, lod) {
  if (lod === 2) return;
  const col = C.cream, [p0, p1, pw] = K.boomPlat;
  for (const y of K.boomY) {
    // ring catwalk in the annulus, open over the stair sector; outer rail with gaps at the three boom doors
    ringSlab(g, GRATE, ST.r0, ST.r1, ST.B[1], ST.A[0] + 360, y - 0.06, y, { color: C.tread, inner: false, outer: !lod, ends: !lod, n: lod ? 12 : 38 });
    if (!lod) {
      const gaps = K.boomAz.map((az) => { let a = az; while (a < ST.B[1]) a += 360; return [a - 6, a + 6]; }).sort((p, q) => p[0] - q[0]);
      let a = ST.B[1]; for (const [ga, gb] of [...gaps, [ST.A[1] + 360, ST.A[1] + 360]]) { if (ga > a + 0.5) rail(g, arcPts(ST.r1 - 0.03, a, ga, y, 6), { color: col }); a = gb; }
      rail(g, [pol(ST.r0 + 0.03, ST.B[1], y), pol(ST.r1 - 0.03, ST.B[1], y)], { color: col });                 // across the open end over the flights
    }
    for (const az of K.boomAz) {
      // cantilever platform r p0 -> p1, pw wide (the deck polygon in ROUTE), grating, rails on three sides, strut below
      g.push(M.rotY(-az * RAD));                                                                       // local +x along the platform axis
      g.box(GRATE, ST.r1, y - 0.06, -pw / 2, p1, y, pw / 2, { color: C.tread, skip: lod ? 'xXzZ' : '' });
      if (!lod) {
        for (const s of [-1, 1]) { g.box(PAINT, K.latR - 0.1, y - 0.3, s * pw / 2 - 0.04, p1, y - 0.06, s * pw / 2 + 0.04, { color: col }); rail(g, [[p0 + 0.05, y, s * (pw / 2 - 0.03)], [p1 - 0.03, y, s * (pw / 2 - 0.03)]], { color: col, kick: true }); tube(g, [p1 - 0.2, y - 0.3, s * (pw / 2 - 0.1)], [K.latR, y - 3, s * (pw / 2 - 0.1)], 0.06, col, 4); }
        rail(g, [[p1 - 0.03, y, -pw / 2 + 0.03], [p1 - 0.03, y, pw / 2 - 0.03]], { color: col, kick: true });
        g.box(PAINT, p1 - 0.1, y - 0.3, -pw / 2, p1, y - 0.06, pw / 2, { color: col });
      }
      g.pop();
      trussBoom(g, lod, p1, az, y + 0.2, K.boomLen, { stayH: 4 });
    }
  }
  // equipment between the pods (A16-A18): balconies with panel antennas, drum dishes with flat radomes, the dipole frame, feeder cables
  const R = RNG(911);
  for (const [y, az] of [[140.4, 48], [140.4, 168], [151.2, 288], [162, 78], [183.6, 198], [189, 318]]) {          // balconies 2 x 1.5 with rail
    g.push(M.rotY(-az * RAD)); g.box(GRATE, K.latR, y - 0.06, -1, K.latR + 1.5, y, 1, { color: C.tread, skip: lod ? 'xXzZ' : '' });
    if (!lod) { rail(g, [[K.latR + 0.05, y, -0.97], [K.latR + 1.47, y, -0.97], [K.latR + 1.47, y, 0.97], [K.latR + 0.05, y, 0.97]], { color: C.galv }); tube(g, [K.latR + 1.4, y - 0.06, 0], [K.latR, y - 2.2, 0], 0.05, C.galv, 4); }
    for (const s of [-0.6, 0, 0.6]) g.box(PAINT, K.latR + 1.6, y + 0.3, s - 0.15, K.latR + 1.72, y + 2.3, s + 0.15, { color: C.white, skip: lod ? 'xyz' : 'y' });   // panel antennas
    g.pop();
  }
  for (let i = 0; i < 6; i++) {                                                                                        // drum dishes on the columns, 135-145
    const az = colAz(2 * i + 1) + 15, y = 136 + (i % 3) * 3.6, r = R.range(1.0, 1.5), c = pol(K.latR + 0.55, az, y), n = pol(1, az + R.range(-15, 15), 0);
    g.push(M.mul(M.translate(c[0], y, c[2]), M.rotY(Math.atan2(n[0], n[2])))); g.cyl(PAINT, 0, 0, 0, 0.8, r, r, { seg: lod ? 8 : 16, caps: lod ? '' : 't', color: C.grey }); g.pop();
    if (lod) continue;
    const m = M.mul(M.translate(c[0], y, c[2]), M.mul(M.rotY(Math.atan2(n[0], n[2])), M.rotX(Math.PI / 2)));
    g.push(m); g.cyl(PAINT, 0, 0, -0.81, 0, r, r, { seg: 16, caps: 'b', color: C.grey }); g.cyl(PAINT, 0, 0, 0, 0.06, r * 1.02, r * 1.02, { seg: 16, caps: 't', color: shade(C.white, 0.9) }); g.pop();
  }
  // dipole frame 4 x 4 at 180 m on the west side
  { const az = 180, c = pol(K.latR + 0.8, az, 180); g.push(M.mul(M.translate(c[0], 180, c[2]), M.rotY(-az * RAD)));
    for (const z of [-2, 2]) tube(g, [0, -2, z], [0, 2, z], 0.05, C.galv, lod ? 3 : 4); for (const yy of [-2, 2]) tube(g, [0, yy, -2], [0, yy, 2], 0.05, C.galv, lod ? 3 : 4);
    if (!lod) for (let k = -1.5; k <= 1.51; k += 1) for (let j = -1.5; j <= 1.51; j += 1) { tube(g, [0.15, k, j - 0.4], [0.15, k, j + 0.4], 0.025, C.galv, 3); tube(g, [0, k, j], [0.15, k, j], 0.02, C.galv, 3); }
    tube(g, [0, 0, 0], [-0.8, 0, 0], 0.06, C.galv, 4); g.pop(); }
  if (!lod) for (let i = 0; i < 3; i++) { const [x, , z] = pol(RC + 0.3, colAz(4) + 0.6 + i * 0.5); tube(g, [x, K.drum2Top, z], [x, K.latTop, z], 0.05, [0.03, 0.03, 0.03], 5, 'rubber'); }   // feeder cables
}

// ------------------------------------------------------------------------------------------------------------------------------
// Upper pod (199.8-229): steel bowl, two screened tiers, floors 212 / 216.5 with a stair well, open antenna deck 224
// ------------------------------------------------------------------------------------------------------------------------------
// the stair well (wall at r wellR on the stair sector, radial end walls) from y0 to y1, with a door to the floor at every y of doorYs
function stairWell(g, y0, y1, doorYs, wc) {
  const dA = Math.asin(ST.doorW / 2 / K.wellR) / RAD, ops = doorYs.map((y) => ({ a0: ST.bayB - dA, a1: ST.bayB + dA, y0: y, y1: y + ST.doorH }));
  arcWallOpen(g, PAINT, K.wellR + 0.07, ST.A[0], ST.B[1], y0, y1, ops, { both: true, t: 0.07, color: wc });
  for (const [az, s] of [[ST.A[0], 1], [ST.B[1], -1]]) facing(g, PAINT, pol(K.coreR, az, y0), pol(K.wellR, az, y0), pol(K.wellR, az, y1), pol(K.coreR, az, y1), [-Math.sin(az * RAD) * s, 0, Math.cos(az * RAD) * s], { color: wc, double: true });
  for (const op of ops) { const p = pol(K.wellR + 0.03, ST.bayB, op.y0); g.push(M.mul(M.translate(p[0], op.y0, p[2]), M.rotY(Math.atan2(Math.cos(ST.bayB * RAD), Math.sin(ST.bayB * RAD))))); doorLeaf(g, ST.doorW - 0.04, ST.doorH - 0.03, { open: -100, frame: C.grey }); g.pop(); }
}
// a trapdoor frame and its lid standing open, over the opening a0..a1 in the lane [r0, r1] at y
function hatchLid(g, r0, r1, a, y, dir) {
  const p = pol((r0 + r1) / 2, a, y), t = Math.atan2(Math.cos(a * RAD), Math.sin(a * RAD));
  g.push(M.mul(M.translate(p[0], y, p[2]), M.rotY(t))); g.push(M.rotX(dir * 1.75));
  g.box(PAINT, -(r1 - r0) / 2, 0, 0, (r1 - r0) / 2, 0.04, 0.9 * dir, { color: hex(0x6f7478) }); g.pop();
  g.box(PAINT, -(r1 - r0) / 2 - 0.05, -0.02, -0.04, (r1 - r0) / 2 + 0.05, 0.03, 0.04, { color: C.grey }); g.pop();
}
const UP = { n: 28, w: 1.2, h: 4.0 };                                     // screen openings per tier (E: about 28, 1.2 x 4 m)
function buildPodUpper(g, lod) {
  const W = C.upper, seg = lod === 2 ? 10 : lod ? 28 : 56, [ya, yb, yc] = K.upY;
  g.lathe(PAINT, 0, 0, K.bowl, { seg, color: C.bowl });
  if (lod === 2) { g.cyl(PAINT, 0, 0, ya, yb, K.up1R, K.up1R, { seg, color: W }); g.cyl(PAINT, 0, 0, yb, yc, K.up2R, K.up2R, { seg, caps: 't', color: shade(W, 0.95) }); return; }
  ringSlab(g, PAINT, K.up2R, K.up1R, 0, 360, yb - 0.12, yb, { n: seg / 2, inner: false, bottom: false, ends: false, color: shade(W, 0.9) });          // ledge
  const tier = (R, y0, y1, ph) => {
    const da = UP.w / R / RAD, ym = (y0 + y1) / 2, ops = Array.from({ length: UP.n }, (_, k) => ({ a0: ph + k * 360 / UP.n - da / 2, a1: ph + k * 360 / UP.n + da / 2, y0: ym - UP.h / 2, y1: ym + UP.h / 2 }));
    if (lod) { g.cyl(PAINT, 0, 0, y0, y1, R, R, { seg, color: W }); for (const op of ops) arcWall(g, DARK, R + 0.02, op.a0, op.a1, op.y0, op.y1, { n: 1 }); return; }
    arcWallOpen(g, PAINT, R, 0, 360, y0, y1, ops, { both: true, t: 0.3, color: W, step: 360 / UP.n / 2 });
    for (const op of ops) for (const yy of [op.y0, op.y1 - 0.5]) arcWall(g, PAINT, R - 0.08, op.a0, op.a1, yy, yy + 0.5, { both: true, t: 0.1, n: 1, color: shade(W, 0.85) });   // rounded ends of the I
  };
  tier(K.up1R, ya, yb, 0); tier(K.up2R, yb, yc, 360 / UP.n / 2);
  ringSlab(g, PAINT, K.up2R - 0.3, K.up2R + 0.08, 0, 360, yc - 0.15, yc, { n: seg, color: shade(W, 0.92) });                                         // coping
  // the deck at 224 (open air, behind the tier-2 screen): everything but the hatch over the arriving flight
  const lo = ST.lanes.out, DK = K.deckY;
  ringSlab(g, 'concrete', MAST.sec[0][2], K.deckR, ST.B[0], ST.A[1] + 360, DK - 0.2, DK, { n: lod ? 24 : 48, color: shade(C.screed, 1.4), ends: false });
  ringSlab(g, 'concrete', MAST.sec[0][2], lo[0] - 0.02, ST.A[1], ST.B[0], DK - 0.2, DK, { color: shade(C.screed, 1.4), ends: false });
  ringSlab(g, 'concrete', lo[1] + 0.02, K.deckR, ST.A[1], ST.B[0], DK - 0.2, DK, { color: shade(C.screed, 1.4), ends: false });
  if (lod) { g.cyl(DARK, 0, 0, ya + 0.3, yb - 0.3, K.up1R - 0.6, K.up1R - 0.6, { seg: 28 }); return; }
  rail(g, arcPts(K.deckR - 0.03, 0, 360, DK, 6), { color: C.galv, kick: true });
  rail(g, arcPts(lo[0] - 0.05, ST.A[1], ST.B[0], DK, 6), { color: C.galv }); rail(g, arcPts(lo[1] + 0.05, ST.A[1], ST.B[0], DK, 6), { color: C.galv });
  rail(g, [pol(lo[0] - 0.05, ST.B[0], DK), pol(lo[1] + 0.05, ST.B[0], DK)], { color: C.galv });
  hatchLid(g, lo[0], lo[1], ST.B[0] - 2, DK, 1);
  // tier 1: glazing behind the screen, floors 212 and 216.5 with ceilings, lift lobby, stair well; plate with a trapdoor at 212
  arcWall(g, 'glass', K.up1R - 0.6, 0, 360, ya + 0.2, yb - 0.2, { n: 56, both: true, colorIn: [1.4, 1.5, 1.6] });
  K.upFloors.forEach((y, i) => {
    const top = i ? yb - 0.2 : K.upFloors[1] - 0.2;
    ringSlab(g, 'concrete', K.wellR, K.up1R - 0.6, 0, 360, y, y, { n: 48, bottom: false, color: [0.85, 0.85, 0.82] }); ringSlab(g, PAINT, K.wellR, K.up1R - 0.6, 0, 360, top, top, { n: 48, top: false, color: C.flagW });
    ringSlab(g, 'concrete', K.coreR, K.wellR, LOBBY[0], LOBBY[1], y, y, { bottom: false, color: [0.85, 0.85, 0.82] }); ringSlab(g, PAINT, K.coreR, K.wellR, LOBBY[0], LOBBY[1], top, top, { top: false, color: C.flagW });
    liftDoors(g, y, [1]);
  });
  const li = ST.lanes.in, P0 = K.upFloors[0];
  ringSlab(g, PAINT, ST.r0, ST.r1, ST.A[0], ST.A[1], P0 - 0.12, P0, { color: C.grey, ends: false }); ringSlab(g, PAINT, li[1] + 0.02, ST.r1, ST.A[1], ST.B[0], P0 - 0.12, P0, { color: C.grey, ends: false });
  rail(g, arcPts(li[1] + 0.02, ST.A[1], ST.B[0], P0, 6), { color: C.cream }); rail(g, [pol(li[0], ST.A[1], P0), pol(li[1], ST.A[1], P0)], { color: C.cream });
  hatchLid(g, li[0], li[1], ST.A[1] + 1.5, P0, -1);
  stairWell(g, P0, DK - 0.2, K.upFloors, hex(0x9aa39c));
  ringSlab(g, PAINT, K.coreR, K.wellR, ST.A[0], ST.B[1], DK - 0.2, DK - 0.2, { top: false, color: hex(0x9aa39c) });
  // antennas round the rim: whips, panels, small dishes
  const R = RNG(1229);
  for (let k = 0; k < 24; k++) { const a = k * 15 + 3, p = pol(K.up2R - 0.15, a, yc); tube(g, p, [p[0], yc + R.range(2.5, 4.5), p[2]], 0.025, C.galv, 3); }
  for (let k = 0; k < 6; k++) { const a = k * 60 + 30; g.at(...pol(K.up2R + 0.2, a, yc - 2.6), () => g.box(PAINT, -0.12, 0, -0.18, 0.12, 2.0, 0.18, { color: C.white }), -a * RAD); }
  for (let k = 0; k < 3; k++) { const a = k * 120 + 75, c = pol(K.up2R - 0.4, a, yc + 0.6); g.push(M.mul(M.translate(c[0], c[1], c[2]), M.mul(M.rotY(Math.PI / 2 - a * RAD), M.rotX(-1.2)))); g.lathe(PAINT, 0, 0, [[0.05, 0.25], [0.35, 0.18], [0.6, 0.0]], { seg: 12, color: C.white }); g.pop(); }
}

// ------------------------------------------------------------------------------------------------------------------------------
// Mast (223.5-375): five stepped steel tubes, collar decks, internal caged ladders with rest gratings, step pegs above 322.6, flag
// ------------------------------------------------------------------------------------------------------------------------------
const MAST_BOOM_AZ = [-43, 77, 197], MAST_STUBS = [-73, 47, 167];
function buildMast(g, lod) {
  const col = C.mast, S = MAST.sec;
  if (lod === 2) { for (const [y0, y1, r] of S) g.cyl(PAINT, 0, 0, y0, y1, r, r, { seg: 6, caps: 't', color: col }); return; }
  const md = MAST.doorAz, dA = (r) => MAST.doorW / 2 / r / RAD;
  const doors = [[0, md[0], K.deckY], [1, md[1], 264], [2, md[1], 293], [2, md[2], MAST.rest3[4]]];
  S.forEach(([y0, y1, r], i) => {
    const n = lod ? (i < 3 ? 14 : 8) : [32, 28, 24, 16, 10][i];
    const ops = doors.filter((d) => d[0] === i).map(([, az, y]) => ({ a0: az - dA(r), a1: az + dA(r), y0: y, y1: y + MAST.doorH }));
    if (lod || i > 2) g.cyl(PAINT, 0, 0, y0, y1, r, r, { seg: n, caps: i === 4 ? 't' : '', color: col });
    else arcWallOpen(g, PAINT, r, 0, 360, y0, y1, ops, { both: true, t: MAST.wall, color: col, colorIn: shade(col, 0.6), step: 360 / n });
    if (i < 4) ringSlab(g, PAINT, S[i + 1][2], r, 0, 360, y1 - 0.02, y1, { n, inner: false, outer: false, bottom: false, ends: false, color: col });   // step at the joint
  });
  // collar decks with rails and stayed booms
  MAST.collarY.forEach((y, i) => {
    const r0 = S[i + 1][2], r1 = MAST.collarR[i], hatch = y === 325 ? [MAST.pegAz[0] + 35, 18] : y === 356 ? [MAST.pegAz[1], 25] : null;
    const cut = hatch ? [hatch[0] - hatch[1], hatch[0] + hatch[1]] : null;
    if (cut) ringSlab(g, GRATE, r0, r1, cut[1], cut[0] + 360, y - 0.12, y, { color: C.tread, n: lod ? 12 : 30 }); else ringSlab(g, GRATE, r0, r1, 0, 360, y - 0.12, y, { color: C.tread, n: lod ? 12 : 30 });
    if (!lod) {
      rail(g, arcPts(r1 - 0.03, 0, 360, y, 12), { color: col, kick: true });
      if (cut) { const rh = Math.min(r1 - 0.05, r0 + 0.95); rail(g, arcPts(rh, cut[0], cut[1], y, 6), { color: col, h: 1.0, mid: false }); hatchLid(g, r0 + 0.05, rh, cut[1] - 3, y, 1); }
      for (let k = 0; k < 6; k++) { const a = k * 60, p = pol(r1 - 0.1, a, y - 0.12); tube(g, p, pol(S[i][2] - 0.02, a, y - 1.6), 0.04, col, 4); }    // brackets under the deck
    }
    for (const az of MAST_BOOM_AZ) trussBoom(g, lod, r1, az + i * 11, y + 0.3, 8, { depth: 0.3, stayR: S[i + 1][2], stayH: 3.5, color: col });
  });
  if (lod) return;
  // rest gratings and floors inside sections 1-3 (hatch beside the top of each arriving ladder)
  const rests = [MAST.rest1, MAST.rest2, MAST.rest3]; let k = 0;
  rests.forEach((rs, s) => {
    const rin = S[s][2] - MAST.wall - 0.01, lr = MAST.ladR[s];
    for (let i = 0; i < rs.length - 1; i++, k++) {
      const az = MAST.ladAz[k % 2], y0 = rs[i], y1 = rs[i + 1], last = i === rs.length - 2, rr = last && s < 2 ? S[s + 1][2] - MAST.wall - 0.01 : rin;
      ladder(g, ...[pol(lr, az)[0], pol(lr, az)[2]], az, y0, y1, { color: C.galv, w: 0.45 });
      const da = 0.42 / lr / RAD;                                                                     // hatch 0.84 wide round the ladder line
      ringSlab(g, GRATE, 0.0, rr, az + da, az - da + 360, y1 - 0.05, y1, { color: C.tread, n: 16, inner: false });
      ringSlab(g, GRATE, 0.0, Math.max(0.2, lr - 0.5), az - da, az + da, y1 - 0.05, y1, { color: C.tread, n: 2, inner: false, ends: false });
    }
  });
  ringSlab(g, GRATE, 0, S[0][2] - MAST.wall, 0, 360, K.deckY - 0.05, K.deckY, { color: C.tread, n: 16, inner: false });
  // door leaves: 224 (deck), 264 / 293 (collars), 322.6 (balcony)
  for (const [i, az, y] of doors) { const p = pol(S[i][2] + 0.02, az, y); g.push(M.mul(M.translate(p[0], y, p[2]), M.rotY(Math.atan2(Math.cos(az * RAD), Math.sin(az * RAD))))); doorLeaf(g, MAST.doorW - 0.04, MAST.doorH - 0.03, { open: -95, frame: col }); g.pop(); }
  // balcony at 322.6 on section 3
  const yb = MAST.rest3[4], r3s = S[2][2], ba = [md[2] - 30, md[2] + 55];
  ringSlab(g, GRATE, r3s, r3s + 1.0, ba[0], ba[1], yb - 0.08, yb, { color: C.tread });
  rail(g, [pol(r3s, ba[0], yb), ...arcPts(r3s + 0.97, ba[0], ba[1], yb, 8), pol(r3s, ba[1], yb)], { color: col, kick: true });
  for (const a of ba) tube(g, pol(r3s + 0.95, a, yb - 0.08), pol(r3s, a, yb - 1.4), 0.04, col, 4);
  // step pegs outside: 322.6 -> 325 (section 3), 325 -> 356 (section 4), 356 -> 370 (section 5); ledges with rails
  const pa = MAST.pegAz;
  const pegRun = (r, az, y0, y1) => { const p = pol(r, az); pegLadder(g, p[0], p[2], az + 180, y0, y1, { stand: 0.17 }); };
  pegRun(r3s + 0.18, pa[0] + 35, yb, 325);
  for (let i = 0; i < MAST.pegs4.length - 1; i++) pegRun(S[3][2] + 0.18, pa[1], MAST.pegs4[i], MAST.pegs4[i + 1]);
  for (let i = 0; i < MAST.pegs5.length - 1; i++) pegRun(S[4][2] + 0.17, pa[2], MAST.pegs5[i], MAST.pegs5[i + 1]);
  const ledge = (r, a0, a1, y, w) => { ringSlab(g, GRATE, r, r + w, a0, a1, y - 0.06, y, { color: C.tread, n: 6 }); rail(g, [pol(r, a0, y), ...arcPts(r + w - 0.03, a0, a1, y, 10), pol(r, a1, y)], { color: col }); tube(g, pol(r + w, (a0 + a1) / 2, y - 0.06), pol(r, (a0 + a1) / 2, y - 1.0), 0.03, col, 3); };
  for (const y of MAST.pegs4.slice(1, -1)) ledge(S[3][2], pa[1] + 14, pa[1] + 75, y, 0.7);
  ledge(S[4][2], pa[2] + 12, pa[2] + 80, MAST.pegs5[1], 0.7); ledge(S[4][2], pa[2] + 12, pa[2] + 80, MAST.flagY, 0.7);
  // dipole stubs in three columns, one per metre between the joints
  for (const az of MAST_STUBS) for (const [y0, y1, r] of S.slice(0, 4)) for (let y = y0 + 1.5; y < y1 - 1; y += 1.0) { const t = [-Math.sin(az * RAD) * 0.32, 0, Math.cos(az * RAD) * 0.32], c = pol(r + 0.12, az, y); tube(g, [c[0] - t[0], y, c[2] - t[2]], [c[0] + t[0], y, c[2] + t[2]], 0.025, C.galv, 3); }
  // the flag: 2 x 4 m at 370 on the halyard bracket, a little wave; blue / white / green with thin red lines (no emblem)
  const fz = [[0, 0.64, C.green], [0.64, 0.68, C.red], [0.68, 1.32, C.flagW], [1.32, 1.36, C.red], [1.36, 2.0, C.blue]], ft = MAST.flagY + 1.2, fa = 25;
  for (const [a, b, c] of fz) sheet(g, 'tvtower_cloth', 12, 1, (i, j) => { const u = i / 12 * 4, w = Math.sin(u * 1.7) * 0.25 * (u / 4); const p = pol(S[4][2] + 0.05 + u, fa, ft - 2 + (j ? b : a)); const t = [-Math.sin(fa * RAD), 0, Math.cos(fa * RAD)]; return [p[0] + t[0] * w, p[1] - u * 0.04, p[2] + t[2] * w]; }, { color: c });
  tube(g, pol(S[4][2], fa, ft + 0.05), pol(S[4][2] + 0.5, fa, ft + 0.05), 0.03, C.galv, 3); tube(g, pol(S[4][2], fa, ft - 2.05), pol(S[4][2] + 0.5, fa, ft - 2.05), 0.03, C.galv, 3);
}

// ------------------------------------------------------------------------------------------------------------------------------
// Lights: red aircraft-warning lamps (three per level, one at the tip) and the floodlights of the golden night glow
// ------------------------------------------------------------------------------------------------------------------------------
const LIGHTS = (() => {
  const out = [], red = (r, y, a0 = 30) => { for (let k = 0; k < 3; k++) out.push({ kind: 'red', p: pol(r, a0 + k * 120, y).map(r3) }); };
  red(K.parapetR, K.terraceY + 1.2); red(K.up2R - 0.1, K.upY[2]); MAST.collarY.forEach((y, i) => red(MAST.collarR[i] - 0.03, y + 1.1, 60));
  out.push({ kind: 'red', p: [0, K.top, 0], flash: true });
  // floodlights aimed up the structure: on the roof disc rim (legs, lattice), the pod terraces, the collars
  for (let k = 0; k < 12; k++) out.push({ kind: 'flood', p: pol(K.discR - 1, k * 30 + 15, K.discY).map(r3), aim: 0 });
  for (let k = 0; k < 12; k++) out.push({ kind: 'flood', p: pol(K.parapetR - 0.4, k * 30, K.terraceY).map(r3), aim: 0 });
  for (let k = 0; k < 8; k++) out.push({ kind: 'flood', p: pol(K.up2R - 0.4, k * 45 + 22, K.deckY).map(r3), aim: 0 });
  MAST.collarY.forEach((y, i) => { for (let k = 0; k < 3; k++) out.push({ kind: 'flood', p: pol(MAST.collarR[i] - 0.2, k * 120, y).map(r3), aim: 0 }); });
  return out;
})();
function buildLights(g, lod) {
  for (const L of LIGHTS) {
    const [x, y, z] = L.p;
    if (L.kind === 'red') {
      if (lod) { const r = lod > 1 ? 0.45 : 0.2; g.box('lamp_red', x - r, y, z - r, x + r, y + 2 * r, z + r, { color: C.red, skip: 'y' }); continue; }   // far: bigger, still a dot
      g.cyl(PAINT, x, z, y, y + 0.4, 0.04, 0.04, { seg: 5, color: C.grey }); g.lathe('lamp_red', x, z, [[0.17, y + 0.4], [0.16, y + 0.5], [0.1, y + 0.57], [0.0, y + 0.6]], { seg: 8, color: C.red });
    } else if (lod < 2) {
      const a = Math.atan2(z, x); g.push(M.mul(M.translate(x, y, z), M.rotY(-a)));
      g.box(PAINT, -0.15, 0, -0.2, 0.15, 0.3, 0.2, { color: C.grey, skip: 'y' }); if (!lod) g.box(LENS, 0.15, 0.04, -0.17, 0.16, 0.27, 0.17, { only: 'X', color: C.amber });
      g.pop();
    }
  }
}

// ------------------------------------------------------------------------------------------------------------------------------
// Slabs with holes, base interior (foyer, mosaic drum, lift lobby, halls, upper technical storey, internal stair, roof hatch)
// ------------------------------------------------------------------------------------------------------------------------------
function clipConvex(subject, clip) {                                   // Sutherland-Hodgman; clip must be convex (either winding)
  let A2 = 0; for (let i = 0; i < clip.length; i++) { const a = clip[i], b = clip[(i + 1) % clip.length]; A2 += a[0] * b[1] - b[0] * a[1]; }
  const sg = Math.sign(A2); let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const A = clip[i], B = clip[(i + 1) % clip.length], f = (p) => sg * ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])), inp = out; out = [];
    for (let k = 0; k < inp.length; k++) { const P = inp[k], Q = inp[(k + 1) % inp.length], fp = f(P), fq = f(Q); if (fp >= -1e-9) out.push(P); if ((fp >= -1e-9) !== (fq >= -1e-9)) { const t = fp / (fp - fq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); } }
  }
  return out;
}
function triUp(g, mat, a, b, c, y, up, col) {
  const e = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]); if (Math.abs(e) < 1e-9) return;
  const [p, q] = (e > 0) === up ? [b, c] : [c, b];
  g.tri(mat, [a[0], y, a[1]], [p[0], y, p[1]], [q[0], y, q[1]], { color: col, uv: [[a[0], a[1]], [p[0], p[1]], [q[0], q[1]]] });
}
// horizontal slab over a convex polygon at y, with axis-aligned rectangular holes [x0, z0, x1, z1] and an optional round hole of
// radius o.core at the origin. o.bottom: also the underside at y - (o.t || 0.25) (a ceiling), o.top false: underside only
function polySlab(g, mat, poly, y, o = {}) {
  const st = o.step || 3, holes = (o.holes || []).slice(), c = o.core ? 6 : 0, xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  if (c) holes.push([-c, -c, c, c]);
  const zb = new Set(); for (let z = Math.floor(Math.min(...zs) / st) * st; z < Math.max(...zs); z += st) zb.add(+z.toFixed(4)); zb.add(Math.max(...zs));
  for (const h of holes) { zb.add(h[1]); zb.add(h[3]); }
  const Z = [...zb].sort((a, b) => a - b), x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, yb = y - (o.t || 0.25);
  const face = (pts) => { for (let i = 1; i < pts.length - 1; i++) { if (o.top !== false) triUp(g, mat, pts[0], pts[i], pts[i + 1], y, true, o.color); if (o.bottom) triUp(g, o.umat || PAINT, pts[0], pts[i], pts[i + 1], yb, false, o.ucolor || C.panel); } };
  for (let r = 0; r < Z.length - 1; r++) {
    const za = Z[r], zz = Z[r + 1], zm = (za + zz) / 2; if (zz - za < 1e-4) continue;
    let iv = [[x0, x1]];
    for (const h of holes) if (zm > h[1] && zm < h[3]) iv = iv.flatMap(([a, b]) => [[a, Math.min(b, h[0])], [Math.max(a, h[2]), b]].filter(([p, q]) => q - p > 1e-4));
    for (const [a, b] of iv) { const pts = clipConvex([[a, za], [b, za], [b, zz], [a, zz]], poly); if (pts.length >= 3) face(pts); }
  }
  if (c) for (let k = 0; k < 32; k++) {                                   // square minus the circle round the core
    const th = [k / 32 * Math.PI * 2, (k + 1) / 32 * Math.PI * 2], sq = th.map((t) => { const s = c / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t))); return [s * Math.cos(t), s * Math.sin(t)]; }), ci = th.map((t) => [o.core * Math.cos(t), o.core * Math.sin(t)]);
    const sub = clipConvex([ci[0], sq[0], sq[1], ci[1]], poly); if (sub.length >= 3) face(sub);
  }
}
const BI = {                                                             // base interior layout (I: nothing of it is visible from outside)
  drumR: 8.0, foyerR: 15.5, upY: K.storey1, slab: 0.3,
  foyerOps: [-25, 157, -132, 90],                                         // openings of the foyer wall toward the east corner (gallery), the west front, the north loading door, the south halls
  parts: [40, 125, -80, 200],                                             // radial partitions between the halls (each with a door at r 22)
  lobbyOps: [70, 250],                                                    // ways into the lift lobby through the mosaic drum
  stair: { x: 10, z: -28.6, w: 1.2, n: 23, going: 0.28 },                 // internal stair, ground -> upper storey, rising toward +x
  hatch: [19.55, -30.15, 20.45, -29.25],                                  // roof hatch (ladder on the north wall below it)
};
BI.stair.rise = (BI.upY - 0.02) / BI.stair.n; BI.stair.len = (BI.stair.n - 1) * BI.stair.going;
BI.opening = [BI.stair.x - 0.2, BI.stair.z - BI.stair.w / 2 - 0.2, BI.stair.x + BI.stair.len + 0.1, BI.stair.z + BI.stair.w / 2 + 0.2];
// ray from the axis at azimuth a to the base outline: distance to the inner face of the outer wall
function baseRay(a) { const d = [Math.cos(a * RAD), Math.sin(a * RAD)], P = K.basePoly; let best = 1e9; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length], e = [B[0] - A[0], B[1] - A[1]], den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-9) continue; const t = (A[0] * e[1] - A[1] * e[0]) / den, u = (A[0] * d[1] - A[1] * d[0]) / den; if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t); } return best - 0.35; }
// straight wall between two plan points, two skins, with door openings [{ u (centre, from a), w, h }]; o.mat, o.color, o.h, o.t
function planWall(g, a, b, o = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = o.t || 0.2, h = o.h || 3, mat = o.mat || 'plaster', col = o.color, ops = (o.doors || []).map((d) => [d.u - d.w / 2, d.u + d.w / 2, 0, d.h || 2.1]);
  g.push(M.mul(M.translate(a[0], o.y || 0, a[1]), M.rotY(-Math.atan2(b[1] - a[1], b[0] - a[0]))));
  g.push(M.translate(0, 0, t / 2)); wall(g, mat, 0, L, 0, h, ops, { color: col, rev: t }); g.pop();
  g.push(M.mul(M.translate(L, 0, -t / 2), M.rotY(Math.PI))); wall(g, mat, 0, L, 0, h, ops.map(([u0, u1, y0, y1]) => [L - u1, L - u0, y0, y1]), { color: col, rev: 0.001 }); g.pop();
  g.box(mat, 0, h - 0.001, -t / 2, L, h, t / 2, { only: 'Y', color: col });
  for (const d of o.doors || []) if (d.leaf !== false) { g.push(M.translate(d.u, 0, 0)); doorLeaf(g, d.w - 0.04, (d.h || 2.1) - 0.03, { open: d.open ?? 80, frame: C.white }); g.pop(); }
  g.pop();
}
function buildBaseInterior(g) {
  const W = shade(C.stone, 1.3), Y1 = BI.upY;
  // floors: grey granite in the halls and the foyer ring (red-brown bands), red-brown granite in the lobby
  polySlab(g, 'marble', K.basePoly, 0.02, { core: BI.drumR, color: [0.55, 0.55, 0.56] });
  ringSlab(g, 'marble', K.coreR, BI.drumR, 0, 360, 0.02, 0.02, { n: 32, bottom: false, color: shade(C.granite, 1.5) });
  for (const r of [10.5, 13.2]) ringSlab(g, 'marble', r - 0.3, r, 0, 360, 0.025, 0.025, { n: 48, bottom: false, color: shade(C.granite, 1.3) });
  // core through the base: polished stone, three lift doors
  g.cyl('marble', 0, 0, 0, K.roofY, K.coreR, K.coreR, { seg: 32, color: shade(C.stone, 1.1) }); liftDoors(g, 0.02);
  // mosaic drum: stone inside (the lobby), smalt panels outside (green / blue figures alternating with brown tuff)
  const dOps = BI.lobbyOps.map((a) => ({ a0: a - 9, a1: a + 9, y0: 0, y1: 3.2 }));
  arcWallOpen(g, 'marble', BI.drumR, 0, 360, 0, Y1, dOps, { both: true, t: 0.4, color: W, colorIn: shade(C.stone, 1.0), step: 7.5 });
  for (let k = 0; k < 24; k++) { const a0 = k * 15 + 1, a1 = k * 15 + 14; if (dOps.some((op) => a1 > op.a0 - 1 && a0 < op.a1 + 1)) continue; arcWall(g, 'tiles_blue', BI.drumR + 0.02, a0, a1, 0.6, 4.2, { n: 2, color: k % 2 ? hex(0x8a5a3a) : k % 4 ? hex(0x3f8a6a) : hex(0x3a6aa0) }); }
  // foyer outer wall (beige stone) with four wide openings; radial partitions between the halls with a door each
  const fOps = BI.foyerOps.map((a) => { const da = 1.4 / BI.foyerR / RAD; return { a0: a - da, a1: a + da, y0: 0, y1: 3.0 }; });
  arcWallOpen(g, 'marble', BI.foyerR, 0, 360, 0, Y1 - BI.slab, fOps, { both: true, t: 0.3, color: W, step: 6 });
  for (const a of BI.parts) { const r1 = baseRay(a), p = pol(BI.foyerR + 0.1, a), q = pol(r1, a); planWall(g, [p[0], p[2]], [q[0], q[2]], { h: Y1 - BI.slab, mat: 'plaster', color: shade(C.panel, 0.95), doors: [{ u: 6, w: 1.0, open: 85 }] }); }
  // upper technical storey: slab at 4.5 (ceiling below), the internal stair and its opening with rails, the roof hatch ladder
  polySlab(g, 'concrete', K.basePoly, Y1, { core: K.coreR + 0.02, holes: [BI.opening], bottom: true, t: BI.slab, color: [0.8, 0.8, 0.78], ucolor: C.panel });
  const S = BI.stair; flight(g, [S.x, 0.02, S.z], [1, 0], S.n, S.rise, S.going, { w: S.w, solid: 'concrete', tail: 0.06, color: C.galv, rails: 'l' });
  const [ox0, oz0, ox1, oz1] = BI.opening; rail(g, [[ox1, Y1, oz0], [ox0, Y1, oz0], [ox0, Y1, oz1], [ox1 - 1.3, Y1, oz1]], { color: C.galv });
  const [hx0, hz0, hx1, hz1] = BI.hatch; ladder(g, (hx0 + hx1) / 2, hz0 + 0.12, -90, Y1, K.roofY, { color: C.galv, cage: false, over: 1.0 });
  const HY = K.roofY; for (const [a, b, c, d] of [[hx0 - 0.06, hz0 - 0.06, hx1 + 0.06, hz0], [hx0 - 0.06, hz1, hx1 + 0.06, hz1 + 0.06], [hx0 - 0.06, hz0, hx0, hz1], [hx1, hz0, hx1 + 0.06, hz1]]) g.box(PAINT, a, HY, b, c, HY + 0.15, d, { color: C.grey });
  g.box(PAINT, hx0, HY + 0.15, hz1 + 0.06, hx1, HY + 1.05, hz1 + 0.1, { color: hex(0x6f7478) });                 // lid standing open
}

// ------------------------------------------------------------------------------------------------------------------------------
// The grounds: fences and gates on the terrain, booths, entrance pavilion, gallery, north annex, service buildings, paving, dishes
// ------------------------------------------------------------------------------------------------------------------------------
const gy = (p) => ground(p[0], p[1]);
// one fence module from plan point a to b (local ground at each end); kind as SITE.fence
function fenceModule(g, lod, kind, a, b, first) {
  const ya = gy(a), yb = gy(b), P = (t, h, s = 0) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; return [lerp(a[0], b[0], t) + n[0] * s, lerp(ya, yb, t) + h, lerp(a[1], b[1], t) + n[1] * s]; };
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), Q = (t0, t1, h0, h1, s, col, mat = PAINT, dbl = true) => g.quad(mat, P(t0, h0, s), P(t1, h0, s), P(t1, h1, s), P(t0, h1, s), { color: col, double: dbl });
  const post = (t, h, r, col, seg = 4) => tube(g, P(t, -0.2), P(t, h), r, col, seg);
  const wallBand = (h0, h1, th, col, mat) => { Q(0, 1, h0, h1, th / 2, col, mat, false); g.quad(mat, P(1, h0, -th / 2), P(0, h0, -th / 2), P(0, h1, -th / 2), P(1, h1, -th / 2), { color: col }); g.quad(mat, P(0, h1, -th / 2), P(1, h1, -th / 2), P(1, h1, th / 2), P(0, h1, th / 2), { color: col }); };
  const bars = (h0, h1, every, w, col, spear) => { const n = Math.max(1, Math.round(L / every)); for (let i = 1; i < n; i++) { const t = i / n, dt = w / 2 / L; Q(t - dt, t + dt, h0, h1, 0, col); if (spear && !lod) g.tri(PAINT, P(t - dt * 2, h1, 0), P(t + dt * 2, h1, 0), P(t, h1 + 0.14, 0), { color: col, double: true }); } };
  const H = SITE.heights[kind];
  if (kind === 'F1') {             // ornamental picket on a 0.3 plinth, spear tops, scroll band, square posts
    wallBand(-0.3, 0.3, 0.3, C.panel, 'concrete'); if (first || true) post(0, H + 0.12, 0.07, C.fenceT);
    if (lod) { Q(0, 1, 0.3, H, 0, shade(C.fenceT, 0.8)); return; }
    for (const h of [0.45, 1.75, 2.0]) Q(0, 1, h - 0.025, h + 0.025, 0, C.fenceT);
    bars(0.3, H, 0.15, 0.028, C.fenceT, true);
    for (let i = 0; i < 6; i++) { const t0 = i / 6, t1 = (i + 1) / 6, tm = (t0 + t1) / 2, d = 0.012; g.quad(PAINT, P(t0 - d, 1.76), P(t0 + d, 1.76), P(tm + d, 1.99), P(tm - d, 1.99), { color: C.fenceT, double: true }); g.quad(PAINT, P(tm - d, 1.99), P(tm + d, 1.99), P(t1 + d, 1.76), P(t1 - d, 1.76), { color: C.fenceT, double: true }); }
  } else if (kind === 'F2') {      // dark green vertical-bar fence, posts every 3 m
    post(0, H, 0.05, C.fenceG); if (lod) { Q(0, 1, 0.1, H, 0, shade(C.fenceG, 0.8)); return; }
    for (const h of [0.15, 1.1, H - 0.15]) Q(0, 1, h - 0.03, h + 0.03, 0, C.fenceG);
    bars(0.05, H - 0.05, 0.13, 0.024, C.fenceG, false);
  } else if (kind === 'F3') {      // precast concrete panels 2.5 m and barbed wire on Y brackets
    wallBand(-0.3, 2.5, 0.16, C.panel, 'concrete_precast'); post(0, 2.6, 0.1, C.panel, 4);
    if (lod) return;
    for (const s of [-1, 1]) { tube(g, P(0, 2.5), P(0, 2.9, s * 0.25), 0.02, C.galv, 3); for (const h of [2.65, 2.8]) tube(g, P(0, h, s * 0.25 * (h - 2.5) / 0.4), P(1, h, s * 0.25 * (h - 2.5) / 0.4), 0.008, C.galv, 3); }
    tube(g, P(0, 2.95), P(1, 2.95), 0.12, C.galv, 3);                                   // coil
  } else if (kind === 'F4') {      // low wall 0.6 + bars 1.7 on the canal bank
    wallBand(-0.4, 0.6, 0.25, C.panel, 'concrete'); post(0, H, 0.05, C.fenceG);
    if (lod) { Q(0, 1, 0.6, H, 0, shade(C.fenceG, 0.8)); return; }
    for (const h of [0.7, H - 0.1]) Q(0, 1, h - 0.03, h + 0.03, 0, C.fenceG);
    bars(0.6, H, 0.15, 0.024, C.fenceG, false);
  } else {                         // F5 low brown sidewalk fence with geometric infill
    post(0, H, 0.04, C.brown); if (lod) return;
    for (const h of [0.1, H - 0.05]) tube(g, P(0, h), P(1, h), 0.02, C.brown, 3);
    for (let i = 0; i < 4; i++) { const t0 = i / 4, t1 = (i + 1) / 4; tube(g, P(t0, 0.1), P(t1, H - 0.05), 0.015, C.brown, 3); tube(g, P(t1, 0.1), P(t0, H - 0.05), 0.015, C.brown, 3); }
  }
}
function buildFence(g, lod) {
  if (lod === 2) return;
  if (lod) {                                 // middle distance: a band per 12 m that follows the ground, solid where the fence is a wall
    for (const run of FENCE) for (let i = 0; i < run.line.length - 1; i++) {
      const a = run.line[i], b = run.line[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12)), H = run.height, solid = run.kind === 'F3' ? 2.5 : run.kind === 'F4' ? 0.6 : run.kind === 'F1' ? 0.3 : 0;
      for (let k = 0; k < n; k++) { const p = [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)], q = [lerp(a[0], b[0], (k + 1) / n), lerp(a[1], b[1], (k + 1) / n)], yp = gy(p), yq = gy(q);
        if (solid) g.quad(run.kind === 'F3' ? 'concrete_precast' : 'concrete', [p[0], yp - 0.3, p[1]], [q[0], yq - 0.3, q[1]], [q[0], yq + solid, q[1]], [p[0], yp + solid, p[1]], { color: C.panel, double: true });
        if (H > solid + 0.2) g.quad(PAINT, [p[0], yp + solid, p[1]], [q[0], yq + solid, q[1]], [q[0], yq + H, q[1]], [p[0], yp + H, p[1]], { color: shade(run.kind === 'F5' ? C.brown : C.fenceG, 0.75), double: true }); }
    }
    return;
  }
  for (const run of FENCE) {
    const m = SITE.module[run.kind];
    for (let i = 0; i < run.line.length - 1; i++) {
      const a = run.line[i], b = run.line[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / m));
      for (let k = 0; k < n; k++) fenceModule(g, lod, run.kind, [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)], [lerp(a[0], b[0], (k + 1) / n), lerp(a[1], b[1], (k + 1) / n)], k === 0);
    }
    const e = run.line[run.line.length - 1]; tube(g, [e[0], gy(e) - 0.2, e[1]], [e[0], gy(e) + run.height + 0.1, e[1]], 0.07, run.kind === 'F3' ? C.panel : C.fenceG, 4);
  }
  // substation mesh fence (2 m), 1.5 m round the kiosk
  const sb = SITE.boxes.find((b) => b.mesh), [x0, z0, x1, z1] = [sb.r[0] - 1.5, sb.r[1] - 1.5, sb.r[2] + 1.5, sb.r[3] + 1.5], cn = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  for (let i = 0; i < 4; i++) { const a = cn[i], b = cn[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 2.5); for (let k = 0; k < n; k++) { if (i === 3 && k === 1) continue; fenceModule(g, lod, 'F2', [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)], [lerp(a[0], b[0], (k + 1) / n), lerp(a[1], b[1], (k + 1) / n)], true); } }
}
// gates, in a frame on the fence line: local x along the fence, z through the opening, y from the ground at the gate centre
function gateFrame(g, gt) { const d = gt.dir, y = gy(gt.at); g.push(M.mul(M.translate(gt.at[0], y, gt.at[1]), M.rotY(-Math.atan2(d[1], d[0])))); }
function barLeaf(g, x0, x1, h, col, lod, o = {}) {                       // closed leaf of vertical bars between x0 and x1
  for (const y of [0.08, h - 0.06, h * 0.5]) g.box(PAINT, x0, y - 0.04, -0.03, x1, y + 0.04, 0.03, { color: col });
  for (const x of [x0, x1]) g.box(PAINT, x - 0.04, 0.04, -0.04, x + 0.04, h, 0.04, { color: col, skip: 'y' });
  if (lod) { g.quad(PAINT, [x0, 0.1, 0], [x1, 0.1, 0], [x1, h - 0.1, 0], [x0, h - 0.1, 0], { color: shade(col, 0.8), double: true }); return; }
  const n = Math.round((x1 - x0) / 0.13); for (let i = 1; i < n; i++) { const x = lerp(x0, x1, i / n); g.quad(PAINT, [x - 0.012, 0.08, 0], [x + 0.012, 0.08, 0], [x + 0.012, h + (o.spear ? 0.1 : -0.06), 0], [x - 0.012, h + (o.spear ? 0.1 : -0.06), 0], { color: col, double: true }); }
}
function buildGates(g, lod) {
  if (lod === 2) return;
  for (const gt of SITE.gates) {
    const w = gt.width, col = gt.fence === 'E1' || gt.fence === 'W1' ? C.fenceG : C.fenceT, ph = gt.leaf === 'boom' ? 0 : 2.6;
    gateFrame(g, gt);
    if (ph) for (const s of [-1, 1]) g.box(gt.fence === 'N1' ? 'concrete' : PAINT, s * (w / 2 + 0.15) - 0.15, -0.3, -0.15, s * (w / 2 + 0.15) + 0.15, ph, 0.15, { color: gt.fence === 'N1' ? C.panel : col, skip: 'y' });
    if (gt.leaf === 'boom') {                // public boom barrier: cabinet and a red / white arm, down
      g.box(PAINT, -w / 2 - 0.6, 0, -0.2, -w / 2 - 0.2, 1.1, 0.2, { color: hex(0xd8702a) });
      for (let i = 0; i < 6; i++) g.box(PAINT, -w / 2 - 0.2 + i * (w + 0.2) / 6, 0.92, -0.04, -w / 2 - 0.2 + (i + 1) * (w + 0.2) / 6, 1.02, 0.04, { color: i % 2 ? C.flagW : C.red });
      g.box(PAINT, w / 2 - 0.05, 0, -0.05, w / 2 + 0.05, 0.92, 0.05, { color: C.flagW });
    } else if (gt.leaf === 'double') { barLeaf(g, -w / 2, -0.02, 2.2, col, lod, { spear: true }); barLeaf(g, 0.02, w / 2, 2.2, col, lod, { spear: true }); }
    else if (gt.leaf === 'sliding') { barLeaf(g, -w / 2, w / 2, 2.3, C.panel.map((v) => v * 0.6), lod); g.box(PAINT, -w / 2 - 6.5, -0.02, -0.06, w / 2, 0.03, 0.06, { color: C.galv }); }
    else if (gt.leaf === 'turnstile') {      // full-height turnstile in a cage
      for (const x of [-w / 2, w / 2]) g.box(PAINT, x - 0.04, 0, -0.6, x + 0.04, 2.3, 0.6, { color: C.galv, only: lod ? 'xX' : 'xXY' }); g.box(PAINT, -w / 2, 2.3, -0.6, w / 2, 2.36, 0.6, { color: C.galv });
      g.cyl(PAINT, 0, 0, 0, 2.2, 0.05, 0.05, { seg: 6, color: C.galv }); if (!lod) for (let y = 0.3; y < 2.2; y += 0.35) for (let k = 0; k < 3; k++) { const a = k * 2.094 + y; g.bar(PAINT, [0, y, 0], [Math.cos(a) * 0.7, y, Math.sin(a) * 0.55], 0.02, 0.02, { seg: 3, color: C.galv }); }
    } else barLeaf(g, -w / 2, w / 2, 2.1, col, lod);                // wicket door
    g.pop();
  }
}
// small flat-roofed building in a local frame (x 0..L, z 0..D, y up from its floor): two-skin walls with openings, floor, roof, parapet.
// ops: [{ side: 'n' | 's' | 'e' | 'w' (faces -z, +z, +x, -x), u, w, h, y0?, type: 'steel' | 'glass' | 'load' | 'shutter' | 'win' }]
function boxBuilding(g, lod, L, D, H, ops, o = {}) {
  const mat = o.mat || 'plaster', col = o.color || C.panel, faces = { s: [M.translate(0, 0, D), L], n: [M.mul(M.translate(L, 0, 0), M.rotY(Math.PI)), L], e: [M.mul(M.translate(L, 0, D), M.rotY(Math.PI / 2)), D], w: [M.rotY(-Math.PI / 2), D] };
  g.box('concrete', -0.1, o.skirt ?? -0.5, -0.1, L + 0.1, 0.05, D + 0.1, { skip: 'y', color: C.panel });
  for (const side of 'nsew') {
    const [m, len] = faces[side], my = ops.filter((p) => p.side === side), cut = my.map((p) => [p.u - p.w / 2, p.u + p.w / 2, p.y0 || 0, (p.y0 || 0) + p.h]);
    g.push(m); wall(g, mat, 0, len, 0.05, H, lod ? [] : cut, { flat: lod > 0, color: col, rev: 0.22 });
    if (!lod) { g.push(M.mul(M.translate(len, 0, -0.22), M.rotY(Math.PI))); wall(g, 'plaster', 0, len, 0.05, H - 0.1, cut.map(([a, b, c, d]) => [len - b, len - a, c, d]), { color: C.panel, rev: 0.001 }); g.pop(); }
    for (const p of my) {
      if (p.type === 'win') { if (lod) g.box('glass', p.u - p.w / 2, p.y0, 0.005, p.u + p.w / 2, p.y0 + p.h, 0.012, { only: 'Z' }); else glazing(g, lod, RNG(7), p.u - p.w / 2, p.u + p.w / 2, p.y0, p.y0 + p.h, -0.12, { glass: 'glass', mull: 0.9 }); }
      else if (p.type === 'shutter') g.box('metal_shutter', p.u - p.w / 2, 0.05, lod ? 0.005 : -0.15, p.u + p.w / 2, p.h, lod ? 0.012 : -0.12, { only: 'Z', color: hex(0x8a9094) });
      else facadeDoor(g, lod, p.u, p.w, p.h, p.type, 0.05);
    }
    g.pop();
  }
  g.box(o.roof || 'concrete', -0.15, H, -0.15, L + 0.15, H + 0.25, D + 0.15, { color: o.roofColor || C.panel, skip: 'y' });
  if (!lod) { g.box(o.floor || 'concrete', 0, 0.04, 0, L, 0.05, D, { only: 'Y', color: [0.75, 0.75, 0.73] }); g.box(PAINT, 0, H - 0.01, 0, L, H, D, { only: 'y', color: C.flagW }); }
}
// placed building: plan rectangle [x0, z0, x1, z1] (or a frame), floor on the highest corner of the ground
function placeBox(g, lod, x0, z0, x1, z1, H, ops, o = {}) {
  const y = Math.max(gy([x0, z0]), gy([x1, z0]), gy([x0, z1]), gy([x1, z1])) + 0.1, lo = Math.min(gy([x0, z0]), gy([x1, z0]), gy([x0, z1]), gy([x1, z1]));
  g.at(x0, y, z0, () => boxBuilding(g, lod, x1 - x0, z1 - z0, H, ops, { ...o, skirt: lo - y - 0.3 }));
  return y;
}
function buildService(g, lod) {
  if (lod === 2) { for (const b of SITE.boxes) g.box('concrete', b.r[0], gy([b.r[0], b.r[1]]) - 0.3, b.r[1], b.r[2], gy([b.r[0], b.r[1]]) + b.h, b.r[3], { skip: 'y', color: C.panel }); return; }
  for (const b of SITE.boxes) {
    const [x0, z0, x1, z1] = b.r, L = x1 - x0, D = z1 - z0, side = { S: 's', N: 'n', E: 'e', W: 'w' }[b.door], len = side === 's' || side === 'n' ? L : D, ops = [];
    if (b.garage) for (let i = 0; i < b.garage; i++) ops.push({ side, u: (i + 0.5) * len / b.garage, w: 3.0, h: 3.2, type: 'shutter' });
    else { ops.push({ side, u: len * 0.3, w: 1.0, h: 2.1, type: 'steel' }); for (let u = len * 0.55; u < len - 1.5; u += 3) ops.push({ side, u, w: 1.4, h: 1.2, y0: 1.0, type: 'win' }); }
    const back = { s: 'n', n: 's', e: 'w', w: 'e' }[side]; for (let u = 2.5; u < (back === 's' || back === 'n' ? L : D) - 2; u += 4) ops.push({ side: back, u, w: 1.2, h: 0.9, y0: 1.6, type: 'win' });
    placeBox(g, lod, x0, z0, x1, z1, b.h, ops, { color: b.id === 'substation' ? hex(0xd8d2c4) : C.panel });
  }
  for (const b of SITE.booths) {             // guard booths: windows on three sides, door on the fourth
    const [sx, sz, sh] = b.size, [cx, cz] = b.at, R = b.yaw * RAD, y = gy(b.at) + 0.1;
    g.push(M.mul(M.translate(cx, y, cz), M.mul(M.rotY(-R), M.translate(-sx / 2, 0, -sz / 2))));
    boxBuilding(g, lod, sx, sz, sh, [{ side: 's', u: sx * 0.3, w: 0.8, h: 2.0, type: 'steel' }, { side: 's', u: sx * 0.75, w: Math.min(0.9, sx * 0.4), h: 0.9, y0: 1.1, type: 'win' }, { side: 'e', u: sz / 2, w: sz * 0.6, h: 0.9, y0: 1.1, type: 'win' }, { side: 'w', u: sz / 2, w: sz * 0.6, h: 0.9, y0: 1.1, type: 'win' }, { side: 'n', u: sx / 2, w: sx * 0.6, h: 0.9, y0: 1.1, type: 'win' }], { mat: 'plaster', color: C.flagW, skirt: -0.4 });
    g.pop();
  }
  // north annex along the base's north wall: west block, link, generator house with two stacks; fuel tank in a bund
  const E = EXT, [u0, u1, u2, u3] = SITE.annex.u, dp = SITE.annex.depth, hs = SITE.annex.h;
  for (const [a, b, h, ops] of [[u0, u1, hs[0], [{ side: 's', u: 6, w: 1.0, h: 2.1, type: 'steel' }, { side: 's', u: 11, w: 1.4, h: 1.2, y0: 1.2, type: 'win' }, { side: 's', u: 14.5, w: 1.4, h: 1.2, y0: 1.2, type: 'win' }, { side: 'w', u: 7, w: 1.4, h: 1.2, y0: 1.2, type: 'win' }]],
    [u1, u2, hs[1], [{ side: 's', u: 3, w: 1.2, h: 2.1, type: 'steel' }]],
    [u2, u3, hs[2], [{ side: 's', u: 6, w: 2.4, h: 2.6, type: 'load' }, { side: 's', u: 14, w: 1.0, h: 2.1, type: 'steel' }, { side: 'e', u: 5, w: 2.0, h: 1.0, y0: 2.8, type: 'win' }, { side: 'e', u: 10, w: 2.0, h: 1.0, y0: 2.8, type: 'win' }]]]) {
    const o = E.at(a, 0.05), y = 0;                 // frame: x along the wall (u), z away from it (north); its 's' face is the far (north) side
    g.push(M.mul(M.translate(o[0], y, o[2]), M.rotY(-Math.atan2(E.u[1], E.u[0])))); g.push(M.mul(M.translate(0, 0, 0), M.scale(1, 1, -1)));
    boxBuilding(g, lod, b - a, dp, h, ops, { color: C.panel, skirt: -0.6 });
    g.pop(); g.pop();
  }
  for (const k of [0, 1]) { const p = E.at(u2 + 6 + k * 8, 9); g.cyl(PAINT, p[0], p[2], hs[2], hs[2] + 4.5, 0.25, 0.22, { seg: lod ? 6 : 10, color: C.galv }); }
  { const [tx, tz] = SITE.tank, y = gy(SITE.tank); g.box('concrete', tx - 2.6, y - 0.3, tz - 1.8, tx + 2.6, y + 0.6, tz + 1.8, { skip: 'y', color: C.panel, only: lod ? 'xXzZ' : undefined });
    g.bar(PAINT, [tx - 1.8, y + 1.25, tz], [tx + 1.8, y + 1.25, tz], 0.95, 0.95, { seg: lod ? 8 : 16, caps: 'tb', color: hex(0xc8c4b0) });
    if (!lod) for (const s of [-1.1, 1.1]) g.box('concrete', tx + s - 0.2, y, tz - 0.8, tx + s + 0.2, y + 0.6, tz + 0.8, { color: C.panel }); }
}
// entrance pavilion: crescent about PAV.c, concave facade (r0) facing east over the plaza, central blue-glass portal, podium and steps
const PAVY = 1.0;                                                          // podium / hall floor above the plaza (E: podium 1.0 m)
const pavPlazaY = () => ground(PAV.c[0] - PAV.r0 + 8, PAV.c[1]);
function buildPavilion(g, lod) {
  const c = PAV.c, y0 = pavPlazaY(), F = y0 + PAVY, H = y0 + PAV.h, pa = PAV.portalW / 2 / PAV.r0 / RAD, W = C.panel, seg = lod ? 2 : 1;
  g.push(M.translate(c[0], 0, c[1]));
  if (lod === 2) { ringSlab(g, PAINT, PAV.r0, PAV.r1, PAV.a0, PAV.a1, y0 - 0.5, H, { n: 6, color: W }); g.pop(); return; }
  const dA = 1.0 / PAV.r0 / RAD, glassAt = (a0, a1, ya, yb, mat = 'glass') => arcWall(g, mat, PAV.r0 - 0.12, a0, a1, ya, yb, { inward: true, n: Math.max(1, Math.round((a1 - a0) / 2.5 / seg)), both: !lod, t: 0.02 });
  // podium with granite steps at the door, then the body
  ringSlab(g, 'marble', PAV.r0 - 6, PAV.r0, PAV.a0, PAV.a1, y0 - 0.6, F, { n: 24, color: shade(C.granite, 1.4), inner: true });
  for (let i = 0; i < 5; i++) ringSlab(g, 'marble', PAV.r0 - 6 - (i + 1) * 0.35, PAV.r0 - 6 - i * 0.35, 180 - 6, 180 + 6, y0 - 0.6, F - (i + 1) * PAVY / 5, { n: 2, color: shade(C.granite, 1.4) });
  // facade: stone plinth, ground-floor glazing between piers, white panel bands, two ribbon storeys, parapet (wings); portal in the middle
  const wing = [[PAV.a0, 180 - pa], [180 + pa, PAV.a1]];
  for (const [a0, a1] of wing) {
    arcWall(g, 'marble', PAV.r0, a0, a1, y0 - 0.5, F + 0.3, { inward: true, n: 16, color: shade(C.stone, 1.2) });
    for (const [ya, yb] of [[F + 3.6, F + 5.0], [F + 7.6, F + 8.6], [H - 2.2, H]]) arcWall(g, PAINT, PAV.r0, a0, a1, ya, yb, { inward: true, n: 16, color: W });
    for (const [ya, yb] of [[F + 0.3, F + 3.6], [F + 5.0, F + 7.6], [F + 8.6, H - 2.2]]) { glassAt(a0, a1, ya, yb); if (!lod) for (let a = a0; a <= a1 + 1e-6; a += 2.4) tube(g, pol(PAV.r0 - 0.08, a, ya), pol(PAV.r0 - 0.08, a, yb), 0.07, W, 4); }
    arcWall(g, PAINT, PAV.r0 - 0.12, a0, a1, F + 0.3, H - 0.02, { n: 16, color: shade(C.panel, 0.9) });              // inside skin
  }
  // portal: 14 m blue curtain wall 2 m proud, white panel frame, glass double door
  const pr = PAV.r0 - 2, ph = y0 + PAV.portalH;
  arcWall(g, 'tvtower_glass', pr, 180 - pa, 180 + pa, F, ph - 0.8, { inward: true, n: 8 });
  arcWall(g, PAINT, pr, 180 - pa, 180 + pa, ph - 0.8, ph, { inward: true, n: 8, color: W });
  for (const a of [180 - pa, 180 + pa]) facing(g, PAINT, pol(pr, a, y0), pol(PAV.r0, a, y0), pol(PAV.r0, a, ph), pol(pr, a, ph), [Math.sin(a * RAD) * (a < 180 ? 1 : -1), 0, -Math.cos(a * RAD) * (a < 180 ? 1 : -1)], { color: W, double: true });
  ringSlab(g, PAINT, pr, PAV.r0, 180 - pa, 180 + pa, ph - 0.01, ph, { n: 8, color: W });
  if (!lod) { for (let k = 0; k <= 8; k++) { const a = lerp(180 - pa, 180 + pa, k / 8); tube(g, pol(pr - 0.05, a, F), pol(pr - 0.05, a, ph - 0.8), 0.09, W, 4); } for (let y = F + 1.8; y < ph - 1; y += 1.8) arcWall(g, PAINT, pr - 0.06, 180 - pa, 180 + pa, y - 0.05, y + 0.05, { inward: true, n: 8, color: W }); }
  ringSlab(g, 'marble', pr, PAV.r0, 180 - pa, 180 + pa, F - 0.02, F, { n: 4, color: shade(C.granite, 1.4) });
  { const p = pol(pr - 0.02, 180, F); g.push(M.mul(M.translate(p[0], F, p[2]), M.rotY(Math.PI / 2))); g.box('glass', -1.0, 0, -0.03, 1.0, 2.4, 0.03, { only: 'zZ', color: [1.3, 1.4, 1.5] }); if (!lod) { for (const x of [-1.0, -0.03, 0.97]) g.box('frame', x, 0, -0.05, x + 0.06, 2.4, 0.05, { color: hex(0x3a3d40) }); g.box('frame', -1.0, 2.4, -0.05, 1.03, 2.48, 0.05, { color: hex(0x3a3d40) }); } g.pop(); }
  // back wall with the door to the gallery, end walls, roof, inside floor and ceilings
  const bOps = [{ a0: 180 - dA, a1: 180 + dA, y0: F, y1: F + 2.4 }], bwin = [];
  for (let a = PAV.a0 + 3; a < PAV.a1 - 2; a += 4) if (Math.abs(a - 180) > 4) for (const yy of [F + 5.6, F + 9.6]) bwin.push({ a0: a - 0.9, a1: a + 0.9, y0: yy, y1: yy + 1.6 });
  arcWallOpen(g, PAINT, PAV.r1, PAV.a0, PAV.a1, y0 - 0.5, H, lod ? [] : [...bOps, ...bwin], { both: !lod, t: 0.3, color: W, step: 3 });
  if (!lod) for (const o of bwin) arcWall(g, 'glass', PAV.r1 - 0.15, o.a0, o.a1, o.y0, o.y1, { n: 1 });
  for (const [a, s] of [[PAV.a0, 1], [PAV.a1, -1]]) facing(g, PAINT, pol(PAV.r0, a, y0 - 0.5), pol(PAV.r1, a, y0 - 0.5), pol(PAV.r1, a, H), pol(PAV.r0, a, H), [Math.sin(a * RAD) * s, 0, -Math.cos(a * RAD) * s], { color: W, double: true });
  ringSlab(g, 'concrete', PAV.r0, PAV.r1, PAV.a0, PAV.a1, H - 0.3, H, { n: 24, color: shade(C.gravel, 1.1), inner: false, outer: false });
  if (lod) { g.pop(); return; }
  ringSlab(g, 'tiles_floor', PAV.r0 - 0.1, PAV.r1 - 0.3, PAV.a0, PAV.a1, F, F, { n: 24, bottom: false, color: [1.25, 1.25, 1.25] });
  ringSlab(g, PAINT, PAV.r0 - 0.1, PAV.r1 - 0.3, PAV.a0, 180 - 12, F + 4.6, F + 4.6, { n: 12, top: false, color: C.flagW }); ringSlab(g, PAINT, PAV.r0 - 0.1, PAV.r1 - 0.3, 180 + 12, PAV.a1, F + 4.6, F + 4.6, { n: 12, top: false, color: C.flagW });
  ringSlab(g, PAINT, PAV.r0 - 0.1, PAV.r1 - 0.3, 180 - 12, 180 + 12, F + 8.0, F + 8.0, { n: 6, top: false, color: C.flagW });      // double-height hall
  for (const a of [180 - 12, 180 + 12]) arcWall(g, PAINT, (PAV.r0 + PAV.r1) / 2, a - 0.01, a + 0.01, F + 4.6, F + 8.0, { n: 1 });    // (hall edge fascia)
  for (const a of [174, 186]) for (const r of [PAV.r0 + 4, PAV.r1 - 4]) { const p = pol(r, a); g.cyl(PAINT, p[0], p[2], F, F + 8, 0.3, 0.3, { seg: 12, color: C.flagW }); }
  // podium furniture: tower models, flagpoles, planters (models: generic tall-tower shapes, no real names)
  for (let k = 0; k < 8; k++) {
    const a = [146, 152, 158, 164, 196, 202, 196 + 12, 152 - 6][k], p = pol(PAV.r0 - 3.5, a), h = 3 + (k % 3), x = p[0], z = p[2];
    g.box('concrete', x - 0.6, F, z - 0.6, x + 0.6, F + 0.4, z + 0.6, { color: C.panel, skip: 'y' });
    if (k % 3 === 0) { g.cyl(PAINT, x, z, F + 0.4, F + h * 0.7, 0.2, 0.08, { seg: 8, color: C.flagW }); g.lathe(PAINT, x, z, [[0.01, F + h * 0.7], [0.3, F + h * 0.74], [0.01, F + h * 0.8]], { seg: 8, color: C.flagW }); g.cyl(PAINT, x, z, F + h * 0.8, F + h, 0.04, 0.01, { seg: 4, color: C.flagW }); }
    else if (k % 3 === 1) { for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) tube(g, [x + sx * 0.4, F + 0.4, z + sz * 0.4], [x + sx * 0.05, F + h, z + sz * 0.05], 0.025, hex(0x8a6a4a), 3); }
    else { g.cyl(PAINT, x, z, F + 0.4, F + h * 0.65, 0.15, 0.15, { seg: 8, color: C.flagW }); g.cyl(PAINT, x, z, F + h * 0.65, F + h * 0.72, 0.45, 0.45, { seg: 10, caps: 'tb', color: C.flagW }); g.cyl(PAINT, x, z, F + h * 0.72, F + h, 0.06, 0.02, { seg: 4, color: C.flagW }); }
  }
  for (const a of [160, 200]) { const p = pol(PAV.r0 - 5, a); g.box('marble', p[0] - 1, F, p[2] - 1, p[0] + 1, F + 0.8, p[2] + 1, { skip: 'y', color: shade(C.granite, 1.4) }); }
  g.pop();
}
// covered gallery: base glass door -> pavilion back door, white roof, backlit photo panels, timber floor, steps up to the pavilion
const GAL = { w: 5.5, h: 3.5 };
function galleryY(i) { return i === SITE.gallery.length - 1 ? pavPlazaY() + PAVY : 0; }
function buildGallery(g, lod) {
  if (lod === 2) return;
  const P = SITE.gallery, n = P.length;
  for (let i = 0; i < n - 1; i++) {
    const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), last = i === n - 2, ext = i === 0 ? 0 : GAL.w / 2;
    g.push(M.mul(M.translate(a[0], 0, a[1]), M.rotY(-Math.atan2(b[1] - a[1], b[0] - a[0]))));                  // local x along, z across
    const x0 = -ext, x1 = L + (last ? 0 : GAL.w / 2), fy = 0.05, hw = GAL.w / 2;
    for (const s of [-1, 1]) {
      g.box('plaster', x0, -0.6, s * hw - 0.125, x1, GAL.h, s * hw + 0.125, { color: C.flagW, skip: lod ? 'y' : 'yxX' });
      if (!lod) for (let x = 1.6; x < L - 1; x += 3.0) { g.box('glass_lit', x - 0.6, 0.9, s * (hw - 0.13) - 0.01, x + 0.6, 2.7, s * (hw - 0.13) + 0.01, { only: s < 0 ? 'Z' : 'z', fit: true, color: [1.1, 0.95, 0.8] }); g.box('glass', x - 0.6, 0.9, s * (hw + 0.13) - 0.01, x + 0.6, 2.7, s * (hw + 0.13) + 0.01, { only: s < 0 ? 'z' : 'Z', fit: true }); }
    }
    g.box('concrete', x0 - 0.3, GAL.h, -hw - 0.5, x1 + 0.3, GAL.h + 0.35, hw + 0.5, { color: C.flagW });
    if (!lod) { g.box('wood', x0, fy - 0.02, -hw + 0.12, x1, fy, hw - 0.12, { only: 'Y', color: shade(hex(0xc58a4a), 1.4) }); g.box(PAINT, x0, GAL.h - 0.4, -hw + 0.12, x1, GAL.h - 0.39, hw - 0.12, { only: 'y', color: C.flagW }); }
    if (last && !lod) { const top = galleryY(n - 1), k = Math.ceil(top / 0.18), go = 0.3; for (let s = 1; s <= k; s++) g.box('marble', L - (k - s + 1) * go, 0, -1.4, L, 0.05 + s * (top - 0.05) / k, 1.4, { only: 'YxzZ', color: shade(C.granite, 1.5) }); }
    g.pop();
  }
}
// ground: car park, drive with kerbs, entrance plaza, west plaza with nine planting beds; draped on the terrain
function drape(g, mat, x0, z0, x1, z1, col, dy = 0.06, cell = 4) {
  const nx = Math.max(1, Math.round((x1 - x0) / cell)), nz = Math.max(1, Math.round((z1 - z0) / cell));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const xa = lerp(x0, x1, i / nx), xb = lerp(x0, x1, (i + 1) / nx), za = lerp(z0, z1, j / nz), zb = lerp(z0, z1, (j + 1) / nz), Y = (x, z) => ground(x, z) + dy;
    g.quad(mat, [xa, Y(xa, zb), zb], [xb, Y(xb, zb), zb], [xb, Y(xb, za), za], [xa, Y(xa, za), za], { color: col, uv: [[xa, -zb], [xb, -zb], [xb, -za], [xa, -za]] }); }
}
function buildGround(g, lod) {
  if (lod === 2) return;
  const cp = SITE.carpark.r, dr = SITE.drive, pz = SITE.plaza, cell = lod ? 12 : 4;
  drape(g, 'asphalt', cp[0], cp[1], cp[2], cp[3], [0.9, 0.9, 0.9], 0.05, cell);
  drape(g, 'asphalt', dr.x[0], dr.z - dr.w / 2, dr.x[1], dr.z + dr.w / 2, [0.9, 0.9, 0.9], 0.07, cell);
  drape(g, 'pavers', pz[0], pz[1], pz[2], pz[3], hex(0xe8d8cc), 0.06, cell);
  drape(g, 'pavers', -102, 8, -48, 57, [1.05, 1.02, 0.96], 0.06, lod ? 18 : 6);
  if (lod) return;
  for (let x = cp[0] + 1; x <= cp[2] - 1; x += SITE.carpark.bay[0]) for (const z of [cp[1] + 2, cp[3] - 7]) { const y = ground(x, z) + 0.075; g.box(PAINT, x - 0.05, y, z, x + 0.05, y + 0.01, z + SITE.carpark.bay[1], { only: 'Y', color: [1.6, 1.6, 1.55] }); }
  for (const s of [-1, 1]) for (let x = dr.x[0]; x < dr.x[1]; x += 2) { const z = dr.z + s * (dr.w / 2 + 0.1), ya = ground(x, z), yb = ground(x + 2, z); g.quad(PAINT, [x, ya + 0.2, z], [x + 2, yb + 0.2, z], [x + 2, yb + 0.2, z + 0.2 * s], [x, ya + 0.2, z + 0.2 * s], { color: [1.7, 1.7, 1.65], double: true }); g.quad(PAINT, [x, ya - 0.05, z], [x + 2, yb - 0.05, z], [x + 2, yb + 0.2, z], [x, ya + 0.2, z], { color: [1.6, 1.6, 1.55], double: true }); }
  const B = SITE.beds, du = B.du, dv = B.dv, L = Math.hypot(...du), u = [du[0] / L, du[1] / L];
  for (let i = 0; i < B.n; i++) for (let j = 0; j < B.n; j++) {
    const c = [B.o[0] + i * du[0] + j * dv[0] + u[0] * B.size[0] / 2, B.o[1] + i * du[1] + j * dv[1] + u[1] * B.size[0] / 2], y = ground(...c);
    g.push(M.mul(M.translate(c[0], y, c[1]), M.rotY(-Math.atan2(u[1], u[0]))));
    const hx = B.size[0] / 2, hz = B.size[1] / 2; for (const [a, b, cc, d] of [[-hx, -hz, hx, -hz + 0.2], [-hx, hz - 0.2, hx, hz], [-hx, -hz, -hx + 0.2, hz], [hx - 0.2, -hz, hx, hz]]) g.box('concrete', a, -0.2, b, cc, 0.25, d, { color: C.panel, skip: 'y' });
    g.box('earth', -hx + 0.2, 0.12, -hz + 0.2, hx - 0.2, 0.15, hz - 0.2, { only: 'Y', color: [0.8, 0.75, 0.7] }); g.pop();
  }
}
// satellite dish of diameter D at plan point p on a pedestal of height ph, facing compass azimuth az (degrees, our convention) at el
function dish(g, lod, x, y, z, D, az, el, ph) {
  if (lod && D < 4) return;
  const r = D / 2, col = C.flagW;
  g.cyl(PAINT, x, z, y - 0.3, y + ph, D > 4 ? 0.5 : 0.12, D > 4 ? 0.4 : 0.1, { seg: lod ? 4 : 8, color: D > 4 ? C.panel : C.galv });
  g.push(M.mul(M.translate(x, y + ph + r * 0.4, z), M.mul(M.rotY(Math.PI / 2 - az * RAD), M.rotX(-(Math.PI / 2 - el * RAD)))));     // local +y = boresight
  const prof = []; for (let k = 0; k <= (lod ? 2 : 4); k++) { const t = k / (lod ? 2 : 4), rr = Math.max(0.02, t * r); prof.push([rr, rr * rr / (4 * 0.4 * D)]); }
  g.lathe(PAINT, 0, 0, prof.slice().reverse().map(([a, b]) => [a, b - 0.02]), { seg: lod ? 8 : 16, color: shade(col, 0.85) });
  g.lathe(PAINT, 0, 0, prof, { seg: lod ? 8 : 16, color: col });
  if (!lod) { for (let k = 0; k < 3; k++) { const a = k * 2.094; tube(g, [Math.cos(a) * r * 0.9, r * r / (4 * 0.4 * D) * 0.8, Math.sin(a) * r * 0.9], [0, D * 0.4, 0], 0.015 * D, C.galv, 3); } g.cyl(PAINT, 0, 0, D * 0.4 - 0.05, D * 0.4 + 0.12, 0.05 * D, 0.04 * D, { seg: 6, caps: 't', color: C.grey }); }
  g.pop();
}
function buildDishes(g, lod) {
  if (lod === 2) return;
  const R = RNG(4111), aim = () => [R.range(40, 140), R.range(30, 45)];
  for (const [x, z, D] of SITE.dishes) { const [a, e] = aim(); dish(g, lod, x, ground(x, z), z, D, a, e, D > 4 ? 1.2 : 0.4); }
  const dd = SITE.dishDeck, [x0, z0, x1, z1] = dd.r, dy = Math.max(ground(x0, z0), ground(x1, z1), ground(x0, z1), ground(x1, z0)) + dd.h;
  g.box(GRATE, x0, dy - 0.1, z0, x1, dy, z1, { color: C.tread });
  if (!lod) { for (const x of [x0 + 0.3, (x0 + x1) / 2, x1 - 0.3]) for (const z of [z0 + 0.3, (z0 + z1) / 2, z1 - 0.3]) tube(g, [x, ground(x, z) - 0.2, z], [x, dy - 0.1, z], 0.1, C.galv, 4);
    rail(g, [[x0 + 0.03, dy, z0 + 0.03], [x1 - 0.03, dy, z0 + 0.03], [x1 - 0.03, dy, z1 - 0.03], [x0 + 0.03, dy, z1 - 0.03], [x0 + 0.03, dy, z0 + 1.2]], { color: C.galv }); ladder(g, x0 - 0.15, z0 + 0.6, 0, ground(x0, z0), dy, { color: C.galv, cage: false }); }
  for (let k = 0; k < dd.n; k++) { const [a, e] = aim(); dish(g, lod, lerp(x0 + 1.3, x1 - 1.3, (k % 2)), dy, lerp(z0 + 1.5, z1 - 1.5, Math.floor(k / 2) / 4), 2.4, a, e, 0.3); }
  const dyd = SITE.dishYard, [a0, b0, a1, b1] = dyd.r;
  for (let k = 0; k < dyd.n; k++) { const x = lerp(a0 + 2, a1 - 2, (k % 3) / 2), z = lerp(b0 + 2.5, b1 - 6, Math.floor(k / 3) / 2), [a, e] = aim(); dish(g, lod, x, ground(x, z), z, k < 2 ? 3.5 : 2.6, a, e, 0.5); }
  for (const s of [0, 1]) placeBox(g, lod, a0 + 1 + s * 6, b1 - 4, a0 + 4 + s * 6, b1 - 1, 2.5, [{ side: 'n', u: 1.5, w: 0.9, h: 2.0, type: 'steel' }], { roof: 'roof_metal', roofColor: hex(0xa04a3a) });
}
// flags, globe lamps, billboard (no lettering), solar array
function buildFurniture(g, lod) {
  if (lod === 2) return;
  for (const [x, z, h] of SITE.flags) {
    const y = ground(x, z) + (x < 115 ? PAVY : 0); g.cyl(PAINT, x, z, y, y + h, 0.12, 0.05, { seg: lod ? 5 : 8, color: C.flagW });
    if (lod) continue; const fz = [[0, 0.48, C.green], [0.48, 0.51, C.red], [0.51, 0.99, C.flagW], [0.99, 1.02, C.red], [1.02, 1.5, C.blue]];
    for (const [a, b, c] of fz) sheet(g, 'tvtower_cloth', 8, 1, (i, j) => { const u = i / 8 * 3; return [x + 0.06 + u, y + h - 1.6 + (j ? b : a) - u * 0.03, z + Math.sin(u * 2) * 0.12 * u / 3]; }, { color: c });
  }
  if (!lod) {
    const lamps = []; for (let z = -86; z <= -44; z += 12) lamps.push([127, z]); for (let x = 134; x <= 154; x += 12) for (const s of [-1, 1]) lamps.push([x, SITE.drive.z + s * 4.6]);
    const part = getPart('street_lamp_globes', 1); for (const [x, z] of lamps.slice(0, SITE.lamps)) { g.push(M.translate(x, ground(x, z), z)); g.add(part); g.pop(); }
  }
  { const { a, b, h } = SITE.billboard, y = Math.min(gy(a), gy(b)), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    g.push(M.mul(M.translate(a[0], y, a[1]), M.rotY(-Math.atan2(b[1] - a[1], b[0] - a[0])))); g.box(PAINT, 0, -0.3, -0.2, L, h, 0.2, { color: hex(0x3f6b2e), skip: 'y' }); if (!lod) g.box(PAINT, -0.05, h, -0.25, L + 0.05, h + 0.12, 0.25, { color: C.panel }); g.pop(); }
  const sr = SITE.solar.r, rows = SITE.solar.rows, dz = (sr[3] - sr[1]) / rows;
  for (let i = 0; i < rows; i++) {
    const z = sr[1] + (i + 0.5) * dz, yA = ground(sr[0], z), yB = ground(sr[2], z), d = 2.0, lo = 0.4, hi = lo + d * Math.sin(30 * RAD), zf = z + d * Math.cos(30 * RAD) / 2, zb = z - d * Math.cos(30 * RAD) / 2;
    g.quad('glass', [sr[0], yA + lo, zf], [sr[2], yB + lo, zf], [sr[2], yB + hi, zb], [sr[0], yA + hi, zb], { color: [0.35, 0.45, 0.8] });
    if (!lod) { g.quad(PAINT, [sr[2], yB + lo - 0.03, zf], [sr[0], yA + lo - 0.03, zf], [sr[0], yA + hi - 0.03, zb], [sr[2], yB + hi - 0.03, zb], { color: C.galv }); for (let x = sr[0] + 1; x < sr[2]; x += 3.4) { const y = lerp(yA, yB, (x - sr[0]) / (sr[2] - sr[0])); tube(g, [x, y - 0.2, zf - 0.2], [x, y + lo, zf - 0.2], 0.04, C.galv, 3); tube(g, [x, y - 0.2, zb + 0.2], [x, y + hi - 0.1, zb + 0.2], 0.04, C.galv, 3); } }
  }
}

// ------------------------------------------------------------------------------------------------------------------------------
// Furniture (loot containers for the game; drawn by the part tvtower_furniture for viewing and export)
// ------------------------------------------------------------------------------------------------------------------------------
const FURN = (() => {
  const out = [], add = (part, x, y, z, yaw) => out.push({ id: 'tvf' + out.length, part, p: [r3(x), r3(y), r3(z)], yaw: r3(yaw) });
  const ring = (part, y, r, azs, face) => { for (const a of azs) { const p = pol(r, a); add(part, p[0], y, p[2], face === 'in' ? Math.atan2(-Math.cos(a * RAD), -Math.sin(a * RAD)) : Math.atan2(Math.cos(a * RAD), Math.sin(a * RAD))); } };
  const step = (a0, a1, d) => { const o = []; for (let a = a0; a <= a1 + 1e-6; a += d) o.push(a); return o; };
  // lower pod: observation ring, the two restaurant halls, the technical floor, the drum room
  ring('furn_vitrine', 100, 6.0, [-10, 65, 155, 232], 'out'); ring('furn_sofa', 100, 10.2, [45, 88, 135, 178, 215], 'in');
  ring('furn_table_set', 105, 9.7, step(-15, 230, 22.5), 'in'); ring('furn_sofa', 105, 6.3, [50, 160], 'out');
  ring('furn_table_set', 110, 9.7, step(-8, 232, 20), 'in'); ring('furn_counter', 110, 6.2, [60, 150], 'out');
  ring('furn_rack', 115, 9.8, [0, 40, 80, 130, 170, 215], 'in'); ring('furn_workbench', 115, 6.4, [60], 'out'); ring('furn_shelf', 115, 10.3, [-18, 232], 'in');
  ring('furn_rack', 120, 8.4, [10, 140, 200], 'in'); ring('furn_cabinet', 120, 8.6, [60, 100], 'in');
  // upper pod: radio-relay racks (212), meteorological station desks and racks (216.5)
  ring('furn_rack', 212, 9.9, step(0, 240, 30), 'in'); ring('furn_desk', 216.5, 9.6, [10, 50, 90], 'in'); ring('furn_rack', 216.5, 9.9, [140, 180, 220], 'in'); ring('furn_shelf', 216.5, 10.2, [-20], 'in');
  // base: glass cases with old radios round the foyer, benches by the mosaic, racks in the halls, the control room upstairs
  ring('furn_vitrine', 0.02, 14.9, [10, 50, 120, 190, 242, 280], 'in'); ring('furn_sofa', 0.02, 8.9, [30, 140, 210, 300], 'out');
  const clear = (x, z) => { const [a, b, c, d] = BI.opening, [e, f, gq, h] = BI.hatch; return !(x > a - 2.5 && x < c + 2.5 && z > b - 2.5 && z < d + 2.5) && !(x > e - 2 && x < gq + 2 && z > f - 2 && z < h + 2); };
  for (const [az0, y] of [[82, 0.02], [162, 0.02], [240, 0.02], [-20, 0.02], [82, BI.upY], [162, BI.upY], [240, BI.upY], [-20, BI.upY]]) for (const r of [22, 27, 32]) for (const k of [-1, 0, 1]) {
    const a = az0 + k * (y > 1 ? 7 : 6), p = pol(r, a); if (baseRay(a) < r + 2 || !clear(p[0], p[2])) continue;
    const part = y > 1 && az0 === 162 && r === 22 ? 'furn_desk' : 'furn_rack'; add(part, p[0], y, p[2], Math.atan2(Math.cos(a * RAD), Math.sin(a * RAD)) + Math.PI / 2);
  }
  // pavilion: reception desk, ticket office, sofas, glass cases
  const pv = (r, a, part, y, yawOff = 0) => { const p = pav(r, a); add(part, p[0], y, p[1], Math.atan2(Math.cos(a * RAD), Math.sin(a * RAD)) + Math.PI + yawOff); };
  const FY = pavPlazaY() + PAVY;
  pv(48.5, 180, 'furn_counter', FY); pv(50.5, 197, 'furn_counter', FY); pv(50.5, 199.5, 'furn_counter', FY);
  for (const a of [168, 172]) pv(46.5, a, 'furn_sofa', FY); for (const a of [160, 165, 195, 201]) pv(58.6, a, 'furn_vitrine', FY);
  // booths: a desk each
  for (const b of SITE.booths) { const y = gy(b.at) + 0.15, R = b.yaw * RAD, o = [b.size[0] * 0.15, b.size[1] * 0.12], c = [b.at[0] + Math.cos(R) * o[0], b.at[1] - Math.sin(R) * o[0]]; add('furn_desk', c[0], y, c[1], -R + Math.PI); }
  return out;
})();
function buildFurn(g, lod) { if (lod) return; for (const f of FURN) { g.push(M.mul(M.translate(...f.p), M.rotY(f.yaw))); g.add(getPart(f.part, 0)); g.pop(); } }

// ------------------------------------------------------------------------------------------------------------------------------
// Parts
// ------------------------------------------------------------------------------------------------------------------------------
const T = { kind: 'merge', lods: 3, player: false, size: [110, 375, 110] }, TS = { kind: 'merge', lods: 3, player: false, size: [300, 20, 240] };
const TOWER_BUILDERS = [['base', buildBase], ['legs', buildLegs], ['rosette', buildRosette], ['pod_lower', buildPodLower], ['lattice', buildLattice], ['stair', buildStair], ['booms', buildBooms], ['pod_upper', buildPodUpper], ['mast', buildMast], ['lights', buildLights]];
const SITE_BUILDERS = [['fence', buildFence], ['gates', buildGates], ['pavilion', buildPavilion], ['gallery', buildGallery], ['service', buildService], ['ground', buildGround], ['dishes', buildDishes], ['furniture', buildFurniture]];
for (const [n, f] of TOWER_BUILDERS) def('tvtower_' + n, T, (g, lod) => f(g, lod));
for (const [n, f] of SITE_BUILDERS) def('tvtower_site_' + n, TS, (g, lod) => f(g, lod));
def('tvtower_furn', { kind: 'merge', lods: 1, player: false, size: [120, 220, 120] }, buildFurn);
def('tvtower_all', T, (g, lod) => { for (const [, f] of TOWER_BUILDERS) f(g, lod); });                            // the tower alone (viewing)
def('tvtower_site', TS, (g, lod) => { for (const [, f] of SITE_BUILDERS) f(g, lod); });                           // the grounds alone (viewing)
def('tvtower_complete', { ...T, size: [300, 375, 240] }, (g, lod) => drawTower(g, lod));                       // everything as placed in the world
// everything the world draws for the landmark at one detail level (lod 0 adds the furniture)
// furn: draw the furniture into the mesh (viewing / export); the world draws it as instanced, lootable furniture instead
function drawTower(g, lod, furn = true) { for (const [, f] of TOWER_BUILDERS) f(g, lod); for (const [, f] of SITE_BUILDERS) f(g, lod); if (!lod && furn) buildFurn(g, 0); }

// ------------------------------------------------------------------------------------------------------------------------------
// Route additions that need the interior / site tables (decks and links of the base, the pavilion, the gallery, small buildings)
// ------------------------------------------------------------------------------------------------------------------------------
(function extendRoute() {
  const { decks, links } = ROUTE, deck = (id, y, shape, extra = {}) => decks.push({ id, y: r3(y), ...shape, ...extra }), link = (type, from, to, width, extra = {}) => links.push({ type, from: from.map(r3), to: to.map(r3), width, ...extra });
  const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map((p) => p.map(r3));
  deck('base_floor', 0.02, { poly: K.basePoly, holes: [{ circle: K.coreR }] }, { note: 'ground storey: foyer ring, lift lobby inside the mosaic drum, four halls' });
  deck('base_upper', BI.upY, { poly: K.basePoly, holes: [{ circle: K.coreR }, { rect: BI.opening }] }, { note: 'technical storey' });
  const S = BI.stair; link('stair', [S.x, 0.02, S.z], [S.x + S.len, BI.upY, S.z], S.w, { id: 'base_stair', risers: S.n, rise: r3(S.rise), going: S.going });
  const [hx0, hz0, hx1, hz1] = BI.hatch; link('ladder', [(hx0 + hx1) / 2, BI.upY, hz0 + 0.45], [(hx0 + hx1) / 2, K.roofY, hz0 + 0.45], 0.5, { id: 'base_roof_hatch', cage: false, hatch: BI.hatch });
  for (const d of BASE_DOORS) { const e = BASE_EDGES[d[0]], [x, z, yaw, w] = doorRecord(e, d[1], d[2]); link('door', [x + e.n[0] * 0.6, 0, z + e.n[1] * 0.6], [x - e.n[0] * 0.6, 0.02, z - e.n[1] * 0.6], w, { id: `base_door_${d[0]}_${d[1]}`, height: d[3], kind: d[4], yaw }); }
  // pavilion and gallery
  const FY = pavPlazaY() + PAVY, crescent = [], n = 12;
  for (let i = 0; i <= n; i++) crescent.push(pav(PAV.r0, lerp(PAV.a0, PAV.a1, i / n))); for (let i = n; i >= 0; i--) crescent.push(pav(PAV.r1 - 0.3, lerp(PAV.a0, PAV.a1, i / n)));
  deck('pavilion_floor', FY, { poly: crescent }, { note: 'entrance hall and wings (upper storeys closed off)' });
  const pod = []; for (let i = 0; i <= n; i++) pod.push(pav(PAV.r0 - 6, lerp(PAV.a0, PAV.a1, i / n))); for (let i = n; i >= 0; i--) pod.push(pav(PAV.r0, lerp(PAV.a0, PAV.a1, i / n)));
  deck('pavilion_podium', FY, { poly: pod });
  link('stair', [...[pav(PAV.r0 - 7.75, 180)].map(([x, z]) => [x, pavPlazaY(), z])[0]], [...[pav(PAV.r0 - 6, 180)].map(([x, z]) => [x, FY, z])[0]], 2.4, { id: 'podium_steps', risers: 5, rise: r3(PAVY / 5), going: 0.35 });
  link('door', [...[pav(PAV.r0 - 2.6, 180)].map(([x, z]) => [x, FY, z])[0]], [...[pav(PAV.r0 - 1.4, 180)].map(([x, z]) => [x, FY, z])[0]], 2.0, { id: 'pavilion_door', height: 2.4 });
  link('door', [...[pav(PAV.r1 - 0.8, 180)].map(([x, z]) => [x, FY, z])[0]], [...[pav(PAV.r1 + 0.6, 180)].map(([x, z]) => [x, FY, z])[0]], 2.0, { id: 'pavilion_back_door', height: 2.4 });
  const G = SITE.gallery; for (let i = 0; i < G.length - 1; i++) { const a = G[i], b = G[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v = [-u[1] * (GAL.w / 2 - 0.15), u[0] * (GAL.w / 2 - 0.15)], e0 = i ? GAL.w / 2 : 0, e1 = i === G.length - 2 ? 0 : GAL.w / 2;
    const A = [a[0] - u[0] * e0, a[1] - u[1] * e0], B = [b[0] + u[0] * e1, b[1] + u[1] * e1]; deck(`gallery_${i}`, 0.05, { poly: [[A[0] + v[0], A[1] + v[1]], [B[0] + v[0], B[1] + v[1]], [B[0] - v[0], B[1] - v[1]], [A[0] - v[0], A[1] - v[1]]].map((p) => p.map(r3)) }); }
  { const a = G[G.length - 2], b = G[G.length - 1], k = Math.ceil(FY / 0.18), L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; link('stair', [b[0] - u[0] * k * 0.3, 0.05, b[1] - u[1] * k * 0.3], [b[0], FY, b[1]], 2.8, { id: 'gallery_steps', risers: k, rise: r3((FY - 0.05) / k), going: 0.3 }); }
  // small buildings: floors (doors are in TOWER.buildings)
  for (const b of SITE.boxes) { const [x0, z0, x1, z1] = b.r, y = Math.max(gy([x0, z0]), gy([x1, z0]), gy([x0, z1]), gy([x1, z1])) + 0.15; deck(`box_${b.id}`, y, { poly: rect(x0 + 0.25, z0 + 0.25, x1 - 0.25, z1 - 0.25) }); }
})();

// ------------------------------------------------------------------------------------------------------------------------------
// TOWER: what the game trusts for walking, climbing, collision, loot and the map (tower frame; see the header)
// ------------------------------------------------------------------------------------------------------------------------------
// where the frame sits in the world: the axis (NOTES 0) and the map record that carries the landmark (world/tiles/1_-15.json, b[0])
const ANCHOR = { world: [420.6, -3812.1], latlon: [41.345636, 69.28473], tile: [1, -15], rec: { x: 157.6, z: 19.4, a: 2.196, nx: 67, nz: 55 } };
function boxRecord(id, x0, z0, x1, z1, h, doorSide, kind) { const y = Math.max(gy([x0, z0]), gy([x1, z0]), gy([x0, z1]), gy([x1, z1])) + 0.1, mid = { s: [(x0 + x1) / 2, z1, 0], n: [(x0 + x1) / 2, z0, Math.PI], e: [x1, (z0 + z1) / 2, Math.PI / 2], w: [x0, (z0 + z1) / 2, -Math.PI / 2] }[doorSide];
  return { id, kind, poly: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map((p) => p.map(r3)), y0: r3(y), h, doors: [[r3(mid[0]), r3(mid[1]), r3(mid[2]), 1.0]] }; }
export const TOWER = {
  anchor: ANCHOR,
  parts: [...TOWER_BUILDERS.map(([n]) => 'tvtower_' + n), ...SITE_BUILDERS.map(([n]) => 'tvtower_site_' + n)],
  decks: ROUTE.decks,
  links: ROUTE.links,
  fence: FENCE.map(({ id, line, height, kind }) => ({ id, line, height, kind, ground: line.map((p) => r3(gy(p))) })),
  gates: SITE.gates.map(({ at, yaw, width, kind, id, leaf }) => ({ id, at, yaw, width, kind, leaf, y: r3(gy(at)) })),
  buildings: [
    { id: 'base', kind: 'tower_base', poly: K.basePoly, y0: 0, h: r3(K.roofY + K.parapet), levels: [0, BI.upY], doors: BASE_DOORS.map((d) => [...doorRecord(BASE_EDGES[d[0]], d[1], d[2]), d[4]]) },
    { id: 'pavilion', kind: 'pavilion', poly: [...Array.from({ length: 13 }, (_, i) => pav(PAV.r0, lerp(PAV.a0, PAV.a1, i / 12))), ...Array.from({ length: 13 }, (_, i) => pav(PAV.r1, lerp(PAV.a1, PAV.a0, i / 12)))], y0: r3(pavPlazaY() + PAVY), h: PAV.h, doors: [[...pav(PAV.r0 - 2, 180), 0, 2.0], [...pav(PAV.r1, 180), Math.PI, 2.0]] },
    ...SITE.boxes.map((b) => boxRecord(b.id, ...b.r, b.h, { S: 's', N: 'n', E: 'e', W: 'w' }[b.door], 'service')),
    ...SITE.booths.map((b) => boxRecord(b.id, b.at[0] - b.size[0] / 2, b.at[1] - b.size[1] / 2, b.at[0] + b.size[0] / 2, b.at[1] + b.size[1] / 2, b.size[2], 's', 'booth')),
  ],
  lights: LIGHTS,
  furniture: FURN,
  safeRooms: [
    { id: 'drum_room_120', deck: 'drum_room_120', note: 'two doors only (stair well, terrace); 120 m up, every way in is a narrow stair' },
    { id: 'pod_115', deck: 'pod_115', note: 'technical floor: no glazing to the public halls, plant and stores' },
    { id: 'upper_212', deck: 'upper_212', note: 'reached only through the bowl stair and a trapdoor that can be weighted shut' },
    { id: 'base_upper', deck: 'base_upper', note: 'technical storey of the base: steel doors, ribbon windows above head height, one inside stair and a roof hatch' },
  ],
  physics: null,                        // filled below: towerPhysics()
};
export { ROUTE };

// ------------------------------------------------------------------------------------------------------------------------------
// Physics in the game's format (tilebuild.js phys): floors [cx, cz, ux, uz, hx, hz, y], ramps [cx, cz, ux, uz, hx, hz, ymid, gx, gz],
// segs [x0, z0, x1, z1, y0, y1, kind] (0 wall, 2 window, 6 rail / low wall), tower frame
// ------------------------------------------------------------------------------------------------------------------------------
function towerPhysics() {
  const floors = [], ramps = [], segs = [], F = (cx, cz, ux, uz, hx, hz, y) => floors.push(r3(cx), r3(cz), r3(ux), r3(uz), r3(hx), r3(hz), r3(y));
  const seg = (a, b, y0, y1, kind) => segs.push(r3(a[0]), r3(a[1]), r3(b[0]), r3(b[1]), r3(y0), r3(y1), kind);
  const strips = (poly, y, holes = [], st = 0.75) => {            // polygon -> axis-aligned strips (scanline), minus holes
    const zs = poly.map((p) => p[1]);
    for (let z = Math.min(...zs); z < Math.max(...zs) - 1e-6; z += st) {
      const zm = z + st / 2, xs = []; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > zm) !== (zj > zm)) xs.push(xi + (zm - zi) * (xj - xi) / (zj - zi)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) { let iv = [[xs[k], xs[k + 1]]];
        for (const h of holes) { const hr = h.rect || (h.circle ? [-h.circle, -h.circle, h.circle, h.circle] : null); if (hr && zm > hr[1] && zm < hr[3]) iv = iv.flatMap(([a, b]) => [[a, Math.min(b, hr[0])], [Math.max(a, hr[2]), b]].filter(([p, q]) => q - p > 0.05)); }
        for (const [a, b] of iv) F((a + b) / 2, zm, 1, 0, (b - a) / 2, st / 2, y); }
    }
  };
  const ringF = (r0, r1, a0, a1, y, step = 10) => { const n = Math.max(1, Math.ceil((a1 - a0) / step)); for (let i = 0; i < n; i++) { const a = lerp(a0, a1, (i + 0.5) / n), da = (a1 - a0) / n, rm = (r0 + r1) / 2, c = pol(rm, a); F(c[0], c[2], -Math.sin(a * RAD), Math.cos(a * RAD), r1 * Math.sin(da / 2 * RAD) + 0.02, (r1 - r0) / 2, y); } };
  // curved flights arriving at a ring deck leave an opening in it (else the deck would cover the flight and nobody could walk down)
  const wells = (d) => ROUTE.links.filter((l) => l.type === 'stair' && l.arc && Math.abs(l.to[1] - d.y) < 0.05).map((l) => {
    const [rr, a0, a1] = l.arc, w = l.width / 2 + 0.15; return { r0: rr - w, r1: rr + w, a0: Math.min(a0, a1) - 2, a1: Math.max(a0, a1) + 2 }; });
  const ringW = (r0, r1, y, step, W) => {
    if (!W.length) { ringF(r0, r1, 0, 360, y, step); return; }
    const [w] = W, ri = Math.max(r0, w.r0), ro = Math.min(r1, w.r1);
    if (ri >= ro) { ringF(r0, r1, 0, 360, y, step); return; }
    if (ri > r0) ringF(r0, ri, 0, 360, y, step); if (ro < r1) ringF(ro, r1, 0, 360, y, step);
    const a0 = ((w.a0 % 360) + 360) % 360, span = w.a1 - w.a0; ringF(ri, ro, a0 + span, a0 + 360, y, step);   // the band, minus the well
  };
  for (const d of ROUTE.decks) {
    if (d.id === 'ground') continue;
    if (d.ring) { const [r0, r1] = d.ring; if (r0 < 0.01) { const s = r1 * 0.7071; F(0, 0, 1, 0, s, s, d.y); ringW(s, r1, d.y, 15, wells(d)); } else ringW(r0, r1, d.y, r1 > 8 ? 6 : 12, wells(d)); }
    else strips(d.poly, d.y, d.holes || [], d.poly.length > 8 || Math.abs(d.poly[0][0]) > 20 ? 1.0 : 0.3);
  }
  // stairs as straight ramps (curved flights in chords of about four treads)
  const ramp = (a, b, w) => { const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz), u = [dx / L, dz / L], k = (b[1] - a[1]) / L; ramps.push(r3((a[0] + b[0]) / 2), r3((a[2] + b[2]) / 2), r3(u[0]), r3(u[1]), r3(L / 2), r3(w / 2), r3((a[1] + b[1]) / 2), r3(u[0] * k), r3(u[1] * k)); };
  for (const l of ROUTE.links) if (l.type === 'stair') {
    if (!l.arc) { ramp(l.from, l.to, l.width); continue; }
    const [r, a0, a1] = l.arc, n = Math.max(1, Math.round(Math.abs(a1 - a0) / (4 * ST.step)));
    for (let i = 0; i < n; i++) { const p = lerp(a0, a1, i / n), q = lerp(a0, a1, (i + 1) / n), ya = lerp(l.from[1], l.to[1], i / n), yb = lerp(l.from[1], l.to[1], (i + 1) / n); ramp(pol(r, p, ya), pol(r, q, yb), l.width); }
  }
  // walls, glazing, rails
  const ring = (r, y0, y1, kind, gaps = [], n = 36, a0 = 0, a1 = 360) => { for (let i = 0; i < n; i++) { const p = lerp(a0, a1, i / n), q = lerp(a0, a1, (i + 1) / n), m = (p + q) / 2; let ys = [[y0, y1]];
    for (const gp of gaps) if (angIn(m, gp[0], gp[1])) ys = ys.flatMap(([a, b]) => [[a, Math.min(b, gp[2])], [Math.max(a, gp[3]), b]].filter(([s, t]) => t - s > 0.05));
    const A = pol(r, p), B = pol(r, q); for (const [s, t] of ys) seg([A[0], A[2]], [B[0], B[2]], s, t, kind); } };
  const angIn = (a, a0, a1) => { const d = (x) => ((x % 360) + 360) % 360; return d(a - a0) <= d(a1 - a0); };
  // the base: outer walls with door gaps, foyer wall, mosaic drum, partitions, core, stair-opening rails
  BASE_EDGES.forEach((e, ei) => { let u = 0; const ds = BASE_DOORS.filter((d) => d[0] === ei).map((d) => [d[1] - d[2] / 2, d[1] + d[2] / 2]).sort((p, q) => p[0] - q[0]); const P = (t) => [lerp(e.a[0], e.b[0], t / e.L), lerp(e.a[1], e.b[1], t / e.L)];
    for (const [a, b] of [...ds, [e.L, e.L]]) { if (a > u) seg(P(u), P(a), -0.5, K.roofY + K.parapet, 0); u = b; } for (const [a, b] of ds) seg(P(a), P(b), 2.6, K.roofY + K.parapet, 0); });
  ring(BI.foyerR, 0, BI.upY, 0, BI.foyerOps.map((a) => { const da = 1.4 / BI.foyerR / RAD; return [a - da, a + da, 0, 3.0]; }), 48);
  ring(BI.drumR, 0, BI.upY, 0, BI.lobbyOps.map((a) => [a - 9, a + 9, 0, 3.2]), 32);
  ring(K.coreR, 0, K.roofY, 0, [], 24);
  for (const a of BI.parts) { const r1 = baseRay(a), p = pol(BI.foyerR + 0.1, a), q = pol(r1, a), L = r1 - BI.foyerR - 0.1, P = (t) => [lerp(p[0], q[0], t / L), lerp(p[2], q[2], t / L)]; seg(P(0), P(5.5), 0, BI.upY, 0); seg(P(6.5), P(L), 0, BI.upY, 0); }
  { const [x0, z0, x1, z1] = BI.opening, Y = BI.upY; seg([x1, z0], [x0, z0], Y, Y + 1.1, 6); seg([x0, z0], [x0, z1], Y, Y + 1.1, 6); seg([x0, z1], [x1 - 1.3, z1], Y, Y + 1.1, 6); }
  // roof parapet (gap at the steel stair), disc edge rail-height step is walkable (steps)
  // pods: glazing, parapets, drums, stair wells; the lattice ring beside the open stair (gaps at the gates and boom doors)
  ring(K.obsR - 0.1, 100, 103, 2, [], 48); ring(K.bodyR - 0.1, 103, 120, 2, [], 48);
  ring(K.parapetR, K.terraceY, K.terraceY + 1.2, 6, [], 48);
  ring(DRUM1_AP, K.terraceY, K.terrace2Y, 0, [[ST.bayB + 4, ST.bayB + 360 / K.drum1N - 4, K.terraceY, K.terraceY + 2.1]], K.drum1N, ST.bayB + 360 / K.drum1N / 2, ST.bayB + 360 / K.drum1N / 2 + 360);
  ring(DRUM1_AP - 0.15, K.terrace2Y, K.terrace2Y + 1.1, 6, [[F4AZ - 4, F4AZ + 4, K.terrace2Y, K.terrace2Y + 1.1]], 28);
  ring(K.drum2R - 0.05, K.drum2Top, K.drum2Top + 1.1, 6, [[SHIP.az - 6, SHIP.az + 6, K.drum2Top, K.drum2Top + 1.1]], 24);
  const dA = Math.asin(ST.doorW / 2 / K.wellR) / RAD, wellDoors = (ys) => ys.map((y) => [ST.bayB - dA, ST.bayB + dA, y, y + ST.doorH]);
  for (const [y0, y1, ys] of [[K.podBase, K.wellTop, [...K.floors, K.terraceY]], [K.upFloors[0], K.deckY, K.upFloors]]) {
    ring(K.wellR + 0.07, y0, y1, 0, wellDoors(ys), 12, ST.A[0], ST.B[1]);
    for (const a of [ST.A[0], ST.B[1]]) { const p = pol(K.coreR, a), q = pol(K.wellR, a); seg([p[0], p[2]], [q[0], q[2]], y0, y1, 0); }
  }
  const latGaps = [[ST.bayB - 6, ST.bayB + 6, K.discY, K.discY + 2.1], [ST.bayA - 6, ST.bayA + 6, K.drum2Top, K.drum2Top + 2.1], ...K.boomY.flatMap((y) => K.boomAz.map((az) => [az - 6, az + 6, y, y + 2.1]))];
  ring(ST.r1 + 0.05, K.discY, K.podBase, 6, latGaps, 36); ring(ST.r1 + 0.05, K.drum2Top, K.latTop, 6, latGaps, 36);
  ring(K.coreR, K.discY, K.deckY, 0, [], 24);
  // booms: platform rails; upper pod: glazing of tier 1, the deck rail; mast: tube walls with door gaps, collar and balcony rails
  for (const y of K.boomY) for (const az of K.boomAz) { const [p0, p1, w] = K.boomPlat, t = [-Math.sin(az * RAD), Math.cos(az * RAD)], A = (r, s) => { const p = pol(r, az); return [p[0] + t[0] * s, p[2] + t[1] * s]; }; seg(A(p0, -w / 2), A(p1, -w / 2), y, y + 1.1, 6); seg(A(p1, -w / 2), A(p1, w / 2), y, y + 1.1, 6); seg(A(p1, w / 2), A(p0, w / 2), y, y + 1.1, 6); }
  ring(K.up1R - 0.6, K.upY[0], K.upY[1], 2, [], 48); ring(K.deckR, K.deckY, K.deckY + 1.1, 6, [], 48);
  const md = MAST.doorAz, mdA = (r) => MAST.doorW / 2 / r / RAD;
  MAST.sec.slice(0, 3).forEach(([y0, y1, r], i) => ring(r, y0, y1, 0, [[0, md[0], K.deckY], [1, md[1], 264], [2, md[1], 293], [2, md[2], MAST.rest3[4]]].filter((d) => d[0] === i).map(([, az, y]) => [az - mdA(r), az + mdA(r), y, y + MAST.doorH]), 16));
  MAST.collarY.forEach((y, i) => ring(MAST.collarR[i] - 0.03, y, y + 1.1, 6, [], 16));
  return { floors, ramps, segs };
}
TOWER.physics = towerPhysics();

// ------------------------------------------------------------------------------------------------------------------------------
// Placement in the world: the landmark's map record (struct INDUSTRIAL, kind FOOD, 2 levels, 67 x 55 cells) is answered by this
// generator. Its use filter matches that record alone in the frozen map (checked against every tile), so no other building's choice
// of generator changes. The blueprint has no grid levels of its own; bp.draw puts the tower frame onto the record's frame.
// ------------------------------------------------------------------------------------------------------------------------------
export function towerToRecord() {             // matrix: tower frame -> the blueprint frame of the map record
  const { rec, world, tile } = ANCHOR, ax = world[0] - tile[0] * 256 - rec.x, az = world[1] - tile[1] * 256 - rec.z;
  return M.mul(M.translate(rec.nx * CELL / 2, 0, rec.nz * CELL / 2), M.mul(M.rotY(rec.a), M.translate(ax, 0, az)));
}
defGenerator('tvtower', {
  use: { struct: ['INDUSTRIAL'], kinds: ['FOOD'], levels: [2, 2], area: [4950, 5130], depth: [81, 84], weight: 1e9 },   // always first for this record
  gen(spec) {
    const { rec } = ANCHOR; if (spec.landmark !== 'tv_tower' || spec.nx !== rec.nx || spec.nz !== rec.nz) return null;
    const bp = newBlueprint(spec.nx, spec.nz, 'plaster_cream', 1, 3.0); bp.seed = spec.seed; bp.basementTried = true; bp.roof = { type: 'none' }; bp.landmark = 'tv_tower';
    bp.draw = (g, lod) => { g.push(towerToRecord()); drawTower(g, lod, false); g.pop(); };
    bp.towerPhysics = TOWER.physics; bp.towerMatrix = towerToRecord();     // for the physics hook (see design/wip/tvtower/NOTES.md)
    bp.tower = TOWER;                                                          // links (ladders, lifts), furniture, lights, site buildings
    return bp;
  },
});
