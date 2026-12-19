// B3-085: lists what to re-teach next class: questions most of the class got wrong, plus outcomes below the mastery bar, with the wrong answer most students chose.
export default {
  id: 'reteach-recommender',
  order: 150.4,
  group: 'assessment',
  codes: {
    'B3-085': ['B', 'Re-teach recommender: weakest questions and outcomes with the most common wrong answer'],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Re-teach list',
    summary:
      'Questions that fewer than the chosen share of students answered right (default 50%), ranked weakest first, with the commonest wrong option; plus tagged outcomes where fewer than 60% of students mastered.',
    actions: [
      {
        id: 'run',
        label: 'What to re-teach',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/reteach',
        fields: [{ name: 'belowPct', label: 'Below % correct', type: 'number', default: 50, optional: true }],
        auto: true,
        render: {
          type: 'table',
          rows: 'questions',
          cols: [
            { key: 'quiz', label: 'Quiz' },
            { key: 'qid', label: 'Q' },
            { key: 'text', label: 'Question' },
            { key: 'pct', label: '% right' },
            { key: 'topWrong', label: 'Commonest wrong answer' },
            { key: 'topWrongN', label: 'Chose it' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/assess/reteach', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { belowPct: 'num:1..100?' });
      const th = b.belowPct ?? 50;
      const out = [];
      for (const q of ctx.b3.assess.quizzes(r.session.id)) {
        const at = ctx.b3.assess.attempts(q);
        if (at.length < 3) continue;
        for (const it of q.questions) {
          const right = at.filter(a => ctx.b3.assess.isRight(it, a.answers?.[it.id])).length;
          const pct = (right / at.length) * 100;
          if (pct >= th) continue;
          const wrong = new Map();
          for (const a of at) {
            if (ctx.b3.assess.isRight(it, a.answers?.[it.id])) continue;
            const k = ctx.b3.assess.key([].concat(a.answers?.[it.id] ?? [])) || '(no answer)';
            wrong.set(k, (wrong.get(k) || 0) + 1);
          }
          const [tw, twn] = [...wrong.entries()].sort((x, y) => y[1] - x[1])[0] || ['', 0];
          out.push({
            quiz: q.title,
            qid: it.id,
            text: String(it.text).slice(0, 100),
            pct: ctx.kit.stats.round(pct, 0),
            topWrong: tw
              .split('|')
              .map(id => it.options.find(o => o.id === id)?.text || id)
              .join(' + '),
            topWrongN: twn,
          });
        }
      }
      const rows = ctx.b3.assess.outcomeRows?.(r.session.id) || [];
      const by = new Map();
      for (const x of rows) {
        const e = by.get(x.outcome) || { n: 0, m: 0 };
        e.n++;
        if (x.mastered) e.m++;
        by.set(x.outcome, e);
      }
      return {
        questions: out.sort((a, c) => a.pct - c.pct),
        outcomes: [...by.entries()]
          .filter(([, e]) => e.n >= 3 && e.m / e.n < 0.6)
          .map(([o, e]) => ({ outcome: o, masteredPct: Math.round((e.m / e.n) * 100), students: e.n })),
      };
    });
  },
};
