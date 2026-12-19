// B3-144: measures every route's response time (rolling 500 samples per route template) and reports count, p50, p95, p99, max and error share, so slow endpoints are found from evidence.
export default {
  id: 'route-latency-stats',
  order: 201,
  group: 'platform',
  codes: { 'B3-144': ['B', 'Route latency stats: rolling p50/p95/p99/max and error share per route'] },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Route latency',
    summary:
      'Samples are in memory (reset on restart): last 500 per route template. Streaming routes (SSE, WebSocket, media downloads) are excluded because their duration is the connection time.',
    actions: [
      {
        id: 'run',
        label: 'Slowest routes',
        method: 'GET',
        path: '/api/v1/b3/latency',
        fields: [{ name: 'minCount', label: 'Minimum requests', type: 'number', default: 5, optional: true }],
        auto: true,
        render: {
          type: 'table',
          rows: 'routes',
          cols: [
            { key: 'route', label: 'Route' },
            { key: 'count', label: 'n' },
            { key: 'p50', label: 'p50 ms' },
            { key: 'p95', label: 'p95 ms' },
            { key: 'p99', label: 'p99 ms' },
            { key: 'max', label: 'max ms' },
            { key: 'errPct', label: 'Errors %' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const by = new Map();
    const q = ctx.kit.stats.quantile;
    ctx.hooks.around.push(async (r, route, next) => {
      if (route.opts?.stream) return next();
      const t0 = process.hrtime.bigint();
      let err = 0;
      try {
        return await next();
      } catch (e) {
        err = (e.status || 500) >= 500 ? 1 : 0;
        throw e;
      } finally {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        const key = route.method + ' ' + route.p;
        const e = by.get(key) || { n: 0, errs: 0, s: [] };
        e.n++;
        e.errs += err;
        e.s.push(ms);
        if (e.s.length > 500) e.s.shift();
        by.set(key, e);
      }
    });
    const summary = (min = 1) =>
      [...by.entries()]
        .filter(([, e]) => e.n >= min)
        .map(([route, e]) => ({
          route,
          count: e.n,
          p50: ctx.kit.stats.round(q(e.s, 0.5), 1),
          p95: ctx.kit.stats.round(q(e.s, 0.95), 1),
          p99: ctx.kit.stats.round(q(e.s, 0.99), 1),
          max: ctx.kit.stats.round(Math.max(...e.s), 1),
          errPct: ctx.kit.stats.round((100 * e.errs) / e.n, 1),
        }))
        .sort((a, c) => c.p95 - a.p95);
    ctx.b3.latency = { summary };
    ctx.route('GET', '/api/v1/b3/latency', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { minCount: 'int:1..10000?' });
      return { routes: summary(b.minCount ?? 5).slice(0, 60) };
    });
  },
};
