// B9-028: a cohort’s quizzes in time order with the class mean for each and the change from the previous quiz.
import { rpt, needCohortId, quizzesOf, attemptsOf, avg, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'quiz-mean-ladder',
  code: 'B9-028',
  group: 'assess9',
  order: 2028,
  path: '/api/v1/b9/assess/mean-ladder',
  name: 'Quiz mean ladder: class average quiz by quiz, with drops marked',
  summary:
    'Each finished quiz of the cohort in chronological order with attempts, class mean percentage and the change from the quiz before. A fall larger than the chosen number of points (default 10) is marked, so a topic that lost the room is visible at once.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'drop', label: 'Mark drops over (points)', type: 'number', default: 10, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Quiz' },
    { key: 'at', label: 'Date', fmt: 'time' },
    { key: 'attempts', label: 'Attempts' },
    { key: 'meanPct', label: 'Mean (%)' },
    { key: 'change', label: 'Change' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      dr = clamp(r.query.drop, 10, 1, 100);
    const list = quizzesOf(ctx, { cohortId: id })
      .map(q => ({
        q,
        at: ctx.db.t('sessions').get(q.sessionId)?.plannedStart || q.createdAt,
        a: attemptsOf(ctx, q),
      }))
      .filter(x => x.a.length)
      .sort((a, b) => a.at - b.at);
    let prev = null;
    const rows = list.map(x => {
      const m = round(avg(x.a.map(t => (100 * t.score) / t.max)), 1);
      const ch = prev === null ? null : round(m - prev, 1);
      prev = m;
      return {
        title: x.q.title,
        at: x.at,
        attempts: x.a.length,
        meanPct: m,
        change: ch,
        flag: ch !== null && ch <= -dr ? 'big drop' : '',
      };
    });
    return { rows, summary: `${rows.length} quiz(zes); ${rows.filter(x => x.flag).length} with a big drop.` };
  },
});
