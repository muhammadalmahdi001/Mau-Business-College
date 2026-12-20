// B7-012: raw connection-quality samples are summarised per class and hour before any retention job deletes them.
import { autoSvc, b7t, HOUR_MS, quantile, round } from '../../../lib/b7.js';
export default autoSvc({
  id: 'telemetry-rollup',
  code: 'B7-012',
  group: 'ops7',
  order: 811,
  name: 'Telemetry rollup: hourly per-class quality summaries kept after raw samples are deleted',
  who: ['trainer', 'admin'],
  summary:
    'Quality samples older than the set age are grouped by class and hour into count, mean and 95th-percentile round-trip time, mean loss, mean bandwidth and the share rated poor. Each raw row is marked rolled up exactly once; the existing retention service may then delete it without losing the trend.',
  def: { minAgeHours: 6, maxRowsPerRun: 20000 },
  labels: { minAgeHours: 'Roll up samples older than (hours)', maxRowsPerRun: 'Max rows per run' },
  ranges: { minAgeHours: '1..720', maxRowsPerRun: '100..200000' },
  everyMs: 900000,
  rows: 'rollups',
  cols: [
    { key: 'sessionId', label: 'Class session' },
    { key: 'hour', label: 'Hour', fmt: 'time' },
    { key: 'n', label: 'Samples' },
    { key: 'avgRtt', label: 'Mean RTT ms' },
    { key: 'p95Rtt', label: 'p95 RTT ms' },
    { key: 'avgLoss', label: 'Loss %' },
    { key: 'poorShare', label: 'Poor share' },
  ],
  run(ctx, cfg) {
    const Q = ctx.db.t('quality'),
      R = b7t(ctx)('quality_hourly');
    const cut = Date.now() - cfg.minAgeHours * HOUR_MS;
    const rows = Q.where(q => !q.rolled && q.ts < cut).slice(0, cfg.maxRowsPerRun);
    const g = new Map();
    for (const q of rows) {
      const h = Math.floor(q.ts / HOUR_MS) * HOUR_MS;
      const k = q.sessionId + '|' + h;
      (g.get(k) || g.set(k, []).get(k)).push(q);
    }
    for (const [k, list] of g) {
      const [sessionId, h] = k.split('|');
      const hour = +h;
      const n = list.length;
      const rtt = list.map(x => +x.rttMs || 0);
      const ex = R.find(x => x.sessionId === sessionId && x.hour === hour);
      const sum = (a, f) => a.reduce((s, x) => s + (+f(x) || 0), 0);
      const row = {
        sessionId,
        hour,
        n,
        rttSum: sum(list, x => x.rttMs),
        lossSum: sum(list, x => x.lossPct),
        kbpsSum: sum(list, x => x.kbps),
        poor: list.filter(x => x.tier === 'poor').length,
        p95Rtt: Math.round(quantile(rtt, 0.95)),
      };
      if (ex) {
        const m = {
          n: ex.n + n,
          rttSum: ex.rttSum + row.rttSum,
          lossSum: ex.lossSum + row.lossSum,
          kbpsSum: ex.kbpsSum + row.kbpsSum,
          poor: ex.poor + row.poor,
          p95Rtt: Math.max(ex.p95Rtt, row.p95Rtt),
        };
        R.update(ex.id, m);
      } else R.insert(row);
    }
    for (const q of rows) Q.update(q.id, { rolled: true });
    return { rolledRows: rows.length, groups: g.size };
  },
  extra: ctx => ({
    rollups: b7t(ctx)('quality_hourly')
      .all()
      .sort((a, b) => b.hour - a.hour)
      .slice(0, 100)
      .map(x => ({
        sessionId: x.sessionId,
        hour: x.hour,
        n: x.n,
        avgRtt: round(x.rttSum / x.n, 0),
        p95Rtt: x.p95Rtt,
        avgLoss: round(x.lossSum / x.n, 2),
        poorShare: round(x.poor / x.n, 2),
      })),
  }),
});
