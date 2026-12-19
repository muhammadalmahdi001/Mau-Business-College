// B9-068: ledger events by actor with an administrator role, with each actor’s share and most common action types.
import { rpt, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'admin-action-volume',
  code: 'B9-068',
  group: 'secure9',
  order: 2068,
  who: ['admin'],
  path: '/api/v1/b9/secure/admin-actions',
  name: 'Admin action volume: who does how much with administrator powers',
  summary:
    'Counts audit events whose actor role is admin, per actor, over the window (default 30 days) with the three most frequent types. One actor above 70% of administrator activity (with at least 20 events) is marked: either a single overloaded operator or a shared account.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'actor', label: 'Actor' },
    { key: 'events', label: 'Events' },
    { key: 'sharePct', label: 'Share (%)' },
    { key: 'topTypes', label: 'Main types' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 30, 1, 365) * 86400000;
    const m = new Map();
    let tot = 0;
    for (const e of ctx.audit.read()) {
      if (e.ts < since || e.actorRole !== 'admin') continue;
      const o = m.get(e.actorId) || m.set(e.actorId, { n: 0, t: {} }).get(e.actorId);
      o.n++;
      tot++;
      o.t[e.type] = (o.t[e.type] || 0) + 1;
    }
    const rows = [...m]
      .map(([a, o]) => ({
        actor: ctx.kit.userName(a),
        events: o.n,
        sharePct: round((100 * o.n) / tot, 1),
        topTypes: Object.entries(o.t)
          .sort((x, y) => y[1] - x[1])
          .slice(0, 3)
          .map(([k, v]) => `${k} ×${v}`)
          .join(', '),
        flag: tot >= 20 && o.n / tot > 0.7 ? 'dominant' : '',
      }))
      .sort((a, b) => b.events - a.events);
    return { rows, summary: `${tot} administrator event(s) by ${rows.length} actor(s).` };
  },
});
