// B3-002: alert centre. Every autonomous service raises alerts through ctx.kit.alert(); staff see their sessions' alerts, admins see all, anyone can acknowledge what they can see.
export default {
  id: 'alert-center',
  order: 101.5,
  group: 'core',
  codes: {
    'B3-002': [
      'B',
      'Alert centre: de-duplicated alerts from automations, per-audience visibility, acknowledgement',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Alert centre',
    summary: 'Problems the system noticed on its own (and what it already did about them).',
    actions: [
      {
        id: 'list',
        label: 'Open alerts',
        method: 'GET',
        path: '/api/v1/b3/alerts',
        fields: [{ name: 'all', label: 'Include acknowledged', type: 'checkbox' }],
        render: {
          type: 'table',
          rows: 'alerts',
          cols: [
            { key: 'createdAt', label: 'When', fmt: 'time' },
            { key: 'severity', label: 'Level' },
            { key: 'kind', label: 'Kind' },
            { key: 'text', label: 'What happened' },
            { key: 'ackBy', label: 'Ack by' },
          ],
        },
      },
      {
        id: 'ack',
        label: 'Acknowledge',
        method: 'POST',
        path: '/api/v1/b3/alerts/:id/ack',
        fields: [{ name: 'id', label: 'Alert id', type: 'text', in: 'path' }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const A = () => ctx.db.t('b3_alerts');
    const visible = (a, u) =>
      u.role === 'admin' ||
      (a.sessionId
        ? ctx.kit.staffIdsOf(ctx.db.t('sessions').get(a.sessionId) || {}).includes(u.id) ||
          (ctx.db.t('sessions').get(a.sessionId) &&
            ctx.kit.relationOf(u, a.sessionId) &&
            ctx.kit.isStaffRel(ctx.kit.relationOf(u, a.sessionId)))
        : Array.isArray(a.audience) && a.audience.includes(u.id));
    ctx.route('GET', '/api/v1/b3/alerts', { need: 'any', roles: ['trainer', 'admin'] }, r => ({
      alerts: A()
        .where(a => visible(a, r.user) && (r.query.all === 'true' || !a.ackAt))
        .sort((x, y) => y.createdAt - x.createdAt)
        .slice(0, 200),
    }));
    ctx.route('POST', '/api/v1/b3/alerts/:id/ack', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const a = A().get(r.params.id);
      if (!a || !visible(a, r.user)) throw new ctx.HttpError(404, 'alert_not_found');
      if (!a.ackAt) A().update(a.id, { ackBy: r.user.name, ackAt: Date.now() });
      return { alert: A().get(a.id) };
    });
  },
};
