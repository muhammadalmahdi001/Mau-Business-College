// B6-045: when the server is under strain (event-loop lag or heap near its limit) analytics and report routes are switched off first; teaching, attendance and the ledger keep working; they come back with hysteresis.
import v8 from 'node:v8';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { svc, get, kv, F } from '../../../lib/b6.js';
const SHED = /^\/api\/v1\/(b3|b4|b5)\/(?!catalog|auto)/;
const KEEP = /(catalog|auto\/|status|config)/;
export default svc({
  id: 'degraded-mode-controller',
  code: 'B6-045',
  group: 'resilience6',
  order: 671,
  who: ['admin'],
  name: 'Degraded-mode controller: analytics shed first, teaching and evidence kept',
  closes: { 'LC-583': ['B', 'Ordered shedding of non-critical features with recovery hysteresis'] },
  summary:
    'Every 5 seconds the 95th percentile event-loop delay and heap use are compared with limits. Above them, analytics routes (b3/b4/b5 reads) return 503 with a retry hint. They return only after ten calm seconds in a row. Live-class, attendance, chat and ledger routes are never shed.',
  actions: [
    get('State', '/api/v1/b6/resilience/degraded', kv(), { auto: true }),
    {
      id: 'set',
      label: 'Change limits',
      who: ['admin'],
      method: 'PUT',
      path: '/api/v1/b6/resilience/degraded',
      fields: [
        F.num('lagMs', 'Shed above event-loop p95 (ms)', 250),
        F.num('heapPct', 'Shed above heap use (%)', 85),
      ],
      render: { type: 'kv', path: 'limits' },
    },
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('degraded-mode', { lagMs: 250, heapPct: 85 });
    const h = monitorEventLoopDelay({ resolution: 20 });
    h.enable();
    let shedding = false,
      calm = 0,
      since = null,
      shedCount = 0,
      last = {};
    const t = setInterval(() => {
      const c = cfg.get();
      const lag = h.percentile(95) / 1e6;
      h.reset();
      const hs = v8.getHeapStatistics();
      const heap = (100 * hs.used_heap_size) / hs.heap_size_limit;
      last = { lagMs: Math.round(lag), heapPct: Math.round(heap) };
      const hot = lag > c.lagMs || heap > c.heapPct;
      if (hot) {
        calm = 0;
        if (!shedding) {
          shedding = true;
          since = Date.now();
          ctx.kit.alert({
            kind: 'platform.degraded',
            severity: 'warning',
            text: `Analytics routes are switched off: event-loop p95 ${last.lagMs} ms, heap ${last.heapPct}%.`,
            audience: 'admins',
            key: 'b6:degraded',
            ttlMs: 600000,
          });
        }
      } else if (shedding && ++calm >= 2) {
        shedding = false;
        since = null;
      }
    }, 5000);
    t.unref();
    ctx.timers.push(t);
    ctx.hooks.around.push(async (r, rt, next) => {
      if (shedding && r.method === 'GET' && SHED.test(r.path) && !KEEP.test(r.path)) {
        shedCount++;
        throw new ctx.HttpError(503, 'degraded_mode_analytics_paused', { retryAfterSec: 15 });
      }
      return next();
    });
    ctx.route('GET', '/api/v1/b6/resilience/degraded', { need: 'admin' }, () => ({
      shedding,
      since,
      requestsShed: shedCount,
      lastReading: last,
      limits: cfg.get(),
    }));
    ctx.route('PUT', '/api/v1/b6/resilience/degraded', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { lagMs: 'int:20..5000?', heapPct: 'int:40..98?' });
      const v = cfg.set(b);
      ctx.log.audit(r, 'b6.degraded.limits', v);
      return { limits: v };
    });
  },
});
