// L4-006: mathematics for the board. Spoken or typed formulas are turned into clean formula source and checked; functions typed for a
// graph are checked one by one (so the editor can point at the broken line); and a function can be analysed (intercepts, roots, turning point).
import { l4Service } from '../../lib/l4.js';
import { spokenToFormula } from '../../../frontend/js/room/board/lib/speechmath.js';
import { typeset } from '../../../frontend/js/room/board/lib/mathlayout.js';
import { compile, roots, extremum, ExprError } from '../../../frontend/js/room/board/lib/expr.js';
import { checkFunctions, bestFit } from '../../../frontend/js/room/board/lib/graphs.js';

export function analyse(src, xmin, xmax) {
  const f = compile(src);
  const rs = roots(f, xmin, xmax).slice(0, 12);
  const y0 = f(0);
  const mn = extremum(f, xmin, xmax, 'min'),
    mx = extremum(f, xmin, xmax, 'max');
  const edge = p => p[0] > xmin + (xmax - xmin) * 0.002 && p[0] < xmax - (xmax - xmin) * 0.002;
  const r2 = x => Math.round(x * 1000) / 1000;
  return {
    roots: rs.map(r2),
    yIntercept: Number.isFinite(y0) ? r2(y0) : null,
    minimum: edge(mn) && Number.isFinite(mn[1]) ? mn.map(r2) : null,
    maximum: edge(mx) && Number.isFinite(mx[1]) ? mx.map(r2) : null,
  };
}
export default l4Service({
  id: 'l4-math',
  code: 'L4-006',
  order: 7206,
  text: 'Maths for the board: spoken maths to formulas (English and Kiswahili), formula checking, per-line graph function checks, function analysis (roots, intercept, turning points) and best-fit lines',
  routes(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/l4/math/formula', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { spoken: 'str:1..400?', src: 'str:1..600?', lang: 'enum:en|sw?' });
      if (!b.spoken && !b.src) throw new ctx.HttpError(400, 'nothing_to_read');
      const src = b.spoken ? spokenToFormula(b.spoken) : b.src;
      if (!src) throw new ctx.HttpError(422, 'no_maths_heard');
      const t = typeset(src, 28);
      return { src, width: Math.round(t.w), height: Math.round(t.h) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/math/graph-check', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { fns: 'arr:1..8' });
      const fns = b.fns.map(String);
      const errors = checkFunctions(fns);
      return { ok: errors.every(e => !e), errors };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/math/analyse', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, {
        fn: 'str:1..160',
        xmin: 'num:-1000000..1000000',
        xmax: 'num:-1000000..1000000',
      });
      if (!(b.xmax > b.xmin)) throw new ctx.HttpError(400, 'range_invalid');
      try {
        return analyse(b.fn, b.xmin, b.xmax);
      } catch (e) {
        if (e instanceof ExprError) throw new ctx.HttpError(422, 'formula_invalid', { message: e.message });
        throw e;
      }
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/math/fit', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { pts: 'arr:2..200' });
      const pts = b.pts.map(p => [Number(p?.[0]), Number(p?.[1])]);
      if (pts.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1])))
        throw new ctx.HttpError(400, 'points_invalid');
      const f = bestFit(pts);
      if (!f) throw new ctx.HttpError(422, 'points_in_a_vertical_line');
      return { m: f.m, c: f.c, r: f.r };
    });
  },
});
