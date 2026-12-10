// Event scenes (design/wip/events/PLAN.md step 3): now and then a tile holds what is left of a call-out at the start of the
// outbreak: two or three ambulances at odd angles with medical staff among the infected, a National Guard checkpoint with
// soldiers, a chemical cordon with people in protective suits, a fire crew by its engines. Pure and deterministic (tile key and
// building ids, no shared random numbers), called at the end of deriveGame after specialCars, so the browser and the server's
// tile generator agree. The vehicles go into D.cars (parking() in specialcars.js); the infected of the scene are D.zev =
// [x, z, variant index (items.js ZOMBIE_VARIANTS), ...], spawned by the server when the tile is first populated (zombies.go).
import { parking } from './specialcars.js';
import { ZOMBIE_VARIANTS } from './items.js';

const strHash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };
const VI = (id) => ZOMBIE_VARIANTS.findIndex((v) => v.id === id);
// scene kinds: vehicles (first one leads), the infected (variant ids and weights), how many, how far they stand
export const SCENES = {
  medical: { cars: ['ambulance', 'ambulance', 'ambulance'], nCars: [2, 3], who: [['doctor', 1], ['scrubs', 1.3]], n: [8, 15], r: 12 },
  guard: { cars: ['guardtruck', 'guard4x4'], nCars: [1, 2], who: [['military', 1]], n: [6, 10], r: 11 },
  hazmat: { cars: ['guardtruck'], nCars: [0, 1], who: [['hazmat', 4], ['military', 1]], n: [6, 10], r: 10 },
  fire: { cars: ['firetruck', 'firetruck'], nCars: [1, 2], who: [['firefighter', 1]], n: [5, 8], r: 10 },
};
const CHANCE = 6;          // per cent of tiles with outdoor spawn points that hold a scene

export function eventScene(D, tx, tz, ground) {
  const key = tx + '_' + tz, h = strHash(key + ':event');
  if (h % 100 >= CHANCE || D.zout.length < 8) return null;
  const kinds = D.buildings.map((b) => b.kindName);
  const w = { medical: kinds.includes('MED') ? 8 : 3, guard: kinds.includes('POLICE') ? 6 : 3, hazmat: kinds.includes('INDUSTRIAL') ? 5 : 2, fire: kinds.includes('FIRE') ? 6 : 2 };
  let x = ((h >>> 8) % 1000) / 1000 * (w.medical + w.guard + w.hazmat + w.fire), kind = 'medical';
  for (const k of ['medical', 'guard', 'hazmat', 'fire']) { x -= w[k]; if (x < 0) { kind = k; break; } }
  const S = SCENES[kind], P = parking(D, tx, tz, ground), np = D.zout.length / 2;
  let r = h;
  const rnd = () => { r = Math.imul(r ^ (r >>> 15), 2246822507) + 0x9e3779b9 >>> 0; r ^= r >>> 13; return (r >>> 0) / 4294967296; };
  const nCars = S.nCars[0] + Math.floor(rnd() * (S.nCars[1] - S.nCars[0] + 1));
  // the place: an outdoor spawn point where the first vehicle fits (a few tries)
  for (let tries = 0; tries < 8; tries++) {
    const j = Math.floor(rnd() * np), cx = D.zout[j * 2], cz = D.zout[j * 2 + 1], a0 = rnd() * Math.PI * 2;
    const cars = [];
    if (nCars > 0) {
      const s = P.spot(S.cars[0], cx, cz, a0, 6); if (!s) continue;
      const id = P.park(S.cars[0], s[0], s[1], s[2]); if (!id) continue;
      cars.push(id);
      for (let k = 1; k < nCars; k++) {                                // the others beside it at odd angles
        const q = rnd() * Math.PI * 2, d = 5 + rnd() * 3, a = s[2] + (rnd() - 0.5) * 1.6;
        const s2 = P.spot(S.cars[k % S.cars.length], s[0] + Math.cos(q) * d, s[1] + Math.sin(q) * d, a, 5);
        if (s2) { const id2 = P.park(S.cars[k % S.cars.length], s2[0], s2[1], s2[2]); if (id2) cars.push(id2); }
      }
    }
    const tot = S.who.reduce((t, v) => t + v[1], 0), n = S.n[0] + Math.floor(rnd() * (S.n[1] - S.n[0] + 1)), zev = [];
    for (let i = 0; i < n; i++) {
      let y = rnd() * tot, id = S.who[0][0]; for (const [v, wv] of S.who) { y -= wv; if (y < 0) { id = v; break; } }
      const q = rnd() * Math.PI * 2, d = 2.5 + Math.sqrt(rnd()) * S.r, vi = VI(id);
      if (vi >= 0) zev.push(Math.round((cx + Math.cos(q) * d) * 100) / 100, Math.round((cz + Math.sin(q) * d) * 100) / 100, vi);
    }
    D.zev = zev;
    return { kind, x: cx, z: cz, cars };
  }
  return null;
}
