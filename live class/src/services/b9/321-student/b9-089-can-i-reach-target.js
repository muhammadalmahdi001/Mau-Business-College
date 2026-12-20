// B9-089: given the classes held and the classes still planned, can the student still reach a target attendance, and how many must they attend?
import { rpt, subject, cohortOfStudent, clamp, nowOf } from '../../../lib/b9.js';
export default rpt({
  id: 'can-i-reach-target',
  code: 'B9-089',
  group: 'student9',
  order: 2089,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/reach-target',
  name: 'Can I still reach the target? Attendance arithmetic with the classes left',
  summary:
    'Uses the student’s counted classes so far and the cohort’s remaining planned classes to give the highest rate still possible, the number of remaining classes that must be attended to reach the target (default 80%), and how many can still be missed. If the target is out of reach it says so plainly.',
  fields: [
    { name: 'target', label: 'Target (%)', type: 'number', default: 80, optional: true },
    { name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true },
  ],
  render: { type: 'kv', path: 'result' },
  run(ctx, r) {
    const u = subject(ctx, r),
      tg = clamp(r.query.target, 80, 1, 100),
      cid = cohortOfStudent(ctx, u);
    if (!cid) return { result: { note: 'Not enrolled in a cohort.' } };
    const M = ctx.kit.matrix({ cohortId: cid }),
      rt = M.rate(u.id);
    const now = nowOf(r);
    const left = ctx.db
      .t('sessions')
      .count(
        s =>
          !['cancelled', 'archived', 'ended'].includes(s.status) &&
          s.plannedStart > now &&
          ctx.kit.cls(s)?.cohortId === cid,
      );
    const total = rt.counted + left,
      need = Math.ceil((tg / 100) * total - rt.attended),
      max = total ? Math.round((1000 * (rt.attended + left)) / total) / 10 : null;
    const verdict =
      need <= 0
        ? 'already safe, even if you miss every remaining class'
        : need > left
          ? 'out of reach with the classes left'
          : `attend at least ${need} of the ${left} remaining`;
    return {
      result: {
        countedSoFar: rt.counted,
        attendedSoFar: rt.attended,
        ratePct: rt.pct,
        remainingClasses: left,
        highestPossiblePct: max,
        mustAttend: Math.max(0, need),
        canStillMiss: need <= 0 ? left : Math.max(0, left - need),
        verdict,
      },
    };
  },
});
