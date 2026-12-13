// Kit registry. Every family module registers its parts with def(); getPart() builds a part on first use and caches it.
//   def(name, meta, build)
//     name   unique, lower_snake; the prefix before the first underscore is the family (one glTF file per family)
//     meta   { kind: 'merge' | 'instance', lods: 1..3, size: [x, y, z] nominal metres, ... free-form data used by placement }
//            merge    = baked into the tile mesh by the worker (buildings, walls: unique scale / tint per placement)
//            instance = drawn with GPU instancing (trees, lamps, furniture: many identical copies)
//     build  (g, lod, opt) => void   draws the part into the G (geo.js). lod 0 = full detail (close up), 1 = simplified (beyond ~150 m),
//            2 = silhouette only (beyond ~600 m; optional). Keep the outline identical across lods.
import { G } from './geo.js';

export const PARTS = {};
// Building families: how parts combine into a whole building (read by expand.js and by the placement stage of the world build).
export const FAMILIES = {};
export function defFamily(name, d) { if (FAMILIES[name]) throw new Error('duplicate family ' + name); FAMILIES[name] = { name, ...d }; }
const cache = new Map();
export function def(name, meta, build) {
  if (PARTS[name]) throw new Error('duplicate kit part ' + name);
  PARTS[name] = { name, family: name.split('_')[0], kind: 'merge', lods: 1, ...meta, build };
}
export function getPart(name, lod = 0) {
  const p = PARTS[name]; if (!p) throw new Error('unknown kit part ' + name);
  lod = Math.min(lod, p.lods - 1); const key = name + '#' + lod; let r = cache.get(key);
  if (!r) { const g = new G(); p.build(g, lod, p); r = g.part(); r.name = name; r.lod = lod; cache.set(key, r); }
  return r;
}
export { MATERIALS } from './materials.js';
