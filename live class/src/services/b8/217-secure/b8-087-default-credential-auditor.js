// B8-087: accounts whose password is still a well-known default (tested against the portal; passwords are never stored or shown).
import { rpt } from '../../../lib/b8.js';
const WEAK = ['demo123', 'password', 'password1', '12345678', 'changeme', 'welcome1', 'qwerty123'];
export default rpt({
  id: 'default-credential-auditor',
  code: 'B8-087',
  group: 'secure8',
  order: 1603,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/default-credentials',
  name: 'Default-credential auditor: accounts still on a well-known password',
  summary:
    'For each active account the portal is asked to authenticate with a short list of well-known passwords and with the account’s own ID. A hit lists the account, role and which list position matched (never the password). Only the portal is called; no failure is counted against sign-in limits. Run by an admin on demand and weekly with an alert when any privileged account is affected.',
  cols: [
    { key: 'account', label: 'Account' },
    { key: 'externalId', label: 'ID' },
    { key: 'role', label: 'Role' },
    { key: 'matched', label: 'Weak list position' },
  ],
  init(ctx) {
    ctx.kit.every(
      'default-credential-auditor',
      7 * 86400000,
      async () => {
        const r = await audit(ctx);
        return { weak: r.rows.length };
      },
      { title: 'Default-credential auditor' },
    );
  },
  async run(ctx) {
    return audit(ctx);
  },
});
async function audit(ctx) {
  const rows = [];
  for (const u of ctx.db.t('users').where(u => u.active && u.externalId)) {
    const tries = [...WEAK, u.externalId, u.externalId.toLowerCase()];
    for (let i = 0; i < tries.length; i++) {
      let p = null;
      try {
        p = await ctx.portal.authenticate(u.externalId, tries[i]);
      } catch {
        p = null;
      }
      if (p) {
        rows.push({
          account: u.name,
          externalId: u.externalId,
          role: u.role,
          matched: i < WEAK.length ? '#' + (i + 1) : 'own ID',
        });
        break;
      }
    }
  }
  const priv = rows.filter(x => ['admin', 'auditor', 'support'].includes(x.role)).length;
  if (priv)
    ctx.kit.alert({
      kind: 'secure.default_credentials',
      key: 'b8defcred:' + priv,
      severity: 'high',
      text: `${priv} privileged account(s) still use a default password.`,
      ttlMs: 7 * 86400000,
    });
  return { rows, summary: `${rows.length} account(s) on a default password, ${priv} privileged.` };
}
