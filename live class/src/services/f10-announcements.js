export default {
  id: 'announcements',
  order: 39,
  codes: {
    'LC-139': ['B', 'Trainer announcements pushed to everyone'],
    'LC-140': ['B', 'Message pinning by trainers'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/announce', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { text: 'str:1..500' });
      const m = ctx.db.t('chat').insert({
        sessionId: r.session.id,
        userId: r.user.id,
        name: r.member?.displayName || r.user.name,
        role: r.access.relation,
        text: b.text,
        kind: 'announce',
        to: null,
        pinned: false,
        deleted: false,
        ts: Date.now(),
      });
      ctx.rt.publish(r.session.id, 'chat.message', m);
      return { message: m };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/chat/:mid/pin', { need: 'staff' }, r => {
      const m = ctx.db.t('chat').get(r.params.mid);
      if (!m || m.sessionId !== r.session.id) throw new ctx.HttpError(404, 'message_not_found');
      const pinned = r.body.pinned !== false;
      ctx.db.t('chat').update(m.id, { pinned });
      ctx.rt.publish(r.session.id, 'chat.pin', { id: m.id, pinned });
      return { pinned };
    });
  },
};
