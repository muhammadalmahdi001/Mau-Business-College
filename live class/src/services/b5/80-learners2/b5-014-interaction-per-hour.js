// B5-014: public interactions (chat, poll answers, questions, reactions, hands) per attended hour, per student.
import { svc, get, tbl, F, lib, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'interaction-per-hour',
  code: 'B5-014',
  group: 'learners2',
  order: 313,
  who: ['trainer', 'admin'],
  name: 'Interaction rate: public interactions per attended hour',
  summary:
    'Total public interactions ÷ hours actually attended across the cohort’s ended classes. Students below a quarter of the cohort median are marked “quiet”: present but rarely taking part.',
  actions: [
    get(
      'Rates',
      '/api/v1/b5/learners/interaction-rate',
      tbl(
        'rows',
        'name|Student',
        'hours|Hours attended',
        'interactions|Interactions',
        'perHour|Per hour',
        'quiet|Quiet|bool',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route(
      'GET',
      '/api/v1/b5/learners/interaction-rate',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const ms = new Map(),
          n = new Map();
        for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId })) {
          const I = D.interactions(s.id);
          for (const a of ctx.kit.attendanceOf(s.id)) {
            if (!(a.computed?.attendedMs > 0)) continue;
            ms.set(a.userId, (ms.get(a.userId) || 0) + a.computed.attendedMs);
            n.set(a.userId, (n.get(a.userId) || 0) + (I.get(a.userId) || 0));
          }
        }
        const rows = [...ms]
          .filter(([, v]) => v >= 1800000)
          .map(([u, v]) => ({
            name: ctx.kit.userName(u),
            hours: r1(v / 3600000, 2),
            interactions: n.get(u) || 0,
            perHour: r1((n.get(u) || 0) / (v / 3600000), 2),
          }));
        const med = ctx.kit.stats.median(rows.map(x => x.perHour));
        return {
          cohortMedianPerHour: r1(med, 2),
          rows: rows
            .map(x => ({ ...x, quiet: x.perHour < med * 0.25 }))
            .sort((a, c) => a.perHour - c.perHour),
        };
      },
    );
  },
});
