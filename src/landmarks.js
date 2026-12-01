// Named places of the city (world/meta.json landmarks): which one the player is in (banner, "Discovered" in Game.checkLandmark)
// and the quarantine line drawn along the sealed perimeter. Landmark models in the city are not placed yet.
import * as THREE from 'three';
import { Geo } from './geo.js';
import { L } from './util.js';

function geoToMesh(g, mat) {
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
    this.list = []; this.sorted = [];
  }

  init() {
    this.list = this.game.world.meta.landmarks;
    this.sorted = this.list.slice().sort((a, b) => a.r - b.r);
    this.buildWall();
  }

  at(x, z) {
    for (const lm of this.sorted) if (Math.hypot(lm.x - x, lm.z - z) < lm.r) return lm;
    return null;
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
