// B5-085: trainer, admin and auditor accounts that are active but have produced no ledger event for N days — candidates for review or deactivation.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'dormant-privileged-accounts',
  code: 'B5-085',
  group: 'governance2',
  order: 426,
  who: ['admin', 'auditor'],
  name: 'Dormant privileged accounts: active but silent for N days',
  summary:
    'For each active non-student account: the time of its latest event in the audit ledger. Accounts with none in the last N days (default 60) are listed oldest first. Dormant accounts with privileged roles are a classic route for misuse.',
  actions: [
    get(
      'Review',
      '/api/v1/b5/governance/dormant-accounts',
      tbl('rows', 'name|Account', 'role|Role', 'lastSeen|Last ledger event|time', 'daysIdle|Days idle'),
      { fields: [F.num('days', 'Idle days', 60)] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/governance/dormant-accounts',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const days = Math.max(1, Math.min(730, Number(r.query.days) || 60)),
          now = Date.now();
        const last = new Map();
        for (const e of ctx.audit.read()) {
          const t = e.ts || e.at || 0;
          if (e.actorId && t > (last.get(e.actorId) || 0)) last.set(e.actorId, t);
        }
        const rows = ctx.db
          .t('users')
          .where(u => u.active && u.role !== 'student')
          .map(u => ({
            name: u.name,
            role: u.role,
            lastSeen: last.get(u.id) || null,
            daysIdle: last.get(u.id) ? Math.round((now - last.get(u.id)) / 86400000) : null,
          }))
          .filter(x => x.lastSeen === null || x.daysIdle >= days)
          .sort((a, b) => (b.daysIdle ?? 1e9) - (a.daysIdle ?? 1e9));
        return { days, rows, count: rows.length };
      },
    );
  },
});
