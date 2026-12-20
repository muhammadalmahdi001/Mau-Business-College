export default {
  id: 'question-queue',
  order: 53,
  codes: {
    'LC-204': ['B', 'Trainer question queue'],
    'LC-205': ['B', 'Student questions attached to an agenda segment'],
    'LC-203': ['B', 'Comprehension checks (quick polls) via question queue answered/flagged'],
  },
  init(ctx) {
    const T = () => ctx.db.t('questions');
    ctx.route('POST', '/api/v1/sessions/:sid/questions', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { text: 'str:3..400', agendaId: 'str:1..20?' });
      const ag = ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null });
      const seg = b.agendaId || ag.currentId || null;
      const q = T().insert({
        sessionId: r.session.id,
        userId: r.user.id,
        name: r.member.displayName,
        text: b.text,
        segmentId: seg,
        status: 'open',
        votes: [],
      });
      ctx.rt.publish(r.session.id, 'question.new', { id: q.id }, { staffOnly: true });
      return { question: q };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/questions', { need: 'member' }, r => ({
      questions: T()
        .where(
          q =>
            q.sessionId === r.session.id &&
            (ctx.rbac.isStaff(r) || q.userId === r.user.id || q.status === 'answered'),
        )
        .map(q => ({ ...q, votes: q.votes.length }))
        .sort((a, b) => b.votes - a.votes || a.createdAt - b.createdAt),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/questions/:qid/vote', { need: 'member' }, r => {
      const q = T().get(r.params.qid);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'question_not_found');
      if (!q.votes.includes(r.user.id)) {
        q.votes.push(r.user.id);
        ctx.save();
      }
      return { votes: q.votes.length };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/questions/:qid/answer', { need: 'staff' }, r => {
      const q = T().get(r.params.qid);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'question_not_found');
      const b = ctx.validate(r.body, { answer: 'str:0..1000?' });
      T().update(q.id, { status: 'answered', answer: b.answer || null, answeredBy: r.user.id });
      ctx.rt.publish(r.session.id, 'question.answered', { id: q.id, answer: b.answer || null });
      return { ok: true };
    });
  },
};
