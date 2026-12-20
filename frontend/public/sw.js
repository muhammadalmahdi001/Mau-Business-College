// LMS026 / A30 MOB013 — PWA service worker. Runtime caching of the static app shell only (no hashed-filename precache
// list is available). API data is NOT cached here (see sw-rules.js): offline lessons are stored per-device in
// IndexedDB by lib/offline-sync.ts and cleared at sign-out. Offline navigation falls back to the cached shell.
importScripts("/sw-rules.js");
const CACHE_NAME = "measur-shell-v5";
const SHELL = "/index.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((c) => c.add(new Request("/", { cache: "reload" })))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      ),
  );
  self.clients.claim();
});

// Sent by the page at sign-out so nothing from the previous person stays in the cache.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_CACHES")
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/")) {
    if (SwRules.shouldCacheApi()) return;
    // Network only; offline gives a readable JSON error instead of a broken request.
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(
            JSON.stringify({ message: "You're offline. Downloaded lessons are still available." }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    return;
  }

  if (SwRules.isNavigation(req.mode, req.destination)) {
    // Network first, but never wait more than 3 s for a slow or sleeping server when a cached shell exists.
    event.respondWith(
      caches.match("/").then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put("/", copy));
            }
            return res;
          })
          .catch(() => cached || caches.match(SHELL) || Response.error());
        if (!cached) return network;
        const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 3000));
        return Promise.race([network, timeout]);
      }),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (SwRules.shouldCacheStatic(req.destination, res.status, res.type)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
