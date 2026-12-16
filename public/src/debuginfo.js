// "Copy debug info": everything needed to find a problem the player sees, as plain text on the clipboard: where they stand,
// what they look at, the screen and graphics, time and weather, the last script errors, and a link that opens the same view.
// Pause menu button, or F8 anywhere in the game (copies without pausing, so the view stays as it is).
import * as THREE from 'three';

const errors = [];                                     // the last script errors on this page (oldest dropped)
const keep = (s) => { errors.push(new Date().toISOString().slice(11, 19) + ' ' + String(s).slice(0, 300)); if (errors.length > 8) errors.shift(); };
addEventListener('error', (e) => keep(e.message + (e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '')));
addEventListener('unhandledrejection', (e) => keep('promise: ' + ((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));

// frame times of the last 5 s (fps and the worst frame), measured here so the game loop does not need to keep them
const frames = []; let lastF = 0;
const tick = (t) => { if (lastF) { frames.push([t, t - lastF]); while (frames.length && frames[0][0] < t - 5000) frames.shift(); } lastF = t; requestAnimationFrame(tick); };
requestAnimationFrame(tick);
const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res()));

const f1 = (v) => (v == null || !isFinite(v) ? '-' : (+v).toFixed(1)), f2 = (v) => (v == null || !isFinite(v) ? '-' : (+v).toFixed(2));
const deg = (r) => ((r * 180 / Math.PI) % 360 + 360) % 360;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// first surface under the crosshair (meshes of the city near the viewer; instanced objects only near, they are many)
function lookAt(g) {
  const cam = g.camera, rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(0, 0), cam); rc.far = 250;
  const objs = []; g.scene.traverseVisible((o) => { if ((o.isMesh || o.isInstancedMesh) && !o.isSkinnedMesh && o.geometry && o.frustumCulled !== false && !(o.material && o.material.userData && o.material.userData.foliage)) objs.push(o); });
  let hit = null;
  try { hit = rc.intersectObjects(objs, false).find((h) => h.distance > 0.15) || null; } catch { hit = null; }
  if (!hit) return null;
  const m = Array.isArray(hit.object.material) ? hit.object.material[hit.face ? hit.face.materialIndex : 0] : hit.object.material;
  return { p: hit.point, d: hit.distance, what: [hit.object.name, m && m.name].filter(Boolean).join(' / ') || hit.object.type };
}

function gpuName(r) {
  try { const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch { return '?'; }
}

export async function debugInfo(g) {
  const P = g.player, cam = g.camera, W = g.world, r = g.renderer, L = [];
  // draw calls of one whole frame (the post stack renders several passes; three counts only the last unless told not to reset)
  const ar = r.info.autoReset; r.info.autoReset = false; await nextFrame(); r.info.reset(); await nextFrame();
  const inf = { ...r.info.render }; r.info.autoReset = ar;
  const ft = frames.map((f) => f[1]), fps = ft.length ? 1000 * ft.length / ft.reduce((a, b) => a + b, 0) : 0, worst = ft.length ? Math.max(...ft) : 0, slow = ft.filter((d) => d > 50).length;
  const pos = P.pos;
  const dir = cam.getWorldDirection(new THREE.Vector3());
  const bearing = deg(Math.atan2(dir.x, -dir.z));                            // compass: x = east, z = south
  const vYaw = deg(Math.atan2(-dir.x, -dir.z)), vPitch = Math.asin(Math.max(-1, Math.min(1, dir.y))) * 180 / Math.PI;   // world.html convention
  L.push('Tashkent debug info  ' + new Date().toISOString());
  L.push(`position   x ${f2(pos.x)}  y ${f2(pos.y)}  z ${f2(pos.z)}   (tile ${Math.floor(pos.x / 256)}_${Math.floor(pos.z / 256)})`);
  L.push(`camera     x ${f2(cam.position.x)}  y ${f2(cam.position.y)}  z ${f2(cam.position.z)}   looking ${bearing.toFixed(0)}° ${COMPASS[Math.round(bearing / 45) % 8]}, pitch ${f1(vPitch)}°`);
  const t0 = performance.now(), la = lookAt(g), lms = performance.now() - t0;
  L.push(la ? `looking at x ${f2(la.p.x)}  y ${f2(la.p.y)}  z ${f2(la.p.z)}   ${f1(la.d)} m away   ${la.what}` : 'looking at  nothing within 250 m (sky)');
  try {                                                // the interactive thing under the crosshair (door, window, furniture, switch)
    const W0 = g.world; if (W0.pick) { const d = cam.getWorldDirection(new THREE.Vector3()), t = W0.pick(cam.position, d, 4);
      if (t) L.push(`target     ${t.type} ${t.o && (t.o.id || t.o.t || '')} ${t.o && t.o.t && t.o.id ? '(' + t.o.t + ')' : ''} ${f1(t.dist)} m${t.o && t.o.locked ? ', locked' : ''}${t.o && t.o.broken ? ', broken' : ''}`.replace(/\s+/g, ' ')); }
  } catch { /* no target */ }
  if (g.promptHtml) L.push('prompt     ' + String(g.promptHtml).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  try {
    const parts = [];
    if (W.city && W.city.districtAt) { const di = W.city.districtAt(pos.x, pos.z), names = W.meta && W.meta.districts; parts.push('district ' + (names && names[di] ? names[di] : di)); }
    if (W.streetAt) { const s = W.streetAt(pos.x, pos.z); if (s) parts.push('street ' + s); }
    if (P.indoor) parts.push('inside building ' + (P.indoor.id || P.indoor.bid || (typeof P.indoor === 'string' ? P.indoor : 'yes')));
    if (W.lastGround != null) parts.push(`ground ${f2(W.lastGround)} (${f1(pos.y - W.lastGround)} m ${pos.y < W.lastGround ? 'below' : 'above'})`);
    if (P.vehicle) parts.push('in a car');
    if (parts.length) L.push('place      ' + parts.join(', '));
  } catch (e) { L.push('place      ? ' + e.message); }
  const C = g.sky && g.sky.env && g.sky.env.C;
  L.push(`time       day ${g.time.day}, ${String(Math.floor(g.time.hour)).padStart(2, '0')}:${String(Math.floor(g.time.hour % 1 * 60)).padStart(2, '0')}, weather ${g.sky.weather || '-'}${g.powerOn ? ', power ' + (g.powerOn(pos.x, pos.z) ? 'on' : 'off') : ''}${C ? `, exposure ${f2(C.exposure)}` : ''}`);
  L.push(`player     hp ${Math.round(P.hp)}, light ${P.light || 'none'}${P.dead ? ', dead' : ''}${P.crouch ? ', crouching' : ''}`);
  L.push(`screen     ${innerWidth} x ${innerHeight} css px, pixel ratio ${devicePixelRatio} (render ${r.getPixelRatio()}), canvas ${r.domElement.width} x ${r.domElement.height}${document.fullscreenElement ? ', fullscreen' : ''}`);
  L.push(`graphics   ${fps.toFixed(0)} fps (last 5 s, worst frame ${worst.toFixed(0)} ms, ${slow} over 50 ms), preset ${r.gfxName || (typeof r.gfx === 'string' ? r.gfx : '-')}, ${inf.calls} draw calls per frame, ${(inf.triangles / 1e6).toFixed(2)} M triangles, ${r.info.programs ? r.info.programs.length : '?'} shaders, ${W.nearTiles ? W.nearTiles.length : '?'} tiles near`);
  L.push(`gpu        ${gpuName(r)}`);
  if (performance.memory) L.push(`memory     ${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)} MB script heap`);
  L.push(`browser    ${navigator.userAgent}`);
  L.push(`server     ${location.host}${g.mp ? ', online as ' + g.mp.name + ', ' + (g.mp.net && g.mp.net.others ? g.mp.net.others.size : '?') + ' other players near' : ''}`);
  L.push(`view link  ${location.origin}/world.html?x=${f2(cam.position.x)}&z=${f2(cam.position.z)}&y=${f2(cam.position.y)}&yaw=${f1(vYaw)}&pitch=${f1(vPitch)}&time=${f2(g.time.hour)}`);
  if (errors.length) { L.push('errors (latest last):'); for (const e of errors) L.push('  ' + e); } else L.push('errors     none');
  L.push(`(look-at search ${lms.toFixed(0)} ms)`);
  return L.join('\n');
}

// clipboard: the async API needs a secure page (localhost or https); over plain http on a LAN address fall back to a
// hidden text field and the old copy command
export async function copyText(text) {
  try { if (navigator.clipboard && isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch { /* fall through */ }
  const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } ta.remove(); return ok;
}
