// B5-010: two-state Markov transition table: how likely a student who attended (or missed) a class is to attend the next one.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'attendance-markov',
  code: 'B5-010',
  group: 'learners2',
  order: 309,
  who: ['trainer', 'admin'],
  name: 'Attendance stickiness: P(attend next | attended) vs P(attend next | missed)',
  summary:
    'Counts consecutive pairs of counted classes per student. A big gap between the two probabilities means absence is “sticky” — once a student misses one class they tend to miss the next, so the first absence is the moment to act.',
  actions: [
    get(
      'Transitions',
      '/api/v1/b5/learners/markov',
      tbl('rows', 'from|After', 'n|Pairs', 'next_attend|Attends next %', 'next_absent|Misses next %'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/learners/markov', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const c = { AA: 0, AX: 0, XA: 0, XX: 0 };
      for (const u of M.students) {
        let prev = null;
        for (const s of M.sessions) {
          const st = M.status(s.id, u);
          const cur = ctx.kit.ATTENDED.includes(st) ? 'A' : st === 'absent' ? 'X' : null;
          if (!cur) continue;
          if (prev) c[prev + cur]++;
          prev = cur;
        }
      }
      const nA = c.AA + c.AX,
        nX = c.XA + c.XX;
      const pA = nA ? c.AA / nA : null,
        pX = nX ? c.XA / nX : null;
      return {
        rows: [
          {
            from: 'attended',
            n: nA,
            next_attend: nA ? r1(100 * pA) : null,
            next_absent: nA ? r1(100 * (1 - pA)) : null,
          },
          {
            from: 'absent',
            n: nX,
            next_attend: nX ? r1(100 * pX) : null,
            next_absent: nX ? r1(100 * (1 - pX)) : null,
          },
        ],
        stickinessPoints: pA !== null && pX !== null ? r1(100 * (pA - pX)) : null,
      };
    });
  },
});
