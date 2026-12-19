// B11-017: recovery after a temporary disconnection: what to rebuild, how long to wait, when to give up, and a record of how long recovery took (LC-116).
import { multi, sget, b11t, median } from '../../../lib/b11.js';
import { reconnectPlan } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'reconnect-planner',
  code: 'B11-017',
  group: 'room11',
  order: 4117,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: cut the network for 5, 20 and 60 seconds on a real call; the event stream, the failed peer connections and the media must return without a page reload.',
  closes: {
    'LC-116': [
      'K',
      'Backoff with jitter, rebuild list, give-up rule and recovery-time statistics are built and tested; the rebuild itself needs real peer connections in a browser',
    ],
  },
  name: 'Reconnect planner: event stream, failed peers and media rebuilt in order',
  summary:
    'After a drop the page asks for a plan: reopen the event stream first, rebuild only the peer connections that failed, otherwise refresh the media tracks; wait an exponentially growing, randomised time between tries and stop after twelve tries or ten minutes. How long each recovery took is recorded for the trainer’s room-health view.',
  actions: [
    sget(
      'Recovery times',
      '/api/v1/sessions/:sid/b11/reconnect-stats',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/sessions/:sid/b11/reconnect-plan', { need: 'access' }, r => {
      const b = ctx.validate(r.body, {
        attempt: 'int:0..100',
        offlineMs: 'num:0..86400000',
        signalling: 'enum:up|down',
        online: 'bool?',
        peers: 'arr:0..40?',
      });
      const peers = (b.peers || []).map(p => ({
        id: String(p.id || '').slice(0, 64),
        state: String(p.state || ''),
      }));
      return {
        result: reconnectPlan({
          attempt: b.attempt,
          offlineMs: b.offlineMs,
          signalling: b.signalling,
          online: b.online !== false,
          peers,
        }),
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b11/reconnect-done', { need: 'access' }, r => {
      const b = ctx.validate(r.body, { offlineMs: 'num:0..86400000', attempts: 'int:0..100' });
      T('reconnects').insert({
        sid: r.session.id,
        userId: r.user.id,
        offlineMs: b.offlineMs,
        attempts: b.attempts,
        ts: Date.now(),
      });
      return { result: { recorded: true } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/reconnect-stats', { need: 'staff' }, r => {
      const rows = T('reconnects').where(x => x.sid === r.session.id);
      const ms = rows.map(x => x.offlineMs);
      return {
        result: {
          recoveries: rows.length,
          medianMs: median(ms),
          worstMs: ms.length ? Math.max(...ms) : null,
          people: new Set(rows.map(x => x.userId)).size,
        },
      };
    });
  },
});
