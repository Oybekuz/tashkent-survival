// Two players in one world through the Go server: node tools/mptest.mjs <outdir> [base=http://localhost:8080]
// A and B log in, stand near each other; A opens a door and switches a light; B must see A, the open door and the light change.
import puppeteer from 'puppeteer-core';
const [out = '.', base = 'http://localhost:8080'] = process.argv.slice(2);
(await import('node:fs')).mkdirSync(out, { recursive: true });
const acct = async (name) => { for (const ep of ['register', 'login']) { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password: 'secret123' }) }); if (r.ok) return r.json(); } throw new Error('no account'); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1280,720'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function player(name, x, z, yaw) {
  const s = await acct(name); const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 720 });
  p.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  await p.goto(base + '/world.html'); await p.evaluate((s) => localStorage.setItem('tashkent.session', JSON.stringify(s)), s);
  await p.goto(`${base}/world.html?x=${x}&z=${z}&h=1.7&yaw=${yaw}&pitch=-5&rings=2`); await p.waitForFunction('window.__ready === true && window.__view.net && window.__view.net.ready', { timeout: 120000 });
  return p;
}
const A = await player('alice_t', 510, -1038.5, -60), B = await player('bob_t', 513.5, -1036.5, 120);
await wait(2500);
const seen = await B.evaluate(() => [...window.__view.net.others.values()].map((o) => ({ name: o.name, visible: o.g.visible, x: +o.g.position.x.toFixed(1), z: +o.g.position.z.toFixed(1) })));
console.log('B sees', JSON.stringify(seen));
// A uses the nearest door and the nearest switch
const act = await A.evaluate(() => {
  const v = window.__view, c = v.camera.position, parts = v.world.partsNear(c.x, c.z, 20);
  const door = parts.filter((o) => o.kind === 'door' && Math.abs(o.y - c.y) < 1.5).sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
  const sw = parts.filter((o) => o.kind === 'switch' && Math.abs(o.y - c.y) < 1.5).sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
  const res = {};
  for (const [o, kind] of [[door, 'door'], [sw, 'switch']]) { if (!o) continue; const ya = o.rec.yaw; v.st.x = o.x + Math.sin(ya) * 1.2; v.st.z = o.z + Math.cos(ya) * 1.2; v.st.yaw = Math.atan2(-(o.x - v.st.x), -(o.z - v.st.z)); v.st.pitch = 0; res[kind] = { id: o.rec.id, tile: o.t.tx + '_' + o.t.tz, before: kind === 'door' ? o.rec.open || 0 : o.rec.on }; }
  return res;
});
console.log('A acts on', JSON.stringify(act));
for (const kind of ['door', 'switch']) {
  if (!act[kind]) continue;
  await A.evaluate((kind, a) => { const v = window.__view; const o = v.world.partsNear(v.camera.position.x, v.camera.position.z, 20).find((p) => p.kind === kind && p.rec.id === a.id); window.__view_use_target = o; }, kind, act[kind]);
  await A.evaluate((kind, a) => { const v = window.__view; const t = v.world.tiles.get(a.tile); const rec = kind === 'door' ? t.parts.leaves.find((l) => l.id === a.id) : t.parts.switches.find((s) => s.id === a.id); const [bid, ...rest] = a.id.split(':');
    if (kind === 'door') v.net.set(a.tile, ['doors', a.id], 1.62); else v.net.set(a.tile, ['rooms', bid, rest.join(':')], !rec.on); }, kind, act[kind]);
}
await B.bringToFront(); await wait(3000);
const onB = await B.evaluate((act) => {
  const v = window.__view, r = {};
  if (act.door) { const t = v.world.tiles.get(act.door.tile); const l = t && t.parts.leaves.find((x) => x.id === act.door.id); r.door = l ? +(l.open || 0).toFixed(2) : 'not loaded'; r.doorState = v.world.tileState(act.door.tile).doors[act.door.id]; }
  if (act.switch) { const S = v.world.tileState(act.switch.tile); const [bid, ...rest] = act.switch.id.split(':'); r.switch = S.rooms[bid] ? S.rooms[bid][rest.join(':')] : undefined; }
  return r;
}, act);
console.log('B sees after A acted', JSON.stringify(onB));
await B.screenshot({ path: `${out}/mp_B.jpg`, type: 'jpeg', quality: 85 }); await A.screenshot({ path: `${out}/mp_A.jpg`, type: 'jpeg', quality: 85 });
const status = await (await fetch(base + '/api/status')).json(); console.log('server status', JSON.stringify(status));
await browser.close();
