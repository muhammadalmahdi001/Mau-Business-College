// B9-035: attempts submitted after their deadline and attempts submitted in the last 10 seconds.
import { rpt, quizzesOf, mine, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'late-submission-audit',
  code: 'B9-035',
  group: 'assess9',
  order: 2035,
  path: '/api/v1/b9/assess/late-submissions',
  name: 'Late-submission audit: attempts past the deadline or in the final seconds',
  summary:
    'Compares submit time with the attempt’s server-set deadline. “After deadline” means more than 5 seconds late (server clock only; client clocks are never trusted). “Last seconds” means submitted within the chosen window before the deadline (default 10 s), common for students racing the timer.',
  fields: [
    { name: 'windowSec', label: 'Last-seconds window (s)', type: 'number', default: 10, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'title', label: 'Quiz' },
    { key: 'kind', label: 'Kind' },
    { key: 'secondsFromDeadline', label: 'Seconds from deadline' },
  ],
  run(ctx, r) {
    const w = clamp(r.query.windowSec, 10, 1, 120) * 1000;
    const rows = [];
    for (const q of quizzesOf(ctx)) {
      const s = ctx.db.t('sessions').get(q.sessionId);
      if (!s || !mine(ctx, r, s)) continue;
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.quizId === q.id && a.deadline && a.submittedAt)) {
        const d = a.submittedAt - a.deadline;
        if (d > 5000)
          rows.push({
            student: ctx.kit.userName(a.userId),
            title: q.title,
            kind: 'after deadline',
            secondsFromDeadline: Math.round(d / 1000),
          });
        else if (d >= -w)
          rows.push({
            student: ctx.kit.userName(a.userId),
            title: q.title,
            kind: 'last seconds',
            secondsFromDeadline: Math.round(d / 1000),
          });
      }
    }
    rows.sort((a, b) => b.secondsFromDeadline - a.secondsFromDeadline);
    return {
      rows,
      summary: `${rows.filter(x => x.kind === 'after deadline').length} after the deadline, ${rows.filter(x => x.kind === 'last seconds').length} in the last seconds.`,
    };
  },
});
