// B3-062: transparent weighted dropout-risk score per student; every factor and its contribution is shown (no black box). Combines attendance, trend, consecutive absences, engagement and quiz results.
export default {
  id: 'dropout-risk-score',
  order: 134,
  group: 'attendance',
  codes: {
    'B3-062': [
      'B',
      'Dropout-risk score: weighted, fully explained factors (attendance, trend, absence run, engagement, quiz)',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Dropout-risk score',
    summary:
      'Risk 0–100 = Σ weight × factor risk. Weights: attendance 40, trend 20, absence run 20, engagement 10, quiz 10; missing factors are dropped and the weights renormalised. It supports a conversation, not a decision.',
    actions: [
      {
        id: 'run',
        label: 'Score a cohort',
        method: 'GET',
        path: '/api/v1/b3/attendance/dropout-risk',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'risk', label: 'Risk' },
            { key: 'band', label: 'Band' },
            { key: 'factors', label: 'Factor contributions', fmt: 'json' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b3/attendance/dropout-risk',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const sids = new Set(M.sessions.map(s => s.id));
        const out = [];
        for (const uid of M.students) {
          const f = [];
          const all = M.rate(uid);
          if (all.pct !== null) f.push(['attendance', 40, (100 - all.pct) / 100, `${all.pct}% attended`]);
          const half = Math.floor(M.sessions.length / 2);
          if (half >= 2) {
            const a = M.rate(uid, M.sessions.slice(0, half)),
              z = M.rate(uid, M.sessions.slice(half));
            if (a.pct !== null && z.pct !== null)
              f.push(['trend', 20, Math.min(1, Math.max(0, (a.pct - z.pct) / 50)), `${a.pct}% → ${z.pct}%`]);
          }
          let run = 0;
          for (const s of [...M.sessions].reverse()) {
            const st = M.status(s.id, uid);
            if (st === 'absent') run++;
            else if (ctx.kit.ATTENDED.includes(st)) break;
          }
          if (M.sessions.length) f.push(['absence_run', 20, Math.min(1, run / 4), `${run} in a row`]);
          const eng = ctx.b3.engagement?.studentAverage?.(uid, [...sids]);
          if (eng != null) f.push(['engagement', 10, 1 - eng / 100, `avg ${eng}/100`]);
          const at = ctx.db
            .t('quiz_attempts')
            .where(a => a.userId === uid && sids.has(a.sessionId) && a.submittedAt && a.max);
          if (at.length) {
            const q = stats.mean(at.map(a => a.score / a.max));
            f.push(['quiz', 10, 1 - q, `avg ${Math.round(q * 100)}%`]);
          }
          const W = stats.sum(f.map(x => x[1]));
          if (!W) continue;
          const risk = Math.round((100 * stats.sum(f.map(x => x[1] * x[2]))) / W);
          out.push({
            userId: uid,
            name: ctx.kit.userName(uid),
            risk,
            band: risk >= 60 ? 'high' : risk >= 35 ? 'medium' : 'low',
            factors: f.map(x => ({
              factor: x[0],
              weightPct: Math.round((100 * x[1]) / W),
              risk: Math.round(100 * x[2]),
              detail: x[3],
            })),
          });
        }
        ctx.kit.audit(
          'attendance.dropout_risk_viewed',
          { cohortId: b.cohortId, n: out.length },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return { students: out.sort((a, c) => c.risk - a.risk) };
      },
    );
  },
};
