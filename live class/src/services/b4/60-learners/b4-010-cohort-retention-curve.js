// B4-010: share of the cohort's ever-attending students present at each class in order, and the class where attendance first halves.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'cohort-retention-curve',
  code: 'B4-010',
  group: 'learners',
  order: 219,
  name: 'Cohort retention curve with half-life class',
  summary:
    'For each ended class in order: attended ÷ students who attended at least once. Half-life = first class whose rate is below half of the peak. Shows whether a cohort fades during a unit.',
  actions: [
    get(
      'Curve',
      '/api/v1/b4/learners/retention-curve',
      tbl('series', 'seq|Class #', 'at|Date|time', 'attended|Attended', 'pct|Of cohort|pct'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/retention-curve',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const ever = new Set();
        for (const s of M.sessions)
          for (const u of M.students) if (D.attended(M.status(s.id, u))) ever.add(u);
        const series = M.sessions.map((s, i) => {
          let n = 0;
          for (const u of ever) if (D.attended(M.status(s.id, u))) n++;
          return { seq: i + 1, at: D.sessionStart(s), attended: n, pct: stats.pct(n, ever.size) };
        });
        const peak = Math.max(0, ...series.map(x => x.pct || 0));
        const half = series.find(x => x.pct !== null && x.pct < peak / 2);
        return { everAttended: ever.size, peakPct: peak, halfLifeClass: half ? half.seq : null, series };
      },
    );
  },
});
