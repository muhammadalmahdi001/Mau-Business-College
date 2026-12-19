// B8-030: multi-answer questions rescored under three rules (all-or-nothing, penalised partial, proportional) and who would pass or fail differently.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor, attemptsOf, maxOf } from '../../../lib/b8a.js';
const rules = {
  strict: (q, sel) =>
    sel.length === q.correct.length && q.correct.every(c => sel.includes(c)) ? q.points : 0,
  partial: (q, sel) => {
    const ok = sel.filter(x => q.correct.includes(x)).length,
      bad = sel.length - ok;
    return (q.points * Math.max(0, ok - bad)) / q.correct.length;
  },
  proportional: (q, sel) => {
    const n = q.options.length;
    const good = q.options.filter(
      o => sel.includes(String(o.id)) === q.correct.map(String).includes(String(o.id)),
    ).length;
    return (q.points * good) / n;
  },
};
export default rpt({
  id: 'multiselect-scoring-audit',
  code: 'B8-030',
  group: 'assess8',
  order: 1202,
  path: '/api/v1/b8/assess/multiselect-audit',
  name: 'Multi-select scoring audit: how the mark changes under different scoring rules',
  summary:
    'Single-answer questions always score the same. Multi-answer questions score: strict (all correct options and nothing else), partial (correct picks minus wrong picks, never below zero, over the number of correct options) or proportional (share of options classified correctly). Shows each student’s % under each rule and whether pass/fail flips.',
  fields: [
    { name: 'quizId', label: 'Quiz id', type: 'text' },
    { name: 'passPct', label: 'Pass mark %', type: 'number', default: 50, optional: true },
  ],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'strict', label: 'Strict %' },
    { key: 'partial', label: 'Partial %' },
    { key: 'proportional', label: 'Proportional %' },
    { key: 'flips', label: 'Pass/fail changes under' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const pass = Math.max(1, Math.min(100, Number(r.query.passPct) || 50));
    const multi = q.questions.filter(x => x.correct.length > 1).length;
    const mx = maxOf(q);
    const rows = attemptsOf(ctx, q).map(a => {
      const o = { name: ctx.kit.userName(a.userId) };
      for (const [k, f] of Object.entries(rules))
        o[k] = round(
          (100 *
            q.questions.reduce(
              (s, it) =>
                s +
                (it.correct.length > 1 ? f : rules.strict)(
                  { ...it, correct: it.correct.map(String), options: it.options || [] },
                  [].concat(a.answers?.[it.id] ?? []).map(String),
                ),
              0,
            )) /
            mx,
          1,
        );
      o.flips = ['partial', 'proportional'].filter(k => o[k] >= pass !== o.strict >= pass).join(', ') || '—';
      return o;
    });
    return {
      rows,
      multiAnswerQuestions: multi,
      summary: `${multi} multi-answer question(s); ${rows.filter(x => x.flips !== '—').length} student(s) change pass/fail.`,
    };
  },
});
