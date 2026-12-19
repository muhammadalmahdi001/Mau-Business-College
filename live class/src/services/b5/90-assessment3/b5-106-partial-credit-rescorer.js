// B5-106: rescoring of multi-answer questions with partial credit (right picks minus wrong picks, floored at zero) beside the stored all-or-nothing score.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'partial-credit-rescorer',
  code: 'B5-106',
  group: 'assessment3',
  order: 500,
  who: ['trainer', 'admin'],
  name: 'Partial-credit rescorer for multi-answer questions',
  summary:
    'For a quiz with at least one question that has more than one correct option: credit = max(0, correct picks − wrong picks) ÷ number of correct options × the question’s points. Shows each student’s stored score and the partial-credit score. Read-only: nothing is overwritten; a quiz with only single-answer questions says so.',
  actions: [
    get(
      'Rescore',
      '/api/v1/b5/assessment/partial-credit',
      tbl(
        'rows',
        'name|Student',
        'stored|Stored score',
        'partial|Partial-credit score',
        'gain|Gain',
        'max|Max',
      ),
      { fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/assessment/partial-credit',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { quizId: 'str:1..64' });
        const q = ctx.db.t('quizzes').get(b.quizId);
        ctx.kit.need(q, 404, 'quiz_not_found');
        const s = ctx.db.t('sessions').get(q.sessionId);
        ctx.kit.need(s && ctx.kit.mineOrAdmin(r, s), 403, 'not_your_quiz');
        const multi = (q.questions || []).filter(x => Array.isArray(x.correct) && x.correct.length > 1);
        if (!multi.length)
          return {
            multiQuestions: 0,
            rows: [],
            note: 'This quiz has no multi-answer questions, so partial credit does not apply.',
          };
        const rows = ctx.db
          .t('quiz_attempts')
          .where(a => a.quizId === q.id && a.submittedAt)
          .map(a => {
            let extra = 0;
            for (const x of multi) {
              const picks = [].concat(a.answers?.[x.id] || []);
              const hit = picks.filter(p => x.correct.includes(p)).length,
                bad = picks.length - hit;
              const full = picks.length === x.correct.length && hit === x.correct.length;
              const pc = (Math.max(0, hit - bad) / x.correct.length) * (x.points ?? 1);
              extra += full ? 0 : pc;
            }
            return {
              name: ctx.kit.userName(a.userId),
              stored: a.score,
              partial: Math.round((a.score + extra) * 100) / 100,
              gain: Math.round(extra * 100) / 100,
              max: a.max,
            };
          })
          .sort((a, c) => c.gain - a.gain);
        return { multiQuestions: multi.length, rows, studentsGaining: rows.filter(x => x.gain > 0).length };
      },
    );
  },
});
