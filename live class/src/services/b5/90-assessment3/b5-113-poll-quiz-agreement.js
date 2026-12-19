// B5-113: whether a student's graded live-poll results in a class predicted their quiz result in the same class (Pearson r across students).
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'poll-quiz-agreement',
  code: 'B5-113',
  group: 'assessment3',
  order: 507,
  who: ['trainer', 'admin'],
  name: 'Poll vs quiz agreement: do live polls predict quiz scores?',
  summary:
    'For classes that ran graded polls (a correct answer set) and a quiz: each student’s share of graded polls answered correctly against their quiz %, with Pearson r when at least 5 students have both. A high r means polls are a good early warning during teaching.',
  actions: [
    get(
      'Compare',
      '/api/v1/b5/assessment/poll-quiz',
      tbl('rows', 'title|Class', 'n|Students', 'r|Pearson r', 'read|Reading'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/assessment/poll-quiz', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const rows = [];
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId })) {
        const polls = ctx.db.t('polls').where(p => p.sessionId === s.id && p.correct);
        const qz = ctx.db.t('quizzes').where(q => q.sessionId === s.id);
        if (!polls.length || !qz.length) continue;
        const pids = new Set(polls.map(p => p.id));
        const pc = new Map();
        for (const x of ctx.db.t('poll_responses').where(x => pids.has(x.pollId) && x.userId)) {
          const o = pc.get(x.userId) || { c: 0, n: 0 };
          o.n++;
          if (x.score > 0) o.c++;
          pc.set(x.userId, o);
        }
        const qids = new Set(qz.map(q => q.id));
        const qp = new Map();
        for (const a of ctx.db
          .t('quiz_attempts')
          .where(a => qids.has(a.quizId) && a.submittedAt && a.max > 0)) {
          const o = qp.get(a.userId) || [];
          o.push((100 * a.score) / a.max);
          qp.set(a.userId, o);
        }
        const both = [...pc.keys()].filter(u => qp.has(u));
        const x = both.map(u => (100 * pc.get(u).c) / polls.length),
          y = both.map(u => qp.get(u).reduce((p, q) => p + q, 0) / qp.get(u).length);
        const rr = both.length >= 5 ? ctx.kit.stats.pearson(x, y) : null;
        rows.push({
          title: ctx.kit.cls(s).title,
          n: both.length,
          r: rr === null ? null : Math.round(rr * 100) / 100,
          read:
            rr === null
              ? 'not enough students (need 5)'
              : Math.abs(rr) >= 0.5
                ? rr > 0
                  ? 'polls predict the quiz well'
                  : 'polls run opposite to the quiz'
                : 'polls are a weak predictor',
        });
      }
      return { rows };
    });
  },
});
