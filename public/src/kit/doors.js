// Door leaves, light switches and window boards: the parts of a building the player (and the infected) interact with.
// One look family for every building, so doors, frames, switches and boards match each other everywhere:
//   wood   painted panel door (flats, offices: interior)           metal  steel entrance door (stairwells, back doors)
//   glass  aluminium-framed glass door (shops, public buildings)    house  wooden door with glazed upper half (mahalla houses)
//   pvc    white PVC balcony door with a glass panel                slide  frameless sliding leaf of an automatic shop door
//   roll   roller shutter curtain (shop units, loading bays): rolls up into its box (tilebuild.js leafPose squeezes it upwards)
// A leaf part is hinged at x = 0, runs to x = w, is centred on z = 0 (thickness T), stands from y = 0 to h. Instanced by the world:
// position = hinge, yaw = wall direction (+ swing angle when open). Names: door_<look>_<w cm>_<h cm>[_<colour index>].
import { def, PARTS } from './index.js';
import { hex } from './geo.js';
import { grade } from './palette.js';

export const LEAF_T = 0.045;
export const DOOR_LOOKS = ['wood', 'metal', 'glass', 'house', 'pvc', 'slide', 'roll', 'gsheet', 'gplank', 'gwood', 'gmetal', 'gwicket', 'gwdoor', 'gforged', 'gfence', 'gped'];
// Yard gate leaves (darvoza, owner 2026-12-03: gates open, close and break like doors): gsheet corrugated sheet on a frame, gplank
// painted planks with battens, gwood framed timber, gmetal painted steel, gwicket the same leaf with a hole for its wicket,
// gwdoor the wicket itself (its own door, hung in the gwicket leaf), gforged dark steel with raised panels, gfence a low railing
// leaf, gped the pedestrian yard door. Hinged like every leaf.
// The wicket in a gwicket leaf, in the leaf's frame (x from the leaf's hinge, y from its foot): hinged at x0, x0..x1 x y0..y1.
// grid.js places the gwdoor leaf there (key + 'w', parent = the gate leaf); gamedata.js / the server cut the leaf's segment there.
export const WICKET = { x0: 0.1, x1: 0.85, y0: 0.08, y1: 1.75 };
export const wicketFits = (w, h) => w >= WICKET.x1 + 0.1 && h >= WICKET.y1 + 0.1;
// colours per look (graded to the concepts); the index is part of the part name so one instanced mesh per colour
export const DOOR_COLOURS = {
  wood: [0xe8e2d4, 0xcfc4ae, 0x8a6a4a, 0x6e4e36].map((h) => hex(grade(h, 0.3))),        // white enamel, cream, oak veneer, dark walnut
  metal: [0x5a3a2a, 0x3c4a3c, 0x4a4c50, 0x6a5038].map((h) => hex(grade(h, 0.25))),      // brown, green, grey, rust-brown painted steel
  glass: [0x8d9296, 0x2b2d30, 0xd8d4c8].map((h) => hex(grade(h, 0.2))),                // aluminium, black, white frames
  house: [0x644131, 0x7fb2c9, 0x3fa9a5, 0xe8e6e0].map((h) => hex(grade(h, 0.25))),      // varnished wood, pale blue, turquoise, white
  pvc: [0xf1f0ea].map((h) => hex(grade(h, 0.15))),
  slide: [0x8d9296, 0x2b2d30].map((h) => hex(grade(h, 0.2))),                         // aluminium, black edges
  roll: [0xb3b3b3, 0x6f8fa8, 0x7a8f6a, 0x8c8c8c].map((h) => hex(grade(h, 0.2))),         // galvanised, pale blue, green, grey
};
// gate colours: the plot generator's GATE_COLS (fam_house.js), graded the same way; the generator picks the index (gateCol)
export const GATE_HEX = [0x7fb2c9, 0x3fa9a5, 0x2c739c, 0xe8e6e0, 0x6f7478, 0x2a2a2c, 0x644131, 0x3f312a, 0xc79a2a, 0x9fbf9a, 0xcdbb95, 0x3f6f9a, 0x8a8f92, 0x222326];
for (const k of ['gsheet', 'gplank', 'gwood', 'gmetal', 'gwicket', 'gwdoor', 'gforged', 'gfence', 'gped']) DOOR_COLOURS[k] = GATE_HEX.map((h) => hex(grade(h)));
const STEEL = [0.55, 0.56, 0.57];

export function doorPartName(look, w, h, col = 0) { return `door_${look}_${Math.round(w * 100)}_${Math.round(h * 100)}_${col}`; }
// register the part for a name if needed (the worker and the main thread both call this; parts are built lazily)
export function ensureDoorPart(name) {
  if (PARTS[name]) return true;
  const m = /^door_([a-z]+)_(\d+)_(\d+)_(\d+)$/.exec(name); if (!m || !DOOR_LOOKS.includes(m[1])) return false;
  const look = m[1], w = +m[2] / 100, h = +m[3] / 100, ci = +m[4];
  def(name, { kind: 'instance', lods: 2, size: [w, h, LEAF_T], door: { look, w, h } }, (g, lod) => buildLeaf(g, lod, look, w, h, ci));
  return true;
}

// Far leaves (instance detail 1, past 70 m) of these looks: the leaf's far detail without handles (under a pixel there), one part
// per look serving every width, stretched along x by the instance; true keeps the height in the part (where the glass or panel
// starts). Painted looks are built white and take their colour per instance (col); glazed ones keep one part per colour, so the
// glass is not painted.
const FAR = { wood: true, metal: true, slide: true, gwdoor: true, gforged: false, gmetal: false, gped: false, house: true, glass: true, pvc: true,
  gwood: [1.2, 2.5], gsheet: [1.2, 2.5], gplank: [1.2, 2.5], gfence: [1.2, 2.5] };   // [w, h]: textured gates, a template near their size (the texture barely stretches)
const GLAZED = { house: true, glass: true, pvc: true, slide: true };
const farCache = new Map();
export function farLeaf(name) {
  let r = farCache.get(name); if (r !== undefined) return r;
  const m = /^door_([a-z]+)_(\d+)_(\d+)_(\d+)$/.exec(name); r = null;
  if (m && m[1] in FAR) {
    const look = m[1], w = +m[2] / 100, h = +m[3] / 100, ci = +m[4], keepH = FAR[look], gl = GLAZED[look], cols = DOOR_COLOURS[look];
    const T = Array.isArray(keepH) ? keepH : [1, keepH ? h : 1], n = 'doorfar_' + look + (gl ? '_' + ci : '') + (keepH === true ? '_' + m[3] : '');
    if (!PARTS[n]) def(n, { kind: 'instance', lods: 1 }, (g) => buildLeaf(g, 1, look, T[0], T[1], gl ? ci : -1, true));
    r = { name: n, sx: w / T[0], sy: keepH === true ? 1 : h / T[1], col: gl ? null : cols[ci % cols.length] };
  }
  farCache.set(name, r); return r;
}

function handleOf(g, x, y, lod, both = true) {
  // lever handle + escutcheon on both faces
  for (const s of both ? [1, -1] : [1]) {
    const z = s * LEAF_T / 2;
    g.box('steel', x - 0.025, y - 0.09, s > 0 ? z : z - 0.006, x + 0.025, y + 0.09, s > 0 ? z + 0.006 : z, { color: STEEL });
    if (!lod) g.box('steel', x - 0.13, y - 0.012, s > 0 ? z + 0.006 : z - 0.055, x + 0.01, y + 0.012, s > 0 ? z + 0.055 : z - 0.006, { color: STEEL });
  }
}
function buildLeaf(g, lod, look, w, h, ci, far = false) {   // ci -1: white (painted per instance); far: no handles
  const cols = DOOR_COLOURS[look]; const col = ci < 0 ? [1, 1, 1] : cols[ci % cols.length], handle = far ? () => {} : handleOf; const t = LEAF_T / 2, hx = w - 0.09, hy = 1.0;
  if (look === 'wood') {
    g.box('frame', 0, 0, -t, w, h, t, { color: col });
    if (!lod) for (const [y0, y1] of [[0.18, 0.95], [1.12, h - 0.16]]) for (const s of [1, -1]) {            // two raised panels per face
      const z = s * t; g.box('frame', 0.14, y0, s > 0 ? z : z - 0.008, w - 0.14, y1, s > 0 ? z + 0.008 : z, { only: s > 0 ? 'ZxXyY' : 'zxXyY', color: col.map((v) => v * 0.93) });
    }
    handle(g, hx, hy, lod);
  } else if (look === 'metal') {
    g.box('metal_paint', 0, 0, -t, w, h, t, { color: col });
    if (!lod) {
      for (const s of [1, -1]) { const z = s * t;                                                          // pressed rectangles + kick plate
        g.box('metal_paint', 0.08, 0.3, s > 0 ? z : z - 0.006, w - 0.08, h - 0.12, s > 0 ? z + 0.006 : z, { only: s > 0 ? 'ZxXyY' : 'zxXyY', color: col.map((v) => v * 0.86) });
        g.box('metal_paint', 0.02, 0.02, s > 0 ? z : z - 0.004, w - 0.02, 0.24, s > 0 ? z + 0.004 : z, { only: s > 0 ? 'ZxXyY' : 'zxXyY', color: col.map((v) => v * 0.7) }); }
      g.box('glass_curtain', w * 0.3, 1.5, -t - 0.002, w * 0.3 + 0.012, 1.512, t + 0.002, {});              // spy hole
      g.box('steel', hx - 0.05, 1.18, t, hx + 0.02, 1.26, t + 0.008, { color: STEEL });                      // lock cylinder
    }
    handle(g, hx, hy, lod);
  } else if (look === 'glass' || look === 'pvc') {
    const f = look === 'pvc' ? 0.09 : 0.06, mat = look === 'pvc' ? 'plastic' : 'metal_paint', yg = look === 'pvc' ? 0.75 : 0.25;
    g.box(mat, 0, 0, -t, f, h, t, { color: col }); g.box(mat, w - f, 0, -t, w, h, t, { color: col });           // stiles
    g.box(mat, f, h - f, -t, w - f, h, t, { color: col }); g.box(mat, f, 0, -t, w - f, yg, t, { color: col });    // top rail, kick rail / panel
    if (look === 'glass' && !lod) g.box(mat, f, 0.95, -t * 0.6, w - f, 1.03, t * 0.6, { color: col });           // mid rail
    g.box('glass', f, yg, -0.006, w - f, h - f, 0.006, { only: 'Zz', fit: true });
    if (look === 'glass' && !far) { for (const s of [1, -1]) g.bar('steel', [hx, 0.8, s * (t + 0.04)], [hx, 1.45, s * (t + 0.04)], 0.016, 0.016, { seg: 6 }); }   // pull bars
    else handle(g, w - 0.06, hy, lod);
  } else if (look === 'roll') {                          // roller shutter: slats (the texture), a bottom bar with a lock and a pull handle
    g.box('metal_shutter', 0, 0.06, -0.012, w, h, 0.012, { only: 'Zz', color: col });
    g.box('metal_paint', 0, 0, -0.025, w, 0.06, 0.025, { color: col.map((v) => v * 0.7) });
    if (!lod) { g.box('steel', w / 2 - 0.06, 0.015, 0.025, w / 2 + 0.06, 0.05, 0.035, { color: STEEL }); for (const x of [0.15, w - 0.3]) g.box('steel', x, 0.07, 0.012, x + 0.15, 0.1, 0.03, { color: STEEL }); }
  } else if (look === 'slide') {                         // sliding leaf (no hinge, no handle): a thin edge round the glass, a deeper bottom rail
    const f = 0.035;
    g.box('metal_paint', 0, 0, -t * 0.6, f, h, t * 0.6, { color: col }); g.box('metal_paint', w - f, 0, -t * 0.6, w, h, t * 0.6, { color: col });
    g.box('metal_paint', f, h - f, -t * 0.6, w - f, h, t * 0.6, { color: col }); g.box('metal_paint', f, 0, -t * 0.6, w - f, 0.1, t * 0.6, { color: col });
    g.box('glass', f, 0.1, -0.005, w - f, h - f, 0.005, { only: 'Zz', fit: true });
  } else if (look === 'house') {
    const yg = 1.15, f = 0.08;
    g.box('wood', 0, 0, -t, w, yg, t, { color: col }); g.box('wood', 0, yg, -t, f, h, t, { color: col }); g.box('wood', w - f, yg, -t, w, h, t, { color: col });
    g.box('wood', f, h - f, -t, w - f, h, t, { color: col }); if (!lod) g.box('wood', w / 2 - 0.02, yg, -t * 0.7, w / 2 + 0.02, h - f, t * 0.7, { color: col });   // glazing bar
    g.box('glass', f, yg, -0.006, w - f, h - f, 0.006, { only: 'Zz', fit: true });
    if (!lod) for (const s of [1, -1]) g.box('wood', 0.12, 0.2, s * t, w - 0.12, yg - 0.15, s * (t + 0.01), { only: s > 0 ? 'ZxXyY' : 'zxXyY', color: col.map((v) => v * 0.9) });
    handle(g, hx, hy, lod);
  } else if (look[0] === 'g') gateLeaf(g, lod, look, w, h, col, handle);
}
// Gate leaves: thicker than room doors, no lever handle (a ring / bolt instead). The grade of the look sets its strength (gamedata.js).
function gateLeaf(g, lod, look, w, h, col, handle = handleOf) {
  const t = 0.03, dk = col.map((v) => v * 0.7), lt = col.map((v) => Math.min(1, v * 1.15));
  const both = (fn) => { for (const s of [1, -1]) fn(s, s * t); };
  if (look === 'gsheet') {
    g.box('house_sheet', 0, 0, -t * 0.4, w, h, t * 0.4, { color: col });
    if (!lod) for (const y of [0.1, h / 2, h - 0.1]) g.box('metal_paint', 0.02, y - 0.03, -t, w - 0.02, y + 0.03, t, { color: [0.29, 0.3, 0.31] });
  } else if (look === 'gplank') {
    g.box('house_planks', 0, 0, -t * 0.6, w, h, t * 0.6, { color: col });
    if (!lod) both((s, z) => { for (const y of [0.4, h - 0.4]) g.box('house_planks', 0.05, y - 0.05, s > 0 ? z : z - 0.02, w - 0.05, y + 0.05, s > 0 ? z + 0.02 : z, { color: dk }); });
  } else if (look === 'gwood') {
    g.box('house_wood', 0, 0, -t, w, h, t, { color: col });
    if (!lod) both((s, z) => g.box('house_wood', 0.12, 0.2, s > 0 ? z : z - 0.02, w - 0.08, h - 0.3, s > 0 ? z + 0.02 : z, { only: s > 0 ? 'ZxXyY' : 'zxXyY', color: lt }));
  } else if (look === 'gforged') {
    g.box('metal_paint', 0, 0, -t * 0.7, w, h, t * 0.7, { color: col });
    if (!lod) both((s, z) => { g.box('metal_paint', 0.08, 0.15, s > 0 ? z : z - 0.02, w - 0.08, h - 0.15, s > 0 ? z + 0.02 : z, { only: s > 0 ? 'ZxXyY' : 'zxXyY', color: lt });
      g.box('gold', w / 2 - 0.12, h * 0.45, s > 0 ? z + 0.02 : z - 0.035, w / 2 + 0.12, h * 0.62, s > 0 ? z + 0.035 : z - 0.02, { only: s > 0 ? 'Z' : 'z' }); });   // both faces: the mirrored right leaf shows its back to the street
  } else if (look === 'gfence') {
    for (const y of [0.15, h - 0.04]) g.box('metal_paint', 0, y - 0.02, -0.015, w, y + 0.02, 0.015, { color: col });
    for (let x = 0.08; x < w - 0.04; x += lod ? 0.32 : 0.16) g.box('metal_paint', x - 0.01, 0.15, -0.01, x + 0.01, h, 0.01, { color: col });
  } else if (look === 'gwdoor') {                                                  // the wicket: a small steel door, frame, handle and bolt
    g.box('metal_paint', 0.005, 0, -t * 0.6, w - 0.005, h, t * 0.6, { color: col });
    if (!lod) {
      both((s, z) => { for (const [x0, y0, x1, y1] of [[0.005, 0, w - 0.005, 0.04], [0.005, h - 0.04, w - 0.005, h], [0.005, 0, 0.045, h], [w - 0.045, 0, w - 0.005, h]]) g.box('metal_paint', x0, y0, s > 0 ? z : z - 0.008, x1, y1, s > 0 ? z + 0.008 : z, { color: dk }); });
      g.cyl('steel', w - 0.1, -t - 0.04, 0.95, 1.01, 0.022, 0.022, { seg: 6, color: STEEL });
    }
    handle(g, w - 0.08, 0.95, lod);
  } else {                                                                         // gmetal, gwicket, gped: painted steel on a frame
    const hole = look === 'gwicket' && wicketFits(w, h), K = WICKET;
    if (hole) {                                                                    // the leaf around its wicket's opening
      for (const [x0, y0, x1, y1] of [[0, 0, K.x0, h], [K.x1, 0, w, h], [K.x0, 0, K.x1, K.y0], [K.x0, K.y1, K.x1, h]]) g.box('metal_paint', x0, y0, -t * 0.6, x1, y1, t * 0.6, { color: col });
    } else g.box('metal_paint', 0, 0, -t * 0.6, w, h, t * 0.6, { color: col });
    if (!lod) {
      both((s, z) => { for (const [x0, y0, x1, y1] of [[0, 0, w, 0.05], [0, h - 0.05, w, h], [0, 0, 0.05, h], [w - 0.05, 0, w, h]]) g.box('metal_paint', x0, y0, s > 0 ? z : z - 0.012, x1, y1, s > 0 ? z + 0.012 : z, { color: dk }); });
      if (hole) both((s, z) => { for (const [x0, y0, x1, y1] of [[K.x0 - 0.04, K.y1, K.x1 + 0.04, K.y1 + 0.04], [K.x0 - 0.04, K.y0 - 0.04, K.x0, K.y1], [K.x1, K.y0 - 0.04, K.x1 + 0.04, K.y1]]) g.box('metal_paint', x0, y0, s > 0 ? z : z - 0.008, x1, y1, s > 0 ? z + 0.008 : z, { color: dk }); });
    }
    if (!lod) g.cyl('steel', w - 0.12, -t - 0.04, 1.05, 1.11, 0.025, 0.025, { seg: 6, color: STEEL });   // bolt knob on the inside
  }
}

// Door frame (architrave) drawn into the wall around an opening u0..u1 x 0..h in the edge frame of a wall piece (outside at +z).
// Same profile for every look, so all doors sit in matching frames.
export function doorFrame(g, lod, u0, u1, h, WT, col, outside = true) {
  if (lod) return;
  const a = 0.06, d = 0.012;                                                    // architrave width and projection
  for (const s of outside ? [1, -1] : [1, -1]) { const z = s * WT / 2;
    const box = (x0, y0, x1, y1) => g.box('frame', x0, y0, s > 0 ? z : z - d, x1, y1, s > 0 ? z + d : z, { skip: s > 0 ? 'z' : 'Z', color: col });
    box(u0 - a, 0, u0, h + a); box(u1, 0, u1 + a, h + a); box(u0 - a, h, u1 + a, h + a);
  }
  g.box('frame', u0, 0, -WT / 2, u0 + 0.02, h, WT / 2, { only: 'X', color: col }); g.box('frame', u1 - 0.02, 0, -WT / 2, u1, h, WT / 2, { only: 'x', color: col });   // jamb linings
  g.box('frame', u0, h - 0.02, -WT / 2, u1, h, WT / 2, { only: 'y', color: col });
}

// Light switch on the inside face of a wall, next to a door: plate + rocker, rocker tilted to show on / off.
export function lightSwitch(g, x, y, z, on) {
  const W = 0.043, H = 0.043, D = 0.012, c = [0.93, 0.92, 0.88];
  g.box('plastic', x - W, y - H, z, x + W, y + H, z + D, { skip: 'z', color: c });                              // square plate
  g.box('plastic', x - W + 0.006, y - H + 0.006, z + D, x + W - 0.006, y + H - 0.006, z + D + 0.002, { only: 'Z', color: [0.85, 0.84, 0.8] });  // recess shadow line
  // rocker: one half pressed in; the pressed half points up when on
  const zo = z + D + 0.002, a = on ? 0.009 : 0.002, b = on ? 0.002 : 0.009;
  g.quad('plastic', [x - 0.026, y - 0.028, zo + a], [x + 0.026, y - 0.028, zo + a], [x + 0.026, y, zo + 0.0055], [x - 0.026, y, zo + 0.0055], { color: c });
  g.quad('plastic', [x - 0.026, y, zo + 0.0055], [x + 0.026, y, zo + 0.0055], [x + 0.026, y + 0.028, zo + b], [x - 0.026, y + 0.028, zo + b], { color: c });
  g.box(on ? 'lamp_room_lit' : 'plastic', x - 0.006, y - 0.022, zo + a - 0.001, x + 0.006, y - 0.016, zo + a + 0.0005, { only: 'Z', color: on ? [1, 1, 1] : [0.35, 0.35, 0.33] });   // indicator
}

// Boards nailed over a window opening u0..u1 x v0..v1 (edge frame, outside +z): three or four planks, slightly crooked, with nails.
export function windowBoards(g, u0, u1, v0, v1, z, seed = 1) {
  let s = seed >>> 0; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const n = Math.max(2, Math.round((v1 - v0) / 0.45)); const W = u1 - u0 + 0.2;
  for (let k = 0; k < n; k++) {
    const yc = v0 + (k + 0.5) * (v1 - v0) / n, tilt = (r() - 0.5) * 0.18, hw = 0.09;
    const a = [u0 - 0.1, yc - W / 2 * tilt], b = [u1 + 0.1, yc + W / 2 * tilt]; const zz = z + 0.015 + k * 0.004;
    g.quad('planks', [a[0], a[1] - hw, zz], [b[0], b[1] - hw, zz], [b[0], b[1] + hw, zz], [a[0], a[1] + hw, zz], { color: [0.9, 0.86, 0.8] });
    g.box('planks', a[0], a[1] - hw, zz - 0.022, b[0], a[1] - hw + 0.001, zz, { only: 'y', color: [0.7, 0.66, 0.6] });
    for (const x of [a[0] + 0.06, b[0] - 0.06]) g.box('steel', x - 0.008, yc - 0.008 + (x - u0) * tilt / W * W, zz, x + 0.008, yc + 0.008 + (x - u0) * tilt / W * W, zz + 0.004, { only: 'Z', color: STEEL });
  }
}

// The door leaves the generators use (piece -> look, width, height in grid.js LEAF), registered up front so the glTF export
// (tools/kit_build.mjs -> kit/door.gltf) contains every leaf in every colour; other sizes are still made on demand.
const STANDARD = [['wood', 1.0, 2.08], ['metal', 1.0, 2.08], ['glass', 1.2, 2.12], ['pvc', 0.7, 2.12], ['house', 0.9, 2.12], ['metal', 0.65, 2.22], ['glass', 1.1, 2.08]];
for (const [look, w, h] of STANDARD) for (let c = 0; c < DOOR_COLOURS[look].length; c++) ensureDoorPart(doorPartName(look, w, h, c));
