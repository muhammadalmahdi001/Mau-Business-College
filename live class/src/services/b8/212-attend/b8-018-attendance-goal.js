// B8-018: how many classes in a row a student must attend to reach a personal attendance target (integer solve).
import { rpt, round } from '../../../lib/b8.js';
export default rpt({
  id: 'attendance-goal',
  code: 'B8-018',
  group: 'attend8',
  order: 1104,
  path: '/api/v1/b8/attend/goal',
  who: ['student', 'trainer', 'admin'],
  need: { need: 'any' },
  name: 'Attendance goal: consecutive classes needed to reach a target attendance rate',
  summary:
    'With attended A of N counted classes, the smallest k with (A+k)/(N+k) ≥ target is k = ⌈(target×N − 100×A) ÷ (100 − target)⌉. If k is more than the classes still scheduled for the cohort the goal cannot be reached this term. Students see their own figures; staff give a student.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'target', label: 'Target %', type: 'number', default: 80, optional: true },
    { name: 'studentId', label: 'Student (staff)', ref: 'students', optional: true },
  ],
  render: { type: 'kv', path: 'result' },
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    const target = Math.max(1, Math.min(99, Number(r.query.target) || 80));
    let uid = r.user.id;
    if (r.user.role === 'student')
      ctx.kit.need(ctx.portal.isEnrolled(r.user.externalId, cid), 403, 'not_enrolled');
    else {
      ctx.kit.needCohort(r, cid);
      uid = r.query.studentId;
      if (!ctx.kit.user(uid)) throw new ctx.HttpError(400, 'studentId_required');
    }
    const m = ctx.kit.matrix({ cohortId: cid }).rate(uid);
    const A = m.attended,
      N = m.counted;
    const remaining = ctx.kit.sessionsWhere(
      (s, c) => c.cohortId === cid && ['scheduled', 'open'].includes(s.status) && s.plannedStart > Date.now(),
    ).length;
    const cur = N ? round((100 * A) / N, 1) : null;
    let k = 0;
    if (N && 100 * A < target * N) k = Math.ceil((target * N - 100 * A) / (100 - target));
    else if (!N) k = Math.ceil((target / 100) * 1);
    const reachable = k <= remaining;
    return {
      result: {
        attended: A,
        counted: N,
        currentPct: cur,
        target,
        classesNeededInARow: k,
        classesRemaining: remaining,
        verdict:
          k === 0
            ? 'Target already met'
            : reachable
              ? 'Reachable if you attend the next ' + k + ' class(es)'
              : 'Not reachable with the classes still scheduled',
      },
    };
  },
});
