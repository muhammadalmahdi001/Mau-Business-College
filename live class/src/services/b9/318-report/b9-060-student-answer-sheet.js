// B9-060: a student’s answers to one quiz next to the correct ones, as a printable HTML page (staff, or the student for their own).
import { letterhead, letterheadCentred } from '../../../lib/brand.js';
import { docSvc, quizFor, esc, isRight } from '../../../lib/b9.js';
export default docSvc({
  id: 'student-answer-sheet',
  code: 'B9-060',
  order: 2060,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/reports/answer-sheet',
  file: 'answer-sheet.html',
  name: 'Student answer sheet: my answers beside the correct ones',
  summary:
    'Shows each question, the options the student chose, the correct options and a tick or cross. Students get only their own sheet for a closed quiz; staff pass a student id. Used for feedback sessions and moderation queries.',
  fields: [
    { name: 'quizId', label: 'Quiz id', type: 'text' },
    { name: 'studentId', label: 'Student id (staff)', type: 'text', optional: true },
  ],
  build(ctx, r) {
    const isStu = r.user.role === 'student';
    const { q } = quizFor(ctx, r, r.query.quizId, !isStu);
    if (isStu && q.status === 'open') throw new ctx.HttpError(403, 'quiz_still_open');
    const uid = isStu ? r.user.id : r.query.studentId;
    const a = ctx.db.t('quiz_attempts').find(x => x.quizId === q.id && x.userId === uid && x.submittedAt);
    if (!a) throw new ctx.HttpError(404, 'no_submitted_attempt');
    const txt = (it, ids) =>
      []
        .concat(ids || [])
        .map(i => it.options.find(o => o.id === i)?.text ?? i)
        .join(', ') || '—';
    const rows = q.questions
      .map((it, i) => {
        const ok = isRight(it, a.answers?.[it.id]);
        return `<tr><td>${i + 1}</td><td>${esc(it.text)}</td><td>${esc(txt(it, a.answers?.[it.id]))}</td><td>${esc(txt(it, it.correct))}</td><td>${ok ? '✔' : '✘'}</td></tr>`;
      })
      .join('');
    return {
      body: `<!doctype html><meta charset="utf-8"><title>Answer sheet</title><style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:5px;text-align:left}</style>${letterhead('Quiz answer sheet')}<h1>${esc(q.title)}</h1><p>${esc(ctx.kit.userName(uid))} — ${a.score} / ${a.max}</p><table><tr><th>#</th><th>Question</th><th>Answer given</th><th>Correct</th><th></th></tr>${rows}</table>`,
      summary: `${a.score}/${a.max}`,
      facts: { score: a.score, max: a.max },
    };
  },
});
