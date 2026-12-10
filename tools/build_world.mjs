// Builds the city (public/world/tiles, public/world/meta.json, public/world/metro) and the map screen (public/overview.json) from the map data in git: map/data/ (the parts of the frozen
// OpenStreetMap extract and the SRTM relief the generator reads) + map/patches/ (corrections). See docs/WORLD.md.
//   node tools/build_world.mjs                  the whole world, every stage (minutes; the same world on every machine)
//   node tools/build_world.mjs --if-needed      only when the world is missing or was built from other data / generator code
//   node tools/build_world.mjs --from roads     only from a stage down, for quick work on one stage (after a whole build):
//                                               relief water roads plots green buildings pads bake pack metro aprons overview
//   node tools/build_world.mjs --extract        first write map/data again from the raw extract (node tools/setup.mjs --inputs),
//                                               only on purpose: a newer extract is a new world
//   add --verify to compare the result with tools/world.sha256; WORLD_JOBS=n limits the terrain bake and street stages to n processes
// Needs Node 20+ and Python 3.11-3.13 (the packages of tools/requirements.txt go to tools/.venv on the first run).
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

// ---- Python: tools/.venv with the pinned packages
const VPY = path.join(ROOT, 'tools', '.venv', WIN ? 'Scripts' : 'bin', WIN ? 'python.exe' : 'python');
function findPython() {
  for (const c of WIN ? [['py', '-3.12'], ['py', '-3.13'], ['py', '-3.11'], ['python']] : [['python3.12'], ['python3'], ['python3.13'], ['python3.11']]) {
    const r = spawnSync(c[0], [...c.slice(1), '-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
    const v = (r.stdout || '').trim().split('.').map(Number);
    if (r.status === 0 && v[0] === 3 && v[1] >= 11 && v[1] <= 13) return c;
  }
  return null;
}
if (!fs.existsSync(VPY)) {
  const py = findPython();
  if (!py) {
    stop(['Python 3.11, 3.12 or 3.13 is needed to build the city from the map data (only once, and after map changes).',
      WIN ? '  Install it:  winget install --id Python.Python.3.12 -e   then open a new terminal and run this again.'
        : process.platform === 'darwin' ? '  Install it:  brew install python@3.12'
          : '  Install it:  sudo apt install python3 python3-venv   (Ubuntu / Debian)   or your system\'s package manager.'].join('\n'), 2);
  }
  console.log('Setting up the map tools (tools/.venv: Python packages from tools/requirements.txt, once, ~100 MB)…');
  let r = spawnSync(py[0], [...py.slice(1), '-m', 'venv', path.join('tools', '.venv')], { stdio: 'inherit' });
  if (r.status !== 0) stop(WIN ? 'python -m venv failed.' : 'python3 -m venv failed: on Ubuntu / Debian install it with  sudo apt install python3-venv', 2);
  r = spawnSync(VPY, ['-m', 'pip', 'install', '-q', '-r', path.join('tools', 'requirements.txt')], { stdio: 'inherit' });
  if (r.status !== 0) { fs.rmSync(path.join(ROOT, 'tools', '.venv'), { recursive: true, force: true }); stop('Installing the Python packages failed (see above; it needs internet).', 2); }
}
const PYF = ['-I', '-X', 'utf8'];   // isolated (ignores PYTHON* variables), UTF-8 files and output (Windows defaults to cp1252)
const py = (script, ...a) => [VPY, ...PYF, script, ...a];
const env = { ...process.env, PYTHONHASHSEED: '0', PYTHONIOENCODING: 'utf-8' };   // set / dict order must not change between runs
function run(cmd) {
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit', env });
  if (r.status !== 0) stop(`FAILED: ${cmd.slice(cmd[1] === '-I' ? 1 + PYF.length : 1).join(' ')} (exit ${r.status})`);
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
  run(py('tools/extract.py', 'tools/osm_raw/uzbekistan.osm.pbf', 'tools/cache/features.pkl'));
  run(py('tools/world/mapdata.py', '--write', 'tools/cache/features.pkl'));
  FROM = 'relief';
}
if (!fs.existsSync('map/data/osm')) stop('map/data/osm is missing (it is in git: check out the repository again)');

// ---- what the world is built from: map data + patches + generator code. Kept in world/source.sha256 after a whole build;
// --if-needed compares it, a partial build requires that world/build was made from the same map data and patches.
const h = crypto.createHash('sha256');
const files = (d, re) => fs.readdirSync(d, { recursive: true }).filter((f) => re.test(f)).map((f) => path.join(d, f)).sort();
const pd = spawnSync(VPY, [...PYF, 'tools/world/patches.py', '--digest'], { encoding: 'utf8', env });
if (pd.status !== 0) { run(py('tools/world/patches.py', '--check')); process.exit(1); }
const dataH = crypto.createHash('sha256');
for (const f of ['map/data/relief.json', 'map/data/districts.json', 'map/data/relief.i16.gz', ...files('map/data/osm', /\.jsonl$/)]) dataH.update(f.replace(/\\/g, '/')).update(fs.readFileSync(f));
dataH.update(pd.stdout.trim());
const DATA = dataH.digest('hex');
h.update(DATA);
for (const f of [...files('tools/world', /\.(py|mjs|json)$/), 'tools/requirements.txt']) if (!f.includes('__pycache__')) h.update(f.replace(/\\/g, '/')).update(fs.readFileSync(f));
const SOURCE = h.digest('hex');
if (opt('--if-needed')) {
  const have = fs.existsSync('world/source.sha256') && fs.readFileSync('world/source.sha256', 'utf8').trim();
  if (have === SOURCE && fs.existsSync('public/world/meta.json') && fs.existsSync('public/world/tiles')) { console.log('The city is up to date with the map data.'); process.exit(0); }
  console.log(have ? 'The map data or the generator changed since the city was built: building it again.' : 'Building the city from the map data (once; a few minutes).');
}
if (FROM !== 'relief') {
  if (!fs.existsSync('world/build/roads.pkl')) stop('no earlier build in world/build: run the whole build first (node tools/build_world.mjs)');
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
step('relief', py('tools/world/s1_relief.py'));
step('water', py('tools/world/s2_water.py'));
step('roads', py('tools/world/s3_roads.py'));
if (on) { console.log('\n== streets'); run(py('tools/world/s3b_streets.py')); }
step('plots', py('tools/world/s7_plots.py'));
step('green', py('tools/world/s5_green.py'));
step('buildings', py('tools/world/s8_buildings.py'));
step('pads', [process.execPath, 'tools/world/tvtower_pads.mjs']);
step('bake', py('tools/world/bake_terrain.py'));
step('pack', py('tools/world/pack_tiles.py'));
step('metro', py('tools/world/s9_metro.py', '--install'));
// stage 8 leaves out the map buildings the metro stands in (world/build/metro_exclude.json), which the metro stage writes:
// when that list changed (a first build, a metro change), run 8 .. 9 again with it
if (sha('world/build/metro_exclude.json') !== EX0) {
  console.log('\n== second pass: buildings, bake, pack, metro with the metro\'s exclusions');
  for (const s of ['s8_buildings.py', 'bake_terrain.py', 'pack_tiles.py']) run(py('tools/world/' + s));
  run(py('tools/world/s9_metro.py', '--install'));
}
step('aprons', py('tools/world/s11_aprons.py'));      // free ground for terraces / car parks: after the last pack
step('overview', py('tools/world/s10_overview.py'));               // the map screen (public/overview.json, in git)
if (FROM === 'relief') { fs.writeFileSync('world/build/mapdata.sha256', DATA + '\n'); fs.writeFileSync('world/source.sha256', SOURCE + '\n'); }
else fs.rmSync('world/source.sha256', { force: true });          // a partial build: the next --if-needed builds everything again
console.log(`\nCity built in ${Math.round((Date.now() - t0) / 60000)} min. A running game server keeps its tile cache: delete data/gamedata/ before starting it on the new city.`);
if (opt('--verify')) run([process.execPath, 'tools/world_hash.mjs', '--check']);
