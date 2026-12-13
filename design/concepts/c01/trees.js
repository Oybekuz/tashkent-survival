// Plane trees (chinor): procedural limbs + instanced alpha-tested leaf sprays with bent normals and transmission.
import * as THREE from 'three';
import { rng, Geo, pbr, patch, canvasTex, G } from './util.js';

const V3 = THREE.Vector3;

function leafPath(ctx, s) {
  // palmate plane-tree leaf, base at origin, tip towards -y, size s
  const lobes = [[0, 1.0, 0.44], [-0.92, 0.9, 0.42], [0.92, 0.9, 0.42], [-1.85, 0.6, 0.46], [1.85, 0.6, 0.46]];
  ctx.beginPath();
  const N = 72;
  for (let i = 0; i <= N; i++) {
    const th = -2.75 + 5.5 * (i / N);
    let r = 0.3;
    for (const [a, len, w] of lobes) { const d = Math.abs(th - a); if (d < w) r = Math.max(r, 0.3 + (len - 0.3) * Math.pow(1 - Math.pow(d / w, 1.6), 0.9)); }
    r *= 1 + 0.07 * Math.sin(th * 21);
    const x = Math.sin(th) * r * s, y = (-Math.cos(th) * r + 0.22) * s;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function makeLeafTextures() {
  const S = 1024, C = 512;
  const col = document.createElement('canvas'); col.width = col.height = S; const cc = col.getContext('2d', { willReadFrequently: true });
  const alp = document.createElement('canvas'); alp.width = alp.height = S; const ac = alp.getContext('2d', { willReadFrequently: true });
  cc.fillStyle = 'rgb(70,104,40)'; cc.fillRect(0, 0, S, S);
  ac.fillStyle = '#000'; ac.fillRect(0, 0, S, S);
  const R = rng(77);
  const tones = [[74, 112, 44], [92, 132, 50], [60, 96, 38], [104, 140, 54], [82, 120, 42], [120, 142, 58]];
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell % 2) * C, oy = Math.floor(cell / 2) * C;
    for (const ctx of [cc, ac]) { ctx.save(); ctx.beginPath(); ctx.rect(ox + 2, oy + 2, C - 4, C - 4); ctx.clip(); ctx.translate(ox, oy); }
    // twig
    const tw = [];
    let x = C * (0.5 + R.range(-0.08, 0.08)), y = C * 0.97, ang = -Math.PI / 2 + R.range(-0.2, 0.2);
    for (let k = 0; k < 9; k++) { tw.push([x, y, ang]); x += Math.cos(ang) * C * 0.1; y += Math.sin(ang) * C * 0.1; ang += R.range(-0.22, 0.22); }
    for (const [ctx, style] of [[cc, 'rgb(74,66,44)'], [ac, '#fff']]) {
      ctx.strokeStyle = style; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(tw[0][0], tw[0][1]);
      for (const p of tw) ctx.lineTo(p[0], p[1]); ctx.stroke();
    }
    const nLeaves = cell === 3 ? 15 : 21;
    for (let k = 0; k < nLeaves; k++) {
      const t = tw[1 + Math.floor((k / nLeaves) * 8)];
      const side = k % 2 ? 1 : -1;
      const la = t[2] + side * R.range(0.5, 1.5);
      const dist = C * R.range(0.08, 0.3);
      const lx = t[0] + Math.cos(la) * dist, ly = t[1] + Math.sin(la) * dist;
      const s = C * R.range(0.115, 0.168);
      const rot = la + Math.PI / 2 + R.range(-0.5, 0.5);
      const tone = R.pick(tones), sh = R.range(0.82, 1.12);
      for (const [ctx, isCol] of [[cc, true], [ac, false]]) {
        ctx.save();
        if (isCol) { ctx.strokeStyle = 'rgb(84,92,44)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(t[0], t[1]); ctx.lineTo(lx, ly); ctx.stroke(); }
        else { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(t[0], t[1]); ctx.lineTo(lx, ly); ctx.stroke(); }
        ctx.translate(lx, ly); ctx.rotate(rot); ctx.scale(1, R.range(0.75, 1.0));
        ctx.translate(0, -s * 0.22);
        leafPath(ctx, s);
        if (isCol) {
          const g = ctx.createRadialGradient(0, 0, s * 0.05, 0, -s * 0.2, s * 1.0);
          g.addColorStop(0, `rgb(${tone[0] * sh * 1.12 | 0},${tone[1] * sh * 1.1 | 0},${tone[2] * sh * 1.05 | 0})`);
          g.addColorStop(1, `rgb(${tone[0] * sh * 0.8 | 0},${tone[1] * sh * 0.84 | 0},${tone[2] * sh * 0.8 | 0})`);
          ctx.fillStyle = g; ctx.fill();
          ctx.strokeStyle = `rgba(${tone[0] * 0.6 | 0},${tone[1] * 0.66 | 0},${tone[2] * 0.6 | 0},0.9)`; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.strokeStyle = 'rgba(150,172,90,0.55)'; ctx.lineWidth = 1.6;
          for (const a of [0, -0.92, 0.92, -1.85, 1.85]) { ctx.beginPath(); ctx.moveTo(0, s * 0.2); ctx.lineTo(Math.sin(a) * s * 0.8, (-Math.cos(a) * 0.8 + 0.22) * s); ctx.stroke(); }
        } else { ctx.fillStyle = '#fff'; ctx.fill(); }
        ctx.restore();
      }
    }
    cc.restore(); ac.restore();
  }
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const alphaMap = new THREE.CanvasTexture(alp); alphaMap.anisotropy = 4;
  return { map, alphaMap };
}

function addBranch(geo, pts, radii, sides, vLen = 1.6) {
  const n = pts.length, base = geo.p.length / 3;
  let t = new V3(), prevN = null; const nrm = new V3(), bin = new V3();
  let v = 0;
  const circ = Math.max(1, Math.round((radii[0] * 6.283) / 1.3));
  for (let k = 0; k < n; k++) {
    if (k === 0) t.subVectors(pts[1], pts[0]); else if (k === n - 1) t.subVectors(pts[k], pts[k - 1]); else t.subVectors(pts[k + 1], pts[k - 1]);
    t.normalize();
    if (!prevN) { prevN = Math.abs(t.y) > 0.92 ? new V3(1, 0, 0) : new V3(0, 1, 0); }
    nrm.copy(prevN).addScaledVector(t, -prevN.dot(t)).normalize(); bin.crossVectors(t, nrm); prevN = nrm.clone();
    if (k > 0) v += pts[k].distanceTo(pts[k - 1]) / vLen;
    for (let s = 0; s <= sides; s++) {
      const th = (s / sides) * Math.PI * 2, cx = Math.cos(th), sx = Math.sin(th);
      const nx = nrm.x * cx + bin.x * sx, ny = nrm.y * cx + bin.y * sx, nz = nrm.z * cx + bin.z * sx;
      geo.vert(pts[k].x + nx * radii[k], pts[k].y + ny * radii[k], pts[k].z + nz * radii[k], nx, ny, nz, (s / sides) * circ, v);
    }
  }
  const row = sides + 1;
  for (let k = 0; k < n - 1; k++) for (let s = 0; s < sides; s++) {
    const a = base + k * row + s, b = a + 1, c = a + row, d = c + 1;
    geo.i.push(a, b, c, b, d, c);
  }
}

function genTree(P, geo, leaves) {
  const R = rng(P.seed);
  const base = new V3(P.x, P.y || 0, P.z);
  const H = P.h, CR = P.r, forkH = P.fork, TR = P.tr;
  const up = new V3(0, 1, 0);
  const crownC = new V3(P.x, forkH + (H - forkH) * 0.52, P.z);
  const minY = P.minY ?? 4.6;
  const lean = new V3(R.range(-0.07, 0.07) + (P.lean || 0), 1, R.range(-0.07, 0.07)).normalize();
  // trunk
  const tp = [], tr = [];
  const NT = 9;
  for (let k = 0; k <= NT; k++) {
    const h = forkH * (k / NT);
    const p = base.clone().addScaledVector(lean, h);
    p.x += Math.sin(h * 0.9 + P.seed) * 0.07 * (h / forkH); p.z += Math.cos(h * 0.7 + P.seed * 2) * 0.07 * (h / forkH);
    tp.push(p); tr.push(TR * (1 + 0.7 * Math.exp(-h / 0.35)) * (1 - 0.28 * (k / NT)));
  }
  tp[0].y -= 0.25;
  addBranch(geo, tp, tr, 14, 1.7);
  const top = tp[NT];
  const clusters = [];
  function limb(start, dir, len, r0, r1, level, bend) {
    const N = level === 0 ? 8 : level === 1 ? 6 : 4;
    const pts = [start.clone()], rad = [r0]; const d = dir.clone().normalize(); const p = start.clone();
    for (let k = 1; k <= N; k++) {
      const t = k / N;
      d.x += R.range(-1, 1) * bend; d.z += R.range(-1, 1) * bend; d.y += R.range(-1, 1) * bend * 0.6 + (level === 0 ? (t < 0.5 ? 0.05 : -0.07) : -0.05);
      d.normalize();
      p.addScaledVector(d, len / N);
      if (p.y < minY + 0.6) { p.y = minY + 0.6; d.y = Math.abs(d.y) * 0.5; }
      if (p.y > H) { p.y = H; d.y = -Math.abs(d.y) * 0.3; }
      pts.push(p.clone()); rad.push(r0 + (r1 - r0) * Math.pow(t, 0.8));
    }
    addBranch(geo, pts, rad, level === 0 ? 9 : level === 1 ? 5 : 3, 1.2);
    return { pts, rad };
  }
  function at(br, t) { const f = t * (br.pts.length - 1), i = Math.min(br.pts.length - 2, Math.floor(f)), a = f - i; return { p: br.pts[i].clone().lerp(br.pts[i + 1], a), r: br.rad[i] + (br.rad[i + 1] - br.rad[i]) * a, d: br.pts[i + 1].clone().sub(br.pts[i]).normalize() }; }
  function childDir(parentDir, spread, upBias, from) {
    const rnd = new V3(R.range(-1, 1), R.range(-1, 1), R.range(-1, 1));
    const perp = rnd.addScaledVector(parentDir, -rnd.dot(parentDir)).normalize();
    const out = from.clone().sub(crownC); out.y *= 0.4; out.normalize();
    return parentDir.clone().multiplyScalar(1 - spread).addScaledVector(perp, spread).addScaledVector(up, upBias).addScaledVector(out, 0.3).normalize();
  }
  const nS = P.scaffolds || R.int(4, 5);
  const az0 = R() * 6.28;
  const scaff = [];
  for (let i = 0; i < nS; i++) {
    const az = az0 + (i / nS) * 6.283 + R.range(-0.3, 0.3), el = R.range(0.5, 0.95);
    const dir = new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const st = at({ pts: tp, rad: tr }, 1 - R.range(0, 0.22) * (i ? 1 : 0));
    scaff.push(limb(st.p, dir, CR * R.range(1.05, 1.4), st.r * 0.62, 0.06, 0, 0.13));
  }
  // leader
  scaff.push(limb(top, new V3(R.range(-0.2, 0.2), 1, R.range(-0.2, 0.2)), (H - forkH) * 0.85, tr[NT] * 0.7, 0.05, 0, 0.1));
  for (const s of scaff) {
    const nSec = R.int(6, 8);
    for (let j = 0; j < nSec; j++) {
      const t = 0.22 + 0.78 * ((j + R()) / nSec);
      const a = at(s, t);
      const sec = limb(a.p, childDir(a.d, 0.75, 0.12, a.p), R.range(2.4, 4.2) * (1.15 - 0.35 * t), Math.max(0.03, a.r * 0.55), 0.014, 1, 0.2);
      for (let c = 0; c < 3; c++) clusters.push(at(sec, 0.45 + 0.55 * ((c + R()) / 3)).p);
      const nTw = R.int(3, 5);
      for (let k = 0; k < nTw; k++) {
        const tt = 0.3 + 0.7 * ((k + R()) / nTw);
        const b = at(sec, tt);
        const tw = limb(b.p, childDir(b.d, 0.8, 0.05, b.p), R.range(1.0, 2.0), Math.max(0.012, b.r * 0.5), 0.006, 2, 0.25);
        for (let c = 0; c < 4; c++) clusters.push(at(tw, 0.3 + 0.7 * ((c + R()) / 4)).p);
      }
    }
  }
  // leaves
  const q = new THREE.Quaternion(), zAxis = new V3(0, 0, 1), nrm = new V3();
  const dens = P.density || 1;
  for (const c of clusters) {
    const n = Math.round(R.range(5, 8) * dens);
    for (let k = 0; k < n; k++) {
      const p = c.clone().add(new V3(R.range(-1, 1), R.range(-0.7, 0.7), R.range(-1, 1)).multiplyScalar(0.75));
      if (p.y < minY) continue;
      const out = p.clone().sub(crownC); const rn = Math.min(1, out.length() / (CR * 1.05)); out.normalize();
      nrm.set(R.range(-1, 1), R.range(-0.2, 1) + 0.55, R.range(-1, 1)).addScaledVector(out, 0.5).normalize();
      q.setFromUnitVectors(zAxis, nrm);
      const roll = new THREE.Quaternion().setFromAxisAngle(nrm, R() * 6.283); q.premultiply(roll);
      const s = R.range(0.8, 1.3) * (P.leafScale || 1);
      const bent = out.clone().addScaledVector(up, 0.45).normalize();
      // deeper cards are darker (cheap crown self-occlusion); lower shell a touch darker too
      const ao = (0.34 + 0.66 * Math.pow(rn, 1.8)) * R.range(0.8, 1.08);
      const hue = R();
      leaves.push({ p, q: q.clone(), s, bent, ao, hue, cell: R.int(0, 3) });
    }
  }
  return { crownC, CR };
}

export function buildTrees(list) {
  const geo = new Geo(1);
  const leaves = [];
  const crowns = [];
  for (const P of list) crowns.push(genTree(P, geo, leaves));
  const bark = patch(pbr('bark_platanus', { roughness: 1, metalness: 0 }), { whitewash: true, gain: 1.25 });
  bark.metalnessMap = null;
  const branchMesh = new THREE.Mesh(geo.build(), bark); branchMesh.castShadow = branchMesh.receiveShadow = true; branchMesh.name = 'branches';

  const { map, alphaMap } = makeLeafTextures();
  const card = new THREE.PlaneGeometry(1, 1, 2, 1);
  { const pos = card.attributes.position; for (let i = 0; i < pos.count; i++) pos.setZ(i, -Math.abs(pos.getX(i)) * 0.38); card.computeVertexNormals(); }
  const leafMat = patch(new THREE.MeshStandardMaterial({ map, alphaMap, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.58, metalness: 0, alphaToCoverage: true, envMapIntensity: 0.8, depthFunc: THREE.EqualDepth, depthWrite: false }),
    { leaf: true, trans: 0xb4c83a });
  const N = leaves.length;
  const mesh = new THREE.InstancedMesh(card, leafMat, N);
  const bentArr = new Float32Array(N * 3), uvArr = new Float32Array(N * 2);
  const m = new THREE.Matrix4(), sc = new V3(), col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const L = leaves[i];
    sc.set(L.s, L.s, L.s); m.compose(L.p, L.q, sc); mesh.setMatrixAt(i, m);
    bentArr[i * 3] = L.bent.x; bentArr[i * 3 + 1] = L.bent.y; bentArr[i * 3 + 2] = L.bent.z;
    uvArr[i * 2] = (L.cell % 2) * 0.5; uvArr[i * 2 + 1] = Math.floor(L.cell / 2) * 0.5;
    const b = L.ao;
    const yl = L.hue > 0.93 ? 1 : 0;   // a few sun-scorched sprays
    col.setRGB(b * (0.82 + 0.3 * L.hue + 0.35 * yl), b * (0.92 + 0.12 * L.hue + 0.05 * yl), b * (0.8 + 0.18 * (1 - L.hue) - 0.2 * yl));
    mesh.setColorAt(i, col);
  }
  card.setAttribute('aBent', new THREE.InstancedBufferAttribute(bentArr, 3));
  card.setAttribute('aUvOff', new THREE.InstancedBufferAttribute(uvArr, 2));
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'leaves';
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap, alphaTest: 0.3 });
  depthMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aUvOff;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_ALPHAMAP\n vAlphaMapUv = uv * 0.5 + aUvOff;\n#endif');
  };
  mesh.customDepthMaterial = depthMat;
  // depth pre-pass: the crowns are many layers deep, so shade each pixel once instead of once per layer
  const preMat = new THREE.MeshBasicMaterial({ alphaMap, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, colorWrite: false });
  preMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aUvOff;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_ALPHAMAP\n vAlphaMapUv = uv * 0.5 + aUvOff;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', 'diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv, -1.0 ).g;');
  };
  const pre = new THREE.InstancedMesh(card, preMat, N); pre.instanceMatrix = mesh.instanceMatrix; pre.frustumCulled = false; pre.renderOrder = -5; pre.name = 'leafPre';

  // top-down sky visibility under the crowns
  const rect = G.uCanopyRect.value;
  G.uCanopy.value = canvasTex(320, 480, (ctx, w, h) => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    for (let pass = 0; pass < 2; pass++) for (const c of crowns) {
      const px = ((c.crownC.x - rect.x) / rect.z) * w, py = (1 - (c.crownC.z - rect.y) / rect.w) * h;
      const rr = (c.CR * 1.25 / rect.z) * w;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rr);
      g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(0.55, 'rgba(0,0,0,0.42)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }
  }, { srgb: false, mips: false });
  return { branchMesh, leafMesh: mesh, leafPre: pre, leafMat, count: N };
}

// Dry summer grass and weeds: crossed alpha cards along kerbs, pits, walls and across the yard.
export function buildGrass(spots) {
  const S = 512, C = 256;
  const col = document.createElement('canvas'); col.width = col.height = S; const cc = col.getContext('2d', { willReadFrequently: true });
  const alp = document.createElement('canvas'); alp.width = alp.height = S; const ac = alp.getContext('2d', { willReadFrequently: true });
  cc.fillStyle = 'rgb(150,140,84)'; cc.fillRect(0, 0, S, S); ac.fillStyle = '#000'; ac.fillRect(0, 0, S, S);
  const R = rng(91);
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell % 2) * C, oy = Math.floor(cell / 2) * C, n = cell === 3 ? 26 : 44;
    for (let k = 0; k < n; k++) {
      const bx = ox + C * (0.5 + R.range(-0.3, 0.3)), by = oy + C - 3, lean = R.range(-0.75, 0.75), len = C * R.range(0.35, 0.95) * (cell === 2 ? 0.6 : 1);
      const tx = bx + Math.sin(lean) * len, ty = by - Math.cos(lean) * len, cx = bx + Math.sin(lean * 0.4) * len * 0.55, cy = by - len * 0.6;
      const t = R(); const c = t < 0.55 ? [176 + R() * 30, 158 + R() * 26, 96 + R() * 20] : t < 0.85 ? [118 + R() * 24, 136 + R() * 24, 66] : [96, 112 + R() * 20, 52];
      for (const [ctx, style] of [[cc, `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`], [ac, '#fff']]) {
        ctx.save(); ctx.beginPath(); ctx.rect(ox + 2, oy + 2, C - 4, C - 4); ctx.clip();
        ctx.strokeStyle = style; ctx.lineWidth = R.range(2.2, 4.2); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
        if (cell === 1 && k % 5 === 0) { ctx.fillStyle = ctx === cc ? 'rgb(170,150,90)' : '#fff'; ctx.beginPath(); ctx.ellipse(tx, ty, 4, 11, lean, 0, 6.283); ctx.fill(); }
        ctx.restore();
      }
    }
  }
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const alphaMap = new THREE.CanvasTexture(alp);
  const a = new THREE.PlaneGeometry(1, 1); a.translate(0, 0.5, 0); const b = a.clone(); b.rotateY(Math.PI / 2);
  const pos = [], nor = [], uv = [], idx = [];
  for (const [g, o] of [[a, 0], [b, 4]]) { pos.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); for (let i = 0; i < 4; i++) nor.push(0, 1, 0); idx.push(...Array.from(g.index.array).map((i) => i + o)); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mat = patch(new THREE.MeshStandardMaterial({ map, alphaMap, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, alphaToCoverage: true }), { leaf: true, trans: 0xd8c860 });
  const N = spots.length, mesh = new THREE.InstancedMesh(geo, mat, N);
  const bent = new Float32Array(N * 3), off = new Float32Array(N * 2), m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), up = new V3(0, 1, 0);
  spots.forEach((s, i) => {
    q.setFromAxisAngle(up, R() * 6.283); m.compose(new V3(s[0], s[1], s[2]), q, new V3(s[3], s[4], s[3])); mesh.setMatrixAt(i, m);
    bent[i * 3 + 1] = 1; const cell = R.int(0, 3); off[i * 2] = (cell % 2) * 0.5; off[i * 2 + 1] = Math.floor(cell / 2) * 0.5;
    const v = R.range(0.75, 1.1); c.setRGB(v, v * R.range(0.95, 1.05), v * R.range(0.85, 1.0)); mesh.setColorAt(i, c);
  });
  geo.setAttribute('aBent', new THREE.InstancedBufferAttribute(bent, 3)); geo.setAttribute('aUvOff', new THREE.InstancedBufferAttribute(off, 2));
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false; mesh.name = 'grass';
  return mesh;
}
