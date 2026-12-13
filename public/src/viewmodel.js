// First-person hands, weapons and car cockpit, drawn in their own scene on top of the world.
import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { ITEMS } from './items.js';

const M = (c) => new THREE.MeshLambertMaterial({ color: c });
const STEEL = M(0xa9b0b6), DARK = M(0x26282c), WOOD = M(0x7a5a3c), WOOD2 = M(0xa07a52), SKIN = M(0xc49a78), RED = M(0x8a2a22), BLACK = M(0x121214), SLEEVE = M(0x5a6068);
const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b; };
const cyl = (r0, r1, h, m, x = 0, y = 0, z = 0) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, 8), m); c.position.set(x, y, z); return c; };

function arm() {
  const g = new THREE.Group();
  g.add(box(0.075, 0.085, 0.1, SKIN, 0, 0, 0));            // fist
  g.add(box(0.07, 0.07, 0.34, SLEEVE, 0.005, -0.012, 0.22)); // forearm
  return g;
}

// models are built pointing "up" (+y) from the grip at the origin
const BUILD = {
  knife: () => { const g = new THREE.Group(); g.add(box(0.026, 0.11, 0.03, WOOD)); g.add(box(0.006, 0.2, 0.034, STEEL, 0, 0.155, 0.004)); g.add(box(0.03, 0.012, 0.04, DARK, 0, 0.058, 0)); return g; },
  hammer: () => { const g = new THREE.Group(); g.add(cyl(0.014, 0.014, 0.32, WOOD, 0, 0.1, 0)); g.add(box(0.04, 0.046, 0.12, DARK, 0, 0.26, 0)); return g; },
  bat: () => { const g = new THREE.Group(); g.add(cyl(0.017, 0.036, 0.74, WOOD2, 0, 0.3, 0)); g.add(cyl(0.022, 0.022, 0.02, WOOD, 0, -0.07, 0)); return g; },
  pipe: () => { const g = new THREE.Group(); g.add(cyl(0.017, 0.017, 0.7, STEEL, 0, 0.28, 0)); g.add(box(0.03, 0.03, 0.09, STEEL, 0, 0.63, 0.03)); return g; },
  pan: () => { const g = new THREE.Group(); g.add(cyl(0.012, 0.012, 0.2, DARK, 0, 0.04, 0)); const p = cyl(0.13, 0.14, 0.03, BLACK, 0, 0.27, 0); p.rotation.x = Math.PI / 2; g.add(p); return g; },
  axe: () => { const g = new THREE.Group(); g.add(cyl(0.016, 0.018, 0.6, WOOD, 0, 0.22, 0)); g.add(box(0.03, 0.12, 0.15, STEEL, 0, 0.47, 0.07)); g.add(box(0.034, 0.07, 0.05, RED, 0, 0.47, 0)); return g; },
  fireaxe: () => { const g = new THREE.Group(), red = M(0xb3261e); g.add(cyl(0.017, 0.019, 0.74, red, 0, 0.28, 0)); g.add(box(0.03, 0.13, 0.17, STEEL, 0, 0.6, 0.08)); g.add(box(0.034, 0.08, 0.05, red, 0, 0.6, 0)); g.add(box(0.022, 0.04, 0.13, STEEL, 0, 0.6, -0.09)); return g; },   // red haft, blade and back spike
  long: () => { const g = new THREE.Group(); g.add(cyl(0.016, 0.016, 1.15, WOOD2, 0, 0.42, 0)); g.add(box(0.02, 0.2, 0.17, STEEL, 0, 1.04, 0.05)); return g; },
  sabre: () => { const g = new THREE.Group(); g.add(box(0.028, 0.12, 0.034, M(0x3a2a1c))); g.add(box(0.012, 0.014, 0.12, M(0xc8a04a), 0, 0.066, 0)); for (let i = 0; i < 4; i++) { const b = box(0.006, 0.19, 0.036 - i * 0.004, STEEL, 0, 0.16 + i * 0.17, i * i * 0.012); b.rotation.x = i * 0.07; g.add(b); } return g; },
  pistol: () => { const g = new THREE.Group(); g.add(box(0.03, 0.1, 0.04, DARK, 0, -0.02, 0)); g.add(box(0.032, 0.04, 0.17, M(0x34373c), 0, 0.045, -0.055)); g.add(box(0.012, 0.012, 0.02, BLACK, 0, 0.07, -0.13)); return g; },
  shotgun: () => { const g = new THREE.Group(); g.add(box(0.04, 0.06, 0.34, WOOD, 0, -0.015, 0.12)); for (const x of [-0.013, 0.013]) { const b = cyl(0.012, 0.012, 0.6, DARK, x, 0.025, -0.3); b.rotation.x = Math.PI / 2; g.add(b); } g.add(box(0.045, 0.05, 0.16, DARK, 0, 0.012, -0.04)); return g; },
  rifle: () => { const g = new THREE.Group(); g.add(box(0.04, 0.07, 0.3, WOOD, 0, -0.02, 0.14)); g.add(box(0.045, 0.06, 0.26, DARK, 0, 0.01, -0.1)); const b = cyl(0.011, 0.011, 0.42, DARK, 0, 0.022, -0.4); b.rotation.x = Math.PI / 2; g.add(b); g.add(box(0.03, 0.14, 0.05, DARK, 0, -0.09, -0.1)); g.add(box(0.04, 0.035, 0.2, WOOD, 0, -0.01, -0.3)); return g; },
};
const GUN = { pistol: 1, shotgun: 1, rifle: 1 };

export class ViewModel {
  constructor(game) {
    this.game = game;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.01, 12);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 1);
    this.dir = new THREE.DirectionalLight(0xffffff, 1.5); this.dir.position.set(-0.4, 1, 0.6);
    this.scene.add(this.hemi, this.dir);
    this.right = new THREE.Group(); this.left = new THREE.Group();
    this.scene.add(this.right, this.left);
    this.rArm = arm(); this.right.add(this.rArm);
    this.lArm = arm(); this.left.add(this.lArm);
    this.model = null; this.vm = null;
    this.swingT = 1; this.swingDur = 0.5; this.shoveT = 1; this.rec = 0; this.reloadT = 1; this.reloadDur = 1; this.jolt = 0; this.stompT = 1;
    this.sx = 0; this.sy = 0; this.low = 0;
    this.cockpit = this.buildCockpit(); this.cockpit.visible = false; this.scene.add(this.cockpit);
  }

  buildCockpit() {
    const g = new THREE.Group(), trim = M(0x34363c), dark = M(0x1c1d21);
    this.hoodMat = M(0xdddddd);
    g.add(box(1.75, 0.08, 1.5, this.hoodMat, 0.36, -0.56, -1.9));          // hood
    g.add(box(1.9, 0.22, 0.5, trim, 0.36, -0.55, -0.9));                   // dashboard
    g.add(box(0.4, 0.07, 0.22, dark, 0.0, -0.42, -0.84));                  // instrument binnacle
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 22), dark);
    wheel.position.set(0, -0.46, -0.6); wheel.rotation.x = -0.5; g.add(wheel);
    wheel.add(box(0.3, 0.035, 0.02, dark)); wheel.add(box(0.035, 0.16, 0.02, dark, 0, -0.08, 0));
    this.wheel = wheel;
    for (const x of [-0.86, 1.58]) { const p = box(0.04, 1.3, 0.05, trim, x, 0.02, -1.3); p.rotation.x = -0.6; g.add(p); }   // A pillars
    g.add(box(2.3, 0.05, 0.9, trim, 0.36, 0.58, -0.5));                    // roof edge
    g.add(box(0.2, 0.06, 0.03, dark, 0.36, 0.5, -0.8));                    // mirror
    return g;
  }

  setWeapon(it) {
    if (this.model) { this.right.remove(this.model); this.model = null; }
    this.vm = null;
    if (!it) return;
    const vm = ITEMS[it.id].vm;
    this.vm = vm;
    this.model = (BUILD[vm] || BUILD.pipe)();
    if (it.id === 'crowbar') this.model.traverse((o) => { if (o.material === STEEL) o.material = M(0x3a3f6a); });
    if (it.id === 'spear') this.model.children[1].scale.set(1, 1.2, 0.25);
    if (it.id === 'ketmon') { this.model.children[1].scale.set(1, 0.5, 1.4); this.model.children[1].rotation.x = 1.2; }
    if (it.id === 'spikedbat') for (let i = 0; i < 6; i++) this.model.add(box(0.1, 0.008, 0.008, STEEL, 0, 0.42 + i * 0.04, 0));
    this.right.add(this.model);
    this.swingT = 1;
  }

  swing(dur) { this.swingT = 0; this.swingDur = dur; }
  shove() { this.shoveT = 0; }
  stomp() { this.stompT = 0; }
  recoil(a) { this.rec = Math.min(1, this.rec + a * 6); }
  reload(d) { this.reloadT = 0; this.reloadDur = d; }
  impact() { this.jolt = 1; }

  update(dt, P) {
    const g = this.game;
    this.cam.aspect = g.camera.aspect; this.cam.updateProjectionMatrix();
    const sky = g.sky;
    const lit = clamp(1 - sky.darkness * 0.82, 0.12, 1) * (P.indoor ? 0.7 : 1) + (P.light ? 0.35 : 0);
    this.hemi.intensity = 1.1 * lit; this.dir.intensity = 1.6 * lit * (1 - sky.cloud * 0.5);
    this.dir.color.copy(sky.sun.color);
    const driving = !!P.vehicle;
    this.cockpit.visible = false;                       // cars have a real interior now (public/src/vehicles.js)
    this.right.visible = !driving && !P.dead; this.left.visible = !driving && !P.dead;
    if (driving) { this.wheel.rotation.z = -P.vehicle.steer * 1.6; this.hoodMat.color.setHex(P.vehicle.color); this.cockpit.position.y = Math.sin(g.clock * 30) * 0.0015 * Math.min(1, Math.abs(P.vehicle.speed)); return; }
    // sway from mouse + walk bob
    const inp = g.input;
    this.sx = lerp(this.sx, clamp(-inp.mdx * 0.0012, -0.05, 0.05), clamp(dt * 10, 0, 1));
    this.sy = lerp(this.sy, clamp(inp.mdy * 0.0012, -0.05, 0.05), clamp(dt * 10, 0, 1));
    const sp = clamp((P.speed || 0) / 3, 0, 1.8);
    const bx = Math.cos(P.bob) * 0.012 * sp, by = Math.abs(Math.sin(P.bob)) * 0.014 * sp;
    const busy = P.action && P.action.name !== 'Reloading';
    this.low = lerp(this.low, busy ? 1 : P.sprinting ? 0.45 : 0, clamp(dt * 9, 0, 1));
    this.rec = Math.max(0, this.rec - dt * 7); this.jolt = Math.max(0, this.jolt - dt * 9);
    this.swingT = Math.min(1, this.swingT + dt / this.swingDur); this.shoveT = Math.min(1, this.shoveT + dt / 0.42);
    this.reloadT = Math.min(1, this.reloadT + dt / this.reloadDur); this.stompT = Math.min(1, this.stompT + dt / 0.4);
    const R = this.right, gun = GUN[this.vm], aim = P.aimK;
    const hasW = !!this.model;
    // base pose
    let px = lerp(0.3, 0.0, gun ? aim : 0), py = lerp(-0.27, -0.118, gun ? aim : 0), pz = lerp(-0.62, -0.46, gun ? aim : 0);
    let rx = 0, ry = 0, rz = 0;
    if (!hasW) { px = 0.3; py = -0.42; pz = -0.52; rx = 0.5; }
    if (hasW && !gun) { rx = -0.35; rz = 0.22; ry = 0.15; }
    // melee swing
    this.effort = null;
    if (this.swingT < 1 && hasW && !gun) {
      const k = this.swingT, stab = this.vm === 'knife' || (P.weapon && ITEMS[P.weapon.id].stab);
      if (stab) {
        const a = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7, e = a * a * (3 - 2 * a), back = k < 0.15 ? k / 0.15 : 0;
        pz += -0.36 * e + 0.07 * back; px -= 0.1 * e; py += 0.05 * e; rx += -1.2 * e; rz += 0.3 * e;
      } else {
        // a swing with effort: wind up over the shoulder (further for heavier tools), a beat at the top, a fast strike that
        // lands at 0.42 of the swing (the hit), a follow-through past the target, then the recovery
        const hv = clamp(((P.weapon && ITEMS[P.weapon.id].w) || 1) / 1.3, 0.7, 1.7);
        const wind = clamp(k / 0.26, 0, 1), strike = clamp((k - 0.3) / 0.13, 0, 1), fol = clamp((k - 0.43) / 0.2, 0, 1), rec = clamp((k - 0.63) / 0.37, 0, 1);
        const w = Math.sin(wind * Math.PI / 2) * (1 - strike), s = strike * strike * (3 - 2 * strike), f = Math.sin(fol * Math.PI) * 0.5, r = rec * rec * (3 - 2 * rec);
        const shake = this.jolt * 0.035;
        // wind-up: raised and cocked back over the right shoulder but still in view (head tilted in toward the centre)
        rx += (0.55 * hv * w - 2.55 * s - 0.4 * f) * (1 - r) + shake; rz += (-1.0 * w + 1.35 * s + 0.15 * f) * (1 - r); ry += (-0.55 * w + 1.0 * s + 0.2 * f) * (1 - r);
        px += (-0.03 * w - 0.38 * s - 0.04 * f) * (1 - r); py += (0.15 * hv * w - 0.22 * s - 0.07 * f) * (1 - r) - shake * 0.5; pz += (0.07 * w - 0.25 * s - 0.05 * f) * (1 - r);
        this.effort = { w: w * hv, s: s * (1 - r), f: f * (1 - r), hv };
      }
    }
    if (gun) {
      pz += this.rec * 0.07; rx += this.rec * 0.2; py += this.rec * 0.015;
      if (this.reloadT < 1) { const a = Math.sin(this.reloadT * Math.PI); py -= 0.17 * a; rx += 0.7 * a; rz += 0.5 * a; }
    }
    const sh = Math.sin(this.shoveT * Math.PI) * (this.shoveT < 1 ? 1 : 0);
    if (sh > 0) { pz -= 0.26 * sh; py += 0.1 * sh; px -= 0.08 * sh; rx += -0.5 * sh; }
    py -= this.low * 0.26; rx += this.low * 0.5;
    px += this.sx + bx + (Math.random() - 0.5) * this.jolt * 0.02; py += this.sy - by - this.jolt * 0.02;
    R.position.set(px, py, pz); R.rotation.set(rx, ry, rz);
    // grip orientation: melee weapons point up-forward, guns point forward
    if (this.model) { this.model.rotation.set(gun ? 0 : -0.2, 0, 0); this.model.position.set(0, gun ? 0.02 : 0.03, gun ? -0.03 : -0.02); }
    this.rArm.rotation.set(gun ? 0.1 : 0.4, 0, 0); this.rArm.position.set(0, gun ? -0.05 : 0, gun ? 0.03 : 0.02);
    // left arm: only for shoves and two-handed long guns
    const L = this.left, two = this.vm === 'shotgun' || this.vm === 'rifle', heavyTwo = hasW && !gun && P.weapon && (ITEMS[P.weapon.id].w || 0) >= 1.9;
    if (sh > 0 || !hasW) { L.visible = true; L.position.set(-0.3 + 0.08 * sh, -0.42 + 0.14 * sh - this.low * 0.26, -0.52 - 0.26 * sh); L.rotation.set(0.5 - 0.5 * sh, 0, 0); }
    else if (two) { L.visible = true; L.position.set(px - 0.06, py - 0.02, pz - 0.26); L.rotation.set(rx + 0.3, 0.5, 0.4); }
    else if (heavyTwo) { L.visible = true; L.position.set(px - 0.07, py - 0.09, pz + 0.05); L.rotation.set(rx + 0.2, ry + 0.3, rz + 0.25); }      // axe, sledgehammer, ketmon, shovel, crowbar: both hands
    else L.visible = false;
    if (!hasW && sh <= 0 && this.low < 0.05 && (P.speed || 0) < 0.3) { R.position.y -= 0.12; L.position.y -= 0.12; }
  }

  render(renderer) {
    renderer.clearDepth();
    renderer.render(this.scene, this.cam);
  }
}
