// The construction grid. Every building in the city — and everything the player builds — is made of the same snap pieces,
// placed on a grid of 1.5 m cells with 3.0 m storeys (taller storeys in multiples of 1.5 m are allowed, e.g. 4.5 m shop floors).
//
//   PIECES      what can be placed: walls with or without openings (on a cell EDGE), posts (on a grid VERTEX, added automatically),
//               floors / ceilings (on a CELL, merged into slabs), stairs (3 cells), attachments (balconies, canopies, AC units, signs:
//               hung on the outside of an edge), props (any kit part at any position).
//   STYLES      how a piece looks: wall materials and tints outside and inside, plinth, window frames, reveal depth, floor finish.
//               A piece is drawn in a style, so 15 wall pieces x 30 styles give 450 different walls.
//   BLUEPRINT   one building (or one yard): a grid of cells per level with walls on edges, floors, stairs, attachments, a roof.
//   GENERATORS  turn a footprint mask from the map + storeys + use into a blueprint (one per building type; see fam_*.js).
//   assemble()  blueprint -> geometry (geo.js G) + a structure list the game uses for collision, doors, windows and damage.
//
// Grid frame of a blueprint: cell (i, j) covers x in [i*CELL, (i+1)*CELL], z in [j*CELL, (j+1)*CELL]; y up; level k floor at
// bp.base + sum of the heights of the levels below. Edge records: [i, j, axis]: axis 0 runs along +x from vertex (i, j) to (i+1, j);
// axis 1 runs along +z from vertex (i, j) to (i, j+1). `face` says where the OUTSIDE is: +1 = the positive side (+z for axis 0,
// +x for axis 1), -1 = the negative side, 0 = an interior partition (inside on both sides).
// When placed in the city the grid is centred on the building and +z (row nz) is the street side.
import { M, RNG, hex } from './geo.js';
import { windowUnit, grille, acUnit, balcony as balconyFn, FRAME_COLS, DOOR_COLS, glassTint, pickGlass, GLASS } from './bld.js';
import { doorPartName, doorFrame, lightSwitch, windowBoards, DOOR_COLOURS, WICKET, wicketFits } from './doors.js';
import { furnishLevel } from './furnish.js';

export const CELL = 1.5, STOREY = 3.0, WT = 0.25, SLAB = 0.22;
// Stairs: risers at most 0.19 m, treads at least 0.28 m. A 3.0 m storey needs a flight 3 cells long; a 4.5 m storey needs 5.
export const RISE = 0.19, GOING = 0.28;
export function stairCells(h) { return Math.max(3, Math.ceil(Math.ceil(h / RISE) * GOING / CELL - 1e-6)); }
export const PIECES = {}, STYLES = {}, GENERATORS = {};

// ------------------------------------------------------------------------------------------------ registration
// defPiece(name, { type: 'wall' | 'att' | 'prop', lods: 1..3, cells: 1, player: true, meta... }, build)
//   wall   build(g, lod, c): edge frame — x 0..CELL along the edge (0..cells*CELL for meta.cells > 1: the piece then covers that many
//          edges, placed on the first one, running in +i for axis 0 and +j for axis 1; c.cells tells the piece its width), y 0..c.h, wall centred on z = 0, OUTSIDE (front) at z = +WT/2.
//          Draw x from 0 to CELL; neighbours meet flush, and a post is added where walls turn a corner or meet in a T. c = { style, h, R, seed, outside (bool: front faces outdoors),
//          ground (level 0), top (top level), level, bp }. Use the drawing helpers below so every style works.
//   att    build(g, lod, c): same frame; draw at z >= +WT/2 (in front of the outside face).
// meta.open: 'door' | 'window' | 'opening' | null — what the game treats the edge as; meta.door: [u0, u1] door opening along x (a leaf
// part is added by the assembler and can later be animated); meta.blocks: false for railings / low walls the player can vault.
export function defPiece(name, meta, build) { if (PIECES[name]) throw new Error('duplicate piece ' + name); PIECES[name] = { name, type: 'wall', lods: 2, player: true, ...meta, build }; }
// defStyle(name, { ext, extTint, int, intTint, plinth, plinthTint, plinthH, trim, trimTint, frames, reveal, floor, floorTint, ceil,
//                  window: { w, h, sill } (default opening for 'win'), glassLit, family })
export function defStyle(name, s) { if (STYLES[name]) throw new Error('duplicate style ' + name); STYLES[name] = { name, ...STYLE_DEFAULT, ...s }; }
// defGenerator(name, { use: { struct: [...], kinds: [...], levels: [min, max], cells: [minArea, maxArea], weight }, gen(spec) -> blueprint })
// spec = { nx, nz, mask (Uint8Array nx*nz, 1 = inside the footprint, index i + j*nx), levels, kind, struct, seed, shop (street front is
// commercial), name }. Return null to decline (the next matching generator is tried).
export function defGenerator(name, d) { if (GENERATORS[name]) throw new Error('duplicate generator ' + name); GENERATORS[name] = { name, weight: 1, ...d }; }

const STYLE_DEFAULT = {
  ext: 'plaster', extTint: [1, 1, 1], int: 'plaster_white', intTint: [1.05, 1.03, 1.0], plinth: 'plaster_worn', plinthTint: hex(0x6b3a30), plinthH: 0.6,
  trim: 'concrete', trimTint: [1, 1, 1], frames: FRAME_COLS, reveal: 0.13, floor: 'wood', floorTint: [1, 1, 1], ceil: 'plaster_white',
  window: { w: 1.1, h: 1.45, sill: 0.9 }, glassLit: 0.07, door: 'metal_paint', doorTints: DOOR_COLS,
};

// ------------------------------------------------------------------------------------------------ drawing helpers for wall pieces
// A wall slab from x0 to x1, y0 to y1 with rectangular holes [[u0, u1, v0, v1], ...] (non-overlapping), outside face in the style's
// exterior material when c.outside, otherwise interior on both faces; reveals run through the full thickness.
// Holes of the last wall pieces built (the assembler reads them to know where a window opening is)
export const HOLES = [];
export function wallSlab(g, lod, c, holes = [], o = {}) {
  for (const h of holes) HOLES.push(h);
  const S = c.style, x0 = o.x0 ?? 0, x1 = o.x1 ?? CELL, y0 = o.y0 ?? 0, y1 = o.y1 ?? c.h, t = o.t ?? WT;
  const fm = c.outside ? S.ext : S.int, ft = c.outside ? S.extTint : S.intTint, bm = S.int, bt = S.intTint;
  const zf = t / 2, zb = -t / 2;
  const rects = (u0, u1, v0, v1) => {          // rectangle minus holes, as a list of rectangles
    let out = [[u0, u1, v0, v1]];
    for (const [a0, a1, b0, b1] of holes) {
      const nxt = [];
      for (const [p0, p1, q0, q1] of out) {
        if (a1 <= p0 || a0 >= p1 || b1 <= q0 || b0 >= q1) { nxt.push([p0, p1, q0, q1]); continue; }
        if (a0 > p0) nxt.push([p0, a0, q0, q1]); if (a1 < p1) nxt.push([a1, p1, q0, q1]);
        const m0 = Math.max(p0, a0), m1 = Math.min(p1, a1); if (b0 > q0) nxt.push([m0, m1, q0, b0]); if (b1 < q1) nxt.push([m0, m1, b1, q1]);
      }
      out = nxt;
    }
    return out;
  };
  const plH = c.outside && c.ground && S.plinth && !o.noPlinth ? Math.min(S.plinthH, y1) : 0;
  for (const [a, b, p, q] of rects(x0, x1, y0, y1)) {
    if (plH > p) { const top = Math.min(plH, q); g.box(S.plinth, a, p, zf, b, top, zf + 0.025, { only: 'Z', color: S.plinthTint, uvo: [c.u0 || 0, 0] }); if (top < q) g.box(fm, a, top, zf - 0.01, b, q, zf, { only: 'Z', color: ft, uvo: [c.u0 || 0, c.v0 || 0] }); }
    else g.box(fm, a, p, zf - 0.01, b, q, zf, { only: 'Z', color: ft, uvo: [c.u0 || 0, c.v0 || 0] });
    if (!o.noBack && (!lod || !c.outside)) g.box(bm, a, p, zb, b, q, zb + 0.01, { only: 'z', color: bt });
  }
  if (plH && !lod) {                                   // plinth ledge, interrupted by every opening that reaches below it (doors)
    let segs = [[x0, x1]];
    for (const [a0, a1, b0] of holes) if (b0 < plH + 0.04) segs = segs.flatMap(([u, v]) => (a1 <= u || a0 >= v ? [[u, v]] : [[u, a0], [a1, v]].filter(([p0, p1]) => p1 - p0 > 0.01)));
    for (const [u, v] of segs) g.box(S.trim, u, plH, zf, v, plH + 0.04, zf + 0.04, { skip: 'z', color: S.trimTint });
  }
  if (lod >= 1) return;                              // reveals only up close; beyond ~130 m a hole reads fine without them
  for (const [a0, a1, b0, b1] of holes) {             // reveals: outer half exterior material, inner half interior
    const zm = 0;
    for (const [zA, zB, m, tt] of [[zm, zf, fm, ft], [zb, zm, bm, bt]]) {
      g.box(m, a0 - 0.02, b0, zA, a0, b1, zB, { only: 'X', color: tt }); g.box(m, a1, b0, zA, a1 + 0.02, b1, zB, { only: 'x', color: tt });
      g.box(m, a0, b1, zA, a1, b1 + 0.02, zB, { only: 'y', color: tt }); if (b0 > y0 + 1e-3) g.box(m, a0, b0 - 0.02, zA, a1, b0, zB, { only: 'Y', color: tt });
    }
  }
}
// glazing in a hole; z of the glass = outside face minus the style's reveal. Glass gets a back face so it reads from inside too.
export function glaze(g, lod, c, u0, u1, v0, v1, o = {}) {
  const S = c.style, R = c.R, z = WT / 2 - (o.reveal ?? S.reveal);
  const gk = o.glass || pickGlass(R, S.glassLit);
  if (lod > 1) { g.box('glass', u0, v0, WT / 2 - 0.02, u1, v1, WT / 2 - 0.01, { only: 'Z', fit: true }); return; }
  windowUnit(g, R, u0, u1, v0, v1, z, { lod, plain: o.plain, frameCol: o.frameCol || R.pick(S.frames), sill: c.outside && !lod && o.sill !== false, glass: gk, split: o.split });
  if (!lod) g.box('glass_in', u0, v0, z - 0.04, u1, v1, z - 0.03, { only: 'z', color: [0.6, 0.62, 0.62] });
}

// ------------------------------------------------------------------------------------------------ core pieces
const WIN = (c) => { const w = c.style.window; return [CELL / 2 - w.w / 2, CELL / 2 + w.w / 2, w.sill, Math.min(c.h - 0.35, w.sill + w.h)]; };
defPiece('wall', { cells: 1 }, (g, lod, c) => wallSlab(g, lod, c));
defPiece('win', { open: 'window' }, (g, lod, c) => { const h = WIN(c); wallSlab(g, lod, c, [h]); glaze(g, lod, c, ...h, {}); if (c.outside && c.ground && c.R.chance(c.style.grilles ?? 0.7)) { c.grille = true; if (!lod) grille(g, c.R, h[0], h[1], h[2], h[3], WT / 2 + 0.03); } });   // c.grille: nobody climbs through (window record)
defPiece('win_hole', { open: 'window', hole: true }, (g, lod, c) => wallSlab(g, lod, c, [WIN(c)]));   // bare opening of an unfinished building (a window with no glass: counts as broken)
defPiece('win_small', { open: 'window' }, (g, lod, c) => { const h = [CELL / 2 - 0.4, CELL / 2 + 0.4, Math.max(1.2, c.h - 1.6), c.h - 0.5]; wallSlab(g, lod, c, [h]); glaze(g, lod, c, ...h, { plain: true }); });
defPiece('win_tall', { open: 'window' }, (g, lod, c) => { const h = [0.25, CELL - 0.25, 0.5, c.h - 0.35]; wallSlab(g, lod, c, [h]); glaze(g, lod, c, ...h, {}); });
defPiece('win_band', { open: 'window' }, (g, lod, c) => { const h = [WT / 2, CELL - WT / 2, 0.9, c.h - 0.5]; wallSlab(g, lod, c, [h]); glaze(g, lod, c, ...h, { split: 0.5 }); });   // ribbon windows: neighbours join
defPiece('door', { open: 'door', door: [0.25, 1.25] }, (g, lod, c) => { wallSlab(g, lod, c, [[0.25, 1.25, 0, 2.1]]); if (c.outside && !lod) g.box(c.style.trim, 0.15, 2.1, WT / 2, 1.35, 2.22, WT / 2 + 0.06, { skip: 'z', color: c.style.trimTint }); });
defPiece('door_glass', { open: 'door', door: [0.15, 1.35] }, (g, lod, c) => { wallSlab(g, lod, c, [[0.15, 1.35, 0, 2.6]]); glaze(g, lod, c, 0.15, 1.35, 2.15, 2.6, { plain: true, sill: false }); });
defPiece('opening', { open: 'opening' }, (g, lod, c) => wallSlab(g, lod, c, [[0.2, 1.3, 0, 2.15]]));
defPiece('arch', { open: 'opening' }, (g, lod, c) => {          // round-headed opening, drawn as a wall with a stepped arch
  const r = 0.55, cx = CELL / 2, sp = Math.min(c.h - 0.4, 2.3); wallSlab(g, lod, c, [[cx - r, cx + r, 0, sp]]);
  const n = lod ? 3 : 7, S = c.style;
  for (let i = 0; i < n; i++) { const a0 = Math.PI * i / n, a1 = Math.PI * (i + 1) / n; const xa = Math.cos(a0) * r, xb = Math.cos(a1) * r, ya = Math.sin(a0) * r, yb = Math.sin(a1) * r;
    for (const s of [1, -1]) { const zz = s * WT / 2, m = s > 0 && c.outside ? S.ext : S.int, t = s > 0 && c.outside ? S.extTint : S.intTint;
      g.quad(m, [cx + (s > 0 ? xa : xb), sp - r + (s > 0 ? ya : yb), zz], [cx + (s > 0 ? xb : xa), sp - r + (s > 0 ? yb : ya), zz], [cx + (s > 0 ? xb : xa), sp, zz], [cx + (s > 0 ? xa : xb), sp, zz], { color: t }); }
    if (!lod) g.quad(S.ext, [cx + xb, sp - r + yb, -WT / 2], [cx + xa, sp - r + ya, -WT / 2], [cx + xa, sp - r + ya, WT / 2], [cx + xb, sp - r + yb, WT / 2], { color: S.extTint }); }
});
defPiece('shop', { open: 'door', door: [0.25, 1.25] }, (g, lod, c) => {           // full-width shop glazing on a ground floor; the fascia is an attachment
  const top = Math.min(c.h - 0.5, 3.0); wallSlab(g, lod, c, [[WT / 2, CELL - WT / 2, 0.3, top]]); glaze(g, lod, c, WT / 2, CELL - WT / 2, 0.3, top, { plain: true, reveal: 0.08, sill: false, glass: c.R.chance(0.7) ? 'glass' : 'glass_lit' });
  if (!lod) g.box(c.style.plinth, WT / 2, 0, WT / 2 - 0.1, CELL - WT / 2, 0.3, WT / 2 + 0.02, { skip: 'yz', color: c.style.plinthTint });
});
defPiece('balcony_door', { open: 'door', door: [0.15, 0.85] }, (g, lod, c) => { const h = [[0.15, 0.85, 0, 2.15], [0.95, 1.38, 0.9, 2.15]]; wallSlab(g, lod, c, h); glaze(g, lod, c, ...h[0], { plain: true, sill: false }); glaze(g, lod, c, ...h[1], { plain: true }); });
defPiece('half', { blocks: false }, (g, lod, c) => wallSlab(g, lod, c, [], { y1: 1.0 }));          // low wall / parapet of a terrace (vaultable)
defPiece('rail', { blocks: false, lods: 2 }, (g, lod, c) => {                                         // steel railing 1.1 m
  const col = c.style.railTint || [0.08, 0.08, 0.09];
  g.bar('metal_paint', [WT / 2, 1.1, 0], [CELL - WT / 2, 1.1, 0], 0.025, 0.025, { seg: 4, color: col }); if (lod) { g.box('metal_paint', WT / 2, 0.1, -0.01, CELL - WT / 2, 1.1, 0.01, { only: 'Zz', color: col }); return; }
  for (let x = WT / 2 + 0.06; x < CELL - WT / 2; x += 0.13) g.box('metal_paint', x - 0.01, 0.05, -0.01, x + 0.01, 1.1, 0.01, { color: col }); g.bar('metal_paint', [WT / 2, 0.08, 0], [CELL - WT / 2, 0.08, 0], 0.02, 0.02, { seg: 4, color: col });
});
defPiece('parapet', { blocks: false, player: true }, (g, lod, c) => {                                // roof parapet: c.h is ignored, 0.6 m high with a coping
  wallSlab(g, lod, c, [], { y1: 0.55, noPlinth: true }); g.box(c.style.trim, 0, 0.55, -WT / 2 - 0.05, CELL, 0.62, WT / 2 + 0.06, { skip: 'xX', color: c.style.trimTint });
});
// attachments (outside face)
defPiece('balcony', { type: 'att', lods: 2 }, (g, lod, c) => { g.push(M.translate(0, 0, WT / 2)); balconyFn(g, c.R, -0.6, CELL + 0.6, 0, { lod, h: c.h, kind: c.opt?.kind || 'random' }); g.pop(); });
defPiece('ac', { type: 'att', lods: 1 }, (g, lod, c) => acUnit(g, c.R, c.R.range(0.2, 0.5), c.R.range(0.1, 0.5) + (c.opt?.y ?? 0), WT / 2, lod));
defPiece('canopy', { type: 'att', lods: 2 }, (g, lod, c) => {        // flat concrete entrance canopy on two posts
  g.box(c.style.trim, -0.4, 2.45, WT / 2, CELL + 0.4, 2.6, WT / 2 + 1.5, { color: c.style.trimTint });
  if (!lod) for (const x of [-0.3, CELL + 0.3]) g.cyl('metal_paint', x, WT / 2 + 1.4, 0, 2.45, 0.035, 0.035, { seg: 5, color: [0.25, 0.25, 0.25] });
});
defPiece('fascia', { type: 'att', lods: 2 }, (g, lod, c) => {        // shop fascia band with a sign from the atlas (c.opt.sign = atlas index)
  const top = Math.min(c.h, 3.0) + 0.85; g.box('metal_paint', 0, top - 0.85, WT / 2, CELL, top, WT / 2 + 0.12, { color: c.opt?.tint || [0.08, 0.08, 0.09] });
  if (c.opt?.sign != null) { const [u0, v0, u1, v1] = c.opt.uv; g.quad('sign', [c.opt.a, top - 0.75, WT / 2 + 0.125], [c.opt.b, top - 0.75, WT / 2 + 0.125], [c.opt.b, top - 0.75 + (c.opt.b - c.opt.a) / 4, WT / 2 + 0.125], [c.opt.a, top - 0.75 + (c.opt.b - c.opt.a) / 4, WT / 2 + 0.125], { uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] }); }
});

// ------------------------------------------------------------------------------------------------ blueprint
// bp = { nx, nz, style, base (floor height of level 0 above ground, default 0.15), levels: [{ h, floor (Uint8Array nx*nz or null = no floor),
//        walls: [[i, j, axis, face, piece, style?, opt?]], att: [[i, j, axis, face, piece, opt?]], stairs: [[i, j, dir]] }],
//        roofMask (cells the roof covers; default the top level's floor),
//        roof: { type: 'flat' | 'gable' | 'hip' | 'mono' | 'none', mat, tint, pitch (rise per metre, 0.45), overhang, parapet (bool) },
//        props: [[part, x, y, z, yaw, scale?, tint?]], draw: (g, lod) => {} (free geometry in the grid frame, e.g. domes, extra roofs;
//        called at every detail level including 2 — draw only silhouettes there), seed }
// stairs: [i, j, dir, cells?] a straight flight from level k to k+1 starting at cell (i, j) and running `cells` cells in direction dir
// (0 +x, 1 +z, 2 -x, 3 -z); cells defaults to stairCells(level height): 3 for 3.0 m, 5 for 4.5 m. Leave those cells open on level k+1.
export function newBlueprint(nx, nz, style, levels = 1, h = STOREY) {
  return { nx, nz, style, base: 0.15, levels: Array.from({ length: levels }, () => ({ h, floor: new Uint8Array(nx * nz), walls: [], att: [], stairs: [] })), roof: { type: 'flat', parapet: true }, props: [], seed: 1 };
}
// Walls around a cell mask: exterior walls on every edge between inside and outside, with the piece chosen by pick(i, j, axis, face, side)
// where side = 'front' (+z), 'back' (-z), 'left' (-x), 'right' (+x). Returns the walls added.
export function perimeter(level, nx, nz, mask, pick) {
  const at = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? mask[i + j * nx] : 0); const out = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) { const a = at(i, j - 1), b = at(i, j); if (a !== b) { const face = a ? 1 : -1; const p = pick(i, j, 0, face, face > 0 ? 'front' : 'back'); if (p) out.push([i, j, 0, face, p]); } }
  for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) { const a = at(i - 1, j), b = at(i, j); if (a !== b) { const face = a ? 1 : -1; const p = pick(i, j, 1, face, face > 0 ? 'right' : 'left'); if (p) out.push([i, j, 1, face, p]); } }
  level.walls.push(...out); return out;
}
// Largest rectangles covering a mask (greedy), for slabs and roofs: [[i0, j0, i1, j1], ...] exclusive ends.
// Pieces players removed (public/src/build.js, server/game/build.go): bp.gone = { 'fK:i:j': floor cell of level K, 'sK:i:j': the stair
// flight starting at cell (i, j) on level K, roof: the whole roof }. Only drawing and physics skip them; the blueprint itself (and so
// the furniture placed from it) stays as generated.
export function floorMask(bp, k, mask) {
  if (!mask || !bp.gone) return mask; let out = null;
  for (const key in bp.gone) { if (key[0] !== 'f') continue; const [kk, i, j] = key.slice(1).split(':').map(Number); if (kk !== k || i < 0 || j < 0 || i >= bp.nx || j >= bp.nz) continue; if (!out) out = mask.slice(); out[i + j * bp.nx] = 0; }
  return out || mask;
}
const stairGone = (bp, k, i, j) => !!(bp.gone && bp.gone['s' + k + ':' + i + ':' + j]);
const roofGone = (bp) => !!(bp.gone && bp.gone.roof);
export function rects(nx, nz, mask) {
  const m = Uint8Array.from(mask); const out = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!m[i + j * nx]) continue;
    let i1 = i; while (i1 < nx && m[i1 + j * nx]) i1++;
    let j1 = j + 1; for (; j1 < nz; j1++) { let ok = true; for (let k = i; k < i1; k++) if (!m[k + j1 * nx]) { ok = false; break; } if (!ok) break; }
    for (let jj = j; jj < j1; jj++) for (let k = i; k < i1; k++) m[k + jj * nx] = 0;
    out.push([i, j, i1, j1]);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ assembler
const edgeMatrix = (i, j, axis, face, y, n = 1) => {
  // place the edge frame (x along the edge, +z = outside) on the run of n edges starting at (i, j, axis), facing `face`
  const x = i * CELL, z = j * CELL, L = n * CELL;
  if (axis === 0) return face >= 0 ? M.translate(x, y, z) : M.mul(M.translate(x + L, y, z), M.rotY(Math.PI));
  return face >= 0 ? M.mul(M.translate(x, y, z + L), M.rotY(Math.PI / 2)) : M.mul(M.translate(x, y, z), M.rotY(-Math.PI / 2));
};
// Far detail: the outline of every level extruded as plain walls in the exterior colour, dark window bands, and the roof.
function shell(g, bp) {
  const S0 = STYLES[bp.style] || STYLES.plaster_cream; let y = bp.base ?? 0.15; const nx = bp.nx, nz = bp.nz;
  for (const L of bp.levels) {
    if (!L.floor) { y += L.h; continue; }
    const lv = { walls: [] }; perimeter(lv, nx, nz, L.floor, () => 'x');
    // merge collinear edge runs into one quad each
    const groups = new Map();
    for (const w of lv.walls) { const k = w[2] + ':' + w[3] + ':' + (w[2] ? w[0] : w[1]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); }
    for (const ws of groups.values()) {
      ws.sort((a, b) => (a[2] ? a[1] - b[1] : a[0] - b[0])); let s0 = null, prev = null;
      const flush = (a, b) => {
        const w = ws[0], n = b - a;
        g.push(edgeMatrix(w[2] ? w[0] : a, w[2] ? a : w[1], w[2], w[3], y, n));
        g.box(S0.ext, 0, 0, WT / 2 - 0.01, n * CELL, L.h, WT / 2, { only: 'Z', color: S0.extTint });
        if (L.h >= 2.6) g.box('glass', 0.1, 0.95, WT / 2 + 0.002, n * CELL - 0.1, Math.min(L.h - 0.5, 2.3), WT / 2 + 0.003, { only: 'Z', color: [0.55, 0.55, 0.55], fit: true });
        g.pop();
      };
      for (const w of ws) { const t = w[2] ? w[1] : w[0]; if (s0 === null) s0 = t; else if (t !== prev + 1) { flush(s0, prev + 1); s0 = t; } prev = t; }
      if (s0 !== null) flush(s0, prev + 1);
    }
    y += L.h;
  }
  const tm = bp.roofMask || (bp.levels.length ? bp.levels[bp.levels.length - 1].floor : null);
  if (tm && bp.roof && bp.roof.type !== 'none' && !roofGone(bp)) roof(g, { ...bp, roof: { ...bp.roof, parapet: false } }, tm, y, S0, 2);
  drawTerraces(g, bp, 2);
  if (bp.draw) bp.draw(g, 2);          // extra roofs, domes, minarets: the generator's own geometry is drawn at far detail too (keep its lod 2 branch light)
  return { walls: [], doors: [], floors: [], top: y };
}
// assemble(g, bp, lod) draws the blueprint into g in the grid frame (origin at grid vertex (0, 0)). Returns the structure record:
// { walls: [[x0, z0, x1, z1, level, piece, open]], doors: [[x, z, yaw, width, level]], floors: [[level, y, i0, j0, i1, j1]], top }
// ---------------------------------------------------------------- rooms and room lights
// Rooms of a level: cells joined across edges that carry no wall (openings, arches, rails and half walls join). A stairwell
// opening from the level below counts as floor. Every room of 2+ cells gets a ceiling lamp; whether it was left on when the
// city emptied is decided per room from the seed (about 1 in 9; stairwells more often). Cached on the blueprint.
const OPEN_PIECES = new Set(['opening', 'arch', 'rail', 'half']);
// All levels bottom-up: the basement (bp.basement, added after generation by addBasement) under bp.levels. Family code keeps
// seeing bp.levels / bp.base unchanged; the assembler, rooms, lights and furniture use this list.
export function allLevels(bp) { return bp.basement ? (bp._lv || (bp._lv = [bp.basement, ...bp.levels])) : bp.levels; }
export const groundIndex = (bp) => (bp.basement ? 1 : 0);
export const baseY = (bp) => (bp.base ?? 0.15) - (bp.basement ? bp.basement.h : 0);
export const ROOM_ON = 0.11, STAIR_ON = 0.3;
function stairCellsOf(L, nx, out) {
  for (const [i, j, dir, n] of L.stairs || []) {
    const len = n || stairCells(L.h);
    for (let d = 0; d < len; d++) {
      const ci = dir === 0 ? i + d : dir === 2 ? i - d : i, cj = dir === 1 ? j + d : dir === 3 ? j - d : j;
      if (ci >= 0 && ci < nx && cj >= 0) out.add(ci + cj * nx);
    }
  }
}
// Entrances must open into space: no interior wall may meet an exterior door between its cells (a two-cell entrance with a
// partition on its centre line), and a solid wall standing right in front of an entrance gets a door. Applied once per blueprint,
// before rooms are built, for every family.
export function fixEntrances(bp) {
  if (bp._entr) return; bp._entr = true; const { nx, nz } = bp;
  fixStairs(bp);
  for (const L of allLevels(bp)) {
    const doorCells = new Map(), hall = new Map();                 // inside cell -> inward step; hall cells -> entrance id + depth
    let eid = 0;
    for (const [i, j, axis, face, piece] of L.walls) { const P = PIECES[piece]; if (!P || face === 0 || (P.open !== 'door' && P.open !== 'opening')) continue;
      const n = Math.max(1, P.cells || 1); eid++;
      for (let t = 0; t < n; t++) { const ei = axis ? i : i + t, ej = axis ? j + t : j;
        // inside = the side with floor; face +1 means the -j / -i side is inside (see roomBehind)
        const [ci, cj, di, dj] = axis === 0 ? (face > 0 ? [ei, ej - 1, 0, -1] : [ei, ej, 0, 1]) : (face > 0 ? [ei - 1, ej, -1, 0] : [ei, ej, 1, 0]);
        if (ci >= 0 && cj >= 0 && ci < nx && cj < nz) doorCells.set(ci + ',' + cj, [di, dj]);
        // wide entrances (2+ cells) get an entrance hall two rows deep; single doors only their own cell
        for (let d = 0; d < (n >= 2 ? 2 : 1); d++) { const hi = ci + di * d, hj = cj + dj * d; if (hi >= 0 && hj >= 0 && hi < nx && hj < nz && !hall.has(hi + "," + hj)) hall.set(hi + "," + hj, eid * 10 + d); } } }
    if (!doorCells.size) continue;
    L.walls = L.walls.filter(([i, j, axis, face]) => {
      if (face !== 0) return true;
      const a = axis === 0 ? [i, j - 1] : [i - 1, j], b = [i, j];
      const ha = hall.get(a.join(',')), hb = hall.get(b.join(','));
      return !(ha !== undefined && ha === hb);                          // both sides in the same row of one entrance hall: remove
    });
    for (const w of L.walls) {                                        // the wall facing the entrance one cell in
      if (w[3] !== 0) continue; const P = PIECES[w[4]]; if (!P || P.open) continue; const [i, j, axis] = w;
      for (const [key, [di, dj]] of doorCells) { const [ci, cj] = key.split(',').map(Number);
        const facing = axis === 0 ? (dj !== 0 && i === ci && j === (dj > 0 ? cj + 1 : cj)) : (di !== 0 && j === cj && i === (di > 0 ? ci + 1 : ci));
        if (facing && PIECES.door) { w[4] = 'door'; break; } }
    }
  }
}
// Stairs must be walkable. Per flight: interior walls across it are removed, on its own level and on the level above (they would
// stand over the slab opening); an interior wall closing the foot becomes an opening unless the first step is reachable from a
// side; an interior wall of the level above closing the head becomes an opening. Exterior walls are never touched.
const passable = (P) => !P || P.open === 'opening' || P.open === 'door' || P.name === 'arch';
function wallOn(L, ax, ei, ej) {
  for (let q = 0; q < L.walls.length; q++) { const [wi, wj, wa, , p] = L.walls[q]; if (wa !== ax) continue; const m = Math.max(1, (PIECES[p] && PIECES[p].cells) || 1);
    if (ax ? wi === ei && ej >= wj && ej < wj + m : wj === ej && ei >= wi && ei < wi + m) return q; }
  return -1;
}
function fixStairs(bp) {
  const LV = allLevels(bp), nx = bp.nx, nz = bp.nz;
  const inside = (L, i, j) => i >= 0 && j >= 0 && i < nx && j < nz && L.floor && L.floor[i + j * nx];
  for (let k = 0; k < LV.length; k++) {
    const L = LV[k], U = LV[k + 1], own = new Set(); stairCellsOf(L, nx, own);
    for (const [i, j, dir, n] of L.stairs || []) {
      const len = n || stairCells(L.h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
      const cell = (d) => [i + dx * d, j + dz * d];
      const edge = (d) => { const [ci, cj] = cell(d); return dx > 0 ? [1, ci, cj] : dx < 0 ? [1, ci + 1, cj] : dz > 0 ? [0, ci, cj] : [0, ci, cj + 1]; };   // between cell d-1 and d
      const blocking = (Lv, e) => { const q = wallOn(Lv, ...e); if (q < 0) return null; const w = Lv.walls[q]; return passable(PIECES[w[4]]) ? null : { q, w, single: Math.max(1, PIECES[w[4]]?.cells || 1) === 1 }; };
      for (const Lv of U ? [L, U] : [L]) for (let d = 1; d < len; d++) { const b = blocking(Lv, edge(d)); if (b && b.w[3] === 0 && b.single) Lv.walls.splice(b.q, 1); }
      const foot = blocking(L, edge(0)), [fi, fj] = cell(0);
      if (foot && foot.w[3] === 0 && foot.single && inside(L, fi - dx, fj - dz)) {
        const sides = dx ? [[0, fi, fj, fi, fj - 1], [0, fi, fj + 1, fi, fj + 1]] : [[1, fi, fj, fi - 1, fj], [1, fi + 1, fj, fi + 1, fj]];
        const reach = sides.some(([ax, ei, ej, ni, nj]) => inside(L, ni, nj) && !own.has(ni + nj * nx) && !blocking(L, [ax, ei, ej]));
        if (!reach) foot.w[4] = 'opening';
      }
      if (U) { const head = blocking(U, edge(len)); if (head && head.w[3] === 0 && head.single) head.w[4] = 'opening'; }
    }
  }
}
export function levelRooms(bp, k) {
  fixEntrances(bp);
  const cache = bp._rooms || (bp._rooms = []); if (cache[k]) return cache[k];
  const { nx, nz } = bp, LV = allLevels(bp), L = LV[k], N = nx * nz;
  const inside = new Uint8Array(N); if (L.floor) inside.set(L.floor.subarray ? L.floor.subarray(0, N) : L.floor);
  const stairs = new Set(); stairCellsOf(L, nx, stairs); if (k > 0) stairCellsOf(LV[k - 1], nx, stairs);
  for (const c of stairs) if (c < N) inside[c] = 1;
  const blocked = new Set();
  for (const [i, j, axis, face, piece] of L.walls) {
    const P = PIECES[piece]; if (!P || OPEN_PIECES.has(P.name) || P.blocks === false) continue; const n = Math.max(1, P.cells || 1);
    for (let t = 0; t < n; t++) blocked.add(axis === 0 ? 'h' + (i + t) + ',' + j : 'v' + i + ',' + (j + t));
  }
  const id = new Int32Array(N).fill(-1), rooms = [];
  for (let c0 = 0; c0 < N; c0++) {
    if (!inside[c0] || id[c0] >= 0) continue;
    const r = { cells: [], stair: false }; const q = [c0]; id[c0] = rooms.length;
    while (q.length) {
      const c = q.pop(), i = c % nx, j = (c - i) / nx; r.cells.push(c); if (stairs.has(c)) r.stair = true;
      const nb = [[i + 1, j, 'v' + (i + 1) + ',' + j], [i - 1, j, 'v' + i + ',' + j], [i, j + 1, 'h' + i + ',' + (j + 1)], [i, j - 1, 'h' + i + ',' + j]];
      for (const [a, b, e] of nb) { if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const d = a + b * nx; if (!inside[d] || id[d] >= 0 || blocked.has(e)) continue; id[d] = rooms.length; q.push(d); }
    }
    let sx = 0, sz = 0; for (const c of r.cells) { sx += c % nx; sz += Math.floor(c / nx); } sx /= r.cells.length; sz /= r.cells.length;
    let best = r.cells[0], bd = 1e9; for (const c of r.cells) { const d = (c % nx - sx) ** 2 + (Math.floor(c / nx) - sz) ** 2; if (d < bd) { bd = d; best = c; } }
    r.lamp = best; const ov = bp.rooms && bp.rooms[k + ':' + rooms.length]; r.on = L.open ? false : ov !== undefined ? !!ov : r.cells.length >= 2 && RNG(((bp.seed >>> 0) * 2654435761 + k * 9176 + rooms.length * 131) >>> 0)() < (r.stair ? STAIR_ON : ROOM_ON);
    rooms.push(r);
  }
  return (cache[k] = { id, rooms });
}
// Ceiling lamps that are on, in blueprint coordinates: [[x, y, z, cells], ...] (y just under the ceiling)
export function roomLights(bp) {
  const out = [], LV = allLevels(bp); let y = baseY(bp);
  for (let k = 0; k < LV.length; k++) {
    const L = LV[k]; const { rooms } = levelRooms(bp, k);
    for (const r of rooms) if (r.on) { const i = r.lamp % bp.nx, j = (r.lamp - i) / bp.nx; out.push([(i + 0.5) * CELL, y + L.h - SLAB - 0.3, (j + 0.5) * CELL, r.cells.length]); }
    y += L.h;
  }
  return out;
}
// the room cell behind an outside wall edge (face +1: the -j / -i side is inside)
// shop signs on an outside piece glow only if the room behind has its light on (chain signs: retail_brand glows anyway)
function signRemap(remap0, on) {
  const R = (m) => (remap0 && remap0[m]) || m;
  return { ...(remap0 || {}), retail_brand: on ? R('retail_brand_on') : R('retail_brand'), sign: on ? R('mkt_sign_lit') : 'sign', mkt_sign_lit: on ? R('mkt_sign_lit') : 'sign', lamp_strip: on ? R('lamp_strip') : 'lamp_strip_off' };
}
function roomBehind(rm, nx, nz, i, j, axis, face) {
  const ci = axis === 1 && face > 0 ? i - 1 : i, cj = axis === 0 && face > 0 ? j - 1 : j;
  if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) return null; const r = rm.id[ci + cj * nx]; return r >= 0 ? rm.rooms[r] : null;
}

// ---------------------------------------------------------------- doors, switches, windows (interactive parts)
// Pieces whose leaf is a separate, swinging instance (doors.js). y0 = sill of the leaf, h = leaf height; the piece itself draws only
// the opening (and fittings), and skips its own baked leaf when c.noLeaf is set.
const LEAF = {
  door: (c, face) => ({ look: face === 0 || !c.ground ? 'wood' : 'metal', h: 2.08 }),
  door_glass: () => ({ look: 'glass', h: 2.12 }),
  balcony_door: () => ({ look: 'pvc', h: 2.12 }),
  house_door: () => ({ look: 'house', h: 2.12 }),
  apt9_entry: () => ({ look: 'metal', h: 2.22, double: true }),
  apt9_shop_door: () => ({ look: 'glass', h: 2.08, y0: 0.3 }),
  ind_door: () => ({ look: 'metal', h: 2.08 }),                                                   // fam_industrial: steel door, garage doors, gates, kiosk doors
  ind_gdoor: (c) => ({ look: 'metal', h: Math.min(2.25, c.h - 0.5) - 0.03, double: true }),
  ind_gate_swing: (c) => ({ look: 'metal', h: Math.min(4.2, c.h - 0.8) - 0.04, double: true }),
  ind_tpdoor: (c) => ({ look: 'metal', h: Math.min(2.3, c.h - 0.5) - 0.03, double: true }),
  nb_door: () => ({ look: 'glass', h: 2.12, double: true }),            // fam_newbuild entrances
  tower_door: () => ({ look: 'metal', h: 2.18, double: true }),
  nb_shop_door: () => ({ look: 'glass', h: 2.3, y0: 0.12, double: true }),
  hr_door: () => ({ look: 'glass', h: 2.5, double: true }),
};
export const SWITCH_Y = 1.15;
// the door opening of a piece along its edge: meta.doorSpan(opt, cells) when the generator sizes it (yard gates), else meta.door
export function doorSpan(P, opt, n) { return P.doorSpan ? P.doorSpan(opt || {}, n) : P.door; }
const mat3 = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
const yawOf = (m) => Math.atan2(-m[8], m[0]);
// the cells on the +z and -z side of an edge, as placed by edgeMatrix(i, j, axis, face || 1)
function sideCells(i, j, axis, face, nx, nz) {
  const A = axis === 0 ? [i, j - 1] : [i - 1, j], B = [i, j]; const ok = ([a, b]) => (a >= 0 && b >= 0 && a < nx && b < nz ? a + b * nx : -1);
  return (face || 1) >= 0 ? [ok(B), ok(A)] : [ok(A), ok(B)];
}

// part: 'all' (default), 'ext' (what is seen from outside: facades, ground floor, roof) or 'int' (upper floors, partitions, stairs).
// The world draws 'int' only near the camera. Collision records (walls, doors, floors) are returned complete for every part.
export function assemble(g, bp, lod = 0, part = 'all') {
  if (lod >= 2) return part === 'int' ? { walls: [], doors: [], floors: [], top: 0 } : shell(g, bp);
  const prevGlass = GLASS.lit; GLASS.lit = false;      // windows follow their room's light; glass drawn outside a room stays dark
  try { return assembleLevels(g, bp, lod, part); } finally { GLASS.lit = prevGlass; }
}
function assembleLevels(g, bp, lod, part) {
  fixEntrances(bp);
  const E = lod > 0 || part !== 'int', I = lod > 0 || part !== 'ext';
  const leaves = [], switches = [], windows = [], furniture = [], swDone = new Set();          // interactive parts, in the coordinates of g (tile-local in the world)
  const st = { walls: [], doors: [], floors: [], top: 0 }; const R0 = RNG(bp.seed >>> 0); const S0 = STYLES[bp.style] || STYLES.plaster_cream;
  const LV = allLevels(bp), G0 = groundIndex(bp);
  let y = baseY(bp); const nx = bp.nx, nz = bp.nz;
  // foundation / plinth block under the ground floor (a basement's walls take its place)
  const m0 = bp.levels[0] && bp.levels[0].floor;
  // down to the lowest terrain round the outline (bp.foot, from the tile builder); a basement's own walls show only their top 0.6 m
  // outside, so under a basement the block starts below that band
  const fd = Math.max(0.6, (bp.foot || 0) + 0.15);
  if (E && m0 && y > 0.05 && !bp.basement) for (const [i0, j0, i1, j1] of rects(nx, nz, m0)) g.box(S0.plinth, i0 * CELL, -fd, j0 * CELL, i1 * CELL, y, j1 * CELL, { skip: 'yY', color: S0.plinthTint });
  if (E && m0 && bp.basement && y - 0.6 > -fd) for (const [i0, j0, i1, j1] of rects(nx, nz, m0)) g.box(S0.plinth, i0 * CELL, -fd, j0 * CELL, i1 * CELL, y - 0.58, j1 * CELL, { skip: 'yY', color: S0.plinthTint });
  // over a canal: square columns from under the foundation down into the bed, a wider footing at the bottom, and the underside
  // of the foundation closed (seen from the water)
  if (E && bp.piers && bp.piers.length && !bp.basement) {
    const pc = [0.74, 0.73, 0.7];                      // plain cast concrete, like the map's bridge piers
    for (const [px, pz, pd] of bp.piers) {
      g.box('concrete', px - 0.18, -pd - 0.3, pz - 0.18, px + 0.18, -fd + 0.02, pz + 0.18, { skip: 'Y', color: pc });
      if (lod === 0) g.box('concrete', px - 0.3, -pd - 0.3, pz - 0.3, px + 0.3, -pd + 0.12, pz + 0.3, { skip: 'y', color: pc });
    }
    if (m0) for (const [i0, j0, i1, j1] of rects(nx, nz, m0)) g.box(S0.plinth, i0 * CELL, -fd, j0 * CELL, i1 * CELL, -fd + 0.01, j1 * CELL, { only: 'y', color: S0.plinthTint });
  }
  for (let k = 0; k < LV.length; k++) {
    const L = LV[k], top = k === LV.length - 1; const rm = levelRooms(bp, k);
    // floor slab with ceiling below
    if (L.floor && (lod === 0 || k === G0)) for (const [i0, j0, i1, j1] of rects(nx, nz, floorMask(bp, k, L.floor))) {
      const S = S0; if (k === G0 ? E : I) g.box(S.floor, i0 * CELL, y - 0.02, j0 * CELL, i1 * CELL, y, j1 * CELL, { only: 'Y', color: S.floorTint });
      if (k > 0 && lod < 2 && I) g.box(S.ceil, i0 * CELL, y - SLAB, j0 * CELL, i1 * CELL, y - SLAB + 0.01, j1 * CELL, { only: 'y' });
      st.floors.push([k, y, i0, j0, i1, j1]);
    }
    // walls
    const verts = new Map();
    for (const w of L.walls) {
      const [i, j, axis, face, piece, style, opt] = w; const P = PIECES[piece]; if (!P) continue; const S = STYLES[style] || S0;
      if (lod && face === 0) continue;                 // interiors are not seen from beyond the near ring
      const n = Math.max(1, P.cells || 1);              // multi-cell pieces span n edges in the +i (axis 0) or +j (axis 1) direction
      const h = P.name === 'parapet' ? 0.62 : (opt && opt.h) ?? P.h ?? L.h;          // a piece may have its own height (yard walls, railings): opt.h or meta.h
      const c = { style: S, h, R: RNG((bp.seed * 31 + i * 7919 + j * 104729 + axis * 13 + k * 1009) >>> 0), outside: face !== 0, ground: k === G0, top, level: k, bp, opt, u0: (axis ? j : i) * CELL, v0: y, cells: n };
      const em = edgeMatrix(i, j, axis, face || 1, y, n);
      const lf = P.door && LEAF[P.name] ? LEAF[P.name](c, face) : P.door && P.leafLook ? (typeof P.leafLook === 'function' ? P.leafLook(c, face) : P.leafLook) : null; if (lf) c.noLeaf = true;   // meta.leafLook: { look, h, y0?, double?, z?, zB?, lookB?, ci?, frame?, slide? } or a function (c, face) -> that (yard gates); zB: the second leaf's z, slide: a sliding leaf's run when open, roll: a roller shutter
      const DS = doorSpan(P, opt, n);                    // the opening along the edge: meta.doorSpan(opt, cells) or meta.door
      const wkey = k + ':' + i + ':' + j + ':' + axis, ws = P.open === 'window' && bp.windows ? bp.windows[wkey] : undefined;
      HOLES.length = 0;
      if (face === 0 ? I : E) {
        if (face !== 0) { const r = roomBehind(rm, nx, nz, i, j, axis, face); GLASS.lit = !!(r && r.on); }
        const remap0 = g.remap; if (face !== 0) g.remap = signRemap(remap0, GLASS.lit);
        // a smashed window, up close: the same window with only its glass changed (geo.js G._pane: panes drawn as boxes become
        // shards or go, curtains stay); glass drawn otherwise (arched panes) is remapped. Farther out the window keeps its look.
        const smashed = !lod && (ws === 'broken' || (ws && ws.broken)), pane0 = g.pane;
        if (smashed) {
          g.pane = { cleared: !!ws.cleared, remap: g.remap };
          const to = ws.cleared ? null : 'glass_broken';
          g.remap = { ...(g.remap || {}), glass: to, glass_curtain: to, glass_lit: to, glass_warm: to, glass_in: null, ...(ws.cleared ? { glass_broken: null } : {}) };
        }
        const tag0 = g.tag; if (g.tagPrefix !== undefined) g.tag = g.tagPrefix + 'w' + k + ':' + i + ':' + j + ':' + axis;    // piece id (tilebuild sets the building prefix)
        g.push(em); if (lod < 2 || P.type !== 'att') P.build(g, Math.min(lod, P.lods - 1), c);
        // the shared door frame around every swinging leaf, so all doors match
        if (lf && !lod && lf.frame !== false) doorFrame(g, lod, DS[0], DS[1], (lf.y0 || 0) + lf.h + 0.02, WT, (face === 0 ? S.intTint || [0.9, 0.88, 0.84] : (S.trimTint || [0.9, 0.88, 0.84])).map((v) => Math.min(0.85, v)), face !== 0);
        if (ws && ws.boards && HOLES.length) { const [u0, u1, v0, v1] = HOLES[0]; g.push(ws.boards > 0 ? M.translate(0, 0, 0) : M.rotY(Math.PI)); if (ws.boards > 0) windowBoards(g, u0, u1, v0, v1, WT / 2 + 0.07, bp.seed + i * 7 + j); else windowBoards(g, -u1, -u0, v0, v1, WT / 2 + 0.01, bp.seed + i * 7 + j); g.pop(); }   // outside boards sit in front of grilles and sills
        g.pop(); g.remap = remap0; g.pane = pane0; GLASS.lit = false; g.tag = tag0;
      }
      // interactive records (world coordinates of g): swinging leaves, window openings, light switches beside doorways
      if (lf && lod < 2) {
        const w = DS[1] - DS[0], ci = lf.ci != null ? lf.ci : (opt && opt.leafCol != null ? opt.leafCol : bp.seed + i * 3 + j * 5) % (DOOR_COLOURS[lf.look].length), y0 = lf.y0 || 0;   // opt.leafCol: the generator picks the leaf colour
        const lci = face === 0 && lf.ci == null ? 0 : ci;
        const pieceLeaf = (u, ww, mirror, look) => {
          const m = M.mul(g.m, M.mul(em, M.mul(M.translate(u, y0, (mirror && lf.zB != null ? lf.zB : lf.z) || 0), mirror ? M.rotY(Math.PI) : M.translate(0, 0, 0))));
          const r = { name: doorPartName(look, ww, lf.h, lci), p: mat3(m, 0, 0, 0), yaw: yawOf(m), sign: mirror ? -1 : 1, w: ww, h: lf.h, out: face !== 0 ? 1 : 0, key: wkey + (mirror ? 'b' : '') };
          if (lf.slide) r.slide = lf.slide;                  // a sliding leaf: open, it runs this far along its own x (tilebuild.js leafPose)
          if (lf.roll) r.roll = 1;                           // a roller shutter: open, it rolls up into its box (tilebuild.js leafPose)
          leaves.push(r);
          // a gate leaf with a wicket: the wicket is its own leaf (key + 'w'), hinged in the leaf at off = [x, y] of the leaf's frame;
          // pk: where along the leaf it is picked (past the wicket)
          if (look === 'gwicket' && wicketFits(ww, lf.h)) { const K = WICKET; r.pk = (K.x1 + ww) / 2; leaves.push({ name: doorPartName('gwdoor', K.x1 - K.x0, K.y1 - K.y0, lci), p: mat3(m, K.x0, K.y0, 0), yaw: r.yaw, sign: r.sign, w: K.x1 - K.x0, h: K.y1 - K.y0, out: r.out, key: wkey + 'w', parent: r.key, off: [K.x0, K.y0] }); }
        };
        if (lf.double && w > 1.15) { pieceLeaf(DS[0], w / 2, false, lf.look); pieceLeaf(DS[1], w / 2, true, lf.lookB || lf.look); } else pieceLeaf(DS[0], w, false, lf.look);
      }
      if (P.open === 'window' && face !== 0 && HOLES.length && lod < 2) {
        const [u0, u1, v0, v1] = HOLES[0]; const m = M.mul(g.m, em); const st0 = typeof ws === 'object' ? ws : { broken: ws === 'broken' };
        windows.push({ key: wkey, p: mat3(m, (u0 + u1) / 2, (v0 + v1) / 2, WT / 2), yaw: yawOf(m), w: u1 - u0, h: v1 - v0, broken: !!st0.broken || !!P.hole, boards: st0.boards || 0, grille: !!c.grille });
      }
      if ((P.open === 'door' || P.open === 'opening') && lod === 0) {
        const [cp, cm] = sideCells(i, j, axis, face, nx, nz); const u1 = P.door ? P.door[1] : 1.3, xs = u1 + 0.16 <= n * CELL - 0.04 ? u1 + 0.16 : (P.door ? P.door[0] : 0.2) - 0.16;
        for (const [cell, side] of [[cp, 1], [cm, -1]]) {
          if (cell < 0 || (face !== 0 && side > 0)) continue;              // outside walls: switch only on the inside face
          const ri = rm.id[cell]; if (ri < 0) continue; const r = rm.rooms[ri]; if (r.cells.length < 2 || swDone.has(k + ':' + ri)) continue; swDone.add(k + ':' + ri);
          const mm = M.mul(em, side > 0 ? M.translate(0, 0, 0) : M.mul(M.translate(xs, 0, 0), M.mul(M.rotY(Math.PI), M.translate(-xs, 0, 0))));
          if (I) { g.push(mm); lightSwitch(g, xs, SWITCH_Y, WT / 2, r.on); g.pop(); }
          const m = M.mul(g.m, mm); switches.push({ key: k + ':' + ri, p: mat3(m, xs, SWITCH_Y, WT / 2 + 0.01), yaw: yawOf(m), on: r.on });
        }
      }
      for (let t = 0; t <= n; t++) {
        const v = axis === 0 ? [i + t, j] : [i, j + t]; const key = v[0] + ',' + v[1]; const e = verts.get(key) || { out: false, n: 0, h: 0 };
        if (t > 0 && t < n) { e.inner = true; verts.set(key, e); continue; }      // inside a wide opening: never a post
        e.out ||= face !== 0; e.n++; e.ax = (e.ax || 0) | (1 << axis); e.h = Math.max(e.h, h); e.style = e.style || S; verts.set(key, e);
      }
      const x0 = i * CELL, z0 = j * CELL, x1 = axis ? x0 : x0 + n * CELL, z1 = axis ? z0 + n * CELL : z0;
      st.walls.push([x0, z0, x1, z1, k, piece, P.open || null, P.blocks === false ? 0 : 1]);
      if (P.door) {
        const u = (DS[0] + DS[1]) / 2; const yaw = axis === 0 ? (face >= 0 ? 0 : Math.PI) : (face >= 0 ? Math.PI / 2 : -Math.PI / 2);
        st.doors.push([em[0] * u + em[3], em[8] * u + em[11], yaw, DS[1] - DS[0], k]);
      }
    }
    // posts at wall ends and corners
    for (const [key, e] of verts) {
      if (lod) continue;                                     // beyond the near ring the 25 cm corner gap is invisible: no posts
      if (e.inner || !e.n) continue;
      if (e.n === 2 && e.ax !== 3) continue;                 // straight continuation: the two walls meet flush, no post
      if (!(e.out ? E : I)) continue;
      const [vi, vj] = key.split(',').map(Number); const S = e.style;
      const pw = WT / 2 + 0.012; g.box(e.out ? S.ext : S.int, vi * CELL - pw, y, vj * CELL - pw, vi * CELL + pw, y + e.h, vj * CELL + pw, { skip: 'y', color: e.out ? S.extTint : S.intTint, uvo: [vi * CELL, 0] });
    }
    // attachments
    if (lod < 2 && E) for (const a of L.att) { const [i, j, axis, face, piece, opt] = a; const P = PIECES[piece]; if (!P) continue; const c = { style: S0, h: L.h, R: RNG((bp.seed * 17 + i * 31 + j * 131 + k * 7) >>> 0), outside: true, ground: k === G0, top, level: k, bp, opt }; const r = face ? roomBehind(rm, nx, nz, i, j, axis, face) : null, remap0 = g.remap; g.remap = signRemap(remap0, !!(r && r.on)); g.push(edgeMatrix(i, j, axis, face || 1, y)); P.build(g, Math.min(lod, P.lods - 1), c); g.pop(); g.remap = remap0; }
    // stairs
    // ceiling lamps (interior set): lit material when the room's light was left on
    // basement services: two pipes along the ceiling of every podval rect
    if (!lod && I && L.basement === 'podval') for (const [i0, j0, i1, j1] of rects(nx, nz, L.floor)) { if (i1 - i0 < 2) continue; for (const [dz, rr] of [[0.35, 0.07], [0.6, 0.045]]) g.bar('metal_paint', [i0 * CELL + 0.1, y + L.h - SLAB - 0.25, j0 * CELL + dz], [i1 * CELL - 0.1, y + L.h - SLAB - 0.25, j0 * CELL + dz], rr, rr, { seg: 6, color: [0.36, 0.34, 0.3] }); }
    if (!lod && I && k < LV.length && !L.open) for (const r of rm.rooms) {
      if (r.cells.length < 2) continue; const li = r.lamp % nx, lj = (r.lamp - li) / nx, yt = y + L.h - SLAB, cx = (li + 0.5) * CELL, cz = (lj + 0.5) * CELL;
      g.box(r.on ? 'lamp_room_lit' : 'lamp_room', cx - 0.17, yt - 0.06, cz - 0.17, cx + 0.17, yt, cz + 0.17, { only: 'y' });   // only the face seen from below: 2 triangles
    }
    // stair openings in this floor: slab edge faces (0.22 m, so the floor reads as a real slab) and a guard rail around the
    // opening on the floor side, except where the flight from below arrives
    if (k > 0 && L.floor && LV[k - 1].floor) {
      const Lp = LV[k - 1], arrive = new Set();
      for (const [si, sj, dir, n] of Lp.stairs || []) { const len = n || stairCells(Lp.h), dx = dir === 0 ? 1 : dir === 2 ? -1 : 0, dz = dir === 1 ? 1 : dir === 3 ? -1 : 0;
        const ti = si + dx * (len - 1), tj = sj + dz * (len - 1); arrive.add(ti + ',' + tj + ',' + (ti + dx) + ',' + (tj + dz)); }
      const railCol = [0.12, 0.12, 0.13];
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const c = i + j * nx; if (!Lp.floor[c] || L.floor[c]) continue;                      // a hole: floor below, none here
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz || !L.floor[a + b * nx]) continue;
          const ex = di ? (di > 0 ? i + 1 : i) * CELL : null, ez = dj ? (dj > 0 ? j + 1 : j) * CELL : null;
          const p0 = di ? [ex, j * CELL] : [i * CELL, ez], p1 = di ? [ex, (j + 1) * CELL] : [(i + 1) * CELL, ez];
          if (!lod && I) {                                                                           // slab edge, facing into the hole
            const [A, B] = di > 0 || dj < 0 ? [p1, p0] : [p0, p1]; const flip = di !== 0;
            g.quad(S0.ceil, [A[0], y - SLAB, A[1]], [B[0], y - SLAB, B[1]], [B[0], y, B[1]], [A[0], y, A[1]], { color: [0.9, 0.89, 0.86], double: flip });
          }
          if (arrive.has(i + ',' + j + ',' + a + ',' + b)) continue;
          st.walls.push([p0[0], p0[1], p1[0], p1[1], k, 'rail', null, 1]);
          if (!lod && I) {                                                                           // guard rail 1.0 m on the floor edge
            const off = 0.05, ox = di * off, oz = dj * off;
            g.bar('metal_paint', [p0[0] + ox, y + 1.0, p0[1] + oz], [p1[0] + ox, y + 1.0, p1[1] + oz], 0.022, 0.022, { seg: 6, color: railCol });
            g.bar('metal_paint', [p0[0] + ox, y + 0.5, p0[1] + oz], [p1[0] + ox, y + 0.5, p1[1] + oz], 0.012, 0.012, { seg: 4, color: railCol });
            for (const t of [0.04, 0.75, 1.46]) { const px = p0[0] + (p1[0] - p0[0]) * t / CELL + ox, pz = p0[1] + (p1[1] - p0[1]) * t / CELL + oz; g.bar('metal_paint', [px, y, pz], [px, y + 1.0, pz], 0.018, 0.018, { seg: 4, color: railCol }); }
          }
        }
      }
    }
    // interiors: furniture placed by room type with a walk test (furnish.js); recorded in the exterior pass, drawn as instances
    if (!lod && part !== 'int' && bp.furnish !== false) {
      try { for (const f of furnishLevel(bp, k, y, rm, PIECES, stairCells)) { const m = M.mul(g.m, M.mul(M.translate(f.x, f.y, f.z), M.rotY(f.yaw))); furniture.push({ n: f.n, p: mat3(m, 0, 0, 0), yaw: yawOf(m) }); } } catch (e) { /* a room that cannot be furnished stays empty */ }
    }
    if (!lod && I) for (const [i, j, dir, n] of L.stairs || []) if (!stairGone(bp, k, i, j)) stairFlight(g, i, j, dir, y, L.h, S0, lod, n || stairCells(L.h), bp.stairStyle ?? S0.stairs ?? ((bp.seed >>> 7) % STAIR_STYLES));
    y += L.h;
  }
  st.top = y;
  // ceiling of the top storey under any roof that is not a flat slab (pitched roofs, house roofs drawn by bp.draw)
  if (!lod && I && (!bp.roof || bp.roof.type !== 'flat') && bp.levels.length && !roofGone(bp)) { const TL = bp.levels[bp.levels.length - 1];
    if (TL.floor) for (const [i0, j0, i1, j1] of rects(nx, nz, TL.floor)) g.box(S0.ceil, i0 * CELL, y - 0.03, j0 * CELL, i1 * CELL, y - 0.02, j1 * CELL, { only: 'y' }); }
  // roof over the top level's floor mask
  const tm = bp.roofMask || (bp.levels.length ? bp.levels[bp.levels.length - 1].floor : null);
  if (E && tm && bp.roof && bp.roof.type !== 'none' && !roofGone(bp)) roof(g, bp, tm, y, S0, lod);
  for (const p of bp.props || []) st.props = bp.props;
  if (E) drawTerraces(g, bp, lod);
  if (E && bp.draw) bp.draw(g, lod);
  st.leaves = leaves; st.switches = switches; st.windows = windows; st.furniture = furniture;
  return st;
}
// Stair flights. Three looks, chosen once per building (bp.stairStyle, or from its seed) so every flight in a building matches:
//   0 Soviet concrete: grey concrete steps, steel balusters, wooden handrail
//   1 terrazzo: speckled stone treads with steel nosings, painted risers, flat-bar railing, dark plastic handrail
//   2 newer stone: granite treads and risers, round steel posts with rods, steel tube handrail, wall handrail
// Steps are solid (tread, riser, side faces down to the soffit) on an inclined waist slab; the railing is on the open side
// (local z = 0, toward the other flight of a switchback core).
export const STAIR_STYLES = 3;
const STAIR_LOOK = [
  { tread: 'concrete', treadTint: [0.82, 0.8, 0.76], riser: 'concrete', riserTint: [0.78, 0.76, 0.72], side: 'concrete', sideTint: [0.74, 0.72, 0.68], rail: 'balusters', railTint: [0.12, 0.12, 0.13], hand: 'wood', handTint: [0.45, 0.28, 0.16] },
  { tread: 'tiles_floor', treadTint: [0.9, 0.88, 0.84], riser: 'plaster', riserTint: [0.55, 0.62, 0.6], side: 'plaster', sideTint: [0.55, 0.62, 0.6], nosing: true, rail: 'flatbar', railTint: [0.16, 0.17, 0.18], hand: 'plastic', handTint: [0.12, 0.08, 0.06] },
  { tread: 'marble', treadTint: [0.86, 0.84, 0.8], riser: 'marble', riserTint: [0.8, 0.78, 0.74], side: 'plaster', sideTint: [0.9, 0.88, 0.84], rail: 'rods', railTint: [0.55, 0.57, 0.58], hand: 'steel', handTint: [1, 1, 1], wallRail: true },
];
function stairFlight(g, i, j, dir, y, h, S, lod, cells = stairCells(h), look = 0) {
  const n = Math.ceil(h / RISE), rise = h / n, len = cells * CELL, run = len / n; const z0 = 0.06, z1 = CELL - 0.06, w = z1 - z0;
  const L = STAIR_LOOK[look % STAIR_LOOK.length], T = 0.2;                       // waist slab thickness under the nosing line
  g.push(M.mul(M.translate(i * CELL + (dir === 0 || dir === 3 ? 0 : CELL), y, j * CELL + (dir === 0 || dir === 1 ? 0 : CELL)), M.rotY([0, -Math.PI / 2, Math.PI, Math.PI / 2][dir])));
  // local: runs along +x from 0 to len, width along +z (z0..z1); y = 0 at the lower floor, h at the upper one
  const soff = (x) => x / len * h - T;                                             // underside of the flight
  if (lod) {                                                                       // middle distance: sloped top + underside + sides
    g.quad(L.tread, [0, 0, z1], [len, h, z1], [len, h, z0], [0, 0, z0], { color: L.treadTint });
    g.quad(L.side, [0, soff(0), z0], [len, soff(len), z0], [len, soff(len), z1], [0, soff(0), z1], { color: L.sideTint });
    g.pop(); return;
  }
  for (let s = 0; s < n; s++) {
    const x0 = s * run, x1 = (s + 1) * run, yb = s * rise, yt = (s + 1) * rise;
    g.box(L.tread, x0, yt - 0.03, z0, x1, yt, z1, { only: 'Y', color: L.treadTint });                 // tread
    g.box(L.riser, x0, yb, z0, x1, yt - 0.03, z1, { only: 'x', color: L.riserTint });                  // riser
    g.box(L.tread, x0 - 0.02, yt - 0.03, z0, x0, yt, z1, { only: 'xY', color: L.treadTint });          // slight nosing lip
    if (L.nosing) g.box('steel', x0 - 0.02, yt - 0.012, z0 + 0.04, x0 + 0.03, yt + 0.002, z1 - 0.04, { only: 'xY' });
    const b0 = Math.max(Math.min(soff(x0), yb), -T), b1 = Math.min(soff(x1), yt);                  // side faces: soffit up to the tread line
    g.quad(L.side, [x1, b1, z0], [x0, b0, z0], [x0, yt, z0], [x1, yt, z0], { color: L.sideTint });     // faces -z (open side)
    g.quad(L.side, [x0, b0, z1], [x1, b1, z1], [x1, yt, z1], [x0, yt, z1], { color: L.sideTint });     // faces +z (wall side)
  }
  g.quad(L.side, [0, soff(0), z0], [len, soff(len), z0], [len, soff(len), z1], [0, soff(0), z1], { color: L.sideTint });    // soffit
  // railing on the open side (z0), 0.95 m over the nosings
  const zr = z0 + 0.04, top = (x) => x / len * h + 0.95;
  const posts = L.rail === 'balusters' ? 0.15 : L.rail === 'flatbar' ? 0.12 : 1.0;
  for (let t = 0.12; t < len - 0.05; t += posts) {
    const yb = Math.ceil(t / run) * rise;                                                              // stands on the tread it is over
    if (L.rail === 'flatbar') g.box('metal_paint', t - 0.004, yb, zr - 0.012, t + 0.004, top(t), zr + 0.012, { color: L.railTint });
    else g.bar('metal_paint', [t, yb, zr], [t, top(t), zr], L.rail === 'rods' ? 0.022 : 0.009, L.rail === 'rods' ? 0.022 : 0.009, { seg: L.rail === 'rods' ? 6 : 4, color: L.railTint });
  }
  if (L.rail === 'rods') for (const f of [0.25, 0.5, 0.75]) g.bar('steel', [0, f * 0.95, zr], [len, h + f * 0.95, zr], 0.007, 0.007, { seg: 4 });
  if (L.rail !== 'rods') g.bar('metal_paint', [0, 0.06 + rise, zr], [len, h + 0.06, zr], 0.012, 0.012, { seg: 4, color: L.railTint });     // bottom rail
  g.bar(L.hand, [-0.15, 0.95, zr], [len + 0.15, h + 0.95, zr], 0.028, 0.022, { seg: 6, color: L.handTint });                          // handrail
  if (L.wallRail) g.bar('steel', [0, 0.9, z1 - 0.07], [len, h + 0.9, z1 - 0.07], 0.02, 0.02, { seg: 6 });
  g.pop();
}
// Roofs over the top mask. flat: membrane + parapet pieces (the generator adds parapets as walls if it wants them drawn as pieces);
// gable / hip / mono: one roof per rectangle of the mask, ridge along the longer side.
function roof(g, bp, mask, y, S, lod) {
  const r = bp.roof, nx = bp.nx, nz = bp.nz; const pitch = r.pitch ?? 0.45, ov = r.overhang ?? 0.45, mat = r.mat || 'roof_metal', tint = r.tint || [1, 1, 1];
  if (r.type === 'flat') {
    for (const [i0, j0, i1, j1] of rects(nx, nz, mask)) { g.box('concrete_cracked', i0 * CELL, y - 0.02, j0 * CELL, i1 * CELL, y + 0.02, j1 * CELL, { only: 'Y', color: [0.62, 0.61, 0.58] }); if (lod < 2) g.box(S.ceil, i0 * CELL, y - SLAB, j0 * CELL, i1 * CELL, y - SLAB + 0.01, j1 * CELL, { only: 'y' }); }
    if (r.parapet !== false && lod < 2) { const lv = { walls: [] }; perimeter(lv, nx, nz, mask, () => 'parapet'); for (const [i, j, axis, face] of lv.walls) { g.push(edgeMatrix(i, j, axis, face, y)); PIECES.parapet.build(g, lod, { style: S, h: 0.62, R: RNG(i * 7 + j), outside: true }); g.pop(); } }
    return;
  }
  for (const [i0, j0, i1, j1] of rects(nx, nz, mask)) {
    const x0 = i0 * CELL - ov, x1 = i1 * CELL + ov, z0 = j0 * CELL - ov, z1 = j1 * CELL + ov; const along = x1 - x0 >= z1 - z0;
    const span = along ? z1 - z0 : x1 - x0; const H = (r.type === 'mono' ? span : span / 2) * pitch; const yb = y - ov * pitch;
    if (lod < 2) g.box(S.ceil, i0 * CELL, y - SLAB, j0 * CELL, i1 * CELL, y - SLAB + 0.01, j1 * CELL, { only: 'y' });
    // build in a frame where the ridge runs along +x: (a, b) = (along, across)
    g.push(along ? M.translate(0, 0, 0) : M.mul(M.translate(x0 + x1, 0, 0), M.rotY(-Math.PI / 2)));
    const A0 = along ? x0 : z0, A1 = along ? x1 : z1, B0 = along ? z0 : -x1 + (x0 + x1), B1 = along ? z1 : -x0 + (x0 + x1);
    const bm = (B0 + B1) / 2, top = yb + H;
    const q = (a, b, c2, d) => g.quad(mat, a, b, c2, d, { color: tint, double: lod < 1 });
    if (r.type === 'mono') { q([A0, yb, B1], [A1, yb, B1], [A1, top, B0], [A0, top, B0]); for (const a of [A0 + ov, A1 - ov]) g.tri(S.ext, [a, y, B1 - ov], [a, y, B0 + ov], [a, top - ov * pitch, B0 + ov], { color: S.extTint, double: true }); }
    else if (r.type === 'gable') {
      q([A0, yb, B1], [A1, yb, B1], [A1, top, bm], [A0, top, bm]); q([A1, yb, B0], [A0, yb, B0], [A0, top, bm], [A1, top, bm]);
      for (const a of [A0 + ov, A1 - ov]) g.tri(S.ext, [a, y, B1 - ov], [a, y, B0 + ov], [a, top - 0.02, bm], { color: S.extTint, double: true });
    } else {             // hip
      const hl = Math.min((B1 - B0) / 2, (A1 - A0) / 2); const ra = A0 + hl, rb = A1 - hl;
      q([A0, yb, B1], [A1, yb, B1], [rb, top, bm], [ra, top, bm]); q([A1, yb, B0], [A0, yb, B0], [ra, top, bm], [rb, top, bm]);
      g.tri(mat, [A0, yb, B0], [A0, yb, B1], [ra, top, bm], { color: tint, double: lod < 1 }); g.tri(mat, [A1, yb, B1], [A1, yb, B0], [rb, top, bm], { color: tint, double: lod < 1 });
    }
    if (!lod) { g.box('metal_paint', A0, yb - 0.12, B1 - 0.06, A1, yb, B1, { color: [0.5, 0.5, 0.5] }); g.box('metal_paint', A0, yb - 0.12, B0, A1, yb, B0 + 0.06, { color: [0.5, 0.5, 0.5] }); }      // gutters
    g.pop();
  }
}

// ------------------------------------------------------------------------------------------------ choosing a generator
const SPECIAL_KINDS = ['RELIGIOUS', 'MED', 'POLICE', 'FIRE', 'SCHOOL', 'FUEL', 'MALL'];
// GEN_HOOKS.after: (bp, spec) => void, run on every blueprint pickGenerator returns (fam_retail.js: tenants of mapped places)
export const GEN_HOOKS = { after: [] };
export function pickGenerator(spec) {
  // landmarks (fam_landmark.js): a generator made for one named place (use.landmark = its key in meta.json) answers that record first;
  // such generators are never candidates for any other building, so no other building's choice changes
  if (spec.landmark) for (const G of Object.values(GENERATORS)) if (G.use && G.use.landmark === spec.landmark) { const bp = G.gen(spec); if (bp) { bp.gen = G.name; for (const h of GEN_HOOKS.after) h(bp, spec); return bp; } }
  const area = spec.mask.reduce((s, v) => s + v, 0) * CELL * CELL; const cand = [];
  const fits = (u) => !(u.landmark || (u.struct && !u.struct.includes(spec.struct)) || (u.kinds && !u.kinds.includes(spec.kind)) ||
    (u.levels && (spec.levels < u.levels[0] || spec.levels > u.levels[1])) || (u.area && (area < u.area[0] || area > u.area[1])) ||
    (u.depth && (Math.min(spec.nx, spec.nz) * CELL < u.depth[0] || Math.min(spec.nx, spec.nz) * CELL > u.depth[1])));
  // use.any: a list of ranges; the generator serves a building that fits any one of them (each merged over the rest of use)
  for (const G of Object.values(GENERATORS)) { const u = G.use || {}; if (u.any ? u.any.some((b) => fits({ ...u, ...b })) : fits(u)) cand.push(G); }
  const R = RNG((spec.seed ^ 0x5bd1e995) >>> 0); const order = [];
  const wt = (c) => (c.use?.weight ?? 1) * (spec.tag && c.use?.tags && c.use.tags.includes(spec.tag) ? 30 : 1);   // use.tags: map tags (spec.tag) a generator is made for
  while (cand.length) { const tot = cand.reduce((s, c) => s + wt(c), 0); let r = R() * tot, k = 0; for (; k < cand.length - 1; k++) { r -= wt(cand[k]); if (r <= 0) break; } order.push(cand.splice(k, 1)[0]); }
  // buildings of a distinctive use go first to the generators made for that use (a mosque mapped as a block is not a walk-up)
  if (SPECIAL_KINDS.includes(spec.kind)) order.sort((a, b) => (b.use?.kinds?.includes(spec.kind) ? 1 : 0) - (a.use?.kinds?.includes(spec.kind) ? 1 : 0));
  for (const G of order) { const bp = G.gen(spec); if (bp) { bp.gen = G.name; for (const h of GEN_HOOKS.after) h(bp, spec); return bp; } }
  return GENERATORS.generic ? GENERATORS.generic.gen(spec) : null;
}

// Raised ground floors (owner, 2026-12-03; the map has no data, families pick by seed): bp.terraces = [[x0, x1, z, d]] in
// blueprint metres: a stone terrace at the ground floor's height (bp.base) in front of a facade run whose outer face is at z
// (outside towards +z), d deep, with steps of 0.3 m treads down to the pad along its whole front. Drawn here, walkable
// through blueprintPhysics (floor + one ramp per terrace), so client and server agree.
export const terraceSteps = (b) => Math.max(1, Math.round(b / 0.15));
function drawTerraces(g, bp, lod) {
  const b = bp.base ?? 0.15; if (!bp.terraces || b < 0.2) return;
  const S = STYLES[bp.style] || STYLES.plaster_cream, tint = (S.plinthTint || [0.6, 0.6, 0.6]).map((v) => Math.min(1, v * 1.4)), n = terraceSteps(b), rise = b / n;
  for (const [x0, x1, z, d] of bp.terraces) {
    if (d > 0) g.box('marble', x0, 0, z, x1, b, z + d, { skip: 'z' + (lod >= 2 ? 'y' : ''), color: tint });
    if (lod >= 2) { g.box('marble', x0, 0, z + d, x1, b / 2, z + d + n * 0.3, { skip: 'yz', color: tint }); continue; }
    for (let k = 1; k < n; k++) g.box('marble', x0, 0, z + d + (k - 1) * 0.3, x1, b - k * rise, z + d + k * 0.3, { skip: 'z', color: tint });   // step k: k risers below the terrace
    if (!lod && b >= 0.6 && d > 0) for (const x of [x0 + 0.05, x1 - 0.05]) {          // railings along the open ends of the terrace
      g.bar('metal_paint', [x, b + 0.95, z + 0.1], [x, b + 0.95, z + d - 0.05], 0.022, 0.022, { seg: 5, color: [0.2, 0.2, 0.21] });
      for (const t of [0.1, d / 2, d - 0.05]) g.bar('metal_paint', [x, b, z + t], [x, b + 0.95, z + t], 0.018, 0.018, { seg: 4, color: [0.2, 0.2, 0.21] });
    }
  }
}

// ---------------------------------------------------------------- physics (gameplay), independent of drawing and detail level
// blueprintPhysics(bp) -> { segs: [x0, z0, x1, z1, y0, y1, kind], floors: [x0, z0, x1, z1, y], ramps: [x0, z0, x1, z1, y0, y1, axis],
//                            levels: [y, h] per level, base }   blueprint metres (x along i, z along j), y absolute from the pad
//   seg kind: 0 solid wall, 2 window (blocks walking, not sight), 6 low wall / railing (blocks walking only)
//   ramp: a stair flight; axis 0 rises along +x (or -x when x1 < x0), axis 1 along +z (or -z); y0 at the start edge
export function blueprintPhysics(bp) {
  fixEntrances(bp);
  const LV = allLevels(bp), out = { segs: [], segIds: [], floors: [], ramps: [], levels: [], base: bp.base ?? 0.15 };
  let y = baseY(bp); const nx = bp.nx, nz = bp.nz;
  for (let k = 0; k < LV.length; k++) {
    const L = LV[k]; out.levels.push([y, L.h]);
    if (L.floor) for (const [i0, j0, i1, j1] of rects(nx, nz, floorMask(bp, k, L.floor))) out.floors.push(i0 * CELL, j0 * CELL, i1 * CELL, j1 * CELL, y);
    for (const [i, j, axis, face, piece, , opt] of L.walls) {
      const P = PIECES[piece]; if (!P) continue; const n = Math.max(1, P.cells || 1), h = P.name === 'parapet' ? 0.62 : P.h ?? L.h;
      const x0 = i * CELL, z0 = j * CELL, len = n * CELL, ax = axis ? 0 : 1, az = axis ? 1 : 0;
      const seg = (u0, u1, kind) => { if (u1 - u0 > 0.02) { out.segs.push(x0 + ax * u0, z0 + az * u0, x0 + ax * u1, z0 + az * u1, y, y + h, kind); out.segIds.push('w' + k + ':' + i + ':' + j + ':' + axis); } };
      if (P.open === 'opening' || P.name === 'arch') continue;
      if (P.open === 'door' && P.door && P.leafLook) { const D = doorSpan(P, opt, n); seg(0, D[0], P.blocks === false ? 6 : 0); seg(D[1], len, P.blocks === false ? 6 : 0); continue; }   // gates: the leaves are their own segments (owner, 2026-12-03)
      if (P.blocks === false || P.name === 'half' || P.name === 'rail' || P.name === 'parapet') { seg(0, len, 6); continue; }
      if (P.open === 'door' && P.door) { seg(0, P.door[0], 0); seg(P.door[1], len, 0); continue; }      // the leaf is its own segment (game)
      if (P.open === 'door') continue;
      seg(0, len, P.open === 'window' ? 2 : 0);
    }
    for (const [si, sj, dir, nn] of L.stairs || []) {
      if (stairGone(bp, k, si, sj)) continue;
      const len = (nn || stairCells(L.h)) * CELL, x = si * CELL, z = sj * CELL;
      if (dir === 0) out.ramps.push(x, z, x + len, z + CELL, y, y + L.h, 0);
      else if (dir === 2) out.ramps.push(x + CELL, z, x + CELL - len, z + CELL, y, y + L.h, 0);
      else if (dir === 1) out.ramps.push(x, z, x + CELL, z + len, y, y + L.h, 1);
      else out.ramps.push(x, z + CELL, x + CELL, z + CELL - len, y, y + L.h, 1);
    }
    y += L.h;
  }
  if (bp.terraces && (bp.base ?? 0.15) >= 0.2) { const b = bp.base, n = terraceSteps(b);       // raised ground floor: terrace and its steps
    for (const [x0, x1, z, d] of bp.terraces) { if (d > 0) out.floors.push(x0, z, x1, z + d, b); out.ramps.push(x0, z + d, x1, z + d + n * 0.3, b, 0, 1); } }
  out.top = y;
  return out;
}
