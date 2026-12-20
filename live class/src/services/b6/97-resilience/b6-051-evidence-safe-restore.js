// B6-051: restores the database from a backup without touching the ledger: refuses if the backup’s ledger is not an exact prefix of the current one, takes a safety snapshot first and records the restore in the ledger.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { svc, act, kv, F, sha } from '../../../lib/b6.js';
export default svc({
  id: 'evidence-safe-restore',
  code: 'B6-051',
  group: 'resilience6',
  order: 677,
  who: ['admin'],
  name: 'Evidence-safe restore: database rolled back while ledger history stays intact',
  closes: {
    'LC-508': [
      'B',
      'Rollback replaces application data only; the ledger is never rewritten and the rollback is itself recorded',
    ],
  },
  summary:
    'Admin names a backup file and types RESTORE. The backup’s ledger must match the current ledger event for event up to its last event; otherwise the restore is refused. A snapshot of the present database is written first, then tables are replaced in memory and flushed. The ledger file is not touched; a restore event is appended.',
  actions: [
    act('restore', 'Restore database from backup', 'POST', '/api/v1/b6/resilience/restore', kv(), {
      fields: [
        F.text('file', 'Backup file name', { optional: false }),
        F.text('confirm', 'Type RESTORE to confirm', { optional: false }),
      ],
      confirm: 'Replace the database with the backup? The ledger is kept.',
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b6/resilience/restore', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { file: 'str:5..90', confirm: 'str:1..20' });
      if (b.confirm !== 'RESTORE') throw new ctx.HttpError(400, 'type_RESTORE_to_confirm');
      const bd = path.join(ctx.cfg.dataDir, 'backups');
      const f = path.join(bd, path.basename(b.file));
      if (!fs.existsSync(f)) throw new ctx.HttpError(404, 'backup_not_found');
      const buf = fs.readFileSync(f);
      let bundle;
      try {
        const key = crypto.scryptSync(
          process.env.LC_BACKUP_KEY || ctx.cfg.secrets.tokenSecret,
          'lc-backup',
          32,
        );
        const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
        d.setAuthTag(buf.subarray(12, 28));
        bundle = JSON.parse(
          zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(28)), d.final()])).toString(),
        );
      } catch {
        throw new ctx.HttpError(409, 'backup_cannot_be_decrypted');
      }
      const old = bundle.ledger
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l));
      const cur = ctx.audit.read();
      for (const e of old)
        if (!cur[e.seq - 1] || cur[e.seq - 1].hash !== e.hash)
          throw new ctx.HttpError(409, 'backup_ledger_is_not_a_prefix_of_current_ledger', { seq: e.seq });
      ctx.db.flush();
      const snapDir = path.join(ctx.cfg.dataDir, 'pre-restore');
      fs.mkdirSync(snapDir, { recursive: true, mode: 0o700 });
      const snap = path.join(snapDir, `db-${Date.now()}.json`);
      fs.copyFileSync(ctx.db.file, snap);
      const data = JSON.parse(bundle.db || '{}');
      const names = new Set([...Object.keys(ctx.db.tables), ...Object.keys(data)]);
      for (const n of names) {
        const t = ctx.db.t(n);
        t.m = new Map((data[n] || []).map(x => [x.id, x]));
      }
      ctx.db.flush();
      ctx.log.audit(r, 'b6.database.restored', {
        backup: path.basename(f),
        backupLedgerEvents: old.length,
        currentLedgerEvents: cur.length,
        snapshot: path.basename(snap),
        dbSha256: sha(bundle.db || ''),
      });
      return {
        restored: true,
        tables: Object.keys(data).length,
        snapshot: path.basename(snap),
        ledgerUntouched: true,
        eventsNewerThanBackup: cur.length - old.length,
      };
    });
  },
});
