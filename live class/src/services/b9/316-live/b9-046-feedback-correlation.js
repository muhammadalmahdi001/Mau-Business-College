// B9-046: how clarity, pace and tech ratings move together across all feedback of a cohort (Pearson r).
import { rpt, needCohortId, stats, round } from '../../../lib/b9.js';
export default rpt({
  id: 'feedback-correlation',
  code: 'B9-046',
  group: 'live9',
  order: 2046,
  path: '/api/v1/b9/live/feedback-correlation',
  name: 'Feedback correlation: do poor audio or pace drag clarity down?',
  summary:
    'Pearson correlation between the clarity, pace and tech ratings of every feedback form for a cohort (needs 8 or more forms). A strong positive link between tech and clarity says students judged the lesson by how well they could hear and see it, which points at the network rather than the teaching.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'pair', label: 'Pair' },
    { key: 'r', label: 'r' },
    { key: 'reading', label: 'Reading' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r);
    const ids = new Set(ctx.kit.endedSessions({ cohortId: id }).map(s => s.id));
    const f = ctx.db
      .t('feedback')
      .where(x => ids.has(x.sessionId) && [x.clarity, x.pace, x.tech].every(Number.isFinite));
    if (f.length < 8)
      return { rows: [], forms: f.length, summary: `Only ${f.length} feedback form(s); need 8.` };
    const col = k => f.map(x => x[k]);
    const read = v =>
      v === null
        ? 'no spread in the ratings'
        : Math.abs(v) >= 0.6
          ? 'strong'
          : Math.abs(v) >= 0.3
            ? 'moderate'
            : 'weak';
    const rows = [
      ['clarity', 'pace'],
      ['clarity', 'tech'],
      ['pace', 'tech'],
    ].map(([a, b]) => {
      const v = stats.pearson(col(a), col(b));
      return { pair: `${a} ↔ ${b}`, r: v === null ? null : round(v, 2), reading: read(v) };
    });
    return { rows, forms: f.length, summary: `${f.length} feedback form(s) analysed.` };
  },
});
