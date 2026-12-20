import crypto from 'node:crypto';
import { b64u } from '../core/util.js';
export default {
  id: 'identity-auth',
  order: 6,
  codes: {
    'LC-057': ['P', 'Authenticate via configured identity adapter', 'Simulated portal adapter only'],
    'LC-368': ['P', 'HMAC-signed short-lived bearer tokens, never in URLs', 'No refresh-token flow yet'],
    'LC-012': ['P', 'Portal authentication through adapter', 'Adapter is simulated'],
    'LC-531': [
      'P',
      'No assumption of a specific auth provider (adapter boundary)',
      'SSO flow itself not built',
    ],
    'LC-063': ['B', 'Identity comes only from verified token; client cannot supply user id'],
  },
  init(ctx) {
    let secret = ctx.cfg.secrets.tokenSecret;
    const sign = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
    const revoked = new Set();
    ctx.auth = {
      // B12-017: swap the signing secret while running; tokens signed with the old one stay valid for graceMs
      setSecret(next, graceMs) {
        ctx.cfg.secrets.previous = { tokenSecret: secret, until: Date.now() + graceMs };
        secret = next;
        ctx.cfg.secrets.tokenSecret = next;
        return ctx.cfg.secrets.previous;
      },
      issue(user) {
        const body = b64u(
          JSON.stringify({
            sub: user.id,
            role: user.role,
            iat: Date.now(),
            exp: Date.now() + ctx.cfg.tokenTtlSec * 1000,
            jti: crypto.randomUUID(),
          }),
        );
        return body + '.' + sign(body);
      },
      verify(tok) {
        const [b, s] = String(tok || '').split('.');
        if (!b || !s) return null;
        const c = Buffer.from(s);
        const okSig = [secret, ctx.cfg.secrets.previous?.tokenSecret].filter(Boolean).some(sec => {
          const a = Buffer.from(crypto.createHmac('sha256', sec).update(b).digest('base64url'));
          return a.length === c.length && crypto.timingSafeEqual(a, c);
        });
        if (!okSig) return null;
        const p = JSON.parse(Buffer.from(b, 'base64url').toString());
        return p.exp > Date.now() && !revoked.has(p.jti) ? p : null;
      },
      revoke: jti => revoked.add(jti),
      authenticate(r) {
        const h = r.headers.authorization || '';
        const p = ctx.auth.verify(h.startsWith('Bearer ') ? h.slice(7) : '');
        if (!p) {
          ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path });
          throw new ctx.HttpError(401, 'unauthenticated');
        }
        const u = ctx.db.t('users').get(p.sub);
        if (!u || !u.active) throw new ctx.HttpError(401, 'identity_inactive');
        r.token = p;
        return u;
      },
    };
    ctx.route('POST', '/api/v1/auth/login', { public: true }, async r => {
      const b = ctx.validate(r.body, { externalId: 'str:1..64', password: 'str:1..128', code: 'str:6..6?' });
      const p = await ctx.portal.authenticate(b.externalId, b.password);
      if (!p) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path, externalId: b.externalId });
        throw new ctx.HttpError(401, 'invalid_credentials');
      }
      const user = ctx.identity.resolve(p);
      ctx.mfa?.gate(user, b.code);
      ctx.audit.append({
        type: 'auth.login',
        actorId: user.id,
        actorRole: user.role,
        correlationId: r.correlationId,
        payload: {},
      });
      return {
        token: ctx.auth.issue(user),
        user: ctx.identity.publicView(user),
        expiresInSec: ctx.cfg.tokenTtlSec,
        mfaEnrollmentRequired: ctx.mfa?.enrollmentRequired(user) || false,
      };
    });
    ctx.route('GET', '/api/v1/auth/me', r => ({ user: ctx.identity.publicView(r.user) }));
    ctx.route('POST', '/api/v1/auth/logout', r => {
      ctx.auth.revoke(r.token.jti);
      return { ok: true };
    });
  },
};
