// Downloads the CC0 texture sets, sky maps and props listed below from Poly Haven into public/assets/.
// Usage: node tools/fetch_assets.mjs            (skips files that already exist)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const UA = { 'User-Agent': 'asset-fetch/1.0' };

const TEXTURES = [
  // ground
  'asphalt_02', 'worn_asphalt', 'cracked_concrete', 'concrete_pavers', 'brick_pavement_02', 'herringbone_pavement_03', 'leafy_grass', 'sparse_grass',
  'dry_ground_01', 'gravel_floor', 'forest_leaves_02', 'brown_mud_leaves_01',
  // walls
  'yellow_bricks', 'yellow_brick', 'red_brick_03', 'concrete_panels', 'precast_concrete_wall', 'painted_plaster_wall', 'worn_plaster_wall', 'beige_wall_001',
  'damaged_plaster', 'clay_plaster', 'concrete_wall_008', 'ribbed_concrete_wall', 'white_plaster_02', 'peeling_painted_wall',
  // metal and roofs
  'corrugated_iron_02', 'rusty_metal_02', 'painted_metal_shutter', 'box_profile_metal_sheet', 'roof_09',
  // wood, floors, stone, cloth, bark
  'wood_floor_worn', 'weathered_planks', 'floor_tiles_06', 'marble_01', 'blue_floor_tiles_01', 'dirty_carpet', 'bark_platanus', 'bark_willow', 'denim_fabric',
];
const HDRIS = ['kloofendal_48d_partly_cloudy_puresky', 'overcast_soil_puresky', 'evening_road_01_puresky', 'qwantani_dusk_2_puresky', 'autumn_field_puresky', 'satara_night', 'kloppenheim_02_puresky'];
const MODELS = ['street_lamp_01', 'street_lamp_02', 'metal_trash_can', 'trashbag', 'covered_car', 'concrete_road_barrier_02', 'painted_wooden_bench', 'shrub_03', 'cardboard_box_01', 'modular_chainlink_fence'];

async function json(url) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); }
async function save(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return 0;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf.length;
}
async function pool(items, n, fn) { const q = items.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const it = q.shift(); try { await fn(it); } catch (e) { console.log('FAILED', it, e.message); } } })); }

let total = 0;
await pool(TEXTURES, 6, async (id) => {
  const f = await json('https://api.polyhaven.com/files/' + id);
  const pick = (key) => f[key] && f[key]['1k'] && (f[key]['1k'].jpg || f[key]['1k'].png);
  const maps = { d: pick('Diffuse'), n: pick('nor_gl'), arm: pick('arm') };
  for (const [k, m] of Object.entries(maps)) {
    if (!m) { console.log('  no', k, 'map for', id); continue; }
    total += await save(m.url, path.join(root, 'tex', `${id}_${k}${path.extname(m.url)}`));
  }
  console.log('tex', id);
});
await pool(HDRIS, 4, async (id) => {
  const f = await json('https://api.polyhaven.com/files/' + id);
  total += await save(f.hdri['1k'].hdr.url, path.join(root, 'hdri', id + '.hdr'));
  console.log('hdri', id);
});
await pool(MODELS, 3, async (id) => {
  const f = await json('https://api.polyhaven.com/files/' + id);
  const g = f.gltf['1k'].gltf;
  const dir = path.join(root, 'models', id);
  total += await save(g.url, path.join(dir, id + '.gltf'));
  for (const [rel, inc] of Object.entries(g.include || {})) total += await save(inc.url, path.join(dir, rel));
  console.log('model', id);
});
console.log('downloaded', (total / 1e6).toFixed(1), 'MB');
