// B8-088: failed sign-ins for one account lock it progressively: 3 failures → 1 min, 5 → 5 min, 8 → 15 min, 12 → 60 min; a good sign-in resets.
import { multi, sget, act } from '../../../lib/b8.js';
const LADDER = [
  [12, 3600000],
  [8, 900000],
  [5, 300000],
  [3, 60000],
];
export default multi({
  id: 'lockout-ladder',
  code: 'B8-088',
  group: 'secure8',
  order: 1604,
  who: ['admin'],
  name: 'Lockout ladder: progressive lockout after failed sign-ins',
  summary:
    'Failures are counted per account ID: after 3 the account is refused for 1 minute, after 5 for 5, after 8 for 15, after 12 for 60. During a lock even the right password gets “account_locked” (HTTP 423) with the seconds left. A successful sign-in after the lock resets the count. Failures older than 1 hour stop counting. Admins can list and unlock. Locks are keyed by account, so an attacker can lock a victim out for up to an hour; an admin unlock is the remedy.',
  actions: [
    sget(
      'Locked accounts',
      '/api/v1/b8/secure/lockouts',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'externalId', label: 'Account' },
          { key: 'failures', label: 'Failures' },
          { key: 'secondsLeft', label: 'Seconds left' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'unlock',
      'Unlock account',
      'POST',
      '/api/v1/b8/secure/lockouts/unlock',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [{ name: 'externalId', label: 'Account ID', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    const S = new Map();
    const key = x =>
      String(x || '')
        .trim()
        .toLowerCase();
    const lockFor = n => (LADDER.find(([k]) => n >= k) || [0, 0])[1];
    const check = (ext, now = Date.now()) => {
      const s = S.get(key(ext));
      if (!s) return { locked: false, secondsLeft: 0 };
      if (now - s.last > 3600000 && now >= s.until) {
        S.delete(key(ext));
        return { locked: false, secondsLeft: 0 };
      }
      return {
        locked: now < s.until,
        secondsLeft: Math.max(0, Math.ceil((s.until - now) / 1000)),
        failures: s.n,
      };
    };
    const fail = (ext, now = Date.now()) => {
      const k = key(ext);
      const s = S.get(k) || { n: 0, until: 0, last: 0 };
      if (now - s.last > 3600000) s.n = 0;
      s.n++;
      s.last = now;
      const ms = lockFor(s.n);
      if (ms) {
        s.until = now + ms;
        ctx.kit.audit('auth.locked', { externalId: k, failures: s.n, lockMs: ms });
      }
      S.set(k, s);
      return s;
    };
    ctx.b8 = ctx.b8 || {};
    ctx.b8.lockout = { check, fail, reset: ext => S.delete(key(ext)) };
    ctx.hooks.around.push(async (r, route, next) => {
      if (!(r.method === 'POST' && /\/auth\/login$/.test(r.path)) || !r.body?.externalId) return next();
      const c = check(r.body.externalId);
      if (c.locked) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path, externalId: r.body.externalId, locked: true });
        throw new ctx.HttpError(423, 'account_locked', { retryAfterSec: c.secondsLeft });
      }
      try {
        const out = await next();
        S.delete(key(r.body.externalId));
        return out;
      } catch (e) {
        if (e.status === 401) fail(r.body.externalId);
        throw e;
      }
    });
    ctx.route('GET', '/api/v1/b8/secure/lockouts', { need: 'admin' }, () => ({
      rows: [...S]
        .map(([k, s]) => ({
          externalId: k,
          failures: s.n,
          secondsLeft: Math.max(0, Math.ceil((s.until - Date.now()) / 1000)),
        }))
        .filter(x => x.secondsLeft > 0),
    }));
    ctx.route('POST', '/api/v1/b8/secure/lockouts/unlock', { need: 'admin' }, r => {
      const k = key(r.body?.externalId);
      if (!k || !S.has(k)) throw new ctx.HttpError(404, 'not_locked');
      S.delete(k);
      ctx.log.audit(r, 'auth.unlocked', { externalId: k });
      return { result: { unlocked: k } };
    });
  },
});
