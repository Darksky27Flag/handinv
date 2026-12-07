// HandInv offline cache. Bump VERSION whenever any file changes so phones pick up the update.
const VERSION = 'handinv-v0.1';
const FILES = [
  './', './index.html', './worker.js', './manifest.webmanifest', './icon-180.png', './icon-512.png',
  './vendor/sqlite-wasm/index.mjs', './vendor/sqlite-wasm/sqlite3.wasm',
  './vendor/sqlite-wasm/sqlite3-opfs-async-proxy.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Cache first (works offline); fall back to the network.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
