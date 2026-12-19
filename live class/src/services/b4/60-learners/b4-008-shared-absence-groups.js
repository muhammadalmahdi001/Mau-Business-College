// B4-008: students who are absent together far more often than chance (lift) are grouped, hinting at a shared cause such as transport or a work shift.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'shared-absence-groups',
  code: 'B4-008',
  group: 'learners',
  order: 217,
  name: 'Shared-absence groups: lift of joint absences between students',
  summary:
    'For every pair with 3+ absences each and 3+ joint absences: lift = P(both absent) ÷ (P(a absent) × P(b absent)). Pairs with lift ≥ 2 are joined into groups (union-find). A prompt to ask about a common cause, never a finding. Staff only; the view is written to the audit ledger.',
  actions: [
    get(
      'Find groups',
      '/api/v1/b4/learners/shared-absence',
      tbl(
        'groups',
        'members|Students|json',
        'size|Size',
        'meanLift|Mean lift',
        'jointAbsences|Joint absences',
      ),
      { fields: [F.cohort({}), F.num('minLift', 'Minimum lift', 2)] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/learners/shared-absence',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', minLift: 'num:1..20?' });
        ctx.kit.needCohort(r, b.cohortId);
        const min = b.minLift || 2;
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const n = M.sessions.length;
        const abs = new Map();
        for (const u of M.students)
          abs.set(u, new Set(M.sessions.filter(s => M.status(s.id, u) === 'absent').map(s => s.id)));
        const cand = [...abs].filter(([, s]) => s.size >= 3).map(([u]) => u);
        const par = new Map(cand.map(u => [u, u]));
        const f = x => {
          while (par.get(x) !== x) {
            par.set(x, par.get(par.get(x)));
            x = par.get(x);
          }
          return x;
        };
        const edges = [];
        for (const [a, c] of D.pairs(cand)) {
          let j = 0;
          for (const s of abs.get(a)) if (abs.get(c).has(s)) j++;
          if (j < 3) continue;
          const lift = j / n / ((abs.get(a).size / n) * (abs.get(c).size / n));
          if (lift >= min) {
            edges.push({ a, c, j, lift });
            par.set(f(a), f(c));
          }
        }
        const g = new Map();
        for (const u of cand) (g.get(f(u)) || g.set(f(u), []).get(f(u))).push(u);
        const groups = [...g.values()]
          .filter(m => m.length > 1)
          .map(m => {
            const es = edges.filter(e => m.includes(e.a));
            return {
              members: m.map(ctx.kit.userName),
              size: m.length,
              meanLift: stats.round(stats.mean(es.map(e => e.lift)), 2),
              jointAbsences: Math.max(...es.map(e => e.j)),
            };
          });
        ctx.kit.audit(
          'shared_absence.viewed',
          { cohortId: b.cohortId, groups: groups.length },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return { groups: groups.sort((a, c) => c.size - a.size), classes: n };
      },
    );
  },
});
