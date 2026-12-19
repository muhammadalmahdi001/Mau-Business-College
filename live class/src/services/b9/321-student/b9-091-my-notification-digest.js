// B9-091: unread notifications of the signed-in person grouped by type with the oldest age.
import { rpt, round } from '../../../lib/b9.js';
export default rpt({
  id: 'my-notification-digest',
  code: 'B9-091',
  group: 'student9',
  order: 2091,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/notification-digest',
  name: 'My notification digest: what is waiting unread, grouped',
  summary:
    'The caller’s own unread notifications grouped by type with the count, the newest title and the age in hours of the oldest, so one glance replaces scrolling a long list. Never shows anyone else’s notifications, whatever the role.',
  cols: [
    { key: 'type', label: 'Type' },
    { key: 'count', label: 'Unread' },
    { key: 'newest', label: 'Newest' },
    { key: 'oldestHours', label: 'Oldest (h)' },
  ],
  run(ctx, r) {
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.userId === r.user.id && !n.read)) {
      const o = m.get(n.type) || m.set(n.type, { c: 0, nt: '', t: 0, old: Infinity }).get(n.type);
      o.c++;
      if (n.createdAt > o.t) {
        o.t = n.createdAt;
        o.nt = n.title;
      }
      o.old = Math.min(o.old, n.createdAt);
    }
    const rows = [...m]
      .map(([t, o]) => ({
        type: t,
        count: o.c,
        newest: o.nt,
        oldestHours: round((Date.now() - o.old) / 3600000, 1),
      }))
      .sort((a, b) => b.count - a.count);
    return { rows, summary: `${rows.reduce((a, x) => a + x.count, 0)} unread in ${rows.length} group(s).` };
  },
});
