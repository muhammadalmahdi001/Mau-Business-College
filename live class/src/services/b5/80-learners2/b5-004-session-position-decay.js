// B5-004: attendance rate by class position (1st, 2nd, 3rd…) with a least-squares slope, to show whether a cohort fades as the course goes on.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'session-position-decay',
  code: 'B5-004',
  group: 'learners2',
  order: 303,
  who: ['trainer', 'admin'],
  name: 'Session-position decay: attendance by class number with trend slope',
  summary:
    'Attendance % of each ended class in order, plus the slope in percentage points per class. A slope below −2 points per class is called “fading”; above +2 “growing”.',
  actions: [
    get(
      'Trend',
      '/api/v1/b5/learners/position-decay',
      tbl(
        'rows',
        'n|Class #',
        'title|Class',
        'at|Date|time',
        'attended|Attended',
        'counted|Counted',
        'pct|Rate %',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/learners/position-decay',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const rows = M.sessions.map((s, i) => {
          const att = ctx.kit.attendanceOf(s.id).map(a => ctx.kit.statusOf(a));
          const a = att.filter(x => ctx.kit.ATTENDED.includes(x)).length,
            c = att.filter(x => ctx.kit.COUNTED.includes(x)).length;
          return {
            n: i + 1,
            title: ctx.kit.cls(s)?.title,
            at: s.actualStart || s.plannedStart,
            attended: a,
            counted: c,
            pct: c ? r1((100 * a) / c) : null,
          };
        });
        const pts = rows.filter(x => x.pct !== null);
        const lr =
          pts.length >= 3
            ? ctx.kit.stats.linreg(
                pts.map(x => x.n),
                pts.map(x => x.pct),
              )
            : null;
        const slope = lr ? r1(lr.slope, 2) : null;
        return {
          rows,
          slope,
          verdict:
            slope === null ? 'needs 3+ classes' : slope < -2 ? 'fading' : slope > 2 ? 'growing' : 'stable',
        };
      },
    );
  },
});
