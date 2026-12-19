// B7-084: browsers report every blocked script, frame or connection; the reports are grouped by rule and blocked address so real problems stand out from noise.
import { svc, get, tbl, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'csp-report-collector',
  code: 'B7-084',
  group: 'sec7',
  order: 950,
  who: ['admin'],
  name: 'CSP report collector: browser-reported policy violations grouped by rule and blocked address',
  summary:
    'The page policy now names /api/v1/b7/csp-report as its report address. The endpoint accepts the classic csp-report format and the newer reports+json format, keeps at most 30 reports per address per minute, strips query strings from addresses, and counts by (rule, blocked address). The admin list shows count, first and last seen so a new, repeated violation is easy to spot.',
  actions: [
    get(
      'Violations',
      '/api/v1/b7/security/csp',
      tbl(
        'rows',
        'directive|Rule',
        'blocked|Blocked',
        'doc|On page',
        'count|Count',
        'lastSeen|Last seen|time',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('csp');
    const hits = new Map();
    const cur = ctx.secHeaders['content-security-policy'];
    if (cur && !cur.includes('report-uri'))
      ctx.secHeaders['content-security-policy'] = cur + '; report-uri /api/v1/b7/csp-report';
    const strip = u => {
      try {
        const x = new URL(u);
        return x.origin + x.pathname;
      } catch {
        return (
          String(u || '')
            .split('?')[0]
            .slice(0, 120) || 'inline'
        );
      }
    };
    ctx.route(
      'POST',
      '/api/v1/b7/csp-report',
      { public: true, raw: true, status: 204, maxBytes: 20000 },
      r => {
        const k = r.ip,
          now = Date.now();
        const h = (hits.get(k) || []).filter(t => now - t < 60000);
        if (h.length >= 30) return null;
        h.push(now);
        hits.set(k, h);
        let j;
        try {
          j = JSON.parse((r.raw || Buffer.alloc(0)).toString('utf8'));
        } catch {
          return null;
        }
        const list = Array.isArray(j) ? j.map(x => x.body) : [j['csp-report'] || j];
        for (const c of list.filter(Boolean)) {
          const directive = String(
              c['effective-directive'] || c.effectiveDirective || c['violated-directive'] || 'unknown',
            )
              .split(' ')[0]
              .slice(0, 40),
            blocked = strip(c['blocked-uri'] || c.blockedURL || 'inline'),
            doc = strip(c['document-uri'] || c.documentURL || '');
          const ex = T.find(x => x.directive === directive && x.blocked === blocked && x.doc === doc);
          if (ex) T.update(ex.id, { count: ex.count + 1, lastSeen: now });
          else if (T.all().length < 500)
            T.insert({ directive, blocked, doc, count: 1, firstSeen: now, lastSeen: now });
        }
        return null;
      },
    );
    ctx.route('GET', '/api/v1/b7/security/csp', { need: 'admin' }, () => ({
      rows: T.all()
        .sort((a, b) => b.lastSeen - a.lastSeen)
        .slice(0, 200),
    }));
  },
});
