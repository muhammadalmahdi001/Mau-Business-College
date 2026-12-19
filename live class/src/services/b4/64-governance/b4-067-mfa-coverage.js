// B4-067: shows which accounts in roles that require MFA have not enrolled and confirmed it.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'mfa-coverage',
  code: 'B4-067',
  group: 'governance',
  order: 297,
  who: ['admin', 'auditor'],
  name: 'MFA coverage: accounts in MFA-required roles without a confirmed second factor',
  summary:
    'Reads the configured MFA-required roles and the confirmed enrolments, then lists active accounts of those roles that have none, with coverage % per role. Auditors and admins only.',
  actions: [
    get(
      'Coverage',
      '/api/v1/b4/governance/mfa-coverage',
      tbl(
        'roles',
        'role|Role',
        'accounts|Active accounts',
        'enrolled|Enrolled',
        'coveragePct|Coverage|pct',
        'missing|Missing',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b4/governance/mfa-coverage',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const req = ctx.sysconf.mfaRequiredRoles || [];
        const ok = new Set(
          ctx.db
            .t('mfa')
            .where(m => m.confirmed)
            .map(m => m.userId),
        );
        return {
          required: req,
          roles: req.map(role => {
            const us = ctx.db.t('users').where(u => u.role === role && u.active);
            const miss = us.filter(u => !ok.has(u.id));
            return {
              role,
              accounts: us.length,
              enrolled: us.length - miss.length,
              coveragePct: stats.pct(us.length - miss.length, us.length),
              missing: miss.map(u => u.externalId).join(', ') || '—',
            };
          }),
        };
      },
    );
  },
});
