// Browser side of phone alerts (L3-005): turn this device's push subscription on and off. The server decides what
// is sent; this only creates or removes the subscription the browser holds. Needs HTTPS and a service worker.
import { api } from '../core/api.js';

export const pushSupported = () =>
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof window !== 'undefined' &&
  'PushManager' in window;

const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));

async function registration() {
  return (
    (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.register('/sw.js'))
  );
}

// Is this browser subscribed right now?
export async function pushSubscribed() {
  if (!pushSupported()) return false;
  try {
    return !!(await (await registration()).pushManager.getSubscription());
  } catch {
    return false;
  }
}

// Asks permission if needed, subscribes, and tells the server. Returns 'on', 'denied' or 'unsupported'.
export async function enablePush() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted')
    return 'denied';
  const reg = await registration();
  const { publicKey } = await api.get('/api/v1/b7/push/key');
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) }));
  const j = sub.toJSON();
  await api.post('/api/v1/b7/push/subscribe', {
    endpoint: j.endpoint,
    p256dh: j.keys.p256dh,
    auth: j.keys.auth,
  });
  return 'on';
}

// Removes this device from the server and from the browser.
export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  await api.post('/api/v1/learner/push/unsubscribe', sub ? { endpoint: sub.endpoint } : {});
  if (sub) await sub.unsubscribe();
}
