// B7-079 client: registers the service worker and, after one tap, subscribes this device to class alerts.
export default async function (c) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return {};
  const reg = await navigator.serviceWorker.register('/sw.js').catch(() => null);
  if (!reg) return {};
  const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));
  const subscribe = async () => {
    const { publicKey } = await c.api.get('/api/v1/b7/push/key');
    const sub =
      (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) }));
    const j = sub.toJSON();
    await c.api.post('/api/v1/b7/push/subscribe', {
      endpoint: j.endpoint,
      p256dh: j.keys.p256dh,
      auth: j.keys.auth,
    });
  };
  if (Notification.permission === 'granted') {
    subscribe().catch(() => {});
    return {};
  }
  if (Notification.permission === 'denied' || document.getElementById('lc-push-btn')) return {};
  const b = document.createElement('button');
  b.id = 'lc-push-btn';
  b.textContent = 'Enable class alerts';
  b.style.cssText =
    'position:fixed;right:12px;bottom:12px;z-index:50;padding:8px 12px;border-radius:6px;border:0;background:var(--lc-primary,#1a56db);color:#fff';
  b.onclick = async () => {
    const p = await Notification.requestPermission();
    if (p === 'granted') {
      await subscribe().catch(() => {});
    }
    b.remove();
  };
  document.body.append(b);
  return {
    stop() {
      b.remove();
    },
  };
}
