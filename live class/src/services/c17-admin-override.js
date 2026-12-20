export default {
  id: 'admin-override',
  order: 29,
  codes: {
    'LC-052': ['B', 'Administrative overrides require identity and reason (>=10 chars)'],
    'LC-288': ['B', 'Overrides recorded in the ledger'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/override', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        action: 'enum:start|end|cancel|reopen|archive',
        reason: 'str:10..500',
      });
      const to = { start: 'live', end: 'ended', cancel: 'cancelled', reopen: 'open', archive: 'archived' }[
        b.action
      ];
      const s = ctx.sm.transition(r.session, to, {
        force: true,
        actor: r.user.id,
        actorRole: 'admin',
        reason: 'ADMIN_OVERRIDE: ' + b.reason,
        correlationId: r.correlationId,
      });
      ctx.log.audit(r, 'admin.override', { action: b.action, reason: b.reason }, s.id);
      return { session: s };
    });
  },
};
