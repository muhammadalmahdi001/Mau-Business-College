// B4-099: compares each cohort's portal roster with local accounts: roster ids with no local account, inactive local accounts still on the roster, and local students attending classes of the cohort who are not on the roster.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'portal-id-reconciler',
  code: 'B4-099',
  group: 'integration2',
  order: 350,
  who: ['admin'],
  name: 'Portal ID reconciler: roster ids vs local accounts per cohort',
  summary:
    'For every cohort used by a class: portal roster ids that have no local account yet (they get one on first sign-in, so this is informational), roster ids whose local account is inactive, and local students who attended the cohort’s classes but are not on the roster. Read-only; it never creates accounts.',
  actions: [
    get(
      'Reconcile',
      '/api/v1/b4/integration/reconcile',
      tbl(
        'cohorts',
        'cohortId|Cohort',
        'roster|Roster',
        'noAccountYet|No account yet',
        'inactive|Inactive on roster',
        'notOnRoster|Attended, not on roster',
        'sample|Examples',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b4/integration/reconcile', { need: 'admin' }, r => {
      const U = ctx.db.t('users');
      const byExt = new Map(U.all().map(u => [u.externalId, u]));
      const cohorts = [
        ...new Set(
          ctx.db
            .t('classes')
            .all()
            .map(c => c.cohortId),
        ),
      ];
      return {
        cohorts: cohorts.map(cohortId => {
          const roster = ctx.portal.cohortMembers(cohortId) || [];
          const set = new Set(roster);
          const none = roster.filter(e => !byExt.has(e));
          const inactive = roster.filter(e => byExt.get(e) && !byExt.get(e).active);
          const att = new Set();
          for (const c of ctx.db.t('classes').where(c => c.cohortId === cohortId))
            for (const s of ctx.db.t('sessions').where(s => s.classId === c.id))
              for (const m of ctx.kit.membersOf(s.id, m => m.role === 'student')) att.add(m.userId);
          const off = [...att].map(id => U.get(id)).filter(u => u && !set.has(u.externalId));
          return {
            cohortId,
            roster: roster.length,
            noAccountYet: none.length,
            inactive: inactive.length,
            notOnRoster: off.length,
            sample:
              [...none.slice(0, 2), ...inactive.slice(0, 2), ...off.slice(0, 2).map(u => u.externalId)].join(
                ', ',
              ) || '—',
          };
        }),
      };
    });
  },
});
