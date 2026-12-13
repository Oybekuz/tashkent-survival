// Terrain pads under the TV tower's site buildings and gallery (the site falls ~9 m; without pads the ground shows through floors):
//   node tools/world/tvtower_pads.mjs   ->  world/build/extra_pads.json  [{ poly: [[x, z], ...], y }]  (read by the bake, server/worldgen/bake.go)
// Tower frame (public/src/kit/fam_tvtower.js): origin at the axis on the base pad, +x east, +z south = world axes; y 0 = world 16.95.
import fs from 'node:fs';
await import('../../public/src/kit/all.js');
const { TOWER } = await import('../../public/src/kit/fam_tvtower.js');
const [AX, AZ] = TOWER.anchor.world, AY = 16.95, out = [];
const add = (poly, y) => out.push({ poly: poly.map(([x, z]) => [+(AX + x).toFixed(3), +(AZ + z).toFixed(3)]), y: +(AY + y).toFixed(3) });
for (const b of TOWER.buildings) if (b.id !== 'base') add(b.poly, b.y0 - 0.05);
for (const d of TOWER.decks) if (/^gallery_/.test(d.id) && d.poly) add(d.poly, d.y - 0.05);
fs.writeFileSync(new URL('../../world/build/extra_pads.json', import.meta.url), JSON.stringify(out));
console.log(out.length, 'pads');
