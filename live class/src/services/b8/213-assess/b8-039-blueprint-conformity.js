// B8-039: how closely an existing quiz follows a difficulty blueprint, using each item’s measured share correct.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor, matrixOf } from '../../../lib/b8a.js';
export default rpt({
  id: 'blueprint-conformity',
  code: 'B8-039',
  group: 'assess8',
  order: 1211,
  path: '/api/v1/b8/assess/blueprint-conformity',
  name: 'Blueprint conformity: does the quiz have the planned mix of easy, medium and hard items',
  summary:
    'Band by measured share correct: easy above 85%, hard below 35%, otherwise medium. Blueprint is written easy:2,medium:3,hard:1. Conformity = Σ min(actual, planned) ÷ Σ planned × 100. Needs at least 5 attempts to measure.',
  fields: [
    { name: 'quizId', label: 'Quiz id', type: 'text' },
    { name: 'blueprint', label: 'Blueprint', type: 'text', default: 'easy:2,medium:3,hard:1' },
  ],
  cols: [
    { key: 'band', label: 'Band' },
    { key: 'planned', label: 'Planned' },
    { key: 'actual', label: 'Actual' },
    { key: 'diff', label: 'Difference' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const plan = { easy: 0, medium: 0, hard: 0 };
    for (const part of String(r.query.blueprint || 'easy:2,medium:3,hard:1').split(',')) {
      const [k, v] = part.split(':').map(x => x.trim());
      if (!(k in plan) || !/^\d+$/.test(v || '')) throw new ctx.HttpError(400, 'bad_blueprint');
      plan[k] = +v;
    }
    const { at, M } = matrixOf(ctx, q);
    if (at.length < 5) throw new ctx.HttpError(409, 'need_5_attempts');
    const act = { easy: 0, medium: 0, hard: 0 };
    q.questions.forEach((_, j) => {
      const p = M.reduce((x, y) => x + y[j], 0) / at.length;
      act[p > 0.85 ? 'easy' : p < 0.35 ? 'hard' : 'medium']++;
    });
    const tot = Object.values(plan).reduce((a, b) => a + b, 0);
    if (!tot) throw new ctx.HttpError(400, 'empty_blueprint');
    const ov = Object.keys(plan).reduce((s, k) => s + Math.min(plan[k], act[k]), 0);
    return {
      rows: Object.keys(plan).map(k => ({
        band: k,
        planned: plan[k],
        actual: act[k],
        diff: act[k] - plan[k],
      })),
      conformityPct: round((100 * ov) / tot, 1),
      summary: `Conformity ${round((100 * ov) / tot, 1)}%.`,
    };
  },
});
