// B6-087: builds the requirement-to-code matrix from the live registry: for every LC code, its status, the service that provides it, the file, and the limit that keeps it from being complete.
import { svc, get, tbl, F } from '../../../lib/b6.js';
export default svc({
  id: 'traceability-matrix',
  code: 'B6-087',
  group: 'docs6',
  order: 752,
  who: ['admin', 'auditor'],
  name: 'Traceability matrix: requirement → service → file → status → limit',
  closes: { 'LC-615': ['B', 'Requirement traceability generated from the running registry'] },
  summary:
    'Rows come from the registry the services declare, so the matrix cannot drift from the code. Filter by status (B built, P partial, K code complete/untested) or text.',
  actions: [
    get(
      'Matrix',
      '/api/v1/b6/docs/traceability',
      tbl('rows', 'code|Code', 'status|Status', 'service|Service', 'file|File', 'note|Limit / note'),
      {
        auto: true,
        fields: [F.sel('status', 'Status', ['', 'B', 'P', 'K'], ''), F.text('q', 'Text filter')],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/docs/traceability', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { status: 'str:0..1?', q: 'str:0..60?' });
      let rows = Object.entries(ctx.registry).map(([code, v]) => ({
        code,
        status: v.status,
        service: v.service,
        file: v.file,
        name: v.name,
        note: v.note || '',
      }));
      if (b.status) rows = rows.filter(x => x.status === b.status);
      if (b.q) rows = rows.filter(x => JSON.stringify(x).toLowerCase().includes(b.q.toLowerCase()));
      const by = {};
      for (const v of Object.values(ctx.registry)) by[v.status] = (by[v.status] || 0) + 1;
      return { rows: rows.slice(0, 1500), total: rows.length, byStatus: by };
    });
  },
});
