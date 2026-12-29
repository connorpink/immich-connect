/** Serves the built demo the way GitHub Pages does: `pnpm demo:serve`. For this computer only. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const BASE = '/immich-connect';
const port = Number(process.env.PORT ?? 13300);
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
};

createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url!, 'http://localhost').pathname));
  const inside = path.startsWith(`${BASE}/`) ? path.slice(BASE.length) : '/missing';
  const file = join('demo-build', inside.endsWith('/') ? `${inside}index.html` : inside);
  const found = await readFile(file).catch(() => null);
  response.writeHead(found ? 200 : 404, {
    'content-type': found ? (types[extname(file)] ?? 'application/octet-stream') : types['.html'],
  });
  response.end(found ?? (await readFile('demo-build/404.html')));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}${BASE}/`));
