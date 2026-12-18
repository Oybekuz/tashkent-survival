// Tile builder: decoded tile data -> render geometry. Pure functions (no DOM, no three.js) so they run in a web worker and under Node.
import { Earcut } from '../../vendor/earcut.js';
const earcut = (flat, holes, dim) => Earcut.triangulate(flat, holes, dim);
import { getPart, FAMILIES, loadAll, GENERATORS, pickGenerator, assemble, CELL as GCELL } from '../kit/load.js';
import { roomLights, blueprintPhysics, levelRooms, allLevels, rects, CELL as GC } from '../kit/grid.js';
import { maybeBasement } from '../kit/grid_base.js';
import { ensureDoorPart } from '../kit/doors.js';
import { districtAt } from './power.js';
// family files load one by one, so a broken one does not take the world down; wait for this before building kit geometry
let buildMetro = null;          // metro (fam_metro.js), loaded with the kit so a broken file cannot take the world down
import { apronTile } from './apron.js';
import { campTile } from './camps.js';
export const kitReady = loadAll((m) => console.warn(m)).then(async (f) => { try { buildMetro = (await import('../kit/fam_metro.js')).buildMetro; } catch (e) { console.warn('metro: ' + e); } return f; });
import { expand } from '../kit/expand.js';
import { treePart, furnPart } from './instmap.js';
import { plotTreeSpots } from '../kit/fam_house.js';
import { G, M, RNG, hex } from '../kit/geo.js';
import { mentryTile } from '../kit/fam_metroentry.js';
import { monumentTile } from '../kit/fam_statue.js';
import { buildRoadTunnels, roadTunnelBelow } from '../kit/fam_roadtunnel.js';

export const SINK = 0.7;
export const TILE = 256, CELL = 2, NS = 129, NA = 131;          // metres, metres per sample, samples across a tile, samples incl. apron
export const COVER = { earth: 0, grass: 1, wood: 2, field: 3, street: 4, waterbed: 5, pad: 6, paved: 7, pitch: 8, bank: 9, sand: 10, yard: 11 };
// cover class -> weights of the four terrain layers [packed earth, dry grass, leaf litter, cracked dry ground]
const SPLAT = [
  [0.62, 0.18, 0.08, 0.12], [0, 1, 0, 0], [0.15, 0.1, 0.75, 0], [0.2, 0.55, 0, 0.25], [0.6, 0, 0, 0.4], [0.2, 0, 0, 0.8], [0.6, 0.12, 0.06, 0.22], [0.7, 0, 0, 0.3],
  [0, 1, 0, 0], [0.3, 0.6, 0.1, 0], [0.5, 0, 0, 0.5], [0.85, 0.05, 0, 0.1],
];

// Decode world/tiles/<tx>_<tz>.bin (already gunzipped): heights in metres and cover classes, both NA x NA with a one-sample apron.
export function decodeBin(buf) {
  const d = new Int16Array(buf, 0, NA * NA); const h = new Float32Array(NA * NA);
  for (let j = 0; j < NA; j++) {
    let q = j === 0 ? d[0] : Math.round(h[(j - 1) * NA] * 100) + d[j * NA];
    h[j * NA] = q / 100;
    for (let i = 1; i < NA; i++) { q += d[j * NA + i]; h[j * NA + i] = q / 100; }
  }
  return { h, cover: new Uint8Array(buf, NA * NA * 2, NA * NA) };
}

// Height at tile-local metres (x, z in 0..256) by bilinear interpolation.
export function heightAt(h, x, z) {
  const fx = Math.min(Math.max(x / CELL, 0), NS - 1.0001) + 1, fz = Math.min(Math.max(z / CELL, 0), NS - 1.0001) + 1;
  const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NA + i;
  return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + NA] * (1 - a) + h[o + NA + 1] * a) * b;
}

// Terrain: NS*NS grid vertices followed by 4*NS skirt vertices (north, south, west, east edges, dropped 4 m).
export function buildTerrain(bin) {
  const { h, cover } = bin; const nv = NS * NS + 4 * NS;
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), wgt = new Uint8Array(nv * 4);
  let minY = 1e9, maxY = -1e9;
  for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) {
    const o = (j + 1) * NA + i + 1, v = j * NS + i; let y = h[o];
    // under a street corridor the visible ground is the street mesh; drop the terrain out of the way (ditches cut below road level)
    if (cover[o] === COVER.street && cover[o - 1] === COVER.street && cover[o + 1] === COVER.street && cover[o - NA] === COVER.street && cover[o + NA] === COVER.street) y -= SINK;
    pos[v * 3] = i * CELL; pos[v * 3 + 1] = y; pos[v * 3 + 2] = j * CELL;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    const nx = (h[o - 1] - h[o + 1]) / (2 * CELL), nz = (h[o - NA] - h[o + NA]) / (2 * CELL), l = 127 / Math.hypot(nx, 1, nz);
    nor[v * 4] = nx * l; nor[v * 4 + 1] = l; nor[v * 4 + 2] = nz * l;
    let w0 = 0, w1 = 0, w2 = 0, w3 = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const s = SPLAT[cover[o + dj * NA + di]] || SPLAT[0]; const k = di === 0 && dj === 0 ? 4 : 1; w0 += s[0] * k; w1 += s[1] * k; w2 += s[2] * k; w3 += s[3] * k; }
    const t = 255 / (w0 + w1 + w2 + w3); wgt[v * 4] = w0 * t; wgt[v * 4 + 1] = w1 * t; wgt[v * 4 + 2] = w2 * t; wgt[v * 4 + 3] = w3 * t;
  }
  const edge = (side, k) => side === 0 ? k : side === 1 ? (NS - 1) * NS + k : side === 2 ? k * NS : k * NS + NS - 1;
  for (let side = 0; side < 4; side++) for (let k = 0; k < NS; k++) {
    const s = edge(side, k), v = NS * NS + side * NS + k;
    pos[v * 3] = pos[s * 3]; pos[v * 3 + 1] = pos[s * 3 + 1] - 4; pos[v * 3 + 2] = pos[s * 3 + 2];
    for (let c = 0; c < 4; c++) { nor[v * 4 + c] = nor[s * 4 + c]; wgt[v * 4 + c] = wgt[s * 4 + c]; }
  }
  return { pos, nor, wgt, minY: minY - 4, maxY };
}

// Index buffer for the terrain vertex layout at a given stride (1, 2, 4, 8 ...), skirts included. Same for every tile.
export function terrainIndex(stride) {
  const n = (NS - 1) / stride; const idx = new Uint32Array(n * n * 6 + 4 * n * 6); let o = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * stride * NS + i * stride, b = a + stride, c = a + stride * NS, d = c + stride;
    idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
  }
  const edge = (side, k) => side === 0 ? k : side === 1 ? (NS - 1) * NS + k : side === 2 ? k * NS : k * NS + NS - 1;
  for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) {
    const a = edge(side, k * stride), b = edge(side, (k + 1) * stride), c = NS * NS + side * NS + k * stride, d = c + stride;
    const flip = side === 0 || side === 3;
    if (flip) { idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c; } else { idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d; }
  }
  return idx;
}

// Growable vertex soup for one material: positions, normals, uvs (metres), colours, indices.
export class Soup {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, u, w, r = 1, g = 1, b = 1) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, w); this.c.push(r, g, b); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  pack() {
    // colours are stored as bytes with 255 = 2.0 (materials multiply by 2), the same convention as kit parts
    const col = new Uint8Array(this.c.length); for (let i = 0; i < col.length; i++) col[i] = Math.max(0, Math.min(255, Math.round(this.c[i] * 127.5)));
    return { pos: new Float32Array(this.p), nor: new Float32Array(this.n), uv: new Float32Array(this.uv), col,
      idx: this.count > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
  }
}

// Water surfaces. Record: [kind, cls, [x, z, y, ...] outer, [hole]...] in decimetres / centimetres.
function buildWater(json, out) {
  for (const rec of json.w || []) {
    const kind = rec[0]; const name = kind === 4 ? 'pool' : 'water';
    const s = out[name] || (out[name] = new Soup());
    const flat = [], ys = [], holes = [];
    for (let r = 2; r < rec.length; r++) {
      if (r > 2) holes.push(flat.length / 2);
      const ring = rec[r]; for (let k = 0; k < ring.length; k += 3) { flat.push(ring[k] / 10, ring[k + 1] / 10); ys.push(ring[k + 2] / 100); }
    }
    const tris = earcut(flat, holes.length ? holes : null, 2); const base = s.count;
    for (let k = 0; k < ys.length; k++) s.v(flat[k * 2], ys[k], flat[k * 2 + 1], 0, 1, 0, flat[k * 2], flat[k * 2 + 1]);
    // earcut keeps the input winding of the outer ring; make every triangle face up
    for (let k = 0; k < tris.length; k += 3) {
      const a = tris[k], b = tris[k + 1], c = tris[k + 2];
      const cr = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]);
      if (cr > 0) s.tri(base + a, base + c, base + b); else s.tri(base + a, base + b, base + c);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------- streets
const MAXEDGE = 6;            // surface polygons get a vertex at least this often so they follow the relief

// ring of flat decimetre ints -> flat metre coords, long edges subdivided
function ringM(ring) {
  const out = []; const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const x0 = ring[i * 2] / 10, z0 = ring[i * 2 + 1] / 10, j = (i + 1) % n, x1 = ring[j * 2] / 10, z1 = ring[j * 2 + 1] / 10;
    const k = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / MAXEDGE));
    for (let a = 0; a < k; a++) out.push(x0 + (x1 - x0) * a / k, z0 + (z1 - z0) * a / k);
  }
  return out;
}
function area2(f) { let a = 0; const n = f.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += f[i * 2] * f[j * 2 + 1] - f[j * 2] * f[i * 2 + 1]; } return a; }

// horizontal surface following the ground at +yoff; uv = world metres
// cut: [cx, cz, ux, uz, hx, hz] * n tile-local rectangles left open (metro entrance stair pits): triangles over them are split
// down to ~0.3 m and the pieces inside dropped
function addSurface(s, poly, h, yoff, ox, oz, col = [1, 1, 1], cut = null) {
  const flat = [], holes = [];
  for (let r = 0; r < poly.length; r++) { if (r > 0) holes.push(flat.length / 2); const m = ringM(poly[r]); for (const v of m) flat.push(v); }
  const tris = earcut(flat, holes.length ? holes : null, 2);
  if (cut && cut.length) {
    const inHole = (x, z) => { for (let i = 0; i < cut.length; i += 6) { const dx = x - cut[i], dz = z - cut[i + 1]; if (Math.abs(dx * cut[i + 2] + dz * cut[i + 3]) < cut[i + 4] && Math.abs(-dx * cut[i + 3] + dz * cut[i + 2]) < cut[i + 5]) return true; } return false; };
    const near = (a, b, c) => { const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[1], b[1], c[1]), z1 = Math.max(a[1], b[1], c[1]);
      for (let i = 0; i < cut.length; i += 6) { const r = Math.hypot(cut[i + 4], cut[i + 5]); if (cut[i] + r > x0 && cut[i] - r < x1 && cut[i + 1] + r > z0 && cut[i + 1] - r < z1) return true; } return false; };
    const emit = (a, b, c) => { const i0 = s.count; for (const p of [a, b, c]) s.v(p[0], heightAt(h, p[0], p[1]) + yoff, p[1], 0, 1, 0, ox + p[0], oz + p[1], col[0], col[1], col[2]);
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (cr > 0) s.tri(i0, i0 + 2, i0 + 1); else s.tri(i0, i0 + 1, i0 + 2); };
    const go = (a, b, c, d) => {
      if (!near(a, b, c)) { emit(a, b, c); return; }
      const e = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
      if (e < 0.3 || d > 9) { if (!inHole((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) emit(a, b, c); return; }
      const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ab = m(a, b), bc = m(b, c), ca = m(c, a);
      go(a, ab, ca, d + 1); go(ab, b, bc, d + 1); go(ca, bc, c, d + 1); go(ab, bc, ca, d + 1);
    };
    const P = (i) => [flat[i * 2], flat[i * 2 + 1]];
    for (let k = 0; k < tris.length; k += 3) go(P(tris[k]), P(tris[k + 1]), P(tris[k + 2]), 0);
    return;
  }
  const base = s.count;
  for (let k = 0; k < flat.length; k += 2) s.v(flat[k], heightAt(h, flat[k], flat[k + 1]) + yoff, flat[k + 1], 0, 1, 0, ox + flat[k], oz + flat[k + 1], col[0], col[1], col[2]);
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k], b = tris[k + 1], c = tris[k + 2];
    const cr = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]);
    if (cr > 0) s.tri(base + a, base + c, base + b); else s.tri(base + a, base + b, base + c);
  }
}
// vertical faces along every edge of a polygon (not along the tile border), from ground+yTop down to ground+yBot.
// inward = faces look into the polygon (the walls of a channel) instead of out of it (the sides of a slab).
// cut: rectangles [cx, cz, ux, uz, hx, hz] * n (tile-local) the walls leave out (metro entrance pits under kerbs)
function addWalls(s, poly, h, yTop, yBot, inward = false, col = [1, 1, 1], cut = null) {
  const E = 0.06, on = (v) => v <= E || v >= TILE - E;
  const inCut = (x, z) => { for (let i = 0; i < cut.length; i += 6) { const dx = x - cut[i], dz = z - cut[i + 1]; if (Math.abs(dx * cut[i + 2] + dz * cut[i + 3]) < cut[i + 4] + 0.05 && Math.abs(-dx * cut[i + 3] + dz * cut[i + 2]) < cut[i + 5] + 0.05) return true; } return false; };
  for (let r = 0; r < poly.length; r++) {
    const f = ringM(poly[r]); const n = f.length / 2; const sgn = (area2(f) > 0 ? 1 : -1) * (inward ? -1 : 1); let u = 0;      // ring area > 0: outward normal of edge (dx,dz) is (dz,-dx)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const x0 = f[i * 2], z0 = f[i * 2 + 1], x1 = f[j * 2], z1 = f[j * 2 + 1]; const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
      if (L < 1e-4) continue;
      if ((on(x0) && on(x1) && Math.abs(x0 - x1) < E) || (on(z0) && on(z1) && Math.abs(z0 - z1) < E)) { u += L; continue; }
      const nx = sgn * dz / L, nz = -sgn * dx / L;
      // the parts of the edge outside the cut rectangles (whole edge when there are none)
      let parts = [[0, 1]];
      if (cut && cut.length) { const n2 = Math.max(1, Math.ceil(L / 0.2)); parts = []; let st = null; for (let k = 0; k < n2; k++) { const t = (k + 0.5) / n2, out = !inCut(x0 + dx * t, z0 + dz * t); if (out && st === null) st = k / n2; if (!out && st !== null) { parts.push([st, k / n2]); st = null; } } if (st !== null) parts.push([st, 1]); }
      for (const [t0, t1] of parts) {
        const xa = x0 + dx * t0, za = z0 + dz * t0, xb = x0 + dx * t1, zb = z0 + dz * t1, ga = heightAt(h, xa, za), gb = heightAt(h, xb, zb), ua = u + L * t0, ub = u + L * t1;
        const a = s.v(xa, ga + yBot, za, nx, 0, nz, ua, yBot, col[0], col[1], col[2]), b = s.v(xb, gb + yBot, zb, nx, 0, nz, ub, yBot, col[0], col[1], col[2]);
        const c = s.v(xb, gb + yTop, zb, nx, 0, nz, ub, yTop, col[0], col[1], col[2]), d = s.v(xa, ga + yTop, za, nx, 0, nz, ua, yTop, col[0], col[1], col[2]);
        // (a,b,c,d) faces (-dz, dx); flip when the wanted normal is the other way
        if (nx * -dz + nz * dx > 0) s.quad(a, b, c, d); else s.quad(d, c, b, a);
      }
      u += L;
    }
  }
}
function buildStreets(json, h, out, ox, oz, cut = null) {
  const S = (k) => out[k] || (out[k] = new Soup());
  for (const p of json.sa || []) addSurface(S('asphalt'), p, h, 0.03, ox, oz, undefined, cut);
  for (const p of json.sb || []) addSurface(S('asphalt2'), p, h, 0.03, ox, oz, undefined, cut);
  for (const p of json.sd || []) addSurface(S('dirtroad'), p, h, 0.03, ox, oz, undefined, cut);
  for (const p of json.sk || []) { addSurface(S('kerbtop'), p, h, 0.15, ox, oz, undefined, cut); addWalls(S('kerbtop'), p, h, 0.15, -0.03, false, undefined, cut); }      // ordinary kerbs are bare concrete; painted ones are the exception
  for (const p of json.sv || []) addSurface(S('verge'), p, h, 0.10, ox, oz, undefined, cut);
  for (const p of json.sw || []) { addSurface(S('paver'), p, h, 0.15, ox, oz, undefined, cut); addWalls(S('kerbtop'), p, h, 0.15, -0.3, false, undefined, cut); }
  for (const p of json.pa || []) addSurface(S('asphalt2'), p, h, 0.03, ox, oz, undefined, cut);
  for (const p of json.pp || []) addSurface(S('paver'), p, h, 0.04, ox, oz, undefined, cut);
  for (const p of json.sq || []) { addSurface(S('ariq'), p, h, -0.42, ox, oz, [0.55, 0.52, 0.47]); addWalls(S('ariq'), p, h, 0.14, -0.42, true); }
}

// ---------------------------------------------------------------------------------------------------------- bridges
// box centred at (cx, cy, cz): half length hl along direction (tx, tz), half height hy, half width hw across
function obox(s, cx, cy, cz, hl, hy, hw, tx, tz, col = [1, 1, 1]) {
  const px = -tz, pz = tx;
  const P = (a, b, c) => [cx + tx * a * hl + px * c * hw, cy + b * hy, cz + tz * a * hl + pz * c * hw];
  const F = [[[1, -1, -1], [1, -1, 1], [1, 1, 1], [1, 1, -1], [tx, 0, tz], 2 * hw, 2 * hy], [[-1, -1, 1], [-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-tx, 0, -tz], 2 * hw, 2 * hy],
    [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [px, 0, pz], 2 * hl, 2 * hy], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1], [-px, 0, -pz], 2 * hl, 2 * hy],
    [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], [0, 1, 0], 2 * hl, 2 * hw], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [0, -1, 0], 2 * hl, 2 * hw]];
  for (const [a, b, c, d, n, uu, vv] of F) {
    const q = [a, b, c, d].map((k, i) => { const p = P(k[0], k[1], k[2]); return s.v(p[0], p[1], p[2], n[0], n[1], n[2], i === 1 || i === 2 ? uu : 0, i >= 2 ? vv : 0, col[0], col[1], col[2]); });
    // make the winding agree with the stated normal
    const p0 = P(...a), p1 = P(...b), p2 = P(...c);
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (dot > 0) s.quad(q[0], q[1], q[2], q[3]); else s.quad(q[3], q[2], q[1], q[0]);
  }
}
const DECK = 1.0;             // deck depth below the road surface
function buildBridges(json, out, ox, oz) {
  const S = (k) => out[k] || (out[k] = new Soup());
  for (const b of json.br || []) {
    const [cls, wdm, flags, walkdm, lift, comp, dirs, pts] = b; const n = pts.length / 4; if (n < 2) continue;
    const foot = cls === 6 || cls === 7 || cls === 12; const w = wdm / 10, sw = walkdm / 10, par = foot ? 0.12 : 0.3, parH = foot ? 1.1 : 0.9, W2 = w / 2 + sw + par;
    const X = [], Z = [], Y = [], Gd = [], TX = [], TZ = [], SL = [0];
    for (let i = 0; i < n; i++) { X.push(pts[i * 4] / 10); Z.push(pts[i * 4 + 1] / 10); Y.push(pts[i * 4 + 2] / 100); Gd.push(pts[i * 4 + 3] / 100); if (i) SL.push(SL[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1])); }
    for (let i = 0; i < n; i++) {
      let tx, tz;
      if (i === 0) { tx = dirs[0] / 1000; tz = dirs[1] / 1000; } else if (i === n - 1) { tx = dirs[2] / 1000; tz = dirs[3] / 1000; } else { tx = X[i + 1] - X[i - 1]; tz = Z[i + 1] - Z[i - 1]; }
      const l = Math.hypot(tx, tz) || 1; TX.push(tx / l); TZ.push(tz / l);
    }
    // cross-section: list of [material, u0, y0, u1, y1] going round the deck; u across (right positive), y relative to the road surface
    const sec = [['asphalt', -w / 2, 0, w / 2, 0]];
    for (const sg of [1, -1]) {
      const a = sg * w / 2, bq = sg * (w / 2 + sw), c = sg * W2; const yw = sw > 0 ? 0.2 : 0;
      const add = (m, u0, y0, u1, y1) => sec.push(sg > 0 ? [m, u0, y0, u1, y1] : [m, u1, y1, u0, y0]);
      if (sw > 0) { add('kerbtop', a, 0, a, yw); add('paver', a, yw, bq, yw); }
      add('concrete', bq, yw, bq, parH); add('concrete', bq, parH, c, parH); add('concrete', c, parH, c, -DECK);
    }
    sec.push(['concrete', W2, -DECK, -W2, -DECK]);
    for (const [m, u0, y0, u1, y1] of sec) {
      const s = S(m); const du = u1 - u0, dy = y1 - y0, L = Math.hypot(du, dy) || 1; const nu = -dy / L, ny = du / L;      // normal of the profile segment (up for a left-to-right top face)
      let prev = null;
      for (let i = 0; i < n; i++) {
        const px = -TZ[i], pz = TX[i];
        const a = s.v(X[i] + px * u0, Y[i] + y0, Z[i] + pz * u0, px * nu, ny, pz * nu, m === 'asphalt' || m === 'paver' ? ox + X[i] + px * u0 : SL[i], m === 'asphalt' || m === 'paver' ? oz + Z[i] + pz * u0 : 0);
        const c = s.v(X[i] + px * u1, Y[i] + y1, Z[i] + pz * u1, px * nu, ny, pz * nu, m === 'asphalt' || m === 'paver' ? ox + X[i] + px * u1 : SL[i], m === 'asphalt' || m === 'paver' ? oz + Z[i] + pz * u1 : L);
        if (prev) s.quad(prev[0], prev[1], c, a);
        prev = [a, c];
      }
    }
    // abutments: a wall under each end of the deck, wider than the deck, down into the ground
    // (an abutment standing in an open metro cut, json.mt.h, stops under the deck instead of reaching 8 m down through the trench)
    const inCut = (i) => (json.mt && json.mt.h || []).some(([cx, cz, ux, uz, hx, hz]) => { for (let f = -1; f <= 1; f += 0.25) { const px = X[i] + ox - TZ[i] * f * (W2 + 0.4) - cx, pz = Z[i] + oz + TX[i] * f * (W2 + 0.4) - cz; if (Math.abs(px * ux + pz * uz) < hx + 0.7 && Math.abs(-px * uz + pz * ux) < hz + 0.7) return true; } return false; });
    // ... and no abutment or pier reaches down into a metro tunnel or station: stop 0.3 m above the metro's roof (json.mt.a samples)
    const metroRoof = (wx, wz, r) => { let top = -1e9; for (const w of (json.mt && json.mt.a) || []) for (let j = 0; j < w.x.length; j++) { const dx = wx - w.x[j], dz = wz - w.z[j]; if (dx * dx + dz * dz > 400 + r * r * 2) continue;
      const lat = Math.abs(-dx * w.tz[j] + dz * w.tx[j]), al = Math.abs(dx * w.tx[j] + dz * w.tz[j]); if (al < 1.6 + r && lat < (w.sep[j] || 0) / 2 + 3.75 + r) top = Math.max(top, w.y[j] + (w.typ[j] === 1 ? 7.6 : 6.05)); } return top; };
    const abutBot = (i) => { let b = inCut(i) ? Y[i] - DECK - 0.6 : Math.min(Gd[i], Y[i]) - 8; for (let f = -1; f <= 1; f += 0.25) b = Math.max(b, metroRoof(X[i] + ox - TZ[i] * f * (W2 + 0.4), Z[i] + oz + TX[i] * f * (W2 + 0.4), 0.8) + 0.3); return Math.min(b, Y[i] - DECK - 0.3); };
    // (a raised bridge's embankment ends at the abutment on a 2 m terrain raster: its abutment is 3.6 m thick, reaching 3 m
    // under the deck, so the step of the ground behind it does not show)
    for (const i of [0, n - 1]) {
      const bot = abutBot(i), th = lift > 0 && Y[i] - Gd[i] > 2 && !inCut(i) ? 1.8 : 0.6, sh = (th - 0.6) * (i ? -1 : 1);
      obox(S('concrete'), X[i] + TX[i] * sh, (Y[i] - DECK + bot) / 2, Z[i] + TZ[i] * sh, th, (Y[i] - DECK - bot) / 2, W2 + 0.4, TX[i], TZ[i]);
    }
    // piers every 18 m: a cap beam on two columns (one for a narrow deck)
    const total = SL[n - 1];
    for (let sp = total > 30 ? (total % 18) / 2 + 9 : total / 2; sp < total - 7 && total > 16; sp += 18) {
      let i = 0; while (i < n - 2 && SL[i + 1] < sp) i++;
      const f = (sp - SL[i]) / Math.max(1e-6, SL[i + 1] - SL[i]); const x = X[i] + (X[i + 1] - X[i]) * f, z = Z[i] + (Z[i + 1] - Z[i]) * f, y = Y[i] + (Y[i + 1] - Y[i]) * f, g = Gd[i] + (Gd[i + 1] - Gd[i]) * f;
      const tx = TX[i], tz = TZ[i]; const top = y - DECK, capH = foot ? 0.5 : 1.0; let bot = Math.min(g, top - capH) - 7;
      for (const u of W2 > 4 ? [-(W2 - 1.6), 0, W2 - 1.6] : [0]) bot = Math.max(bot, Math.min(top - capH - 0.5, metroRoof(x + ox - tz * u, z + oz + tx * u, 0.6) + 0.3));     // piers stand on the metro roof, not through it
      obox(S('concrete'), x, top - capH / 2, z, foot ? 0.35 : 0.65, capH / 2, W2 - 0.3, tx, tz);
      const cols = W2 > 4 ? [-(W2 - 1.6), W2 - 1.6] : [0]; if (W2 > 9) cols.push(0);
      for (const u of cols) obox(S('concrete'), x - tz * u, (top - capH + bot) / 2, z + tx * u, foot ? 0.25 : 0.5, (top - capH - bot) / 2, foot ? 0.25 : 0.5, tx, tz);
    }
  }
}

// Walkable bridge decks for the game (client and server alike): one sloped surface per deck segment (carriageway and
// walkways; the walkways' 0.2 m kerb is taken as a step) and the parapets as low walls (they stop walking, not shots).
// Without them a body on a bridge stands on the terrain below it: the canal bed, or the road under an overpass.
function bridgePhys(json, phys) {
  for (const b of json.br || []) {
    const [cls, wdm, , walkdm, , , , pts] = b; const n = pts.length / 4; if (n < 2) continue;
    const foot = cls === 6 || cls === 7 || cls === 12, w = wdm / 10, sw = walkdm / 10, par = foot ? 0.12 : 0.3, parH = foot ? 1.1 : 0.9, W2 = w / 2 + sw + par;
    const hz = W2 - par, wallU = W2 - par / 2;
    for (let i = 0; i < n - 1; i++) {
      const x0 = pts[i * 4] / 10, z0 = pts[i * 4 + 1] / 10, y0 = pts[i * 4 + 2] / 100, x1 = pts[i * 4 + 4] / 10, z1 = pts[i * 4 + 5] / 10, y1 = pts[i * 4 + 6] / 100;
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L, k = (y1 - y0) / L;
      // half length +0.25 m: neighbouring segments overlap at bends, so there is no gap to drop through
      phys.ramps.push((x0 + x1) / 2, (z0 + z1) / 2, ux, uz, L / 2 + 0.25, hz, (y0 + y1) / 2, ux * k, uz * k);
      for (const sg of [1, -1]) {
        const px = -uz * sg * wallU, pz = ux * sg * wallU;
        phys.segs.push(x0 + px, z0 + pz, x1 + px, z1 + pz, Math.min(y0, y1) - 0.2, Math.max(y0, y1) + parH, 1); phys.segIds.push('');
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------- buildings
const WALL_TINTS = [0xdbc7a6, 0xe6dcc6, 0xcfc9b8, 0xd6c3a0, 0xe9e2d2, 0xc9b78f].map(hex).map((c) => c.map((v) => v * 1.5));
const ROOF_TINTS = [0x8c4a44, 0x3f8a5a, 0x8b9096, 0x6b6f74, 0x7a5a48, 0x9a9da0].map(hex).map((c) => c.map((v) => v * 1.6));
// Kit buildings (records `b`) and plain outlines (records `bx`) -> one G in tile-local metres. detail 0 = near, 1 = far.
// Stand-in for a house plot while the plot generator is unavailable: perimeter wall, one body, a roof.
function plotStandIn(g, lod, p) {
  const R = RNG(p.seed), W = p.W, D = p.D, wc = R.pick(WALL_TINTS), h = 2.3;
  if (lod < 2) for (const [x0, z0, x1, z1] of [[-W / 2, D / 2 - 0.25, W / 2, D / 2], [-W / 2, -D / 2, W / 2, -D / 2 + 0.25], [-W / 2, -D / 2, -W / 2 + 0.25, D / 2], [W / 2 - 0.25, -D / 2, W / 2, D / 2]]) g.box('plaster', x0, 0, z0, x1, h, z1, { skip: 'y', color: wc });
  const bw = W - 0.6, bd = Math.min(D * 0.4, 9); g.box('plaster', -bw / 2, 0, D / 2 - 0.3 - bd, bw / 2, 3.2, D / 2 - 0.3, { skip: 'y', color: wc });
  g.box('roof_metal', -bw / 2 - 0.3, 3.2, D / 2 - 0.6 - bd, bw / 2 + 0.3, 3.5, D / 2, { color: R.pick(ROOF_TINTS) });
}
// Detail 0 tiles are split into 2 x 2 blocks of 128 m. Each block carries three sets that the world switches per frame by
// distance: '0' full-detail exterior (near), 'i' interiors (very near), '1' the middle-distance version (otherwise).
// Mesh names: 'k:<material>|<block><set>'; 'k:<material>' for geometry that is always shown (outlines, merged far trees).
export const BLOCK = 128;
// Power tags: lit materials (window glass, lamp lenses, ceiling lamps) are renamed per building to '<material>#<district>' or
// '#g' under a running generator, so the world can dim, flicker or kill each district's lights by material.
const LIT = ['glass_lit', 'lamp_lens', 'lamp_strip', 'lamp_room_lit', 'glow_warm', 'glow_warm_dim', 'glass_warm', 'retail_brand', 'retail_brand_on', 'mkt_sign_lit', 'retail_menu'];   // signs too: they go dark with the district
export function powerTag(json, meta, lx, lz) {
  const gens = meta.gens || [], wx = lx + (meta.tx || 0) * TILE, wz = lz + (meta.tz || 0) * TILE;
  for (const g of gens) if ((wx - g.x) ** 2 + (wz - g.z) ** 2 < g.r * g.r) return 'g';
  return String(districtAt(json.dz, lx, lz));
}
const remaps = new Map();
const remapFor = (tag) => { let r = remaps.get(tag); if (!r) { r = {}; for (const m of LIT) r[m] = m + '#' + tag; remaps.set(tag, r); } return r; };
const apply = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
// out (optional): receives out.lights = [x, y, z, district, kind] * n in tile-local metres (kind 0 = ceiling lamp that is on)
export function buildKit(json, meta, detail, inst = null, out = null) {
  const g = new G(); const kinds = meta.kinds || [], structs = meta.structs || [], archetypes = meta.archetypes || [];
  const lights = []; if (out) out.lights = lights;
  if (inst && detail >= 2) mergeInstances(g, inst);
  const split = detail === 0 && meta.split !== false, sets = {};   // export tools pass meta.split = false to get whole buildings
  const target = (x, z, set) => { const b = Math.min(1, Math.max(0, Math.floor(x / BLOCK))) + 2 * Math.min(1, Math.max(0, Math.floor(z / BLOCK))); const k = b + set; if (!sets[k]) { sets[k] = new G(); sets[k].tagReg = g.tagReg; } return sets[k]; };
  // draw one blueprint at matrix mat: whole at the tile's detail, or split into the block's three sets
  // player changes saved per tile (world.js): rooms switched, windows smashed / boarded, doors opened
  const S = meta.state || {}, leaves = [], switches = [], windows = [], furniture = [], holes = [], foot = [];   // foot: building bodies (trees inside them are dropped)
  // gameplay records (tile-local metres): walls per floor, walkable floors and stairs, building outlines, indoor spawn points
  const phys = { segs: [], segIds: [], floors: [], ramps: [], buildings: [], zin: [], links: [], zmet: [], spaces: [], nobuild: [] };   // zmet: metro spawn points [x, y, z, kind]; spaces: metro rooms players build in (fam_metro.js Phys.space); nobuild: parked train cars   // links: ladders and lifts of set pieces
  const tagReg = { list: [], map: new Map() }; g.tagReg = tagReg;      // piece tags shared by every builder of this tile
  if (out) { out.leaves = leaves; out.switches = switches; out.windows = windows; out.furniture = furniture; out.holes = holes; out.phys = phys; out.foot = foot; out.tags = tagReg.list; }
  const physOf = (mat, bp, bid, use, mask, nx, nz) => {
    const P = blueprintPhysics(bp), ax = [mat[0], mat[8]], az = [mat[2], mat[10]], T = (x, z) => { const p = apply(mat, x, 0, z); return [p[0], p[2]]; }, y0 = mat[7];
    const sg = P.segs; for (let i = 0; i < sg.length; i += 7) { const a = T(sg[i], sg[i + 1]), b = T(sg[i + 2], sg[i + 3]); phys.segs.push(a[0], a[1], b[0], b[1], sg[i + 4] + y0, sg[i + 5] + y0, sg[i + 6]); phys.segIds.push(bid + ':' + P.segIds[i / 7]); }
    const fl = P.floors; for (let i = 0; i < fl.length; i += 5) { const c = T((fl[i] + fl[i + 2]) / 2, (fl[i + 1] + fl[i + 3]) / 2); phys.floors.push(c[0], c[1], ax[0], ax[1], (fl[i + 2] - fl[i]) / 2, (fl[i + 3] - fl[i + 1]) / 2, fl[i + 4] + y0); }
    const rp = P.ramps; for (let i = 0; i < rp.length; i += 7) {
      const [x0, z0, x1, z1, ya, yb, axis] = rp.slice(i, i + 7); const c = T((x0 + x1) / 2, (z0 + z1) / 2), len = axis === 0 ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
      const dl = axis === 0 ? [Math.sign(x1 - x0), 0] : [0, Math.sign(z1 - z0)], dw = [ax[0] * dl[0] + az[0] * dl[1], ax[1] * dl[0] + az[1] * dl[1]], k = (yb - ya) / len;
      phys.ramps.push(c[0], c[1], ax[0], ax[1], Math.abs(x1 - x0) / 2, Math.abs(z1 - z0) / 2, (ya + yb) / 2 + y0, dw[0] * k, dw[1] * k); }
    const c = T(nx * GC / 2, nz * GC / 2);
    phys.buildings.push({ id: bid, c, u: ax, nx, nz, mask: Array.from(mask), y0: P.levels[0][0] + y0, base: P.base + y0, top: P.top + y0, kind: use.kind, struct: use.struct, levels: P.levels.map(([y, h]) => [y + y0, h]) });
    // indoor spawn points: a few ground-floor room cells
    const G = allLevels(bp).indexOf(bp.levels[0]), rm = levelRooms(bp, G); let n = 0;
    for (const r of rm.rooms) { if (n >= 6 || r.cells.length < 2) continue; const cc = r.cells[Math.floor(r.cells.length / 2)], i = cc % nx, j = (cc - i) / nx, p = T((i + 0.5) * GC, (j + 0.5) * GC); phys.zin.push(p[0], p[1], phys.buildings.length - 1); n++; }
  };
  const keep = (bid, st, di) => {                       // interactive records of one building, ids prefixed with the building id
    if (!st || !st.leaves) return;
    for (const l of st.leaves) leaves.push(l.parent ? { ...l, id: bid + ':' + l.key, parent: bid + ':' + l.parent } : { ...l, id: bid + ':' + l.key });   // parent: a wicket's gate leaf
    for (const w of st.switches) switches.push({ ...w, id: bid + ':' + w.key, di });
    for (const w of st.windows) windows.push({ ...w, id: bid + ':' + w.key });
    if (st.furniture) for (const f of st.furniture) { const id = bid + ':' + f.n + '@' + Math.round(f.p[0] * 10) + ',' + Math.round(f.p[1] * 10) + ',' + Math.round(f.p[2] * 10); if (!(S.gone && S.gone[id])) furniture.push({ ...f, id }); }   // stable id; dismantled ones (S.gone) are left out   // stable: building + kind + tile-local decimetres
  };
  // how far below a building's ground level (its matrix y) the terrain around its outline drops: the foundation, the basement's
  // outer walls and the yard walls reach down to it (a 2 m terrain raster cannot step at a shared wall between two plots levelled
  // to different heights, so one side always lies lower; without this the house floats there or shows its basement)
  // Over a canal (waterbed or its banks) the wall does not go down to the bed as a dam: the depth counts only dry ground, and the
  // building stands on square columns there instead (bp.piers [x, z, depth] in building metres: under the outline, every 3 m and at
  // every corner and end of the canal stretch).
  const CANAL = new Set([COVER.waterbed, COVER.bank]);
  const canalAt = (x, z) => {                         // (within one raster step of the canal: its bank slope is often mapped as earth or pad)
    if (!meta.cover) return false; const i0 = Math.round(x / CELL) + 1, j0 = Math.round(z / CELL) + 1;
    for (let j = Math.max(0, j0 - 1); j <= Math.min(NA - 1, j0 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(NA - 1, i0 + 1); i++) if (CANAL.has(meta.cover[j * NA + i])) return true;
    return false;
  };
  const footDepth = (mat, masks, nx, nz) => {
    if (!meta.h) return { d: 0, piers: [] };
    let d = 0; const cand = new Map();
    const depth = (lx, lz) => { const p = apply(mat, lx, 0, lz); return [mat[7] - heightAt(meta.h, p[0], p[2]), canalAt(p[0], p[2])]; };
    for (const mask of masks) {
      const on = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && (!mask || mask[j * nx + i]);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (on(i, j)) { const [e, w] = depth((i + 0.5) * GC, (j + 0.5) * GC); if (!w) d = Math.max(d, e); }   // (a ditch under it)
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (on(i, j)) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on(i + di, j + dj)) {
        let wet = false;
        for (const t of [0.1, 0.5, 0.9]) {
          const [e, w] = depth((i + 0.5 + di * 0.5 + (dj ? t - 0.5 : 0)) * GC + di * 0.3, (j + 0.5 + dj * 0.5 + (di ? t - 0.5 : 0)) * GC + dj * 0.3);
          if (w) wet = true; else d = Math.max(d, e);
        }
        if (!wet) continue;
        const cs = di ? [[i + (di > 0 ? 1 : 0), j], [i + (di > 0 ? 1 : 0), j + 1]] : [[i, j + (dj > 0 ? 1 : 0)], [i + 1, j + (dj > 0 ? 1 : 0)]];
        for (const [ci, cj] of cs) {                    // column at the corner, set in under the wall (towards the inside cells)
          let sx = 0, sz = 0, n = 0; for (const [a, b] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) if (on(ci + a, cj + b)) { sx += a ? -1 : 1; sz += b ? -1 : 1; n++; }
          const k = ci + ',' + cj + ',' + masks.indexOf(mask); if (cand.has(k)) continue;
          const x = ci * GC + 0.24 * Math.sign(sx), z = cj * GC + 0.24 * Math.sign(sz);
          cand.set(k, { ci, cj, m: masks.indexOf(mask), x, z, e: depth(x, z)[0], turn: n !== 2, along: sx ? [0, 1] : [1, 0] });
        }
      }
    }
    d = Math.min(6, d); const fd = Math.max(0.6, d + 0.15), piers = [];
    for (const c of cand.values()) {
      if (c.e < fd + 0.35) continue;
      const nb = (s) => cand.get((c.ci + s * c.along[0]) + ',' + (c.cj + s * c.along[1]) + ',' + c.m);
      const end = !nb(1) || !nb(-1) || nb(1).e < fd + 0.35 || nb(-1).e < fd + 0.35;
      if (c.turn || end || (c.ci + c.cj) % 2 === 0) piers.push([+c.x.toFixed(2), +c.z.toFixed(2), +Math.min(12, c.e).toFixed(2)]);
    }
    return { d, piers };
  };
  const place = (mat, bp, x, z, bid, use, mask, mnx, mnz) => {
    bp.use = use;
    { const fl = bp.levels[0] && bp.levels[0].floor, own = mask && (mnx || bp.nx) === bp.nx && (mnz || bp.nz) === bp.nz ? mask : fl && use.struct !== 'PLOT' ? fl : null;
      const F = footDepth(mat, own === null && fl ? [null, fl] : [own], bp.nx, bp.nz); bp.foot = F.d; bp.piers = F.piers;
      if (F.piers.length) bp.basementTried = true; }   // (no basement standing in a canal)
    if (globalThis.__onPlace) globalThis.__onPlace(bid, bp, mat);         // (tools: tools/groundcheck.mjs PIERS=1)
    if (json.rt && bp.foot > 0.6) { const cp = []; for (let j = 0; j < bp.nz; j++) for (let i = 0; i < bp.nx; i++) { const p = apply(mat, (i + 0.5) * GC, 0, (j + 0.5) * GC); cp.push(p[0], p[2]); }
      if (roadTunnelBelow(json, cp, mat[7] - bp.foot - 0.3)) bp.foot = 0.6; }   // (never down into a covered road tunnel)
    { const L0 = bp.levels[0]; if (L0 && L0.floor) foot.push({ m: mat.slice(), nx: bp.nx, nz: bp.nz, f: L0.floor, y: mat[7] + (bp.base ?? 0.15) }); }   // y: the ground floor's level
    // no basement over a covered road tunnel (it would stand in the tunnel)
    if (json.rt && !bp.basement && !bp.basementTried && bp.levels[0] && bp.levels[0].floor) { const fl = bp.levels[0].floor, cp = [];
      for (let j = 0; j < bp.nz; j++) for (let i = 0; i < bp.nx; i++) if (fl[i + j * bp.nx]) { const p = apply(mat, (i + 0.5) * GC, 0, (j + 0.5) * GC); cp.push(p[0], p[2]); }
      if (roadTunnelBelow(json, cp, mat[7] - 3.3)) bp.basementTried = true; }
    // basement: its stair opening in the ground floor needs a hole in the terrain (world coordinates, as a rotated rectangle)
    if (maybeBasement(bp, use) && bp.basementHole && detail < 2) {
      const xs = bp.basementHole.map((c) => c[0]), zs = bp.basementHole.map((c) => c[1]);
      const i0 = Math.min(...xs), i1 = Math.max(...xs) + 1, j0 = Math.min(...zs), j1 = Math.max(...zs) + 1;
      const c = apply(mat, (i0 + i1) / 2 * GC, 0, (j0 + j1) / 2 * GC), ax = apply(mat, (i0 + i1) / 2 * GC + 1, 0, (j0 + j1) / 2 * GC);
      const ux = ax[0] - c[0], uz = ax[2] - c[2], ox = (meta.tx || 0) * TILE, oz = (meta.tz || 0) * TILE;
      holes.push(c[0] + ox, c[2] + oz, ux, uz, (i1 - i0) * GC / 2 + 0.02, (j1 - j0) * GC / 2 + 0.02);
    }
    if (meta.stairStyle !== undefined && meta.stairStyle !== null) bp.stairStyle = meta.stairStyle;
    if (S.rooms && S.rooms[bid]) bp.rooms = S.rooms[bid]; if (S.windows && S.windows[bid]) bp.windows = S.windows[bid];
    if (S.gone) { const pre = bid + ':'; let o = null; for (const key in S.gone) if (key.startsWith(pre) && key.indexOf('@') < 0) (o || (o = {}))[key.slice(pre.length)] = 1; if (o) bp.gone = o; }   // removed by players (src/build.js)
    const tag = powerTag(json, meta, x, z), remap = remapFor(tag), di = tag === 'g' ? -1 : +tag;
    if (detail < 2 && meta.physics !== false) { try { physOf(mat, bp, bid, use, mask || new Uint8Array(bp.nx * bp.nz).fill(1), mnx || bp.nx, mnz || bp.nz); } catch (e) { /* no physics for a broken blueprint */ } }
    if (bp.towerPhysics && detail < 2 && meta.physics !== false) {             // set pieces with their own walkable decks (the TV tower)
      const m = M.mul(mat, bp.towerMatrix), P = bp.towerPhysics, T = (x, z) => { const p = apply(m, x, 0, z); return [p[0], p[2]]; }, Rr = (ux, uz) => [m[0] * ux + m[2] * uz, m[8] * ux + m[10] * uz], y0 = m[7];
      for (let i = 0; i < P.floors.length; i += 7) { const f = P.floors, c = T(f[i], f[i + 1]), u = Rr(f[i + 2], f[i + 3]); phys.floors.push(c[0], c[1], u[0], u[1], f[i + 4], f[i + 5], f[i + 6] + y0); }
      for (let i = 0; i < P.ramps.length; i += 9) { const r = P.ramps, c = T(r[i], r[i + 1]), u = Rr(r[i + 2], r[i + 3]), gr = Rr(r[i + 7], r[i + 8]); phys.ramps.push(c[0], c[1], u[0], u[1], r[i + 4], r[i + 5], r[i + 6] + y0, gr[0], gr[1]); }
      for (let i = 0; i < P.segs.length; i += 7) { const s = P.segs, a = T(s[i], s[i + 1]), b = T(s[i + 2], s[i + 3]); phys.segs.push(a[0], a[1], b[0], b[1], s[i + 4] + y0, s[i + 5] + y0, s[i + 6]); phys.segIds.push(bid + ':t' + i / 7); }
    }
    if (bp.tower) {                                                            // the set piece's ladders, lifts, containers, lamps, buildings
      const TW = bp.tower, m = M.mul(mat, bp.towerMatrix), y0 = m[7], P3 = (p) => apply(m, p[0], p[1], p[2]);
      if (detail < 2 && meta.physics !== false) for (const l of TW.links) if (l.type === 'ladder' || l.type === 'lift')
        phys.links.push({ id: bid + ':' + l.id, type: l.type, a: P3(l.from), b: P3(l.to), stops: l.stops ? l.stops.map((y) => y + y0) : null, power: !!l.power });
      if (detail < 2) for (const f of TW.furniture) {
        const n = f.part.replace(/^furn_/, ''), p = P3(f.p), yaw = f.yaw + Math.atan2(m[2], m[0]);
        const id = bid + ':' + n + '@' + Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10) + ',' + Math.round(p[2] * 10);
        if (!(S.gone && S.gone[id])) furniture.push({ n, p, yaw, id });
      }
      const tagT = powerTag(json, meta, m[3], m[11]), dT = tagT === 'g' ? -1 : +tagT;
      for (const L of TW.lights) { const p = P3(L.p); lights.push(p[0], p[1] + 0.3, p[2], dT, L.kind === 'red' ? 2 : 3); }
      for (const B of TW.buildings) {                                         // trees standing inside the site's buildings are dropped
        const xs = B.poly.map((q) => q[0]), zs = B.poly.map((q) => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), nx = Math.ceil((Math.max(...xs) - x0) / GC), nz = Math.ceil((Math.max(...zs) - z0) / GC);
        const inPoly = (x, z) => { let c = false; for (let i = 0, j = B.poly.length - 1; i < B.poly.length; j = i++) { const [xi, zi] = B.poly[i], [xj, zj] = B.poly[j]; if ((zi > z) !== (zj > z) && x < xi + (z - zi) * (xj - xi) / (zj - zi)) c = !c; } return c; };
        const f = new Uint8Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) f[i + j * nx] = inPoly(x0 + (i + 0.5) * GC, z0 + (j + 0.5) * GC) ? 1 : 0;
        foot.push({ m: M.mul(m, M.translate(x0, 0, z0)), nx, nz, f });
      }
    }
    if (detail < 2) { for (const [lx, ly, lz] of roomLights(bp)) { const p = apply(mat, lx, ly, lz); lights.push(p[0], p[1], p[2], di, 0); } }
    if (!split) { const depth = g.stack.length; g.push(mat); g.remap = remap; g.tagPrefix = bid + ':'; try { keep(bid, assemble(g, bp, detail), di); } finally { g.remap = null; g.tagPrefix = undefined; while (g.stack.length > depth) g.pop(); } return; }
    for (const [set, lod, part] of [['0', 0, 'ext'], ['i', 0, 'int'], ['1', 1, 'all']]) {
      const t = target(x, z, set); const depth = t.stack.length; t.push(mat); t.remap = remap; t.tagPrefix = bid + ':';
      try { const st = assemble(t, bp, lod, part); if (part === 'ext') keep(bid, st, di); } catch (e) { t.remap = null; t.tagPrefix = undefined; t.tag = null; while (t.stack.length > depth) t.pop(); continue; }
      t.remap = null; t.tagPrefix = undefined; t.pop();
    }
  };
  const plotGen = GENERATORS.plot;
  for (let ri = 0; ri < (json.hp || []).length; ri++) {
    const r = json.hp[ri];
    const [ai, x, z, y, a, W, D, seed, flags, verge] = r;
    const p = { arch: archetypes[ai], W: W / 10, D: D / 10, seed, left: !!(flags & 1), right: !!(flags & 2), rear: !!(flags & 4), narrow: !!(flags & 8), gas: (flags >> 4) & 3, verge: verge / 10 };
    const base = M.mul(M.translate(x / 10, y / 100, z / 10), M.rotY(-a / 1000));
    let bp = null;
    try {
      if (!plotGen) throw 0;
      const nx = Math.max(2, Math.round(p.W / GCELL)), nz = Math.max(2, Math.round(p.D / GCELL));
      bp = plotGen.gen({ struct: 'PLOT', kind: 'HOUSE', nx, nz, mask: new Uint8Array(nx * nz).fill(1), levels: 1, seed, plot: p });
    } catch (e) { bp = null; }
    if (bp) { try { place(M.mul(base, M.translate(-bp.nx * GCELL / 2, 0, -bp.nz * GCELL / 2)), bp, x / 10, z / 10, (json.hi && json.hi[ri]) || 'p' + ri, { kind: 'HOUSE', struct: 'PLOT' }); continue; } catch (e) { /* fall through */ } }
    const t = split ? target(x / 10, z / 10, '1') : g; t.push(base); plotStandIn(t, detail, p); t.pop();
    if (split) { const t0 = target(x / 10, z / 10, '0'); t0.push(base); plotStandIn(t0, 0, p); t0.pop(); }
  }
  // ids: json.bi / json.hi hold each building's / plot's stable id (from its map object, s8buildings.go); older tiles: position
  // aprons (json.ap, server/worldgen/s11aprons.go): free ground in front of cafes and supermarkets -> terraces and car parks (apron.js)
  const apBy = json.ap && json.ap.length ? new Map(json.ap.map((r) => [r[0], r])) : null, aprons = [];
  for (let ri = 0; ri < (json.b || []).length; ri++) {
    const r = json.b[ri];
    const [x, z, y, a, nx, nz, levels, seed, flags, kind, struct, runs, lm0, info] = r, lm = lm0 || undefined;
    const mask = new Uint8Array(nx * nz); let o = 0, v = 0; for (const n of runs) { if (v) mask.fill(1, o, o + n); o += n; v ^= 1; }
    const spec = { nx, nz, mask, levels, kind: kinds[kind], struct: structs[struct], seed, shop: !!(flags & 1), landmark: lm };
    // finer map tags (s8buildings.go): indices into the tile's string table json.bs -> spec.name / tag / brand / cuisine / sub / pois
    if (info) { const bs = json.bs || [], s = (i) => bs[info[i] || 0] || ''; spec.name = s(0); spec.tag = s(1); spec.brand = s(2); spec.cuisine = s(3); spec.sub = s(4) || null;
      if (info.length > 5) { spec.pois = []; for (let i = 5; i < info.length; i += 4) { const [pi, pj] = s(i + 3).split(',').map(Number); spec.pois.push([s(i), s(i + 1), s(i + 2), pi, pj]); } } }   // [tag, name, chain, i, j]
    let bp = null; try { bp = pickGenerator(spec); } catch (e) { try { bp = GENERATORS.generic.gen(spec); } catch (e2) { bp = null; } }
    if (!bp) continue;
    const mat = M.mul(M.translate(x / 10, y / 100, z / 10), M.mul(M.rotY(-a / 1000), M.translate(-nx * GCELL / 2, 0, -nz * GCELL / 2))), bid = (json.bi && json.bi[ri]) || 'b' + ri;
    try { place(mat, bp, x / 10, z / 10, bid, { kind: spec.kind, struct: spec.struct, shop: spec.shop, ...(spec.pois ? { pois: spec.pois } : {}) }, mask, nx, nz); } catch (e) { continue; /* skip a broken blueprint */ }
    if (apBy && apBy.has(ri)) aprons.push({ bp, bid, mat, ap: apBy.get(ri) });
  }
  // outlines no kit family serves yet: a plain extruded shell so the block is not empty
  for (const r of json.bx || []) {
    const [kind, struct, levels, y, seed, ring] = r; const R = RNG(seed); const n = ring.length / 2; const y0 = y / 100 - 0.4;
    const h = struct === 0 ? 3.1 + (levels - 1) * 2.9 : struct === 3 ? 5 + (levels - 1) * 4 : struct === 4 ? 2.6 : 0.9 + levels * 3.0; const y1 = y / 100 + h;
    const mat = struct === 3 ? 'concrete_precast' : struct === 4 ? 'metal_sheet' : struct === 1 ? 'concrete_panel' : 'plaster'; const col = struct === 3 || struct === 1 ? [1, 1, 1] : R.pick(WALL_TINTS);
    const pts = []; for (let i = 0; i < n; i++) pts.push([ring[i * 2] / 10, ring[i * 2 + 1] / 10]);
    let ar = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; ar += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1]; }
    if (ar < 0) pts.reverse();                       // prism wants the outline counter-clockwise seen from above (x right, z toward the viewer)
    g.prism(mat, pts, y0, y1, { color: col });
    const flat = []; for (const p of pts) flat.push(p[0], p[1]); const tris = earcut(flat, null, 2); const rc = struct === 0 ? R.pick(ROOF_TINTS) : [0.62, 0.61, 0.58];
    for (let k = 0; k < tris.length; k += 3) { const A = pts[tris[k]], B = pts[tris[k + 1]], Cc = pts[tris[k + 2]]; const cr = (B[0] - A[0]) * (Cc[1] - A[1]) - (B[1] - A[1]) * (Cc[0] - A[0]);
      const q = cr > 0 ? [A, Cc, B] : [A, B, Cc]; g.tri(struct === 0 ? 'roof_metal' : 'concrete_cracked', [q[0][0], y1, q[0][1]], [q[1][0], y1, q[1][1]], [q[2][0], y1, q[2][1]], { color: rc, uv: [[q[0][0], q[0][1]], [q[1][0], q[1][1]], [q[2][0], q[2][1]]] }); }
  }
  // metro (json.mt, from world/metro/<k>.json): tunnels, stations, viaducts; walls / floors / containers / lights / terrain holes
  if (json.mt && buildMetro) { try { buildMetro(json.mt, { g, detail, ox: (meta.tx || 0) * TILE, oz: (meta.tz || 0) * TILE, phys: detail < 2 && meta.physics !== false ? phys : null, holes, lights, furniture, foot, gone: S.gone, warn: (m) => console.warn(m),
    tagAt: (x, z) => { const t = powerTag(json, meta, x, z); return { remap: remapFor(t), di: t === 'g' ? -1 : +t }; } }); } catch (e) { console.warn('metro: ' + (e && e.stack || e)); } }
  // road tunnels and open-cut ramps (json.rt / rh / rs / rf from server/worldgen/s3streets.go); their portal holes go first (16 per tile at most)
  if (json.rt || json.rh || json.rs) { const rth = []; try { buildRoadTunnels(json, { g, detail, ox: (meta.tx || 0) * TILE, oz: (meta.tz || 0) * TILE, phys: detail < 2 && meta.physics !== false ? phys : null, holes: rth, lights, earcut, groundAt: meta.h ? (x, z) => heightAt(meta.h, x, z) : null,
    tagAt: (x, z) => { const t = powerTag(json, meta, x, z); return { remap: remapFor(t), di: t === 'g' ? -1 : +t }; } }); } catch (e) { console.warn('road tunnels: ' + (e && e.stack || e)); } holes.unshift(...rth); }
  if (detail < 2 && meta.physics !== false) bridgePhys(json, phys);
  // metro entrances (public/src/kit/fam_metroentry.js): canopies, stairs, underpasses to the vestibule openings; pits in the terrain
  let mentrySegs = [];
  if (meta.h) {
    try {
      const E = mentryTile(meta.tx || 0, meta.tz || 0, (x, z) => heightAt(meta.h, x, z)); mentrySegs = E.phys.segs || [];
      for (const d of E.draws) {
        if (d.under && detail > 0) continue;                                   // underground corridors: near tiles only
        const t = split ? target(d.m[3], d.m[11], '0') : g; t.push(d.m); t.add(getPart(d.name, Math.min(detail, 2))); t.pop();
        if (split && !d.under) { const t1 = target(d.m[3], d.m[11], '1'); t1.push(d.m); t1.add(getPart(d.name, 1)); t1.pop(); }
      }
      if (detail < 2) holes.push(...E.holes);
      if (detail < 2 && meta.physics !== false) { for (const k of ['segs', 'segIds', 'floors', 'ramps']) phys[k].push(...E.phys[k]); phys.buildings.push(...E.buildings); }
      for (let i = 0; i < E.lights.length; i += 5) { const tag = powerTag(json, meta, E.lights[i], E.lights[i + 2]); lights.push(E.lights[i], E.lights[i + 1], E.lights[i + 2], tag === 'g' ? -1 : +tag, 0); }
    } catch (e) { console.warn('metro entrances: ' + (e && e.stack || e)); }
  }
  // monuments on squares (public/src/kit/fam_statue.js): the statue on its plinth, the plinth's walls and steps
  if (meta.h) {
    try {
      const Mo = monumentTile(meta.tx || 0, meta.tz || 0, (x, z) => heightAt(meta.h, x, z));
      for (const d of Mo.draws) {
        const t = split ? target(d.m[3], d.m[11], '0') : g; t.push(d.m); t.add(getPart(d.name, Math.min(detail, 2))); t.pop();
        if (split) { const t1 = target(d.m[3], d.m[11], '1'); t1.push(d.m); t1.add(getPart(d.name, 1)); t1.pop(); }
      }
      if (detail < 2 && meta.physics !== false) for (const k of ['segs', 'segIds', 'floors', 'ramps']) phys[k].push(...Mo.phys[k]);
    } catch (e) { console.warn('monuments: ' + (e && e.stack || e)); }
  }
  // terraces and car parks: furniture records like the furniture inside buildings (same ids, collision from FURN on both sides);
  // they do not depend on the detail level or the physics flag (only on the tile's data), so browser and server agree
  if (aprons.length && detail < 2 && meta.h) {
    try { const A = apronTile(json, aprons, { H: (x, z) => heightAt(meta.h, x, z), segs: mentrySegs, holes, ox: (meta.tx || 0) * TILE, oz: (meta.tz || 0) * TILE, inFoot: footTest(foot), gone: S.gone });
      furniture.push(...A.furniture); if (out) out.apron = A; } catch (e) { console.warn('aprons: ' + (e && e.stack || e)); }
  }
  // abandoned survivor camps (camps.js): in the metro and on open ground, after everything else of the tile so they fit round it;
  // like the aprons only from the tile's data (the metro's walls and floors come with the physics both sides build), not the detail
  if (detail < 2 && meta.h) {
    try { const C = campTile({ tx: meta.tx || 0, tz: meta.tz || 0, ox: (meta.tx || 0) * TILE, oz: (meta.tz || 0) * TILE, H: (x, z) => heightAt(meta.h, x, z), cover: meta.cover || null, json, boundary: meta.boundary || null,
      phys: meta.physics !== false ? phys : null, holes, inFoot: footTest(foot), furniture, gone: S.gone });
      furniture.push(...C.furniture); if (out) out.camps = C.camps; } catch (e) { console.warn('camps: ' + (e && e.stack || e)); }
  }
  if (out && detail < 2 && meta.h) out.clips = floorClips(foot, meta.h, (meta.tx || 0) * TILE, (meta.tz || 0) * TILE);
  bridgeFoot(json, foot);                                  // (after the aprons: cars and benches may stand under an overpass, trees may not)
  const part = g.part(); const meshes = {}; for (const k in part.meshes) meshes['k:' + k] = part.meshes[k];
  for (const key in sets) { const pp = sets[key].part(); for (const k in pp.meshes) meshes['k:' + k + '|' + key] = pp.meshes[k]; }
  return meshes;
}

// Door leaves -> instance lists (added to a tile's instances). Each leaf remembers its slot (name, index) so the world can swing it.
// state.doors[id] = open angle in radians (0 = closed).
// Trees standing inside a building body (map data that overlaps a footprint) are removed from the tile's instances
// Road bridge decks as bodies in `foot` (like fam_metro's viaduct decks): the trees under them are dropped (with their trunks),
// instead of growing up through the deck. A rectangle per deck segment, half a metre longer at each end.
function bridgeFoot(json, foot) {
  for (const b of json.br || []) {
    const [cls, wdm, , walkdm, , , , pts] = b; const n = pts.length / 4; if (n < 2) continue;
    const fw = cls === 6 || cls === 7 || cls === 12, W2 = wdm / 20 + walkdm / 10 + (fw ? 0.12 : 0.3);
    for (let i = 0; i < n - 1; i++) {
      const x0 = pts[i * 4] / 10, z0 = pts[i * 4 + 1] / 10, x1 = pts[i * 4 + 4] / 10, z1 = pts[i * 4 + 5] / 10, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L, rx = -uz, rz = ux, nx = Math.ceil((L + 1) / GC), nz = Math.ceil(2 * W2 / GC);
      foot.push({ m: [ux, 0, rx, x0 - ux * 0.5 - rx * W2, 0, 1, 0, 0, uz, 0, rz, z0 - uz * 0.5 - rz * W2], nx, nz, f: new Uint8Array(nx * nz).fill(1) });
    }
  }
}
function footTest(foot) {
  const inv = foot.map((F) => { const m = F.m; return { ...F, ix: m[3], iz: m[11], ax: m[0], az: m[8], bx: m[2], bz: m[10] }; });
  return (x, z) => { for (const F of inv) { const dx = x - F.ix, dz = z - F.iz, lx = dx * F.ax + dz * F.az, lz = dx * F.bx + dz * F.bz, i = Math.floor(lx / GC), j = Math.floor(lz / GC); if (i >= 0 && j >= 0 && i < F.nx && j < F.nz && F.f[i + j * F.nx]) return true; } return false; };
}
// Terrain vertices inside a building that rise above its ground floor are pulled down under the floor: where a neighbour's levelled
// pad overlaps a footprint the ground would stick up through the rooms (the foundation, footDepth, hides the dip this leaves along
// the outside of the wall). Only the drawn mesh;
// the heights the game walks on are unchanged (floorAt ignores the terrain inside buildings).
function sinkUnderFloors(pos, foot) {
  let lo = Infinity; if (!foot || !foot.length) return lo;
  for (const F of foot) {
    if (F.y === undefined) continue;
    const m = F.m, ax = m[0], az = m[8], bx = m[2], bz = m[10], W = F.nx * GC, D = F.nz * GC;
    const inCell = (lx, lz) => { const i = Math.floor(lx / GC), j = Math.floor(lz / GC); return i >= 0 && j >= 0 && i < F.nx && j < F.nz && F.f[j * F.nx + i]; };
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;          // the body's box in tile metres
    for (const [u, v] of [[0, 0], [W, 0], [0, D], [W, D]]) { const x = m[3] + m[0] * u + m[2] * v, z = m[11] + m[8] * u + m[10] * v; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let j = Math.max(0, Math.ceil(z0 / CELL)); j <= Math.min(NS - 1, Math.floor(z1 / CELL)); j++) for (let i = Math.max(0, Math.ceil(x0 / CELL)); i <= Math.min(NS - 1, Math.floor(x1 / CELL)); i++) {
      const v = j * NS + i; if (pos[v * 3 + 1] <= F.y - 0.08) continue;
      const dx = i * CELL - m[3], dz = j * CELL - m[11], lx = dx * ax + dz * az, lz = dx * bx + dz * bz;
      if (inCell(lx, lz)) { pos[v * 3 + 1] = F.y - 0.08; lo = Math.min(lo, F.y - 0.08); }
    }
  }
  return lo;
}
// The terrain is a 2 m raster: next to a wall a triangle from a higher vertex outside can still rise through the floor (a wedge of
// ground in the room). Buildings with terrain that high round them get clip rectangles: the terrain shader drops every fragment
// inside the footprint above the ground floor. [cx, cz, ux, uz, hx, hz, y] * n in world metres (u: unit axis), MAX_CLIPS a tile.
const MAX_CLIPS = 32;                                    // (uniform space: the terrain shader also holds 64 holes)
function floorClips(foot, h, ox, oz) {
  const out = [], hits = [];
  for (const F of foot) {
    if (F.y === undefined) continue;
    const m = F.m, ax = m[0], az = m[8], bx = m[2], bz = m[10], W = F.nx * GC, D = F.nz * GC;
    const inCell = (lx, lz) => { const i = Math.floor(lx / GC), j = Math.floor(lz / GC); return i >= 0 && j >= 0 && i < F.nx && j < F.nz && F.f[j * F.nx + i]; };
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [u, v] of [[0, 0], [W, 0], [0, D], [W, D]]) { const x = m[3] + ax * u + bx * v, z = m[11] + az * u + bz * v; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    let hit = 0;                                         // how far a raster vertex within one step of the footprint rises above its floor
    for (let j = Math.max(0, Math.floor(z0 / CELL) - 1); j <= Math.min(NS - 1, Math.ceil(z1 / CELL) + 1); j++) for (let i = Math.max(0, Math.floor(x0 / CELL) - 1); i <= Math.min(NS - 1, Math.ceil(x1 / CELL) + 1); i++) {
      const e = h[(j + 1) * NA + i + 1] - F.y + 0.05; if (e <= hit) continue;
      const dx = i * CELL - m[3], dz = j * CELL - m[11], lx = dx * ax + dz * az, lz = dx * bx + dz * bz;
      if (inCell(lx, lz) || inCell(lx - CELL, lz) || inCell(lx + CELL, lz) || inCell(lx, lz - CELL) || inCell(lx, lz + CELL)) hit = e;
    }
    if (hit > 0) hits.push([hit, F]);
  }
  hits.sort((a, b) => b[0] - a[0]);                      // the worst first when a tile has more than MAX_CLIPS rectangles
  for (const [, F] of hits) {
    const m = F.m, ax = m[0], az = m[8], bx = m[2], bz = m[10];
    for (const [i0, j0, i1, j1] of rects(F.nx, F.nz, F.f)) {
      if (out.length / 7 >= MAX_CLIPS) return out;
      const u = (i0 + i1) / 2 * GC, v = (j0 + j1) / 2 * GC;
      out.push(+(m[3] + ax * u + bx * v + ox).toFixed(3), +(m[11] + az * u + bz * v + oz).toFixed(3), ax, az, (i1 - i0) * GC / 2, (j1 - j0) * GC / 2, F.y - 0.03);
    }
  }
  return out;
}
// trunk / post colliders [x, z, r] * n of the trees dropped above (same test)
export function dropColsInside(cols, foot) {
  if (!foot || !foot.length || !cols.length) return cols;
  const inside = footTest(foot), out = []; for (let i = 0; i < cols.length; i += 3) if (!inside(cols[i], cols[i + 1])) out.push(cols[i], cols[i + 1], cols[i + 2]); return out;
}
export function dropTreesInside(inst, foot) {
  if (!foot || !foot.length) return;
  const inside = footTest(foot);
  for (const k in inst) { if (!k.startsWith('tree_')) continue; const a = inst[k], keep = []; for (let i = 0; i < a.length; i += 8) if (!inside(a[i], a[i + 2])) for (let q = 0; q < 8; q++) keep.push(a[i + q]); if (keep.length !== a.length) inst[k] = new Float32Array(keep); }
}
// Furniture -> instance lists, with a mild per-item tint so repeated pieces differ (fabric, wood and paint shades)
const SOFT_FURN = new Set(['sofa', 'armchair', 'bed_double', 'floor_carpet', 'wall_carpet', 'sufa']);
const FABRIC = [[1.25, 0.72, 0.6], [0.72, 1.0, 0.72], [0.72, 0.82, 1.2], [1.1, 1.0, 0.8], [1.05, 0.7, 0.95], [0.9, 0.9, 0.9]];
export function addFurniture(inst, furniture) {
  const lists = {};
  for (let i = 0; i < furniture.length; i++) {
    const f = furniture[i], name = 'furn_' + f.n; const L = lists[name] || (lists[name] = []);
    const h = ((Math.round(f.p[0] * 13) * 73856093) ^ (Math.round(f.p[2] * 13) * 19349663)) >>> 0, a = (h % 1000) / 1000, b = ((h >>> 10) % 1000) / 1000;
    const v = 0.85 + a * 0.25; let c = f.apron ? [1, 1, 1] : [v * (0.96 + b * 0.08), v, v * (1.04 - b * 0.08)];      // terraces / car parks: even colours
    if (SOFT_FURN.has(f.n)) { const t = FABRIC[(h >>> 20) % FABRIC.length]; c = c.map((q, i) => q * t[i]); }       // fabric shades: rust, green, blue, sand, plum, grey
    L.push(f.p[0], f.p[1], f.p[2], f.yaw, 1, c[0], c[1], c[2]);
  }
  for (const k in lists) inst[k] = new Float32Array(lists[k]);
}
export function addLeaves(inst, leaves, state = {}) {
  const lists = {}, byId = new Map();
  for (const l of leaves) {
    if (!ensureDoorPart(l.name)) continue; const a = (state.doors && state.doors[l.id]) || 0; l.open = a; byId.set(l.id, l);
    const L = lists[l.name] || (lists[l.name] = inst[l.name] ? Array.from(inst[l.name]) : []);
    const [x, z, yaw, y, s] = leafPose(l, l.parent ? byId.get(l.parent) : null);
    l.idx = L.length / 8; L.push(x, y, z, yaw, s, 1, 1, 1);
  }
  for (const k in lists) inst[k] = new Float32Array(lists[k]);
}
// Where a leaf's instance stands at its open angle (l.open): [x, z, yaw, y, scale], tile-local. A wicket (l.parent) turns with its
// gate leaf (par) about the leaf's hinge, then swings by its own angle; l.p is its hinge with both shut. A sliding leaf (l.slide) does
// not turn: fully open (the angle LEAF_OPEN) it has run l.slide metres along its own x. A roller shutter (l.roll) rolls up: its top
// stays, it shrinks in height to the ROLL_KEEP m of its bottom bar under the box (the instance's scale is its height only: inst.js).
export const LEAF_OPEN = 1.62;                                     // gworld.js OPEN
export const ROLL_KEEP = 0.1;
export function leafPose(l, par) {
  const t = Math.min(1, Math.abs(l.open || 0) / LEAF_OPEN);
  if (l.roll) { const s = 1 - t * (1 - Math.min(1, ROLL_KEEP / (l.h || 2))); return [l.p[0], l.p[2], l.yaw, l.p[1] + (l.h || 2) * (1 - s), s]; }
  if (l.slide) return [l.p[0] + Math.cos(l.yaw) * t * l.slide, l.p[2] - Math.sin(l.yaw) * t * l.slide, l.yaw, l.p[1], 1];
  let x = l.p[0], z = l.p[2], yaw = l.yaw + l.sign * (l.open || 0);
  if (par) {
    const a = par.sign * (par.open || 0), c = Math.cos(a), s = Math.sin(a), dx = x - par.p[0], dz = z - par.p[2];   // a turn by a: (1, 0) -> (cos a, -sin a)
    x = par.p[0] + dx * c + dz * s; z = par.p[2] - dx * s + dz * c; yaw += a;
  }
  return [x, z, yaw, l.p[1], 1];
}
// Instanced objects of a tile (trees `t`, furniture `f`): { partName: Float32Array of [x, y, z, yaw, scale, r, g, b] per instance }, tile-local metres.
const PLOT_TREE = { big: 2, fruit: 7, thuja: 5, vine: 9, shrub: 8, poplar: 3, young: 6 };
// Yard trees of house plots (from the plot generator's own layout), appended as `t` records in tile-local decimetres.
function plotTrees(json, meta) {
  const out = [], arch = meta.archetypes || [];
  for (const r of json.hp || []) {
    const [ai, x, z, , a, W, D, seed, flags, verge] = r;
    let spots; try { spots = plotTreeSpots({ arch: arch[ai], W: W / 10, D: D / 10, seed, left: !!(flags & 1), right: !!(flags & 2), rear: !!(flags & 4), narrow: !!(flags & 8), gas: (flags >> 4) & 3, verge: verge / 10 }); } catch (e) { continue; }
    const ca = Math.cos(a / 1000), sa = Math.sin(a / 1000);
    for (const [lx, lz, k] of spots) {
      const c = PLOT_TREE[k]; if (c === undefined) continue;
      out.push(c, Math.round(x + (lx * ca - lz * sa) * 10), Math.round(z + (lx * sa + lz * ca) * 10), (seed + out.length * 31) & 255);
    }
  }
  return out;
}
// Trees kept of the world build's records, in percent per category (index as in instmap.js TREE_PATTERNS): the city's ~0.9 M
// street and park trees plus the yard trees were too many to draw; a fixed share is dropped by position, the same for the drawing
// and the trunk colliders (outdoor), so no tree is drawn without its trunk or the other way round. Big plane trees stay.
const TREE_KEEP = [90, 70, 55, 70, 70, 60, 45, 55, 45, 100];
export function treeKept(cat, xdm, zdm) { const k = TREE_KEEP[cat]; return k === undefined || k >= 100 || ((Math.imul(xdm, 73856093) ^ Math.imul(zdm, 19349663)) >>> 0) % 100 < k; }
function keptTrees(t) { const out = []; for (let i = 0; i < t.length; i += 4) if (treeKept(t[i], t[i + 1], t[i + 2])) out.push(t[i], t[i + 1], t[i + 2], t[i + 3]); return out; }
const STREET_LAMP = new Set([0, 1, 9]);          // furniture types that are lamps (s5green.go)
// lights (optional array): receives street-lamp light records [x, y, z, district, 1]
export function buildInstances(json, h, meta = {}, lights = null) {
  const lists = {}; const push = (name, x, y, z, yaw, sc, r, g, b) => { if (name) (lists[name] || (lists[name] = [])).push(x, y, z, yaw, sc, r, g, b); };
  const t = keptTrees(json.hp && json.hp.length ? (json.t || []).concat(plotTrees(json, meta)) : (json.t || []));
  for (let i = 0; i < t.length; i += 4) {
    const x = t[i + 1] / 10, z = t[i + 2] / 10, sd = t[i + 3]; const v = 0.86 + ((sd * 37) % 100) / 100 * 0.3;
    push(treePart(t[i], sd), x, heightAt(h, x, z) - 0.05, z, sd / 255 * 6.283, 0.82 + ((sd * 13) % 100) / 100 * 0.36, v * (0.94 + ((sd * 7) % 10) / 80), v, v * (0.9 + ((sd * 3) % 10) / 60));
  }
  const f = json.f || [];
  for (let i = 0; i < f.length; i += 4) {
    const x = f[i + 1] / 10, z = f[i + 2] / 10, name = furnPart(f[i], (f[i + 1] * 7 + f[i + 2]) & 1023); if (!name) continue;
    const y = heightAt(h, x, z) + 0.1;
    if (STREET_LAMP.has(f[i])) {                    // street lamps go dark with their district: part name tagged like kit materials
      const tag = powerTag(json, meta, x, z); push(name + '#' + tag, x, y, z, f[i + 3] / 1000, 1, 1, 1, 1);
      if (lights) lights.push(x, y + (f[i] === 9 ? 3.6 : 8.2), z, tag === 'g' ? -1 : +tag, 1);
    } else push(name, x, y, z, f[i + 3] / 1000, 1, 1, 1, 1);
  }
  const out = {}; for (const k in lists) out[k] = new Float32Array(lists[k]);
  return out;
}
// Far tiles carry their instanced objects as part of the static mesh, at the lightest detail level.
export function mergeInstances(g, inst) {
  for (const name in inst) {
    const a = inst[name]; const [base, tag] = name.split('#'); const part = getPart(base, 2); g.remap = tag !== undefined ? remapFor(tag) : null;
    for (let i = 0; i < a.length; i += 8) { g.push(M.mul(M.translate(a[i], a[i + 1], a[i + 2]), M.mul(M.rotY(a[i + 3]), M.scale(a[i + 4])))); g.add(part, [a[i + 5], a[i + 6], a[i + 7]]); g.pop(); }
    g.remap = null;
  }
}

// Outdoor gameplay records of a tile (tile-local metres): trunk / post colliders, bins (containers), water outlines, zombie spawn points
// along streets, parked cars (old game format: [x, z, road angle atan2(dz, dx), type]).
const TRUNK = [0.32, 0.26, 0.22, 0.14, 0.2, 0.12, 0.08, 0.14, 0];      // per tree category
export function outdoor(json, h, tx, tz) {
  const o = { cols: [], bins: [], water: [], zout: [], cars: [], pop: 0 }, H = (x, z) => heightAt(h, x, z);
  const t = keptTrees(json.t || []); for (let i = 0; i < t.length; i += 4) { const r = TRUNK[t[i]]; if (r) o.cols.push(t[i + 1] / 10, t[i + 2] / 10, r); }
  const f = json.f || []; for (let i = 0; i < f.length; i += 4) { const ty = f[i], x = f[i + 1] / 10, z = f[i + 2] / 10;
    if (ty === 8) o.bins.push(x, z, f[i + 3] / 1000); else if (ty <= 2 || ty === 6 || ty === 9) o.cols.push(x, z, 0.12); else if (ty === 7) o.cols.push(x, z, 0.5); }
  for (const w of json.w || []) { const ring = w[2], pts = []; for (let i = 0; i < ring.length; i += 3) pts.push(ring[i] / 10, ring[i + 1] / 10); o.water.push(pts); }
  let rs = (tx * 73856093) ^ (tz * 19349663); const rnd = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };
  for (const r of json.r || []) {
    const [cls, wdm, flags, , , P] = r; if (flags & 1 || flags & 4) continue; const w = wdm / 10;
    let carry = rnd() * 30;
    for (let i = 0; i + 5 < P.length; i += 3) {
      const x0 = P[i] / 10, z0 = P[i + 1] / 10, x1 = P[i + 3] / 10, z1 = P[i + 4] / 10, L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.5) continue;
      const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
      for (let s2 = carry; s2 < L; s2 += 14) {
        const x = x0 + ux * s2, z = z0 + uz * s2; if (x < 0 || z < 0 || x > TILE || z > TILE) continue;
        if (rnd() < 0.5) o.zout.push(x + (rnd() - 0.5) * w, z + (rnd() - 0.5) * w);
        if (cls <= 5 && w >= 5 && rnd() < 0.06) { const side = rnd() < 0.5 ? 1 : -1, off = w / 2 - 1.3; o.cars.push(x - uz * off * side, z + ux * off * side, Math.atan2(uz * side, ux * side), Math.floor(rnd() * 7)); }
      }
      carry = Math.max(0, carry - L);
    }
  }
  o.streets = []; for (const r of json.r || []) if (r[4]) { const P = r[5], pts = []; for (let i = 0; i < P.length; i += 3) pts.push(P[i] / 10, P[i + 1] / 10); o.streets.push({ n: r[4], pts }); }
  o.pop = Math.round(o.zout.length * 0.6);
  return o;
}
// Everything for one tile. Returns { terrain, meshes: { materialName: packed soup } }.
export function buildTile(bin, json, tx = 0, tz = 0, meta0 = {}, detail = 1) {
  const meta = { ...meta0, tx, tz, h: bin.h, cover: bin.cover };
  const out = {}; const ox = tx * TILE, oz = tz * TILE;
  buildWater(json, out);
  let cut = null;                                                           // metro entrance pits stay open through pavements and plazas
  try { const eh = mentryTile(tx, tz, (x, z) => heightAt(bin.h, x, z)).holes; if (eh && eh.length) { cut = eh.slice(); for (let i = 0; i < cut.length; i += 6) { cut[i] -= ox; cut[i + 1] -= oz; } } } catch (e) { /* no entrances */ }
  buildStreets(json, bin.h, out, ox, oz, cut);
  buildBridges(json, out, ox, oz);
  const meshes = {}; for (const k in out) if (out[k].count) meshes[k] = out[k].pack();
  const lamps = []; const inst = buildInstances(json, bin.h, meta, lamps); const kout = {};
  const kit = buildKit(json, meta, detail, inst, kout);
  dropTreesInside(inst, kout.foot);
  if (detail < 2) { addLeaves(inst, kout.leaves, meta.state); addFurniture(inst, kout.furniture); }
  let game = null;
  if (meta.physics !== false) { const od = outdoor(json, bin.h, tx, tz); od.cols = dropColsInside(od.cols, kout.foot); game = { ...kout.phys, furniture: kout.furniture, ...od, holes: kout.holes || [] }; }
  // terrain skirts (dropped 4 m at tile edges) must not hang into a shallow metro tunnel: stop them 0.2 m above its roof
  const terrain = buildTerrain(bin);
  terrain.minY = Math.min(terrain.minY, sinkUnderFloors(terrain.pos, kout.foot) - 4);
  if (json.mt && json.mt.a) { const P = terrain.pos, sk = NS * NS;
    for (let v = sk; v < sk + 4 * NS; v++) { const wx = P[v * 3] + ox, wz = P[v * 3 + 2] + oz; let top = -1e9;
      for (const w of json.mt.a) for (let j = 0; j < w.x.length; j++) { const dx = wx - w.x[j], dz = wz - w.z[j]; if (Math.abs(dx * w.tx[j] + dz * w.tz[j]) > 2.0) continue;   // along the tunnel: this sample's slice (twin bores sit far apart across it)
        if (Math.abs(-dx * w.tz[j] + dz * w.tx[j]) < (w.sep[j] || 0) / 2 + 3.75) top = Math.max(top, w.y[j] + (w.typ[j] === 1 ? 7.6 : 6.05)); }
      const edge = P[v * 3 + 1] + 4; if (top + 0.2 > P[v * 3 + 1] && top + 0.2 < edge + 0.5) P[v * 3 + 1] = Math.min(top + 0.2, edge); } }      // (a roof flush with the surface at a tunnel mouth: no drop)
  return { terrain, meshes, kit, inst, lights: new Float32Array([...kout.lights, ...lamps]), holes: kout.holes, clips: kout.clips || [], camps: kout.camps || [], game, tags: kout.tags, parts: { leaves: kout.leaves, switches: kout.switches, windows: kout.windows } };
}
