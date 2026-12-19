// B3-089: pre/post learning gain for a student cohort: compares each student's first and latest quiz percentage in a class and reports normalised gain (Hake) with the share who improved.
export default {
  id: 'learning-gain',
  order: 150.8,
  group: 'assessment',
  codes: {
    'B3-089': [
      'B',
      'Learning gain: first vs latest quiz result per student, normalised gain',
      'only meaningful when the quizzes cover comparable content',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Learning gain',
    summary:
      'For each student with ≥2 submitted quizzes in the cohort: first % and latest % (by submission time). Normalised gain g = (post − pre) ÷ (100 − pre). Quizzes on different topics are not a true pre/post, so read it as progress, not as the effect of teaching.',
    actions: [
      {
        id: 'run',
        label: 'Gain',
        method: 'GET',
        path: '/api/v1/b3/assess/gain',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'quizzes', label: 'Quizzes' },
            { key: 'pre', label: 'First %' },
            { key: 'post', label: 'Latest %' },
            { key: 'gain', label: 'Normalised gain' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/assess/gain', { need: 'any', roles: ['trainer', 'admin', 'student'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      const only = ctx.kit.studentScope(r, b.cohortId);
      const sids = new Set(ctx.kit.sessionsWhere((s, c) => c.cohortId === b.cohortId).map(s => s.id));
      const by = new Map();
      for (const a of ctx.db.t('quiz_attempts').where(x => sids.has(x.sessionId) && x.submittedAt && x.max)) {
        if (only && !only.includes(a.userId)) continue;
        const q = ctx.db.t('quizzes').get(a.quizId);
        if (!q || q.kind === 'quick') continue;
        (by.get(a.userId) || by.set(a.userId, []).get(a.userId)).push(a);
      }
      const students = [...by.entries()]
        .filter(([, l]) => l.length >= 2)
        .map(([uid, l]) => {
          l.sort((x, y) => x.submittedAt - y.submittedAt);
          const pre = (l[0].score / l[0].max) * 100,
            post = (l[l.length - 1].score / l[l.length - 1].max) * 100;
          return {
            userId: uid,
            name: ctx.kit.userName(uid),
            quizzes: l.length,
            pre: ctx.kit.stats.round(pre, 1),
            post: ctx.kit.stats.round(post, 1),
            gain: pre >= 100 ? null : ctx.kit.stats.round((post - pre) / (100 - pre), 2),
          };
        });
      const g = students.map(x => x.gain).filter(x => x !== null);
      return {
        students: students.sort((a, c) => (c.gain ?? -9) - (a.gain ?? -9)),
        improvedPct: students.length
          ? Math.round((100 * students.filter(x => x.post > x.pre).length) / students.length)
          : null,
        meanGain: g.length ? ctx.kit.stats.round(ctx.kit.stats.mean(g), 2) : null,
      };
    });
  },
};
