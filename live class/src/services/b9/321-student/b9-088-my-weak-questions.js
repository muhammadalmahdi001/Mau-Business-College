// B9-088: questions the student got wrong on recent quizzes, with their answer, the correct one and how the class did.
import { rpt, subject, quizzesOf, attemptsOf, isRight, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'my-weak-questions',
  code: 'B9-088',
  group: 'student9',
  order: 2088,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/weak-questions',
  name: 'My weak questions: what I missed and how the rest of the class did',
  summary:
    'From the student’s submitted attempts on closed quizzes: each wrong question with the chosen text, the correct text and the percentage of the class who got it right. Questions most of the class got right but this student missed are shown first — the most useful ones to revise. Open quizzes are never revealed.',
  fields: [
    { name: 'top', label: 'How many', type: 'number', default: 15, optional: true },
    { name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true },
  ],
  cols: [
    { key: 'quiz', label: 'Quiz' },
    { key: 'text', label: 'Question' },
    { key: 'mine', label: 'My answer' },
    { key: 'correct', label: 'Correct' },
    { key: 'classPct', label: 'Class right (%)' },
  ],
  run(ctx, r) {
    const u = subject(ctx, r),
      top = clamp(r.query.top, 15, 1, 100);
    const rows = [];
    for (const q of quizzesOf(ctx)) {
      if (q.status === 'open') continue;
      const all = attemptsOf(ctx, q),
        mineA = all.find(a => a.userId === u.id);
      if (!mineA) continue;
      const txt = (it, ids) =>
        []
          .concat(ids || [])
          .map(i => it.options.find(o => o.id === i)?.text ?? i)
          .join(', ') || '—';
      for (const it of q.questions) {
        if (isRight(it, mineA.answers?.[it.id])) continue;
        const ok = all.filter(a => isRight(it, a.answers?.[it.id])).length;
        rows.push({
          quiz: q.title,
          text: String(it.text).slice(0, 90),
          mine: txt(it, mineA.answers?.[it.id]),
          correct: txt(it, it.correct),
          classPct: round((100 * ok) / all.length, 1),
        });
      }
    }
    rows.sort((a, b) => b.classPct - a.classPct);
    return {
      rows: rows.slice(0, top),
      summary: `${rows.length} missed question(s); top ${Math.min(top, rows.length)} shown.`,
    };
  },
});
