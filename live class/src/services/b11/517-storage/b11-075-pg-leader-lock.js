// B11-075: only one instance writes: a PostgreSQL advisory lock decides which instance is active; the others answer “standby” to every change (LC-005, LC-087).
import { multi, sget } from '../../../lib/b11.js';
import { PgClient } from '../../b7/124-platform/b7-105-pg-wire-client.js';
export const lockKey = name => {
  let h = 5381;
  for (const ch of name) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h;
};
export default multi({
  id: 'pg-leader-lock',
  code: 'B11-075',
  group: 'storage11',
  order: 4175,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS A REAL POSTGRESQL AND TWO INSTANCES: set LC_PG_URL and LC_LEADER_LOCK=1 on both, start both, confirm exactly one reports “leader”, send an admission request to the other (must answer 503 standby), then stop the leader and confirm the other becomes leader within about 15 seconds and no seat count is ever above 21.',
  closes: {
    'LC-005': [
      'K',
      'Seat admission stays race-safe with several instances: a PostgreSQL session advisory lock makes exactly one instance the writer and the others refuse changes with 503 “standby”; needs a real PostgreSQL',
    ],
    'LC-087': [
      'K',
      'Seat counts cannot go stale or double-count across instances because only the lock holder changes memberships; needs a real PostgreSQL',
    ],
  },
  name: 'Single active instance by PostgreSQL advisory lock',
  summary:
    'With several instances behind a load balancer, the one that holds the database advisory lock is the leader and serves everything; the others answer 503 “standby” to every request that would change anything, so two instances can never admit the 21st person at the same time. If the leader dies its database connection closes, the lock is released, and a standby takes over.',
  actions: [
    sget(
      'Leader status',
      '/api/v1/b11/ha/leader',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const st = {
      enabled: process.env.LC_LEADER_LOCK === '1' && !!process.env.LC_PG_URL,
      leader: true,
      since: Date.now(),
      lastCheck: null,
      error: null,
    };
    let c = null;
    const tryLock = async () => {
      try {
        if (!c) c = await new PgClient(process.env.LC_PG_URL).connect();
        const r = await c.query(`SELECT pg_try_advisory_lock(${lockKey('measur-live-class')}) AS got`);
        const got = r.rows[0]?.got === true || r.rows[0]?.got === 't';
        if (got && !st.leader) {
          st.since = Date.now();
          ctx.log.info?.('became_leader');
        }
        if (!got && st.leader && st.lastCheck)
          ctx.kit.alert({
            kind: 'ha.lost_leadership',
            key: 'lead',
            severity: 'critical',
            text: 'This instance lost the leader lock and is now standby',
            ttlMs: 600000,
          });
        st.leader = got;
        st.error = null;
      } catch (e) {
        st.error = e.message;
        try {
          c?.close();
        } catch {}
        c = null;
        st.leader = false;
      }
      st.lastCheck = Date.now();
    };
    ctx.b11 = ctx.b11 || {};
    ctx.b11.isLeader = () => (st.enabled ? st.leader : true);
    if (st.enabled) {
      st.leader = false;
      tryLock();
      const t = setInterval(tryLock, 5000);
      t.unref?.();
      ctx.timers.push(t);
      ctx.hooks.around.push(async (r, route, next) => {
        if (!st.leader && r.method !== 'GET' && !/^\/api\/v1\/(b11\/ha|health)/.test(r.path))
          throw new ctx.HttpError(503, 'standby', {
            message:
              'This instance is on standby. Retry; the load balancer should send you to the active one.',
          });
        return next();
      });
    }
    ctx.route('GET', '/api/v1/b11/ha/leader', { need: 'admin' }, () => ({
      result: {
        enabled: st.enabled,
        leader: ctx.b11.isLeader(),
        sinceMs: Date.now() - st.since,
        lastCheckMs: st.lastCheck ? Date.now() - st.lastCheck : null,
        error: st.error,
      },
    }));
    ctx.route('GET', '/api/v1/b11/ha/ready', { public: true }, r => {
      if (!ctx.b11.isLeader()) throw new ctx.HttpError(503, 'standby');
      return { ready: true };
    });
  },
});
