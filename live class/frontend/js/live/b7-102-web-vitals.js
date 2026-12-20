// B7-102 client: collects LCP, CLS, INP (slowest interaction) and TTFB and posts them once when the tab is hidden.
export default async function () {
  const m = {};
  let cls = 0;
  const po = (type, cb) => {
    try {
      const o = new PerformanceObserver(l => l.getEntries().forEach(cb));
      o.observe({ type, buffered: true, durationThreshold: type === 'event' ? 40 : undefined });
      return o;
    } catch {
      return null;
    }
  };
  const obs = [
    po('largest-contentful-paint', e => {
      m.LCP = e.startTime;
    }),
    po('layout-shift', e => {
      if (!e.hadRecentInput) cls += e.value;
      m.CLS = cls;
    }),
    po('event', e => {
      if (e.interactionId) m.INP = Math.max(m.INP || 0, e.duration);
    }),
  ];
  const nav = performance.getEntriesByType?.('navigation')?.[0];
  if (nav) m.TTFB = nav.responseStart;
  let sent = false;
  const flush = () => {
    if (sent || document.visibilityState !== 'hidden') return;
    const metrics = Object.entries(m).map(([name, value]) => ({
      name,
      value: Math.round(value * 1000) / 1000,
    }));
    if (!metrics.length) return;
    sent = true;
    const phone = matchMedia('(max-width: 800px)').matches || /Mobi|Android/i.test(navigator.userAgent);
    navigator.sendBeacon?.(
      '/api/v1/b7/client/vitals',
      new Blob([JSON.stringify({ metrics, device: phone ? 'phone' : 'desktop' })], {
        type: 'application/json',
      }),
    );
  };
  document.addEventListener('visibilitychange', flush);
  return {
    stop() {
      document.removeEventListener('visibilitychange', flush);
      obs.forEach(o => o?.disconnect());
    },
  };
}
