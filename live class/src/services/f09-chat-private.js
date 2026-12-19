export default {
  id: 'chat-private',
  order: 38,
  codes: { 'LC-138': ['B', 'Private trainer-to-participant messages (students can only message staff)'] },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/chat/private', { need: 'member' }, r => {
      if (!r.cls.policy.privateChat) throw new ctx.HttpError(403, 'private_chat_disabled');
      const b = ctx.validate(r.body, { to: 'str:1..64', text: 'str:1..500' });
      const target = ctx.seats.activeMember(r.session.id, b.to);
      if (!target) throw new ctx.HttpError(404, 'recipient_not_in_session');
      const staffTo = ['lead', 'co', 'admin'].includes(target.role);
      if (!ctx.rbac.isStaff(r) && !staffTo) throw new ctx.HttpError(403, 'students_may_only_message_staff');
      const msg = ctx.db.t('chat').insert({
        sessionId: r.session.id,
        userId: r.user.id,
        name: r.member.displayName,
        role: r.member.role,
        text: b.text,
        kind: 'private',
        to: b.to,
        pinned: false,
        deleted: false,
        ts: Date.now(),
      });
      ctx.rt.publish(r.session.id, 'chat.message', msg, { to: [r.user.id, b.to] });
      return { message: msg };
    });
  },
};
