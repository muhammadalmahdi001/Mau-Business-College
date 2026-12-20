// B9-038: students in the bottom quarter of the class on two or more quizzes.
import { rpt, needCohortId, quizzesOf, attemptsOf, quantile, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'bottom-quartile-persistence',
  code: 'B9-038',
  group: 'assess9',
  order: 2038,
  path: '/api/v1/b9/assess/bottom-quartile',
  name: 'Persistent bottom quartile: students who are repeatedly in the lowest quarter',
  summary:
    'On every quiz with 8 or more attempts the 25th percentile is computed; attempts at or below it count as bottom-quartile. Students with at least the chosen number of such quizzes (default 2) are listed with how many quizzes they sat, which is a stronger signal than one bad day.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minTimes', label: 'At least N quizzes', type: 'number', default: 2, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'bottomTimes', label: 'Bottom quartile' },
    { key: 'quizzes', label: 'Quizzes sat' },
    { key: 'meanPct', label: 'Mean (%)' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      min = clamp(r.query.minTimes, 2, 1, 50);
    const per = new Map();
    for (const q of quizzesOf(ctx, { cohortId: id })) {
      const at = attemptsOf(ctx, q);
      if (at.length < 8) continue;
      const p = at.map(a => (100 * a.score) / a.max),
        cut = quantile(p, 0.25);
      at.forEach((a, i) => {
        const o = per.get(a.userId) || per.set(a.userId, { b: 0, n: 0, s: 0 }).get(a.userId);
        o.n++;
        o.s += p[i];
        if (p[i] <= cut) o.b++;
      });
    }
    const rows = [...per]
      .filter(([, o]) => o.b >= min)
      .map(([u, o]) => ({
        student: ctx.kit.userName(u),
        bottomTimes: o.b,
        quizzes: o.n,
        meanPct: round(o.s / o.n, 1),
      }))
      .sort((a, b) => b.bottomTimes - a.bottomTimes);
    return { rows, summary: `${rows.length} student(s) repeatedly in the bottom quartile.` };
  },
});
