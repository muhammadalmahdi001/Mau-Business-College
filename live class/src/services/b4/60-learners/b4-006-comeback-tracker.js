// B4-006: finds students who returned after a run of absences, and those still away.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'comeback-tracker',
  code: 'B4-006',
  group: 'learners',
  order: 215,
  name: 'Comeback tracker: returned-after-absence and still-away students',
  summary:
    'Scans each student’s counted classes in order. A run of K or more absences followed by an attended class is a comeback; a run of K or more at the end is still away. Staff only.',
  actions: [
    get(
      'Scan',
      '/api/v1/b4/learners/comebacks',
      tbl(
        'items',
        'name|Student',
        'kind|Status',
        'absentRun|Absences in a row',
        'returnedOn|Returned on|time',
      ),
      { fields: [F.cohort({}), F.num('k', 'Minimum absences in a row', 3)] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/b4/learners/comebacks', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', k: 'int:1..20?' });
      ctx.kit.needCohort(r, b.cohortId);
      const K = b.k || 3;
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const items = [];
      for (const u of M.students) {
        let run = 0;
        for (const s of M.sessions) {
          const st = M.status(s.id, u);
          if (!D.counted(st)) continue;
          if (st === 'absent') {
            run++;
            continue;
          }
          if (run >= K)
            items.push({
              name: ctx.kit.userName(u),
              kind: 'returned',
              absentRun: run,
              returnedOn: D.sessionStart(s),
            });
          run = 0;
        }
        if (run >= K)
          items.push({ name: ctx.kit.userName(u), kind: 'still away', absentRun: run, returnedOn: null });
      }
      return {
        items: items.sort(
          (a, c) =>
            (a.kind === 'still away' ? -1 : 1) - (c.kind === 'still away' ? -1 : 1) ||
            c.absentRun - a.absentRun,
        ),
      };
    });
  },
});
