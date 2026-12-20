// B9-050: people with a large pile of unread notifications and the age of the oldest unread one.
import { rpt, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'unread-backlog',
  code: 'B9-050',
  group: 'comms9',
  order: 2050,
  who: ['admin'],
  path: '/api/v1/b9/comms/unread-backlog',
  name: 'Unread backlog: people drowning in unread notifications',
  summary:
    'Per active user the number of unread notifications and the age in days of the oldest. Users above the threshold (default 20 unread) are listed. A very large pile means important notices (cancellations, reschedules) are being buried and the person may need the daily digest or fewer types.',
  fields: [{ name: 'minUnread', label: 'At least unread', type: 'number', default: 20, optional: true }],
  cols: [
    { key: 'name', label: 'Person' },
    { key: 'role', label: 'Role' },
    { key: 'unread', label: 'Unread' },
    { key: 'oldestDays', label: 'Oldest (days)' },
    { key: 'topType', label: 'Most common type' },
  ],
  run(ctx, r) {
    const min = clamp(r.query.minUnread, 20, 1, 100000),
      now = Date.now();
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => !n.read))
      (m.get(n.userId) || m.set(n.userId, []).get(n.userId)).push(n);
    const rows = [];
    for (const [u, l] of m) {
      if (l.length < min) continue;
      const t = {};
      for (const n of l) t[n.type] = (t[n.type] || 0) + 1;
      const usr = ctx.db.t('users').get(u);
      rows.push({
        name: usr?.name || u,
        role: usr?.role || '?',
        unread: l.length,
        oldestDays: Math.floor((now - Math.min(...l.map(x => x.createdAt))) / 86400000),
        topType: Object.entries(t).sort((a, b) => b[1] - a[1])[0][0],
      });
    }
    rows.sort((a, b) => b.unread - a.unread);
    return { rows, summary: `${rows.length} person(s) with ${min}+ unread.` };
  },
});
