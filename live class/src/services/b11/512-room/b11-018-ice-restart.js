// B11-018: ICE restart on a browser network change, with a server-side rate limit so a flapping network cannot flood the signalling (LC-117).
import { multi, sget } from '../../../lib/b11.js';
import { iceRestartDecision } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'ice-restart',
  code: 'B11-018',
  group: 'room11',
  order: 4118,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: on a real call, move a laptop from Wi-Fi to a phone hotspot; media must resume within about ten seconds through one ICE restart per affected peer.',
  closes: {
    'LC-117': [
      'K',
      'Decision rules (failed, changed network, wait for self-recovery, ten-second spacing, five per minute) are built and tested; the restart itself needs real peer connections and a network change',
    ],
  },
  name: 'ICE restart decision on network change, with a server-side rate limit',
  summary:
    'The page reports the connection state and whether the network changed; the server answers whether to restart now, wait for the connection to recover itself, or stop (too soon, or five restarts in the last minute). Restarts are counted per person for the trainer.',
  actions: [
    sget(
      'ICE restarts in this class',
      '/api/v1/sessions/:sid/b11/ice-restarts',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const hist = new Map();
    const key = (sid, uid) => sid + ':' + uid;
    ctx.route('POST', '/api/v1/sessions/:sid/b11/ice-restart', { need: 'access' }, r => {
      const b = ctx.validate(r.body, {
        iceState: 'enum:new|checking|connected|completed|disconnected|failed|closed',
        networkChanged: 'bool?',
      });
      const k = key(r.session.id, r.user.id),
        arr = (hist.get(k) || []).filter(t => Date.now() - t < 60000);
      const d = iceRestartDecision({
        iceState: b.iceState,
        networkChanged: !!b.networkChanged,
        now: Date.now(),
        restarts: arr,
      });
      if (d.restart) {
        arr.push(Date.now());
        ctx.db
          .t('b11_ice_restarts')
          .insert({ sid: r.session.id, userId: r.user.id, reason: d.reason, ts: Date.now() });
      }
      hist.set(k, arr);
      return { result: d };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/ice-restarts', { need: 'staff' }, r => {
      const rows = ctx.db.t('b11_ice_restarts').where(x => x.sid === r.session.id);
      const by = {};
      for (const x of rows) by[x.reason] = (by[x.reason] || 0) + 1;
      return { result: { total: rows.length, byReason: by, people: new Set(rows.map(x => x.userId)).size } };
    });
  },
});
