// Runs the tile worker under Node against real tiles (no browser needed).
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
globalThis.fetch = async (u) => {
  const p = new URL(u);
  try { const s = fs.readFileSync(p, 'utf8'); return { ok: true, json: async () => JSON.parse(s) }; } catch (e) { return { ok: false }; }
};
const results = [];
globalThis.self = { postMessage: (m) => results.push(m) };
await import('../src/tileworker.js');
const meta = JSON.parse(fs.readFileSync(new URL('data/meta.json', root)));
const tiles = process.argv.length > 2 ? [[+process.argv[2], +process.argv[3]]] : meta.tiles.slice().sort((a, b) => b[2] - a[2]).slice(0, 3).concat([[0, 0], [-15, -7], [1, -1]]);
let errs = 0;
const all = process.argv[2] === 'all';
const list = all ? meta.tiles : tiles;
let t0 = Date.now(), maxV = 0, tb = 0, tn = 0;
for (const [tx, tz] of list) {
  for (const mode of ['base', 'near']) {
    const s = Date.now();
    await self.onmessage({ data: { id: 1, tx, tz, mode, base: root.href } });
    const r = results.pop();
    const dt = Date.now() - s;
    if (mode === 'base') tb += dt; else tn += dt;
    if (r.error) { errs++; console.log('ERR', tx, tz, mode, r.error.slice(0, 600)); continue; }
    if (!all) {
      if (mode === 'base') console.log(tx, tz, 'base', dt + 'ms', 'bld', r.nb, 'farV', r.far ? r.far.pos.length / 3 : 0, 'roadsV', r.roads ? r.roads.pos.length / 3 : 0, 'areasV', r.areas ? r.areas.pos.length / 3 : 0, 'propsV', r.props ? r.props.pos.length / 3 : 0, 'cols', r.cols.length / 3, 'pop', Math.round(r.pop));
      else console.log(tx, tz, 'near', dt + 'ms', 'V', r.bld ? r.bld.pos.length / 3 : 0, 'segs', r.segs.length / 6, 'doors', r.doors.length, 'wins', r.wins.length, 'furn', r.furn.length, 'cars', r.cars.length / 4, 'zout', r.zout.length / 2, 'zin', r.zin.length / 3, 'signs', r.signs.length);
    } else if (r.bld) maxV = Math.max(maxV, r.bld.pos.length / 3);
    for (const k of ['far', 'bld', 'roads', 'areas', 'props']) if (r[k]) for (let i = 0; i < r[k].pos.length; i++) if (!Number.isFinite(r[k].pos[i])) { console.log('NaN in', k, tx, tz); errs++; break; }
  }
}
console.log('done', list.length, 'tiles, errors', errs, 'total ms', Date.now() - t0, 'base', tb, 'near', tn, 'maxNearVerts', maxV);
