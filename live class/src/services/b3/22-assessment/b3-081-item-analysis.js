// B3-081: classical item analysis per quiz question: difficulty (p), discrimination (corrected item–rest correlation), flags for too easy / too hard / non-discriminating items. Also publishes the shared ctx.b3.assess engine used by the other assessment services.
export default {
  id: 'item-analysis',
  order: 150,
  group: 'assessment',
  codes: {
    'B3-081': [
      'B',
      'Item analysis: difficulty and corrected item–rest discrimination per quiz question',
      'needs ≥8 submitted attempts for discrimination',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Item analysis',
    summary:
      'p = share who got the item fully right. Discrimination = correlation of the item with the rest of the quiz (item removed from the total). Flags: p>0.90 too easy, p<0.20 too hard, discrimination<0.10 weak (negative = better students miss it, check the key).',
    actions: [
      {
        id: 'run',
        label: 'Analyse',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/items',
        fields: [{ name: 'quizId', label: 'Quiz id (blank = every quiz in this class)', optional: true }],
        render: {
          type: 'table',
          rows: 'items',
          cols: [
            { key: 'quiz', label: 'Quiz' },
            { key: 'qid', label: 'Q' },
            { key: 'text', label: 'Question' },
            { key: 'p', label: 'p' },
            { key: 'disc', label: 'Discrimination' },
            { key: 'n', label: 'n' },
            { key: 'flags', label: 'Flags' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const Q = () => ctx.db.t('quizzes'),
      A = () => ctx.db.t('quiz_attempts');
    const key = x => (x || []).map(String).sort().join('|');
    const isRight = (q, ans) => key([].concat(ans ?? [])) === key(q.correct);
    const quizzes = (sid, quizId) =>
      Q().where(q => q.sessionId === sid && (!quizId || q.id === quizId) && q.status !== 'draft');
    const attempts = quiz => A().where(a => a.quizId === quiz.id && a.submittedAt);
    // matrix of 0/1 per attempt per question
    const grid = quiz => {
      const at = attempts(quiz);
      return {
        attempts: at,
        rows: at.map(a => quiz.questions.map(q => (isRight(q, a.answers?.[q.id]) ? 1 : 0))),
      };
    };
    const items = quiz => {
      const g = grid(quiz),
        n = g.rows.length;
      return quiz.questions.map((q, j) => {
        const col = g.rows.map(r => r[j]);
        const p = n ? col.reduce((a, b) => a + b, 0) / n : null;
        const rest = g.rows.map(r => r.reduce((a, b) => a + b, 0) - r[j]);
        const disc = n >= 8 ? ctx.kit.stats.pearson(col, rest) : null;
        const flags = [];
        if (n >= 5 && p > 0.9) flags.push('too easy');
        if (n >= 5 && p < 0.2) flags.push('too hard');
        if (disc !== null && disc < 0.1) flags.push(disc < 0 ? 'negative: check key' : 'weak');
        return {
          quizId: quiz.id,
          quiz: quiz.title,
          qid: q.id,
          text: String(q.text).slice(0, 90),
          p: p === null ? null : ctx.kit.stats.round(p, 2),
          disc: disc === null ? null : ctx.kit.stats.round(disc, 2),
          n,
          flags: flags.join(', ') || '—',
        };
      });
    };
    ctx.b3.assess = { isRight, quizzes, attempts, grid, items, key };
    ctx.route('GET', '/api/v1/sessions/:sid/assess/items', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { quizId: 'str:1..60?' });
      const qs = quizzes(r.session.id, b.quizId);
      return { items: qs.flatMap(items), quizzes: qs.length };
    });
  },
};
