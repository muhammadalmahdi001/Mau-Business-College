// B4-001: Pearson correlation between each student's attendance rate and quiz average across a cohort (does turning up translate into results?).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'attendance-quiz-correlation',
  code: 'B4-001',
  group: 'learners',
  order: 210,
  who: ['trainer', 'admin', 'student'],
  name: 'Attendance–quiz correlation: Pearson r of attendance rate vs quiz average per cohort',
  summary:
    'Pearson r between attendance % and mean quiz % for students with at least one counted class and one quiz. Needs 5+ students. Correlation is not causation. Students see only the cohort r and their own point.',
  actions: [
    get(
      'Correlate',
      '/api/v1/b4/learners/attendance-quiz',
      tbl('points', 'name|Student', 'attPct|Attendance %|pct', 'quizPct|Quiz %|pct'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/attendance-quiz',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId }),
          Q = D.quizPct(M.sessions.map(s => s.id));
        const pts = [];
        for (const u of M.students) {
          const rt = M.rate(u),
            q = Q.get(u);
          if (rt.pct === null || !q) continue;
          pts.push({ userId: u, name: ctx.kit.userName(u), attPct: rt.pct, quizPct: q.pct });
        }
        const rr =
          pts.length >= 5
            ? stats.pearson(
                pts.map(p => p.attPct),
                pts.map(p => p.quizPct),
              )
            : null;
        const a = rr === null ? null : Math.abs(rr);
        const band =
          rr === null
            ? 'not enough students (need 5+) or no variation'
            : (a < 0.2 ? 'negligible' : a < 0.4 ? 'weak' : a < 0.6 ? 'moderate' : 'strong') +
              (rr < 0 ? ' negative' : ' positive');
        return {
          r: rr === null ? null : stats.round(rr, 3),
          n: pts.length,
          band,
          verdict: `r = ${rr === null ? 'n/a' : stats.round(rr, 2)} over ${pts.length} students: ${band}.`,
          points: (only ? pts.filter(p => only.includes(p.userId)) : pts).map(({ userId, ...x }) => x),
        };
      },
    );
  },
});
