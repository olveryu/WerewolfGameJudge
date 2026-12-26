#!/usr/bin/env node
/**
 * Second-origin static server for the web bundle's assets (Sentry 7B/7Y/7E follow-up, D-4).
 *
 * Production serves index.html from werewolfgamer.com and every hashed asset from the
 * npmmirror CDN (`WEB_ASSET_BASE`, ci-tests.yml build-web), so the page and its assets are
 * cross-origin. The e2e servers are same-origin, which hid the tainted-canvas class of bug.
 * The visual gate builds with `WEB_ASSET_BASE=http://127.0.0.1:<port>/` and this server
 * answers on that port with the CORS and caching response headers npmmirror sends (checked with
 * curl): `Access-Control-Allow-Origin` echoes the request Origin,
 * `Access-Control-Allow-Credentials: true`, no `Vary: Origin`, and a cacheable response
 * (`Cache-Control: max-age=86400`, `Last-Modified`, `ETag`). The browser therefore reuses one
 * cached copy across load modes, so a no-cors load followed by a CORS load of the same URL fails
 * here as it does in production.
 *
 * Usage: node scripts/e2e-asset-origin.mjs <dist directory> <port>
 */
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const [root, portText] = process.argv.slice(2);
if (root === undefined || portText === undefined) {
  throw new Error('[e2e-asset-origin] usage: e2e-asset-origin.mjs <dist directory> <port>');
}
const ROOT = path.resolve(root);
const PORT = Number(portText);
if (!Number.isSafeInteger(PORT) || PORT <= 0) {
  throw new Error(`[e2e-asset-origin] port must be a positive integer, got ${portText}`);
}

const CONTENT_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json'],
  ['.m4a', 'audio/mp4'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.mp3', 'audio/mpeg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.wasm', 'application/wasm'],
  ['.webmanifest', 'application/manifest+json'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2'],
]);

function corsHeaders(origin) {
  return origin === undefined
    ? {}
    : { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' };
}

createServer((request, response) => {
  const origin = request.headers.origin;
  const { pathname } = new URL(request.url ?? '/', 'http://asset-origin.invalid');
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    console.error(`[e2e-asset-origin] 400 malformed path ${pathname}`);
    response.writeHead(400, corsHeaders(origin)).end();
    return;
  }
  const file = path.join(ROOT, decoded);
  if (!file.startsWith(`${ROOT}${path.sep}`)) {
    response.writeHead(403, corsHeaders(origin)).end();
    return;
  }
  let stat;
  try {
    stat = statSync(file);
    if (!stat.isFile()) throw new Error('not a file');
  } catch {
    // A missing asset is a real failure of the build under test: answer 404 and log it.
    console.error(`[e2e-asset-origin] 404 ${pathname}`);
    response.writeHead(404, corsHeaders(origin)).end();
    return;
  }
  response.writeHead(200, {
    ...corsHeaders(origin),
    'Content-Type': CONTENT_TYPES.get(path.extname(file)) ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'max-age=86400',
    'Last-Modified': stat.mtime.toUTCString(),
    ETag: `"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`,
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file).pipe(response);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`[e2e-asset-origin] serving ${ROOT} on http://127.0.0.1:${PORT}`);
});
