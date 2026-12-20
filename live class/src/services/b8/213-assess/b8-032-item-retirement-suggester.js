// B8-032: quiz items that should be retired: no or negative discrimination, or answered right/wrong by nearly everyone.
import { rpt, round } from '../../../lib/b8.js';
import { quizzesOf, matrixOf, itemRest } from '../../../lib/b8a.js';
export default rpt({
  id: 'item-retirement-suggester',
  code: 'B8-032',
  group: 'assess8',
  order: 1204,
  path: '/api/v1/b8/assess/retire-items',
  name: 'Item retirement suggester: questions that do not separate strong from weak students',
  summary:
    'For each finished quiz with at least N attempts (default 8): an item is suggested for retirement when its item–rest correlation is zero or negative, or share correct is above 95% or below 5%. The reason is given.',
  fields: [
    { name: 'cohortId', label: 'Cohort (optional)', ref: 'cohorts', optional: true },
    { name: 'minN', label: 'Min attempts', type: 'number', default: 8, optional: true },
  ],
  cols: [
    { key: 'quiz', label: 'Quiz' },
    { key: 'text', label: 'Question' },
    { key: 'p', label: 'Share correct' },
    { key: 'disc', label: 'Discrimination' },
    { key: 'reason', label: 'Reason' },
  ],
  run(ctx, r) {
    const minN = Math.max(3, Number(r.query.minN) || 8);
    const rows = [];
    for (const qz of quizzesOf(ctx, { cohortId: r.query.cohortId })) {
      const s = ctx.db.t('sessions').get(qz.sessionId);
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const { at, M } = matrixOf(ctx, qz);
      if (at.length < minN) continue;
      qz.questions.forEach((it, j) => {
        const p = M.reduce((x, y) => x + y[j], 0) / at.length,
          d = itemRest(M, j);
        const why = [];
        if (d !== null && d <= 0) why.push('discrimination ≤ 0');
        if (p > 0.95) why.push('almost everyone right');
        if (p < 0.05) why.push('almost everyone wrong');
        if (why.length)
          rows.push({
            quiz: qz.title,
            text: it.text,
            p: round(p, 2),
            disc: d === null ? null : round(d, 2),
            reason: why.join(', '),
          });
      });
    }
    return { rows, summary: `${rows.length} item(s) suggested for retirement.` };
  },
});
