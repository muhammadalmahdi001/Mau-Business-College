// B8-038: how many different quizzes each question wording has appeared in; over-used questions are a security risk.
import { rpt } from '../../../lib/b8.js';
import { quizzesOf, normText } from '../../../lib/b8a.js';
export default rpt({
  id: 'question-exposure',
  code: 'B8-038',
  group: 'assess8',
  order: 1210,
  path: '/api/v1/b8/assess/exposure',
  name: 'Question exposure counter: questions reused in too many quizzes',
  summary:
    'Question text is normalised (case, punctuation, spacing) and counted across distinct non-draft quizzes and the number of students who saw it. Wordings used in more than the limit (default 3) quizzes are listed so they can be replaced.',
  fields: [{ name: 'limit', label: 'Max quizzes', type: 'number', default: 3, optional: true }],
  cols: [
    { key: 'text', label: 'Question' },
    { key: 'quizzes', label: 'Quizzes' },
    { key: 'students', label: 'Students exposed' },
  ],
  run(ctx, r) {
    const lim = Math.max(1, Number(r.query.limit) || 3);
    const m = new Map();
    for (const qz of quizzesOf(ctx)) {
      const s = ctx.db.t('sessions').get(qz.sessionId);
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const seen = new Set(
        ctx.db
          .t('quiz_attempts')
          .where(a => a.quizId === qz.id)
          .map(a => a.userId),
      );
      for (const it of qz.questions) {
        const k = normText(it.text);
        const x = m.get(k) || { text: it.text, qs: new Set(), st: new Set() };
        x.qs.add(qz.id);
        seen.forEach(u => x.st.add(u));
        m.set(k, x);
      }
    }
    const rows = [...m.values()]
      .filter(x => x.qs.size > lim)
      .map(x => ({ text: x.text, quizzes: x.qs.size, students: x.st.size }))
      .sort((a, b) => b.quizzes - a.quizzes);
    return { rows, summary: `${rows.length} over-exposed question(s).` };
  },
});
