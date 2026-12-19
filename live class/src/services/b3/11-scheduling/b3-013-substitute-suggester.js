// B3-013: ranks trainers who could cover a class (eligible in the portal, free at that time, light week, taught this cohort before). Engine is shared as ctx.b3.substitutes.
import { DAY } from '../../../core/kit.js';
export default {
  id: 'substitute-suggester',
  order: 108,
  group: 'scheduling',
  codes: {
    'B3-013': ['B', 'Substitute suggester: eligible + free trainers ranked by weekly load and familiarity'],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Substitute suggester',
    summary:
      'Score = 100 − 10 per class that week − 5 per class that day + 10 if they have taught this cohort. Candidates with a clash are excluded and listed separately. Rule-based.',
    actions: [
      {
        id: 'rank',
        label: 'Rank substitutes',
        method: 'GET',
        path: '/api/v1/b3/sched/substitutes',
        fields: [{ name: 'sessionId', label: 'Class session', ref: 'sessions' }],
        render: {
          type: 'table',
          rows: 'candidates',
          cols: [
            { key: 'name', label: 'Trainer' },
            { key: 'score', label: 'Score' },
            { key: 'weekClasses', label: 'Classes that week' },
            { key: 'dayClasses', label: 'That day' },
            { key: 'taughtCohort', label: 'Taught cohort', fmt: 'bool' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const rank = s => {
      const cls = ctx.kit.cls(s),
        lead = ctx.kit.leadIdOf(s);
      const out = [],
        excluded = [];
      for (const u of ctx.db.t('users').where(u => u.role === 'trainer' && u.active && u.id !== lead)) {
        if (!ctx.portal.trainerAssigned(u.externalId, cls.cohortId)) continue;
        const clash = ctx.conflicts
          .find({ leadId: u.id, coIds: [], start: s.plannedStart, end: s.plannedEnd, exclude: s.id })
          .filter(c => c.kind === 'trainer');
        if (clash.length) {
          excluded.push({ userId: u.id, name: u.name, reason: 'clash with ' + clash[0].title });
          continue;
        }
        const mine = ctx.kit.sessionsWhere(
          (x, c) => x.status !== 'cancelled' && ctx.kit.staffIdsOf(x).includes(u.id),
        );
        const wk = mine.filter(x => Math.abs(x.plannedStart - s.plannedStart) < 3.5 * DAY).length,
          dy = mine.filter(
            x => ctx.kit.tz.dayKey(x.plannedStart) === ctx.kit.tz.dayKey(s.plannedStart),
          ).length;
        const taught = ctx.db.t('classes').count(c => c.leadId === u.id && c.cohortId === cls.cohortId) > 0;
        out.push({
          userId: u.id,
          name: u.name,
          score: 100 - 10 * wk - 5 * dy + (taught ? 10 : 0),
          weekClasses: wk,
          dayClasses: dy,
          taughtCohort: taught,
        });
      }
      return { candidates: out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)), excluded };
    };
    ctx.b3.substitutes = { rank };
    ctx.route('GET', '/api/v1/b3/sched/substitutes', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { sessionId: 'str:1..64' });
      const s = ctx.kit.session(b.sessionId);
      ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'staff_only');
      return { session: ctx.kit.sessionBrief(s), ...rank(s) };
    });
  },
};
