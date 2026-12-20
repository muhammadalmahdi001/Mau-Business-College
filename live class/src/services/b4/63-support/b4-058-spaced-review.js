// B4-058: SM-2 spaced repetition over the questions a student got wrong: what is due today and how each self-grade moves the next review date.
import { svc, get, act, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'spaced-review',
  code: 'B4-058',
  group: 'support',
  order: 283,
  who: ['student'],
  name: 'Spaced review (SM-2): due questions and interval updates from self-grades',
  summary:
    'Questions you missed in closed quizzes are scheduled with the SuperMemo-2 rule. Grade your recall 0–5: below 3 resets to 1 day; otherwise intervals go 1 day, 6 days, then previous × ease, and the ease factor adjusts (minimum 1.3). “Due” lists questions whose date has arrived. Only your own schedule.',
  actions: [
    get(
      'What is due?',
      '/api/v1/b4/support/review/due',
      tbl('due', 'quiz|Quiz', 'text|Question', 'reps|Reviews', 'intervalDays|Last interval (days)'),
      { id: 'due', auto: true },
    ),
    act(
      'grade',
      'Grade a question',
      'POST',
      '/api/v1/b4/support/review/grade',
      { type: 'kv', path: '' },
      {
        fields: [
          { name: 'quizId', label: 'Quiz id' },
          { name: 'qid', label: 'Question id (q1…)' },
          { name: 'quality', label: 'Recall 0 (blank) – 5 (perfect)', type: 'number' },
        ],
      },
    ),
  ],
  init(ctx) {
    const R = () => ctx.db.t('b4_review');
    const A = () => ctx.b3?.assess;
    const DAY = 86400000;
    const seed = user => {
      const vis = new Set(ctx.kit.visibleSessions(user).map(s => s.id));
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.userId === user.id && a.submittedAt && vis.has(a.sessionId))) {
        const q = ctx.db.t('quizzes').get(a.quizId);
        if (!q || q.status !== 'closed') continue;
        for (const it of q.questions)
          if (
            !A().isRight(it, a.answers?.[it.id]) &&
            !R().find(x => x.userId === user.id && x.quizId === q.id && x.qid === it.id)
          )
            R().insert({
              userId: user.id,
              quizId: q.id,
              qid: it.id,
              ease: 2.5,
              reps: 0,
              interval: 0,
              due: Date.now(),
            });
      }
    };
    ctx.route('GET', '/api/v1/b4/support/review/due', { need: 'any', roles: ['student'] }, r => {
      ctx.kit.need(!!A(), 503, 'assessment_engine_unavailable');
      seed(r.user);
      const rows = R().where(x => x.userId === r.user.id && x.due <= Date.now());
      return {
        due: rows.slice(0, 30).map(x => {
          const q = ctx.db.t('quizzes').get(x.quizId);
          const it = q?.questions.find(i => i.id === x.qid);
          return {
            quizId: x.quizId,
            qid: x.qid,
            quiz: q?.title,
            text: String(it?.text || '').slice(0, 160),
            reps: x.reps,
            intervalDays: x.interval,
          };
        }),
        scheduled: R().count(x => x.userId === r.user.id),
      };
    });
    ctx.route('POST', '/api/v1/b4/support/review/grade', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.body, { quizId: 'str:1..60', qid: 'str:1..20', quality: 'int:0..5' });
      const x = R().find(y => y.userId === r.user.id && y.quizId === b.quizId && y.qid === b.qid);
      ctx.kit.need(!!x, 404, 'not_in_your_review_set');
      const q = ctx.db.t('quizzes').get(b.quizId);
      const it = q.questions.find(i => i.id === b.qid);
      let { ease, reps, interval } = x;
      if (b.quality < 3) {
        reps = 0;
        interval = 1;
      } else {
        reps++;
        interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(interval * ease);
      }
      ease = Math.max(1.3, ease + 0.1 - (5 - b.quality) * (0.08 + (5 - b.quality) * 0.02));
      R().update(x.id, { ease, reps, interval, due: Date.now() + interval * DAY });
      return {
        nextReviewInDays: interval,
        ease: Math.round(ease * 100) / 100,
        reps,
        correctAnswer: []
          .concat(it.correct)
          .map(id => it.options?.find(o => o.id === id)?.text ?? id)
          .join(', '),
      };
    });
  },
});
