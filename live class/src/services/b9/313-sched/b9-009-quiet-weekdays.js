// B9-009: weekdays (Mon–Fri, not holidays) in a range on which no class of any cohort the caller can see is planned.
import { rpt, cohortsOf, lp, clamp, nowOf } from '../../../lib/b9.js';
export default rpt({
  id: 'quiet-weekdays',
  code: 'B9-009',
  group: 'sched9',
  order: 2009,
  path: '/api/v1/b9/sched/quiet-weekdays',
  name: 'Quiet weekdays: working days with nothing planned for a cohort',
  summary:
    'For one cohort, lists every Monday–Friday in the next N days that is not a public holiday and has no non-cancelled class, so empty days can be filled or confirmed as intentional.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'days', label: 'Days ahead', type: 'number', default: 28, optional: true },
  ],
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'dow', label: 'Weekday' },
  ],
  run(ctx, r) {
    const id = r.query.cohortId;
    if (!id || !ctx.portal.cohort(id)) throw new ctx.HttpError(400, 'unknown_cohortId');
    ctx.kit.needCohort(r, id);
    const now = nowOf(r),
      days = clamp(r.query.days, 28, 1, 120);
    const busy = new Set(
      ctx.db
        .t('sessions')
        .where(s => s.status !== 'cancelled' && ctx.kit.cls(s)?.cohortId === id)
        .map(s => lp(s.plannedStart).key),
    );
    const rows = [];
    for (let d = 0; d < days; d++) {
      const p = lp(now + d * 86400000);
      if (p.wd === 0 || p.wd === 6 || busy.has(p.key) || ctx.b3.holidays.isHoliday(p.key)) continue;
      rows.push({ day: p.key, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][p.wd] });
    }
    return { rows, summary: `${rows.length} quiet working day(s) in ${days} days.` };
  },
});
