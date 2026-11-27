// Buildings: Soviet yellow-brick walk-up, 9-storey panel block with pierced concrete sun-screens, mahalla mosque with ribbed dome.
// Everything is built in a local facade frame (x along the facade, y up, z out of the wall) and placed with a matrix.
import * as THREE from 'three';
import { rng, canvasTex, fbm } from './util.js';

const PAINT = { white: [0.80, 0.80, 0.76], blue: [0.30, 0.46, 0.60], green: [0.27, 0.42, 0.31], brown: [0.33, 0.21, 0.14], cream: [0.76, 0.67, 0.47], grey: [0.5, 0.5, 0.48], teal: [0.12, 0.47, 0.48], rust: [0.42, 0.22, 0.13], pink: [0.74, 0.56, 0.5], sky: [0.55, 0.68, 0.76] };

// wall cell with a rectangular opening and reveals. zf: front plane, depth: reveal depth
function wallHole(g, x0, x1, y0, y1, ox0, ox1, oy0, oy1, zf, depth, rg, noBottom) {
  if (oy0 > y0) g.quad([x0, y0, zf], [x1, y0, zf], [x1, oy0, zf], [x0, oy0, zf]);
  if (oy1 < y1) g.quad([x0, oy1, zf], [x1, oy1, zf], [x1, y1, zf], [x0, y1, zf]);
  if (ox0 > x0) g.quad([x0, oy0, zf], [ox0, oy0, zf], [ox0, oy1, zf], [x0, oy1, zf]);
  if (ox1 < x1) g.quad([ox1, oy0, zf], [x1, oy0, zf], [x1, oy1, zf], [ox1, oy1, zf]);
  if (!(depth > 0)) return;
  const r = rg || g, zb = zf - depth;
  r.quad([ox0, oy0, zf], [ox0, oy0, zb], [ox0, oy1, zb], [ox0, oy1, zf]);
  r.quad([ox1, oy0, zb], [ox1, oy0, zf], [ox1, oy1, zf], [ox1, oy1, zb]);
  if (!noBottom) r.quad([ox0, oy0, zb], [ox0, oy0, zf], [ox1, oy0, zf], [ox1, oy0, zb]);
  r.quad([ox0, oy1, zf], [ox0, oy1, zb], [ox1, oy1, zb], [ox1, oy1, zf]);
}

function glassQuad(K, x0, x1, y0, y1, z, cell, mat = 'glass') {
  const u0 = (cell % 4) / 4 + 0.006, u1 = (cell % 4 + 1) / 4 - 0.006, v0 = Math.floor(cell / 4) / 2 + 0.01, v1 = Math.floor(cell / 4) / 2 + 0.49;
  K.g(mat).quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
}

// framed window: outer frame, vertical divisions, optional transom
function framed(K, x0, x1, y0, y1, zb, col, fw, divs, transom, cell, glassMat) {
  const p = K.g('paint').color(col[0], col[1], col[2]); const zt = zb + 0.065;
  p.box(x0, y0, zb, x0 + fw, y1, zt, 'b'); p.box(x1 - fw, y0, zb, x1, y1, zt, 'b');
  p.box(x0 + fw, y0, zb, x1 - fw, y0 + fw, zt, 'blr'); p.box(x0 + fw, y1 - fw, zb, x1 - fw, y1, zt, 'blr');
  for (const d of divs) { const x = x0 + (x1 - x0) * d; p.box(x - fw * 0.5, y0 + fw, zb, x + fw * 0.5, y1 - fw, zt - 0.01, 'bdu'); }
  if (transom) { const y = y0 + (y1 - y0) * transom; p.box(x0 + fw, y - fw * 0.45, zb, x1 - fw, y + fw * 0.45, zt - 0.012, 'blr'); }
  glassQuad(K, x0 + fw * 0.5, x1 - fw * 0.5, y0 + fw * 0.5, y1 - fw * 0.5, zb + 0.022, cell, glassMat);
}

function acUnit(K, x, y, z, R) {
  const w = 0.78, h = 0.54, d = 0.3;
  const g = K.g('ac');
  g.quad([x, y, z + d], [x + w, y, z + d], [x + w, y + h, z + d], [x, y + h, z + d], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const s = [[0.02, 0.02], [0.08, 0.02], [0.08, 0.08], [0.02, 0.08]];
  g.quad([x + w, y, z + d], [x + w, y, z], [x + w, y + h, z], [x + w, y + h, z + d], s);
  g.quad([x, y, z], [x, y, z + d], [x, y + h, z + d], [x, y + h, z], s);
  g.quad([x, y + h, z + d], [x + w, y + h, z + d], [x + w, y + h, z], [x, y + h, z], s);
  g.quad([x, y, z], [x + w, y, z], [x + w, y, z + d], [x, y, z + d], s);
  const m = K.g('metal').color(0.3, 0.3, 0.3);
  m.box(x + 0.08, y - 0.04, z, x + 0.12, y, z + d + 0.03); m.box(x + w - 0.12, y - 0.04, z, x + w - 0.08, y, z + d + 0.03);
  // condensate streak on the wall below
  if (R.chance(0.7)) { const sx = x + R.range(0.1, 0.6), sl = R.range(0.8, 2.4); K.g('stain').quad([sx - 0.14, y - sl, z + 0.012], [sx + 0.14, y - sl, z + 0.012], [sx + 0.14, y, z + 0.012], [sx - 0.14, y, z + 0.012], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
}

// ------------------------------------------------------------------ yellow-brick walk-up
export function brickBlock(K, M, o = {}) {
  K.use(M);
  const R = rng(o.seed || 5);
  const sections = o.sections || 4, bw = 3.0, sh = 3.0, storeys = o.storeys || 5, P = 1.0, D = 12, E = 1.0;
  const pattern = ['W', 'L', 'W', 'S', 'W', 'L', 'W'];
  const L = sections * pattern.length * bw + 2 * E, top = P + storeys * sh;
  const brick = K.g('brick'), conc = K.g('concrete');
  const lit = o.lit || {};
  // end margins + plinth
  brick.quad([0, P, 0], [E, P, 0], [E, top, 0], [0, top, 0]); brick.quad([L - E, P, 0], [L, P, 0], [L, top, 0], [L - E, top, 0]);
  const plinth = K.g('plinth');
  let bayIndex = 0;
  for (let s = 0; s < sections; s++) for (let b = 0; b < pattern.length; b++, bayIndex++) {
    const type = pattern[b], x0 = E + bayIndex * bw, x1 = x0 + bw;
    if (type !== 'S') plinth.box(x0 - (bayIndex === 0 ? E : 0), 0, -0.1, x1 + (bayIndex === sections * pattern.length - 1 ? E : 0), P, 0.07, 'bd' + (b === 4 ? '' : 'l') + (b === 2 ? '' : 'r'));
    if (type !== 'S' && R.chance(0.5)) { // basement vent
      K.g('dark').quad([x0 + 1.2, 0.35, 0.075], [x0 + 1.8, 0.35, 0.075], [x0 + 1.8, 0.65, 0.075], [x0 + 1.2, 0.65, 0.075]);
    }
    for (let f = 0; f < storeys; f++) {
      const y0 = P + f * sh, y1 = y0 + sh;
      const FR = rng((o.seed || 5) * 7919 + bayIndex * 131 + f * 17);
      const key = bayIndex + ':' + f;
      if (type === 'W') {
        const ox0 = x0 + 0.72, ox1 = x1 - 0.72, oy0 = y0 + 0.95, oy1 = y0 + 2.5;
        wallHole(brick, x0, x1, y0, y1, ox0, ox1, oy0, oy1, 0, 0.24);
        // red-brick inlay between storeys
        const col = FR.pick([PAINT.white, PAINT.white, PAINT.white, PAINT.blue, PAINT.brown, PAINT.cream]);
        const pvc = FR.chance(0.4);
        const cell = lit[key] !== undefined ? lit[key] : FR.int(0, 5);
        framed(K, ox0, ox1, oy0, oy1, -0.22, pvc ? PAINT.white : col, pvc ? 0.05 : 0.07, pvc ? [0.5] : [0.36], pvc ? 0 : 0.72, cell, lit[key] !== undefined ? 'glassLit' : 'glass');
        conc.box(ox0 - 0.06, oy0 - 0.07, -0.2, ox1 + 0.06, oy0, 0.06, 'b');
        K.g('lintel').box(ox0 - 0.12, oy1, -0.02, ox1 + 0.12, oy1 + 0.2, 0.025, 'b');
        if (f === 0 && FR.chance(0.75)) { // ground-floor grille
          const m = K.g('metal').color(0.16, 0.15, 0.14);
          for (let k = 0; k <= 8; k++) { const x = ox0 + ((ox1 - ox0) * k) / 8; m.box(x - 0.008, oy0, 0.02, x + 0.008, oy1, 0.036); }
          for (let k = 0; k <= 3; k++) { const y = oy0 + ((oy1 - oy0) * k) / 3; m.box(ox0, y - 0.008, 0.02, ox1, y + 0.008, 0.036); }
        }
        if (FR.chance(0.38)) acUnit(K, FR.chance(0.5) ? x0 + 0.02 : x1 - 0.8, oy0 - FR.range(0.75, 0.2), 0.03, FR);
        if (f > 0 && FR.chance(0.12)) { // satellite dish
          const dm = new THREE.Matrix4().compose(new THREE.Vector3(x0 + 0.4, oy1 + 0.1, 0.35), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, FR.range(-0.6, 0.6), 0)), new THREE.Vector3(1, 1, 0.25));
          K.g('paint').color(0.72, 0.72, 0.7).add(new THREE.SphereGeometry(0.33, 10, 5, 0, 6.283, 0, 1.1), dm);
        }
      } else if (type === 'L') {
        const ox0 = x0 + 0.2, ox1 = x1 - 0.2, oy0 = y0 + 0.14, oy1 = y0 + 2.8, dep = 1.3;
        const pmat = lit[key] !== undefined ? 'plasterLit' : 'plaster';
        wallHole(brick, x0, x1, y0, y1, ox0, ox1, oy0, oy1, 0, dep, K.g(pmat).color(...FR.pick([[0.78, 0.74, 0.64], [0.66, 0.74, 0.76], [0.8, 0.72, 0.62], [0.72, 0.76, 0.66]])));
        const pl = K.g(pmat);
        pl.quad([ox0, oy0, -dep], [ox1, oy0, -dep], [ox1, oy1, -dep], [ox0, oy1, -dep]);
        glassQuad(K, ox0 + 0.25, ox0 + 1.35, oy0 + 0.9, oy0 + 2.25, -dep + 0.02, lit[key] !== undefined ? lit[key] : FR.int(0, 5), lit[key] !== undefined ? 'glassLit' : 'glass');
        glassQuad(K, ox0 + 1.5, ox0 + 2.2, oy0 + 0.02, oy0 + 2.25, -dep + 0.02, 0);
        K.g('paint').color(...PAINT.white).box(ox0 + 1.38, oy0, -dep, ox0 + 1.47, oy0 + 2.3, -dep + 0.05, 'b');
        conc.box(ox0 - 0.2, y0 - 0.02, -0.1, ox1 + 0.2, oy0, 0.12, 'b');
        // parapet
        const pt = FR.int(0, 3), py1 = oy0 + 1.02;
        if (pt === 0) { K.g('brick').box(ox0, oy0, -0.16, ox1, py1, -0.03, 'lr'); conc.box(ox0, py1, -0.19, ox1, py1 + 0.05, 0.0, 'lr'); }
        else if (pt === 1) { K.g('sheet').color(...FR.pick([PAINT.blue, PAINT.green, PAINT.cream, PAINT.grey, PAINT.rust, PAINT.sky])).box(ox0, oy0, -0.07, ox1, py1, -0.04, 'lr'); }
        else if (pt === 2) { const m = K.g('metal').color(0.2, 0.2, 0.2); for (let k = 0; k <= 14; k++) { const x = ox0 + ((ox1 - ox0) * k) / 14; m.box(x - 0.008, oy0, -0.07, x + 0.008, py1, -0.054); } m.box(ox0, py1 - 0.02, -0.08, ox1, py1 + 0.02, -0.045);
          K.g('sheet').color(...FR.pick([PAINT.cream, PAINT.grey, PAINT.sky])).box(ox0, oy0 + 0.1, -0.1, ox1, py1 - 0.1, -0.085, 'lr'); }
        else { K.g('plaster').color(0.8, 0.76, 0.66).box(ox0, oy0, -0.16, ox1, py1, -0.03, 'lr'); }
        // glazing, different in every flat
        const gt = FR.int(0, 5);
        if (gt <= 1) { const c = FR.pick([PAINT.white, PAINT.blue, PAINT.green, PAINT.brown, PAINT.white]); const n = FR.int(3, 4); const divs = []; for (let k = 1; k < n; k++) divs.push(k / n);
          framed(K, ox0, ox1, py1 + 0.03, oy1, -0.13, c, 0.075, divs, 0.74, FR.int(0, 5)); }
        else if (gt === 2 || gt === 3) { framed(K, ox0, ox1, py1 + 0.03, oy1, -0.11, PAINT.white, 0.05, gt === 2 ? [0.5] : [0.33, 0.66], 0, FR.pick([0, 1, 3, 4])); }
        else if (gt === 4) { // open, with laundry
          const m = K.g('metal').color(0.25, 0.25, 0.25); m.box(ox0, oy1 - 0.4, -0.5, ox1, oy1 - 0.39, -0.49);
          const cl = K.g('cloth');
          for (let x = ox0 + 0.15; x < ox1 - 0.4; x += FR.range(0.35, 0.6)) { const w = FR.range(0.25, 0.5), h = FR.range(0.4, 0.9); cl.color(...FR.pick([[0.8, 0.8, 0.78], [0.6, 0.2, 0.18], [0.25, 0.35, 0.55], [0.8, 0.7, 0.3], [0.75, 0.78, 0.8], [0.2, 0.45, 0.4]]));
            cl.quad([x, oy1 - 0.4 - h, -0.49], [x + w, oy1 - 0.4 - h, -0.49], [x + w, oy1 - 0.4, -0.49], [x, oy1 - 0.4, -0.49]); }
        }
        if (FR.chance(0.3)) acUnit(K, FR.chance(0.5) ? x0 - 0.5 : x1 - 0.3, y0 + FR.range(0.3, 1.6), 0.03, FR);
      } else { // stairwell
        if (f === 0) {
          const dx0 = x0 + 0.85, dx1 = x1 - 0.85, dy0 = 0.45, dy1 = 2.75;
          wallHole(brick, x0, x1, P, y1, dx0, dx1, P, dy1, 0, 0.3, null, true);
          plinth.box(x0, 0, -0.1, dx0, P, 0.07, 'bd'); plinth.box(dx1, 0, -0.1, x1, P, 0.07, 'bd');
          K.g('door').quad([dx0, dy0, -0.28], [dx1, dy0, -0.28], [dx1, dy1, -0.28], [dx0, dy1, -0.28], [[0, 0], [1, 0], [1, 1], [0, 1]]);
          conc.box(dx0 - 0.5, 0, 0.0, dx1 + 0.5, 0.15, 1.5, 'bd'); conc.box(dx0 - 0.5, 0.15, 0.0, dx1 + 0.5, 0.3, 1.15, 'bd'); conc.box(dx0 - 0.5, 0.3, -0.3, dx1 + 0.5, 0.45, 0.8, 'bd');
          conc.box(dx0 - 0.7, 2.95, -0.05, dx1 + 0.7, 3.1, 1.7, 'b');                // canopy slab
          const m = K.g('metal').color(0.2, 0.22, 0.2); m.tube([dx0 - 0.55, 0.3, 1.5], [dx0 - 0.55, 2.95, 1.5], 0.03, 0.03, 6); m.tube([dx1 + 0.55, 0.3, 1.5], [dx1 + 0.55, 2.95, 1.5], 0.03, 0.03, 6);
          (o.entrances || []).push(new THREE.Vector3((dx0 + dx1) / 2, 0, 0).applyMatrix4(M));
          (o.lanterns || []).push(new THREE.Vector3(dx1 + 0.35, 2.3, 0.0).applyMatrix4(M));
        } else {
          const ox0 = x0 + 0.9, ox1 = x1 - 0.9, oy0 = y0 + 1.25, oy1 = y0 + 2.7;
          wallHole(brick, x0, x1, y0, y1, ox0, ox1, oy0, oy1, 0, 0.2);
          framed(K, ox0, ox1, oy0, oy1, -0.18, PAINT.white, 0.06, [0.5], 0.5, FR.pick([0, 0, 3]));
          conc.box(ox0 - 0.05, oy0 - 0.06, -0.16, ox1 + 0.05, oy0, 0.05, 'b');
        }
      }
    }
    // downpipes between sections
    if (b === 0 && s > 0) { const m = K.g('metal').color(0.32, 0.3, 0.27); m.tube([x0, 0.3, 0.09], [x0, top, 0.09], 0.055, 0.055, 6); }
  }
  // gas pipe along the first floor - a Tashkent signature
  { const m = K.g('metal').color(0.72, 0.58, 0.12); m.tube([0.2, P + 2.95, 0.12], [L - 0.2, P + 2.95, 0.12], 0.035, 0.035, 6);
    for (let s = 0; s < sections; s++) { const x = E + (s * 7 + 3) * bw + 0.5; m.tube([x, P + 2.95, 0.12], [x, 1.2, 0.12], 0.028, 0.028, 5); } }
  // cornice + parapet
  brick.box(0, top, -0.02, L, top + 0.12, 0.06, 'bd'); brick.box(0, top + 0.12, -0.02, L, top + 0.24, 0.12, 'bd'); conc.box(-0.05, top + 0.24, -0.4, L + 0.05, top + 0.36, 0.2, 'b');
  brick.box(0, top + 0.36, -0.3, L, top + 1.0, 0.0, 'bd'); K.g('metal').color(0.35, 0.34, 0.32).box(-0.03, top + 1.0, -0.34, L + 0.03, top + 1.04, 0.04);
  // body: gables, back, roof
  brick.quad([0, 0, -D], [0, 0, 0], [0, top + 1, 0], [0, top + 1, -D]); brick.quad([L, 0, 0], [L, 0, -D], [L, top + 1, -D], [L, top + 1, 0]);
  brick.quad([L, 0, -D], [0, 0, -D], [0, top + 1, -D], [L, top + 1, -D]);
  K.g('roof').quad([0, top + 0.5, 0], [L, top + 0.5, 0], [L, top + 0.5, -D], [0, top + 0.5, -D]);
  for (let s = 0; s < sections; s++) { const x = E + (s * 7 + 3.5) * bw; brick.box(x - 0.6, top + 0.5, -6.5, x + 0.6, top + 2.0, -5.3, 'd'); conc.box(x - 0.7, top + 2.0, -6.6, x + 0.7, top + 2.1, -5.2);
    const m = K.g('metal').color(0.2, 0.2, 0.2); const ax = x + R.range(-6, 6); m.tube([ax, top + 0.5, -3], [ax, top + R.range(3, 4.6), -3], 0.02, 0.012, 4); m.box(ax - 0.6, top + 3.0, -3.01, ax + 0.6, top + 3.02, -2.99); m.box(ax - 0.4, top + 2.6, -3.01, ax + 0.4, top + 2.62, -2.99); }
  return { L, top };
}

// ------------------------------------------------------------------ pierced concrete sun-screen (panjara)
export function screenGeometry(w, h, depth) {
  const sh = new THREE.Shape();
  sh.moveTo(-w / 2, -h / 2); sh.lineTo(w / 2, -h / 2); sh.lineTo(w / 2, h / 2); sh.lineTo(-w / 2, h / 2); sh.closePath();
  const nx = 3, ny = 5, cw = (w - 0.1) / nx, ch = (h - 0.1) / ny;
  const star = (cx, cy, r1, r2, n, rot) => { const p = new THREE.Path(); for (let k = 0; k < n * 2; k++) { const a = rot - (k / (n * 2)) * Math.PI * 2, r = k % 2 ? r2 : r1; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; if (k === 0) p.moveTo(x, y); else p.lineTo(x, y); } p.closePath(); return p; };
  // four-pointed star openings leave X-shaped ribs between them: reads as a diagonal lattice from across the yard
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const cx = -w / 2 + 0.05 + (i + 0.5) * cw, cy = -h / 2 + 0.05 + (j + 0.5) * ch;
    const p = new THREE.Path(); const rx = cw * 0.46, ry = ch * 0.46, q = 0.17;
    const pts = [[rx, 0], [rx * q, -ry * q], [0, -ry], [-rx * q, -ry * q], [-rx, 0], [-rx * q, ry * q], [0, ry], [rx * q, ry * q]];
    pts.forEach((pt, k) => (k ? p.lineTo(cx + pt[0], cy + pt[1]) : p.moveTo(cx + pt[0], cy + pt[1]))); p.closePath(); sh.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
  // planar uvs in metres
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2 + pos.getZ(i), pos.getY(i) / 2);
  return g;
}

// ------------------------------------------------------------------ 9-storey panel block
export function panelBlock(K, M, o = {}) {
  K.use(M);
  const bw = 3.2, sh = 2.9, storeys = 9, P = 1.2, D = 12, E = 0.6;
  const pattern = ['L', 'L', 'W', 'W', 'L', 'L'];
  const sections = o.sections || 3, nb = sections * pattern.length;
  const L = nb * bw + 2 * E, top = P + storeys * sh;
  const lit = o.lit || {};
  const panel = K.g('panel'), joint = K.g('dark'), conc = K.g('concrete');
  const screens = [];
  // backing plane (the dark of the joints)
  joint.quad([0, 0, 0], [E, 0, 0], [E, top, 0], [0, top, 0]); joint.quad([L - E, 0, 0], [L, 0, 0], [L, top, 0], [L - E, top, 0]); joint.quad([E, 0, 0], [L - E, 0, 0], [L - E, P, 0], [E, P, 0]);
  K.g('plinth').box(0, 0, 0, L, P, 0.1, 'bd');
  panel.box(0, P, 0, E - 0.01, top, 0.06, 'b'); panel.box(L - E + 0.01, P, 0, L, top, 0.06, 'b');
  for (let b = 0; b < nb; b++) {
    const type = pattern[b % pattern.length], x0 = E + b * bw, x1 = x0 + bw;
    for (let f = 0; f < storeys; f++) {
      const y0 = P + f * sh, y1 = y0 + sh;
      const FR = rng((o.seed || 3) * 104729 + b * 271 + f * 29);
      const key = b + ':' + f;
      if (type === 'W') {
        const ox0 = x0 + 0.7, ox1 = x1 - 0.7, oy0 = y0 + 0.85, oy1 = y0 + 2.35;
        wallHole(panel, x0 + 0.012, x1 - 0.012, y0 + 0.012, y1 - 0.012, ox0, ox1, oy0, oy1, 0.06, 0.26);
        wallHole(joint, x0, x1, y0, y1, ox0, ox1, oy0, oy1, 0, 0);
        framed(K, ox0, ox1, oy0, oy1, -0.19, PAINT.white, 0.055, FR.chance(0.5) ? [0.33, 0.66] : [0.4], FR.chance(0.5) ? 0.7 : 0, lit[key] !== undefined ? lit[key] : FR.int(0, 5), lit[key] !== undefined ? 'glassLit' : 'glass');
        conc.box(ox0 - 0.05, oy0 - 0.06, -0.15, ox1 + 0.05, oy0, 0.11, 'b');
        if (FR.chance(0.3)) acUnit(K, FR.chance(0.5) ? x0 + 0.03 : x1 - 0.81, oy0 - FR.range(0.7, 0.3), 0.06, FR);
        if (f === 0 && (b % 6) === 2 && !o.lod) { // entrance under the first window column of each section
          conc.box(x0 + 0.2, 3.3, 0.06, x1 - 0.2, 3.45, 2.0, 'b');
          K.g('door').quad([x0 + 0.9, 0.2, 0.065], [x1 - 0.9, 0.2, 0.065], [x1 - 0.9, 2.5, 0.065], [x0 + 0.9, 2.5, 0.065], [[0, 0], [1, 0], [1, 1], [0, 1]]);
          conc.box(x0 + 0.4, 0, 0.06, x1 - 0.4, 0.2, 1.6, 'bd');
        }
      } else {
        const ox0 = x0 + 0.13, ox1 = x1 - 0.13, oy0 = y0 + 0.02, oy1 = y1 - 0.24, dep = 1.4;
        // piers and slab band stand proud of the wall; the loggia is a real recess
        const pmat = lit[key] !== undefined ? 'plasterLit' : 'plaster';
        wallHole(panel, x0 + 0.012, x1 - 0.012, y0, y1 - 0.012, ox0, ox1, oy0, oy1, 0.06, dep + 0.06, K.g(pmat).color(...FR.pick([[0.74, 0.72, 0.66], [0.62, 0.7, 0.72], [0.76, 0.7, 0.6], [0.7, 0.74, 0.68]])));
        wallHole(joint, x0, x1, y0, y1, ox0, ox1, oy0, oy1, 0, 0);
        K.g(pmat).quad([ox0, oy0, -dep], [ox1, oy0, -dep], [ox1, oy1, -dep], [ox0, oy1, -dep]);
        glassQuad(K, ox0 + 0.2, ox0 + 1.5, oy0 + 0.85, oy0 + 2.2, -dep + 0.02, lit[key] !== undefined ? lit[key] : FR.int(0, 5), lit[key] !== undefined ? 'glassLit' : 'glass');
        glassQuad(K, ox0 + 1.7, ox0 + 2.45, oy0 + 0.02, oy0 + 2.2, -dep + 0.02, 0);
        conc.box(x0, y1 - 0.24, -0.05, x1, y1 - 0.02, 0.16, 'b');           // slab edge
        const mid = (ox0 + ox1) / 2;
        const left = ((f + Math.floor(b / 1)) % 2) === 0;
        const sx0 = left ? ox0 : mid, sx1 = left ? mid : ox1, px0 = left ? mid : ox0, px1 = left ? ox1 : mid;
        if (!o.lod) screens.push(new THREE.Matrix4().makeTranslation((sx0 + sx1) / 2, (oy0 + oy1) / 2, 0.02));
        else K.g('screen').box(sx0, oy0, 0.02, sx1, oy1, 0.1, 'b');
        // solid parapet with a relief medallion on the other half
        const pp = K.g('parapet'); const py1 = oy0 + 1.05, pm = (px0 + px1) / 2, pym = oy0 + 0.53;
        pp.box(px0, oy0, 0.0, px1, py1, 0.09, 'b');
        if (!o.lod) { pp.box(px0 + 0.12, oy0 + 0.12, 0.09, px1 - 0.12, oy0 + 0.17, 0.12, 'b'); pp.box(px0 + 0.12, py1 - 0.17, 0.09, px1 - 0.12, py1 - 0.12, 0.12, 'b');
          pp.box(px0 + 0.12, oy0 + 0.17, 0.09, px0 + 0.17, py1 - 0.17, 0.12, 'b'); pp.box(px1 - 0.17, oy0 + 0.17, 0.09, px1 - 0.12, py1 - 0.17, 0.12, 'b');
          const dm = new THREE.Matrix4().compose(new THREE.Vector3(pm, pym, 0.09), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4), new THREE.Vector3(1, 1, 1));
          const prev = K.m; K.use(M.clone().multiply(dm)); K.g('parapet').box(-0.2, -0.2, 0, 0.2, 0.2, 0.035, 'b'); K.use(prev); }
        conc.box(px0, py1, -0.02, px1, py1 + 0.045, 0.12, 'b');
        // residents' glazing in the open half
        const gt = FR.int(0, 9);
        if (gt < 6) { const c = gt < 2 ? FR.pick([PAINT.blue, PAINT.green, PAINT.brown, PAINT.white]) : PAINT.white;
          framed(K, px0, px1, py1 + 0.05, oy1, -0.14, c, gt < 2 ? 0.07 : 0.05, gt % 2 ? [0.5] : [], gt < 2 ? 0.7 : 0, FR.int(0, 5)); }
        if (FR.chance(0.45)) glassQuad(K, sx0, sx1, oy0, oy1, -0.14, FR.pick([0, 1, 2, 4]));
        if (gt >= 8 && !o.lod) { const cl = K.g('cloth'); for (let x = px0 + 0.1; x < px1 - 0.4; x += FR.range(0.35, 0.55)) { const w = FR.range(0.25, 0.45), h = FR.range(0.4, 0.8); cl.color(...FR.pick([[0.8, 0.8, 0.78], [0.6, 0.2, 0.18], [0.25, 0.35, 0.55], [0.8, 0.7, 0.3]])); cl.quad([x, oy1 - 0.3 - h, -0.4], [x + w, oy1 - 0.3 - h, -0.4], [x + w, oy1 - 0.3, -0.4], [x, oy1 - 0.3, -0.4]); } }
        if (FR.chance(0.22) && !o.lod) acUnit(K, x0 - 0.3, y0 + FR.range(0.2, 1.4), 0.07, FR);
      }
    }
  }
  // gables: panel grid
  for (const side of [0, 1]) {
    const gm = new THREE.Matrix4().makeRotationY(side ? Math.PI / 2 : -Math.PI / 2); gm.setPosition(side ? L : 0, 0, side ? 0 : -D);
    K.use(M.clone().multiply(gm));
    K.g('dark').quad([0, 0, 0], [D, 0, 0], [D, top, 0], [0, top, 0]);
    K.g('plinth').box(0, 0, 0, D, P, 0.1, 'bd');
    for (let f = 0; f < storeys; f++) for (let c = 0; c < 4; c++) K.g('panel').box(c * (D / 4) + 0.012, P + f * sh + 0.012, 0, (c + 1) * (D / 4) - 0.012, P + (f + 1) * sh - 0.012, 0.06, 'b');
    K.use(M);
  }
  panel.quad([L, 0, -D], [0, 0, -D], [0, top, -D], [L, top, -D]);
  // roof: parapet, lift houses, antennas
  conc.box(-0.08, top, -D - 0.08, L + 0.08, top + 0.25, 0.2, 'd'); panel.box(0, top + 0.25, -0.25, L, top + 1.0, 0.06, 'd');
  panel.box(0, top + 0.25, -D, 0.25, top + 1.0, 0, 'd'); panel.box(L - 0.25, top + 0.25, -D, L, top + 1.0, 0, 'd');
  K.g('roof').quad([0, top + 0.3, 0], [L, top + 0.3, 0], [L, top + 0.3, -D], [0, top + 0.3, -D]);
  const R = rng(o.seed || 3);
  for (let s = 0; s < sections; s++) { const x = E + (s * 6 + 3) * bw; panel.box(x - 2.2, top + 0.3, -8, x + 2.2, top + 3.1, -4, 'd'); conc.box(x - 2.35, top + 3.1, -8.15, x + 2.35, top + 3.25, -3.85);
    const m = K.g('metal').color(0.2, 0.2, 0.2); const ax = x + R.range(-7, 7); m.tube([ax, top + 0.3, -2.5], [ax, top + R.range(4, 6.5), -2.5], 0.025, 0.012, 4); m.box(ax - 0.7, top + 3.6, -2.51, ax + 0.7, top + 3.62, -2.49); }
  return { L, top, screens };
}

// ------------------------------------------------------------------ mosque: brick body, tiled portal, ribbed turquoise dome, minaret
export function domeGeometry(R, ribs = 32) {
  const prof = [[1.0, 0], [1.065, 0.16], [1.075, 0.32], [1.03, 0.5], [0.92, 0.68], [0.75, 0.85], [0.54, 1.0], [0.32, 1.12], [0.12, 1.21], [0.0, 1.26]];
  const curve = new THREE.SplineCurve(prof.map((p) => new THREE.Vector2(p[0], p[1])));
  const NP = 30, NS = ribs * 8;
  const pts = curve.getPoints(NP);
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= NP; j++) for (let i = 0; i <= NS; i++) {
    const th = (i / NS) * Math.PI * 2;
    const rib = 1 + 0.055 * Math.abs(Math.cos((ribs * th) / 2)) * Math.min(1, pts[j].x * 3);
    const r = pts[j].x * R * rib;
    pos.push(Math.cos(th) * r, pts[j].y * R, Math.sin(th) * r); uv.push((i / NS) * ribs, j / NP * 6);
  }
  for (let j = 0; j < NP; j++) for (let i = 0; i < NS; i++) { const a = j * (NS + 1) + i, b = a + 1, c = a + NS + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function tileTextures() {
  // glazed turquoise tile for the dome
  const dome = canvasTex(256, 256, (c, w, h) => {
    const R = rng(9);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
      const t = R(); const col = t < 0.72 ? [0 + R() * 10, 168 + R() * 26, 164 + R() * 24] : t < 0.9 ? [0, 132 + R() * 20, 158 + R() * 20] : [26, 196, 186];
      c.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`; c.fillRect(x * 64 + (y % 2) * 32 - 64, y * 32, 64, 32); c.fillRect(x * 64 + (y % 2) * 32 + 192, y * 32, 64, 32);
    }
    c.strokeStyle = 'rgba(10,60,66,0.55)'; c.lineWidth = 1.5;
    for (let y = 0; y <= 8; y++) { c.beginPath(); c.moveTo(0, y * 32); c.lineTo(w, y * 32); c.stroke(); for (let x = 0; x <= 4; x++) { const xx = x * 64 + (y % 2) * 32; c.beginPath(); c.moveTo(xx, y * 32); c.lineTo(xx, y * 32 + 32); c.stroke(); } }
  }, { repeat: true });
  // geometric band: cobalt / turquoise / white on brick
  const band = canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#17487c'; c.fillRect(0, 0, w, h);
    const n = 8, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
      const cx = i * s + s / 2, cy = j * s + s / 2;
      c.save(); c.translate(cx, cy);
      c.fillStyle = '#19a8a0'; c.beginPath(); for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.283, r = k % 2 ? s * 0.26 : s * 0.46; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); c.fill();
      c.fillStyle = '#e9e2cf'; c.beginPath(); for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283 + 0.39, r = k % 2 ? s * 0.1 : s * 0.2; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); c.fill();
      c.restore();
      c.fillStyle = '#d7a640'; c.fillRect(i * s - 3, j * s - 3, 6, 6);
    }
    c.fillStyle = '#e9e2cf'; c.fillRect(0, 0, w, 7); c.fillRect(0, h - 7, w, 7);
  }, { repeat: true });
  return { dome, band };
}

export function mosque(K, M, extra) {
  K.use(M);
  // local frame: x across, z towards the street (portal faces +z)
  const brick = K.g('mbrick'), tile = K.g('tileBand'), dark = K.g('dark');
  const W = 46, Dp = 34, Hh = 10.5;
  brick.box(-W / 2, 0, -Dp, W / 2, Hh, 0, 'd');
  K.g('concrete').box(-W / 2 - 0.2, Hh, -Dp - 0.2, W / 2 + 0.2, Hh + 0.3, 0.2, 'd');
  // arched niches along the wings
  for (let i = 0; i < 8; i++) { const sgn = i < 4 ? -1 : 1, k = i % 4; const cx = sgn * (9.2 + k * 4.4);
    const sh = new THREE.Shape(); const w = 1.35, h0 = 4.2; sh.moveTo(-w, 0); sh.lineTo(w, 0); sh.lineTo(w, h0); sh.quadraticCurveTo(w * 0.9, h0 + 1.9, 0, h0 + 2.6); sh.quadraticCurveTo(-w * 0.9, h0 + 1.9, -w, h0); sh.closePath();
    const g = new THREE.ShapeGeometry(sh, 8); K.g('dark').add(g, new THREE.Matrix4().makeTranslation(cx, 1.6, 0.02));
    tile.box(cx - 1.7, 8.6, 0, cx + 1.7, 9.5, 0.06, 'b');
  }
  // pishtaq portal
  const pw = 13, ph = 15.5;
  { const sh = new THREE.Shape(); sh.moveTo(-pw / 2, 0); sh.lineTo(pw / 2, 0); sh.lineTo(pw / 2, ph); sh.lineTo(-pw / 2, ph); sh.closePath();
    const a = new THREE.Path(); const w = 3.6, h0 = 6.6; a.moveTo(-w, 0); a.lineTo(-w, h0); a.quadraticCurveTo(-w * 0.92, h0 + 4.0, 0, h0 + 5.4); a.quadraticCurveTo(w * 0.92, h0 + 4.0, w, h0); a.lineTo(w, 0); a.closePath(); sh.holes.push(a);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 2.4, bevelEnabled: false, curveSegments: 10 });
    const pos = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + pos.getZ(i)) / 2.2, pos.getY(i) / 2.2);
    brick.add(g);
    // tile frame around the arch + inscription band
    tile.box(-pw / 2 + 0.5, ph - 2.3, 2.4, pw / 2 - 0.5, ph - 0.7, 2.46, 'b');
    tile.box(-pw / 2 + 0.5, 0.6, 2.4, -pw / 2 + 1.6, ph - 2.3, 2.46, 'b'); tile.box(pw / 2 - 1.6, 0.6, 2.4, pw / 2 - 0.5, ph - 2.3, 2.46, 'b');
    K.g('tileBand').quad([-3.6, 0, 0.3], [3.6, 0, 0.3], [3.6, 12, 0.3], [-3.6, 12, 0.3]);
    dark.quad([-1.6, 0, 0.34], [1.6, 0, 0.34], [1.6, 4.4, 0.34], [-1.6, 4.4, 0.34]);
  }
  // drum + dome
  const dz = -17, dr = 8.2;
  { const g = new THREE.CylinderGeometry(dr, dr, 5.5, 48, 1, true); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 12, uv.getY(i) * 1.0);
    K.g('tileBand').add(g, new THREE.Matrix4().makeTranslation(0, Hh + 2.75, dz));
    const g2 = new THREE.CylinderGeometry(dr + 0.25, dr + 0.25, 0.5, 48); K.g('mbrick').add(g2, new THREE.Matrix4().makeTranslation(0, Hh + 0.25, dz)); }
  extra.push({ geo: domeGeometry(dr, 32), mat: 'dome', m: M.clone().multiply(new THREE.Matrix4().makeTranslation(0, Hh + 5.5, dz)) });
  extra.push({ geo: new THREE.ConeGeometry(0.22, 2.6, 8), mat: 'gold', m: M.clone().multiply(new THREE.Matrix4().makeTranslation(0, Hh + 5.5 + dr * 1.26 + 1.2, dz)) });
  extra.push({ geo: new THREE.SphereGeometry(0.42, 12, 8), mat: 'gold', m: M.clone().multiply(new THREE.Matrix4().makeTranslation(0, Hh + 5.5 + dr * 1.26 + 0.5, dz)) });
  // minaret (right of the portal as seen from the street)
  const mx = 17.5, mz = 4, mh = 23;
  { const add = (name, g, y, x = mx, z = mz) => K.g(name).add(g, new THREE.Matrix4().makeTranslation(x, y, z));
    const shaft = new THREE.CylinderGeometry(1.25, 1.75, mh, 24, 1, true); { const uv = shaft.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5, uv.getY(i) * 10); }
    add('mbrick', shaft, mh / 2);
    for (const [y, r, hh] of [[6, 1.63, 1.1], [13, 1.46, 1.1], [19.5, 1.32, 1.4]]) { const b = new THREE.CylinderGeometry(r - 0.02, r + 0.04, hh, 24, 1, true); const uv = b.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i)); add('tileBand', b, y); }
    add('mbrick', new THREE.CylinderGeometry(1.95, 1.25, 1.3, 24), mh + 0.65);
    add('concrete', new THREE.CylinderGeometry(2.0, 2.0, 0.25, 24), mh + 1.42);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283; add('mbrick', new THREE.CylinderGeometry(0.14, 0.14, 2.2, 6), mh + 2.65, mx + Math.cos(a) * 1.5, mz + Math.sin(a) * 1.5); }
    add('dark', new THREE.CylinderGeometry(1.0, 1.0, 2.2, 12), mh + 2.65);
    add('mbrick', new THREE.CylinderGeometry(1.75, 1.75, 0.5, 24), mh + 4.0);
    extra.push({ geo: domeGeometry(1.5, 12), mat: 'dome', m: M.clone().multiply(new THREE.Matrix4().makeTranslation(mx, mh + 4.25, mz)) });
    extra.push({ geo: new THREE.ConeGeometry(0.08, 1.3, 6), mat: 'gold', m: M.clone().multiply(new THREE.Matrix4().makeTranslation(mx, mh + 4.25 + 1.9 + 0.6, mz)) });
  }
}

// window atlas: 4x2 cells of what is behind the glass (6 unlit looks, 2 that are lit at night)
export function glassTextures() {
  const paint = (lit) => (c, w, h) => {
    const cw = w / 4, ch = h / 2; const R = rng(21);
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    for (let cell = 0; cell < 8; cell++) {
      const x = (cell % 4) * cw, y = (1 - Math.floor(cell / 4)) * ch;    // v flipped: row 0 is the bottom half of the canvas
      c.save(); c.beginPath(); c.rect(x, y, cw, ch); c.clip(); c.translate(x, y);
      if (!lit) {
        const g = c.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, '#0d1216'); g.addColorStop(1, '#1b1f20'); c.fillStyle = g; c.fillRect(0, 0, cw, ch);
        if (cell === 1 || cell === 6) { c.fillStyle = 'rgba(205,200,186,0.82)'; c.fillRect(0, 0, cw * 0.66, ch); for (let k = 0; k < 14; k++) { c.fillStyle = `rgba(120,116,104,${0.12 + 0.18 * R()})`; c.fillRect(k * cw * 0.05, 0, cw * 0.016, ch); } }
        if (cell === 2) { c.fillStyle = 'rgba(160,128,84,0.9)'; c.fillRect(0, 0, cw * 0.3, ch); c.fillRect(cw * 0.72, 0, cw * 0.28, ch); for (let k = 0; k < 6; k++) { c.fillStyle = 'rgba(70,50,30,0.25)'; c.fillRect(k * cw * 0.05, 0, 3, ch); c.fillRect(cw * 0.72 + k * cw * 0.05, 0, 3, ch); } }
        if (cell === 3) { for (let k = 0; k < 14; k++) { c.fillStyle = k % 2 ? 'rgba(190,186,170,0.85)' : 'rgba(110,108,98,0.85)'; c.fillRect(0, k * ch * 0.045, cw, ch * 0.045); } }
        if (cell === 4) { for (let k = 0; k < 160; k++) { const v = 130 + R() * 100; c.fillStyle = `rgba(${v},${v},${v + 6},0.9)`; c.beginPath(); const px = R() * cw, py = R() * ch; c.moveTo(px, py); c.lineTo(px + R() * 60 - 30, py + R() * 60 - 30); c.lineTo(px + R() * 60 - 30, py + R() * 60 - 30); c.fill(); } }
        if (cell === 5 || cell === 7) { c.fillStyle = 'rgba(190,196,190,0.5)'; c.fillRect(0, 0, cw, ch * 0.72); c.fillStyle = '#243018'; for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(cw * (0.15 + k * 0.23), ch * 0.82, cw * 0.09, 0, 6.283); c.fill(); } c.fillStyle = '#4a3020'; c.fillRect(0, ch * 0.9, cw, ch * 0.1); }
      } else if (cell === 6) {
        const g = c.createRadialGradient(cw * 0.6, ch * 0.4, 4, cw * 0.6, ch * 0.45, cw * 0.9); g.addColorStop(0, '#ffd28a'); g.addColorStop(0.5, '#e08a32'); g.addColorStop(1, '#5a2a08'); c.fillStyle = g; c.fillRect(0, 0, cw, ch);
        for (let k = 0; k < 14; k++) { c.fillStyle = `rgba(60,24,6,${0.15 + 0.3 * R()})`; c.fillRect(k * cw * 0.05, 0, cw * 0.018, ch); }
        c.fillStyle = 'rgba(20,8,2,0.75)'; c.fillRect(cw * 0.68, 0, cw * 0.32, ch);
      } else if (cell === 7) {
        const g = c.createRadialGradient(cw * 0.35, ch * 0.7, 3, cw * 0.4, ch * 0.6, cw * 0.8); g.addColorStop(0, '#ffe7b0'); g.addColorStop(0.35, '#c08a40'); g.addColorStop(1, '#1c1206'); c.fillStyle = g; c.fillRect(0, 0, cw, ch);
        c.fillStyle = 'rgba(8,6,2,0.9)'; for (let k = 0; k < 4; k++) { c.beginPath(); c.arc(cw * (0.15 + k * 0.23), ch * 0.82, cw * 0.09, 0, 6.283); c.fill(); } c.fillRect(0, ch * 0.9, cw, ch * 0.1);
      }
      c.restore();
    }
  };
  return { map: canvasTex(1024, 512, paint(false)), emissive: canvasTex(1024, 512, paint(true)) };
}

export function acTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#b9b7ad'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${90 + Math.random() * 40},${80 + Math.random() * 30},60,${Math.random() * 0.12})`; c.fillRect(Math.random() * w, Math.random() * h, 3, 6 + Math.random() * 20); }
    c.fillStyle = '#8d8b82'; c.fillRect(22, 30, 150, 196);
    c.fillStyle = '#16181a'; c.beginPath(); c.arc(97, 128, 84, 0, 6.283); c.fill();
    c.strokeStyle = '#8f8d84'; c.lineWidth = 3; for (let r = 12; r < 84; r += 12) { c.beginPath(); c.arc(97, 128, r, 0, 6.283); c.stroke(); }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283; c.beginPath(); c.moveTo(97, 128); c.lineTo(97 + Math.cos(a) * 84, 128 + Math.sin(a) * 84); c.stroke(); }
    c.fillStyle = '#77756c'; for (let y = 40; y < 220; y += 12) c.fillRect(190, y, 50, 5);
    c.fillStyle = 'rgba(110,70,30,0.35)'; c.fillRect(0, h - 26, w, 26);
  });
}

export function stainTexture() {
  return canvasTex(64, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = y / h, cx = Math.abs(x / w - 0.5) * 2;
      const a = Math.max(0, 1 - cx * (1.2 + (1 - t) * 0.4)) * (1 - t) * (0.5 + 0.5 * fbm(x / 9, y / 40, 3)) * 0.75;
      c.fillStyle = `rgba(52,40,28,${a})`; c.fillRect(x, y, 1, 1);
    }
  });
}

export function doorTexture() {
  return canvasTex(128, 256, (c, w, h) => {
    c.fillStyle = '#4d3a2c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#5d4838'; c.fillRect(6, 8, 54, h - 16); c.fillRect(68, 8, 54, h - 16);
    c.strokeStyle = '#2c2019'; c.lineWidth = 3; c.strokeRect(6, 8, 54, h - 16); c.strokeRect(68, 8, 54, h - 16); c.strokeRect(14, 30, 38, 80); c.strokeRect(76, 30, 38, 80); c.strokeRect(14, 130, 38, 100); c.strokeRect(76, 130, 38, 100);
    c.fillStyle = '#16120e'; c.fillRect(62, 0, 4, h); c.fillStyle = '#9a8f78'; c.fillRect(70, 124, 5, 20);
    for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(20,14,10,${Math.random() * 0.18})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 10 * Math.random() + 2); }
    c.fillStyle = 'rgba(190,170,130,0.25)'; c.fillRect(0, h - 40, w, 40);
  });
}
