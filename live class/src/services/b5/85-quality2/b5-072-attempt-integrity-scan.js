// B5-072: quiz attempts with impossible data: submitted before started, score above max or negative, answers for questions that do not exist, or max not matching the quiz points.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'attempt-integrity-scan',
  code: 'B5-072',
  group: 'quality2',
  order: 403,
  who: ['admin'],
  name: 'Quiz attempt integrity scan',
  summary:
    'Checks every submitted attempt against its quiz: time order, 0 ≤ score ≤ max, every answered question id exists in the quiz, and max equals the sum of question points. Each problem is listed with the student and quiz so scores can be corrected before grades are passed back.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/attempt-integrity',
      tbl('rows', 'quiz|Quiz', 'name|Student', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/attempt-integrity', { need: 'admin' }, r => {
      const rows = [];
      const add = (q, a, p) =>
        rows.push({ quiz: q?.title || a.quizId, name: ctx.kit.userName(a.userId), problem: p });
      for (const a of ctx.db.t('quiz_attempts').where(a => a.submittedAt)) {
        const q = ctx.db.t('quizzes').get(a.quizId);
        if (!q) {
          add(q, a, 'quiz no longer exists');
          continue;
        }
        if (a.startedAt && a.submittedAt < a.startedAt) add(q, a, 'submitted before it started');
        if (a.score < 0 || a.score > a.max) add(q, a, `score ${a.score} outside 0..${a.max}`);
        const ids = new Set((q.questions || []).map(x => x.id));
        const bad = Object.keys(a.answers || {}).filter(k => !ids.has(k));
        if (bad.length) add(q, a, `answers for unknown questions: ${bad.slice(0, 3).join(', ')}`);
        const pts = (q.questions || []).reduce((x, y) => x + (y.points ?? 1), 0);
        if (a.max !== pts) add(q, a, `max ${a.max} but quiz points sum to ${pts}`);
      }
      return { rows: rows.slice(0, 300), problems: rows.length };
    });
  },
});
