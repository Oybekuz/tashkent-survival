// Items, loot tables, recipes, occupations, skills and car types for the Go server (single source: public/src/items.js):
//   node tools/export_items.mjs > server/game/items.json
import { ITEMS, T, RECIPES, ZOMBIE_VARIANTS, KIND_LOOT_MULT, OCCUPATIONS, SKILLS, XP_LEVELS } from '../public/src/items.js';
import { CAR_TYPES } from '../public/src/cartypes.js';
process.stdout.write(JSON.stringify({ items: ITEMS, loot: T, recipes: RECIPES, zombieVariants: ZOMBIE_VARIANTS, kindMult: KIND_LOOT_MULT, occupations: OCCUPATIONS, skills: SKILLS, xpLevels: XP_LEVELS, cars: CAR_TYPES }));
