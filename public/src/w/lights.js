// Real light for the nearest powered fixtures. Every fixture in the city glows through its material (cheap); only the few
// nearest to the viewer also get a point light. The pool has a fixed size so shaders never recompile; unused lights sit at 0.
//   kind 0: ceiling lamp of a room that was left on    kind 1: street lamp (only after dusk)
import * as THREE from 'three';
import { TILE } from './tilebuild.js';

//   kind 2: red aviation warning lamp (after dusk)       kind 3: floodlight (after dusk)
// colours are warm incandescent / sodium; a room lamp is about a 60 W bulb (2700 K)
const ROOM = { color: 0xffb26b, cd: 20, range: 7 }, STREET = { color: 0xff9c45, cd: 200, range: 22 };
const RED = { color: 0xff2a18, cd: 60, range: 16 }, FLOOD = { color: 0xffb870, cd: 800, range: 45 }, KINDS = [ROOM, STREET, RED, FLOOD];
const PICK_EVERY = 0.25;                       // seconds between re-picks (intensities update every frame)

export class LightPool {
  constructor(scene, n = 8) {
    this.scene = scene; this.n = 0; this.lights = []; this.slots = []; this.since = 1e9; this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.resize(n);
  }
  // a new pool size (player settings): every lit shader is built again once, so only on a settings change
  resize(n) {
    if (n === this.n && this.lights.length === n) return;
    for (const l of this.lights) { this.scene.remove(l); l.dispose(); }
    this.n = n; this.lights = []; this.slots = []; this.since = 1e9;
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 2); l.castShadow = false; this.scene.add(l); this.lights.push(l); }
  }
  // supply(di, x, z) -> 0..1 (di = district index, -1 = generator); flick(di) -> 0..1 per frame; dusk = street-lamp factor 0..1
  update(world, pos, supply, flick, dusk, dt) {
    this.since += dt;
    if (this.since > PICK_EVERY || pos.distanceToSquared(this.lastPos) > 4) { this.pick(world, pos, supply, dusk); this.since = 0; this.lastPos.copy(pos); }
    for (let i = 0; i < this.n; i++) {
      const l = this.lights[i], s = this.slots[i];
      if (!s) { l.intensity = 0; continue; }
      const k = KINDS[s.kind] || ROOM; const p = supply(s.di, s.x, s.z) * flick(s.di) * (s.kind ? dusk : 1);
      l.intensity = k.cd * p; l.distance = k.range; l.color.setHex(k.color); l.position.set(s.x, s.y, s.z);
    }
  }
  pick(world, pos, supply, dusk) {
    const best = [];                                    // nearest n candidates, sorted by distance
    for (const t of world.tiles.values()) {
      if (!t.lights || !t.lights.length || (t.dist ?? 1e9) > 90) continue;
      const a = t.lights, ox = t.tx * TILE, oz = t.tz * TILE;
      for (let i = 0; i < a.length; i += 5) {
        const kind = a[i + 4]; if (kind >= 1 && dusk <= 0.01) continue;
        const x = a[i] + ox, y = a[i + 1], z = a[i + 2] + oz, di = a[i + 3];
        const d2 = (x - pos.x) ** 2 + (y - pos.y) ** 2 * 2 + (z - pos.z) ** 2;   // vertical distance counts double: other floors matter less
        if (d2 > 80 * 80 || (best.length === this.n && d2 >= best[best.length - 1].d2)) continue;
        if (supply(di, x, z) <= 0) continue;
        const e = { x, y, z, di, kind, d2 }; let j = best.length; best.push(e); while (j > 0 && best[j - 1].d2 > d2) { best[j] = best[j - 1]; j--; } best[j] = e;
        if (best.length > this.n) best.pop();
      }
    }
    this.slots = best;
  }
  get active() { return this.slots.length; }
}
