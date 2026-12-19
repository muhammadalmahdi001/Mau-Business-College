// B4-098: detects demo accounts and demo passwords still usable on a non-development deployment.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'default-credential-audit',
  code: 'B4-098',
  group: 'platform2',
  order: 347,
  who: ['admin', 'auditor'],
  st: 'P',
  limit:
    'only checks the simulated portal’s known demo password; a real portal’s credential policy is outside this subsystem',
  name: 'Default-credential audit: demo accounts live outside development',
  summary:
    'When the environment is not “development” and the simulated portal adapter is active, the demo directory (TR001, ADM001, ST001… with the published demo password) is a live login. Lists how many such accounts are active and how many are admins or trainers. Read-only; it never tries to log in.',
  actions: [
    get(
      'Audit',
      '/api/v1/b4/platform/default-credentials',
      tbl('accounts', 'role|Role', 'count|Active demo accounts'),
      { auto: true, note: 'verdict' },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b4/platform/default-credentials',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const sim = ctx.cfg.portalAdapter === 'sim' || ctx.portal?.kind === 'simulated';
        const demo = ctx.db
          .t('users')
          .where(u => u.active && /^(TR|ADM|AUD|SUP|ST)\d{3}$/.test(u.externalId));
        const by = new Map();
        for (const u of demo) by.set(u.role, (by.get(u.role) || 0) + 1);
        const risky = sim && ctx.cfg.env !== 'development' && demo.length > 0;
        return {
          env: ctx.cfg.env,
          simulatedPortal: sim,
          accounts: [...by].map(([role, count]) => ({ role, count })),
          risky,
          verdict: risky
            ? `${demo.length} demo accounts can sign in with the published demo password while the environment is “${ctx.cfg.env}”. Switch the portal adapter (LC_PORTAL_URL) before real use.`
            : 'No default-credential exposure found for this configuration.',
        };
      },
    );
  },
});
