// B8-037: improvement of each student’s last three quiz results over their first three, standardised against the cohort’s improvements.
import { rpt, round } from '../../../lib/b8.js';
export default rpt({
  id: 'growth-index',
  code: 'B8-037',
  group: 'assess8',
  order: 1209,
  path: '/api/v1/b8/assess/growth-index',
  name: 'Growth index: personal improvement against the student’s own start',
  summary:
    'Gain = mean of the last three quiz percentages − mean of the first three (students with at least 6 quizzes). The index is the gain’s z-score within the cohort, so “+1” means improving one standard deviation more than the typical classmate. Compares students with themselves, not with others’ marks.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'quizzes', label: 'Quizzes' },
    { key: 'first3', label: 'First 3 mean %' },
    { key: 'last3', label: 'Last 3 mean %' },
    { key: 'gain', label: 'Gain (pts)' },
    { key: 'z', label: 'Growth index' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const m = a => a.reduce((x, y) => x + y, 0) / a.length;
    const rows = [];
    for (const uid of ctx.kit.cohortUserIds(cid).filter(u => ctx.kit.user(u)?.role === 'student')) {
      const ys = ctx.db
        .t('quiz_attempts')
        .where(
          a =>
            a.userId === uid &&
            a.submittedAt &&
            a.max > 0 &&
            ctx.db.t('quizzes').get(a.quizId)?.kind !== 'quick',
        )
        .sort((a, b) => a.submittedAt - b.submittedAt)
        .map(a => (100 * a.score) / a.max);
      if (ys.length < 6) continue;
      const f = m(ys.slice(0, 3)),
        l = m(ys.slice(-3));
      rows.push({
        name: ctx.kit.userName(uid),
        quizzes: ys.length,
        first3: round(f, 1),
        last3: round(l, 1),
        gain: round(l - f, 1),
        g: l - f,
      });
    }
    const mu = rows.length ? m(rows.map(x => x.g)) : 0,
      sd = rows.length > 1 ? Math.sqrt(rows.reduce((s, x) => s + (x.g - mu) ** 2, 0) / (rows.length - 1)) : 0;
    const out = rows
      .map(({ g, ...x }) => ({ ...x, z: sd ? round((g - mu) / sd, 2) : null }))
      .sort((a, b) => (b.z ?? -9) - (a.z ?? -9));
    return { rows: out, summary: `${out.length} student(s) with at least 6 quizzes.` };
  },
});
