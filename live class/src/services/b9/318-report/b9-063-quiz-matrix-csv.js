// B9-063: students down, quizzes across, percentage in each cell — a working gradebook-style matrix (not an official grade sheet).
import { exportSvc, needCohortId, quizzesOf, attemptsOf, studentsOf, round } from '../../../lib/b9.js';
export default exportSvc({
  id: 'quiz-matrix-csv',
  code: 'B9-063',
  order: 2063,
  path: '/api/v1/b9/reports/quiz-matrix',
  file: 'quiz-matrix.csv',
  name: 'Quiz matrix CSV: every student against every quiz',
  summary:
    'The cohort’s finished quizzes in time order become columns; each student’s best percentage is the cell (blank = no attempt). A final column holds the mean of the quizzes taken. Official grading stays in the portal; this is a convenience for trainers.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'quizzes', label: 'Quizzes taken' },
    { key: 'mean', label: 'Mean %' },
  ],
  build(ctx, r) {
    const id = needCohortId(ctx, r);
    const qs = quizzesOf(ctx, { cohortId: id }).sort((a, b) => a.createdAt - b.createdAt);
    const best = qs.map(q => {
      const m = new Map();
      for (const a of attemptsOf(ctx, q))
        m.set(a.userId, Math.max(m.get(a.userId) ?? 0, (100 * a.score) / a.max));
      return m;
    });
    const rows = studentsOf(ctx, id).map(u => {
      const cells = best.map(m => (m.has(u) ? round(m.get(u), 1) : ''));
      const got = cells.filter(x => x !== '');
      return {
        cells,
        line: [
          ctx.kit.userName(u),
          ...cells,
          got.length ? round(got.reduce((a, b) => a + b, 0) / got.length, 1) : '',
        ],
        n: got.length,
        mean: got.length ? round(got.reduce((a, b) => a + b, 0) / got.length, 1) : null,
        u,
      };
    });
    return {
      head: ['student', ...qs.map(q => q.title), 'mean_pct'],
      rows: rows.map(x => x.line),
      view: rows.map(x => ({ student: x.line[0], quizzes: x.n, mean: x.mean })),
      summary: `${rows.length} student(s) × ${qs.length} quiz(zes).`,
    };
  },
});
