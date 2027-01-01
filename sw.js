const CACHE_NAME = 'second-brain-v9.21.0';
const ASSETS = [
  './',
  './index.html',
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
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).catch(() => {})
  );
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

  // Navigation / HTML: Network-First with fallback to cached index.html
  if (event.request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(event.request).then(res => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone)).catch(() => {});
        }
        return res;
      }).catch(() =>
        caches.match(event.request).then(r => r || caches.match('./index.html'))
      )
    );
    return;
  }

  // Static assets (assets/, icons, manifest): Cache-First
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
