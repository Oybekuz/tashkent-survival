// Saraton — one street, five conditions (?t=day|night|dusk|rain|fog). Geometry and camera never change; only light, air and wetness do.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RNG, Batch, canvasTex } from './util.js';
import { makeMaterials, U } from './mats.js';
import { brickBlock, panelBlock, latticeGeometry, mosque, tallLamp, wire, ground } from './build.js';
import { leafTexture, tuftTexture, cardMaterial, CardSet, buildTrees } from './trees.js';
import { buildCar } from './car.js';
import { buildFigure, POSES, LOOKS } from './fig.js';
import { makeSky } from './sky.js';
import { Post } from './post.js';
import { CONDITIONS } from './conditions.js';

const params = new URLSearchParams(location.search);
const T = CONDITIONS[params.get('t')] ? params.get('t') : 'day';
const C = CONDITIONS[T];
for (const [k, v] of params) if (typeof C[k] === 'number' && !isNaN(+v)) C[k] = +v;      // look-dev overrides, e.g. &exposure=2
const W = innerWidth, H = innerHeight;
const V3 = (a) => new THREE.Vector3(...a), COL = (a, k = 1) => new THREE.Color(a[0] * k, a[1] * k, a[2] * k);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.shadowMap.enabled = true; renderer.shadowMap.type = C.vsm ? THREE.VSMShadowMap : THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50.5, W / H, 0.15, 1800);      // 80 deg horizontal
camera.position.set(-3.45, 1.7, 0); camera.lookAt(0.55, 4.3, -60);
if (params.get('cam')) { const c = params.get('cam').split(',').map(Number); camera.position.set(c[0], c[1], c[2]); camera.lookAt(c[3], c[4], c[5]); }

const manager = new THREE.LoadingManager(); const loaded = new Promise((res) => { manager.onLoad = res; });
const M = makeMaterials(renderer, manager);
M.lensOn = new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.3, emissive: COL(C.lampCol), emissiveIntensity: C.lamps * 40, vertexColors: true });
M.lensOff = new THREE.MeshStandardMaterial({ color: 0x8f9692, roughness: 0.25, metalness: 0.2, vertexColors: true });
M.fig = new THREE.MeshStandardMaterial({ roughness: 0.86, vertexColors: true });
M.eye = new THREE.MeshStandardMaterial({ color: 0x2a2a26, roughness: 0.3, emissive: 0xcfffd0, emissiveIntensity: C.eyes, vertexColors: true }); M.eye.userData.noCast = true;
M.glassLit.emissiveIntensity = C.windows; M.glassCold.emissiveIntensity = C.windows * 0.6;
U.uWet.value = C.wet;
M.dome.emissive = new THREE.Color(0x17b5aa); M.dome.emissiveIntensity = C.domeGlow ?? 0;

// ------------------------------------------------------------------ static world
const B = new Batch(); const R = RNG(20260);
const lattice = []; const MQX = +(params.get('mqx') ?? 6.4);
const Ry = (a) => new THREE.Matrix4().makeRotationY(a), Tm = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
// left: yellow-brick block, facade on x = -12 facing the street
B.setMatrix(Tm(-12, 0, 14).multiply(Ry(Math.PI / 2)));
const leftInfo = brickBlock(B, RNG(11), { L: 96, lit: new Set(['13:2', '20:3', '9:1', '16:3', '26:1', '7:3', '10:4', '15:0']), cold: '16:3' });
B.setMatrix(Tm(-12, 0, -92).multiply(Ry(Math.PI / 2))); brickBlock(B, RNG(12), { L: 54.4, lit: new Set(['5:2']) });
// right: the 9-storey lattice block behind its yard, then another brick block closing the street
B.setMatrix(Tm(25, 0, -100).multiply(Ry(-Math.PI / 2)));
panelBlock(B, RNG(21), { L: 84, lit: new Set(['10:5', '15:2', '6:7', '19:4', '4:1', '12:7', '8:3', '14:8', '2:5', '11:1']) }, lattice);
B.setMatrix(Tm(13, 0, -146).multiply(Ry(-Math.PI / 2))); brickBlock(B, RNG(13), { L: 38.4, lit: new Set(['4:3']) });
// mosque on the plaza beyond the T-junction
B.setMatrix(Tm(MQX, 0, -176).multiply(new THREE.Matrix4().makeScale(1.1, 1.1, 1.1))); mosque(B, RNG(5));
// distant blocks for the skyline
B.setMatrix(new THREE.Matrix4());
for (const [x, z, w, d, h] of [[-70, -230, 60, 14, 28], [-46, -300, 16, 16, 48], [78, -250, 70, 14, 30], [70, -330, 18, 18, 52], [-110, -180, 14, 60, 15], [120, -200, 14, 70, 28], [-30, -360, 80, 14, 30]]) B.box('farBlock', x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, { color: 0xffffff });
const entrancesZ = leftInfo.entrances.map((e) => 14 - e.u);
ground(B, entrancesZ);
// lamps: 2 of 7 still work
const lampDefs = [[4.95, -13, -1, false], [4.95, -48, -1, false], [4.95, -83, -1, true], [4.95, -118, -1, false], [-5.75, -30, 1, false], [-5.75, -65, 1, false], [-5.75, -100, 1, true]];
const lampHeads = lampDefs.map(([x, z, s, on]) => ({ p: tallLamp(B, x, z, s, on), on }));
for (let i = 0; i < 3; i++) wire(B, new THREE.Vector3(4.95, 8.3, lampDefs[i][1]), new THREE.Vector3(4.95, 8.3, lampDefs[i + 1][1]), 0.5);
wire(B, new THREE.Vector3(4.95, 8.3, -13), new THREE.Vector3(4.95, 8.5, 25), 0.5); wire(B, new THREE.Vector3(4.95, 8.2, -13), new THREE.Vector3(-11.9, 12.6, -20), 0.6); wire(B, new THREE.Vector3(4.95, 8.2, -48), new THREE.Vector3(24.9, 14, -52), 0.9);
wire(B, new THREE.Vector3(-5.75, 8.3, -30), new THREE.Vector3(-5.75, 8.3, -65), 0.5); wire(B, new THREE.Vector3(-5.75, 8.3, -65), new THREE.Vector3(-5.75, 8.3, -100), 0.5); wire(B, new THREE.Vector3(-5.75, 8.2, -30), new THREE.Vector3(4.95, 8.25, -48), 0.5);
// a felled plane tree: stump + sawn rounds where the row is missing on the right
B.cyl('bark', 5.7, -20.5, 0.1, 0.62, 0.5, 0.44, 12); B.cyl('planks', 5.7, -20.5, 0.62, 0.63, 0.44, 0.44, 12, 0xd8c8a0);
for (const [x, z, r] of [[6.6, -22.2, 0.3], [7.1, -21.3, 0.26], [6.2, -23.0, 0.22]]) { B.push(Tm(x, 0.13 + r, z).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)).multiply(Ry(R() * 3))); B.cyl('bark', 0, 0, -0.25, 0.25, r, r, 10); B.pop(); }
const world = new THREE.Group(); scene.add(world); B.build(M, world);

// lattice instances
{
  const mesh = new THREE.InstancedMesh(latticeGeometry(), M.concW, lattice.length); const c = new THREE.Color();
  lattice.forEach((l, i) => { mesh.setMatrixAt(i, l.m); mesh.setColorAt(i, c.set(l.color)); });
  const lm = M.concW.clone(); lm.vertexColors = false; mesh.material = lm; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; world.add(mesh);
}

// ------------------------------------------------------------------ trees
const aniso = renderer.capabilities.getMaxAnisotropy();
const leafTex = leafTexture(aniso); const leafMat = cardMaterial(leafTex, { trans: 0.2 });
const trees = []; const TR = RNG(9);
[7, -5.5, -16.2, -27, -38, -49.5, -60, -71, -82, -93].forEach((z, i) => trees.push({ x: -6.45 + TR.range(-0.25, 0.25), z: z + TR.range(-0.8, 0.8), h: TR.range(14, 16.5), r: TR.range(5.0, 5.8), lean: [1.3, 0], seed: 100 + i }));
[11, -3.5, -27, -41, -51.5, -62, -73, -84, -95].forEach((z, i) => trees.push({ x: 5.75 + TR.range(-0.25, 0.25), z: z + TR.range(-0.8, 0.8), h: TR.range(13.5, 16), r: TR.range(5.0, 5.6), lean: [-1.2, 0], seed: 200 + i }));
trees.push({ x: 17, z: -37, h: 10, r: 4.2, seed: 301 }, { x: 20, z: -6, h: 11, r: 4.5, seed: 302 }, { x: 15.5, z: -66, h: 11, r: 4.4, seed: 303 });
for (let x = -70; x <= 80; x += 13) { if (x > -8 && x < 48) continue; trees.push({ x: x + TR.range(-2, 2), z: -168 + TR.range(-2, 2), h: TR.range(10, 13), r: 4.5, seed: 400 + x, dens: 0.8 }); }
for (const [x, z] of [[-22, -176], [-16, -190], [44, -182], [52, -172], [-30, -205]]) trees.push({ x, z, h: 9, r: 3.8, seed: 500 + x, dens: 0.8 });
const camP = camera.position.clone();
const sightWindow = (p, R) => {       // staging: keep a window open through the canopy toward the dome
  const dx = p.x - camP.x, dy = p.y - camP.y, dz = camP.z - p.z; if (dz < 20) return false;
  const az = Math.atan2(dx, dz) * 57.3, el = Math.atan2(dy, Math.hypot(dx, dz)) * 57.3;
  const k = Math.max((-1.2 - az) / 1.4, (az - 7.6) / 1.6, (8.0 - el) / 1.5, 0); return R() > k;
};
const tr = buildTrees(trees, M.bark, leafMat, new THREE.Color(0.88, 0.9, 0.6), params.get('cam') ? null : sightWindow); scene.add(tr.woodMesh, tr.leafMesh);
U.uLeafTint.value.setRGB(...C.leafTint);

// ------------------------------------------------------------------ litter and weeds
{
  const cs = new CardSet(); const L = RNG(31); const up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const drop = (x, y, z) => { const n = new THREE.Vector3((L() - 0.5) * 0.5, 1, (L() - 0.5) * 0.5).normalize(); const k = L(); k < 0.45 ? col.setRGB(0.95, 0.72, 0.36) : k < 0.85 ? col.setRGB(0.62, 0.42, 0.24) : col.setRGB(0.55, 0.66, 0.34); col.multiplyScalar(L.range(0.5, 1.0)); cs.add(new THREE.Vector3(x, y, z), n, L.range(0.13, 0.22), up, 0.7, 3, col, L() * 6.28); };
  for (let i = 0; i < 4200; i++) { const s = L.chance(0.5) ? -1 : 1; drop(s * (3.98 - Math.pow(L(), 3.2) * 2.4), 0.012 + L() * 0.01, 20 - L() * 150); }
  for (let i = 0; i < 900; i++) drop(-5.15 + L() * 0.85, -0.235, 20 - L() * 150);
  for (let i = 0; i < 2200; i++) drop(-10.5 + L() * 5.1, 0.175, 20 - L() * 150);
  for (let i = 0; i < 1600; i++) drop(4.3 + L() * 5.3, 0.175, 20 - L() * 150);
  for (let i = 0; i < 260; i++) drop(-3.9 + L() * 7.8, 0.012, 20 - L() * 150);
  const litter = cs.build(leafMat, { cast: false }); scene.add(litter);
  const tuftMat = cardMaterial(tuftTexture(aniso), { trans: 0.0, alphaTest: 0.35 }); const ts = new CardSet();
  const tuft = (x, y, z, s) => { const a = L() * 3.14; const k = L.range(0.75, 1.15); col.setRGB(0.85 * k, 0.82 * k, 0.6 * k); const cell = L.int(0, 3); for (const da of [0, 1.57]) ts.add(new THREE.Vector3(x, y, z), new THREE.Vector3(Math.cos(a + da), 0, Math.sin(a + da)), s, up, 0.8, cell, col); };
  for (let i = 0; i < 420; i++) { const s = L.chance(0.5) ? -1 : 1; tuft(s * (3.97 - L() * 0.12), 0.0, 20 - L() * 160, L.range(0.15, 0.42)); }
  for (let i = 0; i < 300; i++) tuft(-11.9 + L() * 1.2, 0.14, 14 - L() * 150, L.range(0.3, 0.9));
  for (let i = 0; i < 380; i++) tuft(-7.4 + L() * 1.9, 0.13, 20 - L() * 160, L.range(0.25, 0.7));
  for (let i = 0; i < 260; i++) tuft(4.35 + L() * 2.6, 0.13, 20 - L() * 160, L.range(0.2, 0.5));
  for (let i = 0; i < 260; i++) tuft(-10.4 + L() * 2.9, 0.16, 20 - L() * 160, L.range(0.15, 0.35));
  for (let i = 0; i < 520; i++) tuft(9.8 + Math.pow(L(), 1.5) * 15, 0.12, 20 - L() * 160, L.range(0.25, 0.7));
  for (let i = 0; i < 60; i++) tuft(-3.6 + L() * 7.2, 0.0, 10 - L() * 150, L.range(0.15, 0.3));       // through cracks in the carriageway
  const tm = ts.build(tuftMat, { pivotBottom: true, cast: false }); scene.add(tm);
}

// ------------------------------------------------------------------ car + figures
const car = buildCar(); car.position.set(2.95, 0.0, -14.4); car.rotation.set(0.012, Math.PI / 2 + 0.035, -0.02); scene.add(car);
const figs = [
  [POSES.shamble, LOOKS[0], [-0.75, 0, -13.4], 0.12, 1.0],
  [POSES.slump, LOOKS[1], [1.3, 0, -44.5], -1.2, 1.03],
  [POSES.walk, LOOKS[2], [-1.9, 0, -58], 0.4, 0.97],
].map(([pose, look, p, ry, s], i) => { const f = buildFigure(pose, look, 70 + i, M); f.position.set(...p); f.rotation.y = ry; f.scale.setScalar(s); scene.add(f); return f; });

// ------------------------------------------------------------------ props (glTF)
const gl = new GLTFLoader(manager);
const load = (id) => gl.loadAsync(`/assets/models/${id}/${id}.gltf`).then((g) => { g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material.transparent) { o.material.transparent = false; o.material.alphaTest = 0.4; o.material.alphaToCoverage = true; } } }); return g.scene; });
const place = (obj, x, y, z, ry = 0, s = 1, rx = 0, rz = 0) => { const o = obj.clone(); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.setScalar(s); scene.add(o); return o; };
const propsDone = Promise.all([
  load('concrete_road_barrier_02').then((o) => { place(o, 1.0, 0, -22.6, 0.12); place(o, 2.75, 0, -23.1, -0.2); place(o, -1.3, 0.2, -23.6, 1.2, 1, 0, 1.45); }),
  load('metal_trash_can').then((o) => { place(o, -7.9, 0.16, -9.2, 0.6); place(o, -8.55, 0.42, -10.0, 0.3, 1, 1.45); }),
  load('trashbag').then((o) => { place(o, -8.3, 0.16, -8.3, 1); place(o, -7.75, 0.16, -10.5, 2.2, 1.15); place(o, -8.9, 0.16, -9.2, 4, 0.9); place(o, 3.6, 0, -19.6, 1, 1.1); place(o, 8.2, 0.16, -27.5, 2); }),
  load('cardboard_box_01').then((o) => { place(o, -9.3, 0.16, -11.2, 0.4, 1.3); place(o, -9.1, 0.16, -12.0, 1.2, 1.1); place(o, 1.7, 0, -21.9, 0.3, 1.2); place(o, 0.0, 0, -9.0, 2.2, 1.2, 0.0, 0); }),
  load('painted_wooden_bench').then((o) => { place(o, -10.0, 0.16, -19.2, Math.PI / 2, 1.1); place(o, -10.0, 0.16, -26.4, Math.PI / 2, 1.1); place(o, 8.9, 0.16, -44, -Math.PI / 2, 1.1); }),
  load('covered_car').then((o) => { place(o, 13.6, 0.42, -24.5, 0.35); }),
  load('street_lamp_02').then((o) => { place(o, -11.98, 2.0, -21.2, Math.PI / 2); }),
  load('street_lamp_01').then((o) => { place(o, 18.5, 0.12, -45, 0.4); place(o, -9.4, 0.16, -34, 0); }),
  load('shrub_03').then((o) => { const S = RNG(8); const kids = o.children.filter((c) => c.isMesh || c.children.length); for (let i = 0; i < 46; i++) { const k = S.pick(kids).clone(); const left = S.chance(0.5); k.position.set(left ? -11.6 + S() * 0.9 : 9.9 + S() * 9, left ? 0.14 : 0.12, 6 - S() * 120); k.rotation.y = S() * 6; k.scale.setScalar(S.range(1.6, 3.4)); scene.add(k); } }),
  load('modular_chainlink_fence').then((o) => { const panel = o.getObjectByName('modular_chainlink_fence_double'), post = o.getObjectByName('modular_chainlink_fence_post'); if (!panel || !post) return; for (let i = 0; i < 13; i++) { const z = -36 - i * 1.93; if (i === 5) continue; const p = panel.clone(); p.position.set(9.9, 0.1, z); p.rotation.set(i === 6 ? 0.25 : 0, Math.PI / 2, 0); scene.add(p); const q = post.clone(); q.position.set(9.9, 0.1, z); scene.add(q); } }),
]);

// ------------------------------------------------------------------ sky + lights
const sky = makeSky(); sky.mesh.scale.setScalar(1500);
const su = sky.u; const lightDir = V3(C.lightDir).normalize();
su.uSunDir.value.copy(V3(C.sunDir ?? C.lightDir).normalize()); su.uSunCol.value.copy(COL(C.skySun)); su.uGlow.value = C.glow; su.uDisc.value = 0;
su.uZen.value.copy(COL(C.zen)); su.uHor.value.copy(COL(C.hor)); su.uGnd.value.copy(COL(C.gnd)); su.uHazeExp.value = C.hazeExp; su.uCloud.value = C.cloud; su.uCloudCol.value.copy(COL(C.cloudCol)); su.uCloudDark.value.copy(COL(C.cloudDark)); su.uOvercast.value = C.overcast ?? 0;
su.uStars.value = C.stars ?? 0; if (C.moon) { su.uMoonDir.value.copy(V3(C.moonDir ?? C.lightDir).normalize()); su.uMoonCol.value.copy(COL(C.moon)); su.uMoonSize.value = C.moonSize ?? 0.022; }
U.uSunDir.value.copy(lightDir); U.uSunCol.value.copy(COL(C.lightCol, C.lightI)); U.uTrans.value = C.trans ?? 1;

const sun = new THREE.DirectionalLight(COL(C.lightCol), C.lightI); sun.castShadow = true; sun.shadow.mapSize.set(C.shadowRes ?? 4096, C.shadowRes ?? 4096); sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.035; if (C.vsm) { sun.shadow.radius = C.vsm; sun.shadow.blurSamples = 12; sun.shadow.bias = -0.0005; }
{
  const tgt = new THREE.Vector3(2, 0, -55); sun.target.position.copy(tgt); sun.position.copy(tgt).addScaledVector(lightDir, 260); sun.shadow.camera.up.set(1, 0, 0); scene.add(sun, sun.target);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); const cam = sun.shadow.camera; cam.position.copy(sun.position); cam.lookAt(tgt); cam.updateMatrixWorld();
  const inv = cam.matrixWorld.clone().invert(); const bb = new THREE.Box3();
  for (const x of [-38, 40]) for (const y of [-1, 33]) for (const z of [16, -128]) bb.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(inv));
  const cl = C.shadowClamp ?? 95; cam.left = Math.max(bb.min.x, -cl); cam.right = Math.min(bb.max.x, cl); cam.bottom = Math.max(bb.min.y, -cl); cam.top = Math.min(bb.max.y, cl); cam.near = 10; cam.far = Math.max(-bb.min.z + 30, 420); cam.updateProjectionMatrix();
}
const hemi = new THREE.HemisphereLight(COL(C.hemiSky), COL(C.hemiGnd), C.hemiI); scene.add(hemi);

// working street lamps
const lampLights = [];
if (C.lamps > 0) {
  lampHeads.filter((l) => l.on).forEach((l, i) => {
    const s = new THREE.SpotLight(COL(C.lampCol), C.lampI * C.lamps, 60, 1.08, 0.8, 1.6); s.position.copy(l.p); s.target.position.set(l.p.x, 0, l.p.z); scene.add(s, s.target);
    if (i === 0 && C.lampShadow) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = 0.6; s.shadow.camera.far = 40; s.shadow.bias = -0.0015; s.shadow.normalBias = 0.03; }
    lampLights.push(s);
    // glow card + soft cone of lit dust
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: COL(C.lampCol, C.glowI ?? 1.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); glow.position.copy(l.p); glow.scale.setScalar(C.glowSize ?? 3.2); scene.add(glow);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(7.5, 9.4, 40, 1, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uCol: { value: COL(C.lampCol, C.coneI ?? 0.02) } },
      vertexShader: 'varying float vH; varying vec3 vN; varying vec3 vV; void main(){ vH = uv.y; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uCol; varying float vH; varying vec3 vN; varying vec3 vV; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uCol * e * pow(vH, 2.6) * 6.0, 1.0); }',
    })); cone.position.set(l.p.x, l.p.y - 4.7, l.p.z); scene.add(cone);
  });
}
function glowTex() { return canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }); }
// the entrance lantern that still has power
if (C.windows > 0) { const p = new THREE.PointLight(0xffa050, C.windows * 2.2, 14, 1.8); p.position.set(-11.3, 2.5, -21.2); scene.add(p); }
// flashlight
if (C.flash) {
  const f = new THREE.SpotLight(COL(C.flashCol), C.flash, 80, 0.2, 0.35, 1.8);
  const spill = new THREE.SpotLight(COL(C.flashCol), C.flash * 0.11, 40, 0.62, 1.0, 1.8); spill.position.copy(camera.position).add(new THREE.Vector3(0.28, -0.32, -0.2)); spill.target.position.set(-0.4, 0.4, -13.4); scene.add(spill, spill.target); f.position.copy(camera.position).add(new THREE.Vector3(0.28, -0.32, -0.2));
  const fwd = camera.getWorldDirection(new THREE.Vector3()); f.target.position.set(-0.4, 1.0, -13.4);
  f.castShadow = true; f.shadow.mapSize.set(1024, 1024); f.shadow.camera.near = 0.4; f.shadow.camera.far = 70; f.shadow.bias = -0.0008; f.shadow.normalBias = 0.02;
  f.map = canvasTex(256, 256, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#e2e2e2'); gr.addColorStop(0.62, '#9a9a9a'); gr.addColorStop(0.7, '#5a5a5a'); gr.addColorStop(0.76, '#707070'); gr.addColorStop(0.92, '#262626'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); });
  scene.add(f, f.target);
}
// rain streaks
let rain = null;
if (C.rain) {
  const n = 7000, p = new Float32Array(n * 6); const Rr = RNG(3);
  for (let i = 0; i < n; i++) { const x = -22 + Rr() * 44, y = Rr() * 16, z = 2 - Math.pow(Rr(), 1.3) * 70; const l = Rr.range(0.18, 0.5); p.set([x, y, z, x - 0.22 * l, y - l, z + 0.08 * l], i * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: COL([0.75, 0.8, 0.85], 0.5), transparent: true, opacity: 0.2, depthWrite: false })); rain.frustumCulled = false; scene.add(rain);
}

// ------------------------------------------------------------------ post
const post = new Post(renderer, W, H);
{
  const c = post.compMat.uniforms; c.uFogCol.value.copy(COL(C.fogCol)); c.uFogSun.value.copy(COL(C.fogSun)); c.uLightDir.value.copy(V3(C.sunDir ?? C.lightDir).normalize()); c.uFogD.value = C.fogD; c.uFogK.value = C.fogK; c.uFogMax.value = C.fogMax; c.uFogSunPow.value = C.fogSunPow ?? 8;
  c.uDbg.value = params.get('nan') ? 50 : 0; c.uAO.value = C.ao ?? 1; c.uShaft.value = C.shaft ?? 0; c.uShaftCol.value.copy(COL(C.shaftCol ?? [1, 1, 1]));
  post.aoMat.uniforms.uRadius.value = 0.9; post.aoMat.uniforms.uStrength.value = C.aoStrength ?? 1.15;
  const f = post.finalMat.uniforms; f.uExposure.value = C.exposure; f.uContrast.value = C.contrast; f.uSat.value = C.sat; f.uVig.value = C.vig; f.uGrain.value = C.grain; f.uShadowTint.value.copy(COL(C.shadowTint)); f.uHighTint.value.copy(COL(C.highTint)); f.uToe.value = C.toe ?? 0; f.uGain.value.copy(COL(C.gain ?? [1, 1, 1]));
  post.bloom.strength = params.get('nobloom') ? 0 : C.bloom[0]; post.bloom.radius = C.bloom[1]; post.bloom.threshold = C.bloom[2] / C.exposure;
}

// ------------------------------------------------------------------ image-based light: sky first, then a local probe of the street itself
await Promise.all([loaded, propsDone]);
const pmrem = new THREE.PMREMGenerator(renderer);
const skyScene = new THREE.Scene(); skyScene.add(sky.mesh); const envSky = pmrem.fromScene(skyScene, 0, 0.1, 3000).texture;
scene.add(sky.mesh); scene.environment = envSky; scene.environmentIntensity = C.envI;
{
  leafMat.alphaToCoverage = false; leafMat.needsUpdate = true;
  const crt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false }); const cc = new THREE.CubeCamera(0.3, 1200, crt); cc.position.set(-0.5, 2.6, -18);
  scene.fog = new THREE.FogExp2(COL(C.fogCol), C.fogD * 0.9);                   // the probe sees the same air the post fog draws
  sky.mesh.position.copy(cc.position); cc.update(renderer, scene); scene.fog = null;
  scene.environment = pmrem.fromCubemap(crt.texture).texture; crt.dispose();
  leafMat.alphaToCoverage = true; leafMat.needsUpdate = true;
}
su.uDisc.value = C.disc ?? 1; sky.mesh.position.copy(camera.position);

// ------------------------------------------------------------------ loop
let frames = 0, t0 = performance.now(), fps = 0, total = 0; const clock = new THREE.Clock();
renderer.info.autoReset = false;
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime(); U.uTime.value = t;
  if (rain) { rain.position.y = -((t * 9) % 4); }
  renderer.info.reset(); post.render(scene, camera, t);
  frames++; total++; const now = performance.now();
  if (now - t0 > 500) { fps = Math.round(frames * 1000 / (now - t0)); frames = 0; t0 = now; }
  window.__stats = { fps, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  if (!window.__ready && total > 8) window.__ready = true;
});

