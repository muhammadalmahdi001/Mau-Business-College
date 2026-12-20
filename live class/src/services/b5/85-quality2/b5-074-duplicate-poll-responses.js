// B5-074: people with more than one response to the same non-anonymous poll, which would double-count in results.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'duplicate-poll-responses',
  code: 'B5-074',
  group: 'quality2',
  order: 405,
  who: ['admin'],
  name: 'Duplicate poll responses: more than one answer per person per poll',
  summary:
    'Groups responses by poll and person (anonymous responses carry no person and are skipped). Any group above one is reported with the number of copies and whether the scores differ, which would change a graded poll.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/duplicate-poll-responses',
      tbl('rows', 'poll|Poll', 'name|Person', 'copies|Copies', 'scoresDiffer|Scores differ|bool'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/duplicate-poll-responses', { need: 'admin' }, r => {
      const g = new Map();
      for (const p of ctx.db.t('poll_responses').where(p => p.userId)) {
        const k = p.pollId + '|' + p.userId;
        (g.get(k) || g.set(k, []).get(k)).push(p);
      }
      const rows = [];
      for (const [k, l] of g) {
        if (l.length < 2) continue;
        const poll = ctx.db.t('polls').get(l[0].pollId);
        rows.push({
          poll: poll?.title || l[0].pollId,
          name: ctx.kit.userName(l[0].userId),
          copies: l.length,
          scoresDiffer: new Set(l.map(x => x.score)).size > 1,
        });
      }
      return { rows: rows.sort((a, b) => b.copies - a.copies), count: rows.length };
    });
  },
});
