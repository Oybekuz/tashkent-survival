// Turns a building record into placed kit parts.
//   expand(b) -> [{ part, m (3x4 matrix in the building's own frame), tint, tintMats }]
//   b = { fam, L, D, levels, seed, shop }   L = length along the facade (local x), D = depth (local z), metres
// The building frame: origin at the footprint centre on the ground, +x along the long side, +z toward the front (street) side.
import { FAMILIES, PARTS } from './index.js';
import { M, RNG } from './geo.js';

export function expand(b) {
  const F = FAMILIES[b.fam]; if (!F) return [];
  const R = RNG(b.seed >>> 0); const out = []; const tint = F.tints ? R.pick(F.tints) : null; const tm = F.tintMats ? new Set(F.tintMats) : null;
  const put = (part, m) => out.push({ part, m, tint, tintMats: tm });
  if (F.type === 'block') {
    const n = Math.max(1, Math.round(b.L / F.section)), sx = b.L / (n * F.section), sz = b.D / F.depth; const lv = F.single ? Math.max(1, b.levels) : Math.max(2, b.levels);
    const cap = F.maxLevels ? Math.min(lv, F.maxLevels) : lv;
    for (let i = 0; i < n; i++) {
      const x = -b.L / 2 + (i + 0.5) * F.section * sx;
      if (cap === 1) { put(R.pick(F.single), M.mul(M.translate(x, 0, 0), M.scale(sx, 1, sz))); continue; }
      for (let j = 0; j < cap; j++) {
        const y = j === 0 ? 0 : F.groundH + (j - 1) * F.storey;
        const name = j === 0 ? R.pick(b.shop && F.shop ? F.shop : F.ground) : j === cap - 1 ? R.pick(F.top) : R.pick(F.mid);
        put(name, M.mul(M.translate(x, y, 0), M.scale(sx, 1, sz)));
      }
    }
    if (F.end) for (const s of [1, -1]) for (let j = 0; j < cap; j++) {
      const y = j === 0 ? 0 : F.groundH + (j - 1) * F.storey; const name = cap === 1 ? F.end.single : j === 0 ? F.end.ground : j === cap - 1 ? F.end.top : F.end.mid;
      if (!name) continue;
      put(name, M.mul(M.translate(s * b.L / 2, y, 0), M.mul(M.rotY(s * Math.PI / 2), M.scale(sz, 1, 1))));
    }
  } else if (F.type === 'prefab') {
    const v = F.variants[b.variant || 0]; const P = PARTS[v.part];
    put(v.part, M.scale(b.L / P.size[0], 1, b.D / P.size[2]));
  }
  return out;
}
