// (tools/tests/patchlocal/run.sh) compare the base and patched worlds: which files changed, which building / plot ids appeared or vanished, and whether any
// building that the patches do not name changed its record
import fs from 'node:fs';
import path from 'node:path';

const B = 'data/test/pw/base_tiles', P = 'data/test/pw/patched_tiles';
const patches = JSON.parse(fs.readFileSync('data/test/patches/test.json', 'utf8')).patches;
const named = new Set(patches.map((e) => e.osm || e.id));
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const changed = [];
for (const f of [...new Set([...fs.readdirSync(B), ...fs.readdirSync(P)])].sort()) {
  const a = path.join(B, f), b = path.join(P, f);
  if (!(fs.existsSync(a) && fs.existsSync(b)) || !fs.readFileSync(a).equals(fs.readFileSync(b))) changed.push(f);
}
console.log('changed files:', changed.length, changed);
for (const f of changed) {
  if (!f.endsWith('.json') || !fs.existsSync(path.join(B, f)) || !fs.existsSync(path.join(P, f))) continue;
  const a = read(path.join(B, f)), b = read(path.join(P, f));
  for (const [lst, ids] of [['b', 'bi'], ['hp', 'hi']]) {
    const zip = (d) => new Map((d[ids] || []).map((k, i) => [k, JSON.stringify((d[lst] || [])[i])]));
    const A = zip(a), Bb = zip(b);
    const gone = [...A.keys()].filter((k) => !Bb.has(k)).sort(), nw = [...Bb.keys()].filter((k) => !A.has(k)).sort();
    const moved = [...A.keys()].filter((k) => Bb.has(k) && A.get(k) !== Bb.get(k));
    if (gone.length || nw.length || moved.length) console.log(f, lst, 'gone', gone, 'new', nw, 'changed', moved, `(not named by a patch: ${JSON.stringify([...gone, ...nw, ...moved].filter((k) => !named.has(String(k).replace(/^h+/, ''))))})`);
    if (new Set(b[ids] || []).size !== (b[ids] || []).length) throw new Error('duplicate ids in ' + f);
  }
  const other = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !['b', 'bi', 'hp', 'hi'].includes(k) && !same(a[k], b[k]));
  if (other.length) console.log(f, 'other fields changed:', other);
}
// ids unique in the whole patched world
const seen = new Map();
for (const f of fs.readdirSync(P).filter((f) => f.endsWith('.json'))) {
  for (const i of read(path.join(P, f)).bi || []) { if (seen.has(i)) throw new Error(`building id ${i} in ${f} and ${seen.get(i)}`); seen.set(i, f); }
}
console.log('building ids in the world:', seen.size, 'all unique');
// every changed tile must touch a patched object's tile or a neighbour of it
const tiles = changed.map((f) => f.match(/^(-?\d+)_(-?\d+)/).slice(1).map(Number));
const has = (dir, t, i) => { const f = path.join(dir, `${t[0]}_${t[1]}.json`); return fs.existsSync(f) && (read(f).bi || []).includes(i); };
const core = tiles.filter((t) => fs.existsSync(path.join(P, `${t[0]}_${t[1]}.json`)) && [...named].some((i) => has(P, t, i) || has(B, t, i)));
const far = tiles.filter((t) => !core.some((c) => Math.abs(t[0] - c[0]) <= 1 && Math.abs(t[1] - c[1]) <= 1));
console.log(far.length || !core.length ? `FAIL: tiles changed far from every patch: ${JSON.stringify(far)}` : `ok   only tiles at the patches changed (${changed.length} files)`);
process.exit(far.length || !core.length ? 1 : 0);
