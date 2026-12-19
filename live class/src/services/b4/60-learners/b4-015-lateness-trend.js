// B4-015: slope of a student's arrival delay over successive attended classes (getting later or earlier).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'lateness-trend',
  code: 'B4-015',
  group: 'learners',
  order: 224,
  who: ['trainer', 'admin', 'student'],
  name: 'Lateness trend: least-squares slope of minutes late per class',
  summary:
    'Linear regression of minutes between planned start and first admission over a student’s last 10 attended classes (4+ needed). Slope ≥ +0.5 min per class = getting later; ≤ −0.5 = getting earlier. Students see only themselves.',
  actions: [
    get(
      'Trend',
      '/api/v1/b4/learners/lateness-trend',
      tbl(
        'students',
        'name|Student',
        'classes|Classes',
        'meanLate|Mean late (min)',
        'slope|Slope (min/class)',
        'trend|Trend',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/lateness-trend',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const rows = [];
        for (const u of M.students) {
          if (only && !only.includes(u)) continue;
          const ys = [];
          for (const s of M.sessions) {
            const a = M.row(s.id, u);
            if (!a || !D.attended(M.status(s.id, u))) continue;
            const m = ctx.kit.lateMin(s, a);
            if (m !== null) ys.push(m);
          }
          const v = ys.slice(-10);
          if (v.length < 4) continue;
          const lr = stats.linreg(
            v.map((_, i) => i),
            v,
          );
          const sl = lr ? lr.slope : 0;
          rows.push({
            name: ctx.kit.userName(u),
            classes: v.length,
            meanLate: stats.round(stats.mean(v), 1),
            slope: stats.round(sl, 2),
            trend: sl >= 0.5 ? 'getting later' : sl <= -0.5 ? 'getting earlier' : 'stable',
          });
        }
        return { students: rows.sort((a, c) => c.slope - a.slope) };
      },
    );
  },
});
