// B8-090: admin and auditor accounts with no sign-in for N days; an admin can deactivate them.
import { multi, sget, act, clamp } from '../../../lib/b8.js';
export const scan = (ctx, days, now = Date.now()) => {
  const last = new Map();
  for (const e of ctx.audit.read()) if (e.type === 'auth.login') last.set(e.actorId, e.ts);
  return ctx.db
    .t('users')
    .where(u => u.active && ['admin', 'auditor'].includes(u.role))
    .map(u => {
      const l = last.get(u.id) || u.createdAt || 0;
      return {
        userId: u.id,
        name: u.name,
        role: u.role,
        lastLogin: last.get(u.id) || null,
        idleDays: Math.floor((now - l) / 86400000),
      };
    })
    .filter(x => x.idleDays >= days)
    .sort((a, b) => b.idleDays - a.idleDays);
};
export default multi({
  id: 'inactive-admin-sweeper',
  code: 'B8-090',
  group: 'secure8',
  order: 1606,
  who: ['admin'],
  name: 'Inactive admin sweeper: privileged accounts nobody uses',
  summary:
    'Active admin and auditor accounts whose last ledgered sign-in (or creation, if they never signed in) is at least N days ago (default 60) are listed with the idle days. A weekly check raises an alert while any exist. Deactivation is a manual admin action (never automatic, never your own account) and is ledgered.',
  actions: [
    sget(
      'Idle privileged accounts',
      '/api/v1/b8/secure/inactive-admins',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Account' },
          { key: 'role', label: 'Role' },
          { key: 'lastLogin', label: 'Last sign-in', fmt: 'time' },
          { key: 'idleDays', label: 'Idle days' },
        ],
        note: 'summary',
      },
      {
        auto: true,
        who: ['admin'],
        fields: [
          { name: 'days', label: 'Idle at least (days)', type: 'number', default: 60, optional: true },
        ],
      },
    ),
    act(
      'deactivate',
      'Deactivate',
      'POST',
      '/api/v1/b8/secure/inactive-admins/deactivate',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [{ name: 'userId', label: 'Account', type: 'text' }],
        confirm: 'Deactivate this account?',
      },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/secure/inactive-admins', { need: 'admin' }, r => {
      const rows = scan(ctx, clamp(r.query.days, 60, 1, 3650));
      return { rows, summary: `${rows.length} idle privileged account(s).` };
    });
    ctx.route('POST', '/api/v1/b8/secure/inactive-admins/deactivate', { need: 'admin' }, r => {
      const u = ctx.db.t('users').get(String(r.body?.userId || ''));
      if (!u || !['admin', 'auditor'].includes(u.role))
        throw new ctx.HttpError(404, 'privileged_account_not_found');
      if (u.id === r.user.id) throw new ctx.HttpError(409, 'cannot_deactivate_yourself');
      ctx.db.t('users').update(u.id, { active: false });
      ctx.rt?.kickUser?.(u.id);
      ctx.log.audit(r, 'b8.inactive_admin_deactivated', { role: u.role }, u.id);
      return { result: { deactivated: u.id } };
    });
    ctx.kit.every(
      'inactive-admin-sweeper',
      7 * 86400000,
      async () => {
        const n = scan(ctx, 60).length;
        if (n)
          ctx.kit.alert({
            kind: 'secure.inactive_admins',
            key: 'b8inadm:' + n,
            severity: 'warn',
            text: `${n} privileged account(s) idle for 60+ days.`,
            ttlMs: 7 * 86400000,
          });
        return { idle: n };
      },
      { title: 'Inactive admin sweeper' },
    );
  },
});
