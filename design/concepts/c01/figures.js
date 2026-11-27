// Infected residents: lofted bodies (no boxes), three silhouettes that still read as Tashkent - tracksuit, ikat dress, chapan robe.
import * as THREE from 'three';
import { Geo, rng } from './util.js';

const V3 = THREE.Vector3;

// lofted elliptical tube along a path. cols: per-ring colour or a function (ring, seg) -> [r,g,b]
function loft(geo, pts, rx, rz, side, cols, n = 12) {
  const m = pts.length, base = geo.p.length / 3;
  const t = new V3(), r = new V3(), f = new V3();
  const ring = (p, k, sx, sz) => {
    for (let s = 0; s <= n; s++) {
      const th = (s / n) * Math.PI * 2, cx = Math.cos(th), sn = Math.sin(th);
      const c = typeof cols === 'function' ? cols(k, s % n) : cols[Math.min(k, cols.length - 1)];
      geo.col = c;
      const nx = r.x * cx / Math.max(sx, 1e-3) + f.x * sn / Math.max(sz, 1e-3), ny = r.y * cx / Math.max(sx, 1e-3) + f.y * sn / Math.max(sz, 1e-3), nz = r.z * cx / Math.max(sx, 1e-3) + f.z * sn / Math.max(sz, 1e-3);
      const l = Math.hypot(nx, ny, nz) || 1;
      geo.vert(p.x + r.x * cx * sx + f.x * sn * sz, p.y + r.y * cx * sx + f.y * sn * sz, p.z + r.z * cx * sx + f.z * sn * sz, nx / l, ny / l, nz / l, s / n, k / m);
    }
  };
  for (let k = 0; k < m; k++) {
    if (k === 0) t.subVectors(pts[1], pts[0]); else if (k === m - 1) t.subVectors(pts[k], pts[k - 1]); else t.subVectors(pts[k + 1], pts[k - 1]);
    t.normalize(); r.copy(side).addScaledVector(t, -side.dot(t)).normalize(); f.crossVectors(t, r);
    if (k === 0) { const p0 = pts[0].clone().addScaledVector(t, -Math.min(rx[0], rz[0]) * 0.6); ring(p0, 0, rx[0] * 0.45, rz[0] * 0.45); }
    ring(pts[k], k, rx[k], rz[k]);
    if (k === m - 1) { const p1 = pts[k].clone().addScaledVector(t, Math.min(rx[k], rz[k]) * 0.6); ring(p1, k, rx[k] * 0.45, rz[k] * 0.45); }
  }
  const rows = m + 2, row = n + 1;
  for (let k = 0; k < rows - 1; k++) for (let s = 0; s < n; s++) { const a = base + k * row + s, b = a + 1, c = a + row, d = c + 1; geo.i.push(a, b, c, b, d, c); }
  // close the ends
  for (const [k, flip] of [[0, true], [rows - 1, false]]) {
    const c0 = geo.p.length / 3; const i0 = base + k * row;
    let x = 0, y = 0, z = 0; for (let s = 0; s < n; s++) { x += geo.p[(i0 + s) * 3]; y += geo.p[(i0 + s) * 3 + 1]; z += geo.p[(i0 + s) * 3 + 2]; }
    geo.p.push(x / n, y / n, z / n); geo.n.push(geo.n[i0 * 3], geo.n[i0 * 3 + 1], geo.n[i0 * 3 + 2]); geo.uv.push(0.5, 0.5); geo.c.push(geo.c[i0 * 3], geo.c[i0 * 3 + 1], geo.c[i0 * 3 + 2]);
    for (let s = 0; s < n; s++) { if (flip) geo.i.push(c0, i0 + s + 1, i0 + s); else geo.i.push(c0, i0 + s, i0 + s + 1); }
  }
}
function blob(geo, c, rx, ry, rz, col, rot) {
  const g = new THREE.SphereGeometry(1, 14, 10); const m = new THREE.Matrix4().compose(c, rot || new THREE.Quaternion(), new V3(rx, ry, rz));
  geo.col = col; const prev = geo.m; // local transform then figure transform
  const full = prev ? prev.clone().multiply(m) : m; geo.setMatrix(full); geo.add(g); geo.setMatrix(prev);
}

export function buildFigures(defs) {
  const geo = new Geo(1);
  const eyes = new Geo(1);
  for (const P of defs) {
    const R = rng(P.seed || 1);
    const M = new THREE.Matrix4().compose(new V3(P.pos[0], P.pos[1], P.pos[2]), new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), P.yaw || 0), new V3(P.scale || 1, P.scale || 1, P.scale || 1));
    geo.setMatrix(M); eyes.setMatrix(M);
    const X = new V3(1, 0, 0);
    const C = P.colors;
    const mott = (c, k, s) => { const v = 0.86 + 0.28 * R(); return [c[0] * v, c[1] * v, c[2] * v]; };
    const rotX = (v, a) => new V3(v.x, v.y * Math.cos(a) - v.z * Math.sin(a), v.y * Math.sin(a) + v.z * Math.cos(a));
    const lean = P.lean || 0, sway = P.sway || 0;
    const hip = new V3(sway, 0.93, 0);
    const waist = hip.clone().add(rotX(new V3(0, 0.17, 0), lean * 0.4));
    const chest = waist.clone().add(rotX(new V3(0, 0.2, 0), lean));
    const upper = chest.clone().add(rotX(new V3(0, 0.14, 0), lean * 1.4));
    const neck = upper.clone().add(rotX(new V3(0, 0.07, 0), lean * 1.6));
    const hp = lean * 1.5 + (P.headPitch || 0);
    const head = neck.clone().add(rotX(new V3(P.headTilt || 0, 0.15, 0), hp));
    // legs
    const legs = [];
    for (const [sgn, lg] of [[-1, P.legL], [1, P.legR]]) {
      const hj = hip.clone().add(new V3(sgn * 0.095, -0.03, 0));
      const td = new V3(sgn * (lg.out || 0), -Math.cos(lg.h), Math.sin(lg.h)).normalize();
      const knee = hj.clone().addScaledVector(td, 0.45);
      const sd = new V3(sgn * (lg.out || 0) * 0.5, -Math.cos(lg.h - lg.k), Math.sin(lg.h - lg.k)).normalize();
      const ankle = knee.clone().addScaledVector(sd, 0.43);
      legs.push({ hj, knee, ankle, sgn });
    }
    const low = Math.min(legs[0].ankle.y, legs[1].ankle.y) - 0.075;
    const all = [hip, waist, chest, upper, neck, head]; for (const v of all) v.y -= low; for (const l of legs) { l.hj.y -= low; l.knee.y -= low; l.ankle.y -= low; }
    const loose = P.kind === 'man' ? 0.012 : 0.0;
    for (const l of legs) {
      const mid1 = l.hj.clone().lerp(l.knee, 0.5), mid2 = l.knee.clone().lerp(l.ankle, 0.5);
      loft(geo, [l.hj, mid1, l.knee, mid2, l.ankle], [0.088 + loose, 0.08 + loose, 0.064 + loose, 0.058 + loose, 0.047 + loose], [0.092 + loose, 0.082 + loose, 0.066 + loose, 0.06 + loose, 0.05 + loose], X, (k, s) => mott(C.bottom, k, s), 10);
      const toe = new V3(l.ankle.x + l.sgn * 0.03, Math.max(0.035, l.ankle.y - 0.06), l.ankle.z + 0.19);
      const heel = new V3(l.ankle.x, Math.max(0.04, l.ankle.y - 0.045), l.ankle.z - 0.06);
      loft(geo, [heel, heel.clone().lerp(toe, 0.5), toe], [0.045, 0.05, 0.042], [0.045, 0.042, 0.028], X, [C.shoes], 8);
    }
    // torso
    const stain = (k, s) => { const c = C.top; const front = s >= 7 && s <= 10; const d = P.stain && front && k >= 3 && k <= 5 ? P.stain * (0.6 + 0.4 * R()) : 0; const v = 0.88 + 0.24 * R(); return [c[0] * v * (1 - d) + 0.2 * d, c[1] * v * (1 - d) + 0.035 * d, c[2] * v * (1 - d) + 0.03 * d]; };
    const pelvisLow = hip.clone().add(new V3(0, -0.12, 0));
    loft(geo, [pelvisLow, hip, waist, chest, upper, neck], [0.145, 0.165, 0.148, 0.168, 0.172, 0.07], [0.10, 0.118, 0.108, 0.125, 0.11, 0.062], X, stain, 12);
    if (P.kind === 'dress' || P.kind === 'robe') {
      // long garment: ikat blocks or chapan stripes done in vertex colour
      const hemY = P.kind === 'dress' ? 0.22 : 0.42;
      const k1 = hip.clone(), k2 = new V3(hip.x, (hip.y + hemY) / 2, (legs[0].knee.z + legs[1].knee.z) / 2 * 0.6), k3 = new V3(hip.x, hemY, (legs[0].ankle.z + legs[1].ankle.z) / 2 * 0.5);
      const pal = P.pattern;
      const pc = (k, s) => { const v = 0.85 + 0.25 * R(); const c = P.kind === 'dress' ? pal[(k * 2 + Math.floor(s / 2) + (s % 2 ? k : 0)) % pal.length] : pal[s % pal.length]; return [c[0] * v, c[1] * v, c[2] * v]; };
      const pts = [waist.clone().add(new V3(0, 0.02, 0)), k1, k1.clone().lerp(k2, 0.5), k2, k2.clone().lerp(k3, 0.5), k3];
      const w = P.kind === 'dress' ? [0.158, 0.19, 0.2, 0.215, 0.235, 0.26] : [0.165, 0.195, 0.2, 0.205, 0.21, 0.215];
      const d = P.kind === 'dress' ? [0.112, 0.13, 0.145, 0.16, 0.18, 0.2] : [0.12, 0.135, 0.14, 0.145, 0.15, 0.155];
      loft(geo, pts, w, d, X, pc, 16);
      if (P.kind === 'robe') loft(geo, [waist.clone().add(new V3(0, 0.03, 0)), chest, upper, neck.clone().add(new V3(0, -0.02, 0))], [0.165, 0.19, 0.2, 0.09], [0.118, 0.13, 0.118, 0.075], X, pc, 16);
    }
    // arms
    for (const [sgn, ar] of [[-1, P.armL], [1, P.armR]]) {
      const sh = upper.clone().add(rotX(new V3(sgn * 0.175, -0.035 - (ar.drop || 0), 0), lean));
      const d1 = new V3(sgn * Math.sin(ar.b || 0.08), -Math.cos(ar.a), Math.sin(ar.a)).normalize();
      const el = sh.clone().addScaledVector(d1, 0.29);
      const d2 = new V3(sgn * Math.sin(ar.b || 0.08) * 0.5, -Math.cos(ar.a + ar.e), Math.sin(ar.a + ar.e)).normalize();
      const wr = el.clone().addScaledVector(d2, 0.26), hd = wr.clone().addScaledVector(d2, 0.1);
      const sleeve = P.kind === 'man' ? [C.top, C.top, C.top, C.skin, C.skin] : [C.top, C.top, C.top, C.top, C.top];
      loft(geo, [sh, sh.clone().lerp(el, 0.3), sh.clone().lerp(el, 0.52), sh.clone().lerp(el, 0.56), el], [0.056, 0.055, 0.053, 0.044, 0.038], [0.056, 0.055, 0.053, 0.044, 0.038], X, sleeve.map((c) => mott(c)), 8);
      const fc = P.kind === 'robe' ? C.top : C.skin;
      loft(geo, [el, el.clone().lerp(wr, 0.5), wr], [0.04, 0.036, 0.028], [0.04, 0.036, 0.028], X, [mott(fc), mott(fc), mott(C.skin)], 8);
      loft(geo, [wr, wr.clone().lerp(hd, 0.5), hd], [0.03, 0.042, 0.025], [0.018, 0.02, 0.012], X, [C.skin], 8);
    }
    // neck + head
    loft(geo, [neck.clone().add(new V3(0, -0.03, 0)), neck.clone().lerp(head, 0.6)], [0.048, 0.045], [0.05, 0.047], X, [mott(C.skin)], 8);
    const hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(hp, P.headYaw || 0, -(P.headTilt || 0) * 2.5));
    const off = (x, y, z) => head.clone().add(new V3(x, y, z).applyQuaternion(hq));
    blob(geo, off(0, 0.02, 0), 0.088, 0.108, 0.1, C.skin, hq);
    blob(geo, off(0, -0.055, 0.022), 0.066, 0.062, 0.072, [C.skin[0] * 0.9, C.skin[1] * 0.86, C.skin[2] * 0.84], hq);
    blob(geo, off(0, -0.078, 0.066), 0.03, 0.016, 0.02, [0.1, 0.025, 0.02], hq);                  // mouth, dark with old blood
    blob(geo, off(0.012, -0.11, 0.045), 0.04, 0.035, 0.035, [0.2, 0.05, 0.04], hq);
    for (const sx of [-1, 1]) blob(geo, off(sx * 0.034, 0.026, 0.083), 0.017, 0.011, 0.012, [0.07, 0.05, 0.045], hq);
    blob(geo, off(0, -0.005, 0.096), 0.014, 0.03, 0.018, [C.skin[0] * 0.92, C.skin[1] * 0.9, C.skin[2] * 0.88], hq);   // nose
    if (P.hair === 'short') blob(geo, off(0, 0.058, -0.022), 0.09, 0.082, 0.098, C.hair, hq);
    if (P.hair === 'scarf') { blob(geo, off(0, 0.035, -0.02), 0.1, 0.108, 0.112, C.hair, hq); loft(geo, [off(0, -0.02, -0.05), neck.clone().add(new V3(0, -0.02, -0.03)), upper.clone().add(new V3(0, -0.02, -0.06))], [0.09, 0.1, 0.13], [0.07, 0.06, 0.05], X, [C.hair], 10); }
    if (P.hair === 'doppi') { const prev = geo.m; geo.col = [0.05, 0.05, 0.055]; const g = new THREE.CylinderGeometry(0.07, 0.086, 0.06, 4, 1); geo.setMatrix(M.clone().multiply(new THREE.Matrix4().compose(off(0, 0.125, -0.005), hq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), Math.PI / 4)), new V3(1, 1, 1)))); geo.add(g); geo.setMatrix(prev);
      blob(geo, off(0, 0.05, -0.02), 0.09, 0.085, 0.1, [0.5, 0.5, 0.48], hq); }
    for (const sx of [-1, 1]) { const e = off(sx * 0.034, 0.028, 0.093); eyes.col = [1, 1, 1]; blobTo(eyes, e, 0.008); }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const mesh = new THREE.Mesh(geo.build(), mat); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'infected';
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xd8e6a0, transparent: true, opacity: 0 });
  const eyeMesh = new THREE.Mesh(eyes.build(), eyeMat); eyeMesh.name = 'eyes';
  return { mesh, eyeMesh, eyeMat, mat };
}
function blobTo(geo, c, r) { const g = new THREE.SphereGeometry(r, 6, 4); const prev = geo.m; geo.setMatrix(prev.clone().multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z))); geo.add(g); geo.setMatrix(prev); }
