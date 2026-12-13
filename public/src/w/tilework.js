// Web worker shell around tilebuild.js: fetches a tile's data, builds its geometry, posts typed arrays back.
// Message in: { id, tx, tz, base, meta, detail, kitOnly }   detail 0 = near (full kit detail), 1 = middle, 2 = far.
import { addLeaves, addFurniture, dropTreesInside, decodeBin, buildTile, buildKit, buildInstances, kitReady } from './tilebuild.js';

const cache = new Map();
const METRO_DIR = (() => { try { return new URL(self.location.href).searchParams.get('metro') || 'world/metro/'; } catch (e) { return 'world/metro/'; } })();           // tile key -> { json, h }: detail changes rebuild only the kit meshes
async function gunzip(resp) { return new Response(resp.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
async function tileData(base, tx, tz) {
  const k = tx + '_' + tz; if (cache.has(k)) return cache.get(k);
  const [rb, rj] = await Promise.all([fetch(`${base}world/tiles/${k}.bin.gz`), fetch(`${base}world/tiles/${k}.json`)]);
  if (!rb.ok) return null;
  const d = { json: rj.ok ? await rj.json() : {}, bin: decodeBin(await gunzip(rb)) };
  // metro records (server/worldgen/metro.go); the directory can be overridden for look-dev with ?metro=<dir> on the worker url
  try { const r = await fetch(`${base}${METRO_DIR}${k}.json`); if (r.ok) d.json.mt = await r.json(); } catch (e) { /* no metro here */ }
  cache.set(k, d); if (cache.size > 40) cache.delete(cache.keys().next().value);
  return d;
}
const buffers = (meshes, tr) => { for (const k in meshes) for (const a of Object.values(meshes[k])) if (a && a.buffer) tr.push(a.buffer); };
self.onmessage = async (e) => {
  const { id, tx, tz, base, detail, kitOnly } = e.data; const meta = { ...e.data.meta, tx, tz };
  try {
    await kitReady;
    const d = await tileData(base, tx, tz);
    if (!d) { self.postMessage({ id, tx, tz, missing: true }); return; }
    if (kitOnly) {
      meta.h = d.bin.h; meta.cover = d.bin.cover;                            // terrain heights for the metro entrances' pits, ground cover (camps.js)
      const lamps = []; const inst = buildInstances(d.json, d.bin.h, meta, lamps); const out = {};
      const kit = buildKit(d.json, meta, detail, detail >= 2 ? inst : null, out); const tr = []; buffers(kit, tr);
      dropTreesInside(inst, out.foot);
      if (detail < 2) { addLeaves(inst, out.leaves, meta.state); addFurniture(inst, out.furniture); }
      const lights = new Float32Array([...out.lights, ...lamps]); tr.push(lights.buffer);
      for (const k in inst) tr.push(inst[k].buffer);
      const game = meta.physics === false || detail >= 2 ? null : { ...out.phys, furniture: out.furniture };
      self.postMessage({ id, tx, tz, kitOnly: true, detail, kit, lights, inst, holes: out.holes, clips: out.clips || [], game, parts: { leaves: out.leaves, switches: out.switches, windows: out.windows }, tags: out.tags }, tr); return;
    }
    const t = buildTile(d.bin, d.json, tx, tz, meta, detail);
    const heights = d.bin.h.slice(); const tr = [heights.buffer, t.terrain.pos.buffer, t.terrain.nor.buffer, t.terrain.wgt.buffer];
    buffers(t.meshes, tr); buffers(t.kit, tr); for (const k in t.inst) tr.push(t.inst[k].buffer); tr.push(t.lights.buffer);
    self.postMessage({ id, tx, tz, heights, terrain: t.terrain, meshes: t.meshes, kit: t.kit, inst: t.inst, lights: t.lights, parts: t.parts, holes: t.holes, clips: t.clips, game: t.game, tags: t.tags, dz: d.json.dz || null, detail }, tr);
  } catch (err) {
    self.postMessage({ id, tx, tz, error: String(err && err.stack || err) });
  }
};
