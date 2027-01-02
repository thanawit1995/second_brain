const CACHE_NAME = 'second-brain-v10.0.2';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css?v=10.0.1',
  './js/firebase-bundle.js?v=10.0.1',
  './js/core.js?v=10.0.1',
  './js/auth-edit.js?v=10.0.1',
  './js/views.js?v=10.0.1',
  './manifest.json'
];
const OPTIONAL_ASSETS = [
  './assets/sky.webp',
  './assets/avatar.webp',
  './assets/avatar-clinic.webp',
  './assets/avatar-system.webp',
  './assets/avatar-stock.webp',
  './assets/avatar-mail.webp',
  './assets/avatar-watchlist.webp',
  './assets/avatar-note.webp',
  './icon-192.png',
  './favicon-32x32.png',
  './favicon.ico',
  './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(OPTIONAL_ASSETS.map(u => cache.add(u)));
    })
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache private JSON data or Firebase config in Service Worker Cache Storage
  if (url.pathname.endsWith('.json') && !url.pathname.endsWith('manifest.json')) return;

  // Navigation / HTML / CSS / JS: Network-First with timeout so split assets stay atomically synced
  const isCodeOrDoc = event.request.mode === 'navigate'
    || url.pathname.endsWith('/')
    || url.pathname.endsWith('.html')
    || url.pathname.endsWith('.css')
    || url.pathname.endsWith('.js');
  if (isCodeOrDoc) {
    event.respondWith((async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
      try {
        const res = await fetch(event.request, ctrl ? { signal: ctrl.signal } : undefined);
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone)).catch(() => {});
          return res;
        }
        const cachedErr = await caches.match(event.request);
        if (cachedErr) return cachedErr;
        if (event.request.mode === 'navigate') {
          const navFallback = await caches.match('./index.html');
          if (navFallback) return navFallback;
        }
        return res || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      } catch (err) {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          const navFallback = await caches.match('./index.html');
          if (navFallback) return navFallback;
        }
        return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      } finally {
        if (timer) clearTimeout(timer);
      }
    })());
    return;
  }

  // Static media assets (assets/, icons, manifest): Cache-First
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(res => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone)).catch(() => {});
        }
        return res;
      }).catch(() => new Response('', { status: 503 }));
    })
  );
});
