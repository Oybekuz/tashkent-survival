// Tile gameplay data for the server: the same tile builder and deriveGame (public/src/gamedata.js) the browser runs, so walls, floors,
// stairs, doors, windows and containers (with their ids) are identical on both sides.
//
//   node tools/gamegen.mjs                       line protocol on stdin/stdout (used by the Go server's generator pool):
//       in:  {"tx":1,"tz":2,"seed":123,"out":"data/gamedata/1_2.json.gz"}
//       out: {"ok":true,"tx":1,"tz":2,"ms":1830,"bytes":412345}   or {"ok":false,"tx":1,"tz":2,"error":"..."}
//   node tools/gamegen.mjs 1,2 -16,-10 [--seed N] [--dir data/gamedata]    one-off: writes the files and prints the same lines
//
// File format (gzipped JSON, world metres, floats rounded to mm), version 1:
//   { v, tx, tz, seed,
//     buildings: [{ id, cx, cz, ux, uz, nx, nz, mask: "0101..", y0, base, top, levels: [[y, h]], k, kind, doors: [i], wins: [i],
//                   stairs: [[bx, bz, by, tx, tz, ty, dx, dz]] }],
//     segs:  [x0, z0, x1, z1, y0, y1, type, ref, block, r, ...]      (10 per segment; y0/y1 of +-1e9 = unbounded), segPids: [piece id or '']
//     surfs: [cx, cz, ux, uz, hx, hz, y, gx, gz, ...]                 (9 per surface)
//     holes: [cx, cz, ux, uz, hx, hz, ...]                            (6 per terrain hole: a stair opening, a metro entrance pit)
//     doors: [[id, x, z, ex, ez, y, w, kind, nx, nz, outside, locked, hp, bars, parent]],  wins: [[id, x, z, y0, y1, w, nx, nz, broken, lock, grille, bars]],
//     (bars: planks the world starts with, barricaded homes; kinds 4.. are yard gate leaves: public/src/gamedata.js;
//      parent: a wicket's gate leaf, index in doors, -1 for other doors)
//     furn: [[id, type, x, z, y, yaw, buildingIndex, piece]],  switches: [[id, x, y, z]],
//     zout: [x, z, ...], zin: [x, z, buildingIndex, ...], cars: [x, z, angle, type, ...], pop,
//     spaces: [{ id, x, z, ux, uz, a0, a1, l0, l1, y0, gy, c: [ceiling heights], fl, e, out }],
//     nobuild: [{ x, z, ux, uz, hx, hz, y0, y1 }] }   (metro rooms players build in: public/src/kit/fam_metro.js)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const warn = console.warn; console.warn = () => {}; console.log = (...a) => process.stderr.write(a.join(' ') + '\n');   // stdout is the protocol
const TB = await import(pathToFileURL(path.join(ROOT, 'public/src/w/tilebuild.js')).href); await TB.kitReady; console.warn = warn;
const { deriveGame } = await import(pathToFileURL(path.join(ROOT, 'public/src/gamedata.js')).href);
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json')));
const q = (v) => (Math.abs(v) >= 1e8 ? Math.sign(v) * 1e9 : Math.round(v * 1000) / 1000);

export function generate(tx, tz, seed) {
  const k = tx + '_' + tz, f = path.join(ROOT, `public/world/tiles/${k}.bin.gz`);
  if (!fs.existsSync(f)) return null;
  const json = fs.existsSync(path.join(ROOT, `public/world/tiles/${k}.json`)) ? JSON.parse(fs.readFileSync(path.join(ROOT, `public/world/tiles/${k}.json`))) : {};
  const mf = path.join(ROOT, process.env.METRO_DIR || 'public/world/metro', `${k}.json`); if (fs.existsSync(mf)) json.mt = JSON.parse(fs.readFileSync(mf));   // metro (metro.go)
  const raw = zlib.gunzipSync(fs.readFileSync(f)), bin = TB.decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const t = TB.buildTile(bin, json, tx, tz, { kinds: META.kinds, structs: META.structs, archetypes: META.archetypes, boundary: META.boundary, physics: true, state: {}, gens: [] }, 0);
  return deriveGame(t.game, t.parts, tx, tz, bin.h, seed, META.boundary);
}
export function pack(D, tx, tz, seed) {
  return {
    v: 1, tx, tz, seed,
    buildings: D.buildings.map((b) => ({ id: b.id, cx: q(b.cx), cz: q(b.cz), ux: q(b.ux), uz: q(b.uz), nx: b.nx, nz: b.nz, mask: Array.from(b.mask, (m) => (m ? 1 : 0)).join(''),
      y0: q(b.y0), base: q(b.base), top: q(b.top), levels: b.levels.map(([y, h]) => [q(y), q(h)]), k: b.k, kind: b.kindName, doors: b.doors, wins: b.wins,
      stairs: b.stairs.map((s) => [s.bx, s.bz, s.by, s.tx, s.tz, s.ty, s.dx, s.dz].map(q)) })),
    segs: D.segs.flatMap((s) => [s.x0, s.z0, s.x1, s.z1, s.y0, s.y1, s.type, s.ref, s.block, s.r].map(q)),
    segPids: D.segs.map((s) => s.pid || ''),                          // wall piece of each segment ('' = not a piece)
    surfs: D.surfs.flatMap((s) => [s.cx, s.cz, s.ux, s.uz, s.hx, s.hz, s.y, s.gx, s.gz].map(q)),
    holes: (D.holes || []).map(q),                                     // terrain holes: [cx, cz, ux, uz, hx, hz] * n
    doors: D.doors.map((d) => [d.id, q(d.x), q(d.z), q(d.ex), q(d.ez), q(d.y), q(d.w), d.kind, q(d.nx), q(d.nz), d.outside ? 1 : 0, d.locked, d.hp, d.bars0 || 0, d.parent]),
    wins: D.wins.map((w) => [w.id, q(w.x), q(w.z), q(w.y0), q(w.y1), q(w.w), q(w.nx), q(w.nz), w.broken ? 1 : 0, w.lock, w.grille ? 1 : 0, w.bars0 || 0]),
    furn: D.furn.map((f) => [f.id, f.t, q(f.x), q(f.z), q(f.y), q(f.a), f.b, f.n]),
    switches: D.switches.map((s) => [s.id, q(s.x), q(s.y), q(s.z)]),
    zout: D.zout.map(q), zin: D.zin.map(q), cars: D.cars.map(q), pop: D.pop,
    zmet: (D.zmet || []).map(q),
    zev: (D.zev || []).map(q),
    spaces: (D.spaces || []).map((s) => ({ ...s, x: q(s.x), z: q(s.z) })),   // metro rooms players build in (server/game/metrobuild.go)
    nobuild: (D.nobuild || []).map((s) => ({ ...s, x: q(s.x), z: q(s.z) })), // boxes nothing is built in: parked train cars
    links: (D.links || []).map((l) => ({ id: l.id, type: l.type, a: l.a.map(q), b: l.b.map(q), stops: l.stops ? l.stops.map(q) : null, power: l.power })),
  };
}
function write(tx, tz, seed, out) {
  const t0 = Date.now(), D = generate(tx, tz, seed);
  if (!D) return { ok: false, tx, tz, error: 'no such tile' };
  const buf = zlib.gzipSync(JSON.stringify(pack(D, tx, tz, seed)), { level: 6 });
  fs.mkdirSync(path.dirname(out), { recursive: true }); const tmp = out + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, out);
  return { ok: true, tx, tz, ms: Date.now() - t0, bytes: buf.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : d; };
  const seed = +opt('--seed', 1), dir = opt('--dir', path.join(ROOT, 'data/gamedata'));
  const reply = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  if (args.length) { for (const a of args) { const [tx, tz] = a.split(',').map(Number); try { reply(write(tx, tz, seed, path.join(dir, `${tx}_${tz}.json.gz`))); } catch (e) { reply({ ok: false, tx, tz, error: String(e.stack || e) }); } } }
  else {
    reply({ ready: true });
    for await (const line of readline.createInterface({ input: process.stdin })) {
      if (!line.trim()) continue; let r;
      try { const m = JSON.parse(line); r = write(m.tx, m.tz, m.seed ?? 1, path.resolve(ROOT, m.out)); } catch (e) { r = { ok: false, error: String(e.stack || e) }; }
      reply(r);
    }
  }
}
