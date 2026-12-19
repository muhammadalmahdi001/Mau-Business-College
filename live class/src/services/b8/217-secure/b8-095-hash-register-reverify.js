// B8-095: recomputes the SHA-256 of every saved material file and recording and compares it with the hash recorded at the time.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'hash-register-reverify',
  code: 'B8-095',
  group: 'secure8',
  order: 1611,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/hash-reverify',
  name: 'Hash register re-verify: have any stored files changed since they were saved?',
  summary:
    'Re-reads every saved class file (using the same hashing the upload used) and every finalised recording, recomputes SHA-256 and compares it with the stored value. Rows are only returned for files that changed or are missing; the summary gives how many were checked. Recordings are read in 1 MB pieces. Limited to 400 files per run so it cannot stall the server.',
  cols: [
    { key: 'kind', label: 'Kind' },
    { key: 'name', label: 'Item' },
    { key: 'result', label: 'Result' },
  ],
  run(ctx) {
    const rows = [];
    let n = 0;
    for (const m of ctx.db.t('materials').where(m => m.status !== 'removed'))
      for (const v of m.versions || []) {
        if (n >= 400) break;
        n++;
        try {
          const h = crypto
            .createHash('sha256')
            .update(fs.readFileSync(ctx.matDir(m.id, v.v)).toString('latin1'))
            .digest('hex');
          if (h !== v.sha256) rows.push({ kind: 'material', name: `${m.title} v${v.v}`, result: 'changed' });
        } catch {
          rows.push({ kind: 'material', name: `${m.title} v${v.v}`, result: 'missing' });
        }
      }
    for (const x of ctx.db
      .t('recordings')
      .where(x => x.sha256 && x.file && ['complete', 'incomplete'].includes(x.state))) {
      if (n >= 400) break;
      n++;
      try {
        const h = crypto.createHash('sha256');
        const fd = fs.openSync(x.file, 'r');
        const b = Buffer.alloc(1048576);
        let k;
        while ((k = fs.readSync(fd, b, 0, b.length, null)) > 0) h.update(b.subarray(0, k));
        fs.closeSync(fd);
        if (h.digest('hex') !== x.sha256) rows.push({ kind: 'recording', name: x.id, result: 'changed' });
      } catch {
        rows.push({ kind: 'recording', name: x.id, result: 'missing' });
      }
    }
    return { rows, checked: n, summary: `${n} file(s) checked, ${rows.length} problem(s).` };
  },
});
