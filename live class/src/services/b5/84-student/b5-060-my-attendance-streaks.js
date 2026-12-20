// B5-060: a student's current and longest run of attended classes and their absences, from their own record only.
import { svc, get, kv, F } from '../../../lib/b5.js';
export default svc({
  id: 'my-attendance-streaks',
  code: 'B5-060',
  group: 'student',
  order: 381,
  who: ['student'],
  name: 'My streaks: current and best run of attended classes',
  summary:
    'Walks your classes oldest to newest. Attended classes extend the streak, an absence ends it, excused classes are skipped. Shows current, best and the number of classes since your last absence.',
  actions: [get('My streaks', '/api/v1/b5/student/streaks', kv(), { fields: [F.cohort({})] })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/student/streaks', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.studentScope(r, b.cohortId);
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      let cur = 0,
        best = 0,
        since = 0,
        abs = 0;
      for (const s of M.sessions) {
        const st = M.status(s.id, r.user.id);
        if (ctx.kit.ATTENDED.includes(st)) {
          cur++;
          since++;
          best = Math.max(best, cur);
        } else if (st === 'absent') {
          cur = 0;
          since = 0;
          abs++;
        }
      }
      return {
        current: cur,
        best,
        absences: abs,
        classesSinceLastAbsence: since,
        classesCounted: M.sessions.length,
      };
    });
  },
});
