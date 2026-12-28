// 画面の部品を端末に残し、圏外でも開けるようにする。しおりのデータは扱わない（store-github.js が端末に残す）
const CACHE = 'shiori-app-1';
const FILES = ['./', 'app.js', 'store.js', 'store-local.js', 'store-github.js', 'config.js', 'model.js', 'render.js',
  'shiori.css', 'app.css', 'icon.svg', 'icon-180.png', 'icon-512.png', 'manifest.webmanifest'];

self.addEventListener('install', (e) => e.waitUntil((async () => {
  await (await caches.open(CACHE)).addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('shiori-app-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// 通信できれば最新を、できなければ（4秒待っても来なければ）端末に残したものを使う
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  if (!FILES.some((f) => new URL(f, self.registration.scope).pathname === url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(async (r) => { if (r.ok) await cache.put(e.request, r.clone()); return r; });
    if (!kept) return fresh;
    fresh.catch(() => {});
    const slow = new Promise((ok) => setTimeout(() => ok(kept), 4000));
    return Promise.race([fresh.then((r) => (r.ok ? r : kept)).catch(() => kept), slow]);
  })());
});
