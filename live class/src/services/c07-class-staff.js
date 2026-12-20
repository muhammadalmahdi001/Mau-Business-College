export default {
  id: 'class-staff',
  order: 23,
  codes: {
    'LC-025': ['B', 'Authorised co-trainers and assessors assigned (portal assignment verified)'],
    'LC-467': [
      'B',
      'Trainers cannot change their own privileged permissions (lead-only/admin-only assignment)',
    ],
  },
  init(ctx) {
    ctx.route('PUT', '/api/v1/classes/:cid/staff', { need: 'trainer' }, r => {
      const c = ctx.classOf(r, r.params.cid, 'lead');
      const b = ctx.validate(r.body, { coIds: 'arr:..5?', assessorIds: 'arr:..5?' });
      for (const id of [...(b.coIds || []), ...(b.assessorIds || [])]) {
        const u = ctx.db.t('users').get(id);
        if (!u || u.role !== 'trainer') throw new ctx.HttpError(400, 'staff_must_be_trainers', { id });
        if (id === c.leadId) throw new ctx.HttpError(400, 'lead_cannot_be_listed_as_cohelper');
        if (r.user.role !== 'admin' && !ctx.portal.trainerAssigned(u.externalId, c.cohortId))
          throw new ctx.HttpError(403, 'not_assigned_to_cohort', { id });
      }
      const patch = {
        ...(b.coIds && { coIds: b.coIds }),
        ...(b.assessorIds && { assessorIds: b.assessorIds }),
      };
      ctx.db.t('classes').update(c.id, patch);
      ctx.audit.append({
        type: 'class.staff.changed',
        actorId: r.user.id,
        actorRole: r.user.role,
        targetId: c.id,
        correlationId: r.correlationId,
        payload: patch,
      });
      return { class: ctx.db.t('classes').get(c.id) };
    });
  },
};
