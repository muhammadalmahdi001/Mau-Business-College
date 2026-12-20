// B8-035: quiz attempts finished implausibly fast yet scoring above the median.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor, attemptsOf } from '../../../lib/b8a.js';
const med = a => {
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export default rpt({
  id: 'rush-answer-detector',
  code: 'B8-035',
  group: 'assess8',
  order: 1207,
  path: '/api/v1/b8/assess/rush-answers',
  name: 'Rush-answer detector: very fast finishes with above-median scores',
  summary:
    'An attempt is flagged when its duration is under max(15 s, 1.5 s × questions) or under 25% of the median duration, and its score is above the median score. This pattern suggests the answers were known beforehand; it is a lead for review, not proof.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'seconds', label: 'Seconds taken' },
    { key: 'pct', label: 'Score %' },
    { key: 'threshold', label: 'Threshold (s)' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const at = attemptsOf(ctx, q).filter(a => a.startedAt && a.submittedAt >= a.startedAt);
    if (at.length < 4) return { rows: [], summary: 'Fewer than 4 timed attempts.' };
    const dur = at.map(a => (a.submittedAt - a.startedAt) / 1000),
      md = med(dur),
      sc = med(at.map(a => a.score / a.max));
    const thr = Math.max(15, 1.5 * q.questions.length, 0);
    const rows = [];
    at.forEach((a, i) => {
      const lim = Math.max(thr, 0.25 * md);
      if (dur[i] < lim && a.score / a.max > sc)
        rows.push({
          name: ctx.kit.userName(a.userId),
          seconds: round(dur[i], 1),
          pct: round((100 * a.score) / a.max, 1),
          threshold: round(lim, 1),
        });
    });
    return {
      rows,
      medianSeconds: round(md, 1),
      summary: `${rows.length} suspiciously fast attempt(s); median time ${round(md, 0)} s.`,
    };
  },
});
