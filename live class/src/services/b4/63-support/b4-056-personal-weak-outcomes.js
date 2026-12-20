// B4-056: a student's weakest tagged learning outcomes with the classes to revisit.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'personal-weak-outcomes',
  code: 'B4-056',
  group: 'support',
  order: 281,
  who: ['student'],
  name: 'My weak outcomes: lowest tagged-outcome scores with classes to revisit',
  summary:
    'Uses the trainer’s question→outcome tags (B3-084). For each outcome, your points earned ÷ available over all your quiz attempts; outcomes under 60% are listed weakest first with the classes where they were assessed. Only your own results.',
  actions: [
    get(
      'My weak outcomes',
      '/api/v1/b4/support/weak-outcomes',
      tbl(
        'outcomes',
        'outcome|Outcome',
        'pct|My score|pct',
        'questions|Questions',
        'classes|Revisit classes',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/support/weak-outcomes', { need: 'any', roles: ['student'] }, r => {
      ctx.kit.need(!!ctx.b3?.assess?.outcomeRows, 503, 'assessment_engine_unavailable');
      const by = new Map();
      for (const v of ctx.kit.visibleSessions(r.user)) {
        const s = ctx.db.t('sessions').get(v.id);
        if (!s) continue;
        for (const x of ctx.b3.assess.outcomeRows(s.id).filter(x => x.userId === r.user.id)) {
          const e = by.get(x.outcome) || { outcome: x.outcome, got: 0, max: 0, n: 0, cl: new Set() };
          e.got += x.got;
          e.max += x.max;
          e.n += x.n;
          e.cl.add(ctx.kit.cls(s).title);
          by.set(x.outcome, e);
        }
      }
      return {
        outcomes: [...by.values()]
          .map(e => ({
            outcome: e.outcome,
            pct: e.max ? stats.round((100 * e.got) / e.max, 1) : null,
            questions: e.n,
            classes: [...e.cl].join(', '),
          }))
          .filter(e => e.pct !== null && e.pct < 60)
          .sort((a, c) => a.pct - c.pct),
      };
    });
  },
});
