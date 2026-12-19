// B6-027: when someone is removed, suspended or disconnects, the room is told to close its direct connection to them; a live module in the browser carries it out.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'media-revocation-broadcast',
  code: 'B6-027',
  group: 'media6',
  order: 641,
  scope: 'session',
  who: ['member'],
  st: 'K',
  live: 'live/b6-027-revoke.js',
  name: 'Media revocation broadcast: peers drop their connection to a removed or disconnected person',
  closes: {
    'LC-119': ['P', 'Revocation is broadcast to every peer; closing the connection happens in the browser'],
  },
  limit:
    'TEST IN BROWSER: with three browsers in one class, remove or suspend one; the other two must close their peer connection to that person within a second and stop showing their tile. Server side is covered by the smoke test.',
  summary:
    'On removal or suspension the server publishes “b6.media.revoke” with the person’s id. The browser module closes the matching connection, so a person who lost permission cannot keep sending to peers that were already connected.',
  actions: [
    get(
      'Revocations in this class',
      '/api/v1/sessions/:sid/b6/revocations',
      tbl('rows', 'ts|When|time', 'name|Person', 'why|Why'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const L = () => ctx.db.t('b6_revocations');
    const fire = (sid, userId, why) => {
      if (!sid || !userId) return;
      L().insert({ sessionId: sid, userId, why, ts: Date.now() });
      ctx.rt.publish(sid, 'b6.media.revoke', { userId, why });
    };
    ctx.bus.on('membership', x => {
      const m = x?.member || x?.membership || x;
      const st = m?.state || x?.state;
      if (m?.sessionId && ['removed', 'suspended', 'left', 'rejected'].includes(st))
        fire(m.sessionId, m.userId, st);
    });
    ctx.bus.on('rt.close', x => {
      if (x?.sessionId && x?.userId) fire(x.sessionId, x.userId, 'disconnected');
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b6/revocations', { need: 'member' }, r => ({
      rows: L()
        .where(x => x.sessionId === r.session.id)
        .slice(-50)
        .reverse()
        .map(x => ({ ts: x.ts, name: ctx.kit.userName(x.userId), why: x.why })),
    }));
  },
});
