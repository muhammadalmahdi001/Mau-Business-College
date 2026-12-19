// B4-013: percentile rank of a student against their cohort on attendance, punctuality, quiz and participation, without exposing anyone else.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'peer-benchmark',
  code: 'B4-013',
  group: 'learners',
  order: 222,
  who: ['trainer', 'admin', 'student'],
  name: 'Peer benchmark: percentile ranks within the cohort',
  summary:
    'Percentile = share of other cohort students this student is at or above, for attendance %, on-time arrivals %, quiz average % and interactions per attended class. Students see only their own percentiles, never names or values of others. Needs 5+ students.',
  actions: [
    get(
      'Benchmark',
      '/api/v1/b4/learners/benchmark',
      tbl(
        'rows',
        'name|Student',
        'attendance|Attendance pct|pct',
        'punctuality|Punctuality pct|pct',
        'quiz|Quiz pct|pct',
        'participation|Participation pct|pct',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    const rank = (v, all) =>
      v === null || all.length < 5
        ? null
        : stats.round((100 * all.filter(x => x <= v).length) / all.length, 0);
    ctx.route(
      'GET',
      '/api/v1/b4/learners/benchmark',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const Q = D.quizPct(M.sessions.map(s => s.id));
        const I = new Map(M.sessions.map(s => [s.id, D.interactions(s.id)]));
        const m = new Map();
        for (const u of M.students) {
          const rt = M.rate(u);
          let ok = 0,
            n = 0,
            inter = 0,
            att = 0;
          for (const s of M.sessions) {
            const a = M.row(s.id, u);
            if (!a || !D.attended(M.status(s.id, u))) continue;
            att++;
            inter += I.get(s.id).get(u) || 0;
            const lm = ctx.kit.lateMin(s, a);
            if (lm !== null) {
              n++;
              if (lm <= (ctx.kit.cls(s).policy.graceMin ?? 5)) ok++;
            }
          }
          m.set(u, {
            attendance: rt.pct,
            punctuality: n ? (100 * ok) / n : null,
            quiz: Q.get(u)?.pct ?? null,
            participation: att ? inter / att : null,
          });
        }
        const col = k => [...m.values()].map(x => x[k]).filter(v => v !== null);
        const rows = [...m]
          .filter(([u]) => !only || only.includes(u))
          .map(([u, x]) => ({
            name: ctx.kit.userName(u),
            attendance: rank(x.attendance, col('attendance')),
            punctuality: rank(x.punctuality, col('punctuality')),
            quiz: rank(x.quiz, col('quiz')),
            participation: rank(x.participation, col('participation')),
          }));
        return { rows, cohortSize: m.size };
      },
    );
  },
});
