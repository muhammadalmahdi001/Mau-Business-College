// B3-083: which wrong options attracted students, split by top and bottom scoring groups; flags distractors nobody picked and wrong options that pull strong students.
export default {
  id: 'distractor-analysis',
  order: 150.2,
  group: 'assessment',
  codes: {
    'B3-083': [
      'B',
      'Distractor analysis: pick counts per option by high/low scorers; dead and misleading distractors',
      'needs ≥8 attempts',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Distractor analysis',
    summary:
      'For each question, how many chose each option overall and among the top and bottom 27% by total score. A distractor nobody picks is dead; a wrong option chosen more by the top group than the bottom group may be ambiguous or the key may be wrong.',
    actions: [
      {
        id: 'run',
        label: 'Analyse',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/distractors',
        fields: [{ name: 'quizId', label: 'Quiz id (blank = every quiz in this class)', optional: true }],
        render: {
          type: 'table',
          rows: 'options',
          cols: [
            { key: 'quiz', label: 'Quiz' },
            { key: 'qid', label: 'Q' },
            { key: 'option', label: 'Option' },
            { key: 'correct', label: 'Key' },
            { key: 'all', label: 'All' },
            { key: 'high', label: 'Top 27%' },
            { key: 'low', label: 'Bottom 27%' },
            { key: 'flag', label: 'Flag' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/assess/distractors', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { quizId: 'str:1..60?' });
      const out = [];
      for (const q of ctx.b3.assess.quizzes(r.session.id, b.quizId)) {
        const g = ctx.b3.assess.grid(q);
        const n = g.attempts.length;
        if (n < 8) continue;
        const tot = g.rows.map(x => x.reduce((a, c) => a + c, 0));
        const order = tot.map((t, i) => [t, i]).sort((a, c) => c[0] - a[0]);
        const m = Math.max(2, Math.round(n * 0.27));
        const hi = new Set(order.slice(0, m).map(x => x[1])),
          lo = new Set(order.slice(-m).map(x => x[1]));
        for (const item of q.questions)
          for (const o of item.options) {
            let all = 0,
              high = 0,
              low = 0;
            g.attempts.forEach((a, i) => {
              const chose = []
                .concat(a.answers?.[item.id] ?? [])
                .map(String)
                .includes(o.id);
              if (chose) {
                all++;
                if (hi.has(i)) high++;
                if (lo.has(i)) low++;
              }
            });
            const isKey = item.correct.map(String).includes(o.id);
            out.push({
              quiz: q.title,
              qid: item.id,
              option: `${o.id}: ${String(o.text).slice(0, 50)}`,
              correct: isKey ? '✓' : '',
              all,
              high,
              low,
              flag: isKey
                ? low > high
                  ? 'key chosen more by low group: check'
                  : ''
                : all === 0
                  ? 'dead distractor'
                  : high > low
                    ? 'pulls strong students: ambiguous?'
                    : '',
            });
          }
      }
      return { options: out };
    });
  },
};
