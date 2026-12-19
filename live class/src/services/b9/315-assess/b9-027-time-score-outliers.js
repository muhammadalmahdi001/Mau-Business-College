// B9-027: attempt durations compared with the class; very slow low scorers and very fast high scorers are listed.
import { rpt, quizFor, attemptsOf, avg, sd, round } from '../../../lib/b9.js';
export default rpt({
  id: 'time-score-outliers',
  code: 'B9-027',
  group: 'assess9',
  order: 2027,
  path: '/api/v1/b9/assess/time-score',
  name: 'Time and score outliers: slow strugglers and very fast finishers',
  summary:
    'Duration is submit time minus start time. Durations more than 2 standard deviations from the class mean are flagged: slow with a below-median score (may need help or more time) or fast with an above-median score (may have seen the questions before). Needs 6 or more attempts.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'minutes', label: 'Minutes' },
    { key: 'z', label: 'z (time)' },
    { key: 'pct', label: 'Score (%)' },
    { key: 'reading', label: 'Reading' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const at = attemptsOf(ctx, q).filter(a => a.startedAt && a.submittedAt > a.startedAt);
    if (at.length < 6) return { rows: [], summary: 'Fewer than 6 timed attempts.' };
    const d = at.map(a => a.submittedAt - a.startedAt),
      m = avg(d),
      s = sd(d) || 1;
    const pcts = at.map(a => (100 * a.score) / a.max).sort((x, y) => x - y),
      med = pcts[pcts.length >> 1];
    const rows = [];
    at.forEach((a, i) => {
      const z = (d[i] - m) / s,
        p = (100 * a.score) / a.max;
      if (z > 2 && p < med)
        rows.push({
          student: ctx.kit.userName(a.userId),
          minutes: round(d[i] / 60000, 1),
          z: round(z, 2),
          pct: round(p, 1),
          reading: 'slow, below median: may need support',
        });
      else if (z < -2 && p > med)
        rows.push({
          student: ctx.kit.userName(a.userId),
          minutes: round(d[i] / 60000, 1),
          z: round(z, 2),
          pct: round(p, 1),
          reading: 'fast, above median: check exposure',
        });
    });
    return { rows, summary: `${rows.length} outlier(s) in ${at.length} attempt(s).` };
  },
});
