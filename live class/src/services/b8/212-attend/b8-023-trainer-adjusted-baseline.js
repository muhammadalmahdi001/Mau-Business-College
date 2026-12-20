// B8-023: each trainer's attendance compared with what each cohort's own overall rate predicts for the classes they led.
import { rpt, round } from '../../../lib/b8.js';
export default rpt({
  id: 'trainer-adjusted-baseline',
  code: 'B8-023',
  group: 'attend8',
  order: 1109,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/attend/trainer-baseline',
  name: 'Trainer-adjusted attendance baseline: attendance above or below what the cohort normally gives',
  summary:
    'Expected attended = counted records in a class × the cohort’s overall attendance rate. Residual = (actual − expected) ÷ counted records, in percentage points. Trainers with fewer records than the minimum (default 20) are shown but not ranked. Admin only.',
  fields: [{ name: 'minRecords', label: 'Min records', type: 'number', default: 20, optional: true }],
  cols: [
    { key: 'trainer', label: 'Trainer' },
    { key: 'records', label: 'Records' },
    { key: 'actualPct', label: 'Actual %' },
    { key: 'expectedPct', label: 'Expected %' },
    { key: 'residualPts', label: 'Residual (pts)' },
  ],
  run(ctx, r) {
    const min = Math.max(1, Number(r.query.minRecords) || 20);
    const cohort = new Map(),
      tr = new Map();
    for (const s of ctx.kit.endedSessions()) {
      const c = ctx.kit.cls(s);
      let a = 0,
        n = 0;
      for (const x of ctx.kit.attendanceOf(s.id)) {
        const st = ctx.kit.statusOf(x);
        if (ctx.kit.ATTENDED.includes(st)) {
          a++;
          n++;
        } else if (st === 'absent') n++;
      }
      const k = cohort.get(c.cohortId) || { a: 0, n: 0 };
      k.a += a;
      k.n += n;
      cohort.set(c.cohortId, k);
      const l = ctx.kit.leadIdOf(s);
      const t = tr.get(l) || { per: [] };
      t.per.push({ cohort: c.cohortId, a, n });
      tr.set(l, t);
    }
    const rows = [...tr]
      .map(([l, t]) => {
        let A = 0,
          N = 0,
          E = 0;
        for (const p of t.per) {
          const k = cohort.get(p.cohort);
          A += p.a;
          N += p.n;
          E += k.n ? (p.n * k.a) / k.n : 0;
        }
        return {
          trainer: ctx.kit.userName(l),
          records: N,
          actualPct: N ? round((100 * A) / N, 1) : null,
          expectedPct: N ? round((100 * E) / N, 1) : null,
          residualPts: N ? round((100 * (A - E)) / N, 1) : null,
          ranked: N >= min,
        };
      })
      .sort((a, b) => b.ranked - a.ranked || (b.residualPts ?? -99) - (a.residualPts ?? -99));
    return { rows, summary: `${rows.filter(x => x.ranked).length} trainer(s) ranked.` };
  },
});
