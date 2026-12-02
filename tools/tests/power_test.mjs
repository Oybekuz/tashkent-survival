// Power grid and room lights: node tools/tests/power_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Power, districtAt } from '../../public/src/w/power.js';
import { loadAll, GENERATORS, assemble } from '../../public/src/kit/load.js';
import { levelRooms, roomLights } from '../../public/src/kit/grid.js';
import { G } from '../../public/src/kit/geo.js';

const meta = JSON.parse(fs.readFileSync(new URL('../../public/world/meta.json', import.meta.url)));
const names = meta.districts; assert.ok(names.length === 13, 'meta.districts has the outskirts + 12 city districts');

for (const seed of [1, 2, 3, 7, 99]) {
  const p = new Power(names, seed);
  const fails = p.d.map((d) => d.fail);
  // outskirts go first, the government centre last
  assert.ok(fails[0] === Math.min(...fails), `seed ${seed}: outskirts fail first`);
  const late = ['Mirobod', 'Yakkasaroy', 'Shayxontohur'].map((n) => fails[names.indexOf(n)]);
  assert.ok(Math.min(...late) >= Math.max(...fails.filter((f, i) => !['Mirobod', 'Yakkasaroy', 'Shayxontohur'].includes(names[i]))) - 1.3, `seed ${seed}: government centre among the last`);
  for (let di = 0; di < names.length; di++) {
    const d = p.d[di];
    assert.ok(d.brown < d.fail && d.fail >= 3 && d.fail <= 22.5, `${names[di]}: brownout before blackout, blackout in days 3..22`);
    assert.equal(p.level(di, 0.5), 1, `${names[di]}: full power on the first day`);
    assert.equal(p.level(di, d.fail + 0.01), 0, `${names[di]}: dark after the blackout`);
    for (const [a, b] of d.outs) { assert.ok(a >= 1.5 && b <= d.brown, 'outages between day 1.5 and the brownout'); assert.equal(p.level(di, (a + b) / 2), 0, 'dark during an outage'); }
    let drops = 0; for (let t = d.brown; t < d.fail; t += 1 / 144) if (p.level(di, t) === 0) drops++; assert.ok(drops > 0, `${names[di]}: brownout has drops`);
  }
  const ev = p.events(0, 30); assert.equal(ev.filter((e) => e.state === 'blackout').length, names.length, 'one blackout event per district');
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].t >= ev[i - 1].t, 'events sorted');
  // generators
  const g = p.addGenerator(100, 100, 20, 5); assert.equal(p.at(0, 110, 100, 30), 1, 'generator powers its radius'); assert.equal(p.at(0, 130, 100, 30), 0, 'not beyond');
  p.run(0.5); assert.equal(g.fuel, 0, 'fuel burns'); assert.equal(p.at(0, 110, 100, 30), 0, 'dry generator gives nothing');
}

// district raster decode
assert.equal(districtAt([3, 256], 100, 100), 3); assert.equal(districtAt([1, 16, 2, 240], 5, 5), 1); assert.equal(districtAt([1, 16, 2, 240], 5, 20), 2); assert.equal(districtAt(null, 1, 1), 0);
const t00 = JSON.parse(fs.readFileSync(new URL('../../public/world/tiles/0_0.json', import.meta.url)));
assert.ok(t00.dz && t00.dz.reduce((s, v, i) => s + (i % 2 ? v : 0), 0) === 256, 'tile dz covers 256 cells');

// rooms, lamps and windows: lit glass appears only on rooms whose light is on
await loadAll();
const mask = (n) => new Uint8Array(n).fill(1);
let rooms = 0, on = 0;
for (const [name, nx, nz, levels] of [['apt9_band', 27, 8, 9], ['generic', 16, 10, 5], ['generic', 30, 12, 3], ['plot', 12, 18, 1]]) {
  for (const seed of [1, 2, 3, 4, 5]) {
    const bp = GENERATORS[name].gen({ nx, nz, mask: mask(nx * nz), levels, seed, struct: name === 'plot' ? 'PLOT' : 'BLOCK', kind: name === 'plot' ? 'G2' : 'APT' });
    if (!bp) continue;
    const g = new G(); assemble(g, bp, 0); const meshes = g.part().meshes;
    let litRooms = 0; for (let k = 0; k < bp.levels.length; k++) { const rm = levelRooms(bp, k); for (const r of rm.rooms) { rooms++; if (r.on) { on++; litRooms++; } assert.ok(rm.id[r.lamp] >= 0 && rm.rooms[rm.id[r.lamp]] === r, 'lamp inside its room'); } }
    assert.equal(roomLights(bp).length, litRooms, `${name} ${seed}: one light per lit room`);
    if (!litRooms) assert.ok(!meshes.glass_lit, `${name} ${seed}: no lit windows when no room is lit`);
  }
}
assert.ok(on / rooms > 0.05 && on / rooms < 0.3, `share of lit rooms ${(on / rooms).toFixed(2)}`);
console.log(`power + rooms: all passed (${rooms} rooms, ${on} lit)`);
