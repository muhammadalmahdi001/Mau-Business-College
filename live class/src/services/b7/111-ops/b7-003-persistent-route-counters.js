// B7-003: request, 4xx, 5xx and time counters per route kept in hourly buckets in the store, so a restart does not reset them.
import { svc, get, tbl, b7t, HOUR_MS, DAY_MS, F } from '../../../lib/b7.js';
export default svc({
  id: 'persistent-route-counters',
  code: 'B7-003',
  group: 'ops7',
  order: 802,
  who: ['admin'],
  name: 'Persistent route counters: per-route hourly request, error and latency totals that survive restarts',
  summary:
    'Every request is counted against its route pattern (method, path template) in the current hour. Counts are added to the store every 30 seconds, so a restart loses at most half a minute. Buckets older than 14 days are removed.',
  actions: [
    get(
      'Busiest routes',
      '/api/v1/b7/ops/route-counters',
      tbl(
        'rows',
        'method|Method',
        'route|Route',
        'n|Requests|num',
        'e4|4xx|num',
        'e5|5xx|num',
        'avgMs|Avg ms',
        'maxMs|Max ms',
      ),
      { auto: true, fields: [F.num('hours', 'Last N hours', 24)] },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('route_hourly');
    let mem = new Map();
    const rec = (rt, status, ms) => {
      const h = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const k = h + '|' + rt.method + '|' + rt.p;
      const a = mem.get(k) || { hour: h, method: rt.method, route: rt.p, n: 0, e4: 0, e5: 0, ms: 0, max: 0 };
      a.n++;
      if (status >= 500) a.e5++;
      else if (status >= 400) a.e4++;
      a.ms += ms;
      a.max = Math.max(a.max, ms);
      mem.set(k, a);
    };
    ctx.hooks.around.unshift(async (r, rt, next) => {
      const t0 = Date.now();
      let status = rt.opts.status || 200;
      try {
        return await next();
      } catch (e) {
        status = e.status || 500;
        throw e;
      } finally {
        rec(rt, status, Date.now() - t0);
      }
    });
    const flush = () => {
      const cur = mem;
      mem = new Map();
      for (const a of cur.values()) {
        const id = 'rh:' + a.hour + '|' + a.method + '|' + a.route;
        const ex = T.get(id);
        if (ex)
          T.update(id, {
            n: ex.n + a.n,
            e4: ex.e4 + a.e4,
            e5: ex.e5 + a.e5,
            ms: ex.ms + a.ms,
            max: Math.max(ex.max, a.max),
          });
        else T.insert({ id, ...a });
      }
      for (const x of T.where(x => Date.now() - x.hour > 14 * DAY_MS)) T.remove(x.id);
    };
    const t = setInterval(flush, 30000);
    t.unref();
    ctx.timers.push(t);
    ctx.b7 = ctx.b7 || {};
    ctx.b7.flushRouteCounters = flush;
    ctx.route('GET', '/api/v1/b7/ops/route-counters', { need: 'admin' }, r => {
      flush();
      const hours = Math.max(1, Math.min(336, +r.query.hours || 24));
      const by = new Map();
      for (const x of T.where(x => Date.now() - x.hour <= hours * HOUR_MS)) {
        const k = x.method + ' ' + x.route;
        const a = by.get(k) || { method: x.method, route: x.route, n: 0, e4: 0, e5: 0, ms: 0, maxMs: 0 };
        a.n += x.n;
        a.e4 += x.e4;
        a.e5 += x.e5;
        a.ms += x.ms;
        a.maxMs = Math.max(a.maxMs, x.max);
        by.set(k, a);
      }
      const rows = [...by.values()]
        .map(a => ({
          method: a.method,
          route: a.route,
          n: a.n,
          e4: a.e4,
          e5: a.e5,
          avgMs: a.n ? Math.round(a.ms / a.n) : 0,
          maxMs: a.maxMs,
        }))
        .sort((a, b) => b.n - a.n)
        .slice(0, 100);
      return { hours, rows };
    });
  },
});
