// B5-100: which paths and sources are hitting the rate limiter and failed logins, over the last hour.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'ratelimit-pressure',
  code: 'B5-100',
  group: 'platform3',
  order: 466,
  st: 'P',
  who: ['admin'],
  name: 'Rate-limit and failed-login pressure: top paths and sources',
  limit:
    'Counts come from in-memory event listeners started with the process, so they cover only the time since the last restart and are lost on restart.',
  summary:
    'Listens to rate-limit and failed-authentication events and reports the last hour: rate-limited requests per path, and failed logins per source address with the number of distinct accounts tried (many accounts from one address looks like password spraying).',
  actions: [
    get(
      'Pressure',
      '/api/v1/b5/platform/ratelimit-pressure',
      tbl('limited', 'path|Path', 'count|Rate-limited'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const L = [],
      F = [];
    ctx.bus.on('ratelimit', e => {
      L.push({ t: Date.now(), path: e.path });
      if (L.length > 5000) L.shift();
    });
    ctx.bus.on('auth.failed', e => {
      F.push({ t: Date.now(), ip: e.ip, path: e.path, who: e.externalId || null });
      if (F.length > 5000) F.shift();
    });
    ctx.route('GET', '/api/v1/b5/platform/ratelimit-pressure', { need: 'admin' }, r => {
      const since = Date.now() - 3600000;
      const lim = new Map();
      for (const x of L) if (x.t >= since) lim.set(x.path, (lim.get(x.path) || 0) + 1);
      const ips = new Map();
      for (const x of F)
        if (x.t >= since) {
          const y = ips.get(x.ip) || { failed: 0, accounts: new Set() };
          y.failed++;
          if (x.who) y.accounts.add(x.who);
          ips.set(x.ip, y);
        }
      return {
        windowMin: 60,
        limited: [...lim]
          .map(([path, count]) => ({ path, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 20),
        failedLogins: [...ips]
          .map(([ip, y]) => ({
            source: ip,
            failed: y.failed,
            distinctAccounts: y.accounts.size,
            sprayLike: y.accounts.size >= 5,
          }))
          .sort((a, b) => b.failed - a.failed)
          .slice(0, 20),
      };
    });
  },
});
