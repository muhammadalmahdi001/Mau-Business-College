export default {
  id: 'session-cancel',
  order: 26,
  codes: { 'LC-036': ['B', 'Session cancellation with mandatory reason'] },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/cancel', { need: 'lead' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:5..300' });
      if (!['draft', 'scheduled', 'open'].includes(r.session.status))
        throw new ctx.HttpError(409, 'cannot_cancel_started_session');
      return {
        session: ctx.sm.transition(r.session, 'cancelled', {
          actor: r.user.id,
          actorRole: r.access.relation,
          reason: b.reason,
          correlationId: r.correlationId,
        }),
      };
    });
  },
};
