// Private houses, yard walls and gates (mahalla) on the construction grid.
import { G, M, RNG, hex } from './geo.js';
import { grade } from './palette.js';
import { def } from './index.js';
import { defMaterial } from './materials.js';
import {
  CELL, STOREY, WT, SLAB, PIECES, STYLES, HOLES,
  defPiece, defStyle, defGenerator, newBlueprint, rects, assemble, stairCells,
} from './grid.js';
import { addStairs, partition } from './grid_base.js';
import { pickGlass, glassTint, CLOTH, FRAME_COLS } from './bld.js';
import { signIndex, signUV } from '../w/kitcanvas.js';
import { GATE_HEX } from './doors.js';

export const ARCHETYPES = [
  'O1', 'O2', 'O3', 'O4', 'O5', 'O6',
  'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8',
  'W1', 'W2', 'W3', 'W4', 'W5',
];

const NOROOF = { type: 'none' };
const latch = (c) => { if (c.bp?._roof2) c.bp.roof = NOROOF; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lin = (h) => hex(grade(h));
const linAccent = (h) => hex(grade(h, 0.2));

// ------------------------------------------------------------------------------------------------ materials
// Calibrated with K = 0.78 / avg linear albedo so vertex tints represent target linear albedos.
const K = 0.62;
const cal = (r, g, b) => [+(K / r).toFixed(2), +(K / g).toFixed(2), +(K / b).toFixed(2)];

defMaterial('house_render', { tex: 'painted_plaster_wall', tile: 3.0, color: cal(0.407, 0.365, 0.350) });
defMaterial('house_lime', { tex: 'painted_plaster_wall', tile: 3.4, color: cal(0.407, 0.365, 0.350) });   // smooth limewash (the worn-plaster scan read as damaged panels)
defMaterial('house_cement', { tex: 'white_plaster_02', tile: 3.1, color: cal(0.270, 0.244, 0.197) });
defMaterial('house_clay', { tex: 'clay_plaster', tile: 2.4, color: cal(0.169, 0.102, 0.045) });
defMaterial('house_block', { tex: 'blue_floor_tiles_01', tile: 1.6, color: cal(0.309, 0.266, 0.180) });
defMaterial('house_brick_y', { tex: 'yellow_brick', tile: 2.2, color: cal(0.379, 0.255, 0.152) });
defMaterial('house_brick_r', { tex: 'red_brick_03', tile: 1.8, color: cal(0.148, 0.091, 0.074) });
defMaterial('house_rustic', { tex: 'precast_concrete_wall', tile: 3.0, color: cal(0.311, 0.243, 0.177) });
defMaterial('house_sheet', { tex: 'corrugated_iron_02', tile: 1.4, color: cal(0.099, 0.097, 0.082) });
defMaterial('house_slate', { tex: 'corrugated_iron_02', tile: 2.6, color: cal(0.099, 0.097, 0.082) });
defMaterial('house_mtile', { tex: 'roof_09', tile: 2.0, color: cal(0.247, 0.181, 0.125) });
defMaterial('house_wood', { tex: 'wood_floor_worn', tile: 1.5, color: cal(0.252, 0.099, 0.028) });
defMaterial('house_planks', { tex: 'weathered_planks', tile: 1.6, color: cal(0.080, 0.057, 0.043) });
defMaterial('house_granite', { tex: 'marble_01', tile: 2.0, color: cal(0.442, 0.337, 0.194) });
defMaterial('house_tile', { tex: 'floor_tiles_06', tile: 0.6, color: cal(0.202, 0.168, 0.154) });
defMaterial('house_paver', { tex: 'concrete_pavers', tile: 1.3, color: cal(0.137, 0.113, 0.087) });
defMaterial('house_soil', { tex: 'dry_ground_01', tile: 3.0, color: cal(0.231, 0.193, 0.143) });
defMaterial('house_lawn', { tex: 'leafy_grass', tile: 2.0, color: cal(0.311, 0.229, 0.101) });
defMaterial('house_conc', { tex: 'concrete_wall_008', tile: 2.6, color: cal(0.266, 0.236, 0.161) });

// ------------------------------------------------------------------------------------------------ styles (~65)
const FRAMES_OLD = [0x5c4028, 0x7fb2c9, 0xe9e6da].map(lin);
const FRAMES_GRID = [0x5c4028, 0x5c4028, 0xe9e6da, 0x55705a].map(lin);
const FRAMES_W = [0x3f312a, 0x3a3d40, 0xe9e6da].map(lin);
const INT_TINT = lin(0xf0ece0);

const regStyle = (name, s) => defStyle(name, {
  int: 'plaster_white', intTint: INT_TINT, ceil: 'plaster_white',
  reveal: 0.12, floor: 'wood', trim: 'house_render', trimTint: lin(0xe8e4da),
  window: { w: 1.0, h: 1.4, sill: 1.05 }, frames: FRAMES_GRID, grilles: 0.5,
  yardH: 2.4, cap: 'flat', capTint: lin(0x8a8a86),
  ...s,
});

// Limewash (4)
for (const [cn, ch] of [['white', 0xe6e2d8], ['pink', 0xe3c4b8]]) {
  regStyle(`house_lime_${cn}`, {
    ext: 'house_lime', extTint: lin(ch), plinth: 'house_lime', plinthH: 0,
    floor: 'carpet', frames: FRAMES_OLD, window: { w: 0.9, h: 1.3, sill: 1.0 }, grilles: 0.8, yardH: 2.4,
  });
  regStyle(`house_lime_${cn}_grey`, {
    ext: 'house_lime', extTint: lin(ch), plinth: 'house_cement', plinthTint: lin(0x8f8a82), plinthH: 0.5,
    floor: 'carpet', frames: FRAMES_OLD, window: { w: 0.9, h: 1.3, sill: 1.0 }, grilles: 0.8, yardH: 2.4,
  });
}

// Clay (3)
for (const [cn, ch] of [['buff', 0xb09f86], ['light', 0xc9b596], ['dark', 0xa8906e]]) {
  regStyle(`house_clay_${cn}`, {
    ext: 'house_clay', extTint: lin(ch), plinth: 'house_clay', plinthTint: lin(0x8a7456), plinthH: 0.3,
    floor: 'carpet', frames: FRAMES_OLD, window: { w: 0.85, h: 1.2, sill: 1.0 }, grilles: 0.7, yardH: 2.3,
  });
}

// Render (8 colours x 5 plinths = 40)
const RENDER_COLS = [
  ['cream', 0xd9c9a3], ['ochre', 0xd6b25e], ['white', 0xe8e4da], ['salmon', 0xdcb08e],
  ['terra', 0xc2895e], ['blue', 0xb4c2c4], ['lilac', 0xd2c2a4], ['yellow', 0xe0c88a],
];
const RENDER_PLINTHS = [
  ['none', 'house_render', 0xffffff, 0],
  ['maroon', 'house_render', 0x9b3a21, 0.65],
  ['pblue', 'house_render', 0x8fa9b8, 0.6],
  ['gblue', 'house_render', 0x646e7a, 0.6],
  ['tile', 'house_tile', 0x9a8474, 0.75],
];
for (const [cn, ch] of RENDER_COLS) {
  for (const [pn, pm, ph, pH] of RENDER_PLINTHS) {
    regStyle(`house_render_${cn}_${pn}`, {
      ext: 'house_render', extTint: lin(ch), plinth: pm, plinthTint: lin(ph), plinthH: pH,
      window: { w: 1.0, h: 1.4, sill: 1.05 }, frames: FRAMES_GRID, yardH: 2.4,
    });
  }
}

// Cement (2)
for (const [cn, ch] of [['grey', 0x8f8a82], ['light', 0xa29d94]]) {
  regStyle(`house_cement_${cn}`, {
    ext: 'house_cement', extTint: lin(ch), plinth: 'house_cement', plinthTint: lin(0x6c6660), plinthH: 0.4,
    window: { w: 1.0, h: 1.4, sill: 1.05 }, frames: FRAMES_GRID, yardH: 2.4,
  });
}

// Block & raw brick (3)
regStyle('house_block', {
  ext: 'house_block', extTint: lin(0x8b7d68), plinth: 'house_block', plinthH: 0,
  frames: FRAMES_GRID, grilles: 0, yardH: 1.8, cap: 'raw',
});
regStyle('house_brickblock', {
  ext: 'house_block', extTint: lin(0x8b7d68), plinth: 'house_brick_y', plinthTint: lin(0x95724f), plinthH: 1.2,
  frames: FRAMES_GRID, grilles: 0, yardH: 1.8, cap: 'raw',
});
regStyle('house_brickraw', {
  ext: 'house_brick_y', extTint: lin(0x95724f), plinth: 'house_brick_y', plinthH: 0,
  frames: FRAMES_GRID, grilles: 0.2, yardH: 1.9, cap: 'raw',
});

// Facing brick + granite plinth (6)
const GRANITE_PLINTHS = [['red', 0x7a4038], ['black', 0x4a4744], ['grey', 0x77787a]];   // 'black' is dark grey granite: pure black read as untextured
for (const [cn, mat, ch, tr] of [
  ['yellow', 'house_brick_y', 0xc9b27a, 0xe6dcc4],
  ['cream', 'house_brick_y', 0xd8c8a0, 0xeee8d8],
  ['red', 'house_brick_r', 0x8a4a35, 0xe0d6c0],
]) {
  for (const [gn, gh] of GRANITE_PLINTHS.slice(0, 2)) {
    regStyle(`house_brick_${cn}_${gn}`, {
      ext: mat, extTint: lin(ch), plinth: 'house_granite', plinthTint: lin(gh), plinthH: 0.9,
      trim: 'house_render', trimTint: lin(tr), frames: FRAMES_W,
      window: { w: 1.2, h: 1.65, sill: 0.85 }, grilles: 0.3, yardH: 2.6,
    });
  }
}

// Rusticated W3 (2)
for (const [cn, ch] of [['cream', 0xd9cfb8], ['white', 0xe6e2da]]) {
  regStyle(`house_rustic_${cn}`, {
    ext: 'house_rustic', extTint: lin(ch), plinth: 'house_granite', plinthTint: lin(0x4a4744), plinthH: 0.85,
    trim: 'house_render', trimTint: lin(0xeee8d8), frames: FRAMES_W,
    window: { w: 1.2, h: 1.7, sill: 0.85 }, grilles: 0.25, yardH: 3.2, cap: 'rustic',
  });
}

// Classical W2 (2)
for (const [cn, ch] of [['white', 0xe9e6dc], ['cream', 0xe6dcc4]]) {
  regStyle(`house_classic_${cn}`, {
    ext: 'house_render', extTint: lin(ch), plinth: 'house_granite', plinthTint: lin(0x77787a), plinthH: 1.0,
    trim: 'house_render', trimTint: lin(0xf2eee4), frames: FRAMES_W,
    window: { w: 1.2, h: 1.7, sill: 0.85 }, grilles: 0.25, yardH: 1.0,
  });
}

// Sheet fences (3)
for (const [cn, ch] of [['blue', 0x3f6f9a], ['grey', 0x8a8f92], ['beige', 0xc8b48c]]) {
  regStyle(`house_sheet_${cn}`, {
    ext: 'house_sheet', extTint: lin(ch), plinth: 'house_sheet', plinthH: 0, yardH: 2.0,
  });
}

// ------------------------------------------------------------------------------------------------ pieces (house_*)
function drawWallSlab(g, lod, c, holes = [], o = {}) {
  const S = c.style, x0 = o.x0 ?? 0, x1 = o.x1 ?? CELL, y0 = o.y0 ?? 0, y1 = o.y1 ?? c.h, t = o.t ?? WT;
  const fm = c.outside ? S.ext : S.int, ft = c.outside ? S.extTint : S.intTint;
  const bm = S.int, bt = S.intTint;
  const zf = t / 2, zb = -t / 2;
  const rectsOut = (u0, u1, v0, v1) => {
    let out = [[u0, u1, v0, v1]];
    for (const [a0, a1, b0, b1] of holes) {
      const nxt = [];
      for (const [p0, p1, q0, q1] of out) {
        if (a1 <= p0 || a0 >= p1 || b1 <= q0 || b0 >= q1) { nxt.push([p0, p1, q0, q1]); continue; }
        if (a0 > p0) nxt.push([p0, a0, q0, q1]);
        if (a1 < p1) nxt.push([a1, p1, q0, q1]);
        const m0 = Math.max(p0, a0), m1 = Math.min(p1, a1);
        if (b0 > q0) nxt.push([m0, m1, q0, b0]);
        if (b1 < q1) nxt.push([m0, m1, b1, q1]);
      }
      out = nxt;
    }
    return out;
  };
  const plH = c.outside && c.ground && S.plinth && S.plinthH > 0 && !o.noPlinth ? Math.min(S.plinthH, y1) : 0;
  for (const [a, b, p, q] of rectsOut(x0, x1, y0, y1)) {
    if (plH > 0 && plH > p) {
      const top = Math.min(plH, q);
      g.box(S.plinth, a, p, zf, b, top, zf + 0.025, { only: 'Z', color: S.plinthTint, uvo: [c.u0 || 0, 0] });
      if (top < q) g.box(fm, a, top, zf - 0.01, b, q, zf, { only: 'Z', color: ft, uvo: [c.u0 || 0, c.v0 || 0] });
    } else {
      g.box(fm, a, p, zf - 0.01, b, q, zf, { only: 'Z', color: ft, uvo: [c.u0 || 0, c.v0 || 0] });
    }
    if (!o.noBack && (!lod || !c.outside)) g.box(bm, a, p, zb, b, q, zb + 0.01, { only: 'z', color: bt });
  }
  if (plH && !lod) for (const [a, b] of rectsOut(x0, x1, plH, plH + 0.04).filter((r) => r[2] <= plH && r[3] >= plH + 0.04)) g.box(S.trim, a, plH, zf, b, plH + 0.04, zf + 0.04, { skip: 'yz', color: S.trimTint });   // the plinth's cap stops at doors and gates
  if (lod >= 1) return;
  for (const [a0, a1, b0, b1] of holes) {
    for (const [zA, zB, m, tt] of [[0, zf, fm, ft], [zb, 0, bm, bt]]) {
      g.box(m, a0 - 0.02, b0, zA, a0, b1, zB, { only: 'X', color: tt });
      g.box(m, a1, b0, zA, a1 + 0.02, b1, zB, { only: 'x', color: tt });
      g.box(m, a0, b1, zA, a1, b1 + 0.02, zB, { only: 'y', color: tt });
      if (b0 > y0 + 1e-3) g.box(m, a0, b0 - 0.02, zA, a1, b0, zB, { only: 'Y', color: tt });
    }
  }
}

function drawFlatGrille(g, u0, u1, v0, v1, z, kind, col) {
  const w = u1 - u0, h = v1 - v0;
  const strip = (a, b, hw = 0.012) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * hw, ny = (dx / l) * hw;
    g.quad('metal_paint', [a[0] - nx, a[1] - ny, z], [b[0] - nx, b[1] - ny, z], [b[0] + nx, b[1] + ny, z], [a[0] + nx, a[1] + ny, z], { color: col, double: true });
  };
  if (kind === 'box') {
    const bz = z + 0.18;
    g.box('metal_paint', u0, v0, z, u1, v0 + 0.02, bz, { only: 'Zz', color: col });
    g.box('metal_paint', u0, v1 - 0.02, z, u1, v1, bz, { only: 'Zz', color: col });
    const n = Math.max(3, Math.round(w / 0.22));
    for (let i = 0; i <= n; i++) {
      const x = u0 + (w * i) / n;
      strip([x, v0], [x, v1], 0.01);
      if (i === 0 || i === n) g.quad('metal_paint', [x, v0, z], [x, v0, bz], [x, v1, bz], [x, v1, z], { color: col, double: true });
    }
    strip([u0, v0 + h * 0.5], [u1, v0 + h * 0.5], 0.012);
    return;
  }
  strip([u0, v0], [u1, v0]); strip([u0, v1], [u1, v1]);
  strip([u0, v0], [u0, v1]); strip([u1, v0], [u1, v1]);
  if (kind === 'diamond') {
    const n = Math.max(2, Math.round(w / 0.42));
    for (let i = 0; i < n; i++) {
      const a = u0 + (w * i) / n, b = u0 + (w * (i + 1)) / n, m = (a + b) / 2;
      strip([a, v0 + h / 2], [m, v1]); strip([m, v1], [b, v0 + h / 2]);
      strip([b, v0 + h / 2], [m, v0]); strip([m, v0], [a, v0 + h / 2]);
    }
  } else {
    const n = Math.max(3, Math.round(w / 0.18));
    for (let i = 1; i < n; i++) strip([u0 + (w * i) / n, v0], [u0 + (w * i) / n, v1]);
    strip([u0, v0 + h / 2], [u1, v0 + h / 2]);
  }
}

// 6.1 Walls
defPiece('house_yard', { h: 2.4 }, (g, lod, c) => {
  latch(c);
  if (c.opt?.merged && lod) return;
  const o = c.opt || {}, S = c.style;
  const base = c.bp?.base ?? 0.15;
  const y0 = -base - Math.max(0.25, (c.bp?.foot || 0) + 0.15 - base);   // down to the lowest ground round the plot (tilebuild footDepth)
  const h = (o.h ?? S.yardH ?? 2.4) + (o.dy || 0);
  const top = o.top ?? S.cap ?? 'flat';
  const party = !!o.party;
  if (lod >= 1) {
    g.box(S.ext, 0, y0, WT / 2 - 0.01, CELL, h, WT / 2, { only: 'Z', color: S.extTint, uvo: [c.u0 || 0, 0] });
    if (!party) g.box(S.ext, 0, y0, -WT / 2, CELL, h, -WT / 2 + 0.01, { only: 'z', color: S.extTint });
    return;
  }
  const zb = party ? -WT / 2 : -WT / 2, zf = party ? 0 : WT / 2;
  // Front (outside) face
  const fm = S.ext, ft = S.extTint;
  const plH = S.plinth ? Math.min(S.plinthH, h) : 0;
  if (plH > 0) {
    g.box(S.plinth, 0, y0, zf, CELL, plH, zf + 0.02, { only: 'Z', color: S.plinthTint, uvo: [c.u0 || 0, 0] });
    if (plH < h) g.box(fm, 0, plH, zf - 0.01, CELL, h, zf, { only: 'Z', color: ft, uvo: [c.u0 || 0, 0] });
    g.box(S.trim, 0, plH, zf, CELL, plH + 0.04, zf + 0.035, { skip: 'yz', color: S.trimTint });
  } else {
    // 0.35 m damp band at bottom
    const damp = Math.min(0.35, h);
    g.box(fm, 0, y0, zf - 0.01, CELL, damp, zf, { only: 'Z', color: ft.map((v) => v * 0.78), uvo: [c.u0 || 0, 0] });
    if (damp < h) g.box(fm, 0, damp, zf - 0.01, CELL, h, zf, { only: 'Z', color: ft, uvo: [c.u0 || 0, 0] });
  }
  // Inside face
  if (!party) g.box(fm, 0, y0, zb, CELL, h, zb + 0.01, { only: 'z', color: ft, uvo: [c.u0 || 0, 0] });
  else g.box(S.int, 0, y0, zb, CELL, h, zb + 0.01, { only: 'z', color: ft });

  // Tops
  if (top === 'flat') {
    g.box(S.trim, 0, h, zb - 0.03, CELL, h + 0.06, zf + 0.04, { skip: 'xX', color: S.trimTint });
  } else if (top === 'sheet') {
    const ct = o.capTint || lin(0x7a2f33);
    g.quad('house_sheet', [0, h - 0.02, zf + 0.12], [CELL, h - 0.02, zf + 0.12], [CELL, h + 0.16, zb - 0.06], [0, h + 0.16, zb - 0.06], { color: ct, double: true });
  } else if (top === 'tile') {
    const ct = o.capTint || lin(0x8a3a2a);
    g.quad('house_mtile', [0, h, zf + 0.08], [CELL, h, zf + 0.08], [CELL, h + 0.18, (zb + zf) / 2], [0, h + 0.18, (zb + zf) / 2], { color: ct, double: true });
    g.quad('house_mtile', [CELL, h, zb - 0.08], [0, h, zb - 0.08], [0, h + 0.18, (zb + zf) / 2], [CELL, h + 0.18, (zb + zf) / 2], { color: ct, double: true });
  } else if (top === 'brick') {
    g.box('house_brick_r', 0, h, zb - 0.02, CELL, h + 0.08, zf + 0.03, { skip: 'xX', color: lin(0x9a4a35) });
  } else if (top === 'rustic') {
    g.box(S.trim, 0, h - 0.12, zf, CELL, h, zf + 0.05, { skip: 'xX', color: S.trimTint });
    for (let x = 0.08; x < CELL; x += 0.36) g.box(S.trim, x, h - 0.18, zf, x + 0.14, h - 0.12, zf + 0.05, { only: 'Z', color: S.trimTint });
    g.box('house_sheet', 0, h, zb - 0.04, CELL, h + 0.05, zf + 0.08, { skip: 'xX', color: o.capTint || lin(0x3a3d40) });
  } else if (top === 'mudsheet') {
    g.box('house_sheet', 0, Math.max(0.4, h - 1.1), zf, CELL, h, zf + 0.025, { only: 'Z', color: lin(0x8a4a35) });
    g.box(fm, 0, h, zb, CELL, h + 0.02, zf, { only: 'Y', color: ft });
  } else {
    g.box(fm, 0, h, zb, CELL, h + 0.02, zf, { only: 'Y', color: ft });
  }

  // W3 blind arched niche
  if (o.niche && !party) {
    g.box(S.trim, 0.25, 0.9, zf, CELL - 0.25, h - 0.35, zf + 0.04, { skip: 'z', color: ft.map((v) => v * 0.9) });
    g.box(fm, 0.33, 0.96, zf + 0.04, CELL - 0.33, h - 0.43, zf + 0.05, { only: 'Z', color: ft.map((v) => v * 0.82) });
  }
  // G2 arched grille vent near top
  if (o.vent && !party) {
    g.box('metal_dark', 0.45, h - 0.65, zf + 0.005, CELL - 0.45, h - 0.25, zf + 0.02, { only: 'Z' });
    drawFlatGrille(g, 0.45, CELL - 0.45, h - 0.65, h - 0.25, zf + 0.025, 'bars', lin(0x2a2a2c));
  }
});

defPiece('house_fence', { blocks: false, h: 1.1 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, S = c.style;
  const base = c.bp?.base ?? 0.15;
  const y0 = -base - 0.15;
  const h = o.h ?? 1.05;
  const km = o.kerbMat || 'house_granite', kt = o.kerbTint || S.plinthTint || lin(0x77787a);
  const fc = o.col || lin(0x1f2022);
  g.box(km, 0, y0, -0.1, CELL, 0.28, 0.1, { skip: 'xX', color: kt });
  if (lod >= 1) {
    g.quad('metal_paint', [0, 0.28, 0], [CELL, 0.28, 0], [CELL, h, 0], [0, h, 0], { color: fc, double: true });
    return;
  }
  if (o.pier) g.box(km, -0.14, y0, -0.14, 0.14, h + 0.12, 0.14, { skip: 'y', color: kt });
  const x0 = o.pier ? 0.14 : 0;
  g.quad('metal_paint', [x0, h - 0.04, 0], [CELL, h - 0.04, 0], [CELL, h, 0], [x0, h, 0], { color: fc, double: true });
  g.quad('metal_paint', [x0, 0.34, 0], [CELL, 0.34, 0], [CELL, 0.38, 0], [x0, 0.38, 0], { color: fc, double: true });
  for (let x = x0 + 0.08; x < CELL - 0.04; x += 0.22) {
    g.quad('metal_paint', [x - 0.01, 0.28, 0], [x + 0.01, 0.28, 0], [x + 0.01, h, 0], [x - 0.01, h, 0], { color: fc, double: true });
  }
});

defPiece('house_sheetfence', { h: 2.0 }, (g, lod, c) => {
  latch(c);
  const base = c.bp?.base ?? 0.15, h = c.opt?.h ?? 2.0, col = c.opt?.col || c.style.extTint || lin(0x3f6f9a);
  g.quad('house_sheet', [0, -base - 0.1, 0], [CELL, -base - 0.1, 0], [CELL, h, 0], [0, h, 0], { color: col, double: true });
  if (!lod) {
    g.box('metal_paint', -0.025, -base - 0.1, -0.025, 0.025, h + 0.05, 0.025, { skip: 'y', color: lin(0x4a4d50) });
    g.box('metal_paint', 0, h * 0.45, -0.03, CELL, h * 0.45 + 0.04, 0.03, { only: 'Zz', color: lin(0x4a4d50) });
  }
});

defPiece('house_party', {}, (g, lod, c) => {
  latch(c);
  const S = c.style;
  g.box(S.ext, 0, 0, -0.01, CELL, c.h, 0, { only: 'Z', color: S.extTint, uvo: [c.u0 || 0, c.v0 || 0] });
  if (!lod) g.box(S.int, 0, 0, -WT / 2, CELL, c.h, -WT / 2 + 0.01, { only: 'z', color: S.intTint });
});

defPiece('house_win', { open: 'window' }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, S = c.style, k = o.k || 'std';
  const sw = S.window || { w: 1.0, h: 1.4, sill: 1.05 };
  let w = sw.w, h = sw.h, sill = sw.sill;
  if (k === 'small') { w = 0.7; h = 0.85; sill = Math.max(1.5, c.h - 1.25); }
  else if (k === 'tall') { w = 1.0; h = 1.85; sill = 0.65; }
  else if (k === 'wide') { w = 1.25; h = 1.45; sill = 0.95; }
  const u0 = CELL / 2 - w / 2, u1 = CELL / 2 + w / 2;
  const v0 = clamp(sill, 0.3, c.h - 0.6), v1 = Math.min(c.h - 0.25, v0 + h);
  const hole = [u0, u1, v0, v1];
  drawWallSlab(g, lod, c, [hole]);
  HOLES.push(hole); if (o.grille) c.grille = true;     // a real window (smash, open, board up), like every other family's (owner, 2026-12-03)
  if (o.empty) return;
  const z = WT / 2 - S.reveal;
  if (o.shutter) {
    const sc = o.shutterCol || lin(0x7fb2c9);
    g.box('house_planks', u0, v0, z, u1, v1, z + 0.04, { only: 'Zz', color: sc });
    if (!lod) g.box('frame', u0 - 0.04, v0 - 0.04, WT / 2, u1 + 0.04, v1 + 0.04, WT / 2 + 0.03, { only: 'Z', color: lin(0xe9e6da) });
    return;
  }
  const fc = o.frame || c.R.pick(S.frames);
  const gk = pickGlass(c.R, S.glassLit);
  g.box(gk, u0, v0, z - 0.02, u1, v1, z, { only: 'Z', color: glassTint(c.R), fit: true });
  if (lod >= 1) return;
  g.box('glass_in', u0, v0, z - 0.04, u1, v1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
  const t = 0.055;
  const fb = (a, b, e, d) => g.box('frame', a, b, z, e, d, z + 0.045, { skip: 'z', color: fc });
  fb(u0, v0, u0 + t, v1); fb(u1 - t, v0, u1, v1); fb(u0 + t, v0, u1 - t, v0 + t); fb(u0 + t, v1 - t, u1 - t, v1);
  if (k !== 'small') fb((u0 + u1) / 2 - t / 2, v0 + t, (u0 + u1) / 2 + t / 2, v1 - t);
  if (c.outside) g.box('concrete', u0 - 0.05, v0 - 0.05, WT / 2 - 0.02, u1 + 0.05, v0, WT / 2 + 0.06, { skip: 'z' });
  if (o.sur) {
    const st = o.sur;
    g.box(S.trim, u0 - 0.1, v0 - 0.06, WT / 2, u0, v1 + 0.08, WT / 2 + 0.04, { skip: 'z', color: st });
    g.box(S.trim, u1, v0 - 0.06, WT / 2, u1 + 0.1, v1 + 0.08, WT / 2 + 0.04, { skip: 'z', color: st });
    g.box(S.trim, u0 - 0.1, v1, WT / 2, u1 + 0.1, v1 + 0.12, WT / 2 + 0.05, { skip: 'z', color: st });
    if (o.key) g.box(S.trim, (u0 + u1) / 2 - 0.08, v1 + 0.02, WT / 2, (u0 + u1) / 2 + 0.08, v1 + 0.18, WT / 2 + 0.07, { skip: 'z', color: st });
  }
  if (o.arch) {
    const st = o.sur || S.trimTint;
    g.box(S.trim, u0 - 0.08, v1 + 0.06, WT / 2, u1 + 0.08, v1 + 0.2, WT / 2 + 0.05, { skip: 'z', color: st });
  }
  if (o.grille) drawFlatGrille(g, u0, u1, v0, v1, WT / 2 + 0.025, o.grille, o.grille === 'box' ? lin(0x1f2022) : lin(0x2a2a2c));
});

defPiece('house_door', { open: 'door', door: [0.3, 1.2], leaf: true }, (g, lod, c) => {
  latch(c);
  drawWallSlab(g, lod, c, [[0.3, 1.2, 0, 2.15]]);
  if (lod >= 1) {
    if (!c.noLeaf) g.box('house_wood', 0.3, 0, -0.02, 1.2, 2.15, 0.02, { only: 'Zz', color: lin(0x644131) });
    return;
  }
  if (!c.noLeaf) {                                   // the world draws a swinging leaf (doors.js) instead
    g.box('house_wood', 0.3, 0, -0.03, 1.2, 1.2, 0.03, { color: lin(0x644131) });
    g.box('house_wood', 0.3, 1.2, -0.03, 0.38, 2.15, 0.03, { color: lin(0x644131) });
    g.box('house_wood', 1.12, 1.2, -0.03, 1.2, 2.15, 0.03, { color: lin(0x644131) });
    g.box('house_wood', 0.38, 2.06, -0.03, 1.12, 2.15, 0.03, { color: lin(0x644131) });
    g.box('glass', 0.38, 1.2, -0.01, 1.12, 2.06, 0.01, { only: 'Zz' });
  }
  const base = c.bp?.base ?? 0.15;
  if (base > 0.15 && c.outside) {
    g.box('house_conc', 0.2, -base + 0.06, WT / 2, 1.3, 0, WT / 2 + 0.45, { skip: 'y', color: lin(0x9a968e) });
  }
});

// Yard gates are real doors (owner, 2026-12-03): each piece names its swinging leaves (doors.js gate looks) and sizes its opening
// (doorSpan, used by the drawing, the leaves and the physics alike); the piece itself keeps only piers, frame, grille and canopy.
// Leaves stand on the street side's ground (y0 = -base) and swing into the yard. Widths go in 10 cm and heights in 5 cm steps so
// the leaves of a street share a few instanced parts.
const gateCi = (col) => { if (!col) return 0; let bi = 0, bd = 1e9; GATE_HEX.forEach((h, k) => { const c = lin(h), d = (c[0] - col[0]) ** 2 + (c[1] - col[1]) ** 2 + (c[2] - col[2]) ** 2; if (d < bd) { bd = d; bi = k; } }); return bi; };
const gateSpan = (def, min) => (o, n) => { const W = n * CELL, w = Math.round(clamp(o.w ?? def, min, W - 0.2) * 10) / 10; return [(W - w) / 2, (W + w) / 2]; };
const gateLeaf = (look, top, extra) => (c) => { const o = c.opt || {}, y0 = -(c.bp?.base ?? 0.15); return { look, y0, h: Math.round((top(o) - y0) * 20) / 20, double: true, frame: false, ci: gateCi(o.col), ...(extra ? extra(o) : {}) }; };
const SPAN = { metal: gateSpan(2.5, 2.0), wood: gateSpan(2.6, 2.2), forged: gateSpan(3.8, 3.0), sheet: gateSpan(2.5, 1.8), plank: gateSpan(2.4, 2.0) };
const gateOh = { metal: (o) => clamp(o.oh ?? 2.2, 1.8, 2.8), wood: (o) => clamp(o.oh ?? 2.35, 2.0, 2.8), forged: (o) => clamp(o.oh ?? 2.75, 2.3, 3.1), sheet: (o) => o.oh ?? 2.0, plank: (o) => o.oh ?? 1.9 };
const woodRecess = (o) => Math.min(o.recess ?? 0.45, 0.25);   // the leaf sits this far back in the opening (a deeper pocket would leave a gap in the physics)

defPiece('house_ped', { cells: 1, open: 'door', door: [0.3, 1.2], leaf: true, h: 2.4,
  leafLook: (c) => { const o = c.opt || {}, y0 = o.house ? 0 : -(c.bp?.base ?? 0.15); return { look: 'gped', y0, h: Math.round((2.1 - y0) * 20) / 20, frame: false, ci: gateCi(o.col || (o.kind === 'forged' ? lin(0x2a2a2c) : o.kind === 'timber' ? lin(0x644131) : lin(0x7fb2c9))) }; } }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, S = c.style, base = c.bp?.base ?? 0.15;
  const h = o.house ? c.h : (o.h ?? S.yardH ?? 2.4);
  const y0 = o.house ? 0 : -base - 0.15, gy0 = o.house ? 0 : -base;
  const col = o.col || (o.kind === 'forged' ? lin(0x2a2a2c) : o.kind === 'timber' ? lin(0x644131) : lin(0x7fb2c9));
  const mat = o.kind === 'timber' ? 'house_wood' : 'metal_paint';
  if (o.house) drawWallSlab(g, lod, c, [[0.3, 1.2, 0, 2.1]]);
  else {
    drawWallSlab(g, lod, c, [[0.3, 1.2, gy0 + 0.02, 2.1]], { y0, y1: h, noPlinth: true });   // the sill 2 cm proud of the ground (gatePiers)
  }
  if (!c.noLeaf) g.box(mat, 0.3, gy0, -0.02, 1.2, 2.1, 0.02, { only: 'Zz', color: col });
  if (!lod) {
    g.box('frame', 0.25, gy0, -0.06, 0.31, 2.15, WT / 2 + 0.04, { color: lin(0xe9e6da) });
    g.box('frame', 1.19, gy0, -0.06, 1.25, 2.15, WT / 2 + 0.04, { color: lin(0xe9e6da) });
    g.box('frame', 0.25, 2.1, -0.06, 1.25, 2.16, WT / 2 + 0.04, { color: lin(0xe9e6da) });
  }
});

function gatePiers(g, lod, c, wSpan, u0, u1, oh) {
  const o = c.opt || {}, S = c.style, base = c.bp?.base ?? 0.15;
  const h = o.house ? c.h : Math.max(o.h ?? S.yardH ?? 2.4, oh + 0.2);
  const y0 = -base - 0.2, gy0 = -base;
  // the opening's sill stands 2 cm proud of the yard's ground: at ground height exactly it flickered with the terrain
  drawWallSlab(g, lod, c, [[u0, u1, gy0 + 0.02, oh]], { x0: 0, x1: wSpan, y0, y1: h, noPlinth: !o.house });
}

defPiece('house_gate_metal', { cells: 2, open: 'door', door: [0.25, 2.75], leaf: true, h: 2.4, doorSpan: SPAN.metal,
  leafLook: gateLeaf('gmetal', (o) => gateOh.metal(o) - (o.transom ? 0.38 : 0), (o) => ({ lookB: o.wicket ? 'gwicket' : 'gmetal' })) }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (c.cells || 2) * CELL, [u0, u1] = SPAN.metal(o, c.cells || 2), w = u1 - u0;
  const oh = gateOh.metal(o);
  const base = c.bp?.base ?? 0.15, gy0 = -base;
  const col = o.col || lin(0x7fb2c9);
  gatePiers(g, lod, c, W, u0, u1, oh);
  const tr = o.transom ? 0.38 : 0, fc = col.map((v) => v * 0.7);
  if (c.noLeaf) { if (!lod && tr) drawFlatGrille(g, u0, u1, oh - tr, oh, 0.01, 'bars', fc); return; }   // the leaves are doors.js instances
  g.box('metal_paint', u0, gy0, -0.02, u1, oh - tr, 0.02, { only: 'Zz', color: col });
  if (lod >= 1) return;
  g.box('metal_paint', u0, gy0, -0.03, u1, gy0 + 0.05, 0.03, { color: fc });
  g.box('metal_paint', u0, oh - tr - 0.05, -0.03, u1, oh - tr, 0.03, { color: fc });
  g.box('metal_paint', (u0 + u1) / 2 - 0.02, gy0, -0.03, (u0 + u1) / 2 + 0.02, oh - tr, 0.03, { color: fc });
  if (tr) drawFlatGrille(g, u0, u1, oh - tr, oh, 0.01, 'bars', fc);
  if (o.wicket) {
    const wx0 = u1 - 0.85, wx1 = u1 - 0.1;
    g.box('metal_paint', wx0, gy0 + 0.08, 0.022, wx1, 1.75, 0.03, { only: 'Z', color: fc });
  }
  if (o.rhomb) {
    for (const cx of [u0 + w * 0.25, u0 + w * 0.75]) {
      const cy = (gy0 + oh - tr) * 0.55;
      g.quad('metal_paint', [cx, cy - 0.25, 0.025], [cx + 0.2, cy, 0.025], [cx, cy + 0.25, 0.025], [cx - 0.2, cy, 0.025], { color: fc });
    }
  }
});

defPiece('house_gate_wood', { cells: 2, open: 'door', door: [0.2, 2.8], leaf: true, h: 2.5, doorSpan: SPAN.wood,
  leafLook: gateLeaf('gwood', gateOh.wood, (o) => ({ z: -woodRecess(o) })) }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (c.cells || 2) * CELL, [u0, u1] = SPAN.wood(o, c.cells || 2);
  const oh = gateOh.wood(o);
  const base = c.bp?.base ?? 0.15, gy0 = -base;
  const col = o.col || lin(0x644131), rec = woodRecess(o);
  gatePiers(g, lod, c, W, u0, u1, oh);
  const rz = -rec;
  if (!c.noLeaf) g.box('house_wood', u0, gy0, rz - 0.03, u1, oh, rz + 0.03, { only: 'Zz', color: col });
  if (lod >= 1) return;
  const S = c.style;
  g.box(S.trim, u0 - 0.16, gy0, WT / 2, u0, oh + 0.15, WT / 2 + 0.2, { skip: 'z', color: S.trimTint });
  g.box(S.trim, u1, gy0, WT / 2, u1 + 0.16, oh + 0.15, WT / 2 + 0.2, { skip: 'z', color: S.trimTint });
  g.box(S.trim, u0 - 0.16, oh, WT / 2, u1 + 0.16, oh + 0.22, WT / 2 + 0.22, { skip: 'z', color: S.trimTint });
  if (rec > 0.05) {
    g.quad(S.ext, [u0, gy0, rz], [u0, gy0, WT / 2], [u0, oh, WT / 2], [u0, oh, rz], { color: S.extTint, double: true });
    g.quad(S.ext, [u1, gy0, WT / 2], [u1, gy0, rz], [u1, oh, rz], [u1, oh, WT / 2], { color: S.extTint, double: true });
    g.quad(S.ext, [u0, oh, rz], [u1, oh, rz], [u1, oh, WT / 2], [u0, oh, WT / 2], { color: S.extTint, double: true });
  }
  if (c.noLeaf) return;
  const mid = (u0 + u1) / 2;
  for (const [a, b] of [[u0 + 0.12, mid - 0.06], [mid + 0.06, u1 - 0.12]]) {
    g.box('house_wood', a, gy0 + 0.2, rz + 0.03, b, oh - 0.35, rz + 0.06, { skip: 'z', color: col.map((v) => v * 1.15) });
  }
  g.box('house_wood', mid - 0.12, oh * 0.48, rz + 0.03, mid + 0.12, oh * 0.62, rz + 0.07, { skip: 'z', color: col.map((v) => v * 0.85) });
});

defPiece('house_gate_forged', { cells: 3, open: 'door', door: [0.3, 4.2], leaf: true, h: 2.8, doorSpan: SPAN.forged,
  leafLook: gateLeaf('gforged', (o) => gateOh.forged(o) - 0.35) }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (c.cells || 3) * CELL, [u0, u1] = SPAN.forged(o, c.cells || 3), w = u1 - u0;
  const oh = gateOh.forged(o);
  const base = c.bp?.base ?? 0.15, gy0 = -base;
  const col = o.col || lin(0x222326);
  gatePiers(g, lod, c, W, u0, u1, oh);
  if (!c.noLeaf) g.box('metal_paint', u0, gy0, -0.02, u1, oh - 0.35, 0.02, { only: 'Zz', color: col });
  if (lod >= 1) return;
  drawFlatGrille(g, u0, u1, oh - 0.35, oh, 0.01, 'bars', col);
  const panels = w > 3.5 ? 4 : 2;
  const pw = w / panels;
  for (let i = 0; i < (c.noLeaf ? 0 : panels); i++) {
    const px0 = u0 + i * pw + 0.08, px1 = u0 + (i + 1) * pw - 0.08;
    g.box('metal_paint', px0, gy0 + 0.15, 0.02, px1, oh - 0.5, 0.04, { skip: 'z', color: col.map((v) => v * 1.25) });
    if (o.gold !== false) g.box('gold', (px0 + px1) / 2 - 0.12, oh * 0.45, 0.04, (px0 + px1) / 2 + 0.12, oh * 0.62, 0.055, { only: 'Z' });
  }
  if (o.lion && !c.noLeaf) {
    const mid = (u0 + u1) / 2;
    for (const lx of [mid - 0.22, mid + 0.22]) g.cyl('gold', lx, 0.06, 1.35, 1.38, 0.08, 0.08, { seg: 6 });
  }
  if (o.lanterns) {
    for (const lx of [u0 - 0.12, u1 + 0.12]) {
      g.box('metal_dark', lx - 0.06, oh - 0.2, WT / 2, lx + 0.06, oh + 0.05, WT / 2 + 0.14);
      g.box('lamp_lens', lx - 0.04, oh - 0.16, WT / 2 + 0.02, lx + 0.04, oh, WT / 2 + 0.13);
    }
  }
});

defPiece('house_gate_sheet', { cells: 2, open: 'door', door: [0.3, 2.7], leaf: true, h: 2.0, doorSpan: SPAN.sheet,
  leafLook: gateLeaf('gsheet', gateOh.sheet) }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, [u0, u1] = SPAN.sheet(o, c.cells || 2);
  const oh = gateOh.sheet(o);
  const col = o.col || lin(0x3f6f9a);
  const base = c.bp?.base ?? 0.15;
  if (!c.noLeaf) g.box('house_sheet', u0, -base, -0.02, u1, oh, 0.02, { only: 'Zz', color: col });
  if (!lod) {
    g.box('metal_paint', u0 - 0.04, -base, -0.04, u0, oh + 0.05, 0.04, { color: lin(0x4a4d50) });
    g.box('metal_paint', u1, -base, -0.04, u1 + 0.04, oh + 0.05, 0.04, { color: lin(0x4a4d50) });
  }
});

defPiece('house_gate_plank', { cells: 2, open: 'door', door: [0.3, 2.7], leaf: true, h: 2.1, doorSpan: SPAN.plank,
  leafLook: gateLeaf('gplank', gateOh.plank) }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (c.cells || 2) * CELL, [u0, u1] = SPAN.plank(o, c.cells || 2);
  const oh = gateOh.plank(o);
  const base = c.bp?.base ?? 0.15, gy0 = -base;
  const col = o.col || lin(0x7fb2c9);
  gatePiers(g, lod, c, W, u0, u1, oh);
  if (c.noLeaf) return;
  g.box('house_planks', u0, gy0, -0.02, u1, oh, 0.02, { only: 'Zz', color: col });
  if (!lod) {
    g.box('house_planks', u0 + 0.05, gy0 + 0.35, 0.02, u1 - 0.05, gy0 + 0.45, 0.045, { only: 'Z', color: col.map((v) => v * 0.85) });
    g.box('house_planks', u0 + 0.05, oh - 0.45, 0.02, u1 - 0.05, oh - 0.35, 0.045, { only: 'Z', color: col.map((v) => v * 0.85) });
  }
});

defPiece('house_garage', { cells: 2, open: 'door', door: [0.3, 2.7], leaf: true, h: 3.0 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (c.cells || 2) * CELL, w = 2.5, oh = o.kind === 'roller' ? 2.5 : 2.15;
  const u0 = (W - w) / 2, u1 = u0 + w, base = c.bp?.base ?? 0.15, gy0 = -base;
  const col = o.col || (o.rust ? lin(0x9a8272) : lin(0xdcdad2));
  drawWallSlab(g, lod, c, [[u0, u1, gy0, oh]], { x0: 0, x1: W, y0: gy0 });
  g.box('metal_paint', u0, gy0, -0.02, u1, oh, 0.02, { only: 'Zz', color: col });
  if (!lod) {
    if (o.kind === 'roller') g.box('metal_paint', u0 - 0.05, oh, WT / 2, u1 + 0.05, oh + 0.25, WT / 2 + 0.22, { color: col.map((v) => v * 0.8) });
    else g.box('metal_paint', (u0 + u1) / 2 - 0.02, gy0, 0.02, (u0 + u1) / 2 + 0.02, oh, 0.04, { only: 'Z', color: col.map((v) => v * 0.7) });
  }
});

defPiece('house_shop', { cells: 2, open: 'door', door: [0.25, 1.15], leaf: true, h: 3.0 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (c.cells || 2) * CELL;
  drawWallSlab(g, lod, c, [[0.25, 1.15, 0, 2.1], [1.35, W - 0.25, 0.65, 2.1]], { x0: 0, x1: W });
  g.box('glass', 0.25, 0, -0.02, 1.15, 2.1, 0.02, { only: 'Zz', fit: true });
  g.box('glass_curtain', 1.35, 0.65, -0.02, W - 0.25, 2.1, 0.02, { only: 'Zz', fit: true });
  const fc = o.fasciaCol || lin(0x1f2226);
  g.box('metal_paint', 0, 2.25, WT / 2, W, 2.95, WT / 2 + 0.14, { color: fc });
  if (o.sign != null) {
    const [u0, v0, u1, v1] = signUV(o.sign);
    g.quad('sign', [0.35, 2.32, WT / 2 + 0.145], [W - 0.35, 2.32, WT / 2 + 0.145], [W - 0.35, 2.88, WT / 2 + 0.145], [0.35, 2.88, WT / 2 + 0.145], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
  }
  if (!lod) {
    g.quad('cloth', [0.15, 2.05, WT / 2 + 0.95], [W - 0.15, 2.05, WT / 2 + 0.95], [W - 0.15, 2.25, WT / 2], [0.15, 2.25, WT / 2], { color: o.awningCol || lin(0x2f6257), double: true });
  }
});

defPiece('house_fencegate', { cells: 2, blocks: false, open: 'door', door: [0.2, 2.8], leaf: true, h: 1.1, doorSpan: (o, n) => [0.1, n * CELL - 0.1],
  leafLook: (c) => ({ look: 'gfence', h: c.opt?.h ?? 1.05, double: true, frame: false, ci: gateCi(c.opt?.col || lin(0x2a2a2c)) }) }, (g, lod, c) => {
  latch(c);
  if (c.noLeaf) return;                                   // two railing leaves (doors.js 'gfence')
  const W = (c.cells || 2) * CELL, h = c.opt?.h ?? 1.05, fc = c.opt?.col || lin(0x1f2022);
  if (lod >= 1) {
    g.quad('metal_paint', [0.1, 0.1, 0], [W - 0.1, 0.1, 0], [W - 0.1, h, 0], [0.1, h, 0], { color: fc, double: true });
    return;
  }
  g.quad('metal_paint', [0.1, h - 0.04, 0], [W - 0.1, h - 0.04, 0], [W - 0.1, h, 0], [0.1, h, 0], { color: fc, double: true });
  g.quad('metal_paint', [0.1, 0.18, 0], [W - 0.1, 0.18, 0], [W - 0.1, 0.22, 0], [0.1, 0.22, 0], { color: fc, double: true });
  for (let x = 0.2; x < W - 0.15; x += 0.16) {
    g.quad('metal_paint', [x - 0.01, 0.18, 0], [x + 0.01, 0.18, 0], [x + 0.01, h, 0], [x - 0.01, h, 0], { color: fc, double: true });
  }
});

// 6.2 Attachments
defPiece('house_ac', { type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  latch(c);
  const y = c.opt?.y ?? 1.9;
  g.box('ac_unit', 0.3, y, WT / 2 + 0.04, 1.1, y + 0.55, WT / 2 + 0.34, { fit: true, color: lin(0xe8e2d2) });
  g.box('metal_dark', 0.38, y - 0.04, WT / 2, 0.42, y, WT / 2 + 0.34);
  g.box('metal_dark', 0.98, y - 0.04, WT / 2, 1.02, y, WT / 2 + 0.34);
});

defPiece('house_gas', { type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  latch(c);
  const o = c.opt || {}, base = c.bp?.base ?? 0.15;
  const y = (o.y ?? 2.3) - base, yPrev = (o.yPrev ?? o.y ?? 2.3) - base;
  const z = WT / 2 + (o.z ?? 0.14), zPrev = WT / 2 + (o.zPrev ?? o.z ?? 0.14);
  const col = o.col || lin(0xd6b02a);
  const seg = 6, r = 0.045;
  g.bar('metal_paint', [0, y, z], [CELL, y, z], r, r, { seg, color: col });
  if (Math.abs(y - yPrev) > 0.02) g.bar('metal_paint', [0, yPrev, zPrev], [0, y, zPrev], r, r, { seg, color: col });
  if (Math.abs(z - zPrev) > 0.02) g.bar('metal_paint', [0, y, zPrev], [0, y, z], r, r, { seg, color: col });
  if (o.post) g.cyl('metal_paint', 0.75, z, -base, y, 0.03, 0.03, { seg: 5, color: o.postCol || lin(0x8a3a2a) });
});

defPiece('house_gas_portal', { type: 'att', lods: 2 }, (g, lod, c) => {
  if (lod >= 1) return;
  latch(c);
  const o = c.opt || {}, base = c.bp?.base ?? 0.15;
  const n = o.cells || 2, W = n * CELL;
  const yL = (o.yL ?? 2.3) - base, yR = (o.yR ?? 2.3) - base, top = (o.top ?? 3.5) - base;
  const z = WT / 2 + (o.z ?? 0.14), col = o.col || lin(0xd6b02a), seg = 6, r = 0.045;
  g.bar('metal_paint', [0, yL, z], [0, top, z], r, r, { seg, color: col });
  g.bar('metal_paint', [W, yR, z], [W, top, z], r, r, { seg, color: col });
  g.bar('metal_paint', [0, top, z], [W, top, z], r, r, { seg, color: col });
});

defPiece('house_meter', { type: 'att', lods: 1 }, (g, lod, c) => {
  if (lod) return;
  latch(c);
  const o = c.opt || {}, base = c.bp?.base ?? 0.15;
  const x = o.x ?? 0.75, y = 1.4 - base, py = (o.pipeY ?? 2.3) - base, z = WT / 2;
  g.box('metal_paint', x - 0.22, y, z, x + 0.22, y + 0.55, z + 0.18, { skip: 'z', color: lin(0xe2dfd6) });
  g.box('glass', x - 0.08, y + 0.28, z + 0.18, x + 0.08, y + 0.42, z + 0.19, { only: 'Z' });
  g.cyl('metal_paint', x, z + 0.1, y + 0.55, py, 0.015, 0.015, { seg: 5, color: lin(0x7a4030) });
});

const SEG7 = [
  [0, 1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 1, 1, 0], [1, 0, 1, 1, 0, 1, 1], [1, 0, 0, 1, 1, 1, 1], [1, 1, 0, 0, 1, 1, 0],
  [1, 1, 0, 1, 1, 0, 1], [1, 1, 1, 1, 1, 0, 1], [0, 0, 0, 1, 1, 1, 0], [1, 1, 1, 1, 1, 1, 1], [1, 1, 0, 1, 1, 1, 1],
];
defPiece('house_plate', { type: 'att', lods: 1 }, (g, lod, c) => {
  if (lod) return;
  latch(c);
  const o = c.opt || {}, base = c.bp?.base ?? 0.15;
  const x = o.x ?? 0.4, y = (o.y ?? 2.0) - base, z = WT / 2 + 0.01;
  g.box('metal_paint', x - 0.125, y - 0.075, z, x + 0.125, y + 0.075, z + 0.015, { only: 'Z', color: lin(0x1f4f8f) });
  const str = String(o.n ?? 14);
  const dw = 0.055, dh = 0.09, gap = 0.015, tot = str.length * dw + (str.length - 1) * gap;
  let sx = x - tot / 2;
  for (const ch of str) {
    const d = Number(ch) || 0, m = SEG7[d];
    const q = (x0, y0, x1, y1) => g.quad('metal_paint', [x0, y0, z + 0.018], [x1, y0, z + 0.018], [x1, y1, z + 0.018], [x0, y1, z + 0.018], { color: [0.95, 0.95, 0.95] });
    const t = 0.009;
    if (m[0]) q(sx, y - t / 2, sx + dw, y + t / 2);
    if (m[1]) q(sx, y, sx + t, y + dh / 2);
    if (m[2]) q(sx, y - dh / 2, sx + t, y);
    if (m[3]) q(sx, y + dh / 2 - t, sx + dw, y + dh / 2);
    if (m[4]) q(sx + dw - t, y - dh / 2, sx + dw, y);
    if (m[5]) q(sx + dw - t, y, sx + dw, y + dh / 2);
    if (m[6]) q(sx, y - dh / 2, sx + dw, y - dh / 2 + t);
    sx += dw + gap;
  }
});

defPiece('house_canopy', { type: 'att', lods: 2 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (o.cells || 2) * CELL, d = o.d ?? 0.6, y = o.y ?? 2.3;
  const mat = o.mat || 'house_sheet', tint = o.tint || lin(0x2f6257);
  g.quad(mat, [-0.15, y - 0.12, WT / 2 + d], [W + 0.15, y - 0.12, WT / 2 + d], [W + 0.15, y + 0.08, WT / 2], [-0.15, y + 0.08, WT / 2], { color: tint, double: true });
  if (!lod) {
    for (const bx of [0.1, W - 0.1]) g.bar('metal_paint', [bx, y - 0.4, WT / 2], [bx, y - 0.1, WT / 2 + d * 0.8], 0.018, 0.018, { seg: 4, color: lin(0x2a2a2c) });
    if (o.kind === 'fret') g.box('metal_paint', -0.15, y - 0.22, WT / 2 + d - 0.02, W + 0.15, y - 0.12, WT / 2 + d, { only: 'Zz', color: tint });
  }
});

defPiece('house_gatehouse', { type: 'att', lods: 2 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, W = (o.cells || 2) * CELL, y0 = o.y0 ?? 2.5, top = y0 + 1.1;
  const mat = o.mat || 'house_mtile', tint = o.tint || lin(0x7a2f33);
  const z0 = -0.3, z1 = WT / 2 + 0.55;
  g.quad(mat, [-0.2, y0, z1], [W / 2, top, z1], [W / 2, top, z0], [-0.2, y0, z0], { color: tint, double: true });
  g.quad(mat, [W / 2, top, z1], [W + 0.2, y0, z1], [W + 0.2, y0, z0], [W / 2, top, z0], { color: tint, double: true });
  if (!lod) g.tri(c.style.ext, [-0.15, y0, z1 - 0.02], [W + 0.15, y0, z1 - 0.02], [W / 2, top - 0.04, z1 - 0.02], { color: c.style.extTint, double: true });
});

defPiece('house_ayvon', { type: 'att', lods: 2 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, d = o.d ?? 2.25, y = o.y ?? 2.7, z = WT / 2;
  const mat = o.mat || 'house_sheet', tint = o.tint || lin(0x8c979d);
  // Lean-to roof from wall top to beam
  g.quad(mat, [0, y - 0.25, z + d + 0.25], [CELL, y - 0.25, z + d + 0.25], [CELL, c.h, z], [0, c.h, z], { color: tint, double: true });
  if (lod >= 1) return;
  // Plank ceiling + beam + posts
  g.quad('house_planks', [0, y - 0.28, z + d], [CELL, y - 0.28, z + d], [CELL, y - 0.02, z], [0, y - 0.02, z], { color: lin(0xc8b48c), double: true });
  g.box('house_wood', 0, y - 0.38, z + d - 0.14, CELL, y - 0.22, z + d, { color: lin(0x644131) });
  if (o.deck) g.box('house_conc', 0, -(c.bp?.base ?? 0.2) + 0.06, z, CELL, 0, z + d, { skip: 'xXy', color: lin(0xa29d94) });
  for (const px of [o.post0 ? 0.07 : -1, o.post1 ? CELL - 0.07 : -1]) {
    if (px < 0) continue;
    g.box('house_wood', px - 0.07, 0, z + d - 0.14, px + 0.07, y - 0.38, z + d, { skip: 'y', color: lin(0x644131) });
    g.box('house_wood', px - 0.11, y - 0.5, z + d - 0.18, px + 0.11, y - 0.38, z + d + 0.04, { skip: 'y', color: lin(0x523426) });
  }
});

defPiece('house_overhang', { type: 'att', lods: 2 }, (g, lod, c) => {
  latch(c);
  const o = c.opt || {}, d = o.d ?? 0.7, S = c.style, z = WT / 2;
  g.box(S.ext, 0, 0, z + d - 0.01, CELL, c.h, z + d, { only: 'Z', color: S.extTint });
  g.quad('house_planks', [0, 0, z], [CELL, 0, z], [CELL, 0, z + d], [0, 0, z + d], { color: lin(0x8a6e4e), double: true });
  if (o.endL) g.box(S.ext, 0, 0, z, 0.02, c.h, z + d, { only: 'x', color: S.extTint });
  if (o.endR) g.box(S.ext, CELL - 0.02, 0, z, CELL, c.h, z + d, { only: 'X', color: S.extTint });
  if (lod >= 1) return;
  for (const bx of [0.25, 0.75, 1.25]) g.bar('house_wood', [bx, -0.06, z], [bx, -0.06, z + d + 0.12], 0.065, 0.065, { seg: 6, color: lin(0x644131) });
  if (o.win) {
    g.box('house_planks', 0.45, 0.9, z + d, 1.05, 1.9, z + d + 0.04, { only: 'Z', color: lin(0x5c4028) });
  }
});

defPiece('house_balc', { type: 'att', lods: 2 }, (g, lod, c) => {
  latch(c);
  const z = WT / 2, d = 1.0, col = lin(0x1f2022);
  g.box('house_conc', 0, -0.14, z, CELL, 0, z + d, { skip: 'z', color: lin(0xc8c4bc) });
  if (lod >= 1) {
    g.quad('metal_paint', [0, 0, z + d], [CELL, 0, z + d], [CELL, 1.0, z + d], [0, 1.0, z + d], { color: col, double: true });
    return;
  }
  g.quad('metal_paint', [0, 0.96, z + d], [CELL, 0.96, z + d], [CELL, 1.0, z + d], [0, 1.0, z + d], { color: col, double: true });
  for (let x = 0.08; x < CELL; x += 0.14) g.quad('metal_paint', [x - 0.01, 0, z + d], [x + 0.01, 0, z + d], [x + 0.01, 1.0, z + d], [x - 0.01, 1.0, z + d], { color: col, double: true });
});

defPiece('house_pilaster', { type: 'att', lods: 1 }, (g, lod, c) => {
  if (lod) return;
  latch(c);
  const S = c.style, z = WT / 2;
  g.box(S.trim, -0.11, 0, z, 0.11, c.h, z + 0.07, { skip: 'z', color: S.trimTint });
  g.box(S.trim, -0.15, c.h - 0.16, z, 0.15, c.h, z + 0.11, { skip: 'z', color: S.trimTint });
});

defPiece('house_portico', { type: 'att', lods: 2 }, (g, lod, c) => {
  latch(c);
  const z = WT / 2, S = c.style;
  g.box(S.trim, -0.1, 2.35, z, CELL + 0.1, 2.55, z + 0.9, { color: S.trimTint });
  if (!lod) {
    for (const x of [0.05, CELL - 0.05]) g.box(S.trim, x - 0.06, 1.85, z, x + 0.06, 2.35, z + 0.55, { color: S.trimTint });
  }
});

defPiece('house_bvent', { type: 'att', lods: 1 }, (g, lod, c) => {
  if (lod) return;
  latch(c);
  const z = WT / 2 + 0.03;
  g.box('metal_dark', 0.5, 0.25, z, 1.0, 0.5, z + 0.02, { only: 'Z' });
  drawFlatGrille(g, 0.5, 1.0, 0.25, 0.5, z + 0.025, 'bars', lin(0x1f2022));
});

// ------------------------------------------------------------------------------------------------ palettes & helpers
const GATE_COLS = {
  pblue: 0x7fb2c9, turq: 0x3fa9a5, blue: 0x2c739c, white: 0xe8e6e0,
  grey: 0x6f7478, black: 0x2a2a2c, wood: 0x644131, dwood: 0x3f312a,
  mustard: 0xc79a2a, pgreen: 0x9fbf9a, cream: 0xcdbb95,
};

function pickWeighted(R, pairs) {
  let tot = 0;
  for (const p of pairs) tot += p[1];
  let r = R() * tot;
  for (let i = 0; i < pairs.length - 1; i++) {
    r -= pairs[i][1];
    if (r <= 0) return pairs[i][0];
  }
  return pairs[pairs.length - 1][0];
}

function pickRoofMatTint(R, mt) {
  const matChoice = pickWeighted(R,
    mt === 'old' ? [['slate', 70], ['galv', 14], ['red', 11], ['brown', 4], ['teal', 2]] :
    mt === 'grid' ? [['slate', 30], ['galv', 45], ['red', 15], ['brown', 5], ['teal', 5], ['dark', 3]] :
    mt === 'fringe' ? [['slate', 25], ['galv', 35], ['red', 12], ['dark', 15], ['teal', 8], ['blue', 5]] :
    [['slate', 10], ['white', 15], ['red', 15], ['dark', 35], ['brown', 10], ['teal', 5]]
  );
  const isW = mt === 'rebuilt';
  const mat = matChoice === 'slate' ? 'house_slate' : (isW ? 'house_mtile' : 'house_sheet');
  const hexMap = {
    slate: [0xa89c86, 0x958b78, 0xb8ae98],
    galv: [0x8c979d, 0x9aa4aa],
    white: [0xf0efea],
    red: [0x9a4a38, 0xb07a62, 0x7a3a30],
    dark: [0x55595a],
    brown: [0x6b4a3c],
    teal: [0x3f6a60],
    blue: [0x5a7480],
  };
  return { mat, tint: lin(R.pick(hexMap[matChoice])) };
}

function pickStyle(R, mt, arch) {
  if (arch === 'O1') {
    const c = R.pick(['white', 'white', 'pink', 'clay']);
    if (c === 'clay') return 'house_clay_' + R.pick(['buff', 'light']);
    return `house_lime_${c}${R.chance(0.5) ? '_grey' : ''}`;
  }
  if (arch === 'O6') return R.chance(0.6) ? 'house_sheet_' + R.pick(['blue', 'grey']) : 'house_clay_buff';
  if (arch === 'G5') return 'house_cement_' + R.pick(['grey', 'light']);
  if (arch === 'G6') return R.chance(0.5) ? 'house_block' : 'house_render_' + R.pick(['cream', 'white']) + '_none';
  if (arch === 'G7') return R.chance(0.7) ? 'house_brickblock' : 'house_block';
  if (arch === 'W1') return `house_brick_${R.pick(['yellow', 'cream', 'red'])}_${R.pick(['red', 'black'])}`;
  if (arch === 'W2') return 'house_classic_' + R.pick(['white', 'cream']);
  if (arch === 'W3') return 'house_rustic_' + R.pick(['cream', 'white']);
  if (arch === 'W4') return R.chance(0.6) ? 'house_render_cream_none' : 'house_brick_red_black';
  if (arch === 'W5') return 'house_brick_cream_red';

  if (mt === 'old') {
    const f = pickWeighted(R, [['render', 44], ['cement', 18], ['lime', 13], ['clay', 10], ['brick', 5]]);
    if (f === 'lime') return `house_lime_${R.pick(['white', 'pink'])}${R.chance(0.5) ? '_grey' : ''}`;
    if (f === 'clay') return 'house_clay_' + R.pick(['buff', 'light', 'dark']);
    if (f === 'cement') return 'house_cement_' + R.pick(['grey', 'light']);
    if (f === 'brick') return 'house_brickraw';
    const rc = R.pick(['cream', 'white', 'salmon', 'blue', 'ochre', 'terra', 'lilac']);
    const rp = R.chance(0.55) ? R.pick(['maroon', 'pblue', 'gblue', 'tile']) : 'none';
    return `house_render_${rc}_${rp}`;
  }
  if (mt === 'fringe') {
    const f = pickWeighted(R, [['block', 35], ['cement', 30], ['render', 30], ['raw', 5]]);
    if (f === 'block') return 'house_block';
    if (f === 'raw') return 'house_brickraw';
    if (f === 'cement') return 'house_cement_' + R.pick(['grey', 'light']);
    return `house_render_${R.pick(['cream', 'white', 'yellow', 'ochre'])}_none`;
  }
  // grid
  const f = pickWeighted(R, [['render', 47], ['cement', 25], ['by', 12], ['br', 6], ['block', 8]]);
  if (f === 'block') return 'house_block';
  if (f === 'cement') return 'house_cement_' + R.pick(['grey', 'light']);
  if (f === 'by') return 'house_brick_yellow_red';
  if (f === 'br') return 'house_brick_red_black';
  const rc = R.pick(['cream', 'yellow', 'white', 'blue', 'ochre', 'salmon']);
  const rp = R.chance(0.55) ? R.pick(['maroon', 'pblue', 'gblue', 'tile']) : 'none';
  return `house_render_${rc}_${rp}`;
}

function pickGate(R, mt, arch, narrow) {
  if (narrow || arch === 'O5') {
    return { kind: 'ped', n: 1, w: 0.9, h: 2.05, col: lin(R.pick([GATE_COLS.pblue, GATE_COLS.white, GATE_COLS.black, GATE_COLS.wood])), canopy: null };
  }
  if (arch === 'O6') {
    return { kind: 'sheet', n: 2, w: 2.5, h: 2.0, col: lin(R.pick([0x3f6f9a, 0x8a8f92])), canopy: null };
  }
  if (arch === 'G7') {
    return { kind: 'sheet', n: 2, w: 2.2, h: 2.0, col: lin(0x3f6f9a), canopy: null };
  }
  if (arch === 'W3') {
    return { kind: 'forged', n: 3, w: 3.4, h: 3.0, col: lin(0x222326), lion: true, lanterns: true, canopy: null, wicket: 3 };
  }
  if (arch === 'G5') {
    return { kind: 'forged', n: 3, w: 4.1, h: 2.6, col: lin(0x2a2a2c), lion: false, lanterns: false, canopy: null, wicket: 3 };
  }
  if (arch === 'W1' || arch === 'W2' || arch === 'W4') {
    const k = R.chance(0.5) ? 'forged' : R.chance(0.6) ? 'metal' : 'wood';
    return {
      kind: k, n: k === 'forged' ? 3 : 2, w: k === 'forged' ? 3.4 : 2.6, h: 2.65,
      col: lin(k === 'wood' ? GATE_COLS.wood : GATE_COLS.black), house: true, canopy: null,
    };
  }
  if (arch === 'W5') {
    return { kind: 'wood', n: 2, w: 2.8, h: 2.4, col: lin(GATE_COLS.wood), canopy: null };
  }
  if (arch === 'O4') {
    return { kind: 'metal', n: 2, w: 2.4, h: 2.4, col: lin(GATE_COLS.black), house: true, canopy: null, wicket: 2 };
  }

  let kind;
  if (mt === 'old') kind = pickWeighted(R, [['metal', 46], ['wood', 13], ['plank', 8], ['forged', 8], ['sheet', 4], ['ped', 21]]);
  else if (mt === 'rebuilt') kind = pickWeighted(R, [['forged', 50], ['metal', 33], ['wood', 17]]);
  else kind = pickWeighted(R, [['metal', 36], ['wood', 36], ['forged', 9], ['plank', 5], ['metal', 14]]);

  const n = kind === 'ped' ? 1 : kind === 'forged' ? 3 : 2;
  const col = lin(
    kind === 'wood' ? R.pick([GATE_COLS.wood, GATE_COLS.dwood]) :
    kind === 'forged' ? R.pick([GATE_COLS.black, GATE_COLS.dwood]) :
    kind === 'plank' ? R.pick([GATE_COLS.pblue, GATE_COLS.pgreen, GATE_COLS.cream]) :
    R.pick([GATE_COLS.pblue, GATE_COLS.turq, GATE_COLS.white, GATE_COLS.grey, GATE_COLS.black, GATE_COLS.cream, GATE_COLS.blue, GATE_COLS.mustard])
  );
  const canopy = kind === 'ped' || kind === 'sheet' ? null :
    arch === 'G2' && R.chance(0.1) ? 'gatehouse' :
    R.chance(mt === 'old' ? 0.45 : 0.15) ? (mt === 'old' && R.chance(0.4) ? 'fret' : 'mono') : null;
  return {
    kind, n, w: n === 1 ? 0.9 : n === 3 ? 3.8 : R.range(2.2, 2.7), h: n === 1 ? 2.05 : R.range(2.1, 2.5),
    col, canopy, transom: R.chance(0.45), rhomb: R.chance(0.25), recess: kind === 'wood' && R.chance(0.5) ? 0.45 : 0,
  };
}

// ------------------------------------------------------------------------------------------------ planPlot(p)
export function planPlot(p = {}) {
  const seed = (p.seed ?? 1) >>> 0;
  const R = RNG(seed);
  const arch = ARCHETYPES.includes(p.arch) ? p.arch : 'G1';
  const W = clamp(p.W ?? 14, 6, 25);
  const D = clamp(p.D ?? 26, 10, 50);
  const nx = clamp(Math.round(W / CELL), 4, 17);
  const nz = clamp(Math.round(D / CELL), 7, 33);

  let mt = p.mt;
  if (!mt) {
    if (arch[0] === 'O') mt = 'old';
    else if (arch === 'G6' || arch === 'G7') mt = 'fringe';
    else if (arch[0] === 'W') mt = 'rebuilt';
    else mt = R.chance(0.25) ? 'fringe' : 'grid';
  }

  const flip = R.chance(0.5);
  let left = !!p.left, right = !!p.right;
  const rear = !!p.rear;
  if (flip) { const t = left; left = right; right = t; }
  const narrow = !!p.narrow;
  const gas = p.gas ?? 1;
  const verge = p.verge ?? 0;

  const mainStyle = pickStyle(R, mt, arch);
  const base = arch === 'W1' || arch === 'W2' ? R.range(0.55, 0.85) : mt === 'old' ? R.range(0.2, 0.35) : R.range(0.3, 0.48);
  const yardY = R.range(0.06, 0.12);
  const gate = pickGate(R, mt, arch, narrow);
  if (gate.n >= nx - 1 && gate.n > 1) gate.n = Math.max(1, Math.min(2, nx - 2));
  const gw = gate.n;

  const bodies = [];
  const occ = new Uint8Array(nx * nz);
  const B = (i0, j0, i1, j1, opts = {}) => {
    i0 = clamp(Math.round(i0), 0, nx); i1 = clamp(Math.round(i1), 0, nx);
    j0 = clamp(Math.round(j0), 0, nz); j1 = clamp(Math.round(j1), 0, nz);
    if (i1 - i0 < 1 || j1 - j0 < 1) return null;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (occ[i + j * nx]) return null;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) occ[i + j * nx] = 1;
    const lv = opts.lv ?? 1;
    const rObj = pickRoofMatTint(R, mt);
    const body = {
      r: [i0, j0, i1, j1],
      lv,
      role: opts.role || 'main',
      style: opts.style || mainStyle,
      roof: {
        t: opts.roofT || 'gable',
        dir: opts.dir || '+z',
        mat: opts.roofMat || rObj.mat,
        tint: opts.roofTint || rObj.tint,
        pitch: opts.pitch ?? (mt === 'old' ? R.range(0.25, 0.35) : R.range(0.35, 0.48)),
        rafters: opts.rafters ?? (mt === 'old' && opts.role === 'street'),
        gutter: opts.gutter ?? (mt === 'rebuilt' || R.chance(0.3)),
        extras: {
          flue: R.chance(0.5),
          chimney: R.chance(0.125),
          dish: R.chance(mt === 'old' ? 0.35 : 0.1),
          aerial: R.chance(mt === 'old' ? 0.2 : 0.1),
          dormer: arch === 'G5' && lv === 2,
          pediment: arch === 'W2',
        },
      },
      lane: opts.lane || 'blind',
      ayvon: opts.ayvon || null,
      overhang: !!opts.overhang,
    };
    bodies.push(body);
    return body;
  };

  let front = { kind: 'wall', h: STYLES[mainStyle]?.yardH ?? 2.4, top: STYLES[mainStyle]?.cap ?? 'flat', style: mainStyle };
  let sideWall = { h: front.h, top: 'flat', style: mainStyle };
  let rearWall = { h: front.h, top: 'flat', style: mainStyle };

  try {
    if (arch === 'O1' || arch === 'O2') {
      const d = nz >= 13 && R.chance(0.4) ? 4 : 3;
      B(gw, nz - d, nx, nz, { role: 'street', lane: R.chance(0.1) ? 'small' : 'blind', roofT: R.chance(0.6) ? 'mono' : 'gable', dir: '+z', rafters: arch === 'O1' });
      B(0, 0, nx, d, { role: 'main', roofT: R.chance(0.7) ? 'mono' : 'gable', dir: '+z', ayvon: R.chance(0.6) ? '+z' : null });
      if (nx >= 7 && nz - 2 * d >= 3) B(nx - d, d, nx, nz - d, { role: 'wing', roofT: 'mono', dir: '-x' });
      if (nx >= 9 && R.chance(0.56)) B(0, d, d, nz - d - 1, { role: 'wing', roofT: 'mono', dir: '+x' });
    } else if (arch === 'O3') {
      const d = 3;
      B(gw, nz - d, nx, nz, { lv: 2, role: 'street', lane: 'upper', roofT: R.chance(0.6) ? 'mono' : 'gable', dir: '+z', overhang: R.chance(0.25), rafters: true });
      if (nx >= 7 && nz - 2 * d >= 3) B(nx - d, d, nx, nz - d, { role: 'wing', roofT: 'mono', dir: '-x' });
      if (R.chance(0.5)) B(0, 0, nx - d, d, { role: 'main', roofT: 'mono', dir: '+z', ayvon: R.chance(0.5) ? '+z' : null });
    } else if (arch === 'O4') {
      B(0, 3, nx, nz, { lv: 2, role: 'main', lane: 'upper', roofT: R.chance(0.5) ? 'hip' : 'gable', dir: '+z' });
      if (R.chance(0.5)) B(Math.floor(nx / 2), 0, nx, 3, { role: 'shed', roofT: 'mono', dir: '-z' });
    } else if (arch === 'O5') {
      B(1, nz - 3, nx, nz, { role: 'street', lane: 'blind', roofT: 'mono', dir: '+z', rafters: true });
      if (nz >= 8) B(nx - 3, 2, nx, nz - 3, { role: 'wing', roofT: 'mono', dir: '-x' });
    } else if (arch === 'O6') {
      B(nx - 3, 0, nx, Math.min(3, Math.floor(nz / 2)), { role: 'shed', roofT: 'mono', dir: '+z' });
      if (R.chance(0.6)) front = { kind: 'sheet', h: 2.0, top: 'raw', style: 'house_sheet_' + R.pick(['blue', 'grey']) };
    } else if (arch === 'G1' || arch === 'G8') {
      const bw = clamp(nx - 3, 4, 7), bd = Math.min(nz - 4, R.chance(0.6) ? bw + 1 : bw);
      const sb = arch === 'G8' ? 3 : verge >= 2 ? 0 : R.int(1, 2);
      const jb = nz - sb - bd;
      const lvMain = bw * bd * CELL * CELL >= 60 && R.chance(0.15) ? 2 : 1;
      B(nx - bw, jb, nx, nz - sb, { lv: lvMain, role: 'main', lane: 'win', roofT: R.chance(0.65) ? 'gable' : 'hip' });
      const rl = clamp(R.int(5, 8), 2, Math.max(2, jb - 2));
      if (jb >= 4) B(nx - 3, jb - rl, nx, jb, { role: 'wing', roofT: 'mono', dir: '-x', ayvon: R.chance(0.4) ? '-x' : null });
      if (arch === 'G8') {
        if (R.chance(0.5)) B(nx - 2, nz - 3, nx, nz, { role: 'shop', lane: 'shop', roofT: 'mono', dir: '+z' });
        else B(Math.max(gw, nx - 4), nz - 3, nx, nz, { role: 'garage', lane: 'garage2', roofT: 'mono', dir: '+z' });
      } else if (sb === 0 && gw <= 2 && nx >= 7 && R.chance(0.1)) {
        B(0, nz - 4, 2, nz, { role: 'garage', lane: 'garage2', roofT: 'mono', dir: '+z' });
      }
      if (sb > 0) front = { kind: 'fence', h: 0.95, top: 'flat', style: mainStyle };
      if (jb >= 6 && R.chance(0.5)) B(0, 0, 2, 2, { role: 'shed', roofT: 'mono', dir: '+z' });
    } else if (arch === 'G2') {
      const jr = clamp(R.int(2, 4), 2, Math.floor(nz / 4));
      const lvMain = nx * 4 * CELL * CELL >= 60 && R.chance(0.15) ? 2 : 1;
      B(0, jr, nx, jr + 4, { lv: lvMain, role: 'main', roofT: 'gable', ayvon: R.chance(0.4) ? '+z' : null });
      const leanW = clamp(R.int(3, 5), 2, nx - gw - 1);
      if (leanW >= 2) B(gw + 1, nz - 2, gw + 1 + leanW, nz, { role: 'lean', lane: 'blind', roofT: 'mono', dir: '-z' });
      if (nx >= 6 && nz - jr - 7 >= 2) B(nx - 3, jr + 4, nx, nz - 3, { role: 'wing', roofT: 'mono', dir: '-x' });
      if (nx >= 9 && R.chance(0.4) && nz - jr - 7 >= 3) B(0, jr + 4, 3, nz - 4, { role: 'wing', roofT: 'mono', dir: '+x' });
      front.top = R.pick(['sheet', 'tile', 'flat']);
    } else if (arch === 'G3') {
      const jr = clamp(R.int(3, 5), 2, Math.floor(nz / 4));
      B(gw, nz - 3, nx, nz, { role: 'street', lane: 'win', roofT: 'mono', dir: '+z' });
      B(0, jr, nx, jr + 4, { lv: nx * 4 * CELL * CELL >= 60 && R.chance(0.15) ? 2 : 1, role: 'main', roofT: 'gable', ayvon: '+z' });
      if (nx >= 8 && nz - jr - 7 >= 3) B(nx - 4, jr + 4, nx, nz - 3, { role: 'wing', roofT: 'mono', dir: '-x' });
      if (nx >= 10 && R.chance(0.35) && nz - jr - 8 >= 3) B(0, jr + 5, 3, nz - 4, { role: 'wing', roofT: 'mono', dir: '+x' });
      if (jr >= 3) B(0, 0, 3, 2, { role: 'shed', roofT: 'mono', dir: '+z' });
    } else if (arch === 'G4') {
      const L = Math.min(nz - 2, R.int(12, 16));
      B(Math.max(1, nx - 3), nz - L, nx, nz, { role: 'main', lane: 'win', roofT: 'gable' });
    } else if (arch === 'G5') {
      const bw = clamp(nx - 3, 5, 8), bd = Math.min(nz - 4, R.int(7, 9));
      const sb = R.chance(0.6) ? 0 : R.int(2, 3);
      B(nx - bw, nz - sb - bd, nx, nz - sb, { lv: 2, role: 'main', lane: 'win', roofT: 'gable' });
      if (sb > 0) front.h = 1.8;
    } else if (arch === 'G6') {
      const sb = R.chance(0.5) ? 0 : 1;
      const L = Math.min(nz - sb - 4, R.int(12, 20));
      const w = nx >= 8 ? 4 : 3;
      B(nx - w, nz - sb - L, nx, nz - sb, { lv: w * L * CELL * CELL >= 60 && R.chance(0.15) ? 2 : 1, role: 'main', lane: 'win', roofT: 'gable' });
      front.h = 1.8; front.top = 'raw';
    } else if (arch === 'G7') {
      const bw = clamp(nx - 2, 5, 8), bd = Math.min(nz - 4, R.int(7, 9)), sb = R.int(1, 3);
      B(nx - bw, nz - sb - bd, nx, nz - sb, { lv: R.chance(0.4) ? 2 : 1, role: 'main', lane: 'win', roofT: R.chance(0.5) ? 'rafters' : 'none' });
      front.h = 1.7; front.top = 'raw';
    } else if (arch === 'W1' || arch === 'W2') {
      const bw = clamp(nx - 1, 5, 9), bd = Math.min(nz - 5, R.int(7, 10)), sb = R.int(2, 4);
      const i0 = Math.max(0, Math.floor((nx - bw) / 2));
      B(i0, nz - sb - bd, i0 + bw, nz - sb, { lv: 2, role: 'main', lane: 'many', roofT: 'hip', pitch: 0.55 });
      front = { kind: 'fence', h: 1.0, top: 'flat', style: mainStyle };
      gate.i0 = i0;
    } else if (arch === 'W3') {
      const bw = clamp(nx - 2, 6, 11), bd = Math.min(nz - 7, R.int(8, 12)), sb = R.int(4, 6);
      const i0 = Math.max(1, Math.floor((nx - bw) / 2));
      B(i0, nz - sb - bd, i0 + bw, nz - sb, { lv: 2, role: 'main', lane: 'many', roofT: 'hip', pitch: 0.45 });
      front = { kind: 'wall', h: 3.2, top: 'rustic', style: mainStyle };
    } else if (arch === 'W4') {
      const bd = Math.min(nz - 4, R.int(7, 10));
      B(0, nz - 2 - bd, nx, nz - 2, { lv: 2, role: 'main', lane: 'many', roofT: 'gable', pitch: 0.5 });
      front = { kind: 'fence', h: 0.95, top: 'flat', style: mainStyle };
    } else if (arch === 'W5') {
      const bw = clamp(nx - 3, 5, 7), bd = Math.min(nz - 4, bw + 1), sb = R.int(1, 2);
      B(nx - bw, nz - sb - bd, nx, nz - sb, { lv: 1, role: 'main', lane: 'win', roofT: 'hip', pitch: 0.35 });
      front = { kind: 'fence', h: 0.95, top: 'flat', style: mainStyle };
    }
  } catch (e) {
    bodies.length = 0;
    B(nx - 3, 0, nx, 2, { role: 'shed', roofT: 'mono', dir: '+z' });
  }

  if (!bodies.length) B(nx - 3, 0, nx, 2, { role: 'shed', roofT: 'mono', dir: '+z' });

  // Canonical gate i0 = 0 (unless W1/W2/W4 in facade)
  gate.i0 = gate.i0 ?? 0;
  if (gate.house) {
    const sbBody = bodies.find((b) => b.r[3] === nz) || bodies[0];
    if (sbBody) gate.i0 = clamp(gate.i0, sbBody.r[0], Math.max(sbBody.r[0], sbBody.r[2] - gate.n));
  } else {
    gate.i0 = clamp(gate.i0, 0, Math.max(0, nx - gate.n));
  }

  // Flip i -> nx - 1 - i if needed
  if (flip) {
    for (const b of bodies) {
      const [i0, j0, i1, j1] = b.r;
      b.r = [nx - i1, j0, nx - i0, j1];
      if (b.ayvon === '+x') b.ayvon = '-x';
      else if (b.ayvon === '-x') b.ayvon = '+x';
      if (b.roof.dir === '+x') b.roof.dir = '-x';
      else if (b.roof.dir === '-x') b.roof.dir = '+x';
    }
    gate.i0 = nx - gate.i0 - gate.n;
  }

  // Rebuild occ after flip for object/tree placement
  occ.fill(0);
  for (const b of bodies) for (let j = b.r[1]; j < b.r[3]; j++) for (let i = b.r[0]; i < b.r[2]; i++) occ[i + j * nx] = 1;

  // Yard surface & objects
  const yardSurf =
    arch === 'W1' || arch === 'W2' || arch === 'W3' ? 'paver' :
    mt === 'old' ? (R.chance(0.9) ? (R.chance(0.5) ? 'paver' : 'conc') : 'soil') :
    mt === 'grid' ? (R.chance(0.6) ? (R.chance(0.5) ? 'paver' : 'conc') : 'soil') :
    R.chance(0.3) ? 'conc' : 'soil';

  const objects = [];
  const trees = [];
  const freeCell = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && !occ[i + j * nx];

  // Find a free courtyard rect
  let cRect = null;
  for (let j = 1; j < nz - 2 && !cRect; j++) {
    for (let i = 1; i < nx - 2 && !cRect; i++) {
      if (freeCell(i, j) && freeCell(i + 1, j) && freeCell(i, j + 1) && freeCell(i + 1, j + 1)) {
        cRect = [i, j, i + 2, j + 2];
      }
    }
  }
  if (cRect) {
    const cx = (cRect[0] + cRect[2]) * 0.5 * CELL, cz = (cRect[1] + cRect[3]) * 0.5 * CELL;
    if (R.chance(mt === 'old' ? 0.15 : mt === 'grid' ? 0.4 : 0.1)) {
      objects.push({ k: 'trellis', r: cRect });
      trees.push([cRect[0] * CELL + 0.3, cRect[1] * CELL + 0.3, 'vine']);
    } else if (R.chance(0.45)) {
      objects.push({ k: 'topchan', x: cx, z: cz, roof: R.chance(0.4) });
    }
    if (R.chance(mt === 'old' ? 0.1 : 0.2)) {
      objects.push({ k: 'tandoor', x: cRect[0] * CELL + 0.7, z: cRect[3] * CELL - 0.7 });
    }
    if (R.chance(0.4)) objects.push({ k: 'laundry', x0: cx - 1.2, x1: cx + 1.2, z: cz + 0.6 });
    if (R.chance(0.025)) objects.push({ k: 'tank', x: cx - 0.8, z: cz - 0.8 });
    if (arch === 'W3' && R.chance(0.1)) objects.push({ k: 'pool', x: cx, z: cz });
    if (arch === 'W5') objects.push({ k: 'carport', i0: gate.i0, n: gate.n });
    if ((mt === 'fringe' && R.chance(0.3)) || (mt === 'grid' && R.chance(0.05))) {
      objects.push({ k: 'beds', r: cRect });
    }
  }

  // Trees
  if (mt === 'old') {
    if (R.chance(0.7) && cRect) trees.push([(cRect[0] + 1) * CELL, (cRect[1] + 1) * CELL, 'big']);
  } else if (mt === 'rebuilt') {
    for (let i = 0; i < nx && trees.length < 3; i += 3) trees.push([(i + 0.5) * CELL, (nz - 0.5) * CELL, 'thuja']);
    if (cRect) trees.push([(cRect[0] + 0.5) * CELL, (cRect[1] + 0.5) * CELL, 'fruit']);
  } else {
    let cnt = 0;
    for (let j = 1; j < nz - 1 && cnt < 4; j += 4) {
      for (let i = 1; i < nx - 1 && cnt < 4; i += 3) {
        if (freeCell(i, j)) { trees.push([(i + 0.5) * CELL, (j + 0.5) * CELL, 'fruit']); cnt++; }
      }
    }
  }

  // Extra fruit trees on free yard cells (own random stream, so layouts above do not change): mahalla yards are green.
  {
    const T = RNG((seed ^ 0x5eed7) >>> 0), want = mt === 'old' ? T.int(1, 3) : mt === 'rebuilt' ? T.int(0, 2) : T.int(1, 3);
    const near = (x, z) => trees.some((t) => Math.abs(t[0] - x) < 2.6 && Math.abs(t[1] - z) < 2.6);
    let added = 0;
    for (let tries = 0; tries < 24 && added < want; tries++) {
      const i = T.int(1, Math.max(1, nx - 2)), j = T.int(1, Math.max(1, nz - 2)), x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      if (freeCell(i, j) && !near(x, z)) { trees.push([x, z, T.chance(0.15) ? 'big' : 'fruit']); added++; }
    }
  }

  // Crowns must not grow through the house: the yard tree models are 9-11 m mulberries / elms with a ~4 m crown from 2.4 m up,
  // so they need room. Nearer a body a young tree (~1 m crown), against a wall a shrub. Kinds only: positions stay.
  const clearance = (x, z) => { let d = 1e9; for (const b of bodies) { const [i0, j0, i1, j1] = b.r; d = Math.min(d, Math.hypot(Math.max(i0 * CELL - x, 0, x - i1 * CELL), Math.max(j0 * CELL - z, 0, z - j1 * CELL))); } return d; };
  for (const t of trees) if (t[2] === 'big' || t[2] === 'fruit') { const d = clearance(t[0], t[1]); if (d < 1.6) t[2] = 'shrub'; else if (d < 3.6) t[2] = 'young'; }

  const sideGate = (!left && R.chance(0.25)) ? { side: 'left', j: nz - 3, kind: 'ped' } :
    (!right && R.chance(0.25)) ? { side: 'right', j: nz - 3, kind: 'ped' } : null;

  return {
    arch, mt, nx, nz, W, D, seed, R, flip, base, yardY,
    left, right, rear, narrow, gas, verge,
    bodies, gate, sideGate, front, sideWall, rearWall,
    yard: { surface: yardSurf }, objects, trees,
    num: R.int(1, 140),
  };
}

// ------------------------------------------------------------------------------------------------ plotBlueprint(p)
export function plotBlueprint(p = {}) {
  const plan = planPlot(p);
  const { nx, nz, bodies, gate, front, sideWall, rearWall, left, right, rear, base, yardY, gas, seed } = plan;
  const R = RNG(seed ^ 0x9e3779b9);
  const mainBody = bodies.find((b) => b.role === 'main') || bodies[0];
  const mainStyle = mainBody?.style || front.style || 'house_render_cream_none';
  const maxLv = bodies.some((b) => b.lv === 2) ? 2 : 1;

  const bp = newBlueprint(nx, nz, mainStyle, maxLv, STOREY);
  bp.seed = seed;
  bp.base = base;

  const own = new Int16Array(nx * nz).fill(-1);
  const own1 = new Int16Array(nx * nz).fill(-1);
  bodies.forEach((b, idx) => {
    const [i0, j0, i1, j1] = b.r;
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        own[i + j * nx] = idx;
        bp.levels[0].floor[i + j * nx] = 1;
        if (b.lv === 2 && maxLv === 2) {
          own1[i + j * nx] = idx;
          bp.levels[1].floor[i + j * nx] = 1;
        }
      }
    }
  });

  // Roof mask for lod 2 shell
  bp.roofMask = Uint8Array.from(bp.levels[0].floor);
  bp._roof2 = {
    type: mainBody.roof.t === 'none' || mainBody.roof.t === 'rafters' ? 'gable' : mainBody.roof.t,
    mat: mainBody.roof.mat,
    tint: mainBody.roof.tint,
    pitch: mainBody.roof.pitch,
    overhang: 0.25,
  };
  bp.roof = bp._roof2;

  // Gate passage (darvozaxona, owner 2026-12-03): a gate set in the house's street wall opens into a covered passage through the
  // house to the yard, not into a room. Its cells keep the storey and roof above, lose the ground floor (paved like the yard, so no
  // furniture) and get walls with a door into each room beside them. `own` is the ground as walled (passage = yard), own0 the bodies.
  const own0 = own.slice();
  const pass = gatePassage(plan, own0, maxLv, bp);
  if (pass) for (const c of pass) { own[c] = -1; bp.levels[0].floor[c] = 0; }
  bp.passage = pass;                                                 // for checks (tools/tests/house_test.mjs)
  const passSide = pass ? passageSides(plan, own0, pass) : null;

  const gatePiece = gate.kind === 'ped' ? 'house_ped' : `house_gate_${gate.kind}`;
  const isGateCell = (i) => i >= gate.i0 && i < gate.i0 + gate.n;
  const gasCol = gas === 1 ? hex(0xe0b52a) : gas === 2 ? lin(0xd8cfae) : lin(0x8a5e5c);

  // Level 0 walls
  const L0 = bp.levels[0];
  const at0 = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? own[i + j * nx] : -2);

  // Lane (axis 0, j = nz)
  let laneWinCount = 0;
  for (let i = 0; i < nx; i++) {
    const bIdx = own0[i + (nz - 1) * nx];
    if (isGateCell(i)) {
      if (i === gate.i0) {
        L0.walls.push([i, nz, 0, 1, gatePiece, bIdx >= 0 ? bodies[bIdx].style : front.style, { ...gate, house: bIdx >= 0 }]);
        if (gate.canopy === 'gatehouse') L0.att.push([i, nz, 0, 1, 'house_gatehouse', { cells: gate.n, y0: gate.h + 0.1, mat: mainBody.roof.mat, tint: mainBody.roof.tint }]);
        else if (gate.canopy) L0.att.push([i, nz, 0, 1, 'house_canopy', { cells: gate.n, kind: gate.canopy, y: gate.h + 0.05 }]);
      }
      continue;
    }
    if (bIdx >= 0) {
      const b = bodies[bIdx];
      if (b.lane === 'shop' && i === b.r[0] && b.r[2] - b.r[0] >= 2) {
        const sIdx = signIndex(R.pick(['OZIQ-OVQAT', 'NON', 'MEVA-SABZAVOT', 'SARTAROSH', '24 SOAT']));
        L0.walls.push([i, nz, 0, 1, 'house_shop', b.style, { sign: sIdx >= 0 ? sIdx : 0 }]);
      } else if (b.lane === 'shop' && i === b.r[0] + 1) {
        // covered by 2-cell house_shop
      } else if (b.lane === 'garage2' && (i - b.r[0]) % 2 === 0 && i + 1 < b.r[2]) {
        L0.walls.push([i, nz, 0, 1, 'house_garage', b.style, { kind: R.chance(0.3) ? 'roller' : 'swing' }]);
      } else if (b.lane === 'garage2' && (i - b.r[0]) % 2 === 1) {
        // covered by 2-cell house_garage
      } else if (b.lane === 'many' || (b.lane === 'win' && i % 2 === 0 && Math.abs(i - gate.i0) > 0 && Math.abs(i - (gate.i0 + gate.n - 1)) > 0)) {
        const gKind = R.chance(0.5) ? (R.chance(0.5) ? 'box' : 'diamond') : 0;
        L0.walls.push([i, nz, 0, 1, 'house_win', b.style, {
          grille: gKind, sur: R.chance(0.35) ? STYLES[b.style]?.trimTint : null,
          arch: plan.arch === 'W2' && R.chance(0.4), key: plan.arch === 'W2', empty: plan.arch === 'G7',
        }]);
        laneWinCount++;
      } else if (b.lane === 'small' && i === Math.floor((b.r[0] + b.r[2]) / 2)) {
        L0.walls.push([i, nz, 0, 1, 'house_win', b.style, { k: 'small', shutter: true }]);
      } else {
        L0.walls.push([i, nz, 0, 1, 'wall', b.style]);
      }
      if (plan.arch === 'W2' && i % 2 === 0) L0.att.push([i, nz, 0, 1, 'house_pilaster']);
      if (plan.arch === 'W2' && i % 2 === 1) L0.att.push([i, nz, 0, 1, 'house_bvent']);
      if (plan.arch === 'W5' && i === b.r[0] + 1) L0.att.push([i, nz, 0, 1, 'house_portico']);
      if (R.chance(plan.mt === 'rebuilt' ? 0.35 : 0.15)) L0.att.push([i, nz, 0, 1, 'house_ac', { y: 1.9 }]);
    } else {
      if (front.kind === 'fence') {
        L0.walls.push([i, nz, 0, 1, 'house_fence', front.style, { h: front.h, pier: i % 2 === 0 }]);
      } else if (front.kind === 'sheet') {
        L0.walls.push([i, nz, 0, 1, 'house_sheetfence', front.style, { h: front.h }]);
      } else {
        L0.walls.push([i, nz, 0, 1, 'house_yard', front.style, {
          h: front.h, top: front.top,
          niche: plan.arch === 'W3' && i % 2 === 0,
          vent: plan.arch === 'G2' && R.chance(0.15),
          dy: front.top === 'raw' ? R.range(-0.15, 0.15) : 0,
        }]);
      }
    }
  }

  // Gas pipe along lane
  if (gas > 0) {
    let prevY = 2.3, prevZ = 0.14;
    for (let i = 0; i < nx; i++) {
      const bIdx = own[i + (nz - 1) * nx];
      const lowFence = bIdx < 0 && front.h < 2.2;
      const hasWin = bIdx >= 0 && (bodies[bIdx].lane === 'win' || bodies[bIdx].lane === 'many');
      const y = hasWin ? 2.85 : 2.3;
      const z = lowFence ? 0.5 : 0.14;
      if (isGateCell(i)) {
        if (i === gate.i0 && gate.n >= 2) L0.att.push([i, nz, 0, 1, 'house_gas_portal', { cells: gate.n, yL: prevY, yR: 2.3, top: 3.5, z, col: gasCol }]);
        prevY = 2.3; prevZ = z;
      } else {
        L0.att.push([i, nz, 0, 1, 'house_gas', { y, yPrev: prevY, z, zPrev: prevZ, post: lowFence || i % 3 === 0, col: gasCol }]);
        prevY = y; prevZ = z;
      }
    }
    const meterI = gate.i0 + gate.n < nx ? gate.i0 + gate.n : Math.max(0, gate.i0 - 1);
    if (front.kind !== 'fence' || own[meterI + (nz - 1) * nx] >= 0) {
      L0.att.push([meterI, nz, 0, 1, 'house_meter', { pipeY: 2.3 }]);
    }
    L0.att.push([Math.min(nx - 1, gate.i0 + gate.n), nz, 0, 1, 'house_plate', { n: plan.num }]);
  }

  // Rear boundary (axis 0, j = 0)
  for (let i = 0; i < nx; i++) {
    const bIdx = own[i];
    if (bIdx >= 0) L0.walls.push([i, 0, 0, -1, rear ? 'house_party' : 'wall', bodies[bIdx].style]);
    else L0.walls.push([i, 0, 0, -1, 'house_yard', rearWall.style, { h: rearWall.h, party: rear }]);
  }

  // Left & right boundaries (axis 1, i = 0 and i = nx)
  for (const [bi, face, party, sideName] of [[0, -1, left, 'left'], [nx, 1, right, 'right']]) {
    const ci = bi === 0 ? 0 : nx - 1;
    for (let j = 0; j < nz; j++) {
      const bIdx = own0[ci + j * nx];                                // a passage along the plot's edge keeps the house's wall
      if (plan.sideGate && plan.sideGate.side === sideName && plan.sideGate.j === j && bIdx < 0) {
        L0.walls.push([bi, j, 1, face, 'house_ped', sideWall.style, { h: sideWall.h }]);
      } else if (bIdx >= 0) {
        L0.walls.push([bi, j, 1, face, party ? 'house_party' : (plan.arch === 'G1' && j % 2 === 1 ? 'house_win' : 'wall'), bodies[bIdx].style]);
      } else {
        const inFrontGarden = front.kind === 'fence' && j >= nz - 3;
        if (inFrontGarden) L0.walls.push([bi, j, 1, face, 'house_fence', front.style, { h: front.h }]);
        else L0.walls.push([bi, j, 1, face, 'house_yard', sideWall.style, { h: sideWall.h, party }]);
      }
    }
  }

  // Internal edges (body | yard and body | other body)
  for (let j = 1; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = at0(i, j - 1), b = at0(i, j);
      if (a === b) continue;
      if (a >= 0 && b >= 0) L0.walls.push([i, j, 0, 0, i % 3 === 1 ? 'door' : 'wall', bodies[a].style]);
      else {
        const bIdx = a >= 0 ? a : b, face = a >= 0 ? 1 : -1;
        const body = bodies[bIdx], isMid = i === Math.floor((body.r[0] + body.r[2]) / 2);
        const piece = isMid ? 'house_door' : (R.chance(0.55) ? 'house_win' : 'wall');
        L0.walls.push([i, j, 0, face, piece, body.style, { empty: plan.arch === 'G7' }]);
      }
    }
  }
  for (let i = 1; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const a = at0(i - 1, j), b = at0(i, j);
      if (a === b) continue;
      if (a >= 0 && b >= 0) L0.walls.push([i, j, 1, 0, j % 3 === 1 ? 'door' : 'wall', bodies[a].style]);
      else if (passSide && passSide.has(i + ',' + j)) L0.walls.push([i, j, 1, a >= 0 ? 1 : -1, passSide.get(i + ',' + j), bodies[a >= 0 ? a : b].style]);
      else {
        const bIdx = a >= 0 ? a : b, face = a >= 0 ? 1 : -1;
        const body = bodies[bIdx], isMid = j === Math.floor((body.r[1] + body.r[3]) / 2);
        const piece = isMid ? 'house_door' : (R.chance(0.55) ? 'house_win' : 'wall');
        L0.walls.push([i, j, 1, face, piece, body.style, { empty: plan.arch === 'G7' }]);
      }
    }
  }

  // Ayvon attachments on bodies
  for (const b of bodies) {
    if (!b.ayvon) continue;
    const [i0, j0, i1, j1] = b.r;
    if (b.ayvon === '+z') {
      for (let i = i0; i < i1; i++) L0.att.push([i, j1, 0, 1, 'house_ayvon', { post0: i === i0, post1: (i - i0) % 2 === 1 || i === i1 - 1, deck: true, mat: b.roof.mat, tint: b.roof.tint }]);
    } else if (b.ayvon === '-x') {
      for (let j = j0; j < j1; j++) L0.att.push([i0, j, 1, -1, 'house_ayvon', { post0: j === j0, post1: (j - j0) % 2 === 1 || j === j1 - 1, deck: true, mat: b.roof.mat, tint: b.roof.tint }]);
    }
  }

  // Partitions inside bodies
  for (const b of bodies) {
    const [i0, j0, i1, j1] = b.r;
    if (i1 - i0 >= 5 && j1 - j0 >= 4) {
      const m = new Uint8Array(nx * nz);
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) m[i + j * nx] = own[i + j * nx] >= 0 ? 1 : 0;   // not the gate passage
      partition(L0, nx, nz, m, R, { span: 3 });
    }
  }

  // Level 1 walls & stairs for 2-storey bodies
  if (maxLv === 2) {
    const L1 = bp.levels[1];
    const m1 = bp.levels[1].floor;
    const at1 = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? own1[i + j * nx] : -2);
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = at1(i, j - 1), b = at1(i, j);
        if (a === b || (a < 0 && b < 0)) continue;
        const bIdx = a >= 0 ? a : b, face = a >= 0 ? 1 : -1;
        const body = bodies[bIdx];
        if (j === nz) {
          const piece = body.overhang ? 'wall' : (i % 2 === 0 ? 'house_win' : 'wall');
          L1.walls.push([i, j, 0, 1, piece, body.style, { k: plan.arch === 'O4' ? 'wide' : 'std' }]);
          if (body.overhang) L1.att.push([i, j, 0, 1, 'house_overhang', { endL: i === body.r[0], endR: i === body.r[2] - 1, win: i % 3 === 1 }]);
          if (plan.arch === 'W2' && i === Math.floor((body.r[0] + body.r[2]) / 2)) L1.att.push([i, j, 0, 1, 'house_balc']);
        } else if (j === 0) {
          L1.walls.push([i, 0, 0, -1, rear ? 'house_party' : 'wall', body.style]);
        } else {
          L1.walls.push([i, j, 0, face, i % 2 === 0 ? 'house_win' : 'wall', body.style]);
        }
      }
    }
    for (let i = 0; i <= nx; i++) {
      for (let j = 0; j < nz; j++) {
        const a = at1(i - 1, j), b = at1(i, j);
        if (a === b || (a < 0 && b < 0)) continue;
        const bIdx = a >= 0 ? a : b, face = a >= 0 ? 1 : -1;
        const body = bodies[bIdx];
        if (i === 0) L1.walls.push([0, j, 1, -1, left ? 'house_party' : 'wall', body.style]);
        else if (i === nx) L1.walls.push([nx, j, 1, 1, right ? 'house_party' : 'wall', body.style]);
        else L1.walls.push([i, j, 1, face, j % 2 === 0 ? 'house_win' : 'wall', body.style]);
      }
    }
    // Stairs: use addStairs if a 2x6 block fits, else along-x flight with landings for narrow O3 street wings
    const cores = addStairs(bp, pass ? stairMask(m1, pass) : m1, 16);
    if (!cores.length) {
      const b2 = bodies.find((b) => b.lv === 2);
      if (b2) {
        const [, j0, , j1] = b2.r;
        const len = stairCells(L0.h);
        const si = fallbackStair(b2, len, nx, pass);
        if (si >= 0) {
          const sj = j0 + 1 < j1 ? j0 + 1 : j0;
          L0.stairs.push([si, sj, 2, len]);
          for (let d = 0; d < len; d++) L1.floor[(si - d) + sj * nx] = 0;
          L0.walls = L0.walls.filter(([wi, wj, ax, f]) => f !== 0 || !(wj === sj && wi >= si - len && wi <= si + 1));
        }
      }
    }
  }

  // bp.draw: wing roofs + courtyard surface + courtyard objects
  bp.draw = (g, lod) => {
    drawAllRoofs(g, lod, plan, bp, own0);
    drawCourtyard(g, lod, plan, bp, own);
    if (pass) {                                                      // the passage's plaster soffit, at every detail level
      const m = new Uint8Array(nx * nz); for (const c of pass) m[c] = 1;
      const y = base + STOREY - (maxLv === 2 && bodies[own0[pass[0]]].lv === 2 ? SLAB + 0.005 : 0.035);   // under the upper floor, or the top ceiling
      for (const [i0, j0, i1, j1] of rects(nx, nz, m)) g.box('plaster_white', i0 * CELL, y - 0.01, j0 * CELL, i1 * CELL, y, j1 * CELL, { only: 'y', color: [0.86, 0.85, 0.82] });
    }
    if (bp._roof2) bp.roof = bp._roof2;
  };
  bp.trees = plan.trees;
  return bp;
}

// The cells of a gate passage: every gate column from the street wall through the bodies to the first yard cell. null when the gate
// is not in a house wall (or is a one-cell door), a column never reaches the yard, or the stairs would no longer fit.
function gatePassage(plan, own, maxLv, bp) {
  const { nx, nz, gate, bodies } = plan;
  if (gate.kind === 'ped' || gate.n < 2) return null;
  const cells = [];
  for (let i = gate.i0; i < gate.i0 + gate.n; i++) {
    let j = nz - 1; if (own[i + j * nx] < 0) return null;
    while (j >= 0 && own[i + j * nx] >= 0) { cells.push(i + j * nx); j--; }
    if (j < 0) return null;
  }
  if (maxLv === 2) {                                                 // a dry run of the stairs below (plotBlueprint)
    const dry = { nx, nz, levels: bp.levels.map((L) => ({ h: L.h, walls: [], stairs: [], floor: L.floor.slice() })) };
    if (!addStairs(dry, stairMask(bp.levels[1].floor, cells), 16).length) {
      const b2 = bodies.find((b) => b.lv === 2);
      if (!b2 || fallbackStair(b2, stairCells(bp.levels[0].h), nx, cells) < 0) return null;
    }
  }
  return cells;
}
const stairMask = (m1, pass) => { const m = m1.slice(); for (const c of pass) m[c] = 0; return m; };
// the start column of the one-flight stair along -x in a 2-storey body (row j0 + 1), clear of the passage; -1 when none fits
function fallbackStair(b, len, nx, pass) {
  const [i0, j0, i1, j1] = b.r, sj = j0 + 1 < j1 ? j0 + 1 : j0, P = new Set(pass || []);
  if (i1 - i0 < len + 2) return -1;
  for (let si = i1 - 2; si >= i0 + len; si--) { let ok = true; for (let c = si - len; c <= si + 1 && ok; c++) ok = !P.has(c + sj * nx); if (ok) return si; }
  return -1;
}
// The walls along a gate passage, 'i,j' of the axis-1 edge -> piece: one door into each room beside it (the side's run of cells is cut
// where the body or the plot's middle partition line changes, as partition() does), plain wall elsewhere.
function passageSides(plan, own0, pass) {
  const { nx, nz } = plan, P = new Set(pass), out = new Map(), jm = nz >= 7 ? Math.floor(nz / 2) : -1;
  const isP = (i, j) => i >= 0 && i < nx && P.has(i + j * nx), body = (i, j) => (i >= 0 && i < nx && !P.has(i + j * nx) ? own0[i + j * nx] : -1);
  for (const side of [-1, 1]) {
    const runs = new Map();                                          // run key -> edges (i, j)
    for (const c of pass) {
      const i = c % nx, j = (c - i) / nx, ni = i + side; if (isP(ni, j) || body(ni, j) < 0) continue;
      const ei = side > 0 ? i + 1 : i, k = ei + ':' + body(ni, j) + ':' + (j >= jm ? 1 : 0);
      (runs.get(k) || runs.set(k, []).get(k)).push([ei, j]);
    }
    for (const e of runs.values()) { e.sort((a, b) => a[1] - b[1]); e.forEach(([i, j], n) => out.set(i + ',' + j, n === Math.floor(e.length / 2) ? 'house_door' : 'wall')); }
  }
  return out;
}

function drawAllRoofs(g, lod, plan, bp, own) {
  const { nx, nz, bodies, base, left, right, rear } = plan;
  for (const b of bodies) {
    const r = b.roof;
    if (r.t === 'none') continue;
    const [i0, j0, i1, j1] = b.r;
    const y = base + b.lv * STOREY;
    const ovL = i0 === 0 && left ? 0 : (i0 > 0 && own[(i0 - 1) + j0 * nx] >= 0 ? 0 : 0.35);
    const ovR = i1 === nx && right ? 0 : (i1 < nx && own[i1 + j0 * nx] >= 0 ? 0 : 0.35);
    const ovB = j0 === 0 && rear ? 0 : (j0 > 0 && own[i0 + (j0 - 1) * nx] >= 0 ? 0 : 0.35);
    const ovF = j1 === nz ? (plan.mt === 'old' ? 0.6 : 0.4) : (own[i0 + j1 * nx] >= 0 ? 0 : 0.4);
    const x0 = i0 * CELL - ovL, x1 = i1 * CELL + ovR;
    const z0 = j0 * CELL - ovB, z1 = j1 * CELL + ovF;
    const S = STYLES[b.style] || STYLES[bp.style];

    if (r.t === 'rafters') {
      if (!lod) for (let x = i0 * CELL + 0.3; x < i1 * CELL; x += 0.65) g.bar('house_wood', [x, y, z0], [x, y + 0.4, z1], 0.05, 0.05, { seg: 4, color: lin(0x8a6e4e) });
      continue;
    }

    const along = r.t === 'mono' ? (r.dir === '+z' || r.dir === '-z') : (x1 - x0 >= z1 - z0);
    const span = along ? z1 - z0 : x1 - x0;
    const H = (r.t === 'mono' ? span : span / 2) * r.pitch;
    const mat = r.mat, tint = r.tint;
    const q = (p0, p1, p2, p3) => g.quad(mat, p0, p1, p2, p3, { color: tint, double: lod < 1 });

    if (r.t === 'mono') {
      const yb = y - 0.1;
      if (r.dir === '+z') {
        q([x0, yb, z1], [x1, yb, z1], [x1, yb + H, z0], [x0, yb + H, z0]);
        g.quad(S.ext, [x0 + ovL, y, z0 + ovB], [x1 - ovR, y, z0 + ovB], [x1 - ovR, yb + H, z0 + ovB], [x0 + ovL, yb + H, z0 + ovB], { color: S.extTint, double: true });
        g.tri(S.ext, [x0 + ovL, y, z1 - ovF], [x0 + ovL, y, z0 + ovB], [x0 + ovL, yb + H, z0 + ovB], { color: S.extTint, double: true });
        g.tri(S.ext, [x1 - ovR, y, z0 + ovB], [x1 - ovR, y, z1 - ovF], [x1 - ovR, yb + H, z0 + ovB], { color: S.extTint, double: true });
      } else if (r.dir === '-z') {
        q([x1, yb, z0], [x0, yb, z0], [x0, yb + H, z1], [x1, yb + H, z1]);
        g.quad(S.ext, [x1 - ovR, y, z1 - ovF], [x0 + ovL, y, z1 - ovF], [x0 + ovL, yb + H, z1 - ovF], [x1 - ovR, yb + H, z1 - ovF], { color: S.extTint, double: true });
        g.tri(S.ext, [x0 + ovL, y, z1 - ovF], [x0 + ovL, y, z0 + ovB], [x0 + ovL, yb + H, z1 - ovF], { color: S.extTint, double: true });
        g.tri(S.ext, [x1 - ovR, y, z0 + ovB], [x1 - ovR, y, z1 - ovF], [x1 - ovR, yb + H, z1 - ovF], { color: S.extTint, double: true });
      } else if (r.dir === '-x') {
        q([x0, yb, z0], [x0, yb, z1], [x1, yb + H, z1], [x1, yb + H, z0]);
        g.quad(S.ext, [x1 - ovR, y, z0 + ovB], [x1 - ovR, y, z1 - ovF], [x1 - ovR, yb + H, z1 - ovF], [x1 - ovR, yb + H, z0 + ovB], { color: S.extTint, double: true });
        g.tri(S.ext, [x0 + ovL, y, z1 - ovF], [x1 - ovR, y, z1 - ovF], [x1 - ovR, yb + H, z1 - ovF], { color: S.extTint, double: true });
        g.tri(S.ext, [x1 - ovR, y, z0 + ovB], [x0 + ovL, y, z0 + ovB], [x1 - ovR, yb + H, z0 + ovB], { color: S.extTint, double: true });
      } else {
        q([x1, yb, z1], [x1, yb, z0], [x0, yb + H, z0], [x0, yb + H, z1]);
        g.quad(S.ext, [x0 + ovL, y, z1 - ovF], [x0 + ovL, y, z0 + ovB], [x0 + ovL, yb + H, z0 + ovB], [x0 + ovL, yb + H, z1 - ovF], { color: S.extTint, double: true });
      }
    } else if (r.t === 'gable') {
      const yb = y - 0.12;
      if (along) {
        const zm = (z0 + z1) / 2, top = yb + H;
        q([x0, yb, z1], [x1, yb, z1], [x1, top, zm], [x0, top, zm]);
        q([x1, yb, z0], [x0, yb, z0], [x0, top, zm], [x1, top, zm]);
        g.tri(S.ext, [x0 + ovL, y, z1 - ovF], [x0 + ovL, y, z0 + ovB], [x0 + ovL, top - 0.02, zm], { color: S.extTint, double: true });
        g.tri(S.ext, [x1 - ovR, y, z0 + ovB], [x1 - ovR, y, z1 - ovF], [x1 - ovR, top - 0.02, zm], { color: S.extTint, double: true });
      } else {
        const xm = (x0 + x1) / 2, top = yb + H;
        q([x0, yb, z0], [x0, yb, z1], [xm, top, z1], [xm, top, z0]);
        q([x1, yb, z1], [x1, yb, z0], [xm, top, z0], [xm, top, z1]);
        g.tri(S.ext, [x0 + ovL, y, z1 - ovF], [x1 - ovR, y, z1 - ovF], [xm, top - 0.02, z1 - ovF], { color: S.extTint, double: true });
        g.tri(S.ext, [x1 - ovR, y, z0 + ovB], [x0 + ovL, y, z0 + ovB], [xm, top - 0.02, z0 + ovB], { color: S.extTint, double: true });
      }
    } else {
      // hip
      const yb = y - 0.12, top = yb + H;
      const hl = Math.min((x1 - x0) / 2, (z1 - z0) / 2);
      if (along) {
        const zm = (z0 + z1) / 2, xa = x0 + hl, xb = x1 - hl;
        q([x0, yb, z1], [x1, yb, z1], [xb, top, zm], [xa, top, zm]);
        q([x1, yb, z0], [x0, yb, z0], [xa, top, zm], [xb, top, zm]);
        g.tri(mat, [x0, yb, z0], [x0, yb, z1], [xa, top, zm], { color: tint, double: lod < 1 });
        g.tri(mat, [x1, yb, z1], [x1, yb, z0], [xb, top, zm], { color: tint, double: lod < 1 });
      } else {
        const xm = (x0 + x1) / 2, za = z0 + hl, zb = z1 - hl;
        q([x0, yb, z0], [x0, yb, z1], [xm, top, zb], [xm, top, za]);
        q([x1, yb, z1], [x1, yb, z0], [xm, top, za], [xm, top, zb]);
        g.tri(mat, [x0, yb, z1], [x1, yb, z1], [xm, top, zb], { color: tint, double: lod < 1 });
        g.tri(mat, [x1, yb, z0], [x0, yb, z0], [xm, top, za], { color: tint, double: lod < 1 });
      }
    }

    if (!lod) {
      if (r.rafters && j1 === nz) {
        for (let x = x0 + 0.35; x < x1 - 0.2; x += 0.55) g.bar('house_wood', [x, y - 0.05, z1 - 0.45], [x, y - 0.14, z1], 0.045, 0.045, { seg: 4, color: lin(0x5c4028) });
      }
      if (r.gutter && j1 === nz) {
        g.box('metal_paint', x0, y - 0.18, z1 - 0.05, x1, y - 0.08, z1 + 0.02, { color: lin(0x55585c) });
        g.cyl('metal_paint', x1 - 0.15, z1 - 0.04, 0, y - 0.14, 0.04, 0.04, { seg: 5, color: lin(0x55585c) });
      }
      if (r.extras.flue) {
        g.cyl('metal_paint', (x0 + x1) * 0.4, (z0 + z1) * 0.5, y + H * 0.5, y + H + 1.1, 0.06, 0.06, { seg: 6, color: lin(0x5a5d60) });
      }
      if (r.extras.dish && j1 === nz) {
        g.cyl('metal_paint', x0 + 0.8, z1 - 0.3, y, y + 0.45, 0.025, 0.025, { seg: 5, color: lin(0xc8c8c8) });
        g.cyl('metal_paint', x0 + 0.8, z1 - 0.2, y + 0.45, y + 0.52, 0.45, 0.05, { seg: 8, color: lin(0xdadada) });
      }
    }
  }
}

function drawCourtyard(g, lod, plan, bp, own) {
  const { nx, nz, yard, yardY, objects } = plan;
  const ym = yard.surface === 'paver' ? 'house_paver' : yard.surface === 'conc' ? 'house_conc' : yard.surface === 'lawn' ? 'house_lawn' : 'house_soil';
  const yCol = yard.surface === 'soil' ? lin(0xb8a484) : yard.surface === 'paver' ? lin(0xc8c0b4) : lin(0xa29d94);   // concrete: the same grey as the deck slabs (untinted it glares white in the sun)
  const yardMask = new Uint8Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) if (own[i] < 0) yardMask[i] = 1;
  for (const [i0, j0, i1, j1] of rects(nx, nz, yardMask)) {
    g.box(ym, i0 * CELL, yardY - 0.04, j0 * CELL, i1 * CELL, yardY, j1 * CELL, { only: 'Y', color: yCol });
  }
  if (lod >= 1) return;
  for (const obj of objects) {
    if (obj.k === 'trellis') {
      const [i0, j0, i1, j1] = obj.r;
      const x0 = i0 * CELL + 0.2, x1 = i1 * CELL - 0.2, z0 = j0 * CELL + 0.2, z1 = j1 * CELL - 0.2, th = 2.3;
      for (const x of [x0, x1]) for (const z of [z0, z1]) g.cyl('metal_paint', x, z, yardY, th, 0.03, 0.03, { seg: 5, color: lin(0x3f6f5a) });
      g.box('leaves', x0, th - 0.05, z0, x1, th + 0.05, z1, { only: 'Yy', color: lin(0x4a7a3a) });
    } else if (obj.k === 'topchan') {
      const x = obj.x, z = obj.z;
      g.box('house_wood', x - 1.0, yardY, z - 1.0, x + 1.0, yardY + 0.45, z + 1.0, { skip: 'y', color: lin(0x644131) });
      g.box('carpet', x - 0.9, yardY + 0.45, z - 0.9, x + 0.9, yardY + 0.48, z + 0.9, { only: 'Y', color: lin(0xa8382e) });
      g.box('house_wood', x - 1.0, yardY + 0.45, z - 1.0, x + 1.0, yardY + 0.85, z - 0.94, { color: lin(0x523426) });
    } else if (obj.k === 'tandoor') {
      g.box('house_brick_r', obj.x - 0.5, yardY, obj.z - 0.5, obj.x + 0.5, yardY + 0.4, obj.z + 0.5, { skip: 'y', color: lin(0x8a4a35) });
      g.cyl('house_clay', obj.x, obj.z, yardY + 0.4, yardY + 0.95, 0.42, 0.22, { seg: 8, caps: 't', color: lin(0xc9b596) });
    } else if (obj.k === 'tank') {
      g.cyl('metal_paint', obj.x, obj.z, yardY + 1.8, yardY + 2.9, 0.55, 0.55, { seg: 8, caps: 'tb', color: lin(0xe8e6e0) });
      for (const [dx, dz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) g.cyl('metal_paint', obj.x + dx, obj.z + dz, yardY, yardY + 1.8, 0.03, 0.03, { seg: 4, color: lin(0x4a4d50) });
    } else if (obj.k === 'laundry') {
      // washing line on two T-posts, sagging, with mixed laundry (sheets, shirts, towels)
      for (const x of [obj.x0, obj.x1]) { g.cyl('metal_paint', x, obj.z, yardY, yardY + 1.85, 0.03, 0.03, { seg: 5, color: lin(0x4a4d50) }); g.bar('metal_paint', [x, yardY + 1.82, obj.z - 0.25], [x, yardY + 1.82, obj.z + 0.25], 0.015, 0.015, { seg: 4, color: lin(0x4a4d50) }); }
      const sag = (x) => yardY + 1.8 - 0.12 * (1 - ((x - (obj.x0 + obj.x1) / 2) / ((obj.x1 - obj.x0) / 2)) ** 2);
      for (let s2 = 0; s2 < 6; s2++) { const a = obj.x0 + (obj.x1 - obj.x0) * s2 / 6, b = obj.x0 + (obj.x1 - obj.x0) * (s2 + 1) / 6; g.bar('rubber', [a, sag(a), obj.z], [b, sag(b), obj.z], 0.005, 0.005, { seg: 3 }); }
      const LR = RNG(((plan.seed ?? 1) ^ 0x1aa7) >>> 0), cols = [0xe8e6e0, 0xd9d2c0, 0x8a3a3a, 0x3f5a7a, 0xd6b25e, 0x5f7a5a, 0xc9a0a0];
      for (let x = obj.x0 + 0.15; x < obj.x1 - 0.2;) { const w = LR.pick([0.35, 0.45, 0.6, 0.9]), hgt = w > 0.8 ? 0.9 : LR.range(0.35, 0.6); if (x + w > obj.x1 - 0.1) break;
        const y0 = sag(x + w / 2) - 0.01; g.quad('cloth', [x, y0 - hgt, obj.z], [x + w, y0 - hgt, obj.z], [x + w, y0, obj.z], [x, y0, obj.z], { color: lin(LR.pick(cols)), double: true }); x += w + LR.range(0.08, 0.2); }
    } else if (obj.k === 'pool') {
      g.box('tiles_blue', obj.x - 2.0, yardY, obj.z - 1.2, obj.x + 2.0, yardY + 0.06, obj.z + 1.2, { only: 'Y', color: lin(0x3fa9c5) });
    } else if (obj.k === 'carport') {
      const x0 = obj.i0 * CELL, x1 = (obj.i0 + obj.n) * CELL, z0 = nz * CELL - 0.1, z1 = nz * CELL + 3.2;
      for (const x of [x0 + 0.1, x1 - 0.1]) g.cyl('metal_paint', x, z1 - 0.1, 0, 2.7, 0.04, 0.04, { seg: 5, color: lin(0x3f312a) });
      g.quad('house_sheet', [x0, 2.7, z1], [x1, 2.7, z1], [x1, 2.95, z0], [x0, 2.95, z0], { color: lin(0x5c4028), double: true });
    } else if (obj.k === 'beds') {
      const [i0, j0, i1, j1] = obj.r;
      for (let k = 0; k < 2; k++) g.box('house_soil', i0 * CELL + 0.2, yardY, j0 * CELL + 0.2 + k * 0.9, i1 * CELL - 0.2, yardY + 0.15, j0 * CELL + 0.7 + k * 0.9, { skip: 'y', color: lin(0x6b563e) });
    }
  }
}

export function plotTreeSpots(p = {}) {
  const plan = planPlot(p);
  const ox = (plan.nx * CELL) / 2, oz = (plan.nz * CELL) / 2;
  return plan.trees.map(([x, z, k]) => [x - ox, z - oz, k]);
}

export function plot(g, lod, p = {}) {
  const bp = plotBlueprint(p);
  g.push(M.translate(-(bp.nx * CELL) / 2, 0, -(bp.nz * CELL) / 2));
  const st = assemble(g, bp, lod);
  g.pop();
  return st;
}

// ------------------------------------------------------------------------------------------------ generators
defGenerator('plot', {
  use: { struct: ['PLOT'] },
  gen(spec) {
    if (spec.plot) return plotBlueprint(spec.plot);
    const arch = ARCHETYPES.includes(spec.kind) ? spec.kind : ARCHETYPES[(spec.seed >>> 0) % ARCHETYPES.length];
    return plotBlueprint({
      arch,
      W: spec.nx * CELL,
      D: spec.nz * CELL,
      seed: spec.seed,
      left: true,
      right: true,
      rear: true,
      gas: 1,
      verge: 0,
    });
  },
});

defGenerator('house_gallery', {
  use: { struct: ['NONE'] },
  gen(spec) {
    const names = Object.keys(PIECES).filter((n) => n.startsWith('house_') && PIECES[n].type === 'wall');
    const stName = STYLES[spec.kind] ? spec.kind : 'house_render_cream_maroon';
    const nx = Math.max(4, names.reduce((s, n) => s + (PIECES[n].cells || 1), 0));
    const bp = newBlueprint(nx, 4, stName, 1, STOREY);
    bp.seed = spec.seed || 1;
    bp.levels[0].floor.fill(1);
    let i = 0;
    for (const n of names) {
      bp.levels[0].walls.push([i, 4, 0, 1, n, stName]);
      i += PIECES[n].cells || 1;
    }
    return bp;
  },
});

// ------------------------------------------------------------------------------------------------ demo parts
for (const arch of ['O1', 'O3', 'O4', 'O5', 'G1', 'G2', 'G5', 'G7', 'W1', 'W2', 'W3', 'W4', 'W5']) {
  const W = arch === 'O5' || arch === 'W4' ? 9 : arch === 'W3' ? 21 : 13.5;
  const D = arch[0] === 'O' ? 16.5 : 28.5;
  for (let s = 1; s <= 2; s++) {
    def(`house_${arch}_${s}`, { kind: 'merge', lods: 3, size: [W, 4, D], arch, demo: true }, (g, lod) => {
      plot(g, lod, { arch, W, D, seed: s * 97 + arch.charCodeAt(0) * 13, left: true, right: true, rear: true, gas: 1 });
    });
  }
}

for (const [name, list, D] of [
  ['house_row_old', ['O1', 'O2', 'O3', 'O4', 'O1'], 16.5],
  ['house_row_grid', ['G1', 'G2', 'G3', 'G5', 'G8'], 28.5],
  ['house_row_fringe', ['G6', 'G7', 'G1', 'G6', 'G7'], 30],
  ['house_row_rebuilt', ['W1', 'W2', 'W3', 'W4', 'W5'], 30],
]) {
  def(name, { kind: 'merge', lods: 3, size: [70, 6, D], demo: true }, (g, lod) => {
    let x = -30;
    list.forEach((arch, idx) => {
      const W = arch === 'W4' ? 9 : arch === 'W3' ? 18 : 13.5;
      g.push(M.translate(x + W / 2, 0, 0));
      plot(g, lod, { arch, W, D, seed: (idx + 1) * 313, left: idx > 0, right: idx < list.length - 1, rear: true, gas: 1 });
      g.pop();
      x += W;
    });
  });
}
