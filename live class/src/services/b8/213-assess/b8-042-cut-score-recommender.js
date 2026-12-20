// B8-042: contrasting-groups cut score: the quiz percentage that best separates students the trainer judged competent from those judged not yet competent.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor, attemptsOf } from '../../../lib/b8a.js';
export default rpt({
  id: 'cut-score-recommender',
  code: 'B8-042',
  group: 'assess8',
  order: 1214,
  path: '/api/v1/b8/assess/cut-score',
  name: 'Cut-score recommender: the pass mark that best matches the trainer’s competency judgements',
  summary:
    'Students of the quiz’s class are labelled from the competency tracker (latest result per outcome): competent if all are competent, not-yet if any is not-yet. Each possible cut is scored by misclassifications (competent below it plus not-yet at or above it); the cut with the fewest errors is recommended (the middle one on ties). Needs at least 2 students in each group.',
  fields: [
    { name: 'quizId', label: 'Quiz id', type: 'text' },
    { name: 'passPct', label: 'Current pass mark %', type: 'number', default: 50, optional: true },
  ],
  render: { type: 'kv', path: 'result' },
  run(ctx, r) {
    const { q, s } = quizFor(ctx, r, r.query.quizId);
    const pass = Number(r.query.passPct) || 50;
    const rows = ctx.db.t('b7_competency').where(x => x.classId === s.classId);
    const last = new Map();
    for (const x of rows.sort((a, b) => a.createdAt - b.createdAt))
      last.set(x.userId + '|' + x.outcome, x.result);
    const lab = new Map();
    for (const [k, res] of last) {
      const u = k.split('|')[0];
      const cur = lab.get(u);
      lab.set(u, res === 'not_yet' || cur === 'not_yet' ? 'not_yet' : 'competent');
    }
    const pts = [];
    for (const a of attemptsOf(ctx, q))
      if (lab.has(a.userId)) pts.push({ pct: (100 * a.score) / a.max, lab: lab.get(a.userId) });
    const nc = pts.filter(p => p.lab === 'competent').length,
      nn = pts.length - nc;
    if (nc < 2 || nn < 2)
      return {
        result: {
          competent: nc,
          notYet: nn,
          verdict: 'Need at least 2 competent and 2 not-yet students with a quiz attempt',
        },
      };
    const err = c =>
      pts.filter(p => (p.lab === 'competent' && p.pct < c) || (p.lab === 'not_yet' && p.pct >= c)).length;
    const cands = [...new Set(pts.map(p => p.pct))].sort((a, b) => a - b);
    let best = Infinity,
      tied = [];
    for (const c of cands) {
      const e = err(c);
      if (e < best) {
        best = e;
        tied = [c];
      } else if (e === best) tied.push(c);
    }
    const rec = tied[Math.floor((tied.length - 1) / 2)];
    return {
      result: {
        competent: nc,
        notYet: nn,
        recommendedPass: round(rec, 1),
        errorsAtRecommended: best,
        currentPass: pass,
        errorsAtCurrent: err(pass),
        agreementPct: round(100 * (1 - best / pts.length), 1),
      },
    };
  },
});
