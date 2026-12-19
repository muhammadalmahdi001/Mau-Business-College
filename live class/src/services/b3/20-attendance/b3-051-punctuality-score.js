// B3-051: per-student arrival punctuality (mean/median/p90 minutes after planned start, on-time rate within the grace period). Students see only themselves.
export default {
  id: 'punctuality-score',
  order: 130,
  group: 'attendance',
  codes: { 'B3-051': ['B', 'Punctuality score per student: mean/median/p90 minutes late and on-time rate'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Punctuality',
    summary:
      'Minutes between planned start and first admission across attended classes. On time = within the class grace period. Statistics only; no judgement.',
    actions: [
      {
        id: 'run',
        label: 'Punctuality by student',
        method: 'GET',
        path: '/api/v1/b3/attendance/punctuality',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'attended', label: 'Attended' },
            { key: 'meanLate', label: 'Mean late (min)' },
            { key: 'medianLate', label: 'Median' },
            { key: 'p90Late', label: 'P90' },
            { key: 'onTimePct', label: 'On time', fmt: 'pct' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b3/attendance/punctuality',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const out = [];
        for (const uid of M.students) {
          if (only && !only.includes(uid)) continue;
          const late = [];
          let ok = 0;
          for (const s of M.sessions) {
            const a = M.row(s.id, uid);
            if (!a || !ctx.kit.ATTENDED.includes(M.status(s.id, uid))) continue;
            const m = ctx.kit.lateMin(s, a);
            if (m === null) continue;
            late.push(m);
            if (m <= (ctx.kit.cls(s).policy.graceMin ?? 5)) ok++;
          }
          if (late.length)
            out.push({
              userId: uid,
              name: ctx.kit.userName(uid),
              attended: late.length,
              meanLate: stats.round(stats.mean(late), 1),
              medianLate: stats.round(stats.median(late), 1),
              p90Late: stats.round(stats.quantile(late, 0.9), 1),
              onTimePct: stats.pct(ok, late.length),
            });
        }
        return { students: out.sort((a, c) => c.meanLate - a.meanLate) };
      },
    );
  },
};
