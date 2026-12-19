// B9-072: share of the most recent ledger events written by each non-system actor.
import { rpt, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'ledger-actor-dominance',
  code: 'B9-072',
  group: 'secure9',
  order: 2072,
  who: ['admin'],
  path: '/api/v1/b9/secure/actor-dominance',
  name: 'Ledger actor dominance: who writes most of the evidence',
  summary:
    'Looks at the last N ledger events (default 2000) written by people (system events are excluded) and gives each actor’s share and role. An evidence trail written mostly by one person is weak evidence of oversight; four-eyes principles need several actors.',
  fields: [{ name: 'last', label: 'Last N events', type: 'number', default: 2000, optional: true }],
  cols: [
    { key: 'actor', label: 'Actor' },
    { key: 'role', label: 'Role' },
    { key: 'events', label: 'Events' },
    { key: 'sharePct', label: 'Share (%)' },
  ],
  run(ctx, r) {
    const n = clamp(r.query.last, 2000, 50, 100000);
    const ev = ctx.audit
      .read()
      .slice(-n)
      .filter(e => e.actorId && e.actorId !== 'system');
    const m = new Map();
    for (const e of ev) {
      const o = m.get(e.actorId) || m.set(e.actorId, { n: 0, role: e.actorRole }).get(e.actorId);
      o.n++;
    }
    const rows = [...m]
      .map(([a, o]) => ({
        actor: ctx.kit.userName(a),
        role: o.role,
        events: o.n,
        sharePct: round((100 * o.n) / (ev.length || 1), 1),
      }))
      .sort((a, b) => b.events - a.events)
      .slice(0, 25);
    return { rows, summary: `${ev.length} human-written event(s) in the last ${n}.` };
  },
});
