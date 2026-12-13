// Parity fixtures for the Go tests (run after changing public/src/items.js or public/src/cartypes.js):
//   node tools/export_fixtures.mjs
import { writeFileSync } from 'node:fs';
import { rollLoot, ZOMBIE_VARIANTS, variantRoll } from '../public/src/items.js';
import { rollCar } from '../public/src/cartypes.js';
import { Power } from '../public/src/w/power.js';
import { readFileSync } from 'node:fs';
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const loot = [];
const tables = [['fridge', 0], ['counter', 0], ['wardrobe', 0], ['chest', 0], ['shelf_food', 2], ['shelf_clothes', 0], ['corpse', 0], ['crate', 2], ['chest', 12], ['gunlocker', 5], ['trunk', 0], ['shelf_tools', 0], ['fireboard', 7], ['shelf_misc', 0], ['camp_crate', 0], ['corpse_military', 0]];
for (const [typ, kind] of tables) for (const seed of [1, 77, 4242]) {
  const parts = rollLoot(typ, kind, seed, 3, {}).map((it) => `${it.id}x${it.q}` + (it.c != null ? `c${it.c}` : '') + (it.u != null ? `u${it.u}` : '') + (it.m != null ? `m${it.m}` : ''));
  loot.push([typ, kind, seed, parts.join(',')]);
}
const cars = [];
for (let i = 0; i < 300; i++) {
  const tx = (i % 7) - 3, tz = Math.floor(i / 7) % 9 - 4, x = -900 + i * 137 % 1800, z = (i * 53) % 400;
  const id = `${tx}_${tz}:c${x}_${z}`, c = rollCar(id);
  cars.push([id, c.type.id, c.wreck, c.key, c.locked, c.alarm, r4(c.fuel), r4(c.hp)]);
}
for (let i = 0; i < 80; i++) {                                  // service vehicles (ids ending in 's<n>', public/src/specialcars.js)
  const id = `${i % 5 - 2}_${i % 3}:c${i * 211 % 2500}_${i * 97 % 2500}s${1 + i % 4}`, c = rollCar(id);
  cars.push([id, c.type.id, c.wreck, c.key, c.locked, c.alarm, r4(c.fuel), r4(c.hp)]);
}
// the power grid: levels per district over the first weeks for two configurations
const names = JSON.parse(readFileSync(new URL('../public/world/meta.json', import.meta.url))).districts;
const power = [];
for (const [seed, o] of [[987654321, { first: 3, last: 21 }], [12345, { first: 1, last: 9, over: { Chilonzor: 'on' } }]]) {
  const P = new Power(names, seed, o), lv = [];
  for (let t = 0; t < 24; t += 0.0137) for (let di = 0; di < names.length; di++) lv.push(+P.level(di, t).toFixed(6));
  power.push({ seed, o, lv });
}
writeFileSync(new URL('../server/game/testdata/power.json', import.meta.url), JSON.stringify({ names, power }));
writeFileSync(new URL('../server/game/testdata/loot.json', import.meta.url), JSON.stringify(loot));
// what a dead zombie drops = what the browser drew on it (bodies.js variantWorn): [variant index, look number, fem, ids rolled]
const zv = [];
ZOMBIE_VARIANTS.forEach((V, i) => { for (const lk of [1, 777, 4242, 31337, 99999]) for (const fem of [0, 1]) zv.push([i, lk, fem, variantRoll(V, lk, fem).filter((d) => d.got).map((d) => d.id).join(',')]); });
writeFileSync(new URL('../server/game/testdata/zombievar.json', import.meta.url), JSON.stringify(zv));
writeFileSync(new URL('../server/game/testdata/cars.json', import.meta.url), JSON.stringify(cars));
const n = {}; for (const c of cars) n[c[1]] = (n[c[1]] || 0) + 1;
console.log(loot.length, 'loot rows,', cars.length, 'cars:', JSON.stringify(n));
