// Exports the kit to glTF 2.0 for use in other engines (Unity, Unreal, Blender, Godot all import it).
//   node tools/kit_build.mjs            ->  kit/<family>.gltf + kit/<family>.bin + kit/kit.json
// One file per family; one node per part and detail level ("name", "name_LOD1", ...). Y is up, units are metres.
// Materials reference the shared scanned textures in public/assets/tex and the painted ones in kit/tex (node tools/kit_textures.mjs).
// Vertex colours (COLOR_0) are per-part tints; values above 1 are clamped here and the exact tint is kept in the node extras.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS, FAMILIES, getPart, MATERIALS, loadAll } from '../public/src/kit/load.js';
const failed = await loadAll((m) => console.error('ERROR ' + m));

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'kit'); fs.mkdirSync(out, { recursive: true });
// Grid pieces: every wall / attachment piece in every style becomes a part "grid_<style>__<piece>" (file grid_<style>.gltf), outside facing +Z,
// drawn as a single edge at 3.0 m storey height: x 0..1.5, wall centred on z = 0. Posts ("grid_<style>__post") join them at corners.
const { PIECES, STYLES, CELL, STOREY } = await import('../public/src/kit/grid.js');
const { RNG } = await import('../public/src/kit/geo.js');
for (const st of Object.keys(STYLES)) {
  for (const [pn, P] of Object.entries(PIECES)) {
    if (P.player === false) continue;
    const name = `grid_${st}__${pn}`; if (PARTS[name]) continue;
    PARTS[name] = { name, family: 'grid_' + st, kind: 'piece', lods: Math.min(2, P.lods), piece: pn, style: st, pieceType: P.type, open: P.open || null, door: P.door || null, cells: P.cells || 1,
      build: (g, lod) => P.build(g, lod, { style: STYLES[st], h: P.h ?? STOREY, R: RNG(7), outside: true, ground: false, top: false, level: 1, opt: {} }) };
  }
  const S = STYLES[st]; const W = 0.25 / 2 + 0.012;
  PARTS[`grid_${st}__post`] = { name: `grid_${st}__post`, family: 'grid_' + st, kind: 'piece', lods: 1, piece: 'post', style: st, build: (g) => g.box(S.ext, -W, 0, -W, W, STOREY, W, { skip: 'y', color: S.extTint }) };
}
const fams = {};
for (const n of Object.keys(PARTS).sort()) (fams[PARTS[n].family] ||= []).push(n);
const catalog = { format: 'glTF 2.0, +Y up, metres; building parts: origin at footprint centre on the ground, +X along the facade, +Z toward the front', parts: {}, families: FAMILIES, materials: MATERIALS };
let totalTris = 0, totalBytes = 0;

for (const [fam, names] of Object.entries(fams)) {
  const g = { asset: { version: '2.0', generator: 'toshkent kit' }, scene: 0, scenes: [{ name: fam, nodes: [] }], nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], accessors: [], bufferViews: [], buffers: [] };
  const chunks = []; let offset = 0; const matIndex = {}, imgIndex = {};
  const view = (arr, target) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const pad = (4 - (buf.length % 4)) % 4;
    g.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(target ? { target } : {}) }); chunks.push(buf); if (pad) chunks.push(Buffer.alloc(pad)); offset += buf.length + pad;
    return g.bufferViews.length - 1;
  };
  const tex = (uri) => { if (imgIndex[uri] === undefined) { g.images.push({ uri }); g.textures.push({ sampler: 0, source: g.images.length - 1 }); imgIndex[uri] = g.textures.length - 1; } return { index: imgIndex[uri] }; };
  const material = (name) => {
    if (matIndex[name] !== undefined) return matIndex[name];
    const d = MATERIALS[name]; const c = d.color || [1, 1, 1]; const pbr = { baseColorFactor: [Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]), 1] };
    const m = { name, pbrMetallicRoughness: pbr, extras: { tint: c, tile: d.tile } };
    if (d.tex) { pbr.baseColorTexture = tex(`../public/assets/tex/${d.tex}_d.jpg`); pbr.metallicRoughnessTexture = tex(`../public/assets/tex/${d.tex}_arm.jpg`); m.normalTexture = tex(`../public/assets/tex/${d.tex}_n.jpg`); m.occlusionTexture = tex(`../public/assets/tex/${d.tex}_arm.jpg`); pbr.roughnessFactor = 1; pbr.metallicFactor = 1; }
    else { pbr.roughnessFactor = d.rough ?? 0.7; pbr.metallicFactor = d.metal ?? 0; }
    if (d.canvas) pbr.baseColorTexture = tex(`tex/${d.canvas}.png`);
    if (d.emissive) { m.emissiveFactor = [0, 0, 0]; m.extras.emissive = d.emissive; if (d.emissiveCanvas) m.emissiveTexture = tex(`tex/${d.emissiveCanvas}.png`); }
    if (d.double) m.doubleSided = true;
    if (d.alpha) { m.alphaMode = 'MASK'; m.alphaCutoff = 0.4; }
    g.materials.push(m); return (matIndex[name] = g.materials.length - 1);
  };
  for (const n of names) {
    try { for (let l = 0; l < PARTS[n].lods; l++) getPart(n, l); } catch (e) { console.error('ERROR part ' + n + ': ' + e.message); process.exitCode = 1; continue; }
    const P = PARTS[n]; const meta = {}; for (const k in P) if (!['build', 'name'].includes(k)) meta[k] = P[k];
    const entry = { ...meta, file: fam + '.gltf', lod: [] };
    for (let lod = 0; lod < P.lods; lod++) {
      const part = getPart(n, lod); const prims = [];
      for (const [mk, s] of Object.entries(part.meshes)) {
        const nv = s.pos.length / 3; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (let i = 0; i < s.pos.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], s.pos[i + a]); hi[a] = Math.max(hi[a], s.pos[i + a]); }
        const col = new Uint8Array(nv * 4); for (let i = 0; i < nv; i++) { for (let a = 0; a < 3; a++) col[i * 4 + a] = Math.min(255, s.col[i * 3 + a] * 2); col[i * 4 + 3] = 255; }
        const acc = (bv, type, comp, count, extra = {}) => { g.accessors.push({ bufferView: bv, componentType: comp, count, type, ...extra }); return g.accessors.length - 1; };
        const idx32 = s.idx instanceof Uint32Array;
        prims.push({ attributes: { POSITION: acc(view(s.pos, 34962), 'VEC3', 5126, nv, { min: lo, max: hi }), NORMAL: acc(view(s.nor, 34962), 'VEC3', 5126, nv), TEXCOORD_0: acc(view(s.uv, 34962), 'VEC2', 5126, nv),
          COLOR_0: acc(view(col, 34962), 'VEC4', 5121, nv, { normalized: true }) }, indices: acc(view(s.idx, 34963), 'SCALAR', idx32 ? 5125 : 5123, s.idx.length), material: material(mk), mode: 4 });
      }
      g.meshes.push({ name: n + (lod ? '_LOD' + lod : ''), primitives: prims });
      g.nodes.push({ name: n + (lod ? '_LOD' + lod : ''), mesh: g.meshes.length - 1, extras: { part: n, lod, ...meta } }); g.scenes[0].nodes.push(g.nodes.length - 1);
      entry.lod.push({ node: n + (lod ? '_LOD' + lod : ''), tris: part.tris, min: part.min.map((v) => +v.toFixed(3)), max: part.max.map((v) => +v.toFixed(3)) }); totalTris += part.tris;
    }
    catalog.parts[n] = entry;
  }
  const bin = Buffer.concat(chunks); g.buffers.push({ uri: fam + '.bin', byteLength: bin.length });
  for (const k of ['textures', 'images']) if (!g[k].length) delete g[k];
  fs.writeFileSync(path.join(out, fam + '.bin'), bin); fs.writeFileSync(path.join(out, fam + '.gltf'), JSON.stringify(g)); totalBytes += bin.length;
  console.log(`${fam}: ${names.length} parts, ${(bin.length / 1024).toFixed(0)} KB`);
}
fs.writeFileSync(path.join(out, 'kit.json'), JSON.stringify(catalog));
if (failed.length) process.exitCode = 1;
console.log(`kit: ${Object.keys(catalog.parts).length} parts in ${Object.keys(fams).length} families, ${totalTris} triangles over all detail levels, ${(totalBytes / 1e6).toFixed(1)} MB`);
