// Kit viewer: shows kit parts under the game's lighting.
//   kit.html?part=<name>[,<name>...]   one or several parts side by side      &lod=0|1|2
//   kit.html?fam=<family>              every part of a family                 &time=13 &weather=clear|rain|fog
//   &cam=<distance>,<yaw deg>,<pitch deg>[,<target height>]                   &hud=0
// window.__ready becomes true when the frame is complete; window.__stats = { tris, parts }.
import * as THREE from 'three';
import { Env } from '../w/env.js';
import { Post } from '../w/post.js';
import { Mats } from '../w/mats.js';
import { PARTS, getPart, loadAll, GENERATORS, pickGenerator, assemble, CELL } from './load.js';
import { expand } from './expand.js';
import { G } from './geo.js';
import { ensureDoorPart } from './doors.js';

const q = new URLSearchParams(location.search);
await loadAll((m) => console.error(m));
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 3000);
const post = new Post(renderer, innerWidth, innerHeight); const env = new Env(renderer, scene, post, { shadowRange: 70 }); const mats = new Mats(renderer);
env.set(q.has('time') ? +q.get('time') : 14.5, q.get('weather') || 'clear'); mats.setEmissive(env.C.windows, env.C.lamps);

export function partObject(part) {
  const grp = new THREE.Group();
  for (const k in part.meshes) {
    const s = part.meshes[k]; const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(s.col, 3, true)); g.setIndex(new THREE.BufferAttribute(s.idx, 1));
    const mat = mats.kitMat(k); const m = new THREE.Mesh(g, mat); m.castShadow = !mat.userData.noCast; m.receiveShadow = true; if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth; grp.add(m);
  }
  return grp;
}
// whole building: kit.html?build=<family>&L=58&D=12&levels=4&seed=1&shop=1
if (q.get('build')) {
  const g = new G(); const b = { fam: q.get('build'), L: +(q.get('L') || 58), D: +(q.get('D') || 12), levels: +(q.get('levels') || 4), seed: +(q.get('seed') || 1), shop: q.get('shop') === '1', variant: +(q.get('variant') || 0) };
  for (const pl of expand(b)) { g.push(pl.m); g.add(getPart(pl.part, +(q.get('lod') || 0)), pl.tint, pl.tintMats); g.pop(); }
  PARTS.__building = { name: '__building', family: 'x', lods: 1, build: (gg) => gg.add(g) };
}
// grid building: kit.html?gen=<generator name | auto>&nx=12&nz=8&levels=2&struct=HOUSE&kind=HOUSE&seed=1&shop=1&shape=rect|L|U|T|H|O
// several side by side: &seeds=1,2,3 (or &gens=a,b,c). The building is shown with its street side (+z) toward the default camera.
if (q.get('gen') || q.get('gens')) {
  const nx = +(q.get('nx') || 12), nz = +(q.get('nz') || 8), shape = q.get('shape') || 'rect'; const mask = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = Math.floor(nx / 3), b = Math.floor(nz / 2); let on = 1;
    if (shape === 'L') on = !(i >= a && j < b); if (shape === 'U') on = !(i >= a && i < nx - a && j < b); if (shape === 'T') on = j >= b || (i >= a && i < nx - a);
    if (shape === 'H') on = i < a || i >= nx - a || (j >= Math.floor(nz / 3) && j < nz - Math.floor(nz / 3)); if (shape === 'O') on = i < 2 || j < 2 || i >= nx - 2 || j >= nz - 2;
    mask[i + j * nx] = on ? 1 : 0;
  }
  const list = q.get('gens') ? q.get('gens').split(',').map((gname) => [gname, +(q.get('seed') || 1)]) : (q.get('seeds') || q.get('seed') || '1').split(',').map((sd) => [q.get('gen'), +sd]);
  list.forEach(([gname, seed], n) => {
    const spec = { nx, nz, mask, levels: +(q.get('levels') || 1), struct: q.get('struct') || 'HOUSE', kind: q.get('kind') || 'HOUSE', seed, shop: q.get('shop') === '1' };
    const bp = gname === 'auto' ? pickGenerator(spec) : GENERATORS[gname] ? GENERATORS[gname].gen(spec) : null;
    if (!bp) { console.error('generator ' + gname + ' returned nothing'); return; }
    PARTS['__bp' + n] = { name: '__bp' + n, family: 'x', lods: 3, build: (g, lod) => { g.push([1, 0, 0, -nx * CELL / 2, 0, 1, 0, 0, 0, 0, 1, -nz * CELL / 2]); window.__struct = assemble(g, bp, lod); (window.__sts || (window.__sts = {}))['__bp' + n] = window.__struct; g.pop(); } };
  });
}
const names = q.get('gen') || q.get('gens') ? Object.keys(PARTS).filter((k) => k.startsWith('__bp')) : q.get('build') ? ['__building'] : q.get('part') ? q.get('part').split(',') : Object.keys(PARTS).filter((n) => !q.get('fam') || PARTS[n].family === q.get('fam'));
const lod = +(q.get('lod') || 0); let x = 0, tris = 0; const box = new THREE.Box3(); const info = [];
for (const n of names) {
  if (!PARTS[n]) { console.error('unknown part', n); continue; }
  const p = getPart(n, lod); const o = partObject(p); const w = p.max[0] - p.min[0];
  if (window.__shift0 === undefined) window.__shift0 = x - p.min[0];
  o.position.x = x - p.min[0]; scene.add(o); box.expandByPoint(new THREE.Vector3(x, p.min[1], p.min[2])); box.expandByPoint(new THREE.Vector3(x + w, p.max[1], p.max[2]));
  // &furn=1: also the furniture the assembler placed (generator views, lod 0)
  if (q.get('furn') === '1' && !lod && window.__sts && window.__sts[n]) for (const f of window.__sts[n].furniture || []) { if (!PARTS['furn_' + f.n]) continue; const fp = getPart('furn_' + f.n, 0), fo = partObject(fp); fo.position.set(f.p[0] + o.position.x, f.p[1], f.p[2]); fo.rotation.y = f.yaw; scene.add(fo); tris += fp.tris; }
  // &leaves=1: the swinging door leaves too (generator views, lod 0); &open=1 with them open (a sliding leaf run aside, tilebuild.js leafPose)
  const opn = q.get('open') === '1' ? 1.62 : 0;
  if (q.get('leaves') === '1' && !lod && window.__sts && window.__sts[n]) for (const l of window.__sts[n].leaves || []) {
    if (!ensureDoorPart(l.name)) continue; const fp = getPart(l.name, 0), fo = partObject(fp), t = l.slide && opn ? l.slide : 0, rs = l.roll && opn ? Math.min(1, 0.1 / l.h) : 1;   // a shutter rolled up (leafPose)
    fo.position.set(l.p[0] + o.position.x + Math.cos(l.yaw) * t, l.p[1] + l.h * (1 - rs), l.p[2] - Math.sin(l.yaw) * t); fo.scale.y = rs; fo.rotation.y = l.yaw + (l.slide || l.roll ? 0 : l.sign * opn); scene.add(fo); tris += fp.tris;
  }
  x += w + Math.max(1, w * 0.15); tris += p.tris; info.push(`${n} lod${p.lod}: ${p.tris} tris, ${w.toFixed(1)} x ${(p.max[1] - p.min[1]).toFixed(1)} x ${(p.max[2] - p.min[2]).toFixed(1)} m`);
}
// parts with meta.pit (stairs into the ground: metro / underpass entrances) get a hole in the viewer's ground under the first one
const pit = names.length && PARTS[names[0]] && PARTS[names[0]].pit, gm = mats.get('paver'); let gg;
if (pit) { const sx = window.__shift0 || 0, sh = new THREE.Shape([[-300, -300], [300, -300], [300, 300], [-300, 300]].map(([a, b]) => new THREE.Vector2(a, b))); sh.holes.push(new THREE.Path([[pit[0], pit[1]], [pit[0], pit[3]], [pit[2], pit[3]], [pit[2], pit[1]]].map(([a, b]) => new THREE.Vector2(a + sx, -b)))); gg = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2); }
else { gg = new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2); const uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 600, uv.getY(i) * 600); }
const ground = new THREE.Mesh(gg, gm); ground.geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(gg.attributes.position.count * 3).fill(127), 3, true));
ground.receiveShadow = true; ground.position.y = -0.002; scene.add(ground);
const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()); const cam = (q.get('cam') || '').split(',').map(Number);
const dist = cam[0] || Math.max(size.x, size.y * 1.6, size.z, 3) * 1.25 + 2, yaw = (isNaN(cam[1]) ? 32 : cam[1]) * Math.PI / 180, pitch = (isNaN(cam[2]) ? 14 : cam[2]) * Math.PI / 180;
const tgt = new THREE.Vector3(c.x, isNaN(cam[3]) ? Math.max(1.2, size.y * 0.45) : cam[3], c.z);
let ay = yaw, ap = pitch, ad = dist; let place = () => { camera.position.set(tgt.x + Math.sin(ay) * Math.cos(ap) * ad, tgt.y + Math.sin(ap) * ad, tgt.z + Math.cos(ay) * Math.cos(ap) * ad); camera.lookAt(tgt); };
// &eye=x,y,z&at=x,y,z: fixed camera in the frame of the first part shown (eye-level shots inside big parts); &fov=deg
if (q.get('eye')) { const e = q.get('eye').split(',').map(Number), a = (q.get('at') || '0,0,0').split(',').map(Number), sx = window.__shift0 || 0; tgt.set(a[0] + sx, a[1], a[2]); ad = 0; if (q.get('fov')) { camera.fov = +q.get('fov'); camera.updateProjectionMatrix(); } place = () => { camera.position.set(e[0] + sx, e[1], e[2]); camera.lookAt(tgt); }; }
let drag = false; renderer.domElement.addEventListener('mousedown', () => { drag = true; }); addEventListener('mouseup', () => { drag = false; });
addEventListener('mousemove', (e) => { if (drag) { ay -= e.movementX * 0.006; ap = Math.max(-0.1, Math.min(1.5, ap + e.movementY * 0.006)); } });
addEventListener('wheel', (e) => { ad *= e.deltaY > 0 ? 1.1 : 0.9; });
const hud = document.getElementById('hud'); if (q.get('hud') === '0') hud.style.display = 'none'; hud.textContent = info.join('\n');
window.__stats = { tris, parts: names.length, info };
const clock = new THREE.Clock(); let frames = 0;
renderer.setAnimationLoop(() => { place(); env.update(camera, clock.getElapsedTime(), 0); post.render(scene, camera, clock.elapsedTime); if (++frames > 10 && mats.pending === 0) window.__ready = true; });
