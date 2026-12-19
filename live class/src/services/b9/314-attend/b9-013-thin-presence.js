// B9-013: students marked present or late who were actually connected for less than a share (default 60%) of the class.
import { rpt, endedOf, mine, startOf, endOf, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'thin-presence',
  code: 'B9-013',
  group: 'attend9',
  order: 2013,
  path: '/api/v1/b9/attend/thin-presence',
  name: 'Thin presence: marked present but connected for only part of the class',
  summary:
    'Compares each present or late student’s measured connected time (merged intervals, so two devices never double count) with the class length. Anything below the threshold is listed so the trainer can decide whether the status still reflects reality. It never changes a status itself.',
  fields: [
    { name: 'minSharePct', label: 'Flag below (%)', type: 'number', default: 60, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'title', label: 'Class' },
    { key: 'status', label: 'Status' },
    { key: 'sharePct', label: 'Connected (%)' },
    { key: 'attendedMin', label: 'Minutes' },
  ],
  run(ctx, r) {
    const th = clamp(r.query.minSharePct, 60, 1, 99),
      since = Date.now() - clamp(r.query.sinceDays, 60, 1, 730) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const dur = Math.max(1, endOf(s) - startOf(s));
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const st = ctx.kit.statusOf(a);
        if (!['present', 'late'].includes(st)) continue;
        const share = (100 * (a.computed?.attendedMs || 0)) / dur;
        if (share < th)
          rows.push({
            student: ctx.kit.userName(a.userId),
            title: ctx.kit.cls(s).title,
            status: st,
            sharePct: round(share, 1),
            attendedMin: Math.round((a.computed?.attendedMs || 0) / 60000),
          });
      }
    }
    rows.sort((a, b) => a.sharePct - b.sharePct);
    return { rows, summary: `${rows.length} record(s) below ${th}% connected time.` };
  },
});
