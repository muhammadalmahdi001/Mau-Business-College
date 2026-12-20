// B5-003: students who never turned up in the first classes of a cohort, split into "never started" and "started late".
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'early-dropout-detector',
  code: 'B5-003',
  group: 'learners2',
  order: 302,
  who: ['trainer', 'admin'],
  name: 'Early dropout detector: no attendance in the first K classes',
  summary:
    'Looks only at the first K ended classes of the cohort. Zero attended in those K counted classes → “never started” (nothing since) or “started late” (turned up later). Needs the cohort to have at least K ended classes.',
  actions: [
    get(
      'Detect',
      '/api/v1/b5/learners/early-dropout',
      tbl(
        'rows',
        'name|Student',
        'firstK|Attended in first K',
        'later|Attended later',
        'class|Class',
        'kind|Kind',
      ),
      { fields: [F.cohort({}), F.num('k', 'First K classes', 3)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/early-dropout', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', k: 'int:1..20?' });
      ctx.kit.needCohort(r, b.cohortId);
      const k = b.k ?? 3;
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      if (M.sessions.length < k)
        return { k, rows: [], note: `only ${M.sessions.length} ended classes; need ${k}` };
      const first = M.sessions.slice(0, k),
        rest = M.sessions.slice(k);
      const rows = [];
      for (const u of M.students) {
        const f = first.filter(s => ctx.kit.ATTENDED.includes(M.status(s.id, u))).length;
        const counted = first.filter(s => ['absent', ...ctx.kit.ATTENDED].includes(M.status(s.id, u))).length;
        if (f > 0 || !counted) continue;
        const later = rest.filter(s => ctx.kit.ATTENDED.includes(M.status(s.id, u))).length;
        rows.push({
          name: ctx.kit.userName(u),
          firstK: f,
          later,
          class: ctx.kit.cls(first[0])?.title,
          kind: later ? 'started late' : 'never started',
        });
      }
      return {
        k,
        rows: rows.sort((a, c) => a.later - c.later),
        neverStarted: rows.filter(x => !x.later).length,
      };
    });
  },
});
