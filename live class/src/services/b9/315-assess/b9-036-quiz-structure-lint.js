// B9-036: structural faults in a quiz’s questions: no correct option, correct id missing from the options, duplicate options, fewer than 2 options, zero points, single-type with several correct.
import { rpt, quizFor } from '../../../lib/b9.js';
export default rpt({
  id: 'quiz-structure-lint',
  code: 'B9-036',
  group: 'assess9',
  order: 2036,
  path: '/api/v1/b9/assess/lint',
  name: 'Quiz structure lint: questions that cannot be marked properly',
  summary:
    'Each question is checked before the quiz is used: empty text, fewer than 2 options, duplicate option text, no correct answer, a correct answer that is not one of the options, single-choice with more than one correct answer, and points of zero or less. Faulty questions silently give wrong marks, so fix them first.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'position', label: '#' },
    { key: 'text', label: 'Question' },
    { key: 'problem', label: 'Problem' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const rows = [];
    q.questions.forEach((it, i) => {
      const p = [];
      const opts = it.options || [];
      const ids = new Set(opts.map(o => o.id));
      if (!String(it.text || '').trim()) p.push('empty question text');
      if (opts.length < 2) p.push('fewer than 2 options');
      if (new Set(opts.map(o => String(o.text).trim().toLowerCase())).size < opts.length)
        p.push('duplicate option text');
      if (!it.correct || !it.correct.length) p.push('no correct answer');
      else if (it.correct.some(c => !ids.has(c))) p.push('correct answer is not among the options');
      if (it.type === 'single' && (it.correct || []).length > 1)
        p.push('single choice has several correct answers');
      if (!(it.points > 0)) p.push('points must be above 0');
      for (const x of p) rows.push({ position: i + 1, text: String(it.text || '').slice(0, 70), problem: x });
    });
    return {
      rows,
      summary: rows.length
        ? `${rows.length} problem(s) in ${q.questions.length} question(s).`
        : `All ${q.questions.length} question(s) are well formed.`,
    };
  },
});
