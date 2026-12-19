// B5-005: histogram of how many minutes after the planned start attendees were first admitted, in fixed buckets.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
const BK = [
  ['on time (0)', 0, 0],
  ['1–5 min', 1, 5],
  ['6–10 min', 6, 10],
  ['11–20 min', 11, 20],
  ['over 20 min', 21, 1e9],
];
export default svc({
  id: 'lateness-histogram',
  code: 'B5-005',
  group: 'learners2',
  order: 304,
  who: ['trainer', 'admin'],
  name: 'Lateness histogram: minutes after planned start, bucketed',
  summary:
    'Counts every attended record by minutes between planned start and first admission (negative = early counts as on time). Shows whether lateness is a few minutes or a real problem.',
  actions: [
    get(
      'Histogram',
      '/api/v1/b5/learners/lateness-histogram',
      tbl('rows', 'bucket|Minutes late', 'count|Records', 'pct|Share %'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/learners/lateness-histogram',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const counts = BK.map(() => 0);
        let n = 0,
          sum = 0;
        const all = [];
        for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
          for (const a of ctx.kit.attendanceOf(s.id)) {
            if (!ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))) continue;
            const m = ctx.kit.lateMin(s, a);
            if (m === null) continue;
            const i = BK.findIndex(x => m >= x[1] && m <= x[2]);
            counts[i]++;
            n++;
            sum += m;
            all.push(m);
          }
        return {
          n,
          meanMin: n ? r1(sum / n) : null,
          p90Min: n ? ctx.kit.stats.quantile(all, 0.9) : null,
          rows: BK.map((x, i) => ({
            bucket: x[0],
            count: counts[i],
            pct: n ? r1((100 * counts[i]) / n) : null,
          })),
        };
      },
    );
  },
});
