export default {
  id: 'chat-moderation',
  order: 40.5,
  codes: {
    'LC-141': ['B', 'Chat moderation: remove message with reason'],
    'LC-145': ['B', 'Moderation actions recorded'],
    'LC-144': ['B', 'Message reporting by participants'],
    'LC-388': [
      'P',
      'Abuse reporting and moderation workflow (chat only)',
      'Not yet extended to media/behaviour reports',
    ],
    'LC-438': ['B', 'Moderation and incident report endpoint'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/chat/:mid/moderate', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:3..200' });
      const m = ctx.db.t('chat').get(r.params.mid);
      if (!m || m.sessionId !== r.session.id) throw new ctx.HttpError(404, 'message_not_found');
      ctx.db.t('chat').update(m.id, { deleted: true, text: '' });
      ctx.db.t('moderation').insert({
        sessionId: r.session.id,
        action: 'delete_message',
        messageId: m.id,
        targetUser: m.userId,
        actor: r.user.id,
        reason: b.reason,
        ts: Date.now(),
      });
      ctx.log.audit(r, 'chat.moderated', { reason: b.reason, messageId: m.id }, m.userId);
      ctx.rt.publish(r.session.id, 'chat.deleted', { id: m.id });
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/chat/:mid/report', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:3..200' });
      const m = ctx.db.t('chat').get(r.params.mid);
      if (!m || m.sessionId !== r.session.id || (m.to && m.to !== r.user.id && m.userId !== r.user.id))
        throw new ctx.HttpError(404, 'message_not_found');
      const rep = ctx.db.t('reports').insert({
        sessionId: r.session.id,
        messageId: m.id,
        reportedUser: m.userId,
        reporter: r.user.id,
        reason: b.reason,
        status: 'open',
        ts: Date.now(),
      });
      ctx.rt.publish(r.session.id, 'moderation.report', { id: rep.id }, { staffOnly: true });
      return { reportId: rep.id };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/moderation', { need: 'staff' }, r => ({
      reports: ctx.db.t('reports').where(x => x.sessionId === r.session.id),
      actions: ctx.db.t('moderation').where(x => x.sessionId === r.session.id),
    }));
  },
};
