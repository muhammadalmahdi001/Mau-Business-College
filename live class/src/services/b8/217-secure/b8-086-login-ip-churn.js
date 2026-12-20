// B8-086: accounts that signed in successfully from more than N different IP addresses in 24 hours.
import { rpt, b8t, ipOf, clamp } from '../../../lib/b8.js';
export default rpt({
  id: 'login-ip-churn',
  code: 'B8-086',
  group: 'secure8',
  order: 1602,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/login-ip-churn',
  name: 'Login IP churn: accounts signing in from many addresses in a day',
  summary:
    'Each successful sign-in stores the account and the caller’s IP (forwarded address when LC_TRUST_PROXY=1). Accounts with more than N distinct addresses in the last 24 hours (default 3) are listed with the count; mobile networks change addresses often, so this is a review prompt, not proof. Rows older than 30 days are dropped.',
  fields: [{ name: 'max', label: 'More than (addresses)', type: 'number', default: 3, optional: true }],
  cols: [
    { key: 'user', label: 'Account' },
    { key: 'ips', label: 'Distinct addresses' },
    { key: 'logins', label: 'Sign-ins' },
  ],
  init(ctx) {
    const L = b8t(ctx)('login_ips');
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method === 'POST' && /\/auth\/login$/.test(r.path) && out?.user?.id) {
        L.insert({ userId: out.user.id, ip: ipOf(r), ts: Date.now() });
        for (const x of L.where(x => Date.now() - x.ts > 30 * 86400000)) L.remove(x.id);
      }
      return out;
    });
  },
  run(ctx, r) {
    const max = clamp(r.query.max, 3, 1, 100),
      since = Date.now() - 86400000;
    const m = new Map();
    for (const l of b8t(ctx)('login_ips').where(l => l.ts >= since)) {
      const x = m.get(l.userId) || { ips: new Set(), n: 0 };
      x.ips.add(l.ip);
      x.n++;
      m.set(l.userId, x);
    }
    const rows = [...m]
      .filter(([, x]) => x.ips.size > max)
      .map(([u, x]) => ({ user: ctx.kit.userName(u), ips: x.ips.size, logins: x.n }))
      .sort((a, b) => b.ips - a.ips);
    return { rows, summary: `${rows.length} account(s) above ${max} addresses.` };
  },
});
