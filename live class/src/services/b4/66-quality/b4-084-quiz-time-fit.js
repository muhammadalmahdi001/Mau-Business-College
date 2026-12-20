// B4-084: compares a timed quiz's limit with how long students actually took.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'quiz-time-fit',
  code: 'B4-084',
  group: 'quality',
  order: 320,
  scope: 'session',
  who: ['teaching'],
  name: 'Quiz time-limit fit: limit vs actual completion times',
  summary:
    'For each timed quiz with 5+ submitted attempts: median and 90th-percentile time taken versus the limit, and the share of attempts that used over 95% of it. Under 60% at the 90th percentile suggests a lax limit; many near the limit suggest it is too tight.',
  actions: [
    get(
      'Check limits',
      '/api/v1/sessions/:sid/b4/quiz-time-fit',
      tbl(
        'quizzes',
        'title|Quiz',
        'limitMin|Limit (min)',
        'n|Attempts',
        'medianMin|Median (min)',
        'p90Min|90th pct (min)',
        'nearLimitPct|Used >95%|pct',
        'verdict|Verdict',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/quiz-time-fit', { need: 'teaching' }, r => ({
      quizzes: ctx.db
        .t('quizzes')
        .where(q => q.sessionId === r.session.id && q.timeLimitSec)
        .map(q => {
          const t = ctx.db
            .t('quiz_attempts')
            .where(a => a.quizId === q.id && a.submittedAt && a.startedAt)
            .map(a => (a.submittedAt - a.startedAt) / 1000);
          const lim = q.timeLimitSec;
          if (t.length < 5)
            return {
              title: q.title,
              limitMin: stats.round(lim / 60, 1),
              n: t.length,
              medianMin: null,
              p90Min: null,
              nearLimitPct: null,
              verdict: 'too few attempts',
            };
          const p90 = stats.quantile(t, 0.9),
            near = stats.pct(t.filter(x => x >= 0.95 * lim).length, t.length);
          return {
            title: q.title,
            limitMin: stats.round(lim / 60, 1),
            n: t.length,
            medianMin: stats.round(stats.median(t) / 60, 1),
            p90Min: stats.round(p90 / 60, 1),
            nearLimitPct: near,
            verdict:
              near >= 20 ? 'limit may be too tight' : p90 < 0.6 * lim ? 'limit looks generous' : 'fits',
          };
        }),
    }));
  },
});
