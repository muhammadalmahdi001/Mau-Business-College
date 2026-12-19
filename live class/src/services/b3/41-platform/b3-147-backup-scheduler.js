// B3-147: takes an encrypted backup on a schedule through the existing backup code, immediately test-restores it (decrypt + ledger chain check), keeps the newest N, and alerts admins if a backup or its test fails.
import fs from 'node:fs';
import path from 'node:path';
import { autoUi } from '../../../core/kit.js';
const DEF = { everyHours: 24, keep: 7, verify: true };
export default {
  id: 'backup-scheduler',
  order: 201.3,
  group: 'platform',
  codes: {
    'B3-147': [
      'P',
      'Backup scheduler: periodic encrypted backup + automatic restore test + retention',
      'backups stay on the same disk: no off-site or off-host copy yet',
    ],
  },
  closes: {
    'LC-556': [
      'P',
      'Backup restoration testing now scheduled automatically; backups are still on the same host',
    ],
  },
  ui: autoUi('backup-scheduler', {
    title: 'Scheduled backups',
    summary:
      'Every N hours: create a backup, decrypt it and re-verify the audit chain inside it, then delete the oldest beyond the keep count. A failed backup or failed restore test alerts admins. Copy the backups folder off the host yourself for disaster recovery.',
    def: DEF,
    labels: { everyHours: 'Every (hours)', keep: 'Keep newest', verify: 'Test-restore each backup' },
    who: ['admin'],
    rows: 'history',
    cols: [
      { key: 'file', label: 'Backup' },
      { key: 'bytes', label: 'Bytes' },
      { key: 'restorable', label: 'Restore test' },
      { key: 'at', label: 'When', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const dir = path.join(ctx.cfg.dataDir, 'backups');
    const KV = () => ctx.db.t('kv');
    const hist = () => KV().get('b3backups')?.v || [];
    const save = v =>
      KV().get('b3backups') ? KV().update('b3backups', { v }) : KV().insert({ id: 'b3backups', v });
    const call = (p, body) => {
      const rt = ctx.routeTable.find(x => x.p === p && x.method === 'POST');
      return rt.handler({
        user: { id: 'system', role: 'admin' },
        access: { relation: 'admin' },
        body,
        query: {},
        params: {},
        correlationId: 'bk_sched',
      });
    };
    const run = c => {
      const last = hist().slice(-1)[0];
      if (last && Date.now() - last.at < c.everyHours * 3600000 - 60000) return { skipped: 'not due' };
      let b;
      try {
        b = call('/api/v1/admin/backup', {});
      } catch (e) {
        ctx.kit.alert({
          kind: 'platform.backup_fail',
          key: 'bkf:' + ctx.kit.tz.dayKey(Date.now()),
          severity: 'high',
          audience: ctx.kit.adminIds(),
          text: 'Scheduled backup failed: ' + e.message,
        });
        return { error: e.message };
      }
      let ok = null;
      if (c.verify) {
        try {
          ok = !!call('/api/v1/admin/backup/verify', { file: b.file }).restorable;
        } catch {
          ok = false;
        }
        if (!ok)
          ctx.kit.alert({
            kind: 'platform.backup_unrestorable',
            key: 'bkv:' + b.file,
            severity: 'high',
            audience: ctx.kit.adminIds(),
            text: `Backup ${b.file} could not be test-restored.`,
          });
      }
      const files = fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.enc'))
        .sort();
      for (const f of files.slice(0, Math.max(0, files.length - c.keep))) fs.unlinkSync(path.join(dir, f));
      save(
        [
          ...hist(),
          {
            file: b.file,
            bytes: b.bytes,
            restorable: ok === null ? 'not tested' : ok ? 'ok' : 'FAILED',
            at: Date.now(),
          },
        ].slice(-60),
      );
      return { file: b.file, restorable: ok };
    };
    ctx.kit.auto('backup-scheduler', DEF, {
      ranges: { everyHours: '1..720', keep: '1..60' },
      title: 'Backup scheduler',
      every: [600000, run],
      extra: () => ({ history: hist().slice().reverse().slice(0, 20) }),
    });
  },
};
