// What is at the screen centre? Free camera at a spot, raycast, print the mesh / material / piece tag, and save a shot.
//   node tools/pick.mjs <out.jpg> x,y,z yawDeg,pitchDeg [px,py screen pixel of 1280x720, default centre] [base=http://localhost:8080]
import puppeteer from 'puppeteer-core';
const [out, at, dir, px = '640,360', base = 'http://localhost:8080'] = process.argv.slice(2);
const [sx, sy] = px.split(',').map(Number);
const [x, y, z] = at.split(',').map(Number), [yaw, pitch] = dir.split(',').map((v) => Number(v) * Math.PI / 180);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720', '--mute-audio'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 }); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${base}/index.html?auto=1&offline&nz=1&god=1&time=13&weather=clear&x=${x}&z=${z}`);
await p.waitForFunction('window.__game && window.__game.running', { timeout: 150000 });
await p.addStyleTag({ content: '#hud,#menu,#msgs,#log,#cross{display:none!important}' });
await p.evaluate((c) => { const g = window.__game, P = g.player; g.view.render = () => {}; window.__cam = c;
  P.update = function () { const c = window.__cam; this.pos.x = c.x; this.pos.z = c.z; this.pos.y = c.y - 1.66; g.camera.position.set(c.x, c.y, c.z); g.camera.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); g.time.hour = 13; }; }, { x, y, z, yaw, pitch });
await p.waitForFunction('window.__game.testReady()', { timeout: 60000 }).catch(() => {}); await new Promise((r) => setTimeout(r, 1500));
const hits = await p.evaluate(async (sx, sy) => {
  const g = window.__game, T = await import('three'), rc = new T.Raycaster(); rc.setFromCamera(new T.Vector2(sx / 640 - 1, 1 - sy / 360), g.camera);
  const tagOf = (h) => { const R = h.object.geometry?.userData?.runs, v = h.face?.a; if (!R || v === undefined) return null;
    let ti = null; for (let r = 0; r < R.length; r += 2) if (R[r] <= v) ti = R[r + 1]; else break;
    for (const t of g.world.city.tiles.values()) if ((t.kitObjects || []).includes(h.object)) return ti === null ? null : (t.tags || [])[ti] + ' (tile ' + t.tx + '_' + t.tz + ')';
    return 'run ' + ti; };
  const objs = []; g.scene.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o.visible) objs.push(o); });
  return rc.intersectObjects(objs, false).slice(0, 4).map((h) => { const m = Array.isArray(h.object.material) ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material;
    return { d: +h.distance.toFixed(2), name: h.object.name, parent: h.object.parent?.name, mat: m?.name, type: m?.type, color: m?.color?.getHexString?.(), map: m?.map?.name || m?.map?.image?.src?.split('/').pop() || !!m?.map, emissive: m?.emissive?.getHexString?.(), vcol: m?.vertexColors, pt: [h.point.x, h.point.y, h.point.z].map((v) => +v.toFixed(2)), ud: JSON.stringify(h.object.userData).slice(0, 160), inst: h.instanceId, tag: tagOf(h) }; });
}, sx, sy);
console.log(JSON.stringify(hits, null, 1)); await p.screenshot({ path: out, type: 'jpeg', quality: 85 }); await b.close();
