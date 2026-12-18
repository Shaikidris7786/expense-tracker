// RULE: bump CACHE (e.g. expenses-v3 -> expenses-v4) whenever ANY app file changes,
// otherwise installed copies keep serving the old cached files.
// Keep ASSETS in sync with the repo (tests/unit/sw-assets.test.js checks it).
const CACHE = 'expenses-v9';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
  './src/csv.js',
  './src/dates.js',
  './src/importer.js',
  './src/money.js',
  './src/store.js',
  './src/recurring.js',
  './src/summary.js',
  './src/ui/app.js',
  './src/ui/cards.js',
  './src/ui/day.js',
  './src/ui/entry-form.js',
  './src/ui/entry-row.js',
  './src/ui/html.js',
  './src/ui/jump.js',
  './src/ui/khairat.js',
  './src/ui/month.js',
  './src/ui/settings.js',
  './src/ui/toast.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    }),
  );
});
