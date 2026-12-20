// B9-034: for timed quizzes, the share of attempts that used more than 90% of the allowed time.
import { rpt, quizzesOf, attemptsOf, mine, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'time-limit-tightness',
  code: 'B9-034',
  group: 'assess9',
  order: 2034,
  path: '/api/v1/b9/assess/time-tightness',
  name: 'Time-limit tightness: timed quizzes that most students could barely finish',
  summary:
    'Only quizzes with a time limit are considered. When more than the chosen share (default 40%) of attempts used over 90% of the limit, the limit is probably too tight and is measuring speed rather than knowledge. The median time used is shown as a fraction of the limit.',
  fields: [{ name: 'share', label: 'Flag when share over (%)', type: 'number', default: 40, optional: true }],
  cols: [
    { key: 'title', label: 'Quiz' },
    { key: 'limitMin', label: 'Limit (min)' },
    { key: 'attempts', label: 'Attempts' },
    { key: 'nearLimitPct', label: 'Over 90% used (%)' },
    { key: 'medianUsedPct', label: 'Median used (%)' },
  ],
  run(ctx, r) {
    const th = clamp(r.query.share, 40, 1, 100);
    const rows = [];
    for (const q of quizzesOf(ctx)) {
      if (!q.timeLimitSec) continue;
      const s = ctx.db.t('sessions').get(q.sessionId);
      if (!s || !mine(ctx, r, s)) continue;
      const at = attemptsOf(ctx, q).filter(a => a.startedAt && a.submittedAt);
      if (at.length < 3) continue;
      const used = at
        .map(a => (100 * (a.submittedAt - a.startedAt)) / (q.timeLimitSec * 1000))
        .sort((a, b) => a - b);
      const near = used.filter(x => x > 90).length;
      const pctNear = (100 * near) / used.length;
      if (pctNear >= th)
        rows.push({
          title: q.title,
          limitMin: round(q.timeLimitSec / 60, 1),
          attempts: used.length,
          nearLimitPct: round(pctNear, 1),
          medianUsedPct: round(used[used.length >> 1], 1),
        });
    }
    rows.sort((a, b) => b.nearLimitPct - a.nearLimitPct);
    return { rows, summary: `${rows.length} quiz(zes) with a tight limit.` };
  },
});
