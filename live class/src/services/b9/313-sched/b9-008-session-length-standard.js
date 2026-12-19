// B9-008: planned lengths that are not a multiple of 15 minutes or are outside 30–240 minutes.
import { rpt, sessionsIn, mine, nowOf, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'session-length-standard',
  code: 'B9-008',
  group: 'sched9',
  order: 2008,
  path: '/api/v1/b9/sched/length-standard',
  name: 'Session-length standard: odd or extreme planned durations',
  summary:
    'Upcoming classes are checked against a house standard: the planned length is a multiple of 15 minutes and lies between 30 and 240 minutes (both limits adjustable). A 47-minute class is usually a typing slip that later breaks timetable grids.',
  fields: [
    { name: 'days', label: 'Days ahead', type: 'number', default: 90, optional: true },
    { name: 'minMin', label: 'Shortest (min)', type: 'number', default: 30, optional: true },
    { name: 'maxMin', label: 'Longest (min)', type: 'number', default: 240, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'start', label: 'Starts', fmt: 'time' },
    { key: 'minutes', label: 'Minutes' },
    { key: 'problem', label: 'Problem' },
  ],
  run(ctx, r) {
    const lo = clamp(r.query.minMin, 30, 5, 600),
      hi = clamp(r.query.maxMin, 240, 15, 1440),
      now = nowOf(r),
      days = clamp(r.query.days, 90, 1, 365);
    const rows = [];
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      if (!mine(ctx, r, s)) continue;
      const m = Math.round((s.plannedEnd - s.plannedStart) / 60000),
        p = [];
      if (m % 15) p.push('not a multiple of 15');
      if (m < lo) p.push('shorter than ' + lo);
      if (m > hi) p.push('longer than ' + hi);
      if (p.length)
        rows.push({ title: ctx.kit.cls(s).title, start: s.plannedStart, minutes: m, problem: p.join('; ') });
    }
    return { rows, summary: `${rows.length} session(s) off the standard.` };
  },
});
