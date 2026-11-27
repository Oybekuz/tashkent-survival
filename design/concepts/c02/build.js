// The street: ground, kerbs, ariq, the yellow-brick block, the 9-storey lattice block, the mosque, lamps, wires.
import * as THREE from 'three';
import { RNG } from './util.js';

const FRAME_COLS = [0xe9e6da, 0xd8d2c0, 0xf3f2ec, 0xe9e6da, 0x5c4028, 0x4f7797, 0x55705a, 0xcfc9b8];
const WALL_COLS = [0xe8e2d0, 0xd9e2e4, 0xcfdccb, 0xeadfc4, 0xbfd3de, 0xe6d3bf];
const CLOTH = [0xb8382e, 0xe8e4d8, 0x2f5f93, 0xd9b23a, 0x3f7a55, 0xe6e6e6, 0x7a4a7a, 0xd98a9a];

function columnWall(B, key, u0, u1, yb, yt, a0, a1, ops, rev = 0.3, color = 0xffffff) {
  B.box(key, u0, yb, -rev, a0, yt, 0, { only: 'Z', color }); B.box(key, a1, yb, -rev, u1, yt, 0, { only: 'Z', color });
  let y = yb;
  for (const [b0, b1] of ops) {
    if (b0 > y) B.box(key, a0, y, -rev, a1, b0, 0, { only: 'Z', color });
    B.box(key, a0 - 0.02, b0, -rev, a0, b1, 0, { only: 'X', color }); B.box(key, a1, b0, -rev, a1 + 0.02, b1, 0, { only: 'x', color });
    B.box(key, a0, b1, -rev, a1, b1 + 0.02, 0, { only: 'y', color }); B.box(key, a0, b0 - 0.02, -rev, a1, b0, 0, { only: 'Y', color });
    y = b1;
  }
  if (yt > y) B.box(key, a0, y, -rev, a1, yt, 0, { only: 'Z', color });
}

function pickGlass(R, lit) { if (lit) return lit; return R.chance(0.42) ? 'glassCurt' : 'glass'; }
function glassTint(R) { const v = R.range(0.55, 1.0); return new THREE.Color(v, v, v * R.range(0.95, 1.05)); }

// one window: glass + frame with a T mullion; opening u0..u1 / y0..y1, glass plane at z
function windowUnit(B, R, u0, u1, y0, y1, z, o = {}) {
  const fc = o.frameCol ?? R.pick(FRAME_COLS), t = o.t ?? 0.065, gk = pickGlass(R, o.lit);
  B.box(gk, u0, y0, z - 0.02, u1, y1, z, { only: 'Z', color: glassTint(R), fit: true });
  const f = (a, b, c, d) => B.box('frame', a, b, z, c, d, z + 0.055, { skip: 'z', color: fc });
  f(u0, y0, u0 + t, y1); f(u1 - t, y0, u1, y1); f(u0, y0, u1, y0 + t); f(u0, y1 - t, u1, y1);
  if (o.plain) return;
  const um = u0 + (u1 - u0) * (o.split ?? R.pick([0.5, 0.36, 0.64])); f(um - t / 2, y0, um + t / 2, y1);
  if (R.chance(0.75)) { const yt = y1 - (y1 - y0) * 0.27; R.chance(0.5) ? f(u0, yt - t / 2, um, yt + t / 2) : f(um, yt - t / 2, u1, yt + t / 2); }
  if (o.grille) {
    for (let i = 0; i <= 6; i++) { const u = u0 + (u1 - u0) * i / 6; B.box('metalDark', u - 0.012, y0, z + 0.2, u + 0.012, y1, z + 0.225); }
    for (const yy of [y0 + 0.08, (y0 + y1) / 2, y1 - 0.08]) B.box('metalDark', u0, yy - 0.012, z + 0.2, u1, yy + 0.012, z + 0.225);
  }
}

function acUnit(B, R, u, y, z) {
  const c = R.pick([0xffffff, 0xe8e2d2, 0xd6d0c0, 0xf2efe6]);
  B.box('ac', u, y, z + 0.06, u + 0.8, y + 0.55, z + 0.36, { fit: true, color: c });
  B.box('metalDark', u + 0.08, y - 0.04, z, u + 0.12, y, z + 0.36); B.box('metalDark', u + 0.68, y - 0.04, z, u + 0.72, y, z + 0.36);
  B.box('rubber', u + 0.74, y - R.range(0.6, 2.2), z + 0.02, u + 0.765, y + 0.2, z + 0.045);
}

// a loggia cell: recess, parapet, and whatever the tenant did with the opening
function loggia(B, R, u0, u1, y0, y1, depth, o = {}) {
  const wc = R.pick(WALL_COLS), hp = 1.05, z0 = o.zFront ?? 0;
  B.box('plaster', u0 - 0.02, y0, -depth, u0, y1, z0, { only: 'X', color: wc }); B.box('plaster', u1, y0, -depth, u1 + 0.02, y1, z0, { only: 'x', color: wc });
  B.box('plaster', u0, y0, -depth - 0.02, u1, y1, -depth, { only: 'Z', color: wc });
  B.box('conc', u0, y0 - 0.02, -depth, u1, y0, z0, { only: 'Y' }); B.box('plaster', u0, y1, -depth, u1, y1 + 0.02, z0, { only: 'y', color: 0xd8d4c8 });
  // back wall: balcony door + window
  const du = u0 + 0.3; windowUnit(B, R, du, du + 0.75, y0 + 0.05, y0 + 2.15, -depth + 0.03, { plain: true, lit: o.lit });
  if (u1 - u0 > 2.3) windowUnit(B, R, du + 0.85, u1 - 0.3, y0 + 0.9, y0 + 2.15, -depth + 0.03, { lit: o.lit });
  // parapet
  const pk = o.parapet || 'brick';
  if (pk === 'brick') { B.box(o.brick || 'brick', u0, y0, -0.13, u1, y0 + hp, z0, { skip: 'y' }); B.box('conc', u0, y0 + hp, -0.16, u1, y0 + hp + 0.05, z0 + 0.03); }
  else if (pk === 'panel') B.box('concW', u0, y0, -0.09, u1, y0 + hp, z0 + 0.03, { skip: 'y', color: o.panelCol ?? 0xffffff });
  else if (pk === 'sheet') { B.box(R.chance(0.5) ? 'corr' : 'shutter', u0, y0 + 0.08, -0.05, u1, y0 + hp, z0 + 0.02, { color: R.pick([0x9fb0b8, 0x7f9a86, 0xb8a078, 0x8a6a5a, 0xc8c8c0]) }); }
  if (pk === 'none') return;
  const g = R(); const yb = y0 + hp + (pk === 'brick' ? 0.05 : 0), yt = y1; const zg = z0 - 0.07;
  if (g < (o.openChance ?? 0.22)) {       // left open: rail, laundry, clutter
    B.box('metalDark', u0, yb + 0.06, zg, u1, yb + 0.09, zg + 0.03);
    if (R.chance(0.6)) { const yl = y1 - 0.35; B.box('rubber', u0, yl, -0.5, u1, yl + 0.012, -0.488);
      let u = u0 + 0.15; while (u < u1 - 0.5) { const w = R.range(0.25, 0.6), h = R.range(0.4, 0.9); if (R.chance(0.75)) B.quad('cloth', [u, yl - h, -0.494], [u + w, yl - h, -0.494 + R.range(-0.04, 0.04)], [u + w, yl, -0.494], [u, yl, -0.494], { color: R.pick(CLOTH), double: true }); u += w + R.range(0.03, 0.25); } }
    if (R.chance(0.5)) B.box('planks', u1 - 0.9, y0, -depth + 0.1, u1 - 0.25, y0 + R.range(0.5, 1.3), -depth + 0.6, { color: R.pick([0x9a8a70, 0x6f7f8a, 0xb0a890]) });
    return;
  }
  const fc = R.pick(FRAME_COLS), t = R.pick([0.05, 0.065, 0.08]); const n = R.pick([3, 4, 4, 5, 2]); const w = (u1 - u0) / n;
  const hasTr = R.chance(0.7), ytr = yb + (yt - yb) * R.pick([0.68, 0.74, 0.3]);
  const f = (a, b, c, d) => B.box('frame', a, b, zg, c, d, zg + 0.06, { skip: 'z', color: fc });
  f(u0, yb, u1, yb + t); f(u0, yt - t, u1, yt);
  for (let i = 0; i <= n; i++) { const u = Math.min(Math.max(u0 + i * w, u0 + t / 2), u1 - t / 2); f(u - t / 2, yb, u + t / 2, yt); }
  if (hasTr) f(u0, ytr - t / 2, u1, ytr + t / 2);
  const film = R.chance(0.12);
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w, b = a + w; const r = R();
    if (r < 0.07) B.box('planks', a, yb, zg - 0.02, b, yt, zg, { only: 'Z', color: R.pick([0xb09a78, 0x8f8f86, 0xc4b494]) });              // boarded pane
    else if (r < 0.12) B.box('corr', a, yb, zg - 0.02, b, yt, zg, { only: 'Z', color: R.pick([0x9fb0b8, 0xc8c2b0]) });
    else if (r < 0.16) B.box('rubber', a, yb, zg - 0.3, b, yt, zg - 0.28, { only: 'Z' });                                                  // missing pane
    else B.box(film ? 'glass' : pickGlass(R, o.lit), a, yb, zg - 0.02, b, yt, zg, { only: 'Z', color: film ? new THREE.Color(0.7, 0.9, 1.25) : glassTint(R), fit: true });
  }
}

// ---------------------------------------------------------------- 5-storey yellow-brick block (local: facade on z = 0 facing +z)
export function brickBlock(B, R, o) {
  const { L, floors = 5, lit = new Set() } = o; const brick = o.brick || 'brick';
  const PL = 1.0, SH = 2.9, H = PL + floors * SH, D = 12, bayW = 3.2; const nb = Math.round(L / bayW);
  const info = { entrances: [], H };
  B.box(brick, 0, 0, -D, L, H, -0.3, { skip: 'Zy' });
  B.box('conc', -0.12, H - 0.16, -D - 0.12, L + 0.12, H, 0.14);                                   // cornice
  B.box(brick, 0, H, -0.32, L, H + 0.62, 0, {}); B.box(brick, 0, H, -D, L, H + 0.62, -D + 0.32); B.box(brick, 0, H, -D, 0.32, H + 0.62, 0); B.box(brick, L - 0.32, H, -D, L, H + 0.62, 0);
  B.box('conc', -0.06, H + 0.62, -0.4, L + 0.06, H + 0.7, 0.08);
  const pat = ['W', 'L', 'W', 'S', 'W', 'L', 'W'];
  for (let i = 0; i < nb; i++) {
    const u0 = i * bayW, u1 = u0 + bayW, uc = (u0 + u1) / 2;
    const type = (i === 0 || i === nb - 1) ? 'W' : pat[(i - 1) % 7];
    if (type !== 'S') B.box('plinth', u0, 0, -0.3, u1, PL, 0.07, { skip: 'yz' });
    if (type === 'W') {
      const ww = R.pick([1.45, 1.45, 1.7]), a0 = uc - ww / 2, a1 = uc + ww / 2; const ops = [];
      for (let f = 0; f < floors; f++) ops.push([PL + f * SH + 0.85, PL + f * SH + 2.42]);
      columnWall(B, brick, u0, u1, PL, H, a0, a1, ops);
      for (let f = 0; f < floors; f++) {
        const [b0, b1] = ops[f]; const isLit = lit.has(i + ':' + f) ? (o.cold === i + ':' + f ? 'glassCold' : 'glassLit') : null;
        B.box('conc', a0 - 0.07, b0 - 0.07, -0.3, a1 + 0.07, b0, 0.06, { color: 0xe6e2d6 });
        B.box('conc', a0 - 0.18, b1, -0.02, a1 + 0.18, b1 + 0.2, 0.015, { color: 0xddd8ca });
        windowUnit(B, R, a0, a1, b0, b1, -0.27, { grille: f === 0 && R.chance(0.8), lit: isLit });
        if (R.chance(0.34)) acUnit(B, R, R.chance(0.5) ? a0 - 0.1 : a1 - 0.7, b0 - R.range(0.75, 0.9), 0);
      }
      if (R.chance(0.5)) B.box('pipeY', a1 + 0.3, 3.6, 0.07, a1 + 0.335, PL + (floors - 1) * SH + 1.2, 0.105);
    } else if (type === 'L') {
      const a0 = u0 + 0.22, a1 = u1 - 0.22; B.box(brick, u0, PL, -0.3, a0, H, 0, { only: 'Z' }); B.box(brick, a1, PL, -0.3, u1, H, 0, { only: 'Z' });
      for (let f = 0; f < floors; f++) {
        const y0 = PL + f * SH, y1 = y0 + SH - 0.22;
        B.box('conc', a0 - 0.04, y1, -1.3, a1 + 0.04, y0 + SH, 0.07, { color: 0xe2ddcf });
        loggia(B, R, a0, a1, y0, y1, 1.3, { parapet: R.pick(['brick', 'brick', 'brick', 'sheet']), brick, lit: lit.has(i + ':' + f) ? 'glassLit' : null, openChance: f === 0 ? 0.05 : 0.22 });
        if (R.chance(0.2)) acUnit(B, R, a0 + R.range(0.1, 1.5), y0 + 0.2, 0);
        if (R.chance(0.1)) { const m = new THREE.Matrix4().makeTranslation(a1 - 0.4, y0 + 1.35, 0.3).multiply(new THREE.Matrix4().makeRotationX(1.0)).multiply(new THREE.Matrix4().makeRotationZ(0.3)); B.geom('frame', new THREE.CylinderGeometry(0.36, 0.3, 0.05, 14), m, 0xd8d6cf); }
      }
    } else {       // stair bay with the entrance
      const a0 = uc - 0.6, a1 = uc + 0.6; const ops = [[0.3, 2.5]];
      const d0 = uc - 0.75, d1 = uc + 0.75;
      for (let f = 0; f < floors - 1; f++) ops.push([PL + f * SH + SH / 2 + 0.55, PL + f * SH + SH / 2 + 1.95]);
      // lower part uses the wider door opening, upper part the stair windows
      columnWall(B, brick, u0, u1, 0, 2.62, d0, d1, [[0.3, 2.5]], 0.36);
      columnWall(B, brick, u0, u1, 2.62, H, a0, a1, ops.slice(1));
      B.box('plinth', u0, 0, -0.3, d0 - 0.12, PL, 0.07, { skip: 'yz' }); B.box('plinth', d1 + 0.12, 0, -0.3, u1, PL, 0.07, { skip: 'yz' });
      for (let f = 0; f < floors - 1; f++) { const [b0, b1] = ops[f + 1]; B.box('conc', a0 - 0.07, b0 - 0.07, -0.3, a1 + 0.07, b0, 0.06, { color: 0xe6e2d6 }); windowUnit(B, R, a0, a1, b0, b1, -0.27, { split: 0.5, lit: lit.has(i + ':' + f) ? 'glassLit' : null }); }
      const dc = R.pick([0x8a3a2a, 0x4a6272, 0x6a5a42, 0x7a2f28]);
      B.box('rubber', d0, 0.3, -1.6, d1, 2.5, -0.36, { skip: 'Z' });                                // dark stair hall behind the door
      B.box('conc', d0, 0.28, -1.6, d1, 0.3, -0.3, { only: 'Y' });
      B.box('peel', d0, 0.3, -0.36, uc - 0.02, 2.5, -0.33, { color: dc });
      B.push(new THREE.Matrix4().makeTranslation(d1, 0, -0.36).multiply(new THREE.Matrix4().makeRotationY(-R.range(0.5, 1.2)))); B.box('peel', -0.73, 0.3, -0.015, 0, 2.5, 0.015, { color: dc }); B.pop();
      B.box('metalDark', d0 - 0.06, 0.3, -0.36, d0, 2.56, -0.26); B.box('metalDark', d1, 0.3, -0.36, d1 + 0.06, 2.56, -0.26); B.box('metalDark', d0 - 0.06, 2.5, -0.36, d1 + 0.06, 2.56, -0.26);
      B.box('conc', d0 - 0.5, 0, 0, d1 + 0.5, 0.15, 1.35); B.box('conc', d0 - 0.5, 0.15, 0, d1 + 0.5, 0.3, 1.0);
      B.box('conc', d0 - 0.7, 2.74, -0.05, d1 + 0.7, 2.9, 1.55, { color: 0xe0dbcd });
      B.cyl('metalDark', d0 - 0.55, 1.42, 0.15, 2.74, 0.03, 0.03, 6); B.cyl('metalDark', d1 + 0.55, 1.42, 0.15, 2.74, 0.03, 0.03, 6);
      B.box('metalDark', d0 - 0.57, 0.95, 1.0, d0 - 0.53, 1.0, 1.42); B.box('metalDark', d1 + 0.53, 0.95, 1.0, d1 + 0.57, 1.0, 1.42);
      info.entrances.push({ u: uc, i });
      B.cyl('steel', u0 + 0.12, 0.13, 0.4, H, 0.055, 0.055, 8, 0x9a9690);                         // drainpipe
      B.box('steel', u0, H - 0.25, 0.04, u0 + 0.24, H - 0.02, 0.24, { color: 0x9a9690 });
    }
  }
  // gas main with stand-offs
  B.box('pipeY', 0, 3.58, 0.1, L, 3.635, 0.155); for (let u = 1; u < L; u += 3.2) B.box('metalDark', u, 3.57, 0, u + 0.03, 3.6, 0.12);
  // roof clutter
  for (let u = 6; u < L - 4; u += R.range(7, 15)) { const w = R.range(0.7, 1.4), h = R.range(0.8, 1.6), z = -R.range(2, 9); B.box('conc', u, H, z - w, u + w, H + h, z); B.box('conc', u - 0.08, H + h, z - w - 0.08, u + w + 0.08, H + h + 0.07, z + 0.08); }
  for (let u = 4; u < L; u += R.range(9, 20)) { const z = -R.range(1, 6), h = R.range(2.2, 4); B.cyl('metalDark', u, z, H, H + h, 0.02, 0.012, 5); B.box('metalDark', u - 0.5, H + h - 0.3, z - 0.01, u + 0.5, H + h - 0.28, z + 0.01); B.box('metalDark', u - 0.35, H + h - 0.6, z - 0.01, u + 0.35, H + h - 0.58, z + 0.01); }
  return info;
}

// ---------------------------------------------------------------- lattice (panjara) module: a real perforated slab
export function latticeGeometry() {
  const s = new THREE.Shape(); const h = 0.5; s.moveTo(-h, -h); s.lineTo(h, -h); s.lineTo(h, h); s.lineTo(-h, h); s.closePath();
  const star = new THREE.Path(); for (let k = 0; k < 16; k++) { const a = -k / 16 * Math.PI * 2 + Math.PI / 8, r = k % 2 ? 0.17 : 0.33; k ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r); } star.closePath(); s.holes.push(star);
  for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {   // quarter diamonds in the corners -> full diamonds where four modules meet
    const p = new THREE.Path(); const r = 0.2, sx = -Math.sign(cx), sy = -Math.sign(cy); const e = 0.045;
    const pts = [[cx + sx * e, cy + sy * e], [cx + sx * r, cy + sy * e], [cx + sx * e, cy + sy * r]]; if (sx * sy > 0) pts.reverse();
    p.moveTo(pts[0][0], pts[0][1]); p.lineTo(pts[1][0], pts[1][1]); p.lineTo(pts[2][0], pts[2][1]); p.closePath(); s.holes.push(p);
  }
  for (const [cx, cy, hx, hy] of [[0, -0.42, 0.1, 0.035], [0, 0.42, 0.1, 0.035], [-0.42, 0, 0.035, 0.1], [0.42, 0, 0.035, 0.1]]) {
    const p = new THREE.Path(); p.moveTo(cx - hx, cy); p.lineTo(cx, cy + hy); p.lineTo(cx + hx, cy); p.lineTo(cx, cy - hy); p.closePath(); s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false }); g.translate(0, 0, -0.07);
  // metre-scaled uvs
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { if (Math.abs(n.getZ(i)) > 0.5) uv.setXY(i, p.getX(i) * 0.3, p.getY(i) * 0.3); else uv.setXY(i, (p.getX(i) + p.getY(i)) * 0.3, p.getZ(i) * 0.3); }
  return g;
}

// ---------------------------------------------------------------- 9-storey panel block with the ornamental sun-screen (local: facade plane z = 0 facing +z)
export function panelBlock(B, R, o, lattice) {
  const { L, floors = 9, lit = new Set() } = o; const G = 3.7, SH = 2.9, H = G + floors * SH, LD = 1.45, D = 13, cw = 3.5; const nc = Math.round(L / cw);
  const world = B.m.clone();
  const addLat = (u, y, sx, sy, col, z = 0.02) => lattice.push({ m: world.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(u, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, 1))), color: col });
  B.box('panel', 0, 0, -D, L, H, -LD, { skip: 'y' });
  B.box('panel', -0.25, G - 0.3, -D - 0.1, 0, H + 1.0, 0.05); B.box('panel', L, 0, -D - 0.1, L + 0.25, H + 1.0, 0.05);   // end fins framing the screen
  B.box('concW', -0.25, H, -D, L + 0.25, H + 1.0, -D + 0.25); B.box('concW', -0.25, H, -0.2, L + 0.25, H + 1.0, 0.05);
  B.box('concW', -0.3, H + 1.0, -0.3, L + 0.3, H + 1.1, 0.12);
  for (let f = 0; f <= floors; f++) { const y = G + f * SH; B.box('concW', 0, y - 0.2, -LD, L, y, 0.07, { skip: 'z' }); }
  for (let i = 0; i <= nc; i++) { const u = i * cw; B.box('concW', u - 0.09, G, -LD, u + 0.09, H, 0.0, { skip: 'zy' }); }
  const OCH = 0xd9a441, CREAM = 0xf4eedd;
  for (let i = 0; i < nc; i++) for (let f = 0; f < floors; f++) {
    const u0 = i * cw + 0.09, u1 = (i + 1) * cw - 0.09, y0 = G + f * SH, y1 = y0 + SH - 0.2; const mw = (u1 - u0) / 3;
    const isLit = lit.has(i + ':' + f) ? 'glassLit' : null;
    if (i % 6 === 3) {            // stair bay: full-height screen
      const mh = (y1 - y0) / 3; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) addLat(u0 + mw * (a + 0.5), y0 + mh * (b + 0.5), mw, mh, CREAM);
      B.box('plaster', u0, y0, -LD - 0.02, u1, y1, -LD, { only: 'Z', color: 0xd8d2c0 });
      windowUnit(B, R, u0 + 0.9, u1 - 0.9, y0 + 0.9, y0 + 2.2, -LD + 0.03, { lit: isLit });
      continue;
    }
    const lat = (i + f) % 2 === 0;
    loggia(B, R, u0, u1, y0, y1, LD, { parapet: lat ? 'none0' : 'panel', panelCol: R.pick([0xf0e8d2, 0xe8dcc0, 0xf4eedd]), lit: isLit, openChance: 0.3, zFront: 0 });
    if (lat) { for (let a = 0; a < 3; a++) addLat(u0 + mw * (a + 0.5), y0 + 0.525, mw, 1.05, CREAM); }
    else { addLat((u0 + u1) / 2, y0 + 0.53, 0.86, 0.86, OCH, 0.075); addLat((u0 + u1) / 2 - 1.05, y0 + 0.53, 0.5, 0.5, OCH, 0.075); addLat((u0 + u1) / 2 + 1.05, y0 + 0.53, 0.5, 0.5, OCH, 0.075); }
    if (R.chance(0.25)) acUnit(B, R, u0 + R.range(0.1, 2.2), y0 + 0.15, 0.04);
  }
  // ground floor: plinth platform, shop piers, shutters, long canopy with sun-faded sign boards
  B.box('conc', -0.3, 0, -LD, L + 0.3, 0.42, 1.6); B.box('conc', -0.3, 0, 1.6, L + 0.3, 0.21, 2.0);
  B.box('concW', -0.4, G - 0.5, -LD, L + 0.4, G - 0.24, 1.9, { color: 0xeee8d6 });
  for (let i = 0; i <= nc; i++) { const u = i * cw; B.box('plinth', u - 0.25, 0.42, -LD, u + 0.25, G - 0.5, -0.5); if (i % 2 === 0) B.cyl('steel', u, 1.7, 0.42, G - 0.5, 0.05, 0.05, 8, 0xb0aca0); }
  for (let i = 0; i < nc; i++) {
    const u0 = i * cw + 0.25, u1 = (i + 1) * cw - 0.25; const r = R();
    if (r < 0.55) B.box('shutter', u0, 0.42, -0.9, u1, G - 0.5, -0.85, { only: 'Z', color: R.pick([0xb8c4c8, 0x9aa8a0, 0xc8b89a, 0x8a9aa8, 0xa8a8a8]) });
    else if (r < 0.8) { B.box('glass', u0, 0.9, -0.9, u1, G - 0.5, -0.85, { only: 'Z', color: 0x8a9096 }); B.box('plinth', u0, 0.42, -0.9, u1, 0.9, -0.8); B.box('frame', (u0 + u1) / 2 - 0.03, 0.9, -0.85, (u0 + u1) / 2 + 0.03, G - 0.5, -0.8, { color: 0x8a8f92 }); }
    else { B.box('rubber', u0, 0.42, -LD, u1, G - 0.5, -LD + 0.02, { only: 'Z' }); B.box('shutter', u0, G - 1.3, -0.9, u1, G - 0.5, -0.85, { color: 0xa8a8a8 }); }  // half-open, looted
    if (R.chance(0.6)) { const k = R.int(0, 3); B.quad('sign', [u0, G - 0.5, 1.92], [u1, G - 0.5, 1.92], [u1, G + 0.35, 1.92], [u0, G + 0.35, 1.92], { uv: [[k / 4, 0], [(k + 1) / 4, 0], [(k + 1) / 4, 1], [k / 4, 1]], color: 0xdddddd }); B.box('metalDark', u0, G - 0.5, 1.86, u1, G + 0.35, 1.915, { skip: 'Z' }); }
  }
  // roof: lift machine rooms, masts
  for (let u = 9; u < L; u += 21) { B.box('panel', u, H, -D + 2, u + 5.5, H + 3.4, -D + 7); B.box('concW', u - 0.15, H + 3.4, -D + 1.85, u + 5.65, H + 3.55, -D + 7.15); B.cyl('metalDark', u + 2, -D + 4, H + 3.5, H + 9, 0.04, 0.02, 5); }
  // end wall toward the camera: narrow stair windows + the mosaic
  for (let f = 0; f < floors; f++) { const y = G + f * SH + 1.0; B.box('glass', L + 0.25, y, -D + 1.4, L + 0.27, y + 1.3, -D + 2.6, { only: 'X', color: glassTint(R), fit: true }); B.box('frame', L + 0.25, y - 0.06, -D + 1.34, L + 0.29, y, -D + 2.66, { color: 0xe0dccf }); }
  B.quad('mural', [L + 0.27, G + 3.2, -2.2], [L + 0.27, G + 3.2, -9.6], [L + 0.27, G + 3.2 + 15.5, -9.6], [L + 0.27, G + 3.2 + 15.5, -2.2]);
  return { H };
}

// ---------------------------------------------------------------- mosque: portal, drum, ribbed turquoise dome, minaret (local origin = centre of the portal base, portal faces +z)
export function mosque(B, R) {
  const W = 46, Hb = 19, Dp = 34;
  B.box('mBrick', -W / 2, 0, -Dp, W / 2, Hb, -4); B.box('mBrick', -W / 2 - 0.4, Hb, -Dp - 0.4, W / 2 + 0.4, Hb + 1.2, -3.6, { color: 0xf0e2c2 });
  // side arcades: recessed pointed niches
  for (let k = 0; k < 6; k++) { const u = -W / 2 + 3.2 + k * 7.9; if (Math.abs(u + 3) < 9.5 - 3) continue; B.box('tile', u, 3, -4.02, u + 4.6, 14, -3.98, { only: 'Z', color: 0xc8d4d8 }); B.box('mBrick', u - 0.5, 14, -4, u + 5.1, 15, -3.2); }
  // pishtaq (portal slab with a pointed arch cut through it)
  const pw = 19, ph = 30; const s = new THREE.Shape(); s.moveTo(-pw / 2, 0); s.lineTo(pw / 2, 0); s.lineTo(pw / 2, ph); s.lineTo(-pw / 2, ph); s.closePath();
  const a = new THREE.Path(); const aw = 5.6, ah = 14; a.moveTo(-aw, 0); a.lineTo(-aw, ah); for (let i = 1; i <= 10; i++) { const t = i / 10; a.lineTo(-aw + aw * (1 - Math.cos(t * Math.PI / 2 * 0.92)) * 1.085, ah + 8.2 * Math.sin(t * Math.PI / 2 * 0.92) * 1.01); }
  for (let i = 9; i >= 0; i--) { const t = i / 10; a.lineTo(aw - aw * (1 - Math.cos(t * Math.PI / 2 * 0.92)) * 1.085, ah + 8.2 * Math.sin(t * Math.PI / 2 * 0.92) * 1.01); } a.lineTo(aw, 0); a.closePath(); s.holes.push(a);
  const pg = new THREE.ExtrudeGeometry(s, { depth: 5, bevelEnabled: false }); const uvp = pg.attributes.uv, pp = pg.attributes.position; for (let i = 0; i < pp.count; i++) uvp.setXY(i, pp.getX(i) + pp.getZ(i), pp.getY(i));
  B.geom('mBrick', pg, new THREE.Matrix4().makeTranslation(0, 0, -5));
  B.box('tile', -aw - 0.2, 0, -4.6, aw + 0.2, ah + 9, -4.5, { only: 'Z' });                         // tiled back of the niche
  B.box('rubber', -2.2, 0, -4.5, 2.2, 7.5, -4.4, { only: 'Z' });
  B.box('tile', -pw / 2 + 0.6, 1, 0, -pw / 2 + 2.6, ph - 1, 0.06, { only: 'Z' }); B.box('tile', pw / 2 - 2.6, 1, 0, pw / 2 - 0.6, ph - 1, 0.06, { only: 'Z' }); B.box('tile', -pw / 2 + 0.6, ph - 3.2, 0, pw / 2 - 0.6, ph - 1, 0.07, { only: 'Z' });
  B.cyl('mBrick', -pw / 2 - 0.6, -2.5, 0, ph + 3, 1.5, 1.25, 12); B.cyl('mBrick', pw / 2 + 0.6, -2.5, 0, ph + 3, 1.5, 1.25, 12);
  B.geom('dome', ribbedDome(1.7, 2.6, 16, 0.05), new THREE.Matrix4().makeTranslation(-pw / 2 - 0.6, ph + 3, -2.5)); B.geom('dome', ribbedDome(1.7, 2.6, 16, 0.05), new THREE.Matrix4().makeTranslation(pw / 2 + 0.6, ph + 3, -2.5));
  // drum + dome
  const cz = -19, rd = 10.5, yd = Hb + 1.2;
  B.cyl('mBrick', 0, cz, yd, yd + 3, rd + 0.8, rd + 0.8, 40); B.cyl('tile', 0, cz, yd + 3, yd + 11.5, rd, rd, 48, 0xffffff);
  B.cyl('mBrick', 0, cz, yd + 11.5, yd + 12.4, rd + 0.5, rd + 0.7, 48, 0xf0e2c2);
  B.geom('dome', ribbedDome(rd + 0.55, 15.5, 40, 0.045), new THREE.Matrix4().makeTranslation(0, yd + 12.4, cz));
  B.cyl('gold', 0, cz, yd + 27.4, yd + 31.5, 0.16, 0.05, 6); B.geom('gold', new THREE.SphereGeometry(0.55, 10, 8), new THREE.Matrix4().makeTranslation(0, yd + 28.6, cz));
  for (const sx of [-1, 1]) { B.cyl('tile', sx * 17, -22, Hb + 1.2, Hb + 4.2, 4.2, 4.2, 24); B.geom('dome', ribbedDome(4.5, 5.6, 20, 0.05), new THREE.Matrix4().makeTranslation(sx * 17, Hb + 4.2, -22)); }
  // minaret
  const mx = 7.2, mz = 6;
  B.cyl('mBrick', mx, mz, 0, 5, 4.2, 3.6, 8); B.cyl('mBrick', mx, mz, 5, 50, 3.1, 2.3, 24);
  for (const [y, h] of [[13, 2.2], [26, 2.2], [38, 2.2]]) { const r = 3.1 - (y - 5) / 45 * 0.8 + 0.06; B.cyl('tile', mx, mz, y, y + h, r, r - 0.04, 24); }
  B.cyl('mBrick', mx, mz, 50, 52.2, 2.3, 3.4, 24, 0xf0e2c2); B.cyl('mBrick', mx, mz, 52.2, 53, 3.4, 3.4, 24);
  for (let k = 0; k < 8; k++) { const an = k / 8 * Math.PI * 2; B.cyl('mBrick', mx + Math.cos(an) * 2.5, mz + Math.sin(an) * 2.5, 53, 57, 0.32, 0.32, 6); }
  B.cyl('rubber', mx, mz, 53, 57, 1.6, 1.6, 12); B.cyl('tile', mx, mz, 57, 58.6, 3.0, 3.0, 24);
  B.geom('dome', ribbedDome(2.9, 4.4, 20, 0.05), new THREE.Matrix4().makeTranslation(mx, 58.6, mz)); B.cyl('gold', mx, mz, 62.6, 65.5, 0.1, 0.03, 6);
}
function ribbedDome(r, h, ribs, amp) {
  const seg = ribs * 6, rings = 22; const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings; const ang = -0.28 + t * (Math.PI / 2 + 0.28);          // starts slightly below the equator -> bulb
    let pr = Math.cos(ang) / Math.cos(-0.0) * 1.0, py = (Math.sin(ang) + Math.sin(0.28)) / (1 + Math.sin(0.28));
    pr = pr * (1 - 0.18 * Math.pow(t, 3)) ; const point = Math.pow(t, 2.2) * 0.16;   // gently pointed apex
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2; const rib = 1 + amp * (Math.pow(Math.abs(Math.sin(a * ribs / 2)), 0.7) - 0.6) * (1 - Math.pow(t, 4));
      const rr = r * pr * rib; pos.push(Math.cos(a) * rr, h * (py + point) / 1.16, Math.sin(a) * rr); uv.push(i / seg, t);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- tall street lamp, single curved arm. Returns the lens position (local).
export function tallLamp(B, x, z, side, on) {
  B.cyl('steel', x, z, 0, 0.5, 0.16, 0.13, 8, 0x6f7376); B.cyl('steel', x, z, 0.5, 8.6, 0.105, 0.06, 8, 0x8f9496);
  const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, 8.5, z), new THREE.Vector3(x + side * 0.15, 9.7, z), new THREE.Vector3(x + side * 2.1, 9.55, z));
  B.geom('steel', new THREE.TubeGeometry(c, 12, 0.045, 6), null, 0x8f9496);
  const hx = x + side * 2.45, hy = 9.5;
  B.geom('steel', new THREE.SphereGeometry(1, 12, 8), new THREE.Matrix4().compose(new THREE.Vector3(hx, hy, z), new THREE.Quaternion(), new THREE.Vector3(0.46, 0.085, 0.17)), 0x7c8184);
  B.geom(on ? 'lensOn' : 'lensOff', new THREE.SphereGeometry(1, 10, 6), new THREE.Matrix4().compose(new THREE.Vector3(hx + side * 0.05, hy - 0.055, z), new THREE.Quaternion(), new THREE.Vector3(0.3, 0.05, 0.12)));
  return new THREE.Vector3(hx, hy - 0.12, z);
}

export function wire(B, a, b, sag, r = 0.014) {
  const mid = a.clone().lerp(b, 0.5); mid.y -= sag * 2;
  B.geom('rubber', new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 14, r, 4), null, 0x101010);
}

// ---------------------------------------------------------------- ground
export function ground(B, entrancesZ) {
  const Z0 = 40, Z1 = -150;
  B.box('road', -4, -0.2, Z1, 4, 0, Z0, { skip: 'y' });
  B.box('road', -90, -0.2, Z1 - 12, 90, 0, Z1, { skip: 'y' });
  for (const [x0, x1] of [[-4.25, -4], [4, 4.25]]) B.box('kerb', x0, -0.1, Z1, x1, 0.16, Z0, { skip: 'y', swapY: true });
  B.box('kerb', -90, -0.1, Z1 - 12.25, 90, 0.16, Z1 - 12, { skip: 'y' });
  // ariq (left): concrete channel, 0.95 m wide, water 0.3 m below the lip
  B.box('conc', -5.36, -0.6, Z1, -5.2, 0.16, Z0, { skip: 'y' }); B.box('conc', -5.2, -0.62, Z1, -4.25, -0.55, Z0, { skip: 'y' });
  B.box('conc', -4.27, -0.6, Z1, -4.25, 0.16, Z0, { only: 'x' });
  B.box('water', -5.2, -0.5, Z1, -4.25, -0.24, Z0, { only: 'Y' });
  for (const z of entrancesZ) { B.box('conc', -5.45, 0.02, z - 1.1, -4.2, 0.19, z + 1.1, { color: 0xd8d4c8 }); B.box('conc', -12, 0.0, z - 1.0, -10.5, 0.175, z + 1.0, { skip: 'y', color: 0xd0ccc0 }); B.box('paver', -7.5, 0, z - 1.0, -5.36, 0.165, z + 1.0, { skip: 'y' }); }
  B.box('earth', -7.5, 0, Z1, -5.36, 0.13, Z0, { skip: 'y' });
  B.box('paver', -10.5, 0, Z1, -7.5, 0.16, Z0, { skip: 'y' }); B.box('conc', -10.6, 0, Z1, -10.5, 0.2, Z0, { skip: 'y' });
  B.box('earth', -12.2, 0, Z1, -10.6, 0.14, Z0, { skip: 'y' });
  B.box('earth', -90, 0, Z1, -12.2, 0.1, Z0, { skip: 'y' });
  B.box('earth', 4.25, 0, Z1, 7.0, 0.13, Z0, { skip: 'y' });
  B.box('paver', 7.0, 0, Z1, 9.6, 0.16, Z0, { skip: 'y' }); B.box('conc', 9.6, 0, Z1, 9.72, 0.2, Z0, { skip: 'y' });
  B.box('yard', 9.72, 0, Z1, 90, 0.12, Z0, { skip: 'y' });
  B.box('plaza', -160, 0, -420, 160, 0.1, Z1 - 12.25, { skip: 'y' });
}
