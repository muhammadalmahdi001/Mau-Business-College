// B6-050: periodically decrypts the newest backup into memory, checks the ledger hash chain and that the database parses, and records how long it took.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { autoSvc } from '../../../lib/b6.js';
import { canonical, sha256 } from '../../../core/util.js';
export const drill = ctx => {
  const t0 = Date.now();
  const bd = path.join(ctx.cfg.dataDir, 'backups');
  const files = fs.existsSync(bd)
    ? fs
        .readdirSync(bd)
        .filter(f => f.endsWith('.enc'))
        .sort()
    : [];
  if (!files.length) return { ok: false, reason: 'no_backup', ms: 0 };
  const f = files[files.length - 1];
  const buf = fs.readFileSync(path.join(bd, f));
  try {
    const key = crypto.scryptSync(process.env.LC_BACKUP_KEY || ctx.cfg.secrets.tokenSecret, 'lc-backup', 32);
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    const b = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(28)), d.final()])).toString());
    const db = JSON.parse(b.db || '{}');
    let prev = '0'.repeat(64),
      n = 0;
    for (const l of b.ledger.split('\n').filter(Boolean)) {
      const e = JSON.parse(l);
      const { hash, ...rest } = e;
      if (e.prevHash !== prev || sha256(canonical(rest)) !== hash)
        return { ok: false, reason: 'ledger_chain_broken_at_' + e.seq, file: f, ms: Date.now() - t0 };
      prev = hash;
      n++;
    }
    return { ok: true, file: f, tables: Object.keys(db).length, ledgerEvents: n, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, reason: 'decrypt_or_parse_failed', file: f, ms: Date.now() - t0 };
  }
};
export default autoSvc({
  id: 'restore-drill',
  code: 'B6-050',
  group: 'resilience6',
  order: 676,
  name: 'Restore drill: newest backup decrypted and verified on a schedule',
  closes: {
    'LC-556': ['B', 'Restore verification runs on a schedule with a recorded duration'],
    'LC-613': [
      'P',
      'Backup restore drill automated; a full disaster-recovery rehearsal on separate hardware is not',
    ],
  },
  summary:
    'Daily: the newest backup is decrypted, its database parsed and its ledger chain checked. Result and duration are kept (last 60) and a failed drill alerts the administrators. If no backup exists yet, one is created first.',
  def: {},
  everyMs: 86400000,
  rows: 'rows',
  cols: [
    { key: 'ts', label: 'When', fmt: 'time' },
    { key: 'ok', label: 'OK', fmt: 'bool' },
    { key: 'file', label: 'Backup' },
    { key: 'ms', label: 'Duration (ms)' },
    { key: 'reason', label: 'Problem' },
  ],
  run(ctx) {
    let r = drill(ctx);
    if (r.reason === 'no_backup') {
      ctx.b6makeBackup?.();
      r = drill(ctx);
    }
    ctx.db.t('b6_drills').insert({ ts: Date.now(), ...r });
    const all = ctx.db.t('b6_drills').all();
    for (const x of all.slice(0, Math.max(0, all.length - 60))) ctx.db.t('b6_drills').remove(x.id);
    if (!r.ok)
      ctx.kit.alert({
        kind: 'backup.drill_failed',
        severity: 'critical',
        text: 'Restore drill failed: ' + r.reason,
        audience: 'admins',
        key: 'b6:drill',
        ttlMs: 864e5,
      });
    return r;
  },
  extra: ctx => ({ rows: ctx.db.t('b6_drills').all().slice(-20).reverse() }),
});
