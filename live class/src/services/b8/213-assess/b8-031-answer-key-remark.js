// B8-031: change the correct option(s) of one question: dry-run difference, then apply and rescore every attempt once.
import { multi, sget, act, round } from '../../../lib/b8.js';
import { quizFor, attemptsOf, scoreOf, maxOf } from '../../../lib/b8a.js';
const plan = (ctx, r, b) => {
  const { q, s } = quizFor(ctx, r, b.quizId);
  const it = q.questions.find(x => x.id === b.questionId);
  if (!it) throw new ctx.HttpError(404, 'question_not_found');
  const ids = [].concat(b.correct ?? []).map(String);
  if (!ids.length || !ids.every(i => it.options.some(o => String(o.id) === i)))
    throw new ctx.HttpError(400, 'correct_must_be_option_ids');
  const nq = { ...q, questions: q.questions.map(x => (x.id === it.id ? { ...x, correct: ids } : x)) };
  const pass = Number(b.passPct) || 50;
  const rows = attemptsOf(ctx, q).map(a => {
    const ns = scoreOf(nq, a.answers);
    return {
      a,
      name: ctx.kit.userName(a.userId),
      before: a.score,
      after: ns,
      flip: (100 * a.score) / a.max >= pass !== (100 * ns) / maxOf(nq) >= pass,
    };
  });
  return { q, nq, ids, rows };
};
export default multi({
  id: 'answer-key-remark',
  code: 'B8-031',
  group: 'assess8',
  order: 1203,
  name: 'Answer-key re-mark: fix a wrong key and rescore every attempt exactly once',
  summary:
    'Preview shows each student’s score before/after for the new correct option(s) and how many cross the pass mark. Apply (class lead or admin) stores the key change in the quiz history, rescores every submitted attempt and writes an audit entry; applying the same key again changes nothing.',
  actions: [
    sget(
      'Preview',
      '/api/v1/b8/assess/remark/preview',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'before', label: 'Before' },
          { key: 'after', label: 'After' },
          { key: 'flip', label: 'Pass/fail flips' },
        ],
        note: 'summary',
      },
      {
        fields: [
          { name: 'quizId', label: 'Quiz id', type: 'text' },
          { name: 'questionId', label: 'Question id', type: 'text' },
          { name: 'correct', label: 'New correct option id(s), comma separated', type: 'text' },
          { name: 'passPct', label: 'Pass mark %', type: 'number', default: 50, optional: true },
        ],
      },
    ),
    act(
      'apply',
      'Apply new key',
      'POST',
      '/api/v1/b8/assess/remark/apply',
      { type: 'kv', path: 'result' },
      {
        fields: [
          { name: 'quizId', label: 'Quiz id', type: 'text' },
          { name: 'questionId', label: 'Question id', type: 'text' },
          { name: 'correct', label: 'New correct option id(s), comma separated', type: 'text' },
        ],
        confirm: 'Rescore every attempt with this key?',
      },
    ),
  ],
  routes(ctx) {
    const norm = b => ({
      ...b,
      correct:
        typeof b.correct === 'string'
          ? b.correct
              .split(',')
              .map(x => x.trim())
              .filter(Boolean)
          : b.correct,
    });
    ctx.route('GET', '/api/v1/b8/assess/remark/preview', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const p = plan(ctx, r, norm(r.query));
      return {
        rows: p.rows.map(({ a, ...x }) => x),
        summary: `${p.rows.filter(x => x.before !== x.after).length} score(s) change, ${p.rows.filter(x => x.flip).length} cross the pass mark.`,
      };
    });
    ctx.route('POST', '/api/v1/b8/assess/remark/apply', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const p = plan(ctx, r, norm(r.body || {}));
      const it = p.q.questions.find(x => x.id === r.body.questionId);
      const same = it.correct.map(String).sort().join('|') === p.ids.slice().sort().join('|');
      if (same) return { result: { changed: 0, note: 'key already set' } };
      let n = 0;
      for (const x of p.rows) {
        if (x.before !== x.after) {
          ctx.db
            .t('quiz_attempts')
            .update(x.a.id, { score: x.after, max: maxOf(p.nq), rescoredAt: Date.now() });
          n++;
        }
      }
      ctx.db.t('quizzes').update(p.q.id, {
        questions: p.nq.questions,
        keyHistory: [
          ...(p.q.keyHistory || []),
          { at: Date.now(), by: r.user.id, questionId: it.id, from: it.correct, to: p.ids },
        ],
      });
      ctx.log.audit(
        r,
        'b8.answer_key_remark',
        { quizId: p.q.id, questionId: it.id, from: it.correct, to: p.ids, rescored: n },
        p.q.sessionId,
      );
      return { result: { changed: n, attempts: p.rows.length } };
    });
  },
});
