export default {
  id: 'class-edit',
  order: 22,
  codes: { 'LC-022': ['B', 'Edit class metadata only before any session has begun'] },
  init(ctx) {
    ctx.route('PATCH', '/api/v1/classes/:cid', { need: 'trainer' }, r => {
      const c = ctx.classOf(r, r.params.cid);
      if (
        ctx.db
          .t('sessions')
          .find(s => s.classId === c.id && !['draft', 'scheduled', 'open'].includes(s.status))
      )
        throw new ctx.HttpError(409, 'class_already_started');
      const b = ctx.validate(r.body, {
        title: 'str:3..120?',
        description: 'str:0..2000?',
        outcomes: 'arr:..20?',
        roomId: 'str:1..40?',
        policy: 'obj?',
      });
      const before = { title: c.title, outcomes: c.outcomes, policy: c.policy };
      const patch = {
        ...(b.title && { title: b.title }),
        ...(b.description !== undefined && { description: b.description }),
        ...(b.outcomes && { outcomes: b.outcomes }),
        ...(b.roomId && { roomId: b.roomId }),
        ...(b.policy && { policy: ctx.classes.sanitizePolicy({ ...c.policy, ...b.policy }) }),
      };
      ctx.db.t('classes').update(c.id, patch);
      ctx.audit.append({
        type: 'class.edited',
        actorId: r.user.id,
        actorRole: r.user.role,
        targetId: c.id,
        correlationId: r.correlationId,
        payload: { before, fields: Object.keys(patch) },
      });
      return { class: ctx.db.t('classes').get(c.id) };
    });
  },
};
