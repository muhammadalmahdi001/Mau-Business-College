// B11-066: where outbound data really goes: each configured endpoint's name is resolved to addresses, private ranges are flagged, and the region comes from the operator's address-range table, not from the domain suffix (LC-564).
import dns from 'node:dns/promises';
import net from 'node:net';
import { multi, sget, act, kvGet, kvSet } from '../../../lib/b11.js';
const ip4 = s => s.split('.').reduce((a, o) => (a << 8n) + BigInt(o), 0n);
export function inCidr(ip, cidr) {
  const [base, bits = '32'] = cidr.split('/');
  if (net.isIPv4(ip) && net.isIPv4(base)) {
    const b = BigInt(bits);
    const mask = b === 0n ? 0n : ((1n << 32n) - 1n) ^ ((1n << (32n - b)) - 1n);
    return (ip4(ip) & mask) === (ip4(base) & mask);
  }
  return ip === base;
}
export const PRIVATE = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '100.64.0.0/10',
];
export const classify = (ip, table) => {
  if (PRIVATE.some(c => inCidr(ip, c))) return { region: 'private', private: true };
  const hit = (table || []).find(e => inCidr(ip, e.cidr));
  return { region: hit ? hit.region : 'unknown', private: false };
};
export default multi({
  id: 'endpoint-resolver',
  code: 'B11-066',
  group: 'secure11',
  order: 4166,
  who: ['admin', 'auditor'],
  st: 'B',
  limit:
    'The region of a public address comes from the table you maintain (address ranges of your providers); an address not in the table is “unknown”.',
  closes: {
    'LC-564': [
      'B',
      'Outbound endpoints are resolved to real addresses and placed in a region by an operator-maintained address-range table, with private and unknown addresses flagged; the table must be kept up to date',
    ],
  },
  name: 'Outbound endpoints resolved to addresses and regions',
  summary:
    'Takes the portal, mail, relay, webhook and time servers the system is configured to talk to, resolves each name to its addresses, and places every address in a region using the administrator’s table of address ranges. Private addresses and addresses not in the table are flagged for the cross-border review.',
  actions: [
    sget(
      'Resolve endpoints',
      '/api/v1/b11/privacy/endpoints',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'purpose', label: 'Purpose' },
          { key: 'host', label: 'Host' },
          { key: 'addresses', label: 'Addresses' },
          { key: 'regions', label: 'Regions' },
          { key: 'allowed', label: 'Allowed' },
        ],
      },
      { who: ['admin', 'auditor'] },
    ),
    act(
      'table',
      'Add an address range',
      'POST',
      '/api/v1/b11/privacy/region-table',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'cidr', label: 'Range (41.89.0.0/16)' },
          { name: 'region', label: 'Region (KE)' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const KEY = 'b11:regiontable';
    const hostOf = u => {
      try {
        u = String(u).replace(/^(stuns?|turns?):/i, '');
        return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'x://' + u).hostname;
      } catch {
        return null;
      }
    };
    const endpoints = () =>
      [
        ['Student portal', process.env.LC_PORTAL_URL],
        ['E-mail (SMTP)', process.env.LC_SMTP_HOST],
        ['Portal webhook', process.env.LC_PORTAL_WEBHOOK],
        ['Relay (TURN)', process.env.LC_TURN_PUBLIC_IP],
        ['Identity provider', process.env.LC_OIDC_ISSUER],
        ['Object storage', process.env.LC_S3_ENDPOINT],
      ].filter(([, v]) => v);
    ctx.route('POST', '/api/v1/b11/privacy/region-table', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { cidr: 'str:7..43', region: 'str:2..12' });
      if (!/^[0-9a-f.:]+(\/\d{1,3})?$/i.test(b.cidr)) throw new ctx.HttpError(400, 'bad_cidr');
      const t = kvGet(ctx, KEY, []);
      if (t.length >= 500) throw new ctx.HttpError(409, 'table_full');
      kvSet(ctx, KEY, [
        ...t.filter(x => x.cidr !== b.cidr),
        { cidr: b.cidr, region: b.region.toUpperCase() },
      ]);
      ctx.log.audit(r, 'privacy.region_table', b);
      return { result: { entries: kvGet(ctx, KEY, []).length } };
    });
    ctx.route(
      'GET',
      '/api/v1/b11/privacy/endpoints',
      { need: 'any', roles: ['admin', 'auditor'] },
      async r => {
        const allow = String(r.query.allow || 'KE,private')
          .split(',')
          .map(x => x.trim().toLowerCase());
        const table = kvGet(ctx, KEY, []);
        const rows = [];
        for (const [purpose, v] of endpoints()) {
          const host = hostOf(v);
          let addrs = [];
          if (host) {
            if (net.isIP(host)) addrs = [host];
            else {
              try {
                addrs = (await dns.lookup(host, { all: true })).map(x => x.address);
              } catch {
                addrs = [];
              }
            }
          }
          const cls = addrs.map(a => classify(a, table));
          const regions = [...new Set(cls.map(c => c.region))];
          rows.push({
            purpose,
            host,
            addresses: addrs.join(', ') || 'does not resolve',
            regions: regions.join(', ') || 'unknown',
            allowed: addrs.length > 0 && regions.every(g => allow.includes(g.toLowerCase())),
          });
        }
        return { result: { rows } };
      },
    );
  },
});
