// B9-029: students who were in class but never submitted the quiz, counted per student over a cohort’s quizzes.
import { rpt, needCohortId, quizzesOf, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'missed-quiz-roll',
  code: 'B9-029',
  group: 'assess9',
  order: 2029,
  path: '/api/v1/b9/assess/missed-quizzes',
  name: 'Missed-quiz roll: attended the class but handed in nothing',
  summary:
    'For every finished quiz of the cohort, students who attended that class (present, late or left early) with no submitted attempt are counted. Students with at least the chosen number of misses (default 2) are listed with the quiz titles.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minMisses', label: 'At least N misses', type: 'number', default: 2, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'missed', label: 'Missed' },
    { key: 'of', label: 'Of quizzes' },
    { key: 'titles', label: 'Quizzes' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      min = clamp(r.query.minMisses, 2, 1, 50);
    const per = new Map(),
      seen = new Map();
    for (const q of quizzesOf(ctx, { cohortId: id })) {
      const done = new Set(
        ctx.db
          .t('quiz_attempts')
          .where(a => a.quizId === q.id && a.submittedAt)
          .map(a => a.userId),
      );
      for (const a of ctx.kit.attendanceOf(q.sessionId)) {
        if (!ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))) continue;
        seen.set(a.userId, (seen.get(a.userId) || 0) + 1);
        if (!done.has(a.userId)) (per.get(a.userId) || per.set(a.userId, []).get(a.userId)).push(q.title);
      }
    }
    const rows = [...per]
      .filter(([, t]) => t.length >= min)
      .map(([u, t]) => ({
        student: ctx.kit.userName(u),
        missed: t.length,
        of: seen.get(u),
        titles: t.join(', '),
      }))
      .sort((a, b) => b.missed - a.missed);
    return { rows, summary: `${rows.length} student(s) missed ${min}+ quizzes they were in class for.` };
  },
});
