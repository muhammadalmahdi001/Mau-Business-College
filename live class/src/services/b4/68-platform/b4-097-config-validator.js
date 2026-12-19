// B4-097: checks the live configuration for unsafe or inconsistent values.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'config-validator',
  code: 'B4-097',
  group: 'platform2',
  order: 346,
  who: ['admin', 'auditor'],
  name: 'Configuration validator: unsafe or inconsistent settings with severity',
  summary:
    'Rules: production with no allowed origins, token lifetime over 24 h, MFA not required for admins, hard participant limit above 30 (mesh media is only exercised to ~21), recording enabled with no backup key set, metrics endpoint open (no token) in production, anchor directory not separate. Each finding has severity and the setting to change.',
  actions: [
    get(
      'Validate',
      '/api/v1/b4/platform/config-check',
      tbl('findings', 'severity|Severity', 'setting|Setting', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b4/platform/config-check', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const f = [],
        c = ctx.cfg,
        prod = c.env === 'production';
      const add = (severity, setting, problem) => f.push({ severity, setting, problem });
      if (prod && !c.allowedOrigins.length)
        add('high', 'LC_ORIGINS', 'no browser origins allow-listed in production');
      if (c.tokenTtlSec > 86400) add('medium', 'LC_TOKEN_TTL', 'sign-in tokens last over 24 hours');
      if (!(ctx.sysconf.mfaRequiredRoles || []).includes('admin'))
        add('high', 'mfaRequiredRoles', 'MFA is not required for admins');
      if (c.hardLimit > 30)
        add('medium', 'hardLimit', 'participant limit above what mesh media has been exercised for');
      if (ctx.sysconf.recordingEnabled && !process.env.LC_BACKUP_KEY)
        add('medium', 'LC_BACKUP_KEY', 'recording enabled but no backup encryption key set');
      if (prod && !process.env.LC_METRICS_TOKEN)
        add('medium', 'LC_METRICS_TOKEN', 'metrics endpoint has no token in production');
      if (prod && !process.env.LC_ANCHOR_DIR)
        add('medium', 'LC_ANCHOR_DIR', 'ledger anchors are on the same host as the ledger');
      if (prod && c.portalAdapter === 'sim')
        add('high', 'LC_PORTAL', 'simulated portal adapter in production');
      return {
        env: c.env,
        findings: f.sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1)),
        ok: !f.length,
      };
    });
  },
});
