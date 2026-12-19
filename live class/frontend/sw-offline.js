// B7-100 service-worker part: cache the app files by manifest version; never cache /api/.
const PREFIX = 'lc-shell-';
self.addEventListener('install', e =>
  e.waitUntil(
    (async () => {
      const m = await (await fetch('/api/v1/b7/platform/shell-manifest', { cache: 'no-store' })).json();
      const c = await caches.open(PREFIX + m.version);
      await c.addAll(m.files.map(f => f.path));
      await c.put('/__version', new Response(m.version));
      self.skipWaiting();
    })(),
  ),
);
self.addEventListener('activate', e =>
  e.waitUntil(
    (async () => {
      const keys = await caches.keys();
      let cur = null;
      for (const k of keys.filter(k => k.startsWith(PREFIX))) {
        const v = await (await caches.open(k)).match('/__version');
        if (v && (!cur || k > cur)) cur = k;
      }
      await Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== cur).map(k => caches.delete(k)));
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', e => {
  const r = e.request,
    u = new URL(r.url);
  if (
    r.method !== 'GET' ||
    u.origin !== location.origin ||
    u.pathname.startsWith('/api/') ||
    u.pathname.startsWith('/sw')
  )
    return;
  e.respondWith(
    (async () => {
      const keys = (await caches.keys())
        .filter(k => k.startsWith(PREFIX))
        .sort()
        .reverse();
      const find = async () => {
        for (const k of keys) {
          const hit = await (await caches.open(k)).match(r.mode === 'navigate' ? '/index.html' : u.pathname);
          if (hit) return hit;
        }
        return null;
      };
      if (r.mode === 'navigate') {
        try {
          return await fetch(r);
        } catch {
          return (await find()) || new Response('Offline', { status: 503 });
        }
      }
      const hit = await find();
      if (hit) {
        fetch(r).catch(() => {});
        return hit;
      }
      return fetch(r);
    })(),
  );
});
