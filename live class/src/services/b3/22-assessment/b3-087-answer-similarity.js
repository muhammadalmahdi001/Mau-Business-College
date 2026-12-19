// B3-087: finds pairs of students whose wrong answers on a quiz coincide far more than chance would suggest (shared identical wrong choices on several items).
export default {
  id: 'answer-similarity',
  order: 150.6,
  group: 'assessment',
  codes: {
    'B3-087': [
      'B',
      'Answer similarity: pairs sharing improbable identical wrong answers',
      'screening signal, never proof; needs ≥6 questions',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Answer similarity',
    summary:
      'For each pair, counts items where both chose the SAME wrong answer. The chance of that is estimated from how popular that wrong answer was in the class, so a popular mistake counts for little. Pairs are listed for a human to review; sitting together or studying together also produces matches.',
    actions: [
      {
        id: 'run',
        label: 'Scan',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/similarity',
        fields: [
          {
            name: 'minShared',
            label: 'Minimum shared wrong answers',
            type: 'number',
            default: 3,
            optional: true,
          },
        ],
        render: {
          type: 'table',
          rows: 'pairs',
          cols: [
            { key: 'quiz', label: 'Quiz' },
            { key: 'a', label: 'Student A' },
            { key: 'b', label: 'Student B' },
            { key: 'shared', label: 'Shared wrong' },
            { key: 'expected', label: 'Expected by chance' },
            { key: 'questions', label: 'Items' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/assess/similarity', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { minShared: 'int:2..20?' });
      const min = b.minShared ?? 3;
      const pairs = [];
      for (const q of ctx.b3.assess.quizzes(r.session.id)) {
        const at = ctx.b3.assess.attempts(q);
        if (at.length < 6 || q.questions.length < 6) continue;
        const wrong = at.map(a =>
          q.questions.map(it =>
            ctx.b3.assess.isRight(it, a.answers?.[it.id])
              ? null
              : ctx.b3.assess.key([].concat(a.answers?.[it.id] ?? [])) || null,
          ),
        );
        const pop = q.questions.map((_, j) => {
          const m = new Map();
          wrong.forEach(w => w[j] && m.set(w[j], (m.get(w[j]) || 0) + 1));
          return m;
        });
        for (let i = 0; i < at.length; i++)
          for (let k = i + 1; k < at.length; k++) {
            let shared = 0,
              exp = 0;
            for (let j = 0; j < q.questions.length; j++)
              if (wrong[i][j] && wrong[i][j] === wrong[k][j]) {
                shared++;
                exp += (pop[j].get(wrong[i][j]) / at.length) ** 2;
              }
            if (shared >= min && shared > exp * 2 + 1)
              pairs.push({
                quiz: q.title,
                a: ctx.kit.userName(at[i].userId),
                b: ctx.kit.userName(at[k].userId),
                shared,
                expected: ctx.kit.stats.round(exp, 2),
                questions: q.questions.length,
              });
          }
      }
      ctx.kit.audit(
        'assess.similarity_viewed',
        { pairs: pairs.length },
        { sessionId: r.session.id, actorId: r.user.id },
      );
      return {
        pairs: pairs.sort((x, y) => y.shared - y.expected - (x.shared - x.expected)).slice(0, 100),
        note: 'Screening signal only. Never penalise a student on this alone.',
      };
    });
  },
};
