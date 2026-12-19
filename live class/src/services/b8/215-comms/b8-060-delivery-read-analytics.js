// B8-060: per notification type: how many were sent, how many were read, and what happened to their e-mail copies.
import { rpt, pct } from '../../../lib/b8.js';
export default rpt({
  id: 'delivery-read-analytics',
  code: 'B8-060',
  group: 'comms8',
  order: 1404,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/comms/delivery-analytics',
  name: 'Delivery and read analytics: what people actually read, by notification type',
  summary:
    'For the last N days (default 30): per type, notifications sent, read share, and e-mail outcomes (delivered, queued, skipped, held by quiet hours, failed). Read time is not recorded by the platform, so only the read share is reported. Types with a low read share are candidates for fewer or shorter messages.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'type', label: 'Type' },
    { key: 'sent', label: 'Sent' },
    { key: 'readPct', label: 'Read %' },
    { key: 'emailDelivered', label: 'E-mail delivered' },
    { key: 'emailOther', label: 'E-mail not delivered' },
  ],
  run(ctx, r) {
    const since = Date.now() - Math.max(1, Math.min(365, Number(r.query.days) || 30)) * 86400000;
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
      const x = m.get(n.type) || { type: n.type, sent: 0, read: 0, ed: 0, eo: 0 };
      x.sent++;
      if (n.read) x.read++;
      if (n.emailStatus === 'delivered') x.ed++;
      else if ((n.channels?.email && n.channels.email !== 'skipped') || n.emailStatus) x.eo++;
      m.set(n.type, x);
    }
    const rows = [...m.values()]
      .map(x => ({
        type: x.type,
        sent: x.sent,
        readPct: pct(x.read, x.sent),
        emailDelivered: x.ed,
        emailOther: x.eo,
      }))
      .sort((a, b) => b.sent - a.sent);
    return { rows, summary: `${rows.length} notification type(s).` };
  },
});
