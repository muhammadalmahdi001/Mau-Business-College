// B6-064: every request gets a trace id (also returned in the x-trace-id header) and its time is recorded; the slowest recent requests and per-route percentiles can be listed. Person ids are hashed.
import crypto from 'node:crypto';
import { svc, get, tbl, sha } from '../../../lib/b6.js';
export default svc({
  id: 'request-tracing',
  code: 'B6-064',
  group: 'observe6',
  order: 710,
  who: ['admin'],
  name: 'Request tracing: trace ids, timings and per-route latency percentiles',
  closes: {
    'LC-549': ['B', 'Trace ids and latency per route, with personal ids hashed'],
    'LC-548': ['P', 'Request-level observability with hashed identity'],
  },
  st: 'P',
  limit:
    'Traces cover requests inside this one process. Following a request across the portal, SFU or other systems needs a tracing collector that understands trace headers (the trace id is propagated in the response header).',
  summary:
    'Keeps the last 2,000 requests in memory: route pattern, status, milliseconds, trace id and a hashed person id. The route table shows count, p50, p95 and error rate.',
  actions: [
    get(
      'Routes',
      '/api/v1/b6/observe/routes',
      tbl('rows', 'route|Route', 'n|Requests', 'p50|p50 ms', 'p95|p95 ms', 'errPct|Errors %'),
      { auto: true },
    ),
    get(
      'Slowest',
      '/api/v1/b6/observe/slow',
      tbl('rows', 'route|Route', 'ms|ms', 'status|Status', 'trace|Trace id'),
    ),
  ],
  init(ctx) {
    const ring = [];
    ctx.b6ring = ring;
    ctx.hooks.around.push(async (r, rt, next) => {
      const t0 = process.hrtime.bigint();
      const trace = crypto.randomBytes(8).toString('hex');
      r.traceId = trace;
      let status = 200;
      try {
        const out = await next();
        return out;
      } catch (e) {
        status = e.status || 500;
        throw e;
      } finally {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        ring.push({
          route: r.method + ' ' + rt.p,
          ms,
          status,
          trace,
          user: r.user ? sha(r.user.id).slice(0, 8) : null,
        });
        if (ring.length > 2000) ring.shift();
        try {
          r.res?.setHeader?.('x-trace-id', trace);
        } catch {}
      }
    });
    const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    ctx.route('GET', '/api/v1/b6/observe/routes', { need: 'admin' }, () => {
      const by = new Map();
      for (const x of ring) {
        (by.get(x.route) || by.set(x.route, []).get(x.route)).push(x);
      }
      return {
        rows: [...by.entries()]
          .map(([route, l]) => {
            const s = l.map(x => x.ms).sort((a, b) => a - b);
            return {
              route,
              n: l.length,
              p50: Math.round(pct(s, 0.5)),
              p95: Math.round(pct(s, 0.95)),
              errPct: Math.round((100 * l.filter(x => x.status >= 500).length) / l.length),
            };
          })
          .sort((a, b) => b.p95 - a.p95)
          .slice(0, 60),
      };
    });
    ctx.route('GET', '/api/v1/b6/observe/slow', { need: 'admin' }, () => ({
      rows: [...ring]
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 25)
        .map(x => ({ ...x, ms: Math.round(x.ms) })),
    }));
  },
});
