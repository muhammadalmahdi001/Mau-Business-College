// B9-003: every class planned on a Saturday or Sunday, with cohort, trainer and a count per weekend.
import { rpt, sessionsIn, mine, nowOf, clamp, lp, dowName } from '../../../lib/b9.js';
export default rpt({
  id: 'weekend-register',
  code: 'B9-003',
  group: 'sched9',
  order: 2003,
  path: '/api/v1/b9/sched/weekends',
  name: 'Weekend register: classes planned on Saturday or Sunday',
  summary:
    'Lists upcoming classes whose local date is a Saturday or Sunday so weekend teaching is visible and approved on purpose. The summary counts weekend classes per trainer.',
  fields: [{ name: 'days', label: 'Days ahead', type: 'number', default: 90, optional: true }],
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'dow', label: 'Weekday' },
    { key: 'title', label: 'Class' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'lead', label: 'Trainer' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      days = clamp(r.query.days, 90, 1, 365);
    const rows = [];
    const per = new Map();
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      const p = lp(s.plannedStart);
      if (p.wd !== 0 && p.wd !== 6) continue;
      if (!mine(ctx, r, s)) continue;
      const c = ctx.kit.cls(s),
        lead = ctx.kit.userName(ctx.kit.leadIdOf(s));
      rows.push({ day: p.key, dow: dowName(s.plannedStart), title: c.title, cohortId: c.cohortId, lead });
      per.set(lead, (per.get(lead) || 0) + 1);
    }
    return {
      rows,
      perTrainer: Object.fromEntries(per),
      summary: `${rows.length} weekend class(es); ${[...per].map(([k, v]) => k + ' ' + v).join(', ') || 'none'}.`,
    };
  },
});
