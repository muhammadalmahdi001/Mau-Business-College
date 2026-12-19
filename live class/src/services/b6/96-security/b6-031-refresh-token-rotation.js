// B6-031: long-lived refresh tokens that rotate on every use; presenting an old one again is treated as theft and revokes the whole family.
import crypto from 'node:crypto';
import { svc, act, kv, F, sha } from '../../../lib/b6.js';
export default svc({
  id: 'refresh-token-rotation',
  code: 'B6-031',
  group: 'security6',
  order: 650,
  who: ['any'],
  name: 'Refresh tokens with rotation and reuse detection',
  closes: { 'LC-368': ['B', 'Access tokens can be renewed with rotating, hashed, revocable refresh tokens'] },
  summary:
    'A signed-in person can create a refresh token (valid 7 days, stored only as a hash). Exchanging it returns a new access token and a new refresh token; the old one stops working. If an old token is presented again, every token of that family is revoked and the account owner is notified.',
  actions: [
    act('issue', 'Create a refresh token', 'POST', '/api/v1/b6/auth/refresh/issue', kv(), { fields: [] }),
  ],
  init(ctx) {
    const T = () => ctx.db.t('b6_refresh');
    const TTL = 7 * 864e5;
    const mint = (userId, family) => {
      const secret = crypto.randomBytes(32).toString('base64url');
      const row = T().insert({
        userId,
        family,
        hash: sha(secret),
        exp: Date.now() + TTL,
        used: false,
        revoked: false,
      });
      return row.id + '.' + secret;
    };
    ctx.route('POST', '/api/v1/b6/auth/refresh/issue', { need: 'any' }, r => ({
      refreshToken: mint(r.user.id, crypto.randomUUID()),
      expiresInDays: 7,
    }));
    ctx.route('POST', '/api/v1/b6/auth/refresh', { public: true }, r => {
      const b = ctx.validate(r.body, { refreshToken: 'str:20..200' });
      const [id, secret] = b.refreshToken.split('.');
      const row = id && secret ? T().get(id) : null;
      if (!row || sha(secret) !== row.hash) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: 'refresh' });
        throw new ctx.HttpError(401, 'refresh_invalid');
      }
      if (row.used || row.revoked) {
        for (const x of T().where(y => y.family === row.family)) T().update(x.id, { revoked: true });
        ctx.audit.append({
          type: 'b6.refresh.reuse_detected',
          actorId: row.userId,
          actorRole: 'system',
          payload: { family: row.family },
        });
        ctx.notify([row.userId], {
          type: 'security.refresh_reuse',
          title: 'Sign-in tokens revoked',
          body: 'An old refresh token was used again, so all of your refresh tokens were revoked. Sign in again.',
          dedupeKey: 'b6ref:' + row.family,
        });
        throw new ctx.HttpError(401, 'refresh_reuse_detected');
      }
      if (row.exp < Date.now()) throw new ctx.HttpError(401, 'refresh_expired');
      const u = ctx.db.t('users').get(row.userId);
      if (!u || !u.active) throw new ctx.HttpError(401, 'identity_inactive');
      T().update(row.id, { used: true });
      return {
        token: ctx.auth.issue(u),
        refreshToken: mint(u.id, row.family),
        expiresInSec: ctx.cfg.tokenTtlSec,
      };
    });
  },
});
