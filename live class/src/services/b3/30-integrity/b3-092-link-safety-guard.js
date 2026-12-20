// B3-092: checks links shared in chat for classic danger signs (raw IP hosts, punycode lookalikes, URL shorteners, credentials in the URL, plain http, lookalike of an allow-listed domain) and alerts staff; also exposes an on-demand URL checker.
import { autoUi } from '../../../core/kit.js';
const withCheck = u => {
  u.who = ['trainer', 'admin', 'student'];
  u.actions.forEach(a => {
    a.who = a.who || ['trainer', 'admin'];
  });
  u.actions.push({
    id: 'check',
    label: 'Check a link before you click',
    method: 'GET',
    path: '/api/v1/b3/links/check',
    fields: [{ name: 'url', label: 'Link' }],
    who: ['trainer', 'admin', 'student'],
    render: { type: 'kv' },
  });
  return u;
};
const DEF = {
  everySec: 60,
  allowDomains: 'egerton.ac.ke,measur.ac.ke,zoom.us,google.com,youtube.com,github.com',
  alertOnShorteners: true,
};
const SHORT = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'is.gd',
  'ow.ly',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'tiny.cc',
]);
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
export const assess = (raw, allow = []) => {
  const reasons = [];
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'http://' + raw);
  } catch {
    return { url: raw, ok: false, reasons: ['not a valid URL'] };
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!['http:', 'https:'].includes(u.protocol)) reasons.push(`unusual scheme ${u.protocol}`);
  if (u.protocol === 'http:') reasons.push('not encrypted (http)');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[/.test(u.hostname))
    reasons.push('raw IP address instead of a name');
  if (host.split('.').some(p => p.startsWith('xn--')))
    reasons.push('punycode (possible lookalike characters)');
  if (u.username || u.password) reasons.push('credentials in the URL');
  if (SHORT.has(host)) reasons.push('link shortener hides the destination');
  const base = host.split('.').slice(-2).join('.');
  const onList = allow.some(a => host === a || host.endsWith('.' + a));
  if (!onList)
    for (const a of allow) {
      const ab = a.split('.')[0],
        hb = base.split('.')[0];
      if (hb !== ab && ab.length > 4 && lev(hb, ab) <= 1) {
        reasons.push(`looks like ${a} but is not`);
        break;
      }
    }
  if (host.split('.').length > 5) reasons.push('unusually many subdomains');
  return { url: raw, host, allowListed: onList, ok: reasons.length === 0, reasons };
};
const URLRE = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
export default {
  id: 'link-safety-guard',
  order: 160.1,
  group: 'integrity',
  codes: {
    'B3-092': [
      'P',
      'Link safety guard: heuristic checks on links posted in chat, staff alert and on-demand URL checker',
      'heuristics only: no reputation feed, cannot know a clean-looking site is malicious',
    ],
  },
  ui: withCheck(
    autoUi('link-safety-guard', {
      title: 'Link safety',
      summary:
        'Rule-based screen of links in chat: raw IPs, punycode, shorteners, credentials in URL, plain http, one-letter lookalikes of allow-listed domains. No external reputation service is consulted (none is reachable), so "no warning" does not mean "safe".',
      def: DEF,
      labels: {
        everySec: 'Scan every (s)',
        allowDomains: 'Trusted domains (comma list)',
        alertOnShorteners: 'Alert on shorteners',
      },
      rows: 'recent',
      cols: [
        { key: 'url', label: 'Link' },
        { key: 'reasons', label: 'Why flagged' },
        { key: 'who', label: 'Posted by' },
        { key: 'ts', label: 'When', fmt: 'time' },
      ],
    }),
  ),
  init(ctx) {
    let cursor = Date.now() - 600000;
    const found = [];
    const cfg = ctx.kit.cfg('link-safety-guard', DEF);
    const allow = c =>
      String(c.allowDomains)
        .split(',')
        .map(x => x.trim().toLowerCase())
        .filter(Boolean);
    const scan = c => {
      let n = 0;
      const from = cursor;
      cursor = Date.now();
      const al = allow(c);
      for (const m of ctx.db
        .t('chat')
        .where(x => x.ts > from && !x.deleted && x.text && x.kind !== 'private'))
        for (const raw of m.text.match(URLRE) || []) {
          const a = assess(raw.replace(/[.,;:!?]+$/, ''), al);
          const reasons = c.alertOnShorteners
            ? a.reasons
            : a.reasons.filter(x => !x.startsWith('link shortener'));
          if (!reasons.length) continue;
          found.unshift({
            url: a.url.slice(0, 120),
            reasons: reasons.join('; '),
            who: m.name,
            sessionId: m.sessionId,
            ts: m.ts,
          });
          found.length = Math.min(found.length, 200);
          const s = ctx.db.t('sessions').get(m.sessionId);
          ctx.kit.alert({
            kind: 'integrity.link',
            key: 'link:' + m.id + ':' + raw.slice(0, 40),
            severity: 'warn',
            sessionId: m.sessionId,
            audience: s ? ctx.kit.staffIdsOf(s) : [],
            ttlMs: 3600000,
            text: `Suspicious link from ${m.name}: ${a.url.slice(0, 80)} (${reasons.join('; ')})`,
          });
          n++;
        }
      return { flagged: n };
    };
    ctx.kit.auto('link-safety-guard', DEF, {
      ranges: { everySec: '15..3600' },
      title: 'Link safety guard',
      every: [60000, scan],
      extra: r => ({
        recent: found
          .filter(f => r.user.role === 'admin' || ctx.kit.relationOf(r.user, f.sessionId))
          .slice(0, 50),
      }),
    });
    ctx.b3.links = { assess };
    ctx.route('GET', '/api/v1/b3/links/check', { need: 'any' }, r => {
      const b = ctx.validate(r.query, { url: 'str:3..500' });
      return assess(b.url, allow(cfg.get()));
    });
  },
};
