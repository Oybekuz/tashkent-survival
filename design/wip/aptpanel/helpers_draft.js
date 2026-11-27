function visor(g, R, u0, u1, y, z = 0) {
  const c = R.pick([grey(0.75), grey(0.6), hex(0x8b9096), hex(0x7a5a48), hex(0x9fb0b8)]), d = R.range(0.4, 0.6), a = u0 - 0.12, b = u1 + 0.12;
  g.quad('metal_corrugated', [a, y, z + d], [b, y, z + d], [b, y + 0.22, z], [a, y + 0.22, z], { color: c, double: true });
  g.tri('metal_corrugated', [a, y, z + d], [a, y + 0.22, z], [a, y, z], { color: c, double: true }); g.tri('metal_corrugated', [b, y, z + d], [b, y, z], [b, y + 0.22, z], { color: c, double: true });
}
function laundry(g, R, u0, u1, y, z0, z1, n = 2) {
  for (const u of [u0, u1]) g.box('metal_dark', u - 0.012, y - 0.012, z0, u + 0.012, y + 0.012, z1, { skip: 'z' });
  for (let i = 0; i < n; i++) {
    const z = z1 - 0.03 - i * (z1 - z0 - 0.1) / Math.max(1, n - 1 || 1) * (n > 1 ? 1 : 0); g.box('rubber', u0, y - 0.004, z - 0.004, u1, y + 0.004, z + 0.004, { only: 'ZY' });
    let u = u0 + R.range(0.03, 0.2); while (u < u1 - 0.3) { const w = R.range(0.22, 0.55), hh = R.range(0.35, 0.8); if (R.chance(0.7)) g.quad('cloth', [u, y - hh, z], [u + w, y - hh, z + R.range(-0.03, 0.03)], [u + w, y, z], [u, y, z], { color: R.pick(CLOTH), double: true }); u += w + R.range(0.03, 0.2); }
  }
}
// Frame bar grid in the plane z (front faces +z): verticals at us, horizontals at ys, thickness t, depth dz.
function frameGrid(g, us, ys, z, t, col, dz = 0.045) {
  const u0 = us[0], u1 = us[us.length - 1], y0 = ys[0], y1 = ys[ys.length - 1];
  us.forEach((u, i) => { const a = i === 0 ? u : i === us.length - 1 ? u - t : u - t / 2; g.box('frame', a, y0, z, a + t, y1, z + dz, { skip: 'zyY', color: col }); });
  ys.forEach((y, i) => { const a = i === 0 ? y : i === ys.length - 1 ? y - t : y - t / 2; g.box('frame', u0, a, z, u1, a + t, z + dz, { skip: 'zxX', color: col }); });
}
// Rain pipe down a facade from y1 to y0 at u (z = wall plane), with a kick-out at the foot.
function downpipe(g, u, y0, y1, o = {}) {
  const c = o.color || PIPE, z = 0.1;
  g.cyl('metal_paint', u, z, y0 + (o.foot ? 0.35 : 0), y1, 0.055, 0.055, { seg: 6, color: c });
  if (o.foot) g.bar('metal_paint', [u, y0 + 0.35, z], [u, y0 + 0.12, z + 0.3], 0.055, 0.055, { seg: 6, color: c });
  if (o.head) { g.box('metal_paint', u - 0.13, y1 - 0.02, 0.0, u + 0.13, y1 + 0.2, 0.26, { skip: 'z', color: c }); }
  for (let y = y0 + 0.9; y < y1 - 0.2; y += 1.5) g.box('metal_dark', u - 0.07, y, 0, u + 0.07, y + 0.03, 0.17, { skip: 'z' });
}

// Balcony or loggia with what the tenants did to it. Slab u0..u1, floor at y0, projecting o.dep in front of the wall plane.
//   o.par 'bars' (steel frame and flat bars) | 'solid' (concrete panel faced with o.parMat / o.parCol)
//   o.rec   depth of the recess behind the wall plane (0 = plain projecting balcony); the recess itself is cut by the caller's wall()
//   o.kind  'open' | 'glazed' | 'brick' | 'cage' (default: drawn from the seed); o.roof = thin slab / sheet over the top one
function balc(g, seed, u0, u1, y0, o) {
  const R = RNG(seed), lod = o.lod || 0, d = o.dep, h = o.h || 3.0, hp = o.hp || 1.0, yt = y0 + h - 0.16, w = u1 - u0;
  const r = R(); const kind = o.kind || (r < 0.5 ? 'glazed' : r < 0.64 ? 'brick' : r < 0.86 ? 'open' : 'cage');
  const pc = o.parCol || R.pick([0x9fb0b8, 0x7f9a86, 0xb8a078, 0x8a6a5a, 0xc8c8c0, 0x6f8fa8, 0xd8d4c8].map(hex));
  if (d > 0.01) g.box('concrete', u0, y0 - 0.14, 0, u1, y0, d, { skip: 'z' });                                              // slab
  if (o.roof) g.box('concrete', u0 - 0.04, y0 + h - 0.11, 0, u1 + 0.04, y0 + h - 0.03, d + 0.08, { skip: 'z' });
  if (o.rec) {
    // back wall of the loggia: balcony door and window, painted by the tenant
    const ua = o.ra, ub = o.rb, ya = y0 + 0.04, yb = y0 + (o.rh || 2.6), ic = R.pick(WALL_COLS), dl = R.chance(0.5), da = dl ? ua + 0.3 : ub - 1.05, wa = dl ? ua + 1.25 : ua + 0.3, wb = dl ? ub - 0.3 : ub - 1.25;
    if (lod) { g.box('plaster', ua, ya, 0.002, ub, yb, 0.004, { only: 'Z', color: mulc(ic, 0.42) }); }
    else {
      g.push(M.translate(0, 0, -o.rec));
      wall(g, 'plaster', ua, ub, ya, yb, [[da, da + 0.75, ya, ya + 2.1], [wa, wb, ya + 0.85, ya + 2.1]], { rev: 0.1, color: ic });
      windowUnit(g, R, da, da + 0.75, ya, ya + 2.1, -0.06, { plain: true }); windowUnit(g, R, wa, wb, ya + 0.85, ya + 2.1, -0.06, {});
      g.pop();
    }
  }
  const sides = d > 0.15;
  if (kind === 'brick') {
    // rebuilt as a room: brick or rendered block wall up to the slab above, an ordinary window
    const mat = R.pick(['brick_red', 'brick_yellow_b', 'brick_yellow', 'plaster_worn']); const yb = yt + (o.roof ? 0.05 : 0.02);
    g.box(mat, u0, y0, 0, u1, yb, d, { skip: sides ? 'zyY' : 'zyYxX' });
    const w0 = u0 + R.range(0.45, 0.7), w1 = u1 - R.range(0.45, 0.7), s0 = y0 + 1.0, s1 = y0 + 2.25;
    g.box(pickGlass(R), w0, s0, d, w1, s1, d + 0.012, { only: 'Z', color: glassTint(R), fit: true });
    if (!lod) { frameGrid(g, [w0, (w0 + w1) / 2, w1], [s0, s1], d + 0.012, 0.06, R.pick(FRAME_COLS), 0.035); g.box('concrete', w0 - 0.05, s0 - 0.05, d, w1 + 0.05, s0, d + 0.07, { skip: 'z' }); if (R.chance(0.5)) acUnit(g, R, u0 + 0.1, y0 + 0.15, d); }
    return;
  }
  // ---- parapet
  const clad = o.par === 'bars' && (kind === 'glazed' ? R.chance(0.8) : R.chance(0.35));              // sheet fixed behind / over the bars
  if (o.par === 'solid') {
    g.box(o.parMat, u0, y0, d - 0.1, u1, y0 + hp, d, { skip: sides ? 'y' : 'yxX', color: o.parCol });
    if (sides) { g.box(o.parMat, u0, y0, 0, u0 + 0.1, y0 + hp, d - 0.1, { skip: 'yzZ', color: o.parCol }); g.box(o.parMat, u1 - 0.1, y0, 0, u1, y0 + hp, d - 0.1, { skip: 'yzZ', color: o.parCol }); }
    if (!lod) g.box('concrete', u0 - 0.02, y0 + hp, d - 0.13, u1 + 0.02, y0 + hp + 0.05, d + 0.03, { skip: 'z' });
  } else if (lod || clad) {
    const mat = R.chance(0.5) ? 'metal_corrugated' : 'plaster';
    g.box(mat, u0, y0 + 0.05, d - 0.035, u1, y0 + hp, d, { skip: 'y', color: pc });
    if (sides) { g.box(mat, u0, y0 + 0.05, 0, u0 + 0.035, y0 + hp, d - 0.035, { skip: 'yzZ', color: pc }); g.box(mat, u1 - 0.035, y0 + 0.05, 0, u1, y0 + hp, d - 0.035, { skip: 'yzZ', color: pc }); }
  }
  if (o.par === 'bars' && !lod) {
    const rc = clad ? mulc(pc, 0.7) : R.pick([grey(0.08), hex(0x5a6a72), hex(0x6b3a30), grey(0.75)]);
    for (const y of [y0 + 0.07, y0 + hp]) { g.box('metal_paint', u0, y - 0.02, d - 0.02, u1, y + 0.02, d + 0.02, { skip: 'xX', color: rc }); if (sides) for (const u of [u0, u1 - 0.04]) g.box('metal_paint', u, y - 0.02, 0, u + 0.04, y + 0.02, d - 0.02, { skip: 'zZ', color: rc }); }
    for (const u of [u0, u1 - 0.04]) g.box('metal_paint', u, y0, d - 0.02, u + 0.04, y0 + hp, d + 0.02, { skip: 'yY', color: rc });
    if (!clad) {
      const n = Math.round(w / 0.13); for (let i = 1; i < n; i++) { const u = u0 + w * i / n; g.box('metal_paint', u - 0.02, y0 + 0.09, d - 0.004, u + 0.02, y0 + hp - 0.02, d + 0.004, { only: 'Zz', color: rc }); }
      if (sides) for (let i = 1; i < 4; i++) for (const u of [u0 + 0.02, u1 - 0.02]) g.box('metal_paint', u - 0.004, y0 + 0.09, d * i / 4 - 0.02, u + 0.004, y0 + hp - 0.02, d * i / 4 + 0.02, { only: 'xX', color: rc });
    }
  }
  if (kind === 'open') {
    if (lod) return;
    if (R.chance(0.75)) laundry(g, R, u0 + 0.1, u1 - 0.1, y0 + h - 0.75, Math.min(0, d - 0.5), d - 0.08, 2);
    if (R.chance(0.5)) { const a = u0 + R.range(0.15, w - 0.9); g.box('planks', a, y0, Math.max(d - 0.5, 0.02), a + 0.7, y0 + R.range(1.2, 1.7), d - 0.12, { skip: 'y', color: hex(R.pick([0xb09a78, 0x8f8f86, 0x9aa7a0])) }); }      // old cupboard
    if (R.chance(0.35)) g.box('plastic', u0 + 0.3, y0 + hp + 0.05, d - 0.02, u1 - 0.3, y0 + hp + 0.2, d + 0.14, { color: hex(R.pick([0x6b4a3a, 0x3f5a45, 0x8a8f94])) });                     // flower box
    return;
  }
  if (kind === 'cage') {
    // steel grille from the parapet to the slab above (ground and first floors mostly)
    const c = R.chance(0.5) ? grey(0.85) : grey(0.05), yb = y0 + hp;
    if (lod) return;
    for (const y of [yb + 0.04, (yb + yt) / 2, yt - 0.03]) g.box('metal_paint', u0, y - 0.012, d - 0.012, u1, y + 0.012, d + 0.012, { skip: 'xX', color: c });
    const n = Math.round(w / 0.16); for (let i = 0; i <= n; i++) { const u = u0 + 0.01 + (w - 0.02) * i / n; g.box('metal_paint', u - 0.008, yb, d - 0.008, u + 0.008, yt, d + 0.008, { only: 'ZxX', color: c }); }
    if (sides) for (const u of [u0 + 0.01, u1 - 0.01]) for (let i = 1; i < 4; i++) g.box('metal_paint', u - 0.008, yb, d * i / 4 - 0.008, u + 0.008, yt, d * i / 4 + 0.008, { only: 'xXZ', color: c });
    if (R.chance(0.6)) laundry(g, R, u0 + 0.12, u1 - 0.12, yt - 0.5, Math.min(0, d - 0.5), d - 0.1, 1);
    return;
  }
  // ---- glazed in: a grid of small panes on the front and the two sides
  const yb = y0 + hp + (o.par === 'solid' ? 0.05 : 0), fc = R.pick(FRAME_COLS), t = R.pick([0.045, 0.06, 0.075]), n = Math.max(2, Math.round(w / R.pick([0.55, 0.7, 0.9]))), zg = d - 0.045;
  const us = []; for (let i = 0; i <= n; i++) us.push(u0 + w * i / n);
  for (let i = 0; i < n; i++) {
    const q = R(); const mat = q < 0.05 ? 'planks' : q < 0.09 ? 'metal_corrugated' : pickGlass(R, 0.05); const col = mat === 'planks' ? hex(R.pick([0xb09a78, 0x8f8f86, 0xc4b494])) : glassTint(R);
    g.box(mat, us[i], yb, zg - 0.02, us[i + 1], yt, zg, { only: 'Z', color: col, fit: true });
  }
  if (sides) for (const s of [0, 1]) { const u = s ? u1 - 0.045 : u0 + 0.025; g.box(pickGlass(R, 0.03), u, yb, 0, u + 0.02, yt, zg, { only: s ? 'X' : 'x', color: glassTint(R), fit: true }); }
  if (lod) return;
  const tr = R.chance(0.7) ? yb + (yt - yb) * R.pick([0.66, 0.74]) : 0;
  frameGrid(g, us, tr ? [yb, tr, yt] : [yb, yt], zg, t, fc);
  if (sides) for (const s of [0, 1]) { const u = s ? u1 - 0.045 : u0; for (const y of [yb, yt - t]) g.box('frame', u, y, 0, u + 0.045, y + t, zg, { skip: 'zZ', color: fc }); }
  if (R.chance(0.3)) laundry(g, R, u0 + 0.1, u1 - 0.1, y0 + hp - 0.12, d, d + 0.45, 2);                 // rack hung outside the glazing
}

// Converted shop front in an existing window opening u0..u1: the sill is cut down to the floor (fy). kind 'door' | 'window' | 'shut'.
// Returns nothing; the opening itself is cut by the caller. Glass plane at z.
function shopOpening(g, R, u0, u1, fy, h, z, kind, lod, fc) {
  if (kind === 'shut') { g.box('metal_shutter', u0, fy, z + 0.04, u1, fy + h, z + 0.06, { only: 'Z', color: R.pick([grey(0.9), grey(0.6), hex(0x8a9aa8)]) }); if (!lod) g.box('metal_paint', u0, fy + h - 0.22, z + 0.06, u1, fy + h, z + 0.2, { skip: 'z', color: grey(0.5) }); return; }
  const gt = glassTint(R);
  if (kind === 'door') {
    // glazed door leaf in an aluminium frame, fanlight above
    g.box('glass', u0, fy, z - 0.02, u1, fy + h, z, { only: 'Z', color: gt, fit: true });
    if (lod) return;
    frameGrid(g, [u0, u1], [fy, fy + 2.08, fy + h], z, 0.07, fc, 0.06);
    g.box('frame', u0 + 0.07, fy, z + 0.01, u0 + 0.16, fy + 2.08, z + 0.05, { skip: 'z', color: fc }); g.box('frame', u1 - 0.16, fy, z + 0.01, u1 - 0.07, fy + 2.08, z + 0.05, { skip: 'z', color: fc });
    g.box('frame', u0 + 0.16, fy, z + 0.01, u1 - 0.16, fy + 0.22, z + 0.05, { skip: 'zxX', color: fc }); g.box('frame', u0 + 0.16, fy + 1.0, z + 0.01, u1 - 0.16, fy + 1.08, z + 0.05, { skip: 'zxX', color: fc });
    g.box('steel', u1 - 0.2, fy + 0.85, z + 0.05, u1 - 0.17, fy + 1.3, z + 0.11);                                             // pull handle
    return;
  }
  g.box(R.chance(0.3) ? 'glass_curtain' : 'glass', u0, fy + 0.35, z - 0.02, u1, fy + h, z, { only: 'Z', color: gt, fit: true });
  g.box('plaster_beige', u0, fy, z - 0.02, u1, fy + 0.35, z + 0.03, { only: 'ZY', color: mulc(fc, 0.8) });
  if (lod) return;
  frameGrid(g, [u0, (u0 + u1) / 2, u1], [fy + 0.35, fy + h - 0.45, fy + h], z, 0.06, fc, 0.05);
  if (R.chance(0.6)) { const a = u0 + 0.12, c = hex(R.pick([0xd8402c, 0xe8c23c, 0x2f7fb8, 0xf2f2ee])); g.box('plastic', a, fy + 1.0, z + 0.002, a + 0.5, fy + 1.7, z + 0.006, { only: 'Z', color: c }); }           // poster in the window
}
// Porch of a converted shop: landing at the door (level fy) and steps down to the pavement. dir: 0 = straight out, -1 / +1 = along the wall.
function shopPorch(g, R, uc, fy, dir, lod, tc) {
  const n = Math.round(fy / 0.167), rise = fy / n, go = 0.3, lw = 1.1, ld = 1.25, sc = mulc(tc, 0.85), rail = (a, b) => g.bar('steel', a, b, 0.022, 0.022, { seg: 5 });
  if (lod) { g.box('concrete', uc - lw, 0, 0, uc + lw, fy, ld, { skip: 'yz', color: sc }); if (dir) g.box('concrete', dir > 0 ? uc + lw : uc - lw - n * go * 0.5, 0, 0, dir > 0 ? uc + lw + n * go * 0.5 : uc - lw, fy * 0.5, ld, { skip: 'yz', color: sc }); else g.box('concrete', uc - lw, 0, ld, uc + lw, fy * 0.5, ld + n * go * 0.5, { skip: 'yz', color: sc }); return; }
  g.box('concrete', uc - lw, 0, 0, uc + lw, fy - 0.03, ld, { skip: 'yzY', color: sc }); g.box('aptpanel_tile', uc - lw - 0.02, fy - 0.03, 0, uc + lw + 0.02, fy, ld + 0.02, { skip: 'z', color: tc });
  for (let i = 1; i < n; i++) {
    const y1 = fy - i * rise;
    if (dir === 0) g.box('aptpanel_tile', uc - lw + 0.1, 0, ld + (i - 1) * go, uc + lw - 0.1, y1, ld + i * go, { skip: 'yz', color: tc });
    else { const a = uc + dir * (lw + (i - 1) * go), b = uc + dir * (lw + i * go); g.box('aptpanel_tile', Math.min(a, b), 0, 0, Math.max(a, b), y1, ld, { skip: 'yz' + (dir > 0 ? 'x' : 'X'), color: tc }); }
  }
  // handrails: posts and two pipes
  const hr = 0.95;
  if (dir === 0) {
    for (const s of [-1, 1]) { const u = uc + s * (lw - 0.06), ze = ld + (n - 1) * go; rail([u, fy, 0.08], [u, fy + hr, 0.08]); rail([u, fy, ld], [u, fy + hr, ld]); rail([u, 0, ze], [u, hr, ze]); rail([u, fy + hr, 0.08], [u, fy + hr, ld]); rail([u, fy + hr, ld], [u, hr, ze]); rail([u, fy + hr * 0.5, ld], [u, hr * 0.5, ze]); rail([u, fy + hr * 0.5, 0.08], [u, fy + hr * 0.5, ld]); }
  } else {
    const z = ld - 0.06, ua = uc - dir * (lw - 0.06), ub = uc + dir * lw, ue = uc + dir * (lw + (n - 1) * go);
    rail([ua, fy, z], [ua, fy + hr, z]); rail([ub, fy, z], [ub, fy + hr, z]); rail([ue, 0, z], [ue, hr, z]); rail([ua, fy + hr, z], [ub, fy + hr, z]); rail([ub, fy + hr, z], [ue, hr, z]); rail([ua, fy + hr * 0.5, z], [ub, fy + hr * 0.5, z]); rail([ub, fy + hr * 0.5, z], [ue, hr * 0.5, z]);
    rail([ua, fy, 0.08], [ua, fy + hr, 0.08]); rail([ua, fy + hr, 0.08], [ua, fy + hr, z]);
  }
}
// Fascia band with a sign and a small canopy over the door.
function shopFascia(g, R, u0, u1, y0, y1, sign, col, lod) {
  g.box('plaster_beige', u0, y0, 0, u1, y1, 0.14, { skip: 'z', color: col });
  const hgt = Math.min(y1 - y0 - 0.12, (u1 - u0 - 0.4) / 4), sw = hgt * 4, su = (u0 + u1) / 2 - sw / 2, sy = (y0 + y1) / 2 - hgt / 2; const [a, b, c, d] = signUV(sign);
  g.quad('sign', [su, sy, 0.147], [su + sw, sy, 0.147], [su + sw, sy + hgt, 0.147], [su, sy + hgt, 0.147], { uv: [[a, b], [c, b], [c, d], [a, d]] });
  if (!lod) { g.box('metal_paint', u0, y1, 0, u1, y1 + 0.03, 0.18, { skip: 'z', color: grey(0.6) }); }
}
function doorCanopy(g, R, uc, y, col) {
  const w = 0.95, d = 1.15;
  g.box('metal_paint', uc - w, y, 0, uc + w, y + 0.07, d, { skip: 'z', color: col });
  for (const s of [-1, 1]) g.bar('steel', [uc + s * (w - 0.08), y + 0.07, d - 0.12], [uc + s * (w - 0.08), y + 0.62, 0.03], 0.012, 0.012, { seg: 4 });
}
// Projecting pharmacy cross
function pharmacyCross(g, u, y) {
  g.box('plastic', u - 0.03, y, 0, u + 0.03, y + 0.6, 0.66, { color: grey(0.95) }); g.box('metal_dark', u - 0.02, y + 0.27, 0, u + 0.02, y + 0.33, 0.06);
  for (const s of [-1, 1]) { const x = u + s * 0.032; g.box('plastic', x - 0.002, y + 0.22, 0.14, x + 0.002, y + 0.38, 0.58, { only: s > 0 ? 'X' : 'x', color: hex(0x1d8a54) }); g.box('plastic', x - 0.002, y + 0.08, 0.28, x + 0.002, y + 0.52, 0.44, { only: s > 0 ? 'X' : 'x', color: hex(0x1d8a54) }); }
}

