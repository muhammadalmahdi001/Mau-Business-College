// B7-039: average quiz result by the hour block in which the quiz ran, so timetable slots with systematically lower results stand out.
import { svc, get, tbl, F, round, nairobi } from '../../../lib/b7.js';
export default svc({
  id: 'quiz-time-of-day-effect',
  code: 'B7-039',
  group: 'analytics7',
  order: 847,
  who: ['trainer', 'admin'],
  name: 'Quiz time-of-day effect: average results by the part of the day the quiz was taken',
  summary:
    'Groups submitted attempts of full quizzes by the Nairobi time block of the class start (before 10:00, 10:00–12:59, 13:00–15:59, 16:00 and later) and reports attempts, students and mean percentage per block with the gap to the overall mean. Needs at least 20 attempts in a block before a gap is shown; correlation is not proof of cause.',
  actions: [
    get(
      'By time block',
      '/api/v1/b7/analytics/quiz-time-of-day',
      tbl(
        'rows',
        'block|Time block',
        'attempts|Attempts',
        'students|Students',
        'mean|Mean %',
        'gap|Gap to overall',
      ),
      { auto: true, fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    const blk = h =>
      h < 10 ? 'before 10:00' : h < 13 ? '10:00-12:59' : h < 16 ? '13:00-15:59' : '16:00 or later';
    ctx.route(
      'GET',
      '/api/v1/b7/analytics/quiz-time-of-day',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const g = new Map();
        let all = [];
        for (const a of ctx.db.t('quiz_attempts').where(a => a.submittedAt && a.max > 0)) {
          const q = ctx.db.t('quizzes').get(a.quizId);
          if (!q || q.kind === 'quick' || q.drill) continue;
          const s = ctx.db.t('sessions').get(a.sessionId);
          const c = s && ctx.db.t('classes').get(s.classId);
          if (
            !c ||
            (r.query.cohortId && c.cohortId !== r.query.cohortId) ||
            !ctx.kit.canSeeCohort(r.user, c.cohortId)
          )
            continue;
          const b = blk(nairobi(s.actualStart || s.plannedStart).getUTCHours());
          const x = g.get(b) || { n: 0, sum: 0, u: new Set() };
          const p = (100 * a.score) / a.max;
          x.n++;
          x.sum += p;
          x.u.add(a.userId);
          g.set(b, x);
          all.push(p);
        }
        const overall = all.length ? all.reduce((x, y) => x + y, 0) / all.length : null;
        const rows = ['before 10:00', '10:00-12:59', '13:00-15:59', '16:00 or later']
          .filter(b => g.has(b))
          .map(b => {
            const x = g.get(b);
            const mean = x.sum / x.n;
            return {
              block: b,
              attempts: x.n,
              students: x.u.size,
              mean: round(mean, 1),
              gap: x.n >= 20 && overall !== null ? round(mean - overall, 1) : 'needs 20 attempts',
            };
          });
        return { overall: overall === null ? null : round(overall, 1), rows };
      },
    );
  },
});
