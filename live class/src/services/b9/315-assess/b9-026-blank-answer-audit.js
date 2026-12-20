// B9-026: unanswered questions per attempt and per question; blanks bunched at the end of the quiz suggest running out of time.
import { rpt, quizFor, attemptsOf, round } from '../../../lib/b9.js';
export default rpt({
  id: 'blank-answer-audit',
  code: 'B9-026',
  group: 'assess9',
  order: 2026,
  path: '/api/v1/b9/assess/blanks',
  name: 'Blank-answer audit: unanswered questions and where they cluster',
  summary:
    'Per question the share of attempts that left it blank; per attempt the number of blanks and whether all blanks sit at the end (a trailing run), which points to time pressure rather than difficulty. The summary counts attempts with a trailing run of 2 or more blanks.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'position', label: '#' },
    { key: 'text', label: 'Question' },
    { key: 'blanks', label: 'Blank' },
    { key: 'blankPct', label: 'Blank (%)' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const at = attemptsOf(ctx, q);
    const blank = (a, it) => {
      const x = a.answers?.[it.id];
      return !x || !x.length;
    };
    const rows = q.questions.map((it, i) => {
      const n = at.filter(a => blank(a, it)).length;
      return {
        position: i + 1,
        text: String(it.text).slice(0, 70),
        blanks: n,
        blankPct: at.length ? round((100 * n) / at.length, 1) : null,
      };
    });
    let trailing = 0;
    for (const a of at) {
      let run = 0;
      for (let i = q.questions.length - 1; i >= 0 && blank(a, q.questions[i]); i--) run++;
      if (run >= 2) trailing++;
    }
    return {
      rows,
      attempts: at.length,
      trailingRuns: trailing,
      summary: `${trailing} of ${at.length} attempt(s) end with 2+ blanks in a row.`,
    };
  },
});
