// B8-007: share of each cohort's classes in unpopular slots (before 08:00, from 17:00, Friday afternoon) and the Gini spread across cohorts.
import { rpt, sessionsIn, lp, nowOf, clamp, gini, pct } from '../../../lib/b8.js';
export default rpt({
  id: 'slot-fairness-index',
  code: 'B8-007',
  group: 'sched8',
  order: 1007,
  path: '/api/v1/b8/sched/slot-fairness',
  name: 'Slot fairness index: which cohorts get the unpopular time slots',
  summary:
    'Counts upcoming classes before 08:00, starting 17:00 or later, or on Friday from 12:00 as unpopular. Reports each cohort’s share and the Gini coefficient of those shares (0 = equal).',
  fields: [{ name: 'days', label: 'Days ahead', type: 'number', default: 90, optional: true }],
  cols: [
    { key: 'cohortId', label: 'Cohort' },
    { key: 'classes', label: 'Classes' },
    { key: 'unpopular', label: 'Unpopular' },
    { key: 'share', label: 'Share %' },
  ],
  who: ['trainer', 'admin'],
  run(ctx, r) {
    const now = nowOf(r),
      days = clamp(r.query.days, 90, 1, 365);
    const m = new Map();
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      const c = ctx.kit.cls(s),
        p = lp(s.plannedStart);
      const x = m.get(c.cohortId) || { cohortId: c.cohortId, classes: 0, unpopular: 0 };
      x.classes++;
      if (p.min < 480 || p.min >= 1020 || (p.wd === 5 && p.min >= 720)) x.unpopular++;
      m.set(c.cohortId, x);
    }
    const rows = [...m.values()]
      .map(x => ({ ...x, share: pct(x.unpopular, x.classes) }))
      .sort((a, b) => b.share - a.share);
    return {
      rows,
      gini: gini(rows.map(x => x.share)),
      summary: `Gini of unpopular-slot shares: ${gini(rows.map(x => x.share))}`,
    };
  },
});
