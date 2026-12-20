// B3-145: size and growth of the data store: file size, rows per table (largest first), estimated bytes per table and the ledger size, so growth surprises are seen before the disk fills.
import fs from 'node:fs';
export default {
  id: 'store-stats',
  order: 201.1,
  group: 'platform',
  codes: { 'B3-145': ['B', 'Store stats: file and ledger sizes, rows and estimated bytes per table'] },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Store statistics',
    summary:
      "Estimated bytes per table are the size of each row's JSON, so they are close to but not exactly the on-disk size. Telemetry tables (quality, media_events, b3_*) are the usual growth source.",
    actions: [
      {
        id: 'run',
        label: 'Tables',
        method: 'GET',
        path: '/api/v1/b3/store-stats',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'tables',
          cols: [
            { key: 'table', label: 'Table' },
            { key: 'rows', label: 'Rows' },
            { key: 'kb', label: 'Est. KB' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/store-stats', { need: 'any', roles: ['admin'] }, () => {
      const tables = Object.entries(ctx.db.tables)
        .map(([name, t]) => {
          const rows = t.all();
          return {
            table: name,
            rows: rows.length,
            kb: Math.round(rows.reduce((a, x) => a + JSON.stringify(x).length, 0) / 102.4) / 10,
          };
        })
        .sort((a, c) => c.kb - a.kb);
      const f = fs.existsSync(ctx.db.file) ? fs.statSync(ctx.db.file).size : 0,
        l = fs.existsSync(ctx.audit.file) ? fs.statSync(ctx.audit.file).size : 0;
      return {
        storeFileMB: ctx.kit.stats.round(f / 1048576, 2),
        ledgerMB: ctx.kit.stats.round(l / 1048576, 2),
        ledgerEvents: ctx.audit.tip().seq,
        tables,
      };
    });
  },
};
