// B9-077: user rows that share an external id (ignoring case and spaces) or the same name and role.
import { rpt } from '../../../lib/b9.js';
export default rpt({
  id: 'duplicate-identities',
  code: 'B9-077',
  group: 'ops9',
  order: 2077,
  who: ['admin'],
  path: '/api/v1/b9/ops/duplicate-identities',
  name: 'Duplicate identities: one person stored as two accounts',
  summary:
    'Two accounts with the same external id after trimming and lower-casing are a certain duplicate; the same name and role with different external ids is a possible one. Duplicates split attendance history and can double-count seats.',
  cols: [
    { key: 'kind', label: 'Kind' },
    { key: 'key', label: 'Shared value' },
    { key: 'accounts', label: 'Accounts' },
  ],
  run(ctx) {
    const U = ctx.db.t('users').all();
    const ext = new Map(),
      nm = new Map();
    for (const u of U) {
      const e = String(u.externalId || '')
        .trim()
        .toLowerCase();
      if (e) (ext.get(e) || ext.set(e, []).get(e)).push(u);
      const k =
        String(u.name || '')
          .trim()
          .toLowerCase() +
        '|' +
        u.role;
      (nm.get(k) || nm.set(k, []).get(k)).push(u);
    }
    const rows = [];
    for (const [k, l] of ext)
      if (l.length > 1)
        rows.push({ kind: 'certain (same external id)', key: k, accounts: l.map(u => u.id).join(', ') });
    for (const [k, l] of nm)
      if (l.length > 1 && new Set(l.map(u => String(u.externalId).toLowerCase())).size > 1)
        rows.push({
          kind: 'possible (same name and role)',
          key: k.replace('|', ' / '),
          accounts: l.map(u => u.externalId).join(', '),
        });
    return { rows, summary: `${rows.length} duplicate group(s) in ${U.length} account(s).` };
  },
});
