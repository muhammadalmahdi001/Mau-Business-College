// B9-067: failed sign-ins by hour of day (Nairobi time) from the ledger; a spike at night looks like automated guessing.
import { rpt, lp, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'failed-login-hours',
  code: 'B9-067',
  group: 'secure9',
  order: 2067,
  who: ['admin'],
  path: '/api/v1/b9/secure/failed-login-hours',
  name: 'Failed-login hours: when sign-ins fail during the day',
  summary:
    'Counts auth.failed events from the audit ledger by local hour over the window (default 14 days) with the number of distinct accounts targeted. Real users fail during the day and evening; a cluster between 00:00 and 05:00, or many accounts hit in one hour, looks like guessing.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 14, optional: true }],
  cols: [
    { key: 'hour', label: 'Hour' },
    { key: 'failures', label: 'Failures' },
    { key: 'accounts', label: 'Accounts targeted' },
    { key: 'night', label: 'Night hour' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 14, 1, 365) * 86400000;
    const h = Array.from({ length: 24 }, () => ({ n: 0, a: new Set() }));
    for (const e of ctx.audit.read()) {
      if (e.type !== 'auth.failed' || e.ts < since) continue;
      const x = h[lp(e.ts).hh];
      x.n++;
      x.a.add(e.targetId || e.payload?.externalId || e.actorId);
    }
    const rows = h.map((x, i) => ({
      hour: String(i).padStart(2, '0') + ':00',
      failures: x.n,
      accounts: x.a.size,
      night: i < 5 ? 'yes' : '',
    }));
    const night = rows.filter(x => x.night).reduce((a, x) => a + x.failures, 0),
      tot = rows.reduce((a, x) => a + x.failures, 0);
    return {
      rows,
      nightShare: tot ? Math.round((1000 * night) / tot) / 10 : null,
      summary: `${tot} failed sign-in(s); ${night} between 00:00 and 05:00.`,
    };
  },
});
