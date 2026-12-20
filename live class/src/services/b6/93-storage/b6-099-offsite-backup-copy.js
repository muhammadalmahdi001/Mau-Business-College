// B6-099: autonomous: the newest encrypted backup is copied to a second directory (another disk or a mounted share) and its SHA-256 compared after copying.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { autoSvc } from '../../../lib/b6.js';
const H = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export default autoSvc({
  id: 'offsite-backup-copy',
  code: 'B6-099',
  group: 'storage6',
  order: 623,
  st: 'P',
  name: 'Second-location backup copy with hash check',
  closes: { 'LC-556': ['P', 'Backups copied to a second directory and verified'] },
  limit:
    'Copies to a directory you name; it is only “off-site” if that path is a different disk, a network share or a synced folder. No cloud upload is built here (see B6-096 for S3).',
  summary:
    'Every hour the newest backup in data/backups is copied to the target directory if it is not there yet; after copying both hashes must match. Older copies beyond “keep” are removed from the target only.',
  def: { targetDir: process.env.LC_BACKUP_COPY_DIR || '', keep: 14 },
  labels: { targetDir: 'Target directory', keep: 'Copies to keep' },
  ranges: { keep: '1..365' },
  everyMs: 3600000,
  rows: 'rows',
  cols: [
    { key: 'file', label: 'Copy' },
    { key: 'bytes', label: 'Bytes' },
    { key: 'at', label: 'Copied', fmt: 'time' },
  ],
  run(ctx, c) {
    if (!c.targetDir) return { skipped: 'no_target' };
    const bd = path.join(ctx.cfg.dataDir, 'backups');
    const fl = fs.existsSync(bd)
      ? fs
          .readdirSync(bd)
          .filter(f => f.endsWith('.enc'))
          .sort()
      : [];
    if (!fl.length) return { skipped: 'no_backup' };
    const last = fl[fl.length - 1];
    fs.mkdirSync(c.targetDir, { recursive: true });
    const dst = path.join(c.targetDir, last);
    if (fs.existsSync(dst)) return { already: last };
    fs.copyFileSync(path.join(bd, last), dst);
    if (H(dst) !== H(path.join(bd, last))) {
      fs.rmSync(dst);
      ctx.kit.alert({
        kind: 'backup.copy_mismatch',
        severity: 'critical',
        text: 'Backup copy did not match the original and was removed.',
        audience: 'admins',
        key: 'b6:bkcopy',
        ttlMs: 864e5,
      });
      return { error: 'hash_mismatch' };
    }
    const all = fs
      .readdirSync(c.targetDir)
      .filter(f => f.endsWith('.enc'))
      .sort();
    for (const f of all.slice(0, Math.max(0, all.length - c.keep))) fs.rmSync(path.join(c.targetDir, f));
    ctx.kit.audit('b6.backup.copied', { file: last });
    return { copied: last };
  },
  extra: (ctx, c) => ({
    rows:
      c.targetDir && fs.existsSync(c.targetDir)
        ? fs
            .readdirSync(c.targetDir)
            .filter(f => f.endsWith('.enc'))
            .map(f => ({
              file: f,
              bytes: fs.statSync(path.join(c.targetDir, f)).size,
              at: fs.statSync(path.join(c.targetDir, f)).mtimeMs,
            }))
            .slice(-20)
        : [],
  }),
});
