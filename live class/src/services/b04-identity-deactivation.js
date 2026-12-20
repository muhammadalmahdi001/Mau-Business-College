export default {
  id: 'identity-deactivation',
  order: 6.5,
  codes: {
    'LC-523': ['B', 'Identity deactivation with immediate permission revocation'],
    'LC-078': ['B', 'Immediate admin revocation of session access'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/identity/:uid/deactivate', { need: 'admin' }, r => {
      const u = ctx.db.t('users').get(r.params.uid);
      if (!u) throw new ctx.HttpError(404, 'user_not_found');
      ctx.db.t('users').update(u.id, { active: false });
      for (const m of ctx.db
        .t('memberships')
        .where(
          m => m.userId === u.id && ['active', 'disconnected', 'suspended', 'waiting'].includes(m.state),
        )) {
        ctx.seats.setState(m, 'removed', { actor: r.user.id, reason: 'identity_deactivated' });
      }
      ctx.rt.kickUser(u.id);
      ctx.log.audit(r, 'identity.deactivated', { reason: r.body.reason || null }, u.id);
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/revoke/:uid', { need: 'admin' }, r => {
      const ms = ctx.db
        .t('memberships')
        .where(m => m.sessionId === r.session.id && m.userId === r.params.uid && m.state !== 'removed');
      ms.forEach(m => ctx.seats.setState(m, 'removed', { actor: r.user.id, reason: 'admin_revoked' }));
      ctx.rt.kickUser(r.params.uid, r.session.id);
      ctx.log.audit(r, 'access.revoked', { reason: r.body.reason || null }, r.params.uid);
      return { revoked: ms.length };
    });
  },
};
