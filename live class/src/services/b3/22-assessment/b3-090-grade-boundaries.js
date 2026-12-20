// B3-090: proposes grade boundaries for a quiz from the actual score distribution (fixed-mark scheme versus mean±SD scheme), shows how many students each scheme puts in each grade, and leaves the choice to the trainer.
export default {
  id: 'grade-boundaries',
  order: 150.9,
  group: 'assessment',
  codes: {
    'B3-090': [
      'B',
      'Grade boundaries: fixed-mark vs distribution-based proposals with resulting grade counts',
      'proposal only, nothing is written to the portal',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Grade boundaries',
    summary:
      "Fixed scheme: A ≥70, B ≥60, C ≥50, D ≥40 (editable). Distribution scheme: A ≥ mean+1 SD, B ≥ mean+0.25 SD, C ≥ mean−0.75 SD, D ≥ mean−1.5 SD (needs ≥12 attempts). Shows counts per grade under both so you can see the effect before choosing. The institution's grading policy overrides either.",
    actions: [
      {
        id: 'run',
        label: 'Propose',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/boundaries',
        fields: [
          { name: 'quizId', label: 'Quiz id' },
          { name: 'a', label: 'A from %', type: 'number', default: 70, optional: true },
          { name: 'b', label: 'B from %', type: 'number', default: 60, optional: true },
          { name: 'c', label: 'C from %', type: 'number', default: 50, optional: true },
          { name: 'd', label: 'D from %', type: 'number', default: 40, optional: true },
        ],
        render: {
          type: 'table',
          rows: 'schemes',
          cols: [
            { key: 'scheme', label: 'Scheme' },
            { key: 'cuts', label: 'Cut-offs (A/B/C/D)' },
            { key: 'A', label: 'A' },
            { key: 'B', label: 'B' },
            { key: 'C', label: 'C' },
            { key: 'D', label: 'D' },
            { key: 'E', label: 'Below D' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/sessions/:sid/assess/boundaries', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, {
        quizId: 'str:1..60',
        a: 'num:0..100?',
        b: 'num:0..100?',
        c: 'num:0..100?',
        d: 'num:0..100?',
      });
      const q = ctx.b3.assess.quizzes(r.session.id, b.quizId)[0];
      if (!q) throw new ctx.HttpError(404, 'quiz_not_found');
      const pc = ctx.b3.assess
        .attempts(q)
        .filter(a => a.max)
        .map(a => (a.score / a.max) * 100);
      if (pc.length < 3) throw new ctx.HttpError(409, 'not_enough_attempts', { need: 3, have: pc.length });
      const fixed = [b.a ?? 70, b.b ?? 60, b.c ?? 50, b.d ?? 40];
      if (!(fixed[0] > fixed[1] && fixed[1] > fixed[2] && fixed[2] > fixed[3]))
        throw new ctx.HttpError(400, 'cuts_must_descend');
      const count = cuts => {
        const o = { A: 0, B: 0, C: 0, D: 0, E: 0 };
        for (const x of pc)
          o[x >= cuts[0] ? 'A' : x >= cuts[1] ? 'B' : x >= cuts[2] ? 'C' : x >= cuts[3] ? 'D' : 'E']++;
        return o;
      };
      const schemes = [{ scheme: 'Fixed marks', cuts: fixed.join(' / '), ...count(fixed) }];
      if (pc.length >= 12) {
        const m = S.mean(pc),
          sd = S.stdev(pc);
        const dist = [m + sd, m + 0.25 * sd, m - 0.75 * sd, m - 1.5 * sd].map(x =>
          S.round(Math.max(0, Math.min(100, x)), 1),
        );
        schemes.push({ scheme: 'Mean ± SD', cuts: dist.join(' / '), ...count(dist) });
      }
      return {
        quiz: { id: q.id, title: q.title },
        n: pc.length,
        schemes,
        note:
          pc.length < 12
            ? 'Distribution scheme needs ≥12 attempts.'
            : 'Proposal only; no grade is published from here.',
      };
    });
  },
};
