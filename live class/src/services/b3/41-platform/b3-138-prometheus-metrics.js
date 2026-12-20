// B3-138: Prometheus text-format metrics endpoint (requests, errors by status, uptime, memory, live classes, seats, streams, job queue depth, ledger sequence, route latency quantiles) guarded by a bearer token or admin login.
export default {
  id: 'prometheus-metrics',
  order: 200.4,
  group: 'platform',
  codes: {
    'B3-138': [
      'B',
      'Prometheus metrics endpoint: counters, gauges and latency quantiles in text exposition format',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Prometheus metrics',
    summary:
      'Scrape GET /api/v1/metrics with header "Authorization: Bearer <LC_METRICS_TOKEN>" (set the env var), or as a signed-in admin. Metric names start with measur_.',
    actions: [
      {
        id: 'view',
        label: 'Preview',
        method: 'GET',
        path: '/api/v1/b3/metrics-preview',
        fields: [],
        render: { type: 'text', path: 'text' },
      },
    ],
  },
  init(ctx) {
    const esc = s => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
    const build = () => {
      const L = [];
      const g = (name, help, type, rows) => {
        L.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
        for (const [labels, v] of rows)
          L.push(
            `${name}${
              labels
                ? '{' +
                  Object.entries(labels)
                    .map(([k, x]) => `${k}="${esc(x)}"`)
                    .join(',') +
                  '}'
                : ''
            } ${v}`,
          );
      };
      g('measur_http_requests_total', 'HTTP requests handled', 'counter', [[null, ctx.metrics.requests]]);
      g('measur_http_errors_total', 'HTTP 5xx responses', 'counter', [[null, ctx.metrics.errors]]);
      g(
        'measur_http_responses_total',
        'Non-2xx responses by status',
        'counter',
        Object.entries(ctx.metrics.byStatus).map(([s, n]) => [{ status: s }, n]),
      );
      g('measur_uptime_seconds', 'Process uptime', 'gauge', [[null, Math.round(process.uptime())]]);
      const mu = process.memoryUsage();
      g('measur_memory_bytes', 'Process memory', 'gauge', [
        [{ kind: 'rss' }, mu.rss],
        [{ kind: 'heap_used' }, mu.heapUsed],
      ]);
      const live = ctx.db.t('sessions').where(s => s.status === 'live');
      g('measur_live_classes', 'Classes currently live', 'gauge', [[null, live.length]]);
      g('measur_seats_in_use', 'Occupied seats across live classes', 'gauge', [
        [null, live.reduce((a, s) => a + ctx.seats.occupied(s.id), 0)],
      ]);
      g('measur_realtime_streams', 'Open real-time streams', 'gauge', [
        [null, [...ctx.rt.clients.values()].reduce((a, s) => a + s.size, 0)],
      ]);
      const jc = {};
      for (const j of ctx.db.t('jobs').all()) jc[j.status] = (jc[j.status] || 0) + 1;
      g(
        'measur_jobs',
        'Jobs by status',
        'gauge',
        Object.entries(jc).map(([s, n]) => [{ status: s }, n]),
      );
      g('measur_ledger_sequence', 'Last audit ledger sequence', 'gauge', [[null, ctx.audit.tip().seq]]);
      const lat = ctx.b3.latency?.summary?.();
      if (lat)
        g(
          'measur_route_latency_ms',
          'Route latency quantiles (ms)',
          'gauge',
          lat.flatMap(x => [
            [{ route: x.route, q: '0.5' }, x.p50],
            [{ route: x.route, q: '0.95' }, x.p95],
          ]),
        );
      return L.join('\n') + '\n';
    };
    ctx.b3.prom = { build };
    ctx.route('GET', '/api/v1/metrics', { public: true }, r => {
      const tok = process.env.LC_METRICS_TOKEN;
      const h = r.headers.authorization || '';
      let ok = !!tok && h === 'Bearer ' + tok;
      if (!ok && h.startsWith('Bearer ')) {
        const p = ctx.auth.verify(h.slice(7));
        ok = p?.role === 'admin';
      }
      if (!ok) throw new ctx.HttpError(401, 'metrics_auth_required');
      return {
        __raw: { body: build(), headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' } },
      };
    });
    ctx.route('GET', '/api/v1/b3/metrics-preview', { need: 'any', roles: ['admin'] }, () => ({
      text: build().split('\n').slice(0, 60).join('\n'),
    }));
  },
};
