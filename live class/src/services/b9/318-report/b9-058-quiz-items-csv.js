// B9-058: one CSV row per question of a quiz: answers, % correct, % blank, most chosen wrong option.
import { exportSvc, quizFor, attemptsOf, isRight, round } from '../../../lib/b9.js';
export default exportSvc({
  id: 'quiz-items-csv',
  code: 'B9-058',
  order: 2058,
  path: '/api/v1/b9/reports/quiz-items',
  file: 'quiz-items.csv',
  name: 'Quiz items CSV: per-question results for moderation',
  summary:
    'For one quiz each question with the number of answers, percent correct, percent blank and the wrong option chosen most often with its share. Handed to a moderator or external verifier together with the questions.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'n', label: '#' },
    { key: 'text', label: 'Question' },
    { key: 'answers', label: 'Answers' },
    { key: 'correctPct', label: 'Correct %' },
    { key: 'blankPct', label: 'Blank %' },
    { key: 'topWrong', label: 'Top wrong option' },
  ],
  build(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const at = attemptsOf(ctx, q);
    const rows = q.questions.map((it, i) => {
      let ok = 0,
        bl = 0;
      const w = {};
      for (const a of at) {
        const x = a.answers?.[it.id];
        if (!x || !x.length) {
          bl++;
          continue;
        }
        if (isRight(it, x)) ok++;
        else {
          const k = [].concat(x).join('+');
          w[k] = (w[k] || 0) + 1;
        }
      }
      const [tw, tn] = Object.entries(w).sort((a, b) => b[1] - a[1])[0] || ['', 0];
      return [
        i + 1,
        String(it.text).slice(0, 120),
        at.length,
        at.length ? round((100 * ok) / at.length, 1) : null,
        at.length ? round((100 * bl) / at.length, 1) : null,
        tw ? `${tw} (${round((100 * tn) / at.length, 1)}%)` : '',
      ];
    });
    return {
      head: ['n', 'question', 'answers', 'correct_pct', 'blank_pct', 'top_wrong_option'],
      rows,
      summary: `${rows.length} question(s), ${at.length} attempt(s).`,
    };
  },
});
