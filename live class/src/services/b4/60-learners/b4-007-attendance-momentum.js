// B4-007: exponentially weighted recent attendance compared to the student's own long-run rate (improving / declining).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'attendance-momentum',
  code: 'B4-007',
  group: 'learners',
  order: 216,
  who: ['trainer', 'admin', 'student'],
  name: 'Attendance momentum: recent EWMA vs long-run rate',
  summary:
    'EWMA (alpha 0.5) of the last 8 counted classes (1 attended, 0 absent) minus the student’s overall rate. Above +0.15 improving, below −0.15 declining. Needs 4+ counted classes. Students see only themselves.',
  actions: [
    get(
      'Momentum',
      '/api/v1/b4/learners/momentum',
      tbl(
        'students',
        'name|Student',
        'counted|Classes',
        'overallPct|Overall|pct',
        'recentPct|Recent (EWMA)|pct',
        'delta|Delta',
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
      '/api/v1/b4/learners/momentum',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const rows = [];
        for (const u of M.students) {
          if (only && !only.includes(u)) continue;
          const seq = M.sessions
            .map(s => M.status(s.id, u))
            .filter(st => D.counted(st))
            .map(st => (D.attended(st) ? 1 : 0));
          if (seq.length < 4) continue;
          const rec = stats.ses(seq.slice(-8), 0.5).level,
            all = stats.mean(seq),
            d = rec - all;
          rows.push({
            name: ctx.kit.userName(u),
            counted: seq.length,
            overallPct: stats.round(100 * all, 1),
            recentPct: stats.round(100 * rec, 1),
            delta: stats.round(d, 2),
            trend: d > 0.15 ? 'improving' : d < -0.15 ? 'declining' : 'steady',
          });
        }
        return { students: rows.sort((a, c) => a.delta - c.delta) };
      },
    );
  },
});
