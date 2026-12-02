// Car types and what a parked car starts with. Shared by the browser (public/src/vehicles.js) and the server
// (tools/export_items.mjs -> server/game/items.json "cars"; server/game/cars.go repeats rollCar with the same random numbers).
//   open:  an open load bed (its load can always be reached, nothing to lock)
//   cabin: the load space is part of the cabin (reachable from the seats)
//   seats: seats besides the driver's (things can be left on them)
import { mulberry32, hashStr } from './util.js';

export const CAR_TYPES = [
  { id: 'hatch', n: 'Compact hatchback', L: 3.5, W: 1.5, H: 1.45, vmax: 27, acc: 5.2, tank: 35, w: 22, cabin: 1, seats: 3 },
  { id: 'sedan', n: 'Sedan', L: 4.4, W: 1.72, H: 1.42, vmax: 32, acc: 6.0, tank: 45, w: 62, seats: 4 },
  { id: 'microvan', n: 'Microvan', L: 3.4, W: 1.45, H: 1.9, vmax: 23, acc: 4.2, tank: 36, w: 18, cabin: 1, seats: 6 },
  { id: 'suv', n: 'Off-roader', L: 4.6, W: 1.9, H: 1.78, vmax: 30, acc: 5.6, tank: 60, w: 10, cabin: 1, seats: 4 },
  { id: 'pickup', n: 'Pickup truck', L: 5.0, W: 1.85, H: 1.7, vmax: 28, acc: 5.0, tank: 60, w: 6, open: 1, seats: 1 },
  { id: 'minitruck', n: 'Mini truck', L: 3.5, W: 1.4, H: 1.9, vmax: 22, acc: 4.0, tank: 30, w: 9, open: 1, seats: 1 },
  { id: 'minibus', n: 'Marshrutka minibus', L: 5.4, W: 2.0, H: 2.35, vmax: 24, acc: 3.8, tank: 70, w: 7, cabin: 1, seats: 10 },
  { id: 'lorry', n: 'Box lorry', L: 6.6, W: 2.3, H: 2.9, vmax: 20, acc: 2.8, tank: 90, w: 3, seats: 1 },
];
export const CAR_COLORS = [[0xe8e8e4, 58], [0xb9bcc0, 12], [0x1c1d20, 9], [0x5a6068, 5], [0x2a4a7a, 4], [0x7a1e1c, 4], [0x2f5a3c, 2], [0xd8b020, 3], [0xc8c0a8, 3]];

// rollCar: the parked car with this id as the city left it. key: 1 in the ignition, 2 in the glovebox, 0 gone.
// The order of the random numbers matters: server/game/cars.go draws them the same way.
export function rollCar(id) {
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
