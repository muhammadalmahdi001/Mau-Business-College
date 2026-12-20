// B9-020: Wilson 95% interval of each student’s attendance rate, and whether the student is certainly below a target.
import { rpt, needCohortId, wilson, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'attendance-confidence-band',
  code: 'B9-020',
  group: 'attend9',
  order: 2020,
  path: '/api/v1/b9/attend/confidence-band',
  name: 'Attendance confidence band: is a low rate real or just a small sample?',
  summary:
    'A student with 2 of 3 classes (67%) is far less certain than one with 20 of 30. The 95% Wilson interval is computed for each student; “certainly below” means even the upper end of the interval is under the target (default 75%), “possibly below” means only the point estimate is.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'target', label: 'Target (%)', type: 'number', default: 75, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'attended', label: 'Attended' },
    { key: 'counted', label: 'Counted' },
    { key: 'lowPct', label: 'Low (%)' },
    { key: 'highPct', label: 'High (%)' },
    { key: 'verdict', label: 'Verdict' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      tg = clamp(r.query.target, 75, 1, 100);
    const M = ctx.kit.matrix({ cohortId: id });
    const rows = [];
    for (const u of M.students) {
      const rt = M.rate(u);
      if (!rt.counted) continue;
      const w = wilson(rt.attended, rt.counted);
      const lo = round(100 * w.lo, 1),
        hi = round(100 * w.hi, 1);
      const verdict = hi < tg ? 'certainly below' : rt.pct < tg ? 'possibly below' : 'at or above';
      if (verdict !== 'at or above')
        rows.push({
          student: ctx.kit.userName(u),
          attended: rt.attended,
          counted: rt.counted,
          lowPct: lo,
          highPct: hi,
          verdict,
        });
    }
    rows.sort((a, b) => a.highPct - b.highPct);
    return {
      rows,
      summary: `${rows.filter(x => x.verdict === 'certainly below').length} certainly below ${tg}%, ${rows.filter(x => x.verdict === 'possibly below').length} possibly.`,
    };
  },
});
