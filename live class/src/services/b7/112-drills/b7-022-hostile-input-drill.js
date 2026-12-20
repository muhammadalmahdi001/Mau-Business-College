// B7-022: sends malformed, oversized and path-traversal requests; each must be refused with the right status and the server must stay healthy.
import { svc, act, checkRow, drillCols, drillSummary, saveDrill, tokenFor } from '../../../lib/b7.js';
export default svc({
  id: 'hostile-input-drill',
  code: 'B7-022',
  group: 'drill7',
  order: 829,
  who: ['admin'],
  name: 'Hostile-input drill: bad JSON, oversize bodies, traversal and unknown routes refused and the server stays healthy',
  summary:
    'Sends seven requests: broken JSON to a real route (400), a 2 MB body (413), an unknown API path (404 JSON), a static-file traversal (never 200 with server code), a missing token (401), a forged token (401) and a very long query string; afterwards the health probe must still answer 200.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/hostile-input',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/hostile-input', { need: 'admin' }, async r => {
      const t0 = Date.now();
      const base = 'http://127.0.0.1:' + ctx.port;
      const tok = tokenFor(ctx, 'ST007');
      const rows = [];
      const h = {
        authorization: 'Bearer ' + tok,
        'x-nonce': 'n' + Math.random().toString(36).slice(2),
        'x-ts': String(Date.now()),
      };
      const call = async (m, p, opt = {}) => {
        try {
          const x = await fetch(base + p, { method: m, ...opt });
          const t = await x.text();
          return { s: x.status, t };
        } catch (e) {
          return { s: 0, t: String(e.message) };
        }
      };
      let x = await call('PUT', '/api/v1/notifications/preferences', {
        headers: { ...h, 'content-type': 'application/json' },
        body: '{"muted": [',
      });
      rows.push(checkRow('broken JSON', 400, x.s, x.s === 400));
      x = await call('PUT', '/api/v1/notifications/preferences', {
        headers: { ...h, 'x-nonce': h['x-nonce'] + 'b', 'content-type': 'application/json' },
        body: JSON.stringify({ pad: 'x'.repeat(2_000_000) }),
      });
      rows.push(checkRow('2 MB body', '413 or refused', x.s, x.s === 413 || x.s === 0 || x.s === 400));
      x = await call('GET', '/api/v1/no/such/route', { headers: h });
      rows.push(checkRow('unknown API path', 404, x.s, x.s === 404 || x.s === 401));
      x = await call('GET', '/..%2f..%2fserver.js');
      rows.push(
        checkRow(
          'static traversal does not leak code',
          'not 200 with server code',
          x.s,
          !(x.s === 200 && /boot\(/.test(x.t)),
        ),
      );
      x = await call('GET', '/api/v1/notifications');
      rows.push(checkRow('missing token', 401, x.s, x.s === 401));
      x = await call('GET', '/api/v1/notifications', {
        headers: {
          authorization: 'Bearer forged.token',
          'x-nonce': 'z' + Date.now(),
          'x-ts': String(Date.now()),
        },
      });
      rows.push(checkRow('forged token', 401, x.s, x.s === 401));
      x = await call('GET', '/api/v1/notifications?' + 'a=b&'.repeat(5000), {
        headers: { ...h, 'x-nonce': h['x-nonce'] + 'c' },
      });
      rows.push(checkRow('very long query string', 'no server error', x.s, x.s > 0 && x.s < 500));
      x = await call('GET', '/api/v1/healthz');
      rows.push(checkRow('server still healthy', 200, x.s, x.s === 200));
      const o = drillSummary(rows);
      saveDrill(ctx, 'hostile-input', r, o, Date.now() - t0);
      return o;
    });
  },
});
