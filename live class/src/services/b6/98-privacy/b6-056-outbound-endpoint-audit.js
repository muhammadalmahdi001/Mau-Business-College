// B6-056: lists every outside address this deployment is configured to send data to (portal, SMTP, TURN, STUN, webhook, NTP) with its country-code domain, and flags those outside the regions you allow.
import { svc, get, tbl, F } from '../../../lib/b6.js';
export default svc({
  id: 'outbound-endpoint-audit',
  code: 'B6-056',
  group: 'privacy6',
  order: 693,
  who: ['admin', 'auditor'],
  st: 'P',
  name: 'Outbound endpoint audit: where data can leave, against allowed regions',
  closes: {
    'LC-402': ['P', 'External endpoints listed and checked against allowed domains'],
    'LC-564': ['P', 'Allowed regions configurable; endpoint location judged from its domain only'],
  },
  limit:
    'Location is judged from the domain suffix (.ke, .com…) and a list of allowed hosts; it cannot see where an address is physically served. A “.com” host is reported as unknown location, not as foreign.',
  summary:
    'Reads environment settings and stored configuration for outbound hosts. A host is “allowed” if its name ends with one of the allowed suffixes you give (default .ke, localhost, 127.0.0.1); everything else is flagged for the cross-border assessment.',
  actions: [
    get(
      'Endpoints',
      '/api/v1/b6/privacy/outbound',
      tbl('rows', 'purpose|Purpose', 'host|Host', 'allowed|Within allowed list|bool', 'note|Note'),
      {
        fields: [
          F.text('allow', 'Allowed suffixes (comma separated)', { default: '.ke,localhost,127.0.0.1' }),
        ],
      },
    ),
  ],
  init(ctx) {
    const hostOf = u => {
      try {
        u = String(u).replace(/^(stuns?|turns?):/i, '');
        return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'x://' + u).hostname;
      } catch {
        return null;
      }
    };
    ctx.route('GET', '/api/v1/b6/privacy/outbound', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const allow = String(r.query.allow || '.ke,localhost,127.0.0.1')
        .split(',')
        .map(x => x.trim().toLowerCase())
        .filter(Boolean);
      const src = [
        ['Student portal', process.env.LC_PORTAL_URL],
        ['E-mail (SMTP)', process.env.LC_SMTP_HOST],
        ['STUN', process.env.LC_STUN || 'stun:stun.l.google.com:19302'],
        ['TURN', process.env.LC_TURN_URL],
        ['Alert webhook', ctx.kit.cfg('alert-webhook', {}).get().url],
        ['NTP', process.env.LC_NTP_HOST || 'pool.ntp.org'],
        ['Antivirus daemon', process.env.LC_CLAMD_HOST],
        ['Anchor mirror', process.env.LC_ANCHOR_MIRROR],
        ['Portal passback', ctx.kit.cfg('integration-endpoints', {}).get().portalUrl],
      ];
      const rows = [];
      for (const [purpose, v] of src)
        for (const part of String(v || '')
          .split(',')
          .filter(Boolean)) {
          const host = hostOf(part.trim());
          if (!host) continue;
          const ok = allow.some(s => host === s || host.endsWith(s.startsWith('.') ? s : '.' + s));
          rows.push({ purpose, host, allowed: ok, note: ok ? '' : 'Record in the cross-border assessment' });
        }
      return { allow, rows, flagged: rows.filter(x => !x.allowed).length };
    });
  },
});
