// Samples the game terrain under the TV tower site (10 m grid, decimetres relative to the base pad) and prints the TER table used
// by src/kit/fam_tvtower.js. The map is frozen, so this only needs re-running if world/tiles is ever rebuilt.
//   node design/wip/tvtower/terrain_sample.mjs
import fs from 'node:fs'; import zlib from 'node:zlib';
const { decodeBin, heightAt } = await import('../../../src/w/tilebuild.js');
const AX = [420.6, -3812.1], PAD = 16.95, root = new URL('../../../world/tiles/', import.meta.url), cache = {};
const H = (x, z) => { const wx = AX[0] + x, wz = AX[1] + z, tx = Math.floor(wx / 256), tz = Math.floor(wz / 256), k = tx + '_' + tz;
  if (!cache[k]) { const b = zlib.gunzipSync(fs.readFileSync(new URL(k + '.bin.gz', root))); cache[k] = decodeBin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
  return heightAt(cache[k].h, wx - tx * 256, wz - tz * 256); };
const T = { x0: -150, z0: -130, d: 10, nx: 34, nz: 27 }, v = [];
for (let j = 0; j < T.nz; j++) for (let i = 0; i < T.nx; i++) v.push(Math.round((H(T.x0 + i * T.d, T.z0 + j * T.d) - PAD) * 10));
console.log(`const TER = { x0: ${T.x0}, z0: ${T.z0}, d: ${T.d}, nx: ${T.nx}, nz: ${T.nz}, h: '${v.join(',')}' };`);
