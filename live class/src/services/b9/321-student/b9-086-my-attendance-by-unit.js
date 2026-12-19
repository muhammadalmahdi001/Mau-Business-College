// B9-086: the student’s attendance percentage in each unit of study.
import { rpt, subject, endedOf, pctOf } from '../../../lib/b9.js';
export default rpt({
  id: 'my-attendance-by-unit',
  code: 'B9-086',
  group: 'student9',
  order: 2086,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/attendance-by-unit',
  name: 'My attendance by unit: where I am strong and where I keep missing',
  summary:
    'Counted classes (present, late, left early, absent; excused ignored) per unit of study with the attended share. Units below 75% are marked so the student knows which unit to protect before it affects the result.',
  fields: [{ name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true }],
  cols: [
    { key: 'unitId', label: 'Unit' },
    { key: 'counted', label: 'Counted' },
    { key: 'attended', label: 'Attended' },
    { key: 'pct', label: 'Attended %' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const u = subject(ctx, r);
    const m = new Map();
    for (const s of endedOf(ctx)) {
      const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === u.id);
      if (!a) continue;
      const st = ctx.kit.statusOf(a);
      const unit = ctx.kit.cls(s).unitId;
      const o = m.get(unit) || m.set(unit, { n: 0, a: 0 }).get(unit);
      if (ctx.kit.ATTENDED.includes(st)) {
        o.n++;
        o.a++;
      } else if (st === 'absent') o.n++;
    }
    const rows = [...m]
      .filter(([, o]) => o.n)
      .map(([k, o]) => ({
        unitId: k,
        counted: o.n,
        attended: o.a,
        pct: pctOf(o.a, o.n),
        flag: pctOf(o.a, o.n) < 75 ? 'below 75%' : '',
      }))
      .sort((a, b) => a.pct - b.pct);
    return { rows, summary: `${rows.length} unit(s).` };
  },
});
