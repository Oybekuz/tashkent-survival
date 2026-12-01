// Starts the game with one command (the start.sh / start.cmd scripts at the top of the project call this).
// Every step says what it does; anything missing is explained with the exact command to install it.
//
//   node tools/start.mjs              check requirements, get the textures and build the city on the first run, build and
//                                     start the server
//   node tools/start.mjs --check      only check the requirements and the game files, do not start anything
//   PORT=8081 node tools/start.mjs    use another port (default 8080)
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const PORT = +(process.env.PORT || 8080);
const CHECK = process.argv.includes('--check');
const BIN = path.join(ROOT, 'server', WIN ? 'tashkent-server.exe' : 'tashkent-server');

const ok = (t) => console.log('  ok    ' + t);
const step = (t) => console.log('\n' + t);
function fail(what, how) {
  console.log(`\nPROBLEM: ${what}\n`);
  for (const l of how) console.log('  ' + l);
  console.log('\nFix it, then run the start script again.');
  process.exit(2);
}

function linuxId() {
  try { const t = fs.readFileSync('/etc/os-release', 'utf8'); return ((t.match(/^ID=(.*)$/m) || [])[1] || '').replace(/"/g, '') + ' ' + ((t.match(/^ID_LIKE=(.*)$/m) || [])[1] || '').replace(/"/g, ''); } catch { return ''; }
}
function installGo() {
  if (WIN) return ['Install Go 1.22 or newer:', '  winget install --id GoLang.Go -e', 'or download the installer from https://go.dev/dl/', 'Then CLOSE this window and open a new one (so it finds "go").'];
  if (MAC) return ['Install Go 1.22 or newer:', '  brew install go', 'or download the installer from https://go.dev/dl/'];
  const id = linuxId();
  const lines = ['Install Go 1.22 or newer.'];
  if (/ubuntu|debian/.test(id)) lines.push('Ubuntu / Debian:', '  sudo snap install go --classic', '(the "golang-go" apt package is too old on Ubuntu 22.04 and earlier)');
  else if (/fedora|rhel/.test(id)) lines.push('Fedora:', '  sudo dnf install golang');
  else if (/arch/.test(id)) lines.push('Arch:', '  sudo pacman -S go');
  lines.push('Any Linux: download from https://go.dev/dl/ and follow https://go.dev/doc/install');
  lines.push('Then open a new terminal (so it finds "go").');
  return lines;
}

// 1. requirements
step('1. Checking what is installed');
const nodeMajor = +process.versions.node.split('.')[0];
if (nodeMajor < 20) fail(`Node.js ${process.version} is too old (20 or newer is needed).`, WIN ? ['winget install --id OpenJS.NodeJS.LTS -e', 'or download the LTS installer from https://nodejs.org'] : MAC ? ['brew install node', 'or download the LTS installer from https://nodejs.org'] : ['Install the LTS version from https://nodejs.org (or with your package manager / nvm).']);
ok(`Node.js ${process.version}`);
const gv = spawnSync('go', ['version'], { encoding: 'utf8', shell: WIN });
const gm = !gv.error && gv.status === 0 && /go(\d+)\.(\d+)/.exec(gv.stdout || '');
if (!gm) fail('Go is not installed (it builds and runs the game server).', installGo());
if (+gm[1] < 1 || (+gm[1] === 1 && +gm[2] < 22)) fail(`Go ${gm[1]}.${gm[2]} is too old (1.22 or newer is needed).`, installGo());
ok(`Go ${gm[1]}.${gm[2]}`);
// Python builds the city from the map data in git (tools/build_world.mjs), once and after map changes
const VENV = path.join(ROOT, 'tools', '.venv', WIN ? 'Scripts' : 'bin', WIN ? 'python.exe' : 'python');
let pyv = null;
for (const c of fs.existsSync(VENV) ? [[VENV]] : WIN ? [['py', '-3.12'], ['py', '-3.13'], ['py', '-3.11'], ['python']] : [['python3.12'], ['python3'], ['python3.13'], ['python3.11']]) {
  const r = spawnSync(c[0], [...c.slice(1), '-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
  const v = (r.stdout || '').trim().split('.').map(Number);
  if (r.status === 0 && v[0] === 3 && v[1] >= 11 && v[1] <= 13) { pyv = v.join('.'); break; }
}
if (!pyv) fail('Python 3.11, 3.12 or 3.13 is not installed (it builds the city from the map data, once).', WIN ? ['winget install --id Python.Python.3.12 -e', 'or download Python 3.12 from https://www.python.org/downloads/ (tick "Add python.exe to PATH")', 'Then CLOSE this window and open a new one.'] : MAC ? ['brew install python@3.12'] : /ubuntu|debian/.test(linuxId()) ? ['sudo apt install python3 python3-venv'] : ['Install Python 3.12 with your package manager (it needs the venv module).']);
ok(`Python ${pyv}`);
const free = os.freemem() / 1073741824, disk = (() => { try { const s = fs.statfsSync(ROOT); return s.bavail * s.bsize / 1073741824; } catch { return 99; } })();
if (disk < 2) fail(`only ${disk.toFixed(1)} GB of disk space is free here (about 2 GB is needed).`, ['Free some disk space, or clone the project onto another drive.']);
ok(`disk space ${disk.toFixed(0)} GB free, memory ${free.toFixed(1)} GB free`);

// 2. the textures (downloaded once, ~120 MB)
step('2. Textures and models (downloaded on the first run, about 120 MB, then reused)');
const setup = spawnSync(process.execPath, [path.join(ROOT, 'tools/setup.mjs'), '--only-files', ...(CHECK ? ['--check'] : [])], { cwd: ROOT, stdio: 'inherit' });
if (setup.status !== 0) fail('the game files could not be downloaded or checked (see the lines above).', ['Check the internet connection and run the start script again; finished downloads are kept.', 'Behind a proxy or firewall, download the files listed in tools/release.json by hand into the "dist" folder.']);
ok('textures and models are in place');
if (CHECK) { console.log('\nEverything needed is installed. Run the start script without --check to play.'); process.exit(0); }

// 3. the city: built from the map data in git on the first run (a few minutes) and after map changes
step('3. The city (built from the map data the first time and after map changes; a few minutes)');
const bw = spawnSync(process.execPath, [path.join(ROOT, 'tools/build_world.mjs'), '--if-needed'], { cwd: ROOT, stdio: 'inherit' });
if (bw.status !== 0) fail('the city could not be built (see the lines above).', ['The first build installs Python packages: it needs the internet.', 'Run the start script again; if it fails the same way, report the lines above in an issue.']);
ok('the city is built');

// 4. the server program (built with Go; rebuilt when its source changed)
step('4. Building the game server');
const newest = (dir) => { let t = 0; for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) { if (f.name !== 'testdata') t = Math.max(t, newest(p)); } else if (/\.(go|mod|sum)$/.test(f.name)) t = Math.max(t, fs.statSync(p).mtimeMs); } return t; };
if (!fs.existsSync(BIN) || fs.statSync(BIN).mtimeMs < newest(path.join(ROOT, 'server'))) {
  console.log('  building (the first time Go downloads a few small libraries; takes about a minute)…');
  const b = spawnSync('go', ['build', '-o', path.basename(BIN), '.'], { cwd: path.join(ROOT, 'server'), stdio: 'inherit', shell: WIN });
  if (b.status !== 0) fail('the server did not build (see the error above).', ['Make sure Go is 1.22 or newer and the internet works (Go downloads its libraries once).']);
}
ok('server built');

// 5. a free port
step(`5. Starting on port ${PORT}`);
const portFree = await new Promise((res) => { const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true))).listen(PORT); });
if (!portFree) {
  let ours = false; try { ours = (await fetch(`http://localhost:${PORT}/api/status`)).ok; } catch {}
  if (ours) { console.log(`\nThe game is already running. Open http://localhost:${PORT}/ in Chrome or Edge.`); process.exit(0); }
  fail(`port ${PORT} is used by another program.`, [WIN ? `Use another port:  set PORT=8081 && start.cmd` : `Use another port:  PORT=8081 ./start.sh`]);
}

fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
const srv = spawn(BIN, ['-addr', `:${PORT}`, '-root', '..', '-db', '../data/server.db'], { cwd: path.join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
const logf = fs.createWriteStream(path.join(ROOT, 'data/server.log'), { flags: 'a' });
let tail = '';
const keep = (d) => { logf.write(d); tail = (tail + d).slice(-4000); if (process.env.VERBOSE) process.stdout.write(d); };
srv.stdout.on('data', keep); srv.stderr.on('data', keep);
srv.on('exit', (code) => {
  console.log(`\nThe server stopped (exit code ${code}). Last lines of data/server.log:\n` + tail.split('\n').slice(-15).join('\n'));
  process.exit(code || 0);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { console.log('\nStopping the server…'); srv.kill('SIGINT'); });
let up = false;
for (let i = 0; i < 60 && !up; i++) { await new Promise((r) => setTimeout(r, 500)); try { up = (await fetch(`http://localhost:${PORT}/api/status`)).ok; } catch {} }
if (!up) { console.log('The server did not answer within 30 s. Last lines of data/server.log:\n' + tail); srv.kill('SIGINT'); process.exit(1); }
console.log(`
============================================================
  The game is running.  Open in Chrome or Edge:

      http://localhost:${PORT}/

  Create an account on the first screen, then play.
  Other people on your network can join with your computer's
  address instead of "localhost".
  Keep this window open while playing; press Ctrl+C to stop.
  Server log: data/server.log
============================================================`);
