// B5-009: one explainable 0–100 "who to contact first" score from current absence run, attendance shortfall, falling quiz trend and lateness.
import { svc, get, tbl, F, lib, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'rescue-priority-index',
  code: 'B5-009',
  group: 'learners2',
  order: 308,
  who: ['trainer', 'admin'],
  name: 'Rescue priority index: ranked, explainable outreach list',
  summary:
    'Score = 35 (current absence run, 5+ = full) + 30 (shortfall below a 75% attendance target) + 20 (falling quiz scores, −10 points per quiz = full) + 15 (share of attended classes that were late). The reasons column shows exactly which parts fired — no hidden model.',
  actions: [
    get(
      'Rank',
      '/api/v1/b5/learners/rescue-index',
      tbl(
        'rows',
        'name|Student',
        'score|Score',
        'run|Absence run',
        'rate|Attendance %',
        'slope|Quiz slope',
        'lateShare|Late share %',
        'reasons|Reasons',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const compute = cohortId => {
      const M = ctx.kit.matrix({ cohortId });
      const order = new Map(M.sessions.map((s, i) => [s.id, i]));
      const series = new Map();
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.submittedAt && a.max > 0 && order.has(a.sessionId))
        .sort((x, y) => order.get(x.sessionId) - order.get(y.sessionId) || x.submittedAt - y.submittedAt)) {
        const l = series.get(a.userId) || [];
        l.push((100 * a.score) / a.max);
        series.set(a.userId, l);
      }
      const rows = D.students(cohortId)
        .map(u => {
          let run = 0,
            att = 0,
            late = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, u);
            if (st === 'absent') run++;
            else if (ctx.kit.ATTENDED.includes(st)) {
              run = 0;
              att++;
              if (st === 'late') late++;
            }
          }
          const rate = M.rate(u).pct;
          const q = series.get(u) || [];
          const lr =
            q.length >= 2
              ? ctx.kit.stats.linreg(
                  q.map((_, i) => i),
                  q,
                )
              : null;
          const slope = lr ? r1(lr.slope, 2) : null;
          const parts = [
            (Math.min(run, 5) / 5) * 35,
            rate === null ? 0 : (Math.max(0, 75 - rate) / 75) * 30,
            slope === null ? 0 : Math.min(1, Math.max(0, -slope) / 10) * 20,
            att ? (late / att) * 15 : 0,
          ];
          const reasons = [];
          if (parts[0] > 0) reasons.push(`absent ${run} in a row`);
          if (parts[1] > 0) reasons.push(`attendance ${rate}%`);
          if (parts[2] > 0) reasons.push('quiz scores falling');
          if (parts[3] > 5) reasons.push('often late');
          return {
            name: ctx.kit.userName(u),
            score: r1(parts.reduce((x, y) => x + y, 0)),
            run,
            rate,
            slope,
            lateShare: att ? r1((100 * late) / att) : null,
            reasons: reasons.join('; ') || '—',
          };
        })
        .sort((a, c) => c.score - a.score);
      return rows;
    };
    ctx.b3.b5rescue = compute;
    ctx.route('GET', '/api/v1/b5/learners/rescue-index', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      return { rows: compute(b.cohortId) };
    });
  },
});
