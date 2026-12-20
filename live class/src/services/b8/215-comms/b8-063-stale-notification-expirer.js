// B8-063: unread reminders about classes that are already over are marked stale so they stop competing for attention.
import { watched } from '../../../lib/b8.js';
export default watched({
  id: 'stale-notification-expirer',
  code: 'B8-063',
  group: 'comms8',
  order: 1407,
  path: '/api/v1/b8/comms/stale',
  name: 'Stale-notification expirer: reminders that no longer matter',
  summary:
    'An unread notification of a reminder, starting-soon, join, break or poll type whose class ended more than 2 hours ago is flagged stale with the time. Nothing is deleted and mandatory notices are never flagged; the priority ranker ignores stale items. Counts per type are listed.',
  fields: [
    { name: 'afterHours', label: 'Class ended more than (h)', type: 'number', default: 2, optional: true },
  ],
  cols: [
    { key: 'type', label: 'Type' },
    { key: 'stale', label: 'Stale now' },
  ],
  run(ctx, r) {
    const after = Math.max(0, Number(r.query.afterHours ?? 2)) * 3600000,
      now = Date.now();
    const c = {};
    for (const n of ctx.db
      .t('notifications')
      .where(
        n =>
          !n.read &&
          !n.stale &&
          n.sessionId &&
          /reminder|starting|soon|join|break|poll|readiness|hand_waiting/.test(n.type) &&
          !/cancel|resched/.test(n.type),
      )) {
      const s = ctx.db.t('sessions').get(n.sessionId);
      if (
        !s ||
        !(s.actualEnd || s.plannedEnd) ||
        now - (s.actualEnd || s.plannedEnd) < after ||
        !['ended', 'archived', 'cancelled'].includes(s.status)
      )
        continue;
      if (r.system) ctx.db.t('notifications').update(n.id, { stale: true, staleAt: now });
      c[n.type] = (c[n.type] || 0) + 1;
    }
    const rows = Object.entries(c).map(([type, stale]) => ({ type, stale }));
    return { rows, summary: `${rows.reduce((x, y) => x + y.stale, 0)} stale notification(s).` };
  },
});
