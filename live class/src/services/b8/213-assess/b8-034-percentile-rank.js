// B8-034: dense rank and mid-rank percentile of a student on one quiz; students see only their own position.
import { rpt, round } from '../../../lib/b8.js';
import { attemptsOf } from '../../../lib/b8a.js';
export default rpt({
  id: 'percentile-rank',
  code: 'B8-034',
  group: 'assess8',
  order: 1206,
  who: ['student', 'trainer', 'admin'],
  need: { need: 'any' },
  path: '/api/v1/b8/assess/percentile',
  name: 'Percentile rank: where a score sits among classmates, with ties handled',
  summary:
    'Percentile = (students below + half of the students with the same score) ÷ all students × 100. Dense rank gives tied students the same rank with no gaps. A student gets only their own rank and percentile (no names); staff get the full list.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'pct', label: 'Score %' },
    { key: 'rank', label: 'Dense rank' },
    { key: 'percentile', label: 'Percentile' },
  ],
  run(ctx, r) {
    const q = ctx.db.t('quizzes').get(String(r.query.quizId || ''));
    if (!q) throw new ctx.HttpError(404, 'quiz_not_found');
    const s = ctx.db.t('sessions').get(q.sessionId);
    const staff = ['trainer', 'admin'].includes(r.user.role);
    if (staff) ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'not_your_class');
    else
      ctx.kit.need(
        ctx.db.t('memberships').find(m => m.sessionId === s.id && m.userId === r.user.id) ||
          ctx.portal.isEnrolled(r.user.externalId, ctx.kit.cls(s).cohortId),
        403,
        'not_in_class',
      );
    const at = attemptsOf(ctx, q);
    const pcts = at.map(a => (100 * a.score) / a.max);
    const distinct = [...new Set(pcts.map(v => round(v, 6)))].sort((a, b) => b - a);
    const rowOf = a => {
      const v = (100 * a.score) / a.max;
      const below = pcts.filter(x => x < v - 1e-9).length,
        eq = pcts.filter(x => Math.abs(x - v) < 1e-9).length;
      return {
        name: ctx.kit.userName(a.userId),
        pct: round(v, 1),
        rank: distinct.indexOf(round(v, 6)) + 1,
        percentile: round((100 * (below + eq / 2)) / pcts.length, 1),
      };
    };
    if (!staff) {
      const me = at.find(a => a.userId === r.user.id);
      if (!me) throw new ctx.HttpError(404, 'no_attempt');
      const x = rowOf(me);
      return {
        rows: [{ ...x, name: 'You' }],
        of: at.length,
        summary: `You are in the ${x.percentile}th percentile of ${at.length}.`,
      };
    }
    const rows = at.map(rowOf).sort((a, b) => a.rank - b.rank);
    return { rows, of: at.length, summary: `${at.length} attempts, ${distinct.length} distinct scores.` };
  },
});
