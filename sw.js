// Сеть важнее кэша: офлайн открывается последнее, что видели. Шрифты и рельеф берутся из кэша сразу.
const V = 'kg-1', KEEP = /\.(woff2|webp)$/;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('kg-') && n !== V).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.origin + u.pathname, put = (x) => { if (x.ok) { const c = x.clone(); e.waitUntil(caches.open(V).then((s) => s.put(key, c))); } return x; };
  if (KEEP.test(u.pathname)) return e.respondWith(caches.match(key).then((h) => h || fetch(r).then(put)));
  e.respondWith(fetch(r.mode === 'navigate' ? r : new Request(r, { cache: 'no-cache' })).then(put).catch(() => caches.match(key).then((h) => h || Response.error())));
});
