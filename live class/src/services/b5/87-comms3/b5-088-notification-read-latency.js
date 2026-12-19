// B5-088: records when each notification was marked read (the notification store keeps no read time) and reports how long each type waits before being read.
import { svc, get, tbl, quant } from '../../../lib/b5.js';
export default svc({
  id: 'notification-read-latency',
  code: 'B5-088',
  group: 'comms3',
  order: 442,
  st: 'P',
  who: ['admin'],
  name: 'Notification read latency by type',
  limit:
    'Read time is the moment the person pressed “mark all read” (or the list was opened), not when they actually looked at the message, so latencies are upper bounds; history starts when this service first ran.',
  summary:
    'Watches the mark-read route; for every notification that turns read, stores the time. Reports per type: how many were read, median and 90th-percentile minutes from delivery to read, and the share still unread after 24 hours.',
  actions: [
    get(
      'Latency',
      '/api/v1/b5/comms/read-latency',
      tbl(
        'rows',
        'type|Type',
        'read|Read',
        'medianMin|Median (min)',
        'p90Min|P90 (min)',
        'unread24h|Unread after 24h %',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const R = () => ctx.db.t('b5_notif_read');
    ctx.hooks.around.push(async (r, route, next) => {
      if (!(r.method === 'POST' && route.p === '/api/v1/notifications/read' && r.user)) return next();
      const before = ctx.db
        .t('notifications')
        .where(n => n.userId === r.user.id && !n.read)
        .map(n => n.id);
      const out = await next();
      const at = Date.now();
      for (const id of before)
        if (!R().find(x => x.nid === id)) R().insert({ nid: id, userId: r.user.id, readAt: at });
      return out;
    });
    ctx.route('GET', '/api/v1/b5/comms/read-latency', { need: 'admin' }, r => {
      const read = new Map(
        R()
          .all()
          .map(x => [x.nid, x.readAt]),
      );
      const by = new Map();
      const now = Date.now();
      for (const n of ctx.db.t('notifications').all()) {
        const x = by.get(n.type) || { lat: [], total: 0, old: 0, oldUnread: 0 };
        x.total++;
        if (read.has(n.id)) x.lat.push((read.get(n.id) - n.createdAt) / 60000);
        if (now - n.createdAt > 86400000) {
          x.old++;
          if (!n.read) x.oldUnread++;
        }
        by.set(n.type, x);
      }
      return {
        rows: [...by]
          .filter(([, x]) => x.lat.length || x.old)
          .map(([type, x]) => ({
            type,
            read: x.lat.length,
            medianMin: x.lat.length ? Math.round(10 * quant(x.lat, 0.5)) / 10 : null,
            p90Min: x.lat.length ? Math.round(10 * quant(x.lat, 0.9)) / 10 : null,
            unread24h: x.old ? Math.round((1000 * x.oldUnread) / x.old) / 10 : null,
          }))
          .sort((a, b) => b.read - a.read),
      };
    });
  },
});
