// Triangles per car type of the models in public/src/vehicles.js (near and far versions, glass, wreck).  node tools/cartris.mjs
import { carModel, CAR_TYPES } from '../public/src/vehicles.js';
const tri = (g) => (g ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0);
const rows = [];
for (const t of CAR_TYPES) {
  const m = carModel(t, 0xe8e8e4, false), w = carModel(t, 0xe8e8e4, true);
  rows.push({ type: t.id, body: tri(m.body), glass: tri(m.glass), far: tri(m.far), wreck: tri(w.body) + tri(w.glass), wreckFar: tri(w.far) });
}
console.table(rows);
import { tyreGeometry, rimGeometry, wheelSpots } from '../public/src/carmodels.js';
const w = [tri(tyreGeometry(false)), tri(rimGeometry(false)), tri(tyreGeometry(true)), tri(rimGeometry(true))];
console.log('wheel triangles (tyre + rim): near', w[0], '+', w[1], ' far', w[2], '+', w[3]);
console.log('wheels per type:', CAR_TYPES.map((t) => t.id + ' ' + wheelSpots(t, carModel(t, 0xe8e8e4, false).S).length).join(', '));
