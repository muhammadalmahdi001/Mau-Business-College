// B6-102: autonomous: checks how old the active checkpoint signing key is and when the backup key setting was last confirmed, and alerts before the rotation interval passes.
import { autoSvc } from '../../../lib/b6.js';
const read = (ctx, c) => {
  const keys = ctx.checkpoints.registry().keys || [];
  const act = keys.filter(k => !k.retiredAt).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const ageDays = act?.createdAt ? Math.floor((Date.now() - act.createdAt) / 864e5) : null;
  return {
    activeKey: act?.id || null,
    ageDays,
    rotateAfterDays: c.rotateDays,
    due: ageDays !== null && ageDays >= c.rotateDays,
    backupKeyIsSeparate: !!process.env.LC_BACKUP_KEY,
    retiredKeys: keys.length - (act ? 1 : 0),
  };
};
export default autoSvc({
  id: 'signing-key-age-monitor',
  code: 'B6-102',
  group: 'ledger6',
  order: 609.7,
  name: 'Signing key age monitor: rotation reminder and backup-key separation check',
  closes: { 'LC-302': ['P', 'Key age monitored; keys still live on the same host as the ledger'] },
  st: 'P',
  limit:
    'Reminds and reports. Rotation itself uses the existing key-rotation action; keeping the private key away from the ledger host needs an HSM or a separate machine.',
  summary:
    'The active signing key’s age is compared with the rotation interval (default 365 days). A due key alerts the administrators monthly. The panel also shows whether the backup key is set separately from the token secret.',
  def: { rotateDays: 365 },
  labels: { rotateDays: 'Rotate keys every (days)' },
  ranges: { rotateDays: '30..3650' },
  everyMs: 86400000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'value', label: 'Value' },
  ],
  run(ctx, c) {
    const m = read(ctx, c);
    if (m.due)
      ctx.kit.alert({
        kind: 'keys.rotation_due',
        severity: 'warning',
        text: `The checkpoint signing key is ${m.ageDays} days old (limit ${c.rotateDays}).`,
        audience: 'admins',
        key: 'b6:keyage',
        ttlMs: 30 * 864e5,
      });
    return m;
  },
  extra: (ctx, c) => {
    const m = read(ctx, c);
    return { rows: Object.entries(m).map(([k, v]) => ({ label: k, value: String(v) })) };
  },
});
