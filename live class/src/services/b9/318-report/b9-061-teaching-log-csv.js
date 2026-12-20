// B9-061: one CSV row per ended class taught by a trainer: date, class, cohort, planned and actual minutes, attendees.
import { exportSvc, endedOf, mine, lp, clamp, startOf, endOf } from '../../../lib/b9.js';
export default exportSvc({
  id: 'teaching-log-csv',
  code: 'B9-061',
  order: 2061,
  path: '/api/v1/b9/reports/teaching-log',
  file: 'teaching-log.csv',
  name: 'Teaching log CSV: every class delivered, one line each',
  summary:
    'A line per ended class in the date range: date, class, cohort, planned minutes, actual minutes, number attended and whether a substitute taught. Trainers see their own classes; admins all. Used for portfolio evidence and contract hours.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 90, optional: true }],
  cols: [
    { key: 'date', label: 'Date' },
    { key: 'title', label: 'Class' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'planned', label: 'Planned min' },
    { key: 'actual', label: 'Actual min' },
    { key: 'attended', label: 'Attended' },
    { key: 'sub', label: 'Substitute' },
  ],
  build(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 90, 1, 1500) * 86400000;
    const rows = endedOf(ctx, { since })
      .filter(s => mine(ctx, r, s))
      .map(s => [
        lp(startOf(s)).key,
        ctx.kit.cls(s).title,
        ctx.kit.cls(s).cohortId,
        Math.round((s.plannedEnd - s.plannedStart) / 60000),
        Math.round((endOf(s) - startOf(s)) / 60000),
        ctx.kit.attendanceOf(s.id).filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))).length,
        s.substituteLeadId ? 'yes' : 'no',
      ]);
    return { head: ['date', 'class', 'cohort', 'planned_min', 'actual_min', 'attended', 'substitute'], rows };
  },
});
