// B7-087: an administrator’s or auditor’s sign-in is tied to the browser it started in; the same token from a different browser is refused.
import crypto from 'node:crypto';
import { svc, get, kv, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'token-binding-privileged',
  code: 'B7-087',
  group: 'sec7',
  order: 953,
  who: ['admin'],
  name: 'Token binding for privileged roles: a stolen admin or auditor token fails from another browser',
  summary:
    'At the first request of each privileged sign-in the browser’s User-Agent and Accept-Language are hashed and stored against the token id. Later requests with a different hash get 401 token_binding_mismatch and an alert. Applies to admin and auditor roles only (changeable); mobile network changes do not matter because the address is not part of the binding.',
  actions: [get('Binding status', '/api/v1/b7/security/token-binding', kv(), { auto: true })],
  init(ctx) {
    const B = new Map();
    const cfg = ctx.kit.cfg('token-binding', { roles: ['admin', 'auditor'], enabled: true });
    const stat = { bound: 0, refused: 0 };
    const sig = r =>
      crypto
        .createHash('sha256')
        .update(String(r.headers['user-agent'] || '') + '|' + String(r.headers['accept-language'] || ''))
        .digest('hex')
        .slice(0, 24);
    ctx.hooks.around.push(async (r, rt, next) => {
      const c = cfg.get();
      if (!c.enabled || !r.user || !r.token?.jti || !c.roles.includes(r.user.role)) return next();
      const s = sig(r);
      const have = B.get(r.token.jti);
      if (!have) {
        B.set(r.token.jti, s);
        stat.bound++;
        if (B.size > 5000) B.delete(B.keys().next().value);
      } else if (have !== s) {
        stat.refused++;
        ctx.kit.alert({
          kind: 'security.token_binding',
          severity: 'critical',
          key: 'bind:' + r.user.id,
          text: `A ${r.user.role} token for ${r.user.name} was used from a different browser and was refused.`,
          audience: 'admins',
          ttlMs: 3600000,
        });
        ctx.audit.append({
          type: 'b7.token_binding.refused',
          actorId: r.user.id,
          actorRole: r.user.role,
          payload: { ip: r.ip },
        });
        throw new ctx.HttpError(401, 'token_binding_mismatch');
      }
      return next();
    });
    ctx.route('GET', '/api/v1/b7/security/token-binding', { need: 'admin' }, () => ({
      config: cfg.get(),
      ...stat,
      tracked: B.size,
    }));
  },
});
