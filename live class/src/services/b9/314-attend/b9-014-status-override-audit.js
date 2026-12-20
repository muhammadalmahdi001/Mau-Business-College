// B9-014: attendance records whose official status differs from the system’s technical status, grouped by direction.
import { rpt, endedOf, mine, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'status-override-audit',
  code: 'B9-014',
  group: 'attend9',
  order: 2014,
  path: '/api/v1/b9/attend/overrides',
  name: 'Status override audit: official status differs from the measured one',
  summary:
    'Every record where a person changed the status away from what the system measured is listed with the direction (for example absent → excused). The summary counts each direction and the share of all records overridden, so unusual levels of manual change stand out.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 90, optional: true }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'title', label: 'Class' },
    { key: 'from', label: 'Measured' },
    { key: 'to', label: 'Official' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 90, 1, 730) * 86400000;
    const rows = [];
    let total = 0;
    const dir = {};
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      for (const a of ctx.kit.attendanceOf(s.id)) {
        total++;
        if (a.officialStatus && a.technicalStatus && a.officialStatus !== a.technicalStatus) {
          const k = a.technicalStatus + ' → ' + a.officialStatus;
          dir[k] = (dir[k] || 0) + 1;
          rows.push({
            student: ctx.kit.userName(a.userId),
            title: ctx.kit.cls(s).title,
            from: a.technicalStatus,
            to: a.officialStatus,
          });
        }
      }
    }
    return {
      rows,
      directions: dir,
      overriddenPct: total ? Math.round((1000 * rows.length) / total) / 10 : null,
      summary: `${rows.length} of ${total} record(s) overridden.`,
    };
  },
});
