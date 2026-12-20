// B4-003: how often a student flips between attending and not attending from one class to the next (erratic vs steady attendance).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'attendance-volatility',
  code: 'B4-003',
  group: 'learners',
  order: 212,
  who: ['trainer', 'admin', 'student'],
  name: 'Attendance volatility: attend/absent flip rate per student',
  summary:
    'Flip rate = changes between attended and absent ÷ (counted classes − 1). 0 = perfectly steady, 1 = alternates every class. Erratic when ≥ 0.5 over 5+ classes. Excused classes are not counted. Students see only themselves.',
  actions: [
    get(
      'Volatility',
      '/api/v1/b4/learners/volatility',
      tbl(
        'students',
        'name|Student',
        'counted|Classes',
        'flips|Flips',
        'flipRate|Flip rate',
        'label|Pattern',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/volatility',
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
          if (seq.length < 2) continue;
          let f = 0;
          for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) f++;
          const rate = f / (seq.length - 1);
          rows.push({
            name: ctx.kit.userName(u),
            counted: seq.length,
            flips: f,
            flipRate: stats.round(rate, 2),
            label: seq.length >= 5 && rate >= 0.5 ? 'erratic' : seq.length < 5 ? 'too few classes' : 'steady',
          });
        }
        return { students: rows.sort((a, c) => c.flipRate - a.flipRate) };
      },
    );
  },
});
