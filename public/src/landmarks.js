// Named places of the city (world/meta.json landmarks): which one the player is in (banner, "Discovered" in Game.checkLandmark)
// and the quarantine line along the sealed perimeter (world/meta.json "boundary"): precast concrete T-walls with razor wire and
// floodlight masts, the kit parts street_quarantine_wall / street_quarantine_mast (public/src/kit/fam_street.js). Where they
// stand is worked out per game tile by quarantineLine (gamedata.js), which also gives their collision on both the browser and
// the server; GameWorld.applyGame hands the tile's records to showWall, and they go when the tile unloads.
import { TILE } from './util.js';

export class Landmarks {
  constructor(game) {
    this.game = game;
    this.list = []; this.sorted = [];
  }

  init() {
    this.list = this.game.world.meta.landmarks;
    this.sorted = this.list.slice().sort((a, b) => a.r - b.r);
  }

  at(x, z) {
    for (const lm of this.sorted) if (Math.hypot(lm.x - x, lm.z - z) < lm.r) return lm;
    return null;
  }

  // q = deriveGame(...).qwall: { slabs: [x, y, z, yaw, ...], masts: [...] } in world metres
  showWall(gt, q) {
    const city = this.game.world.city;
    if (!q || !city || !city.inst || (!q.slabs.length && !q.masts.length)) return;
    const ox = gt.tx * TILE, oz = gt.tz * TILE, inst = (Q) => {
      const a = new Float32Array(Q.length * 2);
      for (let i = 0, o = 0; i < Q.length; i += 4, o += 8) a.set([Q[i] - ox, Q[i + 1], Q[i + 2] - oz, Q[i + 3], 1, 1, 1, 1], o);
      return a;
    };
    const lists = {}; if (q.slabs.length) lists.street_quarantine_wall = inst(q.slabs); if (q.masts.length) lists.street_quarantine_mast = inst(q.masts);
    city.inst.setTile('q:' + gt.key, gt.tx, gt.tz, lists);
  }

  dropWall(key) { const city = this.game.world.city; if (city && city.inst) city.inst.removeTile('q:' + key); }
}
