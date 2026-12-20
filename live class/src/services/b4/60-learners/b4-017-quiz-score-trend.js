// B4-017: slope of a student's quiz percentage over successive quizzes (improving or slipping).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'quiz-score-trend',
  code: 'B4-017',
  group: 'learners',
  order: 226,
  who: ['trainer', 'admin', 'student'],
  name: 'Quiz score trend: regression slope across a student’s quizzes',
  summary:
    'Least-squares slope of quiz % against quiz order (by submission time) for students with 3+ quizzes: ≥ +3 points per quiz improving, ≤ −3 slipping. Complements B3-089 (first vs latest). Students see only themselves.',
  actions: [
    get(
      'Trend',
      '/api/v1/b4/learners/quiz-trend',
      tbl(
        'students',
        'name|Student',
        'quizzes|Quizzes',
        'firstPct|First %|pct',
        'lastPct|Latest %|pct',
        'slope|Slope (pts/quiz)',
        'trend|Trend',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/quiz-trend',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const sids = new Set(D.endedOf(b.cohortId).map(s => s.id));
        const by = new Map();
        for (const a of ctx.db
          .t('quiz_attempts')
          .where(
            a => a.submittedAt && a.max > 0 && sids.has(a.sessionId) && (!only || only.includes(a.userId)),
          )
          .sort((x, y) => x.submittedAt - y.submittedAt))
          (by.get(a.userId) || by.set(a.userId, []).get(a.userId)).push((100 * a.score) / a.max);
        const rows = [];
        for (const [u, v] of by) {
          if (v.length < 3) continue;
          const lr = stats.linreg(
            v.map((_, i) => i),
            v,
          );
          const sl = lr ? lr.slope : 0;
          rows.push({
            name: ctx.kit.userName(u),
            quizzes: v.length,
            firstPct: stats.round(v[0], 1),
            lastPct: stats.round(v[v.length - 1], 1),
            slope: stats.round(sl, 2),
            trend: sl >= 3 ? 'improving' : sl <= -3 ? 'slipping' : 'flat',
          });
        }
        return { students: rows.sort((a, c) => a.slope - c.slope) };
      },
    );
  },
});
