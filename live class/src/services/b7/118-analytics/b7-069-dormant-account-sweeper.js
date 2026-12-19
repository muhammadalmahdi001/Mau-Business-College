// B7-069: student accounts that are no longer enrolled anywhere and have not signed in for months are listed and, if switched on, deactivated.
import { autoSvc, b7t, DAY_MS } from '../../../lib/b7.js';
export default autoSvc({
  id: 'dormant-account-sweeper',
  code: 'B7-069',
  group: 'sec7',
  order: 911,
  name: 'Dormant-account sweeper: unenrolled students with no sign-in for months deactivated (off by default)',
  who: ['admin'],
  summary:
    'A student account is dormant when no cohort of the portal lists them and their last sign-in in the ledger is older than the set days. By default the list is only reported; with “Deactivate” on, the account is switched off, any seats released, and one ledger event written. History is kept; reactivation is possible by an administrator.',
  def: { dormantDays: 180, apply: false },
  labels: { dormantDays: 'No sign-in for (days)', apply: 'Deactivate dormant accounts' },
  ranges: { dormantDays: '30..1500' },
  everyMs: 86400000,
  rows: 'dormant',
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'externalId', label: 'Id' },
    { key: 'lastLogin', label: 'Last sign-in', fmt: 'time' },
    { key: 'action', label: 'Action' },
  ],
  run(ctx, cfg) {
    const rows = list(ctx, cfg);
    let off = 0;
    if (cfg.apply)
      for (const x of rows.filter(r => r.action === 'will deactivate')) {
        ctx.db.t('users').update(x.id, { active: false });
        for (const m of ctx.db
          .t('memberships')
          .where(
            m => m.userId === x.id && ['active', 'disconnected', 'suspended', 'waiting'].includes(m.state),
          ))
          ctx.seats.setState(m, 'removed', { actor: 'system', reason: 'dormant_account' });
        ctx.audit.append({
          type: 'b7.account.dormant_deactivated',
          targetId: x.id,
          payload: { lastLogin: x.lastLogin },
        });
        off++;
      }
    return { dormant: rows.length, deactivated: off };
  },
  extra: (ctx, cfg) => ({ dormant: list(ctx, cfg).slice(0, 200) }),
});
function list(ctx, cfg) {
  const enrolled = new Set();
  for (const c of ctx.portal.cohortIds()) for (const e of ctx.portal.cohortMembers(c)) enrolled.add(e);
  const last = new Map();
  for (const e of ctx.b7?.ledgerByType
    ? ctx.b7.ledgerByType('auth.login', 100000)
    : ctx.audit.read().filter(e => e.type === 'auth.login'))
    last.set(e.actorId, Math.max(last.get(e.actorId) || 0, e.ts));
  const cut = Date.now() - cfg.dormantDays * DAY_MS;
  return ctx.db
    .t('users')
    .where(
      u =>
        u.role === 'student' &&
        u.active &&
        !enrolled.has(u.externalId) &&
        (last.get(u.id) || u.createdAt || 0) < cut,
    )
    .map(u => ({
      id: u.id,
      name: u.name,
      externalId: u.externalId,
      lastLogin: last.get(u.id) || null,
      action: cfg.apply ? 'will deactivate' : 'report only',
    }));
}
