// B4-019: does a poor media-quality class lead to lower attendance at the next class of the same cohort?
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'quality-attendance-link',
  code: 'B4-019',
  group: 'learners',
  order: 228,
  name: 'Media quality → next-class attendance link',
  summary:
    'For consecutive ended classes of a cohort: poor-tier share of quality samples in class N versus attendance rate at class N+1. Reports Pearson r over the pairs (needs 5+ pairs). Shows whether bad connections cost you students next time.',
  actions: [
    get(
      'Analyse',
      '/api/v1/b4/learners/quality-link',
      tbl('pairs', 'title|Class N', 'poorPct|Poor-tier share|pct', 'nextRatePct|Next class attendance|pct'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/learners/quality-link', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const list = D.endedOf(b.cohortId);
      const rate = s => {
        let a = 0,
          n = 0;
        for (const x of ctx.kit.attendanceOf(s.id)) {
          const st = ctx.kit.statusOf(x);
          if (D.counted(st)) {
            n++;
            if (D.attended(st)) a++;
          }
        }
        return n ? (100 * a) / n : null;
      };
      const pairs = [];
      for (let i = 0; i + 1 < list.length; i++) {
        const q = ctx.db.t('quality').where(x => x.sessionId === list[i].id);
        const nx = rate(list[i + 1]);
        if (q.length < 3 || nx === null) continue;
        pairs.push({
          title: ctx.kit.cls(list[i]).title,
          poorPct: stats.pct(q.filter(x => x.tier === 'poor').length, q.length),
          nextRatePct: stats.round(nx, 1),
        });
      }
      const rr =
        pairs.length >= 5
          ? stats.pearson(
              pairs.map(p => p.poorPct),
              pairs.map(p => p.nextRatePct),
            )
          : null;
      return {
        r: rr === null ? null : stats.round(rr, 3),
        n: pairs.length,
        reading:
          rr === null
            ? 'not enough class pairs'
            : rr <= -0.4
              ? 'poor quality goes with lower next attendance'
              : 'no clear link',
        pairs,
      };
    });
  },
});
