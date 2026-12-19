// B9-098: prototype pollution, markup, query-operator and traversal payloads sent to real routes must be stored inertly or refused (LC-374).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall, csvCell } from '../../../lib/b9.js';
export default drillSvc({
  id: 'injection-probe',
  code: 'B9-098',
  order: 2098,
  path: '/api/v1/b9/proof/injection',
  closes: {
    'LC-374': [
      'B',
      'Hostile payloads are sent to chat and path parameters; prototypes stay clean, text is stored unchanged and returned as JSON, traversal is refused',
    ],
  },
  name: 'Injection probe: hostile text must stay text',
  summary:
    'In a drill class a student posts markup, a JSON body with __proto__ and constructor keys, query-operator strings ($where, $ne) and a path-traversal session id. Nothing may return a server error, Object.prototype must stay clean, the stored message must equal what was sent (no silent rewriting, so the browser can escape it on output), responses must be JSON with nosniff, and traversal ids must not resolve. Spreadsheet formula cells must be neutralised by the CSV writer.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: ['ST011'], title: 'DRILL injection' });
    try {
      const tok = tokenFor(ctx, 'ST011'),
        sid = d.session.id,
        url = `/api/v1/sessions/${sid}/chat`;
      const payloads = [
        '<img src=x onerror=alert(1)>',
        '"><script>fetch("//evil")</script>',
        '{"$where":"sleep(5000)"}',
        "' OR 1=1 --",
        '${7*7} {{7*7}}',
      ];
      for (const p of payloads) {
        const x = await selfCall(ctx, tok, 'POST', url, { text: p });
        chk(
          `payload accepted or refused without a crash: ${p.slice(0, 22)}`,
          '< 500',
          x.status,
          x.status < 500,
        );
      }
      const stored = ctx.db
        .t('chat')
        .where(c => c.sessionId === sid && c.kind === 'msg')
        .map(c => c.text);
      chk(
        'stored text equals sent text',
        payloads.length,
        payloads.filter(p => stored.includes(p)).length,
        payloads.every(p => stored.includes(p)),
      );
      const raw = await fetch('http://127.0.0.1:' + ctx.port + url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok },
        body: '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":"yes"}},"text":"proto probe"}',
      });
      chk('prototype-pollution body does not crash the route', '< 500', raw.status, raw.status < 500);
      chk(
        'Object.prototype untouched',
        'clean',
        {}.polluted || {}.polluted2 ? 'polluted' : 'clean',
        !{}.polluted && !{}.polluted2,
      );
      const g = await fetch('http://127.0.0.1:' + ctx.port + url, {
        headers: { authorization: 'Bearer ' + tok },
      });
      chk(
        'chat list is served as JSON',
        'application/json',
        g.headers.get('content-type'),
        /application\/json/.test(g.headers.get('content-type') || ''),
      );
      chk(
        'nosniff header present',
        'nosniff',
        g.headers.get('x-content-type-options'),
        g.headers.get('x-content-type-options') === 'nosniff',
      );
      for (const bad of ['..%2f..%2f..%2fetc%2fpasswd', '%00', "x'%20or%201=1"]) {
        const t = await selfCall(ctx, tok, 'GET', `/api/v1/sessions/${bad}/chat`);
        chk(
          `traversal id ${bad.slice(0, 14)} does not resolve`,
          '400/403/404',
          t.status,
          [400, 401, 403, 404].includes(t.status),
        );
      }
      const long = await selfCall(ctx, tok, 'POST', url, { text: 'x'.repeat(200000) });
      chk('oversized text refused', '400 or 413', long.status, [400, 413].includes(long.status));
      chk(
        'CSV writer neutralises a formula cell',
        "'=HYPERLINK",
        csvCell('=HYPERLINK("http://evil")').slice(0, 11),
        csvCell('=HYPERLINK("http://evil")').startsWith('"\'=') || csvCell('=1+1').startsWith("'"),
      );
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
