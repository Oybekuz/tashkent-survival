// Infected figures: posed skeleton -> lofted torso, capsule limbs, clothes; one mesh each. Eyes are a separate emissive mesh (night eyeshine).
import * as THREE from 'three';
import { Batch, RNG } from './util.js';

const J = () => new THREE.Object3D();
function limb(B, a, b, ra, rb, col, seg = 10) {
  const d = b.clone().sub(a), len = d.length(); if (len < 1e-4) return;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  const m = new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), q, new THREE.Vector3(1, 1, 1));
  B.geom('fig', new THREE.CylinderGeometry(rb, ra, len, seg, 1, true), m, col);
  B.geom('fig', new THREE.SphereGeometry(ra, seg, 6), new THREE.Matrix4().makeTranslation(a.x, a.y, a.z), col);
  B.geom('fig', new THREE.SphereGeometry(rb, seg, 6), new THREE.Matrix4().makeTranslation(b.x, b.y, b.z), col);
}
function blob(B, key, bone, off, scale, col, rot) {
  const m = bone.matrixWorld.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...off), rot || new THREE.Quaternion(), new THREE.Vector3(...scale)));
  B.geom(key, new THREE.SphereGeometry(1, 14, 10), m, col);
}

export function buildFigure(pose, look, seed, mats) {
  const R = RNG(seed); const root = J(); const pelvis = J(), spine = J(), chest = J(), neck = J(), head = J(); root.add(pelvis); pelvis.add(spine); spine.add(chest); chest.add(neck); neck.add(head);
  pelvis.position.y = 0.95; spine.position.y = 0.12; chest.position.y = 0.24; neck.position.y = 0.28; head.position.y = 0.09;
  const arm = (s) => { const sh = J(), el = J(), wr = J(); chest.add(sh); sh.add(el); el.add(wr); sh.position.set(s * 0.185, 0.185, 0); el.position.y = -0.29; wr.position.y = -0.26; return { sh, el, wr }; };
  const leg = (s) => { const hip = J(), kn = J(), an = J(); pelvis.add(hip); hip.add(kn); kn.add(an); hip.position.set(s * 0.095, -0.05, 0); kn.position.y = -0.44; an.position.y = -0.42; return { hip, kn, an }; };
  const aL = arm(1), aR = arm(-1), lL = leg(1), lR = leg(-1);
  const P = pose; pelvis.rotation.set(P.pelvis?.[0] ?? 0, 0, P.pelvis?.[2] ?? 0); spine.rotation.set(...P.spine); chest.rotation.set(...P.chest); neck.rotation.set(...P.neck); head.rotation.set(...P.head);
  aL.sh.rotation.set(...P.armL.slice(0, 3)); aL.el.rotation.x = P.armL[3]; aR.sh.rotation.set(...P.armR.slice(0, 3)); aR.el.rotation.x = P.armR[3];
  lL.hip.rotation.set(P.legL[0], 0, P.legL[1]); lL.kn.rotation.x = P.legL[2]; lR.hip.rotation.set(P.legR[0], 0, P.legR[1]); lR.kn.rotation.x = P.legR[2];
  root.updateMatrixWorld(true);
  const wp = (o, off) => { const v = new THREE.Vector3(...(off || [0, 0, 0])); return v.applyMatrix4(o.matrixWorld); };
  const B = new Batch(); const skin = new THREE.Color(look.skin), shirt = new THREE.Color(look.shirt), trous = new THREE.Color(look.trousers), shoe = new THREE.Color(0x1c1a18), blood = new THREE.Color(0x3a0c08);
  const hair = new THREE.Color(look.hair ?? 0x14110e);
  // torso loft
  const secs = [
    [pelvis, -0.13, 0.13, 0.105, trous], [pelvis, -0.02, 0.17, 0.118, trous], [pelvis, 0.05, 0.178, 0.122, trous], [pelvis, 0.055, 0.192, 0.135, shirt],
    [spine, 0.06, 0.172, 0.122, shirt], [spine, 0.2, 0.175, 0.125, shirt], [chest, 0.06, 0.192, 0.128, shirt], [chest, 0.17, 0.2, 0.118, shirt], [chest, 0.235, 0.15, 0.1, shirt], [chest, 0.29, 0.062, 0.062, shirt],
  ];
  const NR = 16; const pos = [], colr = [], idx = [];
  secs.forEach(([bone, y, hw, hd, c], si) => {
    for (let k = 0; k < NR; k++) {
      const a = k / NR * Math.PI * 2; const cx = Math.cos(a), sz = Math.sin(a); const sq = 0.82;      // slightly squared section
      const v = new THREE.Vector3(Math.sign(cx) * Math.pow(Math.abs(cx), sq) * hw, y, Math.sign(sz) * Math.pow(Math.abs(sz), sq) * hd * (sz > 0 ? 1.08 : 0.95) + (si >= 6 && si <= 7 && sz > 0 ? 0.012 : 0)).applyMatrix4(bone.matrixWorld);
      pos.push(v.x, v.y, v.z);
      const cc = c.clone(); if (c === shirt) { const st = look.stain * Math.max(0, sz) * Math.max(0, 1 - Math.abs(si - 6.5) / 2.8) * (0.6 + 0.4 * Math.sin(k * 2.3 + si)); cc.lerp(blood, Math.min(0.85, st)); cc.multiplyScalar(0.85 + 0.15 * Math.sin(si * 1.7 + k)); }
      colr.push(cc.r, cc.g, cc.b);
    }
  });
  for (let s = 0; s < secs.length - 1; s++) for (let k = 0; k < NR; k++) { const a = s * NR + k, b = s * NR + (k + 1) % NR, c = a + NR, d = b + NR; idx.push(a, c, b, b, c, d); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tg.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); tg.setIndex(idx); tg.computeVertexNormals();
  tg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); B.geom('fig', tg, null);
  // head
  limb(B, wp(neck, [0, -0.03, 0]), wp(head, [0, 0.02, 0.01]), 0.052, 0.05, skin);
  blob(B, 'fig', head, [0, 0.115, 0.015], [0.088, 0.112, 0.1], skin);
  blob(B, 'fig', head, [0, 0.045, 0.04], [0.068, 0.07, 0.075], skin.clone().lerp(blood, look.stain * 0.75));    // jaw, smeared
  blob(B, 'fig', head, [0, 0.148, -0.016], [0.091, 0.092, 0.1], hair);
  blob(B, 'fig', head, [0, 0.11, 0.1], [0.016, 0.03, 0.02], skin.clone().multiplyScalar(0.9));                    // nose
  for (const s of [-1, 1]) { blob(B, 'fig', head, [s * 0.034, 0.128, 0.083], [0.021, 0.014, 0.014], new THREE.Color(0x0c0808)); blob(B, 'eye', head, [s * 0.034, 0.128, 0.094], [0.0085, 0.0085, 0.006], 0xffffff); blob(B, 'fig', head, [s * 0.09, 0.105, 0.0], [0.014, 0.03, 0.02], skin); }
  // arms
  for (const [A, s] of [[aL, 1], [aR, -1]]) {
    const sh = wp(A.sh), el = wp(A.el), wr = wp(A.wr); const mid = sh.clone().lerp(el, look.sleeve ?? 0.6);
    limb(B, sh, mid, 0.056, 0.052, shirt); limb(B, look.sleeve >= 1 ? mid : mid.clone().lerp(sh, 0.1), el, look.sleeve >= 1 ? 0.056 : 0.045, look.sleeve >= 1 ? 0.05 : 0.04, look.sleeve >= 1 ? shirt : skin);
    limb(B, el, wr, look.sleeve >= 1.5 ? 0.048 : 0.04, look.sleeve >= 1.5 ? 0.04 : 0.031, look.sleeve >= 1.5 ? shirt : skin);
    blob(B, 'fig', A.wr, [0, -0.075, 0.008], [0.038, 0.075, 0.021], skin.clone().lerp(blood, look.stain * 0.4)); blob(B, 'fig', A.wr, [s * -0.03, -0.045, 0.02], [0.014, 0.04, 0.014], skin);
    blob(B, 'fig', A.wr, [0, -0.14, 0.022], [0.034, 0.035, 0.018], skin);
  }
  // legs
  for (const Lg of [lL, lR]) {
    const hp = wp(Lg.hip), kn = wp(Lg.kn), an = wp(Lg.an); limb(B, hp, kn, 0.09, 0.066, trous); limb(B, kn, an, 0.064, 0.05, trous.clone().multiplyScalar(0.8));
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(Lg.an.matrixWorld); fwd.y = Math.min(fwd.y, 0.2); fwd.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd);
    const m = new THREE.Matrix4().compose(an.clone().addScaledVector(fwd, 0.065).add(new THREE.Vector3(0, -0.045, 0)), q, new THREE.Vector3(0.052, 0.047, 0.135)); B.geom('fig', new THREE.SphereGeometry(1, 12, 8), m, shoe);
  }
  const g = new THREE.Group(); B.build(mats, g);
  // put the lower foot on the ground
  const minY = Math.min(wp(lL.an).y, wp(lR.an).y); g.position.y = -(minY - 0.09);
  const outer = new THREE.Group(); outer.add(g); return outer;
}

export const POSES = {
  shamble: { pelvis: [0.06, 0, 0.04], spine: [0.16, 0.1, 0.05], chest: [0.2, 0.12, 0.06], neck: [0.25, 0.1, 0.12], head: [0.12, 0.25, 0.3], armL: [0.12, 0, 0.1, -0.12], armR: [-0.75, 0, -0.18, -0.7], legL: [-0.32, 0.03, 0.22], legR: [0.26, -0.03, 0.5] },
  slump: { pelvis: [0.02, 0, -0.05], spine: [0.1, -0.15, -0.08], chest: [0.24, -0.1, -0.1], neck: [0.4, 0, -0.1], head: [0.3, -0.2, -0.25], armL: [0.05, 0, 0.06, -0.08], armR: [0.1, 0, -0.08, -0.15], legL: [-0.06, 0.06, 0.1], legR: [0.05, -0.07, 0.12] },
  walk: { pelvis: [0.1, 0, 0], spine: [0.12, -0.1, 0], chest: [0.12, -0.15, 0.04], neck: [0.1, 0, 0.2], head: [-0.1, 0.1, 0.2], armL: [-0.45, 0, 0.1, -0.5], armR: [0.3, 0, -0.1, -0.2], legL: [0.3, 0.02, 0.4], legR: [-0.38, -0.02, 0.2] },
};
export const LOOKS = [
  { skin: 0x9a917e, shirt: 0x9c9686, trousers: 0x2c3442, stain: 1.0, sleeve: 0.55 },
  { skin: 0x8f8876, shirt: 0x5d6f58, trousers: 0x3a3630, stain: 0.6, sleeve: 1.6, hair: 0x3a342c },
  { skin: 0x9c9482, shirt: 0x7c3f36, trousers: 0x31384a, stain: 0.4, sleeve: 0.55 },
];
