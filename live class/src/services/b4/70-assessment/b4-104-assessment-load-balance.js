// B4-104: quizzes per week for a cohort and pairs of quizzes less than 24 hours apart.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'assessment-load-balance',
  code: 'B4-104',
  group: 'assessment2',
  order: 361,
  who: ['trainer', 'admin'],
  name: 'Assessment load balance: quizzes per week and back-to-back quizzes',
  summary:
    'Counts non-draft quizzes of a cohort’s classes per ISO week (Nairobi), flags weeks over the limit, and lists pairs of quizzes whose classes started less than 24 hours apart, which is when students are most likely to be over-tested.',
  actions: [
    get(
      'Check load',
      '/api/v1/b4/assessment/load',
      tbl('weeks', 'week|ISO week', 'quizzes|Quizzes', 'over|Over limit|bool'),
      { fields: [F.cohort({}), F.num('limit', 'Max quizzes per week', 3)], note: 'closeNote' },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { tz } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/assessment/load', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', limit: 'int:1..20?' });
      ctx.kit.needCohort(r, b.cohortId);
      const lim = b.limit || 3;
      const ss = new Map(ctx.kit.sessionsWhere((s, c) => c.cohortId === b.cohortId).map(s => [s.id, s]));
      const qs = ctx.db
        .t('quizzes')
        .where(q => q.status !== 'draft' && ss.has(q.sessionId))
        .map(q => ({ q, t: D.sessionStart(ss.get(q.sessionId)) }))
        .sort((a, c) => a.t - c.t);
      const wk = new Map();
      for (const x of qs) {
        const k = tz.weekKey(x.t);
        wk.set(k, (wk.get(k) || 0) + 1);
      }
      const close = [];
      for (let i = 1; i < qs.length; i++)
        if (qs[i].t - qs[i - 1].t < 86400000 && qs[i].q.sessionId !== qs[i - 1].q.sessionId)
          close.push(`${qs[i - 1].q.title} / ${qs[i].q.title}`);
      return {
        weeks: [...wk].sort().map(([week, quizzes]) => ({ week, quizzes, over: quizzes > lim })),
        closeNote: close.length
          ? 'Quizzes less than 24 h apart: ' + close.slice(0, 5).join('; ')
          : 'No quizzes less than 24 h apart.',
      };
    });
  },
});
