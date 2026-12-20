export default {
  id: 'chat-class',
  order: 37,
  codes: {
    'LC-137': ['B', 'Class-wide text chat (persisted, rate-limited, length-limited)'],
    'LC-142': ['B', 'Trainer can disable chat'],
    'LC-143': ['B', 'Chat restricted by role (all | staff_only | off)'],
    'LC-339': ['B', 'Chat search within authorised session'],
  },
  init(ctx) {
    const cfg = sid => ctx.sstate(sid, 'chatcfg', () => ({ mode: null }));
    const T = () => ctx.db.t('chat');
    ctx.chat = {
      mode: (sid, cls) => cfg(sid).mode || cls.policy.chat,
      canPost(r) {
        if (r.member.state === 'suspended') throw new ctx.HttpError(403, 'suspended');
        const m = ctx.chat.mode(r.session.id, r.cls);
        if (m !== 'all' && !ctx.rbac.isStaff(r))
          throw new ctx.HttpError(403, m === 'off' ? 'chat_disabled' : 'chat_staff_only');
      },
    };
    ctx.route('POST', '/api/v1/sessions/:sid/chat', { need: 'member' }, r => {
      ctx.chat.canPost(r);
      const b = ctx.validate(r.body, { text: 'str:1..500' });
      const msg = T().insert({
        sessionId: r.session.id,
        userId: r.user.id,
        name: r.member.displayName,
        role: r.member.role,
        text: b.text,
        kind: 'msg',
        to: null,
        pinned: false,
        deleted: false,
        ts: Date.now(),
      });
      ctx.rt.publish(r.session.id, 'chat.message', msg);
      return { message: msg };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/chat', { need: 'member' }, r => {
      const q = (r.query.q || '').toLowerCase();
      const rows = T()
        .where(
          m =>
            m.sessionId === r.session.id &&
            !m.deleted &&
            (!m.to || m.to === r.user.id || m.userId === r.user.id) &&
            (!q || m.text.toLowerCase().includes(q)),
        )
        .sort((a, b) => a.ts - b.ts)
        .slice(-200);
      return { messages: rows };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/chat/config', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { mode: 'enum:all|staff_only|off' });
      cfg(r.session.id).mode = b.mode;
      ctx.save();
      ctx.rt.publish(r.session.id, 'chat.config', b);
      ctx.log.audit(r, 'chat.config', b);
      return b;
    });
  },
};
