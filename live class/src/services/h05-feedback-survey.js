export default {
  id: 'feedback-survey',
  order: 54,
  codes: {
    'LC-206': ['B', 'Post-class feedback survey (rating + comment, one per participant)'],
    'LC-464': ['B', 'Trainer reviews class feedback (aggregate, anonymised)'],
    'LC-482': ['B', 'Student sees available feedback form after class'],
  },
  init(ctx) {
    const T = () => ctx.db.t('feedback');
    ctx.route('GET', '/api/v1/sessions/:sid/feedback/form', { need: 'access' }, r => ({
      available: r.session.status === 'ended',
      submitted: !!T().find(f => f.sessionId === r.session.id && f.userId === r.user.id),
      questions: [
        { id: 'clarity', text: 'The class was clear', scale: [1, 5] },
        { id: 'pace', text: 'The pace was right', scale: [1, 5] },
        { id: 'tech', text: 'Audio/video quality was acceptable', scale: [1, 5] },
        { id: 'comment', text: 'Comments', type: 'text' },
      ],
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/feedback', { need: 'access' }, r => {
      if (r.session.status !== 'ended') throw new ctx.HttpError(409, 'class_not_ended');
      if (
        !ctx.db
          .t('mevents')
          .find(e => e.sessionId === r.session.id && e.userId === r.user.id && e.type === 'admitted')
      )
        throw new ctx.HttpError(403, 'did_not_attend');
      if (T().find(f => f.sessionId === r.session.id && f.userId === r.user.id))
        throw new ctx.HttpError(409, 'already_submitted');
      const b = ctx.validate(r.body, {
        clarity: 'int:1..5',
        pace: 'int:1..5',
        tech: 'int:1..5',
        comment: 'str:0..1000?',
      });
      T().insert({ sessionId: r.session.id, userId: r.user.id, ...b, ts: Date.now() });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/feedback/summary', { need: 'staff' }, r => {
      const rows = T().where(f => f.sessionId === r.session.id);
      const avg = k => (rows.length ? +(rows.reduce((a, x) => a + x[k], 0) / rows.length).toFixed(2) : null);
      return {
        responses: rows.length,
        avg: { clarity: avg('clarity'), pace: avg('pace'), tech: avg('tech') },
        comments: rows.map(x => x.comment).filter(Boolean),
      };
    });
  },
};
