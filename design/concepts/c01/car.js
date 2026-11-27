// A small white sedan, lofted from cross-sections (no boxes): body shell with real wheel arches, glazing, wheels, lamps, plate.
import * as THREE from 'three';
import { canvasTex, patch, rng } from './util.js';

function curve(keys) {   // Catmull-Rom through (s, v) keys
  return (s) => {
    const n = keys.length; if (s <= keys[0][0]) return keys[0][1]; if (s >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (s > keys[i + 1][0]) i++;
    const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(n - 1, i + 2)];
    const h = p2[0] - p1[0], t = (s - p1[0]) / h;
    const m1 = ((p2[1] - p0[1]) / (p2[0] - p0[0] || 1)) * h, m2 = ((p3[1] - p1[1]) / (p3[0] - p1[0] || 1)) * h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
}
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function buildCar() {
  const L = 4.2, J = 11, NS = 120;
  const yBase = curve([[0, 0.36], [0.22, 0.25], [0.5, 0.21], [3.7, 0.21], [3.98, 0.26], [4.2, 0.38]]);
  const yDeck = curve([[0, 0.60], [0.08, 0.70], [0.35, 0.78], [0.95, 0.9], [1.3, 0.93], [2.2, 0.945], [3.2, 0.97], [3.6, 1.02], [4.0, 1.01], [4.14, 0.94], [4.2, 0.82]]);
  const yRoofK = curve([[0.95, 0.9], [1.3, 1.16], [1.66, 1.4], [2.2, 1.47], [2.85, 1.445], [3.25, 1.33], [3.78, 1.01]]);
  const wK = curve([[0, 0.5], [0.05, 0.64], [0.2, 0.765], [0.6, 0.815], [2.1, 0.83], [3.6, 0.815], [4.0, 0.765], [4.15, 0.64], [4.2, 0.5]]);
  const wheels = [0.78, 3.38], Ra = 0.35, axle = 0.295;
  const ring = (s) => {
    const w = wK(s), yb = yBase(s), yd = yDeck(s);
    let ys = yb;
    for (const c of wheels) { const d = Math.abs(s - c); if (d < Ra) ys = Math.max(ys, axle + Math.sqrt(Ra * Ra - d * d)); }
    const yr = (s > 0.95 && s < 3.78) ? Math.max(yRoofK(s), yd) : yd;
    const g = sm(0.0, 0.3, (yr - yd) / 0.46), gh = Math.min(1, (yr - yd) / 0.46);
    const wr = w - 0.035 - 0.175 * gh;
    const lower = [[0, yb + 0.02], [0.6 * w, yb + 0.02], [0.93 * w, ys], [w, ys + 0.06], [w + 0.012, ys + (yd - ys) * 0.45], [w + 0.004, yd - 0.1], [w - 0.02, yd - 0.025]];
    const a = [[w - 0.06, yd + 0.005], [w * 0.75, yd + 0.022], [w * 0.5, yd + 0.03], [w * 0.25, yd + 0.034], [0, yd + 0.036]];
    const b = [[w - 0.05, yd + 0.008], [wr + 0.012, yr - 0.07], [wr - 0.06, yr - 0.012], [wr * 0.5, yr + 0.012], [0, yr + 0.02]];
    for (let k = 0; k < 5; k++) lower.push([a[k][0] + (b[k][0] - a[k][0]) * g, a[k][1] + (b[k][1] - a[k][1]) * g]);
    return { pts: lower, g };
  };
  const pos = [], uv = [], body = [], glass = [], gs = [];
  const RW = 2 * J;        // ring: j = 0..J on the right, J+1..2J-1 mirrored on the left
  for (let k = 0; k <= NS; k++) {
    const s = (k / NS) * L, r = ring(s); gs.push(r.g);
    for (let q = 0; q < RW; q++) {
      const j = q <= J ? q : 2 * J - q, sign = q <= J ? 1 : -1;
      pos.push(r.pts[j][0] * sign, r.pts[j][1], -L / 2 + s); uv.push(s / L, (j / J) * 0.75);
    }
  }
  const isGlass = (s, j, g) => {
    if (g < 0.93) { // raked screens
      if (j >= 8 && ((s > 1.04 && s < 1.7) || (s > 3.22 && s < 3.74)) && g > 0.25) return true;
      return false;
    }
    if (j === 7 && ((s > 1.3 && s < 1.97) || (s > 2.05 && s < 2.9) || (s > 2.95 && s < 3.3))) return true;
    if (j >= 8 && (s < 1.68 || s > 3.24)) return true;
    return false;
  };
  for (let k = 0; k < NS; k++) for (let q = 0; q < RW; q++) {
    const j = q < J ? q : 2 * J - q - 1;      // ring segment index (0..J-1) on either side
    const a = k * RW + q, b = k * RW + ((q + 1) % RW), c = a + RW, d = b + RW;
    const s = ((k + 0.5) / NS) * L;
    (isGlass(s, j, Math.min(gs[k], gs[k + 1])) ? glass : body).push(a, b, c, b, d, c);
  }
  // end caps
  for (const [k, front] of [[0, true], [NS, false]]) {
    const base = pos.length / 3; const s = front ? 0 : L; const r = ring(s);
    let cy = 0; for (const p of r.pts) cy += p[1]; cy /= r.pts.length;
    pos.push(0, cy, -L / 2 + s + (front ? -0.03 : 0.03)); uv.push(front ? 0.75 : 0.25, 0.76 + ((cy - 0.3) / 0.6) * 0.23);
    for (let q = 0; q < RW; q++) { const j = q <= J ? q : 2 * J - q, sign = q <= J ? 1 : -1; pos.push(r.pts[j][0] * sign, r.pts[j][1], -L / 2 + s); uv.push((front ? 0.75 : 0.25) + ((r.pts[j][0] * sign * (front ? -1 : 1)) / 0.55) * 0.24, 0.76 + ((r.pts[j][1] - 0.3) / 0.6) * 0.23); }
    for (let q = 0; q < RW; q++) { const a = base + 1 + q, b = base + 1 + ((q + 1) % RW); if (front) body.push(base, b, a); else body.push(base, a, b); }
  }
  const mk = (idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };

  const R = rng(4);
  const bodyTex = canvasTex(2048, 1024, (c, W, H) => {
    c.fillStyle = '#f1f0ea'; c.fillRect(0, 0, W, H);
    const X = (s) => (s / L) * W, Y = (j) => H * (1 - 0.75 * (j / J));
    // underside + lower trim
    c.fillStyle = '#121212'; c.fillRect(0, Y(2.2), W, H - Y(2.2));
    c.fillStyle = '#1a1a1a'; c.fillRect(0, Y(3.3), X(0.45), Y(2.2) - Y(3.3)); c.fillRect(X(3.8), Y(3.3), W - X(3.8), Y(2.2) - Y(3.3));
    // road dirt climbing up the flanks
    const g = c.createLinearGradient(0, Y(2.2), 0, Y(5.6)); g.addColorStop(0, 'rgba(128,108,80,0.85)'); g.addColorStop(0.5, 'rgba(150,130,100,0.35)'); g.addColorStop(1, 'rgba(160,140,110,0)');
    c.fillStyle = g; c.fillRect(0, Y(5.6), W, Y(2.2) - Y(5.6));
    for (let i = 0; i < 2600; i++) { const x = R() * W, y = Y(2.2 + R() * R() * 4.5); c.fillStyle = `rgba(120,100,74,${R() * 0.22})`; c.fillRect(x, y, 2 + R() * 5, 1 + R() * 3); }
    // seams
    c.strokeStyle = 'rgba(30,30,30,0.9)'; c.lineWidth = 3;
    for (const s of [1.12, 2.02, 2.93]) { c.beginPath(); c.moveTo(X(s), Y(2.6)); c.lineTo(X(s), Y(7)); c.stroke(); }
    c.lineWidth = 2.5; c.beginPath(); c.moveTo(X(1.02), Y(6.2)); c.lineTo(X(0.1), Y(6.0)); c.stroke();          // hood shut line
    c.beginPath(); c.moveTo(X(3.78), Y(6.4)); c.lineTo(X(4.12), Y(6.2)); c.stroke();                               // boot shut line
    c.beginPath(); c.moveTo(X(0.98), Y(7.6)); c.lineTo(X(0.98), Y(11)); c.stroke(); c.beginPath(); c.moveTo(X(3.78), Y(7.6)); c.lineTo(X(3.78), Y(11)); c.stroke();
    // handles, filler flap
    c.fillStyle = '#2a2a2a'; c.fillRect(X(1.82), Y(6.25), X(0.14), 9); c.fillRect(X(2.72), Y(6.25), X(0.14), 9);
    c.strokeStyle = 'rgba(40,40,40,0.8)'; c.lineWidth = 2; c.beginPath(); c.arc(X(3.5), Y(5.6), 16, 0, 6.283); c.stroke();
    // pillars / window surrounds
    c.fillStyle = '#141414'; c.fillRect(X(1.97), Y(8.05), X(0.08), Y(6.95) - Y(8.05)); c.fillRect(X(2.86), Y(8.05), X(0.04), Y(6.95) - Y(8.05));
    c.fillRect(X(1.3), Y(7.06), X(1.8), 5);
    // lamps wrapping round the corners
    c.fillStyle = '#c9cdd0'; c.fillRect(0, Y(6.4), X(0.2), Y(5.0) - Y(6.4)); c.fillStyle = '#e8e2c2'; c.fillRect(X(0.02), Y(6.2), X(0.1), Y(5.4) - Y(6.2));
    c.fillStyle = '#8e1410'; c.fillRect(X(4.02), Y(6.6), W - X(4.02), Y(5.3) - Y(6.6)); c.fillStyle = '#c4622a'; c.fillRect(X(4.02), Y(5.75), W - X(4.02), 7);
    // dust film + streaks on top surfaces
    for (let i = 0; i < 1400; i++) { const x = R() * W, y = Y(7 + R() * 4); c.fillStyle = `rgba(150,134,104,${R() * 0.07})`; c.fillRect(x, y, 6 + R() * 40, 2 + R() * 8); }
    // --- end caps strip (top quarter): rear on the left half, front on the right half
    const capX = (x, front) => (front ? 0.75 : 0.25) * W + (x / 0.55) * 0.24 * W, capY = (y) => H * (1 - (0.76 + ((y - 0.3) / 0.6) * 0.23));
    c.fillStyle = '#f1f0ea'; c.fillRect(0, 0, W, H * 0.25);
    for (const front of [false, true]) {
      c.fillStyle = '#161616'; c.fillRect(capX(-0.56, front), capY(0.5), capX(0.56, front) - capX(-0.56, front), capY(0.3) - capY(0.5));
      if (!front) {
        c.fillStyle = '#8e1410'; c.fillRect(capX(-0.56, false), capY(0.82), capX(-0.3, false) - capX(-0.56, false), capY(0.66) - capY(0.82)); c.fillRect(capX(0.3, false), capY(0.82), capX(0.56, false) - capX(0.3, false), capY(0.66) - capY(0.82));
        c.fillStyle = '#d8d6d0'; c.fillRect(capX(-0.36, false), capY(0.72), capX(-0.3, false) - capX(-0.36, false), capY(0.66) - capY(0.72)); c.fillRect(capX(0.3, false), capY(0.72), capX(0.36, false) - capX(0.3, false), capY(0.66) - capY(0.72));
        c.fillStyle = '#e6e6e0'; c.fillRect(capX(-0.24, false), capY(0.66), capX(0.24, false) - capX(-0.24, false), capY(0.54) - capY(0.66));
        c.strokeStyle = '#111'; c.lineWidth = 2; c.strokeRect(capX(-0.24, false), capY(0.66), capX(0.24, false) - capX(-0.24, false), capY(0.54) - capY(0.66));
        c.fillStyle = '#111'; c.font = 'bold 30px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('01  847 KBA', capX(0, false), (capY(0.66) + capY(0.54)) / 2 + 1);
        c.strokeStyle = 'rgba(30,30,30,0.9)'; c.lineWidth = 3; c.beginPath(); c.moveTo(capX(-0.5, false), capY(0.52)); c.lineTo(capX(0.5, false), capY(0.52)); c.stroke();
      } else {
        c.fillStyle = '#c9cdd0'; c.fillRect(capX(-0.56, true), capY(0.7), capX(-0.3, true) - capX(-0.56, true), capY(0.58) - capY(0.7)); c.fillRect(capX(0.3, true), capY(0.7), capX(0.56, true) - capX(0.3, true), capY(0.58) - capY(0.7));
        c.fillStyle = '#101010'; c.fillRect(capX(-0.28, true), capY(0.64), capX(0.28, true) - capX(-0.28, true), capY(0.56) - capY(0.64));
      }
    }
  });
  const paint = patch(new THREE.MeshPhysicalMaterial({ map: bodyTex, color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.18, envMapIntensity: 1.0 }), { dust: 0.16 });
  const glassMat = patch(new THREE.MeshStandardMaterial({ color: 0x0a0d10, roughness: 0.1, metalness: 0, envMapIntensity: 1.5 }), { dust: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 0.85 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  const hubTex = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#17181a'; c.fillRect(0, 0, w, h); c.translate(w / 2, h / 2);
    c.fillStyle = '#a9adb0'; c.beginPath(); c.arc(0, 0, 118, 0, 6.283); c.fill();
    c.fillStyle = '#2a2c2e'; for (let k = 0; k < 9; k++) { c.save(); c.rotate((k / 9) * 6.283); c.beginPath(); c.ellipse(0, -80, 13, 24, 0, 0, 6.283); c.fill(); c.restore(); }
    c.fillStyle = '#8b8f92'; c.beginPath(); c.arc(0, 0, 34, 0, 6.283); c.fill(); c.fillStyle = '#6a6e70'; c.beginPath(); c.arc(0, 0, 12, 0, 6.283); c.fill();
    c.fillStyle = 'rgba(110,90,60,0.35)'; c.beginPath(); c.arc(0, 0, 118, 0, 6.283); c.fill();
  });
  const hub = new THREE.MeshStandardMaterial({ map: hubTex, roughness: 0.45, metalness: 0.6 });
  const grp = new THREE.Group(); grp.name = 'sedan';
  const bm = new THREE.Mesh(mk(body), paint), gm = new THREE.Mesh(mk(glass), glassMat);
  grp.add(bm, gm);
  const tyreProfile = []; for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; tyreProfile.push(new THREE.Vector2(0.235 + Math.cos(a) * 0.055 + (Math.abs(Math.sin(a)) > 0.9 ? 0 : 0.0), Math.sin(a) * 0.092)); }
  tyreProfile.unshift(new THREE.Vector2(0.17, -0.092)); tyreProfile.push(new THREE.Vector2(0.17, 0.092));
  const tyreGeo = new THREE.LatheGeometry(tyreProfile, 28); tyreGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CircleGeometry(0.178, 24); hubGeo.rotateY(Math.PI / 2);
  const wellGeo = new THREE.CylinderGeometry(0.335, 0.335, 0.34, 20); wellGeo.rotateZ(Math.PI / 2);
  for (const s of wheels) for (const side of [-1, 1]) {
    const x = side * 0.715, z = -L / 2 + s;
    const t = new THREE.Mesh(tyreGeo, tyre); t.position.set(x, 0.29, z); grp.add(t);
    const hb = new THREE.Mesh(hubGeo, hub); hb.position.set(x + side * 0.078, 0.29, z); if (side < 0) hb.rotation.y = Math.PI; grp.add(hb);
    const wl = new THREE.Mesh(wellGeo, dark); wl.position.set(side * 0.56, 0.32, z); grp.add(wl);
  }
  // mirrors
  const mirGeo = new THREE.SphereGeometry(1, 10, 8);
  for (const side of [-1, 1]) { const m = new THREE.Mesh(mirGeo, paint); m.scale.set(0.085, 0.055, 0.045); m.position.set(side * 0.9, 1.0, -L / 2 + 1.4); grp.add(m); }
  // number plate and lamps stand proud of the cap
  const trim = new THREE.MeshStandardMaterial({ color: 0x7a0d0a, roughness: 0.25, emissive: 0x200000 });
  for (const side of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.03), trim); l.position.set(side * 0.44, 0.74, L / 2 + 0.005); l.rotation.y = side * 0.35; grp.add(l); }
  grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}
