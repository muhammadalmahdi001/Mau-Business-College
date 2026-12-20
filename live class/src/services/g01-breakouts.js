export default {
  id: 'breakouts',
  order: 44,
  codes: {
    'LC-170': ['B', 'Breakout groups only reassign existing members; 21 limit untouched'],
    'LC-171': ['B', 'Trainer-controlled breakout assignment'],
    'LC-172': ['B', 'Return participants to main room'],
    'LC-173': ['B', 'Breakout membership and transitions recorded'],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'breakouts', { rooms: [] });
    const hist = (sid, type, o) =>
      ctx.db.t('breakout_history').insert({ sessionId: sid, type, ts: Date.now(), ...o });
    ctx.breakout = {
      sameRoom(sid, a, b) {
        const rooms = st(sid).rooms;
        if (!rooms.length) return true;
        const ra = rooms.find(x => x.members.includes(a))?.id || 'main',
          rb = rooms.find(x => x.members.includes(b))?.id || 'main';
        return ra === rb;
      },
    };
    ctx.route('POST', '/api/v1/sessions/:sid/breakouts', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { rooms: 'arr:1..10' });
      const seen = new Set();
      const rooms = b.rooms.map((x, i) => {
        const members = (x.userIds || []).map(String);
        for (const u of members) {
          if (seen.has(u)) throw new ctx.HttpError(400, 'user_in_multiple_rooms', { u });
          seen.add(u);
          if (!ctx.seats.activeMember(r.session.id, u))
            throw new ctx.HttpError(400, 'not_an_active_member', { u });
        }
        return { id: 'room' + (i + 1), name: String(x.name || 'Room ' + (i + 1)).slice(0, 40), members };
      });
      const s = st(r.session.id);
      s.rooms = rooms;
      ctx.save();
      for (const room of rooms)
        for (const u of room.members) {
          hist(r.session.id, 'assigned', { userId: u, room: room.id, actor: r.user.id });
          ctx.rt.publish(
            r.session.id,
            'breakout.assigned',
            { room: room.id, name: room.name, members: room.members },
            { to: [u] },
          );
        }
      ctx.rt.publish(r.session.id, 'breakout.state', { active: true });
      ctx.log.audit(r, 'breakout.started', { rooms: rooms.length });
      return { rooms };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/breakouts/return', { need: 'staff' }, r => {
      const s = st(r.session.id);
      const uid = r.body?.userId;
      for (const room of s.rooms) {
        const out = uid ? room.members.filter(m => m === uid) : room.members;
        for (const m of out) {
          hist(r.session.id, 'returned', { userId: m, room: room.id, actor: r.user.id });
          ctx.rt.publish(r.session.id, 'breakout.returned', {}, { to: [m] });
        }
        room.members = uid ? room.members.filter(m => m !== uid) : [];
      }
      if (!uid) s.rooms = [];
      ctx.save();
      ctx.rt.publish(r.session.id, 'breakout.state', { active: s.rooms.length > 0 });
      return { rooms: s.rooms };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/breakouts', { need: 'member' }, r => {
      const s = st(r.session.id);
      return {
        rooms: ctx.rbac.isStaff(r) ? s.rooms : s.rooms.filter(x => x.members.includes(r.user.id)),
        history: ctx.rbac.isStaff(r)
          ? ctx.db.t('breakout_history').where(h => h.sessionId === r.session.id)
          : [],
      };
    });
  },
};
