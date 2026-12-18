// Builds the city (public/world/tiles, public/world/meta.json, public/world/metro) and the map screen (public/overview.json) from the map data in git: map/data/ (the parts of the frozen
// OpenStreetMap extract and the SRTM relief the generator reads) + map/patches/ (corrections). See docs/WORLD.md.
//   node tools/build_world.mjs                  the whole world, every stage (minutes; the same world on every machine)
//   node tools/build_world.mjs --if-needed      only when the world is missing or was built from other data / generator code
//   node tools/build_world.mjs --from roads     only from a stage down, for quick work on one stage (after a whole build):
//                                               relief water roads plots green buildings pads bake pack metro aprons overview
//   node tools/build_world.mjs --extract        first write map/data again from the raw extract (node tools/setup.mjs --inputs),
//                                               only on purpose: a newer extract is a new world
//   add --verify to compare the result with tools/world.sha256; WORLD_JOBS=n limits the stages to n parallel workers
// Needs Node 20+ and Go 1.22+ (the stages are the Go program server/cmd/worldgen, built here on the first run).
// MAP_PATCHES=<folder> builds with the patches of another folder (tests).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);
const WIN = process.platform === 'win32';
const args = process.argv.slice(2);
const opt = (n) => args.includes(n);
const STAGES = ['relief', 'water', 'roads', 'plots', 'green', 'buildings', 'pads', 'bake', 'pack', 'metro', 'aprons', 'overview'];
let FROM = 'relief';
if (opt('--from')) FROM = args[args.indexOf('--from') + 1];
if (!STAGES.includes(FROM)) { console.log(`unknown stage ${FROM} (one of: ${STAGES.join(' ')})`); process.exit(1); }
const stop = (msg, code = 1) => { console.log(msg); process.exit(code); };

// ---- the world generator: a Go program (server/cmd/worldgen), built here when its source is newer than the binary
const GOEXE = path.join(ROOT, 'server', WIN ? 'tashkent-worldgen.exe' : 'tashkent-worldgen');
{
  const newest = (dir) => { let t = 0; for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) { if (f.name !== 'testdata') t = Math.max(t, newest(p)); } else if (/\.(go|mod|sum)$/.test(f.name) && !f.name.endsWith('_test.go')) t = Math.max(t, fs.statSync(p).mtimeMs); } return t; };
  const src = Math.max(newest(path.join(ROOT, 'server', 'worldgen')), newest(path.join(ROOT, 'server', 'cmd', 'worldgen')), fs.statSync(path.join(ROOT, 'server', 'go.mod')).mtimeMs);
  if (process.env.TASHKENT_PREBUILT && fs.existsSync(GOEXE)) { /* the prebuilt generator of a download (tools/start.mjs) */ }
  else if (!fs.existsSync(GOEXE) || fs.statSync(GOEXE).mtimeMs < src) {
    console.log('Building the world generator (server/cmd/worldgen)…');
    const b = spawnSync('go', ['build', '-o', path.basename(GOEXE), './cmd/worldgen'], { cwd: path.join(ROOT, 'server'), stdio: 'inherit', shell: WIN });
    if (b.error || b.status !== 0) stop('The world generator did not build: Go 1.22 or newer is needed (https://go.dev/dl/), and the internet the first time.', 2);
  }
}
const JOBS = process.env.WORLD_JOBS ? ['-jobs', String(+process.env.WORLD_JOBS)] : [];
const wg = (...a) => [GOEXE, ...JOBS, ...a];
const env = { ...process.env };
function run(cmd) {
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit', env });
  if (r.status !== 0) stop(`FAILED: ${cmd.map((c) => path.basename(c)).join(' ')} (exit ${r.status})`);
}

// ---- the raw extract -> map/data (on purpose only)
fs.mkdirSync('world/build', { recursive: true }); fs.mkdirSync('tools/cache', { recursive: true });
// a world built before the browser's files moved to public/ (2026-12-02): world/tiles, world/meta.json and world/metro move to
// public/world/ instead of being built again (world/build and world/source.sha256 stay where they are)
for (const f of ['tiles', 'meta.json', 'metro']) if (fs.existsSync(path.join('world', f)) && !fs.existsSync(path.join('public', 'world', f))) {
  fs.mkdirSync(path.join('public', 'world'), { recursive: true }); fs.renameSync(path.join('world', f), path.join('public', 'world', f)); console.log(`moved world/${f} -> public/world/${f}`);
}
if (opt('--extract')) {
  if (!fs.existsSync('tools/osm_raw/uzbekistan.osm.pbf') || !fs.existsSync('tools/dem/N41E069.hgt')) stop('the raw inputs are missing: node tools/setup.mjs --inputs');
  console.log('== extract: raw OSM extract -> map/data (a new world if the extract changed)');
  run(wg('extract', 'tools/osm_raw/uzbekistan.osm.pbf'));
  FROM = 'relief';
}
if (!fs.existsSync('map/data/osm')) stop('map/data/osm is missing (it is in git: check out the repository again)');

// ---- what the world is built from: map data + patches + generator code. Kept in world/source.sha256 after a whole build;
// --if-needed compares it, a partial build requires that world/build was made from the same map data and patches.
const h = crypto.createHash('sha256');
const files = (d, re) => fs.readdirSync(d, { recursive: true }).filter((f) => re.test(f)).map((f) => path.join(d, f)).sort();
const pd = spawnSync(GOEXE, ['patches', '--digest'], { encoding: 'utf8', env });
if (pd.status !== 0) { run(wg('patches')); process.exit(1); }
const dataH = crypto.createHash('sha256');
for (const f of ['map/data/relief.json', 'map/data/districts.json', 'map/data/relief.i16.gz', ...files('map/data/osm', /\.jsonl$/)]) dataH.update(f.replace(/\\/g, '/')).update(fs.readFileSync(f));
dataH.update(pd.stdout.trim());
const DATA = dataH.digest('hex');
h.update(DATA);
for (const f of [...files('server/worldgen', /^[^/\\]*\.go$/).filter((f) => !f.endsWith('_test.go')), ...files('server/cmd/worldgen', /\.go$/), ...files('tools/world', /\.(mjs|json)$/), 'server/go.mod', 'server/go.sum']) h.update(f.replace(/\\/g, '/')).update(fs.readFileSync(f));
const SOURCE = h.digest('hex');
if (opt('--if-needed')) {
  const have = fs.existsSync('world/source.sha256') && fs.readFileSync('world/source.sha256', 'utf8').trim();
  if (have === SOURCE && fs.existsSync('public/world/meta.json') && fs.existsSync('public/world/tiles')) { console.log('The city is up to date with the map data.'); process.exit(0); }
  console.log(have ? 'The map data or the generator changed since the city was built: building it again.' : 'Building the city from the map data (once; a few minutes).');
}
if (FROM !== 'relief') {
  if (!fs.existsSync('world/build/roads.json.gz')) stop('no earlier build in world/build: run the whole build first (node tools/build_world.mjs)');
  const have = fs.existsSync('world/build/mapdata.sha256') && fs.readFileSync('world/build/mapdata.sha256', 'utf8').trim();
  if (have !== DATA) stop('The map data or patches changed since world/build was made: run the whole build (node tools/build_world.mjs).');
}

// ---- stages
const t0 = Date.now(); let on = false;
const sha = (f) => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : '');
const EX0 = sha('world/build/metro_exclude.json');
function step(name, cmd) {
  if (name === FROM) on = true;
  if (!on) return;
  console.log(`\n== ${name}`); const t = Date.now(); run(cmd); console.log(`   (${Math.round((Date.now() - t) / 1000)} s)`);
}
step('relief', wg('relief'));
step('water', wg('water'));
step('roads', wg('roads'));                 // with the street surfaces
step('plots', wg('plots'));
step('green', wg('green'));
step('buildings', wg('buildings'));
step('pads', [process.execPath, 'tools/world/tvtower_pads.mjs']);
step('bake', wg('bake'));
step('pack', wg('pack'));
step('metro', wg('metro'));
// stage 8 leaves out the map buildings the metro stands in (world/build/metro_exclude.json), which the metro stage writes:
// when that list changed (a first build, a metro change), run 8 .. 9 again with it
if (sha('world/build/metro_exclude.json') !== EX0) {
  console.log('\n== second pass: buildings, bake, pack, metro with the metro\'s exclusions');
  for (const s of ['buildings', 'bake', 'pack', 'metro']) run(wg(s));
}
step('aprons', wg('aprons'));               // free ground for terraces / car parks: after the last pack
step('overview', wg('overview'));           // the map screen (public/overview.json, in git)
if (FROM === 'relief') { fs.writeFileSync('world/build/mapdata.sha256', DATA + '\n'); fs.writeFileSync('world/source.sha256', SOURCE + '\n'); }
else fs.rmSync('world/source.sha256', { force: true });          // a partial build: the next --if-needed builds everything again
console.log(`\nCity built in ${Math.round((Date.now() - t0) / 60000)} min. A running game server keeps its tile cache: delete data/gamedata/ before starting it on the new city.`);
if (opt('--verify')) run([process.execPath, 'tools/world_hash.mjs', '--check']);
