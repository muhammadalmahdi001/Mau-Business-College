// B5-011: students whose share of "excused" absences is unusually high compared with the cohort.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'excused-share-outliers',
  code: 'B5-011',
  group: 'learners2',
  order: 310,
  who: ['trainer', 'admin'],
  name: 'Excused-absence share outliers',
  summary:
    'Excused ÷ (excused + absent + attended) per student, for students with at least 4 recorded classes. Flags those at or above the threshold (default 30%) and shows the cohort median so a trainer can judge whether excuses are being over-used or genuinely needed.',
  actions: [
    get(
      'Share',
      '/api/v1/b5/learners/excused-share',
      tbl('rows', 'name|Student', 'excused|Excused', 'total|Recorded', 'pct|Excused %', 'flag|Flag|bool'),
      { fields: [F.cohort({}), F.num('th', 'Flag at ≥ %', 30)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/excused-share', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', th: 'num:1..100?' });
      ctx.kit.needCohort(r, b.cohortId);
      const th = b.th ?? 30;
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const rows = M.students
        .map(u => {
          let ex = 0,
            tot = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, u);
            if (st === 'excused') {
              ex++;
              tot++;
            } else if (ctx.kit.COUNTED.includes(st)) tot++;
          }
          return {
            name: ctx.kit.userName(u),
            excused: ex,
            total: tot,
            pct: tot ? r1((100 * ex) / tot) : null,
          };
        })
        .filter(x => x.total >= 4)
        .map(x => ({ ...x, flag: x.pct >= th }))
        .sort((a, c) => c.pct - a.pct);
      return {
        threshold: th,
        cohortMedianPct: rows.length ? ctx.kit.stats.median(rows.map(x => x.pct)) : null,
        rows,
      };
    });
  },
});
