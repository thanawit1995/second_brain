import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

const ALLOWED_ROOT_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/styles.css', 'styles.css'],
  ['/sw.js', 'sw.js'],
  ['/manifest.json', 'manifest.json'],
  ['/robots.txt', 'robots.txt'],
  ['/firebase-applet-config.json', 'firebase-applet-config.json'],
  ['/favicon.ico', 'favicon.ico'],
  ['/favicon.png', 'favicon.png'],
  ['/favicon-32x32.png', 'favicon-32x32.png'],
  ['/apple-touch-icon.png', 'apple-touch-icon.png'],
  ['/apple-touch-icon-precomposed.png', 'apple-touch-icon-precomposed.png'],
  ['/icon-192.png', 'icon-192.png'],
  ['/icon-512.png', 'icon-512.png']
]);

const ALLOWED_JS_FILES = new Set([
  'core.js',
  'auth-edit.js',
  'views.js',
  'firebase-bundle.js'
]);

const ALLOWED_ASSET_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.svg', '.ico']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const NO_STORE_FILES = new Set([
  'index.html',
  'sw.js',
  'firebase-applet-config.json',
  'manifest.json'
]);

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https://*.googleusercontent.com",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseapp.com https://*.firebaseio.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://apis.google.com https://accounts.google.com",
  "frame-src https://*.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

export function resolveSafeFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname || '/');
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) {
    return null;
  }
  if (decoded === '/healthz') {
    return { healthz: true };
  }
  if (ALLOWED_ROOT_FILES.has(decoded)) {
    const rel = ALLOWED_ROOT_FILES.get(decoded);
    return { rel, abs: path.join(__dirname, rel) };
  }
  if (decoded.startsWith('/js/')) {
    const base = decoded.slice(4);
    if (!ALLOWED_JS_FILES.has(base)) return null;
    const rel = path.join('js', base);
    return { rel, abs: path.join(__dirname, rel) };
  }
  if (decoded.startsWith('/assets/')) {
    const base = decoded.slice(8);
    if (!base || base.includes('/') || !/^[A-Za-z0-9._-]+$/.test(base)) return null;
    const ext = path.extname(base).toLowerCase();
    if (!ALLOWED_ASSET_EXTS.has(ext)) return null;
    const rel = path.join('assets', base);
    return { rel, abs: path.join(__dirname, rel) };
  }
  return null;
}

function setSecurityHeaders(res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', CSP_HEADER);
}

export function createServer() {
  return http.createServer((req, res) => {
    setSecurityHeaders(res);

    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://localhost');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const resolved = resolveSafeFile(urlObj.pathname);
    if (!resolved) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    if (resolved.healthz) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(method === 'HEAD' ? undefined : JSON.stringify({ ok: true }));
      return;
    }

    const rootDir = path.resolve(__dirname);
    const targetAbs = path.resolve(resolved.abs);
    if (!targetAbs.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(targetAbs, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(targetAbs).toLowerCase();
      const base = path.basename(targetAbs);
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const cacheControl = NO_STORE_FILES.has(base)
        ? 'no-store, no-cache, must-revalidate'
        : (resolved.rel.startsWith('assets' + path.sep) ? 'private, max-age=86400' : 'private, max-age=3600');

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Cache-Control': cacheControl
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(targetAbs);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Second Brain PWA listening on http://${HOST}:${PORT}`);
  });
}
