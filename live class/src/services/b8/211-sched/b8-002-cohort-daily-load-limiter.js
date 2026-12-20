// B8-002: per cohort and local day, planned class hours above the limit are reported.
import { watched, sessionsIn, lp, nowOf, clamp, mine, hrs } from '../../../lib/b8.js';
export default watched({
  id: 'cohort-daily-load-limiter',
  code: 'B8-002',
  group: 'sched8',
  order: 1002,
  alert: 'timetable.cohort_overload',
  path: '/api/v1/b8/sched/cohort-daily-load',
  name: 'Cohort daily load limiter: cohorts with more planned class hours in one day than allowed',
  summary:
    'Adds up planned hours per cohort per Nairobi calendar day for the coming days and lists every day above the limit (default 6 hours).',
  fields: [
    { name: 'maxHours', label: 'Max hours per day', type: 'number', default: 6, optional: true },
    { name: 'days', label: 'Days ahead', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'cohortId', label: 'Cohort' },
    { key: 'day', label: 'Day' },
    { key: 'hours', label: 'Planned hours' },
    { key: 'classes', label: 'Classes' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      max = clamp(r.query.maxHours, 6, 0.5, 24),
      days = clamp(r.query.days, 30, 1, 365);
    const m = new Map();
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      if (!mine(ctx, r, s)) continue;
      const c = ctx.kit.cls(s);
      const k = c.cohortId + '|' + lp(s.plannedStart).key;
      const x = m.get(k) || { cohortId: c.cohortId, day: lp(s.plannedStart).key, ms: 0, classes: 0 };
      x.ms += s.plannedEnd - s.plannedStart;
      x.classes++;
      m.set(k, x);
    }
    const rows = [...m.values()]
      .filter(x => x.ms / 3600000 > max)
      .map(x => ({ cohortId: x.cohortId, day: x.day, hours: hrs(x.ms), classes: x.classes }))
      .sort((a, b) => a.day.localeCompare(b.day));
    return { rows, limitHours: max, summary: `${rows.length} overloaded cohort-day(s).` };
  },
});
