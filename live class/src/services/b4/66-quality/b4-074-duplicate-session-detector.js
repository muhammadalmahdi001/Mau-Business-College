// B4-074: finds sessions of the same class (or same cohort + lead) planned at almost the same time, likely created twice.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'duplicate-session-detector',
  code: 'B4-074',
  group: 'quality',
  order: 310,
  who: ['admin', 'trainer'],
  name: 'Duplicate-session detector: near-identical sessions created twice',
  summary:
    'Two non-cancelled sessions are suspected duplicates when they share a class, or share cohort and lead, and their planned starts are within 10 minutes. Trainers see their own; admins see all. Cancel one of each pair from the schedule.',
  actions: [
    get(
      'Find duplicates',
      '/api/v1/b4/quality/duplicate-sessions',
      tbl(
        'pairs',
        'a|Session A',
        'b|Session B',
        'title|Class',
        'at|Planned|time',
        'gapMin|Gap (min)',
        'reason|Why',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b4/quality/duplicate-sessions',
      { need: 'any', roles: ['admin', 'trainer'] },
      r => {
        const ss = ctx.kit
          .sessionsWhere(
            s =>
              !['cancelled', 'archived', 'draft'].includes(s.status) &&
              (r.user.role === 'admin' || ctx.kit.mineOrAdmin(r, s)),
          )
          .sort((a, c) => a.plannedStart - c.plannedStart);
        const out = [];
        for (let i = 0; i < ss.length; i++)
          for (let j = i + 1; j < ss.length && ss[j].plannedStart - ss[i].plannedStart <= 600000; j++) {
            const A = ss[i],
              B = ss[j];
            const ca = ctx.kit.cls(A),
              cb = ctx.kit.cls(B);
            const same = A.classId === B.classId;
            const alike = ca.cohortId === cb.cohortId && ctx.kit.leadIdOf(A) === ctx.kit.leadIdOf(B);
            if (same || alike)
              out.push({
                a: A.id,
                b: B.id,
                title: ca.title,
                at: A.plannedStart,
                gapMin: Math.round((B.plannedStart - A.plannedStart) / 60000),
                reason: same ? 'same class' : 'same cohort and lead',
              });
          }
        return { pairs: out.slice(0, 200) };
      },
    );
  },
});
