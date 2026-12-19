// B9-133 client: main-thread stalls, dropped frames and memory; reports once a minute while the tab is visible.
export default async function ({ api }) {
  if (window.__lcB9?.perf) return;
  let longMs = 0,
    frames = 0,
    slow = 0,
    last = performance.now(),
    windowStart = performance.now();
  try {
    new PerformanceObserver(l => {
      for (const e of l.getEntries()) longMs += e.duration;
    }).observe({ entryTypes: ['longtask'] });
  } catch {}
  const raf = t => {
    const d = t - last;
    last = t;
    if (d < 1000) {
      frames++;
      if (d > 50) slow++;
    }
    requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);
  const send = async () => {
    if (document.hidden || frames < 60) return;
    const mins = Math.max(0.2, (performance.now() - windowStart) / 60000);
    const body = {
      longTaskMsPerMin: Math.min(60000, Math.round(longMs / mins)),
      droppedFramePct: Math.round((100 * slow) / frames),
      heapMb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : undefined,
      memoryGb: navigator.deviceMemory || undefined,
      cores: navigator.hardwareConcurrency || undefined,
    };
    longMs = 0;
    frames = 0;
    slow = 0;
    windowStart = performance.now();
    try {
      await fetch('/api/v1/b9/cap/device-budget', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + api.token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {}
  };
  const t = setInterval(send, 60000);
  window.__lcB9 = Object.assign(window.__lcB9 || {}, { perf: { send, stop: () => clearInterval(t) } });
}
