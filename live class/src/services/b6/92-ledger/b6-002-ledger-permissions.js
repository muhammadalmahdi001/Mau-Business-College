// B6-002: forces owner-only permissions on the ledger, checkpoints, signing keys and secrets file and reports any drift.
import fs from 'node:fs';
import path from 'node:path';
import { autoSvc } from '../../../lib/b6.js';
const targets = ctx => {
  const d = ctx.cfg.dataDir;
  const t = [
    [ctx.audit.file, 0o600],
    [ctx.checkpoints.file, 0o600],
    [path.join(d, 'secrets.json'), 0o600],
    [path.join(d, 'keys'), 0o700],
    [path.dirname(ctx.audit.file), 0o700],
  ];
  const kd = path.join(d, 'keys');
  if (fs.existsSync(kd)) for (const f of fs.readdirSync(kd)) t.push([path.join(kd, f), 0o600]);
  return t;
};
const scan = (ctx, fix) => {
  const rows = [];
  for (const [f, want] of targets(ctx)) {
    if (!fs.existsSync(f)) continue;
    const have = fs.statSync(f).mode & 0o777;
    const drift = (have & ~want) !== 0;
    let fixed = false;
    if (drift && fix) {
      try {
        fs.chmodSync(f, want);
        fixed = true;
      } catch {}
    }
    rows.push({
      file: path.relative(ctx.cfg.dataDir, f) || '.',
      mode: have.toString(8),
      wanted: want.toString(8),
      drift,
      fixed,
    });
  }
  return rows;
};
export default autoSvc({
  id: 'ledger-permissions',
  code: 'B6-002',
  group: 'ledger6',
  order: 601,
  name: 'Ledger file permissions: owner-only mode enforced on evidence and key files',
  closes: {
    'LC-302': ['P', 'Evidence files forced to owner-only mode; no OS append-only attribute (see B6-003)'],
  },
  st: 'P',
  limit:
    'Owner-only mode stops other host users, not the account the app runs as or root. Combine with B6-003 (append-only attribute) and the mirror (B6-001).',
  summary:
    'Every five minutes the ledger, checkpoint file, secrets file and key directory are checked and, if group or world bits are set, tightened to 600/700. Each fix is written to the audit ledger.',
  def: { enforce: true },
  labels: { enforce: 'Fix drift automatically' },
  everyMs: 300000,
  rows: 'rows',
  cols: [
    { key: 'file', label: 'File' },
    { key: 'mode', label: 'Mode' },
    { key: 'wanted', label: 'Wanted' },
    { key: 'drift', label: 'Drift', fmt: 'bool' },
    { key: 'fixed', label: 'Fixed', fmt: 'bool' },
  ],
  run(ctx, c) {
    const rows = scan(ctx, c.enforce);
    const f = rows.filter(x => x.fixed);
    if (f.length) ctx.kit.audit('b6.permissions.fixed', { files: f.map(x => x.file) });
    return { checked: rows.length, drift: rows.filter(x => x.drift).length, fixed: f.length };
  },
  extra: ctx => ({ rows: scan(ctx, false) }),
});
