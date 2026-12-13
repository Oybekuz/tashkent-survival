// Particles, blood decals, tracers and muzzle flash.
import * as THREE from 'three';

const NP = 900, ND = 320, NT = 24;

export class FX {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    // particles
    this.pos = new Float32Array(NP * 3); this.col = new Float32Array(NP * 3); this.vel = new Float32Array(NP * 3);
    this.life = new Float32Array(NP); this.kind = new Uint8Array(NP); this.next = 0;
    for (let i = 0; i < NP; i++) this.pos[i * 3 + 1] = -100;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const c = cv.getContext('2d', { willReadFrequently: true }), gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 32, 32);
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, map: new THREE.CanvasTexture(cv), transparent: true, alphaTest: 0.2, depthWrite: false, sizeAttenuation: true }));
    this.pts.frustumCulled = false;
    scene.add(this.pts);
    // blood decals
    const dc = document.createElement('canvas'); dc.width = dc.height = 128;
    const d = dc.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 34, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 6 + Math.random() * 22;
      const rg = d.createRadialGradient(x, y, 0, x, y, s); rg.addColorStop(0, 'rgba(255,255,255,0.95)'); rg.addColorStop(0.7, 'rgba(255,255,255,0.7)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      d.fillStyle = rg; d.fillRect(x - s, y - s, s * 2, s * 2);
    }
    const dg = new THREE.PlaneGeometry(1, 1); dg.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(dg, new THREE.MeshLambertMaterial({ color: 0x4a0a08, alphaMap: new THREE.CanvasTexture(dc), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), ND);
    this.decals.count = ND; this.decals.frustumCulled = false; this.decals.renderOrder = 1;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < ND; i++) this.decals.setMatrixAt(i, zero);
    this.dNext = 0;
    scene.add(this.decals);
    // tracers
    this.tPos = new Float32Array(NT * 6); this.tLife = new Float32Array(NT); this.tNext = 0;
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3));
    this.tracers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.55, depthWrite: false }));
    this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.flash = new THREE.PointLight(0xffc070, 0, 22, 1.6);
    scene.add(this.flash);
    this.flashT = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }

  emit(x, y, z, vx, vy, vz, r, g, b, life, kind = 0) {
    const i = this.next; this.next = (this.next + 1) % NP;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.life[i] = life; this.kind[i] = kind;
  }

  blood(x, y, z, n = 10, power = 2.5, dx = 0, dz = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = Math.random() * power;
      const sh = 0.25 + Math.random() * 0.2;
      this.emit(x, y, z, Math.cos(a) * s * 0.6 + dx * power * (0.4 + Math.random()), 1 + Math.random() * power * 0.9, Math.sin(a) * s * 0.6 + dz * power * (0.4 + Math.random()), sh, 0.01, 0.01, 0.6 + Math.random() * 0.5, 1);
    }
  }

  puff(x, y, z, hex, n = 6) {
    const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
    for (let i = 0; i < n; i++) this.emit(x, y, z, (Math.random() - 0.5) * 2, Math.random() * 1.8, (Math.random() - 0.5) * 2, r, g, b, 0.35 + Math.random() * 0.3, 0);
  }

  shards(x, y, z, nx, nz, n = 22) {
    for (let i = 0; i < n; i++) {
      const s = (Math.random() - 0.5) * 2.4;
      this.emit(x + -nz * s * 0.4, y + (Math.random() - 0.5) * 1.0, z + nx * s * 0.4, nx * (Math.random() - 0.3) * 3 - nz * s, Math.random() * 2, nz * (Math.random() - 0.3) * 3 + nx * s, 0.7, 0.85, 0.9, 0.7 + Math.random() * 0.4, 0);
    }
  }

  splinters(x, y, z, n = 14) {
    for (let i = 0; i < n; i++) this.emit(x, y + (Math.random() - 0.5), z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.5, 0.36, 0.2, 0.6 + Math.random() * 0.4, 0);
  }

  decal(x, z, size, fy = 0) {
    const g = this.game, y = (fy || 0) + (g.world.buildingAt(x, z) ? 0.085 : 0.025);
    this._e.set(0, Math.random() * 6.28, 0); this._q.setFromEuler(this._e);
    this._p.set(x, y, z); this._s.set(size, 1, size * (0.7 + Math.random() * 0.6));
    this._m.compose(this._p, this._q, this._s);
    this.decals.setMatrixAt(this.dNext, this._m);
    this.dNext = (this.dNext + 1) % ND;
    this.decals.instanceMatrix.needsUpdate = true;
  }

  tracer(x0, y0, z0, x1, y1, z1) {
    const i = this.tNext; this.tNext = (this.tNext + 1) % NT;
    this.tPos.set([x0, y0, z0, x1, y1, z1], i * 6); this.tLife[i] = 0.06;
  }

  muzzle(x, y, z) {
    this.flash.position.set(x, y, z); this.flash.intensity = 60; this.flashT = 0.06;
    for (let i = 0; i < 5; i++) this.emit(x, y, z, (Math.random() - 0.5) * 3, Math.random() * 1.5, (Math.random() - 0.5) * 3, 1, 0.8, 0.4, 0.08, 0);
  }

  update(dt) {
    const p = this.pos, v = this.vel, L = this.life;
    for (let i = 0; i < NP; i++) {
      if (L[i] <= 0) continue;
      L[i] -= dt;
      v[i * 3 + 1] -= 9.8 * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      if (p[i * 3 + 1] < 0.03) {
        if (this.kind[i] === 1 && Math.random() < 0.3) this.decal(p[i * 3], p[i * 3 + 2], 0.25 + Math.random() * 0.5);
        L[i] = 0;
      }
      if (L[i] <= 0) p[i * 3 + 1] = -100;
    }
    this.pts.geometry.attributes.position.needsUpdate = true;
    this.pts.geometry.attributes.color.needsUpdate = true;
    let any = false;
    for (let i = 0; i < NT; i++) {
      if (this.tLife[i] > 0) { this.tLife[i] -= dt; any = true; if (this.tLife[i] <= 0) this.tPos.fill(0, i * 6, i * 6 + 6); }
    }
    if (any || this.tDirty) { this.tracers.geometry.attributes.position.needsUpdate = true; this.tDirty = any; }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.intensity = 0; }
  }
}
