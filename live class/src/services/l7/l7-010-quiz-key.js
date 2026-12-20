// L7-010: read a quiz's answer key. Staff could rescore a quiz with a corrected key but could not see the questions, their
// options or which option is marked right, so they had to type internal ids from memory. This shows the key as it stands,
// with how many students chose each option, so a wrong key is easy to spot and the fix is a tick, not an id.
export default {
  id: 'l7-quiz-key',
  order: 7310,
  group: 'l7',
  codes: {
    'L7-010': [
      'B',
      'Answer key view for staff: every question with its options, the marked-correct ones and how many students chose each',
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/l7/quizzes/:qid/key', { need: 'teaching' }, r => {
      const q = ctx.db.t('quizzes').get(r.params.qid);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'quiz_not_found');
      const attempts = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt);
      const chose = (qid, oid) =>
        attempts.filter(a =>
          []
            .concat(a.answers?.[qid] ?? [])
            .map(String)
            .includes(String(oid)),
        ).length;
      return {
        quiz: { id: q.id, title: q.title, status: q.status, attempts: attempts.length },
        questions: (q.questions || []).map(x => ({
          id: x.id,
          text: x.text,
          type: x.type || 'single',
          points: x.points || 1,
          options: (x.options || []).map(o => ({
            id: o.id,
            text: o.text,
            correct: (x.correct || []).map(String).includes(String(o.id)),
            chosen: chose(x.id, o.id),
          })),
        })),
        history: (q.keyHistory || []).map(h => ({
          at: h.at,
          questionId: h.questionId,
          by: ctx.kit.userName(h.by),
          from: h.from,
          to: h.to,
        })),
      };
    });
  },
};
