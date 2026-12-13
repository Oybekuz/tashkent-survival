// Exports built city tiles to glTF 2.0 for Unity / Unreal / Blender / Godot.
//   node tools/export_area.mjs <tx0> <tz0> [tx1 tz1] [--lod 0|1] [--out export]
// One .gltf + .bin per tile, in world metres with +Y up and the tile's north-west corner at the origin; the node "tile" carries the
// tile offset (x = tx*256, z = tz*256) as its translation, so tiles line up when several are imported. Trees, lamps and other
// instanced objects are separate nodes that share one mesh per kit part. Materials reference ../public/assets/tex and ../kit/tex.
// The construction-grid structure of each building (walls, doors, floors) is written to <tile>.structure.json for gameplay ports.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.document = { createElement: () => ({ getContext: () => null }) };       // kit textures are painted only in the browser
const TB = await import('../public/src/w/tilebuild.js'); await TB.kitReady;
const { MATERIALS } = await import('../public/src/kit/materials.js');
const { getPart } = await import('../public/src/kit/index.js');

const args = process.argv.slice(2); const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const lod = +flag('--lod', 0), outDir = path.join(root, flag('--out', 'export')); const [a0, b0, a1 = a0, b1 = b0] = args.map(Number);
if (isNaN(a0)) { console.log('usage: node tools/export_area.mjs tx0 tz0 [tx1 tz1] [--lod 0|1] [--out dir]'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const meta = JSON.parse(fs.readFileSync(path.join(root, 'public/world/meta.json'), 'utf8'));
// world surface materials -> scanned texture sets (tile metres)
const WORLD = { terrain: ['gravel_floor', 2.6], water: [null, 1, [0.03, 0.06, 0.05], 0.05], pool: [null, 1, [0.05, 0.3, 0.35], 0.05], asphalt: ['asphalt_02', 4.2], asphalt2: ['asphalt_02', 3.4],
  dirtroad: ['dry_ground_01', 3.0], paver: ['concrete_pavers', 1.3], verge: ['gravel_floor', 2.6], kerbtop: ['concrete_wall_008', 2.0], concrete: ['concrete_wall_008', 2.6], ariq: ['cracked_concrete', 1.6], kerb: ['concrete_wall_008', 2.0] };

for (let tx = a0; tx <= a1; tx++) for (let tz = b0; tz <= b1; tz++) {
  const k = `${tx}_${tz}`; const fb = path.join(root, 'public/world/tiles', k + '.bin.gz'); if (!fs.existsSync(fb)) continue;
  const raw = zlib.gunzipSync(fs.readFileSync(fb)); const bin = TB.decodeBin(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const json = JSON.parse(fs.readFileSync(path.join(root, 'public/world/tiles', k + '.json'), 'utf8'));
  const t = TB.buildTile(bin, json, tx, tz, { kinds: meta.kinds, structs: meta.structs, archetypes: meta.archetypes, split: false }, lod);
  const g = { asset: { version: '2.0', generator: 'toshkent world export' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'tile ' + k, translation: [tx * 256, 0, tz * 256], children: [] }],
    meshes: [], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], accessors: [], bufferViews: [], buffers: [] };
  const chunks = []; let off = 0; const matIdx = {}, imgIdx = {};
  const view = (arr, target) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const pad = (4 - b.length % 4) % 4; g.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length, ...(target ? { target } : {}) }); chunks.push(b); if (pad) chunks.push(Buffer.alloc(pad)); off += b.length + pad; return g.bufferViews.length - 1; };
  const acc = (bv, type, comp, count, extra = {}) => { g.accessors.push({ bufferView: bv, componentType: comp, count, type, ...extra }); return g.accessors.length - 1; };
  const tex = (uri) => { if (imgIdx[uri] === undefined) { g.images.push({ uri }); g.textures.push({ sampler: 0, source: g.images.length - 1 }); imgIdx[uri] = g.textures.length - 1; } return { index: imgIdx[uri] }; };
  const material = (name) => {
    if (matIdx[name] !== undefined) return matIdx[name];
    let m; const kitName = name.startsWith('k:') ? name.slice(2).split('#')[0] : null;   // 'k:glass_lit#5' = lit glass of power district 5 (kept as its own material) const d = kitName ? MATERIALS[kitName] : null; const w = WORLD[name];
    const set = d ? d.tex : w ? w[0] : null; const col = d ? d.color || [1, 1, 1] : w && w[2] ? w[2] : [1, 1, 1];
    m = { name, pbrMetallicRoughness: { baseColorFactor: [...col.map((v) => Math.min(1, v)), 1], roughnessFactor: d ? d.rough ?? 1 : w && w[3] != null ? w[3] : 1, metallicFactor: d ? d.metal ?? (set ? 1 : 0) : set ? 1 : 0 }, extras: { tileMetres: d ? d.tile : w ? [w[1], w[1]] : [1, 1] } };
    if (set) { m.pbrMetallicRoughness.baseColorTexture = tex(`../public/assets/tex/${set}_d.jpg`); m.pbrMetallicRoughness.metallicRoughnessTexture = tex(`../public/assets/tex/${set}_arm.jpg`); m.normalTexture = tex(`../public/assets/tex/${set}_n.jpg`); m.occlusionTexture = tex(`../public/assets/tex/${set}_arm.jpg`); }
    if (d && d.canvas) m.pbrMetallicRoughness.baseColorTexture = tex(`../kit/tex/${d.canvas}.png`);
    if (d && d.alpha) { m.alphaMode = 'MASK'; m.alphaCutoff = 0.4; } if (d && d.double) m.doubleSided = true; if (name === 'water' || name === 'pool') { m.alphaMode = 'BLEND'; m.pbrMetallicRoughness.baseColorFactor[3] = 0.85; }
    g.materials.push(m); return (matIdx[name] = g.materials.length - 1);
  };
  // world-space UVs in the runtime are metres; glTF wants repeats: divide by the material's tile size
  const prim = (name, s, tile) => {
    const n = s.pos.length / 3; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < s.pos.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], s.pos[i + a]); hi[a] = Math.max(hi[a], s.pos[i + a]); }
    const at = { POSITION: acc(view(s.pos, 34962), 'VEC3', 5126, n, { min: lo, max: hi }) };
    if (s.nor) at.NORMAL = acc(view(s.nor instanceof Float32Array ? s.nor : Float32Array.from(s.nor, (v) => v / 127), 34962), 'VEC3', 5126, n);
    if (s.uv) { const uv = tile ? Float32Array.from(s.uv, (v, i) => v / tile[i % 2]) : s.uv; at.TEXCOORD_0 = acc(view(uv, 34962), 'VEC2', 5126, n); }
    if (s.col) { const c = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) c[i * 4 + a] = Math.min(255, s.col[i * 3 + a] * 2); c[i * 4 + 3] = 255; } at.COLOR_0 = acc(view(c, 34962), 'VEC4', 5121, n, { normalized: true }); }
    return { attributes: at, indices: acc(view(s.idx, 34963), 'SCALAR', s.idx instanceof Uint32Array ? 5125 : 5123, s.idx.length), material: material(name), mode: 4 };
  };
  const addMesh = (nm, prims) => { g.meshes.push({ name: nm, primitives: prims }); return g.meshes.length - 1; };
  // terrain (positions, int8 normals, no uv: use world-space projection in the target engine; the uv below is x/z in metres / 2.6)
  { const T = t.terrain; const n = T.pos.length / 3; const nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) nor[i * 3 + a] = T.nor[i * 4 + a] / 127; uv[i * 2] = T.pos[i * 3] + tx * 256; uv[i * 2 + 1] = T.pos[i * 3 + 2] + tz * 256; }
    const idx = TB.terrainIndex(1); const p = prim('terrain', { pos: T.pos, nor, uv, idx }, [2.6, 2.6]); g.nodes.push({ name: 'terrain', mesh: addMesh('terrain', [p]) }); g.nodes[0].children.push(g.nodes.length - 1); }
  const groups = [['ground', t.meshes, (n) => (WORLD[n] ? [WORLD[n][1], WORLD[n][1]] : [1, 1])], ['buildings', t.kit, () => null]];
  for (const [nm, dict, tileOf] of groups) { const prims = Object.entries(dict).map(([n, s]) => prim(n, s, tileOf(n))); if (prims.length) { g.nodes.push({ name: nm, mesh: addMesh(nm, prims) }); g.nodes[0].children.push(g.nodes.length - 1); } }
  // instanced objects: one mesh per kit part, one node per instance
  const partMesh = {};
  for (const [part, a] of Object.entries(t.inst)) {
    if (partMesh[part] === undefined) { const P = getPart(part, Math.min(lod, 1)); partMesh[part] = addMesh(part, Object.entries(P.meshes).map(([n, s]) => prim('k:' + n, s, null))); }
    for (let i = 0; i < a.length; i += 8) { const yaw = a[i + 3]; g.nodes.push({ name: part, mesh: partMesh[part], translation: [a[i], a[i + 1], a[i + 2]], rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], scale: [a[i + 4], a[i + 4], a[i + 4]], extras: { tint: [a[i + 5], a[i + 6], a[i + 7]] } }); g.nodes[0].children.push(g.nodes.length - 1); }
  }
  const buf = Buffer.concat(chunks); g.buffers.push({ uri: k + '.bin', byteLength: buf.length });
  fs.writeFileSync(path.join(outDir, k + '.bin'), buf); fs.writeFileSync(path.join(outDir, k + '.gltf'), JSON.stringify(g));
  console.log(`${k}: ${g.meshes.length} meshes, ${g.nodes.length} nodes, ${(buf.length / 1e6).toFixed(1)} MB`);
}
