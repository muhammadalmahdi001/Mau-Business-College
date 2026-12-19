// B5-002: current and longest run of consecutive absences per student (excused and unrecorded classes neither extend nor break a run).
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'absence-run-lengths',
  code: 'B5-002',
  group: 'learners2',
  order: 301,
  who: ['trainer', 'admin'],
  name: 'Absence runs: current and longest consecutive absences per student',
  summary:
    'Walks each student’s classes oldest to newest. “Absent” extends the run; present, late or left-early ends it; excused or unrecorded classes are skipped. Students whose current run reaches the threshold are flagged.',
  actions: [
    get(
      'Runs',
      '/api/v1/b5/learners/absence-runs',
      tbl(
        'rows',
        'name|Student',
        'current|Current run',
        'longest|Longest run',
        'absent|Total absent',
        'flag|Flag|bool',
      ),
      { fields: [F.cohort({}), F.num('min', 'Flag when current run ≥', 3)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/absence-runs', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', min: 'int:1..50?' });
      ctx.kit.needCohort(r, b.cohortId);
      const min = b.min ?? 3;
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const rows = M.students
        .map(u => {
          let cur = 0,
            best = 0,
            tot = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, u);
            if (st === 'absent') {
              cur++;
              tot++;
              best = Math.max(best, cur);
            } else if (ctx.kit.ATTENDED.includes(st)) cur = 0;
          }
          return { name: ctx.kit.userName(u), current: cur, longest: best, absent: tot, flag: cur >= min };
        })
        .sort((a, c) => c.current - a.current || c.longest - a.longest);
      return { min, rows, flagged: rows.filter(x => x.flag).length };
    });
  },
});
