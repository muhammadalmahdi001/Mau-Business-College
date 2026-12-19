// B9-006: how far ahead each trainer books classes: median lead time in days and the share booked under 24 hours ahead.
import { rpt, mine, median, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'booking-lead-time',
  code: 'B9-006',
  group: 'sched9',
  order: 2006,
  path: '/api/v1/b9/sched/lead-time',
  name: 'Booking lead time: how far ahead each trainer schedules',
  summary:
    'Lead time is the gap between creating a session and its planned start. Per trainer the median in days, the shortest, and the share created less than 24 hours before the start are shown for sessions planned in the look-back window. Short notice is hard on students who live far from campus.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 120, optional: true }],
  cols: [
    { key: 'trainer', label: 'Trainer' },
    { key: 'sessions', label: 'Sessions' },
    { key: 'medianDays', label: 'Median lead (days)' },
    { key: 'minHours', label: 'Shortest (h)' },
    { key: 'under24Pct', label: 'Under 24 h (%)' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 120, 1, 3650) * 86400000;
    const by = new Map();
    for (const s of ctx.db
      .t('sessions')
      .where(s => s.plannedStart >= since && s.createdAt && !['cancelled'].includes(s.status))) {
      const c = ctx.kit.cls(s);
      if (!c || c.drill || !mine(ctx, r, s)) continue;
      const id = ctx.kit.leadIdOf(s);
      (by.get(id) || by.set(id, []).get(id)).push(s.plannedStart - s.createdAt);
    }
    const rows = [...by]
      .map(([id, a]) => ({
        trainer: ctx.kit.userName(id),
        sessions: a.length,
        medianDays: round(median(a) / 86400000, 1),
        minHours: round(Math.min(...a) / 3600000, 1),
        under24Pct: round((100 * a.filter(x => x < 86400000).length) / a.length, 1),
      }))
      .sort((a, b) => b.under24Pct - a.under24Pct);
    return { rows, summary: `${rows.length} trainer(s).` };
  },
});
