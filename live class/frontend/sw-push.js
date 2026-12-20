// B7-079 service-worker part: shows a push message and opens the class when it is tapped.
self.addEventListener('push', e => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {}
  e.waitUntil(
    self.registration.showNotification(d.title || 'MAU Business College Live Class', {
      body: d.body || '',
      icon: '/brand/icon-192.png',
      badge: '/favicon.png',
      tag: d.sessionId || d.type || 'lc',
      data: { sessionId: d.sessionId || null },
      icon: '/brand/icon-192.png',
    }),
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const sid = e.notification.data?.sessionId;
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(cs => {
      const u = sid ? '/#/class/' + sid : '/';
      for (const c of cs)
        if ('focus' in c) {
          c.navigate?.(u);
          return c.focus();
        }
      return self.clients.openWindow(u);
    }),
  );
});
