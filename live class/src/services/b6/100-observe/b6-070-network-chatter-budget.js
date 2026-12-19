// B6-070: measures how often each client route is called per person per minute and how many bytes it returns, and names the routes that exceed a budget for low-bandwidth users.
import { svc, get, tbl, F } from '../../../lib/b6.js';
export default svc({
  id: 'network-chatter-budget',
  code: 'B6-070',
  group: 'observe6',
  order: 716,
  who: ['admin'],
  name: 'Network chatter budget: calls per minute and bytes per route against a low-bandwidth budget',
  closes: { 'LC-423': ['B', 'Polling and payload size measured per route against a budget'] },
  summary:
    'The last 15 minutes of GET traffic is summed per route and per person. Routes above the call budget (default 6/min per person) or the payload budget (default 40 KB per response) are listed with a suggestion.',
  actions: [
    get(
      'Chatty routes',
      '/api/v1/b6/observe/chatter',
      tbl(
        'rows',
        'route|Route',
        'perMin|Calls/min/person',
        'avgKb|Avg KB',
        'over|Over budget|bool',
        'suggestion|Suggestion',
      ),
      {
        auto: true,
        fields: [F.num('callsPerMin', 'Call budget', 6), F.num('kb', 'Payload budget (KB)', 40)],
      },
    ),
  ],
  init(ctx) {
    const log = [];
    ctx.hooks.around.push(async (r, rt, next) => {
      const out = await next();
      if (r.method === 'GET' && r.user) {
        const size = out?.__raw ? out.__raw.body?.length || 0 : JSON.stringify(out ?? {}).length;
        log.push({ route: rt.p, user: r.user.id, size, ts: Date.now() });
        if (log.length > 20000) log.splice(0, 5000);
      }
      return out;
    });
    ctx.route('GET', '/api/v1/b6/observe/chatter', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { callsPerMin: 'int:1..600?', kb: 'int:1..5000?' });
      const cb = b.callsPerMin || 6,
        kb = b.kb || 40;
      const win = 15;
      const l = log.filter(x => Date.now() - x.ts < win * 60000);
      const by = new Map();
      for (const x of l) {
        const e = by.get(x.route) || { n: 0, bytes: 0, users: new Set() };
        e.n++;
        e.bytes += x.size;
        e.users.add(x.user);
        by.set(x.route, e);
      }
      return {
        rows: [...by.entries()]
          .map(([route, e]) => {
            const perMin = Math.round((e.n / win / Math.max(1, e.users.size)) * 10) / 10;
            const avgKb = Math.round(e.bytes / e.n / 102.4) / 10;
            const over = perMin > cb || avgKb > kb;
            return {
              route,
              perMin,
              avgKb,
              over,
              suggestion: !over
                ? ''
                : perMin > cb
                  ? 'Switch from polling to the event stream or lengthen the interval'
                  : 'Return fewer fields or paginate',
            };
          })
          .sort((a, c) => c.perMin - a.perMin)
          .slice(0, 50),
      };
    });
  },
});
