// B9-025: formula scoring (right − wrong ÷ (options − 1)) next to the raw score for one quiz, so pure guessing is not rewarded.
import { rpt, quizFor, attemptsOf, isRight, avg, round } from '../../../lib/b9.js';
export default rpt({
  id: 'guess-corrected-score',
  code: 'B9-025',
  group: 'assess9',
  order: 2025,
  path: '/api/v1/b9/assess/guess-corrected',
  name: 'Guess-corrected score: raw marks next to formula-scored marks',
  summary:
    'For each question a wrong answer costs 1 ÷ (options − 1) of the points, a blank costs nothing and a right answer earns the points; the corrected mark is floored at 0. Raw and corrected percentages are shown per student with the drop. Large drops mark students who answered everything but guessed much of it. Display only: the official score is untouched.',
  fields: [{ name: 'quizId', label: 'Quiz id', type: 'text' }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'rawPct', label: 'Raw (%)' },
    { key: 'correctedPct', label: 'Corrected (%)' },
    { key: 'drop', label: 'Drop' },
    { key: 'wrong', label: 'Wrong' },
    { key: 'blank', label: 'Blank' },
  ],
  run(ctx, r) {
    const { q } = quizFor(ctx, r, r.query.quizId);
    const max = q.questions.reduce((s, x) => s + x.points, 0);
    const rows = [];
    for (const a of attemptsOf(ctx, q)) {
      let raw = 0,
        pen = 0,
        wrong = 0,
        blank = 0;
      for (const it of q.questions) {
        const ans = a.answers?.[it.id];
        if (!ans || !ans.length) {
          blank++;
          continue;
        }
        if (isRight(it, ans)) raw += it.points;
        else {
          wrong++;
          pen += it.points / Math.max(1, (it.options?.length || 2) - 1);
        }
      }
      const cor = Math.max(0, raw - pen);
      rows.push({
        student: ctx.kit.userName(a.userId),
        rawPct: round((100 * raw) / max, 1),
        correctedPct: round((100 * cor) / max, 1),
        drop: round((100 * (raw - cor)) / max, 1),
        wrong,
        blank,
      });
    }
    rows.sort((a, b) => b.drop - a.drop);
    return {
      rows,
      meanRaw: round(avg(rows.map(x => x.rawPct)), 1),
      meanCorrected: round(avg(rows.map(x => x.correctedPct)), 1),
      summary: `${rows.length} attempt(s); mean ${round(avg(rows.map(x => x.rawPct)), 1)}% raw, ${round(avg(rows.map(x => x.correctedPct)), 1)}% corrected.`,
    };
  },
});
