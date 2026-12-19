// B4-075: compares each class's portal roster with who actually has memberships: guests not on the roster and enrolled students who never joined any class.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'roster-drift-detector',
  code: 'B4-075',
  group: 'quality',
  order: 311,
  who: ['admin', 'trainer'],
  name: 'Roster drift detector: attendees not enrolled, enrolled students never seen',
  summary:
    'For a cohort: student members of its classes who are not on the portal roster (late transfers, wrong cohort, guests) and roster students with zero memberships across all its ended classes (possible portal sync issue or dropped-out learner).',
  actions: [
    get(
      'Detect drift',
      '/api/v1/b4/quality/roster-drift',
      tbl('items', 'name|Person', 'kind|Kind', 'classes|Classes'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/b4/quality/roster-drift', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const roster = new Set(D.students(b.cohortId));
      const sess = D.endedOf(b.cohortId);
      const seen = new Map();
      for (const s of sess)
        for (const m of ctx.kit.membersOf(s.id, m => m.role === 'student'))
          seen.set(m.userId, (seen.get(m.userId) || 0) + 1);
      const items = [];
      for (const [u, n] of seen)
        if (!roster.has(u))
          items.push({ name: ctx.kit.userName(u), kind: 'attended but not on roster', classes: n });
      if (sess.length >= 2)
        for (const u of roster)
          if (!seen.has(u))
            items.push({ name: ctx.kit.userName(u), kind: 'on roster, never joined', classes: 0 });
      return { endedClasses: sess.length, items };
    });
  },
});
