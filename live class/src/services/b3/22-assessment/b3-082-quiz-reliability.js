// B3-082: internal-consistency reliability of a quiz: KR-20 for single-score items (equals Cronbach's alpha on 0/1 data), SEM and a plain-language reading.
export default {
  id: 'quiz-reliability',
  order: 150.1,
  group: 'assessment',
  codes: {
    'B3-082': [
      'B',
      'Quiz reliability: KR-20 / Cronbach alpha, standard error of measurement',
      'needs ≥10 attempts and ≥5 questions',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Quiz reliability',
    summary:
      'KR-20 = k/(k−1) · (1 − Σpq / σ²). ≥0.70 is acceptable for a classroom quiz, below 0.50 means scores say little about individuals. Short quizzes are naturally less reliable; this does not tell you the quiz is valid.',
    actions: [
      {
        id: 'run',
        label: 'Compute',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/reliability',
        fields: [{ name: 'quizId', label: 'Quiz id (blank = every quiz in this class)', optional: true }],
        render: {
          type: 'table',
          rows: 'quizzes',
          cols: [
            { key: 'title', label: 'Quiz' },
            { key: 'n', label: 'Attempts' },
            { key: 'k', label: 'Items' },
            { key: 'kr20', label: 'KR-20' },
            { key: 'sem', label: 'SEM (marks)' },
            { key: 'reading', label: 'Reading' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/sessions/:sid/assess/reliability', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { quizId: 'str:1..60?' });
      return {
        quizzes: ctx.b3.assess.quizzes(r.session.id, b.quizId).map(q => {
          const g = ctx.b3.assess.grid(q),
            n = g.rows.length,
            k = q.questions.length;
          const base = { quizId: q.id, title: q.title, n, k };
          if (n < 10 || k < 5)
            return {
              ...base,
              kr20: null,
              sem: null,
              reading: 'not enough data (need ≥10 attempts and ≥5 questions)',
            };
          const tot = g.rows.map(x => x.reduce((a, c) => a + c, 0));
          const v = S.variance(tot);
          const pq = q.questions.reduce((a, _, j) => {
            const p = g.rows.reduce((s, x) => s + x[j], 0) / n;
            return a + p * (1 - p);
          }, 0);
          if (!v)
            return {
              ...base,
              kr20: null,
              sem: null,
              reading: 'every student scored the same; reliability is undefined',
            };
          const kr = (k / (k - 1)) * (1 - pq / v);
          return {
            ...base,
            kr20: S.round(kr, 2),
            sem: S.round(Math.sqrt(v) * Math.sqrt(Math.max(0, 1 - kr)), 2),
            reading:
              kr >= 0.8
                ? 'good'
                : kr >= 0.7
                  ? 'acceptable'
                  : kr >= 0.5
                    ? 'weak: treat individual scores with care'
                    : 'poor: do not grade on this alone',
          };
        }),
      };
    });
  },
};
