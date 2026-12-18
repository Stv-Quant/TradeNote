// Service worker: la app funciona sin conexión; los datos de /api/ siempre intentan la red primero.
const CACHE = 'tradenote-v4';
const SHELL = ['./', 'index.html', 'css/styles.css', 'js/app.js', 'js/util.js', 'js/journal.js', 'js/calendar.js',
  'js/events-kb.js', 'js/macro.js', 'js/mt5.js', 'js/charts.js', 'js/vendor/qrcode.mjs', 'fonts/inter.woff2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith('/api/')) return; // la app maneja su propia caché de datos
  if (u.pathname.includes('/data/')) { // calendario y cotizaciones publicados: una sola copia sin el ?t=
    const key = u.origin + u.pathname;
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c2 = r.clone(); caches.open(CACHE).then(c => c.put(key, c2)); } return r; })
      .catch(() => caches.match(key)));
    return;
  }
  // red primero (para recibir actualizaciones), caché si no hay servidor
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
