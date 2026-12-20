export default {
  id: 'admit-reject',
  order: 41,
  codes: {
    'LC-068': ['B', 'Trainers admit or reject waiting participants'],
    'LC-069': ['B', 'Decisions and timestamps recorded'],
    'LC-070': ['B', 'Rejection reasons recorded'],
    'LC-084': ['B', 'Waiting vs admitted distinguishable (state + separate events)'],
    'LC-456': ['B', 'Trainer sees waiting-room participants'],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/waiting', { need: 'staff' }, r => ({
      waiting: ctx.db
        .t('memberships')
        .where(m => m.sessionId === r.session.id && m.state === 'waiting')
        .map(m => ({
          userId: m.userId,
          displayName: m.displayName,
          role: m.role,
          requestedAt: m.requestedAt,
        })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/waiting/:uid/admit', { need: 'staff' }, r => {
      const m = ctx.seats.memberAny(r.session.id, r.params.uid);
      if (!m || m.state !== 'waiting') throw new ctx.HttpError(404, 'not_waiting');
      const u = ctx.db.t('users').get(m.userId);
      const res = ctx.seats.admit(r.session, r.cls, u, m.role, {
        actor: r.user.id,
        displayName: m.displayName,
      });
      ctx.log.audit(r, 'admission.granted', { role: m.role, via: 'waiting_room' }, u.id);
      ctx.rt.publish(r.session.id, 'admission.decision', { decision: 'admitted' }, { to: [u.id] });
      ctx.rt.publish(r.session.id, 'roster.changed', { userId: u.id, state: 'active' });
      ctx.bus.emit('admission.decision', { session: r.session, userId: u.id, decision: 'admitted' });
      return { state: res.member.state, seats: { occupied: ctx.seats.occupied(r.session.id) } };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/waiting/:uid/reject', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:3..200' });
      const m = ctx.seats.memberAny(r.session.id, r.params.uid);
      if (!m || m.state !== 'waiting') throw new ctx.HttpError(404, 'not_waiting');
      ctx.seats.setState(m, 'rejected', { actor: r.user.id, reason: b.reason, type: 'rejected' });
      ctx.log.audit(r, 'admission.rejected', { reason: b.reason }, m.userId);
      ctx.rt.publish(
        r.session.id,
        'admission.decision',
        { decision: 'rejected', reason: b.reason },
        { to: [m.userId] },
      );
      ctx.bus.emit('admission.decision', {
        session: r.session,
        userId: m.userId,
        decision: 'rejected',
        reason: b.reason,
      });
      return { ok: true };
    });
  },
};
