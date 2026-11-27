// Procedural texture array: every static surface in the city samples one of these layers.
import * as THREE from 'three';
import { L, mulberry32 } from './util.js';

const S = 512;

function makeNoise(seed) {
  // Tileable fractal value noise, S x S, values in 0..1.
  const rnd = mulberry32(seed);
  const out = new Float32Array(S * S);
  let amp = 1, total = 0;
  for (const cells of [4, 8, 16, 32, 64, 128]) {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    const k = cells / S;
    for (let y = 0; y < S; y++) {
      const fy = y * k, y0 = Math.floor(fy), ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < S; x++) {
        const fx = x * k, x0 = Math.floor(fx), tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % cells, c1 = (x0 + 1) % cells;
        const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx;
        const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
        out[y * S + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export function buildTextureArray(renderer) {
  const N1 = makeNoise(11), N2 = makeNoise(97);
  const data = new Uint8Array(S * S * 4 * L.COUNT);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const rnd = mulberry32(2026);
  const R = (a, b) => a + rnd() * (b - a);

  // Fill with a noisy base colour. amp = large-scale variation, grain = per-pixel speckle.
  function base(r, g, b, amp = 0.1, grain = 10, noise = N1, ox = 0, oy = 0) {
    const img = c.createImageData(S, S), d = img.data;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = noise[((y + oy) % S) * S + ((x + ox) % S)] - 0.5;
      const v = 1 + n * 2 * amp, gr = (rnd() - 0.5) * grain;
      const i = (y * S + x) * 4;
      d[i] = r * v + gr; d[i + 1] = g * v + gr; d[i + 2] = b * v + gr; d[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }
  function rect(x, y, w, h, col) { c.fillStyle = col; c.fillRect(x, y, w, h); }
  function line(x0, y0, x1, y1, col, w = 1) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
  function cracks(n, col, len = 80) {
    for (let i = 0; i < n; i++) {
      let x = R(0, S), y = R(0, S), a = R(0, 6.28);
      c.strokeStyle = col; c.lineWidth = R(0.6, 1.6); c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < len / 8; k++) { a += R(-0.6, 0.6); x += Math.cos(a) * 8; y += Math.sin(a) * 8; c.lineTo(x, y); }
      c.stroke();
    }
  }
  function blotches(n, col, rmin, rmax) {
    for (let i = 0; i < n; i++) {
      const x = R(0, S), y = R(0, S), r = R(rmin, rmax);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { c.save(); c.translate(dx, dy); c.fillRect(x - r, y - r, r * 2, r * 2); c.restore(); }
    }
  }
  function streaks(n, col) {
    for (let i = 0; i < n; i++) {
      const x = R(0, S), y = R(0, S * 0.8), h = R(40, 200), w = R(3, 12);
      const g = c.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x, y, w, h);
    }
  }
  function store(layer) {
    const img = c.getImageData(0, 0, S, S).data;
    const off = layer * S * S * 4;
    for (let y = 0; y < S; y++) {
      // flip so canvas top = v 1
      data.set(img.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), off + y * S * 4);
    }
  }

  // A window drawn at cell (cx = bay centre x, floor bottom y). Facade tiles are 2 bays x 2 floors.
  function win(bx, fy, w, h, sill, o = {}) {
    const x = bx - w / 2, y = fy - sill - h;
    const frame = o.frame || '#e9e6dc';
    rect(x - 5, y - 5, w + 10, h + 10, o.surround || 'rgba(0,0,0,0.18)');
    rect(x - 3, y - 3, w + 6, h + 6, frame);
    const g = c.createLinearGradient(x, y, x + w * 0.4, y + h);
    g.addColorStop(0, o.g0 || '#2c3a46'); g.addColorStop(0.5, o.g1 || '#141c24'); g.addColorStop(1, o.g2 || '#27323a');
    c.fillStyle = g; c.fillRect(x, y, w, h);
    if (o.curtain) { rect(x, y, w * o.curtain, h, o.curtainCol || 'rgba(214,206,188,0.55)'); }
    if (o.broken) {
      c.fillStyle = '#06080a'; c.beginPath(); c.moveTo(x + w * 0.2, y + h); c.lineTo(x + w * 0.35, y + h * 0.3); c.lineTo(x + w * 0.55, y + h * 0.55);
      c.lineTo(x + w * 0.7, y + h * 0.15); c.lineTo(x + w * 0.9, y + h); c.fill();
    }
    // glare
    c.fillStyle = 'rgba(190,215,235,0.10)'; c.beginPath(); c.moveTo(x, y + h * 0.7); c.lineTo(x + w * 0.5, y); c.lineTo(x + w * 0.75, y); c.lineTo(x, y + h); c.fill();
    rect(x + w * (o.mull || 0.5) - 2, y, 4, h, frame);
    if (o.transom !== false) rect(x, y + h * 0.3 - 2, w, 4, frame);
    rect(x - 7, y + h + 3, w + 14, 5, o.sillCol || '#d8d4c8');
    rect(x - 7, y + h + 8, w + 14, 3, 'rgba(0,0,0,0.25)');
    const sg = c.createLinearGradient(0, y + h + 10, 0, y + h + 70);
    sg.addColorStop(0, 'rgba(40,30,20,0.22)'); sg.addColorStop(1, 'rgba(40,30,20,0)');
    c.fillStyle = sg; c.fillRect(x + 6, y + h + 10, w - 12, 60);
    if (o.ac) { rect(x + w - 30, y + h + 12, 40, 26, '#d9d9d6'); rect(x + w - 26, y + h + 16, 32, 18, '#9a9c9c'); for (let i = 0; i < 4; i++) rect(x + w - 26, y + h + 17 + i * 5, 32, 1, '#5d6060'); }
  }
  const CELLS = [[128, 256], [384, 256], [128, 512], [384, 512]];

  // ---------------------------------------------------------------- ground
  base(98, 97, 99, 0.10, 18); cracks(9, 'rgba(34,34,36,0.6)', 140); blotches(8, 'rgba(126,124,122,0.28)', 20, 70); blotches(5, 'rgba(56,56,58,0.3)', 10, 50);
  store(L.ASPHALT);
  const asphalt = c.getImageData(0, 0, S, S);

  c.putImageData(asphalt, 0, 0);
  for (let y = 0; y < S; y += 256) rect(250, y + 20, 12, 110, 'rgba(226,224,214,0.85)');
  rect(10, 0, 6, S, 'rgba(210,208,200,0.5)'); rect(S - 16, 0, 6, S, 'rgba(210,208,200,0.5)');
  blotches(6, 'rgba(60,60,62,0.35)', 20, 60);
  store(L.ROAD_DASH);

  c.putImageData(asphalt, 0, 0);
  rect(246, 0, 5, S, 'rgba(232,230,220,0.9)'); rect(261, 0, 5, S, 'rgba(232,230,220,0.9)');
  rect(8, 0, 7, S, 'rgba(226,224,214,0.8)'); rect(S - 15, 0, 7, S, 'rgba(226,224,214,0.8)');
  for (let y = 0; y < S; y += 256) { rect(126, y + 20, 7, 110, 'rgba(226,224,214,0.85)'); rect(379, y + 20, 7, 110, 'rgba(226,224,214,0.85)'); }
  blotches(8, 'rgba(60,60,62,0.35)', 20, 70);
  store(L.ROAD_MAJOR);

  base(150, 146, 138, 0.07, 12);
  for (let y = 0; y < S; y += 32) for (let x = 0; x < S; x += 64) {
    const ox = (y / 32) % 2 ? 32 : 0;
    c.strokeStyle = 'rgba(70,66,60,0.55)'; c.lineWidth = 1.5; c.strokeRect(((x + ox) % S) + 0.5, y + 0.5, 64, 32);
    if (rnd() < 0.3) rect((x + ox) % S + 2, y + 2, 60, 28, `rgba(${rnd() < 0.5 ? '110,104,96' : '176,170,160'},0.25)`);
  }
  blotches(6, 'rgba(90,80,60,0.2)', 20, 80);
  store(L.SIDEWALK);

  base(92, 112, 58, 0.22, 26, N2);
  blotches(14, 'rgba(150,140,80,0.28)', 20, 90); blotches(10, 'rgba(50,80,34,0.35)', 15, 70);
  for (let i = 0; i < 2600; i++) { const x = R(0, S), y = R(0, S); line(x, y, x + R(-2, 2), y - R(2, 6), rnd() < 0.5 ? 'rgba(122,146,70,0.7)' : 'rgba(58,84,40,0.7)', 1); }
  store(L.GRASS);

  base(60, 72, 42, 0.25, 26, N1, 100, 40);
  blotches(18, 'rgba(96,74,44,0.4)', 10, 60); blotches(12, 'rgba(30,44,24,0.5)', 20, 90);
  for (let i = 0; i < 1500; i++) rect(R(0, S), R(0, S), R(1, 4), R(1, 3), rnd() < 0.5 ? 'rgba(120,96,50,0.6)' : 'rgba(40,58,30,0.6)');
  store(L.FOREST);

  base(150, 132, 96, 0.14, 20, N2, 50, 200);
  for (let y = 6; y < S; y += 16) rect(0, y, S, 5, 'rgba(96,80,54,0.22)');
  blotches(10, 'rgba(120,130,70,0.25)', 20, 80);
  store(L.FIELD);

  base(188, 176, 160, 0.06, 10);
  for (let y = 0; y < S; y += 64) for (let x = 0; x < S; x += 64) {
    const alt = ((x + y) / 64) % 2;
    rect(x + 1, y + 1, 62, 62, alt ? 'rgba(160,140,126,0.35)' : 'rgba(214,204,190,0.25)');
    c.strokeStyle = 'rgba(80,70,62,0.6)'; c.lineWidth = 1.5; c.strokeRect(x + 0.5, y + 0.5, 64, 64);
  }
  for (let y = 0; y < S; y += 256) for (let x = 0; x < S; x += 256) {
    c.save(); c.translate(x + 128, y + 128); c.rotate(Math.PI / 4); rect(-30, -30, 60, 60, 'rgba(120,70,60,0.35)'); rect(-14, -14, 28, 28, 'rgba(60,110,120,0.35)'); c.restore();
  }
  blotches(6, 'rgba(70,60,50,0.2)', 20, 80);
  store(L.PLAZA);

  c.putImageData(asphalt, 0, 0);
  c.fillStyle = 'rgba(110,110,110,0.25)'; c.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 160) rect(x, 0, 5, 300, 'rgba(225,225,215,0.7)');
  rect(0, 300, S, 5, 'rgba(225,225,215,0.7)');
  blotches(7, 'rgba(20,20,20,0.35)', 10, 40);
  store(L.PARKING);

  base(108, 100, 92, 0.16, 46);
  for (let y = 8; y < S; y += 64) { rect(40, y, S - 80, 26, '#4a3b2e'); rect(40, y, S - 80, 3, '#63503e'); rect(40, y + 23, S - 80, 3, '#2c221a'); }
  for (const x of [132, 366]) { rect(x - 2, 0, 18, S, '#3a3836'); rect(x + 2, 0, 9, S, '#9a9896'); rect(x + 4, 0, 4, S, '#d0cfcd'); }
  store(L.RAIL);

  base(44, 86, 96, 0.18, 6, N2);
  blotches(20, 'rgba(90,150,150,0.22)', 20, 80); blotches(14, 'rgba(16,44,56,0.4)', 20, 90);
  for (let i = 0; i < 140; i++) { const x = R(0, S), y = R(0, S); line(x, y, x + R(10, 34), y + R(-2, 2), 'rgba(170,210,214,0.2)', 1.2); }
  store(L.WATER);

  base(166, 154, 132, 0.10, 30);
  for (let i = 0; i < 900; i++) rect(R(0, S), R(0, S), R(1, 4), R(1, 4), rnd() < 0.5 ? 'rgba(110,100,84,0.6)' : 'rgba(200,192,172,0.6)');
  store(L.PATH);

  base(138, 126, 104, 0.16, 22, N2, 300, 120);
  blotches(12, 'rgba(100,112,62,0.30)', 15, 60); blotches(10, 'rgba(96,84,64,0.35)', 20, 90); blotches(8, 'rgba(176,166,144,0.3)', 20, 80);
  for (let i = 0; i < 700; i++) rect(R(0, S), R(0, S), R(1, 3), R(1, 3), rnd() < 0.5 ? 'rgba(84,76,62,0.7)' : 'rgba(190,182,160,0.6)');
  for (let i = 0; i < 500; i++) { const x = R(0, S), y = R(0, S); line(x, y, x + R(-2, 2), y - R(2, 5), 'rgba(104,122,62,0.6)', 1); }
  cracks(5, 'rgba(70,60,46,0.35)', 100);
  store(L.GROUND);

  base(74, 124, 62, 0.08, 14);
  for (let x = 0; x < S; x += 128) rect(x, 0, 64, S, 'rgba(255,255,255,0.05)');
  store(L.PITCH);

  // ---------------------------------------------------------------- facades (2 bays x 2 floors per tile)
  function plaster() { base(232, 226, 214, 0.05, 9, N2); streaks(9, 'rgba(90,70,50,0.10)'); blotches(6, 'rgba(120,100,80,0.10)', 20, 90); cracks(2, 'rgba(60,50,40,0.25)', 120); }
  plaster(); rect(0, S - 26, S, 26, 'rgba(70,60,50,0.14)'); rect(0, 250, S, 26, 'rgba(70,60,50,0.07)');
  store(L.PLASTER);
  plaster();
  CELLS.forEach(([bx, fy], i) => win(bx, fy, 100, 116, 76, { frame: i % 2 ? '#e4dfd2' : '#7a5a40', curtain: i === 1 ? 0.45 : 0, ac: i === 2, broken: i === 3 }));
  rect(0, 254, S, 4, 'rgba(0,0,0,0.08)');
  store(L.PLASTER_WIN);

  function panel() {
    base(196, 190, 176, 0.06, 26); blotches(8, 'rgba(70,60,50,0.12)', 30, 100); streaks(8, 'rgba(60,50,40,0.12)');
    for (const x of [0, 256]) { rect(x - 2, 0, 5, S, 'rgba(50,46,42,0.75)'); rect(x + 3, 0, 2, S, 'rgba(255,255,255,0.15)'); }
    for (const y of [0, 256]) { rect(0, y - 2, S, 5, 'rgba(50,46,42,0.75)'); rect(0, y + 3, S, 2, 'rgba(255,255,255,0.12)'); }
  }
  panel();
  CELLS.forEach(([bx, fy], i) => {
    if (i === 0 || i === 3) {
      // glazed loggia: the improvised balcony glazing every Tashkent block has
      const x = bx - 104, y = fy - 232, w = 208, h = 216;
      rect(x - 4, y - 4, w + 8, h + 8, 'rgba(0,0,0,0.3)');
      const cols = i === 0 ? ['#7fa7b8', '#cfd8d8'] : ['#c9b98a', '#e8e2d0'];
      const g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#31414c'); g.addColorStop(1, '#18222a');
      c.fillStyle = g; c.fillRect(x, y, w, 118);
      for (let k = 0; k <= 4; k++) rect(x + k * (w / 4) - 2, y, 4, 118, cols[1]);
      rect(x, y, w, 5, cols[1]); rect(x, y + 56, w, 3, cols[1]);
      rect(x, y + 118, w, h - 118, cols[0]);
      for (let k = 0; k < 26; k++) rect(x + k * 8, y + 118, 2, h - 118, 'rgba(0,0,0,0.12)');
      rect(x, y + 118, w, 5, 'rgba(255,255,255,0.3)'); rect(x, y + h - 4, w, 4, 'rgba(0,0,0,0.3)');
      if (i === 3) rect(x + 110, y + 8, 80, 104, 'rgba(206,196,170,0.5)');
    } else win(bx, fy, 122, 116, 78, { frame: i === 1 ? '#dfe3e2' : '#8fa9b6', mull: 0.34, curtain: i === 2 ? 0.34 : 0, ac: i === 1 });
  });
  store(L.PANEL_WIN);
  panel(); store(L.PANEL);

  function brick() {
    base(200, 172, 116, 0.10, 20, N2, 40, 90);
    for (let y = 0, r = 0; y < S; y += 8, r++) {
      rect(0, y, S, 1.5, 'rgba(120,100,70,0.55)');
      for (let x = (r % 2) * 13; x < S; x += 26) {
        rect(x, y, 1.5, 8, 'rgba(120,100,70,0.5)');
        if (rnd() < 0.16) rect(x + 2, y + 2, 23, 6, `rgba(${rnd() < 0.5 ? '160,120,70' : '226,206,150'},0.35)`);
      }
    }
    streaks(6, 'rgba(70,50,30,0.10)');
  }
  brick();
  CELLS.forEach(([bx, fy], i) => { rect(bx - 62, fy - 76 - 116 - 16, 124, 12, '#e6e0d0'); win(bx, fy, 104, 116, 76, { frame: '#efece4', curtain: i === 0 ? 0.5 : 0, ac: i === 3, broken: i === 1, mull: 0.5 }); });
  rect(0, 252, S, 7, 'rgba(230,224,208,0.7)'); rect(0, 0, S, 5, 'rgba(230,224,208,0.7)');
  store(L.BRICK_WIN);
  brick(); store(L.BRICK);

  // glass curtain wall
  {
    const g = c.createLinearGradient(0, 0, S, S); g.addColorStop(0, '#5f8ea6'); g.addColorStop(0.5, '#2c5068'); g.addColorStop(1, '#4b7d95');
    c.fillStyle = g; c.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 128) for (let x = 0; x < S; x += 64) {
      const a = rnd();
      rect(x, y, 64, 128, `rgba(${a < 0.3 ? '170,210,230' : a < 0.6 ? '10,30,48' : '60,110,140'},${0.10 + rnd() * 0.22})`);
    }
    for (let y = 0; y < S; y += 256) { rect(0, y + 214, S, 42, 'rgba(18,36,50,0.75)'); }
    for (let x = 0; x < S; x += 64) rect(x - 1.5, 0, 3, S, '#c8d2d6');
    for (let y = 0; y < S; y += 128) rect(0, y - 1.5, S, 3, '#aeb9be');
    blotches(8, 'rgba(255,255,255,0.10)', 30, 110);
  }
  store(L.GLASS);

  base(214, 210, 200, 0.05, 12); streaks(8, 'rgba(60,50,40,0.12)');
  for (const fy of [256, 512]) {
    const y = fy - 78 - 110;
    rect(0, y - 4, S, 118, 'rgba(0,0,0,0.25)');
    const g = c.createLinearGradient(0, y, 0, y + 110); g.addColorStop(0, '#34485a'); g.addColorStop(1, '#16222c');
    c.fillStyle = g; c.fillRect(0, y, S, 110);
    for (let x = 0; x < S; x += 64) rect(x - 2, y, 4, 110, '#c9c9c4');
    rect(0, y + 110, S, 6, '#e6e4dc'); rect(0, fy - 6, S, 6, 'rgba(0,0,0,0.12)');
  }
  blotches(6, 'rgba(255,255,255,0.06)', 30, 100);
  store(L.OFFICE_WIN);

  base(172, 178, 182, 0.05, 10);
  for (let x = 0; x < S; x += 16) { const g = c.createLinearGradient(x, 0, x + 16, 0); g.addColorStop(0, 'rgba(0,0,0,0.22)'); g.addColorStop(0.5, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0.22)'); c.fillStyle = g; c.fillRect(x, 0, 16, S); }
  for (const y of [0, 256]) rect(0, y, S, 3, 'rgba(40,40,40,0.5)');
  streaks(12, 'rgba(120,70,40,0.22)');
  store(L.METAL);

  function clay() {
    base(182, 152, 110, 0.14, 26, N1, 200, 300);
    for (let i = 0; i < 1400; i++) { const x = R(0, S), y = R(0, S); line(x, y, x + R(-5, 5), y + R(-2, 2), 'rgba(214,190,140,0.5)', 1); }
    cracks(7, 'rgba(84,62,40,0.5)', 110);
    for (const fy of [512]) { const g = c.createLinearGradient(0, fy - 70, 0, fy); g.addColorStop(0, 'rgba(90,66,44,0)'); g.addColorStop(1, 'rgba(90,66,44,0.45)'); c.fillStyle = g; c.fillRect(0, fy - 70, S, 70); }
    blotches(8, 'rgba(120,90,60,0.25)', 20, 90);
  }
  clay(); store(L.CLAY);
  clay();
  win(128, 256, 84, 100, 86, { frame: '#3f7f9a', sillCol: '#3f7f9a', mull: 0.5 });
  win(384, 512, 84, 100, 86, { frame: '#3f7f9a', sillCol: '#3f7f9a', mull: 0.5, curtain: 0.5, curtainCol: 'rgba(230,220,200,0.5)' });
  store(L.CLAY_WIN);

  base(238, 236, 230, 0.03, 5);
  for (let i = 0; i < 26; i++) { let x = R(0, S), y = R(0, S), a = R(0, 6.28); c.strokeStyle = 'rgba(150,150,160,0.22)'; c.lineWidth = R(0.5, 2); c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 14; k++) { a += R(-0.5, 0.5); x += Math.cos(a) * 16; y += Math.sin(a) * 16; c.lineTo(x, y); } c.stroke(); }
  for (let y = 0; y < S; y += 128) rect(0, y, S, 2, 'rgba(120,120,125,0.5)');
  for (let y = 0, r = 0; y < S; y += 128, r++) for (let x = (r % 2) * 128; x < S; x += 256) rect(x, y, 2, 128, 'rgba(120,120,125,0.5)');
  store(L.MARBLE);

  // majolica: cobalt / turquoise girih-style tile work
  rect(0, 0, S, S, '#1d4f8a');
  for (let y = 0; y < S; y += 64) for (let x = 0; x < S; x += 64) {
    c.save(); c.translate(x + 32, y + 32);
    c.fillStyle = '#2fa7b5'; c.beginPath();
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, r = k % 2 ? 13 : 30; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    c.fill();
    c.fillStyle = '#f1ead2'; c.beginPath();
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + Math.PI / 8, r = k % 2 ? 6 : 15; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    c.fill();
    c.fillStyle = '#d6a23a'; c.beginPath(); c.arc(0, 0, 4.5, 0, 6.3); c.fill();
    c.restore();
    c.save(); c.translate(x, y); c.rotate(Math.PI / 4); rect(-9, -9, 18, 18, '#0f2f5c'); rect(-4, -4, 8, 8, '#f1ead2'); c.restore();
  }
  for (let y = 0; y < S; y += 64) rect(0, y - 1, S, 2, 'rgba(240,232,208,0.5)');
  for (let x = 0; x < S; x += 64) rect(x - 1, 0, 2, S, 'rgba(240,232,208,0.5)');
  {
    const img = c.getImageData(0, 0, S, S), d = img.data;
    for (let i = 0; i < S * S; i++) { const v = 0.86 + N1[i] * 0.28; d[i * 4] *= v; d[i * 4 + 1] *= v; d[i * 4 + 2] *= v; }
    c.putImageData(img, 0, 0);
  }
  store(L.MAJOLICA);

  // Hotel Uzbekistan style brise-soleil lattice
  base(206, 200, 186, 0.05, 12);
  for (let y = 0; y < S; y += 64) for (let x = 0; x < S; x += 64) {
    const g = c.createLinearGradient(x, y, x, y + 64); g.addColorStop(0, '#0d141b'); g.addColorStop(1, '#2a3944');
    c.fillStyle = g; c.beginPath(); c.roundRect(x + 9, y + 7, 46, 50, 9); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2; c.beginPath(); c.roundRect(x + 8, y + 6, 48, 52, 10); c.stroke();
    rect(x + 9, y + 44, 46, 3, 'rgba(180,176,164,0.6)');
  }
  streaks(8, 'rgba(60,50,40,0.14)');
  store(L.LATTICE);

  base(158, 156, 150, 0.09, 16, N2); streaks(10, 'rgba(50,46,40,0.16)'); blotches(8, 'rgba(90,86,80,0.2)', 20, 90);
  for (let y = 0; y < S; y += 128) rect(0, y, S, 2, 'rgba(70,70,70,0.4)');
  for (let x = 0; x < S; x += 256) rect(x, 0, 2, S, 'rgba(70,70,70,0.3)');
  store(L.CONCRETE);

  base(88, 86, 86, 0.14, 22); blotches(12, 'rgba(40,40,42,0.4)', 20, 90); blotches(8, 'rgba(130,128,124,0.25)', 20, 70);
  for (let x = 0; x < S; x += 128) rect(x, 0, 3, S, 'rgba(30,30,30,0.35)');
  store(L.ROOF_FLAT);

  base(206, 204, 200, 0.06, 10);
  for (let x = 0; x < S; x += 32) { rect(x, 0, 3, S, 'rgba(0,0,0,0.30)'); rect(x + 3, 0, 3, S, 'rgba(255,255,255,0.28)'); }
  streaks(14, 'rgba(110,60,30,0.16)'); blotches(8, 'rgba(60,50,40,0.14)', 20, 80);
  store(L.ROOF_METAL);

  base(150, 112, 74, 0.10, 12, N2);
  for (let x = 0; x < S; x += 32) {
    rect(x, 0, 1.5, S, 'rgba(50,34,20,0.7)');
    rect(x + 2, 0, 30, S, `rgba(${rnd() < 0.5 ? '90,60,30' : '190,150,100'},${rnd() * 0.16})`);
    for (let k = 0; k < 3; k++) rect(x, R(0, S), 32, 1.5, 'rgba(50,34,20,0.6)');
    for (let k = 0; k < 10; k++) { const y = R(0, S); line(x + R(4, 28), y, x + R(4, 28), y + R(30, 110), 'rgba(80,54,30,0.2)', 1); }
  }
  store(L.FLOOR_WOOD);

  base(206, 200, 186, 0.05, 8);
  for (let y = 0; y < S; y += 64) for (let x = 0; x < S; x += 64) {
    if (((x + y) / 64) % 2) rect(x, y, 64, 64, 'rgba(120,112,100,0.20)');
    c.strokeStyle = 'rgba(70,64,56,0.6)'; c.lineWidth = 2; c.strokeRect(x, y, 64, 64);
  }
  blotches(10, 'rgba(70,56,40,0.18)', 20, 80);
  store(L.FLOOR_TILE);

  // interior wall: one floor per tile height, skirting at the bottom
  base(224, 218, 204, 0.04, 6, N2, 80, 10);
  for (let x = 0; x < S; x += 32) rect(x, 0, 1, S, 'rgba(160,150,130,0.12)');
  blotches(6, 'rgba(110,90,60,0.12)', 20, 100); streaks(5, 'rgba(90,70,50,0.10)');
  rect(0, S - 30, S, 30, '#6d5a48'); rect(0, S - 32, S, 3, '#8b7560');
  rect(0, 0, S, 10, 'rgba(255,255,255,0.35)');
  store(L.WALL_INT);

  rect(0, 0, S, S, '#ffffff'); store(L.WHITE);

  base(52, 168, 176, 0.08, 14);
  for (let x = 0; x < S; x += 32) { const g = c.createLinearGradient(x, 0, x + 32, 0); g.addColorStop(0, 'rgba(0,40,60,0.35)'); g.addColorStop(0.5, 'rgba(160,240,240,0.22)'); g.addColorStop(1, 'rgba(0,40,60,0.35)'); c.fillStyle = g; c.fillRect(x, 0, 32, S); }
  for (let y = 0; y < S; y += 16) rect(0, y, S, 1, 'rgba(10,60,80,0.35)');
  store(L.DOME);

  base(140, 104, 68, 0.10, 10, N2, 10, 300);
  for (let i = 0; i < 160; i++) { const x = R(0, S), y = R(0, S); line(x, y, x + R(-4, 4), y + R(60, 200), 'rgba(70,46,24,0.22)', R(0.6, 1.8)); }
  store(L.WOOD);

  base(124, 122, 118, 0.07, 14); cracks(6, 'rgba(40,40,40,0.4)', 150);
  rect(250, 0, 12, 300, 'rgba(236,236,226,0.9)');
  rect(14, 0, 6, S, 'rgba(236,236,226,0.8)'); rect(S - 20, 0, 6, S, 'rgba(236,236,226,0.8)');
  for (let i = 0; i < 30; i++) rect(R(200, 310), R(0, S), R(2, 6), R(40, 160), 'rgba(20,20,20,0.25)');
  store(L.RUNWAY);

  // carpet: red field with gul medallions
  rect(0, 0, S, S, '#7c1f1c');
  for (let y = 0; y < S; y += 128) for (let x = 0; x < S; x += 128) {
    c.save(); c.translate(x + 64, y + 64);
    c.fillStyle = '#1c1a2e'; c.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8; c.lineTo(Math.cos(a) * 46, Math.sin(a) * 46); } c.fill();
    c.fillStyle = '#d9c9a0'; c.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; c.lineTo(Math.cos(a) * 30, Math.sin(a) * 30); } c.fill();
    c.fillStyle = '#a83a26'; c.beginPath(); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; c.lineTo(Math.cos(a) * 20, Math.sin(a) * 20); } c.fill();
    rect(-4, -4, 8, 8, '#1c1a2e');
    c.restore();
    c.save(); c.translate(x, y); c.rotate(Math.PI / 4); rect(-10, -10, 20, 20, '#d9c9a0'); rect(-5, -5, 10, 10, '#1c1a2e'); c.restore();
  }
  {
    const img = c.getImageData(0, 0, S, S), d = img.data;
    for (let i = 0; i < S * S; i++) { const v = 0.8 + N2[i] * 0.3 + (rnd() - 0.5) * 0.12; d[i * 4] *= v; d[i * 4 + 1] *= v; d[i * 4 + 2] *= v; }
    c.putImageData(img, 0, 0);
  }
  store(L.CARPET);

  base(98, 108, 66, 0.2, 24, N2, 20, 220);
  for (let i = 0; i < 46; i++) { const x = R(10, S - 40), y = R(10, S - 60); rect(x + 3, y + 3, 26, 46, 'rgba(0,0,0,0.25)'); rect(x, y, 26, 46, rnd() < 0.5 ? '#9a968c' : '#b9b4a6'); rect(x + 3, y + 3, 20, 10, 'rgba(60,60,60,0.5)'); }
  store(L.CEMETERY);

  const tex = new THREE.DataArrayTexture(data, S, S, L.COUNT);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

// Lambert material that samples the texture array through a vec3 "uv3" attribute (u, v, layer).
export function makeArrayMaterial(tex, opts = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...opts });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uArr = { value: tex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 uv3;\nvarying vec3 vUv3;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUv3 = uv3;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray uArr;\nvarying vec3 vUv3;')
      .replace('#include <map_fragment>', 'diffuseColor *= texture(uArr, vec3(vUv3.xy, floor(vUv3.z + 0.5)));');
  };
  if (opts.depthTest === false) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh) => {
      prev(sh);
      sh.fragmentShader = sh.fragmentShader.replace('diffuseColor *= texture(uArr, vec3(vUv3.xy, floor(vUv3.z + 0.5)));',
        'float lyr = floor(vUv3.z + 0.5);\ndiffuseColor *= texture(uArr, vec3(vUv3.xy, lyr));\nif (lyr > 2.5 && lyr != 9.0) { float big = texture(uArr, vec3(vUv3.xy * 0.083 + 0.37, 12.0)).g; diffuseColor.rgb *= 0.62 + big * 0.86; }');
    };
  }
  mat.customProgramCacheKey = () => 'arr' + (opts.depthTest === false ? 'g' : '');
  return mat;
}
