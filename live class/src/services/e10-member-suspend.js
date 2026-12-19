export default {
  id: 'member-suspend',
  order: 44,
  codes: { 'LC-081': ['B', 'Temporary participant suspension with auto-expiry'] },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/members/:uid/suspend', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { minutes: 'int:1..120', reason: 'str:3..200' });
      const m = ctx.seats.activeMember(r.session.id, r.params.uid);
      if (!m) throw new ctx.HttpError(404, 'member_not_found');
      if (['lead', 'admin'].includes(m.role)) throw new ctx.HttpError(403, 'cannot_suspend_lead_or_admin');
      ctx.seats.setState(m, 'suspended', {
        actor: r.user.id,
        reason: b.reason,
        patch: { suspendedUntil: Date.now() + b.minutes * 60000 },
      });
      ctx.rt.publish(r.session.id, 'member.suspended', {
        userId: m.userId,
        until: Date.now() + b.minutes * 60000,
      });
      ctx.log.audit(r, 'member.suspended', { minutes: b.minutes, reason: b.reason }, m.userId);
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/members/:uid/unsuspend', { need: 'staff' }, r => {
      const m = ctx.seats.activeMember(r.session.id, r.params.uid);
      if (!m || m.state !== 'suspended') throw new ctx.HttpError(404, 'not_suspended');
      ctx.seats.setState(m, 'active', { actor: r.user.id, type: 'unsuspended' });
      ctx.log.audit(r, 'member.unsuspended', {}, m.userId);
      return { ok: true };
    });
    const t = setInterval(() => {
      for (const m of ctx.db
        .t('memberships')
        .where(m => m.state === 'suspended' && m.suspendedUntil < Date.now()))
        ctx.seats.setState(m, 'active', { type: 'suspension_expired' });
    }, 5000);
    t.unref();
    ctx.timers.push(t);
  },
};
