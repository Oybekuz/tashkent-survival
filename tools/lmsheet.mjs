// Contact sheet of landmark sites from above (authoring aid).  node tools/lmsheet.mjs out.png key:height[:pitch:yaw:dist] ...
import puppeteer from 'puppeteer-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
const [out, ...specs] = process.argv.slice(2);
const meta = JSON.parse(fs.readFileSync('data/meta.json'));
const PORT = 8123;
const up = await new Promise((r) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
let srv = null;
if (!up) { srv = spawn('node', ['server.js', String(PORT)], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 500)); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=800,600', '--mute-audio'] });
const page = await browser.newPage();
await page.setViewport({ width: 800, height: 600 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
const mode = process.env.LM_GAME ? 'game' : 'dev';
await page.goto(`http://127.0.0.1:${PORT}/dev.html?x=0&z=0&y=300&pitch=-89&fog=0&time=${process.env.LM_TIME || 13}&rb=${process.env.LM_RB || 3}&lm=1`, { waitUntil: 'load' });
await page.waitForFunction('window.__dev && window.__dev.world.meta', { timeout: 60000 });
const tmp = [];
for (const spec of specs) {
  const [key, h = '300', pitch = '-89', yaw = '0', dist = '0'] = spec.split(':');
  const lm = meta.landmarks.find((l) => l.key === key);
  if (!lm) { console.log('unknown', key); continue; }
  const cx = lm.dome && key === 'chorsu' ? lm.dome[0] : lm.x, cz = lm.dome && key === 'chorsu' ? lm.dome[1] : lm.z;
  const ya = Number(yaw) * Math.PI / 180, d = Number(dist);
  await page.evaluate((x, z, y, p, yw) => { const s = window.__dev.st; s.x = x; s.z = z; s.y = y; s.pitch = p * Math.PI / 180; s.yaw = yw; }, cx + Math.sin(ya) * d, cz + Math.cos(ya) * d, Number(h), Number(pitch), ya);
  await new Promise((r) => setTimeout(r, 400));
  try { await page.waitForFunction('window.__dev.ready() && (!window.__dev.lmReady || window.__dev.lmReady())', { timeout: 40000, polling: 200 }); } catch (e) { console.log('timeout', key); }
  await new Promise((r) => setTimeout(r, 1100));
  const f = `${out}.${tmp.length}.png`;
  await page.screenshot({ path: f }); tmp.push([f, `${key} h=${h}`]);
}
await browser.close(); if (srv) srv.kill();
const py = `
import sys
from PIL import Image, ImageDraw
items = ${JSON.stringify(tmp)}
cols = ${process.env.LM_COLS || 3}
W, H = ${process.env.LM_W || 520}, ${process.env.LM_H || 390}
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cols * W, rows * H), (0, 0, 0))
for i, (f, label) in enumerate(items):
    im = Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS)
    d = ImageDraw.Draw(im); d.rectangle([0, 0, 190, 14], fill=(0, 0, 0)); d.text((3, 1), label, fill=(255, 255, 0))
    sheet.paste(im, ((i % cols) * W, (i // cols) * H))
sheet.save(${JSON.stringify(out)})
`;
execFileSync('tools/.venv/bin/python', ['-I', '-c', py]);
for (const [f] of tmp) fs.unlinkSync(f);
console.log('sheet', out, tmp.length, errs.slice(0, 5).join(' | '));
