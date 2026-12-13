// Bodies (public/src/bodies.js): geometry sanity and triangle budgets per detail level.
//   node tools/tests/bodies_test.mjs [--list]
// Builds the Bodies renderer into a bare scene, checks every segment mesh (no NaN, indices in range, region ids known),
// prints triangles per segment and per body for each detail level, and checks the budgets below. Also poses a crowd of
// zombie and player looks to make sure the per-frame path runs without errors.
import * as THREE from 'three';
import { Bodies, makeLook, newPose, walk, crouch, playerLook, playerPose, F_LONG, F_DRESS, F_POLICE, F_BALD } from '../../public/src/bodies.js';

// budgets: triangles of a typical body (trousers, short hair, no hat), counting hidden clothing layers
const BUDGET = { hi: 42000, mid: 4000, lo: 1300 };   // close-up detail is cheap: only the nearest 16 use it
const list = process.argv.includes('--list');
let fail = 0;
const bad = (m) => { console.log('FAIL', m); fail++; };

const scene = new THREE.Scene();
const B = new Bodies(scene, { max: 64, maxNear: 16, shadow: false });
const levels = B.sets.map((s) => s.name);
for (const [li, set] of B.sets.entries()) {
  const rows = [];
  for (const k in set.m) {
    const g = set.m[k].geometry, p = g.attributes.position.array, ix = g.index.array, nv = p.length / 3;
    for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) { bad(`${set.name}.${k}: NaN position`); break; }
    const n = g.attributes.normal.array; for (let i = 0; i < n.length; i++) if (!Number.isFinite(n[i])) { bad(`${set.name}.${k}: NaN normal`); break; }
    for (const i of ix) if (i >= nv) { bad(`${set.name}.${k}: index out of range`); break; }
    const rb = g.attributes.rb.array; for (let i = 0; i < rb.length; i += 4) if (!(rb[i] >= 0 && rb[i] < 64) || !(rb[i + 2] >= 0 && rb[i + 2] < 17)) { bad(`${set.name}.${k}: region ${rb[i]} layer ${rb[i + 2]}`); break; }
    rows.push([k, ix.length / 3, nv]);
  }
  console.log(`${set.name}: ${B.typical[set.name]} triangles per typical body (worst case with every hat, skirt and pack: ${B.tris[set.name]}), ${set.n} bodies max`);
  if (list) for (const [k, t, v] of rows) console.log(`  ${k.padEnd(10)} ${String(t).padStart(6)} tris ${String(v).padStart(6)} verts`);
  if (B.typical[set.name] > BUDGET[set.name]) bad(`${set.name}: ${B.typical[set.name]} > budget ${BUDGET[set.name]}`);
}
// a crowd: every outfit / hat / flag, several poses, all detail levels
const cam = new THREE.Vector3(0, 1.6, 0);
B.begin(cam);
const P = newPose();
for (let i = 0; i < 60; i++) {
  const look = i % 5 === 4 ? playerLook(i) : makeLook({ skin: 0x8f9a80, shirt: 0x7a2f2a, pants: 0x2e3440, hair: 0x16120e, hat: i % 5, hatCol: 0x2f6a8a, seed: i * 7919, gore: 0.4 + (i % 7) / 10,
    flags: (i % 2 ? F_LONG : 0) | (i % 9 === 3 ? F_DRESS : 0) | (i % 11 === 5 ? F_POLICE : 0) | (i % 13 === 7 ? F_BALD : 0) });
  for (const k in P) P[k] = 0; P.s = 1; P.w = 1; P.x = (i % 10) - 5; P.z = 2 + Math.floor(i / 10) * 8;
  if (i % 5 === 4) playerPose(P, i % 3, i, i % 4 === 0 ? 1 : 0, 0.2); else { walk(P, i * 0.7, 1, (i % 3) / 2); if (i % 6 === 0) crouch(P, 0.3); }
  B.add(look, P);
}
B.end();
for (const set of B.sets) for (const k in set.m) { const a = set.m[k].instanceMatrix.array; for (let i = 0; i < set.m[k].count * 16; i++) if (!Number.isFinite(a[i])) { bad(`${set.name}.${k}: NaN matrix`); break; }
  if (set.m[k].geometry.attributes.position && Object.keys(set.m[k].geometry.attributes).length + 4 > 16) bad(`${set.name}.${k}: more than 16 vertex attributes`); }
console.log('crowd drawn:', B.sets.map((s) => `${s.name} ${s.used}`).join(', '));
console.log(fail ? `bodies_test: ${fail} problem(s)` : `bodies_test: OK (${levels.join(' / ')})`);
process.exit(fail ? 1 : 0);
