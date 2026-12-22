// Service Worker: macht die App offline nutzbar.
// Erst im Netz nachsehen (damit Updates ankommen), sonst aus dem Zwischenspeicher.
const CACHE = 'kleiderschrank-v6';
const FILES = [
  './', 'index.html', 'styles.css?v=6', 'app.js?v=6', 'manifest.webmanifest', 'fonts/archivo.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'bg/tl.svg', 'bg/tr.svg', 'bg/bl.svg', 'bg/br.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.endsWith('-ki')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const path = new URL(req.url).pathname;
  // KI-Dateien ändern sich nie: einmal laden, dann immer aus dem Speicher
  if (path.includes('/bgr-data/') || path.includes('/vendor/')) {
    e.respondWith(
      caches.open('kleiderschrank-ki').then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      })))
    );
    return;
  }
  const cached = () => caches.match(req, { ignoreSearch: true });
  const net = fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy))); }
    return res;
  });
  // Bei schlechtem Netz nach 2,5 Sekunden den gespeicherten Stand zeigen
  const slow = new Promise((ok) => setTimeout(() => cached().then((r) => r && ok(r)), 2500));
  e.respondWith(
    Promise.race([net, slow]).catch(() => cached().then((r) => r || caches.match('index.html')))
  );
});
