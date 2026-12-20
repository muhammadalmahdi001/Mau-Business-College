import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { canonical, sha256 } from '../core/util.js';
export default {
  id: 'backup-restore',
  order: 69,
  codes: {
    'LC-311': [
      'P',
      'Encrypted (AES-256-GCM) backups of database, ledger and checkpoints',
      'Key comes from LC_BACKUP_KEY or a derived local key; no KMS or off-site copy',
    ],
    'LC-587': [
      'P',
      'Backup restore test: decrypt + chain verification on demand',
      'No full disaster-recovery drill',
    ],
    'LC-556': ['P', 'Backup and restoration testing endpoint + tools/restore.js', 'Not scheduled'],
  },
  init(ctx) {
    const dir = path.join(ctx.cfg.dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const key = () =>
      crypto.scryptSync(process.env.LC_BACKUP_KEY || ctx.cfg.secrets.tokenSecret, 'lc-backup', 32);
    const pack = () => {
      ctx.db.flush();
      const rd = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
      const bundle = {
        at: Date.now(),
        db: rd(ctx.db.file),
        ledger: rd(ctx.audit.file),
        checkpoints: rd(ctx.checkpoints.file),
        keyRegistry: rd(path.join(ctx.cfg.dataDir, 'keys', 'registry.json')),
      };
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
      const enc = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(bundle))), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), enc]);
    };
    const unpack = buf => {
      const d = crypto.createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
      d.setAuthTag(buf.subarray(12, 28));
      return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(28)), d.final()])).toString());
    };
    const chainOk = led => {
      let prev = '0'.repeat(64),
        n = 0;
      for (const l of led.split('\n').filter(Boolean)) {
        const e = JSON.parse(l);
        const { hash, ...r } = e;
        if (e.prevHash !== prev || sha256(canonical(r)) !== hash) return { ok: false, at: e.seq };
        prev = hash;
        n++;
      }
      return { ok: true, events: n };
    };
    ctx.route('POST', '/api/v1/admin/backup', { need: 'admin' }, r => {
      const f = path.join(dir, `backup-${Date.now()}.enc`);
      const b = pack();
      fs.writeFileSync(f, b, { mode: 0o600 });
      ctx.log.audit(r, 'backup.created', {
        file: path.basename(f),
        bytes: b.length,
        sha256: sha256(b.toString('latin1')),
      });
      return { file: path.basename(f), bytes: b.length };
    });
    ctx.route('POST', '/api/v1/admin/backup/verify', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { file: 'str:5..80' });
      const f = path.join(dir, path.basename(b.file));
      if (!fs.existsSync(f)) throw new ctx.HttpError(404, 'backup_not_found');
      let res;
      try {
        const x = unpack(fs.readFileSync(f));
        const ch = chainOk(x.ledger);
        res = { restorable: ch.ok, ledger: ch, dbBytes: x.db.length, at: x.at };
      } catch {
        res = { restorable: false, error: 'decrypt_failed_or_corrupt' };
      }
      ctx.log.audit(r, 'backup.restore_tested', { file: b.file, ok: res.restorable });
      return res;
    });
    ctx.route('GET', '/api/v1/admin/backups', { need: 'admin' }, () => ({
      backups: fs
        .readdirSync(dir)
        .filter(f => f.endsWith('.enc'))
        .map(f => ({ file: f, bytes: fs.statSync(path.join(dir, f)).size })),
    }));
  },
};
