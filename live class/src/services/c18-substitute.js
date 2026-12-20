export default {
  id: 'substitute-trainer',
  order: 30,
  codes: {
    'LC-053': ['B', 'Substitute trainer assignment with admin approval'],
    'LC-469': ['B', 'Handover recorded in ledger'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/substitute', { need: 'lead' }, r => {
      const b = ctx.validate(r.body, { substituteId: 'str:1..64', reason: 'str:5..300' });
      const u = ctx.db.t('users').get(b.substituteId);
      if (!u || u.role !== 'trainer' || !ctx.portal.trainerAssigned(u.externalId, r.cls.cohortId))
        throw new ctx.HttpError(400, 'substitute_not_eligible');
      const rec = ctx.db.t('substitutions').insert({
        sessionId: r.session.id,
        substituteId: u.id,
        requestedBy: r.user.id,
        reason: b.reason,
        status: 'pending',
      });
      ctx.log.audit(r, 'substitute.requested', { substituteId: u.id }, rec.id);
      return { substitution: rec };
    });
    ctx.route('POST', '/api/v1/substitutions/:id/approve', { need: 'admin' }, r => {
      const rec = ctx.db.t('substitutions').get(r.params.id);
      if (!rec || rec.status !== 'pending') throw new ctx.HttpError(404, 'no_pending_substitution');
      ctx.db
        .t('substitutions')
        .update(rec.id, { status: 'approved', approvedBy: r.user.id, approvedAt: Date.now() });
      ctx.db.t('sessions').update(rec.sessionId, { substituteLeadId: rec.substituteId });
      ctx.audit.append({
        type: 'substitute.approved',
        sessionId: rec.sessionId,
        actorId: r.user.id,
        actorRole: 'admin',
        targetId: rec.substituteId,
        correlationId: r.correlationId,
        payload: { requestedBy: rec.requestedBy },
      });
      return { ok: true };
    });
  },
};
