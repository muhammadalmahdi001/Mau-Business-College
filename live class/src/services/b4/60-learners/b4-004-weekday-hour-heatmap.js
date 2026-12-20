// B4-004: attendance rate by weekday and time-of-day band for a cohort (which slots do students actually turn up for?).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'weekday-hour-heatmap',
  code: 'B4-004',
  group: 'learners',
  order: 213,
  name: 'Weekday × time-band attendance heat map',
  summary:
    'Groups ended classes by planned weekday and band (morning <12:00, afternoon 12:00–15:59, evening ≥16:00, Nairobi time) and shows attended ÷ counted records per cell. Cells with fewer than 2 classes are marked thin.',
  actions: [
    get(
      'Heat map',
      '/api/v1/b4/learners/heatmap',
      tbl(
        'cells',
        'weekday|Weekday',
        'band|Band',
        'classes|Classes',
        'records|Records',
        'ratePct|Attendance|pct',
        'thin|Thin|bool',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats, tz } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/learners/heatmap', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const cells = new Map();
      for (const s of D.endedOf(b.cohortId)) {
        const p = tz.parts(s.plannedStart);
        const band = p.hh < 12 ? 'morning' : p.hh < 16 ? 'afternoon' : 'evening';
        const k = p.wd + '|' + band;
        const c = cells.get(k) || { weekday: tz.WD[p.wd], wd: p.wd, band, classes: 0, att: 0, records: 0 };
        c.classes++;
        for (const a of ctx.kit.attendanceOf(s.id)) {
          const st = ctx.kit.statusOf(a);
          if (D.counted(st)) {
            c.records++;
            if (D.attended(st)) c.att++;
          }
        }
        cells.set(k, c);
      }
      return {
        cells: [...cells.values()]
          .sort((a, c) => a.wd - c.wd || a.band.localeCompare(c.band))
          .map(c => ({
            weekday: c.weekday,
            band: c.band,
            classes: c.classes,
            records: c.records,
            ratePct: stats.pct(c.att, c.records),
            thin: c.classes < 2,
          })),
      };
    });
  },
});
