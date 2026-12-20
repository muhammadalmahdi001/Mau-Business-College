// B5-013: students who were in the class when a quiz ran but never submitted an attempt.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'quiz-participation-gap',
  code: 'B5-013',
  group: 'learners2',
  order: 312,
  who: ['trainer', 'admin'],
  name: 'Quiz participation gap: attended the class, skipped the quiz',
  summary:
    'For each quiz in an ended class: attendees (present, late, left early) with no submitted attempt. Separates “was not there” from “was there and did not do it”, which need different follow-up.',
  actions: [
    get(
      'Gaps',
      '/api/v1/b5/learners/quiz-gap',
      tbl(
        'rows',
        'quiz|Quiz',
        'attended|Attended',
        'submitted|Submitted',
        'skipped|Skipped',
        'rate|Completion %',
        'names|Skipped by',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/quiz-gap', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const rows = [];
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
        for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id)) {
          const att = ctx.kit
            .attendanceOf(s.id)
            .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)))
            .map(a => a.userId);
          const done = new Set(
            ctx.db
              .t('quiz_attempts')
              .where(a => a.quizId === q.id && a.submittedAt)
              .map(a => a.userId),
          );
          const skipped = att.filter(u => !done.has(u));
          rows.push({
            quiz: q.title,
            attended: att.length,
            submitted: att.length - skipped.length,
            skipped: skipped.length,
            rate: att.length ? r1((100 * (att.length - skipped.length)) / att.length) : null,
            names: skipped.slice(0, 8).map(ctx.kit.userName).join(', ') + (skipped.length > 8 ? '…' : ''),
          });
        }
      return { rows };
    });
  },
});
