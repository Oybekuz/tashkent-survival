// Car types and what a parked car starts with. Shared by the browser (public/src/vehicles.js) and the server
// (tools/export_items.mjs -> server/game/items.json "cars"; server/game/cars.go repeats rollCar with the same random numbers).
//   open:  an open load bed (its load can always be reached, nothing to lock)
//   cabin: the load space is part of the cabin (reachable from the seats)
//   seats: seats besides the driver's (things can be left on them)
//   ins:   cabin insulation 0..1 (how slowly the cabin follows the outside air: heat.go CabinStep)         dmg: damage taken in crashes and from zombies (1 = an ordinary car; armour less)
//   special: a service vehicle (National Guard, ambulance, fire engine): never in the random roll of parked cars (w: 0, last in
//          the list), placed on purpose (public/src/specialcars.js) with an id ending in 's<n>' (carId) so that rollCar knows its
//          type. col: its paint; L: the whole length with bumpers and racks (collision), Lb: the body's; lk: the kind its boot rolls loot as (items.js 'trunk@<kind>')
import { mulberry32, hashStr } from './util.js';

export const CAR_TYPES = [
  { id: 'hatch', n: 'Compact hatchback', L: 3.5, W: 1.5, H: 1.45, vmax: 27, acc: 5.2, tank: 35, w: 22, cabin: 1, seats: 3, ins: 0.45 },
  { id: 'sedan', n: 'Sedan', L: 4.4, W: 1.72, H: 1.42, vmax: 32, acc: 6.0, tank: 45, w: 62, seats: 4, ins: 0.6 },
  { id: 'microvan', n: 'Microvan', L: 3.4, W: 1.45, H: 1.9, vmax: 23, acc: 4.2, tank: 36, w: 18, cabin: 1, seats: 6, ins: 0.35 },
  { id: 'suv', n: 'Off-roader', L: 4.6, W: 1.9, H: 1.78, vmax: 30, acc: 5.6, tank: 60, w: 10, cabin: 1, seats: 4, ins: 0.7 },
  { id: 'pickup', n: 'Pickup truck', L: 5.0, W: 1.85, H: 1.7, vmax: 28, acc: 5.0, tank: 60, w: 6, open: 1, seats: 1, ins: 0.5 },
  { id: 'minitruck', n: 'Mini truck', L: 3.5, W: 1.4, H: 1.9, vmax: 22, acc: 4.0, tank: 30, w: 9, open: 1, seats: 1, ins: 0.25 },
  { id: 'minibus', n: 'Marshrutka minibus', L: 5.4, W: 2.0, H: 2.35, vmax: 24, acc: 3.8, tank: 70, w: 7, cabin: 1, seats: 10, ins: 0.4 },
  { id: 'lorry', n: 'Box lorry', L: 6.6, W: 2.3, H: 2.9, vmax: 20, acc: 2.8, tank: 90, w: 3, seats: 1, ins: 0.45 },
  // weight 0 and last in the list: the roll of every ordinary car id stays what it was (append new ones at the end)
  { id: 'guardtruck', n: 'Armoured truck', L: 6.7, Lb: 6.2, W: 2.4, H: 3.0, vmax: 21, acc: 2.5, tank: 130, w: 0, cabin: 1, seats: 7, ins: 0.85, dmg: 0.3, special: 1, col: 0x343c47, lk: 5 },
  { id: 'guard4x4', n: 'Armoured patrol car', L: 6.4, Lb: 5.7, W: 2.4, H: 2.4, vmax: 25, acc: 3.3, tank: 100, w: 0, cabin: 1, seats: 3, ins: 0.8, dmg: 0.4, special: 1, col: 0x343c47, lk: 5 },
  { id: 'ambulance', n: 'Ambulance', L: 5.9, Lb: 5.6, W: 2.0, H: 2.65, vmax: 26, acc: 3.9, tank: 75, w: 0, cabin: 1, seats: 3, ins: 0.6, special: 1, col: 0xeeeeea, lk: 4 },
  { id: 'firetruck', n: 'Fire engine', L: 7.5, Lb: 7.2, W: 2.4, H: 3.1, vmax: 21, acc: 2.6, tank: 150, w: 0, seats: 3, ins: 0.6, dmg: 0.7, special: 1, col: 0xb01c18, lk: 14 },
];
export const SPECIAL_TYPES = CAR_TYPES.filter((t) => t.special);
export const SPECIAL_CODE = 20;           // the type field of a special vehicle in a tile's cars list: SPECIAL_CODE + index in SPECIAL_TYPES
export const GUARD_COLOR = 0x343c47;      // matte very dark navy-grey
export const CAR_COLORS = [[0xe8e8e4, 58], [0xb9bcc0, 12], [0x1c1d20, 9], [0x5a6068, 5], [0x2a4a7a, 4], [0x7a1e1c, 4], [0x2f5a3c, 2], [0xd8b020, 3], [0xc8c0a8, 3]];

// rollCar: the parked car with this id as the city left it. key: 1 in the ignition, 2 in the glovebox, 0 gone.
// The order of the random numbers matters: server/game/cars.go draws them the same way.
export function rollCar(id) {
  const sp = /s(\d+)$/.exec(id);
  if (sp) return rollSpecial(id, SPECIAL_TYPES[+sp[1] - 1] || SPECIAL_TYPES[0]);
  const rnd = mulberry32(hashStr(id));
  let r = rnd() * CAR_TYPES.reduce((a, t) => a + t.w, 0), type = CAR_TYPES[0];
  for (const t of CAR_TYPES) { r -= t.w; if (r <= 0) { type = t; break; } }
  let cr = rnd() * CAR_COLORS.reduce((a, t) => a + t[1], 0), color = CAR_COLORS[0][0];
  for (const t of CAR_COLORS) { cr -= t[1]; if (cr <= 0) { color = t[0]; break; } }
  const wreck = rnd() < 0.16;
  const fuel = rnd() < 0.25 ? 0 : type.tank * rnd() * 0.6;
  const hp = 25 + rnd() * 75;
  const key = rnd() < 0.2 ? 1 : (rnd() < 0.32 ? 2 : 0);
  const locked = rnd() < 0.42 ? 1 : 0;
  const alarm = rnd() < 0.1 ? 1 : 0;
  if (wreck) return { type, color, wreck, fuel: 0, hp: 0, key: 0, locked: 0, alarm: 0 };
  return { type, color, wreck, fuel, hp, key, locked, alarm };
}

// a service vehicle: kept up (more fuel, a sound engine), mostly locked, no alarm. server/game/cars.go rollSpecial repeats it.
function rollSpecial(id, type) {
  const rnd = mulberry32(hashStr(id));
  const wreck = rnd() < 0.08;
  const fuel = rnd() < 0.15 ? 0 : type.tank * (0.2 + rnd() * 0.6);
  const hp = 60 + rnd() * 40;
  const key = rnd() < 0.12 ? 1 : (rnd() < 0.25 ? 2 : 0);
  const locked = rnd() < 0.7 ? 1 : 0;
  if (wreck) return { type, color: type.col, wreck, fuel: 0, hp: 0, key: 0, locked: 0, alarm: 0 };
  return { type, color: type.col, wreck, fuel, hp, key, locked, alarm: 0 };
}

// the id of a parked car: the tile and where it was parked (decimetres); special vehicles add 's<n>' (n = 1 + index in SPECIAL_TYPES)
export function carId(tileKey, x, z, code) {
  return tileKey + ':c' + Math.round(x * 10) + '_' + Math.round(z * 10) + (code >= SPECIAL_CODE ? 's' + (code - SPECIAL_CODE + 1) : '');
}
// the type field for a tile's cars list of a special vehicle type id ('guardtruck', ...)
export function specialCode(typeId) { const i = SPECIAL_TYPES.findIndex((t) => t.id === typeId); return i < 0 ? -1 : SPECIAL_CODE + i; }
