// FE-FND-26: service worker for the installable app shell.
// It caches only the app's own static files (the page, scripts, styles, icon, manifest). It never touches /api, /integration or any
// non-GET request, so no token, no personal data and no API answer is ever stored here. Offline reading of screens is done by offline.js
// (session-only), not by this worker.
const CACHE = "vbl-shell-v2";
const SHELL = [
  "/app",
  "/app/app.css",
  "/app/mau.css",
  "/app/mau-lab.css",
  "/app/mau.js",
  "/app/mau-logo.png",
  "/app/app.js",
  "/app/icon.svg",
  "/app/manifest.webmanifest",
];
const OWN = /^\/app(\/[a-z][a-z0-9-]*\.(js|css|svg|webmanifest|png|jpg|woff2))?$/;

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        Promise.all(
          SHELL.map((u) => c.add(new Request(u, { credentials: "omit" })).catch(() => null)),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
// Network first, so a new release is picked up at once; the cached copy is only the fallback when the network is gone.
self.addEventListener("fetch", (e) => {
  const req = e.request,
    url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !OWN.test(url.pathname))
    return; // everything else goes straight to the network
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches
            .open(CACHE)
            .then((c) => c.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then(
          (hit) =>
            hit ||
            new Response("The Lab is offline and this file was not saved.", {
              status: 503,
              headers: { "Content-Type": "text/plain" },
            }),
        ),
      ),
  );
});
