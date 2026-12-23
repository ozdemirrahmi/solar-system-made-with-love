// Network first, cache as offline fallback: a cache-first worker kept
// returning visitors on an old version forever (old index.html, old code).
const CACHE = 'love-globe-v5';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([
    './',
    './index.html',
    './fonts/fonts.css',
    './data/world.json',
    './data/love.json',
    './data/anchors.json',
    './data/flags.json',
    './data/flags.webp',
    './data/provinces-tr.json'
  ])));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
    .then(() => clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // The user's notes are never kept in the cache.
  if (url.pathname.includes('/api/')) return;
  event.respondWith(
    fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request))
  );
});
