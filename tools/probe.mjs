import puppeteer from 'puppeteer-core';
const url = process.argv[2], expr = process.argv[3];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--window-size=800,450'] });
const p = await b.newPage(); p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
await p.goto('http://localhost:8123/' + url); await p.waitForFunction('window.__ready === true', { timeout: 120000 }).catch(() => console.log('not ready'));
console.log(await p.evaluate(expr)); await b.close();
