// Cost of each graphics preset (public/src/settings.js): the game page offline (rendering only) at public places, one fresh
// page per preset and place. Per preset: page errors, synced frame time (the whole frame drawn and waited for: median and
// 90th percentile of 40 frames), draw calls and triangles per frame (all passes: shadows, sky occlusion, post), and a jpg.
//   node tools/gfxbench.mjs [outdir=data/test/gfxbench] [presets=low,medium,high,ultra] [places=street,blocks]
//   PORT=8123 (a static server: node server.js 8123, or a game server); RINGS=2 caps the view distance as a default server does
//   SOFT=1 draws on the CPU (SwiftShader): a stand-in for a weak laptop chip (much slower than any real one: compare presets)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [out = 'data/test/gfxbench', presets = 'low,medium,high,ultra', places = 'street,blocks'] = process.argv.slice(2);
const base = 'http://localhost:' + (process.env.PORT || 8123), CAP = Number(process.env.RINGS || 2);
const RINGS = { verylow: 1, low: 1, medium: 2, high: 2, ultra: 3 };
// public places only: Broadway (Sayilgoh street, the centre) and the Chilonzor spawn point (Soviet-era apartment blocks)
const PLACES = { street: { x: -351, z: -116, yaw: 45 }, blocks: { x: -6422.6, z: 4074.2, yaw: 30 } };
fs.mkdirSync(out, { recursive: true });
const rows = [];
for (const place of places.split(',')) for (const preset of presets.split(',')) {
  const P = PLACES[place], rings = Math.min(CAP, RINGS[preset] || 2);
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: process.env.SOFT ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900', '--mute-audio'] });
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.goto(`${base}/index.html?offline&auto=1&x=${P.x}&z=${P.z}&yaw=${P.yaw}&pitch=-2&time=12&gfx=${preset}&rings=${rings}&rb=${rings + 3}`, { waitUntil: 'load' });
  let ok = true;
  try { await p.waitForFunction('window.__game && window.__game.running && window.__game.testReady() && !window.__game.world.city.pending', { timeout: 180000, polling: 500 }); } catch (e) { ok = false; errs.push('not ready'); }
  await new Promise((r) => setTimeout(r, 4000));
  const m = ok ? await p.evaluate(() => {
    const g = window.__game, r = g.renderer, gl = r.getContext(), px = new Uint8Array(4), ts = []; let calls = 0, tris = 0;
    r.info.autoReset = false;
    for (let i = 0; i < 60; i++) {
      r.info.reset(); const t0 = performance.now();
      r.autoClear = true; g.world.render(g.scene, g.camera, g.clock); r.autoClear = false; g.view.render(r); r.autoClear = true;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);             // waits until the GPU has drawn the frame
      if (i >= 20) { ts.push(performance.now() - t0); calls += r.info.render.calls; tris += r.info.render.triangles; }
    }
    r.info.autoReset = true; ts.sort((a, b) => a - b);
    return { ms: +ts[ts.length >> 1].toFixed(2), p90: +ts[Math.floor(ts.length * 0.9)].toFixed(2), calls: Math.round(calls / ts.length), mtris: +(tris / ts.length / 1e6).toFixed(2), tiles: g.world.city.tiles.size, w: r.domElement.width, h: r.domElement.height, post: [g.world.post.W, g.world.post.H] };
  }) : {};
  await p.screenshot({ path: `${out}/${place}_${preset}.jpg`, type: 'jpeg', quality: 80 });
  const row = { place, preset, rings, ...m, errors: errs.length ? errs.slice(0, 3) : 0 }; rows.push(row); console.log(JSON.stringify(row));
  await b.close();
}
fs.writeFileSync(`${out}/results.json`, JSON.stringify(rows, null, 1));
