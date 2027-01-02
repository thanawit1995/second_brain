const CACHE_NAME = 'second-brain-v9.24.0';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=9.24.0',
  './js/core.js?v=9.24.0',
  './js/auth-edit.js?v=9.24.0',
  './js/views.js?v=9.24.0',
  './manifest.json',
  './assets/sky.webp',
  './assets/sky.jpg',
  './assets/avatar.webp',
  './assets/avatar.png',
  './assets/avatar-clinic.webp',
  './assets/avatar-system.webp',
  './assets/avatar-stock.webp',
  './assets/avatar-mail.webp',
  './assets/avatar-watchlist.webp',
  './assets/avatar-note.webp',
  './icon-192.png',
  './icon-512.png',
  './favicon.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).catch(() => {})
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

  // Never cache private JSON data in Service Worker Cache Storage
  if (url.pathname.endsWith('.json') && !url.pathname.endsWith('manifest.json')) return;

  // Navigation / HTML / CSS / JS: Network-First so split assets stay atomically synced
  const isCodeOrDoc = event.request.mode === 'navigate'
    || url.pathname.endsWith('/')
    || url.pathname.endsWith('.html')
    || url.pathname.endsWith('.css')
    || url.pathname.endsWith('.js');
  const hasShareParams = url.searchParams.has('share_title')
    || url.searchParams.has('share_text')
    || url.searchParams.has('share_url')
    || url.searchParams.has('quick_capture');
  if (isCodeOrDoc) {
    event.respondWith(
      fetch(event.request).then(res => {
        if (res && res.status === 200 && !hasShareParams) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone)).catch(() => {});
        }
        return res;
      }).catch(() =>
        caches.match(event.request).then(r => r || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined))
      )
    );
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
      });
    })
  );
});
