// B9-069: administrator actions between 22:00 and 05:00 Nairobi time.
import { rpt, lp, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'off-hours-admin',
  code: 'B9-069',
  group: 'secure9',
  order: 2069,
  who: ['admin'],
  path: '/api/v1/b9/secure/off-hours-admin',
  name: 'Off-hours admin: privileged actions in the middle of the night',
  summary:
    'Lists audit events by administrators outside working time (default 22:00–05:00 local). Many are legitimate maintenance; the list exists so each one can be recognised, and unexplained ones followed up with the actor.',
  fields: [
    { name: 'days', label: 'Days', type: 'number', default: 30, optional: true },
    { name: 'fromHour', label: 'From hour', type: 'number', default: 22, optional: true },
    { name: 'toHour', label: 'To hour', type: 'number', default: 5, optional: true },
  ],
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'actor', label: 'Actor' },
    { key: 'type', label: 'Action' },
    { key: 'target', label: 'Target' },
  ],
  run(ctx, r) {
    const f = clamp(r.query.fromHour, 22, 0, 23),
      t = clamp(r.query.toHour, 5, 0, 23),
      since = Date.now() - clamp(r.query.days, 30, 1, 365) * 86400000;
    const night = h => (f > t ? h >= f || h < t : h >= f && h < t);
    const rows = [];
    for (const e of ctx.audit.read())
      if (e.ts >= since && e.actorRole === 'admin' && night(lp(e.ts).hh))
        rows.push({
          at: e.ts,
          actor: ctx.kit.userName(e.actorId),
          type: e.type,
          target: e.targetId || e.sessionId || '',
        });
    return {
      rows: rows.slice(-300).reverse(),
      total: rows.length,
      summary: `${rows.length} off-hours administrator event(s).`,
    };
  },
});
