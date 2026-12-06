// What the game's physics has at one spot near road tunnels: terrain, every walkable surface over the point (height, centre,
// half sizes), and the tunnel records' samples within 12 m.   node tools/roadtunnel_probe.mjs <tile> <x> <z>   (world metres)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const warn = console.warn; console.warn = () => {};
const TB = await import(pathToFileURL(path.join(ROOT, 'public/src/w/tilebuild.js')).href); await TB.kitReady; console.warn = warn;
const { deriveGame } = await import(pathToFileURL(path.join(ROOT, 'public/src/gamedata.js')).href);
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/meta.json')));
const [k, x0, z0] = process.argv.slice(2); const [tx, tz] = k.split('_').map(Number); const X = +x0, Z = +z0;
const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, `public/world/tiles/${k}.bin.gz`))); const b = TB.decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
let j = JSON.parse(fs.readFileSync(path.join(ROOT, `public/world/tiles/${k}.json`)));
const mf = path.join(ROOT, `public/world/metro/${k}.json`); if (fs.existsSync(mf)) j = { ...j, mt: JSON.parse(fs.readFileSync(mf)) };
const t = TB.buildTile(b, j, tx, tz, { kinds: META.kinds, structs: META.structs, archetypes: META.archetypes, physics: true, state: {}, gens: [] }, 0);
const D = deriveGame(t.game, t.parts, tx, tz, b.h, 1);
console.log('terrain', TB.heightAt(b.h, X - tx * 256, Z - tz * 256).toFixed(2));
for (const s of D.surfs) { const dx = X - s.cx, dz = Z - s.cz, lx = dx * s.ux + dz * s.uz, lz = -dx * s.uz + dz * s.ux; if (Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue; console.log('surf h', (s.y + dx * s.gx + dz * s.gz).toFixed(2), 'c', s.cx.toFixed(1), s.cz.toFixed(1), 'hx', s.hx.toFixed(2), 'hz', s.hz.toFixed(2), 'lx', lx.toFixed(2)); }
for (const [ri, r] of (j.rt || []).entries()) { const p = r[6]; for (let i = 0; i < p.length / 8; i++) { const x = p[i * 8] / 10 + tx * 256, z = p[i * 8 + 1] / 10 + tz * 256; if (Math.hypot(x - X, z - Z) < 12) console.log('rt', ri, 'gi', r[5] + i, 'n', r[7], 'pt', x.toFixed(1), z.toFixed(1), 'y', p[i * 8 + 2] / 100, 'st', p[i * 8 + 5], 'wf', r[2] / 10, 't', p[i * 8 + 6], p[i * 8 + 7]); } }
