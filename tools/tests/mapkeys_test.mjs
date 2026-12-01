// The compact map data (map/data/) keeps only the OSM tag keys listed in tools/world/mapdata.py KEYS. A pipeline stage that
// starts reading another key would silently see nothing: this test finds every tag lookup in tools/world/*.py
// (t.get('key'), t['key'], 'key' in t, on the usual tag variables) and fails on keys missing from KEYS.
//   node tools/tests/mapkeys_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../world');
const src = fs.readFileSync(path.join(DIR, 'mapdata.py'), 'utf8');
const m = src.match(/KEYS = sorted\(([\s\S]*?)\.split\(\)\)/);
if (!m) { console.log('FAIL KEYS not found in tools/world/mapdata.py'); process.exit(1); }
const KEYS = new Set(m[1].match(/'([^']*)'/g).map((s) => s.slice(1, -1)).join('').split(/\s+/).filter(Boolean));
// dictionaries with these names that are not OSM tags (metro transfer records and the like)
const NOT_TAGS = new Set(['where', 'direct']);
const V = '(?:t|tg|tags|tt|t_|tag)';
const RE = [new RegExp(`\\b${V}\\.get\\('([a-z_:]+)'`, 'g'), new RegExp(`\\b${V}\\['([a-z_:]+)'\\]`, 'g'), new RegExp(`'([a-z_:]+)' in ${V}\\b`, 'g')];
const missing = new Map(); let n = 0;
for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.py') && !['mapdata.py', 'patches.py', 'census.py'].includes(f))) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const re of RE) for (const x of text.matchAll(re)) {
    n++; const k = x[1];
    if (!KEYS.has(k) && !NOT_TAGS.has(k)) missing.set(k, (missing.get(k) || []).concat(f));
  }
}
const ok = n > 50 && !missing.size;
console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} tag lookups in tools/world, ${KEYS.size} keys kept in map/data` +
  (missing.size ? '; read but not kept: ' + [...missing].map(([k, f]) => `${k} (${[...new Set(f)].join(', ')})`).join(', ') +
    ' -> add them to KEYS in tools/world/mapdata.py and write map/data again (tools/build_world.sh --extract)' : ''));
process.exit(ok ? 0 : 1);
