// B4-016: attendance on classes the day before or after a public holiday ("bridge days") compared with other classes.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'holiday-bridge-effect',
  code: 'B4-016',
  group: 'learners',
  order: 225,
  name: 'Holiday bridge-day effect on attendance',
  summary:
    'Classes whose local day is immediately before or after a holiday in the holiday calendar (B3-031) are compared with all other classes: attended ÷ counted records for each group and the difference in percentage points.',
  actions: [
    get(
      'Compare',
      '/api/v1/b4/learners/holiday-bridge',
      tbl('groups', 'group|Classes', 'classes|Count', 'records|Records', 'ratePct|Attendance|pct'),
      { fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    const DAY = 86400000;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/holiday-bridge',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40?' });
        if (b.cohortId) ctx.kit.needCohort(r, b.cohortId);
        const hol = ctx.b3?.holidays;
        ctx.kit.need(!!hol, 503, 'holiday_calendar_unavailable');
        const cohorts = b.cohortId ? [b.cohortId] : D.visibleCohorts(r.user);
        const g = { bridge: { c: 0, a: 0, n: 0 }, other: { c: 0, a: 0, n: 0 } };
        for (const c of cohorts)
          for (const s of D.endedOf(c)) {
            const t = s.plannedStart;
            const k = hol.isHoliday(t - DAY) || hol.isHoliday(t + DAY) ? 'bridge' : 'other';
            g[k].c++;
            for (const a of ctx.kit.attendanceOf(s.id)) {
              const st = ctx.kit.statusOf(a);
              if (D.counted(st)) {
                g[k].n++;
                if (D.attended(st)) g[k].a++;
              }
            }
          }
        const p = k => stats.pct(g[k].a, g[k].n);
        return {
          groups: [
            { group: 'bridge days', classes: g.bridge.c, records: g.bridge.n, ratePct: p('bridge') },
            { group: 'other days', classes: g.other.c, records: g.other.n, ratePct: p('other') },
          ],
          differencePoints:
            p('bridge') !== null && p('other') !== null ? stats.round(p('bridge') - p('other'), 1) : null,
        };
      },
    );
  },
});
