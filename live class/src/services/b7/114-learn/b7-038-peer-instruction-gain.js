// B7-038: two polls asking the same question before and after peer discussion are paired; the gain counts who moved from wrong to right.
import { svc, act, get, kv, F, b7t, round } from '../../../lib/b7.js';
export default svc({
  id: 'peer-instruction-gain',
  code: 'B7-038',
  group: 'learn7',
  order: 846,
  scope: 'session',
  who: ['teaching'],
  name: 'Peer-instruction gain: wrong-to-right movement between a first and a second poll on the same question',
  summary:
    'Pair a “first vote” poll with a “second vote” poll (both with a marked correct answer). For students who answered both: share right before and after, how many moved wrong→right, right→wrong and stayed wrong, and the normalised gain (after − before) ÷ (1 − before). Anonymous polls cannot be paired and are refused.',
  actions: [
    act('pair', 'Pair two polls', 'POST', '/api/v1/sessions/:sid/b7/peer-pair', kv(), {
      who: ['teaching'],
      fields: [
        F.text('first', 'First poll id', { optional: false }),
        F.text('second', 'Second poll id', { optional: false }),
      ],
    }),
    get(
      'Gain',
      '/api/v1/sessions/:sid/b7/peer-gain',
      {
        type: 'table',
        rows: 'pairs',
        cols: [
          { key: 'title', label: 'Question' },
          { key: 'both', label: 'Answered both' },
          { key: 'before', label: 'Right before %' },
          { key: 'after', label: 'Right after %' },
          { key: 'up', label: 'Wrong→right' },
          { key: 'down', label: 'Right→wrong' },
          { key: 'gain', label: 'Normalised gain' },
        ],
      },
      { auto: true, who: ['teaching'] },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('peer_pairs');
    const right = (p, resp) =>
      p.correct?.length && [...(resp?.choices || [])].sort().join('|') === [...p.correct].sort().join('|');
    ctx.route('POST', '/api/v1/sessions/:sid/b7/peer-pair', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, { first: 'str:1..60', second: 'str:1..60' });
      const P = ctx.db.t('polls');
      const a = P.get(b.first),
        c = P.get(b.second);
      if (!a || !c || a.sessionId !== r.session.id || c.sessionId !== r.session.id)
        throw new ctx.HttpError(404, 'poll_not_found');
      if (a.anonymous || c.anonymous) throw new ctx.HttpError(409, 'anonymous_polls_cannot_be_paired');
      if (!a.correct?.length || !c.correct?.length)
        throw new ctx.HttpError(409, 'both_polls_need_a_correct_answer');
      const row = T.insert({ sessionId: r.session.id, first: a.id, second: c.id, by: r.user.id });
      return { pair: row };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/peer-gain', { need: 'teaching' }, r => {
      const P = ctx.db.t('polls'),
        R = ctx.db.t('poll_responses');
      const pairs = T.where(x => x.sessionId === r.session.id).map(x => {
        const a = P.get(x.first),
          c = P.get(x.second);
        const ra = new Map(R.where(y => y.pollId === a.id && y.userId).map(y => [y.userId, y])),
          rc = new Map(R.where(y => y.pollId === c.id && y.userId).map(y => [y.userId, y]));
        let both = 0,
          b4 = 0,
          af = 0,
          up = 0,
          down = 0;
        for (const [u, y] of ra) {
          const z = rc.get(u);
          if (!z) continue;
          both++;
          const o = right(a, y) ? 1 : 0,
            n = right(c, z) ? 1 : 0;
          b4 += o;
          af += n;
          if (!o && n) up++;
          if (o && !n) down++;
        }
        const pb = both ? b4 / both : null,
          pa = both ? af / both : null;
        return {
          id: x.id,
          title: a.title,
          both,
          before: pb === null ? null : round(100 * pb, 0),
          after: pa === null ? null : round(100 * pa, 0),
          up,
          down,
          gain: both && pb < 1 ? round((pa - pb) / (1 - pb), 2) : null,
        };
      });
      return { pairs };
    });
  },
});
