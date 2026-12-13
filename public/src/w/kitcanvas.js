// Procedural detail textures for kit materials, painted on canvases at start-up (and exported to kit/tex/*.png for other engines).
// Each entry returns a canvas. Text on signs is generic Uzbek words only — never a real company name.
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; }
function rng(seed) { let s = seed >>> 0; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; r.range = (a, b) => a + (b - a) * r(); r.pick = (a) => a[Math.floor(r() * a.length)]; r.chance = (p) => r() < p; return r; }
function grime(g, w, h, R, n, colors, amin, amax, smin, smax) {
  for (let i = 0; i < n; i++) { g.globalAlpha = R.range(amin, amax); g.fillStyle = R.pick(colors); const s = R.range(smin, smax); g.beginPath(); g.ellipse(R() * w, R() * h, s, s * R.range(0.4, 1.6), R() * 3, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
function leafPath(g, s) {      // a five-lobed plane leaf, tip up, size s, origin at the petiole
  const L = [[-1.25, 0.52], [-0.62, 0.86], [0, 1.0], [0.62, 0.86], [1.25, 0.52]];
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-0.16 * s, -0.02 * s); let prev = null;
  for (let i = 0; i < L.length; i++) {
    const [a, r] = L[i]; const tx = Math.sin(a) * r * s, ty = -Math.cos(a) * r * s - 0.12 * s;
    if (prev !== null) { const am = (prev + a) / 2; g.lineTo(Math.sin(am) * 0.44 * s, -Math.cos(am) * 0.44 * s - 0.1 * s); }
    const w = 0.2 * s; const nx = Math.cos(a), ny = Math.sin(a);
    g.lineTo(tx * 0.62 - nx * w, ty * 0.62 - ny * w); g.lineTo(tx * 0.8 - nx * w * 0.9, ty * 0.8 - ny * w * 0.9); g.lineTo(tx, ty); g.lineTo(tx * 0.8 + nx * w * 0.9, ty * 0.8 + ny * w * 0.9); g.lineTo(tx * 0.62 + nx * w, ty * 0.62 + ny * w);
    prev = a;
  }
  g.lineTo(0.16 * s, -0.02 * s); g.closePath();
}
function drawLeaf(g, R, x, y, rot, s, hue, light) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = `hsl(${hue},${R.range(34, 50)}%,${light}%)`; leafPath(g, s); g.fill();
  g.strokeStyle = `hsla(${hue - 8},45%,${light + 13}%,0.75)`; g.lineWidth = Math.max(1, s * 0.022);
  for (const a of [-1.25, -0.62, 0, 0.62, 1.25]) { g.beginPath(); g.moveTo(0, -0.05 * s); g.lineTo(Math.sin(a) * 0.86 * (a === 0 ? 1 : 0.8) * s, -Math.cos(a) * 0.86 * (a === 0 ? 1 : 0.8) * s - 0.1 * s); g.stroke(); }
  g.restore();
}
// fill fully transparent texels with the average foliage colour so mip-maps do not fringe dark
function bleed(g, w, h, rgb) { const img = g.getImageData(0, 0, w, h), d = img.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 10) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; } g.putImageData(img, 0, 0); }

// Sign atlas: 4 columns x 14 rows; cell i = (col = i % 4, row = floor(i / 4)); use signUV(i) for its UV rectangle [u0, v0, u1, v1].
export const SIGN_COLS = 4, SIGN_ROWS = 14;
export function signUV(i) { const c = i % SIGN_COLS, r = Math.floor(i / SIGN_COLS); return [c / SIGN_COLS, 1 - (r + 1) / SIGN_ROWS, (c + 1) / SIGN_COLS, 1 - r / SIGN_ROWS]; }
export function signIndex(word) { return SIGNS.findIndex((s) => s[0] === word); }
export const SIGNS = [
  ['NON', '#b33a2b', '#f1e6c8'], ['DORIXONA', '#e9e6dc', '#1d7a54'], ['OZIQ-OVQAT', '#1f4f8f', '#f4d24a'], ['SARTAROSH', '#d8c48a', '#3a2a22'],
  ['GO\'SHT', '#7a1f1f', '#f3e3c3'], ['MEVA-SABZAVOT', '#2f6b2f', '#fff3c4'], ['CHOYXONA', '#274b6b', '#f1d9a0'], ['KAFE', '#2b2d30', '#e8b23c'],
  ['MAKTAB', '#e6e2d6', '#1f3d73'], ['POLIKLINIKA', '#e9eef0', '#b3261e'], ['MILITSIYA', '#1f3d73', '#f4f1e6'], ['POCHTA', '#1f4f8f', '#ffffff'],
  ['BANK', '#0f3d3a', '#e9d9a0'], ['TELEFON', '#2b2d30', '#58c1e8'], ['KIYIM', '#6b2f5a', '#f4e6ef'], ['POYABZAL', '#4a3a2a', '#f1e6c8'],
  ['QURILISH MOLLARI', '#c9541e', '#fff6e0'], ['AVTO QISMLAR', '#2b2d30', '#e23c2f'], ['BENZIN', '#1c7a3f', '#ffffff'], ['METAN', '#1f4f8f', '#ffd23c'],
  ['GULLAR', '#a8356b', '#fff0f6'], ['KITOBLAR', '#3a4a2a', '#f1e6c8'], ['XO\'JALIK MOLLARI', '#2f5f8a', '#ffffff'], ['MOYKA', '#1e7fa8', '#ffffff'],
  ['TO\'YXONA', '#7a5a1e', '#fff3c4'], ['MEHMONXONA', '#3a2a22', '#e9c35a'], ['SUPERMARKET', '#b3261e', '#ffffff'], ['BOZOR', '#2f6b4a', '#f4d24a'],
  ['USTAXONA', '#3c3c3c', '#f1c232'], ['TIKUVCHILIK', '#5a2f6b', '#f4e6ef'], ['SOMSA', '#8a4a1e', '#fff3c4'], ['24 SOAT', '#1a1a1a', '#39d353'],
  ['BOG\'CHA', '#e9e2c8', '#2f6b4a'], ['KASALXONA', '#e9eef0', '#1f4f8f'], ['HOKIMIYAT', '#e6e2d6', '#1f3d73'], ['MAHALLA', '#2f5f8a', '#f4f1e6'],
  ['MASJID', '#0f5a56', '#f1e6c8'], ['UNIVERSITET', '#3a2a22', '#e9d9a0'], ['KUTUBXONA', '#4a3a2a', '#f1e6c8'], ['SPORT', '#b3261e', '#ffffff'],
  ['OSHXONA', '#7a3a1e', '#fff3c4'], ['LAG\'MON', '#8a2f1e', '#ffe9b0'], ['SHASHLIK', '#3a2a22', '#f1a23c'], ['MUZQAYMOQ', '#e86aa0', '#ffffff'],
  ['AVTOSERVIS', '#2b2d30', '#f1c232'], ['SHINA', '#1a1a1a', '#ffffff'], ['OMBOR', '#4a5258', '#e6e6e6'], ['KIRISH', '#1c7a3f', '#ffffff'],
  ['CHIQISH', '#b3261e', '#ffffff'], ['KASSA', '#1f4f8f', '#ffffff'], ['YOPIQ', '#7a1f1f', '#f3e3c3'], ['OCHIQ', '#1c7a3f', '#f3e3c3'],
  ['O\'T O\'CHIRISH', '#b3261e', '#ffd23c'], ['TEZ YORDAM', '#ffffff', '#b3261e'], ['AVTOBUS', '#1f4f8f', '#ffffff'], ['METRO', '#b3261e', '#ffffff'],
];

export const CANVAS = {
  // smashed pane: jagged shards left in the frame around a hole (alpha 0), fitted to the pane. The shards are the clear pane's
  // glass (rgb = glass / glass_broken colour, materials.js; alpha about the clear pane's opacity); cracks and the broken edges bright.
  shards() {
    const S = 512, [c, g] = mk(S, S); const r = rng(13); g.clearRect(0, 0, S, S);
    const cx = S / 2 + r.range(-0.12, 0.12) * S, cy = S / 2 + r.range(-0.1, 0.1) * S, n = 22, hole = [];
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + r.range(-0.1, 0.1), rr = S * (i % 2 ? r.range(0.2, 0.3) : r.range(0.32, 0.46)); hole.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
    const holePath = () => { g.beginPath(); hole.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
    g.save(); g.beginPath(); g.rect(0, 0, S, S); hole.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.clip('evenodd');
    g.fillStyle = 'rgba(36,46,55,0.42)'; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(235,245,245,0.65)'; g.lineWidth = 1.6;                 // radial cracks out to the frame, a few rings across them
    for (let i = 0; i < 16; i++) { const a = r.range(0, 6.283); let x = cx + Math.cos(a) * S * 0.2, y = cy + Math.sin(a) * S * 0.2; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { const b = a + r.range(-0.25, 0.25), l = S * r.range(0.12, 0.25); x += Math.cos(b) * l; y += Math.sin(b) * l; g.lineTo(x, y); } g.stroke(); }
    g.lineWidth = 1.1; for (let i = 0; i < 7; i++) { const a = r.range(0, 6.283), rr = S * r.range(0.35, 0.6); g.beginPath(); g.arc(cx, cy, rr, a, a + r.range(0.3, 0.8)); g.stroke(); }
    g.restore();
    g.strokeStyle = 'rgba(225,238,238,0.8)'; g.lineWidth = 3; holePath(); g.stroke();       // the broken edge catches the light
    return c;
  },
  curtain() {
    const [c, g] = mk(256, 256); const r = rng(5); g.fillStyle = '#8f989a'; g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 6) { g.globalAlpha = r.range(0.05, 0.3); g.fillStyle = r.chance(0.5) ? '#dfe3e0' : '#39424a'; g.fillRect(x, 0, r.range(2, 6), 256); }
    g.globalAlpha = 0.35; g.fillStyle = '#20262c'; g.fillRect(0, 256 * 0.72, 256, 256 * 0.28); g.globalAlpha = 1; return c;
  },
  lit() {
    const [c, g] = mk(256, 256); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#ffb45a'); gr.addColorStop(0.6, '#f08a2a'); gr.addColorStop(1, '#5a2a08');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); const r = rng(9);
    for (let x = 0; x < 256; x += 9) { g.globalAlpha = r.range(0.05, 0.35); g.fillStyle = '#3a1800'; g.fillRect(x, 0, r.range(2, 7), 256); }
    g.globalAlpha = 0.55; g.fillStyle = '#120800'; g.fillRect(256 * 0.55, 256 * 0.45, 256 * 0.3, 256 * 0.55); g.globalAlpha = 1; return c;
  },
  signs() {
    const [c, g] = mk(2048, 1792); const R = rng(77); const cw = 512, ch = 128;
    SIGNS.forEach(([word, bg, fg], i) => {
      const x = (i % 4) * cw, y = Math.floor(i / 4) * ch; g.fillStyle = bg; g.fillRect(x, y, cw, ch);
      let fs = 78; g.font = `bold ${fs}px sans-serif`; while (g.measureText(word).width > cw - 50 && fs > 20) { fs -= 4; g.font = `bold ${fs}px sans-serif`; }
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, x + cw / 2, y + ch / 2 + 3);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
    });
    g.fillStyle = 'rgba(214,200,170,0.22)'; g.fillRect(0, 0, 2048, 1792);                      // sun fade
    grime(g, 2048, 1792, R, 1500, ['#c9bda0', '#8a7a5a', '#efe8d6'], 0.04, 0.3, 3, 26); return c;
  },
  majolica() {
    const [c, g] = mk(512, 512); g.fillStyle = '#1d5fa0'; g.fillRect(0, 0, 512, 512); const n = 8, s = 512 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = i * s + s / 2, y = j * s + s / 2; g.fillStyle = (i + j) % 2 ? '#22a6a0' : '#f0ead6'; g.beginPath();
      for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, rr = (k % 2 ? 0.2 : 0.46) * s; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill();
      g.fillStyle = '#0d2f66'; g.beginPath(); g.arc(x, y, s * 0.09, 0, 7); g.fill();
    }
    g.strokeStyle = '#e9c35a'; g.lineWidth = 3; for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, 512); g.moveTo(0, i * s); g.lineTo(512, i * s); g.stroke(); }
    return c;
  },
  dome() {
    const [c, g] = mk(256, 256); const r = rng(3);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = 205 + Math.floor(r.range(-28, 30)); g.fillStyle = `rgb(${v - 20},${v},${v - 4})`; g.fillRect(x * 16, y * 16, 16, 16); }
    g.strokeStyle = 'rgba(20,60,70,0.5)'; g.lineWidth = 1; for (let i = 0; i <= 16; i++) { g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, 256); g.moveTo(0, i * 16); g.lineTo(256, i * 16); g.stroke(); }
    return c;
  },
  ac() {
    const [c, g] = mk(256, 256); const R = rng(21); const w = 256, h = 256; g.fillStyle = '#d9d6cc'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8f8c84'; g.lineWidth = 2; for (let y = 14; y < h - 10; y += 9) { g.beginPath(); g.moveTo(10, y); g.lineTo(w - 10, y); g.stroke(); }
    g.fillStyle = '#d9d6cc'; g.beginPath(); g.arc(w * 0.4, h * 0.5, 96, 0, 7); g.fill(); g.fillStyle = '#2c2e30'; g.beginPath(); g.arc(w * 0.4, h * 0.5, 88, 0, 7); g.fill();
    g.strokeStyle = '#b9b6ad'; g.lineWidth = 3; for (let r = 12; r < 88; r += 12) { g.beginPath(); g.arc(w * 0.4, h * 0.5, r, 0, 7); g.stroke(); }
    for (let a = 0; a < 6; a++) { g.beginPath(); g.moveTo(w * 0.4, h * 0.5); g.lineTo(w * 0.4 + Math.cos(a) * 88, h * 0.5 + Math.sin(a) * 88); g.stroke(); }
    grime(g, w, h, R, 60, ['#6a5a40', '#3c3a34'], 0.03, 0.12, 6, 40); g.fillStyle = 'rgba(90,60,30,0.25)'; g.fillRect(0, h - 26, w, 26); return c;
  },
  // Leaf-card atlas, 2 x 2 cells: three sprays of plane leaves on a twig + one single leaf. Cell (i, j): UV [i/2, (i+1)/2] x [1-(j+1)/2, 1-j/2].
  leaves() {
    const S = 1024; const [c, g] = mk(S, S); const R = rng(4242);
    for (let cell = 0; cell < 3; cell++) {
      const ox = (cell % 2) * 512, oy = Math.floor(cell / 2) * 512; g.save(); g.beginPath(); g.rect(ox + 2, oy + 2, 508, 508); g.clip();
      g.strokeStyle = '#4a3c2a'; g.lineWidth = 5; g.beginPath(); g.moveTo(ox + 256, oy + 500); g.quadraticCurveTo(ox + 256 + R.range(-40, 40), oy + 300, ox + 256 + R.range(-50, 50), oy + 120); g.stroke();
      const n = 34;
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
        const t = i / (n - 1); const side = i % 2 ? 1 : -1; const x = ox + 256 + side * R.range(10, 200) * (0.6 + 0.4 * Math.sin(t * 3.0)), y = oy + 452 - t * 372 + R.range(-36, 36);
        drawLeaf(g, R, x, y, side * R.range(0.2, 1.3) + R.range(-0.3, 0.3), R.range(58, 88) * (pass ? 0.95 : 1.0), R.range(82, 104), pass ? R.range(24, 38) : R.range(13, 21));
      }
      g.restore();
    }
    drawLeaf(g, rng(1), 512 + 256, 512 + 470, 0, 400, 60, 46);
    bleed(g, S, S, [50, 74, 32]); return c;
  },
};

// ---- retail (fam_retail.js): atlas of shop names, 4 x 16 cells of 512 x 128 (retailSignUV(i)), and menu / poster boards,
// 2 x 4 cells of 512 x 256 (retailMenuUV(i)). Invented names, generic words and agreed chain names (docs/DESIGN.md).
export const RETAIL_SIGNS = [
  ['CRISPY BIRD', '#c8102e', '#ffffff', 'b'], ['GRILL BOX', '#2b2b2b', '#f5b800', 'b'], ['MEGA BITE', '#5b3a8f', '#f5b800', 'b'], ['LAVASH BOR', '#0f7a45', '#ffffff', 'b'],
  ['DONERCHI', '#b3261e', '#ffffff', 'b'], ['PIZZA ROSSO', '#b3261e', '#fff4e0', 'i'], ['PIZZA SOL', '#1a1a1a', '#f5c400', 'b'], ['Nafis', '#3a3f45', '#f0e6d2', 's'],
  ['Shirin', '#f0e6d2', '#7a4a2a', 's'], ['Cafe Luma', '#1f2f4a', '#e9c5b8', 's'], ['RESTORAN', '#2e2622', '#e0c070', 'r'], ['ZARIN SAROYI', '#2b2420', '#e0c070', 'r'],
  ['SOG\'LOM DORIXONA', '#0b8a8f', '#ffffff', 'b'], ['DORIXONA 24', '#f2f2ee', '#1d7a54', 'b'], ['MOBIL OLAM', '#1a1a1a', '#58c1e8', 'b'], ['TEXNO UY', '#ffc20e', '#1a1a1a', 'b'],
  ['BARQAROR BANK', '#1e5a3c', '#ffffff', 'b'], ['SAMO BANK', '#1b4f9b', '#ffffff', 'b'], ['MINI MARKET', '#f4f1e6', '#c8102e', 'b'], ['DO\'KON', '#1f4f8f', '#f4d24a', 'b'],
  ['OZIQ-OVQAT', '#2f6b2f', '#fff3c4', 'b'], ['24 SOAT', '#1a1a1a', '#39d353', 'b'], ['KAFE', '#2b2d30', '#e8b23c', 'b'], ['BANKOMAT', '#1e5a3c', '#ffffff', 'b'],
  ['WC', '#3a3f45', '#ffffff', 'b'], ['FAQAT XODIMLAR', '#f2f2ee', '#b3261e', 'b'], ['KASSA', '#1f4f8f', '#ffffff', 'b'], ['BUYURTMA', '#2b2b2b', '#ffffff', 'b'],
  ['TELEFONLAR', '#1a1a1a', '#ffffff', 'b'], ['NON VA SHIRINLIK', '#7a4a2a', '#f0e6d2', 's'], ['TO\'YXONA', '#7a5a1e', '#fff3c4', 'r'], ['OCHIQ', '#1c7a3f', '#f3e3c3', 'b'],
  // chains (docs/DESIGN.md "Chains"): own lettering in the chain's colours; 5th: { ring } a coloured disc before the name,
  // { stripes } red and white bars at both ends, { bar } a stripe under the name,
  // { lit } a backlit lightbox: at night the whole face glows (its colour times lit), not only the letters (KEFSI, owner 2026-12-03)
  ['Sapi', '#3b3632', '#ffffff', 's', { draw: 'sapi' }], ['savatcha', '#e4002b', '#ffffff', 'b', { bar: '#f6e81f' }], ['KEFSI', '#c8102e', '#ffffff', 'b', { draw: 'kefsi', lit: 0.55 }], ['KEFSI badge', '#ffffff', '#c8102e', 'b', { draw: 'badge' }],
  ['mayiz', '#2b2b2e', '#ffffff', 'b', { ring: '#7b2ff2' }],
  // 2026-12-03 (owner's names; colours from street photos of the real chains): Bellissimo, Evos, Oqtepa Lavash, Feed Up, Max Way, Havas, Look
  ['Barakalla pitsa', '#d7141a', '#ffffff', 'b', { ring: '#1f9a48' }], ['Yevos', '#00843d', '#ffffff', 'b', { lit: 0.5 }],
  ['Qoratepa Lavash', '#e30613', '#ffffff', 'b', { ring: '#1a1a1a' }], ['FeedTepa', '#141414', '#ffcc00', 'b', { ring: '#e30613' }],
  ['Maks Yo\'l', '#4a2a8a', '#ffffff', 'b', { bar: '#ffd400' }], ['Havas', '#2fa83a', '#ffe600', 'b', { ring: '#1d7a2a' }],
  ['Loot here', '#d71920', '#ffd200', 'b', { lit: 0.45 }],
];
export function retailSignUV(i) { const c = i % 4, r = Math.floor(i / 4); return [c / 4, 1 - (r + 1) / 16, (c + 1) / 4, 1 - r / 16]; }
export function retailMenuUV(i) { const c = i % 2, r = Math.floor(i / 2); return [c / 2, 1 - (r + 1) / 4, (c + 1) / 2, 1 - r / 4]; }
const dim = (hex, k) => '#' + [1, 3, 5].map((o) => Math.round(parseInt(hex.slice(o, o + 2), 16) * k).toString(16).padStart(2, '0')).join('');
// chain signs drawn by hand (owner, 2026-12-03, after street photos; our own lettering and emblem):
// kefsi: big white serif name on the red band, three red bars with dark gaps at the right end;
// badge: a square lightbox (left quarter of its cell, retailBadgeUV): white, red side bars, a smiling chef in a toque;
// sapi: white script name on a dark warm-grey band, 'bakery' small beside it
function chainSign(g, kind, x, y, cw, ch, bg, fg, glow, lit) {
  const B = glow ? dim(bg, lit || 0) : bg;
  if (kind === 'kefsi') {
    g.fillStyle = B; g.fillRect(x, y, cw, ch);
    g.fillStyle = glow ? '#000000' : '#3a0a10'; g.fillRect(x + 352, y, 150, ch);
    g.fillStyle = B; for (let k = 0; k < 3; k++) g.fillRect(x + 358 + k * 50, y, 34, ch);
    g.fillStyle = fg; g.font = 'bold 84px Georgia, "DejaVu Serif", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KEFSI', x + 178, y + ch / 2 + 4);
    return;
  }
  if (kind === 'badge' && BADGE.ok) {          // the owner's chosen chef emblem (assets/tex/brands/kefsi_badge.png), lit as a lightbox
    const S = ch; if (glow) g.filter = 'brightness(0.9)'; g.drawImage(BADGE.img, x, y, S, S); g.filter = 'none';
    if (!glow) { g.fillStyle = bg; g.fillRect(x + S, y, cw - S, ch); }
    return;
  }
  if (kind === 'badge') {
    const S = ch, k = glow ? 0.9 : 1, W = (c) => (glow ? dim(c, k) : c);
    g.fillStyle = W('#ffffff'); g.fillRect(x, y, S, S); g.fillStyle = W('#c8102e'); g.fillRect(x, y, 18, S); g.fillRect(x + S - 18, y, 18, S);
    const cx = x + S / 2; g.lineWidth = 3; g.strokeStyle = '#1a1a1a';
    g.fillStyle = W('#ffffff'); g.beginPath(); g.arc(cx - 14, y + 26, 13, 0, 7); g.arc(cx, y + 20, 15, 0, 7); g.arc(cx + 14, y + 26, 13, 0, 7); g.fill(); g.stroke();   // toque
    g.fillRect(cx - 20, y + 30, 40, 12); g.strokeRect(cx - 20, y + 30, 40, 12);
    g.fillStyle = W('#f2d3b3'); g.beginPath(); g.arc(cx, y + 66, 22, 0, 7); g.fill(); g.stroke();                                                                 // face
    g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(cx - 8, y + 61, 2.6, 0, 7); g.arc(cx + 8, y + 61, 2.6, 0, 7); g.fill();
    g.beginPath(); g.arc(cx, y + 68, 10, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();                                                                                   // smile
    g.fillStyle = W('#c8102e'); g.beginPath(); g.moveTo(cx, y + 94); g.lineTo(cx - 14, y + 87); g.lineTo(cx - 14, y + 101); g.closePath(); g.fill();                  // neckerchief
    g.beginPath(); g.moveTo(cx, y + 94); g.lineTo(cx + 14, y + 87); g.lineTo(cx + 14, y + 101); g.closePath(); g.fill();
    g.fillStyle = W('#ffffff'); g.fillRect(cx - 30, y + 104, 60, S - 106); g.strokeRect(cx - 30, y + 104, 60, S - 106);                                                 // jacket
    if (!glow) { g.fillStyle = bg; g.fillRect(x + S, y, cw - S, ch); }
    return;
  }
  if (kind === 'sapi') {
    g.fillStyle = glow ? '#000000' : bg; g.fillRect(x, y, cw, ch); g.fillStyle = fg; g.textBaseline = 'middle';
    g.font = 'italic bold 100px "URW Chancery L", "Z003", "Brush Script MT", "DejaVu Serif", cursive'; g.textAlign = 'center'; g.fillText('Sapi', x + 200, y + ch / 2 + 4);
    g.font = 'bold 40px "DejaVu Sans", sans-serif'; g.textAlign = 'left'; g.fillText('bakery', x + 330, y + ch / 2 + 16);
  }
}
// chain emblem images: loaded once; the retail sign canvases are redrawn (and their textures refreshed) when they arrive
const BADGE = { ok: false, img: null };
const BRAND_CANVASES = [];      // [canvas, glow, all]
if (typeof Image !== 'undefined') { const im = new Image(); im.onload = () => { BADGE.img = im; BADGE.ok = true;
  for (const [c, glow, all] of BRAND_CANVASES) { drawRetailBrands(c, glow, all); if (c.onRedraw) c.onRedraw(); } }; im.src = 'assets/tex/brands/kefsi_badge.png'; }
export function retailBadgeUV(i) { const [u0, v0, , v1] = retailSignUV(i); return [u0, v0, u0 + 1 / 16, v1]; }
// signs of the chains the owner named: they glow at night while the building has power. Every other word (filler shops,
// KAFE, OCHIQ, WC...) glows only through 'retail_brand_on', which tilebuild uses when the shop's own room light is on.
export const CHAIN_SIGNS = new Set(['Sapi', 'savatcha', 'KEFSI', 'KEFSI badge', 'mayiz', 'Barakalla pitsa', 'Yevos', 'Qoratepa Lavash', 'FeedTepa', "Maks Yo'l", 'Havas', 'Loot here']);
function retailBrands(glow, all = false) { const [c] = mk(2048, 2048); BRAND_CANVASES.push([c, glow, all]); drawRetailBrands(c, glow, all); return c; }
function drawRetailBrands(c, glow, all) {
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); const cw = 512, ch = 128;
  RETAIL_SIGNS.forEach(([word, bg, fg, f, ex = {}], i) => {
    const x = (i % 4) * cw, y = Math.floor(i / 4) * ch; if (glow && !all && !CHAIN_SIGNS.has(word)) { g.fillStyle = '#000000'; g.fillRect(x, y, cw, ch); return; }
    if (ex.draw) { chainSign(g, ex.draw, x, y, cw, ch, bg, fg, glow, ex.lit); return; }
    g.fillStyle = glow ? (ex.lit ? dim(bg, ex.lit) : '#000000') : bg; g.fillRect(x, y, cw, ch);
    const face = f === 's' ? 'italic bold FSpx serif' : f === 'r' ? 'FSpx serif' : f === 'i' ? 'italic bold FSpx sans-serif' : 'bold FSpx sans-serif';
    let fs = f === 's' ? 92 : 80; const font = () => face.replace('FS', fs); g.font = font(); while (g.measureText(word).width > cw - 60 - (ex.ring ? 100 : 0) && fs > 20) { fs -= 4; g.font = font(); }
    let tx = x + cw / 2;
    if (ex.ring) { const r = 40, cx = x + 70; g.fillStyle = glow ? '#000000' : ex.ring; g.beginPath(); g.arc(cx, y + ch / 2, r, 0, 7); g.fill();
      g.fillStyle = fg; g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word[0], cx, y + ch / 2 + 2); tx += 50; g.font = font(); }
    if (ex.stripes && (!glow || ex.lit)) for (const x0 of [x + 14, x + cw - 50]) for (let k = 0; k < 3; k++) { g.fillStyle = k % 2 ? (glow ? dim(bg, ex.lit) : bg) : ex.stripes; g.fillRect(x0 + k * 12, y + 16, 12, ch - 32); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, tx, y + ch / 2 + (ex.bar ? -6 : 4));
    if (ex.bar && !glow) { const w = Math.min(cw - 80, g.measureText(word).width); g.fillStyle = ex.bar; g.fillRect(tx - w / 2, y + ch - 30, w, 10); }
    if (f === 'r') { g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(x + 12, y + 12, cw - 24, ch - 24); }
  });
  return c;
}
CANVAS.retail_brands = () => retailBrands(false);
CANVAS.retail_brands_glow = () => retailBrands(true);          // chains only
CANVAS.retail_brands_glow_all = () => retailBrands(true, true);   // every word (a filler shop whose light is on)          // emissive map: the letters light up at night (lightbox signs: the whole face)
CANVAS.retail_menu = () => {
  const [c, g] = mk(1024, 1024); const W = 512, H = 256; const R = rng(41);
  const looks = [['#c8102e', '#ffffff', 'bucket'], ['#1e1e1e', '#f5b800', 'burger'], ['#0f7a45', '#ffffff', 'wrap'], ['#2a2a2a', '#f5c400', 'pizza'],
    ['#f0e6d2', '#5a3a22', 'cake'], ['#4a3022', '#f0e6d2', 'cup'], ['#f4f6f4', '#0b8a8f', 'pills'], ['#1b4f9b', '#ffffff', 'phone']];
  const ell = (x, y, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
  looks.forEach(([bg, fg, pic], i) => {
    const x0 = (i % 2) * W, y0 = Math.floor(i / 2) * H; g.fillStyle = bg; g.fillRect(x0, y0, W, H);
    const px = x0 + 150, py = y0 + 140;
    if (pic === 'bucket') { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(px - 70, py - 50); g.lineTo(px + 70, py - 50); g.lineTo(px + 55, py + 80); g.lineTo(px - 55, py + 80); g.fill(); g.fillStyle = '#c8102e'; for (let k = -1; k <= 1; k++) g.fillRect(px + k * 40 - 10, py - 45, 20, 120); for (let k = 0; k < 6; k++) ell(px - 55 + k * 22, py - 60 - (k % 2) * 12, 26, 20, '#c98a3a'); }
    if (pic === 'burger') { ell(px, py - 40, 90, 45, '#d9952e'); g.fillRect(px - 92, py - 40, 184, 10); ell(px, py, 95, 14, '#4a9a32'); ell(px, py + 18, 92, 16, '#6a3418'); ell(px, py + 30, 88, 10, '#f2c230'); ell(px, py + 52, 88, 22, '#d9952e'); }
    if (pic === 'wrap') { g.save(); g.translate(px, py); g.rotate(-0.5); ell(0, 0, 110, 38, '#efd9a8'); ell(85, 0, 26, 34, '#c8382e'); ell(92, -8, 12, 14, '#4a9a32'); g.restore(); }
    if (pic === 'pizza') { ell(px, py, 100, 100, '#e0a040'); ell(px, py, 86, 86, '#c8382e'); for (let k = 0; k < 9; k++) ell(px + R.range(-60, 60), py + R.range(-60, 60), 13, 13, k % 3 ? '#8a2a1e' : '#f2e6b0'); }
    if (pic === 'cake') { g.fillStyle = '#7a4a2a'; g.fillRect(px - 90, py - 20, 180, 90); g.fillStyle = '#f6efe2'; g.fillRect(px - 90, py - 40, 180, 22); for (let k = 0; k < 5; k++) ell(px - 70 + k * 35, py - 46, 12, 12, '#c8202e'); }
    if (pic === 'cup') { g.fillStyle = '#ffffff'; g.fillRect(px - 50, py - 50, 100, 110); ell(px, py - 50, 50, 14, '#6a4026'); g.strokeStyle = '#ffffff'; g.lineWidth = 12; g.beginPath(); g.arc(px + 58, py, 28, -1.2, 1.2); g.stroke(); }
    if (pic === 'pills') { g.fillStyle = '#0b8a8f'; g.fillRect(px - 20, py - 80, 40, 160); g.fillRect(px - 80, py - 20, 160, 40); }
    if (pic === 'phone') { g.fillStyle = '#111'; g.fillRect(px - 50, py - 95, 100, 190); g.fillStyle = '#58c1e8'; g.fillRect(px - 42, py - 82, 84, 160); }
    g.fillStyle = fg; for (let k = 0; k < 5; k++) { g.globalAlpha = k ? 0.85 : 1; g.fillRect(x0 + 290, y0 + 40 + k * 40, k ? R.range(110, 170) : 190, k ? 12 : 22); if (k) g.fillRect(x0 + 470, y0 + 38 + k * 40, 26, 16); }
    g.globalAlpha = 1; g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 6; g.strokeRect(x0 + 3, y0 + 3, W - 6, H - 6);
  });
  return c;
};
