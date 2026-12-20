// B4-011: how far classes run over or under their planned length, per class title and per lead.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'overrun-statistics',
  code: 'B4-011',
  group: 'learners',
  order: 220,
  name: 'Overrun statistics: actual vs planned class length per class and lead',
  summary:
    'Overrun = (actual end − actual start) − (planned end − planned start), in minutes, for ended classes. Reports mean, share running more than 5 minutes over, and share cut more than 5 minutes short, grouped by class title and lead.',
  actions: [
    get(
      'Overruns',
      '/api/v1/b4/learners/overruns',
      tbl(
        'rows',
        'title|Class',
        'lead|Lead',
        'classes|Classes',
        'meanOverrunMin|Mean overrun (min)',
        'overPct|Over 5 min|pct',
        'shortPct|Short 5 min|pct',
      ),
      { fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/learners/overruns', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40?' });
      if (b.cohortId) ctx.kit.needCohort(r, b.cohortId);
      const cohorts = b.cohortId ? [b.cohortId] : D.visibleCohorts(r.user);
      const g = new Map();
      for (const c of cohorts)
        for (const s of D.endedOf(c)) {
          if (!s.actualStart || !s.actualEnd) continue;
          const ov = (s.actualEnd - s.actualStart - (s.plannedEnd - s.plannedStart)) / 60000;
          const cls = ctx.kit.cls(s);
          const k = cls.title + '|' + ctx.kit.leadIdOf(s);
          const x = g.get(k) || { title: cls.title, lead: ctx.kit.userName(ctx.kit.leadIdOf(s)), v: [] };
          x.v.push(ov);
          g.set(k, x);
        }
      return {
        rows: [...g.values()]
          .map(x => ({
            title: x.title,
            lead: x.lead,
            classes: x.v.length,
            meanOverrunMin: stats.round(stats.mean(x.v), 1),
            overPct: stats.pct(x.v.filter(v => v > 5).length, x.v.length),
            shortPct: stats.pct(x.v.filter(v => v < -5).length, x.v.length),
          }))
          .sort((a, c) => c.meanOverrunMin - a.meanOverrunMin),
      };
    });
  },
});
