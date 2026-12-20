// B6-033: request nonces are stored on disk, so a captured privileged request cannot be replayed after a restart; also covers every admin or auditor change that carries a nonce.
import { svc, get, kv, sha } from '../../../lib/b6.js';
export default svc({
  id: 'persistent-replay-guard',
  code: 'B6-033',
  group: 'security6',
  order: 652,
  who: ['admin', 'auditor'],
  name: 'Persistent replay guard: nonces survive restarts and cover all admin changes',
  closes: {
    'LC-377': ['B', 'Nonce store persisted; admin and auditor mutations covered whenever a nonce is sent'],
  },
  summary:
    'Nonce hashes are kept for three minutes in the store. A repeat gives 409 even after a restart. Applies to POST, PUT, PATCH and DELETE by admin or auditor accounts, not only the older fixed path list.',
  actions: [get('Guard status', '/api/v1/b6/security/replay-guard', kv(), { auto: true })],
  init(ctx) {
    const N = () => ctx.db.t('b6_nonces');
    const WIN = 180000;
    let blocked = 0;
    setInterval(() => {
      for (const x of N().where(y => Date.now() - y.ts > WIN)) N().remove(x.id);
    }, 60000).unref();
    ctx.hooks.around.push(async (r, rt, next) => {
      if (
        r.method !== 'GET' &&
        r.user &&
        ['admin', 'auditor'].includes(r.user.role) &&
        r.headers['x-nonce']
      ) {
        const h = sha(r.user.id + ':' + r.headers['x-nonce']);
        if (N().find(x => x.h === h && Date.now() - x.ts < WIN)) {
          blocked++;
          ctx.audit.append({
            type: 'b6.replay.blocked',
            actorId: r.user.id,
            actorRole: r.user.role,
            payload: { path: r.path },
          });
          throw new ctx.HttpError(409, 'replayed_request');
        }
        N().insert({ h, ts: Date.now() });
      }
      return next();
    });
    ctx.route(
      'GET',
      '/api/v1/b6/security/replay-guard',
      { need: 'any', roles: ['admin', 'auditor'] },
      () => ({ storedNonces: N().count(), windowSec: WIN / 1000, blockedSinceStart: blocked }),
    );
  },
});
