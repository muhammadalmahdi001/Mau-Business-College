// B9-031: questions with the highest wrong-answer rate across all of a cohort’s quizzes (repeated questions are pooled by their text).
import {
  rpt,
  needCohortId,
  quizzesOf,
  attemptsOf,
  isRight,
  normText,
  round,
  clamp,
} from '../../../lib/b9.js';
export default rpt({
  id: 'most-missed-questions',
  code: 'B9-031',
  group: 'assess9',
  order: 2031,
  path: '/api/v1/b9/assess/most-missed',
  name: 'Most-missed questions: the topics a whole cohort keeps getting wrong',
  summary:
    'Answers to identically worded questions from every quiz of the cohort are pooled. Questions answered at least 5 times are ranked by wrong-answer share (blank counts as wrong). The list is a re-teaching agenda: these are the points the cohort has not yet understood.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'top', label: 'How many', type: 'number', default: 10, optional: true },
  ],
  cols: [
    { key: 'text', label: 'Question' },
    { key: 'answers', label: 'Answers' },
    { key: 'wrongPct', label: 'Wrong (%)' },
    { key: 'quizzes', label: 'Quizzes' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      top = clamp(r.query.top, 10, 1, 100);
    const m = new Map();
    for (const q of quizzesOf(ctx, { cohortId: id }))
      for (const a of attemptsOf(ctx, q))
        for (const it of q.questions) {
          const k = normText(it.text);
          const o = m.get(k) || m.set(k, { text: it.text, n: 0, bad: 0, q: new Set() }).get(k);
          o.n++;
          if (!isRight(it, a.answers?.[it.id])) o.bad++;
          o.q.add(q.id);
        }
    const rows = [...m.values()]
      .filter(o => o.n >= 5)
      .map(o => ({
        text: String(o.text).slice(0, 90),
        answers: o.n,
        wrongPct: round((100 * o.bad) / o.n, 1),
        quizzes: o.q.size,
      }))
      .sort((a, b) => b.wrongPct - a.wrongPct || b.answers - a.answers)
      .slice(0, top);
    return { rows, summary: `${rows.length} question(s) listed.` };
  },
});
