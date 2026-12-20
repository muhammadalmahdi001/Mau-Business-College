// B8-033: converts a quiz’s percentages to grades with a configurable scale (default Distinction/Credit/Pass/Refer) after validating the scale.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor, attemptsOf, gradeScale, gradeOf } from '../../../lib/b8a.js';
export default rpt({
  id: 'grade-scale-converter',
  code: 'B8-033',
  group: 'assess8',
  order: 1205,
  path: '/api/v1/b8/assess/grade-scale',
  name: 'Grade scale converter: quiz percentages to grades with a validated scale',
  summary:
    'Scale JSON such as [{"min":80,"grade":"Distinction"},{"min":50,"grade":"Pass"},{"min":0,"grade":"Refer"}]. It must start at 0, have unique thresholds and at least two bands, otherwise it is refused. Each attempt gets the highest band whose minimum it reaches; the distribution is counted.',
  fields: [
    { name: 'quizId', label: 'Quiz id', type: 'text' },
    { name: 'scale', label: 'Scale JSON (optional)', type: 'text', optional: true },
  ],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'pct', label: '%' },
    { key: 'grade', label: 'Grade' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const sc = gradeScale(r.query.scale);
    if (!sc) throw new ctx.HttpError(400, 'invalid_scale');
    const rows = attemptsOf(ctx, q)
      .map(a => {
        const pct = round((100 * a.score) / a.max, 1);
        return { name: ctx.kit.userName(a.userId), pct, grade: gradeOf(sc, pct) };
      })
      .sort((a, b) => b.pct - a.pct);
    const dist = {};
    for (const x of rows) dist[x.grade] = (dist[x.grade] || 0) + 1;
    return {
      rows,
      distribution: dist,
      scale: sc,
      summary:
        Object.entries(dist)
          .map(([g, n]) => `${g}: ${n}`)
          .join(', ') || 'No attempts.',
    };
  },
});
