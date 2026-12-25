// H2O.local service worker.
//  - App shell (HTML, CSS, JS, icons, uPlot from the CDN): served from cache
//    instantly, refreshed in the background (stale-while-revalidate).
//  - Data (Supabase REST): always network first. The last good answer for each
//    request is kept and served only when the network fails, marked with an
//    x-h2o-cached-at header so the app can say "offline, showing saved data".
// Bump VERSION when the shell file list changes.

const VERSION = 'h2o-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const DATA_CACHE = 'h2o-data';
const UPLOT = 'https://cdn.jsdelivr.net/npm/uplot@1.6.31/dist/';
const FONTS = 'https://cdn.jsdelivr.net/npm/@fontsource'; // design fonts: cached when first used

const SHELL = [
  './',
  'index.html',
  'config.js',
  'manifest.webmanifest', 'manifest-a.webmanifest', 'manifest-b.webmanifest', 'manifest-c.webmanifest',
  'css/app.css', 'css/design-a.css', 'css/design-b.css', 'css/design-c.css',
  'js/app.js', 'js/api.js', 'js/store.js', 'js/derive.js', 'js/format.js',
  'js/ui.js', 'js/tank.js', 'js/install.js', 'js/design.js',
  'js/gauges/index.js', 'js/gauges/console.js', 'js/gauges/ocean.js', 'js/gauges/dial.js',
  'js/views/live.js', 'js/views/history.js', 'js/views/usage.js', 'js/views/fills.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...['a', 'b', 'c'].flatMap((d) => [`icons/${d}/icon.svg`, `icons/${d}/icon-192.png`, `icons/${d}/apple-touch-icon.png`]),
  `${UPLOT}uPlot.esm.js`,
  `${UPLOT}uPlot.min.css`,
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Cache what we can; one missing file must not break installation.
    await Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== SHELL_CACHE && key !== DATA_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.includes('/rest/v1/')) {
    event.respondWith(networkFirstData(req));
  } else if (url.origin === self.location.origin || req.url.startsWith(UPLOT) || req.url.startsWith(FONTS)) {
    event.respondWith(staleWhileRevalidate(event, req));
  }
});

async function networkFirstData(req) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set('x-h2o-saved-at', String(Date.now()));
      const body = await res.clone().arrayBuffer();
      await cache.put(req, new Response(body, { status: res.status, statusText: res.statusText, headers }));
      return res;
    }
    if (res.status >= 500) {
      const fallback = await fromCache(cache, req);
      if (fallback) return fallback;
    }
    return res;
  } catch (err) {
    const fallback = await fromCache(cache, req);
    if (fallback) return fallback;
    throw err;
  }
}

async function fromCache(cache, req) {
  const hit = await cache.match(req);
  if (!hit) return null;
  const headers = new Headers(hit.headers);
  headers.set('x-h2o-cached-at', hit.headers.get('x-h2o-saved-at') || '0');
  return new Response(await hit.arrayBuffer(), { status: 200, headers });
}

async function staleWhileRevalidate(event, req) {
  const cache = await caches.open(SHELL_CACHE);
  const isPage = req.mode === 'navigate';
  const hit = await cache.match(isPage ? './' : req, { ignoreSearch: isPage });
  const update = fetch(req)
    .then((res) => {
      if (res.ok && (res.type === 'basic' || res.type === 'cors')) cache.put(isPage ? './' : req, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(update);
    return hit;
  }
  const res = await update;
  return res || new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain' } });
}
