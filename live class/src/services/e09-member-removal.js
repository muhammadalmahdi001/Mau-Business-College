export default {
  id: 'member-removal',
  order: 43,
  codes: {
    'LC-079': ['B', 'Trainer-controlled participant removal'],
    'LC-080': ['B', 'Removal and responsible actor recorded'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/members/:uid/remove', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:3..200', allowReentry: 'bool?' });
      const m = ctx.seats.memberAny(r.session.id, r.params.uid);
      if (!m || !['active', 'disconnected', 'suspended', 'waiting'].includes(m.state))
        throw new ctx.HttpError(404, 'member_not_found');
      if (['lead', 'admin'].includes(m.role) && r.access.relation !== 'admin')
        throw new ctx.HttpError(403, 'cannot_remove_lead_or_admin');
      if (m.userId === r.user.id) throw new ctx.HttpError(400, 'cannot_remove_self');
      ctx.seats.setState(m, 'removed', {
        actor: r.user.id,
        reason: b.reason,
        patch: { reentry: !!b.allowReentry },
      });
      ctx.rt.kickUser(m.userId, r.session.id);
      ctx.log.audit(r, 'member.removed', { reason: b.reason, reentry: !!b.allowReentry }, m.userId);
      ctx.rt.publish(r.session.id, 'roster.changed', { userId: m.userId, state: 'removed' });
      return { ok: true };
    });
  },
};
