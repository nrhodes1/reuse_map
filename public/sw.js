/*
 * Offline support: the app shell and anything fetched from this site is
 * cached, so the Inventory opens on site without signal. Network first,
 * so a new deploy is picked up as soon as there's a connection.
 */
const CACHE = 'reuse-tool-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// the page sends the URLs it has already loaded (scripts, styles, fonts)
self.addEventListener('message', (e) => {
  if (e.data?.type === 'cache') e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.map((u) => c.add(u).catch(() => {})))));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((r) => r || caches.match('./'))),
  );
});
