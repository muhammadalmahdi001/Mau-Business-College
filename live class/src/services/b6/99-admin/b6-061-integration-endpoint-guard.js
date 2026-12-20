// B6-061: endpoints you configure for the portal, e-mail or webhooks are checked before use: https only, no private or loopback addresses unless allowed, reachable within a timeout.
import net from 'node:net';
import dns from 'node:dns/promises';
import { svc, act, get, kv, F, tbl } from '../../../lib/b6.js';
export const isPrivate = ip => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const x = ip.toLowerCase();
  return (
    x === '::1' ||
    x === '::' ||
    x.startsWith('fc') ||
    x.startsWith('fd') ||
    x.startsWith('fe80') ||
    (x.startsWith('::ffff:') && isPrivate(x.slice(7)))
  );
};
export const checkEndpoint = async (url, allowPrivate) => {
  const f = [];
  let u;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, findings: ['not_a_valid_url'] };
  }
  if (u.protocol !== 'https:' && !(allowPrivate && u.protocol === 'http:')) f.push('https_required');
  if (u.username || u.password) f.push('credentials_in_url');
  let addrs = [];
  try {
    addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true });
  } catch {
    f.push('host_does_not_resolve');
  }
  if (!allowPrivate && addrs.some(a => isPrivate(a.address))) f.push('resolves_to_private_address');
  return { ok: !f.length, findings: f, addresses: addrs.map(a => a.address) };
};
export default svc({
  id: 'integration-endpoint-guard',
  code: 'B6-061',
  group: 'admin6',
  order: 701,
  who: ['admin'],
  name: 'Integration endpoint guard: https, private-address and reachability checks before saving',
  closes: {
    'LC-497': [
      'B',
      'Integration endpoints validated and probed before they are saved; requests to private addresses blocked',
    ],
  },
  summary:
    'Saving an endpoint (portal, passback, webhook) runs: valid URL, https only, no credentials in the URL, host resolves, and not a private, loopback or link-local address (protection against server-side request forgery) unless “allow private” is set for an on-campus portal. A probe measures response time.',
  actions: [
    act('save', 'Save and check endpoint', 'PUT', '/api/v1/b6/admin/endpoints', kv(), {
      fields: [
        F.sel('name', 'Endpoint', ['portalUrl', 'passbackUrl', 'rosterUrl'], 'portalUrl', {
          optional: false,
        }),
        F.text('url', 'URL', { optional: false }),
        F.bool('allowPrivate', false),
      ],
    }),
    get(
      'Saved endpoints',
      '/api/v1/b6/admin/endpoints',
      tbl('rows', 'name|Endpoint', 'url|URL', 'ok|Passed|bool', 'findings|Findings', 'ms|Probe (ms)'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('integration-endpoints', {
      portalUrl: '',
      passbackUrl: '',
      rosterUrl: '',
      checks: {},
    });
    ctx.route('PUT', '/api/v1/b6/admin/endpoints', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, {
        name: 'enum:portalUrl|passbackUrl|rosterUrl',
        url: 'str:8..300',
        allowPrivate: 'bool?',
      });
      const c = await checkEndpoint(b.url, !!b.allowPrivate);
      let ms = null;
      if (c.ok) {
        const t = Date.now();
        try {
          await fetch(b.url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
          ms = Date.now() - t;
        } catch {
          c.ok = false;
          c.findings.push('probe_failed');
        }
      }
      if (!c.ok) throw new ctx.HttpError(422, 'endpoint_rejected', { findings: c.findings });
      const cur = cfg.get();
      cfg.set({
        [b.name]: b.url,
        checks: { ...cur.checks, [b.name]: { ok: true, at: Date.now(), ms, findings: [] } },
      });
      ctx.log.audit(r, 'b6.endpoint.saved', { name: b.name, host: new URL(b.url).hostname, ms });
      return { saved: true, ms, addresses: c.addresses };
    });
    ctx.route('GET', '/api/v1/b6/admin/endpoints', { need: 'admin' }, () => {
      const c = cfg.get();
      return {
        rows: ['portalUrl', 'passbackUrl', 'rosterUrl'].map(n => ({
          name: n,
          url: c[n] || '—',
          ok: c.checks?.[n]?.ok ?? null,
          findings: (c.checks?.[n]?.findings || []).join(', '),
          ms: c.checks?.[n]?.ms ?? null,
        })),
      };
    });
  },
});
