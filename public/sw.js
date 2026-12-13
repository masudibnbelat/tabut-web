/* Tabut Web service worker (v1.4.48) — deliberately conservative.
   It exists so Chrome/Edge can install Tabut as an app and so a
   dropped connection shows a friendly offline page. It NEVER
   caches API, auth or WebSocket traffic: only same-origin GET
   requests are handled, navigations are network-first, and only
   immutable static assets (/_next/static/, icons) are cache-first. */
const CACHE = "tabut-web-v1.4.48";
const PRECACHE = ["/offline.html", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Cross-origin (the Tabut API server) is never touched.
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Network-first: a fresh page always wins; the offline page
    // only appears when the network is really gone.
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }

  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest";
  if (!isStatic) return; // everything else: plain network

  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    }),
  );
});
