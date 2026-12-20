// B4-108: hours of teaching a student actually attended against hours scheduled, per student and in total.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'contact-hours-ledger',
  code: 'B4-108',
  group: 'reports2',
  order: 371,
  who: ['trainer', 'admin', 'student'],
  name: 'Contact-hours ledger: attended vs scheduled hours per student',
  summary:
    'For ended classes of a cohort: scheduled hours = planned class length; attended hours = connected time recorded by the attendance engine (capped at the class length), excused classes removed from the scheduled total. Percentage per student. Students see only their own line.',
  actions: [
    get(
      'Ledger',
      '/api/v1/b4/reports/contact-hours',
      tbl(
        'students',
        'name|Student',
        'scheduledH|Scheduled (h)',
        'attendedH|Attended (h)',
        'pct|Attended|pct',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/reports/contact-hours',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const rows = [];
        for (const u of M.students) {
          if (only && !only.includes(u)) continue;
          let sch = 0,
            att = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, u);
            if (st === 'excused' || st === null) continue;
            const len =
              s.actualEnd && s.actualStart ? s.actualEnd - s.actualStart : s.plannedEnd - s.plannedStart;
            sch += len;
            att += Math.min(len, M.row(s.id, u)?.computed?.attendedMs || 0);
          }
          rows.push({
            name: ctx.kit.userName(u),
            scheduledH: stats.round(sch / 3600000, 1),
            attendedH: stats.round(att / 3600000, 1),
            pct: stats.pct(att, sch),
          });
        }
        return {
          students: rows.sort((a, c) => (a.pct ?? 101) - (c.pct ?? 101)),
          totalAttendedH: stats.round(
            rows.reduce((a, x) => a + x.attendedH, 0),
            1,
          ),
        };
      },
    );
  },
});
