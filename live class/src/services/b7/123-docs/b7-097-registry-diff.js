// B7-097: what changed in the feature register between two batches: new features, status changes and features closed.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl, kv } from '../../../lib/b7.js';
export default svc({
  id: 'registry-diff',
  code: 'B7-097',
  group: 'docs7',
  order: 973,
  who: ['admin'],
  name: 'Register diff: new, changed and promoted features since the previous batch’s register',
  summary:
    'Compares registry/features.json (this batch) with registry/features.batch6.json (kept from the previous batch) by feature code, across the audit list and every batch list: features added, features whose status letter changed (for example partial to built), and counts per status. Lets a reviewer see exactly what a batch delivered without reading the whole register.',
  actions: [
    get(
      'Changes',
      '/api/v1/b7/docs/registry-diff',
      {
        type: 'table',
        rows: 'changes',
        cols: [
          { key: 'code', label: 'Code' },
          { key: 'change', label: 'Change' },
          { key: 'detail', label: 'Detail' },
        ],
        note: 'summary',
      },
      { auto: true },
    ),
  ],
  init(ctx) {
    const rd = f => {
      const p = path.join(ctx.cfg.root, 'registry', f);
      return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
    };
    ctx.route('GET', '/api/v1/b7/docs/registry-diff', { need: 'admin' }, () => {
      const cur = rd('features.json'),
        prev = rd('features.batch6.json');
      if (!cur || !prev) return { changes: [], summary: 'The previous register snapshot is not available.' };
      const m = x =>
        new Map(
          [
            ...(x.features || []),
            ...['batch3', 'batch4', 'batch5', 'batch6', 'batch7'].flatMap(k => x[k]?.features || []),
          ].map(f => [f.code, f]),
        );
      const a = m(prev),
        b = m(cur);
      const changes = [];
      for (const [c, f] of b) {
        const o = a.get(c);
        if (!o)
          changes.push({
            code: c,
            change: 'new',
            detail: `${f.status} — ${String(f.name || '').slice(0, 80)}`,
          });
        else if (o.status !== f.status)
          changes.push({ code: c, change: 'status', detail: `${o.status} → ${f.status}` });
      }
      const count = x => [...x.values()].reduce((s, f) => ({ ...s, [f.status]: (s[f.status] || 0) + 1 }), {});
      return {
        changes: changes.slice(0, 400),
        before: count(a),
        after: count(b),
        summary: `${changes.filter(x => x.change === 'new').length} new, ${changes.filter(x => x.change === 'status').length} changed status.`,
      };
    });
  },
});
