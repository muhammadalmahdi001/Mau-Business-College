// B6-017: autonomous: finished recording files are made read-only and re-hashed in rotation against the SHA-256 recorded at finalisation; a change raises a critical alert.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'recording-immutability-guard',
  code: 'B6-017',
  group: 'storage6',
  order: 616,
  st: 'P',
  name: 'Recording immutability guard: read-only mode and rotating hash re-verification',
  closes: { 'LC-271': ['P', 'Files made read-only and re-hashed in rotation; no object lock'] },
  limit:
    'Read-only mode and hash checks detect and discourage replacement; they do not prevent an account with write access to the directory from replacing the file. Needs object lock or the append-only/immutable attribute for that.',
  summary:
    'Each run sets mode 444 on complete recordings, then re-hashes the next few files (oldest check first). A mismatch is stored, flagged on the recording and alerted.',
  def: { perRun: 5 },
  labels: { perRun: 'Files re-hashed per run' },
  ranges: { perRun: '1..200' },
  everyMs: 1800000,
  rows: 'rows',
  cols: [
    { key: 'id', label: 'Recording' },
    { key: 'checkedAt', label: 'Last checked', fmt: 'time' },
    { key: 'ok', label: 'Hash matches', fmt: 'bool' },
  ],
  run(ctx, c) {
    const R = ctx.db.t('recordings');
    const list = R.where(x => x.state === 'complete' && x.file && x.sha256 && fs.existsSync(x.file));
    let locked = 0;
    for (const x of list) {
      try {
        if ((fs.statSync(x.file).mode & 0o222) !== 0) {
          fs.chmodSync(x.file, 0o444);
          locked++;
        }
      } catch {}
    }
    const due = list.sort((a, b) => (a.b6CheckedAt || 0) - (b.b6CheckedAt || 0)).slice(0, c.perRun);
    let bad = 0;
    for (const x of due) {
      const ok = crypto.createHash('sha256').update(fs.readFileSync(x.file)).digest('hex') === x.sha256;
      R.update(x.id, { b6CheckedAt: Date.now(), b6HashOk: ok });
      if (!ok) {
        bad++;
        ctx.kit.alert({
          kind: 'recording.hash_mismatch',
          severity: 'critical',
          sessionId: x.sessionId,
          text: `Recording ${x.id} no longer matches the hash stored when it was finalised.`,
          alsoAdmins: true,
          key: 'b6:rec:' + x.id,
          ttlMs: 864e5,
        });
      }
    }
    return { locked, checked: due.length, mismatches: bad };
  },
  extra: ctx => ({
    rows: ctx.db
      .t('recordings')
      .where(x => x.b6CheckedAt)
      .map(x => ({ id: x.id, checkedAt: x.b6CheckedAt, ok: x.b6HashOk }))
      .slice(-50),
  }),
});
