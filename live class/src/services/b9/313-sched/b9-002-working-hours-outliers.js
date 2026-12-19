// B9-002: classes that start before or end after the configured working hours (default 07:00–20:00 Nairobi).
import { rpt, sessionsIn, mine, nowOf, clamp, lp } from '../../../lib/b9.js';
export default rpt({
  id: 'working-hours-outliers',
  code: 'B9-002',
  group: 'sched9',
  order: 2002,
  path: '/api/v1/b9/sched/working-hours',
  name: 'Working-hours outliers: classes starting too early or ending too late',
  summary:
    'Every upcoming class is checked against the earliest start and latest end (default 07:00 and 20:00, local time). Anything outside is listed with how many minutes it is outside and its trainer, so evening or dawn classes are always a deliberate choice.',
  fields: [
    { name: 'days', label: 'Days ahead', type: 'number', default: 60, optional: true },
    { name: 'earliest', label: 'Earliest start (hour)', type: 'number', default: 7, optional: true },
    { name: 'latest', label: 'Latest end (hour)', type: 'number', default: 20, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'start', label: 'Starts', fmt: 'time' },
    { key: 'issue', label: 'Issue' },
    { key: 'outsideMin', label: 'Minutes outside' },
    { key: 'lead', label: 'Trainer' },
  ],
  run(ctx, r) {
    const e = clamp(r.query.earliest, 7, 0, 23) * 60,
      l = clamp(r.query.latest, 20, 1, 24) * 60,
      now = nowOf(r),
      days = clamp(r.query.days, 60, 1, 365);
    const rows = [];
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      if (!mine(ctx, r, s)) continue;
      const p = lp(s.plannedStart),
        en = p.min + Math.round((s.plannedEnd - s.plannedStart) / 60000),
        c = ctx.kit.cls(s);
      const base = {
        title: c.title,
        cohortId: c.cohortId,
        start: s.plannedStart,
        lead: ctx.kit.userName(ctx.kit.leadIdOf(s)),
      };
      if (p.min < e) rows.push({ ...base, issue: 'starts early', outsideMin: e - p.min });
      if (en > l) rows.push({ ...base, issue: 'ends late', outsideMin: en - l });
    }
    return { rows, summary: `${rows.length} class(es) outside working hours.` };
  },
});
