// B9-015: students who attended every counted class of a cohort in a range (minimum number of classes required).
import { rpt, needCohortId, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'perfect-attendance',
  code: 'B9-015',
  group: 'attend9',
  order: 2015,
  path: '/api/v1/b9/attend/perfect',
  name: 'Perfect attendance roll: students with no absence in the period',
  summary:
    'A student is on the roll when every counted class (present, late, left early or absent) in the period was attended and there are at least the chosen number of counted classes (default 5). Excused classes do not count either way.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minClasses', label: 'Minimum classes', type: 'number', default: 5, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'attended', label: 'Attended' },
    { key: 'excused', label: 'Excused' },
    { key: 'lates', label: 'Late arrivals' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      min = clamp(r.query.minClasses, 5, 1, 200);
    const M = ctx.kit.matrix({ cohortId: id });
    const rows = [];
    for (const u of M.students) {
      const rt = M.rate(u);
      if (rt.counted < min || rt.attended !== rt.counted) continue;
      let ex = 0,
        lt = 0;
      for (const s of M.sessions) {
        const st = M.status(s.id, u);
        if (st === 'excused') ex++;
        if (st === 'late') lt++;
      }
      rows.push({ student: ctx.kit.userName(u), attended: rt.attended, excused: ex, lates: lt });
    }
    rows.sort((a, b) => b.attended - a.attended);
    return {
      rows,
      summary: `${rows.length} student(s) with perfect attendance over ${M.sessions.length} class(es).`,
    };
  },
});
