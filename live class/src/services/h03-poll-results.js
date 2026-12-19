export default {
  id: 'poll-results',
  order: 52,
  codes: {
    'LC-190': ['B', 'Live results when permitted'],
    'LC-191': ['B', 'Results hidden until trainer releases them'],
    'LC-197': ['B', 'Trainer marking of short-answer responses'],
    'LC-436': ['B', 'Poll/quiz response report (staff, CSV)'],
    'LC-207': ['B', 'Session participation summary'],
    'LC-208': [
      'B',
      'Participation measures kept separate from official grades (export labels them non-academic)',
    ],
  },
  init(ctx) {
    const agg = (p, rows) => ({
      total: rows.length,
      byOption: (p.options || []).map(o => ({
        id: o.id,
        text: o.text,
        count: rows.filter(x => x.choices.includes(o.id)).length,
      })),
      shortAnswers:
        p.type === 'short'
          ? rows.map(x => ({ who: p.anonymous ? null : x.userId, text: x.answer, score: x.score }))
          : undefined,
    });
    ctx.route('POST', '/api/v1/sessions/:sid/polls/:pid/release', { need: 'teaching' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      ctx.db.t('polls').update(p.id, { resultsReleased: true });
      const rows = ctx.db.t('poll_responses').where(x => x.pollId === p.id);
      ctx.rt.publish(r.session.id, 'poll.results', { id: p.id, results: agg(p, rows), correct: p.correct });
      ctx.log.audit(r, 'poll.results.released', {}, p.id);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/polls/:pid/results', { need: 'member' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (!ctx.rbac.isStaff(r) && !p.resultsReleased) throw new ctx.HttpError(403, 'results_not_released');
      return {
        results: agg(
          p,
          ctx.db.t('poll_responses').where(x => x.pollId === p.id),
        ),
        correct: ctx.rbac.isStaff(r) || p.resultsReleased ? p.correct : undefined,
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/polls/:pid/mark/:rid', { need: 'teaching' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      const x = ctx.db.t('poll_responses').get(r.params.rid);
      if (!x || x.pollId !== p.id) throw new ctx.HttpError(404, 'response_not_found');
      const b = ctx.validate(r.body, { score: 'num:0..100' });
      if (b.score > p.points) throw new ctx.HttpError(400, 'score_exceeds_points');
      ctx.db.t('poll_responses').update(x.id, { score: b.score, markedBy: r.user.id, markedAt: Date.now() });
      ctx.log.audit(r, 'poll.marked', { score: b.score }, x.id);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/participation-summary', { need: 'staff' }, r => {
      const polls = ctx.db.t('polls').where(p => p.sessionId === r.session.id && p.status !== 'draft');
      const resp = ctx.db.t('poll_responses').where(x => x.sessionId === r.session.id);
      const chat = ctx.db.t('chat').where(m => m.sessionId === r.session.id && m.kind === 'msg');
      const ms = ctx.db.t('memberships').where(m => m.sessionId === r.session.id && m.role === 'student');
      return {
        disclaimer: 'Participation indicators only; not academic grades (LC-208).',
        pollsRun: polls.length,
        rows: ms.map(m => ({
          userId: m.userId,
          name: m.displayName,
          pollsAnswered: polls.filter(p =>
            resp.some(x => x.pollId === p.id && (x.userId === m.userId || x.anonKey === m.userId)),
          ).length,
          chatMessages: chat.filter(c => c.userId === m.userId).length,
        })),
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/polls-report.csv', { need: 'staff' }, r => {
      const rows = ['poll,type,user,choices,answer,score,submitted_at'];
      for (const x of ctx.db.t('poll_responses').where(x => x.sessionId === r.session.id)) {
        const p = ctx.db.t('polls').get(x.pollId);
        rows.push(
          [
            p.title,
            p.type,
            p.anonymous ? 'anonymous' : x.userId,
            (x.choices || []).join(';'),
            x.answer || '',
            x.score ?? '',
            new Date(x.submittedAt).toISOString(),
          ]
            .map(v => '"' + String(v).replace(/"/g, '""') + '"')
            .join(','),
        );
      }
      ctx.log.audit(r, 'report.exported', { report: 'polls' });
      return {
        __raw: {
          body: rows.join('\n'),
          headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="polls.csv"' },
        },
      };
    });
  },
};
