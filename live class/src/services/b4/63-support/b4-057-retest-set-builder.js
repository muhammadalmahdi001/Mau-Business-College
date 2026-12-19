// B4-057: builds a personal practice set from the questions a student got wrong, showing the correct answer.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'retest-set-builder',
  code: 'B4-057',
  group: 'support',
  order: 282,
  who: ['student'],
  name: 'Personal retest set: questions I got wrong, with the correct answer',
  summary:
    'Goes through your submitted quiz attempts in classes you can see, picks every question you did not answer fully correctly, and shows your answer next to the right one. Newest first, capped at 50. Only your own attempts; closed quizzes only so no live quiz is spoiled.',
  actions: [
    get(
      'Build my set',
      '/api/v1/b4/support/retest-set',
      tbl('items', 'quiz|Quiz', 'text|Question', 'mine|My answer', 'correct|Correct answer'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const txt = (q, ids) =>
      []
        .concat(ids ?? [])
        .map(id => q.options?.find(o => o.id === id)?.text ?? id)
        .join(', ') || '—';
    ctx.route('GET', '/api/v1/b4/support/retest-set', { need: 'any', roles: ['student'] }, r => {
      const vis = new Set(ctx.kit.visibleSessions(r.user).map(s => s.id));
      const A = ctx.b3?.assess;
      ctx.kit.need(!!A, 503, 'assessment_engine_unavailable');
      const items = [];
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.userId === r.user.id && a.submittedAt && vis.has(a.sessionId))
        .sort((x, y) => y.submittedAt - x.submittedAt)) {
        const q = ctx.db.t('quizzes').get(a.quizId);
        if (!q || q.status !== 'closed') continue;
        for (const it of q.questions)
          if (!A.isRight(it, a.answers?.[it.id]))
            items.push({
              quizId: q.id,
              qid: it.id,
              quiz: q.title,
              text: String(it.text).slice(0, 160),
              mine: txt(it, a.answers?.[it.id]),
              correct: txt(it, it.correct),
            });
        if (items.length >= 50) break;
      }
      return { items: items.slice(0, 50) };
    });
  },
});
