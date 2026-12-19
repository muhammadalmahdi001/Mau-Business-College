// B7-068: any account that gains or loses a privileged role, or a new privileged account, is reported to administrators the next time the check runs.
import { autoSvc, b7t } from '../../../lib/b7.js';
const PRIV = new Set(['admin', 'auditor', 'support', 'trainer']);
export default autoSvc({
  id: 'privilege-change-monitor',
  code: 'B7-068',
  group: 'sec7',
  order: 910,
  name: 'Privilege-change monitor: new or changed staff, auditor and admin accounts reported',
  who: ['admin'],
  summary:
    'Every 10 minutes the roles and active flags of all accounts are compared with the stored snapshot. A new privileged account, a role changed to or from a privileged role, or a privileged account switched on or off is recorded and alerts administrators (critical when the new role is admin or auditor). The first run only stores the snapshot.',
  def: {},
  labels: {},
  everyMs: 600000,
  rows: 'changes',
  cols: [
    { key: 'at', label: 'Detected', fmt: 'time' },
    { key: 'who', label: 'Account' },
    { key: 'change', label: 'Change' },
  ],
  run(ctx) {
    const S = b7t(ctx)('priv_snap'),
      C = b7t(ctx)('priv_changes');
    const now = Date.now();
    const cur = ctx.db.t('users').all();
    let n = 0;
    const first = S.all().length === 0;
    for (const u of cur) {
      const prev = S.get('u:' + u.id);
      const sig = { role: u.role, active: !!u.active };
      if (!prev) {
        S.insert({ id: 'u:' + u.id, ...sig });
        if (!first && PRIV.has(u.role)) {
          C.insert({ at: now, who: `${u.name} (${u.externalId})`, change: 'new ' + u.role + ' account' });
          n++;
          ctx.kit.alert({
            kind: 'security.privileged_account',
            severity: ['admin', 'auditor'].includes(u.role) ? 'critical' : 'warning',
            key: 'priv:' + u.id + ':new',
            text: `New ${u.role} account: ${u.name} (${u.externalId}).`,
            audience: 'admins',
            ttlMs: 86400000,
          });
        }
        continue;
      }
      if (prev.role !== sig.role || prev.active !== sig.active) {
        if (PRIV.has(prev.role) || PRIV.has(sig.role)) {
          const ch =
            prev.role !== sig.role
              ? `role ${prev.role} → ${sig.role}`
              : sig.active
                ? 'privileged account re-enabled'
                : 'privileged account disabled';
          C.insert({ at: now, who: `${u.name} (${u.externalId})`, change: ch });
          n++;
          ctx.kit.alert({
            kind: 'security.privilege_change',
            severity: ['admin', 'auditor'].includes(sig.role) ? 'critical' : 'warning',
            key: 'priv:' + u.id + ':' + prev.role + sig.role + sig.active,
            text: `${u.name} (${u.externalId}): ${ch}.`,
            audience: 'admins',
            ttlMs: 86400000,
          });
          ctx.audit.append({
            type: 'b7.privilege.changed',
            targetId: u.id,
            payload: { from: prev.role, to: sig.role, active: sig.active },
          });
        }
        S.update(prev.id, sig);
      }
    }
    return { changes: n, first };
  },
  extra: ctx => ({
    changes: b7t(ctx)('priv_changes')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 100),
  }),
});
