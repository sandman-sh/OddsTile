import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { apiMiddleware } from './api.js';

const root = resolve('dist');
const api = apiMiddleware();
const port = Number(process.env.PORT || 4175);
const host = process.env.HOST || '127.0.0.1';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

async function serve(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { response.writeHead(400).end(); return; }
  const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!file.startsWith(root + sep) || !types[extname(file)]) { response.writeHead(404).end(); return; }
  const item = await stat(file).catch(() => null);
  if (!item?.isFile()) { response.writeHead(404).end(); return; }
  response.writeHead(200, {
    'Content-Type': types[extname(file)], 'Content-Length': item.size,
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).on('error', () => response.destroy()).pipe(response);
}

createServer((request, response) => api(request, response, () => serve(request, response)))
  .listen(port, host, () => console.log(`OddsTile listening on http://${host}:${port}/`));
