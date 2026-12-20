// B6-097: autonomous: current class files are re-hashed in rotation against the SHA-256 stored at upload; a difference raises an alert and is recorded on the file.
import fs from 'node:fs';
import { autoSvc } from '../../../lib/b6.js';
import { sha256 } from '../../../core/util.js';
export default autoSvc({
  id: 'material-integrity-guard',
  code: 'B6-097',
  group: 'storage6',
  order: 621,
  name: 'Material integrity guard: uploaded files re-hashed against their stored hash',
  closes: { 'LC-341': ['B', 'Stored class files are verified against their upload hash on a schedule'] },
  summary:
    'Each run re-hashes up to “perRun” current versions (least recently checked first). A missing file or a different hash is recorded on the version and alerts the administrators.',
  def: { perRun: 10 },
  labels: { perRun: 'Files per run' },
  ranges: { perRun: '1..200' },
  everyMs: 1800000,
  rows: 'rows',
  cols: [
    { key: 'title', label: 'File' },
    { key: 'version', label: 'Version' },
    { key: 'checkedAt', label: 'Checked', fmt: 'time' },
    { key: 'ok', label: 'Intact', fmt: 'bool' },
  ],
  run(ctx, c) {
    const list = [];
    for (const m of ctx.db.t('materials').all())
      for (const v of m.versions) if (!v.disposed && v.sha256) list.push({ m, v });
    list.sort((a, b) => (a.v.checkedAt || 0) - (b.v.checkedAt || 0));
    let bad = 0;
    for (const { m, v } of list.slice(0, c.perRun)) {
      const f = ctx.matDir(m.id, v.v);
      const ok = fs.existsSync(f) && sha256(fs.readFileSync(f).toString('latin1')) === v.sha256;
      v.checkedAt = Date.now();
      v.intact = ok;
      if (!ok) {
        bad++;
        ctx.kit.alert({
          kind: 'material.integrity',
          severity: 'critical',
          sessionId: m.sessionId,
          text: `File “${m.title}” v${v.v} is missing or no longer matches its upload hash.`,
          alsoAdmins: true,
          key: `b6:mat:${m.id}:${v.v}`,
          ttlMs: 864e5,
        });
      }
    }
    if (list.length) ctx.save();
    return { checked: Math.min(c.perRun, list.length), bad };
  },
  extra: ctx => ({
    rows: ctx.db
      .t('materials')
      .all()
      .flatMap(m =>
        m.versions
          .filter(v => v.checkedAt)
          .map(v => ({ title: m.title, version: v.v, checkedAt: v.checkedAt, ok: v.intact })),
      )
      .slice(-40),
  }),
});
