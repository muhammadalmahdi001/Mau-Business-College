// B3-074: groups near-duplicate student questions (token-set Jaccard ≥ 0.5 after light stemming) so the trainer answers each topic once; shows combined votes.
import { text } from '../../../core/kit.js';
const stem = w => w.replace(/(ing|ed|es|s)$/, '');
export default {
  id: 'question-clusterer',
  order: 143.3,
  group: 'engagement',
  codes: { 'B3-074': ['B', 'Question clusterer: near-duplicate questions grouped with combined votes'] },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Question clusters',
    summary:
      'Token-overlap clustering (not semantic): questions sharing at least half their meaningful words are merged. Lexical only, so paraphrases using different words will not match.',
    actions: [
      {
        id: 'run',
        label: 'Cluster open questions',
        method: 'GET',
        path: '/api/v1/sessions/:sid/questions/clusters',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'clusters',
          cols: [
            { key: 'representative', label: 'Representative question' },
            { key: 'count', label: 'Asked' },
            { key: 'votes', label: 'Votes' },
            { key: 'status', label: 'Status' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/questions/clusters', { need: 'staff' }, r => {
      const qs = ctx.db
        .t('questions')
        .where(q => q.sessionId === r.session.id)
        .map(q => ({ q, t: new Set(text.tokens(q.text).map(stem)) }));
      const parent = qs.map((_, i) => i);
      const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      for (let i = 0; i < qs.length; i++)
        for (let j = i + 1; j < qs.length; j++)
          if (qs[i].t.size && qs[j].t.size && text.jaccard([...qs[i].t], [...qs[j].t]) >= 0.5)
            parent[find(j)] = find(i);
      const g = new Map();
      qs.forEach((x, i) => (g.get(find(i)) || g.set(find(i), []).get(find(i))).push(x.q));
      return {
        clusters: [...g.values()]
          .map(list => {
            const rep = [...list].sort(
              (a, b) => b.votes.length - a.votes.length || a.createdAt - b.createdAt,
            )[0];
            return {
              representative: rep.text,
              count: list.length,
              votes: list.reduce((a, q) => a + q.votes.length, 0),
              status: list.every(q => q.status === 'answered') ? 'answered' : 'open',
              ids: list.map(q => q.id),
            };
          })
          .sort((a, b) => b.votes - a.votes || b.count - a.count),
      };
    });
  },
};
