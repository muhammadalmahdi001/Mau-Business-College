// B5-007: per quiz, students whose score is far above or below the rest of the cohort (z-score).
import { svc, get, tbl, F, zscores, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'quiz-zscore-outliers',
  code: 'B5-007',
  group: 'learners2',
  order: 306,
  who: ['trainer', 'admin'],
  name: 'Quiz outliers: students more than N standard deviations from the cohort',
  summary:
    'For each quiz with at least 5 submissions, converts each score % to a z-score and lists those at or beyond the threshold (default 1.5). Low outliers need help; high outliers may need extension work or a closer look.',
  actions: [
    get(
      'Outliers',
      '/api/v1/b5/learners/quiz-outliers',
      tbl('rows', 'quiz|Quiz', 'name|Student', 'pct|Score %', 'z|z-score', 'dir|Direction'),
      { fields: [F.cohort({}), F.num('z', 'Threshold |z|', 1.5)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/quiz-outliers', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', z: 'num:0.5..4?' });
      ctx.kit.needCohort(r, b.cohortId);
      const th = b.z ?? 1.5;
      const sids = new Set(ctx.kit.endedSessions({ cohortId: b.cohortId }).map(s => s.id));
      const rows = [];
      for (const q of ctx.db.t('quizzes').where(q => sids.has(q.sessionId))) {
        const at = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt && a.max > 0);
        if (at.length < 5) continue;
        const pct = at.map(a => (100 * a.score) / a.max);
        const z = zscores(pct);
        at.forEach((a, i) => {
          if (z[i] !== null && Math.abs(z[i]) >= th)
            rows.push({
              quiz: q.title,
              name: ctx.kit.userName(a.userId),
              pct: r1(pct[i]),
              z: r1(z[i], 2),
              dir: z[i] < 0 ? 'below' : 'above',
            });
        });
      }
      return { threshold: th, rows: rows.sort((a, c) => a.z - c.z) };
    });
  },
});
