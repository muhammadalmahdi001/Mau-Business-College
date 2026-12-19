// B7-041: given the quizzes already graded and the weight still to come, what average is needed on the rest to reach the pass mark.
import { svc, get, F, round, cohortStudentIds } from '../../../lib/b7.js';
export default svc({
  id: 'pass-mark-calculator',
  code: 'B7-041',
  group: 'learn7',
  order: 849,
  who: ['student', 'trainer', 'admin'],
  name: 'Pass-mark calculator: the average still needed on remaining assessments to reach the pass mark',
  summary:
    'Enter the pass mark, the weight (%) of work already done and the weight (%) still to come. The current average of graded quizzes stands for the weight done. Required average on the rest = (pass − current × done) ÷ remaining. Verdict: already secure, reachable, or not reachable even with full marks. A student sees their own; staff choose a student.',
  actions: [
    get(
      'Calculate',
      '/api/v1/b7/learn/pass-mark',
      { type: 'kv', path: 'result' },
      {
        auto: false,
        fields: [
          { name: 'studentId', label: 'Student (staff only)', ref: 'students', optional: true },
          F.num('passMark', 'Pass mark %', 50),
          F.num('doneWeight', 'Weight already done %', 40),
          F.num('remainingWeight', 'Weight still to come %', 60),
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/learn/pass-mark', { need: 'any' }, r => {
      let uid = r.user.id;
      if (r.user.role !== 'student') {
        if (!['trainer', 'admin'].includes(r.user.role)) throw new ctx.HttpError(403, 'forbidden');
        uid = r.query.studentId;
        if (!uid) throw new ctx.HttpError(400, 'studentId_required');
        const u = ctx.db.t('users').get(uid);
        if (!u) throw new ctx.HttpError(404, 'student_not_found');
      }
      const pass = Math.max(1, Math.min(100, +r.query.passMark || 50)),
        done = Math.max(0, Math.min(100, +r.query.doneWeight || 0)),
        rem = Math.max(0, Math.min(100, +r.query.remainingWeight || 0));
      if (done + rem > 100) throw new ctx.HttpError(400, 'weights_exceed_100');
      const at = ctx.db
        .t('quiz_attempts')
        .where(
          a =>
            a.userId === uid &&
            a.submittedAt &&
            a.max > 0 &&
            ctx.db.t('quizzes').get(a.quizId)?.kind !== 'quick',
        );
      const cur = at.length ? at.reduce((s, a) => s + (100 * a.score) / a.max, 0) / at.length : null;
      let verdict,
        need = null;
      if (cur === null) verdict = 'No graded quiz yet';
      else {
        const have = (cur * done) / 100;
        const target = pass - have;
        if (target <= 0) {
          verdict = 'Already secure on the weight done';
          need = 0;
        } else if (!rem) verdict = 'Cannot reach the pass mark: nothing left to earn';
        else {
          need = round((100 * target) / rem, 1);
          verdict = need > 100 ? 'Not reachable even with full marks' : 'Reachable';
        }
      }
      return {
        result: {
          quizzesGraded: at.length,
          currentAverage: cur === null ? null : round(cur, 1),
          passMark: pass,
          doneWeight: done,
          remainingWeight: rem,
          requiredAverageOnRest: need,
          verdict,
        },
      };
    });
  },
});
