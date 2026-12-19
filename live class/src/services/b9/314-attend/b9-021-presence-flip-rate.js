// B9-021: how often a student’s attendance flips between attended and absent from one class to the next.
import { rpt, needCohortId, round } from '../../../lib/b9.js';
export default rpt({
  id: 'presence-flip-rate',
  code: 'B9-021',
  group: 'attend9',
  order: 2021,
  path: '/api/v1/b9/attend/flip-rate',
  name: 'Presence flip rate: on-again off-again attenders',
  summary:
    'Walking through a student’s counted classes in order, each change between attended and absent is a flip. Flips divided by the possible changes gives a rate: 0 means a steady record (all in or all out), near 1 means alternating. High flip rates with a middling attendance share usually mean an outside commitment rather than disengagement.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minFlipRate', label: 'Show at least', type: 'number', default: 0.5, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'counted', label: 'Counted' },
    { key: 'flips', label: 'Flips' },
    { key: 'rate', label: 'Flip rate' },
    { key: 'attendedPct', label: 'Attended (%)' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      min = Number(r.query.minFlipRate ?? 0.5);
    const M = ctx.kit.matrix({ cohortId: id });
    const rows = [];
    for (const u of M.students) {
      const seq = M.sessions
        .map(s => M.status(s.id, u))
        .filter(x => ctx.kit.ATTENDED.includes(x) || x === 'absent')
        .map(x => (x === 'absent' ? 0 : 1));
      if (seq.length < 5) continue;
      let f = 0;
      for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) f++;
      const rate = f / (seq.length - 1);
      if (rate >= min)
        rows.push({
          student: ctx.kit.userName(u),
          counted: seq.length,
          flips: f,
          rate: round(rate, 2),
          attendedPct: round((100 * seq.filter(Boolean).length) / seq.length, 1),
        });
    }
    rows.sort((a, b) => b.rate - a.rate);
    return { rows, summary: `${rows.length} student(s) flip at least ${min}.` };
  },
});
