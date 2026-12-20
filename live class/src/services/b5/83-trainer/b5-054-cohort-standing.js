// B5-054: how each of your cohorts compares with all cohorts on attendance and quiz results: values, medians and rank.
import { svc, get, tbl, lib, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'cohort-standing',
  code: 'B5-054',
  group: 'trainer',
  order: 366,
  who: ['trainer', 'admin'],
  name: 'Cohort standing: your cohorts against the college median',
  summary:
    'Attendance % (counted classes) and mean quiz % for every cohort with ended classes. Trainers see their own cohorts marked against the median and rank of all cohorts, with only numbers for the others (no names), so context is available without exposing other trainers’ students.',
  actions: [
    get(
      'Standing',
      '/api/v1/b5/trainer/cohort-standing',
      tbl(
        'rows',
        'cohortId|Cohort',
        'mine|Mine|bool',
        'att|Attendance %',
        'attRank|Att. rank',
        'quiz|Quiz %',
        'quizRank|Quiz rank',
        'vsMedianAtt|Att. vs median',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route(
      'GET',
      '/api/v1/b5/trainer/cohort-standing',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const all = [];
        for (const co of new Set(
          ctx.db
            .t('classes')
            .all()
            .map(k => k.cohortId),
        )) {
          const M = ctx.kit.matrix({ cohortId: co });
          if (!M.sessions.length) continue;
          let a = 0,
            n = 0;
          for (const u of M.students) {
            const x = M.rate(u);
            a += x.attended;
            n += x.counted;
          }
          const Q = D.quizPct(M.sessions.map(s => s.id));
          const qv = [...Q.values()].map(x => x.pct);
          all.push({
            cohortId: co,
            mine: ctx.kit.canSeeCohort(r.user, co),
            att: n ? r1((100 * a) / n) : null,
            quiz: qv.length ? r1(qv.reduce((x, y) => x + y, 0) / qv.length) : null,
          });
        }
        const rank = k => {
          const s = all.filter(x => x[k] !== null).sort((a, b) => b[k] - a[k]);
          return c => {
            const i = s.findIndex(x => x.cohortId === c);
            return i < 0 ? null : i + 1;
          };
        };
        const ra = rank('att'),
          rq = rank('quiz');
        const med = ctx.kit.stats.median(all.filter(x => x.att !== null).map(x => x.att));
        const rows = all
          .map(x => ({
            ...x,
            attRank: ra(x.cohortId),
            quizRank: rq(x.cohortId),
            vsMedianAtt: x.att === null ? null : r1(x.att - med),
          }))
          .filter(x => r.user.role === 'admin' || x.mine || true)
          .map(x => (r.user.role === 'admin' || x.mine ? x : { ...x, cohortId: 'other cohort' }));
        return { medianAtt: r1(med), rows };
      },
    );
  },
});
