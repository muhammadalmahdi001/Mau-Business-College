// B7-103 client: remembers the first version seen; if it changes, shows a Reload bar (never reloads on its own).
export default async function () {
  let first = null,
    bar = null;
  const check = async () => {
    try {
      const r = await fetch('/api/v1/b7/platform/version', { cache: 'no-store' });
      const j = await r.json();
      if (first === null) first = j.version;
      else if (j.version !== first && !bar) {
        bar = document.createElement('div');
        bar.setAttribute('role', 'status');
        bar.style.cssText =
          'position:fixed;left:0;right:0;bottom:0;z-index:99;padding:8px 12px;background:#1e3a8a;color:#fff;text-align:center;font:14px system-ui';
        bar.append('New version available. ');
        const b = document.createElement('button');
        b.textContent = 'Reload';
        b.onclick = () => location.reload();
        bar.append(b);
        document.body.append(bar);
      }
    } catch {}
  };
  check();
  const t = setInterval(check, 300000);
  const v = () => document.visibilityState === 'visible' && check();
  document.addEventListener('visibilitychange', v);
  return {
    stop() {
      clearInterval(t);
      document.removeEventListener('visibilitychange', v);
      bar?.remove();
    },
  };
}
