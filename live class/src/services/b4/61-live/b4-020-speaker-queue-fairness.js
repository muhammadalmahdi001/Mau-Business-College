// B4-020: re-orders the raised-hand queue so people who have spoken or participated less go first (sort key = raised time + 30 s × interactions so far).
import { svc, get, tbl, kv, lib } from '../../../lib/b4.js';
export default svc({
  id: 'speaker-queue-fairness',
  code: 'B4-020',
  group: 'live',
  order: 230,
  scope: 'session',
  who: ['staff', 'student'],
  name: 'Speaker-queue fairness: hand queue ordered by raise time penalised by prior participation',
  summary:
    'Sort key = time the hand was raised + 30 seconds for every earlier interaction (chat, poll answer, question, reaction) by that student in this class. Staff see recommended order next to first-come order and decide whom to call; students see only their own position.',
  actions: [
    get(
      'Recommended order',
      '/api/v1/sessions/:sid/b4/speaker-queue',
      tbl(
        'queue',
        'pos|Pos',
        'name|Student',
        'raisedAgoS|Raised (s ago)',
        'interactions|Interactions so far',
        'fifoPos|First-come pos',
      ),
      { id: 'staff', who: ['staff'], auto: true },
    ),
    get('My position', '/api/v1/sessions/:sid/b4/speaker-queue', kv('mine'), {
      id: 'mine',
      who: ['student'],
    }),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b4/speaker-queue', { need: 'member' }, r => {
      const sid = r.session.id;
      const q = ctx.sstate(sid, 'hands', { queue: [] }).queue;
      const I = D.interactions(sid);
      const key = h => h.ts + 30000 * (I.get(h.userId) || 0);
      const ord = [...q].sort((a, c) => key(a) - key(c));
      const now = Date.now();
      if (ctx.kit.isStaffRel(r.access.relation))
        return {
          queue: ord.map((h, i) => ({
            pos: i + 1,
            name: h.name,
            raisedAgoS: Math.round((now - h.ts) / 1000),
            interactions: I.get(h.userId) || 0,
            fifoPos: q.indexOf(h) + 1,
          })),
        };
      const i = ord.findIndex(x => x.userId === r.user.id);
      return {
        mine:
          i < 0 ? { position: null, note: 'Your hand is not raised.' } : { position: i + 1, of: ord.length },
      };
    });
  },
});
