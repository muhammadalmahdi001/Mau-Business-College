// B5-079: counts of audit-ledger event types by actor role over the last N days, so unusual activity stands out against normal volumes.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'audit-action-summary',
  code: 'B5-079',
  group: 'governance2',
  order: 420,
  who: ['admin', 'auditor'],
  name: 'Audit action summary: event types by actor role',
  summary:
    'Reads the tamper-evident ledger and counts events per type and actor role for the last N days (default 7), with the top five actors overall. Reading the ledger does not change it.',
  actions: [
    get(
      'Summarise',
      '/api/v1/b5/governance/audit-summary',
      tbl('rows', 'type|Event type', 'role|Actor role', 'count|Count'),
      { fields: [F.num('days', 'Days', 7)] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/governance/audit-summary',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const days = Math.max(1, Math.min(90, Number(r.query.days) || 7));
        const since = Date.now() - days * 86400000;
        const by = new Map(),
          actors = new Map();
        let total = 0;
        for (const e of ctx.audit.read()) {
          const t = e.ts || e.at || 0;
          if (t < since) continue;
          total++;
          const k = e.type + '|' + (e.actorRole || '?');
          by.set(k, (by.get(k) || 0) + 1);
          if (e.actorId && e.actorId !== 'system') actors.set(e.actorId, (actors.get(e.actorId) || 0) + 1);
        }
        return {
          days,
          total,
          rows: [...by]
            .map(([k, n]) => {
              const [type, role] = k.split('|');
              return { type, role, count: n };
            })
            .sort((a, b) => b.count - a.count)
            .slice(0, 100),
          topActors: [...actors]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([u, n]) => ({ name: ctx.kit.userName(u), count: n })),
        };
      },
    );
  },
});
