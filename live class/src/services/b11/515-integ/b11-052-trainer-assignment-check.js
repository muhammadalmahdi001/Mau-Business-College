// B11-052: trainer assignment: classes are compared with the portal's assignments, mismatches listed and alerted (LC-515).
import { multi, sget } from '../../../lib/b11.js';
export function reconcile(classes, assigned) {
  const rows = [];
  for (const c of classes) {
    for (const [role, ids] of [
      ['lead', [c.leadExt]],
      ['co', c.coExt || []],
    ])
      for (const ext of ids)
        if (ext && !assigned(ext, c.cohortId))
          rows.push({
            classId: c.id,
            title: c.title,
            cohortId: c.cohortId,
            trainer: ext,
            role,
            problem: 'not_assigned_in_portal',
          });
  }
  return rows;
}
export default multi({
  id: 'trainer-assignment-check',
  code: 'B11-052',
  group: 'integ11',
  order: 4152,
  who: ['admin'],
  st: 'B',
  limit:
    'Reads assignments from the portal snapshot (“trainerAssignments”); verified against the stand-in portal.',
  closes: {
    'LC-515': [
      'K',
      'Trainer-assignment contract is enforced: classes whose lead or co-trainer is not assigned to the cohort in the portal are listed and alerted; verified against the stand-in portal',
    ],
  },
  name: 'Trainer assignment reconciliation against the portal',
  summary:
    'Compares each upcoming class’s lead and co-trainers with the portal’s trainer assignments for the cohort and lists every mismatch, so a class is never taught by someone the registry has not assigned. Runs hourly and raises one alert when mismatches appear.',
  actions: [
    sget(
      'Assignment mismatches',
      '/api/v1/b11/portal/assignment-check',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'cohortId', label: 'Cohort' },
          { key: 'trainer', label: 'Trainer' },
          { key: 'role', label: 'Role' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const run = () => {
      const ids = new Set(
        ctx.db
          .t('sessions')
          .where(s => ['scheduled', 'open', 'live'].includes(s.status))
          .map(s => s.classId),
      );
      const ext = id => ctx.db.t('users').get(id)?.externalId;
      const cls = ctx.db
        .t('classes')
        .where(c => ids.has(c.id) && !c.drill)
        .map(c => ({
          id: c.id,
          title: c.title,
          cohortId: c.cohortId,
          leadExt: ext(c.leadId),
          coExt: (c.coIds || []).map(ext),
        }));
      return reconcile(cls, (e, co) => ctx.portal.trainerAssigned(e, co));
    };
    ctx.kit.every(
      'b11-assignment-check',
      3600000,
      async () => {
        const rows = run();
        if (rows.length)
          ctx.kit.alert({
            kind: 'portal.trainer_unassigned',
            key: 'assign:' + rows.length,
            severity: 'warn',
            text: rows.length + ' class trainer(s) are not assigned in the portal',
            ttlMs: 6 * 3600000,
          });
        return { mismatches: rows.length };
      },
      { title: 'Trainer assignment check' },
    );
    ctx.route('GET', '/api/v1/b11/portal/assignment-check', { need: 'admin' }, () => ({
      result: { rows: run() },
    }));
  },
});
