// Hand-polished places: bespoke models and rules layered on top of the generated city.
import * as THREE from 'three';
import { Geo } from './geo.js';
import { L, TILE } from './util.js';
import { makeItem } from './items.js';
import { SEG } from './collide.js';
import { BUILDERS } from './lmbuild.js';

// zombie density multiplier and loot richness for each place
const INFO = {
  amir_timur: { boost: 1.5 }, hotel_uz: { boost: 1.6, loot: 1.3 }, forums: { boost: 1.3 }, chimes: { boost: 1.2 }, timurid_museum: { boost: 1.3, loot: 1.2 },
  chorsu: { boost: 2.4, loot: 1.5 }, kukeldash: { boost: 1.4 }, hazrati_imam: { boost: 1.5 }, minor: { boost: 1.4 }, tv_tower: { boost: 1.5 },
  independence: { boost: 1.6 }, navoi: { boost: 1.5 }, nest_one: { boost: 1.8, loot: 1.3 }, hilton: { boost: 1.6, loot: 1.3 }, city_mall: { boost: 2.2, loot: 1.5 },
  magic_city: { boost: 2.0 }, station: { boost: 2.3, loot: 1.2 }, airport: { boost: 2.2, loot: 1.3 }, bunyodkor: { boost: 1.8 }, pakhtakor: { boost: 1.8 },
  humo: { boost: 1.6 }, oloy: { boost: 2.2, loot: 1.5 }, circus: { boost: 1.5 }, courage: { boost: 1.2 }, tsum: { boost: 2.0, loot: 1.5 }, romanov: { boost: 1.2 },
  senate: { boost: 1.3 }, dustlik: { boost: 1.5 }, mega_planet: { boost: 2.2, loot: 1.5 }, next_mall: { boost: 2.2, loot: 1.5 }, compass: { boost: 2.2, loot: 1.5 },
  zoo: { boost: 1.3 }, botanical: { boost: 0.7 }, japanese_garden: { boost: 0.8 }, national_park: { boost: 1.2 }, broadway: { boost: 1.8 }, south_station: { boost: 1.8 },
  city_park: { boost: 1.5 }, anhor_park: { boost: 1.3 },
};

export function geoToMesh(g, mat) {
  const d = g.finish();
  if (!d) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3));
  geo.setAttribute('uv3', new THREE.BufferAttribute(d.uv3, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(d.col, 3, true));
  geo.setIndex(new THREE.BufferAttribute(d.idx, 1));
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, mat);
  m.matrixAutoUpdate = false; m.castShadow = true; m.receiveShadow = true;
  return m;
}

export class Landmarks {
  constructor(game) {
    this.game = game;
    this.list = []; this.byKey = {}; this.built = new Map(); this.scan = 0;
  }

  init() {
    const W = this.game.world;
    this.list = W.meta.landmarks;
    for (const lm of this.list) { this.byKey[lm.key] = lm; lm.info = INFO[lm.key] || { boost: 1 }; }
    this.sorted = this.list.slice().sort((a, b) => a.r - b.r);
    // keep generated trees and lamp posts out of the hand-built set pieces
    const Z = W.clearZones = [];
    const k = this.byKey, add = (x, z, r) => Z.push(x, z, r);
    if (k.amir_timur) add(k.amir_timur.x, k.amir_timur.z, 27);
    if (k.courage) add(k.courage.x, k.courage.z, 18);
    if (k.tv_tower && k.tv_tower.pole) add(k.tv_tower.pole[0], k.tv_tower.pole[1], 54);
    if (k.chorsu && k.chorsu.dome) add(k.chorsu.dome[0], k.chorsu.dome[1], k.chorsu.dome[2] + 24);
    if (k.independence && k.independence.obb) { const o = k.independence.obb, c = Math.cos(o[4]), s2 = Math.sin(o[4]); for (let t = -1; t <= 1; t += 0.25) add(o[0] + c * o[2] * t, o[1] + s2 * o[2] * t, 16); const sg = -s2 < 0 ? 1 : -1; add(o[0] - s2 * 95 * sg, o[1] + c * 95 * sg, 22); add(o[0] - s2 * 45 * sg, o[1] + c * 45 * sg, 30); }
    if (k.magic_city && k.magic_city.pole) { add(k.magic_city.pole[0], k.magic_city.pole[1], 24); add(k.magic_city.pole[0] + 46, k.magic_city.pole[1] + 18, 30); }
    if (k.japanese_garden && k.japanese_garden.pole) add(k.japanese_garden.pole[0], k.japanese_garden.pole[1], 7);
    if (k.airport) { add(k.airport.x + 201, k.airport.z + 227, 30); add(k.airport.x + 284, k.airport.z + 186, 30); add(k.airport.x + 131, k.airport.z + 289, 30); }
    for (const key of ['bunyodkor', 'pakhtakor']) if (k[key] && k[key].obb) add(k[key].obb[0], k[key].obb[1], k[key].obb[2] + 4);
    for (const key of ['kukeldash', 'hazrati_imam', 'minor', 'navoi', 'forums', 'timurid_museum', 'station']) if (k[key] && k[key].obb) add(k[key].obb[0], k[key].obb[1], Math.min(70, Math.hypot(k[key].obb[2], k[key].obb[3]) + 12));
    this.buildWall();
  }

  at(x, z) {
    for (const lm of this.sorted) if (Math.hypot(lm.x - x, lm.z - z) < lm.r) return lm;
    return null;
  }

  boost(t) {
    const cx = (t.tx + 0.5) * TILE, cz = (t.tz + 0.5) * TILE;
    let b = 1;
    for (const lm of this.list) if (Math.hypot(lm.x - cx, lm.z - cz) < lm.r + 170 && lm.info.boost) b = lm.info.boost > 1 ? Math.max(b, lm.info.boost) : Math.min(b, lm.info.boost);
    return b;
  }

  lootMult(b) {
    if (!b || !b.lm) return 1;
    const key = b.lm === 'chorsu_dome' ? 'chorsu' : b.lm;
    return (INFO[key] && INFO[key].loot) || 1.2;
  }

  // one-off treasures in famous places
  specialLoot(b, f, items, t, i) {
    if (!b || !b.lm) return;
    const first = (type) => t.furn.findIndex((o) => o.b === f.b && o.t === type) === i;
    if (b.lm === 'timurid_museum' && (first('register') || first('locker') || first('desk') || first('vending'))) { if (!this.game.state.flags.sabre) { this.game.state.flags.sabre = 1; items.push(makeItem('sabre')); } }
    if (b.lm === 'hotel_uz' && first('register')) { items.push(makeItem('vodka')); items.push(makeItem('money', 6)); }
    if ((b.lm === 'station' || b.lm === 'south_station') && first('register')) { items.push(makeItem('hikingpack')); }
    if (b.lm === 'chorsu_dome' && f.t === 'crate') { items.push(makeItem('non', 2, 0)); }
  }

  tileNear() {}

  // build one landmark model per frame when the player comes within range; drop it when far away
  update(px, pz) {
    this.scan = (this.scan + 1) % this.list.length;
    const lm = this.list[this.scan], d = Math.hypot(lm.x - px, lm.z - pz), has = this.built.has(lm.key);
    if (!has && d < 2700 && BUILDERS[lm.key]) this.build(lm);
    else if (has && d > 4200) this.dispose(lm);
  }

  build(lm) {
    const W = this.game.world, g = new Geo(), segs = [];
    const ctx = { g, lm, L, col: (x0, z0, x1, z1, r) => segs.push([x0, z0, x1, z1, r || 0]), signs: [] };
    try { BUILDERS[lm.key](ctx); } catch (e) { console.error('landmark build failed', lm.key, e); }
    const mesh = geoToMesh(g, W.matWorld);
    const rec = { mesh, segs: [], signs: [] };
    if (mesh) this.game.scene.add(mesh);
    for (const s of segs) {
      const seg = s[4] ? W.col.make(s[0], s[1], s[2], s[3], SEG.ROUND, s[4]) : W.col.make(s[0], s[1], s[2], s[3], SEG.WALL, 0);
      if (s[4] && (s[0] !== s[2] || s[1] !== s[3])) { seg.type = SEG.FURN; seg.block = 5; }
      W.col.add(seg); rec.segs.push(seg);
    }
    const fake = { group: this.game.scene, signs: rec.signs };
    for (const s of ctx.signs) W.addSign(fake, s);
    this.built.set(lm.key, rec);
  }

  dispose(lm) {
    const rec = this.built.get(lm.key);
    if (!rec) return;
    if (rec.mesh) { this.game.scene.remove(rec.mesh); rec.mesh.geometry.dispose(); }
    for (const s of rec.segs) this.game.world.col.remove(s);
    for (const m of rec.signs) { this.game.scene.remove(m); m.material.map.dispose(); m.material.dispose(); m.geometry.dispose(); }
    this.built.delete(lm.key);
  }

  // The quarantine line: concrete blocks and wire along the sealed perimeter.
  buildWall() {
    const W = this.game.world, b = W.meta.boundary, n = b.length / 2;
    let g = new Geo(), count = 0;
    const flush = () => { const m = geoToMesh(g, W.matWorld); if (m) { m.castShadow = false; this.game.scene.add(m); } g = new Geo(); count = 0; };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, x0 = b[i * 2], z0 = b[i * 2 + 1], x1 = b[j * 2], z1 = b[j * 2 + 1];
      const len = Math.hypot(x1 - x0, z1 - z0), steps = Math.max(1, Math.round(len / 6)), ang = Math.atan2(z1 - z0, x1 - x0);
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        g.box(x, 0, z, len / steps - 0.15, 2.6, 0.7, ang, L.CONCRETE, k % 2 ? [226, 226, 226] : [206, 204, 198], 3);
        g.box(x, 2.6, z, len / steps - 0.15, 0.5, 0.06, ang, L.WHITE, [70, 72, 74], 3, true);
        if (k % 9 === 4) { g.box(x, 0, z, 0.3, 7, 0.3, ang, L.WHITE, [80, 84, 88]); g.box(x, 7, z, 1.2, 0.4, 0.8, ang, L.WHITE, [240, 236, 200]); }
        if (++count > 700) flush();
      }
    }
    flush();
  }
}
