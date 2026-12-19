// B4-093: times a full store flush every few minutes and tracks the slowest, to warn before the JSON store becomes the bottleneck.
import fs from 'node:fs';
import { autoUi } from '../../../core/kit.js';
const DEF = { warnMs: 400 };
export default {
  id: 'db-flush-latency',
  order: 342,
  group: 'platform2',
  codes: {
    'B4-093': ['B', 'Store flush latency: measured flush time, file size and p95 with a slow-flush alert'],
  },
  ui: autoUi('db-flush-latency', {
    title: 'Store flush latency',
    summary:
      'Every 5 minutes the engine times one full write of the data store (serialise, write, rename) and records the file size. If the time exceeds the limit the admins get an alert: the single-file store is nearing the size where a real database is needed.',
    def: DEF,
    labels: { warnMs: 'Warn above (ms)' },
    rows: 'stats',
    cols: [
      { key: 'samples', label: 'Samples' },
      { key: 'lastMs', label: 'Last (ms)' },
      { key: 'p95Ms', label: 'p95 (ms)' },
      { key: 'sizeKb', label: 'File size (KB)' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const ring = [];
    ctx.kit.auto('db-flush-latency', DEF, {
      ranges: { warnMs: '10..60000' },
      title: 'Store flush latency',
      every: [
        300000,
        c => {
          const t0 = performance.now();
          ctx.db.flush();
          const ms = Math.round(performance.now() - t0);
          let size = 0;
          try {
            size = fs.statSync(ctx.db.file).size;
          } catch {
            /* none */
          }
          ring.push({ ms, size });
          while (ring.length > 100) ring.shift();
          if (ms > c.warnMs)
            ctx.kit.alert({
              kind: 'slow_store_flush',
              key: 'slow_flush',
              ttlMs: 3600000,
              severity: 'warn',
              audience: 'admins',
              text: `Store flush took ${ms} ms (${Math.round(size / 1024)} KB file).`,
            });
          return { ms, size };
        },
      ],
      extra: r => ({
        stats:
          r.user.role === 'admin' && ring.length
            ? [
                {
                  samples: ring.length,
                  lastMs: ring[ring.length - 1].ms,
                  p95Ms: Math.round(
                    ctx.kit.stats.quantile(
                      ring.map(x => x.ms),
                      0.95,
                    ),
                  ),
                  sizeKb: Math.round(ring[ring.length - 1].size / 1024),
                },
              ]
            : [],
      }),
    });
  },
};
