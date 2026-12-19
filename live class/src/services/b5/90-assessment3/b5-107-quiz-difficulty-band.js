// B5-107: classifies each quiz as too easy, in band or too hard from its mean score against a target band.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'quiz-difficulty-band',
  code: 'B5-107',
  group: 'assessment3',
  order: 501,
  who: ['trainer', 'admin'],
  name: 'Quiz difficulty band: too easy, right, too hard',
  summary:
    'Mean score % of submitted attempts for each quiz of a cohort (at least 5 attempts) compared with a target band (default 55–85%). Also shows the share of students scoring 100% and under 30%, which a healthy quiz keeps small.',
  actions: [
    get(
      'Classify',
      '/api/v1/b5/assessment/difficulty-band',
      tbl(
        'rows',
        'quiz|Quiz',
        'n|Attempts',
        'mean|Mean %',
        'perfect|100% share %',
        'low|Under 30% share %',
        'verdict|Verdict',
      ),
      { fields: [F.cohort({}), F.num('lo', 'Band low %', 55), F.num('hi', 'Band high %', 85)] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/assessment/difficulty-band',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', lo: 'num:0..100?', hi: 'num:0..100?' });
        ctx.kit.needCohort(r, b.cohortId);
        const lo = b.lo ?? 55,
          hi = b.hi ?? 85;
        const rows = [];
        for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
          for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id)) {
            const p = ctx.db
              .t('quiz_attempts')
              .where(a => a.quizId === q.id && a.submittedAt && a.max > 0)
              .map(a => (100 * a.score) / a.max);
            if (p.length < 5) continue;
            const m = p.reduce((x, y) => x + y, 0) / p.length;
            rows.push({
              quiz: q.title,
              n: p.length,
              mean: r1(m),
              perfect: r1((100 * p.filter(x => x >= 99.99).length) / p.length),
              low: r1((100 * p.filter(x => x < 30).length) / p.length),
              verdict: m > hi ? 'too easy' : m < lo ? 'too hard' : 'in band',
            });
          }
        return { band: [lo, hi], rows };
      },
    );
  },
});
