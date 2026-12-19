// B9-032: quiz pass rate per unit of study across all cohorts the caller can see.
import { rpt, quizzesOf, attemptsOf, round, clamp, cohortsOf } from '../../../lib/b9.js';
export default rpt({
  id: 'unit-pass-rates',
  code: 'B9-032',
  group: 'assess9',
  order: 2032,
  path: '/api/v1/b9/assess/unit-pass-rates',
  name: 'Unit pass rates: which units of study students pass and which they do not',
  summary:
    'Every submitted attempt of a finished quiz is credited to the unit of its class and counted as a pass at or above the pass mark (default 50%). Units are ranked from lowest to highest pass rate with the number of attempts and distinct students.',
  fields: [{ name: 'passMark', label: 'Pass mark (%)', type: 'number', default: 50, optional: true }],
  cols: [
    { key: 'unitId', label: 'Unit' },
    { key: 'attempts', label: 'Attempts' },
    { key: 'students', label: 'Students' },
    { key: 'passPct', label: 'Pass (%)' },
  ],
  run(ctx, r) {
    const pm = clamp(r.query.passMark, 50, 1, 100),
      ok = new Set(cohortsOf(ctx, r));
    const m = new Map();
    for (const q of quizzesOf(ctx)) {
      const c = ctx.kit.cls(ctx.db.t('sessions').get(q.sessionId) || {});
      if (!c || !ok.has(c.cohortId)) continue;
      const o = m.get(c.unitId) || m.set(c.unitId, { n: 0, p: 0, u: new Set() }).get(c.unitId);
      for (const a of attemptsOf(ctx, q)) {
        o.n++;
        o.u.add(a.userId);
        if ((100 * a.score) / a.max >= pm) o.p++;
      }
    }
    const rows = [...m]
      .filter(([, o]) => o.n)
      .map(([u, o]) => ({
        unitId: u,
        attempts: o.n,
        students: o.u.size,
        passPct: round((100 * o.p) / o.n, 1),
      }))
      .sort((a, b) => a.passPct - b.passPct);
    return { rows, summary: `${rows.length} unit(s).` };
  },
});
