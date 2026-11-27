// Street surface and furniture: road, kerbs, ariq, pavements, yard, decals, lamps, wires, fences, garages.
import * as THREE from 'three';
import { rng, canvasTex, fbm, vnoise } from './util.js';

export const LAY = {
  roadHalf: 4.0, z0: 34, z1: -142,
  ariq: [-5.1, -4.2], paveL: [-9.8, -5.1], gardenL: [-12.6, -9.8], facadeL: -12.6, treeLx: -7.2,
  stripR: [4.2, 7.4], paveR: [7.4, 10.4], treeRx: 5.8, lampX: 4.75,
};

export function buildGround(K, R) {
  K.use(null);
  const { z0, z1 } = LAY;
  const road = K.g('road'), kerb = K.g('kerb'), paveL = K.g('pavers'), conc = K.g('concrete');
  // road in 10 m slices (keeps vertex density reasonable for shading / future tiling)
  for (let z = z0; z > z1; z -= 16) road.quad([-4, 0, z], [4, 0, z], [4, 0, Math.max(z1, z - 16)], [-4, 0, Math.max(z1, z - 16)]);
  // kerbs: every stone is its own slightly misaligned block
  for (const side of [-1, 1]) {
    for (let z = z0; z > z1; z -= 1.0) {
      const dy = R.range(-0.012, 0.012), dx = R.range(-0.012, 0.012);
      const xa = side < 0 ? -4.2 + dx : 4.0 + dx, xb = xa + 0.2;
      const paintU = (Math.floor(-z) % 2 === 0) ? 0.02 : 0.52;       // alternate black / white stones
      const u0 = paintU + R.range(0, 0.2), u1 = u0 + 0.25, v0 = R.range(0, 0.5), v1 = v0 + 0.3;
      const q = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      const y1 = 0.17 + dy, za = z - 0.008, zb = z - 0.992;
      kerb.quad([xa, y1, za], [xb, y1, za], [xb, y1, zb], [xa, y1, zb], q);
      if (side < 0) { kerb.quad([xb, -0.02, za], [xb, -0.02, zb], [xb, y1, zb], [xb, y1, za], q); kerb.quad([xa, -0.5, zb], [xa, -0.5, za], [xa, y1, za], [xa, y1, zb], q); }
      else { kerb.quad([xa, -0.02, zb], [xa, -0.02, za], [xa, y1, za], [xa, y1, zb], q); kerb.quad([xb, 0.05, za], [xb, 0.05, zb], [xb, y1, zb], [xb, y1, za], q); }
    }
  }
  // ariq: concrete channel between kerb and pavement
  const [ax0, ax1] = LAY.ariq;
  const ch = K.g('channel');
  ch.quad([ax0, -0.5, z0], [ax1, -0.5, z0], [ax1, -0.5, z1], [ax0, -0.5, z1]);
  K.g('water').quad([ax0, -0.26, z0], [ax1, -0.26, z0], [ax1, -0.26, z1], [ax0, -0.26, z1]);
  // slab bridges over the ariq
  for (const z of [-9.5, -24.5, -45.5, -66.5]) { conc.box(ax0 - 0.15, 0.05, z - 0.75, ax1 + 0.02, 0.175, z + 0.75); }
  // left pavement with tree pits cut out
  const [px0, px1] = LAY.paveL;
  const pits = LAY.pitsL;
  let zc = z0;
  const stripsL = (za, zb) => paveL.quad([px0, 0.15, za], [px1, 0.15, za], [px1, 0.15, zb], [px0, 0.15, zb]);
  for (const pz of pits) {
    stripsL(zc, pz + 0.85);
    paveL.quad([px0, 0.15, pz + 0.85], [LAY.treeLx - 0.85, 0.15, pz + 0.85], [LAY.treeLx - 0.85, 0.15, pz - 0.85], [px0, 0.15, pz - 0.85]);
    paveL.quad([LAY.treeLx + 0.85, 0.15, pz + 0.85], [px1, 0.15, pz + 0.85], [px1, 0.15, pz - 0.85], [LAY.treeLx + 0.85, 0.15, pz - 0.85]);
    K.g('soil').quad([LAY.treeLx - 0.85, 0.1, pz + 0.85], [LAY.treeLx + 0.85, 0.1, pz + 0.85], [LAY.treeLx + 0.85, 0.1, pz - 0.85], [LAY.treeLx - 0.85, 0.1, pz - 0.85]);
    // pit surround: lime-washed kerb stones
    const w = K.g('whitewash');
    w.box(LAY.treeLx - 0.95, 0.1, pz + 0.75, LAY.treeLx + 0.95, 0.24, pz + 0.92, 'd'); w.box(LAY.treeLx - 0.95, 0.1, pz - 0.92, LAY.treeLx + 0.95, 0.24, pz - 0.75, 'd');
    w.box(LAY.treeLx - 0.95, 0.1, pz - 0.75, LAY.treeLx - 0.78, 0.24, pz + 0.75, 'd'); w.box(LAY.treeLx + 0.78, 0.1, pz - 0.75, LAY.treeLx + 0.95, 0.24, pz + 0.75, 'd');
    zc = pz - 0.85;
  }
  stripsL(zc, z1);
  conc.box(px1 - 0.12, -0.5, z1, px1, 0.16, z0, 'lbfd');   // pavement edge stone above the ariq (faces the water)
  // garden strip + entrance paths
  const [gx0, gx1] = LAY.gardenL;
  K.g('soil').quad([gx0, 0.12, z0], [gx1, 0.12, z0], [gx1, 0.12, z1 + 60], [gx0, 0.12, z1 + 60]);
  for (const e of LAY.entrances) conc.box(gx0, 0.1, e - 1.3, gx1 + 0.02, 0.155, e + 1.3, 'd');
  // right: bare-earth tree strip, pavement, yard
  const [sx0, sx1] = LAY.stripR, [rx0, rx1] = LAY.paveR;
  K.g('soil').quad([sx0, 0.11, z0], [sx1, 0.11, z0], [sx1, 0.11, z1], [sx0, 0.11, z1]);
  K.g('paversR').quad([sx1, 0.15, z0], [rx1, 0.15, z0], [rx1, 0.15, z1], [sx1, 0.15, z1]);
  conc.box(rx1, 0.0, z1, rx1 + 0.12, 0.17, z0, 'd');
  K.g('yard').quad([rx1 + 0.12, 0.1, z0], [140, 0.1, z0], [140, 0.1, z1], [rx1 + 0.12, 0.1, z1]);
  conc.box(15.0, 0.08, -46, 76, 0.13, -43.4, 'd');        // apron along the panel block
  // behind the brick block and far ground
  K.g('yard').quad([-140, 0.08, z0], [gx0, 0.08, z0], [gx0, 0.08, z1 + 60], [-140, 0.08, z1 + 60]);
  K.g('yard').quad([-140, 0.08, z1 + 60], [px0, 0.08, z1 + 60], [px0, 0.08, z1], [-140, 0.08, z1]);
  // plaza in front of the mosque
  K.g('plaza').quad([-140, 0.02, z1], [140, 0.02, z1], [140, 0.02, -420], [-140, 0.02, -420]);
  K.g('yard').quad([-400, -0.62, 200], [400, -0.62, 200], [400, -0.62, -700], [-400, -0.62, -700]);
}

// one overlay for everything painted or spilt on the road
export function roadOverlayTexture() {
  return canvasTex(1024, 4096, (c, W, H) => {
    const R = rng(31);
    c.clearRect(0, 0, W, H);
    const Zs = LAY.z0 - LAY.z1;                       // metres along
    const X = (x) => ((x + 4) / 8) * W, Y = (z) => ((LAY.z0 - z) / Zs) * H;   // canvas top = near end (z0)
    // repair patches
    for (let i = 0; i < 26; i++) {
      const z = LAY.z0 - R() * Zs, x = R.range(-3.6, 2.2), w = R.range(0.8, 3.2), l = R.range(1.2, 7);
      const dark = R.chance(0.6);
      c.fillStyle = dark ? `rgba(38,38,40,${R.range(0.35, 0.6)})` : `rgba(172,168,158,${R.range(0.25, 0.45)})`;
      c.fillRect(X(x), Y(z), X(x + w) - X(x), Y(z - l) - Y(z));
      c.strokeStyle = 'rgba(16,16,18,0.7)'; c.lineWidth = 3; c.strokeRect(X(x), Y(z), X(x + w) - X(x), Y(z - l) - Y(z));
    }
    // tar-sealed cracks
    c.strokeStyle = 'rgba(14,14,16,0.75)'; c.lineCap = 'round';
    for (let i = 0; i < 36; i++) {
      let z = LAY.z0 - R() * Zs, x = R.range(-3.8, 3.8); c.lineWidth = R.range(2.5, 5); c.beginPath(); c.moveTo(X(x), Y(z));
      const n = R.int(5, 14), along = R.chance(0.6);
      for (let k = 0; k < n; k++) { x += along ? R.range(-0.18, 0.18) : R.range(0.2, 0.7); z -= along ? R.range(0.5, 1.6) : R.range(-0.25, 0.25); c.lineTo(X(x), Y(z)); }
      c.stroke();
    }
    // wheel-track polish (lighter, smoother bands) and a darker oil line between them
    for (const tx of [-2.9, -1.2, 1.2, 2.9]) { const g = c.createLinearGradient(X(tx - 0.45), 0, X(tx + 0.45), 0); g.addColorStop(0, 'rgba(190,186,176,0)'); g.addColorStop(0.5, 'rgba(190,186,176,0.14)'); g.addColorStop(1, 'rgba(190,186,176,0)'); c.fillStyle = g; c.fillRect(X(tx - 0.45), 0, X(0.9) - X(0), H); }
    for (const tx of [-2.05, 2.05]) { const g = c.createLinearGradient(X(tx - 0.3), 0, X(tx + 0.3), 0); g.addColorStop(0, 'rgba(20,20,22,0)'); g.addColorStop(0.5, 'rgba(20,20,22,0.16)'); g.addColorStop(1, 'rgba(20,20,22,0)'); c.fillStyle = g; c.fillRect(X(tx - 0.3), 0, X(0.6) - X(0), H); }
    // oil stains
    for (let i = 0; i < 40; i++) { const z = LAY.z0 - R() * Zs, x = R.chance(0.5) ? R.range(2.0, 3.6) : R.range(-3.8, 3.8), r = R.range(0.15, 0.6);
      const g = c.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), X(r) - X(0)); g.addColorStop(0, `rgba(12,12,14,${R.range(0.3, 0.6)})`); g.addColorStop(1, 'rgba(12,12,14,0)');
      c.fillStyle = g; c.save(); c.translate(X(x), Y(z)); c.scale(1, (W / 8) / (H / Zs) * 0.4); c.translate(-X(x), -Y(z)); c.fillRect(X(x - r), Y(z + r * 4), X(2 * r) - X(0), Y(z - r * 4) - Y(z + r * 4)); c.restore(); }
    // centre dashes, worn
    for (let z = LAY.z0 - 2; z > LAY.z1 + 4; z -= 9) {
      c.fillStyle = 'rgba(226,222,208,0.9)'; c.fillRect(X(-0.07), Y(z), X(0.14) - X(0), Y(z - 3) - Y(z));
    }
    // edge lines, mostly gone
    c.fillStyle = 'rgba(220,216,200,0.5)'; c.fillRect(X(-3.72), 0, X(0.1) - X(0), H); c.fillRect(X(3.62), 0, X(0.1) - X(0), H);
    // pedestrian crossing ahead of the car
    for (let k = 0; k < 9; k++) { c.fillStyle = 'rgba(228,224,210,0.92)'; c.fillRect(X(-3.5 + k * 0.82), Y(-21), X(0.42) - X(0), Y(-24.2) - Y(-21)); }
    // dust and leaf-rot drifts against both kerbs (painted after the wear so they stay)
    for (const side of [-1, 1]) for (let y = 0; y < H; y += 6) {
      const w = (0.25 + 0.9 * fbm(y / 130 + side * 9, 3.3, 3)) * (W / 8);
      const g = side < 0 ? c.createLinearGradient(0, 0, w, 0) : c.createLinearGradient(W, 0, W - w, 0);
      g.addColorStop(0, 'rgba(120,104,78,0.7)'); g.addColorStop(1, 'rgba(120,104,78,0)'); c.fillStyle = g;
      if (side < 0) c.fillRect(0, y, w, 6); else c.fillRect(W - w, y, w, 6);
    }
  });
}

export function kerbTexture() {
  return canvasTex(512, 256, (c, W, H) => {
    const R = rng(8);
    c.fillStyle = '#2b2b2e'; c.fillRect(0, 0, W / 2, H); c.fillStyle = '#d6d3c8'; c.fillRect(W / 2, 0, W / 2, H);
    for (let i = 0; i < 420; i++) { const x = R() * W, y = R() * H, s = R() * R() * 9 + 1; c.fillStyle = `rgba(${132 + R() * 24},${126 + R() * 22},${114 + R() * 20},${0.35 + R() * 0.5})`; c.beginPath(); c.ellipse(x, y, s, s * R.range(0.3, 1), R() * 3, 0, 6.283); c.fill(); }
    for (let i = 0; i < 1400; i++) { c.fillStyle = `rgba(${90 + R() * 60},${84 + R() * 50},${70 + R() * 40},${R() * 0.12})`; c.fillRect(R() * W, R() * H, 2 + R() * 3, 4 + R() * 22); }
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(120,104,80,0.0)'); g.addColorStop(1, 'rgba(120,104,80,0.28)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  }, { repeat: true });
}

export function manholeTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.translate(w / 2, h / 2);
    c.fillStyle = 'rgba(28,26,24,0.95)'; c.beginPath(); c.arc(0, 0, 124, 0, 6.283); c.fill();
    c.fillStyle = '#4a4138'; c.beginPath(); c.arc(0, 0, 108, 0, 6.283); c.fill();
    c.strokeStyle = '#2a251f'; c.lineWidth = 5;
    for (let r = 20; r < 108; r += 22) { c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke(); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; c.beginPath(); c.moveTo(Math.cos(a) * 20, Math.sin(a) * 20); c.lineTo(Math.cos(a) * 106, Math.sin(a) * 106); c.stroke(); }
    c.fillStyle = 'rgba(120,80,40,0.3)'; c.beginPath(); c.arc(0, 0, 108, 0, 6.283); c.fill();
  });
}

// scattered fallen leaves (alpha) - used on kerb lines, pavement and the car
export function litterTexture() {
  return canvasTex(512, 512, (c, w, h) => {
    const R = rng(12); c.clearRect(0, 0, w, h);
    for (let i = 0; i < 230; i++) {
      const x = R() * w, y = R() * h, s = R.range(3.5, 8), a = R() * 6.283;
      const t = R(); const col = t < 0.6 ? [128 + R() * 34, 104 + R() * 26, 62 + R() * 18] : t < 0.9 ? [98 + R() * 24, 74 + R() * 18, 46] : [96, 108 + R() * 20, 56];
      c.save(); c.translate(x, y); c.rotate(a); c.scale(1, R.range(0.45, 1)); c.fillStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${R.range(0.75, 1)})`;
      c.beginPath(); for (let k = 0; k < 14; k++) { const th = (k / 14) * 6.283, r = s * (k % 2 ? R.range(0.5, 0.8) : R.range(0.8, 1.15)); c.lineTo(Math.cos(th) * r, Math.sin(th) * r); } c.closePath(); c.fill(); c.restore();
    }
  }, { repeat: true });
}

// tall road lamp: tapered pole, curved arm, cobra head. Returns the lens position.
export function lampPost(K, x, z, towardX = -1, H = 9.4) {
  K.use(null);
  const m = K.g('lampMetal').color(0.42, 0.44, 0.43);
  m.tube([x, 0.0, z], [x, 1.2, z], 0.13, 0.11, 10); m.tube([x, 1.2, z], [x, H - 1.0, z], 0.095, 0.06, 10);
  const pts = []; for (let k = 0; k <= 8; k++) { const t = k / 8, a = t * Math.PI * 0.5; pts.push([x + towardX * Math.sin(a) * 2.0 * (0.25 + 0.75 * t), H - 1.0 + Math.sin(a * 0.9) * 1.1 + t * 0.1, z]); }
  for (let k = 0; k < 8; k++) m.tube(pts[k], pts[k + 1], 0.055 - k * 0.002, 0.053 - k * 0.002, 6);
  const tip = pts[8];
  K.g('lampMetal').color(0.36, 0.37, 0.36);
  const g = new THREE.SphereGeometry(1, 12, 8); K.g('lampMetal').add(g, new THREE.Matrix4().compose(new THREE.Vector3(tip[0] + towardX * 0.38, tip[1] - 0.02, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), towardX * 0.12), new THREE.Vector3(0.48, 0.11, 0.17)));
  // box with clamps half-way up, every pole in the city has one
  K.g('lampMetal').color(0.3, 0.31, 0.3).box(x - 0.1, 2.2, z - 0.16, x + 0.1, 2.75, z - 0.08);
  return new THREE.Vector3(tip[0] + towardX * 0.42, tip[1] - 0.13, z);
}

export function wire(K, a, b, sag = 0.6, r = 0.012) {
  K.use(null); const m = K.g('wire').color(0.04, 0.04, 0.04); const N = 10; let prev = null;
  for (let k = 0; k <= N; k++) { const t = k / N; const p = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t]; if (prev) m.tube(prev, p, r, r, 3); prev = p; }
}

// low welded garden fence along the brick block
export function gardenFence(K, x, zA, zB, gaps) {
  K.use(null); const R = rng(17);
  const m = K.g('fence');
  for (let z = zA; z > zB; z -= 2.0) {
    if (gaps.some((g) => Math.abs(z - 1 - g) < 2.3)) continue;
    const c = R.chance(0.2) ? [0.46, 0.4, 0.14] : [0.2, 0.34, 0.22]; const v = R.range(0.8, 1.1); m.color(c[0] * v, c[1] * v, c[2] * v);
    const lean = R.range(-0.03, 0.03);
    m.box(x - 0.025, 0.1, z - 0.025, x + 0.025, 0.78, z + 0.025);
    m.box(x - 0.012 + lean, 0.68, z - 2, x + 0.012 + lean, 0.72, z); m.box(x - 0.012, 0.22, z - 2, x + 0.012, 0.26, z);
    for (let k = 1; k < 10; k++) m.box(x - 0.008 + lean * 0.5, 0.22, z - k * 0.2 - 0.008, x + 0.008 + lean * 0.5, 0.7, z - k * 0.2 + 0.008, 'du');
  }
}

// row of sheet-metal garages in the yard
export function garages(K, x0, z, n) {
  K.use(null); const R = rng(23);
  for (let i = 0; i < n; i++) {
    const xa = x0 + i * 3.5, xb = xa + 3.4, h = 2.35 + R.range(0, 0.25), zf = z + R.range(-0.2, 0.2), zb = zf - 5.8;
    const body = K.g(R.chance(0.5) ? 'corrugated' : 'rusty');
    body.box(xa, 0.1, zb, xb, h, zf, 'df');
    K.g('corrugated').box(xa - 0.1, h, zb - 0.1, xb + 0.1, h + 0.06, zf + 0.25);
    const col = R.pick([[0.24, 0.36, 0.46], [0.3, 0.4, 0.3], [0.44, 0.24, 0.15], [0.5, 0.48, 0.42], [0.35, 0.2, 0.14]]);
    const d = K.g('shutter').color(col[0], col[1], col[2]);
    d.quad([xa, 0.1, zf], [xb, 0.1, zf], [xb, h, zf], [xa, h, zf]);
    const mm = K.g('metal').color(0.14, 0.13, 0.12); mm.box((xa + xb) / 2 - 0.02, 0.1, zf, (xa + xb) / 2 + 0.02, h, zf + 0.02); mm.box(xa, h - 0.05, zf, xb, h, zf + 0.03);
  }
}
