// B4-014: who consistently finishes quizzes far faster or slower than the class median, across several quizzes.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'quiz-pacing-profile',
  code: 'B4-014',
  group: 'learners',
  order: 223,
  name: 'Quiz pacing profile: rushed / steady / slow across quizzes',
  summary:
    'For each submitted attempt, time taken ÷ that quiz’s median time. A student’s profile is the mean ratio over 2+ quizzes: under 0.5 rushed, over 1.5 slow. Pattern across quizzes, not a verdict on one attempt (B3-086 covers single-attempt anomalies). Staff only.',
  actions: [
    get(
      'Profile',
      '/api/v1/b4/learners/quiz-pacing',
      tbl(
        'students',
        'name|Student',
        'quizzes|Quizzes',
        'meanRatio|Mean time ratio',
        'meanScorePct|Mean score|pct',
        'profile|Profile',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/learners/quiz-pacing', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const sids = new Set(D.endedOf(b.cohortId).map(s => s.id));
      const byQuiz = new Map();
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.submittedAt && a.startedAt && sids.has(a.sessionId)))
        (byQuiz.get(a.quizId) || byQuiz.set(a.quizId, []).get(a.quizId)).push(a);
      const per = new Map();
      for (const list of byQuiz.values()) {
        if (list.length < 5) continue;
        const med = stats.median(list.map(a => a.submittedAt - a.startedAt));
        if (!med) continue;
        for (const a of list) {
          const x = per.get(a.userId) || { ratio: [], score: [] };
          x.ratio.push((a.submittedAt - a.startedAt) / med);
          if (a.max) x.score.push((100 * a.score) / a.max);
          per.set(a.userId, x);
        }
      }
      return {
        students: [...per]
          .filter(([, x]) => x.ratio.length >= 2)
          .map(([u, x]) => {
            const m = stats.mean(x.ratio);
            return {
              name: ctx.kit.userName(u),
              quizzes: x.ratio.length,
              meanRatio: stats.round(m, 2),
              meanScorePct: stats.round(stats.mean(x.score), 1),
              profile: m < 0.5 ? 'rushed' : m > 1.5 ? 'slow' : 'steady',
            };
          })
          .sort((a, c) => a.meanRatio - c.meanRatio),
        note: 'Only quizzes with 5+ submitted attempts are used.',
      };
    });
  },
});
