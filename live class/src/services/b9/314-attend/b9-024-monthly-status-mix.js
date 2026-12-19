// B9-024: per month, the mix of present / late / left early / excused / absent records of a cohort.
import { rpt, needCohortId, startOf, pctOf, lp } from '../../../lib/b9.js';
export default rpt({
  id: 'monthly-status-mix',
  code: 'B9-024',
  group: 'attend9',
  order: 2024,
  path: '/api/v1/b9/attend/monthly-mix',
  name: 'Monthly status mix: how a cohort’s attendance statuses change month by month',
  summary:
    'Counts every attendance record of the cohort’s ended classes by the month of the class and by effective status and shows each status as a percentage of that month’s records. Useful for spotting a month where excused or late records suddenly grow.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'month', label: 'Month' },
    { key: 'records', label: 'Records' },
    { key: 'presentPct', label: 'Present (%)' },
    { key: 'latePct', label: 'Late (%)' },
    { key: 'leftPct', label: 'Left early (%)' },
    { key: 'excusedPct', label: 'Excused (%)' },
    { key: 'absentPct', label: 'Absent (%)' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r);
    const by = new Map();
    for (const s of ctx.kit.endedSessions({ cohortId: id })) {
      const m = lp(startOf(s)).key.slice(0, 7);
      const o = by.get(m) || by.set(m, { n: 0 }).get(m);
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const st = ctx.kit.statusOf(a);
        o[st] = (o[st] || 0) + 1;
        o.n++;
      }
    }
    const rows = [...by]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([m, o]) => ({
        month: m,
        records: o.n,
        presentPct: pctOf(o.present || 0, o.n),
        latePct: pctOf(o.late || 0, o.n),
        leftPct: pctOf(o.left_early || 0, o.n),
        excusedPct: pctOf(o.excused || 0, o.n),
        absentPct: pctOf(o.absent || 0, o.n),
      }));
    return { rows, summary: `${rows.length} month(s).` };
  },
});
