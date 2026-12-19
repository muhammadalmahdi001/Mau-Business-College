// B5-001: Wilson 95% interval around each student's attendance rate, so "2 of 2" is not mistaken for certainty and "6 of 10" is judged against a target fairly.
import { svc, get, tbl, F, wilson, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'attendance-wilson',
  code: 'B5-001',
  group: 'learners2',
  order: 300,
  who: ['trainer', 'admin'],
  name: 'Attendance confidence interval: Wilson 95% bounds per student',
  summary:
    'For every student: attended ÷ counted classes with a Wilson 95% interval. “Reliably below target” means even the upper bound is under the target, so it is not small-sample noise.',
  actions: [
    get(
      'Intervals',
      '/api/v1/b5/learners/wilson',
      tbl(
        'rows',
        'name|Student',
        'attended|Attended',
        'counted|Counted',
        'pct|Rate %',
        'lo|Low %',
        'hi|High %',
        'verdict|Verdict',
      ),
      { fields: [F.cohort({}), F.num('target', 'Target %', 75)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/wilson', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', target: 'num:1..100?' });
      ctx.kit.needCohort(r, b.cohortId);
      const target = b.target ?? 75;
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const rows = M.students
        .map(u => {
          const x = M.rate(u);
          const w = wilson(x.attended, x.counted);
          if (!w) return null;
          const lo = r1(w.lo * 100),
            hi = r1(w.hi * 100);
          return {
            name: ctx.kit.userName(u),
            attended: x.attended,
            counted: x.counted,
            pct: x.pct,
            lo,
            hi,
            verdict:
              hi < target
                ? 'reliably below target'
                : lo >= target
                  ? 'reliably at/above target'
                  : 'uncertain (too few classes)',
          };
        })
        .filter(Boolean)
        .sort((a, c) => a.hi - c.hi);
      return { target, rows, reliablyBelow: rows.filter(x => x.verdict === 'reliably below target').length };
    });
  },
});
