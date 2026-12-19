// B5-108: attempts completed implausibly fast with a score near chance — likely guessing, not reading.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'rapid-guess-detector',
  code: 'B5-108',
  group: 'assessment3',
  order: 502,
  who: ['trainer', 'admin'],
  name: 'Rapid-guess detector: fast completion with chance-level scores',
  summary:
    'Seconds per question = (submitted − started) ÷ number of questions. An attempt is flagged when that is under the limit (default 4 s) and the score is at most 1.3× the expected score from pure guessing (1 ÷ options). A flag is a prompt for a conversation, not proof.',
  actions: [
    get(
      'Detect',
      '/api/v1/b5/assessment/rapid-guess',
      tbl(
        'rows',
        'quiz|Quiz',
        'name|Student',
        'secPerQ|Sec per question',
        'pct|Score %',
        'chancePct|Chance %',
      ),
      { fields: [F.cohort({}), F.num('sec', 'Seconds per question under', 4)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/assessment/rapid-guess', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', sec: 'num:0.5..60?' });
      ctx.kit.needCohort(r, b.cohortId);
      const lim = b.sec ?? 4;
      const rows = [];
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
        for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id)) {
          const n = (q.questions || []).length;
          if (n < 3) continue;
          const chance =
            q.questions.reduce((a, x) => a + 1 / Math.max(2, (x.options || []).length || 4), 0) / n;
          for (const a of ctx.db
            .t('quiz_attempts')
            .where(a => a.quizId === q.id && a.submittedAt && a.startedAt && a.max > 0)) {
            const per = (a.submittedAt - a.startedAt) / 1000 / n;
            const pct = a.score / a.max;
            if (per < lim && pct <= chance * 1.3)
              rows.push({
                quiz: q.title,
                name: ctx.kit.userName(a.userId),
                secPerQ: r1(per),
                pct: r1(100 * pct),
                chancePct: r1(100 * chance),
              });
          }
        }
      return { limitSec: lim, rows: rows.sort((a, c) => a.secPerQ - c.secPerQ) };
    });
  },
});
