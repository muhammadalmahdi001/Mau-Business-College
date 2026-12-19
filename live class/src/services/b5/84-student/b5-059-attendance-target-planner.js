// B5-059: for a student: how many of the remaining scheduled classes must be attended to reach a chosen attendance target (or that it can no longer be reached).
import { svc, get, kv, F } from '../../../lib/b5.js';
export default svc({
  id: 'attendance-target-planner',
  code: 'B5-059',
  group: 'student',
  order: 380,
  who: ['student'],
  name: 'Attendance target planner: classes you still need to attend',
  summary:
    'Uses your own counted classes so far and the scheduled classes still to come in your cohort. Tells you exactly how many of the remaining classes you must attend to reach your target, or that the target is out of reach and the best you can still achieve.',
  actions: [
    get('Plan', '/api/v1/b5/student/target', kv(), {
      fields: [F.cohort({}), F.num('target', 'Target %', 75)],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/student/target', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', target: 'num:1..100?' });
      ctx.kit.studentScope(r, b.cohortId);
      const t = b.target ?? 75;
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const x = M.rate(r.user.id);
      const rem = ctx.kit.sessionsWhere(
        (s, c) =>
          c.cohortId === b.cohortId &&
          ['draft', 'scheduled'].includes(s.status) &&
          s.plannedStart > Date.now(),
      ).length;
      const total = x.counted + rem;
      const need = Math.max(0, Math.ceil((t / 100) * total - x.attended));
      const best = total ? Math.round((1000 * (x.attended + rem)) / total) / 10 : null;
      return {
        attended: x.attended,
        counted: x.counted,
        currentPct: x.pct,
        remaining: rem,
        target: t,
        mustAttend: need,
        reachable: need <= rem,
        bestPossiblePct: best,
        advice: !rem
          ? 'No classes are scheduled yet.'
          : need > rem
            ? `Target out of reach; attending all ${rem} remaining classes gives ${best}%.`
            : need === 0
              ? 'You have already secured your target.'
              : `Attend at least ${need} of the next ${rem} classes.`,
      };
    });
  },
});
