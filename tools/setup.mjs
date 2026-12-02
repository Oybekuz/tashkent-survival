// Gets a fresh clone ready for development: installs the Node packages, builds the Go server and, on request, downloads the
// raw map sources listed in tools/release.json (checked by sha256). Textures and models (public/assets/) and the map data are in
// git; the city is built from the map data (node tools/build_world.mjs; ./start.sh does it on the first run).
//
//   node tools/setup.mjs                 the server (./start.sh does this too)
//   node tools/setup.mjs --dev           also the npm packages for the tests and tools (needs npm)
//   node tools/setup.mjs --inputs        also the raw map sources, only for writing map/data again (docs/WORLD.md)
//   node tools/setup.mjs --only-files    only download / unpack, do not build
//   node tools/setup.mjs --check         only verify what is already unpacked or downloaded
//
// TASHKENT_MIRROR=https://host/dir tries that folder first (your own server, a Drive mirror...).
// Downloads are kept in dist/ (ignored by git) and reused on the next run when their checksum still matches.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/release.json'), 'utf8'));
const DIST = path.join(ROOT, 'dist');
fs.mkdirSync(DIST, { recursive: true });

const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
const sha256 = (f) => new Promise((res, rej) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej);
});
const WIN = process.platform === 'win32';
const run = (cmd, argv, cwd = ROOT) => {
  console.log(`$ ${cmd} ${argv.join(' ')}${cwd !== ROOT ? `   (in ${path.relative(ROOT, cwd)})` : ''}`);
  const r = spawnSync(cmd, argv, { cwd, stdio: 'inherit', shell: WIN && cmd !== 'tar' });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} exited with ${r.status}`);
};
const have = (cmd) => { const r = spawnSync(cmd, ['version'], { stdio: 'ignore', shell: WIN }); return !r.error && r.status === 0; };

async function download(e) {
  const out = path.join(DIST, e.file);
  if (fs.existsSync(out) && fs.statSync(out).size === e.bytes && (await sha256(out)) === e.sha256) {
    console.log(`  ${e.file}: already downloaded`);
    return out;
  }
  if (args.has('--check')) throw new Error(`${e.file} is missing or damaged`);
  const urls = [...(process.env.TASHKENT_MIRROR ? [process.env.TASHKENT_MIRROR.replace(/\/$/, '') + '/' + e.file] : []), ...e.urls];
  for (const url of urls) {
    try {
      console.log(`  ${e.file} (${mb(e.bytes)}) <- ${url}`);
      const r = await fetch(url, { redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let got = 0, shown = 0;
      const src = Readable.fromWeb(r.body);
      src.on('data', (d) => {
        got += d.length;
        if (process.stdout.isTTY && got - shown > 4 * 1048576) { shown = got; process.stdout.write(`\r    ${mb(got)} / ${mb(e.bytes)}`); }
      });
      await pipeline(src, fs.createWriteStream(out + '.part'));
      if (process.stdout.isTTY) process.stdout.write('\n');
      const h = await sha256(out + '.part');
      if (h !== e.sha256) throw new Error(`checksum mismatch (got ${h.slice(0, 16)}…, want ${e.sha256.slice(0, 16)}…)`);
      fs.renameSync(out + '.part', out);
      return out;
    } catch (err) {
      console.log(`    failed: ${err.message}`);
      fs.rmSync(out + '.part', { force: true });
    }
  }
  throw new Error(`could not download ${e.file} from any of its URLs`);
}

// a marker per archive: unpacking again is skipped while the marker names the same checksum and the files are there
function unpacked(e) {
  const mk = path.join(DIST, e.file + '.unpacked');
  return fs.existsSync(mk) && fs.readFileSync(mk, 'utf8').trim() === e.sha256 && e.gives.every((p) => fs.existsSync(path.join(ROOT, p)));
}
function unpack(e, file) {
  if (unpacked(e)) { console.log(`  ${e.file}: already unpacked`); return; }
  if (args.has('--check')) throw new Error(`${e.file} is not unpacked`);
  // "clean": paths replaced as a whole (remove stale copies first so no old tile survives)
  for (const p of e.clean || []) fs.rmSync(path.join(ROOT, p), { recursive: true, force: true });
  run('tar', ['-xzf', file, '-C', ROOT, '--no-same-owner']);
  fs.writeFileSync(path.join(DIST, e.file + '.unpacked'), e.sha256 + '\n');
}

const major = +process.versions.node.split('.')[0];
if (major < 20) { console.error(`Node 20 or newer is needed (this is ${process.version}).`); process.exit(1); }
try {
  const want = M.files.filter((e) => e.default || args.has('--inputs'));
  if (want.length) console.log(`Large files (release ${M.release}):`);
  for (const e of want) unpack(e, await download(e));
  if (!args.has('--only-files') && !args.has('--check')) {
    if (args.has('--dev')) run('npm', ['ci', '--no-audit', '--no-fund']);
    if (have('go')) run('go', ['build', '-o', WIN ? 'tashkent-server.exe' : 'tashkent-server', '.'], path.join(ROOT, 'server'));
    else console.log('Go is not installed: skipped building the server (Go 1.22+ is needed to run the game; ./start.sh explains how to install it).');
  }
  if (!args.has('--only-files') && !args.has('--check')) console.log(`
Ready. Start the game with  ./start.sh  (Windows: start.cmd; it builds the city on the first run), then open
http://localhost:8080/ in Chrome or Edge.`);
} catch (err) {
  console.error('\nSetup failed: ' + err.message);
  process.exit(1);
}
