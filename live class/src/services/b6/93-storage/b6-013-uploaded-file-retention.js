// B6-013: autonomous: old versions of class files are deleted from disk after the file window; the current version and held classes are kept; the hash stays in the record.
import fs from 'node:fs';
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'uploaded-file-retention',
  code: 'B6-013',
  group: 'storage6',
  order: 612,
  name: 'Uploaded-file retention: expired non-current file versions removed from disk',
  closes: { 'LC-341': ['B', 'Uploaded files have their own retention window and disposal'] },
  summary:
    'Uses the “files” window of B6-011. Only superseded versions past the window are removed (file mode 444 is lifted for the delete); the version row keeps name, size and SHA-256 with a disposed flag.',
  def: { batch: 100 },
  labels: { batch: 'Max files per run' },
  ranges: { batch: '1..2000' },
  everyMs: 6 * 3600000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'n', label: 'Count' },
  ],
  run(ctx, c) {
    const k = ctx.retentionKinds;
    if (!k) return { skipped: 'no_policy' };
    const w = k.windows().files;
    let n = 0,
      bytes = 0;
    for (const m of ctx.db.t('materials').all()) {
      if (k.held(m.sessionId)) continue;
      for (const v of m.versions) {
        if (n >= c.batch) break;
        if (v.disposed || v.v === m.currentVersion || Date.now() - v.at < w * 864e5) continue;
        const f = ctx.matDir(m.id, v.v);
        try {
          if (fs.existsSync(f)) {
            fs.chmodSync(f, 0o644);
            fs.rmSync(f);
          }
          v.disposed = true;
          v.disposedAt = Date.now();
          bytes += v.size || 0;
          n++;
        } catch {}
      }
    }
    if (n) {
      ctx.save();
      ctx.kit.audit('b6.files.disposed', { n, bytes, windowDays: w });
    }
    return { disposed: n, bytes };
  },
  extra: ctx => ({
    rows: [
      { label: 'Materials', n: ctx.db.t('materials').count() },
      {
        label: 'Versions',
        n: ctx.db
          .t('materials')
          .all()
          .reduce((a, m) => a + m.versions.length, 0),
      },
      {
        label: 'Versions disposed',
        n: ctx.db
          .t('materials')
          .all()
          .reduce((a, m) => a + m.versions.filter(v => v.disposed).length, 0),
      },
    ],
  }),
});
