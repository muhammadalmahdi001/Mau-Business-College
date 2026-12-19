// B4-106: finds the same question text used in several quizzes, so trainers know which items students may already have seen.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'item-reuse-exposure',
  code: 'B4-106',
  group: 'assessment2',
  order: 363,
  who: ['trainer', 'admin'],
  name: 'Item reuse exposure: identical questions across quizzes',
  summary:
    'Normalises question text (lower case, punctuation removed) and lists questions that appear in 2+ quizzes of the classes you can see, with the quizzes and how many students attempted an earlier one. Reuse is fine for practice; it weakens a graded quiz because earlier takers have seen the answer.',
  actions: [
    get(
      'Find reuse',
      '/api/v1/b4/assessment/item-reuse',
      tbl('items', 'text|Question', 'quizzes|Quizzes', 'earlierTakers|Students who saw it earlier'),
      { fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    const norm = s =>
      String(s)
        .toLowerCase()
        .replace(/[\W_]+/g, ' ')
        .trim();
    ctx.route('GET', '/api/v1/b4/assessment/item-reuse', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40?' });
      if (b.cohortId) ctx.kit.needCohort(r, b.cohortId);
      const g = new Map();
      for (const q of ctx.db.t('quizzes').all()) {
        const s = ctx.db.t('sessions').get(q.sessionId);
        if (!s) continue;
        const c = ctx.kit.cls(s);
        if (b.cohortId ? c.cohortId !== b.cohortId : !ctx.kit.canSeeCohort(r.user, c.cohortId)) continue;
        for (const it of q.questions || []) {
          const k = norm(it.text);
          if (k.length < 12) continue;
          (g.get(k) || g.set(k, []).get(k)).push({ q, s, text: it.text });
        }
      }
      return {
        items: [...g.values()]
          .filter(a => new Set(a.map(x => x.q.id)).size > 1)
          .map(a => {
            const sorted = [...a].sort(
              (x, y) => (x.s.actualStart || x.s.plannedStart) - (y.s.actualStart || y.s.plannedStart),
            );
            const first = sorted[0];
            const taken = new Set(
              ctx.db
                .t('quiz_attempts')
                .where(t => t.quizId === first.q.id && t.submittedAt)
                .map(t => t.userId),
            );
            return {
              text: String(a[0].text).slice(0, 120),
              quizzes: [...new Set(a.map(x => x.q.title))].join(' | '),
              earlierTakers: taken.size,
            };
          })
          .sort((x, y) => y.earlierTakers - x.earlierTakers)
          .slice(0, 100),
      };
    });
  },
});
