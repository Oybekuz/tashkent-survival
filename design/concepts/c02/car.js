// A small generic white sedan: lofted body with real wheel-arch cut-outs, painted from a canvas (glass, shut-lines, dust).
import * as THREE from 'three';
import { RNG, canvasTex, grime } from './util.js';

const LEN = 4.2, X0 = -2.1, WH = [-1.3, 1.28], WR = 0.36;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function lerpPts(P, x) { for (let i = 0; i < P.length - 1; i++) if (x <= P[i + 1][0]) { const t = (x - P[i][0]) / (P[i + 1][0] - P[i][0]); const s = t * t * (3 - 2 * t); return P[i][1] + (P[i + 1][1] - P[i][1]) * (i === 0 || i === P.length - 2 ? t : s * 0.5 + t * 0.5); } return P[P.length - 1][1]; }
const BELT = [[-2.1, 0.86], [-1.95, 0.96], [-1.5, 0.99], [-0.9, 0.97], [0.0, 0.95], [0.95, 0.93], [1.5, 0.86], [1.95, 0.76], [2.1, 0.66]];
const ROOF = [[-2.1, 0.86], [-1.95, 0.96], [-1.5, 0.995], [-0.95, 1.37], [-0.35, 1.445], [0.25, 1.42], [0.95, 0.94], [1.5, 0.86], [1.95, 0.76], [2.1, 0.66]];

export function buildCar() {
  // stations
  let xs = [-2.1, -2.07, -1.98, -1.8, -1.5, -1.3, -1.12, -0.95, -0.65, -0.35, -0.05, 0.25, 0.5, 0.72, 0.95, 1.1, 1.5, 1.8, 1.98, 2.07, 2.1];
  for (const w of WH) for (const d of [-0.37, -0.33, -0.25, -0.13, 0, 0.13, 0.25, 0.33, 0.37]) xs.push(w + d);
  xs = [...new Set(xs.map((v) => +v.toFixed(3)))].sort((a, b) => a - b);
  const NR = 17; const pos = [], uv = [], idx = [];
  for (const x of xs) {
    const ex = Math.abs(x) / 2.1; let w = 0.81 - 0.07 * Math.pow(ex, 3) - 0.22 * Math.pow(sm(0.9, 1.0, ex), 2);
    let yb = 0.2 + 0.12 * sm(0.78, 1.0, ex); const hb = lerpPts(BELT, x), hr = lerpPts(ROOF, x); const cab = Math.min(1, (hr - hb) / 0.3);
    const wr = w - 0.21 * cab;
    let arch = 0; for (const xw of WH) { const dx = Math.abs(x - xw); if (dx < WR + 0.01) arch = Math.max(arch, Math.sqrt(Math.max(0, (WR + 0.01) * (WR + 0.01) - dx * dx)) + 0.30); }
    const ya = Math.max(yb, arch), inWell = arch > yb + 0.01;
    const half = [
      [inWell ? ya + 0.02 : yb, 0],
      [inWell ? ya + 0.02 : yb, inWell ? w - 0.26 : w - 0.07],
      [ya + (inWell ? 0 : 0.05), w - (inWell ? 0.0 : 0.005)],
      [Math.max(ya + 0.03, yb + (hb - yb) * 0.55), w + 0.012],
      [hb - 0.05, w - 0.012],
      [hb, w - 0.05 - 0.02 * cab],
      [hr - 0.045 * cab, wr + 0.015 * cab - 0.05 * (1 - cab)],
      [hr, wr - 0.07 - 0.03 * (1 - cab)],
      [hr + 0.02 + 0.015 * cab, 0],
    ];
    const ring = []; for (let k = 0; k < 9; k++) ring.push([half[k][0], -half[k][1]]); for (let k = 7; k >= 0; k--) ring.push([half[k][0], half[k][1]]);
    for (let k = 0; k < NR; k++) { pos.push(x, ring[k][0], ring[k][1]); uv.push((x - X0) / LEN, 1 - k / (NR - 1)); }
  }
  const NS = xs.length;
  for (let i = 0; i < NS - 1; i++) for (let k = 0; k < NR - 1; k++) { const a = i * NR + k, b = a + NR; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  // end caps (slightly domed)
  for (const [i0, sx] of [[0, -1], [NS - 1, 1]]) {
    const c = pos.length / 3; let cy = 0; for (let k = 0; k < NR; k++) cy += pos[(i0 * NR + k) * 3 + 1]; cy /= NR;
    pos.push(xs[i0] + sx * 0.035, cy, 0); uv.push(sx < 0 ? 0 : 1, 0.75);
    for (let k = 0; k < NR - 1; k++) { const a = i0 * NR + k; sx < 0 ? idx.push(c, a + 1, a) : idx.push(c, a, a + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();

  // ---- paint canvases. u = along length (rear -> front), v = around the section (k / 16): k 0 underside-left ... 8 roof centre ... 16 underside-right
  const W = 2048, H = 1024; const X = (x) => (x - X0) / LEN * W, K = (k) => k / 16 * H; const R = RNG(606);
  const side = (fn) => { fn((k) => K(k)); fn((k) => K(16 - k)); };
  const base = canvasTex(W, H, (c) => {
    c.fillStyle = '#e9e8e2'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#17181a'; c.fillRect(0, 0, W, K(1.45)); c.fillRect(0, K(14.55), W, H);                 // underside + wells
    c.fillStyle = '#34363a'; c.fillRect(0, K(1.45), X(-1.75), K(0.9)); c.fillRect(X(1.72), K(1.45), W, K(0.9)); c.fillRect(0, K(13.65), X(-1.75), K(0.9)); c.fillRect(X(1.72), K(13.65), W, K(0.9));   // bumper aprons
    const glass = '#141c20';
    side((k) => {
      c.fillStyle = glass; c.beginPath(); c.moveTo(X(0.86), k(5.12)); c.lineTo(X(0.36), k(5.93)); c.lineTo(X(-0.92), k(5.93)); c.lineTo(X(-1.36), k(5.12)); c.closePath(); c.fill();
      c.fillStyle = '#e9e8e2'; c.fillRect(X(-0.33), Math.min(k(5.0), k(6.0)), X(-0.25) - X(-0.33), Math.abs(k(6) - k(5)));                              // B pillar
      c.strokeStyle = '#101214'; c.lineWidth = 5; c.beginPath(); c.moveTo(X(0.86), k(5.1)); c.lineTo(X(0.36), k(5.95)); c.lineTo(X(-0.92), k(5.95)); c.lineTo(X(-1.36), k(5.1)); c.closePath(); c.stroke();
      // shut lines
      c.strokeStyle = 'rgba(30,30,32,0.9)'; c.lineWidth = 3;
      for (const x of [0.82, -0.29]) { c.beginPath(); c.moveTo(X(x), k(5.05)); c.lineTo(X(x), k(2.1)); c.stroke(); }
      c.beginPath(); c.moveTo(X(-1.2), k(5.05)); c.quadraticCurveTo(X(-1.0), k(4.0), X(-0.9), k(3.4)); c.lineTo(X(-0.9), k(2.1)); c.stroke();
      c.beginPath(); c.moveTo(X(0.82), k(2.12)); c.lineTo(X(-0.9), k(2.12)); c.stroke();
      c.fillStyle = '#2a2b2e'; for (const x of [-0.42, 0.62]) c.fillRect(X(x), Math.min(k(4.45), k(4.6)), 30, Math.abs(k(4.6) - k(4.45)));          // handles
      c.fillStyle = '#3b3c40'; c.fillRect(X(-0.95), Math.min(k(3.05), k(3.2)), X(0.9) - X(-0.95), Math.abs(k(3.2) - k(3.05)));                    // rubbing strip
      // lamps wrap the corners
      c.fillStyle = '#7a1612'; c.fillRect(X(-2.1), Math.min(k(3.5), k(4.9)), X(-1.83) - X(-2.1), Math.abs(k(4.9) - k(3.5)));
      c.fillStyle = '#c96a1a'; c.fillRect(X(-2.1), Math.min(k(3.5), k(3.85)), X(-1.9) - X(-2.1), Math.abs(k(3.85) - k(3.5)));
      c.fillStyle = '#c9d0d2'; c.fillRect(X(1.72), Math.min(k(3.7), k(4.85)), X(2.1) - X(1.72), Math.abs(k(4.85) - k(3.7)));
    });
    c.fillStyle = glass; c.beginPath(); c.moveTo(X(0.9), K(6.25)); c.lineTo(X(0.3), K(7.0)); c.lineTo(X(0.3), K(9.0)); c.lineTo(X(0.9), K(9.75)); c.closePath(); c.fill();          // windscreen
    c.beginPath(); c.moveTo(X(-1.44), K(6.3)); c.lineTo(X(-0.98), K(7.0)); c.lineTo(X(-0.98), K(9.0)); c.lineTo(X(-1.44), K(9.7)); c.closePath(); c.fill();                           // rear screen
    c.strokeStyle = 'rgba(30,30,32,0.85)'; c.lineWidth = 3; c.strokeRect(X(-2.02), K(6.1), X(-1.5) - X(-2.02), K(3.8)); c.strokeRect(X(0.98), K(5.9), X(2.0) - X(0.98), K(4.2));        // boot lid, bonnet
    // dust: thick on every upward face, drifted along the sills
    const dust = (x0, x1, k0, k1, a) => { const gr = c.createLinearGradient(0, K(k0), 0, K(k1)); gr.addColorStop(0, 'rgba(150,128,92,0)'); gr.addColorStop(0.5, `rgba(150,128,92,${a})`); gr.addColorStop(1, 'rgba(150,128,92,0)'); c.fillStyle = gr; c.fillRect(X(x0), K(k0), X(x1) - X(x0), K(k1) - K(k0)); };
    dust(-2.1, 2.1, 5.6, 10.4, 0.42); dust(-2.1, 2.1, 1.2, 3.6, 0.5); dust(-2.1, 2.1, 12.4, 14.8, 0.5);
    grime(c, W, H, R, 900, ['#9a8460', '#7d6a4a', '#b8a680'], 0.02, 0.1, 4, 46);
    grime(c, W, H, R, 26, ['#6a3a1c', '#7a4a22'], 0.2, 0.55, 3, 12);                                    // rust freckles
    for (let i = 0; i < 40; i++) { c.fillStyle = `hsla(${R.range(40, 95)},45%,${R.range(25, 45)}%,0.9)`; c.beginPath(); c.ellipse(R.range(X(-2), X(2)), K(R.range(6.4, 9.6)), 9, 6, R() * 3, 0, 7); c.fill(); }   // fallen leaves on roof/boot/bonnet
  });
  const rm = canvasTex(W, H, (c) => {      // G roughness, B metalness
    c.fillStyle = 'rgb(0,118,0)'; c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgb(0,235,0)'; c.fillRect(0, 0, W, K(2.35)); c.fillRect(0, K(13.65), W, H);
    const gl = 'rgb(0,34,225)';
    side((k) => { c.fillStyle = gl; c.beginPath(); c.moveTo(X(0.86), k(5.12)); c.lineTo(X(0.36), k(5.93)); c.lineTo(X(-0.92), k(5.93)); c.lineTo(X(-1.36), k(5.12)); c.closePath(); c.fill(); c.fillStyle = 'rgb(0,118,0)'; c.fillRect(X(-0.33), Math.min(k(5.0), k(6.0)), X(-0.25) - X(-0.33), Math.abs(k(6) - k(5))); c.fillStyle = 'rgb(0,40,120)'; c.fillRect(X(-2.1), Math.min(k(3.5), k(4.9)), X(-1.83) - X(-2.1), Math.abs(k(4.9) - k(3.5))); c.fillRect(X(1.72), Math.min(k(3.7), k(4.85)), X(2.1) - X(1.72), Math.abs(k(4.85) - k(3.7))); });
    c.fillStyle = gl; c.beginPath(); c.moveTo(X(0.9), K(6.25)); c.lineTo(X(0.3), K(7.0)); c.lineTo(X(0.3), K(9.0)); c.lineTo(X(0.9), K(9.75)); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(X(-1.44), K(6.3)); c.lineTo(X(-0.98), K(7.0)); c.lineTo(X(-0.98), K(9.0)); c.lineTo(X(-1.44), K(9.7)); c.closePath(); c.fill();
    const gr = c.createLinearGradient(0, K(5.6), 0, K(10.4)); gr.addColorStop(0, 'rgba(0,225,0,0)'); gr.addColorStop(0.5, 'rgba(0,225,0,0.55)'); gr.addColorStop(1, 'rgba(0,225,0,0)'); c.fillStyle = gr; c.fillRect(0, K(5.6), W, K(4.8));
    grime(c, W, H, R, 500, ['rgb(0,240,0)'], 0.04, 0.2, 5, 40);
  }, { srgb: false });
  const mat = new THREE.MeshStandardMaterial({ map: base, roughnessMap: rm, metalnessMap: rm, roughness: 1, metalness: 1 });
  const car = new THREE.Group(); const body = new THREE.Mesh(g, mat); body.castShadow = body.receiveShadow = true; car.add(body);

  // ---- wheels, bumpers, mirrors, plate
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }); const steel = new THREE.MeshStandardMaterial({ color: 0x8f9294, roughness: 0.45, metalness: 0.85 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x2b2c2f, roughness: 0.7 }); const lampR = new THREE.MeshStandardMaterial({ color: 0x8a1410, roughness: 0.25 });
  const prof = [[0.2, -0.1], [0.3, -0.105], [0.335, -0.085], [0.35, -0.04], [0.35, 0.04], [0.335, 0.085], [0.3, 0.105], [0.2, 0.1]].map(([r, y]) => new THREE.Vector2(r, y));
  const tyreG = new THREE.LatheGeometry(prof, 22); tyreG.rotateX(Math.PI / 2);
  const hubG = new THREE.CylinderGeometry(0.2, 0.2, 0.15, 18); hubG.rotateX(Math.PI / 2); const capG = new THREE.SphereGeometry(0.19, 14, 8); capG.scale(1, 1, 0.25);
  const wheels = [];
  for (const xw of WH) for (const s of [-1, 1]) {
    const wgrp = new THREE.Group(); const t = new THREE.Mesh(tyreG, rubber), h = new THREE.Mesh(hubG, plastic), cp = new THREE.Mesh(capG, steel); cp.position.z = s * 0.075;
    for (const m of [t, h, cp]) { m.castShadow = m.receiveShadow = true; wgrp.add(m); }
    wgrp.position.set(xw, 0.35, s * 0.7); car.add(wgrp); wheels.push(wgrp);
  }
  wheels[2].position.y = 0.3; wheels[2].scale.set(1, 0.86, 1.08);          // the flat one (front, road side)
  const bump = new THREE.CapsuleGeometry(0.1, 1.36, 6, 12); bump.rotateX(Math.PI / 2);
  for (const [x, y, sc] of [[-2.07, 0.47, 0.75], [2.06, 0.42, 0.8]]) { const b = new THREE.Mesh(bump, plastic); b.position.set(x, y, 0); b.scale.set(sc, 1.25, 1); b.castShadow = true; car.add(b); }
  const mir = new THREE.SphereGeometry(0.09, 10, 8); for (const s of [-1, 1]) { const m = new THREE.Mesh(mir, mat.clone()); m.material.map = null; m.material.roughnessMap = m.material.metalnessMap = null; m.material.color.set(0xe6e5df); m.material.roughness = 0.4; m.material.metalness = 0; m.scale.set(0.75, 0.8, 1.3); m.position.set(0.82, 1.0, s * 0.86); m.castShadow = true; car.add(m); }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.115, 0.5), new THREE.MeshStandardMaterial({ color: 0xcfcdc4, roughness: 0.6 })); plate.position.set(-2.135, 0.62, 0); car.add(plate);
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.9), lampR); hl.position.set(-0.99, 1.36, 0); car.add(hl);     // high brake light strip
  car.userData.body = body;
  return car;
}
