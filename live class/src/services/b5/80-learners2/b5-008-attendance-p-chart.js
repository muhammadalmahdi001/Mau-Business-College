// B5-008: statistical process control (p-chart) on class attendance: which classes were unusually low or high given normal variation.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'attendance-p-chart',
  code: 'B5-008',
  group: 'learners2',
  order: 307,
  who: ['trainer', 'admin'],
  name: 'Attendance p-chart: classes outside 3-sigma control limits',
  summary:
    'Centre line = overall attendance rate. Each class gets limits p ± 3·√(p(1−p)/n) using its own number of counted students. A class below the lower limit is a special cause (weather, clash, outage) rather than normal ups and downs.',
  actions: [
    get(
      'Chart',
      '/api/v1/b5/learners/p-chart',
      tbl(
        'rows',
        'title|Class',
        'at|Date|time',
        'n|Counted',
        'pct|Rate %',
        'lcl|Lower %',
        'ucl|Upper %',
        'signal|Signal',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/p-chart', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const list = [];
      let A = 0,
        N = 0;
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId })) {
        const st = ctx.kit
          .attendanceOf(s.id)
          .map(a => ctx.kit.statusOf(a))
          .filter(x => ctx.kit.COUNTED.includes(x));
        if (!st.length) continue;
        const a = st.filter(x => ctx.kit.ATTENDED.includes(x)).length;
        A += a;
        N += st.length;
        list.push({ s, a, n: st.length });
      }
      const p = N ? A / N : 0;
      const rows = list.map(({ s, a, n }) => {
        const se = Math.sqrt((p * (1 - p)) / n),
          lcl = Math.max(0, p - 3 * se),
          ucl = Math.min(1, p + 3 * se),
          x = a / n;
        return {
          title: ctx.kit.cls(s)?.title,
          at: s.actualStart || s.plannedStart,
          n,
          pct: r1(100 * x),
          lcl: r1(100 * lcl),
          ucl: r1(100 * ucl),
          signal: x < lcl ? 'below lower limit' : x > ucl ? 'above upper limit' : 'in control',
        };
      });
      return { centrePct: r1(100 * p), rows, signals: rows.filter(x => x.signal !== 'in control').length };
    });
  },
});
