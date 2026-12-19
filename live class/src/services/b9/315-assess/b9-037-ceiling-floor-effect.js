// B9-037: quizzes where many students scored full marks (too easy) or nothing (too hard).
import { rpt, quizzesOf, attemptsOf, mine, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'ceiling-floor-effect',
  code: 'B9-037',
  group: 'assess9',
  order: 2037,
  path: '/api/v1/b9/assess/ceiling-floor',
  name: 'Ceiling and floor effect: quizzes that could not tell students apart',
  summary:
    'When 40% or more of attempts have full marks (ceiling) or 25% or more have zero (floor), the quiz cannot separate stronger from weaker students. Limits are adjustable. Needs at least 5 attempts.',
  fields: [
    { name: 'ceilingPct', label: 'Ceiling share (%)', type: 'number', default: 40, optional: true },
    { name: 'floorPct', label: 'Floor share (%)', type: 'number', default: 25, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Quiz' },
    { key: 'attempts', label: 'Attempts' },
    { key: 'fullPct', label: 'Full marks (%)' },
    { key: 'zeroPct', label: 'Zero (%)' },
    { key: 'verdict', label: 'Verdict' },
  ],
  run(ctx, r) {
    const c = clamp(r.query.ceilingPct, 40, 5, 100),
      f = clamp(r.query.floorPct, 25, 5, 100);
    const rows = [];
    for (const q of quizzesOf(ctx)) {
      const s = ctx.db.t('sessions').get(q.sessionId);
      if (!s || !mine(ctx, r, s)) continue;
      const at = attemptsOf(ctx, q);
      if (at.length < 5) continue;
      const full = (100 * at.filter(a => a.score >= a.max).length) / at.length,
        zero = (100 * at.filter(a => a.score <= 0).length) / at.length;
      if (full >= c || zero >= f)
        rows.push({
          title: q.title,
          attempts: at.length,
          fullPct: round(full, 1),
          zeroPct: round(zero, 1),
          verdict: full >= c ? 'too easy (ceiling)' : 'too hard (floor)',
        });
    }
    return { rows, summary: `${rows.length} quiz(zes) with a ceiling or floor effect.` };
  },
});
