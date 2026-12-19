// B7-088: behind a reverse proxy every request looks like it comes from the proxy; this reads the real client address from X-Forwarded-For, but only from proxies the college trusts.
import { svc, get, kv } from '../../../lib/b7.js';
const ip4 = s => {
  const m = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s || '');
  return m ? ((+m[1] << 24) | (+m[2] << 16) | (+m[3] << 8) | +m[4]) >>> 0 : null;
};
export const inCidr = (ip, cidr) => {
  const [base, bits = '32'] = String(cidr).trim().split('/');
  const a = ip4(ip),
    b = ip4(base);
  if (a === null || b === null) return String(ip).replace('::ffff:', '') === base;
  const m = +bits === 0 ? 0 : (~0 << (32 - +bits)) >>> 0;
  return (a & m) >>> 0 === (b & m) >>> 0;
};
export const resolveIp = (peer, xff, trusted) => {
  if (!xff || !trusted.some(c => inCidr(peer, c))) return peer;
  const hops = String(xff)
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i--) if (!trusted.some(c => inCidr(hops[i], c))) return hops[i];
  return hops[0] || peer;
};
export default svc({
  id: 'trusted-proxy-resolver',
  code: 'B7-088',
  group: 'sec7',
  order: 954,
  who: ['admin'],
  name: 'Trusted-proxy resolver: real client address from X-Forwarded-For, accepted only from listed proxies',
  summary:
    'LC_TRUSTED_PROXIES lists proxy addresses or ranges (for example 127.0.0.1,10.0.0.0/8). A request from a listed proxy has its address replaced by the right-most X-Forwarded-For hop that is not itself a trusted proxy; requests from anyone else keep their real peer address, so the header cannot be forged to dodge limits. With the variable empty nothing changes.',
  actions: [get('Resolver status', '/api/v1/b7/security/trusted-proxies', kv(), { auto: true })],
  init(ctx) {
    const list = () =>
      String(process.env.LC_TRUSTED_PROXIES || '')
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
    const st = { rewritten: 0 };
    ctx.hooks.before.unshift(async r => {
      const t = list();
      if (!t.length) return;
      const ip = resolveIp(r.ip, r.headers['x-forwarded-for'], t);
      if (ip !== r.ip) {
        r.peerIp = r.ip;
        r.ip = ip;
        st.rewritten++;
      }
    });
    ctx.route('GET', '/api/v1/b7/security/trusted-proxies', { need: 'admin' }, r => ({
      trusted: list(),
      rewritten: st.rewritten,
      yourAddressAsSeen: r.ip,
      peer: r.peerIp || r.ip,
    }));
  },
});
