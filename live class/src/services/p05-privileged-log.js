export default {
  id: 'privileged-access-log',
  order: 3.7,
  codes: {
    'LC-291': [
      'P',
      'Reads of sensitive class records by staff/admin/support are logged (deduplicated per minute)',
      'Path-pattern based; new sensitive routes must be added to the pattern',
    ],
  },
  init(ctx) {
    const re =
      /\/(attendance|moderation|recordings|chat-export|feedback|participation-summary|incidents|audit|notes\/private)/;
    const seen = new Map();
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method === 'GET' && r.user && re.test(r.path) && r.user.role !== 'student') {
        const k = r.user.id + r.path;
        if (Date.now() - (seen.get(k) || 0) > 60000) {
          seen.set(k, Date.now());
          ctx.audit.append({
            type: 'privileged.access',
            sessionId: r.session?.id,
            actorId: r.user.id,
            actorRole: r.access?.relation || r.user.role,
            correlationId: r.correlationId,
            payload: { path: r.path },
          });
        }
      }
      return out;
    });
  },
};
