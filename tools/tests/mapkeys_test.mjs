// The compact map data (map/data/) keeps only the OSM tag keys listed in server/worldgen/mapwrite.go MapKeys. A pipeline stage
// that starts reading another key would silently see nothing: this test finds every tag lookup in server/worldgen/*.go
// (t["key"], Tags["key"], tag(t, "key"), tagSet(t, "key") on the usual tag variables) and fails on keys missing from MapKeys.
//   node tools/tests/mapkeys_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../server/worldgen');
const src = fs.readFileSync(path.join(DIR, 'mapwrite.go'), 'utf8');
const m = src.match(/var MapKeys = sortedFields\(`([^`]*)`\)/);
if (!m) { console.log('FAIL MapKeys not found in server/worldgen/mapwrite.go'); process.exit(1); }
const KEYS = new Set(m[1].split(/\s+/).filter(Boolean));
const V = '(?:t|tg|tags|tt|Tags)';
const RE = [new RegExp(`\\b${V}\\["([a-z_:]+)"\\]`, 'g'), new RegExp(`\\b(?:tag|tagSet)\\(${V}, "([a-z_:]+)"`, 'g')];
const missing = new Map(); let n = 0;
for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go') && !['mapwrite.go', 'mapdata.go', 'patchcheck.go', 'extract.go'].includes(f))) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const re of RE) for (const x of text.matchAll(re)) {
    n++; const k = x[1];
    if (!KEYS.has(k)) missing.set(k, (missing.get(k) || []).concat(f));
  }
}
const ok = n > 50 && !missing.size;
console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} tag lookups in server/worldgen, ${KEYS.size} keys kept in map/data` +
  (missing.size ? '; read but not kept: ' + [...missing].map(([k, f]) => `${k} (${[...new Set(f)].join(', ')})`).join(', ') +
    ' -> add them to MapKeys in server/worldgen/mapwrite.go and write map/data again (node tools/build_world.mjs --extract)' : ''));
process.exit(ok ? 0 : 1);
