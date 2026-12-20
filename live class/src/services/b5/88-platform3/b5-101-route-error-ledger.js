// B5-101: which routes produce client (4xx) and server (5xx) errors, with the error codes and the last time, since the process started.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'route-error-ledger',
  code: 'B5-101',
  group: 'platform3',
  order: 467,
  st: 'P',
  who: ['admin'],
  name: 'Route error ledger: error counts and codes per route',
  limit:
    'Kept in memory since process start and reset on restart; only errors raised inside route handlers are counted — authorisation refusals and malformed URLs rejected before the handler are not.',
  summary:
    'A wrapper around every route records status class and error message per route pattern. The report ranks routes by server errors then client errors, shows the most common error code and the last occurrence. 5xx rows are bugs; many 4xx on one route are usually a UI or integration mistake.',
  actions: [
    get(
      'Ledger',
      '/api/v1/b5/platform/route-errors',
      tbl('rows', 'route|Route', 'e5xx|5xx', 'e4xx|4xx', 'top|Most common error', 'lastAt|Last|time'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const M = new Map();
    ctx.hooks.around.push(async (r, route, next) => {
      try {
        return await next();
      } catch (e) {
        const st = e.status || 500;
        const k = route.method + ' ' + route.p;
        const x = M.get(k) || { e5: 0, e4: 0, codes: {}, last: 0 };
        if (st >= 500) x.e5++;
        else if (st >= 400) x.e4++;
        x.codes[e.message] = (x.codes[e.message] || 0) + 1;
        x.last = Date.now();
        M.set(k, x);
        throw e;
      }
    });
    ctx.route('GET', '/api/v1/b5/platform/route-errors', { need: 'admin' }, r => ({
      rows: [...M]
        .map(([route, x]) => ({
          route,
          e5xx: x.e5,
          e4xx: x.e4,
          top: Object.entries(x.codes).sort((a, b) => b[1] - a[1])[0]?.[0] || '—',
          lastAt: x.last,
        }))
        .sort((a, b) => b.e5xx - a.e5xx || b.e4xx - a.e4xx)
        .slice(0, 40),
    }));
  },
});
