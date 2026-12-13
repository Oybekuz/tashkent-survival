// City power grid after the outbreak. Pure logic (no three.js, no DOM): shared by the world viewer and the game.
//
// Time t is in days since the outbreak (day 0 00:00); hours = (t % 1) * 24.
// Every district (meta.districts; index 0 = the outskirts outside the city districts) runs through:
//   normal -> rolling outages (a few hours dark, then back) -> brownout (flicker, dips, short drops) -> blackout (for good).
// The outskirts hang on the regional grid and fail first; the government centre (Mirobod, Yakkasaroy, Shayxontohur) last.
// Generators keep a radius powered while they have fuel, whatever the district does.
// Everything is deterministic from the seed, so a save only needs { seed, generators }. In the game the server decides: it sends
// { mode, first, last, seed, over } (server/game/power.go repeats this schedule; mode 'on' / 'off' and forced districts in over).

const H = 1 / 24;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// integer maths: the server (server/game/power.go) gets the same numbers
const hash = (a, b, c = 0) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2246822519)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const LAST = ['Mirobod', 'Yakkasaroy', 'Shayxontohur'];   // ministries, hospitals and the TV centre are kept on longest

export class Power {
  // names: district names (index 0 = outskirts); o.first / o.last: day range of the final blackouts; o.mode: 'schedule' | 'on' | 'off';
  // o.over: { district name: 'on' | 'off' } forced whatever the mode
  constructor(names, seed = 1, o = {}) {
    this.names = names; this.seed = seed >>> 0; this.gens = []; this.mode = o.mode || 'schedule'; this.over = {};
    for (const k in o.over || {}) { const i = names.indexOf(k); if (i >= 0) this.over[i] = o.over[k] === 'on' ? 1 : 0; }
    const first = (o.first || o.last) ? o.first : 3, last = (o.first || o.last) ? o.last : 21, R = rng(this.seed ^ 0x9e3779b9);
    const mid = names.map((n, i) => i).filter((i) => i > 0 && !LAST.includes(names[i]));
    for (let i = mid.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [mid[i], mid[j]] = [mid[j], mid[i]]; }
    const late = names.map((n, i) => i).filter((i) => LAST.includes(names[i]));
    const order = [0, ...mid, ...late]; const n = order.length;
    this.d = names.map(() => null);
    order.forEach((di, k) => {
      const fail = di === 0 ? first + R() * 1.5 : first + 1.5 + (last - first - 1.5) * (k / Math.max(1, n - 1)) + (R() - 0.5) * 1.2;
      const brown = fail - (0.6 + R() * 1.0);                        // brownout starts 0.6 - 1.6 days before the end
      const outs = []; let t = 1.5 + R() * 1.5;                       // rolling outages (2 - 9 h each) from day 1.5 until the brownout
      while (t < brown - 0.4) { const len = (2 + R() * 7) * H; outs.push([t, t + len]); t += len + 0.8 + R() * 2.5; }
      this.d[di] = { name: names[di], fail, brown, outs };
    });
  }
  // supply of a district at time t: 0 (dark) .. 1 (normal). Brownouts dip and drop in 10-minute slots.
  level(di, t) {
    if (this.over[di] !== undefined) return this.over[di];
    if (this.mode === 'on') return 1; if (this.mode === 'off') return 0;
    const d = this.d[di] || this.d[0]; if (!d) return 1;
    if (t >= d.fail) return 0;
    for (const [a, b] of d.outs) if (t >= a && t < b) return 0;
    if (t >= d.brown) {
      const slot = Math.floor(t * 144), r = hash(this.seed, di, slot), k = (t - d.brown) / (d.fail - d.brown);
      if (r < 0.12 + 0.45 * k) return 0;                         // drops get more frequent toward the end
      return 0.45 + 0.4 * hash(this.seed, di, slot + 99991);     // dimmed supply
    }
    return 1;
  }
  // state name for the HUD / game messages
  state(di, t) {
    if (this.over[di] !== undefined || this.mode !== 'schedule') return this.level(di, t) > 0 ? 'on' : 'blackout';
    const d = this.d[di] || this.d[0]; if (!d) return 'on';
    if (t >= d.fail) return 'blackout';
    for (const [a, b] of d.outs) if (t >= a && t < b) return 'outage';
    if (t >= d.brown) return 'brownout';
    return 'on';
  }
  // flicker multiplier for lights on a failing supply (call per frame with real seconds; 1 when the supply is steady)
  flicker(di, t, sec) {
    if (this.over[di] !== undefined || this.mode !== 'schedule') return 1;
    const d = this.d[di] || this.d[0]; if (!d || t < d.brown || t >= d.fail) return 1;
    const f = Math.sin(sec * 31.7 + di) * Math.sin(sec * 7.3 + di * 3) * Math.sin(sec * 2.1);
    return f > 0.55 ? 0.15 : 1 - 0.18 * Math.max(0, f);
  }
  // transitions between t0 and t1 (for notices): [{ t, di, name, state }]
  events(t0, t1) {
    const out = [];
    if (this.mode !== 'schedule') return out;
    for (let di = 0; di < this.d.length; di++) { const d = this.d[di]; if (!d) continue;
      for (const [a, b] of d.outs) { if (a > t0 && a <= t1) out.push({ t: a, di, name: d.name, state: 'outage' }); if (b > t0 && b <= t1) out.push({ t: b, di, name: d.name, state: 'restored' }); }
      if (d.brown > t0 && d.brown <= t1) out.push({ t: d.brown, di, name: d.name, state: 'brownout' });
      if (d.fail > t0 && d.fail <= t1) out.push({ t: d.fail, di, name: d.name, state: 'blackout' });
    }
    return out.sort((a, b) => a.t - b.t);
  }
  // generators: { x, z, r, fuel (hours), on } in world metres; a running generator powers everything within r
  addGenerator(x, z, r = 22, fuel = 10) { const g = { id: this.gens.length + 1, x, z, r, fuel, on: true }; this.gens.push(g); return g; }
  generatorAt(x, z) { for (const g of this.gens) if (g.on && g.fuel > 0 && (x - g.x) ** 2 + (z - g.z) ** 2 < g.r * g.r) return g; return null; }
  // burn fuel for dt days of game time
  run(dtDays) { for (const g of this.gens) if (g.on && g.fuel > 0) g.fuel = Math.max(0, g.fuel - dtDays * 24); }
  // supply at a point: the district's level, or full power under a running generator
  at(di, x, z, t) { return this.generatorAt(x, z) ? 1 : this.level(di, t); }
}

// District index at tile-local metres from a tile's `dz` record (16 m cells, run-length coded, 16 x 16)
export function districtAt(dz, lx, lz) {
  if (!dz) return 0;
  const i = Math.min(15, Math.max(0, Math.floor(lx / 16))), j = Math.min(15, Math.max(0, Math.floor(lz / 16))); let k = j * 16 + i;
  for (let p = 0; p < dz.length; p += 2) { if (k < dz[p + 1]) return dz[p]; k -= dz[p + 1]; }
  return 0;
}
