// B8-114: quiz answers made while the connection is down are kept in the browser and sent in order when it returns.
import { multi, sget, b8t } from '../../../lib/b8.js';
export default multi({
  id: 'offline-quiz-queue',
  code: 'B8-114',
  group: 'browser8',
  order: 1802,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  live: 'live/b8-114-offline-queue.js',
  name: 'Offline quiz queue: answers survive a dropped connection',
  summary:
    'When a quiz progress save or submit fails because the network is down, the browser keeps it (latest progress per quiz plus the submit) in local storage and replays it in order as soon as the connection returns, checking every 10 seconds. The server never trusts the client’s clock: deadlines still apply to the replayed submit. After a replay the browser tells the server how many requests went through or were refused, so trainers can see how often connections failed.',
  actions: [
    sget(
      'Offline use in this class',
      '/api/v1/sessions/:sid/b8/offline-usage',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const F = b8t(ctx)('offline_flushes');
    ctx.route('POST', '/api/v1/sessions/:sid/b8/offline-flush', { need: 'member', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        replayed: 'int:0..1000',
        dropped: 'int:0..1000',
        oldestAgeSec: 'int:0..604800',
      });
      F.insert({ sessionId: r.session.id, userId: r.user.id, ...b });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b8/offline-usage', { need: 'teaching' }, r => {
      const rows = F.where(x => x.sessionId === r.session.id);
      return {
        result: {
          flushes: rows.length,
          students: new Set(rows.map(x => x.userId)).size,
          replayed: rows.reduce((a, x) => a + x.replayed, 0),
          refused: rows.reduce((a, x) => a + x.dropped, 0),
          longestOfflineSec: rows.reduce((a, x) => Math.max(a, x.oldestAgeSec), 0),
        },
      };
    });
  },
});
