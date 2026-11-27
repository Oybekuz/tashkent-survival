// Opens a page for a few seconds and prints its console output and errors (debugging aid).  node tools/wlog.mjs "<url path>" [seconds]
import puppeteer from 'puppeteer-core';
const [urlPath, secs = '12'] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=1600,900'] });
const page = await browser.newPage(); await page.setViewport({ width: 1600, height: 900 });
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver|favicon|CONTEXT_LOST|Context (Lost|Restored)/.test(t)) console.log(`[${m.type()}] ${t.slice(0, 600)}`); });
page.on('pageerror', (e) => console.log('[pageerror] ' + (e.stack || e.message).slice(0, 800)));
page.on('workercreated', (w) => { w.on('console', (m) => console.log('[worker] ' + m.text().slice(0, 600))); });
await page.goto(`http://127.0.0.1:8123/${urlPath.replace(/^\//, '')}`, { waitUntil: 'load', timeout: 60000 });
await new Promise((r) => setTimeout(r, Number(secs) * 1000));
console.log('stats', JSON.stringify(await page.evaluate(() => window.__stats || null)), 'ready', await page.evaluate(() => !!window.__ready));
await browser.close();
