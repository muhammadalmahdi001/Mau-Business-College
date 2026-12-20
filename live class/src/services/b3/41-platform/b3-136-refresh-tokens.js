// B3-136: refresh-token flow: login additionally returns a long-lived opaque refresh token; /auth/refresh swaps it for a new short access token plus a rotated refresh token, and reuse of an already-rotated token revokes the whole family.
import crypto from 'node:crypto';
export default {
  id: 'refresh-tokens',
  order: 200.2,
  group: 'platform',
  codes: {
    'B3-136': ['B', 'Refresh tokens: opaque, hashed at rest, rotating, reuse-detection revokes the family'],
  },
  closes: {
    'LC-368': [
      'B',
      'HMAC-signed short-lived bearer tokens, never in URLs; refresh-token rotation now available',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Refresh tokens',
    summary:
      'Access tokens stay short-lived. A refresh token lasts 7 days, is stored only as a SHA-256 hash, and is single-use: using it returns a new pair. Presenting an old one again means it was stolen or copied, so every token in that login family is revoked. Admins can revoke all tokens of a user.',
    actions: [
      {
        id: 'revoke',
        label: 'Revoke all tokens of a user',
        method: 'POST',
        path: '/api/v1/b3/refresh/revoke-user',
        fields: [{ name: 'userId', label: 'Person', ref: 'students' }],
        confirm: 'Sign this person out everywhere?',
        render: { type: 'kv' },
      },
      {
        id: 'stat',
        label: 'Stats',
        method: 'GET',
        path: '/api/v1/b3/refresh/stats',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_refresh');
    const h = t => crypto.createHash('sha256').update(t).digest('hex');
    const TTL = 7 * 86400000;
    const mint = (user, family) => {
      const tok = crypto.randomBytes(32).toString('base64url');
      T().insert({
        hash: h(tok),
        userId: user.id,
        family,
        exp: Date.now() + TTL,
        used: false,
        revoked: false,
      });
      return tok;
    };
    let reuse = 0;
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method === 'POST' && r.path === '/api/v1/auth/login' && out?.token && out.user) {
        const u = ctx.db.t('users').get(out.user.id);
        if (u) out.refreshToken = mint(u, crypto.randomUUID());
      }
      return out;
    });
    ctx.route('POST', '/api/v1/auth/refresh', { public: true }, r => {
      const b = ctx.validate(r.body, { refreshToken: 'str:20..200' });
      const row = T().find(x => x.hash === h(b.refreshToken));
      if (!row || row.revoked || row.exp < Date.now()) throw new ctx.HttpError(401, 'invalid_refresh_token');
      if (row.used) {
        for (const x of T().where(y => y.family === row.family)) T().update(x.id, { revoked: true });
        reuse++;
        ctx.kit.audit(
          'refresh.reuse_detected',
          { family: row.family },
          { actorId: row.userId, actorRole: 'system' },
        );
        ctx.kit.alert({
          kind: 'security.refresh_reuse',
          key: 'rr:' + row.family,
          severity: 'high',
          audience: ctx.kit.adminIds(),
          text: `A used refresh token for ${ctx.kit.userName(row.userId)} was presented again; all their tokens from that login were revoked.`,
        });
        throw new ctx.HttpError(401, 'refresh_token_reused');
      }
      const u = ctx.db.t('users').get(row.userId);
      if (!u?.active) throw new ctx.HttpError(401, 'identity_inactive');
      T().update(row.id, { used: true });
      return {
        token: ctx.auth.issue(u),
        refreshToken: mint(u, row.family),
        expiresInSec: ctx.cfg.tokenTtlSec,
      };
    });
    ctx.route('POST', '/api/v1/b3/refresh/revoke-user', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..64' });
      let n = 0;
      for (const x of T().where(y => y.userId === b.userId && !y.revoked)) {
        T().update(x.id, { revoked: true });
        n++;
      }
      ctx.kit.audit(
        'refresh.revoked_user',
        { n },
        { actorId: r.user.id, actorRole: 'admin', targetId: b.userId },
      );
      return { revoked: n };
    });
    ctx.route('GET', '/api/v1/b3/refresh/stats', { need: 'any', roles: ['admin'] }, () => ({
      active: T().count(x => !x.used && !x.revoked && x.exp > Date.now()),
      rotated: T().count(x => x.used),
      revoked: T().count(x => x.revoked),
      reuseDetectedSinceStart: reuse,
    }));
  },
};
