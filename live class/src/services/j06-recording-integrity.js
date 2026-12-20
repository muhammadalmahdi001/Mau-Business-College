import fs from 'node:fs';
import crypto from 'node:crypto';
export default {
  id: 'recording-integrity',
  order: 49.5,
  codes: { 'LC-250': ['B', 'Recording integrity verification (re-hash vs stored checksum)'] },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/verify', { need: 'staff' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id || !rec.file)
        throw new ctx.HttpError(404, 'recording_not_finalised');
      let ok = false,
        actual = null;
      try {
        if (rec.enc) {
          actual = crypto.createHash('sha256').update(fs.readFileSync(rec.enc.file)).digest('hex');
          ok = actual === rec.enc.cipherSha256;
        } else {
          actual = crypto.createHash('sha256').update(fs.readFileSync(rec.file)).digest('hex');
          ok = actual === rec.sha256;
        }
      } catch {
        actual = 'unreadable';
      }
      ctx.log.audit(r, 'recording.integrity.verified', { ok, expected: rec.sha256, actual }, rec.id);
      return { ok, expected: rec.sha256, actual };
    });
  },
};
