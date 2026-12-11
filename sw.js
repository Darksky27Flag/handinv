// HandInv offline cache. Bump VERSION whenever any file changes so phones pick up the update.
const VERSION = 'handinv-v0.4';
const FILES = [
  './', './index.html', './app.js', './worker.js', './manifest.webmanifest', './icon-180.png', './icon-512.png',
  './vendor/sqlite-wasm/index.mjs', './vendor/sqlite-wasm/sqlite3.wasm',
  './vendor/sqlite-wasm/sqlite3-opfs-async-proxy.js',
];

// Ask before updating (Dave, 2026-12-10): a new version downloads but WAITS.
// It takes over only when Dave taps "Update" in the app (or after the app is fully closed).
// This is a convenience, not a security control: the real protection is the repo checks before publishing.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)));
});

// The page asks for the version number (shown in the update banner) and says when Dave tapped "Update".
self.addEventListener('message', (e) => {
  const type = e.data && e.data.type;
  if (type === 'version' && e.ports[0]) e.ports[0].postMessage(VERSION);
  if (type === 'update') self.skipWaiting();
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
