// Checksums of the built world (public/world/tiles, public/world/metro, public/world/meta.json), so a rebuild can be compared with an
// earlier one. Files are named as the browser asks for them (relative to public/: world/meta.json, world/tiles/...).
//   node tools/world_hash.mjs            write tools/world.sha256 (one line per file, sorted) — only when the world changes on purpose
//   node tools/world_hash.mjs --check    compare the current world with tools/world.sha256; exit 1 and list differences if any
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIST = path.join(ROOT, 'tools/world.sha256');
const PUB = path.join(ROOT, 'public');
const files = ['world/meta.json'];
for (const d of ['world/tiles', 'world/metro']) for (const f of fs.readdirSync(path.join(PUB, d)).sort()) files.push(`${d}/${f}`);
files.sort();
const lines = files.map((f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(PUB, f))).digest('hex').slice(0, 16) + '  ' + f);   // 64 bits per file is plenty to spot a change
if (!process.argv.includes('--check')) {
  fs.writeFileSync(LIST, lines.join('\n') + '\n');
  console.log(`wrote ${path.relative(ROOT, LIST)}: ${lines.length} files`);
  process.exit(0);
}
const want = new Map(fs.readFileSync(LIST, 'utf8').trim().split('\n').map((l) => { const [h, f] = l.split(/\s+/); return [f, h]; }));
const got = new Map(lines.map((l) => { const [h, f] = l.split(/\s+/); return [f, h]; }));
const diff = [];
for (const [f, h] of want) if (got.get(f) !== h) diff.push((got.has(f) ? 'changed ' : 'missing ') + f);
for (const f of got.keys()) if (!want.has(f)) diff.push('extra   ' + f);
if (!diff.length) { console.log(`world matches tools/world.sha256 (${want.size} files)`); process.exit(0); }
console.log(`${diff.length} of ${want.size} files differ:`);
for (const d of diff.slice(0, 40)) console.log('  ' + d);
process.exit(1);
