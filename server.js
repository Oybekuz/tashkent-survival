// Minimal static file server for the game (no dependencies).  Usage: node server.js [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');   // the browser gets public/ only
const port = Number(process.argv[2] || process.env.PORT || 8080);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.hdr': 'application/octet-stream', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.md': 'text/plain; charset=utf-8' };

http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
    const ext = path.extname(file);
    const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': p.startsWith('/vendor/') || p.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache' };
    if ((ext === '.json' || ext === '.js') && buf.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      zlib.gzip(buf, { level: 4 }, (e, gz) => { if (e) { res.writeHead(200, head); res.end(buf); return; } head['Content-Encoding'] = 'gzip'; res.writeHead(200, head); res.end(gz); });
    } else { res.writeHead(200, head); res.end(buf); }
  });
}).listen(port, () => console.log(`Tashkent survival game running at http://localhost:${port}/`));
