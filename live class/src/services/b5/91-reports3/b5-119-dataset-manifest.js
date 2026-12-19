// B5-119: for every store table: row count and a SHA-256 over its canonical contents, so a restored backup can be proven identical to what was running.
import { svc, get, tbl } from '../../../lib/b5.js';
import { canonical, sha256 } from '../../../core/util.js';
export default svc({
  id: 'dataset-manifest',
  code: 'B5-119',
  group: 'reports3',
  order: 525,
  who: ['admin', 'auditor'],
  name: 'Dataset manifest: row counts and content hashes per table',
  summary:
    'Hashes each table’s rows (sorted by id, canonical JSON) and returns count, hash and a combined manifest hash. Run it before taking a backup and after restoring: identical manifest hashes mean identical data. Contains no row content, only counts and hashes.',
  actions: [
    get(
      'Build manifest',
      '/api/v1/b5/reports/dataset-manifest',
      tbl('rows', 'table|Table', 'rows|Rows', 'sha|SHA-256 (first 16)'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/reports/dataset-manifest',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const rows = Object.entries(ctx.db.tables)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([table, t]) => {
            const all = t.all().sort((a, b) => String(a.id).localeCompare(String(b.id)));
            return { table, rows: all.length, sha: sha256(canonical(all)) };
          });
        const manifest = sha256(rows.map(x => x.table + ':' + x.rows + ':' + x.sha).join('|'));
        ctx.log.audit(r, 'b5.manifest.read', { tables: rows.length, manifest });
        return {
          generatedAt: Date.now(),
          tables: rows.length,
          manifestSha256: manifest,
          rows: rows.map(x => ({ table: x.table, rows: x.rows, sha: x.sha.slice(0, 16) })),
        };
      },
    );
  },
});
