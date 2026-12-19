// B9-049: notifications created per type and per day over a window, with each type’s busiest day.
import { rpt, lp, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'notification-volume',
  code: 'B9-049',
  group: 'comms9',
  order: 2049,
  who: ['admin'],
  path: '/api/v1/b9/comms/volume',
  name: 'Notification volume: how many messages of each type go out each day',
  summary:
    'Counts every in-portal notification by type over the window (default 14 days): the total, the daily mean, the busiest day and its count. A type whose peak day is many times its mean is bursting, which is usually a loop or a schedule edit that notified everyone twice.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 14, optional: true }],
  cols: [
    { key: 'type', label: 'Type' },
    { key: 'total', label: 'Total' },
    { key: 'perDay', label: 'Per day' },
    { key: 'peakDay', label: 'Busiest day' },
    { key: 'peakCount', label: 'Peak count' },
    { key: 'burstRatio', label: 'Peak ÷ mean' },
  ],
  run(ctx, r) {
    const days = clamp(r.query.days, 14, 1, 365),
      since = Date.now() - days * 86400000;
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
      const o = m.get(n.type) || m.set(n.type, { total: 0, d: new Map() }).get(n.type);
      o.total++;
      const k = lp(n.createdAt).key;
      o.d.set(k, (o.d.get(k) || 0) + 1);
    }
    const rows = [...m]
      .map(([t, o]) => {
        const [pd, pc] = [...o.d].sort((a, b) => b[1] - a[1])[0];
        const mean = o.total / days;
        return {
          type: t,
          total: o.total,
          perDay: round(mean, 1),
          peakDay: pd,
          peakCount: pc,
          burstRatio: round(pc / mean, 1),
        };
      })
      .sort((a, b) => b.burstRatio - a.burstRatio);
    return { rows, summary: `${rows.length} notification type(s) in ${days} day(s).` };
  },
});
