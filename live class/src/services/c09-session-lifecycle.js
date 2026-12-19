export default {
  id: 'session-lifecycle',
  order: 25,
  codes: {
    'LC-035': ['B', 'Manual start and end'],
    'LC-051': ['B', 'Only lead/admin can start, pause, resume, end'],
    'LC-049': ['B', 'Current status and duration exposed'],
  },
  init(ctx) {
    const act = (name, to, from) =>
      ctx.route('POST', `/api/v1/sessions/:sid/${name}`, { need: 'lead' }, r => {
        if (from && !from.includes(r.session.status))
          throw new ctx.HttpError(409, 'invalid_transition', { from: r.session.status, to });
        const s = ctx.sm.transition(r.session, to, {
          actor: r.user.id,
          actorRole: r.access.relation,
          correlationId: r.correlationId,
          reason: r.body?.reason,
        });
        ctx.rt.publish(s.id, 'session.state', { status: to });
        return { session: s };
      });
    act('start', 'live', ['open', 'scheduled']);
    act('pause', 'paused', ['live']);
    act('resume', 'live', ['paused']);
    act('end', 'ended', ['live', 'paused', 'open']);
    ctx.route('GET', '/api/v1/sessions/:sid', { need: 'access' }, r => ({
      session: ctx.views.session(r.session, r.cls, r.user, r.access),
      class: r.cls,
      elapsedMin: r.session.actualStart
        ? Math.round(((r.session.actualEnd || Date.now()) - r.session.actualStart) / 60000)
        : 0,
    }));
  },
};
