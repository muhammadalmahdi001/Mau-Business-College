// B5-110: students below the pass mark on each quiz, grouped by quiz, so a retake can be planned for exactly those who need it.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'retake-candidates',
  code: 'B5-110',
  group: 'assessment3',
  order: 504,
  who: ['trainer', 'admin'],
  name: 'Retake candidates: below the pass mark, by quiz',
  summary:
    'For each quiz of a cohort: students whose submitted score is under the pass mark (default 50%) plus rostered students who attended that class but never submitted. Gives the retake list and the size of the retake group per quiz.',
  actions: [
    get(
      'List',
      '/api/v1/b5/assessment/retake-candidates',
      tbl(
        'rows',
        'quiz|Quiz',
        'below|Below pass',
        'missing|Attended, no attempt',
        'total|Retake group',
        'names|Names',
      ),
      { fields: [F.cohort({}), F.num('pass', 'Pass mark %', 50)] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/assessment/retake-candidates',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', pass: 'num:1..100?' });
        ctx.kit.needCohort(r, b.cohortId);
        const pass = b.pass ?? 50;
        const rows = [];
        for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId })) {
          const att = new Set(
            ctx.kit
              .attendanceOf(s.id)
              .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)))
              .map(a => a.userId),
          );
          for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id)) {
            const at = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt && a.max > 0);
            const done = new Set(at.map(a => a.userId));
            const below = at.filter(a => (100 * a.score) / a.max < pass).map(a => a.userId);
            const miss = [...att].filter(u => !done.has(u));
            const all = [...new Set([...below, ...miss])];
            if (all.length)
              rows.push({
                quiz: q.title,
                below: below.length,
                missing: miss.length,
                total: all.length,
                names: all.slice(0, 10).map(ctx.kit.userName).join(', ') + (all.length > 10 ? '…' : ''),
              });
          }
        }
        return { pass, rows, students: new Set(rows.flatMap(x => x.names.split(', '))).size };
      },
    );
  },
});
