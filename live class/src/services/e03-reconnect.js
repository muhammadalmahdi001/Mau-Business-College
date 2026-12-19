export default {
  id: 'reconnect',
  order: 14,
  codes: {
    'LC-077': ['B', 'Safe reconnect: grace window keeps seat and membership'],
    'LC-009': ['B', 'Reconnect reuses membership, never duplicates'],
    'LC-212': ['B', 'Reconnection timestamps recorded'],
    'LC-213': ['B', 'Temporary disconnects recorded separately from voluntary leave'],
    'LC-118': ['B', 'Controlled reconnect endpoint'],
    'LC-119': [
      'B',
      'Disconnected member loses publishing rights until reconnect (signaling refuses non-active members)',
    ],
  },
  init(ctx) {
    const timers = new Map();
    const key = (s, u) => s + '|' + u;
    ctx.bus.on('rt.connect', c => {
      const m = ctx.seats.activeMember(c.sid, c.userId);
      if (!m) return;
      clearTimeout(timers.get(key(c.sid, c.userId)));
      if (m.state === 'disconnected') ctx.seats.setState(m, 'active', { type: 'reconnected' });
      else if (!m.connectedOnce) {
        ctx.db.t('memberships').update(m.id, { connectedOnce: true });
        ctx.seats.event(c.sid, c.userId, 'connected');
      }
    });
    ctx.bus.on('rt.close', c => {
      const m = ctx.seats.activeMember(c.sid, c.userId);
      if (!m || m.state !== 'active' || ctx.rt.connections(c.sid, c.userId).length) return;
      const s = ctx.db.t('sessions').get(c.sid);
      const cls = ctx.db.t('classes').get(s.classId);
      ctx.seats.setState(m, 'disconnected', { type: 'disconnected', patch: { disconnectedAt: Date.now() } });
      ctx.rt.publish(c.sid, 'roster.changed', { userId: c.userId, state: 'disconnected' });
      const grace = (cls.policy.reconnectGraceSec ?? 90) * 1000;
      const t = setTimeout(() => {
        const cur = ctx.seats.activeMember(c.sid, c.userId);
        if (cur?.state === 'disconnected') {
          ctx.seats.setState(cur, 'left', { type: 'timeout_left' });
          ctx.rt.publish(c.sid, 'roster.changed', { userId: c.userId, state: 'left' });
        }
      }, grace);
      t.unref();
      timers.set(key(c.sid, c.userId), t);
    });
    ctx.route('POST', '/api/v1/sessions/:sid/reconnect', { need: 'access' }, r => {
      const m = ctx.seats.memberAny(r.session.id, r.user.id);
      if (!m || !['active', 'disconnected', 'left'].includes(m.state))
        throw new ctx.HttpError(409, 'no_reconnectable_membership');
      if (m.state === 'left' && m.role !== 'waiting') return ctx.joinFlow.join(r);
      return { member: { id: m.id, state: m.state }, action: 'reopen_event_stream' };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/leave', { need: 'member' }, r => {
      ctx.seats.setState(r.member, 'left', { type: 'voluntary_left' });
      ctx.log.audit(r, 'admission.departed', { reason: 'voluntary_left' }, r.member.id);
      ctx.rt.kickUser(r.user.id, r.session.id);
      ctx.rt.publish(r.session.id, 'roster.changed', { userId: r.user.id, state: 'left' });
      return { ok: true };
    });
  },
};
