import crypto from 'node:crypto';
import { b64u } from '../core/util.js';
export default {
  id: 'invites',
  order: 45,
  codes: {
    'LC-064': ['B', 'Time-limited single-use invitation tokens bound to a user'],
    'LC-065': ['B', 'Invitation tokens validated server-side (HMAC)'],
    'LC-066': ['B', 'Invitation tokens expire'],
    'LC-088': ['B', 'Observers via invite still consume a seat'],
    'LC-004': [
      'P',
      'Roles: lead, co, assessor, student, observer, guest, admin',
      'Role set is fixed in code, not admin-configurable',
    ],
  },
  init(ctx) {
    const sec = ctx.cfg.secrets.inviteSecret;
    const sig = s => crypto.createHmac('sha256', sec).update(s).digest('base64url');
    ctx.route('POST', '/api/v1/sessions/:sid/invites', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, {
        role: 'enum:observer|guest',
        userId: 'str:1..64',
        ttlMin: 'int:1..1440?',
      });
      if (!ctx.db.t('users').get(b.userId)) throw new ctx.HttpError(404, 'user_not_found');
      const inv = ctx.db.t('invites').insert({
        sessionId: r.session.id,
        userId: b.userId,
        role: b.role,
        exp: Date.now() + (b.ttlMin || 60) * 60000,
        usedAt: null,
        createdBy: r.user.id,
      });
      const body = b64u(JSON.stringify({ i: inv.id, s: r.session.id, e: inv.exp }));
      ctx.log.audit(r, 'invite.created', { role: b.role, exp: inv.exp }, b.userId);
      return { token: body + '.' + sig(body), expiresAt: inv.exp };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/invites/redeem', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { token: 'str:10..600' });
      const [body, s] = b.token.split('.');
      if (!body || !s || sig(body) !== s) throw new ctx.HttpError(400, 'invite_invalid');
      const p = JSON.parse(Buffer.from(body, 'base64url').toString());
      const inv = ctx.db.t('invites').get(p.i);
      if (!inv || inv.sessionId !== r.session.id || inv.userId !== r.user.id)
        throw new ctx.HttpError(403, 'invite_not_for_you');
      if (inv.usedAt) throw new ctx.HttpError(409, 'invite_already_used');
      if (inv.exp < Date.now()) throw new ctx.HttpError(410, 'invite_expired');
      ctx.db.t('invites').update(inv.id, { usedAt: Date.now() });
      ctx.log.audit(r, 'invite.redeemed', { role: inv.role }, inv.id);
      return { role: inv.role, next: 'join' };
    });
  },
};
