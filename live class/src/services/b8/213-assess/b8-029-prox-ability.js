// B8-029: Rasch PROX estimates: item difficulty and student ability in logits from one quiz’s right/wrong matrix.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor, matrixOf } from '../../../lib/b8a.js';
export const prox = M => {
  const N = M.length,
    L = M[0].length;
  const r = j => M.reduce((s, x) => s + x[j], 0);
  const xi = Array.from({ length: L }, (_, j) => {
    const c = Math.min(Math.max(r(j), 0.5), N - 0.5);
    return Math.log((N - c) / c);
  });
  const yn = M.map(x => {
    const s = Math.min(
      Math.max(
        x.reduce((a, b) => a + b, 0),
        0.5,
      ),
      L - 0.5,
    );
    return Math.log(s / (L - s));
  });
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length,
    vr = a => {
      const m = mean(a);
      return a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1);
    };
  const mx = mean(xi),
    Vd = vr(xi),
    Va = vr(yn);
  const den = 1 - (Va * Vd) / 8.35;
  const X = den > 0.1 ? Math.sqrt((1 + Va / 2.89) / den) : 1,
    Y = den > 0.1 ? Math.sqrt((1 + Vd / 2.89) / den) : 1;
  return { difficulty: xi.map(v => X * (v - mx)), ability: yn.map(v => Y * v), X, Y };
};
export default rpt({
  id: 'prox-ability',
  code: 'B8-029',
  group: 'assess8',
  order: 1201,
  path: '/api/v1/b8/assess/prox',
  name: 'PROX ability estimates: item difficulty and student ability on one logit scale',
  summary:
    'Item logit = ln((N−right)/right), person logit = ln(score/(items−score)) (0 and full marks adjusted by 0.5); both are spread with the PROX expansion factors so difficulty and ability are comparable. Positive difficulty = harder than average. Needs at least 5 students and 3 items.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'score', label: 'Items right' },
    { key: 'ability', label: 'Ability (logits)' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const { at, M } = matrixOf(ctx, q);
    if (at.length < 5 || q.questions.length < 3) throw new ctx.HttpError(409, 'need_5_students_and_3_items');
    const p = prox(M);
    const rows = at
      .map((a, i) => ({
        name: ctx.kit.userName(a.userId),
        score: M[i].reduce((x, y) => x + y, 0),
        ability: round(p.ability[i], 2),
      }))
      .sort((a, b) => b.ability - a.ability);
    return {
      rows,
      items: q.questions
        .map((it, j) => ({ id: it.id, text: it.text, difficulty: round(p.difficulty[j], 2) }))
        .sort((a, b) => b.difficulty - a.difficulty),
      expansion: { items: round(p.X, 3), persons: round(p.Y, 3) },
      summary: `${at.length} students, ${q.questions.length} items on one logit scale.`,
    };
  },
});
