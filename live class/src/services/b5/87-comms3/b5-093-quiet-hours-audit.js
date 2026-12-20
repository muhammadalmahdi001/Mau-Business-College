// B5-093: notifications that were created during night hours (22:00–06:00 Nairobi), by type, so non-urgent night messages can be found and fixed.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'quiet-hours-audit',
  code: 'B5-093',
  group: 'comms3',
  order: 447,
  who: ['admin'],
  name: 'Quiet-hours audit: night-time notifications by type',
  summary:
    'Counts notifications created between the start and end hour (default 22 to 6, Nairobi time) over the last N days, with the share of each type that fell in that window. Types that are mostly night messages should be scheduled or batched.',
  actions: [
    get(
      'Audit',
      '/api/v1/b5/comms/quiet-hours',
      tbl(
        'rows',
        'type|Type',
        'night|Night messages',
        'total|All messages',
        'pct|Night share %',
        'people|People affected',
      ),
      {
        fields: [
          F.num('days', 'Days', 14),
          F.num('from', 'Night from hour', 22),
          F.num('to', 'Night until hour', 6),
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/comms/quiet-hours', { need: 'admin' }, r => {
      const days = Math.max(1, Math.min(90, Number(r.query.days) || 14)),
        from = Math.max(0, Math.min(23, Number(r.query.from ?? 22))),
        to = Math.max(0, Math.min(23, Number(r.query.to ?? 6)));
      const since = Date.now() - days * 86400000;
      const night = h => (from > to ? h >= from || h < to : h >= from && h < to);
      const by = new Map();
      for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
        const x = by.get(n.type) || { night: 0, total: 0, u: new Set() };
        x.total++;
        if (night(ctx.kit.tz.parts(n.createdAt).hh)) {
          x.night++;
          x.u.add(n.userId);
        }
        by.set(n.type, x);
      }
      const rows = [...by]
        .filter(([, x]) => x.night)
        .map(([type, x]) => ({
          type,
          night: x.night,
          total: x.total,
          pct: Math.round((1000 * x.night) / x.total) / 10,
          people: x.u.size,
        }))
        .sort((a, b) => b.night - a.night);
      return { days, window: `${from}:00–${to}:00`, rows };
    });
  },
});
