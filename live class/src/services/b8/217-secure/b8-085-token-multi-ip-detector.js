// B8-085: one bearer token used from two or more IP addresses within ten minutes (a copied or stolen token).
import { rpt, b8t, ipOf } from '../../../lib/b8.js';
export const WINDOW = 10 * 60000;
export default rpt({
  id: 'token-multi-ip-detector',
  code: 'B8-085',
  group: 'secure8',
  order: 1601,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/token-ips',
  alert: undefined,
  name: 'Token multi-IP detector: one login token seen from several addresses',
  summary:
    'Every authenticated request records the token id and the caller’s IP. When the same token is used from a second IP within 10 minutes, a flag is stored once per token with both addresses and the user, and an alert is raised. Behind a proxy set LC_TRUST_PROXY=1 so the forwarded address is used; without it all callers behind the proxy look identical and the feature cannot see a change.',
  cols: [
    { key: 'at', label: 'Flagged', fmt: 'time' },
    { key: 'user', label: 'User' },
    { key: 'ips', label: 'Addresses' },
  ],
  init(ctx) {
    const seen = new Map();
    const F = b8t(ctx)('token_flags');
    const track = (jti, userId, ip, ts = Date.now()) => {
      const m = seen.get(jti) || new Map();
      m.set(ip, ts);
      seen.set(jti, m);
      for (const [k, t] of m) if (ts - t > WINDOW) m.delete(k);
      if (seen.size > 20000) seen.delete(seen.keys().next().value);
      const ex = m.size >= 2 && F.find(f => f.jti === jti);
      if (ex && [...m.keys()].some(k => !ex.ips.includes(k))) {
        F.update(ex.id, { ips: [...new Set([...ex.ips, ...m.keys()])].slice(0, 20) });
        return false;
      }
      if (m.size >= 2 && !ex) {
        F.insert({ jti, userId, ips: [...m.keys()], ts });
        ctx.kit.alert({
          kind: 'secure.token_multi_ip',
          key: 'b8tok:' + jti,
          severity: 'high',
          text: `A login token of ${ctx.kit.userName(userId)} was used from ${m.size} addresses within 10 minutes.`,
          ttlMs: 3600000,
        });
        return true;
      }
      return false;
    };
    ctx.b8 = ctx.b8 || {};
    ctx.b8.tokenTrack = track;
    ctx.hooks.around.push(async (r, route, next) => {
      if (r.token?.jti && r.user) track(r.token.jti, r.user.id, ipOf(r));
      return next();
    });
  },
  run(ctx) {
    const rows = b8t(ctx)('token_flags')
      .all()
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 200)
      .map(f => ({ at: f.ts, user: ctx.kit.userName(f.userId), ips: f.ips.join(', ') }));
    return { rows, summary: `${rows.length} flagged token(s).` };
  },
});
