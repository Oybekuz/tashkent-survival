// Assembles the street: materials, ground, buildings, trees, props, car, figures, practical lights.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { rng, Kit, pbr, patch, canvasTex, loadTex, pending, G, noiseTex, fbm } from './util.js';
import { LAY, buildGround, roadOverlayTexture, kerbTexture, manholeTexture, litterTexture, lampPost, wire, gardenFence, garages } from './street.js';
import { brickBlock, panelBlock, mosque, screenGeometry, tileTextures, glassTextures, acTexture, stainTexture, doorTexture } from './buildings.js';
import { buildTrees, buildGrass } from './trees.js';
import { buildCar } from './car.js';
import { buildFigures } from './figures.js';

const V3 = THREE.Vector3;
export const CAM = { pos: new V3(-5.5, 1.85, 0.5), look: new V3(1.6, 3.0, -50), fovH: 84 };

function std(o) { return new THREE.MeshStandardMaterial(o); }

export async function buildWorld(scene, cond) {
  const night = cond.name === 'night';
  G.uNoise.value = noiseTex(256);
  const K = new Kit();
  const scales = { road: 4, pavers: 1.7, paversR: 1.6, concrete: 2.6, soil: 2.6, yard: 4.5, plaza: 2.2, brick: 1.85, panel: 3.2, mbrick: 2.4, tileBand: 2.6, plinth: 2.2, plaster: 2.2, corrugated: 2, rusty: 2.4, shutter: 1.6, channel: 2.2, whitewash: 1.2, sheet: 0.9, roof: 3, lintel: 1.6, parapet: 2.0, screen: 2.0, lampMetal: 1, fence: 1, metal: 1 };
  for (const k in scales) K.scale(k, scales[k]);

  const glassT = glassTextures(), tiles = tileTextures();
  const concN = loadTex('/assets/tex/concrete_wall_008_n.jpg', false), plasterD = loadTex('/assets/tex/painted_plaster_wall_d.jpg', true), plasterN = loadTex('/assets/tex/painted_plaster_wall_n.jpg', false);
  const sheetN = loadTex('/assets/tex/box_profile_metal_sheet_n.jpg', false), shutN = loadTex('/assets/tex/painted_metal_shutter_n.jpg', false);
  const rippleN = canvasTex(256, 256, (c, w, h) => {
    const id = c.createImageData(w, h); const H = (x, y) => fbm(x / 22, y / 9, 4, 0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = H(x + 1, y) - H(x - 1, y), dy = H(x, y + 1) - H(x, y - 1); const i = (y * w + x) * 4; id.data[i] = 128 + dx * 900; id.data[i + 1] = 128 + dy * 900; id.data[i + 2] = 255; id.data[i + 3] = 255; }
    c.putImageData(id, 0, 0);
  }, { srgb: false, repeat: true });
  const M = {
    road: patch(pbr('asphalt_02', { metalness: 0 }), { macro: 0.2, gain: 1.85, tint: 0xe8e0d2, puddles: 0.5 }),
    kerb: patch(std({ map: kerbTexture(), normalMap: concN, roughness: 0.9 }), {}),
    pavers: patch(pbr('concrete_pavers', { metalness: 0 }), { macro: 0.2, gain: 1.3, tint: 0xf0e8da, puddles: 0.57 }),
    paversR: patch(pbr('brick_pavement_02', { metalness: 0 }), { macro: 0.22, gain: 1.5, tint: 0xf0e2cf, puddles: 0.57 }),
    concrete: patch(pbr('concrete_wall_008', { metalness: 0 }), { macro: 0.2, wall: true, gain: 1.05 }),
    channel: patch(pbr('cracked_concrete', { metalness: 0 }), { gain: 0.9 }),
    water: patch(std({ color: 0x4a4a30, roughness: 0.04, metalness: 0, normalMap: rippleN, normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 1.3 }), {}),
    soil: patch(pbr('dry_ground_01', { metalness: 0 }), { macro: 0.3, gain: 1.3, tint: 0xd9d0bf, puddles: 0.52 }),
    yard: patch(pbr('dry_ground_01', { metalness: 0 }), { macro: 0.45, gain: 1.32, tint: 0xd6ccb8, puddles: 0.5 }),
    plaza: patch(pbr('herringbone_pavement_03', { metalness: 0 }), { macro: 0.2, gain: 2.3, tint: 0xf2e2c6, puddles: 0.55 }),
    whitewash: patch(std({ color: 0xd9d6ca, map: plasterD, normalMap: plasterN, roughness: 0.95 }), { macro: 0.25 }),
    brick: patch(pbr('yellow_brick', { metalness: 0 }), { macro: 0.2, wall: true, gain: 1.5, tint: 0xe9e2b8 }),
    lintel: patch(pbr('painted_plaster_wall', { metalness: 0, color: 0xd9cfb4 }), { macro: 0.2, wall: true }),
    plinth: patch(pbr('worn_plaster_wall', { metalness: 0 }), { macro: 0.2, wall: true, gain: 0.95, tint: 0xd8cfc0 }),
    plaster: patch(std({ vertexColors: true, map: plasterD, normalMap: plasterN, roughness: 0.95 }), { macro: 0.18, wall: true }),
    plasterLit: patch(std({ vertexColors: true, map: plasterD, normalMap: plasterN, roughness: 0.95, emissive: 0xff9a3c, emissiveIntensity: (cond.windows || 0) * 0.02 }), { macro: 0.18, wall: true }),
    paint: patch(std({ vertexColors: true, roughness: 0.5 }), {}),
    sheet: patch(std({ vertexColors: true, normalMap: sheetN, roughness: 0.6, metalness: 0.2 }), { macro: 0.3, wall: true }),
    metal: patch(std({ vertexColors: true, roughness: 0.55, metalness: 0.55 }), {}),
    glass: patch(new THREE.MeshPhysicalMaterial({ map: glassT.map, roughness: 0.06, metalness: 0, ior: 2.2, envMapIntensity: 1.3 }), {}),
    glassLit: patch(new THREE.MeshPhysicalMaterial({ map: glassT.map, emissiveMap: glassT.emissive, emissive: 0xffffff, emissiveIntensity: cond.windows, roughness: 0.06, metalness: 0, ior: 2.2, envMapIntensity: 1.3 }), {}),
    ac: patch(std({ map: acTexture(), roughness: 0.6, metalness: 0.1 }), {}),
    stain: std({ map: stainTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    door: patch(std({ map: doorTexture(), roughness: 0.7 }), {}),
    dark: std({ color: 0x0c0c0d, roughness: 1 }),
    cloth: patch(std({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), {}),
    roof: std({ color: 0x3a3936, roughness: 0.95 }),
    panel: patch(pbr('concrete_wall_008', { metalness: 0 }), { macro: 0.22, wall: true, gain: 1.34, tint: 0xf4e9d6 }),
    parapet: patch(std({ color: 0xc79a55, normalMap: concN, roughness: 0.9 }), { macro: 0.3, wall: true }),
    screen: patch(std({ color: 0xe9e3d3, normalMap: concN, roughness: 0.92 }), { macro: 0.2, wall: true }),
    mbrick: patch(pbr('yellow_bricks', { metalness: 0 }), { gain: 1.3, tint: 0xf6e3c0 }),
    tileBand: std({ map: tiles.band, roughness: 0.3 }),
    dome: std({ map: tiles.dome, roughness: 0.2, metalness: 0.0, envMapIntensity: 1.3 }),
    gold: std({ color: 0xd8a83a, roughness: 0.3, metalness: 1 }),
    lampMetal: patch(std({ vertexColors: true, roughness: 0.5, metalness: 0.6 }), {}),
    wire: std({ vertexColors: true, roughness: 0.8 }),
    fence: patch(std({ vertexColors: true, roughness: 0.6, metalness: 0.3 }), {}),
    corrugated: patch(pbr('corrugated_iron_02'), { macro: 0.3, wall: true }),
    rusty: patch(pbr('rusty_metal_02'), { macro: 0.3, wall: true, gain: 0.8 }),
    shutter: patch(std({ vertexColors: true, normalMap: shutN, roughness: 0.65, metalness: 0.3 }), { macro: 0.4, wall: true }),
  };
  M.wire.userData.noCast = true; M.stain.userData.noCast = true; M.water.userData.noCast = true;

  // ---------------- layout
  const R = rng(1001);
  const leftTrees = [9.5, -2.3, -15, -27, -39], rightTrees = [10, -2, -30, -42];
  LAY.pitsL = leftTrees.filter((z) => z < LAY.z0).sort((a, b) => b - a);
  const blockZ0 = 8, blockM = new THREE.Matrix4().makeBasis(new V3(0, 0, -1), new V3(0, 1, 0), new V3(1, 0, 0)).setPosition(LAY.facadeL, 0, blockZ0);
  LAY.entrances = [0, 1, 2, 3].map((s) => blockZ0 - (1 + (s * 7 + 3.5) * 3));
  buildGround(K, R);

  // ---------------- buildings
  const lanterns = [];
  brickBlock(K, blockM, { seed: 5, sections: 4, lanterns, lit: night ? { '8:1': 6, '15:3': 7, '5:0': 6 } : { '8:1': 6, '15:3': 7, '5:0': 6 } });
  brickBlock(K, new THREE.Matrix4().makeBasis(new V3(0, 0, -1), new V3(0, 1, 0), new V3(1, 0, 0)).setPosition(LAY.facadeL - 1.5, 0, -92), { seed: 11, sections: 2 });
  const pbM = new THREE.Matrix4().makeTranslation(16, 0, -46);
  const pb = panelBlock(K, pbM, { seed: 3, lit: { '3:2': 6, '9:5': 7, '13:1': 6, '15:6': 6, '8:3': 7 } });
  panelBlock(K, new THREE.Matrix4().makeTranslation(24, 0, -112), { seed: 9, lod: true, sections: 3 });
  const extra = [];
  mosque(K, new THREE.Matrix4().makeTranslation(2, 0, -156), extra);
  // far skyline: hazy slabs so the horizon is never empty
  { K.use(null); const p = K.g('panel'); const Rs = rng(40);
    for (let i = 0; i < 14; i++) { const x = -260 + i * 42 + Rs.range(-10, 10), z = -330 - Rs.range(0, 160), w = Rs.range(30, 60), h = Rs.range(14, 44); if (Math.abs(x - 2) < 34) continue; p.box(x, 0, z - 12, x + w, h, z, 'd'); } }

  // ---------------- street furniture
  const lampZ = [18, -18, -56, -94, -130];
  const lensPos = lampZ.map((z) => lampPost(K, LAY.lampX, z, -1));
  lensPos.push(lampPost(K, -15, -146, 1), lampPost(K, 19, -147, -1));       // two more dead poles on the mosque forecourt: 2 of 7 lamps work
  for (let i = 0; i < lampZ.length - 1; i++) { wire(K, new V3(LAY.lampX, 8.2, lampZ[i]), new V3(LAY.lampX, 8.2, lampZ[i + 1]), 0.9); wire(K, new V3(LAY.lampX + 0.1, 7.8, lampZ[i]), new V3(LAY.lampX + 0.1, 7.8, lampZ[i + 1]), 1.2); }
  wire(K, new V3(LAY.lampX, 8.0, -18), new V3(LAY.facadeL + 0.1, 13.5, -24), 1.0); wire(K, new V3(LAY.lampX, 8.0, -56), new V3(16, 22, -46.2), 1.6);
  gardenFence(K, LAY.gardenL[1] - 0.05, LAY.z0, -78, LAY.entrances);
  garages(K, 21, -33.5, 4);
  // clothes line in the yard
  { K.use(null); const m = K.g('metal').color(0.3, 0.32, 0.3); for (const x of [13.5, 19.5]) { m.tube([x, 0.1, -30], [x, 2.1, -30], 0.03, 0.03, 6); m.box(x - 0.02, 2.08, -30.7, x + 0.02, 2.12, -29.3); }
    for (const dz of [-0.6, 0, 0.6]) wire(K, new V3(13.5, 2.1, -30 + dz), new V3(19.5, 2.1, -30 + dz), 0.12, 0.004);
    const cl = K.g('cloth'); const Rc = rng(3); for (let x = 14; x < 19; x += Rc.range(0.5, 0.9)) { const w = Rc.range(0.35, 0.7), h = Rc.range(0.5, 1.1), dz = Rc.pick([-0.6, 0, 0.6]); cl.color(...Rc.pick([[0.82, 0.82, 0.8], [0.6, 0.18, 0.16], [0.22, 0.34, 0.55], [0.84, 0.72, 0.3], [0.2, 0.46, 0.42]])); cl.quad([x, 2.0 - h, -30 + dz], [x + w, 2.0 - h, -30 + dz], [x + w, 2.02, -30 + dz], [x, 2.02, -30 + dz]); } }

  for (const m of K.meshes(M)) scene.add(m);
  for (const e of extra) { const mesh = new THREE.Mesh(e.geo, M[e.mat]); mesh.applyMatrix4(e.m); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); }
  // sun-screens: one instanced, genuinely pierced panel
  { const sg = screenGeometry(1.43, 2.6, 0.1); const im = new THREE.InstancedMesh(sg, M.screen, pb.screens.length);
    pb.screens.forEach((m, i) => im.setMatrixAt(i, pbM.clone().multiply(m))); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.name = 'screens'; scene.add(im); }

  // ---------------- decals
  { const ov = patch(std({ map: roadOverlayTexture(), transparent: true, depthWrite: false, roughness: 0.82, metalness: 0, normalMap: M.road.normalMap, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { puddles: 0.5, wear: true });
    const g = new THREE.PlaneGeometry(8, LAY.z0 - LAY.z1); g.rotateX(-Math.PI / 2); const mesh = new THREE.Mesh(g, ov); mesh.position.set(0, 0.004, (LAY.z0 + LAY.z1) / 2); mesh.receiveShadow = true; mesh.renderOrder = 1; scene.add(mesh);
    const litT = litterTexture();
    const lit = patch(std({ map: litT, transparent: true, alphaTest: 0.3, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), {});
    const Kd = new Kit(); const lg = Kd.g('l'); const Rl = rng(55);
    const strip = (x0, x1, y, zA, zB, rep) => lg.quad([x0, y, zA], [x1, y, zA], [x1, y, zB], [x0, y, zB], [[0, 0], [(x1 - x0) / rep, 0], [(x1 - x0) / rep, (zA - zB) / rep], [0, (zA - zB) / rep]]);
    strip(-4.0, -2.9, 0.006, LAY.z0, LAY.z1, 1.6); strip(3.0, 4.0, 0.006, LAY.z0, LAY.z1, 1.7);
    strip(LAY.paveL[0], LAY.paveL[1], 0.156, LAY.z0, -80, 2.6); strip(LAY.stripR[0], LAY.paveR[1], 0.156, LAY.z0, -80, 2.2); strip(LAY.gardenL[0], LAY.gardenL[1], 0.126, LAY.z0, -78, 1.9);
    strip(LAY.ariq[0], LAY.ariq[1], -0.255, LAY.z0, -90, 1.3);
    const lm = new THREE.Mesh(lg.build(), lit); lm.receiveShadow = true; lm.renderOrder = 2; scene.add(lm);
    const mh = std({ map: manholeTexture(), transparent: true, depthWrite: false, roughness: 0.6, metalness: 0.5, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    for (const [x, z] of [[-1.6, -7.5], [1.9, -34], [-0.8, -71]]) { const g2 = new THREE.PlaneGeometry(0.78, 0.78); g2.rotateX(-Math.PI / 2); const m2 = new THREE.Mesh(g2, mh); m2.position.set(x, 0.008, z); m2.receiveShadow = true; m2.renderOrder = 3; scene.add(m2); }
  }

  { const blob = canvasTex(256, 256, (c, w, h) => { const id = c.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = x / w - 0.5, dy = y / h - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2; const n = fbm(x / 34, y / 34, 4) * 0.75 + fbm(x / 7, y / 7, 2) * 0.25; const a = Math.max(0, Math.min(1, (n - 0.2 - r * 0.5) * 5)); const i = (y * w + x) * 4; id.data[i] = id.data[i + 1] = id.data[i + 2] = a * 255; id.data[i + 3] = 255; } c.putImageData(id, 0, 0); }, { srgb: false });
    const mk = (id, o) => { const m = patch(pbr(id, { metalness: 0, alphaMap: blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), o); return m; };
    const pm = { grass: mk('sparse_grass', { gain: 1.25, puddles: 0.6 }), leafy: mk('leafy_grass', { gain: 1.15, puddles: 0.6 }), gravel: mk('gravel_floor', { gain: 0.95, tint: 0xcfc8ba, puddles: 0.55 }), litter: mk('forest_leaves_02', { gain: 1.0, puddles: 0.6 }), mud: mk('brown_mud_leaves_01', { gain: 1.1, puddles: 0.45 }) };
    const Rp = rng(88);
    const add = (mat, x, y, z, sx, sz, rot) => { const g = new THREE.PlaneGeometry(sx, sz); const uv = g.attributes.uv, uv2 = new Float32Array(uv.count * 2); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.rotation.y = rot; m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
      // albedo tiles in metres while the alpha blob spans the quad: second uv set drives the map
      for (let i = 0; i < uv.count; i++) { uv2[i * 2] = uv.getX(i) * sx / 2.5; uv2[i * 2 + 1] = uv.getY(i) * sz / 2.5; } g.setAttribute('uv1', new THREE.BufferAttribute(uv2, 2)); };
    for (const k in pm) { for (const t of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap']) if (pm[k][t]) { pm[k][t] = pm[k][t].clone(); pm[k][t].channel = 1; pm[k][t].needsUpdate = true; } }
    for (let i = 0; i < 26; i++) add(Rp.pick([pm.grass, pm.grass, pm.leafy, pm.gravel, pm.mud]), Rp.range(11.5, 60), 0.104 + i * 0.0004, Rp.range(-44, 6), Rp.range(4, 11), Rp.range(4, 11), Rp() * 6.28);
    for (let i = 0; i < 10; i++) add(Rp.pick([pm.grass, pm.leafy, pm.litter]), Rp.range(-12.2, -10.2), 0.124 + i * 0.0004, Rp.range(-76, 4), Rp.range(2, 3.5), Rp.range(3, 7), 0);
    for (let i = 0; i < 12; i++) add(Rp.pick([pm.litter, pm.mud, pm.grass]), Rp.range(4.6, 7.0), 0.114 + i * 0.0004, Rp.range(-70, 8), Rp.range(1.8, 3), Rp.range(3, 7), 0);
    for (const z of LAY.pitsL) add(pm.litter, LAY.treeLx, 0.104, z, 1.9, 1.9, 0);
  }
  // ---------------- trees
  const trees = [];
  const Rt = rng(7);
  leftTrees.forEach((z, i) => trees.push({ x: LAY.treeLx + (i === 1 ? -0.3 : Rt.range(-0.15, 0.15)), y: 0.1, z: z + (i === 1 ? 0 : Rt.range(-0.2, 0.2)), h: Rt.range(16, 18.5), r: z < -36 ? 5.0 : Rt.range(5.3, 6.0), fork: z < -36 ? 7.6 : Rt.range(5.6, 6.8), tr: Rt.range(0.36, 0.46), seed: 100 + i * 7, minY: z < -36 ? 7.8 : z < -24 ? 6.4 : 5.2, lean: 0.03 }));
  rightTrees.forEach((z, i) => trees.push({ x: LAY.treeRx + Rt.range(-0.2, 0.2), y: 0.1, z: z + Rt.range(-0.6, 0.6), h: Rt.range(16, 18.5), r: z < -36 ? 5.0 : Rt.range(5.3, 6.0), fork: z < -36 ? 7.6 : Rt.range(5.6, 6.8), tr: Rt.range(0.36, 0.46), seed: 200 + i * 13, minY: z < -36 ? 7.8 : z < -24 ? 6.4 : 5.2, lean: -0.03 }));
  for (const [x, z] of [[14.5, -37], [31, -27.5], [-17, -86]]) trees.push({ x, y: 0.1, z, h: 7.5, r: 3.0, fork: 2.4, tr: 0.16, seed: 300 + x, minY: 2.6, scaffolds: 3, density: 0.7 });
  const tr = buildTrees(trees);
  scene.add(tr.branchMesh, tr.leafPre, tr.leafMesh);

  // ---------------- dry grass and weeds where nobody sweeps any more
  { const Rg = rng(404), sp = []; const tuft = (x, y, z, w = 1, h = 1) => sp.push([x, y, z, Rg.range(0.45, 0.85) * w, Rg.range(0.22, 0.5) * h]);
    for (let z = 10; z > -84; z -= Rg.range(0.35, 1.3)) { if (Rg.chance(0.55)) tuft(LAY.paveL[1] - Rg.range(0.0, 0.18), 0.15, z, 0.8, 0.8); if (Rg.chance(0.75)) tuft(LAY.stripR[0] + Rg.range(0.05, 0.5), 0.11, z, 1, 1.1);
      if (Rg.chance(0.6)) tuft(LAY.facadeL + Rg.range(0.08, 0.3), 0.12, z, 1, 1.3); if (Rg.chance(0.5)) tuft(LAY.gardenL[1] - Rg.range(0.1, 0.5), 0.12, z); if (Rg.chance(0.45)) tuft(LAY.paveR[1] + Rg.range(0.15, 0.6), 0.1, z, 1.1, 1.2); }
    for (const pz of LAY.pitsL) for (let k = 0; k < 9; k++) tuft(LAY.treeLx + Rg.range(-0.7, 0.7), 0.1, pz + Rg.range(-0.7, 0.7), 0.8, 0.9);
    for (let k = 0; k < 150; k++) tuft(Rg.range(4.4, 7.3), 0.11, Rg.range(-80, 10), 1, 1);
    for (let k = 0; k < 110; k++) tuft(Rg.range(-12.4, -10.0), 0.12, Rg.range(-78, 6), 1.1, 1.3);
    for (let k = 0; k < 420; k++) { const x = Rg.range(11, 60), z = Rg.range(-43, 8); if (fbm(x / 9, z / 9, 3) > 0.47) tuft(x, 0.1, z, 1.2, 1.4); }
    for (let x = 16; x < 74; x += Rg.range(0.4, 1.5)) tuft(x, 0.13, -43.3 + Rg.range(0, 0.25), 1, 1.2);
    scene.add(buildGrass(sp)); }

  // ---------------- car + figures
  const car = buildCar(); car.position.set(3.02, 0, -14.0); car.rotation.y = -0.03; car.rotation.z = 0.012; scene.add(car);
  const skin = [0.44, 0.39, 0.32];
  const figs = buildFigures([
    { kind: 'man', seed: 2, pos: [0.7, 0, -12.6], yaw: -0.62, lean: 0.3, headPitch: 0.22, headTilt: 0.05, headYaw: 0.3, sway: 0.04, stain: 0.8, hair: 'short',
      armL: { a: 0.1, e: 0.25, b: 0.1, drop: 0.045 }, armR: { a: 0.5, e: 0.9, b: 0.22 }, legL: { h: 0.22, k: 0.3, out: 0.07 }, legR: { h: -0.2, k: 0.1, out: 0.1 },
      colors: { skin, top: [0.28, 0.38, 0.47], bottom: [0.07, 0.075, 0.09], shoes: [0.3, 0.29, 0.26], hair: [0.05, 0.04, 0.035] } },
    { kind: 'dress', seed: 3, pos: [-0.9, 0, -33.5], yaw: 1.25, lean: 0.34, headPitch: 0.3, headTilt: -0.03, sway: 0, hair: 'scarf', scale: 0.94,
      armL: { a: 0.05, e: 0.1, b: 0.1 }, armR: { a: 0.2, e: 0.15, b: 0.1, drop: 0.03 }, legL: { h: 0.3, k: 0.25 }, legR: { h: -0.25, k: 0.1 },
      pattern: [[0.62, 0.1, 0.12], [0.86, 0.7, 0.2], [0.9, 0.88, 0.8], [0.1, 0.32, 0.28], [0.08, 0.06, 0.1], [0.62, 0.1, 0.12]],
      colors: { skin, top: [0.62, 0.1, 0.12], bottom: skin, shoes: [0.1, 0.08, 0.07], hair: [0.75, 0.72, 0.62] } },
    { kind: 'robe', seed: 4, pos: [-6.0, 0.15, -19.5], yaw: 1.2, lean: 0.16, headPitch: 0.2, headTilt: 0.03, hair: 'doppi',
      armL: { a: 0.05, e: 0.1, b: 0.12, drop: 0.02 }, armR: { a: -0.05, e: 0.2, b: 0.12 }, legL: { h: 0.06, k: 0.08, out: 0.05 }, legR: { h: -0.05, k: 0.04, out: 0.05 },
      pattern: [[0.1, 0.16, 0.3], [0.1, 0.16, 0.3], [0.5, 0.42, 0.2], [0.1, 0.16, 0.3], [0.3, 0.1, 0.12], [0.1, 0.16, 0.3]],
      colors: { skin, top: [0.1, 0.16, 0.3], bottom: [0.12, 0.12, 0.13], shoes: [0.06, 0.05, 0.05], hair: [0.5, 0.5, 0.5] } },
  ]);
  patch(figs.mat, {});
  scene.add(figs.mesh, figs.eyeMesh);

  // ---------------- scanned props
  const loader = new GLTFLoader(); const cache = {};
  const load = (id) => cache[id] || (cache[id] = loader.loadAsync(`/assets/models/${id}/${id}.gltf`));
  const place = async (id, x, y, z, ry = 0, s = 1, rx = 0) => {
    const g = await load(id); const o = g.scene.clone(true);
    o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.scale.setScalar(s);
    o.traverse((c) => { if (c.isMesh) { c.castShadow = !c.material.transparent; c.receiveShadow = true; if (!c.material.userData.patched) { c.material.userData.patched = true; patch(c.material, {}); } } });
    scene.add(o); return o;
  };
  const jobs = [
    place('painted_wooden_bench', -9.0, 0.15, -20.5, Math.PI / 2, 1.25), place('painted_wooden_bench', -9.0, 0.15, -42.0, Math.PI / 2 + 0.06, 1.25),
    place('metal_trash_can', -8.9, 0.15, -27.2, 0.4),
    place('trashbag', -8.5, 0.15, -28.0, 0.2, 1.1), place('trashbag', -8.9, 0.15, -28.6, 2.2, 0.95), place('trashbag', -8.3, 0.15, -28.9, 4.0, 1.2), place('trashbag', 4.9, 0.11, -9.8, 1.0, 1.15), place('trashbag', 5.4, 0.11, -10.5, 3.0, 1.0),
    place('cardboard_box_01', 1.4, 0.19, -16.8, 0.5, 1.4), place('cardboard_box_01', 5.1, 0.3, -11.2, 1.2, 1.5),
    place('concrete_road_barrier_02', -2.4, 0, -44.0, 0.12, 1.0), place('concrete_road_barrier_02', -0.6, 0, -44.3, -0.08, 1.0), place('concrete_road_barrier_02', 2.9, 0, -45.6, 0.5, 1.0),     place('covered_car', 14.6, 0.4, -22.5, 0.5, 1.0),
    ...lanterns.slice(1, 2).map((p) => place('street_lamp_02', p.x, p.y - 0.3, p.z, Math.PI / 2, 0.8)),
    ...[[-11.2, -8], [-11.0, -13.5], [-11.4, -30], [12.5, -45]].map(([x, z], i) => place('shrub_03', x, 0.1, z, i * 1.7, 5.5 + (i % 3))),
  ];
  await Promise.all([...jobs, ...pending]);

  // ---------------- practical lights (only exist at night / dusk so daytime shaders stay lean)
  const lights = {};
  const lensOff = std({ color: 0x30322f, roughness: 0.3 }), lensOn = std({ color: 0x000000, emissive: 0xffb45e, emissiveIntensity: cond.lampEmissive || 0 });
  const working = cond.lampsOn || [];
  lensPos.forEach((p, i) => { const on = working.includes(i); const l = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.2), on ? lensOn : lensOff); l.rotation.x = Math.PI / 2; l.position.copy(p); scene.add(l); });
  if (cond.lampIntensity > 0) {
    const glowT = canvasTex(128, 128, (c, w, h) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.06, 'rgba(255,255,255,0.5)'); g.addColorStop(0.2, 'rgba(255,255,255,0.1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.025)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
    working.forEach((i, n) => {
      const p = lensPos[i];
      const s = new THREE.SpotLight(0xffa850, cond.lampIntensity, 46, 1.16, 0.55, 1.6);
      s.position.copy(p); s.target.position.set(p.x - 0.6, 0, p.z); scene.add(s, s.target);
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: 0xffb060, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: cond.lampGlow ?? 1 }));
      sp.position.copy(p).add(new V3(0, -0.1, 0)); sp.scale.setScalar(n === 0 ? 4.5 : 5.5); scene.add(sp);
      // dusty cone under the lamp
      const cg = new THREE.ConeGeometry(8.5, 9.0, 40, 1, true); cg.translate(0, -4.5, 0);
      const cm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uColor: { value: new THREE.Color(1.0, 0.56, 0.2).multiplyScalar(cond.lampCone ?? 0.05) } },
        vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vH; void main(){ vH = -position.y / 9.0; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = normalize( -mv.xyz ); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying float vH; void main(){ float f = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 2.2 ); float a = f * pow( clamp( 1.0 - vH, 0.0, 1.0 ), 1.6 ) * smoothstep( 0.0, 0.05, vH ); gl_FragColor = vec4( uColor * a, 1.0 ); }' });
      const cone = new THREE.Mesh(cg, cm); cone.position.copy(p); cone.renderOrder = 10; scene.add(cone);
      lights['lamp' + n] = s;
    });
  }
  if (cond.flash > 0) {
    const cookie = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
      const g = c.createRadialGradient(128, 128, 0, 128, 128, 126); g.addColorStop(0, '#fff'); g.addColorStop(0.3, '#f2f2f2'); g.addColorStop(0.46, '#9a9a9a'); g.addColorStop(0.7, '#5a5a5a'); g.addColorStop(0.8, '#707070'); g.addColorStop(0.88, '#262626'); g.addColorStop(1, '#000');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      // reflector facets and a scratched lens: faint spokes, slightly off-centre hot spot
      c.globalCompositeOperation = 'multiply'; c.translate(128, 128);
      for (let i = 0; i < 24; i++) { c.rotate(6.283 / 24); c.fillStyle = i % 2 ? 'rgba(236,236,236,1)' : 'rgba(255,255,255,1)'; c.beginPath(); c.moveTo(0, 0); c.lineTo(126, -17); c.lineTo(126, 17); c.fill(); }
    }, { srgb: true, mips: false });
    const f = new THREE.SpotLight(0xfff1dc, cond.flash, 80, 0.44, 0.3, 1.6);
    f.map = cookie; f.castShadow = true; f.shadow.mapSize.set(1024, 1024); f.shadow.camera.near = 0.3; f.shadow.camera.far = 70; f.shadow.bias = -0.0008; f.shadow.normalBias = 0.03;
    lights.flash = f; scene.add(f, f.target);
  }
  if (cond.playerFill > 0) { const pf = new THREE.PointLight(0x9fb4e0, cond.playerFill, 7, 1.6); pf.position.copy(CAM.pos).add(new V3(0, -0.3, 0)); scene.add(pf); }   // dark-adapted eyes: the player's own two metres always read
  if (cond.windowLights > 0) {
    for (const [x, y, z, c, k] of [[LAY.facadeL + 1.2, 5.6, -17.5, 0xffa040, 1], [20, 9.5, -45.0, 0xffa848, 0.7]]) { const pl = new THREE.PointLight(c, cond.windowLights * k, 14, 1.8); pl.position.set(x, y, z); scene.add(pl); }
  }
  return { M, leafMat: tr.leafMat, leafCount: tr.count, figs, lights, car, lensPos };
}
