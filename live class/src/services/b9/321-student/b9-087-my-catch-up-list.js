// B9-087: classes the student missed that have a finished recording, and quizzes from attended classes they never submitted.
import { rpt, subject, endedOf, startOf, lp, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'my-catch-up-list',
  code: 'B9-087',
  group: 'student9',
  order: 2087,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/catch-up',
  name: 'My catch-up list: recordings to watch and quizzes still to do',
  summary:
    'Two kinds of line in one list: “watch” for an absent (not excused) class with a complete recording, and “quiz” for a quiz of a class the student attended where they have no submitted attempt and the quiz is not open. Newest first.',
  fields: [
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 45, optional: true },
    { name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true },
  ],
  cols: [
    { key: 'kind', label: 'To do' },
    { key: 'title', label: 'Class / quiz' },
    { key: 'day', label: 'Class day' },
    { key: 'note', label: 'Note' },
  ],
  run(ctx, r) {
    const u = subject(ctx, r),
      since = Date.now() - clamp(r.query.sinceDays, 45, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === u.id);
      if (!a) continue;
      const st = ctx.kit.statusOf(a),
        day = lp(startOf(s)).key,
        title = ctx.kit.cls(s).title;
      if (st === 'absent') {
        const rec = ctx.db.t('recordings').find(x => x.sessionId === s.id && x.state === 'complete');
        if (rec)
          rows.push({
            kind: 'watch',
            title,
            day,
            note: `${Math.round((rec.durationMs || 0) / 60000)} min recording`,
            t: startOf(s),
          });
      }
      if (ctx.kit.ATTENDED.includes(st))
        for (const q of ctx.db
          .t('quizzes')
          .where(q => q.sessionId === s.id && q.status === 'closed' && q.kind !== 'quick'))
          if (!ctx.db.t('quiz_attempts').find(x => x.quizId === q.id && x.userId === u.id && x.submittedAt))
            rows.push({ kind: 'quiz', title: q.title, day, note: 'attended, no submission', t: startOf(s) });
    }
    rows.sort((a, b) => b.t - a.t);
    return {
      rows: rows.map(({ t, ...x }) => x),
      summary: `${rows.filter(x => x.kind === 'watch').length} recording(s) to watch, ${rows.filter(x => x.kind === 'quiz').length} quiz(zes) outstanding.`,
    };
  },
});
