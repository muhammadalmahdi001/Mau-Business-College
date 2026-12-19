// L3-003: the trainer's view of a whole quiz, not one learner's. For each quiz in a class: how many submitted and who
// has not, the score spread, and for every question how many were right and which wrong option drew the most
// learners, so the trainer knows what to teach again. Staff of the class only. (The learner's own review is L2-006.)
import { l3Service, roundTo } from '../../lib/l3.js';

const asArray = v => [].concat(v ?? []).map(String);
const key = a => [...a].sort().join('|');
export const isRight = (q, answer) => key(asArray(answer)) === key(q.correct.map(String));

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = xs => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Pure: a quiz and its submitted attempts become the review figures.
export function analyseQuiz(quiz, attempts) {
  const done = attempts.filter(a => a.submittedAt);
  const pcts = done.filter(a => a.max).map(a => (100 * a.score) / a.max);
  const buckets = Array.from({ length: 10 }, (_, i) => ({
    from: i * 10,
    to: i === 9 ? 100 : i * 10 + 9,
    n: 0,
  }));
  for (const p of pcts) buckets[Math.min(9, Math.floor(p / 10))].n++;
  const questions = quiz.questions.map(q => {
    const counts = new Map(q.options.map(o => [String(o.id), 0]));
    let right = 0;
    let blank = 0;
    for (const a of done) {
      const mine = asArray(a.answers?.[q.id]);
      if (!mine.length) blank++;
      if (isRight(q, mine)) right++;
      for (const id of mine) if (counts.has(id)) counts.set(id, counts.get(id) + 1);
    }
    const correct = q.correct.map(String);
    const options = q.options.map(o => ({
      id: o.id,
      text: o.text,
      correct: correct.includes(String(o.id)),
      chosen: counts.get(String(o.id)),
      pct: done.length ? roundTo((100 * counts.get(String(o.id))) / done.length) : null,
    }));
    const wrong = options.filter(o => !o.correct).sort((a, b) => b.chosen - a.chosen)[0];
    const pctRight = done.length ? roundTo((100 * right) / done.length) : null;
    return {
      id: q.id,
      text: q.text,
      points: q.points,
      right,
      blank,
      pctRight,
      options,
      // The wrong option many chose is the misunderstanding to address.
      commonWrong:
        wrong && wrong.chosen >= 2 && wrong.chosen / Math.max(1, done.length) >= 0.25
          ? { id: wrong.id, text: wrong.text, chosen: wrong.chosen }
          : null,
    };
  });
  const reteach = questions
    .filter(q => q.pctRight !== null && q.pctRight < 50)
    .sort((a, b) => a.pctRight - b.pctRight)
    .map(q => q.id);
  return {
    submitted: done.length,
    average: pcts.length ? roundTo(mean(pcts)) : null,
    median: pcts.length ? roundTo(median(pcts)) : null,
    lowest: pcts.length ? roundTo(Math.min(...pcts)) : null,
    highest: pcts.length ? roundTo(Math.max(...pcts)) : null,
    buckets,
    questions,
    reteach,
  };
}

export default l3Service({
  id: 'l3-class-quiz-review',
  code: 'L3-003',
  order: 7103,
  text: 'Trainer class-level quiz review: submissions and missing learners, score spread, per-question right rate, option counts and the most common wrong answer',
  routes(ctx) {
    const Q = () => ctx.db.t('quizzes');
    const A = () => ctx.db.t('quiz_attempts');
    ctx.route('GET', '/api/v1/sessions/:sid/l3/quiz-review', { need: 'staff' }, r => {
      const roster = ctx.kit.rosterOf(r.session);
      const quizzes = Q()
        .where(q => q.sessionId === r.session.id && q.status !== 'draft')
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return {
        classTitle: r.cls?.title || r.session.title,
        expected: roster.length,
        quizzes: quizzes.map(q => {
          const attempts = A().where(a => a.quizId === q.id);
          const fig = analyseQuiz(q, attempts);
          const submittedIds = new Set(attempts.filter(a => a.submittedAt).map(a => a.userId));
          return {
            id: q.id,
            title: q.title,
            status: q.status,
            kind: q.kind || 'quiz',
            ...fig,
            notSubmitted: roster
              .filter(id => !submittedIds.has(id))
              .map(id => ({ id, name: ctx.kit.userName(id) })),
            learners: attempts
              .filter(a => a.submittedAt)
              .map(a => ({
                id: a.userId,
                name: ctx.kit.userName(a.userId),
                score: a.score ?? 0,
                max: a.max ?? 0,
                pct: a.max ? roundTo((100 * a.score) / a.max) : null,
                submittedAt: a.submittedAt,
                auto: !!a.auto,
              }))
              .sort((a, b) => (a.pct ?? -1) - (b.pct ?? -1)),
          };
        }),
      };
    });
  },
});
