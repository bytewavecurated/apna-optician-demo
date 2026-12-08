#!/usr/bin/env node
/**
 * stage_serve.mjs — the local staging edge, no Docker required.
 *
 * Mirrors what the client container's nginx does (serve the built SPA on :80,
 * reverse-proxy /api and /uploads to the API) so a machine without Docker can
 * still bring up the FULL same-origin stack for exactly the checks that matter
 * locally: boot posture, admin login, content flows, header behavior. Same
 * public exposure as `docker compose up` on loopback: none beyond localhost.
 *
 *   node scripts/stage_serve.mjs                  # 18080 → build + 127.0.0.1:5000
 *   PORT=18080 API=http://127.0.0.1:5000 ...      # overridable
 *
 * Deliberately minimal: static file server with SPA fallback + a streaming
 * proxy for /api and /uploads paths (bodies pass through untouched — banner
 * multipart must survive it, which is the point of testing through this edge).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const BUILD = path.resolve(HERE, '..', 'client', 'build');
const API = process.env.API_ORIGIN || 'http://127.0.0.1:5000';
const PORT = Number(process.env.PORT || 18080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
};

const proxy = (req, res) => {
  const upstream = new URL(API + req.url);
  const headers = { ...req.headers, host: upstream.host };
  const up = http.request(
    {
      method: req.method,
      hostname: upstream.hostname,
      port: upstream.port,
      path: upstream.pathname + upstream.search,
      headers,
    },
    (ur) => {
      res.writeHead(ur.statusCode ?? 502, ur.headers);
      ur.pipe(res);
    }
  );
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ success: false, message: 'staging mirror: API unreachable' }));
  });
  req.pipe(up);
};

http
  .createServer((req, res) => {
    /* staging never belongs in search engines — every response, API-proxied
       or statically served, carries the noindex marker */
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    if (req.url.startsWith('/api/') || req.url.startsWith('/uploads/') || req.url.startsWith('/socket.io/'))
      return proxy(req, res);
    const rel = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(BUILD, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(BUILD)) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(BUILD, 'index.html'); // SPA fallback
    if (!fs.existsSync(file)) {
      res.writeHead(404).end('build/ missing — run npm run build in client/ first');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, '127.0.0.1', () => console.log(`stage_serve: http://127.0.0.1:${PORT} -> ${API}`));
