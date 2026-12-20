// B7-028: every event in the portal outbox is checked against a written schema (required fields and types) before delivery problems are blamed on the portal.
import { autoSvc, b7t } from '../../../lib/b7.js';
export const SCHEMAS = {
  'session.state': { sessionId: 'string', classId: 'string', status: 'string' },
  'attendance.approved': { sessionId: 'string' },
  'notification.created': { id: 'string', userId: 'string', type: 'string' },
};
export const validateEvent = (type, payload) => {
  const sc = SCHEMAS[type];
  if (!sc) return [`unknown event type “${type}”`];
  const bad = [];
  if (!payload || typeof payload !== 'object') return ['payload is not an object'];
  for (const [k, t] of Object.entries(sc)) {
    if (payload[k] === undefined || payload[k] === null) bad.push(`missing ${k}`);
    else if (typeof payload[k] !== t) bad.push(`${k} should be ${t}`);
  }
  return bad;
};
export default autoSvc({
  id: 'portal-event-schema-validator',
  code: 'B7-028',
  closes: { 'LC-530': ['P', 'Outbound events validated against a written schema'] },
  group: 'portal7',
  order: 835,
  name: 'Portal event schema validator: outbox events checked against the written event contract',
  who: ['admin'],
  summary:
    'Holds a schema per event type (required fields and their types). Each run validates pending, retrying and recently delivered outbox events and records the invalid ones with the exact problem. One alert is raised when any invalid event is found; fields beyond the schema are allowed.',
  def: { lookbackHours: 24 },
  labels: { lookbackHours: 'Check events from the last (hours)' },
  ranges: { lookbackHours: '1..720' },
  everyMs: 900000,
  rows: 'invalid',
  cols: [
    { key: 'id', label: 'Event' },
    { key: 'type', label: 'Type' },
    { key: 'problems', label: 'Problems' },
    { key: 'status', label: 'Status' },
  ],
  run(ctx, cfg) {
    const T = b7t(ctx)('invalid_events');
    const cut = Date.now() - cfg.lookbackHours * 3600000;
    let checked = 0,
      bad = 0;
    for (const o of ctx.db.t('portal_outbox').where(o => o.createdAt > cut)) {
      checked++;
      const p = validateEvent(o.type, o.payload);
      if (p.length) {
        bad++;
        if (!T.find(x => x.eventId === o.id))
          T.insert({ eventId: o.id, type: o.type, problems: p.join('; '), status: o.status });
      }
    }
    if (bad)
      ctx.kit.alert({
        kind: 'portal.invalid_events',
        severity: 'warning',
        key: 'badevents',
        text: `${bad} outbox event(s) do not match the event schema`,
        audience: 'admins',
        ttlMs: 3600000,
      });
    return { checked, invalid: bad };
  },
  extra: ctx => ({
    invalid: b7t(ctx)('invalid_events')
      .all()
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 100)
      .map(x => ({ id: x.eventId, type: x.type, problems: x.problems, status: x.status })),
    schemas: SCHEMAS,
  }),
});
