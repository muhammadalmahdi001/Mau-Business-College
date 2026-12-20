// B8-098: who took data out of the system in the last N days (reports, evidence, chat exports, recording downloads), from the ledger.
import { rpt, clamp } from '../../../lib/b8.js';
const OUT = e =>
  /(^|\.)exported(_redacted)?$|^recording\.downloaded$|\.export(ed)?$|evidence\.exported/.test(e.type);
export default rpt({
  id: 'data-export-register',
  code: 'B8-098',
  group: 'secure8',
  order: 1614,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/data-exports',
  name: 'Data export register: who exported or downloaded what, from the ledger',
  summary:
    'Ledger events that move data out (report, chat, evidence and attendance exports, recording downloads) are grouped by account and export kind for the last N days (default 30): number of exports and the latest. Rows are sorted by count so heavy exporters appear first. Read-only: it reads the ledger and changes nothing.',
  fields: [{ name: 'days', label: 'Look back (days)', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'user', label: 'Account' },
    { key: 'role', label: 'Role' },
    { key: 'kind', label: 'Export' },
    { key: 'count', label: 'Count' },
    { key: 'latest', label: 'Latest', fmt: 'time' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 30, 1, 365) * 86400000;
    const m = new Map();
    for (const e of ctx.audit.read()) {
      if (e.ts < since || !OUT(e)) continue;
      const kind = e.type === 'report.exported' ? 'report:' + (e.payload?.report || '?') : e.type;
      const k = e.actorId + '|' + kind;
      const x = m.get(k) || { actorId: e.actorId, role: e.actorRole, kind, count: 0, latest: 0 };
      x.count++;
      x.latest = Math.max(x.latest, e.ts);
      m.set(k, x);
    }
    const rows = [...m.values()]
      .map(x => ({
        user: ctx.kit.userName(x.actorId) || x.actorId,
        role: x.role,
        kind: x.kind,
        count: x.count,
        latest: x.latest,
      }))
      .sort((a, b) => b.count - a.count);
    return {
      rows,
      summary: `${rows.reduce((a, x) => a + x.count, 0)} export(s) by ${new Set(rows.map(x => x.user)).size} account(s).`,
    };
  },
});
