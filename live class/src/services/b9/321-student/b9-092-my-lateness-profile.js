// B9-092: when the student typically joins relative to the start: median minutes after the start, share on time, latest weekday.
import { rpt, subject, endedOf, startOf, dowName, median, round } from '../../../lib/b9.js';
export default rpt({
  id: 'my-lateness-profile',
  code: 'B9-092',
  group: 'student9',
  order: 2092,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/lateness-profile',
  name: 'My lateness profile: how early or late I usually join',
  summary:
    'From the student’s attended classes: the median join offset in minutes (negative = early), the share joined within the grace time, and per weekday the median offset. The weekday row with the latest median is highlighted so the student knows which day needs an earlier start.',
  fields: [{ name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true }],
  cols: [
    { key: 'day', label: 'Weekday' },
    { key: 'classes', label: 'Classes' },
    { key: 'medianOffsetMin', label: 'Median offset (min)' },
  ],
  run(ctx, r) {
    const u = subject(ctx, r);
    const all = [],
      d = {};
    for (const s of endedOf(ctx)) {
      const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === u.id);
      const f = a?.computed?.firstAdmittedAt;
      if (!f) continue;
      const off = (f - s.plannedStart) / 60000;
      const grace = ctx.kit.cls(s).policy?.graceMin ?? 5;
      all.push({ off, ok: off <= grace });
      (d[dowName(startOf(s))] ||= []).push(off);
    }
    const rows = Object.entries(d)
      .map(([k, v]) => ({ day: k, classes: v.length, medianOffsetMin: round(median(v), 1) }))
      .sort((a, b) => b.medianOffsetMin - a.medianOffsetMin);
    return {
      rows,
      medianOffsetMin: all.length ? round(median(all.map(x => x.off)), 1) : null,
      onTimePct: all.length ? round((100 * all.filter(x => x.ok).length) / all.length, 1) : null,
      latestDay: rows[0]?.day || null,
      summary: all.length
        ? `Median join ${round(median(all.map(x => x.off)), 1)} min after the start over ${all.length} class(es).`
        : 'No joined classes yet.',
    };
  },
});
