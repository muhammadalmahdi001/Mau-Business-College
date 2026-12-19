// B5-109: students who pick the same option position (first, second…) for most questions, regardless of content.
import { svc, get, tbl, F, r1 } from '../../../lib/b5.js';
export default svc({
  id: 'straight-lining-detector',
  code: 'B5-109',
  group: 'assessment3',
  order: 503,
  who: ['trainer', 'admin'],
  name: 'Straight-lining detector: same option position on most questions',
  summary:
    'For quizzes with at least 5 single-answer questions: the share of a student’s answers that sit in their most-chosen option position. 80% or more (default) is flagged. Shuffled quizzes are checked by the stored order of options in the quiz definition.',
  actions: [
    get(
      'Detect',
      '/api/v1/b5/assessment/straight-lining',
      tbl(
        'rows',
        'quiz|Quiz',
        'name|Student',
        'position|Favourite position',
        'share|Share %',
        'answered|Answered',
        'pct|Score %',
      ),
      { fields: [F.cohort({}), F.num('th', 'Flag at ≥ %', 80)] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/assessment/straight-lining',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', th: 'num:50..100?' });
        ctx.kit.needCohort(r, b.cohortId);
        const th = b.th ?? 80;
        const rows = [];
        for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
          for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id)) {
            const qs = (q.questions || []).filter(
              x => (x.options || []).length >= 2 && (x.correct || []).length === 1,
            );
            if (qs.length < 5) continue;
            for (const a of ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt)) {
              const pos = {};
              let n = 0;
              for (const x of qs) {
                const pick = [].concat(a.answers?.[x.id] || [])[0];
                const i = x.options.findIndex(o => o.id === pick);
                if (i >= 0) {
                  pos[i] = (pos[i] || 0) + 1;
                  n++;
                }
              }
              if (n < 5) continue;
              const [pi, pc] = Object.entries(pos).sort((p, c) => c[1] - p[1])[0];
              if ((100 * pc) / n >= th)
                rows.push({
                  quiz: q.title,
                  name: ctx.kit.userName(a.userId),
                  position: +pi + 1,
                  share: r1((100 * pc) / n),
                  answered: n,
                  pct: a.max ? r1((100 * a.score) / a.max) : null,
                });
            }
          }
        return { threshold: th, rows: rows.sort((a, c) => c.share - a.share) };
      },
    );
  },
});
