// B9-054: classes that generated the most notifications per attendee.
import { rpt, round, clamp, mine } from '../../../lib/b9.js';
export default rpt({
  id: 'noisy-classes',
  code: 'B9-054',
  group: 'comms9',
  order: 2054,
  path: '/api/v1/b9/comms/noisy-classes',
  name: 'Noisy classes: sessions that cause the most notifications',
  summary:
    'Counts notifications tied to each session and divides by its audience size. A class that produces many messages per person (repeated reschedules, corrections, reminders) is annoying students, and the list shows which types dominate it.',
  fields: [
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 30, optional: true },
    { name: 'top', label: 'How many', type: 'number', default: 15, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'notifications', label: 'Notifications' },
    { key: 'audience', label: 'Audience' },
    { key: 'perPerson', label: 'Per person' },
    { key: 'topTypes', label: 'Main types' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 30, 1, 365) * 86400000,
      top = clamp(r.query.top, 15, 1, 100);
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since && n.sessionId)) {
      const o = m.get(n.sessionId) || m.set(n.sessionId, { n: 0, u: new Set(), t: {} }).get(n.sessionId);
      o.n++;
      o.u.add(n.userId);
      o.t[n.type] = (o.t[n.type] || 0) + 1;
    }
    const rows = [];
    for (const [sid, o] of m) {
      const s = ctx.db.t('sessions').get(sid);
      if (!s || !mine(ctx, r, s)) continue;
      rows.push({
        title: ctx.kit.cls(s)?.title,
        notifications: o.n,
        audience: o.u.size,
        perPerson: round(o.n / o.u.size, 2),
        topTypes: Object.entries(o.t)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([k, v]) => `${k} ×${v}`)
          .join(', '),
      });
    }
    rows.sort((a, b) => b.perPerson - a.perPerson);
    return {
      rows: rows.slice(0, top),
      summary: `${rows.length} class(es) with notifications; top ${Math.min(top, rows.length)} shown.`,
    };
  },
});
