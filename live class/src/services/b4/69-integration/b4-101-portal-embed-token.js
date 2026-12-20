// B4-101: lets the college portal's SERVER mint a short sign-in token for one of its signed-in users, so the live class can be embedded without a second login.
import { svc } from '../../../lib/b4.js';
import crypto from 'node:crypto';
export default svc({
  id: 'portal-embed-token',
  code: 'B4-101',
  group: 'integration2',
  order: 352,
  who: ['admin'],
  st: 'P',
  limit:
    'tested only against the local demo portal; privileged roles (admin, auditor) are refused and must sign in directly so their MFA is never bypassed',
  name: 'Portal embed token: server-to-server sign-in for embedded live classes',
  summary:
    'The portal backend calls POST /api/v1/b4/embed/token with the integration key (X-Integration-Key) and the user’s portal id. If the portal knows the user, is active and is not an admin/auditor, a normal session token is returned for the portal page to hand to the embedded frame. Every issue is written to the ledger. Admins can read the endpoint contract below.',
  actions: [
    {
      id: 'contract',
      label: 'Endpoint contract',
      method: 'GET',
      path: '/api/v1/b4/embed/token/contract',
      fields: [],
      auto: true,
      render: { type: 'kv', path: '' },
    },
  ],
  init(ctx) {
    const keyOK = r => {
      const k = String(r.headers['x-integration-key'] || ''),
        key = String(ctx.integrationKey || '');
      return (
        k.length === key.length && key.length > 0 && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key))
      );
    };
    ctx.route('POST', '/api/v1/b4/embed/token', { public: true }, r => {
      if (!keyOK(r)) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path });
        throw new ctx.HttpError(401, 'integration_key_invalid');
      }
      const b = ctx.validate(r.body, { externalId: 'str:1..64' });
      let u = null;
      try {
        u = ctx.identity.ensure(b.externalId);
      } catch {
        u = null;
      }
      if (!u || !u.active) throw new ctx.HttpError(404, 'portal_user_unknown_or_inactive');
      if (['admin', 'auditor'].includes(u.role)) throw new ctx.HttpError(403, 'role_requires_direct_login');
      ctx.kit.audit(
        'b4.embed_token.issued',
        { externalId: u.externalId, role: u.role },
        { actorId: 'portal', actorRole: 'integration', targetId: u.id },
      );
      return {
        token: ctx.auth.issue(u),
        expiresInSec: ctx.cfg.tokenTtlSec,
        user: ctx.identity.publicView(u),
      };
    });
    ctx.route('GET', '/api/v1/b4/embed/token/contract', { need: 'admin' }, () => ({
      method: 'POST',
      path: '/api/v1/b4/embed/token',
      header: 'X-Integration-Key',
      body: '{ "externalId": "ST001" }',
      returns: '{ token, expiresInSec, user }',
      refused: 'admin and auditor roles (403 role_requires_direct_login)',
      note: 'Call from the portal server only; never expose the integration key to the browser.',
    }));
  },
});
