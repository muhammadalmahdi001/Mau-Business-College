// B7-104: the browser uses the WebSocket stream for live events when it can, falls back to the existing event stream when it cannot, and reports which one it used.
import { svc, get, tbl, kv, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'ws-browser-transport',
  code: 'B7-104',
  closes: { 'LC-116': ['P', 'Browsers use WebSocket where it works and fall back to the event stream'] },
  group: 'platform7',
  order: 986,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b7-104-ws-transport.js',
  name: 'WebSocket browser transport with automatic fallback, and a count of which transport people actually get',
  summary:
    'On load the module wraps the page’s stream function: it asks for a one-time ticket, opens the WebSocket, and delivers events to the same handlers as before. If the first connection fails (proxy, firewall) it uses the old stream for that visit. It tells the server which transport it ended up on so operators can see how many people are on each and decide whether the old path can be retired.',
  actions: [
    get(
      'Transport counts',
      '/api/v1/b7/client/transport',
      tbl('rows', 'day|Day', 'ws|WebSocket', 'sse|Event stream', 'fellBack|Fell back'),
      { who: ['admin'], auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('transport');
    ctx.route('POST', '/api/v1/b7/client/transport', { need: 'any', status: 202 }, r => {
      const b = ctx.validate(r.body, { kind: 'enum:ws|sse', fellBack: 'bool' });
      const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
      let row = T.find(x => x.day === day);
      if (!row) row = T.insert({ day, ws: 0, sse: 0, fellBack: 0 });
      T.update(row.id, { [b.kind]: row[b.kind] + 1, fellBack: row.fellBack + (b.fellBack ? 1 : 0) });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/b7/client/transport', { need: 'admin' }, () => ({
      rows: T.all()
        .sort((a, b) => b.day.localeCompare(a.day))
        .slice(0, 30),
    }));
  },
});
