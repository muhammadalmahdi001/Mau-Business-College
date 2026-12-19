// B4-002: places every student in one of four quadrants by attendance vs quiz result relative to the cohort medians.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'engagement-quadrants',
  code: 'B4-002',
  group: 'learners',
  order: 211,
  name: 'Engagement quadrants: attendance × quiz position against cohort medians',
  summary:
    'Splits at the cohort median attendance % and median quiz %: steady, attending-but-struggling, capable-but-absent, disengaged. A triage aid for trainers; staff only.',
  actions: [
    get(
      'Quadrants',
      '/api/v1/b4/learners/quadrants',
      tbl('students', 'name|Student', 'attPct|Attendance %|pct', 'quizPct|Quiz %|pct', 'quadrant|Quadrant'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    const L = { SS: 'steady', AS: 'attending but struggling', CA: 'capable but absent', DI: 'disengaged' };
    ctx.route('GET', '/api/v1/b4/learners/quadrants', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const M = ctx.kit.matrix({ cohortId: b.cohortId }),
        Q = D.quizPct(M.sessions.map(s => s.id));
      const rows = [];
      for (const u of M.students) {
        const rt = M.rate(u),
          q = Q.get(u);
        if (rt.pct !== null && q) rows.push({ name: ctx.kit.userName(u), attPct: rt.pct, quizPct: q.pct });
      }
      const ma = stats.median(rows.map(x => x.attPct)),
        mq = stats.median(rows.map(x => x.quizPct));
      for (const x of rows)
        x.quadrant =
          L[
            (x.attPct >= ma ? 'S' : 'C') === 'S'
              ? x.quizPct >= mq
                ? 'SS'
                : 'AS'
              : x.quizPct >= mq
                ? 'CA'
                : 'DI'
          ];
      return {
        medianAttendance: stats.round(ma, 1),
        medianQuiz: stats.round(mq, 1),
        students: rows.sort((a, c) => a.quadrant.localeCompare(c.quadrant) || a.name.localeCompare(c.name)),
      };
    });
  },
});
