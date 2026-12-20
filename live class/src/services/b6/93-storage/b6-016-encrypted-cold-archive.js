// B6-016: moves one recording into an encrypted archive (gzip + AES-256-GCM) and restores it with a SHA-256 check against the hash recorded at finalisation.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { svc, act, kv, F } from '../../../lib/b6.js';
export default svc({
  id: 'encrypted-cold-archive',
  code: 'B6-016',
  group: 'storage6',
  order: 615,
  who: ['admin'],
  name: 'Encrypted cold archive: recordings stored encrypted and restored with hash verification',
  closes: {
    'LC-380': [
      'P',
      'Archived recordings are AES-256-GCM encrypted; live recordings and the JSON store stay plaintext',
    ],
    'LC-272': ['P', 'Archive and restore actions exist'],
  },
  st: 'P',
  limit:
    'Only archived recordings are encrypted. Recordings being replayed, materials and the JSON store remain plaintext on disk. The key comes from LC_ARCHIVE_KEY, else from the token secret.',
  summary:
    'Archive reads the finished recording, checks its SHA-256 against the stored hash, writes archive/<id>.enc, and (optionally) deletes the original. Restore decrypts, checks the hash again and puts the file back. Both are audited.',
  actions: [
    act('archive', 'Archive recording', 'POST', '/api/v1/b6/storage/archive', kv(), {
      fields: [F.text('recordingId', 'Recording id', { optional: false }), F.bool('removeOriginal', false)],
      confirm: 'Archive this recording?',
    }),
    act('restore', 'Restore recording', 'POST', '/api/v1/b6/storage/restore', kv(), {
      fields: [F.text('recordingId', 'Recording id', { optional: false })],
    }),
  ],
  init(ctx) {
    const dir = path.join(ctx.cfg.dataDir, 'archive');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const key = () =>
      crypto.scryptSync(process.env.LC_ARCHIVE_KEY || ctx.cfg.secrets.tokenSecret, 'lc-archive', 32);
    const R = () => ctx.db.t('recordings');
    const h = b => crypto.createHash('sha256').update(b).digest('hex');
    const archive = (rec, removeOriginal) => {
      if (rec.state !== 'complete' || !rec.file || !fs.existsSync(rec.file))
        throw new ctx.HttpError(409, 'recording_not_archivable');
      const raw = fs.readFileSync(rec.file);
      if (rec.sha256 && h(raw) !== rec.sha256)
        throw new ctx.HttpError(409, 'recording_hash_mismatch_refusing_to_archive');
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
      const body = Buffer.concat([c.update(zlib.gzipSync(raw)), c.final()]);
      const out = Buffer.concat([Buffer.from('LCA1'), iv, c.getAuthTag(), body]);
      const f = path.join(dir, rec.id + '.enc');
      fs.writeFileSync(f, out, { mode: 0o600 });
      fs.fsyncSync(fs.openSync(f, 'r'));
      R().update(rec.id, {
        archived: {
          file: f,
          at: Date.now(),
          originalSha256: h(raw),
          originalBytes: raw.length,
          archiveSha256: h(out),
          originalFile: rec.file,
          originalRemoved: !!removeOriginal,
        },
      });
      if (removeOriginal) fs.rmSync(rec.file);
      return R().get(rec.id).archived;
    };
    const restore = rec => {
      const a = rec.archived;
      if (!a || !fs.existsSync(a.file)) throw new ctx.HttpError(404, 'no_archive');
      const buf = fs.readFileSync(a.file);
      if (h(buf) !== a.archiveSha256) throw new ctx.HttpError(409, 'archive_corrupt');
      const d = crypto.createDecipheriv('aes-256-gcm', key(), buf.subarray(4, 16));
      d.setAuthTag(buf.subarray(16, 32));
      let raw;
      try {
        raw = zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(32)), d.final()]));
      } catch {
        throw new ctx.HttpError(409, 'archive_decrypt_failed');
      }
      if (h(raw) !== a.originalSha256) throw new ctx.HttpError(409, 'restored_hash_mismatch');
      fs.mkdirSync(path.dirname(a.originalFile), { recursive: true });
      fs.writeFileSync(a.originalFile, raw, { mode: 0o444 });
      R().update(rec.id, { archived: null });
      return { bytes: raw.length, sha256: a.originalSha256 };
    };
    ctx.b6archive = { archive, restore };
    const find = id => {
      const x = R().get(id);
      if (!x) throw new ctx.HttpError(404, 'recording_not_found');
      return x;
    };
    ctx.route('POST', '/api/v1/b6/storage/archive', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { recordingId: 'str:1..64', removeOriginal: 'bool?' });
      const rec = find(b.recordingId);
      if (
        ctx.db.t('legal_holds').find(x => x.sessionId === rec.sessionId && !x.releasedAt) &&
        b.removeOriginal
      )
        throw new ctx.HttpError(409, 'legal_hold_blocks_removal');
      const a = archive(rec, b.removeOriginal);
      ctx.log.audit(
        r,
        'b6.recording.archived',
        { originalSha256: a.originalSha256, removed: a.originalRemoved },
        rec.id,
      );
      return {
        archive: { bytes: a.originalBytes, sha256: a.originalSha256, removedOriginal: a.originalRemoved },
      };
    });
    ctx.route('POST', '/api/v1/b6/storage/restore', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { recordingId: 'str:1..64' });
      const rec = find(b.recordingId);
      const x = restore(rec);
      ctx.log.audit(r, 'b6.recording.restored', { sha256: x.sha256 }, rec.id);
      return x;
    });
  },
});
