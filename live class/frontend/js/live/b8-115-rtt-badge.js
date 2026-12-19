// B8-115 client: corner badge with median round-trip time.
export const grade = ms => (ms === null ? 'Offline' : ms < 100 ? 'Good' : ms < 300 ? 'Fair' : 'Poor');
export default async function ({ api }) {
  if (document.getElementById('b8-rtt')) return;
  const b = document.createElement('div');
  b.id = 'b8-rtt';
  b.setAttribute('role', 'status');
  b.style.cssText =
    'position:fixed;bottom:8px;left:8px;padding:2px 8px;border-radius:10px;font:12px system-ui,sans-serif;background:#222;color:#fff;opacity:.85;z-index:50';
  document.body.append(b);
  const s = [];
  let n = 0;
  const med = a => {
    const x = [...a].sort((p, q) => p - q);
    return x[Math.floor(x.length / 2)];
  };
  const tick = async () => {
    const t0 = performance.now();
    try {
      const r = await fetch('/api/v1/b8/browser/ping?ts=' + Date.now(), {
        cache: 'no-store',
        headers: { authorization: 'Bearer ' + api.token },
      });
      if (!r.ok) throw new Error('ping');
      s.push(Math.round(performance.now() - t0));
      if (s.length > 12) s.shift();
      const m = med(s);
      b.textContent = `${grade(m)} · ${m} ms`;
      b.dataset.grade = grade(m);
      if (++n % 12 === 0)
        api.post('/api/v1/b8/browser/rtt', { medianMs: m, samples: s.length }).catch(() => {});
      return m;
    } catch {
      b.textContent = 'Offline';
      b.dataset.grade = 'Offline';
      return null;
    }
  };
  window.__lcB8 = Object.assign(window.__lcB8 || {}, { rtt: { tick, grade } });
  tick();
  setInterval(tick, 10000);
}
