// One download of the game for players and server hosts: the project as it is in git (HEAD) plus prebuilt programs for each
// platform in bin/<platform>/ (the game server and the world generator), so the start script needs only Node.js, not Go.
//   node tools/package.mjs [name=tashkent-survival-<date>-<commit>]     ->  dist/<name>.zip  and dist/<name>.SHA256
// Platforms: linux-x64, linux-arm64, win32-x64, darwin-x64, darwin-arm64 (Node's process.platform-process.arch). The binaries
// are pure Go (the database is modernc SQLite), built with CGO off. Commit first: only HEAD is packed. A git checkout with Go
// builds from source; the start script uses bin/ only in a download (no .git) or where Go is missing.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opt = {}) => { const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opt }); if (r.status !== 0) { console.error(r.stderr || r.error); process.exit(1); } return (r.stdout || '').trim(); };
const head = run('git', ['rev-parse', '--short', 'HEAD']);
if (run('git', ['status', '--porcelain', '--untracked-files=no'])) console.log('note: uncommitted changes are not in the package (only HEAD is packed)');
const name = process.argv[2] || `tashkent-survival-${new Date().toISOString().slice(0, 10)}-${head}`;
const PLAT = { 'linux-x64': ['linux', 'amd64'], 'linux-arm64': ['linux', 'arm64'], 'win32-x64': ['windows', 'amd64'], 'darwin-x64': ['darwin', 'amd64'], 'darwin-arm64': ['darwin', 'arm64'] };
const files = [], TMP = path.join(ROOT, 'dist', '.pkg-' + process.pid);   // built here, packed as bin/<platform>/, then deleted
for (const [plat, [os, arch]] of Object.entries(PLAT)) {
  const dir = path.join(TMP, 'bin', plat), exe = os === 'windows' ? '.exe' : '';
  fs.mkdirSync(dir, { recursive: true });
  for (const [out, pkg] of [['tashkent-server', '.'], ['tashkent-worldgen', './cmd/worldgen']]) {
    console.log(`building ${plat} ${out}`);
    run('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', path.join(dir, out + exe), pkg], { cwd: path.join(ROOT, 'server'), env: { ...process.env, CGO_ENABLED: '0', GOOS: os, GOARCH: arch } });
    files.push(path.join(dir, out + exe));
  }
  fs.writeFileSync(path.join(dir, 'SOURCE'), head + '\n'); files.push(path.join(dir, 'SOURCE'));
}
fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const zip = path.join(ROOT, 'dist', name + '.zip');
// --add-file keeps only the base name, under the --prefix given before it: one prefix per platform folder, then the tree's
run('git', ['archive', '--format=zip', ...files.flatMap((f) => [`--prefix=${name}/${path.relative(TMP, path.dirname(f)).split(path.sep).join('/')}/`, '--add-file=' + f]), `--prefix=${name}/`, '-o', zip, 'HEAD']);
fs.rmSync(TMP, { recursive: true, force: true });
const sum = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
fs.writeFileSync(path.join(ROOT, 'dist', name + '.SHA256'), `${sum}  ${name}.zip\n`);
console.log(`\n${path.relative(ROOT, zip)}  ${(fs.statSync(zip).size / 1048576).toFixed(0)} MB  sha256 ${sum}`);
