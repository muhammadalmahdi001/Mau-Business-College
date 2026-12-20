// B9-065: one CSV row per late arrival: student, class, minutes after the planned start, attended minutes.
import { exportSvc, endedOf, mine, lp, clamp, startOf } from '../../../lib/b9.js';
export default exportSvc({
  id: 'late-arrivals-csv',
  code: 'B9-065',
  order: 2065,
  path: '/api/v1/b9/reports/late-arrivals',
  file: 'late-arrivals.csv',
  name: 'Late arrivals CSV: every late join with its minutes',
  summary:
    'For every attendance record with a first admission after the planned start by more than the grace time, one line with the student, class, date, minutes late and connected minutes. Lateness is measured from the planned start, never from when the lead opened the room.',
  fields: [
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
    { name: 'minLate', label: 'Min minutes late', type: 'number', default: 5, optional: true },
  ],
  cols: [
    { key: 'date', label: 'Date' },
    { key: 'student', label: 'Student' },
    { key: 'title', label: 'Class' },
    { key: 'lateMin', label: 'Minutes late' },
    { key: 'attendedMin', label: 'Connected min' },
  ],
  build(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 60, 1, 730) * 86400000,
      min = clamp(r.query.minLate, 5, 0, 240);
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const f = a.computed?.firstAdmittedAt;
        if (!f) continue;
        const late = Math.round((f - s.plannedStart) / 60000);
        if (late > min)
          rows.push([
            lp(startOf(s)).key,
            ctx.kit.userName(a.userId),
            ctx.kit.cls(s).title,
            late,
            Math.round((a.computed.attendedMs || 0) / 60000),
          ]);
      }
    }
    rows.sort((a, b) => b[3] - a[3]);
    return { head: ['date', 'student', 'class', 'minutes_late', 'connected_min'], rows };
  },
});
