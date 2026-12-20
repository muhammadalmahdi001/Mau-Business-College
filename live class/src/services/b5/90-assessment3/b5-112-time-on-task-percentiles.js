// B5-112: how long attempts took per quiz (median, quartiles) and which attempts were far faster or slower than the rest.
import { svc, get, tbl, F, quant, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'time-on-task-percentiles',
  code: 'B5-112',
  group: 'assessment3',
  order: 506,
  who: ['trainer', 'admin'],
  name: 'Time-on-task percentiles per quiz with outliers',
  summary:
    'Minutes from start to submission for each quiz with 5+ attempts: 25th, 50th, 75th percentile and counts of attempts under 25% of the median (rushed) or over 3× the median (stalled or left open).',
  actions: [
    get(
      'Measure',
      '/api/v1/b5/assessment/time-on-task',
      tbl(
        'rows',
        'quiz|Quiz',
        'n|Attempts',
        'p25|P25 (min)',
        'median|Median (min)',
        'p75|P75 (min)',
        'rushed|Rushed',
        'stalled|Stalled',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/assessment/time-on-task',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const rows = [];
        for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
          for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id)) {
            const d = ctx.db
              .t('quiz_attempts')
              .where(a => a.quizId === q.id && a.submittedAt && a.startedAt && a.submittedAt >= a.startedAt)
              .map(a => (a.submittedAt - a.startedAt) / 60000);
            if (d.length < 5) continue;
            const m = quant(d, 0.5);
            rows.push({
              quiz: q.title,
              n: d.length,
              p25: r1(quant(d, 0.25), 2),
              median: r1(m, 2),
              p75: r1(quant(d, 0.75), 2),
              rushed: d.filter(x => x < m * 0.25).length,
              stalled: d.filter(x => x > m * 3).length,
            });
          }
        return { rows };
      },
    );
  },
});
