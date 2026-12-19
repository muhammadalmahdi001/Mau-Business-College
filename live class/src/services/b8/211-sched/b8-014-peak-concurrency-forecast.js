// B8-014: simultaneous scheduled classes (and expected participants) per 15-minute bucket for the next two weeks versus a capacity.
import { rpt, sessionsIn, nowOf, clamp } from '../../../lib/b8.js';
export default rpt({
  id: 'peak-concurrency-forecast',
  code: 'B8-014',
  group: 'sched8',
  order: 1014,
  path: '/api/v1/b8/sched/peak-concurrency',
  name: 'Peak concurrency forecast: simultaneous classes and people per 15-minute bucket against capacity',
  summary:
    'Sweeps upcoming sessions into 15-minute buckets, counting overlapping classes and their roster sizes. Buckets above the capacity (default 6 classes) are listed with the peak head-count.',
  fields: [
    { name: 'capacity', label: 'Max simultaneous classes', type: 'number', default: 6, optional: true },
    { name: 'days', label: 'Days ahead', type: 'number', default: 14, optional: true },
  ],
  cols: [
    { key: 'bucket', label: 'From', fmt: 'time' },
    { key: 'classes', label: 'Classes' },
    { key: 'people', label: 'Expected people' },
  ],
  who: ['trainer', 'admin'],
  run(ctx, r) {
    const now = nowOf(r),
      cap = clamp(r.query.capacity, 6, 1, 500),
      days = clamp(r.query.days, 14, 1, 60),
      Q = 900000;
    const ss = sessionsIn(ctx, now, now + days * 86400000);
    const m = new Map();
    for (const s of ss) {
      const size = ctx.kit.rosterOf(s).length + 1;
      for (let t = Math.floor(s.plannedStart / Q) * Q; t < s.plannedEnd; t += Q) {
        const x = m.get(t) || { bucket: t, classes: 0, people: 0 };
        x.classes++;
        x.people += size;
        m.set(t, x);
      }
    }
    const all = [...m.values()];
    const rows = all.filter(x => x.classes > cap).sort((a, b) => a.bucket - b.bucket);
    const peak = all.reduce((p, x) => (x.classes > p.classes ? x : p), { classes: 0, people: 0 });
    return {
      rows,
      peakClasses: peak.classes,
      peakPeople: peak.people,
      summary: `Peak ${peak.classes} simultaneous class(es), about ${peak.people} people; ${rows.length} bucket(s) above capacity.`,
    };
  },
});
