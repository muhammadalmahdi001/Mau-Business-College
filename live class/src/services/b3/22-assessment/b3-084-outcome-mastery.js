// B3-084: trainers tag quiz questions with learning outcomes; mastery per student and per outcome is then computed from real quiz answers (≥60% of marks on an outcome with at least 2 questions answered counts as mastered).
export default {
  id: 'outcome-mastery',
  order: 150.3,
  group: 'assessment',
  codes: {
    'B3-084': [
      'B',
      'Outcome mastery: question→outcome tags, mastery per student and per outcome from quiz answers',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Outcome mastery',
    summary:
      'Tag questions with outcome names (e.g. "normalisation"). Mastery = share of marks earned on that outcome; mastered at ≥60% with at least 2 tagged questions answered. Untagged questions are ignored.',
    actions: [
      {
        id: 'tag',
        label: 'Tag a question',
        method: 'PUT',
        path: '/api/v1/sessions/:sid/assess/outcomes',
        fields: [
          { name: 'quizId', label: 'Quiz id' },
          { name: 'qid', label: 'Question id (q1, q2…)' },
          { name: 'outcome', label: 'Outcome name' },
        ],
        render: { type: 'kv' },
      },
      {
        id: 'run',
        label: 'Mastery by outcome',
        method: 'GET',
        path: '/api/v1/sessions/:sid/assess/outcomes',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'outcomes',
          cols: [
            { key: 'outcome', label: 'Outcome' },
            { key: 'questions', label: 'Questions' },
            { key: 'students', label: 'Students' },
            { key: 'mastered', label: 'Mastered' },
            { key: 'avgPct', label: 'Avg %' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const kid = sid => 'b3outcomes:' + sid;
    const read = sid => KV().get(kid(sid))?.v || {};
    const compute = sid => {
      const tags = read(sid);
      const per = new Map();
      for (const q of ctx.b3.assess.quizzes(sid))
        for (const a of ctx.b3.assess.attempts(q))
          for (const it of q.questions) {
            const o = tags[q.id + ':' + it.id];
            if (!o) continue;
            const ok = ctx.b3.assess.isRight(it, a.answers?.[it.id]);
            const k = o + '\u0000' + a.userId;
            const e = per.get(k) || { outcome: o, userId: a.userId, got: 0, max: 0, n: 0 };
            e.got += ok ? it.points : 0;
            e.max += it.points;
            e.n++;
            per.set(k, e);
          }
      return [...per.values()].map(e => ({
        ...e,
        pct: e.max ? (e.got / e.max) * 100 : 0,
        mastered: e.n >= 2 && e.got / e.max >= 0.6,
      }));
    };
    ctx.b3.assess.outcomeRows = compute;
    ctx.b3.assess.outcomeTags = read;
    ctx.route('PUT', '/api/v1/sessions/:sid/assess/outcomes', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { quizId: 'str:1..60', qid: 'str:1..20', outcome: 'str:0..60' });
      const q = ctx.db.t('quizzes').get(b.quizId);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'quiz_not_found');
      if (!q.questions.some(x => x.id === b.qid)) throw new ctx.HttpError(404, 'question_not_found');
      const cur = { ...read(r.session.id) };
      const k = b.quizId + ':' + b.qid;
      if (b.outcome.trim()) cur[k] = b.outcome.trim().toLowerCase();
      else delete cur[k];
      KV().get(kid(r.session.id))
        ? KV().update(kid(r.session.id), { v: cur })
        : KV().insert({ id: kid(r.session.id), v: cur });
      ctx.kit.audit(
        'assess.outcome_tagged',
        { quizId: b.quizId, qid: b.qid, outcome: b.outcome },
        { sessionId: r.session.id, actorId: r.user.id },
      );
      return { tagged: k, outcome: cur[k] || null, totalTags: Object.keys(cur).length };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/assess/outcomes', { need: 'teaching' }, r => {
      const rows = compute(r.session.id),
        tags = read(r.session.id);
      const by = new Map();
      for (const x of rows) {
        const e = by.get(x.outcome) || { outcome: x.outcome, students: 0, mastered: 0, pcts: [] };
        e.students++;
        if (x.mastered) e.mastered++;
        e.pcts.push(x.pct);
        by.set(x.outcome, e);
      }
      return {
        outcomes: [...by.values()]
          .map(e => ({
            outcome: e.outcome,
            questions: Object.values(tags).filter(v => v === e.outcome).length,
            students: e.students,
            mastered: e.mastered,
            avgPct: ctx.kit.stats.round(ctx.kit.stats.mean(e.pcts), 1),
          }))
          .sort((a, c) => a.avgPct - c.avgPct),
        tagged: Object.keys(tags).length,
      };
    });
  },
};
