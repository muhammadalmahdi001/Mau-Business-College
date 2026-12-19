// B9-057: one CSV row per student of a cohort: classes counted, attendance %, absences, lates, quiz mean and last attended date.
import {
  exportSvc,
  needCohortId,
  studentsOf,
  quizzesOf,
  attemptsOf,
  avg,
  round,
  startOf,
  lp,
} from '../../../lib/b9.js';
export default exportSvc({
  id: 'cohort-roll-csv',
  code: 'B9-057',
  order: 2057,
  path: '/api/v1/b9/reports/cohort-roll',
  file: 'cohort-roll.csv',
  name: 'Cohort roll CSV: attendance and quiz summary per student',
  summary:
    'One row per enrolled student: counted classes, attended, attendance %, absences, late arrivals, quiz attempts, quiz mean % and the date of the last class attended. The CSV carries a SHA-256 header and is recorded in the ledger. It is a working summary, not an official grade sheet.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'counted', label: 'Counted' },
    { key: 'attendedPct', label: 'Attended %' },
    { key: 'absent', label: 'Absent' },
    { key: 'late', label: 'Late' },
    { key: 'quizMean', label: 'Quiz mean %' },
    { key: 'last', label: 'Last attended' },
  ],
  build(ctx, r) {
    const id = needCohortId(ctx, r),
      M = ctx.kit.matrix({ cohortId: id });
    const sc = new Map();
    for (const q of quizzesOf(ctx, { cohortId: id }))
      for (const a of attemptsOf(ctx, q))
        (sc.get(a.userId) || sc.set(a.userId, []).get(a.userId)).push((100 * a.score) / a.max);
    const rows = studentsOf(ctx, id).map(u => {
      const rt = M.rate(u);
      let ab = 0,
        lt = 0,
        last = null;
      for (const s of M.sessions) {
        const st = M.status(s.id, u);
        if (st === 'absent') ab++;
        if (st === 'late') lt++;
        if (ctx.kit.ATTENDED.includes(st)) last = startOf(s);
      }
      const q = sc.get(u) || [];
      return [
        ctx.kit.userName(u),
        rt.counted,
        rt.pct,
        ab,
        lt,
        q.length ? round(avg(q), 1) : null,
        last ? lp(last).key : '',
      ];
    });
    return {
      head: ['student', 'counted', 'attended_pct', 'absent', 'late', 'quiz_mean_pct', 'last_attended'],
      rows,
      summary: `${rows.length} student(s) in ${M.sessions.length} class(es).`,
    };
  },
});
