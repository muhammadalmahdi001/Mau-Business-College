// B8-036: straight-line trend of a student’s quiz percentages and the projected next score with a 95% prediction interval.
import { rpt, round } from '../../../lib/b8.js';
const T = { 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228 };
export const trend = ys => {
  const n = ys.length;
  if (n < 4) return null;
  const xs = ys.map((_, i) => i + 1),
    mx = (n + 1) / 2,
    my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0,
    sxy = 0;
  xs.forEach((x, i) => {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (ys[i] - my);
  });
  const b = sxy / sxx,
    a = my - b * mx;
  const sse = ys.reduce((s, y, i) => s + (y - a - b * xs[i]) ** 2, 0);
  const se = Math.sqrt(sse / (n - 2));
  const tc = T[n - 2] || 1.96;
  const x0 = n + 1,
    half = tc * se * Math.sqrt(1 + 1 / n + (x0 - mx) ** 2 / sxx);
  const pr = a + b * x0;
  return { slope: b, projected: pr, lo: pr - half, hi: pr + half };
};
export default rpt({
  id: 'score-trend-projection',
  code: 'B8-036',
  group: 'assess8',
  order: 1208,
  who: ['student', 'trainer', 'admin'],
  need: { need: 'any' },
  path: '/api/v1/b8/assess/score-trend',
  name: 'Score trend and projection: where a student’s quiz scores are heading',
  summary:
    'Least-squares line through the student’s graded quiz percentages in time order (at least 4). The next score is projected with a 95% prediction interval (Student t). Slope above +1 point per quiz = improving, below −1 = declining. Students see their own line; staff give a student.',
  fields: [{ name: 'studentId', label: 'Student (staff)', ref: 'students', optional: true }],
  render: { type: 'kv', path: 'result' },
  run(ctx, r) {
    let uid = r.user.id;
    if (r.user.role !== 'student') {
      uid = r.query.studentId;
      if (!ctx.kit.user(uid)) throw new ctx.HttpError(400, 'studentId_required');
    }
    const ys = ctx.db
      .t('quiz_attempts')
      .where(
        a =>
          a.userId === uid &&
          a.submittedAt &&
          a.max > 0 &&
          ctx.db.t('quizzes').get(a.quizId)?.kind !== 'quick',
      )
      .sort((a, b) => a.submittedAt - b.submittedAt)
      .map(a => (100 * a.score) / a.max);
    const t = trend(ys);
    if (!t) return { result: { quizzes: ys.length, verdict: 'Need at least 4 graded quizzes' } };
    const c = v => round(Math.max(0, Math.min(100, v)), 1);
    return {
      result: {
        quizzes: ys.length,
        slopePerQuiz: round(t.slope, 2),
        projectedNext: c(t.projected),
        intervalLow: c(t.lo),
        intervalHigh: c(t.hi),
        verdict: t.slope > 1 ? 'improving' : t.slope < -1 ? 'declining' : 'steady',
      },
    };
  },
});
