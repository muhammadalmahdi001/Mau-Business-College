// B6-098: finds files on disk that no record points to and records that point to a missing file, for materials and recordings, and can move the unreferenced files to a quarantine folder (never deletes).
import fs from 'node:fs';
import path from 'node:path';
import { svc, act, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'orphan-file-finder',
  code: 'B6-098',
  group: 'storage6',
  order: 622,
  who: ['admin'],
  name: 'Orphan file finder: files without records and records without files, with quarantine',
  closes: {
    'LC-341': ['B', 'Storage and records reconciled; unreferenced files can be quarantined, not deleted'],
  },
  summary:
    'Compares material and recording folders with their records. “Quarantine” moves unreferenced files older than one hour to data/quarantine/<date>/ so nothing is lost; recovery is a file move back.',
  actions: [
    get('Findings', '/api/v1/b6/storage/orphans', tbl('rows', 'kind|Kind', 'path|Path', 'bytes|Bytes'), {
      auto: true,
    }),
    act(
      'quarantine',
      'Quarantine unreferenced files',
      'POST',
      '/api/v1/b6/storage/orphans/quarantine',
      tbl('moved', 'path|Moved'),
      { confirm: 'Move unreferenced files to quarantine?' },
    ),
  ],
  init(ctx) {
    const walk = (d, o = []) => {
      if (!fs.existsSync(d)) return o;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        e.isDirectory() ? walk(p, o) : o.push(p);
      }
      return o;
    };
    const scan = () => {
      const ref = new Set();
      const missing = [];
      for (const m of ctx.db.t('materials').all())
        for (const v of m.versions)
          if (!v.disposed) {
            const f = ctx.matDir(m.id, v.v);
            ref.add(f);
            if (!fs.existsSync(f)) missing.push({ kind: 'record without file', path: f, bytes: 0 });
          }
      for (const x of ctx.db.t('recordings').all()) {
        if (x.file) {
          ref.add(x.file);
          if (x.state === 'complete' && !x.archived?.originalRemoved && !fs.existsSync(x.file))
            missing.push({ kind: 'record without file', path: x.file, bytes: 0 });
        }
      }
      const files = [
        ...walk(path.join(ctx.cfg.dataDir, 'materials')),
        ...walk(path.join(ctx.cfg.dataDir, 'recordings')),
      ];
      const orphans = files
        .filter(f => !ref.has(f) && Date.now() - fs.statSync(f).mtimeMs > 3600000)
        .map(f => ({ kind: 'file without record', path: f, bytes: fs.statSync(f).size }));
      return [...orphans, ...missing];
    };
    ctx.route('GET', '/api/v1/b6/storage/orphans', { need: 'admin' }, () => ({
      rows: scan().map(x => ({ ...x, path: path.relative(ctx.cfg.dataDir, x.path) })),
    }));
    ctx.route('POST', '/api/v1/b6/storage/orphans/quarantine', { need: 'admin' }, r => {
      const q = path.join(ctx.cfg.dataDir, 'quarantine', new Date().toISOString().slice(0, 10));
      const moved = [];
      for (const x of scan().filter(y => y.kind === 'file without record')) {
        const dst = path.join(q, path.relative(ctx.cfg.dataDir, x.path));
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.renameSync(x.path, dst);
        moved.push({ path: path.relative(ctx.cfg.dataDir, x.path) });
      }
      ctx.log.audit(r, 'b6.orphans.quarantined', { files: moved.length });
      return { moved };
    });
  },
});
