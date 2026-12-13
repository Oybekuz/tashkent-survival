// 4-5 storey Soviet walk-up block of the 1960s (series 1-310 and relatives), the commonest apartment house in Tashkent.
// Built from SECTION modules: one stairwell, 14.5 m long, 12 m deep, 3.0 m per storey, stacked ground / middle / top,
// repeated along the building, closed by END caps. Two skins: exposed yellow brick and painted plaster (tinted per building).
//   front (+z) = street side: windows and one balcony stack per flat      back (-z) = yard side: the entrance and stair windows
import { def, defFamily } from './index.js';
import { M, RNG, hex } from './geo.js';
import { wall, windowUnit, acUnit, balcony, entrance, glassTint, FRAME_COLS } from './bld.js';
import { SIGNS, signUV } from '../w/kitcanvas.js';

const W = 14.5, D = 12, SH = 3.0, PL = 0.9, AX = [1.45, 4.35, 7.25, 10.15, 13.05], REV = 0.25;
const PLINTH = hex(0x6b3a30), FELT = [0.62, 0.61, 0.58];
const front = (g, y, fn) => { g.push(M.translate(-W / 2, y, D / 2)); fn(); g.pop(); };
const back = (g, y, fn) => { g.push(M.mul(M.translate(W / 2, y, -D / 2), M.rotY(Math.PI))); fn(); g.pop(); };

function windowsRow(g, R, mat, lod, axes, o = {}) {
  // plain window on each listed axis: 1.4 x 1.5, sill 0.9 above the floor
  const ops = axes.map((i) => [AX[i] - 0.7, AX[i] + 0.7, 0.9, 2.4]);
  return ops.map((op) => () => windowUnit(g, R, op[0], op[1], op[2], op[3], lod ? 0.005 : -REV + 0.05, { lod, sill: !lod, grille: o.grille && !lod && R.chance(0.85) })).map((fn, k) => [ops[k], fn]);
}

function level(g, lod, o) {
  const R = RNG(o.seed); const mat = o.skin === 'brick' ? 'brick_yellow' : 'plaster'; const flat = lod > 0; const y0 = o.ground ? PL : 0; const top = y0 + SH;
  // ---- street side
  front(g, 0, () => {
    if (o.ground) { wall(g, 'plaster_worn', 0, W, 0, PL, [], { color: PLINTH }); if (!lod) for (const a of AX) g.box('metal_dark', a - 0.2, 0.3, 0, a + 0.2, 0.6, 0.012, { only: 'Z' }); }
    g.push(M.translate(0, y0, 0));
    if (o.shop) {
      // shop conversion: glazed fronts with a fascia sign over each pair of bays, steps up from the pavement
      const ops = []; const bays = [[0.35, 4.2], [4.5, 9.95], [10.25, 14.15]];
      for (const [a, b] of bays) ops.push([a, b, -PL + 0.25, 2.25]);
      g.pop(); g.push(M.translate(0, 0, 0));
      wall(g, mat, 0, W, PL, PL + SH, ops.map(([a, b, c, d]) => [a, b, Math.max(PL, c + PL), d + PL]), { flat, rev: 0.3 });
      for (const [a, b] of bays) {
        const z = flat ? 0.005 : -0.25; g.box('glass', a, 0.3, z - 0.02, b, PL + 2.25, z, { only: 'Z', color: glassTint(R), fit: true });
        const [cu, cv, cu1, cv1] = signUV(R.int(0, 31)); const sw = Math.min(b - a, 4.4), su = (a + b) / 2 - sw / 2;
        g.quad('sign', [su, PL + 2.3, 0.06], [su + sw, PL + 2.3, 0.06], [su + sw, PL + 2.3 + sw / 4, 0.06], [su, PL + 2.3 + sw / 4, 0.06], { uv: [[cu, cv], [cu1, cv], [cu1, cv1], [cu, cv1]] });
        if (!lod) {
          const fc = hex(R.pick([0x2b2d30, 0xe9e6da, 0x5a6a72])); const f = (x0, yy0, x1, yy1) => g.box('frame', x0, yy0, z, x1, yy1, z + 0.06, { skip: 'z', color: fc });
          f(a, 0.3, a + 0.07, PL + 2.25); f(b - 0.07, 0.3, b, PL + 2.25); f(a, PL + 2.18, b, PL + 2.25); f(a, 0.3, b, 0.42); const dm = a + (b - a) * R.pick([0.3, 0.5, 0.7]); f(dm - 0.5, 0.3, dm - 0.43, PL + 2.25); f(dm + 0.43, 0.3, dm + 0.5, PL + 2.25);
          g.box('concrete', dm - 1.0, 0, 0, dm + 1.0, 0.15, 0.9, { skip: 'yz' }); g.box('concrete', dm - 0.8, 0.15, 0, dm + 0.8, 0.3, 0.55, { skip: 'yz' });
          g.box('plaster_worn', a, 0, -0.3, b, 0.3, 0, { only: 'Z', color: PLINTH });
        }
      }
      g.box('plaster_worn', 0, 0, -0.012, W, 0.3, 0, { only: 'Z', color: PLINTH });
    } else {
      const balc = o.ground ? [] : [1, 3]; const wins = [0, 1, 2, 3, 4].filter((i) => !balc.includes(i)); const ops = [], fns = [];
      for (const [op, fn] of windowsRow(g, R, mat, lod, wins, { grille: o.ground })) { ops.push(op); fns.push(fn); }
      for (const i of balc) { ops.push([AX[i] - 1.1, AX[i] - 0.35, 0.02, 2.15], [AX[i] - 0.2, AX[i] + 1.1, 0.9, 2.15]); }
      wall(g, mat, 0, W, 0, SH, ops, { flat, rev: REV }); fns.forEach((f) => f());
      for (const i of balc) {
        const z = lod ? 0.005 : -REV + 0.05; windowUnit(g, R, AX[i] - 1.1, AX[i] - 0.35, 0.02, 2.15, z, { lod, plain: true }); windowUnit(g, R, AX[i] - 0.2, AX[i] + 1.1, 0.9, 2.15, z, { lod });
        balcony(g, R, AX[i] - 1.4, AX[i] + 1.4, 0, { lod, kind: o.balcony || 'random' });
      }
      if (!lod) for (const i of wins) if (R.chance(0.45)) acUnit(g, R, AX[i] + R.pick([-1.35, 0.6]), R.range(0.1, 0.5), 0);
    }
    g.pop();
  });
  // ---- yard side: stair in the middle
  back(g, 0, () => {
    if (o.ground) { wall(g, 'plaster_worn', 0, W, 0, PL, [], { color: PLINTH }); }
    g.push(M.translate(0, y0, 0));
    const ops = [], fns = [];
    for (const [op, fn] of windowsRow(g, R, mat, lod, [0, 1, 3, 4], { grille: o.ground })) { ops.push(op); fns.push(fn); }
    if (o.ground) ops.push([AX[2] - 0.75, AX[2] + 0.75, 0, 2.2]); else ops.push([AX[2] - 0.5, AX[2] + 0.5, -0.9, 0.3]);       // door / half-landing window
    wall(g, mat, 0, W, 0, SH, ops, { flat, rev: REV }); fns.forEach((f) => f());
    if (o.ground) entrance(g, R, AX[2], 0, { lod }); else windowUnit(g, R, AX[2] - 0.5, AX[2] + 0.5, -0.9, 0.3, lod ? 0.005 : -REV + 0.05, { lod, plain: true, glass: 'glass' });
    if (!lod) { for (const i of [0, 1, 3, 4]) if (R.chance(0.5)) acUnit(g, R, AX[i] + R.pick([-1.35, 0.6]), R.range(0.1, 0.5), 0); g.bar('pipe_yellow', [0, 2.72, 0.09], [W, 2.72, 0.09], 0.03, 0.03, { seg: 5 }); }
    g.pop();
  });
  if (o.top) {
    // cornice, parapet, felt roof, two vent stacks and the roof hatch
    g.box('concrete', -W / 2, top - 0.14, -D / 2 - 0.12, W / 2, top, D / 2 + 0.12, { skip: 'xX' });
    g.box(mat, -W / 2, top, D / 2 - 0.3, W / 2, top + 0.5, D / 2, { skip: 'xXy' }); g.box(mat, -W / 2, top, -D / 2, W / 2, top + 0.5, -D / 2 + 0.3, { skip: 'xXy' });
    g.box('concrete', -W / 2, top + 0.5, D / 2 - 0.36, W / 2, top + 0.56, D / 2 + 0.06, { skip: 'xX' }); g.box('concrete', -W / 2, top + 0.5, -D / 2 - 0.06, W / 2, top + 0.56, -D / 2 + 0.36, { skip: 'xX' });
    g.box('concrete_cracked', -W / 2, top - 0.01, -D / 2 + 0.3, W / 2, top + 0.02, D / 2 - 0.3, { only: 'Y', color: FELT });
    for (const x of [-3.6, 3.6]) g.box('brick_yellow_b', x - 0.6, top, -1.8, x + 0.6, top + 1.25, -1.0, { skip: 'y' });
    g.box('metal_corrugated', -0.75, top, 1.2, 0.75, top + 1.0, 2.7, { skip: 'y', color: [0.7, 0.7, 0.7] });
  }
}

// end cap: the gable wall, 12 m wide, in facade space centred on u = 0; mostly blind, a small window per storey on some
function endCap(g, lod, o) {
  const R = RNG(o.seed); const mat = o.skin === 'brick' ? 'brick_yellow' : 'plaster'; const y0 = o.ground ? PL : 0; const top = y0 + SH;
  if (o.ground) wall(g, 'plaster_worn', -D / 2, D / 2, 0, PL, [], { color: PLINTH });
  const ops = o.window ? [[-0.6, 0.6, y0 + 0.9, y0 + 2.4]] : [];
  wall(g, mat, -D / 2, D / 2, y0, top, ops, { flat: lod > 0, rev: REV });
  if (o.window) windowUnit(g, R, -0.6, 0.6, y0 + 0.9, y0 + 2.4, lod ? 0.005 : -REV + 0.05, { lod, sill: !lod });
  if (o.top) { g.box('concrete', -D / 2 - 0.12, top - 0.14, -0.3, D / 2 + 0.12, top, 0.12); g.box(mat, -D / 2, top, -0.3, D / 2, top + 0.5, 0, { skip: 'y' }); g.box('concrete', -D / 2 - 0.06, top + 0.5, -0.36, D / 2 + 0.06, top + 0.56, 0.06); }
}

for (const skin of ['brick', 'plast']) {
  const f = 'apt4' + skin, S = { kind: 'merge', lods: 2 }; const sk = skin === 'brick' ? 'brick' : 'plaster';
  def(f + '_ground', { ...S, size: [W, PL + SH, D] }, (g, lod) => level(g, lod, { skin: sk, ground: true, seed: 11 }));
  def(f + '_ground_shop', { ...S, size: [W, PL + SH, D] }, (g, lod) => level(g, lod, { skin: sk, ground: true, shop: true, seed: 12 }));
  def(f + '_ground_shop_b', { ...S, size: [W, PL + SH, D] }, (g, lod) => level(g, lod, { skin: sk, ground: true, shop: true, seed: 15 }));
  def(f + '_mid_a', { ...S, size: [W, SH, D] }, (g, lod) => level(g, lod, { skin: sk, seed: 21 }));
  def(f + '_mid_b', { ...S, size: [W, SH, D] }, (g, lod) => level(g, lod, { skin: sk, seed: 22 }));
  def(f + '_mid_c', { ...S, size: [W, SH, D] }, (g, lod) => level(g, lod, { skin: sk, seed: 23 }));
  def(f + '_top', { ...S, size: [W, SH + 0.56, D] }, (g, lod) => level(g, lod, { skin: sk, top: true, seed: 31 }));
  def(f + '_end_ground', { ...S, size: [D, PL + SH, 0.3] }, (g, lod) => endCap(g, lod, { skin: sk, ground: true, seed: 41 }));
  def(f + '_end_mid', { ...S, size: [D, SH, 0.3] }, (g, lod) => endCap(g, lod, { skin: sk, window: true, seed: 42 }));
  def(f + '_end_top', { ...S, size: [D, SH + 0.56, 0.3] }, (g, lod) => endCap(g, lod, { skin: sk, top: true, seed: 43 }));
  defFamily(f, {
    type: 'block', use: { struct: ['BLOCK'], levels: [2, 5], weight: skin === 'brick' ? 3 : 3 }, section: W, depth: D, storey: SH, groundH: PL + SH,
    tintMats: skin === 'brick' ? ['brick_yellow'] : ['plaster'],
    ground: [f + '_ground'], shop: [f + '_ground_shop', f + '_ground_shop_b'], mid: [f + '_mid_a', f + '_mid_b', f + '_mid_c'], top: [f + '_top'],
    end: { ground: f + '_end_ground', mid: f + '_end_mid', top: f + '_end_top' },
    tints: skin === 'brick' ? [[1, 1, 1], [0.94, 0.93, 0.9], [1.05, 1.0, 0.93]] : [hex(0xdbc7a6), hex(0xb1a26a), hex(0xd8cdb4), hex(0xcfc9b8)].map((c) => c.map((v) => v * 1.6)),
  });
}
