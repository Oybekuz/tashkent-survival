// Test runner. Two stages:
//   node tools/test.mjs light    main game mechanics, a few minutes: server build + Go tests, the fast kit tests (in
//                                parallel), then against a fresh test server: page smoke (no script errors anywhere),
//                                character, movement / climbing / health / melee, world settings
//   node tools/test.mjs full     everything: every Node test in parallel (all cores), client / server parity, every
//                                browser and server test against a fresh test server
//   node tools/test.mjs <stage> --only a,b     run only the named tests of that stage;  --list   list them
//   node tools/test.mjs <stage> --jobs 2       at most 2 things at once (Node tests, browser lanes, parity): a lighter load on
//                                              the PC, a longer run (default: Node tests on all cores, every lane at once)
// Logs: data/test/runs/<stage>-<time>/<test>.log. Exit code 1 when a test fails that is not listed in KNOWN below.
// Needs Go, Node, Google Chrome (CHROME=...), the world (node tools/setup.mjs); it starts its own test server on :8090
// (tools/testserver.sh: zombies off, materials given; TEST_PORT=<port> moves them), never the game server on :8080.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), stage = args.find((a, i) => !a.startsWith('--') && !['--only', '--jobs'].includes(args[i - 1])) || 'light';
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7) || (args.includes('--only') ? args[args.indexOf('--only') + 1] : '');
const jarg = args.find((a) => a.startsWith('--jobs=')) || (args.includes('--jobs') ? '--jobs=' + args[args.indexOf('--jobs') + 1] : '');
const JOBS = jarg ? Math.max(1, parseInt(jarg.slice(7), 10) || 1) : 0;   // 0: no limit
const B = 'http://localhost:8090';
// the browser tests take Chrome from CHROME (default /usr/bin/google-chrome); on Windows find Chrome or Edge when it is not set
if (!process.env.CHROME && process.platform === 'win32') {
  const pf = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const found = pf.flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]).find((f) => fs.existsSync(f));
  if (found) process.env.CHROME = found;
}
// failing tests whose cause is known and tracked; reported, but they do not fail the run (remove an entry when fixed)
const KNOWN = {
};

// node tests: name -> file (kit, pipeline, physics; no server)
const NODE_FAST = ['stair', 'power', 'house', 'aptpanel', 'tvtower', 'metroentry', 'bodies', 'bodies_mix', 'mapkeys'];
const NODE_ALL = fs.readdirSync(path.join(ROOT, 'tools/tests')).filter((f) => f.endsWith('_test.mjs') && f !== 'gamedata_test.mjs').map((f) => f.replace('_test.mjs', ''));
const nodeTest = (n) => ({ name: n, cmd: [process.execPath, `tools/tests/${n}_test.mjs`] });
const O = (n) => path.join('data/test/out', n);
// tests against a test server, one at a time per server; lane = { base, dir } of its server
const SERVER = {
  smoke: (L) => ['tools/tests/pages_smoke.mjs', L.base],
  envtest: (L) => ['tools/envtest.mjs', L.base, L.dir + '/game.json'],
  chartest: (L) => ['tools/chartest.mjs', L.base],
  movetest: (L) => ['tools/movetest.mjs', L.base, O('move')],
  wintest: (L) => ['tools/wintest.mjs', L.base, O('win')],
  qwalltest: (L) => ['tools/qwalltest.mjs', L.base, O('qwall')],
  buildtest: (L) => ['tools/buildtest.mjs', L.base, O('build')],
  supporttest: (L) => ['tools/supporttest.mjs', L.base, O('support')],
  carrytest: (L) => ['tools/carrytest.mjs', L.base],
  admintest: (L) => ['tools/admintest.mjs', L.base, L.dir],
  openingstest: (L) => ['tools/openingstest.mjs', L.base],
  hiprooftest: (L) => ['tools/hiprooftest.mjs', L.base, O('hiproof')],
  shuttertest: (L) => ['tools/shuttertest.mjs', L.base, O('shutter')],
  metrobuildtest: (L) => ['tools/metrobuildtest.mjs', L.base, O('metrobuild')],
  towertest: (L) => ['tools/towertest.mjs', L.base, O('tower')],
  olmazortest: (L) => ['tools/olmazortest.mjs', L.base, O('olm')],
  mptest: (L) => ['tools/mptest.mjs', O('mp'), L.base],
  synctest: (L) => ['tools/synctest.mjs', O('sync'), L.base],
  nettest: (L) => ['tools/nettest.mjs', O('net'), L.base],
  spawntest: (L) => ['tools/spawntest.mjs', '3', L.base],
  loadtest: (L) => ['tools/loadtest.mjs', '3', L.base],
  pvptest: (L) => ['tools/pvptest.mjs', O('pvp'), L.base, L.dir + '/game.json'],     // last in its lane: it changes the server's settings
};
const serverTest = (n, L) => ({ name: n, cmd: [process.execPath, ...SERVER[n](L)], env: n === 'pvptest' ? { DB: L.dir + '/build.db' } : {} });
// lanes for the full stage: each its own test server, balanced by duration (support ~270 s, tower ~190, build ~115, pvp ~100 ...)
const LANES = [
  { port: 8090, dir: 'data/test', tests: ['smoke', 'chartest', 'buildtest', 'synctest', 'pvptest', 'openingstest', 'hiprooftest', 'shuttertest'] },
  { port: 8091, dir: 'data/test2', tests: ['admintest', 'towertest', 'olmazortest', 'movetest', 'mptest', 'wintest', 'qwalltest'] },
  { port: 8092, dir: 'data/test3', tests: ['supporttest', 'nettest', 'spawntest', 'loadtest', 'carrytest', 'metrobuildtest', 'envtest'] },
];

const STAGES = {
  light: { go: true, node: NODE_FAST, lanes: [{ port: 8090, dir: 'data/test', tests: ['smoke', 'chartest', 'movetest', 'envtest'] }] },
  full: { go: true, node: NODE_ALL, parity: true, lanes: LANES },
};
// TEST_PORT=8390: the test servers on 8390, 8391 ... instead of 8090 ... (a second checkout running its tests beside this one)
if (process.env.TEST_PORT) for (const st of Object.values(STAGES)) for (const L of st.lanes) L.port += +process.env.TEST_PORT - 8090;
const S = STAGES[stage];
if (!S) { console.error(`unknown stage "${stage}": light | full`); process.exit(2); }
const pick = (list) => (only ? list.filter((n) => only.split(',').includes(n)) : list);
if (args.includes('--list')) { console.log(`${stage}: go tests; node: ${S.node.join(' ')}; ${S.parity ? 'parity; ' : ''}server lanes: ${S.lanes.map((L) => ':' + L.port + ' ' + L.tests.join(' ')).join(' | ')}`); process.exit(0); }

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const LOG = path.join(ROOT, 'data/test/runs', `${stage}-${stamp}`); fs.mkdirSync(LOG, { recursive: true });
const results = []; const t0 = Date.now();
const fmt = (ms) => (ms / 1000).toFixed(1).padStart(6) + ' s';
function run({ name, cmd, cwd = ROOT, env = {} }) {
  return new Promise((res) => {
    const s = Date.now(), log = fs.openSync(path.join(LOG, name + '.log'), 'w');
    const p = spawn(cmd[0], cmd.slice(1), { cwd, env: { ...process.env, ...env }, stdio: ['ignore', log, log] });
    const kill = setTimeout(() => p.kill('SIGKILL'), 20 * 60 * 1000);
    p.on('close', (code) => {
      clearTimeout(kill); fs.closeSync(log);
      const text = fs.readFileSync(path.join(LOG, name + '.log'), 'utf8'), last = text.trim().split('\n').filter((l) => l.trim()).slice(-1)[0] || '';
      const r = { name, ok: code === 0, ms: Date.now() - s, last: last.slice(0, 100), known: code !== 0 && KNOWN[name] };
      results.push(r);
      console.log(`${r.ok ? 'ok  ' : r.known ? 'KNOWN' : 'FAIL'} ${name.padEnd(14)} ${fmt(r.ms)}  ${r.ok ? '' : r.last}`);
      res(r);
    });
  });
}
async function pool(jobs, n) { const q = jobs.slice(); await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await run(q.shift()); })); }

console.log(`== ${stage} tests (logs: ${path.relative(ROOT, LOG)})`);
// 1. server: build, vet, Go tests  +  node tests in parallel (CPU-bound, one process each)
const jobs = [];
if (S.go && (!only || only.split(',').includes('go'))) jobs.push({ name: 'go', cmd: ['bash', '-c', 'gofmt -l game/sim.go >/dev/null && go vet ./... && go build -o tashkent-server . && go test ./...'], cwd: path.join(ROOT, 'server') });
for (const n of pick(S.node)) jobs.push(nodeTest(n));
await pool(jobs, JOBS || Math.max(2, os.cpus().length - 2));
// 2. client / server parity (browser and Node build the same tiles): alongside the server lanes
const wantParity = S.parity && (!only || only.split(',').includes('parity'));
const parityNow = wantParity && (!JOBS || JOBS > S.lanes.length);   // with --jobs it waits for a free slot after the lanes
// the parity test reads the game from the static server on :8123 (BASE moves it): start one for the run if none answers
let staticServer = null;
if (wantParity && !process.env.BASE && !(await fetch('http://localhost:8123/').then(() => true, () => false))) {
  staticServer = spawn(process.execPath, ['server.js', '8123'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50 && !(await fetch('http://localhost:8123/').then(() => true, () => false)); i++) await new Promise((r) => setTimeout(r, 200));
}
const parity = parityNow ? run({ name: 'parity', cmd: [process.execPath, 'tools/tests/gamedata_test.mjs'] }) : null;
// 3. against fresh test servers: one lane per server, the tests of a lane one after another, the lanes in parallel
async function lane(L) {
  const tests = pick(L.tests); if (!tests.length) return;
  const lane = { base: 'http://localhost:' + L.port, dir: L.dir };
  const ts = spawnSync('bash', ['tools/testserver.sh', '--build', '--fresh'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PORT: String(L.port), TESTDIR: L.dir } });
  if (ts.status !== 0) { results.push({ name: 'server:' + L.port, ok: false, ms: 0, last: 'did not start' }); console.log('FAIL test server :' + L.port + ' did not start'); return; }
  for (const n of tests) await run(serverTest(n, lane));
  stopServer(L.dir);
}
// a lane's server and its tile generator workers go when the lane is done: left running, three lanes' servers (each with six
// generator processes) plus the browsers ran a 31 GB machine out of memory (2026-12-16)
function stopServer(dir) {
  let pid = 0; try { pid = parseInt(fs.readFileSync(path.join(ROOT, dir, 'pid'), 'utf8'), 10); } catch { return; }
  if (!pid) return;
  const kids = process.platform === 'win32' ? [] : (spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).stdout || '').split(/\s+/).filter(Boolean).map(Number);
  for (const k of [pid, ...kids]) { try { process.kill(k, 'SIGTERM'); } catch { /* gone */ } }
  try { fs.unlinkSync(path.join(ROOT, dir, 'pid')); } catch { /* gone */ }
}
const lq = S.lanes.slice(), laneSlots = JOBS ? Math.max(1, JOBS - (parityNow ? 1 : 0)) : lq.length;
await Promise.all(Array.from({ length: Math.min(laneSlots, lq.length) }, async () => { while (lq.length) await lane(lq.shift()); }));
if (parity) await parity;
else if (wantParity) await run({ name: 'parity', cmd: [process.execPath, 'tools/tests/gamedata_test.mjs'] });
if (staticServer) staticServer.kill();
const bad = results.filter((r) => !r.ok && !r.known), known = results.filter((r) => r.known);
console.log(`== ${stage}: ${results.length - bad.length - known.length} passed, ${bad.length} failed${known.length ? `, ${known.length} known (${known.map((r) => r.name + ': ' + r.known).join('; ')})` : ''} in ${fmt(Date.now() - t0).trim()}`);
if (bad.length) console.log('failed: ' + bad.map((r) => `${r.name} (${path.relative(ROOT, path.join(LOG, r.name + '.log'))})`).join(', '));
process.exit(bad.length ? 1 : 0);
