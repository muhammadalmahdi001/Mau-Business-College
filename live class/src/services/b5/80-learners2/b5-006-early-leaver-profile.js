// B5-006: students who leave before the end, with how many minutes early they went (last departure vs actual end).
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'early-leaver-profile',
  code: 'B5-006',
  group: 'learners2',
  order: 305,
  who: ['trainer', 'admin'],
  name: 'Early-leaver profile: how often and how early each student leaves',
  summary:
    'For records whose status is “left early” and that have a last-departure time: minutes between that departure and the real end of the class. Ranked by number of early exits, then average minutes lost.',
  actions: [
    get(
      'Profile',
      '/api/v1/b5/learners/early-leavers',
      tbl('rows', 'name|Student', 'times|Early exits', 'avgMin|Avg min early', 'maxMin|Worst min early'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/early-leavers', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const by = new Map();
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId })) {
        if (!s.actualEnd) continue;
        for (const a of ctx.kit.attendanceOf(s.id)) {
          if (ctx.kit.statusOf(a) !== 'left_early') continue;
          const d = a.computed?.lastDepartedAt;
          if (!d) continue;
          const m = Math.max(0, (s.actualEnd - d) / 60000);
          const x = by.get(a.userId) || [];
          x.push(m);
          by.set(a.userId, x);
        }
      }
      const rows = [...by]
        .map(([u, l]) => ({
          name: ctx.kit.userName(u),
          times: l.length,
          avgMin: r1(l.reduce((x, y) => x + y, 0) / l.length),
          maxMin: r1(Math.max(...l)),
        }))
        .sort((a, c) => c.times - a.times || c.avgMin - a.avgMin);
      return { rows };
    });
  },
});
