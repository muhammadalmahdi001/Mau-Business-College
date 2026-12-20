// B4-092: samples heap use every minute and alerts when it grows steadily (a likely leak).
import { autoUi } from '../../../core/kit.js';
const DEF = { mbPerHour: 50, minSamples: 30 };
export default {
  id: 'memory-trend-watch',
  order: 341,
  group: 'platform2',
  codes: {
    'B4-092': [
      'P',
      'Memory trend watch: heap slope in MB/hour with leak alert',
      'garbage collection makes short windows noisy; samples are in memory and reset on restart',
    ],
  },
  ui: autoUi('memory-trend-watch', {
    title: 'Memory trend watch',
    summary:
      'Records heap used each minute (last 180). The least-squares slope in MB per hour over at least the minimum number of samples is compared with the limit; sustained growth raises one alert per 6 hours. A leak shows as a slope that stays positive after garbage collection.',
    def: DEF,
    labels: { mbPerHour: 'Alert slope (MB/hour)', minSamples: 'Minimum samples' },
    rows: 'trend',
    cols: [
      { key: 'samples', label: 'Samples' },
      { key: 'heapMb', label: 'Heap now (MB)' },
      { key: 'slopeMbPerHour', label: 'Slope (MB/h)' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const ring = [];
    const slope = () => {
      if (ring.length < 5) return null;
      const lr = ctx.kit.stats.linreg(
        ring.map(x => x.t / 3600000),
        ring.map(x => x.mb),
      );
      return lr ? Math.round(lr.slope * 10) / 10 : null;
    };
    ctx.kit.auto('memory-trend-watch', DEF, {
      ranges: { mbPerHour: '1..100000', minSamples: '5..180' },
      title: 'Memory trend watch',
      every: [
        60000,
        c => {
          ring.push({ t: Date.now(), mb: process.memoryUsage().heapUsed / 1048576 });
          while (ring.length > 180) ring.shift();
          const s = slope();
          if (ring.length >= c.minSamples && s !== null && s >= c.mbPerHour)
            ctx.kit.alert({
              kind: 'memory_growth',
              key: 'memory_growth',
              ttlMs: 6 * 3600000,
              severity: 'warn',
              audience: 'admins',
              text: `Heap is growing about ${s} MB/hour over ${ring.length} minutes.`,
            });
          return { slope: s, samples: ring.length };
        },
      ],
      extra: r => ({
        trend:
          r.user.role === 'admin'
            ? [
                {
                  samples: ring.length,
                  heapMb: ring.length ? Math.round(ring[ring.length - 1].mb) : null,
                  slopeMbPerHour: slope(),
                },
              ]
            : [],
      }),
    });
  },
};
