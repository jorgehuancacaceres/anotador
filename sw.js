/* Anotador — funciona sin conexión: guarda la app en caché y la actualiza cuando hay red. */
const CACHE = 'anotador-v26';
const FILES = ['./', './index.html', './app.css', './manifest.webmanifest',
  './lib/pdf.min.js', './lib/pdf.worker.min.js', './lib/pdf-lib.min.js',
  './js/config.js', './js/store.js', './js/auth.js', './js/sync.js', './js/templates.js', './js/ink.js', './js/export.js', './js/editor.js', './js/app.js',
  './fonts/sn-sans.woff2', './icons/sn-icon-128.png', './icons/sn-icon-192.png', './icons/sn-icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
});
