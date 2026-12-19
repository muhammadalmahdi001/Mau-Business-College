// B3-088: score histogram, mean/median/spread, skew and pass rate for a quiz, so a trainer sees at a glance whether the class bunched at the bottom or the top.
export default {
  id: 'score-distribution',
  order: 150.7,
  group: 'assessment',
  codes: {
    'B3-088': ['B', 'Score distribution: histogram, mean, median, SD, quartiles, pass rate per quiz'],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin', 'student'],
    title: 'Score distribution',
    summary:
      'Ten bins of percentage score, plus mean, median, standard deviation, quartiles and pass rate at a chosen mark (default 50%). Students see the class shape and their own position, never other names.',
    actions: [
      {
        id: 'run',
        label: 'Distribution',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/distribution',
        fields: [
          { name: 'quizId', label: 'Quiz id (blank = every quiz)', optional: true },
          { name: 'passPct', label: 'Pass mark %', type: 'number', default: 50, optional: true },
        ],
        render: {
          type: 'table',
          rows: 'quizzes',
          cols: [
            { key: 'title', label: 'Quiz' },
            { key: 'n', label: 'Attempts' },
            { key: 'mean', label: 'Mean %' },
            { key: 'median', label: 'Median %' },
            { key: 'sd', label: 'SD' },
            { key: 'q1', label: 'Q1' },
            { key: 'q3', label: 'Q3' },
            { key: 'passRate', label: 'Pass %' },
            { key: 'histText', label: '0–10 … 90–100' },
            { key: 'mine', label: 'You' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/sessions/:sid/assess/distribution', { need: 'access' }, r => {
      const b = ctx.validate(r.query, { quizId: 'str:1..60?', passPct: 'num:1..100?' });
      const pass = b.passPct ?? 50;
      const staff = ctx.kit.isStaffRel(r.access.relation) || r.access.relation === 'assessor';
      return {
        quizzes: ctx.b3.assess
          .quizzes(r.session.id, b.quizId)
          .filter(q => q.status !== 'open' || staff)
          .map(q => {
            const at = ctx.b3.assess.attempts(q).filter(a => a.max);
            const pc = at.map(a => (a.score / a.max) * 100);
            const hist = Array(10).fill(0);
            pc.forEach(x => hist[Math.min(9, Math.floor(x / 10))]++);
            const me = at.find(a => a.userId === r.user.id);
            return {
              quizId: q.id,
              title: q.title,
              n: at.length,
              mean: S.round(S.mean(pc), 1),
              median: S.round(S.median(pc), 1),
              sd: S.round(S.stdev(pc), 1),
              q1: S.round(S.quantile(pc, 0.25), 1),
              q3: S.round(S.quantile(pc, 0.75), 1),
              passRate: at.length ? S.round((100 * pc.filter(x => x >= pass).length) / at.length, 1) : null,
              histogram: hist,
              histText: hist.join(' · '),
              mine:
                me && me.max
                  ? `${S.round((me.score / me.max) * 100, 0)}% (rank ${pc.filter(x => x > (me.score / me.max) * 100).length + 1}/${at.length})`
                  : '—',
            };
          }),
      };
    });
  },
};
