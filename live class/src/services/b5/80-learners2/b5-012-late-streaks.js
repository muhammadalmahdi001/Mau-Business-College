// B5-012: longest and current streak of consecutive late arrivals per student.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'late-streaks',
  code: 'B5-012',
  group: 'learners2',
  order: 311,
  who: ['trainer', 'admin'],
  name: 'Late streaks: consecutive late arrivals per student',
  summary:
    'A streak continues through consecutive attended classes whose status is “late”; arriving on time or being absent ends it. Students on a current streak of 3 or more are flagged for a conversation about transport, data or schedule.',
  actions: [
    get(
      'Streaks',
      '/api/v1/b5/learners/late-streaks',
      tbl(
        'rows',
        'name|Student',
        'current|Current streak',
        'longest|Longest streak',
        'lates|Total late',
        'flag|Flag|bool',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/late-streaks', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const rows = M.students
        .map(u => {
          let cur = 0,
            best = 0,
            n = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, u);
            if (st === 'late') {
              cur++;
              n++;
              best = Math.max(best, cur);
            } else if (st === 'present' || st === 'left_early' || st === 'absent') cur = 0;
          }
          return { name: ctx.kit.userName(u), current: cur, longest: best, lates: n, flag: cur >= 3 };
        })
        .filter(x => x.lates > 0)
        .sort((a, c) => c.current - a.current || c.longest - a.longest);
      return { rows };
    });
  },
});
