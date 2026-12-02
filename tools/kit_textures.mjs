// Writes the kit's painted textures (curtains, signs, tile patterns, leaf cards ...) to kit/tex/<name>.png so that
// the exported glTF files are complete outside the game.   node tools/kit_textures.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'public/src/w/kitcanvas.js'), 'utf8').replace(/export const /g, 'const ');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
const res = await page.evaluate(`(() => { ${src}; const o = {}; for (const k in CANVAS) o[k] = CANVAS[k]().toDataURL('image/png'); return o; })()`);
fs.mkdirSync(path.join(root, 'kit/tex'), { recursive: true });
for (const [k, url] of Object.entries(res)) { fs.writeFileSync(path.join(root, 'kit/tex', k + '.png'), Buffer.from(url.split(',')[1], 'base64')); console.log('kit/tex/' + k + '.png'); }
await browser.close();
