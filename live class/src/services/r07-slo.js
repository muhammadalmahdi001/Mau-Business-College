export default {
  id: 'slo-metrics',
  order: 3.2,
  codes: {
    'LC-565': ['B', 'Measured join latency vs target (p95 <= 500 ms)'],
    'LC-566': ['B', 'Media connection success rate vs target (>= 95%)'],
    'LC-567': ['B', 'API response time vs target (p95 <= 300 ms)'],
    'LC-568': ['B', 'Recording finalisation time vs target (<= 60 s after stop)'],
    'LC-569': ['B', 'Audit-event durable write latency vs target (p95 <= 20 ms, fsync)'],
  },
  init(ctx) {
    const api = [],
      join = [];
    const pct = (a, p) =>
      a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null;
    ctx.hooks.around.push(async (r, route, next) => {
      const t0 = process.hrtime.bigint();
      try {
        return await next();
      } finally {
        if (!route.opts.stream) {
          const ms = Number(process.hrtime.bigint() - t0) / 1e6;
          (/\/join$/.test(r.path) ? join : api).push(ms);
          for (const a of [api, join]) if (a.length > 3000) a.shift();
        }
      }
    });
    ctx.route('GET', '/api/v1/admin/slo', { need: 'admin' }, () => {
      const rec = ctx.db
        .t('recordings')
        .where(x => x.finalizedAt && x.stoppedAt)
        .map(x => (x.finalizedAt - x.stoppedAt) / 1000);
      const ev = ctx.db.t('media_events').all();
      const okN = ev.filter(e => e.state === 'connected').length,
        bad = ev.filter(e => e.state === 'failed').length;
      const aud = ctx.audit.timings;
      const row = (name, target, val, pass) => ({ name, target, measured: val, samples: null, pass });
      const j95 = pct(join, 0.95),
        a95 = pct(api, 0.95),
        f95 = pct(rec, 0.95),
        d95 = pct(aud, 0.95),
        rate = okN + bad ? okN / (okN + bad) : null;
      return {
        generatedAt: Date.now(),
        note: 'Measured since process start; targets are proposals pending institutional sign-off.',
        objectives: [
          {
            id: 'LC-565',
            target: 'join p95 <= 500 ms',
            measuredMs: j95,
            n: join.length,
            pass: j95 === null ? null : j95 <= 500,
          },
          {
            id: 'LC-566',
            target: 'media success >= 95%',
            measured: rate,
            n: okN + bad,
            pass: rate === null ? null : rate >= 0.95,
          },
          {
            id: 'LC-567',
            target: 'API p95 <= 300 ms',
            measuredMs: a95,
            n: api.length,
            pass: a95 === null ? null : a95 <= 300,
          },
          {
            id: 'LC-568',
            target: 'finalise <= 60 s',
            measuredSec: f95,
            n: rec.length,
            pass: f95 === null ? null : f95 <= 60,
          },
          {
            id: 'LC-569',
            target: 'audit fsync p95 <= 20 ms',
            measuredMs: d95,
            n: aud.length,
            pass: d95 === null ? null : d95 <= 20,
          },
        ],
      };
    });
  },
};
