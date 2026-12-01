/* sw.js â€” offline support.
 *
 * Strategy
 *  - The app shell (HTML/CSS/JS/icons) is pre-cached on install, so the app opens with no internet.
 *  - Same-origin GET requests use "stale-while-revalidate": answer instantly from cache, refresh in
 *    the background. A new deployment is picked up the next time the app is opened.
 *  - Page navigations fall back to the cached index.html when offline.
 *  - Nothing cross-origin is cached or intercepted (speech recognition goes straight to the browser).
 *
 * To force a clean cache after a deployment, bump CACHE_VERSION.
 */
const CACHE_VERSION = 'v1.5.1';
const CACHE = `kirana-${CACHE_VERSION}`;

const SHELL = [
  './',
  'index.html',
  'manifest.json',
  'css/base.css',
  'css/layout.css',
  'css/components.css',
  'css/responsive.css',
  'js/app.js',
  'js/utils.js',
  'js/storage.js',
  'js/products.js',
  'js/pricing.js',
  'js/calculator.js',
  'js/billing.js',
  'js/backup.js',
  'js/restock.js',
  'js/notes.js',
  'js/icons.js',
  'js/ui.js',
  'js/views/products-view.js',
  'js/views/calculator-view.js',
  'js/views/bill-view.js',
  'js/views/restock-view.js',
  'js/views/notes-view.js',
  'js/views/settings-view.js',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))   // bypass the HTTP cache
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kirana-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // never touch other origins

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('index.html', copy)); return res; })
        .catch(() => caches.match('index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
