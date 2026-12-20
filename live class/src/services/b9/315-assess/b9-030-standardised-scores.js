// B9-030: each student’s z-score on every quiz of the cohort and the mean z, so quizzes of different difficulty can be compared.
import { rpt, needCohortId, quizzesOf, attemptsOf, avg, sd, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'standardised-scores',
  code: 'B9-030',
  group: 'assess9',
  order: 2030,
  path: '/api/v1/b9/assess/z-scores',
  name: 'Standardised scores: z-scores across quizzes of different difficulty',
  summary:
    'On each quiz with at least 5 attempts a student’s percentage is turned into a z-score (distance from the class mean in standard deviations). The mean z over the quizzes taken ranks students fairly even when one quiz was hard and another easy. Students with fewer than the chosen number of quizzes are left out.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minQuizzes', label: 'Minimum quizzes', type: 'number', default: 2, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'quizzes', label: 'Quizzes' },
    { key: 'meanZ', label: 'Mean z' },
    { key: 'bestZ', label: 'Best z' },
    { key: 'worstZ', label: 'Worst z' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      min = clamp(r.query.minQuizzes, 2, 1, 50);
    const per = new Map();
    for (const q of quizzesOf(ctx, { cohortId: id })) {
      const at = attemptsOf(ctx, q);
      if (at.length < 5) continue;
      const p = at.map(a => (100 * a.score) / a.max),
        m = avg(p),
        s = sd(p);
      if (!s) continue;
      at.forEach((a, i) => (per.get(a.userId) || per.set(a.userId, []).get(a.userId)).push((p[i] - m) / s));
    }
    const rows = [...per]
      .filter(([, z]) => z.length >= min)
      .map(([u, z]) => ({
        student: ctx.kit.userName(u),
        quizzes: z.length,
        meanZ: round(avg(z), 2),
        bestZ: round(Math.max(...z), 2),
        worstZ: round(Math.min(...z), 2),
      }))
      .sort((a, b) => b.meanZ - a.meanZ);
    return { rows, summary: `${rows.length} student(s) ranked by mean z.` };
  },
});
