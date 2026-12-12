// Which kit part stands for a tree category or a furniture type. Parts are found by name pattern, so the lists grow with the kit;
// a category with no matching part yet is simply not drawn.
import { PARTS } from '../kit/index.js';

const TREE_PATTERNS = [            // index = tree category written by the world build (server/worldgen/s5green.go)
  [/^tree_plane.*(big|large|18|20|22)/, /^tree_plane/], [/^tree_plane/], [/^tree_(mulberry|elm|ash|court|yard)/], [/^tree_poplar/], [/^tree_pine/],
  [/^tree_(thuja|juniper)/], [/^tree_young/], [/^tree_(fruit|mulberry|court|elm|yard)/], [/^tree_(shrub|bush|rose)/],
  [/^tree_vine_top/],              // 9: grape trellis over a yard (plot generator only)
];
const FURN_PATTERNS = [            // index = furniture type
  [/^street_lamp_(arm|single|kerb)/], [/^street_lamp_(double|median)/, /^street_lamp_(arm|single)/], [/^street_(lamp_)?(pole_)?(utility|concrete)/, /^street_.*utility/], [/^street_.*(shelter|stop).*(old|green|arch)/, /^street_.*shelter/],
  [/^street_.*(shelter|stop).*(new|glass|flat)/, /^street_.*shelter/], [/^street_.*(bus|stop).*sign/, /^street_sign.*bus/], [/^street_(traffic_)?signal(?!.*arm)/, /^street_.*signal/], [/^street_bench/], [/^street_.*bin/], [/^street_lamp_(lantern|cluster)/],
];
const cache = new Map();
function match(patterns, key) {
  if (cache.has(key)) return cache.get(key);
  const names = Object.keys(PARTS).filter((n) => PARTS[n].kind === 'instance'); let out = [];
  for (const re of patterns) { out = names.filter((n) => re.test(n)); if (out.length) break; }
  out.sort(); cache.set(key, out); return out;
}
export function treePart(cat, seed) { const l = match(TREE_PATTERNS[cat] || [], 't' + cat); return l.length ? l[seed % l.length] : null; }
export function furnPart(type, seed) { const l = match(FURN_PATTERNS[type] || [], 'f' + type); return l.length ? l[seed % l.length] : null; }
