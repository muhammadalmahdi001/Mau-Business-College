// B9-073: ledger events about roles, permissions, suspensions and removals, grouped by day.
import { rpt, lp, clamp } from '../../../lib/b9.js';
const RX = /(role|permission|rbac|suspend|remove|break_glass|deactivat|mfa)/i;
export default rpt({
  id: 'permission-change-digest',
  code: 'B9-073',
  group: 'secure9',
  order: 2073,
  who: ['admin'],
  path: '/api/v1/b9/secure/permission-changes',
  name: 'Permission change digest: access-changing events by day',
  summary:
    'Gathers audit events whose type mentions role, permission, RBAC, suspension, removal, break-glass, deactivation or MFA and counts them by day and type, with the most recent actor. Gives a reviewer one page to confirm that every access change was meant.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'type', label: 'Event' },
    { key: 'count', label: 'Count' },
    { key: 'lastActor', label: 'Last actor' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 30, 1, 365) * 86400000;
    const m = new Map();
    for (const e of ctx.audit.read()) {
      if (e.ts < since || !RX.test(e.type)) continue;
      const k = lp(e.ts).key + '|' + e.type;
      const o = m.get(k) || m.set(k, { n: 0, a: null }).get(k);
      o.n++;
      o.a = e.actorId;
    }
    const rows = [...m]
      .map(([k, o]) => ({
        day: k.split('|')[0],
        type: k.split('|')[1],
        count: o.n,
        lastActor: ctx.kit.userName(o.a),
      }))
      .sort((a, b) => (a.day < b.day ? 1 : -1));
    return {
      rows,
      summary: `${rows.reduce((a, x) => a + x.count, 0)} access-changing event(s) on ${new Set(rows.map(x => x.day)).size} day(s).`,
    };
  },
});
