'use strict';
// Network first, the saved copy when there is no signal. Bump VERSION when any file changes.
const VERSION = 'v2';
const CACHE = 'chase-trails-' + VERSION;
const FILES = ['./', 'index.html', 'app.js', 'style.css', 'data.js', 'icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('chase-trails-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(req, { ignoreSearch: true });
    try {
      // one bar of signal can hang for a long time: with a saved copy, wait four seconds at most
      const res = await fetch(req, saved ? { signal: AbortSignal.timeout(4000) } : {});
      if (res.ok) {
        e.waitUntil(cache.put(req, res.clone()));
        return res;
      }
      return saved || res;
    } catch (err) {
      if (saved) return saved;
      throw err;
    }
  })());
});
