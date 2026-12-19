// B7-100 client: registers the service worker and shows a banner while the device is offline.
export default async function () {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  let bar = null;
  const show = () => {
    if (bar) return;
    bar = document.createElement('div');
    bar.textContent = 'You are offline. Live class features need a connection; saved pages still open.';
    bar.setAttribute('role', 'status');
    bar.style.cssText =
      'position:fixed;left:0;right:0;top:0;z-index:99;padding:6px 10px;background:#b45309;color:#fff;text-align:center;font:14px system-ui';
    document.body.prepend(bar);
  };
  const hide = () => {
    bar?.remove();
    bar = null;
  };
  const upd = () => (navigator.onLine ? hide() : show());
  window.addEventListener('online', upd);
  window.addEventListener('offline', upd);
  upd();
  return {
    stop() {
      window.removeEventListener('online', upd);
      window.removeEventListener('offline', upd);
      hide();
    },
  };
}
