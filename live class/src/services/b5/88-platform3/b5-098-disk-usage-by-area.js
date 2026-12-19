// B5-098: bytes and file counts under each top-level folder of the data directory (database, recordings, outbox, backups, logs…).
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b5.js';
const walk = d => {
  let bytes = 0,
    files = 0;
  let list;
  try {
    list = fs.readdirSync(d, { withFileTypes: true });
  } catch {
    return { bytes, files };
  }
  for (const e of list) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      const x = walk(p);
      bytes += x.bytes;
      files += x.files;
    } else {
      try {
        bytes += fs.statSync(p).size;
        files++;
      } catch {
        /* file vanished */
      }
    }
  }
  return { bytes, files };
};
export default svc({
  id: 'disk-usage-by-area',
  code: 'B5-098',
  group: 'platform3',
  order: 464,
  who: ['admin'],
  name: 'Disk usage by area: what is taking the space',
  summary:
    'Walks the data directory and reports size and file count per top-level folder plus loose files. Recordings normally dominate; an unexpectedly large logs or outbox folder points to missing rotation or a stuck mail queue.',
  actions: [
    get(
      'Measure',
      '/api/v1/b5/platform/disk-areas',
      tbl('rows', 'area|Area', 'mb|Size (MB)', 'files|Files', 'sharePct|Share %'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/platform/disk-areas', { need: 'admin' }, r => {
      const root = ctx.cfg.dataDir;
      const rows = [];
      let loose = { bytes: 0, files: 0 };
      for (const e of fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }) : []) {
        const p = path.join(root, e.name);
        if (e.isDirectory()) rows.push({ area: e.name, ...walk(p) });
        else {
          try {
            loose.bytes += fs.statSync(p).size;
            loose.files++;
          } catch {
            /* vanished */
          }
        }
      }
      if (loose.files) rows.push({ area: '(files in data root)', ...loose });
      const total = rows.reduce((a, x) => a + x.bytes, 0);
      return {
        totalMb: Math.round(total / 104857.6) / 10,
        rows: rows
          .sort((a, b) => b.bytes - a.bytes)
          .map(x => ({
            area: x.area,
            mb: Math.round(x.bytes / 104857.6) / 10,
            files: x.files,
            sharePct: total ? Math.round((1000 * x.bytes) / total) / 10 : 0,
          })),
      };
    });
  },
});
