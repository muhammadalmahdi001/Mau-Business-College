// B5-096: autonomous: measures how late a 500 ms timer fires (event-loop lag) and alerts when the 95th percentile stays high — the first sign the single Node process is overloaded.
import { autoUi } from '../../../core/kit.js';
const DEF = { p95LimitMs: 150 };
export default {
  id: 'event-loop-lag-watch',
  order: 462,
  group: 'platform3',
  codes: { 'B5-096': ['B', 'Event-loop lag watch with p95 alert'] },
  ui: autoUi('event-loop-lag-watch', {
    title: 'Event-loop lag watch',
    who: ['admin'],
    summary:
      'A 500 ms timer records how many milliseconds late each tick ran (last 5 minutes kept). Every 30 seconds the 95th percentile and maximum are checked; above the limit raises one alert per 10 minutes. High lag means requests and real-time messages are queuing behind CPU work.',
    def: DEF,
    labels: { p95LimitMs: 'p95 limit (ms)' },
    rows: 'stats',
    cols: [
      { key: 'label', label: 'Measure' },
      { key: 'v', label: 'Value' },
    ],
  }),
  init(ctx) {
    const ring = [];
    let exp = Date.now() + 500;
    const t = setInterval(() => {
      const now = Date.now();
      ring.push(Math.max(0, now - exp));
      exp = now + 500;
      if (ring.length > 600) ring.shift();
    }, 500);
    t.unref();
    ctx.timers.push(t);
    const p = q => {
      const s = [...ring].sort((a, b) => a - b);
      return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
    };
    ctx.kit.auto('event-loop-lag-watch', DEF, {
      ranges: { p95LimitMs: '5..5000' },
      title: 'Event-loop lag watch',
      every: [
        30000,
        c => {
          const p95 = p(0.95);
          if (ring.length >= 20 && p95 > c.p95LimitMs)
            ctx.kit.alert({
              kind: 'platform.event_loop_lag',
              severity: 'warn',
              key: 'b5lag',
              ttlMs: 600000,
              text: `Event-loop lag p95 is ${Math.round(p95)} ms (limit ${c.p95LimitMs} ms).`,
            });
          return { p95: Math.round(p95), samples: ring.length };
        },
      ],
      extra: () => ({
        stats: [
          { label: 'Samples (500 ms each)', v: ring.length },
          { label: 'p50 lag (ms)', v: Math.round(p(0.5)) },
          { label: 'p95 lag (ms)', v: Math.round(p(0.95)) },
          { label: 'max lag (ms)', v: Math.round(Math.max(0, ...ring)) },
        ],
      }),
    });
  },
};
