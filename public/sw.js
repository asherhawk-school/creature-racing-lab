// Keeps a copy of the game, so the website also opens without internet.
// The game is one file. Online, players always get the newest version.
const CACHE = 'creature-racing-lab';
const GAME = new URL('./', self.location).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(GAME, { cache: 'reload' }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = event.request.url.split(/[?#]/)[0];
  if (event.request.method !== 'GET' || (url !== GAME && url !== `${GAME}index.html`)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(event.request);
      if (fresh.ok) event.waitUntil(cache.put(GAME, fresh.clone()));
      return fresh;
    } catch (error) {
      const kept = await cache.match(GAME);
      if (kept) return kept;
      throw error;
    }
  })());
});
