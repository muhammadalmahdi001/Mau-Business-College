// B9-033: spread of a student’s quiz percentages (standard deviation) across at least 3 quizzes.
import { rpt, needCohortId, quizzesOf, attemptsOf, avg, sd, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'score-consistency',
  code: 'B9-033',
  group: 'assess9',
  order: 2033,
  path: '/api/v1/b9/assess/consistency',
  name: 'Score consistency: students whose results swing widely from quiz to quiz',
  summary:
    'The standard deviation of each student’s quiz percentages (3 or more quizzes). Above the threshold (default 20 points) the student’s performance is erratic — a prompt to ask about health, attendance or home circumstances rather than a judgment of ability.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minSd', label: 'Show SD above', type: 'number', default: 20, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'quizzes', label: 'Quizzes' },
    { key: 'meanPct', label: 'Mean (%)' },
    { key: 'sd', label: 'SD' },
    { key: 'range', label: 'Range' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      th = clamp(r.query.minSd, 20, 1, 100);
    const per = new Map();
    for (const q of quizzesOf(ctx, { cohortId: id }))
      for (const a of attemptsOf(ctx, q))
        (per.get(a.userId) || per.set(a.userId, []).get(a.userId)).push((100 * a.score) / a.max);
    const rows = [...per]
      .filter(([, p]) => p.length >= 3 && sd(p) > th)
      .map(([u, p]) => ({
        student: ctx.kit.userName(u),
        quizzes: p.length,
        meanPct: round(avg(p), 1),
        sd: round(sd(p), 1),
        range: `${Math.round(Math.min(...p))}–${Math.round(Math.max(...p))}`,
      }))
      .sort((a, b) => b.sd - a.sd);
    return { rows, summary: `${rows.length} student(s) with erratic results.` };
  },
});
