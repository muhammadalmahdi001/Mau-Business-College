// B4-018: compares attendance under each lead trainer with the all-trainer baseline, with a sample-size guard.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'trainer-attendance-effect',
  code: 'B4-018',
  group: 'learners',
  order: 227,
  who: ['admin'],
  name: 'Trainer effect on attendance: lead-by-lead rate vs baseline',
  summary:
    'Attended ÷ counted records of ended classes grouped by the lead who taught them, minus the baseline of all leads, with a normal-approximation 95% half-width. Differences inside the interval are labelled “within noise”. Cohorts differ, so this is context, not a performance rating. Admin only.',
  actions: [
    get(
      'Compare leads',
      '/api/v1/b4/learners/trainer-effect',
      tbl(
        'leads',
        'name|Lead',
        'classes|Classes',
        'records|Records',
        'ratePct|Attendance|pct',
        'diffPoints|Vs baseline (pts)',
        'halfWidth|±95% (pts)',
        'reading|Reading',
      ),
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/learners/trainer-effect', { need: 'admin' }, r => {
      const g = new Map();
      let A = 0,
        N = 0;
      for (const s of ctx.kit.endedSessions()) {
        const lead = ctx.kit.leadIdOf(s);
        const x = g.get(lead) || { c: 0, a: 0, n: 0 };
        x.c++;
        for (const a of ctx.kit.attendanceOf(s.id)) {
          const st = ctx.kit.statusOf(a);
          if (D.counted(st)) {
            x.n++;
            A += D.attended(st) ? 1 : 0;
            N++;
            x.a += D.attended(st) ? 1 : 0;
          }
        }
        g.set(lead, x);
      }
      const base = N ? A / N : 0;
      return {
        baselinePct: stats.round(100 * base, 1),
        leads: [...g]
          .filter(([, x]) => x.n)
          .map(([id, x]) => {
            const p = x.a / x.n,
              hw = 196 * Math.sqrt((p * (1 - p)) / x.n);
            const d = 100 * (p - base);
            return {
              name: ctx.kit.userName(id),
              classes: x.c,
              records: x.n,
              ratePct: stats.round(100 * p, 1),
              diffPoints: stats.round(d, 1),
              halfWidth: stats.round(hw, 1),
              reading:
                x.n < 30
                  ? 'too few records'
                  : Math.abs(d) <= hw
                    ? 'within noise'
                    : d > 0
                      ? 'above baseline'
                      : 'below baseline',
            };
          })
          .sort((a, c) => c.diffPoints - a.diffPoints),
      };
    });
  },
});
