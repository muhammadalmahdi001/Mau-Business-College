// L2-006: the learner's own quiz history and a question-by-question review. Correct answers are released
// only after the trainer closes the quiz (or straight away for a one-question quick check the learner has
// already answered, which the trainer's route already reveals). Class figures need five or more submissions.
import { learnerService, needSessionView, sessionsOfUser } from '../../lib/l2.js';

const MIN_FOR_STATS = 5;
const asArray = v => [].concat(v ?? []).map(String);
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

export function reviewQuestions(quiz, answers) {
  return quiz.questions.map(q => {
    const mine = asArray(answers?.[q.id]);
    const correct = q.correct.map(String);
    const right = sameSet(mine, correct);
    return {
      id: q.id,
      text: q.text,
      type: q.type,
      points: q.points,
      earned: right ? q.points : 0,
      isCorrect: right,
      answered: mine.length > 0,
      options: q.options.map(o => ({
        id: o.id,
        text: o.text,
        chosen: mine.includes(String(o.id)),
        correct: correct.includes(String(o.id)),
      })),
    };
  });
}

export default learnerService({
  id: 'l2-quiz-review',
  code: 'L2-006',
  order: 7006,
  text: 'Learner quiz centre: own attempts, quizzes open now, and a review with correct answers once the quiz is closed',
  routes(ctx) {
    const Q = () => ctx.db.t('quizzes');
    const A = () => ctx.db.t('quiz_attempts');

    ctx.route('GET', '/api/v1/learner/quizzes', { need: 'any', roles: ['student'] }, r => {
      const views = new Map(sessionsOfUser(ctx, r.user).map(s => [s.id, s]));
      const attempts = A().where(a => a.userId === r.user.id && views.has(a.sessionId));
      const taken = new Set(attempts.filter(a => a.submittedAt).map(a => a.quizId));
      const history = attempts
        .filter(a => a.submittedAt)
        .map(a => {
          const q = Q().get(a.quizId);
          if (!q) return null;
          return {
            quizId: q.id,
            sessionId: a.sessionId,
            classTitle: views.get(a.sessionId).title,
            title: q.title,
            kind: q.kind,
            status: q.status,
            score: a.score ?? null,
            max: a.max ?? null,
            pct: a.max ? Math.round((1000 * a.score) / a.max) / 10 : null,
            submittedAt: a.submittedAt,
            auto: !!a.auto,
            receipt: a.receipt || null,
            reviewable: q.status === 'closed' || q.kind === 'quick',
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.submittedAt - a.submittedAt);
      const available = Q()
        .where(q => q.status === 'open' && views.has(q.sessionId) && !taken.has(q.id))
        .map(q => ({
          quizId: q.id,
          sessionId: q.sessionId,
          classTitle: views.get(q.sessionId).title,
          title: q.title,
          kind: q.kind,
          questions: q.questions.length,
          timeLimitSec: q.timeLimitSec,
          started: !!attempts.find(a => a.quizId === q.id),
        }));
      const scored = history.filter(h => h.pct !== null);
      return {
        available,
        history,
        summary: {
          taken: history.length,
          average: scored.length
            ? Math.round((10 * scored.reduce((s, h) => s + h.pct, 0)) / scored.length) / 10
            : null,
          best: scored.length ? Math.max(...scored.map(h => h.pct)) : null,
        },
      };
    });

    ctx.route('GET', '/api/v1/learner/quizzes/:qid/review', { need: 'any', roles: ['student'] }, r => {
      const q = Q().get(r.params.qid);
      if (!q) throw new ctx.HttpError(404, 'quiz_not_found');
      const view = needSessionView(ctx, r.user, q.sessionId);
      const attempt = A().find(a => a.quizId === q.id && a.userId === r.user.id);
      if (!attempt?.submittedAt) throw new ctx.HttpError(409, 'not_submitted');
      if (q.status !== 'closed' && q.kind !== 'quick') throw new ctx.HttpError(409, 'review_not_released');
      const everyone = A().where(a => a.quizId === q.id && a.submittedAt && a.max);
      const pcts = everyone.map(a => (100 * a.score) / a.max);
      const stats =
        pcts.length >= MIN_FOR_STATS
          ? {
              n: pcts.length,
              average: ctx.kit.stats.round(ctx.kit.stats.mean(pcts), 1),
              median: ctx.kit.stats.round(ctx.kit.stats.median(pcts), 1),
            }
          : null;
      return {
        quiz: { id: q.id, title: q.title, kind: q.kind, sessionId: view.id, classTitle: view.title },
        attempt: {
          score: attempt.score ?? 0,
          max: attempt.max ?? 0,
          pct: attempt.max ? Math.round((1000 * attempt.score) / attempt.max) / 10 : null,
          submittedAt: attempt.submittedAt,
          auto: !!attempt.auto,
          receipt: attempt.receipt || null,
        },
        questions: reviewQuestions(q, attempt.answers),
        classStats: stats,
      };
    });
  },
});
