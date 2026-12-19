// B9-066: attendance percentage per unit of study and cohort.
import { exportSvc, endedOf, cohortsOf, round } from '../../../lib/b9.js';
export default exportSvc({
  id: 'unit-attendance-csv',
  code: 'B9-066',
  order: 2066,
  path: '/api/v1/b9/reports/unit-attendance',
  file: 'unit-attendance.csv',
  name: 'Unit attendance CSV: attendance per unit and cohort',
  summary:
    'Every attendance record of ended classes is grouped by cohort and unit; the attended share of counted records (present, late, left early over those plus absent) is shown with the number of classes. Shows which units lose students.',
  cols: [
    { key: 'cohortId', label: 'Cohort' },
    { key: 'unitId', label: 'Unit' },
    { key: 'classes', label: 'Classes' },
    { key: 'records', label: 'Counted records' },
    { key: 'attendedPct', label: 'Attended %' },
  ],
  build(ctx, r) {
    const ok = new Set(cohortsOf(ctx, r));
    const m = new Map();
    for (const s of endedOf(ctx)) {
      const c = ctx.kit.cls(s);
      if (!ok.has(c.cohortId)) continue;
      const k = c.cohortId + '|' + c.unitId;
      const o = m.get(k) || m.set(k, { c: new Set(), a: 0, n: 0 }).get(k);
      o.c.add(s.id);
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const st = ctx.kit.statusOf(a);
        if (ctx.kit.ATTENDED.includes(st)) {
          o.a++;
          o.n++;
        } else if (st === 'absent') o.n++;
      }
    }
    const rows = [...m]
      .map(([k, o]) => [...k.split('|'), o.c.size, o.n, o.n ? round((100 * o.a) / o.n, 1) : null])
      .sort((a, b) => (a[4] ?? 101) - (b[4] ?? 101));
    return { head: ['cohort', 'unit', 'classes', 'counted_records', 'attended_pct'], rows };
  },
});
