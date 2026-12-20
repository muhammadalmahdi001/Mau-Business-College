// B8-104: heap use sampled every 10 minutes; a steady climb suggests a memory leak.
import { watched, b8t, round } from '../../../lib/b8.js';
export const trend = samples => {
  const s = samples.slice(-72);
  if (s.length < 12) return { enough: false };
  const n = s.length,
    mx = s.reduce((a, x) => a + x.ts, 0) / n,
    my = s.reduce((a, x) => a + x.heap, 0) / n;
  let num = 0,
    dx = 0,
    dy = 0;
  for (const x of s) {
    num += (x.ts - mx) * (x.heap - my);
    dx += (x.ts - mx) ** 2;
    dy += (x.heap - my) ** 2;
  }
  const slope = dx ? num / dx : 0,
    r2 = dx && dy ? (num * num) / (dx * dy) : 0;
  const mbPerHour = round((slope * 3600000) / 1048576, 2);
  return { enough: true, mbPerHour, r2: round(r2, 2), suspect: mbPerHour > 20 && r2 > 0.8 };
};
export default watched({
  id: 'memory-trend-monitor',
  code: 'B8-104',
  group: 'ops8',
  order: 1706,
  everyMs: 600000,
  alert: 'ops.memory_leak',
  path: '/api/v1/b8/ops/memory-trend',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Memory trend monitor: is heap use climbing steadily?',
  summary:
    'Every 10 minutes the heap size is stored (up to 72 samples = 12 h). A least-squares line gives MB per hour and R². A climb above 20 MB/h with R² above 0.8 over at least 12 samples is reported as a suspected leak; ordinary garbage-collection sawtooth gives a low R². Needs two hours of uptime before it can judge.',
  cols: [
    { key: 'samples', label: 'Samples' },
    { key: 'mbPerHour', label: 'MB per hour' },
    { key: 'r2', label: 'R²' },
    { key: 'heapMb', label: 'Heap MB now' },
  ],
  run(ctx, r) {
    const S = b8t(ctx)('mem');
    if (r.system) {
      const m = process.memoryUsage();
      S.insert({ ts: Date.now(), heap: m.heapUsed, rss: m.rss });
      for (const x of S.all().slice(0, -144)) S.remove(x.id);
    }
    const all = S.all(),
      t = trend(all);
    const rows = t.suspect
      ? [
          {
            samples: all.length,
            mbPerHour: t.mbPerHour,
            r2: t.r2,
            heapMb: round(process.memoryUsage().heapUsed / 1048576, 1),
          },
        ]
      : [];
    return {
      rows,
      trend: t,
      summary: t.enough
        ? `Heap ${t.mbPerHour} MB/h (R² ${t.r2}): ${t.suspect ? 'suspected leak' : 'normal'}.`
        : 'Collecting samples (needs 12).',
    };
  },
});
