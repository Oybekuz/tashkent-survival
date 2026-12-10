// Event scenes (public/src/events.js): tile 0_1 holds a medical scene (ambulances, medical staff among the infected), the same
// every time it is generated; a tile without a scene has no scene infected.
import { ZOMBIE_VARIANTS } from '../../public/src/items.js';
const { generate } = await import('../gamegen.mjs');
let bad = 0;
const fail = (m) => { console.error('FAIL', m); bad++; };
const A = generate(0, 1, 1), B = generate(0, 1, 1);
if (!A.scene || A.scene.kind !== 'medical') fail('0_1: no medical scene: ' + JSON.stringify(A.scene));
else {
  if (A.scene.cars.length < 2 || !A.scene.cars.every((id) => id.endsWith('s3'))) fail('0_1: ambulances ' + A.scene.cars.join(' '));
  const vs = new Set(); for (let i = 2; i < A.zev.length; i += 3) vs.add(ZOMBIE_VARIANTS[A.zev[i]].id);
  if (A.zev.length / 3 < 8 || [...vs].some((v) => v !== 'doctor' && v !== 'scrubs')) fail('0_1: infected ' + A.zev.length / 3 + ' ' + [...vs].join(','));
  if (JSON.stringify(A.zev) !== JSON.stringify(B.zev) || JSON.stringify(A.cars) !== JSON.stringify(B.cars)) fail('0_1: not the same twice');
}
const C = generate(0, 0, 1);
if (!C.scene && C.zev.length) fail('0_0: scene infected without a scene');
console.log(bad ? `events_test: ${bad} failed` : 'events_test: OK');
process.exit(bad ? 1 : 0);
